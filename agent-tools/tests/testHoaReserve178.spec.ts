/**
 * core2 r178 (#104 P2): a homeowners' association's reserve.
 * - Spending from the reserve names its component (COMPONENT_REQUIRED),
 *   on a journal entry and a purchase invoice; the year-end close doesn't.
 * - draft_fund_transfer: four lines, each fund balanced itself, no
 *   interfund rows; the remark; the approval card's sentence, both ways.
 * - list_reserve_components: per component, in the period and to date.
 * Synthetic companies only.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { UI_DRAFT_TOOLS, uiDraftInput } from 'server/routes/uiDrafts';
import { VIEWER_VIEWS } from '../approverHttp';
import { check, coverage, shapeOfExport } from './typeShape';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-hoa-reserve-178-0123456789';

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const plain: Fyo = getTestFyo({ postingGate: approvalsPostingGate });

let seq = 0;
const readOn = async (f: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(f, tool, input)).result as Any;
const read = (tool: string, input: Record<string, unknown> = {}) =>
  readOn(fyo, tool, input);
const writeOn = (f: Fyo, tool: string, input: Record<string, unknown>) =>
  readOn(f, tool, {
    idempotencyKey: `reserve-${tool}-${++seq}`,
    agentId: 'hoa-reserve-agent',
    reason: 'March reserve contribution',
    ...input,
  });
const write = (tool: string, input: Record<string, unknown>) =>
  writeOn(fyo, tool, input);
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as Any;
  }
  throw new Error('expected a refusal');
};
async function post(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
}
const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
const je = async (date: string, ref: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;
const rowsOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .map((r) => [r.account, Number(r.debit), Number(r.credit)])
    .sort();

const SENTENCE =
  'Line 1 spends from the reserve fund (7000 - Reserve expenditures), so it must name its component, such as "Roof replacement". Choose it in Component, or create one.';

test('setup: an association on the HOA chart, and a company with no funds', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Birch Lane Owners Association',
      bankName: 'Operating checking',
      organizationType: 'hoa',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(plain, {
      country: 'United States',
      companyName: 'Plain Sample LLC',
      bankName: 'Checking',
      fiscalYearStart: '2026-01-01',
    } as Any),
    plain
  );
  for (const name of ['Roof replacement', 'Paving 2027'])
    await write('create_project', { name });
  // Opening money in each fund.
  await post([
    await je('2026-01-02', 'OPEN', [
      { account: acc('1021'), debit: '50000' },
      { account: acc('1051'), debit: '30000' },
      { account: acc('3100'), credit: '50000' },
      { account: acc('3200'), credit: '30000' },
    ]),
  ]);
  t.pass('ready');
});

test('COMPONENT_REQUIRED: a journal line on 7000 with no component, in Product/UX words', async (t) => {
  const err = await refusal(
    write('create_draft_journal_entry', {
      date: '2026-03-10',
      lines: [
        { account: acc('7000'), debit: '1800' },
        { account: acc('1051'), credit: '1800' },
      ],
    })
  );
  t.ok(String(err.message).includes(SENTENCE), err.message);
  t.equal(
    err.details?.coreCode,
    'COMPONENT_REQUIRED',
    JSON.stringify(err.details)
  );
  t.equal(err.details?.field, 'lines[0].project');
  const ok = await je('2026-03-10', 'ROOF-1', [
    { account: acc('7000'), debit: '1800', project: 'Roof replacement' },
    { account: acc('1051'), credit: '1800' },
  ]);
  t.ok(ok, 'with its component, it saves');
  await post([ok]);
  const op = await refusal(
    write('create_draft_journal_entry', {
      date: '2026-03-11',
      lines: [
        { account: acc('6300'), debit: '100' },
        { account: acc('1021'), credit: '100' },
      ],
    })
  ).catch(() => null);
  t.equal(op, null, 'never asked of an operating expense');
});

test('COMPONENT_REQUIRED on a purchase invoice line too', async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'Summit Roofing (sample)', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Roof work',
      itemType: 'Service',
      expenseAccount: acc('7000'),
      incomeAccount: acc('4920'),
      for: 'Purchases',
    })
    .sync();
  const pi = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Summit Roofing (sample)',
    date: '2026-04-01',
    account: acc('2020'),
    items: [{ item: 'Roof work', quantity: 1, rate: fyo.pesa(500) }],
  });
  let message = '';
  try {
    await pi.sync();
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(message.includes(SENTENCE), message);
});

test('draft_fund_transfer: operating to reserve, four lines, no interfund rows; the card', async (t) => {
  const out = await write('draft_fund_transfer', {
    from: 'operating',
    to: 'Reserve fund',
    amount: '20000',
    date: '2026-03-31',
  });
  t.deepEqual(out.transfer, {
    from: 'Operating fund',
    to: 'Reserve fund',
    amount: '20000',
  });
  const doc = await fyo.doc.getDoc('JournalEntry', out.name);
  t.equal(
    doc.userRemark,
    'Transfer from operating fund to reserve fund: March reserve contribution'
  );
  const preview = (await (doc as Any).getPosting()).entries.map((e: Any) => [
    e.account,
    e.debit.float,
    e.credit.float,
  ]);
  t.deepEqual(
    preview.sort(),
    [
      [acc('3910'), 20000, 0],
      [acc('1021'), 0, 20000],
      [acc('1051'), 20000, 0],
      [acc('3920'), 0, 20000],
    ].sort(),
    'each fund balanced itself: no 1190/1191'
  );
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: out.name,
    action: 'submit',
  });
  const view = await read('get_approval', { id: req.approval.id });
  t.deepEqual(view.approval?.fundTransfer ?? view.fundTransfer, {
    from: 'Operating fund',
    to: 'Reserve fund',
    amount: '20,000.00',
    amountValue: '20000.00',
    sentence:
      'Moves 20,000.00 from the operating fund to the reserve fund. Nothing is spent.',
  });
  await post([out.name]).catch(() => undefined);
  t.deepEqual(await rowsOf(out.name), preview.sort(), 'posted as previewed');
});

test('the reverse transfer, and its card the other way round', async (t) => {
  const out = await write('draft_fund_transfer', {
    from: 'reserve',
    to: 'operating',
    amount: '1800',
    date: '2026-04-15',
    reason: 'repay operating for the roof patch',
  });
  const doc = await fyo.doc.getDoc('JournalEntry', out.name);
  t.equal(
    doc.userRemark,
    'Transfer from reserve fund to operating fund: repay operating for the roof patch'
  );
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: out.name,
    action: 'submit',
  });
  const view = await read('get_approval', { id: req.approval.id });
  t.equal(
    (view.approval?.fundTransfer ?? view.fundTransfer)?.sentence,
    'Moves 1,800.00 from the reserve fund to the operating fund. Nothing is spent.'
  );
});

test('a fund with two bank accounts: named, else refused naming both', async (t) => {
  await fyo.doc
    .getNewDoc('Account', {
      name: '1052 - Reserve money market',
      accountNumber: '1052',
      parentAccount: acc('1050'),
      rootType: 'Asset',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  const err = await refusal(
    write('draft_fund_transfer', {
      from: 'operating',
      to: 'reserve',
      amount: '100',
      date: '2026-05-01',
    })
  );
  t.equal(
    err.message,
    'toAccount: the reserve fund has 2 bank accounts (1051 - Reserve savings, 1052 - Reserve money market); name the one the money moves through'
  );
  const ok = await write('draft_fund_transfer', {
    from: 'operating',
    to: 'reserve',
    amount: '100',
    date: '2026-05-01',
    toAccount: '1052',
  });
  const doc = await fyo.doc.getDoc('JournalEntry', ok.name);
  t.ok(
    (doc.accounts as Any[]).some(
      (r) =>
        r.account === '1052 - Reserve money market' && r.debit.float === 100
    )
  );
  const wrong = await refusal(
    write('draft_fund_transfer', {
      from: 'operating',
      to: 'reserve',
      amount: '100',
      date: '2026-05-01',
      toAccount: acc('1021'),
    })
  );
  t.ok(
    String(wrong.message).includes(
      "isn't a bank or cash account of the reserve fund"
    ),
    wrong.message
  );
});

test('refused: the same fund twice, an unknown fund, a company with no funds', async (t) => {
  const same = await refusal(
    write('draft_fund_transfer', {
      from: 'reserve',
      to: 'Reserve fund',
      amount: '1',
      date: '2026-05-01',
    })
  );
  t.equal(same.message, 'to: is Reserve fund, the fund the money leaves');
  const unknown = await refusal(
    write('draft_fund_transfer', {
      from: 'capital',
      to: 'reserve',
      amount: '1',
      date: '2026-05-01',
    })
  );
  t.equal(
    unknown.message,
    'from: no fund "capital"; this company\'s funds are "operating" (Operating fund) and "reserve" (Reserve fund)'
  );
  const none = await refusal(
    writeOn(plain, 'draft_fund_transfer', {
      from: 'operating',
      to: 'reserve',
      amount: '1',
      date: '2026-05-01',
    })
  );
  t.equal(none.details?.reason, 'NO_FUNDS');
  const list = await refusal(
    readOn(plain, 'list_reserve_components', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  );
  t.equal(list.details?.reason, 'NO_FUNDS');
});

test('list_reserve_components: per component, in the period and to date', async (t) => {
  await post([
    await je('2026-05-01', 'PAVE-1', [
      { account: acc('7000'), debit: '500', project: 'Paving 2027' },
      { account: acc('1051'), credit: '500' },
    ]),
  ]);
  const out = await read('list_reserve_components', {
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(out.components, [
    {
      component: 'Paving 2027',
      spentInPeriod: '500.00',
      spentToDate: '500.00',
    },
    {
      component: 'Roof replacement',
      spentInPeriod: '0.00',
      spentToDate: '1800.00',
    },
  ]);
  t.equal(out.noComponent, undefined);
  t.deepEqual(out.total, { spentInPeriod: '500.00', spentToDate: '2300.00' });
  t.deepEqual(out.accounts, [acc('7000')]);
});

test("core2 r182 (#104 P6): the view route, the owner's draft, the card's decimal", async (t) => {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: 'reserve-components',
      query: { from: '2026-04-01', to: '2026-06-30' },
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: { reserveComponents: unknown } };
  t.equal(out.status, 200);
  const v = JSON.parse(JSON.stringify(out.payload)) as {
    reserveComponents: unknown;
  };
  const errs: string[] = [];
  check(
    v.reserveComponents,
    shapeOfExport('agent-tools/viewTypes.ts', 'ReserveComponentsAnswer'),
    'ReserveComponentsAnswer',
    errs,
    coverage()
  );
  t.deepEqual(
    errs,
    [],
    'GET /api/view/reserve-components matches its view type'
  );
  t.deepEqual(
    v.reserveComponents,
    await read('list_reserve_components', {
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
    }),
    "the tool's answer"
  );
  t.ok(VIEWER_VIEWS.has('reserve-components'), 'a viewer sign-in reads it');

  t.equal(UI_DRAFT_TOOLS['fund-transfer'], 'draft_fund_transfer');
  const { input } = uiDraftInput({
    from: 'operating',
    to: 'reserve',
    toAccount: '1051',
    amount: '750.00',
    date: '2026-07-01',
    memo: 'July reserve contribution (synthetic)',
    draftedBy: 'Dana Example',
    idempotencyKey: 'ui-fund-transfer-0001',
  });
  const drafted = (
    await invokeAgentTool(fyo, UI_DRAFT_TOOLS['fund-transfer'], input)
  ).result as { name: string; status?: string; transfer: unknown };
  t.deepEqual(
    drafted.transfer,
    { from: 'Operating fund', to: 'Reserve fund', amount: '750.00' },
    "drafted from the page's body, for the owner to send"
  );
  const je = await fyo.doc.getDoc('JournalEntry', drafted.name);
  t.equal(
    je.get('userRemark'),
    'Transfer from operating fund to reserve fund: July reserve contribution (synthetic)',
    "the remark takes the page's memo, not the route's reason"
  );
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: drafted.name,
    action: 'submit',
  });
  const card = await read('get_approval', { id: req.approval.id });
  t.deepEqual(
    [
      (card.approval?.fundTransfer ?? card.fundTransfer)?.amount,
      (card.approval?.fundTransfer ?? card.fundTransfer)?.amountValue,
    ],
    ['750.00', '750.00']
  );
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
closeTestFyo(plain, __filename);
