import * as XLSX from 'xlsx';
import type { AuthenticatedUser } from './auth';
import { assertCampusAccess } from './auth';
import { db, logActivity } from './db';
import {
  calculatePpdbTotals,
  computePaymentStatus,
  findDuplicateStudentNisns,
  REQUIRED_BILL_EXCEL_HEADERS,
  REQUIRED_PPDB_ORDER_HEADERS,
  REQUIRED_STUDENT_EXCEL_HEADERS,
  REQUIRED_UNIFORM_CATALOG_HEADERS,
  resolveBillOverwriteScopes,
  validateBillImportRows,
  validateExcelHeaders,
  validatePpdbOrderImportRows,
  validateStudentImportRows,
  validateUniformCatalogImportRows,
  type RowValidationError,
} from '../src/utils/financeRules';
import {
  inferClassMetadata,
  normalizePersonName,
  parseInstallmentWorkbookSheets,
  sanitizeExcelSheetName,
} from '../src/utils/installmentTemplate';
import {
  isGlobalUniformHeaderRow,
  parseGlobalUniformWorkbookSheets,
  validateGlobalUniformRows,
  type GlobalUniformInputRow,
} from '../src/utils/globalUniformRules';

export function buildStudentTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      nisn: '0091009901',
      nis: '261099',
      nama_lengkap: 'Muhammad Ilham',
      jenis_kelamin: 'L',
      kampus: 1,
      jurusan: 'TKJ',
      kelas: 'X TKJ 1',
      tingkat: 'X',
      nama_wali: 'Hendra Gunawan',
      no_hp_wali: '081299001122',
      status_ppdb: 'ya',
    },
    {
      nisn: '0092009902',
      nis: '262099',
      nama_lengkap: 'Zahra Khairunnisa',
      jenis_kelamin: 'P',
      kampus: 2,
      jurusan: 'AKL',
      kelas: 'X AKL 1',
      tingkat: 'X',
      nama_wali: 'Siti Aminah',
      no_hp_wali: '081299003344',
      status_ppdb: 'ya',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 }, { wch: 10 }, { wch: 24 }, { wch: 14 }, { wch: 10 },
    { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 20 }, { wch: 16 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');

  const guide = [
    { Kolom: 'nisn', Keterangan: 'Wajib. Nomor Induk Siswa Nasional (6-15 digit angka).' },
    { Kolom: 'nis', Keterangan: 'Nomor Induk Sekolah.' },
    { Kolom: 'nama_lengkap', Keterangan: 'Wajib. Nama lengkap siswa.' },
    { Kolom: 'jenis_kelamin', Keterangan: 'Wajib. Isi L atau P.' },
    { Kolom: 'kampus', Keterangan: 'Wajib. Isi 1 (Kampus 1) atau 2 (Kampus 2).' },
    { Kolom: 'jurusan', Keterangan: 'Wajib. Kode atau nama jurusan (misal: TKJ, RPL, AKL).' },
    { Kolom: 'kelas', Keterangan: 'Wajib. Nama kelas (misal: X TKJ 1).' },
    { Kolom: 'tingkat', Keterangan: 'Opsional. X, XI, atau XII.' },
    { Kolom: 'status_ppdb', Keterangan: 'Opsional. Isi "ya" untuk siswa baru PPDB.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 18 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function exportStudentsBuffer(): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const rows = await db.all<{
    nisn: string;
    nis: string;
    fullName: string;
    gender: string;
    campus: number;
    majorCode: string;
    className: string;
    gradeLevel: string;
    parentName: string;
    parentPhone: string;
    isPpdbNew: number;
  }>(
    `SELECT s.nisn, s.nis, s.full_name as fullName, s.gender, s.campus,
            m.code as majorCode, c.name as className, c.grade_level as gradeLevel,
            s.parent_name as parentName, s.parent_phone as parentPhone,
            s.is_ppdb_new as isPpdbNew
     FROM students s
     JOIN classes c ON c.id = s.class_id
     JOIN majors m ON m.id = s.major_id
     ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`
  );

  const sheetRows = rows.map((r) => ({
    nisn: r.nisn,
    nis: r.nis,
    nama_lengkap: r.fullName,
    jenis_kelamin: r.gender,
    kampus: r.campus,
    jurusan: r.majorCode,
    kelas: r.className,
    tingkat: r.gradeLevel,
    nama_wali: r.parentName,
    no_hp_wali: r.parentPhone,
    status_ppdb: r.isPpdbNew === 1 ? 'ya' : 'tidak',
  }));

  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0
      ? sheetRows
      : [
          {
            nisn: '',
            nis: '',
            nama_lengkap: '',
            jenis_kelamin: '',
            kampus: '',
            jurusan: '',
            kelas: '',
            tingkat: '',
            nama_wali: '',
            no_hp_wali: '',
            status_ppdb: 'tidak',
          },
        ]
  );
  ws['!cols'] = [
    { wch: 15 }, { wch: 10 }, { wch: 24 }, { wch: 14 }, { wch: 10 },
    { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 20 }, { wch: 16 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export function buildBillTemplateBuffer(user: AuthenticatedUser): Buffer {
  const wb = XLSX.utils.book_new();
  const defaultType =
    user.role === 'bendahara_pengembangan' ? 'pengembangan' : 'spp';
  const defaultCampusNisn =
    user.assignedCampus === 2 ? '0092001001' : '0091001001';

  const sampleRows = [
    {
      nisn: defaultCampusNisn,
      jenis_tagihan: defaultType,
      judul_tagihan:
        defaultType === 'spp'
          ? 'SPP Oktober 2026'
          : 'Dana Pengembangan Gedung Tahap 2',
      nominal: defaultType === 'spp' ? 350000 : 1500000,
      bulan: 10,
      tahun: 2026,
      jatuh_tempo: '2026-10-20',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 }, { wch: 16 }, { wch: 34 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Tagihan');

  const guide = [
    { Kolom: 'nisn', Keterangan: 'Wajib. NISN siswa yang sudah terdaftar di Master Data.' },
    { Kolom: 'jenis_tagihan', Keterangan: 'Wajib. Isi "spp" atau "pengembangan".' },
    { Kolom: 'judul_tagihan', Keterangan: 'Wajib. Contoh: SPP Oktober 2026.' },
    { Kolom: 'nominal', Keterangan: 'Wajib. Angka bulat positif tanpa Rp (contoh: 350000).' },
    { Kolom: 'bulan', Keterangan: 'Angka bulan 1-12 (wajib untuk SPP).' },
    { Kolom: 'tahun', Keterangan: 'Wajib. Tahun 4 digit (contoh: 2026).' },
    { Kolom: 'jatuh_tempo', Keterangan: 'Opsional. Format YYYY-MM-DD.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 18 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

function extractSheetRows(buffer: Buffer): {
  headers: string[];
  rows: Record<string, unknown>[];
  error?: string;
} {
  try {
    const wb = XLSX.read(buffer, { type: 'buffer', raw: true });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      return { headers: [], rows: [], error: 'File Excel/CSV tidak memiliki worksheet.' };
    }
    const ws = wb.Sheets[firstSheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    if (aoa.length < 2) {
      return {
        headers: [],
        rows: [],
        error: 'File Excel/CSV kosong atau hanya berisi header tanpa baris data.',
      };
    }
    const headers = (aoa[0] || []).map((cell) => String(cell ?? '').trim());
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true });
    return { headers, rows };
  } catch {
    return {
      headers: [],
      rows: [],
      error: 'Format file tidak valid. Pastikan file bertipe .xlsx, .xls, atau .csv yang benar.',
    };
  }
}

export async function importStudentsFromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser
): Promise<{
  ok: boolean;
  importedCount: number;
  updatedCount: number;
  deletedCount?: number;
  errors: RowValidationError[];
  message: string;
}> {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }

  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_STUDENT_EXCEL_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: 'header',
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
        },
      ],
      message: `Format template Excel tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(', ')}`,
    };
  }

  const { valid, errors } = validateStudentImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris tidak valid. Perbaiki data sebelum mengunggah ulang.`,
    };
  }

  const dupErrors = findDuplicateStudentNisns(valid);
  if (dupErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: dupErrors,
      message: `Ditemukan ${dupErrors.length} NISN duplikat di file Excel. Data lama tetap aman dan tidak dihapus.`,
    };
  }

  if (valid.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: 'File Excel tidak memiliki baris siswa yang valid untuk diimpor.',
    };
  }

  const activeYear = await db.get<{ id: number }>(
    'SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1'
  );
  if (!activeYear) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: 'Belum ada Tahun Ajaran aktif di Master Data.',
    };
  }

  let importedCount = 0;
  let deletedCount = 0;

  await db.transaction(async (tx) => {
    const delRes = await tx.run('DELETE FROM students');
    deletedCount = delRes.changes;

    for (const row of valid) {
      // Find or create major
      const majorKey = row.majorCodeOrName.toUpperCase();
      let major = await tx.get<{ id: number }>(
        'SELECT id FROM majors WHERE UPPER(code) = ? OR UPPER(name) = ? LIMIT 1',
        majorKey,
        majorKey
      );

      if (!major) {
        const code = majorKey.replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'JUR';
        const insM = await tx.run(
          'INSERT INTO majors (code, name) VALUES (?, ?)',
          code,
          row.majorCodeOrName
        );
        major = { id: insM.lastInsertRowid };
      }

      // Find or create class for this campus & active year
      let cls = await tx.get<{ id: number; campus: number }>(
        'SELECT id, campus FROM classes WHERE UPPER(name) = UPPER(?) AND academic_year_id = ? LIMIT 1',
        row.className,
        activeYear.id
      );

      if (!cls) {
        const insC = await tx.run(
          'INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)',
          row.className,
          row.gradeLevel,
          major.id,
          row.campus,
          activeYear.id
        );
        cls = { id: insC.lastInsertRowid, campus: row.campus };
      }

      await tx.run(
        `INSERT INTO students (
           nisn, nis, full_name, gender, campus, class_id, major_id,
           academic_year_id, parent_name, parent_phone, is_ppdb_new, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif')`,
        row.nisn,
        row.nis,
        row.fullName,
        row.gender,
        row.campus,
        cls.id,
        major.id,
        activeYear.id,
        row.parentName,
        row.parentPhone,
        row.isPpdbNew ? 1 : 0
      );
      importedCount += 1;
    }
  });

  await logActivity(
    user,
    'IMPORT_STUDENTS_OVERWRITE',
    'Import Excel',
    `Timpa master data siswa: ${deletedCount} siswa lama dihapus, ${importedCount} siswa baru diimpor.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount: 0,
    deletedCount,
    errors: [],
    message: `Upload berhasil: ${deletedCount} data siswa lama dihapus dan ditimpa oleh ${importedCount} data siswa baru.`,
  };
}

export async function importBillsFromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser
): Promise<{
  ok: boolean;
  importedCount: number;
  deletedCount?: number;
  errors: RowValidationError[];
  message: string;
}> {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, errors: [], message: parsed.error };
  }

  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_BILL_EXCEL_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: 'header',
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
        },
      ],
      message: `Format template tagihan tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(', ')}`,
    };
  }

  const { valid, errors } = validateBillImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris tagihan tidak valid.`,
    };
  }

  const allStudents = await db.all<{
    id: number;
    nisn: string;
    campus: 1 | 2;
    full_name: string;
  }>('SELECT id, nisn, campus, full_name FROM students');
  const studentByNisn = new Map(allStudents.map((s) => [s.nisn, s]));

  const resolvedRows: {
    studentId: number;
    campus: 1 | 2;
    billType: 'spp' | 'pengembangan';
    title: string;
    amount: number;
    billingMonth: number | null;
    billingYear: number;
    dueDate: string;
  }[] = [];

  const dbErrors: RowValidationError[] = [];

  valid.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const student = studentByNisn.get(row.nisn);

    if (!student) {
      dbErrors.push({
        rowNumber,
        field: 'nisn',
        message: `Siswa dengan NISN ${row.nisn} tidak ditemukan di Master Data.`,
      });
      return;
    }

    if (row.billType === 'spp' && !assertCampusAccess(user, student.campus)) {
      dbErrors.push({
        rowNumber,
        field: 'nisn',
        message: `Akses ditolak: Siswa ${student.full_name} terdaftar di Kampus ${student.campus}.`,
      });
      return;
    }

    if (
      row.billType === 'pengembangan' &&
      user.role !== 'super_admin' &&
      !user.effectivePermissions.includes('module_pengembangan')
    ) {
      dbErrors.push({
        rowNumber,
        field: 'jenis_tagihan',
        message: 'Akses ditolak: Anda tidak memiliki hak akses Modul Pengembangan.',
      });
      return;
    }

    resolvedRows.push({
      studentId: student.id,
      campus: student.campus,
      billType: row.billType,
      title: row.title,
      amount: row.amount,
      billingMonth: row.billingMonth,
      billingYear: row.billingYear,
      dueDate: row.dueDate,
    });
  });

  if (dbErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: dbErrors,
      message: `Validasi gagal pada ${dbErrors.length} baris tagihan.`,
    };
  }

  if (resolvedRows.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: [],
      message: 'File Excel tidak memiliki baris tagihan yang valid untuk diimpor.',
    };
  }

  const overwritePolicy = resolveBillOverwriteScopes(user.role, user.effectivePermissions);
  let deletedCount = 0;

  const insertBillSql = `
    INSERT INTO bills (
      student_id, bill_type, campus, title, billing_month, billing_year,
      amount, paid_amount, status, due_date, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'belum_lunas', ?, ?)
  `;

  await db.transaction(async (tx) => {
    if (overwritePolicy.deleteAll) {
      deletedCount = (await tx.run('DELETE FROM bills')).changes;
    } else {
      for (const scope of overwritePolicy.scopes) {
        if (scope.campus) {
          deletedCount += (
            await tx.run(
              'DELETE FROM bills WHERE bill_type = ? AND campus = ?',
              scope.billType,
              scope.campus
            )
          ).changes;
        } else {
          deletedCount += (
            await tx.run('DELETE FROM bills WHERE bill_type = ?', scope.billType)
          ).changes;
        }
      }
    }

    for (const r of resolvedRows) {
      await tx.run(
        insertBillSql,
        r.studentId,
        r.billType,
        r.campus,
        r.title,
        r.billingMonth,
        r.billingYear,
        r.amount,
        r.dueDate,
        user.id
      );
    }
  });

  await logActivity(
    user,
    'IMPORT_BILLS_OVERWRITE',
    'Import Excel',
    `Timpa data tagihan: ${deletedCount} tagihan lama dihapus, ${resolvedRows.length} tagihan baru diterbitkan.`
  );

  return {
    ok: true,
    importedCount: resolvedRows.length,
    deletedCount,
    errors: [],
    message: `Upload berhasil: ${deletedCount} tagihan lama dihapus dan ditimpa oleh ${resolvedRows.length} tagihan baru.`,
  };
}

