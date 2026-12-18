import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  EXPENSE_SCOPE_LABELS,
  type CampusNumber,
  type DashboardBackgroundConfig,
  type ExpenseScope,
  type PaymentStatus,
  type PermissionKey,
  type PpdbOrderItemInput,
  type ReportScope,
  type UserRole,
} from './src/types/finance';
import {
  calculatePpdbTotals,
  canAccessExpenseScope,
  canAccessReportScope,
  canManageAdminBills,
  computePaymentStatus,
  getAllowedExpenseScopes,
  resolveEffectivePermissions,
} from './src/utils/financeRules';
import { normalizeSignatureLayout } from './src/utils/signatureLayout';
import {
  assertCampusAccess,
  createAuthMiddleware,
  hashPassword,
  requirePermission,
  signAuthToken,
  verifyPassword,
} from './server/auth';
import {
  db,
  ensureDatabaseInitialized,
  loadUserById,
  logActivity,
  SCHEMA_SQL,
} from './server/db';
import { isVercelRuntime } from './server/runtimeConfig';
import {
  buildBillTemplate2Buffer,
  buildBillTemplateBuffer,
  buildGlobalUniformTemplateBuffer,
  buildPpdbOrderTemplateBuffer,
  buildStudentTemplateBuffer,
  buildUniformCatalogTemplateBuffer,
  exportPpdbOrdersBuffer,
  exportStudentsBuffer,
  exportUniformCatalogBuffer,
  importBillsFromBuffer,
  importBillsTemplate2FromBuffer,
  importGlobalUniformOrdersFromBuffer,
  importPpdbOrdersFromBuffer,
  importStudentsFromBuffer,
  importUniformCatalogFromBuffer,
  saveGlobalUniformOrders,
} from './server/excel';
import {
  generateReportDocxBuffer,
  generateReportExcelBuffer,
  generateReportPdfBuffer,
  getSchoolProfile,
  queryIntegratedReport,
} from './server/reports';
import {
  generateExpenseRecapExcelBuffer,
  generateExpenseRecapPdfBuffer,
  generateExpenseReceiptPdfBuffer,
  generateNextVoucherNo,
  getExpenseById,
  queryExpenses,
  type ExpenseFilterParams,
} from './server/expenses';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

app.use(express.json({ limit: '8mb' }));

type AsyncRouteHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => Promise<unknown> | unknown;

function asyncHandler(fn: AsyncRouteHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

app.use(
  '/api',
  asyncHandler(async (_req: Request, _res: Response, next: NextFunction) => {
    await ensureDatabaseInitialized();
    next();
  })
);

const requireAuth = createAuthMiddleware(loadUserById);

function parsePositiveInt(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || !canManageAdminBills(req.user.role)) {
    res.status(403).json({
      error: 'Akses ditolak: Fitur edit dan hapus tagihan hanya tersedia untuk peran Super Admin.',
    });
    return;
  }
  next();
}

// Health & Public School Info (for Login Screen)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get(
  '/api/public/school',
  asyncHandler(async (_req: Request, res: Response) => {
    const profile = await getSchoolProfile();
    res.json({
      schoolName: profile.schoolName,
      foundationName: profile.foundationName,
      city: profile.city,
      logoData: profile.logoData,
    });
  })
);

// Auth Routes
app.post(
  '/api/auth/login',
  asyncHandler(async (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const row = await db.get<{
      id: number;
      username: string;
      name: string;
      email: string;
      password_hash: string;
      role: UserRole;
      assigned_campus: number | null;
      nip_niy: string;
      is_active: number;
    }>(
      `SELECT id, username, name, email, password_hash, role, assigned_campus, nip_niy, is_active
       FROM users WHERE username = ? OR email = ? LIMIT 1`,
      username,
      username
    );

    if (!row || row.is_active !== 1 || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Username atau password salah, atau akun dinonaktifkan.' });
      return;
    }

    const user = await loadUserById(row.id);
    if (!user) {
      res.status(401).json({ error: 'Akun tidak valid.' });
      return;
    }

    const token = signAuthToken(user.id);
    await logActivity(user, 'LOGIN', 'Auth', `Pengguna ${user.username} masuk ke sistem.`);

    res.json({ token, user });
  })
);

app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
  res.json({ user: req.user });
});

app.post(
  '/api/auth/logout',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    if (req.user) {
      await logActivity(req.user, 'LOGOUT', 'Auth', `Pengguna ${req.user.username} keluar dari sistem.`);
    }
    res.json({ ok: true });
  })
);

app.put(
  '/api/profile/background',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const body = req.body || {};

    if (body.reset === true) {
      await db.run('UPDATE users SET dashboard_background = NULL WHERE id = ?', user.id);
      await logActivity(user, 'UPDATE_DASHBOARD_BG', 'Tampilan', 'Mereset background dashboard ke pengaturan default.');
      res.json({ dashboardBackground: null });
      return;
    }

    const mode = body.mode;
    if (mode !== 'preset' && mode !== 'solid' && mode !== 'image') {
      res.status(400).json({ error: 'Mode background tidak valid.' });
      return;
    }

    const config: DashboardBackgroundConfig = {
      mode,
      showOrbs: body.showOrbs !== false,
    };

    if (mode === 'preset') {
      config.presetId = String(body.presetId || 'midnight-slate').slice(0, 60);
    } else if (mode === 'solid') {
      const color = String(body.solidColor || '#0f172a').trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
        res.status(400).json({ error: 'Format warna hex tidak valid (contoh: #0f172a).' });
        return;
      }
      config.solidColor = color;
    } else if (mode === 'image') {
      const img = String(body.imageData || '').trim();
      const isDataImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(img);
      const isSafeUrl = /^https?:\/\/.+/i.test(img) || img.startsWith('/assets/');
      if (!img || (!isDataImage && !isSafeUrl)) {
        res.status(400).json({
          error: 'Gambar background harus berupa unggahan gambar (PNG/JPG/WEBP) atau URL http/https yang valid.',
        });
        return;
      }
      if (img.length > 4_000_000) {
        res.status(413).json({ error: 'Ukuran gambar terlalu besar. Maksimal sekitar 2.5 MB.' });
        return;
      }
      config.imageData = img;
      const opacity = Number(body.overlayOpacity);
      config.overlayOpacity = Number.isFinite(opacity)
        ? Math.max(0, Math.min(85, Math.round(opacity)))
        : 55;
    }

    await db.run('UPDATE users SET dashboard_background = ? WHERE id = ?', JSON.stringify(config), user.id);
    await logActivity(
      user,
      'UPDATE_DASHBOARD_BG',
      'Tampilan',
      `Mengubah background dashboard pribadi ke mode ${mode}.`
    );
    res.json({ dashboardBackground: config });
  })
);

// Shared Authenticated Metadata
app.get(
  '/api/meta',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const classSql =
      user.role === 'bendahara_spp_1'
        ? 'SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id WHERE c.campus = 1 ORDER BY c.name ASC'
        : user.role === 'bendahara_spp_2'
        ? 'SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id WHERE c.campus = 2 ORDER BY c.name ASC'
        : 'SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id ORDER BY c.campus ASC, c.name ASC';

    const [academicYears, majors, classes, schoolProfile] = await Promise.all([
      db.all('SELECT id, name, is_active as isActive FROM academic_years ORDER BY id DESC'),
      db.all('SELECT id, code, name FROM majors ORDER BY name ASC'),
      db.all(classSql),
      getSchoolProfile(),
    ]);

    res.json({
      academicYears,
      majors,
      classes,
      schoolProfile,
    });
  })
);

// Dashboard Summary (Scoped to User Role / Campus)
app.get(
  '/api/dashboard',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const defaultScope: ReportScope =
      user.role === 'super_admin' || user.effectivePermissions.includes('module_reports')
        ? 'terpadu'
        : user.role === 'bendahara_ppdb'
        ? 'ppdb'
        : user.role === 'bendahara_spp_1'
        ? 'spp_1'
        : user.role === 'bendahara_spp_2'
        ? 'spp_2'
        : 'pengembangan';

    let recentPaymentsSql = `
      SELECT 'PPDB' as category, p.receipt_no as receiptNo, p.amount, p.payment_date as paymentDate,
             p.payment_method as paymentMethod, s.full_name as studentName, s.campus, c.name as className
      FROM ppdb_payments p
      JOIN ppdb_orders o ON o.id = p.order_id
      JOIN students s ON s.id = o.student_id
      JOIN classes c ON c.id = s.class_id
    `;

    let billPaymentsSql = `
      SELECT CASE WHEN b.bill_type = 'spp' THEN 'SPP' ELSE 'Pengembangan' END as category,
             bp.receipt_no as receiptNo, bp.amount, bp.payment_date as paymentDate,
             bp.payment_method as paymentMethod, s.full_name as studentName, s.campus, c.name as className
      FROM bill_payments bp
      JOIN bills b ON b.id = bp.bill_id
      JOIN students s ON s.id = b.student_id
      JOIN classes c ON c.id = s.class_id
    `;

    if (user.role === 'bendahara_spp_1') {
      billPaymentsSql += " WHERE s.campus = 1 AND b.bill_type = 'spp'";
      recentPaymentsSql += ' WHERE 1=0';
    } else if (user.role === 'bendahara_spp_2') {
      billPaymentsSql += " WHERE s.campus = 2 AND b.bill_type = 'spp'";
      recentPaymentsSql += ' WHERE 1=0';
    } else if (user.role === 'bendahara_ppdb' && !user.effectivePermissions.includes('module_pengembangan')) {
      billPaymentsSql += ' WHERE 1=0';
    } else if (user.role === 'bendahara_pengembangan') {
      billPaymentsSql += " WHERE b.bill_type = 'pengembangan'";
      recentPaymentsSql += ' WHERE 1=0';
    }

    const [report, recentPayments] = await Promise.all([
      queryIntegratedReport({ scope: defaultScope }, user),
      db.all(
        `SELECT * FROM (
           ${recentPaymentsSql}
           UNION ALL
           ${billPaymentsSql}
         ) ORDER BY paymentDate DESC LIMIT 10`
      ),
    ]);

    res.json({
      totals: report.totals,
      classRecap: report.classRecap,
      recentPayments,
    });
  })
);

// ========================
// SUPER ADMIN: USERS & RBAC
// ========================
app.get(
  '/api/admin/users',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (_req: Request, res: Response) => {
    const [rows, perms] = await Promise.all([
      db.all<{
        id: number;
        username: string;
        name: string;
        email: string;
        role: UserRole;
        assigned_campus: number | null;
        nip_niy: string;
        is_active: number;
        created_at: string;
      }>(
        `SELECT id, username, name, email, role, assigned_campus, nip_niy, is_active, created_at
         FROM users ORDER BY id ASC`
      ),
      db.all<{ user_id: number; permission_key: PermissionKey }>(
        'SELECT user_id, permission_key FROM user_permissions'
      ),
    ]);

    const permMap = new Map<number, PermissionKey[]>();
    for (const p of perms) {
      const arr = permMap.get(p.user_id) || [];
      arr.push(p.permission_key);
      permMap.set(p.user_id, arr);
    }

    const users = rows.map((r) => {
      const custom = permMap.get(r.id) || [];
      return {
        id: r.id,
        username: r.username,
        name: r.name,
        email: r.email,
        role: r.role,
        assignedCampus: r.assigned_campus === 1 || r.assigned_campus === 2 ? r.assigned_campus : null,
        nipNiy: r.nip_niy,
        signatureData: null,
        isActive: r.is_active === 1,
        customPermissions: custom,
        effectivePermissions: resolveEffectivePermissions(r.role, custom),
        createdAt: r.created_at,
      };
    });

    res.json({ users });
  })
);

