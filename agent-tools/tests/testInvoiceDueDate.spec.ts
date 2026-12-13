/**
 * Pacioli (lead core2-task r13 item 3 / r14; #45): payment terms and due
 * dates. Terms are days on the party, else the company default for the
 * invoice's side. A draft's due date is computed when it is created and when
 * its date or party is edited, then stored: changing terms later changes no
 * existing draft and makes no approval stale (no cascade). The due date is
 * in the content only when set, so invoices without one hash as before.
 * None on a return.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { postingContent } from 'models/posting/postingContent';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { approvalHash, decideApproval, loadProjected } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-due-dates-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `due-${tool}-${++seq}`,
    agentId: 'due-agent',
    reason: 'due date test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return err as AgentToolError & { message: string };
  }
  throw new Error('not refused');
};
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
const post = async (doc: Doc) => {
  const req = await write('request_approval', {
    schemaName: doc.schemaName,
    name: doc.name,
  });
  await approve(req.approval.id);
  await write('submit_document', {
    schemaName: doc.schemaName,
    name: doc.name,
  });
};
const due = (doc: Doc) => toCalendarDate((doc.dueDate as Date) ?? null);
const stored = async (doc: Doc) =>
  toCalendarDate(
    (
      await fyo.doc.getDoc(doc.schemaName, doc.name!, {
        skipDocumentCache: true,
      })
    ).dueDate as Date
  );
const settings = () => fyo.singles.AccountingSettings!;
/** Clear a single's Int: set(null) keeps the stored row. */
async function clearDefault(field: string) {
  await fyo.db.delete('AccountingSettings', field);
  await settings().load();
}

async function sale(party: string, date: string, extra = {}) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    date: day(date),
    ...extra,
  });
  await inv.append('items', {
    item: 'Dịch vụ Hạn',
    quantity: 1,
    rate: fyo.pesa(100000),
  });
  await inv.sync();
  return inv;
}

async function party(
  name: string,
  role: 'Customer' | 'Supplier',
  terms?: number
) {
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role,
      defaultAccount: accountName(role === 'Customer' ? '131' : '331'),
      ...(terms === undefined ? {} : { paymentTermDays: terms }),
    })
    .sync();
}

test('masters', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Hạn',
      rate: fyo.pesa(100000),
      for: 'Both',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('6422'),
    })
    .sync();
  await party('Khách Ba Mươi', 'Customer', 30);
  await party('Khách Thường', 'Customer');
  await party('NCC Thường', 'Supplier');
  t.pass(
    'a service item, a customer on 30 days, one without terms, a supplier'
  );
});

test('terms are 0 to 3650 whole days, on a party and in the settings', async (t) => {
  for (const bad of [-1, 3651, 1.5]) {
    const p = fyo.doc.getNewDoc('Party', {
      name: `Khách Sai ${bad}`,
      role: 'Customer',
      defaultAccount: accountName('131'),
    });
    const err = await refused(() => p.set('paymentTermDays', bad));
    t.ok(
      /whole number of days from 0 to 3650/.test(err.message),
      `party ${bad}: ${err.message}`
    );
  }
  const err = await refused(() =>
    settings().setAndSync({ salesPaymentTermDays: 4000 })
  );
  t.ok(/0 to 3650/.test(err.message), `settings 4000: ${err.message}`);
  await settings().load();
});

test("a party's terms: due 30 days after the date; a date edit recomputes it; an explicit due date is kept; one before the date is refused", async (t) => {
  const inv = await sale('Khách Ba Mươi', '2026-05-04');
  t.equal(
    await stored(inv),
    '2026-06-03',
    'created on 05-04: due 06-03, stored'
  );
  t.equal(
    postingContent(inv).dueDate,
    '2026-06-03',
    'and in the content (signed)'
  );
  await inv.set('date', day('2026-05-10'));
  await inv.sync();
  t.equal(
    await stored(inv),
    '2026-06-09',
    'the date edited to 05-10: due 06-09'
  );
  await inv.set('dueDate', day('2026-07-01'));
  await inv.sync();
  t.equal(
    await stored(inv),
    '2026-07-01',
    'an explicit due date is kept on save'
  );
  await inv.set('dueDate', day('2026-05-01'));
  const err = await refused(() => inv.sync());
  t.ok(
    err.message.includes(
      'The due date 2026-05-01 is before the invoice date 2026-05-10'
    ),
    err.message
  );
  await inv.delete();
});

