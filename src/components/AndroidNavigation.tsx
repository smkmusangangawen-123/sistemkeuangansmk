import React, { useState } from 'react';
import {
  BarChart3,
  Building,
  ChevronRight,
  FileBarChart2,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { ROLE_LABELS, type UserAccount } from '../types/finance';
import {
  buildAndroidBottomTabs,
  getAccessibleNavItems,
  type NavSection,
} from '../utils/mobileNav';
import { PWAInstallButton } from './PWAInstallButton';

interface AndroidNavigationProps {
  user: UserAccount;
  schoolName: string;
  logoData?: string | null;
  activeYear: string;
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  onOpenBackground: () => void;
  onLogout: () => void;
}

function getSectionIcon(id: NavSection, className = 'w-5 h-5 shrink-0'): React.ReactNode {
  switch (id) {
    case 'dashboard':
      return <LayoutDashboard className={className} />;
    case 'ppdb':
      return <GraduationCap className={className} />;
    case 'spp_1':
    case 'spp_2':
      return <Building className={className} />;
    case 'pengembangan':
      return <Wallet className={className} />;
    case 'expenses':
      return <Receipt className={className} />;
    case 'import':
      return <Upload className={className} />;
    case 'report_ppdb':
    case 'report_spp_1':
    case 'report_spp_2':
    case 'report_pengembangan':
      return <FileBarChart2 className={className} />;
    case 'reports':
      return <BarChart3 className={className} />;
    case 'admin':
      return <ShieldCheck className={className} />;
  }
}

export const AndroidNavigation: React.FC<AndroidNavigationProps> = ({
  user,
  schoolName,
  logoData,
  activeYear,
  activeSection,
  onSelect,
  onOpenBackground,
  onLogout,
}) => {
  const [openSheet, setOpenSheet] = useState<'tagihan' | 'laporan' | 'menu' | null>(null);

  const visibleItems = getAccessibleNavItems(user);
  const tabs = buildAndroidBottomTabs(user, activeSection, openSheet);

  const billingItems = visibleItems.filter(
    (item) => item.category === 'tagihan' && item.id !== 'expenses'
  );
  const reportItems = visibleItems.filter((item) => item.category === 'laporan');
  const systemItems = visibleItems.filter((item) => item.category === 'sistem');

  const navigateAndClose = (section: NavSection) => {
    onSelect(section);
    setOpenSheet(null);
  };

  const renderTabIcon = (id: 'home' | 'billing' | 'expenses' | 'reports' | 'menu') => {
    switch (id) {
      case 'home':
        return <LayoutDashboard className="w-5 h-5" />;
      case 'billing':
        return <Wallet className="w-5 h-5" />;
      case 'expenses':
        return <Receipt className="w-5 h-5" />;
      case 'reports':
        return <FileBarChart2 className="w-5 h-5" />;
      case 'menu':
        return <Menu className="w-5 h-5" />;
    }
  };

  const renderMenuItemButton = (item: (typeof visibleItems)[number]) => {
    const isActive = activeSection === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => navigateAndClose(item.id)}
        className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl border text-left transition active:scale-[0.99] cursor-pointer ${
          isActive
            ? 'btn-gradient border-transparent text-white shadow-md'
            : 'android-item-card border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-slate-100'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isActive
                ? 'bg-white/20 text-white'
                : 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/20'
            }`}
          >
            {getSectionIcon(item.id)}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{item.label}</div>
            <div
              className={`text-[11px] truncate ${
                isActive ? 'text-white/85' : 'text-slate-400'
              }`}
            >
              {item.description}
            </div>
          </div>
        </div>
        <ChevronRight
          className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`}
        />
      </button>
    );
  };

  return (
    <>
      {/* Android Bottom Sheet Drawer / Quick Menu */}
      {openSheet !== null && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/65 backdrop-blur-xs no-print"
          onClick={() => setOpenSheet(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              openSheet === 'tagihan'
                ? 'Menu Tagihan & Pembayaran'
                : openSheet === 'laporan'
                ? 'Menu Laporan Resmi'
                : 'Menu Aplikasi Android'
            }
            onClick={(e) => e.stopPropagation()}
            className="android-sheet-surface w-full max-h-[84dvh] flex flex-col rounded-t-3xl bg-[#0b1324] border-t border-white/15 shadow-2xl overflow-hidden"
          >
            {/* Drag Handle & Sheet Header */}
            <div className="pt-2.5 pb-3 px-5 border-b border-white/10 shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-3" />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    {openSheet === 'tagihan'
                      ? 'Pembayaran & Tagihan'
                      : openSheet === 'laporan'
                      ? 'Laporan Keuangan Resmi'
                      : schoolName || 'Menu SisKeu Musanga'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {openSheet === 'tagihan'
                      ? 'Pilih modul tagihan siswa'
                      : openSheet === 'laporan'
                      ? 'Pilih pos laporan PDF, Excel & Word'
                      : `${ROLE_LABELS[user.role]} · TA ${activeYear}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenSheet(null)}
                  aria-label="Tutup Menu"
                  className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Sheet Content */}
            <div className="overflow-y-auto px-4 py-4 space-y-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {openSheet === 'tagihan' && (
                <div className="space-y-2.5">
                  {billingItems.map((item) => renderMenuItemButton(item))}
                </div>
              )}

              {openSheet === 'laporan' && (
                <div className="space-y-2.5">
                  {reportItems.map((item) => renderMenuItemButton(item))}
                </div>
              )}

              {openSheet === 'menu' && (
                <>
                  {/* Android Account Profile Card */}
                  <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.05] border border-white/10">
                    {logoData ? (
                      <img
                        src={logoData}
                        alt={schoolName ? `Logo ${schoolName}` : 'Logo Sekolah'}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-contain shrink-0 bg-slate-900/70 border border-cyan-400/25 p-0.5"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#3b82f6] to-[#8b5cf6] flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-5 h-5 text-white" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-white truncate">{user.name}</div>
                      <div className="text-xs text-cyan-300 truncate">{ROLE_LABELS[user.role]}</div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {user.nipNiy}
                      </div>
                    </div>
                  </div>

                  {/* Install Android PWA Banner */}
                  <PWAInstallButton variant="sheet" />

                  {/* Ringkasan & Tagihan */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                      Pembayaran & Keuangan
                    </div>
                    <div className="space-y-2">
                      {visibleItems
                        .filter((i) => i.category === 'utama' || i.category === 'tagihan')
                        .map((item) => renderMenuItemButton(item))}
                    </div>
                  </div>

                  {/* Laporan */}
                  {reportItems.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                        Laporan Resmi
                      </div>
                      <div className="space-y-2">
                        {reportItems.map((item) => renderMenuItemButton(item))}
                      </div>
                    </div>
                  )}

                  {/* Data & Pengaturan */}
                  {systemItems.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                        Data & Pengaturan
                      </div>
                      <div className="space-y-2">
                        {systemItems.map((item) => renderMenuItemButton(item))}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenSheet(null);
                        onOpenBackground();
                      }}
                      className="flex items-center justify-center gap-2 py-3 px-3 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/25 text-cyan-200 text-xs font-semibold cursor-pointer"
                    >
                      <Palette className="w-4 h-4" />
                      <span>Tampilan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenSheet(null);
                        onLogout();
                      }}
                      className="flex items-center justify-center gap-2 py-3 px-3 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 text-xs font-semibold cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed Android Material Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Android"
        className="android-bottom-nav md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0b1324]/92 backdrop-blur-xl border-t border-white/12 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] no-print"
      >
        <div
          className="grid gap-1 max-w-md mx-auto"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.action.kind === 'navigate') {
                  navigateAndClose(tab.action.target);
                } else {
                  const targetSheet = tab.action.sheet;
                  setOpenSheet((prev) => (prev === targetSheet ? null : targetSheet));
                }
              }}
              aria-current={tab.active ? 'page' : undefined}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl min-h-[50px] cursor-pointer transition-colors"
            >
              <span
                className={`px-3.5 py-1 rounded-2xl transition-colors ${
                  tab.active
                    ? 'bg-cyan-500/22 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {renderTabIcon(tab.id)}
              </span>
              <span
                className={`text-[10.5px] leading-tight truncate max-w-full px-1 ${
                  tab.active ? 'font-semibold text-cyan-300' : 'font-medium text-slate-400'
                }`}
              >
                {tab.label}
              </span>
            </button>
          ))}
        </div>
      </nav>
    </>
  );
};
