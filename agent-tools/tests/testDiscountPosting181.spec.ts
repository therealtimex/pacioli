/**
 * #181: an invoice whose stored totals can't tell how its tax was worked out
 * (Invoice.storedTaxBaseWay). With a discount before tax, or one too small to
 * change the rounded tax, "net + tax - discount" is the total either way, and
 * v0.4.19 to v0.4.23 always read such an invoice as from before #122, its tax
 * worked out on the full price:
 *
 * - its taxable value was reported before the discount (the GST F5, India's
 *   GST register, the US sales tax report);
 * - a credit note for part of it took tax back on the full price;
 * - a Vietnam company's posted the discount on the discount account, where
 *   its approval showed it taken off the line.
 *
 * Here, in four countries, for sales and purchases, through the real approval
 * gate: what the approval showed is what posts, account by account; a note
 * takes back its share of the tax; and every account is back at 0 once all of
 * an invoice is returned. Then the invoices v0.4.23 already posted in Vietnam,
 * whose ledger rows are left alone, and which a note has to follow.
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  clearPostedReadingCaches,
  Invoice,
} from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getGstRegister } from 'reports/in/gstRegister';
import { getSalesTaxLiability } from 'reports/us/salesTaxLiability';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const SIDES = [SI, PI] as const;
type Side = typeof SIDES[number];
const TOKEN = 'test-approver-token-discount-posting-181';
const INCOME = 'Sample Sales (synthetic)';
const EXPENSE = 'Sample Costs (synthetic)';
const DISCOUNT = 'Sample Discounts (synthetic)';
const ITEM = 'Sample Service (synthetic)';
const PARTY = {
  [SI]: 'Sample Buyer (synthetic)',
  [PI]: 'Sample Supplier (synthetic)',
} as Record<string, string>;
const OVERSEAS = {
  [SI]: 'Sample Overseas Buyer (synthetic)',
  [PI]: 'Sample Overseas Supplier (synthetic)',
} as Record<string, string>;

type Country = {
  country: string;
  /** The tax templates of a sale and a purchase: taxed, and not. */
  taxed: [string, string];
  untaxed: [string | null, string | null];
  /** A line's rate, the currency's minor unit, and a discount too small to
   * move the tax on two of them. */
  rate: number;
  unit: number;
  small: number;
  /** 10% off 2 taxed + 2 untaxed, the first tax row stated a unit more: the
   * tax rows of the invoice, of a note for half of it, and of the note that
   * completes it. */
  stated: [number[], number[], number[]];
};

const COUNTRIES: Country[] = [
  {
    country: 'Singapore',
    taxed: ['SR', 'TX'],
    untaxed: ['ZR', 'ZP'],
    rate: 100,
    unit: 0.01,
    small: 0.05,
    // 9% of 180.00 is 16.20; v0.4.23's note for half took back 9.00.
    stated: [[16.21], [8.1], [8.11]],
  },
  {
    country: 'United States',
    taxed: ['Sample State 8', 'Sample State 8'],
    untaxed: [null, null],
    rate: 100,
    unit: 0.01,
    small: 0.05,
    stated: [[14.41], [7.2], [7.21]],
  },
  {
    country: 'India',
    taxed: ['GST-18', 'GST-18'],
    untaxed: ['Exempt-GST-0', 'Exempt-GST-0'],
    rate: 100,
    unit: 0.01,
    small: 0.02,
    // CGST and SGST, 9% each; only the first is stated.
    stated: [
      [16.21, 16.2],
      [8.1, 8.1],
      [8.11, 8.1],
    ],
  },
  {
    country: 'Vietnam',
    taxed: ['VAT-10-OUT', 'VAT-10-IN'],
    untaxed: ['VAT-KCT-OUT', 'VAT-KCT-IN'],
    rate: 10000000,
    unit: 1,
    small: 4,
    // v0.4.23's note for half took back 1,000,000.
    stated: [[1800001], [900000], [900001]],
  },
];

/** A line: rate, quantity, whether taxed, and any other fields. */
type Line = [number, number, boolean, Record<string, unknown>?];

