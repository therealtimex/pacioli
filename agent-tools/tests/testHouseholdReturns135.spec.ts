/**
 * Pacioli (#135, task hh3): a Vietnamese household business's returns'
 * figures, a preview: 01/TKN-CNKD (the yearly revenue notice, 1 bn or
 * less), 01/CNKD (the quarterly return above 1 bn) and 01/BK-STK (the bank
 * and e-wallet notice), with their due dates, and the crossing quarter.
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Tạp Hóa Lại**: a shop that crosses 1 bn twice (hh2 FU 8). Goods
 *   600 m on 10/02 and 500 m on 10/05 (1.1 bn: over on 10/05, Q2); the May
 *   sale returned in full on 05/07 (0.6 bn: back under in Q3); goods 600 m
 *   on 10/11 (1.2 bn: over again on 10/11, Q4).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-household-returns-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 135';
let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  code: (c: string) => Promise<string>;
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
}

async function company(name: string, organizationType = 'household') {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  const code = async (c: string) => {
    const a = await getAccountByCode(fyo, c);
    if (!a) throw new Error(`no account ${c}`);
    return typeof a === 'string' ? a : (a as Any).name;
  };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `hh3-${tool}-${++seq}`,
      agentId: 'household-agent',
      reason: 'household returns test',
      ...input,
    });
  return { fyo, code, read, write } as Co;
}

async function items(co: Co, list: [string, string, '5111' | '5113'][]) {
  for (const [item, line, account] of list)
    await co.fyo.doc
      .getNewDoc('Item', {
        name: item,
        rate: co.fyo.pesa(1),
        for: 'Sales',
        itemType: account === '5113' ? 'Service' : 'Product',
        incomeAccount: await co.code(account),
        businessLine: line,
      })
      .sync();
  await co.fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await co.code('131'),
    })
    .sync();
}

/** Post a draft through an approved batch. */
async function post(co: Co, name: string) {
  const req = await co.write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
  });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await co.write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

/** One invoice of one line; its name. */
async function sale(co: Co, date: string, item: string, millions: number) {
  const inv = await co.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date,
    items: [{ item, quantity: 1, rate: M(millions), tax: null }],
  });
  await post(co, inv.name);
  return inv.name as string;
}

/** The whole invoice returned on a day. */
async function giveBack(co: Co, invoice: string, date: string) {
  const note = await co.write('create_draft_credit_note', {
    returnReason: 'Khách trả lại hàng (thử)',
    invoiceType: 'SalesInvoice',
    invoice,
    date,
  });
  await post(co, note.name);
}

/* ------------------------------------------------------------------ */

let again: Co;

test('setup: a shop that crosses 1 bn, goes back under, and crosses again', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  again = await company('Tạp Hóa Lại');
  await items(again, [['Hàng Lại Thử', 'Bán tạp hóa', '5111']]);
  await sale(again, '2026-02-10', 'Hàng Lại Thử', 600);
  const may = await sale(again, '2026-05-10', 'Hàng Lại Thử', 500);
  await giveBack(again, may, '2026-07-05');
  await sale(again, '2026-11-10', 'Hàng Lại Thử', 600);
  const th = await again.read('get_household_threshold', {
    asOf: '2026-12-31',
  });
  t.equal(th.revenueToDate, M(1200), '1.2 bn for the year');
});

test('hh2 FU 8: the second crossing carries the year from 1 January again', async (t) => {
  const q = (quarter: string) =>
    again.read('get_household_tax', { quarter }) as Promise<Any>;
  const q2 = await q('2026-Q2');
  t.deepEqual(
    [q2.flags.catchUp, q2.yearToDate.crossedOn, q2.vatSpan.from],
    [true, '2026-05-10', '2026-01-01'],
    'Q2: over on 10/05, the VAT span from 1 January'
  );
  const q3 = await q('2026-Q3');
  t.deepEqual(
    [q3.flags.backUnder, q3.flags.catchUp, q3.vatSpan.from],
    [true, false, '2026-01-01'],
    'Q3: back under after the return; the year so far given back'
  );
  const q4 = await q('2026-Q4');
  t.deepEqual(
    [q4.flags.catchUp, q4.yearToDate.crossedOn, q4.vatSpan.from],
    [true, '2026-11-10', '2026-01-01'],
    'Q4: over again on 10/11, the catch-up said, the span from 1 January'
  );
  t.ok(
    (q4.notes as Any[]).some(
      (n) => n.key === 'catchUp' && n.words.vi.includes('10/11/2026')
    ),
    "Q4's catch-up note names 10/11/2026"
  );
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
