import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart2,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Receipt,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { MONTHS_ID, type ClassRecapRow, type UserAccount } from '../types/finance';
import { formatRupiah } from '../utils/financeRules';
import type { NavSection } from '../utils/mobileNav';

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
  onNavigate: (section: NavSection) => void;
}

interface KpiTile {
  id: string;
  value: string;
  label: string;
  sublabel: string;
  bgClass: string;
  footerBgClass: string;
  target: NavSection;
  watermark: 'bars' | 'ppdb' | 'wallet' | 'receipt';
}

function formatCompactRupiah(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}rb`;
  return String(n);
}

const DAY_HEADERS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const DashboardView: React.FC<DashboardViewProps> = ({ user, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Chart state
  const [chartTab, setChartTab] = useState<'pos' | 'kelas'>('pos');
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  // Calendar state
  const today = useMemo(() => new Date(), []);
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth()); // 0-indexed
  const [selectedDay, setSelectedDay] = useState<number | null>(today.getDate());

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

  const paymentsByDate = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    if (!data) return map;
    for (const p of data.recentPayments) {
      const iso = (p.paymentDate || '').slice(0, 10);
      if (!iso) continue;
      const cur = map.get(iso) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total += p.amount;
      map.set(iso, cur);
    }
    return map;
  }, [data]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="h-28 bg-white/[0.06] border border-white/15 rounded-md animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 h-72 bg-white/[0.06] border border-white/15 rounded-md animate-pulse" />
          <div className="lg:col-span-4 h-72 bg-white/[0.06] border border-white/15 rounded-md animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 bg-rose-500/15 border border-rose-400/30 rounded-md text-sm text-rose-200">
        {error || 'Data tidak tersedia.'}
      </div>
    );
  }

  const { totals, classRecap, recentPayments } = data;
  const collectionRate =
    totals.grandBillTotal > 0
      ? Math.round((totals.grandPaidTotal / totals.grandBillTotal) * 100)
      : 0;

  const isAdmin = user.role === 'super_admin';
  const perms = user.effectivePermissions;
  const canPpdb = isAdmin || perms.includes('module_ppdb');
  const canSpp1 = isAdmin || perms.includes('module_spp_campus_1');
  const canSpp2 = isAdmin || perms.includes('module_spp_campus_2');
  const canPengembangan = isAdmin || perms.includes('module_pengembangan');

  const primaryReportSection: NavSection =
    isAdmin || perms.includes('module_reports')
      ? 'reports'
      : user.role === 'bendahara_ppdb'
      ? 'report_ppdb'
      : user.role === 'bendahara_spp_1'
      ? 'report_spp_1'
      : user.role === 'bendahara_spp_2'
      ? 'report_spp_2'
      : 'report_pengembangan';

  const sppTarget: NavSection = canSpp1
    ? 'spp_1'
    : canSpp2
    ? 'spp_2'
    : primaryReportSection;

  const ppdbTarget: NavSection = canPpdb ? 'ppdb' : primaryReportSection;
  const pengembanganTarget: NavSection = canPengembangan
    ? 'pengembangan'
    : primaryReportSection;

  const ppdbRemaining = Math.max(0, totals.ppdbNetTotal - totals.ppdbPaidTotal);
  const sppRemaining = Math.max(0, totals.sppTotal - totals.sppPaidTotal);
  const pengembanganRemaining = Math.max(
    0,
    totals.pengembanganTotal - totals.pengembanganPaidTotal
  );

  const tiles: KpiTile[] = [
    {
      id: 'paid-total',
      value: formatRupiah(totals.grandPaidTotal),
      label: 'Total Sudah Dibayar',
      sublabel: `Realisasi penerimaan ${collectionRate}%`,
      bgClass: 'bg-[#00a65a]',
      footerBgClass: 'bg-[#008d4c] hover:bg-[#007a42]',
      target: primaryReportSection,
      watermark: 'bars',
    },
    {
      id: 'ppdb-paid',
      value: formatRupiah(totals.ppdbPaidTotal),
      label: 'Penerimaan PPDB',
      sublabel: `Dari netto ${formatRupiah(totals.ppdbNetTotal)}`,
      bgClass: 'bg-[#00a7d0]',
      footerBgClass: 'bg-[#008fb3] hover:bg-[#007d9c]',
      target: ppdbTarget,
      watermark: 'ppdb',
    },
    {
      id: 'spp-paid',
      value: formatRupiah(totals.sppPaidTotal),
      label: 'Penerimaan SPP',
      sublabel: `Dari tagihan ${formatRupiah(totals.sppTotal)}`,
      bgClass: 'bg-[#f39c12]',
      footerBgClass: 'bg-[#d98a0d] hover:bg-[#c27b0a]',
      target: sppTarget,
      watermark: 'wallet',
    },
    {
      id: 'bill-total',
      value: formatRupiah(totals.grandBillTotal),
      label: 'Total Tagihan Netto',
      sublabel: 'PPDB + SPP + Pengembangan',
      bgClass: 'bg-[#1f2937]',
      footerBgClass: 'bg-[#111827] hover:bg-[#090d16]',
      target: primaryReportSection,
      watermark: 'bars',
    },
    {
      id: 'remaining-total',
      value: formatRupiah(totals.grandRemainingTotal),
      label: 'Sisa Tunggakan Aktif',
      sublabel: 'Akumulasi belum terbayar',
      bgClass: 'bg-[#dd4b39]',
      footerBgClass: 'bg-[#c23d2d] hover:bg-[#a93325]',
      target: primaryReportSection,
      watermark: 'bars',
    },
    {
      id: 'spp-remaining',
      value: formatRupiah(sppRemaining),
      label: 'Tunggakan SPP Aktif',
      sublabel: 'Kewajiban SPP belum lunas',
      bgClass: 'bg-[#e11d48]',
      footerBgClass: 'bg-[#be123c] hover:bg-[#9f1239]',
      target: sppTarget,
      watermark: 'receipt',
    },
    {
      id: 'pengembangan-paid',
      value: formatRupiah(totals.pengembanganPaidTotal),
      label: 'Dana Pengembangan',
      sublabel: `Tagihan ${formatRupiah(totals.pengembanganTotal)}`,
      bgClass: 'bg-[#ea580c]',
      footerBgClass: 'bg-[#c2410c] hover:bg-[#9a3412]',
      target: pengembanganTarget,
      watermark: 'wallet',
    },
    {
      id: 'scholarship-total',
      value: formatRupiah(totals.ppdbScholarshipTotal),
      label: 'Potongan Beasiswa PPDB',
      sublabel: `Dari bruto ${formatRupiah(totals.ppdbUniformTotal)}`,
      bgClass: 'bg-[#1f2937]',
      footerBgClass: 'bg-[#111827] hover:bg-[#090d16]',
      target: ppdbTarget,
      watermark: 'ppdb',
    },
  ];

  // Chart Series Data (real values only)
  const chartBars =
    chartTab === 'pos'
      ? [
          {
            label: 'PPDB & Seragam',
            paid: totals.ppdbPaidTotal,
            remaining: ppdbRemaining,
          },
          {
            label: 'SPP Bulanan',
            paid: totals.sppPaidTotal,
            remaining: sppRemaining,
          },
          {
            label: 'Pengembangan',
            paid: totals.pengembanganPaidTotal,
            remaining: pengembanganRemaining,
          },
        ]
      : classRecap.slice(0, 8).map((c) => ({
          label: c.className,
          paid: c.grandPaidTotal,
          remaining: c.grandRemainingTotal,
        }));

  const rawMax = Math.max(
    1,
    ...chartBars.flatMap((b) => [b.paid, b.remaining])
  );
  // Nice rounded upper bound
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const maxChartValue = Math.ceil(rawMax / magnitude) * magnitude;

  // Calendar grid generation
  const firstDayWeekday = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const calMonthLabel = `${MONTHS_ID[calMonth]?.label || ''} ${calYear}`;

  const goPrevMonth = () => {
    setSelectedDay(null);
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    setSelectedDay(null);
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setCalYear(today.getFullYear());
    setCalMonth(today.getMonth());
    setSelectedDay(today.getDate());
  };

  const selectedIso =
    selectedDay !== null
      ? `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(selectedDay).padStart(
          2,
          '0'
        )}`
      : null;
  const selectedDayStats = selectedIso ? paymentsByDate.get(selectedIso) : undefined;

  const renderTileWatermark = (kind: KpiTile['watermark']) => {
    const cls = 'w-14 h-14 text-black/15 pointer-events-none select-none shrink-0';
    if (kind === 'ppdb') return <GraduationCap className={cls} />;
    if (kind === 'wallet') return <Wallet className={cls} />;
    if (kind === 'receipt') return <Receipt className={cls} />;
    return <BarChart2 className={cls} />;
  };

  return (
    <div className="space-y-5">
      {/* Page Title & Breadcrumb Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-2xl font-bold text-white tracking-tight">Dashboard</h1>
            <span className="text-xs text-slate-400">
              {user.assignedCampus
                ? `Kampus ${user.assignedCampus} · ${totals.studentCount} siswa aktif`
                : isAdmin || perms.includes('module_reports')
                ? `Kampus 1 & Kampus 2 · ${totals.studentCount} siswa aktif`
                : `Modul Terotorisasi · ${totals.studentCount} siswa terkait`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Home</span>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-slate-200">Dashboard</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(primaryReportSection)}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[#3c8dbc] hover:bg-[#367fa9] text-white shadow-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Buka Laporan Resmi
          </button>
        </div>
      </div>

      {/* 8-Card Vibrant Color-Coded Admin KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {tiles.map((tile) => (
          <div
            key={tile.id}
            className={`kpi-tile ${tile.bgClass} text-white rounded-md shadow-xs overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5`}
          >
            <div className="p-4 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xl font-bold font-mono tabular-nums leading-tight truncate">
                  {tile.value}
                </div>
                <div className="text-xs font-semibold mt-1.5 text-white/95 truncate">
                  {tile.label}
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  {tile.sublabel}
                </div>
              </div>
              {renderTileWatermark(tile.watermark)}
            </div>

            <button
              type="button"
              onClick={() => onNavigate(tile.target)}
              className={`${tile.footerBgClass} w-full px-4 py-1.5 text-[11.5px] font-medium text-white/95 flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
            >
              <span>More info</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* 2-Column Row: Grafik Keuangan + Kalender (matching reference layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Grafik */}
        <div className="lg:col-span-8 bg-white/[0.06] border border-white/15 border-t-[3px] border-t-[#3c8dbc] rounded-md overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Grafik</h2>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-white/[0.05] border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setChartTab('pos');
                  setHoveredBarIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  chartTab === 'pos'
                    ? 'bg-[#3c8dbc] text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Pos Keuangan
              </button>
              <button
                type="button"
                onClick={() => {
                  setChartTab('kelas');
                  setHoveredBarIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  chartTab === 'kelas'
                    ? 'bg-[#3c8dbc] text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Per Kelas
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="text-xs font-semibold text-slate-200">
                Grafik Data Terbayar & Sisa Tunggakan ({chartTab === 'pos' ? 'Per Pos' : 'Per Kelas'})
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#22c55e] inline-block" />
                  Sudah Dibayar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#ef4444] inline-block" />
                  Sisa Tunggakan
                </span>
              </div>
            </div>

            {chartBars.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                Belum ada data tagihan untuk ditampilkan di grafik.
              </div>
            ) : (
              <div className="relative">
                {/* Gridlines + Y-axis labels */}
                <div className="flex gap-3">
                  <div className="w-12 sm:w-14 flex flex-col justify-between text-right text-[10px] font-mono tabular-nums text-slate-400 h-52 pb-6">
                    <span>{formatCompactRupiah(maxChartValue)}</span>
                    <span>{formatCompactRupiah(Math.round(maxChartValue * 0.75))}</span>
                    <span>{formatCompactRupiah(Math.round(maxChartValue * 0.5))}</span>
                    <span>{formatCompactRupiah(Math.round(maxChartValue * 0.25))}</span>
                    <span>0</span>
                  </div>

                  <div className="flex-1 relative h-52 pb-6 flex items-end justify-around gap-2 sm:gap-4 border-l border-b border-white/15 px-2">
                    {/* Horizontal dashed lines */}
                    {[0.25, 0.5, 0.75, 1].map((frac) => (
                      <div
                        key={frac}
                        aria-hidden="true"
                        className="absolute inset-x-0 border-t border-dashed border-white/10 pointer-events-none"
                        style={{ bottom: `calc(1.5rem + ${frac * 100}% * 0.85)` }}
                      />
                    ))}

                    {chartBars.map((bar, idx) => {
                      const paidHeightPct = Math.max(
                        bar.paid > 0 ? 4 : 0,
                        Math.min(100, Math.round((bar.paid / maxChartValue) * 100))
                      );
                      const remHeightPct = Math.max(
                        bar.remaining > 0 ? 4 : 0,
                        Math.min(100, Math.round((bar.remaining / maxChartValue) * 100))
                      );
                      const isHovered = hoveredBarIdx === idx;
                      return (
                        <div
                          key={bar.label}
                          onMouseEnter={() => setHoveredBarIdx(idx)}
                          onMouseLeave={() => setHoveredBarIdx(null)}
                          className="relative flex-1 max-w-[92px] h-full flex flex-col justify-end items-center group"
                        >
                          {isHovered && (
                            <div className="absolute -top-2 z-20 px-2.5 py-1.5 rounded bg-slate-900 text-white text-[10.5px] shadow-lg whitespace-nowrap pointer-events-none">
                              <div className="font-semibold mb-0.5">{bar.label}</div>
                              <div className="text-emerald-300 font-mono tabular-nums">
                                Bayar: {formatRupiah(bar.paid)}
                              </div>
                              <div className="text-rose-300 font-mono tabular-nums">
                                Sisa: {formatRupiah(bar.remaining)}
                              </div>
                            </div>
                          )}

                          <div className="w-full h-[85%] flex items-end justify-center gap-1 sm:gap-1.5">
                            <div
                              title={`Terbayar: ${formatRupiah(bar.paid)}`}
                              className="w-4 sm:w-6 bg-[#22c55e] hover:bg-[#16a34a] rounded-t-xs transition-all duration-300"
                              style={{ height: `${paidHeightPct}%` }}
                            />
                            <div
                              title={`Tunggakan: ${formatRupiah(bar.remaining)}`}
                              className="w-4 sm:w-6 bg-[#ef4444] hover:bg-[#dc2626] rounded-t-xs transition-all duration-300"
                              style={{ height: `${remHeightPct}%` }}
                            />
                          </div>

                          <div className="absolute -bottom-5 inset-x-0 text-center text-[10px] text-slate-300 truncate px-0.5">
                            {bar.label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Emerald Green AdminLTE Kalender */}
        <div className="lg:col-span-4 admin-calendar bg-[#00a65a] text-white rounded-md shadow-xs overflow-hidden flex flex-col justify-between">
          <div>
            <div className="px-4 py-3 flex items-center justify-between border-b border-white/15">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CalendarIcon className="w-4 h-4" />
                <span>Kalender</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={goPrevMonth}
                  aria-label="Bulan sebelumnya"
                  className="p-1 rounded bg-[#008d4c] hover:bg-[#007a42] text-white cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="px-2 py-0.5 rounded bg-[#008d4c] hover:bg-[#007a42] text-[11px] font-medium text-white cursor-pointer"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={goNextMonth}
                  aria-label="Bulan berikutnya"
                  className="p-1 rounded bg-[#008d4c] hover:bg-[#007a42] text-white cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="p-4">
              <div className="text-center text-sm font-bold mb-3">{calMonthLabel}</div>

              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-white/85 mb-1.5">
                {DAY_HEADERS.map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-xs font-mono tabular-nums">
                {Array.from({ length: firstDayWeekday }).map((_, i) => (
                  <div key={`empty-${i}`} className="h-8" />
                ))}

                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(
                    dayNum
                  ).padStart(2, '0')}`;
                  const isToday =
                    dayNum === today.getDate() &&
                    calMonth === today.getMonth() &&
                    calYear === today.getFullYear();
                  const isSelected = selectedDay === dayNum;
                  const hasPay = paymentsByDate.has(iso);

                  return (
                    <button
                      key={dayNum}
                      type="button"
                      onClick={() => setSelectedDay(dayNum)}
                      className={`h-8 rounded flex flex-col items-center justify-center transition-colors cursor-pointer relative ${
                        isSelected
                          ? 'bg-white text-[#008d4c] font-bold shadow-xs'
                          : isToday
                          ? 'bg-[#008d4c] ring-1 ring-white/60 text-white font-bold'
                          : 'hover:bg-[#008d4c]/80 text-white'
                      }`}
                    >
                      <span>{dayNum}</span>
                      {hasPay && (
                        <span
                          aria-hidden="true"
                          className={`w-3 h-0.5 rounded-full mt-0.5 ${
                            isSelected ? 'bg-[#008d4c]' : 'bg-amber-300'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-[#008d4c] text-[11px] text-white/95 flex items-center justify-between gap-2">
            {selectedDay ? (
              selectedDayStats ? (
                <span>
                  Tgl {selectedDay}: {selectedDayStats.count} pembayaran (
                  <span className="font-mono font-semibold tabular-nums">
                    {formatRupiah(selectedDayStats.total)}
                  </span>
                  )
                </span>
              ) : (
                <span>Tgl {selectedDay}: Tidak ada pembayaran terbaru</span>
              )
            ) : (
              <span>Ketuk tanggal untuk melihat ringkasan</span>
            )}
          </div>
        </div>
      </div>

      {/* Rekapitulasi Tagihan Per Kelas */}
      <div className="bg-white/[0.06] border border-white/15 border-t-[3px] border-t-[#00a65a] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Rekapitulasi Tagihan Per Kelas</h3>
          <span className="text-xs text-slate-300 tabular-nums">
            {classRecap.length} Kelas Aktif
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-2.5">Kelas</th>
                <th className="text-left font-semibold px-4 py-2.5">Kampus</th>
                <th className="text-right font-semibold px-4 py-2.5">Siswa</th>
                <th className="text-right font-semibold px-4 py-2.5">PPDB Net</th>
                <th className="text-right font-semibold px-4 py-2.5">SPP</th>
                <th className="text-right font-semibold px-4 py-2.5">Pengembangan</th>
                <th className="text-right font-semibold px-4 py-2.5">Terbayar</th>
                <th className="text-right font-semibold px-4 py-2.5">Tunggakan</th>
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

      {/* Riwayat Pembayaran Terbaru */}
      <div className="bg-white/[0.06] border border-white/15 border-t-[3px] border-t-[#f39c12] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10">
          <h3 className="text-sm font-semibold text-white">Riwayat Pembayaran Terbaru</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
              <tr>
                <th className="text-left font-semibold px-4 py-2.5">No. Kwitansi</th>
                <th className="text-left font-semibold px-4 py-2.5">Tanggal</th>
                <th className="text-left font-semibold px-4 py-2.5">Siswa</th>
                <th className="text-left font-semibold px-4 py-2.5">Pos</th>
                <th className="text-left font-semibold px-4 py-2.5">Metode</th>
                <th className="text-right font-semibold px-4 py-2.5">Nominal</th>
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
