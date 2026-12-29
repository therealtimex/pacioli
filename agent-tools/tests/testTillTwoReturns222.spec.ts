/**
 * Issue 222: two returns of one sale in one till session. The second, which
 * takes back what is left, was worked out as a part return when it was
 * recorded (the first was still a draft), and then as the last one when the
 * session posted: the session stopped, "posts differently than approved",
 * with the cash for both already paid out.
 *
 * Each test runs in a synthetic Vietnam company (VND, VAT 10%) and a
 * synthetic United States one (USD, a 9% tax); all names and figures are made
 * up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import type tape from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { toCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { tillSessionView } from '../till/tillViews';
import { accountName, setupVnTestFyo } from './vnFixture';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-till-two-returns-222';
type Any = any;
let seq = 0;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const CUSTOMER = 'Khách Hai Lần';
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};

const vn: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: new Date().getFullYear() });
let us: Fyo | null = null;

/** The company the tests run in now, and its own figures. */
let fyo: Fyo = vn;
const C = {
  rate: 99999,
  tax: 'VAT-10-OUT',
  denomination: '500000',
  /** The smallest unit, for a count of an exact amount. */
  unit: 1,
  cashAccount: '',
  amountOff: 30001,
};
/** The opening count: one note. */
const opening = () => Number(C.denomination);
/** Money as the server writes it, and the same as a pattern. */
const fmt = (n: number) => n.toFixed(2);
const re = (n: number) => fmt(n).replace('.', '\\.');
const cents = (n: number) => Math.round(n * 100) / 100 || 0;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `till-two-returns-${tool}-${++seq}`,
      agentId: 'till-agent',
      reason: 'till returns test',
      ...input,
    })
  ).result as Any;
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const key = () => `till-two-returns-key-${++seq}-abcdefgh`;
const approvals = (
  id: string,
  action: 'decide' | 'post',
  body: Record<string, unknown>
) =>
  handleApprovalsRequest(
    { method: 'POST', id, action, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

async function postAgent(docs: Doc[]) {
  const req = await write('request_batch_approval', {
    documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

async function open() {
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: C.denomination, count: 1 }],
  });
  if (opened.status !== 200) throw new Error(JSON.stringify(opened.payload));
  return opened.payload.session.name as string;
}

/** Closes, approves and posts `session`; what each step answered. */
/**
 * The cash counted at a close: the opening note by default, or `amount`
 * exactly, in the smallest unit.
 */
const counted = (amount?: number) =>
  amount === undefined
    ? [{ denomination: C.denomination, count: 1 }]
    : [{ denomination: String(C.unit), count: Math.round(amount / C.unit) }];

async function closeAndPost(session: string, amount?: number) {
  const closed = await till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: counted(amount),
    closedBy: 'Mai',
  });
  if (closed.status !== 200) return { step: 'close', ...closed };
  const batch = closed.payload.batch.id as string;
  const decided = await approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
  if (decided.status !== 200) return { step: 'decide', ...decided };
  const posted = await approvals(batch, 'post', { postedBy: 'Mai' });
  const stopped =
    posted.status !== 200 ||
    /"complete"\s*:\s*false/.test(JSON.stringify(posted.payload));
  return { step: stopped ? 'post' : 'done', ...posted };
}

async function setupVietnam() {
  fyo = vn;
  Object.assign(C, {
    rate: 99999,
    tax: 'VAT-10-OUT',
    denomination: '500000',
    unit: 1,
    cashAccount: accountName('1111'),
    amountOff: 30001,
  });
  for (const [name, account] of [
    ['Hai A', '5111'],
    ['Hai B', '5112'],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(C.rate),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: accountName(account),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  } as Any);
}

