# Sistem Informasi Koperasi Karyawan PT ABC (Padang, Sumatera Barat)

> **Tugas Kelompok 7** - Mata Kuliah Manajemen Proyek Teknologi Informasi (MPTI).

Aplikasi web manajemen operasional **Koperasi Karyawan PT ABC** yang mengintegrasikan data kepegawaian **SI Personalia** dan potongan gaji **SI Penggajian**, mendukung **3 peran pengguna** (**Anggota**, **Petugas**, dan **Pimpinan**), menyediakan dokumen resmi **PDF (`[O1]`-`[O9]`) & Excel**, serta dilengkapi **notifikasi real-time (SSE)** dan **audit trail**.

---

## Ringkasan Arsitektur & Teknologi

| Lapisan | Teknologi & Implementasi |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, Recharts, Lucide Icons, jsPDF + AutoTable |
| **Backend** | Node.js 22+ (`node:sqlite`), Express 4, TypeScript, JWT Auth, `bcryptjs`, Multer (+ validasi magic bytes), ExcelJS |
| **Real-Time & UX** | Server-Sent Events (`/api/notifikasi/stream`), tabel `notifikasi` persisten, navigasi langsung ke data tujuan, dan pop-up feedback global |
| **Basis Data** | SQLite (`database/koperasi.db`, 11 tabel, auto-seed saat pertama kali dijalankan) & kebijakan dinamis `database/kebijakan_koperasi.json` |
| **Keamanan** | RBAC 3 peran ketat (tanpa peran Admin), rate limiting login, autentikasi berkas `/api/uploads`, validasi magic bytes upload (`.pdf`/`.jpg`/`.png`), transaksi atomik SQLite, dan anti-self-disable guard |

---

## Hak Akses 3 Peran (RBAC)

| Peran | Akses & Kewenangan Utama |
|---|---|
| **Anggota** | Melihat saldo simpanan, plafon kelipatan simpanan, & sisa pinjaman pribadi (tidak melihat saldo kas koperasi); menyetor Simpanan Sukarela `[I3]`; mengajukan pinjaman `[I4]`; mengajukan pembayaran cicilan manual `[I6]`; mencetak dokumen pribadi (`[O1]`, `[O2]`, `[O3]`, `[O4]`, `[O5]`, `[O6]`, `[O7]`, `[O8]`); menerima notifikasi real-time SSE. |
| **Petugas Koperasi** | Mendaftarkan anggota baru & memverifikasi/mengaktifkan pendaftar daring `[I1] -> [O1]`; memproses potong gaji Simpanan Pokok & Wajib `[I2] -> [O2]`; memverifikasi antrean Simpanan Sukarela `[I3] -> [O3]`; memproses pengajuan pinjaman `[I4]`; menjalankan potong gaji cicilan tunggal & batch bulanan `[I5] -> [O6]`; memverifikasi bukti bayar manual/pelunasan `[I6] -> [O7]`; menyusun laporan `[O1]`-`[O8]` dan menindaklanjuti catatan perbaikan `[O9]`. |
| **Pimpinan** | Memutuskan persetujuan/penolakan pinjaman `[O5]` beserta jadwal angsuran otomatis; memantau Saldo Kas Koperasi `[O4]`; memeriksa, memberi catatan, dan mengesahkan atau menandai perlu perbaikan Laporan Operasional `[O9]`; mengelola data pegawai SI Personalia (termasuk status resign/HRD), akun pengelola (`Petugas`/`Pimpinan`), kebijakan koperasi, serta memantau seluruh Audit Trail (`log_aktivitas`). |

---

## Alur Proses Bisnis & Dokumen (`[I1]`-`[I6]` -> `[O1]`-`[O9]`)

1. **Keanggotaan `[I1]` -> `[O1]`:**
   - Verifikasi NIP terhadap **45 data pegawai PT ABC Padang** di SI Personalia (menolak otomatis pegawai berstatus `Non-Aktif`).
   - Tersedia 2 jalur pendaftaran: **pendaftaran mandiri daring** (6 field read-only terpisah: `No. Anggota`, `Nama Lengkap`, `Tempat Lahir`, `Tanggal Lahir`, `Unit/Departemen`, `Jabatan`, ditambah unggah KTP & bukti Simpanan Pokok dengan status menunggu aktivasi Petugas) dan **input langsung oleh Petugas** (langsung `Aktif` & `Terverifikasi`).
   - Menerbitkan **Kartu Keanggotaan `[O1]`** (PDF & preview).
