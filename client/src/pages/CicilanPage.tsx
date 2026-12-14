import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, getCurrentPeriode, openAuthenticatedAttachment } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface ActiveLoanOption {
  no_pinjaman: string;
  no_anggota: string;
  nama_anggota: string;
  jumlah_pinjaman: number;
  jumlah_cicilan_kali: number;
  nilai_cicilan: number;
  bunga_persen: number;
  status_pinjaman: string;
  sisa_jumlah_cicilan: number;
  sisa_pokok_pinjaman: number;
}

interface CicilanRow {
  no_pinjaman: string;
  cicilan_ke: number;
  no_anggota: string;
  nama_anggota: string;
  tgl_jatuh_tempo: string;
  tgl_bayar: string | null;
  jumlah_dibayar: number;
  pokok_dibayar: number;
  jasa_dibayar: number;
  status_cicilan: 'Belum Bayar' | 'Lunas';
  cara_bayar: string | null;
  no_kuitansi: string | null;
  status_potong_gaji: 'Menunggu' | 'Terkonfirmasi' | 'Belum Terlaksana' | 'Manual';
  status_verifikasi?: 'Menunggu Verifikasi' | 'Terverifikasi' | 'Ditolak';
  bukti_bayar?: string | null;
  nilai_cicilan: number;
  jumlah_cicilan_kali: number;
}

interface CicilanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

function getTodayLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function getCurrentMonthLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const CicilanPage: React.FC<CicilanPageProps> = ({ user, policy, focusTarget }) => {
  const [loans, setLoans] = useState<ActiveLoanOption[]>([]);
  const [installments, setInstallments] = useState<CicilanRow[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [selectedLoanNo, setSelectedLoanNo] = useState('');
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);
  const [jalur, setJalur] = useState<'Potong Gaji Langsung [I5]' | 'Manual Susulan / Pelunasan [I6]'>(
    user.role === 'Petugas' ? 'Potong Gaji Langsung [I5]' : 'Manual Susulan / Pelunasan [I6]'
  );
  const [selectedKe, setSelectedKe] = useState('');
  const [tglBayar, setTglBayar] = useState(getTodayLocalIso);
  const [pokokBayar, setPokokBayar] = useState('');
  const [jasaBayar, setJasaBayar] = useState('');
  const [caraManual, setCaraManual] = useState<'Tunai' | 'Transfer' | 'Pelunasan Dipercepat'>('Transfer');
  const [buktiFile, setBuktiFile] = useState<File | null>(null);
  const [processing, setProcessing] = useState(false);
  const [verifyingKey, setVerifyingKey] = useState<string | null>(null);
  const [allowEarlyPg, setAllowEarlyPg] = useState(false);
  const buktiInputRef = useRef<HTMLInputElement | null>(null);
  const handledFocusNonceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const [batchPeriode, setBatchPeriode] = useState(getCurrentPeriode());
  const [batchData, setBatchData] = useState<{
    periode: string;
    no_daftar_cicilan: string;
    items: Array<{
      no_pinjaman: string;
      no_anggota: string;
      nama_anggota: string;
      cicilan_ke: number;
      tgl_jatuh_tempo: string;
      tagihan: number;
      gaji_tersedia: number;
      cukup: boolean;
    }>;
  } | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);

  const loadData = async (keepLoan?: string) => {
    try {
      const [lRes, cRes] = await Promise.all([
        apiFetch<{ pinjaman: ActiveLoanOption[] }>('/api/pinjaman'),
        apiFetch<{ cicilan: CicilanRow[] }>('/api/cicilan'),
      ]);
      const eligibleLoans = lRes.pinjaman.filter(
        (l) => l.status_pinjaman === 'Aktif/Dicairkan' || l.status_pinjaman === 'Lunas'
      );
      if (!mountedRef.current) return;
      setLoans(eligibleLoans);
      setInstallments(cRes.cicilan);
      setDataLoaded(true);

      const firstActive = eligibleLoans.find((l) => l.status_pinjaman === 'Aktif/Dicairkan');
      const chosen = keepLoan || selectedLoanNo || firstActive?.no_pinjaman || eligibleLoans[0]?.no_pinjaman || '';
      if (chosen) {
        setSelectedLoanNo(chosen);
      }
    } catch (err) {
      if (mountedRef.current) {
        setFeedback({ type: 'err', text: (err as Error).message });
      }
    }
  };

  useEffect(() => {
    if (feedback) showFeedbackPopup(feedback.type, feedback.text);
  }, [feedback]);

  useEffect(() => {
    mountedRef.current = true;
    loadData();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onRealtime = () => loadData(selectedLoanNo);
    window.addEventListener('koperasi:realtime-update', onRealtime);
    return () => window.removeEventListener('koperasi:realtime-update', onRealtime);
  }, [selectedLoanNo]);

  useEffect(() => {
    if (!focusTarget || !dataLoaded) return;
    if (handledFocusNonceRef.current === focusTarget.nonce) return;
    handledFocusNonceRef.current = focusTarget.nonce;

    const refId = focusTarget.referensiId;
    setHighlightedRef(refId);
    if (refId && loans.some((l) => l.no_pinjaman === refId)) {
      setSelectedLoanNo(refId);
    }

    const scrollTimer = window.setTimeout(() => {
      const useVerif = user.role === 'Petugas' && focusTarget.kategori === 'VERIFIKASI';
      const containerId = useVerif ? 'cicilan-verifikasi-section' : 'cicilan-jadwal-section';
      const row = refId
        ? Array.from(document.querySelectorAll<HTMLElement>(`#${containerId} [data-ref]`)).find(
            (el) => el.dataset.ref === refId
          )
        : null;
      (row || document.getElementById(containerId))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);

    const clearTimer = window.setTimeout(() => setHighlightedRef(null), 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, dataLoaded, loans, user.role]);

  const pendingCicilan = installments.filter((c) => c.status_verifikasi === 'Menunggu Verifikasi');

  const currentLoan = loans.find((l) => l.no_pinjaman === selectedLoanNo);
  const loanInstallments = installments.filter((c) => c.no_pinjaman === selectedLoanNo);
  const unpaidInstallments = loanInstallments.filter((c) => c.status_cicilan === 'Belum Bayar');
  const unpaidKey = unpaidInstallments
    .map((c) => `${c.cicilan_ke}:${c.status_potong_gaji}:${c.status_verifikasi || ''}`)
    .join(',');

  const calcDefaultPokok = (loan: ActiveLoanOption) => {
    const jasa = Math.round((loan.jumlah_pinjaman * loan.bunga_persen) / 100);
    return loan.sisa_jumlah_cicilan <= 1
      ? loan.sisa_pokok_pinjaman
      : Math.min(loan.sisa_pokok_pinjaman, Math.max(0, loan.nilai_cicilan - jasa));
  };

  useEffect(() => {
    if (!currentLoan) return;
    const firstUnpaid = unpaidInstallments[0];
    if (firstUnpaid) {
      setSelectedKe(String(firstUnpaid.cicilan_ke));
      const jasa = Math.round((currentLoan.jumlah_pinjaman * currentLoan.bunga_persen) / 100);
      const pokok = caraManual === 'Pelunasan Dipercepat' ? currentLoan.sisa_pokok_pinjaman : calcDefaultPokok(currentLoan);
      setPokokBayar(String(pokok));
      setJasaBayar(String(jasa));
      if (firstUnpaid.status_potong_gaji === 'Belum Terlaksana') {
        setJalur('Manual Susulan / Pelunasan [I6]');
      }
    } else {
      setSelectedKe('');
      setPokokBayar('');
      setJasaBayar('');
    }
  }, [selectedLoanNo, unpaidKey]);

  useEffect(() => {
    setAllowEarlyPg(false);
  }, [selectedLoanNo, selectedKe]);

  const currentInstallment = loanInstallments.find((c) => String(c.cicilan_ke) === selectedKe);
  const currentMonthIso = getCurrentMonthLocalIso();
  const isFutureInstallment = Boolean(
    currentInstallment && currentInstallment.tgl_jatuh_tempo.slice(0, 7) > currentMonthIso
  );

  const handleTarikPenggajian = async () => {
    if (!selectedLoanNo) return;
    setFeedback(null);
    setProcessing(true);
    try {
      const res = await apiFetch<{ status_realisasi: string; message: string }>('/api/cicilan/tarik-penggajian', {
        method: 'POST',
        body: JSON.stringify({
          no_pinjaman: selectedLoanNo,
          cicilan_ke: selectedKe ? Number(selectedKe) : undefined,
          tgl_bayar: tglBayar,
          allow_early: allowEarlyPg,
        }),
      });
      setFeedback({
        type: res.status_realisasi === 'Terkonfirmasi' ? 'ok' : 'err',
        text: res.message,
      });
      await loadData(selectedLoanNo);
      const outCode = res.status_realisasi === 'Terkonfirmasi' ? 'O7' : 'O6';
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${outCode}?no_pinjaman=${encodeURIComponent(selectedLoanNo)}`);
      setDocModal({ code: outCode, payload });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setProcessing(false);
    }
  };

  const handlePreviewBatchCicilan = async (periodeOverride?: string, preserveFeedback = false) => {
    if (!preserveFeedback) setFeedback(null);
    setBatchLoading(true);
    const targetPeriode = (periodeOverride ?? batchPeriode).trim();
    try {
      const res = await apiFetch<{
        periode: string;
        no_daftar_cicilan: string;
        items: Array<{
          no_pinjaman: string;
          no_anggota: string;
          nama_anggota: string;
          cicilan_ke: number;
          tgl_jatuh_tempo: string;
          tagihan: number;
          gaji_tersedia: number;
          cukup: boolean;
        }>;
      }>(`/api/cicilan/batch/preview?periode=${encodeURIComponent(targetPeriode)}`);
      setBatchData(res);
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBatchLoading(false);
    }
  };

  const handleConfirmBatchCicilan = async () => {
    if (!batchData) return;
    setFeedback(null);
    setBatchLoading(true);
    try {
      const res = await apiFetch<{ message: string; confirmed_count: number; delayed_count: number }>(
        '/api/cicilan/batch/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ periode: batchData.periode, tgl_bayar: tglBayar }),
        }
      );
      setFeedback({ type: 'ok', text: res.message });
      await handlePreviewBatchCicilan(batchData.periode, true);
      await loadData(selectedLoanNo);
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBatchLoading(false);
    }
  };

  const handleSimpanManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoanNo || !selectedKe) {
      setFeedback({ type: 'err', text: 'Pilih Nomor Pinjaman dan Cicilan Ke- terlebih dahulu.' });
      return;
    }
    if (jalur === 'Potong Gaji Langsung [I5]') {
      await handleTarikPenggajian();
      return;
    }
    if (!buktiFile) {
      setFeedback({ type: 'err', text: 'Unggah bukti pembayaran manual [I6] wajib dilakukan.' });
      return;
    }

    setFeedback(null);
    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append('no_pinjaman', selectedLoanNo);
      fd.append('angsuran_ke', selectedKe);
      fd.append('pokok_dibayar', pokokBayar || '0');
      fd.append('jasa_dibayar', jasaBayar || '0');
      fd.append('cara_bayar', caraManual);
      fd.append('tgl_bayar', tglBayar);
      fd.append('bukti_bayar', buktiFile);

      const res = await apiFetch<{ message: string; o7?: Record<string, unknown> | null }>('/api/cicilan/manual', {
        method: 'POST',
        body: fd,
      });
      setFeedback({ type: 'ok', text: res.message });
      setBuktiFile(null);
      if (buktiInputRef.current) buktiInputRef.current.value = '';
      await loadData(selectedLoanNo);
      if (res.o7) {
        const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/O7?no_pinjaman=${encodeURIComponent(selectedLoanNo)}`);
        setDocModal({ code: 'O7', payload });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setProcessing(false);
    }
  };

  const handleVerifikasiCicilan = async (noPinjaman: string, cicilanKe: number, aksi: 'Setujui' | 'Tolak') => {
    const key = `${noPinjaman}:${cicilanKe}`;
    if (verifyingKey) return;
    setFeedback(null);
    setVerifyingKey(key);
    try {
      const res = await apiFetch<{ message: string; o7?: Record<string, unknown> }>(
        `/api/cicilan/${encodeURIComponent(noPinjaman)}/${cicilanKe}/verifikasi`,
        {
          method: 'POST',
          body: JSON.stringify({ aksi }),
        }
      );
      setFeedback({ type: 'ok', text: res.message });
      await loadData(noPinjaman);
      if (aksi === 'Setujui' && res.o7) {
        const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/O7?no_pinjaman=${encodeURIComponent(noPinjaman)}`);
        setDocModal({ code: 'O7', payload });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setVerifyingKey(null);
    }
  };

  const openDoc = async (code: 'O6' | 'O7', noPinjaman: string) => {
    setFeedback(null);
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}?no_pinjaman=${encodeURIComponent(noPinjaman)}`);
      setDocModal({ code, payload });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    }
  };

  const isManualMode = jalur === 'Manual Susulan / Pelunasan [I6]';
  const totalBayarPreview = Number(pokokBayar || 0) + Number(jasaBayar || 0);
  const previewPokokDipakai = currentLoan
    ? isManualMode
      ? Number(pokokBayar || 0)
      : calcDefaultPokok(currentLoan)
    : 0;
  const previewSisaPokok = currentLoan ? Math.max(0, currentLoan.sisa_pokok_pinjaman - previewPokokDipakai) : 0;
  const previewSisaCicilan = currentLoan
    ? (isManualMode && caraManual === 'Pelunasan Dipercepat') || previewSisaPokok === 0
      ? 0
      : Math.max(0, currentLoan.sisa_jumlah_cicilan - 1)
    : 0;

  return (
    <div className="space-y-6">
      {/* Antrean Verifikasi Pembayaran Cicilan Manual dari Anggota (Petugas Only) */}
      {user.role === 'Petugas' && (
        <div
          id="cicilan-verifikasi-section"
          className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3">
            <h2 className="text-sm sm:text-base font-bold text-[#1E3A8A]">
              Verifikasi Pembayaran Cicilan Manual dari Anggota
            </h2>
            <span className="font-ledger ledger-stamp border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]">
              {pendingCicilan.length} Menunggu Verifikasi
            </span>
          </div>
          {pendingCicilan.length === 0 ? (
            <div className="px-6 py-3.5 text-xs text-[#475569]">
              Belum ada bukti pembayaran cicilan manual [I6] dari anggota yang menunggu verifikasi.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBD5E1] bg-[#F8FAFC] text-left font-bold text-[#0F172A]">
                    <th className="px-3 py-2.5">No. Pinjaman</th>
                    <th className="px-3 py-2.5">Anggota</th>
                    <th className="px-3 py-2.5 text-center">Cicil Ke</th>
                    <th className="px-3 py-2.5">Tgl Bayar</th>
                    <th className="px-3 py-2.5">Jalur</th>
                    <th className="px-3 py-2.5 text-right">Nominal</th>
                    <th className="px-3 py-2.5 text-center">Bukti &amp; Verifikasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF4FA]">
                  {pendingCicilan.map((c) => (
                    <tr
                      key={`pending-c-${c.no_pinjaman}-${c.cicilan_ke}`}
                      data-ref={c.no_pinjaman}
                      className={`transition-colors duration-300 ${
                        highlightedRef === c.no_pinjaman
                          ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                          : 'bg-[#EFF6FF]/40'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{c.no_pinjaman}</td>
                      <td className="px-3 py-2.5 text-[#0F172A]">
                        <span className="font-ledger">{c.no_anggota}</span> - {c.nama_anggota}
                      </td>
                      <td className="px-3 py-2.5 text-center font-ledger">
                        {c.cicilan_ke} / {c.jumlah_cicilan_kali}
                      </td>
                      <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(c.tgl_bayar)}</td>
                      <td className="px-3 py-2.5 text-[#475569]">{c.cara_bayar || '-'}</td>
                      <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0F172A]">
                        {formatRp(c.jumlah_dibayar)}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {c.bukti_bayar && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await openAuthenticatedAttachment(c.bukti_bayar!);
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
                            disabled={verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}`}
                            onClick={() => handleVerifikasiCicilan(c.no_pinjaman, c.cicilan_ke, 'Setujui')}
                            className="rounded-md bg-[#1E3A8A] px-3 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                          >
                            {verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}` ? 'Memproses...' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            disabled={verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}`}
                            onClick={() => handleVerifikasiCicilan(c.no_pinjaman, c.cicilan_ke, 'Tolak')}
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

      {/* FORM PEMBAYARAN CICILAN & POTONG GAJI [I5 / I6] */}
      <div className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
          <h2 className="text-base font-bold tracking-wide text-[#1E3A8A]">FORM PEMBAYARAN CICILAN &amp; POTONG GAJI [I5 / I6]</h2>
          <span className="font-ledger text-xs font-semibold text-[#334155]">KOPERASI KARYAWAN PT ABC</span>
        </div>

        <form onSubmit={handleSimpanManual} className="p-6 space-y-3.5">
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
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">No Pinjaman *</label>
            <div className="md:col-span-8">
              <select
                className="input-editable"
                value={selectedLoanNo}
                onChange={(e) => setSelectedLoanNo(e.target.value)}
              >
                {loans.length === 0 && <option value="">Tidak ada pinjaman aktif</option>}
                {loans.map((l) => (
                  <option key={l.no_pinjaman} value={l.no_pinjaman}>
                    {l.no_pinjaman} - {l.nama_anggota} ({l.status_pinjaman === 'Lunas' ? 'LUNAS' : `Sisa ${l.sisa_jumlah_cicilan}/${l.jumlah_cicilan_kali} bln`})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Nama Anggota</label>
            <div className="md:col-span-8">
              <input
                type="text"
                readOnly
                className="input-readonly"
                value={currentLoan ? `${currentLoan.nama_anggota} (${currentLoan.no_anggota})` : ''}
                placeholder="Terisi otomatis dari Basis Data Pinjaman"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Status Potong Gaji (SI Gaji)</label>
            <div className="md:col-span-8">
              <input
                type="text"
                readOnly
                className="input-readonly font-semibold"
                value={
                  currentInstallment
                    ? currentInstallment.status_potong_gaji === 'Belum Terlaksana'
                      ? 'Belum Terlaksana (Gaji Tidak Cukup - Selesaikan Manual [I6])'
                      : currentInstallment.status_potong_gaji
                    : 'Terkonfirmasi / Belum Terlaksana (Gaji Tidak Cukup)'
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Jalur Pembayaran *</label>
            <div className="md:col-span-8">
              <select
                className="input-editable"
                value={jalur}
                onChange={(e) => setJalur(e.target.value as 'Potong Gaji Langsung [I5]' | 'Manual Susulan / Pelunasan [I6]')}
              >
                {user.role === 'Petugas' && (
                  <option value="Potong Gaji Langsung [I5]">Potong Gaji Langsung [I5]</option>
                )}
                <option value="Manual Susulan / Pelunasan [I6]">Manual Susulan / Pelunasan [I6]</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Cicilan Ke / Total Tenor *</label>
            <div className="md:col-span-8">
              <select className="input-editable" value={selectedKe} onChange={(e) => setSelectedKe(e.target.value)}>
                {unpaidInstallments.map((c) => (
                  <option key={c.cicilan_ke} value={c.cicilan_ke}>
                    Angsuran ke-{c.cicilan_ke} dari {c.jumlah_cicilan_kali} bulan (Jatuh Tempo {formatDateID(c.tgl_jatuh_tempo)}) - {c.status_potong_gaji}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Nilai Cicilan (Rp)</label>
            <div className="md:col-span-8">
              <input
                type="text"
                readOnly
                className="input-readonly font-ledger"
                value={currentLoan ? formatRp(currentLoan.nilai_cicilan) : ''}
                placeholder="Terisi otomatis dari jadwal pinjaman"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Tanggal Bayar *</label>
            <div className="md:col-span-8">
              <input type="date" className="input-editable font-ledger" value={tglBayar} onChange={(e) => setTglBayar(e.target.value)} required />
            </div>
          </div>

          {jalur === 'Manual Susulan / Pelunasan [I6]' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                <label className="md:col-span-4 text-sm font-medium text-[#334155]">Pokok + Jasa/Bunga (Rp) *</label>
                <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="number"
                    className="input-editable font-ledger"
                    placeholder="Pokok"
                    value={pokokBayar}
                    onChange={(e) => setPokokBayar(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="input-editable font-ledger"
                    placeholder="Jasa/Bunga"
                    value={jasaBayar}
                    onChange={(e) => setJasaBayar(e.target.value)}
                    required
                  />
                  <select
                    className="input-editable"
                    value={caraManual}
                    onChange={(e) => {
                      const mode = e.target.value as 'Tunai' | 'Transfer' | 'Pelunasan Dipercepat';
                      setCaraManual(mode);
                      if (mode === 'Pelunasan Dipercepat' && currentLoan) {
                        setPokokBayar(String(currentLoan.sisa_pokok_pinjaman));
                      } else if (currentLoan) {
                        setPokokBayar(String(calcDefaultPokok(currentLoan)));
                      }
                    }}
                  >
                    <option value="Transfer">Transfer Bank</option>
                    <option value="Tunai">Tunai</option>
                    <option value="Pelunasan Dipercepat">Pelunasan Dipercepat</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                <label className="md:col-span-4 text-sm font-medium text-[#334155]">Total Dibayar (Rp)</label>
                <div className="md:col-span-8">
                  <input type="text" readOnly className="input-readonly font-ledger font-semibold" value={formatRp(totalBayarPreview)} />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
                <label className="md:col-span-4 text-sm font-medium text-[#334155]">Unggah Bukti Manual</label>
                <div className="md:col-span-8">
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#475569] hover:border-[#1E3A8A] transition">
                    <span className="truncate">{buktiFile ? buktiFile.name : 'wajib jika jalur Manual Susulan / Pelunasan [I6]'}</span>
                    <span className="inline-flex items-center gap-1 rounded bg-[#EFF4FA] px-2 py-0.5 text-xs font-semibold text-[#0F172A] border border-[#CBD5E1]">
                      <Upload className="h-3.5 w-3.5" /> Unggah
                    </span>
                    <input ref={buktiInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setBuktiFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-medium text-[#334155]">Jumlah Sisa Cicilan</label>
            <div className="md:col-span-8">
              <input
                type="text"
                readOnly
                className="input-readonly"
                value={currentLoan ? `${previewSisaCicilan} kali (rumus: tenor_bulan - angsuran_ke; berkurang 1)` : ''}
                placeholder="otomatis: tenor_bulan - angsuran_ke (berkurang 1)"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-2 md:gap-4">
            <label className="md:col-span-4 text-sm font-semibold text-[#0F172A]">Sisa Pokok Pinjaman (Rp)</label>
            <div className="md:col-span-8">
              <input
                type="text"
                readOnly
                className="input-readonly font-ledger font-semibold"
                value={currentLoan ? `${formatRp(previewSisaPokok)} (${previewSisaCicilan === 0 || previewSisaPokok === 0 ? 'LUNAS' : 'BELUM LUNAS'})` : ''}
                placeholder="otomatis: sisa_lama - cicilan_pokok (LUNAS jika 0)"
              />
            </div>
          </div>

          {user.role === 'Petugas' && jalur === 'Potong Gaji Langsung [I5]' && isFutureInstallment && currentInstallment && (
            <div className="rounded-md border border-[#BAE6FD] bg-[#E0F2FE] p-3 text-xs text-[#075985]">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowEarlyPg}
                  onChange={(e) => setAllowEarlyPg(e.target.checked)}
                  className="mt-0.5 rounded border-[#0284C7] text-[#0369A1]"
                />
                <span>
                  <strong>Konfirmasi Potong Gaji Lebih Awal:</strong> Cicilan ke-{currentInstallment.cicilan_ke} jatuh tempo pada{' '}
                  <strong className="font-ledger">{formatDateID(currentInstallment.tgl_jatuh_tempo)}</strong> (bulan mendatang). Centang untuk memproses potong gaji lebih awal.
                </span>
              </label>
            </div>
          )}

          <div className="pt-3 border-t border-[#CBD5E1] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <p className="text-xs italic text-[#475569] max-w-xl">
              Pengajuan potong gaji belum melunasi cicilan sampai ada konfirmasi aktual dari SI Penggajian. Jika gaji tidak cukup, sistem mencatat status tertunda &amp; kirim Pemberitahuan [O6]; jika lunas, terbit Kuitansi [O7].
            </p>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              {user.role === 'Petugas' && (
                <button
                  type="button"
                  disabled={processing || !selectedLoanNo || !selectedKe || (isFutureInstallment && !allowEarlyPg)}
                  onClick={handleTarikPenggajian}
                  className="rounded-md bg-[#0369A1] px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#075985] transition-colors duration-150 disabled:opacity-50"
                >
                  Tarik SI Penggajian
                </button>
              )}
              <button
                type="submit"
                disabled={
                  processing ||
                  !selectedLoanNo ||
                  !selectedKe ||
                  (!isManualMode && isFutureInstallment && !allowEarlyPg)
                }
                className="rounded-md bg-[#1E3A8A] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-50"
              >
                {processing ? 'Menyimpan...' : 'Simpan'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuktiFile(null);
                  if (buktiInputRef.current) buktiInputRef.current.value = '';
                }}
                className="rounded-md border border-[#CBD5E1] bg-white px-5 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
              >
                Batal
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Batch Potong Gaji Cicilan Bulanan [I5] - Petugas Only */}
      {user.role === 'Petugas' && (
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">Batch Potong Gaji Cicilan Bulanan [I5]</h3>
              <p className="text-xs text-[#475569]">
                Tarik dan proses seluruh cicilan jatuh tempo hingga periode MM/YYYY langsung dari SI Penggajian.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                className="input-editable font-ledger w-28 text-center"
                placeholder="MM/YYYY"
                value={batchPeriode}
                onChange={(e) => {
                  setBatchPeriode(e.target.value);
                  if (batchData) setBatchData(null);
                }}
              />
              <button
                type="button"
                disabled={batchLoading}
                onClick={() => handlePreviewBatchCicilan()}
                className="rounded-md bg-[#1E3A8A] px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50"
              >
                {batchLoading ? 'Memuat...' : 'Preview Batch Cicilan'}
              </button>
              {batchData && batchData.items.length > 0 && (
                <button
                  type="button"
                  disabled={batchLoading}
                  onClick={handleConfirmBatchCicilan}
                  className="rounded-md bg-[#0369A1] px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-[#075985] disabled:opacity-50"
                >
                  Proses Semua ({batchData.items.length})
                </button>
              )}
            </div>
          </div>

          {batchData && (
            <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#EFF4FA] text-left font-bold text-[#0F172A] border-b border-[#CBD5E1]">
                    <th className="px-3 py-2.5">No. Pinjaman / Anggota</th>
                    <th className="px-3 py-2.5 text-center">Cicilan Ke</th>
                    <th className="px-3 py-2.5">Jatuh Tempo</th>
                    <th className="px-3 py-2.5 text-right">Tagihan</th>
                    <th className="px-3 py-2.5 text-right">Gaji Tersedia</th>
                    <th className="px-3 py-2.5 text-center">Kelayakan Potong</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF4FA]">
                  {batchData.items.map((item) => (
                    <tr key={`${item.no_pinjaman}-${item.cicilan_ke}`} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2.5">
                        <span className="font-ledger font-semibold text-[#1E3A8A]">{item.no_pinjaman}</span> - {item.nama_anggota}
                      </td>
                      <td className="px-3 py-2.5 text-center font-ledger">{item.cicilan_ke}</td>
                      <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(item.tgl_jatuh_tempo)}</td>
                      <td className="px-3 py-2.5 text-right font-ledger font-semibold">{formatRp(item.tagihan)}</td>
                      <td className="px-3 py-2.5 text-right font-ledger">{formatRp(item.gaji_tersedia)}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`ledger-stamp ${
                            item.cukup
                              ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                          }`}
                        >
                          {item.cukup ? 'Cukup (Terkonfirmasi)' : 'Gaji Kurang -> O6'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {batchData.items.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-[#475569]">
                        Tidak ada cicilan jatuh tempo yang menunggu potong gaji untuk periode <span className="font-ledger">{batchData.periode}</span>.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Jadwal & Realisasi Cicilan Table */}
      <div id="cicilan-jadwal-section" className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-base font-bold text-[#0F172A]">
            Jadwal &amp; Realisasi Cicilan {selectedLoanNo ? `(${selectedLoanNo})` : ''}
          </h3>
          {selectedLoanNo && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => openDoc('O6', selectedLoanNo)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[38px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
              >
                <FileText className="h-3.5 w-3.5" /> Lihat [O6]
              </button>
              <button
                onClick={() => openDoc('O7', selectedLoanNo)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[38px] text-xs font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
              >
                <FileText className="h-3.5 w-3.5" /> Kuitansi [O7]
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-bold text-[#0F172A]">
                <th className="px-3 py-2.5 text-center">Cicil Ke</th>
                <th className="px-3 py-2.5">Jatuh Tempo</th>
                <th className="px-3 py-2.5">Tgl Bayar</th>
                <th className="px-3 py-2.5">Status Potong Gaji</th>
                <th className="px-3 py-2.5">Jalur</th>
                <th className="px-3 py-2.5 text-right">Pokok</th>
                <th className="px-3 py-2.5 text-right">Jasa</th>
                <th className="px-3 py-2.5 text-right">Total Dibayar</th>
                <th className="px-3 py-2.5 text-center">Status &amp; Verifikasi</th>
                <th className="px-3 py-2.5 text-center">Bukti / Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {loanInstallments.map((c) => (
                <tr key={`${c.no_pinjaman}-${c.cicilan_ke}`} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2.5 text-center font-ledger font-semibold">{c.cicilan_ke} / {c.jumlah_cicilan_kali}</td>
                  <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(c.tgl_jatuh_tempo)}</td>
                  <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(c.tgl_bayar)}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`ledger-stamp ${
                        c.status_potong_gaji === 'Terkonfirmasi'
                          ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                          : c.status_potong_gaji === 'Belum Terlaksana'
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                          : c.status_potong_gaji === 'Manual'
                          ? 'border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]'
                          : 'border-[#CBD5E1] bg-[#EFF4FA] text-[#334155]'
                      }`}
                    >
                      {c.status_potong_gaji}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-[#475569]">{c.cara_bayar || '-'}</td>
                  <td className="px-3 py-2.5 text-right font-ledger">{formatRp(c.pokok_dibayar)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger">{formatRp(c.jasa_dibayar)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0F172A]">{formatRp(c.jumlah_dibayar)}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={`ledger-stamp ${
                        c.status_cicilan === 'Lunas'
                          ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                          : c.status_verifikasi === 'Menunggu Verifikasi'
                          ? 'border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]'
                          : c.status_verifikasi === 'Ditolak'
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                          : 'border-[#CBD5E1] bg-[#EFF4FA] text-[#334155]'
                      }`}
                    >
                      {c.status_verifikasi === 'Menunggu Verifikasi'
                        ? 'Menunggu Verifikasi'
                        : c.status_verifikasi === 'Ditolak'
                        ? 'Ditolak'
                        : c.status_cicilan}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {c.bukti_bayar && (
                        <button
                          onClick={async () => {
                            try {
                              await openAuthenticatedAttachment(c.bukti_bayar!);
                            } catch (err) {
                              setFeedback({ type: 'err', text: (err as Error).message });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                        >
                          <Paperclip className="h-3.5 w-3.5" /> Bukti
                        </button>
                      )}
                      {user.role === 'Petugas' && c.status_verifikasi === 'Menunggu Verifikasi' && (
                        <>
                          <button
                            disabled={verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}`}
                            onClick={() => handleVerifikasiCicilan(c.no_pinjaman, c.cicilan_ke, 'Setujui')}
                            className="rounded-md bg-[#1E3A8A] px-2.5 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
                          >
                            {verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}` ? 'Memproses...' : 'Setujui'}
                          </button>
                          <button
                            disabled={verifyingKey === `${c.no_pinjaman}:${c.cicilan_ke}`}
                            onClick={() => handleVerifikasiCicilan(c.no_pinjaman, c.cicilan_ke, 'Tolak')}
                            className="rounded-md bg-[#991B1B] px-2.5 py-1.5 min-h-[36px] font-semibold text-white hover:bg-red-900 disabled:opacity-60"
                          >
                            Tolak
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {loanInstallments.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-[#475569]">
                    <p className="font-semibold text-[#0F172A]">Belum ada jadwal cicilan ditampilkan.</p>
                    <p className="mt-1">Pilih Nomor Pinjaman di formulir atas untuk menampilkan rincian angsuran.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O7'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
