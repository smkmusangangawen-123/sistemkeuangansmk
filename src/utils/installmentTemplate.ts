import type { PaymentStatus } from '../types/finance';
import { computePaymentStatus, type RowValidationError } from './financeRules';

export interface ParsedInstallmentRow {
  sheetName: string;
  rowNumber: number;
  rowNo: number | null;
  studentName: string;
  totalAmount: number;
  angsuran1: number;
  angsuran2: number;
  angsuran3: number;
  paidAmount: number;
  remainingAmount: number;
  declaredTagihan: number | null;
  declaredKeterangan: string;
  status: PaymentStatus;
}

export interface ParsedInstallmentWorkbook {
  sheetsProcessed: string[];
  rows: ParsedInstallmentRow[];
  errors: RowValidationError[];
}

const IGNORED_SHEET_NAMES = new Set([
  'petunjuk',
  'panduan',
  'guide',
  'info',
  'informasi',
  'readme',
  'keterangan',
]);

export function isIgnoredTemplateSheet(sheetName: string): boolean {
  return IGNORED_SHEET_NAMES.has(sheetName.trim().toLowerCase());
}

export function normalizePersonName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function sanitizeExcelSheetName(name: string): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Kelas').slice(0, 31);
}

export function inferClassMetadata(className: string): {
  gradeLevel: string;
  majorCode: string;
  majorName: string;
} {
  const cleaned = className.trim().replace(/\s+/g, ' ');
  const tokens = cleaned.split(' ').filter(Boolean);

  let gradeLevel = 'X';
  let majorToken = 'UMUM';

  if (tokens.length >= 2) {
    const firstUpper = tokens[0].toUpperCase();
    if (/^(X|XI|XII|10|11|12)$/.test(firstUpper)) {
      gradeLevel =
        firstUpper === '10' ? 'X' : firstUpper === '11' ? 'XI' : firstUpper === '12' ? 'XII' : firstUpper;
      majorToken = tokens[1].toUpperCase();
    } else {
      majorToken = firstUpper;
    }
  } else if (tokens.length === 1) {
    majorToken = tokens[0].toUpperCase();
  }

  const majorCode = majorToken.replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'UMUM';
  return {
    gradeLevel,
    majorCode,
    majorName: majorCode,
  };
}

/**
 * Parses Rupiah-formatted strings (e.g. "Rp810.000", "Rp 1.380.000", "Rp0", "500000")
 * into an integer Rupiah amount. Returns null for empty cells and NaN for invalid non-numeric text.
 */
export function parseRupiahCell(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return Number.NaN;
    return Math.round(value);
  }
  const raw = String(value).trim();
  if (!raw || raw === '-' || raw === '—') return null;

  const isNegative = raw.startsWith('-') || (raw.startsWith('(') && raw.endsWith(')'));
  let cleaned = raw
    .replace(/^rp\.?\s*/i, '')
    .replace(/^idr\s*/i, '')
    .replace(/^\(|\)$/g, '')
    .replace(/^-/, '')
    .trim();

  // Strip trailing ",00" or ".00" decimal cents if present
  cleaned = cleaned.replace(/,00$/, '').replace(/\.00$/, '');
  // Strip Indonesian thousand separators (.) and commas/spaces
  cleaned = cleaned.replace(/[.\s,]/g, '');

  if (!cleaned) return null;
  if (!/^\d+$/.test(cleaned)) {
    return Number.NaN;
  }

  const num = Number.parseInt(cleaned, 10);
  return isNegative ? -num : num;
}

