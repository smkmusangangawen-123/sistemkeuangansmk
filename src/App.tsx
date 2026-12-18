import { useEffect, useState } from 'react';
import { LogOut, Menu, Palette } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AndroidNavigation } from './components/AndroidNavigation';
import {
  BackgroundSettingsModal,
  resolveDashboardBackgroundStyle,
} from './components/BackgroundSettingsModal';
import { DashboardView } from './components/DashboardView';
import { ExpensesView } from './components/ExpensesView';
import { ImportView } from './components/ImportView';
import { LoginView } from './components/LoginView';
import { PengembanganView } from './components/PengembanganView';
import { PpdbView } from './components/PpdbView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ReportsView } from './components/ReportsView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { SppView } from './components/SppView';
import { apiRequest, setAuthToken } from './lib/api';
import {
  ROLE_LABELS,
  type AcademicYear,
  type DashboardBackgroundConfig,
  type Major,
  type SchoolClass,
  type SchoolProfile,
  type UserAccount,
} from './types/finance';

interface MetaResponse {
  academicYears: AcademicYear[];
  majors: Major[];
  classes: SchoolClass[];
  schoolProfile: SchoolProfile;
}

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  ppdb: 'PPDB & Seragam',
  spp_1: 'SPP Kampus 1',
  spp_2: 'SPP Kampus 2',
  pengembangan: 'Dana Pengembangan',
  expenses: 'Pengeluaran & Bukti Kas',
  import: 'Import Data Excel',
  report_ppdb: 'Laporan PPDB',
  report_spp_1: 'Laporan SPP Kampus 1',
  report_spp_2: 'Laporan SPP Kampus 2',
  report_pengembangan: 'Laporan Pengembangan',
  reports: 'Laporan Terpadu',
  admin: 'Admin & Hak Akses',
};

