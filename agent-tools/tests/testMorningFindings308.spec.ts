/**
 * Issue 308: each working morning, the control findings that are new.
 *
 * - What the owner is told: one message, at most one proposal, nothing when
 *   nothing is new.
 * - What is remembered: given out isn't told; an unconfirmed report comes
 *   again; what gets worse is told again.
 * - A proposal only for what the books prove: each condition broken alone gives
 *   a question.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { PDFDocument } from 'pdf-lib';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { QUESTION } from '../asking/questions';
import { decideBatch } from '../batches';
import { keyIdFor } from '../approvals';
import { paidTogether } from '../controls/morning';
import { changeWords, NOT_CHECKED, typed } from '../controls/morningWords';
import { invokeAgentTool, serialized } from '../invoke';
import { setSourcesDir } from '../sources/store';
import { OWNER_NOTICE } from '../ownerNotices';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return */
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-308-morning';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
// The mornings are days of one December; the company's day is UTC here.
const morning = (day: number, hour = '08') =>
  pinClock(`2026-12-${String(day).padStart(2, '0')}T${hour}:30:00Z`);
morning(1);

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown> = {}) =>
  read(tool, {
    idempotencyKey: `t308-${tool}-${++seq}`,
    agentId: 't308-agent',
    reason: '308 test',
    ...input,
  });
const take = (agentId = 't308-agent') =>
  write('take_new_findings', { agentId });
const told = (report: string) => write('confirm_owner_told', { report });
/** Take the day's report and confirm it, so that the next day starts clean. */
async function clear() {
  const r = await take();
  if (r.status === 'report') await told(r.report);
  return r;
}
/** As the owner's act writes it (head 2). */
const store = (tellOwner: string) =>
  fyo.db.update('SystemSettings', { tellOwner } as Any);
const choose = (what: string, language = 'en') =>
  store(JSON.stringify({ what, language }));
let numbers = 100;
const nextNumber = () => `B-${++numbers}`;
const bill = async (
  party: string,
  date: string,
  rate: string,
  supplierReference: string | null = null,
  extra: Record<string, unknown> = {}
): Promise<string> =>
  (
    await write('create_draft_purchase_invoice', {
      party,
      date,
      items: [{ item: 'MF Service', quantity: 1, rate, tax: null }],
      ...(supplierReference ? { supplierReference } : {}),
      ...extra,
    })
  ).name;
async function approve(schemaName: string, name: string, action?: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  await write('submit_document', { schemaName, name });
  return name;
}
const cancel = async (schemaName: string, name: string) => {
  await approve(schemaName, name, 'cancel');
  await write('cancel_document', { schemaName, name });
};
const discard = (name: string) =>
  write('discard_draft', { schemaName: PI, name });