2. **Simpanan `[I2]` & `[I3]` -> `[O2]` & `[O3]`:**
   - **Potong Gaji `[I2]` -> `[O2]`:** Preview dan konfirmasi transaksi atomik Simpanan Pokok (1x saat daftar) & Simpanan Wajib (bulanan) khusus untuk anggota dan pegawai `Aktif` dengan pengecekan kecukupan sisa gaji bersih.
   - **Simpanan Sukarela `[I3]` -> `[O3]`:** Anggota dapat setor tunai/transfer dengan bukti sah (magic bytes); masuk ke antrean verifikasi Petugas dan baru dihitung ke saldo setelah berstatus `Terverifikasi`.
3. **Saldo & Plafon Koperasi `[O4]`:**
   - Agregasi otomatis real-time dari transaksi tercatat (mendukung filter periode `MM/YYYY` dan departemen).
   - Rumus utama:
     - `Total Simpanan = Simpanan Pokok + Simpanan Wajib + Simpanan Sukarela` (status `Terverifikasi`)
     - `Plafon Maksimal = Total Simpanan × Persentase Plafon` (default `300%` / `3x`)
     - `Sisa Pinjaman = Pokok Pinjaman - Total Pokok Terbayar`
     - `Saldo Kas Koperasi = Total Simpanan + Total Cicilan Masuk - Total Pinjaman Dicairkan`
4. **Pinjaman `[I4]` -> `[O5]`:**
   - Menampilkan prefill saldo, sisa plafon kumulatif, sisa kapasitas angsuran `35%` gaji bersih (Take Home Pay), dan status kepegawaian sebelum pengajuan.
   - **Validasi real-time di Form `[I4]`:** langsung menandai bila nominal melebihi **Sisa Plafon Tersedia**, **Saldo Kas Koperasi** (tampilan khusus Petugas), atau **batas angsuran `35%` THP**, serta memblokir pegawai berstatus `Non-Aktif`/resign.
   - Keputusan Pimpinan `[O5]` (Disetujui / Ditolak + alasan), menyimpan 4 snapshot kondisi finansial, membentuk jadwal cicilan `1..N` otomatis, dan mencantumkan **klausul penyelesaian resign via HRD** pada dokumen `[O5]` dan `[O8]`.
5. **Cicilan & Integrasi SI Penggajian `[I5]` & `[I6]` -> `[O6]` & `[O7]`:**
   - **Potong Gaji Cicilan `[I5]` -> `[O6]`:** Mendukung tarik tunggal (dengan guard antrean manual pending, konfirmasi potong lebih awal, dan guard **pegawai aktif**) serta **Batch Potong Gaji Bulanan** (otomatis mengecualikan pegawai resign). Jika sisa gaji kurang, menerbitkan pemberitahuan tertunda `[O6]`.
   - **Pembayaran Manual & Pelunasan Dipercepat `[I6]` -> `[O7]`:** Mendukung pembayaran susulan, **Pelunasan Dipercepat**, serta pelunasan penyelesaian resign HRD; bukti bayar anggota diverifikasi Petugas (bila ditolak, `bukti_bayar` direset bersih) dan menerbitkan **Kuitansi Cicilan `[O7]`**.
6. **Pelaporan `[O8]` & `[O9]`, Penyelesaian Resign HRD, & Audit Trail:**
   - Ekspor **PDF & Excel** terformat untuk seluruh dokumen `[O1]`-`[O9]`.
   - **Pengesahan `[O9]` oleh Pimpinan** dilengkapi **kolom catatan pengesahan / rincian perbaikan** (wajib diisi saat menandai *Perlu Perbaikan*) yang tercatat di Audit Trail dan terkirim real-time ke notifikasi Petugas.
   - **Mekanisme Penyelesaian Resign (HRD):** Saat pegawai/anggota diubah menjadi `Non-Aktif` sementara masih memiliki pinjaman aktif, sistem otomatis menghitung rincian penyelesaian (`potong saldo simpanan` + `potong uang pesangon/gaji terakhir melalui HRD`), mencatatnya ke Audit Trail, dan mengirim notifikasi real-time ke Petugas & Pimpinan.
   - **Notifikasi Real-Time (SSE) & Pop-up Feedback Global:** Lonceng notifikasi aktif di semua peran (klik notifikasi langsung mengarahkan dan menyorot baris/bagian terkait), ditambah pop-up mengambang untuk setiap respon aksi.