function normalizeHeaderCell(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

interface DetectedHeaderLayout {
  dataStartRowIdx: number;
  colNo: number;
  colName: number;
  colTotal: number;
  colAngsuran1: number;
  colAngsuran2: number;
  colAngsuran3: number;
  colTagihan: number;
  colKeterangan: number;
}

function detectSheetHeaderLayout(aoa: unknown[][]): DetectedHeaderLayout | null {
  const maxScan = Math.min(aoa.length, 6);
  for (let r = 0; r < maxScan; r += 1) {
    const row = aoa[r] || [];
    const nextRow = aoa[r + 1] || [];

    let colNo = -1;
    let colName = -1;
    let colTotal = -1;
    let colAngsuran1 = -1;
    let colAngsuran2 = -1;
    let colAngsuran3 = -1;
    let colTagihan = -1;
    let colKeterangan = -1;

    const maxCols = Math.max(row.length, nextRow.length);
    for (let c = 0; c < maxCols; c += 1) {
      const h1 = normalizeHeaderCell(row[c]);
      const h2 = normalizeHeaderCell(nextRow[c]);

      if (h1 === 'no' || h1 === 'no.' || h2 === 'no') colNo = c;
      if (h1 === 'nama' || h1 === 'nama siswa' || h1 === 'nama_lengkap' || h2 === 'nama') {
        colName = c;
      }
      if (h1 === 'keterangan' || h1 === 'status' || h2 === 'keterangan') {
        colKeterangan = c;
      }

      const sub = h2 || h1;
      if (sub === 'total' || sub === 'total tagihan' || sub === 'nominal') colTotal = c;
      if (sub === 'angsuran 1' || sub === 'angsuran1' || sub === 'cicilan 1') colAngsuran1 = c;
      if (sub === 'angsuran 2' || sub === 'angsuran2' || sub === 'cicilan 2') colAngsuran2 = c;
      if (sub === 'angsuran 3' || sub === 'angsuran3' || sub === 'cicilan 3') colAngsuran3 = c;
      if (sub === 'tagihan' || sub === 'sisa' || sub === 'sisa tagihan') colTagihan = c;
    }

    const hasSubHeaderRow = nextRow.some((cell) => {
      const s = normalizeHeaderCell(cell);
      return s === 'total' || s === 'angsuran 1' || s === 'tagihan';
    });

    if (colName !== -1 && colTotal !== -1 && (colAngsuran1 !== -1 || colTagihan !== -1)) {
      return {
        dataStartRowIdx: hasSubHeaderRow ? r + 2 : r + 1,
        colNo,
        colName,
        colTotal,
        colAngsuran1,
        colAngsuran2,
        colAngsuran3,
        colTagihan,
        colKeterangan,
      };
    }
  }
  return null;
}

export function parseInstallmentWorkbookSheets(
  sheets: Array<{ sheetName: string; aoa: unknown[][] }>
): ParsedInstallmentWorkbook {
  const rows: ParsedInstallmentRow[] = [];
  const errors: RowValidationError[] = [];
  const sheetsProcessed: string[] = [];

  for (const sheet of sheets) {
    if (isIgnoredTemplateSheet(sheet.sheetName)) continue;
    const aoa = sheet.aoa || [];
    if (aoa.length === 0) continue;

    const layout = detectSheetHeaderLayout(aoa);
    if (!layout) {
      // Only flag non-empty sheets that are missing the expected header
      const hasAnyContent = aoa.some((row) =>
        (row || []).some((cell) => String(cell ?? '').trim() !== '')
      );
      if (hasAnyContent) {
        errors.push({
          rowNumber: 1,
          field: `Sheet "${sheet.sheetName}"`,
          message:
            'Header tidak sesuai Template Tagihan Ke-2. Pastikan terdapat kolom Nama, Total, Angsuran 1, Angsuran 2, Angsuran 3, Tagihan, dan Keterangan.',
        });
      }
      continue;
    }

    sheetsProcessed.push(sheet.sheetName.trim());

    for (let r = layout.dataStartRowIdx; r < aoa.length; r += 1) {
      const rowArr = aoa[r] || [];
      const excelRowNumber = r + 1;
      const studentName = String(rowArr[layout.colName] ?? '').trim().replace(/\s+/g, ' ');
      const rowNoRaw = layout.colNo >= 0 ? String(rowArr[layout.colNo] ?? '').trim() : '';

      // Skip blank trailing rows or summary/total footer rows
      if (!studentName) continue;
      const upperName = studentName.toUpperCase();
      if (upperName === 'TOTAL' || upperName === 'JUMLAH' || upperName === 'TOTAL KESELURUHAN') {
        continue;
      }

      const rowNoParsed = rowNoRaw && /^\d+$/.test(rowNoRaw) ? Number.parseInt(rowNoRaw, 10) : null;
      const totalParsed = parseRupiahCell(rowArr[layout.colTotal]);
      const a1Parsed = layout.colAngsuran1 >= 0 ? parseRupiahCell(rowArr[layout.colAngsuran1]) : 0;
      const a2Parsed = layout.colAngsuran2 >= 0 ? parseRupiahCell(rowArr[layout.colAngsuran2]) : 0;
      const a3Parsed = layout.colAngsuran3 >= 0 ? parseRupiahCell(rowArr[layout.colAngsuran3]) : 0;
      const tagihanParsed = layout.colTagihan >= 0 ? parseRupiahCell(rowArr[layout.colTagihan]) : null;
      const ket =
        layout.colKeterangan >= 0
          ? String(rowArr[layout.colKeterangan] ?? '').trim().toUpperCase()
          : '';

      if (totalParsed !== null && Number.isNaN(totalParsed)) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Total`,
          message: `Format nominal Total untuk "${studentName}" tidak valid.`,
        });
        continue;
      }
      if (a1Parsed !== null && Number.isNaN(a1Parsed)) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Angsuran 1`,
          message: `Format nominal Angsuran 1 untuk "${studentName}" tidak valid.`,
        });
        continue;
      }
      if (a2Parsed !== null && Number.isNaN(a2Parsed)) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Angsuran 2`,
          message: `Format nominal Angsuran 2 untuk "${studentName}" tidak valid.`,
        });
        continue;
      }
      if (a3Parsed !== null && Number.isNaN(a3Parsed)) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Angsuran 3`,
          message: `Format nominal Angsuran 3 untuk "${studentName}" tidak valid.`,
        });
        continue;
      }

      const totalAmount = totalParsed ?? 0;
      const angsuran1 = a1Parsed ?? 0;
      const angsuran2 = a2Parsed ?? 0;
      const angsuran3 = a3Parsed ?? 0;

      if (totalAmount < 0 || angsuran1 < 0 || angsuran2 < 0 || angsuran3 < 0) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Nominal`,
          message: `Nominal tagihan/angsuran untuk "${studentName}" tidak boleh negatif.`,
        });
        continue;
      }

      // Skip rows that have no Total and no Angsuran filled yet (still blank in template)
      if (totalAmount === 0 && angsuran1 === 0 && angsuran2 === 0 && angsuran3 === 0) {
        continue;
      }

      if (totalAmount === 0 && (angsuran1 > 0 || angsuran2 > 0 || angsuran3 > 0)) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Total`,
          message: `Siswa "${studentName}" memiliki angsuran tetapi kolom Total masih kosong/0.`,
        });
        continue;
      }

      const paidAmount = angsuran1 + angsuran2 + angsuran3;
      if (paidAmount > totalAmount) {
        errors.push({
          rowNumber: excelRowNumber,
          field: `${sheet.sheetName} · Angsuran`,
          message: `Total angsuran (${paidAmount}) untuk "${studentName}" melebihi Total tagihan (${totalAmount}).`,
        });
        continue;
      }

      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const status = computePaymentStatus(totalAmount, paidAmount);

      rows.push({
        sheetName: sheet.sheetName.trim(),
        rowNumber: excelRowNumber,
        rowNo: rowNoParsed,
        studentName,
        totalAmount,
        angsuran1,
        angsuran2,
        angsuran3,
        paidAmount,
        remainingAmount,
        declaredTagihan: tagihanParsed !== null && !Number.isNaN(tagihanParsed) ? tagihanParsed : null,
        declaredKeterangan: ket,
        status,
      });
    }
  }

  return { sheetsProcessed, rows, errors };
}