/** Two bills with one number, the second entered a moment later. */
async function pair(party: string, date: string, rate: string, isPosted = 2) {
  const number = nextNumber();
  const a = await bill(party, date, rate, number);
  const b = await bill(party, date, rate, number);
  if (isPosted > 0) await post(PI, a);
  if (isPosted > 1) await post(PI, b);
  return [a, b, number];
}
const pay = async (
  party: string,
  date: string,
  amount: string,
  of?: string
) => {
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    date,
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: 'Creditors',
    amount: fyo.pesa(amount),
    ...(of
      ? {
          referenceType: PI,
          for: [
            {
              referenceType: PI,
              referenceName: of,
              amount: fyo.pesa(amount),
            },
          ],
        }
      : {}),
  });
  await doc.sync();
  return doc.name as string;
};
const payments = async (party: string) =>
  (
    (await fyo.db.getAllRaw('Payment', {
      fields: ['name'],
      filters: { party },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map((p) => p.name as string);
const rows = async () =>
  (await fyo.db.getAllRaw(OWNER_NOTICE, {
    fields: ['name', 'state', 'place', 'report', 'givenTo', 'rule'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
/** The state of every document, posting and approval, to see nothing moved. */
const books = async () =>
  JSON.stringify(
    await Promise.all(
      [
        PI,
        'Payment',
        'JournalEntry',
        'AccountingLedgerEntry',
        'AgentApproval',
        'ControlFindingAnswer',
      ].map((s) =>
        fyo.db.getAllRaw(s, {
          fields: ['name', 'modified'],
          orderBy: 'name',
          order: 'asc',
        })
      )
    )
  );

test('setup: a US company, its suppliers and a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Morning Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['MF One', 'MF Two', 'MF Three'])
    await write('create_party', { name, role: 'Supplier' });
  await write('create_item', {
    name: 'MF Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('off until the owner turns it on, and an unreadable choice is off', async (t) => {
  t.deepEqual(await take(), { status: 'off' }, 'never set');
  await store('{"what":"everything"}');
  t.deepEqual(await take(), { status: 'off' }, 'something else');
  await choose('paidTwice');
  t.deepEqual(await take(), { status: 'nothing' }, 'on: nothing is new');
  t.equal((await rows()).length, 0, 'and nothing was written');
});

test('a bill entered twice, one a draft: one message with the proposal to discard it', async (t) => {
  morning(2);
  const [a, b, number] = await pair('MF One', '2026-12-01', '120.00', 1);
  const before = await books();
  const r = await take();
  t.equal(r.status, 'report');
  t.equal(
    r.message,
    `MF One's bill ${number} of 1 Dec 2026, 120 USD, is entered twice: ${a} and the draft ${b}. Shall I discard the draft?\nSee all: Month end, Control findings.`
  );
  t.deepEqual(r.proposal, { action: 'discard', schemaName: PI, name: b });
  t.equal(r.findings, 1);
  t.equal(await books(), before, 'no document, posting or approval changed');
  t.deepEqual(
    (await rows()).map((x) => [x.state, x.place, x.givenTo]),
    [['given', 'first', 't308-agent']]
  );
  t.deepEqual(await take('another'), { status: 'alreadyGiven' }, 'two agents');
  t.deepEqual(await told(r.report), { report: r.report, confirmed: 1 });
  t.deepEqual(
    await told(r.report),
    { report: r.report, confirmed: 0, why: 'confirmedAlready' },
    'again'
  );
  t.deepEqual(
    await take(),
    { status: 'nothing', givenToday: r.report },
    'the same day: it was given, not that nothing is new'
  );
  morning(3);
  t.deepEqual(await take(), { status: 'nothing' }, 'the next morning');
  await discard(b);
});

test('a bill posted twice: the proposal to cancel the later one', async (t) => {
  morning(4);
  const [a, b, number] = await pair('MF One', '2026-12-03', '130.00');
  const r = await take();
  t.equal(
    r.message.split('\n')[0],
    `MF One's bill ${number} of 3 Dec 2026, 130 USD, is in the books twice: ${a} and ${b}. ${b} was entered later and has no payment or goods linked to it. Shall I ask for your approval to cancel it?`
  );
  t.deepEqual(r.proposal, { action: 'cancel', schemaName: PI, name: b });
  t.match(r.message, /Last report: 2 Dec 2026, 1 finding\./);
  t.equal(
    (
      await fyo.db.getAllRaw('AgentApproval', {
        filters: { referenceName: b, action: 'cancel' },
      })
    ).length,
    0,
    'nothing is requested'
  );
  await told(r.report);
  await cancel(PI, b);
});

test('two real bills of the same amount: a question, no proposal', async (t) => {
  morning(5);
  const a = await post(PI, await bill('MF Two', '2026-12-03', '200.00', 'T-1'));
  const b = await post(PI, await bill('MF Two', '2026-12-04', '200.00', 'T-2'));
  const r = await take();
  t.equal(
    r.message.split('\n')[0],
    `Two bills from MF Two have the same amount, 200 USD, and dates close together: ${a} and ${b}. Is this the same bill?`
  );
  t.equal(r.proposal, null);
  await told(r.report);
});

test('a report that nobody confirmed comes again the next morning, and says so', async (t) => {
  morning(7);
  const [, b] = await pair('MF One', '2026-12-06', '140.00', 1);
  const [, gone] = await pair('MF One', '2026-12-06', '141.00', 1);
  const r = await take();
  t.equal(r.findings, 2);
  morning(7, '17');
  t.deepEqual(await take('restarted'), { status: 'alreadyGiven' });
  morning(6);
  t.deepEqual(await take(), { status: 'alreadyGiven' }, 'the clock went back');
  morning(8);
  await discard(gone);
  const again = await take();
  t.equal(again.status, 'report');
  t.equal(again.findings, 1);
  t.notEqual(again.report, r.report);
  t.match(again.message, /You may have had part of this on 7 Dec 2026\./);
  t.deepEqual(
    await told(r.report),
    { report: r.report, confirmed: 0, why: 'notTheLast', last: again.report },
    'the older report'
  );
  t.equal((await told(again.report)).confirmed, 1);
  await discard(b);
});

test('told once; told again when the copy is posted, and when both are paid', async (t) => {
  morning(9);
  const [a, b] = await pair('MF Three', '2026-12-08', '150.00', 1);
  await clear();
  morning(10);
  t.equal((await take()).status, 'nothing', 'still a draft: told already');
  await post(PI, b);
  morning(11);
  const posted = await take();
  t.equal(posted.proposal?.name, b, 'posted now');
  t.equal(
    posted.message.split('\n')[0],
    `Told again, because something has changed since 9 Dec 2026: ${b} is posted now.`
  );
  await told(posted.report);
  await post('Payment', await pay('MF Three', '2026-12-11', '150.00', a));
  morning(12);
  t.equal((await take()).status, 'nothing', 'one is paid: as it should be');
  await post('Payment', await pay('MF Three', '2026-12-12', '150.00', b));
  morning(13);
  const paid = await take();
  t.match(
    paid.message,
    /more than one is paid: .*Did the money go out twice\?/
  );
  t.equal(
    paid.message.split('\n')[0],
    `Told again, because something has changed since 11 Dec 2026: ${a} and ${b} are both paid now, in full or in part: 300 USD together. If it is one bill, 150 USD too much was paid.`
  );
  t.equal(paid.proposal, null);
  await told(paid.report);
  morning(14);
  t.equal((await take()).status, 'nothing');
});

test('several on one morning: the order, three by name, the rest as a number', async (t) => {
  morning(15);
  const small = await pair('MF One', '2026-12-14', '10.00');
  const large = await pair('MF One', '2026-12-14', '900.00');
  const others = [
    await pair('MF One', '2026-12-14', '11.00'),
    await pair('MF One', '2026-12-14', '12.00'),
    await pair('MF One', '2026-12-14', '13.00'),
  ];
  const p = [
    await post('Payment', await pay('MF Two', '2026-12-14', '77.00')),
    await post('Payment', await pay('MF Two', '2026-12-15', '77.00')),
  ];
  const r = await take();
  t.match(
    r.message,
    new RegExp(
      `^Two payments of 77 USD to MF Two, on 14 Dec 2026 and 15 Dec 2026: ${p[0]} and ${p[1]}\\. No bank line is matched to any of them yet\\. Did this go out twice\\?`
    ),
    'the payments before the bills'
  );
  t.equal(r.proposal, null, 'always a question');
  t.ok(
    r.message.includes(
      `Also: ${large[0]} and ${large[1]} look like the same bill. ${others[2][0]} and ${others[2][1]} look like the same bill. ${others[1][0]} and ${others[1][1]} look like the same bill.`
    ),
    'the larger amounts by name'
  );
  t.match(
    r.message,
    /2 more new findings: 2 bills that may be entered twice\./
  );
  t.equal(r.findings, 6);
  t.equal((await told(r.report)).confirmed, 6);
  for (const [, b] of [small, large, ...others]) await cancel(PI, b);
  await cancel('Payment', p[1]);
});

test('each condition broken alone: a question, never a proposal', async (t) => {
  let day = 16;
  const asks = async (
    what: string,
    words: RegExp,
    make: () => Promise<void | (() => Promise<unknown>)>
  ) => {
    morning(day++);
    const undo = await make();
    const r = await take();
    t.equal(r.status, 'report', `${what}: told`);
    t.equal(r.proposal, null, `${what}: no proposal`);
    t.match(r.message ?? '', words, what);
    if (r.report) await told(r.report);
    if (undo) await undo();
  };
  await asks('three', /3 times: .*Which one should stay\?/, async () => {
    const [, b, number] = await pair('MF One', '2026-12-15', '21.00');
    const c = await bill('MF One', '2026-12-15', '21.00', number);
    return async () => {
      await discard(c);
      await cancel(PI, b);
    };
  });
  await asks(
    'another amount',
    /^Two bills from MF One have the number B-\d+: \S+ of 15 Dec 2026, 22 USD, and \S+ of 15 Dec 2026, 23 USD\. Is this the same bill\?\n/,
    async () => {
      const number = nextNumber();
      await post(PI, await bill('MF One', '2026-12-15', '22.00', number));
      const b = await bill('MF One', '2026-12-15', '23.00', number);
      return () => discard(b);
    }
  );
  await asks(
    'another date',
    / of 15 Dec 2026, 24 USD, and \S+ of 16 Dec 2026, 24 USD\. Is this/,
    async () => {
      const number = nextNumber();
      await post(PI, await bill('MF One', '2026-12-15', '24.00', number));
      const b = await bill('MF One', '2026-12-16', '24.00', number);
      return () => discard(b);
    }
  );
  await asks(
    'other lines',
    /26 USD\. Their lines or tax differ\. Is this the same bill\?/,
    async () => {
      const number = nextNumber();
      await post(PI, await bill('MF One', '2026-12-15', '26.00', number));
      const b = await bill('MF One', '2026-12-15', '26.00', number, {
        items: [{ item: 'MF Service', quantity: 2, rate: '13.00', tax: null }],
      });
      return () => discard(b);
    }
  );
  await asks(
    'a draft payment on it',
    /another record already goes with it/,
    async () => {
      const [, b] = await pair('MF One', '2026-12-15', '27.00');
      const p = await pay('MF One', '2026-12-16', '27.00', b);
      return async () => {
        await write('discard_draft', { schemaName: 'Payment', name: p });
        await cancel(PI, b);
      };
    }
  );
  await asks(
    'it waits for approval',
    /waits for your approval\. If it is the same bill, reject it\./,
    async () => {
      const [, b] = await pair('MF One', '2026-12-15', '28.00', 1);
      await write('request_approval', { schemaName: PI, name: b });
    }
  );
});

/** A bill of one item at a price. */
const priced = async (date: string, items: [string, string][]) =>
  await post(
    PI,
    await bill('MF Three', date, '0', nextNumber(), {
      items: items.map(([item, rate]) => ({
        item,
        quantity: 10,
        rate,
        tax: null,
      })),
    })
  );

test('all: a price rise, once, though an older bill comes in later', async (t) => {
  morning(23);
  // What these bills of any price did before; the owner's act sets it aside.
  await choose('all');
  await clear();
  await choose('paidTwice');
  morning(24);
  for (const name of ['MF Paper', 'MF Ink'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  await priced('2026-11-02', [['MF Paper', '10.00']]);
  const dear = await priced('2026-12-20', [
    ['MF Paper', '20.00'],
    ['MF Ink', '20.00'],
  ]);
  t.deepEqual(await take(), { status: 'nothing' }, 'not of what is asked for');
  await choose('all');
  const r = await take();
  t.equal(r.status, 'report');
  t.equal(
    r.message.split('\n')[0],
    `On ${dear} of 20 Dec 2026, MF Paper from MF Three costs 20 USD a unit, 100% more than the usual 10 USD; 100 USD more on this line. Was this agreed?`
  );
  t.equal(r.proposal, null);
  await told(r.report);
  morning(25);
  const before = (await rows()).length;
  await priced('2026-11-01', [['MF Paper', '9.50']]);
  t.deepEqual(
    await take(),
    { status: 'nothing' },
    'another baseline: the same rise'
  );
  t.equal((await rows()).length, before);
  await priced('2026-11-03', [['MF Ink', '5.00']]);
  const ink = await take();
  t.match(ink.message ?? '', /MF Ink/, 'the other item of that bill is news');
  await told(ink.report);
});

test('all: an entry without support counts once, and in Vietnamese', async (t) => {
  morning(26);
  await choose('all', 'vi');
  const je = (
    await write('create_draft_journal_entry', {
      date: '2026-12-26',
      entryType: 'Journal Entry',
      userRemark: 'x',
      lines: [
        { account: 'Cost of Goods Sold', debit: '55.00' },
        { account: 'Cash', credit: '55.00' },
      ],
    })
  ).name;
  await post('JournalEntry', je);
  const r = await take();
  t.equal(r.findings, 1);
  t.equal(
    r.message.split('\n')[0],
    `Bút toán thủ công ${je} ngày 26/12/2026, 55 USD, không có chứng từ kèm theo. Bút toán này dựa trên chứng từ nào?`
  );
  t.match(r.message, /Báo cáo trước: 25\/12\/2026, 1 phát hiện\./);
  t.doesNotMatch(r.message, /See all|Last report/, 'one language');
  await told(r.report);
  await choose('paidTwice');
});

test('dismissed in the meantime, or no longer open: not told', async (t) => {
  morning(27);
  const [, b] = await pair('MF One', '2026-12-26', '31.00', 1);
  // Discarded by somebody else, in line between the last read and the write.
  const real = fyo.db.getAllRaw.bind(fyo.db);
  const isRead = new Promise<void>((done) => {
    (fyo.db as Any).getAllRaw = async (schemaName: string, options: Any) => {
      if (schemaName === 'ControlFindingAnswer') done();
      return await real(schemaName, options);
    };
  });
  const running = take();
  await isRead;
  (fyo.db as Any).getAllRaw = real;
  const gone = discard(b);
  const r = await running;
  await gone;
  t.deepEqual(
    r,
    { status: 'nothing' },
    'it is gone when the report is written'
  );
});

test('turned off, or changed, between the read and the write: off', async (t) => {
  morning(27);
  for (const now of ['', JSON.stringify({ what: 'all', language: 'en' })]) {
    const real = fyo.db.getAllRaw.bind(fyo.db);
    const isRead = new Promise<void>((done) => {
      (fyo.db as Any).getAllRaw = async (schemaName: string, options: Any) => {
        if (schemaName === 'ControlFindingAnswer') done();
        return await real(schemaName, options);
      };
    });
    const running = take();
    await isRead;
    (fyo.db as Any).getAllRaw = real;
    const changed = serialized(async () => await store(now));
    t.deepEqual(await running, { status: 'off' }, now || 'turned off');
    await changed;
    await choose('paidTwice');
  }
});

test('others get their turn while the books are read', async (t) => {
  morning(28);
  const turns: string[] = [];
  const running = take().then((r) => turns.push(`report ${r.status}`));
  await serialized(async () => void turns.push('another'));
  await running;
  t.deepEqual(turns, ['another', 'report nothing']);
});

test('a check that fails says so, and nothing is remembered', async (t) => {
  morning(29);
  const before = (await rows()).length;
  const real = fyo.db.getAllRaw.bind(fyo.db);
  const log = console.error;
  console.error = () => undefined;
  (fyo.db as Any).getAllRaw = async (schemaName: string, options: Any) => {
    if (schemaName === 'PaymentFor') throw new Error('made up');
    return await real(schemaName, options);
  };
  const r = await take();
  (fyo.db as Any).getAllRaw = real;
  console.error = log;
  t.deepEqual(r, { status: 'notChecked', message: NOT_CHECKED.en });
  t.equal((await rows()).length, before);
});

test('a copy tells nothing', async (t) => {
  morning(30);
  await pair('MF One', '2026-12-29', '32.00', 1);
  const mark = (documents: string) =>
    fyo.db.update('SystemSettings', {
      companyCopy: JSON.stringify({
        id: 'abcd1234',
        name: 'Try',
        reason: 'test',
        by: 'human-1',
        at: '2026-12-30T00:00:00Z',
        documents,
        cameWith: [],
        ownKeys:
          documents === 'try'
            ? [APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN!].map((k) =>
                keyIdFor(k)
              )
            : [],
      }),
    } as Any);
  await mark('read');
  try {
    await take();
    t.fail('read only');
  } catch (e) {
    t.equal(
      (e as Any).code,
      'COMPANY_COPY_READ_ONLY',
      'read only: as any write'
    );
  }
  process.env.PACIOLI_AGENT_TOOL_TOKEN = 'test-agent-token-308-of-the-copy';
  await mark('try');
  const r = await take().catch((e) => e as Any);
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.db.update('SystemSettings', { companyCopy: '' } as Any);
  t.deepEqual(r, { status: 'off' }, 'one to try things in');
  t.equal((await take()).status, 'report', 'the books do');
});

test('more that has to be a question', async (t) => {
  const first = async (day: number) => {
    morning(day);
    const r = await take();
    if (r.report) await told(r.report);
    return r;
  };
  // A new year, with no findings open from before.
  await choose('paidTwice');
  await clear();

  let [, b] = await pair('MF Two', '2026-12-29', '41.00', 1);
  const files = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-308-'));
  setSourcesDir(files);
  const file = await PDFDocument.create();
  file.addPage([200, 200]);
  await write('attach_source', {
    schemaName: PI,
    name: b,
    fileName: 'bill.pdf',
    mediaType: 'application/pdf',
    contentBase64: Buffer.from(await file.save()).toString('base64'),
  });
  await post(PI, b);
  let r = await first(31);
  t.equal(r.proposal, null);
  t.match(
    r.message,
    /was entered later, but only it has this file of the bill\. Which one should stay\?/
  );
  await cancel(PI, b);

  pinClock('2027-01-04T08:30:00Z');
  [, b] = await pair('MF Two', '2026-12-30', '42.00');
  await setPeriodLock(fyo, {
    lockDate: '2026-12-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'test',
  });
  r = await clear();
  t.equal(r.proposal, null);
  t.match(
    r.message,
    /The books are closed for the date of \S+, so it can't simply be cancelled\. Don't pay it, and ask your accountant how to correct it\./
  );
});

test('a told draft that matches again for another reason is news', async (t) => {
  pinClock('2027-01-05T08:30:00Z');
  const [a, b] = await pair('MF Two', '2027-01-02', '43.00', 1);
  t.equal((await clear()).proposal?.name, b);
  await write('update_draft_invoice', {
    schemaName: PI,
    name: b,
    party: 'MF Two',
    date: '2027-01-02',
    items: [{ item: 'MF Service', quantity: 1, rate: '43.00', tax: null }],
    supplierReference: nextNumber(),
  });
  pinClock('2027-01-06T08:30:00Z');
  const r = await clear();
  t.equal(r.status, 'report');
  t.ok(r.message?.includes(`${a} and ${b}. Is this the same bill?`), r.message);
  await discard(b);
});

test('an entry cancelled between the read and the write is not told', async (t) => {
  pinClock('2027-01-07T08:30:00Z');
  await choose('all');
  await clear();
  pinClock('2027-01-08T08:30:00Z');
  const { name } = await write('create_draft_journal_entry', {
    date: '2027-01-08',
    entryType: 'Journal Entry',
    lines: [
      { account: 'Cost of Goods Sold', debit: '56.00' },
      { account: 'Cash', credit: '56.00' },
    ],
  });
  await post('JournalEntry', name);
  await approve('JournalEntry', name, 'cancel');
  const real = fyo.db.getAllRaw.bind(fyo.db);
  const isRead = new Promise<void>((done) => {
    (fyo.db as Any).getAllRaw = async (schemaName: string, options: Any) => {
      if (schemaName === 'ControlFindingAnswer') done();
      return await real(schemaName, options);
    };
  });
  const running = take();
  await isRead;
  (fyo.db as Any).getAllRaw = real;
  const cancelled = write('cancel_document', {
    schemaName: 'JournalEntry',
    name,
  });
  const r = await running;
  await cancelled;
  t.deepEqual(r, { status: 'nothing' });
});

test('two payments alike: what the bank shows of them', async (t) => {
  pinClock('2027-01-11T08:30:00Z');
  await choose('paidTwice');
  await clear();
  const p = [
    await post('Payment', await pay('MF Two', '2027-01-11', '78.00')),
    await post('Payment', await pay('MF Two', '2027-01-11', '78.00')),
  ];
  const csv = [
    'Date,Description,Reference,Amount',
    '2027-01-11,Supplier,R-1,-78.00',
    '2027-01-12,Supplier,R-2,-78.00',
  ];
  const account = 'Cash';
  await write('import_bank_statement', {
    account,
    content: csv.join('\n'),
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const lines = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    orderBy: 'date',
    order: 'asc',
  })) as Any[];
  const bankLine = (payment: string) =>
    write('reconcile_bank_line', { line: lines.shift()!.name, payment });
  await bankLine(p[0]);
  t.match(
    (await take()).message,
    /The bank shows one so far\. Did this go out twice\?/
  );
  await bankLine(p[1]);
  pinClock('2027-01-12T08:30:00Z');
  t.match(
    (await clear()).message,
    /The bank shows both\. Did this go out twice\?/
  );
});

test('an approval of the copy, open or given: the message says which', async (t) => {
  let day = 18;
  const says = async (words: string) => {
    pinClock(`2027-01-${day++}T08:30:00Z`);
    const r = await clear();
    t.equal(r.proposal, null);
    t.ok(r.message?.includes(words), r.message);
  };
  let [, b] = await pair('MF One', '2027-01-10', '51.00', 1);
  await approve(PI, b);
  await says(
    `The draft ${b} has been approved, so it can be posted at any time. If it is the same bill, tell me: I'll ask for its approval once more, and you reject that request.`
  );
  // What the sentence promises.
  const rejected = async (name: string) => {
    const once = await write('request_batch_approval', {
      documents: [{ schemaName: PI, name }],
    });
    await decideBatch(
      fyo,
      once.batch.id,
      { decision: 'reject', ...HUMAN },
      APPROVER_TOKEN
    );
    t.ok((await discard(name)).discarded, 'then it can be discarded');
  };
  await rejected(b);

  // Issue 408: approved with a key replaced since, it posts nothing.
  [, b] = await pair('MF One', '2027-01-10', '51.50', 1);
  await approve(PI, b);
  process.env.PACIOLI_APPROVER_TOKEN = `${APPROVER_TOKEN}-new`;
  try {
    await says(
      `The draft ${b} was approved, but nothing posts under that approval any more. If it is the same bill, tell me: I'll ask for its approval once more, and you reject that request.`
    );
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
  await rejected(b);

  [, b] = await pair('MF One', '2027-01-11', '52.00');
  await write('request_approval', {
    schemaName: PI,
    name: b,
    action: 'cancel',
  });
  await says(`The request to cancel ${b} waits for your approval.`);
  [, b] = await pair('MF One', '2027-01-12', '53.00');
  await approve(PI, b, 'cancel');
  await says(`The request to cancel ${b} is approved and not carried out yet.`);
});

test('a posted copy, and as much money with the supplier for no bill', async (t) => {
  await write('create_party', { name: 'MF Four', role: 'Supplier' });
  pinClock('2027-01-25T08:30:00Z');
  const [a, b] = await pair('MF Four', '2027-01-20', '155.00');
  await post('Payment', await pay('MF Four', '2027-01-21', '155.00'));
  const one = await take();
  t.equal(one.proposal?.name, b);
  t.doesNotMatch(
    one.message,
    /matched to no bill/,
    'one payment: it is the other bill’s own'
  );
  const said = (amount: string) =>
    `Shall I ask for your approval to cancel it? MF Four also has ${amount} USD from you that is matched to no bill: check whether this bill was paid twice.`;
  await post('Payment', await pay('MF Four', '2027-01-26', '160.00'));
  pinClock('2027-01-27T08:30:00Z');
  const two = await take();
  t.ok(two.message.includes(said('315')), two.message);
  // The bill that stays is paid: now one payment too many is enough.
  await cancel('Payment', (await payments('MF Four'))[1]);
  await post('Payment', await pay('MF Four', '2027-01-27', '155.00', a));
  pinClock('2027-01-28T08:30:00Z');
  const r = await clear();
  t.equal(r.proposal?.name, b);
  t.ok(r.message.includes(said('155')), r.message);
});

test('all: one entry with two findings is one thing', async (t) => {
  pinClock('2027-03-15T08:30:00Z');
  await choose('all');
  await clear();
  pinClock('2027-03-16T08:30:00Z');
  const { name } = await write('create_draft_journal_entry', {
    date: '2027-03-16',
    entryType: 'Journal Entry',
    lines: [
      { account: 'Office Rent', debit: '57.00' },
      { account: 'Secured Loans', credit: '57.00' },
    ],
  });
  await post('JournalEntry', name);
  const before = (await rows()).length;
  const r = await clear();
  t.equal(r.findings, 1);
  t.match(
    r.message,
    new RegExp(
      `^The manual entry ${name} of 16 Mar 2027, 57 USD, has nothing to back it\\. What is behind it\\?\\nLast`
    )
  );
  t.equal((await rows()).length, before + 2, 'both are remembered');
  pinClock('2027-03-17T08:30:00Z');
  await pair('MF One', '2027-03-16', '58.00', 1);
  t.match(
    (await clear()).message,
    /\nLast report: 16 Mar 2027, 1 finding\.\n/,
    'as many as the message said'
  );
});

test('an approval in a batch, and one left over from posting it', async (t) => {
  await choose('paidTwice');
  let day = 1;
  const at = () =>
    pinClock(`2027-04-${String(day++).padStart(2, '0')}T08:30:00Z`);
  const batch = async (name: string, decision?: 'approve' | 'reject') => {
    const { id } = (
      await write('request_batch_approval', {
        documents: [{ schemaName: PI, name }],
      })
    ).batch;
    if (decision)
      await decideBatch(fyo, id, { decision, ...HUMAN }, APPROVER_TOKEN);
  };
  const submit = (name: string) =>
    write('submit_document', { schemaName: PI, name });

  at();
  let [, b] = await pair('MF One', '2027-03-20', '61.00', 1);
  await batch(b);
  let r = await clear();
  t.equal(r.proposal, null, 'pending in a batch');
  t.ok(
    r.message.includes(`The draft ${b} waits for your approval.`),
    r.message
  );

  at();
  [, b] = await pair('MF One', '2027-03-20', '62.00', 1);
  await batch(b, 'approve');
  r = await clear();
  t.equal(r.proposal, null, 'approved in a batch');
  t.ok(r.message.includes(`The draft ${b} has been approved`), r.message);

  // Changed since: that approval can't post it, and the draft can go.
  at();
  [, b] = await pair('MF One', '2027-03-20', '63.00', 1);
  await approve(PI, b);
  await fyo.db.update(PI, { name: b, dueDate: '2027-05-31' } as Any);
  r = await clear();
  t.deepEqual(
    r.proposal,
    { action: 'discard', schemaName: PI, name: b },
    'changed since'
  );
  t.ok((await discard(b)).discarded, 'as the message promises');

  const left: [string, (name: string) => Promise<unknown>][] = [
    [
      'a pending batch, then approved alone',
      async (x) => {
        await batch(x);
        await post(PI, x);
      },
    ],
    [
      'an approved batch, then approved alone',
      async (x) => {
        await batch(x, 'approve');
        await post(PI, x);
      },
    ],
    [
      'approved alone, then in a batch',
      async (x) => {
        await approve(PI, x);
        await batch(x, 'approve');
        await submit(x);
      },
    ],
    [
      'pending alone, then in a batch',
      async (x) => {
        await write('request_approval', { schemaName: PI, name: x });
        await batch(x, 'approve');
        await submit(x);
      },
    ],
  ];
  for (const [i, [what, postIt]] of left.entries()) {
    at();
    [, b] = await pair('MF One', '2027-03-21', `${70 + i}.00`, 1);
    await postIt(b);
    r = await clear();
    t.deepEqual(
      r.proposal,
      { action: 'cancel', schemaName: PI, name: b },
      `${what}: nobody asked to cancel it`
    );
    t.notOk(/request to cancel/.test(r.message), what);
  }
});

test('what only the later one has on its lines', async (t) => {
  await write('create_project', { name: 'MF Project' });
  await write('create_project', { name: 'MF Other Project' });
  await write('create_cost_center', { name: 'MF Centre' });
  let day = 10;
  const says = async (
    earlier: Record<string, unknown>,
    later: Record<string, unknown>
  ) => {
    pinClock(`2027-04-${day++}T08:30:00Z`);
    const number = nextNumber();
    const of = (more: Record<string, unknown>) =>
      bill('MF Two', '2027-04-08', `${day}.50`, number, {
        items: [
          {
            item: 'MF Service',
            quantity: 1,
            rate: `${day}.50`,
            tax: null,
            ...more,
          },
        ],
      });
    await post(PI, await of(earlier));
    const b = await of(later);
    const r = await clear();
    return { b, r };
  };
  for (const [more, words] of [
    [{ project: 'MF Project' }, 'a project'],
    [{ costCenter: 'MF Centre' }, 'a cost centre'],
  ] as [Record<string, unknown>, string][]) {
    const { b, r } = await says({}, more);
    t.equal(r.proposal, null, words);
    t.ok(
      r.message.includes(`The draft ${b} is the only one with ${words}. Which`),
      r.message
    );
  }
  const other = await says(
    { project: 'MF Project' },
    { project: 'MF Other Project' }
  );
  t.equal(other.r.proposal, null, 'another project');
  t.match(
    other.r.message,
    /Their lines or tax differ\. Is this the same bill\?/
  );
  const worded = await says(
    { description: 'Repair in January' },
    { description: 'Repair in February' }
  );
  t.equal(worded.r.proposal, null, 'other words');
  const kept = await says({ project: 'MF Project' }, {});
  t.equal(kept.r.proposal?.name, kept.b, 'the one that stays has more');
  const same = await says({ project: 'MF Project' }, { project: 'MF Project' });
  t.equal(same.r.proposal?.name, same.b, 'both have it');
});

test('a report nobody confirmed, and all of the next is new', async (t) => {
  pinClock('2027-04-20T08:30:00Z');
  const [, gone] = await pair('MF Two', '2027-04-19', '81.00', 1);
  t.equal((await take()).findings, 1);
  pinClock('2027-04-21T08:30:00Z');
  await discard(gone);
  await pair('MF Two', '2027-04-19', '82.00', 1);
  t.match((await clear()).message, /\nLast report: 20 Apr 2027, 1 finding\.\n/);
});

test('a question asked about the copy is no record that goes with it', async (t) => {
  let day = 3;
  for (const isPosted of [1, 2])
    for (const state of ['open', 'asked', 'closed']) {
      pinClock(`2027-05-${String(day++).padStart(2, '0')}T08:30:00Z`);
      const [, b] = await pair(
        'MF Two',
        '2027-05-02',
        `${90 + day}.00`,
        isPosted
      );
      const now = new Date().toISOString();
      await fyo.db.insert(QUESTION, {
        name: `question-${day}`,
        person: 'person-1',
        referenceType: PI,
        referenceName: b,
        sentence: 'Did you send this bill twice?',
        state,
        askedAt: now,
        askedBy: 't308-agent',
        created: now,
        modified: now,
        createdBy: 'test',
        modifiedBy: 'test',
      });
      const { proposal } = await clear();
      t.deepEqual(
        [proposal?.action, proposal?.name],
        [isPosted > 1 ? 'cancel' : 'discard', b],
        `${isPosted > 1 ? 'posted' : 'a draft'}, ${state}`
      );
      await (isPosted > 1 ? cancel(PI, b) : discard(b));
    }
});

test('told again: what changed, and since when', async (t) => {
  const day = (n: number) =>
    pinClock(`2027-06-${String(n).padStart(2, '0')}T08:30:00Z`);
  const lines = (r: Any) => (r.message as string).split('\n');
  const alike = async (rate: string) => [
    await post(PI, await bill('MF Two', '2027-05-31', rate, nextNumber())),
    await bill('MF Two', '2027-05-31', rate, nextNumber()),
  ];
  await choose('paidTwice');
  day(1);
  await clear();

  // Bills that are only alike: the same question as before, and why again.
  day(2);
  const [a, b] = await alike('300.00');
  const asked = lines(await clear())[0];
  t.equal(
    asked,
    `Two bills from MF Two have the same amount, 300 USD, and dates close together: ${a} and ${b}. Is this the same bill?`
  );
  await post(PI, b);
  for (const name of [a, b])
    await post('Payment', await pay('MF Two', '2027-06-02', '300.00', name));
  day(3);
  t.deepEqual(
    lines(await clear()).slice(0, 3),
    [
      `Told again, because something has changed since 2 Jun 2027: ${b} is posted now; ${a} and ${b} are both paid now, in full or in part: 600 USD together. If it is one bill, 300 USD too much was paid.`,
      asked,
      'Last report: 2 Jun 2027, 1 finding.',
    ],
    'posted and paid'
  );

  // By name after the first; and in Vietnamese.
  const [c, d] = await alike('400.00');
  day(4);
  await clear();
  await post(PI, d);
  const [, f] = await pair('MF One', '2027-06-04', '500.00');
  day(5);
  const both = lines(await clear());
  t.match(both[0], /^MF One's bill /, 'the first is new: no word of before');
  t.equal(
    both[1],
    `Also: ${c} and ${d} may be the same bill. Changed since 4 Jun 2027: ${d} is posted now.`
  );
  await cancel(PI, f);
  await fyo.db.update(PI, {
    name: d,
    supplierReference: (
      await fyo.db.getAllRaw(PI, {
        fields: ['supplierReference'],
        filters: { name: c },
      })
    )[0].supplierReference,
  } as Any);
  await choose('paidTwice', 'vi');
  const sameNumber = `Báo lại vì có thay đổi từ ngày 05/06/2027: ${c} và ${d} nay có cùng số hóa đơn.`;
  day(6);
  t.equal(lines(await take())[0], sameNumber);
  day(7);
  t.equal(lines(await clear())[0], sameNumber, 'nobody confirmed that one');
  await choose('paidTwice');
  for (const name of [c, d])
    await post('Payment', await pay('MF Two', '2027-06-07', '400.00', name));
  day(8);
  t.equal(
    lines(await clear())[0],
    `Told again, because something has changed since 7 Jun 2027: ${c} and ${d} are both paid now, in full or in part: 800 USD together. If it is one bill, 400 USD too much was paid.`,
    'since the last time only'
  );

  // Only counted then: the owner never heard which ones.
  const large = await pair('MF One', '2027-06-06', '700.00', 1);
  const small = await pair('MF One', '2027-06-06', '600.00', 1);
  day(9);
  t.match((await clear()).message, /\n1 more new finding: /);
  await discard(large[1]);
  await post(PI, small[1]);
  day(10);
  const counted = await take();
  t.match(lines(counted)[0], /^MF One's bill .* is in the books twice: /);

  // Given out and never confirmed: maybe they never had it.
  for (const name of small.slice(0, 2))
    await post('Payment', await pay('MF One', '2027-06-08', '600.00', name));
  day(11);
  const unsure = await clear();
  t.match(lines(unsure)[0], /^MF One's bill .* more than one is paid: /);
  t.match(unsure.message, /You may have had part of this on 10 Jun 2027\./);
});

test('what was paid on bills that may be one, and how much too much', async (t) => {
  pinClock('2027-07-02T08:30:00Z');
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const date = '2027-07-01';
  const posted = async (rate: string, extra = {}) =>
    post(PI, await bill('MF Two', date, rate, nextNumber(), extra));
  const paid = async (of: string, amount: string) =>
    post('Payment', await pay('MF Two', date, amount, of));
  const settled = async (of: string, amount: string, from: string) =>
    post(
      'JournalEntry',
      (
        await write('create_draft_journal_entry', {
          date,
          entryType: 'Journal Entry',
          lines: [
            {
              account: 'Creditors',
              debit: amount,
              party: 'MF Two',
              against: { schemaName: PI, name: of },
            },
            { account: from, credit: amount },
          ],
        })
      ).name
    );
  const is = async (bills: string[], want: [string, string] | null) => {
    const got = await paidTogether(fyo, bills);
    t.deepEqual(
      got && [Number(got.sum), Number(got.tooMuch), got.currency],
      want && [Number(want[0]), Number(want[1]), 'USD']
    );
  };
  const [a, b, c] = [
    await posted('110.00'),
    await posted('100.00'),
    await posted('110.00'),
  ];
  await is([a, b], null);
  await paid(a, '60.00');
  await paid(b, '40.00');
  await is([a, b], ['100', '0']);
  await paid(b, '20.00');
  await is([a, b], ['120', '10']);
  await settled(a, '50.00', 'Cash');
  await is([a, b], ['170', '60']);
  await paid(c, '110.00');
  await is([a, b, c], ['280', '170']);
  // Not money: no amount is better than a wrong one.
  await settled(b, '40.00', 'Cost of Goods Sold');
  await is([a, b], null);
  await is([a, c], ['220', '110']);
  const d = await posted('110.00');
  const part = await pay('MF Two', date, '50.00', d);
  await post('Payment', part);
  const writtenOff = async (writeoff: string) =>
    ((await knexOf(fyo)) as Any)('Payment')
      .where({ name: part })
      .update({ writeoff });
  await writtenOff('1.00');
  await is([a, d], null);
  await writtenOff('0');
  const note = await write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: d,
    date,
    returnReason: 'made up',
  });
  await is([a, d], ['160', '50']);
  await post(PI, note.name);
  await is([a, d], null);
  // In two currencies there is no one amount, also when only one is paid.
  const unpaid = await posted('110.00');
  await is([a, unpaid], ['110', '0']);
  await ((await knexOf(fyo)) as Any)(PI)
    .where({ name: unpaid })
    .update({ currency: 'EUR' });
  await is([a, unpaid], null);
  await is([unpaid, a], null);
});

test('told again in Vietnamese: both paid, and three', (t) => {
  const told = (names: string[], tooMuch: string, language: 'en' | 'vi') =>
    changeWords(
      {
        sameNumber: [],
        posted: [],
        paid: names,
        together: { sum: '1500000', tooMuch, currency: 'VND' },
      },
      language
    );
  t.equal(
    told(['A', 'B'], '700000', 'vi'),
    'cả hai hóa đơn A và B nay đã được thanh toán, toàn bộ hoặc một phần: tổng cộng 1.500.000 VND. Nếu là cùng một hóa đơn thì đã trả thừa 700.000 VND'
  );
  t.equal(
    told(['A', 'B', 'C'], '0', 'vi'),
    'A, B và C nay đều đã được thanh toán, toàn bộ hoặc một phần: tổng cộng 1.500.000 VND, không quá số tiền của một hóa đơn'
  );
  t.equal(
    told(['A', 'B', 'C'], '0', 'en'),
    'A, B and C are all paid now, in full or in part: 1,500,000 VND together, no more than the one bill'
  );
  t.end();
});

test('what is typed is one line, short, and no link', (t) => {
  t.equal(typed('A\n\nB\u202e  C'), 'A B C');
  t.equal(typed('Pay [here](https://x.example/pay) now'), 'Pay here(… now');
  t.equal(typed('www.x.example Ltd'), '… Ltd');
  t.equal(typed('vcb-xacnhan.com/a'), 'vcb-xacnhan. com/a');
  t.equal(typed('M.T.V Co.,Ltd 1.5'), 'M.T.V Co.,Ltd 1.5');
  t.equal([...typed('x'.repeat(200))].length, 60);
  t.end();
});

test('the table keeps its rows: no delete, no other thing in a row', async (t) => {
  const [row] = await rows();
  for (const [what, act] of [
    ['delete', () => fyo.db.delete(OWNER_NOTICE, row.name)],
    ['rename', () => fyo.db.rename(OWNER_NOTICE, row.name, 'x')],
    [
      'another key',
      () => fyo.db.update(OWNER_NOTICE, { name: row.name, key: 'x' }),
    ],
  ] as [string, () => Promise<unknown>][])
    try {
      await act();
      t.fail(what);
    } catch (e) {
      t.equal((e as Any).code, 'CONTROL_RECORD_IMMUTABLE', what);
    }
});

test('teardown', async () => {
  setSourcesDir(null);
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
