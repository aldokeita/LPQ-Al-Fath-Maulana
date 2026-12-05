# Rancangan Bot Konfirmasi Pembayaran (WhatsApp & Telegram)

Status: **rancangan, belum diimplementasi**. Dokumen ini menunggu persetujuan pemilik repo atas keputusan di bagian 9 sebelum kode ditulis.

## 1. Tujuan

Wali mengirim **foto bukti transfer + nama santri + bulan/tahun** lewat WhatsApp atau Telegram. Sistem kemudian:

1. membaca pesan dan foto, termasuk nominal, tanggal, bank, dan nama pengirim (dengan bantuan AI);
2. mencocokkan santri dan periode;
3. mencatatnya di dasbor sebagai **"menunggu verifikasi"**;
4. langsung membalas: *"Bukti diterima, sedang diverifikasi"*.

Admin cukup menekan **Setujui**. Sistem lalu mencatat pembayaran, membuat kuitansi, dan mengirimkannya ke wali lewat kanal yang sama.

**Kenapa tidak otomatis 100%:** AI hanya bisa membaca bukti transfer. AI tidak bisa memastikan uangnya benar-benar masuk, dan bukti palsu mudah dibuat. Pencatatan otomatis penuh baru aman kalau dicocokkan dengan **mutasi rekening** (lihat bagian 10, tahap 3).

## 2. Yang sudah ada di repo dan dipakai ulang

| Komponen | Lokasi | Dipakai untuk |
|---|---|---|
| Tabel `payments`, satu pembayaran aktif per santri/bulan/tahun | `20260624000700_*`, `20260624002000_*` | Tujuan akhir saat admin menyetujui |
| `santri.no_hp_ortu`, `nama_ayah`, `nama_ibu`, `default_spp_amount` | migration santri | Identitas wali dan nominal yang diharapkan |
| Kuitansi PNG dengan QR dan template pesan `paymentReceipt` | `PaymentProofModal.jsx`, `whatsappTemplateAdapters.js` | Kuitansi yang dikirim ke wali |
| Bot Telegram lembaga, helper Bot API, pola webhook, outbox, dan pg_cron | `_shared/telegram.ts`, `telegram-webhook`, `telegram-dispatch`, `20261115000100_assistant_telegram.sql`, `scripts/setup-telegram-asisten.sh` | Pola yang sama untuk bot pembayaran |
| Pilihan penyedia AI dan kunci API | `_shared/aiProviders.js`, pengaturan Asisten | Membaca gambar bukti (butuh model yang bisa membaca gambar) |

## 3. Alur

```
Wali ──WA/Telegram──► webhook (Edge Function) ──► simpan foto (Storage privat)
                                              ├─► baca format teks (aturan, tanpa AI)
                                              ├─► baca foto bukti (AI, hasil berupa data)
                                              ├─► cocokkan wali & santri
                                              ├─► payment_submissions: status "menunggu"
                                              └─► balasan otomatis ke wali (outbox)
Admin ──Dasbor "Konfirmasi Pembayaran"──► Setujui / Tolak / Minta ulang
       Setujui ─► RPC approve ─► payments (lunas) ─► kuitansi PNG ─► outbox ─► kirim ke wali
```

### Format pesan wali
```
BAYAR # Muhammad Fulan # Desember 2026
```
- Foto bukti dikirim bersama teks itu sebagai *caption*, atau dalam pesan terpisah maksimal 10 menit setelahnya.
- Pembacaan toleran terhadap huruf besar/kecil, spasi, `#` atau `-`, nama bulan Indonesia, dan angka bulan (`12/2026`).
- Kalau format tidak dikenali, bot membalas dengan contoh format. AI **tidak** dipakai untuk menebak teks bebas, supaya hasilnya pasti.
- Satu pesan bisa mencakup beberapa bulan, misalnya `Desember 2026, Januari 2027`. Setiap bulan menjadi satu pengajuan.

### Identitas wali
- **WhatsApp:** nomor pengirim otomatis diketahui. Nomor dinormalisasi (`08…`, `+62…`, `62…` menjadi `62…`), lalu dicocokkan dengan `santri.no_hp_ortu`.
- **Telegram:** nomor tidak terlihat otomatis. Saat pertama memakai bot, wali menekan tombol **"Bagikan nomor"** (`request_contact`). Bot memastikan kontak itu milik pengirim sendiri, mencocokkannya dengan `no_hp_ortu`, lalu menyimpan tautan `chat_id` ↔ nomor.
- **Satu nomor untuk beberapa santri (kakak-adik):** santri dipilih berdasarkan nama di pesan. Kalau namanya tidak cocok, bot menampilkan pilihan nama santri yang terdaftar pada nomor itu.
- **Nomor tidak terdaftar:** pesan ditolak dengan sopan dan wali diarahkan menghubungi admin. Data santri **tidak pernah** dibocorkan ke nomor asing.

