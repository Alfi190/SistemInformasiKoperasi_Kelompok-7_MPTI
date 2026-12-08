export type UserRole = 'Petugas' | 'Pengurus' | 'Anggota';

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
  username: string;
  role: UserRole;
  status_akun: string;
  id_petugas: number | null;
  no_anggota: string | null;
  nama: string;
  nip: string | null;
}

export interface PolicyConfig {
  simpanan_pokok: number;
  simpanan_wajib: number;
  plafon_persen: number;
  rasio_gaji_maks_persen: number;
  bunga_default_persen: number;
  kop_surat: {
    nama_koperasi: string;
    badan_hukum: string;
    alamat: string;
    telepon: string;
    email: string;
    kota: string;
  };
}

export interface CooperativeSummary {
  total_simpok: number;
  total_simwaj: number;
  total_simsuk: number;
  total_simpanan: number;
  total_cicilan_masuk: number;
  total_pinjaman_dicairkan: number;
  saldo_kas_koperasi: number;
  total_sisa_piutang: number;
  jumlah_anggota_aktif: number;
  jumlah_pinjaman_aktif: number;
  total_sisa_cicilan_aktif: number;
}

export interface MemberBalance {
  no_anggota: string;
  nip: string;
  nama: string;
  kode_dept: string;
  nama_dept: string;
  jabatan: string;
  status_anggota: string;
  tgl_daftar: string;
  simpok: number;
  tot_simwaj: number;
  tot_simsuk: number;
  saldo_simpanan: number;
  plafon_maksimal: number;
  total_pinjaman_aktif: number;
  sisa_pinjaman: number;
}

export interface NotificationItem {
  id_notifikasi: number;
  id_user: number;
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
