import React, { useRef } from 'react';
import type { SchoolProfile } from '../types/finance';
import { normalizeSignatureLayout } from '../utils/signatureLayout';

export type DragTarget = 'stamp' | 'headmasterSig' | 'treasurerSig';

interface SignatureBlockPreviewProps {
  profile: SchoolProfile;
  headmasterIntro?: string;
  headmasterTitle?: string;
  dateCityLine: string;
  treasurerTitle: string;
  treasurerName: string;
  treasurerNip: string;
  treasurerSignatureOverride?: string | null;
  compact?: boolean;
  onDragOffsetDelta?: (target: DragTarget, dx: number, dy: number) => void;
}

export const SignatureBlockPreview: React.FC<SignatureBlockPreviewProps> = ({
  profile,
  headmasterIntro = 'Mengetahui,',
  headmasterTitle = 'Kepala Sekolah',
  dateCityLine,
  treasurerTitle,
  treasurerName,
  treasurerNip,
  treasurerSignatureOverride,
  compact = false,
  onDragOffsetDelta,
}) => {
  const layout = normalizeSignatureLayout(profile.signatureLayout);
  const stampSrc = profile.stampData;
  const hmSigSrc = profile.headmasterSignatureData;
  const trSigSrc = treasurerSignatureOverride || profile.treasurerSignatureData;

  const dragStateRef = useRef<{
    target: DragTarget;
    lastX: number;
    lastY: number;
  } | null>(null);

  function beginDrag(target: DragTarget, e: React.PointerEvent<HTMLElement>) {
    if (!onDragOffsetDelta) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      target,
      lastX: e.clientX,
      lastY: e.clientY,
    };
  }

  function moveDrag(e: React.PointerEvent<HTMLElement>) {
    if (!onDragOffsetDelta || !dragStateRef.current) return;
    const dx = Math.round(e.clientX - dragStateRef.current.lastX);
    const dy = Math.round(e.clientY - dragStateRef.current.lastY);
    if (dx === 0 && dy === 0) return;
    dragStateRef.current.lastX += dx;
    dragStateRef.current.lastY += dy;
    onDragOffsetDelta(dragStateRef.current.target, dx, dy);
  }

  function endDrag(e: React.PointerEvent<HTMLElement>) {
    if (dragStateRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
  }

  const dragInteractiveClass = onDragOffsetDelta
    ? 'cursor-grab active:cursor-grabbing hover:outline hover:outline-1 hover:outline-dashed hover:outline-blue-500 rounded transition-shadow select-none touch-none'
    : '';

  const renderStamp = () =>
    stampSrc ? (
      <img
        src={stampSrc}
        alt="Stempel Sekolah"
        draggable={false}
        onPointerDown={(e) => beginDrag('stamp', e)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title={onDragOffsetDelta ? 'Seret untuk mengubah posisi stempel' : undefined}
        style={{
          width: `${layout.stampSize}px`,
          height: `${layout.stampSize}px`,
          transform: `translate(${layout.stampOffsetX}px, ${layout.stampOffsetY}px)`,
        }}
        className={`object-contain shrink-0 opacity-90 mix-blend-multiply relative z-20 ${dragInteractiveClass}`}
      />
    ) : null;

  const renderHmSignature = () =>
    hmSigSrc ? (
      <img
        src={hmSigSrc}
        alt="TTD Kepala Sekolah"
        draggable={false}
        onPointerDown={(e) => beginDrag('headmasterSig', e)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title={onDragOffsetDelta ? 'Seret untuk mengubah posisi TTD Kepala Sekolah' : undefined}
        style={{
          height: `${layout.headmasterSignatureSize}px`,
          maxWidth: `${Math.round(layout.headmasterSignatureSize * 2.4)}px`,
          marginLeft:
            layout.stampPosition === 'overlap' && stampSrc
              ? `${-Math.round(layout.stampSize * 0.42)}px`
              : undefined,
          transform: `translate(${layout.headmasterSignatureOffsetX}px, ${layout.headmasterSignatureOffsetY}px)`,
        }}
        className={`object-contain relative z-10 mix-blend-multiply ${dragInteractiveClass}`}
      />
    ) : null;

  const bandHeightPx = 68;

  return (
    <div
      className={`${
        compact ? 'pt-5 gap-6' : 'pt-6 gap-8'
      } grid grid-cols-2 text-xs text-slate-900 overflow-visible`}
    >
      <div className={`${compact ? 'pl-2 sm:pl-4' : 'pl-4'} relative overflow-visible`}>
        <p className="relative z-0">{headmasterIntro}</p>
        <p className={`relative z-0 ${compact ? 'font-medium' : ''}`}>{headmasterTitle}</p>
        <div
          style={{ height: `${bandHeightPx}px` }}
          className={`my-1 flex items-center relative z-10 overflow-visible ${
            layout.stampPosition === 'overlap' ? 'gap-0' : 'gap-3'
          }`}
        >
          {layout.stampPosition === 'right' ? (
            <>
              {renderHmSignature()}
              {renderStamp()}
            </>
          ) : (
            <>
              {renderStamp()}
              {renderHmSignature()}
            </>
          )}
        </div>
        <p className="font-bold underline relative z-0">{profile.headmasterName}</p>
        <p className="text-slate-600 relative z-0">{profile.headmasterNip}</p>
      </div>

      <div className={`${compact ? 'pl-4 sm:pl-16' : 'pl-8 sm:pl-24'} relative overflow-visible`}>
        <p className="relative z-0">{dateCityLine}</p>
        <p className={`relative z-0 ${compact ? 'font-medium' : ''}`}>{treasurerTitle}</p>
        <div
          style={{ height: `${bandHeightPx}px` }}
          className="my-1 flex items-center relative z-10 overflow-visible"
        >
          {trSigSrc && (
            <img
              src={trSigSrc}
              alt="TTD Bendahara"
              draggable={false}
              onPointerDown={(e) => beginDrag('treasurerSig', e)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              title={onDragOffsetDelta ? 'Seret untuk mengubah posisi TTD Bendahara' : undefined}
              style={{
                height: `${layout.treasurerSignatureSize}px`,
                maxWidth: `${Math.round(layout.treasurerSignatureSize * 2.4)}px`,
                transform: `translate(${layout.treasurerSignatureOffsetX}px, ${layout.treasurerSignatureOffsetY}px)`,
              }}
              className={`object-contain mix-blend-multiply relative z-10 ${dragInteractiveClass}`}
            />
          )}
        </div>
        <p className="font-bold underline relative z-0">{treasurerName}</p>
        <p className="text-slate-600 relative z-0">{treasurerNip || (treasurerName ? '-' : '')}</p>
      </div>
    </div>
  );
};
