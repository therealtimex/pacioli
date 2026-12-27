/**
 * Issue 133: the agent drafts a return for an invoice whose discount is taken
 * after tax. Four countries, sales and bills, through the agent's tool and the
 * real approval, the books read anew at every step:
 *
 * - two parts and the rest, for a discount on the whole, on lines or both, a
 *   percentage or an amount: what the approval showed is what posts, each note
 *   is what the desk's own return posts, and every account is at 0 at the end;
 * - the same for an invoice from before issue 122, whose tax is on the price
 *   before the discount, and for a stated tax;
 * - a note posted between the draft and the approval: posted as shown, or
 *   refused with nothing posted;
 * - what the approver's page says of it: the discount without its tax, or, on
 *   an old invoice, all of it, and nothing worked out once the draft changed;
 * - the VAT return and the GST F5 after a part came back.
 *
 * The books are set up as in testDiscountPosting181. Companies, names and
 * figures are made up (shared rule 9).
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
import { handleApprovalsRequest } from '../approverHttp';
import type { AfterTaxDiscount } from '../viewTypes';
import { approvalsPostingGate } from '../postingGate';
import { documentView } from '../../ui/src/lib/view';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const SIDES = [SI, PI] as const;
type Side = typeof SIDES[number];
const TOKEN = 'test-approver-token-after-tax-133';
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
        idempotencyKey: `at133-${name}-${++seq}-abcdefgh`,
        agentId: 'at133-agent',
        reason: 'issue 133 test (synthetic)',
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

  const tool2 = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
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
    return (r.jurisdictions as Any[]).map((j) => [j.taxable, j.tax]);
  };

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

  type Part = { line: number; quantity: number }[] | undefined;
  const draftNote = async (
    schema: Side,
    name: string,
    date: string,
    part?: Part
  ) =>
    (await tool('create_draft_credit_note', {
      invoiceType: schema,
      invoice: name,
      date,
      returnReason: 'Returned (synthetic)',
      ...(part ? { lines: part.map((l) => ({ item: ITEM, ...l })) } : {}),
    })) as Any;
  const figures = (d: Invoice) => [
    d.netTotal!.float,
    (d.taxes ?? []).map((r) => r.amount!.float),
    d.grandTotal!.float,
  ];
  /** The approver's page of the last request for `name`. */
  const page = async (id: string) => {
    const { payload } = (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        query: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
    const { snapshot, afterTaxDiscount } = payload.approval as {
      snapshot: Any;
      afterTaxDiscount?: AfterTaxDiscount;
    };
    const { amounts } = documentView(snapshot, null, 'en', afterTaxDiscount);
    return {
      afterTaxDiscount,
      worked: amounts?.worked,
      full: !!amounts?.taxOnFull,
      rows: (amounts?.rows ?? []).map((r) => ({
        key: r.key,
        amount: Number(r.amount),
        ...(r.params?.amount ? { named: Number(r.params.amount) } : {}),
      })),
    };
  };
  const requestOf = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AgentApproval', {
        fields: ['name'],
        filters: { referenceName: name },
      })) as { name: string }[]
    )[0].name;
  /** The tool's draft, read anew, approved, read anew and posted. */
  const toolPost = async (
    schema: Side,
    name: string,
    date: string,
    part?: Part
  ) => {
    const made = await draftNote(schema, name, date, part);
    const of = { schemaName: schema, name: made.name as string };
    const drafted = figures((await fyo.doc.getDoc(schema, of.name)) as Invoice);
    const anew = figures(await stored(schema, of.name));
    fyo.doc.removeFromCache(schema, of.name);
    const showed = net(await approve(of));
    const box = await page(await requestOf(of.name));
    clearPostedReadingCaches();
    fyo.doc.removeFromCache(schema, of.name);
    await tool('submit_document', of);
    const doc = await stored(schema, of.name);
    return {
      made,
      name: of.name,
      doc,
      showed,
      box,
      ledger: await ledger(of.name),
      figures: [drafted, anew, figures(doc)],
    };
  };
  /** The desk's return of the same goods. */
  const deskPost = async (
    schema: Side,
    name: string,
    date: string,
    part?: Part
  ) => {
    const doc = await note(schema, name, date);
    const rows = doc.items as Doc[];
    if (part)
      for (let i = rows.length - 1; i >= 0; i--) {
        const its = part.find((p) => p.line === i + 1);
        if (its) await rows[i].set('quantity', -its.quantity);
        else await doc.remove('items', i);
      }
    return await post(doc);
  };

  const MIX: Line[] = [
    [c.rate, 3, true],
    [c.rate / 4, 5, false],
  ];
  const OWN: Line[] = [
    [c.rate, 3, true, { itemDiscountPercent: 7.5 }],
    [c.rate / 4, 5, false],
  ];
  const each = {
    setItemDiscountAmount: true,
    itemDiscountAmount: fyo.pesa(c.unit * 333),
  };
  const EACH: Line[] = [
    [c.rate, 3, true, each],
    [c.rate / 4, 5, true],
  ];
  const AFTER = { discountAfterTax: true };
  const KINDS: [string, Line[], Record<string, unknown>, string][] = [
    [
      '12.5% off the whole',
      MIX,
      { ...AFTER, discountPercent: 12.5 },
      'amounts.discountAfterLessPercent',
    ],
    [
      'an amount off the whole',
      MIX,
      { ...AFTER, ...off(c.unit * 1001) },
      'amounts.discountAfterLess',
    ],
    ['7.5% off a line', OWN, AFTER, 'amounts.discountsAfterLess'],
    [
      '7.5% off a line and 3.3% off the whole',
      OWN,
      { ...AFTER, discountPercent: 3.3 },
      'amounts.discountsAfterLess',
    ],
    [
      'an amount off each unit and off the whole',
      EACH,
      { ...AFTER, ...off(c.unit * 1001) },
      'amounts.discountsAfterLess',
    ],
  ];
  const WAYS: [string, (d: Invoice) => ReturnType<typeof post>][] = [
    ['a new one', (d) => post(d)],
    ['before issue 122', (d) => before122(d)],
    ['a stated tax', (d) => post(d, unitMore)],
  ];
  const STEPS: Part[] = [
    [
      { line: 1, quantity: 1 },
      { line: 2, quantity: 2 },
    ],
    [{ line: 1, quantity: 2 }],
    undefined,
  ];

  for (const [k, [kind, lines, more, label]] of KINDS.entries())
    test(`${c.country}: ${kind}, after tax: two parts and the rest`, async (t) => {
      for (const [w, [way, how]] of WAYS.entries()) {
        // Every kind on one side, and each way on both over the kinds.
        const schema = SIDES[(k + w) % 2];
        const its = `${schema}, ${way}`;
        const invoice = await how(draft(schema, '2026-02-10', lines, more));
        const twin = await how(draft(schema, '2026-02-10', lines, more));
        const docs = [invoice.name];
        const twins = [twin.name];
        for (const [i, part] of STEPS.entries()) {
          const n = await toolPost(schema, invoice.name, '2026-02-11', part);
          const desk = await deskPost(schema, twin.name, '2026-02-11', part);
          docs.push(n.name);
          twins.push(desk.name);
          t.deepEqual(n.ledger, n.showed, `${its}, ${i + 1}: as approved`);
          t.deepEqual(
            n.figures,
            [n.figures[0], n.figures[0], n.figures[0]],
            `${its}, ${i + 1}: drafted, read anew and posted the same`
          );
          t.deepEqual(n.ledger, desk.ledger, `${its}, ${i + 1}: as the desk's`);
          const old = how === WAYS[1][1];
          const { box } = n;
          const mine = `${its}, ${i + 1}: the box`;
          // The rest can be a line without tax, or without a discount.
          if (part || lines === EACH)
            t.deepEqual(
              [box.afterTaxDiscount?.tax, box.full, box.rows[1]?.key],
              [
                old ? 'full' : 'less',
                old,
                old
                  ? 'amounts.discountAfterFull'
                  : part
                  ? label
                  : 'amounts.discountsAfterLess',
              ],
              `${mine}, its words`
            );
          t.equal(
            !!box.worked,
            !!box.afterTaxDiscount,
            `${mine} is worked out`
          );
          if (!box.worked) continue;
          const [, discount, , , total] = box.rows;
          t.deepEqual(
            [Math.abs(discount.amount), total.amount],
            [Math.abs(n.ledger[DISCOUNT] ?? 0), n.doc.grandTotal!.float],
            `${mine} has the discount and the total that post`
          );
          // A named amount is the note's own: the discount, and a tax in it.
          if (discount.named !== undefined)
            t.ok(
              Math.abs(discount.amount) <= discount.named &&
                discount.named <= Math.abs(discount.amount) * 1.19,
              `${mine} names ${discount.named} for ${discount.amount}`
            );
        }
        t.deepEqual(await ledger(...docs), {}, `${its}: every account at 0`);
        t.deepEqual(await ledger(...twins), {}, `${its}: the desk's too`);
      }
    });

  test(`${c.country}: a percentage beside a line's own: the note's share is an amount, and the answer says so`, async (t) => {
    const invoice = await post(
      draft(SI, '2026-02-12', OWN, { ...AFTER, discountPercent: 3.3 })
    );
    const made = await draftNote(SI, invoice.name, '2026-02-13', [
      { line: 1, quantity: 1 },
    ]);
    t.equal(
      made.creditNote.discountShare,
      '3.3% on the invoice; this note takes its share as an amount.'
    );
    const plain = await post(
      draft(SI, '2026-02-12', MIX, { ...AFTER, discountPercent: 10 })
    );
    const other = await draftNote(SI, plain.name, '2026-02-13', [
      { line: 1, quantity: 1 },
    ]);
    t.equal(other.creditNote.discountShare, undefined, 'else nothing');
    t.deepEqual(other.afterTaxDiscount, { tax: 'less' });
  });

  test(`${c.country}: a changed draft: the page works nothing out`, async (t) => {
    const invoice = await post(
      draft(SI, '2026-02-14', MIX, { ...AFTER, discountPercent: 10 })
    );
    const made = await draftNote(SI, invoice.name, '2026-02-15', [
      { line: 1, quantity: 2 },
    ]);
    const { approval } = await tool('request_approval', {
      schemaName: SI,
      name: made.name,
    });
    t.deepEqual(
      (await page(approval.id)).afterTaxDiscount,
      { tax: 'less' },
      'as signed'
    );
    const doc = await stored(SI, made.name);
    await (doc.items as Doc[])[0].set('quantity', -1);
    await doc.runFormulas();
    await doc.sync();
    const now = await page(approval.id);
    t.equal(now.afterTaxDiscount, undefined, 'changed since');
    t.equal(now.worked, false, 'as entered');
  });

  const BETWEEN: [string, Part, { line: number; quantity: number }][] = [
    ['the rest', undefined, { line: 1, quantity: 1 }],
    ['all of line 1', [{ line: 1, quantity: 3 }], { line: 2, quantity: 5 }],
  ];
  for (const [what, part, between] of BETWEEN)
    test(`${c.country}: ${what} approved, and another note posted before it`, async (t) => {
      for (const [k, [kind, lines, more]] of KINDS.entries()) {
        const schema = SIDES[k % 2];
        const invoice = await post(draft(schema, '2026-03-10', lines, more));
        const made = await draftNote(schema, invoice.name, '2026-03-11', part);
        const of = { schemaName: schema, name: made.name as string };
        const showed = net(await approve(of));
        const other = await deskPost(schema, invoice.name, '2026-03-12', [
          between,
        ]);
        clearPostedReadingCaches();
        fyo.doc.removeFromCache(of.schemaName, of.name);
        let refused = false;
        try {
          await tool('submit_document', of);
        } catch {
          refused = true;
        }
        t.deepEqual(
          await ledger(of.name),
          refused ? {} : showed,
          `${kind}: ${refused ? 'refused, nothing posted' : 'as shown'}`
        );
        if (!part) t.ok(refused, `${kind}: more than is left is refused`);
        if (refused) await (await stored(schema, of.name)).delete();
        const docs = [invoice.name, other.name];
        if (refused)
          docs.push((await toolPost(schema, invoice.name, '2026-03-13')).name);
        else docs.push(of.name);
        t.deepEqual(await ledger(...docs), {}, `${kind}: every account at 0`);
      }
    });

  test(`${c.country}: the tax reports after half came back`, async (t) => {
    const whole = { ...AFTER, discountPercent: 10 };
    for (const [i, [way, how]] of WAYS.slice(0, 2).entries()) {
      const months = [`2026-0${5 + 2 * i}`, `2026-0${6 + 2 * i}`];
      const two: Line[] = [[c.rate, 2, true]];
      const one: Line[] = [[c.rate, 1, true]];
      const sold = await how(draft(SI, `${months[0]}-10`, two, whole));
      await toolPost(SI, sold.name, `${months[0]}-11`, [
        { line: 1, quantity: 1 },
      ]);
      // The same as one sold and nothing returned.
      await how(draft(SI, `${months[1]}-10`, one, whole));
      t.deepEqual(
        await bases(SI, months[0]),
        await bases(SI, months[1]),
        `${way}: as if one was sold`
      );
    }
  });
  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
