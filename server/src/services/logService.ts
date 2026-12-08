import { db } from '../db/database.js';

export type LogCategory = 'SISTEM' | 'SI_PERSONALIA' | 'SI_PENGGAJIAN' | 'RIWAYAT_SALDO';

export function recordLog(params: {
  id_user: number;
  aktivitas: string;
  keterangan?: string;
  kategori?: LogCategory;
  referensi_id?: string | null;
  nominal_perubahan?: number;
  waktu_aktivitas?: string;
}): void {
  const {
    id_user,
    aktivitas,
    keterangan = '',
    kategori = 'SISTEM',
    referensi_id = null,
    nominal_perubahan = 0,
    waktu_aktivitas,
  } = params;

  if (waktu_aktivitas) {
    db.prepare(
      `INSERT INTO log_aktivitas (id_user, aktivitas, waktu_aktivitas, keterangan, kategori, referensi_id, nominal_perubahan)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id_user, aktivitas, waktu_aktivitas, keterangan, kategori, referensi_id, nominal_perubahan);
  } else {
    db.prepare(
      `INSERT INTO log_aktivitas (id_user, aktivitas, keterangan, kategori, referensi_id, nominal_perubahan)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id_user, aktivitas, keterangan, kategori, referensi_id, nominal_perubahan);
  }
}
