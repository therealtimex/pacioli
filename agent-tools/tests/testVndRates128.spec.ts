/**
 * #128 piece 1 (task v128): each document's VND figures for a company in
 * Vietnam keeping its books in USD, read from the documents, never by
 * translating the ledger:
 * - a VND invoice: its lines, VAT and total as entered, to the đồng;
 * - a USD invoice: missing until its VND rate is recorded; then each line
 *   and tax row at round(amount × rate), and the receivable their sum;
 * - a journal entry with a VND bank line: that line as entered, the others
 *   at its own rate;
 * - a rate is never overwritten: a new one keeps the earlier in the
 *   history, and both the write's answer and the read name it.
 * The ledger stays in USD, untouched. Synthetic companies only (rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setVndRates } from '../tools/vndRates';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-vnd128-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const vndBooks = getTestFyo();
setupVnTestFyo(vndBooks, `${__filename}-vnd.spec.ts`, { fiscalYear: 2026 });

let seq = 0;
const read = async (f: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(f, tool, input)).result as Any;
const write = (f: Fyo, tool: string, input: Record<string, unknown>) =>
  read(f, tool, {
    idempotencyKey: `vnd128-${tool}-${++seq}`,
    agentId: 'vnd-agent',
    reason: 'VND figures test',
    ...input,
  });
const refusal = async (
  f: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> => {
  try {
    await write(f, tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
};
async function readRefusal(
  tool: string,
  args: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await read(fyo, tool, args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected refusal`);
}
async function post(documents: { schemaName: string; name: string }[]) {
  const req = await write(fyo, 'request_batch_approval', { documents });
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
  const out = await write(fyo, 'submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length)
    throw new Error(JSON.stringify(out).slice(0, 600));
}
/** The document's live ledger rows, net by account, as numbers. */
async function ledger(referenceType: string, referenceName: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType, referenceName, reverted: false },
  })) as Any[];
  const out: Record<string, number> = {};
  for (const r of rows)
    out[r.account] = (out[r.account] ?? 0) + Number(r.debit) - Number(r.credit);
  return out;
}

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const docs: Record<string, string> = {};

test('setup: a TT133 company in Vietnam keeping its books in USD', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Đô La Mẫu',
      currency: 'USD',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-09',
    name: 'Ngân hàng Mẫu (VND)',
    currency: 'VND',
  });
  code.set('1121-09', bank.name);
  await write(fyo, 'create_party', {
    name: 'Sen Trading (mẫu)',
    role: 'Customer',
    currency: 'VND',
  });
  await write(fyo, 'create_party', {
    name: 'Harbor Buyer (synthetic)',
    role: 'Customer',
  });
  await write(fyo, 'create_item', {
    name: 'Tư vấn (mẫu)',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });
  t.equal(fyo.singles.SystemSettings?.currency, 'USD', 'books in USD');
});

test('documents: a VND sale, a USD sale and a journal entry with a VND bank line, posted', async (t) => {
  const vnd = await write(fyo, 'create_draft_sales_invoice', {
    party: 'Sen Trading (mẫu)',
    date: '2026-08-03',
    receivableAccount: acc('131'),
    exchangeRate: '0.00004',
    items: [
      { item: 'Tư vấn (mẫu)', quantity: 3, rate: '1234567', tax: 'VAT-10-OUT' },
    ],
  });
  docs.vnd = vnd.name;
  const usd = await write(fyo, 'create_draft_sales_invoice', {
    party: 'Harbor Buyer (synthetic)',
    date: '2026-08-04',
    receivableAccount: acc('131'),
    items: [
      { item: 'Tư vấn (mẫu)', quantity: 3, rate: '1234.57', tax: 'VAT-10-OUT' },
    ],
  });
  docs.usd = usd.name;
  const je = await write(fyo, 'create_draft_journal_entry', {
    date: '2026-08-05',
    referenceNumber: 'THU-1',
    userRemark: 'synthetic other income into the VND bank',
    lines: [
      {
        account: acc('1121-09'),
        foreignDebit: '10000000',
        exchangeRate: '0.00004',
      },
      { account: acc('711'), credit: '400' },
    ],
  });
  docs.je = je.name;
  await post([
    { schemaName: 'SalesInvoice', name: docs.vnd },
    { schemaName: 'SalesInvoice', name: docs.usd },
    { schemaName: 'JournalEntry', name: docs.je },
  ]);
  // The ledger is in USD: 3,703,701 VND × 0.00004 = 148.15; its VAT 14.81.
  const l = await ledger('SalesInvoice', docs.vnd);
  t.deepEqual(
    [l[acc('5113')], l[acc('33311')]],
    [-148.15, -14.81],
    'the VND sale posts USD rows'
  );
});

