/**
 * #104 P1 (core-dev, team/core-dev/plan-104.md §P1; core-dev-2's reading
 * M1–M3): a homeowners' association's funds, on a synthetic association
 * ("Birch Lane Owners Association", made up; shared rule 9).
 *
 * - setup seeds "Operating fund" and "Reserve fund"; each account's fund
 *   is resolved up its tree, so an account added under a reserve group is
 *   the reserve's;
 * - every posting balances within each fund: a roof paid from operating
 *   cash adds 1190/1191 rows (M1: in getPosting, so the approval preview
 *   shows them; M2: no party, so a customer's balance doesn't move);
 * - a transfer that balances each fund itself gets no interfund rows;
 * - a company on any other chart posts exactly as before.
 */
import { Fyo } from 'fyo';
import { accountFunds, listFunds } from 'models/fund/funds';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { handleViewRequest } from '../viewHttp';
import { check, coverage, shapeOfExport } from './typeShape';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-hoa-funds-104-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `funds-${tool}-${++seq}`,
    agentId: 'hoa-funds-agent',
    reason: 'the association month',
    ...input,
  });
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
  return req;
}
const je = async (date: string, ref: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
const rowsOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'party'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  ).map((r) => [
    r.account,
    Number(r.debit),
    Number(r.credit),
    String(r.party ?? ''),
  ]);

test('setup seeds the two funds; accounts take their fund up the tree', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Birch Lane Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  const funds = await listFunds(fyo);
  t.deepEqual(
    funds.map((f) => [
      f.name,
      f.kind,
      f.interfundAccount,
      f.operatingInterfundAccount,
    ]),
    [
      ['Operating fund', 'Operating', null, null],
      ['Reserve fund', 'Reserve', acc('1191'), acc('1190')],
    ],
    'Operating first; the reserve pairs with it through 1191 and 1190'
  );
  const of = await accountFunds(fyo, 'Operating fund');
  t.deepEqual(
    [
      '1021',
      '1051',
      '1190',
      '1191',
      '1400',
      '2020',
      '3100',
      '3200',
      '4110',
      '4950',
      '6300',
      '7000',
    ].map((n) => of.get(acc(n))),
    [
      'Operating fund',
      'Reserve fund',
      'Operating fund',
      'Reserve fund',
      'Reserve fund',
      'Reserve fund',
      'Operating fund',
      'Reserve fund',
      'Operating fund',
      'Reserve fund',
      'Operating fund',
      'Reserve fund',
    ],
    "the reserve's bank (under 1050), its interfund side, investments, payables, balance, interest and expenditures"
  );
});

test('a roof paid from operating cash: the posting balances within each fund', async (t) => {
  // #104 P2: spending from the reserve names its component (a project).
  await fyo.doc.getNewDoc('Project', { name: 'Roof replacement' }).sync();
  const roof = await je('2026-03-10', 'ROOF-PATCH', [
    { account: acc('7000'), debit: '1800', project: 'Roof replacement' },
    { account: acc('1021'), credit: '1800' },
  ]);
  const doc = await fyo.doc.getDoc('JournalEntry', roof);
  const preview = (await (doc as Any).getPosting()).entries.map((e: Any) => [
    e.account,
    e.debit.float,
    e.credit.float,
  ]);
  t.deepEqual(
    preview,
    [
      [acc('7000'), 1800, 0],
      [acc('1021'), 0, 1800],
      [acc('1191'), 0, 1800],
      [acc('1190'), 1800, 0],
    ],
    'M1: getPosting gives the interfund pair: the reserve owes operating 1,800'
  );
  await post([roof]);
  t.deepEqual(
    (await rowsOf(roof)).sort(),
    [
      [acc('1021'), 0, 1800, ''],
      [acc('1190'), 1800, 0, ''],
      [acc('1191'), 0, 1800, ''],
      [acc('7000'), 1800, 0, ''],
    ].sort(),
    'posted as previewed; the generated rows carry no party (M2)'
  );
});

test('a transfer that balances each fund itself gets no interfund rows', async (t) => {
  const transfer = await je('2026-03-31', 'TRANSFER-03', [
    { account: acc('3910'), debit: '2000' },
    { account: acc('1021'), credit: '2000' },
    { account: acc('1051'), debit: '2000' },
    { account: acc('3920'), credit: '2000' },
  ]);
  await post([transfer]);
  t.equal((await rowsOf(transfer)).length, 4, 'four rows, as given');
});

