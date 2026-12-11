import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import {
  EXPENSE_SCOPE_LABELS,
  type ExpenseCategoryRecap,
  type ExpenseRecord,
  type ExpenseScope,
  type ExpenseScopeRecap,
  type SchoolProfile,
} from '../src/types/finance';
import {
  formatRupiah,
  getAllowedExpenseScopes,
  numberToIndonesianWords,
} from '../src/utils/financeRules';
import { computePdfSignatureGeometry } from '../src/utils/signatureLayout';
import type { AuthenticatedUser } from './auth';
import { db } from './db';

export interface ExpenseFilterParams {
  scope?: ExpenseScope | null;
  month?: number | null;
  year?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  category?: string | null;
  search?: string | null;
}

const SCOPE_VOUCHER_CODE: Record<ExpenseScope, string> = {
  ppdb: 'PPDB',
  spp_1: 'SPP1',
  spp_2: 'SPP2',
  pengembangan: 'DEV',
};

function decodeDataUriBuffer(dataUri?: string | null): Buffer | null {
  if (!dataUri) return null;
  const match = dataUri.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch {
    return null;
  }
}

function formatDateIndonesian(dateInput?: string | Date): string {
  const months = [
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
  let d: Date;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [yy, mm, dd] = dateInput.split('-').map(Number);
    return `${dd} ${months[(mm - 1) % 12]} ${yy}`;
  }
  d = dateInput instanceof Date ? dateInput : new Date();
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function mapExpenseRow(r: Record<string, unknown>): ExpenseRecord {
  return {
    id: Number(r.id),
    voucherNo: String(r.voucher_no || ''),
    expenseScope: String(r.expense_scope) as ExpenseScope,
    category: String(r.category || ''),
    title: String(r.title || ''),
    recipientName: String(r.recipient_name || ''),
    amount: Number(r.amount || 0),
    expenseDate: String(r.expense_date || ''),
    paymentMethod: String(r.payment_method || 'Tunai'),
    notes: String(r.notes || ''),
    recordedBy: r.recorded_by !== null && r.recorded_by !== undefined ? Number(r.recorded_by) : null,
    recordedByName: String(r.recorded_by_name || '-'),
    recordedByNip: String(r.recorded_by_nip || '-'),
    recordedByRole: String(r.recorded_by_role || ''),
    recordedBySignatureData: r.recorded_by_signature_data
      ? String(r.recorded_by_signature_data)
      : null,
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

export async function getExpenseById(id: number): Promise<ExpenseRecord | null> {
  const row = await db.get<Record<string, unknown>>(
    `SELECT e.*, u.signature_data AS recorded_by_signature_data
     FROM expenses e
     LEFT JOIN users u ON u.id = e.recorded_by
     WHERE e.id = ?`,
    id
  );

  return row ? mapExpenseRow(row) : null;
}

export async function generateNextVoucherNo(
  scope: ExpenseScope,
  expenseDate: string
): Promise<string> {
  const code = SCOPE_VOUCHER_CODE[scope] || 'UMUM';
  const yyyymm = /^\d{4}-\d{2}/.test(expenseDate)
    ? expenseDate.slice(0, 7).replace('-', '')
    : new Date().toISOString().slice(0, 7).replace('-', '');
  const prefix = `BKK-${code}-${yyyymm}-`;

  const existing = await db.all<{ voucher_no: string }>(
    'SELECT voucher_no FROM expenses WHERE voucher_no LIKE ?',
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
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export async function queryExpenses(
  user: AuthenticatedUser,
  filters: ExpenseFilterParams = {}
): Promise<{
  expenses: ExpenseRecord[];
  allowedScopes: ExpenseScope[];
  summary: {
    totalAmount: number;
    transactionCount: number;
    currentMonthAmount: number;
    averageAmount: number;
  };
  categoryRecap: ExpenseCategoryRecap[];
  scopeRecap: ExpenseScopeRecap[];
}> {
  const allowedScopes = getAllowedExpenseScopes(user.role, user.effectivePermissions) as ExpenseScope[];
  if (allowedScopes.length === 0) {
    return {
      expenses: [],
      allowedScopes: [],
      summary: { totalAmount: 0, transactionCount: 0, currentMonthAmount: 0, averageAmount: 0 },
      categoryRecap: [],
      scopeRecap: [],
    };
  }

  const targetScopes =
    filters.scope && allowedScopes.includes(filters.scope) ? [filters.scope] : allowedScopes;

  const whereParts: string[] = [];
  const params: unknown[] = [];

  const scopePlaceholders = targetScopes.map(() => '?').join(', ');
  whereParts.push(`e.expense_scope IN (${scopePlaceholders})`);
  params.push(...targetScopes);

  if (filters.year) {
    whereParts.push(`substr(e.expense_date, 1, 4) = ?`);
    params.push(String(filters.year).padStart(4, '0'));
  }
  if (filters.month) {
    whereParts.push(`substr(e.expense_date, 6, 2) = ?`);
    params.push(String(filters.month).padStart(2, '0'));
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
    WHERE ${whereParts.join(' AND ')}
    ORDER BY e.expense_date DESC, e.id DESC
  `;

  const rows = await db.all<Record<string, unknown>>(sql, ...params);
  const expenses = rows.map(mapExpenseRow);

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  let totalAmount = 0;
  let currentMonthAmount = 0;

  const catMap = new Map<string, { count: number; totalAmount: number }>();
  const scopeMap = new Map<ExpenseScope, { count: number; totalAmount: number }>();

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

  const categoryRecap: ExpenseCategoryRecap[] = Array.from(catMap.entries())
    .map(([category, stat]) => ({ category, count: stat.count, totalAmount: stat.totalAmount }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  const scopeRecap: ExpenseScopeRecap[] = Array.from(scopeMap.entries()).map(
    ([expenseScope, stat]) => ({
      expenseScope,
      label: EXPENSE_SCOPE_LABELS[expenseScope],
      count: stat.count,
      totalAmount: stat.totalAmount,
    })
  );

  return {
    expenses,
    allowedScopes,
    summary: {
      totalAmount,
      transactionCount: expenses.length,
      currentMonthAmount,
      averageAmount: expenses.length > 0 ? Math.round(totalAmount / expenses.length) : 0,
    },
    categoryRecap,
    scopeRecap,
  };
}

function drawPdfKopSurat(
  doc: PDFKit.PDFDocument,
  school: SchoolProfile,
  margin: number,
  topY: number
): number {
  const pageWidth = doc.page.width - margin * 2;
  const logoBuf = decodeDataUriBuffer(school.logoData);
  if (logoBuf) {
    try {
      doc.image(logoBuf, margin, topY, { width: 50, height: 50 });
    } catch {
      // ignore unsupported logo
    }
  }

  const kopLine1 = [
    school.address?.trim(),
    school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : '',
    school.phone?.trim() ? `Telp: ${school.phone.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const kopLine2 = [school.email?.trim(), school.website?.trim()].filter(Boolean).join(' | ');

  if (school.foundationName?.trim()) {
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#334155')
      .text(school.foundationName.trim().toUpperCase(), margin + 56, topY + 2, {
        align: 'center',
        width: pageWidth - 56,
      });
  }
  if (school.schoolName?.trim()) {
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor('#0F172A')
      .text(school.schoolName.trim().toUpperCase(), margin + 56, topY + 15, {
        align: 'center',
        width: pageWidth - 56,
      });
  }
  if (kopLine1 || kopLine2) {
    doc.font('Helvetica').fontSize(8).fillColor('#475569');
    if (kopLine1) {
      doc.text(kopLine1, margin + 56, topY + 33, { align: 'center', width: pageWidth - 56 });
    }
    if (kopLine2) {
      doc.text(kopLine2, margin + 56, topY + 44, { align: 'center', width: pageWidth - 56 });
    }
  }

  const lineY = topY + 58;
  doc
    .moveTo(margin, lineY)
    .lineTo(doc.page.width - margin, lineY)
    .lineWidth(2)
    .strokeColor('#0F172A')
    .stroke();
  doc
    .moveTo(margin, lineY + 3)
    .lineTo(doc.page.width - margin, lineY + 3)
    .lineWidth(0.75)
    .strokeColor('#64748B')
    .stroke();

  return lineY + 14;
}

function drawExpenseValidationSignatures(
  doc: PDFKit.PDFDocument,
  school: SchoolProfile,
  treasurerLabel: string,
  treasurerName: string,
  treasurerNip: string,
  treasurerSignatureData: string | null,
  dateCityText: string,
  startY: number,
  margin: number
) {
  const leftX = margin + 18;
  const rightX = doc.page.width - margin - 200;

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#0F172A')
    .text('Mengetahui & Menyetujui,', leftX, startY)
    .text('Kepala Sekolah', leftX, startY + 13);

  doc
    .text(dateCityText, rightX, startY)
    .text(treasurerLabel, rightX, startY + 13);

  const hmSigBuf = decodeDataUriBuffer(school.headmasterSignatureData);
  const stampBuf = decodeDataUriBuffer(school.stampData);
  const trSigBuf = decodeDataUriBuffer(treasurerSignatureData || school.treasurerSignatureData);

  const geo = computePdfSignatureGeometry(school.signatureLayout, {
    leftX,
    rightX,
    areaTopY: startY + 26,
    hasStamp: Boolean(stampBuf),
    hasHmSig: Boolean(hmSigBuf),
    hasTrSig: Boolean(trSigBuf),
  });

  const nameY = startY + 26 + geo.blockHeight + 2;
  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#0F172A')
    .text(school.headmasterName, leftX, nameY)
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#334155')
    .text(school.headmasterNip, leftX, nameY + 13);

  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#0F172A')
    .text(treasurerName, rightX, nameY)
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#334155')
    .text(treasurerNip || (treasurerName ? '-' : ''), rightX, nameY + 13);

  // Draw stamp and signatures AFTER text so they sit above the text layer like a real document
  if (stampBuf && geo.stamp) {
    try {
      doc.image(stampBuf, geo.stamp.x, geo.stamp.y, {
        fit: [geo.stamp.size, geo.stamp.size],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
  if (hmSigBuf && geo.headmasterSig) {
    try {
      doc.image(hmSigBuf, geo.headmasterSig.x, geo.headmasterSig.y, {
        fit: [geo.headmasterSig.width, geo.headmasterSig.height],
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
  if (trSigBuf && geo.treasurerSig) {
    try {
      doc.image(trSigBuf, geo.treasurerSig.x, geo.treasurerSig.y, {
        fit: [geo.treasurerSig.width, geo.treasurerSig.height],
        valign: 'center',
      });
    } catch {
      // ignore
    }
  }
}

export async function generateExpenseReceiptPdfBuffer(
  expense: ExpenseRecord,
  school: SchoolProfile
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const margin = 38;
    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat(doc, school, margin, 32);

    // Outer border for official Kwitansi / Bukti Kas Keluar
    const boxTop = y;
    doc
      .font('Helvetica-Bold')
      .fontSize(12.5)
      .fillColor('#0F172A')
      .text('BUKTI KAS KELUAR / KWITANSI PENGELUARAN', margin, y + 4, {
        align: 'center',
        width: pageWidth,
      });
    y += 22;

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#475569')
      .text(
        `No. Bukti: ${expense.voucherNo}   |   Pos Anggaran: ${EXPENSE_SCOPE_LABELS[expense.expenseScope]}`,
        margin,
        y,
        { align: 'center', width: pageWidth }
      );
    y += 22;

    // Metadata grid
    doc
      .roundedRect(margin, y, pageWidth, 168, 6)
      .fillAndStroke('#F8FAFC', '#CBD5E1');

    const labelX = margin + 14;
    const valX = margin + 150;
    const valWidth = pageWidth - 166;
    let rowY = y + 14;

    const drawField = (label: string, value: string, bold = false) => {
      doc.font('Helvetica').fontSize(9.5).fillColor('#475569').text(label, labelX, rowY);
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9.5)
        .fillColor('#0F172A')
        .text(`: ${value}`, valX, rowY, { width: valWidth });
      rowY += 22;
    };

    drawField('Tanggal Transaksi', formatDateIndonesian(expense.expenseDate));
    drawField('Dibayarkan Kepada', expense.recipientName, true);
    drawField('Pos Dana / Role', EXPENSE_SCOPE_LABELS[expense.expenseScope]);
    drawField('Kategori Pengeluaran', expense.category);
    drawField('Metode Pembayaran', expense.paymentMethod);
    drawField('Untuk Keperluan', expense.title, true);

    y += 180;

    // Notes bar if present
    if (expense.notes) {
      doc
        .roundedRect(margin, y, pageWidth, 42, 6)
        .fillAndStroke('#FFFFFF', '#CBD5E1');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#475569')
        .text('Catatan Tambahan:', margin + 12, y + 8);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(expense.notes, margin + 12, y + 20, { width: pageWidth - 24, ellipsis: true });
      y += 54;
    }

    // Amount + Terbilang Box
    doc
      .roundedRect(margin, y, pageWidth, 66, 6)
      .fillAndStroke('#EEF2FF', '#6366F1');
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#312E81')
      .text('JUMLAH PEMBAYARAN', margin + 14, y + 12);
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor('#0F172A')
      .text(formatRupiah(expense.amount), margin + 14, y + 26);

    const terbilang = numberToIndonesianWords(expense.amount);
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#475569')
      .text('TERBILANG', margin + 215, y + 12);
    doc
      .font('Helvetica-Oblique')
      .fontSize(10)
      .fillColor('#1E293B')
      .text(`"${terbilang}"`, margin + 215, y + 27, { width: pageWidth - 230 });

    y += 84;

    // Validation Status Bar
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#475569')
      .text(
        `Dicatat oleh: ${expense.recordedByName}   ·   Dokumen sah dengan validasi tanda tangan Kepala Sekolah & Bendahara.`,
        margin,
        y,
        { align: 'center', width: pageWidth }
      );

    y += 28;

    drawExpenseValidationSignatures(
      doc,
      school,
      `Bendahara (${EXPENSE_SCOPE_LABELS[expense.expenseScope]})`,
      expense.recordedByName || school.mainTreasurerName,
      expense.recordedByNip && expense.recordedByNip !== '-'
        ? expense.recordedByNip
        : school.mainTreasurerNip,
      expense.recordedBySignatureData,
      school.city?.trim()
        ? `${school.city.trim()}, ${formatDateIndonesian(expense.expenseDate)}`
        : formatDateIndonesian(expense.expenseDate),
      y,
      margin
    );

    // Subtle cut line below voucher
    const footerY = Math.max(boxTop + 470, y + 120);
    doc
      .moveTo(margin, footerY)
      .lineTo(doc.page.width - margin, footerY)
      .dash(4, { space: 4 })
      .lineWidth(0.75)
      .strokeColor('#CBD5E1')
      .stroke()
      .undash();

    doc.end();
  });
}

export function generateExpenseRecapExcelBuffer(
  expenses: ExpenseRecord[],
  categoryRecap: ExpenseCategoryRecap[],
  scopeRecap: ExpenseScopeRecap[],
  school: SchoolProfile,
  titleLabel: string,
  periodLabel: string
): Buffer {
  const wb = XLSX.utils.book_new();
  const totalAmount = expenses.reduce((sum, e) => sum + e.amount, 0);

  // Sheet 1: Rekap Ringkasan
  const summaryRows: unknown[][] = [
    ...(school.schoolName?.trim() ? [[school.schoolName.trim().toUpperCase()]] : []),
    [titleLabel],
    [`Periode / Filter: ${periodLabel}`],
    [`Dicetak: ${formatDateIndonesian()}`],
    [],
    ['RINGKASAN PER POS DANA'],
    ['Pos Anggaran', 'Jumlah Transaksi', 'Total Pengeluaran (Rp)'],
    ...scopeRecap.map((s) => [s.label, s.count, s.totalAmount]),
    ['TOTAL KESELURUHAN', expenses.length, totalAmount],
    [],
    ['RINGKASAN PER KATEGORI PENGELUARAN'],
    ['Kategori', 'Jumlah Transaksi', 'Total Pengeluaran (Rp)'],
    ...categoryRecap.map((c) => [c.category, c.count, c.totalAmount]),
    ['TOTAL', expenses.length, totalAmount],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 20 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Pengeluaran');

  // Sheet 2: Rincian Transaksi
  const detailRows: unknown[][] = [
    [
      'No',
      'No. Bukti',
      'Tanggal',
      'Pos Dana',
      'Kategori',
      'Uraian Pengeluaran',
      'Penerima / Vendor',
      'Metode Pembayaran',
      'Dicatat Oleh',
      'Nominal (Rp)',
      'Catatan',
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
      e.notes || '-',
    ]),
    ['', '', '', '', '', 'TOTAL PENGELUARAN', '', '', '', totalAmount, ''],
  ];

  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  wsDetail['!cols'] = [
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
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Rincian Transaksi');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export async function generateExpenseRecapPdfBuffer(
  expenses: ExpenseRecord[],
  categoryRecap: ExpenseCategoryRecap[],
  school: SchoolProfile,
  signer: AuthenticatedUser,
  titleLabel: string,
  periodLabel: string,
  scopeLabel: string
): Promise<Buffer> {
  const isAdmin = signer.role === 'super_admin';
  const signerSigRow = isAdmin
    ? undefined
    : await db.get<{ signature_data: string | null }>(
        'SELECT signature_data FROM users WHERE id = ?',
        signer.id
      );

  return new Promise((resolve, reject) => {
    const margin = 36;
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - margin * 2;
    let y = drawPdfKopSurat(doc, school, margin, 28);

    doc
      .font('Helvetica-Bold')
      .fontSize(11.5)
      .fillColor('#0F172A')
      .text(titleLabel.toUpperCase(), margin, y, { align: 'center', width: pageWidth });
    y += 16;

    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#475569')
      .text(`Pos Dana: ${scopeLabel}   |   Periode: ${periodLabel}`, margin, y, {
        align: 'center',
        width: pageWidth,
      });
    y += 18;

    const cols = [
      { label: 'No', width: 28, align: 'center' as const },
      { label: 'No. Bukti', width: 112, align: 'left' as const },
      { label: 'Tanggal', width: 68, align: 'center' as const },
      { label: 'Pos Dana', width: 96, align: 'left' as const },
      { label: 'Kategori', width: 112, align: 'left' as const },
      { label: 'Uraian & Penerima', width: 204, align: 'left' as const },
      { label: 'Metode', width: 64, align: 'center' as const },
      { label: 'Nominal', width: 86, align: 'right' as const },
    ];

    const drawHeader = (startY: number) => {
      doc.rect(margin, startY, pageWidth, 22).fill('#0F172A');
      let x = margin;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
      for (const c of cols) {
        doc.text(c.label, x + 4, startY + 7, { width: c.width - 8, align: c.align });
        x += c.width;
      }
      return startY + 22;
    };

    y = drawHeader(y);

    if (expenses.length === 0) {
      doc.rect(margin, y, pageWidth, 26).strokeColor('#CBD5E1').stroke();
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748B')
        .text('Tidak ada data pengeluaran sesuai filter laporan.', margin + 8, y + 8);
      y += 26;
    } else {
      expenses.forEach((exp, idx) => {
        if (y > doc.page.height - 155) {
          doc.addPage({ size: 'A4', layout: 'landscape', margin });
          y = drawHeader(margin);
        }
        const rowH = 24;
        if (idx % 2 === 1) {
          doc.rect(margin, y, pageWidth, rowH).fill('#F8FAFC');
        }
        doc
          .moveTo(margin, y + rowH)
          .lineTo(margin + pageWidth, y + rowH)
          .lineWidth(0.5)
          .strokeColor('#CBD5E1')
          .stroke();

        const vals = [
          String(idx + 1),
          exp.voucherNo,
          exp.expenseDate,
          EXPENSE_SCOPE_LABELS[exp.expenseScope],
          exp.category,
          `${exp.title} — ${exp.recipientName}`,
          exp.paymentMethod,
          formatRupiah(exp.amount),
        ];

        let x = margin;
        doc.font('Helvetica').fontSize(7.8).fillColor('#0F172A');
        cols.forEach((c, ci) => {
          doc.text(vals[ci], x + 4, y + 8, {
            width: c.width - 8,
            align: c.align,
            lineBreak: false,
            ellipsis: true,
          });
          x += c.width;
        });
        y += rowH;
      });
    }

    const grandTotal = expenses.reduce((sum, e) => sum + e.amount, 0);
    doc.rect(margin, y, pageWidth, 24).fill('#E2E8F0');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#0F172A')
      .text(
        `TOTAL PENGELUARAN (${expenses.length} TRANSAKSI · ${categoryRecap.length} KATEGORI)`,
        margin + 8,
        y + 7
      )
      .text(formatRupiah(grandTotal), margin + pageWidth - 94, y + 7, {
        width: 86,
        align: 'right',
      });
    y += 34;

    if (y > doc.page.height - 150) {
      doc.addPage({ size: 'A4', layout: 'landscape', margin });
      y = margin + 10;
    }

    drawExpenseValidationSignatures(
      doc,
      school,
      isAdmin ? 'Bendahara Utama' : `Bendahara (${scopeLabel})`,
      isAdmin ? school.mainTreasurerName : signer.name,
      isAdmin ? school.mainTreasurerNip : signer.nipNiy,
      isAdmin ? null : signerSigRow?.signature_data ?? null,
      school.city?.trim()
        ? `${school.city.trim()}, ${formatDateIndonesian()}`
        : formatDateIndonesian(),
      y,
      margin
    );

    doc.end();
  });
}
