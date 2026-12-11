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
  kop_surat: KopSuratConfig;
}

const DEFAULT_POLICY: PolicyConfig = {
  simpanan_pokok: 100000,
  simpanan_wajib: 50000,
  plafon_persen: 300,
  rasio_gaji_maks_persen: 35,
  bunga_default_persen: 1,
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
      Number.isFinite(next.plafon_persen) && next.plafon_persen >= 200 && next.plafon_persen <= 500,
      'Plafon maksimal pinjaman (kelipatan simpanan) harus antara 200% (2x) sampai 500% (5x) total simpanan.',
    ],
    [
      Number.isFinite(next.rasio_gaji_maks_persen) &&
        next.rasio_gaji_maks_persen > 0 &&
        next.rasio_gaji_maks_persen <= 50,
      'Batas angsuran terhadap gaji bersih (Take Home Pay) harus antara 1% sampai 50% (standar Kopkar: 30% - 35%).',
    ],
    [
      Number.isFinite(next.bunga_default_persen) &&
        next.bunga_default_persen >= 0 &&
        next.bunga_default_persen <= 100,
      'Bunga / jasa default harus antara 0% sampai 100%.',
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
    kop_surat: {
      ...current.kop_surat,
      ...(partial.kop_surat || {}),
    },
  };
  validatePolicyInput(next);
  fs.writeFileSync(POLICY_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
