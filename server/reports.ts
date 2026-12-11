import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import type {
  CampusNumber,
  ClassRecapRow,
  IntegratedStudentSummary,
  PaymentStatus,
  ReportScope,
  SchoolProfile,
  StudentReportLineItem,
} from '../src/types/finance';
import {
  getStudentBillItemLines,
  groupStudentsByClass,
} from '../src/utils/classRecap';
import { computePaymentStatus, formatRupiah } from '../src/utils/financeRules';
import {
  computePdfSignatureGeometry,
  normalizeSignatureLayout,
} from '../src/utils/signatureLayout';
import type { AuthenticatedUser } from './auth';
import { db } from './db';

export interface ReportFilterParams {
  scope?: ReportScope;
  month?: number | null;
  year?: number | null;
  campus?: CampusNumber | null;
  majorId?: number | null;
  classId?: number | null;
  status?: PaymentStatus | null;
  studentId?: number | null;
}

export interface IntegratedReportResult {
  scope: ReportScope;
  filters: ReportFilterParams;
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
}

export async function getSchoolProfile(): Promise<SchoolProfile> {
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM school_profile WHERE id = 1')) || {};
  return {
    id: Number(row.id || 1),
    schoolName: String(row.school_name || ''),
    foundationName: String(row.foundation_name || ''),
    npsn: String(row.npsn || ''),
    address: String(row.address || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    website: String(row.website || ''),
    city: String(row.city || ''),
    headmasterName: String(row.headmaster_name || ''),
    headmasterNip: String(row.headmaster_nip || ''),
    mainTreasurerName: String(row.main_treasurer_name || ''),
    mainTreasurerNip: String(row.main_treasurer_nip || ''),
    logoData: row.logo_data ? String(row.logo_data) : null,
    headmasterSignatureData: row.headmaster_signature_data
      ? String(row.headmaster_signature_data)
      : null,
    treasurerSignatureData: row.treasurer_signature_data
      ? String(row.treasurer_signature_data)
      : null,
    stampData: row.stamp_data ? String(row.stamp_data) : null,
    signatureLayout: normalizeSignatureLayout(row.signature_layout),
    updatedAt: String(row.updated_at || ''),
  };
}

export function getScopeMeta(scope: ReportScope): {
  classTitle: string;
  studentTitle: string;
  treasurerTitle: string;
} {
  switch (scope) {
    case 'ppdb':
      return {
        classTitle: 'LAPORAN REKAPITULASI PPDB & SERAGAM PER KELAS',
        studentTitle: 'KARTU TAGIHAN PPDB & SERAGAM SISWA',
        treasurerTitle: 'Bendahara PPDB',
      };
    case 'spp_1':
      return {
        classTitle: 'LAPORAN REKAPITULASI SPP KAMPUS 1 PER KELAS',
        studentTitle: 'KARTU TAGIHAN SPP SISWA (KAMPUS 1)',
        treasurerTitle: 'Bendahara SPP Kampus 1',
      };
    case 'spp_2':
      return {
        classTitle: 'LAPORAN REKAPITULASI SPP KAMPUS 2 PER KELAS',
        studentTitle: 'KARTU TAGIHAN SPP SISWA (KAMPUS 2)',
        treasurerTitle: 'Bendahara SPP Kampus 2',
      };
    case 'pengembangan':
      return {
        classTitle: 'LAPORAN REKAPITULASI DANA PENGEMBANGAN PER KELAS',
        studentTitle: 'KARTU TAGIHAN DANA PENGEMBANGAN SISWA',
        treasurerTitle: 'Bendahara Pengembangan',
      };
    case 'terpadu':
    default:
      return {
        classTitle: 'LAPORAN REKAPITULASI TAGIHAN KEUANGAN TERPADU PER KELAS',
        studentTitle: 'KARTU TAGIHAN & RINCIAN KEUANGAN TERPADU SISWA',
        treasurerTitle: 'Bendahara Utama',
      };
  }
}

export async function queryIntegratedReport(
  filters: ReportFilterParams,
  requestingUser: AuthenticatedUser
): Promise<IntegratedReportResult> {
  const scope: ReportScope = filters.scope || 'terpadu';
  const effectiveFilters: ReportFilterParams = { ...filters, scope };

  // Enforce strict campus locks
  if (scope === 'spp_1' || requestingUser.role === 'bendahara_spp_1') {
    effectiveFilters.campus = 1;
  } else if (scope === 'spp_2' || requestingUser.role === 'bendahara_spp_2') {
    effectiveFilters.campus = 2;
  }

  const conditions: string[] = ["s.status = 'aktif'"];
  const params: unknown[] = [];

  if (effectiveFilters.campus) {
    conditions.push('s.campus = ?');
    params.push(effectiveFilters.campus);
  }
  if (effectiveFilters.majorId) {
    conditions.push('s.major_id = ?');
    params.push(effectiveFilters.majorId);
  }
  if (effectiveFilters.classId) {
    conditions.push('s.class_id = ?');
    params.push(effectiveFilters.classId);
  }
  if (effectiveFilters.studentId) {
    conditions.push('s.id = ?');
    params.push(effectiveFilters.studentId);
  }
  if (scope === 'ppdb') {
    conditions.push('(s.is_ppdb_new = 1 OR EXISTS (SELECT 1 FROM ppdb_orders po WHERE po.student_id = s.id))');
  }

  const billWhere: string[] = [];
  const billParams: unknown[] = [];
  if (effectiveFilters.month) {
    billWhere.push('(b.billing_month = ? OR b.billing_month IS NULL)');
    billParams.push(effectiveFilters.month);
  }
  if (effectiveFilters.year) {
    billWhere.push('b.billing_year = ?');
    billParams.push(effectiveFilters.year);
  }
  const billWhereSql = billWhere.length > 0 ? `WHERE ${billWhere.join(' AND ')}` : '';

  const [studentRows, allBills, ppdbOrders, ppdbOrderItems] = await Promise.all([
    db.all<{
      id: number;
      nisn: string;
      nis: string;
      full_name: string;
      campus: CampusNumber;
      class_id: number;
      class_name: string;
      major_id: number;
      major_code: string;
      major_name: string;
    }>(
      `SELECT s.id, s.nisn, s.nis, s.full_name, s.campus, s.class_id, c.name as class_name,
              s.major_id, m.code as major_code, m.name as major_name
       FROM students s
       JOIN classes c ON c.id = s.class_id
       JOIN majors m ON m.id = s.major_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`,
      ...params
    ),
    db.all<{
      student_id: number;
      bill_type: 'spp' | 'pengembangan';
      title: string;
      billing_month: number | null;
      billing_year: number;
      amount: number;
      paid_amount: number;
      status: PaymentStatus;
      due_date: string;
    }>(
      `SELECT b.student_id, b.bill_type, b.title, b.billing_month, b.billing_year,
              b.amount, b.paid_amount, b.status, b.due_date
       FROM bills b
       ${billWhereSql}
       ORDER BY b.billing_year ASC, b.billing_month ASC, b.id ASC`,
      ...billParams
    ),
    db.all<{
      id: number;
      student_id: number;
      total_uniform_amount: number;
      scholarship_name: string;
      scholarship_amount: number;
      net_bill_amount: number;
      paid_amount: number;
      status: PaymentStatus;
    }>(
      `SELECT id, student_id, total_uniform_amount, scholarship_name,
              scholarship_amount, net_bill_amount, paid_amount, status
       FROM ppdb_orders`
    ),
    db.all<{
      order_id: number;
      uniform_name: string;
      size: string;
      quantity: number;
      unit_price: number;
      subtotal: number;
    }>(
      `SELECT i.order_id, u.name as uniform_name, i.size, i.quantity, i.unit_price, i.subtotal
       FROM ppdb_order_items i
       JOIN uniform_items u ON u.id = i.uniform_item_id`
    ),
  ]);

  const ppdbOrderByStudent = new Map(ppdbOrders.map((r) => [r.student_id, r]));
  const itemsByOrder = new Map<number, typeof ppdbOrderItems>();
  for (const item of ppdbOrderItems) {
    const arr = itemsByOrder.get(item.order_id) || [];
    arr.push(item);
    itemsByOrder.set(item.order_id, arr);
  }

  const sppByStudent = new Map<number, typeof allBills>();
  const pengByStudent = new Map<number, typeof allBills>();
  for (const b of allBills) {
    if (b.bill_type === 'spp') {
      const arr = sppByStudent.get(b.student_id) || [];
      arr.push(b);
      sppByStudent.set(b.student_id, arr);
    } else {
      const arr = pengByStudent.get(b.student_id) || [];
      arr.push(b);
      pengByStudent.set(b.student_id, arr);
    }
  }

  const includePpdb = scope === 'ppdb' || scope === 'terpadu';
  const includeSpp = scope === 'spp_1' || scope === 'spp_2' || scope === 'terpadu';
  const includePengembangan = scope === 'pengembangan' || scope === 'terpadu';

  let summaries: IntegratedStudentSummary[] = studentRows.map((st) => {
    const ppdbOrder = ppdbOrderByStudent.get(st.id);
    const ppdbUniformTotal = includePpdb ? ppdbOrder?.total_uniform_amount || 0 : 0;
    const ppdbScholarshipTotal = includePpdb ? ppdbOrder?.scholarship_amount || 0 : 0;
    const ppdbScholarshipName = includePpdb ? ppdbOrder?.scholarship_name || '' : '';
    const ppdbNetTotal = includePpdb ? ppdbOrder?.net_bill_amount || 0 : 0;
    const ppdbPaidTotal = includePpdb ? ppdbOrder?.paid_amount || 0 : 0;

    const sppBills = includeSpp ? sppByStudent.get(st.id) || [] : [];
    const sppTotal = sppBills.reduce((s, b) => s + b.amount, 0);
    const sppPaidTotal = sppBills.reduce((s, b) => s + b.paid_amount, 0);

    const pengBills = includePengembangan ? pengByStudent.get(st.id) || [] : [];
    const pengembanganTotal = pengBills.reduce((s, b) => s + b.amount, 0);
    const pengembanganPaidTotal = pengBills.reduce((s, b) => s + b.paid_amount, 0);

    const grandBillTotal = ppdbNetTotal + sppTotal + pengembanganTotal;
    const grandPaidTotal = ppdbPaidTotal + sppPaidTotal + pengembanganPaidTotal;
    const grandRemainingTotal = Math.max(0, grandBillTotal - grandPaidTotal);
    const overallStatus = computePaymentStatus(grandBillTotal, grandPaidTotal);

    const lineItems: StudentReportLineItem[] = [];
    if (scope === 'ppdb') {
      const items = ppdbOrder ? itemsByOrder.get(ppdbOrder.id) || [] : [];
      items.forEach((it) => {
        lineItems.push({
          label: `${it.uniform_name} (Ukuran ${it.size})`,
          sublabel: `${it.quantity} × ${formatRupiah(it.unit_price)}`,
          amount: it.subtotal,
          discount: 0,
          netAmount: it.subtotal,
          paidAmount: 0,
          remainingAmount: it.subtotal,
          status: overallStatus,
        });
      });
      if (ppdbScholarshipTotal > 0) {
        lineItems.push({
          label: `Potongan Beasiswa: ${ppdbScholarshipName || 'Beasiswa PPDB'}`,
          sublabel: 'Pengurang total biaya seragam',
          amount: 0,
          discount: ppdbScholarshipTotal,
          netAmount: -ppdbScholarshipTotal,
          paidAmount: 0,
          remainingAmount: 0,
          status: overallStatus,
        });
      }
    } else if (scope === 'spp_1' || scope === 'spp_2') {
      sppBills.forEach((b) => {
        lineItems.push({
          label: b.title,
          sublabel: `Jatuh tempo ${b.due_date}`,
          amount: b.amount,
          netAmount: b.amount,
          paidAmount: b.paid_amount,
          remainingAmount: Math.max(0, b.amount - b.paid_amount),
          status: b.status,
        });
      });
    } else if (scope === 'pengembangan') {
      pengBills.forEach((b) => {
        lineItems.push({
          label: b.title,
          sublabel: `Jatuh tempo ${b.due_date}`,
          amount: b.amount,
          netAmount: b.amount,
          paidAmount: b.paid_amount,
          remainingAmount: Math.max(0, b.amount - b.paid_amount),
          status: b.status,
        });
      });
    } else {
      if (ppdbUniformTotal > 0 || ppdbNetTotal > 0) {
        lineItems.push({
          label: 'PPDB & Seragam Siswa Baru',
          sublabel:
            ppdbScholarshipTotal > 0
              ? `Bruto ${formatRupiah(ppdbUniformTotal)} · Beasiswa -${formatRupiah(ppdbScholarshipTotal)}`
              : 'Paket seragam & atribut',
          amount: ppdbUniformTotal,
          discount: ppdbScholarshipTotal,
          netAmount: ppdbNetTotal,
          paidAmount: ppdbPaidTotal,
          remainingAmount: Math.max(0, ppdbNetTotal - ppdbPaidTotal),
          status: computePaymentStatus(ppdbNetTotal, ppdbPaidTotal),
        });
      }
      if (sppTotal > 0) {
        lineItems.push({
          label: `Tagihan SPP Bulanan (${sppBills.length} bulan)`,
          sublabel: `Kampus ${st.campus}`,
          amount: sppTotal,
          netAmount: sppTotal,
          paidAmount: sppPaidTotal,
          remainingAmount: Math.max(0, sppTotal - sppPaidTotal),
          status: computePaymentStatus(sppTotal, sppPaidTotal),
        });
      }
      if (pengembanganTotal > 0) {
        lineItems.push({
          label: `Dana Pengembangan & Kegiatan (${pengBills.length} item)`,
          sublabel: 'Gedung, lab & kegiatan',
          amount: pengembanganTotal,
          netAmount: pengembanganTotal,
          paidAmount: pengembanganPaidTotal,
          remainingAmount: Math.max(0, pengembanganTotal - pengembanganPaidTotal),
          status: computePaymentStatus(pengembanganTotal, pengembanganPaidTotal),
        });
      }
    }

    return {
      studentId: st.id,
      nisn: st.nisn,
      nis: st.nis,
      fullName: st.full_name,
      campus: st.campus,
      classId: st.class_id,
      className: st.class_name,
      majorId: st.major_id,
      majorCode: st.major_code,
      majorName: st.major_name,
      ppdbUniformTotal,
      ppdbScholarshipTotal,
      ppdbScholarshipName,
      ppdbNetTotal,
      ppdbPaidTotal,
      sppTotal,
      sppPaidTotal,
      pengembanganTotal,
      pengembanganPaidTotal,
      grandBillTotal,
      grandPaidTotal,
      grandRemainingTotal,
      overallStatus,
      lineItems,
    };
  });

  if (effectiveFilters.status) {
    summaries = summaries.filter((s) => s.overallStatus === effectiveFilters.status);
  }

  const classMap = new Map<number, ClassRecapRow>();
  for (const s of summaries) {
    let row = classMap.get(s.classId);
    if (!row) {
      row = {
        classId: s.classId,
        className: s.className,
        campus: s.campus,
        majorName: s.majorName,
        studentCount: 0,
        ppdbNetTotal: 0,
        ppdbScholarshipTotal: 0,
        sppTotal: 0,
        pengembanganTotal: 0,
        grandBillTotal: 0,
        grandPaidTotal: 0,
        grandRemainingTotal: 0,
        lunasCount: 0,
        belumLunasCount: 0,
      };
      classMap.set(s.classId, row);
    }
    row.studentCount += 1;
    row.ppdbNetTotal += s.ppdbNetTotal;
    row.ppdbScholarshipTotal += s.ppdbScholarshipTotal;
    row.sppTotal += s.sppTotal;
    row.pengembanganTotal += s.pengembanganTotal;
    row.grandBillTotal += s.grandBillTotal;
    row.grandPaidTotal += s.grandPaidTotal;
    row.grandRemainingTotal += s.grandRemainingTotal;
    if (s.overallStatus === 'lunas') row.lunasCount += 1;
    else row.belumLunasCount += 1;
  }

  const totals = summaries.reduce(
    (acc, s) => {
      acc.studentCount += 1;
      acc.ppdbUniformTotal += s.ppdbUniformTotal;
      acc.ppdbScholarshipTotal += s.ppdbScholarshipTotal;
      acc.ppdbNetTotal += s.ppdbNetTotal;
      acc.ppdbPaidTotal += s.ppdbPaidTotal;
      acc.sppTotal += s.sppTotal;
      acc.sppPaidTotal += s.sppPaidTotal;
      acc.pengembanganTotal += s.pengembanganTotal;
      acc.pengembanganPaidTotal += s.pengembanganPaidTotal;
      acc.grandBillTotal += s.grandBillTotal;
      acc.grandPaidTotal += s.grandPaidTotal;
      acc.grandRemainingTotal += s.grandRemainingTotal;
      return acc;
    },
    {
      studentCount: 0,
      ppdbUniformTotal: 0,
      ppdbScholarshipTotal: 0,
      ppdbNetTotal: 0,
      ppdbPaidTotal: 0,
      sppTotal: 0,
      sppPaidTotal: 0,
      pengembanganTotal: 0,
      pengembanganPaidTotal: 0,
      grandBillTotal: 0,
      grandPaidTotal: 0,
      grandRemainingTotal: 0,
    }
  );

  return {
    scope,
    filters: effectiveFilters,
    students: summaries,
    classRecap: Array.from(classMap.values()),
    totals,
  };
}

function decodeDataUriBuffer(dataUri: string | null): Buffer | null {
  if (!dataUri) return null;
  const match = dataUri.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch {
    return null;
  }
}

function formatDateIndonesian(date = new Date()): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function statusLabel(status: PaymentStatus): string {
  return status === 'lunas' ? 'Lunas' : status === 'cicilan' ? 'Cicilan' : 'Belum Lunas';
}

export function generateReportExcelBuffer(
  report: IntegratedReportResult,
  mode: 'class' | 'student',
  school: SchoolProfile
): Buffer {
  const wb = XLSX.utils.book_new();
  const meta = getScopeMeta(report.scope);
  const title = mode === 'class' ? meta.classTitle : meta.studentTitle;

  const contactExcel = [
    school.address?.trim(),
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : '',
    school.email?.trim() ? `Email: ${school.email.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const headerRows: unknown[][] = [
    ...(school.foundationName?.trim() ? [[school.foundationName.trim()]] : []),
    ...(school.schoolName?.trim() ? [[school.schoolName.trim()]] : []),
    ...(contactExcel ? [[contactExcel]] : []),
    ...(school.foundationName?.trim() || school.schoolName?.trim() || contactExcel ? [[]] : []),
    [title],
    [`Tanggal Cetak: ${formatDateIndonesian()}`],
    [],
  ];

  let bodyRows: unknown[][] = [];
  if (mode === 'class') {
    const classGroups = groupStudentsByClass(report.classRecap, report.students);
    if (report.scope === 'ppdb') {
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`,
        ]);
        bodyRows.push([
          'No',
          'NISN',
          'NIS',
          'Nama Siswa',
          'Rincian Seragam & Item',
          'Bruto Seragam',
          'Beasiswa',
          'Tagihan Netto',
          'Sudah Dibayar',
          'Sisa Tunggakan',
          'Status',
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(' | '),
            s.ppdbUniformTotal,
            s.ppdbScholarshipTotal,
            s.ppdbNetTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus),
          ]);
        });
        const classUniformTotal = clsStudents.reduce((acc, s) => acc + s.ppdbUniformTotal, 0);
        bodyRows.push([
          '',
          '',
          '',
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classUniformTotal,
          classInfo.ppdbScholarshipTotal,
          classInfo.ppdbNetTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          '',
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        '',
        '',
        '',
        'TOTAL KESELURUHAN',
        `${report.totals.studentCount} Siswa`,
        report.totals.ppdbUniformTotal,
        report.totals.ppdbScholarshipTotal,
        report.totals.ppdbNetTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        '',
      ]);
    } else if (report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan') {
      const colLabel = report.scope === 'pengembangan' ? 'Tagihan Pengembangan' : 'Tagihan SPP';
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`,
        ]);
        bodyRows.push([
          'No',
          'NISN',
          'NIS',
          'Nama Siswa',
          'Rincian Tagihan',
          colLabel,
          'Sudah Dibayar',
          'Sisa Tunggakan',
          'Status',
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(' | '),
            s.grandBillTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus),
          ]);
        });
        bodyRows.push([
          '',
          '',
          '',
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classInfo.grandBillTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          '',
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        '',
        '',
        '',
        'TOTAL KESELURUHAN',
        `${report.totals.studentCount} Siswa`,
        report.totals.grandBillTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        '',
      ]);
    } else {
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`,
        ]);
        bodyRows.push([
          'No',
          'NISN',
          'NIS',
          'Nama Siswa',
          'Rincian Tagihan',
          'PPDB Net',
          'Beasiswa',
          'Total SPP',
          'Pengembangan',
          'Total Tagihan',
          'Sudah Dibayar',
          'Sisa Tunggakan',
          'Status',
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(' | '),
            s.ppdbNetTotal,
            s.ppdbScholarshipTotal,
            s.sppTotal,
            s.pengembanganTotal,
            s.grandBillTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus),
          ]);
        });
        bodyRows.push([
          '',
          '',
          '',
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classInfo.ppdbNetTotal,
          classInfo.ppdbScholarshipTotal,
          classInfo.sppTotal,
          classInfo.pengembanganTotal,
          classInfo.grandBillTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          '',
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        '',
        '',
        '',
        'TOTAL KESELURUHAN',
        `${report.totals.studentCount} Siswa`,
        report.totals.ppdbNetTotal,
        report.totals.ppdbScholarshipTotal,
        report.totals.sppTotal,
        report.totals.pengembanganTotal,
        report.totals.grandBillTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        '',
      ]);
    }
  } else {
    if (report.scope === 'ppdb') {
      bodyRows = [
        ['No', 'NISN', 'Nama Siswa', 'Kampus', 'Kelas', 'Seragam Bruto', 'Beasiswa', 'Tagihan Netto', 'Sudah Dibayar', 'Sisa Tunggakan', 'Status'],
        ...report.students.map((s, idx) => [
          idx + 1, s.nisn, s.fullName, `Kampus ${s.campus}`, s.className,
          s.ppdbUniformTotal, s.ppdbScholarshipTotal, s.ppdbNetTotal, s.grandPaidTotal, s.grandRemainingTotal, statusLabel(s.overallStatus),
        ]),
        ['', '', 'TOTAL KESELURUHAN', '', '', report.totals.ppdbUniformTotal, report.totals.ppdbScholarshipTotal, report.totals.ppdbNetTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ''],
      ];
    } else if (report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan') {
      const colLabel = report.scope === 'pengembangan' ? 'Tagihan Pengembangan' : 'Tagihan SPP';
      bodyRows = [
        ['No', 'NISN', 'Nama Siswa', 'Kampus', 'Kelas', colLabel, 'Sudah Dibayar', 'Sisa Tunggakan', 'Status'],
        ...report.students.map((s, idx) => [
          idx + 1, s.nisn, s.fullName, `Kampus ${s.campus}`, s.className,
          s.grandBillTotal, s.grandPaidTotal, s.grandRemainingTotal, statusLabel(s.overallStatus),
        ]),
        ['', '', 'TOTAL KESELURUHAN', '', '', report.totals.grandBillTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ''],
      ];
    } else {
      bodyRows = [
        ['No', 'NISN', 'Nama Siswa', 'Kampus', 'Kelas', 'PPDB Net', 'Beasiswa', 'SPP', 'Pengembangan', 'Total Tagihan', 'Sudah Dibayar', 'Sisa Tunggakan', 'Status'],
        ...report.students.map((s, idx) => [
          idx + 1, s.nisn, s.fullName, `Kampus ${s.campus}`, s.className,
          s.ppdbNetTotal, s.ppdbScholarshipTotal, s.sppTotal, s.pengembanganTotal,
          s.grandBillTotal, s.grandPaidTotal, s.grandRemainingTotal, statusLabel(s.overallStatus),
        ]),
        ['', '', 'TOTAL KESELURUHAN', '', '', report.totals.ppdbNetTotal, report.totals.ppdbScholarshipTotal, report.totals.sppTotal, report.totals.pengembanganTotal, report.totals.grandBillTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ''],
      ];
    }
  }

  const footerDate = school.city?.trim()
    ? `${school.city.trim()}, ${formatDateIndonesian()}`
    : formatDateIndonesian();
  const footerRows: unknown[][] = [
    [],
    [footerDate],
    ['Mengetahui Kepala Sekolah', '', '', '', '', '', meta.treasurerTitle],
    [],
    [],
    [school.headmasterName, '', '', '', '', '', school.mainTreasurerName],
    [school.headmasterNip, '', '', '', '', '', school.mainTreasurerNip],
  ];

  const ws = XLSX.utils.aoa_to_sheet([...headerRows, ...bodyRows, ...footerRows]);
  ws['!cols'] = Array(13).fill({ wch: 18 });
  XLSX.utils.book_append_sheet(wb, ws, mode === 'class' ? 'Rekap_Kelas' : 'Rincian_Siswa');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

