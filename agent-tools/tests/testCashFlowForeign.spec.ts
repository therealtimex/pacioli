/**
 * The cash flow statement (#28) and unrealised exchange differences on
 * accounts that are not cash (lead r92, verifier-2's r48 note): IAS 7 §28,
 * VAS 24, ASC 230. A revaluation's difference on a foreign loan, receivable
 * or payable is no cash flow: its own line shows the cash that moved, and
 * the difference is added back on the `unrealisedExchange` adjustment, per
 * account. The difference on cash stays the exchange effect.
 *
 * - United States (USD): a EUR loan received at 5,500 and revalued to 6,000
 *   (a 500 loss): borrowings 5,500, the 500 added back, operating not
 *   reduced by it. A EUR bank revalued too: the exchange effect. In 2027 a
 *   EUR deposit (loans given) and the loan revalued by equal and opposite
 *   amounts: the adjustment's accounts net to zero and still show.
 * - Vietnam (TT133, VND): a USD sales invoice and a USD purchase invoice
 *   left open, a EUR loan (3411) and a EUR bank (1122), all revalued on
 *   31 December (invoices: true): receivables and payables in working
 *   capital at what was invoiced, borrowings at what was received, 4131
 *   (itself on the unrealisedExchange line by TT133) netting to zero.
 *
 * For every period of every statement (yearly, quarterly, monthly): each
 * non-cash balance-sheet account's movement from the raw ledger lands on
 * its lines in full; its part on `unrealisedExchange` is exactly the
 * revaluation entries' rows on it; the lines add up to their accounts;
 * operating = net profit + adjustments + working capital; it reconciles.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { ledgerDateToISO, moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-cashflow-fx-0123456';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function harness(fyo: Fyo, prefix: string) {
  const who = { agentId: 'cf-fx-agent', reason: 'cash flow fx test' };
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError)
        err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const post = async (documents: { schemaName: string; name: string }[]) => {
    const req = await write('request_batch_approval', { documents });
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
    if (out.posted !== documents.length)
      throw new Error(JSON.stringify(out).slice(0, 600));
  };
  const je = async (date: string, ref: string, lines: Any[]) => {
    const name = (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name }]);
    return name;
  };
  const revalue = async (input: Record<string, unknown>) => {
    const out = await write('create_draft_revaluation', input);
    await post([{ schemaName: 'JournalEntry', name: out.journalEntry.name }]);
    return out;
  };
  const m = (v: string | number) => fyo.pesa(String(v));
  const s = (v: Any) => moneyToString(v);

  /**
   * Every check on a cash flow against the raw ledger, period by period:
   * each non-cash balance-sheet account's credit − debit lands on its lines
   * in full, its part on unrealisedExchange is the revaluation entries'
   * rows on it, lines are their accounts, operating adds up, reconciles.
   */
  async function tieOut(t: test.Test, cf: Any, tag: string) {
    const raw = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: { reverted: false },
    })) as Any[];
    const reval = new Set(
      (
        (await fyo.db.getAllRaw('JournalEntry', {
          fields: ['name'],
          filters: { entryType: 'Exchange Rate Revaluation' },
        })) as Any[]
      ).map((r) => r.name as string)
    );
    const roots = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'rootType'],
        })) as Any[]
      ).map((a) => [a.name, a.rootType])
    );
    const cash = new Set(cf.basis.cashAccounts as string[]);
    const onLine = new Set(
      (cf.basis.accounts as Any[])
        .filter(
          (a) => a.section === 'operating' && a.line === 'unrealisedExchange'
        )
        .map((a) => a.account as string)
    );
    const sections: [string, Any[]][] = [
      [
        'operating',
        [...cf.operating.adjustments, ...cf.operating.workingCapital],
      ],
      ['investing', cf.investing.lines],
      ['financing', cf.financing.lines],
    ];
    const wrong: unknown[] = [];
    let n = 0;
    cf.periods.forEach((p: Any, i: number) => {
      const from = p.fromDate as string;
      const to = p.toDate as string;
      const want = new Map<string, Any>();
      const wantFx = new Map<string, Any>();
      for (const r of raw) {
        const day = ledgerDateToISO(r.date)!;
        if (day < from || day > to) continue;
        if (cash.has(r.account)) continue;
        if (['Income', 'Expense'].includes(roots.get(r.account))) continue;
        const cd = m(r.credit ?? 0).sub(r.debit ?? 0);
        want.set(r.account, (want.get(r.account) ?? m(0)).add(cd));
        if (
          r.referenceType === 'JournalEntry' &&
          reval.has(r.referenceName) &&
          !onLine.has(r.account)
        )
          wantFx.set(r.account, (wantFx.get(r.account) ?? m(0)).add(cd));
      }
      const got = new Map<string, Any>();
      const gotFx = new Map<string, Any>();
      for (const [sec, lines] of sections)
        for (const l of lines) {
          n++;
          const sum = (l.accounts as Any[]).reduce(
            (x, a) => x.add(a.amounts[i]),
            m(0)
          );
          const expected =
            l.line === 'unrealisedExchangeOnCash' ? '0.00' : l.amounts[i];
          if (s(sum) !== expected)
            wrong.push({ tag, from, line: `${sec}/${l.line}`, sum: s(sum) });
          for (const a of l.accounts) {
            const v = m(a.amounts[i]);
            got.set(a.account, (got.get(a.account) ?? m(0)).add(v));
            if (l.line === 'unrealisedExchange' && !onLine.has(a.account))
              gotFx.set(a.account, (gotFx.get(a.account) ?? m(0)).add(v));
          }
        }
      for (const a of cf.unclassified.accounts)
        got.set(a.account, (got.get(a.account) ?? m(0)).add(a.amounts[i]));
      for (const [w, g, what] of [
        [want, got, 'movement'],
        [wantFx, gotFx, 'revaluation'],
      ] as const) {
        for (const acc of new Set([...w.keys(), ...g.keys()])) {
          n++;
          const a = s(w.get(acc) ?? m(0));
          const b = s(g.get(acc) ?? m(0));
          if (a !== b) wrong.push({ tag, from, acc, what, ledger: a, cf: b });
        }
      }
      const lineSum = (ls: Any[]) =>
        ls.reduce((x: Any, l: Any) => x.add(l.amounts[i]), m(0));
      n++;
      const op = m(cf.operating.netProfit.amounts[i])
        .add(lineSum(cf.operating.adjustments))
        .add(lineSum(cf.operating.workingCapital));
      if (s(op) !== cf.operating.total.amounts[i])
        wrong.push({ tag, from, operating: s(op) });
    });
    t.deepEqual(
      wrong,
      [],
      `${tag}: ${n} checks over ${cf.periods.length} period(s): every non-cash movement on its lines in full, the revaluation part on unrealisedExchange, lines = accounts, operating adds up`
    );
    t.ok(cf.reconciles, `${tag}: reconciles`);
  }

  return { read, write, post, je, revalue, m, s, tieOut };
}

