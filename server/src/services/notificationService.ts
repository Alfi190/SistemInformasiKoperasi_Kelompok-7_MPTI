import type { Response } from 'express';
import { db, getNowIso } from '../db/database.js';
import type { UserRole } from '../middleware/auth.js';

export type NotificationType = 'info' | 'success' | 'warning' | 'danger';

export interface NotificationItem {
  id_notifikasi: number;
  judul: string;
  pesan: string;
  tipe: NotificationType;
  kategori: string;
  target_nav: string;
  referensi_id: string | null;
  is_read: number;
  created_at: string;
}

interface InternalNotification extends NotificationItem {
  key: string;
}

const sseClients = new Map<number, { role: UserRole; idAnggota: number | null; responses: Set<Response> }>();
const readStateByUser = new Map<number, Set<string>>();

function sendSseEvent(res: Response, event: string, data: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function stableNumericId(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) + 1;
}

function formatRpSimple(n: number): string {
  return `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
}

function getInternalNotificationsForRole(userId: number, role: UserRole, idAnggota: number | null): InternalNotification[] {
  const readSet = readStateByUser.get(userId) || new Set<string>();
  const raw: Array<Omit<NotificationItem, 'id_notifikasi' | 'is_read'> & { key: string }> = [];

  if (role === 'Pengurus') {
    const pendReg = db
      .prepare(`SELECT no_formulir, tgl_daftar FROM pendaftaran_anggota WHERE status_verifikasi = 'Menunggu' ORDER BY id_pendaftaran DESC LIMIT 10`)
      .all() as Array<{ no_formulir: string; tgl_daftar: string }>;
    for (const r of pendReg) {
      raw.push({
        key: `reg-${r.no_formulir}`,
        judul: 'Verifikasi Pendaftaran Anggota [I-1]',
        pesan: `Formulir ${r.no_formulir} menunggu pemeriksaan & verifikasi Pengurus.`,
        tipe: 'warning',
        kategori: 'VERIFIKASI',
        target_nav: 'anggota',
        referensi_id: r.no_formulir,
        created_at: r.tgl_daftar,
      });
    }

    const pendUpd = db
      .prepare(`SELECT p.no_perubahan, p.data_diubah, p.tgl_perubahan, a.nama_lengkap FROM perubahan_data_anggota p JOIN anggota a ON a.id_anggota = p.id_anggota WHERE p.status_verifikasi = 'Menunggu' ORDER BY p.id_perubahan DESC LIMIT 10`)
      .all() as Array<{ no_perubahan: string; data_diubah: string; tgl_perubahan: string; nama_lengkap: string }>;
    for (const r of pendUpd) {
      raw.push({
        key: `upd-${r.no_perubahan}`,
        judul: 'Verifikasi Perubahan Data [I-7]',
        pesan: `${r.nama_lengkap} mengajukan perubahan ${r.data_diubah} (${r.no_perubahan}).`,
        tipe: 'warning',
        kategori: 'PERUBAHAN_DATA',
        target_nav: 'anggota',
        referensi_id: r.no_perubahan,
        created_at: r.tgl_perubahan,
      });
    }

    const pendSimp = db
      .prepare(`SELECT ts.no_transaksi, ts.jenis_simpanan, ts.jenis_transaksi, ts.nominal, ts.tgl_transaksi, a.nama_lengkap FROM transaksi_simpanan ts JOIN anggota a ON a.id_anggota = ts.id_anggota WHERE ts.status_verifikasi = 'Menunggu' ORDER BY ts.id_transaksi DESC LIMIT 10`)
      .all() as Array<{ no_transaksi: string; jenis_simpanan: string; jenis_transaksi: string; nominal: number; tgl_transaksi: string; nama_lengkap: string }>;
    for (const r of pendSimp) {
      raw.push({
        key: `simp-${r.no_transaksi}`,
        judul: r.jenis_transaksi === 'Penarikan' ? 'Verifikasi Penarikan Simpanan [I-6]' : 'Verifikasi Setoran Simpanan [I-3]',
        pesan: `${r.nama_lengkap} - ${r.jenis_transaksi} ${r.jenis_simpanan} ${formatRpSimple(r.nominal)} (${r.no_transaksi}).`,
        tipe: 'warning',
        kategori: 'VERIFIKASI',
        target_nav: 'simpanan',
        referensi_id: r.no_transaksi,
        created_at: r.tgl_transaksi,
      });
    }

    const pendPay = db
      .prepare(`SELECT pa.no_bukti, pa.total_dibayar, pa.tgl_bayar, a.nama_lengkap FROM pembayaran_angsuran pa JOIN anggota a ON a.id_anggota = pa.id_anggota WHERE pa.status_verifikasi = 'Menunggu' ORDER BY pa.id_pembayaran DESC LIMIT 10`)
      .all() as Array<{ no_bukti: string; total_dibayar: number; tgl_bayar: string; nama_lengkap: string }>;
    for (const r of pendPay) {
      raw.push({
        key: `pay-${r.no_bukti}`,
        judul: 'Verifikasi Pembayaran Angsuran [I-5]',
        pesan: `${r.nama_lengkap} membayar angsuran ${formatRpSimple(r.total_dibayar)} (${r.no_bukti}).`,
        tipe: 'warning',
        kategori: 'VERIFIKASI',
        target_nav: 'cicilan',
        referensi_id: r.no_bukti,
        created_at: r.tgl_bayar,
      });
    }

    const readyDisburse = db
      .prepare(`SELECT pj.no_pinjaman, pj.jumlah_disetujui, pj.tgl_keputusan, a.nama_lengkap FROM pinjaman pj JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan JOIN anggota a ON a.id_anggota = pp.id_anggota WHERE pj.keputusan = 'Disetujui' AND pj.status_pencairan = 'Belum Dicairkan' ORDER BY pj.id_pinjaman DESC LIMIT 10`)
      .all() as Array<{ no_pinjaman: string; jumlah_disetujui: number; tgl_keputusan: string; nama_lengkap: string }>;
    for (const r of readyDisburse) {
      raw.push({
        key: `disb-${r.no_pinjaman}`,
        judul: 'Pinjaman Siap Dicairkan [O-4]',
        pesan: `Pinjaman ${r.no_pinjaman} (${r.nama_lengkap}) ${formatRpSimple(r.jumlah_disetujui)} telah disetujui Manajer.`,
        tipe: 'info',
        kategori: 'PINJAMAN',
        target_nav: 'keputusan',
        referensi_id: r.no_pinjaman,
        created_at: r.tgl_keputusan,
      });
    }
  } else if (role === 'Manajer') {
    const pendLoan = db
      .prepare(`SELECT pp.no_pengajuan, pp.nominal_diajukan, pp.tgl_pengajuan, pp.status_pengajuan, a.nama_lengkap FROM pengajuan_pinjaman pp JOIN anggota a ON a.id_anggota = pp.id_anggota WHERE pp.status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan') ORDER BY pp.id_pengajuan DESC LIMIT 15`)
      .all() as Array<{ no_pengajuan: string; nominal_diajukan: number; tgl_pengajuan: string; status_pengajuan: string; nama_lengkap: string }>;
    for (const r of pendLoan) {
      raw.push({
        key: `loan-${r.no_pengajuan}-${r.status_pengajuan}`,
        judul: 'Pengajuan Pinjaman Menunggu Keputusan [I-4]',
        pesan: `${r.nama_lengkap} mengajukan ${formatRpSimple(r.nominal_diajukan)} (${r.status_pengajuan}).`,
        tipe: 'warning',
        kategori: 'PINJAMAN',
        target_nav: 'keputusan',
        referensi_id: r.no_pengajuan,
        created_at: r.tgl_pengajuan,
      });
    }

    const pendO8 = db
      .prepare(`SELECT no_laporan, periode_awal, periode_akhir, status_rekonsiliasi, tgl_cetak FROM laporan_operasional WHERE status_pengesahan != 'Disahkan' ORDER BY id_laporan DESC LIMIT 5`)
      .all() as Array<{ no_laporan: string; periode_awal: string; periode_akhir: string; status_rekonsiliasi: string; tgl_cetak: string }>;
    for (const r of pendO8) {
      raw.push({
        key: `o8-${r.no_laporan}`,
        judul: 'Laporan Operasional [O-8] Menunggu Pengesahan',
        pesan: `${r.no_laporan} (${r.periode_awal} s.d. ${r.periode_akhir}) — Rekonsiliasi: ${r.status_rekonsiliasi}.`,
        tipe: r.status_rekonsiliasi === 'Seimbang' ? 'info' : 'warning',
        kategori: 'LAPORAN',
        target_nav: 'laporan',
        referensi_id: r.no_laporan,
        created_at: r.tgl_cetak,
      });
    }
  } else if (role === 'Anggota' && idAnggota) {
    const loans = db
      .prepare(`SELECT pj.no_pinjaman, pj.keputusan, pj.status_pencairan, pj.jumlah_disetujui, pj.tgl_keputusan FROM pinjaman pj JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan WHERE pp.id_anggota = ? ORDER BY pj.id_pinjaman DESC LIMIT 5`)
      .all(idAnggota) as Array<{ no_pinjaman: string; keputusan: string; status_pencairan: string; jumlah_disetujui: number; tgl_keputusan: string }>;
    for (const l of loans) {
      raw.push({
        key: `mloan-${l.no_pinjaman}-${l.keputusan}-${l.status_pencairan}`,
        judul: l.keputusan === 'Disetujui' ? 'Keputusan Pinjaman Disetujui [O-4]' : 'Keputusan Pinjaman Ditolak [O-4]',
        pesan:
          l.keputusan === 'Disetujui'
            ? `${l.no_pinjaman} sebesar ${formatRpSimple(l.jumlah_disetujui)} — Status pencairan: ${l.status_pencairan}.`
            : `Pengajuan ${l.no_pinjaman} ditolak oleh Manajer.`,
        tipe: l.keputusan === 'Disetujui' ? 'success' : 'danger',
        kategori: 'PINJAMAN',
        target_nav: 'pinjaman',
        referensi_id: l.no_pinjaman,
        created_at: l.tgl_keputusan,
      });
    }

    const recentSimp = db
      .prepare(`SELECT no_transaksi, jenis_simpanan, jenis_transaksi, nominal, status_verifikasi, tgl_transaksi FROM transaksi_simpanan WHERE id_anggota = ? ORDER BY id_transaksi DESC LIMIT 5`)
      .all(idAnggota) as Array<{ no_transaksi: string; jenis_simpanan: string; jenis_transaksi: string; nominal: number; status_verifikasi: string; tgl_transaksi: string }>;
    for (const s of recentSimp) {
      raw.push({
        key: `msimp-${s.no_transaksi}-${s.status_verifikasi}`,
        judul: `${s.jenis_transaksi} ${s.jenis_simpanan} (${s.status_verifikasi})`,
        pesan: `${s.no_transaksi} sebesar ${formatRpSimple(s.nominal)}.`,
        tipe: s.status_verifikasi === 'Terverifikasi' ? 'success' : s.status_verifikasi === 'Ditolak' ? 'danger' : 'info',
        kategori: 'SIMPANAN',
        target_nav: 'simpanan',
        referensi_id: s.no_transaksi,
        created_at: s.tgl_transaksi,
      });
    }

    const recentPay = db
      .prepare(`SELECT no_bukti, total_dibayar, status_verifikasi, tgl_bayar FROM pembayaran_angsuran WHERE id_anggota = ? ORDER BY id_pembayaran DESC LIMIT 5`)
      .all(idAnggota) as Array<{ no_bukti: string; total_dibayar: number; status_verifikasi: string; tgl_bayar: string }>;
    for (const p of recentPay) {
      raw.push({
        key: `mpay-${p.no_bukti}-${p.status_verifikasi}`,
        judul: `Angsuran ${p.status_verifikasi} [O-5]`,
        pesan: `${p.no_bukti} sebesar ${formatRpSimple(p.total_dibayar)}.`,
        tipe: p.status_verifikasi === 'Terverifikasi' ? 'success' : p.status_verifikasi === 'Ditolak' ? 'danger' : 'info',
        kategori: 'ANGSURAN',
        target_nav: 'cicilan',
        referensi_id: p.no_bukti,
        created_at: p.tgl_bayar,
      });
    }

    const recentUpd = db
      .prepare(`SELECT no_perubahan, data_diubah, status_verifikasi, tgl_perubahan FROM perubahan_data_anggota WHERE id_anggota = ? ORDER BY id_perubahan DESC LIMIT 5`)
      .all(idAnggota) as Array<{ no_perubahan: string; data_diubah: string; status_verifikasi: string; tgl_perubahan: string }>;
    for (const u of recentUpd) {
      raw.push({
        key: `mupd-${u.no_perubahan}-${u.status_verifikasi}`,
        judul: `Perubahan Data ${u.status_verifikasi} [O-7]`,
        pesan: `${u.data_diubah} (${u.no_perubahan}) berstatus ${u.status_verifikasi}.`,
        tipe: u.status_verifikasi === 'Terverifikasi' ? 'success' : u.status_verifikasi === 'Ditolak' ? 'danger' : 'info',
        kategori: 'PERUBAHAN_DATA',
        target_nav: 'anggota',
        referensi_id: u.no_perubahan,
        created_at: u.tgl_perubahan,
      });
    }
  }

  return raw.map((item) => ({
    key: item.key,
    id_notifikasi: stableNumericId(item.key),
    judul: item.judul,
    pesan: item.pesan,
    tipe: item.tipe,
    kategori: item.kategori,
    target_nav: item.target_nav,
    referensi_id: item.referensi_id,
    is_read: readSet.has(item.key) ? 1 : 0,
    created_at: item.created_at,
  }));
}

