import React, { useEffect } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { formatDateID, formatRp, terbilangID, todayLocalIso } from '../lib/api';
import { showFeedbackPopup } from './FeedbackPopupHost';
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
  const sig = (payload.signatories as {
    left_label?: string;
    left_name?: string;
    right_label?: string;
    right_name?: string;
  }) || {};

  const handleDownloadPdf = async () => {
    try {
      const { generateOfficialPdf } = await import('../lib/pdfGenerator');
      generateOfficialPdf(upper, payload, policy);
    } catch (err) {
      showFeedbackPopup('err', `Gagal membuat PDF: ${(err as Error).message}`);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-lg bg-white shadow-xl border border-[#CBD5E1] max-h-[92vh] flex flex-col">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#60A5FA] bg-[#1E3A8A] px-6 py-3.5 text-white rounded-t-lg">
          <div>
            <span className="font-ledger text-xs font-semibold uppercase tracking-wider text-[#DBEAFE]">Pratinjau Dokumen Resmi</span>
            <h3 className="text-base font-bold">[{upper}] {String(payload.title || 'Dokumen Koperasi')}</h3>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-md bg-[#172554] border border-white/25 px-3 py-2 text-xs font-semibold hover:bg-[#1E40AF]">
              <Printer className="h-4 w-4" /> Cetak
            </button>
            <button onClick={handleDownloadPdf} className="inline-flex items-center gap-1.5 rounded-md bg-[#0369A1] px-3 py-2 text-xs font-semibold hover:bg-[#075985]">
              <Download className="h-4 w-4" /> Unduh PDF
            </button>
            <button onClick={onClose} aria-label="Tutup pratinjau dokumen" className="rounded-md p-2 text-[#DBEAFE] hover:bg-white/15">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div id="printable-document" className="overflow-y-auto p-8 bg-white text-slate-900 text-xs space-y-4">
          <div className="flex items-center gap-4 border-b-4 border-double border-slate-900 pb-3">
            <div className="flex h-14 w-16 shrink-0 items-center justify-center border-2 border-[#1B365D] font-bold text-[#1B365D]">PT ABC</div>
            <div className="flex-1 text-center">
              <div className="text-lg font-extrabold">{policy.kop_surat.nama_koperasi}</div>
              <div className="text-slate-700">{policy.kop_surat.badan_hukum}</div>
              <div className="text-slate-600">{policy.kop_surat.alamat} | Telp. {policy.kop_surat.telepon} | {policy.kop_surat.email}</div>
            </div>
          </div>

          <div className="text-center">
            <h2 className="text-base font-bold uppercase underline underline-offset-4">{String(payload.title || '')}</h2>
            <p className="text-slate-600 mt-1">Kode Dokumen: <strong>[{upper}]</strong></p>
          </div>

          {upper === 'O-1' && items.length === 1 && (
            <div className="border-2 border-[#1B365D] rounded-md p-5 space-y-2 max-w-xl mx-auto bg-slate-50">
              <div className="text-center font-bold text-[#1B365D] border-b border-slate-300 pb-2">
                KARTU TANDA ANGGOTA KOPERASI
                <div className="text-[10px] font-normal text-slate-600">
                  No. Bukti: {String(items[0].no_bukti || `KTA-${String(items[0].no_anggota)}`)} • Terbit: {formatDateID(String(items[0].tgl_terbit || items[0].tgl_aktif || ''))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 pt-1">
                <div>No. Anggota: <strong className="font-ledger">{String(items[0].no_anggota)}</strong></div>
                <div>Status: <strong>{String(items[0].status_anggota)}</strong></div>
                <div>NIP: <strong className="font-ledger">{String(items[0].nip)}</strong></div>
                <div>NIK: <strong className="font-ledger">{String(items[0].nik)}</strong></div>
                <div className="col-span-2">Nama Lengkap: <strong>{String(items[0].nama_lengkap)}</strong></div>
                <div>Tempat, Tgl Lahir: {String(items[0].tempat_lahir || '-')}, {formatDateID(String(items[0].tgl_lahir || ''))}</div>
                <div>Jenis Kelamin: {items[0].jenis_kelamin === 'P' ? 'Perempuan (P)' : items[0].jenis_kelamin === 'L' ? 'Laki-laki (L)' : '-'}</div>
                <div>Unit Kerja: {String(items[0].unit_kerja || '-')}</div>
                <div>Jabatan: {String(items[0].jabatan || '-')}</div>
                <div>No. HP: {String(items[0].no_hp || '-')}</div>
                <div>Email: {String(items[0].email || '-')}</div>
                <div>Tgl Aktif: {formatDateID(String(items[0].tgl_aktif || items[0].tgl_daftar || ''))}</div>
                <div>Alamat: {String(items[0].alamat || '-')}</div>
              </div>
            </div>
          )}

          {upper === 'O-1' && items.length !== 1 && (
            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1.5 text-left">No. Anggota</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">NIP</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">NIK</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Nama Lengkap</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Unit / Jabatan</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={String(m.no_anggota)}>
                    <td className="border border-slate-300 px-2 py-1.5">{String(m.no_anggota)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(m.nip)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(m.nik)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-semibold">{String(m.nama_lengkap)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(m.unit_kerja || '-')} / {String(m.jabatan || '-')}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(m.status_anggota)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {upper === 'O-2' && (() => {
            const sumPokok = items.reduce((a, r) => a + Number(r.simpanan_pokok || 0), 0);
            const sumWajib = items.reduce((a, r) => a + Number(r.simpanan_wajib || 0), 0);
            const sumTerima = items.reduce((a, r) => a + Number(r.nilai_diterima || 0), 0);
            return (
              <table className="w-full border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 px-2 py-1.5 text-left">No. Bukti / Daftar</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Periode / Tgl Catat</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Pokok (Akum.)</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Wajib (Akum.)</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Diterima</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Saldo Total</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Status / No. Kas</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r, i) => (
                    <tr key={i}>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(r.no_bukti || r.no_daftar)}</div>
                        <div className="text-[10px] text-slate-500">{String(r.no_daftar)}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(r.periode)}</div>
                        <div className="text-[10px] text-slate-500">{formatDateID(String(r.tgl_catat || r.tgl_terbit || ''))}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">{String(r.no_anggota)} - {String(r.nama_lengkap)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        <div>{formatRp(Number(r.simpanan_pokok))}</div>
                        <div className="text-[10px] text-slate-500">{formatRp(Number(r.akum_pokok || 0))}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        <div>{formatRp(Number(r.simpanan_wajib))}</div>
                        <div className="text-[10px] text-slate-500">{formatRp(Number(r.akum_wajib || 0))}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">
                        <div>{formatRp(Number(r.nilai_diterima))}</div>
                        {Number(r.angsuran_pinjaman || 0) > 0 && (
                          <div className="text-[10px] font-normal text-sky-700">
                            Angsuran: {formatRp(Number(r.angsuran_pinjaman))}
                          </div>
                        )}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(r.saldo_simpanan || 0))}</td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(r.status_verifikasi || r.status_penerimaan)}</div>
                        <div className="text-[10px] text-slate-500">{String(r.no_kas || '-')}</div>
                      </td>
                    </tr>
                  ))}
                  {items.length > 0 && (
                    <tr className="bg-slate-100 font-bold">
                      <td colSpan={3} className="border border-slate-300 px-2 py-1.5 text-right">TOTAL</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(sumPokok)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(sumWajib)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(sumTerima)}</td>
                      <td colSpan={2} className="border border-slate-300 px-2 py-1.5" />
                    </tr>
                  )}
                </tbody>
              </table>
            );
          })()}

          {(upper === 'O-3' || upper === 'O-6') && (
            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1.5 text-left">{upper === 'O-6' ? 'No. Bukti' : 'No. Kuitansi'}</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Tanggal</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">{upper === 'O-6' ? 'Jenis / Keperluan' : 'Jenis'}</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">{upper === 'O-6' ? 'Terima / Bank Tujuan / Rek.' : 'Cara / Bank / Ref. / Tgl Trf'}</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Nominal</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">{upper === 'O-6' ? 'Saldo Jenis / Total' : 'Akum. SS / Total'}</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Status / No. Kas</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={String(r.no_transaksi)}>
                    <td className="border border-slate-300 px-2 py-1.5">
                      <div>{String(upper === 'O-6' ? (r.no_bukti || r.no_transaksi) : (r.no_kuitansi || r.no_transaksi))}</div>
                      <div className="text-[10px] text-slate-500">{String(r.no_transaksi)}</div>
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5">{formatDateID(String(r.tgl_transaksi))}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(r.no_anggota)} - {String(r.nama_lengkap)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">
                      {String(r.jenis_simpanan)}
                      {r.keperluan ? <div className="text-[10px] text-slate-600">{String(r.keperluan)}</div> : null}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5">
                      {String(upper === 'O-6' ? (r.cara_terima || r.cara_bayar) : r.cara_bayar)}
                      {(r.bank_tujuan || r.bank_asal || r.no_referensi) ? (
                        <div className="text-[10px] text-slate-600">
                          {String(r.bank_tujuan || r.bank_asal || '-')} / {String(r.no_rekening_tujuan || r.no_referensi || '-')}
                          {upper === 'O-3' && r.tgl_transfer ? ` (${formatDateID(String(r.tgl_transfer))})` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">{formatRp(Number(r.nominal))}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      <div className="text-[10px] text-slate-600">{formatRp(Number(upper === 'O-6' ? (r.saldo_simpanan || 0) : (r.akum_sukarela || 0)))}</div>
                      <div className="font-semibold">{formatRp(Number(r.saldo_total || 0))}</div>
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5">
                      <div>{String(r.status_verifikasi || 'Terverifikasi')}</div>
                      <div className="text-[10px] text-slate-500">{String(r.no_kas || '-')}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {upper === 'O-4' && (
            <div className="space-y-3">
              {items.map((p) => (
                <div key={String(p.no_pinjaman)} className="border border-slate-300 rounded p-4 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>No. SK: <strong>{String(p.no_sk || '-')}</strong></div>
                    <div>No. Pinjaman: <strong>{String(p.no_pinjaman)}</strong></div>
                    <div>Anggota: <strong>{String(p.no_anggota)} - {String(p.nama_lengkap)}</strong></div>
                    <div>Keputusan: <strong>{String(p.keputusan)}</strong></div>
                    <div>No. Pengajuan: <strong>{String(p.no_pengajuan || '-')}</strong></div>
                    <div>Tgl Keputusan: <strong>{formatDateID(String(p.tgl_keputusan || ''))}</strong></div>
                    <div>Nominal Diajukan: <strong>{formatRp(Number(p.nominal_diajukan || 0))}</strong></div>
                    <div>ID Jadwal: <strong>{String(p.id_jadwal_pinjaman || '-')}</strong></div>
                    <div>Jumlah Disetujui: <strong>{formatRp(Number(p.jumlah_disetujui))}</strong></div>
                    <div>Tenor / Angsuran: <strong>{String(p.tenor_bulan)} bln / {formatRp(Number(p.angsuran_bulanan))}</strong></div>
                    <div>Metode Jasa: <strong>{String(p.metode_perhitungan || '-')}</strong></div>
                    <div>Total Jasa: <strong>{formatRp(Number(p.total_jasa_disetujui))}</strong></div>
                    <div>Status Pencairan: <strong>{String(p.status_pencairan)}</strong></div>
                    <div>Tgl Pencairan: <strong>{formatDateID(String(p.tgl_pencairan || ''))}</strong></div>
                    <div>Pemeriksa / Tgl: <strong>{String(p.petugas_pemeriksa || '-')} / {formatDateID(String(p.tgl_pemeriksaan || ''))}</strong></div>
                    <div>Jatuh Tempo Pertama: <strong>{formatDateID(String(p.tgl_jatuh_tempo_pertama || ''))}</strong></div>
                    <div>Bukti / Ref Kas: <strong>{String(p.bukti_pencairan || '-')} / {String(p.no_kas || '-')}</strong></div>
                    <div>Alasan Penolakan: <strong>{String(p.alasan_penolakan || '-')}</strong></div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {upper === 'O-5' && (
            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1.5 text-left">No. Kuitansi / Tgl</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Pinjaman / Anggota</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Jenis, Cara &amp; Alokasi</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Dibayar</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Sisa Pokok / Jasa</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">Sisa / JT Berikutnya</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">Status / No. Kas</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => {
                  const alokasi = (p.alokasi as Array<Record<string, unknown>>) || [];
                  return (
                    <tr key={String(p.no_bukti)}>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(p.no_kuitansi || p.no_bukti)}</div>
                        <div className="text-[10px] text-slate-500">{formatDateID(String(p.tgl_bayar || ''))}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(p.no_pinjaman)}</div>
                        <div className="text-[10px] text-slate-600">{String(p.no_anggota)} - {String(p.nama_lengkap)}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div>{String(p.jenis_pembayaran)} ({String(p.cara_bayar)})</div>
                        {alokasi.map((al, idx) => (
                          <div key={idx} className="text-[10px] text-slate-600">
                            Ke-{String(al.angsuran_ke)}: P {formatRp(Number(al.pokok_dibayar))} + J {formatRp(Number(al.jasa_dibayar))} ({String(al.status_realisasi || '-')})
                          </div>
                        ))}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">{formatRp(Number(p.total_dibayar))}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        <div>{formatRp(Number(p.sisa_pokok))}</div>
                        <div className="text-[10px] text-slate-500">Jasa: {formatRp(Number(p.sisa_jasa || 0))}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        <div>{String(p.sisa_angsuran)}x</div>
                        <div className="text-[10px] text-slate-500">{p.jatuh_tempo_berikutnya ? formatDateID(String(p.jatuh_tempo_berikutnya)) : '-'}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        <div className="font-semibold">{String(p.status_pinjaman)}</div>
                        <div className="text-[10px] text-slate-500">{String(p.no_kas || '-')}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {upper === 'O-7' && (
            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1.5 text-left">No. Konfirmasi / Tgl</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Anggota</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Data Diubah</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Data Lama → Baru</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Status &amp; Verifikator</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={String(u.no_perubahan)}>
                    <td className="border border-slate-300 px-2 py-1.5">
                      <div>{String(u.no_konfirmasi || u.no_perubahan)}</div>
                      <div className="text-[10px] text-slate-500">{formatDateID(String(u.tgl_konfirmasi || u.tgl_verifikasi || ''))}</div>
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(u.no_anggota)} - {String(u.nama_lengkap)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(u.data_diubah)}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{String(u.data_lama || '-')} → <strong>{String(u.data_baru)}</strong></td>
                    <td className="border border-slate-300 px-2 py-1.5">
                      <div className="font-semibold">{String(u.status_verifikasi)}</div>
                      <div className="text-[10px] text-slate-500">{String(u.petugas_verifikasi || '-')} ({formatDateID(String(u.tgl_verifikasi || ''))})</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {upper === 'O-8' && (() => {
            const s = (payload.summary as Record<string, unknown>) || {};
            const noLap = String(s.no_laporan || payload.no_laporan || '-');
            const labelPer = String(s.label_periode || payload.label_periode || `${formatDateID(String(s.periode_awal || ''))} s.d. ${formatDateID(String(s.periode_akhir || ''))}`);
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap justify-between gap-2 rounded border border-slate-300 bg-slate-50 px-3 py-2 text-[11px]">
                  <span>No. Laporan: <strong>{noLap}</strong></span>
                  <span>Periode: <strong>{labelPer}</strong></span>
                  <span>Tgl Cetak: <strong>{formatDateID(String(s.tgl_cetak || payload.tanggal_cetak || todayLocalIso()))}</strong></span>
                </div>
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Bagian</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Komponen Operasional</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">Nilai / Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td className="border border-slate-300 px-2 py-1.5">A</td><td className="border border-slate-300 px-2 py-1.5">Anggota Aktif</td><td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">{String(s.jml_anggota_aktif)} Orang</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">B</td><td className="border border-slate-300 px-2 py-1.5">Total Simpanan Pokok</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_simpanan_pokok))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">B</td><td className="border border-slate-300 px-2 py-1.5">Total Simpanan Wajib</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_simpanan_wajib))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">B</td><td className="border border-slate-300 px-2 py-1.5">Total Simpanan Sukarela</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_simpanan_sukarela))}</td></tr>
                    <tr className="bg-slate-50 font-bold"><td className="border border-slate-300 px-2 py-1.5">B</td><td className="border border-slate-300 px-2 py-1.5">Total Simpanan Anggota (Kewajiban)</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_simpanan))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">C</td><td className="border border-slate-300 px-2 py-1.5">Pinjaman Dicairkan Periode Ini</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.pinjaman_dicairkan_periode))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">C</td><td className="border border-slate-300 px-2 py-1.5">Piutang Pokok Akhir</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.piutang_akhir))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">D</td><td className="border border-slate-300 px-2 py-1.5">Angsuran Masuk Periode Ini</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_angsuran_masuk))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">D</td><td className="border border-slate-300 px-2 py-1.5">Angsuran Belum Terlaksana / Parsial</td><td className="border border-slate-300 px-2 py-1.5 text-right">{String(s.angsuran_tertunda)} / {String(s.angsuran_parsial)} (Sisa: {formatRp(Number(s.nilai_sisa_tagihan))})</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">E</td><td className="border border-slate-300 px-2 py-1.5">Total Penarikan Simpanan</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.total_penarikan))}</td></tr>
                    <tr><td className="border border-slate-300 px-2 py-1.5">F</td><td className="border border-slate-300 px-2 py-1.5">Saldo Kas Awal + Penerimaan - Pengeluaran</td><td className="border border-slate-300 px-2 py-1.5 text-right">{formatRp(Number(s.saldo_kas_awal))} + {formatRp(Number(s.total_penerimaan))} - {formatRp(Number(s.total_pengeluaran))}</td></tr>
                    <tr className="bg-blue-50 font-bold"><td className="border border-slate-300 px-2 py-1.5">F</td><td className="border border-slate-300 px-2 py-1.5">Saldo Kas Akhir (Rekonsiliasi: {String(s.status_rekonsiliasi)})</td><td className="border border-slate-300 px-2 py-1.5 text-right text-[#1E3A8A]">{formatRp(Number(s.saldo_kas))}</td></tr>
                    {s.status_pengesahan ? (
                      <tr>
                        <td className="border border-slate-300 px-2 py-1.5">Audit</td>
                        <td className="border border-slate-300 px-2 py-1.5">Status Pengesahan ({noLap})</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">
                          {String(s.status_pengesahan)} {s.disahkan_oleh ? `oleh ${String(s.disahkan_oleh)} (${formatDateID(String(s.tgl_pengesahan || ''))})` : ''}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            );
          })()}

          {items.length === 1 && (upper === 'O-3' || upper === 'O-5' || upper === 'O-6') && (
            <div className="italic text-slate-700">
              Terbilang: {terbilangID(Number(items[0].nominal ?? items[0].total_dibayar ?? 0))}
            </div>
          )}

          <div className="pt-8 grid grid-cols-2 text-center">
            <div>
              <div className="h-4" />
              <div className="mb-14 text-slate-700">{sig.left_label || 'Anggota'}</div>
              <div className="font-bold underline underline-offset-4">( {sig.left_name || '................................'} )</div>
            </div>
            <div>
              <div className="text-slate-600">{policy.kop_surat.kota}, {formatDateID(todayLocalIso())}</div>
              <div className="mb-14 text-slate-700">{sig.right_label || 'Pengurus Koperasi'}</div>
              <div className="font-bold underline underline-offset-4">( {sig.right_name || '................................'} )</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
