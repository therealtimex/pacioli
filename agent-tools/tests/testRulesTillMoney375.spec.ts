/**
 * Issue 375: a till session under the rules on payments. What the close
 * books for itself, the shortage or surplus, isn't a payment. Cash taken out
 * at the close is, wherever it goes. When nobody could approve the session
 * with it, Pacioli puts the cash-out into an entry of its own and asks for
 * the session without it (lead, reading-lead-code-1.md): at the first close,
 * for a session that waited at the update, and at any later request. One
 * such entry per session, walled as the closing entry is, named in the
 * signed header, and taken off at the next opening.
 *
 * All names and figures are made up (shared rule 9).
 */
import { approvalContent } from '../approvals';
import { postUiBatch } from '../approverPost';
import { describeBatch, getBatch } from '../batches';
import { postingOf } from '../postingPreview';
import { judge, rulesInForce } from '../ruleJudgement';
import {
  closeSession,
  openSession,
  recordSale,
  tillError,
} from '../till/tillWrites';
import { tillSessionView } from '../till/tillViews';
import { setRequireSecondApprover } from '../selfApproval';
import {
  expectedCashOfSessions,
  expectedPerMethod,
} from 'models/inventory/Point of Sale/tillSessionCore';
import type { Company } from './rulesCompany359';
import { refusal, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = { schemaName: 'SalesInvoice', action: 'submit' };
const PAID = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const RECEIVED = {
  schemaName: 'Payment',
  action: 'submit',
  paymentType: 'receive',
};
let seq = 0;
const key = () => ({ idempotencyKey: `till-money-375-${++seq}-abcdefgh` });

async function till(c: Company) {
  await c.fyo.doc
    .getDoc('Item', 'Service')
    .then((item) => item.setAndSync('rate', c.fyo.pesa(100)));
  const [{ name: location }] = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    till: 'Main till',
    customer: 'Buyer',
    location,
  });
}

/** A session of `hundreds` sold in cash, from `cash` hundreds in the drawer. */
async function session(c: Company, hundreds: number, cash: number) {
  const { fyo } = c;
  const opened = (await openSession(fyo, {
    ...key(),
    till: 'Main till',
    openedBy: 'Dee',
    openingCount: [{ denomination: '100', count: cash }],
  })) as Any;
  const id = String(opened.session.name ?? opened.session.id ?? opened.session);
  if (hundreds)
    await recordSale(fyo, id, {
      ...key(),
      draftedBy: 'Dee',
      customer: 'Buyer',
      lines: [{ item: 'Service', quantity: hundreds }],
      payments: [{ method: 'Cash', amount: String(hundreds * 100) }],
    });
  /** Counted `off` hundreds off; with so much cash taken out to an account. */
  const close = async (
    off: number,
    cashOut: { account: string; amount: string } | null,
    closedBy = 'Dee'
  ) =>
    (await closeSession(fyo, id, {
      ...key(),
      closingCount: [{ denomination: '100', count: cash + hundreds + off }],
      cashOut,
      closedBy,
      expectedDifference: String(off * 100),
    })) as Any;
  return { id, close };
}

const reasonOf = async (run: () => Promise<unknown>) => {
  const e = await refusal(run);
  return [e.code, e.details?.reason].filter(Boolean).join(' ');
};

withCompany('375: a shortage or surplus is not a payment', async (t, c) => {
  await till(c);
  await c.rules(rule(['owner'], '50', PAID), rule(['owner'], '50', RECEIVED));
  const inForce = (await rulesInForce(c.fyo))!;
  for (const off of [-1, 1]) {
    const { id, close } = await session(c, 6, 1);
    await close(off, null).catch(() => undefined);
    const [s] = (await c.fyo.db.getAllRaw('TillSession', {
      fields: ['closingEntry'],
      filters: { name: id },
    })) as Any[];
    const doc = await c.fyo.doc.getDoc('JournalEntry', s.closingEntry);
    const [j] = await judge(c.fyo, inForce, [
      {
        schemaName: 'JournalEntry',
        name: s.closingEntry,
        action: 'submit',
        content: approvalContent(doc, 'submit'),
        posting: () => postingOf(doc),
        asked: null,
      },
    ]);
    t.deepEqual(
      j.applies,
      [],
      `${off < 0 ? 'short' : 'over'} 100: the close’s own entry is no payment`
    );
    // Not by the entry's accounts: the same rows by hand are a payment.
    const byHand = await c.draftEntry(
      (
        await postingOf(doc)
      ).map((l) => [l.account, Number(l.debit), Number(l.credit)])
    );
    const { approval } = await c.request(byHand, 'JournalEntry');
    t.equal(approval.rulesApply?.length, 1, 'the same rows by hand count');
    await postSession(c, id);
  }
});

