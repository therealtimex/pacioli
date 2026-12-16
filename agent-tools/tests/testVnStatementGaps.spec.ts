/**
 * Task vn10 (#108, #110), on a synthetic TT133 and a synthetic Circular 99
 * company:
 * - B03's opening cash check when cash moved on the last day before the
 *   period (interest received on 31 December, in books of two years);
 * - foreign-currency cash (1112) and bank accounts (1122) in the cash and
 *   bank books: VND in the form's columns, the foreign amount in the note;
 * - every line of the notes Pacioli leaves empty says who fills it.
 *
 * In millions: 2025: capital 900 in 1121-02; 10,000 USD bought at 25,000
 * (250) into 1122-01 on 1 December; 500 USD of it taken in cash (12.5) on
 * 2 December; interest of 3 into 1121-02 on 31 December. 2026: 4,000 USD
 * sold at 25,000 (100) on 10 March.
 *
 * All names and figures are made up (shared rule 9).
 */
import { STATUTORY_FORMS } from 'regional/forms';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-gaps-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

for (const [type, b03, cashBooks, bankBook] of [
  ['tt133', 'VN-B03-DNN', ['VN-S04a-DNN', 'VN-S04b-DNN'], 'VN-S05-DNN'],
  ['tt99', 'VN-B03-DN', ['VN-S07-DN', 'VN-S07a-DN'], 'VN-S08-DN'],
] as [string, string, string[], string][]) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `vn-gaps-${++seq}`,
      agentId: 'gaps-agent',
      reason: 'statement gaps test',
      ...input,
    });
  type Line = [string, number, { usd: number }?];
  const je = async (date: string, lines: Line[]) => {
    const d = await write('create_draft_journal_entry', {
      date,
      userRemark: `synthetic ${date}`,
      lines: lines.map(([account, m, fx]) => ({
        account,
        ...(fx
          ? {
              [m > 0 ? 'foreignDebit' : 'foreignCredit']: String(fx.usd),
              exchangeRate: '25000',
            }
          : { [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6) }),
      })),
    });
    const req = await write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: d.name }],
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

  test(`${type}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Khoảng Trống Mẫu',
      currency: 'VND',
      organizationType: type,
      fiscalYearStart: '2025-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const p of ['1112', '1121', '1122'])
      await write('change_account_type', { account: p, isGroup: true });
    for (const [parent, code, name, currency] of [
      ['1112', '1112-01', 'Quỹ USD mẫu', 'USD'],
      ['1121', '1121-02', 'Ngân hàng mẫu VND', undefined],
      ['1122', '1122-01', 'Ngân hàng mẫu USD', 'USD'],
    ] as [string, string, string, string | undefined][])
      await write('create_account', {
        name,
        parentAccount: parent,
        accountNumber: code,
        isGroup: false,
        ...(currency ? { currency } : {}),
      });
    const capital = type === 'tt99' ? '41111' : '4111';
    await je('2025-01-02', [
      ['1121-02', 900],
      [capital, -900],
    ]);
    await je('2025-12-01', [
      ['1122-01', 250, { usd: 10000 }],
      ['1121-02', -250],
    ]);
    await je('2025-12-02', [
      ['1112-01', 12.5, { usd: 500 }],
      ['1122-01', -12.5, { usd: 500 }],
    ]);
    await je('2025-12-31', [
      ['1121-02', 3],
      ['515', -3],
    ]);
    await je('2026-03-10', [
      ['1121-02', 100],
      ['1122-01', -100, { usd: 4000 }],
    ]);
    t.pass('posted');
  });

  test(`${type}: opening cash ties when cash moved the day before`, async (t) => {
    const out = await read('get_statutory_form', {
      form: b03,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const at = (code: string) =>
      out.lines.find((l: Any) => l.code === code).amounts.current;
    t.equal(at('60'), '903000000.00', '60: 900 + 3');
    t.equal(at('K60'), '903000000.00', 'and so does the check’s figure');
    t.deepEqual(
      out.checks.filter((c: Any) => !c.ties),
      [],
      'every check ties'
    );
  });

  test(`${type}: USD in the cash and bank books`, async (t) => {
    const Y = { fromDate: '2026-01-01', toDate: '2026-12-31' };
    const bank = await read('get_accounting_book', { book: bankBook, ...Y });
    t.deepEqual(
      bank.sections.map((s: Any) => [s.account.code, s.opening, s.closing]),
      [
        ['1121-02', '653000000.00', '753000000.00'],
        ['1122-01', '237500000.00', '137500000.00'],
      ],
      'both bank accounts, in VND'
    );
    t.deepEqual(
      bank.sections[1].rows.map((r: Any) => [
        r.kind,
        r.cells.inflow,
        r.cells.outflow,
        r.cells.balance,
        r.cells.note,
      ]),
      [
        ['opening', '', '', '237500000.00', '9.500,00 USD'],
        ['movements', '', '', '', ''],
        ['entry', '', '100000000.00', '137500000.00', '-4.000,00 USD'],
        ['total', '0.00', '100000000.00', '', ''],
        ['closing', '', '', '137500000.00', '5.500,00 USD'],
      ],
      'the USD of each row and of the balances, in the note; an entry’s with its sign'
    );
    t.deepEqual(
      bank.sections[1].rows.map((r: Any) => r.foreign ?? null),
      [
        [{ currency: 'USD', amount: '9500.00' }],
        null,
        [{ currency: 'USD', amount: '-4000.00' }],
        null,
        [{ currency: 'USD', amount: '5500.00' }],
      ],
      'and beside the note, for a page to write in its reader’s format'
    );
    t.deepEqual(
      [...new Set(bank.sections[0].rows.map((r: Any) => r.cells.note))],
      [''],
      'nothing on the VND account'
    );
    for (const id of cashBooks) {
      const cash = await read('get_accounting_book', {
        book: id,
        fromDate: '2025-12-01',
        toDate: '2025-12-31',
      });
      t.deepEqual(
        cash.sections.map((s: Any) => [
          s.account.code,
          s.closing,
          s.rows[s.rows.length - 1].cells.note,
        ]),
        [['1112-01', '12500000.00', '500,00 USD']],
        `${id}: the USD fund`
      );
      t.ok(
        cash.checks.every((c: Any) => c.ties),
        `${id} ties`
      );
    }
    t.ok(
      bank.checks.every((c: Any) => c.ties),
      'the bank book ties'
    );
  });

  test(`cleanup: ${type} statement gaps`, async () => {
    await fyo.close();
  });
}

test('the notes: every line left empty says who fills it', (t) => {
  const silent = STATUTORY_FORMS.filter((f) =>
    /^VN-B09a?-DNN?/.test(f.id)
  ).flatMap((f) =>
    f.lines
      .filter(
        (l) =>
          l.source.kind === 'none' &&
          !l.fill &&
          !/Section heading|not on this/.test(l.source.reason)
      )
      .map((l) => `${f.id} ${l.code}`)
  );
  t.deepEqual(silent, []);
  t.end();
});
