import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePpdbTotals,
  canAccessExpenseScope,
  canAccessReportScope,
  canAccessSppCampus,
  canManageAdminBills,
  computePaymentStatus,
  findDuplicateStudentNisns,
  getAllowedExpenseScopes,
  numberToIndonesianWords,
  parsePpdbInstallmentsFromNote,
  resolveBillOverwriteScopes,
  resolveEffectivePermissions,
  validateBillImportRows,
  validateExcelHeaders,
  validatePpdbOrderImportRows,
  validateStudentImportRows,
  validateUniformCatalogImportRows,
  REQUIRED_BILL_EXCEL_HEADERS,
  REQUIRED_PPDB_ORDER_HEADERS,
  REQUIRED_STUDENT_EXCEL_HEADERS,
  REQUIRED_UNIFORM_CATALOG_HEADERS,
} from './financeRules';

test('calculatePpdbTotals sums multi-item uniforms and applies scholarship cap', () => {
  const items = [
    { uniformItemId: 1, size: 'L', quantity: 2, unitPrice: 150000 },
    { uniformItemId: 2, size: 'M', quantity: 1, unitPrice: 125000 },
  ];

  const standard = calculatePpdbTotals(items, 100000);
  assert.equal(standard.totalUniformAmount, 425000);
  assert.equal(standard.appliedScholarship, 100000);
  assert.equal(standard.netBillAmount, 325000);

  // Scholarship exceeding total should cap at totalUniformAmount so netBillAmount never goes negative
  const fullScholarship = calculatePpdbTotals(items, 900000);
  assert.equal(fullScholarship.appliedScholarship, 425000);
  assert.equal(fullScholarship.netBillAmount, 0);
});

test('computePaymentStatus returns lunas, cicilan, or belum_lunas accurately', () => {
  assert.equal(computePaymentStatus(500000, 0), 'belum_lunas');
  assert.equal(computePaymentStatus(500000, 200000), 'cicilan');
  assert.equal(computePaymentStatus(500000, 500000), 'lunas');
  assert.equal(computePaymentStatus(0, 0), 'lunas');
});

test('RBAC dynamic delegation, scoped reports, and strict campus isolation behave as required', () => {
  const spp1Perms = resolveEffectivePermissions('bendahara_spp_1', []);
  assert.equal(canAccessSppCampus('bendahara_spp_1', spp1Perms, 1), true);
  assert.equal(canAccessSppCampus('bendahara_spp_1', spp1Perms, 2), false);
  assert.equal(canAccessReportScope('bendahara_spp_1', spp1Perms, 'spp_1'), true);
  assert.equal(canAccessReportScope('bendahara_spp_1', spp1Perms, 'spp_2'), false);
  assert.equal(canAccessReportScope('bendahara_spp_1', spp1Perms, 'terpadu'), false);
  assert.equal(spp1Perms.includes('module_pengembangan'), false);

  // Bendahara PPDB sees Laporan PPDB by default, NOT Laporan Terpadu
  const ppdbDefaultPerms = resolveEffectivePermissions('bendahara_ppdb', []);
  assert.equal(canAccessReportScope('bendahara_ppdb', ppdbDefaultPerms, 'ppdb'), true);
  assert.equal(canAccessReportScope('bendahara_ppdb', ppdbDefaultPerms, 'terpadu'), false);

  // Super Admin dynamically delegates module_pengembangan & module_reports to Bendahara 1 (PPDB)
  const ppdbDelegatedPerms = resolveEffectivePermissions('bendahara_ppdb', [
    'module_pengembangan',
    'module_reports',
  ]);
  assert.equal(canAccessReportScope('bendahara_ppdb', ppdbDelegatedPerms, 'pengembangan'), true);
  assert.equal(canAccessReportScope('bendahara_ppdb', ppdbDelegatedPerms, 'terpadu'), true);
  assert.equal(canAccessSppCampus('bendahara_ppdb', ppdbDelegatedPerms, 1), false);
});

test('validateExcelHeaders detects missing columns in uploaded templates', () => {
  const missingStudent = validateExcelHeaders(
    ['nisn', 'nama_lengkap'],
    REQUIRED_STUDENT_EXCEL_HEADERS
  );
  assert.deepEqual(missingStudent, ['nis', 'jenis_kelamin', 'kampus', 'jurusan', 'kelas']);

  const okBill = validateExcelHeaders(
    ['NISN', 'Jenis_Tagihan', 'Judul_Tagihan', 'Nominal', 'Bulan', 'Tahun'],
    REQUIRED_BILL_EXCEL_HEADERS
  );
  assert.deepEqual(okBill, []);
});

