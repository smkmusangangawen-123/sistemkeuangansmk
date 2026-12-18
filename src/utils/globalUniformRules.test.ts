import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGlobalUniformTotals,
  parseGlobalUniformPastedText,
  parseGlobalUniformWorkbookSheets,
  validateGlobalUniformRows,
} from './globalUniformRules';

test('calculateGlobalUniformTotals computes sisaTagihan and payment status accurately', () => {
  assert.deepEqual(calculateGlobalUniformTotals(1425000, 1425000), {
    totalPesanan: 1425000,
    angsuran: 1425000,
    sisaTagihan: 0,
    status: 'lunas',
  });
  assert.deepEqual(calculateGlobalUniformTotals(1425000, 600000), {
    totalPesanan: 1425000,
    angsuran: 600000,
    sisaTagihan: 825000,
    status: 'cicilan',
  });
  assert.deepEqual(calculateGlobalUniformTotals(1000000, 0), {
    totalPesanan: 1000000,
    angsuran: 0,
    sisaTagihan: 1000000,
    status: 'belum_lunas',
  });
});

test('validateGlobalUniformRows catches missing name, invalid total, and excessive installment', () => {
  const res = validateGlobalUniformRows([
    { rowNumber: 1, studentName: 'Ahmad', totalPesanan: 1200000, angsuran: 500000 },
    { rowNumber: 2, studentName: '', totalPesanan: 1200000, angsuran: 0 },
    { rowNumber: 3, studentName: 'Budi', totalPesanan: 0, angsuran: 0 },
    { rowNumber: 4, studentName: 'Citra', totalPesanan: 800000, angsuran: 900000 },
    // completely blank placeholder row should be skipped cleanly
    { rowNumber: 5, studentName: '', totalPesanan: 0, angsuran: 0 },
  ]);

  assert.equal(res.valid.length, 1);
  assert.equal(res.valid[0].sisaTagihan, 700000);
  assert.equal(res.valid[0].status, 'cicilan');
  assert.equal(res.errors.length, 3);
  assert.equal(res.errors[0].field, 'nama_siswa');
  assert.equal(res.errors[1].field, 'total_pesanan');
  assert.equal(res.errors[2].field, 'angsuran');
});

test('parseGlobalUniformWorkbookSheets parses single-Angsuran format and auto-computes Sisa Tagihan', () => {
  const parsed = parseGlobalUniformWorkbookSheets([
    {
      sheetName: 'X TKJ',
      aoa: [
        ['No', 'Nama Siswa', 'Kelas', 'Total Pesanan', 'Angsuran', 'Sisa Tagihan', 'Keterangan'],
        [1, 'RAAFI DHIA PRATAMA', 'X TKJ', 'Rp1.425.000', 'Rp600.000', 'Rp825.000', 'Cicilan'],
        [2, 'DIPA SAPUTRA', 'X TKJ', '1380000', '1380000', '0', 'LUNAS'],
        [3, 'BAGAS PRATAMA', '', '1100000', '-', '1100000', ''],
      ],
    },
  ]);

  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.sheetsProcessed, ['X TKJ']);
  assert.equal(parsed.rows.length, 3);

  assert.equal(parsed.rows[0].studentName, 'RAAFI DHIA PRATAMA');
  assert.equal(parsed.rows[0].className, 'X TKJ');
  assert.equal(parsed.rows[0].totalPesanan, 1425000);
  assert.equal(parsed.rows[0].angsuran, 600000);
  assert.equal(parsed.rows[0].sisaTagihan, 825000);
  assert.equal(parsed.rows[0].status, 'cicilan');

  assert.equal(parsed.rows[1].sisaTagihan, 0);
  assert.equal(parsed.rows[1].status, 'lunas');

  assert.equal(parsed.rows[2].className, 'X TKJ');
  assert.equal(parsed.rows[2].angsuran, 0);
  assert.equal(parsed.rows[2].sisaTagihan, 1100000);
  assert.equal(parsed.rows[2].status, 'belum_lunas');
});

test('parseGlobalUniformWorkbookSheets also supports multi-Angsuran 1..3 columns', () => {
  const parsed = parseGlobalUniformWorkbookSheets([
    {
      sheetName: 'X TKR',
      aoa: [
        ['No', 'Nama Siswa', 'Total Pesanan', 'Angsuran 1', 'Angsuran 2', 'Angsuran 3', 'Sisa Tagihan'],
        [1, 'ANDI SAPUTRA', 1425000, 600000, 600000, 225000, 0],
      ],
    },
  ]);

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].angsuran, 1425000);
  assert.equal(parsed.rows[0].sisaTagihan, 0);
  assert.equal(parsed.rows[0].status, 'lunas');
  assert.equal(parsed.rows[0].installments.length, 3);
});

test('parseGlobalUniformPastedText parses both headered and headerless Excel paste blocks', () => {
  const headered = parseGlobalUniformPastedText(
    'Nama Siswa\tTotal Pesanan\tAngsuran\tSisa Tagihan\n' +
      'SITI AISYAH\t1.500.000\t500.000\t1.000.000\n' +
      'BUDI SANTOSO\t1.200.000\t1.200.000\t0'
  );
  assert.equal(headered.errors.length, 0);
  assert.equal(headered.rows.length, 2);
  assert.equal(headered.rows[0].totalPesanan, 1500000);
  assert.equal(headered.rows[0].angsuran, 500000);

  const headerless = parseGlobalUniformPastedText(
    '1\tRIZKY PRATAMA\tX TSM\tRp1.400.000\tRp700.000\tRp700.000\n' +
      '2\tFAJAR NUGROHO\tX TKJ\t1000000\t0\t1000000'
  );
  assert.equal(headerless.errors.length, 0);
  assert.equal(headerless.rows.length, 2);
  assert.equal(headerless.rows[0].studentName, 'RIZKY PRATAMA');
  assert.equal(headerless.rows[0].className, 'X TSM');
  assert.equal(headerless.rows[0].totalPesanan, 1400000);
  assert.equal(headerless.rows[0].angsuran, 700000);
});
