/**
 * Task ac1 (#245, Product/UX's v0.4.38 check, P1): what a payment with a
 * write-off is named by. Its amount is the debt it settles; the reads that
 * name it also give the money that moved and what was written off
 * (`payment`), from the signed content, so a page or an agent never says
 * 110,000 was received when 100,000 was.
 *
 * - `overview`, on its type and on the total: one payment, or payments of
 *   one direction summed; never on a mixed batch's missing total.
 * - each document's facts (a batch's items, a cancel's two sides).
 * - a party statement's payment line.
 * - without a write-off, every read is as before.
 * - goods returned to a supplier read as the value they post, not as the
 *   debit note's total (the bookkeeper's v0.4.38 check).
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import { execFile } from 'child_process';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { documentFacts, documentTotal, overviewOf } from '../approvalOverview';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { linkCandidates } from '../relatedRecords';
import { getApprovalTool, requestApproval } from '../tools/approvals';
import {
  getBatchApprovalTool,
  requestBatchApprovalTool,
} from '../tools/batches';
import { getUnitLedgerTool } from '../tools/hoaUnits';
import { getPrintDataTool } from '../tools/print';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-payment-money-shown-245';

const pay = (o: Record<string, unknown> = {}) => ({
  schemaName: 'Payment',
  content: {
    paymentType: 'Receive',
    party: 'Sample Buyer (synthetic)',
    date: '2026-12-15',
    amount: '110000.00',
    writeoff: '10000.00',
    ...o,
  } as Record<string, unknown>,
  posted: false,
});
const VND = { companyCurrency: 'VND' };
const RECEIVED = {
  paymentType: 'Receive',
  moved: '100000.00',
  writtenOff: '10000.00',
  settled: '110000.00',
};

test('ac1 (rcp1 follow-ups 4 and 6): the tools say which figure is money', (t) => {
  t.ok(
    getPrintDataTool.description.includes(
      'say `money.moved`, never `payment.amount`, as what was received or paid'
    ),
    'get_print_data'
  );
  t.ok(
    getUnitLedgerTool.description.includes(
      'for a payment with a write-off that part is the debt settled, not money received'
    ),
    'get_unit_ledger'
  );
  for (const tool of [
    requestApproval,
    getApprovalTool,
    requestBatchApprovalTool,
    getBatchApprovalTool,
  ])
    t.match(
      tool.description,
      /`overview\.payment` .*`total` is the debt settled; say `moved`, never `total`, as what was received or paid/,
      tool.name
    );
  t.end();
});

test('ac1: one payment with a write-off: the total stays the debt settled, `payment` says what moved', (t) => {
  const o = overviewOf([pay()], VND);
  t.deepEqual(o.total, { amount: '110000.00', currency: 'VND' }, 'the total');
  t.deepEqual(o.payment, RECEIVED, 'on the overview');
  t.deepEqual(o.byType[0].payment, RECEIVED, 'on its type');
  t.deepEqual(
    Object.keys(o.byType[0]).sort(),
    [
      'count',
      'currency',
      'isReturn',
      'payment',
      'paymentType',
      'schemaName',
      'total',
    ],
    'no working field leaks'
  );
  t.deepEqual(
    overviewOf([pay({ paymentType: 'Pay' })], VND).payment,
    { ...RECEIVED, paymentType: 'Pay' },
    'money out the same way'
  );
  t.deepEqual(
    documentFacts('Payment', pay().content, 'VND').payment,
    RECEIVED,
    'and in its facts'
  );
  t.end();
});

test('ac1: written off in full: 0 moved, still said', (t) => {
  t.deepEqual(overviewOf([pay({ writeoff: '110000.00' })], VND).payment, {
    ...RECEIVED,
    moved: '0.00',
    writtenOff: '110000.00',
  });
  t.end();
});

test('ac1: without a write-off every read is as before', (t) => {
  for (const [what, writeoff] of [
    ['zero', '0.00'],
    ['none', undefined],
    ['null', null],
    ['blank', ''],
  ] as const) {
    const o = overviewOf([pay({ writeoff })], VND);
    t.notOk('payment' in o, `${what}: not on the overview`);
    t.notOk('payment' in o.byType[0], `${what}: not on the type`);
    t.notOk(
      'payment' in documentFacts('Payment', pay({ writeoff }).content, 'VND'),
      `${what}: not in the facts`
    );
  }
  const invoice = { grandTotal: '110000.00', writeoff: '10000.00' };
  t.notOk(
    'payment' in documentFacts('SalesInvoice', invoice, 'VND'),
    'never on another document'
  );
  t.end();
});

test('ac1: a figure or a direction that can’t be read says nothing, rather than something wrong', (t) => {
  for (const [what, over] of [
    ['the write-off', { writeoff: 'ten' }],
    ['the amount', { amount: 'many' }],
    ['the direction', { paymentType: null }],
  ] as const) {
    const o = overviewOf([pay(over)], VND);
    t.notOk('payment' in o || 'payment' in o.byType[0], what);
    t.notOk(
      'payment' in documentFacts('Payment', pay(over).content, 'VND'),
      `${what}, in the facts`
    );
  }
  const two = overviewOf([pay(), pay({ writeoff: 'ten' })], VND);
  t.notOk('payment' in two, 'one of two unreadable: no sum of the rest');
  t.end();
});

test('ac1: payments of one direction are summed; two directions or a mix keep each type’s own', (t) => {
  const plain = { writeoff: '0.00', amount: '50000.00' };
  const one = overviewOf([pay(), pay(plain)], { ...VND, batch: true });
  const sum = {
    paymentType: 'Receive',
    moved: '150000.00',
    writtenOff: '10000.00',
    settled: '160000.00',
  };
  t.deepEqual(one.payment, sum, 'one write-off of two payments');
  t.deepEqual(one.byType[0].payment, sum, 'the same on the type');
  t.deepEqual(
    overviewOf([pay(), pay({ ...plain, writeoff: '' })], VND).payment,
    sum,
    'a blank write-off is none, not unreadable'
  );
  const dollars = overviewOf([pay(), pay({ currency: 'USD' })], VND);
  t.notOk('payment' in dollars, 'two currencies are never added up');
  t.deepEqual(
    dollars.byType.map((x) => [x.currency, x.payment]),
    [
      ['VND', RECEIVED],
      ['USD', RECEIVED],
    ],
    'each currency its own'
  );
  const both = overviewOf([pay(), pay({ ...plain, paymentType: 'Pay' })], {
    ...VND,
    batch: true,
  });
  t.equal(both.total, null, 'two directions have no total');
  t.notOk('payment' in both, 'so nothing beside it');
  t.deepEqual(
    both.byType.map((x) => x.payment),
    [RECEIVED, undefined],
    'only the type that writes off'
  );
  t.end();
});

test('ac1: a till session’s takings are its total: a write-off is said on the payments only', (t) => {
  const o = overviewOf([pay()], {
    ...VND,
    batch: true,
    till: {
      currency: 'VND',
      sales: { total: '110000.00' },
      returns: { total: '0' },
    },
  });
  t.notOk('payment' in o, 'not beside the takings');
  t.deepEqual(o.byType[0].payment, RECEIVED, 'on the payments');
  t.end();
});

test('ac1: goods returned to a supplier read as the value they post, not the debit note’s total', (t) => {
  const back = {
    isReturn: true,
    grandTotal: '-198000.00',
    posting: [
      { account: '3389', debit: '200000.00', credit: '0' },
      { account: '1561', debit: '0', credit: '200000.00' },
    ],
  };
  const read = (schemaName: string, c: Record<string, unknown>) =>
    documentFacts(schemaName, c, 'VND').total;
  t.equal(read('PurchaseReceipt', back), '-200000.00', 'what goes back');
  t.equal(
    overviewOf(
      [{ schemaName: 'PurchaseReceipt', content: back, posted: false }],
      VND
    ).total?.amount,
    '-200000.00',
    'the header and the list'
  );
  t.equal(
    read('PurchaseReceipt', { ...back, isReturn: false }),
    '-198000.00',
    'a receipt keeps its total'
  );
  t.equal(
    read('Shipment', back),
    '-198000.00',
    'a customer’s return keeps its total'
  );
  for (const posting of [undefined, []])
    t.equal(
      read('PurchaseReceipt', { ...back, posting }),
      '-198000.00',
      'with no signed rows, its total as before'
    );
  t.equal(
    documentTotal('Payment', { amount: '5.00' }),
    documentTotal('SalesInvoice', { grandTotal: '5.00' }),
    'the others as before'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Through the tools                                                   */
