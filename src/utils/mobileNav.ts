import type { UserAccount } from '../types/finance';
import { getAllowedExpenseScopes } from './financeRules';

export type NavSection =
  | 'dashboard'
  | 'ppdb'
  | 'spp_1'
  | 'spp_2'
  | 'pengembangan'
  | 'expenses'
  | 'import'
  | 'report_ppdb'
  | 'report_spp_1'
  | 'report_spp_2'
  | 'report_pengembangan'
  | 'reports'
  | 'admin';

export type NavCategory = 'utama' | 'tagihan' | 'laporan' | 'sistem';

export interface MobileNavItemMeta {
  id: NavSection;
  label: string;
  shortLabel: string;
  category: NavCategory;
  description: string;
  visible: boolean;
}

export type AndroidBottomTabAction =
  | { kind: 'navigate'; target: NavSection }
  | { kind: 'sheet'; sheet: 'tagihan' | 'laporan' | 'menu' };

export interface AndroidBottomTab {
  id: 'home' | 'billing' | 'expenses' | 'reports' | 'menu';
  label: string;
  active: boolean;
  action: AndroidBottomTabAction;
}

export function getAccessibleNavItems(user: UserAccount): MobileNavItemMeta[] {
  const perms = user.effectivePermissions;
  const isAdmin = user.role === 'super_admin';
  const hasExpenseAccess = getAllowedExpenseScopes(user.role, perms).length > 0;

  const items: MobileNavItemMeta[] = [
    {
      id: 'dashboard',
      label: 'Ringkasan Keuangan',
      shortLabel: 'Beranda',
      category: 'utama',
      description: 'Ringkasan saldo, tagihan & transaksi terbaru',
      visible: true,
    },
    {
      id: 'ppdb',
      label: 'PPDB & Seragam',
      shortLabel: 'PPDB',
      category: 'tagihan',
      description: 'Order seragam, beasiswa & bayar PPDB',
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'spp_1',
      label: 'SPP Kampus 1',
      shortLabel: 'SPP K1',
      category: 'tagihan',
      description: 'Tagihan & pembayaran SPP Kampus 1',
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'spp_2',
      label: 'SPP Kampus 2',
      shortLabel: 'SPP K2',
      category: 'tagihan',
      description: 'Tagihan & pembayaran SPP Kampus 2',
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'pengembangan',
      label: 'Dana Pengembangan',
      shortLabel: 'Pengembangan',
      category: 'tagihan',
      description: 'Tagihan gedung, lab & kegiatan siswa',
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
    {
      id: 'expenses',
      label: isAdmin ? 'Pengeluaran (Semua Pos)' : 'Pengeluaran',
      shortLabel: 'Kas Keluar',
      category: 'tagihan',
      description: 'Catat pengeluaran operasional & bukti kas',
      visible: hasExpenseAccess,
    },
    {
      id: 'report_ppdb',
      label: 'Laporan PPDB',
      shortLabel: 'Lap. PPDB',
      category: 'laporan',
      description: 'Kartu siswa & rekap per kelas PPDB',
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'report_spp_1',
      label: 'Laporan SPP Kampus 1',
      shortLabel: 'Lap. SPP K1',
      category: 'laporan',
      description: 'Kartu siswa & rekap per kelas SPP K1',
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'report_spp_2',
      label: 'Laporan SPP Kampus 2',
      shortLabel: 'Lap. SPP K2',
      category: 'laporan',
      description: 'Kartu siswa & rekap per kelas SPP K2',
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'report_pengembangan',
      label: 'Laporan Pengembangan',
      shortLabel: 'Lap. Bangun',
      category: 'laporan',
      description: 'Kartu & rekap per kelas Dana Pengembangan',
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
    {
      id: 'reports',
      label: 'Laporan Terpadu',
      shortLabel: 'Lap. Terpadu',
      category: 'laporan',
      description: 'Rekap seluruh pos & export PDF/Excel/Word',
      visible: isAdmin || perms.includes('module_reports'),
    },
    {
      id: 'import',
      label: 'Import Data Excel',
      shortLabel: 'Import',
      category: 'sistem',
      description: 'Upload massal data siswa & tagihan (.xlsx)',
      visible:
        isAdmin ||
        perms.includes('module_import') ||
        perms.includes('module_ppdb') ||
        perms.includes('module_spp_campus_1') ||
        perms.includes('module_spp_campus_2') ||
        perms.includes('module_pengembangan'),
    },
    {
      id: 'admin',
      label: 'Admin & Hak Akses',
      shortLabel: 'Admin',
      category: 'sistem',
      description: 'Staf, kelas, master data & kop surat',
      visible: isAdmin || perms.includes('module_user_rbac') || perms.includes('module_master_data'),
    },
  ];

  return items.filter((item) => item.visible);
}

export function buildAndroidBottomTabs(
  user: UserAccount,
  activeSection: NavSection,
  openSheet: 'tagihan' | 'laporan' | 'menu' | null
): AndroidBottomTab[] {
  const visibleItems = getAccessibleNavItems(user);
  const billingItems = visibleItems.filter(
    (item) => item.category === 'tagihan' && item.id !== 'expenses'
  );
  const expenseItem = visibleItems.find((item) => item.id === 'expenses');
  const reportItems = visibleItems.filter((item) => item.category === 'laporan');

  const tabs: AndroidBottomTab[] = [
    {
      id: 'home',
      label: 'Beranda',
      active: openSheet === null && activeSection === 'dashboard',
      action: { kind: 'navigate', target: 'dashboard' },
    },
  ];

  if (billingItems.length > 0) {
    const isBillingActive =
      openSheet === 'tagihan' ||
      (openSheet === null && billingItems.some((item) => item.id === activeSection));
    tabs.push({
      id: 'billing',
      label: billingItems.length === 1 ? billingItems[0].shortLabel : 'Tagihan',
      active: isBillingActive,
      action:
        billingItems.length === 1
          ? { kind: 'navigate', target: billingItems[0].id }
          : { kind: 'sheet', sheet: 'tagihan' },
    });
  }

  if (expenseItem) {
    tabs.push({
      id: 'expenses',
      label: 'Kas Keluar',
      active: openSheet === null && activeSection === 'expenses',
      action: { kind: 'navigate', target: 'expenses' },
    });
  }

  if (reportItems.length > 0) {
    const isReportActive =
      openSheet === 'laporan' ||
      (openSheet === null && reportItems.some((item) => item.id === activeSection));
    tabs.push({
      id: 'reports',
      label: 'Laporan',
      active: isReportActive,
      action:
        reportItems.length === 1
          ? { kind: 'navigate', target: reportItems[0].id }
          : { kind: 'sheet', sheet: 'laporan' },
    });
  }

  const isMenuSection =
    openSheet === 'menu' ||
    (openSheet === null && (activeSection === 'import' || activeSection === 'admin'));

  tabs.push({
    id: 'menu',
    label: 'Menu',
    active: isMenuSection,
    action: { kind: 'sheet', sheet: 'menu' },
  });

  return tabs;
}
