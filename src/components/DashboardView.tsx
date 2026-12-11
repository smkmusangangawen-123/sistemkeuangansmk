import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { ClassRecapRow, UserAccount } from '../types/finance';
import { formatRupiah } from '../utils/financeRules';

interface DashboardData {
  totals: {
    studentCount: number;
    ppdbUniformTotal: number;
    ppdbScholarshipTotal: number;
    ppdbNetTotal: number;
    ppdbPaidTotal: number;
    sppTotal: number;
    sppPaidTotal: number;
    pengembanganTotal: number;
    pengembanganPaidTotal: number;
    grandBillTotal: number;
    grandPaidTotal: number;
    grandRemainingTotal: number;
  };
  classRecap: ClassRecapRow[];
  recentPayments: {
    category: string;
    receiptNo: string;
    amount: number;
    paymentDate: string;
    paymentMethod: string;
    studentName: string;
    campus: number;
    className: string;
  }[];
}

interface DashboardViewProps {
  user: UserAccount;
  onNavigate: (
    section:
      | 'reports'
      | 'report_ppdb'
      | 'report_spp_1'
      | 'report_spp_2'
      | 'report_pengembangan'
      | 'ppdb'
      | 'spp_1'
      | 'spp_2'
      | 'pengembangan'
  ) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ user, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest<DashboardData>('/api/dashboard')
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan.'))
      .finally(() => setLoading(false));
  }, [user.id]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 bg-white/[0.06] border border-white/15 rounded-2xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 bg-white/[0.06] border border-white/15 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 bg-rose-500/15 border border-rose-400/30 rounded-2xl text-sm text-rose-200">
        {error || 'Data tidak tersedia.'}
      </div>
    );
  }

  const { totals, classRecap, recentPayments } = data;
  const collectionRate =
    totals.grandBillTotal > 0
      ? Math.round((totals.grandPaidTotal / totals.grandBillTotal) * 100)
      : 0;

  const primaryReportSection =
    user.role === 'super_admin' || user.effectivePermissions.includes('module_reports')
      ? 'reports'
      : user.role === 'bendahara_ppdb'
      ? 'report_ppdb'
      : user.role === 'bendahara_spp_1'
      ? 'report_spp_1'
      : user.role === 'bendahara_spp_2'
      ? 'report_spp_2'
      : 'report_pengembangan';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Ringkasan Keuangan</h2>
          <p className="text-sm text-slate-300 mt-0.5">
            {user.assignedCampus
              ? `Cakupan data terisolasi untuk Kampus ${user.assignedCampus} · ${totals.studentCount} siswa aktif`
              : user.role === 'super_admin' || user.effectivePermissions.includes('module_reports')
              ? `Cakupan gabungan Kampus 1 & Kampus 2 · ${totals.studentCount} siswa aktif`
              : `Ringkasan sesuai hak akses modul Anda · ${totals.studentCount} siswa terkait`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate(primaryReportSection)}
          className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
        >
          Buka Laporan Resmi
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-300">Total Tagihan Netto</div>
          <div className="text-2xl font-bold text-white font-mono tabular-nums mt-1.5">
            {formatRupiah(totals.grandBillTotal)}
          </div>
          <div className="text-xs text-slate-400 mt-1">PPDB + SPP + Pengembangan</div>
        </div>

        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-300">Total Sudah Dibayar</div>
          <div className="text-2xl font-bold text-emerald-400 font-mono tabular-nums mt-1.5">
            {formatRupiah(totals.grandPaidTotal)}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">
            Realisasi penerimaan {collectionRate}%
          </div>
        </div>

        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-300">Sisa Tunggakan Aktif</div>
          <div className="text-2xl font-bold text-rose-400 font-mono tabular-nums mt-1.5">
            {formatRupiah(totals.grandRemainingTotal)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Akumulasi belum terbayar</div>
        </div>

        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-300">Potongan Beasiswa PPDB</div>
          <div className="text-2xl font-bold text-amber-400 font-mono tabular-nums mt-1.5">
            {formatRupiah(totals.ppdbScholarshipTotal)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Dari bruto seragam {formatRupiah(totals.ppdbUniformTotal)}
          </div>
        </div>
      </div>

      {/* Pos Keuangan Breakdown */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Rekapitulasi Tagihan Per Kelas</h3>
          <span className="text-xs text-slate-300 tabular-nums">
            {classRecap.length} Kelas Aktif
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-3">Kelas</th>
                <th className="text-left font-semibold px-4 py-3">Kampus</th>
                <th className="text-right font-semibold px-4 py-3">Siswa</th>
                <th className="text-right font-semibold px-4 py-3">PPDB Net</th>
                <th className="text-right font-semibold px-4 py-3">SPP</th>
                <th className="text-right font-semibold px-4 py-3">Pengembangan</th>
                <th className="text-right font-semibold px-4 py-3">Terbayar</th>
                <th className="text-right font-semibold px-4 py-3">Tunggakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {classRecap.map((c) => (
                <tr key={c.classId} className="hover:bg-white/[0.04] transition-colors">
                  <td className="px-4 py-2.5 font-medium text-white">{c.className}</td>
                  <td className="px-4 py-2.5 text-slate-300">Kampus {c.campus}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {c.studentCount}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {formatRupiah(c.ppdbNetTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {formatRupiah(c.sppTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {formatRupiah(c.pengembanganTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400 font-medium">
                    {formatRupiah(c.grandPaidTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400 font-medium">
                    {formatRupiah(c.grandRemainingTotal)}
                  </td>
                </tr>
              ))}
              {classRecap.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Belum ada data tagihan kelas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Payments */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="text-sm font-semibold text-white">Riwayat Pembayaran Terbaru</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-3">No. Kwitansi</th>
                <th className="text-left font-semibold px-4 py-3">Tanggal</th>
                <th className="text-left font-semibold px-4 py-3">Siswa</th>
                <th className="text-left font-semibold px-4 py-3">Pos</th>
                <th className="text-left font-semibold px-4 py-3">Metode</th>
                <th className="text-right font-semibold px-4 py-3">Nominal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {recentPayments.map((p, idx) => (
                <tr key={`${p.receiptNo}-${idx}`} className="hover:bg-white/[0.04] transition-colors">
                  <td className="px-4 py-2.5 font-mono text-xs text-blue-300">{p.receiptNo}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-300 tabular-nums">
                    {p.paymentDate}
                  </td>
                  <td className="px-4 py-2.5 text-white">
                    <span className="font-medium">{p.studentName}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-xs text-slate-300">
                      {p.className} (Kampus {p.campus})
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-200">{p.category}</td>
                  <td className="px-4 py-2.5 text-slate-300">{p.paymentMethod}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-emerald-400">
                    {formatRupiah(p.amount)}
                  </td>
                </tr>
              ))}
              {recentPayments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Belum ada transaksi pembayaran tercatat.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
