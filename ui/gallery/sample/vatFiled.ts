/**
 * Issue 403: synthetic filed VAT returns, as the vat-filed view gives them
 * (agent-tools/vat/setVatFiled.ts).
 */
import type { VatFiledPage } from '../../src/lib/vatFiled';
import type { FiledCanBe } from '../../src/lib/vatFiledFor';

const NO_ASKS = { '24a': false, '37': null, '38': null };
export const FILED_NONE: VatFiledPage = {
  period: '2026-08',
  ended: true,
  to: '2026-08-31',
  today: '2026-10-05',
  dueOn: '2026-09-21',
  only43: false,
  record: null,
  leftOut: null,
  overlaps: null,
  notAPeriod: false,
  before: null,
  now: { net: '50000000.00', asks: { ...NO_ASKS, '24a': true } },
  then: null,
  difference: null,
};
/** 33 million of VAT paid at customs was in [24a]. */
export const FILED: VatFiledPage = {
  ...FILED_NONE,
  record: {
    record: 1,
    filedOn: '2026-09-18',
    figures: { '40': '17000000', '43': '0', '24a': '33000000' },
    by: 'Lan Nguyen',
  },
  then: FILED_NONE.now,
  difference: {
    net: '-33000000.00',
    imports: '-33000000.00',
    rest: '0.00',
  },
};
/** Customs slips that the filed [24a] doesn't tell. */
export const FILED_SLIPS: VatFiledPage = {
  ...FILED,
  slips: [
    {
      slip: '107000000001/VND0001234',
      declaration: '107000000001',
      slipNo: 'VND0001234',
      day: '2026-08-05',
      vat: '17000000.00',
      elsewhere: '0.00',
      atMost: '17000000.00',
      answer: null,
    },
    {
      slip: '107000000002/VND0001301',
      declaration: '107000000002',
      slipNo: 'VND0001301',
      day: '2026-08-19',
      vat: '40000000.00',
      elsewhere: '7000000.00',
      atMost: '33000000.00',
      answer: null,
    },
  ],
};
export const FILED_SLIPS_SAID: VatFiledPage = {
  ...FILED_SLIPS,
  slips: FILED_SLIPS.slips!.map((s, k) => ({
    ...s,
    answer: k ? '0' : '17000000',
  })),
};
/** The owner knew one of them. */
export const FILED_SLIPS_ONE: VatFiledPage = {
  ...FILED_SLIPS,
  slips: FILED_SLIPS.slips!.map((s, k) => ({
    ...s,
    answer: k ? null : '17000000',
  })),
};
/** More of the difference than customs explains. */
export const FILED_WRONG: VatFiledPage = {
  ...FILED,
  record: {
    ...FILED.record!,
    figures: { '40': '1700000', '43': '0', '24a': '33000000' },
  },
  difference: {
    net: '-48300000.00',
    imports: '-33000000.00',
    rest: '-15300000.00',
  },
};
export const FILED_TWICE: VatFiledPage = {
  ...FILED,
  record: {
    record: 2,
    filedOn: '2026-10-02',
    figures: { '40': '19000000', '43': '0', '24a': '31000000' },
    by: 'Lan Nguyen',
    first: {
      record: 1,
      filedOn: '2026-09-18',
      figures: { '40': '17000000', '43': '0', '24a': '33000000' },
    },
  },
  difference: {
    net: '-31000000.00',
    imports: '-31000000.00',
    rest: '0.00',
  },
};
export const FILED_BEFORE_MISSING: VatFiledPage = {
  ...FILED_NONE,
  before: '2026-07',
  now: {
    net: '-12000000.00',
    asks: { '24a': true, '37': null, '38': '30000000.00' },
  },
};
/** Its [38] has 3 million more than Pacioli named for it. */
export const FILED_HIGHER: VatFiledPage = {
  ...FILED_NONE,
  record: {
    record: 1,
    filedOn: '2026-09-18',
    figures: { '40': '0', '43': '45000000', '38': '33000000' },
    by: 'Lan Nguyen',
  },
  then: {
    net: '-12000000.00',
    asks: { '24a': false, '37': null, '38': '30000000.00' },
    most: { '37': '0.00', '38': '30000000.00' },
  },
};
export const FILED_ONLY_43: VatFiledPage = {
  ...FILED_NONE,
  period: '2026-06',
  to: '2026-06-30',
  dueOn: '2026-07-20',
  only43: true,
  now: null,
};
export const FILED_LEFT_OUT: VatFiledPage = {
  ...FILED_NONE,
  leftOut: 'mismatch',
};
export const FILED_OVERLAPS: VatFiledPage = {
  ...FILED_NONE,
  overlaps: '2026-Q3',
  now: null,
};
export const FILED_UNREAD: VatFiledPage = { ...FILED_NONE, now: null };

