# Audit Aplikasi Lengkap (V3) — SI Koperasi Karyawan PT ABC

**Tanggal Audit:** 19 Desember 2026  
**Acuan Spesifikasi:**
- [IO_Koperasi_PT_ABC_revisi.docx](database/IO_Koperasi_PT_ABC_revisi.docx) (`I-1..I-7`, `O-1..O-8`, 36 halaman)
- [rancangan_database_sistem_informasi_koperasi_karyawan_pt_abc.md](database/rancangan_database_sistem_informasi_koperasi_karyawan_pt_abc.md) (`gaji.db`, tepat 14 tabel, 3 role: `Pengurus`, `Manajer`, `Anggota`)

**Cakupan Audit:** Seluruh `server/src/`, `client/src/`, `database/schema_sqlite.sql`, `database/kebijakan_koperasi.json`, dan perhitungan data seed `database/gaji.db`.

---

## 1. Kesimpulan Eksekutif

**Status: SELESAI DIPERBAIKI (19 Desember 2026) — `npm run typecheck` 0 error, `npm test` 14/14 lulus, `npm run build` sukses, `gaji.db` `Seimbang`.**

> Seluruh temuan `C-1` s.d. `C-11`, `H-1` s.d. `F-H8`, dan hardening `M-1` s.d. `LOW` pada kode aplikasi telah diperbaiki dan diverifikasi (termasuk penambahan regression test di `server/tests/api.test.ts` serta alur **Simpanan Pokok Tunai Rp 100.000** saat pendaftaran `[I-1]`). `database/schema_sqlite.sql` dipertahankan identik byte-for-byte dengan dokumen rancangan database (14 tabel tepat). Rincian audit dokumen tersedia di `AUDIT_DOKUMEN_V3.md`.

Walaupun **fondasi struktur, build, dan skema database sudah rapi**, audit mendalam menemukan **bug nyata** pada logika pembayaran terakhir (`Lunas`), notifikasi, kontrol akses berkas, race condition verifikasi, validasi aturan bisnis, serta kontrak/kelengkapan UI terhadap dokumen revisi.

| Metrik | Status / Jumlah |
|---|---|
| Kecocokan `schema_sqlite.sql` vs blok SQL di MD spesifikasi | **100% identik (byte-for-byte)** |
| Jumlah tabel di `database/gaji.db` | **14 tabel tepat** |
| Perhitungan matematika data awal (`seed.ts`) | **Seimbang** (Kas Rp 13.518.000, Simpanan Rp 10.000.000, Piutang Rp 1.500.000) |
| Typecheck (`npm run typecheck`) | **0 error** |
| Build produksi (`npm run build`) | **Berhasil** |
| Automated test (`npm test`) | **12/12 lulus** (namun belum menguji skenario edge case yang ditemukan di bawah) |
| Temuan **CRITICAL** (merusak fungsi inti / keamanan / konsistensi kas) | **11 temuan unik** (7 backend + 4 frontend/kontrak) |
| Temuan **HIGH** (alur bisnis / spesifikasi IO / race condition) | **20+ kelompok temuan** |
| Temuan **MEDIUM** (robustness, validasi, UX, hardening keamanan) | **20+ kelompok temuan** |
| Temuan **LOW** (tampilan, tanggal UTC, teks, aksesibilitas, kode mati) | **10+ temuan** |

---

## 2. Temuan CRITICAL (Wajib Diperbaiki Segera)

### [C-1] `pinjaman.status_pinjaman` tidak pernah menjadi `'Lunas'` saat pelunasan lewat verifikasi Pengurus
- **Lokasi:** `server/src/routes/cicilanRoutes.ts:466-477`
- **Penyebab:** `allocatePaymentToSchedules(...)` dipanggil **sebelum** `UPDATE pembayaran_angsuran SET status_verifikasi = 'Terverifikasi'`. Di dalamnya, `getLoanBalance(idPinjaman)` hanya menjumlahkan pembayaran berstatus `'Terverifikasi'`, sehingga pembayaran terakhir yang masih `'Menunggu'` tidak terhitung dan `sisa_pokok` gagal mencapai `0`.
- **Dampak:** Pinjaman yang dilunasi oleh `Anggota` tetap berstatus **`Belum Lunas`** selamanya walaupun seluruh `jadwal_angsuran` sudah `sisa_tagihan = 0`.
- **Perbaikan:** Ubah status `pembayaran_angsuran` menjadi `'Terverifikasi'` (dengan `AND status_verifikasi = 'Menunggu'`) **terlebih dahulu** sebelum memanggil `allocatePaymentToSchedules(...)` di dalam satu transaksi.