test('get_vnd_rates: the VND sale as entered; the USD sale and its missing rate; the journal entry at its VND line’s rate', async (t) => {
  const out = await read(fyo, 'get_vnd_rates', {
    documents: [
      { referenceType: 'SalesInvoice', referenceName: docs.vnd },
      { referenceType: 'SalesInvoice', referenceName: docs.usd },
      { referenceType: 'JournalEntry', referenceName: docs.je },
    ],
  });
  t.equal(out.booksCurrency, 'USD');
  const [vnd, je] = out.documents;
  t.deepEqual(
    [vnd.basis, vnd.rate, vnd.currency],
    ['asEntered', '1', 'VND'],
    'the VND sale: as entered'
  );
  // 3 × 1,234,567 = 3,703,701; VAT 10% = 370,370 (to the đồng, as entered).
  t.deepEqual(
    vnd.byAccount,
    {
      [acc('5113')]: '-3703701',
      [acc('33311')]: '-370370',
      [acc('131')]: '4074071',
    },
    'its lines, VAT and receivable in đồng, as entered'
  );
  t.deepEqual(
    [je.basis, je.rate, je.byAccount],
    [
      'lineRate',
      '25000',
      { [acc('1121-09')]: '10000000', [acc('711')]: '-10000000' },
    ],
    'the journal entry: the VND line as entered, the other at its rate (1 ÷ 0.00004)'
  );
  t.equal(out.missing.length, 1, 'one document has no VND figure');
  t.deepEqual(
    [
      out.missing[0].referenceName,
      out.missing[0].currency,
      out.missing[0].amount,
      out.missing[0].date,
    ],
    [docs.usd, 'USD', '4074.08', '2026-08-04'],
    'the USD sale is named, with its currency, amount and date'
  );
  t.match(out.words, /set_vnd_rates/, 'and the way out');
});

test('VAT missing rate: return and invoice list refuse and name the USD invoice', async (t) => {
  for (const [tool, args] of [
    ['get_vat_return', { period: '2026-08' }],
    [
      'get_vat_invoice_list',
      { kind: 'sales', fromDate: '2026-08-01', toDate: '2026-08-31' },
    ],
  ] as const) {
    const err = await readRefusal(tool, args);
    t.equal(err.code, 'VALIDATION_ERROR');
    t.equal(err.details?.reason, 'VND_RATE_MISSING');
    const missing = err.details?.documents as Any[];
    t.deepEqual(
      missing.map((d) => d.referenceName),
      [docs.usd]
    );
    t.match(err.message, /set_vnd_rates/);
  }
});

