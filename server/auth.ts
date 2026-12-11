import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type {
  CampusNumber,
  DashboardBackgroundConfig,
  PermissionKey,
  UserRole,
} from '../src/types/finance';
import { canAccessSppCampus, resolveEffectivePermissions } from '../src/utils/financeRules';
import { resolveSessionSecret } from './runtimeConfig';

const RUNTIME_SESSION_SECRET = resolveSessionSecret();

export interface AuthenticatedUser {
  id: number;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  assignedCampus: CampusNumber | null;
  nipNiy: string;
  dashboardBackground?: DashboardBackgroundConfig | null;
  customPermissions: PermissionKey[];
  effectivePermissions: PermissionKey[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(plainPassword, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

interface TokenPayload {
  uid: number;
  exp: number;
}

export function signAuthToken(userId: number, ttlSeconds = 60 * 60 * 12): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export type UserLoader = (userId: number) => Promise<AuthenticatedUser | null>;

export function createAuthMiddleware(loadUser: UserLoader) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) {
        res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
        return;
      }

      const payload = verifyAuthToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Sesi telah kedaluwarsa atau tidak valid.' });
        return;
      }

      const user = await loadUser(payload.uid);
      if (!user) {
        res.status(401).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
        return;
      }

      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(...allowed: PermissionKey[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (user.role === 'super_admin') {
      next();
      return;
    }
    const hasAny = allowed.some((perm) => user.effectivePermissions.includes(perm));
    if (!hasAny) {
      res.status(403).json({
        error: 'Akses ditolak. Anda tidak memiliki hak akses untuk modul ini.',
      });
      return;
    }
    next();
  };
}

export function assertCampusAccess(user: AuthenticatedUser, campus: CampusNumber): boolean {
  return canAccessSppCampus(user.role, user.effectivePermissions, campus);
}

export function buildEffectiveUser(
  row: {
    id: number;
    username: string;
    name: string;
    email: string;
    role: UserRole;
    assigned_campus: number | null;
    nip_niy: string;
    dashboardBackground?: DashboardBackgroundConfig | null;
  },
  customPermissions: PermissionKey[]
): AuthenticatedUser {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    role: row.role,
    assignedCampus: row.assigned_campus === 1 || row.assigned_campus === 2 ? row.assigned_campus : null,
    nipNiy: row.nip_niy || '-',
    dashboardBackground: row.dashboardBackground ?? null,
    customPermissions,
    effectivePermissions: resolveEffectivePermissions(row.role, customPermissions),
  };
}
