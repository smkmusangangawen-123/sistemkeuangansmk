import React, { useRef } from 'react';
import { Move, RotateCcw, Stamp, Trash2, Upload } from 'lucide-react';
import type { SchoolProfile } from '../types/finance';
import {
  DEFAULT_SIGNATURE_LAYOUT,
  OVER_TEXT_SIGNATURE_LAYOUT,
  SIGNATURE_LAYOUT_LIMITS,
  normalizeSignatureLayout,
  type SignatureLayoutConfig,
  type StampPositionMode,
} from '../utils/signatureLayout';
import { SignatureBlockPreview, type DragTarget } from './SignatureBlockPreview';

type ImageAssetField =
  | 'logoData'
  | 'headmasterSignatureData'
  | 'treasurerSignatureData'
  | 'stampData';

interface SignatureLayoutEditorProps {
  school: SchoolProfile;
  onChangeSchool: (next: SchoolProfile) => void;
  onUploadImage: (file: File | undefined, field: ImageAssetField) => void;
}

const ASSET_SLOTS: {
  field: ImageAssetField;
  label: string;
  hint: string;
  alt: string;
}[] = [
  {
    field: 'logoData',
    label: 'Logo Sekolah (Kop Surat)',
    hint: 'PNG/JPG transparan atau rasio 1:1',
    alt: 'Logo Sekolah',
  },
  {
    field: 'headmasterSignatureData',
    label: 'TTD Kepala Sekolah',
    hint: 'PNG transparan lebih rapi saat cetak',
    alt: 'TTD Kepala Sekolah',
  },
  {
    field: 'treasurerSignatureData',
    label: 'TTD Bendahara Utama',
    hint: 'PNG transparan untuk validasi bendahara',
    alt: 'TTD Bendahara Utama',
  },
  {
    field: 'stampData',
    label: 'Stempel Sekolah',
    hint: 'PNG transparan bulat/persegi resmi',
    alt: 'Stempel Sekolah',
  },
];

