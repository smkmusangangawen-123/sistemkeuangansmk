import assert from 'node:assert/strict';
import test from 'node:test';
import type { PermissionKey, UserAccount } from '../types/finance';
import { buildAndroidBottomTabs, getAccessibleNavItems } from './mobileNav';

function makeUser(
  role: UserAccount['role'],
  effectivePermissions: PermissionKey[]
): UserAccount {
  return {
    id: 1,
    username: role,
    name: 'Test User',
    email: `${role}@sekolah.sch.id`,
    nipNiy: '123',
    role,
    assignedCampus: role === 'bendahara_spp_1' ? 1 : role === 'bendahara_spp_2' ? 2 : null,
    signatureData: null,
    isActive: true,
    dashboardBackground: null,
    customPermissions: [],
    effectivePermissions,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

test('Super Admin gets all 5 Android bottom tabs and opens billing/report sheets', () => {
  const admin = makeUser('super_admin', []);
  const tabs = buildAndroidBottomTabs(admin, 'dashboard', null);
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['home', 'billing', 'expenses', 'reports', 'menu']
  );
  assert.equal(tabs[0].active, true);
  assert.deepEqual(tabs[1].action, { kind: 'sheet', sheet: 'tagihan' });
  assert.deepEqual(tabs[3].action, { kind: 'sheet', sheet: 'laporan' });

  const allItems = getAccessibleNavItems(admin);
  assert.equal(allItems.length, 13);
});

test('Bendahara PPDB gets direct PPDB & Laporan PPDB navigation in Android bottom tabs', () => {
  const ppdbUser = makeUser('bendahara_ppdb', ['module_ppdb']);
  const tabs = buildAndroidBottomTabs(ppdbUser, 'ppdb', null);
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['home', 'billing', 'expenses', 'reports', 'menu']
  );
  assert.equal(tabs[1].label, 'PPDB');
  assert.equal(tabs[1].active, true);
  assert.deepEqual(tabs[1].action, { kind: 'navigate', target: 'ppdb' });
  assert.deepEqual(tabs[3].action, { kind: 'navigate', target: 'report_ppdb' });

  const visibleIds = getAccessibleNavItems(ppdbUser).map((i) => i.id);
  assert.equal(visibleIds.includes('spp_1'), false);
  assert.equal(visibleIds.includes('admin'), false);
});

test('Bendahara SPP Kampus 1 cannot see Kampus 2 or Admin in Android menu', () => {
  const spp1User = makeUser('bendahara_spp_1', ['module_spp_campus_1']);
  const visibleIds = getAccessibleNavItems(spp1User).map((i) => i.id);
  assert.ok(visibleIds.includes('spp_1'));
  assert.ok(visibleIds.includes('report_spp_1'));
  assert.equal(visibleIds.includes('spp_2'), false);
  assert.equal(visibleIds.includes('ppdb'), false);
  assert.equal(visibleIds.includes('admin'), false);
});
