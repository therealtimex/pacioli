/**
 * The cash flow statement (#28) and realised exchange differences on
 * investing and financing items (#78; IAS 7 §25–28, VAS 24): a foreign
 * currency cash flow is recorded at the rate on the day it is paid. A
 * foreign loan repaid at a rate other than its book value shows in
 * financing at the cash actually paid, and the realised difference, which
 * is in the profit, is taken out of operating by the `realisedExchange`
 * adjustment, per account. The same for an investing item (a foreign
 * deposit collected). An operating item's realised difference (a foreign
 * accrual, a receivable or payable) stays where it is.
 *
 * - Vietnam (TT133, VND; 515/635): the issue's example, a EUR 1,000 loan
 *   booked at 25,000 and repaid at 26,000 (a 1,000,000 loss): financing
 *   −26,000,000, the loss added back, operating 0. A EUR deposit (1288)
 *   collected at a lower rate. One entry repaying a second loan and a EUR
 *   accrual (3388): only the loan's part moves.
 * - United States: a EUR loan revalued at year end (#28 r92), then repaid
 *   in part at a gain and the rest from a EUR bank at a loss; a EUR
 *   deposit collected at a gain.
 * - Foreign cash's own realised difference (lead r98; IAS 7 ¶28, TT133
 *   line 61): a EUR bank paid out at a rate other than its book rate. The
 *   difference is the effect of exchange rates on cash: taken out of
 *   operating by `realisedExchangeOnCash` and shown in `exchangeEffect`
 *   (the US EUR bank's 120; a TT133 EUR bank paying an expense and sold).
 *
 * For every period of every statement (yearly, quarterly, monthly) tieOut
 * ties each non-cash account's movement to its lines in full and its part
 * on `realisedExchange` to the difference its journal entry lines realised.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { Any, APPROVER_TOKEN, harness, line, rows } from './cashFlowHarness';

/* ------------------------------------------------------------------ */
/* Vietnam: the issue's example                                        */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cfre-vn');
  const { read, write, je, tieOut } = h;
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  const docs: Record<string, string> = {};

  test('Vietnam: a EUR loan repaid at 26,000, a EUR deposit collected lower, a loan and an accrual in one entry', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Vay Ngoại Tệ Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    for (const [c, parent, name, currency] of [
      ['1121-02', '1121', 'Ngân hàng B (VND)', null],
      ['1288-07', '1288', 'Tiền gửi có kỳ hạn D (EUR)', 'EUR'],
      ['3411-07', '3411', 'Vay ngân hàng D (EUR)', 'EUR'],
      ['3388-07', '3388', 'Phải trả khác (EUR)', 'EUR'],
      ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)', null],
      ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)', null],
    ] as const) {
      const out = await createSubAccount(fyo, {
        parent,
        code: c,
        name,
        ...(currency ? { currency } : {}),
      });
      code.set(c, out.name);
    }
    await write('update_accounting_settings', {
      exchangeGainAccount: acc('515-05'),
      exchangeLossAccount: acc('635-05'),
      exchangeRevaluationAccount: '4131',
    });

    await je('2026-01-05', 'GV-1', [
      { account: acc('1121-02'), debit: '500000000' },
      { account: acc('4111'), credit: '500000000' },
    ]);
    // The issue's example.
    await je('2026-02-01', 'VAY-1', [
      { account: acc('1121-02'), debit: '25000000' },
      { account: acc('3411-07'), foreignCredit: '1000', exchangeRate: '25000' },
    ]);
    docs.repay = await je('2026-05-01', 'TRA-VAY-1', [
      { account: acc('3411-07'), foreignDebit: '1000', exchangeRate: '26000' },
      { account: acc('1121-02'), credit: '26000000' },
    ]);
    // An investing item: a EUR deposit given, collected at a lower rate.
    await je('2026-04-10', 'GUI-EUR', [
      { account: acc('1288-07'), foreignDebit: '2000', exchangeRate: '25500' },
      { account: acc('1121-02'), credit: '51000000' },
    ]);
    // An operating item: a EUR accrual.
    await je('2026-06-01', 'CP-EUR', [
      { account: acc('6422'), debit: '10000000' },
      { account: acc('3388-07'), foreignCredit: '400', exchangeRate: '25000' },
    ]);
    await je('2026-07-15', 'RUT-EUR', [
      { account: acc('1121-02'), debit: '50000000' },
      { account: acc('1288-07'), foreignCredit: '2000', exchangeRate: '25000' },
    ]);
    // A second loan, repaid in one entry with the accrual.
    await je('2026-08-01', 'VAY-2', [
      { account: acc('1121-02'), debit: '25500000' },
      { account: acc('3411-07'), foreignCredit: '1000', exchangeRate: '25500' },
    ]);
    await je('2026-09-01', 'TRA-VAY-2', [
      { account: acc('3411-07'), foreignDebit: '1000', exchangeRate: '26000' },
      { account: acc('3388-07'), foreignDebit: '400', exchangeRate: '26000' },
      { account: acc('1121-02'), credit: '36400000' },
    ]);
    // A third loan, repaid by a line with no rate: the company amount
    // given (26,500,000) is the transaction amount.
    await je('2026-10-01', 'VAY-3', [
      { account: acc('1121-02'), debit: '25000000' },
      { account: acc('3411-07'), foreignCredit: '1000', exchangeRate: '25000' },
    ]);
    await je('2026-11-02', 'TRA-VAY-3', [
      { account: acc('3411-07'), foreignDebit: '1000', debit: '26500000' },
      { account: acc('1121-02'), credit: '26500000' },
    ]);
  });

  test("Vietnam Q2, the issue's example: financing the 26,000,000 paid; the 1,000,000 loss added back; operating not moved by it", async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
      periodicity: 'none',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        realisedExchange: rows(line(cf, 'operating', 'realisedExchange')),
        otherPayables: rows(line(cf, 'operating', 'otherPayables')),
        operating: cf.operating.total.total,
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        investments: rows(line(cf, 'investing', 'investments')),
        netChange: cf.netChange.total,
      },
      {
        netProfit: '-11000000.00',
        realisedExchange: [[acc('3411-07'), '1000000.00']],
        otherPayables: [[acc('3388-07'), '10000000.00']],
        operating: '0.00',
        borrowings: [[acc('3411-07'), '-26000000.00']],
        investments: [[acc('1288-07'), '-51000000.00']],
        netChange: '-77000000.00',
      },
      'profit −11,000,000 (the 1,000,000 loss and the 10,000,000 accrued); the loss added back; operating 0; borrowings −26,000,000, not −25,000,000'
    );
    await tieOut(t, cf, 'VN Q2');
  });

  test('Vietnam Q3: the deposit at the 50,000,000 received; in the mixed entry only the loan’s 500,000 moves, the accrual’s 400,000 stays', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-07-01',
      toDate: '2026-09-30',
      periodicity: 'none',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        realisedExchange: rows(line(cf, 'operating', 'realisedExchange')),
        otherPayables: rows(line(cf, 'operating', 'otherPayables')),
        operating: cf.operating.total.total,
        investments: rows(line(cf, 'investing', 'investments')),
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        netChange: cf.netChange.total,
      },
      {
        netProfit: '-1900000.00',
        realisedExchange: [
          [acc('1288-07'), '1000000.00'],
          [acc('3411-07'), '500000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        otherPayables: [[acc('3388-07'), '-10000000.00']],
        operating: '-10400000.00',
        investments: [[acc('1288-07'), '50000000.00']],
        borrowings: [[acc('3411-07'), '-500000.00']],
        netChange: '39100000.00',
      },
      'losses 1,000,000 (deposit) + 500,000 (loan) + 400,000 (accrual); the first two added back; the accrual at its book value 10,000,000 with its 400,000 in operating; borrowings 25,500,000 − 26,000,000'
    );
    await tieOut(t, cf, 'VN Q3');
  });

  test('Vietnam Q4: a repayment line with no rate, at the 26,500,000 given', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-10-01',
      toDate: '2026-12-31',
      periodicity: 'none',
    });
    t.deepEqual(
      [
        cf.operating.netProfit.total,
        rows(line(cf, 'operating', 'realisedExchange')),
        cf.operating.total.total,
        rows(line(cf, 'financing', 'borrowings')),
      ],
      [
        '-1500000.00',
        [[acc('3411-07'), '1500000.00']],
        '0.00',
        [[acc('3411-07'), '-1500000.00']],
      ],
      'borrowings 25,000,000 received − 26,500,000 paid; the 1,500,000 loss added back'
    );
    await tieOut(t, cf, 'VN Q4');
  });

  test('Vietnam: every periodicity ties out; the year as a comparative equals its own run', async (t) => {
    for (const periodicity of ['yearly', 'quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `VN 2026 ${periodicity}`
      );
    const year = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      [
        rows(line(year, 'operating', 'realisedExchange')),
        line(year, 'financing', 'borrowings').total,
        year.operating.total.total,
      ],
      [
        [
          [acc('1288-07'), '1000000.00'],
          [acc('3411-07'), '3000000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        '-3000000.00',
        '-10400000.00',
      ],
      '2026: 4,000,000 added back; borrowings 75,500,000 received − 78,500,000 paid; operating the 10,400,000 the accrual took in cash'
    );
    const cmp = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      periodicity: 'yearly',
      compare: 'previousYear',
    });
    t.deepEqual(
      [
        line(cmp, 'operating', 'realisedExchange').comparative.total,
        line(cmp, 'financing', 'borrowings').comparative.total,
      ],
      [
        line(year, 'operating', 'realisedExchange').total,
        line(year, 'financing', 'borrowings').total,
      ],
      'the 2026 comparative as 2026 on its own'
    );
    await tieOut(t, cmp, 'VN 2027 with 2026 compared');
  });

  test('Vietnam: a line whose stored rate no longer explains its posted amount leaves its entry as posted', async (t) => {
    const [loan] = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['name', 'exchangeRate'],
      filters: { parent: docs.repay, account: acc('3411-07') },
    })) as Any[];
    // An import or an older entry: the lines' differences no longer make
    // up the generated line, so nothing is moved (the statement as before).
    await fyo.db.update('JournalEntryAccount', {
      name: loan.name,
      exchangeRate: 25500,
    });
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-04-01',
      toDate: '2026-06-30',
      periodicity: 'none',
    });
    t.deepEqual(
      [
        rows(line(cf, 'operating', 'realisedExchange')),
        rows(line(cf, 'financing', 'borrowings')),
        cf.operating.total.total,
      ],
      [null, [[acc('3411-07'), '-25000000.00']], '-1000000.00'],
      'the entry stays as posted: borrowings at the book value, the loss in operating'
    );
    await tieOut(t, cf, 'VN Q2, the rate changed');
    await fyo.db.update('JournalEntryAccount', {
      name: loan.name,
      exchangeRate: loan.exchangeRate,
    });
  });

  // verifier-2 r96: posting adds a generated line only for a non-zero
  // total, so an entry whose differences cancel has none. It is still read.
  test('Vietnam 2027: differences that cancel within one entry still move (no generated line)', async (t) => {
    const out = await createSubAccount(fyo, {
      parent: '3411',
      code: '3411-08',
      name: 'Vay ngân hàng E (EUR)',
      currency: 'EUR',
    });
    code.set('3411-08', out.name);
    // P1: a loan repaid and a deposit collected in one entry, both booked
    // at 25,000 and settled at 26,000: −1,000,000 and +1,000,000.
    await je('2027-02-01', 'VAY-4', [
      { account: acc('1121-02'), debit: '25000000' },
      { account: acc('3411-07'), foreignCredit: '1000', exchangeRate: '25000' },
    ]);
    await je('2027-02-02', 'GUI-EUR-2', [
      { account: acc('1288-07'), foreignDebit: '1000', exchangeRate: '25000' },
      { account: acc('1121-02'), credit: '25000000' },
    ]);
    docs.netted = await je('2027-03-10', 'TRA-VAY-4', [
      { account: acc('3411-07'), foreignDebit: '1000', exchangeRate: '26000' },
      { account: acc('1121-02'), credit: '26000000' },
      { account: acc('1288-07'), foreignCredit: '1000', exchangeRate: '26000' },
      { account: acc('1121-02'), debit: '26000000' },
    ]);
    // P3: a EUR accrual (operating, at 25,000) and a loan (at 27,000) paid
    // together at 26,000: the accrual's loss and the loan's gain cancel.
    await je('2027-04-01', 'CP-EUR-2', [
      { account: acc('6422'), debit: '25000000' },
      { account: acc('3388-07'), foreignCredit: '1000', exchangeRate: '25000' },
    ]);
    await je('2027-04-02', 'VAY-5', [
      { account: acc('1121-02'), debit: '27000000' },
      { account: acc('3411-08'), foreignCredit: '1000', exchangeRate: '27000' },
    ]);
    docs.batch = await je('2027-05-10', 'TRA-LO', [
      { account: acc('3388-07'), foreignDebit: '1000', exchangeRate: '26000' },
      { account: acc('3411-08'), foreignDebit: '1000', exchangeRate: '26000' },
      { account: acc('1121-02'), credit: '52000000' },
    ]);
    const generated = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent'],
      filters: {
        parent: ['in', [docs.netted, docs.batch]],
        isExchangeDifference: true,
      },
    })) as Any[];
    t.equal(generated.length, 0, 'neither entry has a generated line');

    const march = await read('get_cash_flow_statement', {
      fromDate: '2027-03-01',
      toDate: '2027-03-31',
      periodicity: 'none',
    });
    t.deepEqual(
      {
        netProfit: march.operating.netProfit.total,
        realisedExchange: rows(line(march, 'operating', 'realisedExchange')),
        operating: march.operating.total.total,
        borrowings: rows(line(march, 'financing', 'borrowings')),
        investments: rows(line(march, 'investing', 'investments')),
        netChange: march.netChange.total,
      },
      {
        netProfit: '0.00',
        realisedExchange: [
          [acc('1288-07'), '-1000000.00'],
          [acc('3411-07'), '1000000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        operating: '0.00',
        borrowings: [[acc('3411-07'), '-26000000.00']],
        investments: [[acc('1288-07'), '26000000.00']],
        netChange: '0.00',
      },
      'P1: borrowings −26,000,000 and investments +26,000,000, the cash at the day’s rate; the two differences out of operating'
    );
    await tieOut(t, march, 'VN 2027-03 (P1)');

    const may = await read('get_cash_flow_statement', {
      fromDate: '2027-05-01',
      toDate: '2027-05-31',
      periodicity: 'none',
    });
    t.deepEqual(
      {
        netProfit: may.operating.netProfit.total,
        realisedExchange: rows(line(may, 'operating', 'realisedExchange')),
        otherPayables: rows(line(may, 'operating', 'otherPayables')),
        operating: may.operating.total.total,
        borrowings: rows(line(may, 'financing', 'borrowings')),
        netChange: may.netChange.total,
      },
      {
        netProfit: '0.00',
        realisedExchange: [[acc('3411-08'), '-1000000.00']],
        otherPayables: [[acc('3388-07'), '-25000000.00']],
        operating: '-26000000.00',
        borrowings: [[acc('3411-08'), '-26000000.00']],
        netChange: '-52000000.00',
      },
      'P3: the loan at the 26,000,000 paid and its 1,000,000 gain taken out; operating −26,000,000, the accrual’s cash'
    );
    await tieOut(t, may, 'VN 2027-05 (P3)');

    for (const periodicity of ['yearly', 'quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2027-01-01',
          toDate: '2027-12-31',
          periodicity,
        }),
        `VN 2027 ${periodicity}`
      );
  });

  // lead r98: foreign cash's own realised difference is the effect of
  // exchange rates on cash (IAS 7 ¶28; TT133 B03 line 61), not operating.
  test('Vietnam 2027: a EUR bank paid out and sold at rates other than its book rate: the difference on the exchange effect', async (t) => {
    const out = await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-07',
      name: 'Ngân hàng D (EUR)',
      currency: 'EUR',
    });
    code.set('1122-07', out.name);
    await je('2027-06-01', 'MUA-EUR', [
      { account: acc('1122-07'), foreignDebit: '1000', exchangeRate: '25000' },
      { account: acc('1121-02'), credit: '25000000' },
    ]);
    // Half spent on an expense at 26,000: 12,500,000 off the bank's book,
    // a 500,000 gain (515-05).
    docs.chiEur = await je('2027-07-01', 'CHI-EUR', [
      { account: acc('6422'), debit: '13000000' },
      { account: acc('1122-07'), foreignCredit: '500', exchangeRate: '26000' },
    ]);
    // The rest sold into VND at 24,000: a 500,000 loss (635-05).
    await je('2027-08-01', 'BAN-EUR', [
      { account: acc('1121-02'), debit: '12000000' },
      { account: acc('1122-07'), foreignCredit: '500', exchangeRate: '24000' },
    ]);
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-06-01',
      toDate: '2027-08-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.amounts,
        realisedExchangeOnCash:
          line(cf, 'operating', 'realisedExchangeOnCash')?.amounts ?? null,
        realisedExchange: line(cf, 'operating', 'realisedExchange'),
        operating: cf.operating.total.amounts,
        exchangeEffect: cf.exchangeEffect.amounts,
        netChange: cf.netChange.amounts,
        reconciles: cf.reconciles,
      },
      {
        netProfit: ['0.00', '-12500000.00', '-500000.00'],
        realisedExchangeOnCash: ['0.00', '-500000.00', '500000.00'],
        realisedExchange: null,
        operating: ['0.00', '-13000000.00', '0.00'],
        exchangeEffect: ['0.00', '500000.00', '-500000.00'],
        netChange: ['0.00', '-12500000.00', '-500000.00'],
        reconciles: true,
      },
      'July: the expense at the 13,000,000 paid, the bank’s 500,000 gain on the exchange effect; August: the sale’s 500,000 loss on the exchange effect, operating 0'
    );
    await tieOut(t, cf, 'VN 2027-06..08 (EUR bank)');
    for (const periodicity of ['yearly', 'quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2027-01-01',
          toDate: '2027-12-31',
          periodicity,
        }),
        `VN 2027 ${periodicity}, with the EUR bank`
      );
  });

  // verifier-2 r99 note 1 (their P8, lead r103): the guard on a cash line.
  // CHI-EUR's EUR bank line with its stored rate changed to 26,500: the line
  // no longer explains its amount (500 × 26,500 ≠ 13,000,000), so the entry
  // is read as posted: July's 500,000 stays in operating, not on the
  // exchange effect. August's sale is untouched. Restored after.
  test('Vietnam 2027: a EUR bank line whose stored rate no longer explains it: the entry as posted', async (t) => {
    const [bank] = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['name', 'exchangeRate'],
      filters: { parent: docs.chiEur, account: acc('1122-07') },
    })) as Any[];
    t.equal(
      Number(bank?.exchangeRate),
      26000,
      'CHI-EUR: the bank line at 26,000'
    );
    const july = async () => {
      const cf = await read('get_cash_flow_statement', {
        fromDate: '2027-06-01',
        toDate: '2027-08-31',
        periodicity: 'monthly',
      });
      return {
        cf,
        got: {
          realisedExchangeOnCash:
            line(cf, 'operating', 'realisedExchangeOnCash')?.amounts ?? null,
          operating: cf.operating.total.amounts,
          exchangeEffect: cf.exchangeEffect.amounts,
          netChange: cf.netChange.amounts,
          reconciles: cf.reconciles,
        },
      };
    };
    await fyo.db.update('JournalEntryAccount', {
      name: bank.name,
      exchangeRate: 26500,
    });
    try {
      const { cf, got } = await july();
      t.deepEqual(
        got,
        {
          realisedExchangeOnCash: ['0.00', '0.00', '500000.00'],
          operating: ['0.00', '-12500000.00', '0.00'],
          exchangeEffect: ['0.00', '0.00', '-500000.00'],
          netChange: ['0.00', '-12500000.00', '-500000.00'],
          reconciles: true,
        },
        'July as posted: operating −12,500,000, no exchange effect; August as before'
      );
      await tieOut(t, cf, 'VN 2027-06..08 (bank line rate changed)');
    } finally {
      await fyo.db.update('JournalEntryAccount', {
        name: bank.name,
        exchangeRate: 26000,
      });
    }
    t.deepEqual(
      (await july()).got.exchangeEffect,
      ['0.00', '500000.00', '-500000.00'],
      'restored: July’s 500,000 on the exchange effect again'
    );
  });

  test('cleanup: Vietnam', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* United States: a revalued EUR loan repaid; a EUR deposit collected  */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cfre-us');
  const { read, write, je, revalue, tieOut } = h;

  test('US: a EUR loan revalued in 2026, repaid in 2027 in part at a gain and the rest from a EUR bank; a EUR deposit', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'FX Repayment Sample Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const parentOf = async (a: string) =>
      (await fyo.getValue('Account', a, 'parentAccount')) as string;
    const account = async (
      name: string,
      parent: string,
      extra: Record<string, unknown> = {}
    ) => {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount: parent,
          rootType,
          isGroup: false,
          ...extra,
        })
        .sync();
    };
    await account('Exchange Gain', 'Indirect Income');
    await account('Exchange Loss', 'Indirect Expenses');
    await account('Exchange Revaluation', 'Equity');
    await account('EUR Bank', await parentOf('Bank'), {
      accountType: 'Bank',
      currency: 'EUR',
    });
    await account('EUR Loan', await parentOf('Secured Loans'), {
      currency: 'EUR',
    });
    await account('EUR Deposit', 'Loans and Advances (Assets)', {
      currency: 'EUR',
    });
    await write('update_accounting_settings', {
      exchangeGainAccount: 'Exchange Gain',
      exchangeLossAccount: 'Exchange Loss',
      exchangeRevaluationAccount: 'Exchange Revaluation',
    });

    await je('2026-01-02', 'CAP-1', [
      { account: 'Cash', debit: '50000' },
      { account: 'Capital Stock', credit: '50000' },
    ]);
    await je('2026-02-01', 'LOAN-EUR', [
      { account: 'Cash', debit: '5500' },
      { account: 'EUR Loan', foreignCredit: '5000', exchangeRate: '1.10' },
    ]);
    const y26 = await revalue({
      date: '2026-12-31',
      rates: [{ currency: 'EUR', rate: '1.20' }],
    });
    t.equal(y26.net, '-500.00', 'the loan revalued to 6,000: a 500 loss');
    // In part, at 1.15 against the book 1.20: a 100 gain.
    await je('2027-03-01', 'REPAY-1', [
      { account: 'EUR Loan', foreignDebit: '2000', exchangeRate: '1.15' },
      { account: 'Cash', credit: '2300' },
    ]);
    await je('2027-04-01', 'EUR-BANK', [
      { account: 'EUR Bank', foreignDebit: '3000', exchangeRate: '1.18' },
      { account: 'Cash', credit: '3540' },
    ]);
    // The rest from the EUR bank at 1.22: the loan a 60 loss, the bank
    // (booked at 1.18) a 120 gain; the entry a net 60 gain.
    await je('2027-05-01', 'REPAY-2', [
      { account: 'EUR Loan', foreignDebit: '3000', exchangeRate: '1.22' },
      { account: 'EUR Bank', foreignCredit: '3000', exchangeRate: '1.22' },
    ]);
    await je('2027-06-01', 'DEP-EUR', [
      { account: 'EUR Deposit', foreignDebit: '1000', exchangeRate: '1.20' },
      { account: 'Cash', credit: '1200' },
    ]);
    await je('2027-08-01', 'DEP-BACK', [
      { account: 'Cash', debit: '1250' },
      { account: 'EUR Deposit', foreignCredit: '1000', exchangeRate: '1.25' },
    ]);
    // A second loan, repaid in part at a rate with four places: EUR 333.33
    // at 1.2345 is 411.495885, paid as 411.50; its book value 400.00.
    await je('2027-10-01', 'LOAN-EUR-2', [
      { account: 'Cash', debit: '1200' },
      { account: 'EUR Loan', foreignCredit: '1000', exchangeRate: '1.20' },
    ]);
    await je('2027-11-01', 'REPAY-3', [
      { account: 'EUR Loan', foreignDebit: '333.33', exchangeRate: '1.2345' },
      { account: 'Cash', credit: '411.50' },
    ]);
  });

  test('US 2027 by quarter: borrowings at the cash paid, the realised differences out of operating; the EUR bank’s own gain on the exchange effect (r98)', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-09-30',
      periodicity: 'quarterly',
    });
    const amounts = (l: Any) =>
      l ? (l.accounts as Any[]).map((a) => [a.account, ...a.amounts]) : null;
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.amounts,
        realisedExchange: amounts(line(cf, 'operating', 'realisedExchange')),
        realisedExchangeOnCash:
          line(cf, 'operating', 'realisedExchangeOnCash')?.amounts ?? null,
        operating: cf.operating.total.amounts,
        borrowings: amounts(line(cf, 'financing', 'borrowings')),
        loansGiven: amounts(line(cf, 'investing', 'loansGiven')),
        exchangeEffect: cf.exchangeEffect.amounts,
        netChange: cf.netChange.amounts,
      },
      {
        netProfit: ['100.00', '60.00', '50.00'],
        realisedExchange: [
          ['EUR Deposit', '0.00', '0.00', '-50.00'],
          ['EUR Loan', '-100.00', '60.00', '0.00'],
        ],
        realisedExchangeOnCash: ['0.00', '-120.00', '0.00'],
        operating: ['0.00', '0.00', '0.00'],
        borrowings: [['EUR Loan', '-2300.00', '-3660.00', '0.00']],
        loansGiven: [['EUR Deposit', '0.00', '-1200.00', '1250.00']],
        exchangeEffect: ['0.00', '120.00', '0.00'],
        netChange: ['-2300.00', '-4740.00', '1250.00'],
      },
      'Q1: 2,300 paid, the 100 gain out of operating; Q2: 3,660 paid (EUR 3,000 at 1.22), the loan’s 60 loss added back, the EUR bank’s own 120 gain (paid out at 1.22 against its 1.18) out of operating and on the exchange effect (r98; IAS 7 ¶28); Q3: the deposit’s 1,250 received, its 50 gain out'
    );
    await tieOut(t, cf, 'US 2027 Q1–Q3');
  });

  test('US Q4 2027: a part repayment at 1.2345, at the 411.50 paid (the transaction amount to the cent)', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-10-01',
      toDate: '2027-12-31',
      periodicity: 'none',
    });
    t.deepEqual(
      [
        cf.operating.netProfit.total,
        rows(line(cf, 'operating', 'realisedExchange')),
        cf.operating.total.total,
        rows(line(cf, 'financing', 'borrowings')),
      ],
      ['-11.50', [['EUR Loan', '11.50']], '0.00', [['EUR Loan', '788.50']]],
      'borrowings 1,200 received − 411.50 paid; the 11.50 loss (411.50 − 400.00) added back'
    );
    await tieOut(t, cf, 'US 2027 Q4');
  });

  test('US: two years by every periodicity tie out; 2026 keeps the unrealised 500 on its own line', async (t) => {
    for (const periodicity of ['yearly', 'quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2027-12-31',
          periodicity,
        }),
        `US 2026–2027 ${periodicity}`
      );
    const y26 = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      [
        rows(line(y26, 'operating', 'unrealisedExchange')),
        line(y26, 'operating', 'realisedExchange'),
        rows(line(y26, 'financing', 'borrowings')),
      ],
      [[['EUR Loan', '500.00']], null, [['EUR Loan', '5500.00']]],
      '2026: the revaluation’s 500 on unrealisedExchange, nothing realised'
    );
  });

  test('cleanup: US', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}

// core2 r168 (verifier-2 r99 note 2): the description says what the test
// 'differences that cancel within one entry still move' pins: an entry
// posted with its exchange difference, a generated line or none because
// the differences cancel, moves; an imported one stays in operating.
test('get_cash_flow_statement says entries posted with their exchange difference, a generated line or differences that cancel', (t) => {
  const d = AGENT_TOOLS.get_cash_flow_statement.description;
  t.deepEqual(
    [
      d.includes(
        'journal entries posted with their exchange difference (a generated line, or differences that cancel), so an imported one stays in operating'
      ),
      d.includes('whose exchange line Pacioli generated'),
    ],
    [true, false]
  );
  t.end();
});
