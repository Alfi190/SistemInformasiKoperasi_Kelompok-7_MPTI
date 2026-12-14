import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Printer } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile, getCurrentPeriode } from '../lib/api';
import { DocumentModal } from '../components/DocumentModal';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, PolicyConfig } from '../types';

interface ReportCatalogItem {
  code: string;
  label: string;
  hakAkses: string;
  periodeLabel: string;
  media: string;
  roles: Array<AuthUser['role']>;
}

const REPORT_CATALOG: ReportCatalogItem[] = [
  { code: 'O1', label: 'Kartu Keanggotaan Aktif & Daftar Anggota Koperasi', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Daftar / Bln', media: 'DB Digital (N)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O2', label: 'Bukti Potongan Simpanan Pokok & Simpanan Wajib', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Per Periode / Tx', media: 'DB Digital (D)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O3', label: 'Kuitansi Simpanan Sukarela Anggota', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Per Transaksi', media: 'DB Digital (D)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O2-O3', label: 'Gabungan Simpanan Pokok-Wajib & Sukarela', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Per Transaksi', media: 'DB Digital (D)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O4', label: 'Laporan Saldo Anggota & Laporan Saldo Koperasi', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Real-Time', media: 'DB Digital', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O5', label: 'Surat Persetujuan & Bukti Pencairan Pinjaman', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Pencairan', media: 'DB Digital (N)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O6', label: 'Bukti Potongan Gaji / Pemberitahuan Tertunda', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Bulanan (PG)', media: 'DB Digital (D)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O7', label: 'Kuitansi Pembayaran Cicilan & Sisa Pinjaman', hakAkses: 'Anggota / Petugas / Pimpinan', periodeLabel: 'Per Cicilan', media: 'DB Digital (N)', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O8', label: 'Laporan Pinjaman & Cicilan Anggota (Individu)', hakAkses: 'Anggota Terkait / Petugas / Pimpinan', periodeLabel: 'Per Periode', media: 'DB Digital', roles: ['Petugas', 'Pimpinan', 'Anggota'] },
  { code: 'O9', label: 'Laporan Operasional & Rekapitulasi Koperasi', hakAkses: 'Pimpinan', periodeLabel: 'Bulanan', media: 'DB Digital', roles: ['Pimpinan'] },
  { code: 'AUDIT', label: 'Riwayat Perubahan Saldo & Log Antarsistem (HR/Gaji)', hakAkses: 'Pimpinan', periodeLabel: 'Real-Time', media: 'Audit Trail', roles: ['Pimpinan'] },
];

interface LaporanPageProps {
  user: AuthUser;
  policy: PolicyConfig;
}

export const LaporanPage: React.FC<LaporanPageProps> = ({ user, policy }) => {
  const visibleCatalog = REPORT_CATALOG.filter((r) => r.roles.includes(user.role));
  const defaultCode = user.role === 'Pimpinan' ? 'O9' : 'O4';

  const [selectedCode, setSelectedCode] = useState(defaultCode);
  const [periode, setPeriode] = useState('');
  const [kodeDept, setKodeDept] = useState('ALL');
  const [filterAnggota, setFilterAnggota] = useState('ALL');
  const [depts, setDepts] = useState<Array<{ kode_dept: string; nama_dept: string }>>([]);
  const [members, setMembers] = useState<Array<{ no_anggota: string; nama: string }>>([]);
  const [docModal, setDocModal] = useState<{ code: string; payload: Record<string, unknown> } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [catatanO9, setCatatanO9] = useState('');
  const [savingO9, setSavingO9] = useState(false);

  useEffect(() => {
    apiFetch<{ departemen: Array<{ kode_dept: string; nama_dept: string }> }>('/api/departemen')
      .then((res) => setDepts(res.departemen))
      .catch(() => {});
    if (user.role !== 'Anggota') {
      apiFetch<{ anggota: Array<{ no_anggota: string; nama: string }> }>('/api/anggota')
        .then((res) => setMembers(res.anggota))
        .catch(() => {});
    }
  }, [user.role]);

  useEffect(() => {
    if (statusMsg) showFeedbackPopup('ok', statusMsg);
  }, [statusMsg]);

  useEffect(() => {
    if (errorMsg) showFeedbackPopup('err', errorMsg);
  }, [errorMsg]);

  const buildQuery = () => {
    const q = new URLSearchParams();
    const trimmedPeriode = periode.trim();
    if (trimmedPeriode) q.set('periode', trimmedPeriode);
    if (kodeDept && kodeDept !== 'ALL') q.set('kode_dept', kodeDept);
    if (filterAnggota && filterAnggota !== 'ALL') q.set('no_anggota', filterAnggota);
    return q;
  };

  const fetchReport = async (code: string) => {
    const q = buildQuery();
    return apiFetch<Record<string, unknown>>(`/api/reports/data/${encodeURIComponent(code)}?${q.toString()}`);
  };

  const handleLihat = async (code: string) => {
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const payload = await fetchReport(code);
      setDocModal({ code, payload });
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  };

  const handlePdf = async (code: string) => {
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const [payload, pdfMod] = await Promise.all([fetchReport(code), import('../lib/pdfGenerator')]);
      pdfMod.generateOfficialPdf(code, payload, policy);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  };

  const handleExportExcel = async () => {
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const q = buildQuery();
      q.set('code', selectedCode);
      await downloadAuthenticatedFile(`/api/reports/export/excel?${q.toString()}`, `Laporan_${selectedCode}_Koperasi_PT_ABC.xlsx`);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  };

  const handlePengesahanO9 = async (status: 'Disahkan' | 'Perlu Perbaikan') => {
    setStatusMsg(null);
    setErrorMsg(null);
    const trimmedCatatan = catatanO9.trim();
    if (status === 'Perlu Perbaikan' && !trimmedCatatan) {
      setErrorMsg('Catatan perbaikan wajib diisi saat menandai Laporan [O9] Perlu Perbaikan agar Petugas mengetahui bagian yang perlu diperbaiki.');
      return;
    }
    setSavingO9(true);
    try {
      const targetPeriode = periode.trim() || getCurrentPeriode();
      const res = await apiFetch<{ message: string }>('/api/reports/o9/pengesahan', {
        method: 'POST',
        body: JSON.stringify({
          periode_laporan: targetPeriode,
          status_pengesahan: status,
          catatan: trimmedCatatan || undefined,
        }),
      });
      setStatusMsg(res.message);
      setCatatanO9('');
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setSavingO9(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Pelaporan Arsip Biru Institusional */}
      <div className="flex flex-wrap items-center justify-between rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white gap-2">
        <h1 className="text-base sm:text-lg font-bold tracking-wide">
          SI KOPERASI KARYAWAN PT ABC - MODUL PELAPORAN &amp; AUDIT TRAIL
        </h1>
        <span className="font-ledger text-xs text-[#DBEAFE]">Hak Akses: {user.role}</span>
      </div>

      {/* Filter Card */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-[#0F172A]">
          Filter &amp; Akses Laporan Digital Koperasi ({visibleCatalog.length} Output Tersedia untuk {user.role})
        </h2>

        <div className="flex flex-wrap items-center gap-3">
          <select
            className="input-editable w-full sm:w-80"
            value={selectedCode}
            onChange={(e) => setSelectedCode(e.target.value)}
          >
            {visibleCatalog.map((item) => (
              <option key={item.code} value={item.code}>
                Jenis Output: [{item.code}] {item.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            className="input-editable font-ledger w-40"
            placeholder="Semua / MM/YYYY"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
          />

          {user.role !== 'Anggota' && (
            <>
              <select
                className="input-editable w-44"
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

              <select
                className="input-editable w-56"
                value={filterAnggota}
                onChange={(e) => setFilterAnggota(e.target.value)}
              >
                <option value="ALL">Anggota: Semua</option>
                {members.map((m) => (
                  <option key={m.no_anggota} value={m.no_anggota}>
                    {m.no_anggota} - {m.nama}
                  </option>
                ))}
              </select>
            </>
          )}

          <button
            onClick={() => handlePdf(selectedCode)}
            className="inline-flex items-center gap-2 rounded-md bg-[#1E3A8A] px-5 py-2 min-h-[42px] text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
          >
            <Printer className="h-4 w-4" /> Cetak PDF
          </button>

          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-5 py-2 min-h-[42px] text-sm font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#0369A1]" /> Ekspor Excel
          </button>
        </div>

        {/* Pengesahan [O9] toolbar strictly for Pimpinan */}
        {user.role === 'Pimpinan' && (
          <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#0F172A]">
                <strong>Pengesahan Laporan Operasional [O9]</strong> (Periode {periode.trim() || getCurrentPeriode()}):
              </span>
              <span className="text-[11px] text-[#475569]">
                Catatan ikut tercatat di Audit Trail &amp; dikirim real-time ke notifikasi Petugas.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                maxLength={300}
                className="input-editable flex-1 min-w-[240px] bg-white text-xs"
                placeholder="Catatan pengesahan / rincian perbaikan (wajib diisi jika Perlu Perbaikan)"
                value={catatanO9}
                onChange={(e) => setCatatanO9(e.target.value)}
              />
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingO9}
                  onClick={() => handlePengesahanO9('Disahkan')}
                  className="rounded-md bg-[#1E3A8A] px-3.5 py-2 min-h-[40px] font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 disabled:opacity-60"
                >
                  Sahkan [O9]
                </button>
                <button
                  type="button"
                  disabled={savingO9}
                  onClick={() => handlePengesahanO9('Perlu Perbaikan')}
                  className="rounded-md bg-[#0369A1] px-3.5 py-2 min-h-[40px] font-semibold text-white hover:bg-[#075985] transition-colors duration-150 disabled:opacity-60"
                >
                  Tandai Perlu Perbaikan
                </button>
              </div>
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="flex items-center gap-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs font-medium text-[#1E3A8A]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div role="alert" className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#991B1B]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Daftar Dokumen Keluaran Table */}
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
        <h3 className="text-base font-bold text-[#0F172A] mb-4">
          Daftar Dokumen Keluaran, Laporan Operasional, Riwayat Saldo, dan Log Antarsistem
        </h3>
        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] text-[#0F172A] font-bold text-left border-b border-[#CBD5E1]">
                <th className="px-4 py-3">Kode</th>
                <th className="px-4 py-3">Nama Dokumen / Laporan</th>
                <th className="px-4 py-3">Hak Akses</th>
                <th className="px-4 py-3">Periode</th>
                <th className="px-4 py-3">Media / Arsip</th>
                <th className="px-4 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {visibleCatalog.map((row) => (
                <tr key={row.code} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-3 font-ledger font-bold text-[#1E3A8A]">[{row.code}]</td>
                  <td className="px-4 py-3 font-medium text-[#0F172A]">{row.label}</td>
                  <td className="px-4 py-3 text-[#475569]">{row.hakAkses}</td>
                  <td className="px-4 py-3 font-ledger text-[#475569]">{row.periodeLabel}</td>
                  <td className="px-4 py-3 text-[#475569]">{row.media}</td>
                  <td className="px-4 py-2.5 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        onClick={() => handleLihat(row.code)}
                        className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 min-h-[38px] font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                      >
                        Lihat
                      </button>
                      <button
                        onClick={() => handlePdf(row.code)}
                        className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 min-h-[38px] font-semibold text-[#0369A1] hover:bg-[#E0F2FE]"
                      >
                        {row.code === 'AUDIT' ? 'Log PDF' : 'PDF'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal
        open={Boolean(docModal)}
        code={docModal?.code || 'O9'}
        payload={docModal?.payload || null}
        policy={policy}
        onClose={() => setDocModal(null)}
      />
    </div>
  );
};
