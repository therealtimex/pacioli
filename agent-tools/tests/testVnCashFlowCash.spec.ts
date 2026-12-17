/**
 * Task vn10 piece 2 (#108, #110): the Vietnamese cash flow forms' lines 21
 * to 36 show cash that moved (TT133 Điều 81 §2.4.1.7, 2.4.1.10; Circular 99
 * Phụ lục IV, B03-DN 1.7, 1.10), on a synthetic TT133 and a synthetic
 * Circular 99 company. One case a month of 2026, read for that month:
 *
 * - Jan: an asset contributed as capital, 100: no line;
 * - Feb: an asset bought on credit, 80: no line;
 * - Mar: that invoice paid: 21;
 * - Apr: a loan of 200 taken and 80 of it repaid: 33 and 34, gross;
 * - May: profit of 20 declared, 15 of it paid: 35 (36) −15;
 * - Jun: (Circular 99) income tax of 6 paid and deferred tax of 2: 15 −6;
 * - Jul: a machine (90) and goods (60) bought on credit: no 21;
 * - Aug: the bank pays both suppliers straight from a loan: 33 +150, 21 −90,
 *   the goods' 60 in payables;
 * - Sep: a machine (30) bought straight from a loan, no supplier row: 33, 21.
 *
 * Amounts in millions. All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-cash-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lines = Record<string, number>;

for (const type of ['tt133', 'tt99'] as const) {
  const t99 = type === 'tt99';
  const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
  const capital = t99 ? '41111' : '4111';
  const dividends = t99 ? '332' : '3388';
  const asset = t99 ? '211' : '2111';
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `vn-cash-${++seq}`,
      agentId: 'cash-agent',
      reason: 'cash flow lines test',
      ...input,
    });
  const post = async (schemaName: string, name: string) => {
    const req = await write('request_batch_approval', {
      documents: [{ schemaName, name }],
    });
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
    if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt));
  };
  type Line = [string, number, Record<string, unknown>?];
  const je = async (date: string, lines: Line[]) => {
    const d = await write('create_draft_journal_entry', {
      date,
      lines: lines.map(([account, m, more]) => ({
        account,
        [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
        ...more,
      })),
    });
    await post('JournalEntry', d.name);
  };
  const tax = 'Không thuế mẫu';
  /** The account with this number, by name, as a document field takes it. */
  const named = async (accountNumber: string) => {
    const [a] = await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber },
    });
    return String(a.name);
  };
  /** A bill whose one line posts to `account`. */
  const bill = async (
    date: string,
    party: string,
    account: string,
    m: number
  ) => {
    const d = await write('create_draft_purchase_invoice', {
      party,
      date,
      items: [{ item: 'Hàng mẫu', quantity: 1, rate: String(m * 1e6), tax }],
    });
    const doc = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Any;
    await doc.items[0].set('account', await named(account));
    await doc.sync();
    await post('PurchaseInvoice', d.name);
    return d.name as string;
  };
  const settles = (party: string, name: string) => ({
    party,
    against: { schemaName: 'PurchaseInvoice', name },
  });
  /** The month's lines with a figure, in millions; the checks must tie. */
  const month = async (t: test.Test, m: string): Promise<Lines> => {
    const end = new Date(Date.UTC(2026, Number(m), 0)).getUTCDate();
    const out = await read('get_statutory_form', {
      form,
      fromDate: `2026-${m}-01`,
      toDate: `2026-${m}-${end}`,
    });
    t.deepEqual(
      out.checks.filter((c: Any) => !c.ties),
      [],
      `${m}: 50, 60 and 70 tie`
    );
    return Object.fromEntries(
      out.lines
        .filter(
          (l: Any) =>
            l.source.kind !== 'formula' &&
            !l.checkOnly &&
            !['60', '61'].includes(l.code) &&
            Number(l.amounts.current)
        )
        .map((l: Any) => [l.code, Number(l.amounts.current) / 1e6])
    );
  };

  test(`${type} cash lines: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Dòng Tiền Mẫu',
      currency: 'VND',
      organizationType: type,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Tax', {
        name: tax,
        details: [{ account: await named('1331'), rate: 0 }],
      })
      .sync();
    for (const name of ['NCC Máy Mẫu', 'NCC Hàng Mẫu', 'Chủ Vốn Mẫu'])
      await write('create_party', { name, role: 'Supplier' });
    await write('create_item', {
      name: 'Hàng mẫu',
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount: await named('5111'),
      expenseAccount: await named(t99 ? '6427' : '6422'),
      tax,
    });
    await je('2026-01-02', [
      ['1111', 900],
      [capital, -900],
    ]);
    await je('2026-01-03', [
      [asset, 100],
      [capital, -100],
    ]);
    const feb = await bill('2026-02-10', 'NCC Máy Mẫu', asset, 80);
    await je('2026-03-10', [
      ['331', 80, settles('NCC Máy Mẫu', feb)],
      ['1111', -80],
    ]);
    await je('2026-04-01', [
      ['1111', 200],
      ['3411', -200],
    ]);
    await je('2026-04-20', [
      ['3411', 80],
      ['1111', -80],
    ]);
    await je('2026-05-05', [
      ['4212', 20],
      [dividends, -20, { party: 'Chủ Vốn Mẫu' }],
    ]);
    await je('2026-05-20', [
      [dividends, 15, { party: 'Chủ Vốn Mẫu' }],
      ['1111', -15],
    ]);
    if (t99) {
      await je('2026-06-10', [
        ['82111', 6],
        ['3334', -6],
      ]);
      await je('2026-06-20', [
        ['3334', 6],
        ['1111', -6],
      ]);
      await je('2026-06-30', [
        ['8212', 2],
        ['347', -2],
      ]);
    }
    const machine = await bill('2026-07-05', 'NCC Máy Mẫu', asset, 90);
    const goods = await bill('2026-07-06', 'NCC Hàng Mẫu', '1561', 60);
    await je('2026-08-10', [
      ['331', 90, settles('NCC Máy Mẫu', machine)],
      ['3411', -90],
    ]);
    await je('2026-08-11', [
      ['331', 60, settles('NCC Hàng Mẫu', goods)],
      ['3411', -60],
    ]);
    await je('2026-09-10', [
      [asset, 30],
      ['3411', -30],
    ]);
    t.pass('posted');
  });

  const payables = t99 ? '11' : '12';
  const CASES: [string, string, Lines][] = [
    ['01', 'cash capital 900; an asset as capital', { '31': 900 }],
    ['02', 'an asset on credit', {}],
    ['03', 'its invoice paid', { '21': -80 }],
    ['04', 'a loan taken and part repaid', { '33': 200, '34': -80 }],
    ['05', 'profit declared, part paid', { [t99 ? '36' : '35']: -15 }],
    ...(t99
      ? [
          ['06', 'tax paid, deferred tax', { '15': -6 }] as [
            string,
            string,
            Lines
          ],
        ]
      : []),
    [
      '07',
      'a machine and goods on credit',
      { [t99 ? '10' : '11']: -60, [payables]: 60 },
    ],
    [
      '08',
      'a loan the bank pays straight to the suppliers',
      { '21': -90, '33': 150, [payables]: -60 },
    ],
    ['09', 'a machine straight from a loan', { '21': -30, '33': 30 }],
  ];
  for (const [m, what, expected] of CASES)
    test(`${type} cash lines ${m}: ${what}`, async (t) => {
      t.deepEqual(await month(t, m), expected, what);
    });

  test(`${type} cash lines: cleanup`, async () => {
    await fyo.close();
  });
}
