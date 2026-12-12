/**
 * G3 S10a: decided approval requests for the decided-approvals Screen
 * (ui/gallery/screens/ApprovalsDecided.vue), newest first. Synthetic only.
 * Pure data, no import from outside sample/.
 *
 * Each field is one the list shows of the server's InboxRow
 * (agent-tools/viewTypes.ts; GET /api/approvals?kind=all&status=decided):
 * the request's id, its document's type and name, the party, the total,
 * when it was asked, its status, the action, and who decided and when.
 */
import { PARTIES, VN_PARTIES } from './company';

export interface DecidedRequest {
  /** APR-…, the request. */
  id: string;
  /** The document's type, in words (the app reads them from lib/docTypes). */
  docType: string;
  /** The document's name. */
  doc: string;
  /** The customer or supplier; '' for a journal entry. */
  party: string;
  /** The document's total, a decimal string, in the company's currency. */
  total: string;
  /** The document's date (YYYY-MM-DD). */
  date: string;
  status: 'approved' | 'rejected';
  /** Post, or cancel a posted document. */
  action: 'submit' | 'cancel';
  /** Who decided. */
  decidedBy: string;
}

const KINDS = [
  ['Journal entry', 'JV', null],
  ['Payment received', 'PAY', 'customer'],
  ['Payment made', 'PAY', 'supplier'],
  ['Sales invoice', 'SINV', 'customer'],
  ['Purchase invoice', 'PINV', 'supplier'],
  ['Credit note', 'SINV', 'customer'],
] as const;

interface Book {
  customers: readonly string[];
  suppliers: readonly string[];
  owner: string;
  /** Whole đồng (0) or cents (2). */
  decimals: 0 | 2;
}

/** 86 decisions, newest first, about nine a day back from 2026-12-12. */
function decided(b: Book): DecidedRequest[] {
  return Array.from({ length: 86 }, (_, i) => {
    const [docType, prefix, side] = KINDS[i % KINDS.length];
    const list =
      side === 'customer'
        ? b.customers
        : side === 'supplier'
        ? b.suppliers
        : [];
    const base = ((i * 7919) % 90000) + 400;
    return {
      id: `APR-${1067 - i}`,
      docType,
      doc: `${prefix}-${1418 - i}`,
      party: list.length ? list[i % list.length] : '',
      total: b.decimals === 0 ? String(base * 1000) : (base / 10).toFixed(2),
      date: `2026-12-${String(12 - Math.floor(i / 9)).padStart(2, '0')}`,
      status: i === 7 || i === 23 ? 'rejected' : 'approved',
      action: i === 40 ? 'cancel' : 'submit',
      decidedBy: b.owner,
    };
  });
}

/** The Vietnamese sample company's (VND). */
export const DECIDED_VN = decided({
  customers: [
    VN_PARTIES.customer,
    'Cửa hàng Hoa Sen Nhỏ (sample)',
    'Tiệm Bánh Sớm Mai (sample)',
    'Trần Thị Bích (sample)',
    'Nhà hàng Mây Chiều (sample)',
  ],
  suppliers: [
    VN_PARTIES.supplier,
    'Công ty TNHH Bao Bì Lục Bình (sample)',
    'Văn phòng cho thuê Ngõ Trúc (sample)',
  ],
  owner: VN_PARTIES.owner,
  decimals: 0,
});

/** The US sample company's (USD). */
export const DECIDED_US = decided({
  customers: [
    PARTIES.customer,
    'Corner Pantry Co-op (sample)',
    'Pine Hollow Bakery (sample)',
  ],
  suppliers: [
    PARTIES.supplier,
    'Riverside Packaging (sample)',
    'Oak Street Rentals (sample)',
  ],
  owner: PARTIES.owner,
  decimals: 2,
});

/** A party name as long as real ones get (the long-names state). */
export const LONG_PARTY =
  'Công ty Cổ phần Thương mại Dịch vụ Xuất Nhập Khẩu Phương Nam Xanh (sample)';
/** A company name as long as real ones get. */
export const LONG_COMPANY =
  'Công ty Trách nhiệm Hữu hạn Thương mại và Dịch vụ Xuất Nhập Khẩu Phương Nam Xanh (sample)';