### [C-2] Sistem Notifikasi `read` / `read-all` rusak & mismatch HTTP method
- **Lokasi:** `client/src/components/NotificationBell.tsx:241-250`, `server/src/routes/notificationRoutes.ts:24-28`, `server/src/services/notificationService.ts:235, 240-247`
- **Penyebab:**
  1. Frontend mengirim **`PATCH /api/notifikasi/:id/read`**, backend hanya punya **`POST /:id/read`** → gagal `404` diam-diam.
  2. Backend `POST /:id/read` tidak pernah menyimpan status baca ke `readStateByUser`.
  3. `markAllReadForUser` menyimpan `` `id:${n.id_notifikasi}` ``, sedangkan `getNotificationsForRole` mengecek `readSet.has(item.key)` → tidak pernah cocok, sehingga setelah refresh semua notif kembali belum dibaca.
- **Perbaikan:** Samakan method HTTP (`PATCH` atau `POST`), simpan `item.key` yang persis sama saat menandai baca satuan maupun semua, dan tampilkan/log error bila gagal.

### [C-3] SSE `broadcastRefresh` membocorkan notifikasi privat ke SEMUA user yang sedang login
- **Lokasi:** `server/src/services/notificationService.ts:309-334` (baris 325)
- **Caller terdampak:** `simpananRoutes.ts`, `cicilanRoutes.ts`, `anggotaRoutes.ts` (yang mengirim `id_anggota` tanpa `roles`).
- **Penyebab:** Bila `allowedUserIds.size === 0` (misal akun anggota sedang `Nonaktif` atau belum ada), kode jatuh ke fallback `Array.from(sseClients.keys())` dan menyiarkan data finansial anggota tersebut (nama, nominal, nomor transaksi) ke seluruh pengguna lain.
- **Perbaikan:** Fallback siaran global hanya boleh jalan jika `roles` **dan** `id_anggota` keduanya tidak diisi. Jika sudah di-scope namun target kosong, hentikan (`return`).

### [C-4] Celah akses berkas `/api/uploads/:filename` untuk akun `Anggota` dengan `id_anggota = NULL`
- **Lokasi:** `server/src/app.ts:77-83`, `server/src/routes/adminRoutes.ts:48-55, 95`
- **Penyebab:** Pengecekan kepemilikan `ownerMeta.id_anggota !== req.user!.id_anggota` lolos saat keduanya bernilai `null` (`null !== null` → `false`). Akun `Anggota` yang dibuat lewat `POST /api/users` atau didemosi lewat `PATCH /api/users/:id` memiliki `id_anggota = NULL`, sehingga bisa mengunduh seluruh `bukti_kas` dan **KTP/pas foto calon pendaftar daring**.
- **Perbaikan:** Wajibkan `req.user!.id_anggota !== null && ownerMeta.id_anggota !== null && ownerMeta.id_anggota === req.user!.id_anggota` untuk role `Anggota`, dan larang pembuatan/perubahan role `Anggota` tanpa `id_anggota`.

### [C-5] `POST /api/kas/:id/koreksi` merusak konsistensi buku kas vs simpanan/pinjaman/angsuran
- **Lokasi:** `server/src/routes/kasRoutes.ts:104-159`
- **Penyebab:**
  1. Transaksi kas yang terhubung ke `transaksi_simpanan`, `detail_potongan_gaji`, `pembayaran_angsuran`, atau `pinjaman` bisa langsung dibalik tanpa membalik/menandai transaksi sumber dan alokasinya. Laporan `O-8` tetap menampilkan `'Seimbang'` karena hanya mengecek `id_transaksi_kas IS NOT NULL`.
  2. Tidak ada pengecekan `saldo_kas >= nominal` saat membalik transaksi `'Penerimaan'` (kas bisa minus).
  3. Tidak melarang pembalikan atas baris pembalik (`id_transaksi_asal IS NOT NULL`).
  4. Cek & insert berjalan di luar `runInTransaction` (TOCTOU).
