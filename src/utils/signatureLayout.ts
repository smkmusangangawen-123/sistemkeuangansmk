export type StampPositionMode = 'left' | 'right' | 'overlap';

export interface SignatureLayoutConfig {
  stampPosition: StampPositionMode;
  stampSize: number;
  stampOffsetX: number;
  stampOffsetY: number;
  headmasterSignatureSize: number;
  headmasterSignatureOffsetX: number;
  headmasterSignatureOffsetY: number;
  treasurerSignatureSize: number;
  treasurerSignatureOffsetX: number;
  treasurerSignatureOffsetY: number;
}

export const SIGNATURE_LAYOUT_LIMITS = {
  stampSize: { min: 48, max: 160 },
  signatureSize: { min: 36, max: 120 },
  offsetX: { min: -100, max: 140 },
  offsetY: { min: -70, max: 70 },
} as const;

export const DEFAULT_SIGNATURE_LAYOUT: SignatureLayoutConfig = {
  stampPosition: 'left',
  stampSize: 96,
  stampOffsetX: 0,
  stampOffsetY: 0,
  headmasterSignatureSize: 64,
  headmasterSignatureOffsetX: 0,
  headmasterSignatureOffsetY: 0,
  treasurerSignatureSize: 64,
  treasurerSignatureOffsetX: 0,
  treasurerSignatureOffsetY: 0,
};

