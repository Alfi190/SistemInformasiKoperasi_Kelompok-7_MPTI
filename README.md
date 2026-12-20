# Sistem Informasi Koperasi Karyawan PT ABC (Padang, Sumatera Barat)

> **Tugas Kelompok 7** — Mata Kuliah Manajemen Proyek Teknologi Informasi (MPTI).

Aplikasi web manajemen operasional **Koperasi Karyawan PT ABC** berbasis **SQLite 3 (`database/gaji.db`, tepat 14 tabel)** yang mengimplementasikan spesifikasi revisi **`[I-1]` s.d. `[I-7]`** dan **`[O-1]` s.d. `[O-8]`**, mendukung **3 peran ketat** (**Pengurus**, **Manajer**, dan **Anggota**), dokumen resmi **PDF & Excel**, serta **notifikasi real-time (SSE)**.

---

## Ringkasan Arsitektur & Teknologi

| Lapisan | Teknologi & Implementasi |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, jsPDF + AutoTable |
| **Backend** | Node.js 22+ (`node:sqlite`), Express 4, TypeScript, JWT (`HS256`), `bcryptjs`, Multer (+ validasi magic bytes), ExcelJS |
| **Real-Time & UX** | Server-Sent Events (`/api/notifikasi/stream`), deep-link notifikasi langsung ke baris transaksi, dan pop-up feedback global |
| **Basis Data** | SQLite 3 (`database/gaji.db`, **14 tabel**, auto-seed saat pertama kali dijalankan) & kebijakan dinamis `database/kebijakan_koperasi.json` |
| **Keamanan** | RBAC 3 peran ketat (`Pengurus`, `Manajer`, `Anggota`), pemisahan tugas (SoD) keputusan vs pencairan pinjaman, rate limiting terpisah login/policy/pendaftaran, autentikasi & CSP `sandbox` pada `/api/uploads`, transaksi atomik SQLite (`BEGIN IMMEDIATE`), sanitasi formula Excel (CWE-1236), dan revokasi token saat logout/ganti password/nonaktif |

---

## Hak Akses 3 Peran (RBAC)

| Peran | Akses & Kewenangan Utama |
|---|---|
| **Anggota** | Melihat saldo simpanan, plafon `80%`, dan sisa pinjaman pribadi (tidak melihat saldo kas koperasi); mengajukan perubahan data `[I-7]`; menyetor Simpanan Sukarela `[I-3]`; mengajukan penarikan simpanan `[I-6]`; mengajukan pinjaman `[I-4]`; membayar angsuran / top-up parsial / pelunasan dipercepat `[I-5]`; mencetak dokumen pribadi (`[O-1]` s.d. `[O-7]`). |
| **Pengurus** | Mendaftarkan anggota langsung & memverifikasi pendaftaran daring **beserta konfirmasi penerimaan Simpanan Pokok Tunai Rp 100.000** `[I-1] -> [O-1]`; memverifikasi perubahan data `[I-7] -> [O-7]`; menginput & memverifikasi batch potongan gaji Simpanan Wajib `[I-2] -> [O-2]`; memverifikasi setoran sukarela `[I-3] -> [O-3]` & penarikan `[I-6] -> [O-6]`; melakukan pemeriksaan kelayakan `[I-4]` dan **mencairkan dana pinjaman** (membentuk `jadwal_angsuran`); memverifikasi pembayaran angsuran `[I-5] -> [O-5]`; mengelola kas operasional (`transaksi_kas`) dan menyimpan snapshot Laporan Operasional `[O-8]`. |
| **Manajer** | Memutuskan persetujuan/penolakan pinjaman `[O-4]` (dengan pengecekan **sisa plafon tersedia**, **saldo kas**, dan **batas 35% gaji bersih** — terpisah dari tugas pencairan oleh Pengurus); memantau Saldo Kas Koperasi & mutasi kas; memeriksa dan mengesahkan atau menandai *Perlu Perbaikan* Laporan Operasional `[O-8]` (hanya bisa *Disahkan* bila rekonsiliasi **`Seimbang`**); mengelola kebijakan koperasi (`kebijakan_koperasi.json`), kop surat, dan akun pengguna (`users`). |

---

## Alur Proses Bisnis & Dokumen (`[I-1]`–`[I-7]` → `[O-1]`–`[O-8]`)