app.post(
  '/api/admin/users',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (req: Request, res: Response) => {
    const { username, name, email, password, role, assignedCampus, nipNiy } = req.body || {};
    if (!username || !name || !email || !password || !role) {
      res.status(400).json({ error: 'Username, nama, email, password, dan role wajib diisi.' });
      return;
    }

    const validRoles: UserRole[] = [
      'super_admin',
      'bendahara_ppdb',
      'bendahara_spp_1',
      'bendahara_spp_2',
      'bendahara_pengembangan',
    ];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }

    const campusVal =
      role === 'bendahara_spp_1'
        ? 1
        : role === 'bendahara_spp_2'
        ? 2
        : assignedCampus === 1 || assignedCampus === 2
        ? assignedCampus
        : null;

    try {
      const result = await db.run(
        `INSERT INTO users (username, name, email, password_hash, role, assigned_campus, nip_niy)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        String(username).trim(),
        String(name).trim(),
        String(email).trim(),
        hashPassword(String(password)),
        role,
        campusVal,
        String(nipNiy || '-').trim()
      );

      await logActivity(req.user!, 'CREATE_USER', 'Admin RBAC', `Menambahkan akun ${username} (${role}).`);
      res.status(201).json({ id: result.lastInsertRowid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Username atau email sudah digunakan.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menyimpan akun pengguna.' });
    }
  })
);

app.put(
  '/api/admin/users/:id',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID user tidak valid.' });
      return;
    }

    const existing = await db.get<{
      id: number;
      username: string;
      name: string;
      email: string;
      role: UserRole;
      assigned_campus: number | null;
      nip_niy: string;
      is_active: number;
    }>(
      'SELECT id, username, name, email, role, assigned_campus, nip_niy, is_active FROM users WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }

    const { username, name, email, role, assignedCampus, nipNiy, isActive, password } = req.body || {};
    const nextUsername = username !== undefined ? String(username).trim() : existing.username;
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    const nextEmail = email !== undefined ? String(email).trim() : existing.email;
    const nextRole = (role !== undefined ? role : existing.role) as UserRole;

    if (!nextUsername || nextUsername.length < 3 || !nextName || !nextEmail) {
      res.status(400).json({ error: 'Username (min. 3 karakter), nama, dan email wajib diisi.' });
      return;
    }

    const validRoles: UserRole[] = [
      'super_admin',
      'bendahara_ppdb',
      'bendahara_spp_1',
      'bendahara_spp_2',
      'bendahara_pengembangan',
    ];
    if (!validRoles.includes(nextRole)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }

    if (password !== undefined && String(password).length > 0 && String(password).length < 6) {
      res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }

    const campusVal =
      nextRole === 'bendahara_spp_1'
        ? 1
        : nextRole === 'bendahara_spp_2'
        ? 2
        : assignedCampus === 1 || assignedCampus === 2
        ? assignedCampus
        : null;

    try {
      await db.run(
        `UPDATE users SET username = ?, name = ?, email = ?, role = ?, assigned_campus = ?, nip_niy = ?, is_active = ?
         WHERE id = ?`,
        nextUsername,
        nextName,
        nextEmail,
        nextRole,
        campusVal,
        String(nipNiy !== undefined ? nipNiy : existing.nip_niy || '-').trim() || '-',
        isActive === false ? 0 : 1,
        id
      );

      if (password && String(password).length >= 6) {
        await db.run(
          'UPDATE users SET password_hash = ? WHERE id = ?',
          hashPassword(String(password)),
          id
        );
      }

      await logActivity(
        req.user!,
        'UPDATE_USER',
        'Admin RBAC',
        `Memperbarui akun @${nextUsername} (${nextName}).`
      );
      res.json({ ok: true, user: await loadUserById(id) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Username atau email sudah digunakan akun lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui akun pengguna.' });
    }
  })
);

app.put(
  '/api/admin/users/:id/reset-password',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID user tidak valid.' });
      return;
    }

    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }

    const existing = await db.get<{ id: number; username: string; name: string }>(
      'SELECT id, username, name FROM users WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }

    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), id);

    await logActivity(
      req.user!,
      'RESET_PASSWORD',
      'Admin RBAC',
      `Mereset kata sandi akun @${existing.username} (${existing.name}).`
    );
    res.json({ ok: true });
  })
);

app.put(
  '/api/admin/users/:id/permissions',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID user tidak valid.' });
      return;
    }

    const permissions = Array.isArray(req.body?.permissions)
      ? (req.body.permissions as PermissionKey[])
      : [];

    const validPerms = new Set<PermissionKey>([
      'module_ppdb',
      'module_spp_campus_1',
      'module_spp_campus_2',
      'module_pengembangan',
      'module_import',
      'module_reports',
      'module_master_data',
      'module_user_rbac',
    ]);

    const cleanPerms = permissions.filter((p) => validPerms.has(p));

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM user_permissions WHERE user_id = ?', id);
      for (const p of cleanPerms) {
        await tx.run(
          'INSERT INTO user_permissions (user_id, permission_key, granted_by) VALUES (?, ?, ?)',
          id,
          p,
          req.user!.id
        );
      }
    });

    await logActivity(
      req.user!,
      'UPDATE_PERMISSIONS',
      'Admin RBAC',
      `Mengubah delegasi hak akses dinamis untuk user ID ${id}: ${cleanPerms.join(', ') || 'Default Role'}.`
    );

    res.json({ ok: true, user: await loadUserById(id) });
  })
);

app.delete(
  '/api/admin/users/:id',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID user tidak valid.' });
      return;
    }
    if (id === req.user!.id) {
      res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang aktif digunakan.' });
      return;
    }
    await db.run('DELETE FROM users WHERE id = ?', id);
    await logActivity(req.user!, 'DELETE_USER', 'Admin RBAC', `Menghapus akun ID ${id}.`);
    res.json({ ok: true });
  })
);

// ========================
// SUPER ADMIN: SCHOOL PROFILE & MASTER DATA
// ========================
app.get(
  '/api/admin/school-profile',
  requireAuth,
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({ profile: await getSchoolProfile() });
  })
);

app.put(
  '/api/admin/school-profile',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const p = req.body || {};
    const existing = await getSchoolProfile();

    const resolveNullableImage = (incoming: unknown, current: string | null): string | null => {
      if (incoming === null) return null;
      if (typeof incoming === 'string') {
        const trimmed = incoming.trim();
        return trimmed ? trimmed : null;
      }
      return current;
    };

    const nextLogo = resolveNullableImage(p.logoData, existing.logoData);
    const nextHmSig = resolveNullableImage(p.headmasterSignatureData, existing.headmasterSignatureData);
    const nextTrSig = resolveNullableImage(p.treasurerSignatureData, existing.treasurerSignatureData);
    const nextStamp = resolveNullableImage(p.stampData, existing.stampData);
    const nextLayout =
      p.signatureLayout !== undefined
        ? normalizeSignatureLayout(p.signatureLayout)
        : normalizeSignatureLayout(existing.signatureLayout);

    await db.run(
      `UPDATE school_profile SET
         school_name = ?, foundation_name = ?, npsn = ?, address = ?, phone = ?,
         email = ?, website = ?, city = ?, headmaster_name = ?, headmaster_nip = ?,
         main_treasurer_name = ?, main_treasurer_nip = ?,
         logo_data = ?,
         headmaster_signature_data = ?,
         treasurer_signature_data = ?,
         stamp_data = ?,
         signature_layout = ?,
         updated_at = datetime('now')
       WHERE id = 1`,
      String(p.schoolName ?? existing.schoolName).trim(),
      String(p.foundationName ?? existing.foundationName).trim(),
      String(p.npsn ?? existing.npsn).trim(),
      String(p.address ?? existing.address).trim(),
      String(p.phone ?? existing.phone).trim(),
      String(p.email ?? existing.email).trim(),
      String(p.website ?? existing.website).trim(),
      String(p.city ?? existing.city).trim(),
      String(p.headmasterName ?? existing.headmasterName).trim(),
      String(p.headmasterNip ?? existing.headmasterNip).trim(),
      String(p.mainTreasurerName ?? existing.mainTreasurerName).trim(),
      String(p.mainTreasurerNip ?? existing.mainTreasurerNip).trim(),
      nextLogo,
      nextHmSig,
      nextTrSig,
      nextStamp,
      JSON.stringify(nextLayout)
    );

    await logActivity(
      req.user!,
      'UPDATE_SCHOOL_PROFILE',
      'Master Data',
      'Memperbarui profil sekolah, kop surat, gambar TTD/stempel, dan tata letak tanda tangan.'
    );
    res.json({ profile: await getSchoolProfile() });
  })
);

app.get(
  '/api/admin/students',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const campusFilter = parsePositiveInt(req.query.campus);
    const classFilter = parsePositiveInt(req.query.classId);
    const search = String(req.query.q || '').trim().toLowerCase();

    const where: string[] = ['1=1'];
    const params: unknown[] = [];

    if (user.role === 'bendahara_spp_1') {
      where.push('s.campus = 1');
    } else if (user.role === 'bendahara_spp_2') {
      where.push('s.campus = 2');
    } else if (campusFilter === 1 || campusFilter === 2) {
      where.push('s.campus = ?');
      params.push(campusFilter);
    }

    if (classFilter) {
      where.push('s.class_id = ?');
      params.push(classFilter);
    }
    if (search) {
      where.push('(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR s.nis LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const students = await db.all(
      `SELECT s.id, s.nisn, s.nis, s.full_name as fullName, s.gender, s.campus,
              s.class_id as classId, c.name as className, c.grade_level as gradeLevel,
              s.major_id as majorId, m.code as majorCode, m.name as majorName,
              s.academic_year_id as academicYearId, ay.name as academicYearName,
              s.parent_name as parentName, s.parent_phone as parentPhone,
              s.is_ppdb_new as isPpdbNew, s.status, s.created_at as createdAt
       FROM students s
       JOIN classes c ON c.id = s.class_id
       JOIN majors m ON m.id = s.major_id
       JOIN academic_years ay ON ay.id = s.academic_year_id
       WHERE ${where.join(' AND ')}
       ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`,
      ...params
    );

    res.json({ students });
  })
);

app.get(
  '/api/admin/students/export',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (_req: Request, res: Response) => {
    const buf = await exportStudentsBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Data_Siswa_${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.send(buf);
  })
);

app.post(
  '/api/admin/students',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const b = req.body || {};
    if (!b.nisn || !b.fullName || !b.classId || !b.majorId || !b.academicYearId) {
      res.status(400).json({ error: 'Data siswa wajib dilengkapi (NISN, Nama, Kelas, Jurusan, Tahun Ajaran).' });
      return;
    }

    const cls = await db.get<{ campus: CampusNumber }>(
      'SELECT campus FROM classes WHERE id = ?',
      Number(b.classId)
    );
    const campus = b.campus === 1 || b.campus === 2 ? b.campus : cls?.campus || 1;

    try {
      const result = await db.run(
        `INSERT INTO students (
           nisn, nis, full_name, gender, campus, class_id, major_id, academic_year_id,
           parent_name, parent_phone, is_ppdb_new, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif')`,
        String(b.nisn).trim(),
        String(b.nis || String(b.nisn).slice(-6)).trim(),
        String(b.fullName).trim(),
        b.gender === 'P' ? 'P' : 'L',
        campus,
        Number(b.classId),
        Number(b.majorId),
        Number(b.academicYearId),
        String(b.parentName || '-').trim(),
        String(b.parentPhone || '-').trim(),
        b.isPpdbNew ? 1 : 0
      );
      await logActivity(req.user!, 'CREATE_STUDENT', 'Master Data', `Menambahkan siswa ${b.fullName} (NISN: ${b.nisn}).`);
      res.status(201).json({ id: result.lastInsertRowid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'NISN sudah terdaftar.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menambahkan data siswa.' });
    }
  })
);

