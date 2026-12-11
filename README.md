# Sistem Informasi Koperasi Karyawan PT ABC (Padang, Sumatera Barat)

> Tugas Kelompok 7 - Mata Kuliah Manajemen Proyek Teknologi Informasi (MPTI).

Aplikasi web manajemen operasional **Koperasi Karyawan PT ABC** dengan 3 peran pengguna (**Anggota**, **Petugas**, dan **Pengurus**), integrasi data kepegawaian **SI Personalia & SI Penggajian**, ekspor dokumen resmi **PDF (`[O1]`-`[O9]`) & Excel**, serta **notifikasi real-time (SSE)**.

## Fitur Utama
- **Keanggotaan `[I1]` -> `[O1]`:** Verifikasi NIP ke SI Personalia PT ABC, pendaftaran langsung oleh Petugas maupun pendaftaran mandiri daring (dengan verifikasi & aktivasi Petugas), serta cetak Kartu Keanggotaan `[O1]`.
- **Simpanan `[I2]` & `[I3]` -> `[O2]` & `[O3]`:** Penarikan Simpanan Pokok & Wajib otomatis via Potong Gaji SI Penggajian, setoran Simpanan Sukarela, dan antrean verifikasi bukti setoran anggota.
- **Saldo & Plafon Koperasi `[O4]`:** Pemantauan saldo simpanan individu, plafon pinjaman berbasis kelipatan simpanan 200%-500% (default 300% / 3x total simpanan), sisa piutang, dan saldo kas koperasi real-time.
- **Pinjaman `[I4]` -> `[O5]`:** Pengajuan pinjaman dengan validasi plafon kelipatan simpanan, saldo kas, dan pengaman potong gaji otomatis maks. 35% gaji bersih (Take Home Pay), persetujuan/penolakan Pengurus, jadwal angsuran otomatis, serta penyelesaian kewajiban resign melalui potongan saldo simpanan + uang pesangon/gaji terakhir via HRD.
- **Cicilan & Potong Gaji `[I5]` & `[I6]` -> `[O6]` & `[O7]`:** Realisasi potong gaji cicilan tunggal/batch bulanan, pemberitahuan potong gaji tertunda `[O6]`, pelunasan manual `[I6]`, dan verifikasi bukti bayar anggota.
- **Laporan `[O8]` & `[O9]` & Pengawasan Pengurus:** Ekspor PDF & Excel (`[O1]`-`[O9]`), pengesahan laporan operasional `[O9]`, pengelolaan pegawai SI Personalia, akun pengelola, kebijakan koperasi, dan log aktivitas.
- **Notifikasi Real-Time (SSE):** Lonceng notifikasi + pop-up toast real-time untuk Anggota, Petugas, dan Pengurus beserta navigasi langsung ke data terkait.

## Prasyarat
- **Node.js 22+** (wajib karena backend memakai modul bawaan `node:sqlite`).

## Instalasi & Menjalankan (Untuk Anggota Kelompok)

```bash
git clone https://github.com/Alfi190/SistemInformasiKoperasi_Kelompok-7_MPTI.git
cd SistemInformasiKoperasi_Kelompok-7_MPTI

# Install seluruh dependensi (root, server, dan client)
npm install
npm --prefix server install
npm --prefix client install
```

### Mode Produksi (1 Port `http://localhost:3000`)
```bash
npm run build
npm start
```

### Mode Pengembangan (Hot Reload: Client `http://localhost:5173`, Server `http://localhost:3000`)
```bash
npm run dev
```

> **Catatan Basis Data:** File `database/koperasi.db` sengaja tidak disertakan ke Git agar tidak terjadi konflik antar anggota kelompok. Saat server dijalankan pertama kali, SQLite akan dibuat dan diisi otomatis dari `server/src/db/seed.ts` (45 data pegawai PT ABC Padang, 5 anggota awal aktif, serta akun pengelola). Daftar lengkap NIP pegawai dapat dilihat di [DAFTAR_PEGAWAI_PERSONALIA.md](DAFTAR_PEGAWAI_PERSONALIA.md).

## Akun Bawaan (Setelah Seed Awal)
Password bawaan seluruh akun awal: `password123`

| Peran | Username / NIP | Keterangan |
|---|---|---|
| **Petugas Koperasi** | `petugas01` | Verifikasi pendaftaran, setoran sukarela, cicilan manual, & potong gaji |
| **Pengurus / Pimpinan** | `pengurus01` | Keputusan pinjaman `[O5]`, pengesahan laporan `[O9]`, kebijakan, pegawai, & akun |
| **Anggota Koperasi** | `19980412001` s.d. `19971209005` | Login Anggota menggunakan NIP masing-masing |

## Pengujian & Pemeriksaan Tipe
```bash
npm run typecheck
npm test
```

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