test('set_vnd_rates: the USD sale’s rate; each row at round(amount × rate), the receivable their sum', async (t) => {
  const out = await write(fyo, 'set_vnd_rates', {
    rates: [
      {
        referenceType: 'SalesInvoice',
        referenceName: docs.usd,
        rate: '25432.5',
        source: 'Ngân hàng Mẫu buying rate, 2026-08-04',
      },
    ],
  });
  t.deepEqual(
    [out.recorded, out.replaced, out.documents[0].replaced],
    [1, 0, null],
    'recorded, nothing replaced'
  );
  const got = await read(fyo, 'get_vnd_rates', {
    documents: [{ referenceType: 'SalesInvoice', referenceName: docs.usd }],
  });
  const d = got.documents[0];
  // 3,703.71 × 25,432.5 = 94,194,604.575 → 94,194,605; VAT 370.37 × 25,432.5 = 9,419,435.025 → 9,419,435.
  t.deepEqual(
    [d.basis, d.rate, d.source, d.changed, got.missing.length],
    ['recorded', '25432.5', 'Ngân hàng Mẫu buying rate, 2026-08-04', false, 0],
    'at its recorded rate, with its source'
  );
  t.deepEqual(
    d.byAccount,
    {
      [acc('5113')]: '-94194605',
      [acc('33311')]: '-9419435',
      [acc('131')]: '103614040',
    },
    'each row rounded to the đồng; the receivable is their sum'
  );
  const l = await ledger('SalesInvoice', docs.usd);
  t.deepEqual(
    [l[acc('5113')], l[acc('33311')], l[acc('131')]],
    [-3703.71, -370.37, 4074.08],
    'the ledger is untouched, in USD'
  );
});