1. **Keanggotaan `[I-1]` → `[O-1]`:**
   - **Pendaftaran Mandiri** (melalui halaman login): status `Menunggu` dengan `id_anggota = NULL`, wajib unggah KTP, konfirmasi pembayaran **Simpanan Pokok Rp 100.000 secara Tunai**, dan persetujuan potong gaji **Simpanan Wajib** bulanan.
   - **Verifikasi / Pendaftaran Langsung oleh Pengurus:** saat Pengurus mengonfirmasi uang **Tunai Rp 100.000 diterima**, sistem secara atomik membuat `anggota` + `users` + `transaksi_kas` (`Penerimaan`) + `transaksi_simpanan` (`Pokok`, `Setoran`, `Tunai`, `Terverifikasi`). Saldo awal anggota langsung **Rp 100.000** (plafon `80%` = **Rp 80.000**).
   - Menerbitkan **Kartu dan Dokumen Keanggotaan `[O-1]`**.
2. **Potongan Gaji Simpanan `[I-2]` → `[O-2]`:**
   - Draft batch periode **`YYYY-MM`** otomatis mengisi `simpanan_pokok = 0` bagi anggota yang sudah membayar SP (mencegah pembayaran ganda), lalu menghitung Simpanan Wajib bulanan (`Rp 50.000`).
   - Saat diverifikasi Pengurus, secara atomik memposting `transaksi_kas` dan `transaksi_simpanan` terhubung.
3. **Setoran Simpanan Sukarela `[I-3]` → `[O-3]` & Penarikan Simpanan `[I-6]` → `[O-6]`:**
   - Setoran transfer wajib mencantumkan bank asal, no. referensi unik, tanggal transfer, dan bukti transfer sah (magic bytes).
   - Penarikan simpanan menjaga saldo per jenis, antrean `Menunggu`, **jaminan minimum eksposur pinjaman aktif**, dan kecukupan saldo kas koperasi.
4. **Pinjaman `[I-4]` → `[O-4]`:**
   - Plafon maksimal **`80% × saldo simpanan terverifikasi`** dan estimasi angsuran **`≤ 35% × gaji bersih`**.
   - Validasi anti-manipulasi `gaji_bersih` terhadap data penggajian (wajib lampirkan slip gaji jika melebihi referensi).
   - Keputusan **Manajer** menerbitkan SK `[O-4]` (belum membuat jadwal angsuran).
   - Pencairan aktual oleh **Pengurus** (pemisahan tugas / SoD) mencatat pengeluaran kas dan **membentuk `jadwal_angsuran` `1..N`**.
5. **Pembayaran Angsuran `[I-5]` → `[O-5]`:**
   - Mendukung **Angsuran Berjalan**, **Kekurangan Parsial (Top-up)**, dan **Pelunasan Dipercepat**.
   - Dialokasikan ke `jadwal_angsuran` melalui tabel normalisasi **`alokasi_pembayaran`** (prioritas jasa lalu pokok). Status pinjaman otomatis berubah **`Lunas`** saat sisa pokok mencapai `0` (baik input langsung Pengurus maupun verifikasi transfer Anggota).
6. **Perubahan Data Anggota `[I-7]` → `[O-7]`:**
   - Data baru baru diterapkan ke tabel `anggota` (dan `users.nama` bila nama diubah) setelah diverifikasi `Pengurus`.
7. **Buku Kas Terpisah (`transaksi_kas`) & Laporan Operasional `[O-8]`:**
   - Transaksi kas **tidak pernah dihapus**; koreksi dilakukan dengan transaksi pembalik (`id_transaksi_asal`), dan transaksi kas yang terhubung ke modul sumber (`simpanan`, `potongan gaji`, `angsuran`, `pinjaman`) tidak dapat dibalik langsung dari buku kas.
   - Snapshot `[O-8]` memverifikasi keseimbangan matematis kas + kelengkapan tautan, nominal, arah kas, dan status pembalikan seluruh transaksi sumber (**`Seimbang`** vs **`Perlu Pemeriksaan`**).

---

## Kebijakan Koperasi Bawaan (`database/kebijakan_koperasi.json`)

| Parameter Kebijakan | Nilai Bawaan | Rentang Valid |
|---|---|---|
| **Simpanan Pokok (1x Tunai saat pendaftaran `[I-1]`)** | `Rp 100.000` | `> Rp 0` |
| **Simpanan Wajib (bulanan `[I-2]`)** | `Rp 50.000` | `> Rp 0` |
| **Plafon Maksimal Pinjaman** | **`80%` Saldo Simpanan** | `1%` s.d. `100%` |
| **Batas Angsuran terhadap Gaji Bersih** | **`35%` Gaji Bersih** | `1%` s.d. `50%` |
| **Jasa / Bunga Default** | `1% / bulan` (`Flat`) | `0%` s.d. `100%` (`Flat` / `Tanpa Jasa`) |

