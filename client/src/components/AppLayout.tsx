import React, { useEffect, useState } from 'react';
import {
  CreditCard,
  FileText,
  Gavel,
  KeyRound,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  ShieldCheck,
  Users,
  Wallet,
  Banknote,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { showFeedbackPopup } from './FeedbackPopupHost';
import { NotificationBell } from './NotificationBell';
import type { AuthUser, NavKey, NotificationFocus, UserRole } from '../types';

interface AppLayoutProps {
  user: AuthUser;
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  onSelectNotification?: (nav: NavKey, focus?: NotificationFocus) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const ALLOWED_NAVS_BY_ROLE: Record<UserRole, NavKey[]> = {
  Petugas: ['dashboard', 'anggota', 'simpanan', 'saldo', 'pinjaman', 'cicilan', 'laporan'],
  Pimpinan: ['dashboard', 'anggota', 'saldo', 'keputusan', 'laporan', 'admin'],
  Anggota: ['dashboard', 'anggota', 'simpanan', 'saldo', 'pinjaman', 'cicilan', 'laporan'],
};

const ROLE_SCOPE_SUMMARY: Record<UserRole, string> = {
  Petugas: 'Pendaftaran [I1], Simpanan [I2/I3], Pinjaman [I4], Cicilan [I5/I6]',
  Pimpinan: 'Keputusan Pinjaman [O5], Saldo [O4], Pengesahan [O9], Akun & Kebijakan',
  Anggota: 'Data Diri, Setoran Sukarela [I3], Pinjaman [I4], & Output [O1–O8]',
};

interface MenuItem {
  key: NavKey;
  label: string;
  icon: React.ReactNode;
}

const MENU_ITEMS: MenuItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { key: 'anggota', label: 'Data Anggota', icon: <Users className="h-4 w-4" /> },
  { key: 'simpanan', label: 'Simpanan (P/W/S)', icon: <PiggyBank className="h-4 w-4" /> },
  { key: 'saldo', label: 'Saldo Koperasi', icon: <Wallet className="h-4 w-4" /> },
  { key: 'pinjaman', label: 'Pengajuan Pinjaman', icon: <Banknote className="h-4 w-4" /> },
  { key: 'keputusan', label: 'Keputusan Pimpinan', icon: <Gavel className="h-4 w-4" /> },
  { key: 'cicilan', label: 'Cicilan & Potong Gaji', icon: <CreditCard className="h-4 w-4" /> },
  { key: 'laporan', label: 'Laporan (9 Output [O1–O9])', icon: <FileText className="h-4 w-4" /> },
  { key: 'admin', label: 'Hak Akses & Log Sistem', icon: <ShieldCheck className="h-4 w-4" /> },
];

const MENU_LABELS_BY_ROLE: Record<UserRole, Partial<Record<NavKey, string>>> = {
  Petugas: {
    dashboard: 'Dashboard Operasional',
    anggota: 'Data Anggota [I1]',
    simpanan: 'Simpanan (P/W/S)',
    saldo: 'Saldo Koperasi [O4]',
    pinjaman: 'Pengajuan Pinjaman [I4]',
    cicilan: 'Cicilan & Potong Gaji',
    laporan: 'Laporan (Output [O1–O8])',
  },
  Pimpinan: {
    dashboard: 'Dashboard Eksekutif',
    anggota: 'Data Anggota',
    saldo: 'Saldo Koperasi [O4]',
    keputusan: 'Keputusan Pimpinan [O5]',
    laporan: 'Laporan & Pengesahan [O1–O9]',
    admin: 'Hak Akses, Kebijakan & Audit',
  },
  Anggota: {
    dashboard: 'Dashboard Saya',
    anggota: 'Kartu & Profil Anggota [O1]',
    simpanan: 'Simpanan Saya',
    saldo: 'Saldo Saya [O4]',
    pinjaman: 'Pinjaman Saya [I4]',
    cicilan: 'Cicilan Saya',
    laporan: 'Dokumen Saya [O1–O8]',
  },
};

const MOBILE_NAV_SHORT: Record<NavKey, string> = {
  dashboard: 'Dashboard',
  anggota: 'Anggota',
  simpanan: 'Simpanan',
  saldo: 'Saldo',
  pinjaman: 'Pinjaman',
  keputusan: 'Keputusan',
  cicilan: 'Cicilan',
  laporan: 'Laporan',
  admin: 'Pengaturan',
};

export const AppLayout: React.FC<AppLayoutProps> = ({
  user,
  activeNav,
  onSelectNav,
  onSelectNotification,
  onLogout,
  children,
}) => {
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  const closePwdModal = () => {
    setShowPwdModal(false);
    setOldPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setPwdMsg(null);
  };

  useEffect(() => {
    if (!showPwdModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePwdModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPwdModal]);

  useEffect(() => {
    if (pwdMsg) showFeedbackPopup(pwdMsg.type, pwdMsg.text);
  }, [pwdMsg]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPwd.length < 6) {
      setPwdMsg({ type: 'err', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdMsg({ type: 'err', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    setPwdBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ old_password: oldPwd, new_password: newPwd }),
      });
      setPwdMsg({ type: 'ok', text: res.message });
      setOldPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } catch (err) {
      setPwdMsg({ type: 'err', text: (err as Error).message });
    } finally {
      setPwdBusy(false);
    }
  };

  const allowedKeys = ALLOWED_NAVS_BY_ROLE[user.role] || ['dashboard'];
  const roleLabels = MENU_LABELS_BY_ROLE[user.role] || {};
  const visibleMenus = MENU_ITEMS.filter((item) => allowedKeys.includes(item.key)).map((item) => ({
    ...item,
    label: roleLabels[item.key] || item.label,
  }));

  const periodeLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date());

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Header Arsip Biru Institusional dengan Garis Aksen Biru */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-4 sm:px-6 py-3 text-white">
        <div className="flex items-center gap-3">
          <div className="font-ledger flex h-9 w-11 items-center justify-center rounded-xs bg-[#172554] text-xs font-bold tracking-wider border border-[#60A5FA] text-[#DBEAFE]">
            ABC
          </div>
          <div>
            <span className="text-sm sm:text-base font-bold tracking-wide text-white block leading-tight">
              SI KOPERASI KARYAWAN PT ABC
            </span>
            <span className="hidden sm:block font-ledger text-[11px] text-[#DBEAFE]">
              SISTEM INFORMASI &amp; BUKU KAS KOPERASI • PADANG, SUMATERA BARAT
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm">
          <span className="hidden lg:inline text-[#DBEAFE]">
            Periode: <strong className="font-ledger text-white">{periodeLabel}</strong>
            <span className="mx-2 text-[#93C5FD]">|</span>
            <strong className="text-white">{user.nama}</strong> ({user.role})
          </span>
          <NotificationBell
            userId={user.id_user}
            onNavigate={(nav, focus) => (onSelectNotification ? onSelectNotification(nav, focus) : onSelectNav(nav))}
          />
          <button
            onClick={() => {
              setOldPwd('');
              setNewPwd('');
              setConfirmPwd('');
              setPwdMsg(null);
              setShowPwdModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 border border-white/25"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ubah Password</span>
          </button>
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150 border border-white/25"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Left Navigation Sidebar */}
        <aside className="no-print w-64 shrink-0 border-r border-[#CBD5E1] bg-[#EFF4FA] p-3 hidden lg:block">
          <nav aria-label="Menu Utama" className="space-y-1">
            {visibleMenus.map((item) => {
              const isActive = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onSelectNav(item.key)}
                  className={`w-full flex items-center gap-2.5 rounded-md px-3.5 py-2.5 min-h-[42px] text-left text-sm transition-colors duration-150 ${
                    isActive
                      ? 'bg-[#1E3A8A] font-semibold text-white border border-[#1E3A8A]'
                      : 'border border-transparent text-[#0F172A] hover:bg-[#DCE6F2]'
                  }`}
                >
                  <span className={isActive ? 'text-[#DBEAFE]' : 'text-[#334155]'}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-6 rounded-lg border border-[#CBD5E1] bg-white p-3.5 text-xs text-[#0F172A]">
            <div className="font-bold text-[#1E3A8A] mb-1">Kewenangan: {user.role}</div>
            <p className="text-xs leading-relaxed text-[#475569]">{ROLE_SCOPE_SUMMARY[user.role]}</p>
          </div>
        </aside>

        {/* Mobile Nav Bar (min-h 44px tap targets) */}
        <nav
          aria-label="Navigasi Seluler"
          className="lg:hidden no-print fixed bottom-0 left-0 right-0 z-30 flex overflow-x-auto border-t-2 border-[#CBD5E1] bg-[#EFF4FA] px-2 py-1.5 gap-1.5"
        >
          {visibleMenus.map((item) => {
            const isActive = activeNav === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectNav(item.key)}
                className={`shrink-0 flex items-center gap-1.5 rounded-md px-3 py-2 min-h-[44px] text-xs font-medium ${
                  isActive
                    ? 'bg-[#1E3A8A] text-white font-semibold'
                    : 'bg-white border border-[#CBD5E1] text-[#0F172A]'
                }`}
              >
                {item.icon}
                <span>{MOBILE_NAV_SHORT[item.key] || item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-7 pb-24 lg:pb-10 overflow-x-hidden">{children}</main>
      </div>

      {/* Modal Ubah Password */}
      {showPwdModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-pwd-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
        >
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-md rounded-lg border border-[#CBD5E1] bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#CBD5E1] pb-3">
              <h3 id="modal-pwd-title" className="text-base font-bold text-[#1E3A8A]">
                Ubah Password Akun
              </h3>
              <button
                type="button"
                onClick={closePwdModal}
                aria-label="Tutup modal"
                className="rounded-md p-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#475569] hover:bg-[#EFF4FA] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {pwdMsg && (
              <div
                className={`rounded-md border px-3 py-2 text-xs font-medium ${
                  pwdMsg.type === 'ok'
                    ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                {pwdMsg.text}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Password Lama *</label>
              <input
                type="password"
                className="input-editable"
                value={oldPwd}
                onChange={(e) => setOldPwd(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Password Baru (min. 6 karakter) *</label>
              <input
                type="password"
                className="input-editable"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Konfirmasi Password Baru *</label>
              <input
                type="password"
                className="input-editable"
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closePwdModal}
                className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 min-h-[42px] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={pwdBusy}
                className="rounded-md bg-[#1E3A8A] px-5 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {pwdBusy ? 'Menyimpan...' : 'Simpan Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