test("M2: a payment's generated rows carry no party; the owner's rows are only the receivable", async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'Avery Lane', role: 'Customer' })
    .sync();
  const pay = fyo.doc.getNewDoc('Payment', {
    paymentType: 'Receive',
    party: 'Avery Lane',
    date: '2026-04-02',
    account: acc('1110'),
    paymentAccount: acc('1051'),
    amount: fyo.pesa(250),
  }) as Any;
  const rows = (await pay.getPosting()).entries.map((e: Any) => [
    e.account,
    e.debit.float,
    e.credit.float,
    e.party,
  ]);
  t.deepEqual(
    rows,
    [
      [acc('1051'), 250, 0, 'Avery Lane'],
      [acc('1110'), 0, 250, 'Avery Lane'],
      [acc('1191'), 0, 250, ''],
      [acc('1190'), 250, 0, ''],
    ],
    "received into the reserve's savings: the reserve owes operating 250; the pair names no one"
  );
});

test('the year closes each fund into its own balance', async (t) => {
  await post([
    await je('2026-06-30', 'RES-INT', [
      { account: acc('1051'), debit: '100' },
      { account: acc('4950'), credit: '100' },
    ]),
    await je('2026-07-01', 'ASSESS-07', [
      { account: acc('1021'), debit: '10000' },
      { account: acc('4110'), credit: '10000' },
    ]),
  ]);
  const out = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.equal(out.drafts.length, 1, 'one closing draft');
  const doc = await fyo.doc.getDoc('JournalEntry', out.drafts[0].name);
  const lines = ((doc.accounts ?? []) as Any[])
    .map((r) => [r.account, Number(r.debit.float), Number(r.credit.float)])
    .sort();
  t.deepEqual(
    lines,
    [
      [acc('3100'), 0, 10000],
      [acc('3200'), 1700, 0],
      [acc('4110'), 10000, 0],
      [acc('4950'), 100, 0],
      [acc('7000'), 0, 1800],
    ].sort(),
    "operating's 10,000 into 3100; the reserve's 100 less the roof's 1,800 into 3200"
  );
  const posting = (await (doc as Any).getPosting()).entries.length;
  t.equal(posting, 5, 'it balances within each fund itself: no interfund rows');
  await post(out.drafts.map((d: Any) => d.name));
  t.pass('posted');
});

test("FUND_CHANGE_REFUSED: an account with posted rows keeps its fund; a new one takes its group's", async (t) => {
  const roof = await fyo.doc.getDoc('Account', acc('7000'));
  await roof.set('fund', 'Operating fund');
  let refused = '';
  try {
    await roof.sync();
  } catch (e) {
    refused = String((e as Error).message);
  }
  t.ok(
    refused.includes(
      "can't move from the Reserve fund to the Operating fund"
    ) && refused.includes('it has posted rows'),
    `refused: ${refused}`
  );
  const group = await fyo.doc.getDoc('Account', acc('1050'));
  await group.set('fund', 'Operating fund');
  refused = '';
  try {
    await group.sync();
  } catch (e) {
    refused = String((e as Error).message);
  }
  t.ok(
    refused.includes(`${acc('1051')}, under it, has posted rows`),
    `a group: refused for the account under it (${refused})`
  );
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
  const of = await accountFunds(fyo, 'Operating fund');
  t.equal(
    of.get('1052 - Reserve money market'),
    'Reserve fund',
    "a new account under the reserve's bank group is the reserve's"
  );
  const fresh = await fyo.doc.getDoc('Account', '1052 - Reserve money market');
  await fresh.set('fund', 'Operating fund');
  await fresh.sync();
  t.equal(
    (await accountFunds(fyo, 'Operating fund')).get(
      '1052 - Reserve money market'
    ),
    'Operating fund',
    'an account with no posted rows may change fund'
  );
});