- **Perbaikan:** Tolak pembalikan langsung untuk transaksi kas yang terhubung ke modul sumber (harus melalui koreksi domain atomik), cek kecukupan kas, larang membalik transaksi pembalik, dan bungkus dalam `runInTransaction`.

### [C-6] Race condition (TOCTOU) di seluruh endpoint verifikasi, pemeriksaan, keputusan, & pencairan
- **Lokasi:**
  - `server/src/routes/simpananRoutes.ts` (`POST /simpanan/:id/verifikasi`, `POST /simpanan/batch/:id/verifikasi`)
  - `server/src/routes/cicilanRoutes.ts` (`POST /cicilan/:id/verifikasi`)
  - `server/src/routes/anggotaRoutes.ts` (`POST /pendaftaran/:id/verifikasi`, `POST /perubahan-data/:id/verifikasi`)
  - `server/src/routes/pinjamanRoutes.ts` (`POST /pengajuan/:id/pemeriksaan`, `/keputusan`, `POST /pinjaman/:id/cairkan`)
- **Penyebab:** Pembacaan dan pengecekan status dilakukan di luar `runInTransaction`, dan query `UPDATE` tidak mencantumkan syarat status lama (`AND status_... = 'Menunggu'`). Permintaan bersamaan (misal klik `Verifikasi` & `Tolak` berdekatan) bisa menimpa status menjadi `'Ditolak'` sementara entri `transaksi_kas` / `alokasi_pembayaran` sudah telanjur masuk.
- **Perbaikan:** Baca ulang baris di dalam `runInTransaction`, tambahkan syarat status awal di `WHERE`, dan pastikan `changes === 1`.

### [C-7] Keputusan `Manajer` (`POST /api/pinjaman/pengajuan/:id/keputusan`) mengecek `plafon_maksimal`, bukan `sisa_plafon_tersedia`
- **Lokasi:** `server/src/routes/pinjamanRoutes.ts:364-367`
- **Dampak:** Anggota yang masih memiliki pinjaman aktif dapat disetujui pinjaman baru hingga total eksposur jauh melampaui batas **80% saldo simpanan**.
- **Perbaikan:** Cek terhadap `plafon_maksimal - sisa_pokok_pinjaman - pinjaman_belum_dicairkan - pengajuan_lain_pending` di dalam `runInTransaction`.

### [C-8] (Frontend) Deep-link notifikasi (`focusTarget`) tidak dipakai di halaman mana pun
- **Lokasi:** `client/src/App.tsx:114-142`, `AnggotaPage.tsx:23`, `SimpananPage.tsx:14`, `PinjamanPage.tsx:15`, `CicilanPage.tsx:14`, `LaporanPage.tsx`
- **Dampak:** Mengklik notifikasi hanya memindah menu tetapi tidak menyorot/scroll ke transaksi terkait (`referensiId`).

### [C-9] (Frontend) Kontrak payload SSE tidak sinkron (`unread_count` & dedupe drift)
- **Lokasi:** `client/src/components/NotificationBell.tsx:78-91`, `server/src/services/notificationService.ts:304, 318-330`
- **Dampak:** Event `connected` dan `notification` tidak mengirim `unread_count`; `NotificationBell` tetap menaikkan badge `unreadCount` walau notifikasi duplikat sudah diabaikan; query `?limit=40` diabaikan backend.

### [C-10] (Frontend) Tombol antrean Dashboard untuk `Manajer` mengarah ke halaman terlarang
- **Lokasi:** `client/src/pages/DashboardPage.tsx:177-185`, `client/src/components/AppLayout.tsx:31`
- **Dampak:** Klik antrean `simpanan` atau `cicilan` oleh `Manajer` diam-diam memantul kembali ke `dashboard`.