/** Approves a session's batch as the owner and posts it. */
async function postSession(c: Company, session: string) {
  const [s] = (await c.fyo.db.getAllRaw('TillSession', {
    fields: ['batch'],
    filters: { name: session },
  })) as Any[];
  await c.decideAll(s.batch);
  await postUiBatch(c.fyo, s.batch, 'Dee');
}

const headerOf = async (c: Company, batch: string) =>
  (await getBatch(c.fyo, batch))!.till as Any;
const entryRow = async (c: Company, name: string) =>
  (
    (await c.fyo.db.getAllRaw('JournalEntry', {
      fields: [
        'name',
        'submitted',
        'tillSession',
        'referenceNumber',
        'userRemark',
      ],
      filters: { name },
    })) as Any[]
  )[0] ?? null;
/** Sales need Lan, payments the owner: nobody is in both. */
const SPLIT = (c: Company) => [
  rule(['owner'], '1000', PAID),
  rule([c.lan], '500', SALE),
];

withCompany('375: cash taken out at the close is a payment', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  const bank = await c.leaf({ accountType: 'Bank' });
  await c.rules(...SPLIT(c));
  for (const [account, off, words] of [
    [payable, 0, 'to a supplier'],
    [bank, 0, 'to the bank'],
    [payable, -1, 'to a supplier, 100 short'],
  ] as const) {
    const { id, close } = await session(c, 6, 15);
    const out = await close(off, { account, amount: '1500' });
    const left = out.preview.cashOutLeft;
    t.deepEqual(
      [left?.account, left?.amount],
      [account, '1500.00'],
      `1,500 taken out ${words}: nobody could approve it with the rest, so it is an entry of its own`
    );
    t.ok(
      String(left?.message).includes(left?.entry),
      'and whoever closes is told, naming it'
    );
    const header = await headerOf(c, out.batch.id);
    t.deepEqual(
      [header.cashOutLeft?.entry, header.cashOutBefore],
      [left.entry, undefined],
      'the signed header names it'
    );
    const e = await entryRow(c, left.entry);
    t.deepEqual(
      [e?.submitted ? 1 : 0, e?.tillSession ?? null, e?.referenceNumber],
      [0, null, id],
      'a draft, not the session’s; its reference names the session'
    );
    t.equal(
      await reasonOf(() =>
        c.tool('discard_draft', {
          schemaName: 'JournalEntry',
          name: left.entry,
          reason: 'synthetic',
        })
      ),
      'CONFLICT TILL_SESSION_DOCUMENTS',
      'an agent can’t discard it'
    );
    t.deepEqual(
      (
        (await describeBatch(
          c.fyo,
          (await getBatch(c.fyo, out.batch.id))!
        )) as Any
      ).whoCanApprove,
      [{ id: c.lan, name: 'Lan' }],
      'Lan can approve the session without it'
    );
    const closing = (
      (await c.fyo.db.getAllRaw('TillSession', {
        fields: ['closingEntry'],
        filters: { name: id },
      })) as Any[]
    )[0]?.closingEntry;
    if (closing)
      t.equal(
        await reasonOf(() =>
          c.tool('discard_draft', {
            schemaName: 'JournalEntry',
            name: closing,
            reason: 'synthetic',
          })
        ),
        'CONFLICT TILL_SESSION_DOCUMENTS',
        'nor the closing entry, whose shortage is left out (no tool edits an entry)'
      );
    await c.decideAll(out.batch.id, c.lan);
    await postUiBatch(c.fyo, out.batch.id, 'Dee');
    const { approval } = await c.request(left.entry, 'JournalEntry');
    t.deepEqual(
      (approval.rulesApply ?? []).map((r: Any) => r.rule),
      ['R1'],
      'the cash-out asks for whoever the rule on payments names'
    );
    t.deepEqual(
      [
        (await tillSessionView(c.fyo, id)).session.cashOutLeft?.state,
        (await tillSessionView(c.fyo, id)).session.cashOutLeft?.noEntry,
      ],
      ['asked', undefined],
      'the session’s page says where it stands'
    );
    await c.decide(approval.id, 'owner', 'reject');
    t.deepEqual(
      [
        (await tillSessionView(c.fyo, id)).session.cashOutLeft?.state,
        (await tillSessionView(c.fyo, id)).session.cashOutLeft?.noEntry,
      ],
      ['rejected', true],
      'rejected by the owner: the page says this money has no entry'
    );
  }
});