export function getNotificationsForRole(
  userId: number,
  role: UserRole,
  idAnggota: number | null,
  limit?: number
): NotificationItem[] {
  const all = getInternalNotificationsForRole(userId, role, idAnggota).map(({ key: _k, ...rest }) => rest);
  if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0) {
    return all.slice(0, Math.min(Math.floor(limit), 100));
  }
  return all;
}

export function getUnreadCountForUser(userId: number, role: UserRole, idAnggota: number | null): number {
  return getInternalNotificationsForRole(userId, role, idAnggota).filter((n) => !n.is_read).length;
}

export function markOneReadForUser(userId: number, role: UserRole, idAnggota: number | null, idNotifikasi: number): number {
  const list = getInternalNotificationsForRole(userId, role, idAnggota);
  const readSet = readStateByUser.get(userId) || new Set<string>();
  const target = list.find((n) => n.id_notifikasi === idNotifikasi);
  if (target) {
    readSet.add(target.key);
    readStateByUser.set(userId, readSet);
  }
  return list.filter((n) => !readSet.has(n.key)).length;
}

export function markAllReadForUser(userId: number, role: UserRole, idAnggota: number | null): void {
  const list = getInternalNotificationsForRole(userId, role, idAnggota);
  const readSet = readStateByUser.get(userId) || new Set<string>();
  for (const n of list) {
    readSet.add(n.key);
  }
  readStateByUser.set(userId, readSet);
}

