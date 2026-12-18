import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthorizedFile } from '../lib/api';
import type { CampusNumber, PpdbOrder, Student } from '../types/finance';
import { formatRupiah, type RowValidationError } from '../utils/financeRules';
import {
  calculateGlobalUniformTotals,
  parseGlobalUniformPastedText,
} from '../utils/globalUniformRules';

interface GlobalUniformBulkModalProps {
  open: boolean;
  students: Student[];
  existingOrders: PpdbOrder[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

interface EditableRow {
  localId: string;
  studentId: number | null;
  studentName: string;
  className: string;
  campus: CampusNumber;
  totalPesanan: string;
  angsuran: string;
}

function makeEmptyRow(defaultCampus: CampusNumber = 1): EditableRow {
  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    studentId: null,
    studentName: '',
    className: '',
    campus: defaultCampus,
    totalPesanan: '',
    angsuran: '',
  };
}

export const GlobalUniformBulkModal: React.FC<GlobalUniformBulkModalProps> = ({
  open,
  students,
  existingOrders,
  onClose,
  onSaved,
}) => {
  const [activeTab, setActiveTab] = useState<'table' | 'excel'>('table');
  const [defaultCampus, setDefaultCampus] = useState<CampusNumber>(1);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [rows, setRows] = useState<EditableRow[]>([
    makeEmptyRow(1),
    makeEmptyRow(1),
    makeEmptyRow(1),
  ]);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rowErrors, setRowErrors] = useState<RowValidationError[]>([]);
  const [localHint, setLocalHint] = useState('');

  useEffect(() => {
    if (open) {
      setErrorMsg('');
      setRowErrors([]);
      setLocalHint('');
    }
  }, [open]);

