/**
 * Task ly1 (Refs #176): a posted sale keeps what the points it redeemed were
 * worth (SalesInvoice.postedLoyaltyValue), set by its submit; one posted
 * before is worked out from its stored totals and proven on its ledger when
 * the company opens (postedLoyaltyValue.ts).
 *
 * The bug: points × the program's point value today, on every read. Once the
 * point value changed, a past sale in the US and India read another tax base
 * (190.76 posted, 195.38 read) and so another taxable amount on the sales tax
 * report, GSTR-1 and GSTR-3B; Vietnam's VAT list read a lower net; and
 * everywhere the rebuilt posting, the receipt and the customer's points list
 * read another value.
 *
 * Per country, synthetic companies: every reader gives the same before and
 * after the point value changes, for sales posted with the value kept and
 * (emptied, then filled at open) without it. Fail-before: with the value
 * emptied, as in a file from before, it does not.
 */
import type { DocValueMap } from 'fyo/core/types';
import { serializeInvoice } from 'agent-tools/helpers';
import { getCustomerLoyaltyTool } from 'agent-tools/tools/loyalty';
import { gstF5ReturnOf } from 'agent-tools/tools/sgGstF5';
import { handleViewRequest } from 'agent-tools/viewHttp';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import {
  backfillPostedLoyaltyValues,
  quickLoyaltyValue,
  rawRedemptions,
  readPostedLoyaltyValue,
} from 'models/baseModels/Invoice/postedLoyaltyValue';
import { postingContent } from 'models/posting/postingContent';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getGstRegister } from 'reports/in/gstRegister';
import { getGstr1, getGstr3bFigures } from 'reports/in/gstReturns';
import { getSalesTaxLiability } from 'reports/us/salesTaxLiability';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { postedLoyaltyValueOnOpen } from 'server/postedLoyaltyValueOnOpen';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const ITEM = 'Sample Item (synthetic)';
const PERIOD = { fromDate: '2026-09-01', toDate: '2026-09-30' };

const APPROVER_TOKEN = 'test-approver-token-redeemed-points-1';

/** Program (and its one customer) → its point value when the sales post. */
const PROGRAMS = {
  /** Points on their own account. */
  Plain: 1,
  /** A point worth less than the currency's unit. */
  Fine: 0.015,
  /** A point worth less than half of it: one redeems at 0.00. */
  Tiny: 0.001,
  /** Its points post to the discount account. */
  Shared: 1,
  /** Its points post to Round Off. */
  Round: 1,
};
type Program = keyof typeof PROGRAMS;

