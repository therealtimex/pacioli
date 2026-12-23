/**
 * Issue 293, part 1: where the purchases not paid by bank are named: on a
 * draft payment, its approval, a batch, both returns and the tax calendar.
 * Nothing signed holds it and no figure counts it. Synthetic (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { payByBankNow, vatNotByBank } from '../notByBank';
import { handleViewRequest } from '../viewHttp';
import { Any, closeAll, LINE, make, PI, TOKEN } from './vatCompany287';

test('293: the answers', async (t) => {
  const c = await make(null, {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const http = async (query: Any) =>
    (
      (await handleApprovalsRequest(
        {
          method: 'GET',
          query: {},
          headers: { authorization: `Bearer ${TOKEN}` },
          ...query,
        } as Any,
        { getFyo: () => c.fyo } as Any
      )) as Any
    ).payload;
  const bill = async (net: string, due: string) => {
    const { name } = await c.bill({
      items: [{ ...LINE, rate: net }],
      dueDate: due,
    });
    await c.post(PI, name);
    return name as string;
  };
  const figures = async () => {
    const vat = await c.read('get_vat_return', { period: '2026-08' });
    const cit = await c.read('get_cit_return', { year: 2026 });
    return JSON.stringify([
      vat.indicators.map((i: Any) => [i.id, i.value]),
      cit.indicators.map((i: Any) => [i.id, i.value]),
    ]);
  };
  const a = await bill('5000000', '2026-12-31');
  const b = await bill('6000000', '2026-12-31');
  const before = await figures();

  const pay = (invoice: string, amount: string) =>
    c.write('create_draft_payment', {
      invoiceType: PI,
      invoice,
      amount,
      date: '2026-08-06',
      cashAccount: c.acc('1111'),
      paymentMethod: 'Cash',
    });
  const one = await pay(a, '5500000');
  t.equal(Number(one.cashCost?.vat), 500000, 'on the draft’s own answer');
  const doc = { schemaName: 'Payment', name: one.payment.name };
  const { approval } = await c.write('request_approval', doc);
  t.equal(Number(approval.cashCost?.vat), 500000, 'on the request');
  t.equal(
    Number((await c.read('get_approval', { id: approval.id })).cashCost?.vat),
    500000,
    'on get_approval'
  );
  const page = (await http({ action: undefined, id: approval.id })).approval;
  t.equal(Number(page.cashCost?.cost), 5000000, 'on the approver’s page');
  t.notOk(
    JSON.stringify([page.snapshot, page.postingPreview ?? null]).includes(
      'cashCost'
    ),
    'and in nothing that is signed'
  );
  await decideApproval(
    c.fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await c.write('submit_document', doc);
  t.pass('approved and posted: nothing is refused');

  const two = await pay(b, '6600000');
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: 'Payment', name: two.payment.name }],
  });
  const costs = (x: Any) =>
    (x.cashCosts ?? []).map((r: Any) => [r.name, Number(r.cashCost.vat)]);
  const wanted = [[two.payment.name, 600000]];
  t.same(costs(batch), wanted, 'on a batch request');
  t.same(
    costs(await c.read('get_batch_approval', { id: batch.id })),
    wanted,
    'on get_batch_approval'
  );

  const vat = await c.read('get_vat_return', { period: '2026-08' });
  t.same(
    vat.notByBank.off.rows.map((r: Any) => [r.bill, Number(r.vat)]),
    [[a, 500000]],
    'on 01/GTGT: what is posted, not the draft'
  );
  const b4 = (await c.read('get_cit_return', { year: 2026 })).indicators.find(
    (i: Any) => i.id === 'B4'
  );
  t.same(
    [
      b4.notByBank.off.rows.map((r: Any) => [r.bill, Number(r.cost)]),
      b4.notByBankYearBefore.off.rows,
    ],
    [[[a, 5000000]], []],
    'beside B4, with the year before apart'
  );
  t.equal(await figures(), before, 'no figure of either return changed');

  const calendar = await c.read('get_tax_calendar', {
    asOf: '2026-12-31',
    horizon: '12months',
    vatFrequency: 'monthly',
  });
  t.same(
    calendar.notByBank?.periods,
    [
      {
        period: '2026-08',
        bills: 1,
        off: '500000',
        back: '0',
        toCheck: 0,
      },
      {
        period: '2026-12',
        bills: 1,
        off: '0',
        back: '0',
        toCheck: 0,
        inTime: { late: 0, soon: 1, total: '600000', payBy: '2026-12-31' },
      },
    ],
    'on the tax calendar, by VAT period'
  );
  const later = await c.read('get_tax_calendar', {
    asOf: '2027-01-31',
    horizon: '12months',
    vatFrequency: 'monthly',
  });
  t.same(
    later.notByBank?.periods.map((p: Any) => [p.period, p.off]),
    [
      ['2026-08', '500000'],
      ['2026-12', '600000'],
    ],
    'as at the calendar’s own day, whatever today is: past due by then'
  );
  const draftPage = (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName: 'Payment', name: two.payment.name },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any
  ).payload.document;
  t.equal(Number(draftPage.cashCost?.vat), 600000, 'on the draft’s own page');
  t.end();
});

test('293: many bills, the books read once', async (t) => {
  const c = await make(
    null,
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { name } = await c.bill({
    items: [{ ...LINE, rate: '5000000' }],
    dueDate: '2026-08-20',
  });
  await (await c.doc(PI, name)).submit();
  const db = c.fyo.db as Any;
  const all = async (schema: string, filters: Any) =>
    (await db.getAllRaw(schema, { fields: ['*'], filters })) as Any[];
  const [head] = await all(PI, { name });
  const [tax] = await all('TaxSummary', { parent: name });
  for (let i = 0; i < 5000; i++) {
    await db.insert(PI, {
      ...head,
      name: `HD-${i}`,
      outstandingAmount: '0',
      items: [],
      taxes: [],
    });
    await db.insert('TaxSummary', {
      ...tax,
      name: `TAX-${i}`,
      parent: `HD-${i}`,
    });
  }
  const read = db.getAllRaw.bind(db);
  let reads = 0;
  db.getAllRaw = (...args: Any[]) => {
    reads++;
    return read(...args);
  };
  const start = Date.now();
  const view = (await vatNotByBank(c.fyo, '2026-08', '2026-12-31'))!;
  const took = Date.now() - start;
  const before = reads;
  const again = Date.now();
  const home = (await payByBankNow(c.fyo, '2026-08-15'))!;
  const tookHome = Date.now() - again;
  const readsHome = reads - before;
  db.getAllRaw = read;
  t.equal(home.soon, 5001, 'for Home: every bill due soon');
  t.ok(readsHome < 20, `in ${readsHome} reads (${tookHome} ms)`);
  t.equal(view.off.rows.length, 5001, 'every bill is named');
  t.ok(before < 20, `in ${before} reads, not one per bill (${took} ms)`);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
