/**
 * Task vn11 (#111): the owner records documents' VND rates on the VND rates
 * page (POST /api/approvals/settings `vndRates`, GET /api/view/vnd-rates).
 *
 * - what is missing in a period, by date, with the side each document has;
 *   a VND document and a journal entry at its own rate need none;
 * - an invoice names the payments dated before it;
 * - a save writes the rows set_vnd_rates writes, one approver action and one
 *   AuditRecord; nothing changed records nothing; the ledger doesn't move;
 * - a rate the agent recorded after the page opened refuses the whole save;
 * - two rates: a journal entry needs the owner's side;
 * - the owner only.
 *
 * Synthetic companies only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { vndFiguresFor } from 'models/regionalModels/vn/vndFigures';
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { vndRatesView } from '../vndRateOwner';
import { knexOf, withSaveRefused } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-rates-vn11-0123456789';
const AGENT_TOKEN = 'test-agent-token-rates-vn11-0123456789ab';
const OWNER = 'Owner (synthetic)';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const company = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `rates-owner-${++seq}`,
      agentId: 'rates-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result as Any;
const answer = (p: Promise<unknown>) =>
  p.then(
    (r) => r as { status: number; payload: Any },
    (error) => ({ status: 0, payload: { error } as Any })
  );
const save = (
  vndRates: Record<string, unknown>,
  token = APPROVER_TOKEN,
  approverId = OWNER
) =>
  answer(
    runInCompany(company, () =>
      handleApprovalsRequest(
        {
          method: 'POST',
          action: 'settings',
          query: {},
          body: {
            vndRates,
            approverId,
            approverKind: 'human',
            reason: 'rates from the bank',
          },
          headers: { authorization: `Bearer ${token}` },
        },
        { getFyo: () => fyo }
      )
    )
  );
const view = (token = APPROVER_TOKEN, from = '2026-08-01', to = '2026-08-31') =>
  answer(
    runInCompany(company, () =>
      handleViewRequest(
        {
          method: 'GET',
          route: 'vnd-rates',
          params: {},
          query: { from, to },
          headers: { authorization: `Bearer ${token}` },
        },
        { getFyo: () => fyo }
      )
    )
  );
const refusalOf = (r: { payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e ? [e.code, e.details?.field ?? null, String(e.message)] : null;
};
const rows = async (schema: string, fields: string[], filters: Any = {}) =>
  (await fyo.db.getAllRaw(schema, { fields, filters })) as Any[];
const counts = async () => [
  (await rows('ApproverAction', ['name'], { action: 'record_vnd_rates' }))
    .length,
  (await rows('AuditRecord', ['name'], { kind: 'VndRatesRecorded' })).length,
  (await rows('VndRate', ['name'])).length,
];
const page = async () => (await view()).payload.vndRates as Any;

async function post(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length)
    throw new Error(JSON.stringify(out).slice(0, 600));
}

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const docs: Record<string, string> = {};
const BANK = 'Ngân hàng Mẫu buying rate';

test('setup: USD books in Vietnam; sales, a bill, an advance and two journal entries', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Tỷ Giá Mẫu',
      currency: 'USD',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  for (const r of await rows('Account', ['name', 'accountNumber']))
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  for (const [number, name, currency] of [
    ['1121-08', 'Ngân hàng Mẫu (USD)', undefined],
    ['1121-09', 'Ngân hàng Mẫu (VND)', 'VND'],
  ] as const) {
    const a = await createSubAccount(fyo, {
      parent: '1121',
      code: number,
      name,
      currency,
    });
    code.set(number, a.name);
  }
  for (const [name, role, currency] of [
    ['Sen Trading (mẫu)', 'Customer', 'VND'],
    ['Harbor Buyer (synthetic)', 'Customer', undefined],
    ['Pier Supplier (synthetic)', 'Supplier', undefined],
  ] as const)
    await write('create_party', {
      name,
      role,
      ...(currency ? { currency } : {}),
    });
  await write('create_item', {
    name: 'Tư vấn (mẫu)',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });
  const line = (rate: string) => [
    { item: 'Tư vấn (mẫu)', quantity: 1, rate, tax: null },
  ];
  const sale = async (party: string, date: string, rate: string, more = {}) =>
    (
      await write('create_draft_sales_invoice', {
        party,
        date,
        receivableAccount: acc('131'),
        items: line(rate),
        ...more,
      })
    ).name as string;
  docs.july = await sale('Harbor Buyer (synthetic)', '2026-07-20', '50');
  docs.vnd = await sale('Sen Trading (mẫu)', '2026-08-03', '1000000', {
    exchangeRate: '0.00004',
  });
  docs.sale = await sale('Harbor Buyer (synthetic)', '2026-08-04', '1200');
  docs.bill = (
    await write('create_draft_purchase_invoice', {
      party: 'Pier Supplier (synthetic)',
      date: '2026-08-04',
      payableAccount: acc('331'),
      items: line('300'),
    })
  ).name;
  const entry = async (date: string, lines: Record<string, unknown>[]) =>
    (await write('create_draft_journal_entry', { date, lines })).name as string;
  docs.ownRate = await entry('2026-08-05', [
    {
      account: acc('1121-09'),
      foreignDebit: '10000000',
      exchangeRate: '0.00004',
    },
    { account: acc('711'), credit: '400' },
  ]);
  docs.entry = await entry('2026-08-06', [
    { account: acc('1121-08'), debit: '70' },
    { account: acc('711'), credit: '70' },
  ]);
  await post([
    ...['july', 'vnd', 'sale'].map((k) => ({
      schemaName: 'SalesInvoice',
      name: docs[k],
    })),
    { schemaName: 'PurchaseInvoice', name: docs.bill },
    { schemaName: 'JournalEntry', name: docs.ownRate },
    { schemaName: 'JournalEntry', name: docs.entry },
  ]);
  t.equal(fyo.singles.SystemSettings?.currency, 'USD');
});

const pick = (d: Any) => [
  d.referenceName,
  d.date,
  d.currency,
  d.amount,
  d.side,
];

test('the page: what has no VND figure in the period, by date, each with its side', async (t) => {
  const v = await page();
  t.deepEqual(v.missing.map(pick), [
    [docs.bill, '2026-08-04', 'USD', '300.00', 'out'],
    [docs.sale, '2026-08-04', 'USD', '1200.00', 'in'],
    [docs.entry, '2026-08-06', 'USD', '70.00', null],
  ]);
  t.deepEqual(
    [v.booksCurrency, v.choice, v.recorded, v.last],
    ['USD', null, [], []],
    'nothing chosen for the owner, nothing recorded'
  );
  t.equal(v.missing[1].party, 'Harbor Buyer (synthetic)');
});

const rate = (
  referenceType: string,
  referenceName: string,
  value: string,
  more: Record<string, unknown> = {}
) => ({
  referenceType,
  referenceName,
  rate: value,
  source: `${BANK}, 2026-08-04`,
  seen: null,
  ...more,
});

test('two rates: the journal entry needs a side; then one action, one record, and the rows', async (t) => {
  const before = await counts();
  const ledger = JSON.stringify(
    await rows('AccountingLedgerEntry', ['name', 'debit', 'credit'])
  );
  const rates = [
    rate('SalesInvoice', docs.sale, '25400'),
    rate('PurchaseInvoice', docs.bill, '25700.5'),
    rate('JournalEntry', docs.entry, '25400'),
  ];
  const refused = refusalOf(await save({ method: 'two', rates }));
  t.deepEqual(refused?.slice(0, 2), [
    'VALIDATION_ERROR',
    'vndRates.rates[2].side',
  ]);
  t.deepEqual(await counts(), before, 'nothing saved');

  const sources = { in: BANK, out: 'Ngân hàng Mẫu selling rate' };
  const out = await save({
    method: 'two',
    sources,
    rates: [...rates.slice(0, 2), { ...rates[2], side: 'in' }],
  });
  t.equal(out.status, 200, JSON.stringify(refusalOf(out)));
  const r = out.payload.vndRatesRequest;
  t.deepEqual([r.recorded, r.replaced, r.changed], [3, 0, true]);
  t.equal(out.payload.changed, true);
  t.deepEqual(
    await counts(),
    [before[0] + 1, before[1] + 1, before[2] + 3],
    'one action, one audit record, three rates'
  );
  t.deepEqual(
    [
      ...new Set(
        (await rows('VndRate', ['recordedBy', 'actionId', 'reason'])).map((x) =>
          [x.recordedBy, x.actionId, x.reason].join('|')
        )
      ),
    ],
    [`${OWNER}|${r.actionId}|rates from the bank`],
    'each names the owner, the save and its reason'
  );
  t.equal(
    JSON.stringify(
      await rows('AccountingLedgerEntry', ['name', 'debit', 'credit'])
    ),
    ledger,
    'nothing posted moves'
  );
  const v = await page();
  t.deepEqual(v.missing, []);
  t.deepEqual(v.choice, { method: 'two', sources }, 'the choice, next time');
  t.deepEqual(
    v.recorded.map((d: Any) => [d.referenceName, d.rate, d.earlier]),
    [
      [docs.bill, '25700.5', 0],
      [docs.sale, '25400', 0],
      [docs.entry, '25400', 0],
    ]
  );
  t.deepEqual(
    v.last,
    [],
    'a rate inside the period is not the last one before it'
  );
  const next = (await view(APPROVER_TOKEN, '2026-09-01', '2026-09-30')).payload
    .vndRates;
  t.deepEqual(
    next.last.map((l: Any) => [l.side, l.rate, l.date]).sort(),
    [
      ['in', '25400', '2026-08-04'],
      ['out', '25700.5', '2026-08-04'],
      [null, '25400', '2026-08-06'],
    ].sort(),
    'the last rate before a period, each side apart'
  );
});

test('the same rates again: nothing recorded; a document given twice is refused', async (t) => {
  const before = await counts();
  const same = rate('SalesInvoice', docs.sale, '25400.0');
  const out = await save({ method: 'one', rates: [same] });
  t.deepEqual(
    [out.status, out.payload.vndRatesRequest.changed, out.payload.changed],
    [200, false, false]
  );
  t.equal(
    refusalOf(await save({ method: 'one', rates: [same, same] }))?.[1],
    'vndRates.rates[1]'
  );
  t.deepEqual(await counts(), before);
});

test('a rate the agent recorded after the page opened: the whole save is refused, and names it', async (t) => {
  const old = (await page()).recorded.find(
    (d: Any) => d.referenceName === docs.sale
  );
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'SalesInvoice',
        referenceName: docs.sale,
        rate: '25450',
        source: 'the agent’s source',
      },
    ],
  });
  const before = await counts();
  const rates = [
    rate('SalesInvoice', docs.july, '25100'),
    rate('SalesInvoice', docs.sale, '25500', { seen: old.name }),
  ];
  const refused = await save({ method: 'one', rates });
  const [c, , message] = refusalOf(refused)!;
  t.equal(c, 'CONFLICT');
  t.ok(
    ['25450', 'the agent’s source', 'rates-agent', 'Nothing was saved'].every(
      (w) => message.includes(w)
    ),
    message
  );
  t.deepEqual(await counts(), before, 'the other document isn’t saved either');

  const now = (await page()).recorded.find(
    (d: Any) => d.referenceName === docs.sale
  );
  rates[1].seen = now.name;
  const out = await save({ rates });
  t.deepEqual(
    [
      out.payload.vndRatesRequest.recorded,
      out.payload.vndRatesRequest.replaced,
    ],
    [2, 1],
    'seen, then replaced'
  );
  const last = (await page()).recorded.find(
    (d: Any) => d.referenceName === docs.sale
  );
  t.deepEqual([last.rate, last.earlier], ['25500', 2], 'the earlier ones stay');
  t.equal(
    (await page()).choice.method,
    'two',
    'a change gives no method: the choice stays'
  );
});

test('an invoice names the payment dated before it', async (t) => {
  await write('update_accounting_settings', { enablePartialPayment: true });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Harbor Buyer (synthetic)',
    date: '2026-08-20',
    receivableAccount: acc('131'),
    items: [{ item: 'Tư vấn (mẫu)', quantity: 1, rate: '900', tax: null }],
  });
  await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
  const pay = async (date: string, amount: string) => {
    const p = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date,
      amount,
      cashAccount: acc('1121-08'),
      paymentMethod: 'Transfer',
      referenceId: `BANK-${date}`,
      clearanceDate: date,
    });
    await post([{ schemaName: 'Payment', name: p.payment.name }]);
    return p.payment.name as string;
  };
  const early = await pay('2026-08-10', '200');
  const late = await pay('2026-08-25', '100');
  const sameDay = await pay('2026-08-20', '50');
  const v = await page();
  const shown = v.missing.find((d: Any) => d.referenceName === inv.name);
  t.deepEqual(shown.advances, [
    { payment: early, date: '2026-08-10', amount: '200.00' },
  ]);
  t.ok(sameDay, 'one on the invoice’s own day has its rate: not named');
  t.deepEqual(
    v.missing
      .filter((d: Any) => d.referenceType === 'Payment')
      .map((d: Any) => [d.referenceName, d.side]),
    [
      [early, 'in'],
      [sameDay, 'in'],
      [late, 'in'],
    ],
    'a receipt is money in'
  );
});

test('an invoice in a third currency names a receipt before it, posted as a journal entry', async (t) => {
  await write('create_party', {
    name: 'Quay Buyer (synthetic)',
    role: 'Customer',
    currency: 'EUR',
  });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Quay Buyer (synthetic)',
    date: '2026-11-20',
    receivableAccount: acc('131'),
    exchangeRate: '1.1',
    items: [{ item: 'Tư vấn (mẫu)', quantity: 1, rate: '1000', tax: null }],
  });
  await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
  const receive = async (date: string, amount: string) => {
    const p = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date,
      amount,
      exchangeRate: '1.2',
      cashAccount: acc('1121-08'),
      paymentMethod: 'Cash',
    });
    t.equal(p.payment, null, 'posted as a journal entry');
    await post([{ schemaName: 'JournalEntry', name: p.journalEntry.name }]);
    return p.journalEntry.name as string;
  };
  const early = await receive('2026-11-05', '400');
  await receive('2026-11-20', '100');
  await receive('2026-11-25', '100');
  await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2026-11-06',
    amount: '50',
    exchangeRate: '1.2',
    cashAccount: acc('1121-08'),
    paymentMethod: 'Cash',
  });
  const v = (await view(APPROVER_TOKEN, '2026-11-01', '2026-11-30')).payload
    .vndRates as Any;
  const shown = [...v.missing, ...v.recorded].find(
    (d: Any) => d.referenceName === inv.name
  );
  t.deepEqual(
    shown.advances,
    [{ payment: early, date: '2026-11-05', amount: '440.00' }],
    'what it settled of the invoice, without the exchange difference'
  );
});

test('a journal entry not posted yet: listed as a draft, and takes a rate', async (t) => {
  const entry = await write('create_draft_journal_entry', {
    date: '2026-10-05',
    lines: [
      { account: acc('6421'), debit: '2000' },
      { account: acc('1121-08'), credit: '1900' },
      { account: acc('3335'), credit: '100' },
    ],
  });
  const october = async () =>
    (await view(APPROVER_TOKEN, '2026-10-01', '2026-10-31')).payload
      .vndRates as Any;
  const of = (docs: Any[]) =>
    docs
      .filter((d) => d.referenceName === entry.name)
      .map((d) => [d.draft, d.amount]);
  t.deepEqual(of((await october()).missing), [[true, '2000.00']]);
  const out = await save({
    method: 'one',
    rates: [rate('JournalEntry', entry.name, '25400')],
  });
  t.equal(out.status, 200, JSON.stringify(out.payload).slice(0, 200));
  const after = await october();
  t.deepEqual(of(after.missing), []);
  t.deepEqual(of(after.recorded), [[true, '2000.00']]);
  t.notOk(
    [...after.missing, ...after.recorded].some(
      (d: Any) => d.draft && d.referenceType !== 'JournalEntry'
    ),
    'no other kind of draft'
  );

  // Cancelled after it was listed: gone from both lists.
  const gone = await write('create_draft_journal_entry', {
    date: '2026-10-06',
    lines: [
      { account: acc('6421'), debit: '30' },
      { account: acc('1121-08'), credit: '30' },
    ],
  });
  await post([{ schemaName: 'JournalEntry', name: gone.name }]);
  const named = async () => {
    const v = await october();
    return [...v.missing, ...v.recorded].filter(
      (d: Any) => d.referenceName === gone.name
    );
  };
  t.deepEqual(
    (await named()).map((d: Any) => d.draft),
    [undefined],
    'posted: not a draft'
  );
  const cancel = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: gone.name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    cancel.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: gone.name,
  });
  t.deepEqual(await named(), [], 'cancelled: not listed');
});

test('a save that fails half way keeps nothing', async (t) => {
  const before = await counts();
  const doc = (await page()).missing[0];
  const out = await withSaveRefused(
    fyo,
    'AuditRecord',
    'synthetic refusal',
    () =>
      save({
        method: 'one',
        rates: [rate(doc.referenceType, doc.referenceName, '25600')],
      })
  );
  t.notEqual(out.status, 200);
  t.deepEqual(await counts(), before);
});

test('the owner only: an approver reads; a viewer and the agent key do neither', async (t) => {
  const before = await counts();
  const doc = (await page()).missing[0];
  const make = async (kind: 'approver' | 'viewer', fullName: string) =>
    (
      await runInCompany(company, () =>
        makeCredential(fyo, { kind, fullName }, {
          approverId: OWNER,
          approverKind: 'human',
          reason: 'synthetic',
        } as never)
      )
    ).token;
  const approver = await make('approver', 'Bookkeeper (synthetic)');
  const viewer = await make('viewer', 'Spouse (synthetic)');
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  for (const [token, refused, name] of [
    [approver, 'OWNER_ONLY', 'Bookkeeper (synthetic)'],
    [viewer, 'VIEWER_NOT_ALLOWED', 'Spouse (synthetic)'],
    [AGENT_TOKEN, 'FORBIDDEN', 'rates-agent'],
  ])
    t.equal(
      refusalOf(
        await save(
          {
            method: 'one',
            rates: [rate(doc.referenceType, doc.referenceName, '25600')],
          },
          token,
          name
        )
      )?.[0],
      refused,
      refused
    );
  t.deepEqual(await counts(), before);
  t.equal((await view(approver)).status, 200);
  for (const token of [viewer, AGENT_TOKEN])
    t.notEqual((await view(token)).status, 200);
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
});

test('a shipment and a receipt: the refusal names the day the page lists, in Vietnam', async (t) => {
  const tz = process.env.TZ;
  process.env.TZ = 'Asia/Ho_Chi_Minh';
  try {
    await write('create_item', {
      name: 'Crate',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: acc('5111'),
      tax: null,
      trackItem: true,
    });
    const receipt = await write('create_draft_purchase_receipt', {
      party: 'Pier Supplier (synthetic)',
      date: '2026-12-14',
      items: [{ item: 'Crate', quantity: 5, location: 'Stores', rate: '10' }],
    });
    await post([{ schemaName: 'PurchaseReceipt', name: receipt.name }]);
    const shipment = await write('create_draft_shipment', {
      party: 'Harbor Buyer (synthetic)',
      date: '2026-12-15',
      items: [{ item: 'Crate', quantity: 2, location: 'Stores', rate: '20' }],
    });
    await post([{ schemaName: 'Shipment', name: shipment.name }]);
    const refs = [
      { referenceType: 'PurchaseReceipt', referenceName: receipt.name },
      { referenceType: 'Shipment', referenceName: shipment.name },
    ];
    const day = (d: Any) => [d.referenceName, d.date];
    const want = [
      [receipt.name, '2026-12-14'],
      [shipment.name, '2026-12-15'],
    ];
    t.deepEqual((await vndFiguresFor(fyo, refs)).missing.map(day), want);
    const cit = (
      await answer(invokeAgentTool(fyo, 'get_cit_return', { year: 2026 }))
    ).payload.error as Any;
    const named = cit.details.documents as Any[];
    t.deepEqual(
      named.filter((d) => d.referenceName === shipment.name).map(day),
      [want[1]],
      'the CIT return’s refusal'
    );
    const listed = (await view(APPROVER_TOKEN, '2026-12-14', '2026-12-15'))
      .payload.vndRates.missing as Any[];
    t.deepEqual(listed.map(day), want, 'the page');
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

test('books in VND have no such page', async (t) => {
  const settings = fyo.singles.SystemSettings as Any;
  settings.currency = 'VND';
  try {
    await vndRatesView(fyo, '2026-08-01', '2026-08-31');
    t.fail('expected a refusal');
  } catch (err) {
    t.equal((err as Any).code, 'BUSINESS_RULE_VIOLATION');
  } finally {
    settings.currency = 'USD';
  }
});

test('a file from before the owner could record rates opens, its rates read and changed', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-rates-vn11-'));
  const file = path.join(dir, 'older.db');
  const knex = await knexOf(fyo);
  const before = await rows('VndRate', ['name', 'rate', 'source']);
  t.ok(before.length, 'it has rates');
  await knex.raw(`VACUUM INTO '${file}'`);
  const older = getTestFyo({ postingGate: approvalsPostingGate });
  await older.db.connectToDatabase(file);
  const raw = await knexOf(older);
  await raw.raw('ALTER TABLE "VndRate" DROP COLUMN "actionId"');
  await older.close();

  const again = getTestFyo({ postingGate: approvalsPostingGate });
  await again.db.connectToDatabase(file);
  await again.initializeAndRegister();
  const now = (await again.db.getAllRaw('VndRate', {
    fields: ['name', 'rate', 'source', 'actionId'],
  })) as Any[];
  t.deepEqual(
    now.map(({ name, rate: r, source }) => ({ name, rate: r, source })),
    before
  );
  t.ok(
    now.every((r) => !r.actionId),
    'the new column is empty'
  );
  const v = await vndRatesView(again, '2026-08-01', '2026-08-31');
  t.equal(v.recorded.length, (await page()).recorded.length);
  await again.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