async function setupUnitedStates() {
  us = getTestFyo({ postingGate: approvalsPostingGate });
  fyo = us;
  const year = new Date().getFullYear();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Twice Back Tea Co (synthetic)',
      fiscalYearStart: `${year}-01-01`,
    }),
    fyo
  );
  const leaves = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((a) => a.name as string);
  const income = await leaves('Income');
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Test 9',
      details: [{ account: (await leaves('Liability'))[0], rate: 9 }],
    })
    .sync();
  Object.assign(C, {
    rate: 10.01,
    tax: 'Test 9',
    denomination: '100',
    unit: 0.01,
    cashAccount: 'Cash',
    amountOff: 3.01,
  });
  for (const [i, name] of ['Hai A', 'Hai B'].entries())
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(C.rate),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: income[i],
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({
    enableDiscounting: true,
    discountAccount: (await leaves('Expense'))[0],
  } as Any);
}

/** A paid sale: `lines` of [item, quantity, line discount %], and `terms`. */
async function sell(
  lines: [string, number, number][],
  terms: Record<string, unknown> = {}
) {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
    ...terms,
  }) as Any;
  for (const [item, quantity, itemDiscountPercent] of lines)
    await sale.append('items', {
      item,
      quantity,
      rate: fyo.pesa(C.rate),
      tax: C.tax,
      itemDiscountPercent,
    });
  await sale.sync();
  const pay = fyo.doc.getNewDoc('Payment', {
    party: CUSTOMER,
    date: daysAgo(4),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: sale.account,
    paymentAccount: C.cashAccount,
    amount: sale.grandTotal,
  }) as Any;
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: sale.name,
    amount: sale.grandTotal,
  });
  await pay.sync();
  await postAgent([sale, pay]);
  return sale;
}

/** Records a return of `lines` [item, quantity]; the note and cash paid. */
async function giveBack(
  session: string,
  sale: string,
  lines: [string, number][]
) {
  const ret = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines: lines.map(([item, quantity]) => ({ item, quantity })),
    refundMethod: 'Cash',
  });
  if (ret.status !== 200) throw new Error(JSON.stringify(ret.payload));
  return ret.payload.sale.invoice as string;
}

/** A note's grand total, the cash paid for it, and whether both posted. */
async function read(note: string) {
  const [doc] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['grandTotal', 'submitted'],
    filters: { name: note },
  })) as Any[];
  const paid = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceName: note },
  })) as Any[];
  const pays = (await fyo.db.getAllRaw('Payment', {
    fields: ['amount', 'submitted'],
    filters: { name: ['in', paid.map((p) => p.parent as string)] },
  })) as Any[];
  return {
    total: cents(Math.abs(Number(doc.grandTotal))),
    cash: cents(pays.reduce((s, p) => s + Number(p.amount), 0)),
    posted: !!doc.submitted && pays.every((p) => !!p.submitted),
  };
}

/** What `account` still holds for the sale's party. */
async function open131(sale: Any) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { account: sale.account, party: CUSTOMER, reverted: false },
  })) as Any[];
  return cents(
    rows.reduce((s, r) => s + Number(r.debit ?? 0) - Number(r.credit ?? 0), 0)
  );
}

