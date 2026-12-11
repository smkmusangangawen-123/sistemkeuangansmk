import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClassRecapRow, IntegratedStudentSummary } from '../types/finance';
import {
  formatStatusLabelId,
  getStudentBillItemLines,
  groupStudentsByClass,
} from './classRecap';

const sampleClasses: ClassRecapRow[] = [
  {
    classId: 1,
    className: 'X RPL 1',
    campus: 1,
    majorName: 'Rekayasa Perangkat Lunak',
    studentCount: 2,
    ppdbNetTotal: 590000,
    ppdbScholarshipTotal: 0,
    sppTotal: 2100000,
    pengembanganTotal: 5000000,
    grandBillTotal: 2100000,
    grandPaidTotal: 1200000,
    grandRemainingTotal: 900000,
    lunasCount: 0,
    belumLunasCount: 2,
  },
  {
    classId: 2,
    className: 'X AKL 1',
    campus: 2,
    majorName: 'Akuntansi & Keuangan Lembaga',
    studentCount: 1,
    ppdbNetTotal: 335000,
    ppdbScholarshipTotal: 350000,
    sppTotal: 975000,
    pengembanganTotal: 2500000,
    grandBillTotal: 335000,
    grandPaidTotal: 335000,
    grandRemainingTotal: 0,
    lunasCount: 1,
    belumLunasCount: 0,
  },
];

const sampleStudents: IntegratedStudentSummary[] = [
  {
    studentId: 10,
    nisn: '0091001004',
    nis: '261004',
    fullName: 'Aulia Rahmawati',
    campus: 1,
    classId: 1,
    className: 'X RPL 1',
    majorId: 1,
    majorCode: 'RPL',
    majorName: 'Rekayasa Perangkat Lunak',
    ppdbUniformTotal: 0,
    ppdbScholarshipTotal: 0,
    ppdbScholarshipName: '',
    ppdbNetTotal: 0,
    ppdbPaidTotal: 0,
    sppTotal: 1050000,
    sppPaidTotal: 500000,
    pengembanganTotal: 0,
    pengembanganPaidTotal: 0,
    grandBillTotal: 1050000,
    grandPaidTotal: 500000,
    grandRemainingTotal: 550000,
    overallStatus: 'cicilan',
    lineItems: [
      {
        label: 'SPP Juli 2026',
        amount: 350000,
        netAmount: 350000,
        paidAmount: 350000,
        remainingAmount: 0,
        status: 'lunas',
      },
      {
        label: 'SPP Agustus 2026',
        amount: 350000,
        netAmount: 350000,
        paidAmount: 150000,
        remainingAmount: 200000,
        status: 'cicilan',
      },
    ],
  },
  {
    studentId: 11,
    nisn: '0091001003',
    nis: '261003',
    fullName: 'Rizky Maulana',
    campus: 1,
    classId: 1,
    className: 'X RPL 1',
    majorId: 1,
    majorCode: 'RPL',
    majorName: 'Rekayasa Perangkat Lunak',
    ppdbUniformTotal: 590000,
    ppdbScholarshipTotal: 0,
    ppdbScholarshipName: '',
    ppdbNetTotal: 590000,
    ppdbPaidTotal: 0,
    sppTotal: 1050000,
    sppPaidTotal: 700000,
    pengembanganTotal: 0,
    pengembanganPaidTotal: 0,
    grandBillTotal: 1050000,
    grandPaidTotal: 700000,
    grandRemainingTotal: 350000,
    overallStatus: 'cicilan',
    lineItems: [],
  },
  {
    studentId: 20,
    nisn: '0092001001',
    nis: '262001',
    fullName: 'Salsabila Az-Zahra',
    campus: 2,
    classId: 2,
    className: 'X AKL 1',
    majorId: 2,
    majorCode: 'AKL',
    majorName: 'Akuntansi & Keuangan Lembaga',
    ppdbUniformTotal: 685000,
    ppdbScholarshipTotal: 350000,
    ppdbScholarshipName: 'Beasiswa KIP / Yatim',
    ppdbNetTotal: 335000,
    ppdbPaidTotal: 335000,
    sppTotal: 0,
    sppPaidTotal: 0,
    pengembanganTotal: 0,
    pengembanganPaidTotal: 0,
    grandBillTotal: 335000,
    grandPaidTotal: 335000,
    grandRemainingTotal: 0,
    overallStatus: 'lunas',
    lineItems: [
      {
        label: 'Seragam Olahraga (Ukuran M)',
        amount: 185000,
        netAmount: 185000,
        paidAmount: 0,
        remainingAmount: 185000,
        status: 'lunas',
      },
      {
        label: 'Potongan Beasiswa: Beasiswa KIP / Yatim',
        amount: 0,
        discount: 350000,
        netAmount: -350000,
        paidAmount: 0,
        remainingAmount: 0,
        status: 'lunas',
      },
    ],
  },
];

test('groupStudentsByClass groups every student under their class recap order', () => {
  const groups = groupStudentsByClass(sampleClasses, sampleStudents);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].classInfo.className, 'X RPL 1');
  assert.deepEqual(
    groups[0].students.map((s) => s.fullName),
    ['Aulia Rahmawati', 'Rizky Maulana']
  );
  assert.equal(groups[1].classInfo.className, 'X AKL 1');
  assert.deepEqual(
    groups[1].students.map((s) => s.fullName),
    ['Salsabila Az-Zahra']
  );
});

test('getStudentBillItemLines formats SPP and PPDB student bill items cleanly', () => {
  const sppLines = getStudentBillItemLines(sampleStudents[0], 'spp_1');
  assert.equal(sppLines.length, 2);
  assert.match(sppLines[0], /^SPP Juli 2026 \(Rp\s?350\.000\)$/);

  const ppdbLines = getStudentBillItemLines(sampleStudents[2], 'ppdb');
  assert.equal(ppdbLines.length, 2);
  assert.match(ppdbLines[0], /^Seragam Olahraga \(Ukuran M\) \(Rp\s?185\.000\)$/);
  assert.match(ppdbLines[1], /^Beasiswa KIP \/ Yatim \(-Rp\s?350\.000\)$/);
});

test('formatStatusLabelId maps internal statuses to Indonesian labels', () => {
  assert.equal(formatStatusLabelId('lunas'), 'Lunas');
  assert.equal(formatStatusLabelId('cicilan'), 'Cicilan');
  assert.equal(formatStatusLabelId('belum_lunas'), 'Belum Lunas');
});
