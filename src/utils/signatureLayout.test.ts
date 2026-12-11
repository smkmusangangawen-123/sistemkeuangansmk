import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SIGNATURE_LAYOUT,
  SIGNATURE_LAYOUT_LIMITS,
  computePdfSignatureGeometry,
  normalizeSignatureLayout,
} from './signatureLayout';

test('normalizeSignatureLayout returns defaults for null, invalid JSON, and clamps out-of-range values', () => {
  assert.deepEqual(normalizeSignatureLayout(null), DEFAULT_SIGNATURE_LAYOUT);
  assert.deepEqual(normalizeSignatureLayout('{invalid-json'), DEFAULT_SIGNATURE_LAYOUT);

  const clamped = normalizeSignatureLayout(
    JSON.stringify({
      stampPosition: 'invalid_mode',
      stampSize: 999,
      stampOffsetX: -500,
      stampOffsetY: 500,
      headmasterSignatureSize: 5,
      headmasterSignatureOffsetX: 300,
      headmasterSignatureOffsetY: -200,
      treasurerSignatureSize: 88,
      treasurerSignatureOffsetX: 24,
      treasurerSignatureOffsetY: -12,
    })
  );

  assert.equal(clamped.stampPosition, 'left');
  assert.equal(clamped.stampSize, SIGNATURE_LAYOUT_LIMITS.stampSize.max);
  assert.equal(clamped.stampOffsetX, SIGNATURE_LAYOUT_LIMITS.offsetX.min);
  assert.equal(clamped.stampOffsetY, SIGNATURE_LAYOUT_LIMITS.offsetY.max);
  assert.equal(clamped.headmasterSignatureSize, SIGNATURE_LAYOUT_LIMITS.signatureSize.min);
  assert.equal(clamped.headmasterSignatureOffsetX, SIGNATURE_LAYOUT_LIMITS.offsetX.max);
  assert.equal(clamped.headmasterSignatureOffsetY, SIGNATURE_LAYOUT_LIMITS.offsetY.min);
  assert.equal(clamped.treasurerSignatureSize, 88);
  assert.equal(clamped.treasurerSignatureOffsetX, 24);
  assert.equal(clamped.treasurerSignatureOffsetY, -12);
});

test('computePdfSignatureGeometry places stamp cleanly beside signature in left/right modes and respects offsets', () => {
  const leftGeo = computePdfSignatureGeometry(
    { ...DEFAULT_SIGNATURE_LAYOUT, stampPosition: 'left', stampSize: 100, headmasterSignatureSize: 60 },
    { leftX: 40, rightX: 360, areaTopY: 100, hasStamp: true, hasHmSig: true, hasTrSig: true }
  );
  assert.ok(leftGeo.stamp && leftGeo.headmasterSig && leftGeo.treasurerSig);
  assert.ok(
    leftGeo.stamp.x + leftGeo.stamp.size <= leftGeo.headmasterSig.x,
    'In left mode, stamp right edge must not overlap headmaster signature left edge'
  );

  const rightGeo = computePdfSignatureGeometry(
    { ...DEFAULT_SIGNATURE_LAYOUT, stampPosition: 'right', stampSize: 100, headmasterSignatureSize: 60 },
    { leftX: 40, rightX: 360, areaTopY: 100, hasStamp: true, hasHmSig: true, hasTrSig: false }
  );
  assert.ok(rightGeo.stamp && rightGeo.headmasterSig);
  assert.equal(rightGeo.treasurerSig, null);
  assert.ok(
    rightGeo.headmasterSig.x + rightGeo.headmasterSig.width <= rightGeo.stamp.x,
    'In right mode, stamp must appear cleanly to the right of headmaster signature'
  );

  const overlapGeo = computePdfSignatureGeometry(
    { ...DEFAULT_SIGNATURE_LAYOUT, stampPosition: 'overlap', stampOffsetX: 20, stampOffsetY: -10 },
    { leftX: 40, rightX: 360, areaTopY: 100, hasStamp: true, hasHmSig: true, hasTrSig: true }
  );
  assert.ok(overlapGeo.stamp && overlapGeo.headmasterSig);
  assert.ok(
    overlapGeo.headmasterSig.x < overlapGeo.stamp.x + overlapGeo.stamp.size,
    'In overlap mode, headmaster signature overlaps stamp region'
  );
});