const cases = (): {
  name: string;
  lines: [string, number, number][];
  terms?: Record<string, unknown>;
  /** Returned first, each in a session of its own, posted. */
  earlier?: [string, number][][];
  returns: [string, number][][];
}[] => [
  {
    // Issue 227: each half rounds 15% up; the second takes what is left.
    name: '4 sold at 15% off, 2 at full price; 2 back, 2 more, then the 2 at full price',
    lines: [
      ['Hai A', 4, 15],
      ['Hai B', 2, 0],
    ],
    returns: [[['Hai A', 2]], [['Hai A', 2]], [['Hai B', 2]]],
  },
  {
    name: '2 sold, 50% off the line; 1 back, then the other',
    lines: [['Hai A', 2, 50]],
    returns: [[['Hai A', 1]], [['Hai A', 1]]],
  },
  {
    name: '4 sold, 50% off; 1, 1, then the 2 left',
    lines: [['Hai A', 4, 50]],
    returns: [[['Hai A', 1]], [['Hai A', 1]], [['Hai A', 2]]],
  },
  {
    name: 'an amount off the whole sale before tax; part, then the rest',
    lines: [
      ['Hai A', 3, 0],
      ['Hai B', 1, 50],
    ],
    terms: { setDiscountAmount: true, discountAmount: fyo.pesa(C.amountOff) },
    returns: [
      [['Hai A', 1]],
      [
        ['Hai A', 2],
        ['Hai B', 1],
      ],
    ],
  },
  {
    name: 'an amount off the whole sale; one back in a session before, then part and the rest in one',
    lines: [
      ['Hai A', 3, 0],
      ['Hai B', 1, 50],
    ],
    terms: { setDiscountAmount: true, discountAmount: fyo.pesa(C.amountOff) },
    earlier: [[['Hai A', 1]]],
    returns: [[['Hai B', 1]], [['Hai A', 2]]],
  },
  {
    name: '30% off the line; one back in a session before, then one and the last of the same line in one',
    lines: [['Hai A', 3, 30]],
    earlier: [[['Hai A', 1]]],
    returns: [[['Hai A', 1]], [['Hai A', 1]]],
  },
  {
    name: 'a percentage off the whole sale after tax; three returns',
    lines: [
      ['Hai A', 3, 0],
      ['Hai B', 2, 50],
    ],
    terms: { discountPercent: 7, discountAfterTax: true },
    returns: [
      [['Hai A', 1]],
      [['Hai B', 1]],
      [
        ['Hai A', 2],
        ['Hai B', 1],
      ],
    ],
  },
];

async function severalReturns(t: tape.Test) {
  for (const c of cases()) {
    const sale = await sell(c.lines, c.terms);
    let before = 0;
    for (const lines of c.earlier ?? []) {
      const own = await open();
      const note = await giveBack(own, sale.name, lines);
      t.equal((await closeAndPost(own)).step, 'done', `${c.name}: one before`);
      before = cents(before + (await read(note)).cash);
    }
    const session = await open();
    const notes: string[] = [];
    const paid: number[] = [];
    for (const lines of c.returns) {
      const note = await giveBack(session, sale.name, lines);
      notes.push(note);
      // The returns are counted by name: those posted, and those that wait.
      const held = (await fyo.doc.getDoc('SalesInvoice', note)) as Invoice;
      const original = (await fyo.doc.getDoc(
        'SalesInvoice',
        sale.name
      )) as Invoice;
      const count = (c.earlier?.length ?? 0) + notes.length;
      t.equal(
        (await held.returnRounding(original)).store,
        held.minorUnit.mul(original.items!.length * count).store,
        `${c.name}: rounding of ${count} returns`
      );
      t.equal(
        (await original.getSubmittedReturns(held)).length + 1,
        count,
        `${c.name}: as many as are read`
      );
      paid.push((await read(note)).cash);
    }
    const out = await closeAndPost(session);
    t.equal(
      out.step,
      'done',
      `${c.name}: the session posts${
        out.step === 'done'
          ? ''
          : ` (${JSON.stringify(out.payload).slice(0, 600)})`
      }`
    );
    const after = await Promise.all(notes.map(read));
    t.deepEqual(
      after.map((r) => [r.total, r.cash, r.posted]),
      paid.map((p) => [p, p, true]),
      `${c.name}: each return posted at what was paid (${paid.join(', ')})`
    );
    t.equal(
      cents(paid.reduce((a, b) => a + b, before)),
      cents(Number(sale.grandTotal.float)),
      `${c.name}: all paid back is what was paid`
    );
    t.equal(await open131(sale), 0, `${c.name}: the customer's account at 0`);
  }
}

/**
 * Runs `work` as the till did before issue 222: a return didn't count its
 * session's earlier returns of the sale.
 */
async function asBefore<T>(work: () => Promise<T>): Promise<T> {
  const own = Invoice.prototype.pendingTillReturnsBefore;
  Invoice.prototype.pendingTillReturnsBefore = async () => [];
  try {
    return await approvedEarlier(work);
  } finally {
    Invoice.prototype.pendingTillReturnsBefore = own;
  }
}