app.put(
  '/api/admin/students/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID siswa tidak valid.' });
      return;
    }
    const existing = await db.get<{
      id: number;
      class_id: number;
      major_id: number;
      academic_year_id: number;
      campus: CampusNumber;
    }>('SELECT id, class_id, major_id, academic_year_id, campus FROM students WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
      return;
    }

    const b = req.body || {};
    const nisn = String(b.nisn || '').trim();
    const fullName = String(b.fullName || '').trim();
    const classId = parsePositiveInt(b.classId) || existing.class_id;
    if (!nisn || !fullName) {
      res.status(400).json({ error: 'NISN dan Nama Lengkap siswa wajib diisi.' });
      return;
    }

    const cls = await db.get<{
      id: number;
      major_id: number;
      campus: CampusNumber;
      academic_year_id: number;
    }>('SELECT id, major_id, campus, academic_year_id FROM classes WHERE id = ?', classId);
    if (!cls) {
      res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });
      return;
    }

    const majorId = parsePositiveInt(b.majorId) || cls.major_id || existing.major_id;
    const academicYearId = parsePositiveInt(b.academicYearId) || cls.academic_year_id || existing.academic_year_id;
    const campus: CampusNumber = b.campus === 1 || b.campus === 2 ? b.campus : cls.campus;
    const statusVal =
      b.status === 'lulus' || b.status === 'pindah' || b.status === 'aktif' ? b.status : 'aktif';

    try {
      await db.run(
        `UPDATE students SET nisn = ?, nis = ?, full_name = ?, gender = ?, campus = ?,
         class_id = ?, major_id = ?, academic_year_id = ?, parent_name = ?, parent_phone = ?,
         is_ppdb_new = ?, status = ? WHERE id = ?`,
        nisn,
        String(b.nis || nisn.slice(-6)).trim(),
        fullName,
        b.gender === 'P' ? 'P' : 'L',
        campus,
        classId,
        majorId,
        academicYearId,
        String(b.parentName || '-').trim(),
        String(b.parentPhone || '-').trim(),
        b.isPpdbNew ? 1 : 0,
        statusVal,
        id
      );
      await logActivity(req.user!, 'UPDATE_STUDENT', 'Master Data', `Memperbarui siswa ${fullName} (NISN: ${nisn}).`);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'NISN sudah digunakan siswa lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui data siswa.' });
    }
  })
);

app.delete(
  '/api/admin/students/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID siswa tidak valid.' });
      return;
    }
    await db.run('DELETE FROM students WHERE id = ?', id);
    await logActivity(req.user!, 'DELETE_STUDENT', 'Master Data', `Menghapus siswa ID ${id}.`);
    res.json({ ok: true });
  })
);

app.post(
  '/api/admin/majors',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const name = String(req.body?.name || '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
      return;
    }
    try {
      const r = await db.run('INSERT INTO majors (code, name) VALUES (?, ?)', code, name);
      await logActivity(req.user!, 'CREATE_MAJOR', 'Master Data', `Menambahkan jurusan ${code} - ${name}.`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Kode jurusan sudah ada.' });
    }
  })
);

app.put(
  '/api/admin/majors/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID jurusan tidak valid.' });
      return;
    }
    const code = String(req.body?.code || '').trim().toUpperCase();
    const name = String(req.body?.name || '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
      return;
    }
    const existing = await db.get('SELECT id FROM majors WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Jurusan tidak ditemukan.' });
      return;
    }
    try {
      await db.run('UPDATE majors SET code = ?, name = ? WHERE id = ?', code, name, id);
      await logActivity(req.user!, 'UPDATE_MAJOR', 'Master Data', `Memperbarui jurusan ID ${id}: ${code} - ${name}.`);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: 'Kode jurusan sudah digunakan jurusan lain.' });
    }
  })
);

app.delete(
  '/api/admin/majors/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID jurusan tidak valid.' });
      return;
    }
    const [classRefRow, studentRefRow] = await Promise.all([
      db.get<{ c: number }>('SELECT COUNT(*) as c FROM classes WHERE major_id = ?', id),
      db.get<{ c: number }>('SELECT COUNT(*) as c FROM students WHERE major_id = ?', id),
    ]);
    const classRef = classRefRow?.c || 0;
    const studentRef = studentRefRow?.c || 0;
    if (classRef > 0 || studentRef > 0) {
      res.status(409).json({
        error: `Jurusan tidak dapat dihapus karena masih digunakan oleh ${classRef} kelas dan ${studentRef} siswa.`,
      });
      return;
    }
    await db.run('DELETE FROM majors WHERE id = ?', id);
    await logActivity(req.user!, 'DELETE_MAJOR', 'Master Data', `Menghapus jurusan ID ${id}.`);
    res.json({ ok: true });
  })
);

app.post(
  '/api/admin/classes',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, gradeLevel, majorId, campus, academicYearId } = req.body || {};
    if (!name || !gradeLevel || !majorId || !academicYearId) {
      res.status(400).json({ error: 'Nama kelas, tingkat, jurusan, dan tahun ajaran wajib diisi.' });
      return;
    }
    try {
      const r = await db.run(
        'INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)',
        String(name).trim(),
        String(gradeLevel).trim(),
        Number(majorId),
        campus === 2 ? 2 : 1,
        Number(academicYearId)
      );
      await logActivity(req.user!, 'CREATE_CLASS', 'Master Data', `Menambahkan kelas ${name} (Kampus ${campus === 2 ? 2 : 1}).`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Kelas tersebut sudah terdaftar pada tahun ajaran ini.' });
    }
  })
);

app.put(
  '/api/admin/classes/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID kelas tidak valid.' });
      return;
    }
    const existing = await db.get<{ id: number; academic_year_id: number }>(
      'SELECT id, academic_year_id FROM classes WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }

    const name = String(req.body?.name || '').trim();
    const gradeLevel = String(req.body?.gradeLevel || name.split(' ')[0] || '').trim();
    const majorId = parsePositiveInt(req.body?.majorId);
    const campusVal = req.body?.campus === 2 ? 2 : 1;
    const academicYearId = parsePositiveInt(req.body?.academicYearId) || existing.academic_year_id;

    if (!name || !gradeLevel || !majorId) {
      res.status(400).json({ error: 'Nama kelas, tingkat, dan jurusan wajib diisi.' });
      return;
    }

    try {
      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE classes SET name = ?, grade_level = ?, major_id = ?, campus = ?, academic_year_id = ?
           WHERE id = ?`,
          name,
          gradeLevel,
          majorId,
          campusVal,
          academicYearId,
          id
        );

        await tx.run(
          'UPDATE students SET campus = ?, major_id = ? WHERE class_id = ?',
          campusVal,
          majorId,
          id
        );
      });

      await logActivity(
        req.user!,
        'UPDATE_CLASS',
        'Master Data',
        `Memperbarui kelas ID ${id}: ${name} (Kampus ${campusVal}).`
      );
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: 'Nama kelas tersebut sudah terdaftar pada tahun ajaran ini.' });
    }
  })
);

app.delete(
  '/api/admin/classes/:id',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID kelas tidak valid.' });
      return;
    }
    const existing = await db.get<{ id: number; name: string }>(
      'SELECT id, name FROM classes WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }

    const studentCountRow = await db.get<{ c: number }>(
      'SELECT COUNT(*) as c FROM students WHERE class_id = ?',
      id
    );
    const studentCount = studentCountRow?.c || 0;
    if (studentCount > 0) {
      res.status(409).json({
        error: `Kelas ${existing.name} tidak dapat dihapus karena masih memiliki ${studentCount} siswa terdaftar. Pindahkan atau hapus siswa di kelas ini terlebih dahulu.`,
      });
      return;
    }

    await db.run('DELETE FROM classes WHERE id = ?', id);
    await logActivity(req.user!, 'DELETE_CLASS', 'Master Data', `Menghapus kelas ${existing.name} (ID ${id}).`);
    res.json({ ok: true });
  })
);

app.post(
  '/api/admin/academic-years',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const isActive = Boolean(req.body?.isActive);
    if (!name) {
      res.status(400).json({ error: 'Nama tahun ajaran wajib diisi (misal 2027/2028).' });
      return;
    }
    try {
      const id = await db.transaction(async (tx) => {
        if (isActive) {
          await tx.run('UPDATE academic_years SET is_active = 0');
        }
        const inserted = await tx.run(
          'INSERT INTO academic_years (name, is_active) VALUES (?, ?)',
          name,
          isActive ? 1 : 0
        );
        return inserted.lastInsertRowid;
      });
      await logActivity(req.user!, 'CREATE_ACADEMIC_YEAR', 'Master Data', `Menambahkan tahun ajaran ${name}.`);
      res.status(201).json({ id });
    } catch {
      res.status(409).json({ error: 'Tahun ajaran sudah terdaftar.' });
    }
  })
);

app.put(
  '/api/admin/academic-years/:id/activate',
  requireAuth,
  requirePermission('module_master_data'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID tidak valid.' });
      return;
    }
    await db.transaction(async (tx) => {
      await tx.run('UPDATE academic_years SET is_active = 0');
      await tx.run('UPDATE academic_years SET is_active = 1 WHERE id = ?', id);
    });
    res.json({ ok: true });
  })
);

app.get(
  '/api/admin/logs',
  requireAuth,
  requirePermission('module_user_rbac'),
  asyncHandler(async (_req: Request, res: Response) => {
    const logs = await db.all(
      `SELECT id, user_id as userId, user_name as userName, role, action, module, details, created_at as createdAt
       FROM activity_logs ORDER BY id DESC LIMIT 100`
    );
    res.json({ logs });
  })
);

app.get('/api/admin/schema', requireAuth, requirePermission('module_user_rbac'), (_req: Request, res: Response) => {
  res.json({ sql: SCHEMA_SQL });
});

// ========================
// SUPER ADMIN ONLY: KELOLA & HAPUS TAGIHAN SISWA
// ========================
app.get(
  '/api/admin/bills',
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const billType = String(req.query.billType || '').trim();
    const campus = parsePositiveInt(req.query.campus);
    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    const billWhere: string[] = ['1=1'];
    const billParams: unknown[] = [];

    if (billType === 'spp' || billType === 'pengembangan') {
      billWhere.push('b.bill_type = ?');
      billParams.push(billType);
    }
    if (campus === 1 || campus === 2) {
      billWhere.push('s.campus = ?');
      billParams.push(campus);
    }
    if (status) {
      billWhere.push('b.status = ?');
      billParams.push(status);
    }
    if (q) {
      billWhere.push('(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR LOWER(b.title) LIKE ?)');
      billParams.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const ppdbWhere: string[] = ['1=1'];
    const ppdbParams: unknown[] = [];
    if (campus === 1 || campus === 2) {
      ppdbWhere.push('s.campus = ?');
      ppdbParams.push(campus);
    }
    if (status) {
      ppdbWhere.push('o.status = ?');
      ppdbParams.push(status);
    }
    if (q) {
      ppdbWhere.push('(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR LOWER(o.scholarship_name) LIKE ?)');
      ppdbParams.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const [billRows, ppdbRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${billWhere.join(' AND ')}
         ORDER BY b.id DESC`,
        ...billParams
      ),
      db.all<Record<string, unknown>>(
        `SELECT o.id, o.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, c.name as className, m.name as majorName,
                o.academic_year_id as academicYearId, o.total_uniform_amount as totalUniformAmount,
                o.scholarship_name as scholarshipName, o.scholarship_amount as scholarshipAmount,
                o.net_bill_amount as netBillAmount, o.paid_amount as paidAmount,
                o.status, o.notes, o.updated_at as updatedAt
         FROM ppdb_orders o
         JOIN students s ON s.id = o.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${ppdbWhere.join(' AND ')}
         ORDER BY o.id DESC`,
        ...ppdbParams
      ),
    ]);

    const bills = billRows.map((r) => ({
      ...r,
      remainingAmount: Math.max(0, Number(r.amount) - Number(r.paidAmount)),
    }));

    const ppdbOrders = ppdbRows.map((o) => ({
      ...o,
      remainingAmount: Math.max(0, Number(o.netBillAmount) - Number(o.paidAmount)),
    }));

    res.json({ bills, ppdbOrders });
  })
);

