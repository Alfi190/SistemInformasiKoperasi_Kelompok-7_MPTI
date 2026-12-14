import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateID, formatPlafonLabel, formatRp, terbilangID } from './api';
import type { PolicyConfig } from '../types';

function drawKopSurat(doc: jsPDF, policy: PolicyConfig, title: string, subtitle: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setDrawColor(27, 54, 93);
  doc.setLineWidth(0.6);
  doc.rect(14, 12, 18, 14);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(27, 54, 93);
  doc.text('PT ABC', 23, 20, { align: 'center' });

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(policy.kop_surat.nama_koperasi, pageWidth / 2 + 6, 16, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(policy.kop_surat.badan_hukum, pageWidth / 2 + 6, 21, { align: 'center' });
  doc.text(`${policy.kop_surat.alamat} | Telp. ${policy.kop_surat.telepon} | ${policy.kop_surat.email}`, pageWidth / 2 + 6, 25.5, {
    align: 'center',
  });

  doc.setLineWidth(0.8);
  doc.setDrawColor(15, 23, 42);
  doc.line(14, 29, pageWidth - 14, 29);
  doc.setLineWidth(0.3);
  doc.line(14, 30.2, pageWidth - 14, 30.2);

  doc.setFontSize(11.5);
  doc.setFont('helvetica', 'bold');
  doc.text(title.toUpperCase(), pageWidth / 2, 37, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, pageWidth / 2, 42, { align: 'center' });
  doc.setTextColor(15, 23, 42);
  return 47;
}

function getTodayLocalIso(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function drawSignatures(
  doc: jsPDF,
  y: number,
  kota: string,
  leftLabel: string,
  rightLabel: string,
  leftName?: string,
  rightName?: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let safeY = Math.max(y + 10, 120);
  if (safeY + 34 > pageHeight) {
    doc.addPage();
    safeY = 24;
  }
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${kota}, ${formatDateID(getTodayLocalIso())}`, pageWidth - 52, safeY, { align: 'center' });
  doc.text(leftLabel, 48, safeY + 6, { align: 'center' });
  doc.text(rightLabel, pageWidth - 52, safeY + 6, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(`( ${leftName || '...........................................'} )`, 48, safeY + 24, { align: 'center' });
  doc.text(`( ${rightName || '...........................................'} )`, pageWidth - 52, safeY + 24, { align: 'center' });
  doc.setFont('helvetica', 'normal');
}

export function generateOfficialPdf(code: string, payload: Record<string, unknown>, policy: PolicyConfig): void {
  const upper = code.toUpperCase();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const items = (payload.items as Array<Record<string, unknown>>) || [];
  const sig = (payload.signatories as
    | { left_label?: string; left_name?: string; right_label?: string; right_name?: string }
    | undefined) || {};

  if (upper === 'O1') {
    const y = drawKopSurat(
      doc,
      policy,
      'Bukti Pendaftaran & Kartu Keanggotaan Aktif',
      'Kode Dokumen: [O1] (Dokumen Output) | Proses 1: Pendaftaran Anggota Baru (DB Digital / Arsip Cetak: N)'
    );
    if (items.length === 0) {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['No. Anggota', 'NIP', 'Nama Lengkap', 'Departemen', 'Tgl Daftar', 'Status']],
        body: [['-', '-', 'Tidak ada data keanggotaan pada filter ini', '-', '-', '-']],
      });
    } else if (items.length === 1) {
      const m = items[0];
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['Atribut Keanggotaan', 'Data Terdaftar (Basis Data Anggota Digital)']],
        body: [
          ['Nomor Bukti', String(m.no_bukti || `KTA-${m.no_anggota || '-'}`)],
          ['Nomor Anggota', String(m.no_anggota || '-')],
          ['NIP Pegawai', String(m.nip || '-')],
          ['NIK / No. KTP', String(m.nik_ktp || '-')],
          ['Nama Lengkap', String(m.nama || '-')],
          ['Tempat, Tgl Lahir', `${m.tempat_lahir || '-'}, ${formatDateID(String(m.tgl_lahir || ''))}`],
          ['Departemen / Jabatan', `${m.nama_dept || '-'} / ${m.jabatan || '-'}`],
          ['Alamat Lengkap', String(m.alamat || '-')],
          ['No. HP / Email', `${m.no_telp || '-'} / ${m.email || '-'}`],
          ['Tanggal Aktif', formatDateID(String(m.tgl_daftar || ''))],
          ['Status Keanggotaan', `${m.status_anggota || 'Aktif'} (Terverifikasi SI Personalia PT ABC)`],
          [
            'Simpanan Pokok Awal',
            m.simpok_nominal == null
              ? String(m.simpok_status || 'Terdaftar')
              : m.simpok_no_transaksi
              ? `${m.simpok_status || 'Lunas'} - ${formatRp(Number(m.simpok_nominal || policy.simpanan_pokok))} (${m.simpok_cara_bayar || '-'} / ${m.simpok_no_transaksi})`
              : String(m.simpok_status || 'Belum Setor'),
          ],
        ],
      });
    } else {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['No. Anggota', 'NIP', 'Nama Lengkap', 'Departemen', 'Tgl Daftar', 'Status']],
        body: items.map((m) => [
          String(m.no_anggota || '-'),
          String(m.nip || '-'),
          String(m.nama || '-'),
          String(m.nama_dept || '-'),
          formatDateID(String(m.tgl_daftar || '')),
          String(m.status_anggota || '-'),
        ]),
      });
    }
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Penerima (Anggota)',
      sig.right_label || 'Pimpinan Koperasi (Arsip Cetak Kode: N)',
      sig.left_name || String(items[0]?.nama || ''),
      sig.right_name
    );
  } else if (upper === 'O2' || upper === 'O3' || upper === 'O2-O3') {
    const isO2 = upper === 'O2';
    const y = drawKopSurat(
      doc,
      policy,
      isO2 ? 'Bukti Potongan Simpanan Pokok & Simpanan Wajib' : 'Kuitansi & Rekap Transaksi Simpanan',
      `Kode Dokumen: [${upper}] (Dokumen Output) | Proses 2: Simpanan (DB Digital / Arsip Cetak: D)`
    );
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['No. Transaksi', 'Tanggal', 'No. Anggota', 'Nama Anggota', 'Jenis', 'Periode', 'Cara Bayar', 'Nominal (Rp)']],
      body: items.map((r) => [
        String(r.no_transaksi || '-'),
        formatDateID(String(r.tgl_transaksi || '')),
        String(r.no_anggota || '-'),
        String(r.nama_anggota || '-'),
        String(r.nama_jenis || r.kode_jenis || '-'),
        String(r.periode_simpanan || '-'),
        String(r.cara_bayar || '-'),
        formatRp(Number(r.jumlah_setoran || 0)),
      ]),
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    if (items.length === 1) {
      doc.setFontSize(9);
      doc.text(`Terbilang: ${terbilangID(Number(items[0].jumlah_setoran || 0))}`, 14, finalY + 8);
      doc.text(`Total Saldo Simpanan Anggota (SP + SW + SS): ${formatRp(Number(items[0].saldo_simpanan || 0))}`, 14, finalY + 14);
    }
    drawSignatures(
      doc,
      finalY + 12,
      policy.kop_surat.kota,
      sig.left_label || 'Penyetor / Anggota',
      sig.right_label || 'Petugas Koperasi (Arsip Cetak: D)',
      sig.left_name,
      sig.right_name
    );
  } else if (upper === 'O4') {
    let y = drawKopSurat(
      doc,
      policy,
      'Laporan Saldo Anggota & Saldo Koperasi',
      `Kode Dokumen: [O4] | No: ${payload.no_laporan_saldo || '-'} | Tanggal Rekap: ${formatDateID(String(payload.tanggal_rekap || ''))}`
    );
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['No. Anggota', 'Nama Anggota', 'Simp. Pokok', 'Simp. Wajib', 'Simp. Sukarela', 'Total Simpanan', 'Sisa Pinjaman']],
      body: items.map((m) => [
        String(m.no_anggota),
        String(m.nama),
        formatRp(Number(m.simpok || 0)),
        formatRp(Number(m.tot_simwaj || 0)),
        formatRp(Number(m.tot_simsuk || 0)),
        formatRp(Number(m.saldo_simpanan || 0)),
        formatRp(Number(m.sisa_pinjaman || 0)),
      ]),
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    const s = payload.summary as Record<string, unknown> | null;
    if (s) {
      autoTable(doc, {
        startY: finalY + 6,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.2 },
        headStyles: { fillColor: [21, 128, 61] },
        head: [['B. Ringkasan Posisi Saldo Kas Koperasi', 'Nilai (Rp)']],
        body: [
          ['Total Simpanan (SP + SW + SS)', formatRp(Number(s.total_simpanan || 0))],
          ['Total Cicilan Masuk', formatRp(Number(s.total_cicilan_masuk || 0))],
          ['Total Pinjaman Dicairkan', formatRp(Number(s.total_pinjaman_dicairkan || 0))],
          ['Saldo Kas Tersedia (Total Simpanan + Cicilan Masuk - Pinjaman Dicairkan)', formatRp(Number(s.saldo_kas_koperasi || 0))],
        ],
      });
    }
    const lastY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      lastY,
      policy.kop_surat.kota,
      sig.left_label || 'Disusun oleh, Petugas Koperasi',
      sig.right_label || 'Mengetahui, Pimpinan Koperasi',
      sig.left_name,
      sig.right_name
    );
  } else if (upper === 'O5') {
    const y = drawKopSurat(
      doc,
      policy,
      'Surat Persetujuan & Bukti Pencairan Pinjaman',
      'Kode Dokumen: [O5] (Dokumen Output) | Proses 4: Pengelolaan Pinjaman (DB Digital / Arsip Cetak: N)'
    );
    if (items.length === 0) {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['No. SK', 'No. Pinjaman', 'Anggota', 'Diajukan', 'Disetujui', 'Tenor', 'Status']],
        body: [['-', '-', 'Tidak ada data keputusan pinjaman pada filter ini', '-', '-', '-', '-']],
      });
    } else if (items.length === 1) {
      const p = items[0];
      const isRejected = p.status_pinjaman === 'Ditolak';
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['Komponen Keputusan Pinjaman', 'Detail']],
        body: [
          ['No. SK / Pencairan', `SK-${p.no_pinjaman || '-'}`],
          ['No. Permohonan / Pinjaman', String(p.no_pinjaman || '-')],
          ['Nomor Anggota / Nama', `${p.no_anggota || '-'} / ${p.nama_anggota || '-'}`],
          ['Nominal Diajukan', formatRp(Number(p.jumlah_diajukan || 0))],
          ['Keputusan Pimpinan', isRejected ? 'DITOLAK' : 'DISETUJUI'],
          [
            'Evaluasi Kebijakan Koperasi',
            isRejected
              ? `Ditolak: ${String(p.alasan_penolakan || '-')}`
              : `Lolos (<= Plafon ${formatPlafonLabel(policy.plafon_persen)} simpanan & <= ${policy.rasio_gaji_maks_persen}% Gaji Bersih / THP)`,
          ],
          ['Jumlah Disetujui', formatRp(Number(p.jumlah_pinjaman || 0))],
          ['Jangka Waktu / Nilai Cicilan', `${p.jumlah_cicilan_kali || 0} bulan | ${formatRp(Number(p.nilai_cicilan || 0))}/bln`],
          ['Tanggal Pencairan / Jatuh Tempo', `${formatDateID(String(p.tgl_pencairan || ''))} | Tgl ${p.tgl_jatuh_tempo_hari || 25} tiap bulan`],
          ['Metode Pembayaran', 'WAJIB POTONG GAJI LANGSUNG'],
          [
            'Ketentuan Resign / PHK (HRD)',
            'Jika karyawan resign sebelum lunas, sisa pinjaman dipotong dari saldo simpanan + uang pesangon/gaji terakhir melalui HRD.',
          ],
          ['Alasan Penolakan (jika ditolak)', String(p.alasan_penolakan || '-')],
        ],
      });
    } else {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['No. SK', 'No. Pinjaman', 'Anggota', 'Diajukan', 'Disetujui', 'Tenor', 'Status']],
        body: items.map((p) => [
          `SK-${p.no_pinjaman}`,
          String(p.no_pinjaman || '-'),
          `${p.no_anggota} - ${p.nama_anggota}`,
          formatRp(Number(p.jumlah_diajukan || 0)),
          formatRp(Number(p.jumlah_pinjaman || 0)),
          `${p.jumlah_cicilan_kali || 0} bln`,
          String(p.status_pinjaman || '-'),
        ]),
      });
    }
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Penerima Dana (Anggota)',
      sig.right_label || 'Mengesahkan, Pimpinan Koperasi',
      sig.left_name || String(items[0]?.nama_anggota || ''),
      sig.right_name
    );
  } else if (upper === 'O6') {
    const y = drawKopSurat(
      doc,
      policy,
      'Bukti Potongan Gaji / Pemberitahuan Potongan Tertunda',
      'Kode Dokumen: [O6] (Dokumen Output) | Proses 5: Integrasi Sistem Penggajian (DB Digital / Arsip Cetak: D)'
    );
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['No. Pinjaman', 'Anggota', 'Cicil Ke', 'Jatuh Tempo', 'Tagihan (Rp)', 'Terpotong (Rp)', 'Status Realisasi']],
      body: items.map((c) => [
        String(c.no_pinjaman),
        `${c.no_anggota} - ${c.nama_anggota}`,
        String(c.cicilan_ke),
        formatDateID(String(c.tgl_jatuh_tempo || '')),
        formatRp(Number(c.nilai_cicilan || 0)),
        formatRp(Number(c.jumlah_dibayar || 0)),
        String(c.status_potong_gaji),
      ]),
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Penerima (Anggota)',
      sig.right_label || 'Petugas Koperasi (Arsip Cetak: D)',
      sig.left_name,
      sig.right_name
    );
  } else if (upper === 'O7') {
    const y = drawKopSurat(
      doc,
      policy,
      'Kuitansi Pembayaran Cicilan & Informasi Sisa Pinjaman',
      'Kode Dokumen: [O7] (Dokumen Output) | Proses 6: Pembayaran Cicilan & Update Sisa (DB Digital / Arsip: N)'
    );
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['No. Kuitansi', 'No. Pinjaman', 'Anggota', 'Cicil Ke/Tenor', 'Jalur', 'Dibayar (Rp)', 'Sisa Cicilan', 'Sisa Pokok']],
      body: items.map((c) => [
        String(c.no_kuitansi || '-'),
        String(c.no_pinjaman),
        String(c.nama_anggota),
        `${c.cicilan_ke}/${c.jumlah_cicilan_kali}`,
        String(c.cara_bayar || '-'),
        formatRp(Number(c.jumlah_dibayar || 0)),
        `${c.sisa_jumlah_cicilan} kali`,
        formatRp(Number(c.sisa_pokok_pinjaman || 0)),
      ]),
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Pembayar (Anggota)',
      sig.right_label || 'Petugas Koperasi (Arsip Cetak: N)',
      sig.left_name,
      sig.right_name
    );
  } else if (upper === 'O8') {
    const list = items.length > 0 ? items : [{}];
    let lastY = 47;
    list.forEach((l, idx) => {
      if (idx > 0) doc.addPage();
      const schedule = (l.schedule as Array<Record<string, unknown>>) || [];
      const rem = (l.remaining as Record<string, unknown>) || {};
      const y = drawKopSurat(
        doc,
        policy,
        'Laporan Pinjaman & Cicilan Anggota',
        `Kode Dokumen: [O8] (Dokumen Output Individu) | No. Pinjaman: ${l.no_pinjaman || '-'} | Anggota: ${l.nama_anggota || '-'}`
      );
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2 },
        headStyles: { fillColor: [27, 54, 93] },
        head: [['Cicil Ke', 'Jatuh Tempo', 'Tgl Bayar', 'Pokok (Rp)', 'Bunga (Rp)', 'Terbayar (Rp)', 'Status']],
        body: schedule.map((s) => [
          String(s.cicilan_ke),
          formatDateID(String(s.tgl_jatuh_tempo)),
          formatDateID(String(s.tgl_bayar || '')),
          formatRp(Number(s.pokok_dibayar || 0)),
          formatRp(Number(s.jasa_dibayar || 0)),
          formatRp(Number(s.jumlah_dibayar || 0)),
          String(s.status_cicilan),
        ]),
      });
      lastY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      doc.setFontSize(8.5);
      doc.text(
        `Sisa Cicilan: ${rem.sisa_jumlah_cicilan ?? 0} kali | Sisa Pokok Pinjaman: ${formatRp(Number(rem.sisa_pokok_pinjaman ?? 0))}`,
        14,
        lastY + 7
      );
      doc.setFontSize(7.5);
      doc.text(
        'Ketentuan Resign: Jika karyawan resign sebelum lunas, sisa pinjaman dipotong dari saldo simpanan + uang pesangon/gaji terakhir via HRD.',
        14,
        lastY + 12
      );
      drawSignatures(
        doc,
        lastY + 16,
        policy.kop_surat.kota,
        sig.left_label || 'Diterima oleh, Anggota',
        sig.right_label || 'Disusun oleh, Pimpinan Koperasi',
        String(l.nama_anggota || sig.left_name || ''),
        sig.right_name
      );
    });
  } else if (upper === 'O9') {
    const s = (payload.summary as Record<string, unknown>) || {};
    const y = drawKopSurat(
      doc,
      policy,
      'Laporan Operasional & Rekapitulasi Koperasi',
      `Kode Dokumen: [O9] | No: ${payload.no_laporan || '-'} | Periode: ${payload.periode_laporan || '-'} | Status: ${payload.status_pengesahan || '-'}`
    );
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 2.5 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['Bagian', 'Komponen Operasional', 'Nilai / Total', 'Rumus / Sumber Basis Data']],
      body: [
        ['A. Keanggotaan', 'Jumlah Anggota Aktif', `${s.jumlah_anggota_aktif || 0} Anggota`, "Basis Data Anggota (status = 'Aktif')"],
        ['B. Simpanan', 'Total Simp. Pokok (Loop Semua)', formatRp(Number(s.total_simpok || 0)), 'tot_simpok = 0; FOR tiap anggota += simpok'],
        ['B. Simpanan', 'Total Simp. Wajib (Loop)', formatRp(Number(s.total_simwaj || 0)), 'tot_simwaj = 0; FOR tiap transaksi += simwaj'],
        ['B. Simpanan', 'Total Simp. Sukarela (Loop)', formatRp(Number(s.total_simsuk || 0)), 'tot_simsuk = 0; FOR tiap transaksi += simsuk'],
        ['B. Simpanan', 'Total Saldo Simpanan Koperasi', formatRp(Number(s.total_simpanan || 0)), 'tot_simpok + tot_simwaj + tot_simsuk'],
        ['C. Pinjaman', 'Total Pinjaman Dicairkan & Sisa Piutang', `${formatRp(Number(s.total_pinjaman_dicairkan || 0))} (Sisa: ${formatRp(Number(s.total_sisa_piutang || 0))})`, 'Total Dicairkan - Cicilan Pokok Masuk'],
        ['D. Cicilan', 'Total Cicilan Masuk & Sisa Cicilan Aktif', `${formatRp(Number(s.total_cicilan_masuk || 0))} (Sisa: ${s.total_sisa_cicilan_aktif || 0} kali)`, "SUM(sisa_jumlah_cicilan) pinjaman BELUM LUNAS"],
        ...(s.periode_simpanan_masuk !== undefined
          ? [
              ['E. Mutasi Periode', 'Simpanan Masuk Periode Ini', formatRp(Number(s.periode_simpanan_masuk || 0)), 'Mutasi simpanan terverifikasi pada periode filter'],
              ['E. Mutasi Periode', 'Cicilan Masuk Periode Ini', formatRp(Number(s.periode_cicilan_masuk || 0)), 'Pembayaran cicilan lunas pada periode filter'],
              ['E. Mutasi Periode', 'Pinjaman Dicairkan Periode Ini', formatRp(Number(s.periode_pinjaman_dicairkan || 0)), 'Pencairan pinjaman pada periode filter'],
            ]
          : []),
        ['F. Saldo & Audit', 'Saldo Kas & Riwayat Saldo', formatRp(Number(s.saldo_kas_koperasi || 0)), 'Total Simpanan + Cicilan Masuk - Pinjaman Dicairkan'],
      ],
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Disusun oleh, Petugas Koperasi',
      sig.right_label || 'Diperiksa & Disahkan, Pimpinan Koperasi',
      sig.left_name,
      sig.right_name
    );
  } else {
    const y = drawKopSurat(doc, policy, 'Audit Trail & Log Pertukaran Data Antarsistem', 'Kode: AUDIT | Basis Data Terpusat');
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93] },
      head: [['Waktu', 'Kategori', 'User', 'Aktivitas', 'Keterangan']],
      body: items.map((l) => [
        String(l.waktu_aktivitas || ''),
        String(l.kategori || ''),
        String(l.username || ''),
        String(l.aktivitas || ''),
        String(l.keterangan || ''),
      ]),
    });
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    drawSignatures(
      doc,
      finalY,
      policy.kop_surat.kota,
      sig.left_label || 'Dicetak oleh,',
      sig.right_label || 'Mengetahui, Pimpinan Koperasi',
      sig.left_name,
      sig.right_name
    );
  }

  doc.save(`Dokumen_${upper}_Koperasi_PT_ABC.pdf`);
}