const closeOnly = (session: string, amount?: number) =>
  till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: counted(amount),
    closedBy: 'Mai',
  });
const approve = (batch: string) =>
  approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
const post = (batch: string) => approvals(batch, 'post', { postedBy: 'Mai' });
const discard = (session: string, invoice: string) =>
  till([session, 'sales', invoice, 'discard'], {
    idempotencyKey: key(),
    discardedBy: 'Mai',
    reason: 'stuck since before issue 222',
  });
const held = async (session: string) =>
  (
    ((await tillSessionView(fyo, session)) as Any).session.heldPointsReturns ??
    []
  ).map((h: Any) => [
    h.invoice,
    h.step,
    h.canDiscard,
    Number(h.paidBack),
    Number(h.stale?.now ?? NaN),
  ]);

async function stuckSession(t: tape.Test) {
  const sale = await sell([['Hai A', 2, 50]]);
  const session = await open();
  const first = await giveBack(session, sale.name, [['Hai A', 1]]);
  let second = '';
  let batch = '';
  let drawer = 0;
  await asBefore(async () => {
    second = await giveBack(session, sale.name, [['Hai A', 1]]);
    // What is in the drawer: the opening, less both paid back.
    drawer = cents(opening() - 2 * (await read(first)).cash);
    batch = (await closeOnly(session, drawer)).payload.batch.id;
    t.equal((await approve(batch)).status, 200, 'approved as it was');
  });
  const part = (await read(first)).cash;
  const now = cents(Number(sale.grandTotal.float) - part);
  t.deepEqual(
    [(await read(second)).cash, now === part],
    [part, false],
    `both paid back as part returns, ${part}; the second is the last: ${now}`
  );
  t.deepEqual(
    await held(session),
    [[second, 'post', false, part, now]],
    `the session shows the second: paid ${part}, it now gives back ${now}`
  );
  t.equal(
    (await discard(session, second)).status,
    409,
    'not tried yet: locked'
  );

  const stopped = (await post(batch)).payload.result;
  t.equal(stopped.stoppedAt?.name, second, 'posting stops at the second');
  const gone = await discard(session, second);
  t.equal(
    gone.status,
    200,
    `then it can be discarded (${JSON.stringify(gone.payload).slice(0, 300)})`
  );
  t.match(
    String(gone.payload.sale?.message ?? ''),
    new RegExp(
      `${re(part)} was paid back in cash .*gives back ${re(now)}\\. ${
        now > part
          ? `The customer already has the ${re(part)}: hand over only ${re(
              cents(now - part)
            )}\\.`
          : `Hand over nothing`
      }`
    ),
    'the discard says what the new return gives back, and what to hand over'
  );
  const again = await closeOnly(session, drawer);
  t.equal(
    again.status,
    200,
    `closed again (${JSON.stringify(again.payload).slice(0, 300)})`
  );
  t.equal((await approve(again.payload.batch.id)).status, 200, 'approved');
  const done = (await post(again.payload.batch.id)).payload.result;
  t.equal(done.complete, true, 'and it posts to the end');
  t.deepEqual(
    [(await read(first)).posted, (await read(first)).total],
    [true, part],
    'the first posted as paid'
  );

  const diffOf = async (name: string) =>
    cents(
      Number(((await tillSessionView(fyo, name)) as Any).session.difference)
    );
  t.equal(
    await diffOf(session),
    -part,
    `its count, as it was, is short by the ${part} paid back for the discarded return`
  );
  const next = await open();
  const madeAgain = await giveBack(next, sale.name, [['Hai A', 1]]);
  t.equal((await read(madeAgain)).cash, now, `made again: ${now}`);
  // Only the difference was handed over: the customer had the rest.
  const handed = Math.max(cents(now - part), 0);
  t.equal(
    (await closeAndPost(next, opening() - handed)).step,
    'done',
    `the next session posts, counted with ${handed} handed over`
  );
  t.equal(
    await diffOf(next),
    Math.min(part, now),
    `and the next count is over by ${Math.min(part, now)}, handed over before`
  );
  t.equal(await open131(sale), 0, "the customer's account at 0");
}

