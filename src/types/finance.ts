import type { SignatureLayoutConfig } from '../utils/signatureLayout';

export type UserRole =
  | 'super_admin'
  | 'bendahara_ppdb'
  | 'bendahara_spp_1'
  | 'bendahara_spp_2'
  | 'bendahara_pengembangan';

export type PermissionKey =
  | 'module_ppdb'
  | 'module_spp_campus_1'
  | 'module_spp_campus_2'
  | 'module_pengembangan'
  | 'module_import'
  | 'module_reports'
  | 'module_master_data'
  | 'module_user_rbac';

export type CampusNumber = 1 | 2;
export type PaymentStatus = 'belum_lunas' | 'cicilan' | 'lunas';

export interface DashboardBackgroundConfig {
  mode: 'preset' | 'solid' | 'image';
  presetId?: string;
  solidColor?: string;
  imageData?: string | null;
  overlayOpacity?: number;
  showOrbs?: boolean;
}

export interface UserAccount {
  id: number;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  assignedCampus: CampusNumber | null;
  nipNiy: string;
  signatureData: string | null;
  dashboardBackground?: DashboardBackgroundConfig | null;
  isActive: boolean;
  customPermissions: PermissionKey[];
  effectivePermissions: PermissionKey[];
  createdAt: string;
}

export interface SchoolProfile {
  id: number;
  schoolName: string;
  foundationName: string;
  npsn: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  city: string;
  headmasterName: string;
  headmasterNip: string;
  mainTreasurerName: string;
  mainTreasurerNip: string;
  logoData: string | null;
  headmasterSignatureData: string | null;
  treasurerSignatureData: string | null;
  stampData: string | null;
  signatureLayout?: SignatureLayoutConfig;
  updatedAt: string;
}

export interface AcademicYear {
  id: number;
  name: string;
  isActive: boolean;
}

export interface Major {
  id: number;
  code: string;
  name: string;
}

export interface SchoolClass {
  id: number;
  name: string;
  gradeLevel: string;
  majorId: number;
  majorCode?: string;
  majorName?: string;
  campus: CampusNumber;
  academicYearId: number;
}

export interface Student {
  id: number;
  nisn: string;
  nis: string;
  fullName: string;
  gender: 'L' | 'P';
  campus: CampusNumber;
  classId: number;
  className?: string;
  gradeLevel?: string;
  majorId: number;
  majorCode?: string;
  majorName?: string;
  academicYearId: number;
  academicYearName?: string;
  parentName: string;
  parentPhone: string;
  isPpdbNew: boolean;
  status: 'aktif' | 'lulus' | 'pindah';
  createdAt: string;
}

export interface UniformItem {
  id: number;
  name: string;
  unitPrice: number;
  availableSizes: string[];
  isActive: boolean;
}

export interface PpdbOrderItemInput {
  uniformItemId: number;
  uniformName?: string;
  size: string;
  quantity: number;
  unitPrice: number;
  subtotal?: number;
}

export interface PpdbOrder {
  id: number;
  studentId: number;
  studentNisn: string;
  studentName: string;
  campus: CampusNumber;
  className: string;
  majorName: string;
  academicYearId: number;
  totalUniformAmount: number;
  scholarshipName: string;
  scholarshipAmount: number;
  netBillAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: PaymentStatus;
  notes: string;
  items: PpdbOrderItemInput[];
  payments: PaymentRecord[];
  updatedAt: string;
}

export interface BillRecord {
  id: number;
  studentId: number;
  studentNisn: string;
  studentName: string;
  campus: CampusNumber;
  classId: number;
  className: string;
  majorName: string;
  billType: 'spp' | 'pengembangan';
  title: string;
  billingMonth: number | null;
  billingYear: number;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  status: PaymentStatus;
  dueDate: string;
  payments?: PaymentRecord[];
  createdAt: string;
}

export interface PaymentRecord {
  id: number;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  receiptNo: string;
  recordedByName: string;
  notes: string;
}

