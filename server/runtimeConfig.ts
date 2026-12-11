import crypto from 'crypto';
import path from 'path';

export type DatabaseDriverMode = 'turso' | 'sqlite-tmp' | 'sqlite-local';

export interface ResolvedDatabaseConfig {
  mode: DatabaseDriverMode;
  isVercel: boolean;
  isEphemeral: boolean;
  tursoUrl: string | null;
  tursoAuthToken: string | undefined;
  sqlitePath: string | null;
}

export function isVercelRuntime(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL);
}

export function resolveDatabaseConfig(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): ResolvedDatabaseConfig {
  const isVercel = isVercelRuntime(env);
  const tursoUrl = (env.TURSO_DATABASE_URL || '').trim();
  const tursoAuthToken = (env.TURSO_AUTH_TOKEN || '').trim() || undefined;

  if (tursoUrl) {
    return {
      mode: 'turso',
      isVercel,
      isEphemeral: false,
      tursoUrl,
      tursoAuthToken,
      sqlitePath: null,
    };
  }

  if (isVercel) {
    return {
      mode: 'sqlite-tmp',
      isVercel: true,
      isEphemeral: true,
      tursoUrl: null,
      tursoAuthToken: undefined,
      sqlitePath: '/tmp/siakad_keuangan.db',
    };
  }

  return {
    mode: 'sqlite-local',
    isVercel: false,
    isEphemeral: false,
    tursoUrl: null,
    tursoAuthToken: undefined,
    sqlitePath: path.resolve(cwd, 'data', 'siakad_keuangan.db'),
  };
}

let cachedLocalSecret: string | null = null;

export function resolveSessionSecret(
  env: Record<string, string | undefined> = process.env
): string {
  const configured = (env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return configured;
  }

  // On Vercel serverless functions, multiple cold-start instances can handle
  // login and subsequent /api/* requests. Derive a deterministic fallback from
  // stable deployment metadata so tokens remain valid across instances when
  // SESSION_SECRET is not explicitly configured yet.
  if (isVercelRuntime(env)) {
    const seed =
      (env.VERCEL_PROJECT_PRODUCTION_URL || '').trim() ||
      (env.VERCEL_BRANCH_URL || '').trim() ||
      (env.VERCEL_URL || '').trim() ||
      (env.TURSO_DATABASE_URL || '').trim() ||
      'siakad-keuangan-vercel-fallback-seed';
    return crypto
      .createHmac('sha256', 'siakad-keuangan-vercel-session-v1')
      .update(seed)
      .digest('hex');
  }

  if (!cachedLocalSecret) {
    cachedLocalSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedLocalSecret;
}

export type SqlPrimitive = string | number | bigint | boolean | Uint8Array | Buffer | null;

export function normalizeSqlParams(params: unknown[]): SqlPrimitive[] {
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    return String(value);
  });
}

export function createAsyncMutex() {
  let tail: Promise<void> = Promise.resolve();

  return async function runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  };
}