test('a rate is never overwritten: the new one keeps the earlier in its history, and both answers name it', async (t) => {
  const ref = { referenceType: 'SalesInvoice', referenceName: docs.usd };
  const same = await write(fyo, 'set_vnd_rates', {
    rates: [
      {
        ...ref,
        rate: '25432.50',
        source: 'Ngân hàng Mẫu buying rate, 2026-08-04',
      },
    ],
  });
  t.deepEqual(
    [same.recorded, same.documents[0].changed],
    [0, false],
    'the same rate and source again: nothing recorded'
  );
  const sourceOnly = await write(fyo, 'set_vnd_rates', {
    rates: [
      {
        ...ref,
        rate: '25432.5',
        source: 'Ngân hàng Mẫu buying rate (corrected)',
      },
    ],
  });
  t.deepEqual(
    [sourceOnly.recorded, sourceOnly.documents[0].replaced?.source],
    [1, 'Ngân hàng Mẫu buying rate, 2026-08-04'],
    'the same rate with a new source: recorded, naming the source it replaced'
  );
  const out = await write(fyo, 'set_vnd_rates', {
    rates: [
      {
        ...ref,
        rate: '25440',
        source: 'Ngân hàng Mẫu transfer rate, 2026-08-04',
      },
    ],
  });
  t.equal(
    out.documents[0].words,
    `SalesInvoice ${docs.usd}: the VND rate was 25432.5 (Ngân hàng Mẫu buying rate (corrected)); it is now 25440 (Ngân hàng Mẫu transfer rate, 2026-08-04).`,
    'the write names the rate it replaced'
  );
  const got = await read(fyo, 'get_vnd_rates', { documents: [ref] });
  const d = got.documents[0];
  t.deepEqual(
    [d.rate, d.changed, d.history.map((h: Any) => h.rate)],
    ['25440', true, ['25432.5', '25432.5', '25440']],
    'the read uses the latest and names the change'
  );
  const rows = (await fyo.db.getAllRaw('VndRate', {
    fields: ['name'],
    filters: { referenceName: docs.usd },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.equal(rows.length, 3, 'three rows: nothing overwritten');
  const rejects = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (e as Error).message;
    }
    return 'not refused';
  };
  const row = await fyo.doc.getDoc('VndRate', rows[0].name);
  await row.set('rate', '1');
  t.match(
    await rejects(row.sync()),
    /can't be changed/,
    'a recorded rate can’t be edited'
  );
  t.match(
    await rejects((await fyo.doc.getDoc('VndRate', rows[0].name)).delete()),
    /can't be deleted/,
    'nor deleted'
  );
  const kept = (await fyo.db.getAllRaw('VndRate', {
    fields: ['rate'],
    filters: { name: rows[0].name },
  })) as Any[];
  t.deepEqual(
    kept.map((r) => r.rate),
    ['25432.5'],
    'and it is still there, unchanged'
  );
});

test('a resumed call answers as the first attempt would have: what it recorded and replaced (v128 S4-1)', async (t) => {
  const si = await write(fyo, 'create_draft_sales_invoice', {
    party: 'Harbor Buyer (synthetic)',
    date: '2026-08-07',
    receivableAccount: acc('131'),
    items: [
      { item: 'Tư vấn (mẫu)', quantity: 1, rate: '10', tax: 'VAT-10-OUT' },
    ],
  });
  const ref = { referenceType: 'SalesInvoice', referenceName: si.name };
  const args = (rate: string) =>
    ({
      idempotencyKey: 'unused',
      agentId: 'vnd-agent',
      reason: 'resume',
      rates: [{ ...ref, rate, source: 'Mẫu bank' }],
    } as Any);
  const call = (key: string) => ({ key, attach: async () => {} } as Any);
  const run = async (rate: string, key: string) =>
    (await setVndRates.run({ fyo } as Any, args(rate), call(key)))
      .result as Any;
  const rows = async () =>
    (
      (await fyo.db.getAllRaw('VndRate', {
        fields: ['name'],
        filters: { referenceName: si.name },
      })) as Any[]
    ).length;

  await run('25000', 'resume-1');
  const first = await run('25100', 'resume-2');
  t.deepEqual([first.recorded, first.replaced], [1, 1]);
  const again = await run('25100', 'resume-2');
  t.equal(again.resumed, true);
  t.deepEqual(again.documents, first.documents, 'the same answer');
  t.deepEqual([again.recorded, again.replaced], [1, 1]);
  t.equal(await rows(), 2, 'and nothing written twice');

  // Another call recorded a rate in between: not what this one replaced.
  await run('25200', 'resume-3');
  t.deepEqual((await run('25100', 'resume-2')).documents, first.documents);
  t.equal(await rows(), 3);
  // One that changed nothing, run again, still changed nothing.
  t.equal((await run('25200', 'resume-4')).recorded, 0);
});

test('a rate recorded before the document turned VND: kept in its history, and said not to be used (v128 S4-2)', async (t) => {
  const si = await write(fyo, 'create_draft_sales_invoice', {
    party: 'Harbor Buyer (synthetic)',
    date: '2026-08-08',
    receivableAccount: acc('131'),
    items: [
      { item: 'Tư vấn (mẫu)', quantity: 1, rate: '10', tax: 'VAT-10-OUT' },
    ],
  });
  const ref = { referenceType: 'SalesInvoice', referenceName: si.name };
  await write(fyo, 'set_vnd_rates', {
    rates: [{ ...ref, rate: '25000', source: 'Mẫu bank' }],
  });
  const get = async () =>
    (await read(fyo, 'get_vnd_rates', { documents: [ref] })).documents[0];
  t.equal((await get()).notUsed, undefined, 'used while it is in USD');
  const doc = await fyo.doc.getDoc('SalesInvoice', si.name);
  await doc.set('party', 'Sen Trading (mẫu)');
  await doc.set('account', acc('131'));
  await doc.set('currency', 'VND');
  await doc.set('exchangeRate', 0.00004);
  await doc.sync();
  const d = await get();
  t.deepEqual([d.basis, d.rate, d.history.length], ['asEntered', '1', 1]);
  t.match(d.notUsed, /in VND.*isn't used/);
});

test('#122: a discounted VND sale reads its lines and VAT as posted, after the discount (each USD row = its VND row × the rate)', async (t) => {
  await write(fyo, 'update_accounting_settings', { enableDiscounting: true });
  // The agent's draft tool takes no invoice discount: drafted on the model.
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Sen Trading (mẫu)',
    account: acc('131'),
    date: new Date('2026-08-06T00:00:00Z'),
    discountPercent: 7,
    items: [
      {
        item: 'Tư vấn (mẫu)',
        quantity: 3,
        rate: fyo.pesa(1234567),
        tax: 'VAT-10-OUT',
      },
    ],
  } as Any);
  await doc.runFormulas();
  await doc.set('exchangeRate', 0.00004);
  await doc.sync();
  const si = { name: doc.name! };
  await post([{ schemaName: 'SalesInvoice', name: si.name }]);
  // As a fresh process reads it (a restart): not from the cache.
  fyo.doc.removeFromCache('SalesInvoice', si.name);
  const out = await read(fyo, 'get_vnd_rates', {
    documents: [{ referenceType: 'SalesInvoice', referenceName: si.name }],
  });
  const vnd = out.documents[0].byAccount;
  // 3,703,701 less 7% (259,259.07) = 3,444,441.93 → 3,444,442; VAT 344,444.
  t.deepEqual(
    [vnd[acc('5113')], vnd[acc('33311')], vnd[acc('131')]],
    ['-3444442', '-344444', '3788886'],
    'the line and its VAT after the discount, as posted'
  );
  const l = await ledger('SalesInvoice', si.name);
  t.deepEqual(
    Object.keys(l)
      .sort()
      .map((a) => [a, l[a]]),
    Object.keys(vnd)
      .sort()
      .map((a) => [a, Math.round(Number(vnd[a]) * 0.00004 * 100) / 100]),
    'each USD ledger row is its VND row × 0.00004, to the cent'
  );
});

