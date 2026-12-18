import type {
  CampusNumber,
  PaymentStatus,
  PermissionKey,
  PpdbOrderItemInput,
  UserRole,
} from '../types/finance';

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  super_admin: [
    'module_ppdb',
    'module_spp_campus_1',
    'module_spp_campus_2',
    'module_pengembangan',
    'module_import',
    'module_reports',
    'module_master_data',
    'module_user_rbac',
  ],
  bendahara_ppdb: ['module_ppdb'],
  bendahara_spp_1: ['module_spp_campus_1', 'module_import'],
  bendahara_spp_2: ['module_spp_campus_2', 'module_import'],
  bendahara_pengembangan: ['module_pengembangan', 'module_import'],
};

/**
 * Resolves effective permissions for a user by merging their base role
 * permissions with any dynamic delegations granted by Super Admin.
 */
export function resolveEffectivePermissions(
  role: UserRole,
  customPermissions: PermissionKey[] = []
): PermissionKey[] {
  const base = DEFAULT_ROLE_PERMISSIONS[role] ?? [];
  const merged = new Set<PermissionKey>([...base, ...customPermissions]);
  return Array.from(merged);
}

export function hasPermission(
  effectivePermissions: PermissionKey[],
  required: PermissionKey
): boolean {
  return effectivePermissions.includes(required);
}

/**
 * Verifies whether a user can view/export a given report scope.
 * - 'terpadu' requires Super Admin or explicit 'module_reports' delegation.
 * - Module-specific scopes map directly to each Bendahara's module permission.
 */
export function canAccessReportScope(
  role: UserRole,
  effectivePermissions: PermissionKey[],
  scope: 'ppdb' | 'spp_1' | 'spp_2' | 'pengembangan' | 'terpadu'
): boolean {
  if (role === 'super_admin') return true;
  switch (scope) {
    case 'ppdb':
      return effectivePermissions.includes('module_ppdb');
    case 'spp_1':
      return effectivePermissions.includes('module_spp_campus_1');
    case 'spp_2':
      return effectivePermissions.includes('module_spp_campus_2');
    case 'pengembangan':
      return effectivePermissions.includes('module_pengembangan');
    case 'terpadu':
      return effectivePermissions.includes('module_reports');
    default:
      return false;
  }
}

/**
 * Checks whether a staff member is authorized to access SPP records for a given campus.
 * Super Admin can access both campuses; SPP Bendahara 2 & 3 are strictly locked to their campus.
 */
export function canAccessSppCampus(
  role: UserRole,
  effectivePermissions: PermissionKey[],
  campus: CampusNumber
): boolean {
  if (role === 'super_admin') return true;
  if (campus === 1) return effectivePermissions.includes('module_spp_campus_1');
  if (campus === 2) return effectivePermissions.includes('module_spp_campus_2');
  return false;
}

/**
 * Computes PPDB uniform gross total, clamped scholarship discount, and net bill.
 */
export function calculatePpdbTotals(
  items: PpdbOrderItemInput[],
  scholarshipAmount: number
): {
  totalUniformAmount: number;
  appliedScholarship: number;
  netBillAmount: number;
} {
  const totalUniformAmount = items.reduce((sum, item) => {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const price = Math.max(0, Math.round(Number(item.unitPrice) || 0));
    return sum + qty * price;
  }, 0);

  const cleanScholarship = Math.max(0, Math.round(Number(scholarshipAmount) || 0));
  const appliedScholarship = Math.min(totalUniformAmount, cleanScholarship);
  const netBillAmount = Math.max(0, totalUniformAmount - appliedScholarship);

  return {
    totalUniformAmount,
    appliedScholarship,
    netBillAmount,
  };
}

/**
 * Determines payment status from total bill amount and paid amount.
 */
export function computePaymentStatus(
  netBillAmount: number,
  paidAmount: number
): PaymentStatus {
  const net = Math.max(0, Math.round(netBillAmount));
  const paid = Math.max(0, Math.round(paidAmount));

  if (net === 0 || paid >= net) {
    return 'lunas';
  }
  if (paid > 0) {
    return 'cicilan';
  }
  return 'belum_lunas';
}

