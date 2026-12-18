import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Layers,
  Pencil,
  Plus,
  Receipt,
  Shirt,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthorizedFile } from '../lib/api';
import type {
  PpdbOrder,
  PpdbOrderItemInput,
  Student,
  UniformItem,
} from '../types/finance';
import { calculatePpdbTotals, formatRupiah, type RowValidationError } from '../utils/financeRules';
import { GlobalUniformBulkModal } from './GlobalUniformBulkModal';

interface PpdbViewProps {
  isAdmin?: boolean;
}

export const PpdbView: React.FC<PpdbViewProps> = ({ isAdmin = false }) => {
  const [orders, setOrders] = useState<PpdbOrder[]>([]);
  const [uniforms, setUniforms] = useState<UniformItem[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Order Builder State
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<number>(0);
  const [orderItems, setOrderItems] = useState<PpdbOrderItemInput[]>([]);
  const [scholarshipName, setScholarshipName] = useState('');
  const [scholarshipAmount, setScholarshipAmount] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);

  // Payment Modal State
  const [payTarget, setPayTarget] = useState<PpdbOrder | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState('Tunai');
  const [payNotes, setPayNotes] = useState('');

  // New & Edit Uniform Catalog Item
  const [newUniformName, setNewUniformName] = useState('');
  const [newUniformPrice, setNewUniformPrice] = useState<number>(0);
  const [showCatalog, setShowCatalog] = useState(false);
  const [editingUniformId, setEditingUniformId] = useState<number | null>(null);
  const [editUniformName, setEditUniformName] = useState('');
  const [editUniformPrice, setEditUniformPrice] = useState<number>(0);
  const [editUniformSizes, setEditUniformSizes] = useState('');
  const [confirmDeleteUniformId, setConfirmDeleteUniformId] = useState<number | null>(null);
  const [savingUniform, setSavingUniform] = useState(false);

  // Excel Import/Export State
  const [showOrderExcel, setShowOrderExcel] = useState(false);
  const [showGlobalBulkModal, setShowGlobalBulkModal] = useState(false);
  const [orderImportFile, setOrderImportFile] = useState<File | null>(null);
  const [importingKind, setImportingKind] = useState<'catalog' | 'orders' | null>(null);
  const [importErrors, setImportErrors] = useState<RowValidationError[]>([]);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<number | null>(null);
  const catalogFileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleAdminDeleteOrder(order: PpdbOrder) {
    setError('');
    try {
      await apiRequest(`/api/admin/ppdb-orders/${order.id}`, { method: 'DELETE' });
      setConfirmDeleteOrderId(null);
      setNotice(`Tagihan PPDB milik ${order.studentName} berhasil dihapus.`);
      await loadAll();
    } catch (err) {
      setConfirmDeleteOrderId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus tagihan PPDB.');
    }
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [oRes, uRes, sRes] = await Promise.all([
        apiRequest<{ orders: PpdbOrder[] }>('/api/ppdb/orders'),
        apiRequest<{ uniforms: UniformItem[] }>('/api/ppdb/uniforms'),
        apiRequest<{ students: Student[] }>('/api/admin/students'),
      ]);
      setOrders(oRes.orders);
      setUniforms(uRes.uniforms);
      setStudents(sRes.students);
      if (sRes.students.length > 0 && selectedStudentId === 0) {
        setSelectedStudentId(sRes.students[0].id);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data PPDB.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewOrderModal(existing?: PpdbOrder) {
    if (existing) {
      setSelectedStudentId(existing.studentId);
      setOrderItems(existing.items.map((i) => ({ ...i })));
      setScholarshipName(existing.scholarshipName);
      setScholarshipAmount(existing.scholarshipAmount);
      setOrderNotes(existing.notes);
    } else {
      const firstU = uniforms[0];
      setOrderItems(
        firstU
          ? [
              {
                uniformItemId: firstU.id,
                uniformName: firstU.name,
                size: firstU.availableSizes[0] || 'L',
                quantity: 1,
                unitPrice: firstU.unitPrice,
              },
            ]
          : []
      );
      setScholarshipName('');
      setScholarshipAmount(0);
      setOrderNotes('');
    }
    setShowOrderModal(true);
  }

  function addUniformRow() {
    if (uniforms.length === 0) return;
    const u = uniforms[0];
    setOrderItems((prev) => [
      ...prev,
      {
        uniformItemId: u.id,
        uniformName: u.name,
        size: u.availableSizes[0] || 'L',
        quantity: 1,
        unitPrice: u.unitPrice,
      },
    ]);
  }

  function updateOrderRow(idx: number, patch: Partial<PpdbOrderItemInput>) {
    setOrderItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (patch.uniformItemId !== undefined) {
          const found = uniforms.find((u) => u.id === patch.uniformItemId);
          if (found) {
            return {
              ...row,
              uniformItemId: found.id,
              uniformName: found.name,
              unitPrice: found.unitPrice,
              size: found.availableSizes.includes(row.size)
                ? row.size
                : found.availableSizes[0] || 'L',
            };
          }
        }
        return { ...row, ...patch };
      })
    );
  }

  async function handleSaveOrder(e: React.FormEvent) {
    e.preventDefault();
    setSavingOrder(true);
    setError('');
    try {
      await apiRequest('/api/ppdb/orders', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudentId,
          items: orderItems,
          scholarshipName,
          scholarshipAmount,
          notes: orderNotes,
        }),
      });
      setShowOrderModal(false);
      setNotice('Pesanan seragam & potongan beasiswa PPDB berhasil disimpan.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pesanan PPDB.');
    } finally {
      setSavingOrder(false);
    }
  }

  async function handlePayOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    try {
      const res = await apiRequest<{ receiptNo: string }>(`/api/ppdb/orders/${payTarget.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: payAmount,
          paymentMethod: payMethod,
          notes: payNotes,
        }),
      });
      setNotice(`Pembayaran PPDB berhasil dicatat (${res.receiptNo}).`);
      setPayTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.');
    }
  }

  async function handleAddUniform(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/ppdb/uniforms', {
        method: 'POST',
        body: JSON.stringify({
          name: newUniformName,
          unitPrice: newUniformPrice,
          availableSizes: ['S', 'M', 'L', 'XL', 'XXL'],
        }),
      });
      setNewUniformName('');
      setNewUniformPrice(0);
      setNotice('Item seragam baru ditambahkan ke katalog.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah item seragam.');
    }
  }

  function startEditUniform(u: UniformItem) {
    setConfirmDeleteUniformId(null);
    setEditingUniformId(u.id);
    setEditUniformName(u.name);
    setEditUniformPrice(u.unitPrice);
    setEditUniformSizes(u.availableSizes.join(', '));
    setError('');
  }

  async function handleSaveUniformEdit(id: number) {
    setError('');
    const parsedSizes = editUniformSizes
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    setSavingUniform(true);
    try {
      await apiRequest(`/api/ppdb/uniforms/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editUniformName,
          unitPrice: editUniformPrice,
          availableSizes: parsedSizes.length > 0 ? parsedSizes : undefined,
        }),
      });
      setEditingUniformId(null);
      setNotice('Data item seragam di katalog berhasil diperbarui.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah item seragam.');
    } finally {
      setSavingUniform(false);
    }
  }

  async function handleDeleteUniform(id: number) {
    setError('');
    setSavingUniform(true);
    try {
      await apiRequest(`/api/ppdb/uniforms/${id}`, { method: 'DELETE' });
      setConfirmDeleteUniformId(null);
      setNotice('Item seragam berhasil dihapus dari katalog.');
      await loadAll();
    } catch (err) {
      setConfirmDeleteUniformId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus item seragam.');
    } finally {
      setSavingUniform(false);
    }
  }

  async function handleImportCatalogFile(file: File | null) {
    if (!file) return;
    setError('');
    setNotice('');
    setImportErrors([]);
    setImportingKind('catalog');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{ message: string }>('/api/ppdb/uniforms/import', {
        method: 'POST',
        body: formData,
      });
      setNotice(res.message);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const d = err.data as { message?: string; errors?: RowValidationError[] };
        setError(d.message || err.message);
        setImportErrors(d.errors || []);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengimpor katalog seragam.');
      }
    } finally {
      setImportingKind(null);
      if (catalogFileInputRef.current) catalogFileInputRef.current.value = '';
    }
  }

  async function handleImportOrdersFile() {
    if (!orderImportFile) return;
    setError('');
    setNotice('');
    setImportErrors([]);
    setImportingKind('orders');
    try {
      const formData = new FormData();
      formData.append('file', orderImportFile);
      const res = await apiRequest<{ message: string }>('/api/ppdb/orders/import', {
        method: 'POST',
        body: formData,
      });
      setNotice(res.message);
      setOrderImportFile(null);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const d = err.data as { message?: string; errors?: RowValidationError[] };
        setError(d.message || err.message);
        setImportErrors(d.errors || []);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengimpor pesanan seragam.');
      }
    } finally {
      setImportingKind(null);
    }
  }

  const liveTotals = calculatePpdbTotals(orderItems, scholarshipAmount);

  const inputClass =
    'px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1]';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-white">Modul PPDB: Seragam &amp; Beasiswa</h2>
          <p className="text-sm text-slate-300 mt-0.5">
            Kelola pesanan paket seragam siswa baru beserta ukuran dan potongan beasiswa PPDB.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCatalog((v) => !v)}
            className="px-3 py-2 text-xs font-medium text-slate-100 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl whitespace-nowrap transition-colors cursor-pointer"
          >
            <Shirt className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
            Katalog Seragam ({uniforms.length})
          </button>
          <button
            type="button"
            onClick={() => setShowOrderExcel((v) => !v)}
            className="px-3 py-2 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl whitespace-nowrap transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
            Export / Import Pesanan
          </button>
          <button
            type="button"
            onClick={() => setShowGlobalBulkModal(true)}
            className="px-3 py-2 text-xs font-semibold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 rounded-xl whitespace-nowrap transition-colors cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
            Input Masal Seragam Global
          </button>
          <button
            type="button"
            onClick={() => openNewOrderModal()}
            className="btn-gradient px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
            Buat Pesanan PPDB
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-500/15 border border-emerald-400/30 rounded-xl text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 bg-rose-500/15 border border-rose-400/30 rounded-xl text-sm text-rose-200 space-y-2">
          <div>{error}</div>
          {importErrors.length > 0 && (
            <div className="bg-[#0f172a]/80 border border-rose-400/25 rounded-xl overflow-hidden">
              <table className="w-full text-xs text-slate-200">
                <thead className="bg-rose-500/15 text-rose-200">
                  <tr>
                    <th className="text-left px-3 py-1.5">Baris Excel</th>
                    <th className="text-left px-3 py-1.5">Kolom</th>
                    <th className="text-left px-3 py-1.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {importErrors.map((er, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-1.5 font-mono">Baris {er.rowNumber}</td>
                      <td className="px-3 py-1.5 font-mono">{er.field}</td>
                      <td className="px-3 py-1.5">{er.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showOrderExcel && (
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Export &amp; Import Pesanan Seragam PPDB (Excel / CSV)
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Mendukung format rinci (<span className="font-mono text-blue-300">nisn, nama_seragam, ukuran, jumlah</span>) maupun format global (<span className="font-mono text-cyan-300">nama_siswa, total_pesanan, angsuran, sisa_tagihan</span>).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/ppdb/orders/export', 'Pesanan_Seragam_PPDB.xlsx')
                }
                className="px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Pesanan (.xlsx)
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/ppdb/orders/global-template', 'Template_Seragam_Global.xlsx')
                }
                className="px-3 py-1.5 text-xs font-medium text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template Global (.xlsx)
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/ppdb/orders/template', 'Template_Pesanan_Seragam.xlsx')
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template Rinci
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-3 border-t border-white/10">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              aria-label="Upload File Excel Pesanan Seragam"
              onChange={(e) => setOrderImportFile(e.target.files?.[0] || null)}
              className="block flex-1 text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/[0.08] file:text-white hover:file:bg-white/[0.15]"
            />
            <button
              type="button"
              disabled={!orderImportFile || importingKind === 'orders'}
              onClick={handleImportOrdersFile}
              className="btn-gradient px-4 py-2 text-xs font-medium rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {importingKind === 'orders' ? 'Memvalidasi & Mengimpor...' : 'Upload & Import Pesanan'}
            </button>
          </div>
        </div>
      )}

      {showCatalog && (
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">Daftar Harga Item Seragam</h3>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={catalogFileInputRef}
                type="file"
                accept=".xlsx,.xls"
                aria-label="Upload File Excel Katalog Seragam"
                onChange={(e) => handleImportCatalogFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/ppdb/uniforms/export', 'Katalog_Seragam.xlsx')
                }
                className="px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Katalog (.xlsx)
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/ppdb/uniforms/template', 'Template_Katalog_Seragam.xlsx')
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template Katalog
              </button>
              <button
                type="button"
                disabled={importingKind === 'catalog'}
                onClick={() => catalogFileInputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-medium text-blue-200 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-400/30 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importingKind === 'catalog' ? 'Mengimpor...' : 'Import Excel Katalog'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
            {uniforms.map((u) => {
              const isEditing = editingUniformId === u.id;
              const isConfirmingDelete = confirmDeleteUniformId === u.id;
              return (
                <div key={u.id} className="p-3.5 border border-white/12 rounded-xl bg-white/[0.04] flex flex-col justify-between gap-2.5">
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Nama Item
                        </label>
                        <input
                          type="text"
                          value={editUniformName}
                          onChange={(e) => setEditUniformName(e.target.value)}
                          className={`${inputClass} w-full`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Harga Satuan (Rp)
                        </label>
                        <input
                          type="number"
                          min={1000}
                          value={editUniformPrice || ''}
                          onChange={(e) => setEditUniformPrice(Number(e.target.value))}
                          className={`${inputClass} w-full font-mono`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Ukuran (pisahkan koma)
                        </label>
                        <input
                          type="text"
                          value={editUniformSizes}
                          onChange={(e) => setEditUniformSizes(e.target.value)}
                          placeholder="S, M, L, XL, XXL"
                          className={`${inputClass} w-full`}
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingUniformId(null)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={savingUniform}
                          onClick={() => handleSaveUniformEdit(u.id)}
                          className="btn-gradient px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Simpan
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm text-white">{u.name}</div>
                          <div className="text-sm font-mono tabular-nums text-blue-300 mt-1">
                            {formatRupiah(u.unitPrice)}
                          </div>
                          <div className="text-xs text-slate-400 mt-1">
                            Ukuran: {u.availableSizes.join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditUniform(u)}
                            title={`Edit ${u.name}`}
                            aria-label={`Edit ${u.name}`}
                            className="p-1.5 text-slate-300 hover:text-blue-300 hover:bg-blue-500/15 rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteUniformId(isConfirmingDelete ? null : u.id)
                            }
                            title={`Hapus ${u.name}`}
                            aria-label={`Hapus ${u.name}`}
                            className="p-1.5 text-slate-300 hover:text-rose-300 hover:bg-rose-500/15 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isConfirmingDelete && (
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-rose-200">Hapus item ini?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUniformId(null)}
                              className="px-2 py-1 text-[11px] text-slate-300 bg-white/[0.06] hover:bg-white/[0.12] rounded-md cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={savingUniform}
                              onClick={() => handleDeleteUniform(u.id)}
                              className="px-2.5 py-1 text-[11px] font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-md cursor-pointer disabled:opacity-60"
                            >
                              Ya, Hapus
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <form onSubmit={handleAddUniform} className="flex flex-wrap items-end gap-3 pt-3 border-t border-white/10">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Nama Item Seragam Baru
              </label>
              <input
                type="text"
                value={newUniformName}
                onChange={(e) => setNewUniformName(e.target.value)}
                required
                placeholder="Misal: Rompi Jurusan"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Harga Satuan (Rp)</label>
              <input
                type="number"
                min={1000}
                value={newUniformPrice || ''}
                onChange={(e) => setNewUniformPrice(Number(e.target.value))}
                required
                className={`${inputClass} w-40 font-mono`}
              />
            </div>
            <button
              type="submit"
              className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
            >
              Tambah Item
            </button>
          </form>
        </div>
      )}

      {/* Orders Table */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-3">Siswa / NISN</th>
                <th className="text-left font-semibold px-4 py-3">Rincian Seragam</th>
                <th className="text-right font-semibold px-4 py-3">Total Seragam</th>
                <th className="text-right font-semibold px-4 py-3">Beasiswa</th>
                <th className="text-right font-semibold px-4 py-3">Tagihan Netto</th>
                <th className="text-right font-semibold px-4 py-3">Terbayar</th>
                <th className="text-right font-semibold px-4 py-3">Sisa</th>
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    Memuat data pesanan PPDB...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    Belum ada pesanan seragam PPDB.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr key={order.id} className="hover:bg-white/[0.04] align-top transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{order.studentName}</div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        {order.studentNisn} · {order.className} · Kampus {order.campus}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-200 space-y-0.5">
                      {order.items.map((it, idx) => (
                        <div key={idx}>
                          {it.uniformName} ({it.size}) × {it.quantity}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                      {formatRupiah(order.totalUniformAmount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono tabular-nums text-amber-400">
                        {order.scholarshipAmount > 0
                          ? `-${formatRupiah(order.scholarshipAmount)}`
                          : 'Rp 0'}
                      </div>
                      {order.scholarshipName && (
                        <div className="text-xs text-slate-400">{order.scholarshipName}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-white">
                      {formatRupiah(order.netBillAmount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-400">
                      {formatRupiah(order.paidAmount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-400 font-medium">
                      {formatRupiah(order.remainingAmount)}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                      {order.status === 'lunas' ? (
                        <span className="text-emerald-400">Lunas</span>
                      ) : order.status === 'cicilan' ? (
                        <span className="text-amber-400">Cicilan</span>
                      ) : (
                        <span className="text-rose-400">Belum Lunas</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openNewOrderModal(order)}
                          className="text-xs font-medium text-blue-300 hover:text-blue-200 underline cursor-pointer"
                        >
                          Ubah
                        </button>
                        {order.remainingAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayTarget(order);
                              setPayAmount(order.remainingAmount);
                              setPayNotes('');
                            }}
                            className="btn-gradient px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer"
                          >
                            <Receipt className="w-3 h-3 inline mr-1 -mt-0.5" />
                            Bayar
                          </button>
                        )}
                        {isAdmin && (
                          confirmDeleteOrderId === order.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleAdminDeleteOrder(order)}
                                className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                              >
                                Batal
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Hapus tagihan PPDB ${order.studentName}`}
                              title="Hapus Tagihan PPDB (Khusus Admin)"
                              onClick={() => setConfirmDeleteOrderId(order.id)}
                              className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Form Order Seragam & Beasiswa */}
      {showOrderModal && (
        <div className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 text-slate-100">
            <h3 className="text-lg font-bold text-white mb-4">
              Form Pesanan Seragam & Beasiswa PPDB
            </h3>
            <form onSubmit={handleSaveOrder} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">
                  Pilih Siswa
                </label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                  className={`w-full ${inputClass}`}
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.nisn}) — {s.className} · Kampus {s.campus}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-200">Daftar Item Seragam</span>
                  <button
                    type="button"
                    onClick={addUniformRow}
                    className="text-xs font-medium text-blue-300 hover:text-blue-200 underline cursor-pointer"
                  >
                    + Tambah Item Seragam
                  </button>
                </div>

                {orderItems.map((item, idx) => {
                  const catalog = uniforms.find((u) => u.id === item.uniformItemId);
                  const sizes = catalog?.availableSizes || ['S', 'M', 'L', 'XL', 'XXL'];
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center p-2.5 bg-white/[0.04] border border-white/10 rounded-xl"
                    >
                      <div className="col-span-5">
                        <select
                          aria-label={`Item Seragam ${idx + 1}`}
                          value={item.uniformItemId}
                          onChange={(e) =>
                            updateOrderRow(idx, { uniformItemId: Number(e.target.value) })
                          }
                          className="w-full px-2 py-1.5 text-xs border border-white/15 rounded-lg bg-[#0f172a] text-white"
                        >
                          {uniforms.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({formatRupiah(u.unitPrice)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-3">
                        <select
                          aria-label={`Ukuran ${idx + 1}`}
                          value={item.size}
                          onChange={(e) => updateOrderRow(idx, { size: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs border border-white/15 rounded-lg bg-[#0f172a] text-white"
                        >
                          {sizes.map((sz) => (
                            <option key={sz} value={sz}>
                              Ukuran {sz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min={1}
                          aria-label={`Jumlah ${idx + 1}`}
                          value={item.quantity}
                          onChange={(e) =>
                            updateOrderRow(idx, { quantity: Math.max(1, Number(e.target.value)) })
                          }
                          className="w-full px-2 py-1.5 text-xs border border-white/15 rounded-lg bg-[#0f172a] text-white font-mono"
                        />
                      </div>
                      <div className="col-span-2 flex items-center justify-end gap-1">
                        <span className="text-xs font-mono tabular-nums text-slate-200">
                          {formatRupiah(item.quantity * item.unitPrice)}
                        </span>
                        {orderItems.length > 1 && (
                          <button
                            type="button"
                            aria-label="Hapus baris seragam"
                            onClick={() =>
                              setOrderItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-sm font-medium text-slate-200 mb-1">
                    Nama Potongan / Beasiswa
                  </label>
                  <input
                    type="text"
                    value={scholarshipName}
                    onChange={(e) => setScholarshipName(e.target.value)}
                    placeholder="Contoh: Beasiswa Prestasi / KIP"
                    className={`w-full ${inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-200 mb-1">
                    Nominal Potongan Beasiswa (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={scholarshipAmount}
                    onChange={(e) => setScholarshipAmount(Math.max(0, Number(e.target.value)))}
                    className={`w-full ${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div className="p-4 bg-white/[0.04] border border-white/10 rounded-xl space-y-1 text-sm">
                <div className="flex justify-between text-slate-300">
                  <span>Total Biaya Seragam</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(liveTotals.totalUniformAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-400">
                  <span>Potongan Beasiswa PPDB</span>
                  <span className="font-mono tabular-nums">
                    -{formatRupiah(liveTotals.appliedScholarship)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-white pt-1.5 border-t border-white/10">
                  <span>Total Tagihan PPDB Netto</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(liveTotals.netBillAmount)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingOrder}
                  className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl cursor-pointer"
                >
                  {savingOrder ? 'Menyimpan...' : 'Simpan Tagihan PPDB'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Bayar PPDB */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 text-slate-100">
            <h3 className="text-lg font-bold text-white mb-1">Catat Pembayaran PPDB</h3>
            <p className="text-xs text-slate-300 mb-4">
              {payTarget.studentName} · Sisa tagihan:{' '}
              <span className="font-mono font-semibold text-rose-400">
                {formatRupiah(payTarget.remainingAmount)}
              </span>
            </p>
            <form onSubmit={handlePayOrder} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">
                  Nominal Pembayaran (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={payTarget.remainingAmount}
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  required
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">
                  Metode Pembayaran
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className={`w-full ${inputClass}`}
                >
                  <option value="Tunai">Tunai</option>
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="QRIS Sekolah">QRIS Sekolah</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">Catatan</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Opsional"
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl cursor-pointer"
                >
                  Simpan Pembayaran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <GlobalUniformBulkModal
        open={showGlobalBulkModal}
        students={students}
        existingOrders={orders}
        onClose={() => setShowGlobalBulkModal(false)}
        onSaved={(msg) => {
          setNotice(msg);
          setError('');
          loadAll();
        }}
      />
    </div>
  );
};