async function earlierDiscarded(t: tape.Test) {
  for (const [sold, gone] of [
    [2, 0],
    [3, 1],
  ] as [number, number][]) {
    const sale = await sell([['Hai A', sold, 50]]);
    const session = await open();
    const notes: string[] = [];
    for (let i = 0; i < sold; i++)
      notes.push(await giveBack(session, sale.name, [['Hai A', 1]]));
    const last = notes[notes.length - 1];
    const paidLast = (await read(last)).cash;
    const now = (await read(notes[gone])).cash;
    const diff = cents(now - paidLast);
    t.notEqual(
      diff,
      0,
      `${sold} sold: the last paid ${paidLast}, a part ${now}`
    );
    const out = await discard(session, notes[gone]);
    t.equal(out.status, 200, `${sold} sold: return ${gone + 1} discarded`);
    const handed = (r: Any) =>
      cents(Number(r.handOver ?? 0) - Number(r.short ?? 0));
    t.deepEqual(
      (out.payload.sale?.laterReturns ?? []).map((r: Any) => [
        r.invoice,
        Number(r.paid),
        Number(r.now),
        handed(r),
      ]),
      [[last, paidLast, now, diff]],
      `${sold} sold: the discard names the last one, paid ${paidLast}, now ${now}`
    );
    t.match(
      String(out.payload.sale?.message ?? ''),
      new RegExp(
        diff > 0
          ? `so hand over only ${re(diff)}\\.`
          : `hand over nothing: the customer already has ${re(-diff)} more`
      ),
      `${sold} sold: and says what cash changes hands`
    );
    const view = ((await tillSessionView(fyo, session)) as Any).session;
    t.deepEqual(
      (view.changedReturns ?? []).map((r: Any) => [r.invoice, handed(r)]),
      [[last, diff]],
      `${sold} sold: the session page shows it`
    );
    const refused = await closeOnly(session);
    t.deepEqual(
      [
        refused.status,
        refused.payload.code,
        handed(refused.payload.details ?? {}),
      ],
      [409, 'DRAFT_TOTAL_CHANGED', diff],
      `${sold} sold: the close refuses it, never posting the old figure`
    );
    t.match(
      String(refused.payload.error),
      diff > 0
        ? /Recorded again, it gives back .*so hand over only/
        : /Recorded again, it gives back .*hand over nothing/,
      `${sold} sold: and says what cash changes hands`
    );
    t.equal((await discard(session, last)).status, 200, 'discarded');
    const again = await giveBack(session, sale.name, [['Hai A', 1]]);
    t.equal((await read(again)).cash, now, `recorded again: ${now}`);
    const view2 = ((await tillSessionView(fyo, session)) as Any).session;
    t.equal(view2.changedReturns, undefined, 'nothing is shown any more');
    t.equal((await closeAndPost(session)).step, 'done', 'the session posts');
    t.equal(await open131(sale), 0, "the customer's account at 0");
  }
}

async function outsideReturn(t: tape.Test) {
  const sale = await sell([['Hai A', 2, 50]]);
  const session = await open();
  const atTill = await giveBack(session, sale.name, [['Hai A', 1]]);
  const outside = withReturnReason(
    (await (
      (await fyo.doc.getDoc('SalesInvoice', sale.name)) as Invoice
    ).getReturnDoc()) as Doc
  ) as Any;
  await outside.items[0].set('quantity', -1);
  await outside.sync();
  const refused = await postAgent([outside]).catch((e: Any) => e);
  t.match(
    String(refused?.message ?? refused),
    new RegExp(
      `${sale.name} has a return waiting in till session ${session}, ${atTill}, which the till has already paid back\\. Post that session first`
    ),
    'refused while the session holds its return, and says why'
  );
  t.equal((await closeAndPost(session)).step, 'done', 'the session posts');
  const part = (await read(atTill)).cash;
  const rest = cents(Number(sale.grandTotal.float) - part);
  t.deepEqual(
    [(await read(atTill)).total, (await read(atTill)).posted],
    [part, true],
    'its return as paid'
  );
  const fresh = (await fyo.doc.getDoc('SalesInvoice', outside.name, {
    skipDocumentCache: true,
  })) as Any;
  await fresh.runFormulas();
  await fresh.sync();
  await postAgent([fresh]);
  t.equal(
    (await read(outside.name)).total,
    rest,
    `then the other posts, the last: ${rest}`
  );
  t.equal(
    await open131(sale),
    -rest,
    `the customer is owed the ${rest} of that credit note, as any is`
  );
}

