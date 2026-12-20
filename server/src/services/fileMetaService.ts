import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS_DIR } from '../db/database.js';

export interface RegistrationMeta {
  no_formulir: string;
  id_anggota: number | null;
  nip: string;
  nik: string;
  nama_lengkap: string;
  tempat_lahir: string | null;
  tgl_lahir: string | null;
  jenis_kelamin: 'L' | 'P';
  unit_kerja: string | null;
  jabatan: string | null;
  alamat: string | null;
  no_hp: string;
  email: string | null;
  password_hash?: string;
  ktp_file?: string | null;
  foto_file?: string | null;
  sp_nominal?: number;
  sp_ref?: string | null;
  sp_file?: string | null;
  sp_setuju_tunai?: boolean;
}

export interface FileOwnerMeta {
  filename: string;
  id_anggota: number | null;
  ref: string;
  kind: 'ktp' | 'pas_foto' | 'bukti_simpanan' | 'bukti_pinjaman' | 'bukti_pencairan' | 'bukti_angsuran' | 'dokumen_perubahan' | 'bukti_kas';
}

interface MetaStore {
  registrations: Record<string, RegistrationMeta>;
  simpanan_files: Record<string, string>;
  withdrawals: Record<string, { keperluan: string | null }>;
  files: Record<string, FileOwnerMeta>;
}

const META_PATH = path.join(UPLOADS_DIR, '.meta.json');

function readStore(): MetaStore {
  if (!fs.existsSync(META_PATH)) {
    return { registrations: {}, simpanan_files: {}, withdrawals: {}, files: {} };
  }
  const raw = fs.readFileSync(META_PATH, 'utf8');
  if (!raw.trim()) {
    return { registrations: {}, simpanan_files: {}, withdrawals: {}, files: {} };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MetaStore>;
    return {
      registrations: parsed.registrations || {},
      simpanan_files: parsed.simpanan_files || {},
      withdrawals: parsed.withdrawals || {},
      files: parsed.files || {},
    };
  } catch (err) {
    throw Object.assign(
      new Error(`Metadata lampiran (.meta.json) rusak atau tidak terbaca: ${(err as Error).message}`),
      { status: 500 }
    );
  }
}

function writeStore(store: MetaStore): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const tmpPath = `${META_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, META_PATH);
}

export function saveRegistrationMeta(meta: RegistrationMeta): void {
  const store = readStore();
  store.registrations[meta.no_formulir] = meta;
  if (meta.ktp_file) {
    store.files[meta.ktp_file] = {
      filename: meta.ktp_file,
      id_anggota: meta.id_anggota,
      ref: meta.no_formulir,
      kind: 'ktp',
    };
  }
  if (meta.foto_file) {
    store.files[meta.foto_file] = {
      filename: meta.foto_file,
      id_anggota: meta.id_anggota,
      ref: meta.no_formulir,
      kind: 'pas_foto',
    };
  }
  if (meta.sp_file) {
    store.files[meta.sp_file] = {
      filename: meta.sp_file,
      id_anggota: meta.id_anggota,
      ref: meta.no_formulir,
      kind: 'bukti_simpanan',
    };
  }
  writeStore(store);
}

export function getRegistrationMeta(noFormulir: string): RegistrationMeta | null {
  const store = readStore();
  return store.registrations[noFormulir] || null;
}

export function clearRegistrationSecret(noFormulir: string): void {
  const store = readStore();
  const reg = store.registrations[noFormulir];
  if (reg && reg.password_hash) {
    delete reg.password_hash;
    writeStore(store);
  }
}

export function linkRegistrationMember(noFormulir: string, idAnggota: number): void {
  const store = readStore();
  const reg = store.registrations[noFormulir];
  if (reg) {
    reg.id_anggota = idAnggota;
    delete reg.password_hash;
    if (reg.ktp_file && store.files[reg.ktp_file]) {
      store.files[reg.ktp_file].id_anggota = idAnggota;
    }
    if (reg.foto_file && store.files[reg.foto_file]) {
      store.files[reg.foto_file].id_anggota = idAnggota;
    }
    if (reg.sp_file && store.files[reg.sp_file]) {
      store.files[reg.sp_file].id_anggota = idAnggota;
    }
    writeStore(store);
  }
}

export function saveWithdrawalMeta(noTransaksi: string, keperluan: string | null): void {
  const store = readStore();
  store.withdrawals[noTransaksi] = { keperluan };
  writeStore(store);
}

export function getWithdrawalMeta(noTransaksi: string): { keperluan: string | null } | null {
  const store = readStore();
  return store.withdrawals[noTransaksi] || null;
}

export function saveSimpananFile(noTransaksi: string, filename: string, idAnggota: number): void {
  const store = readStore();
  store.simpanan_files[noTransaksi] = filename;
  store.files[filename] = {
    filename,
    id_anggota: idAnggota,
    ref: noTransaksi,
    kind: 'bukti_simpanan',
  };
  writeStore(store);
}

export function getSimpananFile(noTransaksi: string): string | null {
  const store = readStore();
  return store.simpanan_files[noTransaksi] || null;
}

export function registerFileOwner(meta: FileOwnerMeta): void {
  const store = readStore();
  store.files[meta.filename] = meta;
  writeStore(store);
}

export function getFileOwnerMeta(filename: string): FileOwnerMeta | null {
  const store = readStore();
  return store.files[filename] || null;
}
