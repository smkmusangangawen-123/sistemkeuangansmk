import React, { useEffect, useState } from 'react';
import { CalendarPlus, Loader2, Pencil, Receipt, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  MONTHS_ID,
  type BillRecord,
  type CampusNumber,
  type SchoolClass,
} from '../types/finance';
import { formatRupiah } from '../utils/financeRules';

interface SppViewProps {
  campus: CampusNumber;
  classes: SchoolClass[];
  isAdmin?: boolean;
}

export const SppView: React.FC<SppViewProps> = ({ campus, classes, isAdmin = false }) => {
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filterMonth, setFilterMonth] = useState<string>('');
  const [filterClass, setFilterClass] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');

  // Generate Monthly Form
  const [showGen, setShowGen] = useState(false);
  const [genMonth, setGenMonth] = useState(10);
  const [genYear, setGenYear] = useState(2026);
  const [genClassId, setGenClassId] = useState<string>('');
  const [genAmount, setGenAmount] = useState(campus === 1 ? 350000 : 325000);
  const [genTitle, setGenTitle] = useState('SPP Oktober 2026');

  // Payment modal
  const [payBill, setPayBill] = useState<BillRecord | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState('Tunai');

  // Admin-only Edit & Delete Bill State
  const [editBill, setEditBill] = useState<BillRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editMonth, setEditMonth] = useState<number>(10);
  const [editYear, setEditYear] = useState<number>(2026);
  const [editDueDate, setEditDueDate] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const campusClasses = classes.filter((c) => c.campus === campus);

  async function loadBills() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ campus: String(campus) });
      if (filterMonth) params.set('month', filterMonth);
      if (filterClass) params.set('classId', filterClass);
      if (filterStatus) params.set('status', filterStatus);

      const res = await apiRequest<{ bills: BillRecord[] }>(`/api/spp/bills?${params.toString()}`);
      setBills(res.bills);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat tagihan SPP.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setGenAmount(campus === 1 ? 350000 : 325000);
    loadBills();
  }, [campus, filterMonth, filterClass, filterStatus]);

  async function handleGenerateMonthly(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ createdCount: number }>('/api/spp/bills/generate-monthly', {
        method: 'POST',
        body: JSON.stringify({
          campus,
          month: genMonth,
          year: genYear,
          classId: genClassId ? Number(genClassId) : null,
          amount: genAmount,
          title: genTitle,
        }),
      });
      setNotice(`Berhasil menerbitkan ${res.createdCount} tagihan SPP baru untuk Kampus ${campus}.`);
      setShowGen(false);
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menerbitkan SPP bulanan.');
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payBill) return;
    try {
      const res = await apiRequest<{ receiptNo: string }>(`/api/spp/bills/${payBill.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: payAmount,
          paymentMethod: payMethod,
        }),
      });
      setNotice(`Pembayaran SPP Kampus ${campus} dicatat (${res.receiptNo}).`);
      setPayBill(null);
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran SPP.');
    }
  }

  function openAdminEditBill(b: BillRecord) {
    setEditBill(b);
    setEditTitle(b.title);
    setEditAmount(b.amount);
    setEditMonth(b.billingMonth || 1);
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
          billingMonth: editMonth,
          billingYear: editYear,
          dueDate: editDueDate,
          billType: 'spp',
        }),
      });
      setEditBill(null);
      setNotice(`Tagihan SPP "${editTitle}" berhasil diperbarui.`);
      await loadBills();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui tagihan SPP.');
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
      setError(err instanceof Error ? err.message : 'Gagal menghapus tagihan SPP.');
    }
  }

  const totalTagihan = bills.reduce((s, b) => s + b.amount, 0);
  const totalTerbayar = bills.reduce((s, b) => s + b.paidAmount, 0);

  const inputClass =
    'px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1]';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">
            Manajemen Tagihan SPP — Kampus {campus}
          </h2>
          <p className="text-sm text-slate-300 mt-0.5">
            Akses terisolasi khusus siswa Kampus {campus} · Total {bills.length} tagihan ditampilkan
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowGen((v) => !v)}
          className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4 inline mr-1.5 -mt-0.5" />
          Terbitkan SPP Bulanan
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

      {showGen && (
        <form
          onSubmit={handleGenerateMonthly}
          className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Bulan</label>
            <select
              value={genMonth}
              onChange={(e) => {
                const m = Number(e.target.value);
                setGenMonth(m);
                const lbl = MONTHS_ID.find((x) => x.value === m)?.label || '';
                setGenTitle(`SPP ${lbl} ${genYear}`);
              }}
              className={`w-full ${inputClass}`}
            >
              {MONTHS_ID.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Tahun</label>
            <input
              type="number"
              value={genYear}
              onChange={(e) => setGenYear(Number(e.target.value))}
              className={`w-full ${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Target Kelas</label>
            <select
              value={genClassId}
              onChange={(e) => setGenClassId(e.target.value)}
              className={`w-full ${inputClass}`}
            >
              <option value="">Semua Kelas Kampus {campus}</option>
              {campusClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              min={1000}
              value={genAmount}
              onChange={(e) => setGenAmount(Number(e.target.value))}
              required
              className={`w-full ${inputClass} font-mono`}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="btn-gradient w-full px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
            >
              Terbitkan
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar & Quick Summary */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter Bulan SPP"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white"
          >
            <option value="">Semua Bulan</option>
            {MONTHS_ID.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter Kelas SPP"
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white"
          >
            <option value="">Semua Kelas Kampus {campus}</option>
            {campusClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter Status SPP"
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

        <div className="flex items-center gap-6 text-xs">
          <div>
            <span className="text-slate-300">Total Tagihan: </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {formatRupiah(totalTagihan)}
            </span>
          </div>
          <div>
            <span className="text-slate-300">Terbayar: </span>
            <span className="font-mono font-semibold text-emerald-400 tabular-nums">
              {formatRupiah(totalTerbayar)}
            </span>
          </div>
        </div>
      </div>

      {/* Bills Table */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-3">Siswa / NISN</th>
                <th className="text-left font-semibold px-4 py-3">Kelas</th>
                <th className="text-left font-semibold px-4 py-3">Tagihan SPP</th>
                <th className="text-right font-semibold px-4 py-3">Nominal</th>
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
                    Memuat data SPP Kampus {campus}...
                  </td>
                </tr>
              ) : bills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Belum ada tagihan SPP sesuai filter.
                  </td>
                </tr>
              ) : (
                bills.map((b) => (
                  <tr key={b.id} className="hover:bg-white/[0.04] transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-white">{b.studentName}</div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        {b.studentNisn}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-200">{b.className}</td>
                    <td className="px-4 py-2.5">
                      <div className="text-white font-medium">{b.title}</div>
                      <div className="text-xs text-slate-400">Jatuh tempo: {b.dueDate}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-white">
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
                          <span className="text-xs text-slate-400 font-mono">
                            {b.payments?.[0]?.receiptNo || 'Selesai'}
                          </span>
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

      {/* Modal Pembayaran SPP */}
      {payBill && (
        <div className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 text-slate-100">
            <h3 className="text-lg font-bold text-white mb-1">
              Catat Pembayaran SPP (Kampus {campus})
            </h3>
            <p className="text-xs text-slate-300 mb-4">
              {payBill.studentName} · {payBill.title} · Sisa:{' '}
              <span className="font-mono font-semibold text-rose-400">
                {formatRupiah(payBill.remainingAmount)}
              </span>
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-4">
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
                  <option value="Tunai">Tunai</option>
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="Virtual Account">Virtual Account</option>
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

      {/* Modal Edit Tagihan SPP (Khusus Super Admin) */}
      {isAdmin && editBill && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Tagihan SPP"
        >
          <form
            onSubmit={handleAdminEditSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 text-slate-100 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Tagihan SPP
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
                <label className="block text-xs font-medium text-slate-300 mb-1">Judul Tagihan</label>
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">Jatuh Tempo</label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    required
                    className={`w-full ${inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Bulan</label>
                  <select
                    value={editMonth}
                    onChange={(e) => setEditMonth(Number(e.target.value))}
                    className={`w-full ${inputClass}`}
                  >
                    {MONTHS_ID.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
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
