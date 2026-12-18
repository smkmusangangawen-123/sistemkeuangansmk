import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthorizedFile } from '../lib/api';
import type { UserAccount } from '../types/finance';
import type { RowValidationError } from '../utils/financeRules';

interface ImportViewProps {
  user: UserAccount;
  onRefreshMeta?: () => void;
}

interface UploadResult {
  ok: boolean;
  importedCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  createdStudentsCount?: number;
  matchedStudentsCount?: number;
  createdClassesCount?: number;
  createdUniformsCount?: number;
  recordedInstallmentsCount?: number;
  recordedPaymentsCount?: number;
  sheetsProcessed?: string[];
  errors?: RowValidationError[];
  message: string;
}

type ImportKind = 'students' | 'bills' | 'bills_v2' | 'uniform_catalog' | 'ppdb_orders' | 'ppdb_global';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

export const ImportView: React.FC<ImportViewProps> = ({ user, onRefreshMeta }) => {
  const canImportStudents =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_master_data');
  const canAccessSpp =
    user.role === 'super_admin' ||
    user.effectivePermissions.includes('module_spp_campus_1') ||
    user.effectivePermissions.includes('module_spp_campus_2');
  const canAccessPengembangan =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_pengembangan');
  const canImportPpdb =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_ppdb');
  const canImportBills =
    user.role === 'super_admin' ||
    user.effectivePermissions.includes('module_import') ||
    canAccessSpp ||
    canAccessPengembangan ||
    canImportPpdb;

  const defaultBillTypeV2: 'spp' | 'pengembangan' | 'ppdb_global' = canAccessPengembangan
    ? 'pengembangan'
    : canAccessSpp
      ? 'spp'
      : 'ppdb_global';
  const defaultCampusV2: 1 | 2 = user.assignedCampus === 2 ? 2 : 1;
  const currentYear = new Date().getFullYear();

  const [studentFile, setStudentFile] = useState<File | null>(null);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [billV2File, setBillV2File] = useState<File | null>(null);
  const [catalogFile, setCatalogFile] = useState<File | null>(null);
  const [orderFile, setOrderFile] = useState<File | null>(null);

  const [v2BillType, setV2BillType] = useState<'spp' | 'pengembangan' | 'ppdb_global'>(defaultBillTypeV2);
  const [v2Title, setV2Title] = useState<string>(
    defaultBillTypeV2 === 'pengembangan'
      ? `Tagihan Pengembangan ${currentYear}`
      : defaultBillTypeV2 === 'ppdb_global'
        ? `Seragam PPDB Global ${currentYear}`
        : `SPP Oktober ${currentYear}`
  );
  const [v2Month, setV2Month] = useState<number>(10);
  const [v2Year, setV2Year] = useState<number>(currentYear);
  const [v2DefaultCampus, setV2DefaultCampus] = useState<1 | 2>(defaultCampusV2);
  const [v2Overwrite, setV2Overwrite] = useState<boolean>(false);

  const [studentResult, setStudentResult] = useState<UploadResult | null>(null);
  const [billResult, setBillResult] = useState<UploadResult | null>(null);
  const [billV2Result, setBillV2Result] = useState<UploadResult | null>(null);
  const [catalogResult, setCatalogResult] = useState<UploadResult | null>(null);
  const [orderResult, setOrderResult] = useState<UploadResult | null>(null);

  const [uploading, setUploading] = useState<ImportKind | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState<{
    type: 'students' | 'bills' | 'bills_v2';
    file: File;
  } | null>(null);

  async function handleDownloadTemplate(type: ImportKind) {
    if (type === 'bills_v2') {
      const qs = new URLSearchParams({
        billType: v2BillType,
        title: v2Title.trim(),
        billingYear: String(v2Year),
        campus: String(v2DefaultCampus),
      });
      if (v2BillType === 'spp') {
        qs.set('billingMonth', String(v2Month));
      }
      await downloadAuthorizedFile(
        `/api/import/template/bills_v2?${qs.toString()}`,
        'Template_Tagihan_Ke2_Per_Kelas.xlsx'
      );
      return;
    }

    const names: Record<Exclude<ImportKind, 'bills_v2'>, string> = {
      students: 'Template_Master_Siswa.xlsx',
      bills: 'Template_Tagihan_Massal.xlsx',
      uniform_catalog: 'Template_Katalog_Seragam.xlsx',
      ppdb_orders: 'Template_Pesanan_Seragam.xlsx',
      ppdb_global: 'Template_Seragam_Global.xlsx',
    };
    await downloadAuthorizedFile(`/api/import/template/${type}`, names[type]);
  }

  function setResultByType(type: ImportKind, res: UploadResult) {
    if (type === 'students') setStudentResult(res);
    else if (type === 'bills') setBillResult(res);
    else if (type === 'bills_v2') setBillV2Result(res);
    else if (type === 'uniform_catalog') setCatalogResult(res);
    else setOrderResult(res);
  }

  async function handleUpload(type: ImportKind, file: File | null) {
    if (!file) return;
    setUploading(type);
    const formData = new FormData();
    formData.append('file', file);

    if (type === 'bills_v2') {
      formData.append('billType', v2BillType);
      formData.append('title', v2Title.trim());
      formData.append('billingYear', String(v2Year));
      if (v2BillType === 'spp') {
        formData.append('billingMonth', String(v2Month));
      }
      formData.append('defaultCampus', String(v2DefaultCampus));
      formData.append('overwriteScope', String(v2Overwrite));
    }

    try {
      const res = await apiRequest<UploadResult>(`/api/import/upload/${type}`, {
        method: 'POST',
        body: formData,
      });
      setResultByType(type, res);
      if (res.ok && onRefreshMeta) {
        onRefreshMeta();
      }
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

        {res.ok && res.sheetsProcessed && res.sheetsProcessed.length > 0 && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5">
              <span className="block text-[11px] opacity-75">Sheet Kelas</span>
              <span className="font-semibold tabular-nums">{res.sheetsProcessed.length} kelas</span>
            </div>
            <div className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5">
              <span className="block text-[11px] opacity-75">Siswa Baru / Cocok</span>
              <span className="font-semibold tabular-nums">
                +{res.createdStudentsCount ?? 0} / {res.matchedStudentsCount ?? 0}
              </span>
            </div>
            <div className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5">
              <span className="block text-[11px] opacity-75">Tagihan Baru / Update</span>
              <span className="font-semibold tabular-nums">
                {res.importedCount ?? 0} / {res.updatedCount ?? 0}
              </span>
            </div>
            <div className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5">
              <span className="block text-[11px] opacity-75">Angsuran Tercatat</span>
              <span className="font-semibold tabular-nums">
                {res.recordedInstallmentsCount ?? 0} kali
              </span>
            </div>
          </div>
        )}

        {res.errors && res.errors.length > 0 && (
          <div className="mt-3 bg-[#0f172a]/80 border border-rose-400/25 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-rose-500/15 text-rose-200">
                <tr>
                  <th className="text-left px-3 py-1.5">Baris Excel</th>
                  <th className="text-left px-3 py-1.5">Kolom / Sheet</th>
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
          Unduh template resmi atau export data saat ini, lalu unggah kembali file Excel untuk validasi dan integrasi otomatis.
        </p>
      </div>

      {/* Featured Card: Template Tagihan Ke-2 (Format Per Kelas + Angsuran 1-3) */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-cyan-400/35 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-cyan-300">
              <Layers className="w-5 h-5" />
              <h3 className="text-base font-bold text-white">
                Template Tagihan Ke-2 (Per Sheet Kelas &amp; Angsuran 1–3 Terintegrasi)
              </h3>
            </div>
            <p className="text-sm text-slate-300">
              Format multi-sheet per kelas (seperti tab <span className="font-mono text-cyan-300">X TKJ</span>,{' '}
              <span className="font-mono text-cyan-300">X TKR</span>,{' '}
              <span className="font-mono text-cyan-300">X TSM</span>) dengan kolom{' '}
              <span className="font-semibold text-white">Total, Angsuran 1, Angsuran 2, Angsuran 3, Tagihan, Keterangan (LUNAS)</span>.
              Saat diunggah, kelas &amp; siswa otomatis terhubung ke Master Data Siswa (atau ditambahkan jika belum ada) dan seluruh angsuran langsung masuk ke modul tagihan, Dashboard, serta Laporan Terpadu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleDownloadTemplate('bills_v2')}
            className="shrink-0 py-2.5 px-4 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 rounded-xl text-xs sm:text-sm font-semibold text-emerald-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Template Ke-2 (.xlsx)
          </button>
        </div>

        {/* Visual miniature format preview matching reference spreadsheet */}
        <div className="overflow-x-auto rounded-xl border border-white/15 bg-white/[0.03]">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead>
              <tr className="bg-blue-500/20 text-white border-b border-white/15">
                <th rowSpan={2} className="px-3 py-2 border-r border-white/15 text-center w-10">No</th>
                <th rowSpan={2} className="px-3 py-2 border-r border-white/15 text-left min-w-[170px]">Nama</th>
                <th colSpan={5} className="px-3 py-1.5 border-r border-white/15 text-center font-bold">Pembayaran</th>
                <th rowSpan={2} className="px-3 py-2 text-center">Keterangan</th>
              </tr>
              <tr className="bg-amber-500/15 text-slate-100 border-b border-white/15">
                <th className="px-3 py-1.5 border-r border-white/15 text-right">Total</th>
                <th className="px-3 py-1.5 border-r border-white/15 text-right">Angsuran 1</th>
                <th className="px-3 py-1.5 border-r border-white/15 text-right">Angsuran 2</th>
                <th className="px-3 py-1.5 border-r border-white/15 text-right">Angsuran 3</th>
                <th className="px-3 py-1.5 border-r border-white/15 text-right">Tagihan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-slate-200">
              <tr>
                <td className="px-3 py-1.5 border-r border-white/10 text-center">1</td>
                <td className="px-3 py-1.5 border-r border-white/10 font-medium">RAAFI DHIA PRATAMA</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp810.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp500.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp310.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right text-slate-400">-</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp0</td>
                <td className="px-3 py-1.5 text-center font-semibold text-emerald-300">LUNAS</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5 border-r border-white/10 text-center">2</td>
                <td className="px-3 py-1.5 border-r border-white/10 font-medium">A. ARFAN RAYYAN</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp515.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp220.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right">Rp165.000</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right text-slate-400">-</td>
                <td className="px-3 py-1.5 border-r border-white/10 text-right text-amber-300">Rp130.000</td>
                <td className="px-3 py-1.5 text-center text-slate-400"></td>
              </tr>
            </tbody>
          </table>
          <div className="px-3 py-1.5 bg-white/[0.04] border-t border-white/10 text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
            <span className="font-semibold text-cyan-300">Sheet Tab Bawah:</span>
            <span className="font-mono px-2 py-0.5 bg-white/[0.08] rounded">X TKJ</span>
            <span className="font-mono px-2 py-0.5 bg-white/[0.08] rounded">X TKR</span>
            <span className="font-mono px-2 py-0.5 bg-white/[0.08] rounded">X TSM</span>
            <span className="opacity-75">(otomatis berisi seluruh kelas aktif saat di-download)</span>
          </div>
        </div>

        {/* Integration Configuration & Upload Form */}
        {canImportBills ? (
          <div className="pt-2 border-t border-white/10 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1" htmlFor="v2-bill-type">
                  Pos Tagihan Tujuan
                </label>
                <select
                  id="v2-bill-type"
                  value={v2BillType}
                  onChange={(e) => {
                    const val = e.target.value;
                    const nextType: 'spp' | 'pengembangan' | 'ppdb_global' =
                      val === 'spp'
                        ? 'spp'
                        : val === 'ppdb_global'
                          ? 'ppdb_global'
                          : 'pengembangan';
                    setV2BillType(nextType);
                    const monthLabel =
                      MONTH_OPTIONS.find((m) => m.value === v2Month)?.label || 'Oktober';
                    setV2Title(
                      nextType === 'spp'
                        ? `SPP ${monthLabel} ${v2Year}`
                        : nextType === 'ppdb_global'
                          ? `Seragam PPDB Global ${v2Year}`
                          : `Tagihan Pengembangan ${v2Year}`
                    );
                  }}
                  className="w-full px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-400"
                >
                  {(canAccessPengembangan || user.role === 'super_admin') && (
                    <option value="pengembangan">Dana Pengembangan</option>
                  )}
                  {(canAccessSpp || user.role === 'super_admin') && (
                    <option value="spp">SPP Bulanan</option>
                  )}
                  {(canImportPpdb || user.role === 'super_admin') && (
                    <option value="ppdb_global">Seragam PPDB Global</option>
                  )}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1" htmlFor="v2-bill-title">
                  Judul Tagihan (untuk Sinkronisasi)
                </label>
                <input
                  id="v2-bill-title"
                  type="text"
                  value={v2Title}
                  onChange={(e) => setV2Title(e.target.value)}
                  placeholder="Contoh: Tagihan Pengembangan 2026"
                  className="w-full px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                />
              </div>

              {v2BillType === 'spp' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1" htmlFor="v2-bill-month">
                    Bulan SPP
                  </label>
                  <select
                    id="v2-bill-month"
                    value={v2Month}
                    onChange={(e) => setV2Month(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1" htmlFor="v2-bill-year">
                  Tahun
                </label>
                <input
                  id="v2-bill-year"
                  type="number"
                  min={2020}
                  max={2100}
                  value={v2Year}
                  onChange={(e) => setV2Year(Number(e.target.value) || currentYear)}
                  className="w-full px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl text-xs text-white tabular-nums focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1" htmlFor="v2-default-campus">
                  Kampus Default Kelas Baru
                </label>
                <select
                  id="v2-default-campus"
                  disabled={user.assignedCampus === 1 || user.assignedCampus === 2}
                  value={v2DefaultCampus}
                  onChange={(e) => setV2DefaultCampus(Number(e.target.value) === 2 ? 2 : 1)}
                  className="w-full px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl text-xs text-white disabled:opacity-60 focus:outline-none focus:border-cyan-400"
                >
                  <option value={1}>Kampus 1</option>
                  <option value={2}>Kampus 2</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={v2Overwrite}
                  onChange={(e) => setV2Overwrite(e.target.checked)}
                  className="rounded border-white/30 bg-white/10 text-cyan-400 focus:ring-cyan-400"
                />
                <span>
                  Timpa tagihan lama dengan judul &amp; tahun yang sama (kosongkan untuk mode Sinkronkan / Tambah &amp; Perbarui)
                </span>
              </label>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-label="File Excel Template Tagihan Ke-2"
                onChange={(e) => setBillV2File(e.target.files?.[0] || null)}
                className="flex-1 text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
              />
              <button
                type="button"
                disabled={!billV2File || !v2Title.trim() || uploading === 'bills_v2'}
                onClick={() => {
                  if (!billV2File) return;
                  if (v2Overwrite) {
                    setConfirmOverwrite({ type: 'bills_v2', file: billV2File });
                  } else {
                    handleUpload('bills_v2', billV2File);
                  }
                }}
                className="btn-gradient py-2.5 px-5 disabled:opacity-45 text-sm font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                <Upload className="w-4 h-4" />
                {uploading === 'bills_v2'
                  ? 'Mengintegrasikan Data...'
                  : 'Upload & Integrasikan Template Ke-2'}
              </button>
            </div>

            {renderResult(billV2Result)}
          </div>
        ) : (
          <div className="p-3 bg-white/[0.04] border border-white/10 rounded-xl text-xs text-slate-300">
            Import Template Tagihan Ke-2 hanya untuk Bendahara SPP, Pengembangan, atau Super Admin.
          </div>
        )}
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

        {/* Card 2: Generate Tagihan Massal (Template 1) */}
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-white">
              2. Upload Tagihan Massal (Template 1 — Per NISN)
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
                4. Export &amp; Import Pesanan Seragam PPDB (Rinci / Global)
              </h3>
              <p className="text-sm text-slate-300 mt-1">
                Mendukung format rinci maupun format Seragam Global (Nama Siswa, Total Pesanan, Angsuran, Sisa Tagihan) via Excel (.xlsx) maupun .csv.
              </p>
              <div className="mt-4 text-xs text-slate-200 bg-white/[0.04] border border-white/10 rounded-xl p-3 space-y-1">
                <div>
                  Format Global: <span className="font-mono text-cyan-300">nama_siswa, total_pesanan, angsuran, sisa_tagihan</span>
                </div>
                <div>
                  Format Rinci: <span className="font-mono text-blue-300">nisn, nama_seragam, ukuran, jumlah</span>
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile('/api/ppdb/orders/export', 'Pesanan_Seragam_PPDB.xlsx')
                  }
                  className="py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Export (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('ppdb_global')}
                  className="py-2.5 px-3 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 rounded-xl text-xs font-medium text-cyan-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Template Global
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('ppdb_orders')}
                  className="py-2.5 px-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Template Rinci
                </button>
              </div>

              <div className="space-y-3 pt-3 border-t border-white/10">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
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
              ) : confirmOverwrite.type === 'bills_v2' ? (
                <p>
                  Tagihan lama dengan judul{' '}
                  <span className="font-semibold text-white">"{v2Title}"</span> (Tahun {v2Year}) pada pos yang dipilih akan dihapus dan digantikan oleh isi file{' '}
                  <span className="font-mono font-semibold text-cyan-300">{confirmOverwrite.file.name}</span>.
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
