import type { Request, Response, NextFunction } from 'express';

interface RateLimitEntry {
  timestamps: number[];
}

export function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const { windowMs, max, message } = options;
  const buckets = new Map<string, RateLimitEntry>();
  let lastCleanup = Date.now();

  const evictExpired = (now: number) => {
    for (const [k, v] of buckets.entries()) {
      const fresh = v.timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(k);
      } else {
        v.timestamps = fresh;
      }
    }
    lastCleanup = now;
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.DISABLE_RATE_LIMIT === '1') {
      next();
      return;
    }

    const now = Date.now();
    if (buckets.size > 500 || now - lastCleanup >= windowMs) {
      evictExpired(now);
    }

    const key = `${req.ip || 'unknown'}:${req.baseUrl}`;
    const entry = buckets.get(key) || { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

    if (entry.timestamps.length >= max) {
      res.status(429).json({ error: message });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);
    next();
  };
}
