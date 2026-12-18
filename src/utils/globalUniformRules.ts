import type { CampusNumber, PaymentStatus } from '../types/finance';
import { computePaymentStatus, type RowValidationError } from './financeRules';
import { isIgnoredTemplateSheet, parseRupiahCell } from './installmentTemplate';

export interface GlobalUniformInstallmentItem {
  label: string;
  amount: number;
}

export interface GlobalUniformInputRow {
  rowNumber?: number;
  studentId?: number | null;
  studentName: string;
  className?: string;
  campus?: CampusNumber | null;
  totalPesanan: number;
  angsuran: number;
  installments?: GlobalUniformInstallmentItem[];
  declaredSisa?: number | null;
  notes?: string;
}

export interface ValidatedGlobalUniformRow {
  rowNumber: number;
  studentId: number | null;
  studentName: string;
  className: string;
  campus: CampusNumber | null;
  totalPesanan: number;
  angsuran: number;
  installments: GlobalUniformInstallmentItem[];
  sisaTagihan: number;
  status: PaymentStatus;
  notes: string;
}

export interface ParsedGlobalUniformWorkbook {
  sheetsProcessed: string[];
  rows: ValidatedGlobalUniformRow[];
  errors: RowValidationError[];
}

export function calculateGlobalUniformTotals(
  totalPesanan: number,
  angsuran: number
): {
  totalPesanan: number;
  angsuran: number;
  sisaTagihan: number;
  status: PaymentStatus;
} {
  const cleanTotal = Math.max(0, Math.round(Number(totalPesanan) || 0));
  const cleanAngsuran = Math.max(0, Math.round(Number(angsuran) || 0));
  const sisaTagihan = Math.max(0, cleanTotal - cleanAngsuran);
  const status = computePaymentStatus(cleanTotal, cleanAngsuran);
  return {
    totalPesanan: cleanTotal,
    angsuran: cleanAngsuran,
    sisaTagihan,
    status,
  };
}

export function validateGlobalUniformRows(
  rows: GlobalUniformInputRow[]
): { valid: ValidatedGlobalUniformRow[]; errors: RowValidationError[] } {
  const valid: ValidatedGlobalUniformRow[] = [];
  const errors: RowValidationError[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = raw.rowNumber ?? idx + 1;
    const studentName = String(raw.studentName || '').trim().replace(/\s+/g, ' ');
    const className = String(raw.className || '').trim().replace(/\s+/g, ' ');
    const campus: CampusNumber | null =
      raw.campus === 1 ? 1 : raw.campus === 2 ? 2 : null;
    const totalPesanan = Math.round(Number(raw.totalPesanan) || 0);
    const angsuran = Math.round(Number(raw.angsuran) || 0);
    const notes = String(raw.notes || '').trim();

    // Ignore completely empty placeholder rows in interactive grid
    if (!studentName && totalPesanan === 0 && angsuran === 0) {
      return;
    }

    if (!studentName) {
      errors.push({
        rowNumber,
        field: 'nama_siswa',
        message: 'Nama siswa wajib diisi.',
      });
      return;
    }

    if (!Number.isFinite(totalPesanan) || totalPesanan <= 0) {
      errors.push({
        rowNumber,
        field: 'total_pesanan',
        message: `Total pesanan untuk "${studentName}" harus lebih dari Rp 0.`,
      });
      return;
    }

    if (!Number.isFinite(angsuran) || angsuran < 0) {
      errors.push({
        rowNumber,
        field: 'angsuran',
        message: `Nominal angsuran untuk "${studentName}" tidak boleh negatif.`,
      });
      return;
    }

    if (angsuran > totalPesanan) {
      errors.push({
        rowNumber,
        field: 'angsuran',
        message: `Angsuran (${angsuran}) untuk "${studentName}" melebihi Total Pesanan (${totalPesanan}).`,
      });
      return;
    }

    const calc = calculateGlobalUniformTotals(totalPesanan, angsuran);
    const normalizedInstallments: GlobalUniformInstallmentItem[] = [];
    if (Array.isArray(raw.installments) && raw.installments.length > 0) {
      for (const inst of raw.installments) {
        const amt = Math.round(Number(inst.amount) || 0);
        if (amt > 0) {
          normalizedInstallments.push({
            label: inst.label || `Angsuran ${normalizedInstallments.length + 1}`,
            amount: amt,
          });
        }
      }
    } else if (calc.angsuran > 0) {
      normalizedInstallments.push({
        label: 'Angsuran 1',
        amount: calc.angsuran,
      });
    }

    valid.push({
      rowNumber,
      studentId: raw.studentId && raw.studentId > 0 ? Math.round(raw.studentId) : null,
      studentName,
      className,
      campus,
      totalPesanan: calc.totalPesanan,
      angsuran: calc.angsuran,
      installments: normalizedInstallments,
      sisaTagihan: calc.sisaTagihan,
      status: calc.status,
      notes,
    });
  });

  return { valid, errors };
}