/**
 * Two sessions each hold a return of one sale (two tills; the second session
 * is made here as a row, as another till's would be). Only the one recorded
 * first can post: the other waits for it, and nothing waits for ever.
 */
async function otherSession(t: tape.Test) {
  const sale = await sell([['Hai A', 2, 50]]);
  const session = await open();
  const first = await giveBack(session, sale.name, [['Hai A', 1]]);
  const other = fyo.doc.getNewDoc('TillSession', {
    cashier: 'Lan',
    status: 'open',
    cashAccount: C.cashAccount,
    openedAt: new Date(),
  });
  await other.sync();
  const later = withReturnReason(
    (await (
      (await fyo.doc.getDoc('SalesInvoice', sale.name)) as Invoice
    ).getReturnDoc()) as Doc
  ) as Any;
  await later.items[0].set('quantity', -1);
  await later.set('tillSession', other.name);
  await later.sync();
  // Only its own session's batch posts it, so the core's check is asked here.
  const why = async () =>
    String(
      await (later as Invoice)
        .validateNoTillReturnWaiting()
        .then(() => '')
        .catch((e: Any) => e.message)
    );
  t.match(
    await why(),
    new RegExp(`has a return waiting in till session ${session}, ${first}`),
    "the other session's later return waits for the first"
  );
  t.equal(
    (await closeAndPost(session)).step,
    'done',
    'the first session posts, though the other holds a return of the sale'
  );
  t.equal(await why(), '', 'then the later one may post');
  // The second session is a bare row (one till here): set it aside, so the
  // till may open again.
  await later.delete();
  await other.delete();
}

/**
 * The verifier's S3-1: the series grows a digit between two returns of one
 * sale in one session (…-9999, then …-10000). Ordered as text, the second
 * came first, so once named it no longer counted the first, and the close
 * refused it again each time it was recorded again. Ordered by number, the
 * session posts.
 */
async function seriesRolls(t: tape.Test) {
  const sale = await sell([['Hai A', 2, 50]]);
  const series = (await fyo.doc.getDoc(
    'NumberSeries',
    sale.numberSeries as string
  )) as Any;
  await series.setAndSync('current', 9998);
  const session = await open();
  const first = await giveBack(session, sale.name, [['Hai A', 1]]);
  const second = await giveBack(session, sale.name, [['Hai A', 1]]);
  t.deepEqual(
    [first.slice(-5), second.slice(-5)],
    ['-9999', '10000'],
    `the two returns straddle the extra digit (${first}, ${second})`
  );
  const paid = [(await read(first)).cash, (await read(second)).cash];
  const out = await closeAndPost(session);
  t.equal(
    out.step,
    'done',
    `the session posts${
      out.step === 'done'
        ? ''
        : ` (${JSON.stringify(out.payload).slice(0, 600)})`
    }`
  );
  t.deepEqual(
    (await Promise.all([first, second].map(read))).map((r) => [
      r.total,
      r.cash,
      r.posted,
    ]),
    paid.map((p) => [p, p, true]),
    `each posted at what was paid (${paid.join(', ')})`
  );
  t.equal(
    cents(paid[0] + paid[1]),
    cents(Number(sale.grandTotal.float)),
    'together they give back the sale'
  );
}

/**
 * Issue 254: a session's discounted return, the discount account removed.
 * Its close asked for a batch that signed the discount as rounding.
 */
