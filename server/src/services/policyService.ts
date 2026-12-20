import fs from 'node:fs';
import { POLICY_PATH } from '../db/database.js';

export interface KopSuratConfig {
  nama_koperasi: string;
  badan_hukum: string;
  alamat: string;
  telepon: string;
  email: string;
  kota: string;
}

export interface PolicyConfig {
  simpanan_pokok: number;
  simpanan_wajib: number;
  plafon_persen: number;
  rasio_gaji_maks_persen: number;
  bunga_default_persen: number;
  metode_perhitungan_default: 'Flat' | 'Tanpa Jasa';
  kop_surat: KopSuratConfig;
}

const DEFAULT_POLICY: PolicyConfig = {
  simpanan_pokok: 100000,
  simpanan_wajib: 50000,
  plafon_persen: 80,
  rasio_gaji_maks_persen: 35,
  bunga_default_persen: 1,
  metode_perhitungan_default: 'Flat',
  kop_surat: {
    nama_koperasi: 'KOPERASI KARYAWAN PT. ABC',
    badan_hukum: 'Badan Hukum No. 518/BH/XII.4/KOP/2020',
    alamat: 'Jl. Khatib Sulaiman No. 12, Padang, Sumatera Barat',
    telepon: '(0751) 890-4567',
    email: 'koperasi@ptabc.co.id',
    kota: 'Padang',
  },
};

export function getPolicy(): PolicyConfig {
  try {
    if (!fs.existsSync(POLICY_PATH)) {
      fs.writeFileSync(POLICY_PATH, JSON.stringify(DEFAULT_POLICY, null, 2), 'utf8');
      return DEFAULT_POLICY;
    }
    const raw = fs.readFileSync(POLICY_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PolicyConfig>;
    return {
      ...DEFAULT_POLICY,
      ...parsed,
      kop_surat: {
        ...DEFAULT_POLICY.kop_surat,
        ...(parsed.kop_surat || {}),
      },
    };
  } catch {
    return DEFAULT_POLICY;
  }
}

export function validatePolicyInput(next: PolicyConfig): void {
  const checks: Array<[boolean, string]> = [
    [Number.isFinite(next.simpanan_pokok) && next.simpanan_pokok > 0, 'Simpanan Pokok harus lebih besar dari Rp 0.'],
    [Number.isFinite(next.simpanan_wajib) && next.simpanan_wajib > 0, 'Simpanan Wajib harus lebih besar dari Rp 0.'],
    [
      Number.isFinite(next.plafon_persen) && next.plafon_persen > 0 && next.plafon_persen <= 100,
      'Plafon maksimal pinjaman harus antara 1% sampai 100% dari saldo simpanan anggota (bawaan: 80%).',
    ],
    [
      Number.isFinite(next.rasio_gaji_maks_persen) &&
        next.rasio_gaji_maks_persen > 0 &&
        next.rasio_gaji_maks_persen <= 50,
      'Batas angsuran terhadap gaji bersih harus antara 1% sampai 50% (bawaan: 35%).',
    ],
    [
      Number.isFinite(next.bunga_default_persen) &&
        next.bunga_default_persen >= 0 &&
        next.bunga_default_persen <= 100,
      'Jasa/bunga default harus antara 0% sampai 100% per bulan.',
    ],
    [
      ['Flat', 'Tanpa Jasa'].includes(next.metode_perhitungan_default),
      'Metode perhitungan jasa wajib Flat atau Tanpa Jasa.',
    ],
    [Boolean(next.kop_surat?.nama_koperasi?.trim()), 'Nama koperasi pada kop surat wajib diisi.'],
  ];

  for (const [ok, msg] of checks) {
    if (!ok) {
      throw Object.assign(new Error(msg), { status: 400 });
    }
  }
}

export function updatePolicy(partial: Partial<PolicyConfig>): PolicyConfig {
  const current = getPolicy();
  const next: PolicyConfig = {
    simpanan_pokok: Number(partial.simpanan_pokok ?? current.simpanan_pokok),
    simpanan_wajib: Number(partial.simpanan_wajib ?? current.simpanan_wajib),
    plafon_persen: Number(partial.plafon_persen ?? current.plafon_persen),
    rasio_gaji_maks_persen: Number(partial.rasio_gaji_maks_persen ?? current.rasio_gaji_maks_persen),
    bunga_default_persen: Number(partial.bunga_default_persen ?? current.bunga_default_persen),
    metode_perhitungan_default:
      partial.metode_perhitungan_default === 'Tanpa Jasa' || partial.metode_perhitungan_default === 'Flat'
        ? partial.metode_perhitungan_default
        : current.metode_perhitungan_default,
    kop_surat: {
      ...current.kop_surat,
      ...(partial.kop_surat || {}),
    },
  };
  validatePolicyInput(next);
  fs.writeFileSync(POLICY_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