withCompany(
  '375: the next session expects the drawer as it was left',
  async (t, c) => {
    await till(c);
    const bank = await c.leaf({ accountType: 'Bank' });
    await c.rules(...SPLIT(c));
    const first = await session(c, 6, 15);
    const out = await first.close(0, { account: bank, amount: '1500' });
    t.ok(out.preview.cashOutLeft?.entry, 'split');
    await c.decideAll(out.batch.id, c.lan);
    await postUiBatch(c.fyo, out.batch.id, 'Dee');
    // 2,100 counted, 1,500 taken out (still a draft): 600 is left.
    const next = await session(c, 1, 6);
    const [row] = (await c.fyo.db.getAllRaw('TillSession', {
      fields: ['expectedAtOpen', 'openingDifference'],
      filters: { name: next.id },
    })) as Any[];
    t.deepEqual(
      [
        c.fyo.pesa(row.expectedAtOpen).float,
        c.fyo.pesa(row.openingDifference).float,
      ],
      [600, 0],
      'expected 600, as counted: the cash-out left the drawer'
    );
  }
);

withCompany('375: a session that waited at the update', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  const asked = await session(c, 6, 15);
  const first = await asked.close(0, { account: payable, amount: '1500' });
  t.ok(first.batch?.id, 'asked for before the rules counted the cash-out');
  await c.rules(...SPLIT(c));
  t.equal(
    await reasonOf(() => asked.close(0, null)),
    'BUSINESS_RULE_VIOLATION CASH_OUT_RECORDED',
    'asked again without the cash-out: refused, as in 0.4.55'
  );
  t.equal(
    tillError(
      await refusal(() => asked.close(0, { account: payable, amount: '0' }))
    ).code,
    'INVALID_CASH_OUT',
    '0 is refused, as in 0.4.55'
  );
  const again = await asked.close(0, { account: payable, amount: '1500' });
  const left = (await headerOf(c, again.batch.id)).cashOutLeft;
  t.deepEqual(
    [left?.account, left?.amount],
    [payable, '1500.00'],
    'asked again with it: split by Pacioli'
  );
  const third = await asked.close(0, { account: payable, amount: '1500' });
  t.equal(
    (await headerOf(c, third.batch.id)).cashOutLeft?.entry,
    left.entry,
    'a third request finds the same entry: one per session'
  );
});

withCompany('375: another cash-out the second time', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  const bank = await c.leaf({ accountType: 'Bank' });
  await c.rules(...SPLIT(c));
  const asked = await session(c, 6, 15);
  const first = await asked.close(0, { account: bank, amount: '1500' });
  const was = first.preview.cashOutLeft.entry;
  const fixed = await asked.close(0, { account: payable, amount: '1200' });
  const header = await headerOf(c, fixed.batch.id);
  t.deepEqual(
    header.cashOutBefore?.map((b: Any) => [b.account, b.amount]),
    [[bank, '1500.00']],
    'corrected while nothing of it is approved: what was asked for before is signed'
  );
  const e = await entryRow(c, header.cashOutLeft.entry);
  t.ok(
    String(e?.userRemark).includes('Asked for before'),
    'and its entry’s approver reads it'
  );
  t.equal(await entryRow(c, was), null, 'the old draft is drafted again');
  const { approval } = await c.request(
    header.cashOutLeft.entry,
    'JournalEntry'
  );
  await c.decide(approval.id);
  t.equal(
    await reasonOf(() => asked.close(0, { account: bank, amount: '1500' })),
    'BUSINESS_RULE_VIOLATION CASH_OUT_RECORDED',
    'once its entry is approved, another one is refused'
  );
  const same = await asked.close(0, { account: payable, amount: '1200' });
  t.equal(
    (await headerOf(c, same.batch.id)).cashOutLeft?.entry,
    header.cashOutLeft.entry,
    'the same one: named, not made anew'
  );
});

