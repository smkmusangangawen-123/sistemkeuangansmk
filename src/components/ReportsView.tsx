import React, { useEffect, useState } from 'react';
import { Building2, Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import {
  MONTHS_ID,
  type ClassRecapRow,
  type IntegratedStudentSummary,
  type Major,
  type ReportScope,
  type SchoolClass,
  type SchoolProfile,
  type UserAccount,
} from '../types/finance';
import { formatRupiah } from '../utils/financeRules';
import {
  formatStatusLabelId,
  getStudentBillItemLines,
  groupStudentsByClass,
} from '../utils/classRecap';
import { SignatureBlockPreview } from './SignatureBlockPreview';

interface ReportsViewProps {
  scope: ReportScope;
  user: UserAccount;
  majors: Major[];
  classes: SchoolClass[];
}

interface ReportResponse {
  report: {
    scope: ReportScope;
    students: IntegratedStudentSummary[];
    classRecap: ClassRecapRow[];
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
  };
  schoolProfile: SchoolProfile;
}

const SCOPE_HEADERS: Record<
  ReportScope,
  {
    title: string;
    subtitle: string;
    classTitle: string;
    studentTitle: string;
    treasurerTitle: string;
  }
> = {
  ppdb: {
    title: 'Laporan PPDB & Seragam Siswa',
    subtitle: 'Rekapitulasi seragam, potongan beasiswa PPDB, dan status pelunasan siswa baru.',
    classTitle: 'LAPORAN REKAPITULASI PPDB & SERAGAM PER KELAS',
    studentTitle: 'KARTU TAGIHAN PPDB & SERAGAM SISWA',
    treasurerTitle: 'Bendahara PPDB',
  },
  spp_1: {
    title: 'Laporan SPP Kampus 1',
    subtitle: 'Rekapitulasi tagihan dan pembayaran SPP bulanan khusus siswa Kampus 1.',
    classTitle: 'LAPORAN REKAPITULASI SPP KAMPUS 1 PER KELAS',
    studentTitle: 'KARTU TAGIHAN SPP SISWA (KAMPUS 1)',
    treasurerTitle: 'Bendahara SPP Kampus 1',
  },
  spp_2: {
    title: 'Laporan SPP Kampus 2',
    subtitle: 'Rekapitulasi tagihan dan pembayaran SPP bulanan khusus siswa Kampus 2.',
    classTitle: 'LAPORAN REKAPITULASI SPP KAMPUS 2 PER KELAS',
    studentTitle: 'KARTU TAGIHAN SPP SISWA (KAMPUS 2)',
    treasurerTitle: 'Bendahara SPP Kampus 2',
  },
  pengembangan: {
    title: 'Laporan Dana Pengembangan',
    subtitle: 'Rekapitulasi tagihan dan angsuran dana pengembangan gedung & kegiatan.',
    classTitle: 'LAPORAN REKAPITULASI DANA PENGEMBANGAN PER KELAS',
    studentTitle: 'KARTU TAGIHAN DANA PENGEMBANGAN SISWA',
    treasurerTitle: 'Bendahara Pengembangan',
  },
  terpadu: {
    title: 'Laporan Keuangan Terpadu & Export Dokumen Resmi',
    subtitle: 'Integrasi tagihan PPDB, Beasiswa, SPP Kampus 1 & 2, serta Pengembangan.',
    classTitle: 'LAPORAN REKAPITULASI TAGIHAN KEUANGAN TERPADU PER KELAS',
    studentTitle: 'KARTU TAGIHAN & RINCIAN KEUANGAN TERPADU SISWA',
    treasurerTitle: 'Bendahara Utama',
  },
};

export const ReportsView: React.FC<ReportsViewProps> = ({
  scope,
  user,
  majors,
  classes,
}) => {
  const lockedCampus =
    scope === 'spp_1' || user.role === 'bendahara_spp_1'
      ? '1'
      : scope === 'spp_2' || user.role === 'bendahara_spp_2'
      ? '2'
      : '';

  const [month, setMonth] = useState<string>('');
  const [year, setYear] = useState<string>('2026');
  const [campus, setCampus] = useState<string>(lockedCampus);
  const [majorId, setMajorId] = useState<string>('');
  const [classId, setClassId] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  const [mode, setMode] = useState<'student' | 'class'>('student');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');

  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState('');

  const isCampusLocked = lockedCampus !== '';
  const scopeInfo = SCOPE_HEADERS[scope];

  function buildQueryString(includeStudentId = true) {
    const params = new URLSearchParams();
    params.set('scope', scope);
    if (month) params.set('month', month);
    if (year) params.set('year', year);
    if (campus) params.set('campus', campus);
    if (majorId) params.set('majorId', majorId);
    if (classId) params.set('classId', classId);
    if (status) params.set('status', status);
    if (includeStudentId && mode === 'student' && selectedStudentId) {
      params.set('studentId', selectedStudentId);
    }
    params.set('mode', mode);
    return params.toString();
  }

  async function loadReport() {
    setLoading(true);
    try {
      const qs = buildQueryString(true);
      const res = await apiRequest<ReportResponse>(`/api/reports/integrated?${qs}`);
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setCampus(lockedCampus);
    setClassId('');
    setSelectedStudentId('');
  }, [scope, lockedCampus]);

  useEffect(() => {
    loadReport();
  }, [scope, month, year, campus, majorId, classId, status, mode, selectedStudentId]);

  async function handleExport(format: 'pdf' | 'xlsx' | 'docx') {
    setExporting(format);
    setError('');
    try {
      const qs = buildQueryString(true);
      await downloadAuthorizedFile(
        `/api/reports/export/${format}?${qs}`,
        `Laporan_${scope}_${mode}.${format}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Gagal mengunduh file ${format.toUpperCase()}.`
      );
    } finally {
      setExporting(null);
    }
  }

  const todayFormatted = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const visibleClasses = campus
    ? classes.filter((c) => String(c.campus) === campus)
    : classes;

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
      <div className="flex items-center gap-5 pb-4 border-b-4 border-double border-slate-900">
        {profile.logoData ? (
          <img
            src={profile.logoData}
            alt="Logo Sekolah"
            referrerPolicy="no-referrer"
            className="w-20 h-20 object-contain shrink-0"
          />
        ) : (
          <div className="w-20 h-20 bg-slate-100 border border-slate-300 rounded flex items-center justify-center shrink-0">
            <Building2 className="w-8 h-8 text-slate-500" />
          </div>
        )}
        <div className="flex-1 text-center">
          {profile.foundationName?.trim() && (
            <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
              {profile.foundationName}
            </p>
          )}
          {profile.schoolName?.trim() && (
            <h3 className="text-xl font-bold text-slate-900 tracking-tight uppercase">
              {profile.schoolName}
            </h3>
          )}
          {contactLine1 && <p className="text-xs text-slate-600 mt-0.5">{contactLine1}</p>}
          {contactLine2 && <p className="text-xs text-slate-600">{contactLine2}</p>}
        </div>
      </div>
    );
  };

  const renderSignatures = (profile: SchoolProfile) => (
    <SignatureBlockPreview
      profile={profile}
      dateCityLine={
        profile.city?.trim() ? `${profile.city.trim()}, ${todayFormatted}` : todayFormatted
      }
      treasurerTitle={scopeInfo.treasurerTitle}
      treasurerName={user.role === 'super_admin' ? profile.mainTreasurerName : user.name}
      treasurerNip={user.role === 'super_admin' ? profile.mainTreasurerNip : user.nipNiy}
    />
  );

  const selectClass =
    'w-full px-2.5 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white focus:outline-none focus:border-blue-400 disabled:opacity-50';

  return (
    <div className="space-y-6">
      {/* Header & Export Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-white">{scopeInfo.title}</h2>
          <p className="text-sm text-slate-300 mt-0.5">{scopeInfo.subtitle}</p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('pdf')}
            className="px-3 py-1.5 text-xs font-medium bg-rose-600/90 hover:bg-rose-600 text-white rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting === 'pdf' ? 'Menyusun PDF...' : 'Export PDF'}
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('xlsx')}
            className="px-3 py-1.5 text-xs font-medium bg-emerald-600/90 hover:bg-emerald-600 text-white rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exporting === 'xlsx' ? 'Menyusun Excel...' : 'Export Excel'}
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('docx')}
            className="btn-gradient px-3 py-1.5 text-xs font-medium rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            {exporting === 'docx' ? 'Menyusun Word...' : 'Export Word'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-100 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
        </div>
      </div>

      {/* Filters & Mode Switcher */}
      <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-white/[0.05] border border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('student')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer ${
                mode === 'student'
                  ? 'btn-gradient text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Kartu Tagihan Per Siswa (1 Kop & TTD / Siswa)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('class');
                setSelectedStudentId('');
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer ${
                mode === 'class'
                  ? 'btn-gradient text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Laporan Rekap Per Kelas
            </button>
          </div>

          <div className="text-xs text-slate-300">
            Menampilkan{' '}
            <span className="font-mono font-semibold text-white">
              {mode === 'class'
                ? `${data?.report.classRecap.length || 0} kelas`
                : `${data?.report.students.length || 0} kartu siswa`}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {scope !== 'ppdb' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Bulan</label>
              <select
                aria-label="Filter Bulan Laporan"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className={selectClass}
              >
                <option value="">Semua Bulan</option>
                {MONTHS_ID.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Tahun</label>
            <select
              aria-label="Filter Tahun Laporan"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={`${selectClass} font-mono`}
            >
              <option value="">Semua Tahun</option>
              <option value="2025">2025</option>
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Kampus</label>
            <select
              aria-label="Filter Kampus Laporan"
              value={campus}
              disabled={isCampusLocked}
              onChange={(e) => {
                setCampus(e.target.value);
                setClassId('');
              }}
              className={selectClass}
            >
              <option value="">Semua Kampus</option>
              <option value="1">Kampus 1</option>
              <option value="2">Kampus 2</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Jurusan</label>
            <select
              aria-label="Filter Jurusan Laporan"
              value={majorId}
              onChange={(e) => setMajorId(e.target.value)}
              className={selectClass}
            >
              <option value="">Semua Jurusan</option>
              {majors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Kelas</label>
            <select
              aria-label="Filter Kelas Laporan"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setSelectedStudentId('');
              }}
              className={selectClass}
            >
              <option value="">Semua Kelas</option>
              {visibleClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (K{c.campus})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Status</label>
            <select
              aria-label="Filter Status Pembayaran Laporan"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className={selectClass}
            >
              <option value="">Semua Status</option>
              <option value="lunas">Lunas</option>
              <option value="cicilan">Cicilan</option>
              <option value="belum_lunas">Belum Lunas</option>
            </select>
          </div>

          {mode === 'student' && data && (
            <div className={scope === 'ppdb' ? 'col-span-1' : 'col-span-2 sm:col-span-3 lg:col-span-6'}>
              <label className="block text-xs font-medium text-slate-300 mb-1 truncate">
                {scope === 'ppdb'
                  ? 'Siswa (Opsional)'
                  : 'Filter Siswa Spesifik (Opsional — kosongkan untuk cetak semua siswa per halaman)'}
              </label>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Pilih Siswa Spesifik"
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full max-w-md px-2.5 py-1.5 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white focus:outline-none focus:border-blue-400"
                >
                  <option value="">Semua Siswa ({data.report.students.length})</option>
                  {data.report.students.map((s) => (
                    <option key={s.studentId} value={s.studentId}>
                      {s.fullName} ({s.nisn}) — {s.className}
                    </option>
                  ))}
                </select>
                {selectedStudentId && (
                  <button
                    type="button"
                    onClick={() => setSelectedStudentId('')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.06] border border-white/15 rounded-xl hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-500/15 border border-rose-400/30 rounded-xl text-sm text-rose-200 no-print">
          {error}
        </div>
      )}

      {/* OFFICIAL DOCUMENT PREVIEW (Crisp White Official Paper Sheet) */}
      {loading || !data ? (
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-12 text-center text-sm text-slate-300">
          Menyusun pratinjau dokumen laporan...
        </div>
      ) : mode === 'class' ? (
        (() => {
          const classGroups = groupStudentsByClass(data.report.classRecap, data.report.students);
          const renderStatusBadge = (stStatus: 'lunas' | 'cicilan' | 'belum_lunas') => (
            <span
              className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                stStatus === 'lunas'
                  ? 'bg-emerald-100 text-emerald-800'
                  : stStatus === 'cicilan'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              {formatStatusLabelId(stStatus)}
            </span>
          );

          return (
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl shadow-[0_25px_50px_-12px_rgba(0,0,0,0.45)] p-6 sm:p-8 print-only-area space-y-6">
              {renderKopSurat(data.schoolProfile)}

              <div className="text-center">
                <h4 className="text-base font-bold text-slate-900 uppercase">
                  {scopeInfo.classTitle}
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  {campus ? `Kampus ${campus}` : 'Kampus 1 & Kampus 2'} ·{' '}
                  {month
                    ? `Bulan ${MONTHS_ID.find((m) => String(m.value) === month)?.label}`
                    : 'Semua Bulan'}{' '}
                  {year || ''}
                </p>
              </div>

              {classGroups.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-xl bg-slate-50">
                  Tidak ada data siswa atau kelas yang sesuai filter laporan.
                </div>
              ) : (
                <div className="space-y-6">
                  {classGroups.map(({ classInfo, students: classStudents }, cIdx) => (
                    <section key={classInfo.classId} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-100 border border-slate-300 rounded-lg">
                        <div className="text-xs font-bold text-slate-900">
                          {cIdx + 1}. Kelas {classInfo.className} · Kampus {classInfo.campus}
                          {classInfo.majorName ? ` (${classInfo.majorName})` : ''}
                        </div>
                        <div className="text-[11px] font-medium text-slate-600">
                          {classStudents.length} Siswa · {classInfo.lunasCount} Lunas
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        {scope === 'ppdb' ? (
                          <table className="w-full text-xs border-collapse border border-slate-300">
                            <thead className="bg-slate-900 text-white">
                              <tr>
                                <th className="border border-slate-700 px-2.5 py-2 text-center w-10">No</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">NISN / NIS</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">Nama Siswa</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">Rincian Seragam &amp; Item</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Beasiswa PPDB</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Tagihan Netto</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Sudah Dibayar</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Sisa Tunggakan</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-center">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {classStudents.map((st, sIdx) => {
                                const billLines = getStudentBillItemLines(st, 'ppdb');
                                return (
                                  <tr key={st.studentId} className="even:bg-slate-50 align-top">
                                    <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">{sIdx + 1}</td>
                                    <td className="border border-slate-300 px-2.5 py-2 font-mono whitespace-nowrap">
                                      {st.nisn} / {st.nis}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 font-medium text-slate-900">
                                      {st.fullName}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-[11px] text-slate-700">
                                      {billLines.length === 0 ? (
                                        <span className="text-slate-400 italic">Belum ada tagihan seragam</span>
                                      ) : (
                                        <ul className="space-y-0.5">
                                          {billLines.map((line, li) => (
                                            <li key={li}>• {line}</li>
                                          ))}
                                        </ul>
                                      )}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-amber-800 whitespace-nowrap">
                                      {formatRupiah(st.ppdbScholarshipTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                      {formatRupiah(st.ppdbNetTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                                      {formatRupiah(st.grandPaidTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-rose-800 font-semibold whitespace-nowrap">
                                      {formatRupiah(st.grandRemainingTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-center whitespace-nowrap">
                                      {renderStatusBadge(st.overallStatus)}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-slate-100 font-bold">
                                <td colSpan={4} className="border border-slate-300 px-2.5 py-2">
                                  SUBTOTAL KELAS {classInfo.className} ({classInfo.studentCount} Siswa)
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-amber-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.ppdbScholarshipTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.ppdbNetTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandPaidTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandRemainingTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-center text-[11px] text-slate-600">
                                  {classInfo.lunasCount}/{classInfo.studentCount} Lunas
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        ) : scope === 'spp_1' || scope === 'spp_2' || scope === 'pengembangan' ? (
                          <table className="w-full text-xs border-collapse border border-slate-300">
                            <thead className="bg-slate-900 text-white">
                              <tr>
                                <th className="border border-slate-700 px-2.5 py-2 text-center w-10">No</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">NISN / NIS</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">Nama Siswa</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-left">Rincian Tagihan</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">
                                  {scope === 'pengembangan' ? 'Tagihan Pengembangan' : 'Tagihan SPP'}
                                </th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Sudah Dibayar</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-right">Sisa Tunggakan</th>
                                <th className="border border-slate-700 px-2.5 py-2 text-center">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {classStudents.map((st, sIdx) => {
                                const billLines = getStudentBillItemLines(st, scope);
                                return (
                                  <tr key={st.studentId} className="even:bg-slate-50 align-top">
                                    <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">{sIdx + 1}</td>
                                    <td className="border border-slate-300 px-2.5 py-2 font-mono whitespace-nowrap">
                                      {st.nisn} / {st.nis}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 font-medium text-slate-900">
                                      {st.fullName}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-[11px] text-slate-700">
                                      {billLines.length === 0 ? (
                                        <span className="text-slate-400 italic">Belum ada tagihan</span>
                                      ) : (
                                        <ul className="space-y-0.5">
                                          {billLines.map((line, li) => (
                                            <li key={li}>• {line}</li>
                                          ))}
                                        </ul>
                                      )}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                      {formatRupiah(st.grandBillTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                                      {formatRupiah(st.grandPaidTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-rose-800 font-semibold whitespace-nowrap">
                                      {formatRupiah(st.grandRemainingTotal)}
                                    </td>
                                    <td className="border border-slate-300 px-2.5 py-2 text-center whitespace-nowrap">
                                      {renderStatusBadge(st.overallStatus)}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-slate-100 font-bold">
                                <td colSpan={4} className="border border-slate-300 px-2.5 py-2">
                                  SUBTOTAL KELAS {classInfo.className} ({classInfo.studentCount} Siswa)
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.grandBillTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandPaidTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandRemainingTotal)}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-2 text-center text-[11px] text-slate-600">
                                  {classInfo.lunasCount}/{classInfo.studentCount} Lunas
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        ) : (
                          <table className="w-full text-xs border-collapse border border-slate-300">
                            <thead className="bg-slate-900 text-white">
                              <tr>
                                <th className="border border-slate-700 px-2 py-2 text-center w-10">No</th>
                                <th className="border border-slate-700 px-2 py-2 text-left">NISN / NIS</th>
                                <th className="border border-slate-700 px-2 py-2 text-left">Nama Siswa</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">PPDB Net</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">Beasiswa</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">SPP</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">Pengembangan</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">Total Tagihan</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">Sudah Dibayar</th>
                                <th className="border border-slate-700 px-2 py-2 text-right">Sisa Tunggakan</th>
                                <th className="border border-slate-700 px-2 py-2 text-center">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {classStudents.map((st, sIdx) => (
                                <tr key={st.studentId} className="even:bg-slate-50">
                                  <td className="border border-slate-300 px-2 py-2 text-center font-mono">{sIdx + 1}</td>
                                  <td className="border border-slate-300 px-2 py-2 font-mono whitespace-nowrap">
                                    {st.nisn} / {st.nis}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 font-medium text-slate-900">
                                    {st.fullName}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatRupiah(st.ppdbNetTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-amber-800 whitespace-nowrap">
                                    {formatRupiah(st.ppdbScholarshipTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatRupiah(st.sppTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatRupiah(st.pengembanganTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                    {formatRupiah(st.grandBillTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                                    {formatRupiah(st.grandPaidTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-rose-800 font-semibold whitespace-nowrap">
                                    {formatRupiah(st.grandRemainingTotal)}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-2 text-center whitespace-nowrap">
                                    {renderStatusBadge(st.overallStatus)}
                                  </td>
                                </tr>
                              ))}
                              <tr className="bg-slate-100 font-bold">
                                <td colSpan={3} className="border border-slate-300 px-2 py-2">
                                  SUBTOTAL KELAS {classInfo.className} ({classInfo.studentCount} Siswa)
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.ppdbNetTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-amber-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.ppdbScholarshipTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.sppTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.pengembanganTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatRupiah(classInfo.grandBillTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandPaidTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                                  {formatRupiah(classInfo.grandRemainingTotal)}
                                </td>
                                <td className="border border-slate-300 px-2 py-2 text-center text-[11px] text-slate-600">
                                  {classInfo.lunasCount}/{classInfo.studentCount} Lunas
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>
                    </section>
                  ))}

                  {/* GRAND TOTAL KESELURUHAN */}
                  <div className="overflow-x-auto">
                    {scope === 'ppdb' ? (
                      <table className="w-full text-xs border-collapse border border-slate-400">
                        <tbody>
                          <tr className="bg-slate-200 font-bold text-slate-900">
                            <td className="border border-slate-400 px-3 py-2.5">
                              TOTAL KESELURUHAN ({data.report.totals.studentCount} Siswa · {classGroups.length} Kelas)
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              Beasiswa: {formatRupiah(data.report.totals.ppdbScholarshipTotal)}
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              Tagihan Netto: {formatRupiah(data.report.totals.ppdbNetTotal)}
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                              Dibayar: {formatRupiah(data.report.totals.grandPaidTotal)}
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                              Tunggakan: {formatRupiah(data.report.totals.grandRemainingTotal)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    ) : scope === 'spp_1' || scope === 'spp_2' || scope === 'pengembangan' ? (
                      <table className="w-full text-xs border-collapse border border-slate-400">
                        <tbody>
                          <tr className="bg-slate-200 font-bold text-slate-900">
                            <td className="border border-slate-400 px-3 py-2.5">
                              TOTAL KESELURUHAN ({data.report.totals.studentCount} Siswa · {classGroups.length} Kelas)
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              Total Tagihan: {formatRupiah(data.report.totals.grandBillTotal)}
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                              Dibayar: {formatRupiah(data.report.totals.grandPaidTotal)}
                            </td>
                            <td className="border border-slate-400 px-3 py-2.5 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                              Tunggakan: {formatRupiah(data.report.totals.grandRemainingTotal)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full text-xs border-collapse border border-slate-400">
                        <tbody>
                          <tr className="bg-slate-200 font-bold text-slate-900">
                            <td className="border border-slate-400 px-2.5 py-2.5">
                              TOTAL KESELURUHAN ({data.report.totals.studentCount} Siswa · {classGroups.length} Kelas)
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              PPDB: {formatRupiah(data.report.totals.ppdbNetTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums text-amber-900 whitespace-nowrap">
                              Beasiswa: {formatRupiah(data.report.totals.ppdbScholarshipTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              SPP: {formatRupiah(data.report.totals.sppTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              Pengembangan: {formatRupiah(data.report.totals.pengembanganTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              Tagihan: {formatRupiah(data.report.totals.grandBillTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                              Dibayar: {formatRupiah(data.report.totals.grandPaidTotal)}
                            </td>
                            <td className="border border-slate-400 px-2.5 py-2.5 text-right font-mono tabular-nums text-rose-900 whitespace-nowrap">
                              Tunggakan: {formatRupiah(data.report.totals.grandRemainingTotal)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {renderSignatures(data.schoolProfile)}
            </div>
          );
        })()
      ) : (
        /* MODE PER SISWA: SETIAP SATU SISWA MEMILIKI KOP SURAT + RINCIAN + TTD KEPSEK & BENDAHARA */
        <div className="space-y-6">
          {data.report.students.length === 0 ? (
            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-12 text-center text-sm text-slate-300">
              Tidak ada data siswa yang sesuai filter laporan.
            </div>
          ) : (
            data.report.students.map((student) => {
              const items = student.lineItems || [];
              return (
                <article
                  key={student.studentId}
                  data-testid="student-report-card"
                  className="bg-white text-slate-900 border border-slate-200 rounded-2xl shadow-[0_25px_50px_-12px_rgba(0,0,0,0.45)] p-6 sm:p-8 print-only-area print:break-after-page space-y-5"
                >
                  {renderKopSurat(data.schoolProfile)}

                  <div className="text-center">
                    <h4 className="text-base font-bold text-slate-900 uppercase">
                      {scopeInfo.studentTitle}
                    </h4>
                  </div>

                  {/* Identitas Siswa */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                    <div className="space-y-1">
                      <div className="flex">
                        <span className="w-28 text-slate-500">Nama Siswa</span>
                        <span className="font-semibold text-slate-900">: {student.fullName}</span>
                      </div>
                      <div className="flex">
                        <span className="w-28 text-slate-500">NISN / NIS</span>
                        <span className="font-mono text-slate-900">
                          : {student.nisn} / {student.nis}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex">
                        <span className="w-28 text-slate-500">Kelas / Jurusan</span>
                        <span className="font-medium text-slate-900">
                          : {student.className} ({student.majorName})
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-28 text-slate-500">Lokasi Kampus</span>
                        <span className="font-medium text-slate-900">
                          : Kampus {student.campus}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Tabel Rincian Tagihan Per Siswa */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse border border-slate-300">
                      <thead className="bg-slate-900 text-white">
                        <tr>
                          <th className="border border-slate-700 px-2.5 py-2 text-center w-10">No</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-left">
                            Uraian Tagihan / Item
                          </th>
                          <th className="border border-slate-700 px-2.5 py-2 text-right">Nominal</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-right">Terbayar</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-right">
                            Sisa Tunggakan
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="border border-slate-300 px-3 py-4 text-center text-slate-500"
                            >
                              Belum ada item tagihan tercatat untuk siswa ini pada modul ini.
                            </td>
                          </tr>
                        ) : (
                          items.map((it, idx) => (
                            <tr key={idx} className="even:bg-slate-50">
                              <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">
                                {idx + 1}
                              </td>
                              <td className="border border-slate-300 px-2.5 py-2">
                                <div className="font-medium text-slate-900">{it.label}</div>
                                {it.sublabel && (
                                  <div className="text-[11px] text-slate-500">{it.sublabel}</div>
                                )}
                              </td>
                              <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums">
                                {it.discount && it.discount > 0 && it.netAmount < 0
                                  ? `-${formatRupiah(it.discount)}`
                                  : formatRupiah(it.netAmount)}
                              </td>
                              <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-emerald-800">
                                {scope === 'ppdb' ? '-' : formatRupiah(it.paidAmount)}
                              </td>
                              <td className="border border-slate-300 px-2.5 py-2 text-right font-mono tabular-nums text-rose-800">
                                {scope === 'ppdb' ? '-' : formatRupiah(it.remainingAmount)}
                              </td>
                            </tr>
                          ))
                        )}
                        <tr className="bg-slate-100 font-bold">
                          <td colSpan={2} className="border border-slate-300 px-2.5 py-2.5">
                            TOTAL TAGIHAN · STATUS:{' '}
                            <span
                              className={
                                student.overallStatus === 'lunas'
                                  ? 'text-emerald-700'
                                  : student.overallStatus === 'cicilan'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                              }
                            >
                              {student.overallStatus === 'lunas'
                                ? 'LUNAS'
                                : student.overallStatus === 'cicilan'
                                ? 'CICILAN'
                                : 'BELUM LUNAS'}
                            </span>
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2.5 text-right font-mono tabular-nums">
                            {formatRupiah(student.grandBillTotal)}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2.5 text-right font-mono tabular-nums text-emerald-800">
                            {formatRupiah(student.grandPaidTotal)}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-2.5 text-right font-mono tabular-nums text-rose-800">
                            {formatRupiah(student.grandRemainingTotal)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {renderSignatures(data.schoolProfile)}
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
