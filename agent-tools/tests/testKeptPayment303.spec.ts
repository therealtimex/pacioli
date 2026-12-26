/**
 * Issue 303: a payment object that is kept after the act of the invoice it
 * was posted for. Inside that act Pacioli's gate refuses it, whatever
 * approvals there are. Afterwards the link is gone, and it is asked about as
 * the same payment read from the file: it posts with its own approval for its
 * content, and not without one, nor with one for another content.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { derivePosting, inPostingAct } from 'models/posting/gate';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const TOKEN = 'test-approver-token-0123456789abcdef';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

let seq = 0;

async function payment() {
  const doc = fyo.doc.getNewDoc('Payment', {
    party: 'Kept Payer',
    paymentType: 'Receive',
    date: parseCalendarDate('2026-03-10'),
    account: 'Debtors',
    paymentAccount: 'Cash',
    amount: fyo.pesa(50),
    paymentMethod: 'Cash',
  });
  await doc.sync();
  return doc;
}

async function approved(doc: Doc) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { result } = (await invokeAgentTool(fyo, 'request_approval', {
    idempotencyKey: `kept-payment-${++seq}`,
    agentId: 'test-agent',
    reason: 'unit test',
    schemaName: 'Payment',
    name: doc.name,
  })) as any;
  await decideApproval(
    fyo,
    result.approval.id as string,
    {
      decision: 'approve',
      approverId: 'test-approver',
      approverKind: 'human',
      reason: 'approved in test',
    },
    TOKEN
  );
}

async function submitted(doc: Doc) {
  const rows = async () =>
    (
      await fyo.db.getAllRaw('AccountingLedgerEntry', {
        filters: { referenceName: doc.name! },
      })
    ).length;
  const code = await doc.submit().then(
    () => 'posted',
    (error: { code?: string }) => String(error.code ?? error)
  );
  return [code, await rows()];
}

test('303 kept payment: set up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await fyo.doc
    .getNewDoc('Party', { name: 'Kept Payer', role: 'Customer' })
    .sync();
  t.pass('a customer');
});

test('303 kept payment: after the act, its own approval decides', async (t) => {
  const invoice = fyo.doc.getNewDoc('SalesInvoice', { party: 'Kept Payer' });
  const kept = await payment();
  await approved(kept);
  await inPostingAct(invoice, () => {
    derivePosting(kept, invoice);
    return Promise.resolve();
  });
  t.deepEqual(await submitted(kept), ['posted', 2], 'with its own: posted');

  const without = await payment();
  await inPostingAct(invoice, () => {
    derivePosting(without, invoice);
    return Promise.resolve();
  });
  t.deepEqual(
    await submitted(without),
    ['APPROVAL_REQUIRED', 0],
    'without one: refused'
  );

  const other = await payment();
  await approved(other);
  await inPostingAct(invoice, () => {
    derivePosting(other, invoice);
    return Promise.resolve();
  });
  await other.set('amount', fyo.pesa(60));
  t.deepEqual(
    await submitted(other),
    ['APPROVAL_STALE', 0],
    'with one for another content: refused'
  );
});

test('303 kept payment: the same, read from the file', async (t) => {
  const read = async (doc: Doc) =>
    fyo.doc.getDoc('Payment', doc.name!, { skipDocumentCache: true });
  const first = await payment();
  await approved(first);
  t.deepEqual(await submitted(await read(first)), ['posted', 2], 'with it');
  t.deepEqual(
    await submitted(await read(await payment())),
    ['APPROVAL_REQUIRED', 0],
    'without it'
  );
});

closeTestFyo(fyo, __filename);