withCompany(
  '375: rules that allow it again make it one entry',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(...SPLIT(c));
    const asked = await session(c, 6, 15);
    const first = await asked.close(0, { account: payable, amount: '1500' });
    const entry = first.preview.cashOutLeft.entry;
    await c.rules(rule(['owner'], '1000', PAID), rule(['owner'], '500', SALE));
    const again = await asked.close(0, { account: payable, amount: '1500' });
    const header = await headerOf(c, again.batch.id);
    t.deepEqual(
      [
        header.cashOutLeft,
        again.preview.section?.cashOut?.amount,
        await entryRow(c, entry),
      ],
      [undefined, '1500.00', null],
      'in the closing entry again, and the draft goes'
    );
    t.notOk(
      'cashOutLeft' in header || 'cashOutBefore' in header,
      'and the header has no such line'
    );
  }
);

withCompany('375: a cash-out somebody can approve stays in', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID), rule(['owner'], '500', SALE));
  const asked = await session(c, 6, 15);
  const out = await asked.close(0, { account: payable, amount: '1500' });
  t.deepEqual(
    [out.preview.cashOutLeft, out.preview.section?.cashOut?.amount],
    [undefined, '1500.00'],
    'not split'
  );
  t.equal(
    await reasonOf(() => asked.close(0, null)),
    'BUSINESS_RULE_VIOLATION CASH_OUT_RECORDED',
    'it can’t be left out'
  );
  const fixed = await asked.close(0, { account: payable, amount: '1000' });
  t.deepEqual(
    (await headerOf(c, fixed.batch.id)).cashOutBefore?.map(
      (b: Any) => b.amount
    ),
    ['1500.00'],
    'not split either, a correction is signed'
  );
});

withCompany('375: only a cash-out, which nobody can approve', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(
    rule(['owner'], '1000', PAID),
    rule([c.lan], '1', { schemaName: 'JournalEntry', action: 'submit' })
  );
  const asked = await session(c, 0, 15);
  t.equal(
    await reasonOf(() => asked.close(0, { account: payable, amount: '1500' })),
    'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE',
    'nothing else to post: refused as before, never closed unseen'
  );
});

withCompany(
  '375: posted in part, asked for again under rules that split',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    const asked = await session(c, 6, 15);
    const first = await asked.close(0, { account: payable, amount: '1500' });
    await c.decideAll(first.batch.id);
    const part = (await postUiBatch(c.fyo, first.batch.id, 'Dee', 1)) as Any;
    t.equal(part.result.posted, 1, 'the sale posted, the rest not yet');
    // What is left: the sale's receipt (Lan) and the cash-out (the owner).
    await c.rules(...SPLIT(c), rule([c.lan], '500', RECEIVED));
    const again = await asked
      .close(0, { account: payable, amount: '1500' })
      .catch((e: Any) => e);
    const header = again?.batch?.id ? await headerOf(c, again.batch.id) : null;
    const [s] = (await c.fyo.db.getAllRaw('TillSession', {
      fields: ['closingEntry'],
      filters: { name: asked.id },
    })) as Any[];
    const inClosing = s.closingEntry
      ? (
          (await c.fyo.db.getAllRaw('JournalEntryAccount', {
            fields: ['account'],
            filters: { parent: s.closingEntry, account: payable },
          })) as Any[]
        ).length
      : 0;
    const apart = header?.cashOutLeft?.entry ? 1 : 0;
    t.equal(apart, 1, 'split now');
    t.equal(
      inClosing + apart,
      1,
      `the cash-out is in one place: ${
        apart
          ? `its own entry ${header.cashOutLeft.entry}`
          : 'the closing entry'
      }${again instanceof Error ? ` (${String(again.message)})` : ''}`
    );
    t.equal(
      (
        await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['name'],
          filters: { account: payable },
        })
      ).length,
      0,
      'and nothing of it has posted'
    );
  }
);

