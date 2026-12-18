/**
 * Task vn10 (issue 211): the last investment cases on the Vietnamese cash
 * flow forms (B03-DNN, B03-DN). The lead's answer (LEAD-OK-211):
 * - a stake or property sold on credit: the gain on 05 (TT133 06) when it is
 *   sold; what the buyer pays for it on 22 or 26 (24), in the period it is
 *   received, when the receipt is linked to the sale or the buyer owes for
 *   nothing else. A receipt from a buyer who owes for other things too, not
 *   linked, is not guessed into investing: it stays in operating and is
 *   named, with what is still owed for the sale beside it;
 * - bond issue costs billed by a supplier (331): paid, off 33;
 * - net cash (50) is the cash that moved, in every case.
 *
 * A synthetic company of each, a case a month, in millions, by hand:
 * - 2026 Feb: a stake that cost 9 sold for 12 on credit, to A: 05 −3;
 * - Mar, Apr: A pays 5, then 7: 26 +5, then +7;
 * - May: a property of 10, 2 of it depreciated, sold to B for 11 and VAT
 *   of 1, on credit: 05 −3;
 * - Jun, Jul: B pays 6, twice: each time 22 +5.5, the VAT's 0.5 in 20;
 * - Aug: C buys goods for 10 on credit, then a stake that cost 5 for 6: 05
 *   −1;
 * - Sep: C pays 4, linked to nothing: in 20, named, with the 6 owed for the
 *   stake;
 * - Oct: C pays 6, linked to the stake's sale: 26 +6;
 * - Nov: C pays the last 6, for the goods: in 20, not named;
 * - Dec: a stake that cost 5 sold to A for 4 on credit: 05 +1, not named;
 *   one that cost 5 sold for 6 to B and C in one entry: named, as before;
 * - (Circular 99) 2027 Jan: bonds of 100 issued, and 2 of issue costs billed
 *   by a supplier: 33 +100;
 * - Feb: the supplier paid: 33 −2.
 * - (Both, verifier v1) a goods invoice and a stake sold on credit, each to
 *   its own buyer, the stake for 6:
 *   - 2027 Mar (D): a payment linked to the goods invoice, 10: in 20, not
 *     named (it paid its invoice);
 *   - Apr, May (E): an unlinked receipt of 10, named; then a payment linked
 *     to the goods invoice, 6: in 20, not on 26 (24);
 *   - Jun, Jul (F): goods of 6; an unlinked 6, named; another unlinked 6:
 *     named again, not guessed onto 26 (24);
 *   - Aug (G): a receipt by journal entry linked to the goods invoice (issue
 *     231's links): in 20, not named;
 *   - Sep (H): a receipt by journal entry, its line against the goods
 *     invoice: in 20, not named;
 *   - Oct, Nov (F, who owes nothing now): a new stake sold to F on credit,
 *     then an unlinked 6: on 26 (24), not named.
 * - (Both, verifier v2) what pays a sale without a receipt is named, with
 *   the amount, each to its own buyer, the stake for 6:
 *   - 2028 Jan, Feb (T): an advance of 6, then the sale: named, 6;
 *   - Mar (U): an advance of 2, the sale, then 4: 26 +4, the 2 named;
 *   - Apr, May (V): a deposit of 6 on 3388; the sale, then the deposit set
 *     against it: named, 6;
 *   - Jun (X): the sale set against what is owed to X on 331: named, 6;
 *   - Jul to Sep (W): goods 6 and the stake owed, an unlinked 6 named; the
 *     goods credited (W owes nothing); new goods paid, unlinked: in 20, not
 *     named;
 *   - Oct (Y): an advance of 2, the sale, then 6 linked to it: 4 on 26 (what
 *     was left of the sale), 2 in 20 (a new advance), the first 2 named.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-cash-211-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lines = Record<string, number>;

const env = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: stakes and property sold on credit, bond costs billed`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    const stake = t99 ? '221' : '2281';
    const [gains, sell] = t99 ? ['05', '26'] : ['06', '24'];
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-211-${++seq}`,
        agentId: 'stakes-agent',
        reason: 'sales on credit on the cash flow statement',
        ...input,
      });
    const je = async (
      date: string,
      lines: [string, number, Record<string, unknown>?][],
      links?: { schemaName: string; name: string }[]
    ) => {
      const { name } = await write('create_draft_journal_entry', {
        date,
        lines: lines.map(([account, m, more]) => ({
          account,
          [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
          ...more,
        })),
        ...(links ? { links } : {}),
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
    /** The month's 20, its gains line, 21 to 36, 50, and what is named. */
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
                (l.code === gains || /^(2[0-7]|3[1-6]|50)$/.test(l.code)) &&
                Number(l.amounts.current)
            )
            .map((l: Any) => [l.code, Number(l.amounts.current) / 1e6])
        ),
        named: (out.warnings as Any[])
          .filter((w) => w.column === 'current')
          .map((w) => [
            w.code,
            w.entries.map((e: Any) =>
              e.amount
                ? `${e.referenceName} ${Number(e.amount) / 1e6}`
                : e.referenceName
            ),
          ]),
      };
    };
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty Bán Chịu Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    for (const party of [
      'Khách A',
      'Khách B',
      'Khách C',
      'Khách D',
      'Khách E',
      'Khách F',
      'Khách G',
      'Khách H',
      'Khách T',
      'Khách U',
      'Khách V',
      'Khách X',
      'Khách W',
      'Khách Y',
      'Bên Bán A',
    ])
      await write('create_party', { name: party, role: 'Both' });
    const a = { party: 'Khách A' };
    const b = { party: 'Khách B' };
    const c = { party: 'Khách C' };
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
      ['131', 12, a],
      [stake, -9],
      ['515', -3],
    ]);
    await je('2026-03-10', [
      ['1111', 5],
      ['131', -5, a],
    ]);
    await je('2026-04-10', [
      ['1111', 7],
      ['131', -7, a],
    ]);
    await je('2026-05-10', [
      ['131', 12, b],
      ['2147', 2],
      ['217', -10],
      ['711', -3],
      ['33311', -1],
    ]);
    for (const m of ['06', '07'])
      await je(`2026-${m}-10`, [
        ['1111', 6],
        ['131', -6, b],
      ]);
    await je('2026-08-10', [
      ['131', 10, c],
      ['5111', -10],
    ]);
    const sale = await je('2026-08-12', [
      ['131', 6, c],
      [stake, -5],
      ['515', -1],
    ]);
    const unclear = await je('2026-09-10', [
      ['1111', 4],
      ['131', -4, c],
    ]);
    await je(
      '2026-10-10',
      [
        ['1111', 6],
        ['131', -6, c],
      ],
      [{ schemaName: 'JournalEntry', name: sale }]
    );
    await je('2026-11-10', [
      ['1111', 6],
      ['131', -6, c],
    ]);
    await je('2026-12-05', [
      ['131', 4, a],
      ['635', 1],
      [stake, -5],
    ]);
    const twoBuyers = await je('2026-12-15', [
      ['131', 3, b],
      ['131', 3, c],
      [stake, -5],
      ['515', -1],
    ]);

    const of = (lines: Lines, ...named: [string, string][]) => ({
      lines,
      named: named.map(([reason, entry]) => [`CASH_LINES_${reason}`, [entry]]),
    });
    for (const [m, want, what] of [
      ['02', of({ [gains]: -3 }), 'a stake sold on credit: the gain on 05'],
      ['03', of({ [sell]: 5, '50': 5 }), 'the buyer pays part: on 26'],
      ['04', of({ [sell]: 7, '50': 7 }), 'and the rest'],
      [
        '05',
        of({ [gains]: -3 }),
        'a property sold on credit with VAT: the gain on 05',
      ],
      [
        '06',
        of({ '20': 0.5, '22': 5.5, '50': 6 }),
        "half paid: the price's share on 22, the VAT's in operating",
      ],
      ['07', of({ '20': 0.5, '22': 5.5, '50': 6 }), 'and the other half'],
      [
        '08',
        of({ [gains]: -1 }),
        'a buyer of goods on credit buys a stake on credit',
      ],
      [
        '09',
        of({ '20': 4, '50': 4 }, ['saleReceivedUnclear', `${unclear} 6`]),
        'paid, linked to nothing: not guessed, named with the 6 owed for the stake',
      ],
      [
        '10',
        of({ [sell]: 6, '50': 6 }),
        "paid, linked to the stake's sale: on 26",
      ],
      [
        '11',
        of({ '20': 6, '50': 6 }),
        'the rest, for the goods: in operating, not named',
      ],
      [
        '12',
        of({ [gains]: 1 }, ['soldApart', twoBuyers]),
        'sold at a loss on credit: 05, not named; to two buyers in one entry: named',
      ],
    ] as const)
      t.deepEqual(await month(m), want, what);

    if (t99) {
      await je('2027-01-10', [
        ['1111', 100],
        ['3431', -100],
      ]);
      await je('2027-01-15', [
        ['3431', 2],
        ['331', -2, { party: 'Bên Bán A' }],
      ]);
      await je('2027-02-10', [
        ['331', 2, { party: 'Bên Bán A' }],
        ['1111', -2],
      ]);
      for (const [m, want, what] of [
        [
          '01',
          of({ '33': 100, '50': 100 }),
          'bonds issued, their costs billed: no line for the bill',
        ],
        [
          '02',
          of({ '33': -2, '50': -2 }),
          'the supplier of the issue costs paid: off 33',
        ],
      ] as const)
        t.deepEqual(await month(m, 2027), want, what);
    }

    // Verifier v1: what is linked to an invoice paid it; once a receipt is
    // named, the next isn't guessed onto the stake's line.
    const accounts = new Map<string, string>();
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as Any[])
      if (r.accountNumber) accounts.set(String(r.accountNumber), r.name);
    await write('update_accounting_settings', { enablePartialPayment: true });
    await write('create_item', {
      name: 'Hàng bán chịu',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accounts.get('5111'),
      expenseAccount: accounts.get('632'),
      tax: null,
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
      if (out.posted < 1) throw new Error(JSON.stringify(out.stoppedAt));
    };
    const goods = async (party: string, date: string, m: number) => {
      const si = await write('create_draft_sales_invoice', {
        party,
        date,
        receivableAccount: accounts.get('131'),
        items: [
          {
            item: 'Hàng bán chịu',
            quantity: 1,
            rate: String(m * 1e6),
            tax: null,
          },
        ],
      });
      await post('SalesInvoice', si.name);
      return si.name as string;
    };
    const pay = async (invoice: string, date: string, m: number) => {
      const p = await write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice,
        amount: String(m * 1e6),
        date,
        cashAccount: accounts.get('1111'),
        paymentMethod: 'Cash',
      });
      await post('Payment', p.payment.name);
    };
    const stakeOnCredit = (date: string, party: string) =>
      je(date, [
        ['131', 6, { party }],
        [stake, -5],
        ['515', -1],
      ]);
    const unlinked = (date: string, party: string, m: number) =>
      je(date, [
        ['1111', m],
        ['131', -m, { party }],
      ]);
    const d = await goods('Khách D', '2027-03-05', 10);
    await stakeOnCredit('2027-03-06', 'Khách D');
    await pay(d, '2027-03-20', 10);
    const e = await goods('Khách E', '2027-04-05', 10);
    await stakeOnCredit('2027-04-06', 'Khách E');
    const e1 = await unlinked('2027-04-20', 'Khách E', 10);
    await pay(e, '2027-05-10', 6);
    await goods('Khách F', '2027-06-05', 6);
    await stakeOnCredit('2027-06-06', 'Khách F');
    const f1 = await unlinked('2027-06-20', 'Khách F', 6);
    const f2 = await unlinked('2027-07-10', 'Khách F', 6);
    const g = await goods('Khách G', '2027-08-05', 10);
    await stakeOnCredit('2027-08-06', 'Khách G');
    await je(
      '2027-08-20',
      [
        ['1111', 10],
        ['131', -10, { party: 'Khách G' }],
      ],
      [{ schemaName: 'SalesInvoice', name: g }]
    );
    const h = await goods('Khách H', '2027-09-05', 10);
    await stakeOnCredit('2027-09-06', 'Khách H');
    await je('2027-09-20', [
      ['1111', 10],
      [
        '131',
        -10,
        {
          party: 'Khách H',
          against: { schemaName: 'SalesInvoice', name: h },
        },
      ],
    ]);
    await stakeOnCredit('2027-10-06', 'Khách F');
    await unlinked('2027-11-10', 'Khách F', 6);
    for (const [m, want, what] of [
      [
        '03',
        of({ [gains]: -1, '20': 10, '50': 10 }),
        'a payment linked to the goods invoice: in 20, nothing named',
      ],
      [
        '04',
        of({ [gains]: -1, '20': 10, '50': 10 }, [
          'saleReceivedUnclear',
          `${e1} 6`,
        ]),
        'an unlinked receipt from a buyer who owes for goods too: named',
      ],
      [
        '05',
        of({ '20': 6, '50': 6 }),
        'then a payment linked to the goods invoice: in 20, not on 26',
      ],
      [
        '06',
        of({ [gains]: -1, '20': 6, '50': 6 }, [
          'saleReceivedUnclear',
          `${f1} 6`,
        ]),
        'goods and a stake owed, an unlinked receipt: named',
      ],
      [
        '07',
        of({ '20': 6, '50': 6 }, ['saleReceivedUnclear', `${f2} 6`]),
        'another unlinked receipt: named again, not guessed onto 26',
      ],
      [
        '08',
        of({ [gains]: -1, '20': 10, '50': 10 }),
        'a journal entry linked to the goods invoice: in 20, nothing named',
      ],
      [
        '09',
        of({ [gains]: -1, '20': 10, '50': 10 }),
        'a journal line against the goods invoice: in 20, nothing named',
      ],
      ['10', of({ [gains]: -1 }), 'a buyer who owes nothing buys a stake'],
      [
        '11',
        of({ [sell]: 6, '50': 6 }),
        'and pays, linked to nothing: the buyer owes for nothing else, on 26',
      ],
    ] as const)
      t.deepEqual(await month(m, 2027), want, what);

    // Verifier v2: what pays a sale without a receipt is named, with the
    // amount; a credit note pays no sale, and a buyer it leaves owing
    // nothing has paid them.
    await unlinked('2028-01-05', 'Khách T', 6);
    const saleT = await stakeOnCredit('2028-02-06', 'Khách T');
    await unlinked('2028-03-05', 'Khách U', 2);
    const saleU = await stakeOnCredit('2028-03-06', 'Khách U');
    await unlinked('2028-03-20', 'Khách U', 4);
    const v = { party: 'Khách V' };
    await je('2028-04-05', [
      ['1111', 6],
      ['3388', -6, v],
    ]);
    await stakeOnCredit('2028-05-06', 'Khách V');
    const setOffV = await je('2028-05-20', [
      ['3388', 6, v],
      ['131', -6, v],
    ]);
    const x = { party: 'Khách X' };
    await je('2028-06-05', [
      ['6422', 7],
      ['331', -7, x],
    ]);
    await stakeOnCredit('2028-06-06', 'Khách X');
    const setOffX = await je('2028-06-20', [
      ['331', 6, x],
      ['131', -6, x],
    ]);
    const w = { party: 'Khách W' };
    await je('2028-07-05', [
      ['131', 6, w],
      ['5111', -6],
    ]);
    await stakeOnCredit('2028-07-06', 'Khách W');
    const w1 = await unlinked('2028-07-20', 'Khách W', 6);
    await je('2028-08-10', [
      ['5111', 6],
      ['131', -6, w],
    ]);
    await je('2028-09-05', [
      ['131', 10, w],
      ['5111', -10],
    ]);
    await unlinked('2028-09-20', 'Khách W', 10);
    await unlinked('2028-10-05', 'Khách Y', 2);
    const saleY = await stakeOnCredit('2028-10-06', 'Khách Y');
    await je(
      '2028-10-20',
      [
        ['1111', 6],
        ['131', -6, { party: 'Khách Y' }],
      ],
      [{ schemaName: 'JournalEntry', name: saleY }]
    );
    for (const [m, want, what] of [
      ['01', of({ '20': 6, '50': 6 }), 'T pays 6 owing nothing: an advance'],
      [
        '02',
        of({ [gains]: -1 }, ['saleReceivedApart', `${saleT} 6`]),
        'a stake sold to T: paid by the advance, named with 6',
      ],
      [
        '03',
        of({ [gains]: -1, '20': 2, [sell]: 4, '50': 6 }, [
          'saleReceivedApart',
          `${saleU} 2`,
        ]),
        'an advance of 2, the sale, then 4: 4 on 26, the 2 named',
      ],
      ['04', of({ '20': 6, '50': 6 }), 'a deposit of 6 on 3388'],
      [
        '05',
        of({ [gains]: -1 }, ['saleReceivedApart', `${setOffV} 6`]),
        'the sale, then the deposit set against it: named with 6',
      ],
      [
        '06',
        of({ [gains]: -1 }, ['saleReceivedApart', `${setOffX} 6`]),
        'the sale set against what is owed to the buyer on 331: named, no cash',
      ],
      [
        '07',
        of({ [gains]: -1, '20': 6, '50': 6 }, [
          'saleReceivedUnclear',
          `${w1} 6`,
        ]),
        'goods and a stake owed, an unlinked receipt: named',
      ],
      ['08', of({}), 'the goods credited: W owes nothing, nothing named'],
      [
        '09',
        of({ '20': 10, '50': 10 }),
        'new goods paid, unlinked: in 20, no stale notice',
      ],
      [
        '10',
        of({ [gains]: -1, '20': 4, [sell]: 4, '50': 8 }, [
          'saleReceivedApart',
          `${saleY} 2`,
        ]),
        'an advance of 2, the sale, then 6 linked to it: 4 on 26, a new advance of 2 in 20',
      ],
    ] as const)
      t.deepEqual(await month(m, 2028), want, what);
    const paperT = (
      await read('print_statutory_form', {
        form,
        fromDate: '2028-02-01',
        toDate: '2028-02-29',
      })
    ).model.checks as string[];
    t.ok(
      paperT.some((p) =>
        p.includes(`${saleT} (có thể cho khoản bán / may be for the sale: `)
      ),
      'the PDF names the sale with what may be for it'
    );

    const year = await read('get_statutory_form', {
      form,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const line = (code: string) =>
      Number(year.lines.find((l: Any) => l.code === code)?.amounts.current) /
      1e6;
    t.deepEqual(
      [line('22'), line(sell), line('50')],
      [11, 18, 900 - 90 + 5 + 7 + 6 + 6 + 4 + 6 + 6],
      'the year: 22 and 26 have all the cash received for what was sold, and 50 is the cash that moved'
    );
    const paper = (
      await read('print_statutory_form', {
        form,
        fromDate: '2026-09-01',
        toDate: '2026-09-30',
      })
    ).model.checks as string[];
    t.ok(
      paper.some((p) =>
        p.includes(
          `${unclear} (còn nợ cho khoản bán / still owed for the sale: `
        )
      ),
      `the PDF names the receipt with what is still owed for the sale (${paper
        .filter((p) => p.includes('To check'))
        .join(' | ')
        .slice(0, 400)})`
    );
    await fyo.close();
  });

test('restore the environment', (t) => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', env.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', env.agent],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  t.end();
});
