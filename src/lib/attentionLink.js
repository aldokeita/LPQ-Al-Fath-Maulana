// Tautan dari Telegram: /dashboard?perhatian=<santri_id|semua> membuka panel Perlu Perhatian dan,
// bila ada, kartu santri tersebut. Tujuan disimpan di sessionStorage agar tetap berlaku setelah login.
const KEY = 'lpq-perhatian-target';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const parseAttentionTarget = (search) => {
  const value = new URLSearchParams(search || '').get('perhatian');
  if (!value) return null;
  return value === 'semua' || UUID.test(value) ? value.toLowerCase() : null;
};

export const rememberAttentionTarget = (search) => {
  const target = parseAttentionTarget(search);
  if (!target) return;
  try { window.sessionStorage.setItem(KEY, target); } catch { /* penyimpanan sesi tidak tersedia */ }
};

export const peekAttentionTarget = () => {
  if (typeof window === 'undefined') return null;
  const fromUrl = parseAttentionTarget(window.location.search);
  if (fromUrl) return fromUrl;
  try {
    const stored = window.sessionStorage.getItem(KEY);
    return stored === 'semua' || UUID.test(stored || '') ? stored : null;
  } catch {
    return null;
  }
};

export const clearAttentionTarget = () => {
  try { window.sessionStorage.removeItem(KEY); } catch { /* penyimpanan sesi tidak tersedia */ }
  const url = new URL(window.location.href);
  if (url.searchParams.has('perhatian')) {
    url.searchParams.delete('perhatian');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
};