withCompany('375: its entry asked for in a batch', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(...SPLIT(c));
  const asked = await session(c, 6, 15);
  const out = await asked.close(0, { account: payable, amount: '1500' });
  const entry = out.preview.cashOutLeft.entry as string;
  const state = async () =>
    ((await tillSessionView(c.fyo, asked.id)).session as Any).cashOutLeft;
  const ask = async () =>
    (
      await c.tool('request_batch_approval', {
        documents: [{ schemaName: 'JournalEntry', name: entry }],
      })
    ).batch.id as string;
  const approved = await ask();
  await c.decideAll(approved);
  t.deepEqual(
    [(await state())?.state, (await state())?.noEntry],
    ['approved', undefined],
    'approved in a batch: approved'
  );
  t.equal(
    await reasonOf(() => asked.close(0, { account: payable, amount: '1200' })),
    'BUSINESS_RULE_VIOLATION CASH_OUT_RECORDED',
    'and another cash-out is refused'
  );
});

// Verifier's verdict 1, S3-1: CASH_OUT_RECORDED's own advice, followed.
withCompany(
  '375: its entry posted and cancelled, then another amount',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(...SPLIT(c));
    const asked = await session(c, 6, 15);
    const out = await asked.close(0, { account: payable, amount: '1500' });
    const was = out.preview.cashOutLeft.entry as string;
    await c.decide((await c.request(was, 'JournalEntry')).approval.id);
    await c.post(was, 'JournalEntry');
    t.equal(
      await reasonOf(() =>
        asked.close(0, { account: payable, amount: '1200' })
      ),
      'BUSINESS_RULE_VIOLATION CASH_OUT_RECORDED',
      'posted: another amount is refused'
    );
    const cancel = await c.request(was, 'JournalEntry', { action: 'cancel' });
    await c.decide(cancel.approval.id);
    await c.tool('cancel_document', { schemaName: 'JournalEntry', name: was });
    const row = async (name: string) =>
      (await c.knex('JournalEntry').where({ name }))[0] as Any;
    t.equal(Number((await row(was))?.cancelled), 1, 'then cancelled');
    const fixed = await asked.close(0, { account: payable, amount: '1200' });
    const header = await headerOf(c, fixed.batch.id);
    t.ok(
      header.cashOutLeft?.entry && header.cashOutLeft.entry !== was,
      'asked again with another amount: accepted, a new entry'
    );
    const now = await row(header.cashOutLeft.entry);
    t.deepEqual(
      [Number(now?.submitted), Number(now?.cancelled)],
      [0, 0],
      'drafted, not posted'
    );
    t.deepEqual(
      header.cashOutBefore?.map((b: Any) => [b.account, b.amount]),
      [[payable, '1500.00']],
      'the cancelled one is in what was asked for before'
    );
  }
);

// Verifier's verdict 1: a rejected entry is still a draft, and is drafted again.
withCompany('375: its entry rejected, then another amount', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(...SPLIT(c));
  const asked = await session(c, 6, 15);
  const out = await asked.close(0, { account: payable, amount: '1500' });
  const was = out.preview.cashOutLeft.entry as string;
  await c.decide(
    (
      await c.request(was, 'JournalEntry')
    ).approval.id,
    'owner',
    'reject'
  );
  const fixed = await asked.close(0, { account: payable, amount: '1200' });
  const header = await headerOf(c, fixed.batch.id);
  t.equal(
    await entryRow(c, was),
    null,
    'the rejected draft is drafted again, not left beside the new one'
  );
  t.ok(header.cashOutLeft?.entry, 'and the session names its new entry');
  t.deepEqual(
    header.cashOutBefore?.map((b: Any) => b.amount),
    ['1500.00'],
    'the 1,500 signed'
  );
});

withCompany('375: its entry rejected in a batch', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(...SPLIT(c));
  const asked = await session(c, 6, 15);
  const out = await asked.close(0, { account: payable, amount: '1500' });
  const entry = out.preview.cashOutLeft.entry as string;
  const batch = (
    await c.tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: entry }],
    })
  ).batch.id as string;
  const view = async () =>
    ((await tillSessionView(c.fyo, asked.id)).session as Any).cashOutLeft;
  t.equal((await view())?.state, 'asked', 'asked for in a batch: asked');
  await c.decideAll(batch, 'owner', 'reject');
  t.deepEqual(
    [(await view())?.state, (await view())?.noEntry],
    ['rejected', true],
    'rejected there: the page says this money has no entry'
  );
});