---

## Struktur Direktori & Dokumen Proyek

```text
koperasi-pt-abc/
├── client/                              # React 19 + Vite 6 + Tailwind CSS v4
│   ├── src/
│   │   ├── components/                  # AppLayout, NotificationBell, FeedbackPopupHost, DocumentModal
│   │   ├── lib/                         # api.ts, pdfGenerator.ts ([O-1]..[O-8])
│   │   └── pages/                       # Login, Dashboard, Anggota, Simpanan, SaldoKoperasi, Pinjaman, Cicilan, Laporan, HakAksesLog
│   └── tests/                           # Unit test utilitas client (6 test)
├── server/                              # Express 4 + node:sqlite + SSE
│   ├── src/
│   │   ├── db/                          # database.ts, seed.ts (5 anggota awal + 2 pengelola)
│   │   ├── middleware/                  # auth.ts, rateLimit.ts, upload.ts
│   │   ├── routes/                      # auth, notification, dashboard, anggota, simpanan, kas, saldo, pinjaman, cicilan, report, admin
│   │   └── services/                    # balanceService, policyService, fileMetaService, notificationService
│   └── tests/                           # E2E API, bisnis, keamanan & concurrency (8 test)
├── database/
│   ├── IO_Koperasi_PT_ABC_revisi.docx   # Spesifikasi resmi Input [I-1..I-7] & Output [O-1..O-8]
│   ├── rancangan_database_...md         # Spesifikasi rancangan database 14 tabel (gaji.db)
│   ├── schema_sqlite.sql                # Skema SQLite 3 (14 tabel)
│   ├── schema_mysql.sql                 # Referensi skema MySQL 8+ (14 tabel)
│   └── kebijakan_koperasi.json          # Kebijakan & kop surat Padang
├── Kumpulan Template Dokumen ASI ...pdf # Kumpulan template dokumen ASI terbaru ([I-1..I-7], [O-1..O-8])
├── ASI_Baru_Program_Koperasi_PT_ABC.*   # Diagram ASI terbaru (.drawio, .svg)
├── ERD_KOPERASI_PT_ABC.svg              # Diagram ERD 14 tabel gaji.db
├── DAFTAR_PEGAWAI_PERSONALIA.md         # Data aktif gaji.db + arsip referensi pegawai PT ABC Padang
├── DESIGN.md                            # Sistem desain antarmuka (Biru & Putih, Plus Jakarta Sans)
├── AUDIT_APLIKASI_V3.md                 # Laporan audit aplikasi V3 (status: diperbaiki)
└── AUDIT_DOKUMEN_V3.md                  # Laporan audit sinkronisasi dokumen
```

---

## Prasyarat, Instalasi & Menjalankan Aplikasi

- **Node.js 22+** (wajib karena backend menggunakan modul bawaan `node:sqlite`).

```bash
git clone https://github.com/Alfi190/SistemInformasiKoperasi_Kelompok-7_MPTI.git
cd SistemInformasiKoperasi_Kelompok-7_MPTI

npm install
npm --prefix server install
npm --prefix client install
```

### Mode Pengembangan
```bash
npm run dev
```
Frontend berjalan di `http://localhost:5173` dan Backend API di `http://localhost:3000`.

### Mode Produksi
```bash
npm run build
npm start
```

---

## Akun Bawaan (`database/gaji.db`)

Seluruh akun seed pengembangan menggunakan password default **`password123`** *(wajib diganti sebelum deployment publik)*:

| Peran | Login Menggunakan | Nama |
|---|---|---|
| **Pengurus** | `pengurus01` atau `Rina Kusuma` | Rina Kusuma |
| **Manajer** | `manajer01` atau `Hendra Wijaya` | Hendra Wijaya |
| **Anggota (5 akun awal)** | NIP `19980412001` s.d. `19971209005`, Nama, `AGT-2026-0001` s.d. `0005`, atau email | Andi Pratama, Siti Nurhaliza, Rahmat Hidayat, Budi Santoso, Dewi Lestari |

---

## Pengujian & Pemeriksaan Kualitas

```bash
npm run typecheck   # TypeScript server & client
npm test            # 14/14 test (8 server E2E + 6 client unit)
npm run build       # Build produksi frontend
```
