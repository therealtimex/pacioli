/**
 * Task lp1 (Refs #201 part 2): a return of a sale paid with loyalty points,
 * at the till. Its figures are asked first (return-preview), which writes
 * nothing, and shown; the return is recorded only on those figures. The
 * refund, the points back, the receipt, the approval, the posting, the
 * close's section and its tie with the ledger all agree.
 *
 * Synthetic companies, US and Vietnam: sales partly and wholly in points;
 * part and then the rest (two sessions, or one: issue 222), and whole;
 * cash and bank. While another till session holds an unposted return of
 * the sale, none (verdict v20 S2). Singapore still refuses them (its own
 * case below).
 */
import type { DocValueMap } from 'fyo/core/types';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { tillSessionTie } from 'models/inventory/Point of Sale/tillSection';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate, storedCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { decideBatch, getBatch, tillSectionOfBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderReceipt } from '../print/receipt';
import { tillReturnSourceView, tillSessionView } from '../till/tillViews';
import {
  closeSession,
  discardSale,
  previewReturn,
  priceSale,
  recordReturn,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-points-201-0001';
const SI = 'SalesInvoice';
let seq = 0;
const key = (what: string) => `tp201-${what}-${++seq}-abcdefgh`;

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
  // Not supported there yet (issue 201): refused before anything is written.
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    k: 1,
    refused: true,
  },
];

