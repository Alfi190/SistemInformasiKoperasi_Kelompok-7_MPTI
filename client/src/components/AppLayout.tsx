import React, { useEffect, useState } from 'react';
import {
  Banknote,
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
  X,
} from 'lucide-react';
import { apiFetch, getToken, setAuthSession } from '../lib/api';
import { showFeedbackPopup } from './FeedbackPopupHost';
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
  Pengurus: ['dashboard', 'anggota', 'simpanan', 'saldo', 'pinjaman', 'keputusan', 'cicilan', 'laporan'],
  Manajer: ['dashboard', 'anggota', 'saldo', 'keputusan', 'laporan', 'admin'],
  Anggota: ['dashboard', 'anggota', 'simpanan', 'saldo', 'pinjaman', 'cicilan', 'laporan'],
};

const ROLE_SCOPE_SUMMARY: Record<UserRole, string> = {
  Pengurus: 'Verifikasi I-1/I-7, Simpanan & Penarikan I-2/I-3/I-6, Pemeriksaan I-4, Angsuran I-5, Rekap O-8',
  Manajer: 'Keputusan & Pencairan Pinjaman [O-4], Saldo Kas, Pengesahan Laporan [O-8], Akun & Kebijakan',
  Anggota: 'Kartu [O-1], Perubahan Data [I-7], Setoran [I-3], Penarikan [I-6], Pinjaman [I-4], Angsuran [I-5]',
};

const MENU_ITEMS: Array<{ key: NavKey; label: string; icon: React.ReactNode }> = [
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { key: 'anggota', label: 'Keanggotaan', icon: <Users className="h-4 w-4" /> },
  { key: 'simpanan', label: 'Simpanan & Penarikan', icon: <PiggyBank className="h-4 w-4" /> },
  { key: 'saldo', label: 'Saldo & Buku Kas', icon: <Wallet className="h-4 w-4" /> },
  { key: 'pinjaman', label: 'Pengajuan Pinjaman', icon: <Banknote className="h-4 w-4" /> },
  { key: 'keputusan', label: 'Keputusan & Pencairan', icon: <Gavel className="h-4 w-4" /> },
  { key: 'cicilan', label: 'Pembayaran Angsuran', icon: <CreditCard className="h-4 w-4" /> },
  { key: 'laporan', label: 'Laporan [O-1–O-8]', icon: <FileText className="h-4 w-4" /> },
  { key: 'admin', label: 'Akun & Kebijakan', icon: <ShieldCheck className="h-4 w-4" /> },
];

const MENU_LABELS_BY_ROLE: Record<UserRole, Partial<Record<NavKey, string>>> = {
  Pengurus: {
    dashboard: 'Dashboard Pengurus',
    anggota: 'Keanggotaan [I-1 / I-7]',
    simpanan: 'Simpanan [I-2/I-3/I-6]',
    saldo: 'Saldo & Buku Kas',
    pinjaman: 'Pengajuan Pinjaman [I-4]',
    keputusan: 'Pencairan Pinjaman [O-4]',
    cicilan: 'Angsuran [I-5 / O-5]',
    laporan: 'Laporan [O-1–O-8]',
  },
  Manajer: {
    dashboard: 'Dashboard Manajer',
    anggota: 'Data Anggota [O-1]',
    saldo: 'Saldo & Buku Kas',
    keputusan: 'Keputusan Pinjaman [O-4]',
    laporan: 'Laporan & Sah [O-8]',
    admin: 'Akun & Kebijakan',
  },
  Anggota: {
    dashboard: 'Dashboard Saya',
    anggota: 'Profil & Ubah Data [I-7]',
    simpanan: 'Simpanan & Tarik [I-3/I-6]',
    saldo: 'Saldo & Plafon Saya',
    pinjaman: 'Pinjaman Saya [I-4]',
    cicilan: 'Bayar Angsuran [I-5]',
    laporan: 'Dokumen Saya [O-1–O-7]',
  },
};

