/**
 * issue 120 SG6b-1: the till receipt on screen (TillReceipt.vue) for a
 * GST-registered Singapore company, and the close page's items sold with
 * no GST code (TillClose.vue), on synthetic data only:
 * 1. all SR: the UEN and the GST registration number under the company,
 *    no marks, "GST 9%" in place of the tax row, "Price Payable includes
 *    GST" directly under the total;
 * 2. mixed with a line with no code: every line marked (small), "GST 9% on
 *    12.50", no sentence; mixed with every line coded: the sentence; a
 *    refund: no sentence; a zero tax: no tax row, as the paper (S4-1);
 * 3. another country's receipt (no `sg`): none of it, the tax row as
 *    before (also at zero), its text as master drew it;
 * 4. the session number never breaks (whitespace-nowrap), the words around
 *    it as before;
 * 5. the close: the items in the till-close-warnings Alert, after the
 *    existing list (title, "item: count" each, the way out after a small
 *    gap), also when they are the only thing to say; none without them;
 * 6. the words in en, vi and pl, as the brief's table gives them;
 * 7. S2-1: in the receipt's 80 mm (302 px), a line's amount and its mark
 *    never break inside (whitespace-nowrap): a long mark moves whole.
 * 8. Sweep-3a, S4-4: a rate of 8.5% in the language's decimal mark ("8,5"
 *    in vi and pl), in the mark and the GST row; Product/UX S4: a line's
 *    two cells top-aligned (align-top).
 * 9. Issue 120 (L43): a line's discount on its own row under the line, as
 *    on paper: "Discount", or after tax "Discount incl. tax" ("Discount
 *    incl. GST" only on a GST-registered Singapore receipt), its amount
 *    "− 20.00" in the amount column; none in the "qty × price" cell; on
 *    a refund the discounts give back: "20.00" and the Discount row
 *    "40.00", without the minus a sale's have; a refund stored before
 *    #158 keeps the Discount row's minus its totals give ("−0.91",
 *    sweep 3, S4-1). Product/UX S4 at 200%
 *    zoom: the line discount's words indented 8 px (pl-2) and free to
 *    wrap between words; the Discount row's figure kept whole
 *    (whitespace-nowrap), as each line's amount is.
 * The expected words are written out here, from the brief's table, not
 * read from the locale files: a changed word fails this spec.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
// Loaded with the file, before any test mounts a page: the real helper.
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import type { Receipt, SgReceipt } from '../src/lib/till';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsAtLoad, takeBack } from './takeBack';

const LANGS: Lang[] = ['en', 'vi', 'pl'];
const RECEIPT = path.resolve(
  __dirname,
  '../src/components/till/TillReceipt.vue'
);
const CLOSE = path.resolve(__dirname, '../src/pages/TillClose.vue');

// Each spec file runs alone in its tape process (#55): the real session,
// what it found taken back at its end.
const before = globalsAtLoad();
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../src/lib/session') as typeof import('../src/lib/session');
before.lang = shared.session.lang;

function mocks(lang: Lang, api: object = {}) {
  Object.assign(shared.session, {
    role: 'cashier',
    name: 'Sample cashier',
    cashier: { id: 'sample-login', fullName: 'Sample cashier' },
    lang,
    company: { id: 'sample-sg', name: 'Example Pte Ltd', currency: 'SGD' },
    companyView: null,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) => String(e),
    },
  };
}
const store = new Map<string, string>();
function withWindow() {
  const g = globalThis as unknown as { window: unknown };
  const was = g.window;
  g.window = {
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  return () => {
    g.window = was;
  };
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/** The text of each paragraph, cell, term, value and list item, in order. */
const blocks = (n: TestNode | null | undefined) =>
  n
    ? allNodes(n)
        .filter((x) => ['p', 'h2', 'td', 'dt', 'dd', 'li'].includes(x.tag))
        .map(flat)
        .filter(Boolean)
    : [];

/* ------------------------------------------------------------------ */
/* The words (the brief's table)                                       */
/* ------------------------------------------------------------------ */

const W = {
  uen: 'UEN: 202612345K',
  gstRegNo: 'GST Reg. No.: M91234567X',
  sentence: 'Price Payable includes GST',
  gstAlone: 'GST 9%',
  /** The screen writes amounts in the viewer's language. */
  gstWithBase: {
    en: 'GST 9% on 12.50',
    vi: 'GST 9% trên 12,50',
    pl: 'GST 9% od 12,50',
  },
  marks: {
    en: ['· 9% SR', '· 0% ZR', '· Exempt ES33', '· no GST code'],
    vi: ['· 9% SR', '· 0% ZR', '· Miễn thuế ES33', '· chưa có mã GST'],
    pl: ['· 9% SR', '· 0% ZR', '· Zwolnione ES33', '· bez kodu GST'],
  },
  markOs: {
    en: '· Out of scope OS',
    vi: '· Ngoài phạm vi OS',
    pl: '· Poza zakresem OS',
  },
  tax: { en: 'Tax', vi: 'Thuế', pl: 'Podatek' },
  session: {
    en: 'session TILL-0001',
    vi: 'ca TILL-0001',
    pl: 'zmiana TILL-0001',
  },
  sessionTill: {
    en: 'session TILL-0001, Front counter',
    vi: 'ca TILL-0001, Front counter',
    pl: 'zmiana TILL-0001, Front counter',
  },
  close: {
    title: {
      en: 'Sold this session with no GST code (number of sales):',
      vi: 'Đã bán trong ca này mà chưa có mã GST (số lần bán):',
      pl: 'Sprzedane w tej zmianie bez kodu GST (liczba sprzedaży):',
    },
    wayOut: {
      en: "Their receipts don't say the price includes GST, and the GST F5 leaves these sales out of Boxes 1 to 5. Ask your agent to give each item a GST code; later sales will use it.",
      vi: 'Biên nhận của các lần bán này không ghi giá đã gồm GST, và tờ khai GST F5 không tính các lần bán này vào ô 1 đến 5. Hãy nhờ agent gán mã GST cho từng mặt hàng; các lần bán sau sẽ dùng mã đó.',
      pl: 'Potwierdzenia tych sprzedaży nie podają, że cena zawiera GST, a GST F5 pomija te sprzedaże w polach 1–5. Poproś agenta o nadanie każdej pozycji kodu GST; kolejne sprzedaże go użyją.',
    },
    lead: {
      en: 'Check before closing:',
      vi: 'Kiểm tra trước khi đóng ca:',
      pl: 'Sprawdź przed zamknięciem:',
    },
  },
};