/** 2 × 100 each (Vietnam: × 1,000), taxed at 10% or not; per unit back. */
const SALES = {
  'partly in points': {
    item: 'Taxed Cup',
    points: 10,
    due: 210,
    back: { money: 105, points: 5 },
  },
  'wholly in points': {
    item: 'Plain Cup',
    points: 200,
    due: 0,
    back: { money: 0, points: 100 },
  },
} as Record<
  string,
  {
    item: string;
    points: number;
    due: number;
    back: { money: number; points: number };
  }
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
        agentId: 'tp201-agent',
        reason: 'tp201 test',
        ...input,
      })
    ).result as Any;
  /** What a return would write: invoices, payments, goods, audit, ledger. */
  const written = async () =>
    JSON.stringify(
      await Promise.all(
        [SI, 'Payment', 'Shipment', 'AccountingLedgerEntry'].map((schema) =>
          raw(schema, { fields: ['*'], orderBy: 'name', order: 'asc' })
        )
      )
    );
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
    s: {
      item: string;
      points: number;
      due: number;
      percent?: number;
      quantity?: number;
    }
  ) => {
    const { sale } = (await recordSale(fyo, session, {
      idempotencyKey: key('sale'),
      draftedBy: 'Dee',
      customer: 'Member',
      lines: [
        {
          item: s.item,
          quantity: s.quantity ?? 2,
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
    const [, , discountAccount] = (await leaf({ rootType: 'Expense' })).filter(
      own
    );
    const [{ name: expenseParent }] = await raw('Account', {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: true },
      orderBy: 'name',
      order: 'asc',
    });
    const expenseAccount = 'Loyalty Expense (synthetic)';
    await fyo.doc
      .getNewDoc('Account', {
        name: expenseAccount,
        parentAccount: expenseParent,
        rootType: 'Expense',
        isGroup: false,
      } as DocValueMap)
      .sync();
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
  });

  /** Every table's rows (the singles aside): what a preview must not change. */
  const everything = async (but: string[] = []) => {
    const out: Record<string, unknown> = {};
    for (const [name, schema] of Object.entries(fyo.schemaMap)) {
      if (!schema || schema.isSingle || schema.isAbstract) continue;
      if (but.includes(name)) continue;
      out[name] = await raw(name, {
        fields: ['*'],
        orderBy: 'name',
        order: 'asc',
      });
    }
    return JSON.stringify(out);
  };
  /** A refused till write keeps only its idempotency record (AgentToolCall). */
  const refusedKeeps = ['AgentToolCall'];
  const ask = (
    sale: string,
    item: string,
    quantity: number,
    refundMethod: string
  ) => ({
    returnAgainst: sale,
    lines: [{ item, quantity }],
    refundMethod,
  });
  const preview = async (session: string, body: Any) =>
    ((await previewReturn(fyo, session, body)) as Any).preview;
  const record = async (session: string, body: Any) =>
    (
      (await recordReturn(fyo, session, {
        idempotencyKey: key('return'),
        draftedBy: 'Dee',
        ...body,
      })) as Any
    ).sale;
  const ledger = async (invoice: string, account: string) =>
    (
      await raw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { referenceName: invoice, account, reverted: false },
      })
    ).reduce(
      (a: Any, r: Any) => a.add(fyo.pesa(r.credit)).sub(fyo.pesa(r.debit)),
      fyo.pesa(0)
    );
  const pointsOf = async (invoice: string) =>
    (
      await raw('LoyaltyPointEntry', {
        fields: ['loyaltyPoints'],
        filters: { invoice },
      })
    ).reduce((a: number, r: Any) => a + Number(r.loyaltyPoints), 0);
  const money = (n: number) => fyo.pesa(n * c.k);
  const same = (a: string, b: Any) => fyo.pesa(a).eq(b);
  /** Approved, then the approval page's pointsBack for `ret`; then posted. */
  const closeAndPost = async (t: Test, session: string, ret: string) => {
    const batch = await close(session);
    const page = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch,
        query: { items: '1', snapshots: '1' },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
    const item = page.payload.batch.items.find(
      (i: Any) => i.referenceName === ret || i.name === ret
    );
    await decide(batch);
    await posts(t, batch, 'the session posts');
    return {
      pointsBack: item?.pointsBack ?? null,
      section: await tillSectionOfBatch(fyo, (await getBatch(fyo, batch))!),
      tie: await tillSessionTie(fyo, session),
    };
  };

  if (c.refused) {
    // Task cl1: the desk tool sent such a sale to the till, which refuses it.
    test(`${c.country}: the desk tool never sends a till sale paid with points to the till; one without points still goes there`, async (t) => {
      const first = await open();
      const sales = [
        [await ring(first, SALES['partly in points']), 'Taxed Cup', true],
        [
          await ring(first, { item: 'Taxed Cup', points: 0, due: 220 }),
          'Taxed Cup',
          false,
        ],
      ] as const;
      await finish(t, first, 'the sales post');
      for (const [sale, item, points] of sales) {
        const [{ date }] = await raw(SI, {
          fields: ['date'],
          filters: { name: sale },
        });
        const before = await written();
        let refused = '';
        try {
          await tool('create_draft_credit_note', {
            returnReason: 'Customer changed their mind',
            invoiceType: SI,
            invoice: sale,
            date: storedCalendarDate(date),
            lines: [{ item, quantity: 1 }],
          });
        } catch (e) {
          refused = String((e as Any)?.message ?? e);
        }
        t.ok(
          points
            ? refused.includes(
                `${sale} was partly paid with loyalty points, and returns of such sales in Singapore are not supported yet, here or at the till. Ask the accountant how to record what is given back`
              )
            : refused.includes(
                `${sale} was sold at a till (session ${first}); return it at the till, in an open session`
              ),
          `${points ? 'paid partly with points' : 'no points'}: ${refused}`
        );
        t.equal(await written(), before, 'nothing written');
      }
    });

    test(`${c.country}: a return of a sale paid with points: still refused, before anything is written or paid`, async (t) => {
      const s = SALES['partly in points'];
      const first = await open();
      const name = await ring(first, s);
      await finish(t, first, 'the sale posts');
      const session = await open();
      const { source } = (await tillReturnSourceView(fyo, {
        session,
        invoice: name,
      })) as Any;
      t.deepEqual(
        [source.redeemedPoints, 'pointsSale' in source],
        [true, false],
        'the form says it can’t be returned'
      );
      const before = await everything(refusedKeeps);
      const body = ask(name, s.item, 1, 'Cash');
      const refused = [
        await tillError(await preview(session, body).catch((e) => e)),
        await tillError(await record(session, body).catch((e) => e)),
      ] as Any[];
      t.deepEqual(
        refused.map((r) => r?.code),
        ['RETURN_REDEEMED_POINTS', 'RETURN_REDEEMED_POINTS'],
        `asked or recorded: refused (${String(refused[1]?.message)})`
      );
      t.equal(await everything(refusedKeeps), before, 'nothing written');
    });
    closeTestFyo(fyo, `${__filename}-${c.country}`);
    continue;
  }

  for (const what of Object.keys(SALES))
    test(`${c.country}: a sale ${what}: one unit back, then the other in the next session; the figures are shown first and hold to the ledger`, async (t) => {
      const s = SALES[what];
      const first = await open();
      const name = await ring(first, s);
      await finish(t, first, 'the sale posts');
      let sumMoney = fyo.pesa(0);
      let sumPoints = 0;
      for (const [i, method] of [
        [0, 'Cash'],
        [1, 'Bank'],
      ] as const) {
        const session = await open();
        const { source } = (await tillReturnSourceView(fyo, {
          session,
          invoice: name,
        })) as Any;
        t.deepEqual(
          [
            source.pointsSale,
            'redeemedPoints' in source,
            source.pointsReturnInOtherSession,
          ],
          [true, false, undefined],
          `return ${i + 1}: picked, it says its figures come first`
        );
        const body = ask(name, s.item, 1, method);
        const before = await everything();
        const p = await preview(session, body);
        const kept = await everything(refusedKeeps);
        t.equal(
          await everything(),
          before,
          `return ${
            i + 1
          }: the preview writes nothing (no row, number, points entry or audit line)`
        );
        t.deepEqual(
          [
            p.refund ? Number(p.refund.amount) / c.k : 0,
            p.refund?.method ?? null,
            p.pointsBack.points / c.k,
            Number(p.creditedToAccount),
          ],
          [s.back.money, s.back.money ? method : null, s.back.points, 0],
          `return ${i + 1} (${method}): pay back ${
            p.refund?.amount ?? 'nothing'
          }, give back ${p.pointsBack.points} points worth ${
            p.pointsBack.value
          }`
        );
        const nothing = await tillError(
          await record(session, body).catch((e) => e)
        );
        t.deepEqual(
          [nothing?.code, (await everything(refusedKeeps)) === kept],
          ['RETURN_PREVIEW_NEEDED', true],
          'sent without the figures shown: refused, nothing written'
        );
        const sale = await record(session, { ...body, expected: p });
        t.deepEqual(
          [
            sale.payments.map((x: Any) => [x.method, x.amount]),
            sale.creditedToAccount,
            sale.pointsBack,
          ],
          [
            p.refund ? [[p.refund.method, p.refund.amount]] : [],
            p.creditedToAccount,
            p.pointsBack,
          ],
          'recorded and paid as shown'
        );
        const r = sale.receipt.loyaltyReturned;
        t.deepEqual(
          [r.points, same(r.worth ?? r.amount, fyo.pesa(p.pointsBack.value))],
          [String(p.pointsBack.points), true],
          `the receipt says the points back and their worth (${JSON.stringify(
            r
          )})`
        );
        const printed = (await renderReceipt(sale.receipt)).texts.join(' | ');
        t.ok(
          printed.includes(
            c.k === 1 ? 'Loyalty points given back' : 'Điểm thưởng hoàn lại'
          ),
          `and prints them: ${printed.slice(0, 300)}`
        );
        if (method === 'Cash') cash -= s.back.money;
        const { source: again } = (await tillReturnSourceView(fyo, {
          session,
          invoice: name,
        })) as Any;
        t.equal(
          again.pointsReturnInOtherSession,
          undefined,
          "this session's own return of it stops no other here (issue 222)"
        );
        const out = await closeAndPost(t, session, sale.invoice);
        t.deepEqual(
          [out.pointsBack?.points, out.pointsBack?.value],
          [p.pointsBack.points, p.pointsBack.value],
          'the approval shows the same points back'
        );
        const credited = await ledger(
          sale.invoice,
          'Loyalty Expense (synthetic)'
        );
        t.deepEqual(
          [await pointsOf(sale.invoice), same(r.amount, credited)],
          [p.pointsBack.points, true],
          `posted: ${p.pointsBack.points} points back to the customer, ${r.amount} back on the loyalty account`
        );
        t.deepEqual(
          [
            out.section?.loyaltyReturned,
            fyo.pesa(out.section!.discounts).isZero(),
            fyo.pesa(out.section!.difference).isZero(),
          ],
          [{ points: p.pointsBack.points, amount: r.amount }, true, true],
          `the close counts the points back; no discount is made up (${
            out.section!.discounts
          }); the drawer is as counted`
        );
        const rows = out.tie.rows.filter((x: Any) =>
          x.key.startsWith('loyalty')
        );
        t.deepEqual(
          [
            out.tie.ties,
            rows.map((x: Any) => [x.key, fyo.pesa(x.difference).isZero()]),
            Number(rows.find((x: Any) => x.key === 'loyaltyPoints')?.ledger),
          ],
          [
            true,
            [
              ['loyalty', true],
              ['loyaltyPoints', true],
            ],
            -p.pointsBack.points,
          ],
          `the tie: the loyalty account and the points entries agree (${JSON.stringify(
            rows
          )})`
        );
        sumMoney = sumMoney.add(p.refund ? fyo.pesa(p.refund.amount) : 0);
        sumPoints += p.pointsBack.points;
      }
      t.deepEqual(
        [sumMoney.eq(money(s.due)), sumPoints],
        [true, s.points * c.k],
        'the two returns give back exactly what the sale took, in money and points'
      );
    });

  test(`${c.country}: whole at once; figures changed since they were shown: refused with the new ones, nothing written`, async (t) => {
    const s = SALES['partly in points'];
    const first = await open();
    const name = await ring(first, s);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const one = await preview(session, ask(name, s.item, 1, 'Cash'));
    const before = await everything(refusedKeeps);
    const changed: Any = await tillError(
      await record(session, {
        ...ask(name, s.item, 2, 'Cash'),
        expected: one,
      }).catch((e) => e)
    );
    t.deepEqual(
      [
        changed?.code,
        same(changed?.details?.now?.refund?.amount, money(210)),
        changed?.details?.now?.pointsBack?.points,
        (await everything(refusedKeeps)) === before,
      ],
      ['RETURN_PREVIEW_CHANGED', true, 10 * c.k, true],
      `the new figures said, nothing written: ${String(changed?.message)}`
    );
    const tampered = await tillError(
      await record(session, {
        ...ask(name, s.item, 1, 'Cash'),
        expected: {
          ...one,
          pointsBack: { ...one.pointsBack, points: one.pointsBack.points + 1 },
        },
      }).catch((e) => e)
    );
    t.equal(
      tampered?.code,
      'RETURN_PREVIEW_CHANGED',
      "points other than the record's: refused"
    );
    const both = await preview(session, ask(name, s.item, 2, 'Cash'));
    const sale = await record(session, {
      ...ask(name, s.item, 2, 'Cash'),
      expected: both,
    });
    t.deepEqual(
      [same(sale.payments[0].amount, money(210)), sale.pointsBack.points],
      [true, 10 * c.k],
      'confirmed again: the whole sale back, 210 and its 10 points'
    );
    cash -= 210;
    const out = await closeAndPost(t, session, sale.invoice);
    t.ok(out.tie.ties, 'its session ties');
    t.equal(
      await pointsOf(sale.invoice),
      10 * c.k,
      "and the points are the customer's again"
    );
  });

  test(`${c.country}: three returns of one points sale in one session (issue 222): each as shown, together all of it`, async (t) => {
    // 3 × 100, 10% off, 10% tax: 297; 101 points don't share evenly.
    const first = await open();
    const name = await ring(first, {
      item: 'Taxed Cup',
      quantity: 3,
      percent: 10,
      points: 101,
      due: 196,
    });
    await finish(t, first, 'the sale posts');
    const session = await open();
    const back: Any[] = [];
    for (let i = 0; i < 3; i++) {
      const shown = await preview(session, ask(name, 'Taxed Cup', 1, 'Bank'));
      const sale = await record(session, {
        ...ask(name, 'Taxed Cup', 1, 'Bank'),
        expected: shown,
      });
      back.push(sale);
    }
    const batch = await close(session);
    await decide(batch);
    await posts(t, batch, 'the session posts, all three returns in it');
    const posted = [];
    for (const r of back) posted.push(await pointsOf(r.invoice));
    t.deepEqual(
      posted,
      back.map((r) => r.pointsBack.points),
      `each posted the points it showed: ${posted}`
    );
    t.equal(
      posted.reduce((a, b) => a + b, 0),
      101 * c.k,
      'together, every point the sale used'
    );
    t.ok(
      back
        .reduce((a, r) => a.add(fyo.pesa(r.payments[0].amount)), fyo.pesa(0))
        .eq(money(196)),
      'and all the money paid'
    );
    for (const r of back)
      t.ok(
        fyo
          .pesa(
            (
              await raw(SI, {
                fields: ['grandTotal'],
                filters: { name: r.invoice },
              })
            )[0].grandTotal
          )
          .abs()
          .eq(fyo.pesa(r.payments[0].amount)),
        `${r.invoice} posted at what was paid back`
      );
    t.ok((await tillSessionTie(fyo, session)).ties, 'the session ties');
  });

  /**
   * Verdict v20 S2 (lead, LEAD-201till-S2.md): a till return is paid back on
   * figures worked out as if it were the sale's only open return. While
   * another till session holds one, the second is refused, before anything
   * is paid; once that session posts, it is worked out on what is left.
   */
  const backTill = async () => {
    if (await fyo.db.exists('POSProfile', 'Back Till')) return;
    // The till's own location (the items are services: nothing moves).
    const inventory = 'Stores';
    if (!(await fyo.db.exists('Location', inventory)))
      await fyo.doc.getNewDoc('Location', { name: inventory }).sync();
    await fyo.doc
      .getNewDoc('POSProfile', { name: 'Back Till', inventory })
      .sync();
  };
  const openBack = async () =>
    (
      await openTillSession(fyo, {
        till: 'Back Till',
        cashier: 'Bo',
        openingCount: [{ denomination: c.k, count: 50 }],
      })
    ).session;
  const finishBack = async (t: Test, session: string, msg: string) => {
    const { batch } = (await closeSession(fyo, session, {
      idempotencyKey: key('close'),
      closingCount: [{ denomination: String(c.k), count: 50 }],
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '0',
    })) as Any;
    await decide(batch.id);
    await posts(t, batch.id, msg);
  };

  test(`${c.country}: two tills, one sale paid with points: the second till waits until the first session posts`, async (t) => {
    await backTill();
    const s = SALES['partly in points'];
    const first = await open();
    const name = await ring(first, s);
    await finish(t, first, 'the sale posts');
    const front = await open();
    const back = await openBack();
    const shown = await preview(front, ask(name, s.item, 1, 'Cash'));
    const one = await record(front, {
      ...ask(name, s.item, 1, 'Cash'),
      expected: shown,
    });
    cash -= s.back.money;
    const { source } = (await tillReturnSourceView(fyo, {
      session: back,
      invoice: name,
    })) as Any;
    t.deepEqual(
      source.pointsReturnInOtherSession,
      { invoice: one.invoice, session: front },
      "the other till's form names the waiting return and its session"
    );
    const before = await everything(refusedKeeps);
    const asked = await tillError(
      await preview(back, ask(name, s.item, 1, 'Bank')).catch((e) => e)
    );
    const recorded = await tillError(
      await record(back, {
        ...ask(name, s.item, 1, 'Bank'),
        expected: shown,
      }).catch((e) => e)
    );
    t.deepEqual(
      [
        asked?.code,
        recorded?.code,
        asked?.details?.session,
        asked?.details?.earlier,
        new RegExp(
          `till session ${front} has a return of it \\(${one.invoice}\\)`
        ).test(String(asked?.message)) &&
          /Post that session first/.test(String(asked?.message)),
        (await everything(refusedKeeps)) === before,
      ],
      [
        'RETURN_POINTS_SALE_TWICE',
        'RETURN_POINTS_SALE_TWICE',
        front,
        one.invoice,
        true,
        true,
      ],
      `asked or recorded there: refused before anything is paid, the session named: ${String(
        asked?.message
      )}`
    );
    await finish(t, front, 'the first session posts');
    const rest = await preview(back, ask(name, s.item, 1, 'Bank'));
    const two = await record(back, {
      ...ask(name, s.item, 1, 'Bank'),
      expected: rest,
    });
    await finishBack(t, back, "then the other till's return posts as shown");
    t.deepEqual(
      [
        await pointsOf(one.invoice),
        await pointsOf(two.invoice),
        (await pointsOf(one.invoice)) + (await pointsOf(two.invoice)),
      ],
      [one.pointsBack.points, two.pointsBack.points, s.points * c.k],
      'each posted the points it showed, and together all of them'
    );
    t.ok(
      fyo
        .pesa(one.payments[0].amount)
        .add(fyo.pesa(two.payments[0].amount))
        .eq(money(s.due)),
      'and all the money back'
    );
  });

  test(`${c.country}: two tills, the same sale without points: both return at once, as before`, async (t) => {
    await backTill();
    const first = await open();
    const name = await ring(first, { item: 'Taxed Cup', points: 0, due: 220 });
    await finish(t, first, 'the sale posts');
    const front = await open();
    const back = await openBack();
    const a = await record(front, ask(name, 'Taxed Cup', 1, 'Cash'));
    cash -= 110;
    const b = await record(back, ask(name, 'Taxed Cup', 1, 'Bank'));
    t.ok(a.invoice && b.invoice, 'both recorded');
    await finish(t, front, 'the first till posts');
    await finishBack(t, back, 'and the other');
  });

  test(`${c.country}: a desk draft return of a points sale doesn't stop a till return`, async (t) => {
    const s = SALES['partly in points'];
    const first = await open();
    const name = await ring(first, s);
    await finish(t, first, 'the sale posts');
    const desk = (await (
      (await fyo.doc.getDoc(SI, name)) as Any
    ).getReturnDoc()) as Any;
    await (desk.items as Any[])[0].set('quantity', -1);
    await desk.set('tillSession', null);
    await desk.set('isPOS', false);
    await desk.set('returnReason', 'Customer changed their mind');
    await desk.sync();
    const session = await open();
    const { source } = (await tillReturnSourceView(fyo, {
      session,
      invoice: name,
    })) as Any;
    t.deepEqual(
      source.pointsReturnInOtherSession,
      undefined,
      'the form takes quantities'
    );
    const shown = await preview(session, ask(name, s.item, 1, 'Cash'));
    const sale = await record(session, {
      ...ask(name, s.item, 1, 'Cash'),
      expected: shown,
    });
    cash -= s.back.money;
    t.equal(sale.pointsBack.points, s.back.points * c.k, 'and records it');
    await desk.delete();
    await finish(t, session, 'its session posts');
  });

  test(`${c.country}: a till return waiting, then a desk credit note of the same points sale: it posts only after the session (issue 222)`, async (t) => {
    const s = SALES['partly in points'];
    const first = await open();
    const name = await ring(first, s);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const shown = await preview(session, ask(name, s.item, 1, 'Cash'));
    const till = await record(session, {
      ...ask(name, s.item, 1, 'Cash'),
      expected: shown,
    });
    cash -= s.back.money;
    const desk = (await (
      (await fyo.doc.getDoc(SI, name)) as Any
    ).getReturnDoc()) as Any;
    await (desk.items as Any[])[0].set('quantity', -1);
    await desk.set('tillSession', null);
    await desk.set('isPOS', false);
    await desk.set('returnReason', 'Customer changed their mind');
    await desk.sync();
    const post = async () => {
      try {
        const { batch } = await tool('request_batch_approval', {
          documents: [{ schemaName: SI, name: desk.name }],
        });
        await decide(batch.id);
        const out = await tool('submit_batch', { batchId: batch.id });
        return JSON.stringify(out);
      } catch (e) {
        return `refused: ${String((e as Any)?.message ?? e)}`;
      }
    };
    const early = await post();
    t.ok(
      new RegExp(
        `has a return waiting in till session ${session}, ${till.invoice}`
      ).test(early) &&
        (await raw(SI, { fields: ['submitted'], filters: { name: desk.name } }))
          .map((r) => Number(r.submitted))
          .join() === '0',
      `the desk note waits: ${early.slice(0, 240)}`
    );
    await finish(t, session, 'the till session posts as shown');
    t.equal(
      await pointsOf(till.invoice),
      till.pointsBack.points,
      'the till return posted the points it showed'
    );
    await post();
    t.deepEqual(
      [
        Number(
          (
            await raw(SI, {
              fields: ['submitted'],
              filters: { name: desk.name },
            })
          )[0].submitted
        ),
        (await pointsOf(till.invoice)) + (await pointsOf(desk.name)),
      ],
      [1, s.points * c.k],
      'then the desk note posts, on what is left: together every point'
    );
  });

  test(`${c.country}: a till sale is returned at the till: the desk tool says so, its points too, and writes nothing (lead, v0.4.31 release check)`, async (t) => {
    const first = await open();
    const pointsSale = await ring(first, SALES['partly in points']);
    const plainSale = await ring(first, {
      item: 'Taxed Cup',
      points: 0,
      due: 220,
    });
    await finish(t, first, 'the sales post');
    for (const [sale, points] of [
      [pointsSale, true],
      [plainSale, false],
    ] as const) {
      const before = await written();
      let refused = '';
      let code = '';
      try {
        await tool('create_draft_credit_note', {
          returnReason: 'Customer changed their mind',
          invoiceType: SI,
          invoice: sale,
          date: storedCalendarDate(
            (
              await raw(SI, { fields: ['date'], filters: { name: sale } })
            )[0].date
          ),
          lines: [{ item: 'Taxed Cup', quantity: 1 }],
        });
      } catch (e) {
        refused = String((e as Any)?.message ?? e);
        code = String((e as Any)?.code ?? '');
      }
      t.ok(
        code === 'BUSINESS_RULE_VIOLATION' &&
          new RegExp(
            `${sale} was sold at a till \\(session ${first}\\); return it at the till, in an open session`
          ).test(refused) &&
          /where its loyalty points go back with the money/.test(refused) ===
            points &&
          !/not supported/.test(refused),
        `${points ? 'paid partly with points' : 'no points'}: ${refused}`
      );
      t.equal(await written(), before, 'nothing written');
    }
  });

  test(`${c.country}: two returns in one session, the first discarded: the second's points moved, and that is said (verdict v21 S2)`, async (t) => {
    if (!(await fyo.db.exists('Item', 'Odd Cake'))) {
      const [{ incomeAccount }] = await raw('Item', {
        fields: ['incomeAccount'],
        filters: { name: 'Taxed Cup' },
      });
      await fyo.doc
        .getNewDoc('Item', {
          name: 'Odd Cake',
          rate: fyo.pesa(37.3 * c.k),
          for: 'Both',
          itemType: 'Service',
          incomeAccount,
          tax: 'T10',
        } as DocValueMap)
        .sync();
    }
    // 3 × 37.30 + 10% tax, 13% off, 77 points: the points share unevenly.
    const first = await open();
    const base = {
      draftedBy: 'Dee',
      customer: 'Member',
      lines: [{ item: 'Odd Cake', quantity: 3, discountPercent: 13 }],
      redeemLoyaltyPoints: 77 * c.k,
    };
    const { priced } = (await priceSale(fyo, first, base)) as Any;
    const { sale } = (await recordSale(fyo, first, {
      ...base,
      idempotencyKey: key('sale'),
      payments: [{ method: 'Bank', amount: String(priced.grandTotal) }],
    })) as Any;
    await finish(t, first, 'the sale posts');
    const session = await open();
    const back = async () => {
      const body = ask(sale.invoice, 'Odd Cake', 1, 'Bank');
      return await record(session, {
        ...body,
        expected: await preview(session, body),
      });
    };
    const r1 = await back();
    const r2 = await back();
    const result = (await discardSale(fyo, session, r1.invoice, {
      idempotencyKey: key('discard'),
      draftedBy: 'Dee',
      reason: 'Rung up by mistake',
    } as Any)) as Any;
    const later = (result.sale.laterReturns ?? []).find(
      (r: Any) => r.invoice === r2.invoice
    );
    t.comment(
      `r1 ${r1.payments[0].amount}/${r1.pointsBack.points} r2 ${
        r2.payments[0].amount
      }/${r2.pointsBack.points}; later ${JSON.stringify(later)}`
    );
    t.deepEqual(
      later?.points?.saved,
      r2.pointsBack.points,
      'the discard names the later return, with the points on its receipt'
    );
    t.ok(
      later.points.now !== later.points.saved &&
        new RegExp(
          `gives back ${later.points.now} loyalty points, not the ${later.points.saved} its receipt says`
        ).test(String(result.sale.message)),
      `and says what it gives back now: ${String(result.sale.message)}`
    );
    const page = (await tillSessionView(fyo, session)) as Any;
    t.deepEqual(
      page.session.changedReturns?.map((r: Any) => [r.invoice, r.points]),
      [[r2.invoice, later.points]],
      "the session's page shows it"
    );
    const refused = await refusal(() => close(session));
    t.deepEqual(
      [refused?.code, refused?.details?.pointsBack],
      ['DRAFT_TOTAL_CHANGED', later.points],
      `the close refuses it, with its points: ${String(refused?.message)}`
    );
    // v21 follow-up: only its points moved (US): no word of a point's value
    // having changed, in either language; its money moved too (VN): kept.
    const moneyMoved = refused?.details?.saved !== refused?.details?.now;
    t.deepEqual(
      [
        /value of a point was changed/.test(String(refused?.message)),
        /giá trị của điểm đã bị đổi/.test(String(refused?.message)),
      ],
      [moneyMoved, moneyMoved],
      moneyMoved
        ? 'its money moved too: the point-value sentence stays'
        : 'only its points moved: no point-value sentence'
    );
    // Recorded again, on today's figures: the receipt and the books agree.
    await discardSale(fyo, session, r2.invoice, {
      idempotencyKey: key('discard'),
      draftedBy: 'Dee',
      reason: 'Its points changed',
    } as Any);
    const again = await back();
    t.equal(
      again.pointsBack.points,
      later.points.now,
      'recorded again, it shows the points it now gives back'
    );
    await finish(t, session, 'the session posts');
    t.deepEqual(
      [
        await pointsOf(r1.invoice),
        await pointsOf(r2.invoice),
        await pointsOf(again.invoice),
      ],
      [0, 0, again.pointsBack.points],
      'it posted the points its receipt says'
    );
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
