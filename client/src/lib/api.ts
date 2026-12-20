const TOKEN_KEY = 'koperasi_pt_abc_token';
const USER_KEY = 'koperasi_pt_abc_user';

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setAuthSession(token: string, user: unknown): void {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function clearAuthSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser<T>(): T | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function apiFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    if (res.status === 401 && !url.includes('/api/auth/login')) {
      clearAuthSession();
      window.location.reload();
    }
    const errMsg = data.error
      ? String(data.error)
      : res.status === 500
      ? 'Terjadi kesalahan koneksi ke server backend (port 3000). Pastikan server backend berjalan atau akses langsung http://localhost:3000.'
      : `Request gagal (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export function formatRp(val: number | string | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 'Rp 0';
  return 'Rp ' + n.toLocaleString('id-ID');
}

export function formatRpCompact(val: number): string {
  if (!Number.isFinite(val)) return 'Rp 0';
  if (Math.abs(val) >= 1_000_000_000) {
    return `Rp ${(val / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
  }
  if (Math.abs(val) >= 1_000_000) {
    return `Rp ${(val / 1_000_000).toFixed(1).replace('.', ',')} Jt`;
  }
  return formatRp(val);
}

export function formatDateID(iso: string | null | undefined): string {
  if (!iso) return '-';
  const clean = iso.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function terbilangID(nilai: number): string {
  if (!Number.isFinite(nilai)) return 'Nol Rupiah';
  const n = Math.floor(Math.abs(nilai));
  if (n === 0) return 'Nol Rupiah';
  if (n > Number.MAX_SAFE_INTEGER) return 'Nominal Melebihi Batas';
  const satuan = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
  const convert = (x: number): string => {
    if (x < 12) return satuan[x];
    if (x < 20) return `${convert(x - 10)} Belas`;
    if (x < 100) return `${convert(Math.floor(x / 10))} Puluh${x % 10 ? ' ' + convert(x % 10) : ''}`;
    if (x < 200) return `Seratus${x % 100 ? ' ' + convert(x % 100) : ''}`;
    if (x < 1000) return `${convert(Math.floor(x / 100))} Ratus${x % 100 ? ' ' + convert(x % 100) : ''}`;
    if (x < 2000) return `Seribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`;
    if (x < 1000000) return `${convert(Math.floor(x / 1000))} Ribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`;
    if (x < 1000000000) return `${convert(Math.floor(x / 1000000))} Juta${x % 1000000 ? ' ' + convert(x % 1000000) : ''}`;
    if (x < 1000000000000) return `${convert(Math.floor(x / 1000000000))} Miliar${x % 1000000000 ? ' ' + convert(x % 1000000000) : ''}`;
    return `${convert(Math.floor(x / 1000000000000))} Triliun${x % 1000000000000 ? ' ' + convert(x % 1000000000000) : ''}`;
  };
  return `${convert(n).trim()} Rupiah`;
}

export function formatPlafonLabel(persen: number): string {
  const num = Number(persen || 0);
  if (!Number.isFinite(num) || num <= 0) return '0%';
  const mul = num / 100;
  const mulStr = Number.isInteger(mul) ? `${mul}x` : `${mul.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}x`;
  return `${num}% (${mulStr})`;
}

export function getCurrentPeriode(): string {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const token = getToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    if (res.status === 401) {
      clearAuthSession();
      window.location.reload();
    }
    const text = await res.text();
    let msg = `Gagal mengunduh berkas (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (text) msg = text;
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function todayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function inferAttachmentMime(filename: string, rawType: string): string {
  if (rawType && rawType !== 'application/octet-stream') return rawType;
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return rawType || 'application/octet-stream';
}

export async function openAuthenticatedAttachment(filename: string): Promise<void> {
  // Jangan pakai fitur 'noopener,noreferrer' di window.open karena membuat return value selalu null
  // (tab about:blank terbuka tapi tidak pernah diarahkan ke blob URL).
  const win = window.open('about:blank', '_blank');
  if (win) {
    try {
      win.opener = null;
      win.document.title = `Memuat ${filename}...`;
      win.document.body.innerHTML =
        '<p style="font-family:system-ui,sans-serif;padding:24px;color:#334155">Memuat dokumen...</p>';
    } catch {
      // Abaikan jika browser membatasi akses DOM tab baru
    }
  }

  const token = getToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`/api/uploads/${encodeURIComponent(filename)}`, { headers });
  } catch (err) {
    win?.close();
    throw err;
  }

  if (!res.ok) {
    win?.close();
    const text = await res.text();
    let msg = `Berkas lampiran tidak dapat dibuka (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (text) msg = text;
    }
    throw new Error(msg);
  }

  const rawBlob = await res.blob();
  const mime = inferAttachmentMime(filename, rawBlob.type);
  const blob = mime !== rawBlob.type ? new Blob([rawBlob], { type: mime }) : rawBlob;
  const objectUrl = URL.createObjectURL(blob);

  if (win && !win.closed) {
    win.location.replace(objectUrl);
  } else {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(objectUrl), 300_000);
}