/** What a filed [37] or [38] was for: documents of July and August. */
const doc = (
  k: number,
  no: string,
  party: string,
  day: string,
  most: number,
  more: Partial<FiledCanBe> = {}
): FiledCanBe => ({
  of: `PurchaseInvoice/PINV-10${String(k).padStart(2, '0')}`,
  period: day.slice(0, 7),
  way: 'favour',
  most: `${most}.00`,
  left: `${most}.00`,
  on: [],
  paper: { no, party, day },
  places: {
    can: ['own', 'unrecorded', 'none', 'cannot'],
    unrecorded: ['2026-09'],
  },
  ...more,
});
const SALE = doc(
  20,
  '1C26TAA 0000077',
  'Hoa Sen Trading',
  '2026-07-28',
  1000000,
  {
    of: 'SalesInvoice/SINV-1020',
    way: 'against',
    places: { can: ['own', 'unrecorded', 'none'], unrecorded: ['2026-09'] },
  }
);
/** A supplier's credit note: it makes [38] smaller, as a sale does. */
const NOTE = doc(21, '0000009', 'An Phat', '2026-07-29', 500000, {
  of: 'PurchaseInvoice/PINV-1021',
  way: 'against',
  paper: { no: '0000009', party: 'An Phat', day: '2026-07-29', note: true },
});
const THREE = [
  doc(1, '1C26TAP 0000123', 'An Phat', '2026-07-14', 5000000),
  doc(2, '1C26TBM 0000130', 'Binh Minh', '2026-07-20', 4000000),
  doc(3, '1C26TCL 0000131', 'Cuu Long', '2026-07-21', 3000000),
];
/** [38] is 12 million when it is exactly what was named. */
export const FILED_FOR: VatFiledPage = {
  ...FILED_NONE,
  now: {
    net: '50000000.00',
    asks: { '24a': false, '37': null, '38': '12000000.00' },
    canBe: [...THREE, SALE, NOTE],
    unasked: [
      {
        line: '38',
        amount: '12000000.00',
        parts: THREE.map(({ of, period, way, most }) => ({
          ...{ of, period, way },
          vat: most.replace('.00', ''),
        })),
      },
    ],
  },
};
/** Issue 470: a journal entry, for which no amount is known. */
export const FILED_FOR_ENTRY: VatFiledPage = {
  ...FILED_FOR,
  now: {
    ...FILED_FOR.now!,
    canBe: [
      ...FILED_FOR.now!.canBe!,
      {
        ...{ of: 'rate/JournalEntry/JV-1001', period: '2026-07' },
        ...{ way: 'favour', most: '0.00', left: '0.00', on: [], asks: true },
      },
    ],
  },
};
export const FILED_FOR_MANY: VatFiledPage = {
  ...FILED_FOR,
  now: {
    ...FILED_FOR.now!,
    asks: { '24a': false, '37': null, '38': '30000000.00' },
    canBe: Array.from({ length: 15 }, (_, k) =>
      doc(
        k + 1,
        `1C26TAP 0000${123 + k}`,
        ['An Phat', 'Binh Minh', 'Cuu Long'][k % 3],
        `2026-07-${String(k + 10)}`,
        2000000
      )
    ),
    unasked: [],
  },
};
const FOR_RECORD: VatFiledPage = {
  ...FILED_FOR,
  record: {
    record: 1,
    filedOn: '2026-09-18',
    figures: { '40': '41000000', '43': '0', '38': '9000000' },
    by: 'Lan Nguyen',
  },
  then: FILED_FOR.now,
};
/** Recorded, and nobody has said what its [38] was for. */
export const FILED_UNSAID: VatFiledPage = {
  ...FOR_RECORD,
  countedFor: [
    {
      line: '38',
      amount: '9000000.00',
      said: false,
      open: '9000000.00',
      parts: [],
    },
  ],
};
/** Said: two bills and something else; one bill is on another return. */
export const FILED_SAID: VatFiledPage = {
  ...FOR_RECORD,
  now: {
    ...FILED_FOR.now!,
    canBe: [
      ...THREE.slice(0, 2),
      { ...THREE[2], left: '0.00', on: [{ period: '2026-07', at: 'own' }] },
      SALE,
    ],
  },
  countedFor: [
    {
      line: '38',
      amount: '9000000.00',
      said: true,
      open: '0.00',
      parts: [
        ...THREE.slice(0, 2).map(({ of, period, way }, k) => ({
          ...{ of, period, way },
          vat: k ? '2000000' : '5000000',
        })),
        { of: 'else', period: '', way: 'favour', vat: '2000000' },
      ],
    },
  ],
  speaksAgainst: [
    {
      of: THREE[2].of,
      paper: THREE[2].paper,
      say: [
        {
          words: {
            en: 'By the figures that you recorded, the return for {period} doesn’t have {document}. Look at the return once more. If it isn’t there, change your answer.',
            vi: 'Theo số liệu bạn đã ghi nhận, tờ khai kỳ {period} không có {document}. Hãy xem lại tờ khai. Nếu không có, hãy sửa câu trả lời.',
            pl: 'Według zapisanych kwot w deklaracji za {period} nie ma {document}. Sprawdź deklarację jeszcze raz. Jeśli tego tam nie ma, zmień odpowiedź.',
          },
          names: { period: '2026-07', document: 'PINV-1003' },
        },
      ],
    },
  ],
};