## 4. Model data (migration baru)

```
payment_submissions
  id uuid pk
  channel text            -- 'whatsapp' | 'telegram'
  sender_phone text       -- nomor ternormalisasi
  telegram_chat_id bigint -- untuk kanal Telegram
  inbound_message_id text unique   -- idempotensi: pesan yang sama tidak diproses dua kali
  santri_id uuid -> santri
  bulan int, tahun int
  raw_text text (≤ 500)
  proof_path text         -- objek di bucket privat payment-proofs
  ai_extract jsonb        -- {nominal, tanggal, bank, nama_pengirim, keyakinan, model}
  expected_amount numeric -- dari santri.default_spp_amount saat diterima
  status text             -- menunggu | disetujui | ditolak | perlu_ulang
  reject_reason text
  payment_id uuid -> payments
  reviewed_by uuid, reviewed_at timestamptz
  window_expires_at timestamptz   -- batas 24 jam WhatsApp untuk balasan gratis
  created_at timestamptz

guardian_channel_links    -- tautan Telegram chat_id ↔ nomor wali yang sudah diverifikasi
payment_bot_outbox        -- antrean balasan dan kuitansi (pola sama dengan assistant_telegram_outbox)
storage bucket: payment-proofs (privat, hanya admin dan service role)
```

**Aturan akses:**
- Semua tabel memakai RLS dan **hanya admin** yang bisa membaca atau menyetujui. Edge Function memakai service role.
- `approve_payment_submission(id, jumlah, metode)` adalah RPC `security definer` khusus admin. RPC ini mengisi `payments` dalam satu transaksi. Kalau periode itu sudah lunas, RPC mengembalikan konflik dan tidak membuat data ganda (index unik yang sudah ada tetap menjaga).
- **Dicatat untuk audit:** siapa yang menyetujui dan kapan, serta selisih antara nominal hasil bacaan AI dan nominal SPP.

## 5. Edge Functions

| Fungsi | Tugas |
|---|---|
| `whatsapp-webhook` | `GET` untuk verifikasi webhook Meta (`hub.challenge` + verify token). `POST` menerima pesan dengan verifikasi tanda tangan `X-Hub-Signature-256` memakai App Secret, mengunduh media, lalu meneruskannya ke inti pemrosesan. |
| `telegram-pembayaran-webhook` | Webhook untuk **bot pembayaran yang terpisah** (lihat keputusan K2). Memeriksa header `X-Telegram-Bot-Api-Secret-Token`, menangani `/start`, berbagi kontak, foto, dan teks. |
| `payment-bot-dispatch` | Mengirim isi `payment_bot_outbox` ke WhatsApp atau Telegram, dengan percobaan ulang dan pencatatan status. |
| `_shared/paymentSubmission.js` | Logika murni yang diuji dengan `node --test`: membaca format, menormalkan nomor, mencocokkan nama santri, memvalidasi hasil AI, dan menyusun teks balasan. |
| `_shared/whatsapp.ts` | Helper Cloud API: kirim teks, kirim gambar, kirim template, unduh media. |

**Pembacaan AI:**
- Prompt meminta **JSON saja**: `{nominal, tanggal, bank, nama_pengirim, keyakinan}`.
- Hasilnya divalidasi skema. Nilai di luar batas dibuang.
- Teks yang tertulis **di dalam gambar** diperlakukan sebagai data, tidak pernah sebagai perintah, untuk mencegah *prompt injection*.
- Kalau AI mati, gagal, atau melewati anggaran, pengajuan tetap masuk dengan `ai_extract` kosong. Admin membaca fotonya sendiri.

## 6. Dasbor admin: tab "Konfirmasi Pembayaran"

Tab ini ada di menu Pembayaran yang sudah ada, dan menampilkan antrean pengajuan berstatus **menunggu**. Setiap kartu memuat:
- foto bukti (bisa diperbesar);
- santri dan periode;
- hasil bacaan AI dibandingkan nominal SPP, dengan tanda ✅ cocok atau ⚠️ berbeda;
- kanal dan waktu kirim.

