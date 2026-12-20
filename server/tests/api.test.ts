import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koperasi-revisi-'));
process.env.DB_PATH = path.join(tmpDir, 'gaji.db');
process.env.POLICY_PATH = path.join(tmpDir, 'kebijakan.json');
process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads');
process.env.DISABLE_RATE_LIMIT = '1';
process.env.JWT_SECRET = 'test-secret-key-koperasi-revisi-2026';

let server: http.Server;
let baseUrl = '';
let dbRef: typeof import('../src/db/database.js').db;

async function login(username: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return { status: res.status, data: (await res.json()) as any };
}

function makePngBlob(): Blob {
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

describe('SI Koperasi PT ABC (Revisi I-1..I-7, O-1..O-8 & gaji.db)', () => {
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
        if (addr && typeof addr !== 'string') baseUrl = `http://127.0.0.1:${addr.port}`;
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
    } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. gaji.db strictly contains exact 14 specified tables and 3 roles only', () => {
    const tables = (
      dbRef
        .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
        .all() as Array<{ name: string }>
    ).map((t) => t.name);

    assert.deepEqual(tables, [
      'alokasi_pembayaran',
      'anggota',
      'batch_potongan_gaji',
      'detail_potongan_gaji',
      'jadwal_angsuran',
      'laporan_operasional',
      'pembayaran_angsuran',
      'pendaftaran_anggota',
      'pengajuan_pinjaman',
      'perubahan_data_anggota',
      'pinjaman',
      'transaksi_kas',
      'transaksi_simpanan',
      'users',
    ]);

    const roles = (dbRef.prepare(`SELECT DISTINCT role FROM users ORDER BY role`).all() as Array<{ role: string }>).map(
      (r) => r.role
    );
    assert.deepEqual(roles, ['Anggota', 'Manajer', 'Pengurus']);
  });

  it('2. [I-1 -> O-1] Public registration requires SP Tunai and credits Rp 100.000 atomically on verification', async () => {
    const fd = new FormData();
    fd.append('nip', '20010505099');
    fd.append('nik', '1371050505010099');
    fd.append('nama_lengkap', 'Citra Kirana');
    fd.append('jenis_kelamin', 'P');
    fd.append('no_hp', '081299990099');
    fd.append('email', 'citra@ptabc.co.id');
    fd.append('password', 'citra2026');
    fd.append('setuju_sp_tunai', 'true');
    fd.append('setuju_potong_gaji', 'true');
    fd.append('no_referensi_sp', 'KWT-SP-CITRA-1');
    fd.append('berkas_ktp_file', makePngBlob(), 'ktp.png');

    const regRes = await fetch(`${baseUrl}/api/public/pendaftaran`, { method: 'POST', body: fd });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as any;

    const pendingRow = dbRef
      .prepare(`SELECT id_pendaftaran, id_anggota, status_verifikasi FROM pendaftaran_anggota WHERE no_formulir = ?`)
      .get(regJson.no_formulir) as any;
    assert.equal(pendingRow.id_anggota, null);
    assert.equal(pendingRow.status_verifikasi, 'Menunggu');

    const pengurus = await login('pengurus01', 'password123');
    // Reject verification if SP cash confirmation is not checked
    const rejectNoCash = await fetch(`${baseUrl}/api/pendaftaran/${pendingRow.id_pendaftaran}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Diverifikasi' }),
    });
    assert.equal(rejectNoCash.status, 400);

    const verRes = await fetch(`${baseUrl}/api/pendaftaran/${pendingRow.id_pendaftaran}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Diverifikasi', sp_diterima_tunai: true }),
    });
    assert.equal(verRes.status, 200);
    const verJson = (await verRes.json()) as any;
    assert.equal(Number(verJson.saldo_awal), 100000);

    const citraLogin = await login('20010505099', 'citra2026');
    assert.equal(citraLogin.status, 200);
    assert.equal(citraLogin.data.user.role, 'Anggota');

    // Citra immediately has Rp 100.000 Simpanan Pokok (Tunai, Terverifikasi, linked to transaksi_kas)
    const citraDash = (await (await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${citraLogin.data.token}` },
    })).json()) as any;
    assert.equal(Number(citraDash.member_balance.simpanan_pokok), 100000);
    assert.equal(Number(citraDash.member_balance.saldo_simpanan), 100000);
    assert.equal(Number(citraDash.member_balance.plafon_maksimal), 80000);

    // Draft [I-2] must set Citra's simpanan_pokok = 0 to prevent double payment!
    const draftRes = (await (await fetch(`${baseUrl}/api/simpanan/batch/draft?periode=2026-12`, {
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
    })).json()) as any;
    const citraDraft = draftRes.items.find((x: any) => x.nip === '20010505099');
    assert.ok(citraDraft);
    assert.equal(Number(citraDraft.simpanan_pokok), 0);

    // Direct registration by Pengurus [I-1] also credits SP Tunai Rp 100.000 atomically
    const directFd = new FormData();
    directFd.append('nip', '20020202088');
    directFd.append('nik', '1371020202020088');
    directFd.append('nama_lengkap', 'Dian Sastro');
    directFd.append('jenis_kelamin', 'P');
    directFd.append('no_hp', '081288880088');
    directFd.append('password', 'dian2026');
    directFd.append('setuju_potong_gaji', 'true');
    directFd.append('sp_diterima_tunai', 'true');
    directFd.append('berkas_ktp_file', makePngBlob(), 'ktp-dian.png');
    const directRes = await fetch(`${baseUrl}/api/anggota`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
      body: directFd,
    });
    assert.equal(directRes.status, 201);
    const directJson = (await directRes.json()) as any;
    assert.equal(Number(directJson.saldo_awal), 100000);
    const spRow = dbRef
      .prepare(`SELECT cara_bayar, nominal, status_verifikasi, id_transaksi_kas FROM transaksi_simpanan WHERE no_transaksi = ?`)
      .get(directJson.no_transaksi_sp) as any;
    assert.equal(spRow.cara_bayar, 'Tunai');
    assert.equal(Number(spRow.nominal), 100000);
    assert.equal(spRow.status_verifikasi, 'Terverifikasi');
    assert.ok(spRow.id_transaksi_kas);
  });

  it('3. [I-7 -> O-7] Profile change only applies after Pengurus verification', async () => {
    const andi = await login('19980412001', 'password123');
    const pengurus = await login('pengurus01', 'password123');

    const fd = new FormData();
    fd.append('data_diubah', 'alamat');
    fd.append('data_baru', 'Jl. Sudirman No. 99, Padang');
    fd.append('alasan_perubahan', 'Pindah domisili');
    const subRes = await fetch(`${baseUrl}/api/perubahan-data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andi.data.token}` },
      body: fd,
    });
    assert.equal(subRes.status, 201);
    const subJson = (await subRes.json()) as any;

    const beforeRow = dbRef.prepare(`SELECT alamat FROM anggota WHERE nip = '19980412001'`).get() as any;
    assert.notEqual(beforeRow.alamat, 'Jl. Sudirman No. 99, Padang');

    const updRow = dbRef
      .prepare(`SELECT id_perubahan FROM perubahan_data_anggota WHERE no_perubahan = ?`)
      .get(subJson.no_perubahan) as any;

    const verRes = await fetch(`${baseUrl}/api/perubahan-data/${updRow.id_perubahan}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Terverifikasi' }),
    });
    assert.equal(verRes.status, 200);

    const afterRow = dbRef.prepare(`SELECT alamat FROM anggota WHERE nip = '19980412001'`).get() as any;
    assert.equal(afterRow.alamat, 'Jl. Sudirman No. 99, Padang');
  });

  it('4. [I-3 -> O-3] & [I-6 -> O-6] Deposit and Withdrawal enforce verified balances and separate cash ledger', async () => {
    const siti = await login('19960811002', 'password123');
    const pengurus = await login('pengurus01', 'password123');

    // Anggota cannot access /api/kas
    const deniedKas = await fetch(`${baseUrl}/api/kas`, {
      headers: { Authorization: `Bearer ${siti.data.token}` },
    });
    assert.equal(deniedKas.status, 403);

    // Voluntary deposit transfer requires verification
    const fd = new FormData();
    fd.append('nominal', '500000');
    fd.append('cara_bayar', 'Transfer');
    fd.append('bank_asal', 'BCA');
    fd.append('no_referensi', 'TRF-SITI-500');
    fd.append('bukti_transfer', makePngBlob(), 'ss.png');
    const depRes = await fetch(`${baseUrl}/api/simpanan/sukarela`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${siti.data.token}` },
      body: fd,
    });
    assert.equal(depRes.status, 201);
    const depJson = (await depRes.json()) as any;
    const txDep = dbRef.prepare(`SELECT id_transaksi FROM transaksi_simpanan WHERE no_transaksi = ?`).get(depJson.no_transaksi) as any;

    const verDep = await fetch(`${baseUrl}/api/simpanan/${txDep.id_transaksi}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Terverifikasi' }),
    });
    assert.equal(verDep.status, 200);

    // Withdrawal exceeding saldo rejected
    const badTrk = await fetch(`${baseUrl}/api/simpanan/penarikan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${siti.data.token}` },
      body: JSON.stringify({ jenis_simpanan: 'Sukarela', nominal: 99999999, cara_terima: 'Tunai' }),
    });
    assert.equal(badTrk.status, 400);

    // Valid withdrawal verified -> creates Pengeluaran cash entry
    const trkRes = await fetch(`${baseUrl}/api/simpanan/penarikan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${siti.data.token}` },
      body: JSON.stringify({ jenis_simpanan: 'Sukarela', nominal: 200000, cara_terima: 'Tunai' }),
    });
    assert.equal(trkRes.status, 201);
    const trkJson = (await trkRes.json()) as any;
    const txTrk = dbRef.prepare(`SELECT id_transaksi FROM transaksi_simpanan WHERE no_transaksi = ?`).get(trkJson.no_transaksi) as any;

    const verTrk = await fetch(`${baseUrl}/api/simpanan/${txTrk.id_transaksi}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Terverifikasi' }),
    });
    assert.equal(verTrk.status, 200);

    const linkedKas = dbRef
      .prepare(`SELECT tk.jenis_transaksi, tk.nominal FROM transaksi_simpanan ts JOIN transaksi_kas tk ON tk.id_transaksi_kas = ts.id_transaksi_kas WHERE ts.id_transaksi = ?`)
      .get(txTrk.id_transaksi) as any;
    assert.equal(linkedKas.jenis_transaksi, 'Pengeluaran');
    assert.equal(Number(linkedKas.nominal), 200000);
  });

  it('5. [I-4 -> O-4] & [I-5 -> O-5] 80% plafon, schedule created ONLY on disbursement, partial & early payoff', async () => {
    const siti = await login('19960811002', 'password123');
    const manajer = await login('manajer01', 'password123');
    const pengurus = await login('pengurus01', 'password123');

    // Siti savings = 2,000,000 + 500,000 - 200,000 = 2,300,000 => 80% plafon = 1,840,000
    const badLoan = new FormData();
    badLoan.append('nominal_diajukan', '2000000');
    badLoan.append('tenor_bulan', '6');
    badLoan.append('gaji_bersih', '8200000');
    badLoan.append('tujuan', 'Melebihi plafon');
    const badRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${siti.data.token}` },
      body: badLoan,
    });
    assert.equal(badRes.status, 400);

    const okLoan = new FormData();
    okLoan.append('nominal_diajukan', '1200000');
    okLoan.append('tenor_bulan', '3');
    okLoan.append('gaji_bersih', '8200000');
    okLoan.append('tujuan', 'Kebutuhan sekolah');
    const okRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${siti.data.token}` },
      body: okLoan,
    });
    assert.equal(okRes.status, 201);
    const okJson = (await okRes.json()) as any;
    const ppRow = dbRef.prepare(`SELECT id_pengajuan FROM pengajuan_pinjaman WHERE no_pengajuan = ?`).get(okJson.no_pengajuan) as any;

    // Manajer approves -> immediately Disetujui & Dicairkan + jadwal_angsuran created (3 rows of 400,000)
    const decRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan/${ppRow.id_pengajuan}/keputusan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 1200000, tenor_bulan: 3, metode_perhitungan: 'Tanpa Jasa' }),
    });
    assert.equal(decRes.status, 201);
    const decJson = (await decRes.json()) as any;
    const pjAfter = dbRef.prepare(`SELECT status_pencairan, id_transaksi_kas FROM pinjaman WHERE id_pinjaman = ?`).get(decJson.id_pinjaman) as any;
    assert.equal(pjAfter.status_pencairan, 'Dicairkan');
    assert.ok(pjAfter.id_transaksi_kas);
    const schedAfter = dbRef.prepare(`SELECT COUNT(*) AS cnt FROM jadwal_angsuran WHERE id_pinjaman = ?`).get(decJson.id_pinjaman) as any;
    assert.equal(Number(schedAfter.cnt), 3);

    // Calling /cairkan again on an already-disbursed loan must be rejected (400)
    const fdCair = new FormData();
    fdCair.append('bukti_ref', 'TRF-CAIR-SITI-DUP');
    const dupCairRes = await fetch(`${baseUrl}/api/pinjaman/${decJson.id_pinjaman}/cairkan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
      body: fdCair,
    });
    assert.equal(dupCairRes.status, 400);

    // Partial payment on installment 1 (Rp 150,000 of Rp 400,000)
    const fdP1 = new FormData();
    fdP1.append('id_pinjaman', String(decJson.id_pinjaman));
    fdP1.append('total_dibayar', '150000');
    fdP1.append('cara_bayar', 'Tunai');
    fdP1.append('jenis_pembayaran', 'Angsuran Berjalan');
    const p1Res = await fetch(`${baseUrl}/api/cicilan/bayar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
      body: fdP1,
    });
    assert.equal(p1Res.status, 201);
    const j1 = dbRef.prepare(`SELECT sisa_tagihan, status_realisasi FROM jadwal_angsuran WHERE id_pinjaman = ? AND angsuran_ke = 1`).get(decJson.id_pinjaman) as any;
    assert.equal(Number(j1.sisa_tagihan), 250000);
    assert.equal(j1.status_realisasi, 'Parsial');

    // Early payoff remaining Rp 1,050,000 across installments 1, 2, 3 -> status_pinjaman = Lunas!
    const fdP2 = new FormData();
    fdP2.append('id_pinjaman', String(decJson.id_pinjaman));
    fdP2.append('total_dibayar', '1050000');
    fdP2.append('cara_bayar', 'Pelunasan');
    fdP2.append('jenis_pembayaran', 'Pelunasan Dipercepat');
    const p2Res = await fetch(`${baseUrl}/api/cicilan/bayar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
      body: fdP2,
    });
    assert.equal(p2Res.status, 201);

    const loanFinal = dbRef.prepare(`SELECT status_pinjaman FROM pinjaman WHERE id_pinjaman = ?`).get(decJson.id_pinjaman) as any;
    assert.equal(loanFinal.status_pinjaman, 'Lunas');
  });

  it('6. [REGRESSION C-1] Final member payment verified by Pengurus marks pinjaman Lunas', async () => {
    const budi = await login('19940718004', 'password123');
    const manajer = await login('manajer01', 'password123');
    const pengurus = await login('pengurus01', 'password123');

    // Budi savings = 1,500,000 -> plafon 80% = 1,200,000
    const fdLoan = new FormData();
    fdLoan.append('nominal_diajukan', '600000');
    fdLoan.append('tenor_bulan', '2');
    fdLoan.append('gaji_bersih', '6000000');
    fdLoan.append('tujuan', 'Uji pelunasan verifikasi');
    const loanRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${budi.data.token}` },
      body: fdLoan,
    });
    assert.equal(loanRes.status, 201);
    const loanJson = (await loanRes.json()) as any;
    const ppRow = dbRef.prepare(`SELECT id_pengajuan FROM pengajuan_pinjaman WHERE no_pengajuan = ?`).get(loanJson.no_pengajuan) as any;

    const decRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan/${ppRow.id_pengajuan}/keputusan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 600000, tenor_bulan: 2, metode_perhitungan: 'Tanpa Jasa' }),
    });
    assert.equal(decRes.status, 201);
    const decJson = (await decRes.json()) as any;
    const budiLoan = dbRef.prepare(`SELECT status_pencairan FROM pinjaman WHERE id_pinjaman = ?`).get(decJson.id_pinjaman) as any;
    assert.equal(budiLoan.status_pencairan, 'Dicairkan');

    // Member pays full 600,000 via Transfer -> verified by Pengurus -> MUST be Lunas!
    const fdPay = new FormData();
    fdPay.append('id_pinjaman', String(decJson.id_pinjaman));
    fdPay.append('total_dibayar', '600000');
    fdPay.append('cara_bayar', 'Transfer');
    fdPay.append('jenis_pembayaran', 'Pelunasan Dipercepat');
    fdPay.append('no_referensi', 'TRF-BUDI-LUNAS-600');
    fdPay.append('bukti_transfer', makePngBlob(), 'lunas.png');
    const payRes = await fetch(`${baseUrl}/api/cicilan/bayar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${budi.data.token}` },
      body: fdPay,
    });
    assert.equal(payRes.status, 201);
    const payJson = (await payRes.json()) as any;

    const verPay = await fetch(`${baseUrl}/api/cicilan/${payJson.id_pembayaran}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Terverifikasi' }),
    });
    assert.equal(verPay.status, 200);

    const afterLoan = dbRef.prepare(`SELECT status_pinjaman FROM pinjaman WHERE id_pinjaman = ?`).get(decJson.id_pinjaman) as any;
    assert.equal(afterLoan.status_pinjaman, 'Lunas');
  });

  it('7. [REGRESSION C-2, C-4, C-5, C-6, H-3] Security, read-state, collateral, reversal & concurrency checks', async () => {
    const pengurus = await login('pengurus01', 'password123');
    const manajer = await login('manajer01', 'password123');
    const andi = await login('19980412001', 'password123');

    // [C-4] Manajer cannot create Anggota account without id_anggota
    const badUser = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ nama: 'Orphan', username: 'orphan_agt', password: 'password99', role: 'Anggota' }),
    });
    assert.equal(badUser.status, 400);

    // [H-3] Andi has active loan (sisa pokok 1,500,000 -> min collateral 1,875,000; saldo 2,500,000 -> max free 625,000)
    const badWithdraw = await fetch(`${baseUrl}/api/simpanan/penarikan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${andi.data.token}` },
      body: JSON.stringify({ jenis_simpanan: 'Sukarela', nominal: 1000000, cara_terima: 'Tunai' }),
    });
    assert.equal(badWithdraw.status, 400);

    // [C-5] Source-linked cash entry cannot be directly reversed from /api/kas
    const linkedKas = dbRef
      .prepare(`SELECT id_transaksi_kas FROM transaksi_simpanan WHERE id_transaksi_kas IS NOT NULL LIMIT 1`)
      .get() as { id_transaksi_kas: number };
    const badRev = await fetch(`${baseUrl}/api/kas/${linkedKas.id_transaksi_kas}/koreksi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ keterangan: 'Coba balik langsung' }),
    });
    assert.equal(badRev.status, 400);

    // [C-2] Notification PATCH /:id/read and POST /read-all persist properly
    const notifRes = await fetch(`${baseUrl}/api/notifikasi?limit=5`, {
      headers: { Authorization: `Bearer ${andi.data.token}` },
    });
    const notifData = (await notifRes.json()) as any;
    assert.ok(notifData.notifications.length > 0);
    const firstId = notifData.notifications[0].id_notifikasi;
    const readOne = await fetch(`${baseUrl}/api/notifikasi/${firstId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${andi.data.token}` },
    });
    assert.equal(readOne.status, 200);
    const notifAfterOne = (await (await fetch(`${baseUrl}/api/notifikasi`, {
      headers: { Authorization: `Bearer ${andi.data.token}` },
    })).json()) as any;
    assert.equal(notifAfterOne.notifications.find((n: any) => n.id_notifikasi === firstId)?.is_read, 1);

    const readAll = await fetch(`${baseUrl}/api/notifikasi/read-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andi.data.token}` },
    });
    assert.equal(readAll.status, 200);
    const notifAfterAll = (await (await fetch(`${baseUrl}/api/notifikasi`, {
      headers: { Authorization: `Bearer ${andi.data.token}` },
    })).json()) as any;
    assert.equal(notifAfterAll.unread_count, 0);

    // [C-6] Concurrent verify + reject on same deposit -> exactly ONE succeeds
    const fdDep = new FormData();
    fdDep.append('nominal', '100000');
    fdDep.append('cara_bayar', 'Transfer');
    fdDep.append('bank_asal', 'BRI');
    fdDep.append('no_referensi', 'TRF-RACE-ANDI-1');
    fdDep.append('bukti_transfer', makePngBlob(), 'race.png');
    const depRes = await fetch(`${baseUrl}/api/simpanan/sukarela`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andi.data.token}` },
      body: fdDep,
    });
    const depJson = (await depRes.json()) as any;
    const txId = (dbRef.prepare(`SELECT id_transaksi FROM transaksi_simpanan WHERE no_transaksi = ?`).get(depJson.no_transaksi) as any).id_transaksi;
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/simpanan/${txId}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
        body: JSON.stringify({ aksi: 'Terverifikasi' }),
      }),
      fetch(`${baseUrl}/api/simpanan/${txId}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
        body: JSON.stringify({ aksi: 'Ditolak' }),
      }),
    ]);
    assert.equal([r1.status, r2.status].filter((s) => s === 200).length, 1);

    // [H-1] Anggota cannot inflate gaji_bersih without uploading slip gaji
    const badSalaryLoan = new FormData();
    badSalaryLoan.append('nominal_diajukan', '300000');
    badSalaryLoan.append('tenor_bulan', '3');
    badSalaryLoan.append('gaji_bersih', '999999999');
    badSalaryLoan.append('tujuan', 'Uji manipulasi gaji');
    const badSalaryRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${andi.data.token}` },
      body: badSalaryLoan,
    });
    assert.equal(badSalaryRes.status, 400);
  });

  it('8. [O-8] Reconciliation is Seimbang and Manajer approves snapshot; reversal preserves audit trail', async () => {
    const pengurus = await login('pengurus01', 'password123');
    const manajer = await login('manajer01', 'password123');

    const saveRes = await fetch(`${baseUrl}/api/reports/o8/simpan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ periode_awal: '2026-01-01', periode_akhir: '2026-12-31' }),
    });
    assert.equal(saveRes.status, 201);
    const saveJson = (await saveRes.json()) as any;
    assert.equal(saveJson.summary.status_rekonsiliasi, 'Seimbang');

    const appRes = await fetch(`${baseUrl}/api/reports/o8/${saveJson.id_laporan}/pengesahan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ status_pengesahan: 'Disahkan' }),
    });
    assert.equal(appRes.status, 200);

    // Excel export O-8
    const xlsxRes = await fetch(`${baseUrl}/api/reports/export/excel?code=O-8&periode_awal=2026-01-01&periode_akhir=2026-12-31`, {
      headers: { Authorization: `Bearer ${manajer.data.token}` },
    });
    assert.equal(xlsxRes.status, 200);
    assert.ok((await xlsxRes.arrayBuffer()).byteLength > 1000);
  });

  it('9. [I-2 + I-5] Combined payroll deduction for Simpanan Wajib + Angsuran Pinjaman stays Seimbang', async () => {
    const pengurus = await login('pengurus01', 'password123');
    const manajer = await login('manajer01', 'password123');

    // Draft batch for 2027-01 -> should auto-include Andi Pratama's SW (50,000) + PJ-2026-0001 #2 (318,000)
    const draftRes = await fetch(`${baseUrl}/api/simpanan/batch/draft?periode=2027-01`, {
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
    });
    assert.equal(draftRes.status, 200);
    const draftJson = (await draftRes.json()) as any;
    const andiRow = draftJson.items.find((x: any) => x.no_anggota === 'AGT-2026-0001');
    assert.ok(andiRow);
    assert.equal(Number(andiRow.simpanan_wajib), 50000);
    assert.equal(Number(andiRow.angsuran_pinjaman), 318000);

    // Save batch (status Menunggu)
    const createRes = await fetch(`${baseUrl}/api/simpanan/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({
        periode: '2027-01',
        tgl_terbit: '2027-01-25',
        items: [
          {
            id_anggota: andiRow.id_anggota,
            gaji_bersih: andiRow.gaji_bersih,
            simpanan_pokok: 0,
            simpanan_wajib: 50000,
            angsuran_pinjaman: 318000,
            nilai_diterima: 368000,
          },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = (await createRes.json()) as any;

    // Duplicate manual [I-5] payment must be rejected while payroll batch is Menunggu
    const andiLoan = dbRef.prepare(`SELECT id_pinjaman FROM pinjaman WHERE no_pinjaman = 'PJ-2026-0001'`).get() as any;
    const fdDup = new FormData();
    fdDup.append('id_pinjaman', String(andiLoan.id_pinjaman));
    fdDup.append('total_dibayar', '318000');
    fdDup.append('cara_bayar', 'Tunai');
    fdDup.append('jenis_pembayaran', 'Angsuran Berjalan');
    fdDup.append('tgl_bayar', '2027-01-26');
    const dupPayRes = await fetch(`${baseUrl}/api/cicilan/bayar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pengurus.data.token}` },
      body: fdDup,
    });
    assert.equal(dupPayRes.status, 400);

    // Verify batch -> posts separate cash rows for SW (50,000) and Angsuran (318,000) & marks #2 Terlaksana
    const verRes = await fetch(`${baseUrl}/api/simpanan/batch/${createJson.id_batch}/verifikasi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({ aksi: 'Diverifikasi', tgl_transfer_kas: '2027-01-25' }),
    });
    assert.equal(verRes.status, 200);

    const sched2 = dbRef
      .prepare(`SELECT sisa_tagihan, status_realisasi FROM jadwal_angsuran WHERE id_pinjaman = ? AND angsuran_ke = 2`)
      .get(andiLoan.id_pinjaman) as any;
    assert.equal(Number(sched2.sisa_tagihan), 0);
    assert.equal(sched2.status_realisasi, 'Terlaksana');

    // [O-8] reconciliation through 2027-01-31 must remain Seimbang!
    const o8Res = await fetch(`${baseUrl}/api/reports/data/O-8?periode_awal=2026-01-01&periode_akhir=2027-01-31`, {
      headers: { Authorization: `Bearer ${manajer.data.token}` },
    });
    assert.equal(o8Res.status, 200);
    const o8Json = (await o8Res.json()) as any;
    assert.equal(o8Json.summary.status_rekonsiliasi, 'Seimbang');
    assert.equal(o8Json.summary.unlinked_counts.simpanan, 0);
    assert.equal(o8Json.summary.unlinked_counts.pembayaran, 0);
    assert.equal(o8Json.summary.unlinked_counts.pencairan, 0);
  });

  it('10. [REGRESSION CRIT/HIGH] Rotated JWT on change-password, raw plafon re-check, symmetric batch guard, & locked O-8', async () => {
    const manajer = await login('manajer01', 'password123');
    const pengurus = await login('pengurus01', 'password123');
    const andi = await login('19980412001', 'password123');

    // [CRITICAL #2] Change password returns new valid token immediately while revoking old token
    const oldToken = andi.data.token;
    const chgRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${oldToken}` },
      body: JSON.stringify({ old_password: 'password123', new_password: 'password456' }),
    });
    assert.equal(chgRes.status, 200);
    const chgJson = (await chgRes.json()) as any;
    assert.ok(chgJson.token);
    const oldMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${oldToken}` } });
    assert.equal(oldMe.status, 401);
    const newMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${chgJson.token}` } });
    assert.equal(newMe.status, 200);

    // [CRITICAL #1] Raw plafon check must reject approval after plafon_persen is lowered
    const dewi = await login('19971209005', 'password123');
    const fdLoan = new FormData();
    fdLoan.append('tgl_pengajuan', '2027-01-10');
    fdLoan.append('nominal_diajukan', '1000000');
    fdLoan.append('tenor_bulan', '4');
    fdLoan.append('gaji_bersih', '8800000');
    fdLoan.append('tujuan', 'Uji raw plafon');
    const subRes = await fetch(`${baseUrl}/api/pinjaman/pengajuan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dewi.data.token}` },
      body: fdLoan,
    });
    assert.equal(subRes.status, 201);
    const subJson = (await subRes.json()) as any;
    const ppRow = dbRef.prepare(`SELECT id_pengajuan FROM pengajuan_pinjaman WHERE no_pengajuan = ?`).get(subJson.no_pengajuan) as any;

    // Lower plafon to 40% (Dewi savings 1,500,000 -> plafon = 600,000 < 1,000,000)
    const polLow = await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ plafon_persen: 40 }),
    });
    assert.equal(polLow.status, 200);
    const decBlocked = await fetch(`${baseUrl}/api/pinjaman/pengajuan/${ppRow.id_pengajuan}/keputusan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ keputusan: 'Disetujui', jumlah_disetujui: 1000000, tenor_bulan: 4, metode_perhitungan: 'Tanpa Jasa' }),
    });
    assert.equal(decBlocked.status, 400);
    // Restore plafon to 80%
    await fetch(`${baseUrl}/api/policy`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ plafon_persen: 80 }),
    });

    // [HIGH #4] Symmetric guard: pending manual payment blocks creating [I-2] payroll batch with installment
    const andiLoan = dbRef.prepare(`SELECT id_pinjaman FROM pinjaman WHERE no_pinjaman = 'PJ-2026-0001'`).get() as any;
    const fdManual = new FormData();
    fdManual.append('id_pinjaman', String(andiLoan.id_pinjaman));
    fdManual.append('total_dibayar', '318000');
    fdManual.append('cara_bayar', 'Transfer');
    fdManual.append('jenis_pembayaran', 'Angsuran Berjalan');
    fdManual.append('tgl_bayar', '2027-02-05');
    fdManual.append('no_referensi', 'TRF-SYM-GUARD-01');
    fdManual.append('bukti_transfer', makePngBlob(), 'sym.png');
    const manPayRes = await fetch(`${baseUrl}/api/cicilan/bayar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chgJson.token}` },
      body: fdManual,
    });
    assert.equal(manPayRes.status, 201);
    const batchBlocked = await fetch(`${baseUrl}/api/simpanan/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pengurus.data.token}` },
      body: JSON.stringify({
        periode: '2027-02',
        tgl_terbit: '2027-02-25',
        items: [{ id_anggota: andi.data.user.id_anggota, simpanan_wajib: 50000, angsuran_pinjaman: 318000, nilai_diterima: 368000 }],
      }),
    });
    assert.equal(batchBlocked.status, 400);

    // [HIGH #5] Already-Disahkan [O-8] report cannot be reopened to Perlu Perbaikan
    const approvedLap = dbRef
      .prepare(`SELECT id_laporan FROM laporan_operasional WHERE status_pengesahan = 'Disahkan' LIMIT 1`)
      .get() as any;
    assert.ok(approvedLap);
    const reopenRes = await fetch(`${baseUrl}/api/reports/o8/${approvedLap.id_laporan}/pengesahan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${manajer.data.token}` },
      body: JSON.stringify({ status_pengesahan: 'Perlu Perbaikan' }),
    });
    assert.equal(reopenRes.status, 400);
  });
});
