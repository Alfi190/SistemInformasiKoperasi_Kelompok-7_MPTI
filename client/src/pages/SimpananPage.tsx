import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, getCurrentPeriode, openAuthenticatedAttachment, terbilangID } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface AnggotaOption {
  no_anggota: string;
  nip: string;
  nama: string;
  status_anggota: string;
}

interface BatchPreview {
  periode: string;
  no_daftar_potongan: string;
  sumber_dokumen: string;
  items: Array<{
    no_anggota: string;
    nip_pegawai: string;
    nama_anggota: string;
    gaji_bersih: number;
    gaji_tersedia?: number;
    cukup_gaji?: boolean;
    simpok: number;
    simwaj: number;
    total_potongan: number;
    already_processed: boolean;
  }>;
  tot_simpok: number;
  tot_simwaj: number;
  total_akumulasi: number;
}

interface SimpananRow {
  no_transaksi: string;
  no_anggota: string;
  nama_anggota: string;
  kode_jenis: string;
  nama_jenis: string;
  tgl_transaksi: string;
  periode_simpanan: string | null;
  jumlah_setoran: number;
  cara_bayar: string;
  nama_petugas: string;
  bukti_lampiran?: string | null;
  status_verifikasi?: 'Menunggu Verifikasi' | 'Terverifikasi' | 'Ditolak';
}

interface SimpananPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

function getTodayLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const SimpananPage: React.FC<SimpananPageProps> = ({ user, policy, focusTarget }) => {
  const [members, setMembers] = useState<AnggotaOption[]>([]);
  const [history, setHistory] = useState<SimpananRow[]>([]);
  const [pendingSimpanan, setPendingSimpanan] = useState<SimpananRow[]>([]);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);
  const [filterJenis, setFilterJenis] = useState('ALL');
  const [showAllHistory, setShowAllHistory] = useState(false);

  // [I2] Potong Gaji Simp. Pokok & Wajib
  const [periodeGaji, setPeriodeGaji] = useState(getCurrentPeriode);
  const [batch, setBatch] = useState<BatchPreview | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);

  // [I3] Setoran Simpanan Sukarela
  const [selectedAnggota, setSelectedAnggota] = useState(user.no_anggota || '');
  const [nominalSs, setNominalSs] = useState('');
  const [caraBayar, setCaraBayar] = useState<'Tunai' | 'Transfer'>('Transfer');
  const [noReferensi, setNoReferensi] = useState('');
  const [bankAsal, setBankAsal] = useState('');
  const [tglTransaksi, setTglTransaksi] = useState(getTodayLocalIso);
  const [buktiFile, setBuktiFile] = useState<File | null>(null);
  const [ssSaving, setSsSaving] = useState(false);
  const [verifyingNo, setVerifyingNo] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const buktiInputRef = useRef<HTMLInputElement | null>(null);
  const historyReqIdRef = useRef(0);
  const handledFocusNonceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const loadMembers = () => {
    apiFetch<{ anggota: AnggotaOption[] }>('/api/anggota')
      .then((res) => {
        const activeOnly = res.anggota.filter((m) => m.status_anggota === 'Aktif');
        setMembers(activeOnly);
        if (!selectedAnggota && activeOnly.length > 0) {
          setSelectedAnggota(activeOnly[0].no_anggota);
        }
      })
      .catch(() => {});
  };

  const loadHistory = useCallback(() => {
    const reqId = ++historyReqIdRef.current;
    apiFetch<{ simpanan: SimpananRow[] }>(`/api/simpanan?kode_jenis=${filterJenis}`)
      .then((res) => {
        if (!mountedRef.current || reqId !== historyReqIdRef.current) return;
        setHistory(res.simpanan);
        if (user.role === 'Petugas' && filterJenis === 'ALL') {
          setPendingSimpanan(res.simpanan.filter((s) => s.status_verifikasi === 'Menunggu Verifikasi'));
        }
      })
      .catch(() => {});

    if (user.role === 'Petugas' && filterJenis !== 'ALL') {
      apiFetch<{ simpanan: SimpananRow[] }>('/api/simpanan?kode_jenis=ALL')
        .then((res) => {
          if (!mountedRef.current || reqId !== historyReqIdRef.current) return;
          setPendingSimpanan(res.simpanan.filter((s) => s.status_verifikasi === 'Menunggu Verifikasi'));
        })
        .catch(() => {});
    }
  }, [filterJenis, user.role]);

  useEffect(() => {
    if (feedback) showFeedbackPopup(feedback.type, feedback.text);
  }, [feedback]);

  useEffect(() => {
    mountedRef.current = true;
    loadMembers();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const onRealtime = () => loadHistory();
    window.addEventListener('koperasi:realtime-update', onRealtime);
    return () => window.removeEventListener('koperasi:realtime-update', onRealtime);
  }, [loadHistory]);

  useEffect(() => {
    if (!focusTarget) return;
    const isDataReady = focusTarget.kategori === 'VERIFIKASI' ? pendingSimpanan.length > 0 || history.length > 0 : history.length > 0;
    if (!isDataReady) return;
    if (handledFocusNonceRef.current === focusTarget.nonce) return;
    handledFocusNonceRef.current = focusTarget.nonce;

    const refId = focusTarget.referensiId;
    setHighlightedRef(refId);
    if (focusTarget.kategori !== 'VERIFIKASI') {
      setFilterJenis('ALL');
      setShowAllHistory(true);
    }

    const scrollTimer = window.setTimeout(() => {
      const containerId = focusTarget.kategori === 'VERIFIKASI' ? 'simpanan-verifikasi-section' : 'simpanan-riwayat-section';
      const container = document.getElementById(containerId);
      const row = refId
        ? Array.from(document.querySelectorAll<HTMLElement>(`#${containerId} [data-ref], [data-ref]`)).find(
            (el) => el.dataset.ref === refId
          )
        : null;
      (row || container)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);

    const clearTimer = window.setTimeout(() => setHighlightedRef(null), 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, history.length, pendingSimpanan.length]);

  const handleTarikPenggajian = async (periodeOverride?: string, preserveFeedback = false) => {
    if (!preserveFeedback) setFeedback(null);
    setBatchLoading(true);
    const targetPeriode = (periodeOverride ?? periodeGaji).trim();
    try {
      const res = await apiFetch<BatchPreview>(`/api/simpanan/potong-gaji/preview?periode=${encodeURIComponent(targetPeriode)}`);
      setBatch(res);
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBatchLoading(false);
    }
  };

  const handleConfirmBatch = async () => {
    if (!batch) return;
    setFeedback(null);
    setBatchSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/simpanan/potong-gaji/confirm', {
        method: 'POST',
        body: JSON.stringify({ periode: batch.periode }),
      });
      setFeedback({ type: 'ok', text: res.message });
      await handleTarikPenggajian(batch.periode, true);
      loadHistory();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBatchSaving(false);
    }
  };

  const openOutput = async (code: 'O2' | 'O3', query = '') => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}${query}`);
      setDocModal({ code, payload });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    }
  };

  const handleSubmitSukarela = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const num = Number(nominalSs);
    if (!selectedAnggota) {
      setFeedback({ type: 'err', text: 'Pilih Nomor Anggota terlebih dahulu.' });
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setFeedback({ type: 'err', text: 'Nominal setoran sukarela harus berupa angka valid lebih besar dari Rp 0.' });
      return;
    }
    if (caraBayar === 'Transfer' && !noReferensi.trim()) {
      setFeedback({ type: 'err', text: 'Nomor referensi transfer wajib diisi untuk metode Transfer.' });
      return;
    }
    if (user.role === 'Anggota' && !buktiFile) {
      setFeedback({ type: 'err', text: 'Unggah bukti setoran / transfer wajib dilakukan oleh Anggota.' });
      return;
    }

    setSsSaving(true);
    try {
      const fd = new FormData();
      fd.append('no_anggota', selectedAnggota);
      fd.append('jumlah_setoran', String(num));
      fd.append('cara_bayar', caraBayar);
      fd.append('tgl_transaksi', tglTransaksi);
      fd.append('no_referensi', caraBayar === 'Transfer' ? noReferensi.trim() : '');
      fd.append('bank_asal', caraBayar === 'Transfer' ? bankAsal.trim() : '');
      if (buktiFile) fd.append('bukti_lampiran', buktiFile);

      const res = await apiFetch<{ message: string; no_transaksi: string; o3?: Record<string, unknown> | null }>(
        '/api/simpanan/sukarela',
        {
          method: 'POST',
          body: fd,
        }
      );
      setFeedback({ type: 'ok', text: res.message });
      setNominalSs('');
      setNoReferensi('');
      setBankAsal('');
      setBuktiFile(null);
      if (buktiInputRef.current) buktiInputRef.current.value = '';
      loadHistory();
      if (res.o3) {
        openOutput('O3', `?no_transaksi=${encodeURIComponent(res.no_transaksi)}`);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setSsSaving(false);
    }
  };

  const handleVerifikasiSimpanan = async (noTransaksi: string, aksi: 'Setujui' | 'Tolak') => {
    if (verifyingNo) return;
    setFeedback(null);
    setVerifyingNo(noTransaksi);
    try {
      const res = await apiFetch<{ message: string }>(`/api/simpanan/${encodeURIComponent(noTransaksi)}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi }),
      });
      setFeedback({ type: 'ok', text: res.message });
      loadHistory();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setVerifyingNo(null);
    }
  };

  const activeMemberObj = members.find((m) => m.no_anggota === selectedAnggota);

  return (
    <div className="space-y-6">
      {feedback && (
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

      {/* Antrean Verifikasi Setoran Anggota (Petugas Only) */}
      {user.role === 'Petugas' && (
        <div
          id="simpanan-verifikasi-section"
          className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3">
            <h2 className="text-sm sm:text-base font-bold text-[#1E3A8A]">
              Verifikasi Setoran Simpanan dari Anggota
            </h2>
            <span className="font-ledger ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
              {pendingSimpanan.length} Menunggu Verifikasi
            </span>
          </div>
          {pendingSimpanan.length === 0 ? (
            <div className="px-6 py-3.5 text-xs text-[#475569]">
              Belum ada pengajuan setoran simpanan dari anggota yang menunggu verifikasi. Pengajuan Simpanan Sukarela [I3] dari akun Anggota akan otomatis tampil di sini untuk disetujui atau ditolak.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBD5E1] bg-[#F8FAFC] text-left font-bold text-[#0F172A]">
                    <th className="px-3 py-2.5">No. Transaksi</th>
                    <th className="px-3 py-2.5">Tanggal</th>
                    <th className="px-3 py-2.5">Anggota</th>
                    <th className="px-3 py-2.5">Jenis</th>
                    <th className="px-3 py-2.5">Cara Bayar</th>
                    <th className="px-3 py-2.5 text-right">Nominal</th>
                    <th className="px-3 py-2.5 text-center">Bukti &amp; Verifikasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF4FA]">
                  {pendingSimpanan.map((s) => (
                    <tr
                      key={`pending-${s.no_transaksi}`}
                      data-ref={s.no_transaksi}
                      className={`transition-colors duration-300 ${
                        highlightedRef === s.no_transaksi
                          ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                          : 'bg-[#EFF6FF]/40'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{s.no_transaksi}</td>
                      <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(s.tgl_transaksi)}</td>
                      <td className="px-3 py-2.5 text-[#0F172A]">
                        <span className="font-ledger">{s.no_anggota}</span> - {s.nama_anggota}
                      </td>
                      <td className="px-3 py-2.5">{s.nama_jenis}</td>
                      <td className="px-3 py-2.5 text-[#475569]">{s.cara_bayar}</td>
                      <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0F172A]">
                        {formatRp(s.jumlah_setoran)}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {s.bukti_lampiran && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await openAuthenticatedAttachment(s.bukti_lampiran!);
                                } catch (err) {
                                  setFeedback({ type: 'err', text: (err as Error).message });
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                            >
                              <Paperclip className="h-3.5 w-3.5" /> Bukti
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={verifyingNo === s.no_transaksi}
                            onClick={() => handleVerifikasiSimpanan(s.no_transaksi, 'Setujui')}
                            className="rounded-md bg-[#1E3A8A] px-3 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                          >
                            {verifyingNo === s.no_transaksi ? 'Memproses...' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            disabled={verifyingNo === s.no_transaksi}
                            onClick={() => handleVerifikasiSimpanan(s.no_transaksi, 'Tolak')}
                            className="rounded-md bg-[#991B1B] px-3 py-1.5 min-h-[36px] font-semibold text-white hover:bg-red-900 disabled:opacity-60"
                          >
                            Tolak
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Dual Card Layout */}
      <div className={`grid grid-cols-1 ${user.role === 'Petugas' ? 'xl:grid-cols-2' : ''} gap-6`}>
        {/* Left Card: POTONG GAJI SIMP. POKOK & WAJIB [I2] (Petugas only) */}
        {user.role === 'Petugas' && (
          <div className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
              <h2 className="text-sm sm:text-base font-bold tracking-wide text-[#1E3A8A]">POTONG GAJI SIMP. POKOK &amp; WAJIB [I2]</h2>
              <span className="font-ledger text-[11px] font-semibold text-[#334155]">INTEGRASI SI PENGGAJIAN</span>
            </div>

            <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Periode Gaji *</label>
                  <div className="sm:col-span-8 flex gap-2">
                    <input
                      type="text"
                      className="input-editable font-ledger"
                      placeholder="MM/YYYY (contoh: 12/2026)"
                      value={periodeGaji}
                      onChange={(e) => {
                        setPeriodeGaji(e.target.value);
                        if (batch) setBatch(null);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleTarikPenggajian()}
                      disabled={batchLoading}
                      className="shrink-0 rounded-md bg-[#1E3A8A] px-4 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
                    >
                      {batchLoading ? 'Menarik...' : 'Tarik SI Penggajian'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Sumber Daftar</label>
                  <div className="sm:col-span-8">
                    <input
                      type="text"
                      readOnly
                      className="input-readonly"
                      value={batch ? `${batch.sumber_dokumen} (${batch.no_daftar_potongan})` : 'Divisi Penggajian PT ABC (otomatis)'}
                    />
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold text-[#0F172A] mb-2">
                    Daftar Potongan Gaji Simpanan Pokok (1x Daftar) &amp; Wajib (Bulanan):
                  </div>
                  <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#EFF4FA] text-[#0F172A] font-bold border-b border-[#CBD5E1]">
                          <th className="px-2.5 py-2 text-left">NIP / No.Agt</th>
                          <th className="px-2.5 py-2 text-left">Nama Anggota</th>
                          <th className="px-2.5 py-2 text-right">Pokok (1x)</th>
                          <th className="px-2.5 py-2 text-right">Wajib (Bln)</th>
                          <th className="px-2.5 py-2 text-right">Total (Rp)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {batch ? (
                          batch.items.map((item) => (
                            <tr key={item.no_anggota} className={item.already_processed ? 'bg-[#F8FAFC] text-[#475569]' : ''}>
                              <td className="px-2.5 py-2 font-ledger">
                                {item.nip_pegawai}
                                <div className="text-[11px] text-[#475569]">{item.no_anggota}</div>
                              </td>
                              <td className="px-2.5 py-2 font-medium text-[#0F172A]">
                                {item.nama_anggota}
                                {item.cukup_gaji === false && !item.already_processed && (
                                  <div className="text-[11px] font-medium text-[#991B1B]">
                                    Gaji tersedia: <span className="font-ledger">{formatRp(Number(item.gaji_tersedia || 0))}</span> (kurang)
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-right font-ledger">{formatRp(item.simpok)}</td>
                              <td className="px-2.5 py-2 text-right font-ledger">{formatRp(item.simwaj)}</td>
                              <td className="px-2.5 py-2 text-right font-ledger font-semibold">
                                {item.already_processed ? (
                                  'Sudah Tercatat'
                                ) : item.cukup_gaji === false ? (
                                  <span className="ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
                                    Gaji Tidak Cukup
                                  </span>
                                ) : (
                                  formatRp(item.total_potongan)
                                )}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="px-3 py-6 text-center text-[#475569]">
                              Klik &ldquo;Tarik SI Penggajian&rdquo; untuk menampilkan daftar potongan periode <span className="font-ledger">{periodeGaji}</span>.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#EFF4FA] font-bold text-[#0F172A] border-t border-[#CBD5E1]">
                          <td colSpan={2} className="px-2.5 py-2">Total Akumulasi (Loop):</td>
                          <td className="px-2.5 py-2 text-right font-ledger">{batch ? formatRp(batch.tot_simpok) : '-'}</td>
                          <td className="px-2.5 py-2 text-right font-ledger">{batch ? formatRp(batch.tot_simwaj) : '-'}</td>
                          <td className="px-2.5 py-2 text-right font-ledger text-[#1E3A8A]">{batch ? formatRp(batch.total_akumulasi) : 'tot_simpok + tot_simwaj'}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#CBD5E1] space-y-3">
                <p className="text-xs italic text-[#475569]">
                  Ketentuan: Simpanan Pokok dipotong 1x saat mendaftar; Simpanan Wajib terpotong rutin setiap bulan. Konfirmasi sistem menerbitkan Bukti Potongan [O2] &amp; update Riwayat Saldo.
                </p>
                <div className="flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={handleConfirmBatch}
                    disabled={!batch || batch.total_akumulasi === 0 || batchSaving}
                    className="rounded-md bg-[#1E3A8A] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-50"
                  >
                    {batchSaving ? 'Memproses...' : 'Konfirmasi & Simpan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openOutput('O2', `?periode=${encodeURIComponent(periodeGaji)}`)}
                    className="rounded-md border border-[#CBD5E1] bg-white px-5 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
                  >
                    Cetak [O2]
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Right Card: FORM SETORAN SIMPANAN SUKARELA [I3] */}
        <div className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
            <h2 className="text-sm sm:text-base font-bold tracking-wide text-[#1E3A8A]">FORM SETORAN SIMPANAN SUKARELA [I3]</h2>
            <span className="font-ledger text-[11px] font-semibold text-[#334155]">SETORAN ANGGOTA</span>
          </div>

          <form onSubmit={handleSubmitSukarela} className="p-6 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">No Anggota *</label>
              <div className="sm:col-span-8">
                <select
                  className={user.role === 'Anggota' ? 'input-readonly' : 'input-editable'}
                  value={selectedAnggota}
                  disabled={user.role === 'Anggota'}
                  onChange={(e) => setSelectedAnggota(e.target.value)}
                >
                  {members.map((m) => (
                    <option key={m.no_anggota} value={m.no_anggota}>
                      {m.no_anggota} - {m.nama} ({m.nip})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-medium text-[#334155]">Nama Anggota</label>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={activeMemberObj?.nama || ''}
                  placeholder="terisi otomatis dari Basis Data Anggota"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-medium text-[#334155]">Jenis Simpanan</label>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value="Simpanan Sukarela (setoran bebas)"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-medium text-[#334155]">Jumlah Setoran (Rp) *</label>
              <div className="sm:col-span-8">
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  className="input-editable font-ledger tabular-nums"
                  placeholder="contoh: 500000"
                  value={nominalSs}
                  onChange={(e) => setNominalSs(e.target.value)}
                  required
                />
                {Number.isFinite(Number(nominalSs)) && Number(nominalSs) > 0 && (
                  <p className="mt-1 text-[11px] italic text-[#475569]">
                    Terbilang: {terbilangID(Number(nominalSs))}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-medium text-[#334155]">Cara Pembayaran *</label>
              <div className="sm:col-span-8">
                <select
                  className="input-editable"
                  value={caraBayar}
                  onChange={(e) => {
                    const next = e.target.value as 'Tunai' | 'Transfer';
                    setCaraBayar(next);
                    if (next === 'Tunai') {
                      setNoReferensi('');
                      setBankAsal('');
                    }
                  }}
                >
                  <option value="Transfer">Transfer Bank</option>
                  <option value="Tunai">Tunai</option>
                </select>
              </div>
            </div>

            {caraBayar === 'Transfer' && (
              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-medium text-[#334155]">No. Referensi / Bank *</label>
                <div className="sm:col-span-8 grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="No. Ref Transfer"
                    value={noReferensi}
                    onChange={(e) => setNoReferensi(e.target.value)}
                    required
                  />
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="Bank Asal (mis. BCA)"
                    value={bankAsal}
                    onChange={(e) => setBankAsal(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-medium text-[#334155]">Tanggal Transaksi *</label>
              <div className="sm:col-span-8">
                <input
                  type="date"
                  className="input-editable font-ledger"
                  value={tglTransaksi}
                  onChange={(e) => setTglTransaksi(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">
                Unggah Bukti Bayar {user.role === 'Anggota' ? '*' : ''}
              </label>
              <div className="sm:col-span-8">
                <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[42px] text-sm text-[#475569] hover:border-[#1E3A8A]">
                  <span className="truncate">{buktiFile ? buktiFile.name : 'Unggah bukti setor / transfer (.jpg/.png/.pdf)'}</span>
                  <span className="inline-flex items-center gap-1 rounded-xs bg-[#EFF4FA] border border-[#CBD5E1] px-2 py-0.5 text-xs font-semibold text-[#0F172A]">
                    <Upload className="h-3.5 w-3.5" /> Unggah
                  </span>
                  <input
                    ref={buktiInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf"
                    className="hidden"
                    onChange={(e) => setBuktiFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
              <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Petugas Penerima</label>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  readOnly
                  className="input-readonly"
                  value={user.role === 'Anggota' ? 'Menunggu Verifikasi Petugas Koperasi' : `${user.nama} (${user.role})`}
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[#CBD5E1] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <p className="text-xs italic text-[#475569]">
                Menambah Saldo Simpanan Sukarela, Saldo Kas Koperasi, mencatat Riwayat Perubahan Saldo, dan menerbitkan Kuitansi Simpanan Sukarela [O3].
              </p>
              <div className="flex gap-3 shrink-0">
                <button
                  type="submit"
                  disabled={ssSaving}
                  className="rounded-md bg-[#1E3A8A] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
                >
                  {ssSaving ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNominalSs('');
                    setNoReferensi('');
                    setBankAsal('');
                    setBuktiFile(null);
                    if (buktiInputRef.current) buktiInputRef.current.value = '';
                  }}
                  className="rounded-md border border-[#CBD5E1] bg-white px-6 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
                >
                  Batal
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Transaction History */}
      <div id="simpanan-riwayat-section" className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-base font-bold text-[#0F172A]">Riwayat Transaksi Simpanan (Pokok, Wajib &amp; Sukarela)</h3>
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'SP', 'SW', 'SS'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFilterJenis(t)}
                className={`rounded-md px-3 py-2 min-h-[38px] text-xs font-semibold transition-colors duration-150 ${
                  filterJenis === t
                    ? 'bg-[#1E3A8A] text-white'
                    : 'border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#EFF4FA]'
                }`}
              >
                {t === 'ALL' ? 'Semua' : t === 'SP' ? 'Pokok' : t === 'SW' ? 'Wajib' : 'Sukarela'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-bold text-[#0F172A]">
                <th className="px-3 py-2.5">No. Transaksi</th>
                <th className="px-3 py-2.5">Tanggal</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5">Jenis</th>
                <th className="px-3 py-2.5">Periode</th>
                <th className="px-3 py-2.5">Cara Bayar</th>
                <th className="px-3 py-2.5 text-right">Nominal</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Bukti &amp; Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-[#475569]">
                    <p className="font-semibold text-[#0F172A]">Belum ada transaksi simpanan tercatat.</p>
                    <p className="mt-1">Gunakan formulir [I2] atau [I3] di atas untuk mencatat setoran simpanan.</p>
                  </td>
                </tr>
              ) : (
                (showAllHistory ? history : history.slice(0, 30)).map((s) => (
                  <tr
                    key={s.no_transaksi}
                    data-ref={s.no_transaksi}
                    className={`transition-colors duration-300 ${
                      highlightedRef === s.no_transaksi
                        ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{s.no_transaksi}</td>
                    <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(s.tgl_transaksi)}</td>
                    <td className="px-3 py-2.5 text-[#0F172A]">
                      <span className="font-ledger">{s.no_anggota}</span> - {s.nama_anggota}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`ledger-stamp ${
                          s.kode_jenis === 'SP'
                            ? 'border-[#CBD5E1] bg-[#EFF4FA] text-[#0F172A]'
                            : s.kode_jenis === 'SW'
                            ? 'border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]'
                            : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                        }`}
                      >
                        {s.nama_jenis}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-ledger text-[#475569]">{s.periode_simpanan || '-'}</td>
                    <td className="px-3 py-2.5 text-[#475569]">{s.cara_bayar}</td>
                    <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0F172A]">{formatRp(s.jumlah_setoran)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`ledger-stamp ${
                          s.status_verifikasi === 'Menunggu Verifikasi'
                            ? 'border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]'
                            : s.status_verifikasi === 'Ditolak'
                            ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                            : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                        }`}
                      >
                        {s.status_verifikasi || 'Terverifikasi'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {(!s.status_verifikasi || s.status_verifikasi === 'Terverifikasi') && (
                          <button
                            onClick={() => openOutput(s.kode_jenis === 'SS' ? 'O3' : 'O2', `?no_transaksi=${encodeURIComponent(s.no_transaksi)}`)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                          >
                            <FileText className="h-3.5 w-3.5" /> {s.kode_jenis === 'SS' ? '[O3]' : '[O2]'}
                          </button>
                        )}
                        {s.bukti_lampiran && (
                          <button
                            onClick={async () => {
                              try {
                                await openAuthenticatedAttachment(s.bukti_lampiran!);
                              } catch (err) {
                                setFeedback({ type: 'err', text: (err as Error).message });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                          >
                            <Paperclip className="h-3.5 w-3.5" /> Lampiran
                          </button>
                        )}
                        {user.role === 'Petugas' && s.status_verifikasi === 'Menunggu Verifikasi' && (
                          <>
                            <button
                              disabled={verifyingNo === s.no_transaksi}
                              onClick={() => handleVerifikasiSimpanan(s.no_transaksi, 'Setujui')}
                              className="rounded-md bg-[#1E3A8A] px-2.5 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                            >
                              {verifyingNo === s.no_transaksi ? 'Memproses...' : 'Setujui'}
                            </button>
                            <button
                              disabled={verifyingNo === s.no_transaksi}
                              onClick={() => handleVerifikasiSimpanan(s.no_transaksi, 'Tolak')}
                              className="rounded-md bg-[#991B1B] px-2.5 py-1.5 min-h-[36px] font-semibold text-white hover:bg-red-900 disabled:opacity-60"
                            >
                              Tolak
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {history.length > 30 && (
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={() => setShowAllHistory((v) => !v)}
              className="text-xs font-semibold text-[#1E3A8A] hover:underline py-2"
            >
              {showAllHistory ? 'Tampilkan 30 Terbaru' : `Tampilkan Semua (${history.length} transaksi)`}
            </button>
          </div>
        )}
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O2'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