export function formatRupiah(amount: number): string {
  const clean = Math.round(Number(amount) || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(clean);
}

export interface StudentExcelRowInput {
  nisn?: unknown;
  nis?: unknown;
  nama_lengkap?: unknown;
  jenis_kelamin?: unknown;
  kampus?: unknown;
  jurusan?: unknown;
  kelas?: unknown;
  tingkat?: unknown;
  nama_wali?: unknown;
  no_hp_wali?: unknown;
  status_ppdb?: unknown;
}

export interface ValidatedStudentRow {
  nisn: string;
  nis: string;
  fullName: string;
  gender: 'L' | 'P';
  campus: CampusNumber;
  majorCodeOrName: string;
  className: string;
  gradeLevel: string;
  parentName: string;
  parentPhone: string;
  isPpdbNew: boolean;
}

export interface RowValidationError {
  rowNumber: number;
  field: string;
  message: string;
}

export const REQUIRED_STUDENT_EXCEL_HEADERS = [
  'nisn',
  'nis',
  'nama_lengkap',
  'jenis_kelamin',
  'kampus',
  'jurusan',
  'kelas',
] as const;

export const REQUIRED_BILL_EXCEL_HEADERS = [
  'nisn',
  'jenis_tagihan',
  'judul_tagihan',
  'nominal',
  'bulan',
  'tahun',
] as const;

export function validateExcelHeaders(
  actualHeaders: string[],
  requiredHeaders: readonly string[]
): string[] {
  const normalized = new Set(actualHeaders.map((h) => String(h).trim().toLowerCase()));
  return requiredHeaders.filter((req) => !normalized.has(req));
}

export function validateStudentImportRows(
  rows: Record<string, unknown>[]
): { valid: ValidatedStudentRow[]; errors: RowValidationError[] } {
  const valid: ValidatedStudentRow[] = [];
  const errors: RowValidationError[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // Excel header is row 1
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? '').trim();
    }

    const nisn = normalized.nisn || '';
    const nis = normalized.nis || '';
    const fullName = normalized.nama_lengkap || '';
    const genderRaw = (normalized.jenis_kelamin || '').toUpperCase();
    const campusRaw = normalized.kampus || '';
    const majorCodeOrName = normalized.jurusan || '';
    const className = normalized.kelas || '';
    const gradeLevel = normalized.tingkat || className.split(' ')[0] || 'X';

    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: 'nisn',
        message: 'NISN wajib berupa angka 6-15 digit.',
      });
      return;
    }
    if (!fullName) {
      errors.push({
        rowNumber,
        field: 'nama_lengkap',
        message: 'Nama lengkap siswa tidak boleh kosong.',
      });
      return;
    }
    if (genderRaw !== 'L' && genderRaw !== 'P') {
      errors.push({
        rowNumber,
        field: 'jenis_kelamin',
        message: 'Jenis kelamin harus L atau P.',
      });
      return;
    }
    const campusNum = Number(campusRaw);
    if (campusNum !== 1 && campusNum !== 2) {
      errors.push({
        rowNumber,
        field: 'kampus',
        message: 'Kampus harus bernilai 1 atau 2.',
      });
      return;
    }
    if (!majorCodeOrName) {
      errors.push({
        rowNumber,
        field: 'jurusan',
        message: 'Jurusan tidak boleh kosong.',
      });
      return;
    }
    if (!className) {
      errors.push({
        rowNumber,
        field: 'kelas',
        message: 'Nama kelas tidak boleh kosong.',
      });
      return;
    }

    const ppdbFlag = (normalized.status_ppdb || '').toLowerCase();
    valid.push({
      nisn,
      nis: nis || nisn.slice(-6),
      fullName,
      gender: genderRaw as 'L' | 'P',
      campus: campusNum as CampusNumber,
      majorCodeOrName,
      className,
      gradeLevel,
      parentName: normalized.nama_wali || '-',
      parentPhone: normalized.no_hp_wali || '-',
      isPpdbNew: ppdbFlag === 'ya' || ppdbFlag === '1' || ppdbFlag === 'true' || ppdbFlag === 'baru',
    });
  });

  return { valid, errors };
}

export interface ValidatedBillRow {
  nisn: string;
  billType: 'spp' | 'pengembangan';
  title: string;
  amount: number;
  billingMonth: number | null;
  billingYear: number;
  dueDate: string;
}