app.put(
  '/api/admin/bills/:id',
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const billId = parsePositiveInt(req.params.id);
    if (!billId) {
      res.status(400).json({ error: 'ID tagihan tidak valid.' });
      return;
    }

    const existing = await db.get<{
      id: number;
      title: string;
      amount: number;
      paid_amount: number;
      bill_type: 'spp' | 'pengembangan';
      billing_month: number | null;
      billing_year: number;
      due_date: string;
      full_name: string;
    }>(
      `SELECT b.id, b.title, b.amount, b.paid_amount, b.bill_type, b.billing_month, b.billing_year, b.due_date,
              s.full_name
       FROM bills b
       JOIN students s ON s.id = b.student_id
       WHERE b.id = ?`,
      billId
    );

    if (!existing) {
      res.status(404).json({ error: 'Tagihan siswa tidak ditemukan.' });
      return;
    }

    const b = req.body || {};
    const title = String(b.title ?? existing.title).trim();
    const amount = Math.round(Number(b.amount ?? existing.amount));
    const billType: 'spp' | 'pengembangan' =
      b.billType === 'spp' || b.billType === 'pengembangan' ? b.billType : existing.bill_type;
    const billingYear = parsePositiveInt(b.billingYear) || existing.billing_year;
    const billingMonth =
      billType === 'spp'
        ? parsePositiveInt(b.billingMonth) || existing.billing_month || 1
        : b.billingMonth === null || b.billingMonth === ''
        ? null
        : parsePositiveInt(b.billingMonth);
    const dueDate = String(b.dueDate ?? existing.due_date).trim() || existing.due_date;

    if (!title) {
      res.status(400).json({ error: 'Judul tagihan wajib diisi.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Nominal tagihan harus lebih dari 0.' });
      return;
    }
    if (amount < existing.paid_amount) {
      res.status(400).json({
        error: `Nominal tagihan tidak boleh lebih kecil dari jumlah yang sudah dibayar (Rp ${existing.paid_amount}).`,
      });
      return;
    }

    const nextStatus = computePaymentStatus(amount, existing.paid_amount);

    await db.run(
      `UPDATE bills
       SET bill_type = ?, title = ?, amount = ?, billing_month = ?, billing_year = ?, due_date = ?, status = ?
       WHERE id = ?`,
      billType,
      title,
      amount,
      billingMonth,
      billingYear,
      dueDate,
      nextStatus,
      billId
    );

    await logActivity(
      req.user!,
      'ADMIN_UPDATE_BILL',
      'Admin Tagihan',
      `Memperbarui tagihan ${existing.full_name}: "${title}" (Rp ${amount}).`
    );

    res.json({ ok: true, status: nextStatus });
  })
);

app.delete(
  '/api/admin/bills/:id',
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const billId = parsePositiveInt(req.params.id);
    if (!billId) {
      res.status(400).json({ error: 'ID tagihan tidak valid.' });
      return;
    }

    const existing = await db.get<{
      id: number;
      title: string;
      amount: number;
      bill_type: string;
      full_name: string;
    }>(
      `SELECT b.id, b.title, b.amount, b.bill_type, s.full_name
       FROM bills b
       JOIN students s ON s.id = b.student_id
       WHERE b.id = ?`,
      billId
    );

    if (!existing) {
      res.status(404).json({ error: 'Tagihan siswa tidak ditemukan.' });
      return;
    }

    await db.run('DELETE FROM bills WHERE id = ?', billId);
    await logActivity(
      req.user!,
      'ADMIN_DELETE_BILL',
      'Admin Tagihan',
      `Menghapus tagihan ${existing.bill_type.toUpperCase()} "${existing.title}" milik ${existing.full_name} (Rp ${existing.amount}).`
    );
    res.json({ ok: true });
  })
);

app.put(
  '/api/admin/ppdb-orders/:id',
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'ID tagihan PPDB tidak valid.' });
      return;
    }

    const existing = await db.get<{
      id: number;
      total_uniform_amount: number;
      paid_amount: number;
      scholarship_name: string;
      scholarship_amount: number;
      notes: string;
      full_name: string;
    }>(
      `SELECT o.id, o.total_uniform_amount, o.paid_amount, o.scholarship_name, o.scholarship_amount, o.notes,
              s.full_name
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       WHERE o.id = ?`,
      orderId
    );

    if (!existing) {
      res.status(404).json({ error: 'Tagihan PPDB tidak ditemukan.' });
      return;
    }

    const scholarshipName = String(req.body?.scholarshipName ?? existing.scholarship_name).trim();
    const rawScholarship = Math.max(0, Math.round(Number(req.body?.scholarshipAmount ?? existing.scholarship_amount)));
    const notes = String(req.body?.notes ?? existing.notes).trim();

    const appliedScholarship = Math.min(existing.total_uniform_amount, rawScholarship);
    const netBillAmount = Math.max(0, existing.total_uniform_amount - appliedScholarship);

    if (netBillAmount < existing.paid_amount) {
      res.status(400).json({
        error: `Tagihan netto setelah beasiswa (Rp ${netBillAmount}) tidak boleh kurang dari nominal terbayar (Rp ${existing.paid_amount}).`,
      });
      return;
    }

    const status = computePaymentStatus(netBillAmount, existing.paid_amount);

    await db.run(
      `UPDATE ppdb_orders
       SET scholarship_name = ?, scholarship_amount = ?, net_bill_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
      scholarshipName,
      appliedScholarship,
      netBillAmount,
      status,
      notes,
      orderId
    );

    await logActivity(
      req.user!,
      'ADMIN_UPDATE_PPDB_ORDER',
      'Admin Tagihan',
      `Memperbarui tagihan PPDB ${existing.full_name} (netto Rp ${netBillAmount}).`
    );

    res.json({ ok: true, status });
  })
);

app.delete(
  '/api/admin/ppdb-orders/:id',
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'ID tagihan PPDB tidak valid.' });
      return;
    }

    const existing = await db.get<{ id: number; net_bill_amount: number; full_name: string }>(
      `SELECT o.id, o.net_bill_amount, s.full_name
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       WHERE o.id = ?`,
      orderId
    );

    if (!existing) {
      res.status(404).json({ error: 'Tagihan PPDB tidak ditemukan.' });
      return;
    }

    await db.run('DELETE FROM ppdb_orders WHERE id = ?', orderId);
    await logActivity(
      req.user!,
      'ADMIN_DELETE_PPDB_ORDER',
      'Admin Tagihan',
      `Menghapus tagihan seragam PPDB milik ${existing.full_name} (Rp ${existing.net_bill_amount}).`
    );
    res.json({ ok: true });
  })
);

// ========================
// MODUL 1: PPDB & SERAGAM (Bendahara 1 + Super Admin)
// ========================
app.get(
  '/api/ppdb/uniforms',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (_req: Request, res: Response) => {
    const rows = await db.all<{
      id: number;
      name: string;
      unit_price: number;
      available_sizes: string;
      is_active: number;
    }>('SELECT id, name, unit_price, available_sizes, is_active FROM uniform_items ORDER BY id ASC');
    const uniforms = rows.map((r) => ({
      id: r.id,
      name: r.name,
      unitPrice: r.unit_price,
      availableSizes: JSON.parse(r.available_sizes || '["S","M","L","XL"]'),
      isActive: r.is_active === 1,
    }));
    res.json({ uniforms });
  })
);

app.get('/api/ppdb/uniforms/template', requireAuth, requirePermission('module_ppdb'), (_req: Request, res: Response) => {
  const buf = buildUniformCatalogTemplateBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Template_Katalog_Seragam.xlsx"');
  res.send(buf);
});

app.get(
  '/api/ppdb/uniforms/export',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (_req: Request, res: Response) => {
    const buf = await exportUniformCatalogBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Katalog_Seragam_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  })
);

app.post(
  '/api/ppdb/uniforms/import',
  requireAuth,
  requirePermission('module_ppdb'),
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) untuk diunggah.' });
      return;
    }
    const result = await importUniformCatalogFromBuffer(req.file.buffer, req.user!);
    res.status(result.ok ? 200 : 422).json(result);
  })
);

app.post(
  '/api/ppdb/uniforms',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const unitPrice = Math.max(0, Math.round(Number(req.body?.unitPrice) || 0));
    const sizes = Array.isArray(req.body?.availableSizes)
      ? req.body.availableSizes
      : ['S', 'M', 'L', 'XL', 'XXL'];
    if (!name || unitPrice <= 0) {
      res.status(400).json({ error: 'Nama item seragam dan harga satuan valid wajib diisi.' });
      return;
    }
    try {
      const r = await db.run(
        'INSERT INTO uniform_items (name, unit_price, available_sizes) VALUES (?, ?, ?)',
        name,
        unitPrice,
        JSON.stringify(sizes)
      );
      await logActivity(req.user!, 'CREATE_UNIFORM', 'PPDB', `Menambahkan item seragam ${name}.`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Nama seragam sudah ada.' });
    }
  })
);

app.put(
  '/api/ppdb/uniforms/:id',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID seragam tidak valid.' });
      return;
    }
    const existing = await db.get<{ id: number; available_sizes: string }>(
      'SELECT id, available_sizes FROM uniform_items WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Item seragam tidak ditemukan.' });
      return;
    }

    const name = String(req.body?.name || '').trim();
    const unitPrice = Math.max(0, Math.round(Number(req.body?.unitPrice) || 0));
    if (!name || unitPrice <= 0) {
      res.status(400).json({ error: 'Nama item seragam dan harga satuan valid wajib diisi.' });
      return;
    }

    let availableSizesJson = existing.available_sizes;
    if (Array.isArray(req.body?.availableSizes)) {
      const cleaned = req.body.availableSizes
        .map((s: unknown) => String(s).trim())
        .filter((s: string) => s.length > 0);
      if (cleaned.length > 0) {
        availableSizesJson = JSON.stringify(cleaned);
      }
    }

    try {
      await db.run(
        'UPDATE uniform_items SET name = ?, unit_price = ?, available_sizes = ? WHERE id = ?',
        name,
        unitPrice,
        availableSizesJson,
        id
      );
      await logActivity(req.user!, 'UPDATE_UNIFORM', 'PPDB', `Mengubah item seragam ${name}.`);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: 'Nama item seragam sudah digunakan.' });
    }
  })
);

app.delete(
  '/api/ppdb/uniforms/:id',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID seragam tidak valid.' });
      return;
    }
    const existing = await db.get<{ id: number; name: string }>(
      'SELECT id, name FROM uniform_items WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Item seragam tidak ditemukan.' });
      return;
    }

    const usage = await db.get<{ c: number }>(
      'SELECT COUNT(*) as c FROM ppdb_order_items WHERE uniform_item_id = ?',
      id
    );
    if ((usage?.c || 0) > 0) {
      res.status(409).json({
        error: `Item "${existing.name}" sudah dipakai pada ${usage?.c} rincian pesanan siswa dan tidak dapat dihapus. Silakan edit nama atau harganya.`,
      });
      return;
    }

    await db.run('DELETE FROM uniform_items WHERE id = ?', id);
    await logActivity(req.user!, 'DELETE_UNIFORM', 'PPDB', `Menghapus item seragam ${existing.name}.`);
    res.json({ ok: true });
  })
);

app.get(
  '/api/ppdb/orders/template',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (_req: Request, res: Response) => {
    const buf = await buildPpdbOrderTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Template_Pesanan_Seragam.xlsx"');
    res.send(buf);
  })
);

app.get(
  '/api/ppdb/orders/export',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (_req: Request, res: Response) => {
    const buf = await exportPpdbOrdersBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Pesanan_Seragam_PPDB_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  })
);

app.post(
  '/api/ppdb/orders/import',
  requireAuth,
  requirePermission('module_ppdb'),
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) untuk diunggah.' });
      return;
    }
    const result = await importPpdbOrdersFromBuffer(req.file.buffer, req.user!);
    res.status(result.ok ? 200 : 422).json(result);
  })
);

app.get(
  '/api/ppdb/orders/global-template',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const campusParam = parsePositiveInt(req.query.campus);
    const buf = await buildGlobalUniformTemplateBuffer({
      campus: campusParam === 1 || campusParam === 2 ? campusParam : null,
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Template_Seragam_Global.xlsx"');
    res.send(buf);
  })
);

app.post(
  '/api/ppdb/orders/global-import',
  requireAuth,
  requirePermission('module_ppdb'),
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) atau CSV untuk diunggah.' });
      return;
    }
    const campusParam = parsePositiveInt(req.body?.defaultCampus);
    const result = await importGlobalUniformOrdersFromBuffer(req.file.buffer, req.user!, {
      defaultCampus: campusParam === 2 ? 2 : 1,
    });
    res.status(result.ok ? 200 : 422).json(result);
  })
);

app.post(
  '/api/ppdb/orders/global-bulk',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const defaultCampusRaw = parsePositiveInt(req.body?.defaultCampus);
    const defaultCampus: 1 | 2 = defaultCampusRaw === 2 ? 2 : 1;
    const defaultClassName = String(req.body?.defaultClassName || '').trim() || undefined;

    const result = await saveGlobalUniformOrders(rows, req.user!, {
      defaultCampus,
      defaultClassName,
      sourceLabel: 'Input Masal Seragam Global (Tabel UI)',
    });
    res.status(result.ok ? 200 : 422).json(result);
  })
);

app.get(
  '/api/ppdb/orders',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (_req: Request, res: Response) => {
    const [orders, allItems, allPayments] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT o.id, o.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, c.name as className, m.name as majorName, o.academic_year_id as academicYearId,
                o.total_uniform_amount as totalUniformAmount, o.scholarship_name as scholarshipName,
                o.scholarship_amount as scholarshipAmount, o.net_bill_amount as netBillAmount,
                o.paid_amount as paidAmount, o.status, o.notes, o.updated_at as updatedAt
         FROM ppdb_orders o
         JOIN students s ON s.id = o.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         ORDER BY o.updated_at DESC, o.id DESC`
      ),
      db.all<Record<string, unknown> & { orderId: number }>(
        `SELECT i.order_id as orderId, i.uniform_item_id as uniformItemId, u.name as uniformName, i.size,
                i.quantity, i.unit_price as unitPrice, i.subtotal
         FROM ppdb_order_items i
         JOIN uniform_items u ON u.id = i.uniform_item_id`
      ),
      db.all<Record<string, unknown> & { orderId: number }>(
        `SELECT p.order_id as orderId, p.id, p.amount, p.payment_date as paymentDate, p.payment_method as paymentMethod,
                p.receipt_no as receiptNo, COALESCE(u.name, 'Bendahara') as recordedByName, p.notes
         FROM ppdb_payments p
         LEFT JOIN users u ON u.id = p.recorded_by
         ORDER BY p.id DESC`
      ),
    ]);

    const itemsByOrder = new Map<number, Record<string, unknown>[]>();
    for (const item of allItems) {
      const orderId = Number(item.orderId);
      const { orderId: _omit, ...rest } = item;
      const list = itemsByOrder.get(orderId) || [];
      list.push(rest);
      itemsByOrder.set(orderId, list);
    }

    const paymentsByOrder = new Map<number, Record<string, unknown>[]>();
    for (const pay of allPayments) {
      const orderId = Number(pay.orderId);
      const { orderId: _omit, ...rest } = pay;
      const list = paymentsByOrder.get(orderId) || [];
      list.push(rest);
      paymentsByOrder.set(orderId, list);
    }

    const enriched = orders.map((o) => {
      const orderId = Number(o.id);
      const net = Number(o.netBillAmount) || 0;
      const paid = Number(o.paidAmount) || 0;
      return {
        ...o,
        remainingAmount: Math.max(0, net - paid),
        items: itemsByOrder.get(orderId) || [],
        payments: paymentsByOrder.get(orderId) || [],
      };
    });

    res.json({ orders: enriched });
  })
);

