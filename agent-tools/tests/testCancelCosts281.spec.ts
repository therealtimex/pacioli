/**
 * Issue 281 through the tools: a receipt's cancel is refused at the request,
 * at the decision and at the cancel while later documents that counted it can
 * be made again, with those to cancel first. One that can't is named in the
 * request's answer, get_approval and the cancel's own answer, also when it was
 * made after the approval, and nothing of it is signed.
 *
 * 100 in at 10.00 and 100 at 8.00, 40 out. All names and figures are made up
 * (rule 9).
 */
import { TooFewLeftError, WorthLeftError } from 'models/inventory/stockWorth';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { saidKeepsCost } from '../keepsCost';
import { invokeAgentTool } from '../invoke';
import { cancelRefusal } from '../outflowsPostable';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-cancel-costs-281';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const RECEIPT = 'PurchaseReceipt';
const STORE = 'CC Store';

for (const method of ['FIFO', 'MovingAverage']) {
  const fifo = method === 'FIFO';
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `cc-${method}-${++seq}`,
      agentId: 'cc-agent',
      reason: 'cancel costs test',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      if (err instanceof AgentToolError) return err;
      throw err;
    }
    throw new Error('not refused');
  };
  const approve = (id: string) =>
    decideApproval(fyo, id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  const post = async (schemaName: string, name: string) => {
    const { approval } = await write('request_approval', { schemaName, name });
    await approve(approval.id);
    await write('submit_document', { schemaName, name });
    return name;
  };
  const ask = async (schemaName: string, name: string) =>
    (await write('request_approval', { schemaName, name, action: 'cancel' }))
      .approval as Any;
  const undo = (schemaName: string, name: string) =>
    write('cancel_document', { schemaName, name });
  const cancel = async (schemaName: string, name: string) => {
    await approve((await ask(schemaName, name)).id);
    return undo(schemaName, name);
  };
  const receive = async (item: string, date: string, rate: string) =>
    post(
      RECEIPT,
      (
        await write('create_draft_purchase_receipt', {
          party: 'CC Supplier',
          date,
          items: [{ item, quantity: 100, location: STORE, rate }],
        })
      ).name
    );
  const ship = async (item: string, date: string, quantity: number) =>
    post(
      'Shipment',
      (
        await write('create_draft_shipment', {
          party: 'CC Customer',
          date,
          items: [{ item, quantity, location: STORE }],
        })
      ).name
    );
  const bill = async (shipment: string) =>
    post(
      'SalesInvoice',
      (
        await write('draft_invoice_from_shipment', {
          shipment,
          date: '2026-01-20',
        })
      ).name
    );
  const goods = (name: string) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
      rate: '20.00',
    });
  const NO_ENTRY = "A journal entry alone can't change the cost";

  test(`${method}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: `Cancel Costs ${method} Co`,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await write('update_inventory_settings', { valuationMethod: method });
    await write('create_party', { name: 'CC Customer', role: 'Customer' });
    await write('create_party', { name: 'CC Supplier', role: 'Supplier' });
    await write('create_location', { name: STORE });
    t.end();
  });

  test(`${method}: asked for before the sale; refused at each step after it`, async (t) => {
    await goods('CC Gear');
    const first = await receive('CC Gear', '2026-01-10', '10.00');
    await receive('CC Gear', '2026-01-11', '8.00');
    const request = await ask(RECEIPT, first);
    t.notOk('keepsCost' in request, 'nothing keeps its cost yet');
    const sale = await ship('CC Gear', '2026-01-12', 40);
    const cost = fifo ? '400.00' : '360.00';

    const decided = await refused(() => approve(request.id));
    t.deepEqual(
      [decided.code, decided.details?.field, decided.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'id', 'GOODS_USED_LATER']
    );
    t.ok(
      decided.message.endsWith(
        "Nothing was approved. Don't reject it for this: put that right first, then approve this same request."
      ),
      decided.message
    );

    const asked = await refused(() => ask(RECEIPT, first));
    t.deepEqual(asked.details, {
      field: 'name',
      reason: 'GOODS_USED_LATER',
      schemaName: RECEIPT,
      name: first,
      cancelFirst: [
        {
          schemaName: 'Shipment',
          name: sale,
          date: '2026-01-12',
          cost,
          lines: [{ item: 'CC Gear', location: STORE, quantity: 40, cost }],
        },
      ],
    });
    t.ok(asked.message.endsWith('No approval was requested.'), asked.message);

    // The way out it names.
    await cancel('Shipment', sale);
    const good = await ask(RECEIPT, first);
    await approve(good.id);
    // Sold again between the approval and the cancel.
    const late = await ship('CC Gear', '2026-01-13', 40);
    const atCancel = await refused(() => undo(RECEIPT, first));
    t.deepEqual(
      [
        atCancel.code,
        atCancel.details?.reason,
        (atCancel.details?.cancelFirst as Any[]).map((d) => d.name),
      ],
      ['BUSINESS_RULE_VIOLATION', 'GOODS_USED_LATER', [late]],
      'the cancel says the same'
    );
    await cancel('Shipment', late);
    await cancel(RECEIPT, first);
    t.end();
  });

  test(`${method}: an invoiced sale keeps its cost, and every answer says so`, async (t) => {
    await goods('CC Bolt');
    const first = await receive('CC Bolt', '2026-01-10', '10.00');
    await receive('CC Bolt', '2026-01-11', '8.00');
    const sale = await ship('CC Bolt', '2026-01-12', 40);
    const invoice = await bill(sale);
    t.notOk(
      'costsOfCancelled' in
        (await read('get_stock_value_tie', { asOf: '2026-12-31' })),
      'its receipt still stands: the stock check has nothing to list'
    );
    const request = await ask(RECEIPT, first);
    const kept = [[sale, 'INVOICED', fifo ? '400.00' : '360.00', [invoice]]];
    const said = (a: Any) =>
      (a.keepsCost ?? []).map((k: Any) => [k.name, k.why, k.cost, k.invoices]);
    t.deepEqual(said(request), kept, 'the request');
    t.ok(request.keepsCostNote.includes(NO_ENTRY), request.keepsCostNote);
    t.deepEqual(
      said(await read('get_approval', { id: request.id })),
      kept,
      'get_approval'
    );
    const record = (await getApproval(fyo, request.id)) as Any;
    t.notOk(
      JSON.stringify(record).includes('keepsCost'),
      'nothing of it is stored or signed'
    );
    await approve(request.id);

    // Another sale, invoiced too, between the approval and the cancel.
    const late = await ship('CC Bolt', '2026-01-14', 10);
    const lateInvoice = await bill(late);
    const done = await undo(RECEIPT, first);
    t.deepEqual(
      said(done),
      [...kept, [late, 'INVOICED', fifo ? '100.00' : '90.00', [lateInvoice]]],
      'the cancel names the late one too'
    );
    t.ok(done.keepsCostNote.includes(NO_ENTRY), done.keepsCostNote);
    // Issue 467: nothing is left to work it out from, so what was said then.
    const after = await read('get_approval', { id: request.id });
    t.deepEqual(said(after), said(done), 'once cancelled, with the late one');
    t.equal(after.keepsCostNote, done.keepsCostNote);
    const { consumedByKey } = (await getApproval(fyo, request.id)) as Any;
    const call = (await fyo.db.get('AgentToolCall', consumedByKey)) as Any;
    t.equal(after.keepsCostAt, new Date(call.completedAt).toISOString());
    const answer = (more: Any) =>
      fyo.db.update('AgentToolCall', { name: consumedByKey, ...more });
    const response = JSON.parse(call.response);
    const [row] = response.keepsCost;
    const many = { ...response, keepsCost: Array(101).fill(row) };
    await answer({ response: JSON.stringify(many) });
    const some = await read('get_approval', { id: request.id });
    t.deepEqual([some.keepsCost.length, some.keepsCostCount], [100, 101]);
    await answer({ response: call.response, tool: 'submit_document' });
    t.notOk(
      'keepsCost' in (await read('get_approval', { id: request.id })),
      'only from the cancel itself'
    );
    await answer({ tool: 'cancel_document' });

    const check = await read('get_stock_value_tie', { asOf: '2026-12-31' });
    t.ok(check.ties, 'the stock and the ledger agree all the same');
    t.deepEqual(
      (check.costsOfCancelled ?? []).map((k: Any) => [k.name, k.cancelled]),
      [
        [sale, [`${RECEIPT} ${first}`]],
        [late, [`${RECEIPT} ${first}`]],
      ],
      'the stock check names them, by the record of what they took'
    );
    await ship('CC Bolt', '2026-01-15', 50);
    t.notOk(
      'costsOfCancelled' in
        (await read('get_stock_value_tie', { asOf: '2026-12-31' })),
      'all sold: nothing is left to check'
    );
    t.end();
  });

  test(`${method}: with no goods left the amount stays, and the check lists it until it is gone`, async (t) => {
    await goods('CC Rivet');
    const cheap = await receive('CC Rivet', '2026-01-10', '8.00');
    await receive('CC Rivet', '2026-01-11', '10.00');
    const sale = await ship('CC Rivet', '2026-01-12', 100);
    await bill(sale);
    const listed = async (asOf: string) => {
      const check = await read('get_stock_value_tie', { asOf });
      return (check.costsOfCancelled ?? []).map((k: Any) => k.name);
    };
    const request = await ask(RECEIPT, cheap);
    t.ok(
      request.keepsCostNote.includes('If no goods are left'),
      request.keepsCostNote
    );
    await approve(request.id);
    await undo(RECEIPT, cheap);
    const balance = await read('get_stock_balance', {
      asOf: '2026-01-20',
      item: 'CC Rivet',
    });
    t.equal(Number(balance.total), fifo ? 200 : 100, 'with no goods');
    t.deepEqual(await listed('2026-01-20'), [sale]);
    t.deepEqual(await listed('2026-01-11'), [], 'before the sale');
    await receive('CC Rivet', '2026-01-21', '10.00');
    await ship('CC Rivet', '2026-01-22', 100);
    t.deepEqual(await listed('2026-01-20'), [sale], 'as at a day before');
    t.deepEqual(await listed('2026-01-31'), [], 'gone with the next goods');
    t.end();
  });

  test(`${method}: some stay and some can be made again: both are listed`, async (t) => {
    await goods('CC Nut');
    const first = await receive('CC Nut', '2026-01-10', '10.00');
    await receive('CC Nut', '2026-01-11', '8.00');
    const billed = await ship('CC Nut', '2026-01-12', 40);
    await bill(billed);
    const open = await ship('CC Nut', '2026-01-13', 20);
    const { details } = await refused(() => ask(RECEIPT, first));
    t.deepEqual(
      [
        (details?.cancelFirst as Any[]).map((d) => d.name),
        (details?.keepsCost as Any[]).map((d) => [d.name, d.why]),
      ],
      [[open], [[billed, 'INVOICED']]]
    );
    t.end();
  });

  test(`${method}: kept, but too few goods would be left: said before anyone decides`, async (t) => {
    await goods('CC Pin');
    const first = await receive('CC Pin', '2026-01-10', '10.00');
    await receive('CC Pin', '2026-01-11', '8.00');
    await bill(await ship('CC Pin', '2026-01-12', 150));
    const { code, details, message } = await refused(() => ask(RECEIPT, first));
    t.equal(code, 'BUSINESS_RULE_VIOLATION', message);
    t.equal(details?.reason, 'TOO_FEW_GOODS_LEFT');
    t.notOk('cancelFirst' in (details ?? {}), 'nothing to cancel would help');
    t.end();
  });

  test(`${method}: too few goods for the one that stays: no step is named, at each of the three`, async (t) => {
    await goods('CC Stud');
    const first = await receive('CC Stud', '2026-01-10', '10.00');
    const asked = await ask(RECEIPT, first);
    const early = (await ask(RECEIPT, first)).id;
    t.equal(early, asked.id, 'asked for before anything followed');
    const billed = await ship('CC Stud', '2026-01-11', 80);
    await bill(billed);
    await receive('CC Stud', '2026-01-12', '8.00');
    await ship('CC Stud', '2026-01-13', 50);
    const is = (e: AgentToolError, where: string) => {
      t.deepEqual(
        [
          e.details?.reason,
          'cancelFirst' in (e.details ?? {}),
          (e.details?.keepsCost as Any[]).map((k) => k.name),
        ],
        ['TOO_FEW_GOODS_LEFT', false, [billed]],
        `${where}: ${e.message}`
      );
      t.ok(
        e.message.includes(`80 too few of CC Stud in ${STORE} for Shipment`),
        where
      );
    };
    is(await refused(() => ask(RECEIPT, first)), 'the request');
    is(await refused(() => approve(early)), 'the decision');

    await goods('CC Stay');
    const other = await receive('CC Stay', '2026-01-10', '10.00');
    await approve((await ask(RECEIPT, other)).id);
    const kept = await ship('CC Stay', '2026-01-11', 80);
    await bill(kept);
    await receive('CC Stay', '2026-01-12', '8.00');
    await ship('CC Stay', '2026-01-13', 50);
    const e = await refused(() => undo(RECEIPT, other));
    t.deepEqual(
      [e.details?.reason, 'cancelFirst' in (e.details ?? {})],
      ['TOO_FEW_GOODS_LEFT', false],
      `the cancel: ${e.message}`
    );
    t.end();
  });

  test(`${method}: a request lists 100 that stay and counts them; the cancel lists all`, async (t) => {
    const keeps = Array.from({ length: 101 }, (_, i) => ({
      referenceType: 'Shipment',
      referenceName: `SHPM-${i}`,
      date: '2026-01-12',
      lines: [],
      cost: fyo.pesa(1),
      through: [],
      why: 'TILL_SALE' as const,
    }));
    const doc = { schemaName: RECEIPT, name: 'PREC-1', fyo } as Any;
    const lists: unknown[] = [];
    for (const done of [false, true]) {
      const said = await saidKeepsCost(doc, keeps, done);
      lists.push([said.keepsCost?.length, said.keepsCostCount]);
    }
    t.deepEqual(lists, [
      [100, 101],
      [101, undefined],
    ]);
    t.end();
  });

  test(`${method}: no steps named: the refusal counts those that were found`, async (t) => {
    const doc = fyo.doc.getNewDoc(RECEIPT, { name: 'CC-COUNT' });
    const details = async (e: Error) =>
      ((await cancelRefusal(doc, e)) as AgentToolError).details;
    const of = { field: 'name', schemaName: RECEIPT, name: doc.name };
    t.deepEqual(await details(new WorthLeftError('x', 51)), {
      ...of,
      reason: 'STOCK_WORTH_BELOW_ZERO',
      dependents: 51,
      more: true,
    });
    t.deepEqual(await details(new TooFewLeftError('x', [], 73)), {
      ...of,
      reason: 'TOO_FEW_GOODS_LEFT',
      dependents: 73,
      more: true,
    });
    t.deepEqual(
      await details(new TooFewLeftError('x', [])),
      { ...of, reason: 'TOO_FEW_GOODS_LEFT' },
      'none found: no number'
    );
    t.end();
  });

  test(`${method}: a shipment's own cancel goes through and names who would cost something else`, async (t) => {
    await goods('CC Cap');
    await receive('CC Cap', '2026-01-10', '10.00');
    const mistaken = await ship('CC Cap', '2026-01-11', 70);
    await receive('CC Cap', '2026-01-12', '8.00');
    const later = await ship('CC Cap', '2026-01-13', 80);
    const request = await ask('Shipment', mistaken);
    t.deepEqual(
      request.keepsCost.map((k: Any) => [k.name, k.why, k.cost]),
      [[later, 'GOODS_WENT_OUT', fifo ? '700.00' : '676.92']]
    );
    await approve(request.id);
    await undo('Shipment', mistaken);
    t.end();
  });

  closeTestFyo(fyo, `${__filename} ${method}`);
}
