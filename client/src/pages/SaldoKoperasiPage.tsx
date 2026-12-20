import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, PlusCircle, Paperclip, Upload } from 'lucide-react';
import { apiFetch, formatDateID, formatRp, openAuthenticatedAttachment, todayLocalIso } from '../lib/api';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, CashSummary, MemberBalance, PolicyConfig } from '../types';

interface SaldoKoperasiPageProps {
  user: AuthUser;
  policy: PolicyConfig;
}

export const SaldoKoperasiPage: React.FC<SaldoKoperasiPageProps> = ({ user, policy }) => {
  const [balances, setBalances] = useState<MemberBalance[]>([]);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);
  const [kasRows, setKasRows] = useState<Array<Record<string, unknown>>>([]);

  // Add operational cash entry
  const [tgl, setTgl] = useState(todayLocalIso());
  const [jenis, setJenis] = useState<'Penerimaan' | 'Pengeluaran'>('Penerimaan');
  const [kategori, setKategori] = useState('');
  const [nominal, setNominal] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [buktiFile, setBuktiFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const idemRef = useRef<string>(`KAS-${user.id_user}-${Date.now()}`);

  const load = () => {
    apiFetch<{ anggota_balances: MemberBalance[]; cash_summary: CashSummary | null }>('/api/saldo')
      .then((res) => {
        setBalances(res.anggota_balances);
        setCashSummary(res.cash_summary);
      })
      .catch(() => {});

    if (user.role !== 'Anggota') {
      apiFetch<{ transaksi: Array<Record<string, unknown>> }>('/api/kas')
        .then((res) => setKasRows(res.transaksi))
        .catch(() => {});
    }
  };

  useEffect(() => {
    load();
    const onRt = () => load();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [user.role]);

  const handleAddKas = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('tgl_transaksi', tgl);
      fd.append('jenis_transaksi', jenis);
      fd.append('kategori', kategori.trim());
      fd.append('nominal', nominal);
      fd.append('keterangan', keterangan.trim());
      fd.append('idempotency_key', idemRef.current);
      if (buktiFile) fd.append('bukti_transaksi', buktiFile);
      const res = await apiFetch<{ message: string }>('/api/kas', { method: 'POST', body: fd });
      showFeedbackPopup('ok', res.message);
      setKategori('');
      setNominal('');
      setKeterangan('');
      setBuktiFile(null);
      idemRef.current = `KAS-${user.id_user}-${Date.now()}`;
      if (fileRef.current) fileRef.current.value = '';
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleKoreksi = async (idKas: number, noTx: string) => {
    const alasan = window.prompt(`Masukkan alasan transaksi pembalik / koreksi untuk ${noTx}:`);
    if (!alasan?.trim()) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/kas/${idKas}/koreksi`, {
        method: 'POST',
        body: JSON.stringify({ keterangan: alasan.trim() }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">
          {user.role === 'Anggota' ? 'Saldo Simpanan & Plafon Saya' : 'Posisi Saldo Simpanan & Buku Kas Koperasi'}
        </h1>
        <span className="font-ledger text-xs text-[#DBEAFE]">Plafon Pinjaman: {policy.plafon_persen}% Saldo Simpanan</span>
      </div>

      {cashSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
            <div className="text-xs text-[#475569] font-semibold">Total Penerimaan Kas Terverifikasi</div>
            <div className="font-ledger text-lg font-bold text-emerald-700 mt-1">{formatRp(cashSummary.total_penerimaan)}</div>
          </div>
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
            <div className="text-xs text-[#475569] font-semibold">Total Pengeluaran Kas Sah</div>
            <div className="font-ledger text-lg font-bold text-red-700 mt-1">{formatRp(cashSummary.total_pengeluaran)}</div>
          </div>
          <div className="rounded-lg border-2 border-[#1E3A8A] bg-[#EFF6FF] p-4">
            <div className="text-xs text-[#1E3A8A] font-bold">Saldo Kas Tersedia (Terpisah dari Simpanan)</div>
            <div className="font-ledger text-xl font-bold text-[#1E3A8A] mt-1">{formatRp(cashSummary.saldo_kas)}</div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Saldo Simpanan &amp; Plafon Pinjaman per Anggota</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">No. Anggota</th>
                <th className="px-3 py-2.5">Nama Lengkap</th>
                <th className="px-3 py-2.5 text-right">Pokok</th>
                <th className="px-3 py-2.5 text-right">Wajib</th>
                <th className="px-3 py-2.5 text-right">Sukarela</th>
                <th className="px-3 py-2.5 text-right">Total Simpanan</th>
                <th className="px-3 py-2.5 text-right">Plafon ({policy.plafon_persen}%)</th>
                <th className="px-3 py-2.5 text-right">Sisa Pokok Pinjaman</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {balances.map((b) => (
                <tr key={b.id_anggota} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{b.no_anggota}</td>
                  <td className="px-3 py-2 font-medium">{b.nama_lengkap}</td>
                  <td className="px-3 py-2 text-right font-ledger">{formatRp(b.simpanan_pokok)}</td>
                  <td className="px-3 py-2 text-right font-ledger">{formatRp(b.simpanan_wajib)}</td>
                  <td className="px-3 py-2 text-right font-ledger">{formatRp(b.simpanan_sukarela)}</td>
                  <td className="px-3 py-2 text-right font-ledger font-bold text-[#1E3A8A]">{formatRp(b.saldo_simpanan)}</td>
                  <td className="px-3 py-2 text-right font-ledger text-[#0369A1]">{formatRp(b.plafon_maksimal)}</td>
                  <td className="px-3 py-2 text-right font-ledger">{formatRp(b.sisa_pokok_pinjaman)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {user.role === 'Pengurus' && (
        <form onSubmit={handleAddKas} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#1E3A8A] flex items-center gap-1.5">
            <PlusCircle className="h-4 w-4" /> Catat Transaksi Kas Operasional
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input type="date" className="input-editable" value={tgl} onChange={(e) => setTgl(e.target.value)} required />
            <select className="input-editable" value={jenis} onChange={(e) => setJenis(e.target.value as 'Penerimaan' | 'Pengeluaran')}>
              <option value="Penerimaan">Penerimaan</option>
              <option value="Pengeluaran">Pengeluaran</option>
            </select>
            <input className="input-editable" placeholder="Kategori (mis: ATK, Modal)" value={kategori} onChange={(e) => setKategori(e.target.value)} required />
            <input type="number" min={1} className="input-editable font-ledger" placeholder="Nominal (Rp)" value={nominal} onChange={(e) => setNominal(e.target.value)} required />
            <button type="submit" disabled={busy} className="rounded-md bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50">
              {busy ? 'Menyimpan...' : 'Catat Kas'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="input-editable sm:col-span-2" placeholder="Keterangan transaksi kas operasional" value={keterangan} onChange={(e) => setKeterangan(e.target.value)} />
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#CBD5E1] px-3 py-2 text-[#475569]">
              <span className="truncate">{buktiFile ? buktiFile.name : 'Bukti Transaksi (opsional)'}</span>
              <Upload className="h-3.5 w-3.5" />
              <input ref={fileRef} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setBuktiFile(e.target.files?.[0] || null)} />
            </label>
          </div>
        </form>
      )}

      {user.role !== 'Anggota' && (
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
          <h2 className="text-sm font-bold text-[#0F172A] mb-3">Buku Transaksi Kas</h2>
          <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                  <th className="px-3 py-2.5">No. Transaksi</th>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Jenis</th>
                  <th className="px-3 py-2.5">Kategori / Keterangan</th>
                  <th className="px-3 py-2.5 text-right">Nominal</th>
                  <th className="px-3 py-2.5">Petugas</th>
                  <th className="px-3 py-2.5 text-center">Bukti / Koreksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {kasRows.map((k) => {
                  const canReverse = !k.id_transaksi_asal && !Number(k.sudah_dibalik) && !Number(k.terhubung_modul);
                  return (
                    <tr key={String(k.id_transaksi_kas)} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">
                        {String(k.no_transaksi)}
                        {k.id_transaksi_asal ? <span className="ml-1 text-[10px] text-amber-700">(Pembalik)</span> : null}
                        {Number(k.sudah_dibalik) ? <span className="ml-1 text-[10px] text-slate-500">(Sudah Dibalik)</span> : null}
                      </td>
                      <td className="px-3 py-2 font-ledger">{formatDateID(String(k.tgl_transaksi))}</td>
                      <td className="px-3 py-2">{String(k.jenis_transaksi)}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold">{String(k.kategori)}</div>
                        <div className="text-[#64748B]">{String(k.keterangan || '-')}</div>
                      </td>
                      <td className={`px-3 py-2 text-right font-ledger font-bold ${k.jenis_transaksi === 'Penerimaan' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {k.jenis_transaksi === 'Penerimaan' ? '+' : '-'}{formatRp(Number(k.nominal))}
                      </td>
                      <td className="px-3 py-2">{String(k.petugas)}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1">
                        {Boolean(k.bukti_transaksi) && (
                          <button
                            onClick={() => openAuthenticatedAttachment(String(k.bukti_transaksi)).catch((err) => showFeedbackPopup('err', (err as Error).message))}
                            className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]"
                          >
                            <Paperclip className="h-3 w-3" /> Bukti
                          </button>
                        )}
                        {canReverse && (
                          <button
                            onClick={() => handleKoreksi(Number(k.id_transaksi_kas), String(k.no_transaksi))}
                            className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold hover:bg-[#EFF4FA]"
                          >
                            <RotateCcw className="h-3 w-3" /> Balik
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
