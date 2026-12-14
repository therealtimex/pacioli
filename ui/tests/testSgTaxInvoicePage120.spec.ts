/**
 * issue 120 SG6 Part B (Product/UX S2-1): the document page says, under
 * Print's done line, what a Singapore tax invoice still lacks, before it is
 * handed over; never on the paper. The print view's answer is faked here
 * (`print.warnings`, the shared contract with Part A), on synthetic
 * documents only:
 * 1. en: a posted invoice lacking all five: the lead, the five in the
 *    answer's order, each in the page's words ("lines 2 and 3", the party's
 *    name), the done line still above them;
 * 2. a draft with one uncoded line: its own way out, one line's words;
 * 3. vi and pl: the lead and two items each; pl's lines 2 and 3 read `.few`;
 * 4. an unknown code skipped; no `warnings` and `warnings: []` show no list;
 *    a new print clears it, as it clears the done line, a failed one too;
 * 5. the answer's English `text` (the agent's) is never shown;
 * 6. an address the posted invoice keeps (`fixed`, issue 50's snapshot):
 *    corrected by a credit note and a new invoice, not by printing again;
 *    `fixed: false`, or no `fixed` (an earlier answer), keeps "print again";
 * 7. a credit note's list leads with "this credit note" (its model's
 *    `returnAgainst`); an invoice's, and an answer with no model, with
 *    "this tax invoice". The customer is named in brackets;
 * 8. a posted credit note's fixed address: its own words (the accountant
 *    corrects it), not the invoice's;
 * 9. a credit note's GST worked out before the discount: the invoice it
 *    credits was saved before the check (the credit note wasn't);
 * 10. (SG9a part 2) an SRCA-S invoice's customer with no GST registration
 *    number: its item after the customer's address, in en, vi and pl; an
 *    answer without the code (an invoice with no SRCA-S line) has none.
 * 11. (L26) that item's `confirmPage`: true, the words name the owner's
 *    page Confirm older invoices’ UEN, the owner with a link to it, a named
 *    approver in words only (a viewer can't print); false or absent, the
 *    words as before, no link; a print for a company outside Singapore
 *    unchanged.
 * The expected words are written out here, from the brief's table, not read
 * from the locale files: a changed word fails this spec.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import type { SgTaxInvoiceLack, SgTaxInvoiceLackCode } from '../src/lib/print';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const DOC_PAGE = path.resolve(__dirname, '../src/pages/DocumentPage.vue');
const OWNER_TOKEN = 'synthetic-sg6-owner-key';
const PARTY = 'Sample Customer Pte. Ltd. (synthetic)';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
/** Signed in to a Singapore company: the owner, a named approver or a viewer. */
function signedIn(
  who: 'owner' | 'approver' | 'viewer' = 'owner',
  lang: Lang = 'en'
) {
  const s = ses();
  s.signIn(
    who === 'owner' ? OWNER_TOKEN : `synthetic-sg6-${who}-key`,
    who === 'owner' ? 'Sample Owner' : 'Sample Person',
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0006'
  );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-sg',
      name: 'Sample SG (sample)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
    },
    companyView: {
      companyName: 'Sample SG',
      currency: 'SGD',
      currencyDecimals: 2,
      country: 'Singapore',
    },
  });
}

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

