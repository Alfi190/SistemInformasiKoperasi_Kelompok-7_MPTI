import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import ExcelJS from 'exceljs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koperasi-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.POLICY_PATH = path.join(tmpDir, 'policy.json');
process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads');
process.env.DISABLE_RATE_LIMIT = '1';
process.env.JWT_SECRET = 'test-secret-key-for-koperasi-pt-abc-2026';

let server: http.Server;
let baseUrl = '';
let dbRef: typeof import('../src/db/database.js').db;

async function login(username: string, password: string): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return { status: res.status, data: await res.json() };
}

function makePngBlob(): Blob {
  // Minimal valid 1x1 PNG header bytes
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
    0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
    0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
  return new Blob([bytes], { type: 'image/png' });
}

describe('SI Koperasi PT ABC - End-to-End API & Security Audit Tests', () => {
  before(async () => {
    const { initDatabase, db } = await import('../src/db/database.js');
    const { seedIfEmpty } = await import('../src/db/seed.js');
    const { createApp } = await import('../src/app.js');

    dbRef = db;
    initDatabase();
    seedIfEmpty();
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    try {
      dbRef?.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Public endpoints hide PII/salary and block dangerous file extensions', async () => {
    const listRes = await fetch(`${baseUrl}/api/public/personalia/list`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as any;
    assert.deepEqual(listJson.pegawai, []);
    assert.ok(listJson.policy.simpanan_pokok > 0);

    const checkRes = await fetch(`${baseUrl}/api/public/personalia/check-nip/19980412001`);
    assert.equal(checkRes.status, 200);
    const checkJson = (await checkRes.json()) as any;
    assert.equal(checkJson.pegawai.gaji_bersih, undefined);
    assert.equal(checkJson.pegawai.potongan_berjalan, undefined);
    assert.equal(checkJson.pegawai.alamat, undefined);
    assert.equal(checkJson.pegawai.no_telp, '081234567801');
    assert.equal(checkJson.pegawai.email, 'andi.pratama@ptabc.co.id');

    // Attempt XSS HTML upload on public register
    const fd = new FormData();
    fd.append('nip', '19990515007');
    fd.append('nik_ktp', '3216011505990007');
    fd.append('no_telp', '081234567807');
    fd.append('password', 'rahasia123');
    fd.append('lampiran_ktp', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'xss.html');
    fd.append('cara_bayar_simpok', 'Potong Gaji');
    fd.append('nominal_simpok', '100000');
    fd.append('konfirmasi_simpok', 'true');
    const upRes = await fetch(`${baseUrl}/api/public/anggota/register`, { method: 'POST', body: fd });
    assert.equal(upRes.status, 400);
  });

  it('2. Public self-registration requires Petugas activation & protects /api/uploads', async () => {
    const fd = new FormData();
    fd.append('nip', '19990515007');
    fd.append('nik_ktp', '3216011505990007');
    fd.append('no_telp', '081234567807');
    fd.append('email', 'citra@ptabc.co.id');
    fd.append('password', 'citra2026');
    fd.append('lampiran_ktp', makePngBlob(), 'ktp.png');
    fd.append('cara_bayar_simpok', 'Transfer');
    fd.append('nominal_simpok', '100000');
    fd.append('no_referensi_simpok', 'TRF-CITRA-01');
    fd.append('bank_asal_simpok', 'BCA');
    fd.append('bukti_simpanan_pokok', makePngBlob(), 'sp.png');
    fd.append('konfirmasi_simpok', 'true');

    const regRes = await fetch(`${baseUrl}/api/public/anggota/register`, { method: 'POST', body: fd });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as any;
    assert.equal(regJson.anggota.status_anggota, 'Non-Aktif');
    assert.equal(regJson.simpanan_pokok_awal.status, 'Menunggu Verifikasi');

    // Cannot login before activation
    const preLogin = await login('19990515007', 'citra2026');
    assert.equal(preLogin.status, 403);

    // Unauthenticated /api/uploads is blocked; other member is blocked; Petugas is allowed
    const ktpFile = regJson.anggota.lampiran_ktp as string;
    const unauthUpload = await fetch(`${baseUrl}/api/uploads/${encodeURIComponent(ktpFile)}`);
    assert.equal(unauthUpload.status, 401);

    const andiLogin = await login('19980412001', 'password123');
    const otherMemberUpload = await fetch(`${baseUrl}/api/uploads/${encodeURIComponent(ktpFile)}`, {
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
    });
    assert.equal(otherMemberUpload.status, 403);

    const petugasLogin = await login('petugas01', 'password123');
    const petugasUpload = await fetch(`${baseUrl}/api/uploads/${encodeURIComponent(ktpFile)}`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(petugasUpload.status, 200);

    // Petugas activates member -> SP verified, member can login with chosen password
    const actRes = await fetch(`${baseUrl}/api/anggota/${encodeURIComponent(regJson.anggota.no_anggota)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ status_anggota: 'Aktif' }),
    });
    assert.equal(actRes.status, 200);

    const postLogin = await login('19990515007', 'citra2026');
    assert.equal(postLogin.status, 200);

    // Change password works
    const chPwdRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${postLogin.data.token}`,
      },
      body: JSON.stringify({ old_password: 'citra2026', new_password: 'citraNew2026' }),
    });
    assert.equal(chPwdRes.status, 200);

    // Deactivating member syncs user account status to Non-Aktif
    const deactRes = await fetch(`${baseUrl}/api/anggota/${encodeURIComponent(regJson.anggota.no_anggota)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ status_anggota: 'Non-Aktif' }),
    });
    assert.equal(deactRes.status, 200);
    const blockedLogin = await login('19990515007', 'citraNew2026');
    assert.equal(blockedLogin.status, 403);
  });

  it('3. Simpanan sukarela by Anggota requires Petugas verification & records Sistem operator', async () => {
    const andiLogin = await login('19980412001', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    const balBeforeRes = await fetch(`${baseUrl}/api/saldo`, {
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
    });
    const balBefore = ((await balBeforeRes.json()) as any).anggota_balances[0].saldo_simpanan;

    const fd = new FormData();
    fd.append('jumlah_setoran', '500000');
    fd.append('cara_bayar', 'Transfer');
    fd.append('no_referensi', 'TRF-ANDI-500');
    fd.append('bank_asal', 'Mandiri');
    fd.append('bukti_lampiran', makePngBlob(), 'ss.png');

    const ssRes = await fetch(`${baseUrl}/api/simpanan/sukarela`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fd,
    });
    assert.equal(ssRes.status, 201);
    const ssJson = (await ssRes.json()) as any;
    assert.equal(ssJson.status_verifikasi, 'Menunggu Verifikasi');
    assert.equal(ssJson.o3, null);

    // Verify id_petugas belongs to Sistem Layanan Mandiri
    const txRow = dbRef.prepare(`SELECT id_petugas FROM simpanan WHERE no_transaksi = ?`).get(ssJson.no_transaksi) as any;
    const opRow = dbRef.prepare(`SELECT peran FROM petugas WHERE id_petugas = ?`).get(txRow.id_petugas) as any;
    assert.equal(opRow?.peran, 'Sistem');

    // Balance unchanged before verification
    const balMidRes = await fetch(`${baseUrl}/api/saldo`, {
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
    });
    const balMid = ((await balMidRes.json()) as any).anggota_balances[0].saldo_simpanan;
    assert.equal(balMid, balBefore);

    // Petugas approves deposit
    const verRes = await fetch(`${baseUrl}/api/simpanan/${encodeURIComponent(ssJson.no_transaksi)}/verifikasi`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ aksi: 'Setujui' }),
    });
    assert.equal(verRes.status, 200);

    const balAfterRes = await fetch(`${baseUrl}/api/saldo`, {
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
    });
    const balAfter = ((await balAfterRes.json()) as any).anggota_balances[0].saldo_simpanan;
    assert.equal(balAfter, balBefore + 500000);
  });

  it('4. Multi-loan plafon check, NaN rejection, sequential installment, rounding, and [O7] accuracy', async () => {
    const andiLogin = await login('19980412001', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    // Andi balance is now 3,000,000 => 300% (3x) kelipatan simpanan plafon = 9,000,000
    // Apply loan #1: Rp 4,600,000 (> 100% savings, within 3x plafon & 35% THP) for 3 months (est cicilan = 1,533,333 + 46,000 = 1,579,333)
    const fd1 = new FormData();
    fd1.append('jumlah_diajukan', '4600000');
    fd1.append('tenor_bulan', '3');
    fd1.append('tujuan_pinjaman', 'Renovasi');
    fd1.append('dokumen_pendukung', makePngBlob(), 'slip.png');
    const l1Res = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fd1,
    });
    assert.equal(l1Res.status, 201);
    const l1Json = (await l1Res.json()) as any;

    // NaN decision input must return 400
    const badDecRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(l1Json.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 'not-a-number' }),
    });
    assert.equal(badDecRes.status, 400);

    // Valid decision
    const okDecRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(l1Json.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ keputusan: 'Disetujui' }),
    });
    assert.equal(okDecRes.status, 200);

    // Loan #2 exceeding remaining 300% plafon (9,000,000 - 4,600,000 = 4,400,000) while <= Kas & <= 35% THP must fail
    const fd2 = new FormData();
    fd2.append('jumlah_diajukan', '4500000');
    fd2.append('tenor_bulan', '24');
    fd2.append('dokumen_pendukung', makePngBlob(), 'slip2.png');
    const l2Res = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fd2,
    });
    assert.equal(l2Res.status, 400);

    // Out-of-order manual installment #2 before #1 must fail
    const fdOut = new FormData();
    fdOut.append('no_pinjaman', l1Json.no_pinjaman);
    fdOut.append('angsuran_ke', '2');
    fdOut.append('pokok_dibayar', '1533333');
    fdOut.append('jasa_dibayar', '46000');
    fdOut.append('cara_bayar', 'Transfer');
    fdOut.append('bukti_bayar', makePngBlob(), 'b2.png');
    const outRes = await fetch(`${baseUrl}/api/cicilan/manual`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fdOut,
    });
    assert.equal(outRes.status, 400);

    // Negative nominal rejected
    const fdNeg = new FormData();
    fdNeg.append('no_pinjaman', l1Json.no_pinjaman);
    fdNeg.append('angsuran_ke', '1');
    fdNeg.append('pokok_dibayar', '-100000');
    fdNeg.append('jasa_dibayar', '200000');
    fdNeg.append('cara_bayar', 'Transfer');
    fdNeg.append('bukti_bayar', makePngBlob(), 'neg.png');
    const negRes = await fetch(`${baseUrl}/api/cicilan/manual`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fdNeg,
    });
    assert.equal(negRes.status, 400);

    // Pay all 3 installments via payroll deduction -> final rounding clears 1,600,000 completely to 0
    for (let ke = 1; ke <= 3; ke += 1) {
      const pgRes = await fetch(`${baseUrl}/api/cicilan/tarik-penggajian`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${petugasLogin.data.token}`,
        },
        body: JSON.stringify({ no_pinjaman: l1Json.no_pinjaman, cicilan_ke: ke, allow_early: true }),
      });
      assert.equal(pgRes.status, 200);
      const pgJson = (await pgRes.json()) as any;
      assert.equal(pgJson.status_realisasi, 'Terkonfirmasi');

      // Check [O7] accuracy after each payment
      const o7Res = await fetch(`${baseUrl}/api/reports/data/O7?no_pinjaman=${encodeURIComponent(l1Json.no_pinjaman)}`, {
        headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
      });
      const o7Json = (await o7Res.json()) as any;
      assert.equal(o7Json.items[0].sisa_jumlah_cicilan, 3 - ke);
      if (ke === 3) {
        assert.equal(o7Json.items[0].sisa_pokok_pinjaman, 0);
        assert.equal(o7Json.items[0].status_pinjaman, 'Lunas');
      }
    }
  });

  it('5. Reports Excel O8 includes schedule, Admin account removed, Pimpinan self-disable guard, and policy validation', async () => {
    const adminAttempt = await login('admin', 'password123');
    assert.equal(adminAttempt.status, 401);
    const pimpinanLogin = await login('pimpinan01', 'password123');

    // Pimpinan cannot deactivate self
    const selfDisable = await fetch(`${baseUrl}/api/users/${pimpinanLogin.data.user.id_user}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ status_akun: 'Non-Aktif' }),
    });
    assert.equal(selfDisable.status, 400);

    // Invalid policy rejected (must be within 200%-500% kelipatan simpanan and 1%-50% THP)
    const badPolicyLow = await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ plafon_persen: 150 }),
    });
    assert.equal(badPolicyLow.status, 400);

    const badPolicyHigh = await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ plafon_persen: 600 }),
    });
    assert.equal(badPolicyHigh.status, 400);

    const badRasio = await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ rasio_gaji_maks_persen: 70 }),
    });
    assert.equal(badRasio.status, 400);

    // Valid policy update within 200%-500% succeeds, then restore to default 300%
    const okPolicyUpdate = await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ plafon_persen: 400 }),
    });
    assert.equal(okPolicyUpdate.status, 200);
    await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ plafon_persen: 300 }),
    });

    // Pimpinan logs include RIWAYAT_SALDO
    const pimpinanLogsRes = await fetch(`${baseUrl}/api/logs`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    assert.equal(pimpinanLogsRes.status, 200);
    const pimpinanLogsJson = (await pimpinanLogsRes.json()) as any;
    assert.equal(pimpinanLogsJson.logs.some((l: any) => l.kategori === 'RIWAYAT_SALDO'), true);

    // Pimpinan O1 includes simpok nominal
    const pimpinanO1Res = await fetch(`${baseUrl}/api/reports/data/O1`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    const pimpinanO1Json = (await pimpinanO1Res.json()) as any;
    assert.notEqual(pimpinanO1Json.items[0].simpok_nominal, null);

    // Excel export O8 rejects query token & works with Bearer header containing schedule rows
    const noHeaderExcel = await fetch(`${baseUrl}/api/reports/export/excel?code=O8&token=${encodeURIComponent(pimpinanLogin.data.token)}`);
    assert.equal(noHeaderExcel.status, 401);

    const o8ExcelRes = await fetch(`${baseUrl}/api/reports/export/excel?code=O8`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    assert.equal(o8ExcelRes.status, 200);
    const buf = Buffer.from(await o8ExcelRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];
    assert.ok(ws.rowCount > 6, 'Excel O8 should include loan header + installment schedule rows');
  });

  it('6. [RES-02] Upload magic-byte check rejects spoofed PNG/PDF content with 400', async () => {
    const andiLogin = await login('19980412001', 'password123');
    const fd = new FormData();
    fd.append('jumlah_setoran', '100000');
    fd.append('cara_bayar', 'Transfer');
    fd.append('no_referensi', 'SPOOF-001');
    fd.append('bank_asal', 'BCA');
    fd.append('bukti_lampiran', new Blob(['#!/bin/sh\necho fake png'], { type: 'image/png' }), 'fake.png');

    const res = await fetch(`${baseUrl}/api/simpanan/sukarela`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fd,
    });
    assert.equal(res.status, 400);
    const json = (await res.json()) as any;
    assert.match(json.error, /tidak sesuai|sah|Signature/i);
  });

  it('7. [NEW-01 & NEW-03] Tarik-penggajian blocked while manual payment is pending verification; rejection resets bukti_bayar', async () => {
    const andiLogin = await login('19980412001', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    // Create & approve a fresh 3-month loan so Tests 7 & 8 are independent
    const fdLoan = new FormData();
    fdLoan.append('jumlah_diajukan', '900000');
    fdLoan.append('tenor_bulan', '3');
    fdLoan.append('tujuan_pinjaman', 'Kebutuhan Pendidikan');
    fdLoan.append('dokumen_pendukung', makePngBlob(), 'slip-7.png');
    const createLoanRes = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fdLoan,
    });
    assert.equal(createLoanRes.status, 201);
    const createdLoan = (await createLoanRes.json()) as any;
    const approveRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(createdLoan.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 900000 }),
    });
    assert.equal(approveRes.status, 200);

    const cRes = await fetch(`${baseUrl}/api/cicilan`, {
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
    });
    const cJson = (await cRes.json()) as any;
    const unpaid = cJson.cicilan.find((c: any) => c.no_pinjaman === createdLoan.no_pinjaman && c.status_cicilan === 'Belum Bayar');
    assert.ok(unpaid, 'Should have an unpaid installment from fresh loan');

    const fd = new FormData();
    fd.append('no_pinjaman', unpaid.no_pinjaman);
    fd.append('angsuran_ke', String(unpaid.cicilan_ke));
    fd.append('pokok_dibayar', '300000');
    fd.append('jasa_dibayar', '9000');
    fd.append('cara_bayar', 'Transfer');
    fd.append('tgl_bayar', new Date().toISOString().slice(0, 10));
    fd.append('bukti_bayar', makePngBlob(), 'manual-cicilan.png');

    const manualRes = await fetch(`${baseUrl}/api/cicilan/manual`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andiLogin.data.token}` },
      body: fd,
    });
    assert.equal(manualRes.status, 201);

    // Petugas must NOT be able to run tarik-penggajian while manual verification is pending
    const tarikBlocked = await fetch(`${baseUrl}/api/cicilan/tarik-penggajian`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({
        no_pinjaman: unpaid.no_pinjaman,
        cicilan_ke: unpaid.cicilan_ke,
        allow_early: true,
      }),
    });
    assert.equal(tarikBlocked.status, 400);
    const tarikErr = (await tarikBlocked.json()) as any;
    assert.match(tarikErr.error, /Menunggu Verifikasi/i);

    // Petugas rejects manual payment -> bukti_bayar must be cleared to NULL
    const rejectRes = await fetch(
      `${baseUrl}/api/cicilan/${encodeURIComponent(unpaid.no_pinjaman)}/${unpaid.cicilan_ke}/verifikasi`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${petugasLogin.data.token}`,
        },
        body: JSON.stringify({ aksi: 'Tolak', alasan_penolakan: 'Nominal kurang' }),
      }
    );
    assert.equal(rejectRes.status, 200);

    const rowAfterReject = dbRef
      .prepare(`SELECT status_verifikasi, bukti_bayar FROM cicilan WHERE no_pinjaman = ? AND cicilan_ke = ?`)
      .get(unpaid.no_pinjaman, unpaid.cicilan_ke) as any;
    assert.equal(rowAfterReject.status_verifikasi, 'Ditolak');
    assert.equal(rowAfterReject.bukti_bayar, null);
  });

  it('8. [NEW-02] Future-month tarik-penggajian requires allow_early & batch cicilan [I5] preview/confirm works', async () => {
    const petugasLogin = await login('petugas01', 'password123');
    const nowMonth = new Date().toISOString().slice(0, 7);

    // Find a future-month unpaid installment
    const futureRow = dbRef
      .prepare(
        `SELECT no_pinjaman, cicilan_ke, tgl_jatuh_tempo FROM cicilan
         WHERE status_cicilan = 'Belum Bayar' AND status_verifikasi != 'Menunggu Verifikasi' AND substr(tgl_jatuh_tempo, 1, 7) > ?
         ORDER BY cicilan_ke ASC LIMIT 1`
      )
      .get(nowMonth) as any;
    assert.ok(futureRow, 'Expected at least one future-month installment');

    const earlyBlocked = await fetch(`${baseUrl}/api/cicilan/tarik-penggajian`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({
        no_pinjaman: futureRow.no_pinjaman,
        cicilan_ke: futureRow.cicilan_ke,
      }),
    });
    assert.equal(earlyBlocked.status, 400);
    const earlyJson = (await earlyBlocked.json()) as any;
    assert.equal(earlyJson.requires_early_confirm, true);

    // Batch preview for future period including that installment
    const [yr, mo] = String(futureRow.tgl_jatuh_tempo).split('-');
    const periode = `${mo}/${yr}`;
    const prevRes = await fetch(`${baseUrl}/api/cicilan/batch/preview?periode=${encodeURIComponent(periode)}`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(prevRes.status, 200);
    const prevJson = (await prevRes.json()) as any;
    assert.ok(prevJson.items.length >= 1, 'Batch preview should list unpaid due installments up to periode');

    const confRes = await fetch(`${baseUrl}/api/cicilan/batch/confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ periode }),
    });
    assert.equal(confRes.status, 200);
    const confJson = (await confRes.json()) as any;
    assert.ok(confJson.confirmed_count + confJson.delayed_count >= 1);
  });

  it('9. [NEW-04 & NEW-08] Pimpinan role change syncs petugas.peran; empty no_telp rejected; menunggu_aktivasi exposed', async () => {
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    // Update Petugas role -> verify petugas.peran updated too, then revert back
    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    assert.equal(usersRes.status, 200);
    const usersJson = (await usersRes.json()) as any;
    const petugasUser = usersJson.users.find((u: any) => u.username === 'petugas01');
    assert.ok(petugasUser && petugasUser.id_petugas);

    const roleUpdateRes = await fetch(`${baseUrl}/api/users/${petugasUser.id_user}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ role: 'Pimpinan' }),
    });
    assert.equal(roleUpdateRes.status, 200);
    const petugasRow = dbRef.prepare(`SELECT peran FROM petugas WHERE id_petugas = ?`).get(petugasUser.id_petugas) as any;
    assert.equal(petugasRow.peran, 'Pimpinan');

    // Revert role back to Petugas
    await fetch(`${baseUrl}/api/users/${petugasUser.id_user}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ role: 'Petugas' }),
    });

    // Empty no_telp rejected on PATCH /api/anggota/:no_anggota
    const emptyTelpRes = await fetch(`${baseUrl}/api/anggota/AGT-001`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ no_telp: '   ' }),
    });
    assert.equal(emptyTelpRes.status, 400);

    // GET /api/anggota includes menunggu_aktivasi boolean
    const listRes = await fetch(`${baseUrl}/api/anggota`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    const listJson = (await listRes.json()) as any;
    assert.equal(typeof listJson.anggota[0].menunggu_aktivasi, 'boolean');
  });

  it('10. [NEW-07 & RES-03] Period-filtered O4 and formatted Excel headers for O1, O7, O9', async () => {
    const pimpinanLogin = await login('pimpinan01', 'password123');

    const o4PastRes = await fetch(`${baseUrl}/api/reports/data/O4?periode=01/2020`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    assert.equal(o4PastRes.status, 200);
    const o4PastJson = (await o4PastRes.json()) as any;
    assert.equal(o4PastJson.summary.total_simpanan, 0);
    assert.equal(o4PastJson.items.length, 0);

    for (const [code, expectedHeader] of [
      ['O1', 'No. Anggota'],
      ['O7', 'No. Kuitansi'],
      ['O9', 'Komponen Operasional'],
    ] as const) {
      const excelRes = await fetch(`${baseUrl}/api/reports/export/excel?code=${code}`, {
        headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
      });
      assert.equal(excelRes.status, 200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(await excelRes.arrayBuffer()) as any);
      const ws = wb.worksheets[0];
      const allHeaderCells = [1, 2, 3, 4, 5].flatMap((r) => (ws.getRow(r).values as unknown[]) || []);
      assert.ok(
        allHeaderCells.some((v) => String(v || '').includes(expectedHeader)),
        `Excel ${code} should contain formatted header "${expectedHeader}"`
      );
    }
  });

  it('11. [NEW-05 & NEW-06] Pinjaman includes sisa_plafon_tersedia & Simpanan preview includes gaji_tersedia', async () => {
    const petugasLogin = await login('petugas01', 'password123');

    const pinRes = await fetch(`${baseUrl}/api/pinjaman`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(pinRes.status, 200);
    const pinJson = (await pinRes.json()) as any;
    if (pinJson.pinjaman.length > 0) {
      assert.equal(typeof pinJson.pinjaman[0].sisa_plafon_tersedia, 'number');
      assert.equal(typeof pinJson.pinjaman[0].kapasitas_angsuran_tersisa, 'number');
    }

    const pgRes = await fetch(`${baseUrl}/api/simpanan/potong-gaji/preview?periode=12/2099`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(pgRes.status, 200);
    const pgJson = (await pgRes.json()) as any;
    assert.ok(pgJson.items.length > 0);
    assert.equal(typeof pgJson.items[0].gaji_tersedia, 'number');
    assert.equal(typeof pgJson.items[0].cukup_gaji, 'boolean');
  });

  it('12. [REALTIME] SSE and persisted notifications reach Petugas, Pimpinan, and Anggota cleanly', async () => {
    const petugasLogin = await login('petugas01', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const anggotaLogin = await login('19960811002', 'password123');

    // Open real-time SSE stream as Petugas
    const ac = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/notifikasi/stream`, {
      headers: {
        Authorization: `Bearer ${petugasLogin.data.token}`,
        Accept: 'text/event-stream',
      },
      signal: ac.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder('utf-8');
    let sseBuffer = '';

    const readUntilMatch = async (needle: string): Promise<string> => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        if (sseBuffer.includes(needle)) return sseBuffer;
        const chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`SSE timeout waiting for ${needle}`)), 3000)),
        ]);
        if (chunk.done) break;
        sseBuffer += decoder.decode(chunk.value, { stream: true });
      }
      assert.ok(sseBuffer.includes(needle), `Expected SSE stream to receive "${needle}", got: ${sseBuffer}`);
      return sseBuffer;
    };

    try {
      await readUntilMatch('event: connected');

      // 1. Anggota submits Simpanan Sukarela -> Petugas receives real-time SSE notification
      const fdSs = new FormData();
      fdSs.append('no_anggota', 'AGT-2026-0002');
      fdSs.append('jumlah_setoran', '150000');
      fdSs.append('cara_bayar', 'Transfer');
      fdSs.append('no_referensi', 'TRF-NOTIF-01');
      fdSs.append('bukti_lampiran', makePngBlob(), 'bukti-notif.png');

      const ssRes = await fetch(`${baseUrl}/api/simpanan/sukarela`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
        body: fdSs,
      });
      assert.equal(ssRes.status, 201);
      const ssJson = (await ssRes.json()) as any;
      await readUntilMatch(ssJson.no_transaksi);

      // 2. Petugas approves Simpanan Sukarela -> Anggota receives notification
      const verRes = await fetch(`${baseUrl}/api/simpanan/${encodeURIComponent(ssJson.no_transaksi)}/verifikasi`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${petugasLogin.data.token}`,
        },
        body: JSON.stringify({ aksi: 'Setujui' }),
      });
      assert.equal(verRes.status, 200);

      // 3. Anggota applies Loan -> Pimpinan receives notification
      const fdLoan = new FormData();
      fdLoan.append('no_anggota', 'AGT-2026-0002');
      fdLoan.append('jumlah_diajukan', '800000');
      fdLoan.append('tenor_bulan', '3');
      fdLoan.append('tujuan_pinjaman', 'Uji notifikasi realtime');
      fdLoan.append('dokumen_pendukung', makePngBlob(), 'slip-notif.png');

      const loanRes = await fetch(`${baseUrl}/api/pinjaman`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
        body: fdLoan,
      });
      assert.equal(loanRes.status, 201);
      const loanJson = (await loanRes.json()) as any;

      const pengNotifsRes = await fetch(`${baseUrl}/api/notifikasi`, {
        headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
      });
      assert.equal(pengNotifsRes.status, 200);
      const pengNotifs = (await pengNotifsRes.json()) as any;
      const loanReqNotif = pengNotifs.notifications.find(
        (n: any) => n.referensi_id === loanJson.no_pinjaman && n.target_nav === 'keputusan'
      );
      assert.ok(loanReqNotif, 'Pimpinan should receive loan decision notification');

      // 4. Pimpinan approves Loan -> Anggota receives approval notification & Petugas receives active installment notice
      const decRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(loanJson.no_pinjaman)}/keputusan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pimpinanLogin.data.token}`,
        },
        body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 800000, tenor_bulan: 3 }),
      });
      assert.equal(decRes.status, 200);
      await readUntilMatch('Pinjaman Baru Disetujui Pimpinan');

      const angNotifsRes = await fetch(`${baseUrl}/api/notifikasi`, {
        headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
      });
      const angNotifs = (await angNotifsRes.json()) as any;
      assert.ok(
        angNotifs.notifications.some((n: any) => n.judul === 'Setoran Simpanan Anda Diterima' && n.referensi_id === ssJson.no_transaksi),
        'Anggota should receive deposit acceptance notification'
      );
      assert.ok(
        angNotifs.notifications.some((n: any) => n.judul === 'Permohonan Pinjaman Anda Disetujui' && n.referensi_id === loanJson.no_pinjaman),
        'Anggota should receive loan approval notification'
      );
      assert.ok(
        !angNotifs.notifications.some((n: any) => n.id_notifikasi === loanReqNotif.id_notifikasi),
        'Anggota must not see Pimpinan notifications'
      );

      // 5. Mark single read & read-all
      const firstAngNotifId = angNotifs.notifications[0].id_notifikasi;
      const patchRead = await fetch(`${baseUrl}/api/notifikasi/${firstAngNotifId}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
      });
      assert.equal(patchRead.status, 200);

      const readAllRes = await fetch(`${baseUrl}/api/notifikasi/read-all`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
      });
      assert.equal(readAllRes.status, 200);
      const readAllJson = (await readAllRes.json()) as any;
      assert.equal(readAllJson.unread_count, 0);
    } finally {
      ac.abort();
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
    }
  });

  it('13. Users can login with Nama Lengkap (case-insensitive), No. Anggota, Email, or Username/NIP', async () => {
    const byName = await login('andi pratama', 'password123');
    assert.equal(byName.status, 200);
    assert.equal(byName.data.user.username, '19980412001');
    assert.equal(byName.data.user.role, 'Anggota');

    const byManagerName = await login('Hendra Wijaya', 'password123');
    assert.equal(byManagerName.status, 200);
    assert.equal(byManagerName.data.user.role, 'Pimpinan');

    const byNoAnggota = await login('AGT-2026-0001', 'password123');
    assert.equal(byNoAnggota.status, 200);
    assert.equal(byNoAnggota.data.user.no_anggota, 'AGT-2026-0001');

    const wrongPass = await login('Andi Pratama', 'salah123');
    assert.equal(wrongPass.status, 401);
  });

  it('14. Kelipatan simpanan (3x) loan > savings triggers HRD resign settlement calculation and blocks resigned loan', async () => {
    const rahmatLogin = await login('19950325003', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    // Rahmat has Rp 2,500,000 savings -> 300% (3x) plafon = Rp 7,500,000. Borrow Rp 4,000,000 (> savings).
    const fdLoan = new FormData();
    fdLoan.append('jumlah_diajukan', '4000000');
    fdLoan.append('tenor_bulan', '6');
    fdLoan.append('tujuan_pinjaman', 'Biaya Pendidikan Anak');
    fdLoan.append('dokumen_pendukung', makePngBlob(), 'slip-rahmat.png');
    const applyRes = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${rahmatLogin.data.token}` },
      body: fdLoan,
    });
    assert.equal(applyRes.status, 201);
    const applyJson = (await applyRes.json()) as any;

    const approveRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(applyJson.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ keputusan: 'Disetujui' }),
    });
    assert.equal(approveRes.status, 200);

    // HRD/Pimpinan marks Rahmat as Non-Aktif (resign) -> settlement splits savings (2.5M) + HRD severance/last salary (1.5M)
    const resignRes = await fetch(`${baseUrl}/api/pegawai/19950325003`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ status_pegawai: 'Non-Aktif' }),
    });
    assert.equal(resignRes.status, 200);
    const resignJson = (await resignRes.json()) as any;
    assert.ok(resignJson.settlement_hrd, 'Expected HRD settlement breakdown for resigned employee with unpaid loan');
    assert.equal(resignJson.settlement_hrd.sisa_pinjaman, 4000000);
    assert.equal(resignJson.settlement_hrd.saldo_simpanan, 2500000);
    assert.equal(resignJson.settlement_hrd.potong_simpanan, 2500000);
    assert.equal(resignJson.settlement_hrd.potong_pesangon_hrd, 1500000);
    assert.equal(resignJson.settlement_hrd.sisa_simpanan_dikembalikan, 0);
    assert.match(resignJson.message, /pesangon\/gaji terakhir melalui HRD/i);

    // Petugas must receive notification about resign settlement
    const petugasNotifsRes = await fetch(`${baseUrl}/api/notifikasi`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    const petugasNotifs = (await petugasNotifsRes.json()) as any;
    assert.ok(
      petugasNotifs.notifications.some(
        (n: any) => n.judul === 'Tindak Lanjut Penyelesaian Pinjaman Karyawan Resign' && n.referensi_id === 'AGT-2026-0003'
      ),
      'Petugas should receive real-time resign settlement notification'
    );

    // Resigned employee (status_pegawai = Non-Aktif) must be blocked from applying for a new loan
    const fdBlocked = new FormData();
    fdBlocked.append('jumlah_diajukan', '500000');
    fdBlocked.append('tenor_bulan', '3');
    fdBlocked.append('dokumen_pendukung', makePngBlob(), 'slip-resign.png');
    const blockedRes = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${rahmatLogin.data.token}` },
      body: fdBlocked,
    });
    assert.equal(blockedRes.status, 400);
    const blockedJson = (await blockedRes.json()) as any;
    assert.match(blockedJson.error, /Non-Aktif|resign/i);

    // Monthly payroll deduction [I5] must reject resigned employee and exclude them from batch payroll
    const tarikResignRes = await fetch(`${baseUrl}/api/cicilan/tarik-penggajian`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${petugasLogin.data.token}`,
      },
      body: JSON.stringify({ no_pinjaman: applyJson.no_pinjaman, cicilan_ke: 1, allow_early: true }),
    });
    assert.equal(tarikResignRes.status, 400);
    const tarikResignJson = (await tarikResignRes.json()) as any;
    assert.match(tarikResignJson.error, /Non-Aktif|resign|HRD/i);

    const batchResignRes = await fetch(`${baseUrl}/api/cicilan/batch/preview?periode=12/2099`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(batchResignRes.status, 200);
    const batchResignJson = (await batchResignRes.json()) as any;
    assert.ok(
      !batchResignJson.items.some((it: any) => it.no_pinjaman === applyJson.no_pinjaman),
      'Resigned employee loan must be excluded from automatic monthly payroll batch'
    );

    // Restore Rahmat status to Aktif
    await fetch(`${baseUrl}/api/pegawai/19950325003`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ status_pegawai: 'Aktif' }),
    });
  });

  it('15. Loan rejection [O5] keeps cash intact, creates zero installments, sends danger rejection notif, and blocks ambiguous approve+reason', async () => {
    const dewiLogin = await login('19971209005', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');

    const kasBeforeRes = await fetch(`${baseUrl}/api/saldo`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    const kasBefore = ((await kasBeforeRes.json()) as any).koperasi_summary.saldo_kas_koperasi;

    const fd = new FormData();
    fd.append('jumlah_diajukan', '500000');
    fd.append('tenor_bulan', '3');
    fd.append('tujuan_pinjaman', 'Kebutuhan Mendadak');
    fd.append('dokumen_pendukung', makePngBlob(), 'slip-dewi.png');
    const applyRes = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dewiLogin.data.token}` },
      body: fd,
    });
    assert.equal(applyRes.status, 201);
    const applyJson = (await applyRes.json()) as any;

    // Ambiguous request: Disetujui with non-empty alasan_penolakan must be blocked with 400
    const ambigRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(applyJson.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        keputusan: 'Disetujui',
        alasan_penolakan: 'Belum memenuhi syarat dokumen',
      }),
    });
    assert.equal(ambigRes.status, 400);

    // Proper rejection
    const rejRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(applyJson.no_pinjaman)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        keputusan: 'Ditolak',
        alasan_penolakan: 'Dokumen slip gaji belum lengkap',
      }),
    });
    assert.equal(rejRes.status, 200);

    const loanRow = dbRef.prepare(`SELECT status_pinjaman, jumlah_pinjaman, alasan_penolakan FROM pinjaman WHERE no_pinjaman = ?`).get(applyJson.no_pinjaman) as any;
    assert.equal(loanRow.status_pinjaman, 'Ditolak');
    assert.equal(loanRow.jumlah_pinjaman, 0);
    assert.equal(loanRow.alasan_penolakan, 'Dokumen slip gaji belum lengkap');

    const cicCount = (dbRef.prepare(`SELECT COUNT(*) AS cnt FROM cicilan WHERE no_pinjaman = ?`).get(applyJson.no_pinjaman) as any).cnt;
    assert.equal(Number(cicCount), 0);

    const kasAfterRes = await fetch(`${baseUrl}/api/saldo`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    const kasAfter = ((await kasAfterRes.json()) as any).koperasi_summary.saldo_kas_koperasi;
    assert.equal(kasAfter, kasBefore);

    const dewiNotifsRes = await fetch(`${baseUrl}/api/notifikasi`, {
      headers: { Authorization: `Bearer ${dewiLogin.data.token}` },
    });
    const dewiNotifs = ((await dewiNotifsRes.json()) as any).notifications;
    assert.ok(
      dewiNotifs.some((n: any) => n.referensi_id === applyJson.no_pinjaman && n.judul === 'Permohonan Pinjaman Anda Ditolak' && n.tipe === 'danger'),
      'Member should receive danger rejection notification'
    );
    assert.ok(
      !dewiNotifs.some((n: any) => n.referensi_id === applyJson.no_pinjaman && n.judul === 'Permohonan Pinjaman Anda Disetujui'),
      'Member must NOT receive approval notification for rejected loan'
    );
  });

  it('16. Security & validation audit regressions: whitespace login blocked, strict periods, O9 catatan, Anggota kas isolation', async () => {
    // 1. Whitespace login must return 400 (never match NULL columns as Pimpinan)
    const wsLogin = await login('   ', 'password123');
    assert.equal(wsLogin.status, 400);

    // Non-string login payload returns 400 instead of 500
    const nonStrRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 12345, password: 'password123' }),
    });
    assert.equal(nonStrRes.status, 400);

    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');
    const anggotaLogin = await login('19980412001', 'password123');

    // 2. Invalid month/format periode rejected with 400
    for (const badUrl of [
      '/api/reports/data/O9?periode=13/2026',
      '/api/reports/data/O9?periode=abc',
      '/api/simpanan/potong-gaji/preview?periode=13/2026',
      '/api/cicilan/batch/preview?periode=00/2026',
    ]) {
      const r = await fetch(`${baseUrl}${badUrl}`, {
        headers: {
          Authorization: `Bearer ${badUrl.includes('O9') ? pimpinanLogin.data.token : petugasLogin.data.token}`,
        },
      });
      assert.equal(r.status, 400, `Expected 400 for invalid period on ${badUrl}`);
    }

    // 3. O9 Disahkan with catatan mentioning "Perlu Perbaikan" must remain Disahkan (and normalize YYYY-MM == MM/YYYY)
    const sahRes = await fetch(`${baseUrl}/api/reports/o9/pengesahan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        periode_laporan: '2026-08',
        status_pengesahan: 'Disahkan',
        catatan: 'Sudah menindaklanjuti catatan Perlu Perbaikan bulan lalu',
      }),
    });
    assert.equal(sahRes.status, 200);

    const o9Check = await fetch(`${baseUrl}/api/reports/data/O9?periode=08/2026`, {
      headers: { Authorization: `Bearer ${pimpinanLogin.data.token}` },
    });
    assert.equal(o9Check.status, 200);
    const o9Json = (await o9Check.json()) as any;
    assert.equal(o9Json.status_pengesahan, 'Disahkan');

    // 4. Anggota never receives global saldo_kas_snapshot on /api/pinjaman, O5, or O8
    const angLoansRes = await fetch(`${baseUrl}/api/pinjaman`, {
      headers: { Authorization: `Bearer ${anggotaLogin.data.token}` },
    });
    const angLoans = ((await angLoansRes.json()) as any).pinjaman;
    for (const l of angLoans) {
      assert.equal(l.saldo_kas_snapshot, null);
    }
    const angO5 = ((await (await fetch(`${baseUrl}/api/reports/data/O5`, { headers: { Authorization: `Bearer ${anggotaLogin.data.token}` } })).json()) as any).items;
    for (const l of angO5) {
      assert.equal(l.saldo_kas_snapshot, null);
    }
    const angO8 = ((await (await fetch(`${baseUrl}/api/reports/data/O8`, { headers: { Authorization: `Bearer ${anggotaLogin.data.token}` } })).json()) as any).items;
    for (const l of angO8) {
      assert.equal(l.saldo_kas_snapshot, null);
    }
  });

  it('17. Loan math, date validation, final-installment guard, and O7 Pelunasan Dipercepat integrity', async () => {
    const dewiLogin = await login('19971209005', 'password123');
    const pimpinanLogin = await login('pimpinan01', 'password123');
    const petugasLogin = await login('petugas01', 'password123');

    const fd = new FormData();
    fd.append('jumlah_diajukan', '1000000');
    fd.append('tenor_bulan', '3');
    fd.append('tujuan_pinjaman', 'Uji 0% bunga & pelunasan');
    fd.append('dokumen_pendukung', makePngBlob(), 'slip-zero.png');
    const applyRes = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dewiLogin.data.token}` },
      body: fd,
    });
    assert.equal(applyRes.status, 201);
    const { no_pinjaman: noPinj } = (await applyRes.json()) as any;

    // Invalid calendar date must be rejected with 400
    const badDateRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(noPinj)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        keputusan: 'Disetujui',
        jumlah_disetujui: 1000000,
        tenor_bulan: 3,
        bunga_persen: 0,
        tgl_pencairan: '2026-02-31',
      }),
    });
    assert.equal(badDateRes.status, 400);

    // Zero-principal installment when interest > 0 must be rejected with 400
    const zeroPokokRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(noPinj)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        keputusan: 'Disetujui',
        jumlah_disetujui: 1000000,
        tenor_bulan: 10,
        bunga_persen: 10,
        nilai_cicilan: 100000,
      }),
    });
    assert.equal(zeroPokokRes.status, 400);

    // 0% interest with non-divisible amount (1_000_000 / 3) must succeed cleanly
    const okZeroRes = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(noPinj)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({
        keputusan: 'Disetujui',
        jumlah_disetujui: 1000000,
        tenor_bulan: 3,
        bunga_persen: 0,
        tgl_pencairan: '2026-04-15',
      }),
    });
    assert.equal(okZeroRes.status, 200);

    // Pay off early via Pelunasan Dipercepat on installment 1
    const fdEarly = new FormData();
    fdEarly.append('no_pinjaman', noPinj);
    fdEarly.append('angsuran_ke', '1');
    fdEarly.append('pokok_dibayar', '1000000');
    fdEarly.append('jasa_dibayar', '0');
    fdEarly.append('cara_bayar', 'Pelunasan Dipercepat');
    fdEarly.append('bukti_bayar', makePngBlob(), 'lunas-early.png');
    const earlyRes = await fetch(`${baseUrl}/api/cicilan/manual`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
      body: fdEarly,
    });
    assert.equal(earlyRes.status, 201);

    // O7 must return ONLY the actual paid receipt (exclude Rp 0 closed installments)
    const o7Res = await fetch(`${baseUrl}/api/reports/data/O7?no_pinjaman=${encodeURIComponent(noPinj)}`, {
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
    });
    assert.equal(o7Res.status, 200);
    const o7Json = (await o7Res.json()) as any;
    assert.equal(o7Json.items.length, 1);
    assert.equal(o7Json.items[0].jumlah_dibayar, 1000000);

    // Final installment with insufficient principal must be blocked with 400 (cannot mark loan Lunas with unpaid pokok)
    const fd1 = new FormData();
    fd1.append('jumlah_diajukan', '300000');
    fd1.append('tenor_bulan', '1');
    fd1.append('tujuan_pinjaman', 'Uji guard angsuran terakhir');
    fd1.append('dokumen_pendukung', makePngBlob(), 'slip-last.png');
    const apply1 = await fetch(`${baseUrl}/api/pinjaman`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dewiLogin.data.token}` },
      body: fd1,
    });
    assert.equal(apply1.status, 201);
    const { no_pinjaman: noPinj1 } = (await apply1.json()) as any;

    const app1 = await fetch(`${baseUrl}/api/pinjaman/${encodeURIComponent(noPinj1)}/keputusan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanLogin.data.token}`,
      },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 300000, tenor_bulan: 1 }),
    });
    assert.equal(app1.status, 200);

    const fdUnderpay = new FormData();
    fdUnderpay.append('no_pinjaman', noPinj1);
    fdUnderpay.append('angsuran_ke', '1');
    fdUnderpay.append('pokok_dibayar', '0');
    fdUnderpay.append('jasa_dibayar', '3000');
    fdUnderpay.append('cara_bayar', 'Transfer');
    fdUnderpay.append('bukti_bayar', makePngBlob(), 'underpay.png');
    const underpayRes = await fetch(`${baseUrl}/api/cicilan/manual`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${petugasLogin.data.token}` },
      body: fdUnderpay,
    });
    assert.equal(underpayRes.status, 400);
    const loan1After = dbRef.prepare(`SELECT status_pinjaman FROM pinjaman WHERE no_pinjaman = ?`).get(noPinj1) as any;
    assert.equal(loan1After.status_pinjaman, 'Aktif/Dicairkan');
  });
});
