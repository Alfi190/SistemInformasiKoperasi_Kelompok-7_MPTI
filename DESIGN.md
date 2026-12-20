# DESIGN.md: Arah Desain Antarmuka SI Koperasi Karyawan PT ABC

> **Design Read:** Membaca proyek ini sebagai aplikasi web operasional keuangan koperasi karyawan (multi-peran Pengurus, Manajer, Anggota) untuk PT ABC Padang, Sumatera Barat, dengan bahasa visual **Arsip Biru & Putih (*Crisp Institutional Blue & White Ledger*)**, dial **ENERGY 2 / RHYTHM 2 / MOTION 1**.

## 1. Prinsip Utama & Batasan Mutlak (Zero Functional Regression)

Seluruh penyempurnaan antarmuka yang mengacu pada dokumen ini **hanya berlaku pada lapisan presentasi** (CSS, token warna, tipografi, spasi, susunan hierarki kartu, kontras WCAG, aksesibilitas keyboard, dan target sentuh responsif).

Aturan mutlak agar tidak mengganggu fungsi program:
1. Tidak mengubah kontrak endpoint API backend (`/api/*`), skema SQLite, maupun struktur payload JSON.
2. Tidak mengubah aturan bisnis, rumus perhitungan saldo/plafon/bunga/cicilan, alur verifikasi, guard RBAC, maupun log aktivitas.
3. Tidak mengubah isi dokumen resmi maupun logika ekspor PDF (`pdfGenerator.ts`) dan Excel (`reportRoutes.ts`).
4. Seluruh handler `onClick`, `onSubmit`, `onChange`, validasi form, dan prop komponen tetap dipertahankan 100%.

---

## 2. Identitas Visual: Arsip Biru & Putih (Crisp Institutional Blue & White)

Koperasi karyawan membutuhkan tampilan akuntansi korporat yang bersih, terang, mudah dibaca berjam-jam, dan terasa resmi seperti dokumen administrasi PT ABC. Palet **Biru & Putih** memadukan kertas putih bersih (`#FFFFFF` / `#F8FAFC`), panel sekunder biru es sangat lembut (`#EFF4FA`), tinta slate gelap berkontras tinggi (`#0F172A`), biru tua institusional (`#1E3A8A`) sebagai warna utama, dan satu aksen biru cerah terukur (`#0369A1` / `#0284C7`) untuk penanda sekunder dan seri pembeda grafik.

### Tiga Dial Liveliness (`antislop` Part 3)
- **ENERGY 2 (Balanced):** Tegas dan berwibawa lewat header biru tua institusional (`#1E3A8A`), angka saldo berukuran besar pada titik fokus utama, dan garis pembatas bersih `#CBD5E1` tanpa efek *glow* atau gradasi berlebihan.
- **RHYTHM 2 (Consistent with Deliberate Breaks):** Halaman utama memberi ruang dominan pada satu panel fokus (misalnya ringkasan kas atau saldo pribadi), diikuti panel operasional sekunder dan tabel rincian dengan kepadatan berbeda.
- **MOTION 1 (Static / Functional Hover):** Transisi warna/border hover dan fokus cepat (`150ms ease`). Tidak ada animasi *bounce*, *floating*, *pulse* berulang, atau animasi masuk halaman berantai.

---

## 3. Palet Warna (Terverifikasi WCAG 2.x AA)

Seluruh pasangan warna di bawah memenuhi standar minimal `4.5:1` untuk teks normal dan `3.0:1` untuk teks besar serta batas komponen UI.

| Peran Warna | Token / Kode Hex | Penggunaan Tepat | Rasio Kontras Terukur |
|---|---|---|---|
| **Inti 1: Putih Bersih & Kanvas Dingin** | `#F8FAFC` (canvas), `#FFFFFF` (panel/kartu), `#EFF4FA` (input readonly / header tabel / sidebar), `#CBD5E1` (garis batas) | Latar utama bersih tanpa rona krem dan pemisah kolom rapi | Dasar putih cerah dan bersih |
| **Inti 2: Tinta Slate Gelap** | `#0F172A` (tinta utama), `#334155` (label sekunder), `#475569` (keterangan/placeholder) | Seluruh label, nilai tabel, dan paragraf | `17.85:1` (`#0F172A` di `#FFFFFF`), `17.06:1` (`#0F172A` di `#F8FAFC`), `7.58:1` (`#475569` di `#FFFFFF`) |
| **Inti 3: Biru Tua Institusional** | `#1E3A8A` (primer), `#1E40AF` (hover primer), `#EFF6FF` (latar status aktif/disetujui), `#DBEAFE` (teks lembut di atas biru tua) | Header aplikasi, navigasi aktif, tombol simpan/setujui primer, dan penanda saldo sehat | `10.36:1` (putih di `#1E3A8A`), `8.72:1` (putih di `#1E40AF`), `8.49:1` (`#DBEAFE` di `#1E3A8A`), `9.37:1` (`#1E3A8A` di `#EFF4FA`) |
| **Aksen Biru Sekunder** | `#0369A1` (tombol/tautan sekunder), `#075985` (hover sekunder), `#0284C7` / `#60A5FA` (garis aksen / seri grafik ke-2), `#E0F2FE` (latar pending) | Fokus tindakan tertunda (`Menunggu Verifikasi`, pinjaman pending), tombol ekspor/edit sekunder, dan pembeda grafik | `5.93:1` (`#0369A1` di `#FFFFFF` dan putih di `#0369A1`) |
| **Status Semantik Bahaya** | `#991B1B` (teks), `#FEF2F2` / `#FEE2E2` (latar) | Status `Ditolak`, gagal validasi, dan `Belum Terlaksana` (selalu berpasangan dengan teks + ikon) | `7.60:1` (`#991B1B` di `#FEF2F2`) |