app.post(
  '/api/ppdb/orders',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const { studentId, items, scholarshipName, scholarshipAmount, notes } = req.body || {};
    const sId = parsePositiveInt(studentId);
    if (!sId || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Pilih siswa dan minimal 1 item seragam.' });
      return;
    }

    const [student, uniformRows] = await Promise.all([
      db.get<{ id: number; full_name: string; academic_year_id: number }>(
        'SELECT id, full_name, academic_year_id FROM students WHERE id = ?',
        sId
      ),
      db.all<{ id: number; name: string; unit_price: number }>(
        'SELECT id, name, unit_price FROM uniform_items'
      ),
    ]);

    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const uniformById = new Map<number, { id: number; name: string; unit_price: number }>(
      uniformRows.map((u) => [u.id, u])
    );

    const resolvedItems: PpdbOrderItemInput[] = [];
    for (const raw of items) {
      const uId = parsePositiveInt(raw.uniformItemId);
      const qty = Math.max(1, Math.floor(Number(raw.quantity) || 1));
      const size = String(raw.size || 'L').trim();
      if (!uId) continue;
      const uRow = uniformById.get(uId);
      if (!uRow) {
        res.status(400).json({ error: `Item seragam ID ${uId} tidak ditemukan.` });
        return;
      }
      resolvedItems.push({
        uniformItemId: uRow.id,
        uniformName: uRow.name,
        size,
        quantity: qty,
        unitPrice: uRow.unit_price,
      });
    }

    if (resolvedItems.length === 0) {
      res.status(400).json({ error: 'Daftar seragam tidak valid.' });
      return;
    }

    const totals = calculatePpdbTotals(resolvedItems, Number(scholarshipAmount) || 0);

    const orderId = await db.transaction(async (tx) => {
      const existing = await tx.get<{ id: number; paid_amount: number }>(
        'SELECT id, paid_amount FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?',
        student.id,
        student.academic_year_id
      );

      let targetOrderId: number;
      if (existing) {
        targetOrderId = existing.id;
        const status = computePaymentStatus(totals.netBillAmount, existing.paid_amount);
        await tx.run(
          `UPDATE ppdb_orders SET
             total_uniform_amount = ?, scholarship_name = ?, scholarship_amount = ?,
             net_bill_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          totals.totalUniformAmount,
          String(scholarshipName || '').trim(),
          totals.appliedScholarship,
          totals.netBillAmount,
          status,
          String(notes || '').trim(),
          targetOrderId
        );
        await tx.run('DELETE FROM ppdb_order_items WHERE order_id = ?', targetOrderId);
      } else {
        const status = computePaymentStatus(totals.netBillAmount, 0);
        const inserted = await tx.run(
          `INSERT INTO ppdb_orders (
             student_id, academic_year_id, total_uniform_amount, scholarship_name,
             scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          student.id,
          student.academic_year_id,
          totals.totalUniformAmount,
          String(scholarshipName || '').trim(),
          totals.appliedScholarship,
          totals.netBillAmount,
          status,
          String(notes || '').trim(),
          req.user!.id
        );
        targetOrderId = inserted.lastInsertRowid;
      }

      for (const item of resolvedItems) {
        await tx.run(
          `INSERT INTO ppdb_order_items (order_id, uniform_item_id, size, quantity, unit_price, subtotal)
           VALUES (?, ?, ?, ?, ?, ?)`,
          targetOrderId,
          item.uniformItemId,
          item.size,
          item.quantity,
          item.unitPrice,
          item.quantity * item.unitPrice
        );
      }

      await tx.run('UPDATE students SET is_ppdb_new = 1 WHERE id = ?', student.id);
      return targetOrderId;
    });

    await logActivity(
      req.user!,
      'SAVE_PPDB_ORDER',
      'PPDB',
      `Menyimpan pesanan seragam & beasiswa untuk ${student.full_name} (Net: Rp ${totals.netBillAmount}).`
    );
    res.status(201).json({ id: orderId });
  })
);

app.post(
  '/api/ppdb/orders/:id/payments',
  requireAuth,
  requirePermission('module_ppdb'),
  asyncHandler(async (req: Request, res: Response) => {
    const orderId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || 'Tunai').trim();
    const paymentDate = String(req.body?.paymentDate || new Date().toISOString().slice(0, 10));
    const notes = String(req.body?.notes || '').trim();

    if (!orderId || amount <= 0) {
      res.status(400).json({ error: 'Nominal pembayaran PPDB harus lebih dari 0.' });
      return;
    }

    const order = await db.get<{ id: number; net_bill_amount: number; paid_amount: number }>(
      'SELECT id, net_bill_amount, paid_amount FROM ppdb_orders WHERE id = ?',
      orderId
    );
    if (!order) {
      res.status(404).json({ error: 'Order PPDB tidak ditemukan.' });
      return;
    }

    const remaining = Math.max(0, order.net_bill_amount - order.paid_amount);
    if (amount > remaining) {
      res.status(400).json({ error: `Nominal melebihi sisa tagihan (maksimal Rp ${remaining}).` });
      return;
    }

    const receiptNo = `PPDB-${Date.now().toString().slice(-6)}`;
    const newPaid = order.paid_amount + amount;
    const newStatus = computePaymentStatus(order.net_bill_amount, newPaid);

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO ppdb_payments (order_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        orderId,
        amount,
        paymentDate,
        paymentMethod,
        receiptNo,
        req.user!.id,
        notes
      );

      await tx.run(
        `UPDATE ppdb_orders SET paid_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
        newPaid,
        newStatus,
        orderId
      );
    });

    await logActivity(req.user!, 'PAY_PPDB', 'PPDB', `Pembayaran PPDB Order #${orderId} sebesar Rp ${amount} (${receiptNo}).`);
    res.status(201).json({ receiptNo, status: newStatus });
  })
);