/* ------------------------------------------------------------------ */
/* Receipts                                                            */
/* ------------------------------------------------------------------ */

const line = (itemName: string, rate: string) => ({
  itemName,
  quantity: '1',
  unit: 'Unit',
  rate,
  discount: '0',
  amount: rate,
});
const base: Receipt = {
  pdf: '/api/view/till-receipt/SINV-1016',
  number: 'SINV-1016',
  session: 'TILL-0001',
  till: '',
  at: '2026-12-12T23:15:00Z',
  customer: 'Sample Walk-in (synthetic)',
  currency: 'SGD',
  lines: [line('Sample Consulting (synthetic)', '12.50')],
  netTotal: '12.50',
  discountTotal: '0',
  taxTotal: '1.13',
  grandTotal: '13.63',
  payments: [{ method: 'Cash', amount: '20.00' }],
  change: '6.37',
  coupon: null,
  loyaltyRedeemed: null,
  isReturn: false,
  vatInvoiceFollows: false,
};
const sgOf = (more: Partial<SgReceipt>): SgReceipt => ({
  gstRegistrationNumber: 'M91234567X',
  uen: '202612345K',
  lines: [{ code: 'SR', rate: '9', kind: 'standard' }],
  gst: [{ rate: '9', base: null, amount: '1.13' }],
  mixed: false,
  allStandardRated: true,
  anyUncoded: false,
  priceIncludesGst: true,
  ...more,
});
const allSr: Receipt = { ...base, sg: sgOf({}) };
const mixedLines = [
  line('Sample Consulting (synthetic)', '12.50'),
  line('Sample Export Service (synthetic)', '8.00'),
  line('Sample Exempt Service (synthetic)', '5.00'),
  line('Sample Uncoded Extra (synthetic)', '3.00'),
];
const mixedUncoded: Receipt = {
  ...base,
  lines: mixedLines,
  netTotal: '28.50',
  grandTotal: '29.63',
  sg: sgOf({
    lines: [
      { code: 'SR', rate: '9', kind: 'standard' },
      { code: 'ZR', rate: '0', kind: 'zero' },
      { code: 'ES33', rate: '0', kind: 'exempt' },
      { code: null, rate: null, kind: 'none' },
    ],
    gst: [{ rate: '9', base: '12.50', amount: '1.13' }],
    mixed: true,
    allStandardRated: false,
    anyUncoded: true,
    priceIncludesGst: false,
  }),
};
const mixedCoded: Receipt = {
  ...base,
  lines: [
    line('Sample Consulting (synthetic)', '12.50'),
    line('Sample Overseas Fee (synthetic)', '4.00'),
  ],
  sg: sgOf({
    lines: [
      { code: 'SR', rate: '9', kind: 'standard' },
      { code: 'OS', rate: '0', kind: 'outOfScope' },
    ],
    gst: [{ rate: '9', base: '12.50', amount: '1.13' }],
    mixed: true,
    allStandardRated: false,
    priceIncludesGst: true,
  }),
};

async function mounted(receipt: Receipt, lang: Lang) {
  return mountPage(RECEIPT, { props: { receipt }, mocks: mocks(lang) });
}
test('a Vietnamese on-screen receipt groups 1,000 redeemed points', async (t) => {
  const page = await mounted(
    {
      ...base,
      currency: 'VND',
      loyaltyRedeemed: { points: '1000', amount: '100000', worth: '100000' },
    },
    'vi'
  );
  const shown = textOf(page.one('till-receipt'));
  t.ok(shown.includes('1.000'), `the redeemed row groups its points: ${shown}`);
  t.notOk(shown.includes('1000 điểm'), 'not bare 1000 points');
  page.unmount();
});
/** The rows of the totals (the dl's children): label, amount, data-test. */
function rows(page: Awaited<ReturnType<typeof mounted>>) {
  const total = page.one('till-receipt-total');
  let dl: TestNode | null | undefined = total;
  while (dl && dl.tag !== 'dl') dl = dl.parent;
  return (dl?.children ?? [])
    .filter((c) => c.kind === 'element')
    .map((c) => {
      const [dt, dd] = c.children.filter((x) => x.kind === 'element');
      return {
        label: flat(dt),
        amount: flat(dd),
        test: String(c.props['data-test'] ?? ''),
        total: allNodes(c).includes(total as TestNode),
      };
    });
}
const marksOf = (page: Awaited<ReturnType<typeof mounted>>) =>
  page.byTest('till-receipt-mark').map((n) => flat(n));

