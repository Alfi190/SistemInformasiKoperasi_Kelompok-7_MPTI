import React, { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, Printer, Save } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile, formatDateID, formatRp, todayLocalIso } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, NotificationFocus, PolicyConfig } from '../types';

interface LaporanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  focusTarget?: NotificationFocus | null;
}

const CATALOG: Array<{ code: string; label: string; roles: Array<AuthUser['role']> }> = [
  { code: 'O-1', label: 'Kartu dan Dokumen Keanggotaan', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-2', label: 'Bukti Potongan Simpanan Pokok dan Wajib', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-3', label: 'Kuitansi Simpanan Sukarela', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-4', label: 'Surat Keputusan Pinjaman', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-5', label: 'Kuitansi Angsuran', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-6', label: 'Dana dan Bukti Penarikan Simpanan', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-7', label: 'Formulir Konfirmasi Perubahan Data', roles: ['Pengurus', 'Manajer', 'Anggota'] },
  { code: 'O-8', label: 'Laporan Operasional Koperasi (Simpanan, Pinjaman, Arus Kas)', roles: ['Pengurus', 'Manajer'] },
];

export const LaporanPage: React.FC<LaporanPageProps> = ({ user, policy, focusTarget }) => {
  const today = todayLocalIso();
  const [periodeAwal, setPeriodeAwal] = useState(`${today.slice(0, 4)}-01-01`);
  const [periodeAkhir, setPeriodeAkhir] = useState(today);
  const [selectedCode, setSelectedCode] = useState(user.role === 'Anggota' ? 'O-1' : 'O-8');
  const [snapshots, setSnapshots] = useState<Array<Record<string, unknown>>>([]);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  const visible = CATALOG.filter((c) => c.roles.includes(user.role));

  const loadSnapshots = useCallback(() => {
    if (user.role === 'Anggota') return;
    apiFetch<{ laporan: Array<Record<string, unknown>> }>('/api/reports/o8/history')
      .then((res) => setSnapshots(res.laporan))
      .catch(() => {});
  }, [user.role]);

  useEffect(() => {
    loadSnapshots();
    const onRt = () => loadSnapshots();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, [loadSnapshots]);

  useEffect(() => {
    if (!focusTarget?.referensiId) return;
    setHighlightedRef(focusTarget.referensiId);
    const t = window.setTimeout(() => {
      document.querySelector(`[data-ref="${CSS.escape(focusTarget.referensiId!)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 250);
    return () => window.clearTimeout(t);
  }, [focusTarget?.nonce]);

  const openSnapshot = async (idLaporan: number) => {
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/o8/${idLaporan}`);
      setDocModal({ code: 'O-8', payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const openReport = async (code: string) => {
    try {
      const q = new URLSearchParams({ periode_awal: periodeAwal, periode_akhir: periodeAkhir });
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/${code}?${q.toString()}`);
      setDocModal({ code, payload });
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleExcel = async (code: string) => {
    try {
      const q = new URLSearchParams({ code, periode_awal: periodeAwal, periode_akhir: periodeAkhir });
      await downloadAuthenticatedFile(`/api/reports/export/excel?${q.toString()}`, `Laporan_${code}_Koperasi_PT_ABC.xlsx`);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleSaveO8 = async () => {
    try {
      const res = await apiFetch<{ message: string }>('/api/reports/o8/simpan', {
        method: 'POST',
        body: JSON.stringify({ periode_awal: periodeAwal, periode_akhir: periodeAkhir }),
      });
      showFeedbackPopup('ok', res.message);
      loadSnapshots();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handlePengesahan = async (id: number, status: 'Disahkan' | 'Perlu Perbaikan') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/reports/o8/${id}/pengesahan`, {
        method: 'POST',
        body: JSON.stringify({ status_pengesahan: status }),
      });
      showFeedbackPopup('ok', res.message);
      loadSnapshots();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-base sm:text-lg font-bold">Modul Pelaporan &amp; Snapshot [O-1 s.d. O-8]</h1>
        <span className="font-ledger text-xs text-[#DBEAFE]">Peran: {user.role}</span>
      </div>

      <div className="rounded-lg border border-[#CBD5E1] bg-white p-5 flex flex-wrap items-end gap-3 text-xs">
        <div>
          <label className="font-semibold block mb-1">Dokumen Output</label>
          <select className="input-editable w-72" value={selectedCode} onChange={(e) => setSelectedCode(e.target.value)}>
            {visible.map((v) => (
              <option key={v.code} value={v.code}>[{v.code}] {v.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="font-semibold block mb-1">Periode Awal</label>
          <input type="date" className="input-editable font-ledger" value={periodeAwal} onChange={(e) => setPeriodeAwal(e.target.value)} />
        </div>
        <div>
          <label className="font-semibold block mb-1">Periode Akhir</label>
          <input type="date" className="input-editable font-ledger" value={periodeAkhir} onChange={(e) => setPeriodeAkhir(e.target.value)} />
        </div>
        <button onClick={() => openReport(selectedCode)} className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A8A] px-4 py-2.5 font-semibold text-white hover:bg-[#1E40AF]">
          <Printer className="h-4 w-4" /> Lihat / PDF
        </button>
        <button onClick={() => handleExcel(selectedCode)} className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 font-semibold hover:bg-[#EFF4FA]">
          <FileSpreadsheet className="h-4 w-4 text-[#0369A1]" /> Ekspor Excel
        </button>
        {user.role === 'Pengurus' && (
          <button onClick={handleSaveO8} className="inline-flex items-center gap-1.5 rounded-md bg-[#0369A1] px-4 py-2.5 font-semibold text-white hover:bg-[#075985]">
            <Save className="h-4 w-4" /> Simpan Snapshot [O-8]
          </button>
        )}
      </div>

      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] mb-3">Katalog Dokumen Output Resmi</h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-4 py-2.5">Kode</th>
                <th className="px-4 py-2.5">Nama Dokumen</th>
                <th className="px-4 py-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {visible.map((row) => (
                <tr key={row.code} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-2.5 font-ledger font-bold text-[#1E3A8A]">[{row.code}]</td>
                  <td className="px-4 py-2.5 font-medium">{row.label}</td>
                  <td className="px-4 py-2.5 text-center space-x-2">
                    <button onClick={() => openReport(row.code)} className="rounded border border-[#CBD5E1] px-3 py-1 font-semibold hover:bg-[#EFF4FA]">Lihat / PDF</button>
                    <button onClick={() => handleExcel(row.code)} className="rounded border border-[#CBD5E1] px-3 py-1 font-semibold hover:bg-[#EFF4FA]">Excel</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {user.role !== 'Anggota' && (
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
          <h2 className="text-sm font-bold text-[#0F172A] mb-3">Riwayat Snapshot Laporan Operasional [O-8]</h2>
          <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                  <th className="px-3 py-2.5">No. Laporan</th>
                  <th className="px-3 py-2.5">Periode</th>
                  <th className="px-3 py-2.5 text-right">Total Simpanan</th>
                  <th className="px-3 py-2.5 text-right">Saldo Kas</th>
                  <th className="px-3 py-2.5 text-center">Rekonsiliasi</th>
                  <th className="px-3 py-2.5 text-center">Pengesahan</th>
                  <th className="px-3 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {snapshots.length === 0 ? (
                  <tr><td colSpan={7} className="py-5 text-center text-[#64748B]">Belum ada snapshot laporan tersimpan.</td></tr>
                ) : (
                  snapshots.map((s) => (
                    <tr key={String(s.id_laporan)} data-ref={String(s.no_laporan)} className={highlightedRef === String(s.no_laporan) ? 'bg-amber-50' : ''}>
                      <td className="px-3 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(s.no_laporan)}</td>
                      <td className="px-3 py-2 font-ledger">{formatDateID(String(s.periode_awal))} s.d. {formatDateID(String(s.periode_akhir))}</td>
                      <td className="px-3 py-2 text-right font-ledger">{formatRp(Number(s.total_simpanan))}</td>
                      <td className="px-3 py-2 text-right font-ledger font-bold">{formatRp(Number(s.saldo_kas))}</td>
                      <td className="px-3 py-2 text-center font-semibold">{String(s.status_rekonsiliasi)}</td>
                      <td className="px-3 py-2 text-center font-semibold">{String(s.status_pengesahan)}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1">
                        <button onClick={() => openSnapshot(Number(s.id_laporan))} className="rounded border border-[#CBD5E1] px-2.5 py-1 font-semibold hover:bg-[#EFF4FA]">
                          Lihat / PDF
                        </button>
                        {user.role === 'Manajer' && (
                          <>
                            <button
                              onClick={() => handlePengesahan(Number(s.id_laporan), 'Disahkan')}
                              disabled={s.status_rekonsiliasi !== 'Seimbang'}
                              className="rounded bg-[#1E3A8A] px-2.5 py-1 text-white font-semibold disabled:opacity-40"
                            >
                              Sahkan
                            </button>
                            <button onClick={() => handlePengesahan(Number(s.id_laporan), 'Perlu Perbaikan')} className="rounded bg-[#0369A1] px-2.5 py-1 text-white font-semibold">
                              Perlu Perbaikan
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O-8'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