/** Issue 470: journal entries that the owner is asked about. */
const ASKED_ENTRY = {
  words: {
    en: 'Did the return you filed for {period} include the VAT from {entry}? Check any supplementary returns too.',
    vi: 'Tờ khai bạn đã nộp cho {period} có gồm thuế GTGT của {entry} không? Hãy kiểm tra cả các tờ khai bổ sung.',
    pl: 'Czy złożona deklaracja za {period} zawierała VAT z {entry}? Sprawdź też korekty deklaracji.',
  },
  names: { period: '2026-08', entry: 'JV-1001' },
};
const CANCELLED_ENTRY = {
  words: {
    en: 'You recorded an adjustment for {entry} in {box} on the return for {period}. The entry was later cancelled in Pacioli. Check the filed return and any supplementary returns with your accountant before making another adjustment. Cancelling the entry doesn’t change what you filed.',
    vi: 'Bạn đã ghi nhận khoản điều chỉnh cho {entry} tại chỉ tiêu {box} trên tờ khai kỳ {period}. Sau đó, bút toán này đã bị hủy trong Pacioli. Hãy cùng kế toán kiểm tra tờ khai đã nộp và các tờ khai bổ sung trước khi điều chỉnh thêm. Việc hủy bút toán không làm thay đổi tờ khai đã nộp.',
    pl: 'W deklaracji za {period} w polu {box} odnotowano korektę dotyczącą zapisu {entry}. Później ten zapis anulowano w Pacioli. Przed kolejną korektą sprawdź z księgowym złożoną deklarację i jej ewentualne korekty. Anulowanie zapisu nie zmienia złożonej deklaracji.',
  },
  names: { period: '2026-09', entry: 'JV-1002', box: '[37]' },
};
const RATE_ENTRY = {
  ...{ of: 'JournalEntry/JV-1001', name: 'JV-1001', period: '2026-08' },
  ...{ cancelled: false, canNever: true, on: [], shown: 'a'.repeat(64) },
  say: [ASKED_ENTRY],
};
const GONE_ENTRY = {
  ...{ of: 'JournalEntry/JV-1002', name: 'JV-1002', period: '2026-08' },
  ...{ cancelled: true, canNever: false, shown: 'b'.repeat(64) },
  on: [{ period: '2026-09', line: '[37]', amount: '20000.00' }],
  say: [CANCELLED_ENTRY],
};
export const FILED_ENTRIES: VatFiledPage = {
  ...FILED,
  entries: [RATE_ENTRY, GONE_ENTRY],
};
export const FILED_ENTRIES_SAID: VatFiledPage = {
  ...FILED,
  entries: [
    {
      ...{ ...RATE_ENTRY, say: [] },
      answer: {
        ...{ say: 'never', by: 'Lan Nguyen', at: '2026-10-05T03:00:00.000Z' },
        reason: 'The invoice was cancelled with the supplier; no VAT is due.',
      },
    },
    {
      ...GONE_ENTRY,
      answer: {
        ...{ say: 'checked', by: 'Lan Nguyen', at: '2026-10-05T03:00:00.000Z' },
        reason: 'Entered again as JV-1007, which has the same VAT.',
      },
    },
  ],
};