export function buildUniformCatalogTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      nama_item: 'Rompi Jurusan Teknik',
      harga_satuan: 135000,
      ukuran_tersedia: 'S, M, L, XL, XXL',
      aktif: 'ya',
    },
    {
      nama_item: 'Dasi & Topi Sekolah',
      harga_satuan: 65000,
      ukuran_tersedia: 'All Size',
      aktif: 'ya',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 26 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Katalog_Seragam');

  const guide = [
    { Kolom: 'nama_item', Keterangan: 'Wajib. Nama item seragam (jika sudah ada, data harga & ukuran diperbarui).' },
    { Kolom: 'harga_satuan', Keterangan: 'Wajib. Angka bulat positif tanpa Rp (contoh: 135000).' },
    { Kolom: 'ukuran_tersedia', Keterangan: 'Wajib. Daftar ukuran dipisahkan koma (contoh: S, M, L, XL, XXL atau All Size).' },
    { Kolom: 'aktif', Keterangan: 'Opsional. Isi "ya" atau "tidak". Default: ya.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 20 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function exportUniformCatalogBuffer(): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const rows = await db.all<{
    id: number;
    name: string;
    unit_price: number;
    available_sizes: string;
    is_active: number;
  }>('SELECT id, name, unit_price, available_sizes, is_active FROM uniform_items ORDER BY id ASC');

  const sheetRows = rows.map((r) => {
    let sizes: string[] = [];
    try {
      sizes = JSON.parse(r.available_sizes || '[]');
    } catch {
      sizes = ['S', 'M', 'L', 'XL'];
    }
    return {
      nama_item: r.name,
      harga_satuan: r.unit_price,
      ukuran_tersedia: sizes.join(', '),
      aktif: r.is_active === 1 ? 'ya' : 'tidak',
    };
  });

  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0
      ? sheetRows
      : [{ nama_item: '', harga_satuan: '', ukuran_tersedia: '', aktif: 'ya' }]
  );
  ws['!cols'] = [{ wch: 34 }, { wch: 16 }, { wch: 26 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Katalog_Seragam');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function importUniformCatalogFromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser
): Promise<{
  ok: boolean;
  importedCount: number;
  updatedCount: number;
  errors: RowValidationError[];
  message: string;
}> {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }

  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_UNIFORM_CATALOG_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: 'header',
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
        },
      ],
      message: `Format template katalog seragam tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(', ')}`,
    };
  }

  const { valid, errors } = validateUniformCatalogImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris katalog tidak valid. Perbaiki data sebelum mengunggah ulang.`,
    };
  }

  let importedCount = 0;
  let updatedCount = 0;

  await db.transaction(async (tx) => {
    for (const row of valid) {
      const existing = await tx.get<{ id: number }>(
        'SELECT id FROM uniform_items WHERE LOWER(name) = LOWER(?) LIMIT 1',
        row.name
      );

      if (existing) {
        await tx.run(
          'UPDATE uniform_items SET name = ?, unit_price = ?, available_sizes = ?, is_active = ? WHERE id = ?',
          row.name,
          row.unitPrice,
          JSON.stringify(row.availableSizes),
          row.isActive ? 1 : 0,
          existing.id
        );
        updatedCount += 1;
      } else {
        await tx.run(
          'INSERT INTO uniform_items (name, unit_price, available_sizes, is_active) VALUES (?, ?, ?, ?)',
          row.name,
          row.unitPrice,
          JSON.stringify(row.availableSizes),
          row.isActive ? 1 : 0
        );
        importedCount += 1;
      }
    }
  });

  await logActivity(
    user,
    'IMPORT_UNIFORM_CATALOG_EXCEL',
    'PPDB',
    `Import katalog seragam: ${importedCount} item baru, ${updatedCount} diperbarui.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount,
    errors: [],
    message: `Import katalog seragam berhasil: ${importedCount} item baru ditambahkan, ${updatedCount} item diperbarui.`,
  };
}