const COUNTRIES = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    tax: 'Combined',
    k: 1,
    /** The 200 sale's tax base, its points row, as posted. */
    base: '190.76',
    row: '9.24',
  },
  {
    country: 'India',
    currency: 'INR',
    tax: 'GST-18',
    k: 1,
    base: '191.53',
    row: '8.48',
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    tax: 'VAT-10-OUT',
    k: 1000,
    base: '200000.00',
    row: '10000.00',
  },
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    tax: 'SR',
    k: 1,
    base: '200.00',
    row: '10.00',
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  const names: Record<string, string> = {};
  /** What each submit stored, and what every reader gave then. */
  let stored: Record<string, string | null> = {};
  let asPosted: Record<string, unknown> = {};
  let receivable = '';

  const raw = async (schema: string, options: Any) =>
    (await fyo.db.getAllRaw(schema, options)) as Any[];
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await raw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })
    ).map((r) => r.name as string);
  const fresh = async (name: string) =>
    (await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })) as Invoice;
  const settings = async (values: DocValueMap) =>
    (await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)).setAndSync(values);
  const setPointValues = async (by: number) => {
    for (const [name, factor] of Object.entries(PROGRAMS))
      await (
        await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, name)
      ).setAndSync('conversionFactor', factor * by);
  };
  const valueOf = async (name: string) =>
    ((await raw(SI, { fields: ['postedLoyaltyValue'], filters: { name } }))[0]
      .postedLoyaltyValue ?? null) as string | null;
  const values = async () => {
    const out: Record<string, string | null> = {};
    for (const [key, name] of Object.entries(names))
      out[key] = await valueOf(name);
    return out;
  };
  /** Empties every value, as in a file from before this release. */
  const emptyAll = async () => {
    for (const { name } of await raw(SI, { fields: ['name'] })) {
      await fyo.db.update(SI, { name, postedLoyaltyValue: null } as Any);
      fyo.doc.removeFromCache(SI, name as string);
    }
  };
  const rowsAsStored = async () => ({
    ledger: await raw('AccountingLedgerEntry', {
      fields: ['*'],
      orderBy: 'name',
      order: 'asc',
    }),
    taxes: await raw('TaxSummary', {
      fields: ['*'],
      orderBy: 'name',
      order: 'asc',
    }),
    invoices: (
      await raw(SI, { fields: ['*'], orderBy: 'name', order: 'asc' })
    ).map((r) => ({ ...r, postedLoyaltyValue: undefined })),
  });

  const draft = async (
    lines: { rate: number; percent?: number; tax?: string }[],
    program: Program,
    points: number,
    extra: Record<string, unknown> = {}
  ) => {
    const d = fyo.doc.getNewDoc(SI, {
      party: `${program} Member`,
      account: receivable,
      date: parseCalendarDate('2026-09-15'),
      ...extra,
      items: lines.map((l) => ({
        item: ITEM,
        tax: l.tax ?? c.tax,
        quantity: 1,
        rate: fyo.pesa(l.rate * c.k),
        itemDiscountPercent: l.percent ?? 0,
      })),
    } as DocValueMap) as Invoice;
    if (points) {
      await d.set('redeemLoyaltyPoints', true);
      await d.set('loyaltyPoints', points);
    }
    await d.runFormulas();
    return d;
  };
  const post = async (key: string, d: Invoice) => {
    await d.sync();
    await d.submit();
    names[key] = d.name!;
    return d;
  };

  /** Net by account (debit − credit), zeros left out. */
  const net = (
    rows: { account: string; debit: unknown; credit: unknown }[]
  ) => {
    const out: Record<string, Money> = {};
    const num = (v: unknown) =>
      typeof v === 'object' && v ? (v as Money) : fyo.pesa((v as string) ?? 0);
    for (const r of rows)
      out[r.account] = (out[r.account] ?? fyo.pesa(0))
        .add(num(r.debit))
        .sub(num(r.credit));
    return Object.fromEntries(
      Object.entries(out)
        .filter(([, m]) => !m.isZero())
        .map(([a, m]) => [a, m.round(3)])
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  };

  /** What every reader of the posted sales gives. */
  /** The invoice page's loyalty settlement, and what it says is owed. */
  const pagePoints = async (name: string) => {
    const before = process.env.PACIOLI_APPROVER_TOKEN;
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const { payload } = (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName: SI, name },
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as Any;
    if (before === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = before;
    const { settlements, stillOwed, owedTies } = payload.document;
    return {
      points: settlements
        .filter((s: Any) => s.kind === 'loyalty')
        .map((s: Any) => s.amount),
      stillOwed,
      owedTies,
    };
  };
  const reads = async () => {
    const out: Record<string, unknown> = {};
    for (const [key, name] of Object.entries(names)) {
      const d = await fresh(name);
      const state = await d.loadTaxBase();
      const posting = await (await fresh(name)).getPosting();
      out[key] = {
        way: state.way,
        bases: d.basesOf(state).map((m) => m.round(2)),
        value: (await d.redeemedLoyaltyValue()).round(3),
        receipt: (await d.getPostedLoyaltyValue()).round(3),
        rebuilt: net((posting?.entries ?? []) as Any),
        // Its own answer and page (verifier v1 S2).
        invoice: ((await serializeInvoice(fyo, d)) as Any).loyaltyRedemption
          ?.value,
        page: await pagePoints(name),
      };
    }
    if (c.country === 'United States') {
      const r = await getSalesTaxLiability(fyo, PERIOD);
      out.report = [r.jurisdictions, r.notTaxed, r.issues];
    }
    if (c.country === 'India') {
      const { fromDate, toDate } = PERIOD;
      out.report = [
        await getGstRegister(fyo, { kind: 'sales', ...PERIOD }),
        await getGstr1(fyo, fromDate, toDate),
        await getGstr3bFigures(fyo, fromDate, toDate),
      ];
    }
    if (c.country === 'Vietnam')
      out.report = (
        await getVatInvoiceList(fyo, { kind: 'sales', ...PERIOD } as Any)
      ).rows;
    if (c.country === 'Singapore')
      out.report = (
        (await gstF5ReturnOf(
          { fyo } as Any,
          { period: '2026-Q3' } as Any,
          { today: '2026-10-15' } as Any
        )) as Any
      ).boxes;
    const customers: unknown[] = [];
    for (const program of Object.keys(PROGRAMS)) {
      const r = (await getCustomerLoyaltyTool.run(
        { fyo } as Any,
        { party: `${program} Member`, asOf: '2026-09-30' } as Any
      )) as Any;
      customers.push(
        r.entries.map((e: Any) => [e.invoice, e.points, e.redeemedValue])
      );
    }
    out.customers = customers;
    // Plain data, as a page gets it.
    return JSON.parse(JSON.stringify(out)) as Record<string, Any>;
  };

  test(`${c.country}: setup; redemptions post with the value kept`, async (t) => {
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
    const own = (n: string) => !/discount|round|521|chiết khấu/i.test(n);
    const income = (await leaf({ rootType: 'Income' })).find(own)!;
    const expenses = (await leaf({ rootType: 'Expense' })).filter(own);
    receivable = (await leaf({ accountType: 'Receivable' }))[0];
    const [expense, points, discount] = expenses;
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
      discountAccount: discount,
      ...(c.country === 'Singapore'
        ? { gstRegistrationNumber: 'M91234567X' }
        : {}),
    } as DocValueMap);
    if (c.country === 'United States') {
      const account = 'Sales Tax (synthetic)';
      const [{ name: parentAccount }] = await raw('Account', {
        fields: ['name'],
        filters: { rootType: 'Liability', isGroup: true },
        orderBy: 'name',
        order: 'asc',
      });
      await fyo.doc
        .getNewDoc('Account', {
          name: account,
          parentAccount,
          rootType: 'Liability',
          accountType: 'Tax',
          isGroup: false,
        } as DocValueMap)
        .sync();
      await fyo.doc
        .getNewDoc('Tax', {
          name: c.tax,
          details: [
            {
              account,
              rate: 6.25,
              jurisdiction: 'Texas',
              jurisdictionType: 'State',
            },
            {
              account,
              rate: 2,
              jurisdiction: 'Austin',
              jurisdictionType: 'City',
            },
          ],
        } as DocValueMap)
        .sync();
    }

    const roundOff = fyo.singles.AccountingSettings!.roundOffAccount as string;
    const accounts: Record<Program, string> = {
      Plain: points,
      Fine: points,
      Tiny: points,
      Shared: discount,
      Round: roundOff,
    };
    for (const program of Object.keys(PROGRAMS) as Program[]) {
      const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
        name: program,
        isEnabled: true,
        fromDate: parseCalendarDate('2026-01-01'),
        toDate: parseCalendarDate('2026-12-31'),
        expiryDuration: 365,
        conversionFactor: PROGRAMS[program],
        expenseAccount: accounts[program],
      });
      await lp.append('collectionRules', {
        tierName: 'Member',
        collectionFactor: 1,
        minimumTotalSpent: 0,
      });
      await lp.sync();
      await fyo.doc
        .getNewDoc(ModelNameEnum.Party, {
          name: `${program} Member`,
          role: 'Customer',
          loyaltyProgram: program,
        })
        .sync();
      await post(`${program} earns`, await draft([{ rate: 5000 }], program, 0));
    }

    const p = 10 * c.k;
    const plain = await draft([{ rate: 200 }], 'Plain', p);
    plain.postedLoyaltyValue = '7';
    t.equal(
      (await plain.redeemedLoyaltyValue()).float,
      p,
      'a value given on a draft is never read'
    );
    await plain.sync();
    t.equal(
      await valueOf(plain.name!),
      null,
      'a draft holds none, whatever was given'
    );
    await post('plain', plain);
    await post(
      'before tax',
      await draft([{ rate: 200, percent: 10 }], 'Plain', p, {
        discountPercent: 5,
      })
    );
    await post(
      'after tax',
      await draft([{ rate: 200, percent: 10 }], 'Plain', p, {
        discountAfterTax: true,
      })
    );
    await post(
      'taxed and untaxed',
      await draft([{ rate: 200 }, { rate: 50, tax: '' }], 'Plain', p)
    );
    await post('untaxed', await draft([{ rate: 70, tax: '' }], 'Plain', p));
    for (const [key, extra] of [
      ['a line 100% off', {}],
      ['a line 100% off, after tax', { discountAfterTax: true }],
    ] as const)
      await post(
        key,
        await draft(
          [{ rate: 200 }, { rate: 90, percent: 100 }],
          'Plain',
          p,
          extra
        )
      );
    // 333 × 0.015 = 4.995: worth 5.00 (VND 5); 0.001: worth nothing.
    await post('fine', await draft([{ rate: 200 }], 'Fine', 333));
    await post('worth nothing', await draft([{ rate: 200 }], 'Tiny', 1));
    await post(
      'shared account',
      await draft([{ rate: 200, percent: 10 }], 'Shared', p, {
        discountAfterTax: true,
      })
    );
    await post(
      'shared account, amounts',
      await draft([{ rate: 200 }], 'Shared', p, {
        discountAfterTax: true,
        setDiscountAmount: true,
        discountAmount: fyo.pesa(15 * c.k),
      })
    );
    await post('round-off account', await draft([{ rate: 200 }], 'Round', p));

    // Drafted with a discount, posted after discounting was switched off.
    const off = await draft([{ rate: 200, percent: 10 }], 'Plain', p);
    await off.sync();
    await settings({ enableDiscounting: false } as DocValueMap);
    await post('discounting off', await fresh(off.name!));
    await settings({ enableDiscounting: true } as DocValueMap);

    // Posted before #122: its tax worked out on the full amount.
    for (const [key, extra] of [
      ['old way', {}],
      ['old way, after tax', { discountAfterTax: true }],
    ] as const) {
      const old = await draft([{ rate: 200, percent: 10 }], 'Plain', p, extra);
      old.taxBaseWay = async () => 'old';
      await old.runFormulas();
      await post(key, old);
    }

    // The same, its points on Round Off: that row takes any difference, so
    // only its total tells the value.
    const oldRound = await draft([{ rate: 200, percent: 10 }], 'Round', p, {
      discountPercent: 5,
    });
    oldRound.taxBaseWay = async () => 'old';
    await oldRound.runFormulas();
    await post('old way, round-off account', oldRound);

    const cancelled = await draft([{ rate: 200 }], 'Plain', p);
    await post('cancelled', cancelled);
    await (await fresh(cancelled.name!)).cancel();

    stored = await values();
    asPosted = await reads();
    for (const [key, name] of Object.entries(names)) {
      const d = await fresh(name);
      const posted = net(
        await raw('AccountingLedgerEntry', {
          fields: ['account', 'debit', 'credit', 'reverts'],
          filters: { referenceName: name },
        }).then((rows) => rows.filter((r) => !r.reverts))
      );
      t.deepEqual(
        (asPosted[key] as Any).rebuilt,
        posted,
        `${key}: the rebuilt posting is the posted one`
      );
      if (!d.redeemsPoints) {
        t.equal(stored[key], null, `${key}: redeems none, holds none`);
        continue;
      }
      const used = await fyo.doc.getDoc('LoyaltyProgram', d.loyaltyProgram!);
      const { loyaltyAmountOf } = await import('models/helpers');
      const worth = loyaltyAmountOf(
        fyo,
        d.loyaltyPoints!,
        used.conversionFactor as number
      );
      t.ok(
        fyo.pesa(stored[key]!).eq(worth) && stored[key] === worth.store,
        `${key}: kept ${String(stored[key])}, exactly the Money it used`
      );
    }
    const first = asPosted.plain as Any;
    t.deepEqual(
      [first.bases, first.receipt],
      [[c.base], `${c.row}0`],
      `the 200 sale: tax base ${c.base}, points row ${c.row}`
    );
    const copy = (await fresh(names.plain)).duplicate() as Invoice;
    t.equal(copy.postedLoyaltyValue ?? null, null, 'a copy holds none');
    t.notOk(
      JSON.stringify(await postingContent(await fresh(names.plain))).includes(
        'postedLoyaltyValue'
      ),
      'not in what an approval signs'
    );
    t.end();
  });

  test(`${c.country}: the point value changes: every posted sale reads as posted`, async (t) => {
    const rows = await rowsAsStored();
    for (const by of [0.5, 3]) {
      await setPointValues(by);
      t.deepEqual(await reads(), asPosted, `point value × ${by}: as posted`);
    }
    // A draft follows the point value today.
    const d = await draft([{ rate: 200 }], 'Plain', 10 * c.k);
    t.equal(
      (await d.redeemedLoyaltyValue()).float,
      30 * c.k,
      'a draft reads the point value today'
    );
    // A re-save keeps the value, whatever the instance holds.
    const keep = await fresh(names.plain);
    keep.postedLoyaltyValue = '1';
    await keep.sync();
    t.equal(await valueOf(names.plain), stored.plain, 'a re-save keeps it');
    t.deepEqual((await rowsAsStored()).ledger, rows.ledger, 'no row moved');
    t.end();
  });

  test(`${c.country}: a file from before: wrong until opened (fail-before), then as posted`, async (t) => {
    await setPointValues(0.5);
    await emptyAll();
    const before = await reads();
    t.notDeepEqual(before.plain, asPosted.plain, 'fail-before: the sale');
    t.notDeepEqual(before.customers, asPosted.customers, 'the points list');
    if (c.country === 'Singapore')
      t.deepEqual(before.report, asPosted.report, 'GST F5: never moved');
    else t.notDeepEqual(before.report, asPosted.report, 'the tax report');
    t.comment(
      `${c.country}: posted ${JSON.stringify(
        asPosted.plain
      )}, before the fill ${JSON.stringify(before.plain)}`
    );

    // From raw rows (quick) or loaded: never two answers.
    const raws = await rawRedemptions(fyo, Object.values(names));
    const loadedOnly: string[] = [];
    for (const [key, name] of Object.entries(names)) {
      if (stored[key] === null) continue;
      const loaded = await readPostedLoyaltyValue(await fresh(name));
      t.deepEqual(
        loaded,
        { value: stored[key], reason: 'ledger' },
        `${key}: loaded, ${String(stored[key])}`
      );
      const quick = quickLoyaltyValue(raws.get(name)!);
      if (quick === undefined) loadedOnly.push(key);
      else t.equal(quick, stored[key], `${key}: quick, the same`);
    }
    t.deepEqual(
      loadedOnly,
      ['shared account', 'old way, round-off account'],
      'only a shared account with a percentage after tax, or of the invoice, needs loading'
    );

    // Task lp1: a draft redeeming points, which the fill leaves alone, and a
    // sale read before it, so held in the document cache.
    const waiting = await draft([{ rate: 200 }], 'Plain', 10 * c.k);
    await waiting.sync();
    const worth = async () =>
      ((await fyo.doc.getDoc(SI, names.plain)) as Invoice)
        .redeemedLoyaltyValue()
        .then((m) => m.float);
    t.equal(await worth(), 5 * c.k, 'read at the point value today');

    const rows = await rowsAsStored();
    const dry = await backfillPostedLoyaltyValues(fyo, { dryRun: true });
    t.equal(
      dry.empty,
      Object.values(stored).filter((v) => v !== null).length,
      'only posted sales are looked at'
    );
    t.comment(JSON.stringify({ ...dry, ms: undefined }));
    t.ok(
      Object.values(await values()).every((v) => v === null),
      'a dry run writes nothing'
    );
    const run = await postedLoyaltyValueOnOpen(fyo, ':memory:');
    t.deepEqual(run!.counts, dry.counts, 'the open counts as the dry run');
    t.deepEqual([run!.failed, run!.unknown], [[], []], 'all told');
    t.equal(await worth(), 10 * c.k, 'read as posted straight after the fill');
    t.equal(await valueOf(waiting.name!), null, 'the draft is left empty');
    t.deepEqual(await values(), stored, 'what each submit had stored');
    t.deepEqual(await reads(), asPosted, 'every reader: as posted');
    t.deepEqual(
      await rowsAsStored(),
      rows,
      'no ledger row, tax row or other invoice field moved (modified too)'
    );

    await (await fresh(waiting.name!)).delete();

    // Only empties: a set value stays, and a second open writes nothing.
    await fyo.db.update(SI, {
      name: names.plain,
      postedLoyaltyValue: '3',
    } as Any);
    const again = await backfillPostedLoyaltyValues(fyo);
    t.deepEqual([again.empty, again.written], [0, 0], 'a second open: none');
    t.equal(await valueOf(names.plain), '3', 'a set value is left alone');
    await fyo.db.update(SI, {
      name: names.plain,
      postedLoyaltyValue: stored.plain,
    } as Any);
    await setPointValues(1);
    t.end();
  });

  if (c.country === 'United States') failures();
  closeTestFyo(fyo, `${__filename}-${c.country}`);

  function failures() {
    test('United States: one that fails is left empty and named; the open goes on, and the next reads it', async (t) => {
      await emptyAll();
      // Its points share the discount's account, so it is loaded and its
      // posting rebuilt; that fails here.
      const getPosting = Transactional.prototype.getPosting;
      Transactional.prototype.getPosting = async function (
        this: Transactional
      ) {
        if (this.name === names['shared account'])
          throw new Error('synthetic: broken');
        return await getPosting.call(this);
      };
      let run;
      try {
        run = await postedLoyaltyValueOnOpen(fyo, ':memory:');
      } finally {
        Transactional.prototype.getPosting = getPosting;
      }
      t.deepEqual(
        run!.failed,
        [{ name: names['shared account'], error: 'synthetic: broken' }],
        'named, with its error'
      );
      t.equal(await valueOf(names['shared account']), null, 'left empty');
      const next = await postedLoyaltyValueOnOpen(fyo, ':memory:');
      t.deepEqual([next!.empty, next!.written], [1, 1], 'the next: only it');
      t.deepEqual(await values(), stored, 'all as their submits stored');
      t.end();
    });

    test('United States: a batch whose write fails is rolled back whole; the others are written', async (t) => {
      await emptyAll();
      const order = Object.keys(stored)
        .filter((k) => stored[k] !== null)
        .map((k) => names[k])
        .sort();
      const update = fyo.db.update.bind(fyo.db);
      fyo.db.update = async (schema: string, map: DocValueMap) => {
        if (schema === SI && map.name === order[3])
          throw new Error('synthetic: disk full');
        return await update(schema, map);
      };
      let run;
      try {
        run = await backfillPostedLoyaltyValues(fyo, { batchSize: 2 });
      } finally {
        fyo.db.update = update;
      }
      t.deepEqual(
        run!.failed.map((f) => f.name),
        [order[2], order[3]],
        'the second batch is named'
      );
      t.equal(await valueOf(order[2]), null, 'and empty: rolled back');
      t.notEqual(await valueOf(order[0]), null, 'the first is written');
      t.notEqual(await valueOf(order[4]), null, 'and the third');
      await backfillPostedLoyaltyValues(fyo);
      t.deepEqual(await values(), stored, 'the next open finishes');
      t.end();
    });

    test('United States: a read that fails as a whole never stops the open', async (t) => {
      const getAllRaw = fyo.db.getAllRaw.bind(fyo.db);
      fyo.db.getAllRaw = async (schema: string, options: Any) => {
        if (options?.filters?.postedLoyaltyValue === null)
          throw new Error('synthetic: no such column');
        return await getAllRaw(schema, options);
      };
      try {
        t.equal(
          await postedLoyaltyValueOnOpen(fyo, ':memory:'),
          null,
          'logged; nothing thrown'
        );
      } finally {
        fyo.db.getAllRaw = getAllRaw;
      }
      t.end();
    });

    test('United States: a ledger that disagrees with the sale’s totals proves nothing', async (t) => {
      await emptyAll();
      // Its stored total a unit more, as damaged data can be. Untaxed, so
      // only its ledger can tell.
      const total = (await fresh(names.untaxed)).grandTotal!;
      const setTotal = async (grandTotal: Money) =>
        await fyo.db.update(SI, { name: names.untaxed, grandTotal } as Any);
      await setTotal(total.add(1));
      const raws = await rawRedemptions(fyo, [names.untaxed]);
      t.equal(quickLoyaltyValue(raws.get(names.untaxed)!), undefined, 'quick');
      t.deepEqual(
        await readPostedLoyaltyValue(await fresh(names.untaxed)),
        { value: 'Unknown', reason: 'not-proven' },
        'loaded'
      );
      await setTotal(total);
      t.end();
    });

    test('United States: where its discounting is not known either, both are tried; two values that prove are stored Unknown', async (t) => {
      await emptyAll();
      await setPointValues(0.5);
      for (const key of ['discounting off', 'shared account'])
        await fyo.db.update(SI, {
          name: names[key],
          postedDiscounting: 'Unknown',
        } as Any);
      const run = await backfillPostedLoyaltyValues(fyo);
      t.equal(
        await valueOf(names['discounting off']),
        stored['discounting off'],
        'proven only with discounting off'
      );
      t.equal(
        (await fresh(names['discounting off'])).enableDiscounting,
        false,
        'with the value known, its totals tell it posted with it off'
      );
      // One row holds the discount and the points: 20 + 10 as on, 30 as off.
      t.deepEqual(
        run.unknown,
        [{ name: names['shared account'], reason: 'ambiguous' }],
        'a shared account proves two values: named'
      );
      // Neither its discounting nor its points known, and its totals can't
      // tell (the point value has changed): read with discounting on, as the
      // discount it carries says (Invoice.loadPostedDiscounting).
      for (const setting of [false, true]) {
        await settings({ enableDiscounting: setting } as DocValueMap);
        const d = await fresh(names['shared account']);
        t.deepEqual(
          [
            d.postedDiscounting,
            d.postedLoyaltyValue,
            await d.postedWithDiscountingFromTotals(),
          ],
          ['Unknown', 'Unknown', undefined],
          'nothing tells how it posted'
        );
        t.deepEqual(
          [d.enableDiscounting, d.getTotalDiscount().round(2)],
          [true, '21.65'],
          `read discounted, the setting ${
            setting ? 'on' : 'off'
          }: 10% of 216.50`
        );
      }
      // What its totals couldn't tell is not remembered: once the point value
      // is what it was, they do, in the same process (the sg lane's S3-1).
      for (const key of ['discounting off', 'plain'])
        await fyo.db.update(SI, {
          name: names[key],
          postedLoyaltyValue: 'Unknown',
          ...(key === 'plain' ? {} : { postedDiscounting: 'Unknown' }),
        } as Any);
      clearPostedReadingCaches();
      const reading = async (key: string) => {
        const d = await fresh(names[key]);
        return {
          on: d.enableDiscounting,
          bases: (await d.postedBases()).map((b) => b.round(2)),
        };
      };
      const then = {
        off: await reading('discounting off'),
        plain: await reading('plain'),
      };
      t.equal(then.off.on, true, 'can’t tell: read discounted');
      await setPointValues(1);
      const now = {
        off: await reading('discounting off'),
        plain: await reading('plain'),
      };
      t.equal(now.off.on, false, 'its totals tell now: posted with it off');
      clearPostedReadingCaches();
      t.deepEqual(
        now,
        {
          off: await reading('discounting off'),
          plain: await reading('plain'),
        },
        'and reads as it would after a restart, its tax base too'
      );
      t.notDeepEqual(
        now.plain.bases,
        then.plain.bases,
        'a tax base at today’s point value follows it'
      );
      for (const [key, value] of [
        ['discounting off', 'Off'],
        ['shared account', 'On'],
      ])
        await fyo.db.update(SI, {
          name: names[key],
          postedDiscounting: value,
        } as Any);
      await setPointValues(1);
      t.end();
    });

    test('United States: one its ledger can’t prove is stored Unknown and reads as before', async (t) => {
      await emptyAll();
      // A tax template's rate edited in the file since: its tax can't be
      // worked out again, so no value is proven.
      const [detail] = await raw('TaxDetail', {
        fields: ['name', 'rate'],
        filters: { jurisdiction: 'Austin' },
      });
      await fyo.db.update('TaxDetail', { name: detail.name, rate: 5 } as Any);
      fyo.doc.removeFromCache('Tax', c.tax);
      const run = await postedLoyaltyValueOnOpen(fyo, ':memory:');
      t.ok(
        run!.unknown.some(
          (u) => u.name === names.plain && u.reason === 'not-proven'
        ),
        'named'
      );
      t.equal(await valueOf(names.plain), 'Unknown', 'stored Unknown');
      await setPointValues(0.5);
      t.equal(
        (await (await fresh(names.plain)).redeemedLoyaltyValue()).float,
        5,
        'reads at the point value today, as before'
      );
      const again = await backfillPostedLoyaltyValues(fyo);
      t.equal(again.empty, 0, 'and is not read again');
      t.end();
    });
  }
}
