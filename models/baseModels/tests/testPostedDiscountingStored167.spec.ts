/**
 * Task pd1 (Refs #167, tb1 follow-up 13): each posted invoice keeps the
 * discounting it posted with (Invoice.postedDiscounting), set by its submit;
 * one posted before is read from its ledger rows, then its stored totals,
 * when the company opens (postedDiscounting.ts).
 *
 * The bug (sg Q4 Y_off): a sale drafted with a 10% line discount while
 * discounting was on, then redeeming points and submitted after it was
 * switched off, posts 200 undiscounted. Once the program's point value
 * changes, its stored totals tell neither way, and it read discounted: 180
 * with 20 off (fail-before: on master, and here with the value emptied as a
 * pre-pd1 file has it).
 *
 * Per country (US, VN, IN, SG), synthetic companies: what the submit stores
 * for a sale, a bill, a credit note, a sale after the switch and Y_off; a
 * draft and a copy hold none; the open-time read gives every invoice the
 * value its submit stored (no discount: Unknown), and Y_off reads as posted.
 * Singapore also: the totals and unknown readings, a posting that can't be
 * rebuilt, a batch whose write fails, and a second run that changes nothing
 * (set values and every ledger row as they were).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { printModel } from 'agent-tools/print/printModel';
import { gstF5ReturnOf } from 'agent-tools/tools/sgGstF5';
import {
  backfillPostedDiscounting,
  ledgerReadings,
  readPostedDiscounting,
} from 'models/baseModels/Invoice/postedDiscounting';
import { backfillPostedLoyaltyValues } from 'models/baseModels/Invoice/postedLoyaltyValue';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import { postedDiscountingOnOpen } from 'server/postedDiscountingOnOpen';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const CUSTOMER = 'Sample Buyer (synthetic)';
const MEMBER = 'Sample Member (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';
const ITEM = 'Sample Item (synthetic)';
const PROGRAM = 'Sample Points (synthetic)';

type Country = {
  country: string;
  currency: string;
  chart?: string;
  std: number;
  /** Per unit of the figures (VND: thousands). */
  k: number;
};