test('validateStudentImportRows validates campus 1/2, gender, and NISN format', () => {
  const result = validateStudentImportRows([
    {
      nisn: '0081234567',
      nis: '202601',
      nama_lengkap: 'Ahmad Fauzi',
      jenis_kelamin: 'L',
      kampus: 1,
      jurusan: 'TKJ',
      kelas: 'X TKJ 1',
      status_ppdb: 'ya',
    },
    {
      nisn: 'BAD',
      nis: '202602',
      nama_lengkap: 'Siti Aminah',
      jenis_kelamin: 'P',
      kampus: 3,
      jurusan: 'RPL',
      kelas: 'X RPL 1',
    },
  ]);

  assert.equal(result.valid.length, 1);
  assert.equal(result.valid[0].campus, 1);
  assert.equal(result.valid[0].isPpdbNew, true);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].rowNumber, 3);
  assert.equal(result.errors[0].field, 'nisn');
});

test('validateBillImportRows enforces valid bill type and positive amount', () => {
  const result = validateBillImportRows([
    {
      nisn: '0081234567',
      jenis_tagihan: 'spp',
      judul_tagihan: 'SPP Agustus 2026',
      nominal: 350000,
      bulan: 8,
      tahun: 2026,
    },
    {
      nisn: '0081234567',
      jenis_tagihan: 'lainnya',
      judul_tagihan: 'Iuran',
      nominal: -5000,
      bulan: 8,
      tahun: 2026,
    },
  ]);

  assert.equal(result.valid.length, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].field, 'jenis_tagihan');
});

test('validateUniformCatalogImportRows validates item name, price, and sizes', () => {
  assert.deepEqual(
    validateExcelHeaders(['nama_item', 'harga_satuan', 'ukuran_tersedia'], REQUIRED_UNIFORM_CATALOG_HEADERS),
    []
  );

  const result = validateUniformCatalogImportRows([
    {
      nama_item: 'Rompi Jurusan',
      harga_satuan: 120000,
      ukuran_tersedia: 'S, M, L, XL',
      aktif: 'ya',
    },
    {
      nama_item: 'Kaos Kaki',
      harga_satuan: 0,
      ukuran_tersedia: 'All Size',
    },
  ]);

  assert.equal(result.valid.length, 1);
  assert.deepEqual(result.valid[0].availableSizes, ['S', 'M', 'L', 'XL']);
  assert.equal(result.valid[0].isActive, true);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].field, 'harga_satuan');
});

test('validatePpdbOrderImportRows validates NISN, uniform name, size, quantity, and scholarship', () => {
  assert.deepEqual(
    validateExcelHeaders(['nisn', 'nama_seragam', 'ukuran', 'jumlah'], REQUIRED_PPDB_ORDER_HEADERS),
    []
  );

  const result = validatePpdbOrderImportRows([
    {
      nisn: '0091001001',
      nama_seragam: 'Seragam Olahraga',
      ukuran: 'L',
      jumlah: 2,
      nama_beasiswa: 'Beasiswa Prestasi',
      nominal_beasiswa: 100000,
    },
    {
      nisn: '0091001001',
      nama_seragam: 'Seragam Batik Sekolah',
      ukuran: 'M',
      jumlah: 0,
    },
  ]);

  assert.equal(result.valid.length, 1);
  assert.equal(result.valid[0].quantity, 2);
  assert.equal(result.valid[0].scholarshipAmount, 100000);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].field, 'jumlah');

  const parsedNote = parsePpdbInstallmentsFromNote(
    'Angsuran 1: Rp600.000, Angsuran 2: Rp600.000, Angsuran 3: Rp225.000'
  );
  assert.deepEqual(parsedNote.installments, [
    { label: 'Angsuran 1', amount: 600000 },
    { label: 'Angsuran 2', amount: 600000 },
    { label: 'Angsuran 3', amount: 225000 },
  ]);
  assert.equal(parsedNote.adjustmentAmount, 0);

  const parsedAdj = parsePpdbInstallmentsFromNote(
    'Angsuran 1: Rp965.000 (Keterangan file sumber: LUNAS; selisih potongan/penyesuaian Rp460.000)'
  );
  assert.deepEqual(parsedAdj.installments, [{ label: 'Angsuran 1', amount: 965000 }]);
  assert.equal(parsedAdj.adjustmentAmount, 460000);
});

