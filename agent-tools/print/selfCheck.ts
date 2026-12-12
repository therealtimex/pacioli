/**
 * A built app can print (#6, lead tools-task r5): renders a fixed,
 * synthetic Vietnamese invoice (ơ, ư, ạ) with the bundled fonts only, and
 * fails if a font file, its licence or a PDF package is missing, or if any
 * other font would be needed. plugin/build.mjs runs it in the staged app
 * (PACIOLI_PRINT_SELF_CHECK=1 through server/start.js); the suite runs it
 * too (testPrintPdfVietnam).
 */
import fs from 'fs';
import path from 'path';
import { BUNDLED_FONT_DIR, pdfLibEngine } from './pdfEngine';
import { PrintModel, PrintParty } from './printModel';

export const BUNDLED_FONT_FILES = [
  'NotoSans-Regular.ttf',
  'NotoSans-Bold.ttf',
  'OFL.txt',
];

const party: PrintParty = {
  name: 'Công ty Thử Nghiệm Phương Bạch',
  taxId: null,
  email: null,
  phone: null,
  address: {
    name: 'check',
    addressLine1: 'Số 1 Đường Thử Nghiệm',
    addressLine2: null,
    city: null,
    state: 'Hồ Chí Minh',
    postalCode: '700000',
    country: 'Vietnam',
    lines: ['Số 1 Đường Thử Nghiệm', 'Hồ Chí Minh 700000', 'Vietnam'],
    formatted: 'Số 1 Đường Thử Nghiệm, Hồ Chí Minh 700000, Vietnam',
    format: 'vn',
  },
  addressSource: 'current',
};

const MODEL: PrintModel = {
  schemaName: 'SalesInvoice',
  name: 'CHECK-0001',
  title: 'Sales Invoice',
  language: 'en',
  status: 'draft',
  watermark: 'DRAFT',
  date: '2026-01-01',
  dueDate: null,
  currency: 'VND',
  exchangeRate: null,
  company: { ...party, name: 'Công ty TNHH Mẫu Thử' },
  party,
  lines: [
    {
      item: 'Dịch vụ tư vấn hợp đồng',
      description: null,
      quantity: 1,
      unit: null,
      rate: '1000000',
      entered: null,
      discount: null,
      amount: '1000000',
      tax: 'VAT-10-OUT',
    },
  ],
  taxes: [{ account: '33311', rate: 10, amount: '100000' }],
  totals: {
    netTotal: '1000000',
    discount: null,
    grandTotal: '1100000',
    outstanding: null,
    outstandingCurrency: null,
  },
  vatInvoice: null,
  returnAgainst: null,
  order: null,
  payment: null,
  terms: null,
  contentHash: 'self-check',
  numberStyle: { locale: 'vi-VN', decimals: 0 },
};

export async function printSelfCheck() {
  const missing = BUNDLED_FONT_FILES.filter(
    (f) => !fs.existsSync(path.join(BUNDLED_FONT_DIR, f))
  );
  if (missing.length)
    throw new Error(`print self-check: missing ${missing.join(', ')}`);
  const out = await pdfLibEngine.render(MODEL, { fontDirs: [] });
  const shown = out.texts.join('\n');
  const problems = [
    Buffer.from(out.bytes.slice(0, 5)).toString() === '%PDF-'
      ? ''
      : 'not a PDF',
    out.fonts.join() === 'NotoSans-Regular.ttf,NotoSans-Bold.ttf'
      ? ''
      : `fonts ${out.fonts.join(', ')}`,
    ...['ơ', 'ư', 'ạ'].map((c) => (shown.includes(c) ? '' : `${c} not drawn`)),
  ].filter(Boolean);
  if (problems.length)
    throw new Error(`print self-check: ${problems.join('; ')}`);
  return { pages: out.pages, bytes: out.bytes.length, fonts: out.fonts };
}

if (process.env.PACIOLI_PRINT_SELF_CHECK === '1') {
  printSelfCheck().then(
    // eslint-disable-next-line no-console
    (r) => console.log(`print self-check ok ${JSON.stringify(r)}`),
    (e: Error) => {
      // eslint-disable-next-line no-console
      console.error(e.message);
      process.exit(1);
    }
  );
}