const MOBILE_NAV_SHORT: Record<NavKey, string> = {
  dashboard: 'Dashboard',
  anggota: 'Anggota',
  simpanan: 'Simpanan',
  saldo: 'Kas/Saldo',
  pinjaman: 'Pinjaman',
  keputusan: 'Keputusan',
  cicilan: 'Angsuran',
  laporan: 'Laporan',
  admin: 'Pengaturan',
};

export const AppLayout: React.FC<AppLayoutProps> = ({
  user,
  activeNav,
  onSelectNav,
  onLogout,
  children,
}) => {
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [tokenVersion, setTokenVersion] = useState(0);

  // Silent background SSE listener to keep all open pages fresh across users/tabs
  // (tanpa ikon lonceng, dropdown, atau toast UI)
  useEffect(() => {
    let active = true;
    let reconnectTimer: number | undefined;
    let controller: AbortController | null = null;

    const connect = async () => {
      const token = getToken();
      if (!token || !active) return;
      controller = new AbortController();
      try {
        const res = await fetch('/api/notifikasi/stream', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          signal: controller.signal,
        });
        if (!active) {
          res.body?.cancel().catch(() => {});
          return;
        }
        if (!res.ok || !res.body) {
          if (active && res.status !== 401) {
            reconnectTimer = window.setTimeout(connect, 4000);
          }
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        while (active) {
          const { value, done } = await reader.read();
          if (done || !active) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');
            if (!block.trim() || block.startsWith(':')) continue;
            const evLine = block.split('\n').find((l) => l.startsWith('event:'));
            const evName = evLine ? evLine.slice(6).trim() : 'message';
            if (evName === 'notification' || evName === 'refresh') {
              window.dispatchEvent(new CustomEvent('koperasi:realtime-update'));
            }
          }
        }
        if (active) reconnectTimer = window.setTimeout(connect, 4000);
      } catch {
        if (active) reconnectTimer = window.setTimeout(connect, 4000);
      }
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, [user.id_user, tokenVersion]);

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
      const res = await apiFetch<{ message: string; token?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ old_password: oldPwd, new_password: newPwd }),
      });
      if (res.token) {
        setAuthSession(res.token, user);
        setTokenVersion((v) => v + 1);
      }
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
              BASIS DATA SQLITE gaji.db • I-1–I-7 &amp; O-1–O-8 • PADANG
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm">
          <span className="hidden lg:inline text-[#DBEAFE]">
            Periode: <strong className="font-ledger text-white">{periodeLabel}</strong>
            <span className="mx-2 text-[#93C5FD]">|</span>
            <strong className="text-white">{user.nama}</strong> ({user.role})
          </span>
          <button
            onClick={() => {
              setOldPwd('');
              setNewPwd('');
              setConfirmPwd('');
              setPwdMsg(null);
              setShowPwdModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors border border-white/25"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ubah Password</span>
          </button>
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors border border-white/25"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="no-print w-64 shrink-0 border-r border-[#CBD5E1] bg-[#EFF4FA] p-3 hidden lg:block">
          <nav aria-label="Menu Utama" className="space-y-1">
            {visibleMenus.map((item) => {
              const isActive = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onSelectNav(item.key)}
                  className={`w-full flex items-center gap-2.5 rounded-md px-3.5 py-2.5 min-h-[42px] text-left text-sm transition-colors ${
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
            <div className="font-bold text-[#1E3A8A] mb-1">Peran: {user.role}</div>
            <p className="text-xs leading-relaxed text-[#475569]">{ROLE_SCOPE_SUMMARY[user.role]}</p>
          </div>
        </aside>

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

        <main className="flex-1 p-4 sm:p-7 pb-24 lg:pb-10 overflow-x-hidden">{children}</main>
      </div>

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
                className="rounded-md p-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#475569] hover:bg-[#EFF4FA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Password Lama *</label>
              <input type="password" className="input-editable" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Password Baru (min. 6 karakter) *</label>
              <input type="password" className="input-editable" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Konfirmasi Password Baru *</label>
              <input type="password" className="input-editable" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} required />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={closePwdModal} className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold hover:bg-[#EFF4FA]">
                Tutup
              </button>
              <button type="submit" disabled={pwdBusy} className="rounded-md bg-[#1E3A8A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60">
                {pwdBusy ? 'Menyimpan...' : 'Simpan Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
