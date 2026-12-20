import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment, todayLocalIso } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, MemberBalance, NotificationFocus, PolicyConfig } from '../types';

interface PinjamanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  mode: 'pengajuan' | 'keputusan';
  focusTarget?: NotificationFocus | null;
}

export const PinjamanPage: React.FC<PinjamanPageProps> = ({ user, policy, mode, focusTarget }) => {
  const [members, setMembers] = useState<MemberBalance[]>([]);
  const [pengajuanList, setPengajuanList] = useState<Array<Record<string, unknown>>>([]);
  const [pinjamanList, setPinjamanList] = useState<Array<Record<string, unknown>>>([]);
  const [prefill, setPrefill] = useState<{ anggota: MemberBalance; gaji_bersih_referensi: number; batas_angsuran: number; saldo_kas: number | null } | null>(null);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  // [I-4] Form
  const [selectedAnggota, setSelectedAnggota] = useState<number>(user.id_anggota || 0);
  const [nominal, setNominal] = useState('');
  const [tenor, setTenor] = useState('6');
  const [gajiBersih, setGajiBersih] = useState('');
  const [tujuan, setTujuan] = useState('');
  const [dokFile, setDokFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const dokFileRef = useRef<HTMLInputElement | null>(null);

  // Custom keputusan Manajer modal/inline form
  const [deciding, setDeciding] = useState<Record<string, unknown> | null>(null);
  const [decAmount, setDecAmount] = useState('');
  const [decTenor, setDecTenor] = useState('');
  const [decMetode, setDecMetode] = useState<'Flat' | 'Tanpa Jasa'>(policy.metode_perhitungan_default || 'Flat');
  const [decJasa, setDecJasa] = useState(String(policy.bunga_default_persen));

  // Pencairan [O-4] — hanya Pengurus (SoD)
  const [cairId, setCairId] = useState<number | null>(null);
  const [cairTgl, setCairTgl] = useState(todayLocalIso());
  const [cairJtPertama, setCairJtPertama] = useState('');
  const [cairBuktiRef, setCairBuktiRef] = useState('');
  const [cairFile, setCairFile] = useState<File | null>(null);
  const cairFileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => {
    apiFetch<{ anggota_balances: MemberBalance[] }>('/api/saldo')
      .then((res) => {
        const active = res.anggota_balances.filter((m) => m.status_anggota === 'Aktif');
        setMembers(active);
        setSelectedAnggota((prev) => prev || (active[0]?.id_anggota ?? 0));
      })
      .catch(() => {});
    apiFetch<{ pengajuan: Array<Record<string, unknown>> }>('/api/pinjaman/pengajuan')
      .then((res) => setPengajuanList(res.pengajuan))
      .catch(() => {});
    apiFetch<{ pinjaman: Array<Record<string, unknown>> }>('/api/pinjaman')
      .then((res) => setPinjamanList(res.pinjaman))
      .catch(() => {});
  }, []);

  const refreshPrefill = useCallback((id: number) => {
    if (!id) return () => {};
    let cancelled = false;
    apiFetch<{ anggota: MemberBalance; gaji_bersih_referensi: number; batas_angsuran: number; saldo_kas: number | null }>(`/api/pinjaman/prefill/${id}`)
      .then((res) => {
        if (cancelled) return;
        setPrefill(res);
        setGajiBersih(res.gaji_bersih_referensi > 0 ? String(res.gaji_bersih_referensi) : '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    load();
    const onRt = () => {
      load();
      const id = user.role === 'Anggota' ? user.id_anggota : selectedAnggota;
      if (id) refreshPrefill(id);
    };
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [load, refreshPrefill, selectedAnggota, user.id_anggota, user.role]);

  useEffect(() => {
    const id = user.role === 'Anggota' ? user.id_anggota : selectedAnggota;
    if (!id) return;
    // [F-H3] Selalu reset gajiBersih & prefill saat ganti anggota!
    setGajiBersih('');
    setPrefill(null);
    return refreshPrefill(id);
  }, [selectedAnggota, user.id_anggota, user.role, refreshPrefill]);

  useEffect(() => {
    if (!focusTarget?.referensiId) return;
    setHighlightedRef(focusTarget.referensiId);
    const t = window.setTimeout(() => {
      document.querySelector(`[data-ref="${CSS.escape(focusTarget.referensiId!)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 250);
    return () => window.clearTimeout(t);
  }, [focusTarget?.nonce]);

  const handleSubmitI4 = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('id_anggota', String(user.role === 'Anggota' ? user.id_anggota : selectedAnggota));
      fd.append('nominal_diajukan', nominal);
      fd.append('tenor_bulan', tenor);
      fd.append('gaji_bersih', gajiBersih);
      fd.append('tujuan', tujuan.trim());
      if (dokFile) fd.append('dokumen_pendukung', dokFile);
      const res = await apiFetch<{ message: string }>('/api/pinjaman/pengajuan', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setNominal(''); setTujuan(''); setDokFile(null);
      if (dokFileRef.current) dokFileRef.current.value = '';
      load();
      const id = user.role === 'Anggota' ? user.id_anggota : selectedAnggota;
      if (id) refreshPrefill(id);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handlePemeriksaan = async (idPengajuan: number, status_pengajuan: 'Dalam Pemeriksaan' | 'Ditolak') => {
    let catatan = '';
    if (status_pengajuan === 'Ditolak') {
      const input = window.prompt('Masukkan alasan penolakan hasil pemeriksaan Pengurus (wajib):');
      if (input === null || !input.trim()) return;
      catatan = input.trim();
    }
    try {
      const res = await apiFetch<{ message: string }>(`/api/pinjaman/pengajuan/${idPengajuan}/pemeriksaan`, {
        method: 'POST',
        body: JSON.stringify({ status_pengajuan, catatan: catatan || undefined }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleOpenDecision = (pp: Record<string, unknown>) => {
    setDeciding(pp);
    setDecAmount(String(pp.nominal_diajukan));
    setDecTenor(String(pp.tenor_bulan));
    setDecMetode(policy.metode_perhitungan_default || 'Flat');
    setDecJasa(String(policy.bunga_default_persen));
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deciding || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/pinjaman/pengajuan/${deciding.id_pengajuan}/keputusan`, {
        method: 'POST',
        body: JSON.stringify({
          keputusan: 'Disetujui',
          jumlah_disetujui: Number(decAmount),
          tenor_bulan: Number(decTenor),
          metode_perhitungan: decMetode,
          jasa_persen: decMetode === 'Tanpa Jasa' ? 0 : Number(decJasa),
        }),
      });
      showFeedbackPopup('ok', res.message);
      setDeciding(null);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (idPengajuan: number) => {
    const alasan = window.prompt('Masukkan alasan penolakan pinjaman (wajib):');
    if (alasan === null || !alasan.trim()) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/pinjaman/pengajuan/${idPengajuan}/keputusan`, {
        method: 'POST',
        body: JSON.stringify({
          keputusan: 'Ditolak',
          alasan_penolakan: alasan.trim(),
        }),
      });
      if (deciding && Number(deciding.id_pengajuan) === idPengajuan) setDeciding(null);
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleCairkan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cairId || busy) return;
    if (!cairFile && !cairBuktiRef.trim()) {
      showFeedbackPopup('err', 'Isi No. Bukti Transfer / Ref atau unggah berkas bukti pencairan.');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('tgl_pencairan', cairTgl);
      if (cairJtPertama) fd.append('tgl_jatuh_tempo_pertama', cairJtPertama);
      fd.append('bukti_ref', cairBuktiRef.trim());
      if (cairFile) fd.append('bukti_pencairan', cairFile);
      const res = await apiFetch<{ message: string }>(`/api/pinjaman/${cairId}/cairkan`, { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setCairId(null); setCairBuktiRef(''); setCairFile(null);
      if (cairFileRef.current) cairFileRef.current.value = '';
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openO4 = async (idPinjaman?: number) => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(
        `/api/reports/data/O-4${idPinjaman ? `?id_pinjaman=${idPinjaman}` : ''}`
      );
      setDocModal({ code: 'O-4', payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const nomNum = Number(nominal || 0);
  const tenNum = Math.max(1, Math.floor(Number(tenor || 1)));
  const totalJasaEst = policy.metode_perhitungan_default === 'Tanpa Jasa' ? 0 : Math.round(((nomNum * policy.bunga_default_persen) / 100) * tenNum * 100) / 100;
  const estJasaPerBln = tenNum > 0 ? Math.floor(totalJasaEst / tenNum) : 0;
  const estAngsuran = nomNum > 0 ? Math.floor(nomNum / tenNum) + estJasaPerBln : 0;
  const gajiRefVal = Number(prefill?.gaji_bersih_referensi || 0);
  const gajiInputNum = Number(gajiBersih || 0);
  const effectiveGaji = gajiInputNum > 0 ? gajiInputNum : gajiRefVal;
  const batasAngsuran = Math.round(((effectiveGaji * policy.rasio_gaji_maks_persen) / 100) * 100) / 100;
  const needsSlipGaji = user.role === 'Anggota' && gajiInputNum > 0 && (gajiRefVal <= 0 || gajiInputNum > gajiRefVal + 0.01);
  const overPlafon = Boolean(prefill && nomNum > prefill.anggota.sisa_plafon_tersedia);
  const overKas = Boolean(prefill && prefill.saldo_kas !== null && nomNum > prefill.saldo_kas);
  const overGaji = Boolean(nomNum > 0 && effectiveGaji > 0 && estAngsuran > batasAngsuran);
  const warnReasons: string[] = [];
  if (overPlafon && prefill) warnReasons.push(`Melebihi Sisa Plafon (${formatRp(prefill.anggota.sisa_plafon_tersedia)})`);
  if (overKas && prefill && prefill.saldo_kas !== null) warnReasons.push(`Melebihi Saldo Kas (${formatRp(prefill.saldo_kas)})`);
  if (overGaji) warnReasons.push(`Angsuran melebihi batas ${policy.rasio_gaji_maks_persen}% gaji bersih (${formatRp(batasAngsuran)})`);

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">
          {mode === 'keputusan' ? 'Keputusan Manajer & Pencairan Pinjaman [O-4]' : 'Pengajuan Pinjaman [I-4 → O-4]'}
        </h1>
        <span className="font-ledger text-xs text-[#DBEAFE]">
          Plafon: {policy.plafon_persen}% Saldo • Batas Angsuran: {policy.rasio_gaji_maks_persen}% Gaji Bersih
        </span>
      </div>

      {/* Form [I-4] */}
      {mode === 'pengajuan' && (user.role === 'Anggota' || user.role === 'Pengurus') && (
        <form onSubmit={handleSubmitI4} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4 text-xs">
          <h2 className="text-sm font-bold text-[#1E3A8A]">Formulir Pengajuan Pinjaman [I-4]</h2>
          {prefill && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3.5">
              <div>
                <div className="text-[#475569]">Saldo Simpanan Terverifikasi</div>
                <div className="font-ledger text-sm font-bold text-[#1E3A8A]">{formatRp(prefill.anggota.saldo_simpanan)}</div>
              </div>
              <div>
                <div className="text-[#475569]">Plafon Maksimal ({policy.plafon_persen}%) / Sisa</div>
                <div className="font-ledger text-sm font-bold text-[#0369A1]">
                  {formatRp(prefill.anggota.plafon_maksimal)} / {formatRp(prefill.anggota.sisa_plafon_tersedia)}
                </div>
              </div>
              <div>
                <div className="text-[#475569]">Gaji Bersih Ref. / Batas {policy.rasio_gaji_maks_persen}%</div>
                <div className="font-ledger text-sm font-bold text-[#0F172A]">
                  {formatRp(effectiveGaji)} / {formatRp(batasAngsuran)}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {user.role === 'Pengurus' && (
              <select className="input-editable" value={selectedAnggota} onChange={(e) => setSelectedAnggota(Number(e.target.value))}>
                {members.map((m) => (
                  <option key={m.id_anggota} value={m.id_anggota}>{m.no_anggota} - {m.nama_lengkap}</option>
                ))}
              </select>
            )}
            <input type="number" min={10000} className="input-editable font-ledger" placeholder="Nominal Diajukan (Rp) *" value={nominal} onChange={(e) => setNominal(e.target.value)} required />
            <input type="number" min={1} max={120} className="input-editable font-ledger" placeholder="Tenor (bulan) *" value={tenor} onChange={(e) => setTenor(e.target.value)} required />
            <input type="number" min={1} className="input-editable font-ledger" placeholder="Gaji Bersih Slip Gaji (Rp) *" value={gajiBersih} onChange={(e) => setGajiBersih(e.target.value)} required />
          </div>

          {nomNum > 0 && prefill && (
            <div className={`rounded-md border px-3 py-2 font-medium ${
              warnReasons.length > 0
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
            }`}>
              Estimasi angsuran: <strong className="font-ledger">{formatRp(estAngsuran)}/bln</strong> (Batas {policy.rasio_gaji_maks_persen}%: {formatRp(batasAngsuran)}) • Sisa Plafon: {formatRp(prefill.anggota.sisa_plafon_tersedia)}
              {prefill.saldo_kas !== null && ` • Saldo Kas: ${formatRp(prefill.saldo_kas)}`}
              {warnReasons.length > 0 && (
                <div className="mt-1 font-semibold">⚠ {warnReasons.join(' • ')}</div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="input-editable sm:col-span-2" placeholder="Tujuan Pinjaman *" value={tujuan} onChange={(e) => setTujuan(e.target.value)} required />
            <label className={`flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 ${needsSlipGaji && !dokFile ? 'border-[#DC2626] text-[#991B1B]' : 'border-[#CBD5E1] text-[#475569]'}`}>
              <span className="truncate">{dokFile ? dokFile.name : needsSlipGaji ? 'Slip Gaji Terbaru * (Wajib)' : 'Slip Gaji / KTA (opsional)'}</span>
              <Upload className="h-3.5 w-3.5" />
              <input ref={dokFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setDokFile(e.target.files?.[0] || null)} />
            </label>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="rounded-md bg-[#1E3A8A] px-5 py-2.5 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
              {busy ? 'Mengirim...' : 'Ajukan Pinjaman [I-4]'}
            </button>
          </div>
        </form>
      )}

      {/* Form Keputusan Custom Manajer */}
      {deciding && (
        <form onSubmit={handleConfirmApprove} className="rounded-lg border-2 border-[#1E3A8A] bg-[#EFF6FF] p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[#1E3A8A]">Keputusan Persetujuan Manajer — {String(deciding.no_pengajuan)} ({String(deciding.nama_lengkap)})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="font-semibold block mb-1">Jumlah Disetujui (maks {formatRp(Number(deciding.nominal_diajukan))})</label>
              <input type="number" min={1000} max={Number(deciding.nominal_diajukan)} className="input-editable font-ledger" value={decAmount} onChange={(e) => setDecAmount(e.target.value)} required />
            </div>
            <div>
              <label className="font-semibold block mb-1">Tenor (bulan)</label>
              <input type="number" min={1} max={120} className="input-editable font-ledger" value={decTenor} onChange={(e) => setDecTenor(e.target.value)} required />
            </div>
            <div>
              <label className="font-semibold block mb-1">Metode Jasa</label>
              <select className="input-editable" value={decMetode} onChange={(e) => setDecMetode(e.target.value as 'Flat' | 'Tanpa Jasa')}>
                <option value="Flat">Flat</option>
                <option value="Tanpa Jasa">Tanpa Jasa</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Jasa (% / bln)</label>
              <input type="number" step="0.1" min={0} max={100} disabled={decMetode === 'Tanpa Jasa'} className="input-editable font-ledger" value={decMetode === 'Tanpa Jasa' ? '0' : decJasa} onChange={(e) => setDecJasa(e.target.value)} />
            </div>
          </div>
          <p className="text-[11px] text-[#334155]">
            Menyetujui akan langsung <strong>mencairkan dana</strong>, mencatat pengeluaran kas, dan membentuk jadwal angsuran (jatuh tempo pertama 1 bulan dari hari ini).
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeciding(null)} className="rounded border border-[#CBD5E1] bg-white px-4 py-2 font-semibold">Batal</button>
            <button type="submit" disabled={busy} className="rounded bg-[#1E3A8A] px-5 py-2 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">{busy ? 'Memproses...' : 'Setujui & Cairkan Pinjaman [O-4]'}</button>
          </div>
        </form>
      )}

      {/* Daftar Pengajuan Pinjaman [I-4] */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Daftar Pengajuan Pinjaman</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Pengajuan</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5 text-right">Diajukan</th>
                <th className="px-3 py-2.5 text-center">Tenor</th>
                <th className="px-3 py-2.5 text-right">Est. Angsuran</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                {user.role !== 'Anggota' && <th className="px-3 py-2.5 text-center">Tindakan</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {pengajuanList.length === 0 ? (
                <tr><td colSpan={user.role !== 'Anggota' ? 7 : 6} className="py-5 text-center text-[#64748B]">Belum ada pengajuan pinjaman.</td></tr>
              ) : (
                pengajuanList.map((pp) => (
                  <tr key={String(pp.id_pengajuan)} data-ref={String(pp.no_pengajuan)} className={highlightedRef === String(pp.no_pengajuan) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">
                      {String(pp.no_pengajuan)}
                      {Boolean(pp.dokumen_pendukung) && !String(pp.dokumen_pendukung).includes(' ') && (
                        <div>
                          <button onClick={() => openAuthenticatedAttachment(String(pp.dokumen_pendukung)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-0.5 text-[10px] text-[#0369A1] hover:underline mt-0.5">
                            <Paperclip className="h-3 w-3" /> Lampiran
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">{String(pp.no_anggota)} - {String(pp.nama_lengkap)}</td>
                    <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(pp.nominal_diajukan))}</td>
                    <td className="px-3 py-2 text-center font-ledger">{String(pp.tenor_bulan)} bln</td>
                    <td className="px-3 py-2 text-right font-ledger">{formatRp(Number(pp.angsuran_estimasi))}</td>
                    <td className="px-3 py-2 text-center font-semibold">{String(pp.status_pengajuan)}</td>
                    {user.role !== 'Anggota' && (
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                        {user.role === 'Pengurus' && pp.status_pengajuan === 'Diajukan' && (
                          <>
                            <button onClick={() => handlePemeriksaan(Number(pp.id_pengajuan), 'Dalam Pemeriksaan')} className="rounded bg-[#0369A1] px-2.5 py-1 text-white font-semibold hover:bg-[#075985]">Periksa</button>
                            <button onClick={() => handlePemeriksaan(Number(pp.id_pengajuan), 'Ditolak')} className="rounded bg-[#991B1B] px-2.5 py-1 text-white font-semibold">Tolak</button>
                          </>
                        )}
                        {user.role === 'Manajer' && ['Diajukan', 'Dalam Pemeriksaan'].includes(String(pp.status_pengajuan)) ? (
                          <>
                            <button onClick={() => handleOpenDecision(pp)} className="rounded bg-[#1E3A8A] px-2.5 py-1 text-white font-semibold hover:bg-[#1E40AF]">Setujui</button>
                            <button onClick={() => handleReject(Number(pp.id_pengajuan))} className="rounded bg-[#991B1B] px-2.5 py-1 text-white font-semibold">Tolak</button>
                          </>
                        ) : user.role === 'Manajer' || pp.status_pengajuan !== 'Diajukan' ? (
                          <span className="text-[#64748B]">{String(pp.no_sk || '-')}</span>
                        ) : null}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Form Pencairan Aktual */}
      {cairId !== null && (
        <form onSubmit={handleCairkan} className="rounded-lg border-2 border-[#0369A1] bg-[#EFF6FF] p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[#1E3A8A]">Konfirmasi Pencairan Dana &amp; Pembentukan Jadwal Angsuran</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="font-semibold block mb-1">Tanggal Pencairan *</label>
              <input type="date" className="input-editable" value={cairTgl} onChange={(e) => setCairTgl(e.target.value)} required />
            </div>
            <div>
              <label className="font-semibold block mb-1">Jatuh Tempo Pertama</label>
              <input type="date" min={cairTgl} className="input-editable" value={cairJtPertama} onChange={(e) => setCairJtPertama(e.target.value)} />
            </div>
            <div>
              <label className="font-semibold block mb-1">No. Bukti Transfer / Ref *</label>
              <input className="input-editable" placeholder="TRF-CAIR-..." value={cairBuktiRef} onChange={(e) => setCairBuktiRef(e.target.value)} />
            </div>
            <div>
              <label className="font-semibold block mb-1">Unggah Bukti (Opsional)</label>
              <input ref={cairFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="input-editable py-1" onChange={(e) => setCairFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCairId(null)} className="rounded border border-[#CBD5E1] bg-white px-4 py-2 font-semibold">Batal</button>
            <button type="submit" disabled={busy} className="rounded bg-[#0369A1] px-5 py-2 font-semibold text-white hover:bg-[#075985] disabled:opacity-50">{busy ? 'Memproses...' : 'Cairkan Dana & Bentuk Jadwal'}</button>
          </div>
        </form>
      )}

      {/* Daftar Pinjaman / SK [O-4] */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Keputusan &amp; Pencairan Pinjaman [O-4]</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Pinjaman / SK</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5 text-right">Disetujui</th>
                <th className="px-3 py-2.5 text-center">Keputusan</th>
                <th className="px-3 py-2.5 text-center">Pencairan</th>
                <th className="px-3 py-2.5 text-center">Status Pinjaman</th>
                <th className="px-3 py-2.5 text-right">Sisa Pokok</th>
                <th className="px-3 py-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {pinjamanList.map((pj) => {
                const lb = pj.balance as { sisa_pokok: number; sisa_angsuran: number } | null;
                return (
                  <tr key={String(pj.id_pinjaman)} data-ref={String(pj.no_pinjaman)} className={highlightedRef === String(pj.no_pinjaman) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">
                      {String(pj.no_pinjaman)}
                      <div className="text-[11px] text-[#64748B]">{String(pj.no_sk || '-')}</div>
                    </td>
                    <td className="px-3 py-2">{String(pj.no_anggota)} - {String(pj.nama_lengkap)}</td>
                    <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(pj.jumlah_disetujui))}</td>
                    <td className="px-3 py-2 text-center font-semibold">{String(pj.keputusan)}</td>
                    <td className="px-3 py-2 text-center">
                      <div>{String(pj.status_pencairan)}</div>
                      {Boolean(pj.bukti_pencairan) && /^bukti_pencairan-/.test(String(pj.bukti_pencairan)) && (
                        <button onClick={() => openAuthenticatedAttachment(String(pj.bukti_pencairan)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-0.5 text-[10px] text-[#0369A1] hover:underline">
                          <Paperclip className="h-3 w-3" /> Bukti Cair
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center font-semibold">{String(pj.status_pinjaman)}</td>
                    <td className="px-3 py-2 text-right font-ledger">{formatRp(lb?.sisa_pokok || 0)}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                      {pj.keputusan === 'Disetujui' && pj.status_pencairan === 'Belum Dicairkan' && user.role === 'Pengurus' && (
                        <button onClick={() => setCairId(Number(pj.id_pinjaman))} className="rounded bg-[#0369A1] px-2.5 py-1 text-white font-semibold hover:bg-[#075985]">
                          Cairkan
                        </button>
                      )}
                      <button onClick={() => openO4(Number(pj.id_pinjaman))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 font-semibold hover:bg-[#EFF4FA]">
                        <FileText className="h-3 w-3" /> [O-4]
                      </button>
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
        code="O-4"
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