const secondApprover = (c: Company, value: boolean) =>
  setRequireSecondApprover(c.fyo, {
    value,
    approverId: 'Owner',
    approverKind: 'human',
    reason: 'synthetic',
  });
/** Payments by Lan or Minh, sales by the owner: nobody is in both. */
const MAKERS = (c: Company) => [
  rule([c.lan, c.minh], '1000', PAID),
  rule(['owner'], '500', SALE),
];

withCompany(
  '375: whoever took the cash out can’t approve it alone',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(...MAKERS(c));
    await secondApprover(c, true);
    const asked = await session(c, 6, 15);
    const out = await asked.close(
      0,
      { account: payable, amount: '1500' },
      'Minh'
    );
    const entry = out.preview.cashOutLeft.entry as string;
    const alone = (await c.request(entry, 'JournalEntry')).approval.id;
    t.equal(
      await reasonOf(() => c.decide(alone, c.minh)),
      'SECOND_APPROVER_REQUIRED',
      'Minh closed it: Minh alone is refused'
    );
    const batch = (
      await c.tool('request_batch_approval', {
        documents: [{ schemaName: 'JournalEntry', name: entry }],
      })
    ).batch.id as string;
    t.equal(
      await reasonOf(() => c.decideAll(batch, c.minh)),
      'SECOND_APPROVER_REQUIRED',
      'in a batch too'
    );
    // Asked again by Lan: the first batch's makers still count.
    await asked.close(0, { account: payable, amount: '1500' }, 'Lan');
    t.equal(
      await reasonOf(() => c.decide(alone, c.minh)),
      'SECOND_APPROVER_REQUIRED',
      'asked again by Lan: Minh is still refused'
    );
  }
);

// Finding AO (v0.4.59): the page names only who can approve; whoever made
// it is said apart. Who may approve is decided as before (the cases above).
withCompany(
  'AO: who can approve leaves out whoever closed it, with a second approver',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(...MAKERS(c));
    await secondApprover(c, true);
    const asked = await session(c, 6, 15);
    const out = await asked.close(
      0,
      { account: payable, amount: '1500' },
      'Minh'
    );
    const entry = out.preview.cashOutLeft.entry as string;
    const id = (await c.request(entry, 'JournalEntry')).approval.id;
    const batch = (
      await c.tool('request_batch_approval', {
        documents: [{ schemaName: 'JournalEntry', name: entry }],
      })
    ).batch.id as string;
    const shown = async () => {
      const one = await c.view(id);
      const all = (await describeBatch(
        c.fyo,
        (await getBatch(c.fyo, batch))!
      )) as Any;
      return [
        [one.whoCanApprove, one.madeIt],
        [all.whoCanApprove, all.madeIt],
      ];
    };
    const minh = { id: c.minh, name: 'Minh' };
    const lan = { id: c.lan, name: 'Lan' };
    t.deepEqual(
      await shown(),
      [
        [[lan], [minh]],
        [[lan], [minh]],
      ],
      'Lan and Minh in the rule, Minh closed it: Lan can, Minh is said apart (one and a batch)'
    );
    await secondApprover(c, false);
    t.deepEqual(
      await shown(),
      [
        [[lan, minh], undefined],
        [[lan, minh], undefined],
      ],
      'without a second approver: both, as before'
    );
  }
);

withCompany('375: somebody else approves it', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(...MAKERS(c));
  await secondApprover(c, true);
  const asked = await session(c, 6, 15);
  const out = await asked.close(
    0,
    { account: payable, amount: '1500' },
    'Minh'
  );
  const entry = out.preview.cashOutLeft.entry as string;
  const id = (await c.request(entry, 'JournalEntry')).approval.id;
  await c.decide(id, c.lan);
  t.equal(
    (await c.view(id)).approval?.selfApproved ?? false,
    false,
    'Lan approves it'
  );
});

