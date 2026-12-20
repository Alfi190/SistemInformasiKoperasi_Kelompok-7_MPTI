import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateID, formatRp, terbilangID, todayLocalIso } from './api';
import type { PolicyConfig } from '../types';

function drawKop(doc: jsPDF, policy: PolicyConfig, title: string, code: string): number {
  const pw = doc.internal.pageSize.getWidth();
  doc.setDrawColor(27, 54, 93);
  doc.rect(14, 12, 18, 14);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('PT ABC', 23, 20, { align: 'center' });
  doc.setFontSize(13);
  doc.text(policy.kop_surat.nama_koperasi, pw / 2 + 6, 16, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(policy.kop_surat.badan_hukum, pw / 2 + 6, 21, { align: 'center' });
  doc.text(`${policy.kop_surat.alamat} | Telp. ${policy.kop_surat.telepon}`, pw / 2 + 6, 25.5, { align: 'center' });
  doc.line(14, 29, pw - 14, 29);
  doc.line(14, 30.2, pw - 14, 30.2);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(title.toUpperCase(), pw / 2, 37, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Kode Dokumen: [${code}]`, pw / 2, 42, { align: 'center' });
  return 47;
}

function drawSig(doc: jsPDF, y: number, kota: string, lLabel: string, rLabel: string, lName?: string, rName?: string) {
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  let safeY = Math.max(y + 14, 120);
  if (safeY + 32 > ph - 12) {
    doc.addPage();
    safeY = 26;
  }
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${kota}, ${formatDateID(todayLocalIso())}`, pw - 52, safeY, { align: 'center' });
  doc.text(lLabel, 48, safeY + 6, { align: 'center' });
  doc.text(rLabel, pw - 52, safeY + 6, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(`( ${lName || '........................'} )`, 48, safeY + 24, { align: 'center' });
  doc.text(`( ${rName || '........................'} )`, pw - 52, safeY + 24, { align: 'center' });
}

export function generateOfficialPdf(code: string, payload: Record<string, unknown>, policy: PolicyConfig): void {
  const upper = code.toUpperCase();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const items = (payload.items as Array<Record<string, unknown>>) || [];
  const sig = (payload.signatories as { left_label?: string; left_name?: string; right_label?: string; right_name?: string }) || {};
  const y = drawKop(doc, policy, String(payload.title || upper), upper);

  if (upper === 'O-1') {
    if (items.length === 1) {
      const m = items[0];
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9 },
        headStyles: { fillColor: [30, 58, 138] },
        head: [['Atribut Keanggotaan', 'Informasi Resmi']],
        body: [
          ['No. Bukti / Tgl Terbit', `${String(m.no_bukti || `KTA-${m.no_anggota}`)} / ${formatDateID(String(m.tgl_terbit || m.tgl_aktif || ''))}`],
          ['No. Anggota', String(m.no_anggota)],
          ['NIP / NIK', `${String(m.nip)} / ${String(m.nik)}`],
          ['Nama Lengkap', String(m.nama_lengkap)],
          ['Tempat, Tgl Lahir', `${String(m.tempat_lahir || '-')}, ${formatDateID(String(m.tgl_lahir || ''))}`],
          ['Jenis Kelamin', m.jenis_kelamin === 'P' ? 'Perempuan (P)' : m.jenis_kelamin === 'L' ? 'Laki-laki (L)' : '-'],
          ['Unit Kerja / Jabatan', `${String(m.unit_kerja || '-')} / ${String(m.jabatan || '-')}`],
          ['Alamat', String(m.alamat || '-')],
          ['No. HP / Email', `${String(m.no_hp || '-')} / ${String(m.email || '-')}`],
          ['Status / Tgl Aktif', `${String(m.status_anggota)} / ${formatDateID(String(m.tgl_aktif || m.tgl_daftar || ''))}`],
        ],
      });
    } else {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [30, 58, 138] },
        head: [['No. Anggota', 'NIP / NIK', 'Nama & TTL', 'Unit / Jabatan', 'Kontak & Alamat', 'Status / Aktif']],
        body: items.map((m) => [
          String(m.no_anggota),
          `${m.nip}\n${m.nik}`,
          `${m.nama_lengkap}\n${m.tempat_lahir || '-'}, ${formatDateID(String(m.tgl_lahir || ''))}`,
          `${m.unit_kerja || '-'}\n${m.jabatan || '-'}`,
          `${m.no_hp || '-'} | ${m.email || '-'}\n${m.alamat || '-'}`,
          `${m.status_anggota}\n${formatDateID(String(m.tgl_aktif || m.tgl_daftar || ''))}`,
        ]),
      });
    }
  } else if (upper === 'O-2') {
    const sumPokok = items.reduce((a, r) => a + Number(r.simpanan_pokok || 0), 0);
    const sumWajib = items.reduce((a, r) => a + Number(r.simpanan_wajib || 0), 0);
    const sumTerima = items.reduce((a, r) => a + Number(r.nilai_diterima || 0), 0);
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [30, 58, 138] },
      head: [['No. Bukti / Daftar', 'Periode / Catat', 'Anggota', 'Pokok (Akum.)', 'Wajib (Akum.)', 'Diterima', 'Saldo Total', 'Status / Kas']],
      body: [
        ...items.map((r) => [
          `${String(r.no_bukti || r.no_daftar)}\n${String(r.no_daftar)}`,
          `${String(r.periode)}\n${formatDateID(String(r.tgl_catat || r.tgl_terbit || ''))}`,
          `${r.no_anggota} - ${r.nama_lengkap}`,
          `${formatRp(Number(r.simpanan_pokok))}\n(${formatRp(Number(r.akum_pokok || 0))})`,
          `${formatRp(Number(r.simpanan_wajib))}\n(${formatRp(Number(r.akum_wajib || 0))})`,
          `${formatRp(Number(r.nilai_diterima))}${Number(r.angsuran_pinjaman || 0) > 0 ? `\n(Ang: ${formatRp(Number(r.angsuran_pinjaman))})` : ''}`,
          formatRp(Number(r.saldo_simpanan || 0)),
          `${String(r.status_verifikasi || r.status_penerimaan)}\n${String(r.no_kas || '-')}`,
        ]),
        ...(items.length > 0
          ? [['TOTAL', '', '', formatRp(sumPokok), formatRp(sumWajib), formatRp(sumTerima), '', '']]
          : []),
      ],
    });
  } else if (upper === 'O-3' || upper === 'O-6') {
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [30, 58, 138] },
      head: [
        upper === 'O-6'
          ? ['No. Bukti', 'Tanggal', 'Anggota', 'Jenis / Keperluan', 'Terima / Bank / Rek.', 'Nominal', 'Saldo Jenis / Total', 'Status / Kas']
          : ['No. Kuitansi', 'Tanggal', 'Anggota', 'Jenis', 'Cara / Bank / Ref. / Tgl Trf', 'Nominal', 'Akum. SS / Total', 'Status / Kas'],
      ],
      body: items.map((r) => [
        `${String(upper === 'O-6' ? (r.no_bukti || r.no_transaksi) : (r.no_kuitansi || r.no_transaksi))}\n${String(r.no_transaksi)}`,
        formatDateID(String(r.tgl_transaksi)),
        `${r.no_anggota} - ${r.nama_lengkap}`,
        `${String(r.jenis_simpanan)}${r.keperluan ? `\n${String(r.keperluan)}` : ''}`,
        `${String(upper === 'O-6' ? (r.cara_terima || r.cara_bayar) : r.cara_bayar)}${(r.bank_tujuan || r.bank_asal || r.no_referensi) ? `\n${String(r.bank_tujuan || r.bank_asal || '-')} / ${String(r.no_rekening_tujuan || r.no_referensi || '-')}` : ''}${upper === 'O-3' && r.tgl_transfer ? `\nTrf: ${formatDateID(String(r.tgl_transfer))}` : ''}`,
        formatRp(Number(r.nominal)),
        `${formatRp(Number(upper === 'O-6' ? (r.saldo_simpanan || 0) : (r.akum_sukarela || 0)))}\nTotal: ${formatRp(Number(r.saldo_total || 0))}`,
        `${String(r.status_verifikasi || 'Terverifikasi')}\n${String(r.no_kas || '-')}`,
      ]),
    });
  } else if (upper === 'O-4') {
    if (items.length === 1) {
      const p = items[0];
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5 },
        headStyles: { fillColor: [30, 58, 138] },
        head: [['Komponen Surat Keputusan [O-4]', 'Detail']],
        body: [
          ['No. SK / No. Pinjaman', `${String(p.no_sk || '-')} / ${String(p.no_pinjaman)}`],
          ['No. Pengajuan / Tgl Keputusan', `${String(p.no_pengajuan || '-')} / ${formatDateID(String(p.tgl_keputusan || ''))}`],
          ['Anggota', `${String(p.no_anggota)} - ${String(p.nama_lengkap)}`],
          ['Keputusan', String(p.keputusan)],
          ['Nominal Diajukan / Disetujui', `${formatRp(Number(p.nominal_diajukan || 0))} / ${formatRp(Number(p.jumlah_disetujui))}`],
          ['Tenor / Angsuran Bulanan', `${String(p.tenor_bulan)} bulan / ${formatRp(Number(p.angsuran_bulanan))}`],
          ['Metode / Total Jasa', `${String(p.metode_perhitungan || '-')} / ${formatRp(Number(p.total_jasa_disetujui))}`],
          ['Pemeriksa / Tgl Pemeriksaan', `${String(p.petugas_pemeriksa || '-')} / ${formatDateID(String(p.tgl_pemeriksaan || ''))}`],
          ['Status / Tgl Pencairan', `${String(p.status_pencairan)} / ${formatDateID(String(p.tgl_pencairan || ''))}`],
          ['Jatuh Tempo Pertama / ID Jadwal', `${formatDateID(String(p.tgl_jatuh_tempo_pertama || ''))} / ${String(p.id_jadwal_pinjaman || '-')}`],
          ['Bukti Pencairan / No. Kas', `${String(p.bukti_pencairan || '-')} / ${String(p.no_kas || '-')}`],
          ['Alasan Penolakan', String(p.alasan_penolakan || '-')],
        ],
      });
    } else {
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [30, 58, 138] },
        head: [['No. SK / Pinjaman', 'Pengajuan / Tgl', 'Anggota', 'Keputusan', 'Disetujui / Tenor / Angs.', 'Jasa', 'Pencairan / Kas']],
        body: items.map((p) => [
          `${String(p.no_sk || '-')}\n${String(p.no_pinjaman)}`,
          `${String(p.no_pengajuan || '-')}\n${formatDateID(String(p.tgl_keputusan || ''))}`,
          `${p.no_anggota} - ${p.nama_lengkap}`,
          String(p.keputusan),
          `${formatRp(Number(p.jumlah_disetujui))}\n${p.tenor_bulan} bln | ${formatRp(Number(p.angsuran_bulanan))}`,
          `${String(p.metode_perhitungan || '-')}\n${formatRp(Number(p.total_jasa_disetujui))}`,
          `${String(p.status_pencairan)}\n${formatDateID(String(p.tgl_pencairan || ''))} | ${String(p.no_kas || '-')}`,
        ]),
      });
    }
  } else if (upper === 'O-5') {
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [30, 58, 138] },
      head: [['No. Kuitansi / Tgl', 'Pinjaman / Anggota', 'Jenis, Cara & Alokasi', 'Dibayar', 'Sisa Pokok / Jasa', 'Sisa / JT', 'Status / Kas']],
      body: items.map((p) => {
        const alokasi = (p.alokasi as Array<Record<string, unknown>>) || [];
        const allocText = alokasi
          .map((al) => `Ke-${al.angsuran_ke}: P ${formatRp(Number(al.pokok_dibayar))} + J ${formatRp(Number(al.jasa_dibayar))} (${al.status_realisasi || '-'})`)
          .join('\n');
        return [
          `${String(p.no_kuitansi || p.no_bukti)}\n${formatDateID(String(p.tgl_bayar || ''))}`,
          `${String(p.no_pinjaman)}\n${String(p.no_anggota)} - ${String(p.nama_lengkap)}`,
          `${String(p.jenis_pembayaran)} (${String(p.cara_bayar)})${allocText ? `\n${allocText}` : ''}`,
          formatRp(Number(p.total_dibayar)),
          `${formatRp(Number(p.sisa_pokok))}\nJasa: ${formatRp(Number(p.sisa_jasa || 0))}`,
          `${p.sisa_angsuran}x\n${p.jatuh_tempo_berikutnya ? formatDateID(String(p.jatuh_tempo_berikutnya)) : '-'}`,
          `${String(p.status_pinjaman)}\n${String(p.no_kas || '-')}`,
        ];
      }),
    });
  } else if (upper === 'O-7') {
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 58, 138] },
      head: [['No. Konfirmasi / Tgl', 'Anggota', 'Data Diubah', 'Data Lama', 'Data Baru', 'Status & Verifikator']],
      body: items.map((u) => [
        `${String(u.no_konfirmasi || u.no_perubahan)}\n${formatDateID(String(u.tgl_konfirmasi || u.tgl_verifikasi || ''))}`,
        `${u.no_anggota} - ${u.nama_lengkap}`,
        String(u.data_diubah),
        String(u.data_lama || '-'),
        String(u.data_baru),
        `${String(u.status_verifikasi)}\n${String(u.petugas_verifikasi || '-')} (${formatDateID(String(u.tgl_verifikasi || ''))})`,
      ]),
    });
  } else {
    const s = (payload.summary as Record<string, unknown>) || {};
    const noLap = String(s.no_laporan || payload.no_laporan || '-');
    const labelPer = String(s.label_periode || payload.label_periode || `${formatDateID(String(s.periode_awal || ''))} s.d. ${formatDateID(String(s.periode_akhir || ''))}`);
    doc.setFontSize(8.5);
    doc.text(`No. Laporan: ${noLap} | Periode: ${labelPer} | Tgl Cetak: ${formatDateID(String(s.tgl_cetak || payload.tanggal_cetak || todayLocalIso()))}`, doc.internal.pageSize.getWidth() / 2, y - 1, { align: 'center' });
    autoTable(doc, {
      startY: y + 4,
      theme: 'grid',
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [30, 58, 138] },
      head: [['Bagian', 'Komponen Operasional', 'Nilai / Total']],
      body: [
        ['A', 'Anggota Aktif', `${s.jml_anggota_aktif || 0} Orang`],
        ['B', 'Total Simpanan Pokok', formatRp(Number(s.total_simpanan_pokok || 0))],
        ['B', 'Total Simpanan Wajib', formatRp(Number(s.total_simpanan_wajib || 0))],
        ['B', 'Total Simpanan Sukarela', formatRp(Number(s.total_simpanan_sukarela || 0))],
        ['B', 'Total Simpanan Anggota (Kewajiban)', formatRp(Number(s.total_simpanan || 0))],
        ['C', 'Pinjaman Dicairkan Periode Ini', formatRp(Number(s.pinjaman_dicairkan_periode || 0))],
        ['C', 'Piutang Pokok Akhir', formatRp(Number(s.piutang_akhir || 0))],
        ['D', 'Angsuran Masuk Periode Ini', formatRp(Number(s.total_angsuran_masuk || 0))],
        ['D', 'Angsuran Belum Terlaksana / Parsial', `${s.angsuran_tertunda || 0} / ${s.angsuran_parsial || 0} (Sisa: ${formatRp(Number(s.nilai_sisa_tagihan || 0))})`],
        ['E', 'Total Penarikan Simpanan', formatRp(Number(s.total_penarikan || 0))],
        ['F', 'Saldo Kas Awal', formatRp(Number(s.saldo_kas_awal || 0))],
        ['F', 'Total Penerimaan Kas', formatRp(Number(s.total_penerimaan || 0))],
        ['F', 'Total Pengeluaran Kas', formatRp(Number(s.total_pengeluaran || 0))],
        ['F', 'Saldo Kas Akhir', formatRp(Number(s.saldo_kas || 0))],
        ['Audit', 'Status Rekonsiliasi', String(s.status_rekonsiliasi || '-')],
        ...(s.status_pengesahan
          ? [['Audit', 'Status Pengesahan', `${String(s.status_pengesahan)}${s.disahkan_oleh ? ` oleh ${String(s.disahkan_oleh)} (${formatDateID(String(s.tgl_pengesahan || ''))})` : ''}`]]
          : []),
      ],
    });
  }

  let finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 20;
  if (items.length === 1 && (upper === 'O-3' || upper === 'O-5' || upper === 'O-6')) {
    doc.setFontSize(8.5);
    const wrapped = doc.splitTextToSize(`Terbilang: ${terbilangID(Number(items[0].nominal ?? items[0].total_dibayar ?? 0))}`, doc.internal.pageSize.getWidth() - 28);
    doc.text(wrapped, 14, finalY + 7);
    finalY += wrapped.length * 4.5 + 4;
  }
  drawSig(doc, finalY, policy.kop_surat.kota, sig.left_label || 'Anggota', sig.right_label || 'Pengurus Koperasi', sig.left_name, sig.right_name);
  doc.save(`Dokumen_${upper}_Koperasi_PT_ABC.pdf`);
}