test('canManageAdminBills strictly allows only super_admin and resolveBillOverwriteScopes isolates Bendahara uploads', () => {
  assert.equal(canManageAdminBills('super_admin'), true);
  assert.equal(canManageAdminBills('bendahara_ppdb'), false);
  assert.equal(canManageAdminBills('bendahara_spp_1'), false);
  assert.equal(canManageAdminBills('bendahara_spp_2'), false);
  assert.equal(canManageAdminBills('bendahara_pengembangan'), false);

  const adminScope = resolveBillOverwriteScopes('super_admin', []);
  assert.equal(adminScope.deleteAll, true);

  const spp1Scope = resolveBillOverwriteScopes('bendahara_spp_1', ['module_spp_campus_1', 'module_import']);
  assert.equal(spp1Scope.deleteAll, false);
  assert.deepEqual(spp1Scope.scopes, [{ billType: 'spp', campus: 1 }]);

  const devScope = resolveBillOverwriteScopes('bendahara_pengembangan', ['module_pengembangan', 'module_import']);
  assert.equal(devScope.deleteAll, false);
  assert.deepEqual(devScope.scopes, [{ billType: 'pengembangan' }]);
});

test('findDuplicateStudentNisns flags duplicate NISNs in same Excel sheet before overwrite', () => {
  const parsed = validateStudentImportRows([
    {
      nisn: '0091001001',
      nis: '261001',
      nama_lengkap: 'Siswa Pertama',
      jenis_kelamin: 'L',
      kampus: 1,
      jurusan: 'TKJ',
      kelas: 'X TKJ 1',
    },
    {
      nisn: '0091001001',
      nis: '261002',
      nama_lengkap: 'Siswa Duplikat',
      jenis_kelamin: 'P',
      kampus: 1,
      jurusan: 'TKJ',
      kelas: 'X TKJ 1',
    },
  ]);

  assert.equal(parsed.errors.length, 0);
  const dupErrors = findDuplicateStudentNisns(parsed.valid);
  assert.equal(dupErrors.length, 1);
  assert.equal(dupErrors[0].rowNumber, 3);
  assert.equal(dupErrors[0].field, 'nisn');
});

test('getAllowedExpenseScopes isolates Bendahara roles and grants Super Admin full access', () => {
  const adminScopes = getAllowedExpenseScopes('super_admin', []);
  assert.deepEqual(adminScopes, ['ppdb', 'spp_1', 'spp_2', 'pengembangan']);

  const spp1Perms = resolveEffectivePermissions('bendahara_spp_1', []);
  assert.deepEqual(getAllowedExpenseScopes('bendahara_spp_1', spp1Perms), ['spp_1']);
  assert.equal(canAccessExpenseScope('bendahara_spp_1', spp1Perms, 'spp_1'), true);
  assert.equal(canAccessExpenseScope('bendahara_spp_1', spp1Perms, 'spp_2'), false);
  assert.equal(canAccessExpenseScope('bendahara_spp_1', spp1Perms, 'ppdb'), false);

  const ppdbDelegated = resolveEffectivePermissions('bendahara_ppdb', ['module_pengembangan']);
  assert.deepEqual(getAllowedExpenseScopes('bendahara_ppdb', ppdbDelegated), [
    'ppdb',
    'pengembangan',
  ]);
});

test('numberToIndonesianWords formats Rupiah amounts into valid Indonesian Terbilang', () => {
  assert.equal(numberToIndonesianWords(0), 'Nol Rupiah');
  assert.equal(numberToIndonesianWords(1500), 'Seribu Lima Ratus Rupiah');
  assert.equal(numberToIndonesianWords(350000), 'Tiga Ratus Lima Puluh Ribu Rupiah');
  assert.equal(numberToIndonesianWords(1250000), 'Satu Juta Dua Ratus Lima Puluh Ribu Rupiah');
  assert.equal(numberToIndonesianWords(11500000), 'Sebelas Juta Lima Ratus Ribu Rupiah');
});


