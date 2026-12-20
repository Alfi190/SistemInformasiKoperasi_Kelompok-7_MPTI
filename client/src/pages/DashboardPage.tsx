import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import { ALLOWED_NAVS_BY_ROLE } from '../components/AppLayout';
import { apiFetch, formatDateID, formatRp } from '../lib/api';
import type { AuthUser, MemberBalance, NavKey, OperationalSummary, PolicyConfig } from '../types';

interface DashboardPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  onNavigate: (nav: NavKey) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ user, policy, onNavigate }) => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = () => {
    setLoadError(null);
    apiFetch<Record<string, unknown>>('/api/dashboard')
      .then(setData)
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.'));
  };

  useEffect(() => {
    load();
    const onRt = () => load();
    window.addEventListener('koperasi:realtime-update', onRt);
    return () => window.removeEventListener('koperasi:realtime-update', onRt);
  }, []);

  if (loadError) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-900 flex flex-wrap items-center justify-between gap-3">
        <span>{loadError}</span>
        <button onClick={load} className="rounded bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white">Coba Lagi</button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#475569]">
        Memuat ringkasan koperasi dari database gaji.db...
      </div>
    );
  }

  if (user.role === 'Anggota') {
    const bal = data.member_balance as MemberBalance | null;
    const loans = (data.loans as Array<Record<string, unknown>>) || [];
    const recentSimp = (data.recent_simpanan as Array<Record<string, unknown>>) || [];

    return (
      <div className="space-y-6">
        <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
          <div>
            <h1 className="text-lg font-bold">Dashboard Anggota — {user.nama}</h1>
            <p className="text-xs text-[#DBEAFE]">No. Anggota: {user.no_anggota || '-'} • NIP: {user.nip || '-'}</p>
          </div>
          <span className="font-ledger rounded-xs bg-[#172554] px-2.5 py-1 text-xs border border-[#60A5FA]">
            Plafon: {policy.plafon_persen}% Saldo Simpanan
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
            <div className="text-xs text-[#475569] font-semibold">Saldo Simpanan Terverifikasi</div>
            <div className="font-ledger text-xl font-bold text-[#1E3A8A] mt-1">{formatRp(bal?.saldo_simpanan)}</div>
            <div className="text-[11px] text-[#64748B] mt-1">
              P: {formatRp(bal?.simpanan_pokok)} • W: {formatRp(bal?.simpanan_wajib)} • S: {formatRp(bal?.simpanan_sukarela)}
            </div>
          </div>
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
            <div className="text-xs text-[#475569] font-semibold">Plafon Pinjaman ({policy.plafon_persen}%)</div>
            <div className="font-ledger text-xl font-bold text-[#0369A1] mt-1">{formatRp(bal?.plafon_maksimal)}</div>
            <div className="text-[11px] text-[#64748B] mt-1">Sisa plafon: {formatRp(bal?.sisa_plafon_tersedia)}</div>
          </div>
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
            <div className="text-xs text-[#475569] font-semibold">Sisa Pokok Pinjaman</div>
            <div className="font-ledger text-xl font-bold text-[#0F172A] mt-1">{formatRp(bal?.sisa_pokok_pinjaman)}</div>
            <div className="text-[11px] text-[#64748B] mt-1">{bal?.jumlah_pinjaman_aktif || 0} pinjaman aktif</div>
          </div>
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-4 flex flex-col justify-between">
            <div className="text-xs text-[#475569] font-semibold">Aksi Cepat</div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <button onClick={() => onNavigate('simpanan')} className="rounded bg-[#1E3A8A] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF]">Setor / Tarik</button>
              <button onClick={() => onNavigate('pinjaman')} className="rounded border border-[#CBD5E1] bg-[#EFF4FA] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#DBEAFE]">Ajukan Pinjaman</button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-lg border border-[#CBD5E1] bg-white p-5">
            <h2 className="text-sm font-bold mb-3">Pinjaman &amp; Status [O-4]</h2>
            {loans.length === 0 ? (
              <p className="text-xs text-[#64748B]">Belum ada pengajuan pinjaman.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {loans.map((l) => {
                  const lb = l.balance as { sisa_pokok: number; sisa_angsuran: number } | null;
                  return (
                    <div key={String(l.no_pinjaman)} className="rounded-md border border-[#CBD5E1] p-3 flex justify-between items-center">
                      <div>
                        <div className="font-ledger font-bold text-[#1E3A8A]">{String(l.no_pinjaman)}</div>
                        <div className="text-[#475569]">Keputusan: {String(l.keputusan)} • Pencairan: {String(l.status_pencairan)}</div>
                      </div>
                      <div className="text-right font-ledger">
                        <div className="font-bold">{formatRp(Number(l.jumlah_disetujui))}</div>
                        <div className="text-[11px] text-[#64748B]">Sisa: {formatRp(lb?.sisa_pokok)} ({lb?.sisa_angsuran || 0}x)</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#CBD5E1] bg-white p-5">
            <h2 className="text-sm font-bold mb-3">Transaksi Simpanan Terbaru</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left">
                    <th className="px-2 py-2">Tanggal</th>
                    <th className="px-2 py-2">Transaksi</th>
                    <th className="px-2 py-2 text-right">Nominal</th>
                    <th className="px-2 py-2 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF4FA]">
                  {recentSimp.map((s) => (
                    <tr key={String(s.no_transaksi)}>
                      <td className="px-2 py-2 font-ledger">{formatDateID(String(s.tgl_transaksi))}</td>
                      <td className="px-2 py-2">{String(s.jenis_transaksi)} {String(s.jenis_simpanan)}</td>
                      <td className="px-2 py-2 text-right font-ledger">{formatRp(Number(s.nominal))}</td>
                      <td className="px-2 py-2 text-center">{String(s.status_verifikasi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const summary = data.summary as OperationalSummary;
  const queues = data.queues as Record<string, number>;
  const recentKas = (data.recent_kas as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-2">
        <div>
          <h1 className="text-lg font-bold">Dashboard {user.role} — Koperasi PT ABC</h1>
          <p className="text-xs text-[#DBEAFE]">Ringkasan terpisah antara Saldo Simpanan Anggota, Piutang Pinjaman, dan Saldo Kas Koperasi</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-xs px-2.5 py-1 text-xs font-semibold ${
          summary.status_rekonsiliasi === 'Seimbang' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
        }`}>
          {summary.status_rekonsiliasi === 'Seimbang' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
          Rekonsiliasi: {summary.status_rekonsiliasi}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
          <div className="text-xs text-[#475569] font-semibold">Saldo Kas Koperasi (Terpisah)</div>
          <div className="font-ledger text-xl font-bold text-[#1E3A8A] mt-1">{formatRp(summary.saldo_kas)}</div>
          <div className="text-[11px] text-[#64748B] mt-1">Masuk: {formatRp(summary.total_penerimaan)} • Keluar: {formatRp(summary.total_pengeluaran)}</div>
        </div>
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
          <div className="text-xs text-[#475569] font-semibold">Total Simpanan Anggota (Kewajiban)</div>
          <div className="font-ledger text-xl font-bold text-[#0369A1] mt-1">{formatRp(summary.total_simpanan)}</div>
          <div className="text-[11px] text-[#64748B] mt-1">{summary.jml_anggota_aktif} anggota aktif</div>
        </div>
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
          <div className="text-xs text-[#475569] font-semibold">Piutang Pokok Beredar</div>
          <div className="font-ledger text-xl font-bold text-[#0F172A] mt-1">{formatRp(summary.piutang_akhir)}</div>
          <div className="text-[11px] text-[#64748B] mt-1">Dicairkan: {formatRp(summary.pinjaman_dicairkan_periode)}</div>
        </div>
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-4">
          <div className="text-xs text-[#475569] font-semibold">Status Angsuran</div>
          <div className="font-ledger text-xl font-bold text-[#0F172A] mt-1">{formatRp(summary.nilai_sisa_tagihan)}</div>
          <div className="text-[11px] text-[#64748B] mt-1">Tertunda: {summary.angsuran_tertunda} • Parsial: {summary.angsuran_parsial}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-lg border border-[#CBD5E1] bg-white p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-[#0F172A]">Antrean Pekerjaan</h2>
          {[
            { label: 'Pendaftaran Anggota Menunggu [I-1]', count: queues.pendaftaran_menunggu, nav: 'anggota' as NavKey },
            { label: 'Perubahan Data Menunggu [I-7]', count: queues.perubahan_data_menunggu, nav: 'anggota' as NavKey },
            { label: 'Setoran / Penarikan Menunggu [I-3/I-6]', count: queues.simpanan_menunggu, nav: 'simpanan' as NavKey },
            { label: 'Pengajuan Pinjaman Menunggu [I-4]', count: queues.pengajuan_pinjaman, nav: 'keputusan' as NavKey },
            { label: 'Pinjaman Siap Dicairkan [O-4]', count: queues.menunggu_pencairan, nav: 'keputusan' as NavKey },
            { label: 'Angsuran Menunggu Verifikasi [I-5]', count: queues.angsuran_menunggu, nav: 'cicilan' as NavKey },
            { label: 'Laporan [O-8] Belum Disahkan', count: queues.laporan_belum_sah, nav: 'laporan' as NavKey },
          ].map((q) => {
            const canOpen = ALLOWED_NAVS_BY_ROLE[user.role]?.includes(q.nav);
            return (
              <button
                key={q.label}
                type="button"
                disabled={!canOpen}
                onClick={() => canOpen && onNavigate(q.nav)}
                title={canOpen ? `Buka halaman ${q.nav}` : `Halaman ini dikelola oleh peran lain`}
                className={`w-full flex items-center justify-between rounded-md border px-3.5 py-2.5 text-xs ${
                  canOpen
                    ? 'border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#EFF6FF] hover:border-[#1E3A8A] cursor-pointer'
                    : 'border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B] cursor-not-allowed'
                }`}
              >
                <span className="font-medium text-left">{q.label}</span>
                <span className={`inline-flex items-center gap-1 font-ledger font-bold ${canOpen ? 'text-[#1E3A8A]' : 'text-[#64748B]'}`}>
                  {q.count} {canOpen ? <ArrowRight className="h-3.5 w-3.5" /> : <span className="text-[10px] font-normal">(Info)</span>}
                </span>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-7 rounded-lg border border-[#CBD5E1] bg-white p-5">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm font-bold text-[#0F172A]">Mutasi Buku Kas Terbaru</h2>
            <button onClick={() => onNavigate('saldo')} className="text-xs font-semibold text-[#1E3A8A] hover:underline">
              Lihat Semua
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left">
                  <th className="px-2.5 py-2">No. Kas</th>
                  <th className="px-2.5 py-2">Tanggal</th>
                  <th className="px-2.5 py-2">Kategori</th>
                  <th className="px-2.5 py-2">Jenis</th>
                  <th className="px-2.5 py-2 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF4FA]">
                {recentKas.map((k) => (
                  <tr key={String(k.no_transaksi)}>
                    <td className="px-2.5 py-2 font-ledger font-semibold text-[#1E3A8A]">{String(k.no_transaksi)}</td>
                    <td className="px-2.5 py-2 font-ledger">{formatDateID(String(k.tgl_transaksi))}</td>
                    <td className="px-2.5 py-2">{String(k.kategori)}</td>
                    <td className="px-2.5 py-2">{String(k.jenis_transaksi)}</td>
                    <td className={`px-2.5 py-2 text-right font-ledger font-semibold ${k.jenis_transaksi === 'Penerimaan' ? 'text-emerald-700' : 'text-red-700'}`}>
                      {k.jenis_transaksi === 'Penerimaan' ? '+' : '-'}{formatRp(Number(k.nominal))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