export function validateBillImportRows(
  rows: Record<string, unknown>[]
): { valid: ValidatedBillRow[]; errors: RowValidationError[] } {
  const valid: ValidatedBillRow[] = [];
  const errors: RowValidationError[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? '').trim();
    }

    const nisn = normalized.nisn || '';
    const billTypeRaw = (normalized.jenis_tagihan || '').toLowerCase();
    const title = normalized.judul_tagihan || '';
    const amount = Number(String(normalized.nominal || '').replace(/[^\d.-]/g, ''));
    const monthRaw = normalized.bulan ? Number(normalized.bulan) : null;
    const yearRaw = Number(normalized.tahun);
    const dueDate = normalized.jatuh_tempo || `${yearRaw || new Date().getFullYear()}-${String(monthRaw || 1).padStart(2, '0')}-20`;

    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: 'nisn',
        message: 'NISN harus berupa 6-15 digit angka.',
      });
      return;
    }
    if (billTypeRaw !== 'spp' && billTypeRaw !== 'pengembangan') {
      errors.push({
        rowNumber,
        field: 'jenis_tagihan',
        message: 'jenis_tagihan harus bernilai "spp" atau "pengembangan".',
      });
      return;
    }
    if (!title) {
      errors.push({
        rowNumber,
        field: 'judul_tagihan',
        message: 'judul_tagihan wajib diisi.',
      });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push({
        rowNumber,
        field: 'nominal',
        message: 'nominal harus angka lebih dari 0.',
      });
      return;
    }
    if (billTypeRaw === 'spp' && (monthRaw === null || monthRaw < 1 || monthRaw > 12)) {
      errors.push({
        rowNumber,
        field: 'bulan',
        message: 'Tagihan SPP wajib memiliki bulan antara 1-12.',
      });
      return;
    }
    if (!Number.isInteger(yearRaw) || yearRaw < 2020 || yearRaw > 2100) {
      errors.push({
        rowNumber,
        field: 'tahun',
        message: 'tahun harus 4 digit valid (misal 2026).',
      });
      return;
    }

    valid.push({
      nisn,
      billType: billTypeRaw,
      title,
      amount: Math.round(amount),
      billingMonth: monthRaw,
      billingYear: yearRaw,
      dueDate,
    });
  });

  return { valid, errors };
}

export const REQUIRED_UNIFORM_CATALOG_HEADERS = [
  'nama_item',
  'harga_satuan',
  'ukuran_tersedia',
] as const;

export interface ValidatedUniformCatalogRow {
  name: string;
  unitPrice: number;
  availableSizes: string[];
  isActive: boolean;
}

export function validateUniformCatalogImportRows(
  rows: Record<string, unknown>[]
): { valid: ValidatedUniformCatalogRow[]; errors: RowValidationError[] } {
  const valid: ValidatedUniformCatalogRow[] = [];
  const errors: RowValidationError[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? '').trim();
    }

    const name = normalized.nama_item || '';
    const price = Number(String(normalized.harga_satuan || '').replace(/[^\d.-]/g, ''));
    const sizesRaw = normalized.ukuran_tersedia || '';
    const sizes = sizesRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const activeRaw = (normalized.aktif || 'ya').toLowerCase();

    if (!name) {
      errors.push({
        rowNumber,
        field: 'nama_item',
        message: 'nama_item seragam tidak boleh kosong.',
      });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push({
        rowNumber,
        field: 'harga_satuan',
        message: 'harga_satuan harus angka positif lebih dari 0.',
      });
      return;
    }
    if (sizes.length === 0) {
      errors.push({
        rowNumber,
        field: 'ukuran_tersedia',
        message: 'ukuran_tersedia wajib diisi (pisahkan koma, misal: S, M, L, XL).',
      });
      return;
    }

    valid.push({
      name,
      unitPrice: Math.round(price),
      availableSizes: sizes,
      isActive: activeRaw !== 'tidak' && activeRaw !== '0' && activeRaw !== 'false' && activeRaw !== 'nonaktif',
    });
  });

  return { valid, errors };
}

export const REQUIRED_PPDB_ORDER_HEADERS = [
  'nisn',
  'nama_seragam',
  'ukuran',
  'jumlah',
] as const;

export interface ValidatedPpdbOrderImportRow {
  nisn: string;
  studentName: string;
  className: string;
  campus: CampusNumber | null;
  uniformName: string;
  size: string;
  quantity: number;
  unitPriceOverride: number | null;
  scholarshipName: string;
  scholarshipAmount: number;
  notes: string;
  declaredStatus: string;
  installments: { label: string; amount: number }[];
  adjustmentAmount: number;
}