withCompany('375: the setting switched on before it posts', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(...MAKERS(c));
  const asked = await session(c, 6, 15);
  const out = await asked.close(
    0,
    { account: payable, amount: '1500' },
    'Minh'
  );
  const entry = out.preview.cashOutLeft.entry as string;
  const id = (await c.request(entry, 'JournalEntry')).approval.id;
  await c.decide(id, c.minh);
  const [row] = await c.knex('AgentApproval').where({ name: id });
  t.ok(
    Number(row.selfApproved),
    'off: approved by Minh, who made it, and so recorded'
  );
  await secondApprover(c, true);
  t.equal(
    await reasonOf(() => c.post(entry, 'JournalEntry')),
    'SECOND_APPROVER_REQUIRED',
    'on before posting: refused, as the session’s own batch is'
  );
});

withCompany(
  '375: an approved batch that can’t post may be corrected',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    const asked = await session(c, 6, 15);
    const first = await asked.close(0, { account: payable, amount: '1500' });
    await c.decideAll(first.batch.id);
    // Rules that the owner's approval doesn't meet: it can't post now.
    await c.rules(rule([c.lan], '500', SALE), rule([c.lan], '1000', PAID));
    const fixed = await asked.close(0, { account: payable, amount: '1300' });
    t.deepEqual(
      (await headerOf(c, fixed.batch.id)).cashOutBefore?.map(
        (b: Any) => b.amount
      ),
      ['1500.00'],
      'corrected to 1,300, the 1,500 signed'
    );
    // The rules changed back: the old batch still posts nothing.
    await c.rules(rule(['owner'], '500', SALE));
    const old = await postUiBatch(c.fyo, first.batch.id, 'Dee').catch(
      (e: Any) => e
    );
    t.ok(
      old instanceof Error || !(old as Any)?.result?.posted,
      `the old batch posts nothing: ${
        old instanceof Error ? (old as Any).code ?? old.message : 'posted 0'
      }`
    );
    t.equal(
      (
        await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['name'],
          filters: { account: payable },
        })
      ).length,
      0,
      'no cash-out posted'
    );
  }
);

withCompany(
  '375: a rejected entry of a posted session can go',
  async (t, c) => {
    await till(c);
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(...SPLIT(c));
    const asked = await session(c, 6, 15);
    const out = await asked.close(0, { account: payable, amount: '1500' });
    const entry = out.preview.cashOutLeft.entry as string;
    const { approval } = await c.request(entry, 'JournalEntry');
    await c.decide(approval.id, 'owner', 'reject');
    const discard = () =>
      c.tool('discard_draft', {
        schemaName: 'JournalEntry',
        name: entry,
        reason: 'synthetic',
      });
    t.equal(
      await reasonOf(discard),
      'CONFLICT TILL_SESSION_DOCUMENTS',
      'rejected, but the session hasn’t posted: it stays'
    );
    await c.decideAll(out.batch.id, c.lan);
    await postUiBatch(c.fyo, out.batch.id, 'Dee');
    const gone = (await discard()) as Any;
    t.deepEqual(
      [
        gone.cashOutLeft?.noEntry,
        /Tell the Human/.test(gone.cashOutLeft?.words ?? ''),
      ],
      [true, true],
      'the result says the cash now has no entry, and to tell the Human'
    );
    t.deepEqual(
      [
        ((await tillSessionView(c.fyo, asked.id)).session as Any).cashOutLeft
          ?.state,
        ((await tillSessionView(c.fyo, asked.id)).session as Any).cashOutLeft
          ?.noEntry,
      ],
      ['gone', true],
      'posted: discarded, and the page says this money has no entry'
    );
  }
);

/* rf1's verifier, verifier-breaks-1.md: the cheap ones of the second group */

withCompany('375: the wall is for its own entry only', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  const expense = await c.leaf({ rootType: 'Expense' });
  await c.rules(...SPLIT(c));
  const asked = await session(c, 6, 15);
  await asked.close(0, { account: payable, amount: '1500' });
  // Another entry that names the session in its reference.
  const other = await c.draftEntry([
    [expense, 10, 0],
    [payable, 0, 10, 'Seller'],
  ]);
  await c
    .knex('JournalEntry')
    .where({ name: other })
    .update({ referenceNumber: asked.id });
  await c.tool('discard_draft', {
    schemaName: 'JournalEntry',
    name: other,
    reason: 'synthetic',
  });
  t.equal(
    (await c.knex('JournalEntry').where({ name: other })).length,
    0,
    'not the cash-out’s entry: an agent may discard it'
  );
});