function drawPdfKopSurat(
  doc: PDFKit.PDFDocument,
  school: SchoolProfile,
  margin: number,
  topY: number
): number {
  const pageWidth = doc.page.width - margin * 2;
  const logoBuf = decodeDataUriBuffer(school.logoData);
  if (logoBuf) {
    try {
      doc.image(logoBuf, margin, topY, { width: 50, height: 50 });
    } catch {
      // ignore unsupported logo
    }
  }

  const kopLine1 = [
    school.address?.trim(),
    school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : '',
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const kopLine2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(' | ');

  if (school.foundationName?.trim()) {
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#334155')
      .text(school.foundationName.trim().toUpperCase(), margin + 56, topY + 2, {
        align: 'center',
        width: pageWidth - 56,
      });
  }
  if (school.schoolName?.trim()) {
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor('#0F172A')
      .text(school.schoolName.trim().toUpperCase(), margin + 56, topY + 15, {
        align: 'center',
        width: pageWidth - 56,
      });
  }
  if (kopLine1 || kopLine2) {
    doc.font('Helvetica').fontSize(8).fillColor('#475569');
    if (kopLine1) {
      doc.text(kopLine1, margin + 56, topY + 33, { align: 'center', width: pageWidth - 56 });
    }
    if (kopLine2) {
      doc.text(kopLine2, margin + 56, topY + 44, { align: 'center', width: pageWidth - 56 });
    }
  }

  const lineY = topY + 58;
  doc.moveTo(margin, lineY).lineTo(doc.page.width - margin, lineY).lineWidth(2).strokeColor('#0F172A').stroke();
  doc.moveTo(margin, lineY + 3).lineTo(doc.page.width - margin, lineY + 3).lineWidth(0.75).strokeColor('#64748B').stroke();

  return lineY + 14;
}

function drawPdfSignatures(
  doc: PDFKit.PDFDocument,
  school: SchoolProfile,
  signer: AuthenticatedUser,
  treasurerLabel: string,
  startY: number,
  margin: number
) {
  const leftX = margin + 12;
  const rightX = doc.page.width - margin - 185;

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#0F172A')
    .text('Mengetahui,', leftX, startY)
    .text('Kepala Sekolah', leftX, startY + 13);

  const dateLine = school.city?.trim()
    ? `${school.city.trim()}, ${formatDateIndonesian()}`
    : formatDateIndonesian();

  doc
    .text(dateLine, rightX, startY)
    .text(treasurerLabel, rightX, startY + 13);

  const hmSigBuf = decodeDataUriBuffer(school.headmasterSignatureData);
  const stampBuf = decodeDataUriBuffer(school.stampData);
  const trSigBuf = decodeDataUriBuffer(school.treasurerSignatureData);

  const geo = computePdfSignatureGeometry(school.signatureLayout, {
    leftX,
    rightX,
    areaTopY: startY + 26,
    hasStamp: Boolean(stampBuf),
    hasHmSig: Boolean(hmSigBuf),
    hasTrSig: Boolean(trSigBuf),
  });

  const treasurerDisplayName =
    signer.role === 'super_admin' ? school.mainTreasurerName : signer.name;
  const treasurerDisplayNip =
    signer.role === 'super_admin' ? school.mainTreasurerNip : signer.nipNiy;

  const nameY = startY + 26 + geo.blockHeight + 2;
  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#0F172A')
    .text(school.headmasterName, leftX, nameY)
    .font('Helvetica')
    .fontSize(8.5)
    .text(school.headmasterNip, leftX, nameY + 13);

  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(treasurerDisplayName, rightX, nameY)
    .font('Helvetica')
    .fontSize(8.5)
    .text(treasurerDisplayNip, rightX, nameY + 13);

  // Draw stamp and signatures AFTER text so they sit above the text layer like a real document
  if (stampBuf && geo.stamp) {
    try {
      doc.image(stampBuf, geo.stamp.x, geo.stamp.y, {
        fit: [geo.stamp.size, geo.stamp.size],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
  if (hmSigBuf && geo.headmasterSig) {
    try {
      doc.image(hmSigBuf, geo.headmasterSig.x, geo.headmasterSig.y, {
        fit: [geo.headmasterSig.width, geo.headmasterSig.height],
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
  if (trSigBuf && geo.treasurerSig) {
    try {
      doc.image(trSigBuf, geo.treasurerSig.x, geo.treasurerSig.y, {
        fit: [geo.treasurerSig.width, geo.treasurerSig.height],
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
}

export async function generateReportPdfBuffer(
  report: IntegratedReportResult,
  mode: 'class' | 'student',
  school: SchoolProfile,
  signer: AuthenticatedUser
): Promise<Buffer> {
  const meta = getScopeMeta(report.scope);

  return new Promise((resolve, reject) => {
    const isPerStudent = mode === 'student';
    const margin = 36;
    const doc = new PDFDocument({
      size: 'A4',
      layout: isPerStudent ? 'portrait' : 'landscape',
      margin,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (isPerStudent) {
      const students = report.students;
      if (students.length === 0) {
        const y = drawPdfKopSurat(doc, school, margin, 32);
        doc.font('Helvetica-Bold').fontSize(11).text('Tidak ada data siswa yang sesuai filter.', margin, y + 20);
        doc.end();
        return;
      }

      const pageWidth = doc.page.width - margin * 2;

      students.forEach((student, sIdx) => {
        if (sIdx > 0) {
          doc.addPage({ size: 'A4', layout: 'portrait', margin });
        }

        let y = drawPdfKopSurat(doc, school, margin, 30);

        doc
          .font('Helvetica-Bold')
          .fontSize(11)
          .fillColor('#0F172A')
          .text(meta.studentTitle, margin, y, { align: 'center', width: pageWidth });
        y += 22;

        // Student Identity Grid
        doc.rect(margin, y, pageWidth, 46).fill('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.75).stroke();
        doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
        doc.text('Nama Siswa', margin + 10, y + 8);
        doc.text('NISN / NIS', margin + 10, y + 26);
        doc.text('Kelas / Jurusan', margin + 275, y + 8);
        doc.text('Lokasi Kampus', margin + 275, y + 26);

        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A');
        doc.text(`: ${student.fullName}`, margin + 78, y + 8);
        doc.text(`: ${student.nisn} / ${student.nis}`, margin + 78, y + 26);
        doc.text(`: ${student.className} (${student.majorCode})`, margin + 355, y + 8);
        doc.text(`: Kampus ${student.campus}`, margin + 355, y + 26);

        y += 58;

        // Itemized Billing Table
        const cols = [
          { label: 'No', width: 28, align: 'center' as const },
          { label: 'Uraian Tagihan / Item', width: 230, align: 'left' as const },
          { label: 'Nominal', width: 88, align: 'right' as const },
          { label: 'Terbayar', width: 88, align: 'right' as const },
          { label: 'Sisa / Ket.', width: 89, align: 'right' as const },
        ];

        const drawHeader = (startY: number) => {
          doc.rect(margin, startY, pageWidth, 22).fill('#0F172A');
          let x = margin;
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
          for (const c of cols) {
            doc.text(c.label, x + 5, startY + 7, { width: c.width - 10, align: c.align });
            x += c.width;
          }
          return startY + 22;
        };

        y = drawHeader(y);

        const items = student.lineItems || [];
        if (items.length === 0) {
          doc.rect(margin, y, pageWidth, 24).strokeColor('#CBD5E1').stroke();
          doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(
            'Belum ada rincian tagihan pada pos ini.',
            margin + 8,
            y + 8
          );
          y += 24;
        } else {
          items.forEach((item, idx) => {
            const rowH = 22;
            if (idx % 2 === 1) {
              doc.rect(margin, y, pageWidth, rowH).fill('#F8FAFC');
            }
            doc.moveTo(margin, y + rowH).lineTo(margin + pageWidth, y + rowH).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
            let x = margin;
            doc.font('Helvetica').fontSize(8).fillColor('#0F172A');
            const vals = [
              String(idx + 1),
              item.sublabel ? `${item.label} (${item.sublabel})` : item.label,
              item.discount && item.discount > 0 && item.netAmount < 0
                ? `-${formatRupiah(item.discount)}`
                : formatRupiah(item.netAmount),
              report.scope === 'ppdb' ? '-' : formatRupiah(item.paidAmount),
              report.scope === 'ppdb' ? '-' : formatRupiah(item.remainingAmount),
            ];
            cols.forEach((c, ci) => {
              doc.text(vals[ci], x + 5, y + 7, {
                width: c.width - 10,
                align: c.align,
                lineBreak: false,
                ellipsis: true,
              });
              x += c.width;
            });
            y += rowH;
          });
        }

        // Totals Summary Row
        doc.rect(margin, y, pageWidth, 24).fill('#E2E8F0');
        let tx = margin;
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0F172A');
        const totalVals = [
          '',
          `TOTAL TAGIHAN (${statusLabel(student.overallStatus).toUpperCase()})`,
          formatRupiah(student.grandBillTotal),
          formatRupiah(student.grandPaidTotal),
          formatRupiah(student.grandRemainingTotal),
        ];
        cols.forEach((c, ci) => {
          doc.text(totalVals[ci], tx + 5, y + 7, { width: c.width - 10, align: c.align });
          tx += c.width;
        });
        y += 40;

        // Dual Signatures for EVERY single student card
        const sigY = Math.min(Math.max(y, 560), doc.page.height - 150);
        drawPdfSignatures(doc, school, signer, meta.treasurerTitle, sigY, margin);
      });

      doc.end();
      return;
    }

    // Mode: Class Recap (Landscape) — grouped per class with every student & bills
    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat(doc, school, margin, 30);

    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0F172A')
      .text(meta.classTitle, margin, y, { align: 'center', width: pageWidth });
    y += 22;

    const cols =
      report.scope === 'ppdb'
        ? [
            { label: 'No', width: 26, align: 'center' as const, wrap: false },
            { label: 'NISN / NIS', width: 74, align: 'left' as const, wrap: false },
            { label: 'Nama Siswa', width: 130, align: 'left' as const, wrap: false },
            { label: 'Rincian Seragam & Item', width: 156, align: 'left' as const, wrap: true },
            { label: 'Beasiswa', width: 72, align: 'right' as const, wrap: false },
            { label: 'Tagihan Netto', width: 84, align: 'right' as const, wrap: false },
            { label: 'Terbayar', width: 84, align: 'right' as const, wrap: false },
            { label: 'Tunggakan', width: 84, align: 'right' as const, wrap: false },
            { label: 'Status', width: 60, align: 'center' as const, wrap: false },
          ]
        : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
        ? [
            { label: 'No', width: 28, align: 'center' as const, wrap: false },
            { label: 'NISN / NIS', width: 80, align: 'left' as const, wrap: false },
            { label: 'Nama Siswa', width: 140, align: 'left' as const, wrap: false },
            { label: 'Rincian Tagihan', width: 182, align: 'left' as const, wrap: true },
            {
              label: report.scope === 'pengembangan' ? 'Tagihan Pengembangan' : 'Tagihan SPP',
              width: 92,
              align: 'right' as const,
              wrap: false,
            },
            { label: 'Sudah Dibayar', width: 92, align: 'right' as const, wrap: false },
            { label: 'Sisa Tunggakan', width: 92, align: 'right' as const, wrap: false },
            { label: 'Status', width: 64, align: 'center' as const, wrap: false },
          ]
        : [
            { label: 'No', width: 24, align: 'center' as const, wrap: false },
            { label: 'NISN / NIS', width: 68, align: 'left' as const, wrap: false },
            { label: 'Nama Siswa', width: 110, align: 'left' as const, wrap: false },
            { label: 'PPDB Net', width: 68, align: 'right' as const, wrap: false },
            { label: 'Beasiswa', width: 64, align: 'right' as const, wrap: false },
            { label: 'Total SPP', width: 72, align: 'right' as const, wrap: false },
            { label: 'Pengembangan', width: 76, align: 'right' as const, wrap: false },
            { label: 'Total Tagihan', width: 78, align: 'right' as const, wrap: false },
            { label: 'Terbayar', width: 78, align: 'right' as const, wrap: false },
            { label: 'Tunggakan', width: 76, align: 'right' as const, wrap: false },
            { label: 'Status', width: 56, align: 'center' as const, wrap: false },
          ];

    const wrapColIdx = cols.findIndex((c) => c.wrap);

    const drawClassBanner = (titleText: string, startY: number) => {
      doc.rect(margin, startY, pageWidth, 20).fill('#DBEAFE');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor('#0F172A')
        .text(titleText, margin + 8, startY + 6, { width: pageWidth - 16, lineBreak: false, ellipsis: true });
      return startY + 20;
    };

    const drawHeaderRow = (startY: number) => {
      doc.rect(margin, startY, pageWidth, 22).fill('#0F172A');
      let x = margin;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
      for (const c of cols) {
        doc.text(c.label, x + 4, startY + 7, { width: c.width - 8, align: c.align });
        x += c.width;
      }
      return startY + 22;
    };

    const drawTableRow = (
      values: string[],
      startY: number,
      options: { bg?: string; bold?: boolean; classBannerTitle?: string } = {}
    ) => {
      doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.3);
      let contentH = 10;
      if (wrapColIdx >= 0 && values[wrapColIdx]) {
        contentH = Math.max(
          contentH,
          doc.heightOfString(values[wrapColIdx], { width: cols[wrapColIdx].width - 8 })
        );
      }
      const rowHeight = Math.max(20, Math.ceil(contentH) + 10);

      if (startY + rowHeight > doc.page.height - 52) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin });
        startY = 36;
        if (options.classBannerTitle) {
          startY = drawClassBanner(`${options.classBannerTitle} (lanjutan)`, startY);
        }
        startY = drawHeaderRow(startY);
      }

      if (options.bg) {
        doc.rect(margin, startY, pageWidth, rowHeight).fill(options.bg);
      }
      doc
        .moveTo(margin, startY + rowHeight)
        .lineTo(margin + pageWidth, startY + rowHeight)
        .lineWidth(0.5)
        .strokeColor('#CBD5E1')
        .stroke();

      let x = margin;
      doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.3).fillColor('#0F172A');
      cols.forEach((c, i) => {
        if (c.wrap) {
          doc.text(values[i] ?? '', x + 4, startY + 5, {
            width: c.width - 8,
            align: c.align,
          });
        } else {
          doc.text(values[i] ?? '', x + 4, startY + 6, {
            width: c.width - 8,
            align: c.align,
            lineBreak: false,
            ellipsis: true,
          });
        }
        x += c.width;
      });
      return startY + rowHeight;
    };

    const classGroups = groupStudentsByClass(report.classRecap, report.students);

    if (classGroups.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#64748B')
        .text('Tidak ada data siswa yang sesuai filter laporan.', margin, y + 10);
      y += 36;
    } else {
      classGroups.forEach(({ classInfo, students: clsStudents }, cIdx) => {
        const bannerTitle = `${cIdx + 1}. Kelas ${classInfo.className} — Kampus ${classInfo.campus} (${classInfo.majorName}) · ${clsStudents.length} Siswa`;
        if (y + 66 > doc.page.height - 52) {
          doc.addPage({ size: 'A4', layout: 'landscape', margin });
          y = 36;
        }
        y = drawClassBanner(bannerTitle, y);
        y = drawHeaderRow(y);

        clsStudents.forEach((st, sIdx) => {
          const itemText =
            report.scope === 'terpadu'
              ? ''
              : getStudentBillItemLines(st, report.scope)
                  .map((l) => `• ${l}`)
                  .join('\n') || 'Belum ada tagihan';

          const rowVals =
            report.scope === 'ppdb'
              ? [
                  String(sIdx + 1),
                  `${st.nisn} / ${st.nis}`,
                  st.fullName,
                  itemText,
                  formatRupiah(st.ppdbScholarshipTotal),
                  formatRupiah(st.ppdbNetTotal),
                  formatRupiah(st.grandPaidTotal),
                  formatRupiah(st.grandRemainingTotal),
                  statusLabel(st.overallStatus),
                ]
              : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
              ? [
                  String(sIdx + 1),
                  `${st.nisn} / ${st.nis}`,
                  st.fullName,
                  itemText,
                  formatRupiah(st.grandBillTotal),
                  formatRupiah(st.grandPaidTotal),
                  formatRupiah(st.grandRemainingTotal),
                  statusLabel(st.overallStatus),
                ]
              : [
                  String(sIdx + 1),
                  `${st.nisn} / ${st.nis}`,
                  st.fullName,
                  formatRupiah(st.ppdbNetTotal),
                  formatRupiah(st.ppdbScholarshipTotal),
                  formatRupiah(st.sppTotal),
                  formatRupiah(st.pengembanganTotal),
                  formatRupiah(st.grandBillTotal),
                  formatRupiah(st.grandPaidTotal),
                  formatRupiah(st.grandRemainingTotal),
                  statusLabel(st.overallStatus),
                ];

          y = drawTableRow(rowVals, y, {
            bg: sIdx % 2 === 1 ? '#F8FAFC' : undefined,
            classBannerTitle: bannerTitle,
          });
        });

        const subtotalVals =
          report.scope === 'ppdb'
            ? [
                '',
                'SUBTOTAL',
                `${classInfo.className} (${classInfo.studentCount} Siswa)`,
                '',
                formatRupiah(classInfo.ppdbScholarshipTotal),
                formatRupiah(classInfo.ppdbNetTotal),
                formatRupiah(classInfo.grandPaidTotal),
                formatRupiah(classInfo.grandRemainingTotal),
                `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`,
              ]
            : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
            ? [
                '',
                'SUBTOTAL',
                `${classInfo.className} (${classInfo.studentCount} Siswa)`,
                '',
                formatRupiah(classInfo.grandBillTotal),
                formatRupiah(classInfo.grandPaidTotal),
                formatRupiah(classInfo.grandRemainingTotal),
                `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`,
              ]
            : [
                '',
                'SUBTOTAL',
                `${classInfo.className} (${classInfo.studentCount} Siswa)`,
                formatRupiah(classInfo.ppdbNetTotal),
                formatRupiah(classInfo.ppdbScholarshipTotal),
                formatRupiah(classInfo.sppTotal),
                formatRupiah(classInfo.pengembanganTotal),
                formatRupiah(classInfo.grandBillTotal),
                formatRupiah(classInfo.grandPaidTotal),
                formatRupiah(classInfo.grandRemainingTotal),
                `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`,
              ];

        y = drawTableRow(subtotalVals, y, { bg: '#F1F5F9', bold: true });
        y += 12;
      });

      const grandTotalVals =
        report.scope === 'ppdb'
          ? [
              '',
              'TOTAL',
              `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
              '',
              formatRupiah(report.totals.ppdbScholarshipTotal),
              formatRupiah(report.totals.ppdbNetTotal),
              formatRupiah(report.totals.grandPaidTotal),
              formatRupiah(report.totals.grandRemainingTotal),
              '',
            ]
          : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
          ? [
              '',
              'TOTAL',
              `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
              '',
              formatRupiah(report.totals.grandBillTotal),
              formatRupiah(report.totals.grandPaidTotal),
              formatRupiah(report.totals.grandRemainingTotal),
              '',
            ]
          : [
              '',
              'TOTAL',
              `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
              formatRupiah(report.totals.ppdbNetTotal),
              formatRupiah(report.totals.ppdbScholarshipTotal),
              formatRupiah(report.totals.sppTotal),
              formatRupiah(report.totals.pengembanganTotal),
              formatRupiah(report.totals.grandBillTotal),
              formatRupiah(report.totals.grandPaidTotal),
              formatRupiah(report.totals.grandRemainingTotal),
              '',
            ];
      y = drawTableRow(grandTotalVals, y, { bg: '#E2E8F0', bold: true });
    }

    if (y + 135 > doc.page.height - 30) {
      doc.addPage({ size: 'A4', layout: 'landscape', margin });
      y = 48;
    } else {
      y += 20;
    }
    drawPdfSignatures(doc, school, signer, meta.treasurerTitle, y, margin);

    doc.end();
  });
}

function buildDocxKopTable(school: SchoolProfile, logoBuf: Buffer | null): Table {
  const kopCells: TableCell[] = [];
  if (logoBuf) {
    kopCells.push(
      new TableCell({
        width: { size: 15, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          bottom: { style: BorderStyle.DOUBLE, size: 12, color: '0F172A' },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: logoBuf,
                transformation: { width: 54, height: 54 },
                type: 'jpg',
              }),
            ],
          }),
        ],
      })
    );
  }

  kopCells.push(
    new TableCell({
      width: { size: logoBuf ? 85 : 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: BorderStyle.DOUBLE, size: 12, color: '0F172A' },
      },
      children: (() => {
        const line1 = [
          school.address?.trim(),
          school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : '',
          school.phone?.trim() ? `Telp: ${school.phone.trim()}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const line2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(' | ');
        const paras: Paragraph[] = [];
        if (school.foundationName?.trim()) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: school.foundationName.trim().toUpperCase(),
                  bold: true,
                  size: 18,
                  color: '334155',
                }),
              ],
            })
          );
        }
        if (school.schoolName?.trim()) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: school.schoolName.trim().toUpperCase(),
                  bold: true,
                  size: 26,
                  color: '0F172A',
                }),
              ],
            })
          );
        }
        if (line1) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: line1, size: 15, color: '475569' })],
            })
          );
        }
        if (line2) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 100 },
              children: [new TextRun({ text: line2, size: 15, color: '475569' })],
            })
          );
        }
        if (paras.length === 0) {
          paras.push(new Paragraph({ children: [new TextRun({ text: ' ', size: 18 })] }));
        }
        return paras;
      })(),
    })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ children: kopCells })],
  });
}

