import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  getNotificationsForRole,
  markAllReadForUser,
  markOneReadForUser,
  registerNotificationClient,
} from '../services/notificationService.js';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const rawLimit = req.query.limit ? Number(req.query.limit) : undefined;
  const limit = rawLimit && Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : undefined;
  const all = getNotificationsForRole(req.user!.id_user, req.user!.role, req.user!.id_anggota);
  const notifications = limit ? all.slice(0, limit) : all;
  res.json({
    notifications,
    unread_count: all.filter((n) => !n.is_read).length,
  });
});

const handleReadAll = (req: AuthedRequest, res: import('express').Response) => {
  markAllReadForUser(req.user!.id_user, req.user!.role, req.user!.id_anggota);
  res.json({ unread_count: 0 });
};
router.post('/read-all', requireAuth, handleReadAll);
router.patch('/read-all', requireAuth, handleReadAll);

const handleReadOne = (req: AuthedRequest, res: import('express').Response) => {
  const idNotif = Number(req.params.id);
  const unread_count = Number.isFinite(idNotif)
    ? markOneReadForUser(req.user!.id_user, req.user!.role, req.user!.id_anggota, idNotif)
    : getNotificationsForRole(req.user!.id_user, req.user!.role, req.user!.id_anggota).filter((n) => !n.is_read).length;
  res.json({ unread_count });
};
router.post('/:id/read', requireAuth, handleReadOne);
router.patch('/:id/read', requireAuth, handleReadOne);

router.get('/stream', requireAuth, (req: AuthedRequest, res) => {
  registerNotificationClient(req.user!.id_user, req.user!.role, req.user!.id_anggota, res);
});

export default router;