export function parsePpdbInstallmentsFromNote(notes: string): {
  installments: { label: string; amount: number }[];
  adjustmentAmount: number;
} {
  const clean = String(notes || '').trim();
  if (!clean) {
    return { installments: [], adjustmentAmount: 0 };
  }

  const installments: { label: string; amount: number }[] = [];
  const regex = /Angsuran\s*(\d*)\s*:\s*Rp\.?\s*([\d.,]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(clean)) !== null) {
    const numStr = (match[1] || '').trim();
    const rawDigits = match[2].replace(/,00$/, '').replace(/[.\s,]/g, '');
    const amt = Number.parseInt(rawDigits, 10);
    if (Number.isFinite(amt) && amt > 0) {
      installments.push({
        label: numStr ? `Angsuran ${numStr}` : `Angsuran ${installments.length + 1}`,
        amount: amt,
      });
    }
  }

  let adjustmentAmount = 0;
  const adjMatch = clean.match(/selisih\s+potongan\/penyesuaian\s+Rp\.?\s*([\d.,]+)/i);
  if (adjMatch && adjMatch[1]) {
    const rawAdj = adjMatch[1].replace(/,00$/, '').replace(/[.\s,]/g, '');
    const parsedAdj = Number.parseInt(rawAdj, 10);
    if (Number.isFinite(parsedAdj) && parsedAdj > 0) {
      adjustmentAmount = parsedAdj;
    }
  }

  return { installments, adjustmentAmount };
}

export function validatePpdbOrderImportRows(
  rows: Record<string, unknown>[]
): { valid: ValidatedPpdbOrderImportRow[]; errors: RowValidationError[] } {
  const valid: ValidatedPpdbOrderImportRow[] = [];
  const errors: RowValidationError[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? '').trim();
    }

    const nisn = normalized.nisn || '';
    const studentName = normalized.nama_siswa || normalized.nama_lengkap || normalized.nama || '';
    const className = normalized.kelas || '';
    const campusRaw = normalized.kampus ? Number(normalized.kampus) : null;
    const campus: CampusNumber | null =
      campusRaw === 1 ? 1 : campusRaw === 2 ? 2 : null;

    const uniformName = normalized.nama_seragam || '';
    const size = normalized.ukuran || 'All Size';
    const qty = Number(String(normalized.jumlah || '').replace(/[^\d.-]/g, ''));
    const unitPriceRaw = normalized.harga_satuan
      ? Number(String(normalized.harga_satuan).replace(/[^\d.-]/g, ''))
      : null;
    const unitPriceOverride =
      unitPriceRaw !== null && Number.isFinite(unitPriceRaw) && unitPriceRaw > 0
        ? Math.round(unitPriceRaw)
        : null;

    const scholarshipName = normalized.nama_beasiswa || '';
    const scholarshipRaw = normalized.nominal_beasiswa
      ? Number(String(normalized.nominal_beasiswa).replace(/[^\d.-]/g, ''))
      : 0;
    const notes = normalized.catatan || '';
    const declaredStatus = (normalized.status || '').toLowerCase();
    const parsedNote = parsePpdbInstallmentsFromNote(notes);

    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: 'nisn',
        message: 'NISN wajib berupa angka 6-15 digit.',
      });
      return;
    }
    if (!uniformName) {
      errors.push({
        rowNumber,
        field: 'nama_seragam',
        message: 'nama_seragam tidak boleh kosong.',
      });
      return;
    }
    if (!size) {
      errors.push({
        rowNumber,
        field: 'ukuran',
        message: 'ukuran seragam wajib diisi.',
      });
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push({
        rowNumber,
        field: 'jumlah',
        message: 'jumlah harus bilangan bulat minimal 1.',
      });
      return;
    }
    if (!Number.isFinite(scholarshipRaw) || scholarshipRaw < 0) {
      errors.push({
        rowNumber,
        field: 'nominal_beasiswa',
        message: 'nominal_beasiswa tidak boleh negatif.',
      });
      return;
    }

    valid.push({
      nisn,
      studentName,
      className,
      campus,
      uniformName,
      size,
      quantity: qty,
      unitPriceOverride,
      scholarshipName,
      scholarshipAmount: Math.round(scholarshipRaw),
      notes,
      declaredStatus,
      installments: parsedNote.installments,
      adjustmentAmount: parsedNote.adjustmentAmount,
    });
  });

  return { valid, errors };
}

export interface BillOverwriteScope {
  billType: 'spp' | 'pengembangan';
  campus?: CampusNumber;
}

/**
 * Strictly restricts bill deletion & admin bill editing to Super Admin only.
 */
export function canManageAdminBills(role: UserRole): boolean {
  return role === 'super_admin';
}

/**
 * Determines which bill scopes should be cleared and replaced when uploading a bill Excel file.
 * Super Admin replaces all bills; Bendahara roles only replace bills within their authorized module/campus.
 */
