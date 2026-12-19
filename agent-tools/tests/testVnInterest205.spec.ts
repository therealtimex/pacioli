/**
 * Task vn10 (issue 205; #108, #110): loan interest on its own line. The
 * owner's list on the CIT page (the 635 accounts that hold it) is the only
 * thing that says what is interest; with none ticked, the forms are as they
 * were. TT133 Điều 81 and Circular 99 Phụ lục IV:
 * - 07 (06 on B03-DN): the interest in the profit, added back, and the same
 *   figure as B02's "of which" line;
 * - 15 (14): interest paid, the period's, an earlier one's and in advance;
 * - 12 (11): payables "không bao gồm ... chi phí đi vay phải trả".
 *
 * A synthetic company of each, a case a month of 2026, in millions, by hand:
 * - Jan: 100 borrowed; Feb: 5 of interest paid: 07 +5, 15 −5;
 * - Mar: 4 accrued on 335: 07 +4, and nothing on payables, so 20 is 0;
 * - Apr: the 4 paid: 15 −4;
 * - May: 3 of interest and 2 of audit fees accrued on 335: 07 +3, 12 +2;
 * - Jun: 3 of the 5 paid: it could be either: on payables, and named;
 * - Jul: 10 of the loan and 2 of interest in one payment: 34 −10, 15 −2;
 * - Aug: 6 of interest added to the loan, no cash: 07 +6, and 20 is −6 + 6;
 * - Sep: 3 paid into 242; Oct: 1 of it is the month's interest: 07 +1, not on
 *   13, and the entry is named, because the 3 stayed on 13;
 * - Nov: 7 of other finance costs: not interest;
 * - Dec: the 2 left on 335 paid, after the fees' 2: named again.
 * The year's 23 (24) is 5 + 4 + 3 + 2 + 6 + 1 = 21, in the notes too.
 * And one on the default chart, all of 635 ticked: 5 of interest and 0.4 of an
 * exchange loss that Pacioli posted itself count as 5, as in the interest cap.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import { decideBatch } from '../batches';
import { setCitReturnChoices } from '../citReturnChoices';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-cash-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lines = Record<string, number>;

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: interest on its own line`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    const [added, payables, prepaid, paid] = t99
      ? ['06', '11', '12', '14']
      : ['07', '12', '13', '15'];
    const [b02, of635, notes, note] = t99
      ? ['VN-B02-DN', '24', 'VN-B09-DN-VII', '6.1']
      : ['VN-B02-DNN', '23', 'VN-B09-DNN-VI', '5.1'];
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-205-${++seq}`,
        agentId: 'interest-agent',
        reason: 'interest on its own line',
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
    /** The month's interest lines, those it was in, 20, 33 and 34. */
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
                [added, payables, prepaid, paid, '20', '33', '34'].includes(
                  l.code
                ) && Number(l.amounts.current)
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
        companyName: 'Công ty Vay Vốn Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    const sub = async (parent: string, code: string, name: string) =>
      createSubAccount(fyo, { parent, code, name });
    await sub('635', '6351', 'Chi phí lãi vay');
    await sub('635', '6352', 'Chi phí tài chính khác');
    const admin = t99 ? '6427' : '6422';
    const entry = {} as Record<string, string>;
    for (const [key, date, lines] of [
      [
        'capital',
        '2026-01-02',
        [
          ['1111', 900],
          [t99 ? '41111' : '4111', -900],
        ],
      ],
      [
        'loan',
        '2026-01-10',
        [
          ['1111', 100],
          ['3411', -100],
        ],
      ],
      [
        'feb',
        '2026-02-10',
        [
          ['6351', 5],
          ['1111', -5],
        ],
      ],
      [
        'mar',
        '2026-03-31',
        [
          ['6351', 4],
          ['335', -4],
        ],
      ],
      [
        'apr',
        '2026-04-10',
        [
          ['335', 4],
          ['1111', -4],
        ],
      ],
      [
        'may',
        '2026-05-31',
        [
          ['6351', 3],
          [admin, 2],
          ['335', -5],
        ],
      ],
      [
        'jun',
        '2026-06-10',
        [
          ['335', 3],
          ['1111', -3],
        ],
      ],
      [
        'jul',
        '2026-07-10',
        [
          ['3411', 10],
          ['6351', 2],
          ['1111', -12],
        ],
      ],
      [
        'aug',
        '2026-08-31',
        [
          ['6351', 6],
          ['3411', -6],
        ],
      ],
      [
        'sep',
        '2026-09-10',
        [
          ['242', 3],
          ['1111', -3],
        ],
      ],
      [
        'oct',
        '2026-10-31',
        [
          ['6351', 1],
          ['242', -1],
        ],
      ],
      [
        'nov',
        '2026-11-10',
        [
          ['6352', 7],
          ['1111', -7],
        ],
      ],
      [
        'dec',
        '2026-12-10',
        [
          ['335', 2],
          ['1111', -2],
        ],
      ],
    ] as [string, string, [string, number][]][])
      entry[key] = await je(date, lines);

    const year = { fromDate: '2026-01-01', toDate: '2026-12-31' };
    /** Every form the list can reach, as the result, the CSV and the PDF. */
    const everything = async () => {
      const out = [];
      for (const f of [form, b02, notes]) {
        const input = { form: f, ...year };
        out.push(await read('get_statutory_form', input));
        out.push(
          (await read('get_statutory_form', { ...input, format: 'csv' })).csv
        );
        const { model } = await read('print_statutory_form', input);
        out.push(model);
      }
      return JSON.stringify(out);
    };
    const tick = (interestAccounts: string[] | null) =>
      setCitReturnChoices(fyo, {
        year: '2026',
        interestAccounts,
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'which accounts hold loan interest',
      });
    const before = await everything();
    t.deepEqual(
      (await month('02')).lines,
      { '20': -5 },
      'with nothing ticked, interest has no line'
    );
    await tick(['6351']);

    const unclear = (key: string) => [
      ['CASH_LINES_interestUnclear', [entry[key]]],
    ];
    for (const [m, lines, named, what] of [
      ['02', { [added]: 5, [paid]: -5, '20': -5 }, [], 'paid at once'],
      ['03', { [added]: 4 }, [], 'accrued: not on payables'],
      ['04', { [paid]: -4, '20': -4 }, [], 'what was accrued, paid'],
      ['05', { [added]: 3, [payables]: 2 }, [], 'accrued with fees'],
      [
        '06',
        { [payables]: -3, '20': -3 },
        unclear('jun'),
        'interest or fees: stays, and named',
      ],
      [
        '07',
        { [added]: 2, [paid]: -2, '20': -2, '34': -10 },
        [],
        'with the loan, in one payment',
      ],
      ['08', { [added]: 6 }, [], 'added to the loan: no cash'],
      ['09', { [prepaid]: -3, '20': -3 }, [], 'paid in advance: not known yet'],
      ['10', { [added]: 1 }, unclear('oct'), 'the part used, named'],
      ['11', { '20': -7 }, [], 'other finance costs'],
      [
        '12',
        { [payables]: -2, '20': -2 },
        unclear('dec'),
        'the rest of 335: named',
      ],
    ] as const)
      t.deepEqual(await month(m), { lines, named }, what);

    const figure = async (f: string, code: string, span = year) => {
      const out = await read('get_statutory_form', { form: f, ...span });
      return (
        Number(
          out.lines.find((l: Any) => l.code === code)?.amounts.current ?? NaN
        ) / 1e6
      );
    };
    t.equal(await figure(b02, of635), 21, "B02's line: the year's interest");
    t.equal(await figure(notes, note), 21, "the notes' row: the same");
    t.equal(await figure(form, added), 21, "and B03's");

    const words =
      'Tài khoản tính là lãi vay / Accounts counted as loan interest: 6351';
    for (const f of [form, b02, notes]) {
      const input = { form: f, ...year };
      t.deepEqual(
        (await read('get_statutory_form', input)).interest?.accounts.map(
          (a: Any) => a.code
        ),
        ['6351'],
        `${f} names the accounts it counted`
      );
      const { csv } = await read('get_statutory_form', {
        ...input,
        format: 'csv',
      });
      t.ok(csv.includes(words), 'its CSV too');
      const { model } = await read('print_statutory_form', input);
      t.ok(
        model.checks.some((c: string) => c.startsWith(words)),
        'and its PDF'
      );
    }

    // A stake of 9 sold for 11, with 1 of interest received in the entry.
    await sub('515', '5151', 'Lãi tiền gửi');
    await sub('515', '5152', 'Lãi bán khoản đầu tư');
    const stake = t99 ? '221' : '2281';
    const sale = { fromDate: '2027-01-01', toDate: '2027-01-31' };
    await je('2027-01-10', [
      ['1111', 12],
      ['5151', -1],
      [stake, -9],
      ['5152', -2],
    ]);
    const sold = async () => [
      await figure(form, t99 ? '26' : '24', sale),
      await figure(form, '20', sale),
    ];
    t.deepEqual(await sold(), [12, 0], 'with no 515 account ticked, all of it');
    await setCitReturnChoices(fyo, {
      year: '2027',
      interestIncomeAccounts: ['5151'],
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'which accounts hold interest received',
    });
    t.deepEqual(await sold(), [11, 1], 'ticked as interest: not a gain');

    // The way out the notice names: an account for accrued interest only,
    // numbered under 335 but beside it (335 in use can't become a group).
    const owed = (await getAccountByCode(fyo, '335'))!;
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Lãi vay phải trả',
        accountNumber: '3351',
        rootType: 'Liability',
        parentAccount: owed.parentAccount,
        isGroup: false,
      })
      .sync();
    await je('2027-02-01', [
      ['6351', 4],
      ['3351', -4],
    ]);
    await je('2027-02-10', [
      ['3351', 4],
      ['1111', -4],
    ]);
    const feb = { fromDate: '2027-02-01', toDate: '2027-02-28' };
    t.deepEqual(
      [
        await figure(form, t99 ? '14' : '15', feb),
        (
          (await read('get_statutory_form', { form, ...feb })).warnings ?? []
        ).filter((w: Any) => w.code === 'CASH_LINES_interestUnclear').length,
      ],
      [-4, 0],
      'accrued on 3351 and paid: on the line for interest paid, not named'
    );

    await tick(null);
    t.equal(await everything(), before, 'cleared: every form as it was');

    await fyo.close();
  });