// ========================
// MODUL 2 & 3: SPP KAMPUS 1 & KAMPUS 2 (Strictly Campus Isolated!)
// ========================
app.get(
  '/api/spp/bills',
  requireAuth,
  requirePermission('module_spp_campus_1', 'module_spp_campus_2'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const requestedCampus = parsePositiveInt(req.query.campus) as CampusNumber | null;

    let targetCampus: CampusNumber | null = null;
    if (user.role === 'bendahara_spp_1') {
      if (requestedCampus === 2) {
        res.status(403).json({ error: 'Akses ditolak: Bendahara SPP Kampus 1 tidak dapat melihat data Kampus 2.' });
        return;
      }
      targetCampus = 1;
    } else if (user.role === 'bendahara_spp_2') {
      if (requestedCampus === 1) {
        res.status(403).json({ error: 'Akses ditolak: Bendahara SPP Kampus 2 tidak dapat melihat data Kampus 1.' });
        return;
      }
      targetCampus = 2;
    } else if (requestedCampus === 1 || requestedCampus === 2) {
      if (!assertCampusAccess(user, requestedCampus)) {
        res.status(403).json({ error: `Akses ditolak untuk Kampus ${requestedCampus}.` });
        return;
      }
      targetCampus = requestedCampus;
    }

    const where: string[] = ["b.bill_type = 'spp'"];
    const params: unknown[] = [];

    if (targetCampus) {
      where.push('s.campus = ?');
      params.push(targetCampus);
    }
    const classId = parsePositiveInt(req.query.classId);
    if (classId) {
      where.push('s.class_id = ?');
      params.push(classId);
    }
    const month = parsePositiveInt(req.query.month);
    if (month) {
      where.push('b.billing_month = ?');
      params.push(month);
    }
    const status = String(req.query.status || '').trim();
    if (status) {
      where.push('b.status = ?');
      params.push(status);
    }

    const [rows, paymentRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${where.join(' AND ')}
         ORDER BY b.billing_year DESC, b.billing_month DESC, s.full_name ASC`,
        ...params
      ),
      db.all<Record<string, unknown> & { billId: number }>(
        `SELECT bp.bill_id as billId, bp.id, bp.amount, bp.payment_date as paymentDate,
                bp.payment_method as paymentMethod, bp.receipt_no as receiptNo,
                COALESCE(u.name, 'Bendahara') as recordedByName, bp.notes
         FROM bill_payments bp
         JOIN bills b ON b.id = bp.bill_id
         LEFT JOIN users u ON u.id = bp.recorded_by
         WHERE b.bill_type = 'spp'
         ORDER BY bp.id DESC`
      ),
    ]);

    const paymentsByBill = new Map<number, Record<string, unknown>[]>();
    for (const p of paymentRows) {
      const billId = Number(p.billId);
      const { billId: _omit, ...rest } = p;
      const list = paymentsByBill.get(billId) || [];
      list.push(rest);
      paymentsByBill.set(billId, list);
    }

    const bills = rows.map((r) => ({
      ...r,
      remainingAmount: Math.max(0, Number(r.amount) - Number(r.paidAmount)),
      payments: paymentsByBill.get(Number(r.id)) || [],
    }));

    res.json({ bills });
  })
);

app.post(
  '/api/spp/bills/generate-monthly',
  requireAuth,
  requirePermission('module_spp_campus_1', 'module_spp_campus_2'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const campus = (parsePositiveInt(req.body?.campus) || user.assignedCampus || 1) as CampusNumber;
    const month = parsePositiveInt(req.body?.month);
    const year = parsePositiveInt(req.body?.year);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const classId = parsePositiveInt(req.body?.classId);
    const title = String(req.body?.title || '').trim();

    if (campus !== 1 && campus !== 2) {
      res.status(400).json({ error: 'Kampus harus 1 atau 2.' });
      return;
    }
    if (!assertCampusAccess(user, campus)) {
      res.status(403).json({
        error: `Akses ditolak: Anda tidak berwenang menerbitkan SPP untuk Kampus ${campus}.`,
      });
      return;
    }
    if (!month || month < 1 || month > 12 || !year || amount <= 0 || !title) {
      res.status(400).json({ error: 'Bulan, tahun, judul tagihan, dan nominal valid wajib diisi.' });
      return;
    }

    const studentWhere = ["status = 'aktif'", 'campus = ?'];
    const studentParams: unknown[] = [campus];
    if (classId) {
      studentWhere.push('class_id = ?');
      studentParams.push(classId);
    }

    const targetStudents = await db.all<{ id: number }>(
      `SELECT id FROM students WHERE ${studentWhere.join(' AND ')}`,
      ...studentParams
    );

    if (targetStudents.length === 0) {
      res.status(404).json({ error: 'Tidak ada siswa aktif yang sesuai pada kampus/kelas tersebut.' });
      return;
    }

    const dueDate = `${year}-${String(month).padStart(2, '0')}-20`;
    const createdCount = await db.transaction(async (tx) => {
      const existingRows = await tx.all<{ student_id: number }>(
        `SELECT student_id FROM bills WHERE bill_type = 'spp' AND billing_month = ? AND billing_year = ?`,
        month,
        year
      );
      const existingStudentIds = new Set(existingRows.map((r) => r.student_id));
      let count = 0;

      for (const s of targetStudents) {
        if (!existingStudentIds.has(s.id)) {
          await tx.run(
            `INSERT INTO bills (
               student_id, bill_type, campus, title, billing_month, billing_year,
               amount, paid_amount, status, due_date, created_by
             ) VALUES (?, 'spp', ?, ?, ?, ?, ?, 0, 'belum_lunas', ?, ?)`,
            s.id,
            campus,
            title,
            month,
            year,
            amount,
            dueDate,
            user.id
          );
          count += 1;
        }
      }
      return count;
    });

    await logActivity(
      user,
      'GENERATE_SPP_MONTHLY',
      `SPP Kampus ${campus}`,
      `Menerbitkan ${createdCount} tagihan ${title} untuk Kampus ${campus}.`
    );

    res.status(201).json({ createdCount });
  })
);

app.post(
  '/api/spp/bills/:id/payments',
  requireAuth,
  requirePermission('module_spp_campus_1', 'module_spp_campus_2'),
  asyncHandler(async (req: Request, res: Response) => {
    const user = req.user!;
    const billId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || 'Tunai').trim();
    const paymentDate = String(req.body?.paymentDate || new Date().toISOString().slice(0, 10));
    const notes = String(req.body?.notes || '').trim();

    if (!billId || amount <= 0) {
      res.status(400).json({ error: 'Nominal pembayaran SPP harus lebih dari 0.' });
      return;
    }

    const bill = await db.get<{
      id: number;
      bill_type: string;
      amount: number;
      paid_amount: number;
      campus: CampusNumber;
      full_name: string;
    }>(
      `SELECT b.id, b.bill_type, b.amount, b.paid_amount, s.campus, s.full_name
       FROM bills b JOIN students s ON s.id = b.student_id WHERE b.id = ?`,
      billId
    );

    if (!bill || bill.bill_type !== 'spp') {
      res.status(404).json({ error: 'Tagihan SPP tidak ditemukan.' });
      return;
    }
    if (!assertCampusAccess(user, bill.campus)) {
      res.status(403).json({
        error: `Akses ditolak: Tagihan ini milik siswa Kampus ${bill.campus}.`,
      });
      return;
    }

    const remaining = Math.max(0, bill.amount - bill.paid_amount);
    if (amount > remaining) {
      res.status(400).json({ error: `Nominal melebihi sisa tagihan (maksimal Rp ${remaining}).` });
      return;
    }

    const newPaid = bill.paid_amount + amount;
    const newStatus: PaymentStatus = computePaymentStatus(bill.amount, newPaid);
    const receiptNo = `SPP-K${bill.campus}-${Date.now().toString().slice(-6)}`;

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO bill_payments (bill_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        billId,
        amount,
        paymentDate,
        paymentMethod,
        receiptNo,
        user.id,
        notes
      );

      await tx.run('UPDATE bills SET paid_amount = ?, status = ? WHERE id = ?', newPaid, newStatus, billId);
    });

    await logActivity(
      user,
      'PAY_SPP',
      `SPP Kampus ${bill.campus}`,
      `Pembayaran SPP ${bill.full_name} Rp ${amount} (${receiptNo}).`
    );

    res.status(201).json({ receiptNo, status: newStatus });
  })
);

// ========================
// MODUL 4: DANA PENGEMBANGAN (Bendahara 4 OR Delegated Users!)
// ========================
app.get(
  '/api/pengembangan/bills',
  requireAuth,
  requirePermission('module_pengembangan'),
  asyncHandler(async (req: Request, res: Response) => {
    const campus = parsePositiveInt(req.query.campus);
    const status = String(req.query.status || '').trim();

    const where: string[] = ["b.bill_type = 'pengembangan'"];
    const params: unknown[] = [];

    if (campus === 1 || campus === 2) {
      where.push('s.campus = ?');
      params.push(campus);
    }
    if (status) {
      where.push('b.status = ?');
      params.push(status);
    }

    const [rows, paymentRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${where.join(' AND ')}
         ORDER BY b.id DESC`,
        ...params
      ),
      db.all<Record<string, unknown> & { billId: number }>(
        `SELECT bp.bill_id as billId, bp.id, bp.amount, bp.payment_date as paymentDate,
                bp.payment_method as paymentMethod, bp.receipt_no as receiptNo,
                COALESCE(u.name, 'Bendahara') as recordedByName, bp.notes
         FROM bill_payments bp
         JOIN bills b ON b.id = bp.bill_id
         LEFT JOIN users u ON u.id = bp.recorded_by
         WHERE b.bill_type = 'pengembangan'
         ORDER BY bp.id DESC`
      ),
    ]);

    const paymentsByBill = new Map<number, Record<string, unknown>[]>();
    for (const p of paymentRows) {
      const billId = Number(p.billId);
      const { billId: _omit, ...rest } = p;
      const list = paymentsByBill.get(billId) || [];
      list.push(rest);
      paymentsByBill.set(billId, list);
    }

    const bills = rows.map((r) => ({
      ...r,
      remainingAmount: Math.max(0, Number(r.amount) - Number(r.paidAmount)),
      payments: paymentsByBill.get(Number(r.id)) || [],
    }));

    res.json({ bills });
  })
);

app.post(
  '/api/pengembangan/bills',
  requireAuth,
  requirePermission('module_pengembangan'),
  asyncHandler(async (req: Request, res: Response) => {
    const { studentId, classId, campus, title, amount, billingYear, dueDate } = req.body || {};
    const cleanAmount = Math.round(Number(amount) || 0);
    const cleanTitle = String(title || '').trim();
    const cleanYear = parsePositiveInt(billingYear) || new Date().getFullYear();
    const cleanDue = String(dueDate || `${cleanYear}-11-30`);

    if (!cleanTitle || cleanAmount <= 0) {
      res.status(400).json({ error: 'Judul tagihan pengembangan dan nominal positif wajib diisi.' });
      return;
    }

    let targets: { id: number; campus: CampusNumber }[] = [];
    if (parsePositiveInt(studentId)) {
      const s = await db.get<{ id: number; campus: CampusNumber }>(
        'SELECT id, campus FROM students WHERE id = ?',
        Number(studentId)
      );
      if (s) targets = [s];
    } else {
      const where = ["status = 'aktif'"];
      const params: unknown[] = [];
      if (parsePositiveInt(classId)) {
        where.push('class_id = ?');
        params.push(Number(classId));
      }
      if (campus === 1 || campus === 2) {
        where.push('campus = ?');
        params.push(campus);
      }
      targets = await db.all<{ id: number; campus: CampusNumber }>(
        `SELECT id, campus FROM students WHERE ${where.join(' AND ')}`,
        ...params
      );
    }

    if (targets.length === 0) {
      res.status(404).json({ error: 'Tidak ada siswa target yang ditemukan.' });
      return;
    }

    await db.transaction(async (tx) => {
      for (const t of targets) {
        await tx.run(
          `INSERT INTO bills (
             student_id, bill_type, campus, title, billing_month, billing_year,
             amount, paid_amount, status, due_date, created_by
           ) VALUES (?, 'pengembangan', ?, ?, NULL, ?, ?, 0, 'belum_lunas', ?, ?)`,
          t.id,
          t.campus,
          cleanTitle,
          cleanYear,
          cleanAmount,
          cleanDue,
          req.user!.id
        );
      }
    });

    await logActivity(
      req.user!,
      'CREATE_PENGEMBANGAN_BILL',
      'Pengembangan',
      `Menerbitkan tagihan "${cleanTitle}" untuk ${targets.length} siswa (Rp ${cleanAmount}).`
    );

    res.status(201).json({ createdCount: targets.length });
  })
);