withCompany('375: only “nobody can approve” splits', async (t, c) => {
  await till(c);
  const payable = await c.leaf({ accountType: 'Payable' });
  // The owner can approve all of it: nothing to split for.
  await c.rules(rule(['owner'], '1000', PAID), rule(['owner'], '500', SALE));
  const asked = await session(c, 6, 15);
  // Another refusal, which only the entry with the cash-out meets.
  await c.knex.raw(
    "CREATE TRIGGER no_entry BEFORE INSERT ON AgentApprovalBatchItem WHEN NEW.referenceType = 'JournalEntry' BEGIN SELECT RAISE(ABORT, 'refused for the test'); END"
  );
  try {
    const e = await refusal(() =>
      asked.close(0, { account: payable, amount: '1500' })
    );
    t.notEqual(
      e.code,
      'accepted',
      `refused as it is, not split: ${String(e.message ?? e).slice(0, 60)}`
    );
  } finally {
    await c.knex.raw('DROP TRIGGER no_entry');
  }
  t.equal(
    (await c.knex('JournalEntry').where({ referenceNumber: asked.id })).length,
    0,
    'and no entry of its own is drafted'
  );
});

for (const asked of [true, false])
  withCompany(
    `375: an earlier close’s shortage isn’t paid out (${
      asked ? 'asked for' : 'posted before approvals'
    })`,
    async (t, c) => {
      await till(c);
      const cash = await c.leaf({ accountType: 'Cash' });
      const expense = await c.leaf({ rootType: 'Expense' });
      await c.rules({ ...rule(['owner'], '1000', PAID), together: 30 });
      const first = await session(c, 6, 15);
      await first.close(-1, null);
      await postSession(c, first.id);
      if (!asked) {
        const [s] = await c.knex('TillSession').where({ name: first.id });
        await c
          .knex('AgentApprovalBatchItem')
          .where({ batch: s.batch })
          .delete();
      }
      const name = await c.draftEntry([
        [expense, 950, 0],
        [cash, 0, 950],
      ]);
      // On the close's day: posted ones add up by their dates.
      const [s1] = await c.knex('TillSession').where({ name: first.id });
      const [closing] = await c
        .knex('JournalEntry')
        .where({ name: s1.closingEntry });
      await c
        .knex('JournalEntry')
        .where({ name })
        .update({ date: closing.date });
      const { approval } = await c.request(name, 'JournalEntry');
      t.deepEqual(
        approval.rulesApply ?? [],
        [],
        '950 from the cash: the 100 short at the close is no payment'
      );
    }
  );

withCompany(
  '375: the cash expected, one rule for one and for many',
  async (t, c) => {
    await till(c);
    const a = await session(c, 6, 15);
    await a.close(0, null);
    await postSession(c, a.id);
    const b = await session(c, 3, 21);
    // Beside the cash sale: one by another method, a refund, a cancelled one and
    // a draft, as copies of the sale's payment.
    const [paid] = await c.knex('Payment').where({ tillSession: a.id });
    const copy = (more: Any) =>
      c.knex('Payment').insert({
        ...paid,
        name: `${paid.name}-${++seq}`,
        ...more,
      });
    // A payment always has a method (the database holds it to one): here
    // another than cash, which isn't the drawer's.
    const [other] = await c
      .knex('PaymentMethod')
      .whereNot({ name: paid.paymentMethod });
    t.ok(other, `another method: ${other?.name}`);
    await copy({ paymentMethod: other.name, amount: '50' });
    await copy({ paymentType: 'Pay', amount: '70' });
    await copy({ cancelled: 1, amount: '900' });
    await copy({ submitted: 0, amount: '30' });
    const rows = await c
      .knex('TillSession')
      .whereIn('name', [a.id, b.id])
      .select('name', 'openingTotal');
    const many = await expectedCashOfSessions(c.fyo, rows);
    for (const id of [a.id, b.id]) {
      const [cash] = await expectedPerMethod(c.fyo, id);
      t.equal(
        many.get(id)?.float,
        cash.expected.float,
        `${id}: the same cash as the session's own reading`
      );
    }
    // The copies are no documents: gone before the books are checked.
    await c.knex('Payment').where('name', 'like', `${paid.name}-%`).delete();
  }
);
