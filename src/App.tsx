import { useEffect, useState } from 'react';
import { LogOut, Palette } from 'lucide-react';
import { AdminView } from './components/AdminView';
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
  dashboard: 'Ringkasan Keuangan',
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
  const effectiveBg = resolveDashboardBackgroundStyle(
    previewBg !== undefined ? previewBg : user.dashboardBackground
  );

  return (
    <div
      data-theme={effectiveBg.isLight ? 'light' : 'dark'}
      className={`min-h-screen flex flex-col md:flex-row relative overflow-x-hidden transition-[background,color] duration-500 ${
        effectiveBg.isLight ? 'text-slate-800' : 'text-slate-100'
      }`}
      style={{ background: effectiveBg.containerBackground }}
    >
      {/* Custom Background Image + Dimmer Overlay (per-user dashboard preference) */}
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

      {/* Subtle Ambient Background Orbs matching theme brightness */}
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

      <Sidebar
        user={user}
        schoolName={meta?.schoolProfile.schoolName || ''}
        logoData={meta?.schoolProfile.logoData || '/assets/logo-sekolah.png'}
        activeSection={activeSection}
        onSelect={(sec) => setActiveSection(sec)}
      />

      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: 3 clean single-line zones */}
        <header className="bg-white/[0.04] backdrop-blur-xl border-b border-white/10 px-6 py-3.5 flex items-center justify-between gap-8 no-print">
          <div className="text-sm font-semibold text-white whitespace-nowrap truncate">
            SisKeu Musanga / {SECTION_TITLES[activeSection]}
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 whitespace-nowrap shrink-0">
            <span>TA {activeYear}</span>
            <span aria-hidden="true">·</span>
            <span>{ROLE_LABELS[user.role]}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowBgModal(true)}
              aria-label="Ubah Background Dashboard"
              title="Ubah warna atau gambar background dashboard"
              className="px-3 py-1.5 text-xs font-medium text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/25 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5" />
              Tampilan
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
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
          {activeSection === 'import' && <ImportView user={user} />}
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