/* ------------------------------------------------------------------ */

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const tool = (name: string, input: Record<string, unknown>) =>
  read(name, {
    idempotencyKey: `ac1-${name}-${++seq}-abcdefgh`,
    agentId: 'ac1-agent',
    reason: 'issue 245 test (synthetic)',
    ...input,
  });
const BUYER = 'Sample Buyer (synthetic)';
const SETTLED = {
  paymentType: 'Receive',
  moved: '971.00',
  writtenOff: '29.00',
  settled: '1000.00',
};
const decide = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
let cash = '';
async function invoice() {
  const { name } = await tool('create_draft_sales_invoice', {
    party: BUYER,
    date: '2026-03-01',
    items: [
      {
        item: 'Sample Service (synthetic)',
        quantity: 1,
        rate: '1000.00',
        tax: null,
      },
    ],
  });
  const { approval } = await tool('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  await decide(approval.id);
  await tool('submit_document', { schemaName: 'SalesInvoice', name });
  return name as string;
}
const receipt = async (name: string, more: Record<string, unknown> = {}) =>
  (
    await tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: name,
      date: '2026-03-10',
      amount: '1000.00',
      cashAccount: cash,
      paymentMethod: 'Cash',
      ...more,
    })
  ).payment.name as string;

test('ac1: through the tools: the request, the list, a batch, a cancel and the statement', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Sample Shop (synthetic)',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
      })) as { name: string }[]
    )[0]?.name;
  cash = await leaf({ accountType: 'Cash' });
  await tool('update_accounting_settings', {
    writeOffAccount: await leaf({ rootType: 'Expense' }),
  });
  await tool('create_party', { name: BUYER, role: 'Customer' });
  await tool('create_item', {
    name: 'Sample Service (synthetic)',
    itemType: 'Service',
    for: 'Sales',
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: await leaf({ rootType: 'Expense' }),
    rate: '1000.00',
    tax: null,
  });

  const first = await receipt(await invoice(), { writeoff: '29.00' });
  const asked = await tool('request_approval', {
    schemaName: 'Payment',
    name: first,
  });
  t.deepEqual(asked.approval.overview.payment, SETTLED, 'request_approval');
  t.equal(asked.approval.overview.total.amount, '1000.00', 'its total stays');
  const got = await read('get_approval', { id: asked.approval.id });
  t.deepEqual(got.overview.payment, SETTLED, 'get_approval');
  const listed = (await read('list_approvals', {})).approvals.find(
    (a: Any) => a.id === asked.approval.id
  );
  t.deepEqual(listed.overview.payment, SETTLED, 'list_approvals');
  await decide(asked.approval.id);
  await tool('submit_document', { schemaName: 'Payment', name: first });

  const st = await read('get_party_statement', {
    party: BUYER,
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  const line = st.lines.find((l: Any) => l.name === first);
  t.equal(line.amount, '-1000.00', 'the statement: what it takes off');
  t.deepEqual(line.payment, SETTLED, 'and the money received');
  t.equal(line.balance, '0.00', 'its balance as before');
  t.ok(
    st.lines
      .filter((l: Any) => l.name !== first)
      .every((l: Any) => !('payment' in l)),
    'on no other line'
  );

  const linked = await linkCandidates(fyo, 'Payment', first);
  t.deepEqual(
    linked.map((r) => [r.total, r.payment]),
    [['1000.00', SETTLED]],
    'a record to link: its total, and the money received'
  );

  /* The approver's command line, against what the server answers. */
  const one = got as Any;
  const cli = async (args: string[], approvals: Any[]) => {
    const server = http.createServer((req, res) => {
      const batch = req.url?.includes('kind=batch');
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify(
          args[0] === 'show'
            ? { approval: approvals[0] }
            : batch
            ? { batches: [] }
            : { approvals }
        )
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    try {
      return await new Promise<string>((resolve, reject) =>
        execFile(
          process.execPath,
          [path.join(__dirname, '..', 'approvals-cli.mjs'), ...args],
          {
            env: {
              PATH: process.env.PATH,
              PACIOLI_APPROVER_TOKEN: TOKEN,
              PACIOLI_URL: `http://127.0.0.1:${port}`,
            },
          },
          (err, out) => (err ? reject(err) : resolve(out))
        )
      );
    } finally {
      server.close();
    }
  };
  const { payment: _p, ...without } = one.overview;
  void _p;
  const plainOne = { ...one, overview: without };
  const shown = await cli(['show', one.id], [one]);
  t.ok(
    /^Receive 971\.00 .*\(29\.00 written off, 1000\.00 settled\) {2}party/m.test(
      shown
    ),
    'the command line’s show: what was received first'
  );
  const rows = (await cli(['list', '--all'], [one, plainOne]))
    .trim()
    .split('\n');
  t.ok(
    / 971\.00 +\(29\.00 written off, 1000\.00 settled\) +by /.test(rows[0]),
    'its list too'
  );
  t.ok(
    / 1000\.00 +by /.test(rows[1]) && !rows[1].includes('written off'),
    'without the figures, as before'
  );

  const cancel = await tool('request_approval', {
    schemaName: 'Payment',
    name: first,
    action: 'cancel',
  });
  t.deepEqual(cancel.approval.cancels.payment, SETTLED, 'a cancel’s payment');

  const second = await receipt(await invoice(), { writeoff: '29.00' });
  const third = await receipt(await invoice());
  const { batch } = await tool('request_batch_approval', {
    documents: [second, third].map((name) => ({ schemaName: 'Payment', name })),
  });
  t.deepEqual(
    batch.overview.payment,
    { ...SETTLED, moved: '1971.00', settled: '2000.00' },
    'a batch: summed'
  );
  const items = (
    await read('get_batch_approval', { id: batch.id, includeItems: true })
  ).items as Any[];
  t.deepEqual(
    items.map((i) => i.payment),
    [SETTLED, undefined],
    'each item its own'
  );
  t.end();
});

test('ac1: close', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