### [C-11] (Frontend) Pendaftaran langsung `[I-1]` selalu mengirim `berkas_ktp = '1'` walau file KTP kosong
- **Lokasi:** `client/src/pages/AnggotaPage.tsx:96`, `server/src/routes/anggotaRoutes.ts:189`
- **Dampak:** Anggota baru dapat diaktifkan tanpa bukti/berkas KTP, melanggar aturan wajib `I-1` di dokumen revisi.

---

## 3. Temuan HIGH (Aturan Bisnis, Kelengkapan IO & Stabilitas)

### Backend
1. **[H-1] Manipulasi `gaji_bersih` pada `POST /api/pinjaman/pengajuan`** (`pinjamanRoutes.ts:145-169`): Anggota bisa mengirim `gaji_bersih` bebas (termasuk `Infinity`) tanpa wajib melampirkan slip gaji, membypass batas angsuran 35%.
2. **[H-2] Pencairan pinjaman (`POST /api/pinjaman/:id/cairkan`) tidak mengecek ulang plafon 80% & status `Aktif` anggota** (`pinjamanRoutes.ts:472-525`): Tidak memvalidasi urutan tanggal `tgl_pencairan >= tgl_keputusan` dan `tgl_jatuh_tempo_pertama >= tgl_pencairan`.
3. **[H-3] Penarikan simpanan (`I-6`) tidak melindungi jaminan pinjaman aktif & mengabaikan antrean `Menunggu`** (`simpananRoutes.ts:548-553, 629-646`): Anggota berpinjaman aktif bisa menarik seluruh simpanannya. Kolom `keperluan` dari `I-6` juga tidak disimpan.
4. **[H-4] `POST /api/simpanan/batch` tidak mengecek SP satu kali / SW unik per periode & menelan angka negatif/NaN** (`simpananRoutes.ts:135-234`): Bisa membuat banyak batch untuk periode sama; `sp=100000, sw=-50000` lolos filter dan `NaN` memicu error `500`.
5. **[H-5] Penyimpanan metadata di `server/uploads/.meta.json` tidak atomik & menyimpan `password_hash` pendaftar yang ditolak** (`fileMetaService.ts:19, 36-56, 85`): Berisiko *lost-update* pada request paralel dan menghapus seluruh metadata bila file korup.
6. **[H-6] Tanggal kas memakai `today`, bukan tanggal transaksi sumber saat verifikasi** (`simpananRoutes.ts:651`, `cicilanRoutes.ts:456`): Transaksi lintas bulan menyebabkan laporan `O-8` mencatat simpanan/angsuran di Bulan A dan kas di Bulan B.
7. **[H-7] Laporan historis `O-8` tidak akurat & rekonsiliasi belum memeriksa nilai/pembalikan kas** (`balanceService.ts:420-564`): `jml_anggota_aktif`, `angsuran_tertunda`, `angsuran_parsial`, dan `nilai_sisa_tagihan` membaca status *live* saat ini, bukan per `periode_akhir`. Rekonsiliasi hanya mengecek `id_transaksi_kas IS NULL`, belum memverifikasi kecocokan nominal & status kas `'Terverifikasi'`.
8. **[H-8] Dokumen historis `O-2`, `O-3`, `O-5`, `O-6` menampilkan saldo *saat ini*, bukan saldo *saat transaksi*** (`reportRoutes.ts:74, 121, 206, 267`).
9. **[H-9] `getMemberBalances({ asOfDate })` mencampur simpanan historis dengan pinjaman *live*** (`balanceService.ts:196-288`).
10. **[H-10] Cek saldo kas keluar (`POST /api/kas`), plafon pengajuan (`POST /api/pinjaman/pengajuan`), duplikat pending NIP/NIK (`POST /api/public/pendaftaran`), & `idempotency_key` + `nextDocNumber` berjalan di luar `runInTransaction`** (`kasRoutes.ts`, `pinjamanRoutes.ts`, `anggotaRoutes.ts`, `simpananRoutes.ts`, `cicilanRoutes.ts`, `reportRoutes.ts`).
11. **[H-11] Password default lemah `'password123'` & `berkas_ktp = 0` diizinkan pada pendaftaran langsung Pengurus** (`anggotaRoutes.ts:141, 198`).
12. **[H-12] `adminRoutes.ts` & `middleware/auth.ts`**: Password reset `< 6` karakter diabaikan diam-diam namun tetap mengembalikan `200 OK`; menonaktifkan/mengaktifkan `users` tidak sinkron dengan `anggota.status_anggota`; `POST /api/users` tidak men-trim password (`'      '` lolos).

