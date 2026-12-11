import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthorizedFile } from '../lib/api';
import type { UserAccount } from '../types/finance';
import type { RowValidationError } from '../utils/financeRules';

interface ImportViewProps {
  user: UserAccount;
}

interface UploadResult {
  ok: boolean;
  importedCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  errors?: RowValidationError[];
  message: string;
}

type ImportKind = 'students' | 'bills' | 'uniform_catalog' | 'ppdb_orders';

export const ImportView: React.FC<ImportViewProps> = ({ user }) => {
  const canImportStudents =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_master_data');
  const canImportBills =
    user.role === 'super_admin' ||
    user.effectivePermissions.includes('module_import') ||
    user.effectivePermissions.includes('module_spp_campus_1') ||
    user.effectivePermissions.includes('module_spp_campus_2') ||
    user.effectivePermissions.includes('module_pengembangan');
  const canImportPpdb =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_ppdb');

  const [studentFile, setStudentFile] = useState<File | null>(null);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [catalogFile, setCatalogFile] = useState<File | null>(null);
  const [orderFile, setOrderFile] = useState<File | null>(null);

  const [studentResult, setStudentResult] = useState<UploadResult | null>(null);
  const [billResult, setBillResult] = useState<UploadResult | null>(null);
  const [catalogResult, setCatalogResult] = useState<UploadResult | null>(null);
  const [orderResult, setOrderResult] = useState<UploadResult | null>(null);

  const [uploading, setUploading] = useState<ImportKind | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState<{
    type: 'students' | 'bills';
    file: File;
  } | null>(null);

  async function handleDownloadTemplate(type: ImportKind) {
    const names: Record<ImportKind, string> = {
      students: 'Template_Master_Siswa.xlsx',
      bills: 'Template_Tagihan_Massal.xlsx',
      uniform_catalog: 'Template_Katalog_Seragam.xlsx',
      ppdb_orders: 'Template_Pesanan_Seragam.xlsx',
    };
    await downloadAuthorizedFile(`/api/import/template/${type}`, names[type]);
  }

  function setResultByType(type: ImportKind, res: UploadResult) {
    if (type === 'students') setStudentResult(res);
    else if (type === 'bills') setBillResult(res);
    else if (type === 'uniform_catalog') setCatalogResult(res);
    else setOrderResult(res);
  }

  async function handleUpload(type: ImportKind, file: File | null) {
    if (!file) return;
    setUploading(type);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await apiRequest<UploadResult>(`/api/import/upload/${type}`, {
        method: 'POST',
        body: formData,
      });
      setResultByType(type, res);
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const d = err.data as UploadResult;
        setResultByType(type, {
          ok: false,
          errors: d.errors || [],
          message: d.message || err.message,
        });
      } else {
        setResultByType(type, {
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengunggah file Excel.',
        });
      }
    } finally {
      setUploading(null);
    }
  }

  const renderResult = (res: UploadResult | null) => {
    if (!res) return null;
    return (
      <div
        className={`mt-4 p-4 rounded-xl border text-sm ${
          res.ok
            ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
            : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
        }`}
      >
        <div className="flex items-start gap-2 font-medium">
          {res.ok ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{res.message}</span>
        </div>
        {res.errors && res.errors.length > 0 && (
          <div className="mt-3 bg-[#0f172a]/80 border border-rose-400/25 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-rose-500/15 text-rose-200">
                <tr>
                  <th className="text-left px-3 py-1.5">Baris Excel</th>
                  <th className="text-left px-3 py-1.5">Kolom</th>
                  <th className="text-left px-3 py-1.5">Pesan Kesalahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {res.errors.map((e, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 font-mono">Baris {e.rowNumber}</td>
                    <td className="px-3 py-1.5 font-mono">{e.field}</td>
                    <td className="px-3 py-1.5">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Import &amp; Export Data Massal (Excel .xlsx)</h2>
        <p className="text-sm text-slate-300 mt-0.5">
          Unduh template resmi atau export data saat ini, lalu unggah kembali file Excel untuk validasi dan penggantian data otomatis.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Master Data Siswa */}
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-white">
              1. Export &amp; Import Master Data Siswa
            </h3>
            <p className="text-sm text-slate-300 mt-1">
              Unduh seluruh data siswa saat ini untuk diperbarui di Excel, lalu unggah kembali. Upload baru akan otomatis menghapus dan menimpa data siswa lama.
            </p>
            <div className="mt-4 text-xs text-slate-200 bg-white/[0.04] border border-white/10 rounded-xl p-3">
              Kolom wajib: <span className="font-mono text-blue-300">nisn, nis, nama_lengkap, jenis_kelamin, kampus, jurusan, kelas</span>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {canImportStudents && (
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile('/api/admin/students/export', 'Data_Siswa_Saat_Ini.xlsx')
                  }
                  className="py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Download Data Siswa (.xlsx)
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDownloadTemplate('students')}
                className={`py-2.5 px-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  canImportStudents ? '' : 'sm:col-span-2'
                }`}
              >
                <Download className="w-4 h-4" />
                Download Template
              </button>
            </div>

            {canImportStudents ? (
              <div className="space-y-3 pt-3 border-t border-white/10">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  aria-label="File Excel Master Siswa"
                  onChange={(e) => setStudentFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
                />
                <button
                  type="button"
                  disabled={!studentFile || uploading === 'students'}
                  onClick={() => {
                    if (studentFile) setConfirmOverwrite({ type: 'students', file: studentFile });
                  }}
                  className="btn-gradient w-full py-2.5 px-4 disabled:opacity-45 text-sm font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {uploading === 'students' ? 'Memvalidasi & Mengimpor...' : 'Upload & Import Master Siswa'}
                </button>
              </div>
            ) : (
              <div className="p-3 bg-white/[0.04] border border-white/10 rounded-xl text-xs text-slate-300">
                Import Master Data Siswa hanya dapat dilakukan oleh Super Admin atau staf berizin Master Data.
              </div>
            )}

            {renderResult(studentResult)}
          </div>
        </div>

        {/* Card 2: Generate Tagihan Massal */}
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-white">
              2. Upload Tagihan Massal (SPP / Pengembangan)
            </h3>
            <p className="text-sm text-slate-300 mt-1">
              Terbitkan tagihan SPP atau Dana Pengembangan menggunakan NISN. Upload file tagihan baru akan otomatis menghapus dan menimpa data tagihan lama (sesuai hak akses Anda).
            </p>
            <div className="mt-4 text-xs text-slate-200 bg-white/[0.04] border border-white/10 rounded-xl p-3">
              Kolom wajib: <span className="font-mono text-blue-300">nisn, jenis_tagihan, judul_tagihan, nominal, bulan, tahun</span>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <button
              type="button"
              onClick={() => handleDownloadTemplate('bills')}
              className="w-full py-2.5 px-4 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl text-sm font-medium text-slate-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Template Excel Tagihan Massal
            </button>

            {canImportBills ? (
              <div className="space-y-3 pt-3 border-t border-white/10">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  aria-label="File Excel Tagihan Massal"
                  onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
                />
                <button
                  type="button"
                  disabled={!billFile || uploading === 'bills'}
                  onClick={() => {
                    if (billFile) setConfirmOverwrite({ type: 'bills', file: billFile });
                  }}
                  className="btn-gradient w-full py-2.5 px-4 disabled:opacity-45 text-sm font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {uploading === 'bills' ? 'Memvalidasi & Menerbitkan...' : 'Upload & Import Tagihan Massal'}
                </button>
              </div>
            ) : (
              <div className="p-3 bg-white/[0.04] border border-white/10 rounded-xl text-xs text-slate-300">
                Import Tagihan Massal hanya untuk Bendahara SPP, Pengembangan, atau Super Admin.
              </div>
            )}

            {renderResult(billResult)}
          </div>
        </div>

        {/* Card 3: Export & Import Katalog Seragam */}
        {canImportPpdb && (
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <h3 className="text-base font-bold text-white">
                3. Export &amp; Import Katalog Seragam
              </h3>
              <p className="text-sm text-slate-300 mt-1">
                Unduh seluruh daftar harga seragam saat ini atau tambah/perbarui item katalog seragam secara massal lewat Excel.
              </p>
              <div className="mt-4 text-xs text-slate-200 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                Kolom wajib: <span className="font-mono text-blue-300">nama_item, harga_satuan, ukuran_tersedia</span>
              </div>
            </div>

            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile('/api/ppdb/uniforms/export', 'Katalog_Seragam.xlsx')
                  }
                  className="py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Export Katalog (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('uniform_catalog')}
                  className="py-2.5 px-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Template
                </button>
              </div>

              <div className="space-y-3 pt-3 border-t border-white/10">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  aria-label="File Excel Katalog Seragam"
                  onChange={(e) => setCatalogFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
                />
                <button
                  type="button"
                  disabled={!catalogFile || uploading === 'uniform_catalog'}
                  onClick={() => handleUpload('uniform_catalog', catalogFile)}
                  className="btn-gradient w-full py-2.5 px-4 disabled:opacity-45 text-sm font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {uploading === 'uniform_catalog'
                    ? 'Memvalidasi & Mengimpor...'
                    : 'Upload & Import Katalog Seragam'}
                </button>
              </div>

              {renderResult(catalogResult)}
            </div>
          </div>
        )}

        {/* Card 4: Export & Import Pesanan Seragam PPDB */}
        {canImportPpdb && (
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <h3 className="text-base font-bold text-white">
                4. Export &amp; Import Pesanan Seragam PPDB
              </h3>
              <p className="text-sm text-slate-300 mt-1">
                Export daftar pesanan seragam siswa atau buat/perbarui pesanan seragam beserta ukuran dan potongan beasiswa secara massal via Excel.
              </p>
              <div className="mt-4 text-xs text-slate-200 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                Kolom wajib: <span className="font-mono text-blue-300">nisn, nama_seragam, ukuran, jumlah</span> (opsional: <span className="font-mono text-slate-300">nama_beasiswa, nominal_beasiswa</span>)
              </div>
            </div>

            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile('/api/ppdb/orders/export', 'Pesanan_Seragam_PPDB.xlsx')
                  }
                  className="py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Export Pesanan (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('ppdb_orders')}
                  className="py-2.5 px-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Template
                </button>
              </div>

              <div className="space-y-3 pt-3 border-t border-white/10">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  aria-label="File Excel Pesanan Seragam PPDB"
                  onChange={(e) => setOrderFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
                />
                <button
                  type="button"
                  disabled={!orderFile || uploading === 'ppdb_orders'}
                  onClick={() => handleUpload('ppdb_orders', orderFile)}
                  className="btn-gradient w-full py-2.5 px-4 disabled:opacity-45 text-sm font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {uploading === 'ppdb_orders'
                    ? 'Memvalidasi & Mengimpor...'
                    : 'Upload & Import Pesanan Seragam'}
                </button>
              </div>

              {renderResult(orderResult)}
            </div>
          </div>
        )}
      </div>

      {/* Pop-up Peringatan Data Lama Akan Ditimpa & Terhapus */}
      {confirmOverwrite && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Peringatan Timpa Data"
        >
          <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-amber-400/35 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-400/35 text-amber-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Peringatan Upload Data</h3>
                  <p className="text-sm font-semibold text-amber-300 mt-1">
                    Data lama akan ditimpa dan terhapus.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup peringatan upload"
                onClick={() => setConfirmOverwrite(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-200 space-y-1.5">
              {confirmOverwrite.type === 'students' ? (
                <p>
                  Seluruh data siswa lama beserta tagihan yang terhubung akan dihapus otomatis dan digantikan oleh isi file{' '}
                  <span className="font-mono font-semibold text-cyan-300">{confirmOverwrite.file.name}</span> setelah seluruh baris tervalidasi.
                </p>
              ) : (
                <p>
                  Seluruh data tagihan lama sesuai hak akses modul/kampus Anda akan dihapus otomatis dan digantikan oleh isi file{' '}
                  <span className="font-mono font-semibold text-cyan-300">{confirmOverwrite.file.name}</span> setelah seluruh baris tervalidasi.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setConfirmOverwrite(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmOverwrite;
                  setConfirmOverwrite(null);
                  if (target) handleUpload(target.type, target.file);
                }}
                className="px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl cursor-pointer transition-colors"
              >
                Ya, Timpa &amp; Upload Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