for (const lang of LANGS) {
  test(`issue 120 SG6b-1 ${lang}: all SR: the UEN and GST number, no marks, "GST 9%", the sentence under the total`, async (t) => {
    const page = await mounted(allSr, lang);
    try {
      t.deepEqual(
        [page.text('till-receipt-uen'), page.text('till-receipt-gst-reg-no')],
        [W.uen, W.gstRegNo],
        'the UEN and the GST registration number'
      );
      t.ok(
        page.before('till-receipt-gst-reg-no', 'till-receipt-title'),
        'under the company, before the title'
      );
      t.deepEqual(marksOf(page), [], 'no marks on an all-SR sale');
      const r = rows(page);
      t.deepEqual(
        r.filter((x) => x.test === 'till-receipt-gst').map((x) => x.label),
        [W.gstAlone],
        `"${W.gstAlone}"`
      );
      t.notOk(
        r.some((x) => x.label === W.tax[lang]),
        'no tax row beside it'
      );
      const at = r.findIndex((x) => x.total);
      t.deepEqual(
        [r[at + 1]?.test, r[at + 1]?.label, r[at + 1]?.amount],
        ['till-receipt-price-includes-gst', W.sentence, ''],
        'the sentence directly under the total, no amount'
      );
      t.equal(r[at + 2]?.test, 'till-receipt-payment', 'then the payments');
    } finally {
      page.unmount();
    }
    t.end();
  });

  test(`issue 120 SG6b-1 ${lang}: mixed: every line marked, "GST 9% on 12.50"; the sentence only with every line coded`, async (t) => {
    const page = await mounted(mixedUncoded, lang);
    try {
      t.deepEqual(marksOf(page), W.marks[lang], 'every line marked');
      t.ok(
        page
          .byTest('till-receipt-mark')
          .every((n) => /\btext-xs\b/.test(String(n.props.class))),
        'small'
      );
      t.deepEqual(
        rows(page)
          .filter((x) => x.test === 'till-receipt-gst')
          .map((x) => x.label),
        [W.gstWithBase[lang]],
        'the base'
      );
      t.notOk(page.one('till-receipt-price-includes-gst'), 'no sentence');
    } finally {
      page.unmount();
    }
    const coded = await mounted(mixedCoded, lang);
    try {
      t.deepEqual(
        marksOf(coded),
        [W.marks[lang][0], W.markOs[lang]],
        'out of scope'
      );
      t.equal(
        coded.text('till-receipt-price-includes-gst'),
        W.sentence,
        'every line coded: the sentence'
      );
    } finally {
      coded.unmount();
    }
    const refund = await mounted(
      {
        ...allSr,
        isReturn: true,
        grandTotal: '-13.63',
        sg: sgOf({
          gst: [{ rate: '9', base: null, amount: '-1.13' }],
          priceIncludesGst: false,
        }),
      },
      lang
    );
    try {
      t.deepEqual(
        [
          refund.text('till-receipt-gst-reg-no'),
          refund.text('till-receipt-gst').startsWith(W.gstAlone),
          refund.one('till-receipt-price-includes-gst'),
        ],
        [W.gstRegNo, true, null],
        'a refund: the same blocks, no sentence'
      );
    } finally {
      refund.unmount();
    }
    const zero = await mounted(
      {
        ...mixedUncoded,
        taxTotal: '0',
        sg: { ...mixedUncoded.sg!, gst: [] },
      },
      lang
    );
    try {
      t.deepEqual(
        [
          zero.one('till-receipt-gst'),
          rows(zero).some((x) => x.label === W.tax[lang]),
        ],
        [null, false],
        'a zero tax: no tax row, as the paper (S4-1)'
      );
    } finally {
      zero.unmount();
    }
    t.end();
  });

  test(`issue 120 SG6b-1 ${lang}: another country's receipt: none of it; the session number never breaks`, async (t) => {
    const other = await mounted(
      { ...base, currency: 'USD', till: 'Front counter' },
      lang
    );
    try {
      t.deepEqual(
        [
          'till-receipt-uen',
          'till-receipt-gst-reg-no',
          'till-receipt-mark',
          'till-receipt-gst',
          'till-receipt-price-includes-gst',
        ].filter((id) => other.one(id)),
        [],
        'no Singapore element'
      );
      t.ok(
        rows(other).some((x) => x.label === W.tax[lang]),
        'the tax row as before'
      );
      const zero = await mounted(
        { ...base, currency: 'USD', taxTotal: '0', grandTotal: '12.50' },
        lang
      );
      try {
        t.deepEqual(
          rows(zero)
            .filter((x) => x.label === W.tax[lang])
            .map((x) => x.amount),
          [lang === 'en' ? '0.00' : '0,00'],
          'a zero tax: "Tax 0.00" as today'
        );
      } finally {
        zero.unmount();
      }
      const s = other.one('till-receipt-session');
      t.deepEqual(
        [
          flat(s),
          /\bwhitespace-nowrap\b/.test(String(s?.props.class)),
          flat(s?.parent).endsWith(W.sessionTill[lang]),
        ],
        ['TILL-0001', true, true],
        'the session number kept whole, the words around it as before'
      );
    } finally {
      other.unmount();
    }
    const sg = await mounted(allSr, lang);
    try {
      const s = sg.one('till-receipt-session');
      t.deepEqual(
        [flat(s), flat(s?.parent).endsWith(W.session[lang])],
        ['TILL-0001', true],
        'no till named: the number kept whole too'
      );
    } finally {
      sg.unmount();
    }
    t.end();
  });
}

/** A mixed sale: an SR line and 3 × 1,234.50 out of scope (S2-1). */
const longMark: Receipt = {
  ...base,
  lines: [
    line('Sample Consulting (synthetic)', '12.50'),
    {
      ...line('Sample Overseas Fee (synthetic)', '1234.50'),
      quantity: '3',
      amount: '3703.50',
    },
  ],
  netTotal: '3716.00',
  grandTotal: '3717.13',
  sg: sgOf({
    lines: [
      { code: 'SR', rate: '9', kind: 'standard' },
      { code: 'OS', rate: '0', kind: 'outOfScope' },
    ],
    gst: [{ rate: '9', base: '12.50', amount: '1.13' }],
    mixed: true,
    allStandardRated: false,
  }),
};
const AMOUNT = { en: '3,703.50', vi: '3.703,50', pl: '3703,50' };

test('issue 120 SG6b-1 S2-1: the receipt is 80 mm wide, 302 px on screen', (t) => {
  const sfc = fs.readFileSync(RECEIPT, 'utf8');
  const width = /\.till-receipt\s*\{[^}]*max-width:\s*(\d+)mm/.exec(sfc)?.[1];
  t.deepEqual(
    [width, Math.floor((Number(width) / 25.4) * 96)],
    ['80', 302],
    'max-width 80mm: 302 CSS px, less 12 px padding each side, for the lines'
  );
  t.end();
});

