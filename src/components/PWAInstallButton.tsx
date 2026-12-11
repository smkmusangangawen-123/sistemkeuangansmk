import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sheet' | 'login';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const showButton = isInstallable || isIOS || isAndroid || variant === 'sheet';
  if (!showButton) {
    return null;
  }

  const buttonNode =
    variant === 'sheet' ? (
      <button
        type="button"
        onClick={handleAction}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500/20 to-blue-600/20 border border-cyan-400/35 text-left active:scale-[0.99] transition cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">
              {isIOS ? 'Pasang di Layar Utama iPhone' : 'Pasang Aplikasi Android'}
            </div>
            <div className="text-[11px] text-cyan-200/80 truncate">
              {isInstallable
                ? 'Pasang langsung tanpa browser bar'
                : 'Buka sebagai aplikasi layar penuh'}
            </div>
          </div>
        </div>
        <Download className="w-4 h-4 text-cyan-300 shrink-0" />
      </button>
    ) : variant === 'login' ? (
      <button
        type="button"
        onClick={handleAction}
        className="w-full mt-2 py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-cyan-400/30 text-xs font-medium text-cyan-200 flex items-center justify-center gap-2 transition cursor-pointer"
      >
        <Smartphone className="w-4 h-4 text-cyan-300" />
        <span>{isIOS ? 'Pasang Aplikasi di iPhone' : 'Pasang Aplikasi Android'}</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleAction}
        aria-label="Pasang Aplikasi Android"
        title="Pasang Aplikasi ke Layar Utama"
        className="px-2.5 sm:px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>
    );

  return (
    <>
      {buttonNode}

      {showGuide && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#0f172a] border border-cyan-400/30 p-5 shadow-2xl text-slate-100">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                  <Smartphone className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">
                  {isIOS ? 'Pasang di iPhone / iPad' : 'Pasang Aplikasi Android'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Tutup panduan pasang aplikasi"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Buka halaman ini menggunakan browser <strong>Safari</strong>.
                </li>
                <li>
                  Ketuk ikon <strong>Bagikan (Share)</strong> di bilah bawah Safari.
                </li>
                <li>
                  Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong> lalu ketuk{' '}
                  <strong>Tambah</strong>.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Pastikan Anda membuka link melalui browser <strong>Google Chrome</strong> di HP Android (bukan browser bawaan WhatsApp).
                </li>
                <li>
                  Ketuk ikon titik tiga (<strong>⋮</strong>) di pojok kanan atas Chrome.
                </li>
                <li>
                  Pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Install app</strong>, lalu konfirmasi <strong>Install</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-[60] flex items-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Mode Offline — Menampilkan data tersimpan</span>
    </div>
  );
};
