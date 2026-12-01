-- Asisten: pesan Telegram yang bisa langsung ditindaklanjuti.
--
-- 1. Ringkasan harian tidak lagi mengulang santri yang sudah dikabarkan lewat pesan "segera" hari itu.
-- 2. Setiap santri mendapat tombol "Sudah ditangani" (dicatat sebagai keputusan guru) dan "Lihat" yang
--    membuka kartunya di dasbor. Tombol disimpan di kolom tombol (inline keyboard Telegram).
-- 3. Tombol dasbor membuka panel Perlu Perhatian (?perhatian=...), bukan dasbor umum.
-- 4. Baris santri memuat konteks: sejak kapan absen, batas jilid, standar kehadiran.
-- 5. Ringkasan harian memuat kabar baik: santri yang kembali hadir dan yang naik jilid hari ini.
-- 6. Tanggal ditulis "Selasa, 1 Desember"; nama kelas di pengingat ulang tahun hanya bila guru punya >1 kelas.

alter table public.assistant_telegram_outbox add column if not exists tombol jsonb;

-- "12 Nov"
create or replace function public.assistant_telegram_short_date(p_date date)
returns text
language sql
immutable
as $$
  select extract(day from p_date)::int || ' '
    || (array['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])[extract(month from p_date)::int];
$$;

-- Satu baris ringkas untuk seluruh perkara satu santri, mis.
-- "🔴 <b>Aira</b> — 📅 absen 6× sejak 12 Nov · 📘 48 hari di Jilid 2A (batas 30)".
create or replace function public.assistant_telegram_santri_line(p_items jsonb)
returns text
language sql
immutable
as $$
  with x as (select value as i from jsonb_array_elements(p_items)),
  parts as (
    select
      (select string_agg(p, ' · ') from (
        select format('absen %s× sejak %s', max((i#>>'{detail,streak}')::int),
            public.assistant_telegram_short_date(min((i#>>'{detail,episode_start}')::date))) as p
          from x where i->>'rule' = 'absen_beruntun' having count(*) > 0
        union all
        select format('hadir %s%% (min %s%%)', min((i#>>'{detail,percent}')::int), max((i#>>'{detail,min_percent}')::int))
          from x where i->>'rule' = 'kehadiran_bulanan' having count(*) > 0
      ) a) as kehadiran,
      (select format('%s hari di %s (batas %s)', max((i#>>'{detail,days}')::int), min(i#>>'{detail,jilid}'), max((i#>>'{detail,threshold}')::int))
         from x where i->>'rule' = 'jilid_lama' having count(*) > 0) as jilid,
      exists (select 1 from x where i->>'rule' = 'hafalan_wajib_belum_lulus') as hafalan_wajib,
      exists (select 1 from x where i->>'rule' = 'hafalan_macet') as hafalan_macet,
      exists (select 1 from x where i->>'rule' = 'murojaah_belum_ditinjau') as murojaah,
      exists (select 1 from x where i->>'tingkat' = 'tinggi') as tinggi,
      (select public.assistant_telegram_first_name(i) from x limit 1) as nama
  )
  select (case when tinggi then '🔴' else '🟡' end) || ' <b>' || public.assistant_telegram_escape(nama) || '</b> — '
    || concat_ws(' · ',
      case when kehadiran is not null then '📅 ' || kehadiran end,
      case when jilid is not null then '📘 ' || public.assistant_telegram_escape(jilid) end,
      case when hafalan_wajib then '🌱 hafalan wajib belum lulus' when hafalan_macet then '🌱 hafalan macet' end,
      case when murojaah then '🎙 setoran menunggu ditinjau' end)
  from parts;
$$;

-- Tombol per santri (paling banyak 6): "✅ Nama ditangani" + "🔎 Lihat", lalu satu tombol ke panel.
create or replace function public.assistant_telegram_keyboard(p_items jsonb, p_url text)
returns jsonb
language sql
immutable
as $$
  with per_santri as (
    select x->>'santri_id' as santri_id,
      bool_or(x->>'tingkat' = 'tinggi') as tinggi,
      min(public.assistant_telegram_first_name(x)) as nama
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
    group by x->>'santri_id'
  ),
  shown as (
    select *, row_number() over (order by tinggi desc, nama) as rn from per_santri
  ),
  rows as (
    select rn, jsonb_build_array(
        jsonb_build_object('text', '✅ ' || left(nama, 24) || ' ditangani', 'callback_data', 'd:' || santri_id))
      || case when p_url ~ '^https://' then jsonb_build_array(
        jsonb_build_object('text', '🔎 Lihat', 'url', p_url || '?perhatian=' || santri_id)) else '[]'::jsonb end as r
    from shown where rn <= 6
  )
  select coalesce((select jsonb_agg(r order by rn) from rows), '[]'::jsonb)
    || case when p_url ~ '^https://' then jsonb_build_array(jsonb_build_array(
         jsonb_build_object('text', '📋 Buka Perlu Perhatian', 'url', p_url || '?perhatian=semua'))) else '[]'::jsonb end;
$$;

-- Kabar baik untuk guru (memakai klaim JWT guru yang sedang diproses): santri yang hadir lagi hari ini
-- setelah peringatan absen dalam 30 hari terakhir, dan santri yang naik jilid hari ini.
create or replace function public.assistant_telegram_good_news(p_today date)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with kembali as (
    select distinct on (a.santri_id) a.santri_id,
      coalesce(nullif(btrim(s.nama_panggilan), ''), split_part(btrim(s.nama_lengkap), ' ', 1)) as nama
    from public.assistant_alerts a
    join public.santri s on s.id = a.santri_id
    where a.rule = 'absen_beruntun' and not a.senyap
      and a.created_at > now() - interval '30 days'
      and public.guru_has_class_access(a.class_id)
      and (a.detail->>'last_absent')::date < p_today
      and exists (select 1 from public.attendance t where t.user_id = a.santri_id and t.attendance_date = p_today)
    order by a.santri_id
  ),
  naik as (
    select distinct on (h.santri_id) h.santri_id, h.to_jilid,
      coalesce(nullif(btrim(s.nama_panggilan), ''), split_part(btrim(s.nama_lengkap), ' ', 1)) as nama
    from public.jilid_history h
    join public.santri s on s.id = h.santri_id and s.deleted_at is null
    where (h.changed_at at time zone 'Asia/Jakarta')::date = p_today
      and exists (
        select 1 from public.class_memberships cm
        where cm.santri_id = h.santri_id and cm.status = 'active' and public.guru_has_class_access(cm.class_id))
    order by h.santri_id, h.changed_at desc
  ),
  lines as (
    select 0 as k, nama, '✅ <b>' || public.assistant_telegram_escape(nama) || '</b> kembali hadir' as line from kembali
    union all
    select 1, nama, '⬆️ <b>' || public.assistant_telegram_escape(nama) || '</b> naik ke ' || public.assistant_telegram_escape(to_jilid) from naik
  )
  select E'🌟 <b>Kabar baik</b>\n' || string_agg(line, E'\n' order by k, nama)
  from (select * from lines order by k, nama limit 8) l
  having count(*) > 0;
$$;

revoke all on function public.assistant_telegram_good_news(date) from public, anon, authenticated;

create or replace function public.assistant_telegram_enqueue(p_now timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_settings jsonb := public.get_assistant_settings();
  v_today date := (p_now at time zone 'Asia/Jakarta')::date;
  v_hour int := extract(hour from p_now at time zone 'Asia/Jakarta')::int;
  v_url text := v_settings#>>'{notifications,dashboard_url}';
  v_prev_claims text := current_setting('request.jwt.claims', true);
  v_inserted int := 0;
  v_n int;
  r record;
  v_items jsonb;
  v_new jsonb;
  v_new_ids uuid[];
  v_rest jsonb;
  v_santri int;
  v_tinggi int;
  v_kelas text;
  v_single_class text;
  v_sudah text;
  v_kabar text;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = 'insufficient_privilege';
  end if;
  if (v_settings->>'silent_mode')::boolean
     or not coalesce((v_settings#>>'{notifications,telegram_enabled}')::boolean, false) then
    return 0;
  end if;

  for r in
    select tl.user_id, up.role::text as role
    from public.telegram_links tl
    join public.user_profiles up on up.id = tl.user_id
    where tl.active and up.status = 'active' and up.role::text in ('admin', 'guru')
  loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    v_items := coalesce(public.get_assistant_attention(null)->'items', '[]'::jsonb);

    -- Prioritas tinggi: satu pesan berisi santri tinggi yang belum diberitahukan hari ini.
    with santri_tinggi as (
      select x->>'santri_id' as santri_id
      from jsonb_array_elements(v_items) x
      group by x->>'santri_id'
      having bool_or(x->>'tingkat' = 'tinggi')
        and not exists (
          select 1 from public.assistant_telegram_outbox o
          where o.user_id = r.user_id and o.jenis = 'segera'
            and (o.created_at at time zone 'Asia/Jakarta')::date = v_today
            and o.alert_ids && array_agg((x->>'alert_id')::uuid))
    )
    select coalesce(jsonb_agg(x), '[]'::jsonb), array_agg((x->>'alert_id')::uuid order by x->>'alert_id')
    into v_new, v_new_ids
    from jsonb_array_elements(v_items) x
    where x->>'santri_id' in (select santri_id from santri_tinggi);

    if jsonb_array_length(v_new) > 0 then
      select count(distinct x->>'santri_id') into v_santri from jsonb_array_elements(v_new) x;
      select case when count(distinct x->>'nama_kelas') = 1 then min(x->>'nama_kelas') end
      into v_single_class from jsonb_array_elements(v_new) x;
      insert into public.assistant_telegram_outbox (user_id, jenis, alert_ids, pesan, tautan, tombol, dedupe_key)
      values (r.user_id, 'segera', v_new_ids,
        format(E'🔴 <b>Perlu perhatian segera</b> · %s santri%s\n\n%s',
          v_santri,
          case when v_single_class is not null then E'\n<i>' || public.assistant_telegram_escape(v_single_class) || '</i>' else '' end,
          public.assistant_telegram_list(v_new)),
        v_url,
        public.assistant_telegram_keyboard(v_new, v_url),
        'segera:' || v_today || ':' || md5(array_to_string(v_new_ids, ',')))
      on conflict (user_id, dedupe_key) do nothing;
      get diagnostics v_n = row_count;
      v_inserted := v_inserted + v_n;
    end if;

    -- Ringkasan harian untuk guru, sekali sehari setelah jam ringkasan. Santri yang sudah dikabarkan
    -- lewat pesan "segera" hari ini cukup disebut namanya, tidak diulang barisnya.
    if r.role = 'guru' and v_hour >= (v_settings#>>'{notifications,summary_hour}')::int
       and not exists (select 1 from public.assistant_telegram_outbox o
         where o.user_id = r.user_id and o.dedupe_key = 'ringkasan:' || v_today) then
      with sudah as (
        select distinct a.santri_id::text as santri_id
        from public.assistant_telegram_outbox o
        join public.assistant_alerts a on a.id = any (o.alert_ids)
        where o.user_id = r.user_id and o.jenis = 'segera'
          and (o.created_at at time zone 'Asia/Jakarta')::date = v_today
      )
      select coalesce(jsonb_agg(x) filter (where x->>'santri_id' not in (select santri_id from sudah)), '[]'::jsonb),
        string_agg(distinct public.assistant_telegram_escape(public.assistant_telegram_first_name(x)), ', ')
          filter (where x->>'santri_id' in (select santri_id from sudah))
      into v_rest, v_sudah
      from jsonb_array_elements(v_items) x;

      v_kabar := public.assistant_telegram_good_news(v_today);

      if jsonb_array_length(v_rest) > 0 or v_kabar is not null then
        select count(distinct x->>'santri_id'),
          count(distinct x->>'santri_id') filter (where x->>'tingkat' = 'tinggi'),
          case when count(distinct x->>'nama_kelas') = 1 then min(x->>'nama_kelas') end
        into v_santri, v_tinggi, v_kelas
        from jsonb_array_elements(v_items) x;

        insert into public.assistant_telegram_outbox (user_id, jenis, alert_ids, pesan, tautan, tombol, dedupe_key)
        values (r.user_id, 'ringkasan',
          array(select (x->>'alert_id')::uuid from jsonb_array_elements(v_items) x),
          concat_ws(E'\n\n',
            format(E'📋 <b>Ringkasan hari ini</b> · %s\n%s%s',
              public.indonesian_day_month(v_today),
              case when v_santri > 0
                then format('%s santri perlu perhatian%s', v_santri,
                  case when v_tinggi > 0 then format(', %s prioritas tinggi', v_tinggi) else '' end)
                else 'Tidak ada santri yang perlu perhatian.' end,
              case when v_kelas is not null then E'\n<i>' || public.assistant_telegram_escape(v_kelas) || '</i>' else '' end),
            case when jsonb_array_length(v_rest) > 0 then public.assistant_telegram_list(v_rest) end,
            case when v_sudah is not null then '<i>Sudah dikabarkan tadi: ' || v_sudah || '.</i>' end,
            v_kabar),
          v_url,
          public.assistant_telegram_keyboard(v_rest, v_url),
          'ringkasan:' || v_today)
        on conflict (user_id, dedupe_key) do nothing;
        get diagnostics v_n = row_count;
        v_inserted := v_inserted + v_n;
      end if;
    end if;
  end loop;

  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);
  return v_inserted;
end;
$$;

-- Pengingat ulang tahun: tanggal lengkap, nama kelas hanya bila guru punya lebih dari satu kelas.
create or replace function public.assistant_telegram_birthday_enqueue(p_now timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_settings jsonb := public.get_assistant_settings();
  v_today date := (p_now at time zone 'Asia/Jakarta')::date;
  v_url text := v_settings#>>'{notifications,dashboard_url}';
  v_n int;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = 'insufficient_privilege';
  end if;
  if (v_settings->>'silent_mode')::boolean
     or not coalesce((v_settings#>>'{notifications,telegram_enabled}')::boolean, false)
     or extract(hour from p_now at time zone 'Asia/Jakarta')::int < 7 then
    return 0;
  end if;

  insert into public.assistant_telegram_outbox (user_id, jenis, pesan, tautan, tombol, dedupe_key)
  select g.user_id, 'ultah',
    E'🎉 <b>Pengingat ulang tahun santri</b>\n\n' || g.lines
      || E'\n\nKartu ucapan bisa dibuat dari menu <b>Kartu Santri</b> di dasbor.',
    v_url,
    case when v_url ~ '^https://' then jsonb_build_array(jsonb_build_array(
      jsonb_build_object('text', '🎨 Buat kartu ucapan', 'url', v_url))) end,
    'ultah:' || v_today
  from (
    select tl.user_id,
      string_agg(format('🎂 <b>%s</b>%s — %s, %s%s',
          public.assistant_telegram_escape(x.nama),
          case when x.jumlah_kelas > 1 then ' (' || public.assistant_telegram_escape(x.kelas) || ')' else '' end,
          case x.sisa when 1 then 'besok' else x.sisa || ' hari lagi' end,
          public.indonesian_day_month(x.tanggal),
          case when x.usia > 0 then ' · ' || x.usia || ' tahun' else '' end),
        E'\n' order by x.sisa, x.nama) as lines
    from public.telegram_links tl
    join public.user_profiles up on up.id = tl.user_id and up.status = 'active' and up.role::text = 'guru'
    join lateral (
      select y.*, (select count(*) from public.classes c2 where c2.id_guru = tl.user_id and c2.deleted_at is null) as jumlah_kelas
      from (
        select distinct on (s.id) s.id,
          coalesce(nullif(btrim(s.nama_panggilan), ''), split_part(btrim(s.nama_lengkap), ' ', 1)) as nama,
          c.nama_kelas as kelas,
          b.tanggal,
          b.tanggal - v_today as sisa,
          extract(year from b.tanggal)::int - extract(year from s.tanggal_lahir)::int as usia
        from public.classes c
        join public.class_memberships cm on cm.class_id = c.id and cm.status = 'active'
        join public.santri s on s.id = cm.santri_id and s.deleted_at is null and s.tanggal_lahir is not null
        cross join lateral (select public.santri_next_birthday(s.tanggal_lahir, v_today) as tanggal) b
        where c.id_guru = tl.user_id and c.deleted_at is null and b.tanggal - v_today in (1, 3)
        order by s.id, c.nama_kelas
      ) y
    ) x on true
    where tl.active
    group by tl.user_id
  ) g
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.assistant_telegram_birthday_enqueue(timestamptz) from public, anon, authenticated;
grant execute on function public.assistant_telegram_birthday_enqueue(timestamptz) to service_role;

drop function if exists public.assistant_telegram_claim(integer, timestamptz);

create function public.assistant_telegram_claim(p_limit integer default 30, p_now timestamptz default now())
returns table (id uuid, chat_id bigint, pesan text, tautan text, tombol jsonb)
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if extract(hour from p_now at time zone 'Asia/Jakarta')::int not between 6 and 20 then
    return;
  end if;
  return query
  with picked as (
    select o.id from public.assistant_telegram_outbox o
    join public.telegram_links tl on tl.user_id = o.user_id and tl.active
    where o.status = 'menunggu' and o.percobaan < 3 and o.created_at > p_now - interval '2 days'
    order by o.jenis = 'segera' desc, o.created_at
    limit greatest(1, least(coalesce(p_limit, 30), 100))
    for update of o skip locked
  ),
  bumped as (
    update public.assistant_telegram_outbox o set percobaan = o.percobaan + 1
    from picked where o.id = picked.id
    returning o.id, o.user_id, o.pesan, o.tautan, o.tombol
  )
  select b.id, tl.chat_id, b.pesan, b.tautan, b.tombol from bumped b join public.telegram_links tl on tl.user_id = b.user_id;
end;
$$;

revoke all on function public.assistant_telegram_claim(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.assistant_telegram_claim(integer, timestamptz) to service_role;

-- Tombol "Sudah ditangani" dari Telegram: menutup semua perkara terbuka satu santri atas nama pemilik chat.
create or replace function public.assistant_telegram_mark_handled(p_chat_id bigint, p_santri_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_prev_claims text := current_setting('request.jwt.claims', true);
  v_items jsonb;
  v_nama text;
  v_n int := 0;
  x jsonb;
begin
  select tl.user_id into v_user
  from public.telegram_links tl
  join public.user_profiles up on up.id = tl.user_id and up.status = 'active' and up.role::text in ('admin', 'guru')
  where tl.chat_id = p_chat_id and tl.active;
  if v_user is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_LINKED');
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_items := coalesce(public.get_assistant_attention(null)->'items', '[]'::jsonb);
  for x in select value from jsonb_array_elements(v_items) where value->>'santri_id' = p_santri_id::text loop
    v_nama := coalesce(v_nama, public.assistant_telegram_first_name(x));
    perform public.decide_assistant_alert((x->>'alert_id')::uuid, 'ditangani', 'Ditandai lewat Telegram');
    v_n := v_n + 1;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);

  if v_nama is null then
    select coalesce(nullif(btrim(s.nama_panggilan), ''), split_part(btrim(s.nama_lengkap), ' ', 1)) into v_nama
    from public.santri s where s.id = p_santri_id;
  end if;
  return jsonb_build_object('ok', true, 'ditutup', v_n, 'nama', coalesce(v_nama, 'Santri'));
end;
$$;

revoke all on function public.assistant_telegram_mark_handled(bigint, uuid) from public, anon, authenticated;
grant execute on function public.assistant_telegram_mark_handled(bigint, uuid) to service_role;
