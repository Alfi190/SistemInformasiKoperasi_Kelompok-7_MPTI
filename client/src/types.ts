export type UserRole = 'Pengurus' | 'Manajer' | 'Anggota';

export type NavKey =
  | 'dashboard'
  | 'anggota'
  | 'simpanan'
  | 'saldo'
  | 'pinjaman'
  | 'keputusan'
  | 'cicilan'
  | 'laporan'
  | 'admin';

export interface AuthUser {
  id_user: number;
  id_anggota: number | null;
  no_anggota: string | null;
  nip: string | null;
  nama: string;
  username: string;
  role: UserRole;
  status_user: string;
  last_login: string | null;
}

export interface PolicyConfig {
  simpanan_pokok: number;
  simpanan_wajib: number;
  plafon_persen: number;
  rasio_gaji_maks_persen: number;
  bunga_default_persen: number;
  metode_perhitungan_default?: 'Flat' | 'Tanpa Jasa';
  kop_surat: {
    nama_koperasi: string;
    badan_hukum: string;
    alamat: string;
    telepon: string;
    email: string;
    kota: string;
  };
}

export interface MemberBalance {
  id_anggota: number;
  no_anggota: string;
  nip: string;
  nama_lengkap: string;
  unit_kerja: string | null;
  jabatan: string | null;
  status_anggota: string;
  tgl_daftar: string;
  simpanan_pokok: number;
  simpanan_wajib: number;
  simpanan_sukarela: number;
  saldo_simpanan: number;
  plafon_maksimal: number;
  total_pinjaman_dicairkan: number;
  sisa_pokok_pinjaman: number;
  sisa_plafon_tersedia: number;
  jumlah_pinjaman_aktif: number;
}

export interface CashSummary {
  saldo_kas_awal: number;
  total_penerimaan: number;
  total_pengeluaran: number;
  saldo_kas: number;
}

export interface OperationalSummary {
  periode_awal: string;
  periode_akhir: string;
  jml_anggota_aktif: number;
  total_simpanan_pokok: number;
  total_simpanan_wajib: number;
  total_simpanan_sukarela: number;
  total_simpanan: number;
  pinjaman_dicairkan_periode: number;
  piutang_akhir: number;
  total_angsuran_masuk: number;
  angsuran_tertunda: number;
  angsuran_parsial: number;
  nilai_sisa_tagihan: number;
  saldo_kas_awal: number;
  total_penerimaan: number;
  total_pengeluaran: number;
  saldo_kas: number;
  total_penarikan: number;
  status_rekonsiliasi: 'Seimbang' | 'Perlu Pemeriksaan';
}

export interface NotificationItem {
  id_notifikasi: number;
  judul: string;
  pesan: string;
  tipe: 'info' | 'success' | 'warning' | 'danger';
  kategori: string;
  target_nav: NavKey;
  referensi_id: string | null;
  is_read: number;
  created_at: string;
}

export interface NotificationFocus {
  nav: NavKey;
  referensiId: string | null;
  kategori: string;
  nonce: number;
}
