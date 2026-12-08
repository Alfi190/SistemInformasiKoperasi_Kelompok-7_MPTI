import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  getNotificationsForUser,
  getUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  registerNotificationClient,
} from '../services/notificationService.js';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const rawLimit = Number(req.query.limit || 40);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 40;
  const userId = req.user!.id_user;
  res.json({
    notifications: getNotificationsForUser(userId, limit),
    unread_count: getUnreadCount(userId),
  });
});

router.get('/stream', requireAuth, (req: AuthedRequest, res) => {
  const cleanup = registerNotificationClient(req.user!.id_user, res);
  req.on('close', cleanup);
});

router.patch('/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID notifikasi tidak valid.' });
    return;
  }
  const result = markNotificationRead(req.user!.id_user, id);
  res.json({ ok: true, ...result });
});

router.post('/read-all', requireAuth, (req: AuthedRequest, res) => {
  const result = markAllNotificationsRead(req.user!.id_user);
  res.json({ ok: true, ...result });
});

export default router;