export function resolveBillOverwriteScopes(
  role: UserRole,
  effectivePermissions: PermissionKey[]
): { deleteAll: boolean; scopes: BillOverwriteScope[] } {
  if (role === 'super_admin') {
    return {
      deleteAll: true,
      scopes: [
        { billType: 'spp', campus: 1 },
        { billType: 'spp', campus: 2 },
        { billType: 'pengembangan' },
      ],
    };
  }

  const scopes: BillOverwriteScope[] = [];
  if (effectivePermissions.includes('module_spp_campus_1')) {
    scopes.push({ billType: 'spp', campus: 1 });
  }
  if (effectivePermissions.includes('module_spp_campus_2')) {
    scopes.push({ billType: 'spp', campus: 2 });
  }
  if (effectivePermissions.includes('module_pengembangan')) {
    scopes.push({ billType: 'pengembangan' });
  }

  return { deleteAll: false, scopes };
}

/**
 * Detects duplicate NISNs inside a single student import sheet prior to database overwrite.
 */
export function findDuplicateStudentNisns(
  rows: ValidatedStudentRow[]
): RowValidationError[] {
  const seen = new Map<string, number>();
  const errors: RowValidationError[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const firstRow = seen.get(row.nisn);
    if (firstRow !== undefined) {
      errors.push({
        rowNumber,
        field: 'nisn',
        message: `NISN ${row.nisn} duplikat dengan baris ${firstRow} pada file Excel.`,
      });
    } else {
      seen.set(row.nisn, rowNumber);
    }
  });

  return errors;
}

export type ExpenseScopeRule = 'ppdb' | 'spp_1' | 'spp_2' | 'pengembangan';

export const ALL_EXPENSE_SCOPES: ExpenseScopeRule[] = [
  'ppdb',
  'spp_1',
  'spp_2',
  'pengembangan',
];

/**
 * Resolves which expense fund scopes a user can view, record, and export.
 * Super Admin sees all 4 Bendahara scopes; each Bendahara is strictly isolated to their authorized pos/module.
 */
export function getAllowedExpenseScopes(
  role: UserRole,
  effectivePermissions: PermissionKey[]
): ExpenseScopeRule[] {
  if (role === 'super_admin') {
    return [...ALL_EXPENSE_SCOPES];
  }
  const scopes: ExpenseScopeRule[] = [];
  if (effectivePermissions.includes('module_ppdb')) scopes.push('ppdb');
  if (effectivePermissions.includes('module_spp_campus_1')) scopes.push('spp_1');
  if (effectivePermissions.includes('module_spp_campus_2')) scopes.push('spp_2');
  if (effectivePermissions.includes('module_pengembangan')) scopes.push('pengembangan');
  return scopes;
}

export function canAccessExpenseScope(
  role: UserRole,
  effectivePermissions: PermissionKey[],
  scope: ExpenseScopeRule
): boolean {
  return getAllowedExpenseScopes(role, effectivePermissions).includes(scope);
}

const INDONESIAN_ONES = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangCore(n: number): string {
  if (n < 12) return INDONESIAN_ONES[n];
  if (n < 20) return `${terbilangCore(n - 10)} Belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return `${terbilangCore(tens)} Puluh${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 200) {
    const rem = n % 100;
    return `Seratus${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    return `${terbilangCore(hundreds)} Ratus${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 2000) {
    const rem = n % 1000;
    return `Seribu${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    return `${terbilangCore(thousands)} Ribu${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 1_000_000_000) {
    const millions = Math.floor(n / 1_000_000);
    const rem = n % 1_000_000;
    return `${terbilangCore(millions)} Juta${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  if (n < 1_000_000_000_000) {
    const billions = Math.floor(n / 1_000_000_000);
    const rem = n % 1_000_000_000;
    return `${terbilangCore(billions)} Miliar${rem ? ` ${terbilangCore(rem)}` : ''}`;
  }
  const trillions = Math.floor(n / 1_000_000_000_000);
  const rem = n % 1_000_000_000_000;
  return `${terbilangCore(trillions)} Triliun${rem ? ` ${terbilangCore(rem)}` : ''}`;
}

/**
 * Converts an integer Rupiah amount into formal Indonesian Terbilang words for printed receipts.
 */
export function numberToIndonesianWords(amount: number): string {
  const clean = Math.max(0, Math.round(Number(amount) || 0));
  if (clean === 0) return 'Nol Rupiah';
  return `${terbilangCore(clean).replace(/\s+/g, ' ').trim()} Rupiah`;
}