export type ReportScope = 'ppdb' | 'spp_1' | 'spp_2' | 'pengembangan' | 'terpadu';

export interface StudentReportLineItem {
  label: string;
  sublabel?: string;
  amount: number;
  discount?: number;
  netAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: PaymentStatus;
}

export interface IntegratedStudentSummary {
  studentId: number;
  nisn: string;
  nis: string;
  fullName: string;
  campus: CampusNumber;
  classId: number;
  className: string;
  majorId: number;
  majorCode: string;
  majorName: string;
  ppdbUniformTotal: number;
  ppdbScholarshipTotal: number;
  ppdbScholarshipName?: string;
  ppdbNetTotal: number;
  ppdbPaidTotal: number;
  sppTotal: number;
  sppPaidTotal: number;
  pengembanganTotal: number;
  pengembanganPaidTotal: number;
  grandBillTotal: number;
  grandPaidTotal: number;
  grandRemainingTotal: number;
  overallStatus: PaymentStatus;
  lineItems?: StudentReportLineItem[];
}

export interface ClassRecapRow {
  classId: number;
  className: string;
  campus: CampusNumber;
  majorName: string;
  studentCount: number;
  ppdbNetTotal: number;
  ppdbScholarshipTotal: number;
  sppTotal: number;
  pengembanganTotal: number;
  grandBillTotal: number;
  grandPaidTotal: number;
  grandRemainingTotal: number;
  lunasCount: number;
  belumLunasCount: number;
}

export interface ActivityLog {
  id: number;
  userId: number;
  userName: string;
  role: string;
  action: string;
  module: string;
  details: string;
  createdAt: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  bendahara_ppdb: 'Bendahara 1 (PPDB)',
  bendahara_spp_1: 'Bendahara 2 (SPP Kampus 1)',
  bendahara_spp_2: 'Bendahara 3 (SPP Kampus 2)',
  bendahara_pengembangan: 'Bendahara 4 (Pengembangan)',
};

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  module_ppdb: 'Modul PPDB & Seragam',
  module_spp_campus_1: 'Modul SPP Kampus 1',
  module_spp_campus_2: 'Modul SPP Kampus 2',
  module_pengembangan: 'Modul Dana Pengembangan (Delegasi Fleksibel)',
  module_import: 'Import Data Massal (Excel)',
  module_reports: 'Laporan Terpadu (Semua Pos Keuangan)',
  module_master_data: 'Master Data & Profil Sekolah',
  module_user_rbac: 'Manajemen Akun & Hak Akses',
};

export const MONTHS_ID = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

export type ExpenseScope = 'ppdb' | 'spp_1' | 'spp_2' | 'pengembangan';

export const EXPENSE_SCOPE_LABELS: Record<ExpenseScope, string> = {
  ppdb: 'PPDB & Seragam',
  spp_1: 'SPP Kampus 1',
  spp_2: 'SPP Kampus 2',
  pengembangan: 'Dana Pengembangan',
};

export const EXPENSE_CATEGORIES = [
  'Operasional Sekolah',
  'Perlengkapan & ATK',
  'Pengadaan Seragam / Vendor',
  'Sarana & Prasarana',
  'Kegiatan & Kesiswaan',
  'Honorarium & Konsumsi',
  'Pemeliharaan & Listrik/Internet',
  'Lainnya',
] as const;

export interface ExpenseRecord {
  id: number;
  voucherNo: string;
  expenseScope: ExpenseScope;
  category: string;
  title: string;
  recipientName: string;
  amount: number;
  expenseDate: string;
  paymentMethod: string;
  notes: string;
  recordedBy: number | null;
  recordedByName: string;
  recordedByNip: string;
  recordedByRole: string;
  recordedBySignatureData: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseCategoryRecap {
  category: string;
  count: number;
  totalAmount: number;
}

export interface ExpenseScopeRecap {
  expenseScope: ExpenseScope;
  label: string;
  count: number;
  totalAmount: number;
}