export default function App() {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [showBgModal, setShowBgModal] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [previewBg, setPreviewBg] = useState<DashboardBackgroundConfig | null | undefined>(
    undefined
  );

  async function loadMeta() {
    const res = await apiRequest<MetaResponse>('/api/meta');
    setMeta(res);
  }

  useEffect(() => {
    if (user) {
      loadMeta().catch(() => {});
    }
  }, [user]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setMeta(null);
    setShowBgModal(false);
    setPreviewBg(undefined);
    setActiveSection('dashboard');
  }

  if (!user) {
    return (
      <LoginView
        onLoginSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          setShowBgModal(false);
          setPreviewBg(undefined);
          setActiveSection('dashboard');
        }}
      />
    );
  }

  const activeYear = meta?.academicYears.find((y) => y.isActive)?.name || '2026/2027';
  const activeBgConfig = previewBg !== undefined ? previewBg : user.dashboardBackground;
  const isAdminClassic = !activeBgConfig;
  const effectiveBg = isAdminClassic
    ? {
        containerBackground: '#ecf0f5',
        showOrbs: false,
        imageUrl: null,
        overlayOpacity: 0,
        isLight: true,
      }
    : resolveDashboardBackgroundStyle(activeBgConfig);

  const logoSrc = meta?.schoolProfile.logoData || '/assets/logo-sekolah.png';
  const schoolName = meta?.schoolProfile.schoolName || '';

  return (
    <div
      data-theme={effectiveBg.isLight ? 'light' : 'dark'}
      className={`min-h-screen flex flex-col relative overflow-x-hidden transition-[background,color] duration-300 ${
        effectiveBg.isLight ? 'text-slate-800' : 'text-slate-100'
      }`}
      style={{ background: effectiveBg.containerBackground }}
    >
      {/* Custom Background Image + Dimmer Overlay (when user picks custom image) */}
      {effectiveBg.imageUrl && (
        <>
          <div
            className="fixed inset-0 z-0 bg-cover bg-center pointer-events-none no-print"
            style={{ backgroundImage: `url(${JSON.stringify(effectiveBg.imageUrl)})` }}
            aria-hidden="true"
          />
          <div
            className="fixed inset-0 z-0 pointer-events-none no-print transition-colors duration-200"
            style={{ backgroundColor: `rgba(9, 14, 26, ${effectiveBg.overlayOpacity})` }}
            aria-hidden="true"
          />
        </>
      )}

      {/* Subtle Ambient Background Orbs when user selects dark/soft presets */}
      {effectiveBg.showOrbs && (
        <div
          className={`fixed inset-0 z-0 overflow-hidden pointer-events-none no-print ${
            effectiveBg.isLight ? 'opacity-45' : 'opacity-35'
          }`}
          aria-hidden="true"
        >
          <div
            className="orb-float-1 absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full blur-[100px]"
            style={{
              background: effectiveBg.isLight
                ? 'linear-gradient(135deg, #93c5fd, #c4b5fd)'
                : 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
            }}
          />
          <div
            className="orb-float-2 absolute -bottom-28 -right-24 w-[380px] h-[380px] rounded-full blur-[100px]"
            style={{
              background: effectiveBg.isLight
                ? 'linear-gradient(135deg, #6ee7b7, #67e8f9)'
                : 'linear-gradient(135deg, #10b981, #06b6d4)',
            }}
          />
          <div
            className="orb-float-3 absolute top-[45%] left-[55%] w-[260px] h-[260px] rounded-full opacity-60 blur-[100px]"
            style={{
              background: effectiveBg.isLight
                ? 'linear-gradient(135deg, #fda4af, #fdba74)'
                : 'linear-gradient(135deg, #f43f5e, #fb923c)',
            }}
          />
        </div>
      )}

      {/* Full-Width Admin Header Bar (matching reference steel-blue header) */}
      <header className="admin-header sticky top-0 z-30 flex items-stretch h-13 bg-[#3c8dbc] text-white shadow-xs no-print">
        {/* Desktop Brand Block aligned with Sidebar width */}
        <div
          className={`hidden md:flex items-center gap-2.5 px-4 bg-[#367fa9] shrink-0 transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-16 justify-center px-2' : 'w-64'
          }`}
        >
          <img
            src={logoSrc}
            alt="Logo SisKeu Musanga"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-full object-contain shrink-0 bg-white/95 p-0.5"
          />
          {!sidebarCollapsed && (
            <span className="text-[15px] font-bold tracking-tight text-white whitespace-nowrap truncate">
              SisKeu Musanga
            </span>
          )}
        </div>

        {/* Main Header Bar */}
        <div className="flex-1 px-3.5 md:px-5 flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            {/* Desktop Sidebar Collapse Toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Perluas Menu Samping' : 'Perkecil Menu Samping'}
              title={sidebarCollapsed ? 'Perluas Menu' : 'Perkecil Menu'}
              className="hidden md:flex p-2 rounded-md text-white hover:bg-[#367fa9] transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Mobile Logo + Active Title */}
            <img
              src={logoSrc}
              alt="Logo SisKeu Musanga"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-contain shrink-0 md:hidden bg-white/95 p-0.5"
            />
            <div className="min-w-0 md:hidden">
              <div className="text-sm font-bold text-white whitespace-nowrap truncate">
                {SECTION_TITLES[activeSection]}
              </div>
              <div className="text-[10.5px] text-white/80 truncate">
                {schoolName || 'SisKeu Musanga'} · {ROLE_LABELS[user.role]}
              </div>
            </div>

            {/* Desktop Section Breadcrumb */}
            <div className="hidden md:flex items-center gap-2 text-xs text-white/90 whitespace-nowrap truncate">
              <span className="font-medium text-white">{SECTION_TITLES[activeSection]}</span>
              <span aria-hidden="true" className="text-white/50">
                ·
              </span>
              <span className="text-white/80">TA {activeYear}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => setShowBgModal(true)}
              aria-label="Ubah Background Dashboard"
              title="Ubah warna atau gambar tampilan"
              className="px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-white/10 hover:bg-white/20 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tampilan</span>
            </button>

            <div className="hidden lg:flex items-center gap-2 px-2.5 py-1 rounded-md bg-white/10 text-xs text-white whitespace-nowrap shrink-0">
              <span className="font-semibold truncate max-w-[140px]">{user.name}</span>
              <span aria-hidden="true" className="text-white/50">
                -
              </span>
              <span className="text-white/85">{ROLE_LABELS[user.role]}</span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar"
              className="px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-[#367fa9] hover:bg-[#2c6a8e] rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Body Split: Dark Charcoal Sidebar + Light Workspace */}
      <div className="relative z-10 flex-1 flex min-w-0">
        <Sidebar
          user={user}
          schoolName={schoolName}
          logoData={logoSrc}
          activeYear={activeYear}
          activeSection={activeSection}
          collapsed={sidebarCollapsed}
          onSelect={(sec) => setActiveSection(sec)}
          onOpenBackground={() => setShowBgModal(true)}
          onLogout={handleLogout}
        />

        <main className="flex-1 p-3.5 pb-24 md:p-6 md:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {activeSection === 'dashboard' && (
            <DashboardView
              user={user}
              onNavigate={(sec) => setActiveSection(sec)}
            />
          )}
          {activeSection === 'ppdb' && (
            <PpdbView isAdmin={user.role === 'super_admin'} />
          )}
          {activeSection === 'spp_1' && (
            <SppView campus={1} classes={meta?.classes || []} isAdmin={user.role === 'super_admin'} />
          )}
          {activeSection === 'spp_2' && (
            <SppView campus={2} classes={meta?.classes || []} isAdmin={user.role === 'super_admin'} />
          )}
          {activeSection === 'pengembangan' && (
            <PengembanganView classes={meta?.classes || []} isAdmin={user.role === 'super_admin'} />
          )}
          {activeSection === 'expenses' && <ExpensesView user={user} />}
          {activeSection === 'import' && <ImportView user={user} onRefreshMeta={loadMeta} />}
          {activeSection === 'report_ppdb' && (
            <ReportsView
              key="report_ppdb"
              scope="ppdb"
              user={user}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
            />
          )}
          {activeSection === 'report_spp_1' && (
            <ReportsView
              key="report_spp_1"
              scope="spp_1"
              user={user}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
            />
          )}
          {activeSection === 'report_spp_2' && (
            <ReportsView
              key="report_spp_2"
              scope="spp_2"
              user={user}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
            />
          )}
          {activeSection === 'report_pengembangan' && (
            <ReportsView
              key="report_pengembangan"
              scope="pengembangan"
              user={user}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
            />
          )}
          {activeSection === 'reports' && (
            <ReportsView
              key="reports"
              scope="terpadu"
              user={user}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
            />
          )}
          {activeSection === 'admin' && (
            <AdminView
              currentUser={user}
              academicYears={meta?.academicYears || []}
              majors={meta?.majors || []}
              classes={meta?.classes || []}
              onRefreshMeta={loadMeta}
            />
          )}
        </main>
      </div>

      <AndroidNavigation
        user={user}
        schoolName={schoolName}
        logoData={logoSrc}
        activeYear={activeYear}
        activeSection={activeSection}
        onSelect={(sec) => setActiveSection(sec)}
        onOpenBackground={() => setShowBgModal(true)}
        onLogout={handleLogout}
      />

      <OfflineIndicator />

      {showBgModal && (
        <BackgroundSettingsModal
          user={user}
          initialConfig={user.dashboardBackground}
          onPreviewChange={(draft) => setPreviewBg(draft)}
          onSaved={(saved) => {
            setUser((prev) => (prev ? { ...prev, dashboardBackground: saved } : prev));
            setPreviewBg(undefined);
            setShowBgModal(false);
          }}
          onClose={() => {
            setPreviewBg(undefined);
            setShowBgModal(false);
          }}
        />
      )}
    </div>
  );
}