export const SignatureLayoutEditor: React.FC<SignatureLayoutEditorProps> = ({
  school,
  onChangeSchool,
  onUploadImage,
}) => {
  const fileInputRefs = useRef<Partial<Record<ImageAssetField, HTMLInputElement | null>>>({});
  const layout = normalizeSignatureLayout(school.signatureLayout);

  function updateLayout(patch: Partial<SignatureLayoutConfig>) {
    onChangeSchool({
      ...school,
      signatureLayout: normalizeSignatureLayout({
        ...layout,
        ...patch,
      }),
    });
  }

  function handleDeleteAsset(field: ImageAssetField) {
    onChangeSchool({
      ...school,
      [field]: null,
    });
  }

  function handleDragDelta(target: DragTarget, dx: number, dy: number) {
    if (target === 'stamp') {
      updateLayout({
        stampOffsetX: layout.stampOffsetX + dx,
        stampOffsetY: layout.stampOffsetY + dy,
      });
    } else if (target === 'headmasterSig') {
      updateLayout({
        headmasterSignatureOffsetX: layout.headmasterSignatureOffsetX + dx,
        headmasterSignatureOffsetY: layout.headmasterSignatureOffsetY + dy,
      });
    } else {
      updateLayout({
        treasurerSignatureOffsetX: layout.treasurerSignatureOffsetX + dx,
        treasurerSignatureOffsetY: layout.treasurerSignatureOffsetY + dy,
      });
    }
  }

  const stampPositions: { id: StampPositionMode; label: string; desc: string }[] = [
    {
      id: 'left',
      label: 'Kiri TTD KS (Berdampingan)',
      desc: 'Stempel di sebelah kiri, tidak menutupi tanda tangan',
    },
    {
      id: 'right',
      label: 'Kanan TTD KS (Berdampingan)',
      desc: 'Tanda tangan di kiri, stempel di sebelah kanan',
    },
    {
      id: 'overlap',
      label: 'Menyatu TTD KS',
      desc: 'Stempel menumpuk tipis di tepi kiri tanda tangan',
    },
  ];

  const todayPreview = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="space-y-6 pt-4 border-t border-white/10">
      {/* 1. Upload / Ganti / Hapus Gambar Aset */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-3">
          <h4 className="text-sm font-semibold text-white">
            Gambar Logo, Tanda Tangan &amp; Stempel Digital
          </h4>
          <span className="text-[11px] text-slate-400">
            Klik Ganti untuk mengunggah file baru atau Hapus untuk menghapus gambar yang tersimpan.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {ASSET_SLOTS.map((slot) => {
            const value = school[slot.field];
            return (
              <div
                key={slot.field}
                className="bg-white/[0.04] border border-white/12 rounded-xl p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="flex-1 flex flex-col">
                  <p className="text-xs font-semibold text-slate-100">{slot.label}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 mb-2.5">{slot.hint}</p>

                  <div className="mt-auto h-24 rounded-lg border border-dashed border-white/15 bg-white flex items-center justify-center p-2 overflow-hidden">
                    {value ? (
                      <img
                        src={value}
                        alt={slot.alt}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400 text-center px-2">
                        Belum ada gambar
                      </span>
                    )}
                  </div>
                </div>

                <input
                  ref={(el) => {
                    fileInputRefs.current[slot.field] = el;
                  }}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label={`Pilih file ${slot.label}`}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    onUploadImage(file, slot.field);
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRefs.current[slot.field]?.click()}
                    aria-label={value ? `Ganti ${slot.label}` : `Upload ${slot.label}`}
                    className="flex-1 px-2.5 py-1.5 text-xs font-medium bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/35 text-blue-200 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {value ? 'Ganti' : 'Upload'}
                  </button>
                  {value && (
                    <button
                      type="button"
                      onClick={() => handleDeleteAsset(slot.field)}
                      aria-label={`Hapus ${slot.label}`}
                      className="px-2.5 py-1.5 text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Pengaturan Letak & Ukuran Stempel + TTD */}
      <div className="bg-white/[0.04] border border-white/12 rounded-2xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <Stamp className="w-4 h-4 text-cyan-300" />
              Atur Letak &amp; Ukuran TTD dan Stempel
            </h4>
            <p className="text-xs text-slate-300 mt-0.5">
              TTD dan stempel otomatis berada di lapisan atas teks; seret atau geser Y agar menimpa area nama/jabatan seperti dokumen asli.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => updateLayout(OVER_TEXT_SIGNATURE_LAYOUT)}
              className="px-3 py-1.5 text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-100 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Stamp className="w-3.5 h-3.5" />
              Tempel di Atas Teks
            </button>
            <button
              type="button"
              onClick={() => updateLayout(DEFAULT_SIGNATURE_LAYOUT)}
              className="px-3 py-1.5 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-slate-200 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </button>
          </div>
        </div>

        {/* Mode Posisi Stempel */}
        <div>
          <span className="block text-xs font-medium text-slate-300 mb-2">
            Posisi Stempel terhadap TTD Kepala Sekolah
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {stampPositions.map((mode) => {
              const active = layout.stampPosition === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => updateLayout({ stampPosition: mode.id })}
                  aria-pressed={active}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-500/20 border-blue-400/55 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  <p className="text-xs font-semibold">{mode.label}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{mode.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sliders Ukuran & Posisi X/Y */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Stempel Controls */}
          <div className="bg-slate-950/35 border border-white/10 rounded-xl p-3.5 space-y-3">
            <p className="text-xs font-semibold text-cyan-200">Stempel Sekolah</p>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Ukuran Stempel</span>
                <span className="font-mono text-white">{layout.stampSize} px</span>
              </div>
              <input
                type="range"
                aria-label="Ukuran Stempel"
                min={SIGNATURE_LAYOUT_LIMITS.stampSize.min}
                max={SIGNATURE_LAYOUT_LIMITS.stampSize.max}
                value={layout.stampSize}
                onChange={(e) => updateLayout({ stampSize: Number(e.target.value) })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Horizontal (X)</span>
                <span className="font-mono text-white">{layout.stampOffsetX} px</span>
              </div>
              <input
                type="range"
                aria-label="Geser Stempel Horizontal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetX.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetX.max}
                value={layout.stampOffsetX}
                onChange={(e) => updateLayout({ stampOffsetX: Number(e.target.value) })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Vertikal (Y)</span>
                <span className="font-mono text-white">{layout.stampOffsetY} px</span>
              </div>
              <input
                type="range"
                aria-label="Geser Stempel Vertikal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetY.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetY.max}
                value={layout.stampOffsetY}
                onChange={(e) => updateLayout({ stampOffsetY: Number(e.target.value) })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
          </div>

          {/* TTD Kepala Sekolah Controls */}
          <div className="bg-slate-950/35 border border-white/10 rounded-xl p-3.5 space-y-3">
            <p className="text-xs font-semibold text-blue-200">TTD Kepala Sekolah</p>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Tinggi TTD Kepala Sekolah</span>
                <span className="font-mono text-white">{layout.headmasterSignatureSize} px</span>
              </div>
              <input
                type="range"
                aria-label="Ukuran TTD Kepala Sekolah"
                min={SIGNATURE_LAYOUT_LIMITS.signatureSize.min}
                max={SIGNATURE_LAYOUT_LIMITS.signatureSize.max}
                value={layout.headmasterSignatureSize}
                onChange={(e) =>
                  updateLayout({ headmasterSignatureSize: Number(e.target.value) })
                }
                className="w-full accent-blue-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Horizontal (X)</span>
                <span className="font-mono text-white">
                  {layout.headmasterSignatureOffsetX} px
                </span>
              </div>
              <input
                type="range"
                aria-label="Geser TTD Kepala Sekolah Horizontal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetX.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetX.max}
                value={layout.headmasterSignatureOffsetX}
                onChange={(e) =>
                  updateLayout({ headmasterSignatureOffsetX: Number(e.target.value) })
                }
                className="w-full accent-blue-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Vertikal (Y)</span>
                <span className="font-mono text-white">
                  {layout.headmasterSignatureOffsetY} px
                </span>
              </div>
              <input
                type="range"
                aria-label="Geser TTD Kepala Sekolah Vertikal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetY.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetY.max}
                value={layout.headmasterSignatureOffsetY}
                onChange={(e) =>
                  updateLayout({ headmasterSignatureOffsetY: Number(e.target.value) })
                }
                className="w-full accent-blue-400 cursor-pointer"
              />
            </label>
          </div>

          {/* TTD Bendahara Controls */}
          <div className="bg-slate-950/35 border border-white/10 rounded-xl p-3.5 space-y-3">
            <p className="text-xs font-semibold text-violet-200">TTD Bendahara</p>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Tinggi TTD Bendahara</span>
                <span className="font-mono text-white">{layout.treasurerSignatureSize} px</span>
              </div>
              <input
                type="range"
                aria-label="Ukuran TTD Bendahara"
                min={SIGNATURE_LAYOUT_LIMITS.signatureSize.min}
                max={SIGNATURE_LAYOUT_LIMITS.signatureSize.max}
                value={layout.treasurerSignatureSize}
                onChange={(e) =>
                  updateLayout({ treasurerSignatureSize: Number(e.target.value) })
                }
                className="w-full accent-violet-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Horizontal (X)</span>
                <span className="font-mono text-white">
                  {layout.treasurerSignatureOffsetX} px
                </span>
              </div>
              <input
                type="range"
                aria-label="Geser TTD Bendahara Horizontal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetX.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetX.max}
                value={layout.treasurerSignatureOffsetX}
                onChange={(e) =>
                  updateLayout({ treasurerSignatureOffsetX: Number(e.target.value) })
                }
                className="w-full accent-violet-400 cursor-pointer"
              />
            </label>
            <label className="block text-[11px] text-slate-300">
              <div className="flex justify-between mb-1">
                <span>Geser Vertikal (Y)</span>
                <span className="font-mono text-white">
                  {layout.treasurerSignatureOffsetY} px
                </span>
              </div>
              <input
                type="range"
                aria-label="Geser TTD Bendahara Vertikal"
                min={SIGNATURE_LAYOUT_LIMITS.offsetY.min}
                max={SIGNATURE_LAYOUT_LIMITS.offsetY.max}
                value={layout.treasurerSignatureOffsetY}
                onChange={(e) =>
                  updateLayout({ treasurerSignatureOffsetY: Number(e.target.value) })
                }
                className="w-full accent-violet-400 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Live Interactive Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-medium flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-cyan-300" />
              Pratinjau Langsung Blok TTD &amp; Stempel (bisa digeser langsung dengan mouse)
            </span>
          </div>
          <div className="bg-white rounded-xl p-5 border border-slate-200 overflow-x-auto">
            <SignatureBlockPreview
              profile={school}
              dateCityLine={
                school.city?.trim() ? `${school.city.trim()}, ${todayPreview}` : todayPreview
              }
              treasurerTitle="Bendahara Utama"
              treasurerName={school.mainTreasurerName}
              treasurerNip={school.mainTreasurerNip}
              onDragOffsetDelta={handleDragDelta}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
