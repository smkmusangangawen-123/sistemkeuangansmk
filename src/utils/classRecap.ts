import type {
  ClassRecapRow,
  IntegratedStudentSummary,
  PaymentStatus,
  ReportScope,
} from '../types/finance';
import { formatRupiah } from './financeRules';

export interface ClassStudentGroup {
  classInfo: ClassRecapRow;
  students: IntegratedStudentSummary[];
}

export function formatStatusLabelId(status: PaymentStatus): string {
  return status === 'lunas' ? 'Lunas' : status === 'cicilan' ? 'Cicilan' : 'Belum Lunas';
}

export function groupStudentsByClass(
  classRecap: ClassRecapRow[],
  students: IntegratedStudentSummary[]
): ClassStudentGroup[] {
  const byClass = new Map<number, IntegratedStudentSummary[]>();
  for (const st of students) {
    const list = byClass.get(st.classId);
    if (list) {
      list.push(st);
    } else {
      byClass.set(st.classId, [st]);
    }
  }

  return classRecap.map((classInfo) => ({
    classInfo,
    students: byClass.get(classInfo.classId) || [],
  }));
}

export function getStudentBillItemLines(
  student: IntegratedStudentSummary,
  scope: ReportScope
): string[] {
  const items = student.lineItems || [];
  if (items.length === 0) return [];

  if (scope === 'ppdb') {
    const uniformLines = items
      .filter((it) => !it.label.startsWith('Potongan Beasiswa:'))
      .map((it) => `${it.label} (${formatRupiah(it.netAmount)})`);
    if (student.ppdbScholarshipTotal > 0) {
      const schName = student.ppdbScholarshipName?.trim() || 'Beasiswa PPDB';
      uniformLines.push(`${schName} (-${formatRupiah(student.ppdbScholarshipTotal)})`);
    }
    return uniformLines;
  }

  return items.map((it) => `${it.label} (${formatRupiah(it.netAmount)})`);
}
