import React from 'react';
import {
  BarChart3,
  Building,
  FileBarChart2,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { ROLE_LABELS, type UserAccount } from '../types/finance';
import { getAllowedExpenseScopes } from '../utils/financeRules';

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

interface SidebarProps {
  user: UserAccount;
  schoolName: string;
  logoData?: string | null;
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  schoolName,
  logoData,
  activeSection,
  onSelect,
}) => {
  const perms = user.effectivePermissions;
  const isAdmin = user.role === 'super_admin';
  const hasExpenseAccess = getAllowedExpenseScopes(user.role, perms).length > 0;

  const navItems: {
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }[] = [
    {
      id: 'dashboard',
      label: 'Ringkasan Keuangan',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
      visible: true,
    },
    {
      id: 'ppdb',
      label: 'PPDB & Seragam',
      icon: <GraduationCap className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'report_ppdb',
      label: 'Laporan PPDB',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_ppdb'),
    },
    {
      id: 'spp_1',
      label: 'SPP Kampus 1',
      icon: <Building className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'report_spp_1',
      label: 'Laporan SPP Kampus 1',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_1'),
    },
    {
      id: 'spp_2',
      label: 'SPP Kampus 2',
      icon: <Building className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'report_spp_2',
      label: 'Laporan SPP Kampus 2',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_spp_campus_2'),
    },
    {
      id: 'pengembangan',
      label: 'Dana Pengembangan',
      icon: <Wallet className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
    {
      id: 'report_pengembangan',
      label: 'Laporan Pengembangan',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_pengembangan'),
    },
    {
      id: 'expenses',
      label: isAdmin ? 'Pengeluaran (Semua Pos)' : 'Pengeluaran',
      icon: <Receipt className="w-4 h-4 shrink-0" />,
      visible: hasExpenseAccess,
    },
    {
      id: 'import',
      label: 'Import Data Excel',
      icon: <Upload className="w-4 h-4 shrink-0" />,
      visible:
        isAdmin ||
        perms.includes('module_import') ||
        perms.includes('module_ppdb') ||
        perms.includes('module_spp_campus_1') ||
        perms.includes('module_spp_campus_2') ||
        perms.includes('module_pengembangan'),
    },
    {
      id: 'reports',
      label: 'Laporan Terpadu',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_reports'),
    },
    {
      id: 'admin',
      label: 'Admin & Hak Akses',
      icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
      visible: isAdmin || perms.includes('module_user_rbac') || perms.includes('module_master_data'),
    },
  ];

  return (
    <aside className="relative z-10 w-full md:w-64 shrink-0 bg-white/[0.04] backdrop-blur-xl border-b md:border-b-0 md:border-r border-white/10 flex flex-col justify-between no-print">
      <div className="p-4">
        <div className="px-2 py-2.5 mb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 text-white font-semibold text-sm truncate">
            {logoData ? (
              <img
                src={logoData}
                alt={schoolName ? `Logo ${schoolName}` : 'Logo Sekolah'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-contain shrink-0 bg-slate-900/60 border border-cyan-400/25 p-0.5"
              />
            ) : (
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#3b82f6] to-[#8b5cf6] flex items-center justify-center shrink-0 shadow-[0_6px_14px_rgba(59,130,246,0.35)]">
                <FileSpreadsheet className="w-4 h-4 text-white" />
              </div>
            )}
            <span className="truncate">{schoolName || 'SisKeu Musanga'}</span>
          </div>
          <p className="text-xs text-slate-300 mt-1.5 truncate">{ROLE_LABELS[user.role]}</p>
        </div>

        <nav aria-label="Menu Utama" className="flex md:flex-col gap-1.5 overflow-x-auto pb-1 md:pb-0">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 text-left cursor-pointer ${
                    active
                      ? 'btn-gradient text-white'
                      : 'text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors duration-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>
      </div>

      <div className="hidden md:block p-4 border-t border-white/10 text-xs text-slate-400">
        <div className="font-medium text-slate-100 truncate">{user.name}</div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-300 truncate">{user.nipNiy}</div>
      </div>
    </aside>
  );
};
