import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment, terbilangID, todayLocalIso } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, MemberBalance, NotificationFocus, PolicyConfig } from '../types';

interface SimpananPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

export const SimpananPage: React.FC<SimpananPageProps> = ({ user, policy, focusTarget }) => {
  const [members, setMembers] = useState<MemberBalance[]>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [batches, setBatches] = useState<Array<Record<string, unknown>>>([]);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  // [I-2] Batch Potongan Gaji
  const [periodeBatch, setPeriodeBatch] = useState(todayLocalIso().slice(0, 7));
  const [draftItems, setDraftItems] = useState<Array<Record<string, unknown>>>([]);
  const [busyBatch, setBusyBatch] = useState(false);

  // [I-3] Setoran Sukarela
  const [ssAnggota, setSsAnggota] = useState<number>(user.id_anggota || 0);
  const [ssTgl, setSsTgl] = useState(todayLocalIso());
  const [ssTglTransfer, setSsTglTransfer] = useState(todayLocalIso());
  const [ssNominal, setSsNominal] = useState('');
  const [ssCara, setSsCara] = useState<'Tunai' | 'Transfer'>('Transfer');
  const [ssBank, setSsBank] = useState('');
  const [ssRef, setSsRef] = useState('');
  const [ssFile, setSsFile] = useState<File | null>(null);
  const [busySs, setBusySs] = useState(false);
  const ssFileRef = useRef<HTMLInputElement | null>(null);
  const ssIdemRef = useRef<string>(`SS-${user.id_user}-${Date.now()}`);

  // [I-6] Penarikan Simpanan
  const [trkAnggota, setTrkAnggota] = useState<number>(user.id_anggota || 0);
  const [trkTgl, setTrkTgl] = useState(todayLocalIso());
  const [trkJenis, setTrkJenis] = useState<'Pokok' | 'Wajib' | 'Sukarela'>('Sukarela');
  const [trkNominal, setTrkNominal] = useState('');
  const [trkCara, setTrkCara] = useState<'Tunai' | 'Transfer'>('Tunai');
  const [trkBank, setTrkBank] = useState('');
  const [trkRek, setTrkRek] = useState('');
  const [trkKeperluan, setTrkKeperluan] = useState('');
  const [busyTrk, setBusyTrk] = useState(false);
  const trkIdemRef = useRef<string>(`TRK-${user.id_user}-${Date.now()}`);

  const isPengurus = user.role === 'Pengurus';
  const canSubmit = user.role === 'Pengurus' || user.role === 'Anggota';

  const load = useCallback(() => {
    apiFetch<{ anggota_balances: MemberBalance[] }>('/api/saldo')
      .then((res) => {
        const active = res.anggota_balances.filter((m) => m.status_anggota === 'Aktif');
        setMembers(active);
        setSsAnggota((prev) => prev || (active[0]?.id_anggota ?? 0));
        setTrkAnggota((prev) => prev || (active[0]?.id_anggota ?? 0));
      })
      .catch(() => {});
    apiFetch<{ simpanan: Array<Record<string, unknown>> }>('/api/simpanan')
      .then((res) => setHistory(res.simpanan))
      .catch(() => {});
    if (user.role !== 'Anggota') {
      apiFetch<{ batches: Array<Record<string, unknown>> }>('/api/simpanan/batch')
        .then((res) => setBatches(res.batches))
        .catch(() => {});
    }
  }, [user.role]);

  useEffect(() => {
    load();
    const onRt = () => load();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [load]);

  useEffect(() => {
    if (!focusTarget?.referensiId) return;
    setHighlightedRef(focusTarget.referensiId);
    const t = window.setTimeout(() => {
      document.querySelector(`[data-ref="${CSS.escape(focusTarget.referensiId!)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 250);
    return () => window.clearTimeout(t);
  }, [focusTarget?.nonce]);

  const handleLoadDraft = async () => {
    try {
      const res = await apiFetch<{ items: Array<Record<string, unknown>> }>(
        `/api/simpanan/batch/draft?periode=${encodeURIComponent(periodeBatch)}`
      );
      setDraftItems(res.items);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleCreateBatch = async () => {
    if (draftItems.length === 0) return;
    setBusyBatch(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/simpanan/batch', {
        method: 'POST',
        body: JSON.stringify({ periode: periodeBatch, items: draftItems }),
      });
      showFeedbackPopup('ok', res.message);
      setDraftItems([]);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyBatch(false);
    }
  };

  const handleVerifyBatch = async (idBatch: number, aksi: 'Diverifikasi' | 'Ditolak') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/simpanan/batch/${idBatch}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleSubmitSs = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusySs(true);
    try {
      const fd = new FormData();
      fd.append('id_anggota', String(user.role === 'Anggota' ? user.id_anggota : ssAnggota));
      fd.append('tgl_transaksi', ssTgl);
      fd.append('nominal', ssNominal);
      fd.append('cara_bayar', ssCara);
      fd.append('bank_asal', ssBank.trim());
      fd.append('no_referensi', ssRef.trim());
      if (ssCara === 'Transfer') fd.append('tgl_transfer', ssTglTransfer);
      fd.append('idempotency_key', ssIdemRef.current);
      if (ssFile) fd.append('bukti_transfer', ssFile);
      const res = await apiFetch<{ message: string }>('/api/simpanan/sukarela', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setSsNominal(''); setSsBank(''); setSsRef(''); setSsFile(null);
      ssIdemRef.current = `SS-${user.id_user}-${Date.now()}`;
      if (ssFileRef.current) ssFileRef.current.value = '';
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusySs(false);
    }
  };

  const handleSubmitPenarikan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyTrk(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/simpanan/penarikan', {
        method: 'POST',
        body: JSON.stringify({
          id_anggota: user.role === 'Anggota' ? user.id_anggota : trkAnggota,
          tgl_transaksi: trkTgl,
          jenis_simpanan: trkJenis,
          nominal: Number(trkNominal),
          cara_terima: trkCara,
          bank_tujuan: trkBank.trim(),
          no_rekening_tujuan: trkRek.trim(),
          keperluan: trkKeperluan.trim(),
          idempotency_key: trkIdemRef.current,
        }),
      });
      showFeedbackPopup('ok', res.message);
      setTrkNominal(''); setTrkBank(''); setTrkRek(''); setTrkKeperluan('');
      trkIdemRef.current = `TRK-${user.id_user}-${Date.now()}`;
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusyTrk(false);
    }
  };

  const handleVerifyTx = async (idTx: number, aksi: 'Terverifikasi' | 'Ditolak') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/simpanan/${idTx}/verifikasi`, {
        method: 'POST',
        body: JSON.stringify({ aksi }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const openDoc = async (code: 'O-2' | 'O-3' | 'O-6', query = '') => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}${query}`);
      setDocModal({ code, payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const pendingList = history.filter((h) => h.status_verifikasi === 'Menunggu');

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">Simpanan [I-2 / I-3] &amp; Penarikan [I-6]</h1>
        <div className="flex gap-2">
          <button onClick={() => openDoc('O-2')} className="rounded bg-[#172554] px-2.5 py-1 text-xs border border-white/25 hover:bg-[#1E40AF]">[O-2]</button>
          <button onClick={() => openDoc('O-3')} className="rounded bg-[#172554] px-2.5 py-1 text-xs border border-white/25 hover:bg-[#1E40AF]">[O-3]</button>
          <button onClick={() => openDoc('O-6')} className="rounded bg-[#172554] px-2.5 py-1 text-xs border border-white/25 hover:bg-[#1E40AF]">[O-6]</button>
        </div>
      </div>

      {/* Antrean Verifikasi Setoran & Penarikan */}
      {isPengurus && pendingList.length > 0 && (
        <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#0369A1] bg-white overflow-hidden">
          <div className="px-6 py-3 bg-[#EFF4FA] border-b border-[#CBD5E1] flex justify-between items-center">
            <h2 className="text-sm font-bold text-[#1E3A8A]">Antrean Verifikasi Simpanan / Penarikan [I-3 / I-6]</h2>
            <span className="font-ledger text-xs font-semibold text-[#0369A1]">{pendingList.length} Menunggu</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#CBD5E1] text-left">
                  <th className="px-3 py-2.5">No. Transaksi</th>
                  <th className="px-3 py-2.5">Anggota</th>
                  <th className="px-3 py-2.5">Transaksi</th>
                  <th className="px-3 py-2.5 text-right">Nominal</th>
                  <th className="px-3 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {pendingList.map((s) => (
                  <tr key={String(s.id_transaksi)} data-ref={String(s.no_transaksi)} className={highlightedRef === String(s.no_transaksi) ? 'bg-amber-50' : ''}>
                    <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(s.no_transaksi)}</td>
                    <td className="px-3 py-2">{String(s.no_anggota)} - {String(s.nama_lengkap)}</td>
                    <td className="px-3 py-2">
                      <div>{String(s.jenis_transaksi)} {String(s.jenis_simpanan)} ({String(s.cara_bayar)})</div>
                      {(s.bank_asal || s.no_referensi) ? (
                        <div className="text-[11px] text-[#64748B]">{String(s.bank_asal || '-')} • Ref: {String(s.no_referensi || '-')}</div>
                      ) : null}
                      {s.keperluan ? <div className="text-[11px] text-[#64748B]">Keperluan: {String(s.keperluan)}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(s.nominal))}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                      {Boolean(s.bukti_file) && (
                        <button onClick={() => openAuthenticatedAttachment(String(s.bukti_file)).catch((err) => showFeedbackPopup('err', (err as Error).message))} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 hover:bg-[#EFF4FA]">
                          <Paperclip className="h-3 w-3" /> Bukti
                        </button>
                      )}
                      <button onClick={() => handleVerifyTx(Number(s.id_transaksi), 'Terverifikasi')} className="rounded bg-[#1E3A8A] px-3 py-1 font-semibold text-white hover:bg-[#1E40AF]">
                        Verifikasi
                      </button>
                      <button onClick={() => handleVerifyTx(Number(s.id_transaksi), 'Ditolak')} className="rounded bg-[#991B1B] px-3 py-1 font-semibold text-white hover:bg-red-900">
                        Tolak
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Dual Form: [I-3] Setor Sukarela & [I-6] Penarikan Simpanan (hanya Pengurus & Anggota) */}
      {canSubmit && (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form onSubmit={handleSubmitSs} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#1E3A8A]">Setoran Simpanan Sukarela [I-3 → O-3]</h2>
          {user.role !== 'Anggota' && (
            <select className="input-editable" value={ssAnggota} onChange={(e) => setSsAnggota(Number(e.target.value))}>
              {members.map((m) => (
                <option key={m.id_anggota} value={m.id_anggota}>{m.no_anggota} - {m.nama_lengkap}</option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-[#475569] block mb-0.5">Tgl Transaksi</label>
              <input type="date" className="input-editable font-ledger" value={ssTgl} onChange={(e) => setSsTgl(e.target.value)} required />
            </div>
            <div>
              <label className="text-[11px] text-[#475569] block mb-0.5">Cara Bayar</label>
              <select className="input-editable" value={ssCara} onChange={(e) => setSsCara(e.target.value as 'Tunai' | 'Transfer')}>
                <option value="Transfer">Transfer Bank</option>
                <option value="Tunai">Tunai</option>
              </select>
            </div>
          </div>
          <div>
            <input type="number" min={1000} className="input-editable font-ledger" placeholder="Nominal (Rp) *" value={ssNominal} onChange={(e) => setSsNominal(e.target.value)} required />
            {Number(ssNominal) > 0 && <div className="text-[11px] italic text-[#64748B] mt-1">{terbilangID(Number(ssNominal))}</div>}
          </div>
          {ssCara === 'Transfer' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input className="input-editable" placeholder="Bank Asal *" value={ssBank} onChange={(e) => setSsBank(e.target.value)} required />
              <input className="input-editable" placeholder="No. Referensi *" value={ssRef} onChange={(e) => setSsRef(e.target.value)} required />
              <input type="date" className="input-editable font-ledger" title="Tanggal Transfer" value={ssTglTransfer} onChange={(e) => setSsTglTransfer(e.target.value)} required />
            </div>
          )}
          <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] px-3 py-2 text-[#475569]">
            <span className="truncate">{ssFile ? ssFile.name : `Bukti Transfer/Setor ${ssCara === 'Transfer' ? '*' : '(opsional)'}`}</span>
            <Upload className="h-3.5 w-3.5" />
            <input ref={ssFileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setSsFile(e.target.files?.[0] || null)} />
          </label>
          <button type="submit" disabled={busySs} className="w-full rounded-md bg-[#1E3A8A] py-2.5 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
            {busySs ? 'Menyimpan...' : 'Simpan Setoran [I-3]'}
          </button>
        </form>

        <form onSubmit={handleSubmitPenarikan} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#0369A1]">Formulir Penarikan Simpanan [I-6 → O-6]</h2>
          {user.role !== 'Anggota' && (
            <select className="input-editable" value={trkAnggota} onChange={(e) => setTrkAnggota(Number(e.target.value))}>
              {members.map((m) => (
                <option key={m.id_anggota} value={m.id_anggota}>
                  {m.no_anggota} - {m.nama_lengkap} (P:{formatRp(m.simpanan_pokok)} W:{formatRp(m.simpanan_wajib)} S:{formatRp(m.simpanan_sukarela)})
                </option>
              ))}
            </select>
          )}
          {(() => {
            const activeTrkBal = members.find((m) => m.id_anggota === (user.role === 'Anggota' ? user.id_anggota : trkAnggota));
            if (!activeTrkBal) return null;
            const byType = trkJenis === 'Pokok' ? activeTrkBal.simpanan_pokok : trkJenis === 'Wajib' ? activeTrkBal.simpanan_wajib : activeTrkBal.simpanan_sukarela;
            return (
              <div className="rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-3 py-2 text-[11px] text-[#1E3A8A]">
                Saldo {trkJenis}: <strong className="font-ledger">{formatRp(byType)}</strong> • Total Simpanan: <strong className="font-ledger">{formatRp(activeTrkBal.saldo_simpanan)}</strong>
                {activeTrkBal.sisa_pokok_pinjaman > 0 && ` • Pinjaman aktif: ${formatRp(activeTrkBal.sisa_pokok_pinjaman)}`}
              </div>
            );
          })()}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-[#475569] block mb-0.5">Tgl Penarikan</label>
              <input type="date" className="input-editable font-ledger" value={trkTgl} onChange={(e) => setTrkTgl(e.target.value)} required />
            </div>
            <div>
              <label className="text-[11px] text-[#475569] block mb-0.5">Jenis Simpanan</label>
              <select className="input-editable" value={trkJenis} onChange={(e) => setTrkJenis(e.target.value as 'Pokok' | 'Wajib' | 'Sukarela')}>
                <option value="Sukarela">Simpanan Sukarela</option>
                <option value="Wajib">Simpanan Wajib</option>
                <option value="Pokok">Simpanan Pokok</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={1000} className="input-editable font-ledger" placeholder="Nominal Tarik (Rp) *" value={trkNominal} onChange={(e) => setTrkNominal(e.target.value)} required />
            <select className="input-editable" value={trkCara} onChange={(e) => setTrkCara(e.target.value as 'Tunai' | 'Transfer')}>
              <option value="Tunai">Tunai</option>
              <option value="Transfer">Transfer Bank</option>
            </select>
          </div>
          {trkCara === 'Transfer' && (
            <div className="grid grid-cols-2 gap-2">
              <input className="input-editable" placeholder="Bank Tujuan *" value={trkBank} onChange={(e) => setTrkBank(e.target.value)} required />
              <input className="input-editable" placeholder="No. Rekening *" value={trkRek} onChange={(e) => setTrkRek(e.target.value)} required />
            </div>
          )}
          <input className="input-editable" placeholder="Keperluan penarikan (opsional)" value={trkKeperluan} onChange={(e) => setTrkKeperluan(e.target.value)} />
          <button type="submit" disabled={busyTrk} className="w-full rounded-md bg-[#0369A1] py-2.5 font-semibold text-white hover:bg-[#075985] disabled:opacity-50">
            {busyTrk ? 'Mengajukan...' : 'Ajukan Penarikan [I-6]'}
          </button>
        </form>
      </div>
      )}

      {/* [I-2] Daftar Potongan Gaji Simpanan Pokok & Wajib */}
      {isPengurus && (
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4 text-xs">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#1E3A8A]">Batch Potongan Gaji Simpanan &amp; Angsuran [I-2 → O-2]</h2>
              <p className="text-[11px] text-[#64748B]">Menarik otomatis Simpanan Wajib dan cicilan pinjaman jatuh tempo s.d. periode dipilih.</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="month"
                className="input-editable w-40 font-ledger"
                value={periodeBatch}
                onChange={(e) => {
                  setPeriodeBatch(e.target.value);
                  setDraftItems([]);
                }}
              />
              <button type="button" onClick={handleLoadDraft} className="rounded-md bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#1E40AF]">
                Siapkan Draft [I-2]
              </button>
            </div>
          </div>

          {draftItems.length > 0 && (
            <div className="space-y-3 border border-[#BFDBFE] bg-[#EFF6FF] rounded-md p-4">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse bg-white rounded border border-[#CBD5E1]">
                  <thead>
                    <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                      <th className="px-2 py-2">Anggota</th>
                      <th className="px-2 py-2 text-right">Gaji Bersih</th>
                      <th className="px-2 py-2 text-right">Simp. Pokok</th>
                      <th className="px-2 py-2 text-right">Simp. Wajib</th>
                      <th className="px-2 py-2 text-right">Angsuran</th>
                      <th className="px-2 py-2 text-right">Total / Diterima</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftItems.map((it, idx) => (
                      <tr key={String(it.id_anggota)} className="border-b border-[#EFF4FA]">
                        <td className="px-2 py-1.5">
                          <div>{String(it.no_anggota)} - {String(it.nama_lengkap)}</div>
                          {Boolean(it.angsuran_info) && (
                            <div className="text-[10px] text-[#0369A1]">Cicilan: {String(it.angsuran_info)}</div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            className="input-editable w-28 text-right font-ledger py-1"
                            value={Number(it.gaji_bersih || 0)}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...next[idx], gaji_bersih: Number(e.target.value) };
                              setDraftItems(next);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            className="input-editable w-24 text-right font-ledger py-1"
                            value={Number(it.simpanan_pokok || 0)}
                            onChange={(e) => {
                              const sp = Math.max(0, Number(e.target.value));
                              const sw = Number(it.simpanan_wajib || 0);
                              const ang = Number(it.angsuran_pinjaman || 0);
                              const nextTotal = sp + sw + ang;
                              const prevTotal = Number(it.simpanan_pokok || 0) + sw + ang;
                              const prevTerima = Number(it.nilai_diterima ?? prevTotal);
                              const nextTerima = prevTerima === prevTotal ? nextTotal : Math.min(prevTerima, nextTotal);
                              const next = [...draftItems];
                              next[idx] = { ...next[idx], simpanan_pokok: sp, jml_potongan: nextTotal, nilai_diterima: nextTerima };
                              setDraftItems(next);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            className="input-editable w-24 text-right font-ledger py-1"
                            value={Number(it.simpanan_wajib || 0)}
                            onChange={(e) => {
                              const sw = Math.max(0, Number(e.target.value));
                              const sp = Number(it.simpanan_pokok || 0);
                              const ang = Number(it.angsuran_pinjaman || 0);
                              const nextTotal = sp + sw + ang;
                              const prevTotal = sp + Number(it.simpanan_wajib || 0) + ang;
                              const prevTerima = Number(it.nilai_diterima ?? prevTotal);
                              const nextTerima = prevTerima === prevTotal ? nextTotal : Math.min(prevTerima, nextTotal);
                              const next = [...draftItems];
                              next[idx] = { ...next[idx], simpanan_wajib: sw, jml_potongan: nextTotal, nilai_diterima: nextTerima };
                              setDraftItems(next);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            className="input-editable w-24 text-right font-ledger py-1"
                            value={Number(it.angsuran_pinjaman || 0)}
                            onChange={(e) => {
                              const ang = Math.max(0, Number(e.target.value));
                              const sp = Number(it.simpanan_pokok || 0);
                              const sw = Number(it.simpanan_wajib || 0);
                              const nextTotal = sp + sw + ang;
                              const prevTotal = sp + sw + Number(it.angsuran_pinjaman || 0);
                              const prevTerima = Number(it.nilai_diterima ?? prevTotal);
                              const nextTerima = prevTerima === prevTotal ? nextTotal : Math.min(prevTerima, nextTotal);
                              const next = [...draftItems];
                              next[idx] = { ...next[idx], angsuran_pinjaman: ang, jml_potongan: nextTotal, nilai_diterima: nextTerima };
                              setDraftItems(next);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={Number(it.simpanan_pokok || 0) + Number(it.simpanan_wajib || 0) + Number(it.angsuran_pinjaman || 0)}
                            className="input-editable w-28 text-right font-ledger py-1"
                            value={Number(it.nilai_diterima || 0)}
                            onChange={(e) => {
                              const maxVal = Number(it.simpanan_pokok || 0) + Number(it.simpanan_wajib || 0) + Number(it.angsuran_pinjaman || 0);
                              const clamped = Math.min(maxVal, Math.max(0, Number(e.target.value)));
                              const next = [...draftItems];
                              next[idx] = { ...next[idx], nilai_diterima: clamped };
                              setDraftItems(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div className="text-[11px] text-[#334155]">
                  Ditagihkan: <strong className="font-ledger text-[#0F172A]">
                    {formatRp(draftItems.reduce((a, it) => a + Number(it.simpanan_pokok || 0) + Number(it.simpanan_wajib || 0) + Number(it.angsuran_pinjaman || 0), 0))}
                  </strong>
                  {' '}(Simpanan: {formatRp(draftItems.reduce((a, it) => a + Number(it.simpanan_pokok || 0) + Number(it.simpanan_wajib || 0), 0))},
                  {' '}Angsuran: {formatRp(draftItems.reduce((a, it) => a + Number(it.angsuran_pinjaman || 0), 0))})
                  {' '}• Diterima: <strong className="font-ledger text-[#1E3A8A]">
                    {formatRp(draftItems.reduce((a, it) => a + Number(it.nilai_diterima || 0), 0))}
                  </strong>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDraftItems([])} className="rounded border border-[#CBD5E1] bg-white px-4 py-2 font-semibold">Batal</button>
                  <button type="button" disabled={busyBatch} onClick={handleCreateBatch} className="rounded bg-[#1E3A8A] px-5 py-2 font-semibold text-white hover:bg-[#1E40AF]">
                    {busyBatch ? 'Menyimpan...' : 'Simpan Batch [I-2]'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {batches.map((b) => {
              const bDetails = (b.details as Array<Record<string, unknown>>) || [];
              const sumSimp = bDetails.reduce((a, d) => a + Number(d.simpanan_pokok || 0) + Number(d.simpanan_wajib || 0), 0);
              const sumAng = bDetails.reduce((a, d) => a + Number(d.angsuran_pinjaman || 0), 0);
              const sumTerima = bDetails.reduce((a, d) => a + Number(d.nilai_diterima || 0), 0);
              return (
                <div key={String(b.id_batch)} className="rounded-md border border-[#CBD5E1] p-3 flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <span className="font-ledger font-bold text-[#1E3A8A]">{String(b.no_daftar)}</span> • Periode {String(b.periode)} • Status: <strong>{String(b.status_batch)}</strong>
                    <div className="text-[11px] text-[#64748B]">
                      Ditagihkan — Simpanan: {formatRp(sumSimp)} • Angsuran: {formatRp(sumAng)} • Diterima: <strong>{formatRp(sumTerima)}</strong>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {b.status_batch === 'Menunggu' && (
                      <>
                        <button onClick={() => handleVerifyBatch(Number(b.id_batch), 'Diverifikasi')} className="rounded bg-[#1E3A8A] px-3 py-1.5 font-semibold text-white hover:bg-[#1E40AF]">Verifikasi &amp; Catat Kas</button>
                        <button onClick={() => handleVerifyBatch(Number(b.id_batch), 'Ditolak')} className="rounded bg-[#991B1B] px-3 py-1.5 font-semibold text-white">Tolak</button>
                      </>
                    )}
                    <button onClick={() => openDoc('O-2')} className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-3 py-1.5 font-semibold hover:bg-[#EFF4FA]">
                      <FileText className="h-3.5 w-3.5" /> [O-2]
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Riwayat transaksi_simpanan */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Riwayat Transaksi Simpanan</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Transaksi</th>
                <th className="px-3 py-2.5">Tanggal</th>
                <th className="px-3 py-2.5">Anggota</th>
                <th className="px-3 py-2.5">Jenis / Ref.</th>
                <th className="px-3 py-2.5 text-right">Nominal</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Bukti</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {history.map((s) => (
                <tr key={String(s.id_transaksi)} data-ref={String(s.no_transaksi)} className={highlightedRef === String(s.no_transaksi) ? 'bg-amber-50' : 'hover:bg-[#F8FAFC]'}>
                  <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">
                    {String(s.no_transaksi)}
                    {s.no_kas ? <div className="text-[10px] text-[#64748B]">Kas: {String(s.no_kas)}</div> : null}
                  </td>
                  <td className="px-3 py-2 font-ledger">{formatDateID(String(s.tgl_transaksi))}</td>
                  <td className="px-3 py-2">{String(s.no_anggota)} - {String(s.nama_lengkap)}</td>
                  <td className="px-3 py-2">
                    <div>{String(s.jenis_transaksi)} {String(s.jenis_simpanan)} ({String(s.cara_bayar)})</div>
                    {(s.bank_asal || s.no_referensi) ? (
                      <div className="text-[11px] text-[#64748B]">{String(s.bank_asal || '-')} • Ref: {String(s.no_referensi || '-')}</div>
                    ) : null}
                  </td>
                  <td className={`px-3 py-2 text-right font-ledger font-semibold ${s.jenis_transaksi === 'Setoran' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {s.jenis_transaksi === 'Setoran' ? '+' : '-'}{formatRp(Number(s.nominal))}
                  </td>
                  <td className="px-3 py-2 text-center font-semibold">{String(s.status_verifikasi)}</td>
                  <td className="px-3 py-2 text-center">
                    {s.status_verifikasi === 'Terverifikasi' && s.jenis_simpanan === 'Sukarela' && s.jenis_transaksi === 'Setoran' && (
                      <button onClick={() => openDoc('O-3', `?no_transaksi=${encodeURIComponent(String(s.no_transaksi))}`)} className="rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]">[O-3]</button>
                    )}
                    {s.status_verifikasi === 'Terverifikasi' && s.jenis_transaksi === 'Penarikan' && (
                      <button onClick={() => openDoc('O-6', `?no_transaksi=${encodeURIComponent(String(s.no_transaksi))}`)} className="rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]">[O-6]</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O-3'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
