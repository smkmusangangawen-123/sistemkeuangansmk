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
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      return { headers: [], rows: [], error: 'File Excel tidak memiliki worksheet.' };
    }
    const ws = wb.Sheets[firstSheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    if (aoa.length < 2) {
      return {
        headers: [],
        rows: [],
        error: 'File Excel kosong atau hanya berisi header tanpa baris data.',
      };
    }
    const headers = (aoa[0] || []).map((cell) => String(cell ?? '').trim());
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    return { headers, rows };
  } catch {
    return {
      headers: [],
      rows: [],
      error: 'Format file tidak valid. Pastikan file bertipe .xlsx atau .xls yang benar.',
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
  errors: RowValidationError[];
  message: string;
}> {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }

  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_PPDB_ORDER_HEADERS);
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
      message: `Format template pesanan seragam tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(', ')}`,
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

  const [activeYear, allStudents, allUniforms] = await Promise.all([
    db.get<{ id: number }>('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1'),
    db.all<{ id: number; nisn: string; full_name: string }>('SELECT id, nisn, full_name FROM students'),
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
  const uniformByLowerName = new Map(allUniforms.map((u) => [u.name.toLowerCase(), u]));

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
    notes: string;
  }

  const grouped = new Map<number, GroupedStudentOrder>();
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

    const uniform = uniformByLowerName.get(row.uniformName.toLowerCase());

    if (!uniform) {
      dbErrors.push({
        rowNumber,
        field: 'nama_seragam',
        message: `Item seragam "${row.uniformName}" tidak ditemukan di Katalog Seragam.`,
      });
      return;
    }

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
      return;
    }

    const finalSize = matchedSize || row.size;
    let group = grouped.get(student.id);
    if (!group) {
      group = {
        studentId: student.id,
        studentName: student.full_name,
        items: [],
        scholarshipName: row.scholarshipName,
        scholarshipAmount: row.scholarshipAmount,
        notes: row.notes,
      };
      grouped.set(student.id, group);
    } else {
      if (!group.scholarshipName && row.scholarshipName) group.scholarshipName = row.scholarshipName;
      if (row.scholarshipAmount > group.scholarshipAmount) group.scholarshipAmount = row.scholarshipAmount;
      if (!group.notes && row.notes) group.notes = row.notes;
    }

    group.items.push({
      uniformItemId: uniform.id,
      uniformName: uniform.name,
      size: finalSize,
      quantity: row.quantity,
      unitPrice: uniform.unit_price,
    });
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

  await db.transaction(async (tx) => {
    for (const orderGroup of grouped.values()) {
      const calc = calculatePpdbTotals(orderGroup.items, orderGroup.scholarshipAmount);
      const existing = await tx.get<{ id: number; paid_amount: number }>(
        'SELECT id, paid_amount FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?',
        orderGroup.studentId,
        activeYear.id
      );

      let orderId: number;
      if (existing) {
        orderId = existing.id;
        const newStatus = computePaymentStatus(calc.netBillAmount, existing.paid_amount);
        await tx.run(
          `UPDATE ppdb_orders
           SET total_uniform_amount = ?, scholarship_name = ?, scholarship_amount = ?,
               net_bill_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          calc.totalUniformAmount,
          orderGroup.scholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
          newStatus,
          orderGroup.notes,
          orderId
        );
        await tx.run('DELETE FROM ppdb_order_items WHERE order_id = ?', orderId);
        updatedCount += 1;
      } else {
        const newStatus = computePaymentStatus(calc.netBillAmount, 0);
        const ins = await tx.run(
          `INSERT INTO ppdb_orders (
             student_id, academic_year_id, total_uniform_amount, scholarship_name,
             scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          orderGroup.studentId,
          activeYear.id,
          calc.totalUniformAmount,
          orderGroup.scholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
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
    }
  });

  await logActivity(
    user,
    'IMPORT_PPDB_ORDERS_EXCEL',
    'PPDB',
    `Import massal pesanan seragam PPDB: ${importedCount} pesanan baru, ${updatedCount} diperbarui.`
  );

  return {
    ok: true,
    importedCount,
    updatedCount,
    errors: [],
    message: `Import pesanan seragam berhasil: ${importedCount} pesanan baru dibuat, ${updatedCount} pesanan diperbarui.`,
  };
}