for (const lang of LANGS) {
  test(`issue 120 SG6b-1 S2-1 ${lang}: a 4-digit amount and a long mark never break inside`, async (t) => {
    const page = await mounted(longMark, lang);
    try {
      const amounts = page.byTest('till-receipt-line-amount');
      t.deepEqual(
        amounts.map((n) => [
          flat(n),
          /\bwhitespace-nowrap\b/.test(String(n.props.class)),
        ]),
        [
          [lang === 'en' ? '12.50' : '12,50', true],
          [AMOUNT[lang], true],
        ],
        `each line's amount kept whole ("${AMOUNT[lang]}")`
      );
      const mark = page.byTest('till-receipt-mark')[1];
      t.deepEqual(
        [
          flat(mark),
          /\bwhitespace-nowrap\b/.test(String(mark?.props.class)),
          /\btext-xs\b/.test(String(mark?.props.class)),
        ],
        [W.markOs[lang], true, true],
        'the long mark kept whole: it moves to the next line in its cell'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('issue 120 sweep-3a (Product/UX S4): a line’s two cells are top-aligned, so its amount stays on the "qty × price" line when the mark wraps', async (t) => {
  const page = await mounted(longMark, 'en');
  try {
    const cells = page
      .byTest('till-receipt-line-amount')
      .map((amount) =>
        (amount.parent?.children ?? [])
          .filter((c) => c.kind === 'element' && c.tag === 'td')
          .map((c) => /\balign-top\b/.test(String(c.props.class)))
      );
    t.deepEqual(
      cells,
      [
        [true, true],
        [true, true],
      ],
      'each line’s "qty × price" cell and its amount cell: align-top (not the table’s middle)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/** Sweep-3a (S4-4): an SR line whose template stores 8.5%. */
const eightHalf: Receipt = {
  ...mixedUncoded,
  sg: sgOf({
    ...mixedUncoded.sg,
    lines: [
      { code: 'SR', rate: '8.5', kind: 'standard' },
      { code: 'ZR', rate: '0', kind: 'zero' },
      { code: 'ES33', rate: '0', kind: 'exempt' },
      { code: null, rate: null, kind: 'none' },
    ],
    gst: [{ rate: '8.5', base: '12.50', amount: '1.06' }],
  }),
};
const EIGHT_HALF = {
  en: { mark: '· 8.5% SR', withBase: 'GST 8.5% on 12.50', alone: 'GST 8.5%' },
  vi: {
    mark: '· 8,5% SR',
    withBase: 'GST 8,5% trên 12,50',
    alone: 'GST 8,5%',
  },
  pl: { mark: '· 8,5% SR', withBase: 'GST 8,5% od 12,50', alone: 'GST 8,5%' },
};
const gstLabels = (page: Awaited<ReturnType<typeof mounted>>) =>
  rows(page)
    .filter((x) => x.test === 'till-receipt-gst')
    .map((x) => x.label);

for (const lang of LANGS) {
  test(`issue 120 sweep-3a S4-4 ${lang}: a rate of 8.5% with the language’s decimal mark, in the mark and the GST row`, async (t) => {
    const page = await mounted(eightHalf, lang);
    try {
      t.deepEqual(
        [marksOf(page).slice(0, 2), gstLabels(page)],
        [
          [EIGHT_HALF[lang].mark, W.marks[lang][1]],
          [EIGHT_HALF[lang].withBase],
        ],
        `"${EIGHT_HALF[lang].mark}" and "${EIGHT_HALF[lang].withBase}"; 0% as before`
      );
    } finally {
      page.unmount();
    }
    const alone = await mounted(
      {
        ...allSr,
        sg: sgOf({
          lines: [{ code: 'SR', rate: '8.5', kind: 'standard' }],
          gst: [{ rate: '8.5', base: null, amount: '1.06' }],
        }),
      },
      lang
    );
    try {
      t.deepEqual(
        gstLabels(alone),
        [EIGHT_HALF[lang].alone],
        `"${EIGHT_HALF[lang].alone}"`
      );
    } finally {
      alone.unmount();
    }
    t.end();
  });
}

test('issue 120 SG6b-1 en: another country’s receipt reads as master drew it', async (t) => {
  const page = await mounted(
    {
      ...base,
      currency: 'USD',
      till: 'Front counter',
      lines: [
        {
          itemName: 'Ground coffee',
          quantity: '3',
          unit: 'Unit',
          rate: '12.50',
          discount: '3.75',
          amount: '33.75',
        },
      ],
      coupon: { code: 'SPRING10' },
    },
    'en'
  );
  try {
    t.deepEqual(
      blocks(page.one('till-receipt')).map((x) =>
        x.replace(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?: \([^)]*\))?/, '(when)')
      ),
      [
        'Example Pte Ltd',
        'Receipt',
        'No. SINV-1016',
        '(when) · session TILL-0001, Front counter',
        'Customer: Sample Walk-in (synthetic)',
        'Ground coffee',
        '3 pcs × 12.50',
        '33.75',
        'Discount',
        '− 3.75',
        'Before tax',
        '12.50',
        'Coupon SPRING10',
        'Tax',
        '1.13',
        'Total',
        '13.63',
        'Cash',
        '20.00',
        'Change',
        '6.37',
        'This receipt is not a tax invoice.',
        'Thank you.',
      ],
      'the text master 73aa3ff0 draws for it (the time in the viewer’s zone), but for one change made on purpose (issue 120, L43): the line’s discount, which master wrote inline after the price ("3 pcs × 12.50 − 3.75"), is on its own row under the line, labelled as on paper'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 (L43): a line's discount on its own row, as on paper      */
/* ------------------------------------------------------------------ */

/** The words, as receipt.ts prints them (RECEIPT_LABELS). */
const DISCOUNT_WORDS = {
  discount: { en: 'Discount', vi: 'Chiết khấu', pl: 'Rabat' },
  inclTax: {
    en: 'Discount incl. tax',
    vi: 'Chiết khấu đã gồm thuế',
    pl: 'Rabat z podatkiem',
  },
  inclGst: {
    en: 'Discount incl. GST',
    vi: 'Chiết khấu đã gồm GST',
    pl: 'Rabat z GST',
  },
};
const UNIT = { en: 'pcs', vi: 'cái', pl: 'szt.' };
/** 2 × 100.00, its discount `discount` (none when '0'). */
const discounted = (
  itemName: string,
  discount: string,
  discountIncludesTax?: boolean
) => ({
  itemName,
  quantity: '2',
  unit: 'Unit',
  rate: '100.00',
  discount,
  ...(discountIncludesTax === undefined ? {} : { discountIncludesTax }),
  amount: '200.00',
});
/** Each line's rows (`tr`), as the cells' text: the line, then its own. */
const lineRows = (page: Awaited<ReturnType<typeof mounted>>) =>
  allNodes(page.one('till-receipt'))
    .filter((n) => n.tag === 'tr')
    .map((tr) => ({
      test: String(tr.props['data-test'] ?? ''),
      cells: tr.children
        .filter((c) => c.kind === 'element' && c.tag === 'td')
        .map((c) => ({ text: flat(c), class: String(c.props.class ?? '') })),
    }));
const money = (lang: Lang, v: string) =>
  lang === 'en' ? v : v.replace('.', ',');

for (const lang of LANGS) {
  test(`issue 120 (L43) ${lang}: each discounted line has its own row under it, labelled as on paper (incl. tax after tax, incl. GST only on a GST-registered Singapore receipt), "− 20.00" in the amount column; the "qty × price" cell has no figure after it`, async (t) => {
    const cases: [string, Receipt, string[][]][] = [
      [
        'before tax (or a model with no discountIncludesTax)',
        {
          ...base,
          currency: 'USD',
          lines: [
            discounted('Sample Bagel (synthetic)', '20.00', false),
            discounted('Sample Scone (synthetic)', '20.00'),
            discounted('Sample Muffin (synthetic)', '0'),
          ],
        },
        [
          [DISCOUNT_WORDS.discount[lang], '20.00'],
          [DISCOUNT_WORDS.discount[lang], '20.00'],
        ],
      ],
      [
        'after tax, another country',
        {
          ...base,
          currency: 'USD',
          lines: [
            discounted('Sample Bagel (synthetic)', '20.00', true),
            discounted('Sample Scone (synthetic)', '22.00', true),
            discounted('Sample Muffin (synthetic)', '0', false),
          ],
        },
        [
          [DISCOUNT_WORDS.inclTax[lang], '20.00'],
          [DISCOUNT_WORDS.inclTax[lang], '22.00'],
        ],
      ],
      [
        'after tax, GST-registered Singapore',
        {
          ...allSr,
          lines: [discounted('Sample Consulting (synthetic)', '21.80', true)],
        },
        [[DISCOUNT_WORDS.inclGst[lang], '21.80']],
      ],
      [
        'before tax, GST-registered Singapore',
        {
          ...allSr,
          lines: [discounted('Sample Consulting (synthetic)', '20.00', false)],
        },
        [[DISCOUNT_WORDS.discount[lang], '20.00']],
      ],
    ];
    for (const [what, receipt, rows] of cases) {
      const page = await mounted(receipt, lang);
      try {
        const all = lineRows(page);
        const own = all.filter((x) => x.test === 'till-receipt-line-discount');
        t.deepEqual(
          own.map((x) => x.cells.map((c) => c.text)),
          rows.map(([label, amount]) => [label, `− ${money(lang, amount)}`]),
          `${what}: the discount rows' words and amounts`
        );
        // Each line: its name's row, its "qty × price" row, then its
        // discount's row when it has one.
        t.deepEqual(
          all.map((x) =>
            x.test === 'till-receipt-line-discount'
              ? 'discount'
              : x.cells.length === 1
              ? 'name'
              : x.cells[0].text
          ),
          receipt.lines.flatMap((l) => [
            'name',
            `2 ${UNIT[lang]} × ${money(lang, '100.00')}`,
            ...(l.discount === '0' ? [] : ['discount']),
          ]),
          `${what}: each discount row right under its line; the "qty × price" cell has nothing after the price; a line with no discount has no row`
        );
        t.deepEqual(
          own.map((x) => [
            /\btext-text-muted\b/.test(x.cells[0].class) &&
              /\bpl-2\b/.test(x.cells[0].class),
            /\bwhitespace-nowrap\b/.test(x.cells[1].class) &&
              /\btext-right\b/.test(x.cells[1].class) &&
              /\btnum\b/.test(x.cells[1].class),
          ]),
          own.map(() => [true, true]),
          `${what}: the words muted and indented, the amount right-aligned in the amount column and kept whole`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

for (const lang of LANGS) {
  test(`issue 120 (L43) ${lang}: a refund’s discounts give back, so they have no minus, each line’s and the Discount row; a sale’s come off ("− 40.00")`, async (t) => {
    const sale: Receipt = {
      ...base,
      currency: 'USD',
      lines: [
        discounted('Sample Bagel (synthetic)', '20.00', false),
        discounted('Sample Scone (synthetic)', '20.00', false),
      ],
      netTotal: '400.00',
      discountTotal: '40.00',
      taxTotal: '36.00',
      grandTotal: '396.00',
      payments: [{ method: 'Cash', amount: '396.00' }],
      change: '0',
    };
    const refund: Receipt = {
      ...sale,
      isReturn: true,
      lines: sale.lines.map((l) => ({
        ...l,
        quantity: '-2',
        amount: '-200.00',
      })),
      netTotal: '-400.00',
      taxTotal: '-36.00',
      grandTotal: '-396.00',
      payments: [{ method: 'Cash', amount: '-396.00' }],
    };
    const minus = (v: string) => (lang === 'en' ? v : v.replace('.', ','));
    for (const [what, receipt, line, row, net] of [
      ['a sale', sale, '− 20.00', '− 40.00', '400.00'],
      ['a refund', refund, '20.00', '40.00', '−400.00'],
      // Issue 120 (sweep 3, S4-1): a partial refund after tax stored
      // before #158 at -219.00 (testTillReceiptModel's): its Discount row
      // keeps the minus its stored totals give, so it still adds up.
      [
        'a refund stored before #158',
        {
          ...refund,
          lines: refund.lines.map((l) => ({
            ...l,
            quantity: '-1',
            discount: '10.00',
            discountIncludesTax: true,
            amount: '-100.00',
          })),
          netTotal: '-200.00',
          discountTotal: '-0.91',
          taxTotal: '-18.09',
          grandTotal: '-219.00',
        },
        '10.00',
        '−0.91',
        '−200.00',
      ],
    ] as const) {
      const page = await mounted(receipt, lang);
      try {
        const r = rows(page);
        const at = r.findIndex((x) => x.test === 'till-receipt-discount');
        t.deepEqual(
          [
            page
              .byTest('till-receipt-line-discount')
              .map((x) => flat(x.children.filter((c) => c.tag === 'td')[1])),
            [r[at - 1]?.amount, r[at]?.label, r[at]?.amount],
          ],
          [
            [minus(line), minus(line)],
            [minus(net), DISCOUNT_WORDS.discount[lang], minus(row)],
          ],
          `${what}: each line’s discount ${minus(
            line
          )}, the Discount row ${minus(row)} under before tax ${minus(net)}`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

for (const lang of LANGS) {
  test(`issue 120 (L43, Product/UX S4 at 200% zoom) ${lang}: a line discount's words indented 8 px (pl-2, not pl-4) and free to wrap between words; its amount, each line's amount and the Discount row's figure kept whole`, async (t) => {
    const receipt: Receipt = {
      ...base,
      currency: 'USD',
      lines: [
        discounted('Sample Bagel (synthetic)', '20.00', true),
        discounted('Sample Scone (synthetic)', '22.00', true),
      ],
      netTotal: '400.00',
      discountTotal: '38.18',
      taxTotal: '36.18',
      grandTotal: '398.00',
      payments: [{ method: 'Cash', amount: '398.00' }],
      change: '0',
    };
    const page = await mounted(receipt, lang);
    try {
      const cls = (n: { props: Record<string, unknown> } | undefined) =>
        String(n?.props.class ?? '')
          .split(/\s+/)
          .filter((c) => c);
      const cells = (n: { children: unknown[] }) =>
        (n.children as { kind?: string; tag?: string }[]).filter(
          (c) => c.kind === 'element' && c.tag === 'td'
        ) as unknown as { props: Record<string, unknown> }[];
      const own = page.byTest('till-receipt-line-discount');
      const [row] = page.byTest('till-receipt-discount');
      const dl = (row?.children ?? []).filter(
        (c: { kind?: string }) => c.kind === 'element'
      ) as { tag: string; props: Record<string, unknown> }[];
      t.deepEqual(
        {
          label: own.map((x) => {
            const c = cls(cells(x)[0]);
            return [
              c.includes('pl-2'),
              c.includes('pl-4'),
              c.includes('whitespace-nowrap'),
            ];
          }),
          amount: own.map((x) =>
            cls(cells(x)[1]).includes('whitespace-nowrap')
          ),
          lineAmount: page
            .byTest('till-receipt-line-amount')
            .map((x) => cls(x).includes('whitespace-nowrap')),
          discountRow: dl.map((x) => [
            x.tag,
            cls(x).includes('whitespace-nowrap'),
          ]),
        },
        {
          label: [
            [true, false, false],
            [true, false, false],
          ],
          amount: [true, true],
          lineAmount: [true, true],
          discountRow: [
            ['dt', false],
            ['dd', true],
          ],
        },
        'each line discount’s words pl-2 (not pl-4), not nowrap; its amount and each line’s amount nowrap; the Discount row: its words free, its figure (dd) nowrap'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* The close                                                           */
/* ------------------------------------------------------------------ */

const till = {
  name: 'Sample till',
  location: null,
  customer: 'Sample Walk-in (synthetic)',
  cashAccount: 'Cash in Hand',
  currency: 'SGD',
  denominations: ['50', '10', '5', '1'],
  methods: [{ name: 'Cash', type: 'Cash', account: 'Cash in Hand' }],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0',
  cashOutAccounts: [],
  openSession: 'TILL-0001',
  waitingSession: null,
  lastClose: null,
};
const openSession = {
  name: 'TILL-0001',
  till: 'Sample till',
  status: 'open',
  cashier: 'Sample cashier',
  cashierLogin: 'sample-login',
  openedAt: '2026-12-12T01:00:00Z',
  currency: 'SGD',
  openingCount: [],
  openingTotal: '0',
  ledgerAtOpen: '0',
  openingDifference: null,
  sales: [],
  expected: [],
  batch: null,
};
const NEGATIVE =
  'Expected cash (Cash) is -5.00, below zero: refunds exceed what was taken plus the float. Check the returns before closing.';
const ITEMS = [
  { item: 'Sample Own-Rate Extra (synthetic)', sales: 1 },
  { item: 'Sample Uncoded Extra (synthetic)', sales: 2 },
];

function fire(n: TestNode | null | undefined, event: string, arg: unknown) {
  const handlers = n?.props[event];
  for (const fn of Array.isArray(handlers) ? handlers : [handlers])
    if (typeof fn === 'function') fn(arg);
}
/** The close page, its count by total checked: the preview given. */
async function closed(lang: Lang, preview: Record<string, unknown>) {
  const page = await mountPage(CLOSE, {
    route: '/till/close?session=TILL-0001',
    mocks: mocks(lang, {
      view: async (_tk: string, route: string) =>
        route === 'tills' ? { tills: [till] } : { session: openSession },
      till: {
        closePreview: async () => ({
          preview: {
            expected: [],
            closingTotal: '50.00',
            difference: '0',
            overShort: null,
            section: null,
            ...preview,
          },
        }),
      },
    }),
  });
  await page.click('till-close-by-total');
  fire(page.where('id', 'till-close-total-input')[0], 'onInput', {
    target: { value: '50' },
  });
  await settle();
  fire(page.one('till-close-form'), 'onSubmit', { preventDefault() {} });
  await settle();
  return page;
}

for (const lang of LANGS) {
  test(`issue 120 SG6b-1 ${lang}: the close names the items sold with no GST code`, async (t) => {
    const restore = withWindow();
    try {
      const only = await closed(lang, { warnings: [], sgUncoded: ITEMS });
      try {
        const block = only.one('till-close-sg-uncoded');
        t.ok(
          only.one('till-close-warnings') && block,
          'the Alert shows for them alone'
        );
        const parts = (block?.children ?? [])
          .filter((c) => c.kind === 'element')
          .map((c) =>
            c.tag === 'ul'
              ? c.children
                  .filter((x) => x.kind === 'element')
                  .map((x) => flat(x))
              : flat(c)
          );
        t.deepEqual(
          parts,
          [
            W.close.title[lang],
            [
              'Sample Own-Rate Extra (synthetic): 1',
              'Sample Uncoded Extra (synthetic): 2',
            ],
            W.close.wayOut[lang],
          ],
          'the title, "item: count" each (a name may end in brackets), the way out'
        );
        t.ok(
          /\bmt-1\b/.test(
            String(only.one('till-close-sg-uncoded-way-out')?.props.class)
          ),
          'a small gap before the way out'
        );
        t.deepEqual(
          blocks(only.one('till-close-warnings')),
          [
            W.close.lead[lang],
            W.close.title[lang],
            'Sample Own-Rate Extra (synthetic): 1',
            'Sample Uncoded Extra (synthetic): 2',
            W.close.wayOut[lang],
          ],
          'under the Alert’s lead, no empty list'
        );
      } finally {
        only.unmount();
      }
      const both = await closed(lang, {
        warnings: [NEGATIVE],
        sgUncoded: ITEMS,
      });
      try {
        t.deepEqual(
          blocks(both.one('till-close-warnings')),
          [
            W.close.lead[lang],
            NEGATIVE,
            W.close.title[lang],
            'Sample Own-Rate Extra (synthetic): 1',
            'Sample Uncoded Extra (synthetic): 2',
            W.close.wayOut[lang],
          ],
          'after the existing list, in the same Alert'
        );
      } finally {
        both.unmount();
      }
      for (const preview of [
        { warnings: [], sgUncoded: [] },
        { warnings: [] },
      ]) {
        const none = await closed(lang, preview);
        try {
          t.deepEqual(
            [
              none.one('till-close-warnings'),
              none.one('till-close-sg-uncoded'),
            ],
            [null, null],
            `${JSON.stringify(preview)}: no Alert`
          );
        } finally {
          none.unmount();
        }
      }
      const negative = await closed(lang, { warnings: [NEGATIVE] });
      try {
        t.deepEqual(
          [
            blocks(negative.one('till-close-warnings')),
            negative.one('till-close-sg-uncoded'),
          ],
          [[W.close.lead[lang], NEGATIVE], null],
          'the existing warning alone, as before'
        );
      } finally {
        negative.unmount();
      }
    } finally {
      restore();
    }
    await settle();
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* The words                                                           */
/* ------------------------------------------------------------------ */

test('issue 120 SG6b-1: the words in en, vi and pl, as the brief gives them', async (t) => {
  const words = (lang: Lang) =>
    LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
  const table: Record<string, [string, string, string]> = {
    'till.receipt.gstRegNo': [
      'GST Reg. No.: {number}',
      'GST Reg. No.: {number}',
      'GST Reg. No.: {number}',
    ],
    'till.receipt.uen': ['UEN: {uen}', 'UEN: {uen}', 'UEN: {uen}'],
    'till.receipt.priceIncludesGst': [W.sentence, W.sentence, W.sentence],
    'till.receipt.gstAlone': ['GST {rate}%', 'GST {rate}%', 'GST {rate}%'],
    'till.receipt.gstWithBase': [
      'GST {rate}% on {base}',
      'GST {rate}% trên {base}',
      'GST {rate}% od {base}',
    ],
    'till.receipt.markRated': [
      '{rate}% {code}',
      '{rate}% {code}',
      '{rate}% {code}',
    ],
    'till.receipt.markExempt': [
      'Exempt {code}',
      'Miễn thuế {code}',
      'Zwolnione {code}',
    ],
    'till.receipt.markOutOfScope': [
      'Out of scope {code}',
      'Ngoài phạm vi {code}',
      'Poza zakresem {code}',
    ],
    'till.receipt.markNone': ['no GST code', 'chưa có mã GST', 'bez kodu GST'],
    // Issue 120 (L43): a line's discount row, the paper's words.
    'till.receipt.discount': ['Discount', 'Chiết khấu', 'Rabat'],
    'till.receipt.discountInclTax': [
      'Discount incl. tax',
      'Chiết khấu đã gồm thuế',
      'Rabat z podatkiem',
    ],
    'till.receipt.discountInclGst': [
      'Discount incl. GST',
      'Chiết khấu đã gồm GST',
      'Rabat z GST',
    ],
    'till.close.sgUncoded.title': [
      W.close.title.en,
      W.close.title.vi,
      W.close.title.pl,
    ],
    'till.close.sgUncoded.item': [
      '{item}: {count}',
      '{item}: {count}',
      '{item}: {count}',
    ],
    'till.close.sgUncoded.wayOut': [
      W.close.wayOut.en,
      W.close.wayOut.vi,
      W.close.wayOut.pl,
    ],
  };
  for (const [i, lang] of LANGS.entries())
    t.deepEqual(
      Object.keys(table).map((k) => words(lang)[k]),
      Object.values(table).map((v) => v[i]),
      `${lang}: the brief's words`
    );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 SG9a part 2: SRLVG and SRCA-S at the till                 */
/* ------------------------------------------------------------------ */

const CA_WORDS = {
  mark: {
    en: '· Customer accounting SRCA-S',
    vi: '· Bên mua kê khai SRCA-S',
    pl: '· Rozliczenie przez nabywcę SRCA-S',
  },
  title: {
    en: 'Sold this session under customer accounting, SRCA-S (number of sales):',
    vi: 'Đã bán trong ca này theo cơ chế bên mua kê khai, SRCA-S (số lần bán):',
    pl: 'Sprzedane w tej zmianie z rozliczeniem przez nabywcę, SRCA-S (liczba sprzedaży):',
  },
  // Sweep 4b (the lead's L25): IRAS's §9.3.3 option in full, as the agent's words.
  wayOut: {
    en: 'Customer accounting needs a GST-registered customer and a sale above S$10,000 (unless you apply it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met), so a till sale under SRCA-S is almost always a coding mistake: no GST was charged. Ask your agent to check each item’s GST code, and your accountant about these sales.',
    vi: 'Cơ chế bên mua kê khai chỉ áp dụng khi khách hàng đã đăng ký GST và giá trị bán trên 10.000 SGD (trừ khi bạn chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm), nên một lần bán tại quầy theo SRCA-S gần như luôn là do gán sai mã: chưa thu GST. Hãy nhờ agent kiểm tra mã GST của từng mặt hàng, và hỏi kế toán về các lần bán này.',
    pl: 'Rozliczenie przez nabywcę wymaga klienta zarejestrowanego jako podatnik GST i sprzedaży powyżej 10 000 SGD (chyba że obejmujesz nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków), więc sprzedaż w kasie z kodem SRCA-S to prawie zawsze błąd w kodzie: nie naliczono GST. Poproś agenta o sprawdzenie kodu GST każdej pozycji, a księgowego o te sprzedaże.',
  },
};
const lvgAndCa: Receipt = {
  ...base,
  lines: [
    line('Sample Imported Gadget (synthetic)', '10.00'),
    line('Sample Prescribed Goods (synthetic)', '20.00'),
  ],
  netTotal: '30.00',
  taxTotal: '0.90',
  grandTotal: '30.90',
  sg: sgOf({
    lines: [
      { code: 'SRLVG', rate: '9', kind: 'standard' },
      { code: 'SRCA-S', rate: '0', kind: 'customerAccounting' },
    ],
    gst: [{ rate: '9', base: '10.00', amount: '0.90' }],
    mixed: true,
    allStandardRated: false,
    priceIncludesGst: false,
  }),
};
const CA_ITEM_LINE = 'Sample Prescribed Goods (synthetic): 2';

for (const lang of LANGS) {
  test(`issue 120 SG9a ${lang}: on screen, "9% SRLVG" and the SRCA-S mark beside their lines; no sentence`, async (t) => {
    const page = await mounted(lvgAndCa, lang);
    try {
      t.deepEqual(
        marksOf(page),
        ['· 9% SRLVG', CA_WORDS.mark[lang]],
        'each line’s mark'
      );
      t.equal(page.one('till-receipt-price-includes-gst'), null, 'no sentence');
    } finally {
      page.unmount();
    }
    t.end();
  });

  test(`issue 120 SG9a ${lang}: the close lists the SRCA-S items in a block of their own, after the uncoded block, laid out the same; with neither, no Alert`, async (t) => {
    const restore = withWindow();
    try {
      const both = await closed(lang, {
        warnings: [],
        sgUncoded: [
          ...ITEMS,
          {
            item: 'Sample Prescribed Goods (synthetic)',
            sales: 2,
            code: 'SRCA-S',
          },
        ],
      });
      try {
        t.deepEqual(
          blocks(both.one('till-close-warnings')),
          [
            W.close.lead[lang],
            W.close.title[lang],
            'Sample Own-Rate Extra (synthetic): 1',
            'Sample Uncoded Extra (synthetic): 2',
            W.close.wayOut[lang],
            CA_WORDS.title[lang],
            CA_ITEM_LINE,
            CA_WORDS.wayOut[lang],
          ],
          'the uncoded block, then the SRCA-S block; the SRCA-S item not in the uncoded one'
        );
        t.ok(
          /\bmt-1\b/.test(
            String(
              both.one('till-close-sg-customer-accounting-way-out')?.props.class
            )
          ),
          'the same small gap before its way out'
        );
        // Product/UX S3-1: 12 px (mt-3) above each block, so two read as two.
        t.deepEqual(
          ['till-close-sg-uncoded', 'till-close-sg-customer-accounting'].map(
            (id) => /\bmt-3\b/.test(String(both.one(id)?.props.class))
          ),
          [true, true],
          '12 px above each Singapore block'
        );
      } finally {
        both.unmount();
      }
      const alone = await closed(lang, {
        warnings: [],
        sgUncoded: [
          {
            item: 'Sample Prescribed Goods (synthetic)',
            sales: 2,
            code: 'SRCA-S',
          },
        ],
      });
      try {
        t.deepEqual(
          [
            alone.one('till-close-sg-uncoded'),
            blocks(alone.one('till-close-sg-customer-accounting')),
          ],
          [null, [CA_WORDS.title[lang], CA_ITEM_LINE, CA_WORDS.wayOut[lang]]],
          'alone: its block shows the Alert; no uncoded block'
        );
      } finally {
        alone.unmount();
      }
      // A session with only SR sales: the list is empty.
      const none = await closed(lang, { warnings: [], sgUncoded: [] });
      try {
        t.deepEqual(
          [
            none.one('till-close-warnings'),
            none.one('till-close-sg-uncoded'),
            none.one('till-close-sg-customer-accounting'),
          ],
          [null, null, null],
          'only SR sales: neither block, no Alert'
        );
      } finally {
        none.unmount();
      }
    } finally {
      restore();
    }
    await settle();
    t.end();
  });
}

test('issue 120 SG9a: the till’s new words in en, vi and pl, as the brief and the lead’s addendum give them', async (t) => {
  const words = (lang: Lang) =>
    LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
  for (const lang of LANGS)
    t.deepEqual(
      [
        words(lang)['till.receipt.markCustomerAccounting'],
        words(lang)['till.close.sgCustomerAccounting.title'],
        words(lang)['till.close.sgCustomerAccounting.wayOutOption'],
      ],
      [
        CA_WORDS.mark[lang].replace('· ', '').replace('SRCA-S', '{code}'),
        CA_WORDS.title[lang],
        CA_WORDS.wayOut[lang],
      ],
      `${lang}: the mark, the close block’s title and way out`
    );
  t.end();
});

test('cleanup: the globals this file found', (t) => {
  takeBack(t, before, shared);
});
