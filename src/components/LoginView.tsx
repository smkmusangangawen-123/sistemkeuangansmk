import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, Shield, User } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { UserAccount } from '../types/finance';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  onLoginSuccess: (user: UserAccount) => void;
}

const BASE_CORD_HEIGHT = 82;
const PULL_THRESHOLD = 38;
const MAX_PULL_DISTANCE = 85;
const SCHOOL_LOGO_SRC = '/assets/logo-sekolah.png';

function playSwitchSound(turnOn: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(turnOn ? 520 : 340, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(turnOn ? 880 : 180, ctx.currentTime + 0.045);

    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  } catch {
    // Abaikan jika browser memblokir autoplay audio
  }
}

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess }) => {
  const [isLampOn, setIsLampOn] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [cordHeight, setCordHeight] = useState(BASE_CORD_HEIGHT);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [schoolHeader, setSchoolHeader] = useState<{
    schoolName: string;
    foundationName: string;
    city: string;
    logoData: string | null;
  } | null>(null);

  const lampContainerRef = useRef<HTMLElement | null>(null);
  const pullCordRef = useRef<HTMLDivElement | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef({
    isPointerDown: false,
    startY: 0,
    currentPull: 0,
    hasTriggeredThisPull: false,
  });

  useEffect(() => {
    fetch('/api/public/school')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSchoolHeader(d);
      })
      .catch(() => {});
  }, []);

  // Cegah fitur pull-to-refresh bawaan browser HP saat menarik tali lampu ke bawah
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverscroll = html.style.overscrollBehaviorY;
    const prevBodyOverscroll = body.style.overscrollBehaviorY;
    html.style.overscrollBehaviorY = 'none';
    body.style.overscrollBehaviorY = 'none';

    const lampEl = lampContainerRef.current;
    const cordEl = pullCordRef.current;

    const preventCordTouchMove = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };

    const preventWindowTouchMoveWhileDragging = (e: TouchEvent) => {
      if (dragStateRef.current.isPointerDown && e.cancelable) {
        e.preventDefault();
      }
    };

    lampEl?.addEventListener('touchmove', preventCordTouchMove, { passive: false });
    cordEl?.addEventListener('touchmove', preventCordTouchMove, { passive: false });
    window.addEventListener('touchmove', preventWindowTouchMoveWhileDragging, { passive: false });

    return () => {
      html.style.overscrollBehaviorY = prevHtmlOverscroll;
      body.style.overscrollBehaviorY = prevBodyOverscroll;
      lampEl?.removeEventListener('touchmove', preventCordTouchMove);
      cordEl?.removeEventListener('touchmove', preventCordTouchMove);
      window.removeEventListener('touchmove', preventWindowTouchMoveWhileDragging);
    };
  }, []);

  function toggleLamp() {
    setIsLampOn((prev) => {
      const next = !prev;
      playSwitchSound(next);
      if (next) {
        setTimeout(() => {
          usernameInputRef.current?.focus();
        }, 450);
      } else if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return next;
    });
  }

  function triggerBounceToggle() {
    setCordHeight(BASE_CORD_HEIGHT + 28);
    toggleLamp();
    setTimeout(() => {
      setCordHeight(BASE_CORD_HEIGHT);
    }, 150);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    dragStateRef.current = {
      isPointerDown: true,
      startY: e.clientY,
      currentPull: 0,
      hasTriggeredThisPull: false,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const state = dragStateRef.current;
    if (!state.isPointerDown) return;

    const deltaY = e.clientY - state.startY;
    if (deltaY > 0) {
      const dampedPull = MAX_PULL_DISTANCE * (1 - Math.exp(-deltaY / 75));
      state.currentPull = dampedPull;
      setCordHeight(BASE_CORD_HEIGHT + dampedPull);

      if (deltaY >= PULL_THRESHOLD && !state.hasTriggeredThisPull) {
        state.hasTriggeredThisPull = true;
        toggleLamp();
      }
    } else {
      state.currentPull = 0;
      setCordHeight(BASE_CORD_HEIGHT);
    }
  }

  function handlePointerRelease(e: React.PointerEvent<HTMLDivElement>) {
    const state = dragStateRef.current;
    if (!state.isPointerDown) return;

    state.isPointerDown = false;
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (state.currentPull < 8 && !state.hasTriggeredThisPull) {
      triggerBounceToggle();
    } else {
      setCordHeight(BASE_CORD_HEIGHT);
    }

    state.currentPull = 0;
  }

  function handleCordKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerBounceToggle();
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isLampOn) return;

    setError('');
    if (!username.trim() || !password.trim()) {
      setError('Harap isi Username dan Password terlebih dahulu.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserAccount }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  }

  const displaySchoolName = schoolHeader?.schoolName?.trim() || '';
  const loginLogoSrc = schoolHeader?.logoData || SCHOOL_LOGO_SRC;

  return (
    <div className={`lamp-scene ${isLampOn ? 'lamp-on' : ''}`}>
      {/* Efek Pendaran Latar Belakang */}
      <div className="lamp-ambient-glow" aria-hidden="true" />

      {/* Kontainer Utama */}
      <main className="my-auto w-full max-w-5xl px-4 py-4 md:px-6 md:py-8 flex flex-col md:flex-row items-center justify-center gap-3 md:gap-16 relative z-10">
        {/* Bagian Kiri: Lampu Interaktif */}
        <section ref={lampContainerRef} className="lamp-container" aria-label="Lampu Interaktif">
          <div className="light-cone" />
          <div className="lamp-shade" />
          <div className="lamp-bulb" />

          <div
            ref={pullCordRef}
            id="pullCord"
            className={`cord-wrapper ${isDragging ? 'is-dragging' : ''}`}
            role="button"
            tabIndex={0}
            aria-pressed={isLampOn}
            aria-label="Tarik tali lampu ke bawah untuk menyalakan atau mematikan lampu"
            title="Tarik ke bawah atau ketuk tali lampu"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onKeyDown={handleCordKeyDown}
          >
            <div className="cord-line" style={{ height: `${cordHeight}px` }} />
            <div className="cord-handle" />
            <div className="pull-hint">Tarik tali ke bawah ↓</div>
          </div>

          <div className="lamp-stand" />
          <div className="lamp-base" />
        </section>

        {/* Bagian Kanan: Form Login (Tersembunyi saat lampu mati) */}
        <section
          id="loginCard"
          className="lamp-login-card"
          aria-hidden={!isLampOn}
        >
          <div className="text-center mb-4 md:mb-6">
            <div className="w-14 h-14 md:w-20 md:h-20 mx-auto mb-2 md:mb-3 rounded-full flex items-center justify-center bg-slate-900/60 border border-cyan-400/25 p-1 shadow-[0_0_24px_rgba(34,211,238,0.22)]">
              {!imgFailed ? (
                <img
                  src={loginLogoSrc}
                  alt={displaySchoolName ? `Logo ${displaySchoolName}` : 'Logo Sekolah'}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-contain rounded-full"
                />
              ) : (
                <Shield className="w-7 h-7 md:w-9 md:h-9 text-cyan-300" />
              )}
            </div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
              {displaySchoolName || 'SisKeu Musanga'}
            </h1>
            <p className="text-[11px] sm:text-xs text-cyan-300/85 mt-0.5 sm:mt-1">
              Sistem Informasi Keuangan &amp; Tagihan Siswa
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3 md:space-y-4" noValidate>
            <div className="lamp-input-group">
              <input
                ref={usernameInputRef}
                id="login-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="lamp-form-input"
                placeholder="Username atau Email"
                autoComplete="username"
                tabIndex={isLampOn ? 0 : -1}
                required
              />
              <span className="lamp-input-icon">
                <User className="w-4 h-4" />
              </span>
            </div>

            <div className="lamp-input-group">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="lamp-form-input"
                placeholder="Kata Sandi"
                autoComplete="current-password"
                tabIndex={isLampOn ? 0 : -1}
                required
              />
              <span className="lamp-input-icon">
                <Lock className="w-4 h-4" />
              </span>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                tabIndex={isLampOn ? 0 : -1}
                aria-label={showPassword ? 'Sembunyikan Kata Sandi' : 'Tampilkan Kata Sandi'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-cyan-300 p-1 transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              tabIndex={isLampOn ? 0 : -1}
              className="lamp-btn-signin flex items-center justify-center gap-2 disabled:opacity-70"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memproses...</span>
                </>
              ) : (
                <span>Masuk ke Sistem</span>
              )}
            </button>

            <PWAInstallButton variant="login" />
          </form>
        </section>
      </main>
    </div>
  );
};