test('defaults: the sales default applies to a customer without terms; with the purchase default empty, a purchase invoice has none', async (t) => {
  await settings().setAndSync({ salesPaymentTermDays: 15 });
  const inv = await sale('Khách Thường', '2026-05-04');
  t.equal(
    await stored(inv),
    '2026-05-19',
    'no own terms, the default 15: due 05-19'
  );
  const pinv = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'NCC Thường',
    date: day('2026-05-04'),
  });
  await pinv.append('items', {
    item: 'Dịch vụ Hạn',
    quantity: 1,
    rate: fyo.pesa(50000),
  });
  await pinv.sync();
  t.equal(await stored(pinv), null, 'a purchase invoice: no due date');
  t.notOk(
    'dueDate' in postingContent(pinv),
    'and no dueDate key in its content (it hashes as before)'
  );
  await inv.delete();
  await pinv.delete();
  await clearDefault('salesPaymentTermDays');
});

test('no cascade (lead r13): terms changed after drafts exist change neither the drafts nor their approvals; a date edit then recomputes and makes the approval stale', async (t) => {
  // E: made with no terms at all (no due date); D: on 30 days.
  const e = await sale('Khách Thường', '2026-05-04');
  const d = await sale('Khách Ba Mươi', '2026-05-04');
  t.deepEqual(
    [await stored(e), await stored(d)],
    [null, '2026-06-03'],
    'E none, D 06-03'
  );
  const reqE = (
    await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: e.name,
    })
  ).approval.id;
  const reqD = (
    await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: d.name,
    })
  ).approval.id;

  await settings().setAndSync({ salesPaymentTermDays: 45 });
  const terms = await fyo.doc.getDoc('Party', 'Khách Ba Mươi', {
    skipDocumentCache: true,
  });
  await terms.setAndSync({ paymentTermDays: 20 });

  for (const [id, doc, was] of [
    [reqE, e, null],
    [reqD, d, '2026-06-03'],
  ] as [string, Doc, string | null][]) {
    const shown = await read('get_approval', { id });
    t.deepEqual(
      [shown.current, shown.effectiveStatus],
      [true, 'pending'],
      `${doc.name}: its approval is still current`
    );
    t.equal(
      await stored(doc),
      was,
      `${doc.name}: its due date unchanged (${String(was)})`
    );
    const projected = await loadProjected(fyo, 'SalesInvoice', doc.name!);
    t.equal(
      due(projected),
      was,
      `${doc.name}: the projection (what approvals and the gate see) keeps it`
    );
  }

  const fresh = await fyo.doc.getDoc('SalesInvoice', d.name!, {
    skipDocumentCache: true,
  });
  await fresh.set('date', day('2026-05-06'));
  await fresh.sync();
  t.equal(
    await stored(fresh),
    '2026-05-26',
    'D date edited to 05-06: due 05-26 (the new 20 days)'
  );
  const stale = await read('get_approval', { id: reqD });
  t.deepEqual(
    [stale.current, stale.effectiveStatus],
    [false, 'stale'],
    'and its approval goes stale, as any edit would'
  );

  // A party change recomputes too.
  const e2 = await fyo.doc.getDoc('SalesInvoice', e.name!, {
    skipDocumentCache: true,
  });
  await e2.set('party', 'Khách Ba Mươi');
  await e2.sync();
  t.equal(
    await stored(e2),
    '2026-05-24',
    'E party edited: due 05-24 (20 days)'
  );
  await e2.set('party', 'Khách Thường');
  await e2.sync();
  t.equal(
    await stored(e2),
    '2026-06-18',
    'and back to a customer without terms: the default 45, 06-18'
  );
  await clearDefault('salesPaymentTermDays');
  await e2.delete();
  await fresh.delete();
  await terms.setAndSync({ paymentTermDays: 30 });
});

