import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { UPLOADS_DIR } from '../db/database.js';

const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_EXTS.has(safeExt) ? safeExt : '.bin';
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `${file.fieldname}-${unique}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(mime)) {
      const err = Object.assign(
        new Error('Format file tidak diizinkan. Hanya JPG, PNG, dan PDF yang diperbolehkan.'),
        { status: 400 }
      );
      cb(err);
      return;
    }
    cb(null, true);
  },
});

export function cleanupUploadedFiles(files: Array<Express.Multer.File | undefined | null>): void {
  for (const f of files) {
    if (!f?.path) continue;
    try {
      if (fs.existsSync(f.path)) {
        fs.unlinkSync(f.path);
      }
    } catch {
      // ignore cleanup failure
    }
  }
}

export function hasValidMagicBytes(filePath: string, ext: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return false;

    const lower = ext.toLowerCase();
    if (lower === '.jpg' || lower === '.jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (lower === '.png') {
      return (
        bytesRead >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }
    if (lower === '.pdf') {
      return bytesRead >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d;
    }
    return false;
  } catch {
    return false;
  }
}

export function verifyUploadedMagicBytes(req: Request, res: Response, next: NextFunction): void {
  const collected: Express.Multer.File[] = [];
  if (req.file) collected.push(req.file);
  if (req.files) {
    if (Array.isArray(req.files)) {
      collected.push(...req.files);
    } else {
      for (const arr of Object.values(req.files)) {
        if (Array.isArray(arr)) collected.push(...arr);
      }
    }
  }

  for (const f of collected) {
    const ext = path.extname(f.originalname || f.filename || '').toLowerCase();
    if (!hasValidMagicBytes(f.path, ext)) {
      cleanupUploadedFiles(collected);
      res.status(400).json({ error: 'Isi berkas tidak sesuai dengan format JPG, PNG, atau PDF yang sah.' });
      return;
    }
  }
  next();
}