app.post(
  '/api/pengembangan/bills/:id/payments',
  requireAuth,
  requirePermission('module_pengembangan'),
  asyncHandler(async (req: Request, res: Response) => {
    const billId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || 'Transfer Bank').trim();
    const paymentDate = String(req.body?.paymentDate || new Date().toISOString().slice(0, 10));
    const notes = String(req.body?.notes || '').trim();

    if (!billId || amount <= 0) {
      res.status(400).json({ error: 'Nominal pembayaran harus lebih dari 0.' });
      return;
    }

    const bill = await db.get<{
      id: number;
      bill_type: string;
      amount: number;
      paid_amount: number;
      full_name: string;
    }>(
      `SELECT b.id, b.bill_type, b.amount, b.paid_amount, s.full_name
       FROM bills b JOIN students s ON s.id = b.student_id WHERE b.id = ?`,
      billId
    );

    if (!bill || bill.bill_type !== 'pengembangan') {
      res.status(404).json({ error: 'Tagihan pengembangan tidak ditemukan.' });
      return;
    }

    const remaining = Math.max(0, bill.amount - bill.paid_amount);
    if (amount > remaining) {
      res.status(400).json({ error: `Nominal melebihi sisa tagihan (maksimal Rp ${remaining}).` });
      return;
    }

    const newPaid = bill.paid_amount + amount;
    const newStatus = computePaymentStatus(bill.amount, newPaid);
    const receiptNo = `DEV-${Date.now().toString().slice(-6)}`;

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO bill_payments (bill_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        billId,
        amount,
        paymentDate,
        paymentMethod,
        receiptNo,
        req.user!.id,
        notes
      );

      await tx.run('UPDATE bills SET paid_amount = ?, status = ? WHERE id = ?', newPaid, newStatus, billId);
    });

    await logActivity(
      req.user!,
      'PAY_PENGEMBANGAN',
      'Pengembangan',
      `Pembayaran Pengembangan ${bill.full_name} Rp ${amount} (${receiptNo}).`
    );

    res.status(201).json({ receiptNo, status: newStatus });
  })
);

// ========================
// IMPORT DATA MASSAL (EXCEL)
// ========================
app.get(
  '/api/import/template/:type',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const type = req.params.type;
    if (type === 'students') {
      const buf = buildStudentTemplateBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Master_Siswa.xlsx"');
      res.send(buf);
      return;
    }
    if (type === 'bills') {
      const buf = buildBillTemplateBuffer(req.user!);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Tagihan_Massal.xlsx"');
      res.send(buf);
      return;
    }
    if (type === 'bills_v2') {
      const billTypeParam = String(req.query.billType || '').trim().toLowerCase();
      const campusParam = parsePositiveInt(req.query.campus);
      const buf = await buildBillTemplate2Buffer(req.user!, {
        billType:
          billTypeParam === 'spp' || billTypeParam === 'pengembangan' || billTypeParam === 'ppdb_global'
            ? billTypeParam
            : undefined,
        title: String(req.query.title || '').trim() || undefined,
        billingYear: parsePositiveInt(req.query.billingYear) || undefined,
        billingMonth: parsePositiveInt(req.query.billingMonth),
        campus: campusParam === 1 || campusParam === 2 ? campusParam : null,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Tagihan_Ke2_Per_Kelas.xlsx"');
      res.send(buf);
      return;
    }
    if (type === 'ppdb_global') {
      const campusParam = parsePositiveInt(req.query.campus);
      const buf = await buildGlobalUniformTemplateBuffer({
        campus: campusParam === 1 || campusParam === 2 ? campusParam : null,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Seragam_Global.xlsx"');
      res.send(buf);
      return;
    }
    if (type === 'uniform_catalog') {
      const buf = buildUniformCatalogTemplateBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Katalog_Seragam.xlsx"');
      res.send(buf);
      return;
    }
    if (type === 'ppdb_orders') {
      const buf = await buildPpdbOrderTemplateBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Template_Pesanan_Seragam.xlsx"');
      res.send(buf);
      return;
    }
    res.status(400).json({ error: 'Tipe template tidak dikenali.' });
  })
);

app.post(
  '/api/import/upload/:type',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    const type = req.params.type;
    const user = req.user!;
    if (!req.file) {
      res.status(400).json({ error: 'Silakan pilih file Excel (.xlsx) untuk diunggah.' });
      return;
    }

    if (type === 'students') {
      if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_master_data')) {
        res.status(403).json({
          error: 'Akses ditolak: Hanya Super Admin atau staf dengan hak akses Master Data yang dapat mengimpor Master Siswa.',
        });
        return;
      }
      const result = await importStudentsFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    if (type === 'bills') {
      if (
        user.role !== 'super_admin' &&
        !user.effectivePermissions.includes('module_import') &&
        !user.effectivePermissions.includes('module_spp_campus_1') &&
        !user.effectivePermissions.includes('module_spp_campus_2') &&
        !user.effectivePermissions.includes('module_pengembangan')
      ) {
        res.status(403).json({ error: 'Akses ditolak untuk import tagihan massal.' });
        return;
      }
      const result = await importBillsFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    if (type === 'bills_v2') {
      if (
        user.role !== 'super_admin' &&
        !user.effectivePermissions.includes('module_import') &&
        !user.effectivePermissions.includes('module_spp_campus_1') &&
        !user.effectivePermissions.includes('module_spp_campus_2') &&
        !user.effectivePermissions.includes('module_pengembangan') &&
        !user.effectivePermissions.includes('module_ppdb')
      ) {
        res.status(403).json({ error: 'Akses ditolak untuk import Template Tagihan Ke-2.' });
        return;
      }
      const rawBillType = String(req.body?.billType || 'pengembangan').trim().toLowerCase();
      const billType: 'spp' | 'pengembangan' | 'ppdb_global' =
        rawBillType === 'spp'
          ? 'spp'
          : rawBillType === 'ppdb_global'
            ? 'ppdb_global'
            : 'pengembangan';
      const title = String(req.body?.title || '').trim();
      const billingMonth = parsePositiveInt(req.body?.billingMonth);
      const billingYear = parsePositiveInt(req.body?.billingYear) || new Date().getFullYear();
      const defaultCampusRaw = parsePositiveInt(req.body?.defaultCampus);
      const defaultCampus: 1 | 2 = defaultCampusRaw === 2 ? 2 : 1;
      const overwriteScope = String(req.body?.overwriteScope || '') === 'true';

      const result = await importBillsTemplate2FromBuffer(req.file.buffer, user, {
        billType,
        title,
        billingMonth,
        billingYear,
        defaultCampus,
        overwriteScope,
      });
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    if (type === 'ppdb_global') {
      if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_ppdb')) {
        res.status(403).json({ error: 'Akses ditolak untuk import tagihan seragam global PPDB.' });
        return;
      }
      const defaultCampusRaw = parsePositiveInt(req.body?.defaultCampus);
      const result = await importGlobalUniformOrdersFromBuffer(req.file.buffer, user, {
        defaultCampus: defaultCampusRaw === 2 ? 2 : 1,
      });
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    if (type === 'uniform_catalog') {
      if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_ppdb')) {
        res.status(403).json({ error: 'Akses ditolak untuk import katalog seragam.' });
        return;
      }
      const result = await importUniformCatalogFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    if (type === 'ppdb_orders') {
      if (user.role !== 'super_admin' && !user.effectivePermissions.includes('module_ppdb')) {
        res.status(403).json({ error: 'Akses ditolak untuk import pesanan seragam PPDB.' });
        return;
      }
      const result = await importPpdbOrdersFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }

    res.status(400).json({ error: 'Tipe import tidak dikenali.' });
  })
);

// ========================
// LAPORAN TERPADU & EXPORT RESMI (PDF, EXCEL, WORD)
// ========================
function parseReportFilters(query: Request['query']) {
  const campusRaw = parsePositiveInt(query.campus);
  const statusRaw = String(query.status || '').trim();
  const scopeRaw = String(query.scope || 'terpadu').trim();
  const validScopes: ReportScope[] = ['ppdb', 'spp_1', 'spp_2', 'pengembangan', 'terpadu'];
  const scope: ReportScope = validScopes.includes(scopeRaw as ReportScope)
    ? (scopeRaw as ReportScope)
    : 'terpadu';

  const validStatus: PaymentStatus | null =
    statusRaw === 'lunas' || statusRaw === 'cicilan' || statusRaw === 'belum_lunas'
      ? statusRaw
      : null;

  return {
    scope,
    month: parsePositiveInt(query.month),
    year: parsePositiveInt(query.year),
    campus: campusRaw === 1 || campusRaw === 2 ? (campusRaw as CampusNumber) : null,
    majorId: parsePositiveInt(query.majorId),
    classId: parsePositiveInt(query.classId),
    status: validStatus,
    studentId: parsePositiveInt(query.studentId),
  };
}

app.get(
  '/api/reports/integrated',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const filters = parseReportFilters(req.query);
    if (!canAccessReportScope(req.user!.role, req.user!.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error:
          filters.scope === 'terpadu'
            ? 'Akses ditolak: Menu Laporan Terpadu hanya aktif jika diberikan hak akses oleh Super Admin.'
            : 'Akses ditolak: Anda tidak memiliki hak akses untuk laporan modul ini.',
      });
      return;
    }
    const [report, schoolProfile] = await Promise.all([
      queryIntegratedReport(filters, req.user!),
      getSchoolProfile(),
    ]);
    res.json({ report, schoolProfile });
  })
);

app.get(
  '/api/reports/export/:format',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const format = String(req.params.format || '').toLowerCase();
    const mode = req.query.mode === 'class' ? 'class' : 'student';
    const filters = parseReportFilters(req.query);

    if (!canAccessReportScope(req.user!.role, req.user!.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak memiliki hak akses untuk mengekspor laporan ini.',
      });
      return;
    }

    const [report, school] = await Promise.all([
      queryIntegratedReport(filters, req.user!),
      getSchoolProfile(),
    ]);
    const stamp = new Date().toISOString().slice(0, 10);

    try {
      if (format === 'xlsx') {
        const buf = generateReportExcelBuffer(report, mode, school);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.xlsx"`
        );
        res.send(buf);
        return;
      }

      if (format === 'pdf') {
        const buf = await generateReportPdfBuffer(report, mode, school, req.user!);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.pdf"`
        );
        res.send(buf);
        return;
      }

      if (format === 'docx') {
        const buf = await generateReportDocxBuffer(report, mode, school, req.user!);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.docx"`
        );
        res.send(buf);
        return;
      }

      res.status(400).json({ error: 'Format export tidak didukung. Gunakan pdf, xlsx, atau docx.' });
    } catch (err) {
      console.error('Export error:', err);
      res.status(500).json({ error: 'Gagal menghasilkan dokumen laporan.' });
    }
  })
);

// ========================
// EXPENSES (PENGELUARAN PER ROLE BENDAHARA & SUPER ADMIN)
// ========================
function parseExpenseScopeParam(raw: unknown): ExpenseScope | null {
  const val = String(raw || '').trim();
  if (val === 'ppdb' || val === 'spp_1' || val === 'spp_2' || val === 'pengembangan') {
    return val;
  }
  return null;
}