test('set_vnd_rates refuses, saving nothing: a VND document, a rate of 0, a missing document, a document given twice; and books kept in VND', async (t) => {
  const count = async () =>
    ((await fyo.db.getAllRaw('VndRate', { fields: ['name'] })) as Any[]).length;
  const before = await count();
  const ok = {
    referenceType: 'JournalEntry',
    referenceName: docs.je,
    rate: '25000',
    source: 'bank',
  };
  for (const [what, rates, pattern] of [
    [
      'a VND invoice',
      [
        ok,
        {
          referenceType: 'SalesInvoice',
          referenceName: docs.vnd,
          rate: '1',
          source: 'x',
        },
      ],
      /is in VND: its amounts are used as entered/,
    ],
    ['a rate of 0', [{ ...ok, rate: '0' }], /a positive number/],
    [
      'a missing document',
      [{ ...ok, referenceName: 'JV-NOPE' }],
      /doesn't exist/,
    ],
    ['given twice', [ok, ok], /given twice/],
  ] as const) {
    const e = await refusal(fyo, 'set_vnd_rates', { rates });
    t.equal(e.code, 'VALIDATION_ERROR', `${what}: VALIDATION_ERROR`);
    t.match(
      e.message,
      pattern as RegExp,
      `${what}: in words (${e.message.slice(0, 70)}…)`
    );
  }
  t.equal(await count(), before, 'nothing saved by any of them');

  const v = await refusal(vndBooks, 'set_vnd_rates', { rates: [ok] });
  t.deepEqual(
    [v.code, v.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'rates: This company keeps its books in VND, so its documents need no VND rate.',
    ],
    'books in VND: refused in words'
  );
});