function buildDocxSignatureTable(
  school: SchoolProfile,
  signer: AuthenticatedUser,
  treasurerTitle: string,
  hmSigBuf: Buffer | null,
  trSigBuf: Buffer | null,
  stampBuf: Buffer | null
): Table {
  const treasurerDisplayName =
    signer.role === 'super_admin' ? school.mainTreasurerName : signer.name;
  const treasurerDisplayNip =
    signer.role === 'super_admin' ? school.mainTreasurerNip : signer.nipNiy;

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };

  const layout = normalizeSignatureLayout(school.signatureLayout);
  const stampPx = Math.round(layout.stampSize * 0.75);
  const hmSigH = Math.round(layout.headmasterSignatureSize * 0.75);
  const hmSigW = Math.round(hmSigH * 2.15);
  const trSigH = Math.round(layout.treasurerSignatureSize * 0.75);
  const trSigW = Math.round(trSigH * 2.15);

  const hmRuns: (ImageRun | TextRun)[] = [];
  if (layout.stampPosition === 'right') {
    if (hmSigBuf) {
      hmRuns.push(new ImageRun({ data: hmSigBuf, transformation: { width: hmSigW, height: hmSigH }, type: 'png' }));
    }
    if (stampBuf && hmSigBuf) {
      hmRuns.push(new TextRun({ text: '   ', size: 24 }));
    }
    if (stampBuf) {
      hmRuns.push(new ImageRun({ data: stampBuf, transformation: { width: stampPx, height: stampPx }, type: 'png' }));
    }
  } else {
    if (stampBuf) {
      hmRuns.push(new ImageRun({ data: stampBuf, transformation: { width: stampPx, height: stampPx }, type: 'png' }));
    }
    if (stampBuf && hmSigBuf) {
      hmRuns.push(new TextRun({ text: layout.stampPosition === 'overlap' ? ' ' : '   ', size: 24 }));
    }
    if (hmSigBuf) {
      hmRuns.push(new ImageRun({ data: hmSigBuf, transformation: { width: hmSigW, height: hmSigH }, type: 'png' }));
    }
  }
  if (hmRuns.length === 0) {
    hmRuns.push(new TextRun({ text: ' ', size: 24 }));
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({ children: [new TextRun({ text: 'Mengetahui,', size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: 'Kepala Sekolah', size: 18 })] }),
              new Paragraph({
                spacing: { before: 120, after: 120 },
                children: hmRuns,
              }),
              new Paragraph({ children: [new TextRun({ text: school.headmasterName, bold: true, size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: school.headmasterNip, size: 16 })] }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: school.city?.trim()
                      ? `${school.city.trim()}, ${formatDateIndonesian()}`
                      : formatDateIndonesian(),
                    size: 18,
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: treasurerTitle,
                    size: 18,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 120, after: 120 },
                children: trSigBuf
                  ? [new ImageRun({ data: trSigBuf, transformation: { width: trSigW, height: trSigH }, type: 'png' })]
                  : [new TextRun({ text: ' ', size: 24 })],
              }),
              new Paragraph({ children: [new TextRun({ text: treasurerDisplayName, bold: true, size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: treasurerDisplayNip, size: 16 })] }),
            ],
          }),
        ],
      }),
    ],
  });
}

