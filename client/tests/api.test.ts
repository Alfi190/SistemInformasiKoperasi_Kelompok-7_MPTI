import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDateID,
  formatPlafonLabel,
  formatRp,
  formatRpCompact,
  getCurrentPeriode,
  terbilangID,
} from '../src/lib/api';

describe('SI Koperasi PT ABC - Client Utility Unit Tests', () => {
  it('formats Rupiah currency cleanly for standard & compact displays', () => {
    assert.equal(formatRp(0), 'Rp 0');
    assert.equal(formatRp(2500000), 'Rp 2.500.000');
    assert.equal(formatRpCompact(14100000), 'Rp 14,1 Jt');
    assert.equal(formatRpCompact(10000000), 'Rp 10,0 Jt');
    assert.equal(formatRpCompact(1500000000), 'Rp 1,50 M');
    assert.equal(formatRpCompact(750000), 'Rp 750.000');
  });

  it('formats Indonesian dates and handles empty/invalid inputs safely', () => {
    assert.equal(formatDateID(null), '-');
    assert.equal(formatDateID('2026-04-15'), '15/04/2026');
    assert.equal(formatDateID('2026-12-07T10:30:00Z'), '07/12/2026');
  });

  it('converts Indonesian amounts to terbilang text accurately', () => {
    assert.equal(terbilangID(0), 'Nol Rupiah');
    assert.equal(terbilangID(1000), 'Seribu Rupiah');
    assert.equal(terbilangID(2500000), 'Dua Juta Lima Ratus Ribu Rupiah');
  });

  it('returns current period in MM/YYYY format', () => {
    assert.match(getCurrentPeriode(), /^\d{2}\/\d{4}$/);
  });

  it('formats loan plafon percentage with multiplier label accurately', () => {
    assert.equal(formatPlafonLabel(300), '300% (3x)');
    assert.equal(formatPlafonLabel(250), '250% (2,5x)');
    assert.equal(formatPlafonLabel(500), '500% (5x)');
    assert.equal(formatPlafonLabel(0), '0%');
  });

  it('guards NaN, Infinity, invalid strings, and trillion remainders safely', () => {
    assert.equal(formatRp('abc'), 'Rp 0');
    assert.equal(formatRp(Infinity), 'Rp 0');
    assert.equal(formatRpCompact(Infinity), 'Rp 0');
    assert.equal(terbilangID(Number.NaN), 'Nol Rupiah');
    assert.equal(terbilangID(Number.POSITIVE_INFINITY), 'Nol Rupiah');
    assert.equal(terbilangID(1_000_000_000_500), 'Satu Triliun Lima Ratus Rupiah');
  });
});