const line = (cf: Any, section: string, key: string) => {
  const lines =
    section === 'operating'
      ? [...cf.operating.adjustments, ...cf.operating.workingCapital]
      : cf[section].lines;
  return (lines as Any[]).find((l) => l.line === key) ?? null;
};
const rows = (l: Any) =>
  l ? (l.accounts as Any[]).map((a) => [a.account, a.total]) : null;

/* ------------------------------------------------------------------ */
/* United States: verifier-2's EUR loan                                */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cffx-us');
  const { read, write, je, revalue, tieOut } = h;
  const docs: Record<string, string> = {};

  test('US: a EUR loan and a EUR bank revalued in 2026; a EUR deposit in 2027', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'FX Loan Sample Co',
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
    await je('2026-03-01', 'LOAN-EUR', [
      { account: 'Cash', debit: '5500' },
      { account: 'EUR Loan', foreignCredit: '5000', exchangeRate: '1.10' },
    ]);
    await je('2026-06-01', 'EUR-BANK', [
      { account: 'EUR Bank', foreignDebit: '1000', exchangeRate: '1.10' },
      { account: 'Cash', credit: '1100' },
    ]);
    const y26 = await revalue({
      date: '2026-12-31',
      rates: [{ currency: 'EUR', rate: '1.20' }],
    });
    docs.reval26 = y26.journalEntry.name;
    t.equal(y26.net, '-400.00', 'loan −500, bank +100: a 400 loss');

    await je('2027-02-01', 'DEP-EUR', [
      { account: 'EUR Deposit', foreignDebit: '5000', exchangeRate: '1.20' },
      { account: 'Cash', credit: '6000' },
    ]);
    const q1 = await revalue({
      date: '2027-03-31',
      rates: [{ currency: 'EUR', rate: '1.25' }],
    });
    docs.reval27 = q1.journalEntry.name;
    t.equal(q1.net, '50.00', 'loan −250 and deposit +250 offset; the bank +50');
  });

  test("US 2026: borrowings is the 5,500 received; the loan's 500 is added back; the bank's 100 is the exchange effect", async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: rows(line(cf, 'operating', 'unrealisedExchange')),
        onCash: line(cf, 'operating', 'unrealisedExchangeOnCash')?.total,
        operating: cf.operating.total.total,
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
        closingCash: cf.closingCash.total,
      },
      {
        netProfit: '-400.00',
        unrealisedExchange: [['EUR Loan', '500.00']],
        onCash: '-100.00',
        operating: '0.00',
        borrowings: [['EUR Loan', '5500.00']],
        exchangeEffect: '100.00',
        netChange: '55600.00',
        closingCash: '55600.00',
      },
      'profit −400: the loan’s 500 loss added back, the bank’s 100 gain out to the exchange effect, so operating 0; borrowings 5,500 (not 6,000)'
    );
    t.deepEqual(
      cf.basis.revaluationEntries,
      [docs.reval26],
      'the revaluation is named once'
    );
    await tieOut(t, cf, '2026 yearly');
    for (const periodicity of ['quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `2026 ${periodicity}`
      );
  });

  test('US 2027 Q1: the deposit’s +250 and the loan’s −250 net to zero on the adjustment, and both still show', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-03-31',
      periodicity: 'quarterly',
      compare: 'previousYear',
    });
    const fx = line(cf, 'operating', 'unrealisedExchange');
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: [fx?.total, rows(fx)],
        operating: cf.operating.total.total,
        loansGiven: rows(line(cf, 'investing', 'loansGiven')),
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
      },
      {
        netProfit: '50.00',
        unrealisedExchange: [
          '0.00',
          [
            ['EUR Deposit', '-250.00'],
            ['EUR Loan', '250.00'],
          ],
        ],
        operating: '0.00',
        loansGiven: [['EUR Deposit', '-6000.00']],
        borrowings: [['EUR Loan', '0.00']],
        exchangeEffect: '50.00',
        netChange: '-5950.00',
      },
      'the deposit’s 6,000 paid in investing; borrowings 0 (no cash moved on the loan; the row is there for the 2026 comparative’s 5,500); the adjustment 0 with its two accounts'
    );
    await tieOut(t, cf, '2027 Q1');
  });

  test('US: two years by quarter tie out; the comparative equals its own run', async (t) => {
    const two = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2027-03-31',
      periodicity: 'quarterly',
    });
    await tieOut(t, two, '2026-01..2027-03 quarterly');
    const cmp = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      periodicity: 'yearly',
      compare: 'previousYear',
    });
    const own = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    const fx = line(cmp, 'operating', 'unrealisedExchange');
    t.deepEqual(
      [
        fx.accounts.find((a: Any) => a.account === 'EUR Loan')?.comparative
          ?.total,
        line(cmp, 'financing', 'borrowings')?.comparative?.total,
      ],
      [
        line(own, 'operating', 'unrealisedExchange').total,
        line(own, 'financing', 'borrowings').total,
      ],
      'the 2026 comparative: the loan’s 500 added back and 5,500 borrowed, as 2026 on its own'
    );
  });

  test('cleanup: US', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: USD receivable and payable, a EUR loan, a EUR bank         */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cffx-vn');
  const { read, write, post, je, revalue, tieOut } = h;
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;

  test('Vietnam: a USD sale and purchase left open, a EUR loan and a EUR bank, revalued on 31 December', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Ngoại Tệ Thử',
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
      ['1122-07', '1122', 'Ngân hàng D (EUR)', 'EUR'],
      ['3411-07', '3411', 'Vay ngân hàng D (EUR)', 'EUR'],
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
    await write('create_party', {
      name: 'Harbor Imports LLC',
      role: 'Customer',
      currency: 'USD',
    });
    await write('create_party', {
      name: 'Pacific Parts Inc',
      role: 'Supplier',
      currency: 'USD',
    });
    await write('create_item', {
      name: 'Export Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: acc('5113'),
      expenseAccount: acc('632'),
      tax: null,
    });

    await je('2026-01-05', 'GV-1', [
      { account: acc('1121-02'), debit: '500000000' },
      { account: acc('4111'), credit: '500000000' },
    ]);
    await je('2026-02-10', 'GV-EUR', [
      { account: acc('1122-07'), foreignDebit: '2000', exchangeRate: '27000' },
      { account: acc('4111'), credit: '54000000' },
    ]);
    await je('2026-03-01', 'VAY-EUR', [
      { account: acc('1121-02'), debit: '137500000' },
      { account: acc('3411-07'), foreignCredit: '5000', exchangeRate: '27500' },
    ]);
    const si = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date: '2026-11-10',
      receivableAccount: acc('131'),
      exchangeRate: '25000',
      items: [
        { item: 'Export Service', quantity: 1, rate: '1000.00', tax: null },
      ],
    });
    const pi = await write('create_draft_purchase_invoice', {
      party: 'Pacific Parts Inc',
      date: '2026-11-20',
      payableAccount: acc('331'),
      exchangeRate: '25300',
      items: [
        { item: 'Export Service', quantity: 1, rate: '500.00', tax: null },
      ],
    });
    await post([
      { schemaName: 'SalesInvoice', name: si.name },
      { schemaName: 'PurchaseInvoice', name: pi.name },
    ]);
    const out = await revalue({
      date: '2026-12-31',
      invoices: true,
      rates: [
        { currency: 'EUR', rate: '27750' },
        { currency: 'USD', receivable: '25400', payable: '25600' },
      ],
    });
    t.deepEqual(
      (out.lines as Any[])
        .map((l) => [l.invoice?.name ?? l.account, l.difference])
        .sort(),
      [
        [acc('1122-07'), '1500000'],
        [acc('3411-07'), '-1250000'],
        [pi.name, '-150000'],
        [si.name, '400000'],
      ].sort(),
      'EUR bank +1,500,000; EUR loan −1,250,000; receivable +400,000; payable −150,000'
    );
    t.equal(out.net, '500000', 'a net gain of 500,000');
  });

  test('Vietnam 2026: receivables and payables at what was invoiced, borrowings at what was received, the differences added back', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: rows(line(cf, 'operating', 'unrealisedExchange')),
        onCash: line(cf, 'operating', 'unrealisedExchangeOnCash')?.total,
        receivables: rows(line(cf, 'operating', 'receivables')),
        payables: rows(line(cf, 'operating', 'payables')),
        operating: cf.operating.total.total,
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
        closingCash: cf.closingCash.total,
      },
      {
        netProfit: '12850000.00',
        unrealisedExchange: [
          [acc('131'), '-400000.00'],
          [acc('331'), '150000.00'],
          [acc('3411-07'), '1250000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        onCash: '-1500000.00',
        receivables: [[acc('131'), '-25000000.00']],
        payables: [[acc('331'), '12650000.00']],
        operating: '0.00',
        borrowings: [[acc('3411-07'), '137500000.00']],
        exchangeEffect: '1500000.00',
        netChange: '693000000.00',
        closingCash: '693000000.00',
      },
      'profit 12,850,000 (sale − purchase + 500,000 net gain); the receivable’s gain out, the payable’s and the loan’s losses back; nothing collected or paid, so operating 0; 137,500,000 borrowed; 4131 nets to zero'
    );
    await tieOut(t, cf, 'VN 2026 yearly');
    for (const periodicity of ['quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `VN 2026 ${periodicity}`
      );
  });

  test('Vietnam: an account classified on unrealisedExchange itself shows on it once, with its revaluation', async (t) => {
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: acc('3411-07'),
      section: 'operating',
      line: 'unrealisedExchange',
    });
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      [
        rows(line(cf, 'operating', 'unrealisedExchange')),
        line(cf, 'financing', 'borrowings'),
      ],
      [
        [
          [acc('131'), '-400000.00'],
          [acc('331'), '150000.00'],
          [acc('3411-07'), '138750000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        null,
      ],
      'the loan once: the 137,500,000 received and its 1,250,000 loss on one row; no borrowings line'
    );
    await tieOut(t, cf, 'VN 2026, the loan on unrealisedExchange');
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: acc('3411-07'),
      clear: true,
    });
  });

  test('cleanup: Vietnam', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}