### Frontend & Kontrak IO
13. **[F-H1] `AnggotaPage.tsx` (`I-1`, `I-7`):** Tidak ada upload `pas_foto` di form Pengurus, tidak bisa melihat `pas_foto`/biodata lengkap pendaftar pending, tidak ada input alasan penolakan `I-1`, Pengurus tidak bisa mengajukan `I-7` padahal backend mengizinkan, `UPDATE_FIELDS` kurang `tempat_lahir`/`tgl_lahir`/`jenis_kelamin`, serta link `dokumen_pendukung` `I-7` tidak ditampilkan.
14. **[F-H2] `SimpananPage.tsx` (`I-2`, `I-3`, `I-6`):** Draft `I-2` tidak bisa mengedit `gaji_bersih`/`simpanan_pokok`/`simpanan_wajib`; tombol `[O-2]` tidak terfilter per batch; `I-3`/`I-6` kurang `tgl_transaksi`, `tgl_transfer`, `keperluan`, dan saldo per jenis simpanan sebelum penarikan; detail bank/no.ref/no.kas tidak tampil di antrean & riwayat; form `I-3`/`I-6` bocor bila `Manajer` mengaksesnya.
15. **[F-H3] `PinjamanPage.tsx` (`I-4`, `O-4`):** `gajiBersih` tidak di-reset saat Pengurus ganti anggota (bisa memakai gaji anggota sebelumnya!); tombol `pemeriksaan` Pengurus (`/pemeriksaan`) tidak tersedia; `Manajer` tidak bisa menyesuaikan `jumlah_disetujui`/`tenor`/`metode_perhitungan`/`jasa_persen`; link `dokumen_pendukung` & `bukti_pencairan` tidak tampil; `prefill` tidak di-refresh setelah submit/SSE.
16. **[F-H4] `CicilanPage.tsx` (`I-5`, `O-5`):** **`targetJadwal` tidak di-reset saat pindah pinjaman** (menyebabkan error `400` saat bayar); rincian `alokasi_pembayaran` tidak pernah dirender; `tgl_bayar` tidak ada; `Pelunasan Dipercepat` tidak mengisi/memvalidasi total sisa kewajiban; pinjaman `Lunas` masih bisa dipilih & disubmit.
17. **[F-H5] `SaldoKoperasiPage.tsx`:** Tombol `Balik` tetap muncul pada transaksi yang sudah pernah dibalik; upload & pratinjau `bukti_transaksi` tidak ada.
18. **[F-H6] `LaporanPage.tsx` (`O-8`):** Snapshot tersimpan tidak bisa dilihat/dicetak PDF; filter tanggal `periode_awal`/`periode_akhir` diabaikan backend untuk `O-1..O-7`; tidak mendengarkan event real-time SSE.
19. **[F-H7] `DocumentModal.tsx` & `pdfGenerator.ts`:** Banyak field spesifikasi `IO_Koperasi_PT_ABC_revisi.docx` belum ditampilkan di `[O-1]`–`[O-8]` (mis. kartu tunggal `O-1`, baris jumlah & akumulasi `O-2`, detail bank `O-3`/`O-6`, pemeriksaan & jadwal pertama `O-4`, rincian `alokasi` `O-5`, detail pengesahan & kas awal `O-8`); `handleDownloadPdf` tanpa `try/catch`; teks `terbilang` panjang tidak di-wrap di PDF; tanda tangan PDF bisa terpotong di batas halaman; CSS print memotong modal scroll.
20. **[F-H8] `HakAksesLogPage.tsx`:** Belum ada editor `kop_surat`, ubah `role`, dan `reset_password`; `useEffect` menimpa perubahan draft saat `policy` berubah.