test("Pacioli's own exchange difference on a ticked account is not interest", async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `vn-205-usd-${++seq}`,
      agentId: 'interest-agent',
      reason: 'an exchange loss beside interest',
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
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Tỷ Giá Mẫu',
      currency: 'VND',
      organizationType: 'tt133',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const named = async (accountNumber: string) =>
    String(
      (
        await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber },
        })
      )[0].name
    );
  await write('create_party', {
    name: 'Pacific Parts Inc',
    role: 'Supplier',
    currency: 'USD',
  });
  await write('create_item', {
    name: 'Parts',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await named('5113'),
    expenseAccount: await named('632'),
    tax: null,
  });
  const interest = await write('create_draft_journal_entry', {
    date: '2026-03-10',
    lines: [
      { account: '635', debit: '5000000' },
      { account: '1111', credit: '5000000' },
    ],
  });
  await post('JournalEntry', interest.name);
  // 1,000 USD owed at 25,000 and paid at 25,400.
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Pacific Parts Inc',
    date: '2026-03-01',
    payableAccount: await named('331'),
    exchangeRate: '25000',
    items: [{ item: 'Parts', quantity: 1, rate: '1000.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    amount: '1000.00',
    exchangeRate: '25400',
    date: '2026-03-20',
    cashAccount: await named('1111'),
    paymentMethod: 'Cash',
  });
  await post('JournalEntry', pay.journalEntry.name);
  await setCitReturnChoices(fyo, {
    year: '2026',
    interestAccounts: ['635'],
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'all of 635',
  });
  const lines = async (form: string, codes: string[]) => {
    const out = await read('get_statutory_form', {
      form,
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    t.ok(
      out.checks.every((c: Any) => c.ties),
      `${form} ties`
    );
    return codes.map(
      (code) =>
        Number(out.lines.find((l: Any) => l.code === code).amounts.current) /
        1e6
    );
  };
  t.deepEqual(
    await lines('VN-B02-DNN', ['22', '23']),
    [5.4, 5],
    'finance costs of 5.4, of which 5 is interest'
  );
  t.deepEqual(
    await lines('VN-B03-DNN', ['07', '15', '20']),
    [5, -5, -30.4],
    'added back and paid: 5, and the rest of the cash is the supplier'
  );

  // The forms list says which have lines for interest, for the page's control.
  const flagged = async () =>
    ((await read('list_statutory_forms', {})).forms as Any[])
      .filter((f) => f.loanInterest)
      .map((f) => [f.id, f.loanInterest.cap]);
  const forms = [
    'VN-B02-DNN',
    'VN-B03-DNN',
    'VN-B09-DNN-VI',
    'VN-B02-DN',
    'VN-B03-DN',
    'VN-B09-DN-VII',
    'VN-B02a-DN',
    'VN-B03a-DN',
  ].sort();
  const sorted = (x: [string, boolean][]) =>
    x.sort((p, q) => (p[0] < q[0] ? -1 : 1));
  t.deepEqual(
    sorted((await flagged()) as [string, boolean][]),
    forms.map((id) => [id, false]),
    'the forms with the lines, not the condensed ones; no cap yet'
  );
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty Mẹ Mẫu',
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  t.deepEqual(
    sorted((await flagged()) as [string, boolean][]),
    forms.map((id) => [id, true]),
    'a related party: the list feeds the interest cap'
  );
  await fyo.close();
});

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: a debt brought in is not read as interest when it is paid`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    const [payables, paid] = t99 ? ['11', '14'] : ['12', '15'];
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-205-old-${++seq}`,
        agentId: 'interest-agent',
        reason: 'an older debt beside interest',
        ...input,
      });
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty Nợ Cũ Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    const party = 'Nhà cung cấp Mẫu';
    await write('create_party', { name: party, role: 'Supplier' });
    await createSubAccount(fyo, {
      parent: '635',
      code: '6351',
      name: 'Chi phí lãi vay',
    });
    await setCitReturnChoices(fyo, {
      year: '2026',
      interestAccounts: ['6351'],
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the interest account',
    });
    const je = async (
      date: string,
      lines: [string, number][],
      entryType?: string
    ) => {
      const { name } = await write('create_draft_journal_entry', {
        date,
        ...(entryType ? { entryType } : {}),
        lines: lines.map(([account, m]) => ({
          account,
          [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
          ...(account === '331' ? { party } : {}),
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
    await je(
      '2026-01-01',
      [
        ['1111', 900],
        ['3388', -100],
        ['331', -100],
        [t99 ? '41111' : '4111', -700],
      ],
      'Opening Entry'
    );
    for (const [owed, month] of [
      ['3388', '03'],
      ['331', '05'],
    ]) {
      await je(`2026-${month}-10`, [
        ['6351', 10],
        [owed, -10],
      ]);
      const entry = await je(`2026-${month}-20`, [
        [owed, 100],
        ['1111', -100],
      ]);
      const out = await read('get_statutory_form', {
        form,
        fromDate: `2026-${month}-01`,
        toDate: `2026-${month}-31`,
      });
      const at = (code: string) =>
        Number(out.lines.find((l: Any) => l.code === code).amounts.current) /
        1e6;
      t.deepEqual(
        [at(payables), at(paid), at('20')],
        [-100, 0, -100],
        `${owed}: 100 paid of 110 owed stays on payables`
      );
      t.deepEqual(
        (out.warnings as Any[])
          .filter((w) => w.column === 'current')
          .map((w) => [w.code, w.entries.map((e: Any) => e.referenceName)]),
        [['CASH_LINES_interestUnclear', [entry]]],
        `${owed}: and is named`
      );
    }
    await fyo.close();
  });

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: interest taken back, and interest paid with another cost (verifier S4)`, async (t) => {
    const t99 = type === 'tt99';
    const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
    const [payables, paid] = t99 ? ['11', '14'] : ['12', '15'];
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `vn-205-s4-${++seq}`,
        agentId: 'interest-agent',
        reason: 'interest taken back',
        ...input,
      });
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty Lãi Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    await createSubAccount(fyo, {
      parent: '635',
      code: '6351',
      name: 'Chi phí lãi vay',
    });
    await setCitReturnChoices(fyo, {
      year: '2026',
      interestAccounts: ['6351'],
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the interest account',
    });
    const je = async (date: string, lines: [string, number][]) => {
      const { name } = await write('create_draft_journal_entry', {
        date,
        lines: lines.map(([account, m]) => ({
          account,
          [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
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
    const month = async (m: string) => {
      const out = await read('get_statutory_form', {
        form,
        fromDate: `2026-${m}-01`,
        toDate: `2026-${m}-28`,
      });
      const at = (code: string) =>
        Number(out.lines.find((l: Any) => l.code === code).amounts.current) /
        1e6;
      return {
        lines: [at(payables), at(paid), at('20')],
        named: (out.warnings as Any[])
          .filter((w) => w.column === 'current')
          .map((w) => w.code),
      };
    };
    await je('2026-01-05', [
      ['1111', 1000],
      [t99 ? '41111' : '4111', -1000],
    ]);
    // 10 of interest and 5 of fees accrued on 335, the interest taken back:
    // what is paid of 335 then is the fees.
    await je('2026-02-05', [
      ['6351', 10],
      ['335', -10],
    ]);
    await je('2026-02-06', [
      ['6422', 5],
      ['335', -5],
    ]);
    await je('2026-03-05', [
      ['335', 10],
      ['6351', -10],
    ]);
    await je('2026-04-05', [
      ['335', 5],
      ['1111', -5],
    ]);
    t.deepEqual(
      await month('04'),
      { lines: [-5, 0, -5], named: [] },
      'the 5 paid of 335 after the interest was taken back: fees, not named'
    );
    // 4 of fees and 8 of interest, 6 paid and 6 accrued, in either order:
    // of the 6 paid, 2 can only be interest.
    for (const [m, rows] of [
      [
        '05',
        [
          ['6422', 4],
          ['6351', 8],
          ['1111', -6],
          ['335', -6],
        ],
      ],
      [
        '06',
        [
          ['6351', 8],
          ['6422', 4],
          ['1111', -6],
          ['335', -6],
        ],
      ],
    ] as [string, [string, number][]][]) {
      await je(`2026-${m}-05`, rows);
      t.deepEqual(
        (await month(m)).lines.slice(1),
        [-2, -6],
        `${rows[0][0]} first: interest paid 2, whatever the order`
      );
    }
    await fyo.close();
  });