export async function generateReportDocxBuffer(
  report: IntegratedReportResult,
  mode: 'class' | 'student',
  school: SchoolProfile,
  signer: AuthenticatedUser
): Promise<Buffer> {
  const logoBuf = decodeDataUriBuffer(school.logoData);
  const hmSigBuf = decodeDataUriBuffer(school.headmasterSignatureData);
  const trSigBuf = decodeDataUriBuffer(school.treasurerSignatureData);
  const stampBuf = decodeDataUriBuffer(school.stampData);
  const meta = getScopeMeta(report.scope);

  const makeHeaderCell = (text: string, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
    new TableCell({
      shading: { fill: '0F172A' },
      children: [new Paragraph({ alignment: align, children: [new TextRun({ text, bold: true, size: 16, color: 'FFFFFF' })] })],
    });

  const makeCell = (
    text: string,
    align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT,
    bold = false,
    fill?: string
  ) =>
    new TableCell({
      shading: fill ? { fill } : undefined,
      children: [new Paragraph({ alignment: align, children: [new TextRun({ text, bold, size: 16, color: '0F172A' })] })],
    });

  if (mode === 'student') {
    const sections = (report.students.length > 0 ? report.students : []).map((st) => {
      const items = st.lineItems || [];
      const itemTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeHeaderCell('No', AlignmentType.CENTER),
              makeHeaderCell('Uraian Tagihan / Item'),
              makeHeaderCell('Nominal', AlignmentType.RIGHT),
              makeHeaderCell('Terbayar', AlignmentType.RIGHT),
              makeHeaderCell('Sisa', AlignmentType.RIGHT),
            ],
          }),
          ...items.map((it, idx) =>
            new TableRow({
              children: [
                makeCell(String(idx + 1), AlignmentType.CENTER),
                makeCell(it.sublabel ? `${it.label} (${it.sublabel})` : it.label),
                makeCell(
                  it.discount && it.discount > 0 && it.netAmount < 0
                    ? `-${formatRupiah(it.discount)}`
                    : formatRupiah(it.netAmount),
                  AlignmentType.RIGHT
                ),
                makeCell(report.scope === 'ppdb' ? '-' : formatRupiah(it.paidAmount), AlignmentType.RIGHT),
                makeCell(report.scope === 'ppdb' ? '-' : formatRupiah(it.remainingAmount), AlignmentType.RIGHT),
              ],
            })
          ),
          new TableRow({
            children: [
              makeCell('', AlignmentType.CENTER, true, 'E2E8F0'),
              makeCell(`TOTAL TAGIHAN (${statusLabel(st.overallStatus).toUpperCase()})`, AlignmentType.LEFT, true, 'E2E8F0'),
              makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT, true, 'E2E8F0'),
            ],
          }),
        ],
      });

      return {
        properties: {
          page: {
            size: { orientation: 'portrait' as const },
            margin: { top: 600, bottom: 600, left: 700, right: 700 },
          },
        },
        children: [
          buildDocxKopTable(school, logoBuf),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 220, after: 140 },
            children: [new TextRun({ text: meta.studentTitle, bold: true, size: 22, color: '0F172A' })],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: `Nama Siswa: `, bold: true, size: 18 }),
              new TextRun({ text: `${st.fullName}   |   NISN: ${st.nisn} / NIS: ${st.nis}`, size: 18 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({ text: `Kelas / Kampus: `, bold: true, size: 18 }),
              new TextRun({ text: `${st.className} (${st.majorName})   |   Kampus ${st.campus}`, size: 18 }),
            ],
          }),
          itemTable,
          new Paragraph({ spacing: { before: 320 }, children: [] }),
          buildDocxSignatureTable(school, signer, meta.treasurerTitle, hmSigBuf, trSigBuf, stampBuf),
        ],
      };
    });

    const doc = new Document({
      sections:
        sections.length > 0
          ? sections
          : [
              {
                children: [
                  buildDocxKopTable(school, logoBuf),
                  new Paragraph({ text: 'Tidak ada data siswa yang sesuai filter.' }),
                ],
              },
            ],
    });
    return Buffer.from(await Packer.toBuffer(doc));
  }

  // Class Recap Mode — grouped per class with every student & bill details
  const classGroups = groupStudentsByClass(report.classRecap, report.students);

  const makeMultilineCell = (lines: string[]) =>
    new TableCell({
      children:
        lines.length > 0
          ? lines.map(
              (line) =>
                new Paragraph({
                  children: [new TextRun({ text: `• ${line}`, size: 14, color: '334155' })],
                })
            )
          : [new Paragraph({ children: [new TextRun({ text: '-', size: 14, color: '94A3B8' })] })],
    });

  const classSectionElements: (Paragraph | Table)[] = [];

  classGroups.forEach(({ classInfo, students: clsStudents }, cIdx) => {
    classSectionElements.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: `${cIdx + 1}. Kelas ${classInfo.className} — Kampus ${classInfo.campus} (${classInfo.majorName}) · ${clsStudents.length} Siswa`,
            bold: true,
            size: 18,
            color: '0F172A',
          }),
        ],
      })
    );

    const rows: TableRow[] =
      report.scope === 'ppdb'
        ? [
            new TableRow({
              children: [
                makeHeaderCell('No', AlignmentType.CENTER),
                makeHeaderCell('NISN / NIS'),
                makeHeaderCell('Nama Siswa'),
                makeHeaderCell('Rincian Seragam & Item'),
                makeHeaderCell('Beasiswa PPDB', AlignmentType.RIGHT),
                makeHeaderCell('Tagihan Netto', AlignmentType.RIGHT),
                makeHeaderCell('Terbayar', AlignmentType.RIGHT),
                makeHeaderCell('Sisa Tunggakan', AlignmentType.RIGHT),
                makeHeaderCell('Status', AlignmentType.CENTER),
              ],
            }),
            ...clsStudents.map(
              (st, sIdx) =>
                new TableRow({
                  children: [
                    makeCell(String(sIdx + 1), AlignmentType.CENTER),
                    makeCell(`${st.nisn} / ${st.nis}`),
                    makeCell(st.fullName, AlignmentType.LEFT, true),
                    makeMultilineCell(getStudentBillItemLines(st, 'ppdb')),
                    makeCell(formatRupiah(st.ppdbScholarshipTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.ppdbNetTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
                    makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER),
                  ],
                })
            ),
            new TableRow({
              children: [
                makeCell('', AlignmentType.CENTER, true, 'F1F5F9'),
                makeCell('SUBTOTAL', AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell('', AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.ppdbScholarshipTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.ppdbNetTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, 'F1F5F9'),
              ],
            }),
          ]
        : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
        ? [
            new TableRow({
              children: [
                makeHeaderCell('No', AlignmentType.CENTER),
                makeHeaderCell('NISN / NIS'),
                makeHeaderCell('Nama Siswa'),
                makeHeaderCell('Rincian Tagihan'),
                makeHeaderCell(
                  report.scope === 'pengembangan' ? 'Tagihan Pengembangan' : 'Tagihan SPP',
                  AlignmentType.RIGHT
                ),
                makeHeaderCell('Terbayar', AlignmentType.RIGHT),
                makeHeaderCell('Sisa Tunggakan', AlignmentType.RIGHT),
                makeHeaderCell('Status', AlignmentType.CENTER),
              ],
            }),
            ...clsStudents.map(
              (st, sIdx) =>
                new TableRow({
                  children: [
                    makeCell(String(sIdx + 1), AlignmentType.CENTER),
                    makeCell(`${st.nisn} / ${st.nis}`),
                    makeCell(st.fullName, AlignmentType.LEFT, true),
                    makeMultilineCell(getStudentBillItemLines(st, report.scope)),
                    makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
                    makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER),
                  ],
                })
            ),
            new TableRow({
              children: [
                makeCell('', AlignmentType.CENTER, true, 'F1F5F9'),
                makeCell('SUBTOTAL', AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell('', AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandBillTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, 'F1F5F9'),
              ],
            }),
          ]
        : [
            new TableRow({
              children: [
                makeHeaderCell('No', AlignmentType.CENTER),
                makeHeaderCell('NISN / NIS'),
                makeHeaderCell('Nama Siswa'),
                makeHeaderCell('PPDB Net', AlignmentType.RIGHT),
                makeHeaderCell('Beasiswa', AlignmentType.RIGHT),
                makeHeaderCell('Total SPP', AlignmentType.RIGHT),
                makeHeaderCell('Pengembangan', AlignmentType.RIGHT),
                makeHeaderCell('Total Tagihan', AlignmentType.RIGHT),
                makeHeaderCell('Terbayar', AlignmentType.RIGHT),
                makeHeaderCell('Tunggakan', AlignmentType.RIGHT),
                makeHeaderCell('Status', AlignmentType.CENTER),
              ],
            }),
            ...clsStudents.map(
              (st, sIdx) =>
                new TableRow({
                  children: [
                    makeCell(String(sIdx + 1), AlignmentType.CENTER),
                    makeCell(`${st.nisn} / ${st.nis}`),
                    makeCell(st.fullName, AlignmentType.LEFT, true),
                    makeCell(formatRupiah(st.ppdbNetTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.ppdbScholarshipTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.sppTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.pengembanganTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
                    makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
                    makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER),
                  ],
                })
            ),
            new TableRow({
              children: [
                makeCell('', AlignmentType.CENTER, true, 'F1F5F9'),
                makeCell('SUBTOTAL', AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.ppdbNetTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.ppdbScholarshipTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.sppTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.pengembanganTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandBillTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, 'F1F5F9'),
                makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, 'F1F5F9'),
              ],
            }),
          ];

    classSectionElements.push(
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows })
    );
  });

  if (classGroups.length === 0) {
    classSectionElements.push(
      new Paragraph({
        spacing: { before: 160, after: 160 },
        children: [new TextRun({ text: 'Tidak ada data siswa yang sesuai filter laporan.', size: 18, color: '64748B' })],
      })
    );
  } else {
    const grandRow =
      report.scope === 'ppdb'
        ? new TableRow({
            children: [
              makeCell(
                `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa · ${classGroups.length} Kelas)`,
                AlignmentType.LEFT,
                true,
                'E2E8F0'
              ),
              makeCell(`Beasiswa: ${formatRupiah(report.totals.ppdbScholarshipTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Netto: ${formatRupiah(report.totals.ppdbNetTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
            ],
          })
        : report.scope === 'spp_1' || report.scope === 'spp_2' || report.scope === 'pengembangan'
        ? new TableRow({
            children: [
              makeCell(
                `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa · ${classGroups.length} Kelas)`,
                AlignmentType.LEFT,
                true,
                'E2E8F0'
              ),
              makeCell(`Tagihan: ${formatRupiah(report.totals.grandBillTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
            ],
          })
        : new TableRow({
            children: [
              makeCell(
                `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa · ${classGroups.length} Kelas)`,
                AlignmentType.LEFT,
                true,
                'E2E8F0'
              ),
              makeCell(`PPDB: ${formatRupiah(report.totals.ppdbNetTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Beasiswa: ${formatRupiah(report.totals.ppdbScholarshipTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`SPP: ${formatRupiah(report.totals.sppTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Pengembangan: ${formatRupiah(report.totals.pengembanganTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Tagihan: ${formatRupiah(report.totals.grandBillTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
              makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, 'E2E8F0'),
            ],
          });
    classSectionElements.push(new Paragraph({ spacing: { before: 160 }, children: [] }));
    classSectionElements.push(
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [grandRow] })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { orientation: 'landscape' },
            margin: { top: 600, bottom: 600, left: 600, right: 600 },
          },
        },
        children: [
          buildDocxKopTable(school, logoBuf),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 180 },
            children: [new TextRun({ text: meta.classTitle, bold: true, size: 22, color: '0F172A' })],
          }),
          ...classSectionElements,
          new Paragraph({ spacing: { before: 300 }, children: [] }),
          buildDocxSignatureTable(school, signer, meta.treasurerTitle, hmSigBuf, trSigBuf, stampBuf),
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
