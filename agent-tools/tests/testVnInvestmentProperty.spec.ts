/**
 * Task vn10 (#108, #110): investment property (217) on the Vietnamese cash
 * flow forms. Both circulars have it on line 21 when it is bought and on 22
 * when it is sold, and neither on 23 or 24: TT133 Điều 81 "mua sắm, xây dựng
 * TSCĐ hữu hình, BĐSĐT, TSCĐ vô hình"; Circular 99 Phụ lục IV "TSCĐ hữu hình,
 * TSCĐ vô hình, BĐSĐT". And the two accounts whose line only the company
 * knows on Circular 99's form, 171 and 41112: the form names the entries.
 *
 * A synthetic company of each, a case a month of 2026, in millions, by hand:
 * - Feb: a property of 40 bought for cash: 21 −40;
 * - Mar: one of 30 bought on credit, no cash: no line;
 * - Apr: 18 of it paid: 21 −18;
 * - May: one of 25 bought straight from a loan: 33 +25, 21 −25;
 * - Jun: land of 9 sold at cost, for cash, and 5 bought: 22 +9, not netted;
 * - Jul: (Circular 99) 6 received for bonds sold with a promise to buy them
 *   back (171), and 11 for preferred shares: both named.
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

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: investment property is on 21 and 22`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-217-${++seq}`,
        agentId: 'property-agent',
        reason: 'investment property on the cash flow statement',
        ...input,
      });
    const je = async (
      date: string,
      lines: [string, number, Record<string, unknown>?][]
    ) => {
      const { name } = await write('create_draft_journal_entry', {
        date,
        lines: lines.map(([account, m, more]) => ({
          account,
          [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
          ...more,
        })),
      });
      const req = await write('request_batch_approval', {
        documents: [{ schemaName: 'JournalEntry', name }],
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
      return name as string;
    };
    /** The month's investing and financing lines, and what the form names. */
    const month = async (m: string) => {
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
      return {
        lines: Object.fromEntries(
          out.lines
            .filter(
              (l: Any) =>
                /^(2[0-7]|3[1-6])$/.test(l.code) && Number(l.amounts.current)
            )
            .map((l: Any) => [l.code, Number(l.amounts.current) / 1e6])
        ),
        named: (out.warnings as Any[])
          .filter((w) => w.column === 'current')
          .map((w) => [w.code, w.entries.map((e: Any) => e.referenceName)]),
      };
    };
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty Nhà Cho Thuê Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    const who = { party: 'NCC Nhà Mẫu' };
    await write('create_party', { name: who.party, role: 'Supplier' });
    await je('2026-01-02', [
      ['1111', 500],
      [t99 ? '41111' : '4111', -500],
    ]);
    await je('2026-02-10', [
      ['217', 40],
      ['1111', -40],
    ]);
    await je('2026-03-10', [
      ['217', 30],
      ['331', -30, who],
    ]);
    await je('2026-04-10', [
      ['331', 18, who],
      ['1111', -18],
    ]);
    await je('2026-05-10', [
      ['217', 25],
      ['3411', -25],
    ]);
    await je('2026-06-10', [
      ['1111', 9],
      ['217', -9],
    ]);
    await je('2026-06-20', [
      ['217', 5],
      ['1111', -5],
    ]);

    const none = { lines: {}, named: [] as unknown[] };
    t.deepEqual(await month('02'), { ...none, lines: { '21': -40 } }, 'bought');
    t.deepEqual(await month('03'), none, 'bought on credit: no line');
    t.deepEqual(
      (await month('04')).lines,
      { '21': -18 },
      'what was paid of it'
    );
    t.deepEqual(
      (await month('05')).lines,
      { '21': -25, '33': 25 },
      'bought straight from a loan'
    );
    t.deepEqual(
      await month('06'),
      { ...none, lines: { '21': -5, '22': 9 } },
      'sold and bought in one month, each apart'
    );
    if (t99) {
      const repo = await je('2026-07-05', [
        ['1111', 6],
        ['171', -6],
      ]);
      const shares = await je('2026-07-06', [
        ['1111', 11],
        ['41112', -11],
      ]);
      t.deepEqual(
        await month('07'),
        {
          lines: { '20': 6, '31': 11 },
          named: [
            ['CASH_LINES_bondRepo', [repo]],
            ['CASH_LINES_preferredShares', [shares]],
          ],
        },
        'bonds under a promise to buy back, and preferred shares, are named'
      );
      const july = {
        form,
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      };
      const says = [
        `Cần kiểm tra / To check, Năm nay: mua bán lại trái phiếu Chính phủ (171), ở mã số 16 và 17; bên bán thuộc 33 và 34, bên mua thuộc 23 và 24 / government bonds sold with a promise to buy them back (171), on 16 and 17; the seller has them on 33 and 34, the buyer on 23 and 24: ${repo}`,
        `Cần kiểm tra / To check, Năm nay: cổ phiếu ưu đãi (41112), ở mã số 31 và 32; nếu doanh nghiệp phải mua lại thì thuộc 33 và 34 / preferred shares (41112), on 31 and 32; if the company must buy them back, they belong on 33 and 34: ${shares}`,
      ];
      const paper = await read('print_statutory_form', july);
      t.deepEqual(
        paper.model.checks.slice(0, 2),
        says,
        'the PDF says so, before its checks'
      );
      const { csv } = await read('get_statutory_form', {
        ...july,
        format: 'csv',
      });
      for (const line of says) t.ok(csv.includes(line), 'and the CSV');
      await write('set_statement_classification', {
        account: '171',
        statement: 'cashFlow',
        section: 'financing',
        line: 'borrowings',
      });
      t.deepEqual(
        await month('07'),
        {
          lines: { '31': 11, '33': 6 },
          named: [['CASH_LINES_preferredShares', [shares]]],
        },
        'once the company places 171, the form follows and no longer asks'
      );
    }
    await fyo.close();
  });