/** A synthetic PDF, as the print view sends it. */
const PDF = Buffer.from('%PDF-1.4\n% synthetic, issue 120 SG6\n');
/** The print view's answer; `warnings` left out when undefined. */
function printed(
  name: string,
  warnings?: unknown,
  draft = false,
  model?: { returnAgainst: string | null }
) {
  return {
    print: {
      fileName: `${name}.pdf`,
      contentType: 'application/pdf',
      bytes: PDF.length,
      pages: 1,
      sha256: 'synthetic',
      watermark: draft ? 'DRAFT' : null,
      pdfBase64: PDF.toString('base64'),
      ...(warnings === undefined ? {} : { warnings }),
      ...(model === undefined ? {} : { print: model }),
    },
  };
}
/** The agent's English for each code: the page must never show it. */
const TEXT: Record<SgTaxInvoiceLackCode, string> = {
  SG_TAX_INVOICE_NO_COMPANY_ADDRESS:
    'The company has no address, which a Singapore tax invoice must show. Add it with set_company_contact, then print again.',
  SG_TAX_INVOICE_NO_PARTY_ADDRESS:
    'The customer has no address, which a Singapore tax invoice must show. Add it with set_party_contact, then print again.',
  SG_TAX_INVOICE_NO_PARTY_GST_NUMBER:
    "The customer's GST registration number. IRAS asks a customer-accounting tax invoice to show it [S23 6.2]. Add it with set_party_gst_registration_number, then print again.",
  SG_TAX_INVOICE_UNCODED_LINES:
    'Some lines have no GST code, so their GST prints as a dash. Correct them with a credit note and a new invoice.',
  SG_CREDIT_NOTE_NO_REASON:
    'This credit note does not record its reason. State it on the credit note before sending it.',
  SG_TAX_INVOICE_GST_BEFORE_DISCOUNT:
    'The GST on this invoice was worked out before its discount. Ask an accountant how to correct it.',
};
function lack(
  code: SgTaxInvoiceLackCode,
  extra: Partial<SgTaxInvoiceLack> = {}
): SgTaxInvoiceLack {
  return {
    code,
    text: TEXT[code],
    lines: [],
    party: null,
    draft: false,
    fixed: false,
    ...extra,
  };
}
const ALL_FIVE: SgTaxInvoiceLack[] = [
  lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS'),
  lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
  lack('SG_TAX_INVOICE_UNCODED_LINES', { lines: [2, 3] }),
  lack('SG_CREDIT_NOTE_NO_REASON'),
  lack('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'),
];
/** A code this page doesn't know (a newer server's). */
const UNKNOWN = {
  code: 'SG_TAX_INVOICE_SOMETHING_NEWER',
  text: 'A newer lack, in the agent’s English only.',
  lines: [],
  party: null,
  draft: false,
  fixed: false,
};

