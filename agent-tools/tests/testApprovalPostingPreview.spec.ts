/**
 * Pacioli (lead core2-task r13 item 1): a single approval signs what it
 * posts. `request_approval` stores the draft's posting (postingOf) on the
 * AgentApproval; the decision signs it (v4 for an agent's request, v5 for
 * one drafted in the approval UI); the decision and the gate refuse a draft
 * that posts differently than requested, with the batches' APPROVAL_STALE
 * message; a new request posts. Approvals stored before (no posting) verify
 * and post as before: their signature payload is v2 / v3 byte for byte.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { createHmac } from 'crypto';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  approvalHash,
  decideApproval,
  getApproval,
  loadProjected,
  requestApproval,
  signatureValid,
} from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { postingOf, requestPostingOf } from '../postingPreview';
import { canonical } from '../store';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-single-preview-0123';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'single-preview-agent', reason: 'single preview test' };
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `single-preview-${tool}-${++seq}`,
    ...who,
    ...input,
  });
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return err as AgentToolError;
  }
  throw new Error('not refused');
};
const decide = (id: string, approverKind: 'human' | 'delegate' = 'human') =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: approverKind === 'human' ? 'human-1' : 'lead-delegate',
      approverKind,
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
const request = async (doc: Doc) =>
  (await write('request_approval', {
    schemaName: doc.schemaName,
    name: doc.name,
  })) as { approval: Any; alreadyRequested: boolean; superseded: string[] };
const submit = (doc: Doc) =>
  write('submit_document', { schemaName: doc.schemaName, name: doc.name });
const writeOff = async (code: string) =>
  await fyo.singles.AccountingSettings!.setAndSync({
    writeOffAccount: accountName(code),
  });
const posted = async (name: string) =>
  (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
const isSubmitted = async (doc: Doc) =>
  Number(await fyo.getValue(doc.schemaName, doc.name!, 'submitted')) === 1;

/** The signature payload exactly as v2 / v3 were before r13. */
function legacySignature(a: Any): string {
  const v2 = {
    decisionReason: a.decisionReason,
    id: a.id,
    schemaName: a.schemaName,
    name: a.name,
    contentHash: a.contentHash,
    status: a.status,
    approverId: a.approverId,
    approverKind: a.approverKind,
    decidedAt: a.decidedAt,
  };
  const payload = a.draftedBy
    ? canonical({
        v: 3,
        ...v2,
        draftedBy: a.draftedBy,
        selfApproved: a.selfApproved === true,
      })
    : canonical({ v: 2, ...v2 });
  return createHmac('sha256', APPROVER_TOKEN).update(payload).digest('hex');
}

/** As an approval was stored before r13: no posting. */
const stripPosting = async (id: string) =>
  await fyo.db.update('AgentApproval', { name: id, posting: null } as Any);

let invoiceNo = 0;
/** A posted 100,000 sale and a draft receipt of it with a 1,000 write-off. */
async function paymentWithWriteOff(date: string): Promise<Doc> {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Duyệt',
    date: day(date),
  });
  await inv.append('items', {
    item: 'Dịch vụ Duyệt',
    quantity: 1,
    rate: fyo.pesa(100000),
  });
  await inv.sync();
  invoiceNo++;
  await request(inv).then((r) => decide(r.approval.id));
  await submit(inv);
  const pay = fyo.doc.getNewDoc('Payment', {
    party: 'Khách Duyệt',
    date: day(date),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: accountName('131'),
    paymentAccount: accountName('1111'),
    amount: fyo.pesa(99000),
    writeoff: fyo.pesa(1000),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(100000),
  });
  await pay.sync();
  return pay;
}

test('masters', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Duyệt',
      rate: fyo.pesa(100000),
      for: 'Both',
      incomeAccount: accountName('5113-05'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Duyệt',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await writeOff('811');
  t.pass('a service item, a customer, write-off account 811');
});

test('a request stores what the draft posts, exact (the write-off on 811); the content hash and snapshot are as before', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-05');
  const { approval } = await request(pay);
  const record = (await getApproval(fyo, approval.id))!;
  const doc = await loadProjected(fyo, 'Payment', pay.name!);
  t.deepEqual(
    record.posting,
    await postingOf(doc),
    'the stored posting is postingOf(the draft)'
  );
  t.deepEqual(
    approval.posting.find((l: Any) => l.account === accountName('811')),
    {
      account: accountName('811'),
      party: 'Khách Duyệt',
      debit: '1000.00',
      credit: '0.00',
    },
    'get_approval shows it: Dr 811 1,000 (the write-off), which the content does not hold'
  );
  t.equal(
    record.contentHash,
    approvalHash(doc, 'submit'),
    'the content hash is the content alone, as before'
  );
  t.notOk(
    'posting' in record.snapshot,
    'and the snapshot (what the hash covers) carries no posting'
  );
  t.equal(approval.postsDifferently, null, 'it posts what was requested');

  await decide(approval.id);
  const decided = (await getApproval(fyo, approval.id))!;
  t.ok(signatureValid(APPROVER_TOKEN, decided), 'the decision verifies');
  t.notEqual(
    decided.signature,
    legacySignature(decided),
    'and it is not the v2 payload: the posting is signed (v4)'
  );
  await submit(pay);
  t.ok(await isSubmitted(pay), 'posted');
  t.ok(
    (await posted(pay.name!)).some(
      (l) => l.account === accountName('811') && Number(l.debit) === 1000
    ),
    'with the write-off on 811, as approved'
  );
});

