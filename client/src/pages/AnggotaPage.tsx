import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileText, Paperclip, Upload, UserCheck } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment, todayLocalIso } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface AnggotaPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

const UPDATE_FIELDS = [
  { key: 'alamat', label: 'Alamat Lengkap' },
  { key: 'no_hp', label: 'No. HP / Telepon' },
  { key: 'email', label: 'Email' },
  { key: 'unit_kerja', label: 'Unit Kerja' },
  { key: 'jabatan', label: 'Jabatan' },
  { key: 'tempat_lahir', label: 'Tempat Lahir' },
  { key: 'tgl_lahir', label: 'Tanggal Lahir (YYYY-MM-DD)' },
  { key: 'jenis_kelamin', label: 'Jenis Kelamin (L/P)' },
  { key: 'nama_lengkap', label: 'Nama Lengkap (wajib KTP/KK)' },
];

export const AnggotaPage: React.FC<AnggotaPageProps> = ({ user, policy, focusTarget }) => {
  const [members, setMembers] = useState<Array<Record<string, unknown>>>([]);
  const [pendaftaran, setPendaftaran] = useState<Array<Record<string, unknown>>>([]);
  const [perubahan, setPerubahan] = useState<Array<Record<string, unknown>>>([]);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // [I-1] Direct registration by Pengurus
  const [nip, setNip] = useState('');
  const [nik, setNik] = useState('');
  const [nama, setNama] = useState('');
  const [tempatLahir, setTempatLahir] = useState('');
  const [tglLahir, setTglLahir] = useState('');
  const [jk, setJk] = useState<'L' | 'P'>('L');
  const [unit, setUnit] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [alamat, setAlamat] = useState('');
  const [hp, setHp] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [spRef, setSpRef] = useState('');
  const [spFile, setSpFile] = useState<File | null>(null);
  const [spDiterimaTunai, setSpDiterimaTunai] = useState(false);
  const [setuju, setSetuju] = useState(true);
  const [busyReg, setBusyReg] = useState(false);
  const ktpRef = useRef<HTMLInputElement | null>(null);
  const fotoRef = useRef<HTMLInputElement | null>(null);
  const spFileRef = useRef<HTMLInputElement | null>(null);

  // Modal konfirmasi penerimaan SP Tunai saat Pengurus verifikasi pendaftaran mandiri [I-1]
  const [verifyingReg, setVerifyingReg] = useState<Record<string, unknown> | null>(null);
  const [verSpChecked, setVerSpChecked] = useState(false);
  const [verTglSp, setVerTglSp] = useState(todayLocalIso());

  // [I-7] Profile change request
  const [updAnggota, setUpdAnggota] = useState<number>(user.id_anggota || 0);
  const [updField, setUpdField] = useState('alamat');
  const [updBaru, setUpdBaru] = useState('');
  const [updAlasan, setUpdAlasan] = useState('');
  const [updFile, setUpdFile] = useState<File | null>(null);
  const [busyUpd, setBusyUpd] = useState(false);
  const updFileRef = useRef<HTMLInputElement | null>(null);
  const updIdemRef = useRef<string>(`UBH-${user.id_user}-${Date.now()}`);

  const isPengurus = user.role === 'Pengurus';

  const load = () => {
    apiFetch<{ anggota: Array<Record<string, unknown>> }>('/api/anggota')
      .then((res) => {
        setMembers(res.anggota);
        if (!updAnggota && res.anggota.length > 0 && user.role === 'Pengurus') {
          const firstActive = res.anggota.find((m) => m.status_anggota === 'Aktif');
          if (firstActive) setUpdAnggota(Number(firstActive.id_anggota));
        }
      })
      .catch((err) => showFeedbackPopup('err', (err as Error).message));
    apiFetch<{ perubahan: Array<Record<string, unknown>> }>('/api/perubahan-data')
      .then((res) => setPerubahan(res.perubahan))
      .catch((err) => showFeedbackPopup('err', (err as Error).message));
    if (user.role !== 'Anggota') {
      apiFetch<{ pendaftaran: Array<Record<string, unknown>> }>('/api/pendaftaran')
        .then((res) => setPendaftaran(res.pendaftaran))
        .catch((err) => showFeedbackPopup('err', (err as Error).message));
    }
  };

  useEffect(() => {
    load();
    const onRt = () => load();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [user.role]);

  // [C-8] Deep-link highlight from notification
  useEffect(() => {
    if (!focusTarget?.referensiId) return;
    setHighlightedRef(focusTarget.referensiId);
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-ref="${CSS.escape(focusTarget.referensiId!)}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [focusTarget?.nonce]);

  const handleRegisterDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{16}$/.test(nik.trim())) {
      showFeedbackPopup('err', 'NIK wajib tepat 16 digit angka.');
      return;
    }
    if (!ktpFile) {
      showFeedbackPopup('err', 'Berkas scan KTP wajib diunggah untuk pendaftaran anggota [I-1].');
      return;
    }
    if (password.trim().length < 6) {
      showFeedbackPopup('err', 'Password awal anggota minimal 6 karakter.');
      return;
    }
    if (!spDiterimaTunai) {
      showFeedbackPopup('err', `Centang konfirmasi bahwa uang Tunai Simpanan Pokok ${formatRp(policy.simpanan_pokok)} telah diterima.`);
      return;
    }
    setBusyReg(true);
    try {
      const fd = new FormData();
      fd.append('nip', nip.trim());
      fd.append('nik', nik.trim());
      fd.append('nama_lengkap', nama.trim());
      fd.append('tempat_lahir', tempatLahir.trim());
      fd.append('tgl_lahir', tglLahir);
      fd.append('jenis_kelamin', jk);
      fd.append('unit_kerja', unit.trim());
      fd.append('jabatan', jabatan.trim());
      fd.append('alamat', alamat.trim());
      fd.append('no_hp', hp.trim());
      fd.append('email', email.trim());
      fd.append('password', password.trim());
      fd.append('setuju_potong_gaji', String(setuju));
      fd.append('sp_diterima_tunai', String(spDiterimaTunai));
      if (spRef.trim()) fd.append('no_referensi_sp', spRef.trim());
      fd.append('berkas_ktp', '1');
      fd.append('berkas_ktp_file', ktpFile);
      if (fotoFile) fd.append('pas_foto_file', fotoFile);
      if (spFile) fd.append('bukti_sp_file', spFile);

      const res = await apiFetch<{ message: string }>('/api/anggota', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setNip(''); setNik(''); setNama(''); setTempatLahir(''); setTglLahir('');
      setUnit(''); setJabatan(''); setAlamat(''); setHp(''); setEmail(''); setPassword('');
      setKtpFile(null); setFotoFile(null); setSpRef(''); setSpFile(null); setSpDiterimaTunai(false);
      if (ktpRef.current) ktpRef.current.value = '';
      if (fotoRef.current) fotoRef.current.value = '';
      if (spFileRef.current) spFileRef.current.value = '';
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyReg(false);
    }
  };

  const handleConfirmVerifyReg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyingReg) return;
    if (!verSpChecked) {
      showFeedbackPopup('err', 'Konfirmasi penerimaan uang Tunai Simpanan Pokok wajib dicentang.');
      return;
    }
    const id = Number(verifyingReg.id_pendaftaran);
    setBusyId(`reg-${id}`);
    try {
      const res = await apiFetch<{ message: string }>(`/api/pendaftaran/${id}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({
          aksi: 'Diverifikasi',
          sp_diterima_tunai: true,
          tgl_terima_sp: verTglSp,
        }),
      });
      showFeedbackPopup('ok', res.message);
      setVerifyingReg(null);
      setVerSpChecked(false);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectReg = async (id: number) => {
    const input = window.prompt('Masukkan alasan penolakan pendaftaran [I-1] (wajib):');
    if (input === null || !input.trim()) return;
    setBusyId(`reg-${id}`);
    try {
      const res = await apiFetch<{ message: string }>(`/api/pendaftaran/${id}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi: 'Ditolak', catatan: input.trim() }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitPerubahan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updBaru.trim()) return;
    setBusyUpd(true);
    try {
      const fd = new FormData();
      if (isPengurus && updAnggota) fd.append('id_anggota', String(updAnggota));
      fd.append('data_diubah', updField);
      fd.append('data_baru', updBaru.trim());
      fd.append('alasan_perubahan', updAlasan.trim());
      fd.append('idempotency_key', updIdemRef.current);
      if (updFile) fd.append('dokumen_pendukung', updFile);
      const res = await apiFetch<{ message: string }>('/api/perubahan-data', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setUpdBaru(''); setUpdAlasan(''); setUpdFile(null);
      updIdemRef.current = `UBH-${user.id_user}-${Date.now()}`;
      if (updFileRef.current) updFileRef.current.value = '';
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyUpd(false);
    }
  };

  const handleVerifyUpd = async (id: number, aksi: 'Terverifikasi' | 'Ditolak') => {
    setBusyId(`upd-${id}`);
    try {
      const res = await apiFetch<{ message: string }>(`/api/perubahan-data/${id}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (idAnggota: number, next: 'Aktif' | 'Nonaktif') => {
    setBusyId(`st-${idAnggota}`);
    try {
      const res = await apiFetch<{ message: string }>(`/api/anggota/${idAnggota}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status_anggota: next }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const openDoc = async (code: 'O-1' | 'O-7', query = '') => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}${query}`);
      setDocModal({ code, payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const pendingReg = pendaftaran.filter((p) => p.status_verifikasi === 'Menunggu');
  const pendingUpd = perubahan.filter((p) => p.status_verifikasi === 'Menunggu');

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">Keanggotaan [I-1 / O-1] &amp; Perubahan Data [I-7 / O-7]</h1>
        <span className="font-ledger text-xs text-[#DBEAFE]">{members.length} Anggota Terdaftar</span>
      </div>

      {isPengurus && pendingReg.length > 0 && (
        <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white overflow-hidden">
          <div className="px-6 py-3 bg-[#EFF4FA] border-b border-[#CBD5E1] flex justify-between items-center">
            <h2 className="text-sm font-bold text-[#1E3A8A]">Antrean Verifikasi Pendaftaran Anggota [I-1]</h2>
            <span className="font-ledger text-xs font-semibold text-[#0369A1]">{pendingReg.length} Menunggu</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#CBD5E1] text-left">
                  <th className="px-3 py-2.5">No. Formulir</th>
                  <th className="px-3 py-2.5">NIP / NIK</th>
                  <th className="px-3 py-2.5">Nama Lengkap</th>
                  <th className="px-3 py-2.5">Tgl Daftar</th>
                  <th className="px-3 py-2.5 text-center">Berkas &amp; Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {pendingReg.map((r) => {
                  const d = r.detail as Record<string, string | number | null> | null;
                  return (
                    <tr key={String(r.id_pendaftaran)} data-ref={String(r.no_formulir)} className={highlightedRef === String(r.no_formulir) ? 'bg-amber-50' : ''}>
                      <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(r.no_formulir)}</td>
                      <td className="px-3 py-2 font-ledger">{d?.nip || '-'} / {d?.nik || '-'}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{d?.nama_lengkap || '-'}</div>
                        <div className="text-[11px] text-[#64748B]">{d?.unit_kerja || '-'} • {d?.jabatan || '-'} • {d?.no_hp || '-'}</div>
                        <div className="text-[11px] font-semibold text-[#0369A1]">
                          SP Tunai: {formatRp(Number(d?.sp_nominal ?? policy.simpanan_pokok))}{d?.sp_ref ? ` • Ref: ${String(d.sp_ref)}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-ledger">{formatDateID(String(r.tgl_daftar))}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                        {d?.ktp_file && (
                          <button onClick={() => openAuthenticatedAttachment(String(d.ktp_file)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                            <Paperclip className="h-3 w-3" /> KTP
                          </button>
                        )}
                        {d?.foto_file && (
                          <button onClick={() => openAuthenticatedAttachment(String(d.foto_file)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                            <Paperclip className="h-3 w-3" /> Foto
                          </button>
                        )}
                        {d?.sp_file && (
                          <button onClick={() => openAuthenticatedAttachment(String(d.sp_file)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                            <Paperclip className="h-3 w-3" /> Kwitansi
                          </button>
                        )}
                        <button
                          disabled={busyId === `reg-${r.id_pendaftaran}`}
                          onClick={() => {
                            setVerifyingReg(r);
                            setVerSpChecked(false);
                            setVerTglSp(todayLocalIso());
                          }}
                          className="rounded bg-[#1E3A8A] px-3 py-1 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50"
                        >
                          Verifikasi &amp; Terima SP
                        </button>
                        <button disabled={busyId === `reg-${r.id_pendaftaran}`} onClick={() => handleRejectReg(Number(r.id_pendaftaran))} className="rounded bg-[#991B1B] px-3 py-1 font-semibold text-white hover:bg-red-900 disabled:opacity-50">
                          Tolak
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {verifyingReg && (
            <form onSubmit={handleConfirmVerifyReg} className="border-t-2 border-[#1E3A8A] bg-[#EFF6FF] p-4 text-xs space-y-3">
              <div className="font-bold text-[#1E3A8A]">
                Konfirmasi Penerimaan Simpanan Pokok (Tunai) — {String(verifyingReg.no_formulir)}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="font-semibold block mb-1">Tanggal Terima Kas</label>
                  <input type="date" className="input-editable font-ledger" value={verTglSp} onChange={(e) => setVerTglSp(e.target.value)} required />
                </div>
                <label className="sm:col-span-2 flex items-start gap-2 rounded-md border border-[#93C5FD] bg-white p-2.5 cursor-pointer">
                  <input type="checkbox" checked={verSpChecked} onChange={(e) => setVerSpChecked(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>
                    Uang <strong>Simpanan Pokok sebesar {formatRp(Number(((verifyingReg.detail as Record<string, unknown> | null)?.sp_nominal) ?? policy.simpanan_pokok))}</strong> telah diterima secara <strong>Tunai</strong> (akan langsung masuk ke kas &amp; saldo awal anggota).
                  </span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setVerifyingReg(null)} className="rounded border border-[#CBD5E1] bg-white px-4 py-1.5 font-semibold">Batal</button>
                <button type="submit" disabled={!verSpChecked || busyId === `reg-${verifyingReg.id_pendaftaran}`} className="rounded bg-[#1E3A8A] px-4 py-1.5 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
                  Aktifkan Anggota &amp; Catat SP Tunai
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {isPengurus && (
        <form onSubmit={handleRegisterDirect} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#1E3A8A] flex items-center gap-1.5">
            <UserCheck className="h-4 w-4" /> Formulir Pendaftaran Anggota Baru oleh Pengurus [I-1 → O-1]
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="input-editable font-ledger" placeholder="NIP Pegawai *" value={nip} onChange={(e) => setNip(e.target.value)} required />
            <input className="input-editable font-ledger" maxLength={16} placeholder="NIK 16 digit *" value={nik} onChange={(e) => setNik(e.target.value.replace(/\D/g, ''))} required />
            <input className="input-editable" placeholder="Nama Lengkap *" value={nama} onChange={(e) => setNama(e.target.value)} required />
            <input className="input-editable" placeholder="Tempat Lahir" value={tempatLahir} onChange={(e) => setTempatLahir(e.target.value)} />
            <input type="date" className="input-editable" value={tglLahir} onChange={(e) => setTglLahir(e.target.value)} />
            <select className="input-editable" value={jk} onChange={(e) => setJk(e.target.value as 'L' | 'P')}>
              <option value="L">Laki-laki (L)</option>
              <option value="P">Perempuan (P)</option>
            </select>
            <input className="input-editable" placeholder="Unit Kerja" value={unit} onChange={(e) => setUnit(e.target.value)} />
            <input className="input-editable" placeholder="Jabatan" value={jabatan} onChange={(e) => setJabatan(e.target.value)} />
            <input className="input-editable font-ledger" placeholder="No. HP *" value={hp} onChange={(e) => setHp(e.target.value)} required />
            <input className="input-editable sm:col-span-2" placeholder="Alamat Lengkap" value={alamat} onChange={(e) => setAlamat(e.target.value)} />
            <input type="email" className="input-editable" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input type="password" className="input-editable" placeholder="Password Awal (min 6 karakter) *" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] px-3 py-2 text-[#475569]">
              <span className="truncate">{ktpFile ? ktpFile.name : 'Scan KTP (.jpg/.png/.pdf) *'}</span>
              <Upload className="h-3.5 w-3.5" />
              <input ref={ktpRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setKtpFile(e.target.files?.[0] || null)} />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] px-3 py-2 text-[#475569]">
              <span className="truncate">{fotoFile ? fotoFile.name : 'Pas Foto (opsional)'}</span>
              <Upload className="h-3.5 w-3.5" />
              <input ref={fotoRef} type="file" accept=".jpg,.jpeg,.png" className="hidden" onChange={(e) => setFotoFile(e.target.files?.[0] || null)} />
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} className="h-4 w-4" />
              <span>Setuju Potong Gaji (Simp. Wajib)</span>
            </label>
          </div>
          <div className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#1E3A8A]">Setoran Awal Simpanan Pokok (Wajib Tunai)</span>
              <span className="font-ledger rounded bg-[#1E3A8A] px-2 py-0.5 text-[11px] font-bold text-white">
                {formatRp(policy.simpanan_pokok)} • TUNAI
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <input className="input-editable" placeholder="No. Kwitansi Tunai (opsional)" value={spRef} onChange={(e) => setSpRef(e.target.value)} />
              <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-[#475569]">
                <span className="truncate">{spFile ? spFile.name : 'Foto Kwitansi SP (opsional)'}</span>
                <Upload className="h-3.5 w-3.5" />
                <input ref={spFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setSpFile(e.target.files?.[0] || null)} />
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#1E3A8A]">
                <input type="checkbox" checked={spDiterimaTunai} onChange={(e) => setSpDiterimaTunai(e.target.checked)} className="h-4 w-4" />
                <span>Uang Tunai {formatRp(policy.simpanan_pokok)} diterima *</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busyReg} className="rounded-md bg-[#1E3A8A] px-5 py-2 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
              {busyReg ? 'Mendaftarkan...' : 'Daftarkan & Terbitkan [O-1]'}
            </button>
          </div>
        </form>
      )}

      {/* Daftar Anggota */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-sm font-bold text-[#0F172A]">Daftar Induk Anggota</h2>
          <button onClick={() => openDoc('O-1')} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold hover:bg-[#EFF4FA]">
            <FileText className="h-3.5 w-3.5" /> Cetak [O-1]
          </button>
        </div>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Anggota</th>
                <th className="px-3 py-2.5">NIP / NIK</th>
                <th className="px-3 py-2.5">Nama Lengkap</th>
                <th className="px-3 py-2.5">Unit / Jabatan</th>
                <th className="px-3 py-2.5 text-right">Total Simpanan</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {members.map((m) => (
                <tr key={String(m.id_anggota)} data-ref={String(m.no_anggota)} className={highlightedRef === String(m.no_anggota) ? 'bg-amber-50' : 'hover:bg-[#F8FAFC]'}>
                  <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(m.no_anggota)}</td>
                  <td className="px-3 py-2 font-ledger">
                    <div>{String(m.nip)}</div>
                    <div className="text-[11px] text-[#64748B]">{String(m.nik)}</div>
                  </td>
                  <td className="px-3 py-2 font-medium">{String(m.nama_lengkap)}</td>
                  <td className="px-3 py-2">{String(m.unit_kerja || '-')} • {String(m.jabatan || '-')}</td>
                  <td className="px-3 py-2 text-right font-ledger font-semibold">{formatRp(Number(m.saldo_simpanan))}</td>
                  <td className="px-3 py-2 text-center">
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                      m.status_anggota === 'Aktif' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                    }`}>{String(m.status_anggota)}</span>
                  </td>
                  <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                    <button onClick={() => openDoc('O-1', `?id_anggota=${m.id_anggota}`)} className="rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]">
                      Kartu [O-1]
                    </button>
                    {isPengurus && (
                      <button
                        onClick={() => handleToggleStatus(Number(m.id_anggota), m.status_anggota === 'Aktif' ? 'Nonaktif' : 'Aktif')}
                        className="rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]"
                      >
                        {m.status_anggota === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* [I-7 -> O-7] Perubahan Data Anggota */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2 className="text-sm font-bold text-[#1E3A8A]">Formulir Perubahan Data Anggota [I-7] &amp; Konfirmasi [O-7]</h2>
          <button onClick={() => openDoc('O-7')} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold hover:bg-[#EFF4FA]">
            <FileText className="h-3.5 w-3.5" /> Cetak [O-7]
          </button>
        </div>

        {(user.role === 'Anggota' || isPengurus) && (
          <form onSubmit={handleSubmitPerubahan} className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs border border-[#CBD5E1] rounded-md p-4 bg-[#F8FAFC]">
            {isPengurus && (
              <select className="input-editable" value={updAnggota} onChange={(e) => setUpdAnggota(Number(e.target.value))}>
                {members.filter((m) => m.status_anggota === 'Aktif').map((m) => (
                  <option key={String(m.id_anggota)} value={Number(m.id_anggota)}>{String(m.no_anggota)} - {String(m.nama_lengkap)}</option>
                ))}
              </select>
            )}
            <select className="input-editable" value={updField} onChange={(e) => setUpdField(e.target.value)}>
              {UPDATE_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </select>
            <input className="input-editable" placeholder="Nilai Data Baru *" value={updBaru} onChange={(e) => setUpdBaru(e.target.value)} required />
            <input className="input-editable" placeholder="Alasan Perubahan" value={updAlasan} onChange={(e) => setUpdAlasan(e.target.value)} />
            <div className={`flex gap-2 ${isPengurus ? '' : 'sm:col-span-2'}`}>
              <label className="flex-1 flex cursor-pointer items-center justify-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2 py-2 text-[#475569]">
                <Upload className="h-3.5 w-3.5" /> {updFile ? updFile.name : 'Berkas'}
                <input ref={updFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setUpdFile(e.target.files?.[0] || null)} />
              </label>
              <button type="submit" disabled={busyUpd} className="rounded-md bg-[#1E3A8A] px-3 py-2 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
                Ajukan
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Perubahan</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5">Data Diubah</th>
                <th className="px-3 py-2.5">Lama → Baru</th>
                <th className="px-3 py-2.5 text-center">Berkas</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                {isPengurus && <th className="px-3 py-2.5 text-center">Verifikasi ({pendingUpd.length})</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {perubahan.length === 0 ? (
                <tr><td colSpan={isPengurus ? 7 : 6} className="py-5 text-center text-[#64748B]">Belum ada permohonan perubahan data.</td></tr>
              ) : (
                perubahan.map((u) => (
                  <tr key={String(u.id_perubahan)} data-ref={String(u.no_perubahan)} className={highlightedRef === String(u.no_perubahan) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(u.no_perubahan)}</td>
                    <td className="px-3 py-2">{String(u.no_anggota)} - {String(u.nama_lengkap)}</td>
                    <td className="px-3 py-2 font-medium">{String(u.data_diubah)}</td>
                    <td className="px-3 py-2">{String(u.data_lama || '-')} → <strong>{String(u.data_baru)}</strong></td>
                    <td className="px-3 py-2 text-center">
                      {u.dokumen_pendukung ? (
                        <button onClick={() => openAuthenticatedAttachment(String(u.dokumen_pendukung)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                          <Paperclip className="h-3 w-3" /> Lihat
                        </button>
                      ) : '-'}
                    </td>
                    <td className="px-3 py-2 text-center font-semibold">{String(u.status_verifikasi)}</td>
                    {isPengurus && (
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1">
                        {u.status_verifikasi === 'Menunggu' ? (
                          <>
                            <button disabled={busyId === `upd-${u.id_perubahan}`} onClick={() => handleVerifyUpd(Number(u.id_perubahan), 'Terverifikasi')} className="inline-flex items-center gap-1 rounded bg-[#1E3A8A] px-2.5 py-1 text-white font-semibold hover:bg-[#1E40AF] disabled:opacity-50">
                              <CheckCircle2 className="h-3 w-3" /> Setujui
                            </button>
                            <button disabled={busyId === `upd-${u.id_perubahan}`} onClick={() => handleVerifyUpd(Number(u.id_perubahan), 'Ditolak')} className="rounded bg-[#991B1B] px-2.5 py-1 text-white font-semibold hover:bg-red-900 disabled:opacity-50">
                              Tolak
                            </button>
                          </>
                        ) : (
                          <span className="text-[#64748B]">{String(u.petugas_verifikasi || '-')}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O-1'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