async function discountAccountRemoved(t: tape.Test) {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  const account = settings.discountAccount;
  const needsOne = fyo !== vn;
  const sale = await sell([['Hai A', 2, 10]]);
  const session = await open();
  await giveBack(session, sale.name, [['Hai A', 1]]);
  const paid = (await read((await notesOf(sale.name))[0])).cash;
  const close = () =>
    till([session, 'close'], {
      idempotencyKey: key(),
      closingCount: counted(cents(opening() - paid)),
      closedBy: 'Mai',
    });
  const detail = async (batch: string) =>
    (await handleApprovalsRequest(
      { method: 'GET', id: batch, query: { items: '1' }, headers: auth } as Any,
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  await settings.setAndSync({ discountAccount: null } as Any);
  if (needsOne) {
    const refused = await close();
    t.notEqual(refused.status, 200, 'the close asks for no approval');
    t.match(JSON.stringify(refused.payload), /Discount Account is not set/);
  }
  await settings.setAndSync({ discountAccount: account } as Any);
  const closed = await close();
  t.equal(closed.status, 200, JSON.stringify(closed.payload).slice(0, 300));
  const batch = closed.payload.batch.id as string;

  await settings.setAndSync({ discountAccount: null } as Any);
  const shown = await detail(batch);
  t.equal(shown.status, 200, 'its batch opens');
  t.deepEqual(
    (shown.payload.batch.cantPost ?? []).map((c: Any) => c.code),
    needsOne ? ['DISCOUNT_ACCOUNT_MISSING'] : [],
    needsOne ? 'and says why it can’t post' : 'Vietnam needs no account'
  );
  t.ok(await tillSessionView(fyo, session), 'the session’s page opens');
  const approve = () =>
    approvals(batch, 'decide', {
      decision: 'approve',
      approverId: 'Mai',
      approverKind: 'human',
      reason: 'counted',
    });
  if (needsOne) t.notEqual((await approve()).status, 200, 'not approved');
  await settings.setAndSync({ discountAccount: account } as Any);
  t.equal((await approve()).status, 200, 'approved with the account set');
  const posted = await approvals(batch, 'post', { postedBy: 'Mai' });
  t.equal(posted.status, 200, 'and posted');
  t.notOk(/"complete"\s*:\s*false/.test(JSON.stringify(posted.payload)));
}

const notesOf = async (sale: string) =>
  (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { returnAgainst: sale },
    })) as Any[]
  ).map((r) => r.name as string);

/** Two goods in stock, 10 of each; their names. */
async function stocked() {
  const [like] = (await fyo.db.getAllRaw('Item', {
    fields: ['incomeAccount'],
    filters: { name: 'Hai A' },
  })) as Any[];
  const [{ name: location }] = (await fyo.db.getAllRaw('Location', {
    fields: ['name'],
    limit: 1,
  })) as Any[];
  const names = ['Kho A', 'Kho B'];
  const receipt = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: CUSTOMER,
    date: daysAgo(5),
  }) as Any;
  for (const name of names) {
    await fyo.doc
      .getNewDoc('Item', {
        ...{ name, rate: fyo.pesa(C.rate), for: 'Both', trackItem: true },
        incomeAccount: like.incomeAccount,
      })
      .sync();
    await receipt.append('items', {
      ...{ item: name, location, quantity: 10, rate: fyo.pesa(C.rate / 3) },
    });
  }
  await receipt.sync();
  await postAgent([receipt]);
  return { names, location: location as string };
}

/** What the stock ledger has of `item`. */
const inStock = async (item: string) =>
  cents(
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity'],
        filters: { item },
      })) as Any[]
    ).reduce((sum, r) => sum + Number(r.quantity), 0)
  );

/**
 * Issue 456: 0.8 of a line back in two parts, both posted, leaves -1.1e-16 of
 * it. The next return of the sale ended in an error of the money type.
 */