/** The words, from the brief's table (en, vi, pl). */
const EN = {
  discountCredit:
    'GST on the discounted price. The invoice this credits was saved before Pacioli checked this, and its GST was worked out before the discount. Ask your accountant how to correct it.',
  companyFixedCredit:
    'The company’s address. This credit note was posted without it and keeps the addresses it was posted with. The agent can add the address for later documents; ask your accountant how to correct this one.',
  partyFixedCredit: `The customer’s address (${PARTY}). This credit note was posted without it and keeps the addresses it was posted with. The agent can add the address for later documents; ask your accountant how to correct this one.`,
  lead: 'Before you send it, this tax invoice lacks what IRAS asks one to show:',
  leadCredit:
    'Before you send it, this credit note lacks what IRAS asks one to show:',
  company: 'The company’s address. The agent can add it; then print again.',
  party: `The customer’s address (${PARTY}). The agent can add it; then print again.`,
  companyFixed:
    'The company’s address. This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.',
  partyFixed: `The customer’s address (${PARTY}). This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.`,
  postedTwoThree:
    'A GST code on lines 2 and 3, so their GST shows “—”. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve.',
  draftTwo: 'A GST code on line 2: give it one before the invoice is posted.',
  reason:
    'The reason for the credit. This credit note was saved before Pacioli asked for one, so state it on the credit note before you send it.',
  discount:
    'GST on the discounted price. This invoice was saved before Pacioli checked this, and its GST was worked out before the discount. Ask your accountant how to correct it.',
};
const VI = {
  discountCredit:
    'GST tính trên giá sau chiết khấu. Hóa đơn được điều chỉnh giảm ở đây được lưu trước khi Pacioli kiểm tra điều này, và GST của nó đã được tính trước chiết khấu. Hãy hỏi kế toán cách điều chỉnh.',
  discount:
    'GST tính trên giá sau chiết khấu. Hóa đơn này được lưu trước khi Pacioli kiểm tra điều này, và GST đã được tính trước chiết khấu. Hãy hỏi kế toán cách điều chỉnh.',
  companyFixedCredit:
    'Địa chỉ của công ty. Hóa đơn điều chỉnh giảm này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các chứng từ sau; hãy hỏi kế toán cách điều chỉnh chứng từ này.',
  partyFixedCredit: `Địa chỉ của khách hàng (${PARTY}). Hóa đơn điều chỉnh giảm này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các chứng từ sau; hãy hỏi kế toán cách điều chỉnh chứng từ này.`,
  lead: 'Trước khi gửi: Tax Invoice này còn thiếu những mục IRAS yêu cầu:',
  leadCredit:
    'Trước khi gửi: hóa đơn điều chỉnh giảm này còn thiếu những mục IRAS yêu cầu:',
  company:
    'Địa chỉ của công ty. Agent có thể thêm địa chỉ này; sau đó hãy in lại.',
  companyFixed:
    'Địa chỉ của công ty. Hóa đơn này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các hóa đơn sau, và điều chỉnh hóa đơn này bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
  party: `Địa chỉ của khách hàng (${PARTY}). Agent có thể thêm địa chỉ này; sau đó hãy in lại.`,
  reason:
    'Lý do điều chỉnh giảm. Hóa đơn điều chỉnh giảm này được lưu trước khi Pacioli yêu cầu lý do, nên hãy ghi rõ lý do trên hóa đơn trước khi gửi.',
  partyFixed: `Địa chỉ của khách hàng (${PARTY}). Hóa đơn này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các hóa đơn sau, và điều chỉnh hóa đơn này bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.`,
  postedTwoThree:
    'Mã GST ở dòng 2 và 3, nên ô GST hiện “—”. Hóa đơn đã ghi sổ thì không sửa được: agent có thể điều chỉnh bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
};
const PL = {
  discountCredit:
    'GST od ceny po rabacie. Korygowana faktura została zapisana, zanim Pacioli to sprawdzał, a jej GST obliczono przed rabatem. Zapytaj księgowego, jak to skorygować.',
  discount:
    'GST od ceny po rabacie. Ta faktura została zapisana, zanim Pacioli to sprawdzał, a jej GST obliczono przed rabatem. Zapytaj księgowego, jak to skorygować.',
  companyFixedCredit:
    'Adresu firmy. Ta faktura korygująca została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych dokumentów; zapytaj księgowego, jak poprawić tę fakturę korygującą.',
  partyFixedCredit: `Adresu klienta (${PARTY}). Ta faktura korygująca została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych dokumentów; zapytaj księgowego, jak poprawić tę fakturę korygującą.`,
  lead: 'Zanim ją wyślesz: tej fakturze (Tax Invoice) brakuje tego, czego wymaga IRAS:',
  leadCredit:
    'Zanim ją wyślesz: tej fakturze korygującej brakuje tego, czego wymaga IRAS:',
  party: `Adresu klienta (${PARTY}). Agent może go dodać; potem wydrukuj ponownie.`,
  companyFixed:
    'Adresu firmy. Ta faktura została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych faktur, a tę skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
  reason:
    'Przyczyny korekty. Ta faktura korygująca została zapisana, zanim Pacioli zaczął o nią pytać, więc podaj ją na fakturze przed wysłaniem.',
  partyFixed: `Adresu klienta (${PARTY}). Ta faktura została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych faktur, a tę skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.`,
  postedTwoThree:
    'Kodu GST w wierszach 2 i 3, więc ich GST pokazuje „—”. Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
};