test('VAT on USD books: the return is in VND from its documents, with a USD ledger tie', async (t) => {
  const ret = await read(fyo, 'get_vat_return', {
    period: '2026-08',
    carriedForwardIn: '12345',
  });
  t.equal(ret.currency, 'VND');
  t.equal(ret.ledger.currency, 'USD');
  t.equal(ret.ledger.ties, true, 'VAT ties in the books currency');
  const list = await read(fyo, 'get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.equal(list.currency, 'VND');
  const usdRow = list.rows.find((r: Any) => r.invoice === docs.usd);
  t.deepEqual(
    [Number(usdRow.net), Number(usdRow.vat)],
    [94222382, 9422213],
    'USD invoice uses its latest 25440 rate, rounded to whole VND'
  );
  const vndRow = list.rows.find((r: Any) => r.invoice === docs.vnd);
  t.deepEqual(
    [Number(vndRow.net), Number(vndRow.vat)],
    [3703701, 370370],
    'VND invoice uses its amounts as entered'
  );

  const line = (id: string) => ret.indicators.find((i: Any) => i.id === id);
  t.equal(
    Number(line('28').value),
    Number(list.total.vat),
    'form VAT is the document VND sum'
  );
  t.equal(line('22').value, '12345.00', 'carry forward is stated in VND');
  t.ok(
    ret.vndFrom.documents.some(
      (d: Any) => d.referenceName === docs.usd && d.history.length > 1
    ),
    'changed rates named with history'
  );
  const emptyCarry = await read(fyo, 'get_vat_return', { period: '2026-08' });
  t.equal(emptyCarry.indicators.find((i: Any) => i.id === '22').value, '0.00');
  t.ok(
    emptyCarry.notFilled.some((n: Any) => n.ids.includes('22')),
    'USD ledger is never used for VND carry forward'
  );
});

test('VAT purchase: its VND rate feeds [23]/[24], and its posted USD VAT ties', async (t) => {
  await write(fyo, 'create_party', {
    name: 'Sample USD Supplier',
    role: 'Supplier',
  });
  const purchase = await write(fyo, 'create_draft_purchase_invoice', {
    party: 'Sample USD Supplier',
    date: '2026-08-07',
    payableAccount: acc('331'),
    items: [
      { item: 'Tư vấn (mẫu)', quantity: 2, rate: '100.01', tax: 'VAT-8-IN' },
    ],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: purchase.name }]);
  const missing = await readRefusal('get_vat_return', { period: '2026-08' });
  t.equal(
    (missing.details?.documents as Any[])[0].referenceName,
    purchase.name
  );
  await write(fyo, 'set_vnd_rates', {
    rates: [
      {
        referenceType: 'PurchaseInvoice',
        referenceName: purchase.name,
        rate: '25555.5',
        source: 'Sample bank selling rate',
      },
    ],
  });
  const ret = await read(fyo, 'get_vat_return', { period: '2026-08' });
  const value = (id: string) =>
    Number(ret.indicators.find((i: Any) => i.id === id).value);
  t.equal(value('23'), 5111611, '200.02 USD at the invoice rate, whole VND');
  t.equal(value('24'), 408888, '16.00 USD VAT at the invoice rate, whole VND');
  t.equal(ret.ledger.inputVat.declared24, '16.00');
  t.equal(ret.ledger.ties, true);
});

test('VAT: one refusal names all 35 sales and 17 purchases; recording them opens the return', async (t) => {
  const refs: { referenceType: string; referenceName: string }[] = [];
  for (const [kind, count] of [
    ['sales', 35],
    ['purchase', 17],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const sale = kind === 'sales';
      const doc = await write(
        fyo,
        sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
        {
          party: sale ? 'Harbor Buyer (synthetic)' : 'Sample USD Supplier',
          date: '2026-09-04',
          ...(sale
            ? { receivableAccount: acc('131') }
            : { payableAccount: acc('331') }),
          items: [
            {
              item: 'Tư vấn (mẫu)',
              quantity: 1,
              rate: sale ? '120' : '50',
              tax: sale ? 'VAT-10-OUT' : 'VAT-8-IN',
            },
          ],
        }
      );
      refs.push({
        referenceType: sale ? 'SalesInvoice' : 'PurchaseInvoice',
        referenceName: doc.name,
      });
    }
  }
  await post(
    refs.map((d) => ({ schemaName: d.referenceType, name: d.referenceName }))
  );
  const error = await readRefusal('get_vat_return', { period: '2026-09' });
  t.equal(error.details?.count, 52, 'total includes both sides');
  const documents = error.details?.documents as Any[];
  t.deepEqual(
    documents.map((d) => ({
      referenceType: d.referenceType,
      referenceName: d.referenceName,
    })),
    refs,
    'all 52 documents, sales first then purchases, without truncating the correction'
  );
  await write(fyo, 'set_vnd_rates', {
    rates: documents.map((d) => ({
      referenceType: d.referenceType,
      referenceName: d.referenceName,
      rate: '25000',
      source: 'Sample bank transaction rate',
    })),
  });
  const ret = await read(fyo, 'get_vat_return', { period: '2026-09' });
  t.equal(ret.currency, 'VND');
  t.equal(ret.ledger.ties, true, 'one correction opens the complete return');
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
closeTestFyo(vndBooks, `${__filename}-vnd.spec.ts`);