---

## 4. Tipografi & Penjajaran Angka

1. **Font Tunggal Selaras (`Plus Jakarta Sans`):** Seluruh antarmuka — mulai dari judul halaman, menu navigasi, label formulir, tombol, tabel, hingga kode dokumen dan nominal Rupiah — menggunakan satu keluarga huruf `Plus Jakarta Sans` yang bersih, berkarakter khas Indonesia/modern, namun tetap familiar dan nyaman dibaca di aplikasi operasional.
2. **Penjajaran Angka (`tabular-nums` / `tnum`):** Kelas `.font-ledger` mewarisi `Plus Jakarta Sans` yang sama namun mengaktifkan `font-variant-numeric: tabular-nums` dan `font-feature-settings: "tnum" 1` agar nilai mata uang (`Rp ...`), NIP, nomor transaksi (`AGT-`, `PJ-`, `SP-`), tanggal, dan kode dokumen (`[I-1]`..`[I-7]`, `[O-1]`..`[O-8]`) tetap lurus vertikal di tabel tanpa berganti jenis font.

---

## 5. Komponen, Hierarki & Motif Identitas

1. **One Focal Point per Screen (Titik Fokus Tunggal):**
   - Di `DashboardPage` dan `SaldoKoperasiPage`, ringkasan terpenting ditampilkan dalam satu panel utama yang menonjol (`border-t-4 border-t-[#1E3A8A]` + angka besar), disertai 3 metrik pendukung ringkas yang lebih tenang. Tidak lagi memakai 4 kartu berukuran sama dengan 4 warna atas berbeda.
2. **Motif Identitas "Ledger Rule & Stamp" (Garis Arsip & Cap Dokumen):**
   - Header tiap formulir `[I-1]`-`[I-7]` dan tabel memakai garis atas `border-t-2 border-t-[#1E3A8A]` di atas panel putih dengan header tabel `#EFF4FA` bertinta `#334155`.
   - Kode input/output (`[I-1]`, `[O-4]`, status verifikasi) menggunakan gaya cap administrasi bersudut tegas (`rounded-xs` / `2px`), **bukan** kapsul pill `rounded-full`.
3. **Skala Radius Terkendali (`R-11`):**
   - `2px` (`rounded-xs`): Cap status, kode dokumen, dan tag kategori tabel.
   - `6px` (`rounded-md`): Tombol aksi, kolom input formulir, dan item navigasi.
   - `8px` (`rounded-lg`): Panel formulir, kartu ringkasan, dan modal dialog.
4. **Elevasi Datar (`R-12`):**
   - Panel dan kartu pada halaman duduk datar di atas `#F8FAFC` menggunakan border `#CBD5E1` tanpa bayangan mengambang (`shadow-none`). Bayangan (`shadow-xl`) hanya dipakai pada modal dialog.
5. **Aksesibilitas & Mobile (`R-03`, `R-25`, `R-26`, `R-27`, `R-32`):**
   - Semua tombol interaktif dan navigasi mobile memenuhi target sentuh memadai (`min-h-[38px]` hingga `min-h-[44px]`).
   - Seluruh elemen fokus memakai indikator `:focus-visible` `2px` berwarna `#1E3A8A` dengan offset `2px` (tidak ada `outline: none` tanpa pengganti).
   - Semua modal dapat ditutup dengan tombol `Escape` dan memakai `role="dialog" aria-modal="true"`.
   - Seluruh em dash pada teks UI dihindari dan diganti tanda baca standar Indonesia.

---

## 6. Alasan Satu Baris per Keputusan Desain (`R-31`)

| Aspek | Keputusan & Alasan Satu Baris |
|---|---|
| **Warna** | Kanvas `#F8FAFC`, panel putih `#FFFFFF`, tinta slate `#0F172A`, dan biru institusional `#1E3A8A` / `#0369A1` memberi kesan korporat bersih, segar, dan melampaui rasio WCAG AA 4.5:1. |
| **Tipografi** | Satu font selaras `Plus Jakarta Sans` untuk seluruh teks, input, kode, dan angka, disertai `tabular-nums` (`tnum`) agar kolom nominal Rupiah dan nomor transaksi tetap sejajar vertikal tanpa perbedaan font. |
| **Tata Letak** | Setiap halaman menempatkan satu panel ringkasan utama diikuti formulir atau tabel kerja, memutus pola "4 kartu seragam + sidebar generik". |
| **Spasi & Elevasi** | Panel duduk datar di atas `#F8FAFC` dengan border `#CBD5E1` agar struktur tabel lebih fokus, dan bayangan hanya diberikan pada modal aktif sebagai penanda lapis atas. |
| **Badge & Radius** | Status memakai cap bersudut tegas (`2px`) berpasangan dengan teks jelas, menghindari kapsul pill dekoratif agar tampil seperti dokumen pencatatan resmi. |
| **Ikon & Gerakan** | Ikon diselaraskan seperlunya sebagai penanda tindakan fungsional, dan gerakan dibatasi pada transisi hover/focus `150ms` (`MOTION 1`) tanpa animasi mengambang. |
