import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, formatPlafonLabel, formatRp, formatRpCompact } from '../lib/api';
import type { CooperativeSummary, MemberBalance, NavKey, PolicyConfig, UserRole } from '../types';

interface DashboardData {
  role: UserRole;
  summary: CooperativeSummary | null;
  realisasi_potong_gaji_persen: number;
  pending_loans_count: number;
  delayed_installments_count: number;
  member_balance: MemberBalance | null;
  chart: Array<{ bulan: string; ym: string; simpanan: number; cicilan: number }>;
  recent_activities: Array<{
    id_log: number;
    aktivitas: string;
    waktu_aktivitas: string;
    keterangan: string;
    kategori: string;
    referensi_id: string | null;
  }>;
}

interface DashboardPageProps {
  policy: PolicyConfig;
  onNavigate: (nav: NavKey) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ policy, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadDashboard = () => {
      apiFetch<DashboardData>('/api/dashboard')
        .then((res) => {
          if (!active) return;
          setError(null);
          setData(res);
        })
        .catch((err: Error) => {
          if (!active) return;
          setError(err.message);
        });
    };

    loadDashboard();
    const onRealtime = () => loadDashboard();
    window.addEventListener('koperasi:realtime-update', onRealtime);
    return () => {
      active = false;
      window.removeEventListener('koperasi:realtime-update', onRealtime);
    };
  }, []);

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#991B1B]">
        <p className="font-bold">Gagal memuat ringkasan dashboard</p>
        <p className="mt-1 text-xs">{error}. Periksa koneksi server backend lalu muat ulang halaman.</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div role="status" className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#475569]">
        <p className="font-semibold text-[#0F172A]">Memuat ringkasan buku kas koperasi...</p>
        <p className="mt-1 text-xs">Data disaring otomatis sesuai hak akses akun Anda.</p>
      </div>
    );
  }

  const { role, summary, member_balance } = data;

  // =========================================================================
  // 1. TAMPILAN KHUSUS ANGGOTA (HANYA DATA PRIBADI, TANPA KAS GLOBAL)
  // =========================================================================
  if (role === 'Anggota' && member_balance) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#CBD5E1] pb-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">Dashboard Pribadi Anggota Koperasi</h1>
            <p className="text-sm text-[#334155] mt-0.5">
              Ringkasan saldo simpanan, status pengajuan pinjaman, dan realisasi cicilan pribadi Anda
            </p>
          </div>
          <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] px-4 py-2 text-right">
            <div className="text-xs font-medium text-[#334155]">Status Keanggotaan Saya [O1]</div>
            <div className="font-ledger text-base font-bold text-[#1E3A8A]">
              {member_balance.no_anggota} ({member_balance.status_anggota})
            </div>
          </div>
        </div>

        {(data.pending_loans_count > 0 || data.delayed_installments_count > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.pending_loans_count > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs text-[#1E3A8A]">
                <span>
                  Anda memiliki <strong>{data.pending_loans_count} pengajuan pinjaman [I4]</strong> yang sedang ditinjau Pimpinan.
                </span>
                <button
                  onClick={() => onNavigate('pinjaman')}
                  className="font-semibold underline hover:text-[#1E40AF] py-1 shrink-0"
                >
                  Tinjau Status Pinjaman
                </button>
              </div>
            )}
            {data.delayed_installments_count > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BAE6FD] bg-[#E0F2FE] px-4 py-3 text-xs text-[#075985]">
                <span>
                  Anda memiliki <strong>{data.delayed_installments_count} cicilan tertunda [O6]</strong> perlu pelunasan manual [I6].
                </span>
                <button
                  onClick={() => onNavigate('cicilan')}
                  className="font-semibold underline hover:text-[#0369A1] py-1 shrink-0"
                >
                  Bayar Cicilan Manual
                </button>
              </div>
            )}
          </div>
        )}

        {/* One Focal Point: Saldo Simpanan Pribadi */}
        <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="font-ledger text-xs font-semibold uppercase tracking-wide text-[#475569]">
              Total Saldo Simpanan Terverifikasi Saya
            </div>
            <div className="mt-2 font-ledger text-3xl sm:text-4xl font-bold text-[#1E3A8A]">
              {formatRp(member_balance.saldo_simpanan)}
            </div>
            <p className="mt-1.5 font-ledger text-xs text-[#475569]">
              SP {formatRpCompact(member_balance.simpok)} &bull; SW {formatRpCompact(member_balance.tot_simwaj)} &bull; SS{' '}
              {formatRpCompact(member_balance.tot_simsuk)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('simpanan')}
              className="rounded-md bg-[#1E3A8A] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
            >
              Setor Simpanan Sukarela [I3]
            </button>
            <button
              onClick={() => onNavigate('pinjaman')}
              className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
            >
              Ajukan Pinjaman [I4]
            </button>
          </div>
        </div>

        {/* 3 Metrik Pendukung Pribadi */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
            <div className="text-xs font-semibold text-[#334155]">Identitas &amp; Unit Kerja</div>
            <div className="mt-1.5 font-ledger text-xl font-bold text-[#0F172A]">{member_balance.no_anggota}</div>
            <div className="mt-1 text-xs text-[#334155]">
              {member_balance.nama_dept} &bull; {member_balance.status_anggota}
            </div>
          </div>

          <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
            <div className="text-xs font-semibold text-[#334155]">
              Sisa Pinjaman &amp; Plafon ({formatPlafonLabel(policy.plafon_persen)})
            </div>
            <div className="mt-1.5 font-ledger text-xl font-bold text-[#0369A1]">
              {formatRp(member_balance.sisa_pinjaman)}
            </div>
            <div className="mt-1 font-ledger text-xs text-[#334155]">
              Plafon Maks: {formatRp(member_balance.plafon_maksimal)}
            </div>
          </div>

          <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
            <div className="text-xs font-semibold text-[#334155]">Realisasi Cicilan Saya</div>
            <div className="mt-1.5 font-ledger text-xl font-bold text-[#0F172A]">
              {String(data.realisasi_potong_gaji_persen).replace('.', ',')}%
            </div>
            <div className="mt-1 text-xs text-[#334155]">Potong Gaji Pribadi Terkonfirmasi</div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 rounded-lg border border-[#CBD5E1] bg-white p-6">
            <h2 className="text-base font-bold text-[#0F172A] mb-4">
              Mutasi Simpanan &amp; Cicilan Pribadi (6 Bulan Terakhir)
            </h2>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.chart} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fill: '#334155', fontSize: 12 }} axisLine={{ stroke: '#CBD5E1' }} />
                  <YAxis
                    tick={{ fill: '#334155', fontSize: 11 }}
                    axisLine={false}
                    tickFormatter={(v: number) => (v >= 1000000 ? `${(v / 1000000).toFixed(0)}Jt` : `${v / 1000}rb`)}
                  />
                  <Tooltip formatter={(val: number) => formatRp(val)} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="simpanan" name="Simpanan Saya (SP/SW/SS)" fill="#1E3A8A" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="cicilan" name="Pembayaran Cicilan Saya" fill="#0284C7" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#0F172A]">Aktivitas Pribadi Terbaru</h2>
              <button
                onClick={() => onNavigate('laporan')}
                className="text-xs font-semibold text-[#1E3A8A] hover:underline py-1"
              >
                Dokumen Saya [O1-O8]
              </button>
            </div>
            <div className="divide-y divide-[#EFF4FA]">
              {data.recent_activities.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#475569]">
                  <p className="font-semibold text-[#0F172A]">Belum ada aktivitas transaksi pribadi Anda.</p>
                  <p className="mt-1">Catatan transaksi simpanan atau cicilan Anda akan tampil otomatis di sini.</p>
                </div>
              ) : (
                data.recent_activities.map((act) => (
                  <div key={act.id_log} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold text-[#0F172A]">{act.aktivitas}</div>
                      <div className="font-ledger text-[11px] font-medium text-[#0369A1] whitespace-nowrap">
                        {act.waktu_aktivitas.slice(5, 16)}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[#475569] line-clamp-2">{act.keterangan}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. TAMPILAN PETUGAS & PIMPINAN (FINANSIAL KOPERASI, DIBEDAKAN KEWENANGANNYA)
  // =========================================================================
  if (!summary) {
    return (
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#475569]">
        Data ringkasan tidak tersedia untuk peran akun Anda.
      </div>
    );
  }

  const isPimpinan = role === 'Pimpinan';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#CBD5E1] pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            {isPimpinan ? 'Dashboard Eksekutif & Pengawasan Pimpinan' : 'Dashboard Operasional Petugas Koperasi'}
          </h1>
          <p className="text-sm text-[#334155] mt-0.5">
            {isPimpinan
              ? 'Pengawasan likuiditas kas, keputusan persetujuan pinjaman [O5], pengesahan laporan [O9], dan Audit Trail'
              : 'Pengelolaan pendaftaran [I1], transaksi simpanan [I2/I3], pengajuan pinjaman [I4], dan cicilan potong gaji [I5/I6]'}
          </p>
        </div>
        <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] px-4 py-2 text-right">
          <div className="text-xs font-medium text-[#334155]">Realisasi Potong Gaji</div>
          <div className="font-ledger text-base font-bold text-[#1E3A8A]">
            {String(data.realisasi_potong_gaji_persen).replace('.', ',')}% Terkonfirmasi
          </div>
        </div>
      </div>

      {/* Alert Banners for Pending Decisions or Delayed Deductions */}
      {(data.pending_loans_count > 0 || data.delayed_installments_count > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.pending_loans_count > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs text-[#1E3A8A]">
              <span>
                Terdapat <strong>{data.pending_loans_count} permohonan pinjaman [I4]</strong> menunggu keputusan Pimpinan.
              </span>
              {isPimpinan ? (
                <button
                  onClick={() => onNavigate('keputusan')}
                  className="font-semibold underline hover:text-[#1E40AF] py-1 shrink-0"
                >
                  Buka Keputusan [O5]
                </button>
              ) : (
                <button
                  onClick={() => onNavigate('pinjaman')}
                  className="font-semibold underline hover:text-[#1E40AF] py-1 shrink-0"
                >
                  Pantau Pengajuan [I4]
                </button>
              )}
            </div>
          )}
          {data.delayed_installments_count > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BAE6FD] bg-[#E0F2FE] px-4 py-3 text-xs text-[#075985]">
              <span>
                Terdapat <strong>{data.delayed_installments_count} cicilan tertunda [O6]</strong> perlu tindak lanjut manual [I6].
              </span>
              {isPimpinan ? (
                <button
                  onClick={() => onNavigate('laporan')}
                  className="font-semibold underline hover:text-[#0369A1] py-1 shrink-0"
                >
                  Lihat Laporan [O6]
                </button>
              ) : (
                <button
                  onClick={() => onNavigate('cicilan')}
                  className="font-semibold underline hover:text-[#0369A1] py-1 shrink-0"
                >
                  Proses Cicilan Manual [I6]
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* One Focal Point: Saldo Kas Koperasi Tersedia */}
      <div className="rounded-lg border border-[#CBD5E1] border-t-4 border-t-[#1E3A8A] bg-white p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="font-ledger text-xs font-semibold uppercase tracking-wide text-[#475569]">
            Saldo Kas Koperasi Tersedia [O4]
          </div>
          <div className="mt-2 font-ledger text-3xl sm:text-4xl font-bold text-[#1E3A8A]">
            {formatRp(summary.saldo_kas_koperasi)}
          </div>
          <p className="mt-1.5 text-xs text-[#475569]">
            Dihitung real-time dari Total Simpanan Terverifikasi + Cicilan Masuk Lunas dikurangi Pinjaman Dicairkan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onNavigate('saldo')}
            className="rounded-md bg-[#1E3A8A] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
          >
            Buka Buku Saldo [O4]
          </button>
          <button
            onClick={() => onNavigate(isPimpinan ? 'keputusan' : 'simpanan')}
            className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA] transition-colors duration-150"
          >
            {isPimpinan ? `Keputusan Pinjaman (${data.pending_loans_count})` : 'Kelola Simpanan [I2/I3]'}
          </button>
        </div>
      </div>

      {/* 3 Metrik Pendukung Ringkas */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
          <div className="text-xs font-semibold text-[#334155]">Total Simpanan Anggota</div>
          <div className="mt-1.5 font-ledger text-2xl font-bold text-[#0F172A]">
            {formatRp(summary.total_simpanan)}
          </div>
          <div className="mt-1 text-xs text-[#334155]">
            {summary.jumlah_anggota_aktif} Anggota Aktif (Tervalidasi NIP)
          </div>
        </div>

        <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
          <div className="text-xs font-semibold text-[#334155]">Sisa Piutang Pinjaman</div>
          <div className="mt-1.5 font-ledger text-2xl font-bold text-[#0369A1]">
            {formatRp(summary.total_sisa_piutang)}
          </div>
          <div className="mt-1 text-xs text-[#334155]">{summary.jumlah_pinjaman_aktif} Pinjaman Aktif Berjalan</div>
        </div>

        <div className="rounded-lg border border-[#CBD5E1] bg-[#EFF4FA] p-4">
          <div className="text-xs font-semibold text-[#334155]">
            {isPimpinan ? 'Berkas Menunggu Keputusan [O5]' : 'Cicilan Terpotong Gaji [I5]'}
          </div>
          <div className="mt-1.5 font-ledger text-2xl font-bold text-[#0F172A]">
            {isPimpinan
              ? `${data.pending_loans_count} Berkas`
              : `${String(data.realisasi_potong_gaji_persen).replace('.', ',')}%`}
          </div>
          <div className="mt-1 text-xs text-[#334155]">
            {isPimpinan
              ? `Realisasi Potong Gaji: ${String(data.realisasi_potong_gaji_persen).replace('.', ',')}%`
              : 'Terkonfirmasi dari SI Penggajian'}
          </div>
        </div>
      </div>

      {/* Chart + Recent Activities */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-lg border border-[#CBD5E1] bg-white p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-4">
            Arus Simpanan &amp; Cicilan Koperasi (6 Bulan Terakhir)
          </h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.chart} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="bulan" tick={{ fill: '#334155', fontSize: 12 }} axisLine={{ stroke: '#CBD5E1' }} />
                <YAxis
                  tick={{ fill: '#334155', fontSize: 11 }}
                  axisLine={false}
                  tickFormatter={(v: number) => (v >= 1000000 ? `${(v / 1000000).toFixed(0)}Jt` : `${v / 1000}rb`)}
                />
                <Tooltip formatter={(val: number) => formatRp(val)} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="simpanan" name="Total Simpanan (SP/SW/SS)" fill="#1E3A8A" radius={[3, 3, 0, 0]} />
                <Bar dataKey="cicilan" name="Pembayaran Cicilan (PG & Manual)" fill="#0284C7" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#CBD5E1] bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#0F172A]">
              {isPimpinan ? 'Aktivitas & Audit Koperasi' : 'Aktivitas Operasional Terbaru'}
            </h2>
            <button
              onClick={() => onNavigate('laporan')}
              className="text-xs font-semibold text-[#1E3A8A] hover:underline py-1"
            >
              {isPimpinan ? 'Output [O1-O9]' : 'Output [O1-O8]'}
            </button>
          </div>
          <div className="divide-y divide-[#EFF4FA]">
            {data.recent_activities.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#475569]">
                <p className="font-semibold text-[#0F172A]">Belum ada aktivitas transaksi tercatat.</p>
                <p className="mt-1">Mulai catat pendaftaran anggota atau transaksi simpanan untuk melihat riwayat.</p>
              </div>
            ) : (
              data.recent_activities.map((act) => (
                <div key={act.id_log} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-[#0F172A]">{act.aktivitas}</div>
                    <div className="font-ledger text-[11px] font-medium text-[#0369A1] whitespace-nowrap">
                      {act.waktu_aktivitas.slice(5, 16)}
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-[#475569] line-clamp-2">{act.keterangan}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
