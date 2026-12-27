/**
 * Issue 245: a payment whose write-off goes onto a cash, bank, receivable or
 * payable account says so beside the draft and its approval. The account is
 * set as an older company file has it: no tool sets one any more. Live and
 * not signed, never a refusal. Synthetic (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { withWriteOffOnto } from '../writeOffOnto';
import { closingTest, returnsCompany } from './returnsWithin';
import { Any, closeAll, TOKEN } from './vatCompany287';

const PAY = 'Payment';
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

closingTest(
  'a write-off onto cash, or what a customer or supplier owes',
  async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    const c = await returnsCompany('Singapore');
    const { fyo } = c;
    const leaf = async (accountType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountType, isGroup: false },
        })) as { name: string }[]
      )[0].name;
    const accounts: Record<string, string> = {};
    for (const k of ['Cash', 'Bank', 'Receivable', 'Payable'])
      accounts[k] = await leaf(k);
    const [expense] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
    })) as { name: string }[];
    /** As an older file has it, past the tool's own check. */
    const onto = async (account: string) => {
      fyo.singles.AccountingSettings!.writeOffAccount = account;
      await fyo.db.update('AccountingSettings', { writeOffAccount: account });
    };
    const http = async (handler: Any, query: Any) =>
      (
        await handler(
          {
            method: 'GET',
            query: {},
            body: null,
            headers: { authorization: `Bearer ${TOKEN}` },
            ...query,
          },
          { getFyo: () => fyo }
        )
      ).payload;
    const approvalPage = async (id: string) =>
      (await http(handleApprovalsRequest, { id })).approval;
    const batchPage = async (id: string) =>
      (await http(handleApprovalsRequest, { id, query: { items: '1' } })).batch;
    const documentPage = async (name: string) =>
      (
        await http(handleViewRequest, {
          route: 'document',
          params: { schemaName: PAY, name },
        })
      ).document;

    const pay = async (side: 'sales' | 'purchase', writeoff?: string) => {
      const invoice = await c.post([{ quantity: 1, rate: 100 }], {
        purchase: side === 'purchase',
      });
      return c.call('create_draft_payment', {
        invoiceType: invoice.schemaName,
        invoice: invoice.name,
        amount: '100',
        cashAccount: accounts.Cash,
        paymentMethod: 'Cash',
        date: '2026-11-05',
        ...(writeoff ? { writeoff } : {}),
      });
    };

    /** What the received payment would post to an account now. */
    const net = async (account: string) => {
      const doc = (await fyo.doc.getDoc(PAY, inName)) as Any;
      const { entries } = await doc.getPosting();
      return entries
        .filter((e: Any) => e.account === account)
        .reduce((sum: number, e: Any) => sum + e.debit.sub(e.credit).float, 0);
    };
    // The condition itself: what each posts, and what is said of it.
    await onto(accounts.Cash);
    const received = await pay('sales', '3');
    const paid = await pay('purchase', '4');
    const [inName, outName] = [received.payment.name, paid.payment.name];
    t.deepEqual(
      [received.writeOffOnto?.kind, received.writeOffOnto?.amount],
      ['cash', '3.00'],
      "the draft's answer"
    );
    for (const [type, kind, onReceipt, onPayment] of [
      ['Cash', 'cash', true, false],
      ['Bank', 'cash', true, false],
      ['Receivable', 'receivable', true, false],
      ['Payable', 'payable', false, true],
    ] as const) {
      await onto(accounts[type]);
      const view = async (name: string) =>
        (await withWriteOffOnto(fyo, { schemaName: PAY, name })).writeOffOnto;
      const [a, b] = [await view(inName), await view(outName)];
      t.deepEqual(
        [a?.account, a?.kind, a?.amount, a?.tooHigh],
        [accounts[type], kind, '3.00', onReceipt],
        `${type}: received`
      );
      t.deepEqual([b?.kind, b?.amount, b?.tooHigh], [kind, '4.00', onPayment]);
      // With the write-off there, that account has 3 more than without it.
      const on = await net(accounts[type]);
      await onto(expense.name);
      t.equal(on - (await net(accounts[type])), 3, `${type}: it posts there`);
    }
    // An older payment's stored type can be the wrong way round (issue 271).
    await onto(accounts.Cash);
    await fyo.db.update(PAY, { name: inName, paymentType: 'Pay' });
    t.equal(
      (await withWriteOffOnto(fyo, { schemaName: PAY, name: inName }))
        .writeOffOnto?.tooHigh,
      true,
      'read from the accounts, as posting does'
    );
    await fyo.db.update(PAY, { name: inName, paymentType: 'Receive' });

    // Each page, and nothing signed.
    const asked = (
      await c.call('request_approval', { schemaName: PAY, name: inName })
    ).approval;
    const want = asked.writeOffOnto;
    t.ok(
      /Ask the Human which expense or income account/.test(want?.note ?? '')
    );
    const page = await approvalPage(asked.id);
    t.deepEqual(page.writeOffOnto, want, 'the approval page');
    t.notOk(
      JSON.stringify([page.snapshot]).includes('writeOffOnto'),
      'not in what is signed'
    );
    t.deepEqual((await documentPage(inName)).writeOffOnto, want, 'the draft');
    await onto(expense.name);
    await onto(accounts.Cash);
    t.equal(
      (await approvalPage(asked.id)).contentHash,
      page.contentHash,
      'the same hash'
    );
    const plain = await pay('sales');
    t.notOk('writeOffOnto' in plain, 'no write-off: nothing');
    const { batch } = await c.call('request_batch_approval', {
      documents: [outName, plain.payment.name].map((name) => ({
        schemaName: PAY,
        name,
      })),
    });
    const seen = (
      await invokeAgentTool(fyo, 'get_batch_approval', { id: batch.id })
    ).result as Any;
    t.deepEqual(
      [batch, seen].map((b) => b.writeOffsOnto?.map((w: Any) => w.name)),
      [[outName], [outName]],
      'the batch tools'
    );
    t.deepEqual(
      (await batchPage(batch.id)).writeOffsOnto?.map((w: Any) => [
        w.name,
        w.writeOffOnto.amount,
        w.writeOffOnto.tooHigh,
      ]),
      [[outName, '4.00', false]],
      'the batch: only the one that writes off'
    );
    t.deepEqual(
      await withWriteOffOnto(fyo, {
        schemaName: PAY,
        name: inName,
        action: 'cancel',
      }),
      {},
      'a cancel: nothing'
    );

    // It can still be approved and posted.
    await decideApproval(
      fyo,
      asked.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    const approved = await approvalPage(asked.id);
    t.equal(approved.effectiveStatus, 'approved', 'approved, not stale');
    await (await fyo.doc.getDoc(PAY, inName)).submit();
    t.notOk('writeOffOnto' in (await documentPage(inName)), 'posted: nothing');

    // The way out it names.
    await c.call('update_accounting_settings', {
      writeOffAccount: expense.name,
    });
    t.notOk('writeOffsOnto' in (await batchPage(batch.id)), 'set right: quiet');

    await onto(accounts.Cash);
    t.ok((await batchPage(batch.id)).writeOffsOnto, 'and back again');
    await http(handleApprovalsRequest, {
      method: 'POST',
      id: batch.id,
      action: 'decide',
      body: {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'the wrong account',
      },
    });
    const decided = await batchPage(batch.id);
    t.equal(decided.status, 'rejected');
    t.notOk('writeOffsOnto' in decided, 'decided: nothing');
    t.end();
  }
);

test('close', async (t) => {
  await closeAll();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
