import React, { useEffect, useRef, useState } from 'react';
import { Upload, UserPlus, X } from 'lucide-react';
import { apiFetch, formatRp, setAuthSession } from '../lib/api';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, PolicyConfig } from '../types';

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Pengurus', username: 'pengurus01', password: 'password123' },
  { label: 'Manajer', username: 'manajer01', password: 'password123' },
  { label: 'Anggota (Andi)', username: '19980412001', password: 'password123' },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Public Self-Registration Modal [I-1]
  const [spNominal, setSpNominal] = useState(100000);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regNip, setRegNip] = useState('');
  const [regNik, setRegNik] = useState('');
  const [regNama, setRegNama] = useState('');
  const [regTempatLahir, setRegTempatLahir] = useState('');
  const [regTglLahir, setRegTglLahir] = useState('');
  const [regJk, setRegJk] = useState<'L' | 'P'>('L');
  const [regUnit, setRegUnit] = useState('');
  const [regJabatan, setRegJabatan] = useState('');
  const [regAlamat, setRegAlamat] = useState('');
  const [regHp, setRegHp] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regKtp, setRegKtp] = useState<File | null>(null);
  const [regFoto, setRegFoto] = useState<File | null>(null);
  const [regSpRef, setRegSpRef] = useState('');
  const [regSpFile, setRegSpFile] = useState<File | null>(null);
  const [regSetujuSpTunai, setRegSetujuSpTunai] = useState(false);
  const [regSetuju, setRegSetuju] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const ktpRef = useRef<HTMLInputElement | null>(null);
  const fotoRef = useRef<HTMLInputElement | null>(null);
  const spFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<{ policy: PolicyConfig }>('/api/public/policy')
      .then((res) => {
        if (res.policy?.simpanan_pokok > 0) setSpNominal(res.policy.simpanan_pokok);
      })
      .catch(() => {});
  }, []);

  const resetReg = () => {
    setRegNip('');
    setRegNik('');
    setRegNama('');
    setRegTempatLahir('');
    setRegTglLahir('');
    setRegJk('L');
    setRegUnit('');
    setRegJabatan('');
    setRegAlamat('');
    setRegHp('');
    setRegEmail('');
    setRegPassword('');
    setRegKtp(null);
    setRegFoto(null);
    setRegSpRef('');
    setRegSpFile(null);
    setRegSetujuSpTunai(false);
    setRegSetuju(false);
    if (ktpRef.current) ktpRef.current.value = '';
    if (fotoRef.current) fotoRef.current.value = '';
    if (spFileRef.current) spFileRef.current.value = '';
  };

  useEffect(() => {
    if (error) showFeedbackPopup('err', error, 'Gagal Masuk');
  }, [error]);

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

  const handlePublicRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{16}$/.test(regNik.trim())) {
      showFeedbackPopup('err', 'NIK wajib tepat 16 digit angka.');
      return;
    }
    if (!regKtp) {
      showFeedbackPopup('err', 'Fotokopi / scan KTP wajib diunggah.');
      return;
    }
    if (!regSetujuSpTunai) {
      showFeedbackPopup('err', `Konfirmasi pembayaran Simpanan Pokok awal ${formatRp(spNominal)} secara Tunai wajib dicentang.`);
      return;
    }
    if (!regSetuju) {
      showFeedbackPopup('err', 'Persetujuan pemotongan gaji Simpanan Wajib bulanan wajib dicentang.');
      return;
    }
    if (regPassword.length < 6) {
      showFeedbackPopup('err', 'Password minimal 6 karakter.');
      return;
    }

    setRegBusy(true);
    try {
      const fd = new FormData();
      fd.append('nip', regNip.trim());
      fd.append('nik', regNik.trim());
      fd.append('nama_lengkap', regNama.trim());
      fd.append('tempat_lahir', regTempatLahir.trim());
      fd.append('tgl_lahir', regTglLahir);
      fd.append('jenis_kelamin', regJk);
      fd.append('unit_kerja', regUnit.trim());
      fd.append('jabatan', regJabatan.trim());
      fd.append('alamat', regAlamat.trim());
      fd.append('no_hp', regHp.trim());
      fd.append('email', regEmail.trim());
      fd.append('password', regPassword);
      fd.append('setuju_sp_tunai', 'true');
      fd.append('setuju_potong_gaji', 'true');
      if (regSpRef.trim()) fd.append('no_referensi_sp', regSpRef.trim());
      fd.append('berkas_ktp_file', regKtp);
      if (regFoto) fd.append('pas_foto_file', regFoto);
      if (regSpFile) fd.append('bukti_sp_file', regSpFile);

      const res = await apiFetch<{ message: string }>('/api/public/pendaftaran', {
        method: 'POST',
        body: fd,
      });
      showFeedbackPopup('ok', res.message, 'Pendaftaran Terkirim');
      setUsername(regNip.trim());
      resetReg();
      setShowRegModal(false);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setRegBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] text-[#0F172A] px-4 py-5">
      <div className="w-full max-w-[920px] space-y-3.5">
        <div className="overflow-hidden rounded-lg border border-[#CBD5E1] bg-white grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-5 flex flex-col justify-between bg-[#1E3A8A] border-b-2 md:border-b-0 md:border-r-2 border-[#3B82F6] px-7 py-8 text-white">
            <div>
              <div className="font-ledger inline-block rounded-xs border border-[#60A5FA]/80 bg-[#172554] px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[#DBEAFE]">
                SISTEM KOPERASI • PT ABC
              </div>
              <h1 className="mt-4 text-2xl sm:text-[26px] leading-tight font-extrabold tracking-tight text-white">
                SI KOPERASI KARYAWAN
              </h1>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[#DBEAFE]">
                Pengelolaan keanggotaan, simpanan &amp; penarikan, pengajuan &amp; pencairan pinjaman, pembayaran angsuran parsial, buku kas, dan laporan operasional.
              </p>
            </div>
            <div className="mt-7 border-t border-white/25 pt-4 space-y-1 text-xs text-[#DBEAFE]">
              <div className="font-semibold text-white">Standar Dokumen Revisi</div>
              <div>Input I-1 s.d. I-7 &amp; Output O-1 s.d. O-8</div>
              <div className="font-ledger text-[11px] text-[#BFDBFE]">SQLite 3: gaji.db • Padang, Sumatera Barat</div>
            </div>
          </div>

          <div className="md:col-span-7 flex flex-col justify-center px-7 py-8">
            <h2 className="text-xl font-bold tracking-tight text-[#0F172A]">Masuk ke Sistem Koperasi</h2>
            <p className="mt-1 text-[13px] text-[#475569]">
              Gunakan Nama Lengkap, NIP, No. Anggota, atau username yang terdaftar.
            </p>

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
                  placeholder="contoh: pengurus01, manajer01, atau 19980412001"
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
                Peran Akses: <strong>Pengurus</strong>, <strong>Manajer</strong>, dan <strong>Anggota</strong>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-[#1E3A8A] py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {loading ? 'MEMVERIFIKASI AKUN...' : 'MASUK KE SISTEM'}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <span className="text-[#475569]">Karyawan aktif belum menjadi anggota?</span>
              <button
                type="button"
                onClick={() => {
                  resetReg();
                  setShowRegModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0369A1] bg-[#EFF6FF] px-3.5 py-2 font-semibold text-[#0369A1] hover:bg-[#DBEAFE]"
              >
                <UserPlus className="h-3.5 w-3.5" /> Formulir Pendaftaran [I-1]
              </button>
            </div>
          </div>
        </div>

        {import.meta.env.DEV && (
          <div className="rounded-lg border border-[#CBD5E1] bg-white px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="text-xs text-[#475569]">
              <span className="font-semibold text-[#1E3A8A]">Akun Pengembangan</span> (password:{' '}
              <code className="font-ledger rounded-xs border border-[#CBD5E1]/70 bg-[#EFF4FA] px-1.5 py-0.5 text-[11px] font-semibold">password123</code>):
            </div>
            <div className="flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword(acc.password);
                  }}
                  className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium hover:border-[#1E3A8A] hover:bg-[#EFF6FF] hover:text-[#1E3A8A]"
                >
                  {acc.label} ({acc.username})
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {showRegModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-40 flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-lg border border-[#CBD5E1] bg-white shadow-xl max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white">
              <div>
                <h3 className="text-sm sm:text-base font-bold">FORMULIR PENDAFTARAN ANGGOTA BARU [I-1]</h3>
                <p className="text-xs text-[#DBEAFE]">Data diverifikasi Pengurus sebelum keanggotaan aktif &amp; O-1 diterbitkan</p>
              </div>
              <button type="button" onClick={() => setShowRegModal(false)} className="rounded-md p-2 hover:bg-white/15">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handlePublicRegister} className="p-6 space-y-3 text-xs overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">NIP Pegawai *</label>
                  <input className="input-editable font-ledger" value={regNip} onChange={(e) => setRegNip(e.target.value)} required />
                </div>
                <div>
                  <label className="font-semibold block mb-1">NIK / No. KTP (16 digit) *</label>
                  <input className="input-editable font-ledger" maxLength={16} value={regNik} onChange={(e) => setRegNik(e.target.value.replace(/\D/g, ''))} required />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">Nama Lengkap sesuai KTP *</label>
                  <input className="input-editable" value={regNama} onChange={(e) => setRegNama(e.target.value)} required />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Tempat Lahir</label>
                  <input className="input-editable" value={regTempatLahir} onChange={(e) => setRegTempatLahir(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Tanggal Lahir</label>
                  <input type="date" className="input-editable" value={regTglLahir} onChange={(e) => setRegTglLahir(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Jenis Kelamin *</label>
                  <select className="input-editable" value={regJk} onChange={(e) => setRegJk(e.target.value as 'L' | 'P')}>
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Unit Kerja</label>
                  <input className="input-editable" value={regUnit} onChange={(e) => setRegUnit(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Jabatan</label>
                  <input className="input-editable" value={regJabatan} onChange={(e) => setRegJabatan(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">No. HP *</label>
                  <input className="input-editable font-ledger" value={regHp} onChange={(e) => setRegHp(e.target.value)} required />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">Alamat Lengkap</label>
                  <input className="input-editable" value={regAlamat} onChange={(e) => setRegAlamat(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Email</label>
                  <input type="email" className="input-editable" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Password Akun Baru *</label>
                  <input type="password" className="input-editable" placeholder="Minimal 6 karakter" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Fotokopi / Scan KTP *</label>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-[#475569]">
                    <span className="truncate">{regKtp ? regKtp.name : 'Pilih JPG/PNG/PDF'}</span>
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <input ref={ktpRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setRegKtp(e.target.files?.[0] || null)} />
                  </label>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Pas Foto 3x4 (Opsional)</label>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-[#475569]">
                    <span className="truncate">{regFoto ? regFoto.name : 'Pilih JPG/PNG'}</span>
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <input ref={fotoRef} type="file" accept=".jpg,.jpeg,.png" className="hidden" onChange={(e) => setRegFoto(e.target.files?.[0] || null)} />
                  </label>
                </div>
              </div>

              <div className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#1E3A8A]">Setoran Awal Simpanan Pokok (Wajib Tunai)</div>
                  <span className="font-ledger rounded bg-[#1E3A8A] px-2 py-0.5 text-[11px] font-bold text-white">
                    {formatRp(spNominal)} • TUNAI
                  </span>
                </div>
                <p className="text-[11px] text-[#334155]">
                  Simpanan Pokok dibayar <strong>satu kali secara Tunai</strong> kepada Pengurus Koperasi. Saldo awal sebesar <strong>{formatRp(spNominal)}</strong> otomatis aktif di akun Anda begitu Pengurus mengonfirmasi penerimaan uang tunai.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">No. Kwitansi Tunai (Opsional)</label>
                    <input className="input-editable" placeholder="mis: KWT-SP-001 (jika sudah setor)" value={regSpRef} onChange={(e) => setRegSpRef(e.target.value)} />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Foto Kwitansi Tunai (Opsional)</label>
                    <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-[#475569]">
                      <span className="truncate">{regSpFile ? regSpFile.name : 'Pilih JPG/PNG/PDF'}</span>
                      <Upload className="h-3.5 w-3.5 shrink-0" />
                      <input ref={spFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setRegSpFile(e.target.files?.[0] || null)} />
                    </label>
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-2 rounded-md border border-[#BAE6FD] bg-[#F0F9FF] p-3 cursor-pointer">
                <input type="checkbox" checked={regSetujuSpTunai} onChange={(e) => setRegSetujuSpTunai(e.target.checked)} className="mt-0.5 h-4 w-4" />
                <span>
                  Saya bersedia / telah menyerahkan <strong>Simpanan Pokok sebesar {formatRp(spNominal)} secara Tunai</strong> kepada Pengurus Koperasi.
                </span>
              </label>

              <label className="flex items-start gap-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3 cursor-pointer">
                <input type="checkbox" checked={regSetuju} onChange={(e) => setRegSetuju(e.target.checked)} className="mt-0.5 h-4 w-4" />
                <span>
                  Saya bersedia menaati ketentuan koperasi dan menyetujui pemotongan gaji <strong>Simpanan Wajib</strong> setiap bulan oleh Divisi Penggajian.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#CBD5E1]">
                <button type="button" onClick={() => setShowRegModal(false)} className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 font-semibold hover:bg-[#EFF4FA]">
                  Batal
                </button>
                <button type="submit" disabled={regBusy} className="rounded-md bg-[#1E3A8A] px-5 py-2 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
                  {regBusy ? 'Mengirim...' : 'Kirim Formulir [I-1]'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