---

## 4. Temuan MEDIUM (Keamanan, Validasi & Kualitas Kode)

- **[M-1] `nextDocNumber` rusak saat urutan ≥ 10000** (`database.ts:54-69`): `substr(col, -4)` memotong `10000` menjadi `0000`.
- **[M-2] Campuran waktu lokal WIB vs UTC** (`database.ts:25` vs `dashboardRoutes.ts:12`, `authRoutes.ts:55`, dan 6 file frontend memakai `toISOString().slice(0,10)`): Bisa geser tanggal pada pukul 00:00–06:59 WIB.
- **[M-3] Presisi `round2` & selisih pembulatan `estimateLoanTerms` vs `generateInstallmentSchedule`** (`database.ts:21`, `balanceService.ts:367-409`).
- **[M-4] Validasi input kurang ketat:** `jasa_persen`, `metode_perhitungan`, `tenor_bulan` float (`Math.floor(6.9)` → `6`), format tanggal ISO `YYYY-MM-DD`, serta `typeof === 'string'` pada JSON body login/password.
- **[M-5] `Pelunasan Dipercepat` menerima nominal kecil** (`cicilanRoutes.ts:276-288`) & keunikan `no_referensi` transfer belum ditegakkan pada `I-3`/`I-5`.
- **[M-6] Pemisahan tugas (`SoD`) pencairan:** `POST /api/pinjaman/:id/cairkan` mengizinkan `Manajer` sekaligus menyetujui dan mencairkan.
- **[M-7] PDF userServed `inline` tanpa CSP `sandbox`** (`app.ts:97`), **neutralisasi formula Excel (CWE-1236)** belum ada (`reportRoutes.ts:540`), dan `GET /api/public/policy` berbagi bucket rate-limit dengan `POST /api/public/pendaftaran` (`app.ts:56-68`).
- **[M-8] Hardening auth:** Login mencocokkan kolom non-unik (`nama`/`email`); `jwt.verify` tanpa `{ algorithms: ['HS256'] }`; tidak ada invalidasi token saat logout/ganti password; `app.ts:125` mengembalikan raw `err.message` pada error `500`.
- **[M-9] Tidak ada period-lock pada laporan `O-8` yang sudah `Disahkan`** & transaksi backdated masih bisa masuk ke periode tertutup.
- **[M-10] `GET /api/kas` mengabaikan filter tanggal satu sisi** (`kasRoutes.ts:20-23`).
- **[M-11] Stale closures & race conditions di frontend:** `koperasi:realtime-update` listener menangkap state awal di `SimpananPage`/`PinjamanPage`/`CicilanPage`; switch cepat anggota/pinjaman tidak membatalkan fetch sebelumnya.
- **[M-12] `.catch(() => {})` menelan semua error** (termasuk `DashboardPage` stuck di teks loading bila API gagal).
- **[M-13] `idempotency_key` dibuat ulang tiap klik submit (`Date.now()`)**, bukan per draft form, dan tombol aksi mutasi kekurangan state `disabled`/busy.
- **[M-14] `colSpan` tabel tidak cocok** di `AnggotaPage:332`, `PinjamanPage:242`, `LaporanPage:151`; `<input type="file">` di `PinjamanPage` tidak di-reset; `window.prompt` membatalkan diam-diam; mutasi `timersRef` di dalam state updater `FeedbackPopupHost.tsx`.
- **[M-15] `App.tsx:41-59` & `lib/api.ts:46-55, 161-183`:** Error jaringan sementara saat cek `/api/auth/me` langsung logout; `openAuthenticatedAttachment` rentan popup-blocker (`window.open` sesudah `await`).

---

## 5. Temuan Skema (`database/schema_sqlite.sql`), `seed.ts` & LOW