---

## Kebijakan Koperasi Bawaan (`database/kebijakan_koperasi.json`)

Seluruh parameter dapat disesuaikan oleh **Pimpinan** melalui menu **Hak Akses & Log -> Kebijakan Koperasi**:

| Parameter Kebijakan | Nilai Bawaan | Rentang Valid |
|---|---|---|
| **Simpanan Pokok (1x saat daftar)** | `Rp 100.000` | `> Rp 0` |
| **Simpanan Wajib (bulanan)** | `Rp 50.000` | `> Rp 0` |
| **Plafon Maksimal Pinjaman (Kelipatan Simpanan)** | **`300%` (`3x` Total Simpanan)** | **`200%` (`2x`) s.d. `500%` (`5x`)** |
| **Batas Angsuran terhadap Gaji Bersih (THP)** | **`35%` Gaji Bersih** | `1%` s.d. `50%` (standar Kopkar `30%-35%`) |
| **Bunga / Jasa Default** | `1% / bulan` | `0%` s.d. `100%` |
| **Pengaman Resign / Berhenti Kerja** | Potong Saldo Simpanan + Pesangon/Gaji Terakhir via HRD | Berlaku otomatis di `[I4]`, `[I5]`, `[O5]`, `[O8]`, & SI Personalia |

---

## Struktur Direktori & Dokumen Proyek

```text
koperasi-pt-abc/
├── client/                              # Aplikasi Web React + Vite + Tailwind CSS
│   ├── src/
│   │   ├── components/                  # AppLayout, NotificationBell, FeedbackPopupHost, DocumentModal
│   │   ├── lib/                         # api.ts (helper format & auth), pdfGenerator.ts ([O1]-[O9])
│   │   └── pages/                       # Login, Dashboard, Anggota, Simpanan, Saldo, Pinjaman, Cicilan, Laporan, HakAksesLog
│   └── tests/                           # Unit test utilitas client (5 test)
├── server/                              # Backend API Express + SQLite + SSE
│   ├── src/
│   │   ├── db/                          # database.ts, seed.ts (45 pegawai PT ABC Padang)
│   │   ├── middleware/                  # auth.ts (JWT & RBAC), upload.ts (magic bytes)
│   │   ├── routes/                      # auth, anggota, simpanan, saldo, pinjaman, cicilan, reports, dashboard, notifikasi, admin
│   │   └── services/                    # balanceService, policyService, logService, notificationService (SSE)
│   └── tests/                           # End-to-end API, bisnis & keamanan (14 test)
├── database/
│   ├── schema_sqlite.sql                # Skema 11 tabel SQLite
│   ├── schema_mysql.sql                 # Referensi skema MySQL
│   └── kebijakan_koperasi.json          # Konfigurasi kebijakan & kop surat Padang
├── ASI_Baru_Program_Koperasi_PT_ABC.*   # Diagram ASI Baru (.drawio, .svg, .png) hasil audit 0 pelanggaran
├── ERD_KOPERASI_PT_ABC.*                # Diagram ERD (.svg, .png)
├── DAFTAR_PEGAWAI_PERSONALIA.md         # Daftar lengkap 45 pegawai PT ABC Padang & status keanggotaan
├── DESIGN.md                            # Panduan sistem desain antarmuka (Biru & Putih, Plus Jakarta Sans)
├── AUDIT_APLIKASI.md                    # Laporan audit keamanan & logika bisnis (V1)
└── AUDIT_APLIKASI_V2.md                 # Laporan verifikasi perbaikan audit (V2)
```

---

## Prasyarat, Instalasi & Menjalankan Aplikasi

