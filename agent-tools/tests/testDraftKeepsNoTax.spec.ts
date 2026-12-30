/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A draft saved without tax, whose item gets a default tax afterwards: what
 * approval is asked for, and what posts, is the draft as it was saved. Through
 * the agent's tools, and at the till. Synthetic (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { shop } from './tillPrices325';
import { closeAll, make, TOKEN } from './vatCompany287';
import type { Any } from './vatCompany287';

const DATE = '2026-08-05';
const atTill = shop(__filename);

test('invoices, a quote and a recurring draft, taxed after the draft', async (t) => {
  const c = await make(null);
  let n = 0;
  const item = async () => {
    const name = `Việc ${++n}`;
    await c.write('create_item', {
      ...{ name, for: 'Both', itemType: 'Service', tax: null },
      ...{ incomeAccount: c.acc('5113'), expenseAccount: c.acc('6422') },
    });
    return name;
  };
  const line = (name: string) => ({
    ...{ item: name, quantity: 1, rate: '20000', tax: null },
  });
  const taxed = (name: string, isSale: boolean) =>
    c.write('update_item', { name, tax: isSale ? 'VAT-10-OUT' : 'VAT-10-IN' });
  const seen = async (schemaName: string, name: string) => {
    const doc: Any = await c.doc(schemaName, name);
    return [doc.grandTotal.float, doc.items[0].tax || null, !!doc.submitted];
  };
  const make1 = {
    SalesInvoice: ['create_draft_sales_invoice', 'KH'],
    PurchaseInvoice: ['create_draft_purchase_invoice', 'NCC'],
  };
  for (const [schemaName, [tool, party]] of Object.entries(make1))
    for (const when of ['before the request', 'once it is approved']) {
      const name = await item();
      const draft = await c.write(tool, {
        ...{ party, date: DATE, items: [line(name)] },
      });
      const its = { schemaName, name: draft.name };
      const isBefore = when === 'before the request';
      if (isBefore) await taxed(name, schemaName === 'SalesInvoice');
      const { approval } = await c.write('request_approval', its);
      await decideApproval(
        c.fyo,
        approval.id,
        {
          ...{ decision: 'approve', approverId: 'Chủ' },
          ...{ approverKind: 'human', reason: 'ok' },
        },
        TOKEN
      );
      if (!isBefore) await taxed(name, schemaName === 'SalesInvoice');
      await c.write('submit_document', its);
      t.deepEqual(
        [approval.snapshot?.grandTotal, await seen(schemaName, draft.name)],
        ['20000.00', [20000, null, true]],
        `${schemaName}, ${when}: asked and posted as drafted`
      );
    }

  const quoted = await item();
  const quote = await c.write('create_draft_quote', {
    ...{ party: 'KH', date: DATE, items: [line(quoted)] },
  });
  await taxed(quoted, true);
  const doc: Any = await c.doc('SalesQuote', quote.name);
  await doc.runFormulas();
  t.equal(doc.grandTotal.float, 20000, 'a quote');

  const monthly = await item();
  await c.write('create_recurring_template', {
    ...{ name: 'Hằng tháng', documentType: 'SalesInvoice' },
    body: { party: 'KH', items: [line(monthly)] },
    ...{ frequency: 'monthly', dayOfMonth: 1, startDate: '2026-08-01' },
  });
  const due = await c.write('draft_due_recurring', { asOf: '2026-08-01' });
  await taxed(monthly, true);
  const name = due.drafted[0].name as string;
  await c.post('SalesInvoice', name);
  t.deepEqual(
    await seen('SalesInvoice', name),
    [20000, null, true],
    'recurring'
  );
  await closeAll();
  t.end();
});

test('a sale in an open till session posts as it was paid', async (t) => {
  const c = atTill;
  await c.setup();
  const name = await c.item();
  const session = await c.open();
  const sale = await c.sell(session, [[name, 1]]);
  await c.write('update_item', { name, tax: 'VAT-10-OUT' });
  const batch = await c.close(session);
  const decided = await c.decide(batch);
  t.equal(decided.status, 200, 'approved');
  await c.post(batch);
  t.deepEqual(await c.booked(sale), {
    ...{ total: 100000, income: 100000, posted: true },
  });
  await c.cleanup();
  t.end();
});
