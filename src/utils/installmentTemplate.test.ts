import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferClassMetadata,
  normalizePersonName,
  parseInstallmentWorkbookSheets,
  parseRupiahCell,
  sanitizeExcelSheetName,
} from './installmentTemplate';

test('parseRupiahCell parses Indonesian Rupiah strings and numbers accurately', () => {
  assert.equal(parseRupiahCell('Rp810.000'), 810000);
  assert.equal(parseRupiahCell('Rp 1.380.000'), 1380000);
  assert.equal(parseRupiahCell('Rp0'), 0);
  assert.equal(parseRupiahCell('515.000'), 515000);
  assert.equal(parseRupiahCell(500000), 500000);
  assert.equal(parseRupiahCell(''), null);
  assert.equal(parseRupiahCell(null), null);
  assert.equal(Number.isNaN(parseRupiahCell('abc')), true);
});

test('inferClassMetadata extracts grade level and major code from class tab names', () => {
  assert.deepEqual(inferClassMetadata('X TKJ'), {
    gradeLevel: 'X',
    majorCode: 'TKJ',
    majorName: 'TKJ',
  });
  assert.deepEqual(inferClassMetadata('XI RPL 1'), {
    gradeLevel: 'XI',
    majorCode: 'RPL',
    majorName: 'RPL',
  });
  assert.deepEqual(inferClassMetadata('X TSM'), {
    gradeLevel: 'X',
    majorCode: 'TSM',
    majorName: 'TSM',
  });
});

test('sanitizeExcelSheetName enforces Excel 31-char limit and strips invalid symbols', () => {
  assert.equal(sanitizeExcelSheetName('X TKJ / 1 : [Baru]'), 'X TKJ 1 Baru');
  assert.equal(sanitizeExcelSheetName('A'.repeat(40)).length, 31);
});

test('normalizePersonName trims and collapses spaces uppercase', () => {
  assert.equal(normalizePersonName('  Raafi   Dhia Pratama '), 'RAAFI DHIA PRATAMA');
});

test('parseInstallmentWorkbookSheets parses multi-sheet merged-header layout matching reference screenshot', () => {
  const sheetXtsm: unknown[][] = [
    ['No', 'Nama', 'Pembayaran', null, null, null, null, 'Keterangan'],
    [null, null, 'Total', 'Angsuran 1', 'Angsuran 2', 'Angsuran 3', 'Tagihan', null],
    [1, 'RAAFI DHIA PRATAMA', 'Rp810.000', 'Rp500.000', 'Rp310.000', '', 'Rp0', 'LUNAS'],
    [2, 'A. ARFAN RAYYAN', 'Rp515.000', 'Rp220.000', 'Rp165.000', '', 'Rp130.000', ''],
    [5, 'DIPA SAPUTRA PRATAMA', 'Rp1.380.000', 'Rp500.000', 'Rp500.000', 'Rp380.000', 'Rp0', 'LUNAS'],
    [7, 'MOHKAMAD SUBHKAN VIKI N.R.', 'Rp710.000', '', '', '', '', ''],
    // Blank total row that hasn't been filled yet should be skipped cleanly
    [99, 'SISWA BELUM DIISI', '', '', '', '', '', ''],
  ];

  const sheetXtkj: unknown[][] = [
    ['No', 'Nama', 'Pembayaran', null, null, null, null, 'Keterangan'],
    [null, null, 'Total', 'Angsuran 1', 'Angsuran 2', 'Angsuran 3', 'Tagihan', null],
    [1, 'BUDI SANTOSO', 1000000, 400000, null, null, 600000, ''],
  ];

  const guideSheet: unknown[][] = [['Kolom', 'Keterangan'], ['Total', 'Total tagihan']];

  const parsed = parseInstallmentWorkbookSheets([
    { sheetName: 'X TSM', aoa: sheetXtsm },
    { sheetName: 'X TKJ', aoa: sheetXtkj },
    { sheetName: 'Petunjuk', aoa: guideSheet },
  ]);

  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.sheetsProcessed, ['X TSM', 'X TKJ']);
  assert.equal(parsed.rows.length, 5);

  const raafi = parsed.rows[0];
  assert.equal(raafi.sheetName, 'X TSM');
  assert.equal(raafi.studentName, 'RAAFI DHIA PRATAMA');
  assert.equal(raafi.totalAmount, 810000);
  assert.equal(raafi.angsuran1, 500000);
  assert.equal(raafi.angsuran2, 310000);
  assert.equal(raafi.angsuran3, 0);
  assert.equal(raafi.paidAmount, 810000);
  assert.equal(raafi.remainingAmount, 0);
  assert.equal(raafi.status, 'lunas');

  const arfan = parsed.rows[1];
  assert.equal(arfan.paidAmount, 385000);
  assert.equal(arfan.remainingAmount, 130000);
  assert.equal(arfan.status, 'cicilan');

  const dipa = parsed.rows[2];
  assert.equal(dipa.angsuran3, 380000);
  assert.equal(dipa.paidAmount, 1380000);
  assert.equal(dipa.status, 'lunas');

  const viki = parsed.rows[3];
  assert.equal(viki.totalAmount, 710000);
  assert.equal(viki.paidAmount, 0);
  assert.equal(viki.remainingAmount, 710000);
  assert.equal(viki.status, 'belum_lunas');

  const budi = parsed.rows[4];
  assert.equal(budi.sheetName, 'X TKJ');
  assert.equal(budi.status, 'cicilan');
});

test('parseInstallmentWorkbookSheets rejects installments exceeding total amount', () => {
  const badSheet: unknown[][] = [
    ['No', 'Nama', 'Pembayaran', null, null, null, null, 'Keterangan'],
    [null, null, 'Total', 'Angsuran 1', 'Angsuran 2', 'Angsuran 3', 'Tagihan', null],
    [1, 'OVERPAY STUDENT', 'Rp500.000', 'Rp400.000', 'Rp200.000', '', 'Rp0', ''],
  ];

  const parsed = parseInstallmentWorkbookSheets([{ sheetName: 'X TKR', aoa: badSheet }]);
  assert.equal(parsed.rows.length, 0);
  assert.equal(parsed.errors.length, 1);
  assert.match(parsed.errors[0].message, /melebihi Total tagihan/);
});