for (const c of COUNTRIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const vietnam = c.country === 'Vietnam';
  let seq = 0;
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `dp181-${name}-${++seq}-abcdefgh`,
        agentId: 'dp181-agent',
        reason: 'issue 181 test (synthetic)',
        ...input,
      })
    ).result as Any;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);

  /** As the books hold it: nothing of it, or read from it, kept in memory. */
  const stored = async (schema: string, name: string) => {
    clearPostedReadingCaches();
    fyo.doc.removeFromCache(schema, name);
    return (await fyo.doc.getDoc(schema, name)) as Invoice;
  };
  type Row = { account: string; debit: unknown; credit: unknown };
  /** Debit less credit by account, the ones at 0 left out. */
  const net = (rows: Row[]) => {
    const by = new Map<string, Money>();
    for (const { account, debit, credit } of rows)
      by.set(
        account,
        (by.get(account) ?? fyo.pesa(0))
          .add(fyo.pesa(String(debit ?? 0)))
          .sub(fyo.pesa(String(credit ?? 0)))
      );
    return Object.fromEntries(
      [...by]
        .filter(([, m]) => !m.isZero())
        .map(([account, m]) => [account, m.float] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  };
  const ledger = async (...names: string[]) =>
    net(
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: ['in', names] },
      })) as Row[]
    );
  const taxOf = (doc: Invoice) =>
    (doc.taxes ?? []).map((r) => Math.abs(r.amount!.float));

  const draft = (
    schema: Side,
    date: string,
    lines: Line[],
    more: Record<string, unknown> = {}
  ) => {
    const side = SIDES.indexOf(schema);
    return fyo.doc.getNewDoc(schema, {
      party: PARTY[schema],
      date: parseCalendarDate(date),
      items: lines.map(([rate, quantity, taxed, other]) => ({
        item: ITEM,
        account: schema === SI ? INCOME : EXPENSE,
        rate: fyo.pesa(rate),
        quantity,
        tax: (taxed ? c.taxed : c.untaxed)[side] ?? undefined,
        ...(other ?? {}),
      })),
      ...more,
    } as DocValueMap) as Invoice;
  };

  /** Asked for and approved by a person. Returns the posting it showed. */
  const approve = async (of: {
    schemaName: string;
    name: string;
    action?: 'cancel';
  }) => {
    const { approval } = await tool('request_approval', of);
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    return (approval.posting ?? []) as Row[];
  };

  /**
   * Saved, approved by a person and posted. `state` gives the tax printed on
   * the paper, from the computed one. Returns it as stored, what its
   * approval showed, and its ledger rows.
   */
  const post = async (doc: Invoice, state?: (computed: Money) => Money) => {
    await doc.runFormulas();
    if (state) {
      const row = (doc.taxes as Doc[]).find(
        (r) => !(r.amount as Money).isZero()
      )!;
      await row.set('statedAmount', state(row.amount as Money));
      await doc.runFormulas();
    }
    await doc.sync();
    const of = { schemaName: doc.schemaName, name: doc.name! };
    fyo.doc.removeFromCache(of.schemaName, of.name);
    const posting = await approve(of);
    await tool('submit_document', of);
    return {
      name: of.name,
      doc: await stored(of.schemaName, of.name),
      showed: net(posting),
      ledger: await ledger(of.name),
    };
  };

  /** A draft note on `name`: `quantity` of each line, or all that's left. */
  const note = async (
    schema: Side,
    name: string,
    date: string,
    quantity?: number
  ) => {
    const doc = withReturnReason(
      await (await stored(schema, name)).getReturnDoc()
    ) as Invoice;
    await doc.set('date', parseCalendarDate(date));
    if (quantity)
      for (const item of doc.items as Doc[])
        await item.set('quantity', -quantity);
    return doc;
  };

  const TWO: Line[] = [
    [c.rate, 2, true],
    [c.rate, 2, false],
  ];
  const TEN = { discountPercent: 10 };
  const off = (amount: number) => ({
    setDiscountAmount: true,
    discountAmount: fyo.pesa(amount),
  });
  const unitMore = (m: Money) => m.add(fyo.pesa(c.unit));

  test(`${c.country}: setup, a company with discounting on`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: c.country,
        companyName: 'Sample Discount Co (synthetic)',
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      }),
      fyo
    );
    const account = async (
      name: string,
      rootType: string,
      accountType: string | undefined
    ) => {
      const [{ name: parentAccount }] = (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: true },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[];
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount,
          rootType,
          ...(accountType ? { accountType } : {}),
          isGroup: false,
        } as DocValueMap)
        .sync();
    };
    await account(INCOME, 'Income', 'Income Account');
    await account(EXPENSE, 'Expense', 'Expense Account');
    await account(DISCOUNT, 'Income', undefined);
    const settings = await fyo.doc.getDoc('AccountingSettings');
    await settings.setAndSync({
      enableDiscounting: true,
      discountAccount: DISCOUNT,
      ...(c.country === 'Singapore'
        ? { gstRegistrationNumber: 'M91234567X' }
        : {}),
    } as DocValueMap);
    if (c.country === 'United States') {
      await account('Sample State Tax (synthetic)', 'Liability', 'Tax');
      await fyo.doc
        .getNewDoc('Tax', {
          name: c.taxed[0],
          details: [{ account: 'Sample State Tax (synthetic)', rate: 8 }],
        } as DocValueMap)
        .sync();
    }
    await tool('create_party', { name: PARTY[SI], role: 'Customer' });
    await tool('create_party', { name: PARTY[PI], role: 'Supplier' });
    await tool('create_item', {
      name: ITEM,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: INCOME,
      expenseAccount: EXPENSE,
      tax: null,
    });
    t.equal(
      fyo.singles.AccountingSettings!.discountAccount,
      DISCOUNT,
      'the discount account'
    );
  });

  // #181 (lead's section 3b): the approval's posting is the ledger's.
  const ways = (docs: { doc: Invoice }[]) =>
    Promise.all(docs.map(({ doc }) => doc.taxBaseWay()));
  const small = off(c.small);
  const CASES: [string, Line[], Record<string, unknown>, typeof unitMore?][] = [
    ['10% off', TWO, TEN],
    ['10% off, its tax stated a unit more', TWO, TEN, unitMore],
    [
      '10% off, its tax stated a unit less',
      TWO,
      TEN,
      (m) => m.sub(fyo.pesa(c.unit)),
    ],
    ['a discount too small to move the tax', [[c.rate, 2, true]], small],
    [
      'its stated tax exactly the tax before the discount',
      [[c.rate, 2, true]],
      // 10 units off moves the tax by one.
      off(c.unit * 10),
      unitMore,
    ],
    [
      'its stated tax nearer to the tax before the discount',
      [
        [c.rate, 2, true],
        [c.rate, 2, true],
      ],
      off(c.unit * 10),
      (m) => m.add(fyo.pesa(c.unit * 2)),
    ],
  ];
  for (const schema of SIDES)
    test(`${c.country}, ${schema}: what its approval showed is what posts, and every account is back at 0 once it is all returned`, async (t) => {
      for (const [what, lines, more, state] of CASES) {
        const invoice = await post(
          draft(schema, '2026-01-10', lines, more),
          state
        );
        t.deepEqual(invoice.ledger, invoice.showed, `${what}: the invoice`);
        const half = await post(
          await note(schema, invoice.name, '2026-01-12', 1)
        );
        t.deepEqual(half.ledger, half.showed, `${what}: a note for half`);
        const rest = await post(await note(schema, invoice.name, '2026-01-14'));
        t.deepEqual(
          rest.ledger,
          rest.showed,
          `${what}: the note that completes it`
        );
        t.deepEqual(
          await ledger(invoice.name, half.name, rest.name),
          {},
          `${what}: nothing is left on any account`
        );

        const docs = [invoice, half, rest];
        if (more === TEN && state === unitMore)
          t.deepEqual(
            [docs.map((d) => taxOf(d.doc)), await ways(docs)],
            [c.stated, ['spread', 'spread', 'spread']],
            `${what}: the note for half takes back half the tax, the last one the rest; each reads as it was worked out`
          );
        // All of it at once: where v0.4.23 misread the invoice.
        if (state === unitMore || more !== TEN) {
          const again = await post(
            draft(schema, '2026-01-16', lines, more),
            state
          );
          const all = await post(await note(schema, again.name, '2026-01-18'));
          t.deepEqual(all.ledger, all.showed, `${what}: a note for all of it`);
          t.deepEqual(
            await ledger(again.name, all.name),
            {},
            `${what}: and nothing is left`
          );
          docs.push(again, all);
        }
        if (vietnam)
          t.deepEqual(
            [
              docs.filter((d) => DISCOUNT in d.ledger),
              new Set(await ways(docs)),
            ],
            [[], new Set(['spread'])],
            `${what}: the discount comes off the line, never on the discount account, and each reads so`
          );
      }
    });

  // The figures a report gives, per case in a month of its own.
  const month = (m: number) => `2026-${String(m).padStart(2, '0')}`;
  const bases = async (schema: Side, period: string): Promise<unknown> => {
    const [fromDate, toDate] = [`${period}-01`, `${period}-28`];
    const kind = schema === SI ? 'sales' : 'purchase';
    if (c.country === 'Singapore') {
      const { boxes } = await tool2('get_gst_f5_return', { period });
      return (boxes as Any[])
        .filter((b) => [1, 2, 4, 5, 6, 7].includes(b.box) && Number(b.exact))
        .map((b) => [b.box, b.exact]);
    }
    if (c.country === 'India') {
      const r = (await getGstRegister(fyo, {
        fromDate,
        toDate,
        kind,
      } as Any)) as Any;
      if (schema === PI) return [r.total.taxableValue];
      const g = await tool2('get_gstr1', { fromDate, toDate });
      const taxable =
        ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur'].reduce(
          (sum, key) => sum + Number(g.totals[key].taxableValue),
          0
        ) +
        ['nil', 'exempt', 'nonGst'].reduce(
          (sum, key) => sum + Number(g.totals.nil[key]),
          0
        );
      return [r.total.taxableValue, taxable.toFixed(2)];
    }
    if (vietnam) {
      const r = (await getVatInvoiceList(fyo, {
        fromDate,
        toDate,
        kind,
      } as Any)) as Any;
      return (r.byRate as Any[]).map((x) => [x.net, x.vat]);
    }
    const r = (await getSalesTaxLiability(fyo, {
      fromDate,
      toDate,
    } as Any)) as Any;
    return (r.jurisdictions as Any[]).map((j) => [j.taxableSales, j.tax]);
  };
  const tool2 = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;

  const REPORTS: Record<
    string,
    [string, Side, Line[], Record<string, unknown>, unknown][]
  > = {
    Singapore: [
      // Before: Boxes 1 and 4 200.00.
      [
        'one rate, 0.05 off',
        SI,
        [[200, 1, true]],
        off(0.05),
        [
          [1, '199.95'],
          [4, '199.95'],
          [6, '18.00'],
        ],
      ],
      // The same after tax. Before: 200.00.
      [
        'one rate, 0.05 off after tax',
        SI,
        [[200, 1, true]],
        { ...off(0.05), discountAfterTax: true },
        [
          [1, '199.95'],
          [4, '199.95'],
          [6, '18.00'],
        ],
      ],
      // v0.4.23's known limit. Before: 200.00 and 200.00.
      [
        'two types, 0.10 off',
        SI,
        [
          [200, 1, true],
          [200, 1, false],
        ],
        off(0.1),
        [
          [1, '199.95'],
          [2, '199.95'],
          [4, '399.90'],
          [6, '18.00'],
        ],
      ],
      // A discount on a zero-rated line never moves the GST, whatever its
      // size. Before: 5,000.00 and 6,000.00.
      [
        '10% off the zero-rated line, after tax',
        SI,
        [
          [1000, 1, true],
          [5000, 1, false, { itemDiscountPercent: 10 }],
        ],
        { discountAfterTax: true },
        [
          [1, '1000.00'],
          [2, '4500.00'],
          [4, '5500.00'],
          [6, '90.00'],
        ],
      ],
      [
        'a purchase, one rate, 0.05 off',
        PI,
        [[200, 1, true]],
        off(0.05),
        [
          [5, '199.95'],
          [7, '18.00'],
        ],
      ],
    ],
    // Before: 200.00.
    India: [
      [
        'one rate, 0.02 off',
        SI,
        [[200, 1, true]],
        off(0.02),
        ['199.98', '199.98'],
      ],
      ['a purchase', PI, [[200, 1, true]], off(0.02), ['199.98']],
    ],
    'United States': [
      [
        'one rate, 0.05 off',
        SI,
        [[200, 1, true]],
        off(0.05),
        [['199.95', '16.00']],
      ],
    ],
    // The invoice lists read the same before.
    Vietnam: [
      [
        'one rate, 4 off',
        SI,
        [[20000000, 1, true]],
        off(4),
        [['19999996', '2000000']],
      ],
      [
        'a purchase',
        PI,
        [[20000000, 1, true]],
        off(4),
        [['19999996', '2000000']],
      ],
    ],
  };
  /** 400.00 from before #122, half of it untaxed, 10% off, and half of the
   * untaxed returned. Before: Box 2 110.00, India 310.00. The US and Vietnam
   * lists read the same before. */
  const UNTAXED_RETURNED: Record<string, unknown> = {
    Singapore: [
      [1, '200.00'],
      [2, '100.00'],
      [4, '300.00'],
      [6, '18.00'],
    ],
    India: ['300.00', '300.00'],
    'United States': [['200.00', '16.00']],
    Vietnam: [
      ['18000000', '2000000'],
      ['9000000', '0'],
    ],
  };

  test(`${c.country}: reports take the taxable value after the discount, and reading changes nothing stored`, async (t) => {
    const raw = async () =>
      JSON.stringify(
        await Promise.all(
          [SI, PI, 'TaxSummary', ModelNameEnum.AccountingLedgerEntry].map(
            (schema) => fyo.db.getAllRaw(schema, { fields: ['*'] })
          )
        )
      );
    let m = 3;
    const done: [string, Side, string, unknown][] = [];
    for (const [what, schema, lines, more, want] of REPORTS[c.country]) {
      const period = month(m++);
      await post(draft(schema, `${period}-10`, lines, more));
      done.push([what, schema, period, want]);
    }
    const before = await raw();
    for (const [what, schema, period, want] of done)
      t.deepEqual(await bases(schema, period), want, `${what}: ${period}`);
    t.equal(await raw(), before, 'no stored figure and no ledger row changed');

    // Working it out reads the books, and a report asks several times.
    const proto = Invoice.prototype as {
      wayItsRowsTell: Invoice['wayItsRowsTell'];
    };
    const was = proto.wayItsRowsTell;
    const asked: string[] = [];
    proto.wayItsRowsTell = async function (this: Invoice) {
      asked.push(this.name!);
      return await was.call(this);
    };
    try {
      clearPostedReadingCaches();
      for (const [, schema, period] of done) await bases(schema, period);
      for (const [, schema, period] of done) await bases(schema, period);
    } finally {
      proto.wayItsRowsTell = was;
    }
    t.ok(asked.length, 'the reports ask which price a tax was worked out on');
    t.equal(asked.length, new Set(asked).size, 'once for each document');
  });

  /** Runs `fn` with taxBaseWay answering `way`, where it gives one. */
  const reading = async <T>(
    way: (doc: Invoice) => 'old' | 'spread' | undefined,
    fn: () => Promise<T>
  ): Promise<T> => {
    const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
    const was = proto.taxBaseWay;
    proto.taxBaseWay = async function (this: Invoice) {
      return way(this) ?? (await was.call(this));
    };
    try {
      return await fn();
    } finally {
      proto.taxBaseWay = was;
      clearPostedReadingCaches();
    }
  };
  /** As before #122: the tax worked out on the full price. */
  const before122 = (doc: Invoice, state?: (m: Money) => Money) =>
    reading(
      (d) => (d.submitted && !d._submitting ? undefined : 'old'),
      () => post(doc, state)
    );

  /** Posts `doc` as v0.4.23: by the old way, whatever its approval showed. */
  const as0423 = (doc: Invoice, state?: (m: Money) => Money) =>
    reading(
      (d) => (d._postingWay ? 'old' : undefined),
      () => post(doc, state)
    );

  test(`${c.country}: a note with only untaxed lines reads as its invoice`, async (t) => {
    const RUNS: [string, typeof post, 'old' | 'spread', number][] = [
      ['before #122', before122, 'old', 2],
      ['a new one', post, 'spread', 1.8],
    ];
    for (const schema of SIDES)
      for (const [what, how, way, off10] of RUNS) {
        const label = `${schema}, ${what}`;
        const invoice = await how(draft(schema, '2026-02-10', TWO, TEN));
        const docs = [invoice];
        const add = async (
          kind: string,
          lines: number[],
          change: (n: Invoice) => Promise<unknown>
        ) => {
          const doc = await note(schema, invoice.name, '2026-02-11');
          await change(doc);
          const n = await post(doc);
          docs.push(n);
          t.deepEqual(n.ledger, n.showed, `${label}, ${kind}: as approved`);
          t.deepEqual(
            [
              await n.doc.taxBaseWay(),
              (await n.doc.postedBases()).map((m) => Math.abs(m.float)),
            ],
            [way, lines.map((q) => (q * off10 * c.rate) / 2)],
            `${label}, ${kind}: reads ${way}`
          );
        };
        await add('one untaxed', [1], async (n) => {
          await n.remove('items', 0);
          await (n.items as Doc[])[0].set('quantity', -1);
        });
        if (schema === SI && way === 'old')
          t.deepEqual(
            await bases(schema, '2026-02'),
            UNTAXED_RETURNED[c.country],
            `${label}: the report takes back what it reported`
          );
        await add('one taxed, one untaxed', [1, 1], async (n) => {
          await (n.items as Doc[])[0].set('quantity', -1);
        });
        await add('the last one, taxed', [1], async () => undefined);
        t.deepEqual(
          await ledger(...docs.map((d) => d.name)),
          {},
          `${label}: every account is back at 0`
        );
      }
  });

  test(`${c.country}: an approval v0.4.23 gave posts what it showed, or is refused: never a third figure`, async (t) => {
    const CASES: [string, Line[], Record<string, unknown>, typeof unitMore?][] =
      [
        ['stated tax', TWO, TEN, unitMore],
        ['a small discount', [[c.rate, 2, true]], off(c.small)],
      ];
    for (const [what, lines, more, state] of CASES) {
      const invoice = await as0423(draft(SI, '2026-08-10', lines, more), state);
      // v0.4.23 read the invoice the old way, so its note for half too.
      const { of, showed } = await reading(
        (d) => (d.name === invoice.name ? 'old' : undefined),
        async () => {
          const doc = await note(SI, invoice.name, '2026-08-12', 1);
          await doc.sync();
          const of = { schemaName: SI, name: doc.name! };
          fyo.doc.removeFromCache(of.schemaName, of.name);
          return { of, showed: net(await approve(of)) };
        }
      );
      fyo.doc.removeFromCache(of.schemaName, of.name);
      let code = 'posted';
      try {
        await tool('submit_document', of);
      } catch (error) {
        code = (error as Any).code;
      }
      // On a stated tax, it took back the tax on the full price.
      t.deepEqual(
        [code, await ledger(of.name)],
        state ? ['APPROVAL_STALE', {}] : ['posted', showed],
        `${what}: ${state ? 'refused, nothing posted' : 'as it showed'}`
      );
    }
  });

  test(`${c.country}: a last note reads as its invoice, though what's left of the tax is exactly the other way's`, async (t) => {
    // Three at 10.09 less 0.12 carry 2.72 of tax before the discount, 2.71
    // after it. A note for one takes 0.91, which leaves the 1.81 that two
    // carry after it (other countries alike).
    const odd = { 'United States': 10.1, Vietnam: 100008 }[c.country] ?? 10.09;
    const two: Line[] = [[c.rate, 2, true]];
    const RUNS: [string, Line[], typeof post, unknown, typeof unitMore?][] = [
      // 17.98 on 199.80, stated 17.99: a note for one takes 8.99, which
      // leaves the 9.00 that one carries before the discount.
      ['stated tax', two, post, off(c.unit * 20), unitMore],
      ['before #122', [[odd, 3, true]], before122, off(c.unit * 12)],
      // A last note with little tax on it: the tax is the same both ways, and
      // its total has only what was left of the discount.
      [
        'before #122, after tax',
        [
          [c.rate, 2, true],
          [c.rate, 12, false],
        ],
        before122,
        { ...off(c.unit * 50), discountAfterTax: true },
      ],
      // The tax is the one before the discount, so only the total tells.
      [
        'after tax, stated tax',
        two,
        post,
        { ...off(c.unit * 8), discountAfterTax: true },
        unitMore,
      ],
    ];
    for (const schema of SIDES)
      for (const [what, lines, how, more, state] of RUNS) {
        const label = `${schema}, ${what}`;
        const invoice = await how(
          draft(schema, '2026-01-20', lines, more as Record<string, unknown>),
          state
        );
        const docs = [invoice];
        for (const quantity of [1, undefined]) {
          const n = await post(
            await note(schema, invoice.name, '2026-01-21', quantity)
          );
          t.deepEqual(n.ledger, n.showed, `${label}: a note as approved`);
          docs.push(n);
        }
        const way = how === before122 ? 'old' : 'spread';
        t.deepEqual(await ways(docs), [way, way, way], `${label}: all ${way}`);
        let left = fyo.pesa(0);
        for (const { doc } of docs)
          for (const base of await doc.postedBases()) left = left.add(base);
        t.ok(
          left.isZero(),
          `${label}: no taxable value is left (${left.float})`
        );
        t.deepEqual(
          await ledger(...docs.map((d) => d.name)),
          {},
          `${label}: every account is back at 0`
        );
      }
  });

  // The last note takes what's left of a tax that was typed, so its own tax
  // can be exactly either way's, and the ledger can't tell on a shared
  // account. It follows its invoice.
  for (const schema of SIDES)
    test(`${c.country}, ${schema}: a stated tax, the discount on the lines' own account, two part notes and the one that completes it, cancelled and posted again`, async (t) => {
      const settings = fyo.singles.AccountingSettings!;
      await settings.setAndSync(
        'discountAccount',
        schema === SI ? INCOME : EXPENSE
      );
      const THREE: Line[] = [
        [c.rate, 3, true],
        [c.rate, 3, false],
      ];
      const part = c.stated[1];
      const RUNS: [string, typeof before122, 'old' | 'spread', number[]][] = [
        ['before #122', before122, 'old', part.map((m) => m / 0.9)],
        ['v0.4.23', as0423, 'spread', part],
      ];
      for (const [what, how, way, tax] of RUNS) {
        const invoice = await how(
          draft(schema, '2026-08-16', THREE, TEN),
          unitMore
        );
        const exact = (more: number) =>
          tax.map((m, i) =>
            fyo
              .pesa(m)
              .add(i ? 0 : more)
              .round(2)
          );
        const names = [invoice.name];
        const add = async (date: string, quantity?: number) => {
          const n = await post(
            await note(schema, invoice.name, date, quantity)
          );
          names.push(n.name);
          t.deepEqual(n.ledger, n.showed, `${what}: a note as approved`);
          t.deepEqual(
            [
              (n.doc.taxes ?? []).map((r) => r.amount!.abs().round(2)),
              await n.doc.taxBaseWay(),
            ],
            [exact(quantity ? 0 : c.unit), way],
            `${what}: ${
              quantity ? 'a third of the computed tax' : "what's left of it"
            }, read as its invoice`
          );
          return n;
        };
        await add('2026-08-17', 1);
        await add('2026-08-18', 1);
        const before = await ledger(...names);
        const last = await add('2026-08-19');
        t.deepEqual(await ledger(...names), {}, `${what}: all returned: 0`);

        const of = { schemaName: schema, name: last.name };
        await approve({ ...of, action: 'cancel' });
        await tool('cancel_document', of);
        t.deepEqual(
          await ledger(...names),
          before,
          `${what}: the last note cancelled: as before it`
        );
        t.equal(
          await (await stored(schema, invoice.name)).taxBaseWay(),
          way,
          `${what}: its invoice still reads the same`
        );
        const again = await add('2026-08-20');
        t.deepEqual(
          again.ledger,
          last.ledger,
          `${what}: posted again: the same rows`
        );
        t.deepEqual(await ledger(...names), {}, `${what}: and back at 0`);
      }
      await settings.setAndSync('discountAccount', DISCOUNT);
    });

  test(`${c.country}: an invoice from before #122 whose tax differs keeps it, its stated tax and its notes too`, async (t) => {
    const OLD: [string, Line[], Record<string, unknown>, typeof unitMore?][] = [
      ['computed', TWO, TEN],
      ['stated', TWO, TEN, unitMore],
      // Half of it is too small to tell by its own tax: it follows its invoice.
      [
        'its tax a unit off, half of it not',
        [[c.rate, 2, true]],
        off(c.unit * 10),
      ],
    ];
    for (const [label, lines, more, state] of OLD) {
      const invoice = await before122(
        draft(SI, '2026-09-10', lines, more),
        state
      );
      const doc = await stored(SI, invoice.name);
      t.equal(await doc.taxBaseWay(), 'old', `${label}: read as it posted`);
      const half = await post(await note(SI, invoice.name, '2026-09-12', 1));
      t.equal(
        await (await stored(SI, half.name)).taxBaseWay(),
        'old',
        `${label}: a note for half follows it`
      );
      t.deepEqual(half.ledger, half.showed, `${label}: and posts as approved`);
      const rest = await post(await note(SI, invoice.name, '2026-09-14'));
      t.deepEqual(
        await ledger(invoice.name, half.name, rest.name),
        {},
        `${label}: nothing is left once it is all returned`
      );
    }
  });

  test(`${c.country}: a note whose own tax or total tells reads by it, not by its invoice`, async (t) => {
    const after = { ...TEN, discountAfterTax: true };
    const RUNS: [string, Record<string, unknown>, typeof unitMore?][] = [
      ['its computed tax', TEN],
      // A stated tax is neither way's, but its total is only one's.
      ['its total, its tax stated', after, unitMore],
    ];
    for (const schema of SIDES)
      for (const [what, more, state] of RUNS) {
        const invoice = await before122(draft(schema, '2026-03-20', TWO, more));
        const doc = await note(schema, invoice.name, '2026-03-21', 1);
        const n = await reading(
          (d) => (d.isReturn ? 'spread' : undefined),
          () => post(doc, state)
        );
        t.deepEqual(
          [
            await (await stored(schema, invoice.name)).taxBaseWay(),
            await (await stored(schema, n.name)).taxBaseWay(),
          ],
          ['old', 'spread'],
          `${schema}: ${what}`
        );
      }
  });

  if (vietnam)
    test('Vietnam: a note with only untaxed lines whose ledger shows the discount in them reads after it, as v0.4.23 posted it', async (t) => {
      for (const schema of SIDES) {
        const invoice = await before122(draft(schema, '2026-02-20', TWO, TEN));
        const doc = await note(schema, invoice.name, '2026-02-21', 1);
        await doc.remove('items', 0);
        const n = await reading(
          (d) => (d.isReturn ? 'spread' : undefined),
          () => post(doc)
        );
        const account = schema === SI ? INCOME : EXPENSE;
        t.deepEqual(
          [
            Math.abs(n.ledger[account]),
            await (await stored(schema, invoice.name)).taxBaseWay(),
            await (await stored(schema, n.name)).taxBaseWay(),
          ],
          [0.9 * c.rate, 'old', 'spread'],
          `${schema}: as its ledger rows, not as its invoice`
        );
      }
    });

  if (vietnam) vietnamPosted();

  /** What v0.4.19 to v0.4.23 already posted in Vietnam. */
  function vietnamPosted() {
    const USD = { currency: 'USD', exchangeRate: 26000 };
    const POSTED: [
      string,
      Line[],
      Record<string, unknown>,
      ((m: Money) => Money) | undefined,
      /** The discount as posted, in đồng. */
      number,
      /** The VAT of a note for half, in the invoice's currency. */
      number
    ][] = [
      ['10% off, stated VAT', TWO, TEN, unitMore, 4000000, 900000],
      ['4 đồng off', [[c.rate, 2, true]], off(4), undefined, 4, 1000000],
      [
        '10% off two lines on one account, one 10% off itself, stated VAT',
        [
          [c.rate, 2, true, { itemDiscountPercent: 10 }],
          [c.rate, 2, false],
        ],
        TEN,
        unitMore,
        3800000,
        810000,
      ],
      [
        'USD, 10% off, stated VAT',
        [
          [100, 2, true],
          [100, 2, false],
        ],
        { ...TEN, ...USD },
        (m) => m.add(fyo.pesa(0.01)),
        1040000,
        9,
      ],
    ];
    test('Vietnam: setup, an overseas buyer and supplier', async (t) => {
      for (const schema of SIDES)
        await tool('create_party', {
          name: OVERSEAS[schema],
          role: schema === SI ? 'Customer' : 'Supplier',
          currency: 'USD',
        });
      t.equal(
        await fyo.getValue('Party', OVERSEAS[SI], 'currency'),
        'USD',
        'in USD'
      );
    });

    const payable = async (schema: Side) =>
      (
        await leaf({ accountType: schema === SI ? 'Receivable' : 'Payable' })
      )[0];

    for (const schema of SIDES)
      test(`Vietnam, ${schema}: one v0.4.23 posted on the discount account keeps its rows, and its notes bring every account back to 0`, async (t) => {
        const sign = schema === SI ? 1 : -1;
        for (const [what, lines, more, state, discount, half] of POSTED)
          for (const parts of [1, 2]) {
            const invoice = await as0423(
              draft(schema, '2026-10-10', lines, {
                ...more,
                account: await payable(schema),
                ...('currency' in more ? { party: OVERSEAS[schema] } : {}),
              }),
              state
            );
            const label = `${what}, ${parts === 1 ? 'one note' : 'two notes'}`;
            t.equal(
              invoice.ledger[DISCOUNT],
              sign * discount,
              `${label}: posted on the discount account, as v0.4.23 did`
            );
            t.notOk(
              DISCOUNT in invoice.showed,
              `${label}: which its approval didn't show`
            );
            const doc = await stored(schema, invoice.name);
            const state1 = await doc.loadTaxBase();
            t.deepEqual(
              [state1.way, state1.linesInFull],
              ['spread', true],
              `${label}: read on the discounted price, its lines posted in full`
            );
            t.deepEqual(
              doc.getPostedLineAmounts().lines.map((m) => m.float),
              (doc.items ?? []).map(
                (i) =>
                  i.amount!.float * (1 - (i.itemDiscountPercent ?? 0) / 100)
              ),
              `${label}: its lines as its ledger has them`
            );
            const names = [invoice.name];
            for (let i = 1; i <= parts; i++) {
              const n = await post(
                await note(
                  schema,
                  invoice.name,
                  `2026-10-1${i + 1}`,
                  i < parts ? 1 : undefined
                )
              );
              names.push(n.name);
              t.deepEqual(
                n.ledger,
                n.showed,
                `${label}: note ${i} as approved`
              );
              if (parts === 2 && i === 1)
                t.deepEqual(
                  taxOf(n.doc),
                  [half],
                  `${label}: the note for half takes back half the VAT`
                );
            }
            t.deepEqual(
              await ledger(...names),
              {},
              `${label}: every account is back at 0`
            );
          }
      });

    test('Vietnam: one v0.4.23 posted on the discount account, cancelled, or its note: each reverses its own rows', async (t) => {
      const cancel = async (name: string) => {
        const of = { schemaName: SI, name };
        await approve({ ...of, action: 'cancel' });
        await tool('cancel_document', of);
      };
      const reads = async (name: string) => {
        const state = await (await stored(SI, name)).loadTaxBase();
        return [state.way, state.linesInFull];
      };
      const invoice = await as0423(draft(SI, '2026-10-20', TWO, TEN), unitMore);
      const half = await post(await note(SI, invoice.name, '2026-10-21', 1));
      await cancel(half.name);
      t.deepEqual(await ledger(half.name), {}, 'the note: nothing is left');
      t.deepEqual(
        await ledger(invoice.name),
        invoice.ledger,
        'the invoice keeps its rows'
      );
      const alone = await as0423(draft(SI, '2026-10-20', TWO, TEN), unitMore);
      await cancel(alone.name);
      t.deepEqual(await ledger(alone.name), {}, 'an invoice: nothing is left');
      t.deepEqual(
        [await reads(alone.name), await reads(half.name)],
        [
          ['spread', true],
          ['spread', true],
        ],
        'both still read as they posted, not by the rows that reversed them'
      );
    });

    // The lead's case: TT133 has no account for discounts given, so 511 can
    // be both. "In full, less the discount" is then "netted" on it.
    for (const schema of SIDES)
      test(`Vietnam, ${schema}: the discount account is the lines' own account, so the ledger can't tell`, async (t) => {
        const settings = fyo.singles.AccountingSettings!;
        const own = schema === SI ? INCOME : EXPENSE;
        await settings.setAndSync('discountAccount', own);
        const full = c.rate * 4;
        const runs: [string, typeof before122, typeof unitMore?, number?][] = [
          ['before #122', before122, undefined, full],
          ['before #122, stated VAT', before122, unitMore, full],
          ['v0.4.23, stated VAT', as0423, unitMore, full * 0.9],
        ];
        for (const [what, how, state, taxable] of runs)
          for (const quantity of [1, undefined]) {
            const label = `${what}, ${quantity ? 'two notes' : 'one note'}`;
            const invoice = await how(
              draft(schema, '2026-12-01', TWO, TEN),
              state
            );
            const doc = await stored(schema, invoice.name);
            const bases = doc.basesOf(await doc.loadTaxBase());
            t.equal(
              bases.reduce((sum, m) => sum.add(m.abs()), fyo.pesa(0)).float,
              taxable,
              `${label}: its taxable value is the one its tax was worked out on`
            );
            const names = [invoice.name];
            for (const q of quantity ? [quantity, undefined] : [undefined]) {
              const n = await post(
                await note(schema, invoice.name, '2026-12-03', q)
              );
              names.push(n.name);
              t.deepEqual(n.ledger, n.showed, `${label}: a note as approved`);
              if (q)
                t.deepEqual(
                  taxOf(n.doc),
                  [taxable === full ? 1000000 : 900000],
                  `${label}: half of it takes back half the VAT`
                );
            }
            t.deepEqual(
              await ledger(...names),
              {},
              `${label}: every account is back at 0`
            );
          }
        // Another discount account since, and the invoice from before it
        // kept its own: a computed tax still tells.
        const { name } = await before122(draft(schema, '2026-12-01', TWO, TEN));
        const half = await post(await note(schema, name, '2026-12-03', 1));
        await settings.setAndSync('discountAccount', DISCOUNT);
        for (const n of [name, half.name]) {
          await fyo.db.update(schema, {
            name: n,
            discountAccount: null,
          } as Any);
          t.equal(
            await (await stored(schema, n)).taxBaseWay(),
            'old',
            `its ${
              n === name ? 'tax' : 'invoice'
            } tells, whatever the discount account is now`
          );
        }
      });

    test("Vietnam: a line account its other rows post to doesn't tell", async (t) => {
      const { name } = await post(draft(SI, '2026-12-05', TWO, TEN));
      const settings = fyo.singles.AccountingSettings!;
      const { roundOffAccount } = settings;
      const told = async (share?: (doc: Any) => void) => {
        const doc = await stored(SI, name);
        share?.(doc);
        const way = await doc.wayItsLedgerTells(
          await doc.computeTaxBase('spread')
        );
        settings.roundOffAccount = roundOffAccount;
        settings.discountAccount = DISCOUNT;
        return way;
      };
      t.equal(await told(), 'spread', 'an account of its own tells');
      const SHARED: [string, (doc: Any) => void][] = [
        ['its discount', (d) => (d.discountAccount = INCOME)],
        ["the settings' discount", () => (settings.discountAccount = INCOME)],
        ['Round Off', () => (settings.roundOffAccount = INCOME)],
        ['its points', (d) => (d.loyaltyExpenseAccount = INCOME)],
        ['its customer', (d) => (d.account = INCOME)],
        ['its VAT', (d) => (d.taxes[0].account = INCOME)],
      ];
      for (const [what, share] of SHARED)
        t.equal(await told(share), undefined, `shared with ${what}: untold`);
    });

    test('Vietnam: one with no ledger rows (an older file) reads by its tax, and a note on it opens', async (t) => {
      const invoice = await post(draft(SI, '2026-10-22', TWO, TEN), unitMore);
      const rows = (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        { fields: ['*'], filters: { referenceName: invoice.name } }
      )) as Any[];
      const doc = await stored(SI, invoice.name);
      const all = fyo.db.getAllRaw.bind(fyo.db);
      // As if its rows weren't brought in.
      (fyo.db as Any).getAllRaw = async (schema: string, options: Any) =>
        schema === ModelNameEnum.AccountingLedgerEntry
          ? ((await all(schema, options)) as Any[]).filter(
              (r) => r.referenceName && r.referenceName !== invoice.name
            )
          : await all(schema, options);
      try {
        const state = await doc.loadTaxBase();
        t.deepEqual(
          [state.way, !!state.linesInFull],
          ['spread', false],
          'on the discounted price, the discount in the lines'
        );
        const draftNote = await note(SI, invoice.name, '2026-10-23', 1);
        await draftNote.runFormulas();
        t.deepEqual(taxOf(draftNote), [900000], 'half its VAT');
      } finally {
        delete (fyo.db as Any).getAllRaw;
      }
      t.ok(rows.length, 'its rows are still there');
    });

    test('Vietnam: a company with no discount account', async (t) => {
      const settings = fyo.singles.AccountingSettings!;
      const roundOff = settings.roundOffAccount as string;
      const none = async () => {
        // A null isn't stored, and any reload brings the old account back.
        await settings.setAndSync('discountAccount', null);
        await fyo.db.deleteAll('SingleValue', {
          parent: 'AccountingSettings',
          fieldname: 'discountAccount',
        });
      };
      await none();
      for (const schema of SIDES) {
        const sign = schema === SI ? 1 : -1;
        const invoice = await post(
          draft(schema, '2026-11-10', TWO, TEN),
          unitMore
        );
        t.deepEqual(invoice.ledger, invoice.showed, `${schema}: as approved`);
        t.notOk(
          roundOff in invoice.ledger,
          `${schema}: nothing on the round-off account (v0.4.23: 4,000,000)`
        );
        const all = await post(await note(schema, invoice.name, '2026-11-12'));
        t.deepEqual(
          await ledger(invoice.name, all.name),
          {},
          `${schema}: a note for all of it posts, and nothing is left`
        );

        // Posted by v0.4.23: the discount is on the round-off account.
        const before = await as0423(
          draft(schema, '2026-11-14', TWO, TEN),
          unitMore
        );
        t.equal(
          before.ledger[roundOff],
          sign * 4000000,
          `${schema}: v0.4.23 put the discount on the round-off account`
        );
        await refusedNote(t, schema, before.name);
        await settings.setAndSync('discountAccount', DISCOUNT);
        const legacyNote = await post(
          await note(schema, before.name, '2026-11-17')
        );
        t.deepEqual(
          await ledger(before.name, legacyNote.name),
          {},
          `${schema}: after setting an account, a full note clears the old Round Off rows`
        );
        await none();
      }
      await settings.setAndSync('discountAccount', DISCOUNT);
    });

    test('Vietnam: a many-invoice report bounds the legacy ledger reads', async (t) => {
      const count = 30;
      const made = new Set<string>();
      for (let i = 0; i < count; i++)
        made.add(
          (await as0423(draft(SI, '2026-12-10', TWO, TEN), unitMore)).name
        );
      clearPostedReadingCaches();
      const db = fyo.db as Any;
      const getAllRaw = db.getAllRaw.bind(db);
      const proto = Invoice.prototype as Any;
      const way = proto.wayItsLedgerTells;
      let inside = false;
      let scoped = 0;
      let unscoped = 0;
      let totalLedger = 0;
      proto.wayItsLedgerTells = async function (this: Invoice, state: unknown) {
        inside = true;
        try {
          return await way.call(this, state);
        } finally {
          inside = false;
        }
      };
      db.getAllRaw = async (schema: string, options: Any) => {
        if (
          schema === ModelNameEnum.AccountingLedgerEntry &&
          made.has(options?.filters?.referenceName)
        )
          totalLedger++;
        if (
          inside &&
          schema === ModelNameEnum.AccountingLedgerEntry &&
          made.has(options?.filters?.referenceName)
        ) {
          if (
            options?.filters?.referenceType === SI &&
            typeof options?.filters?.referenceName === 'string' &&
            options?.filters?.account
          )
            scoped++;
          else unscoped++;
        }
        return await getAllRaw(schema, options);
      };
      try {
        await bases(SI, '2026-12');
        await bases(SI, '2026-12');
      } finally {
        db.getAllRaw = getAllRaw;
        proto.wayItsLedgerTells = way;
      }
      t.equal(
        unscoped,
        0,
        'each legacy ledger query names its invoice and accounts'
      );
      t.ok(scoped >= count, 'the report examined the legacy invoices');
      t.ok(scoped <= count * 2, 'two reads stay linear in invoice count');
      t.ok(
        totalLedger <= count * 4,
        'all ledger reads stay linear in invoice count'
      );
      t.comment(
        `30 invoices, two report reads: ${totalLedger} total ledger queries, ${scoped} added account-scoped queries (base: 60 total)`
      );
    });

    const refusedNote = async (t: Test, schema: Side, name: string) => {
      const doc = await note(schema, name, '2026-11-16');
      await doc.runFormulas();
      try {
        await doc.sync();
        t.fail(`${schema}: a note on it was saved`);
      } catch (error) {
        t.match(
          String((error as Error).message),
          /Discount Account is not set/,
          `${schema}: a note on it is refused, as before`
        );
      }
    };
  }

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