test('the write-off account changed after the decision: refused at posting, naming the account, approved vs now; a new request posts', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-06');
  const { approval } = await request(pay);
  await decide(approval.id);
  await writeOff('64227');
  const err = await refused(() => submit(pay));
  t.deepEqual(
    [err.code, err.details?.field, err.details?.approvalId],
    ['APPROVAL_STALE', 'name', approval.id],
    "APPROVAL_STALE, field 'name', naming the approval"
  );
  t.ok(
    err.message.startsWith(
      `Payment ${pay.name} posts differently than approved in approval ${approval.id}: `
    ) &&
      /approved, .* now\./.test(err.message) &&
      err.message.includes('request approval again'),
    `the batches' message, for a single approval: ${err.message}`
  );
  t.ok(
    [accountName('64227'), accountName('811')].includes(
      (err.details as Any)?.difference?.account
    ),
    'the differing account is the write-off account (811 → 64227)'
  );
  t.notOk(await isSubmitted(pay), 'nothing posted');
  t.equal((await posted(pay.name!)).length, 0, 'no ledger rows');
  const shown = await read('get_approval', { id: approval.id });
  t.deepEqual(
    [shown.status, shown.effectiveStatus, shown.current],
    ['approved', 'stale', true],
    'get_approval: approved, effectively stale (the content still matches)'
  );
  t.ok(shown.postsDifferently?.account, 'and names the first differing line');
  t.equal(shown.postingChecked, true, 'the detail checks the posting');
  const listed = (
    await read('list_approvals', { schemaName: 'Payment', name: pay.name })
  ).approvals.find((a: Any) => a.id === approval.id);
  t.deepEqual(
    [
      listed.postingChecked,
      listed.postsDifferently,
      listed.posting?.length > 0,
    ],
    [false, null, true],
    'the list skips the posting check (agent-dev note 1), and says so; it still carries the posting'
  );

  const again = await request(pay);
  t.notEqual(
    again.approval.id,
    approval.id,
    'a new request is a new approval (the old one no longer posts what it was approved for)'
  );
  t.equal(again.alreadyRequested, false, 'not returned as already requested');
  const pending = await refused(() => submit(pay));
  t.equal(
    pending.code,
    'APPROVAL_PENDING',
    'before its decision: pending (the newer request), not stale'
  );
  await decide(again.approval.id);
  await submit(pay);
  t.ok(await isSubmitted(pay), 'approved and posted');
  t.ok(
    (await posted(pay.name!)).some(
      (l) => l.account === accountName('64227') && Number(l.debit) === 1000
    ),
    'with the write-off on 64227, as the new approval previewed'
  );
  t.equal(
    (await getApproval(fyo, approval.id))!.consumedAt,
    null,
    'the old approval was not used'
  );
  await writeOff('811');
});

test('the write-off account changed before the decision: approving is refused, naming the account', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-07');
  const { approval } = await request(pay);
  await writeOff('64227');
  const err = await refused(() => decide(approval.id));
  t.deepEqual(
    [err.code, err.details?.field],
    ['APPROVAL_STALE', 'id'],
    'APPROVAL_STALE on the decision'
  );
  t.ok(
    err.message.includes(
      `posts differently than when approval ${approval.id} was requested`
    ) && err.message.includes('Nothing was approved'),
    err.message
  );
  t.equal(
    (await getApproval(fyo, approval.id))!.status,
    'pending',
    'still pending, undecided'
  );
  await writeOff('811');
  await decide(approval.id);
  await submit(pay);
  t.ok(
    await isSubmitted(pay),
    'once it posts what was requested again, it is approved and posts'
  );
});

