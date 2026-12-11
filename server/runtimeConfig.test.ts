import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAsyncMutex,
  normalizeSqlParams,
  resolveDatabaseConfig,
  resolveSessionSecret,
} from './runtimeConfig';

test('resolveDatabaseConfig uses Turso when TURSO_DATABASE_URL is configured', () => {
  const cfg = resolveDatabaseConfig(
    {
      VERCEL: '1',
      TURSO_DATABASE_URL: 'libsql://demo-db.turso.io',
      TURSO_AUTH_TOKEN: 'secret-token',
    },
    '/app'
  );
  assert.equal(cfg.mode, 'turso');
  assert.equal(cfg.isVercel, true);
  assert.equal(cfg.isEphemeral, false);
  assert.equal(cfg.tursoUrl, 'libsql://demo-db.turso.io');
  assert.equal(cfg.tursoAuthToken, 'secret-token');
  assert.equal(cfg.sqlitePath, null);
});

test('resolveDatabaseConfig falls back to /tmp sqlite on Vercel when Turso is unset', () => {
  const cfg = resolveDatabaseConfig({ VERCEL: '1' }, '/var/task');
  assert.equal(cfg.mode, 'sqlite-tmp');
  assert.equal(cfg.isVercel, true);
  assert.equal(cfg.isEphemeral, true);
  assert.equal(cfg.sqlitePath, '/tmp/siakad_keuangan.db');
});

test('resolveDatabaseConfig uses local data/siakad_keuangan.db outside Vercel', () => {
  const cfg = resolveDatabaseConfig({}, '/workspace/siakad');
  assert.equal(cfg.mode, 'sqlite-local');
  assert.equal(cfg.isVercel, false);
  assert.equal(cfg.isEphemeral, false);
  assert.equal(cfg.sqlitePath, '/workspace/siakad/data/siakad_keuangan.db');
});

test('resolveSessionSecret prefers explicit SESSION_SECRET >= 16 chars', () => {
  const secret = resolveSessionSecret({
    VERCEL: '1',
    SESSION_SECRET: 'custom-very-long-production-secret',
    VERCEL_URL: 'a.vercel.app',
  });
  assert.equal(secret, 'custom-very-long-production-secret');
});

test('resolveSessionSecret is deterministic across Vercel cold starts when SESSION_SECRET is missing', () => {
  const s1 = resolveSessionSecret({
    VERCEL: '1',
    VERCEL_PROJECT_PRODUCTION_URL: 'siskeu-muhngawen.vercel.app',
  });
  const s2 = resolveSessionSecret({
    VERCEL: '1',
    VERCEL_PROJECT_PRODUCTION_URL: 'siskeu-muhngawen.vercel.app',
  });
  assert.equal(s1, s2);
  assert.ok(s1.length >= 32);
});

test('normalizeSqlParams converts undefined/boolean safely for SQLite and libSQL', () => {
  const normalized = normalizeSqlParams([undefined, null, true, false, 42, 'abc']);
  assert.deepEqual(normalized, [null, null, 1, 0, 42, 'abc']);
});

test('createAsyncMutex serializes concurrent async tasks without overlap', async () => {
  const runExclusive = createAsyncMutex();
  const events: string[] = [];

  await Promise.all([
    runExclusive(async () => {
      events.push('start-1');
      await new Promise((r) => setTimeout(r, 15));
      events.push('end-1');
    }),
    runExclusive(async () => {
      events.push('start-2');
      await new Promise((r) => setTimeout(r, 5));
      events.push('end-2');
    }),
  ]);

  assert.deepEqual(events, ['start-1', 'end-1', 'start-2', 'end-2']);
});
