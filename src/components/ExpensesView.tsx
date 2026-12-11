import React, { useEffect, useState } from 'react';
import {
  Building2,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_SCOPE_LABELS,
  MONTHS_ID,
  type ExpenseCategoryRecap,
  type ExpenseRecord,
  type ExpenseScope,
  type ExpenseScopeRecap,
  type SchoolProfile,
  type UserAccount,
} from '../types/finance';
import { formatRupiah, numberToIndonesianWords } from '../utils/financeRules';
import { SignatureBlockPreview } from './SignatureBlockPreview';

interface ExpensesViewProps {
  user: UserAccount;
}

interface ExpensesApiResponse {
  expenses: ExpenseRecord[];
  allowedScopes: ExpenseScope[];
  summary: {
    totalAmount: number;
    transactionCount: number;
    currentMonthAmount: number;
    averageAmount: number;
  };
  categoryRecap: ExpenseCategoryRecap[];
  scopeRecap: ExpenseScopeRecap[];
  schoolProfile: SchoolProfile;
}

const PAYMENT_METHODS = ['Tunai', 'Transfer Bank', 'QRIS', 'Giro / Cek'] as const;

function formatDateId(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  const monthName = MONTHS_ID.find((item) => item.value === m)?.label || String(m);
  return `${d} ${monthName} ${y}`;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({ user }) => {
  const isAdmin = user.role === 'super_admin';
  const [subTab, setSubTab] = useState<'history' | 'recap'>('history');

  const [data, setData] = useState<ExpensesApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Shared filters
  const [search, setSearch] = useState('');
  const [filterScope, setFilterScope] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterMonth, setFilterMonth] = useState<string>('');
  const [filterYear, setFilterYear] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  // Create / Edit modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [formScope, setFormScope] = useState<ExpenseScope>('ppdb');
  const [formDate, setFormDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [formVoucherNo, setFormVoucherNo] = useState('');
  const [formCategory, setFormCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [formTitle, setFormTitle] = useState('');
  const [formRecipient, setFormRecipient] = useState('');
  const [formAmount, setFormAmount] = useState<string>('');
  const [formMethod, setFormMethod] = useState<string>('Tunai');
  const [formNotes, setFormNotes] = useState('');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation & exports
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  // Receipt / Bukti Pembayaran modal
  const [receiptExpense, setReceiptExpense] = useState<ExpenseRecord | null>(null);

  const allowedScopes = data?.allowedScopes || [];
  const canSwitchScope = isAdmin || allowedScopes.length > 1;

  function buildFilterQuery(): string {
    const params = new URLSearchParams();
    if (filterScope) params.set('scope', filterScope);
    if (filterCategory) params.set('category', filterCategory);
    if (filterMonth) params.set('month', filterMonth);
    if (filterYear) params.set('year', filterYear);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (search.trim()) params.set('search', search.trim());
    return params.toString();
  }

  async function loadExpenses() {
    setLoading(true);
    try {
      const qs = buildFilterQuery();
      const res = await apiRequest<ExpensesApiResponse>(`/api/expenses${qs ? `?${qs}` : ''}`);
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pengeluaran.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadExpenses();
  }, [filterScope, filterCategory, filterMonth, filterYear, startDate, endDate, search]);

  function openCreateModal() {
    const defaultScope =
      (filterScope as ExpenseScope) || allowedScopes[0] || 'ppdb';
    setEditingExpense(null);
    setFormScope(defaultScope);
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormVoucherNo('');
    setFormCategory(EXPENSE_CATEGORIES[0]);
    setFormTitle('');
    setFormRecipient('');
    setFormAmount('');
    setFormMethod('Tunai');
    setFormNotes('');
    setFormError('');
    setShowFormModal(true);
  }

  function openEditModal(exp: ExpenseRecord) {
    setEditingExpense(exp);
    setFormScope(exp.expenseScope);
    setFormDate(exp.expenseDate);
    setFormVoucherNo(exp.voucherNo);
    setFormCategory(exp.category);
    setFormTitle(exp.title);
    setFormRecipient(exp.recipientName);
    setFormAmount(String(exp.amount));
    setFormMethod(exp.paymentMethod);
    setFormNotes(exp.notes);
    setFormError('');
    setShowFormModal(true);
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const numAmount = Math.round(Number(formAmount) || 0);
    if (numAmount <= 0) {
      setFormError('Nominal pengeluaran harus lebih dari Rp 0.');
      return;
    }

    setFormSaving(true);
    try {
      const payload = {
        expenseScope: formScope,
        expenseDate: formDate,
        voucherNo: formVoucherNo.trim(),
        category: formCategory,
        title: formTitle.trim(),
        recipientName: formRecipient.trim(),
        amount: numAmount,
        paymentMethod: formMethod,
        notes: formNotes.trim(),
      };

      if (editingExpense) {
        await apiRequest(`/api/expenses/${editingExpense.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice(`Pengeluaran "${payload.title}" berhasil diperbarui.`);
      } else {
        const res = await apiRequest<{ expense: ExpenseRecord }>('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(
          `Pengeluaran ${res.expense.voucherNo} (${formatRupiah(res.expense.amount)}) berhasil dicatat.`
        );
      }

      setShowFormModal(false);
      await loadExpenses();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleDeleteExpense(exp: ExpenseRecord) {
    setError('');
    try {
      await apiRequest(`/api/expenses/${exp.id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice(`Pengeluaran ${exp.voucherNo} (${exp.title}) dihapus.`);
      await loadExpenses();
    } catch (err) {
      setConfirmDeleteId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.');
    }
  }

  async function handleDownloadReceiptPdf(exp: ExpenseRecord) {
    setExporting(`receipt-${exp.id}`);
    setError('');
    try {
      const cleanVoucher = exp.voucherNo.replace(/[^A-Za-z0-9_-]/g, '_');
      await downloadAuthorizedFile(
        `/api/expenses/${exp.id}/receipt-pdf`,
        `Bukti_Pengeluaran_${cleanVoucher}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh PDF bukti pengeluaran.');
    } finally {
      setExporting(null);
    }
  }

  async function handleExportRecap(format: 'xlsx' | 'pdf') {
    setExporting(`recap-${format}`);
    setError('');
    try {
      const qs = buildFilterQuery();
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAuthorizedFile(
        `/api/expenses/export?format=${format}${qs ? `&${qs}` : ''}`,
        `Rekap_Pengeluaran_${stamp}.${format}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan pengeluaran.');
    } finally {
      setExporting(null);
    }
  }

  const inputClass =
    'w-full px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1]';
  const selectClass =
    'w-full px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white focus:outline-none focus:border-blue-400 disabled:opacity-60';

  const expenses = data?.expenses || [];
  const summary = data?.summary || {
    totalAmount: 0,
    transactionCount: 0,
    currentMonthAmount: 0,
    averageAmount: 0,
  };
  const school = data?.schoolProfile;

  const activeScopeLabel = filterScope
    ? EXPENSE_SCOPE_LABELS[filterScope as ExpenseScope]
    : allowedScopes.length === 1
    ? EXPENSE_SCOPE_LABELS[allowedScopes[0]]
    : 'Semua Pos Bendahara';

  const periodDescription =
    startDate || endDate
      ? `${startDate || '...'} s.d. ${endDate || '...'}`
      : filterMonth || filterYear
      ? `${
          filterMonth
            ? MONTHS_ID.find((m) => String(m.value) === filterMonth)?.label || filterMonth
            : 'Semua Bulan'
        } ${filterYear || ''}`.trim()
      : 'Semua Periode';

  const renderKopSurat = (profile: SchoolProfile) => {
    const contactLine1 = [
      profile.address?.trim(),
      profile.npsn?.trim() ? `NPSN: ${profile.npsn.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const contactLine2 = [
      profile.phone?.trim() ? `Telp: ${profile.phone.trim()}` : '',
      profile.email?.trim() ? `Email: ${profile.email.trim()}` : '',
      profile.website?.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <div className="flex items-center gap-4 pb-4 border-b-2 border-slate-900">
        <div className="w-14 h-14 rounded-full bg-slate-100 border border-slate-300 flex items-center justify-center shrink-0 overflow-hidden">
          {profile.logoData ? (
            <img
              src={profile.logoData}
              alt="Logo Sekolah"
              className="w-full h-full object-contain p-1"
            />
          ) : (
            <Building2 className="w-7 h-7 text-slate-700" />
          )}
        </div>
        <div className="flex-1 text-center">
          {profile.foundationName?.trim() && (
            <p className="text-[11px] font-bold tracking-wider uppercase text-slate-600">
              {profile.foundationName}
            </p>
          )}
          {profile.schoolName?.trim() && (
            <h3 className="text-base sm:text-lg font-bold text-slate-900 uppercase tracking-tight">
              {profile.schoolName}
            </h3>
          )}
          {contactLine1 && <p className="text-xs text-slate-600 mt-0.5">{contactLine1}</p>}
          {contactLine2 && <p className="text-xs text-slate-600">{contactLine2}</p>}
        </div>
      </div>
    );
  };

  const renderSignatureValidation = (
    profile: SchoolProfile,
    treasurerTitle: string,
    treasurerName: string,
    treasurerNip: string,
    treasurerSigData: string | null,
    dateStr: string
  ) => (
    <SignatureBlockPreview
      profile={profile}
      headmasterIntro="Mengetahui & Menyetujui,"
      headmasterTitle="Kepala Sekolah (KS)"
      dateCityLine={profile.city?.trim() ? `${profile.city.trim()}, ${dateStr}` : dateStr}
      treasurerTitle={treasurerTitle}
      treasurerName={treasurerName}
      treasurerNip={treasurerNip}
      treasurerSignatureOverride={treasurerSigData}
      compact
    />
  );

  return (
    <div className="space-y-6">
      {/* Main container gets `no-print` whenever Receipt Modal is open so window.print() prints ONLY the Kwitansi */}
      <div className={`space-y-6 ${receiptExpense ? 'no-print' : ''}`}>
        {/* Top Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 no-print">
          <div>
            <h2 className="text-xl font-bold text-white">Manajemen &amp; Rekap Pengeluaran</h2>
            <p className="text-sm text-slate-300 mt-0.5">
              {isAdmin
                ? 'Akses Super Admin · Melihat & mengelola pengeluaran seluruh pos Bendahara.'
                : `Riwayat pengeluaran, cetak bukti kas keluar, dan rekap pos ${allowedScopes
                    .map((s) => EXPENSE_SCOPE_LABELS[s])
                    .join(', ')}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportRecap('xlsx')}
              disabled={exporting !== null}
              className="px-3 py-2 text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-600 text-white rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exporting === 'recap-xlsx' ? 'Menyusun...' : 'Rekap Excel'}
            </button>
            <button
              type="button"
              onClick={() => handleExportRecap('pdf')}
              disabled={exporting !== null}
              className="px-3 py-2 text-xs font-semibold bg-rose-600/90 hover:bg-rose-600 text-white rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exporting === 'recap-pdf' ? 'Menyusun...' : 'Rekap PDF'}
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Catat Pengeluaran
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="inline-flex items-center gap-1 p-1 bg-white/[0.05] border border-white/15 rounded-2xl no-print">
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer ${
              subTab === 'history'
                ? 'btn-gradient text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Riwayat &amp; Bukti Pembayaran ({summary.transactionCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('recap')}
            className={`px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer ${
              subTab === 'recap'
                ? 'btn-gradient text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Rekap Laporan Pengeluaran (Excel / PDF / Cetak)
          </button>
        </div>

        {notice && (
          <div className="bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 px-4 py-2.5 rounded-xl text-xs flex items-center justify-between gap-2 no-print">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice('')}
              aria-label="Tutup notifikasi"
              className="text-emerald-200 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {error && (
          <div className="bg-rose-500/15 border border-rose-400/35 text-rose-200 px-4 py-2.5 rounded-xl text-xs no-print">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4">
            <p className="text-xs text-slate-300">Total Pengeluaran</p>
            <p className="text-xl font-bold text-rose-300 mt-1 font-mono tabular-nums">
              {formatRupiah(summary.totalAmount)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">{activeScopeLabel}</p>
          </div>
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4">
            <p className="text-xs text-slate-300">Jumlah Transaksi</p>
            <p className="text-xl font-bold text-white mt-1 font-mono tabular-nums">
              {summary.transactionCount}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Bukti kas keluar tercatat</p>
          </div>
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4">
            <p className="text-xs text-slate-300">Pengeluaran Bulan Ini</p>
            <p className="text-xl font-bold text-amber-300 mt-1 font-mono tabular-nums">
              {formatRupiah(summary.currentMonthAmount)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Periode bulan berjalan</p>
          </div>
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4">
            <p className="text-xs text-slate-300">Rata-rata Per Transaksi</p>
            <p className="text-xl font-bold text-cyan-300 mt-1 font-mono tabular-nums">
              {formatRupiah(summary.averageAmount)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Berdasarkan filter aktif</p>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 space-y-3 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Cari Pengeluaran"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. bukti, uraian, atau penerima..."
                className={`${inputClass} pl-9`}
              />
            </div>

            {canSwitchScope ? (
              <select
                aria-label="Filter Pos Dana"
                value={filterScope}
                onChange={(e) => setFilterScope(e.target.value)}
                className={selectClass}
              >
                <option value="">Semua Pos ({allowedScopes.length})</option>
                {allowedScopes.map((sc) => (
                  <option key={sc} value={sc}>
                    {EXPENSE_SCOPE_LABELS[sc]}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 text-xs font-semibold bg-white/[0.05] border border-white/15 rounded-xl text-cyan-200 flex items-center">
                Pos: {activeScopeLabel}
              </div>
            )}

            <select
              aria-label="Filter Kategori Pengeluaran"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className={selectClass}
            >
              <option value="">Semua Kategori</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Bulan Pengeluaran"
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className={selectClass}
            >
              <option value="">Semua Bulan</option>
              {MONTHS_ID.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Tahun Pengeluaran"
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className={`${selectClass} font-mono`}
            >
              <option value="">Semua Tahun</option>
              <option value="2025">2025</option>
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </select>
          </div>

          {subTab === 'recap' && (
            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Dari Tanggal</label>
                  <input
                    type="date"
                    aria-label="Dari Tanggal Rekap"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={`${inputClass} text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Sampai Tanggal</label>
                  <input
                    type="date"
                    aria-label="Sampai Tanggal Rekap"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={`${inputClass} text-xs`}
                  />
                </div>
                {(startDate || endDate || filterMonth || filterYear || filterCategory || filterScope || search) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                      setFilterMonth('');
                      setFilterYear('');
                      setFilterCategory('');
                      setFilterScope('');
                      setSearch('');
                    }}
                    className="px-3 py-2 text-xs text-slate-300 hover:text-white bg-white/[0.06] border border-white/15 rounded-xl cursor-pointer"
                  >
                    Reset Filter
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Cetak Rekap
              </button>
            </div>
          )}
        </div>

        {/* Content Area */}
        {loading ? (
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-slate-300 no-print">
            <Loader2 className="w-4 h-4 animate-spin" />
            Memuat data pengeluaran...
          </div>
        ) : subTab === 'history' ? (
          /* TAB 1: RIWAYAT PEMBAYARAN PENGELUARAN */
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden no-print">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-white/[0.04] border-b border-white/10 text-slate-300">
                  <tr>
                    <th className="px-3 py-3 font-semibold">No. Bukti &amp; Tgl</th>
                    <th className="px-3 py-3 font-semibold">Pos &amp; Kategori</th>
                    <th className="px-3 py-3 font-semibold">Uraian &amp; Penerima</th>
                    <th className="px-3 py-3 font-semibold">Metode &amp; Pencatat</th>
                    <th className="px-3 py-3 font-semibold text-right">Nominal</th>
                    <th className="px-3 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-300">
                        Belum ada data pengeluaran yang sesuai filter. Klik &ldquo;Catat Pengeluaran&rdquo; untuk menambah transaksi.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-white/[0.03] transition-colors">
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-cyan-300">
                            {exp.voucherNo}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {formatDateId(exp.expenseDate)}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 rounded-md whitespace-nowrap">
                            {EXPENSE_SCOPE_LABELS[exp.expenseScope]}
                          </span>
                          <div className="text-[11px] text-slate-300 mt-1 max-w-[140px] truncate">
                            {exp.category}
                          </div>
                        </td>
                        <td className="px-3 py-3 max-w-[230px]">
                          <div className="font-medium text-white line-clamp-2">{exp.title}</div>
                          <div className="text-[11px] text-slate-300 mt-0.5 truncate">
                            Kepada: <span className="font-medium">{exp.recipientName}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="text-slate-200">{exp.paymentMethod}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5 max-w-[130px] truncate">
                            {exp.recordedByName}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-rose-300 whitespace-nowrap">
                          {formatRupiah(exp.amount)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              aria-label={`Cetak bukti ${exp.voucherNo}`}
                              onClick={() => setReceiptExpense(exp)}
                              className="px-2 py-1.5 text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              Bukti
                            </button>
                            <button
                              type="button"
                              aria-label={`Save PDF ${exp.voucherNo}`}
                              onClick={() => handleDownloadReceiptPdf(exp)}
                              disabled={exporting === `receipt-${exp.id}`}
                              className="px-2 py-1.5 text-[11px] font-medium bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit pengeluaran ${exp.voucherNo}`}
                              onClick={() => openEditModal(exp)}
                              className="p-1.5 text-slate-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-lg cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteId === exp.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Konfirmasi hapus ${exp.voucherNo}`}
                                  onClick={() => handleDeleteExpense(exp)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-rose-600 text-white rounded-lg cursor-pointer"
                                >
                                  Hapus?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 text-[11px] text-slate-300 bg-white/[0.08] rounded-lg cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Hapus pengeluaran ${exp.voucherNo}`}
                                onClick={() => setConfirmDeleteId(exp.id)}
                                className="p-1.5 text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/25 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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
        ) : (
          /* TAB 2: REKAP LAPORAN PENGELUARAN (PRINTABLE + EXPORT EXCEL / PDF) */
          school && (
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl shadow-[0_25px_50px_-12px_rgba(0,0,0,0.45)] p-6 sm:p-8 print-only-area space-y-6">
              {renderKopSurat(school)}

              <div className="text-center space-y-1">
                <h3 className="text-base font-bold text-slate-900 uppercase">
                  LAPORAN REKAPITULASI PENGELUARAN KEUANGAN
                </h3>
                <p className="text-xs text-slate-600">
                  Pos Dana: <span className="font-semibold text-slate-900">{activeScopeLabel}</span>{' '}
                  · Periode: <span className="font-semibold text-slate-900">{periodDescription}</span>
                </p>
              </div>

              {/* Ringkasan per Pos & Kategori */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 border-b border-slate-300">
                    Rekap Per Pos Dana
                  </div>
                  <table className="w-full text-xs">
                    <tbody>
                      {(data?.scopeRecap || []).map((sr) => (
                        <tr key={sr.expenseScope} className="border-b border-slate-200 last:border-b-0">
                          <td className="px-3 py-2 font-medium text-slate-800">{sr.label}</td>
                          <td className="px-3 py-2 text-center font-mono text-slate-600">
                            {sr.count} trx
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatRupiah(sr.totalAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 border-b border-slate-300">
                    Rekap Per Kategori Pengeluaran
                  </div>
                  <table className="w-full text-xs">
                    <tbody>
                      {(data?.categoryRecap || []).length === 0 ? (
                        <tr>
                          <td className="px-3 py-3 text-center text-slate-500">
                            Belum ada transaksi pengeluaran.
                          </td>
                        </tr>
                      ) : (
                        (data?.categoryRecap || []).map((cr) => (
                          <tr key={cr.category} className="border-b border-slate-200 last:border-b-0">
                            <td className="px-3 py-2 font-medium text-slate-800">{cr.category}</td>
                            <td className="px-3 py-2 text-center font-mono text-slate-600">
                              {cr.count} trx
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {formatRupiah(cr.totalAmount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Detail Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="border border-slate-700 px-2.5 py-2 text-center w-10">No</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-left">No. Bukti</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-center">Tanggal</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-left">Pos Dana</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-left">Kategori</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-left">
                        Uraian &amp; Penerima
                      </th>
                      <th className="border border-slate-700 px-2.5 py-2 text-center">Metode</th>
                      <th className="border border-slate-700 px-2.5 py-2 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                          Tidak ada transaksi pengeluaran sesuai filter.
                        </td>
                      </tr>
                    ) : (
                      expenses.map((exp, idx) => (
                        <tr key={exp.id} className="even:bg-slate-50">
                          <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2 font-mono font-medium">
                            {exp.voucherNo}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">
                            {exp.expenseDate}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2">
                            {EXPENSE_SCOPE_LABELS[exp.expenseScope]}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2">{exp.category}</td>
                          <td className="border border-slate-300 px-2.5 py-2">
                            <div className="font-medium text-slate-900">{exp.title}</div>
                            <div className="text-[11px] text-slate-600">
                              Kepada: {exp.recipientName}
                            </div>
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2 text-center">
                            {exp.paymentMethod}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums font-semibold">
                            {formatRupiah(exp.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-slate-200 font-bold">
                      <td colSpan={7} className="border border-slate-300 px-2.5 py-2.5">
                        TOTAL PENGELUARAN ({expenses.length} TRANSAKSI)
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2.5 text-right font-mono tabular-nums">
                        {formatRupiah(summary.totalAmount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {renderSignatureValidation(
                school,
                isAdmin ? 'Bendahara Utama' : `Bendahara (${activeScopeLabel})`,
                isAdmin ? school.mainTreasurerName : user.name,
                isAdmin ? school.mainTreasurerNip : user.nipNiy,
                isAdmin ? null : user.signatureData,
                formatDateId(new Date().toISOString().slice(0, 10))
              )}
            </div>
          )
        )}
      </div>

      {/* Modal Tambah / Edit Pengeluaran */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingExpense ? 'Edit Pengeluaran' : 'Catat Pengeluaran Baru'}
            className="w-full max-w-xl bg-[#131c31]/95 border border-white/20 rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  {editingExpense ? 'Edit Data Pengeluaran' : 'Catat Pengeluaran Baru'}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Transaksi akan tercatat di riwayat pengeluaran &amp; dapat dicetak bukti kas keluar.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal pengeluaran"
                onClick={() => setShowFormModal(false)}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="bg-rose-500/15 border border-rose-400/35 text-rose-200 px-3 py-2 rounded-xl text-xs">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveExpense} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Pos Dana / Role
                  </label>
                  <select
                    aria-label="Pos Dana Pengeluaran"
                    value={formScope}
                    disabled={!canSwitchScope}
                    onChange={(e) => setFormScope(e.target.value as ExpenseScope)}
                    className={selectClass}
                  >
                    {allowedScopes.map((sc) => (
                      <option key={sc} value={sc}>
                        {EXPENSE_SCOPE_LABELS[sc]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tanggal Pengeluaran
                  </label>
                  <input
                    type="date"
                    required
                    aria-label="Tanggal Pengeluaran"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Kategori Pengeluaran
                  </label>
                  <select
                    aria-label="Kategori Pengeluaran"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className={selectClass}
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    No. Bukti / Kwitansi (Opsional)
                  </label>
                  <input
                    type="text"
                    aria-label="Nomor Bukti"
                    value={formVoucherNo}
                    onChange={(e) => setFormVoucherNo(e.target.value)}
                    placeholder="Otomatis jika dikosongkan"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Uraian / Keperluan Pengeluaran
                </label>
                <input
                  type="text"
                  required
                  aria-label="Uraian Pengeluaran"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Contoh: Pembelian kertas ujian & tinta printer Kampus 1"
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Dibayarkan Kepada (Penerima / Vendor)
                  </label>
                  <input
                    type="text"
                    required
                    aria-label="Penerima Pengeluaran"
                    value={formRecipient}
                    onChange={(e) => setFormRecipient(e.target.value)}
                    placeholder="Contoh: Toko ATK Sejahtera / Nama Penerima"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    aria-label="Nominal Pengeluaran"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="Contoh: 250000"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    aria-label="Metode Pembayaran"
                    value={formMethod}
                    onChange={(e) => setFormMethod(e.target.value)}
                    className={selectClass}
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Catatan Tambahan
                  </label>
                  <input
                    type="text"
                    aria-label="Catatan Pengeluaran"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Keterangan opsional..."
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="btn-gradient px-5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {formSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingExpense ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cetak Bukti Pembayaran (Kwitansi / Bukti Kas Keluar) dengan Validasi TTD KS & Bendahara */}
      {receiptExpense && school && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto print:static print:inset-auto print:bg-transparent print:p-0 print:block">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bukti Pembayaran Pengeluaran"
            className="w-full max-w-3xl my-4 space-y-3 print:my-0 print:max-w-none"
          >
            {/* Modal Action Bar (Hidden when printing) */}
            <div className="bg-[#131c31]/95 border border-white/20 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Pratinjau Bukti Pembayaran · {receiptExpense.voucherNo}
                </h3>
                <p className="text-[11px] text-slate-300">
                  Dilengkapi validasi TTD Kepala Sekolah (KS) &amp; Bendahara
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-gradient px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print Bukti
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadReceiptPdf(receiptExpense)}
                  disabled={exporting === `receipt-${receiptExpense.id}`}
                  className="px-3.5 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  {exporting === `receipt-${receiptExpense.id}` ? 'Menyusun PDF...' : 'Save PDF'}
                </button>
                <button
                  type="button"
                  aria-label="Tutup pratinjau bukti"
                  onClick={() => setReceiptExpense(null)}
                  className="px-3 py-2 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.15] text-white border border-white/15 rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>

            {/* Printable Kwitansi / Bukti Kas Keluar Sheet */}
            <article
              data-testid="expense-receipt-sheet"
              className="bg-white text-slate-900 border border-slate-300 rounded-2xl shadow-2xl p-6 sm:p-8 print-only-area space-y-5"
            >
              {renderKopSurat(school)}

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h4 className="text-base font-bold text-slate-900 uppercase tracking-tight">
                    BUKTI KAS KELUAR / KWITANSI PENGELUARAN
                  </h4>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pos Anggaran:{' '}
                    <span className="font-semibold text-slate-900">
                      {EXPENSE_SCOPE_LABELS[receiptExpense.expenseScope]}
                    </span>
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Nomor Bukti
                  </div>
                  <div className="font-mono font-bold text-sm text-indigo-700">
                    {receiptExpense.voucherNo}
                  </div>
                </div>
              </div>

              {/* Detail Table */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500">Tanggal Transaksi</span>
                  <span className="col-span-2 font-medium text-slate-900">
                    : {formatDateId(receiptExpense.expenseDate)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500">Dibayarkan Kepada</span>
                  <span className="col-span-2 font-bold text-slate-900">
                    : {receiptExpense.recipientName}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500">Kategori Pengeluaran</span>
                  <span className="col-span-2 font-medium text-slate-900">
                    : {receiptExpense.category}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500">Metode Pembayaran</span>
                  <span className="col-span-2 font-medium text-slate-900">
                    : {receiptExpense.paymentMethod}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500">Untuk Keperluan</span>
                  <span className="col-span-2 font-semibold text-slate-900">
                    : {receiptExpense.title}
                  </span>
                </div>
                {receiptExpense.notes && (
                  <div className="grid grid-cols-3 gap-2">
                    <span className="text-slate-500">Catatan</span>
                    <span className="col-span-2 text-slate-700">: {receiptExpense.notes}</span>
                  </div>
                )}
              </div>

              {/* Amount + Terbilang */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center bg-indigo-50/80 border border-indigo-200 rounded-xl p-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                    Jumlah Pembayaran
                  </p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {formatRupiah(receiptExpense.amount)}
                  </p>
                </div>
                <div className="sm:border-l sm:border-indigo-200 sm:pl-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Terbilang
                  </p>
                  <p className="text-xs font-medium italic text-slate-800 mt-1">
                    &ldquo;{numberToIndonesianWords(receiptExpense.amount)}&rdquo;
                  </p>
                </div>
              </div>

              <div className="text-[11px] text-center text-slate-500 pt-1">
                Dicatat oleh {receiptExpense.recordedByName} · Bukti pembayaran sah dengan validasi
                tanda tangan Kepala Sekolah &amp; Bendahara.
              </div>

              {renderSignatureValidation(
                school,
                `Bendahara (${EXPENSE_SCOPE_LABELS[receiptExpense.expenseScope]})`,
                receiptExpense.recordedByName || school.mainTreasurerName,
                receiptExpense.recordedByNip && receiptExpense.recordedByNip !== '-'
                  ? receiptExpense.recordedByNip
                  : school.mainTreasurerNip,
                receiptExpense.recordedBySignatureData,
                formatDateId(receiptExpense.expenseDate)
              )}
            </article>
          </div>
        </div>
      )}
    </div>
  );
};
