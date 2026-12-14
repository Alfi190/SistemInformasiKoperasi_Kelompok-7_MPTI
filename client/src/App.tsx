import React, { Suspense, lazy, useEffect, useState } from 'react';
import { apiFetch, clearAuthSession, getStoredUser, getToken } from './lib/api';
import { AppLayout, ALLOWED_NAVS_BY_ROLE } from './components/AppLayout';
import { FeedbackPopupHost } from './components/FeedbackPopupHost';
import { LoginPage } from './pages/LoginPage';
import type { AuthUser, NavKey, NotificationFocus, PolicyConfig } from './types';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const AnggotaPage = lazy(() => import('./pages/AnggotaPage').then((m) => ({ default: m.AnggotaPage })));
const SimpananPage = lazy(() => import('./pages/SimpananPage').then((m) => ({ default: m.SimpananPage })));
const SaldoKoperasiPage = lazy(() => import('./pages/SaldoKoperasiPage').then((m) => ({ default: m.SaldoKoperasiPage })));
const PinjamanPage = lazy(() => import('./pages/PinjamanPage').then((m) => ({ default: m.PinjamanPage })));
const CicilanPage = lazy(() => import('./pages/CicilanPage').then((m) => ({ default: m.CicilanPage })));
const LaporanPage = lazy(() => import('./pages/LaporanPage').then((m) => ({ default: m.LaporanPage })));
const HakAksesLogPage = lazy(() => import('./pages/HakAksesLogPage').then((m) => ({ default: m.HakAksesLogPage })));

const DEFAULT_POLICY: PolicyConfig = {
  simpanan_pokok: 100000,
  simpanan_wajib: 50000,
  plafon_persen: 300,
  rasio_gaji_maks_persen: 35,
  bunga_default_persen: 1,
  kop_surat: {
    nama_koperasi: 'KOPERASI KARYAWAN PT. ABC',
    badan_hukum: 'Badan Hukum No. 518/BH/XII.4/KOP/2020',
    alamat: 'Jl. Khatib Sulaiman No. 12, Padang, Sumatera Barat',
    telepon: '(0751) 890-4567',
    email: 'koperasi@ptabc.co.id',
    kota: 'Padang',
  },
};

export function App() {
  const [user, setUser] = useState<AuthUser | null>(() => (getToken() ? getStoredUser<AuthUser>() : null));
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [navFocus, setNavFocus] = useState<NotificationFocus | null>(null);
  const [policy, setPolicy] = useState<PolicyConfig>(DEFAULT_POLICY);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => {
        if (!cancelled && getToken()) setUser(res.user);
      })
      .catch(() => {
        if (cancelled) return;
        clearAuthSession();
        setUser(null);
      });

    apiFetch<{ policy: PolicyConfig }>('/api/policy')
      .then((res) => {
        if (!cancelled && getToken()) setPolicy(res.policy);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [Boolean(user)]);

  if (!user) {
    return (
      <>
        <FeedbackPopupHost />
        <LoginPage
          onSuccess={(loggedInUser) => {
            setUser(loggedInUser);
            setActiveNav('dashboard');
          }}
        />
      </>
    );
  }

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
    setActiveNav('dashboard');
  };

  const allowedNavs = ALLOWED_NAVS_BY_ROLE[user.role] || ['dashboard'];
  const effectiveNav: NavKey = allowedNavs.includes(activeNav) ? activeNav : 'dashboard';

  const handleSelectNav = (nav: NavKey) => {
    setNavFocus(null);
    setActiveNav(nav);
  };

  const handleSelectNotification = (nav: NavKey, focus?: NotificationFocus) => {
    const mappedNav: NavKey = user.role === 'Pimpinan' && nav === 'pinjaman' ? 'keputusan' : nav;
    const safeNav: NavKey = allowedNavs.includes(mappedNav) ? mappedNav : 'dashboard';
    setActiveNav(safeNav);
    setNavFocus(
      focus
        ? { ...focus, nav: safeNav }
        : { nav: safeNav, referensiId: null, kategori: 'SISTEM', nonce: Date.now() }
    );
  };

  return (
    <>
      <FeedbackPopupHost />
      <AppLayout
        user={user}
        activeNav={effectiveNav}
        onSelectNav={handleSelectNav}
        onSelectNotification={handleSelectNotification}
        onLogout={handleLogout}
      >
      <Suspense
        fallback={
          <div role="status" className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#475569]">
            <p className="font-semibold text-[#0F172A]">Memuat halaman modul koperasi...</p>
            <p className="mt-1 text-xs text-[#475569]">Sedang menyiapkan komponen dan menarik data dari server lokal.</p>
          </div>
        }
      >
        {effectiveNav === 'dashboard' && <DashboardPage policy={policy} onNavigate={handleSelectNav} />}
        {effectiveNav === 'anggota' && (
          <AnggotaPage user={user} policy={policy} focusTarget={navFocus && navFocus.nav === 'anggota' ? navFocus : null} />
        )}
        {effectiveNav === 'simpanan' && (
          <SimpananPage user={user} policy={policy} focusTarget={navFocus && navFocus.nav === 'simpanan' ? navFocus : null} />
        )}
        {effectiveNav === 'saldo' && <SaldoKoperasiPage user={user} policy={policy} />}
        {effectiveNav === 'pinjaman' && (
          <PinjamanPage
            user={user}
            policy={policy}
            mode="pengajuan"
            focusTarget={navFocus && navFocus.nav === 'pinjaman' ? navFocus : null}
          />
        )}
        {effectiveNav === 'keputusan' && (
          <PinjamanPage
            user={user}
            policy={policy}
            mode="keputusan"
            focusTarget={navFocus && navFocus.nav === 'keputusan' ? navFocus : null}
          />
        )}
        {effectiveNav === 'cicilan' && (
          <CicilanPage user={user} policy={policy} focusTarget={navFocus && navFocus.nav === 'cicilan' ? navFocus : null} />
        )}
        {effectiveNav === 'laporan' && <LaporanPage user={user} policy={policy} />}
        {effectiveNav === 'admin' && (
          <HakAksesLogPage user={user} policy={policy} onPolicyUpdated={setPolicy} />
        )}
      </Suspense>
    </AppLayout>
    </>
  );
}

export default App;
