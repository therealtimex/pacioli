/**
 * Task fa2b (issue 246 round 2b): what the backend gives the Fixed asset
 * register page's match screen, and fa1's words now that the match exists.
 *
 * - Lead's amendment 9: every line field the fingerprint covers is served
 *   (donorRestriction and allocationSchedule, null when the line has none).
 * - POSTED_ACTION points to the page, names who matches (the owner or a
 *   named approver, never the agent, a viewer or a Delegate), and keeps
 *   the conservative accountant route.
 * - Q1: the UNLINKED_DEPRECIATION draft warning says the order: discard
 *   the draft, then match (owner or named approver) or correct, then draft
 *   again. A warning, never a refusal.
 *
 * Synthetic values only (shared rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import type { EntryContent } from 'models/fixedAssets/matches';
import {
  POSTED_ACTION,
  unlinkedDepreciationWords,
} from 'models/fixedAssets/reconciliation';
import { contentOut } from '../tools/fixedAssets';

const fyo = getTestFyo();

function content(
  lines: Partial<EntryContent['lines'][number]>[]
): EntryContent {
  return {
    name: 'JV-0003',
    exists: true,
    date: '2026-03-31',
    entryType: 'Journal Entry',
    submitted: true,
    cancelled: false,
    userRemark: 'Khấu hao tháng 3',
    remarkEn: '',
    referenceNumber: 'BTKH-03',
    referenceDate: '2026-03-31',
    lines: lines.map((l) => ({
      account: '2141',
      debit: fyo.pesa(0),
      credit: fyo.pesa(0),
      party: '',
      costCenter: '',
      project: '',
      donorRestriction: '',
      allocationSchedule: '',
      fixedAsset: '',
      ...l,
    })),
    rows: [],
    fingerprint: 'f'.repeat(64),
  };
}

test('amendment 9: the fund dimensions the fingerprint covers are served', (t) => {
  const out = contentOut(
    content([
      {
        account: '6422',
        debit: fyo.pesa(2000000),
        donorRestriction: 'QUY-HB-01',
      },
      {
        account: '2141',
        credit: fyo.pesa(2000000),
        allocationSchedule: 'PB-0007',
      },
    ])
  );
  t.deepEqual(
    out.lines.map((l) => [l.account, l.donorRestriction, l.allocationSchedule]),
    [
      ['6422', 'QUY-HB-01', null],
      ['2141', null, 'PB-0007'],
    ],
    'each line gives both, null when it has none'
  );
  t.deepEqual(
    Object.keys(out.lines[0]),
    [
      'account',
      'debit',
      'credit',
      'party',
      'costCenter',
      'project',
      'donorRestriction',
      'allocationSchedule',
      'fixedAsset',
    ],
    'every fingerprinted line field, in a fixed order'
  );
  t.deepEqual(
    [
      out.date,
      out.entryType,
      out.userRemark,
      out.referenceNumber,
      out.referenceDate,
      out.fingerprint,
    ],
    [
      '2026-03-31',
      'Journal Entry',
      'Khấu hao tháng 3',
      'BTKH-03',
      '2026-03-31',
      'f'.repeat(64),
    ],
    'the head as before'
  );
  t.end();
});

test("fa1's posted-entry action: the page, who matches, and the accountant's way kept", (t) => {
  const en = POSTED_ACTION.en;
  t.ok(
    en.includes(
      'the owner or a named approver can match them to an asset on the Fixed asset register page'
    ),
    'en: the page and who'
  );
  t.ok(
    en.includes("the entries themselves don't change"),
    'en: the entry never changes'
  );
  t.ok(
    en.includes(
      'if their period is still open and nothing filed relies on them, an accountant may cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several)'
    ),
    'en: the conservative way kept'
  );
  t.ok(
    en.includes('leave this account unreconciled'),
    'en: never green meanwhile'
  );
  t.notOk(
    /agent|Delegate|viewer|cashier|in a review/i.test(en),
    'en: no one else matches; the old "in a review" is gone'
  );
  const vi = POSTED_ACTION.vi;
  t.ok(
    vi.includes(
      'chủ doanh nghiệp hoặc người duyệt được chỉ định có thể đối chiếu chúng với tài sản trên trang Sổ tài sản cố định'
    ),
    'vi: the page and who'
  );
  t.ok(
    vi.includes('bản thân các bút toán không thay đổi'),
    'vi: the entry never changes'
  );
  t.ok(
    vi.includes(
      'kế toán có thể hủy và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản)'
    ),
    'vi: the conservative way kept'
  );
  t.ok(vi.includes('trạng thái chưa đối chiếu'), 'vi: unreconciled meanwhile');
  t.notOk(
    vi.includes('qua một bước rà soát'),
    'vi: the old "in a review" is gone'
  );
  t.end();
});

test('Q1: the draft warning says discard, then match or correct, then draft again', (t) => {
  const w = unlinkedDepreciationWords(
    fyo,
    { name: 'TS-A', openingDate: null, inServiceDate: '2026-02-01' },
    '2141',
    [
      {
        schemaName: 'JournalEntry',
        name: 'JV-0003',
        date: '2026-03-31',
        amount: fyo.pesa(2000000),
      },
    ]
  );
  const order = (s: string, parts: string[]) =>
    parts.every((p) => s.includes(p)) &&
    parts.every((p, i) => i === 0 || s.indexOf(parts[i - 1]) < s.indexOf(p));
  t.ok(
    order(w.en, [
      "don't post this draft",
      'First discard it: while it is open, it blocks matching.',
      'the owner or a named approver can match them to the asset on the Fixed asset register page',
      'an accountant may cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several), if their period is still open',
      'Then draft the depreciation again.',
    ]),
    'en: in that order'
  );
  t.ok(
    order(w.vi, [
      'đừng ghi sổ bản nháp này',
      'Trước hết hãy hủy bản nháp',
      'chủ doanh nghiệp hoặc người duyệt được chỉ định có thể đối chiếu chúng với tài sản trên trang Sổ tài sản cố định',
      'kế toán có thể hủy chúng và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản)',
      'Rồi lập lại bản nháp khấu hao.',
    ]),
    'vi: in that order'
  );
  t.notOk(
    /agent|Delegate|viewer|cashier/i.test(w.en),
    'en: no one else matches'
  );
  t.end();
});
