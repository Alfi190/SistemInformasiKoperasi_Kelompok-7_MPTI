import React, { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Printer, Wallet } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile, formatDateID, formatPlafonLabel, formatRp } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, CooperativeSummary, MemberBalance, PolicyConfig } from '../types';

interface SaldoResponse {
  no_laporan_saldo: string;
  tanggal_rekap: string;
  anggota_balances: MemberBalance[];
  koperasi_summary: CooperativeSummary | null;
}

interface SaldoKoperasiPageProps {
  user: AuthUser;
  policy: PolicyConfig;
}

export const SaldoKoperasiPage: React.FC<SaldoKoperasiPageProps> = ({ user, policy }) => {
  const [data, setData] = useState<SaldoResponse | null>(null);
  const [kodeDept, setKodeDept] = useState('ALL');
  const [depts, setDepts] = useState<Array<{ kode_dept: string; nama_dept: string }>>([]);
  const [docPayload, setDocPayload] = useState<Record<string, unknown> | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  const loadSaldo = (dept = kodeDept) => {
    const reqId = ++reqIdRef.current;
    apiFetch<SaldoResponse>(`/api/saldo?kode_dept=${encodeURIComponent(dept)}`)
      .then((res) => {
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        setErrorMsg(null);
        setData(res);
      })
      .catch((err: Error) => {
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        setErrorMsg(err.message);
      });
  };

  useEffect(() => {
    mountedRef.current = true;
    apiFetch<{ departemen: Array<{ kode_dept: string; nama_dept: string }> }>('/api/departemen')
      .then((res) => {
        if (mountedRef.current) setDepts(res.departemen);
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadSaldo(kodeDept);
  }, [kodeDept]);

  useEffect(() => {
    if (errorMsg) showFeedbackPopup('err', errorMsg);
  }, [errorMsg]);

  const handleOpenO4 = async () => {
    setErrorMsg(null);
    try {
      const payload = await apiFetch<Record<string, unknown>>(`/api/reports/data/O4?kode_dept=${encodeURIComponent(kodeDept)}`);
      setDocPayload(payload);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleExportExcel = async () => {
    setErrorMsg(null);
    try {
      await downloadAuthenticatedFile(
        `/api/reports/export/excel?code=O4&kode_dept=${encodeURIComponent(kodeDept)}`,
        'Laporan_O4_Koperasi_PT_ABC.xlsx'
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  if (!data) {
    if (errorMsg) {
      return (
        <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#991B1B]">
          <p className="font-bold">Gagal memuat posisi buku kas &amp; saldo anggota</p>
          <p className="mt-1 text-xs">{errorMsg}</p>
        </div>
      );
    }
    return (
      <div role="status" className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#475569]">
        <p className="font-semibold text-[#0F172A]">Menghitung posisi buku kas &amp; saldo anggota...</p>
        <p className="mt-1 text-xs">Mengagregasi simpanan terverifikasi, cicilan lunas, dan pencairan pinjaman.</p>
      </div>
    );
  }

  const totalSp = data.anggota_balances.reduce((s, m) => s + m.simpok, 0);
  const totalSw = data.anggota_balances.reduce((s, m) => s + m.tot_simwaj, 0);
  const totalSs = data.anggota_balances.reduce((s, m) => s + m.tot_simsuk, 0);
  const totalSimp = data.anggota_balances.reduce((s, m) => s + m.saldo_simpanan, 0);
  const totalSisaPj = data.anggota_balances.reduce((s, m) => s + m.sisa_pinjaman, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#CBD5E1] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A] flex items-center gap-2">
            <Wallet className="h-5 w-5 text-[#1E3A8A]" />
            {user.role === 'Anggota'
              ? 'Laporan Saldo Simpanan & Pinjaman Saya [O4]'
              : 'Laporan Saldo Anggota & Saldo Koperasi [O4]'}
          </h1>
          <p className="text-xs text-[#334155] mt-1">
            No. Laporan: <strong className="font-ledger text-[#0F172A]">{data.no_laporan_saldo}</strong> &bull; Tanggal Rekap:{' '}
            <strong className="font-ledger text-[#0F172A]">{formatDateID(data.tanggal_rekap)}</strong> (dihitung real-time dari transaksi)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role !== 'Anggota' && (
            <select
              className="input-editable w-auto"
              value={kodeDept}
              onChange={(e) => setKodeDept(e.target.value)}
            >
              <option value="ALL">Departemen: Semua</option>
              {depts.map((d) => (
                <option key={d.kode_dept} value={d.kode_dept}>
                  {d.nama_dept}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={handleOpenO4}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A8A] px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
          >
            <Printer className="h-4 w-4" /> Cetak PDF [O4]
          </button>
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-4 py-2 min-h-[42px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#0369A1]" /> Ekspor Excel
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#991B1B]">
          {errorMsg}
        </div>
      )}

      {/* B. Ringkasan Posisi Saldo Kas Koperasi (One Focal Point + 3 Komponen Buku Kas) */}
      {data.koperasi_summary && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-ledger text-xs font-semibold uppercase tracking-wide text-[#475569]">
                B. Saldo Kas Koperasi Tersedia (Terpisah dari Simpanan &amp; Piutang)
              </div>
              <div className="mt-1.5 font-ledger text-3xl font-bold text-[#1E3A8A]">
                {formatRp(data.koperasi_summary.saldo_kas_koperasi)}
              </div>
            </div>
            <div className="text-xs text-[#475569] font-ledger">
              Total Simpanan + Cicilan Lunas - Pinjaman Dicairkan
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
              <div className="text-xs font-medium text-[#334155]">Total Simpanan (SP + SW + SS)</div>
              <div className="mt-1 font-ledger text-lg font-bold text-[#0F172A]">{formatRp(data.koperasi_summary.total_simpanan)}</div>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
              <div className="text-xs font-medium text-[#334155]">Total Cicilan Masuk (Lunas)</div>
              <div className="mt-1 font-ledger text-lg font-bold text-[#1E3A8A]">{formatRp(data.koperasi_summary.total_cicilan_masuk)}</div>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
              <div className="text-xs font-medium text-[#334155]">Total Pinjaman Dicairkan</div>
              <div className="mt-1 font-ledger text-lg font-bold text-[#0369A1]">{formatRp(data.koperasi_summary.total_pinjaman_dicairkan)}</div>
            </div>
          </div>
        </div>
      )}

      {/* A. Posisi Saldo Simpanan & Sisa Pinjaman Anggota */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wide mb-4">
          {user.role === 'Anggota'
            ? 'Posisi Saldo Simpanan & Sisa Pinjaman Pribadi'
            : 'A. Posisi Saldo Simpanan & Sisa Pinjaman Anggota (Dipisahkan)'}
        </h2>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-bold text-[#0F172A]">
                <th className="px-3 py-2.5">No. Anggota</th>
                <th className="px-3 py-2.5">Nama Anggota</th>
                <th className="px-3 py-2.5">Departemen</th>
                <th className="px-3 py-2.5 text-right">Simp. Pokok</th>
                <th className="px-3 py-2.5 text-right">Simp. Wajib</th>
                <th className="px-3 py-2.5 text-right">Simp. Sukarela</th>
                <th className="px-3 py-2.5 text-right">Total Simpanan</th>
                <th className="px-3 py-2.5 text-right">Plafon Maks ({formatPlafonLabel(policy.plafon_persen)})</th>
                <th className="px-3 py-2.5 text-right">Sisa Pinjaman</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {data.anggota_balances.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-[#475569]">
                    Belum ada anggota terdaftar pada filter ini. Daftarkan anggota melalui menu Data Anggota [I1] terlebih dahulu.
                  </td>
                </tr>
              ) : (
                data.anggota_balances.map((m) => (
                  <tr key={m.no_anggota} className="hover:bg-[#F8FAFC]">
                    <td className="px-3 py-2.5 font-ledger font-semibold text-[#1E3A8A]">{m.no_anggota}</td>
                    <td className="px-3 py-2.5 font-medium text-[#0F172A]">{m.nama}</td>
                    <td className="px-3 py-2.5 text-[#475569]">{m.nama_dept}</td>
                    <td className="px-3 py-2.5 text-right font-ledger">{formatRp(m.simpok)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger">{formatRp(m.tot_simwaj)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger">{formatRp(m.tot_simsuk)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger font-bold text-[#1E3A8A]">{formatRp(m.saldo_simpanan)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger text-[#0F172A]">{formatRp(m.plafon_maksimal)}</td>
                    <td className="px-3 py-2.5 text-right font-ledger font-semibold text-[#0369A1]">{formatRp(m.sisa_pinjaman)}</td>
                  </tr>
                ))
              )}
            </tbody>
            {user.role !== 'Anggota' && (
              <tfoot>
                <tr className="border-t-2 border-[#94A3B8] bg-[#EFF4FA] font-bold text-[#0F172A]">
                  <td colSpan={3} className="px-3 py-2.5">TOTAL KESELURUHAN</td>
                  <td className="px-3 py-2.5 text-right font-ledger">{formatRp(totalSp)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger">{formatRp(totalSw)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger">{formatRp(totalSs)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger text-[#1E3A8A]">{formatRp(totalSimp)}</td>
                  <td className="px-3 py-2.5 text-right font-ledger">-</td>
                  <td className="px-3 py-2.5 text-right font-ledger text-[#0369A1]">{formatRp(totalSisaPj)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docPayload)}
        code="O4"
        payload={docPayload}
        policy={policy}
        onClose={() => setDocPayload(null)}
      />
    </div>
  );
};