async function byWeight(t: tape.Test) {
  const wholes = (await fyo.db.getAllRaw('UOM', {
    fields: ['name'],
    filters: { isWhole: true },
  })) as Any[];
  const setWhole = async (isWhole: boolean) => {
    for (const { name } of wholes)
      await (await fyo.doc.getDoc('UOM', name)).setAndSync({ isWhole });
  };
  await setWhole(false);
  const goods = await stocked();
  for (const [what, [a, b]] of [
    ['services', ['Hai A', 'Hai B']],
    ['goods', goods.names],
  ] as const) {
    const sale = await sell([
      [a, 0.8, 0],
      [b, 2, 0],
    ]);
    if (what === 'goods') {
      const shipment = fyo.doc.getNewDoc('Shipment', {
        party: CUSTOMER,
        date: daysAgo(4),
        backReference: sale.name,
      }) as Any;
      for (const [item, quantity] of [
        [a, 0.8],
        [b, 2],
      ] as const)
        await shipment.append('items', {
          ...{ item, quantity, location: goods.location },
          rate: fyo.pesa(C.rate),
        });
      await shipment.sync();
      await postAgent([shipment]);
    }
    // The two parts in one session, the other item in the next, in cash.
    for (const returns of [
      [
        [a, 0.1],
        [a, 0.7],
      ],
      [[b, 1]],
    ] as [string, number][][]) {
      const session = await open();
      let paid = 0;
      const notes: string[] = [];
      for (const line of returns) {
        const note = await giveBack(session, sale.name, [line]);
        notes.push(note);
        paid += (await read(note)).cash;
      }
      const said = `${what}, ${returns.map((r) => r[1]).join(' and ')} back`;
      const end = await closeAndPost(session, cents(opening() - paid));
      t.equal(end.step, 'done', `${said}: the session posts`);
      for (const note of notes) {
        const { total, cash, posted } = await read(note);
        t.ok(posted && total > 0 && total === cash, `${said}: paid in cash`);
      }
    }
    if (what === 'goods')
      t.deepEqual(
        [await inStock(a), await inStock(b)],
        [10, 9],
        'the goods are back in stock'
      );
    // The rest of the other item, by the agent.
    const before = await open131(sale);
    const { name } = await write('create_draft_credit_note', {
      ...{ invoiceType: 'SalesInvoice', invoice: sale.name },
      ...{ date: toCalendarDate(new Date()), returnReason: 'Sent back' },
      lines: [{ item: b, quantity: 1 }],
    });
    const note = (await fyo.doc.getDoc('SalesInvoice', name)) as Any;
    t.deepEqual(
      note.items.map((r: Any) => [r.item, r.quantity]),
      [[b, -1]],
      `${what}: one line, none of almost nothing`
    );
    await postAgent([note]);
    t.equal(
      cents((await open131(sale)) - before),
      0 - cents(Math.abs(note.grandTotal.float)),
      `${what}: the note is owed to the customer`
    );
  }
  await setWhole(true);
  t.end();
}

for (const [country, setup] of [
  ['Vietnam', setupVietnam],
  ['United States', setupUnitedStates],
] as const) {
  test(`${country}: two services, line discounts on`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setup();
    t.pass('ready');
  });
  test(
    `${country}: one session, several returns of one sale: it posts, each as paid`,
    severalReturns
  );
  test(
    `${country}: a session stuck before the fix: it says what to do and what cash changes hands, and it ends`,
    stuckSession
  );
  test(
    `${country}: an earlier return discarded: a later one that counted it is shown, refused at the close, and recorded again`,
    earlierDiscarded
  );
  test(
    `${country}: a return made outside the session for the same sale waits for the session`,
    outsideReturn
  );
  test(
    `${country}: two sessions with a return of one sale: the one recorded first posts first`,
    otherSession
  );
  test(
    `${country}: the series grows a digit between two returns of one session: it posts`,
    seriesRolls
  );
  test(
    `${country}: issue 254: the discount account removed before the close, and while its batch waits`,
    discountAccountRemoved
  );
  test(`${country}: issue 456: goods by weight, back in parts`, byWeight);
}

test('close', async (t) => {
  await closeTestFyo(vn, __filename);
  await us?.close();
  t.end();
});
