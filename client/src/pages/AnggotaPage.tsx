import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileText, Search, Upload, UserCheck, AlertCircle, Pencil, Paperclip } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface PegawaiCheckResult {
  valid: boolean;
  already_member: boolean;
  existing_no_anggota: string | null;
  preview_no_anggota: string;
  preview_no_formulir: string;
  pegawai: {
    nip: string;
    nama: string;
    tempat_lahir: string;
    tgl_lahir: string;
    jenis_kelamin: string;
    alamat: string;
    no_telp: string;
    kode_dept: string;
    nama_dept: string;
    jabatan: string;
    status_pegawai: string;
    email: string | null;
  };
}

interface AnggotaRow {
  no_anggota: string;
  nip: string;
  nama: string;
  nama_dept: string;
  jabatan: string;
  nik_ktp: string;
  no_telp: string;
  email: string | null;
  tgl_daftar: string;
  status_anggota: 'Aktif' | 'Non-Aktif';
  menunggu_aktivasi?: boolean;
  lampiran_ktp?: string | null;
  saldo_simpanan: number | null;
  sisa_pinjaman: number | null;
}

interface AnggotaPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

function getTodayLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const AnggotaPage: React.FC<AnggotaPageProps> = ({ user, policy, focusTarget }) => {
  const [members, setMembers] = useState<AnggotaRow[]>([]);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);
  const [pegawaiDir, setPegawaiDir] = useState<
    Array<{ nip: string; nama: string; nama_dept: string; status_pegawai: string; already_member: number }>
  >([]);
  const [search, setSearch] = useState('');

  // Form [I1] state (Petugas only)
  const [nip, setNip] = useState('');
  const [checkData, setCheckData] = useState<PegawaiCheckResult | null>(null);
  const [nikKtp, setNikKtp] = useState('');
  const [noTelp, setNoTelp] = useState('');
  const [email, setEmail] = useState('');
  const [tglDaftar, setTglDaftar] = useState(getTodayLocalIso);
  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [caraBayarSimpok, setCaraBayarSimpok] = useState<'Transfer' | 'Tunai' | 'Potong Gaji'>('Transfer');
  const [refSimpok, setRefSimpok] = useState('');
  const [bankSimpok, setBankSimpok] = useState('');
  const [buktiSimpok, setBuktiSimpok] = useState<File | null>(null);
  const [konfirmasiSimpok, setKonfirmasiSimpok] = useState(false);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [activatingNo, setActivatingNo] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const ktpInputRef = useRef<HTMLInputElement | null>(null);
  const buktiSimpokInputRef = useRef<HTMLInputElement | null>(null);
  const handledFocusNonceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  // Edit Contact / Status Modal (Petugas only)
  const [editingMember, setEditingMember] = useState<AnggotaRow | null>(null);
  const [editTelp, setEditTelp] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editStatus, setEditStatus] = useState<'Aktif' | 'Non-Aktif'>('Aktif');

  // Modal [O1]
  const [docPayload, setDocPayload] = useState<Record<string, unknown> | null>(null);

  const isPetugas = user.role === 'Petugas';

  const loadMembers = useCallback(() => {
    apiFetch<{ anggota: AnggotaRow[] }>('/api/anggota')
      .then((res) => {
        if (mountedRef.current) setMembers(res.anggota);
      })
      .catch(() => {});
    if (isPetugas) {
      apiFetch<{
        pegawai: Array<{ nip: string; nama: string; nama_dept: string; status_pegawai: string; already_member: number }>;
      }>('/api/personalia/list')
        .then((res) => {
          if (mountedRef.current) setPegawaiDir(res.pegawai);
        })
        .catch(() => {});
    }
  }, [isPetugas]);

  useEffect(() => {
    if (feedback) showFeedbackPopup(feedback.type, feedback.text);
  }, [feedback]);

  useEffect(() => {
    mountedRef.current = true;
    loadMembers();
    const onRealtime = () => loadMembers();
    window.addEventListener('koperasi:realtime-update', onRealtime);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('koperasi:realtime-update', onRealtime);
    };
  }, [loadMembers]);

  useEffect(() => {
    if (!focusTarget || members.length === 0) return;
    if (handledFocusNonceRef.current === focusTarget.nonce) return;
    handledFocusNonceRef.current = focusTarget.nonce;

    setSearch('');
    const refId = focusTarget.referensiId;
    setHighlightedRef(refId);

    const scrollTimer = window.setTimeout(() => {
      const containerId = focusTarget.kategori === 'VERIFIKASI' ? 'anggota-verifikasi-section' : 'anggota-list-section';
      const container = document.getElementById(containerId);
      const row = refId
        ? Array.from(document.querySelectorAll<HTMLElement>(`#${containerId} [data-ref], [data-ref]`)).find(
            (el) => el.dataset.ref === refId
          )
        : null;
      (row || container)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);

    const clearTimer = window.setTimeout(() => {
      setHighlightedRef(null);
    }, 4500);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, members.length]);

  useEffect(() => {
    if (!editingMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingMember(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingMember]);

  const handleCekNip = async (nipOverride?: string) => {
    const target = (nipOverride ?? nip).trim();
    setFeedback(null);
    setCheckData(null);
    if (!target) {
      setFeedback({ type: 'err', text: 'Masukkan NIP Pegawai terlebih dahulu.' });
      return;
    }
    setChecking(true);
    try {
      const res = await apiFetch<PegawaiCheckResult>(`/api/personalia/check-nip/${encodeURIComponent(target)}`);
      setCheckData(res);
      setNoTelp(res.pegawai.no_telp || '');
      setEmail(res.pegawai.email || '');
      if (res.already_member) {
        setFeedback({
          type: 'err',
          text: `Pegawai ${res.pegawai.nama} sudah terdaftar sebagai anggota (${res.existing_no_anggota}).`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setChecking(false);
    }
  };

  const handleReset = () => {
    setNip('');
    setCheckData(null);
    setNikKtp('');
    setNoTelp('');
    setEmail('');
    setKtpFile(null);
    setCaraBayarSimpok('Transfer');
    setRefSimpok('');
    setBankSimpok('');
    setBuktiSimpok(null);
    setKonfirmasiSimpok(false);
    if (ktpInputRef.current) ktpInputRef.current.value = '';
    if (buktiSimpokInputRef.current) buktiSimpokInputRef.current.value = '';
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!checkData || !checkData.valid || checkData.already_member) {
      setFeedback({ type: 'err', text: 'Silakan lakukan Cek NIP ke SI Personalia dan pastikan pegawai belum terdaftar.' });
      return;
    }
    if (!/^\d{16}$/.test(nikKtp.trim())) {
      setFeedback({ type: 'err', text: 'NIK / No. KTP wajib 16 digit angka.' });
      return;
    }
    if (!ktpFile) {
      setFeedback({ type: 'err', text: 'Silakan unggah berkas scan/foto KTP (wajib RB-01).' });
      return;
    }
    if (!konfirmasiSimpok) {
      setFeedback({
        type: 'err',
        text: 'Konfirmasi penerimaan setoran awal Simpanan Pokok wajib dicentang saat pendaftaran.',
      });
      return;
    }
    if (caraBayarSimpok === 'Transfer' && !refSimpok.trim()) {
      setFeedback({ type: 'err', text: 'No. Referensi transfer Simpanan Pokok wajib diisi.' });
      return;
    }
    if ((caraBayarSimpok === 'Transfer' || caraBayarSimpok === 'Tunai') && !buktiSimpok) {
      setFeedback({
        type: 'err',
        text: 'Bukti pembayaran Simpanan Pokok wajib diunggah untuk metode Transfer/Tunai.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('nip', checkData.pegawai.nip);
      fd.append('nik_ktp', nikKtp.trim());
      fd.append('no_telp', noTelp.trim());
      fd.append('email', email.trim());
      fd.append('tgl_daftar', tglDaftar);
      fd.append('lampiran_ktp', ktpFile);
      fd.append('cara_bayar_simpok', caraBayarSimpok);
      fd.append('nominal_simpok', String(policy.simpanan_pokok));
      fd.append('no_referensi_simpok', caraBayarSimpok === 'Transfer' ? refSimpok.trim() : '');
      fd.append('bank_asal_simpok', caraBayarSimpok === 'Transfer' ? bankSimpok.trim() : '');
      fd.append('konfirmasi_simpok', 'true');
      if (caraBayarSimpok !== 'Potong Gaji' && buktiSimpok) {
        fd.append('bukti_simpanan_pokok', buktiSimpok);
      }

      const res = await apiFetch<{ message: string; anggota: AnggotaRow }>('/api/anggota', {
        method: 'POST',
        body: fd,
      });

      setFeedback({ type: 'ok', text: res.message });
      loadMembers();
      openKartuO1(res.anggota.no_anggota);
      setNip('');
      setCheckData(null);
      setNikKtp('');
      setNoTelp('');
      setEmail('');
      setKtpFile(null);
      setCaraBayarSimpok('Transfer');
      setRefSimpok('');
      setBankSimpok('');
      setBuktiSimpok(null);
      setKonfirmasiSimpok(false);
      if (ktpInputRef.current) ktpInputRef.current.value = '';
      if (buktiSimpokInputRef.current) buktiSimpokInputRef.current.value = '';
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const openKartuO1 = async (noAnggota: string) => {
    try {
      const res = await apiFetch<Record<string, unknown>>(`/api/reports/data/O1?no_anggota=${encodeURIComponent(noAnggota)}`);
      setDocPayload(res);
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    }
  };

  const openEditModal = (m: AnggotaRow) => {
    setEditingMember(m);
    setEditTelp(m.no_telp || '');
    setEditEmail(m.email || '');
    setEditStatus(m.status_anggota);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || editSaving) return;
    setFeedback(null);
    setEditSaving(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/anggota/${encodeURIComponent(editingMember.no_anggota)}`, {
        method: 'PATCH',
        body: JSON.stringify({ no_telp: editTelp, email: editEmail, status_anggota: editStatus }),
      });
      setFeedback({ type: 'ok', text: res.message });
      setEditingMember(null);
      loadMembers();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setEditSaving(false);
    }
  };

  const handleQuickActivate = async (noAnggota: string, nama: string) => {
    if (activatingNo) return;
    setFeedback(null);
    setActivatingNo(noAnggota);
    try {
      const res = await apiFetch<{ message: string }>(`/api/anggota/${encodeURIComponent(noAnggota)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status_anggota: 'Aktif' }),
      });
      setFeedback({ type: 'ok', text: `Anggota ${nama} (${noAnggota}) berhasil diaktifkan. ${res.message}` });
      loadMembers();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setActivatingNo(null);
    }
  };

  const pendingActivation = members.filter((m) => m.menunggu_aktivasi || m.status_anggota === 'Non-Aktif');

  const filtered = members.filter(
    (m) =>
      m.no_anggota.toLowerCase().includes(search.toLowerCase()) ||
      m.nip.toLowerCase().includes(search.toLowerCase()) ||
      m.nama.toLowerCase().includes(search.toLowerCase()) ||
      m.nama_dept.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {feedback && !isPetugas && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Antrean Verifikasi & Aktivasi Pendaftar Daring (Petugas Only) */}
      {isPetugas && pendingActivation.length > 0 && (
        <div
          id="anggota-verifikasi-section"
          className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3">
            <h2 className="text-sm sm:text-base font-bold text-[#1E3A8A]">
              Verifikasi &amp; Aktivasi Pendaftar Anggota Daring
            </h2>
            <span className="font-ledger ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
              {pendingActivation.length} Menunggu Aktivasi
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#CBD5E1] bg-[#F8FAFC] text-left font-bold text-[#0F172A]">
                  <th className="px-3 py-2.5">No. Anggota</th>
                  <th className="px-3 py-2.5">NIP</th>
                  <th className="px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">Departemen / Jabatan</th>
                  <th className="px-3 py-2.5">Tgl Daftar</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                  <th className="px-3 py-2.5 text-center">Berkas &amp; Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {pendingActivation.map((m) => (
                  <tr
                    key={`pending-agt-${m.no_anggota}`}
                    data-ref={m.no_anggota}
                    className={`transition-colors duration-300 ${
                      highlightedRef === m.no_anggota
                        ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                        : 'bg-[#EFF6FF]/40'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{m.no_anggota}</td>
                    <td className="px-3 py-2.5 font-ledger text-[#475569]">{m.nip}</td>
                    <td className="px-3 py-2.5 font-medium text-[#0F172A]">{m.nama}</td>
                    <td className="px-3 py-2.5 text-[#475569]">
                      {m.nama_dept} &bull; {m.jabatan}
                    </td>
                    <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(m.tgl_daftar)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span className="ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
                        {m.menunggu_aktivasi ? 'Menunggu Aktivasi' : 'Non-Aktif'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {m.lampiran_ktp && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await openAuthenticatedAttachment(m.lampiran_ktp!);
                              } catch (err) {
                                setFeedback({ type: 'err', text: (err as Error).message });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] text-[#0F172A] font-semibold hover:bg-[#EFF4FA]"
                          >
                            <Paperclip className="h-3.5 w-3.5" /> KTP
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openKartuO1(m.no_anggota)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] text-[#1E3A8A] font-semibold hover:bg-[#EFF6FF]"
                        >
                          <FileText className="h-3.5 w-3.5" /> Lihat [O1]
                        </button>
                        <button
                          type="button"
                          disabled={activatingNo === m.no_anggota}
                          onClick={() => handleQuickActivate(m.no_anggota, m.nama)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-3 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> {activatingNo === m.no_anggota ? 'Memproses...' : 'Aktifkan'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FORM PENDAFTARAN ANGGOTA BARU [I1] - Petugas Koperasi Only */}
      {isPetugas && (
        <div className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
            <h2 className="text-base font-bold tracking-wide text-[#1E3A8A]">FORM PENDAFTARAN ANGGOTA BARU [I1]</h2>
            <span className="font-ledger text-xs font-semibold text-[#334155]">KOPERASI KARYAWAN PT ABC</span>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-md border px-4 py-3 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Pilih dari SI Personalia</label>
              <div className="md:col-span-8">
                <select
                  className="input-editable text-xs"
                  value={nip}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNip(val);
                    if (val) {
                      handleCekNip(val);
                    } else {
                      setCheckData(null);
                    }
                  }}
                >
                  <option value="">-- Pilih dari {pegawaiDir.length} karyawan PT ABC (Aktif / Non-Aktif) --</option>
                  {pegawaiDir.map((p) => (
                    <option key={p.nip} value={p.nip} disabled={Boolean(p.already_member)}>
                      {p.nip} - {p.nama} ({p.nama_dept}) [{p.status_pegawai}]{p.already_member ? ' (Sudah Anggota)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">NIP Pegawai *</label>
              <div className="md:col-span-8 flex gap-2">
                <input
                  type="text"
                  className="input-editable font-ledger"
                  placeholder="Ketik NIP lalu tekan Cek NIP (SI Personalia)"
                  value={nip}
                  onChange={(e) => {
                    setNip(e.target.value);
                    if (checkData) setCheckData(null);
                  }}
                />
                <button
                  type="button"
                  onClick={() => handleCekNip()}
                  disabled={checking}
                  className="shrink-0 rounded-md bg-[#1E3A8A] px-5 py-2 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
                >
                  {checking ? 'Cek...' : 'Cek NIP'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">No Anggota</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly font-ledger"
                  value={checkData ? checkData.preview_no_anggota : ''}
                  placeholder="Dibuat otomatis oleh sistem"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-[#334155]">Nama Pegawai</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={checkData?.pegawai.nama || ''}
                  placeholder="terisi otomatis dari SI Personalia"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">Tempat, Tanggal Lahir</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={
                    checkData
                      ? `${checkData.pegawai.tempat_lahir}, ${formatDateID(checkData.pegawai.tgl_lahir)}`
                      : ''
                  }
                  placeholder="terisi otomatis dari SI Personalia"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">Jenis Kelamin</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={checkData?.pegawai.jenis_kelamin || ''}
                  placeholder="terisi otomatis dari SI Personalia"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">Alamat Lengkap</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={checkData?.pegawai.alamat || ''}
                  placeholder="terisi otomatis dari SI Personalia"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">Departemen / Jabatan</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={checkData ? `${checkData.pegawai.nama_dept} / ${checkData.pegawai.jabatan}` : ''}
                  placeholder="terisi otomatis dari SI Personalia"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">NIK / No. KTP (16 digit) *</label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  maxLength={16}
                  className="input-editable"
                  placeholder="input 16 digit NIK sesuai KTP"
                  value={nikKtp}
                  onChange={(e) => setNikKtp(e.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">No Telepon / HP &amp; Email *</label>
              <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  className="input-editable"
                  placeholder="08xxxxxxxxxx"
                  value={noTelp}
                  onChange={(e) => setNoTelp(e.target.value)}
                  required
                />
                <input
                  type="email"
                  className="input-editable"
                  placeholder="email aktif (opsional)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-slate-700">Tanggal Daftar</label>
              <div className="md:col-span-8">
                <input
                  type="date"
                  className="input-editable"
                  value={tglDaftar}
                  onChange={(e) => setTglDaftar(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
              <label className="md:col-span-4 text-sm font-medium text-[#334155]">Unggah Berkas KTP *</label>
              <div className="md:col-span-8">
                <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#475569] hover:border-[#1E3A8A] transition">
                  <span className="truncate">{ktpFile ? ktpFile.name : 'pilih file scan/foto KTP (.jpg / .png / .pdf)'}</span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#EFF4FA] px-2.5 py-0.5 text-xs font-semibold text-[#0F172A] border border-[#CBD5E1]">
                    <Upload className="h-3.5 w-3.5" /> Unggah
                  </span>
                  <input
                    ref={ktpInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf"
                    className="hidden"
                    onChange={(e) => setKtpFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>

            {/* Setoran Awal Simpanan Pokok (Wajib saat Mendaftar) */}
            <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2">
                <span className="text-sm font-bold text-[#1E3A8A]">
                  Setoran Awal Simpanan Pokok (Wajib saat Mendaftar)
                </span>
                <span className="font-ledger rounded-xs bg-[#1E3A8A] px-2.5 py-0.5 text-xs font-semibold text-white">
                  {formatRp(policy.simpanan_pokok)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Nominal Simpanan Pokok</label>
                <div className="md:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger font-semibold text-[#1E3A8A]"
                    value={formatRp(policy.simpanan_pokok)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Metode Pembayaran *</label>
                <div className="md:col-span-8">
                  <select
                    className="input-editable"
                    value={caraBayarSimpok}
                    onChange={(e) => {
                      const next = e.target.value as 'Transfer' | 'Tunai' | 'Potong Gaji';
                      setCaraBayarSimpok(next);
                      if (next !== 'Transfer') {
                        setRefSimpok('');
                        setBankSimpok('');
                      }
                      if (next === 'Potong Gaji') {
                        setBuktiSimpok(null);
                        if (buktiSimpokInputRef.current) buktiSimpokInputRef.current.value = '';
                      }
                    }}
                  >
                    <option value="Transfer">Transfer Bank</option>
                    <option value="Tunai">Tunai (Loket Koperasi)</option>
                    <option value="Potong Gaji">Potong Gaji Awal</option>
                  </select>
                </div>
              </div>

              {caraBayarSimpok === 'Transfer' && (
                <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                  <label className="md:col-span-4 text-sm font-medium text-[#334155]">Ref. &amp; Bank Pengirim *</label>
                  <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      className="input-editable"
                      placeholder="No. Referensi Transfer"
                      value={refSimpok}
                      onChange={(e) => setRefSimpok(e.target.value)}
                    />
                    <input
                      type="text"
                      className="input-editable"
                      placeholder="Bank Asal (mis: BCA / Mandiri)"
                      value={bankSimpok}
                      onChange={(e) => setBankSimpok(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {caraBayarSimpok !== 'Potong Gaji' && (
                <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                  <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Bukti Bayar Simpanan Pokok *</label>
                  <div className="md:col-span-8">
                    <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[42px] text-sm text-[#475569] hover:border-[#1E3A8A]">
                      <span className="truncate">
                        {buktiSimpok ? buktiSimpok.name : 'Unggah bukti transfer / kuitansi tunai (.jpg / .png / .pdf)'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xs bg-[#EFF4FA] border border-[#CBD5E1] px-2.5 py-0.5 text-xs font-semibold text-[#0F172A]">
                        <Upload className="h-3.5 w-3.5" /> Unggah
                      </span>
                      <input
                        ref={buktiSimpokInputRef}
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                        className="hidden"
                        onChange={(e) => setBuktiSimpok(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-xs text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={konfirmasiSimpok}
                  onChange={(e) => setKonfirmasiSimpok(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#1E3A8A]"
                />
                <span>
                  Setoran awal <strong>Simpanan Pokok</strong> sebesar <strong>{formatRp(policy.simpanan_pokok)}</strong> telah
                  diterima/diverifikasi dan otomatis dicatat ke Buku Simpanan (<code>SP</code>) &amp; Saldo Kas Koperasi saat pendaftaran.
                </span>
              </label>
            </div>

            <div className="pt-3 flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-t border-[#CBD5E1]">
              <p className="text-xs italic text-[#475569] max-w-xl">
                Kolom read-only terisi otomatis dari SI Personalia tanpa input ulang. Pendaftaran ditolak otomatis apabila NIP bukan pegawai aktif PT ABC atau Simpanan Pokok awal belum dibayar. Setelah disimpan, sistem menerbitkan Kartu Keanggotaan Aktif [O1].
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-md bg-[#1E3A8A] px-7 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-md border border-[#CBD5E1] bg-white px-7 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
                >
                  Batal
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Daftar Anggota Aktif & Cetak [O1] */}
      <div id="anggota-list-section" className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-[#1E3A8A]" />
            <h3 className="text-base font-bold text-[#0F172A]">
              {user.role === 'Anggota'
                ? 'Kartu & Profil Keanggotaan Saya'
                : 'Daftar Anggota Koperasi Terdaftar'}
            </h3>
          </div>
          {user.role !== 'Anggota' && (
            <div className="relative w-full sm:w-72">
              <Search className="h-4 w-4 text-[#475569] absolute left-3 top-3" />
              <input
                type="text"
                className="input-editable pl-9"
                placeholder="Cari No. Anggota / NIP / Nama..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left text-xs font-bold text-[#0F172A]">
                <th className="px-3 py-2.5">No. Anggota</th>
                <th className="px-3 py-2.5">NIP</th>
                <th className="px-3 py-2.5">Nama Anggota</th>
                <th className="px-3 py-2.5">Departemen / Jabatan</th>
                <th className="px-3 py-2.5">Tgl Daftar</th>
                <th className="px-3 py-2.5 text-right">Saldo Simpanan</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA] text-xs">
              {filtered.map((m) => (
                <tr
                  key={m.no_anggota}
                  data-ref={m.no_anggota}
                  className={`transition-colors duration-300 ${
                    highlightedRef === m.no_anggota
                      ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                      : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{m.no_anggota}</td>
                  <td className="px-3 py-2.5 font-ledger text-[#475569]">{m.nip}</td>
                  <td className="px-3 py-2.5 font-medium text-[#0F172A]">{m.nama}</td>
                  <td className="px-3 py-2.5 text-[#475569]">{m.nama_dept} &bull; {m.jabatan}</td>
                  <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(m.tgl_daftar)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#1E3A8A]">
                    {formatRp(Number(m.saldo_simpanan || 0))}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {m.menunggu_aktivasi ? (
                      <span className="ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
                        Menunggu Aktivasi
                      </span>
                    ) : (
                      <span
                        className={`ledger-stamp ${
                          m.status_anggota === 'Aktif'
                            ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-[#CBD5E1] bg-[#EFF4FA] text-[#334155]'
                        }`}
                      >
                        {m.status_anggota}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {isPetugas && m.status_anggota === 'Non-Aktif' && (
                        <button
                          disabled={activatingNo === m.no_anggota}
                          onClick={() => handleQuickActivate(m.no_anggota, m.nama)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1.5 min-h-[38px] text-[11px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3 w-3" /> {activatingNo === m.no_anggota ? 'Memproses...' : 'Aktifkan'}
                        </button>
                      )}
                      <button
                        onClick={() => openKartuO1(m.no_anggota)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[38px] text-[#1E3A8A] font-semibold hover:bg-[#EFF6FF]"
                      >
                        <FileText className="h-3.5 w-3.5" /> Lihat [O1]
                      </button>
                      {m.lampiran_ktp && (
                        <button
                          onClick={async () => {
                            try {
                              await openAuthenticatedAttachment(m.lampiran_ktp!);
                            } catch (err) {
                              setFeedback({ type: 'err', text: (err as Error).message });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[38px] text-[#0F172A] font-semibold hover:bg-[#EFF4FA]"
                        >
                          <Paperclip className="h-3.5 w-3.5" /> KTP
                        </button>
                      )}
                      {isPetugas && (
                        <button
                          onClick={() => openEditModal(m)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[38px] text-[#0369A1] font-semibold hover:bg-[#E0F2FE]"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#475569]">
                    <p className="font-semibold text-[#0F172A]">Tidak ada data anggota yang sesuai.</p>
                    <p className="mt-1 text-xs">Ubah kata kunci pencarian atau daftarkan anggota baru melalui form [I1].</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Edit Kontak / Status Anggota (Petugas only) */}
      {editingMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-agt-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-lg border border-[#CBD5E1] bg-white p-6 shadow-xl space-y-4"
          >
            <h3 id="modal-edit-agt-title" className="text-base font-bold text-[#1E3A8A] border-b border-[#CBD5E1] pb-2">
              Perbarui Data Anggota (<span className="font-ledger">{editingMember.no_anggota}</span>)
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Nama Anggota</label>
              <input type="text" readOnly className="input-readonly" value={editingMember.nama} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">No. Telepon / HP *</label>
              <input
                type="text"
                className="input-editable font-ledger"
                value={editTelp}
                onChange={(e) => setEditTelp(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Email Aktif</label>
              <input
                type="email"
                className="input-editable"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Status Keanggotaan</label>
              <select
                className="input-editable"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as 'Aktif' | 'Non-Aktif')}
              >
                <option value="Aktif">Aktif</option>
                <option value="Non-Aktif">Non-Aktif</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 min-h-[42px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-md bg-[#1E3A8A] px-5 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <DocumentModal
        open={Boolean(docPayload)}
        code="O1"
        payload={docPayload}
        policy={policy}
        onClose={() => setDocPayload(null)}
      />
    </div>
  );
};