export function registerNotificationClient(
  userId: number,
  role: UserRole,
  idAnggota: number | null,
  res: Response
): () => void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let entry = sseClients.get(userId);
  if (!entry) {
    entry = { role, idAnggota, responses: new Set<Response>() };
    sseClients.set(userId, entry);
  } else {
    entry.role = role;
    entry.idAnggota = idAnggota;
  }
  entry.responses.add(res);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    const active = sseClients.get(userId);
    if (active) {
      active.responses.delete(res);
      if (active.responses.size === 0) sseClients.delete(userId);
    }
  };

  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      cleanup();
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 25000);
  timer.unref?.();

  res.on('close', cleanup);
  res.on('error', cleanup);
  sendSseEvent(res, 'connected', {
    ok: true,
    unread_count: getUnreadCountForUser(userId, role, idAnggota),
  });
  return cleanup;
}

export function broadcastRefresh(event: {
  judul: string;
  pesan: string;
  tipe?: NotificationType;
  kategori?: string;
  target_nav?: string;
  referensi_id?: string | null;
  roles?: UserRole[];
  id_anggota?: number | null;
}): void {
  const isScoped =
    (Array.isArray(event.roles) && event.roles.length > 0) ||
    (event.id_anggota !== undefined && event.id_anggota !== null);

  const allowedUserIds = new Set<number>();
  if (event.roles && event.roles.length > 0) {
    const placeholders = event.roles.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT id_user FROM users WHERE role IN (${placeholders}) AND status_user = 'Aktif'`)
      .all(...event.roles) as Array<{ id_user: number }>;
    for (const r of rows) allowedUserIds.add(r.id_user);
  }
  if (event.id_anggota) {
    const rows = db
      .prepare(`SELECT id_user FROM users WHERE id_anggota = ? AND status_user = 'Aktif'`)
      .all(event.id_anggota) as Array<{ id_user: number }>;
    for (const r of rows) allowedUserIds.add(r.id_user);
  }

  // Strictly prevent leaking scoped notifications when no active recipient exists
  if (isScoped && allowedUserIds.size === 0) return;

  const targetIds = isScoped ? Array.from(allowedUserIds) : Array.from(sseClients.keys());
  const notification = {
    id_notifikasi: Date.now() + Math.floor(Math.random() * 1000),
    judul: event.judul,
    pesan: event.pesan,
    tipe: event.tipe || 'info',
    kategori: event.kategori || 'SISTEM',
    target_nav: event.target_nav || 'dashboard',
    referensi_id: event.referensi_id ?? null,
    is_read: 0,
    created_at: getNowIso(),
  };

  for (const uid of targetIds) {
    const entry = sseClients.get(uid);
    if (!entry) continue;
    const payload = {
      notification,
      unread_count: getUnreadCountForUser(uid, entry.role, entry.idAnggota),
    };
    for (const clientRes of Array.from(entry.responses)) {
      if (!sendSseEvent(clientRes, 'notification', payload)) {
        entry.responses.delete(clientRes);
      }
    }
    if (entry.responses.size === 0) sseClients.delete(uid);
  }
}