function parseExpenseFilters(query: Request['query']): {
  filters: ExpenseFilterParams;
  requestedInvalidScope: string | null;
} {
  const rawScope = String(query.scope || '').trim();
  const parsedScope = parseExpenseScopeParam(rawScope);
  const startRaw = String(query.startDate || '').trim();
  const endRaw = String(query.endDate || '').trim();
  const catRaw = String(query.category || '').trim();
  const searchRaw = String(query.search || '').trim();

  return {
    filters: {
      scope: parsedScope,
      month: parsePositiveInt(query.month),
      year: parsePositiveInt(query.year),
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(startRaw) ? startRaw : null,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(endRaw) ? endRaw : null,
      category: catRaw || null,
      search: searchRaw || null,
    },
    requestedInvalidScope: rawScope && rawScope !== 'all' ? (parsedScope ? null : rawScope) : null,
  };
}

function buildExpensePeriodLabel(filters: ExpenseFilterParams): string {
  const months = [
    '',
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  if (filters.startDate || filters.endDate) {
    return `${filters.startDate || '...'} s.d. ${filters.endDate || '...'}`;
  }
  if (filters.month && filters.year) {
    return `${months[filters.month] || filters.month} ${filters.year}`;
  }
  if (filters.month) {
    return `Bulan ${months[filters.month] || filters.month}`;
  }
  if (filters.year) {
    return `Tahun ${filters.year}`;
  }
  return 'Semua Periode';
}

app.get(
  '/api/expenses',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const allowedScopes = getAllowedExpenseScopes(req.user!.role, req.user!.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki akses modul pengeluaran.' });
      return;
    }

    const { filters, requestedInvalidScope } = parseExpenseFilters(req.query);
    if (requestedInvalidScope) {
      res.status(400).json({ error: 'Pos pengeluaran tidak valid.' });
      return;
    }
    if (filters.scope && !canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak melihat pengeluaran pos dana ini.',
      });
      return;
    }

    const [result, schoolProfile] = await Promise.all([
      queryExpenses(req.user!, filters),
      getSchoolProfile(),
    ]);
    res.json({ ...result, schoolProfile });
  })
);

app.get(
  '/api/expenses/export',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const allowedScopes = getAllowedExpenseScopes(req.user!.role, req.user!.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki akses export pengeluaran.' });
      return;
    }

    const format = String(req.query.format || 'xlsx').toLowerCase();
    const { filters, requestedInvalidScope } = parseExpenseFilters(req.query);
    if (requestedInvalidScope) {
      res.status(400).json({ error: 'Pos pengeluaran tidak valid.' });
      return;
    }
    if (filters.scope && !canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak mengekspor pengeluaran pos dana ini.',
      });
      return;
    }

    const [result, school] = await Promise.all([
      queryExpenses(req.user!, filters),
      getSchoolProfile(),
    ]);
    const scopeLabel = filters.scope
      ? EXPENSE_SCOPE_LABELS[filters.scope]
      : allowedScopes.length === 1
      ? EXPENSE_SCOPE_LABELS[allowedScopes[0] as ExpenseScope]
      : 'Semua Pos Bendahara';
    const titleLabel = `Rekap Laporan Pengeluaran (${scopeLabel})`;
    const periodLabel = buildExpensePeriodLabel(filters);
    const stamp = new Date().toISOString().slice(0, 10);
    const safeScope = filters.scope || (allowedScopes.length === 1 ? allowedScopes[0] : 'semua_pos');

    try {
      if (format === 'xlsx') {
        const buf = generateExpenseRecapExcelBuffer(
          result.expenses,
          result.categoryRecap,
          result.scopeRecap,
          school,
          titleLabel,
          periodLabel
        );
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Rekap_Pengeluaran_${safeScope}_${stamp}.xlsx"`
        );
        res.send(buf);
        return;
      }

      if (format === 'pdf') {
        const buf = await generateExpenseRecapPdfBuffer(
          result.expenses,
          result.categoryRecap,
          school,
          req.user!,
          titleLabel,
          periodLabel,
          scopeLabel
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Rekap_Pengeluaran_${safeScope}_${stamp}.pdf"`
        );
        res.send(buf);
        return;
      }

      res.status(400).json({ error: 'Format export pengeluaran harus xlsx atau pdf.' });
    } catch (err) {
      console.error('Expense export error:', err);
      res.status(500).json({ error: 'Gagal mengekspor laporan pengeluaran.' });
    }
  })
);

app.get(
  '/api/expenses/:id/receipt-pdf',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
      return;
    }

    const expense = await getExpenseById(id);
    if (!expense) {
      res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
      return;
    }

    if (!canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, expense.expenseScope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak mencetak bukti pengeluaran pos dana ini.',
      });
      return;
    }

    try {
      const school = await getSchoolProfile();
      const buf = await generateExpenseReceiptPdfBuffer(expense, school);
      const cleanVoucher = expense.voucherNo.replace(/[^A-Za-z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Bukti_Pengeluaran_${cleanVoucher}.pdf"`
      );
      res.send(buf);
    } catch (err) {
      console.error('Receipt PDF error:', err);
      res.status(500).json({ error: 'Gagal menghasilkan PDF bukti pengeluaran.' });
    }
  })
);

app.post(
  '/api/expenses',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const allowedScopes = getAllowedExpenseScopes(req.user!.role, req.user!.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki akses mencatat pengeluaran.' });
      return;
    }

    const rawScope = req.body?.expenseScope || allowedScopes[0];
    const expenseScope = parseExpenseScopeParam(rawScope);
    if (!expenseScope) {
      res.status(400).json({ error: 'Pos dana pengeluaran tidak valid.' });
      return;
    }

    if (!canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, expenseScope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak mencatat pengeluaran pada pos dana ini.',
      });
      return;
    }

    const title = String(req.body?.title || '').trim();
    const recipientName = String(req.body?.recipientName || '').trim();
    const category = String(req.body?.category || '').trim() || 'Operasional Sekolah';
    const amount = Math.round(Number(req.body?.amount) || 0);
    const expenseDate = String(req.body?.expenseDate || '').trim() || new Date().toISOString().slice(0, 10);
    const paymentMethod = String(req.body?.paymentMethod || 'Tunai').trim() || 'Tunai';
    const notes = String(req.body?.notes || '').trim();
    const requestedVoucher = String(req.body?.voucherNo || '').trim().toUpperCase();

    if (!title) {
      res.status(400).json({ error: 'Uraian / keperluan pengeluaran wajib diisi.' });
      return;
    }
    if (!recipientName) {
      res.status(400).json({ error: 'Nama penerima / vendor wajib diisi.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
      return;
    }

    const voucherNo = requestedVoucher || (await generateNextVoucherNo(expenseScope, expenseDate));
    const dup = await db.get('SELECT id FROM expenses WHERE voucher_no = ?', voucherNo);
    if (dup) {
      res.status(409).json({ error: `Nomor bukti "${voucherNo}" sudah digunakan.` });
      return;
    }

    const info = await db.run(
      `INSERT INTO expenses (
         voucher_no, expense_scope, category, title, recipient_name, amount,
         expense_date, payment_method, notes, recorded_by, recorded_by_name,
         recorded_by_nip, recorded_by_role
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      voucherNo,
      expenseScope,
      category,
      title,
      recipientName,
      amount,
      expenseDate,
      paymentMethod,
      notes,
      req.user!.id,
      req.user!.name,
      req.user!.nipNiy || '-',
      req.user!.role
    );

    const created = await getExpenseById(info.lastInsertRowid);
    await logActivity(
      req.user!,
      'CREATE_EXPENSE',
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[expenseScope]})`,
      `Mencatat pengeluaran ${voucherNo}: ${title} kepada ${recipientName} sebesar Rp ${amount.toLocaleString('id-ID')}.`
    );

    res.status(201).json({ expense: created });
  })
);

app.put(
  '/api/expenses/:id',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
      return;
    }

    const existing = await getExpenseById(id);
    if (!existing) {
      res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
      return;
    }

    if (!canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, existing.expenseScope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak mengubah pengeluaran pos dana ini.',
      });
      return;
    }

    const targetScope = parseExpenseScopeParam(req.body?.expenseScope || existing.expenseScope);
    if (!targetScope) {
      res.status(400).json({ error: 'Pos dana pengeluaran tidak valid.' });
      return;
    }
    if (!canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, targetScope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak memindahkan pengeluaran ke pos dana tersebut.',
      });
      return;
    }

    const title = String(req.body?.title ?? existing.title).trim();
    const recipientName = String(req.body?.recipientName ?? existing.recipientName).trim();
    const category = String(req.body?.category ?? existing.category).trim();
    const amount = Math.round(Number(req.body?.amount ?? existing.amount) || 0);
    const expenseDate = String(req.body?.expenseDate ?? existing.expenseDate).trim();
    const paymentMethod = String(req.body?.paymentMethod ?? existing.paymentMethod).trim() || 'Tunai';
    const notes = String(req.body?.notes ?? existing.notes).trim();
    const voucherNo = String(req.body?.voucherNo ?? existing.voucherNo).trim().toUpperCase();

    if (!voucherNo || !title || !recipientName || !category) {
      res.status(400).json({ error: 'No. bukti, uraian, kategori, dan penerima wajib diisi.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
      return;
    }

    const dup = await db.get('SELECT id FROM expenses WHERE voucher_no = ? AND id != ?', voucherNo, id);
    if (dup) {
      res.status(409).json({ error: `Nomor bukti "${voucherNo}" sudah dipakai transaksi lain.` });
      return;
    }

    await db.run(
      `UPDATE expenses
       SET voucher_no = ?, expense_scope = ?, category = ?, title = ?,
           recipient_name = ?, amount = ?, expense_date = ?, payment_method = ?,
           notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
      voucherNo,
      targetScope,
      category,
      title,
      recipientName,
      amount,
      expenseDate,
      paymentMethod,
      notes,
      id
    );

    const updated = await getExpenseById(id);
    await logActivity(
      req.user!,
      'UPDATE_EXPENSE',
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[targetScope]})`,
      `Memperbarui pengeluaran ${voucherNo}: ${title} (${recipientName}) menjadi Rp ${amount.toLocaleString('id-ID')}.`
    );

    res.json({ expense: updated });
  })
);

app.delete(
  '/api/expenses/:id',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
      return;
    }

    const existing = await getExpenseById(id);
    if (!existing) {
      res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
      return;
    }

    if (!canAccessExpenseScope(req.user!.role, req.user!.effectivePermissions, existing.expenseScope)) {
      res.status(403).json({
        error: 'Akses ditolak: Anda tidak berhak menghapus pengeluaran pos dana ini.',
      });
      return;
    }

    await db.run('DELETE FROM expenses WHERE id = ?', id);
    await logActivity(
      req.user!,
      'DELETE_EXPENSE',
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[existing.expenseScope]})`,
      `Menghapus pengeluaran ${existing.voucherNo}: ${existing.title}.`
    );

    res.json({ ok: true });
  })
);

// ========================
// API JSON ERROR HANDLER
// ========================
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API Error:', err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
});

// ========================
// VITE / STATIC SPA SERVING
// ========================
async function startServer() {
  await ensureDatabaseInitialized();
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      // Serve a WebSocket-free /@vite/client shim when HMR is disabled so browsers
      // behind reverse proxies never attempt a failing ws://...:24678 connection.
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptDeps() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {
  close() {
    this.parentNode?.removeChild(this);
  }
}
`);
      });
    }

    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false, watch: null }
        : { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SisKeu Musanga server running on http://0.0.0.0:${PORT}`);
  });
}

if (!isVercelRuntime()) {
  void startServer();
}

export default app;