test('a reserve account and its fund load from a cold cache (no link loop)', async (t) => {
  for (const n of ['1190', '1191', '3100', '3200'])
    fyo.doc.removeFromCache('Account', acc(n));
  for (const f of ['Operating fund', 'Reserve fund'])
    fyo.doc.removeFromCache('Fund', f);
  const loaded = await Promise.race([
    fyo.doc.getDoc('Account', acc('1191')).then((d) => d.get('fund')),
    new Promise((resolve) => setTimeout(() => resolve('timed out'), 5000)),
  ]).catch((e) => `threw: ${String((e as Error).message).slice(0, 80)}`);
  t.equal(loaded, 'Reserve fund', '1191 loads, naming the Reserve fund');
  for (const n of ['1190', '1191', '3100', '3200'])
    fyo.doc.removeFromCache('Account', acc(n));
  for (const f of ['Operating fund', 'Reserve fund'])
    fyo.doc.removeFromCache('Fund', f);
  const fund = await fyo.doc.getDoc('Fund', 'Reserve fund');
  t.equal(
    fund.get('interfundAccount'),
    acc('1191'),
    "the fund's accounts are names"
  );
  await fund.set('balanceAccount', acc('1051'));
  let refused = '';
  try {
    await fund.sync();
  } catch (e) {
    refused = String((e as Error).message);
  }
  t.ok(
    refused.includes('must be an Equity account, not a group'),
    `a balance account must be equity: ${refused}`
  );
});

test('P1b: the statement of revenues, expenses and changes in fund balances', async (t) => {
  const pl = await read('get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    groupBy: 'fund',
  });
  const row = (l: Any) => [l.label, ...l.amounts, l.total];
  t.deepEqual(
    [pl.title, pl.columns],
    [
      'Statement of revenues, expenses and changes in fund balances',
      ['Operating fund', 'Reserve fund', 'Total'],
    ],
    "W3's title and columns"
  );
  t.deepEqual(
    [...pl.revenues.map(row), ...pl.expenses.map(row), row(pl.excess)],
    [
      [acc('4110'), '10000.00', '0.00', '10000.00'],
      [acc('4950'), '0.00', '100.00', '100.00'],
      [acc('7000'), '0.00', '1800.00', '1800.00'],
      [
        'Excess (deficit) of revenues over expenses',
        '10000.00',
        '-1700.00',
        '8300.00',
      ],
    ],
    "each account in its fund's column; the close left out"
  );
  t.deepEqual(
    pl.changesInFundBalances.map(row),
    [
      ['Fund balance at start', '0.00', '0.00', '0.00'],
      [
        'Excess (deficit) of revenues over expenses',
        '10000.00',
        '-1700.00',
        '8300.00',
      ],
      ['Transfers in (out)', '-2000.00', '2000.00', '0.00'],
      ['Fund balance at end', '8000.00', '300.00', '8300.00'],
    ],
    'changes in fund balances: one figure, one name (W3)'
  );
});

test('P1b: the balance sheet by fund words the pair by balance (W2)', async (t) => {
  const bs = await read('get_balance_sheet', {
    date: '2026-12-31',
    groupBy: 'fund',
  });
  const row = (l: Any) => [l.label, ...l.amounts, l.total];
  t.deepEqual(
    [
      ...bs.assets.map(row),
      row(bs.totalAssets),
      ...bs.liabilities.map(row),
      row(bs.fundBalances),
      bs.balanced,
    ],
    [
      [acc('1021'), '6200.00', '0.00', '6200.00'],
      [acc('1051'), '0.00', '2100.00', '2100.00'],
      ['Due from reserve fund', '1800.00', '0.00', '0.00'],
      ['Total assets', '8000.00', '2100.00', '8300.00'],
      ['Due to operating fund', '0.00', '1800.00', '0.00'],
      ['Fund balance at end', '8000.00', '300.00', '8300.00'],
      true,
    ],
    'operating is owed 1,800 (an asset), the reserve owes it (a liability); 0 in Total; each fund balances'
  );
});

