/**
 * Task lp1 (Refs #182): asking for a till session's approval again as someone
 * other than the person who closed it. On a till without cashier sign-ins the
 * new batch has two makers (the Human's decisions of 2026-12-16 and, for an
 * exact count and for a difference alone, 2026-12-17): the session's view names
 * the first (`asksAgain`), the signed till header the second. Neither may be
 * its second approver. A cash-out recorded with the count can't be left out.
 * Ordinary sales, synthetic companies, US and Vietnam.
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
import {
  batchSignatureValid,
  decideBatch,
  describeBatch,
  getBatch,
  requestBatchApproval,
} from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleApprovalsRequest } from '../approverHttp';
import {
  setOwnerApproverName,
  setRequireSecondApprover,
} from '../selfApproval';
import { tillSessionView } from '../till/tillViews';
import {
  closeSession,
  openSession,
  previewClose,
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
  const batchNow = async (session: string) =>
    String(
      (
        await raw('TillSession', {
          fields: ['batch'],
          filters: { name: session },
        })
      )[0].batch
    );
  const say = (
    batch: string,
    approverId: string,
    decision: 'approve' | 'reject' = 'approve',
    approverKind: 'human' | 'delegate' = 'human'
  ) =>
    decideBatch(
      fyo,
      batch,
      { decision, approverId, approverKind, reason: 'checked' },
      TOKEN
    );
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
    ['even', 0, 0, false, true],
    ['short', -5, 0, false, true],
    ['over', 5, 0, false, true],
    ['even, with cash taken out', 0, 20, false, true],
    ["short, a cashier's own sign-in", -5, 0, true, true],
    ["even, a cashier's own sign-in", 0, 0, true, true],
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
      t.equal(
        view.asksAgain,
        named ? drafter : undefined,
        'who the page names'
      );
      if (out) {
        for (const cashOut of [null, undefined]) {
          const left = await refusal(() =>
            closeSession(fyo, session, { ...sent(), cashOut })
          );
          t.equal(left?.code, 'CASH_OUT_RECORDED', String(left?.message));
        }
        const bad: unknown[] = ['0', 0, '', null, '-1', '0.0001', 'abc', {}]
          .map((amount) => ({ account: safe, amount } as unknown))
          .concat([{}, [], 'x', 5, { amount: '20' }, { account: safe }]);
        for (const cashOut of bad) {
          const no = await refusal(() =>
            closeSession(fyo, session, { ...sent(), cashOut })
          );
          t.deepEqual(
            [no?.status, no?.code],
            [400, 'INVALID_CASH_OUT'],
            `${JSON.stringify(cashOut)}: ${String(no?.message)}`
          );
        }
        const before = await refusal(() =>
          previewClose(fyo, session, { ...sent(), cashOut: null })
        );
        t.equal(before?.code, 'CASH_OUT_RECORDED', 'the preview says it too');
        t.equal(await batchNow(session), first, 'nothing was asked for');
      }
      await closeSession(fyo, session, { ...sent(), closedBy: 'Owner' });
      const batch = await batchNow(session);
      t.notEqual(batch, first, 'asked for again, by another person');
      const made = (await getBatch(fyo, batch))!;
      t.deepEqual(
        [made.draftedBy, made.till?.alsoMadeBy],
        [
          signIn ? `cashier:${actor.login}` : 'Dee',
          named ? 'Owner' : undefined,
        ],
        'its makers'
      );
      t.notOk((await getBatch(fyo, first))!.till?.alsoMadeBy, 'one at first');
      await decide(batch);
      await posts(t, batch as string, 'and it posts');
      cash -= out;
    });

  /** Closed short by Dee, rejected, asked for again by Owner. */
  const twoMakers = async () => {
    const session = await open();
    await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
    cash -= 5;
    const sent = { ...body(), expectedDifference: String(-5 * c.k) };
    const first = (await closeSession(fyo, session, sent)) as Any;
    await say(first.batch.id, 'human-1', 'reject');
    const again = { ...sent, idempotencyKey: key('close'), closedBy: 'Owner' };
    await closeSession(fyo, session, again);
    return { session, batch: await batchNow(session) };
  };
  const second = (on: boolean) =>
    setRequireSecondApprover(fyo, {
      value: on,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the rule under test',
    } as Any);

  test(`${c.country}: two makers, a second approver required`, async (t) => {
    const { session, batch } = await twoMakers();
    const shown = await describeBatch(fyo, (await getBatch(fyo, batch))!);
    t.deepEqual(
      [shown.draftedBy, shown.alsoMadeBy],
      ['Dee', 'Owner'],
      'the batch names both'
    );
    const audits = await raw('AuditRecord', {
      fields: ['note', 'after'],
      filters: { kind: 'TillSessionAskedAgain', targetName: session },
    });
    t.deepEqual(
      audits.map((a: Any) => [JSON.parse(a.note), JSON.parse(a.after)]),
      [[{ by: 'Owner', makers: ['Dee', 'Owner'] }, { batch }]],
      'and so does the audit record'
    );
    await second(true);
    for (const who of ['Dee', 'Owner', ' owner ', 'ＯＷＮＥＲ'])
      t.equal(
        (await refusal(() => say(batch, who)))?.code,
        'SECOND_APPROVER_REQUIRED',
        `${who} can't approve it alone`
      );
    t.equal((await getBatch(fyo, batch))!.status, 'pending', 'not decided');
    await say(batch, 'Third');
    const done = (await getBatch(fyo, batch))!;
    t.deepEqual(
      [done.status, done.selfApproved],
      ['approved', false],
      'a third person can'
    );
    t.ok(batchSignatureValid(TOKEN, done), 'signed');
    for (const alsoMadeBy of ['Someone', undefined])
      t.notOk(
        batchSignatureValid(TOKEN, {
          ...done,
          till: { ...done.till!, alsoMadeBy },
        }),
        `the second maker is signed: ${String(alsoMadeBy)}`
      );
    await posts(t, batch, 'and it posts');
    await second(false);
    t.equal(
      (
        await raw('TillSession', {
          fields: ['status'],
          filters: { name: session },
        })
      )[0].status,
      'posted',
      'the session ends'
    );
  });

  for (const who of ['Dee', 'Owner'])
    test(`${c.country}: two makers, no second approver: ${who} approves`, async (t) => {
      const { batch } = await twoMakers();
      t.equal(
        (await refusal(() => say(batch, who, 'approve', 'delegate')))?.code,
        'HUMAN_ONLY',
        'never as a Delegate (no till batch is)'
      );
      await say(batch, who);
      t.equal(
        (await getBatch(fyo, batch))!.selfApproved,
        true,
        'and it says so'
      );
      await second(true);
      const { result } = (await postUiBatch(fyo, batch, 'Dee')) as Any;
      t.equal(
        result.stoppedAt?.code,
        'SECOND_APPROVER_REQUIRED',
        'the setting turned on since: it posts nothing'
      );
      t.ok(
        JSON.stringify(result.stoppedAt).includes(`self-approved by ${who},`),
        'and names the one of the two who approved it'
      );
      await second(false);
      await posts(t, batch, 'off again, it posts');
    });

  for (const who of ['Dee', 'Owner'])
    test(`${c.country}: two makers over HTTP, the owner's own sign-in: ${who}`, async (t) => {
      const { batch } = await twoMakers();
      const name = (value: string | null) =>
        setOwnerApproverName(fyo, {
          value,
          approverId: value ?? who,
          approverKind: 'human',
          reason: 'the name under test',
        });
      const http = (action: 'decide' | 'post', sent: Any) =>
        handleApprovalsRequest(
          {
            method: 'POST',
            id: batch,
            action,
            body: sent,
            headers: { authorization: `Bearer ${TOKEN}` },
          },
          { getFyo: () => fyo }
        ) as Promise<Any>;
      const approve = (approverId: string) =>
        http('decide', {
          decision: 'approve',
          approverId,
          approverKind: 'human',
          reason: 'checked',
        });
      await name(who);
      await second(true);
      const no = await approve(who);
      t.equal(no.payload.code, 'SECOND_APPROVER_REQUIRED', 'setting on');
      t.equal(
        (await approve('Third')).payload.code,
        'APPROVER_NAME_MISMATCH',
        'nor under another name'
      );
      await second(false);
      t.equal((await approve(who)).status, 200, 'setting off: approved');
      t.equal((await getBatch(fyo, batch))!.selfApproved, true, 'as their own');
      const done = await http('post', { postedBy: who });
      t.ok(
        done.payload.complete ?? done.payload.result?.complete,
        `and it posts: ${JSON.stringify(done.payload).slice(0, 200)}`
      );
      await name(null);
    });

  test(`${c.country}: nothing sold, the count even, cash taken out: not just finished`, async (t) => {
    const session = await open();
    const cashOut = { account: safe, amount: String(20 * c.k) };
    const sent = { ...body(), cashOut, expectedDifference: '0' };
    const { batch } = (await closeSession(fyo, session, sent)) as Any;
    await say(batch.id, 'human-1', 'reject');
    const now = (await tillSessionView(fyo, session)).session as Any;
    t.notOk(now.nothingLeft, 'the page does not offer to finish it');
    const again = { ...sent, idempotencyKey: key('close') };
    const out = (await closeSession(fyo, session, again)) as Any;
    t.ok(out.batch && !out.closed, 'asking again needs an approval');
    await say(out.batch.id, 'human-1');
    await posts(t, out.batch.id, 'approved, the cash-out posts');
    cash -= 20;
  });

  // The Human's decision of 2026-12-17: both are recorded here too.
  for (const [what, kind, off] of [
    ['an exact count, no cash taken out', 'even', 0],
    ['nothing sold, only the difference', 'alone', -5],
    ['the sale has posted, only the difference is left', 'left', -5],
  ] as const) {
    const makers = (b: Any) => [b.draftedBy, b.till?.alsoMadeBy];
    const ask = async (session: string, closedBy: string) => {
      await closeSession(fyo, session, {
        ...body(),
        expectedDifference: String(off * c.k),
        idempotencyKey: key('close'),
        closedBy,
      });
      return (await getBatch(fyo, await batchNow(session)))!;
    };
    /** Closed by Dee; its batch waits, or (left) stopped at the difference. */
    const closedByDee = async (t: Test) => {
      const session = await open();
      if (kind !== 'alone')
        await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
      cash += off;
      const first = await ask(session, 'Dee');
      t.deepEqual(makers(first), ['Dee', undefined], 'closed: one maker');
      if (kind === 'left') {
        await say(first.id, 'human-1');
        const [{ closingEntry }] = await raw('TillSession', {
          fields: ['closingEntry'],
          filters: { name: session },
        });
        await fyo.db.update('JournalEntry', {
          name: closingEntry,
          userRemark: 'changed after its approval',
        } as Any);
        fyo.doc.removeFromCache('JournalEntry', closingEntry);
        const { result } = (await postUiBatch(fyo, first.id, 'Dee')) as Any;
        t.notOk(result.complete, 'the sale posts, the difference does not');
      }
      return { session, first };
    };
    const refused = async (t: Test, batch: string, who: string) =>
      t.equal(
        (await refusal(() => say(batch, who)))?.code,
        'SECOND_APPROVER_REQUIRED',
        `${who} can't approve it alone`
      );

    test(`${c.country}: ${what}: someone else asks, a third person approves`, async (t) => {
      const { session, first } = await closedByDee(t);
      const page = (await tillSessionView(fyo, session)).session as Any;
      t.equal(page.asksAgain, 'Dee', 'the page says both are recorded');
      const both = await ask(session, 'Owner');
      t.notEqual(both.id, first.id, 'a new batch, also while the first waits');
      t.deepEqual(makers(both), ['Dee', 'Owner'], 'both are recorded');
      t.deepEqual(
        await raw('TillSession', {
          fields: ['closedBy'],
          filters: { name: session },
        }),
        [{ closedBy: 'Dee' }],
        'who closed the session stays'
      );
      if (kind !== 'left')
        t.ok(
          await refusal(() => say(first.id, 'Owner')),
          "the first one can't be approved any more"
        );
      const audits = await raw('AuditRecord', {
        fields: ['note'],
        filters: { kind: 'TillSessionAskedAgain', targetName: session },
      });
      t.deepEqual(
        audits.map((a: Any) => JSON.parse(a.note)),
        [{ by: 'Owner', makers: ['Dee', 'Owner'] }],
        'and in the audit record'
      );
      if (kind === 'even')
        t.equal(
          (await ask(session, 'Owner')).id,
          both.id,
          'the same person again: the same batch'
        );
      const now = await batchNow(session);
      await second(true);
      for (const who of ['Dee', 'Owner', ' ｏｗｎｅｒ '])
        await refused(t, now, who);
      await say(now, 'Third');
      await posts(t, now, 'a third person can, and it posts');
      await second(false);
    });

    test(`${c.country}: ${what}: two people: the closer asks, the other approves`, async (t) => {
      const { session } = await closedByDee(t);
      const both = await ask(session, 'Owner');
      const dee = await ask(session, 'Dee');
      t.notEqual(dee.id, both.id, 'a new batch');
      t.deepEqual(makers(dee), ['Dee', undefined], 'one maker');
      await second(true);
      for (const who of ['Dee', 'Owner'])
        t.ok(
          await refusal(() => say(both.id, who)),
          `${who} can't approve the one that names both`
        );
      await refused(t, dee.id, 'Dee');
      await say(dee.id, 'Owner');
      t.equal((await getBatch(fyo, dee.id))!.selfApproved, false, 'not own');
      await posts(t, dee.id, 'the other one can, and it posts');
      await second(false);
    });

    for (const who of ['Dee', 'Owner'])
      test(`${c.country}: ${what}: no second approver: ${who} approves`, async (t) => {
        const { session } = await closedByDee(t);
        const both = await ask(session, 'Owner');
        await say(both.id, who);
        const done = (await getBatch(fyo, both.id))!;
        t.equal(done.selfApproved, true, 'as their own work');
        t.ok(batchSignatureValid(TOKEN, done), 'signed');
        await posts(t, both.id, 'and it posts');
      });

    for (const approved of [false, true])
      test(`${c.country}: ${what}: ${
        approved ? 'approved' : 'waiting'
      } before the update`, async (t) => {
        const { session } = await closedByDee(t);
        const asked = await ask(session, 'Owner');
        // As v0.4.26 recorded it: one of the two.
        const [maker, other] =
          kind === 'even' ? ['Dee', 'Owner'] : ['Owner', 'Dee'];
        const { alsoMadeBy: _gone, ...till } = asked.till!;
        await fyo.db.update('AgentApprovalBatch', {
          name: asked.id,
          draftedBy: maker,
          till: JSON.stringify(till),
        } as Any);
        fyo.doc.removeFromCache('AgentApprovalBatch', asked.id);
        await second(true);
        if (approved) {
          await say(asked.id, other);
          const old = (await getBatch(fyo, asked.id))!;
          t.deepEqual(makers(old), [maker, undefined], 'its people stay');
          t.ok(batchSignatureValid(TOKEN, old), 'its signature too');
          await posts(t, asked.id, 'and it posts as approved');
          await second(false);
          return;
        }
        await refused(t, asked.id, maker);
        const sam = await ask(session, 'Sam');
        t.deepEqual(makers(sam), ['Dee', 'Sam'], 'asked again: who closed it');
        t.deepEqual(
          makers(await getBatch(fyo, asked.id)),
          [maker, undefined],
          'the old one is not rewritten'
        );
        const dee = await ask(session, 'Dee');
        await say(dee.id, 'Owner');
        await posts(t, dee.id, 'two people can finish it');
        await second(false);
      });
  }

  const askAs = async (session: string, closedBy: string) => {
    await closeSession(fyo, session, {
      ...body(),
      expectedDifference: String(-5 * c.k),
      idempotencyKey: key('close'),
      closedBy,
    });
    return (await getBatch(fyo, await batchNow(session)))!;
  };
  test(`${c.country}: asked again while the batch waits, and by the closer`, async (t) => {
    const { session, batch } = await twoMakers();
    const makers = (b: Any) => [b.draftedBy, b.till?.alsoMadeBy];
    const sam = await askAs(session, 'Sam');
    t.notEqual(sam.id, batch, 'a new batch, while the other one waited');
    t.deepEqual(makers(sam), ['Dee', 'Sam'], 'the closer and who asks now');
    const entryIn = async (b: string) =>
      (
        await raw('AgentApprovalBatchItem', {
          fields: ['referenceName'],
          filters: { batch: b, referenceType: 'JournalEntry' },
        })
      ).map((r: Any) => r.referenceName);
    t.equal((await entryIn(sam.id)).length, 1, 'with its closing entry');
    t.ok(
      await refusal(() => say(batch, 'Third')),
      "the older one can't be approved"
    );
    const dee = await askAs(session, 'Dee');
    t.deepEqual(makers(dee), ['Dee', undefined], 'the closer again: one maker');
    await second(true);
    await say(dee.id, 'Sam');
    await second(false);
    t.equal(
      (await getBatch(fyo, dee.id))!.selfApproved,
      false,
      'Sam may approve'
    );
    await posts(t, dee.id, 'and it posts');
  });

  test(`${c.country}: a batch before this one that isn't the drafter's`, async (t) => {
    const { session, batch } = await twoMakers();
    for (const draftedBy of [null, 'Zed']) {
      await fyo.db.update('AgentApprovalBatch', {
        name: batch,
        draftedBy,
      } as Any);
      fyo.doc.removeFromCache('AgentApprovalBatch', batch);
      const other = await refusal(() => askAs(session, 'Sam'));
      t.ok(
        /different people/.test(String(other?.message)),
        `${String(draftedBy)}: refused as before`
      );
    }
    const dee = await askAs(session, 'Dee');
    await say(dee.id, 'human-1');
    await posts(t, dee.id, 'the closer can ask, and it posts');
  });

  test(`${c.country}: someone else's one draft that isn't the closing entry`, async (t) => {
    const session = await open();
    const item = { item: 'Plain Cup', points: 0, due: 200 };
    const sale = await ring(session, item);
    await ring(session, item);
    // Zed asked for one of the sales first, outside the session: no route
    // does that, so a request of Zed's is pointed at it.
    const doc = fyo.doc.getNewDoc(SI, {
      party: 'Member',
      date: parseCalendarDate('2026-01-06'),
      items: [{ item: 'Plain Cup', quantity: 1, rate: fyo.pesa(100 * c.k) }],
    } as DocValueMap);
    await doc.sync();
    const zed = await requestBatchApproval(fyo, {
      documents: [{ schemaName: SI, name: String(doc.name) }],
      draftedBy: 'Zed',
      agentId: 'ui:Zed',
      reason: 'sold',
      key: key('ask'),
    });
    await say(zed.batch.id, 'human-1', 'reject');
    const sent = () => ({
      ...body(),
      expectedDifference: String(-5 * c.k),
    });
    cash -= 5;
    const { batch } = (await closeSession(fyo, session, sent())) as Any;
    await say(batch.id, 'human-1', 'reject');
    const point = (name: string) =>
      fyo.db.update('AgentApprovalBatchItem', {
        name: zed.items[0].id,
        referenceName: name,
      } as Any);
    await point(sale);
    const no = await refusal(() => closeSession(fyo, session, sent()));
    t.ok(
      /different people: .*Zed \(SalesInvoice/.test(String(no?.message)),
      `refused as before: ${String(no?.message)}`
    );
    t.equal(await batchNow(session), batch.id, 'nothing was asked for');
    await point(String(doc.name));
    await closeSession(fyo, session, sent());
    const next = await batchNow(session);
    await say(next, 'human-1');
    await posts(t, next, 'without it, it goes on');
  });

  test(`${c.country}: only the closing entry may be someone else's`, async (t) => {
    const invoice = async () => {
      const doc = fyo.doc.getNewDoc(SI, {
        party: 'Member',
        date: parseCalendarDate('2026-01-06'),
        items: [{ item: 'Plain Cup', quantity: 1, rate: fyo.pesa(100 * c.k) }],
      } as DocValueMap);
      await doc.sync();
      return { schemaName: SI, name: String(doc.name) };
    };
    const [a, b] = [await invoice(), await invoice()];
    const ask = (documents: Any[], draftedBy: string) =>
      requestBatchApproval(fyo, {
        documents,
        draftedBy,
        agentId: `ui:${draftedBy}`,
        reason: 'sold',
        key: key('ask'),
      });
    await say((await ask([a], 'Dee')).batch.id, 'human-1', 'reject');
    const mixed = await refusal(() => ask([a, b], 'Owner'));
    t.ok(/different people/.test(String(mixed?.message)), 'refused as before');
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
