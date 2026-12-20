import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment, terbilangID, todayLocalIso } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface CicilanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

export const CicilanPage: React.FC<CicilanPageProps> = ({ user, policy, focusTarget }) => {
  const [loans, setLoans] = useState<Array<Record<string, unknown>>>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<number>(0);
  const [schedule, setSchedule] = useState<Array<Record<string, unknown>>>([]);
  const [pendingPayroll, setPendingPayroll] = useState<{ no_daftar: string; periode: string; ang_pending: number } | null>(null);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  // [I-5] Payment Form
  const [jenisBayar, setJenisBayar] = useState<'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat'>('Angsuran Berjalan');
  const [targetJadwal, setTargetJadwal] = useState<string>('');
  const [caraBayar, setCaraBayar] = useState<'Tunai' | 'Transfer' | 'Pelunasan'>('Transfer');
  const [tglBayar, setTglBayar] = useState(todayLocalIso());
  const [nominal, setNominal] = useState('');
  const [noRef, setNoRef] = useState('');
  const [buktiFile, setBuktiFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const idemRef = useRef<string>(`ANG-${user.id_user}-${Date.now()}`);

  const isPengurus = user.role === 'Pengurus';

  const loadLoans = useCallback(() => {
    apiFetch<{ pinjaman: Array<Record<string, unknown>> }>('/api/pinjaman')
      .then((res) => {
        const disbursed = res.pinjaman.filter((p) => p.status_pencairan === 'Dicairkan');
        setLoans(disbursed);
        setSelectedLoanId((prev) => {
          if (prev && disbursed.some((d) => Number(d.id_pinjaman) === prev)) return prev;
          const activeFirst = disbursed.find((d) => d.status_pinjaman !== 'Lunas');
          return Number((activeFirst || disbursed[0])?.id_pinjaman || 0);
        });
      })
      .catch(() => {});
    apiFetch<{ pembayaran: Array<Record<string, unknown>> }>('/api/cicilan')
      .then((res) => setPayments(res.pembayaran))
      .catch(() => {});
  }, []);

  const loadSchedule = useCallback((idPinjaman: number) => {
    setSchedule([]);
    setPendingPayroll(null);
    if (!idPinjaman) {
      return () => {};
    }
    let cancelled = false;
    apiFetch<{
      schedule: Array<Record<string, unknown>>;
      pending_payroll?: { no_daftar: string; periode: string; ang_pending: number } | null;
    }>(`/api/cicilan/pinjaman/${idPinjaman}`)
      .then((res) => {
        if (!cancelled) {
          setSchedule(res.schedule);
          setPendingPayroll(res.pending_payroll || null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSchedule([]);
          setPendingPayroll(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    loadLoans();
    const onRt = () => loadLoans();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [loadLoans]);

  useEffect(() => {
    // [F-H4] Selalu reset targetJadwal & nominal saat pindah pinjaman!
    setTargetJadwal('');
    setNominal('');
    return loadSchedule(selectedLoanId);
  }, [selectedLoanId, loadSchedule]);

  useEffect(() => {
    if (!focusTarget?.referensiId) return;
    setHighlightedRef(focusTarget.referensiId);
    const t = window.setTimeout(() => {
      document.querySelector(`[data-ref="${CSS.escape(focusTarget.referensiId!)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 250);
    return () => window.clearTimeout(t);
  }, [focusTarget?.nonce]);

  const unpaidSchedules = schedule.filter((s) => Number(s.sisa_tagihan) > 0.005);
  const totalRemaining = unpaidSchedules.reduce((acc, s) => acc + Number(s.sisa_tagihan || 0), 0);
  const selectedLoan = loans.find((l) => Number(l.id_pinjaman) === selectedLoanId);
  const isSelectedLunas = selectedLoan?.status_pinjaman === 'Lunas';

  useEffect(() => {
    if (jenisBayar === 'Pelunasan Dipercepat' && totalRemaining > 0) {
      setNominal(String(Math.round(totalRemaining * 100) / 100));
    }
  }, [jenisBayar, totalRemaining]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoanId || isSelectedLunas) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('id_pinjaman', String(selectedLoanId));
      if (targetJadwal && jenisBayar !== 'Pelunasan Dipercepat') fd.append('id_jadwal', targetJadwal);
      fd.append('tgl_bayar', tglBayar);
      fd.append('total_dibayar', nominal);
      fd.append('cara_bayar', caraBayar);
      fd.append('jenis_pembayaran', jenisBayar);
      fd.append('no_referensi', noRef.trim());
      fd.append('idempotency_key', idemRef.current);
      if (buktiFile) fd.append('bukti_transfer', buktiFile);

      const res = await apiFetch<{ message: string }>('/api/cicilan/bayar', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setNominal(''); setNoRef(''); setBuktiFile(null);
      idemRef.current = `ANG-${user.id_user}-${Date.now()}`;
      if (fileRef.current) fileRef.current.value = '';
      loadLoans();
      loadSchedule(selectedLoanId);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPay = async (idPembayaran: number, aksi: 'Terverifikasi' | 'Ditolak') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/cicilan/${idPembayaran}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi }),
      });
      showFeedbackPopup('ok', res.message);
      loadLoans();
      loadSchedule(selectedLoanId);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const openO5 = async (noBukti?: string) => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(
        `/api/reports/data/O-5${noBukti ? `?no_transaksi=${encodeURIComponent(noBukti)}` : ''}`
      );
      setDocModal({ code: 'O-5', payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const pendingPayments = payments.filter((p) => p.status_verifikasi === 'Menunggu');

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">Pembayaran Angsuran [I-5 → O-5]</h1>
        <button onClick={() => openO5()} className="inline-flex items-center gap-1 rounded bg-[#172554] px-3 py-1 text-xs border border-white/25 hover:bg-[#1E40AF]">
          <FileText className="h-3.5 w-3.5" /> Kuitansi [O-5]
        </button>
      </div>

      {isPengurus && pendingPayments.length > 0 && (
        <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white overflow-hidden">
          <div className="px-6 py-3 bg-[#EFF4FA] border-b border-[#CBD5E1] flex justify-between items-center">
            <h2 className="text-sm font-bold text-[#1E3A8A]">Antrean Verifikasi Pembayaran Angsuran [I-5]</h2>
            <span className="font-ledger text-xs font-semibold text-[#0369A1]">{pendingPayments.length} Menunggu</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#CBD5E1] text-left">
                  <th className="px-3 py-2.5">No. Bukti</th>
                  <th className="px-3 py-2.5">Pinjaman / Anggota</th>
                  <th className="px-3 py-2.5">Jenis</th>
                  <th className="px-3 py-2.5 text-right">Nominal</th>
                  <th className="px-3 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {pendingPayments.map((p) => (
                  <tr key={String(p.id_pembayaran)} data-ref={String(p.no_bukti)} className={highlightedRef === String(p.no_bukti) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(p.no_bukti)}</td>
                    <td className="px-3 py-2">{String(p.no_pinjaman)} • {String(p.nama_lengkap)}</td>
                    <td className="px-3 py-2">{String(p.jenis_pembayaran)} ({String(p.cara_bayar)})</td>
                    <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(p.total_dibayar))}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                      {Boolean(p.bukti_transfer) && (
                        <button onClick={() => openAuthenticatedAttachment(String(p.bukti_transfer)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                          <Paperclip className="h-3 w-3" /> Bukti
                        </button>
                      )}
                      <button onClick={() => handleVerifyPay(Number(p.id_pembayaran), 'Terverifikasi')} className="rounded bg-[#1E3A8A] px-3 py-1 font-semibold text-white hover:bg-[#1E40AF]">Verifikasi</button>
                      <button onClick={() => handleVerifyPay(Number(p.id_pembayaran), 'Ditolak')} className="rounded bg-[#991B1B] px-3 py-1 font-semibold text-white">Tolak</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pilih Pinjaman + Form [I-5] */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#1E3A8A]">Input Bukti Pembayaran Angsuran [I-5]</h2>
          <select className="input-editable" value={selectedLoanId} onChange={(e) => setSelectedLoanId(Number(e.target.value))}>
            {loans.length === 0 && <option value={0}>Belum ada pinjaman dicairkan</option>}
            {loans.map((l) => (
              <option key={String(l.id_pinjaman)} value={Number(l.id_pinjaman)}>
                {String(l.no_pinjaman)} - {String(l.nama_lengkap)} ({String(l.status_pinjaman)})
              </option>
            ))}
          </select>
          <form onSubmit={handlePay} className="space-y-3">
            <select className="input-editable" value={jenisBayar} onChange={(e) => setJenisBayar(e.target.value as 'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat')}>
              <option value="Angsuran Berjalan">Angsuran Berjalan</option>
              <option value="Kekurangan Parsial">Kekurangan Parsial (Top-up)</option>
              <option value="Pelunasan Dipercepat">Pelunasan Dipercepat</option>
            </select>
            {jenisBayar !== 'Pelunasan Dipercepat' && (
              <select className="input-editable" value={targetJadwal} onChange={(e) => setTargetJadwal(e.target.value)}>
                <option value="">Otomatis (Angsuran terlama belum lunas)</option>
                {unpaidSchedules.map((s) => (
                  <option key={String(s.id_jadwal)} value={String(s.id_jadwal)}>
                    Angsuran Ke-{String(s.angsuran_ke)} (Sisa: {formatRp(Number(s.sisa_tagihan))} — {String(s.status_realisasi)})
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-[#475569] block mb-0.5">Tgl Bayar</label>
                <input type="date" className="input-editable font-ledger" value={tglBayar} onChange={(e) => setTglBayar(e.target.value)} required />
              </div>
              <div>
                <label className="text-[11px] text-[#475569] block mb-0.5">Cara Bayar</label>
                <select className="input-editable" value={caraBayar} onChange={(e) => setCaraBayar(e.target.value as 'Tunai' | 'Transfer' | 'Pelunasan')}>
                  <option value="Transfer">Transfer Bank</option>
                  <option value="Tunai">Tunai</option>
                  <option value="Pelunasan">Pelunasan</option>
                </select>
              </div>
            </div>
            <input type="number" min={1} className="input-editable font-ledger" placeholder="Total Dibayar (Rp) *" value={nominal} onChange={(e) => setNominal(e.target.value)} readOnly={jenisBayar === 'Pelunasan Dipercepat' && totalRemaining > 0} required />
            {pendingPayroll && (
              <div className="rounded bg-amber-50 border border-amber-300 px-3 py-2 text-amber-900">
                Ada potongan gaji angsuran menunggu verifikasi pada <strong>{pendingPayroll.no_daftar}</strong> (periode {pendingPayroll.periode}, {formatRp(Number(pendingPayroll.ang_pending))}). Verifikasi atau tolak batch tersebut sebelum membayar manual.
              </div>
            )}
            {jenisBayar === 'Pelunasan Dipercepat' && totalRemaining > 0 && (
              <div className="text-[11px] text-[#1E3A8A] font-medium">Total sisa kewajiban pelunasan: {formatRp(totalRemaining)}</div>
            )}
            {Number(nominal) > 0 && <div className="text-[11px] italic text-[#64748B]">{terbilangID(Number(nominal))}</div>}
            {caraBayar === 'Transfer' && (
              <input className="input-editable" placeholder="No. Referensi Transfer *" value={noRef} onChange={(e) => setNoRef(e.target.value)} required />
            )}
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] px-3 py-2 text-[#475569]">
              <span className="truncate">{buktiFile ? buktiFile.name : `Bukti Transfer ${caraBayar === 'Transfer' ? '*' : '(opsional)'}`}</span>
              <Upload className="h-3.5 w-3.5" />
              <input ref={fileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setBuktiFile(e.target.files?.[0] || null)} />
            </label>
            {isSelectedLunas && (
              <div className="rounded bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 font-semibold">
                Pinjaman ini sudah Lunas.
              </div>
            )}
            <button type="submit" disabled={busy || !selectedLoanId || isSelectedLunas || Boolean(pendingPayroll)} className="w-full rounded-md bg-[#1E3A8A] py-2.5 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
              {busy ? 'Menyimpan...' : 'Kirim Pembayaran [I-5]'}
            </button>
          </form>
        </div>

        {/* Jadwal Angsuran */}
        <div className="xl:col-span-7 rounded-lg border border-[#CBD5E1] bg-white p-6">
          <h2 className="text-sm font-bold text-[#0F172A] mb-3">Jadwal Angsuran</h2>
          <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                  <th className="px-2.5 py-2 text-center">Ke</th>
                  <th className="px-2.5 py-2">Jatuh Tempo</th>
                  <th className="px-2.5 py-2 text-right">Pokok</th>
                  <th className="px-2.5 py-2 text-right">Jasa</th>
                  <th className="px-2.5 py-2 text-right">Terbayar</th>
                  <th className="px-2.5 py-2 text-right">Sisa Tagihan</th>
                  <th className="px-2.5 py-2 text-center">Realisasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {schedule.length === 0 ? (
                  <tr><td colSpan={7} className="py-5 text-center text-[#64748B]">Pilih pinjaman yang sudah dicairkan untuk melihat jadwal.</td></tr>
                ) : (
                  schedule.map((s) => (
                    <tr key={String(s.id_jadwal)}>
                      <td className="px-2.5 py-2 text-center font-ledger font-bold">{String(s.angsuran_ke)}</td>
                      <td className="px-2.5 py-2 font-ledger">{formatDateID(String(s.tgl_jatuh_tempo))}</td>
                      <td className="px-2.5 py-2 text-right font-ledger">{formatRp(Number(s.pokok_tagihan))}</td>
                      <td className="px-2.5 py-2 text-right font-ledger">{formatRp(Number(s.jasa_tagihan))}</td>
                      <td className="px-2.5 py-2 text-right font-ledger text-emerald-700">
                        {formatRp(Number(s.pokok_dibayar) + Number(s.jasa_dibayar))}
                      </td>
                      <td className="px-2.5 py-2 text-right font-ledger font-semibold">{formatRp(Number(s.sisa_tagihan))}</td>
                      <td className="px-2.5 py-2 text-center font-semibold">{String(s.status_realisasi)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Riwayat Pembayaran Angsuran */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Riwayat Pembayaran &amp; Alokasi Angsuran</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Bukti</th>
                <th className="px-3 py-2.5">Tanggal</th>
                <th className="px-3 py-2.5">Pinjaman / Anggota</th>
                <th className="px-3 py-2.5">Jenis &amp; Alokasi</th>
                <th className="px-3 py-2.5 text-right">Dibayar</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Kuitansi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {payments.map((p) => {
                const alokasi = (p.alokasi as Array<Record<string, unknown>>) || [];
                return (
                  <tr key={String(p.id_pembayaran)} data-ref={String(p.no_bukti)} className={highlightedRef === String(p.no_bukti) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(p.no_bukti)}</td>
                    <td className="px-3 py-2 font-ledger">{formatDateID(String(p.tgl_bayar))}</td>
                    <td className="px-3 py-2">{String(p.no_pinjaman)} • {String(p.nama_lengkap)}</td>
                    <td className="px-3 py-2">
                      <div>{String(p.jenis_pembayaran)}</div>
                      {alokasi.length > 0 && (
                        <div className="text-[10px] text-[#475569] mt-0.5 space-y-0.5">
                          {alokasi.map((al, i) => (
                            <div key={i}>
                              Ke-{String(al.angsuran_ke)}: Pokok {formatRp(Number(al.pokok_dibayar))} + Jasa {formatRp(Number(al.jasa_dibayar))}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(p.total_dibayar))}</td>
                    <td className="px-3 py-2 text-center font-semibold">{String(p.status_verifikasi)}</td>
                    <td className="px-3 py-2 text-center">
                      {p.status_verifikasi === 'Terverifikasi' && (
                        <button onClick={() => openO5(String(p.no_bukti))} className="rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]">[O-5]</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code="O-5"
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