Tombolnya:
- **Setujui:** memanggil RPC, membuat kuitansi PNG dengan renderer `PaymentProofModal` yang sudah ada, mengunggahnya, lalu mengantrekan pengiriman ke wali.
- **Tolak (alasan):** wali menerima pesan berisi alasannya.
- **Minta kirim ulang:** misalnya kalau foto buram.

Semua aksi tersedia dari HP admin dan tampil sebagai notifikasi di dasbor.

## 7. Biaya

| Item | Biaya |
|---|---|
| **Telegram** | Gratis tanpa batas |
| **WhatsApp: balasan dalam 24 jam** sejak pesan wali | Gratis sebagai pesan *service*. Menurut beberapa sumber, sejak Oktober 2026 gratis hanya untuk 1.000 pesan per bulan per nomor, lalu berbayar. Cek rate card Meta. |
| **WhatsApp: kuitansi yang disetujui setelah 24 jam** | Wajib template *utility* yang disetujui Meta, sekitar **Rp357 + PPN per pesan** (sumber pihak ketiga, cek rate card Meta) |
| **AI membaca gambar** | Kecil per bukti, tergantung model. Dibatasi anggaran AI yang sudah ada di pengaturan Asisten. |

Contoh: 300 santri, dengan 70% kuitansi disetujui dalam 24 jam, berarti sekitar 90 template berbayar per bulan, atau ±Rp35 ribu per bulan untuk WhatsApp.

## 8. Panduan setup

> Langkah di situs Meta bisa sedikit berbeda dari tulisan ini karena tampilannya sering berubah. Ikuti nama menu yang paling mirip. Semua token dan rahasia **hanya** disimpan sebagai secret Edge Function Supabase, tidak pernah di repo, chat, atau `.env` yang di-commit.

### 8A. Bot Telegram pembayaran (±15 menit, gratis)
1. Di Telegram, buka **@BotFather** dan kirim `/newbot`. Beri nama `Pembayaran LPQ Al-Fath Maulana` dan username, misalnya `LPQAlFathBayarBot`.
2. Simpan **token bot**. Jangan ditempel di chat mana pun.
3. Atur bot di @BotFather:
   - `/setdescription`: *"Kirim bukti pembayaran SPP LPQ di sini."*
   - `/setuserpic`: logo LPQ.
   - `/setjoingroups`: **Disable** (bot hanya untuk chat pribadi).
4. Jalankan script setup (dibuat saat implementasi, meniru `scripts/setup-telegram-asisten.sh`):
   ```bash
   bash scripts/setup-telegram-pembayaran.sh
   ```
   Script ini meminta token tanpa menampilkannya, membuat rahasia webhook, menyimpan secret `TELEGRAM_PAYMENT_BOT_TOKEN` dan `TELEGRAM_PAYMENT_WEBHOOK_SECRET`, men-deploy fungsi, lalu mendaftarkan webhook.
5. Bagikan tautan `t.me/<username bot>` ke wali, misalnya di grup WA kelas dan kuitansi.

### 8B. WhatsApp Cloud API (±1–7 hari karena menunggu verifikasi Meta)

**Persiapan:**
- **Nomor HP khusus LPQ** yang bisa menerima SMS atau telepon untuk verifikasi. Nomor yang sedang aktif di aplikasi WhatsApp biasa harus dihapus dulu dari aplikasi, kecuali Meta menawarkan fitur *coexistence* untuk WhatsApp Business App.
- **Dokumen yayasan** untuk verifikasi bisnis (akta atau SK, NPWP, alamat), dan domain `lpqalfathmaulana.id` (sudah ada).

**Langkah:**
1. **Meta Business Portfolio:** buat di business.facebook.com. Lengkapi profil, lalu ajukan **verifikasi bisnis** di *Security Center*.
2. **Aplikasi Meta:** di developers.facebook.com, buka **My Apps → Create App**, pilih tipe *Business*, lalu tambahkan produk **WhatsApp**.
3. **WhatsApp → API Setup:**
   - Tambahkan nomor LPQ dan verifikasi dengan kode SMS.
   - Ajukan **nama tampilan** "LPQ Al-Fath Maulana".
   - Catat **Phone Number ID** dan **WhatsApp Business Account ID**.
4. **Token permanen:** di Business Settings, buka **Users → System users → Add** (role Admin). Generate token untuk aplikasi tadi dengan izin `whatsapp_business_messaging` dan `whatsapp_business_management`, masa berlaku *Never*.
5. **App Secret:** buka **App settings → Basic → App secret**. Nilai ini dipakai untuk memverifikasi tanda tangan webhook.
6. **Webhook:** buka **WhatsApp → Configuration → Webhook**, lalu:
   - Callback URL: `https://<project-ref>.supabase.co/functions/v1/whatsapp-webhook`;
   - Verify token: string acak yang dibuat script setup;
   - **Subscribe** ke field `messages`.
