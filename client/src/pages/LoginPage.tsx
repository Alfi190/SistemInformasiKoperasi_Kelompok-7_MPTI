import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Upload, UserPlus, X } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, setAuthSession } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, PolicyConfig } from '../types';

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Petugas', username: 'petugas01', password: 'password123' },
  { label: 'Pimpinan', username: 'pimpinan01', password: 'password123' },
  { label: 'Anggota (Andi)', username: '19980412001', password: 'password123' },
];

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

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Public Self-Registration Modal [I1 -> O1]
  const [showRegModal, setShowRegModal] = useState(false);
  const [publicPolicy, setPublicPolicy] = useState<PolicyConfig>(DEFAULT_POLICY);
  const [regNip, setRegNip] = useState('');
  const [regCheck, setRegCheck] = useState<{
    valid: boolean;
    already_member: boolean;
    preview_no_anggota: string;
    pegawai: {
      nip: string;
      nama: string;
      tempat_lahir: string;
      tgl_lahir: string;
      jenis_kelamin: string;
      nama_dept: string;
      jabatan: string;
      no_telp?: string;
      email?: string | null;
    };
  } | null>(null);
  const [regNik, setRegNik] = useState('');
  const [regTelp, setRegTelp] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regKtp, setRegKtp] = useState<File | null>(null);
  const [regCaraBayarSimpok, setRegCaraBayarSimpok] = useState<'Transfer' | 'Tunai' | 'Potong Gaji'>('Transfer');
  const [regRefSimpok, setRegRefSimpok] = useState('');
  const [regBankSimpok, setRegBankSimpok] = useState('');
  const [regBuktiSimpok, setRegBuktiSimpok] = useState<File | null>(null);
  const [regKonfirmasiSimpok, setRegKonfirmasiSimpok] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [regFeedback, setRegFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [o1Modal, setO1Modal] = useState<Record<string, unknown> | null>(null);
  const regKtpInputRef = useRef<HTMLInputElement | null>(null);
  const regBuktiSimpokInputRef = useRef<HTMLInputElement | null>(null);

  const resetRegForm = () => {
    setRegNip('');
    setRegCheck(null);
    setRegNik('');
    setRegTelp('');
    setRegEmail('');
    setRegPassword('');
    setRegKtp(null);
    setRegCaraBayarSimpok('Transfer');
    setRegRefSimpok('');
    setRegBankSimpok('');
    setRegBuktiSimpok(null);
    setRegKonfirmasiSimpok(false);
    if (regKtpInputRef.current) regKtpInputRef.current.value = '';
    if (regBuktiSimpokInputRef.current) regBuktiSimpokInputRef.current.value = '';
  };

  const loadPolicy = () => {
    apiFetch<{ policy?: PolicyConfig }>('/api/public/personalia/list')
      .then((res) => {
        if (res.policy) setPublicPolicy(res.policy);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (showRegModal) {
      loadPolicy();
    }
  }, [showRegModal]);

  useEffect(() => {
    if (!showRegModal || o1Modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetRegForm();
        setShowRegModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRegModal, o1Modal]);

  useEffect(() => {
    if (error) showFeedbackPopup('err', error, 'Gagal Masuk');
  }, [error]);

  useEffect(() => {
    if (regFeedback) showFeedbackPopup(regFeedback.type, regFeedback.text);
  }, [regFeedback]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthSession(res.token, res.user);
      onSuccess(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handlePublicCheckNip = async (nipOverride?: string) => {
    const targetNip = (nipOverride ?? regNip).trim();
    setRegFeedback(null);
    setRegCheck(null);
    if (!targetNip) {
      setRegFeedback({ type: 'err', text: 'Masukkan NIP Pegawai terlebih dahulu.' });
      return;
    }
    setRegBusy(true);
    try {
      const res = await apiFetch<NonNullable<typeof regCheck>>(
        `/api/public/personalia/check-nip/${encodeURIComponent(targetNip)}`
      );
      setRegCheck(res);
      setRegTelp(res.pegawai.no_telp || '');
      setRegEmail(res.pegawai.email || '');
      if (res.already_member) {
        setRegFeedback({ type: 'err', text: `Pegawai ${res.pegawai.nama} sudah terdaftar sebagai anggota.` });
      }
    } catch (err) {
      setRegFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setRegBusy(false);
    }
  };

  const handlePublicRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegFeedback(null);
    if (!regCheck || !regCheck.valid || regCheck.already_member) {
      setRegFeedback({ type: 'err', text: 'Silakan verifikasi NIP aktif di SI Personalia terlebih dahulu.' });
      return;
    }
    if (!/^\d{16}$/.test(regNik.trim())) {
      setRegFeedback({ type: 'err', text: 'NIK / No. KTP wajib 16 digit angka.' });
      return;
    }
    if (regPassword.trim().length < 6) {
      setRegFeedback({ type: 'err', text: 'Password akun baru minimal 6 karakter.' });
      return;
    }
    if (!regKtp) {
      setRegFeedback({ type: 'err', text: 'Berkas scan/foto KTP wajib diunggah (RB-01).' });
      return;
    }
    if (!regKonfirmasiSimpok) {
      setRegFeedback({
        type: 'err',
        text: 'Konfirmasi pembayaran setoran awal Simpanan Pokok wajib dicentang saat mendaftar.',
      });
      return;
    }
    if (regCaraBayarSimpok === 'Transfer' && !regRefSimpok.trim()) {
      setRegFeedback({ type: 'err', text: 'No. Referensi transfer Simpanan Pokok wajib diisi.' });
      return;
    }
    if ((regCaraBayarSimpok === 'Transfer' || regCaraBayarSimpok === 'Tunai') && !regBuktiSimpok) {
      setRegFeedback({
        type: 'err',
        text: 'Bukti pembayaran Simpanan Pokok wajib diunggah untuk metode Transfer/Tunai.',
      });
      return;
    }
    setRegBusy(true);
    try {
      const fd = new FormData();
      fd.append('nip', regCheck.pegawai.nip);
      fd.append('nik_ktp', regNik.trim());
      fd.append('no_telp', regTelp.trim());
      fd.append('email', regEmail.trim());
      fd.append('password', regPassword.trim());
      fd.append('lampiran_ktp', regKtp);
      fd.append('cara_bayar_simpok', regCaraBayarSimpok);
      fd.append('nominal_simpok', String(publicPolicy.simpanan_pokok));
      fd.append('no_referensi_simpok', regCaraBayarSimpok === 'Transfer' ? regRefSimpok.trim() : '');
      fd.append('bank_asal_simpok', regCaraBayarSimpok === 'Transfer' ? regBankSimpok.trim() : '');
      fd.append('konfirmasi_simpok', 'true');
      if (regCaraBayarSimpok !== 'Potong Gaji' && regBuktiSimpok) {
        fd.append('bukti_simpanan_pokok', regBuktiSimpok);
      }

      const res = await apiFetch<{ message: string; o1: Record<string, unknown> }>('/api/public/anggota/register', {
        method: 'POST',
        body: fd,
      });
      setRegFeedback({ type: 'ok', text: res.message });
      setUsername(regCheck.pegawai.nip);
      setPassword('');
      resetRegForm();
      if (res.o1) setO1Modal(res.o1);
      loadPolicy();
    } catch (err) {
      setRegFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setRegBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] text-[#0F172A] px-4 py-5 sm:px-6">
      <div className="w-full max-w-[920px] space-y-3.5">
        {/* Sampul Arsip Biru & Putih */}
        <div className="overflow-hidden rounded-lg border border-[#CBD5E1] bg-white grid grid-cols-1 md:grid-cols-12">
          {/* Left Institutional Blue Cover */}
          <div className="md:col-span-5 flex flex-col justify-between bg-[#1E3A8A] border-b-2 md:border-b-0 md:border-r-2 border-[#3B82F6] px-7 py-7 sm:px-8 sm:py-8 text-white">
            <div>
              <div className="font-ledger inline-block rounded-xs border border-[#60A5FA]/80 bg-[#172554] px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[#DBEAFE]">
                SISTEM KOPERASI • PT ABC
              </div>
              <h1 className="mt-4 text-2xl sm:text-[26px] leading-tight font-extrabold tracking-tight text-white">
                SI KOPERASI KARYAWAN
              </h1>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[#DBEAFE]">
                Pencatatan keanggotaan, simpanan pokok/wajib/sukarela, permohonan pinjaman, dan realisasi cicilan karyawan PT ABC.
              </p>
            </div>

            <div className="mt-7 border-t border-white/25 pt-4 space-y-1 text-xs text-[#DBEAFE]">
              <div className="font-semibold text-white">Integrasi Terpusat</div>
              <div>SI Personalia PT ABC &amp; Divisi Penggajian</div>
              <div className="font-ledger text-[11px] font-medium text-[#BFDBFE] pt-0.5">Padang, Sumatera Barat</div>
            </div>
          </div>

          {/* Right Login Form */}
          <div className="md:col-span-7 flex flex-col justify-center px-7 py-7 sm:px-9 sm:py-8">
            <div>
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-[#0F172A]">Masuk ke Sistem Koperasi</h2>
              <p className="mt-1 text-[13px] leading-snug text-[#475569]">
                Gunakan Nama Lengkap, NIP, No. Anggota, atau username petugas/pimpinan yang terdaftar.
              </p>
            </div>

            {error && (
              <div className="mt-4 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="block text-[13px] font-semibold text-[#0F172A] mb-1.5">Nama / NIP / Username</label>
                <input
                  type="text"
                  className="input-editable"
                  placeholder="contoh: Andi Pratama, 19980412001, atau petugas01"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-[#0F172A] mb-1.5">Password</label>
                <input
                  type="password"
                  className="input-editable"
                  placeholder="Masukkan password akun Anda"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
                Peran Akses: Petugas, Pimpinan, dan Anggota
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-[#1E3A8A] py-2.5 min-h-[42px] text-sm font-semibold tracking-wide text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
              >
                {loading ? 'MEMVERIFIKASI AKUN...' : 'MASUK KE SISTEM'}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <span className="text-[#475569]">Karyawan aktif belum menjadi anggota?</span>
              <button
                type="button"
                onClick={() => {
                  resetRegForm();
                  setRegFeedback(null);
                  setShowRegModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0369A1] bg-[#EFF6FF] px-3.5 py-2 min-h-[40px] font-semibold text-[#0369A1] hover:bg-[#DBEAFE] transition-colors duration-150"
              >
                <UserPlus className="h-3.5 w-3.5" /> Daftar Anggota Baru [I1]
              </button>
            </div>
          </div>
        </div>

        {/* Akun Pengelola Pengembangan (hanya tampil pada mode pengembangan DEV) */}
        {import.meta.env.DEV && (
          <div className="rounded-lg border border-[#CBD5E1] bg-white px-5 py-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="text-xs text-[#475569]">
                <span className="font-semibold text-[#1E3A8A]">Akun Pengelola Pengembangan</span> (password:{' '}
                <code className="font-ledger rounded-xs border border-[#CBD5E1]/70 bg-[#EFF4FA] px-1.5 py-0.5 text-[11px] font-semibold text-[#0F172A]">password123</code>):
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.username}
                    type="button"
                    onClick={() => {
                      setUsername(acc.username);
                      setPassword(acc.password);
                    }}
                    className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 min-h-[36px] text-xs font-medium text-[#0F172A] hover:border-[#1E3A8A] hover:bg-[#EFF6FF] hover:text-[#1E3A8A] transition-colors duration-150"
                  >
                    {acc.label} ({acc.username})
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Pendaftaran Daring Calon Anggota [I1] */}
      {showRegModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reg-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl rounded-lg border border-[#CBD5E1] bg-white shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white shrink-0">
              <div>
                <h3 id="modal-reg-title" className="text-sm sm:text-base font-bold">
                  PENDAFTARAN ANGGOTA BARU DARING [I1]
                </h3>
                <p className="text-xs text-[#DBEAFE]">Validasi otomatis pegawai aktif ke SI Personalia PT ABC</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetRegForm();
                  setShowRegModal(false);
                }}
                aria-label="Tutup formulir pendaftaran"
                className="rounded-md p-2 min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handlePublicRegister} className="p-6 space-y-3 text-xs overflow-y-auto">
              {regFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-md border px-3.5 py-2.5 ${
                    regFeedback.type === 'ok'
                      ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {regFeedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                  <span>{regFeedback.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">NIP Pegawai *</label>
                <div className="sm:col-span-8 flex gap-2">
                  <input
                    type="text"
                    className="input-editable font-ledger"
                    placeholder="Masukkan NIP karyawan aktif (mis. 19980412001)"
                    value={regNip}
                    onChange={(e) => {
                      setRegNip(e.target.value);
                      if (regCheck) setRegCheck(null);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handlePublicCheckNip()}
                    disabled={regBusy}
                    className="shrink-0 rounded-md bg-[#1E3A8A] px-4 py-2 min-h-[42px] font-semibold text-white hover:bg-[#1E40AF]"
                  >
                    Cek NIP
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">No. Anggota</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={regCheck ? regCheck.preview_no_anggota : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Nama Lengkap</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly"
                    value={regCheck ? regCheck.pegawai.nama : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Tempat Lahir</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly"
                    value={regCheck ? regCheck.pegawai.tempat_lahir : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Tanggal Lahir</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={regCheck ? formatDateID(regCheck.pegawai.tgl_lahir) : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Unit / Departemen</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly"
                    value={regCheck ? regCheck.pegawai.nama_dept : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Jabatan</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly"
                    value={regCheck ? regCheck.pegawai.jabatan : ''}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">NIK / No. KTP (16 digit) *</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    maxLength={16}
                    className="input-editable font-ledger"
                    placeholder="16 digit NIK sesuai KTP"
                    value={regNik}
                    onChange={(e) => setRegNik(e.target.value.replace(/\D/g, ''))}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">No. HP &amp; Email *</label>
                <div className="sm:col-span-8 grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    className="input-editable font-ledger"
                    placeholder="No. HP"
                    value={regTelp}
                    onChange={(e) => setRegTelp(e.target.value)}
                    required
                  />
                  <input
                    type="email"
                    className="input-editable"
                    placeholder="Email aktif"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Password Akun Baru *</label>
                <div className="sm:col-span-8">
                  <input
                    type="password"
                    className="input-editable"
                    placeholder="Minimal 6 karakter untuk login anggota"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-[#0F172A]">Unggah Scan KTP *</label>
                <div className="sm:col-span-8">
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[42px] text-[#475569] hover:border-[#1E3A8A]">
                    <span className="truncate">{regKtp ? regKtp.name : 'Pilih berkas scan KTP (.jpg/.png/.pdf)'}</span>
                    <span className="inline-flex items-center gap-1 rounded-xs bg-[#EFF4FA] border border-[#CBD5E1] px-2 py-0.5 font-semibold text-[#0F172A]">
                      <Upload className="h-3.5 w-3.5" /> Unggah
                    </span>
                    <input
                      ref={regKtpInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf"
                      className="hidden"
                      onChange={(e) => setRegKtp(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              {/* Setoran Awal Simpanan Pokok (Wajib saat mendaftar) */}
              <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#CBD5E1] pb-1.5">
                  <span className="font-bold text-[#1E3A8A]">Setoran Awal Simpanan Pokok (Wajib saat Mendaftar)</span>
                  <span className="font-ledger rounded-xs bg-[#1E3A8A] px-2 py-0.5 text-[11px] font-semibold text-white">
                    {formatRp(publicPolicy.simpanan_pokok)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 font-semibold text-[#0F172A]">Nominal Simpanan Pokok</label>
                  <div className="sm:col-span-8">
                    <input
                      type="text"
                      readOnly
                      className="input-readonly font-ledger font-semibold text-[#1E3A8A]"
                      value={formatRp(publicPolicy.simpanan_pokok)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 font-semibold text-[#0F172A]">Metode Pembayaran *</label>
                  <div className="sm:col-span-8">
                    <select
                      className="input-editable"
                      value={regCaraBayarSimpok}
                      onChange={(e) => {
                        const next = e.target.value as 'Transfer' | 'Tunai' | 'Potong Gaji';
                        setRegCaraBayarSimpok(next);
                        if (next !== 'Transfer') {
                          setRegRefSimpok('');
                          setRegBankSimpok('');
                        }
                        if (next === 'Potong Gaji') {
                          setRegBuktiSimpok(null);
                          if (regBuktiSimpokInputRef.current) regBuktiSimpokInputRef.current.value = '';
                        }
                      }}
                    >
                      <option value="Transfer">Transfer Bank</option>
                      <option value="Tunai">Tunai (Loket Koperasi)</option>
                      <option value="Potong Gaji">Potong Gaji Awal</option>
                    </select>
                  </div>
                </div>

                {regCaraBayarSimpok === 'Transfer' && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label className="sm:col-span-4 font-semibold text-[#0F172A]">Ref. &amp; Bank Pengirim *</label>
                    <div className="sm:col-span-8 grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        className="input-editable"
                        placeholder="No. Referensi Transfer"
                        value={regRefSimpok}
                        onChange={(e) => setRegRefSimpok(e.target.value)}
                      />
                      <input
                        type="text"
                        className="input-editable"
                        placeholder="Bank Asal (mis: BCA / Mandiri)"
                        value={regBankSimpok}
                        onChange={(e) => setRegBankSimpok(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {regCaraBayarSimpok !== 'Potong Gaji' && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label className="sm:col-span-4 font-semibold text-[#0F172A]">Bukti Bayar Simpanan Pokok *</label>
                    <div className="sm:col-span-8">
                      <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[42px] text-[#475569] hover:border-[#1E3A8A]">
                        <span className="truncate">
                          {regBuktiSimpok ? regBuktiSimpok.name : 'Unggah bukti transfer / kuitansi tunai (.jpg/.png/.pdf)'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-xs bg-[#EFF4FA] border border-[#CBD5E1] px-2 py-0.5 font-semibold text-[#0F172A]">
                          <Upload className="h-3.5 w-3.5" /> Unggah
                        </span>
                        <input
                          ref={regBuktiSimpokInputRef}
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf"
                          className="hidden"
                          onChange={(e) => setRegBuktiSimpok(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={regKonfirmasiSimpok}
                    onChange={(e) => setRegKonfirmasiSimpok(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#1E3A8A]"
                  />
                  <span>
                    Saya menyatakan telah membayar / menyetujui setoran awal <strong>Simpanan Pokok</strong> sebesar{' '}
                    <strong>{formatRp(publicPolicy.simpanan_pokok)}</strong> sebagai syarat sah pendaftaran anggota baru.
                  </span>
                </label>
              </div>

              <div className="pt-3 border-t border-[#CBD5E1] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetRegForm();
                    setShowRegModal(false);
                  }}
                  className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 min-h-[42px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={regBusy}
                  className="rounded-md bg-[#1E3A8A] px-5 py-2 min-h-[42px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50"
                >
                  {regBusy ? 'Mendaftarkan...' : 'Daftar & Terbitkan [O1]'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DocumentModal
        open={Boolean(o1Modal)}
        code="O1"
        payload={o1Modal}
        policy={publicPolicy}
        onClose={() => {
          setO1Modal(null);
          setShowRegModal(false);
        }}
      />
    </div>
  );
};