### Skema SQLite (`schema_sqlite.sql`)
- `CHECK(total_simpanan = total_simpanan_pokok + total_simpanan_wajib + total_simpanan_sukarela)` memakai equality exact float pada `NUMERIC` (lebih aman gunakan `INTEGER` rupiah atau `ABS(...) < 0.01`).
- `batch_potongan_gaji.periode` hanya mengecek `length(periode) = 7` (tidak memvalidasi format; catatan: dokumen IO menulis `MM/YYYY` sementara skema & aplikasi memakai `YYYY-MM`).
- Belum ada `CHECK` bahwa `disahkan_oleh` & `tgl_pengesahan` wajib terisi saat `status_pengesahan = 'Disahkan'`, serta aturan konsistensi di `pinjaman`, `alokasi_pembayaran`, dan `detail_potongan_gaji`.
- Belum ada unique index parsial untuk `no_referensi` pada transaksi `Transfer`.

### `seed.ts` & LOW
- Seluruh 7 akun seed memakai password sama `'password123'` (wajar untuk demo lokal, **wajib diganti** bila dipublikasikan).
- `seedIfEmpty()` hanya mengecek jumlah baris tabel `users`.
- `tgl_jatuh_tempo_pertama` pinjaman seed adalah `2026-12-10` (7 hari setelah pencairan `2026-12-03`).
- `no_laporan` preview `O-8` (`LOK-YYYY-MM`) berbeda format dari snapshot tersimpan (`LOK-YYYY-0001`).
- Teks backtick mentah (`` `transaksi_kas` ``, `` `gaji.db` ``) masih tampil langsung di heading UI beberapa halaman.
- Beberapa tombol tutup modal kekurangan `aria-label`.
- Tidak ada graceful shutdown handler (`SIGINT`/`SIGTERM`) di `server/src/index.ts`.
- Helper `formatPlafonLabel`, `formatRpCompact`, `getCurrentPeriode` di `client/src/lib/api.ts` tidak lagi terpakai.

---

## 6. Urutan Prioritas Perbaikan yang Disarankan

1. **Prioritas 1 — Blocker / Critical (`C-1` s.d. `C-11`):**
   - Perbaiki urutan `UPDATE status_verifikasi` sebelum alokasi di `cicilanRoutes.ts` (`Lunas`).
   - Bungkus seluruh verifikasi/keputusan/pencairan/pembalikan kas/pengajuan/idempotensi dalam `runInTransaction` + syarat `WHERE status = ...` + cek `changes === 1`.
   - Tutup kebocoran SSE (`broadcastRefresh`) & celah `/api/uploads` (`id_anggota === null`).
   - Perbaiki `NotificationBell` + `notificationRoutes` + `notificationService` (`read`/`read-all`/`unread_count`).
   - Perbaiki `keputusan` agar mengecek `sisa_plafon_tersedia`, `koreksi` agar tidak merusak transaksi terhubung, `berkas_ktp` di `AnggotaPage`, dan tautan dashboard `Manajer`.
2. **Prioritas 2 — Aturan Bisnis & Kelengkapan IO (`H-1` s.d. `F-H8`):**
   - Validasi slip gaji `gaji_bersih`, re-cek plafon saat pencairan, proteksi jaminan pada penarikan simpanan, keunikan batch SP/SW, akurasi historis `O-2/O-3/O-5/O-6/O-8`, reset state `gajiBersih`/`targetJadwal` di UI, fitur pemeriksaan Pengurus & custom keputusan Manajer, serta kelengkapan field PDF/Modal `O-1..O-8`.
3. **Prioritas 3 — Hardening, Validasi & UX (`M-1` s.d. `LOW`):**
   - Perbaiki `nextDocNumber`, standarisasi timezone WIB, CSP sandbox PDF, sanitasi Excel, pisahkan rate-limit signup, bersihkan backtick mentah di UI, dan perbaiki pagination PDF + error handling.
4. **Tambahkan Regression Test di `server/tests/api.test.ts`:**
   - Pelunasan angsuran terakhir oleh `Anggota` yang diverifikasi `Pengurus` → pastikan `pinjaman.status_pinjaman === 'Lunas'`.
   - Verifikasi paralel (concurrent verify + reject), penarikan melebihi agunan pinjaman aktif, notifikasi `read`/`read-all`, akses upload oleh akun tanpa `id_anggota`, dan koreksi kas yang terhubung ke transaksi sumber.
