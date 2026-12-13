/**
 * G3 S10b: a document's source files, as GET /api/view/sources lists them
 * (lib/sources.ts SourceFile) and the history that says who attached each.
 * The picture is a drawn sample receipt (an SVG, inline), not a photo of a
 * real one. Synthetic only.
 */
import type { SourceFile } from '../../src/lib/sources';

/**
 * A sample file's SHA-256: 64 hex digits, made up and built when drawn.
 * The gallery's published files hold no token-shaped string (check.cjs
 * refuses a run of 32 hex digits), so the digits aren't written out here;
 * on screen they look as a real file's do, the length that has to wrap.
 */
export function sampleSha(seed: number): string {
  let x = seed >>> 0 || 1;
  let out = '';
  for (let i = 0; i < 64; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out += ((x >>> 16) & 15).toString(16);
  }
  return out;
}

/** The supplier's invoice, as a PDF. */
export const PDF_FILE: SourceFile = {
  fileName: 'PINV-1199 Nong trai Doi Thong.pdf',
  mediaType: 'application/pdf',
  bytes: 48212,
  sha256: sampleSha(1199),
};

/** A phone photo of the paper receipt. */
export const PHOTO_FILE: SourceFile = {
  fileName: 'hoa-don-PINV-1199.jpg',
  mediaType: 'image/jpeg',
  bytes: 182345,
  sha256: sampleSha(1412),
};

/** A spreadsheet the agent attached: it can be saved, not viewed. */
export const SHEET_FILE: SourceFile = {
  fileName: 'bang-ke-thang-11.xlsx',
  mediaType:
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  bytes: 9310,
  sha256: sampleSha(1130),
};

/** "attach_source by <agent>: <reason>", as the history records it. */
export const ATTACHED_NOTE =
  'attach_source by books-agent: the supplier’s invoice for PINV-1199';
export const ATTACHED_AT = '2026-12-11T09:20:00.000Z';

/**
 * The drawn sample receipt, as an image address. Its colours are the
 * picture's own, as a photo's are (paper and ink), not the UI's: an image
 * can't read the page's theme tokens, so they are plain named colours.
 */
export const RECEIPT_PICTURE = `data:image/svg+xml,${encodeURIComponent(
  [
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480">',
    '<rect width="360" height="480" fill="linen"/>',
    '<rect x="30" y="20" width="300" height="440" fill="white" stroke="silver"/>',
    '<g font-family="sans-serif" fill="dimgray">',
    '<text x="180" y="62" font-size="18" text-anchor="middle" font-weight="bold">HÓA ĐƠN (sample)</text>',
    '<text x="180" y="88" font-size="13" text-anchor="middle">Nông trại Đồi Thông (sample)</text>',
    '<text x="50" y="130" font-size="13">Số: PINV-1199</text>',
    '<text x="50" y="152" font-size="13">Ngày: 2026-11-28</text>',
    '<line x1="50" y1="170" x2="310" y2="170" stroke="darkgray"/>',
    '<text x="50" y="196" font-size="13">Cà phê nhân Robusta, 650 kg</text>',
    '<text x="310" y="196" font-size="13" text-anchor="end">32,536,364</text>',
    '<text x="50" y="220" font-size="13">VAT 10%</text>',
    '<text x="310" y="220" font-size="13" text-anchor="end">3,253,636</text>',
    '<line x1="50" y1="238" x2="310" y2="238" stroke="darkgray"/>',
    '<text x="50" y="264" font-size="15" font-weight="bold">Tổng cộng</text>',
    '<text x="310" y="264" font-size="15" text-anchor="end" font-weight="bold">35,790,000</text>',
    '<text x="180" y="420" font-size="11" text-anchor="middle" fill="gray">A drawn sample, not a real receipt</text>',
    '</g></svg>',
  ].join('')
)}`;
