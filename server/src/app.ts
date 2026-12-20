import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { ROOT_DIR, UPLOADS_DIR } from './db/database.js';
import { requireAuth, type AuthedRequest } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { getFileOwnerMeta } from './services/fileMetaService.js';
import authRoutes from './routes/authRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import anggotaRoutes from './routes/anggotaRoutes.js';
import simpananRoutes from './routes/simpananRoutes.js';
import kasRoutes from './routes/kasRoutes.js';
import saldoRoutes from './routes/saldoRoutes.js';
import pinjamanRoutes from './routes/pinjamanRoutes.js';
import cicilanRoutes from './routes/cicilanRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

function getAllowedCorsOrigins(): Set<string> {
  const raw =
    process.env.CORS_ORIGINS ||
    'http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function createApp(): express.Express {
  const app = express();
  const allowedOrigins = getAllowedCorsOrigins();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(Object.assign(new Error('Origin tidak diizinkan oleh kebijakan CORS.'), { status: 403 }));
      },
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  const loginLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'Terlalu banyak percobaan login. Silakan tunggu 1 menit.',
  });
  const policyLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'Terlalu banyak permintaan kebijakan publik. Silakan coba lagi nanti.',
  });
  const signupLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 20,
    message: 'Terlalu banyak pengajuan pendaftaran. Silakan tunggu 1 menit.',
  });

  app.use('/api/auth/login', loginLimiter);
  app.use('/api/public/policy', policyLimiter);
  app.use('/api/public/pendaftaran', signupLimiter);

  // Authenticated attachment download/preview endpoint
  app.get('/api/uploads/:filename', requireAuth, (req: AuthedRequest, res) => {
    const raw = String(req.params.filename || '');
    const safeName = path.basename(raw);
    if (!safeName || safeName !== raw || !/^[a-zA-Z0-9._-]+$/.test(safeName) || safeName.startsWith('.')) {
      res.status(400).json({ error: 'Nama berkas tidak valid.' });
      return;
    }

    const ownerMeta = getFileOwnerMeta(safeName);
    if (req.user!.role === 'Anggota') {
      if (
        !ownerMeta ||
        req.user!.id_anggota === null ||
        ownerMeta.id_anggota === null ||
        ownerMeta.id_anggota !== req.user!.id_anggota
      ) {
        res.status(403).json({ error: 'Akses ditolak untuk berkas lampiran ini.' });
        return;
      }
    }

    const fullPath = path.resolve(UPLOADS_DIR, safeName);
    const uploadsRoot = path.resolve(UPLOADS_DIR);
    if (!fullPath.startsWith(uploadsRoot + path.sep)) {
      res.status(400).json({ error: 'Path berkas tidak valid.' });
      return;
    }
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Berkas lampiran tidak ditemukan.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.sendFile(fullPath);
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/notifikasi', notificationRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api', anggotaRoutes);
  app.use('/api/simpanan', simpananRoutes);
  app.use('/api/kas', kasRoutes);
  app.use('/api/saldo', saldoRoutes);
  app.use('/api/pinjaman', pinjamanRoutes);
  app.use('/api/cicilan', cicilanRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api', adminRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'SI Koperasi Karyawan PT ABC', database: 'gaji.db' });
  });

  const clientDist = path.join(ROOT_DIR, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err: Error & { status?: number; code?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) {
      _next(err);
      return;
    }
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran berkas melebihi batas maksimal 5 MB.'
          : `Gagal mengunggah berkas: ${err.message}`;
      res.status(400).json({ error: msg });
      return;
    }
    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) {
      console.error('Server error:', err);
      res.status(status).json({ error: 'Terjadi kesalahan internal pada server.' });
      return;
    }
    res.status(status).json({ error: err.message || 'Permintaan tidak dapat diproses.' });
  });

  return app;
}
