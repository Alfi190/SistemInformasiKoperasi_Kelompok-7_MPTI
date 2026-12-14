import type { Response } from 'express';
import { db } from '../db/database.js';

export type NotificationType = 'info' | 'success' | 'warning' | 'danger';

export interface NotificationRow {
  id_notifikasi: number;
  id_user: number;
  judul: string;
  pesan: string;
  tipe: NotificationType;
  kategori: string;
  target_nav: string;
  referensi_id: string | null;
  is_read: number;
  created_at: string;
}

export interface NotificationInput {
  judul: string;
  pesan: string;
  tipe?: NotificationType;
  kategori?: string;
  target_nav?: string;
  referensi_id?: string | null;
}

const sseClients = new Map<number, Set<Response>>();

function sendSseEvent(res: Response, event: string, data: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export function getUnreadCount(userId: number): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifikasi WHERE id_user = ? AND is_read = 0`)
    .get(userId) as { cnt: number } | undefined;
  return Number(row?.cnt || 0);
}

export function getNotificationsForUser(userId: number, limit = 40): NotificationRow[] {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  return db
    .prepare(`
      SELECT id_notifikasi, id_user, judul, pesan, tipe, kategori, target_nav, referensi_id, is_read, created_at
      FROM notifikasi
      WHERE id_user = ?
      ORDER BY id_notifikasi DESC
      LIMIT ?
    `)
    .all(userId, safeLimit) as unknown as NotificationRow[];
}

export function markNotificationRead(userId: number, idNotifikasi: number): { updated: boolean; unread_count: number } {
  const res = db
    .prepare(`UPDATE notifikasi SET is_read = 1 WHERE id_notifikasi = ? AND id_user = ? AND is_read = 0`)
    .run(idNotifikasi, userId);
  return {
    updated: Number(res.changes || 0) > 0,
    unread_count: getUnreadCount(userId),
  };
}

export function markAllNotificationsRead(userId: number): { unread_count: number } {
  db.prepare(`UPDATE notifikasi SET is_read = 1 WHERE id_user = ? AND is_read = 0`).run(userId);
  return { unread_count: 0 };
}

export function registerNotificationClient(userId: number, res: Response): () => void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let set = sseClients.get(userId);
  if (!set) {
    set = new Set<Response>();
    sseClients.set(userId, set);
  }
  set.add(res);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    const activeSet = sseClients.get(userId);
    if (activeSet) {
      activeSet.delete(res);
      if (activeSet.size === 0) {
        sseClients.delete(userId);
      }
    }
  };

  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      cleanup();
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 25000);
  timer.unref?.();

  res.on('close', cleanup);
  res.on('error', cleanup);

  if (!sendSseEvent(res, 'connected', { unread_count: getUnreadCount(userId) })) {
    cleanup();
  }

  return cleanup;
}

export function notifyUser(userId: number, input: NotificationInput): NotificationRow | null {
  try {
    const info = db
      .prepare(`
        INSERT INTO notifikasi (id_user, judul, pesan, tipe, kategori, target_nav, referensi_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        userId,
        input.judul,
        input.pesan,
        input.tipe || 'info',
        input.kategori || 'SISTEM',
        input.target_nav || 'dashboard',
        input.referensi_id ?? null
      );

    const row = db
      .prepare(`
        SELECT id_notifikasi, id_user, judul, pesan, tipe, kategori, target_nav, referensi_id, is_read, created_at
        FROM notifikasi
        WHERE id_notifikasi = ?
      `)
      .get(Number(info.lastInsertRowid)) as unknown as NotificationRow | undefined;

    if (!row) return null;

    const clients = sseClients.get(userId);
    if (clients && clients.size > 0) {
      const unread_count = getUnreadCount(userId);
      for (const clientRes of Array.from(clients)) {
        const ok = sendSseEvent(clientRes, 'notification', { notification: row, unread_count });
        if (!ok) {
          clients.delete(clientRes);
        }
      }
      if (clients.size === 0) {
        sseClients.delete(userId);
      }
    }

    return row;
  } catch (err) {
    console.error('[NOTIFICATION] Gagal membuat/mengirim notifikasi:', err);
    return null;
  }
}

export function notifyMember(noAnggota: string, input: NotificationInput): void {
  const users = db
    .prepare(`SELECT id_user FROM user WHERE no_anggota = ?`)
    .all(noAnggota) as Array<{ id_user: number }>;
  for (const u of users) {
    notifyUser(u.id_user, input);
  }
}

export function notifyRole(role: 'Petugas' | 'Pimpinan', input: NotificationInput): void {
  const users = db
    .prepare(`SELECT id_user FROM user WHERE role = ? AND status_akun = 'Aktif'`)
    .all(role) as Array<{ id_user: number }>;
  for (const u of users) {
    notifyUser(u.id_user, input);
  }
}
