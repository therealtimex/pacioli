/**
 * Task vn10 (issue 207; #108, #110): stakes in other companies on the
 * Vietnamese cash flow forms, what a sale brings in, and bond issue costs.
 * The text, Circular 99 Phụ lục IV and TT133 Điều 81:
 * - 25 (TT133 23): what is paid for equity of others, "kể cả tiền chi trả nợ
 *   để mua công cụ vốn từ kỳ trước", read from 221, 222, 228 and 331; not
 *   "đầu tư dưới hình thức phát hành cổ phiếu hoặc trái phiếu";
 * - 26 (24): "tổng số tiền đã thu hồi do bán lại hoặc thanh lý", so the gain
 *   with the cost; 22 the same for investment property; 05 (06) takes the
 *   gain or loss of both out of the operating part;
 * - 33: bonds, "điều chỉnh với các khoản chi phí phát hành trái phiếu".
 *
 * A synthetic company of each, a case a month, in millions, by hand:
 * - 2026 Feb: a stake of 20 bought on credit, no cash: no line;
 * - Mar: 12 of it paid: 25 −12;
 * - Apr: a stake that cost 9 sold for 11: 26 +11, 05 −2, so 20 is 0;
 * - May: one that cost 5 sold for 4: 26 +4, 05 +1, so 20 is 0;
 * - Jun: one of 7 paid straight by a bank loan: on no line, and named;
 * - Jul: one that cost 3 sold for 4 on credit: no line, and named;
 * - Jul 20: one that cost 4 sold for 4, 1 of it in cash: 26 +1, and named;
 * - Aug: by purchase invoice, 10 with goods of 5, and 16 from another, the
 *   16 paid: 25 −16;
 * - Sep: the 15 paid: 25 −10, the goods' 5 in 20;
 * - Oct: the 16 taken back and refunded, linked to nothing: off 25, named;
 * - Nov: a property of 10, 2 of it depreciated, sold for 14 in one entry: 22
 *   +14, 05 −6, so 20 is 0;
 * - Dec: one of 8 sold for 12, the cost and the cash in two entries: the cash
 *   is in 20, and the first entry is named;
 * - 2027 May, June: a property of 10, 4 of it depreciated, sold for 10 and
 *   VAT of 1, the gain's row before the VAT's and after it: 22 +10, 05 −4,
 *   and the VAT in 20;
 * - (Circular 99) 2027 Jan: 1 of issue costs paid before any bond: 33 −1;
 * - Feb: bonds of 100, then 2 more paid on the account: 33 +100, 34 −2, named;
 * - Mar: 20 repaid: 34 −20, not named;
 * - Apr: a stake of 6 paid for with bonds: on no line, as the text says.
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
  test(`${type}: stakes in other companies, sales and bond costs`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    const stake = t99 ? '221' : '2281';
    const [gains, buy, sell] = t99 ? ['05', '25', '26'] : ['06', '23', '24'];
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-207-${++seq}`,
        agentId: 'stakes-agent',
        reason: 'stakes on the cash flow statement',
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
    /** The month's 20, its gains line, 21 to 36, and what the form names. */
    const month = async (m: string, year = 2026) => {
      const end = new Date(Date.UTC(year, Number(m), 0)).getUTCDate();
      const out = await read('get_statutory_form', {
        form,
        fromDate: `${year}-${m}-01`,
        toDate: `${year}-${m}-${end}`,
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
                (l.code === gains || /^(2[0-7]|3[1-6])$/.test(l.code)) &&
                Number(l.amounts.current)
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
        companyName: 'Công ty Góp Vốn Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    for (const party of ['Bên Bán A', 'Khách Mẫu'])
      await write('create_party', { name: party, role: 'Both' });
    await je('2026-01-02', [
      ['1111', 900],
      [t99 ? '41111' : '4111', -900],
    ]);
    await je('2026-01-05', [
      [stake, 60],
      ['217', 30],
      ['1111', -90],
    ]);
    await je('2026-02-10', [
      [stake, 20],
      ['331', -20, { party: 'Bên Bán A' }],
    ]);
    await je('2026-03-10', [
      ['331', 12, { party: 'Bên Bán A' }],
      ['1111', -12],
    ]);
    await je('2026-04-10', [
      ['1111', 11],
      [stake, -9],
      ['515', -2],
    ]);
    await je('2026-05-10', [
      ['1111', 4],
      ['635', 1],
      [stake, -5],
    ]);
    const lent = await je('2026-06-10', [
      [stake, 7],
      ['3411', -7],
    ]);
    const onCredit = await je('2026-07-10', [
      ['131', 4, { party: 'Khách Mẫu' }],
      [stake, -3],
      ['515', -1],
    ]);

    const tax = 'Không thuế mẫu';
    const named = async (accountNumber: string) => {
      const [a] = await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      });
      return String(a.name);
    };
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
    await fyo.doc
      .getNewDoc('Tax', {
        name: tax,
        details: [{ account: await named('1331'), rate: 0 }],
      })
      .sync();
    const ITEMS = ['Cổ phần mẫu', 'Hàng mẫu'];
    for (const name of ITEMS)
      await write('create_item', {
        name,
        for: 'Purchases',
        itemType: 'Service',
        incomeAccount: await named('5111'),
        expenseAccount: await named(t99 ? '6427' : '6422'),
        tax,
      });
    const bill = async (party: string, lines: [string, number][]) => {
      if (!(await fyo.db.exists('Party', party)))
        await write('create_party', { name: party, role: 'Supplier' });
      const d = await write('create_draft_purchase_invoice', {
        party,
        date: '2026-08-10',
        items: lines.map(([, m], k) => ({
          item: ITEMS[k],
          quantity: 1,
          rate: String(m * 1e6),
          tax,
        })),
      });
      const doc = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Any;
      for (const [k, [account]] of lines.entries())
        await doc.items[k].set('account', await named(account));
      await doc.sync();
      await post('PurchaseInvoice', d.name);
      return d.name as string;
    };
    const settles = (party: string, name: string) => ({
      party,
      against: { schemaName: 'PurchaseInvoice', name },
    });
    const partly = await je('2026-07-20', [
      ['1111', 1],
      ['131', 3, { party: 'Khách Mẫu' }],
      [stake, -4],
    ]);
    const mixed = await bill('Bên Bán B', [
      [stake, 10],
      ['1561', 5],
    ]);
    const back = await bill('Bên Bán C', [[stake, 16]]);
    await je('2026-08-20', [
      ['331', 16, settles('Bên Bán C', back)],
      ['1111', -16],
    ]);
    await je('2026-09-10', [
      ['331', 15, settles('Bên Bán B', mixed)],
      ['1111', -15],
    ]);
    const note = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: back,
      date: '2026-10-10',
      returnReason: 'Hủy chuyển nhượng',
      lines: [{ item: ITEMS[0], quantity: 1 }],
    });
    await post('PurchaseInvoice', note.name);
    const refund = await je('2026-10-20', [
      ['1111', 16],
      ['331', -16, { party: 'Bên Bán C' }],
    ]);
    await je('2026-11-10', [
      ['1111', 14],
      ['2147', 2],
      ['217', -10],
      ['711', -6],
    ]);
    const apart = await je('2026-12-10', [
      ['632', 8],
      ['217', -8],
    ]);
    await je('2026-12-11', [
      ['1111', 12],
      ['5118', -12],
    ]);

    const none = { lines: {}, named: [] as unknown[] };
    const of = (lines: Lines, ...named: [string, string][]) => ({
      lines,
      named: named.map(([reason, entry]) => [`CASH_LINES_${reason}`, [entry]]),
    });
    for (const [m, want, what] of [
      ['02', none, 'bought on credit: no line'],
      ['03', of({ [buy]: -12 }), 'the debt for it, paid'],
      ['04', of({ [gains]: -2, [sell]: 11 }), 'sold at a gain: all the cash'],
      ['05', of({ [gains]: 1, [sell]: 4 }), 'sold at a loss: the cash'],
      ['06', of({}, ['stakeFromLoan', lent]), 'straight from a loan: named'],
      [
        '07',
        {
          lines: { [sell]: 1 },
          named: [['CASH_LINES_soldApart', [onCredit, partly]]],
        },
        'sold on credit, in full and in part: named',
      ],
      ['08', of({ [buy]: -16 }), 'billed, and one bill paid'],
      ['09', of({ '20': -5, [buy]: -10 }), 'a bill with goods on it, paid'],
      ['10', of({ [buy]: 16 }, ['stakePaid', refund]), 'taken back, refunded'],
      ['11', of({ [gains]: -6, '22': 14 }), 'a property sold at a gain'],
      [
        '12',
        of({ '20': 12, [gains]: 8 }, ['soldApart', apart]),
        'a property whose cost and cash are apart: named',
      ],
    ] as const)
      t.deepEqual(await month(m), want, what);

    for (const [m, last] of [
      [
        '05',
        [
          ['711', -4],
          ['33311', -1],
        ],
      ],
      [
        '06',
        [
          ['33311', -1],
          ['711', -4],
        ],
      ],
    ] as [string, [string, number][]][]) {
      await je(`2027-${m}-10`, [
        ['1111', 11],
        ['2147', 4],
        ['217', -10],
        ...last,
      ]);
      t.deepEqual(
        await month(m, 2027),
        of({ '20': 1, [gains]: -4, '22': 10 }),
        'a sale with VAT: the price on 22, the VAT in operating'
      );
    }

    if (t99) {
      await je('2027-01-10', [
        ['3431', 1],
        ['1111', -1],
      ]);
      await je('2027-02-10', [
        ['1111', 100],
        ['3431', -100],
      ]);
      const cost = await je('2027-02-11', [
        ['3431', 2],
        ['1111', -2],
      ]);
      await je('2027-03-10', [
        ['3431', 20],
        ['1111', -20],
      ]);
      await je('2027-04-10', [
        [stake, 6],
        ['3431', -6],
      ]);
      for (const [m, want, what] of [
        ['01', of({ '33': -1 }), 'issue costs, with no bonds owed: off 33'],
        [
          '02',
          of({ '33': 100, '34': -2 }, ['bondPaid', cost]),
          'paid on bonds issued in the period: named',
        ],
        ['03', of({ '34': -20 }), 'repaid'],
        ['04', none, 'a stake for bonds: no line, and nothing to ask'],
      ] as const)
        t.deepEqual(await month(m, 2027), want, what);

      const condensed = async (fromDate: string, toDate: string) => {
        const input = { form: 'VN-B03b-DN', fromDate, toDate };
        const out = await read('get_statutory_form', input);
        const { checks } = (await read('print_statutory_form', input)).model;
        return {
          current: (out.warnings as Any[])
            .filter((w) => w.column === 'current')
            .map((w) => [w.code, w.fullForm]),
          paper: (checks as string[]).filter((c) => c.includes('To check')),
        };
      };
      const loan = await condensed('2026-04-01', '2026-06-30');
      t.deepEqual(
        loan.current,
        [['CASH_LINES_stakeFromLoan', 'B03a-DN']],
        'the condensed form says whose line numbers these are'
      );
      t.ok(
        loan.paper.length &&
          loan.paper.every((p) => p.includes('mã số của / lines of B03a-DN')),
        'and so does its PDF'
      );
      t.deepEqual(
        (await condensed('2027-01-01', '2027-03-31')).current,
        [],
        'and names nothing that only moves inside one of its totals'
      );
    }
    await fyo.close();
  });
