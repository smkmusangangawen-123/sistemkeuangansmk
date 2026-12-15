import React, { useState } from 'react';
import {
  BarChart3,
  Building,
  ChevronDown,
  ChevronRight,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Palette,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { ROLE_LABELS, type UserAccount } from '../types/finance';
import { getAllowedExpenseScopes } from '../utils/financeRules';
import type { NavSection } from '../utils/mobileNav';

export type { NavSection };

interface SidebarProps {
  user: UserAccount;
  schoolName: string;
  logoData?: string | null;
  activeYear: string;
  activeSection: NavSection;
  collapsed?: boolean;
  onSelect: (section: NavSection) => void;
  onOpenBackground: () => void;
  onLogout: () => void;
}

interface SidebarItem {
  id: NavSection;
  label: string;
  icon: React.ReactNode;
  visible: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  schoolName,
  logoData,
  activeYear,
  activeSection,
  collapsed = false,
  onSelect,
  onOpenBackground,
  onLogout,
}) => {
  const perms = user.effectivePermissions;
  const isAdmin = user.role === 'super_admin';
  const hasExpenseAccess = getAllowedExpenseScopes(user.role, perms).length > 0;

  const [billingOpen, setBillingOpen] = useState(true);
  const [reportsOpen, setReportsOpen] = useState(true);

  const rawBillingItems: SidebarItem[] = [
    {
      id: 'ppdb',
      label: 'PPDB & Seragam',
      icon: <GraduationCap className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'spp_1',
      label: 'SPP Kampus 1',
      icon: <Building className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'spp_2',
      label: 'SPP Kampus 2',
      icon: <Building className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'pengembangan',
      label: 'Dana Pengembangan',
      icon: <Wallet className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
  ];
  const billingItems = rawBillingItems.filter((i) => i.visible);

  const rawReportItems: SidebarItem[] = [
    {
      id: 'report_ppdb',
      label: 'Laporan PPDB',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'report_spp_1',
      label: 'Laporan SPP Kampus 1',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'report_spp_2',
      label: 'Laporan SPP Kampus 2',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'report_pengembangan',
      label: 'Laporan Pengembangan',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
    {
      id: 'reports',
      label: 'Laporan Terpadu',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_reports'),
    },
  ];
  const reportItems = rawReportItems.filter((i) => i.visible);

  const canImport =
    isAdmin ||
    perms.includes('module_import') ||
    perms.includes('module_ppdb') ||
    perms.includes('module_spp_campus_1') ||
    perms.includes('module_spp_campus_2') ||
    perms.includes('module_pengembangan');

  const canAdmin =
    isAdmin || perms.includes('module_user_rbac') || perms.includes('module_master_data');

  const renderLinkButton = (
    id: NavSection,
    label: string,
    icon: React.ReactNode,
    nested = false
  ) => {
    const active = activeSection === id;
    return (
      <button
        key={id}
        type="button"
        title={label}
        onClick={() => onSelect(id)}
        className={`w-full flex items-center gap-2.5 text-[12.5px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-400 ${
          collapsed ? 'justify-center px-2 py-2.5' : nested ? 'pl-8 pr-3.5 py-2' : 'px-4 py-2.5'
        } ${
          active
            ? 'bg-[#1e282c] text-white font-semibold'
            : nested
            ? 'text-[#9aaeb7] hover:text-white hover:bg-[#1e282c]/70'
            : 'text-[#b8c7ce] hover:text-white hover:bg-[#1e282c]'
        }`}
      >
        <span className={active ? 'text-[#3c8dbc]' : 'text-[#8aa4af]'}>{icon}</span>
        {!collapsed && <span className="truncate">{label}</span>}
      </button>
    );
  };

  return (
    <aside
      className={`admin-sidebar hidden md:flex relative z-20 shrink-0 bg-[#222d32] text-[#b8c7ce] flex-col justify-between border-r border-[#1a2226] transition-[width] duration-200 no-print ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div className="flex-1 overflow-y-auto">
        {/* User Profile Header inside Dark Charcoal Sidebar */}
        <div
          className={`flex items-center gap-3 border-b border-white/[0.06] ${
            collapsed ? 'justify-center px-2 py-3.5' : 'px-4 py-3.5'
          }`}
        >
          <img
            src={logoData || '/assets/logo-sekolah.png'}
            alt={schoolName ? `Logo ${schoolName}` : 'Logo Sekolah'}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-full object-contain shrink-0 bg-white/10 p-0.5 border border-white/15"
          />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-white truncate">{user.name}</div>
              <div className="text-[11px] text-[#8aa4af] truncate">
                {ROLE_LABELS[user.role]}
              </div>
              <div className="text-[10.5px] font-mono text-[#6c8793] truncate">
                TA {activeYear}
              </div>
            </div>
          )}
        </div>

        {/* Section Strip */}
        {!collapsed && (
          <div className="bg-[#1a2226] text-[#6d8591] text-[10.5px] font-semibold tracking-wider px-4 py-2">
            MENU NAVIGASI
          </div>
        )}

        <nav aria-label="Menu Utama" className="py-1.5">
          {renderLinkButton(
            'dashboard',
            'Dashboard',
            <LayoutDashboard className="w-4 h-4 shrink-0" />
          )}

          {/* Billing Modules */}
          {billingItems.length === 1 &&
            renderLinkButton(billingItems[0].id, billingItems[0].label, billingItems[0].icon)}

          {billingItems.length > 1 && !collapsed && (
            <div>
              <button
                type="button"
                onClick={() => setBillingOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-[12.5px] text-[#b8c7ce] hover:text-white hover:bg-[#1e282c] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Wallet className="w-4 h-4 shrink-0 text-[#8aa4af]" />
                  <span className="truncate">Tagihan Siswa</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#3c8dbc]/25 text-sky-300 tabular-nums">
                    {billingItems.length}
                  </span>
                  {billingOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8aa4af]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#8aa4af]" />
                  )}
                </span>
              </button>
              {billingOpen && (
                <div className="bg-[#1c262b] py-1">
                  {billingItems.map((item) =>
                    renderLinkButton(item.id, item.label, item.icon, true)
                  )}
                </div>
              )}
            </div>
          )}

          {billingItems.length > 1 &&
            collapsed &&
            billingItems.map((item) => renderLinkButton(item.id, item.label, item.icon))}

          {/* Expenses */}
          {hasExpenseAccess &&
            renderLinkButton(
              'expenses',
              isAdmin ? 'Pengeluaran (Semua Pos)' : 'Pengeluaran Kas',
              <Receipt className="w-4 h-4 shrink-0" />
            )}

          {/* Import Excel */}
          {canImport &&
            renderLinkButton(
              'import',
              'Import Data Excel',
              <Upload className="w-4 h-4 shrink-0" />
            )}

          {/* Reports */}
          {reportItems.length === 1 &&
            renderLinkButton(reportItems[0].id, reportItems[0].label, reportItems[0].icon)}

          {reportItems.length > 1 && !collapsed && (
            <div>
              <button
                type="button"
                onClick={() => setReportsOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-[12.5px] text-[#b8c7ce] hover:text-white hover:bg-[#1e282c] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FileBarChart2 className="w-4 h-4 shrink-0 text-[#8aa4af]" />
                  <span className="truncate">Laporan Resmi</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#00a65a]/25 text-emerald-300 tabular-nums">
                    {reportItems.length}
                  </span>
                  {reportsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8aa4af]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#8aa4af]" />
                  )}
                </span>
              </button>
              {reportsOpen && (
                <div className="bg-[#1c262b] py-1">
                  {reportItems.map((item) =>
                    renderLinkButton(item.id, item.label, item.icon, true)
                  )}
                </div>
              )}
            </div>
          )}

          {reportItems.length > 1 &&
            collapsed &&
            reportItems.map((item) => renderLinkButton(item.id, item.label, item.icon))}

          {/* Admin & RBAC */}
          {canAdmin &&
            renderLinkButton(
              'admin',
              'Admin & Hak Akses',
              <ShieldCheck className="w-4 h-4 shrink-0" />
            )}

          {!collapsed && (
            <div className="bg-[#1a2226] text-[#6d8591] text-[10.5px] font-semibold tracking-wider px-4 py-2 mt-2">
              PENGATURAN AKUN
            </div>
          )}

          <button
            type="button"
            title="Tampilan & Warna"
            onClick={onOpenBackground}
            className={`w-full flex items-center gap-2.5 text-[12.5px] text-[#b8c7ce] hover:text-white hover:bg-[#1e282c] transition-colors cursor-pointer whitespace-nowrap ${
              collapsed ? 'justify-center px-2 py-2.5' : 'px-4 py-2.5'
            }`}
          >
            <Palette className="w-4 h-4 shrink-0 text-[#8aa4af]" />
            {!collapsed && <span className="truncate">Tampilan & Tema</span>}
          </button>

          <button
            type="button"
            title="Keluar"
            onClick={onLogout}
            className={`w-full flex items-center gap-2.5 text-[12.5px] text-[#b8c7ce] hover:text-rose-300 hover:bg-[#1e282c] transition-colors cursor-pointer whitespace-nowrap ${
              collapsed ? 'justify-center px-2 py-2.5' : 'px-4 py-2.5'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0 text-[#8aa4af]" />
            {!collapsed && <span className="truncate">Keluar</span>}
          </button>
        </nav>
      </div>

      {!collapsed && (
        <div className="p-3.5 bg-[#1a2226] border-t border-white/[0.06] text-[11px] text-[#8aa4af]">
          <div className="font-medium text-[#d8e3e8] truncate">
            {schoolName || 'SisKeu Musanga'}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-[#6d8591] truncate">
            {user.nipNiy}
          </div>
        </div>
      )}
    </aside>
  );
};