test('a stored posting edited or removed after the decision does not verify', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-08');
  const { approval } = await request(pay);
  await decide(approval.id);
  const record = (await getApproval(fyo, approval.id))!;
  await fyo.db.update('AgentApproval', {
    name: approval.id,
    posting: JSON.stringify(
      record.posting!.map((l) =>
        l.account === accountName('811') ? { ...l, debit: '100.00' } : l
      )
    ),
  } as Any);
  t.notOk(
    signatureValid(APPROVER_TOKEN, (await getApproval(fyo, approval.id))!),
    'edited: the signature fails'
  );
  t.equal(
    (await refused(() => submit(pay))).code,
    'APPROVAL_INVALID',
    'and the gate refuses it'
  );
  await stripPosting(approval.id);
  t.notOk(
    signatureValid(APPROVER_TOKEN, (await getApproval(fyo, approval.id))!),
    'removed (to pass as an approval from before): the signature fails'
  );
  t.equal(
    (await refused(() => submit(pay))).code,
    'APPROVAL_INVALID',
    'and the gate refuses it'
  );
  t.notOk(await isSubmitted(pay), 'nothing posted');
});

test('an approval stored before (RTA-shaped: an agent request, no posting, decided by a Delegate) verifies as v2 byte for byte and posts unchanged', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-09');
  const { approval } = await request(pay);
  await stripPosting(approval.id);
  const again = await request(pay);
  t.deepEqual(
    [again.approval.id, again.alreadyRequested],
    [approval.id, true],
    'a re-request returns it, as before'
  );
  await decide(approval.id, 'delegate');
  const decided = (await getApproval(fyo, approval.id))!;
  t.equal(decided.posting, null, 'no posting stored');
  t.equal(
    decided.signature,
    legacySignature(decided),
    'its signature is the v2 payload, byte for byte'
  );
  const shown = await read('get_approval', { id: approval.id });
  t.deepEqual(
    [shown.effectiveStatus, shown.posting, shown.postsDifferently],
    ['approved', null, null],
    'get_approval: approved, no posting, nothing to compare'
  );
  // As before r13, what it posts is not checked: the write-off account is
  // outside the content.
  await writeOff('64227');
  await submit(pay);
  t.ok(await isSubmitted(pay), 'posted, as before');
  t.ok(
    (await posted(pay.name!)).some(
      (l) => l.account === accountName('64227') && Number(l.debit) === 1000
    ),
    'on the write-off account of the day, as before'
  );
  await writeOff('811');
});

test('an approval drafted in the approval UI and stored before (no posting) verifies as v3 byte for byte; one stored now is v5', async (t) => {
  const old = await paymentWithWriteOff('2026-10-10');
  const a = await requestApproval(fyo, {
    schemaName: 'Payment',
    name: old.name!,
    agentId: 'approval-ui',
    reason: 'a UI draft',
    key: `ui-${++seq}`,
    draftedBy: 'Thu Ngân',
  });
  await stripPosting(a.record.id);
  await decide(a.record.id);
  const v3 = (await getApproval(fyo, a.record.id))!;
  t.deepEqual(
    [v3.draftedBy, v3.posting],
    ['Thu Ngân', null],
    'a UI request, no posting'
  );
  t.equal(
    v3.signature,
    legacySignature(v3),
    'its signature is the v3 payload, byte for byte'
  );
  t.ok(signatureValid(APPROVER_TOKEN, v3), 'and verifies');

  const now = await paymentWithWriteOff('2026-10-11');
  const b = await requestApproval(fyo, {
    schemaName: 'Payment',
    name: now.name!,
    agentId: 'approval-ui',
    reason: 'a UI draft',
    key: `ui-${++seq}`,
    draftedBy: 'Thu Ngân',
  });
  t.ok(b.record.posting?.length, 'a UI request stores its posting too');
  await decide(b.record.id);
  const v5 = (await getApproval(fyo, b.record.id))!;
  t.ok(signatureValid(APPROVER_TOKEN, v5), 'it verifies');
  t.notEqual(
    v5.signature,
    legacySignature(v5),
    'and it is not the v3 payload: the posting is signed (v5)'
  );
});

test('a cancel approval stores no posting, and cancels', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-12');
  await request(pay).then((r) => decide(r.approval.id));
  await submit(pay);
  const req = await write('request_approval', {
    schemaName: 'Payment',
    name: pay.name,
    action: 'cancel',
  });
  t.equal(req.approval.posting, null, 'no posting on a cancel');
  await decide(req.approval.id);
  const live = await read('get_approval', { id: req.approval.id });
  t.deepEqual(
    [live.effectiveStatus, live.unused],
    ['approved', null],
    'verifier-2 r42 note 3: an approved cancel of a still-posted document is live, not unused'
  );
  await write('cancel_document', { schemaName: 'Payment', name: pay.name });
  t.equal(
    Number(await fyo.getValue('Payment', pay.name!, 'cancelled')),
    1,
    'cancelled'
  );
});