  const classOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of students) {
      if (s.className) names.add(s.className);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [students]);

  const orderByStudentId = useMemo(() => {
    return new Map(existingOrders.map((o) => [o.studentId, o]));
  }, [existingOrders]);

  const studentByUpperName = useMemo(() => {
    return new Map(students.map((s) => [s.fullName.trim().toUpperCase(), s]));
  }, [students]);

  const summary = useMemo(() => {
    let validCount = 0;
    let totalPesananSum = 0;
    let angsuranSum = 0;
    let sisaSum = 0;
    let overpaidCount = 0;

    for (const r of rows) {
      const name = r.studentName.trim();
      const total = Math.max(0, Math.round(Number(r.totalPesanan) || 0));
      const angsuran = Math.max(0, Math.round(Number(r.angsuran) || 0));
      if (!name && total === 0 && angsuran === 0) continue;

      validCount += 1;
      totalPesananSum += total;
      angsuranSum += angsuran;
      sisaSum += Math.max(0, total - angsuran);
      if (angsuran > total) overpaidCount += 1;
    }

    return { validCount, totalPesananSum, angsuranSum, sisaSum, overpaidCount };
  }, [rows]);

  if (!open) return null;

  function handleLoadStudentsByClass() {
    setErrorMsg('');
    setRowErrors([]);
    const filtered = students.filter(
      (s) =>
        s.status === 'aktif' &&
        (selectedClassFilter === 'ALL' || s.className === selectedClassFilter)
    );
    if (filtered.length === 0) {
      setLocalHint('Tidak ada siswa aktif pada filter kelas yang dipilih.');
      return;
    }

    const mapped: EditableRow[] = filtered.map((s) => {
      const existing = orderByStudentId.get(s.id);
      return {
        localId: `st-${s.id}`,
        studentId: s.id,
        studentName: s.fullName,
        className: s.className || '',
        campus: s.campus,
        totalPesanan: existing ? String(existing.netBillAmount) : '',
        angsuran: existing && existing.paidAmount > 0 ? String(existing.paidAmount) : '',
      };
    });
    setRows(mapped);
    setLocalHint(
      `${mapped.length} siswa dimuat. Silakan isi/ubah Total Pesanan & Angsuran — Sisa Tagihan terhitung otomatis.`
    );
  }

  function handleAddRow() {
    setRows((prev) => [...prev, makeEmptyRow(defaultCampus)]);
  }

  function handleUpdateRow(localId: string, patch: Partial<EditableRow>) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        const next = { ...row, ...patch };
        if (patch.studentName !== undefined) {
          const matched = studentByUpperName.get(patch.studentName.trim().toUpperCase());
          if (matched) {
            next.studentId = matched.id;
            if (!next.className) next.className = matched.className || '';
            next.campus = matched.campus;
          } else {
            next.studentId = null;
          }
        }
        return next;
      })
    );
  }

  function handleRemoveRow(localId: string) {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow(defaultCampus)] : prev.filter((r) => r.localId !== localId)));
  }

  function handleApplyPaste() {
    setErrorMsg('');
    setRowErrors([]);
    const parsed = parseGlobalUniformPastedText(pasteText);
    if (parsed.errors.length > 0) {
      setErrorMsg(`Ditemukan ${parsed.errors.length} baris tempelan yang formatnya belum sesuai.`);
      setRowErrors(parsed.errors);
      return;
    }
    if (parsed.rows.length === 0) {
      setErrorMsg('Belum ada data valid yang ditempel. Contoh: Budi Santoso [Tab] 1400000 [Tab] 500000');
      return;
    }

    const nextRows: EditableRow[] = parsed.rows.map((p, idx) => {
      const matched = studentByUpperName.get(p.studentName.trim().toUpperCase());
      return {
        localId: `paste-${Date.now()}-${idx}`,
        studentId: matched?.id ?? null,
        studentName: p.studentName,
        className: p.className || matched?.className || '',
        campus: p.campus || matched?.campus || defaultCampus,
        totalPesanan: String(p.totalPesanan),
        angsuran: p.angsuran > 0 ? String(p.angsuran) : '0',
      };
    });

    setRows(nextRows);
    setShowPasteBox(false);
    setPasteText('');
    setLocalHint(`${nextRows.length} baris berhasil dimasukkan dari clipboard. Periksa Sisa Tagihan lalu klik Simpan.`);
  }

  async function handleSubmitTable(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setRowErrors([]);

    const payloadRows = rows.map((r, idx) => ({
      rowNumber: idx + 1,
      studentId: r.studentId,
      studentName: r.studentName.trim(),
      className: r.className.trim(),
      campus: r.campus,
      totalPesanan: Math.round(Number(r.totalPesanan) || 0),
      angsuran: Math.round(Number(r.angsuran) || 0),
    }));

    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/ppdb/orders/global-bulk', {
        method: 'POST',
        body: JSON.stringify({
          rows: payloadRows,
          defaultCampus,
          defaultClassName: selectedClassFilter !== 'ALL' ? selectedClassFilter : undefined,
        }),
      });
      onSaved(res.message);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const d = err.data as { message?: string; error?: string; errors?: RowValidationError[] };
        setErrorMsg(d.message || d.error || err.message);
        setRowErrors(d.errors || []);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan input masal seragam global.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitExcel() {
    if (!excelFile) return;
    setErrorMsg('');
    setRowErrors([]);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', excelFile);
      formData.append('defaultCampus', String(defaultCampus));
      const res = await apiRequest<{ ok: boolean; message: string }>(
        '/api/ppdb/orders/global-import',
        {
          method: 'POST',
          body: formData,
        }
      );
      setExcelFile(null);
      onSaved(res.message);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const d = err.data as { message?: string; error?: string; errors?: RowValidationError[] };
        setErrorMsg(d.message || d.error || err.message);
        setRowErrors(d.errors || []);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah file Seragam Global.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    'px-2.5 py-1.5 text-xs bg-white/[0.06] border border-white/15 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400';

  const activeTheme =
    typeof document !== 'undefined'
      ? document.querySelector('[data-theme]')?.getAttribute('data-theme') || undefined
      : undefined;

  return createPortal(
    <div
      data-theme={activeTheme}
      className="fixed inset-0 z-[70] bg-[#090e1a]/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Input Masal Tagihan Seragam Global"
    >
      <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-cyan-400/30 shadow-[0_25px_60px_-12px_rgba(0,0,0,0.75)] w-full max-w-5xl max-h-[90dvh] flex flex-col text-slate-100 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Input Masal Tagihan Seragam Global
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Format ringkas:{' '}
              <span className="font-semibold text-cyan-300">
                Nama Siswa · Total Pesanan · Angsuran · Sisa Tagihan
              </span>{' '}
              (terhitung otomatis &amp; langsung masuk ke modul PPDB, Dashboard, dan Laporan).
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup modal input masal seragam global"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 border-b border-white/10 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('table');
              setErrorMsg('');
              setRowErrors([]);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
              activeTab === 'table'
                ? 'border-cyan-400 text-cyan-300 bg-white/[0.05]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Input Tabel Masal
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('excel');
              setErrorMsg('');
              setRowErrors([]);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
              activeTab === 'excel'
                ? 'border-cyan-400 text-cyan-300 bg-white/[0.05]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Upload Excel / CSV Global
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {localHint && (
            <div className="p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-xs text-cyan-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{localHint}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200 space-y-2">
              <div className="flex items-start gap-2 font-medium">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {rowErrors.length > 0 && (
                <div className="bg-white/[0.06] border border-rose-400/25 rounded-lg overflow-hidden">
                  <table className="w-full text-[11px] text-slate-200">
                    <thead className="bg-rose-500/15 text-rose-200">
                      <tr>
                        <th className="text-left px-2.5 py-1">Baris</th>
                        <th className="text-left px-2.5 py-1">Kolom</th>
                        <th className="text-left px-2.5 py-1">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {rowErrors.map((er, i) => (
                        <tr key={i}>
                          <td className="px-2.5 py-1 font-mono">Baris {er.rowNumber}</td>
                          <td className="px-2.5 py-1 font-mono">{er.field}</td>
                          <td className="px-2.5 py-1">{er.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'table' ? (
            <form id="global-uniform-bulk-form" onSubmit={handleSubmitTable} className="space-y-4">
              {/* Quick Tools Toolbar */}
              <div className="flex flex-wrap items-end justify-between gap-3 p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label
                      htmlFor="global-class-filter"
                      className="block text-[11px] font-medium text-slate-300 mb-1"
                    >
                      Pilih Kelas (Muat Siswa)
                    </label>
                    <select
                      id="global-class-filter"
                      value={selectedClassFilter}
                      onChange={(e) => setSelectedClassFilter(e.target.value)}
                      className={inputClass}
                    >
                      <option value="ALL">Semua Siswa Aktif</option>
                      {classOptions.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadStudentsByClass}
                    className="px-3 py-1.5 text-xs font-medium bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Muat Siswa
                  </button>
                  <div>
                    <label
                      htmlFor="global-default-campus"
                      className="block text-[11px] font-medium text-slate-300 mb-1"
                    >
                      Kampus Default Siswa Baru
                    </label>
                    <select
                      id="global-default-campus"
                      value={defaultCampus}
                      onChange={(e) =>
                        setDefaultCampus(Number(e.target.value) === 2 ? 2 : 1)
                      }
                      className={inputClass}
                    >
                      <option value={1}>Kampus 1</option>
                      <option value={2}>Kampus 2</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPasteBox((v) => !v)}
                    className="px-3 py-1.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-100 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Tempel dari Excel
                  </button>
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Baris
                  </button>
                </div>
              </div>

              {showPasteBox && (
                <div className="p-3.5 rounded-xl bg-white/[0.05] border border-cyan-400/30 space-y-2.5">
                  <label
                    htmlFor="global-paste-textarea"
                    className="block text-xs font-medium text-cyan-200"
                  >
                    Tempel baris dari Excel / Google Sheets (format: Nama Siswa [Tab] Total Pesanan [Tab] Angsuran, atau sertakan header):
                  </label>
                  <textarea
                    id="global-paste-textarea"
                    rows={4}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`Contoh:\nRAAFI DHIA PRATAMA\t1425000\t600000\nDIPA SAPUTRA PRATAMA\t1380000\t1380000`}
                    className="w-full p-2.5 text-xs font-mono bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasteBox(false)}
                      className="px-3 py-1.5 text-xs bg-white/[0.06] text-slate-300 rounded-lg cursor-pointer"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyPaste}
                      className="btn-gradient px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Terapkan ke Tabel
                    </button>
                  </div>
                </div>
              )}

              <datalist id="global-students-datalist">
                {students.map((s) => (
                  <option key={s.id} value={s.fullName}>
                    {s.className} · Kampus {s.campus}
                  </option>
                ))}
              </datalist>

              {/* Editable Bulk Table */}
              <div className="overflow-x-auto rounded-xl border border-white/15 bg-white/[0.02]">
                <table className="w-full text-xs">
                  <thead className="bg-white/[0.06] border-b border-white/10 text-slate-300">
                    <tr>
                      <th className="px-2.5 py-2.5 text-center w-10">No</th>
                      <th className="px-2.5 py-2.5 text-left min-w-[200px]">Nama Siswa</th>
                      <th className="px-2.5 py-2.5 text-left min-w-[110px]">Kelas</th>
                      <th className="px-2.5 py-2.5 text-right min-w-[140px]">Total Pesanan (Rp)</th>
                      <th className="px-2.5 py-2.5 text-right min-w-[140px]">Angsuran (Rp)</th>
                      <th className="px-2.5 py-2.5 text-right min-w-[130px]">Sisa Tagihan</th>
                      <th className="px-2.5 py-2.5 text-center min-w-[100px]">Status</th>
                      <th className="px-2.5 py-2.5 text-center w-12">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {rows.map((row, idx) => {
                      const totalNum = Math.max(0, Math.round(Number(row.totalPesanan) || 0));
                      const angsuranNum = Math.max(0, Math.round(Number(row.angsuran) || 0));
                      const isOverpaid = totalNum > 0 && angsuranNum > totalNum;
                      const calc = calculateGlobalUniformTotals(totalNum, angsuranNum);

                      return (
                        <tr key={row.localId} className="hover:bg-white/[0.03]">
                          <td className="px-2.5 py-2 text-center font-mono text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="text"
                              list="global-students-datalist"
                              aria-label={`Nama Siswa baris ${idx + 1}`}
                              value={row.studentName}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, { studentName: e.target.value })
                              }
                              placeholder="Ketik / pilih nama siswa"
                              className={`${inputClass} w-full`}
                            />
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="text"
                              aria-label={`Kelas baris ${idx + 1}`}
                              value={row.className}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, { className: e.target.value })
                              }
                              placeholder="X TKJ"
                              className={`${inputClass} w-full`}
                            />
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              aria-label={`Total Pesanan baris ${idx + 1}`}
                              value={row.totalPesanan}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, { totalPesanan: e.target.value })
                              }
                              placeholder="0"
                              className={`${inputClass} w-full text-right font-mono tabular-nums`}
                            />
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              aria-label={`Angsuran baris ${idx + 1}`}
                              value={row.angsuran}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, { angsuran: e.target.value })
                              }
                              placeholder="0"
                              className={`${inputClass} w-full text-right font-mono tabular-nums`}
                            />
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-mono tabular-nums font-semibold ${
                              isOverpaid
                                ? 'text-rose-400'
                                : totalNum === 0
                                  ? 'text-slate-400'
                                  : calc.sisaTagihan === 0
                                    ? 'text-emerald-400'
                                    : 'text-amber-300'
                            }`}
                          >
                            {totalNum > 0 ? formatRupiah(calc.sisaTagihan) : '-'}
                          </td>
                          <td className="px-2.5 py-2 text-center font-semibold whitespace-nowrap">
                            {isOverpaid ? (
                              <span className="text-rose-400">Angsuran &gt; Total</span>
                            ) : totalNum === 0 ? (
                              <span className="text-slate-500">-</span>
                            ) : calc.status === 'lunas' ? (
                              <span className="text-emerald-400">LUNAS</span>
                            ) : calc.status === 'cicilan' ? (
                              <span className="text-amber-300">Cicilan</span>
                            ) : (
                              <span className="text-rose-400">Belum Lunas</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center">
                            <button
                              type="button"
                              aria-label={`Hapus baris ${idx + 1}`}
                              onClick={() => handleRemoveRow(row.localId)}
                              className="p-1 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                <div>
                  <span className="block text-[11px] text-slate-400">Baris Terisi</span>
                  <span className="font-bold text-white tabular-nums">
                    {summary.validCount} siswa
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Total Pesanan</span>
                  <span className="font-bold text-white font-mono tabular-nums">
                    {formatRupiah(summary.totalPesananSum)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Total Angsuran</span>
                  <span className="font-bold text-emerald-400 font-mono tabular-nums">
                    {formatRupiah(summary.angsuranSum)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Total Sisa Tagihan</span>
                  <span className="font-bold text-amber-300 font-mono tabular-nums">
                    {formatRupiah(summary.sisaSum)}
                  </span>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Format Preview */}
              <div className="overflow-x-auto rounded-xl border border-white/15 bg-white/[0.03]">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-cyan-500/15 text-cyan-200 border-b border-white/15">
                    <tr>
                      <th className="px-3 py-2 text-center">No</th>
                      <th className="px-3 py-2 text-left">Nama Siswa</th>
                      <th className="px-3 py-2 text-left">Kelas</th>
                      <th className="px-3 py-2 text-right">Total Pesanan</th>
                      <th className="px-3 py-2 text-right">Angsuran</th>
                      <th className="px-3 py-2 text-right">Sisa Tagihan</th>
                      <th className="px-3 py-2 text-center">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-slate-200">
                    <tr>
                      <td className="px-3 py-1.5 text-center">1</td>
                      <td className="px-3 py-1.5 font-medium">RAAFI DHIA PRATAMA</td>
                      <td className="px-3 py-1.5">X TKJ</td>
                      <td className="px-3 py-1.5 text-right font-mono">Rp1.425.000</td>
                      <td className="px-3 py-1.5 text-right font-mono text-emerald-300">Rp600.000</td>
                      <td className="px-3 py-1.5 text-right font-mono text-amber-300">Rp825.000</td>
                      <td className="px-3 py-1.5 text-center">Cicilan</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-1.5 text-center">2</td>
                      <td className="px-3 py-1.5 font-medium">DIPA SAPUTRA PRATAMA</td>
                      <td className="px-3 py-1.5">X TSM</td>
                      <td className="px-3 py-1.5 text-right font-mono">Rp1.380.000</td>
                      <td className="px-3 py-1.5 text-right font-mono text-emerald-300">Rp1.380.000</td>
                      <td className="px-3 py-1.5 text-right font-mono">Rp0</td>
                      <td className="px-3 py-1.5 text-center font-semibold text-emerald-300">LUNAS</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      1. Download Template Excel Seragam Global
                    </h4>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Sudah terisi daftar siswa aktif beserta rumus otomatis kolom Sisa Tagihan dan Keterangan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthorizedFile(
                        '/api/ppdb/orders/global-template',
                        'Template_Seragam_Global.xlsx'
                      )
                    }
                    className="shrink-0 px-3.5 py-2 text-xs font-semibold text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Download Template Global (.xlsx)
                  </button>
                </div>

                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">
                      2. Unggah File Excel / CSV Seragam Global
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="excel-global-campus" className="text-xs text-slate-300">
                        Kampus Default:
                      </label>
                      <select
                        id="excel-global-campus"
                        value={defaultCampus}
                        onChange={(e) =>
                          setDefaultCampus(Number(e.target.value) === 2 ? 2 : 1)
                        }
                        className={inputClass}
                      >
                        <option value={1}>Kampus 1</option>
                        <option value={2}>Kampus 2</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      aria-label="Upload File Excel atau CSV Seragam Global"
                      onChange={(e) => setExcelFile(e.target.files?.[0] || null)}
                      className="flex-1 text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
                    />
                    <button
                      type="button"
                      disabled={!excelFile || submitting}
                      onClick={handleSubmitExcel}
                      className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      {submitting ? 'Mengimpor...' : 'Upload & Simpan Masal'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-white/10 bg-white/[0.02] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <span className="text-[11px] text-slate-400 hidden sm:inline">
            Seluruh tagihan seragam global otomatis tercatat ke PPDB, Data Siswa, Dashboard &amp; Laporan.
          </span>
          <div className="flex items-center justify-end gap-2 w-full sm:w-auto sm:ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl cursor-pointer whitespace-nowrap"
            >
              Batal
            </button>
            {activeTab === 'table' && (
              <button
                type="submit"
                form="global-uniform-bulk-form"
                disabled={submitting || summary.validCount === 0 || summary.overpaidCount > 0}
                className="btn-gradient px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl disabled:opacity-45 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap flex-1 sm:flex-initial"
              >
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">{submitting ? 'Menyimpan...' : 'Simpan Masal'}</span>
                <span className="hidden sm:inline">
                  {submitting ? 'Menyimpan...' : 'Simpan Tagihan Seragam Global'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