### Prasyarat
- **Node.js 22+** (wajib karena backend menggunakan modul bawaan `node:sqlite`).

### Instalasi Dependensi
```bash
git clone https://github.com/Alfi190/SistemInformasiKoperasi_Kelompok-7_MPTI.git
cd SistemInformasiKoperasi_Kelompok-7_MPTI

# Install dependensi root, server, dan client
npm install
npm --prefix server install
npm --prefix client install
```

### Menjalankan dalam Mode Pengembangan (Hot Reload)
Frontend berjalan di `http://localhost:5173` dan Backend API di `http://localhost:3000`:
```bash
npm run dev
```

### Menjalankan dalam Mode Produksi (1 Port `http://localhost:3000`)
```bash
npm run build
npm start
```

> **Catatan Basis Data:** File `database/koperasi.db` tidak disertakan ke Git agar tidak terjadi konflik antar anggota kelompok. Saat server pertama kali dijalankan, SQLite otomatis dibuat dan diisi oleh `server/src/db/seed.ts` (45 pegawai PT ABC Padang, 5 anggota awal aktif dengan total kas awal Rp 10.000.000, serta akun pengelola). Daftar lengkap NIP tersedia di [DAFTAR_PEGAWAI_PERSONALIA.md](DAFTAR_PEGAWAI_PERSONALIA.md).

---

## Cara Login & Akun Bawaan

Aplikasi mendukung login fleksibel menggunakan **Nama Lengkap** (tidak membedakan huruf besar/kecil), **Username**, **NIP**, **No. Anggota**, atau **Email**. Password bawaan seluruh akun seed awal: **`password123`**.

| Peran | Login Menggunakan | Password | Keterangan |
|---|---|---|---|
| **Pimpinan** | `pimpinan01` atau `Hendra Wijaya` | `password123` | Keputusan pinjaman `[O5]`, pengesahan `[O9]`, kebijakan, pegawai, akun, & audit log |
| **Petugas Koperasi** | `petugas01` atau `Rina Kusuma` | `password123` | Aktivasi anggota `[I1]`, verifikasi simpanan `[I3]` & cicilan `[I6]`, potong gaji `[I2]`/`[I5]` |
| **Anggota Awal Aktif (5 orang)** | NIP `19980412001` s.d. `19971209005`, Nama Lengkap (mis. `Andi Pratama`), `AGT-2026-0001`, atau email | `password123` | Saldo & plafon pribadi, setor sukarela, pengajuan pinjaman, cicilan manual, & dokumen |

> **Tips:** Di bagian bawah halaman login tersedia tombol cepat **Akun Pengelola Pengembangan** (`Petugas`, `Pimpinan`, `Anggota (Andi)`). Untuk Pimpinan dan Petugas, gunakan **username** (`pimpinan01` / `petugas01`) atau **nama lengkap** (`Hendra Wijaya` / `Rina Kusuma`), bukan NIP.

---

## Pengujian & Pemeriksaan Kualitas

```bash
# Pemeriksaan tipe TypeScript (server & client)
npm run typecheck

# Build produksi frontend
npm run build

# Jalankan seluruh automated test (14 server E2E/audit test + 5 client unit test)
npm test
```

Cakupan pengujian otomatis meliputi: proteksi PII/endpoint publik, aktivasi pendaftaran daring, verifikasi simpanan sukarela, plafon kelipatan simpanan `3x` (multi-pinjaman & pembulatan angsuran akhir), validasi kebijakan `200%–500%` & `1%–50%` THP, magic bytes upload, guard potong gaji cicilan, sinkronisasi peran `user <-> petugas`, ekspor Excel/PDF `[O1]`-`[O9]`, notifikasi real-time SSE, login multi-identitas, serta perhitungan penyelesaian resign HRD dan pemblokiran pinjaman/potong gaji pegawai resign.

---

## Alur Git Kerja Kelompok

```bash
# Ambil pembaruan terbaru dari main
git pull origin main

# Buat branch baru sebelum mengerjakan fitur
git checkout -b fitur-nama-anda

# Setelah selesai, commit dan push branch lalu buat Pull Request di GitHub
git add .
git commit -m "Deskripsi perubahan"
git push -u origin fitur-nama-anda
```
