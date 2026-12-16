/**
 * Task lp1 (Refs #178): a till sale paid with loyalty points keeps the value
 * its points had when it was rung up, until its session posts it.
 *
 * The bug: a till sale is saved as a draft and paid at its saved total; a
 * draft reads the program's point value today. When that value changed before
 * the session posted, a sale paid wholly in points posted at another total,
 * with no warning (200.00 paid in points: 100.00 owed at half the value,
 * -200.00 at double), since the close's check skipped a sale with no money
 * paid. One paid partly in points stopped the close, and recording it again
 * at what was paid was refused too.
 *
 * Per country (United States, Vietnam), synthetic companies: every case posts
 * the same rows as the same sale whose point value never changed.
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  backfillPostedLoyaltyValues,
  keepWaitingTillValues,
} from 'models/baseModels/Invoice/postedLoyaltyValue';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { postingContent } from 'models/posting/postingContent';
import { waitingTillValuesOnOpen } from 'server/postedLoyaltyValueOnOpen';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderReceipt } from '../print/receipt';
import { tillReceiptModel } from '../print/tillReceiptModel';
import {
  closeSession,
  discardSale,
  previewClose,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-points-178-0001';
const SI = 'SalesInvoice';
let seq = 0;
const key = (what: string) => `tp178-${what}-${++seq}-abcdefgh`;

const COUNTRIES = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    k: 1,
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    k: 1000,
  },
];

/** 2 × 100 each (Vietnam: × 1,000). Taxed at 10%, or not. */
const SALES = {
  'partly in points': { item: 'Taxed Cup', points: 10, due: 210 },
  'partly in points, a line at 10% off': {
    item: 'Taxed Cup',
    points: 10,
    due: 188,
    percent: 10,
  },
  'wholly in points': { item: 'Plain Cup', points: 200, due: 0 },
} as Record<
  string,
  { item: string; points: number; due: number; percent?: number }
>;