function normalizeHeaderToken(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

interface GlobalHeaderLayout {
  dataStartRowIdx: number;
  colNo: number;
  colName: number;
  colClass: number;
  colCampus: number;
  colTotal: number;
  colAngsuran: number;
  colAngsuran1: number;
  colAngsuran2: number;
  colAngsuran3: number;
  colSisa: number;
  colNotes: number;
}

const NAME_HEADERS = new Set(['nama', 'nama siswa', 'nama lengkap', 'siswa']);
const CLASS_HEADERS = new Set(['kelas', 'rombel', 'class']);
const CAMPUS_HEADERS = new Set(['kampus', 'campus']);
const TOTAL_HEADERS = new Set([
  'total',
  'total pesanan',
  'total seragam',
  'total tagihan',
  'nominal',
  'pesanan',
  'harga',
]);
const ANGSURAN_HEADERS = new Set([
  'angsuran',
  'total angsuran',
  'terbayar',
  'dibayar',
  'bayar',
  'cicilan',
  'pembayaran',
]);
const SISA_HEADERS = new Set([
  'sisa',
  'sisa tagihan',
  'sisa tunggakan',
  'tagihan',
  'tunggakan',
]);
const NOTES_HEADERS = new Set(['keterangan', 'catatan', 'notes', 'status']);

export function detectGlobalUniformHeaderLayout(aoa: unknown[][]): GlobalHeaderLayout | null {
  const maxScan = Math.min(aoa.length, 6);
  for (let r = 0; r < maxScan; r += 1) {
    const row = aoa[r] || [];
    const nextRow = aoa[r + 1] || [];

    // 1. Try single-row header on row `r`
    let colNo = -1;
    let colName = -1;
    let colClass = -1;
    let colCampus = -1;
    let colTotal = -1;
    let colAngsuran = -1;
    let colAngsuran1 = -1;
    let colAngsuran2 = -1;
    let colAngsuran3 = -1;
    let colSisa = -1;
    let colNotes = -1;

    for (let c = 0; c < row.length; c += 1) {
      const h1 = normalizeHeaderToken(row[c]);
      if (!h1) continue;
      if (h1 === 'no' || h1 === 'no.') colNo = c;
      if (NAME_HEADERS.has(h1)) colName = c;
      if (CLASS_HEADERS.has(h1)) colClass = c;
      if (CAMPUS_HEADERS.has(h1)) colCampus = c;
      if (NOTES_HEADERS.has(h1)) colNotes = c;
      if (TOTAL_HEADERS.has(h1)) colTotal = c;
      if (ANGSURAN_HEADERS.has(h1)) colAngsuran = c;
      if (h1 === 'angsuran 1' || h1 === 'angsuran1' || h1 === 'cicilan 1') colAngsuran1 = c;
      if (h1 === 'angsuran 2' || h1 === 'angsuran2' || h1 === 'cicilan 2') colAngsuran2 = c;
      if (h1 === 'angsuran 3' || h1 === 'angsuran3' || h1 === 'cicilan 3') colAngsuran3 = c;
      if (SISA_HEADERS.has(h1)) colSisa = c;
    }

    if (
      colName !== -1 &&
      colTotal !== -1 &&
      (colAngsuran !== -1 || colAngsuran1 !== -1 || colSisa !== -1)
    ) {
      return {
        dataStartRowIdx: r + 1,
        colNo,
        colName,
        colClass,
        colCampus,
        colTotal,
        colAngsuran,
        colAngsuran1,
        colAngsuran2,
        colAngsuran3,
        colSisa,
        colNotes,
      };
    }

    // 2. Fallback: 2-row merged header (e.g. row r has "Pembayaran", row r+1 has "Total | Angsuran | Sisa Tagihan")
    const subHeaderMatches = nextRow.filter((cell) => {
      const s = normalizeHeaderToken(cell);
      return (
        TOTAL_HEADERS.has(s) ||
        s === 'angsuran' ||
        s === 'angsuran 1' ||
        SISA_HEADERS.has(s)
      );
    }).length;

    if (subHeaderMatches >= 2) {
      colNo = -1;
      colName = -1;
      colClass = -1;
      colCampus = -1;
      colTotal = -1;
      colAngsuran = -1;
      colAngsuran1 = -1;
      colAngsuran2 = -1;
      colAngsuran3 = -1;
      colSisa = -1;
      colNotes = -1;

      const maxCols = Math.max(row.length, nextRow.length);
      for (let c = 0; c < maxCols; c += 1) {
        const h1 = normalizeHeaderToken(row[c]);
        const h2 = normalizeHeaderToken(nextRow[c]);

        if (h1 === 'no' || h1 === 'no.' || h2 === 'no') colNo = c;
        if (NAME_HEADERS.has(h1) || NAME_HEADERS.has(h2)) colName = c;
        if (CLASS_HEADERS.has(h1) || CLASS_HEADERS.has(h2)) colClass = c;
        if (CAMPUS_HEADERS.has(h1) || CAMPUS_HEADERS.has(h2)) colCampus = c;
        if (NOTES_HEADERS.has(h1) || NOTES_HEADERS.has(h2)) colNotes = c;

        const sub = h2 || h1;
        if (TOTAL_HEADERS.has(sub)) colTotal = c;
        if (ANGSURAN_HEADERS.has(sub)) colAngsuran = c;
        if (sub === 'angsuran 1' || sub === 'angsuran1' || sub === 'cicilan 1') colAngsuran1 = c;
        if (sub === 'angsuran 2' || sub === 'angsuran2' || sub === 'cicilan 2') colAngsuran2 = c;
        if (sub === 'angsuran 3' || sub === 'angsuran3' || sub === 'cicilan 3') colAngsuran3 = c;
        if (SISA_HEADERS.has(sub)) colSisa = c;
      }

      if (
        colName !== -1 &&
        colTotal !== -1 &&
        (colAngsuran !== -1 || colAngsuran1 !== -1 || colSisa !== -1)
      ) {
        return {
          dataStartRowIdx: r + 2,
          colNo,
          colName,
          colClass,
          colCampus,
          colTotal,
          colAngsuran,
          colAngsuran1,
          colAngsuran2,
          colAngsuran3,
          colSisa,
          colNotes,
        };
      }
    }
  }
  return null;
}

export function isGlobalUniformHeaderRow(headers: string[]): boolean {
  const tokens = headers.map((h) => normalizeHeaderToken(h));
  const hasName = tokens.some((t) => NAME_HEADERS.has(t));
  const hasTotal = tokens.some((t) => TOTAL_HEADERS.has(t));
  const hasUniformOrPayment = tokens.some(
    (t) => ANGSURAN_HEADERS.has(t) || SISA_HEADERS.has(t) || t === 'angsuran 1'
  );
  const hasDetailUniformCol = tokens.includes('nama seragam');
  return hasName && hasTotal && hasUniformOrPayment && !hasDetailUniformCol;
}

function parseCampusToken(val: unknown): CampusNumber | null {
  const raw = String(val ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === '1' || raw === 'kampus 1') return 1;
  if (raw === '2' || raw === 'kampus 2') return 2;
  const match = raw.match(/\b([12])\b/);
  if (match) return Number(match[1]) as CampusNumber;
  return null;
}

export function parseGlobalUniformWorkbookSheets(
  sheets: Array<{ sheetName: string; aoa: unknown[][] }>
): ParsedGlobalUniformWorkbook {
  const candidateRows: GlobalUniformInputRow[] = [];
  const parseErrors: RowValidationError[] = [];
  const sheetsProcessed: string[] = [];

  for (const sheet of sheets) {
    if (isIgnoredTemplateSheet(sheet.sheetName)) continue;
    const aoa = sheet.aoa || [];
    if (aoa.length === 0) continue;

    const layout = detectGlobalUniformHeaderLayout(aoa);
    if (!layout) {
      const hasAnyContent = aoa.some((row) =>
        (row || []).some((cell) => String(cell ?? '').trim() !== '')
      );
      if (hasAnyContent) {
        parseErrors.push({
          rowNumber: 1,
          field: `Sheet "${sheet.sheetName}"`,
          message:
            'Header tidak sesuai format Seragam Global. Pastikan terdapat kolom Nama Siswa, Total Pesanan, Angsuran, dan Sisa Tagihan.',
        });
      }
      continue;
    }

    const cleanSheetName = sheet.sheetName.trim();
    const isGenericSheet = /^(sheet\d+|seragam[\s_]?global|data|pesanan)$/i.test(cleanSheetName);
    sheetsProcessed.push(cleanSheetName);

    for (let r = layout.dataStartRowIdx; r < aoa.length; r += 1) {
      const rowArr = aoa[r] || [];
      const excelRowNumber = r + 1;
      const studentName = String(rowArr[layout.colName] ?? '').trim().replace(/\s+/g, ' ');
      if (!studentName) continue;
      const upperName = studentName.toUpperCase();
      if (upperName === 'TOTAL' || upperName === 'JUMLAH' || upperName === 'TOTAL KESELURUHAN') {
        continue;
      }

      const rawClass =
        layout.colClass >= 0 ? String(rowArr[layout.colClass] ?? '').trim().replace(/\s+/g, ' ') : '';
      const className = rawClass || (isGenericSheet ? '' : cleanSheetName);
      const campus = layout.colCampus >= 0 ? parseCampusToken(rowArr[layout.colCampus]) : null;
      const notes = layout.colNotes >= 0 ? String(rowArr[layout.colNotes] ?? '').trim() : '';

      const totalParsed = parseRupiahCell(rowArr[layout.colTotal]);
      if (totalParsed !== null && Number.isNaN(totalParsed)) {
        parseErrors.push({
          rowNumber: excelRowNumber,
          field: `${cleanSheetName} · Total Pesanan`,
          message: `Format nominal Total Pesanan untuk "${studentName}" tidak valid.`,
        });
        continue;
      }

      let angsuranSum = 0;
      const installments: GlobalUniformInstallmentItem[] = [];

      if (layout.colAngsuran1 >= 0 || layout.colAngsuran2 >= 0 || layout.colAngsuran3 >= 0) {
        const aCols = [
          { idx: layout.colAngsuran1, label: 'Angsuran 1' },
          { idx: layout.colAngsuran2, label: 'Angsuran 2' },
          { idx: layout.colAngsuran3, label: 'Angsuran 3' },
        ];
        let invalidCell = false;
        for (const col of aCols) {
          if (col.idx < 0) continue;
          const parsedVal = parseRupiahCell(rowArr[col.idx]);
          if (parsedVal !== null && Number.isNaN(parsedVal)) {
            parseErrors.push({
              rowNumber: excelRowNumber,
              field: `${cleanSheetName} · ${col.label}`,
              message: `Format nominal ${col.label} untuk "${studentName}" tidak valid.`,
            });
            invalidCell = true;
            break;
          }
          const amt = parsedVal ?? 0;
          if (amt < 0) {
            parseErrors.push({
              rowNumber: excelRowNumber,
              field: `${cleanSheetName} · ${col.label}`,
              message: `Nominal ${col.label} untuk "${studentName}" tidak boleh negatif.`,
            });
            invalidCell = true;
            break;
          }
          if (amt > 0) {
            angsuranSum += amt;
            installments.push({ label: col.label, amount: amt });
          }
        }
        if (invalidCell) continue;
      }

      if (layout.colAngsuran >= 0 && installments.length === 0) {
        const parsedAng = parseRupiahCell(rowArr[layout.colAngsuran]);
        if (parsedAng !== null && Number.isNaN(parsedAng)) {
          parseErrors.push({
            rowNumber: excelRowNumber,
            field: `${cleanSheetName} · Angsuran`,
            message: `Format nominal Angsuran untuk "${studentName}" tidak valid.`,
          });
          continue;
        }
        angsuranSum = parsedAng ?? 0;
        if (angsuranSum > 0) {
          installments.push({ label: 'Angsuran 1', amount: angsuranSum });
        }
      }

      const sisaParsed = layout.colSisa >= 0 ? parseRupiahCell(rowArr[layout.colSisa]) : null;
      if (sisaParsed !== null && Number.isNaN(sisaParsed)) {
        parseErrors.push({
          rowNumber: excelRowNumber,
          field: `${cleanSheetName} · Sisa Tagihan`,
          message: `Format nominal Sisa Tagihan untuk "${studentName}" tidak valid.`,
        });
        continue;
      }

      const totalVal = totalParsed ?? 0;
      if (totalVal === 0 && angsuranSum === 0 && (sisaParsed ?? 0) === 0) {
        continue;
      }

      candidateRows.push({
        rowNumber: excelRowNumber,
        studentName,
        className,
        campus,
        totalPesanan: totalVal,
        angsuran: angsuranSum,
        installments,
        declaredSisa: sisaParsed,
        notes,
      });
    }
  }

  const { valid, errors: validationErrors } = validateGlobalUniformRows(candidateRows);
  return {
    sheetsProcessed,
    rows: valid,
    errors: [...parseErrors, ...validationErrors],
  };
}

/**
 * Parses pasted tabular text (from Excel/Google Sheets or CSV) into GlobalUniformInputRow items.
 * Supports headers or headerless rows in format:
 *   [No] | Nama Siswa | [Kelas] | Total Pesanan | Angsuran | [Sisa Tagihan]
 */
export function parseGlobalUniformPastedText(
  rawText: string
): { rows: GlobalUniformInputRow[]; errors: RowValidationError[] } {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { rows: [], errors: [] };
  }

  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
      ? ';'
      : ',';

  const aoa = lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));
  const headerLayout = detectGlobalUniformHeaderLayout(aoa);
  if (headerLayout) {
    const parsed = parseGlobalUniformWorkbookSheets([{ sheetName: 'Paste', aoa }]);
    return {
      rows: parsed.rows.map((r) => ({
        rowNumber: r.rowNumber,
        studentName: r.studentName,
        className: r.className,
        campus: r.campus,
        totalPesanan: r.totalPesanan,
        angsuran: r.angsuran,
        installments: r.installments,
        notes: r.notes,
      })),
      errors: parsed.errors,
    };
  }

  // Headerless paste fallback: detect columns intelligently
  const rows: GlobalUniformInputRow[] = [];
  const errors: RowValidationError[] = [];

  aoa.forEach((cols, idx) => {
    const rowNumber = idx + 1;
    if (cols.length < 2) {
      errors.push({
        rowNumber,
        field: 'baris',
        message: 'Minimal harus ada Nama Siswa dan Total Pesanan.',
      });
      return;
    }

    let cursor = 0;
    // Skip leading row index number if first column is small integer 1..999 and 2nd col is text
    if (/^\d{1,4}$/.test(cols[0]) && cols.length >= 3 && !/^\d+$/.test(cols[1])) {
      cursor = 1;
    }

    const studentName = (cols[cursor] || '').trim();
    cursor += 1;

    // If next cell is non-numeric class label (e.g. "X TKJ") and there's still a numeric column after it
    let className = '';
    const maybeClassParsed = parseRupiahCell(cols[cursor]);
    if (
      cursor + 1 < cols.length &&
      cols[cursor] &&
      maybeClassParsed !== null &&
      Number.isNaN(maybeClassParsed)
    ) {
      className = cols[cursor].trim();
      cursor += 1;
    }

    const totalParsed = parseRupiahCell(cols[cursor]);
    const angsuranParsed = cursor + 1 < cols.length ? parseRupiahCell(cols[cursor + 1]) : 0;

    if (totalParsed === null || Number.isNaN(totalParsed)) {
      errors.push({
        rowNumber,
        field: 'total_pesanan',
        message: `Nominal Total Pesanan untuk "${studentName || `Baris ${rowNumber}`}" tidak valid.`,
      });
      return;
    }
    if (angsuranParsed !== null && Number.isNaN(angsuranParsed)) {
      errors.push({
        rowNumber,
        field: 'angsuran',
        message: `Nominal Angsuran untuk "${studentName || `Baris ${rowNumber}`}" tidak valid.`,
      });
      return;
    }

    rows.push({
      rowNumber,
      studentName,
      className,
      totalPesanan: totalParsed,
      angsuran: angsuranParsed ?? 0,
    });
  });

  return { rows, errors };
}
