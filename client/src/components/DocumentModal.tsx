import React, { useEffect } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { formatDateID, formatPlafonLabel, formatRp, terbilangID } from '../lib/api';
import type { PolicyConfig } from '../types';

interface DocumentModalProps {
  open: boolean;
  code: string;
  payload: Record<string, unknown> | null;
  policy: PolicyConfig;
  onClose: () => void;
}

export const DocumentModal: React.FC<DocumentModalProps> = ({ open, code, payload, policy, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !payload) return null;

  const upper = code.toUpperCase();
  const items = (payload.items as Array<Record<string, unknown>>) || [];
  const sig = (payload.signatories as
    | { left_label?: string; left_name?: string; right_label?: string; right_name?: string }
    | undefined) || {
    left_label: 'Diterima / Disusun oleh,',
    left_name: '',
    right_label: 'Mengetahui / Mengesahkan,',
    right_name: '',
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    const { generateOfficialPdf } = await import('../lib/pdfGenerator');
    generateOfficialPdf(upper, payload, policy);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-4xl rounded-lg bg-white shadow-xl border border-[#CBD5E1] max-h-[92vh] flex flex-col">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#60A5FA] bg-[#1E3A8A] px-6 py-3.5 text-white rounded-t-lg">
          <div>
            <span className="font-ledger text-xs font-semibold uppercase tracking-wider text-[#DBEAFE]">
              Pratinjau Dokumen Resmi ASI
            </span>
            <h3 id="doc-modal-title" className="text-base font-bold">
              [{upper}] {String(payload.title || 'Dokumen Koperasi')}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] border border-white/25 px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors duration-150"
            >
              <Printer className="h-4 w-4" />
              Cetak
            </button>
            <button
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0369A1] px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#075985] transition-colors duration-150"
            >
              <Download className="h-4 w-4" />
              Unduh PDF
            </button>
            <button
              onClick={onClose}
              className="rounded-md p-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#DBEAFE] hover:bg-white/15 hover:text-white transition-colors duration-150"
              aria-label="Tutup pratinjau dokumen"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div id="printable-document" className="overflow-y-auto p-8 bg-white text-slate-900 text-sm">
          {/* Kop Surat */}
          <div className="flex items-center gap-4 border-b-4 border-double border-slate-900 pb-3 mb-4">
            <div className="flex h-14 w-16 shrink-0 items-center justify-center border-2 border-[#1B365D] text-xs font-bold text-[#1B365D]">
              PT ABC
            </div>
            <div className="flex-1 text-center">
              <div className="text-lg font-extrabold tracking-wide text-slate-900">{policy.kop_surat.nama_koperasi}</div>
              <div className="text-xs text-slate-700">{policy.kop_surat.badan_hukum}</div>
              <div className="text-xs text-slate-600">
                {policy.kop_surat.alamat} | Telp. {policy.kop_surat.telepon} | Email: {policy.kop_surat.email}
              </div>
            </div>
          </div>

          <div className="text-center mb-5">
            <h2 className="text-base font-bold uppercase underline underline-offset-4">
              {String(payload.title || '')}
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Kode Dokumen: <strong>[{upper}]</strong> (Dokumen Output Digital) |{' '}
              {upper === 'O1' || upper === 'O5' || upper === 'O7'
                ? 'Basis Data Digital / Arsip Cetak: Kode N (Numerik)'
                : 'Basis Data Digital / Arsip Cetak: Kode D (Kronologis/Tanggal)'}
            </p>
          </div>

          {/* Content by Code */}
          {upper === 'O1' && (
            <div className="space-y-4">
              {items.length === 0 ? (
                <p className="text-center text-slate-500 py-6">Tidak ada data anggota.</p>
              ) : items.length === 1 ? (
                items.map((m) => (
                  <div key={String(m.no_anggota)} className="border border-slate-300 rounded-md p-4">
                    <div className="bg-slate-100 px-3 py-1.5 font-bold text-xs uppercase border-b border-slate-300 -mx-4 -mt-4 mb-3">
                      A. Informasi Keanggotaan Terdaftar
                    </div>
                    <div className="grid grid-cols-2 gap-y-2 gap-x-6 text-xs">
                      <div><span className="text-slate-500">Nomor Bukti:</span> <strong>{String(m.no_bukti || `KTA-${m.no_anggota}`)}</strong></div>
                      <div><span className="text-slate-500">Tanggal Terbit:</span> <strong>{formatDateID(String(m.tanggal_terbit || m.tgl_daftar))}</strong></div>
                      <div><span className="text-slate-500">Nomor Anggota:</span> <strong>{String(m.no_anggota)}</strong></div>
                      <div><span className="text-slate-500">Tanggal Aktif:</span> <strong>{formatDateID(String(m.tgl_daftar))}</strong></div>
                      <div><span className="text-slate-500">NIP Pegawai:</span> <strong>{String(m.nip)}</strong></div>
                      <div><span className="text-slate-500">NIK / No. KTP:</span> <strong>{String(m.nik_ktp)}</strong></div>
                      <div className="col-span-2"><span className="text-slate-500">Nama Lengkap:</span> <strong>{String(m.nama)}</strong></div>
                      <div className="col-span-2"><span className="text-slate-500">Tempat, Tgl Lahir:</span> {String(m.tempat_lahir)}, {formatDateID(String(m.tgl_lahir))}</div>
                      <div className="col-span-2"><span className="text-slate-500">Departemen / Jabatan:</span> {String(m.nama_dept)} / {String(m.jabatan)}</div>
                      <div className="col-span-2"><span className="text-slate-500">Alamat Lengkap:</span> {String(m.alamat)}</div>
                      <div className="col-span-2"><span className="text-slate-500">No. HP / Email:</span> {String(m.no_telp)} / {String(m.email || '-')}</div>
                      <div className="col-span-2 pt-1">
                        <span className="text-slate-500">Status Keanggotaan:</span>{' '}
                        <span className="inline-block rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                          [v] {String(m.status_anggota || 'Aktif')} (Terverifikasi SI Personalia PT ABC)
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-500">Simpanan Pokok Awal:</span>{' '}
                        {m.simpok_nominal == null ? (
                          <span className="font-semibold text-slate-700">{String(m.simpok_status || 'Terdaftar')}</span>
                        ) : m.simpok_no_transaksi ? (
                          <strong className="text-emerald-700">
                            {String(m.simpok_status || 'Lunas')} - {formatRp(Number(m.simpok_nominal || policy.simpanan_pokok))} (
                            {String(m.simpok_cara_bayar || '-')} / {String(m.simpok_no_transaksi)})
                          </strong>
                        ) : (
                          <span className="text-slate-600">{String(m.simpok_status || 'Belum Setor')}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div>
                  <h4 className="text-xs font-bold uppercase mb-2">Daftar Seluruh Anggota Koperasi ({items.length} Orang)</h4>
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 px-2 py-1.5 text-left">No. Anggota</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left">NIP</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left">Nama Lengkap</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left">Departemen</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left">Tgl Daftar</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((m) => (
                        <tr key={String(m.no_anggota)}>
                          <td className="border border-slate-300 px-2 py-1">{String(m.no_anggota)}</td>
                          <td className="border border-slate-300 px-2 py-1">{String(m.nip)}</td>
                          <td className="border border-slate-300 px-2 py-1 font-medium">{String(m.nama)}</td>
                          <td className="border border-slate-300 px-2 py-1">{String(m.nama_dept)}</td>
                          <td className="border border-slate-300 px-2 py-1">{formatDateID(String(m.tgl_daftar || ''))}</td>
                          <td className="border border-slate-300 px-2 py-1">{String(m.status_anggota)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(upper === 'O2' || upper === 'O3' || upper === 'O2-O3') && (
            <div className="space-y-4">
              {items.length === 1 && (items[0].kode_jenis === 'SP' || items[0].kode_jenis === 'SW') ? (
                <div className="border border-slate-300 rounded-md p-4 text-xs space-y-2">
                  <div className="bg-slate-100 px-3 py-1.5 font-bold uppercase border-b border-slate-300 -mx-4 -mt-4 mb-3">
                    A. Rincian Potongan Gaji Simpanan Periode Berjalan [O2]
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>Nomor Bukti Potong: <strong>BPG-{String(items[0].no_transaksi)}</strong></div>
                    <div>Tanggal Pencatatan: <strong>{formatDateID(String(items[0].tgl_transaksi))}</strong></div>
                    <div>Nomor Anggota: <strong>{String(items[0].no_anggota)}</strong></div>
                    <div>NIP Pegawai: <strong>{String(items[0].nip || '-')}</strong></div>
                    <div className="col-span-2">Nama Anggota: <strong>{String(items[0].nama_anggota)}</strong></div>
                    <div>Periode (Bulan / Tahun): <strong>{String(items[0].periode_simpanan || '-')}</strong></div>
                    <div>No. Referensi [I2]: <strong>{String(items[0].no_referensi || items[0].no_transaksi)}</strong></div>
                    <div>Jenis Simpanan: <strong>{String(items[0].nama_jenis)}</strong></div>
                    <div>Nominal Terpotong: <strong className="text-sm">{formatRp(Number(items[0].jumlah_setoran))}</strong></div>
                    <div className="col-span-2 bg-blue-50 border border-blue-200 p-2 rounded">
                      Saldo Simp. Pokok: <strong>{formatRp(Number(items[0].simpok || 0))}</strong> | Akumulasi Simp. Wajib (Loop): <strong>{formatRp(Number(items[0].tot_simwaj || 0))}</strong> | Total Saldo Simpanan: <strong>{formatRp(Number(items[0].saldo_simpanan || 0))}</strong>
                    </div>
                  </div>
                </div>
              ) : items.length === 1 && items[0].kode_jenis === 'SS' ? (
                <div className="border border-slate-300 rounded-md p-4 text-xs space-y-2">
                  <div className="bg-slate-100 px-3 py-1.5 font-bold uppercase border-b border-slate-300 -mx-4 -mt-4 mb-3">
                    A. Bukti Penerimaan & Pembaruan Saldo Simpanan Sukarela [O3]
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>Nomor Kuitansi: <strong>KWT-{String(items[0].no_transaksi)}</strong></div>
                    <div>Tanggal: <strong>{formatDateID(String(items[0].tgl_transaksi))}</strong></div>
                    <div>Nomor Anggota: <strong>{String(items[0].no_anggota)}</strong></div>
                    <div>No. Referensi [I3]: <strong>{String(items[0].no_referensi || items[0].no_transaksi)}</strong></div>
                    <div className="col-span-2">Telah Terima Dari: <strong>{String(items[0].nama_anggota)}</strong></div>
                    <div>Uang Sejumlah: <strong className="text-sm">{formatRp(Number(items[0].jumlah_setoran))}</strong></div>
                    <div>Cara Pembayaran: <strong>{String(items[0].cara_bayar)}</strong></div>
                    <div className="col-span-2 italic">Terbilang: {terbilangID(Number(items[0].jumlah_setoran))}</div>
                    <div className="col-span-2 bg-blue-50 border border-blue-200 p-2 rounded">
                      Saldo Sukarela Terbaru (Loop): <strong>{formatRp(Number(items[0].tot_simsuk || items[0].jumlah_setoran))}</strong> | Total Seluruh Saldo (SP+SW+SS): <strong>{formatRp(Number(items[0].saldo_simpanan || items[0].jumlah_setoran))}</strong>
                    </div>
                  </div>
                </div>
              ) : (
                <table className="w-full border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1.5 text-left">No. Transaksi</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Tanggal</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Jenis</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Periode</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Cara Bayar</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">Nominal (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr key={String(s.no_transaksi)}>
                        <td className="border border-slate-300 px-2 py-1">{String(s.no_transaksi)}</td>
                        <td className="border border-slate-300 px-2 py-1">{formatDateID(String(s.tgl_transaksi))}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(s.no_anggota)} - {String(s.nama_anggota)}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(s.nama_jenis)}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(s.periode_simpanan || '-')}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(s.cara_bayar)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-medium">{formatRp(Number(s.jumlah_setoran))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {upper === 'O4' && (
            <div className="space-y-4 text-xs">
              <div className="flex justify-between">
                <span>No. Laporan Saldo: <strong>{String(payload.no_laporan_saldo || '-')}</strong></span>
                <span>Tanggal Rekap: <strong>{formatDateID(String(payload.tanggal_rekap || ''))}</strong></span>
              </div>
              <div className="font-bold uppercase bg-slate-100 px-2 py-1 border border-slate-300">
                A. Posisi Saldo Simpanan & Sisa Pinjaman Anggota (Dipisahkan)
              </div>
              <table className="w-full border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-300 px-2 py-1 text-left">No. Anggota</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Nama Anggota</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Simp. Pokok</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Simp. Wajib</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Simp. Sukarela</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Total Simpanan</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Sisa Pinjaman</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((m) => (
                    <tr key={String(m.no_anggota)}>
                      <td className="border border-slate-300 px-2 py-1">{String(m.no_anggota)}</td>
                      <td className="border border-slate-300 px-2 py-1">{String(m.nama)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(m.simpok))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(m.tot_simwaj))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(m.tot_simsuk))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-semibold">{formatRp(Number(m.saldo_simpanan))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right text-orange-700">{formatRp(Number(m.sisa_pinjaman))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Boolean(payload.summary) && (() => {
                const s = payload.summary as Record<string, unknown>;
                return (
                  <div className="border border-slate-300 p-3 rounded">
                    <div className="font-bold uppercase mb-2">B. Ringkasan Posisi Saldo Kas Koperasi (Terpisah dari Saldo Simpanan & Sisa Pinjaman)</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>Total Simpanan (SP+SW+SS): <strong>{formatRp(Number(s.total_simpanan))}</strong></div>
                      <div>Total Cicilan Masuk: <strong>{formatRp(Number(s.total_cicilan_masuk))}</strong></div>
                      <div>Total Pinjaman Dicairkan: <strong>{formatRp(Number(s.total_pinjaman_dicairkan))}</strong></div>
                      <div className="text-emerald-800">Saldo Kas Tersedia: <strong>{formatRp(Number(s.saldo_kas_koperasi))}</strong></div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {upper === 'O5' && (
            <div className="space-y-3 text-xs">
              {items.length === 0 ? (
                <p className="text-center text-slate-500 py-6">Belum ada SK persetujuan/penolakan pinjaman.</p>
              ) : (
                items.map((p) => {
                  const isRejected = p.status_pinjaman === 'Ditolak';
                  return (
                    <div key={String(p.no_pinjaman)} className="border border-slate-300 rounded p-4 space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>No. SK / Pencairan: <strong>SK-{String(p.no_pinjaman)}</strong></div>
                        <div>No. Permohonan [I4]: <strong>{String(p.no_pinjaman)}</strong></div>
                        <div>Nomor Anggota: <strong>{String(p.no_anggota)}</strong></div>
                        <div>Nama Anggota: <strong>{String(p.nama_anggota)}</strong></div>
                        <div>Nominal Diajukan: <strong>{formatRp(Number(p.jumlah_diajukan))}</strong></div>
                        <div>Status Keputusan: <strong className={isRejected ? 'text-red-700' : 'text-emerald-700'}>{isRejected ? 'DITOLAK' : 'DISETUJUI'}</strong></div>
                      </div>
                      <div className="border-t border-dashed border-slate-300 pt-2">
                        <div className="font-bold mb-1">A. Hasil Evaluasi Sistem &amp; Kelayakan Kebijakan Koperasi</div>
                        {isRejected ? (
                          <div className="text-red-700">
                            [x] Permohonan ditolak oleh Pimpinan / Pengurus Koperasi. Alasan: <strong>{String(p.alasan_penolakan || '-')}</strong>
                          </div>
                        ) : (
                          <>
                            <div>Cek Saldo Kas &amp; Plafon: [v] Lolos (&le; Saldo Kas Koperasi &amp; &le; Plafon {formatPlafonLabel(policy.plafon_persen)} total simpanan)</div>
                            <div>Verifikasi Slip Gaji: [v] Terverifikasi SI Penggajian (Potong Gaji Otomatis, Angsuran &le; {policy.rasio_gaji_maks_persen}% Gaji Bersih / THP)</div>
                          </>
                        )}
                      </div>
                      <div className="border-t border-dashed border-slate-300 pt-2 grid grid-cols-2 gap-2">
                        <div>Jumlah Disetujui: <strong>{formatRp(Number(p.jumlah_pinjaman))}</strong></div>
                        <div>Jangka Waktu: <strong>{String(p.jumlah_cicilan_kali)} Bulan</strong></div>
                        <div>Nilai Cicilan / Bulan: <strong>{formatRp(Number(p.nilai_cicilan))}</strong></div>
                        <div>Metode Pembayaran: <strong>WAJIB POTONG GAJI LANGSUNG</strong></div>
                        <div>Tanggal Pencairan: <strong>{formatDateID(String(p.tgl_pencairan || ''))}</strong></div>
                        <div>Alasan Penolakan: <strong>{String(p.alasan_penolakan || '-')}</strong></div>
                      </div>
                      {!isRejected && (
                        <div className="border-t border-dashed border-slate-300 pt-2 text-[11px] text-slate-700">
                          <strong>Ketentuan Penyelesaian Resign / Berhenti Kerja:</strong> Apabila anggota mengundurkan diri (resign) atau berhenti bekerja sebelum pinjaman lunas, sisa kewajiban pinjaman dipotong langsung dari saldo simpanan anggota dan apabila masih terdapat kekurangan akan dipotong dari uang pesangon/gaji terakhir melalui HRD PT ABC.
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {upper === 'O6' && (
            <div className="space-y-3 text-xs">
              <table className="w-full border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 px-2 py-1.5 text-left">No. Pinjaman</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-center">Cicil Ke</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Jatuh Tempo</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Tagihan (Rp)</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Terpotong (Rp)</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Status Realisasi</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={`${c.no_pinjaman}-${c.cicilan_ke}`}>
                      <td className="border border-slate-300 px-2 py-1">{String(c.no_pinjaman)}</td>
                      <td className="border border-slate-300 px-2 py-1">{String(c.no_anggota)} - {String(c.nama_anggota)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-center">{String(c.cicilan_ke)}</td>
                      <td className="border border-slate-300 px-2 py-1">{formatDateID(String(c.tgl_jatuh_tempo))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(c.nilai_cicilan))}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(c.jumlah_dibayar))}</td>
                      <td className="border border-slate-300 px-2 py-1 font-semibold">{String(c.status_potong_gaji)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
                <strong>Keterangan Tindak Lanjut:</strong> Apabila status <strong>BELUM TERLAKSANA</strong> (gaji tidak mencukupi), anggota dimohon segera menyelesaikan cicilan periode berjalan melalui jalur <strong>Pembayaran Cicilan Manual [I6]</strong>.
              </div>
            </div>
          )}

          {upper === 'O7' && (
            <div className="space-y-3 text-xs">
              {items.length === 1 ? (
                <div className="border border-slate-300 rounded-md p-4 space-y-2">
                  <div className="bg-slate-100 px-3 py-1.5 font-bold uppercase border-b border-slate-300 -mx-4 -mt-4 mb-3">
                    Kuitansi Pembayaran Cicilan &amp; Pembaruan Sisa Pinjaman [O7]
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>Nomor Kuitansi: <strong>{String(items[0].no_kuitansi || '-')}</strong></div>
                    <div>Tanggal Bayar: <strong>{formatDateID(String(items[0].tgl_bayar || ''))}</strong></div>
                    <div>Nomor Anggota: <strong>{String(items[0].no_anggota)}</strong></div>
                    <div>Nama Anggota: <strong>{String(items[0].nama_anggota)}</strong></div>
                    <div>Nomor Pinjaman: <strong>{String(items[0].no_pinjaman)}</strong></div>
                    <div>Plafon Pinjaman: <strong>{formatRp(Number(items[0].jumlah_pinjaman))}</strong></div>
                    <div>Angsuran Ke- / Tenor: <strong>{String(items[0].cicilan_ke)} / {String(items[0].jumlah_cicilan_kali)} bulan</strong></div>
                    <div>Jalur Pembayaran: <strong>{String(items[0].cara_bayar || '-')}</strong></div>
                    <div className="col-span-2">Uang Sejumlah: <strong className="text-sm">{formatRp(Number(items[0].jumlah_dibayar))}</strong> <span className="italic">({String(items[0].terbilang || '')})</span></div>
                  </div>
                  <div className="mt-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 grid grid-cols-3 gap-2">
                    <div>Sisa Cicilan: <strong>{String(items[0].sisa_jumlah_cicilan)} kali</strong></div>
                    <div>Sisa Pokok: <strong>{formatRp(Number(items[0].sisa_pokok_pinjaman))}</strong></div>
                    <div>
                      Status:{' '}
                      <strong>
                        {items[0].status_pinjaman === 'Lunas' ||
                        (Number(items[0].sisa_jumlah_cicilan) === 0 && Number(items[0].sisa_pokok_pinjaman) <= 0)
                          ? 'LUNAS'
                          : 'BELUM LUNAS'}
                      </strong>
                    </div>
                  </div>
                </div>
              ) : (
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1.5 text-left">No. Kuitansi</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">No. Pinjaman</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-center">Cicil Ke</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Jalur</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">Dibayar (Rp)</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-center">Sisa Cicilan</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">Sisa Pokok</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((c) => (
                      <tr key={`${c.no_pinjaman}-${c.cicilan_ke}`}>
                        <td className="border border-slate-300 px-2 py-1">{String(c.no_kuitansi || '-')}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(c.no_pinjaman)}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(c.nama_anggota)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-center">{String(c.cicilan_ke)} / {String(c.jumlah_cicilan_kali)}</td>
                        <td className="border border-slate-300 px-2 py-1">{String(c.cara_bayar)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-semibold">{formatRp(Number(c.jumlah_dibayar))}</td>
                        <td className="border border-slate-300 px-2 py-1 text-center">{String(c.sisa_jumlah_cicilan)} kali</td>
                        <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(c.sisa_pokok_pinjaman))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {upper === 'O8' && (
            <div className="space-y-4 text-xs">
              {items.map((l) => {
                const schedule = (l.schedule as Array<Record<string, unknown>>) || [];
                const rem = (l.remaining as Record<string, unknown>) || {};
                return (
                  <div key={String(l.no_pinjaman)} className="border border-slate-300 rounded p-3 space-y-2">
                    <div className="flex justify-between font-semibold">
                      <span>No. Pinjaman: {String(l.no_pinjaman)} ({String(l.nama_anggota)})</span>
                      <span>Total / Tenor: {formatRp(Number(l.jumlah_pinjaman))} / {String(l.jumlah_cicilan_kali)} bln</span>
                    </div>
                    <table className="w-full border-collapse border border-slate-300">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-slate-300 px-2 py-1">Cicil Ke</th>
                          <th className="border border-slate-300 px-2 py-1">Jatuh Tempo</th>
                          <th className="border border-slate-300 px-2 py-1">Tgl Bayar</th>
                          <th className="border border-slate-300 px-2 py-1 text-right">Pokok</th>
                          <th className="border border-slate-300 px-2 py-1 text-right">Bunga</th>
                          <th className="border border-slate-300 px-2 py-1 text-right">Terbayar</th>
                          <th className="border border-slate-300 px-2 py-1">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {schedule.map((s) => (
                          <tr key={String(s.cicilan_ke)}>
                            <td className="border border-slate-300 px-2 py-1 text-center">{String(s.cicilan_ke)}</td>
                            <td className="border border-slate-300 px-2 py-1">{formatDateID(String(s.tgl_jatuh_tempo))}</td>
                            <td className="border border-slate-300 px-2 py-1">{formatDateID(String(s.tgl_bayar || ''))}</td>
                            <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.pokok_dibayar))}</td>
                            <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.jasa_dibayar))}</td>
                            <td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.jumlah_dibayar))}</td>
                            <td className="border border-slate-300 px-2 py-1">{String(s.status_cicilan)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="flex justify-between font-semibold text-slate-700 pt-1">
                      <span>Sisa Cicilan: {String(rem.sisa_jumlah_cicilan ?? 0)} kali</span>
                      <span>Sisa Pokok Pinjaman: {formatRp(Number(rem.sisa_pokok_pinjaman ?? 0))}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 border-t border-dashed border-slate-300 pt-1.5">
                      Catatan Kopkar: Angsuran dilakukan via potong gaji otomatis (maks. {policy.rasio_gaji_maks_persen}% gaji bersih). Jika karyawan resign sebelum lunas, sisa pinjaman dipotong dari saldo simpanan + uang pesangon/gaji terakhir melalui HRD.
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {upper === 'O9' && (() => {
            const s = (payload.summary as Record<string, unknown>) || {};
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>No. Laporan: <strong>{String(payload.no_laporan || '-')}</strong></div>
                  <div>Tanggal Cetak: <strong>{formatDateID(String(payload.tanggal_cetak || ''))}</strong></div>
                  <div>Periode Laporan: <strong>{String(payload.periode_laporan || '-')}</strong></div>
                  <div>Status Pengesahan: <strong>{String(payload.status_pengesahan || '-')}</strong></div>
                </div>
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Bagian</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Komponen Operasional</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">Nilai / Total</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Rumus / Sumber Basis Data</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td className="border border-slate-300 px-2 py-1">A. Keanggotaan</td><td className="border border-slate-300 px-2 py-1">Jumlah Anggota Aktif</td><td className="border border-slate-300 px-2 py-1 text-right font-semibold">{String(s.jumlah_anggota_aktif)} Orang</td><td className="border border-slate-300 px-2 py-1">Basis Data Anggota (status = &apos;Aktif&apos;)</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1">B. Simpanan</td><td className="border border-slate-300 px-2 py-1">Total Simp. Pokok (Loop Semua)</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_simpok))}</td><td className="border border-slate-300 px-2 py-1">tot_simpok = 0; FOR tiap anggota += simpok</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1">B. Simpanan</td><td className="border border-slate-300 px-2 py-1">Total Simp. Wajib (Loop)</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_simwaj))}</td><td className="border border-slate-300 px-2 py-1">tot_simwaj = 0; FOR tiap transaksi += simwaj</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1">B. Simpanan</td><td className="border border-slate-300 px-2 py-1">Total Simp. Sukarela (Loop)</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_simsuk))}</td><td className="border border-slate-300 px-2 py-1">tot_simsuk = 0; FOR tiap transaksi += simsuk</td></tr>
                    <tr className="bg-slate-50 font-semibold"><td className="border border-slate-300 px-2 py-1">B. Simpanan</td><td className="border border-slate-300 px-2 py-1">Total Saldo Simpanan Koperasi</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_simpanan))}</td><td className="border border-slate-300 px-2 py-1">tot_simpok + tot_simwaj + tot_simsuk</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1">C. Pinjaman</td><td className="border border-slate-300 px-2 py-1">Total Pinjaman Dicairkan & Sisa Piutang</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_pinjaman_dicairkan))} / Sisa {formatRp(Number(s.total_sisa_piutang))}</td><td className="border border-slate-300 px-2 py-1">Total Dicairkan - Cicilan Pokok Masuk</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1">D. Cicilan</td><td className="border border-slate-300 px-2 py-1">Cicilan Masuk & Sisa Cicilan Aktif</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.total_cicilan_masuk))} ({String(s.total_sisa_cicilan_aktif)} kali)</td><td className="border border-slate-300 px-2 py-1">SUM(sisa_jumlah_cicilan) pinjaman BELUM LUNAS</td></tr>
                    {s.periode_simpanan_masuk !== undefined && (
                      <>
                        <tr><td className="border border-slate-300 px-2 py-1">E. Mutasi Periode</td><td className="border border-slate-300 px-2 py-1">Simpanan Masuk Periode Ini</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.periode_simpanan_masuk || 0))}</td><td className="border border-slate-300 px-2 py-1">Mutasi simpanan terverifikasi pada periode filter</td></tr>
                        <tr><td className="border border-slate-300 px-2 py-1">E. Mutasi Periode</td><td className="border border-slate-300 px-2 py-1">Cicilan Masuk Periode Ini</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.periode_cicilan_masuk || 0))}</td><td className="border border-slate-300 px-2 py-1">Pembayaran cicilan lunas pada periode filter</td></tr>
                        <tr><td className="border border-slate-300 px-2 py-1">E. Mutasi Periode</td><td className="border border-slate-300 px-2 py-1">Pinjaman Dicairkan Periode Ini</td><td className="border border-slate-300 px-2 py-1 text-right">{formatRp(Number(s.periode_pinjaman_dicairkan || 0))}</td><td className="border border-slate-300 px-2 py-1">Pencairan pinjaman pada periode filter</td></tr>
                      </>
                    )}
                    <tr className="bg-emerald-50 font-bold"><td className="border border-slate-300 px-2 py-1">F. Saldo & Audit</td><td className="border border-slate-300 px-2 py-1">Saldo Kas & Riwayat Saldo</td><td className="border border-slate-300 px-2 py-1 text-right text-emerald-800">{formatRp(Number(s.saldo_kas_koperasi))}</td><td className="border border-slate-300 px-2 py-1">Total Simpanan + Cicilan Masuk - Pinjaman Dicairkan</td></tr>
                  </tbody>
                </table>
              </div>
            );
          })()}

          {upper === 'AUDIT' && (
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1 text-left">Waktu</th>
                  <th className="border border-slate-300 px-2 py-1 text-left">Kategori</th>
                  <th className="border border-slate-300 px-2 py-1 text-left">User</th>
                  <th className="border border-slate-300 px-2 py-1 text-left">Aktivitas</th>
                  <th className="border border-slate-300 px-2 py-1 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {items.map((l) => (
                  <tr key={String(l.id_log)}>
                    <td className="border border-slate-300 px-2 py-1 whitespace-nowrap">{String(l.waktu_aktivitas)}</td>
                    <td className="border border-slate-300 px-2 py-1 font-semibold">{String(l.kategori)}</td>
                    <td className="border border-slate-300 px-2 py-1">{String(l.username)}</td>
                    <td className="border border-slate-300 px-2 py-1">{String(l.aktivitas)}</td>
                    <td className="border border-slate-300 px-2 py-1">{String(l.keterangan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Signatures */}
          <div className="mt-10 grid grid-cols-2 text-center text-xs">
            <div className="flex flex-col items-center">
              <div className="h-4"></div>
              <div className="mb-14 font-medium text-slate-700">{sig.left_label || 'Diterima / Disusun oleh,'}</div>
              <div className="font-bold text-slate-900 underline underline-offset-4">
                ( {sig.left_name || '...........................................'} )
              </div>
            </div>
            <div className="flex flex-col items-center">
              <div className="text-slate-600">{policy.kop_surat.kota}, {formatDateID(new Date().toISOString().slice(0, 10))}</div>
              <div className="mb-14 font-medium text-slate-700">{sig.right_label || 'Mengetahui / Mengesahkan,'}</div>
              <div className="font-bold text-slate-900 underline underline-offset-4">
                ( {sig.right_name || '...........................................'} )
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