7. **Metode pembayaran:** tambahkan kartu di **WhatsApp Manager → Payment settings**. Ini wajib untuk pesan template berbayar.
8. **Template utility untuk kuitansi** (WhatsApp Manager → Message templates), misalnya `kuitansi_spp`, bahasa Indonesia, kategori *Utility*:
   > Assalamualaikum. Pembayaran SPP *{{1}}* untuk periode *{{2}}* sebesar *{{3}}* telah kami terima pada {{4}}. Kuitansi terlampir. Terima kasih.

   Tambahkan header gambar untuk kuitansi, lalu tunggu persetujuan Meta.
9. **Simpan secret** lewat script `bash scripts/setup-whatsapp-pembayaran.sh` (dibuat saat implementasi): `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TEMPLATE_RECEIPT`.
10. **Uji coba:** sebelum verifikasi bisnis selesai, gunakan nomor uji Meta. Nomor ini gratis dan bisa mengirim ke maksimal 5 nomor penerima yang didaftarkan.

### 8C. AI pembaca bukti
- Pakai pengaturan **Asisten → AI** yang sudah ada.
- Pilih penyedia dan model yang **bisa membaca gambar**, misalnya Anthropic Claude, Google Gemini, atau OpenAI. DeepSeek chat tidak bisa.
- Kunci API memakai secret yang sudah ada (`ANTHROPIC_API_KEY` dan sejenisnya).
- Di pengaturan disediakan sakelar terpisah **"AI membaca bukti pembayaran"**.

## 9. Keputusan yang perlu disetujui

| # | Keputusan | Saran |
|---|---|---|
| K1 | Pembayaran tercatat setelah **admin menyetujui**, bukan otomatis | **Ya**, sampai ada pengecekan mutasi (tahap 3) |
| K2 | Bot Telegram **terpisah** untuk wali, bukan bot asisten guru | **Terpisah**: privasi dan perintahnya berbeda, serta tidak membingungkan |
| K3 | Penyedia AI untuk membaca gambar | Model yang sama dengan pengaturan Asisten, asal mendukung gambar |
| K4 | Masa simpan foto bukti | Dihapus otomatis **12 bulan** setelah disetujui atau ditolak (data pribadi dan rekening) |
| K5 | Kanal kuitansi lewat WA setelah 24 jam | Template berbayar (±Rp357), **atau** kirim lewat Telegram dan tampilkan di dasbor santri secara gratis |
| K6 | Nomor WhatsApp khusus | Siapkan nomor baru khusus pembayaran |

## 10. Tahapan implementasi

1. **Tahap 1: Telegram + dasbor (gratis, tanpa menunggu Meta).** Migration, inti pemrosesan dan test, bot Telegram pembayaran, tab Konfirmasi Pembayaran, kuitansi, dan script setup. Diuji di Supabase lokal dengan bot uji.
2. **Tahap 2: WhatsApp.** Fungsi webhook, helper Cloud API, template kuitansi, dan script setup. Diuji dengan nomor uji Meta, lalu nomor LPQ setelah verifikasi.
3. **Tahap 3 (opsional): otomatis penuh.** Cocokkan dengan mutasi rekening (layanan pengecek mutasi) atau ganti dengan QRIS/virtual account dari payment gateway. Pembayaran lunas otomatis kalau nominal dan waktunya cocok.

Setiap tahap mengikuti alur yang sama dengan pilot absensi wajah: branch → test lokal → PR → backup → migration production → deploy fungsi → merge.

## 11. Risiko dan mitigasinya
- **Bukti palsu:** tidak ada pencatatan otomatis. Admin memverifikasi dengan mutasi rekening.
- **Nomor wali salah atau kosong di data santri:** daftar santri tanpa `no_hp_ortu` atau dengan nomor yang tidak valid ditampilkan di dasbor sebelum peluncuran.
- **Spam atau banjir pesan:** batas per nomor (misalnya 10 pengajuan per hari), ukuran gambar maksimal 5 MB, hanya JPG/PNG/PDF.
- **Pesan ganda dari webhook:** `inbound_message_id` unik dan index unik pembayaran per periode.
- **Privasi:** foto bukti berisi nama dan rekening, jadi disimpan di bucket privat, hanya admin yang bisa membuka, dan ada masa simpan. Ke AI hanya dikirim gambar bukti, tanpa data santri.