test('verifier-2 r42 note 1: update_draft_invoice re-sending the same party and date is not an edit: the due date stays after a terms change; a real date edit recomputes it', async (t) => {
  const f = await sale('Khách Ba Mươi', '2026-05-11');
  t.equal(await stored(f), '2026-06-10', 'on 30 days: due 06-10');
  const terms = await fyo.doc.getDoc('Party', 'Khách Ba Mươi', {
    skipDocumentCache: true,
  });
  await terms.setAndSync({ paymentTermDays: 20 });
  const update = (date: string, quantity: number) =>
    write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: f.name,
      party: 'Khách Ba Mươi',
      date,
      items: [{ item: 'Dịch vụ Hạn', quantity, rate: '100000', tax: null }],
    });
  await update('2026-05-11', 2);
  t.equal(
    await stored(f),
    '2026-06-10',
    'the quantity changed, party and date sent again unchanged: still 06-10'
  );
  await update('2026-05-12', 2);
  t.equal(
    await stored(f),
    '2026-06-01',
    'the date changed to 05-12: 06-01 (the new 20 days)'
  );
  await terms.setAndSync({ paymentTermDays: 30 });
  await (
    await fyo.doc.getDoc('SalesInvoice', f.name!, { skipDocumentCache: true })
  ).delete();
});

test('verifier-2 r43 note 1: a date set away and back in one session is the stored due date; a due date set by hand in between is kept', async (t) => {
  const g = await sale('Khách Ba Mươi', '2026-05-04');
  t.equal(await stored(g), '2026-06-03', 'saved: 05-04, due 06-03 (30 days)');
  const doc = await fyo.doc.getDoc('SalesInvoice', g.name!, {
    skipDocumentCache: true,
  });
  await doc.set('date', day('2026-05-10'));
  t.equal(due(doc), '2026-06-09', 'date to 05-10: 06-09');
  await doc.set('date', day('2026-05-04'));
  t.equal(due(doc), '2026-06-03', 'back to 05-04: the stored 06-03');
  await doc.sync();
  t.deepEqual(
    [toCalendarDate(doc.date as Date), await stored(doc)],
    ['2026-05-04', '2026-06-03'],
    'saved as 05-04, due 06-03: 30 days, as the terms say'
  );
  await doc.set('dueDate', day('2026-07-15'));
  await doc.set('date', day('2026-05-04'));
  t.equal(
    due(doc),
    '2026-07-15',
    'a due date set by hand, then the same date set again: the hand-set 07-15 is kept'
  );
  await doc.sync();
  t.equal(await stored(doc), '2026-07-15', 'and saved');
  await doc.delete();
});

test('posted invoices: no due date, the content hash unchanged; a payment re-syncing one after terms are set leaves it empty; a return has none', async (t) => {
  const inv = await sale('Khách Thường', '2026-05-07');
  const hashBefore = approvalHash(inv, 'submit');
  t.notOk('dueDate' in postingContent(inv), 'no due date, no key');
  await post(inv);
  await settings().setAndSync({ salesPaymentTermDays: 10 });
  const pay = fyo.doc.getNewDoc('Payment', {
    party: 'Khách Thường',
    date: day('2026-05-08'),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: accountName('131'),
    paymentAccount: accountName('1111'),
    amount: fyo.pesa(100000),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(100000),
  });
  await pay.sync();
  await post(pay);
  const after = await fyo.doc.getDoc('SalesInvoice', inv.name!, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    [
      toCalendarDate(after.dueDate as Date),
      (after.outstandingAmount as Any).float,
    ],
    [null, 0],
    'paid (re-synced by the payment): still no due date'
  );
  t.equal(
    approvalHash(after, 'submit'),
    hashBefore,
    'its content hash is what it was'
  );

  const termed = await sale('Khách Ba Mươi', '2026-05-07');
  t.equal(await stored(termed), '2026-06-06', 'a sale on 30 days: due 06-06');
  await post(termed);
  const posted = await fyo.doc.getDoc('SalesInvoice', termed.name!, {
    skipDocumentCache: true,
  });
  const ret = (withReturnReason(await (posted as Any).getReturnDoc())) as Doc;
  // Saved as made (no edit that would recompute it): nothing is copied.
  await ret.sync();
  t.equal(
    await stored(ret),
    null,
    'its return, saved as made: no due date (not copied, not computed)'
  );
  await ret.set('dueDate', day('2026-06-30'));
  const err = await refused(() => ret.sync());
  t.ok(err.message.includes('A return has no due date'), err.message);
  await clearDefault('salesPaymentTermDays');
});

test('cleanup', async () => {
  await fyo.close();
});
