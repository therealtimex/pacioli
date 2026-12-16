/**
 * Task lp1 (Refs #182): who must ask for a till session's approval again.
 * The session's view names them (`asksAgain`) exactly when anyone else would
 * be refused: the count is over or short, or cash is taken out, on a till
 * without cashier sign-ins. The second-approver rule is as it was. Ordinary
 * sales, synthetic companies, US and Vietnam.
 */
import type { DocValueMap } from 'fyo/core/types';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { makeCashier } from 'server/cashiers';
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
import { tillSessionView } from '../till/tillViews';
import {
  closeSession,
  openSession,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-asks-182-0001';
const SI = 'SalesInvoice';
let seq = 0;
const key = (what: string) => `aa182-${what}-${++seq}-abcdefgh`;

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
        agentId: 'aa182-agent',
        reason: 'aa182 test',
        ...input,
      })
    ).result as Any;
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
  let safe = '';
  const signInOf = async (fullName: string) =>
    (
      await makeCashier(fyo, fullName, {
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'sells at the till',
      })
    ).cashier.id;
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
    safe = (await leaf({ accountType: 'Bank' }))[0];
  });

  const actor: { login: string; fullName: string } = {
    login: '',
    fullName: 'Fay',
  };
  for (const [label, off, out, signIn, named] of [
    ['even', 0, 0, false, false],
    ['short', -5, 0, false, true],
    ['over', 5, 0, false, true],
    ['even, with cash taken out', 0, 20, false, true],
    ["short, a cashier's own sign-in", -5, 0, true, false],
  ] as const)
    test(`${c.country}: ${label}`, async (t) => {
      if (signIn && !actor.login) actor.login = await signInOf('Fay');
      const by = signIn ? (actor as Any) : undefined;
      const drafter = signIn ? 'Fay' : 'Dee';
      const session = signIn
        ? ((
            (await openSession(
              fyo,
              {
                idempotencyKey: key('open'),
                openedBy: 'Fay',
                openingCount: [{ denomination: String(c.k), count: cash }],
              },
              by
            )) as Any
          ).session.name as string)
        : await open();
      await recordSale(
        fyo,
        session,
        {
          idempotencyKey: key('sale'),
          draftedBy: drafter,
          customer: 'Member',
          lines: [{ item: 'Plain Cup', quantity: 2 }],
          payments: [{ method: 'Cash', amount: String(200 * c.k) }],
        },
        by
      );
      cash += 200 + off;
      const sent = () => ({
        ...body(),
        closedBy: drafter,
        expectedDifference: String(off * c.k),
        cashOut: out ? { account: safe, amount: String(out * c.k) } : null,
      });
      const first = ((await closeSession(fyo, session, sent(), by)) as Any)
        .batch.id as string;
      await decideBatch(
        fyo,
        first,
        {
          decision: 'reject',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'look again',
        },
        TOKEN
      );
      const view = (await tillSessionView(fyo, session)).session as Any;
      t.equal(view.asksAgain, named ? 'Dee' : undefined, 'who the page names');
      const other = await refusal(() =>
        closeSession(fyo, session, { ...sent(), closedBy: 'Owner' })
      );
      t.equal(
        other?.code ?? null,
        named ? 'VALIDATION_ERROR' : null,
        `and asking as another person: ${String(other?.message ?? 'accepted')}`
      );
      if (other) {
        t.ok(/different people/.test(String(other.message)), 'for that reason');
        await closeSession(fyo, session, sent());
      }
      const [{ batch }] = await raw('TillSession', {
        fields: ['batch'],
        filters: { name: session },
      });
      t.notEqual(batch, first, 'asked for again');
      await decide(batch as string);
      await posts(t, batch as string, 'and it posts');
      cash -= out;
    });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