test("verifier-2 r41 note 1: an approved approval that the document posted past is 'unused', naming the approval it posted under; a discarded draft's too", async (t) => {
  const pay = await paymentWithWriteOff('2026-10-13');
  const a1 = (await request(pay)).approval.id as string;
  await decide(a1);
  await writeOff('64227');
  const a2 = (await request(pay)).approval.id as string;
  await decide(a2);
  await writeOff('811');
  await submit(pay);
  t.equal(
    (await getApproval(fyo, a1))!.consumedAt !== null,
    true,
    'posted under A1 (811 again): the gate passed over A2'
  );
  const shown = await read('get_approval', { id: a2 });
  t.deepEqual(
    [
      shown.status,
      shown.effectiveStatus,
      shown.unused?.because,
      shown.unused?.by,
    ],
    ['approved', 'unused', 'posted', a1],
    'A2: approved, effectively unused, posted under A1'
  );
  t.ok(
    shown.unused.message ===
      `Not used: Payment ${pay.name} was posted under approval ${a1}.`,
    shown.unused.message
  );
  t.ok(
    signatureValid(APPROVER_TOKEN, (await getApproval(fyo, a2))!),
    'read-side only: its row and signature are unchanged'
  );
  const listed = (
    await read('list_approvals', { schemaName: 'Payment', name: pay.name })
  ).approvals;
  t.deepEqual(
    listed.map((a: Any) => [a.id, a.effectiveStatus]).sort(),
    [
      [a1, 'posted'],
      [a2, 'unused'],
    ].sort(),
    'the list says the same'
  );

  const gone = await paymentWithWriteOff('2026-10-14');
  const a3 = (await request(gone)).approval.id as string;
  await decide(a3);
  await gone.delete();
  const discarded = await read('get_approval', { id: a3 });
  t.deepEqual(
    [discarded.effectiveStatus, discarded.unused?.because],
    ['unused', 'discarded'],
    'a draft deleted after its approval: unused, discarded'
  );
  const pending = await paymentWithWriteOff('2026-10-15');
  const a4 = (await request(pending)).approval.id as string;
  t.deepEqual(
    [
      (await read('get_approval', { id: a4 })).unused,
      (await read('get_approval', { id: a4 })).effectiveStatus,
    ],
    [null, 'pending'],
    'a pending approval of a draft is not unused'
  );
  await pending.delete();
});

test('verifier-2 r41 note 2: a missing write-off or round-off account at the request is VALIDATION_ERROR naming the field and the setting', async (t) => {
  const pay = await paymentWithWriteOff('2026-10-16');
  const settings = fyo.singles.AccountingSettings!;
  await fyo.db.delete('AccountingSettings', 'writeOffAccount');
  await settings.load();
  t.notOk(settings.writeOffAccount, 'no write-off account');
  const single = await refused(() => request(pay));
  t.deepEqual(
    [single.code, single.details?.field, single.details?.setting],
    [
      'VALIDATION_ERROR',
      'writeOffAccount',
      'AccountingSettings.writeOffAccount',
    ],
    'request_approval: VALIDATION_ERROR on writeOffAccount'
  );
  t.ok(
    single.message.includes('Accounting Settings → Write Off Account'),
    single.message
  );
  const batch = await refused(() =>
    write('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name: pay.name }],
    })
  );
  t.deepEqual(
    [batch.code, batch.details?.field],
    ['VALIDATION_ERROR', 'writeOffAccount'],
    'request_batch_approval: the same'
  );
  await writeOff('811');
  t.ok((await request(pay)).approval.id, 'set again, it is requested');

  // The round-off account: the core's own refusal (LedgerPosting), from a
  // posting that needs it. No document rounds today (Spike 02 made invoice
  // amounts exact), so the draft's getPosting asks for it directly.
  const roundOff = settings.roundOffAccount as string;
  await fyo.db.delete('AccountingSettings', 'roundOffAccount');
  await settings.load();
  (pay as Any).getPosting = async () => {
    await new LedgerPosting(pay as Any, fyo)._getRoundOffAccount();
    return null;
  };
  const round = await refused(() => requestPostingOf(pay));
  t.deepEqual(
    [round.code, round.details?.field],
    ['VALIDATION_ERROR', 'roundOffAccount'],
    'the round-off account: VALIDATION_ERROR on roundOffAccount'
  );
  t.ok(
    round.message.includes('Accounting Settings → Round Off Account'),
    round.message
  );
  await settings.setAndSync({ roundOffAccount: roundOff });
  t.deepEqual(
    await requestPostingOf(pay),
    [],
    'set again, the core no longer refuses (this stub posts nothing)'
  );
  delete (pay as Any).getPosting;
  await pay.delete();
});

test('summary', async (t) => {
  t.ok(invoiceNo > 0, `${invoiceNo} synthetic sales posted`);
});

test('cleanup', async () => {
  await fyo.close();
});