/** What the print view answers next: a value, an error, or a promise. */
let answer: () => unknown = () => printed('SINV-SG-0001');
let saved: string[] = [];
function mocks(name: string, status: string) {
  const api = {
    view: async (_token: string, route: string) => {
      if (route.startsWith('print/')) {
        const out = await answer();
        if (out instanceof Error) throw out;
        return out;
      }
      return {
        document: {
          schemaName: 'SalesInvoice',
          name,
          status,
          party: PARTY,
          items: [],
        },
        approvals: [],
        batches: [],
      };
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api,
      token: () => OWNER_TOKEN,
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
    'lib/download': {
      downloadBytes: (_b: Uint8Array, fileName: string) =>
        void saved.push(fileName),
      downloadText() {},
    },
  };
}
/** The invoice's page, mounted: posted ('Unpaid') or a draft. */
async function invoicePage(name: string, status = 'Unpaid') {
  saved = [];
  return mountPage(DOC_PAGE, {
    route: `/doc/SalesInvoice/${name}`,
    props: { schemaName: 'SalesInvoice', name },
    mocks: mocks(name, status),
  });
}
type Page = Awaited<ReturnType<typeof invoicePage>>;
/** The list as the page shows it: its tone, lead and items, in order. */
function listOf(page: Page) {
  const box = page.one('print-lacks');
  if (!box) return null;
  const ul = allNodes(box).find((n) => n.tag === 'ul');
  return {
    tone: box.props['data-tone'],
    lead: flat(allNodes(box).find((n) => n.tag === 'p')),
    items: page.byTest('print-lack').map(flat),
    allLi:
      !!ul &&
      page.byTest('print-lack').every((n) => n.tag === 'li') &&
      ul.children.filter((c) => c.kind === 'element').length ===
        page.byTest('print-lack').length,
  };
}
/** No agent English anywhere on the page. */
const englishShown = (page: Page) => {
  const all = flat(page.root);
  return [...Object.values(TEXT), UNKNOWN.text].filter((x) => all.includes(x));
};

test('issue 120 SG6 1: en, a posted invoice lacking all five: the lead, the five in order in the page’s words, under the done line', async (t) => {
  signedIn('owner', 'en');
  answer = () => printed('SINV-SG-0001', ALL_FIVE);
  const page = await invoicePage('SINV-SG-0001');
  try {
    t.equal(
      page.one('print-lacks'),
      null,
      'before printing: no list (it comes with the print)'
    );
    await page.click('print-send');
    t.deepEqual(
      listOf(page),
      {
        tone: 'warn',
        lead: EN.lead,
        items: [
          EN.company,
          EN.party,
          EN.postedTwoThree,
          EN.reason,
          EN.discount,
        ],
        allLi: true,
      },
      'a warning: the lead, then one item per lack in the answer’s order; lines 2 and 3 listed as the page lists; the party by name'
    );
    t.deepEqual(
      [
        page.text('print-done'),
        page.before('print-done', 'print-lacks'),
        saved,
      ],
      [
        'Saved SINV-SG-0001.pdf (1 page). Nothing is kept on the server.',
        true,
        ['SINV-SG-0001.pdf'],
      ],
      'still printed and saved: the done line, with the list under it'
    );
    t.deepEqual(englishShown(page), [], 'none of the agent’s English shown');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6 2: a draft with one uncoded line: give it a code before posting; one line’s words', async (t) => {
  signedIn('owner', 'en');
  answer = () =>
    printed(
      'SINV-SG-0002',
      [lack('SG_TAX_INVOICE_UNCODED_LINES', { lines: [2], draft: true })],
      true
    );
  const page = await invoicePage('SINV-SG-0002', 'Draft');
  try {
    await page.click('print-send');
    t.deepEqual(
      [page.text('print-done'), listOf(page)?.lead, listOf(page)?.items],
      [
        'Saved SINV-SG-0002.pdf (1 page), marked DRAFT: it is not posted.',
        EN.lead,
        [EN.draftTwo],
      ],
      'the draft’s done line, then its one uncoded line (uncodedDraft.one): no credit note offered'
    );
    t.deepEqual(englishShown(page), [], 'none of the agent’s English shown');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6 3: vi and pl: the lead and two items each; pl’s lines 2 and 3 read the .few form', async (t) => {
  const cases: [Lang, 'owner' | 'approver', SgTaxInvoiceLack[], string[]][] = [
    [
      'vi',
      'owner',
      [
        lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS'),
        lack('SG_TAX_INVOICE_UNCODED_LINES', { lines: [2, 3] }),
      ],
      [VI.lead, VI.company, VI.postedTwoThree],
    ],
    [
      'pl',
      'approver',
      [
        lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
        lack('SG_TAX_INVOICE_UNCODED_LINES', { lines: [2, 3] }),
      ],
      [PL.lead, PL.party, PL.postedTwoThree],
    ],
  ];
  t.equal(
    new Intl.PluralRules('pl-PL').select(2),
    'few',
    'Polish counts 2 lines with its .few form'
  );
  for (const [lang, who, warnings, [lead, ...items]] of cases) {
    signedIn(who, lang);
    answer = () => printed('SINV-SG-0003', warnings);
    const page = await invoicePage('SINV-SG-0003');
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page)?.lead, listOf(page)?.items, englishShown(page)],
        [lead, items, []],
        `${lang} (${
          who === 'owner' ? 'the owner' : 'a named approver'
        }): the lead and both items in ${lang}, lines 2 and 3 as ${lang} lists them; no English`
      );
    } finally {
      page.unmount();
    }
  }
  signedIn('viewer', 'en');
  const viewer = await invoicePage('SINV-SG-0003');
  try {
    t.deepEqual(
      [viewer.one('print-send'), viewer.one('print-lacks')],
      [null, null],
      'a viewer: no Print, so no list (a viewer can’t print)'
    );
  } finally {
    viewer.unmount();
  }
  t.end();
});