for (const c of COUNTRIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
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
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: key(name),
        agentId: 'tp178-agent',
        reason: 'tp178 test',
        ...input,
      })
    ).result as Any;
  const fresh = async (name: string) =>
    (await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })) as Invoice;
  const pointValue = async (value: number) =>
    (await fyo.doc.getDoc('LoyaltyProgram', 'Club')).setAndSync(
      'conversionFactor',
      value
    );
  const stored = async (name: string) =>
    (
      await raw(SI, {
        fields: ['grandTotal', 'outstandingAmount', 'postedLoyaltyValue'],
        filters: { name },
      })
    )[0];
  const row = async (name: string) =>
    (await raw(SI, { fields: ['*'], filters: { name } }))[0];
  const keptOf = async (name: string) => {
    const value = (await stored(name)).postedLoyaltyValue as string | null;
    return value === null ? null : Number(value) / c.k;
  };
  /** As one rung up before this was kept. */
  const forget = async (name: string) => {
    await fyo.db.update(SI, { name, postedLoyaltyValue: null } as Any);
    fyo.doc.removeFromCache(SI, name);
  };
  /** Its rows by account, net, in units of `k`. */
  const ledger = async (name: string) => {
    const out: Record<string, number> = {};
    for (const r of await raw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name },
    }))
      out[r.account] =
        Math.round(
          ((out[r.account] ?? 0) + (Number(r.debit) - Number(r.credit)) / c.k) *
            100
        ) / 100;
    return out;
  };
  const decide = (batch: string) =>
    decideBatch(
      fyo,
      batch,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
  const refusal = async (call: () => Promise<unknown>) => {
    try {
      await call();
      return null;
    } catch (e) {
      return tillError(e) as Any;
    }
  };

  let cash = 100;
  const open = async () =>
    (
      await openTillSession(fyo, {
        cashier: 'Dee',
        openingCount: [{ denomination: c.k, count: cash }],
      })
    ).session;
  const ring = async (
    session: string,
    s: { item: string; points: number; due: number; percent?: number }
  ) => {
    const { sale } = (await recordSale(fyo, session, {
      idempotencyKey: key('sale'),
      draftedBy: 'Dee',
      customer: 'Member',
      lines: [
        {
          item: s.item,
          quantity: 2,
          ...(s.percent ? { discountPercent: s.percent } : {}),
        },
      ],
      ...(s.points ? { redeemLoyaltyPoints: s.points * c.k } : {}),
      payments: s.due ? [{ method: 'Cash', amount: String(s.due * c.k) }] : [],
    })) as Any;
    cash += s.due;
    return sale.invoice as string;
  };
  const body = () => ({
    idempotencyKey: key('close'),
    closingCount: [{ denomination: String(c.k), count: cash }],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference: '0',
  });
  const close = async (session: string) =>
    ((await closeSession(fyo, session, body())) as Any).batch.id as string;
  const posts = async (t: Test, batch: string, msg: string) => {
    const { result } = (await postUiBatch(fyo, batch, 'Dee')) as Any;
    t.ok(result.complete, `${msg} ${JSON.stringify(result.stoppedAt ?? '')}`);
  };
  /** Approved and posted, with the count as expected. */
  const finish = async (t: Test, session: string, msg: string) => {
    const batch = await close(session);
    await decide(batch);
    await posts(t, batch, msg);
  };
  const receipt = async (name: string) => {
    const r = (await tillReceiptModel(fyo, name)) as Any;
    const n = (v: unknown) => Number(v ?? 0);
    return {
      points: r.loyaltyRedeemed,
      total: r.grandTotal,
      adds:
        Math.round(
          (n(r.netTotal) -
            n(r.discountTotal) +
            n(r.taxTotal) -
            n(r.loyaltyRedeemed?.amount) -
            n(r.grandTotal)) *
            100
        ) === 0,
    };
  };

  /** What each sale posts when the point value never changes. */
  const control: Record<string, Record<string, number>> = {};

  test(`${c.country}: setup; each sale with the point value unchanged`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Sample Cafe (synthetic)',
        country: c.country,
        currency: c.currency,
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        chartOfAccounts: c.chart,
      } as Any,
      fyo
    );
    const own = (n: string) => !/discount|round|521|chiết khấu/i.test(n);
    const incomeAccount = (await leaf({ rootType: 'Income' })).find(own)!;
    const [, expenseAccount, discountAccount] = (
      await leaf({ rootType: 'Expense' })
    ).filter(own);
    const [{ name: parentAccount }] = await raw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', isGroup: true },
      orderBy: 'name',
      order: 'asc',
    });
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Output Tax (synthetic)',
        parentAccount,
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      } as DocValueMap)
      .sync();
    await tool('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount,
    });
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'T10',
        details: [{ account: 'Output Tax (synthetic)', rate: 10 }],
      } as DocValueMap)
      .sync();
    for (const [name, tax] of [
      ['Taxed Cup', 'T10'],
      ['Plain Cup', ''],
    ])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100 * c.k),
          for: 'Both',
          itemType: 'Service',
          incomeAccount,
          ...(tax ? { tax } : {}),
        } as DocValueMap)
        .sync();
    const program = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Club',
      isEnabled: true,
      fromDate: parseCalendarDate('2020-01-01'),
      toDate: parseCalendarDate('2099-12-31'),
      expiryDuration: 36500,
      conversionFactor: 1,
      expenseAccount,
    });
    await program.append('collectionRules', {
      tierName: 'Member',
      collectionFactor: 1,
      minimumTotalSpent: 0,
    });
    await program.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Member',
        role: 'Customer',
        loyaltyProgram: 'Club',
        defaultAccount: (await leaf({ accountType: 'Receivable' }))[0],
      })
      .sync();
    const earns = fyo.doc.getNewDoc(SI, {
      party: 'Member',
      date: parseCalendarDate('2026-01-05'),
      items: [{ item: 'Plain Cup', quantity: 500, rate: fyo.pesa(100 * c.k) }],
    } as DocValueMap);
    await earns.sync();
    const { batch } = await tool('request_batch_approval', {
      documents: [{ schemaName: SI, name: earns.name }],
    });
    await decide(batch.id);
    await tool('submit_batch', { batchId: batch.id });

    for (const [what, s] of Object.entries(SALES)) {
      const session = await open();
      const name = await ring(session, s);
      t.equal(await keptOf(name), s.points, `${what}: kept when rung up`);
      await finish(t, session, `${what}: posts`);
      control[what] = await ledger(name);
      t.equal(
        Number((await stored(name)).grandTotal) / c.k,
        s.due,
        'its total'
      );
    }
  });

  for (const when of ['before the close', 'after the close', 'once approved'])
    for (const by of [0.5, 2])
      test(`${c.country}: the point value × ${by} ${when}: posts as it was paid`, async (t) => {
        const session = await open();
        const names: Record<string, string> = {};
        const receipts: Record<string, unknown> = {};
        for (const [what, s] of Object.entries(SALES)) {
          names[what] = await ring(session, s);
          receipts[what] = await receipt(names[what]);
          t.ok((receipts[what] as Any).adds, `${what}: the receipt adds up`);
          // Item 1 (Product/UX S3-1): worth more than its row, with tax.
          const { points } = receipts[what] as Any;
          const taxed =
            c.country === 'United States' && what !== 'wholly in points';
          t.equal(
            points.worth,
            taxed ? '10.00' : undefined,
            'what they are worth'
          );
          const { texts } = await renderReceipt(
            await tillReceiptModel(fyo, names[what]),
            { fontDirs: [] }
          );
          const n =
            c.k === 1
              ? String(SALES[what].points)
              : `${SALES[what].points}.000`;
          const label = taxed
            ? `Loyalty points (${n}, worth 10.00 with tax)`
            : c.k === 1
            ? `Loyalty points (${n})`
            : `Điểm thưởng (${n})`;
          t.ok(texts.join(' ').includes(label), `its PDF: ${label}`);
        }
        const before = await fresh(names['partly in points']);
        const content = JSON.stringify(await postingContent(before));
        t.notOk(
          content.includes('postedLoyaltyValue'),
          'not in what an approval signs'
        );
        if (when === 'before the close') {
          await pointValue(by);
          const { preview } = (await previewClose(fyo, session, body())) as Any;
          t.equal(
            Number(preview.section.sales.total) / c.k,
            398,
            'the preview: 210 + 188 + 0, as paid'
          );
        }
        const batch = await close(session);
        if (when === 'after the close') await pointValue(by);
        await decide(batch);
        if (when === 'once approved') await pointValue(by);
        for (const [what, name] of Object.entries(names))
          t.deepEqual(
            await receipt(name),
            receipts[what],
            `${what}: a reprint before posting is the same receipt`
          );
        await posts(t, batch, 'the session posts');
        for (const [what, name] of Object.entries(names)) {
          t.deepEqual(
            await ledger(name),
            control[what],
            `${what}: the same rows as with no change`
          );
          t.equal(
            Number((await stored(name)).outstandingAmount),
            0,
            `${what}: nothing owed`
          );
          t.equal(await keptOf(name), SALES[what].points, 'the value kept');
          t.deepEqual(
            await receipt(name),
            receipts[what],
            `${what}: a reprint once posted is the same receipt (item 2)`
          );
        }
        await pointValue(1);
      });

  test(`${c.country}: a value set by hand is never read and never kept`, async (t) => {
    const session = await open();
    const name = await ring(session, SALES['partly in points']);
    const worth = async (d: Invoice) =>
      (await d.redeemedLoyaltyValue()).float / c.k;

    const d = await fresh(name);
    d.postedLoyaltyValue = String(3 * c.k);
    t.equal(await worth(d), 10, 'a till draft: set on the document, not read');
    await d.sync();
    t.equal(await keptOf(name), 10, 'nor kept by its save');
    t.equal(Number((await stored(name)).grandTotal) / c.k, 210, 'its total');

    // Given before the first save, with and without a session.
    for (const tillSession of [session, undefined]) {
      const n = fyo.doc.getNewDoc(SI, {
        party: 'Member',
        date: new Date(),
        ...(tillSession ? { tillSession, isPOS: true } : {}),
        redeemLoyaltyPoints: true,
        loyaltyPoints: 10 * c.k,
        postedLoyaltyValue: String(3 * c.k),
        items: [{ item: 'Taxed Cup', quantity: 2, rate: fyo.pesa(100 * c.k) }],
      } as DocValueMap) as Invoice;
      await n.sync();
      const what = tillSession ? 'a new till draft' : 'another new draft';
      t.equal(await worth(await fresh(n.name!)), 10, `${what}: not read`);
      t.equal(
        await keptOf(n.name!),
        tillSession ? 10 : null,
        `${what}: not kept`
      );
      if (!tillSession) {
        const o = await fresh(n.name!);
        o.postedLoyaltyValue = String(3 * c.k);
        await o.sync();
        t.equal(await keptOf(n.name!), null, 'nor by a later save');
        await pointValue(2);
        t.equal(
          await worth(await fresh(n.name!)),
          20,
          "a draft outside the till follows today's value"
        );
        await pointValue(1);
      }
      await (await fresh(n.name!)).delete();
    }

    // The agent's invoice tool has no such field.
    let refused = '';
    try {
      await tool('create_draft_sales_invoice', {
        party: 'Member',
        date: '2026-11-30',
        items: [{ item: 'Plain Cup', quantity: 2, rate: String(100 * c.k) }],
        redeemLoyaltyPoints: 10 * c.k,
        postedLoyaltyValue: String(3 * c.k),
      });
    } catch (e) {
      refused = JSON.stringify([(e as Any).message, (e as Any).details]);
    }
    t.ok(
      refused.includes('postedLoyaltyValue'),
      `the agent's tool refuses it: ${refused}`
    );
    await finish(t, session, 'the session posts');
  });

  test(`${c.country}: points edited while it waits: today's value, then kept`, async (t) => {
    const session = await open();
    const name = await ring(session, SALES['partly in points']);
    await pointValue(2);
    const d = await fresh(name);
    await d.set('loyaltyPoints', 20 * c.k);
    t.equal(
      (await d.redeemedLoyaltyValue()).float / c.k,
      40,
      'edited: 20 points at today’s 2'
    );
    await d.sync();
    t.equal(await keptOf(name), 40, 'stored by its save');
    await pointValue(1);
    t.equal(
      (await (await fresh(name)).redeemedLoyaltyValue()).float / c.k,
      40,
      'and kept from then on'
    );
    await d.set('loyaltyPoints', 10 * c.k);
    await d.sync();
    t.equal(await keptOf(name), 10, 'back to 10 points at 1');
    await finish(t, session, 'the session posts');
  });

  test(`${c.country}: an approval given before this was kept still covers the sale; edited points don't`, async (t) => {
    const session = await open();
    const name = await ring(session, SALES['partly in points']);
    await forget(name);
    const batch = await close(session);
    await decide(batch);
    // The upgrade: the new build's sale, the same approval.
    await posts(t, batch, 'signed and approved without the value: posts');
    t.deepEqual(await ledger(name), control['partly in points'], 'the same');

    const second = await open();
    const edited = await ring(second, SALES['partly in points']);
    const b2 = await close(second);
    await decide(b2);
    const d = await fresh(edited);
    let stale = '';
    try {
      await d.set('loyaltyPoints', 20 * c.k);
      await d.sync();
      const { result } = (await postUiBatch(fyo, b2, 'Dee')) as Any;
      stale = String(result.stoppedAt?.code);
      // Put back, as it was signed.
      await d.set('loyaltyPoints', 10 * c.k);
      await d.sync();
    } catch (e) {
      stale = String((e as Any).code ?? (e as Error).message);
    }
    t.equal(stale, 'APPROVAL_STALE', 'points edited after approval: stale');
    t.deepEqual(await ledger(edited), {}, 'nothing posted for it');
    await posts(t, b2, 'the points put back: the approval covers it');
  });

  test(`${c.country}: a sale at 0.00 with nothing paid closes, with and without points`, async (t) => {
    const session = await open();
    const free = await ring(session, {
      item: 'Taxed Cup',
      points: 0,
      due: 0,
      percent: 100,
    });
    const whole = await ring(session, SALES['wholly in points']);
    // Before this was kept, the point value unchanged: not refused either.
    const old = await ring(session, SALES['wholly in points']);
    await forget(old);
    await finish(t, session, 'a 100% discount and points: posts');
    for (const name of [free, whole, old])
      t.equal(Number((await stored(name)).grandTotal), 0, 'at 0.00');
    t.equal(await keptOf(free), null, 'a sale without points keeps none');
  });

  /** The upgrade: the company opens with this build. */
  const upgrade = () => waitingTillValuesOnOpen(fyo, ':memory:');

  for (const state of ['open', 'counted', 'approved'])
    for (const by of [0.5, 2])
      test(`${c.country}: rung up before this was kept, session ${state} at the upgrade, the point value × ${by}: posts as it was paid`, async (t) => {
        const session = await open();
        const names: Record<string, string> = {};
        for (const [what, s] of Object.entries(SALES))
          if (!s.percent) names[what] = await ring(session, s);
        let batch = state === 'open' ? '' : await close(session);
        if (state === 'approved') await decide(batch);
        const before: Record<string, unknown> = {};
        for (const name of Object.values(names)) {
          await forget(name);
          before[name] = await row(name);
          // Read before the fill, so held in the document cache.
          await fyo.doc.getDoc(SI, name);
        }
        await pointValue(by);
        await upgrade();
        for (const [what, name] of Object.entries(names)) {
          const { postedLoyaltyValue, ...rest } = await row(name);
          t.equal(
            Number(postedLoyaltyValue) / c.k,
            SALES[what].points,
            `${what}: proven from its own saved figures`
          );
          t.equal(
            (await fyo.doc.getDoc(SI, name)).postedLoyaltyValue,
            postedLoyaltyValue,
            'and read so straight after'
          );
          t.deepEqual(
            { ...rest, postedLoyaltyValue: null },
            before[name],
            'nothing else on the sale is written'
          );
        }
        // What was signed still stands: no new batch.
        if (state === 'open') batch = await close(session);
        if (state !== 'approved') await decide(batch);
        await posts(t, batch, 'the session posts');
        for (const [what, name] of Object.entries(names))
          t.deepEqual(await ledger(name), control[what], `${what}: same rows`);
        await pointValue(1);
      });

  test(`${c.country}: what isn't proven is left empty, and its changed total refused`, async (t) => {
    const plain = SALES['partly in points'];
    const discounted = SALES['partly in points, a line at 10% off'];
    const session = await open();
    const a = await ring(session, plain);
    const b = await ring(session, discounted);
    const u = await ring(session, {
      item: 'Plain Cup',
      points: 10,
      due: 190,
    });
    await forget(a);
    await forget(u);
    await forget(b);
    const lineOf = async (parent: string) =>
      (
        await raw('SalesInvoiceItem', { fields: ['name'], filters: { parent } })
      )[0].name as string;
    const [detail] = await raw('TaxDetail', {
      fields: ['name'],
      filters: { parent: 'T10' },
    });
    const [paidRow] = await raw('PaymentFor', {
      fields: ['name'],
      filters: { referenceName: a },
    });
    const money = (v: number) => fyo.pesa(v * c.k);
    const item = 'SalesInvoiceItem';
    for (const [what, sale, schema, name, changed, back, refused] of [
      ['its tax rate', a, 'TaxDetail', detail.name, { rate: 20 }, { rate: 10 }],
      [
        'its price',
        a,
        item,
        await lineOf(a),
        { rate: money(90) },
        { rate: money(100) },
      ],
      [
        'its price, untaxed',
        u,
        item,
        await lineOf(u),
        { rate: money(90) },
        { rate: money(100) },
      ],
      [
        'a discount added',
        a,
        item,
        await lineOf(a),
        { itemDiscountPercent: 2 },
        { itemDiscountPercent: 0 },
        // It posts as it was sold, without it (#159): nothing to refuse.
        false,
      ],
      ...[20, 5].map((percent) => [
        `its discount, 10% to ${percent}%`,
        b,
        item,
        'b',
        { itemDiscountPercent: percent },
        { itemDiscountPercent: 10 },
      ]),
      [
        'what was paid for it',
        a,
        'PaymentFor',
        paidRow.name,
        { amount: money(100) },
        { amount: money(plain.due) },
        false,
      ],
    ] as [string, string, string, string, Any, Any, boolean?][]) {
      const write = async (values: Any) => {
        await fyo.db.update(schema, {
          name: name === 'b' ? await lineOf(b) : name,
          ...values,
        });
        fyo.doc.removeFromCache('Tax', 'T10');
        fyo.doc.removeFromCache(SI, sale);
      };
      await write(changed);
      await upgrade();
      t.equal(await keptOf(sale), null, `${what} changed: not proven`);
      if (refused !== false)
        t.equal(
          (await refusal(() => previewClose(fyo, session, body())))?.code,
          'DRAFT_TOTAL_CHANGED',
          `${what} changed: the close refuses it`
        );
      await write(back);
      await forget(a);
      await forget(u);
    }
    t.equal(await keptOf(b), null, 'a sale with a discount is never proven');
    await upgrade();
    t.equal(await keptOf(a), 10, 'put back: proven');
    const store = (value: number) =>
      fyo.db.update(SI, {
        name: a,
        postedLoyaltyValue: String(value * c.k),
      } as Any);
    await store(11);
    await upgrade();
    t.equal(await keptOf(a), 11, 'a stored value is never replaced');
    await store(10);
    await finish(t, session, 'the session posts');
    t.deepEqual(await ledger(a), control['partly in points'], 'the same rows');
  });

  // A discount and points: never proven.
  const DISCOUNTED = { item: 'Plain Cup', points: 180, due: 0, percent: 10 };
  for (const state of ['open', 'counted'])
    test(`${c.country}: one that isn't proven is refused, with a way out that works (session ${state})`, async (t) => {
      const session = await open();
      await ring(session, SALES['partly in points']);
      const name = await ring(session, DISCOUNTED);
      await forget(name);
      const batch = state === 'counted' ? await close(session) : '';
      await pointValue(0.5);
      await upgrade();
      t.equal(await keptOf(name), null, 'not proven');
      const r = await refusal(() => closeSession(fyo, session, body()));
      t.equal(r?.code, 'DRAFT_TOTAL_CHANGED', r?.message);
      t.deepEqual(
        [!!r?.details.counted, r?.details.points],
        [state === 'counted', String(180 * c.k)],
        'the particulars'
      );
      t.equal(
        r?.message.includes('reject its batch'),
        state === 'counted',
        'the way out for its state'
      );
      t.deepEqual(await ledger(name), {}, 'nothing posted');

      // Its other way out: the point's value put back.
      await pointValue(1);
      t.notOk(
        await refusal(() => previewClose(fyo, session, body())),
        'the value set back: the close goes through'
      );
      await pointValue(0.5);

      if (state === 'counted')
        await decideBatch(
          fyo,
          batch,
          {
            decision: 'reject',
            approverId: 'human-1',
            approverKind: 'human',
            reason: 'the point value changed',
          },
          TOKEN
        );
      await discardSale(fyo, session, name, {
        idempotencyKey: key('discard'),
        discardedBy: 'Dee',
        reason: 'the point value changed',
      });
      let next = session;
      if (state === 'counted') {
        await finish(t, session, 'without it, the counted session posts');
        next = await open();
      }
      const again = await ring(next, { ...DISCOUNTED, points: 360 });
      await finish(t, next, 'done as told: the session posts');
      t.equal(
        Number((await stored(again)).outstandingAmount),
        0,
        'nothing owed'
      );
      await pointValue(1);
    });

  for (const by of [0.5, 2])
    test(`${c.country}: one that isn't proven, approved before the upgrade, the point value × ${by}: posts nothing else than what was signed`, async (t) => {
      // What it posts at when nothing changes.
      const before = await open();
      const same = await ring(before, DISCOUNTED);
      await finish(t, before, 'unchanged: the session posts');
      const signed = await ledger(same);

      const session = await open();
      const name = await ring(session, DISCOUNTED);
      await forget(name);
      const batch = await close(session);
      await decide(batch);
      const saved = await row(name);
      await pointValue(by);
      await upgrade();
      t.equal(await keptOf(name), null, 'not proven');
      const { result } = (await postUiBatch(fyo, batch, 'Dee')) as Any;
      t.deepEqual(
        [result.complete, result.stoppedAt?.code],
        [false, 'APPROVAL_STALE'],
        'the changed total is not posted under the approval'
      );
      t.deepEqual(await ledger(name), {}, 'nothing posted');
      const r = await refusal(() => closeSession(fyo, session, body()));
      t.equal(r?.code, 'DRAFT_TOTAL_CHANGED', 'nor closed again');
      t.ok(r?.message.includes('set it back to what it was'), r?.message);

      // The way out its refusal names.
      await pointValue(1);
      await posts(t, batch, 'set back: the same approval posts it');
      t.deepEqual(await ledger(name), signed, 'the rows that were signed');
      const now = await row(name);
      t.deepEqual(
        [now.grandTotal, now.netTotal, Number(now.outstandingAmount)],
        [saved.grandTotal, saved.netTotal, 0],
        'at its saved totals, nothing owed'
      );
    });

  test(`${c.country}: a waiting sale saved again, or moved`, async (t) => {
    const session = await open();
    const wholly = await ring(session, SALES['wholly in points']);
    const before = await row(wholly);
    const kept = (await keptOf(wholly)) as number;
    await pointValue(2);
    const doc = await fresh(wholly);
    await doc.setAndSync('terms', 'saved again');
    const after = await row(wholly);
    t.deepEqual(
      [after.grandTotal, await keptOf(wholly)],
      [before.grandTotal, kept],
      'saved again: its points cover the sale as they did'
    );
    // Other points are worth today's 2 each: 150 would be worth 300.
    const other = await fresh(wholly);
    t.ok(
      await refusal(() => other.set('loyaltyPoints', 150 * c.k)),
      "a changed number of points is checked at today's value"
    );
    for (const [field, value] of [
      ['loyaltyProgram', 'Another'],
      ['tillSession', 'TILL-9999'],
    ]) {
      const moved = (await fresh(wholly)) as Any;
      moved[field] = value;
      t.equal(
        await moved.waitingTillValue(),
        undefined,
        `${field} changed: its points are worth today's value`
      );
    }
    await pointValue(1);
    await finish(t, session, 'the session posts');
  });

  test(`${c.country}: points worth nothing aren't proven`, async (t) => {
    const session = await open();
    await pointValue(0);
    const name = await ring(session, {
      item: 'Plain Cup',
      points: 10,
      due: 200,
    });
    await forget(name);
    await pointValue(1);
    await upgrade();
    t.equal(await keptOf(name), null, 'zero is not stored');
    t.equal(
      (await refusal(() => previewClose(fyo, session, body())))?.code,
      'DRAFT_TOTAL_CHANGED',
      'the close refuses its changed total'
    );
    await pointValue(0);
    await finish(t, session, 'set back: the session posts');
    await pointValue(1);
  });

  test(`${c.country}: the open fills till sales only, and once`, async (t) => {
    const session = await open();
    const till = await ring(session, SALES['partly in points']);
    const other = fyo.doc.getNewDoc(SI, {
      party: 'Member',
      date: new Date(),
      redeemLoyaltyPoints: true,
      // Wholly in points: nothing paid is its total, as for a till sale.
      loyaltyPoints: 200 * c.k,
      items: [{ item: 'Plain Cup', quantity: 2, rate: fyo.pesa(100 * c.k) }],
    } as DocValueMap) as Invoice;
    await other.sync();
    await forget(till);
    const first = await keepWaitingTillValues(fyo);
    t.deepEqual(
      first.kept.map((s) => s.name),
      [till],
      'the waiting till sale'
    );
    t.equal(await keptOf(other.name!), null, 'another draft stays empty');
    const at = [await row(till), await row(other.name!)];
    t.deepEqual(
      (await keepWaitingTillValues(fyo)).kept,
      [],
      'a second open writes nothing'
    );
    t.deepEqual([await row(till), await row(other.name!)], at, 'nothing moved');
    await (await fresh(other.name!)).delete();
    await finish(t, session, 'the session posts');
  });

  test(`${c.country}: a waiting sale is never read as posted`, async (t) => {
    const session = await open();
    const name = await ring(session, SALES['partly in points']);
    const found = await backfillPostedLoyaltyValues(fyo);
    t.equal(found.empty, 0, 'the fill at open leaves it alone');
    await forget(name);
    t.equal(
      (await backfillPostedLoyaltyValues(fyo)).empty,
      0,
      'with no value kept too'
    );
    t.equal(await keptOf(name), null, 'and writes nothing in it');
    const { entries } = await tool('get_customer_loyalty', {
      party: 'Member',
    }).catch(async () => {
      return (await invokeAgentTool(fyo, 'get_customer_loyalty', {
        party: 'Member',
      }).then((r) => r.result)) as Any;
    });
    t.notOk(
      entries.some((e: Any) => e.invoice === name),
      "not in the customer's points history before it posts"
    );
    await finish(t, session, 'the session posts');
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