export async function buildPpdbOrderTemplateBuffer(): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const [sampleStudent, catalogItems, allUniforms] = await Promise.all([
    db.get<{ nisn: string; full_name: string }>(
      "SELECT nisn, full_name FROM students WHERE status = 'aktif' ORDER BY id ASC LIMIT 1"
    ),
    db.all<{ name: string; available_sizes: string }>(
      'SELECT name, available_sizes FROM uniform_items WHERE is_active = 1 ORDER BY id ASC LIMIT 2'
    ),
    db.all<{ name: string; unit_price: number; available_sizes: string }>(
      'SELECT name, unit_price, available_sizes FROM uniform_items ORDER BY id ASC'
    ),
  ]);

  const nisnSample = sampleStudent?.nisn || '0091001001';
  const item1 = catalogItems[0]?.name || 'Seragam Olahraga';
  const item2 = catalogItems[1]?.name || 'Seragam Batik Sekolah';

  const sampleRows = [
    {
      nisn: nisnSample,
      nama_seragam: item1,
      ukuran: 'L',
      jumlah: 1,
      nama_beasiswa: 'Beasiswa Prestasi',
      nominal_beasiswa: 100000,
      catatan: 'Paket seragam siswa baru',
    },
    {
      nisn: nisnSample,
      nama_seragam: item2,
      ukuran: 'L',
      jumlah: 1,
      nama_beasiswa: 'Beasiswa Prestasi',
      nominal_beasiswa: 100000,
      catatan: 'Paket seragam siswa baru',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 }, { wch: 28 }, { wch: 12 }, { wch: 10 }, { wch: 22 }, { wch: 18 }, { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Pesanan_Seragam');

  const guide = [
    { Kolom: 'nisn', Keterangan: 'Wajib. NISN siswa aktif di Master Data. Beberapa baris dengan NISN sama akan digabung dalam 1 pesanan.' },
    { Kolom: 'nama_seragam', Keterangan: 'Wajib. Harus sama dengan nama item di Katalog Seragam (lihat sheet Daftar_Katalog).' },
    { Kolom: 'ukuran', Keterangan: 'Wajib. Ukuran yang tersedia pada item tersebut (misal: S, M, L, XL, XXL, atau All Size).' },
    { Kolom: 'jumlah', Keterangan: 'Wajib. Bilangan bulat minimal 1.' },
    { Kolom: 'nama_beasiswa', Keterangan: 'Opsional. Nama potongan/beasiswa PPDB siswa.' },
    { Kolom: 'nominal_beasiswa', Keterangan: 'Opsional. Nominal potongan beasiswa (Rp) per siswa.' },
    { Kolom: 'catatan', Keterangan: 'Opsional. Catatan pesanan seragam.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 20 }, { wch: 75 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  const wsCatalog = XLSX.utils.json_to_sheet(
    allUniforms.map((u) => ({
      nama_seragam: u.name,
      harga_satuan: u.unit_price,
      ukuran_tersedia: JSON.parse(u.available_sizes || '[]').join(', '),
    }))
  );
  wsCatalog['!cols'] = [{ wch: 34 }, { wch: 16 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, wsCatalog, 'Daftar_Katalog');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function exportPpdbOrdersBuffer(): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const [orders, allOrderItems] = await Promise.all([
    db.all<{
      id: number;
      nisn: string;
      full_name: string;
      campus: number;
      class_name: string;
      total_uniform_amount: number;
      scholarship_name: string;
      scholarship_amount: number;
      net_bill_amount: number;
      paid_amount: number;
      status: string;
      notes: string;
    }>(
      `SELECT o.id, s.nisn, s.full_name, s.campus, c.name as class_name,
              o.total_uniform_amount, o.scholarship_name, o.scholarship_amount,
              o.net_bill_amount, o.paid_amount, o.status, o.notes
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       JOIN classes c ON c.id = s.class_id
       ORDER BY o.id DESC`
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
       JOIN uniform_items u ON u.id = i.uniform_item_id
       ORDER BY i.id ASC`
    ),
  ]);

  const itemsByOrder = new Map<number, typeof allOrderItems>();
  for (const item of allOrderItems) {
    const arr = itemsByOrder.get(item.order_id) || [];
    arr.push(item);
    itemsByOrder.set(item.order_id, arr);
  }

  const detailRows: Record<string, unknown>[] = [];
  const recapRows: Record<string, unknown>[] = [];

  for (const o of orders) {
    const items = itemsByOrder.get(o.id) || [];

    for (const it of items) {
      detailRows.push({
        nisn: o.nisn,
        nama_siswa: o.full_name,
        kelas: o.class_name,
        kampus: o.campus,
        nama_seragam: it.uniform_name,
        ukuran: it.size,
        jumlah: it.quantity,
        harga_satuan: it.unit_price,
        subtotal: it.subtotal,
        nama_beasiswa: o.scholarship_name,
        nominal_beasiswa: o.scholarship_amount,
        catatan: o.notes,
        status: o.status,
      });
    }

    recapRows.push({
      nisn: o.nisn,
      nama_siswa: o.full_name,
      kelas: o.class_name,
      kampus: `Kampus ${o.campus}`,
      rincian_seragam: items.map((it) => `${it.uniform_name} (${it.size}) x${it.quantity}`).join('; '),
      total_seragam: o.total_uniform_amount,
      nama_beasiswa: o.scholarship_name || '-',
      nominal_beasiswa: o.scholarship_amount,
      tagihan_netto: o.net_bill_amount,
      terbayar: o.paid_amount,
      sisa_tunggakan: Math.max(0, o.net_bill_amount - o.paid_amount),
      status: o.status === 'lunas' ? 'Lunas' : o.status === 'cicilan' ? 'Cicilan' : 'Belum Lunas',
    });
  }

  const wsDetail = XLSX.utils.json_to_sheet(
    detailRows.length > 0
      ? detailRows
      : [{ nisn: '', nama_siswa: '', kelas: '', kampus: '', nama_seragam: '', ukuran: '', jumlah: '', harga_satuan: '', subtotal: '', nama_beasiswa: '', nominal_beasiswa: '', catatan: '', status: '' }]
  );
  wsDetail['!cols'] = [
    { wch: 15 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 28 },
    { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 22 },
    { wch: 16 }, { wch: 24 }, { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Pesanan_Seragam');

  const wsRecap = XLSX.utils.json_to_sheet(
    recapRows.length > 0
      ? recapRows
      : [{ nisn: '', nama_siswa: '', kelas: '', kampus: '', rincian_seragam: '', total_seragam: 0, nama_beasiswa: '', nominal_beasiswa: 0, tagihan_netto: 0, terbayar: 0, sisa_tunggakan: 0, status: '' }]
  );
  wsRecap['!cols'] = [
    { wch: 15 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 46 },
    { wch: 15 }, { wch: 22 }, { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRecap, 'Rekap_Per_Siswa');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function importPpdbOrdersFromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser
): Promise<{
  ok: boolean;
  importedCount: number;
  updatedCount: number;
  createdStudentsCount?: number;
  createdUniformsCount?: number;
  recordedPaymentsCount?: number;
  errors: RowValidationError[];
  message: string;
}> {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }

  // Auto-detect Global Uniform format (nama_siswa, total_pesanan, angsuran, sisa_tagihan)
  if (isGlobalUniformHeaderRow(parsed.headers)) {
    const globalRes = await importGlobalUniformOrdersFromBuffer(buffer, user);
    return {
      ok: globalRes.ok,
      importedCount: globalRes.importedCount,
      updatedCount: globalRes.updatedCount,
      createdStudentsCount: globalRes.createdStudentsCount,
      createdUniformsCount: globalRes.createdUniformsCount,
      recordedPaymentsCount: globalRes.recordedPaymentsCount,
      errors: globalRes.errors,
      message: globalRes.message,
    };
  }

  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_PPDB_ORDER_HEADERS);
  if (missingHeaders.length > 0) {
    // Check if workbook uses multi-row or multi-sheet Global Uniform format
    try {
      const wbProbe = XLSX.read(buffer, { type: 'buffer', raw: true });
      const probeSheets = wbProbe.SheetNames.map((sheetName) => ({
        sheetName,
        aoa: XLSX.utils.sheet_to_json<unknown[]>(wbProbe.Sheets[sheetName], {
          header: 1,
          defval: '',
          raw: true,
        }),
      }));
      const globalProbe = parseGlobalUniformWorkbookSheets(probeSheets);
      if (globalProbe.rows.length > 0 && globalProbe.errors.length === 0) {
        const globalRes = await importGlobalUniformOrdersFromBuffer(buffer, user);
        return {
          ok: globalRes.ok,
          importedCount: globalRes.importedCount,
          updatedCount: globalRes.updatedCount,
          createdStudentsCount: globalRes.createdStudentsCount,
          createdUniformsCount: globalRes.createdUniformsCount,
          recordedPaymentsCount: globalRes.recordedPaymentsCount,
          errors: globalRes.errors,
          message: globalRes.message,
        };
      }
    } catch {
      // fall through to standard header mismatch error
    }

    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: 'header',
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
        },
      ],
      message: `Format file pesanan seragam tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(', ')}`,
    };
  }

  const { valid, errors } = validatePpdbOrderImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris pesanan seragam tidak valid.`,
    };
  }

  const [activeYear, allStudents, allClasses, allMajors, allUniforms] = await Promise.all([
    db.get<{ id: number }>('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1'),
    db.all<{ id: number; nisn: string; full_name: string; class_id: number; campus: 1 | 2 }>(
      'SELECT id, nisn, full_name, class_id, campus FROM students'
    ),
    db.all<{ id: number; name: string; campus: 1 | 2; major_id: number }>(
      'SELECT id, name, campus, major_id FROM classes'
    ),
    db.all<{ id: number; code: string; name: string }>('SELECT id, code, name FROM majors'),
    db.all<{ id: number; name: string; unit_price: number; available_sizes: string }>(
      'SELECT id, name, unit_price, available_sizes FROM uniform_items'
    ),
  ]);

  if (!activeYear) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: 'Belum ada Tahun Ajaran aktif di Master Data.',
    };
  }

  const studentByNisn = new Map(allStudents.map((s) => [s.nisn, s]));
  const studentByNormName = new Map(
    allStudents.map((s) => [normalizePersonName(s.full_name), s])
  );
  const uniformByLowerName = new Map(allUniforms.map((u) => [u.name.toLowerCase(), u]));
  const dbErrors: RowValidationError[] = [];

  // Pre-validate rows that lack auto-create fields when student or uniform is missing
  valid.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const matchedStudent =
      (row.studentName ? studentByNormName.get(normalizePersonName(row.studentName)) : undefined) ||
      studentByNisn.get(row.nisn);

    if (!matchedStudent && !row.studentName) {
      dbErrors.push({
        rowNumber,
        field: 'nisn',
        message: `Siswa dengan NISN ${row.nisn} tidak ditemukan di Master Data (isi kolom nama_siswa & kelas agar siswa baru dapat ditambahkan otomatis).`,
      });
      return;
    }

    const uniform = uniformByLowerName.get(row.uniformName.toLowerCase());
    if (!uniform && !row.unitPriceOverride) {
      dbErrors.push({
        rowNumber,
        field: 'nama_seragam',
        message: `Item seragam "${row.uniformName}" tidak ditemukan di Katalog Seragam (isi harga_satuan jika ingin membuat item otomatis).`,
      });
      return;
    }

    if (uniform && row.unitPriceOverride === null) {
      let allowedSizes: string[] = [];
      try {
        allowedSizes = JSON.parse(uniform.available_sizes || '[]');
      } catch {
        allowedSizes = [];
      }
      const matchedSize = allowedSizes.find((s) => s.toLowerCase() === row.size.toLowerCase());
      if (allowedSizes.length > 0 && !matchedSize) {
        dbErrors.push({
          rowNumber,
          field: 'ukuran',
          message: `Ukuran "${row.size}" tidak tersedia untuk "${uniform.name}" (tersedia: ${allowedSizes.join(', ')}).`,
        });
      }
    }
  });

  if (dbErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: dbErrors,
      message: `Validasi gagal pada ${dbErrors.length} baris pesanan seragam.`,
    };
  }

  let importedCount = 0;
  let updatedCount = 0;
  let createdStudentsCount = 0;
  let createdUniformsCount = 0;
  let recordedPaymentsCount = 0;
  const todayDate = new Date().toISOString().slice(0, 10);

  await db.transaction(async (tx) => {
    const classMap = new Map(allClasses.map((c) => [c.name.trim().toUpperCase(), c]));
    const majorByKey = new Map<string, number>();
    for (const m of allMajors) {
      majorByKey.set(m.code.trim().toUpperCase(), m.id);
      majorByKey.set(m.name.trim().toUpperCase(), m.id);
    }

    const usedNisns = new Set(allStudents.map((s) => s.nisn));
    let autoSeq = allStudents.length + 1;
    const allocateUniqueNisn = (preferred: string): string => {
      if (preferred && !usedNisns.has(preferred)) {
        usedNisns.add(preferred);
        return preferred;
      }
      while (true) {
        const cand = `991${String(autoSeq).padStart(7, '0')}`;
        autoSeq += 1;
        if (!usedNisns.has(cand)) {
          usedNisns.add(cand);
          return cand;
        }
      }
    };

    interface GroupedStudentOrder {
      studentId: number;
      studentName: string;
      items: {
        uniformItemId: number;
        uniformName: string;
        size: string;
        quantity: number;
        unitPrice: number;
      }[];
      scholarshipName: string;
      scholarshipAmount: number;
      adjustmentAmount: number;
      notes: string;
      declaredStatus: string;
      installments: { label: string; amount: number }[];
    }

    const grouped = new Map<number, GroupedStudentOrder>();

    for (const row of valid) {
      // 1. Resolve or auto-create student (matching by full name if provided, else NISN)
      let student =
        (row.studentName ? studentByNormName.get(normalizePersonName(row.studentName)) : undefined) ||
        studentByNisn.get(row.nisn);

      // If NISN matches a DIFFERENT seed student while nama_siswa is specified, do not overwrite that student
      if (
        student &&
        row.studentName &&
        normalizePersonName(student.full_name) !== normalizePersonName(row.studentName)
      ) {
        student = undefined;
      }

      if (!student) {
        const targetClassName = row.className.trim() || 'X PPDB';
        const targetCampus: 1 | 2 = row.campus === 2 ? 2 : 1;
        const classKey = targetClassName.toUpperCase();
        let cls = classMap.get(classKey);
        if (!cls) {
          const meta = inferClassMetadata(targetClassName);
          let majorId = majorByKey.get(meta.majorCode) ?? majorByKey.get(meta.majorName);
          if (!majorId) {
            const insM = await tx.run(
              'INSERT INTO majors (code, name) VALUES (?, ?)',
              meta.majorCode,
              meta.majorName
            );
            majorId = insM.lastInsertRowid;
            majorByKey.set(meta.majorCode, majorId);
          }
          const insC = await tx.run(
            'INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)',
            targetClassName,
            meta.gradeLevel,
            majorId,
            targetCampus,
            activeYear.id
          );
          cls = {
            id: insC.lastInsertRowid,
            name: targetClassName,
            campus: targetCampus,
            major_id: majorId,
          };
          classMap.set(classKey, cls);
        } else if ((row.campus === 1 || row.campus === 2) && cls.campus !== targetCampus) {
          const existingCount = await tx.get<{ c: number }>(
            'SELECT COUNT(*) as c FROM students WHERE class_id = ?',
            cls.id
          );
          if (!existingCount || existingCount.c === 0) {
            await tx.run('UPDATE classes SET campus = ? WHERE id = ?', targetCampus, cls.id);
            cls = { ...cls, campus: targetCampus };
            classMap.set(classKey, cls);
          }
        }

        const studentCampus: 1 | 2 = row.campus === 1 || row.campus === 2 ? row.campus : cls.campus;
        const assignedNisn = allocateUniqueNisn(row.nisn);
        const insS = await tx.run(
          `INSERT INTO students (
             nisn, nis, full_name, gender, campus, class_id, major_id,
             academic_year_id, parent_name, parent_phone, is_ppdb_new, status
           ) VALUES (?, ?, ?, 'L', ?, ?, ?, ?, '-', '-', 1, 'aktif')`,
          assignedNisn,
          assignedNisn.slice(-6),
          row.studentName,
          studentCampus,
          cls.id,
          cls.major_id,
          activeYear.id
        );
        student = {
          id: insS.lastInsertRowid,
          nisn: assignedNisn,
          full_name: row.studentName,
          class_id: cls.id,
          campus: studentCampus,
        };
        studentByNisn.set(student.nisn, student);
        studentByNormName.set(normalizePersonName(student.full_name), student);
        createdStudentsCount += 1;
      }

      // 2. Resolve or auto-create uniform catalog item
      let uniform = uniformByLowerName.get(row.uniformName.toLowerCase());
      if (!uniform) {
        const defaultPrice = row.unitPriceOverride ?? 0;
        const sizesArr = ['All Size', 'S', 'M', 'L', 'XL', 'XXL'];
        if (row.size && !sizesArr.some((s) => s.toLowerCase() === row.size.toLowerCase())) {
          sizesArr.unshift(row.size);
        }
        const insU = await tx.run(
          'INSERT INTO uniform_items (name, unit_price, available_sizes, is_active) VALUES (?, ?, ?, 1)',
          row.uniformName,
          defaultPrice,
          JSON.stringify(sizesArr)
        );
        uniform = {
          id: insU.lastInsertRowid,
          name: row.uniformName,
          unit_price: defaultPrice,
          available_sizes: JSON.stringify(sizesArr),
        };
        uniformByLowerName.set(uniform.name.toLowerCase(), uniform);
        createdUniformsCount += 1;
      }

      let allowedSizes: string[] = [];
      try {
        allowedSizes = JSON.parse(uniform.available_sizes || '[]');
      } catch {
        allowedSizes = [];
      }
      const matchedSize = allowedSizes.find((s) => s.toLowerCase() === row.size.toLowerCase());
      const finalSize = matchedSize || row.size || 'All Size';
      const effectiveUnitPrice = row.unitPriceOverride ?? uniform.unit_price;

      let group = grouped.get(student.id);
      if (!group) {
        group = {
          studentId: student.id,
          studentName: student.full_name,
          items: [],
          scholarshipName: row.scholarshipName,
          scholarshipAmount: row.scholarshipAmount,
          adjustmentAmount: row.adjustmentAmount,
          notes: row.notes,
          declaredStatus: row.declaredStatus,
          installments: [...row.installments],
        };
        grouped.set(student.id, group);
      } else {
        if (!group.scholarshipName && row.scholarshipName) group.scholarshipName = row.scholarshipName;
        if (row.scholarshipAmount > group.scholarshipAmount) group.scholarshipAmount = row.scholarshipAmount;
        if (row.adjustmentAmount > group.adjustmentAmount) group.adjustmentAmount = row.adjustmentAmount;
        if (!group.notes && row.notes) group.notes = row.notes;
        if (!group.declaredStatus && row.declaredStatus) group.declaredStatus = row.declaredStatus;
        if (group.installments.length === 0 && row.installments.length > 0) {
          group.installments.push(...row.installments);
        }
      }

      group.items.push({
        uniformItemId: uniform.id,
        uniformName: uniform.name,
        size: finalSize,
        quantity: row.quantity,
        unitPrice: effectiveUnitPrice,
      });
    }

    const timeTag = Date.now().toString().slice(-5);

    for (const orderGroup of grouped.values()) {
      const effectiveScholarship =
        orderGroup.scholarshipAmount > 0
          ? orderGroup.scholarshipAmount
          : orderGroup.adjustmentAmount;
      const effectiveScholarshipName =
        orderGroup.scholarshipName ||
        (orderGroup.adjustmentAmount > 0 ? 'Potongan / Penyesuaian' : '');

      const calc = calculatePpdbTotals(orderGroup.items, effectiveScholarship);
      const existing = await tx.get<{ id: number; paid_amount: number }>(
        'SELECT id, paid_amount FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?',
        orderGroup.studentId,
        activeYear.id
      );

      const hasFileInstallmentData =
        orderGroup.installments.length > 0 ||
        orderGroup.declaredStatus === 'belum_lunas' ||
        orderGroup.notes.toLowerCase().includes('belum ada pembayaran');

      const importedPaid = orderGroup.installments.reduce((sum, inst) => sum + inst.amount, 0);
      const effectivePaid = hasFileInstallmentData
        ? Math.min(calc.netBillAmount, importedPaid)
        : (existing?.paid_amount ?? 0);
      const newStatus = computePaymentStatus(calc.netBillAmount, effectivePaid);

      let orderId: number;
      if (existing) {
        orderId = existing.id;
        await tx.run(
          `UPDATE ppdb_orders
           SET total_uniform_amount = ?, scholarship_name = ?, scholarship_amount = ?,
               net_bill_amount = ?, paid_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          calc.totalUniformAmount,
          effectiveScholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
          effectivePaid,
          newStatus,
          orderGroup.notes,
          orderId
        );
        await tx.run('DELETE FROM ppdb_order_items WHERE order_id = ?', orderId);
        updatedCount += 1;
      } else {
        const ins = await tx.run(
          `INSERT INTO ppdb_orders (
             student_id, academic_year_id, total_uniform_amount, scholarship_name,
             scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          orderGroup.studentId,
          activeYear.id,
          calc.totalUniformAmount,
          effectiveScholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
          effectivePaid,
          newStatus,
          orderGroup.notes,
          user.id
        );
        orderId = ins.lastInsertRowid;
        importedCount += 1;
      }

      const itemSql = `
        INSERT INTO ppdb_order_items (order_id, uniform_item_id, size, quantity, unit_price, subtotal)
        VALUES (?, ?, ?, ?, ?, ?)
      `;
      for (const it of orderGroup.items) {
        await tx.run(
          itemSql,
          orderId,
          it.uniformItemId,
          it.size,
          it.quantity,
          it.unitPrice,
          it.quantity * it.unitPrice
        );
      }

      if (hasFileInstallmentData) {
        await tx.run('DELETE FROM ppdb_payments WHERE order_id = ?', orderId);
        for (let i = 0; i < orderGroup.installments.length; i += 1) {
          const inst = orderGroup.installments[i];
          if (inst.amount > 0) {
            await tx.run(
              `INSERT INTO ppdb_payments (
                 order_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes
               ) VALUES (?, ?, ?, 'Tunai', ?, ?, ?)`,
              orderId,
              inst.amount,
              todayDate,
              `IMP-PPDB-${orderId}-${i + 1}-${timeTag}`,
              user.id,
              `Import PPDB - ${inst.label}`
            );
            recordedPaymentsCount += 1;
          }
        }
      }
    }
  });

  await logActivity(
    user,
    'IMPORT_PPDB_ORDERS_EXCEL',
    'PPDB',
    `Import pesanan seragam PPDB: ${importedCount} pesanan baru, ${updatedCount} diperbarui, ${createdStudentsCount} siswa baru, ${recordedPaymentsCount} angsuran tercatat.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount,
    createdStudentsCount,
    createdUniformsCount,
    recordedPaymentsCount,
    errors: [],
    message:
      `Import pesanan seragam berhasil: ${importedCount} pesanan baru dibuat, ${updatedCount} diperbarui` +
      (createdStudentsCount > 0 ? `, ${createdStudentsCount} siswa baru otomatis didaftarkan` : '') +
      (recordedPaymentsCount > 0 ? `, dan ${recordedPaymentsCount} angsuran tercatat.` : '.'),
  };
}

export interface BillTemplate2Options {
  billType?: 'spp' | 'pengembangan' | 'ppdb_global';
  title?: string;
  billingYear?: number;
  billingMonth?: number | null;
  campus?: 1 | 2 | null;
}

export interface BillImport2Options {
  billType: 'spp' | 'pengembangan' | 'ppdb_global';
  title: string;
  billingMonth: number | null;
  billingYear: number;
  defaultCampus: 1 | 2;
  dueDate?: string;
  overwriteScope?: boolean;
}

export interface BillImport2Result {
  ok: boolean;
  importedCount: number;
  updatedCount: number;
  deletedCount: number;
  createdStudentsCount: number;
  matchedStudentsCount: number;
  createdClassesCount: number;
  recordedInstallmentsCount: number;
  sheetsProcessed: string[];
  errors: RowValidationError[];
  message: string;
}

function buildInstallmentWorksheet(
  rows: Array<{
    fullName: string;
    totalAmount: number | null;
    angsuran1: number | null;
    angsuran2: number | null;
    angsuran3: number | null;
  }>
): XLSX.WorkSheet {
  const aoa: unknown[][] = [
    ['No', 'Nama', 'Pembayaran', null, null, null, null, 'Keterangan'],
    [null, null, 'Total', 'Angsuran 1', 'Angsuran 2', 'Angsuran 3', 'Tagihan', null],
  ];

  rows.forEach((row, idx) => {
    aoa.push([
      idx + 1,
      row.fullName,
      row.totalAmount && row.totalAmount > 0 ? row.totalAmount : '',
      row.angsuran1 && row.angsuran1 > 0 ? row.angsuran1 : '',
      row.angsuran2 && row.angsuran2 > 0 ? row.angsuran2 : '',
      row.angsuran3 && row.angsuran3 > 0 ? row.angsuran3 : '',
      '',
      '',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
    { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
    { s: { r: 0, c: 2 }, e: { r: 0, c: 6 } },
    { s: { r: 0, c: 7 }, e: { r: 1, c: 7 } },
  ];

  ws['!cols'] = [
    { wch: 5 },
    { wch: 32 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 13 },
  ];

  const currencyFormat = '"Rp"#,##0';

  rows.forEach((row, idx) => {
    const excelRow = idx + 3;
    const total = row.totalAmount && row.totalAmount > 0 ? row.totalAmount : 0;
    const a1 = row.angsuran1 && row.angsuran1 > 0 ? row.angsuran1 : 0;
    const a2 = row.angsuran2 && row.angsuran2 > 0 ? row.angsuran2 : 0;
    const a3 = row.angsuran3 && row.angsuran3 > 0 ? row.angsuran3 : 0;
    const remaining = total > 0 ? Math.max(0, total - (a1 + a2 + a3)) : 0;

    for (const colLetter of ['C', 'D', 'E', 'F']) {
      const cell = ws[`${colLetter}${excelRow}`];
      if (cell && typeof cell.v === 'number') {
        cell.z = currencyFormat;
      }
    }

    const tagihanCell: XLSX.CellObject = {
      t: 'n',
      f: `IF(N(C${excelRow})<=0,"",MAX(0,C${excelRow}-SUM(D${excelRow}:F${excelRow})))`,
      z: currencyFormat,
    };
    if (total > 0) {
      tagihanCell.v = remaining;
    } else {
      tagihanCell.t = 's';
      tagihanCell.v = '';
    }
    ws[`G${excelRow}`] = tagihanCell;

    const ketCell: XLSX.CellObject = {
      t: 's',
      f: `IF(AND(N(C${excelRow})>0,MAX(0,C${excelRow}-SUM(D${excelRow}:F${excelRow}))=0),"LUNAS","")`,
      v: total > 0 && remaining === 0 ? 'LUNAS' : '',
    };
    ws[`H${excelRow}`] = ketCell;
  });

  return ws;
}

export async function buildBillTemplate2Buffer(
  user: AuthenticatedUser,
  options: BillTemplate2Options = {}
): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const billType: 'spp' | 'pengembangan' | 'ppdb_global' =
    options.billType === 'spp' ||
    options.billType === 'pengembangan' ||
    options.billType === 'ppdb_global'
      ? options.billType
      : user.role === 'bendahara_pengembangan'
        ? 'pengembangan'
        : user.role === 'bendahara_spp_1' || user.role === 'bendahara_spp_2'
          ? 'spp'
          : user.role === 'bendahara_ppdb'
            ? 'ppdb_global'
            : 'pengembangan';

  const billingYear = options.billingYear || new Date().getFullYear();
  const billingMonth = options.billingMonth ?? null;
  const cleanTitle = (options.title || '').trim();

  let targetCampus: 1 | 2 | null = options.campus === 1 || options.campus === 2 ? options.campus : null;
  if (user.role === 'bendahara_spp_1') targetCampus = 1;
  if (user.role === 'bendahara_spp_2') targetCampus = 2;

  const studentWhere: string[] = ["s.status = 'aktif'"];
  const studentParams: unknown[] = [];
  if (targetCampus) {
    studentWhere.push('s.campus = ?');
    studentParams.push(targetCampus);
  }

  const students = await db.all<{
    id: number;
    fullName: string;
    campus: 1 | 2;
    classId: number;
    className: string;
  }>(
    `SELECT s.id, s.full_name as fullName, s.campus, s.class_id as classId, c.name as className
     FROM students s
     JOIN classes c ON c.id = s.class_id
     WHERE ${studentWhere.join(' AND ')}
     ORDER BY c.name ASC, s.full_name ASC`,
    ...studentParams
  );

  // Load matching existing bills (or PPDB orders when billType === 'ppdb_global')
  const billByStudent = new Map<number, { id: number; amount: number; paidAmount: number }>();
  const paymentsByBill = new Map<number, number[]>();

  if (billType === 'ppdb_global') {
    const [existingOrders, existingPpdbPayments] = await Promise.all([
      db.all<{ id: number; studentId: number; amount: number; paidAmount: number }>(
        `SELECT o.id, o.student_id as studentId, o.net_bill_amount as amount, o.paid_amount as paidAmount
         FROM ppdb_orders o
         ORDER BY o.id DESC`
      ),
      db.all<{ orderId: number; amount: number }>(
        `SELECT p.order_id as orderId, p.amount
         FROM ppdb_payments p
         ORDER BY p.id ASC`
      ),
    ]);
    for (const o of existingOrders) {
      if (!billByStudent.has(o.studentId)) {
        billByStudent.set(o.studentId, o);
      }
    }
    for (const p of existingPpdbPayments) {
      const arr = paymentsByBill.get(p.orderId) || [];
      arr.push(p.amount);
      paymentsByBill.set(p.orderId, arr);
    }
  } else {
    const billWhere: string[] = ['b.bill_type = ?', 'b.billing_year = ?'];
    const billParams: unknown[] = [billType, billingYear];
    if (billType === 'spp' && billingMonth) {
      billWhere.push('b.billing_month = ?');
      billParams.push(billingMonth);
    }
    if (cleanTitle) {
      billWhere.push('LOWER(b.title) = LOWER(?)');
      billParams.push(cleanTitle);
    }
    if (targetCampus) {
      billWhere.push('b.campus = ?');
      billParams.push(targetCampus);
    }

    const [existingBills, existingPayments] = await Promise.all([
      db.all<{ id: number; studentId: number; amount: number; paidAmount: number }>(
        `SELECT b.id, b.student_id as studentId, b.amount, b.paid_amount as paidAmount
         FROM bills b
         WHERE ${billWhere.join(' AND ')}
         ORDER BY b.id DESC`,
        ...billParams
      ),
      db.all<{ billId: number; amount: number }>(
        `SELECT bp.bill_id as billId, bp.amount
         FROM bill_payments bp
         JOIN bills b ON b.id = bp.bill_id
         WHERE ${billWhere.join(' AND ')}
         ORDER BY bp.id ASC`,
        ...billParams
      ),
    ]);

    for (const b of existingBills) {
      if (!billByStudent.has(b.studentId)) {
        billByStudent.set(b.studentId, b);
      }
    }
    for (const p of existingPayments) {
      const arr = paymentsByBill.get(p.billId) || [];
      arr.push(p.amount);
      paymentsByBill.set(p.billId, arr);
    }
  }

  const groupedByClass = new Map<
    string,
    Array<{
      fullName: string;
      totalAmount: number | null;
      angsuran1: number | null;
      angsuran2: number | null;
      angsuran3: number | null;
    }>
  >();

  for (const s of students) {
    const bill = billByStudent.get(s.id);
    let totalAmount: number | null = null;
    let angsuran1: number | null = null;
    let angsuran2: number | null = null;
    let angsuran3: number | null = null;

    if (bill) {
      totalAmount = bill.amount;
      const pays = paymentsByBill.get(bill.id) || [];
      if (pays.length > 0) {
        angsuran1 = pays[0] ?? null;
        angsuran2 = pays[1] ?? null;
        if (pays.length > 3) {
          angsuran3 = pays.slice(2).reduce((sum, amt) => sum + amt, 0);
        } else {
          angsuran3 = pays[2] ?? null;
        }
      } else if (bill.paidAmount > 0) {
        angsuran1 = bill.paidAmount;
      }
    }

    const list = groupedByClass.get(s.className) || [];
    list.push({
      fullName: s.fullName,
      totalAmount,
      angsuran1,
      angsuran2,
      angsuran3,
    });
    groupedByClass.set(s.className, list);
  }

  const usedSheetNames = new Set<string>();
  const appendUniqueSheet = (rawName: string, ws: XLSX.WorkSheet) => {
    let base = sanitizeExcelSheetName(rawName);
    let candidate = base;
    let suffix = 2;
    while (usedSheetNames.has(candidate.toLowerCase())) {
      const tag = ` (${suffix})`;
      candidate = `${base.slice(0, 31 - tag.length)}${tag}`;
      suffix += 1;
    }
    usedSheetNames.add(candidate.toLowerCase());
    XLSX.utils.book_append_sheet(wb, ws, candidate);
  };

  if (groupedByClass.size > 0) {
    for (const [className, rows] of groupedByClass.entries()) {
      appendUniqueSheet(className, buildInstallmentWorksheet(rows));
    }
  } else {
    // Sample sheets matching the screenshot structure when no students exist yet
    appendUniqueSheet(
      'X TKJ',
      buildInstallmentWorksheet([
        { fullName: 'BUDI SANTOSO', totalAmount: 1380000, angsuran1: 500000, angsuran2: 500000, angsuran3: 380000 },
        { fullName: 'ANDI PRATAMA', totalAmount: 810000, angsuran1: 500000, angsuran2: null, angsuran3: null },
      ])
    );
    appendUniqueSheet(
      'X TKR',
      buildInstallmentWorksheet([
        { fullName: 'DIMAS SAPUTRA', totalAmount: 1015000, angsuran1: 500000, angsuran2: 515000, angsuran3: null },
      ])
    );
    appendUniqueSheet(
      'X TSM',
      buildInstallmentWorksheet([
        { fullName: 'RAAFI DHIA PRATAMA', totalAmount: 810000, angsuran1: 500000, angsuran2: 310000, angsuran3: null },
        { fullName: 'A. ARFAN RAYYAN', totalAmount: 515000, angsuran1: 220000, angsuran2: 165000, angsuran3: null },
        { fullName: 'DIPA SAPUTRA PRATAMA', totalAmount: 1380000, angsuran1: 500000, angsuran2: 500000, angsuran3: 380000 },
      ])
    );
  }

  const guide = [
    { Bagian: 'Nama Sheet (Tab Bawah)', Keterangan: 'Nama sheet otomatis dianggap sebagai Nama Kelas (misal: X TKJ, X TKR, X TSM). Kelas & siswa baru otomatis terintegrasi ke Master Data Siswa.' },
    { Bagian: 'No & Nama', Keterangan: 'Nomor urut dan Nama Lengkap Siswa. Siswa yang sudah ada di kelas terkait akan otomatis dicocokkan berdasarkan Nama.' },
    { Bagian: 'Pembayaran -> Total', Keterangan: 'Total tagihan siswa (boleh format angka biasa atau Rp, misal 1380000 atau Rp1.380.000).' },
    { Bagian: 'Angsuran 1, 2, 3', Keterangan: 'Isi nominal cicilan ke-1, ke-2, dan ke-3 (kosongkan jika belum ada pembayaran). Setiap angsuran otomatis masuk ke Riwayat Pembayaran.' },
    { Bagian: 'Tagihan (Otomatis)', Keterangan: 'Terhitung otomatis dengan rumus = Total - (Angsuran 1 + Angsuran 2 + Angsuran 3).' },
    { Bagian: 'Keterangan (Otomatis)', Keterangan: 'Otomatis tampil "LUNAS" apabila sisa Tagihan = Rp0.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 26 }, { wch: 88 }];
  appendUniqueSheet('Petunjuk', wsGuide);

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function importBillsTemplate2FromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser,
  options: BillImport2Options
): Promise<BillImport2Result> {
  const emptyResult = (message: string, errors: RowValidationError[] = []): BillImport2Result => ({
    ok: false,
    importedCount: 0,
    updatedCount: 0,
    deletedCount: 0,
    createdStudentsCount: 0,
    matchedStudentsCount: 0,
    createdClassesCount: 0,
    recordedInstallmentsCount: 0,
    sheetsProcessed: [],
    errors,
    message,
  });

  if (options.billType === 'pengembangan') {
    if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_pengembangan')) {
      return emptyResult('Akses ditolak: Anda tidak memiliki hak akses Modul Dana Pengembangan.');
    }
  } else if (options.billType === 'ppdb_global') {
    if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_ppdb')) {
      return emptyResult('Akses ditolak: Anda tidak memiliki hak akses Modul PPDB & Seragam.');
    }
  } else if (options.billType === 'spp') {
    if (
      user.role !== 'super_admin' &&
      !user.effectivePermissions.includes('module_spp_campus_1') &&
      !user.effectivePermissions.includes('module_spp_campus_2')
    ) {
      return emptyResult('Akses ditolak: Anda tidak memiliki hak akses Modul SPP.');
    }
    if (!options.billingMonth || options.billingMonth < 1 || options.billingMonth > 12) {
      return emptyResult('Untuk pos tagihan SPP, bulan (1-12) wajib dipilih.');
    }
  } else {
    return emptyResult('Pos tagihan tidak valid. Pilih SPP, Dana Pengembangan, atau Seragam PPDB Global.');
  }

  const cleanTitle =
    (options.title || '').trim() ||
    (options.billType === 'ppdb_global' ? 'Tagihan Seragam PPDB Global' : '');
  if (!cleanTitle) {
    return emptyResult('Judul tagihan wajib diisi sebelum mengunggah Template Tagihan Ke-2.');
  }

  const cleanYear = Math.round(Number(options.billingYear) || new Date().getFullYear());
  if (!Number.isInteger(cleanYear) || cleanYear < 2020 || cleanYear > 2100) {
    return emptyResult('Tahun tagihan harus berupa 4 digit angka yang valid.');
  }

  let defaultCampus: 1 | 2 = options.defaultCampus === 2 ? 2 : 1;
  if (user.role === 'bendahara_spp_1') defaultCampus = 1;
  if (user.role === 'bendahara_spp_2') defaultCampus = 2;

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    return emptyResult('Format file tidak valid. Pastikan file bertipe .xlsx atau .xls yang benar.');
  }

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return emptyResult('File Excel tidak memiliki worksheet.');
  }

  const rawSheets = wb.SheetNames.map((sheetName) => ({
    sheetName,
    aoa: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: '',
      raw: true,
    }),
  }));

  if (options.billType === 'ppdb_global') {
    const globalResult = await importGlobalUniformOrdersFromBuffer(buffer, user, {
      defaultCampus,
    });
    return {
      ok: globalResult.ok,
      importedCount: globalResult.importedCount,
      updatedCount: globalResult.updatedCount,
      deletedCount: 0,
      createdStudentsCount: globalResult.createdStudentsCount,
      matchedStudentsCount: globalResult.matchedStudentsCount,
      createdClassesCount: globalResult.createdClassesCount,
      recordedInstallmentsCount: globalResult.recordedPaymentsCount,
      sheetsProcessed: globalResult.sheetsProcessed,
      errors: globalResult.errors,
      message: globalResult.message,
    };
  }

  const parsed = parseInstallmentWorkbookSheets(rawSheets);
  if (parsed.errors.length > 0) {
    const firstHeader = (rawSheets[0]?.aoa?.[0] || []).map((c) =>
      String(c ?? '').trim().toLowerCase()
    );
    if (firstHeader.includes('nisn') && firstHeader.includes('nama_seragam')) {
      return emptyResult(
        'File yang Anda unggah menggunakan format Pesanan Seragam PPDB (nisn, nama_seragam), bukan format Template Tagihan Ke-2. Silakan unggah file ini pada kartu "4. Export & Import Pesanan Seragam PPDB".',
        parsed.errors
      );
    }
    return emptyResult(
      `Ditemukan ${parsed.errors.length} baris tidak valid pada Template Tagihan Ke-2.`,
      parsed.errors
    );
  }

  if (parsed.rows.length === 0) {
    return emptyResult(
      'Tidak ditemukan baris tagihan siswa dengan nominal Total lebih dari 0 pada file Excel.'
    );
  }

  const activeYear = await db.get<{ id: number }>(
    'SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1'
  );
  if (!activeYear) {
    return emptyResult('Belum ada Tahun Ajaran aktif di Master Data.');
  }

  const dueDate =
    (options.dueDate || '').trim() ||
    (options.billType === 'spp' && options.billingMonth
      ? `${cleanYear}-${String(options.billingMonth).padStart(2, '0')}-20`
      : `${cleanYear}-11-30`);

  const todayDate = new Date().toISOString().slice(0, 10);

  // Pre-validate campus RBAC for existing classes/students before opening transaction
  const [allClasses, allStudents] = await Promise.all([
    db.all<{ id: number; name: string; campus: 1 | 2; major_id: number }>(
      'SELECT id, name, campus, major_id FROM classes WHERE academic_year_id = ?',
      activeYear.id
    ),
    db.all<{
      id: number;
      nisn: string;
      full_name: string;
      campus: 1 | 2;
      class_id: number;
      major_id: number;
    }>("SELECT id, nisn, full_name, campus, class_id, major_id FROM students WHERE status = 'aktif'"),
  ]);

  const classMap = new Map(allClasses.map((c) => [c.name.trim().toUpperCase(), c]));
  const rbacErrors: RowValidationError[] = [];

  for (const row of parsed.rows) {
    const existingClass = classMap.get(row.sheetName.trim().toUpperCase());
    if (existingClass && options.billType === 'spp' && !assertCampusAccess(user, existingClass.campus)) {
      rbacErrors.push({
        rowNumber: row.rowNumber,
        field: row.sheetName,
        message: `Akses ditolak: Kelas ${existingClass.name} terdaftar di Kampus ${existingClass.campus}.`,
      });
      break;
    }
  }

  if (rbacErrors.length > 0) {
    return emptyResult(rbacErrors[0].message, rbacErrors);
  }

  let importedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let createdStudentsCount = 0;
  let matchedStudentsCount = 0;
  let createdClassesCount = 0;
  let recordedInstallmentsCount = 0;

  await db.transaction(async (tx) => {
    if (options.overwriteScope) {
      const delParams: unknown[] = [options.billType, cleanYear, cleanTitle];
      let delSql =
        'DELETE FROM bills WHERE bill_type = ? AND billing_year = ? AND LOWER(title) = LOWER(?)';
      if (options.billType === 'spp' && options.billingMonth) {
        delSql += ' AND billing_month = ?';
        delParams.push(options.billingMonth);
      }
      if (user.role === 'bendahara_spp_1') {
        delSql += ' AND campus = 1';
      } else if (user.role === 'bendahara_spp_2') {
        delSql += ' AND campus = 2';
      }
      deletedCount = (await tx.run(delSql, ...delParams)).changes;
    }

    const existingMajors = await tx.all<{ id: number; code: string; name: string }>(
      'SELECT id, code, name FROM majors'
    );
    const majorByKey = new Map<string, number>();
    for (const m of existingMajors) {
      majorByKey.set(m.code.trim().toUpperCase(), m.id);
      majorByKey.set(m.name.trim().toUpperCase(), m.id);
    }

    const usedNisns = new Set(allStudents.map((s) => s.nisn));
    const allNisnRows = await tx.all<{ nisn: string }>('SELECT nisn FROM students');
    for (const r of allNisnRows) usedNisns.add(r.nisn);

    let autoStudentSeq = allNisnRows.length + 1;
    const nextUniqueNisn = () => {
      while (true) {
        const candidate = `990${String(autoStudentSeq).padStart(7, '0')}`;
        autoStudentSeq += 1;
        if (!usedNisns.has(candidate)) {
          usedNisns.add(candidate);
          return candidate;
        }
      }
    };

    const studentsByClassAndName = new Map<string, typeof allStudents[number]>();
    const studentsByCampusAndName = new Map<string, typeof allStudents[number][]>();
    for (const s of allStudents) {
      const norm = normalizePersonName(s.full_name);
      studentsByClassAndName.set(`${s.class_id}::${norm}`, s);
      const campusKey = `${s.campus}::${norm}`;
      const list = studentsByCampusAndName.get(campusKey) || [];
      list.push(s);
      studentsByCampusAndName.set(campusKey, list);
    }

    for (const row of parsed.rows) {
      const classKey = row.sheetName.trim().toUpperCase();
      let cls = classMap.get(classKey);
      if (!cls) {
        const meta = inferClassMetadata(row.sheetName);
        let majorId = majorByKey.get(meta.majorCode) ?? majorByKey.get(meta.majorName);
        if (!majorId) {
          const insMajor = await tx.run(
            'INSERT INTO majors (code, name) VALUES (?, ?)',
            meta.majorCode,
            meta.majorName
          );
          majorId = insMajor.lastInsertRowid;
          majorByKey.set(meta.majorCode, majorId);
        }

        const insCls = await tx.run(
          'INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)',
          row.sheetName.trim(),
          meta.gradeLevel,
          majorId,
          defaultCampus,
          activeYear.id
        );
        cls = {
          id: insCls.lastInsertRowid,
          name: row.sheetName.trim(),
          campus: defaultCampus,
          major_id: majorId,
        };
        classMap.set(classKey, cls);
        createdClassesCount += 1;
      }

      const normStudent = normalizePersonName(row.studentName);
      let student = studentsByClassAndName.get(`${cls.id}::${normStudent}`);
      if (!student) {
        const campusMatches = studentsByCampusAndName.get(`${cls.campus}::${normStudent}`) || [];
        if (campusMatches.length === 1) {
          student = campusMatches[0];
        }
      }

      if (!student) {
        const nisn = nextUniqueNisn();
        const nis = nisn.slice(-6);
        const insStudent = await tx.run(
          `INSERT INTO students (
             nisn, nis, full_name, gender, campus, class_id, major_id,
             academic_year_id, parent_name, parent_phone, is_ppdb_new, status
           ) VALUES (?, ?, ?, 'L', ?, ?, ?, ?, '-', '-', 0, 'aktif')`,
          nisn,
          nis,
          row.studentName,
          cls.campus,
          cls.id,
          cls.major_id,
          activeYear.id
        );
        student = {
          id: insStudent.lastInsertRowid,
          nisn,
          full_name: row.studentName,
          campus: cls.campus,
          class_id: cls.id,
          major_id: cls.major_id,
        };
        studentsByClassAndName.set(`${cls.id}::${normStudent}`, student);
        createdStudentsCount += 1;
      } else {
        matchedStudentsCount += 1;
      }

      const existingBill =
        options.billType === 'spp'
          ? await tx.get<{ id: number }>(
              `SELECT id FROM bills
               WHERE student_id = ? AND bill_type = 'spp'
                 AND billing_year = ? AND billing_month = ? AND LOWER(title) = LOWER(?)
               LIMIT 1`,
              student.id,
              cleanYear,
              options.billingMonth,
              cleanTitle
            )
          : await tx.get<{ id: number }>(
              `SELECT id FROM bills
               WHERE student_id = ? AND bill_type = 'pengembangan'
                 AND billing_year = ? AND LOWER(title) = LOWER(?)
               LIMIT 1`,
              student.id,
              cleanYear,
              cleanTitle
            );

      let billId: number;
      if (existingBill) {
        billId = existingBill.id;
        await tx.run(
          `UPDATE bills
           SET amount = ?, paid_amount = ?, status = ?, due_date = ?, campus = ?
           WHERE id = ?`,
          row.totalAmount,
          row.paidAmount,
          row.status,
          dueDate,
          student.campus,
          billId
        );
        await tx.run('DELETE FROM bill_payments WHERE bill_id = ?', billId);
        updatedCount += 1;
      } else {
        const insBill = await tx.run(
          `INSERT INTO bills (
             student_id, bill_type, campus, title, billing_month, billing_year,
             amount, paid_amount, status, due_date, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          student.id,
          options.billType,
          student.campus,
          cleanTitle,
          options.billType === 'spp' ? options.billingMonth : null,
          cleanYear,
          row.totalAmount,
          row.paidAmount,
          row.status,
          dueDate,
          user.id
        );
        billId = insBill.lastInsertRowid;
        importedCount += 1;
      }

      const installments = [
        { num: 1, amount: row.angsuran1 },
        { num: 2, amount: row.angsuran2 },
        { num: 3, amount: row.angsuran3 },
      ];
      const timeTag = Date.now().toString().slice(-5);
      for (const inst of installments) {
        if (inst.amount > 0) {
          const receiptNo = `IMP2-${billId}-${inst.num}-${timeTag}`;
          await tx.run(
            `INSERT INTO bill_payments (
               bill_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes
             ) VALUES (?, ?, ?, 'Tunai', ?, ?, ?)`,
            billId,
            inst.amount,
            todayDate,
            receiptNo,
            user.id,
            `Import Template 2 (${row.sheetName}) - Angsuran ${inst.num}`
          );
          recordedInstallmentsCount += 1;
        }
      }
    }
  });

  await logActivity(
    user,
    'IMPORT_BILLS_TEMPLATE_2',
    'Import Excel',
    `Import Template Tagihan Ke-2 (${cleanTitle}): ${parsed.sheetsProcessed.length} kelas, ${importedCount} tagihan baru, ${updatedCount} diperbarui, ${recordedInstallmentsCount} angsuran tercatat, ${createdStudentsCount} siswa otomatis ditambahkan.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount,
    deletedCount,
    createdStudentsCount,
    matchedStudentsCount,
    createdClassesCount,
    recordedInstallmentsCount,
    sheetsProcessed: parsed.sheetsProcessed,
    errors: [],
    message:
      `Template Tagihan Ke-2 berhasil diintegrasikan (${parsed.sheetsProcessed.length} sheet kelas): ` +
      `${importedCount} tagihan baru, ${updatedCount} tagihan diperbarui, ${recordedInstallmentsCount} angsuran tercatat` +
      (createdStudentsCount > 0
        ? `, dan ${createdStudentsCount} siswa baru otomatis masuk ke Data Siswa.`
        : ` (${matchedStudentsCount} siswa terhubung ke Data Siswa).`),
  };
}

export interface GlobalUniformBulkResult {
  ok: boolean;
  importedCount: number;
  updatedCount: number;
  createdStudentsCount: number;
  matchedStudentsCount: number;
  createdClassesCount: number;
  createdUniformsCount: number;
  recordedPaymentsCount: number;
  sheetsProcessed: string[];
  errors: RowValidationError[];
  message: string;
}

export async function saveGlobalUniformOrders(
  rawRows: GlobalUniformInputRow[],
  user: AuthenticatedUser,
  options: {
    defaultCampus?: 1 | 2;
    defaultClassName?: string;
    sheetsProcessed?: string[];
    sourceLabel?: string;
  } = {}
): Promise<GlobalUniformBulkResult> {
  const emptyResult = (
    message: string,
    errors: RowValidationError[] = []
  ): GlobalUniformBulkResult => ({
    ok: false,
    importedCount: 0,
    updatedCount: 0,
    createdStudentsCount: 0,
    matchedStudentsCount: 0,
    createdClassesCount: 0,
    createdUniformsCount: 0,
    recordedPaymentsCount: 0,
    sheetsProcessed: options.sheetsProcessed || [],
    errors,
    message,
  });

  const { valid, errors } = validateGlobalUniformRows(rawRows);
  if (errors.length > 0) {
    return emptyResult(
      `Ditemukan ${errors.length} baris tagihan seragam global tidak valid.`,
      errors
    );
  }
  if (valid.length === 0) {
    return emptyResult('Minimal 1 baris tagihan seragam global dengan Total Pesanan > Rp 0 wajib diisi.');
  }

  const activeYear = await db.get<{ id: number }>(
    'SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1'
  );
  if (!activeYear) {
    return emptyResult('Belum ada Tahun Ajaran aktif di Master Data.');
  }

  const defaultCampus: 1 | 2 = options.defaultCampus === 2 ? 2 : 1;
  const fallbackClassName = (options.defaultClassName || '').trim() || 'X PPDB';

  const [allStudents, allClasses, allMajors, allUniforms] = await Promise.all([
    db.all<{
      id: number;
      nisn: string;
      full_name: string;
      class_id: number;
      campus: 1 | 2;
      class_name: string;
    }>(
      `SELECT s.id, s.nisn, s.full_name, s.class_id, s.campus, c.name as class_name
       FROM students s
       JOIN classes c ON c.id = s.class_id`
    ),
    db.all<{ id: number; name: string; campus: 1 | 2; major_id: number }>(
      'SELECT id, name, campus, major_id FROM classes WHERE academic_year_id = ?',
      activeYear.id
    ),
    db.all<{ id: number; code: string; name: string }>('SELECT id, code, name FROM majors'),
    db.all<{ id: number; name: string; unit_price: number }>(
      'SELECT id, name, unit_price FROM uniform_items'
    ),
  ]);

  let importedCount = 0;
  let updatedCount = 0;
  let createdStudentsCount = 0;
  let matchedStudentsCount = 0;
  let createdClassesCount = 0;
  let createdUniformsCount = 0;
  let recordedPaymentsCount = 0;
  const todayDate = new Date().toISOString().slice(0, 10);
  const timeTag = Date.now().toString().slice(-5);

  await db.transaction(async (tx) => {
    // 1. Ensure "Paket Seragam Global" catalog item exists
    let globalUniform = allUniforms.find(
      (u) => u.name.trim().toLowerCase() === 'paket seragam global'
    );
    if (!globalUniform) {
      const insU = await tx.run(
        'INSERT INTO uniform_items (name, unit_price, available_sizes, is_active) VALUES (?, 0, ?, 1)',
        'Paket Seragam Global',
        JSON.stringify(['Global', 'All Size'])
      );
      globalUniform = {
        id: insU.lastInsertRowid,
        name: 'Paket Seragam Global',
        unit_price: 0,
      };
      createdUniformsCount = 1;
    }

    const classMap = new Map(allClasses.map((c) => [c.name.trim().toUpperCase(), c]));
    const majorByKey = new Map<string, number>();
    for (const m of allMajors) {
      majorByKey.set(m.code.trim().toUpperCase(), m.id);
      majorByKey.set(m.name.trim().toUpperCase(), m.id);
    }

    const studentById = new Map(allStudents.map((s) => [s.id, s]));
    const studentsByNormName = new Map<string, typeof allStudents[number][]>();
    const usedNisns = new Set(allStudents.map((s) => s.nisn));
    for (const s of allStudents) {
      const key = normalizePersonName(s.full_name);
      const list = studentsByNormName.get(key) || [];
      list.push(s);
      studentsByNormName.set(key, list);
    }

    let autoSeq = allStudents.length + 1;
    const allocateUniqueNisn = (): string => {
      while (true) {
        const cand = `992${String(autoSeq).padStart(7, '0')}`;
        autoSeq += 1;
        if (!usedNisns.has(cand)) {
          usedNisns.add(cand);
          return cand;
        }
      }
    };

    for (const row of valid) {
      const normName = normalizePersonName(row.studentName);
      let student = row.studentId ? studentById.get(row.studentId) : undefined;

      if (!student) {
        const nameCandidates = studentsByNormName.get(normName) || [];
        if (row.className) {
          student = nameCandidates.find(
            (s) => s.class_name.trim().toUpperCase() === row.className.trim().toUpperCase()
          );
        }
        if (!student && nameCandidates.length > 0) {
          student = nameCandidates[0];
        }
      }

      if (!student) {
        const targetClassName = row.className || fallbackClassName;
        const targetCampus: 1 | 2 = row.campus === 2 ? 2 : row.campus === 1 ? 1 : defaultCampus;
        const classKey = targetClassName.toUpperCase();
        let cls = classMap.get(classKey);

        if (!cls) {
          const meta = inferClassMetadata(targetClassName);
          let majorId = majorByKey.get(meta.majorCode) ?? majorByKey.get(meta.majorName);
          if (!majorId) {
            const insM = await tx.run(
              'INSERT INTO majors (code, name) VALUES (?, ?)',
              meta.majorCode,
              meta.majorName
            );
            majorId = insM.lastInsertRowid;
            majorByKey.set(meta.majorCode, majorId);
          }
          const insC = await tx.run(
            'INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)',
            targetClassName,
            meta.gradeLevel,
            majorId,
            targetCampus,
            activeYear.id
          );
          cls = {
            id: insC.lastInsertRowid,
            name: targetClassName,
            campus: targetCampus,
            major_id: majorId,
          };
          classMap.set(classKey, cls);
          createdClassesCount += 1;
        } else if (row.campus && cls.campus !== targetCampus) {
          const countRow = await tx.get<{ c: number }>(
            'SELECT COUNT(*) as c FROM students WHERE class_id = ?',
            cls.id
          );
          if (!countRow || countRow.c === 0) {
            await tx.run('UPDATE classes SET campus = ? WHERE id = ?', targetCampus, cls.id);
            cls = { ...cls, campus: targetCampus };
            classMap.set(classKey, cls);
          }
        }

        const studentCampus: 1 | 2 = row.campus ?? cls.campus;
        const newNisn = allocateUniqueNisn();
        const insS = await tx.run(
          `INSERT INTO students (
             nisn, nis, full_name, gender, campus, class_id, major_id,
             academic_year_id, parent_name, parent_phone, is_ppdb_new, status
           ) VALUES (?, ?, ?, 'L', ?, ?, ?, ?, '-', '-', 1, 'aktif')`,
          newNisn,
          newNisn.slice(-6),
          row.studentName,
          studentCampus,
          cls.id,
          cls.major_id,
          activeYear.id
        );
        student = {
          id: insS.lastInsertRowid,
          nisn: newNisn,
          full_name: row.studentName,
          class_id: cls.id,
          campus: studentCampus,
          class_name: cls.name,
        };
        studentById.set(student.id, student);
        const list = studentsByNormName.get(normName) || [];
        list.push(student);
        studentsByNormName.set(normName, list);
        createdStudentsCount += 1;
      } else {
        matchedStudentsCount += 1;
        await tx.run('UPDATE students SET is_ppdb_new = 1 WHERE id = ?', student.id);
      }

      const existingOrder = await tx.get<{ id: number }>(
        'SELECT id FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?',
        student.id,
        activeYear.id
      );

      const finalNotes = row.notes || 'Tagihan Seragam Global';
      let orderId: number;

      if (existingOrder) {
        orderId = existingOrder.id;
        await tx.run(
          `UPDATE ppdb_orders
           SET total_uniform_amount = ?, scholarship_name = '', scholarship_amount = 0,
               net_bill_amount = ?, paid_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          row.totalPesanan,
          row.totalPesanan,
          row.angsuran,
          row.status,
          finalNotes,
          orderId
        );
        await tx.run('DELETE FROM ppdb_order_items WHERE order_id = ?', orderId);
        await tx.run('DELETE FROM ppdb_payments WHERE order_id = ?', orderId);
        updatedCount += 1;
      } else {
        const insOrder = await tx.run(
          `INSERT INTO ppdb_orders (
             student_id, academic_year_id, total_uniform_amount, scholarship_name,
             scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
           ) VALUES (?, ?, ?, '', 0, ?, ?, ?, ?, ?)`,
          student.id,
          activeYear.id,
          row.totalPesanan,
          row.totalPesanan,
          row.angsuran,
          row.status,
          finalNotes,
          user.id
        );
        orderId = insOrder.lastInsertRowid;
        importedCount += 1;
      }

      await tx.run(
        `INSERT INTO ppdb_order_items (order_id, uniform_item_id, size, quantity, unit_price, subtotal)
         VALUES (?, ?, 'Global', 1, ?, ?)`,
        orderId,
        globalUniform.id,
        row.totalPesanan,
        row.totalPesanan
      );

      for (let i = 0; i < row.installments.length; i += 1) {
        const inst = row.installments[i];
        if (inst.amount > 0) {
          await tx.run(
            `INSERT INTO ppdb_payments (
               order_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes
             ) VALUES (?, ?, ?, 'Tunai', ?, ?, ?)`,
            orderId,
            inst.amount,
            todayDate,
            `PPDB-GLB-${orderId}-${i + 1}-${timeTag}`,
            user.id,
            `Seragam Global - ${inst.label}`
          );
          recordedPaymentsCount += 1;
        }
      }
    }
  });

  await logActivity(
    user,
    'BULK_PPDB_GLOBAL_ORDERS',
    'PPDB',
    `${options.sourceLabel || 'Input Masal Seragam Global'}: ${importedCount} tagihan baru, ${updatedCount} diperbarui, ${createdStudentsCount} siswa baru, ${recordedPaymentsCount} angsuran tercatat.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount,
    createdStudentsCount,
    matchedStudentsCount,
    createdClassesCount,
    createdUniformsCount,
    recordedPaymentsCount,
    sheetsProcessed: options.sheetsProcessed || [],
    errors: [],
    message:
      `Tagihan seragam global berhasil disimpan: ${importedCount} tagihan baru, ${updatedCount} diperbarui, ` +
      `${recordedPaymentsCount} angsuran tercatat` +
      (createdStudentsCount > 0 ? `, dan ${createdStudentsCount} siswa baru otomatis didaftarkan.` : '.'),
  };
}

export async function buildGlobalUniformTemplateBuffer(
  options: { campus?: 1 | 2 | null } = {}
): Promise<Buffer> {
  const wb = XLSX.utils.book_new();
  const where = ["s.status = 'aktif'"];
  const params: unknown[] = [];
  if (options.campus === 1 || options.campus === 2) {
    where.push('s.campus = ?');
    params.push(options.campus);
  }

  const [students, orders] = await Promise.all([
    db.all<{ id: number; fullName: string; className: string; campus: 1 | 2 }>(
      `SELECT s.id, s.full_name as fullName, c.name as className, s.campus
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE ${where.join(' AND ')}
       ORDER BY c.name ASC, s.full_name ASC`,
      ...params
    ),
    db.all<{ studentId: number; netBillAmount: number; paidAmount: number }>(
      'SELECT student_id as studentId, net_bill_amount as netBillAmount, paid_amount as paidAmount FROM ppdb_orders'
    ),
  ]);

  const orderByStudent = new Map(orders.map((o) => [o.studentId, o]));
  const rowsData =
    students.length > 0
      ? students.map((s) => {
          const ord = orderByStudent.get(s.id);
          return {
            fullName: s.fullName,
            className: s.className,
            campus: s.campus,
            totalPesanan: ord ? ord.netBillAmount : null,
            angsuran: ord ? ord.paidAmount : null,
          };
        })
      : [
          {
            fullName: 'RAAFI DHIA PRATAMA',
            className: 'X TKJ',
            campus: 1,
            totalPesanan: 1425000,
            angsuran: 600000,
          },
          {
            fullName: 'A. ARFAN RAYYAN',
            className: 'X TKR',
            campus: 2,
            totalPesanan: 1380000,
            angsuran: 1380000,
          },
        ];

  const aoa: unknown[][] = [
    ['No', 'Nama Siswa', 'Kelas', 'Kampus', 'Total Pesanan', 'Angsuran', 'Sisa Tagihan', 'Keterangan'],
  ];

  rowsData.forEach((r, idx) => {
    aoa.push([
      idx + 1,
      r.fullName,
      r.className,
      r.campus,
      r.totalPesanan && r.totalPesanan > 0 ? r.totalPesanan : '',
      r.angsuran && r.angsuran > 0 ? r.angsuran : '',
      '',
      '',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 30 },
    { wch: 14 },
    { wch: 9 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
  ];

  const currencyFormat = '"Rp"#,##0';
  rowsData.forEach((r, idx) => {
    const excelRow = idx + 2;
    const total = r.totalPesanan && r.totalPesanan > 0 ? r.totalPesanan : 0;
    const paid = r.angsuran && r.angsuran > 0 ? r.angsuran : 0;
    const remaining = total > 0 ? Math.max(0, total - paid) : 0;

    for (const colLetter of ['E', 'F']) {
      const c = ws[`${colLetter}${excelRow}`];
      if (c && typeof c.v === 'number') c.z = currencyFormat;
    }

    ws[`G${excelRow}`] =
      total > 0
        ? {
            t: 'n',
            f: `IF(N(E${excelRow})<=0,"",MAX(0,E${excelRow}-N(F${excelRow})))`,
            v: remaining,
            z: currencyFormat,
          }
        : {
            t: 's',
            f: `IF(N(E${excelRow})<=0,"",MAX(0,E${excelRow}-N(F${excelRow})))`,
            v: '',
          };

    ws[`H${excelRow}`] = {
      t: 's',
      f: `IF(N(E${excelRow})<=0,"",IF(MAX(0,E${excelRow}-N(F${excelRow}))=0,"LUNAS","Cicilan"))`,
      v: total > 0 ? (remaining === 0 ? 'LUNAS' : paid > 0 ? 'Cicilan' : 'Belum Lunas') : '',
    };
  });

  XLSX.utils.book_append_sheet(wb, ws, 'Seragam_Global');

  const wsGuide = XLSX.utils.json_to_sheet([
    { Kolom: 'Nama Siswa', Keterangan: 'Wajib. Nama lengkap siswa (otomatis cocok dengan Data Siswa atau didaftarkan sebagai siswa PPDB baru).' },
    { Kolom: 'Kelas & Kampus', Keterangan: 'Opsional namun disarankan (misal: X TKJ, Kampus 1/2) jika ada siswa baru.' },
    { Kolom: 'Total Pesanan', Keterangan: 'Wajib. Total biaya seragam global per siswa (boleh angka biasa atau format Rp).' },
    { Kolom: 'Angsuran', Keterangan: 'Nominal angsuran/pembayaran yang sudah dibayar (kosongkan atau isi 0 jika belum ada pembayaran).' },
    { Kolom: 'Sisa Tagihan', Keterangan: 'Terhitung otomatis = Total Pesanan - Angsuran.' },
    { Kolom: 'Keterangan', Keterangan: 'Otomatis tampil LUNAS apabila Sisa Tagihan = Rp0.' },
  ]);
  wsGuide['!cols'] = [{ wch: 20 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function importGlobalUniformOrdersFromBuffer(
  buffer: Buffer,
  user: AuthenticatedUser,
  options: { defaultCampus?: 1 | 2 } = {}
): Promise<GlobalUniformBulkResult> {
  const fail = (message: string, errors: RowValidationError[] = []): GlobalUniformBulkResult => ({
    ok: false,
    importedCount: 0,
    updatedCount: 0,
    createdStudentsCount: 0,
    matchedStudentsCount: 0,
    createdClassesCount: 0,
    createdUniformsCount: 0,
    recordedPaymentsCount: 0,
    sheetsProcessed: [],
    errors,
    message,
  });

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buffer, { type: 'buffer', raw: true });
  } catch {
    return fail('Format file tidak valid. Pastikan file bertipe .xlsx, .xls, atau .csv.');
  }

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return fail('File tidak memiliki sheet data.');
  }

  const rawSheets = wb.SheetNames.map((sheetName) => ({
    sheetName,
    aoa: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: '',
      raw: true,
    }),
  }));

  const parsed = parseGlobalUniformWorkbookSheets(rawSheets);
  if (parsed.errors.length > 0) {
    return fail(
      `Ditemukan ${parsed.errors.length} baris tagihan seragam global tidak valid.`,
      parsed.errors
    );
  }
  if (parsed.rows.length === 0) {
    return fail('Tidak ditemukan baris tagihan seragam global dengan Total Pesanan > Rp 0.');
  }

  return saveGlobalUniformOrders(
    parsed.rows.map((r) => ({
      rowNumber: r.rowNumber,
      studentName: r.studentName,
      className: r.className,
      campus: r.campus,
      totalPesanan: r.totalPesanan,
      angsuran: r.angsuran,
      installments: r.installments,
      notes: r.notes,
    })),
    user,
    {
      defaultCampus: options.defaultCampus,
      sheetsProcessed: parsed.sheetsProcessed,
      sourceLabel: 'Import Excel/CSV Seragam Global',
    }
  );
}