export const OVER_TEXT_SIGNATURE_LAYOUT: SignatureLayoutConfig = {
  stampPosition: 'left',
  stampSize: 96,
  stampOffsetX: -4,
  stampOffsetY: 8,
  headmasterSignatureSize: 70,
  headmasterSignatureOffsetX: -4,
  headmasterSignatureOffsetY: 12,
  treasurerSignatureSize: 70,
  treasurerSignatureOffsetX: 0,
  treasurerSignatureOffsetY: 12,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeSignatureLayout(raw: unknown): SignatureLayoutConfig {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  const pos = obj.stampPosition;
  const stampPosition: StampPositionMode =
    pos === 'left' || pos === 'right' || pos === 'overlap'
      ? pos
      : DEFAULT_SIGNATURE_LAYOUT.stampPosition;

  return {
    stampPosition,
    stampSize: clampInt(
      obj.stampSize,
      DEFAULT_SIGNATURE_LAYOUT.stampSize,
      SIGNATURE_LAYOUT_LIMITS.stampSize.min,
      SIGNATURE_LAYOUT_LIMITS.stampSize.max
    ),
    stampOffsetX: clampInt(
      obj.stampOffsetX,
      DEFAULT_SIGNATURE_LAYOUT.stampOffsetX,
      SIGNATURE_LAYOUT_LIMITS.offsetX.min,
      SIGNATURE_LAYOUT_LIMITS.offsetX.max
    ),
    stampOffsetY: clampInt(
      obj.stampOffsetY,
      DEFAULT_SIGNATURE_LAYOUT.stampOffsetY,
      SIGNATURE_LAYOUT_LIMITS.offsetY.min,
      SIGNATURE_LAYOUT_LIMITS.offsetY.max
    ),
    headmasterSignatureSize: clampInt(
      obj.headmasterSignatureSize,
      DEFAULT_SIGNATURE_LAYOUT.headmasterSignatureSize,
      SIGNATURE_LAYOUT_LIMITS.signatureSize.min,
      SIGNATURE_LAYOUT_LIMITS.signatureSize.max
    ),
    headmasterSignatureOffsetX: clampInt(
      obj.headmasterSignatureOffsetX,
      DEFAULT_SIGNATURE_LAYOUT.headmasterSignatureOffsetX,
      SIGNATURE_LAYOUT_LIMITS.offsetX.min,
      SIGNATURE_LAYOUT_LIMITS.offsetX.max
    ),
    headmasterSignatureOffsetY: clampInt(
      obj.headmasterSignatureOffsetY,
      DEFAULT_SIGNATURE_LAYOUT.headmasterSignatureOffsetY,
      SIGNATURE_LAYOUT_LIMITS.offsetY.min,
      SIGNATURE_LAYOUT_LIMITS.offsetY.max
    ),
    treasurerSignatureSize: clampInt(
      obj.treasurerSignatureSize,
      DEFAULT_SIGNATURE_LAYOUT.treasurerSignatureSize,
      SIGNATURE_LAYOUT_LIMITS.signatureSize.min,
      SIGNATURE_LAYOUT_LIMITS.signatureSize.max
    ),
    treasurerSignatureOffsetX: clampInt(
      obj.treasurerSignatureOffsetX,
      DEFAULT_SIGNATURE_LAYOUT.treasurerSignatureOffsetX,
      SIGNATURE_LAYOUT_LIMITS.offsetX.min,
      SIGNATURE_LAYOUT_LIMITS.offsetX.max
    ),
    treasurerSignatureOffsetY: clampInt(
      obj.treasurerSignatureOffsetY,
      DEFAULT_SIGNATURE_LAYOUT.treasurerSignatureOffsetY,
      SIGNATURE_LAYOUT_LIMITS.offsetY.min,
      SIGNATURE_LAYOUT_LIMITS.offsetY.max
    ),
  };
}

export interface PdfSignatureGeometry {
  blockHeight: number;
  stamp: { x: number; y: number; size: number } | null;
  headmasterSig: { x: number; y: number; width: number; height: number } | null;
  treasurerSig: { x: number; y: number; width: number; height: number } | null;
}

/**
 * Computes consistent PDFKit coordinates (in points, 1px ≈ 0.72pt) for stamp and signatures
 * without overlapping when stampPosition is 'left' or 'right', or gently overlapping when 'overlap'.
 */
export function computePdfSignatureGeometry(
  rawLayout: SignatureLayoutConfig | null | undefined,
  opts: {
    leftX: number;
    rightX: number;
    areaTopY: number;
    hasStamp: boolean;
    hasHmSig: boolean;
    hasTrSig: boolean;
  }
): PdfSignatureGeometry {
  const layout = normalizeSignatureLayout(rawLayout);
  const scale = 0.72;
  const gap = 8;

  const stampSizePt = Math.round(layout.stampSize * scale);
  const hmSigH = Math.round(layout.headmasterSignatureSize * scale);
  const hmSigW = Math.round(hmSigH * 2.15);
  const trSigH = Math.round(layout.treasurerSignatureSize * scale);
  const trSigW = Math.round(trSigH * 2.15);

  // Use a compact paper-document band height so larger stamps/signatures naturally extend slightly over nearby text
  const blockHeight = 52;

  let baseStampX = opts.leftX;
  let baseHmSigX = opts.leftX;

  if (opts.hasStamp && opts.hasHmSig) {
    if (layout.stampPosition === 'left') {
      baseStampX = opts.leftX;
      baseHmSigX = opts.leftX + stampSizePt + gap;
    } else if (layout.stampPosition === 'right') {
      baseHmSigX = opts.leftX;
      baseStampX = opts.leftX + hmSigW + gap;
    } else {
      // overlap mode: stamp slightly overlaps the left edge of the signature
      baseStampX = opts.leftX;
      baseHmSigX = opts.leftX + Math.round(stampSizePt * 0.45);
    }
  }

  const stampBaseY = opts.areaTopY + Math.round((blockHeight - stampSizePt) / 2);
  const hmSigBaseY = opts.areaTopY + Math.round((blockHeight - hmSigH) / 2);
  const trSigBaseY = opts.areaTopY + Math.round((blockHeight - trSigH) / 2);

  return {
    blockHeight,
    stamp: opts.hasStamp
      ? {
          x: baseStampX + Math.round(layout.stampOffsetX * scale),
          y: stampBaseY + Math.round(layout.stampOffsetY * scale),
          size: stampSizePt,
        }
      : null,
    headmasterSig: opts.hasHmSig
      ? {
          x: baseHmSigX + Math.round(layout.headmasterSignatureOffsetX * scale),
          y: hmSigBaseY + Math.round(layout.headmasterSignatureOffsetY * scale),
          width: hmSigW,
          height: hmSigH,
        }
      : null,
    treasurerSig: opts.hasTrSig
      ? {
          x: opts.rightX + Math.round(layout.treasurerSignatureOffsetX * scale),
          y: trSigBaseY + Math.round(layout.treasurerSignatureOffsetY * scale),
          width: trSigW,
          height: trSigH,
        }
      : null,
  };
}
