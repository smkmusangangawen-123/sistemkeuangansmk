import React, { useState } from 'react';
import { Check, Image as ImageIcon, Loader2, Palette, RotateCcw, Sparkles, Sun, Moon, Upload, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ROLE_LABELS, type DashboardBackgroundConfig, type UserAccount } from '../types/finance';
import {
  BACKGROUND_PRESETS,
  DARK_QUICK_COLORS,
  SOFT_LIGHT_QUICK_COLORS,
  isLightHexColor,
  resolveDashboardBackgroundStyle,
  type BackgroundPreset,
} from '../utils/backgroundTheme';

export { BACKGROUND_PRESETS, resolveDashboardBackgroundStyle, type BackgroundPreset };

interface BackgroundSettingsModalProps {
  user: UserAccount;
  initialConfig: DashboardBackgroundConfig | null | undefined;
  onPreviewChange: (draft: DashboardBackgroundConfig | null) => void;
  onSaved: (saved: DashboardBackgroundConfig | null) => void;
  onClose: () => void;
}

export const BackgroundSettingsModal: React.FC<BackgroundSettingsModalProps> = ({
  user,
  initialConfig,
  onPreviewChange,
  onSaved,
  onClose,
}) => {
  const startConfig: DashboardBackgroundConfig = initialConfig || {
    mode: 'preset',
    presetId: 'midnight-slate',
    solidColor: '#0f172a',
    imageData: '',
    overlayOpacity: 55,
    showOrbs: true,
  };

  const [mode, setMode] = useState<'preset' | 'solid' | 'image'>(startConfig.mode || 'preset');
  const [presetId, setPresetId] = useState(startConfig.presetId || 'midnight-slate');
  const [solidColor, setSolidColor] = useState(startConfig.solidColor || '#0f172a');
  const [imageData, setImageData] = useState(startConfig.imageData || '');
  const [overlayOpacity, setOverlayOpacity] = useState<number>(startConfig.overlayOpacity ?? 55);
  const [showOrbs, setShowOrbs] = useState<boolean>(startConfig.showOrbs !== false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function emitPreview(patch: Partial<DashboardBackgroundConfig>) {
    const nextMode = patch.mode ?? mode;
    const next: DashboardBackgroundConfig = {
      mode: nextMode,
      presetId: patch.presetId ?? presetId,
      solidColor: patch.solidColor ?? solidColor,
      imageData: patch.imageData !== undefined ? patch.imageData : imageData,
      overlayOpacity: patch.overlayOpacity ?? overlayOpacity,
      showOrbs: patch.showOrbs ?? showOrbs,
    };
    onPreviewChange(next);
  }

  function handleSelectPreset(p: BackgroundPreset) {
    setMode('preset');
    setPresetId(p.id);
    setShowOrbs(p.showOrbs);
    setError('');
    emitPreview({ mode: 'preset', presetId: p.id, showOrbs: p.showOrbs });
  }

  function handleImageUpload(file: File | undefined) {
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      setError('Ukuran gambar maksimal 2,5 MB agar cepat dimuat.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMode('image');
        setImageData(reader.result);
        emitPreview({ mode: 'image', imageData: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSave() {
    setError('');
    if (mode === 'image' && !imageData.trim()) {
      setError('Silakan unggah gambar atau masukkan URL gambar terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const payload: DashboardBackgroundConfig = {
        mode,
        presetId,
        solidColor,
        imageData: mode === 'image' ? imageData.trim() : null,
        overlayOpacity,
        showOrbs,
      };
      const res = await apiRequest<{ dashboardBackground: DashboardBackgroundConfig | null }>(
        '/api/profile/background',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
      onSaved(res.dashboardBackground);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan background.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setError('');
    setSaving(true);
    try {
      const res = await apiRequest<{ dashboardBackground: DashboardBackgroundConfig | null }>(
        '/api/profile/background',
        {
          method: 'PUT',
          body: JSON.stringify({ reset: true }),
        }
      );
      onSaved(res.dashboardBackground);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset background.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Background Dashboard"
    >
      <div className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 text-slate-100 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Palette className="w-5 h-5 text-cyan-400" />
              Kustomisasi Background Dashboard
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              Berlaku khusus untuk dashboard <span className="text-white font-semibold">{user.name}</span> ({ROLE_LABELS[user.role]}).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan tampilan"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-2 p-1 bg-white/[0.04] border border-white/10 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('preset');
              emitPreview({ mode: 'preset' });
            }}
            className={`py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'preset'
                ? 'btn-gradient text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Preset Tema
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('solid');
              emitPreview({ mode: 'solid' });
            }}
            className={`py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'solid'
                ? 'btn-gradient text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Warna Kustom
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('image');
              emitPreview({ mode: 'image' });
            }}
            className={`py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'image'
                ? 'btn-gradient text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Gambar Kustom
          </button>
        </div>

        {/* Tab 1: Preset Tema */}
        {mode === 'preset' && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 mb-2">
                <Sun className="w-3.5 h-3.5" />
                <span>Tema Terang Soft (Pastel)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {BACKGROUND_PRESETS.filter((p) => p.category === 'light').map((p) => {
                  const selected = presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPreset(p)}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                        selected
                          ? 'border-cyan-400/70 bg-cyan-500/15 shadow-[0_0_16px_rgba(34,211,238,0.18)]'
                          : 'border-white/12 bg-white/[0.04] hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        className="w-10 h-10 rounded-lg border border-slate-300/60 shrink-0 shadow-inner"
                        style={{ background: p.previewCss }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-300 truncate mt-0.5">{p.subtitle}</div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-cyan-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300 mb-2">
                <Moon className="w-3.5 h-3.5" />
                <span>Tema Gelap (Elegan)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {BACKGROUND_PRESETS.filter((p) => p.category === 'dark').map((p) => {
                  const selected = presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPreset(p)}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                        selected
                          ? 'border-cyan-400/70 bg-cyan-500/15 shadow-[0_0_16px_rgba(34,211,238,0.18)]'
                          : 'border-white/12 bg-white/[0.04] hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        className="w-10 h-10 rounded-lg border border-white/20 shrink-0 shadow-inner"
                        style={{ background: p.previewCss }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-300 truncate mt-0.5">{p.subtitle}</div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-cyan-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Warna Kustom */}
        {mode === 'solid' && (
          <div className="space-y-4 bg-white/[0.04] border border-white/10 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Pilih Warna Bebas (Gelap / Terang Soft)
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="color"
                    aria-label="Pemilih warna background"
                    value={/^#[0-9a-fA-F]{6}$/.test(solidColor) ? solidColor : '#0f172a'}
                    onChange={(e) => {
                      setSolidColor(e.target.value);
                      emitPreview({ mode: 'solid', solidColor: e.target.value });
                    }}
                    className="w-12 h-10 rounded-lg border border-white/20 bg-transparent cursor-pointer"
                  />
                  <input
                    type="text"
                    aria-label="Kode hex warna background"
                    value={solidColor}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSolidColor(val);
                      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                        emitPreview({ mode: 'solid', solidColor: val });
                      }
                    }}
                    placeholder="#e0f2fe"
                    className="w-28 px-3 py-2 text-sm font-mono bg-white/[0.06] border border-white/15 rounded-xl text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-slate-300 flex items-center gap-1.5">
                {isLightHexColor(solidColor) ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Kontras Otomatis: Teks Gelap</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Kontras Otomatis: Teks Terang</span>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <span className="block text-xs font-medium text-slate-300 mb-1.5">
                  Palet Terang Soft (Pastel)
                </span>
                <div className="flex flex-wrap gap-2">
                  {SOFT_LIGHT_QUICK_COLORS.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => {
                        setSolidColor(swatch.hex);
                        emitPreview({ mode: 'solid', solidColor: swatch.hex });
                      }}
                      title={`${swatch.label} (${swatch.hex})`}
                      aria-label={`Pilih warna ${swatch.label} ${swatch.hex}`}
                      className={`w-9 h-9 rounded-lg border transition-transform cursor-pointer hover:scale-105 ${
                        solidColor.toLowerCase() === swatch.hex.toLowerCase()
                          ? 'border-cyan-400 ring-2 ring-cyan-400/50'
                          : 'border-slate-300/60'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-300 mb-1.5">
                  Palet Gelap
                </span>
                <div className="flex flex-wrap gap-2">
                  {DARK_QUICK_COLORS.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => {
                        setSolidColor(swatch.hex);
                        emitPreview({ mode: 'solid', solidColor: swatch.hex });
                      }}
                      title={`${swatch.label} (${swatch.hex})`}
                      aria-label={`Pilih warna ${swatch.label} ${swatch.hex}`}
                      className={`w-9 h-9 rounded-lg border transition-transform cursor-pointer hover:scale-105 ${
                        solidColor.toLowerCase() === swatch.hex.toLowerCase()
                          ? 'border-cyan-400 ring-2 ring-cyan-400/50'
                          : 'border-white/25'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Gambar Kustom */}
        {mode === 'image' && (
          <div className="space-y-4 bg-white/[0.04] border border-white/10 rounded-xl p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Unggah Gambar Background (PNG/JPG/WEBP)
                </label>
                <label className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white/[0.06] hover:bg-white/[0.12] border border-dashed border-white/25 rounded-xl text-xs font-medium text-slate-200 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4 text-cyan-300" />
                  <span>Pilih Gambar dari Komputer</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleImageUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Atau Masukkan URL Gambar (https://...)
                </label>
                <input
                  type="text"
                  value={imageData.startsWith('data:') ? '' : imageData}
                  onChange={(e) => {
                    setImageData(e.target.value);
                    emitPreview({ mode: 'image', imageData: e.target.value });
                  }}
                  placeholder="https://contoh.com/background.jpg"
                  className="w-full px-3 py-2 text-xs bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {imageData && (
              <div className="flex items-center justify-between gap-3 p-2.5 bg-white/[0.04] border border-white/10 rounded-xl">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={imageData}
                    alt="Pratinjau background"
                    referrerPolicy="no-referrer"
                    className="w-16 h-10 rounded-lg object-cover border border-white/20 shrink-0"
                  />
                  <span className="text-xs text-slate-300 truncate">
                    {imageData.startsWith('data:') ? 'Gambar terunggah siap digunakan' : imageData}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImageData('');
                    emitPreview({ mode: 'image', imageData: '' });
                  }}
                  className="text-xs text-rose-300 hover:text-rose-200 underline shrink-0 cursor-pointer"
                >
                  Hapus Gambar
                </button>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-xs text-slate-300 mb-1.5">
                <span>Tingkat Kegelapan Overlay (agar teks tetap jelas)</span>
                <span className="font-mono text-cyan-300">{overlayOpacity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={85}
                value={overlayOpacity}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setOverlayOpacity(val);
                  emitPreview({ mode: 'image', overlayOpacity: val });
                }}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Orbs Toggle */}
        <label className="flex items-center justify-between gap-3 p-3 bg-white/[0.04] border border-white/10 rounded-xl cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-white">Efek Cahaya Gradien (Ambient Orbs)</div>
            <div className="text-[11px] text-slate-400">
              Menampilkan pendaran cahaya lembut bergerak di belakang panel.
            </div>
          </div>
          <input
            type="checkbox"
            checked={showOrbs}
            onChange={(e) => {
              setShowOrbs(e.target.checked);
              emitPreview({ showOrbs: e.target.checked });
            }}
            className="w-4 h-4 rounded accent-cyan-400 cursor-pointer"
          />
        </label>

        {error && (
          <div
            role="alert"
            className="p-3 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Simpan Tampilan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
