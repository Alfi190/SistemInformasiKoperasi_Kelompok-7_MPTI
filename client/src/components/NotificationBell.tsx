import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, Check, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { apiFetch, getToken } from '../lib/api';
import type { NavKey, NotificationFocus, NotificationItem } from '../types';

interface NotificationBellProps {
  userId: number;
  onNavigate: (nav: NavKey, focus?: NotificationFocus) => void;
}

const VALID_NAVS = new Set<NavKey>([
  'dashboard',
  'anggota',
  'simpanan',
  'saldo',
  'pinjaman',
  'keputusan',
  'cicilan',
  'laporan',
  'admin',
]);

function safeNavKey(raw: string): NavKey {
  return VALID_NAVS.has(raw as NavKey) ? (raw as NavKey) : 'dashboard';
}

function formatNotifTime(ts: string): string {
  if (!ts) return '';
  const parts = ts.split(' ');
  if (parts.length < 2) return ts;
  const [d, t] = parts;
  const dp = d.split('-');
  if (dp.length === 3) {
    return `${dp[2]}/${dp[1]} ${t.slice(0, 5)}`;
  }
  return ts;
}

function renderTypeIcon(tipe: NotificationItem['tipe'], sizeClass = 'h-4 w-4') {
  if (tipe === 'success') return <CheckCircle2 className={`${sizeClass} text-[#1E3A8A] shrink-0`} />;
  if (tipe === 'warning') return <AlertTriangle className={`${sizeClass} text-[#0369A1] shrink-0`} />;
  if (tipe === 'danger') return <XCircle className={`${sizeClass} text-[#991B1B] shrink-0`} />;
  return <Info className={`${sizeClass} text-[#1E3A8A] shrink-0`} />;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ userId, onNavigate }) => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const toastTimersRef = useRef<Set<number>>(new Set());

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{ notifications: NotificationItem[]; unread_count: number }>('/api/notifikasi?limit=40');
      setNotifications(res.notifications);
      setUnreadCount(res.unread_count);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [userId, loadNotifications]);

  // Real-time SSE stream with Authorization header
  useEffect(() => {
    let active = true;
    let reconnectTimer: number | undefined;
    let controller: AbortController | null = null;

    const handleSsePayload = (eventName: string, dataRaw: string) => {
      try {
        const parsed = JSON.parse(dataRaw) as Record<string, unknown>;
        if (eventName === 'connected') {
          setConnected(true);
          if (typeof parsed.unread_count === 'number') {
            setUnreadCount(parsed.unread_count);
          }
          return;
        }
        if (eventName === 'notification' && parsed.notification) {
          const notif = parsed.notification as NotificationItem;
          let added = false;
          setNotifications((prev) => {
            if (prev.some((n) => n.id_notifikasi === notif.id_notifikasi)) return prev;
            added = true;
            return [notif, ...prev].slice(0, 40);
          });
          if (typeof parsed.unread_count === 'number') {
            setUnreadCount(parsed.unread_count);
          } else if (added) {
            setUnreadCount((c) => c + 1);
          }
          setToasts((prev) => {
            if (prev.some((t) => t.id_notifikasi === notif.id_notifikasi)) return prev;
            return [notif, ...prev].slice(0, 3);
          });
          const timerId = window.setTimeout(() => {
            toastTimersRef.current.delete(timerId);
            if (!active) return;
            setToasts((prev) => prev.filter((t) => t.id_notifikasi !== notif.id_notifikasi));
          }, 6500);
          toastTimersRef.current.add(timerId);
          window.dispatchEvent(new CustomEvent('koperasi:realtime-update', { detail: notif }));
        }
      } catch {
        // ignore malformed chunk
      }
    };

    const connect = async () => {
      const token = getToken();
      if (!token || !active) return;
      controller = new AbortController();

      try {
        const res = await fetch('/api/notifikasi/stream', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });

        if (!active) {
          res.body?.cancel().catch(() => {});
          return;
        }

        if (!res.ok || !res.body) {
          setConnected(false);
          if (active && res.status !== 401) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
          return;
        }

        setConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        try {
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
              let evName = 'message';
              const dataLines: string[] = [];
              for (const line of block.split('\n')) {
                if (line.startsWith('event:')) {
                  evName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                  dataLines.push(line.slice(5).trim());
                }
              }
              if (dataLines.length > 0 && active) {
                handleSsePayload(evName, dataLines.join('\n'));
              }
            }
          }
        } finally {
          reader.cancel().catch(() => {});
        }
      } catch {
        // connection closed or aborted
      }

      if (active) {
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      }
    };

    connect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadNotifications();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      toastTimersRef.current.forEach((id) => window.clearTimeout(id));
      toastTimersRef.current.clear();
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userId, loadNotifications]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleOpenItem = (item: NotificationItem) => {
    const target = safeNavKey(item.target_nav);
    setOpen(false);
    setToasts((prev) => prev.filter((t) => t.id_notifikasi !== item.id_notifikasi));
    onNavigate(target, {
      nav: target,
      referensiId: item.referensi_id,
      kategori: item.kategori,
      nonce: Date.now(),
    });

    if (item.is_read === 0) {
      setNotifications((prev) =>
        prev.map((n) => (n.id_notifikasi === item.id_notifikasi ? { ...n, is_read: 1 } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      apiFetch<{ unread_count: number }>(`/api/notifikasi/${item.id_notifikasi}/read`, {
        method: 'PATCH',
      })
        .then((res) => setUnreadCount(res.unread_count))
        .catch(() => {});
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifikasi/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnreadCount(0);
    } catch {
      loadNotifications();
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            loadNotifications();
          }}
          aria-label="Notifikasi sistem"
          aria-expanded={open}
          className="relative inline-flex items-center justify-center rounded-md bg-[#172554] px-2.5 py-2 min-h-[40px] min-w-[40px] text-white hover:bg-[#1E40AF] transition-colors duration-150 border border-white/25"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="font-ledger -top-1.5 -right-1.5 absolute inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-xs bg-[#DC2626] px-1 text-[10px] font-bold leading-none text-white border border-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {open && (
          <div
            role="dialog"
            aria-label="Daftar Notifikasi"
            className="absolute right-0 mt-2 w-[330px] sm:w-[400px] rounded-lg border border-[#CBD5E1] bg-white shadow-xl text-[#0F172A] z-50 overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[#CBD5E1] bg-[#EFF4FA] px-4 py-3">
              <div>
                <div className="text-sm font-bold text-[#1E3A8A]">Notifikasi</div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#475569]">
                  <span
                    className={`inline-block h-2 w-2 rounded-xs ${connected ? 'bg-[#16A34A]' : 'bg-[#94A3B8]'}`}
                  />
                  <span>{connected ? 'Real-time aktif' : 'Menyambung ulang...'}</span>
                </div>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                >
                  <Check className="h-3.5 w-3.5" /> Tandai dibaca
                </button>
              )}
            </div>

            <div className="max-h-[65vh] overflow-y-auto divide-y divide-[#EFF4FA]">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#475569]">
                  <p className="font-semibold text-[#0F172A]">Belum ada notifikasi.</p>
                  <p className="mt-1">Notifikasi verifikasi, pinjaman, cicilan, dan potong gaji akan tampil otomatis di sini.</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id_notifikasi}
                    type="button"
                    onClick={() => handleOpenItem(n)}
                    className={`w-full text-left px-4 py-3 cursor-pointer transition-colors duration-150 hover:bg-[#F8FAFC] flex items-start gap-2.5 ${
                      n.is_read === 0 ? 'bg-[#EFF6FF]/60 border-l-4 border-l-[#1E3A8A]' : 'border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="mt-0.5">{renderTypeIcon(n.tipe)}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F172A] truncate">{n.judul}</span>
                        <span className="font-ledger text-[10px] text-[#475569] shrink-0">
                          {formatNotifTime(n.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#334155]">{n.pesan}</p>
                      <span className="mt-1 inline-block text-[10px] font-semibold text-[#1E3A8A]">
                        Klik untuk buka halaman &rarr;
                      </span>
                    </div>
                    {n.is_read === 0 && <span className="mt-1.5 h-2 w-2 rounded-xs bg-[#1E3A8A] shrink-0" />}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Real-Time Toast Alerts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="no-print fixed bottom-20 lg:bottom-5 right-4 z-50 w-[310px] sm:w-[370px] space-y-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id_notifikasi}
              className={`rounded-lg border bg-white p-3.5 shadow-xl flex items-start gap-2.5 ${
                t.tipe === 'danger'
                  ? 'border-[#FECACA] border-l-4 border-l-[#991B1B]'
                  : t.tipe === 'warning'
                  ? 'border-[#BAE6FD] border-l-4 border-l-[#0369A1]'
                  : 'border-[#BFDBFE] border-l-4 border-l-[#1E3A8A]'
              }`}
            >
              <div className="mt-0.5">{renderTypeIcon(t.tipe)}</div>
              <button
                type="button"
                onClick={() => handleOpenItem(t)}
                className="flex-1 text-left min-w-0"
              >
                <div className="text-xs font-bold text-[#0F172A]">{t.judul}</div>
                <p className="mt-0.5 text-xs text-[#334155] line-clamp-3">{t.pesan}</p>
              </button>
              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id_notifikasi !== t.id_notifikasi))}
                className="rounded p-1 text-[#475569] hover:bg-[#EFF4FA] hover:text-[#0F172A]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
