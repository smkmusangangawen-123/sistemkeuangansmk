import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOFT_LIGHT_QUICK_COLORS,
  isLightHexColor,
  resolveDashboardBackgroundStyle,
} from './backgroundTheme';

test('isLightHexColor accurately distinguishes soft light colors from dark colors', () => {
  assert.equal(isLightHexColor('#0f172a'), false);
  assert.equal(isLightHexColor('#171236'), false);
  assert.equal(isLightHexColor('#f8fafc'), true);
  assert.equal(isLightHexColor('#e0f2fe'), true);
  assert.equal(isLightHexColor('#dcfce7'), true);
  assert.equal(isLightHexColor('#fef3c7'), true);
  assert.equal(isLightHexColor('#ffe4e6'), true);
  assert.equal(isLightHexColor('invalid'), false);

  for (const swatch of SOFT_LIGHT_QUICK_COLORS) {
    assert.equal(
      isLightHexColor(swatch.hex),
      true,
      `Expected soft swatch ${swatch.hex} to be light`
    );
  }
});

test('resolveDashboardBackgroundStyle switches isLight for soft presets and soft solid colors', () => {
  const defaultStyle = resolveDashboardBackgroundStyle(null);
  assert.equal(defaultStyle.isLight, false);
  assert.equal(defaultStyle.containerBackground, '#0f172a');

  const softSkyStyle = resolveDashboardBackgroundStyle({
    mode: 'preset',
    presetId: 'soft-sky',
  });
  assert.equal(softSkyStyle.isLight, true);
  assert.equal(softSkyStyle.showOrbs, true);

  const solidLightStyle = resolveDashboardBackgroundStyle({
    mode: 'solid',
    solidColor: '#e0f2fe',
    showOrbs: false,
  });
  assert.equal(solidLightStyle.isLight, true);
  assert.equal(solidLightStyle.containerBackground, '#e0f2fe');
  assert.equal(solidLightStyle.showOrbs, false);

  const solidDarkStyle = resolveDashboardBackgroundStyle({
    mode: 'solid',
    solidColor: '#171236',
  });
  assert.equal(solidDarkStyle.isLight, false);
});