test('P1b: a line on an interfund account is refused, except an opening entry with equal and opposite lines', async (t) => {
  const refused = (f: () => Promise<unknown>) =>
    f().then(
      () => null,
      (e) => {
        const err = e as Any;
        return [err.code, err.details?.reason, err.details?.field, err.message];
      }
    );
  const drafts = async () =>
    (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })).length;
  const before = await drafts();
  t.deepEqual(
    await refused(() =>
      je('2026-12-20', 'P1B-HAND', [
        { account: acc('1021'), credit: '100' },
        { account: acc('1191'), debit: '100' },
      ])
    ),
    [
      'BUSINESS_RULE_VIOLATION',
      'INTERFUND_ACCOUNT_MANAGED',
      'lines[1].account',
      `Line 2 posts to ${acc(
        '1191'
      )}, which Pacioli keeps itself: when one fund pays for another, Pacioli adds what they owe each other. Post the line to where the money moved instead, such as ${acc(
        '1051'
      )} or ${acc(
        '3910'
      )}; for starting balances between funds, use the opening entry. Nothing was saved.`,
    ],
    'INTERFUND_ACCOUNT_MANAGED at save (words-p1b B1, with the S4s)'
  );
  const opening = (lines: Any[]) => () =>
    write('create_draft_journal_entry', {
      date: '2026-12-21',
      entryType: 'Opening Entry',
      userRemark: 'synthetic opening balances between funds',
      lines,
    });
  t.deepEqual(
    (
      await refused(
        opening([
          { account: acc('1190'), debit: '500' },
          { account: acc('3100'), credit: '500' },
          { account: acc('3200'), debit: '400' },
          { account: acc('1191'), credit: '400' },
        ])
      )
    )?.slice(1),
    [
      'INTERFUND_OPENING_UNEQUAL',
      'lines',
      `This opening entry's lines on ${acc('1190')} and ${acc(
        '1191'
      )} differ by 100.00: what one fund is owed, the other owes, so they must be equal and opposite. Correct the amounts. Nothing was saved.`,
    ],
    'an opening entry naming the difference (Product/UX S3)'
  );
  t.equal(await drafts(), before, 'neither was saved');
  const equal = await opening([
    { account: acc('1190'), debit: '500' },
    { account: acc('3100'), credit: '500' },
    { account: acc('3200'), debit: '500' },
    { account: acc('1191'), credit: '500' },
  ])();
  t.equal(
    await refused(() =>
      write('request_approval', {
        schemaName: 'JournalEntry',
        name: equal.name,
      })
    ),
    null,
    'equal and opposite: an opening balance between funds is saved and can be approved'
  );
});

test('core r138 (#104 P6): the statements by fund and the funds over HTTP', async (t) => {
  const view = async (route: string, query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route,
        query,
        params: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  const shapeErrors = (value: unknown, type: string) => {
    const errs: string[] = [];
    check(
      JSON.parse(JSON.stringify(value)),
      shapeOfExport('agent-tools/viewTypes.ts', type),
      type,
      errs,
      coverage()
    );
    return errs;
  };
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

  const pl = await view('profit-and-loss', {
    from: '2026-01-01',
    to: '2026-12-31',
    groupBy: 'fund',
  });
  t.deepEqual(
    [
      pl.status,
      shapeErrors(pl.payload.profitAndLoss, 'FundProfitAndLossAnswer'),
    ],
    [200, []],
    'GET /api/view/profit-and-loss?groupBy=fund matches its view type'
  );
  t.deepEqual(
    plain(pl.payload.profitAndLoss),
    await read('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      groupBy: 'fund',
    }),
    "the tool's statement by fund, as it is"
  );
  const bs = await view('balance-sheet', {
    date: '2026-12-31',
    groupBy: 'fund',
  });
  t.deepEqual(
    [bs.status, shapeErrors(bs.payload.balanceSheet, 'FundBalanceSheetAnswer')],
    [200, []],
    'GET /api/view/balance-sheet?groupBy=fund matches its view type'
  );
  t.deepEqual(
    plain(bs.payload.balanceSheet),
    await read('get_balance_sheet', { date: '2026-12-31', groupBy: 'fund' }),
    "the tool's balance sheet by fund, as it is"
  );
  const funds = await view('funds', {});
  t.deepEqual(
    [funds.status, shapeErrors({ funds: funds.payload.funds }, 'FundsAnswer')],
    [200, []],
    'GET /api/view/funds matches its view type'
  );
  t.deepEqual(
    plain(funds.payload.funds).map((f: Any) => [
      f.name,
      f.kind,
      f.balanceAccount,
      f.interfundAccount,
    ]),
    [
      ['Operating fund', 'Operating', acc('3100'), null],
      ['Reserve fund', 'Reserve', acc('3200'), acc('1191')],
    ],
    'the operating fund first, then the reserve, with their accounts'
  );
  const gl = await view('general-ledger', {
    from: '2026-01-01',
    to: '2026-12-31',
    groupBy: 'fund',
  });
  t.equal(
    gl.status,
    400,
    'the general ledger takes no fund grouping (a query error)'
  );
});

closeTestFyo(fyo, __filename);
