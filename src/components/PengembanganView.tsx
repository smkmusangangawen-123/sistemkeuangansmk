import React, { useEffect, useState } from 'react';
import { Loader2, Pencil, PlusCircle, Receipt, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { BillRecord, SchoolClass } from '../types/finance';
import { formatRupiah } from '../utils/financeRules';

interface PengembanganViewProps {
  classes: SchoolClass[];
  isAdmin?: boolean;
}

export const PengembanganView: React.FC<PengembanganViewProps> = ({ classes, isAdmin = false }) => {
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filterCampus, setFilterCampus] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('Dana Pengembangan Lab & Gedung TA 2026/2027');
  const [amount, setAmount] = useState(1500000);
  const [targetCampus, setTargetCampus] = useState('');
  const [targetClassId, setTargetClassId] = useState('');

  const [payBill, setPayBill] = useState<BillRecord | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState('Transfer Bank');

  // Admin-only Edit & Delete Bill State
  const [editBill, setEditBill] = useState<BillRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState(0);
  const [editYear, setEditYear] = useState(2026);
  const [editDueDate, setEditDueDate] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  async function loadBills() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterCampus) params.set('campus', filterCampus);
      if (filterStatus) params.set('status', filterStatus);
      const res = await apiRequest<{ bills: BillRecord[] }>(
        `/api/pengembangan/bills?${params.toString()}`
      );
      setBills(res.bills);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Dana Pengembangan.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBills();
  }, [filterCampus, filterStatus]);

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ createdCount: number }>('/api/pengembangan/bills', {
        method: 'POST',
        body: JSON.stringify({
          title,
          amount,
          campus: targetCampus ? Number(targetCampus) : null,
          classId: targetClassId ? Number(targetClassId) : null,
          billingYear: 2026,
        }),
      });
      setNotice(`Berhasil menerbitkan tagihan pengembangan untuk ${res.createdCount} siswa.`);
      setShowCreate(false);
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menerbitkan tagihan.');
    }
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!payBill) return;
    try {
      const res = await apiRequest<{ receiptNo: string }>(
        `/api/pengembangan/bills/${payBill.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({ amount: payAmount, paymentMethod: payMethod }),
        }
      );
      setNotice(`Pembayaran Dana Pengembangan berhasil dicatat (${res.receiptNo}).`);
      setPayBill(null);
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.');
    }
  }

  function openAdminEditBill(b: BillRecord) {
    setEditBill(b);
    setEditTitle(b.title);
    setEditAmount(b.amount);
    setEditYear(b.billingYear);
    setEditDueDate(b.dueDate);
    setEditError('');
    setConfirmDeleteId(null);
  }

  async function handleAdminEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editBill) return;
    setEditError('');
    setEditSaving(true);
    try {
      await apiRequest(`/api/admin/bills/${editBill.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editTitle,
          amount: editAmount,
          billingYear: editYear,
          billingMonth: null,
          dueDate: editDueDate,
          billType: 'pengembangan',
        }),
      });
      setEditBill(null);
      setNotice(`Tagihan pengembangan "${editTitle}" berhasil diperbarui.`);
      await loadBills();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui tagihan.');
    } finally {
      setEditSaving(false);
    }
  }

  async function handleAdminDeleteBill(b: BillRecord) {
    setError('');
    try {
      await apiRequest(`/api/admin/bills/${b.id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice(`Tagihan "${b.title}" milik ${b.studentName} dihapus.`);
      await loadBills();
    } catch (err) {
      setConfirmDeleteId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus tagihan.');
    }
  }

  const inputClass =
    'px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1]';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">
            Modul Dana Pengembangan, Gedung & Kegiatan
          </h2>
          <p className="text-sm text-slate-300 mt-0.5">
            Hak akses modul ini dapat didelegasikan secara fleksibel oleh Super Admin ke staf mana saja.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PlusCircle className="w-4 h-4 inline mr-1.5 -mt-0.5" />
          Terbitkan Tagihan Pengembangan
        </button>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-500/15 border border-emerald-400/30 rounded-xl text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 bg-rose-500/15 border border-rose-400/30 rounded-xl text-sm text-rose-200">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateBill}
          className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Judul / Nama Pos Pengembangan
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className={`w-full ${inputClass}`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Target Kelas</label>
            <select
              value={targetClassId}
              onChange={(e) => setTargetClassId(e.target.value)}
              className={`w-full ${inputClass}`}
            >
              <option value="">Semua Kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Kampus {c.campus})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Target Kampus</label>
            <select
              value={targetCampus}
              onChange={(e) => setTargetCampus(e.target.value)}
              className={`w-full ${inputClass}`}
            >
              <option value="">Semua Kampus</option>
              <option value="1">Kampus 1</option>
              <option value="2">Kampus 2</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              min={1000}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              required
              className={`w-full ${inputClass} font-mono`}
            />
          </div>
          <div>
            <button
              type="submit"
              className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
            >
              Terbitkan Tagihan
            </button>
          </div>
        </form>
      )}

      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 flex flex-wrap gap-3">
        <select
          aria-label="Filter Kampus Pengembangan"
          value={filterCampus}
          onChange={(e) => setFilterCampus(e.target.value)}
          className="px-3 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white"
        >
          <option value="">Semua Kampus</option>
          <option value="1">Kampus 1</option>
          <option value="2">Kampus 2</option>
        </select>
        <select
          aria-label="Filter Status Pengembangan"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white"
        >
          <option value="">Semua Status</option>
          <option value="lunas">Lunas</option>
          <option value="cicilan">Cicilan</option>
          <option value="belum_lunas">Belum Lunas</option>
        </select>
      </div>

      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-3">Siswa / NISN</th>
                <th className="text-left font-semibold px-4 py-3">Kelas / Kampus</th>
                <th className="text-left font-semibold px-4 py-3">Pos Pengembangan</th>
                <th className="text-right font-semibold px-4 py-3">Tagihan</th>
                <th className="text-right font-semibold px-4 py-3">Terbayar</th>
                <th className="text-right font-semibold px-4 py-3">Sisa</th>
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Memuat data pengembangan...
                  </td>
                </tr>
              ) : bills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Belum ada tagihan dana pengembangan.
                  </td>
                </tr>
              ) : (
                bills.map((b) => (
                  <tr key={b.id} className="hover:bg-white/[0.04] transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-white">{b.studentName}</div>
                      <div className="text-xs text-slate-400 font-mono">{b.studentNisn}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-200">
                      {b.className} · Kampus {b.campus}
                    </td>
                    <td className="px-4 py-2.5 text-white">{b.title}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                      {formatRupiah(b.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400">
                      {formatRupiah(b.paidAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400 font-medium">
                      {formatRupiah(b.remainingAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                      {b.status === 'lunas' ? (
                        <span className="text-emerald-400">Lunas</span>
                      ) : b.status === 'cicilan' ? (
                        <span className="text-amber-400">Cicilan</span>
                      ) : (
                        <span className="text-rose-400">Belum Lunas</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {b.remainingAmount > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPayBill(b);
                              setPayAmount(b.remainingAmount);
                            }}
                            className="btn-gradient px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer"
                          >
                            <Receipt className="w-3 h-3 inline mr-1 -mt-0.5" />
                            Bayar
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Selesai</span>
                        )}

                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              aria-label={`Edit tagihan ${b.title} ${b.studentName}`}
                              title="Edit Tagihan (Khusus Admin)"
                              onClick={() => openAdminEditBill(b)}
                              className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteId === b.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleAdminDeleteBill(b)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                                >
                                  Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                                >
                                  Batal
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Hapus tagihan ${b.title} ${b.studentName}`}
                                title="Hapus Tagihan (Khusus Admin)"
                                onClick={() => setConfirmDeleteId(b.id)}
                                className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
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

      {payBill && (
        <div className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 text-slate-100">
            <h3 className="text-lg font-bold text-white mb-1">
              Catat Pembayaran / Cicilan Pengembangan
            </h3>
            <p className="text-xs text-slate-300 mb-4">
              {payBill.studentName} · Sisa:{' '}
              <span className="font-mono font-semibold text-rose-400">
                {formatRupiah(payBill.remainingAmount)}
              </span>
            </p>
            <form onSubmit={handlePay} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-1">
                  Nominal Bayar (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={payBill.remainingAmount}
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
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="Tunai">Tunai</option>
                  <option value="QRIS Sekolah">QRIS Sekolah</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayBill(null)}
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

      {/* Modal Edit Tagihan Pengembangan (Khusus Super Admin) */}
      {isAdmin && editBill && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Tagihan Pengembangan"
        >
          <form
            onSubmit={handleAdminEditSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 text-slate-100 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Tagihan Pengembangan
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  {editBill.studentName} ({editBill.studentNisn})
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit tagihan"
                onClick={() => setEditBill(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Judul / Pos Tagihan</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={Math.max(1000, editBill.paidAmount)}
                    value={editAmount}
                    onChange={(e) => setEditAmount(Number(e.target.value))}
                    required
                    className={`w-full ${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Tahun</label>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    value={editYear}
                    onChange={(e) => setEditYear(Number(e.target.value))}
                    required
                    className={`w-full ${inputClass} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Jatuh Tempo</label>
                <input
                  type="date"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
            </div>

            {editError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditBill(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Tagihan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
