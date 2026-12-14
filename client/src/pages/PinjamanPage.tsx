import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatPlafonLabel, formatRp, openAuthenticatedAttachment } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface PinjamanPrefill {
  no_anggota: string;
  nip: string;
  nama_anggota: string;
  nama_dept: string;
  jabatan: string;
  status_anggota?: string;
  status_pegawai?: string;
  saldo_simpanan: number;
  plafon_maksimal: number;
  sisa_pinjaman_aktif: number;
  total_diajukan_pending?: number;
  sisa_plafon_tersedia?: number;
  saldo_kas_koperasi: number | null;
  gaji_bersih: number;
  potongan_berjalan: number;
  kapasitas_angsuran_maks: number;
  angsuran_aktif_berjalan?: number;
  kapasitas_angsuran_tersisa?: number;
  sisa_gaji_tersedia: number;
  policy: PolicyConfig;
}

interface PinjamanRow {
  no_pinjaman: string;
  no_anggota: string;
  nama_anggota: string;
  nip: string;
  nama_dept: string;
  tgl_pengajuan: string;
  tgl_pencairan: string | null;
  jumlah_diajukan: number;
  jumlah_pinjaman: number;
  jumlah_cicilan_kali: number;
  bunga_persen: number;
  nilai_cicilan: number;
  status_pinjaman: 'Diajukan' | 'Aktif/Dicairkan' | 'Lunas' | 'Ditolak';
  alasan_penolakan: string | null;
  dokumen_pendukung?: string | null;
  gaji_bersih: number;
  potongan_berjalan: number;
  sisa_jumlah_cicilan: number;
  sisa_pokok_pinjaman: number;
  saldo_simpanan_terkini: number;
  plafon_maksimal_terkini: number;
  sisa_plafon_tersedia?: number;
}

interface PinjamanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  mode: 'pengajuan' | 'keputusan';
  focusTarget?: NotificationFocus | null;
}

function getTodayLocalIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const PinjamanPage: React.FC<PinjamanPageProps> = ({ user, policy, mode, focusTarget }) => {
  const [members, setMembers] = useState<Array<{ no_anggota: string; nama: string; nip: string }>>([]);
  const [loans, setLoans] = useState<PinjamanRow[]>([]);
  const [loansLoaded, setLoansLoaded] = useState(false);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  // [I4] Form Pengajuan state
  const [selectedAnggota, setSelectedAnggota] = useState(user.no_anggota || '');
  const [prefill, setPrefill] = useState<PinjamanPrefill | null>(null);
  const [nominalDiajukan, setNominalDiajukan] = useState('');
  const [tenorBulan, setTenorBulan] = useState('12');
  const [tglPengajuan, setTglPengajuan] = useState(getTodayLocalIso);
  const [tujuan, setTujuan] = useState('');
  const [dokFile, setDokFile] = useState<File | null>(null);
  const [submittingLoan, setSubmittingLoan] = useState(false);

  // [O5] Form Keputusan state
  const [selectedLoanNo, setSelectedLoanNo] = useState('');
  const [jumlahDisetujui, setJumlahDisetujui] = useState('');
  const [tenorKeputusan, setTenorKeputusan] = useState('');
  const [bungaKeputusan, setBungaKeputusan] = useState(String(policy.bunga_default_persen));
  const [nilaiCicilan, setNilaiCicilan] = useState('');
  const [tglCair, setTglCair] = useState(getTodayLocalIso);
  const [dueDay, setDueDay] = useState('25');
  const [alasanTolak, setAlasanTolak] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [pendingDecisionConfirm, setPendingDecisionConfirm] = useState<'Disetujui' | 'Ditolak' | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [realtimeKas, setRealtimeKas] = useState<number | null>(null);

  const selectedAnggotaRef = useRef(selectedAnggota);
  selectedAnggotaRef.current = selectedAnggota;
  const selectedLoanNoRef = useRef(selectedLoanNo);
  selectedLoanNoRef.current = selectedLoanNo;
  const dokInputRef = useRef<HTMLInputElement | null>(null);
  const prefillReqIdRef = useRef(0);
  const handledFocusNonceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const canDecide = user.role === 'Pimpinan';
  const canApply = user.role === 'Petugas' || user.role === 'Anggota';

  const resetDecisionForm = useCallback(() => {
    setSelectedLoanNo('');
    setJumlahDisetujui('');
    setTenorKeputusan('');
    setBungaKeputusan(String(policy.bunga_default_persen));
    setNilaiCicilan('');
    setAlasanTolak('');
    setPendingDecisionConfirm(null);
  }, [policy.bunga_default_persen]);

  const selectLoanForDecision = useCallback(
    (loan: PinjamanRow) => {
      setSelectedLoanNo(loan.no_pinjaman);
      setJumlahDisetujui(String(loan.jumlah_diajukan));
      setTenorKeputusan(String(loan.jumlah_cicilan_kali));
      const bunga = loan.bunga_persen ?? policy.bunga_default_persen;
      setBungaKeputusan(String(bunga));
      const est =
        Math.ceil(loan.jumlah_diajukan / loan.jumlah_cicilan_kali) +
        Math.round((loan.jumlah_diajukan * bunga) / 100);
      setNilaiCicilan(String(est));
      setAlasanTolak('');
      setPendingDecisionConfirm(null);
    },
    [policy.bunga_default_persen]
  );

  const loadPrefill = useCallback(async (noAnggota: string) => {
    if (!noAnggota) {
      setPrefill(null);
      return;
    }
    const reqId = ++prefillReqIdRef.current;
    try {
      const pf = await apiFetch<PinjamanPrefill>(`/api/pinjaman/prefill/${encodeURIComponent(noAnggota)}`);
      if (!mountedRef.current || reqId !== prefillReqIdRef.current) return;
      setPrefill(pf);
    } catch {
      // Ignore transient prefill error
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [mRes, lRes, sRes] = await Promise.all([
        apiFetch<{ anggota: Array<{ no_anggota: string; nama: string; nip: string }> }>('/api/anggota'),
        apiFetch<{ pinjaman: PinjamanRow[] }>('/api/pinjaman'),
        apiFetch<{ koperasi_summary: { saldo_kas_koperasi: number } | null }>('/api/saldo'),
      ]);
      if (!mountedRef.current) return;
      setMembers(mRes.anggota);
      setLoans(lRes.pinjaman);
      setLoansLoaded(true);
      if (sRes.koperasi_summary) {
        setRealtimeKas(sRes.koperasi_summary.saldo_kas_koperasi);
      }

      const initialAnggota = user.no_anggota || mRes.anggota[0]?.no_anggota || '';
      if (!selectedAnggotaRef.current && initialAnggota) {
        setSelectedAnggota(initialAnggota);
      } else if (canApply && selectedAnggotaRef.current) {
        loadPrefill(selectedAnggotaRef.current);
      }

      if (canDecide) {
        const pendingList = lRes.pinjaman.filter((l) => l.status_pinjaman === 'Diajukan');
        const currentSel = selectedLoanNoRef.current;
        if (!currentSel) {
          if (pendingList.length > 0) {
            selectLoanForDecision(pendingList[0]);
          }
        } else if (!pendingList.some((l) => l.no_pinjaman === currentSel)) {
          resetDecisionForm();
          if (pendingList.length > 0) {
            selectLoanForDecision(pendingList[0]);
          }
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        setFeedback({ type: 'err', text: (err as Error).message });
      }
    }
  }, [canApply, canDecide, loadPrefill, resetDecisionForm, selectLoanForDecision, user.no_anggota]);

  useEffect(() => {
    if (feedback) showFeedbackPopup(feedback.type, feedback.text);
  }, [feedback]);

  useEffect(() => {
    mountedRef.current = true;
    loadAll();
    const onRealtime = () => loadAll();
    window.addEventListener('koperasi:realtime-update', onRealtime);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('koperasi:realtime-update', onRealtime);
    };
  }, [loadAll]);

  useEffect(() => {
    if (!focusTarget || !loansLoaded) return;
    if (handledFocusNonceRef.current === focusTarget.nonce) return;
    handledFocusNonceRef.current = focusTarget.nonce;

    const refId = focusTarget.referensiId;
    setHighlightedRef(refId);

    const found = refId ? loans.find((l) => l.no_pinjaman === refId) : undefined;
    if (found && mode === 'keputusan' && found.status_pinjaman === 'Diajukan') {
      selectLoanForDecision(found);
    }

    const scrollTimer = window.setTimeout(() => {
      if (mode === 'keputusan' && found?.status_pinjaman === 'Diajukan') {
        document.getElementById('pinjaman-keputusan-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const row = refId
        ? Array.from(document.querySelectorAll<HTMLElement>('#pinjaman-riwayat-section [data-ref]')).find(
            (el) => el.dataset.ref === refId
          )
        : null;
      (row || document.getElementById('pinjaman-riwayat-section'))?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 100);

    const clearTimer = window.setTimeout(() => setHighlightedRef(null), 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, loansLoaded, loans, mode, selectLoanForDecision]);

  useEffect(() => {
    if (!selectedAnggota) {
      setPrefill(null);
      return;
    }
    setPrefill(null);
    loadPrefill(selectedAnggota);
  }, [selectedAnggota, loadPrefill]);

  // Auto recalculate installment preview when amount/tenor/interest changes on Decision Form
  const recalcDecisionInstallment = (amtStr: string, tenorStr: string, bungaStr: string) => {
    const amt = Number(amtStr);
    const t = Number(tenorStr);
    const b = Number(bungaStr);
    if (
      amtStr.trim() !== '' &&
      tenorStr.trim() !== '' &&
      bungaStr.trim() !== '' &&
      Number.isFinite(amt) &&
      amt > 0 &&
      Number.isInteger(t) &&
      t > 0 &&
      Number.isFinite(b) &&
      b >= 0
    ) {
      const cic = Math.ceil(amt / t) + Math.round((amt * b) / 100);
      setNilaiCicilan(String(cic));
    } else {
      setNilaiCicilan('');
    }
  };

  const activePolicy = prefill?.policy ?? policy;
  const estNominal = Number(nominalDiajukan || 0);
  const estTenor = Math.max(1, Number(tenorBulan || 12));
  const estCicilan =
    Number.isFinite(estNominal) && estNominal > 0
      ? Math.ceil(estNominal / estTenor) + Math.round((estNominal * activePolicy.bunga_default_persen) / 100)
      : 0;

  const sisaPlafonTersedia = prefill ? (prefill.sisa_plafon_tersedia ?? prefill.plafon_maksimal) : null;
  const saldoKasTersedia =
    prefill && user.role !== 'Anggota' && prefill.saldo_kas_koperasi !== null
      ? prefill.saldo_kas_koperasi
      : null;
  const kapasitasAngsuranTersisa = prefill
    ? (prefill.kapasitas_angsuran_tersisa ?? prefill.kapasitas_angsuran_maks)
    : null;

  const exceedsPlafon = estNominal > 0 && sisaPlafonTersedia !== null && estNominal > sisaPlafonTersedia;
  const exceedsKas = estNominal > 0 && saldoKasTersedia !== null && estNominal > saldoKasTersedia;
  const exceedsKapasitas = estCicilan > 0 && kapasitasAngsuranTersisa !== null && estCicilan > kapasitasAngsuranTersisa;
  const hasNominalViolation = exceedsPlafon || exceedsKas || exceedsKapasitas;

  const handleSubmitPengajuan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!prefill) return;
    if (prefill.status_pegawai === 'Non-Aktif') {
      setFeedback({
        type: 'err',
        text: 'Pengajuan ditolak: status pegawai di SI Personalia adalah Non-Aktif (resign/berhenti) sehingga tidak memenuhi syarat potong gaji otomatis.',
      });
      return;
    }
    if (exceedsPlafon && sisaPlafonTersedia !== null) {
      setFeedback({
        type: 'err',
        text: `Nominal diajukan (${formatRp(estNominal)}) melebihi Sisa Plafon Tersedia (${formatRp(sisaPlafonTersedia)} dari Plafon ${formatPlafonLabel(prefill.policy.plafon_persen)} sebesar ${formatRp(prefill.plafon_maksimal)}).`,
      });
      return;
    }
    if (exceedsKas && saldoKasTersedia !== null) {
      setFeedback({
        type: 'err',
        text: `Nominal diajukan (${formatRp(estNominal)}) melebihi Saldo Kas Koperasi tersedia saat ini (${formatRp(saldoKasTersedia)}).`,
      });
      return;
    }
    if (exceedsKapasitas && kapasitasAngsuranTersisa !== null) {
      setFeedback({
        type: 'err',
        text: `Estimasi angsuran (${formatRp(estCicilan)}/bln) melebihi sisa kapasitas angsuran (${activePolicy.rasio_gaji_maks_persen}% gaji bersih: ${formatRp(kapasitasAngsuranTersisa)}/bln). Coba perpanjang tenor atau kurangi nominal.`,
      });
      return;
    }
    if (!dokFile) {
      setFeedback({ type: 'err', text: 'Dokumen pendukung (slip gaji & KTA) wajib diunggah.' });
      return;
    }

    setSubmittingLoan(true);
    try {
      const fd = new FormData();
      fd.append('no_anggota', selectedAnggota);
      fd.append('jumlah_diajukan', nominalDiajukan);
      fd.append('tenor_bulan', tenorBulan);
      fd.append('tgl_pengajuan', tglPengajuan);
      fd.append('tujuan_pinjaman', tujuan);
      if (dokFile) fd.append('dokumen_pendukung', dokFile);

      const res = await apiFetch<{ message: string; no_pinjaman: string }>('/api/pinjaman', {
        method: 'POST',
        body: fd,
      });

      setFeedback({ type: 'ok', text: res.message });
      setNominalDiajukan('');
      setTujuan('');
      setDokFile(null);
      if (dokInputRef.current) dokInputRef.current.value = '';
      await Promise.all([loadAll(), loadPrefill(selectedAnggota)]);
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setSubmittingLoan(false);
    }
  };

  const validateDecisionInputs = (keputusan: 'Disetujui' | 'Ditolak'): string | null => {
    if (!selectedLoanNo) {
      return 'Pilih permohonan pinjaman berstatus Diajukan terlebih dahulu.';
    }
    if (keputusan === 'Ditolak') {
      if (!alasanTolak.trim()) {
        return 'Alasan penolakan wajib diisi apabila keputusan DITOLAK.';
      }
      return null;
    }
    if (alasanTolak.trim()) {
      return 'Kolom Alasan Penolakan sedang terisi. Kosongkan Alasan Penolakan jika ingin menyetujui, atau klik tombol Tolak untuk menolak pinjaman.';
    }
    const amt = Number(jumlahDisetujui);
    const t = Number(tenorKeputusan);
    const b = Number(bungaKeputusan);
    const cic = Number(nilaiCicilan);
    const dDay = Number(dueDay);
    if (jumlahDisetujui.trim() === '' || !Number.isFinite(amt) || amt <= 0) {
      return 'Jumlah Disetujui wajib diisi lebih besar dari Rp 0.';
    }
    if (tenorKeputusan.trim() === '' || !Number.isInteger(t) || t <= 0) {
      return 'Tenor (bulan) wajib berupa bilangan bulat lebih besar dari 0.';
    }
    if (bungaKeputusan.trim() === '' || !Number.isFinite(b) || b < 0) {
      return 'Jasa/Bunga (% per bulan) wajib diisi angka valid (>= 0).';
    }
    if (nilaiCicilan.trim() === '' || !Number.isFinite(cic) || cic <= 0) {
      return 'Nilai Cicilan per bulan wajib diisi lebih besar dari Rp 0.';
    }
    if (dueDay.trim() === '' || !Number.isInteger(dDay) || dDay < 1 || dDay > 28) {
      return 'Tanggal jatuh tempo wajib berupa angka 1 s.d. 28.';
    }
    if (!tglCair.trim()) {
      return 'Tanggal pencairan wajib diisi.';
    }
    return null;
  };

  const requestDecisionConfirm = (keputusan: 'Disetujui' | 'Ditolak') => {
    const err = validateDecisionInputs(keputusan);
    if (err) {
      setFeedback({ type: 'err', text: err });
      return;
    }
    setPendingDecisionConfirm(keputusan);
  };

  const handleDecision = async (keputusan: 'Disetujui' | 'Ditolak') => {
    setPendingDecisionConfirm(null);
    const err = validateDecisionInputs(keputusan);
    if (err) {
      setFeedback({ type: 'err', text: err });
      return;
    }

    setFeedback(null);
    setDeciding(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/pinjaman/${encodeURIComponent(selectedLoanNo)}/keputusan`, {
        method: 'POST',
        body: JSON.stringify(
          keputusan === 'Ditolak'
            ? {
                keputusan: 'Ditolak',
                alasan_penolakan: alasanTolak.trim(),
              }
            : {
                keputusan: 'Disetujui',
                jumlah_disetujui: Number(jumlahDisetujui),
                tenor_bulan: Number(tenorKeputusan),
                bunga_persen: Number(bungaKeputusan),
                nilai_cicilan: Number(nilaiCicilan),
                tgl_pencairan: tglCair,
                tgl_jatuh_tempo_hari: Number(dueDay),
              }
        ),
      });
      setFeedback({ type: 'ok', text: res.message });
      const decidedLoan = selectedLoanNo;
      resetDecisionForm();
      await loadAll();
      // Open [O5] automatically
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/O5?no_pinjaman=${encodeURIComponent(decidedLoan)}`);
      setDocModal({ code: 'O5', payload });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setDeciding(false);
    }
  };

  const openDoc = async (code: 'O5' | 'O8', noPinjaman: string) => {
    setFeedback(null);
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}?no_pinjaman=${encodeURIComponent(noPinjaman)}`);
      setDocModal({ code, payload });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    }
  };

  const activeLoanForDecision = loans.find((l) => l.no_pinjaman === selectedLoanNo);
  const pendingLoans = loans.filter((l) => l.status_pinjaman === 'Diajukan');

  return (
    <div className="space-y-6">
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

      {/* Dual Form Grid */}
      <div className={`grid grid-cols-1 ${mode === 'pengajuan' && canApply && canDecide ? 'xl:grid-cols-2' : ''} gap-6`}>
        {/* Left Card: FORM PERMOHONAN PINJAMAN [I4] (Petugas & Anggota) */}
        {mode === 'pengajuan' && canApply && (
          <div className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
              <h2 className="text-sm sm:text-base font-bold tracking-wide text-[#1E3A8A]">FORM PERMOHONAN PINJAMAN [I4]</h2>
              <span className="font-ledger text-[11px] font-semibold text-[#334155]">KOPERASI KARYAWAN PT ABC</span>
            </div>

            <form onSubmit={handleSubmitPengajuan} className="p-6 space-y-3.5">
              {/* Highlighted Box: Informasi Saldo & Plafon Kebijakan (Ditampilkan Sistem Lebih Dulu) */}
              <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-2.5">
                <div className="text-xs font-bold text-[#1E3A8A]">
                  Informasi Saldo &amp; Plafon Kebijakan (Ditampilkan Sistem Lebih Dulu)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 text-xs font-semibold text-[#0F172A]">
                    {user.role === 'Anggota' || prefill?.saldo_kas_koperasi == null
                      ? 'Saldo Simpanan & Sisa Pinjaman Saya'
                      : 'Saldo Simpanan & Kas'}
                  </label>
                  <div className="sm:col-span-8">
                    <input
                      type="text"
                      readOnly
                      className="input-readonly font-ledger text-xs"
                      value={
                        prefill
                          ? prefill.saldo_kas_koperasi === null || user.role === 'Anggota'
                            ? `Saldo Simpanan Saya: ${formatRp(prefill.saldo_simpanan)} | Sisa Pinjaman Aktif: ${formatRp(prefill.sisa_pinjaman_aktif)}`
                            : `Saldo Anggota: ${formatRp(prefill.saldo_simpanan)} | Kas Koperasi: ${formatRp(prefill.saldo_kas_koperasi)}`
                          : 'Memuat saldo...'
                      }
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                  <label className="sm:col-span-4 text-xs font-semibold text-[#0F172A]">Plafon &amp; Sisa Plafon</label>
                  <div className="sm:col-span-8">
                    <input
                      type="text"
                      readOnly
                      className="input-readonly font-ledger text-xs font-semibold text-[#1E3A8A]"
                      value={
                        prefill
                          ? `Plafon ${formatPlafonLabel(prefill.policy.plafon_persen)} = ${formatRp(prefill.plafon_maksimal)} | Sisa Plafon Tersedia: ${formatRp(prefill.sisa_plafon_tersedia ?? prefill.plafon_maksimal)}`
                          : ''
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">No Anggota / Nama *</label>
                <div className="sm:col-span-8">
                  <select
                    className={user.role === 'Anggota' ? 'input-readonly' : 'input-editable'}
                    disabled={user.role === 'Anggota'}
                    value={selectedAnggota}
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
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Slip Gaji (SI Penggajian)</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={
                      prefill
                        ? `Gaji Bersih: ${formatRp(prefill.gaji_bersih)} | Sisa Kapasitas (${activePolicy.rasio_gaji_maks_persen}%): ${formatRp(prefill.kapasitas_angsuran_tersisa ?? prefill.kapasitas_angsuran_maks)}`
                        : ''
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Metode Pembayaran</label>
                <div className="sm:col-span-8">
                  <input type="text" readOnly className="input-readonly font-semibold" value="WAJIB POTONG GAJI LANGSUNG" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2">
                <label className="sm:col-span-4 pt-2.5 text-sm font-semibold text-[#0F172A]">Nominal Diajukan (Rp) *</label>
                <div className="sm:col-span-8">
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    aria-invalid={hasNominalViolation}
                    className={`input-editable font-ledger ${
                      hasNominalViolation
                        ? 'border-[#991B1B] bg-[#FEF2F2]/50 text-[#991B1B] focus:border-[#991B1B]'
                        : ''
                    }`}
                    placeholder={
                      user.role === 'Anggota'
                        ? 'Nominal <= Sisa Plafon Tersedia'
                        : 'Nominal <= Sisa Plafon & <= Saldo Kas'
                    }
                    value={nominalDiajukan}
                    onChange={(e) => setNominalDiajukan(e.target.value)}
                    required
                  />

                  {prefill?.status_pegawai === 'Non-Aktif' && (
                    <p className="mt-1.5 flex items-start gap-1.5 font-ledger text-[11px] font-medium text-[#991B1B]">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>Status pegawai Non-Aktif (resign/berhenti) di SI Personalia. Pinjaman baru tidak dapat diajukan.</span>
                    </p>
                  )}

                  {prefill && estNominal === 0 && sisaPlafonTersedia !== null && sisaPlafonTersedia <= 0 && (
                    <p className="mt-1.5 flex items-start gap-1.5 font-ledger text-[11px] font-medium text-[#991B1B]">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>Sisa Plafon Tersedia saat ini Rp 0. Tambah simpanan atau selesaikan pinjaman aktif terlebih dahulu.</span>
                    </p>
                  )}

                  {prefill && estNominal > 0 && (
                    <div
                      className={`mt-2 rounded-md border px-3 py-2 space-y-1 font-ledger text-[11px] font-medium ${
                        hasNominalViolation
                          ? 'border-[#FECACA] bg-[#FEF2F2]'
                          : 'border-[#BFDBFE] bg-[#EFF6FF]/60'
                      }`}
                    >
                      {sisaPlafonTersedia !== null && (
                        <p className={`flex items-start gap-1.5 ${exceedsPlafon ? 'text-[#991B1B]' : 'text-[#1E3A8A]'}`}>
                          {exceedsPlafon ? (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          )}
                          <span>
                            {exceedsPlafon
                              ? `Melebihi Sisa Plafon Tersedia (${formatRp(sisaPlafonTersedia)} dari Plafon ${formatPlafonLabel(prefill.policy.plafon_persen)} sebesar ${formatRp(prefill.plafon_maksimal)})!`
                              : `Sesuai Sisa Plafon Tersedia (${formatRp(sisaPlafonTersedia)})`}
                          </span>
                        </p>
                      )}

                      {saldoKasTersedia !== null && (
                        <p className={`flex items-start gap-1.5 ${exceedsKas ? 'text-[#991B1B]' : 'text-[#1E3A8A]'}`}>
                          {exceedsKas ? (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          )}
                          <span>
                            {exceedsKas
                              ? `Melebihi Saldo Kas Koperasi tersedia (${formatRp(saldoKasTersedia)})!`
                              : `Saldo Kas Koperasi mencukupi (${formatRp(saldoKasTersedia)})`}
                          </span>
                        </p>
                      )}

                      {estCicilan > 0 && kapasitasAngsuranTersisa !== null && (
                        <p className={`flex items-start gap-1.5 ${exceedsKapasitas ? 'text-[#991B1B]' : 'text-[#1E3A8A]'}`}>
                          {exceedsKapasitas ? (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          )}
                          <span>
                            Estimasi cicilan ({activePolicy.bunga_default_persen}%/bln): {formatRp(estCicilan)}/bln &bull;{' '}
                            {exceedsKapasitas
                              ? `Melebihi sisa kapasitas ${activePolicy.rasio_gaji_maks_persen}% gaji bersih (${formatRp(kapasitasAngsuranTersisa)}/bln)!`
                              : `Memenuhi batas <= ${activePolicy.rasio_gaji_maks_persen}% gaji bersih`}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Jangka Waktu / Tenor *</label>
                <div className="sm:col-span-8">
                  <select className="input-editable" value={tenorBulan} onChange={(e) => setTenorBulan(e.target.value)}>
                    <option value="3">3 Bulan</option>
                    <option value="6">6 Bulan</option>
                    <option value="10">10 Bulan</option>
                    <option value="12">12 Bulan</option>
                    <option value="18">18 Bulan</option>
                    <option value="24">24 Bulan</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Tanggal Pengajuan *</label>
                <div className="sm:col-span-8">
                  <input
                    type="date"
                    className="input-editable font-ledger"
                    value={tglPengajuan}
                    onChange={(e) => setTglPengajuan(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Tujuan Pinjaman</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="mis. Biaya pendidikan / renovasi rumah"
                    value={tujuan}
                    onChange={(e) => setTujuan(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Dokumen Pendukung *</label>
                <div className="sm:col-span-8">
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] bg-white px-3 py-2 min-h-[42px] text-sm text-[#475569] hover:border-[#1E3A8A]">
                    <span className="truncate">{dokFile ? dokFile.name : 'Unggah slip gaji terbaru & kartu anggota (.pdf/.jpg/.png)'}</span>
                    <span className="inline-flex items-center gap-1 rounded-xs bg-[#EFF4FA] border border-[#CBD5E1] px-2 py-0.5 text-xs font-semibold text-[#0F172A]">
                      <Upload className="h-3.5 w-3.5" /> Unggah
                    </span>
                    <input ref={dokInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={(e) => setDokFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-[#CBD5E1] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <p className="text-xs italic text-[#475569] leading-relaxed">
                  Pengaman Kopkar: plafon {formatPlafonLabel(activePolicy.plafon_persen)} total simpanan (&le; Saldo Kas), wajib potong gaji otomatis maks. {activePolicy.rasio_gaji_maks_persen}% gaji bersih (Take Home Pay). Jika karyawan resign sebelum lunas, sisa pinjaman dipotong dari saldo simpanan + uang pesangon/gaji terakhir melalui HRD.
                </p>
                <div className="flex gap-3 shrink-0">
                  <button
                    type="submit"
                    disabled={submittingLoan}
                    className="rounded-md bg-[#1E3A8A] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
                  >
                    {submittingLoan ? 'Mengajukan...' : 'Ajukan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNominalDiajukan('');
                      setTujuan('');
                      setDokFile(null);
                      if (dokInputRef.current) dokInputRef.current.value = '';
                    }}
                    className="rounded-md border border-[#CBD5E1] bg-white px-6 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Right Card (or main card in Keputusan mode): FORM KEPUTUSAN PINJAMAN (PIMPINAN) [O5] */}
        {canDecide && (
          <div
            id="pinjaman-keputusan-section"
            className="overflow-hidden rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-[#EFF4FA] px-6 py-3.5 text-[#0F172A]">
              <h2 className="text-sm sm:text-base font-bold tracking-wide text-[#1E3A8A]">
                FORM KEPUTUSAN PINJAMAN (PIMPINAN)
              </h2>
              <span className="font-ledger text-[11px] font-semibold text-[#334155]">OUTPUT [O5]</span>
            </div>

            <div className="p-6 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Permohonan [I4] *</label>
                <div className="sm:col-span-8">
                  <select
                    className="input-editable"
                    value={selectedLoanNo}
                    onChange={(e) => {
                      const found = pendingLoans.find((l) => l.no_pinjaman === e.target.value);
                      if (found) selectLoanForDecision(found);
                      else resetDecisionForm();
                    }}
                  >
                    <option value="">-- Pilih permohonan berstatus Diajukan ({pendingLoans.length}) --</option>
                    {pendingLoans.map((l) => (
                      <option key={l.no_pinjaman} value={l.no_pinjaman}>
                        {l.no_pinjaman} - {l.nama_anggota} ({formatRp(l.jumlah_diajukan)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">No Anggota / Nama</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={activeLoanForDecision ? `${activeLoanForDecision.no_anggota} - ${activeLoanForDecision.nama_anggota}` : ''}
                    placeholder="Dari data permohonan [I4]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Nominal Diajukan</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={
                      activeLoanForDecision
                        ? `${formatRp(activeLoanForDecision.jumlah_diajukan)} (Plafon Maks: ${formatRp(activeLoanForDecision.plafon_maksimal_terkini)} | Sisa Plafon: ${formatRp(activeLoanForDecision.sisa_plafon_tersedia ?? activeLoanForDecision.plafon_maksimal_terkini)})`
                        : ''
                    }
                    placeholder="Dari permohonan (cek <= plafon kebijakan)"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Saldo Kas Koperasi</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={
                      realtimeKas !== null
                        ? `${formatRp(realtimeKas)} (real-time [O4])`
                        : prefill
                        ? `${formatRp(prefill.saldo_kas_koperasi)} (real-time [O4])`
                        : ''
                    }
                    placeholder="Dari Laporan Saldo Koperasi [O4] (real-time)"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Hasil Cek Slip Gaji</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    readOnly
                    className="input-readonly font-ledger"
                    value={
                      activeLoanForDecision
                        ? `Gaji Bersih ${formatRp(activeLoanForDecision.gaji_bersih)} • Potongan ${formatRp(activeLoanForDecision.potongan_berjalan)} (Terverifikasi SI Penggajian)`
                        : ''
                    }
                    placeholder="Terverifikasi SI Penggajian (layak potong)"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Jumlah Disetujui (Rp) *</label>
                <div className="sm:col-span-8">
                  <input
                    type="number"
                    className="input-editable font-ledger"
                    placeholder="Masukkan nominal persetujuan"
                    value={jumlahDisetujui}
                    onChange={(e) => {
                      setJumlahDisetujui(e.target.value);
                      recalcDecisionInstallment(e.target.value, tenorKeputusan, bungaKeputusan);
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Tenor (Bln) &amp; Jasa (%) *</label>
                <div className="sm:col-span-8 grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    className="input-editable font-ledger"
                    placeholder="bulan"
                    value={tenorKeputusan}
                    onChange={(e) => {
                      setTenorKeputusan(e.target.value);
                      recalcDecisionInstallment(jumlahDisetujui, e.target.value, bungaKeputusan);
                    }}
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    className="input-editable font-ledger"
                    placeholder="bunga %/bln"
                    value={bungaKeputusan}
                    onChange={(e) => {
                      setBungaKeputusan(e.target.value);
                      recalcDecisionInstallment(jumlahDisetujui, tenorKeputusan, e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Nilai Cicilan / Bln (Rp) *</label>
                <div className="sm:col-span-8">
                  <input
                    type="number"
                    className="input-editable font-ledger"
                    placeholder="Skema potong gaji langsung"
                    value={nilaiCicilan}
                    onChange={(e) => setNilaiCicilan(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Tgl Jatuh Tempo / Cair *</label>
                <div className="sm:col-span-8 grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={28}
                    className="input-editable font-ledger"
                    placeholder="Tgl (1-28)"
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                  />
                  <input
                    type="date"
                    className="input-editable font-ledger"
                    value={tglCair}
                    onChange={(e) => setTglCair(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 text-sm font-semibold text-[#0F172A]">Alasan Penolakan</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="Diisi wajib apabila keputusan DITOLAK"
                    value={alasanTolak}
                    onChange={(e) => setAlasanTolak(e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#CBD5E1] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <p className="text-xs italic text-[#475569]">
                  Jika disetujui, sistem membentuk jadwal cicilan, mengurangi Saldo Kas, dan menerbitkan [O5]. Jika ditolak, notifikasi penolakan dikirim ke anggota.
                </p>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={deciding || !selectedLoanNo}
                    onClick={() => requestDecisionConfirm('Disetujui')}
                    className="rounded-md bg-[#1E3A8A] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-50"
                  >
                    Setujui &amp; Cairkan
                  </button>
                  <button
                    type="button"
                    disabled={deciding || !selectedLoanNo}
                    onClick={() => requestDecisionConfirm('Ditolak')}
                    className="rounded-md bg-[#991B1B] px-6 py-2.5 min-h-[42px] text-sm font-semibold text-white hover:bg-red-900 transition-colors duration-150 disabled:opacity-50"
                  >
                    Tolak Pinjaman
                  </button>
                  <button
                    type="button"
                    onClick={resetDecisionForm}
                    className="rounded-md border border-[#CBD5E1] bg-white px-5 py-2.5 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Daftar Pinjaman Table */}
      <div id="pinjaman-riwayat-section" className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h3 className="text-base font-bold text-[#0F172A] mb-4">Daftar Pinjaman &amp; Status Siklus (State Machine)</h3>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-bold text-[#0F172A]">
                <th className="px-3 py-2.5">No. Pinjaman</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5">Tgl Pengajuan</th>
                <th className="px-3 py-2.5 text-right">Diajukan</th>
                <th className="px-3 py-2.5 text-right">Disetujui</th>
                <th className="px-3 py-2.5 text-center">Tenor / Sisa</th>
                <th className="px-3 py-2.5 text-right">Sisa Pokok</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Dokumen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {loans.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-[#475569]">
                    <p className="font-semibold text-[#0F172A]">Belum ada permohonan atau data pinjaman tercatat.</p>
                    <p className="mt-1">Ajukan pinjaman baru melalui formulir [I4] sesuai sisa plafon anggota.</p>
                  </td>
                </tr>
              ) : (
                loans.map((l) => (
                  <tr
                    key={l.no_pinjaman}
                    data-ref={l.no_pinjaman}
                    className={`transition-colors duration-300 ${
                      highlightedRef === l.no_pinjaman
                        ? 'bg-[#DBEAFE]/75 ring-2 ring-inset ring-[#1E3A8A]'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{l.no_pinjaman}</td>
                    <td className="px-3 py-2.5 text-[#0F172A]">
                      <span className="font-ledger">{l.no_anggota}</span> - {l.nama_anggota}
                    </td>
                    <td className="px-3 py-2.5 font-ledger text-[#475569]">{formatDateID(l.tgl_pengajuan)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger">{formatRp(l.jumlah_diajukan)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger font-medium">{l.jumlah_pinjaman > 0 ? formatRp(l.jumlah_pinjaman) : '-'}</td>
                    <td className="px-3 py-2.5 text-center font-ledger text-[#475569]">
                      {l.jumlah_cicilan_kali} bln / {l.status_pinjaman === 'Aktif/Dicairkan' ? `${l.sisa_jumlah_cicilan} sisa` : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0369A1]">
                      {l.status_pinjaman === 'Aktif/Dicairkan' ? formatRp(l.sisa_pokok_pinjaman) : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`ledger-stamp ${
                          l.status_pinjaman === 'Aktif/Dicairkan'
                            ? 'border-[#CBD5E1] bg-[#EFF4FA] text-[#1E3A8A]'
                            : l.status_pinjaman === 'Lunas'
                            ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                            : l.status_pinjaman === 'Ditolak'
                            ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                            : 'border-[#BAE6FD] bg-[#E0F2FE] text-[#075985]'
                        }`}
                      >
                        {l.status_pinjaman}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {l.dokumen_pendukung && (
                          <button
                            onClick={async () => {
                              try {
                                await openAuthenticatedAttachment(l.dokumen_pendukung!);
                              } catch (err) {
                                setFeedback({ type: 'err', text: (err as Error).message });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                          >
                            <Paperclip className="h-3.5 w-3.5" /> Berkas
                          </button>
                        )}
                        {l.status_pinjaman !== 'Diajukan' && (
                          <button
                            onClick={() => openDoc('O5', l.no_pinjaman)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                          >
                            <FileText className="h-3.5 w-3.5" /> [O5]
                          </button>
                        )}
                        {(l.status_pinjaman === 'Aktif/Dicairkan' || l.status_pinjaman === 'Lunas') && (
                          <button
                            onClick={() => openDoc('O8', l.no_pinjaman)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 min-h-[36px] font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                          >
                            [O8]
                          </button>
                        )}
                        {l.status_pinjaman === 'Diajukan' && canDecide && (
                          <button
                            onClick={() => selectLoanForDecision(l)}
                            className="rounded-md bg-[#0369A1] px-2.5 py-1.5 min-h-[36px] font-semibold text-white hover:bg-[#075985]"
                          >
                            Evaluasi
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pendingDecisionConfirm && activeLoanForDecision && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-[#CBD5E1] bg-white shadow-xl">
            <div
              className={`border-b px-5 py-3.5 ${
                pendingDecisionConfirm === 'Ditolak'
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
              }`}
            >
              <h3 className="text-sm font-bold">
                {pendingDecisionConfirm === 'Ditolak'
                  ? 'Konfirmasi Penolakan Pinjaman [O5]'
                  : 'Konfirmasi Persetujuan & Pencairan Pinjaman [O5]'}
              </h3>
            </div>
            <div className="p-5 space-y-2.5 text-xs text-[#334155]">
              <p>
                Anda akan{' '}
                <strong className={pendingDecisionConfirm === 'Ditolak' ? 'text-[#991B1B]' : 'text-[#1E3A8A]'}>
                  {pendingDecisionConfirm === 'Ditolak' ? 'MENOLAK' : 'MENYETUJUI & MENCAIRKAN'}
                </strong>{' '}
                permohonan berikut:
              </p>
              <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-1 font-ledger">
                <div>No. Pinjaman: <strong className="text-[#0F172A]">{activeLoanForDecision.no_pinjaman}</strong></div>
                <div>Anggota: <strong className="text-[#0F172A]">{activeLoanForDecision.nama_anggota} ({activeLoanForDecision.no_anggota})</strong></div>
                {pendingDecisionConfirm === 'Disetujui' ? (
                  <>
                    <div>Nominal Dicairkan: <strong className="text-[#1E3A8A]">{formatRp(Number(jumlahDisetujui || 0))}</strong></div>
                    <div>Tenor &amp; Cicilan: <strong className="text-[#0F172A]">{tenorKeputusan} bln ({formatRp(Number(nilaiCicilan || 0))}/bln)</strong></div>
                  </>
                ) : (
                  <div>Alasan Penolakan: <strong className="text-[#991B1B]">{alasanTolak.trim()}</strong></div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingDecisionConfirm(null)}
                  className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 min-h-[38px] font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => handleDecision(pendingDecisionConfirm)}
                  className={`rounded-md px-4 py-2 min-h-[38px] font-semibold text-white disabled:opacity-50 ${
                    pendingDecisionConfirm === 'Ditolak'
                      ? 'bg-[#991B1B] hover:bg-red-900'
                      : 'bg-[#1E3A8A] hover:bg-[#1E40AF]'
                  }`}
                >
                  {pendingDecisionConfirm === 'Ditolak' ? 'Ya, Tolak Pinjaman' : 'Ya, Setujui & Cairkan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O5'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
