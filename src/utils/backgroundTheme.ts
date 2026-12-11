import type { DashboardBackgroundConfig } from '../types/finance';

export interface BackgroundPreset {
  id: string;
  name: string;
  subtitle: string;
  category: 'dark' | 'light';
  isLight: boolean;
  background: string;
  previewCss: string;
  showOrbs: boolean;
}

export interface ColorSwatch {
  hex: string;
  label: string;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  // Tema Gelap
  {
    id: 'midnight-slate',
    name: 'Midnight Slate (Default)',
    subtitle: 'Gelap standar dengan orb lembut',
    category: 'dark',
    isLight: false,
    background: '#0f172a',
    previewCss: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
    showOrbs: true,
  },
  {
    id: 'cyan-lamp',
    name: 'Cyan Lamp Studio',
    subtitle: 'Nuansa cyan selaras halaman login',
    category: 'dark',
    isLight: false,
    background:
      'radial-gradient(circle at 25% 35%, rgba(34, 211, 238, 0.20) 0%, #0c1922 55%, #050a0e 100%)',
    previewCss: 'linear-gradient(135deg, #0c1922 0%, #164e63 100%)',
    showOrbs: false,
  },
  {
    id: 'emerald-aurora',
    name: 'Emerald Aurora',
    subtitle: 'Hijau zamrud tenang & elegan',
    category: 'dark',
    isLight: false,
    background: 'linear-gradient(135deg, #051b17 0%, #0a2e28 55%, #061214 100%)',
    previewCss: 'linear-gradient(135deg, #051b17 0%, #0f4c3a 100%)',
    showOrbs: true,
  },
  {
    id: 'royal-indigo',
    name: 'Royal Indigo',
    subtitle: 'Biru malam & ungu akademis',
    category: 'dark',
    isLight: false,
    background: 'linear-gradient(135deg, #0b112b 0%, #1b1b4b 55%, #0c0e22 100%)',
    previewCss: 'linear-gradient(135deg, #0b112b 0%, #312e81 100%)',
    showOrbs: true,
  },
  {
    id: 'crimson-dusk',
    name: 'Crimson Dusk',
    subtitle: 'Merah marun hangat & kontras',
    category: 'dark',
    isLight: false,
    background: 'linear-gradient(135deg, #1b0e1c 0%, #321429 55%, #0e0914 100%)',
    previewCss: 'linear-gradient(135deg, #1b0e1c 0%, #501937 100%)',
    showOrbs: true,
  },
  {
    id: 'obsidian-minimal',
    name: 'Obsidian Minimal',
    subtitle: 'Hitam arang polos tanpa orb',
    category: 'dark',
    isLight: false,
    background: '#080c14',
    previewCss: '#080c14',
    showOrbs: false,
  },

  // Tema Terang Soft (Pastel)
  {
    id: 'soft-cloud',
    name: 'Soft Cloud',
    subtitle: 'Abu-abu awan bersih & sejuk',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #f8fafc 0%, #eef2f7 55%, #e2e8f0 100%)',
    previewCss: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)',
    showOrbs: true,
  },
  {
    id: 'soft-sky',
    name: 'Soft Sky Blue',
    subtitle: 'Biru langit pastel lembut di mata',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 55%, #dbeafe 100%)',
    previewCss: 'linear-gradient(135deg, #f0f9ff 0%, #bae6fd 100%)',
    showOrbs: true,
  },
  {
    id: 'soft-mint',
    name: 'Soft Mint Sage',
    subtitle: 'Hijau mint segar & menenangkan',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 55%, #d1fae5 100%)',
    previewCss: 'linear-gradient(135deg, #f0fdf4 0%, #bbf7d0 100%)',
    showOrbs: true,
  },
  {
    id: 'soft-lavender',
    name: 'Soft Lavender',
    subtitle: 'Ungu pastel lembut & modern',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 55%, #e0e7ff 100%)',
    previewCss: 'linear-gradient(135deg, #f5f3ff 0%, #ddd6fe 100%)',
    showOrbs: true,
  },
  {
    id: 'soft-cream',
    name: 'Soft Warm Cream',
    subtitle: 'Krem hangat & peach halus',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 55%, #ffedd5 100%)',
    previewCss: 'linear-gradient(135deg, #fffbeb 0%, #fde68a 100%)',
    showOrbs: true,
  },
  {
    id: 'soft-rose',
    name: 'Soft Blossom Rose',
    subtitle: 'Merah muda pastel lembut',
    category: 'light',
    isLight: true,
    background: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 55%, #fce7f3 100%)',
    previewCss: 'linear-gradient(135deg, #fff1f2 0%, #fecdd3 100%)',
    showOrbs: true,
  },
];

export const DARK_QUICK_COLORS: ColorSwatch[] = [
  { hex: '#0f172a', label: 'Slate Malam' },
  { hex: '#0c1922', label: 'Cyan Gelap' },
  { hex: '#06231e', label: 'Zamrud Gelap' },
  { hex: '#171236', label: 'Indigo Malam' },
  { hex: '#261020', label: 'Marun Gelap' },
  { hex: '#1f1a14', label: 'Coklat Kopi' },
  { hex: '#111827', label: 'Arang Modern' },
  { hex: '#090d16', label: 'Hitam Pekat' },
];

export const SOFT_LIGHT_QUICK_COLORS: ColorSwatch[] = [
  { hex: '#f8fafc', label: 'Putih Salju Soft' },
  { hex: '#eef2f6', label: 'Abu Awan Soft' },
  { hex: '#e0f2fe', label: 'Biru Langit Soft' },
  { hex: '#dcfce7', label: 'Hijau Mint Soft' },
  { hex: '#ede9fe', label: 'Lavender Soft' },
  { hex: '#fef3c7', label: 'Krem Hangat Soft' },
  { hex: '#ffedd5', label: 'Peach Soft' },
  { hex: '#ffe4e6', label: 'Mawar Pastel Soft' },
];

export function isLightHexColor(hex?: string | null): boolean {
  if (!hex) return false;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance >= 150;
}

export function resolveDashboardBackgroundStyle(
  config?: DashboardBackgroundConfig | null
): {
  containerBackground: string;
  showOrbs: boolean;
  imageUrl: string | null;
  overlayOpacity: number;
  isLight: boolean;
} {
  if (!config) {
    return {
      containerBackground: '#0f172a',
      showOrbs: true,
      imageUrl: null,
      overlayOpacity: 0.55,
      isLight: false,
    };
  }

  if (config.mode === 'solid') {
    const color = config.solidColor || '#0f172a';
    return {
      containerBackground: color,
      showOrbs: config.showOrbs !== false,
      imageUrl: null,
      overlayOpacity: 0.55,
      isLight: isLightHexColor(color),
    };
  }

  if (config.mode === 'image' && config.imageData) {
    return {
      containerBackground: '#090d16',
      showOrbs: config.showOrbs === true,
      imageUrl: config.imageData,
      overlayOpacity: Math.max(0, Math.min(85, config.overlayOpacity ?? 55)) / 100,
      isLight: false,
    };
  }

  const preset =
    BACKGROUND_PRESETS.find((p) => p.id === config.presetId) || BACKGROUND_PRESETS[0];
  return {
    containerBackground: preset.background,
    showOrbs: config.showOrbs !== undefined ? config.showOrbs : preset.showOrbs,
    imageUrl: null,
    overlayOpacity: 0.55,
    isLight: preset.isLight,
  };
}
