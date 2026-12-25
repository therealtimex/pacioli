/**
 * Issue 328: only a rejected cancel may be asked for again. A rejected
 * posting, sign-off, budget or batch is refused word for word as in v0.4.55:
 * this spec passes there too.
 *
 * All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { setPurchaseOrderApprovalAbove } from '../selfApproval';
import { OWNER, refusal, withCompany } from './rulesCompany359';

withCompany('328: a sign-off, a budget and a posting', async (t, c) => {
  await setPurchaseOrderApprovalAbove(c.fyo, {
    value: '50.00',
    ...OWNER,
    reason: 'synthetic',
  });
  const order = (
    await c.tool('create_draft_purchase_order', {
      party: 'Seller',
      date: '2026-03-02',
      items: [{ item: 'Service', quantity: 1, rate: '70.00', tax: null }],
    })
  ).name as string;
  await c.tool('set_budget', {
    name: 'Plan 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    lines: [
      {
        account: await c.leaf({ rootType: 'Expense' }),
        period: '2026-01',
        amount: '900.00',
      },
    ],
  });
  for (const [schemaName, name, more] of [
    ['PurchaseOrder', order, { action: 'confirm' }],
    ['Budget', 'Plan 2026', {}],
    ['SalesInvoice', await c.sale(50), {}],
  ] as const) {
    const id = await c.ask(name, schemaName, more);
    await c.decide(id, 'owner', 'reject');
    const e = await refusal(() => c.ask(name, schemaName, more));
    t.deepEqual(
      [e.code, e.message, Object.keys(e.details)],
      [
        'APPROVAL_REJECTED',
        `name: ${schemaName} ${name} with this exact content was rejected in ${id} by human-1 (checked). Tell the Human why it was rejected. Change the draft before asking again; only if the Human says nothing in it is wrong, discard it and make it again.`,
        ['field', 'approvalId', 'contentHash'],
      ],
      schemaName
    );
  }
});

withCompany('328: a batch', async (t, c) => {
  const names = [await c.sale(50), await c.sale(60)];
  const batch = await c.askAll(...names);
  await c.decideAll(batch.id, 'owner', 'reject');
  const gate = await refusal(() => c.post(names[0]));
  const again = await refusal(() => c.askAll(...names));
  t.deepEqual(
    [gate.code, gate.message, again.code],
    [
      'APPROVAL_REQUIRED',
      `SalesInvoice ${names[0]} has no submit approval. Call request_approval { schemaName: "SalesInvoice", name: "${names[0]}" }; an approver must approve it before submit_document can post it. (or include it in request_batch_approval). Nothing was posted.`,
      'accepted',
    ],
    'its documents don’t post, and a new batch may be asked for'
  );
});

test('328: teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