test('issue 120 SG6 4: an unknown code skipped; no warnings, or none, no list; a new print clears it', async (t) => {
  signedIn('owner', 'en');
  const page = await invoicePage('SINV-SG-0004');
  try {
    answer = () =>
      printed('SINV-SG-0004', [
        UNKNOWN,
        lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS'),
      ]);
    await page.click('print-send');
    t.deepEqual(
      listOf(page)?.items,
      [EN.company],
      'an unknown code is skipped; the known one is said'
    );
    answer = () => printed('SINV-SG-0004', [UNKNOWN]);
    await page.click('print-send');
    t.deepEqual(
      [page.one('print-lacks'), englishShown(page)],
      [null, []],
      'only an unknown code: no list at all, and not its English'
    );

    // A new print clears the list as it clears the done line: while it is
    // on its way, neither shows.
    answer = () => printed('SINV-SG-0004', ALL_FIVE);
    await page.click('print-send');
    t.equal(listOf(page)?.items.length, 5, 'printed with all five: the list');
    let release: (v: unknown) => void = () => undefined;
    answer = () =>
      new Promise((r) => {
        release = r;
      });
    const send = page.one('print-send')!.props.onClick as (
      e: unknown
    ) => unknown;
    const running = send({});
    await settle();
    t.deepEqual(
      [page.one('print-done'), page.one('print-lacks')],
      [null, null],
      'a new print on its way: the done line and the list are both gone'
    );
    release(printed('SINV-SG-0004', []));
    await running;
    await settle();
    t.deepEqual(
      [page.text('print-done') !== '', page.one('print-lacks')],
      [true, null],
      'its answer has warnings: []: done, and no list'
    );

    answer = () => printed('SINV-SG-0004', ALL_FIVE);
    await page.click('print-send');
    answer = () => printed('SINV-SG-0004');
    await page.click('print-send');
    t.deepEqual(
      [page.text('print-done') !== '', page.one('print-lacks')],
      [true, null],
      'an answer with no warnings (an older server’s): done, and no list'
    );

    answer = () => printed('SINV-SG-0004', ALL_FIVE);
    await page.click('print-send');
    answer = () => new ApiError(500, 'INTERNAL', 'synthetic failure');
    await page.click('print-send');
    t.deepEqual(
      [
        page.one('print-done'),
        page.one('print-lacks'),
        page.text('print-error'),
      ],
      [null, null, 'Not printed: INTERNAL: synthetic failure'],
      'a print that fails after one with a list: the error only, no list'
    );
    t.deepEqual(englishShown(page), [], 'none of the agent’s English shown');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6 6: an address the posted invoice keeps (fixed): a credit note and a new invoice, not print again; fixed false or missing: print again', async (t) => {
  const addresses = (extra: Partial<SgTaxInvoiceLack>) => [
    lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS', extra),
    lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY, ...extra }),
  ];
  /** An earlier answer's lacks: no `fixed` at all. */
  const noFixed = addresses({}).map((w) => {
    const out: Partial<SgTaxInvoiceLack> = { ...w };
    delete out.fixed;
    return out;
  });
  const cases: [Lang, string, unknown[], string[]][] = [
    [
      'en',
      'fixed: true',
      addresses({ fixed: true }),
      [EN.companyFixed, EN.partyFixed],
    ],
    [
      'vi',
      'fixed: true',
      addresses({ fixed: true }),
      [VI.companyFixed, VI.partyFixed],
    ],
    [
      'pl',
      'fixed: true',
      addresses({ fixed: true }),
      [PL.companyFixed, PL.partyFixed],
    ],
    ['en', 'fixed: false', addresses({ fixed: false }), [EN.company, EN.party]],
    ['en', 'no fixed (an earlier answer)', noFixed, [EN.company, EN.party]],
  ];
  t.deepEqual(
    noFixed.map((w) => 'fixed' in w),
    [false, false],
    'the earlier answer’s lacks carry no fixed'
  );
  for (const [lang, what, warnings, items] of cases) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0006', warnings);
    const page = await invoicePage('SINV-SG-0006');
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page)?.items, englishShown(page)],
        [items, []],
        `${lang}, a posted invoice, both addresses ${what}: ${
          what === 'fixed: true'
            ? 'kept as posted, so a credit note and a new invoice'
            : 'the agent adds them, then print again'
        }; no English`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 120 SG6 7: a credit note’s list leads with “this credit note”; an invoice’s with “this tax invoice”', async (t) => {
  const CREDIT = { returnAgainst: 'SINV-SG-0001' };
  const INVOICE = { returnAgainst: null };
  const credited = [
    lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
    lack('SG_CREDIT_NOTE_NO_REASON'),
  ];
  const cases: [
    Lang,
    string,
    { returnAgainst: string | null } | undefined,
    string[]
  ][] = [
    ['en', 'a credit note', CREDIT, [EN.leadCredit, EN.party, EN.reason]],
    ['pl', 'a credit note', CREDIT, [PL.leadCredit, PL.party, PL.reason]],
    ['vi', 'a credit note', CREDIT, [VI.leadCredit, VI.party, VI.reason]],
    ['en', 'an invoice', INVOICE, [EN.lead, EN.party, EN.reason]],
    [
      'en',
      'no model (an earlier answer)',
      undefined,
      [EN.lead, EN.party, EN.reason],
    ],
  ];
  for (const [lang, what, model, [lead, ...items]] of cases) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0007', credited, false, model);
    const page = await invoicePage('SINV-SG-0007');
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page)?.lead, listOf(page)?.items, englishShown(page)],
        [lead, items, []],
        `${lang}, ${what}: its own lead; the customer named in brackets; no English`
      );
    } finally {
      page.unmount();
    }
  }
  // A new print of an invoice after a credit note: the invoice's lead.
  signedIn('owner', 'en');
  const page = await invoicePage('SINV-SG-0007');
  try {
    answer = () => printed('SINV-SG-0007', credited, false, CREDIT);
    await page.click('print-send');
    answer = () => printed('SINV-SG-0007', credited, false, INVOICE);
    await page.click('print-send');
    t.equal(
      listOf(page)?.lead,
      EN.lead,
      'printed again as an invoice: “this tax invoice” again'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6 8: a posted credit note’s fixed addresses: the credit note’s own words, not the invoice’s', async (t) => {
  const CREDIT = { returnAgainst: 'SINV-SG-0001' };
  const fixedBoth = [
    lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS', { fixed: true }),
    lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY, fixed: true }),
  ];
  const cases: [Lang, string[]][] = [
    ['en', [EN.leadCredit, EN.companyFixedCredit, EN.partyFixedCredit]],
    ['pl', [PL.leadCredit, PL.companyFixedCredit, PL.partyFixedCredit]],
    ['vi', [VI.leadCredit, VI.companyFixedCredit, VI.partyFixedCredit]],
  ];
  for (const [lang, [lead, ...items]] of cases) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0008', fixedBoth, false, CREDIT);
    const page = await invoicePage('SINV-SG-0008');
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page)?.lead, listOf(page)?.items, englishShown(page)],
        [lead, items, []],
        `${lang}, a posted credit note, both addresses fixed: “this credit note”, ask the accountant; no English`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 120 SG6 9: a credit note’s GST worked out before the discount: the invoice it credits was saved before the check', async (t) => {
  const before = [lack('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT')];
  const cases: [Lang, string, { returnAgainst: string | null }, string[]][] = [
    [
      'en',
      'a credit note',
      { returnAgainst: 'SINV-SG-0001' },
      [EN.leadCredit, EN.discountCredit],
    ],
    [
      'pl',
      'a credit note',
      { returnAgainst: 'SINV-SG-0001' },
      [PL.leadCredit, PL.discountCredit],
    ],
    [
      'vi',
      'a credit note',
      { returnAgainst: 'SINV-SG-0001' },
      [VI.leadCredit, VI.discountCredit],
    ],
    ['en', 'an invoice', { returnAgainst: null }, [EN.lead, EN.discount]],
    ['pl', 'an invoice', { returnAgainst: null }, [PL.lead, PL.discount]],
  ];
  for (const [lang, what, model, [lead, ...items]] of cases) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0009', before, false, model);
    const page = await invoicePage('SINV-SG-0009');
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page)?.lead, listOf(page)?.items, englishShown(page)],
        [lead, items, []],
        `${lang}, ${what}: ${
          what === 'an invoice'
            ? 'this invoice was saved before the check'
            : 'the invoice it credits was saved before the check'
        }; no English`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 120 SG9a part 2 10: the customer’s GST registration number, after the customer’s address, in en, vi and pl; not without an SRCA-S line', async (t) => {
  const GST_WORDS: Record<'en' | 'vi' | 'pl', [string, string, string]> = {
    en: [
      EN.lead,
      EN.party,
      `The customer’s GST registration number (${PARTY}). IRAS asks a customer-accounting tax invoice to show it. The agent can add it; then print again.`,
    ],
    vi: [
      VI.lead,
      VI.party,
      `Mã số đăng ký GST của khách hàng (${PARTY}). IRAS yêu cầu Tax Invoice theo cơ chế bên mua kê khai phải ghi mã này. Agent có thể thêm mã này; sau đó hãy in lại.`,
    ],
    pl: [
      PL.lead,
      PL.party,
      `Numeru rejestracyjnego GST klienta (${PARTY}). IRAS wymaga go na fakturze (Tax Invoice) objętej rozliczeniem przez nabywcę. Agent może go dodać; potem wydrukuj ponownie.`,
    ],
  };
  // As print_document answers an SRCA-S invoice to a customer with neither
  // an address nor a GST number (agent-tools' SG9a (c) test).
  const caLacks = [
    lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
    lack('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER', { party: PARTY }),
  ];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0010', caLacks);
    const page = await invoicePage('SINV-SG-0010');
    try {
      await page.click('print-send');
      const [lead, party, gst] = GST_WORDS[lang];
      t.deepEqual(
        [listOf(page)?.lead, listOf(page)?.items, englishShown(page)],
        [lead, [party, gst], []],
        `${lang}: the customer’s address, then its GST registration number, by name; no English`
      );
    } finally {
      page.unmount();
    }
  }
  // An SR invoice to the same customer: print_document lists the address only.
  signedIn('owner', 'en');
  answer = () =>
    printed('SINV-SG-0011', [
      lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
    ]);
  const page = await invoicePage('SINV-SG-0011');
  try {
    await page.click('print-send');
    t.deepEqual(
      listOf(page)?.items,
      [EN.party],
      'no SRCA-S line: the address only, no GST number item'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 L26 11: the GST number’s item with confirmPage: the owner’s words and, on a line of its own under them, the link to Confirm older invoices’ UEN; a named approver’s words only; false or absent, the words as before; en, vi and pl', async (t) => {
  const OLD: Record<'en' | 'vi' | 'pl', string> = {
    en: `The customer’s GST registration number (${PARTY}). IRAS asks a customer-accounting tax invoice to show it. The agent can add it; then print again.`,
    vi: `Mã số đăng ký GST của khách hàng (${PARTY}). IRAS yêu cầu Tax Invoice theo cơ chế bên mua kê khai phải ghi mã này. Agent có thể thêm mã này; sau đó hãy in lại.`,
    pl: `Numeru rejestracyjnego GST klienta (${PARTY}). IRAS wymaga go na fakturze (Tax Invoice) objętej rozliczeniem przez nabywcę. Agent może go dodać; potem wydrukuj ponownie.`,
  };
  const OWNER: Record<'en' | 'vi' | 'pl', string> = {
    en: `${OLD.en} Or confirm the number from the original document yourself.`,
    vi: `${OLD.vi} Hoặc bạn tự xác nhận mã số theo chứng từ gốc.`,
    pl: `${OLD.pl} Albo potwierdź numer samodzielnie na podstawie oryginalnego dokumentu.`,
  };
  const OTHERS: Record<'en' | 'vi' | 'pl', string> = {
    en: `${OLD.en} Or the owner can confirm the number from the original document on the page Confirm older invoices’ UEN.`,
    vi: `${OLD.vi} Hoặc chủ sở hữu xác nhận mã số theo chứng từ gốc tại trang Xác nhận UEN trên hóa đơn cũ.`,
    pl: `${OLD.pl} Albo właściciel potwierdzi numer na podstawie oryginalnego dokumentu na stronie „Potwierdź UEN na starszych fakturach”.`,
  };
  /** The page's title, the link's words. */
  const TITLE: Record<'en' | 'vi' | 'pl', string> = {
    en: 'Confirm older invoices’ UEN',
    vi: 'Xác nhận UEN trên hóa đơn cũ',
    pl: 'Potwierdź UEN na starszych fakturach',
  };
  /** A link's path and its party, however the query is encoded. */
  const target = (href: unknown) => {
    const [where, query] = String(href).split('?');
    return `${where} party=${new URLSearchParams(query).get('party')}`;
  };
  const TO = `/invoicenow/confirm party=${PARTY}`;
  /** An item's own words: its text, without the line under them. */
  const own = (li: TestNode | undefined) =>
    li
      ? li.children
          .filter((c) => c.kind === 'text')
          .map(textOf)
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  const shown = async (
    who: 'owner' | 'approver',
    lang: 'en' | 'vi' | 'pl',
    confirmPage: boolean | undefined
  ) => {
    signedIn(who, lang);
    answer = () =>
      printed('SINV-SG-0012', [
        lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY }),
        lack('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER', {
          party: PARTY,
          ...(confirmPage === undefined ? {} : { confirmPage }),
        } as Partial<SgTaxInvoiceLack>),
      ]);
    const page = await invoicePage('SINV-SG-0012');
    try {
      await page.click('print-send');
      const items = page.byTest('print-lack');
      return {
        gst: own(items[1]),
        links: page.byTest('print-confirm-page').map((a) => {
          // The item's child that holds the link: Product/UX S4 (sweep 5),
          // a block of its own under the words, the link alone in it, not
          // the link inline after them (it wrapped in pl at 390 px).
          const line = items[1]?.children.find((c) => allNodes(c).includes(a));
          return {
            tag: a.tag,
            to: target(a.props.href),
            text: flat(a),
            // Inside the GST number's item, not the address's.
            inGstItem: allNodes(items[1]).includes(a),
            ownLine:
              !!line &&
              line !== a &&
              String(line.props.class ?? '')
                .split(/\s+/)
                .includes('block') &&
              flat(line) === flat(a),
          };
        }),
        english: englishShown(page),
      };
    } finally {
      page.unmount();
    }
  };
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const owner = await shown('owner', lang, true);
    t.deepEqual(
      owner,
      {
        gst: OWNER[lang],
        links: [
          {
            tag: 'a',
            to: TO,
            text: TITLE[lang],
            inGstItem: true,
            ownLine: true,
          },
        ],
        english: [],
      },
      `${lang}: the owner, confirmPage true: the words, then on a line of its own the link to the confirm page for the party`
    );
    // A named approver prints too (a viewer can't: test 3).
    t.deepEqual(
      await shown('approver', lang, true),
      { gst: OTHERS[lang], links: [], english: [] },
      `${lang}: a named approver, confirmPage true: the words name the page and say the owner confirms it there; no link`
    );
    for (const confirmPage of [false, undefined])
      t.deepEqual(
        await shown('owner', lang, confirmPage),
        { gst: OLD[lang], links: [], english: [] },
        `${lang}: the owner, confirmPage ${String(
          confirmPage
        )}: the words as before, no link`
      );
  }
  // A new print clears the link, as it clears the list.
  signedIn('owner', 'en');
  answer = () =>
    printed('SINV-SG-0013', [
      lack('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER', {
        party: PARTY,
        confirmPage: true,
      } as Partial<SgTaxInvoiceLack>),
    ]);
  const page = await invoicePage('SINV-SG-0013');
  try {
    await page.click('print-send');
    const first = page.byTest('print-confirm-page').length;
    answer = () => printed('SINV-SG-0013', []);
    await page.click('print-send');
    t.deepEqual(
      [first, page.byTest('print-confirm-page').length, listOf(page)],
      [1, 0, null],
      'printed again with nothing lacking: no list, no link'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 L26 11: a print for a company outside Singapore is unchanged: the done line, no list, no confirm page', async (t) => {
  signedIn('owner', 'en');
  const s = ses();
  Object.assign(s.session, {
    company: {
      id: 'sample-us',
      name: 'Sample US (sample)',
      currency: 'USD',
      timeZone: 'America/New_York',
    },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      currencyDecimals: 2,
      country: 'United States',
    },
  });
  // print_document answers every other print with `warnings: []`.
  answer = () => printed('SINV-US-0001', []);
  const page = await invoicePage('SINV-US-0001');
  try {
    t.equal(
      flat(page.one('print-send')),
      'Print (PDF)',
      'the button: Print (PDF)'
    );
    await page.click('print-send');
    t.deepEqual(
      [
        flat(page.one('print-done')),
        listOf(page),
        page.byTest('print-confirm-page').length,
        saved,
      ],
      [
        'Saved SINV-US-0001.pdf (1 page). Nothing is kept on the server.',
        null,
        0,
        ['SINV-US-0001.pdf'],
      ],
      'the PDF saved, the done line, no list and no confirm page'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6: teardown', (t) => {
  answer = () => printed('SINV-SG-0001');
  saved = [];
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