const COUNTRIES: Country[] = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    std: 8.25,
    k: 1,
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    std: 10,
    k: 1000,
  },
  { country: 'India', currency: 'INR', std: 18, k: 1 },
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    std: 9,
    k: 1,
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  /** Name → the value its submit stored. */
  const stored: Record<string, { schema: string; value: unknown }> = {};
  const named: Record<string, string> = {};
  let std = 'SR';
  let billTax = 'TX';
  let receivable = '';
  let payable = '';
  let expense = '';
  let points = '';

  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);

  const settings = async (values: DocValueMap) =>
    (await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)).setAndSync(values);

  const fresh = async (schema: string, name: string) =>
    (await fyo.doc.getDoc(schema, name, {
      skipDocumentCache: true,
    })) as Invoice;

  const valueOf = async (schema: string, name: string) =>
    (
      (await fyo.db.getAllRaw(schema, {
        fields: ['postedDiscounting'],
        filters: { name },
      })) as { postedDiscounting: unknown }[]
    )[0].postedDiscounting ?? null;

  /** One sale as in a file from before pd1 and ly1 (#176): neither kept. */
  const emptyOne = async (name: string) =>
    await fyo.db.update(SI, {
      name,
      postedDiscounting: null,
      postedLoyaltyValue: null,
    } as DocValueMap);

  /** Empties every posted invoice's value, as a file from before pd1. */
  const emptyAll = async () => {
    for (const schema of [SI, PI])
      for (const { name } of (await fyo.db.getAllRaw(schema, {
        fields: ['name'],
        filters: { submitted: true },
      })) as { name: string }[])
        await fyo.db.update(schema, {
          name,
          postedDiscounting: null,
          ...(schema === SI ? { postedLoyaltyValue: null } : {}),
        } as DocValueMap);
  };

  const sale = (
    lines: { rate: number; percent?: number }[],
    extra: Record<string, unknown> = {}
  ) =>
    fyo.doc.getNewDoc(SI, {
      party: CUSTOMER,
      account: receivable,
      date: parseCalendarDate('2026-09-15'),
      ...extra,
      items: lines.map((l) => ({
        item: ITEM,
        tax: std,
        quantity: 1,
        rate: fyo.pesa(l.rate * c.k),
        itemDiscountPercent: l.percent ?? 0,
      })),
    } as DocValueMap) as Invoice;

  const post = async (doc: Invoice, key: string) => {
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    named[key] = doc.name!;
    stored[doc.name!] = {
      schema: doc.schemaName,
      value: await valueOf(doc.schemaName, doc.name!),
    };
    return doc;
  };

  /** A posted invoice's own ledger rows, net by account, from the file. */
  const ledger = async (name: string) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as { account: string; debit: string; credit: string }[];
    const out: Record<string, string> = {};
    for (const r of rows)
      out[r.account] = fyo
        .pesa(out[r.account] ?? 0)
        .add(fyo.pesa(r.debit).sub(r.credit))
        .float.toFixed(2);
    return out;
  };

  /**
   * What a reader of the posted invoice sees: its discounts, its lines and
   * its tax base (in the US and India the points' tax comes off the base, at
   * the value they were redeemed at: task ly1, #176).
   */
  const reads = async (schema: string, name: string) => {
    const d = await fresh(schema, name);
    const state = await d.loadTaxBase();
    const posted = d.getPostedLineAmounts();
    return {
      taxBase: d.basesOf(state).map((m) => m.float.toFixed(2)),
      discounting: d.enableDiscounting,
      discount: d.getTotalDiscount().float.toFixed(2),
      lines: (d.items ?? []).map((i) =>
        d.getDiscountAmount(i).float.toFixed(2)
      ),
      postedLines: posted.lines.map((m) => m.float.toFixed(2)),
      postedDiscount: posted.discount.float.toFixed(2),
    };
  };

  const asPosted200 = {
    // 200 less the 10 of points before tax: 10 / 1.0825, 10 / 1.18.
    taxBase: [
      { 'United States': '190.76', India: '191.53' }[c.country] ??
        (200 * c.k).toFixed(2),
    ],
    discounting: false,
    discount: '0.00',
    lines: ['0.00'],
    postedLines: [(200 * c.k).toFixed(2)],
    postedDiscount: '0.00',
  };

  test(`${c.country}: setup, discounting on, a points program`, async (t) => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Sample Co (synthetic)',
        country: c.country,
        currency: c.currency,
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        ...(c.chart ? { chartOfAccounts: c.chart } : {}),
      } as Any,
      fyo
    );
    for (const [name, role] of [
      [CUSTOMER, 'Customer'],
      [MEMBER, 'Customer'],
      [SUPPLIER, 'Supplier'],
    ])
      await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
    const income = (await leaf({ rootType: 'Income' })).find(
      (n) => !/discount|round|521|chiết khấu/i.test(n)
    )!;
    const expenses = await leaf({ rootType: 'Expense' });
    expense = expenses[0];
    points =
      expenses.find(
        (n) => n !== expense && !/discount|round|521|chiết khấu/i.test(n)
      ) ?? expense;
    receivable = (await leaf({ accountType: 'Receivable' }))[0];
    payable = (await leaf({ accountType: 'Payable' }))[0];
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        rate: fyo.pesa(100),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: income,
        expenseAccount: expense,
      })
      .sync();
    await settings({
      enableDiscounting: true,
      ...(c.country === 'Singapore'
        ? { gstRegistrationNumber: 'M91234567X' }
        : {}),
    } as DocValueMap);

    if (c.country !== 'Singapore') {
      const liability = (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType: 'Liability', isGroup: true },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name;
      let taxAccounts = await leaf({ accountType: 'Tax' });
      if (!taxAccounts.length) {
        await fyo.doc
          .getNewDoc('Account', {
            name: 'Sales Tax Payable (synthetic)',
            parentAccount: liability,
            rootType: 'Liability',
            accountType: 'Tax',
            isGroup: false,
          } as DocValueMap)
          .sync();
        taxAccounts = ['Sales Tax Payable (synthetic)'];
      }
      const output =
        taxAccounts.find((n) =>
          /33311|output|payable|igst|sales tax/i.test(n)
        ) ?? taxAccounts[0];
      std = 'Probe Std';
      await fyo.doc
        .getNewDoc('Tax', {
          name: std,
          details: [{ account: output, rate: c.std }],
        } as DocValueMap)
        .sync();
      billTax = std;
      // Vietnam: a bill's VAT is on 1331.
      if (c.country === 'Vietnam') {
        billTax = 'Probe In';
        await fyo.doc
          .getNewDoc('Tax', {
            name: billTax,
            details: [
              {
                account: taxAccounts.find((n) => /^1331/.test(n)),
                rate: c.std,
              },
            ],
          } as DocValueMap)
          .sync();
      }
    }
    if (!fyo.singles.AccountingSettings!.discountAccount) {
      const account =
        (await leaf({ rootType: 'Income' })).find((n) =>
          /521|discount|chiết khấu/i.test(n)
        ) ?? expense;
      await settings({ discountAccount: account } as DocValueMap);
    }

    const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
      name: PROGRAM,
      isEnabled: true,
      fromDate: parseCalendarDate('2026-01-01'),
      toDate: parseCalendarDate('2026-12-31'),
      expiryDuration: 365,
      conversionFactor: 1,
      expenseAccount: points,
    });
    await lp.append('collectionRules', {
      tierName: 'Member',
      collectionFactor: 1,
      minimumTotalSpent: 0,
    });
    await lp.sync();
    await (
      await fyo.doc.getDoc(ModelNameEnum.Party, MEMBER)
    ).setAndSync('loyaltyProgram', PROGRAM);
    // Earn points: a sale of 1,000 (in units of the figures).
    await post(sale([{ rate: 1000 }], { party: MEMBER }), 'earn');
    t.ok(fyo.singles.AccountingSettings!.discountAccount, 'a discount account');
    t.end();
  });

  test(`${c.country}: the submit stores the discounting its posting read; a draft and a copy hold none`, async (t) => {
    const draft = sale([{ rate: 200, percent: 10 }]);
    draft.postedDiscounting = 'Off';
    await draft.runFormulas();
    t.equal(
      await draft.postedWithDiscounting(),
      true,
      'a value given on a draft is never read (its totals: on)'
    );
    await draft.sync();
    t.equal(
      await valueOf(SI, draft.name!),
      null,
      'a draft holds none, whatever was given'
    );
    await draft.submit();
    named['sale on'] = draft.name!;
    stored[draft.name!] = { schema: SI, value: await valueOf(SI, draft.name!) };
    t.equal(stored[draft.name!].value, 'On', 'a discounted sale: On');
    t.equal(draft.postedDiscounting, 'On', 'and on the instance');

    const copy = draft.duplicate() as Invoice;
    t.equal(copy.postedDiscounting ?? null, null, 'a copy holds none');

    const bill = fyo.doc.getNewDoc(PI, {
      party: SUPPLIER,
      account: payable,
      date: parseCalendarDate('2026-09-15'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(5 * c.k),
      items: [
        {
          item: ITEM,
          tax: billTax,
          quantity: 1,
          rate: fyo.pesa(100 * c.k),
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await post(bill, 'bill');
    t.equal(stored[bill.name!].value, 'On', 'a discounted bill: On');

    await post(
      sale([{ rate: 300, percent: 5 }], {
        discountAfterTax: true,
        discountPercent: 10,
      }),
      'after tax'
    );
    t.equal(stored[named['after tax']].value, 'On', 'after tax: On');

    await post(sale([{ rate: 100 }]), 'no discount');
    t.equal(
      stored[named['no discount']].value,
      'On',
      'no discount, posted with it on: On'
    );

    // Drafted with a discount, then posted after the switch: Off.
    const late = sale([{ rate: 200, percent: 10 }]);
    await late.runFormulas();
    await late.sync();
    await settings({ enableDiscounting: false } as DocValueMap);
    await post(await fresh(SI, late.name!), 'posted off');
    t.equal(stored[late.name!].value, 'Off', 'drafted on, posted off: Off');

    // A credit note follows its invoice as posted (#125), not the setting.
    const note = withReturnReason(
      await (await fresh(SI, named['sale on'])).getReturnDoc()
    )!;
    note.date = parseCalendarDate('2026-09-20');
    await post(note, 'note');
    t.equal(
      stored[note.name!].value,
      'On',
      'its credit note, with the setting off: On'
    );
    await settings({ enableDiscounting: true } as DocValueMap);

    // A posted invoice keeps its value through a re-save and a cancel.
    const keep = await fresh(SI, named['posted off']);
    keep.postedDiscounting = 'On';
    await keep.sync();
    t.equal(await valueOf(SI, keep.name!), 'Off', 'a re-save keeps it');
    t.end();
  });

  test(`${c.country}: Y_off, a redemption posted with discounting off, then the point value changed: read as posted (fail-before: 180 with 20 off)`, async (t) => {
    const y = sale([{ rate: 200, percent: 10 }], { party: MEMBER });
    await y.set('redeemLoyaltyPoints', true);
    await y.set('loyaltyPoints', 10);
    await y.runFormulas();
    await y.sync();
    await settings({ enableDiscounting: false } as DocValueMap);
    await post(await fresh(SI, y.name!), 'Y_off');
    await settings({ enableDiscounting: true } as DocValueMap);
    t.equal(stored[y.name!].value, 'Off', 'its submit stored Off');
    const income = (await fresh(SI, y.name!)).items![0].account!;
    t.equal(
      (await ledger(y.name!))[income],
      (-200 * c.k).toFixed(2),
      'it posted the line at 200, undiscounted'
    );

    await (
      await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
    ).setAndSync('conversionFactor', 0.5);
    t.deepEqual(
      await reads(SI, y.name!),
      asPosted200,
      'read as posted: 200, no discount, its tax base'
    );
    t.equal(
      await (await fresh(SI, y.name!)).postedWithDiscountingFromTotals(),
      false,
      'with the value of its points kept (ly1), its totals tell Off too'
    );

    // As in a file from before pd1 and ly1: neither kept. The bug: discounted.
    await emptyOne(y.name!);
    t.equal(
      await (await fresh(SI, y.name!)).postedWithDiscountingFromTotals(),
      undefined,
      'its stored totals tell neither way now'
    );
    const before = await reads(SI, y.name!);
    t.equal(before.discounting, true, 'an empty value reads as before pd1: on');
    t.equal(before.discount, (20 * c.k).toFixed(2), 'the bug: 20 off');

    const reading = await readPostedDiscounting(await fresh(SI, y.name!));
    t.deepEqual(
      reading,
      { value: 'Off', reason: 'ledger', ledger: false, totals: undefined },
      'its ledger tells Off'
    );
    await (
      await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
    ).setAndSync('conversionFactor', 1);
    t.end();
  });

  test(`${c.country}: the open-time read of a file from before pd1 gives every invoice the value its submit stored`, async (t) => {
    await (
      await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
    ).setAndSync('conversionFactor', 0.5);
    await emptyAll();
    const dry = await backfillPostedDiscounting(fyo, { dryRun: true });
    t.comment(
      `dry run ${c.country}: ${JSON.stringify({ ...dry, ms: undefined })}`
    );
    t.equal(
      dry.written,
      Object.keys(stored).length,
      'the dry run reads them all'
    );
    t.deepEqual(dry.failed, [], 'none failed');
    for (const name of Object.keys(stored))
      t.equal(
        await valueOf(stored[name].schema, name),
        null,
        `dry run: ${name} still empty`
      );

    const run = await backfillPostedDiscounting(fyo);
    t.deepEqual(run.counts, dry.counts, 'the run counts as its dry run');
    t.deepEqual(run.ledgerNotTotals, [], 'ledger and totals never disagree');
    for (const [key, name] of Object.entries(named)) {
      const want =
        key === 'no discount' || key === 'earn'
          ? 'Unknown'
          : stored[name].value;
      t.equal(
        await valueOf(stored[name].schema, name),
        want,
        `${key}: ${String(want)}`
      );
    }
    // The open reads the value of redeemed points next (ly1, #176).
    const points = await backfillPostedLoyaltyValues(fyo);
    t.deepEqual(
      [points.written, points.failed, points.unknown],
      [1, [], []],
      'then the value of Y_off’s points'
    );
    t.deepEqual(
      await reads(SI, named.Y_off),
      asPosted200,
      'Y_off reads as posted after the read, its tax base too'
    );

    // The quick ledger reading (no rebuild) never disagrees with the rebuilt
    // one, where it tells.
    let quick = 0;
    for (const [key, name] of Object.entries(named)) {
      const doc = await fresh(stored[name].schema, name);
      if (!doc.carriesDiscount()) continue;
      const r = await ledgerReadings(doc);
      t.notEqual(r.rebuilt, undefined, `${key}: the rebuilt posting tells`);
      if (r.quick === undefined) continue;
      quick++;
      t.equal(r.quick, r.rebuilt, `${key}: the quick reading agrees`);
    }
    t.comment(`${c.country}: the quick reading told ${quick} of them`);

    const again = await backfillPostedDiscounting(fyo);
    t.equal(again.empty, 0, 'a second open finds nothing empty');
    t.equal(again.written, 0, 'and writes nothing');
    await (
      await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
    ).setAndSync('conversionFactor', 1);
    t.end();
  });

  if (c.country === 'Singapore') singaporeOnly();

  closeTestFyo(fyo, `${__filename}-${c.country}`);

  function singaporeOnly() {
    test('Singapore: ledger matching both ways reads the totals; neither telling stores Unknown', async (t) => {
      // The discount account set to Round Off: the read leaves Round Off out,
      // so the ledger matches both ways.
      const roundOff = fyo.singles.AccountingSettings!
        .roundOffAccount as string;
      const was = fyo.singles.AccountingSettings!.discountAccount as string;
      await settings({ discountAccount: roundOff } as DocValueMap);
      const told = await post(sale([{ rate: 200, percent: 10 }]), 'totals');

      const y = sale([{ rate: 200, percent: 10 }], { party: MEMBER });
      await y.set('redeemLoyaltyPoints', true);
      await y.set('loyaltyPoints', 10);
      await y.runFormulas();
      await y.sync();
      await settings({ enableDiscounting: false } as DocValueMap);
      const unknown = await post(await fresh(SI, y.name!), 'unknown');
      await settings({ enableDiscounting: true } as DocValueMap);
      await (
        await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
      ).setAndSync('conversionFactor', 0.5);

      for (const name of [told.name!, unknown.name!]) await emptyOne(name);
      t.deepEqual(
        await readPostedDiscounting(await fresh(SI, told.name!)),
        { value: 'On', reason: 'totals', totals: true },
        'the ledger matches both ways: the totals tell On'
      );
      t.deepEqual(
        await readPostedDiscounting(await fresh(SI, unknown.name!)),
        { value: 'Unknown', reason: 'unknown' },
        'neither tells: Unknown'
      );
      const run = await backfillPostedDiscounting(fyo);
      t.equal(run.written, 2, 'both stored');
      t.equal(await valueOf(SI, unknown.name!), 'Unknown', 'Unknown stored');
      t.equal(
        (await reads(SI, unknown.name!)).discounting,
        true,
        'Unknown reads as before pd1 (on)'
      );
      await (
        await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
      ).setAndSync('conversionFactor', 1);
      await settings({ discountAccount: was } as DocValueMap);
      t.end();
    });

    test('Singapore: Y_off on the GST F5 and the print: SR 200.00, GST 18.00 (fail-before: Box 1 180.00)', async (t) => {
      const y = sale([{ rate: 200, percent: 10 }], {
        party: MEMBER,
        date: parseCalendarDate('2026-10-15'),
      });
      await y.set('redeemLoyaltyPoints', true);
      await y.set('loyaltyPoints', 10);
      await y.runFormulas();
      await y.sync();
      await settings({ enableDiscounting: false } as DocValueMap);
      const posted = await post(await fresh(SI, y.name!), 'Y_off Q4');
      await settings({ enableDiscounting: true } as DocValueMap);
      t.equal(stored[posted.name!].value, 'Off', 'stored Off');
      await (
        await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
      ).setAndSync('conversionFactor', 0.5);

      const f5 = async () => {
        const r = (await gstF5ReturnOf(
          { fyo } as Any,
          { period: '2026-Q4' } as Any,
          { today: '2027-01-15' } as Any
        )) as Any;
        const box = (n: number) =>
          r.boxes.find((b: Any) => b.box === n)?.exact as string;
        return [box(1), box(6)];
      };
      const paper = async () => {
        const p = await printModel(fyo, SI as Any, posted.name!);
        return {
          net: p.totals?.netTotal,
          discount: p.totals?.discount ?? null,
          taxes: p.taxes.map((x) => [x.rate, x.amount]),
        };
      };
      const asPosted = {
        net: '200.00',
        discount: null,
        taxes: [[9, '18.00']],
      };
      t.deepEqual(
        await f5(),
        ['200.00', '18.00'],
        'F5: Box 1 200.00, Box 6 18.00'
      );
      t.deepEqual(await paper(), asPosted, 'the print: 200.00, GST 9% 18.00');

      // As a file from before pd1 (no value): the bug.
      await emptyOne(posted.name!);
      fyo.doc.removeFromCache(SI, posted.name!);
      const before = await f5();
      t.notDeepEqual(
        before,
        ['200.00', '18.00'],
        `fail-before: F5 ${before.join(' / ')}`
      );
      await backfillPostedDiscounting(fyo);
      t.equal(
        await valueOf(SI, posted.name!),
        'Off',
        'the open-time read: Off'
      );
      t.deepEqual(await f5(), ['200.00', '18.00'], 'F5 as posted again');
      t.deepEqual(await paper(), asPosted, 'the print as posted again');
      await (
        await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)
      ).setAndSync('conversionFactor', 1);
      t.end();
    });

    test('Singapore (the sg lane’s cache order): read, then the open-time read, then read again in one process: as posted; the point value moved back and forth never moves it', async (t) => {
      const name = named['Y_off Q4'];
      const program = await fyo.doc.getDoc(
        ModelNameEnum.LoyaltyProgram,
        PROGRAM
      );
      await program.setAndSync('conversionFactor', 0.2);
      // As a file from before pd1: no value. Read through the document cache,
      // as a report does: it reads on (the bug), and that answer is cached
      // by the invoice's stored state.
      await emptyOne(name);
      fyo.doc.removeFromCache(SI, name);
      const first = (await fyo.doc.getDoc(SI, name)) as Invoice;
      const key = first.storedStateKey();
      t.equal(first.enableDiscounting, true, 'first read: on (the bug)');
      t.equal(
        first.getTotalDiscount().float.toFixed(2),
        '20.00',
        'first read: 20.00 off'
      );

      await backfillPostedDiscounting(fyo);
      const cached = (await fyo.doc.getDoc(SI, name)) as Invoice;
      t.equal(
        cached.storedStateKey(),
        key,
        'the same stored state (cache key)'
      );
      t.equal(cached.enableDiscounting, false, 'read again, same process: off');
      t.equal(
        cached.getTotalDiscount().float.toFixed(2),
        '0.00',
        'no discount, as posted'
      );
      t.deepEqual(
        await reads(SI, name),
        asPosted200,
        'a fresh read: as posted'
      );

      for (const factor of [0.5, 1, 0.1, 0.2, 1]) {
        await program.setAndSync('conversionFactor', factor);
        t.deepEqual(
          await reads(SI, name),
          asPosted200,
          `point value ${factor}: as posted`
        );
        t.equal(
          ((await fyo.doc.getDoc(SI, name)) as Invoice).enableDiscounting,
          false,
          `point value ${factor}: the cached instance reads off`
        );
      }
      t.end();
    });

    test('Singapore: an invoice whose posting cannot be rebuilt is left empty and named; the open goes on and the next open reads it', async (t) => {
      await emptyAll();
      // Its discount account is Round Off (the totals test): its rows alone
      // don't tell, so its posting is rebuilt, and that fails here.
      const broken = named.totals;
      const getPosting = Transactional.prototype.getPosting;
      Transactional.prototype.getPosting = async function (
        this: Transactional
      ) {
        if (this.name === broken) throw new Error('synthetic: cannot rebuild');
        return await getPosting.call(this);
      };
      let first;
      try {
        first = await postedDiscountingOnOpen(fyo, ':memory:');
      } finally {
        Transactional.prototype.getPosting = getPosting;
      }
      t.deepEqual(
        first!.failed,
        [{ name: `${SI} ${broken}`, error: 'synthetic: cannot rebuild' }],
        'named, with its error'
      );
      t.equal(await valueOf(SI, broken), null, 'left empty');
      t.equal(await valueOf(PI, named.bill), 'On', 'the others are read');
      t.equal(
        (await reads(SI, broken)).discounting,
        true,
        'it reads as before pd1 (its totals: on)'
      );
      const next = await postedDiscountingOnOpen(fyo, ':memory:');
      t.equal(next!.empty, 1, 'the next open finds only it');
      t.equal(await valueOf(SI, broken), 'On', 'and reads it');
      t.end();
    });

    test('Singapore: a batch whose rows cannot be read is left empty and named; the other batches are read', async (t) => {
      await emptyAll();
      const getAllRaw = fyo.db.getAllRaw.bind(fyo.db);
      let calls = 0;
      fyo.db.getAllRaw = async (schema: string, options: Any) => {
        if (schema === `${SI}Item` && calls++ === 0)
          throw new Error('synthetic: cannot read');
        return await getAllRaw(schema, options);
      };
      let run;
      try {
        run = await backfillPostedDiscounting(fyo, { batchSize: 3 });
      } finally {
        fyo.db.getAllRaw = getAllRaw;
      }
      t.equal(run!.failed.length, 3, 'the first batch of three is named');
      t.ok(
        run!.failed.every((f) => f.error === 'synthetic: cannot read'),
        'with its error'
      );
      t.ok(run!.written > 0, `the rest are read (${run!.written})`);
      const next = await backfillPostedDiscounting(fyo);
      t.equal(next.written, 3, 'the next open reads the three');
      t.end();
    });

    test('Singapore: a read that fails as a whole never stops the open', async (t) => {
      await emptyAll();
      const getAllRaw = fyo.db.getAllRaw.bind(fyo.db);
      fyo.db.getAllRaw = async (schema: string, options: Any) => {
        if (schema === SI && options?.filters?.postedDiscounting === null)
          throw new Error('synthetic: no such column');
        return await getAllRaw(schema, options);
      };
      let out: unknown = 'not run';
      let thrown: unknown;
      try {
        out = await postedDiscountingOnOpen(fyo, ':memory:');
      } catch (error) {
        thrown = error;
      } finally {
        fyo.db.getAllRaw = getAllRaw;
      }
      t.equal(thrown, undefined, 'nothing thrown: the open goes on');
      t.equal(out, null, 'logged, nothing read');
      await backfillPostedDiscounting(fyo);
      t.end();
    });

    test('Singapore: a discount that comes to nothing (10% of a free line) reads Unknown, not Off', async (t) => {
      const free = await post(
        sale([{ rate: 100 }, { rate: 0, percent: 10 }]),
        'free line'
      );
      await fyo.db.update(SI, {
        name: free.name!,
        postedDiscounting: null,
      } as DocValueMap);
      await backfillPostedDiscounting(fyo);
      t.equal(
        await valueOf(SI, free.name!),
        'Unknown',
        'Unknown: on and off post the same'
      );
      t.end();
    });

    test('Singapore: where its ledger and its totals disagree, the ledger wins, and the dry run names it', async (t) => {
      // Posted with discounting off (200.00, no discount row), then its
      // stored grand total edited to what discounting on gives (as damaged
      // data can): the totals say On, the ledger says Off.
      const doc = sale([{ rate: 200, percent: 10 }]);
      await doc.runFormulas();
      await doc.sync();
      await settings({ enableDiscounting: false } as DocValueMap);
      const posted = await post(await fresh(SI, doc.name!), 'disagree');
      await settings({ enableDiscounting: true } as DocValueMap);
      const on = await fresh(SI, posted.name!);
      on._postedDiscounting = true;
      await on.loadTaxBase();
      const onTotal = await on.getGrandTotal();
      await fyo.db.update(SI, {
        name: posted.name!,
        grandTotal: onTotal,
        postedDiscounting: null,
      } as DocValueMap);
      t.equal(
        await (await fresh(SI, posted.name!)).postedWithDiscountingFromTotals(),
        true,
        'its totals now say On'
      );
      const dry = await backfillPostedDiscounting(fyo, { dryRun: true });
      t.deepEqual(
        dry.ledgerNotTotals,
        [`${SI} ${posted.name!}`],
        'the dry run names it'
      );
      await backfillPostedDiscounting(fyo);
      t.equal(
        await valueOf(SI, posted.name!),
        'Off',
        'stored Off: the ledger wins'
      );
      t.end();
    });

    test('Singapore: a batch whose write fails is rolled back whole; the other batches are written; the next open finishes', async (t) => {
      await emptyAll();
      const names = (
        (await fyo.db.getAllRaw(SI, {
          fields: ['name'],
          filters: { submitted: true },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      ).map((r) => r.name);
      t.ok(names.length >= 6, `${names.length} posted sales`);
      // Batches of 2: the fourth sale's write fails after the third's was
      // made, so the second batch's transaction undoes the third's too.
      const update = fyo.db.update.bind(fyo.db);
      fyo.db.update = async (schema: string, map: DocValueMap) => {
        if (schema === SI && map.name === names[3])
          throw new Error('synthetic: disk full');
        return await update(schema, map);
      };
      let run;
      try {
        run = await backfillPostedDiscounting(fyo, { batchSize: 2 });
      } finally {
        fyo.db.update = update;
      }
      t.deepEqual(
        run!.failed.map((f) => f.name),
        [`${SI} ${names[2]}`, `${SI} ${names[3]}`],
        'the second batch is named'
      );
      t.notEqual(
        await valueOf(SI, names[0]),
        null,
        'the first batch is written'
      );
      t.notEqual(await valueOf(SI, names[1]), null, 'all of it');
      t.equal(
        await valueOf(SI, names[2]),
        null,
        'the second batch is empty: the sale written first is rolled back'
      );
      t.equal(await valueOf(SI, names[3]), null, 'and the one that failed');
      t.notEqual(
        await valueOf(SI, names[4]),
        null,
        'the third batch is written'
      );
      const next = await backfillPostedDiscounting(fyo);
      t.equal(next.written, 2, 'the next open writes the two left');
      t.equal(next.failed.length, 0, 'and nothing fails');
      t.end();
    });

    test('Singapore: a second open changes no set value and no ledger row', async (t) => {
      const snapshot = async () => ({
        values: await fyo.db.getAllRaw(SI, {
          fields: ['name', 'postedDiscounting', 'modified'],
          orderBy: 'name',
          order: 'asc',
        }),
        bills: await fyo.db.getAllRaw(PI, {
          fields: ['name', 'postedDiscounting', 'modified'],
          orderBy: 'name',
          order: 'asc',
        }),
        ledger: await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['*'],
          orderBy: 'name',
          order: 'asc',
        }),
      });
      // One value set by hand to what no read would give: kept.
      await fyo.db.update(SI, {
        name: named['no discount'],
        postedDiscounting: 'Off',
      } as DocValueMap);
      const before = await snapshot();
      const run = await postedDiscountingOnOpen(fyo, ':memory:');
      t.equal(run!.empty, 0, 'nothing empty');
      t.equal(run!.written, 0, 'nothing written');
      t.deepEqual(
        await snapshot(),
        before,
        'every value, modified and ledger row as before'
      );
      t.end();
    });
  }
}
