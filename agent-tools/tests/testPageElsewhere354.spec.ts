/**
 * Issue 354: a batch of invoices in a company outside Vietnam opens as it
 * did: its invoices have no series or number of a tax authority, so nothing
 * of that is read or said. Made-up company.
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
type Any = any;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('354: a batch of invoices outside Vietnam', async (t) => {
  await fyo.doc
    .getNewDoc('Item', { name: 'Advice', rate: 100, for: 'Both' })
    .sync();
  const documents: { schemaName: string; name: string }[] = [];
  for (const [schemaName, role, account] of [
    [ModelNameEnum.SalesInvoice, 'Customer', 'Debtors'],
    [ModelNameEnum.PurchaseInvoice, 'Supplier', 'Creditors'],
  ]) {
    t.notOk(fyo.getField(schemaName, 'invoiceSeries'), `${schemaName}: none`);
    await fyo.doc
      .getNewDoc('Party', { name: role, role, defaultAccount: account })
      .sync();
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: role,
      account,
      date: new Date('2026-01-05T00:00:00'),
    }) as Any;
    await doc.append('items', { item: 'Advice', quantity: 1, rate: 100 });
    await doc.sync();
    documents.push({ schemaName, name: doc.name });
  }
  const { batch } = (
    (await invokeAgentTool(fyo, 'request_batch_approval', {
      idempotencyKey: 'elsewhere354-1',
      agentId: 'books-agent',
      reason: 'made-up company',
      documents,
    })) as Any
  ).result;
  const view = (await describeBatch(fyo, (await getBatch(fyo, batch.id))!, {
    checkCurrent: true,
  })) as Any;
  t.equal(view.documents, 2);
  t.notOk(view.staleCauses?.length, 'no cause: nothing has changed');
});

closeTestFyo(fyo, __filename);
