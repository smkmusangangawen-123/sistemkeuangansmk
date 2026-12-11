// server.ts
import "dotenv/config";
import express from "express";
import fs2 from "fs";
import multer from "multer";
import path3 from "path";
import { fileURLToPath as fileURLToPath2 } from "url";

// src/types/finance.ts
var EXPENSE_SCOPE_LABELS = {
  ppdb: "PPDB & Seragam",
  spp_1: "SPP Kampus 1",
  spp_2: "SPP Kampus 2",
  pengembangan: "Dana Pengembangan"
};

// src/utils/financeRules.ts
var DEFAULT_ROLE_PERMISSIONS = {
  super_admin: [
    "module_ppdb",
    "module_spp_campus_1",
    "module_spp_campus_2",
    "module_pengembangan",
    "module_import",
    "module_reports",
    "module_master_data",
    "module_user_rbac"
  ],
  bendahara_ppdb: ["module_ppdb"],
  bendahara_spp_1: ["module_spp_campus_1", "module_import"],
  bendahara_spp_2: ["module_spp_campus_2", "module_import"],
  bendahara_pengembangan: ["module_pengembangan", "module_import"]
};
function resolveEffectivePermissions(role, customPermissions = []) {
  const base = DEFAULT_ROLE_PERMISSIONS[role] ?? [];
  const merged = /* @__PURE__ */ new Set([...base, ...customPermissions]);
  return Array.from(merged);
}
function canAccessReportScope(role, effectivePermissions, scope) {
  if (role === "super_admin") return true;
  switch (scope) {
    case "ppdb":
      return effectivePermissions.includes("module_ppdb");
    case "spp_1":
      return effectivePermissions.includes("module_spp_campus_1");
    case "spp_2":
      return effectivePermissions.includes("module_spp_campus_2");
    case "pengembangan":
      return effectivePermissions.includes("module_pengembangan");
    case "terpadu":
      return effectivePermissions.includes("module_reports");
    default:
      return false;
  }
}
function canAccessSppCampus(role, effectivePermissions, campus) {
  if (role === "super_admin") return true;
  if (campus === 1) return effectivePermissions.includes("module_spp_campus_1");
  if (campus === 2) return effectivePermissions.includes("module_spp_campus_2");
  return false;
}
function calculatePpdbTotals(items, scholarshipAmount) {
  const totalUniformAmount = items.reduce((sum, item) => {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const price = Math.max(0, Math.round(Number(item.unitPrice) || 0));
    return sum + qty * price;
  }, 0);
  const cleanScholarship = Math.max(0, Math.round(Number(scholarshipAmount) || 0));
  const appliedScholarship = Math.min(totalUniformAmount, cleanScholarship);
  const netBillAmount = Math.max(0, totalUniformAmount - appliedScholarship);
  return {
    totalUniformAmount,
    appliedScholarship,
    netBillAmount
  };
}
function computePaymentStatus(netBillAmount, paidAmount) {
  const net = Math.max(0, Math.round(netBillAmount));
  const paid = Math.max(0, Math.round(paidAmount));
  if (net === 0 || paid >= net) {
    return "lunas";
  }
  if (paid > 0) {
    return "cicilan";
  }
  return "belum_lunas";
}
function formatRupiah(amount) {
  const clean = Math.round(Number(amount) || 0);
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(clean);
}
var REQUIRED_STUDENT_EXCEL_HEADERS = [
  "nisn",
  "nis",
  "nama_lengkap",
  "jenis_kelamin",
  "kampus",
  "jurusan",
  "kelas"
];
var REQUIRED_BILL_EXCEL_HEADERS = [
  "nisn",
  "jenis_tagihan",
  "judul_tagihan",
  "nominal",
  "bulan",
  "tahun"
];
function validateExcelHeaders(actualHeaders, requiredHeaders) {
  const normalized = new Set(actualHeaders.map((h) => String(h).trim().toLowerCase()));
  return requiredHeaders.filter((req) => !normalized.has(req));
}
function validateStudentImportRows(rows) {
  const valid = [];
  const errors = [];
  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? "").trim();
    }
    const nisn = normalized.nisn || "";
    const nis = normalized.nis || "";
    const fullName = normalized.nama_lengkap || "";
    const genderRaw = (normalized.jenis_kelamin || "").toUpperCase();
    const campusRaw = normalized.kampus || "";
    const majorCodeOrName = normalized.jurusan || "";
    const className = normalized.kelas || "";
    const gradeLevel = normalized.tingkat || className.split(" ")[0] || "X";
    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: "nisn",
        message: "NISN wajib berupa angka 6-15 digit."
      });
      return;
    }
    if (!fullName) {
      errors.push({
        rowNumber,
        field: "nama_lengkap",
        message: "Nama lengkap siswa tidak boleh kosong."
      });
      return;
    }
    if (genderRaw !== "L" && genderRaw !== "P") {
      errors.push({
        rowNumber,
        field: "jenis_kelamin",
        message: "Jenis kelamin harus L atau P."
      });
      return;
    }
    const campusNum = Number(campusRaw);
    if (campusNum !== 1 && campusNum !== 2) {
      errors.push({
        rowNumber,
        field: "kampus",
        message: "Kampus harus bernilai 1 atau 2."
      });
      return;
    }
    if (!majorCodeOrName) {
      errors.push({
        rowNumber,
        field: "jurusan",
        message: "Jurusan tidak boleh kosong."
      });
      return;
    }
    if (!className) {
      errors.push({
        rowNumber,
        field: "kelas",
        message: "Nama kelas tidak boleh kosong."
      });
      return;
    }
    const ppdbFlag = (normalized.status_ppdb || "").toLowerCase();
    valid.push({
      nisn,
      nis: nis || nisn.slice(-6),
      fullName,
      gender: genderRaw,
      campus: campusNum,
      majorCodeOrName,
      className,
      gradeLevel,
      parentName: normalized.nama_wali || "-",
      parentPhone: normalized.no_hp_wali || "-",
      isPpdbNew: ppdbFlag === "ya" || ppdbFlag === "1" || ppdbFlag === "true" || ppdbFlag === "baru"
    });
  });
  return { valid, errors };
}
function validateBillImportRows(rows) {
  const valid = [];
  const errors = [];
  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? "").trim();
    }
    const nisn = normalized.nisn || "";
    const billTypeRaw = (normalized.jenis_tagihan || "").toLowerCase();
    const title = normalized.judul_tagihan || "";
    const amount = Number(String(normalized.nominal || "").replace(/[^\d.-]/g, ""));
    const monthRaw = normalized.bulan ? Number(normalized.bulan) : null;
    const yearRaw = Number(normalized.tahun);
    const dueDate = normalized.jatuh_tempo || `${yearRaw || (/* @__PURE__ */ new Date()).getFullYear()}-${String(monthRaw || 1).padStart(2, "0")}-20`;
    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: "nisn",
        message: "NISN harus berupa 6-15 digit angka."
      });
      return;
    }
    if (billTypeRaw !== "spp" && billTypeRaw !== "pengembangan") {
      errors.push({
        rowNumber,
        field: "jenis_tagihan",
        message: 'jenis_tagihan harus bernilai "spp" atau "pengembangan".'
      });
      return;
    }
    if (!title) {
      errors.push({
        rowNumber,
        field: "judul_tagihan",
        message: "judul_tagihan wajib diisi."
      });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push({
        rowNumber,
        field: "nominal",
        message: "nominal harus angka lebih dari 0."
      });
      return;
    }
    if (billTypeRaw === "spp" && (monthRaw === null || monthRaw < 1 || monthRaw > 12)) {
      errors.push({
        rowNumber,
        field: "bulan",
        message: "Tagihan SPP wajib memiliki bulan antara 1-12."
      });
      return;
    }
    if (!Number.isInteger(yearRaw) || yearRaw < 2020 || yearRaw > 2100) {
      errors.push({
        rowNumber,
        field: "tahun",
        message: "tahun harus 4 digit valid (misal 2026)."
      });
      return;
    }
    valid.push({
      nisn,
      billType: billTypeRaw,
      title,
      amount: Math.round(amount),
      billingMonth: monthRaw,
      billingYear: yearRaw,
      dueDate
    });
  });
  return { valid, errors };
}
var REQUIRED_UNIFORM_CATALOG_HEADERS = [
  "nama_item",
  "harga_satuan",
  "ukuran_tersedia"
];
function validateUniformCatalogImportRows(rows) {
  const valid = [];
  const errors = [];
  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? "").trim();
    }
    const name = normalized.nama_item || "";
    const price = Number(String(normalized.harga_satuan || "").replace(/[^\d.-]/g, ""));
    const sizesRaw = normalized.ukuran_tersedia || "";
    const sizes = sizesRaw.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
    const activeRaw = (normalized.aktif || "ya").toLowerCase();
    if (!name) {
      errors.push({
        rowNumber,
        field: "nama_item",
        message: "nama_item seragam tidak boleh kosong."
      });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push({
        rowNumber,
        field: "harga_satuan",
        message: "harga_satuan harus angka positif lebih dari 0."
      });
      return;
    }
    if (sizes.length === 0) {
      errors.push({
        rowNumber,
        field: "ukuran_tersedia",
        message: "ukuran_tersedia wajib diisi (pisahkan koma, misal: S, M, L, XL)."
      });
      return;
    }
    valid.push({
      name,
      unitPrice: Math.round(price),
      availableSizes: sizes,
      isActive: activeRaw !== "tidak" && activeRaw !== "0" && activeRaw !== "false" && activeRaw !== "nonaktif"
    });
  });
  return { valid, errors };
}
var REQUIRED_PPDB_ORDER_HEADERS = [
  "nisn",
  "nama_seragam",
  "ukuran",
  "jumlah"
];
function validatePpdbOrderImportRows(rows) {
  const valid = [];
  const errors = [];
  rows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      normalized[k.trim().toLowerCase()] = String(v ?? "").trim();
    }
    const nisn = normalized.nisn || "";
    const uniformName = normalized.nama_seragam || "";
    const size = normalized.ukuran || "";
    const qty = Number(String(normalized.jumlah || "").replace(/[^\d.-]/g, ""));
    const scholarshipName = normalized.nama_beasiswa || "";
    const scholarshipRaw = normalized.nominal_beasiswa ? Number(String(normalized.nominal_beasiswa).replace(/[^\d.-]/g, "")) : 0;
    const notes = normalized.catatan || "";
    if (!nisn || !/^\d{6,15}$/.test(nisn)) {
      errors.push({
        rowNumber,
        field: "nisn",
        message: "NISN wajib berupa angka 6-15 digit."
      });
      return;
    }
    if (!uniformName) {
      errors.push({
        rowNumber,
        field: "nama_seragam",
        message: "nama_seragam tidak boleh kosong."
      });
      return;
    }
    if (!size) {
      errors.push({
        rowNumber,
        field: "ukuran",
        message: "ukuran seragam wajib diisi."
      });
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push({
        rowNumber,
        field: "jumlah",
        message: "jumlah harus bilangan bulat minimal 1."
      });
      return;
    }
    if (!Number.isFinite(scholarshipRaw) || scholarshipRaw < 0) {
      errors.push({
        rowNumber,
        field: "nominal_beasiswa",
        message: "nominal_beasiswa tidak boleh negatif."
      });
      return;
    }
    valid.push({
      nisn,
      uniformName,
      size,
      quantity: qty,
      scholarshipName,
      scholarshipAmount: Math.round(scholarshipRaw),
      notes
    });
  });
  return { valid, errors };
}
function canManageAdminBills(role) {
  return role === "super_admin";
}
function resolveBillOverwriteScopes(role, effectivePermissions) {
  if (role === "super_admin") {
    return {
      deleteAll: true,
      scopes: [
        { billType: "spp", campus: 1 },
        { billType: "spp", campus: 2 },
        { billType: "pengembangan" }
      ]
    };
  }
  const scopes = [];
  if (effectivePermissions.includes("module_spp_campus_1")) {
    scopes.push({ billType: "spp", campus: 1 });
  }
  if (effectivePermissions.includes("module_spp_campus_2")) {
    scopes.push({ billType: "spp", campus: 2 });
  }
  if (effectivePermissions.includes("module_pengembangan")) {
    scopes.push({ billType: "pengembangan" });
  }
  return { deleteAll: false, scopes };
}
function findDuplicateStudentNisns(rows) {
  const seen = /* @__PURE__ */ new Map();
  const errors = [];
  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const firstRow = seen.get(row.nisn);
    if (firstRow !== void 0) {
      errors.push({
        rowNumber,
        field: "nisn",
        message: `NISN ${row.nisn} duplikat dengan baris ${firstRow} pada file Excel.`
      });
    } else {
      seen.set(row.nisn, rowNumber);
    }
  });
  return errors;
}
var ALL_EXPENSE_SCOPES = [
  "ppdb",
  "spp_1",
  "spp_2",
  "pengembangan"
];
function getAllowedExpenseScopes(role, effectivePermissions) {
  if (role === "super_admin") {
    return [...ALL_EXPENSE_SCOPES];
  }
  const scopes = [];
  if (effectivePermissions.includes("module_ppdb")) scopes.push("ppdb");
  if (effectivePermissions.includes("module_spp_campus_1")) scopes.push("spp_1");
  if (effectivePermissions.includes("module_spp_campus_2")) scopes.push("spp_2");
  if (effectivePermissions.includes("module_pengembangan")) scopes.push("pengembangan");
  return scopes;
}
function canAccessExpenseScope(role, effectivePermissions, scope) {
  return getAllowedExpenseScopes(role, effectivePermissions).includes(scope);
}
var INDONESIAN_ONES = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas"
];
function terbilangCore(n) {
  if (n < 12) return INDONESIAN_ONES[n];
  if (n < 20) return `${terbilangCore(n - 10)} Belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem2 = n % 10;
    return `${terbilangCore(tens)} Puluh${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 200) {
    const rem2 = n % 100;
    return `Seratus${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 1e3) {
    const hundreds = Math.floor(n / 100);
    const rem2 = n % 100;
    return `${terbilangCore(hundreds)} Ratus${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 2e3) {
    const rem2 = n % 1e3;
    return `Seribu${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 1e6) {
    const thousands = Math.floor(n / 1e3);
    const rem2 = n % 1e3;
    return `${terbilangCore(thousands)} Ribu${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 1e9) {
    const millions = Math.floor(n / 1e6);
    const rem2 = n % 1e6;
    return `${terbilangCore(millions)} Juta${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  if (n < 1e12) {
    const billions = Math.floor(n / 1e9);
    const rem2 = n % 1e9;
    return `${terbilangCore(billions)} Miliar${rem2 ? ` ${terbilangCore(rem2)}` : ""}`;
  }
  const trillions = Math.floor(n / 1e12);
  const rem = n % 1e12;
  return `${terbilangCore(trillions)} Triliun${rem ? ` ${terbilangCore(rem)}` : ""}`;
}
function numberToIndonesianWords(amount) {
  const clean = Math.max(0, Math.round(Number(amount) || 0));
  if (clean === 0) return "Nol Rupiah";
  return `${terbilangCore(clean).replace(/\s+/g, " ").trim()} Rupiah`;
}

// src/utils/signatureLayout.ts
var SIGNATURE_LAYOUT_LIMITS = {
  stampSize: { min: 48, max: 160 },
  signatureSize: { min: 36, max: 120 },
  offsetX: { min: -100, max: 140 },
  offsetY: { min: -70, max: 70 }
};
var DEFAULT_SIGNATURE_LAYOUT = {
  stampPosition: "left",
  stampSize: 96,
  stampOffsetX: 0,
  stampOffsetY: 0,
  headmasterSignatureSize: 64,
  headmasterSignatureOffsetX: 0,
  headmasterSignatureOffsetY: 0,
  treasurerSignatureSize: 64,
  treasurerSignatureOffsetX: 0,
  treasurerSignatureOffsetY: 0
};
function clampInt(value, fallback, min, max) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}
function normalizeSignatureLayout(raw) {
  let obj = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        obj = parsed;
      }
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === "object") {
    obj = raw;
  }
  const pos = obj.stampPosition;
  const stampPosition = pos === "left" || pos === "right" || pos === "overlap" ? pos : DEFAULT_SIGNATURE_LAYOUT.stampPosition;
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
    )
  };
}
function computePdfSignatureGeometry(rawLayout, opts) {
  const layout = normalizeSignatureLayout(rawLayout);
  const scale = 0.72;
  const gap = 8;
  const stampSizePt = Math.round(layout.stampSize * scale);
  const hmSigH = Math.round(layout.headmasterSignatureSize * scale);
  const hmSigW = Math.round(hmSigH * 2.15);
  const trSigH = Math.round(layout.treasurerSignatureSize * scale);
  const trSigW = Math.round(trSigH * 2.15);
  const blockHeight = 52;
  let baseStampX = opts.leftX;
  let baseHmSigX = opts.leftX;
  if (opts.hasStamp && opts.hasHmSig) {
    if (layout.stampPosition === "left") {
      baseStampX = opts.leftX;
      baseHmSigX = opts.leftX + stampSizePt + gap;
    } else if (layout.stampPosition === "right") {
      baseHmSigX = opts.leftX;
      baseStampX = opts.leftX + hmSigW + gap;
    } else {
      baseStampX = opts.leftX;
      baseHmSigX = opts.leftX + Math.round(stampSizePt * 0.45);
    }
  }
  const stampBaseY = opts.areaTopY + Math.round((blockHeight - stampSizePt) / 2);
  const hmSigBaseY = opts.areaTopY + Math.round((blockHeight - hmSigH) / 2);
  const trSigBaseY = opts.areaTopY + Math.round((blockHeight - trSigH) / 2);
  return {
    blockHeight,
    stamp: opts.hasStamp ? {
      x: baseStampX + Math.round(layout.stampOffsetX * scale),
      y: stampBaseY + Math.round(layout.stampOffsetY * scale),
      size: stampSizePt
    } : null,
    headmasterSig: opts.hasHmSig ? {
      x: baseHmSigX + Math.round(layout.headmasterSignatureOffsetX * scale),
      y: hmSigBaseY + Math.round(layout.headmasterSignatureOffsetY * scale),
      width: hmSigW,
      height: hmSigH
    } : null,
    treasurerSig: opts.hasTrSig ? {
      x: opts.rightX + Math.round(layout.treasurerSignatureOffsetX * scale),
      y: trSigBaseY + Math.round(layout.treasurerSignatureOffsetY * scale),
      width: trSigW,
      height: trSigH
    } : null
  };
}

// server/auth.ts
import crypto2 from "crypto";

// server/runtimeConfig.ts
import crypto from "crypto";
import path from "path";
function isVercelRuntime(env = process.env) {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL);
}
function resolveDatabaseConfig(env = process.env, cwd = process.cwd()) {
  const isVercel = isVercelRuntime(env);
  const tursoUrl = (env.TURSO_DATABASE_URL || "").trim();
  const tursoAuthToken = (env.TURSO_AUTH_TOKEN || "").trim() || void 0;
  if (tursoUrl) {
    return {
      mode: "turso",
      isVercel,
      isEphemeral: false,
      tursoUrl,
      tursoAuthToken,
      sqlitePath: null
    };
  }
  if (isVercel) {
    return {
      mode: "sqlite-tmp",
      isVercel: true,
      isEphemeral: true,
      tursoUrl: null,
      tursoAuthToken: void 0,
      sqlitePath: "/tmp/siakad_keuangan.db"
    };
  }
  return {
    mode: "sqlite-local",
    isVercel: false,
    isEphemeral: false,
    tursoUrl: null,
    tursoAuthToken: void 0,
    sqlitePath: path.resolve(cwd, "data", "siakad_keuangan.db")
  };
}
var cachedLocalSecret = null;
function resolveSessionSecret(env = process.env) {
  const configured = (env.SESSION_SECRET || "").trim();
  if (configured.length >= 16) {
    return configured;
  }
  if (isVercelRuntime(env)) {
    const seed = (env.VERCEL_PROJECT_PRODUCTION_URL || "").trim() || (env.VERCEL_BRANCH_URL || "").trim() || (env.VERCEL_URL || "").trim() || (env.TURSO_DATABASE_URL || "").trim() || "siakad-keuangan-vercel-fallback-seed";
    return crypto.createHmac("sha256", "siakad-keuangan-vercel-session-v1").update(seed).digest("hex");
  }
  if (!cachedLocalSecret) {
    cachedLocalSecret = crypto.randomBytes(32).toString("hex");
  }
  return cachedLocalSecret;
}
function normalizeSqlParams(params) {
  return params.map((value) => {
    if (value === void 0 || value === null) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "string" || typeof value === "number" || typeof value === "bigint" || value instanceof Uint8Array) {
      return value;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    return String(value);
  });
}
function createAsyncMutex() {
  let tail = Promise.resolve();
  return async function runExclusive(task) {
    const previous = tail;
    let release;
    tail = new Promise((resolve) => {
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

// server/auth.ts
var RUNTIME_SESSION_SECRET = resolveSessionSecret();
function hashPassword(plainPassword) {
  const salt = crypto2.randomBytes(16).toString("hex");
  const derived = crypto2.scryptSync(plainPassword, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(plainPassword, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto2.scryptSync(plainPassword, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto2.timingSafeEqual(keyBuf, derivedBuf);
}
function signAuthToken(userId, ttlSeconds = 60 * 60 * 12) {
  const payload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1e3) + ttlSeconds
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto2.createHmac("sha256", RUNTIME_SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifyAuthToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto2.createHmac("sha256", RUNTIME_SESSION_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto2.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
function createAuthMiddleware(loadUser) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
      if (!token) {
        res.status(401).json({ error: "Sesi tidak ditemukan. Silakan login terlebih dahulu." });
        return;
      }
      const payload = verifyAuthToken(token);
      if (!payload) {
        res.status(401).json({ error: "Sesi telah kedaluwarsa atau tidak valid." });
        return;
      }
      const user = await loadUser(payload.uid);
      if (!user) {
        res.status(401).json({ error: "Akun pengguna tidak aktif atau tidak ditemukan." });
        return;
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
function requirePermission(...allowed) {
  return (req, res, next) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (user.role === "super_admin") {
      next();
      return;
    }
    const hasAny = allowed.some((perm) => user.effectivePermissions.includes(perm));
    if (!hasAny) {
      res.status(403).json({
        error: "Akses ditolak. Anda tidak memiliki hak akses untuk modul ini."
      });
      return;
    }
    next();
  };
}
function assertCampusAccess(user, campus) {
  return canAccessSppCampus(user.role, user.effectivePermissions, campus);
}
function buildEffectiveUser(row, customPermissions) {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    role: row.role,
    assignedCampus: row.assigned_campus === 1 || row.assigned_campus === 2 ? row.assigned_campus : null,
    nipNiy: row.nip_niy || "-",
    dashboardBackground: row.dashboardBackground ?? null,
    customPermissions,
    effectivePermissions: resolveEffectivePermissions(row.role, customPermissions)
  };
}

// server/db.ts
import fs from "fs";
import path2 from "path";
import { fileURLToPath } from "url";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'bendahara_ppdb', 'bendahara_spp_1', 'bendahara_spp_2', 'bendahara_pengembangan')),
  assigned_campus INTEGER CHECK (assigned_campus IN (1, 2) OR assigned_campus IS NULL),
  nip_niy TEXT NOT NULL DEFAULT '-',
  signature_data TEXT,
  dashboard_background TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL,
  granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, permission_key)
);

CREATE TABLE IF NOT EXISTS school_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  school_name TEXT NOT NULL,
  foundation_name TEXT NOT NULL DEFAULT '',
  npsn TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  website TEXT NOT NULL,
  city TEXT NOT NULL,
  headmaster_name TEXT NOT NULL,
  headmaster_nip TEXT NOT NULL,
  main_treasurer_name TEXT NOT NULL,
  main_treasurer_nip TEXT NOT NULL,
  logo_data TEXT,
  headmaster_signature_data TEXT,
  treasurer_signature_data TEXT,
  stamp_data TEXT,
  signature_layout TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS academic_years (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS majors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  major_id INTEGER NOT NULL REFERENCES majors(id) ON DELETE RESTRICT,
  campus INTEGER NOT NULL CHECK (campus IN (1, 2)),
  academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  UNIQUE(name, academic_year_id)
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nisn TEXT NOT NULL UNIQUE,
  nis TEXT NOT NULL,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('L', 'P')),
  campus INTEGER NOT NULL CHECK (campus IN (1, 2)),
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
  major_id INTEGER NOT NULL REFERENCES majors(id) ON DELETE RESTRICT,
  academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  parent_name TEXT NOT NULL DEFAULT '-',
  parent_phone TEXT NOT NULL DEFAULT '-',
  is_ppdb_new INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'lulus', 'pindah')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uniform_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  available_sizes TEXT NOT NULL DEFAULT '["S","M","L","XL","XXL"]',
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS ppdb_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  total_uniform_amount INTEGER NOT NULL DEFAULT 0,
  scholarship_name TEXT NOT NULL DEFAULT '',
  scholarship_amount INTEGER NOT NULL DEFAULT 0,
  net_bill_amount INTEGER NOT NULL DEFAULT 0,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'belum_lunas' CHECK (status IN ('belum_lunas', 'cicilan', 'lunas')),
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(student_id, academic_year_id)
);

CREATE TABLE IF NOT EXISTS ppdb_order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES ppdb_orders(id) ON DELETE CASCADE,
  uniform_item_id INTEGER NOT NULL REFERENCES uniform_items(id) ON DELETE RESTRICT,
  size TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS ppdb_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES ppdb_orders(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Tunai',
  receipt_no TEXT NOT NULL,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  bill_type TEXT NOT NULL CHECK (bill_type IN ('spp', 'pengembangan')),
  campus INTEGER NOT NULL CHECK (campus IN (1, 2)),
  title TEXT NOT NULL,
  billing_month INTEGER CHECK (billing_month BETWEEN 1 AND 12 OR billing_month IS NULL),
  billing_year INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'belum_lunas' CHECK (status IN ('belum_lunas', 'cicilan', 'lunas')),
  due_date TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bill_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Tunai',
  receipt_no TEXT NOT NULL,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_no TEXT NOT NULL UNIQUE,
  expense_scope TEXT NOT NULL CHECK (expense_scope IN ('ppdb', 'spp_1', 'spp_2', 'pengembangan')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  expense_date TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Tunai',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recorded_by_name TEXT NOT NULL,
  recorded_by_nip TEXT NOT NULL DEFAULT '-',
  recorded_by_role TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;
function mapLibsqlRow(rs, rowIndex) {
  const row = rs.rows[rowIndex];
  const out = {};
  rs.columns.forEach((col, colIdx) => {
    const val = row[colIdx];
    out[col] = typeof val === "bigint" ? Number(val) : val;
  });
  return out;
}
function wrapLibsqlTarget(target) {
  return {
    async get(sql, ...params) {
      const rs = await target.execute({
        sql,
        args: normalizeSqlParams(params)
      });
      if (rs.rows.length === 0) return void 0;
      return mapLibsqlRow(rs, 0);
    },
    async all(sql, ...params) {
      const rs = await target.execute({
        sql,
        args: normalizeSqlParams(params)
      });
      return rs.rows.map((_, idx) => mapLibsqlRow(rs, idx));
    },
    async run(sql, ...params) {
      const rs = await target.execute({
        sql,
        args: normalizeSqlParams(params)
      });
      return {
        changes: Number(rs.rowsAffected ?? 0),
        lastInsertRowid: Number(rs.lastInsertRowid ?? 0)
      };
    },
    async exec(sql) {
      await target.executeMultiple(sql);
    }
  };
}
function createDirectSqliteExecutor(sqlite) {
  return {
    async get(sql, ...params) {
      return sqlite.prepare(sql).get(...normalizeSqlParams(params));
    },
    async all(sql, ...params) {
      return sqlite.prepare(sql).all(...normalizeSqlParams(params));
    },
    async run(sql, ...params) {
      const info = sqlite.prepare(sql).run(...normalizeSqlParams(params));
      return {
        changes: Number(info.changes ?? 0),
        lastInsertRowid: Number(info.lastInsertRowid ?? 0)
      };
    },
    async exec(sql) {
      sqlite.exec(sql);
    }
  };
}
var cachedClientPromise = null;
var localMutex = createAsyncMutex();
function createLibsqlDatabaseClient(client) {
  const base = wrapLibsqlTarget(client);
  return {
    ...base,
    async transaction(fn) {
      const tx = await client.transaction("write");
      const txExec = wrapLibsqlTarget(tx);
      try {
        const result = await fn(txExec);
        await tx.commit();
        return result;
      } catch (err) {
        try {
          await tx.rollback();
        } catch {
        }
        throw err;
      } finally {
        tx.close();
      }
    }
  };
}
async function getDatabaseClient() {
  if (!cachedClientPromise) {
    cachedClientPromise = (async () => {
      const cfg = resolveDatabaseConfig();
      if (cfg.mode === "turso" && cfg.tursoUrl) {
        const { createClient } = await import("@libsql/client/web");
        const client = createClient({
          url: cfg.tursoUrl,
          authToken: cfg.tursoAuthToken
        });
        return createLibsqlDatabaseClient(client);
      }
      const dbFile = cfg.sqlitePath || path2.resolve(process.cwd(), "data", "siakad_keuangan.db");
      const dbDir = path2.dirname(dbFile);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
      try {
        const { default: Database } = await import("better-sqlite3");
        const sqlite = new Database(dbFile);
        sqlite.pragma("journal_mode = WAL");
        sqlite.pragma("foreign_keys = ON");
        const direct = createDirectSqliteExecutor(sqlite);
        return {
          async get(sql, ...params) {
            return localMutex(() => direct.get(sql, ...params));
          },
          async all(sql, ...params) {
            return localMutex(() => direct.all(sql, ...params));
          },
          async run(sql, ...params) {
            return localMutex(() => direct.run(sql, ...params));
          },
          async exec(sql) {
            return localMutex(() => direct.exec(sql));
          },
          async transaction(fn) {
            return localMutex(async () => {
              sqlite.exec("BEGIN IMMEDIATE");
              try {
                const result = await fn(direct);
                sqlite.exec("COMMIT");
                return result;
              } catch (err) {
                try {
                  sqlite.exec("ROLLBACK");
                } catch {
                }
                throw err;
              }
            });
          }
        };
      } catch (sqliteErr) {
        console.warn("better-sqlite3 unavailable, falling back to @libsql/client file driver:", sqliteErr);
        const { createClient } = await import("@libsql/client");
        const client = createClient({ url: `file:${dbFile}` });
        const wrapper = createLibsqlDatabaseClient(client);
        await wrapper.exec("PRAGMA foreign_keys = ON");
        return wrapper;
      }
    })().catch((err) => {
      cachedClientPromise = null;
      throw err;
    });
  }
  return cachedClientPromise;
}
var db = {
  async get(sql, ...params) {
    const client = await getDatabaseClient();
    return client.get(sql, ...params);
  },
  async all(sql, ...params) {
    const client = await getDatabaseClient();
    return client.all(sql, ...params);
  },
  async run(sql, ...params) {
    const client = await getDatabaseClient();
    return client.run(sql, ...params);
  },
  async exec(sql) {
    const client = await getDatabaseClient();
    return client.exec(sql);
  },
  async transaction(fn) {
    const client = await getDatabaseClient();
    return client.transaction(fn);
  }
};
function loadDefaultCrestDataUri() {
  try {
    const candidates = [
      path2.resolve(process.cwd(), "public/assets/logo-sekolah.png"),
      path2.resolve(__dirname, "../public/assets/logo-sekolah.png")
    ];
    for (const logoPath of candidates) {
      if (fs.existsSync(logoPath)) {
        const buf = fs.readFileSync(logoPath);
        return `data:image/png;base64,${buf.toString("base64")}`;
      }
    }
    return null;
  } catch {
    return null;
  }
}
async function seedSampleExpenses(executor) {
  const countRow = await executor.get("SELECT COUNT(*) as c FROM expenses");
  if ((countRow?.c || 0) > 0) return;
  const users = await executor.all("SELECT id, username, name, nip_niy, role FROM users");
  const byRole = new Map(users.map((u) => [u.role, u]));
  const ppdbUser = byRole.get("bendahara_ppdb");
  const spp1User = byRole.get("bendahara_spp_1");
  const spp2User = byRole.get("bendahara_spp_2");
  const pengUser = byRole.get("bendahara_pengembangan");
  const seeds = [
    {
      voucherNo: "BKK-PPDB-202608-001",
      scope: "ppdb",
      category: "Pengadaan Seragam / Vendor",
      title: "Pembayaran DP Konveksi Seragam Batik & Olahraga Gelombang 1",
      recipientName: "CV Konveksi Mandiri Blora",
      amount: 175e4,
      date: "2026-08-05",
      method: "Transfer Bank",
      notes: "Pelunasan tahap 1 pengadaan 35 stel seragam siswa baru.",
      user: ppdbUser
    },
    {
      voucherNo: "BKK-SPP1-202608-001",
      scope: "spp_1",
      category: "Pemeliharaan & Listrik/Internet",
      title: "Pembayaran Tagihan Listrik & Internet Fiber Kampus 1 Bulan Agustus",
      recipientName: "PLN & Telkom Indonesia (Kampus 1)",
      amount: 125e4,
      date: "2026-08-14",
      method: "Transfer Bank",
      notes: "Operasional rutin lab komputer dan ruang kelas Kampus 1.",
      user: spp1User
    },
    {
      voucherNo: "BKK-SPP2-202608-001",
      scope: "spp_2",
      category: "Perlengkapan & ATK",
      title: "Pengadaan Kertas HVS, Tinta Printer & ATK Administrasi Kampus 2",
      recipientName: "Toko Alat Tulis Sejahtera",
      amount: 65e4,
      date: "2026-08-16",
      method: "Tunai",
      notes: "Kebutuhan cetak administrasi dan ujian Kampus 2.",
      user: spp2User
    },
    {
      voucherNo: "BKK-DEV-202608-001",
      scope: "pengembangan",
      category: "Sarana & Prasarana",
      title: "Peremajaan Switch Gigabit & Kabel Jaringan Lab TKJ",
      recipientName: "PT Jaringan Edukasi Nusantara",
      amount: 24e5,
      date: "2026-08-20",
      method: "Transfer Bank",
      notes: "Peningkatan infrastruktur jaringan praktikum jurusan TKJ & RPL.",
      user: pengUser
    }
  ];
  const insertSql = `
    INSERT INTO expenses (
      voucher_no, expense_scope, category, title, recipient_name, amount,
      expense_date, payment_method, notes, recorded_by, recorded_by_name,
      recorded_by_nip, recorded_by_role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  for (const s of seeds) {
    await executor.run(
      insertSql,
      s.voucherNo,
      s.scope,
      s.category,
      s.title,
      s.recipientName,
      s.amount,
      s.date,
      s.method,
      s.notes,
      s.user?.id ?? null,
      s.user?.name ?? "Bendahara Sekolah",
      s.user?.nip_niy ?? "-",
      s.user?.role ?? "super_admin"
    );
  }
}
async function initDatabase() {
  const hadExpensesTable = Boolean(
    await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='expenses'")
  );
  await db.exec(SCHEMA_SQL);
  const userCols = await db.all("PRAGMA table_info(users)");
  if (!userCols.some((c) => c.name === "dashboard_background")) {
    await db.exec("ALTER TABLE users ADD COLUMN dashboard_background TEXT");
  }
  const schoolCols = await db.all("PRAGMA table_info(school_profile)");
  if (!schoolCols.some((c) => c.name === "signature_layout")) {
    await db.exec("ALTER TABLE school_profile ADD COLUMN signature_layout TEXT");
  }
  const userCountRow = await db.get("SELECT COUNT(*) as c FROM users");
  if ((userCountRow?.c || 0) > 0) {
    if (!hadExpensesTable) {
      await db.transaction((tx) => seedSampleExpenses(tx));
    }
    const currentSchool = await db.get("SELECT school_name, npsn, email, headmaster_name FROM school_profile WHERE id = 1");
    const isLegacySeed = currentSchool?.school_name === "SMK NUSANTARA TERPADU" || currentSchool?.school_name === "SMK Muhammadiyah Ngawen" && (currentSchool?.npsn === "20407128" || currentSchool?.email === "keuangan@smkmuhngawen.sch.id" || currentSchool?.headmaster_name === "Drs. H. Ahmad Hidayat, M.Pd.");
    if (isLegacySeed) {
      const existingLogo = loadDefaultCrestDataUri();
      await db.run(
        `UPDATE school_profile
         SET school_name = '',
             foundation_name = '',
             npsn = '',
             address = '',
             phone = '',
             email = '',
             website = '',
             city = '',
             headmaster_name = '',
             headmaster_nip = '',
             main_treasurer_name = '',
             main_treasurer_nip = '',
             logo_data = COALESCE(logo_data, ?),
             updated_at = datetime('now')
         WHERE id = 1`,
        existingLogo
      );
    }
    return;
  }
  await db.transaction(async (tx) => {
    const defaultLogo = loadDefaultCrestDataUri();
    await tx.run(
      `INSERT INTO school_profile (
         id, school_name, foundation_name, npsn, address, phone, email, website, city,
         headmaster_name, headmaster_nip, main_treasurer_name, main_treasurer_nip, logo_data
       ) VALUES (1, '', '', '', '', '', '', '', '', '', '', '', '', ?)`,
      defaultLogo
    );
    const insertUserSql = `
      INSERT INTO users (username, name, email, password_hash, role, assigned_campus, nip_niy)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    const adminId = (await tx.run(
      insertUserSql,
      "superadmin",
      "Budi Santoso, S.Kom.",
      "admin@smknusantara.sch.id",
      hashPassword("admin123"),
      "super_admin",
      null,
      "NIY. 20100101 001"
    )).lastInsertRowid;
    const b1Id = (await tx.run(
      insertUserSql,
      "bendahara_ppdb",
      "Rina Kusumawati, S.Pd.",
      "ppdb@smknusantara.sch.id",
      hashPassword("bendahara123"),
      "bendahara_ppdb",
      null,
      "NIY. 20150712 009"
    )).lastInsertRowid;
    const b2Id = (await tx.run(
      insertUserSql,
      "bendahara_spp1",
      "Dewi Sartika, S.E.",
      "spp1@smknusantara.sch.id",
      hashPassword("bendahara123"),
      "bendahara_spp_1",
      1,
      "NIY. 20160304 011"
    )).lastInsertRowid;
    const b3Id = (await tx.run(
      insertUserSql,
      "bendahara_spp2",
      "Agus Pratomo, S.E.",
      "spp2@smknusantara.sch.id",
      hashPassword("bendahara123"),
      "bendahara_spp_2",
      2,
      "NIY. 20180819 017"
    )).lastInsertRowid;
    const b4Id = (await tx.run(
      insertUserSql,
      "bendahara_pengembangan",
      "Hendra Wijaya, S.Ak.",
      "pengembangan@smknusantara.sch.id",
      hashPassword("bendahara123"),
      "bendahara_pengembangan",
      null,
      "NIY. 20190115 022"
    )).lastInsertRowid;
    await tx.run("INSERT INTO academic_years (name, is_active) VALUES (?, ?)", "2025/2026", 0);
    const activeYearId = (await tx.run("INSERT INTO academic_years (name, is_active) VALUES (?, ?)", "2026/2027", 1)).lastInsertRowid;
    const tkjId = (await tx.run("INSERT INTO majors (code, name) VALUES (?, ?)", "TKJ", "Teknik Komputer & Jaringan")).lastInsertRowid;
    const rplId = (await tx.run("INSERT INTO majors (code, name) VALUES (?, ?)", "RPL", "Rekayasa Perangkat Lunak")).lastInsertRowid;
    const aklId = (await tx.run("INSERT INTO majors (code, name) VALUES (?, ?)", "AKL", "Akuntansi & Keuangan Lembaga")).lastInsertRowid;
    const insertClassSql = "INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)";
    const cXTKJ1 = (await tx.run(insertClassSql, "X TKJ 1", "X", tkjId, 1, activeYearId)).lastInsertRowid;
    const cXRPL1 = (await tx.run(insertClassSql, "X RPL 1", "X", rplId, 1, activeYearId)).lastInsertRowid;
    const cXITKJ1 = (await tx.run(insertClassSql, "XI TKJ 1", "XI", tkjId, 1, activeYearId)).lastInsertRowid;
    const cXAKL1 = (await tx.run(insertClassSql, "X AKL 1", "X", aklId, 2, activeYearId)).lastInsertRowid;
    const cXIAKL1 = (await tx.run(insertClassSql, "XI AKL 1", "XI", aklId, 2, activeYearId)).lastInsertRowid;
    const cXIIRPL2 = (await tx.run(insertClassSql, "XII RPL 2", "XII", rplId, 2, activeYearId)).lastInsertRowid;
    const insertStudentSql = `
      INSERT INTO students (
        nisn, nis, full_name, gender, campus, class_id, major_id, academic_year_id,
        parent_name, parent_phone, is_ppdb_new, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif')
    `;
    const studentsData = [
      ["0091001001", "261001", "Aditya Pratama", "L", 1, cXTKJ1, tkjId, "Bambang Pratama", "081234560001", 1],
      ["0091001002", "261002", "Nadia Putri Lestari", "P", 1, cXTKJ1, tkjId, "Siti Lestari", "081234560002", 1],
      ["0091001003", "261003", "Rizky Maulana", "L", 1, cXRPL1, rplId, "Hasanudin", "081234560003", 1],
      ["0091001004", "261004", "Aulia Rahmawati", "P", 1, cXRPL1, rplId, "Supriyatno", "081234560004", 1],
      ["0081002001", "251011", "Fajar Nugroho", "L", 1, cXITKJ1, tkjId, "Sumarno", "081234560005", 0],
      ["0081002002", "251012", "Intan Permata Sari", "P", 1, cXITKJ1, tkjId, "Yulianto", "081234560006", 0],
      ["0092001001", "262001", "Salsabila Az-Zahra", "P", 2, cXAKL1, aklId, "Muhamad Yusuf", "081234560007", 1],
      ["0092001002", "262002", "Dimas Wahyudi", "L", 2, cXAKL1, aklId, "Tono Wahyudi", "081234560008", 1],
      ["0082002001", "252015", "Citra Dewi Anggraini", "P", 2, cXIAKL1, aklId, "Slamet Riyadi", "081234560009", 0],
      ["0082002002", "252016", "Bagas Saputra", "L", 2, cXIAKL1, aklId, "Darmawan", "081234560010", 0],
      ["0072003001", "242022", "Putri Maharani", "P", 2, cXIIRPL2, rplId, "Sutrisno", "081234560011", 0],
      ["0072003002", "242023", "Farhan Ramadhan", "L", 2, cXIIRPL2, rplId, "Zainal Abidin", "081234560012", 0]
    ];
    const studentIds = [];
    for (const s of studentsData) {
      const id = (await tx.run(
        insertStudentSql,
        s[0],
        s[1],
        s[2],
        s[3],
        s[4],
        s[5],
        s[6],
        activeYearId,
        s[7],
        s[8],
        s[9]
      )).lastInsertRowid;
      studentIds.push({ id, campus: s[4], isPpdb: s[9] });
    }
    const insertUniformSql = "INSERT INTO uniform_items (name, unit_price, available_sizes) VALUES (?, ?, ?)";
    const uOlahraga = (await tx.run(insertUniformSql, "Seragam Olahraga", 185e3, JSON.stringify(["S", "M", "L", "XL", "XXL"]))).lastInsertRowid;
    const uBatik = (await tx.run(insertUniformSql, "Seragam Batik Sekolah", 165e3, JSON.stringify(["S", "M", "L", "XL", "XXL"]))).lastInsertRowid;
    const uAlmamater = (await tx.run(insertUniformSql, "Jas Almamater", 24e4, JSON.stringify(["S", "M", "L", "XL", "XXL"]))).lastInsertRowid;
    const uPraktik = (await tx.run(insertUniformSql, "Seragam Praktik Kejuruan", 21e4, JSON.stringify(["S", "M", "L", "XL", "XXL"]))).lastInsertRowid;
    const uAtribut = (await tx.run(insertUniformSql, "Paket Atribut (Topi, Dasi, Sabuk, Bed)", 95e3, JSON.stringify(["All Size"]))).lastInsertRowid;
    const ppdbSeeds = [
      {
        studentId: studentIds[0].id,
        items: [
          { uniformItemId: uOlahraga, size: "L", quantity: 1, unitPrice: 185e3 },
          { uniformItemId: uBatik, size: "L", quantity: 1, unitPrice: 165e3 },
          { uniformItemId: uAlmamater, size: "L", quantity: 1, unitPrice: 24e4 },
          { uniformItemId: uAtribut, size: "All Size", quantity: 1, unitPrice: 95e3 }
        ],
        scholarshipName: "Beasiswa Prestasi Akademik",
        scholarshipAmount: 2e5,
        paidAmount: 485e3
      },
      {
        studentId: studentIds[1].id,
        items: [
          { uniformItemId: uOlahraga, size: "M", quantity: 1, unitPrice: 185e3 },
          { uniformItemId: uBatik, size: "M", quantity: 1, unitPrice: 165e3 },
          { uniformItemId: uAlmamater, size: "M", quantity: 1, unitPrice: 24e4 },
          { uniformItemId: uPraktik, size: "M", quantity: 1, unitPrice: 21e4 },
          { uniformItemId: uAtribut, size: "All Size", quantity: 1, unitPrice: 95e3 }
        ],
        scholarshipName: "Potongan Gelombang 1",
        scholarshipAmount: 15e4,
        paidAmount: 4e5
      },
      {
        studentId: studentIds[2].id,
        items: [
          { uniformItemId: uOlahraga, size: "XL", quantity: 1, unitPrice: 185e3 },
          { uniformItemId: uBatik, size: "XL", quantity: 1, unitPrice: 165e3 },
          { uniformItemId: uAlmamater, size: "XL", quantity: 1, unitPrice: 24e4 }
        ],
        scholarshipName: "",
        scholarshipAmount: 0,
        paidAmount: 0
      },
      {
        studentId: studentIds[6].id,
        items: [
          { uniformItemId: uOlahraga, size: "M", quantity: 1, unitPrice: 185e3 },
          { uniformItemId: uBatik, size: "M", quantity: 1, unitPrice: 165e3 },
          { uniformItemId: uAlmamater, size: "M", quantity: 1, unitPrice: 24e4 },
          { uniformItemId: uAtribut, size: "All Size", quantity: 1, unitPrice: 95e3 }
        ],
        scholarshipName: "Beasiswa KIP / Yatim",
        scholarshipAmount: 35e4,
        paidAmount: 335e3
      }
    ];
    const insertOrderSql = `
      INSERT INTO ppdb_orders (
        student_id, academic_year_id, total_uniform_amount, scholarship_name,
        scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const insertOrderItemSql = `
      INSERT INTO ppdb_order_items (order_id, uniform_item_id, size, quantity, unit_price, subtotal)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    const insertPpdbPaySql = `
      INSERT INTO ppdb_payments (order_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    for (let index = 0; index < ppdbSeeds.length; index++) {
      const seed = ppdbSeeds[index];
      const totals = calculatePpdbTotals(seed.items, seed.scholarshipAmount);
      const status = computePaymentStatus(totals.netBillAmount, seed.paidAmount);
      const orderId = (await tx.run(
        insertOrderSql,
        seed.studentId,
        activeYearId,
        totals.totalUniformAmount,
        seed.scholarshipName,
        totals.appliedScholarship,
        totals.netBillAmount,
        seed.paidAmount,
        status,
        "Pendaftaran PPDB Gelombang 1",
        b1Id
      )).lastInsertRowid;
      for (const item of seed.items) {
        await tx.run(
          insertOrderItemSql,
          orderId,
          item.uniformItemId,
          item.size,
          item.quantity,
          item.unitPrice,
          item.quantity * item.unitPrice
        );
      }
      if (seed.paidAmount > 0) {
        await tx.run(
          insertPpdbPaySql,
          orderId,
          seed.paidAmount,
          "2026-07-15",
          index % 2 === 0 ? "Transfer Bank" : "Tunai",
          `PPDB-2026-00${index + 1}`,
          b1Id,
          "Pembayaran awal seragam PPDB"
        );
      }
    }
    const insertBillSql = `
      INSERT INTO bills (
        student_id, bill_type, campus, title, billing_month, billing_year,
        amount, paid_amount, status, due_date, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const insertBillPaySql = `
      INSERT INTO bill_payments (bill_id, amount, payment_date, payment_method, receipt_no, recorded_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    const sppMonths = [
      { m: 7, name: "Juli 2026", due: "2026-07-20" },
      { m: 8, name: "Agustus 2026", due: "2026-08-20" },
      { m: 9, name: "September 2026", due: "2026-09-20" }
    ];
    for (let idx = 0; idx < studentIds.length; idx++) {
      const st = studentIds[idx];
      const sppCreator = st.campus === 1 ? b2Id : b3Id;
      const sppNominal = st.campus === 1 ? 35e4 : 325e3;
      for (let mIdx = 0; mIdx < sppMonths.length; mIdx++) {
        const mon = sppMonths[mIdx];
        let paid = 0;
        if (mIdx === 0) paid = sppNominal;
        else if (mIdx === 1 && idx % 2 === 0) paid = sppNominal;
        else if (mIdx === 1 && idx % 3 === 0) paid = 15e4;
        const status = computePaymentStatus(sppNominal, paid);
        const billId = (await tx.run(
          insertBillSql,
          st.id,
          "spp",
          st.campus,
          `SPP ${mon.name}`,
          mon.m,
          2026,
          sppNominal,
          paid,
          status,
          mon.due,
          sppCreator
        )).lastInsertRowid;
        if (paid > 0) {
          await tx.run(
            insertBillPaySql,
            billId,
            paid,
            `2026-0${mon.m}-12`,
            idx % 2 === 0 ? "Transfer Bank" : "Tunai",
            `SPP-K${st.campus}-${mon.m}-${100 + idx}`,
            sppCreator,
            `Pembayaran SPP ${mon.name}`
          );
        }
      }
      const pengNominal = st.isPpdb ? 25e5 : 12e5;
      const pengPaid = idx % 3 === 0 ? pengNominal : idx % 2 === 0 ? 1e6 : 0;
      const pengStatus = computePaymentStatus(pengNominal, pengPaid);
      const pengId = (await tx.run(
        insertBillSql,
        st.id,
        "pengembangan",
        st.campus,
        st.isPpdb ? "Dana Pengembangan Gedung & Lab TA 2026/2027" : "Dana Kegiatan & Praktikum TA 2026/2027",
        7,
        2026,
        pengNominal,
        pengPaid,
        pengStatus,
        "2026-10-30",
        b4Id
      )).lastInsertRowid;
      if (pengPaid > 0) {
        await tx.run(
          insertBillPaySql,
          pengId,
          pengPaid,
          "2026-07-25",
          "Transfer Bank",
          `DEV-2026-${200 + idx}`,
          b4Id,
          "Pembayaran Dana Pengembangan"
        );
      }
    }
    const insertLogSql = `
      INSERT INTO activity_logs (user_id, user_name, role, action, module, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    await tx.run(insertLogSql, adminId, "Budi Santoso, S.Kom.", "super_admin", "INIT_SYSTEM", "Master Data", "Inisialisasi sistem keuangan terpadu Kampus 1 & Kampus 2.");
    await tx.run(insertLogSql, b1Id, "Rina Kusumawati, S.Pd.", "bendahara_ppdb", "CREATE_PPDB_ORDER", "PPDB", "Mencatat pesanan seragam & beasiswa 4 siswa baru PPDB.");
    await tx.run(insertLogSql, b2Id, "Dewi Sartika, S.E.", "bendahara_spp_1", "GENERATE_SPP", "SPP Kampus 1", "Menerbitkan tagihan SPP Juli-September 2026 Kampus 1.");
    await tx.run(insertLogSql, b3Id, "Agus Pratomo, S.E.", "bendahara_spp_2", "GENERATE_SPP", "SPP Kampus 2", "Menerbitkan tagihan SPP Juli-September 2026 Kampus 2.");
    await tx.run(insertLogSql, b4Id, "Hendra Wijaya, S.Ak.", "bendahara_pengembangan", "CREATE_BILL", "Pengembangan", "Menerbitkan tagihan Dana Pengembangan & Kegiatan TA 2026/2027.");
    await seedSampleExpenses(tx);
  });
}
var initPromise = null;
function ensureDatabaseInitialized() {
  if (!initPromise) {
    initPromise = initDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
async function loadUserById(userId) {
  const row = await db.get(
    `SELECT id, username, name, email, role, assigned_campus, nip_niy, dashboard_background, is_active
     FROM users WHERE id = ?`,
    userId
  );
  if (!row || row.is_active !== 1) return null;
  let dashboardBackground = null;
  if (row.dashboard_background) {
    try {
      dashboardBackground = JSON.parse(row.dashboard_background);
    } catch {
      dashboardBackground = null;
    }
  }
  const permRows = await db.all(
    "SELECT permission_key FROM user_permissions WHERE user_id = ?",
    row.id
  );
  return buildEffectiveUser(
    {
      ...row,
      dashboardBackground
    },
    permRows.map((p) => p.permission_key)
  );
}
async function logActivity(user, action, module, details) {
  await db.run(
    `INSERT INTO activity_logs (user_id, user_name, role, action, module, details)
     VALUES (?, ?, ?, ?, ?, ?)`,
    user.id,
    user.name,
    user.role,
    action,
    module,
    details
  );
}

// server/excel.ts
import * as XLSX from "xlsx";
function buildStudentTemplateBuffer() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      nisn: "0091009901",
      nis: "261099",
      nama_lengkap: "Muhammad Ilham",
      jenis_kelamin: "L",
      kampus: 1,
      jurusan: "TKJ",
      kelas: "X TKJ 1",
      tingkat: "X",
      nama_wali: "Hendra Gunawan",
      no_hp_wali: "081299001122",
      status_ppdb: "ya"
    },
    {
      nisn: "0092009902",
      nis: "262099",
      nama_lengkap: "Zahra Khairunnisa",
      jenis_kelamin: "P",
      kampus: 2,
      jurusan: "AKL",
      kelas: "X AKL 1",
      tingkat: "X",
      nama_wali: "Siti Aminah",
      no_hp_wali: "081299003344",
      status_ppdb: "ya"
    }
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [
    { wch: 15 },
    { wch: 10 },
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Template_Siswa");
  const guide = [
    { Kolom: "nisn", Keterangan: "Wajib. Nomor Induk Siswa Nasional (6-15 digit angka)." },
    { Kolom: "nis", Keterangan: "Nomor Induk Sekolah." },
    { Kolom: "nama_lengkap", Keterangan: "Wajib. Nama lengkap siswa." },
    { Kolom: "jenis_kelamin", Keterangan: "Wajib. Isi L atau P." },
    { Kolom: "kampus", Keterangan: "Wajib. Isi 1 (Kampus 1) atau 2 (Kampus 2)." },
    { Kolom: "jurusan", Keterangan: "Wajib. Kode atau nama jurusan (misal: TKJ, RPL, AKL)." },
    { Kolom: "kelas", Keterangan: "Wajib. Nama kelas (misal: X TKJ 1)." },
    { Kolom: "tingkat", Keterangan: "Opsional. X, XI, atau XII." },
    { Kolom: "status_ppdb", Keterangan: 'Opsional. Isi "ya" untuk siswa baru PPDB.' }
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide["!cols"] = [{ wch: 18 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
async function exportStudentsBuffer() {
  const wb = XLSX.utils.book_new();
  const rows = await db.all(
    `SELECT s.nisn, s.nis, s.full_name as fullName, s.gender, s.campus,
            m.code as majorCode, c.name as className, c.grade_level as gradeLevel,
            s.parent_name as parentName, s.parent_phone as parentPhone,
            s.is_ppdb_new as isPpdbNew
     FROM students s
     JOIN classes c ON c.id = s.class_id
     JOIN majors m ON m.id = s.major_id
     ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`
  );
  const sheetRows = rows.map((r) => ({
    nisn: r.nisn,
    nis: r.nis,
    nama_lengkap: r.fullName,
    jenis_kelamin: r.gender,
    kampus: r.campus,
    jurusan: r.majorCode,
    kelas: r.className,
    tingkat: r.gradeLevel,
    nama_wali: r.parentName,
    no_hp_wali: r.parentPhone,
    status_ppdb: r.isPpdbNew === 1 ? "ya" : "tidak"
  }));
  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0 ? sheetRows : [
      {
        nisn: "",
        nis: "",
        nama_lengkap: "",
        jenis_kelamin: "",
        kampus: "",
        jurusan: "",
        kelas: "",
        tingkat: "",
        nama_wali: "",
        no_hp_wali: "",
        status_ppdb: "tidak"
      }
    ]
  );
  ws["!cols"] = [
    { wch: 15 },
    { wch: 10 },
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Data_Siswa");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
function buildBillTemplateBuffer(user) {
  const wb = XLSX.utils.book_new();
  const defaultType = user.role === "bendahara_pengembangan" ? "pengembangan" : "spp";
  const defaultCampusNisn = user.assignedCampus === 2 ? "0092001001" : "0091001001";
  const sampleRows = [
    {
      nisn: defaultCampusNisn,
      jenis_tagihan: defaultType,
      judul_tagihan: defaultType === "spp" ? "SPP Oktober 2026" : "Dana Pengembangan Gedung Tahap 2",
      nominal: defaultType === "spp" ? 35e4 : 15e5,
      bulan: 10,
      tahun: 2026,
      jatuh_tempo: "2026-10-20"
    }
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [
    { wch: 15 },
    { wch: 16 },
    { wch: 34 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
    { wch: 14 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Template_Tagihan");
  const guide = [
    { Kolom: "nisn", Keterangan: "Wajib. NISN siswa yang sudah terdaftar di Master Data." },
    { Kolom: "jenis_tagihan", Keterangan: 'Wajib. Isi "spp" atau "pengembangan".' },
    { Kolom: "judul_tagihan", Keterangan: "Wajib. Contoh: SPP Oktober 2026." },
    { Kolom: "nominal", Keterangan: "Wajib. Angka bulat positif tanpa Rp (contoh: 350000)." },
    { Kolom: "bulan", Keterangan: "Angka bulan 1-12 (wajib untuk SPP)." },
    { Kolom: "tahun", Keterangan: "Wajib. Tahun 4 digit (contoh: 2026)." },
    { Kolom: "jatuh_tempo", Keterangan: "Opsional. Format YYYY-MM-DD." }
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide["!cols"] = [{ wch: 18 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
function extractSheetRows(buffer) {
  try {
    const wb = XLSX.read(buffer, { type: "buffer" });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      return { headers: [], rows: [], error: "File Excel tidak memiliki worksheet." };
    }
    const ws = wb.Sheets[firstSheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
    if (aoa.length < 2) {
      return {
        headers: [],
        rows: [],
        error: "File Excel kosong atau hanya berisi header tanpa baris data."
      };
    }
    const headers = (aoa[0] || []).map((cell) => String(cell ?? "").trim());
    const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
    return { headers, rows };
  } catch {
    return {
      headers: [],
      rows: [],
      error: "Format file tidak valid. Pastikan file bertipe .xlsx atau .xls yang benar."
    };
  }
}
async function importStudentsFromBuffer(buffer, user) {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }
  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_STUDENT_EXCEL_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(", ")}`
        }
      ],
      message: `Format template Excel tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(", ")}`
    };
  }
  const { valid, errors } = validateStudentImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris tidak valid. Perbaiki data sebelum mengunggah ulang.`
    };
  }
  const dupErrors = findDuplicateStudentNisns(valid);
  if (dupErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: dupErrors,
      message: `Ditemukan ${dupErrors.length} NISN duplikat di file Excel. Data lama tetap aman dan tidak dihapus.`
    };
  }
  if (valid.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: "File Excel tidak memiliki baris siswa yang valid untuk diimpor."
    };
  }
  const activeYear = await db.get(
    "SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1"
  );
  if (!activeYear) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: "Belum ada Tahun Ajaran aktif di Master Data."
    };
  }
  let importedCount = 0;
  let deletedCount = 0;
  await db.transaction(async (tx) => {
    const delRes = await tx.run("DELETE FROM students");
    deletedCount = delRes.changes;
    for (const row of valid) {
      const majorKey = row.majorCodeOrName.toUpperCase();
      let major = await tx.get(
        "SELECT id FROM majors WHERE UPPER(code) = ? OR UPPER(name) = ? LIMIT 1",
        majorKey,
        majorKey
      );
      if (!major) {
        const code = majorKey.replace(/[^A-Z0-9]/g, "").slice(0, 8) || "JUR";
        const insM = await tx.run(
          "INSERT INTO majors (code, name) VALUES (?, ?)",
          code,
          row.majorCodeOrName
        );
        major = { id: insM.lastInsertRowid };
      }
      let cls = await tx.get(
        "SELECT id, campus FROM classes WHERE UPPER(name) = UPPER(?) AND academic_year_id = ? LIMIT 1",
        row.className,
        activeYear.id
      );
      if (!cls) {
        const insC = await tx.run(
          "INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)",
          row.className,
          row.gradeLevel,
          major.id,
          row.campus,
          activeYear.id
        );
        cls = { id: insC.lastInsertRowid, campus: row.campus };
      }
      await tx.run(
        `INSERT INTO students (
           nisn, nis, full_name, gender, campus, class_id, major_id,
           academic_year_id, parent_name, parent_phone, is_ppdb_new, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif')`,
        row.nisn,
        row.nis,
        row.fullName,
        row.gender,
        row.campus,
        cls.id,
        major.id,
        activeYear.id,
        row.parentName,
        row.parentPhone,
        row.isPpdbNew ? 1 : 0
      );
      importedCount += 1;
    }
  });
  await logActivity(
    user,
    "IMPORT_STUDENTS_OVERWRITE",
    "Import Excel",
    `Timpa master data siswa: ${deletedCount} siswa lama dihapus, ${importedCount} siswa baru diimpor.`
  );
  return {
    ok: true,
    importedCount,
    updatedCount: 0,
    deletedCount,
    errors: [],
    message: `Upload berhasil: ${deletedCount} data siswa lama dihapus dan ditimpa oleh ${importedCount} data siswa baru.`
  };
}
async function importBillsFromBuffer(buffer, user) {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, errors: [], message: parsed.error };
  }
  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_BILL_EXCEL_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(", ")}`
        }
      ],
      message: `Format template tagihan tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(", ")}`
    };
  }
  const { valid, errors } = validateBillImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris tagihan tidak valid.`
    };
  }
  const allStudents = await db.all("SELECT id, nisn, campus, full_name FROM students");
  const studentByNisn = new Map(allStudents.map((s) => [s.nisn, s]));
  const resolvedRows = [];
  const dbErrors = [];
  valid.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const student = studentByNisn.get(row.nisn);
    if (!student) {
      dbErrors.push({
        rowNumber,
        field: "nisn",
        message: `Siswa dengan NISN ${row.nisn} tidak ditemukan di Master Data.`
      });
      return;
    }
    if (row.billType === "spp" && !assertCampusAccess(user, student.campus)) {
      dbErrors.push({
        rowNumber,
        field: "nisn",
        message: `Akses ditolak: Siswa ${student.full_name} terdaftar di Kampus ${student.campus}.`
      });
      return;
    }
    if (row.billType === "pengembangan" && user.role !== "super_admin" && !user.effectivePermissions.includes("module_pengembangan")) {
      dbErrors.push({
        rowNumber,
        field: "jenis_tagihan",
        message: "Akses ditolak: Anda tidak memiliki hak akses Modul Pengembangan."
      });
      return;
    }
    resolvedRows.push({
      studentId: student.id,
      campus: student.campus,
      billType: row.billType,
      title: row.title,
      amount: row.amount,
      billingMonth: row.billingMonth,
      billingYear: row.billingYear,
      dueDate: row.dueDate
    });
  });
  if (dbErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: dbErrors,
      message: `Validasi gagal pada ${dbErrors.length} baris tagihan.`
    };
  }
  if (resolvedRows.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      errors: [],
      message: "File Excel tidak memiliki baris tagihan yang valid untuk diimpor."
    };
  }
  const overwritePolicy = resolveBillOverwriteScopes(user.role, user.effectivePermissions);
  let deletedCount = 0;
  const insertBillSql = `
    INSERT INTO bills (
      student_id, bill_type, campus, title, billing_month, billing_year,
      amount, paid_amount, status, due_date, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'belum_lunas', ?, ?)
  `;
  await db.transaction(async (tx) => {
    if (overwritePolicy.deleteAll) {
      deletedCount = (await tx.run("DELETE FROM bills")).changes;
    } else {
      for (const scope of overwritePolicy.scopes) {
        if (scope.campus) {
          deletedCount += (await tx.run(
            "DELETE FROM bills WHERE bill_type = ? AND campus = ?",
            scope.billType,
            scope.campus
          )).changes;
        } else {
          deletedCount += (await tx.run("DELETE FROM bills WHERE bill_type = ?", scope.billType)).changes;
        }
      }
    }
    for (const r of resolvedRows) {
      await tx.run(
        insertBillSql,
        r.studentId,
        r.billType,
        r.campus,
        r.title,
        r.billingMonth,
        r.billingYear,
        r.amount,
        r.dueDate,
        user.id
      );
    }
  });
  await logActivity(
    user,
    "IMPORT_BILLS_OVERWRITE",
    "Import Excel",
    `Timpa data tagihan: ${deletedCount} tagihan lama dihapus, ${resolvedRows.length} tagihan baru diterbitkan.`
  );
  return {
    ok: true,
    importedCount: resolvedRows.length,
    deletedCount,
    errors: [],
    message: `Upload berhasil: ${deletedCount} tagihan lama dihapus dan ditimpa oleh ${resolvedRows.length} tagihan baru.`
  };
}
function buildUniformCatalogTemplateBuffer() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      nama_item: "Rompi Jurusan Teknik",
      harga_satuan: 135e3,
      ukuran_tersedia: "S, M, L, XL, XXL",
      aktif: "ya"
    },
    {
      nama_item: "Dasi & Topi Sekolah",
      harga_satuan: 65e3,
      ukuran_tersedia: "All Size",
      aktif: "ya"
    }
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [{ wch: 28 }, { wch: 16 }, { wch: 26 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, "Template_Katalog_Seragam");
  const guide = [
    { Kolom: "nama_item", Keterangan: "Wajib. Nama item seragam (jika sudah ada, data harga & ukuran diperbarui)." },
    { Kolom: "harga_satuan", Keterangan: "Wajib. Angka bulat positif tanpa Rp (contoh: 135000)." },
    { Kolom: "ukuran_tersedia", Keterangan: "Wajib. Daftar ukuran dipisahkan koma (contoh: S, M, L, XL, XXL atau All Size)." },
    { Kolom: "aktif", Keterangan: 'Opsional. Isi "ya" atau "tidak". Default: ya.' }
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide["!cols"] = [{ wch: 20 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
async function exportUniformCatalogBuffer() {
  const wb = XLSX.utils.book_new();
  const rows = await db.all("SELECT id, name, unit_price, available_sizes, is_active FROM uniform_items ORDER BY id ASC");
  const sheetRows = rows.map((r) => {
    let sizes = [];
    try {
      sizes = JSON.parse(r.available_sizes || "[]");
    } catch {
      sizes = ["S", "M", "L", "XL"];
    }
    return {
      nama_item: r.name,
      harga_satuan: r.unit_price,
      ukuran_tersedia: sizes.join(", "),
      aktif: r.is_active === 1 ? "ya" : "tidak"
    };
  });
  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0 ? sheetRows : [{ nama_item: "", harga_satuan: "", ukuran_tersedia: "", aktif: "ya" }]
  );
  ws["!cols"] = [{ wch: 34 }, { wch: 16 }, { wch: 26 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, "Katalog_Seragam");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
async function importUniformCatalogFromBuffer(buffer, user) {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }
  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_UNIFORM_CATALOG_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(", ")}`
        }
      ],
      message: `Format template katalog seragam tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(", ")}`
    };
  }
  const { valid, errors } = validateUniformCatalogImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris katalog tidak valid. Perbaiki data sebelum mengunggah ulang.`
    };
  }
  let importedCount = 0;
  let updatedCount = 0;
  await db.transaction(async (tx) => {
    for (const row of valid) {
      const existing = await tx.get(
        "SELECT id FROM uniform_items WHERE LOWER(name) = LOWER(?) LIMIT 1",
        row.name
      );
      if (existing) {
        await tx.run(
          "UPDATE uniform_items SET name = ?, unit_price = ?, available_sizes = ?, is_active = ? WHERE id = ?",
          row.name,
          row.unitPrice,
          JSON.stringify(row.availableSizes),
          row.isActive ? 1 : 0,
          existing.id
        );
        updatedCount += 1;
      } else {
        await tx.run(
          "INSERT INTO uniform_items (name, unit_price, available_sizes, is_active) VALUES (?, ?, ?, ?)",
          row.name,
          row.unitPrice,
          JSON.stringify(row.availableSizes),
          row.isActive ? 1 : 0
        );
        importedCount += 1;
      }
    }
  });
  await logActivity(
    user,
    "IMPORT_UNIFORM_CATALOG_EXCEL",
    "PPDB",
    `Import katalog seragam: ${importedCount} item baru, ${updatedCount} diperbarui.`
  );
  return {
    ok: true,
    importedCount,
    updatedCount,
    errors: [],
    message: `Import katalog seragam berhasil: ${importedCount} item baru ditambahkan, ${updatedCount} item diperbarui.`
  };
}
async function buildPpdbOrderTemplateBuffer() {
  const wb = XLSX.utils.book_new();
  const [sampleStudent, catalogItems, allUniforms] = await Promise.all([
    db.get(
      "SELECT nisn, full_name FROM students WHERE status = 'aktif' ORDER BY id ASC LIMIT 1"
    ),
    db.all(
      "SELECT name, available_sizes FROM uniform_items WHERE is_active = 1 ORDER BY id ASC LIMIT 2"
    ),
    db.all(
      "SELECT name, unit_price, available_sizes FROM uniform_items ORDER BY id ASC"
    )
  ]);
  const nisnSample = sampleStudent?.nisn || "0091001001";
  const item1 = catalogItems[0]?.name || "Seragam Olahraga";
  const item2 = catalogItems[1]?.name || "Seragam Batik Sekolah";
  const sampleRows = [
    {
      nisn: nisnSample,
      nama_seragam: item1,
      ukuran: "L",
      jumlah: 1,
      nama_beasiswa: "Beasiswa Prestasi",
      nominal_beasiswa: 1e5,
      catatan: "Paket seragam siswa baru"
    },
    {
      nisn: nisnSample,
      nama_seragam: item2,
      ukuran: "L",
      jumlah: 1,
      nama_beasiswa: "Beasiswa Prestasi",
      nominal_beasiswa: 1e5,
      catatan: "Paket seragam siswa baru"
    }
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [
    { wch: 15 },
    { wch: 28 },
    { wch: 12 },
    { wch: 10 },
    { wch: 22 },
    { wch: 18 },
    { wch: 26 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Template_Pesanan_Seragam");
  const guide = [
    { Kolom: "nisn", Keterangan: "Wajib. NISN siswa aktif di Master Data. Beberapa baris dengan NISN sama akan digabung dalam 1 pesanan." },
    { Kolom: "nama_seragam", Keterangan: "Wajib. Harus sama dengan nama item di Katalog Seragam (lihat sheet Daftar_Katalog)." },
    { Kolom: "ukuran", Keterangan: "Wajib. Ukuran yang tersedia pada item tersebut (misal: S, M, L, XL, XXL, atau All Size)." },
    { Kolom: "jumlah", Keterangan: "Wajib. Bilangan bulat minimal 1." },
    { Kolom: "nama_beasiswa", Keterangan: "Opsional. Nama potongan/beasiswa PPDB siswa." },
    { Kolom: "nominal_beasiswa", Keterangan: "Opsional. Nominal potongan beasiswa (Rp) per siswa." },
    { Kolom: "catatan", Keterangan: "Opsional. Catatan pesanan seragam." }
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  wsGuide["!cols"] = [{ wch: 20 }, { wch: 75 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk");
  const wsCatalog = XLSX.utils.json_to_sheet(
    allUniforms.map((u) => ({
      nama_seragam: u.name,
      harga_satuan: u.unit_price,
      ukuran_tersedia: JSON.parse(u.available_sizes || "[]").join(", ")
    }))
  );
  wsCatalog["!cols"] = [{ wch: 34 }, { wch: 16 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, wsCatalog, "Daftar_Katalog");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
async function exportPpdbOrdersBuffer() {
  const wb = XLSX.utils.book_new();
  const [orders, allOrderItems] = await Promise.all([
    db.all(
      `SELECT o.id, s.nisn, s.full_name, s.campus, c.name as class_name,
              o.total_uniform_amount, o.scholarship_name, o.scholarship_amount,
              o.net_bill_amount, o.paid_amount, o.status, o.notes
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       JOIN classes c ON c.id = s.class_id
       ORDER BY o.id DESC`
    ),
    db.all(
      `SELECT i.order_id, u.name as uniform_name, i.size, i.quantity, i.unit_price, i.subtotal
       FROM ppdb_order_items i
       JOIN uniform_items u ON u.id = i.uniform_item_id
       ORDER BY i.id ASC`
    )
  ]);
  const itemsByOrder = /* @__PURE__ */ new Map();
  for (const item of allOrderItems) {
    const arr = itemsByOrder.get(item.order_id) || [];
    arr.push(item);
    itemsByOrder.set(item.order_id, arr);
  }
  const detailRows = [];
  const recapRows = [];
  for (const o of orders) {
    const items = itemsByOrder.get(o.id) || [];
    for (const it of items) {
      detailRows.push({
        nisn: o.nisn,
        nama_siswa: o.full_name,
        kelas: o.class_name,
        kampus: o.campus,
        nama_seragam: it.uniform_name,
        ukuran: it.size,
        jumlah: it.quantity,
        harga_satuan: it.unit_price,
        subtotal: it.subtotal,
        nama_beasiswa: o.scholarship_name,
        nominal_beasiswa: o.scholarship_amount,
        catatan: o.notes,
        status: o.status
      });
    }
    recapRows.push({
      nisn: o.nisn,
      nama_siswa: o.full_name,
      kelas: o.class_name,
      kampus: `Kampus ${o.campus}`,
      rincian_seragam: items.map((it) => `${it.uniform_name} (${it.size}) x${it.quantity}`).join("; "),
      total_seragam: o.total_uniform_amount,
      nama_beasiswa: o.scholarship_name || "-",
      nominal_beasiswa: o.scholarship_amount,
      tagihan_netto: o.net_bill_amount,
      terbayar: o.paid_amount,
      sisa_tunggakan: Math.max(0, o.net_bill_amount - o.paid_amount),
      status: o.status === "lunas" ? "Lunas" : o.status === "cicilan" ? "Cicilan" : "Belum Lunas"
    });
  }
  const wsDetail = XLSX.utils.json_to_sheet(
    detailRows.length > 0 ? detailRows : [{ nisn: "", nama_siswa: "", kelas: "", kampus: "", nama_seragam: "", ukuran: "", jumlah: "", harga_satuan: "", subtotal: "", nama_beasiswa: "", nominal_beasiswa: "", catatan: "", status: "" }]
  );
  wsDetail["!cols"] = [
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 28 },
    { wch: 10 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 22 },
    { wch: 16 },
    { wch: 24 },
    { wch: 14 }
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, "Pesanan_Seragam");
  const wsRecap = XLSX.utils.json_to_sheet(
    recapRows.length > 0 ? recapRows : [{ nisn: "", nama_siswa: "", kelas: "", kampus: "", rincian_seragam: "", total_seragam: 0, nama_beasiswa: "", nominal_beasiswa: 0, tagihan_netto: 0, terbayar: 0, sisa_tunggakan: 0, status: "" }]
  );
  wsRecap["!cols"] = [
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 46 },
    { wch: 15 },
    { wch: 22 },
    { wch: 16 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 14 }
  ];
  XLSX.utils.book_append_sheet(wb, wsRecap, "Rekap_Per_Siswa");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
async function importPpdbOrdersFromBuffer(buffer, user) {
  const parsed = extractSheetRows(buffer);
  if (parsed.error) {
    return { ok: false, importedCount: 0, updatedCount: 0, errors: [], message: parsed.error };
  }
  const missingHeaders = validateExcelHeaders(parsed.headers, REQUIRED_PPDB_ORDER_HEADERS);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [
        {
          rowNumber: 1,
          field: "header",
          message: `Kolom wajib tidak ditemukan: ${missingHeaders.join(", ")}`
        }
      ],
      message: `Format template pesanan seragam tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(", ")}`
    };
  }
  const { valid, errors } = validatePpdbOrderImportRows(parsed.rows);
  if (errors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors,
      message: `Ditemukan ${errors.length} baris pesanan seragam tidak valid.`
    };
  }
  const [activeYear, allStudents, allUniforms] = await Promise.all([
    db.get("SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1"),
    db.all("SELECT id, nisn, full_name FROM students"),
    db.all(
      "SELECT id, name, unit_price, available_sizes FROM uniform_items"
    )
  ]);
  if (!activeYear) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: [],
      message: "Belum ada Tahun Ajaran aktif di Master Data."
    };
  }
  const studentByNisn = new Map(allStudents.map((s) => [s.nisn, s]));
  const uniformByLowerName = new Map(allUniforms.map((u) => [u.name.toLowerCase(), u]));
  const grouped = /* @__PURE__ */ new Map();
  const dbErrors = [];
  valid.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const student = studentByNisn.get(row.nisn);
    if (!student) {
      dbErrors.push({
        rowNumber,
        field: "nisn",
        message: `Siswa dengan NISN ${row.nisn} tidak ditemukan di Master Data.`
      });
      return;
    }
    const uniform = uniformByLowerName.get(row.uniformName.toLowerCase());
    if (!uniform) {
      dbErrors.push({
        rowNumber,
        field: "nama_seragam",
        message: `Item seragam "${row.uniformName}" tidak ditemukan di Katalog Seragam.`
      });
      return;
    }
    let allowedSizes = [];
    try {
      allowedSizes = JSON.parse(uniform.available_sizes || "[]");
    } catch {
      allowedSizes = [];
    }
    const matchedSize = allowedSizes.find((s) => s.toLowerCase() === row.size.toLowerCase());
    if (allowedSizes.length > 0 && !matchedSize) {
      dbErrors.push({
        rowNumber,
        field: "ukuran",
        message: `Ukuran "${row.size}" tidak tersedia untuk "${uniform.name}" (tersedia: ${allowedSizes.join(", ")}).`
      });
      return;
    }
    const finalSize = matchedSize || row.size;
    let group = grouped.get(student.id);
    if (!group) {
      group = {
        studentId: student.id,
        studentName: student.full_name,
        items: [],
        scholarshipName: row.scholarshipName,
        scholarshipAmount: row.scholarshipAmount,
        notes: row.notes
      };
      grouped.set(student.id, group);
    } else {
      if (!group.scholarshipName && row.scholarshipName) group.scholarshipName = row.scholarshipName;
      if (row.scholarshipAmount > group.scholarshipAmount) group.scholarshipAmount = row.scholarshipAmount;
      if (!group.notes && row.notes) group.notes = row.notes;
    }
    group.items.push({
      uniformItemId: uniform.id,
      uniformName: uniform.name,
      size: finalSize,
      quantity: row.quantity,
      unitPrice: uniform.unit_price
    });
  });
  if (dbErrors.length > 0) {
    return {
      ok: false,
      importedCount: 0,
      updatedCount: 0,
      errors: dbErrors,
      message: `Validasi gagal pada ${dbErrors.length} baris pesanan seragam.`
    };
  }
  let importedCount = 0;
  let updatedCount = 0;
  await db.transaction(async (tx) => {
    for (const orderGroup of grouped.values()) {
      const calc = calculatePpdbTotals(orderGroup.items, orderGroup.scholarshipAmount);
      const existing = await tx.get(
        "SELECT id, paid_amount FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?",
        orderGroup.studentId,
        activeYear.id
      );
      let orderId;
      if (existing) {
        orderId = existing.id;
        const newStatus = computePaymentStatus(calc.netBillAmount, existing.paid_amount);
        await tx.run(
          `UPDATE ppdb_orders
           SET total_uniform_amount = ?, scholarship_name = ?, scholarship_amount = ?,
               net_bill_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          calc.totalUniformAmount,
          orderGroup.scholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
          newStatus,
          orderGroup.notes,
          orderId
        );
        await tx.run("DELETE FROM ppdb_order_items WHERE order_id = ?", orderId);
        updatedCount += 1;
      } else {
        const newStatus = computePaymentStatus(calc.netBillAmount, 0);
        const ins = await tx.run(
          `INSERT INTO ppdb_orders (
             student_id, academic_year_id, total_uniform_amount, scholarship_name,
             scholarship_amount, net_bill_amount, paid_amount, status, notes, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          orderGroup.studentId,
          activeYear.id,
          calc.totalUniformAmount,
          orderGroup.scholarshipName,
          calc.appliedScholarship,
          calc.netBillAmount,
          newStatus,
          orderGroup.notes,
          user.id
        );
        orderId = ins.lastInsertRowid;
        importedCount += 1;
      }
      const itemSql = `
        INSERT INTO ppdb_order_items (order_id, uniform_item_id, size, quantity, unit_price, subtotal)
        VALUES (?, ?, ?, ?, ?, ?)
      `;
      for (const it of orderGroup.items) {
        await tx.run(
          itemSql,
          orderId,
          it.uniformItemId,
          it.size,
          it.quantity,
          it.unitPrice,
          it.quantity * it.unitPrice
        );
      }
    }
  });
  await logActivity(
    user,
    "IMPORT_PPDB_ORDERS_EXCEL",
    "PPDB",
    `Import massal pesanan seragam PPDB: ${importedCount} pesanan baru, ${updatedCount} diperbarui.`
  );
  return {
    ok: true,
    importedCount,
    updatedCount,
    errors: [],
    message: `Import pesanan seragam berhasil: ${importedCount} pesanan baru dibuat, ${updatedCount} pesanan diperbarui.`
  };
}

// server/reports.ts
import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";
import PDFDocument from "pdfkit";
import * as XLSX2 from "xlsx";

// src/utils/classRecap.ts
function groupStudentsByClass(classRecap, students) {
  const byClass = /* @__PURE__ */ new Map();
  for (const st of students) {
    const list = byClass.get(st.classId);
    if (list) {
      list.push(st);
    } else {
      byClass.set(st.classId, [st]);
    }
  }
  return classRecap.map((classInfo) => ({
    classInfo,
    students: byClass.get(classInfo.classId) || []
  }));
}
function getStudentBillItemLines(student, scope) {
  const items = student.lineItems || [];
  if (items.length === 0) return [];
  if (scope === "ppdb") {
    const uniformLines = items.filter((it) => !it.label.startsWith("Potongan Beasiswa:")).map((it) => `${it.label} (${formatRupiah(it.netAmount)})`);
    if (student.ppdbScholarshipTotal > 0) {
      const schName = student.ppdbScholarshipName?.trim() || "Beasiswa PPDB";
      uniformLines.push(`${schName} (-${formatRupiah(student.ppdbScholarshipTotal)})`);
    }
    return uniformLines;
  }
  return items.map((it) => `${it.label} (${formatRupiah(it.netAmount)})`);
}

// server/reports.ts
async function getSchoolProfile() {
  const row = await db.get("SELECT * FROM school_profile WHERE id = 1") || {};
  return {
    id: Number(row.id || 1),
    schoolName: String(row.school_name || ""),
    foundationName: String(row.foundation_name || ""),
    npsn: String(row.npsn || ""),
    address: String(row.address || ""),
    phone: String(row.phone || ""),
    email: String(row.email || ""),
    website: String(row.website || ""),
    city: String(row.city || ""),
    headmasterName: String(row.headmaster_name || ""),
    headmasterNip: String(row.headmaster_nip || ""),
    mainTreasurerName: String(row.main_treasurer_name || ""),
    mainTreasurerNip: String(row.main_treasurer_nip || ""),
    logoData: row.logo_data ? String(row.logo_data) : null,
    headmasterSignatureData: row.headmaster_signature_data ? String(row.headmaster_signature_data) : null,
    treasurerSignatureData: row.treasurer_signature_data ? String(row.treasurer_signature_data) : null,
    stampData: row.stamp_data ? String(row.stamp_data) : null,
    signatureLayout: normalizeSignatureLayout(row.signature_layout),
    updatedAt: String(row.updated_at || "")
  };
}
function getScopeMeta(scope) {
  switch (scope) {
    case "ppdb":
      return {
        classTitle: "LAPORAN REKAPITULASI PPDB & SERAGAM PER KELAS",
        studentTitle: "KARTU TAGIHAN PPDB & SERAGAM SISWA",
        treasurerTitle: "Bendahara PPDB"
      };
    case "spp_1":
      return {
        classTitle: "LAPORAN REKAPITULASI SPP KAMPUS 1 PER KELAS",
        studentTitle: "KARTU TAGIHAN SPP SISWA (KAMPUS 1)",
        treasurerTitle: "Bendahara SPP Kampus 1"
      };
    case "spp_2":
      return {
        classTitle: "LAPORAN REKAPITULASI SPP KAMPUS 2 PER KELAS",
        studentTitle: "KARTU TAGIHAN SPP SISWA (KAMPUS 2)",
        treasurerTitle: "Bendahara SPP Kampus 2"
      };
    case "pengembangan":
      return {
        classTitle: "LAPORAN REKAPITULASI DANA PENGEMBANGAN PER KELAS",
        studentTitle: "KARTU TAGIHAN DANA PENGEMBANGAN SISWA",
        treasurerTitle: "Bendahara Pengembangan"
      };
    case "terpadu":
    default:
      return {
        classTitle: "LAPORAN REKAPITULASI TAGIHAN KEUANGAN TERPADU PER KELAS",
        studentTitle: "KARTU TAGIHAN & RINCIAN KEUANGAN TERPADU SISWA",
        treasurerTitle: "Bendahara Utama"
      };
  }
}
async function queryIntegratedReport(filters, requestingUser) {
  const scope = filters.scope || "terpadu";
  const effectiveFilters = { ...filters, scope };
  if (scope === "spp_1" || requestingUser.role === "bendahara_spp_1") {
    effectiveFilters.campus = 1;
  } else if (scope === "spp_2" || requestingUser.role === "bendahara_spp_2") {
    effectiveFilters.campus = 2;
  }
  const conditions = ["s.status = 'aktif'"];
  const params = [];
  if (effectiveFilters.campus) {
    conditions.push("s.campus = ?");
    params.push(effectiveFilters.campus);
  }
  if (effectiveFilters.majorId) {
    conditions.push("s.major_id = ?");
    params.push(effectiveFilters.majorId);
  }
  if (effectiveFilters.classId) {
    conditions.push("s.class_id = ?");
    params.push(effectiveFilters.classId);
  }
  if (effectiveFilters.studentId) {
    conditions.push("s.id = ?");
    params.push(effectiveFilters.studentId);
  }
  if (scope === "ppdb") {
    conditions.push("(s.is_ppdb_new = 1 OR EXISTS (SELECT 1 FROM ppdb_orders po WHERE po.student_id = s.id))");
  }
  const billWhere = [];
  const billParams = [];
  if (effectiveFilters.month) {
    billWhere.push("(b.billing_month = ? OR b.billing_month IS NULL)");
    billParams.push(effectiveFilters.month);
  }
  if (effectiveFilters.year) {
    billWhere.push("b.billing_year = ?");
    billParams.push(effectiveFilters.year);
  }
  const billWhereSql = billWhere.length > 0 ? `WHERE ${billWhere.join(" AND ")}` : "";
  const [studentRows, allBills, ppdbOrders, ppdbOrderItems] = await Promise.all([
    db.all(
      `SELECT s.id, s.nisn, s.nis, s.full_name, s.campus, s.class_id, c.name as class_name,
              s.major_id, m.code as major_code, m.name as major_name
       FROM students s
       JOIN classes c ON c.id = s.class_id
       JOIN majors m ON m.id = s.major_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`,
      ...params
    ),
    db.all(
      `SELECT b.student_id, b.bill_type, b.title, b.billing_month, b.billing_year,
              b.amount, b.paid_amount, b.status, b.due_date
       FROM bills b
       ${billWhereSql}
       ORDER BY b.billing_year ASC, b.billing_month ASC, b.id ASC`,
      ...billParams
    ),
    db.all(
      `SELECT id, student_id, total_uniform_amount, scholarship_name,
              scholarship_amount, net_bill_amount, paid_amount, status
       FROM ppdb_orders`
    ),
    db.all(
      `SELECT i.order_id, u.name as uniform_name, i.size, i.quantity, i.unit_price, i.subtotal
       FROM ppdb_order_items i
       JOIN uniform_items u ON u.id = i.uniform_item_id`
    )
  ]);
  const ppdbOrderByStudent = new Map(ppdbOrders.map((r) => [r.student_id, r]));
  const itemsByOrder = /* @__PURE__ */ new Map();
  for (const item of ppdbOrderItems) {
    const arr = itemsByOrder.get(item.order_id) || [];
    arr.push(item);
    itemsByOrder.set(item.order_id, arr);
  }
  const sppByStudent = /* @__PURE__ */ new Map();
  const pengByStudent = /* @__PURE__ */ new Map();
  for (const b of allBills) {
    if (b.bill_type === "spp") {
      const arr = sppByStudent.get(b.student_id) || [];
      arr.push(b);
      sppByStudent.set(b.student_id, arr);
    } else {
      const arr = pengByStudent.get(b.student_id) || [];
      arr.push(b);
      pengByStudent.set(b.student_id, arr);
    }
  }
  const includePpdb = scope === "ppdb" || scope === "terpadu";
  const includeSpp = scope === "spp_1" || scope === "spp_2" || scope === "terpadu";
  const includePengembangan = scope === "pengembangan" || scope === "terpadu";
  let summaries = studentRows.map((st) => {
    const ppdbOrder = ppdbOrderByStudent.get(st.id);
    const ppdbUniformTotal = includePpdb ? ppdbOrder?.total_uniform_amount || 0 : 0;
    const ppdbScholarshipTotal = includePpdb ? ppdbOrder?.scholarship_amount || 0 : 0;
    const ppdbScholarshipName = includePpdb ? ppdbOrder?.scholarship_name || "" : "";
    const ppdbNetTotal = includePpdb ? ppdbOrder?.net_bill_amount || 0 : 0;
    const ppdbPaidTotal = includePpdb ? ppdbOrder?.paid_amount || 0 : 0;
    const sppBills = includeSpp ? sppByStudent.get(st.id) || [] : [];
    const sppTotal = sppBills.reduce((s, b) => s + b.amount, 0);
    const sppPaidTotal = sppBills.reduce((s, b) => s + b.paid_amount, 0);
    const pengBills = includePengembangan ? pengByStudent.get(st.id) || [] : [];
    const pengembanganTotal = pengBills.reduce((s, b) => s + b.amount, 0);
    const pengembanganPaidTotal = pengBills.reduce((s, b) => s + b.paid_amount, 0);
    const grandBillTotal = ppdbNetTotal + sppTotal + pengembanganTotal;
    const grandPaidTotal = ppdbPaidTotal + sppPaidTotal + pengembanganPaidTotal;
    const grandRemainingTotal = Math.max(0, grandBillTotal - grandPaidTotal);
    const overallStatus = computePaymentStatus(grandBillTotal, grandPaidTotal);
    const lineItems = [];
    if (scope === "ppdb") {
      const items = ppdbOrder ? itemsByOrder.get(ppdbOrder.id) || [] : [];
      items.forEach((it) => {
        lineItems.push({
          label: `${it.uniform_name} (Ukuran ${it.size})`,
          sublabel: `${it.quantity} \xD7 ${formatRupiah(it.unit_price)}`,
          amount: it.subtotal,
          discount: 0,
          netAmount: it.subtotal,
          paidAmount: 0,
          remainingAmount: it.subtotal,
          status: overallStatus
        });
      });
      if (ppdbScholarshipTotal > 0) {
        lineItems.push({
          label: `Potongan Beasiswa: ${ppdbScholarshipName || "Beasiswa PPDB"}`,
          sublabel: "Pengurang total biaya seragam",
          amount: 0,
          discount: ppdbScholarshipTotal,
          netAmount: -ppdbScholarshipTotal,
          paidAmount: 0,
          remainingAmount: 0,
          status: overallStatus
        });
      }
    } else if (scope === "spp_1" || scope === "spp_2") {
      sppBills.forEach((b) => {
        lineItems.push({
          label: b.title,
          sublabel: `Jatuh tempo ${b.due_date}`,
          amount: b.amount,
          netAmount: b.amount,
          paidAmount: b.paid_amount,
          remainingAmount: Math.max(0, b.amount - b.paid_amount),
          status: b.status
        });
      });
    } else if (scope === "pengembangan") {
      pengBills.forEach((b) => {
        lineItems.push({
          label: b.title,
          sublabel: `Jatuh tempo ${b.due_date}`,
          amount: b.amount,
          netAmount: b.amount,
          paidAmount: b.paid_amount,
          remainingAmount: Math.max(0, b.amount - b.paid_amount),
          status: b.status
        });
      });
    } else {
      if (ppdbUniformTotal > 0 || ppdbNetTotal > 0) {
        lineItems.push({
          label: "PPDB & Seragam Siswa Baru",
          sublabel: ppdbScholarshipTotal > 0 ? `Bruto ${formatRupiah(ppdbUniformTotal)} \xB7 Beasiswa -${formatRupiah(ppdbScholarshipTotal)}` : "Paket seragam & atribut",
          amount: ppdbUniformTotal,
          discount: ppdbScholarshipTotal,
          netAmount: ppdbNetTotal,
          paidAmount: ppdbPaidTotal,
          remainingAmount: Math.max(0, ppdbNetTotal - ppdbPaidTotal),
          status: computePaymentStatus(ppdbNetTotal, ppdbPaidTotal)
        });
      }
      if (sppTotal > 0) {
        lineItems.push({
          label: `Tagihan SPP Bulanan (${sppBills.length} bulan)`,
          sublabel: `Kampus ${st.campus}`,
          amount: sppTotal,
          netAmount: sppTotal,
          paidAmount: sppPaidTotal,
          remainingAmount: Math.max(0, sppTotal - sppPaidTotal),
          status: computePaymentStatus(sppTotal, sppPaidTotal)
        });
      }
      if (pengembanganTotal > 0) {
        lineItems.push({
          label: `Dana Pengembangan & Kegiatan (${pengBills.length} item)`,
          sublabel: "Gedung, lab & kegiatan",
          amount: pengembanganTotal,
          netAmount: pengembanganTotal,
          paidAmount: pengembanganPaidTotal,
          remainingAmount: Math.max(0, pengembanganTotal - pengembanganPaidTotal),
          status: computePaymentStatus(pengembanganTotal, pengembanganPaidTotal)
        });
      }
    }
    return {
      studentId: st.id,
      nisn: st.nisn,
      nis: st.nis,
      fullName: st.full_name,
      campus: st.campus,
      classId: st.class_id,
      className: st.class_name,
      majorId: st.major_id,
      majorCode: st.major_code,
      majorName: st.major_name,
      ppdbUniformTotal,
      ppdbScholarshipTotal,
      ppdbScholarshipName,
      ppdbNetTotal,
      ppdbPaidTotal,
      sppTotal,
      sppPaidTotal,
      pengembanganTotal,
      pengembanganPaidTotal,
      grandBillTotal,
      grandPaidTotal,
      grandRemainingTotal,
      overallStatus,
      lineItems
    };
  });
  if (effectiveFilters.status) {
    summaries = summaries.filter((s) => s.overallStatus === effectiveFilters.status);
  }
  const classMap = /* @__PURE__ */ new Map();
  for (const s of summaries) {
    let row = classMap.get(s.classId);
    if (!row) {
      row = {
        classId: s.classId,
        className: s.className,
        campus: s.campus,
        majorName: s.majorName,
        studentCount: 0,
        ppdbNetTotal: 0,
        ppdbScholarshipTotal: 0,
        sppTotal: 0,
        pengembanganTotal: 0,
        grandBillTotal: 0,
        grandPaidTotal: 0,
        grandRemainingTotal: 0,
        lunasCount: 0,
        belumLunasCount: 0
      };
      classMap.set(s.classId, row);
    }
    row.studentCount += 1;
    row.ppdbNetTotal += s.ppdbNetTotal;
    row.ppdbScholarshipTotal += s.ppdbScholarshipTotal;
    row.sppTotal += s.sppTotal;
    row.pengembanganTotal += s.pengembanganTotal;
    row.grandBillTotal += s.grandBillTotal;
    row.grandPaidTotal += s.grandPaidTotal;
    row.grandRemainingTotal += s.grandRemainingTotal;
    if (s.overallStatus === "lunas") row.lunasCount += 1;
    else row.belumLunasCount += 1;
  }
  const totals = summaries.reduce(
    (acc, s) => {
      acc.studentCount += 1;
      acc.ppdbUniformTotal += s.ppdbUniformTotal;
      acc.ppdbScholarshipTotal += s.ppdbScholarshipTotal;
      acc.ppdbNetTotal += s.ppdbNetTotal;
      acc.ppdbPaidTotal += s.ppdbPaidTotal;
      acc.sppTotal += s.sppTotal;
      acc.sppPaidTotal += s.sppPaidTotal;
      acc.pengembanganTotal += s.pengembanganTotal;
      acc.pengembanganPaidTotal += s.pengembanganPaidTotal;
      acc.grandBillTotal += s.grandBillTotal;
      acc.grandPaidTotal += s.grandPaidTotal;
      acc.grandRemainingTotal += s.grandRemainingTotal;
      return acc;
    },
    {
      studentCount: 0,
      ppdbUniformTotal: 0,
      ppdbScholarshipTotal: 0,
      ppdbNetTotal: 0,
      ppdbPaidTotal: 0,
      sppTotal: 0,
      sppPaidTotal: 0,
      pengembanganTotal: 0,
      pengembanganPaidTotal: 0,
      grandBillTotal: 0,
      grandPaidTotal: 0,
      grandRemainingTotal: 0
    }
  );
  return {
    scope,
    filters: effectiveFilters,
    students: summaries,
    classRecap: Array.from(classMap.values()),
    totals
  };
}
function decodeDataUriBuffer(dataUri) {
  if (!dataUri) return null;
  const match = dataUri.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[2], "base64");
  } catch {
    return null;
  }
}
function formatDateIndonesian(date = /* @__PURE__ */ new Date()) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(date);
}
function statusLabel(status) {
  return status === "lunas" ? "Lunas" : status === "cicilan" ? "Cicilan" : "Belum Lunas";
}
function generateReportExcelBuffer(report, mode, school) {
  const wb = XLSX2.utils.book_new();
  const meta = getScopeMeta(report.scope);
  const title = mode === "class" ? meta.classTitle : meta.studentTitle;
  const contactExcel = [
    school.address?.trim(),
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : "",
    school.email?.trim() ? `Email: ${school.email.trim()}` : ""
  ].filter(Boolean).join(" | ");
  const headerRows = [
    ...school.foundationName?.trim() ? [[school.foundationName.trim()]] : [],
    ...school.schoolName?.trim() ? [[school.schoolName.trim()]] : [],
    ...contactExcel ? [[contactExcel]] : [],
    ...school.foundationName?.trim() || school.schoolName?.trim() || contactExcel ? [[]] : [],
    [title],
    [`Tanggal Cetak: ${formatDateIndonesian()}`],
    []
  ];
  let bodyRows = [];
  if (mode === "class") {
    const classGroups = groupStudentsByClass(report.classRecap, report.students);
    if (report.scope === "ppdb") {
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`
        ]);
        bodyRows.push([
          "No",
          "NISN",
          "NIS",
          "Nama Siswa",
          "Rincian Seragam & Item",
          "Bruto Seragam",
          "Beasiswa",
          "Tagihan Netto",
          "Sudah Dibayar",
          "Sisa Tunggakan",
          "Status"
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(" | "),
            s.ppdbUniformTotal,
            s.ppdbScholarshipTotal,
            s.ppdbNetTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus)
          ]);
        });
        const classUniformTotal = clsStudents.reduce((acc, s) => acc + s.ppdbUniformTotal, 0);
        bodyRows.push([
          "",
          "",
          "",
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classUniformTotal,
          classInfo.ppdbScholarshipTotal,
          classInfo.ppdbNetTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          ""
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        "",
        "",
        "",
        "TOTAL KESELURUHAN",
        `${report.totals.studentCount} Siswa`,
        report.totals.ppdbUniformTotal,
        report.totals.ppdbScholarshipTotal,
        report.totals.ppdbNetTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        ""
      ]);
    } else if (report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan") {
      const colLabel = report.scope === "pengembangan" ? "Tagihan Pengembangan" : "Tagihan SPP";
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`
        ]);
        bodyRows.push([
          "No",
          "NISN",
          "NIS",
          "Nama Siswa",
          "Rincian Tagihan",
          colLabel,
          "Sudah Dibayar",
          "Sisa Tunggakan",
          "Status"
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(" | "),
            s.grandBillTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus)
          ]);
        });
        bodyRows.push([
          "",
          "",
          "",
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classInfo.grandBillTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          ""
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        "",
        "",
        "",
        "TOTAL KESELURUHAN",
        `${report.totals.studentCount} Siswa`,
        report.totals.grandBillTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        ""
      ]);
    } else {
      bodyRows = [];
      for (const { classInfo, students: clsStudents } of classGroups) {
        bodyRows.push([
          `KELAS: ${classInfo.className}`,
          `Kampus ${classInfo.campus}`,
          classInfo.majorName,
          `${classInfo.studentCount} Siswa`
        ]);
        bodyRows.push([
          "No",
          "NISN",
          "NIS",
          "Nama Siswa",
          "Rincian Tagihan",
          "PPDB Net",
          "Beasiswa",
          "Total SPP",
          "Pengembangan",
          "Total Tagihan",
          "Sudah Dibayar",
          "Sisa Tunggakan",
          "Status"
        ]);
        clsStudents.forEach((s, idx) => {
          bodyRows.push([
            idx + 1,
            s.nisn,
            s.nis,
            s.fullName,
            getStudentBillItemLines(s, report.scope).join(" | "),
            s.ppdbNetTotal,
            s.ppdbScholarshipTotal,
            s.sppTotal,
            s.pengembanganTotal,
            s.grandBillTotal,
            s.grandPaidTotal,
            s.grandRemainingTotal,
            statusLabel(s.overallStatus)
          ]);
        });
        bodyRows.push([
          "",
          "",
          "",
          `SUBTOTAL ${classInfo.className}`,
          `${classInfo.studentCount} Siswa`,
          classInfo.ppdbNetTotal,
          classInfo.ppdbScholarshipTotal,
          classInfo.sppTotal,
          classInfo.pengembanganTotal,
          classInfo.grandBillTotal,
          classInfo.grandPaidTotal,
          classInfo.grandRemainingTotal,
          ""
        ]);
        bodyRows.push([]);
      }
      bodyRows.push([
        "",
        "",
        "",
        "TOTAL KESELURUHAN",
        `${report.totals.studentCount} Siswa`,
        report.totals.ppdbNetTotal,
        report.totals.ppdbScholarshipTotal,
        report.totals.sppTotal,
        report.totals.pengembanganTotal,
        report.totals.grandBillTotal,
        report.totals.grandPaidTotal,
        report.totals.grandRemainingTotal,
        ""
      ]);
    }
  } else {
    if (report.scope === "ppdb") {
      bodyRows = [
        ["No", "NISN", "Nama Siswa", "Kampus", "Kelas", "Seragam Bruto", "Beasiswa", "Tagihan Netto", "Sudah Dibayar", "Sisa Tunggakan", "Status"],
        ...report.students.map((s, idx) => [
          idx + 1,
          s.nisn,
          s.fullName,
          `Kampus ${s.campus}`,
          s.className,
          s.ppdbUniformTotal,
          s.ppdbScholarshipTotal,
          s.ppdbNetTotal,
          s.grandPaidTotal,
          s.grandRemainingTotal,
          statusLabel(s.overallStatus)
        ]),
        ["", "", "TOTAL KESELURUHAN", "", "", report.totals.ppdbUniformTotal, report.totals.ppdbScholarshipTotal, report.totals.ppdbNetTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ""]
      ];
    } else if (report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan") {
      const colLabel = report.scope === "pengembangan" ? "Tagihan Pengembangan" : "Tagihan SPP";
      bodyRows = [
        ["No", "NISN", "Nama Siswa", "Kampus", "Kelas", colLabel, "Sudah Dibayar", "Sisa Tunggakan", "Status"],
        ...report.students.map((s, idx) => [
          idx + 1,
          s.nisn,
          s.fullName,
          `Kampus ${s.campus}`,
          s.className,
          s.grandBillTotal,
          s.grandPaidTotal,
          s.grandRemainingTotal,
          statusLabel(s.overallStatus)
        ]),
        ["", "", "TOTAL KESELURUHAN", "", "", report.totals.grandBillTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ""]
      ];
    } else {
      bodyRows = [
        ["No", "NISN", "Nama Siswa", "Kampus", "Kelas", "PPDB Net", "Beasiswa", "SPP", "Pengembangan", "Total Tagihan", "Sudah Dibayar", "Sisa Tunggakan", "Status"],
        ...report.students.map((s, idx) => [
          idx + 1,
          s.nisn,
          s.fullName,
          `Kampus ${s.campus}`,
          s.className,
          s.ppdbNetTotal,
          s.ppdbScholarshipTotal,
          s.sppTotal,
          s.pengembanganTotal,
          s.grandBillTotal,
          s.grandPaidTotal,
          s.grandRemainingTotal,
          statusLabel(s.overallStatus)
        ]),
        ["", "", "TOTAL KESELURUHAN", "", "", report.totals.ppdbNetTotal, report.totals.ppdbScholarshipTotal, report.totals.sppTotal, report.totals.pengembanganTotal, report.totals.grandBillTotal, report.totals.grandPaidTotal, report.totals.grandRemainingTotal, ""]
      ];
    }
  }
  const footerDate = school.city?.trim() ? `${school.city.trim()}, ${formatDateIndonesian()}` : formatDateIndonesian();
  const footerRows = [
    [],
    [footerDate],
    ["Mengetahui Kepala Sekolah", "", "", "", "", "", meta.treasurerTitle],
    [],
    [],
    [school.headmasterName, "", "", "", "", "", school.mainTreasurerName],
    [school.headmasterNip, "", "", "", "", "", school.mainTreasurerNip]
  ];
  const ws = XLSX2.utils.aoa_to_sheet([...headerRows, ...bodyRows, ...footerRows]);
  ws["!cols"] = Array(13).fill({ wch: 18 });
  XLSX2.utils.book_append_sheet(wb, ws, mode === "class" ? "Rekap_Kelas" : "Rincian_Siswa");
  return Buffer.from(XLSX2.write(wb, { type: "buffer", bookType: "xlsx" }));
}
function drawPdfKopSurat(doc, school, margin, topY) {
  const pageWidth = doc.page.width - margin * 2;
  const logoBuf = decodeDataUriBuffer(school.logoData);
  if (logoBuf) {
    try {
      doc.image(logoBuf, margin, topY, { width: 50, height: 50 });
    } catch {
    }
  }
  const kopLine1 = [
    school.address?.trim(),
    school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : "",
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : ""
  ].filter(Boolean).join(" | ");
  const kopLine2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(" | ");
  if (school.foundationName?.trim()) {
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#334155").text(school.foundationName.trim().toUpperCase(), margin + 56, topY + 2, {
      align: "center",
      width: pageWidth - 56
    });
  }
  if (school.schoolName?.trim()) {
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#0F172A").text(school.schoolName.trim().toUpperCase(), margin + 56, topY + 15, {
      align: "center",
      width: pageWidth - 56
    });
  }
  if (kopLine1 || kopLine2) {
    doc.font("Helvetica").fontSize(8).fillColor("#475569");
    if (kopLine1) {
      doc.text(kopLine1, margin + 56, topY + 33, { align: "center", width: pageWidth - 56 });
    }
    if (kopLine2) {
      doc.text(kopLine2, margin + 56, topY + 44, { align: "center", width: pageWidth - 56 });
    }
  }
  const lineY = topY + 58;
  doc.moveTo(margin, lineY).lineTo(doc.page.width - margin, lineY).lineWidth(2).strokeColor("#0F172A").stroke();
  doc.moveTo(margin, lineY + 3).lineTo(doc.page.width - margin, lineY + 3).lineWidth(0.75).strokeColor("#64748B").stroke();
  return lineY + 14;
}
function drawPdfSignatures(doc, school, signer, treasurerLabel, startY, margin) {
  const leftX = margin + 12;
  const rightX = doc.page.width - margin - 185;
  doc.font("Helvetica").fontSize(9).fillColor("#0F172A").text("Mengetahui,", leftX, startY).text("Kepala Sekolah", leftX, startY + 13);
  const dateLine = school.city?.trim() ? `${school.city.trim()}, ${formatDateIndonesian()}` : formatDateIndonesian();
  doc.text(dateLine, rightX, startY).text(treasurerLabel, rightX, startY + 13);
  const hmSigBuf = decodeDataUriBuffer(school.headmasterSignatureData);
  const stampBuf = decodeDataUriBuffer(school.stampData);
  const trSigBuf = decodeDataUriBuffer(school.treasurerSignatureData);
  const geo = computePdfSignatureGeometry(school.signatureLayout, {
    leftX,
    rightX,
    areaTopY: startY + 26,
    hasStamp: Boolean(stampBuf),
    hasHmSig: Boolean(hmSigBuf),
    hasTrSig: Boolean(trSigBuf)
  });
  const treasurerDisplayName = signer.role === "super_admin" ? school.mainTreasurerName : signer.name;
  const treasurerDisplayNip = signer.role === "super_admin" ? school.mainTreasurerNip : signer.nipNiy;
  const nameY = startY + 26 + geo.blockHeight + 2;
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A").text(school.headmasterName, leftX, nameY).font("Helvetica").fontSize(8.5).text(school.headmasterNip, leftX, nameY + 13);
  doc.font("Helvetica-Bold").fontSize(9).text(treasurerDisplayName, rightX, nameY).font("Helvetica").fontSize(8.5).text(treasurerDisplayNip, rightX, nameY + 13);
  if (stampBuf && geo.stamp) {
    try {
      doc.image(stampBuf, geo.stamp.x, geo.stamp.y, {
        fit: [geo.stamp.size, geo.stamp.size],
        align: "center",
        valign: "center"
      });
    } catch {
    }
  }
  if (hmSigBuf && geo.headmasterSig) {
    try {
      doc.image(hmSigBuf, geo.headmasterSig.x, geo.headmasterSig.y, {
        fit: [geo.headmasterSig.width, geo.headmasterSig.height],
        valign: "center"
      });
    } catch {
    }
  }
  if (trSigBuf && geo.treasurerSig) {
    try {
      doc.image(trSigBuf, geo.treasurerSig.x, geo.treasurerSig.y, {
        fit: [geo.treasurerSig.width, geo.treasurerSig.height],
        valign: "center"
      });
    } catch {
    }
  }
}
async function generateReportPdfBuffer(report, mode, school, signer) {
  const meta = getScopeMeta(report.scope);
  return new Promise((resolve, reject) => {
    const isPerStudent = mode === "student";
    const margin = 36;
    const doc = new PDFDocument({
      size: "A4",
      layout: isPerStudent ? "portrait" : "landscape",
      margin
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    if (isPerStudent) {
      const students = report.students;
      if (students.length === 0) {
        const y2 = drawPdfKopSurat(doc, school, margin, 32);
        doc.font("Helvetica-Bold").fontSize(11).text("Tidak ada data siswa yang sesuai filter.", margin, y2 + 20);
        doc.end();
        return;
      }
      const pageWidth2 = doc.page.width - margin * 2;
      students.forEach((student, sIdx) => {
        if (sIdx > 0) {
          doc.addPage({ size: "A4", layout: "portrait", margin });
        }
        let y2 = drawPdfKopSurat(doc, school, margin, 30);
        doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A").text(meta.studentTitle, margin, y2, { align: "center", width: pageWidth2 });
        y2 += 22;
        doc.rect(margin, y2, pageWidth2, 46).fill("#F8FAFC").strokeColor("#CBD5E1").lineWidth(0.75).stroke();
        doc.font("Helvetica").fontSize(8.5).fillColor("#475569");
        doc.text("Nama Siswa", margin + 10, y2 + 8);
        doc.text("NISN / NIS", margin + 10, y2 + 26);
        doc.text("Kelas / Jurusan", margin + 275, y2 + 8);
        doc.text("Lokasi Kampus", margin + 275, y2 + 26);
        doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A");
        doc.text(`: ${student.fullName}`, margin + 78, y2 + 8);
        doc.text(`: ${student.nisn} / ${student.nis}`, margin + 78, y2 + 26);
        doc.text(`: ${student.className} (${student.majorCode})`, margin + 355, y2 + 8);
        doc.text(`: Kampus ${student.campus}`, margin + 355, y2 + 26);
        y2 += 58;
        const cols2 = [
          { label: "No", width: 28, align: "center" },
          { label: "Uraian Tagihan / Item", width: 230, align: "left" },
          { label: "Nominal", width: 88, align: "right" },
          { label: "Terbayar", width: 88, align: "right" },
          { label: "Sisa / Ket.", width: 89, align: "right" }
        ];
        const drawHeader = (startY) => {
          doc.rect(margin, startY, pageWidth2, 22).fill("#0F172A");
          let x = margin;
          doc.font("Helvetica-Bold").fontSize(8).fillColor("#FFFFFF");
          for (const c of cols2) {
            doc.text(c.label, x + 5, startY + 7, { width: c.width - 10, align: c.align });
            x += c.width;
          }
          return startY + 22;
        };
        y2 = drawHeader(y2);
        const items = student.lineItems || [];
        if (items.length === 0) {
          doc.rect(margin, y2, pageWidth2, 24).strokeColor("#CBD5E1").stroke();
          doc.font("Helvetica").fontSize(8.5).fillColor("#64748B").text(
            "Belum ada rincian tagihan pada pos ini.",
            margin + 8,
            y2 + 8
          );
          y2 += 24;
        } else {
          items.forEach((item, idx) => {
            const rowH = 22;
            if (idx % 2 === 1) {
              doc.rect(margin, y2, pageWidth2, rowH).fill("#F8FAFC");
            }
            doc.moveTo(margin, y2 + rowH).lineTo(margin + pageWidth2, y2 + rowH).lineWidth(0.5).strokeColor("#CBD5E1").stroke();
            let x = margin;
            doc.font("Helvetica").fontSize(8).fillColor("#0F172A");
            const vals = [
              String(idx + 1),
              item.sublabel ? `${item.label} (${item.sublabel})` : item.label,
              item.discount && item.discount > 0 && item.netAmount < 0 ? `-${formatRupiah(item.discount)}` : formatRupiah(item.netAmount),
              report.scope === "ppdb" ? "-" : formatRupiah(item.paidAmount),
              report.scope === "ppdb" ? "-" : formatRupiah(item.remainingAmount)
            ];
            cols2.forEach((c, ci) => {
              doc.text(vals[ci], x + 5, y2 + 7, {
                width: c.width - 10,
                align: c.align,
                lineBreak: false,
                ellipsis: true
              });
              x += c.width;
            });
            y2 += rowH;
          });
        }
        doc.rect(margin, y2, pageWidth2, 24).fill("#E2E8F0");
        let tx = margin;
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A");
        const totalVals = [
          "",
          `TOTAL TAGIHAN (${statusLabel(student.overallStatus).toUpperCase()})`,
          formatRupiah(student.grandBillTotal),
          formatRupiah(student.grandPaidTotal),
          formatRupiah(student.grandRemainingTotal)
        ];
        cols2.forEach((c, ci) => {
          doc.text(totalVals[ci], tx + 5, y2 + 7, { width: c.width - 10, align: c.align });
          tx += c.width;
        });
        y2 += 40;
        const sigY = Math.min(Math.max(y2, 560), doc.page.height - 150);
        drawPdfSignatures(doc, school, signer, meta.treasurerTitle, sigY, margin);
      });
      doc.end();
      return;
    }
    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat(doc, school, margin, 30);
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A").text(meta.classTitle, margin, y, { align: "center", width: pageWidth });
    y += 22;
    const cols = report.scope === "ppdb" ? [
      { label: "No", width: 26, align: "center", wrap: false },
      { label: "NISN / NIS", width: 74, align: "left", wrap: false },
      { label: "Nama Siswa", width: 130, align: "left", wrap: false },
      { label: "Rincian Seragam & Item", width: 156, align: "left", wrap: true },
      { label: "Beasiswa", width: 72, align: "right", wrap: false },
      { label: "Tagihan Netto", width: 84, align: "right", wrap: false },
      { label: "Terbayar", width: 84, align: "right", wrap: false },
      { label: "Tunggakan", width: 84, align: "right", wrap: false },
      { label: "Status", width: 60, align: "center", wrap: false }
    ] : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? [
      { label: "No", width: 28, align: "center", wrap: false },
      { label: "NISN / NIS", width: 80, align: "left", wrap: false },
      { label: "Nama Siswa", width: 140, align: "left", wrap: false },
      { label: "Rincian Tagihan", width: 182, align: "left", wrap: true },
      {
        label: report.scope === "pengembangan" ? "Tagihan Pengembangan" : "Tagihan SPP",
        width: 92,
        align: "right",
        wrap: false
      },
      { label: "Sudah Dibayar", width: 92, align: "right", wrap: false },
      { label: "Sisa Tunggakan", width: 92, align: "right", wrap: false },
      { label: "Status", width: 64, align: "center", wrap: false }
    ] : [
      { label: "No", width: 24, align: "center", wrap: false },
      { label: "NISN / NIS", width: 68, align: "left", wrap: false },
      { label: "Nama Siswa", width: 110, align: "left", wrap: false },
      { label: "PPDB Net", width: 68, align: "right", wrap: false },
      { label: "Beasiswa", width: 64, align: "right", wrap: false },
      { label: "Total SPP", width: 72, align: "right", wrap: false },
      { label: "Pengembangan", width: 76, align: "right", wrap: false },
      { label: "Total Tagihan", width: 78, align: "right", wrap: false },
      { label: "Terbayar", width: 78, align: "right", wrap: false },
      { label: "Tunggakan", width: 76, align: "right", wrap: false },
      { label: "Status", width: 56, align: "center", wrap: false }
    ];
    const wrapColIdx = cols.findIndex((c) => c.wrap);
    const drawClassBanner = (titleText, startY) => {
      doc.rect(margin, startY, pageWidth, 20).fill("#DBEAFE");
      doc.font("Helvetica-Bold").fontSize(8.2).fillColor("#0F172A").text(titleText, margin + 8, startY + 6, { width: pageWidth - 16, lineBreak: false, ellipsis: true });
      return startY + 20;
    };
    const drawHeaderRow = (startY) => {
      doc.rect(margin, startY, pageWidth, 22).fill("#0F172A");
      let x = margin;
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#FFFFFF");
      for (const c of cols) {
        doc.text(c.label, x + 4, startY + 7, { width: c.width - 8, align: c.align });
        x += c.width;
      }
      return startY + 22;
    };
    const drawTableRow = (values, startY, options = {}) => {
      doc.font(options.bold ? "Helvetica-Bold" : "Helvetica").fontSize(7.3);
      let contentH = 10;
      if (wrapColIdx >= 0 && values[wrapColIdx]) {
        contentH = Math.max(
          contentH,
          doc.heightOfString(values[wrapColIdx], { width: cols[wrapColIdx].width - 8 })
        );
      }
      const rowHeight = Math.max(20, Math.ceil(contentH) + 10);
      if (startY + rowHeight > doc.page.height - 52) {
        doc.addPage({ size: "A4", layout: "landscape", margin });
        startY = 36;
        if (options.classBannerTitle) {
          startY = drawClassBanner(`${options.classBannerTitle} (lanjutan)`, startY);
        }
        startY = drawHeaderRow(startY);
      }
      if (options.bg) {
        doc.rect(margin, startY, pageWidth, rowHeight).fill(options.bg);
      }
      doc.moveTo(margin, startY + rowHeight).lineTo(margin + pageWidth, startY + rowHeight).lineWidth(0.5).strokeColor("#CBD5E1").stroke();
      let x = margin;
      doc.font(options.bold ? "Helvetica-Bold" : "Helvetica").fontSize(7.3).fillColor("#0F172A");
      cols.forEach((c, i) => {
        if (c.wrap) {
          doc.text(values[i] ?? "", x + 4, startY + 5, {
            width: c.width - 8,
            align: c.align
          });
        } else {
          doc.text(values[i] ?? "", x + 4, startY + 6, {
            width: c.width - 8,
            align: c.align,
            lineBreak: false,
            ellipsis: true
          });
        }
        x += c.width;
      });
      return startY + rowHeight;
    };
    const classGroups = groupStudentsByClass(report.classRecap, report.students);
    if (classGroups.length === 0) {
      doc.font("Helvetica").fontSize(9).fillColor("#64748B").text("Tidak ada data siswa yang sesuai filter laporan.", margin, y + 10);
      y += 36;
    } else {
      classGroups.forEach(({ classInfo, students: clsStudents }, cIdx) => {
        const bannerTitle = `${cIdx + 1}. Kelas ${classInfo.className} \u2014 Kampus ${classInfo.campus} (${classInfo.majorName}) \xB7 ${clsStudents.length} Siswa`;
        if (y + 66 > doc.page.height - 52) {
          doc.addPage({ size: "A4", layout: "landscape", margin });
          y = 36;
        }
        y = drawClassBanner(bannerTitle, y);
        y = drawHeaderRow(y);
        clsStudents.forEach((st, sIdx) => {
          const itemText = report.scope === "terpadu" ? "" : getStudentBillItemLines(st, report.scope).map((l) => `\u2022 ${l}`).join("\n") || "Belum ada tagihan";
          const rowVals = report.scope === "ppdb" ? [
            String(sIdx + 1),
            `${st.nisn} / ${st.nis}`,
            st.fullName,
            itemText,
            formatRupiah(st.ppdbScholarshipTotal),
            formatRupiah(st.ppdbNetTotal),
            formatRupiah(st.grandPaidTotal),
            formatRupiah(st.grandRemainingTotal),
            statusLabel(st.overallStatus)
          ] : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? [
            String(sIdx + 1),
            `${st.nisn} / ${st.nis}`,
            st.fullName,
            itemText,
            formatRupiah(st.grandBillTotal),
            formatRupiah(st.grandPaidTotal),
            formatRupiah(st.grandRemainingTotal),
            statusLabel(st.overallStatus)
          ] : [
            String(sIdx + 1),
            `${st.nisn} / ${st.nis}`,
            st.fullName,
            formatRupiah(st.ppdbNetTotal),
            formatRupiah(st.ppdbScholarshipTotal),
            formatRupiah(st.sppTotal),
            formatRupiah(st.pengembanganTotal),
            formatRupiah(st.grandBillTotal),
            formatRupiah(st.grandPaidTotal),
            formatRupiah(st.grandRemainingTotal),
            statusLabel(st.overallStatus)
          ];
          y = drawTableRow(rowVals, y, {
            bg: sIdx % 2 === 1 ? "#F8FAFC" : void 0,
            classBannerTitle: bannerTitle
          });
        });
        const subtotalVals = report.scope === "ppdb" ? [
          "",
          "SUBTOTAL",
          `${classInfo.className} (${classInfo.studentCount} Siswa)`,
          "",
          formatRupiah(classInfo.ppdbScholarshipTotal),
          formatRupiah(classInfo.ppdbNetTotal),
          formatRupiah(classInfo.grandPaidTotal),
          formatRupiah(classInfo.grandRemainingTotal),
          `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`
        ] : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? [
          "",
          "SUBTOTAL",
          `${classInfo.className} (${classInfo.studentCount} Siswa)`,
          "",
          formatRupiah(classInfo.grandBillTotal),
          formatRupiah(classInfo.grandPaidTotal),
          formatRupiah(classInfo.grandRemainingTotal),
          `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`
        ] : [
          "",
          "SUBTOTAL",
          `${classInfo.className} (${classInfo.studentCount} Siswa)`,
          formatRupiah(classInfo.ppdbNetTotal),
          formatRupiah(classInfo.ppdbScholarshipTotal),
          formatRupiah(classInfo.sppTotal),
          formatRupiah(classInfo.pengembanganTotal),
          formatRupiah(classInfo.grandBillTotal),
          formatRupiah(classInfo.grandPaidTotal),
          formatRupiah(classInfo.grandRemainingTotal),
          `${classInfo.lunasCount}/${classInfo.studentCount} Lunas`
        ];
        y = drawTableRow(subtotalVals, y, { bg: "#F1F5F9", bold: true });
        y += 12;
      });
      const grandTotalVals = report.scope === "ppdb" ? [
        "",
        "TOTAL",
        `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
        "",
        formatRupiah(report.totals.ppdbScholarshipTotal),
        formatRupiah(report.totals.ppdbNetTotal),
        formatRupiah(report.totals.grandPaidTotal),
        formatRupiah(report.totals.grandRemainingTotal),
        ""
      ] : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? [
        "",
        "TOTAL",
        `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
        "",
        formatRupiah(report.totals.grandBillTotal),
        formatRupiah(report.totals.grandPaidTotal),
        formatRupiah(report.totals.grandRemainingTotal),
        ""
      ] : [
        "",
        "TOTAL",
        `${report.totals.studentCount} Siswa (${classGroups.length} Kelas)`,
        formatRupiah(report.totals.ppdbNetTotal),
        formatRupiah(report.totals.ppdbScholarshipTotal),
        formatRupiah(report.totals.sppTotal),
        formatRupiah(report.totals.pengembanganTotal),
        formatRupiah(report.totals.grandBillTotal),
        formatRupiah(report.totals.grandPaidTotal),
        formatRupiah(report.totals.grandRemainingTotal),
        ""
      ];
      y = drawTableRow(grandTotalVals, y, { bg: "#E2E8F0", bold: true });
    }
    if (y + 135 > doc.page.height - 30) {
      doc.addPage({ size: "A4", layout: "landscape", margin });
      y = 48;
    } else {
      y += 20;
    }
    drawPdfSignatures(doc, school, signer, meta.treasurerTitle, y, margin);
    doc.end();
  });
}
function buildDocxKopTable(school, logoBuf) {
  const kopCells = [];
  if (logoBuf) {
    kopCells.push(
      new TableCell({
        width: { size: 15, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
          left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
          right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
          bottom: { style: BorderStyle.DOUBLE, size: 12, color: "0F172A" }
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: logoBuf,
                transformation: { width: 54, height: 54 },
                type: "jpg"
              })
            ]
          })
        ]
      })
    );
  }
  kopCells.push(
    new TableCell({
      width: { size: logoBuf ? 85 : 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
        bottom: { style: BorderStyle.DOUBLE, size: 12, color: "0F172A" }
      },
      children: (() => {
        const line1 = [
          school.address?.trim(),
          school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : "",
          school.phone?.trim() ? `Telp: ${school.phone.trim()}` : ""
        ].filter(Boolean).join(" | ");
        const line2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(" | ");
        const paras = [];
        if (school.foundationName?.trim()) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: school.foundationName.trim().toUpperCase(),
                  bold: true,
                  size: 18,
                  color: "334155"
                })
              ]
            })
          );
        }
        if (school.schoolName?.trim()) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: school.schoolName.trim().toUpperCase(),
                  bold: true,
                  size: 26,
                  color: "0F172A"
                })
              ]
            })
          );
        }
        if (line1) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: line1, size: 15, color: "475569" })]
            })
          );
        }
        if (line2) {
          paras.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 100 },
              children: [new TextRun({ text: line2, size: 15, color: "475569" })]
            })
          );
        }
        if (paras.length === 0) {
          paras.push(new Paragraph({ children: [new TextRun({ text: " ", size: 18 })] }));
        }
        return paras;
      })()
    })
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ children: kopCells })]
  });
}
function buildDocxSignatureTable(school, signer, treasurerTitle, hmSigBuf, trSigBuf, stampBuf) {
  const treasurerDisplayName = signer.role === "super_admin" ? school.mainTreasurerName : signer.name;
  const treasurerDisplayNip = signer.role === "super_admin" ? school.mainTreasurerNip : signer.nipNiy;
  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }
  };
  const layout = normalizeSignatureLayout(school.signatureLayout);
  const stampPx = Math.round(layout.stampSize * 0.75);
  const hmSigH = Math.round(layout.headmasterSignatureSize * 0.75);
  const hmSigW = Math.round(hmSigH * 2.15);
  const trSigH = Math.round(layout.treasurerSignatureSize * 0.75);
  const trSigW = Math.round(trSigH * 2.15);
  const hmRuns = [];
  if (layout.stampPosition === "right") {
    if (hmSigBuf) {
      hmRuns.push(new ImageRun({ data: hmSigBuf, transformation: { width: hmSigW, height: hmSigH }, type: "png" }));
    }
    if (stampBuf && hmSigBuf) {
      hmRuns.push(new TextRun({ text: "   ", size: 24 }));
    }
    if (stampBuf) {
      hmRuns.push(new ImageRun({ data: stampBuf, transformation: { width: stampPx, height: stampPx }, type: "png" }));
    }
  } else {
    if (stampBuf) {
      hmRuns.push(new ImageRun({ data: stampBuf, transformation: { width: stampPx, height: stampPx }, type: "png" }));
    }
    if (stampBuf && hmSigBuf) {
      hmRuns.push(new TextRun({ text: layout.stampPosition === "overlap" ? " " : "   ", size: 24 }));
    }
    if (hmSigBuf) {
      hmRuns.push(new ImageRun({ data: hmSigBuf, transformation: { width: hmSigW, height: hmSigH }, type: "png" }));
    }
  }
  if (hmRuns.length === 0) {
    hmRuns.push(new TextRun({ text: " ", size: 24 }));
  }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({ children: [new TextRun({ text: "Mengetahui,", size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: "Kepala Sekolah", size: 18 })] }),
              new Paragraph({
                spacing: { before: 120, after: 120 },
                children: hmRuns
              }),
              new Paragraph({ children: [new TextRun({ text: school.headmasterName, bold: true, size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: school.headmasterNip, size: 16 })] })
            ]
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: school.city?.trim() ? `${school.city.trim()}, ${formatDateIndonesian()}` : formatDateIndonesian(),
                    size: 18
                  })
                ]
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: treasurerTitle,
                    size: 18
                  })
                ]
              }),
              new Paragraph({
                spacing: { before: 120, after: 120 },
                children: trSigBuf ? [new ImageRun({ data: trSigBuf, transformation: { width: trSigW, height: trSigH }, type: "png" })] : [new TextRun({ text: " ", size: 24 })]
              }),
              new Paragraph({ children: [new TextRun({ text: treasurerDisplayName, bold: true, size: 18 })] }),
              new Paragraph({ children: [new TextRun({ text: treasurerDisplayNip, size: 16 })] })
            ]
          })
        ]
      })
    ]
  });
}
async function generateReportDocxBuffer(report, mode, school, signer) {
  const logoBuf = decodeDataUriBuffer(school.logoData);
  const hmSigBuf = decodeDataUriBuffer(school.headmasterSignatureData);
  const trSigBuf = decodeDataUriBuffer(school.treasurerSignatureData);
  const stampBuf = decodeDataUriBuffer(school.stampData);
  const meta = getScopeMeta(report.scope);
  const makeHeaderCell = (text, align = AlignmentType.LEFT) => new TableCell({
    shading: { fill: "0F172A" },
    children: [new Paragraph({ alignment: align, children: [new TextRun({ text, bold: true, size: 16, color: "FFFFFF" })] })]
  });
  const makeCell = (text, align = AlignmentType.LEFT, bold = false, fill) => new TableCell({
    shading: fill ? { fill } : void 0,
    children: [new Paragraph({ alignment: align, children: [new TextRun({ text, bold, size: 16, color: "0F172A" })] })]
  });
  if (mode === "student") {
    const sections = (report.students.length > 0 ? report.students : []).map((st) => {
      const items = st.lineItems || [];
      const itemTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeHeaderCell("No", AlignmentType.CENTER),
              makeHeaderCell("Uraian Tagihan / Item"),
              makeHeaderCell("Nominal", AlignmentType.RIGHT),
              makeHeaderCell("Terbayar", AlignmentType.RIGHT),
              makeHeaderCell("Sisa", AlignmentType.RIGHT)
            ]
          }),
          ...items.map(
            (it, idx) => new TableRow({
              children: [
                makeCell(String(idx + 1), AlignmentType.CENTER),
                makeCell(it.sublabel ? `${it.label} (${it.sublabel})` : it.label),
                makeCell(
                  it.discount && it.discount > 0 && it.netAmount < 0 ? `-${formatRupiah(it.discount)}` : formatRupiah(it.netAmount),
                  AlignmentType.RIGHT
                ),
                makeCell(report.scope === "ppdb" ? "-" : formatRupiah(it.paidAmount), AlignmentType.RIGHT),
                makeCell(report.scope === "ppdb" ? "-" : formatRupiah(it.remainingAmount), AlignmentType.RIGHT)
              ]
            })
          ),
          new TableRow({
            children: [
              makeCell("", AlignmentType.CENTER, true, "E2E8F0"),
              makeCell(`TOTAL TAGIHAN (${statusLabel(st.overallStatus).toUpperCase()})`, AlignmentType.LEFT, true, "E2E8F0"),
              makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT, true, "E2E8F0"),
              makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT, true, "E2E8F0"),
              makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT, true, "E2E8F0")
            ]
          })
        ]
      });
      return {
        properties: {
          page: {
            size: { orientation: "portrait" },
            margin: { top: 600, bottom: 600, left: 700, right: 700 }
          }
        },
        children: [
          buildDocxKopTable(school, logoBuf),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 220, after: 140 },
            children: [new TextRun({ text: meta.studentTitle, bold: true, size: 22, color: "0F172A" })]
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: `Nama Siswa: `, bold: true, size: 18 }),
              new TextRun({ text: `${st.fullName}   |   NISN: ${st.nisn} / NIS: ${st.nis}`, size: 18 })
            ]
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({ text: `Kelas / Kampus: `, bold: true, size: 18 }),
              new TextRun({ text: `${st.className} (${st.majorName})   |   Kampus ${st.campus}`, size: 18 })
            ]
          }),
          itemTable,
          new Paragraph({ spacing: { before: 320 }, children: [] }),
          buildDocxSignatureTable(school, signer, meta.treasurerTitle, hmSigBuf, trSigBuf, stampBuf)
        ]
      };
    });
    const doc2 = new Document({
      sections: sections.length > 0 ? sections : [
        {
          children: [
            buildDocxKopTable(school, logoBuf),
            new Paragraph({ text: "Tidak ada data siswa yang sesuai filter." })
          ]
        }
      ]
    });
    return Buffer.from(await Packer.toBuffer(doc2));
  }
  const classGroups = groupStudentsByClass(report.classRecap, report.students);
  const makeMultilineCell = (lines) => new TableCell({
    children: lines.length > 0 ? lines.map(
      (line) => new Paragraph({
        children: [new TextRun({ text: `\u2022 ${line}`, size: 14, color: "334155" })]
      })
    ) : [new Paragraph({ children: [new TextRun({ text: "-", size: 14, color: "94A3B8" })] })]
  });
  const classSectionElements = [];
  classGroups.forEach(({ classInfo, students: clsStudents }, cIdx) => {
    classSectionElements.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: `${cIdx + 1}. Kelas ${classInfo.className} \u2014 Kampus ${classInfo.campus} (${classInfo.majorName}) \xB7 ${clsStudents.length} Siswa`,
            bold: true,
            size: 18,
            color: "0F172A"
          })
        ]
      })
    );
    const rows = report.scope === "ppdb" ? [
      new TableRow({
        children: [
          makeHeaderCell("No", AlignmentType.CENTER),
          makeHeaderCell("NISN / NIS"),
          makeHeaderCell("Nama Siswa"),
          makeHeaderCell("Rincian Seragam & Item"),
          makeHeaderCell("Beasiswa PPDB", AlignmentType.RIGHT),
          makeHeaderCell("Tagihan Netto", AlignmentType.RIGHT),
          makeHeaderCell("Terbayar", AlignmentType.RIGHT),
          makeHeaderCell("Sisa Tunggakan", AlignmentType.RIGHT),
          makeHeaderCell("Status", AlignmentType.CENTER)
        ]
      }),
      ...clsStudents.map(
        (st, sIdx) => new TableRow({
          children: [
            makeCell(String(sIdx + 1), AlignmentType.CENTER),
            makeCell(`${st.nisn} / ${st.nis}`),
            makeCell(st.fullName, AlignmentType.LEFT, true),
            makeMultilineCell(getStudentBillItemLines(st, "ppdb")),
            makeCell(formatRupiah(st.ppdbScholarshipTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.ppdbNetTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
            makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER)
          ]
        })
      ),
      new TableRow({
        children: [
          makeCell("", AlignmentType.CENTER, true, "F1F5F9"),
          makeCell("SUBTOTAL", AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, "F1F5F9"),
          makeCell("", AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.ppdbScholarshipTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.ppdbNetTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, "F1F5F9")
        ]
      })
    ] : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? [
      new TableRow({
        children: [
          makeHeaderCell("No", AlignmentType.CENTER),
          makeHeaderCell("NISN / NIS"),
          makeHeaderCell("Nama Siswa"),
          makeHeaderCell("Rincian Tagihan"),
          makeHeaderCell(
            report.scope === "pengembangan" ? "Tagihan Pengembangan" : "Tagihan SPP",
            AlignmentType.RIGHT
          ),
          makeHeaderCell("Terbayar", AlignmentType.RIGHT),
          makeHeaderCell("Sisa Tunggakan", AlignmentType.RIGHT),
          makeHeaderCell("Status", AlignmentType.CENTER)
        ]
      }),
      ...clsStudents.map(
        (st, sIdx) => new TableRow({
          children: [
            makeCell(String(sIdx + 1), AlignmentType.CENTER),
            makeCell(`${st.nisn} / ${st.nis}`),
            makeCell(st.fullName, AlignmentType.LEFT, true),
            makeMultilineCell(getStudentBillItemLines(st, report.scope)),
            makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
            makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER)
          ]
        })
      ),
      new TableRow({
        children: [
          makeCell("", AlignmentType.CENTER, true, "F1F5F9"),
          makeCell("SUBTOTAL", AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, "F1F5F9"),
          makeCell("", AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandBillTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, "F1F5F9")
        ]
      })
    ] : [
      new TableRow({
        children: [
          makeHeaderCell("No", AlignmentType.CENTER),
          makeHeaderCell("NISN / NIS"),
          makeHeaderCell("Nama Siswa"),
          makeHeaderCell("PPDB Net", AlignmentType.RIGHT),
          makeHeaderCell("Beasiswa", AlignmentType.RIGHT),
          makeHeaderCell("Total SPP", AlignmentType.RIGHT),
          makeHeaderCell("Pengembangan", AlignmentType.RIGHT),
          makeHeaderCell("Total Tagihan", AlignmentType.RIGHT),
          makeHeaderCell("Terbayar", AlignmentType.RIGHT),
          makeHeaderCell("Tunggakan", AlignmentType.RIGHT),
          makeHeaderCell("Status", AlignmentType.CENTER)
        ]
      }),
      ...clsStudents.map(
        (st, sIdx) => new TableRow({
          children: [
            makeCell(String(sIdx + 1), AlignmentType.CENTER),
            makeCell(`${st.nisn} / ${st.nis}`),
            makeCell(st.fullName, AlignmentType.LEFT, true),
            makeCell(formatRupiah(st.ppdbNetTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.ppdbScholarshipTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.sppTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.pengembanganTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandBillTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandPaidTotal), AlignmentType.RIGHT),
            makeCell(formatRupiah(st.grandRemainingTotal), AlignmentType.RIGHT),
            makeCell(statusLabel(st.overallStatus), AlignmentType.CENTER)
          ]
        })
      ),
      new TableRow({
        children: [
          makeCell("", AlignmentType.CENTER, true, "F1F5F9"),
          makeCell("SUBTOTAL", AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(`${classInfo.className} (${classInfo.studentCount} Siswa)`, AlignmentType.LEFT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.ppdbNetTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.ppdbScholarshipTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.sppTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.pengembanganTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandBillTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandPaidTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(formatRupiah(classInfo.grandRemainingTotal), AlignmentType.RIGHT, true, "F1F5F9"),
          makeCell(`${classInfo.lunasCount}/${classInfo.studentCount} Lunas`, AlignmentType.CENTER, true, "F1F5F9")
        ]
      })
    ];
    classSectionElements.push(
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows })
    );
  });
  if (classGroups.length === 0) {
    classSectionElements.push(
      new Paragraph({
        spacing: { before: 160, after: 160 },
        children: [new TextRun({ text: "Tidak ada data siswa yang sesuai filter laporan.", size: 18, color: "64748B" })]
      })
    );
  } else {
    const grandRow = report.scope === "ppdb" ? new TableRow({
      children: [
        makeCell(
          `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa \xB7 ${classGroups.length} Kelas)`,
          AlignmentType.LEFT,
          true,
          "E2E8F0"
        ),
        makeCell(`Beasiswa: ${formatRupiah(report.totals.ppdbScholarshipTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Netto: ${formatRupiah(report.totals.ppdbNetTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, "E2E8F0")
      ]
    }) : report.scope === "spp_1" || report.scope === "spp_2" || report.scope === "pengembangan" ? new TableRow({
      children: [
        makeCell(
          `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa \xB7 ${classGroups.length} Kelas)`,
          AlignmentType.LEFT,
          true,
          "E2E8F0"
        ),
        makeCell(`Tagihan: ${formatRupiah(report.totals.grandBillTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, "E2E8F0")
      ]
    }) : new TableRow({
      children: [
        makeCell(
          `TOTAL KESELURUHAN (${report.totals.studentCount} Siswa \xB7 ${classGroups.length} Kelas)`,
          AlignmentType.LEFT,
          true,
          "E2E8F0"
        ),
        makeCell(`PPDB: ${formatRupiah(report.totals.ppdbNetTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Beasiswa: ${formatRupiah(report.totals.ppdbScholarshipTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`SPP: ${formatRupiah(report.totals.sppTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Pengembangan: ${formatRupiah(report.totals.pengembanganTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Tagihan: ${formatRupiah(report.totals.grandBillTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Dibayar: ${formatRupiah(report.totals.grandPaidTotal)}`, AlignmentType.RIGHT, true, "E2E8F0"),
        makeCell(`Tunggakan: ${formatRupiah(report.totals.grandRemainingTotal)}`, AlignmentType.RIGHT, true, "E2E8F0")
      ]
    });
    classSectionElements.push(new Paragraph({ spacing: { before: 160 }, children: [] }));
    classSectionElements.push(
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [grandRow] })
    );
  }
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { orientation: "landscape" },
            margin: { top: 600, bottom: 600, left: 600, right: 600 }
          }
        },
        children: [
          buildDocxKopTable(school, logoBuf),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 180 },
            children: [new TextRun({ text: meta.classTitle, bold: true, size: 22, color: "0F172A" })]
          }),
          ...classSectionElements,
          new Paragraph({ spacing: { before: 300 }, children: [] }),
          buildDocxSignatureTable(school, signer, meta.treasurerTitle, hmSigBuf, trSigBuf, stampBuf)
        ]
      }
    ]
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

// server/expenses.ts
import PDFDocument2 from "pdfkit";
import * as XLSX3 from "xlsx";
var SCOPE_VOUCHER_CODE = {
  ppdb: "PPDB",
  spp_1: "SPP1",
  spp_2: "SPP2",
  pengembangan: "DEV"
};
function decodeDataUriBuffer2(dataUri) {
  if (!dataUri) return null;
  const match = dataUri.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[1], "base64");
  } catch {
    return null;
  }
}
function formatDateIndonesian2(dateInput) {
  const months = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember"
  ];
  let d;
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [yy, mm, dd] = dateInput.split("-").map(Number);
    return `${dd} ${months[(mm - 1) % 12]} ${yy}`;
  }
  d = dateInput instanceof Date ? dateInput : /* @__PURE__ */ new Date();
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}
function mapExpenseRow(r) {
  return {
    id: Number(r.id),
    voucherNo: String(r.voucher_no || ""),
    expenseScope: String(r.expense_scope),
    category: String(r.category || ""),
    title: String(r.title || ""),
    recipientName: String(r.recipient_name || ""),
    amount: Number(r.amount || 0),
    expenseDate: String(r.expense_date || ""),
    paymentMethod: String(r.payment_method || "Tunai"),
    notes: String(r.notes || ""),
    recordedBy: r.recorded_by !== null && r.recorded_by !== void 0 ? Number(r.recorded_by) : null,
    recordedByName: String(r.recorded_by_name || "-"),
    recordedByNip: String(r.recorded_by_nip || "-"),
    recordedByRole: String(r.recorded_by_role || ""),
    recordedBySignatureData: r.recorded_by_signature_data ? String(r.recorded_by_signature_data) : null,
    createdAt: String(r.created_at || ""),
    updatedAt: String(r.updated_at || "")
  };
}
async function getExpenseById(id) {
  const row = await db.get(
    `SELECT e.*, u.signature_data AS recorded_by_signature_data
     FROM expenses e
     LEFT JOIN users u ON u.id = e.recorded_by
     WHERE e.id = ?`,
    id
  );
  return row ? mapExpenseRow(row) : null;
}
async function generateNextVoucherNo(scope, expenseDate) {
  const code = SCOPE_VOUCHER_CODE[scope] || "UMUM";
  const yyyymm = /^\d{4}-\d{2}/.test(expenseDate) ? expenseDate.slice(0, 7).replace("-", "") : (/* @__PURE__ */ new Date()).toISOString().slice(0, 7).replace("-", "");
  const prefix = `BKK-${code}-${yyyymm}-`;
  const existing = await db.all(
    "SELECT voucher_no FROM expenses WHERE voucher_no LIKE ?",
    `${prefix}%`
  );
  let maxSeq = 0;
  for (const row of existing) {
    const suffix = row.voucher_no.slice(prefix.length);
    const num = Number(suffix);
    if (Number.isInteger(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}
async function queryExpenses(user, filters = {}) {
  const allowedScopes = getAllowedExpenseScopes(user.role, user.effectivePermissions);
  if (allowedScopes.length === 0) {
    return {
      expenses: [],
      allowedScopes: [],
      summary: { totalAmount: 0, transactionCount: 0, currentMonthAmount: 0, averageAmount: 0 },
      categoryRecap: [],
      scopeRecap: []
    };
  }
  const targetScopes = filters.scope && allowedScopes.includes(filters.scope) ? [filters.scope] : allowedScopes;
  const whereParts = [];
  const params = [];
  const scopePlaceholders = targetScopes.map(() => "?").join(", ");
  whereParts.push(`e.expense_scope IN (${scopePlaceholders})`);
  params.push(...targetScopes);
  if (filters.year) {
    whereParts.push(`substr(e.expense_date, 1, 4) = ?`);
    params.push(String(filters.year).padStart(4, "0"));
  }
  if (filters.month) {
    whereParts.push(`substr(e.expense_date, 6, 2) = ?`);
    params.push(String(filters.month).padStart(2, "0"));
  }
  if (filters.startDate) {
    whereParts.push(`e.expense_date >= ?`);
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    whereParts.push(`e.expense_date <= ?`);
    params.push(filters.endDate);
  }
  if (filters.category) {
    whereParts.push(`e.category = ?`);
    params.push(filters.category);
  }
  if (filters.search) {
    const q = `%${filters.search.trim()}%`;
    whereParts.push(
      `(e.voucher_no LIKE ? OR e.title LIKE ? OR e.recipient_name LIKE ? OR e.category LIKE ? OR e.notes LIKE ?)`
    );
    params.push(q, q, q, q, q);
  }
  const sql = `
    SELECT e.*, u.signature_data AS recorded_by_signature_data
    FROM expenses e
    LEFT JOIN users u ON u.id = e.recorded_by
    WHERE ${whereParts.join(" AND ")}
    ORDER BY e.expense_date DESC, e.id DESC
  `;
  const rows = await db.all(sql, ...params);
  const expenses = rows.map(mapExpenseRow);
  const currentMonthPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  let totalAmount = 0;
  let currentMonthAmount = 0;
  const catMap = /* @__PURE__ */ new Map();
  const scopeMap = /* @__PURE__ */ new Map();
  for (const sc of targetScopes) {
    scopeMap.set(sc, { count: 0, totalAmount: 0 });
  }
  for (const exp of expenses) {
    totalAmount += exp.amount;
    if (exp.expenseDate.startsWith(currentMonthPrefix)) {
      currentMonthAmount += exp.amount;
    }
    const catCur = catMap.get(exp.category) || { count: 0, totalAmount: 0 };
    catCur.count += 1;
    catCur.totalAmount += exp.amount;
    catMap.set(exp.category, catCur);
    const scCur = scopeMap.get(exp.expenseScope) || { count: 0, totalAmount: 0 };
    scCur.count += 1;
    scCur.totalAmount += exp.amount;
    scopeMap.set(exp.expenseScope, scCur);
  }
  const categoryRecap = Array.from(catMap.entries()).map(([category, stat]) => ({ category, count: stat.count, totalAmount: stat.totalAmount })).sort((a, b) => b.totalAmount - a.totalAmount);
  const scopeRecap = Array.from(scopeMap.entries()).map(
    ([expenseScope, stat]) => ({
      expenseScope,
      label: EXPENSE_SCOPE_LABELS[expenseScope],
      count: stat.count,
      totalAmount: stat.totalAmount
    })
  );
  return {
    expenses,
    allowedScopes,
    summary: {
      totalAmount,
      transactionCount: expenses.length,
      currentMonthAmount,
      averageAmount: expenses.length > 0 ? Math.round(totalAmount / expenses.length) : 0
    },
    categoryRecap,
    scopeRecap
  };
}
function drawPdfKopSurat2(doc, school, margin, topY) {
  const pageWidth = doc.page.width - margin * 2;
  const logoBuf = decodeDataUriBuffer2(school.logoData);
  if (logoBuf) {
    try {
      doc.image(logoBuf, margin, topY, { width: 50, height: 50 });
    } catch {
    }
  }
  const kopLine1 = [
    school.address?.trim(),
    school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : "",
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : ""
  ].filter(Boolean).join(" | ");
  const kopLine2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(" | ");
  if (school.foundationName?.trim()) {
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#334155").text(school.foundationName.trim().toUpperCase(), margin + 56, topY + 2, {
      align: "center",
      width: pageWidth - 56
    });
  }
  if (school.schoolName?.trim()) {
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#0F172A").text(school.schoolName.trim().toUpperCase(), margin + 56, topY + 15, {
      align: "center",
      width: pageWidth - 56
    });
  }
  if (kopLine1 || kopLine2) {
    doc.font("Helvetica").fontSize(8).fillColor("#475569");
    if (kopLine1) {
      doc.text(kopLine1, margin + 56, topY + 33, { align: "center", width: pageWidth - 56 });
    }
    if (kopLine2) {
      doc.text(kopLine2, margin + 56, topY + 44, { align: "center", width: pageWidth - 56 });
    }
  }
  const lineY = topY + 58;
  doc.moveTo(margin, lineY).lineTo(doc.page.width - margin, lineY).lineWidth(2).strokeColor("#0F172A").stroke();
  doc.moveTo(margin, lineY + 3).lineTo(doc.page.width - margin, lineY + 3).lineWidth(0.75).strokeColor("#64748B").stroke();
  return lineY + 14;
}
function drawExpenseValidationSignatures(doc, school, treasurerLabel, treasurerName, treasurerNip, treasurerSignatureData, dateCityText, startY, margin) {
  const leftX = margin + 18;
  const rightX = doc.page.width - margin - 200;
  doc.font("Helvetica").fontSize(9).fillColor("#0F172A").text("Mengetahui & Menyetujui,", leftX, startY).text("Kepala Sekolah", leftX, startY + 13);
  doc.text(dateCityText, rightX, startY).text(treasurerLabel, rightX, startY + 13);
  const hmSigBuf = decodeDataUriBuffer2(school.headmasterSignatureData);
  const stampBuf = decodeDataUriBuffer2(school.stampData);
  const trSigBuf = decodeDataUriBuffer2(treasurerSignatureData || school.treasurerSignatureData);
  const geo = computePdfSignatureGeometry(school.signatureLayout, {
    leftX,
    rightX,
    areaTopY: startY + 26,
    hasStamp: Boolean(stampBuf),
    hasHmSig: Boolean(hmSigBuf),
    hasTrSig: Boolean(trSigBuf)
  });
  const nameY = startY + 26 + geo.blockHeight + 2;
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A").text(school.headmasterName, leftX, nameY).font("Helvetica").fontSize(8.5).fillColor("#334155").text(school.headmasterNip, leftX, nameY + 13);
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A").text(treasurerName, rightX, nameY).font("Helvetica").fontSize(8.5).fillColor("#334155").text(treasurerNip || (treasurerName ? "-" : ""), rightX, nameY + 13);
  if (stampBuf && geo.stamp) {
    try {
      doc.image(stampBuf, geo.stamp.x, geo.stamp.y, {
        fit: [geo.stamp.size, geo.stamp.size],
        align: "center",
        valign: "center"
      });
    } catch {
    }
  }
  if (hmSigBuf && geo.headmasterSig) {
    try {
      doc.image(hmSigBuf, geo.headmasterSig.x, geo.headmasterSig.y, {
        fit: [geo.headmasterSig.width, geo.headmasterSig.height],
        valign: "center"
      });
    } catch {
    }
  }
  if (trSigBuf && geo.treasurerSig) {
    try {
      doc.image(trSigBuf, geo.treasurerSig.x, geo.treasurerSig.y, {
        fit: [geo.treasurerSig.width, geo.treasurerSig.height],
        valign: "center"
      });
    } catch {
    }
  }
}
async function generateExpenseReceiptPdfBuffer(expense, school) {
  return new Promise((resolve, reject) => {
    const margin = 38;
    const doc = new PDFDocument2({ size: "A4", layout: "portrait", margin });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat2(doc, school, margin, 32);
    const boxTop = y;
    doc.font("Helvetica-Bold").fontSize(12.5).fillColor("#0F172A").text("BUKTI KAS KELUAR / KWITANSI PENGELUARAN", margin, y + 4, {
      align: "center",
      width: pageWidth
    });
    y += 22;
    doc.font("Helvetica").fontSize(9).fillColor("#475569").text(
      `No. Bukti: ${expense.voucherNo}   |   Pos Anggaran: ${EXPENSE_SCOPE_LABELS[expense.expenseScope]}`,
      margin,
      y,
      { align: "center", width: pageWidth }
    );
    y += 22;
    doc.roundedRect(margin, y, pageWidth, 168, 6).fillAndStroke("#F8FAFC", "#CBD5E1");
    const labelX = margin + 14;
    const valX = margin + 150;
    const valWidth = pageWidth - 166;
    let rowY = y + 14;
    const drawField = (label, value, bold = false) => {
      doc.font("Helvetica").fontSize(9.5).fillColor("#475569").text(label, labelX, rowY);
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5).fillColor("#0F172A").text(`: ${value}`, valX, rowY, { width: valWidth });
      rowY += 22;
    };
    drawField("Tanggal Transaksi", formatDateIndonesian2(expense.expenseDate));
    drawField("Dibayarkan Kepada", expense.recipientName, true);
    drawField("Pos Dana / Role", EXPENSE_SCOPE_LABELS[expense.expenseScope]);
    drawField("Kategori Pengeluaran", expense.category);
    drawField("Metode Pembayaran", expense.paymentMethod);
    drawField("Untuk Keperluan", expense.title, true);
    y += 180;
    if (expense.notes) {
      doc.roundedRect(margin, y, pageWidth, 42, 6).fillAndStroke("#FFFFFF", "#CBD5E1");
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#475569").text("Catatan Tambahan:", margin + 12, y + 8);
      doc.font("Helvetica").fontSize(8.5).fillColor("#0F172A").text(expense.notes, margin + 12, y + 20, { width: pageWidth - 24, ellipsis: true });
      y += 54;
    }
    doc.roundedRect(margin, y, pageWidth, 66, 6).fillAndStroke("#EEF2FF", "#6366F1");
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#312E81").text("JUMLAH PEMBAYARAN", margin + 14, y + 12);
    doc.font("Helvetica-Bold").fontSize(18).fillColor("#0F172A").text(formatRupiah(expense.amount), margin + 14, y + 26);
    const terbilang = numberToIndonesianWords(expense.amount);
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#475569").text("TERBILANG", margin + 215, y + 12);
    doc.font("Helvetica-Oblique").fontSize(10).fillColor("#1E293B").text(`"${terbilang}"`, margin + 215, y + 27, { width: pageWidth - 230 });
    y += 84;
    doc.font("Helvetica").fontSize(8.5).fillColor("#475569").text(
      `Dicatat oleh: ${expense.recordedByName}   \xB7   Dokumen sah dengan validasi tanda tangan Kepala Sekolah & Bendahara.`,
      margin,
      y,
      { align: "center", width: pageWidth }
    );
    y += 28;
    drawExpenseValidationSignatures(
      doc,
      school,
      `Bendahara (${EXPENSE_SCOPE_LABELS[expense.expenseScope]})`,
      expense.recordedByName || school.mainTreasurerName,
      expense.recordedByNip && expense.recordedByNip !== "-" ? expense.recordedByNip : school.mainTreasurerNip,
      expense.recordedBySignatureData,
      school.city?.trim() ? `${school.city.trim()}, ${formatDateIndonesian2(expense.expenseDate)}` : formatDateIndonesian2(expense.expenseDate),
      y,
      margin
    );
    const footerY = Math.max(boxTop + 470, y + 120);
    doc.moveTo(margin, footerY).lineTo(doc.page.width - margin, footerY).dash(4, { space: 4 }).lineWidth(0.75).strokeColor("#CBD5E1").stroke().undash();
    doc.end();
  });
}
function generateExpenseRecapExcelBuffer(expenses, categoryRecap, scopeRecap, school, titleLabel, periodLabel) {
  const wb = XLSX3.utils.book_new();
  const totalAmount = expenses.reduce((sum, e) => sum + e.amount, 0);
  const summaryRows = [
    ...school.schoolName?.trim() ? [[school.schoolName.trim().toUpperCase()]] : [],
    [titleLabel],
    [`Periode / Filter: ${periodLabel}`],
    [`Dicetak: ${formatDateIndonesian2()}`],
    [],
    ["RINGKASAN PER POS DANA"],
    ["Pos Anggaran", "Jumlah Transaksi", "Total Pengeluaran (Rp)"],
    ...scopeRecap.map((s) => [s.label, s.count, s.totalAmount]),
    ["TOTAL KESELURUHAN", expenses.length, totalAmount],
    [],
    ["RINGKASAN PER KATEGORI PENGELUARAN"],
    ["Kategori", "Jumlah Transaksi", "Total Pengeluaran (Rp)"],
    ...categoryRecap.map((c) => [c.category, c.count, c.totalAmount]),
    ["TOTAL", expenses.length, totalAmount]
  ];
  const wsSummary = XLSX3.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 36 }, { wch: 20 }, { wch: 24 }];
  XLSX3.utils.book_append_sheet(wb, wsSummary, "Rekap Pengeluaran");
  const detailRows = [
    [
      "No",
      "No. Bukti",
      "Tanggal",
      "Pos Dana",
      "Kategori",
      "Uraian Pengeluaran",
      "Penerima / Vendor",
      "Metode Pembayaran",
      "Dicatat Oleh",
      "Nominal (Rp)",
      "Catatan"
    ],
    ...expenses.map((e, idx) => [
      idx + 1,
      e.voucherNo,
      e.expenseDate,
      EXPENSE_SCOPE_LABELS[e.expenseScope],
      e.category,
      e.title,
      e.recipientName,
      e.paymentMethod,
      e.recordedByName,
      e.amount,
      e.notes || "-"
    ]),
    ["", "", "", "", "", "TOTAL PENGELUARAN", "", "", "", totalAmount, ""]
  ];
  const wsDetail = XLSX3.utils.aoa_to_sheet(detailRows);
  wsDetail["!cols"] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 13 },
    { wch: 20 },
    { wch: 26 },
    { wch: 38 },
    { wch: 26 },
    { wch: 16 },
    { wch: 22 },
    { wch: 18 },
    { wch: 28 }
  ];
  XLSX3.utils.book_append_sheet(wb, wsDetail, "Rincian Transaksi");
  return XLSX3.write(wb, { type: "buffer", bookType: "xlsx" });
}
async function generateExpenseRecapPdfBuffer(expenses, categoryRecap, school, signer, titleLabel, periodLabel, scopeLabel) {
  const isAdmin = signer.role === "super_admin";
  const signerSigRow = isAdmin ? void 0 : await db.get(
    "SELECT signature_data FROM users WHERE id = ?",
    signer.id
  );
  return new Promise((resolve, reject) => {
    const margin = 36;
    const doc = new PDFDocument2({ size: "A4", layout: "landscape", margin });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat2(doc, school, margin, 28);
    doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#0F172A").text(titleLabel.toUpperCase(), margin, y, { align: "center", width: pageWidth });
    y += 16;
    doc.font("Helvetica").fontSize(8.5).fillColor("#475569").text(`Pos Dana: ${scopeLabel}   |   Periode: ${periodLabel}`, margin, y, {
      align: "center",
      width: pageWidth
    });
    y += 18;
    const cols = [
      { label: "No", width: 28, align: "center" },
      { label: "No. Bukti", width: 112, align: "left" },
      { label: "Tanggal", width: 68, align: "center" },
      { label: "Pos Dana", width: 96, align: "left" },
      { label: "Kategori", width: 112, align: "left" },
      { label: "Uraian & Penerima", width: 204, align: "left" },
      { label: "Metode", width: 64, align: "center" },
      { label: "Nominal", width: 86, align: "right" }
    ];
    const drawHeader = (startY) => {
      doc.rect(margin, startY, pageWidth, 22).fill("#0F172A");
      let x = margin;
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#FFFFFF");
      for (const c of cols) {
        doc.text(c.label, x + 4, startY + 7, { width: c.width - 8, align: c.align });
        x += c.width;
      }
      return startY + 22;
    };
    y = drawHeader(y);
    if (expenses.length === 0) {
      doc.rect(margin, y, pageWidth, 26).strokeColor("#CBD5E1").stroke();
      doc.font("Helvetica").fontSize(8.5).fillColor("#64748B").text("Tidak ada data pengeluaran sesuai filter laporan.", margin + 8, y + 8);
      y += 26;
    } else {
      expenses.forEach((exp, idx) => {
        if (y > doc.page.height - 155) {
          doc.addPage({ size: "A4", layout: "landscape", margin });
          y = drawHeader(margin);
        }
        const rowH = 24;
        if (idx % 2 === 1) {
          doc.rect(margin, y, pageWidth, rowH).fill("#F8FAFC");
        }
        doc.moveTo(margin, y + rowH).lineTo(margin + pageWidth, y + rowH).lineWidth(0.5).strokeColor("#CBD5E1").stroke();
        const vals = [
          String(idx + 1),
          exp.voucherNo,
          exp.expenseDate,
          EXPENSE_SCOPE_LABELS[exp.expenseScope],
          exp.category,
          `${exp.title} \u2014 ${exp.recipientName}`,
          exp.paymentMethod,
          formatRupiah(exp.amount)
        ];
        let x = margin;
        doc.font("Helvetica").fontSize(7.8).fillColor("#0F172A");
        cols.forEach((c, ci) => {
          doc.text(vals[ci], x + 4, y + 8, {
            width: c.width - 8,
            align: c.align,
            lineBreak: false,
            ellipsis: true
          });
          x += c.width;
        });
        y += rowH;
      });
    }
    const grandTotal = expenses.reduce((sum, e) => sum + e.amount, 0);
    doc.rect(margin, y, pageWidth, 24).fill("#E2E8F0");
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A").text(
      `TOTAL PENGELUARAN (${expenses.length} TRANSAKSI \xB7 ${categoryRecap.length} KATEGORI)`,
      margin + 8,
      y + 7
    ).text(formatRupiah(grandTotal), margin + pageWidth - 94, y + 7, {
      width: 86,
      align: "right"
    });
    y += 34;
    if (y > doc.page.height - 150) {
      doc.addPage({ size: "A4", layout: "landscape", margin });
      y = margin + 10;
    }
    drawExpenseValidationSignatures(
      doc,
      school,
      isAdmin ? "Bendahara Utama" : `Bendahara (${scopeLabel})`,
      isAdmin ? school.mainTreasurerName : signer.name,
      isAdmin ? school.mainTreasurerNip : signer.nipNiy,
      isAdmin ? null : signerSigRow?.signature_data ?? null,
      school.city?.trim() ? `${school.city.trim()}, ${formatDateIndonesian2()}` : formatDateIndonesian2(),
      y,
      margin
    );
    doc.end();
  });
}

// server.ts
var __filename2 = fileURLToPath2(import.meta.url);
var __dirname2 = path3.dirname(__filename2);
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }
});
app.use(express.json({ limit: "8mb" }));
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
app.use(
  "/api",
  asyncHandler(async (_req, _res, next) => {
    await ensureDatabaseInitialized();
    next();
  })
);
var requireAuth = createAuthMiddleware(loadUserById);
function parsePositiveInt(val) {
  if (val === void 0 || val === null || val === "") return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function requireSuperAdmin(req, res, next) {
  if (!req.user || !canManageAdminBills(req.user.role)) {
    res.status(403).json({
      error: "Akses ditolak: Fitur edit dan hapus tagihan hanya tersedia untuk peran Super Admin."
    });
    return;
  }
  next();
}
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});
app.get(
  "/api/public/school",
  asyncHandler(async (_req, res) => {
    const profile = await getSchoolProfile();
    res.json({
      schoolName: profile.schoolName,
      foundationName: profile.foundationName,
      city: profile.city,
      logoData: profile.logoData
    });
  })
);
app.post(
  "/api/auth/login",
  asyncHandler(async (req, res) => {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      res.status(400).json({ error: "Username dan password wajib diisi." });
      return;
    }
    const row = await db.get(
      `SELECT id, username, name, email, password_hash, role, assigned_campus, nip_niy, is_active
       FROM users WHERE username = ? OR email = ? LIMIT 1`,
      username,
      username
    );
    if (!row || row.is_active !== 1 || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: "Username atau password salah, atau akun dinonaktifkan." });
      return;
    }
    const user = await loadUserById(row.id);
    if (!user) {
      res.status(401).json({ error: "Akun tidak valid." });
      return;
    }
    const token = signAuthToken(user.id);
    await logActivity(user, "LOGIN", "Auth", `Pengguna ${user.username} masuk ke sistem.`);
    res.json({ token, user });
  })
);
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
app.post(
  "/api/auth/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user) {
      await logActivity(req.user, "LOGOUT", "Auth", `Pengguna ${req.user.username} keluar dari sistem.`);
    }
    res.json({ ok: true });
  })
);
app.put(
  "/api/profile/background",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user;
    const body = req.body || {};
    if (body.reset === true) {
      await db.run("UPDATE users SET dashboard_background = NULL WHERE id = ?", user.id);
      await logActivity(user, "UPDATE_DASHBOARD_BG", "Tampilan", "Mereset background dashboard ke pengaturan default.");
      res.json({ dashboardBackground: null });
      return;
    }
    const mode = body.mode;
    if (mode !== "preset" && mode !== "solid" && mode !== "image") {
      res.status(400).json({ error: "Mode background tidak valid." });
      return;
    }
    const config = {
      mode,
      showOrbs: body.showOrbs !== false
    };
    if (mode === "preset") {
      config.presetId = String(body.presetId || "midnight-slate").slice(0, 60);
    } else if (mode === "solid") {
      const color = String(body.solidColor || "#0f172a").trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
        res.status(400).json({ error: "Format warna hex tidak valid (contoh: #0f172a)." });
        return;
      }
      config.solidColor = color;
    } else if (mode === "image") {
      const img = String(body.imageData || "").trim();
      const isDataImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(img);
      const isSafeUrl = /^https?:\/\/.+/i.test(img) || img.startsWith("/assets/");
      if (!img || !isDataImage && !isSafeUrl) {
        res.status(400).json({
          error: "Gambar background harus berupa unggahan gambar (PNG/JPG/WEBP) atau URL http/https yang valid."
        });
        return;
      }
      if (img.length > 4e6) {
        res.status(413).json({ error: "Ukuran gambar terlalu besar. Maksimal sekitar 2.5 MB." });
        return;
      }
      config.imageData = img;
      const opacity = Number(body.overlayOpacity);
      config.overlayOpacity = Number.isFinite(opacity) ? Math.max(0, Math.min(85, Math.round(opacity))) : 55;
    }
    await db.run("UPDATE users SET dashboard_background = ? WHERE id = ?", JSON.stringify(config), user.id);
    await logActivity(
      user,
      "UPDATE_DASHBOARD_BG",
      "Tampilan",
      `Mengubah background dashboard pribadi ke mode ${mode}.`
    );
    res.json({ dashboardBackground: config });
  })
);
app.get(
  "/api/meta",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user;
    const classSql = user.role === "bendahara_spp_1" ? "SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id WHERE c.campus = 1 ORDER BY c.name ASC" : user.role === "bendahara_spp_2" ? "SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id WHERE c.campus = 2 ORDER BY c.name ASC" : "SELECT c.id, c.name, c.grade_level as gradeLevel, c.major_id as majorId, m.code as majorCode, m.name as majorName, c.campus, c.academic_year_id as academicYearId FROM classes c JOIN majors m ON m.id = c.major_id ORDER BY c.campus ASC, c.name ASC";
    const [academicYears, majors, classes, schoolProfile] = await Promise.all([
      db.all("SELECT id, name, is_active as isActive FROM academic_years ORDER BY id DESC"),
      db.all("SELECT id, code, name FROM majors ORDER BY name ASC"),
      db.all(classSql),
      getSchoolProfile()
    ]);
    res.json({
      academicYears,
      majors,
      classes,
      schoolProfile
    });
  })
);
app.get(
  "/api/dashboard",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user;
    const defaultScope = user.role === "super_admin" || user.effectivePermissions.includes("module_reports") ? "terpadu" : user.role === "bendahara_ppdb" ? "ppdb" : user.role === "bendahara_spp_1" ? "spp_1" : user.role === "bendahara_spp_2" ? "spp_2" : "pengembangan";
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
    if (user.role === "bendahara_spp_1") {
      billPaymentsSql += " WHERE s.campus = 1 AND b.bill_type = 'spp'";
      recentPaymentsSql += " WHERE 1=0";
    } else if (user.role === "bendahara_spp_2") {
      billPaymentsSql += " WHERE s.campus = 2 AND b.bill_type = 'spp'";
      recentPaymentsSql += " WHERE 1=0";
    } else if (user.role === "bendahara_ppdb" && !user.effectivePermissions.includes("module_pengembangan")) {
      billPaymentsSql += " WHERE 1=0";
    } else if (user.role === "bendahara_pengembangan") {
      billPaymentsSql += " WHERE b.bill_type = 'pengembangan'";
      recentPaymentsSql += " WHERE 1=0";
    }
    const [report, recentPayments] = await Promise.all([
      queryIntegratedReport({ scope: defaultScope }, user),
      db.all(
        `SELECT * FROM (
           ${recentPaymentsSql}
           UNION ALL
           ${billPaymentsSql}
         ) ORDER BY paymentDate DESC LIMIT 10`
      )
    ]);
    res.json({
      totals: report.totals,
      classRecap: report.classRecap,
      recentPayments
    });
  })
);
app.get(
  "/api/admin/users",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (_req, res) => {
    const [rows, perms] = await Promise.all([
      db.all(
        `SELECT id, username, name, email, role, assigned_campus, nip_niy, is_active, created_at
         FROM users ORDER BY id ASC`
      ),
      db.all(
        "SELECT user_id, permission_key FROM user_permissions"
      )
    ]);
    const permMap = /* @__PURE__ */ new Map();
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
        createdAt: r.created_at
      };
    });
    res.json({ users });
  })
);
app.post(
  "/api/admin/users",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (req, res) => {
    const { username, name, email, password, role, assignedCampus, nipNiy } = req.body || {};
    if (!username || !name || !email || !password || !role) {
      res.status(400).json({ error: "Username, nama, email, password, dan role wajib diisi." });
      return;
    }
    const validRoles = [
      "super_admin",
      "bendahara_ppdb",
      "bendahara_spp_1",
      "bendahara_spp_2",
      "bendahara_pengembangan"
    ];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: "Role tidak valid." });
      return;
    }
    const campusVal = role === "bendahara_spp_1" ? 1 : role === "bendahara_spp_2" ? 2 : assignedCampus === 1 || assignedCampus === 2 ? assignedCampus : null;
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
        String(nipNiy || "-").trim()
      );
      await logActivity(req.user, "CREATE_USER", "Admin RBAC", `Menambahkan akun ${username} (${role}).`);
      res.status(201).json({ id: result.lastInsertRowid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("UNIQUE")) {
        res.status(409).json({ error: "Username atau email sudah digunakan." });
        return;
      }
      res.status(500).json({ error: "Gagal menyimpan akun pengguna." });
    }
  })
);
app.put(
  "/api/admin/users/:id",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID user tidak valid." });
      return;
    }
    const existing = await db.get(
      "SELECT id, username, name, email, role, assigned_campus, nip_niy, is_active FROM users WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "User tidak ditemukan." });
      return;
    }
    const { username, name, email, role, assignedCampus, nipNiy, isActive, password } = req.body || {};
    const nextUsername = username !== void 0 ? String(username).trim() : existing.username;
    const nextName = name !== void 0 ? String(name).trim() : existing.name;
    const nextEmail = email !== void 0 ? String(email).trim() : existing.email;
    const nextRole = role !== void 0 ? role : existing.role;
    if (!nextUsername || nextUsername.length < 3 || !nextName || !nextEmail) {
      res.status(400).json({ error: "Username (min. 3 karakter), nama, dan email wajib diisi." });
      return;
    }
    const validRoles = [
      "super_admin",
      "bendahara_ppdb",
      "bendahara_spp_1",
      "bendahara_spp_2",
      "bendahara_pengembangan"
    ];
    if (!validRoles.includes(nextRole)) {
      res.status(400).json({ error: "Role tidak valid." });
      return;
    }
    if (password !== void 0 && String(password).length > 0 && String(password).length < 6) {
      res.status(400).json({ error: "Kata sandi baru minimal 6 karakter." });
      return;
    }
    const campusVal = nextRole === "bendahara_spp_1" ? 1 : nextRole === "bendahara_spp_2" ? 2 : assignedCampus === 1 || assignedCampus === 2 ? assignedCampus : null;
    try {
      await db.run(
        `UPDATE users SET username = ?, name = ?, email = ?, role = ?, assigned_campus = ?, nip_niy = ?, is_active = ?
         WHERE id = ?`,
        nextUsername,
        nextName,
        nextEmail,
        nextRole,
        campusVal,
        String(nipNiy !== void 0 ? nipNiy : existing.nip_niy || "-").trim() || "-",
        isActive === false ? 0 : 1,
        id
      );
      if (password && String(password).length >= 6) {
        await db.run(
          "UPDATE users SET password_hash = ? WHERE id = ?",
          hashPassword(String(password)),
          id
        );
      }
      await logActivity(
        req.user,
        "UPDATE_USER",
        "Admin RBAC",
        `Memperbarui akun @${nextUsername} (${nextName}).`
      );
      res.json({ ok: true, user: await loadUserById(id) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("UNIQUE")) {
        res.status(409).json({ error: "Username atau email sudah digunakan akun lain." });
        return;
      }
      res.status(500).json({ error: "Gagal memperbarui akun pengguna." });
    }
  })
);
app.put(
  "/api/admin/users/:id/reset-password",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID user tidak valid." });
      return;
    }
    const newPassword = String(req.body?.newPassword || "");
    if (newPassword.length < 6) {
      res.status(400).json({ error: "Kata sandi baru minimal 6 karakter." });
      return;
    }
    const existing = await db.get(
      "SELECT id, username, name FROM users WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "User tidak ditemukan." });
      return;
    }
    await db.run("UPDATE users SET password_hash = ? WHERE id = ?", hashPassword(newPassword), id);
    await logActivity(
      req.user,
      "RESET_PASSWORD",
      "Admin RBAC",
      `Mereset kata sandi akun @${existing.username} (${existing.name}).`
    );
    res.json({ ok: true });
  })
);
app.put(
  "/api/admin/users/:id/permissions",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID user tidak valid." });
      return;
    }
    const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const validPerms = /* @__PURE__ */ new Set([
      "module_ppdb",
      "module_spp_campus_1",
      "module_spp_campus_2",
      "module_pengembangan",
      "module_import",
      "module_reports",
      "module_master_data",
      "module_user_rbac"
    ]);
    const cleanPerms = permissions.filter((p) => validPerms.has(p));
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM user_permissions WHERE user_id = ?", id);
      for (const p of cleanPerms) {
        await tx.run(
          "INSERT INTO user_permissions (user_id, permission_key, granted_by) VALUES (?, ?, ?)",
          id,
          p,
          req.user.id
        );
      }
    });
    await logActivity(
      req.user,
      "UPDATE_PERMISSIONS",
      "Admin RBAC",
      `Mengubah delegasi hak akses dinamis untuk user ID ${id}: ${cleanPerms.join(", ") || "Default Role"}.`
    );
    res.json({ ok: true, user: await loadUserById(id) });
  })
);
app.delete(
  "/api/admin/users/:id",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID user tidak valid." });
      return;
    }
    if (id === req.user.id) {
      res.status(400).json({ error: "Tidak dapat menghapus akun yang sedang aktif digunakan." });
      return;
    }
    await db.run("DELETE FROM users WHERE id = ?", id);
    await logActivity(req.user, "DELETE_USER", "Admin RBAC", `Menghapus akun ID ${id}.`);
    res.json({ ok: true });
  })
);
app.get(
  "/api/admin/school-profile",
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json({ profile: await getSchoolProfile() });
  })
);
app.put(
  "/api/admin/school-profile",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const p = req.body || {};
    const existing = await getSchoolProfile();
    const resolveNullableImage = (incoming, current) => {
      if (incoming === null) return null;
      if (typeof incoming === "string") {
        const trimmed = incoming.trim();
        return trimmed ? trimmed : null;
      }
      return current;
    };
    const nextLogo = resolveNullableImage(p.logoData, existing.logoData);
    const nextHmSig = resolveNullableImage(p.headmasterSignatureData, existing.headmasterSignatureData);
    const nextTrSig = resolveNullableImage(p.treasurerSignatureData, existing.treasurerSignatureData);
    const nextStamp = resolveNullableImage(p.stampData, existing.stampData);
    const nextLayout = p.signatureLayout !== void 0 ? normalizeSignatureLayout(p.signatureLayout) : normalizeSignatureLayout(existing.signatureLayout);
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
      req.user,
      "UPDATE_SCHOOL_PROFILE",
      "Master Data",
      "Memperbarui profil sekolah, kop surat, gambar TTD/stempel, dan tata letak tanda tangan."
    );
    res.json({ profile: await getSchoolProfile() });
  })
);
app.get(
  "/api/admin/students",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user;
    const campusFilter = parsePositiveInt(req.query.campus);
    const classFilter = parsePositiveInt(req.query.classId);
    const search = String(req.query.q || "").trim().toLowerCase();
    const where = ["1=1"];
    const params = [];
    if (user.role === "bendahara_spp_1") {
      where.push("s.campus = 1");
    } else if (user.role === "bendahara_spp_2") {
      where.push("s.campus = 2");
    } else if (campusFilter === 1 || campusFilter === 2) {
      where.push("s.campus = ?");
      params.push(campusFilter);
    }
    if (classFilter) {
      where.push("s.class_id = ?");
      params.push(classFilter);
    }
    if (search) {
      where.push("(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR s.nis LIKE ?)");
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
       WHERE ${where.join(" AND ")}
       ORDER BY s.campus ASC, c.name ASC, s.full_name ASC`,
      ...params
    );
    res.json({ students });
  })
);
app.get(
  "/api/admin/students/export",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (_req, res) => {
    const buf = await exportStudentsBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Data_Siswa_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.xlsx"`
    );
    res.send(buf);
  })
);
app.post(
  "/api/admin/students",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!b.nisn || !b.fullName || !b.classId || !b.majorId || !b.academicYearId) {
      res.status(400).json({ error: "Data siswa wajib dilengkapi (NISN, Nama, Kelas, Jurusan, Tahun Ajaran)." });
      return;
    }
    const cls = await db.get(
      "SELECT campus FROM classes WHERE id = ?",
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
        b.gender === "P" ? "P" : "L",
        campus,
        Number(b.classId),
        Number(b.majorId),
        Number(b.academicYearId),
        String(b.parentName || "-").trim(),
        String(b.parentPhone || "-").trim(),
        b.isPpdbNew ? 1 : 0
      );
      await logActivity(req.user, "CREATE_STUDENT", "Master Data", `Menambahkan siswa ${b.fullName} (NISN: ${b.nisn}).`);
      res.status(201).json({ id: result.lastInsertRowid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("UNIQUE")) {
        res.status(409).json({ error: "NISN sudah terdaftar." });
        return;
      }
      res.status(500).json({ error: "Gagal menambahkan data siswa." });
    }
  })
);
app.put(
  "/api/admin/students/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID siswa tidak valid." });
      return;
    }
    const existing = await db.get("SELECT id, class_id, major_id, academic_year_id, campus FROM students WHERE id = ?", id);
    if (!existing) {
      res.status(404).json({ error: "Data siswa tidak ditemukan." });
      return;
    }
    const b = req.body || {};
    const nisn = String(b.nisn || "").trim();
    const fullName = String(b.fullName || "").trim();
    const classId = parsePositiveInt(b.classId) || existing.class_id;
    if (!nisn || !fullName) {
      res.status(400).json({ error: "NISN dan Nama Lengkap siswa wajib diisi." });
      return;
    }
    const cls = await db.get("SELECT id, major_id, campus, academic_year_id FROM classes WHERE id = ?", classId);
    if (!cls) {
      res.status(400).json({ error: "Kelas yang dipilih tidak ditemukan." });
      return;
    }
    const majorId = parsePositiveInt(b.majorId) || cls.major_id || existing.major_id;
    const academicYearId = parsePositiveInt(b.academicYearId) || cls.academic_year_id || existing.academic_year_id;
    const campus = b.campus === 1 || b.campus === 2 ? b.campus : cls.campus;
    const statusVal = b.status === "lulus" || b.status === "pindah" || b.status === "aktif" ? b.status : "aktif";
    try {
      await db.run(
        `UPDATE students SET nisn = ?, nis = ?, full_name = ?, gender = ?, campus = ?,
         class_id = ?, major_id = ?, academic_year_id = ?, parent_name = ?, parent_phone = ?,
         is_ppdb_new = ?, status = ? WHERE id = ?`,
        nisn,
        String(b.nis || nisn.slice(-6)).trim(),
        fullName,
        b.gender === "P" ? "P" : "L",
        campus,
        classId,
        majorId,
        academicYearId,
        String(b.parentName || "-").trim(),
        String(b.parentPhone || "-").trim(),
        b.isPpdbNew ? 1 : 0,
        statusVal,
        id
      );
      await logActivity(req.user, "UPDATE_STUDENT", "Master Data", `Memperbarui siswa ${fullName} (NISN: ${nisn}).`);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("UNIQUE")) {
        res.status(409).json({ error: "NISN sudah digunakan siswa lain." });
        return;
      }
      res.status(500).json({ error: "Gagal memperbarui data siswa." });
    }
  })
);
app.delete(
  "/api/admin/students/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID siswa tidak valid." });
      return;
    }
    await db.run("DELETE FROM students WHERE id = ?", id);
    await logActivity(req.user, "DELETE_STUDENT", "Master Data", `Menghapus siswa ID ${id}.`);
    res.json({ ok: true });
  })
);
app.post(
  "/api/admin/majors",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!code || !name) {
      res.status(400).json({ error: "Kode dan nama jurusan wajib diisi." });
      return;
    }
    try {
      const r = await db.run("INSERT INTO majors (code, name) VALUES (?, ?)", code, name);
      await logActivity(req.user, "CREATE_MAJOR", "Master Data", `Menambahkan jurusan ${code} - ${name}.`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: "Kode jurusan sudah ada." });
    }
  })
);
app.put(
  "/api/admin/majors/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID jurusan tidak valid." });
      return;
    }
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!code || !name) {
      res.status(400).json({ error: "Kode dan nama jurusan wajib diisi." });
      return;
    }
    const existing = await db.get("SELECT id FROM majors WHERE id = ?", id);
    if (!existing) {
      res.status(404).json({ error: "Jurusan tidak ditemukan." });
      return;
    }
    try {
      await db.run("UPDATE majors SET code = ?, name = ? WHERE id = ?", code, name, id);
      await logActivity(req.user, "UPDATE_MAJOR", "Master Data", `Memperbarui jurusan ID ${id}: ${code} - ${name}.`);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: "Kode jurusan sudah digunakan jurusan lain." });
    }
  })
);
app.delete(
  "/api/admin/majors/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID jurusan tidak valid." });
      return;
    }
    const [classRefRow, studentRefRow] = await Promise.all([
      db.get("SELECT COUNT(*) as c FROM classes WHERE major_id = ?", id),
      db.get("SELECT COUNT(*) as c FROM students WHERE major_id = ?", id)
    ]);
    const classRef = classRefRow?.c || 0;
    const studentRef = studentRefRow?.c || 0;
    if (classRef > 0 || studentRef > 0) {
      res.status(409).json({
        error: `Jurusan tidak dapat dihapus karena masih digunakan oleh ${classRef} kelas dan ${studentRef} siswa.`
      });
      return;
    }
    await db.run("DELETE FROM majors WHERE id = ?", id);
    await logActivity(req.user, "DELETE_MAJOR", "Master Data", `Menghapus jurusan ID ${id}.`);
    res.json({ ok: true });
  })
);
app.post(
  "/api/admin/classes",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const { name, gradeLevel, majorId, campus, academicYearId } = req.body || {};
    if (!name || !gradeLevel || !majorId || !academicYearId) {
      res.status(400).json({ error: "Nama kelas, tingkat, jurusan, dan tahun ajaran wajib diisi." });
      return;
    }
    try {
      const r = await db.run(
        "INSERT INTO classes (name, grade_level, major_id, campus, academic_year_id) VALUES (?, ?, ?, ?, ?)",
        String(name).trim(),
        String(gradeLevel).trim(),
        Number(majorId),
        campus === 2 ? 2 : 1,
        Number(academicYearId)
      );
      await logActivity(req.user, "CREATE_CLASS", "Master Data", `Menambahkan kelas ${name} (Kampus ${campus === 2 ? 2 : 1}).`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: "Kelas tersebut sudah terdaftar pada tahun ajaran ini." });
    }
  })
);
app.put(
  "/api/admin/classes/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID kelas tidak valid." });
      return;
    }
    const existing = await db.get(
      "SELECT id, academic_year_id FROM classes WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "Kelas tidak ditemukan." });
      return;
    }
    const name = String(req.body?.name || "").trim();
    const gradeLevel = String(req.body?.gradeLevel || name.split(" ")[0] || "").trim();
    const majorId = parsePositiveInt(req.body?.majorId);
    const campusVal = req.body?.campus === 2 ? 2 : 1;
    const academicYearId = parsePositiveInt(req.body?.academicYearId) || existing.academic_year_id;
    if (!name || !gradeLevel || !majorId) {
      res.status(400).json({ error: "Nama kelas, tingkat, dan jurusan wajib diisi." });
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
          "UPDATE students SET campus = ?, major_id = ? WHERE class_id = ?",
          campusVal,
          majorId,
          id
        );
      });
      await logActivity(
        req.user,
        "UPDATE_CLASS",
        "Master Data",
        `Memperbarui kelas ID ${id}: ${name} (Kampus ${campusVal}).`
      );
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: "Nama kelas tersebut sudah terdaftar pada tahun ajaran ini." });
    }
  })
);
app.delete(
  "/api/admin/classes/:id",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID kelas tidak valid." });
      return;
    }
    const existing = await db.get(
      "SELECT id, name FROM classes WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "Kelas tidak ditemukan." });
      return;
    }
    const studentCountRow = await db.get(
      "SELECT COUNT(*) as c FROM students WHERE class_id = ?",
      id
    );
    const studentCount = studentCountRow?.c || 0;
    if (studentCount > 0) {
      res.status(409).json({
        error: `Kelas ${existing.name} tidak dapat dihapus karena masih memiliki ${studentCount} siswa terdaftar. Pindahkan atau hapus siswa di kelas ini terlebih dahulu.`
      });
      return;
    }
    await db.run("DELETE FROM classes WHERE id = ?", id);
    await logActivity(req.user, "DELETE_CLASS", "Master Data", `Menghapus kelas ${existing.name} (ID ${id}).`);
    res.json({ ok: true });
  })
);
app.post(
  "/api/admin/academic-years",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const isActive = Boolean(req.body?.isActive);
    if (!name) {
      res.status(400).json({ error: "Nama tahun ajaran wajib diisi (misal 2027/2028)." });
      return;
    }
    try {
      const id = await db.transaction(async (tx) => {
        if (isActive) {
          await tx.run("UPDATE academic_years SET is_active = 0");
        }
        const inserted = await tx.run(
          "INSERT INTO academic_years (name, is_active) VALUES (?, ?)",
          name,
          isActive ? 1 : 0
        );
        return inserted.lastInsertRowid;
      });
      await logActivity(req.user, "CREATE_ACADEMIC_YEAR", "Master Data", `Menambahkan tahun ajaran ${name}.`);
      res.status(201).json({ id });
    } catch {
      res.status(409).json({ error: "Tahun ajaran sudah terdaftar." });
    }
  })
);
app.put(
  "/api/admin/academic-years/:id/activate",
  requireAuth,
  requirePermission("module_master_data"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID tidak valid." });
      return;
    }
    await db.transaction(async (tx) => {
      await tx.run("UPDATE academic_years SET is_active = 0");
      await tx.run("UPDATE academic_years SET is_active = 1 WHERE id = ?", id);
    });
    res.json({ ok: true });
  })
);
app.get(
  "/api/admin/logs",
  requireAuth,
  requirePermission("module_user_rbac"),
  asyncHandler(async (_req, res) => {
    const logs = await db.all(
      `SELECT id, user_id as userId, user_name as userName, role, action, module, details, created_at as createdAt
       FROM activity_logs ORDER BY id DESC LIMIT 100`
    );
    res.json({ logs });
  })
);
app.get("/api/admin/schema", requireAuth, requirePermission("module_user_rbac"), (_req, res) => {
  res.json({ sql: SCHEMA_SQL });
});
app.get(
  "/api/admin/bills",
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const billType = String(req.query.billType || "").trim();
    const campus = parsePositiveInt(req.query.campus);
    const status = String(req.query.status || "").trim();
    const q = String(req.query.q || "").trim().toLowerCase();
    const billWhere = ["1=1"];
    const billParams = [];
    if (billType === "spp" || billType === "pengembangan") {
      billWhere.push("b.bill_type = ?");
      billParams.push(billType);
    }
    if (campus === 1 || campus === 2) {
      billWhere.push("s.campus = ?");
      billParams.push(campus);
    }
    if (status) {
      billWhere.push("b.status = ?");
      billParams.push(status);
    }
    if (q) {
      billWhere.push("(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR LOWER(b.title) LIKE ?)");
      billParams.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const ppdbWhere = ["1=1"];
    const ppdbParams = [];
    if (campus === 1 || campus === 2) {
      ppdbWhere.push("s.campus = ?");
      ppdbParams.push(campus);
    }
    if (status) {
      ppdbWhere.push("o.status = ?");
      ppdbParams.push(status);
    }
    if (q) {
      ppdbWhere.push("(LOWER(s.full_name) LIKE ? OR s.nisn LIKE ? OR LOWER(o.scholarship_name) LIKE ?)");
      ppdbParams.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const [billRows, ppdbRows] = await Promise.all([
      db.all(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${billWhere.join(" AND ")}
         ORDER BY b.id DESC`,
        ...billParams
      ),
      db.all(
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
         WHERE ${ppdbWhere.join(" AND ")}
         ORDER BY o.id DESC`,
        ...ppdbParams
      )
    ]);
    const bills = billRows.map((r) => ({
      ...r,
      remainingAmount: Math.max(0, Number(r.amount) - Number(r.paidAmount))
    }));
    const ppdbOrders = ppdbRows.map((o) => ({
      ...o,
      remainingAmount: Math.max(0, Number(o.netBillAmount) - Number(o.paidAmount))
    }));
    res.json({ bills, ppdbOrders });
  })
);
app.put(
  "/api/admin/bills/:id",
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const billId = parsePositiveInt(req.params.id);
    if (!billId) {
      res.status(400).json({ error: "ID tagihan tidak valid." });
      return;
    }
    const existing = await db.get(
      `SELECT b.id, b.title, b.amount, b.paid_amount, b.bill_type, b.billing_month, b.billing_year, b.due_date,
              s.full_name
       FROM bills b
       JOIN students s ON s.id = b.student_id
       WHERE b.id = ?`,
      billId
    );
    if (!existing) {
      res.status(404).json({ error: "Tagihan siswa tidak ditemukan." });
      return;
    }
    const b = req.body || {};
    const title = String(b.title ?? existing.title).trim();
    const amount = Math.round(Number(b.amount ?? existing.amount));
    const billType = b.billType === "spp" || b.billType === "pengembangan" ? b.billType : existing.bill_type;
    const billingYear = parsePositiveInt(b.billingYear) || existing.billing_year;
    const billingMonth = billType === "spp" ? parsePositiveInt(b.billingMonth) || existing.billing_month || 1 : b.billingMonth === null || b.billingMonth === "" ? null : parsePositiveInt(b.billingMonth);
    const dueDate = String(b.dueDate ?? existing.due_date).trim() || existing.due_date;
    if (!title) {
      res.status(400).json({ error: "Judul tagihan wajib diisi." });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "Nominal tagihan harus lebih dari 0." });
      return;
    }
    if (amount < existing.paid_amount) {
      res.status(400).json({
        error: `Nominal tagihan tidak boleh lebih kecil dari jumlah yang sudah dibayar (Rp ${existing.paid_amount}).`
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
      req.user,
      "ADMIN_UPDATE_BILL",
      "Admin Tagihan",
      `Memperbarui tagihan ${existing.full_name}: "${title}" (Rp ${amount}).`
    );
    res.json({ ok: true, status: nextStatus });
  })
);
app.delete(
  "/api/admin/bills/:id",
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const billId = parsePositiveInt(req.params.id);
    if (!billId) {
      res.status(400).json({ error: "ID tagihan tidak valid." });
      return;
    }
    const existing = await db.get(
      `SELECT b.id, b.title, b.amount, b.bill_type, s.full_name
       FROM bills b
       JOIN students s ON s.id = b.student_id
       WHERE b.id = ?`,
      billId
    );
    if (!existing) {
      res.status(404).json({ error: "Tagihan siswa tidak ditemukan." });
      return;
    }
    await db.run("DELETE FROM bills WHERE id = ?", billId);
    await logActivity(
      req.user,
      "ADMIN_DELETE_BILL",
      "Admin Tagihan",
      `Menghapus tagihan ${existing.bill_type.toUpperCase()} "${existing.title}" milik ${existing.full_name} (Rp ${existing.amount}).`
    );
    res.json({ ok: true });
  })
);
app.put(
  "/api/admin/ppdb-orders/:id",
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: "ID tagihan PPDB tidak valid." });
      return;
    }
    const existing = await db.get(
      `SELECT o.id, o.total_uniform_amount, o.paid_amount, o.scholarship_name, o.scholarship_amount, o.notes,
              s.full_name
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       WHERE o.id = ?`,
      orderId
    );
    if (!existing) {
      res.status(404).json({ error: "Tagihan PPDB tidak ditemukan." });
      return;
    }
    const scholarshipName = String(req.body?.scholarshipName ?? existing.scholarship_name).trim();
    const rawScholarship = Math.max(0, Math.round(Number(req.body?.scholarshipAmount ?? existing.scholarship_amount)));
    const notes = String(req.body?.notes ?? existing.notes).trim();
    const appliedScholarship = Math.min(existing.total_uniform_amount, rawScholarship);
    const netBillAmount = Math.max(0, existing.total_uniform_amount - appliedScholarship);
    if (netBillAmount < existing.paid_amount) {
      res.status(400).json({
        error: `Tagihan netto setelah beasiswa (Rp ${netBillAmount}) tidak boleh kurang dari nominal terbayar (Rp ${existing.paid_amount}).`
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
      req.user,
      "ADMIN_UPDATE_PPDB_ORDER",
      "Admin Tagihan",
      `Memperbarui tagihan PPDB ${existing.full_name} (netto Rp ${netBillAmount}).`
    );
    res.json({ ok: true, status });
  })
);
app.delete(
  "/api/admin/ppdb-orders/:id",
  requireAuth,
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: "ID tagihan PPDB tidak valid." });
      return;
    }
    const existing = await db.get(
      `SELECT o.id, o.net_bill_amount, s.full_name
       FROM ppdb_orders o
       JOIN students s ON s.id = o.student_id
       WHERE o.id = ?`,
      orderId
    );
    if (!existing) {
      res.status(404).json({ error: "Tagihan PPDB tidak ditemukan." });
      return;
    }
    await db.run("DELETE FROM ppdb_orders WHERE id = ?", orderId);
    await logActivity(
      req.user,
      "ADMIN_DELETE_PPDB_ORDER",
      "Admin Tagihan",
      `Menghapus tagihan seragam PPDB milik ${existing.full_name} (Rp ${existing.net_bill_amount}).`
    );
    res.json({ ok: true });
  })
);
app.get(
  "/api/ppdb/uniforms",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (_req, res) => {
    const rows = await db.all("SELECT id, name, unit_price, available_sizes, is_active FROM uniform_items ORDER BY id ASC");
    const uniforms = rows.map((r) => ({
      id: r.id,
      name: r.name,
      unitPrice: r.unit_price,
      availableSizes: JSON.parse(r.available_sizes || '["S","M","L","XL"]'),
      isActive: r.is_active === 1
    }));
    res.json({ uniforms });
  })
);
app.get("/api/ppdb/uniforms/template", requireAuth, requirePermission("module_ppdb"), (_req, res) => {
  const buf = buildUniformCatalogTemplateBuffer();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="Template_Katalog_Seragam.xlsx"');
  res.send(buf);
});
app.get(
  "/api/ppdb/uniforms/export",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (_req, res) => {
    const buf = await exportUniformCatalogBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="Katalog_Seragam_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  })
);
app.post(
  "/api/ppdb/uniforms/import",
  requireAuth,
  requirePermission("module_ppdb"),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Silakan pilih file Excel (.xlsx) untuk diunggah." });
      return;
    }
    const result = await importUniformCatalogFromBuffer(req.file.buffer, req.user);
    res.status(result.ok ? 200 : 422).json(result);
  })
);
app.post(
  "/api/ppdb/uniforms",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const unitPrice = Math.max(0, Math.round(Number(req.body?.unitPrice) || 0));
    const sizes = Array.isArray(req.body?.availableSizes) ? req.body.availableSizes : ["S", "M", "L", "XL", "XXL"];
    if (!name || unitPrice <= 0) {
      res.status(400).json({ error: "Nama item seragam dan harga satuan valid wajib diisi." });
      return;
    }
    try {
      const r = await db.run(
        "INSERT INTO uniform_items (name, unit_price, available_sizes) VALUES (?, ?, ?)",
        name,
        unitPrice,
        JSON.stringify(sizes)
      );
      await logActivity(req.user, "CREATE_UNIFORM", "PPDB", `Menambahkan item seragam ${name}.`);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      res.status(409).json({ error: "Nama seragam sudah ada." });
    }
  })
);
app.put(
  "/api/ppdb/uniforms/:id",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID seragam tidak valid." });
      return;
    }
    const existing = await db.get(
      "SELECT id, available_sizes FROM uniform_items WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "Item seragam tidak ditemukan." });
      return;
    }
    const name = String(req.body?.name || "").trim();
    const unitPrice = Math.max(0, Math.round(Number(req.body?.unitPrice) || 0));
    if (!name || unitPrice <= 0) {
      res.status(400).json({ error: "Nama item seragam dan harga satuan valid wajib diisi." });
      return;
    }
    let availableSizesJson = existing.available_sizes;
    if (Array.isArray(req.body?.availableSizes)) {
      const cleaned = req.body.availableSizes.map((s) => String(s).trim()).filter((s) => s.length > 0);
      if (cleaned.length > 0) {
        availableSizesJson = JSON.stringify(cleaned);
      }
    }
    try {
      await db.run(
        "UPDATE uniform_items SET name = ?, unit_price = ?, available_sizes = ? WHERE id = ?",
        name,
        unitPrice,
        availableSizesJson,
        id
      );
      await logActivity(req.user, "UPDATE_UNIFORM", "PPDB", `Mengubah item seragam ${name}.`);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: "Nama item seragam sudah digunakan." });
    }
  })
);
app.delete(
  "/api/ppdb/uniforms/:id",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID seragam tidak valid." });
      return;
    }
    const existing = await db.get(
      "SELECT id, name FROM uniform_items WHERE id = ?",
      id
    );
    if (!existing) {
      res.status(404).json({ error: "Item seragam tidak ditemukan." });
      return;
    }
    const usage = await db.get(
      "SELECT COUNT(*) as c FROM ppdb_order_items WHERE uniform_item_id = ?",
      id
    );
    if ((usage?.c || 0) > 0) {
      res.status(409).json({
        error: `Item "${existing.name}" sudah dipakai pada ${usage?.c} rincian pesanan siswa dan tidak dapat dihapus. Silakan edit nama atau harganya.`
      });
      return;
    }
    await db.run("DELETE FROM uniform_items WHERE id = ?", id);
    await logActivity(req.user, "DELETE_UNIFORM", "PPDB", `Menghapus item seragam ${existing.name}.`);
    res.json({ ok: true });
  })
);
app.get(
  "/api/ppdb/orders/template",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (_req, res) => {
    const buf = await buildPpdbOrderTemplateBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="Template_Pesanan_Seragam.xlsx"');
    res.send(buf);
  })
);
app.get(
  "/api/ppdb/orders/export",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (_req, res) => {
    const buf = await exportPpdbOrdersBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="Pesanan_Seragam_PPDB_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  })
);
app.post(
  "/api/ppdb/orders/import",
  requireAuth,
  requirePermission("module_ppdb"),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Silakan pilih file Excel (.xlsx) untuk diunggah." });
      return;
    }
    const result = await importPpdbOrdersFromBuffer(req.file.buffer, req.user);
    res.status(result.ok ? 200 : 422).json(result);
  })
);
app.get(
  "/api/ppdb/orders",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (_req, res) => {
    const [orders, allItems, allPayments] = await Promise.all([
      db.all(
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
      db.all(
        `SELECT i.order_id as orderId, i.uniform_item_id as uniformItemId, u.name as uniformName, i.size,
                i.quantity, i.unit_price as unitPrice, i.subtotal
         FROM ppdb_order_items i
         JOIN uniform_items u ON u.id = i.uniform_item_id`
      ),
      db.all(
        `SELECT p.order_id as orderId, p.id, p.amount, p.payment_date as paymentDate, p.payment_method as paymentMethod,
                p.receipt_no as receiptNo, COALESCE(u.name, 'Bendahara') as recordedByName, p.notes
         FROM ppdb_payments p
         LEFT JOIN users u ON u.id = p.recorded_by
         ORDER BY p.id DESC`
      )
    ]);
    const itemsByOrder = /* @__PURE__ */ new Map();
    for (const item of allItems) {
      const orderId = Number(item.orderId);
      const { orderId: _omit, ...rest } = item;
      const list = itemsByOrder.get(orderId) || [];
      list.push(rest);
      itemsByOrder.set(orderId, list);
    }
    const paymentsByOrder = /* @__PURE__ */ new Map();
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
        payments: paymentsByOrder.get(orderId) || []
      };
    });
    res.json({ orders: enriched });
  })
);
app.post(
  "/api/ppdb/orders",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (req, res) => {
    const { studentId, items, scholarshipName, scholarshipAmount, notes } = req.body || {};
    const sId = parsePositiveInt(studentId);
    if (!sId || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: "Pilih siswa dan minimal 1 item seragam." });
      return;
    }
    const [student, uniformRows] = await Promise.all([
      db.get(
        "SELECT id, full_name, academic_year_id FROM students WHERE id = ?",
        sId
      ),
      db.all(
        "SELECT id, name, unit_price FROM uniform_items"
      )
    ]);
    if (!student) {
      res.status(404).json({ error: "Siswa tidak ditemukan." });
      return;
    }
    const uniformById = new Map(
      uniformRows.map((u) => [u.id, u])
    );
    const resolvedItems = [];
    for (const raw of items) {
      const uId = parsePositiveInt(raw.uniformItemId);
      const qty = Math.max(1, Math.floor(Number(raw.quantity) || 1));
      const size = String(raw.size || "L").trim();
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
        unitPrice: uRow.unit_price
      });
    }
    if (resolvedItems.length === 0) {
      res.status(400).json({ error: "Daftar seragam tidak valid." });
      return;
    }
    const totals = calculatePpdbTotals(resolvedItems, Number(scholarshipAmount) || 0);
    const orderId = await db.transaction(async (tx) => {
      const existing = await tx.get(
        "SELECT id, paid_amount FROM ppdb_orders WHERE student_id = ? AND academic_year_id = ?",
        student.id,
        student.academic_year_id
      );
      let targetOrderId;
      if (existing) {
        targetOrderId = existing.id;
        const status = computePaymentStatus(totals.netBillAmount, existing.paid_amount);
        await tx.run(
          `UPDATE ppdb_orders SET
             total_uniform_amount = ?, scholarship_name = ?, scholarship_amount = ?,
             net_bill_amount = ?, status = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`,
          totals.totalUniformAmount,
          String(scholarshipName || "").trim(),
          totals.appliedScholarship,
          totals.netBillAmount,
          status,
          String(notes || "").trim(),
          targetOrderId
        );
        await tx.run("DELETE FROM ppdb_order_items WHERE order_id = ?", targetOrderId);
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
          String(scholarshipName || "").trim(),
          totals.appliedScholarship,
          totals.netBillAmount,
          status,
          String(notes || "").trim(),
          req.user.id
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
      await tx.run("UPDATE students SET is_ppdb_new = 1 WHERE id = ?", student.id);
      return targetOrderId;
    });
    await logActivity(
      req.user,
      "SAVE_PPDB_ORDER",
      "PPDB",
      `Menyimpan pesanan seragam & beasiswa untuk ${student.full_name} (Net: Rp ${totals.netBillAmount}).`
    );
    res.status(201).json({ id: orderId });
  })
);
app.post(
  "/api/ppdb/orders/:id/payments",
  requireAuth,
  requirePermission("module_ppdb"),
  asyncHandler(async (req, res) => {
    const orderId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || "Tunai").trim();
    const paymentDate = String(req.body?.paymentDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
    const notes = String(req.body?.notes || "").trim();
    if (!orderId || amount <= 0) {
      res.status(400).json({ error: "Nominal pembayaran PPDB harus lebih dari 0." });
      return;
    }
    const order = await db.get(
      "SELECT id, net_bill_amount, paid_amount FROM ppdb_orders WHERE id = ?",
      orderId
    );
    if (!order) {
      res.status(404).json({ error: "Order PPDB tidak ditemukan." });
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
        req.user.id,
        notes
      );
      await tx.run(
        `UPDATE ppdb_orders SET paid_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
        newPaid,
        newStatus,
        orderId
      );
    });
    await logActivity(req.user, "PAY_PPDB", "PPDB", `Pembayaran PPDB Order #${orderId} sebesar Rp ${amount} (${receiptNo}).`);
    res.status(201).json({ receiptNo, status: newStatus });
  })
);
app.get(
  "/api/spp/bills",
  requireAuth,
  requirePermission("module_spp_campus_1", "module_spp_campus_2"),
  asyncHandler(async (req, res) => {
    const user = req.user;
    const requestedCampus = parsePositiveInt(req.query.campus);
    let targetCampus = null;
    if (user.role === "bendahara_spp_1") {
      if (requestedCampus === 2) {
        res.status(403).json({ error: "Akses ditolak: Bendahara SPP Kampus 1 tidak dapat melihat data Kampus 2." });
        return;
      }
      targetCampus = 1;
    } else if (user.role === "bendahara_spp_2") {
      if (requestedCampus === 1) {
        res.status(403).json({ error: "Akses ditolak: Bendahara SPP Kampus 2 tidak dapat melihat data Kampus 1." });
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
    const where = ["b.bill_type = 'spp'"];
    const params = [];
    if (targetCampus) {
      where.push("s.campus = ?");
      params.push(targetCampus);
    }
    const classId = parsePositiveInt(req.query.classId);
    if (classId) {
      where.push("s.class_id = ?");
      params.push(classId);
    }
    const month = parsePositiveInt(req.query.month);
    if (month) {
      where.push("b.billing_month = ?");
      params.push(month);
    }
    const status = String(req.query.status || "").trim();
    if (status) {
      where.push("b.status = ?");
      params.push(status);
    }
    const [rows, paymentRows] = await Promise.all([
      db.all(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${where.join(" AND ")}
         ORDER BY b.billing_year DESC, b.billing_month DESC, s.full_name ASC`,
        ...params
      ),
      db.all(
        `SELECT bp.bill_id as billId, bp.id, bp.amount, bp.payment_date as paymentDate,
                bp.payment_method as paymentMethod, bp.receipt_no as receiptNo,
                COALESCE(u.name, 'Bendahara') as recordedByName, bp.notes
         FROM bill_payments bp
         JOIN bills b ON b.id = bp.bill_id
         LEFT JOIN users u ON u.id = bp.recorded_by
         WHERE b.bill_type = 'spp'
         ORDER BY bp.id DESC`
      )
    ]);
    const paymentsByBill = /* @__PURE__ */ new Map();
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
      payments: paymentsByBill.get(Number(r.id)) || []
    }));
    res.json({ bills });
  })
);
app.post(
  "/api/spp/bills/generate-monthly",
  requireAuth,
  requirePermission("module_spp_campus_1", "module_spp_campus_2"),
  asyncHandler(async (req, res) => {
    const user = req.user;
    const campus = parsePositiveInt(req.body?.campus) || user.assignedCampus || 1;
    const month = parsePositiveInt(req.body?.month);
    const year = parsePositiveInt(req.body?.year);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const classId = parsePositiveInt(req.body?.classId);
    const title = String(req.body?.title || "").trim();
    if (campus !== 1 && campus !== 2) {
      res.status(400).json({ error: "Kampus harus 1 atau 2." });
      return;
    }
    if (!assertCampusAccess(user, campus)) {
      res.status(403).json({
        error: `Akses ditolak: Anda tidak berwenang menerbitkan SPP untuk Kampus ${campus}.`
      });
      return;
    }
    if (!month || month < 1 || month > 12 || !year || amount <= 0 || !title) {
      res.status(400).json({ error: "Bulan, tahun, judul tagihan, dan nominal valid wajib diisi." });
      return;
    }
    const studentWhere = ["status = 'aktif'", "campus = ?"];
    const studentParams = [campus];
    if (classId) {
      studentWhere.push("class_id = ?");
      studentParams.push(classId);
    }
    const targetStudents = await db.all(
      `SELECT id FROM students WHERE ${studentWhere.join(" AND ")}`,
      ...studentParams
    );
    if (targetStudents.length === 0) {
      res.status(404).json({ error: "Tidak ada siswa aktif yang sesuai pada kampus/kelas tersebut." });
      return;
    }
    const dueDate = `${year}-${String(month).padStart(2, "0")}-20`;
    const createdCount = await db.transaction(async (tx) => {
      const existingRows = await tx.all(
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
      "GENERATE_SPP_MONTHLY",
      `SPP Kampus ${campus}`,
      `Menerbitkan ${createdCount} tagihan ${title} untuk Kampus ${campus}.`
    );
    res.status(201).json({ createdCount });
  })
);
app.post(
  "/api/spp/bills/:id/payments",
  requireAuth,
  requirePermission("module_spp_campus_1", "module_spp_campus_2"),
  asyncHandler(async (req, res) => {
    const user = req.user;
    const billId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || "Tunai").trim();
    const paymentDate = String(req.body?.paymentDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
    const notes = String(req.body?.notes || "").trim();
    if (!billId || amount <= 0) {
      res.status(400).json({ error: "Nominal pembayaran SPP harus lebih dari 0." });
      return;
    }
    const bill = await db.get(
      `SELECT b.id, b.bill_type, b.amount, b.paid_amount, s.campus, s.full_name
       FROM bills b JOIN students s ON s.id = b.student_id WHERE b.id = ?`,
      billId
    );
    if (!bill || bill.bill_type !== "spp") {
      res.status(404).json({ error: "Tagihan SPP tidak ditemukan." });
      return;
    }
    if (!assertCampusAccess(user, bill.campus)) {
      res.status(403).json({
        error: `Akses ditolak: Tagihan ini milik siswa Kampus ${bill.campus}.`
      });
      return;
    }
    const remaining = Math.max(0, bill.amount - bill.paid_amount);
    if (amount > remaining) {
      res.status(400).json({ error: `Nominal melebihi sisa tagihan (maksimal Rp ${remaining}).` });
      return;
    }
    const newPaid = bill.paid_amount + amount;
    const newStatus = computePaymentStatus(bill.amount, newPaid);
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
      await tx.run("UPDATE bills SET paid_amount = ?, status = ? WHERE id = ?", newPaid, newStatus, billId);
    });
    await logActivity(
      user,
      "PAY_SPP",
      `SPP Kampus ${bill.campus}`,
      `Pembayaran SPP ${bill.full_name} Rp ${amount} (${receiptNo}).`
    );
    res.status(201).json({ receiptNo, status: newStatus });
  })
);
app.get(
  "/api/pengembangan/bills",
  requireAuth,
  requirePermission("module_pengembangan"),
  asyncHandler(async (req, res) => {
    const campus = parsePositiveInt(req.query.campus);
    const status = String(req.query.status || "").trim();
    const where = ["b.bill_type = 'pengembangan'"];
    const params = [];
    if (campus === 1 || campus === 2) {
      where.push("s.campus = ?");
      params.push(campus);
    }
    if (status) {
      where.push("b.status = ?");
      params.push(status);
    }
    const [rows, paymentRows] = await Promise.all([
      db.all(
        `SELECT b.id, b.student_id as studentId, s.nisn as studentNisn, s.full_name as studentName,
                s.campus, s.class_id as classId, c.name as className, m.name as majorName,
                b.bill_type as billType, b.title, b.billing_month as billingMonth,
                b.billing_year as billingYear, b.amount, b.paid_amount as paidAmount,
                b.status, b.due_date as dueDate, b.created_at as createdAt
         FROM bills b
         JOIN students s ON s.id = b.student_id
         JOIN classes c ON c.id = s.class_id
         JOIN majors m ON m.id = s.major_id
         WHERE ${where.join(" AND ")}
         ORDER BY b.id DESC`,
        ...params
      ),
      db.all(
        `SELECT bp.bill_id as billId, bp.id, bp.amount, bp.payment_date as paymentDate,
                bp.payment_method as paymentMethod, bp.receipt_no as receiptNo,
                COALESCE(u.name, 'Bendahara') as recordedByName, bp.notes
         FROM bill_payments bp
         JOIN bills b ON b.id = bp.bill_id
         LEFT JOIN users u ON u.id = bp.recorded_by
         WHERE b.bill_type = 'pengembangan'
         ORDER BY bp.id DESC`
      )
    ]);
    const paymentsByBill = /* @__PURE__ */ new Map();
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
      payments: paymentsByBill.get(Number(r.id)) || []
    }));
    res.json({ bills });
  })
);
app.post(
  "/api/pengembangan/bills",
  requireAuth,
  requirePermission("module_pengembangan"),
  asyncHandler(async (req, res) => {
    const { studentId, classId, campus, title, amount, billingYear, dueDate } = req.body || {};
    const cleanAmount = Math.round(Number(amount) || 0);
    const cleanTitle = String(title || "").trim();
    const cleanYear = parsePositiveInt(billingYear) || (/* @__PURE__ */ new Date()).getFullYear();
    const cleanDue = String(dueDate || `${cleanYear}-11-30`);
    if (!cleanTitle || cleanAmount <= 0) {
      res.status(400).json({ error: "Judul tagihan pengembangan dan nominal positif wajib diisi." });
      return;
    }
    let targets = [];
    if (parsePositiveInt(studentId)) {
      const s = await db.get(
        "SELECT id, campus FROM students WHERE id = ?",
        Number(studentId)
      );
      if (s) targets = [s];
    } else {
      const where = ["status = 'aktif'"];
      const params = [];
      if (parsePositiveInt(classId)) {
        where.push("class_id = ?");
        params.push(Number(classId));
      }
      if (campus === 1 || campus === 2) {
        where.push("campus = ?");
        params.push(campus);
      }
      targets = await db.all(
        `SELECT id, campus FROM students WHERE ${where.join(" AND ")}`,
        ...params
      );
    }
    if (targets.length === 0) {
      res.status(404).json({ error: "Tidak ada siswa target yang ditemukan." });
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
          req.user.id
        );
      }
    });
    await logActivity(
      req.user,
      "CREATE_PENGEMBANGAN_BILL",
      "Pengembangan",
      `Menerbitkan tagihan "${cleanTitle}" untuk ${targets.length} siswa (Rp ${cleanAmount}).`
    );
    res.status(201).json({ createdCount: targets.length });
  })
);
app.post(
  "/api/pengembangan/bills/:id/payments",
  requireAuth,
  requirePermission("module_pengembangan"),
  asyncHandler(async (req, res) => {
    const billId = parsePositiveInt(req.params.id);
    const amount = Math.round(Number(req.body?.amount) || 0);
    const paymentMethod = String(req.body?.paymentMethod || "Transfer Bank").trim();
    const paymentDate = String(req.body?.paymentDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
    const notes = String(req.body?.notes || "").trim();
    if (!billId || amount <= 0) {
      res.status(400).json({ error: "Nominal pembayaran harus lebih dari 0." });
      return;
    }
    const bill = await db.get(
      `SELECT b.id, b.bill_type, b.amount, b.paid_amount, s.full_name
       FROM bills b JOIN students s ON s.id = b.student_id WHERE b.id = ?`,
      billId
    );
    if (!bill || bill.bill_type !== "pengembangan") {
      res.status(404).json({ error: "Tagihan pengembangan tidak ditemukan." });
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
        req.user.id,
        notes
      );
      await tx.run("UPDATE bills SET paid_amount = ?, status = ? WHERE id = ?", newPaid, newStatus, billId);
    });
    await logActivity(
      req.user,
      "PAY_PENGEMBANGAN",
      "Pengembangan",
      `Pembayaran Pengembangan ${bill.full_name} Rp ${amount} (${receiptNo}).`
    );
    res.status(201).json({ receiptNo, status: newStatus });
  })
);
app.get(
  "/api/import/template/:type",
  requireAuth,
  asyncHandler(async (req, res) => {
    const type = req.params.type;
    if (type === "students") {
      const buf = buildStudentTemplateBuffer();
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="Template_Master_Siswa.xlsx"');
      res.send(buf);
      return;
    }
    if (type === "bills") {
      const buf = buildBillTemplateBuffer(req.user);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="Template_Tagihan_Massal.xlsx"');
      res.send(buf);
      return;
    }
    if (type === "uniform_catalog") {
      const buf = buildUniformCatalogTemplateBuffer();
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="Template_Katalog_Seragam.xlsx"');
      res.send(buf);
      return;
    }
    if (type === "ppdb_orders") {
      const buf = await buildPpdbOrderTemplateBuffer();
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="Template_Pesanan_Seragam.xlsx"');
      res.send(buf);
      return;
    }
    res.status(400).json({ error: "Tipe template tidak dikenali." });
  })
);
app.post(
  "/api/import/upload/:type",
  requireAuth,
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const type = req.params.type;
    const user = req.user;
    if (!req.file) {
      res.status(400).json({ error: "Silakan pilih file Excel (.xlsx) untuk diunggah." });
      return;
    }
    if (type === "students") {
      if (user.role !== "super_admin" && !user.effectivePermissions.includes("module_master_data")) {
        res.status(403).json({
          error: "Akses ditolak: Hanya Super Admin atau staf dengan hak akses Master Data yang dapat mengimpor Master Siswa."
        });
        return;
      }
      const result = await importStudentsFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }
    if (type === "bills") {
      if (user.role !== "super_admin" && !user.effectivePermissions.includes("module_import") && !user.effectivePermissions.includes("module_spp_campus_1") && !user.effectivePermissions.includes("module_spp_campus_2") && !user.effectivePermissions.includes("module_pengembangan")) {
        res.status(403).json({ error: "Akses ditolak untuk import tagihan massal." });
        return;
      }
      const result = await importBillsFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }
    if (type === "uniform_catalog") {
      if (user.role !== "super_admin" && !user.effectivePermissions.includes("module_ppdb")) {
        res.status(403).json({ error: "Akses ditolak untuk import katalog seragam." });
        return;
      }
      const result = await importUniformCatalogFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }
    if (type === "ppdb_orders") {
      if (user.role !== "super_admin" && !user.effectivePermissions.includes("module_ppdb")) {
        res.status(403).json({ error: "Akses ditolak untuk import pesanan seragam PPDB." });
        return;
      }
      const result = await importPpdbOrdersFromBuffer(req.file.buffer, user);
      res.status(result.ok ? 200 : 422).json(result);
      return;
    }
    res.status(400).json({ error: "Tipe import tidak dikenali." });
  })
);
function parseReportFilters(query) {
  const campusRaw = parsePositiveInt(query.campus);
  const statusRaw = String(query.status || "").trim();
  const scopeRaw = String(query.scope || "terpadu").trim();
  const validScopes = ["ppdb", "spp_1", "spp_2", "pengembangan", "terpadu"];
  const scope = validScopes.includes(scopeRaw) ? scopeRaw : "terpadu";
  const validStatus = statusRaw === "lunas" || statusRaw === "cicilan" || statusRaw === "belum_lunas" ? statusRaw : null;
  return {
    scope,
    month: parsePositiveInt(query.month),
    year: parsePositiveInt(query.year),
    campus: campusRaw === 1 || campusRaw === 2 ? campusRaw : null,
    majorId: parsePositiveInt(query.majorId),
    classId: parsePositiveInt(query.classId),
    status: validStatus,
    studentId: parsePositiveInt(query.studentId)
  };
}
app.get(
  "/api/reports/integrated",
  requireAuth,
  asyncHandler(async (req, res) => {
    const filters = parseReportFilters(req.query);
    if (!canAccessReportScope(req.user.role, req.user.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: filters.scope === "terpadu" ? "Akses ditolak: Menu Laporan Terpadu hanya aktif jika diberikan hak akses oleh Super Admin." : "Akses ditolak: Anda tidak memiliki hak akses untuk laporan modul ini."
      });
      return;
    }
    const [report, schoolProfile] = await Promise.all([
      queryIntegratedReport(filters, req.user),
      getSchoolProfile()
    ]);
    res.json({ report, schoolProfile });
  })
);
app.get(
  "/api/reports/export/:format",
  requireAuth,
  asyncHandler(async (req, res) => {
    const format = String(req.params.format || "").toLowerCase();
    const mode = req.query.mode === "class" ? "class" : "student";
    const filters = parseReportFilters(req.query);
    if (!canAccessReportScope(req.user.role, req.user.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak memiliki hak akses untuk mengekspor laporan ini."
      });
      return;
    }
    const [report, school] = await Promise.all([
      queryIntegratedReport(filters, req.user),
      getSchoolProfile()
    ]);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    try {
      if (format === "xlsx") {
        const buf = generateReportExcelBuffer(report, mode, school);
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.xlsx"`
        );
        res.send(buf);
        return;
      }
      if (format === "pdf") {
        const buf = await generateReportPdfBuffer(report, mode, school, req.user);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.pdf"`
        );
        res.send(buf);
        return;
      }
      if (format === "docx") {
        const buf = await generateReportDocxBuffer(report, mode, school, req.user);
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Laporan_${filters.scope}_${mode}_${stamp}.docx"`
        );
        res.send(buf);
        return;
      }
      res.status(400).json({ error: "Format export tidak didukung. Gunakan pdf, xlsx, atau docx." });
    } catch (err) {
      console.error("Export error:", err);
      res.status(500).json({ error: "Gagal menghasilkan dokumen laporan." });
    }
  })
);
function parseExpenseScopeParam(raw) {
  const val = String(raw || "").trim();
  if (val === "ppdb" || val === "spp_1" || val === "spp_2" || val === "pengembangan") {
    return val;
  }
  return null;
}
function parseExpenseFilters(query) {
  const rawScope = String(query.scope || "").trim();
  const parsedScope = parseExpenseScopeParam(rawScope);
  const startRaw = String(query.startDate || "").trim();
  const endRaw = String(query.endDate || "").trim();
  const catRaw = String(query.category || "").trim();
  const searchRaw = String(query.search || "").trim();
  return {
    filters: {
      scope: parsedScope,
      month: parsePositiveInt(query.month),
      year: parsePositiveInt(query.year),
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(startRaw) ? startRaw : null,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(endRaw) ? endRaw : null,
      category: catRaw || null,
      search: searchRaw || null
    },
    requestedInvalidScope: rawScope && rawScope !== "all" ? parsedScope ? null : rawScope : null
  };
}
function buildExpensePeriodLabel(filters) {
  const months = [
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember"
  ];
  if (filters.startDate || filters.endDate) {
    return `${filters.startDate || "..."} s.d. ${filters.endDate || "..."}`;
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
  return "Semua Periode";
}
app.get(
  "/api/expenses",
  requireAuth,
  asyncHandler(async (req, res) => {
    const allowedScopes = getAllowedExpenseScopes(req.user.role, req.user.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: "Akses ditolak: Anda tidak memiliki akses modul pengeluaran." });
      return;
    }
    const { filters, requestedInvalidScope } = parseExpenseFilters(req.query);
    if (requestedInvalidScope) {
      res.status(400).json({ error: "Pos pengeluaran tidak valid." });
      return;
    }
    if (filters.scope && !canAccessExpenseScope(req.user.role, req.user.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak melihat pengeluaran pos dana ini."
      });
      return;
    }
    const [result, schoolProfile] = await Promise.all([
      queryExpenses(req.user, filters),
      getSchoolProfile()
    ]);
    res.json({ ...result, schoolProfile });
  })
);
app.get(
  "/api/expenses/export",
  requireAuth,
  asyncHandler(async (req, res) => {
    const allowedScopes = getAllowedExpenseScopes(req.user.role, req.user.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: "Akses ditolak: Anda tidak memiliki akses export pengeluaran." });
      return;
    }
    const format = String(req.query.format || "xlsx").toLowerCase();
    const { filters, requestedInvalidScope } = parseExpenseFilters(req.query);
    if (requestedInvalidScope) {
      res.status(400).json({ error: "Pos pengeluaran tidak valid." });
      return;
    }
    if (filters.scope && !canAccessExpenseScope(req.user.role, req.user.effectivePermissions, filters.scope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak mengekspor pengeluaran pos dana ini."
      });
      return;
    }
    const [result, school] = await Promise.all([
      queryExpenses(req.user, filters),
      getSchoolProfile()
    ]);
    const scopeLabel = filters.scope ? EXPENSE_SCOPE_LABELS[filters.scope] : allowedScopes.length === 1 ? EXPENSE_SCOPE_LABELS[allowedScopes[0]] : "Semua Pos Bendahara";
    const titleLabel = `Rekap Laporan Pengeluaran (${scopeLabel})`;
    const periodLabel = buildExpensePeriodLabel(filters);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const safeScope = filters.scope || (allowedScopes.length === 1 ? allowedScopes[0] : "semua_pos");
    try {
      if (format === "xlsx") {
        const buf = generateExpenseRecapExcelBuffer(
          result.expenses,
          result.categoryRecap,
          result.scopeRecap,
          school,
          titleLabel,
          periodLabel
        );
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Rekap_Pengeluaran_${safeScope}_${stamp}.xlsx"`
        );
        res.send(buf);
        return;
      }
      if (format === "pdf") {
        const buf = await generateExpenseRecapPdfBuffer(
          result.expenses,
          result.categoryRecap,
          school,
          req.user,
          titleLabel,
          periodLabel,
          scopeLabel
        );
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="Rekap_Pengeluaran_${safeScope}_${stamp}.pdf"`
        );
        res.send(buf);
        return;
      }
      res.status(400).json({ error: "Format export pengeluaran harus xlsx atau pdf." });
    } catch (err) {
      console.error("Expense export error:", err);
      res.status(500).json({ error: "Gagal mengekspor laporan pengeluaran." });
    }
  })
);
app.get(
  "/api/expenses/:id/receipt-pdf",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID pengeluaran tidak valid." });
      return;
    }
    const expense = await getExpenseById(id);
    if (!expense) {
      res.status(404).json({ error: "Data pengeluaran tidak ditemukan." });
      return;
    }
    if (!canAccessExpenseScope(req.user.role, req.user.effectivePermissions, expense.expenseScope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak mencetak bukti pengeluaran pos dana ini."
      });
      return;
    }
    try {
      const school = await getSchoolProfile();
      const buf = await generateExpenseReceiptPdfBuffer(expense, school);
      const cleanVoucher = expense.voucherNo.replace(/[^A-Za-z0-9_-]/g, "_");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="Bukti_Pengeluaran_${cleanVoucher}.pdf"`
      );
      res.send(buf);
    } catch (err) {
      console.error("Receipt PDF error:", err);
      res.status(500).json({ error: "Gagal menghasilkan PDF bukti pengeluaran." });
    }
  })
);
app.post(
  "/api/expenses",
  requireAuth,
  asyncHandler(async (req, res) => {
    const allowedScopes = getAllowedExpenseScopes(req.user.role, req.user.effectivePermissions);
    if (allowedScopes.length === 0) {
      res.status(403).json({ error: "Akses ditolak: Anda tidak memiliki akses mencatat pengeluaran." });
      return;
    }
    const rawScope = req.body?.expenseScope || allowedScopes[0];
    const expenseScope = parseExpenseScopeParam(rawScope);
    if (!expenseScope) {
      res.status(400).json({ error: "Pos dana pengeluaran tidak valid." });
      return;
    }
    if (!canAccessExpenseScope(req.user.role, req.user.effectivePermissions, expenseScope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak mencatat pengeluaran pada pos dana ini."
      });
      return;
    }
    const title = String(req.body?.title || "").trim();
    const recipientName = String(req.body?.recipientName || "").trim();
    const category = String(req.body?.category || "").trim() || "Operasional Sekolah";
    const amount = Math.round(Number(req.body?.amount) || 0);
    const expenseDate = String(req.body?.expenseDate || "").trim() || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const paymentMethod = String(req.body?.paymentMethod || "Tunai").trim() || "Tunai";
    const notes = String(req.body?.notes || "").trim();
    const requestedVoucher = String(req.body?.voucherNo || "").trim().toUpperCase();
    if (!title) {
      res.status(400).json({ error: "Uraian / keperluan pengeluaran wajib diisi." });
      return;
    }
    if (!recipientName) {
      res.status(400).json({ error: "Nama penerima / vendor wajib diisi." });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "Nominal pengeluaran harus lebih dari Rp 0." });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      res.status(400).json({ error: "Format tanggal harus YYYY-MM-DD." });
      return;
    }
    const voucherNo = requestedVoucher || await generateNextVoucherNo(expenseScope, expenseDate);
    const dup = await db.get("SELECT id FROM expenses WHERE voucher_no = ?", voucherNo);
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
      req.user.id,
      req.user.name,
      req.user.nipNiy || "-",
      req.user.role
    );
    const created = await getExpenseById(info.lastInsertRowid);
    await logActivity(
      req.user,
      "CREATE_EXPENSE",
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[expenseScope]})`,
      `Mencatat pengeluaran ${voucherNo}: ${title} kepada ${recipientName} sebesar Rp ${amount.toLocaleString("id-ID")}.`
    );
    res.status(201).json({ expense: created });
  })
);
app.put(
  "/api/expenses/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID pengeluaran tidak valid." });
      return;
    }
    const existing = await getExpenseById(id);
    if (!existing) {
      res.status(404).json({ error: "Data pengeluaran tidak ditemukan." });
      return;
    }
    if (!canAccessExpenseScope(req.user.role, req.user.effectivePermissions, existing.expenseScope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak mengubah pengeluaran pos dana ini."
      });
      return;
    }
    const targetScope = parseExpenseScopeParam(req.body?.expenseScope || existing.expenseScope);
    if (!targetScope) {
      res.status(400).json({ error: "Pos dana pengeluaran tidak valid." });
      return;
    }
    if (!canAccessExpenseScope(req.user.role, req.user.effectivePermissions, targetScope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak memindahkan pengeluaran ke pos dana tersebut."
      });
      return;
    }
    const title = String(req.body?.title ?? existing.title).trim();
    const recipientName = String(req.body?.recipientName ?? existing.recipientName).trim();
    const category = String(req.body?.category ?? existing.category).trim();
    const amount = Math.round(Number(req.body?.amount ?? existing.amount) || 0);
    const expenseDate = String(req.body?.expenseDate ?? existing.expenseDate).trim();
    const paymentMethod = String(req.body?.paymentMethod ?? existing.paymentMethod).trim() || "Tunai";
    const notes = String(req.body?.notes ?? existing.notes).trim();
    const voucherNo = String(req.body?.voucherNo ?? existing.voucherNo).trim().toUpperCase();
    if (!voucherNo || !title || !recipientName || !category) {
      res.status(400).json({ error: "No. bukti, uraian, kategori, dan penerima wajib diisi." });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "Nominal pengeluaran harus lebih dari Rp 0." });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      res.status(400).json({ error: "Format tanggal harus YYYY-MM-DD." });
      return;
    }
    const dup = await db.get("SELECT id FROM expenses WHERE voucher_no = ? AND id != ?", voucherNo, id);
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
      req.user,
      "UPDATE_EXPENSE",
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[targetScope]})`,
      `Memperbarui pengeluaran ${voucherNo}: ${title} (${recipientName}) menjadi Rp ${amount.toLocaleString("id-ID")}.`
    );
    res.json({ expense: updated });
  })
);
app.delete(
  "/api/expenses/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: "ID pengeluaran tidak valid." });
      return;
    }
    const existing = await getExpenseById(id);
    if (!existing) {
      res.status(404).json({ error: "Data pengeluaran tidak ditemukan." });
      return;
    }
    if (!canAccessExpenseScope(req.user.role, req.user.effectivePermissions, existing.expenseScope)) {
      res.status(403).json({
        error: "Akses ditolak: Anda tidak berhak menghapus pengeluaran pos dana ini."
      });
      return;
    }
    await db.run("DELETE FROM expenses WHERE id = ?", id);
    await logActivity(
      req.user,
      "DELETE_EXPENSE",
      `Pengeluaran (${EXPENSE_SCOPE_LABELS[existing.expenseScope]})`,
      `Menghapus pengeluaran ${existing.voucherNo}: ${existing.title}.`
    );
    res.json({ ok: true });
  })
);
app.use("/api", (err, _req, res, _next) => {
  console.error("Unhandled API Error:", err);
  if (res.headersSent) return;
  res.status(500).json({ error: "Terjadi kesalahan internal pada server." });
});
async function startServer() {
  await ensureDatabaseInitialized();
  if (process.env.NODE_ENV !== "production") {
    const vitePkg = "vite";
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path3.resolve(__dirname2, "dist");
    if (fs2.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path3.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SisKeu Musanga server running on http://0.0.0.0:${PORT}`);
  });
}
if (!isVercelRuntime()) {
  void startServer();
}
var server_default = app;
export {
  server_default as default
};
