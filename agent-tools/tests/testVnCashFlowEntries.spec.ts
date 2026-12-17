/**
 * Task vn10 piece 2 (#108, #110), beside testVnCashFlowCash: entries that
 * are harder to place on B03's lines 21 to 36. Both circulars, one case a
 * month, in millions; made-up names and figures (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { storedCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { cashLines } from '../forms/cashLines';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-entries-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lines = Record<string, number>;
const M = 1e6;
const MACHINES = 'NCC Máy Mẫu';
const OTHER = 'NCC Máy Khác Mẫu';
const BUYER = 'Khách Mẫu';
const OWNER = 'Chủ Vốn Mẫu';
const THIRD = 'NCC Ba Mẫu';
const SECOND = 'Chủ Vốn Hai Mẫu';
const ABROAD = 'NCC Nước Ngoài Mẫu';
const FOURTH = 'NCC Bốn Mẫu';
const FIFTH = 'NCC Năm Mẫu';
const SIXTH = 'NCC Sáu Mẫu';
const supplier = (k: number) => `NCC Thêm ${k}`;
const THIRD_OWNER = 'Chủ Vốn Ba Mẫu';
const ITEMS = ['Hàng mẫu', 'Hàng mẫu hai'];

for (const type of ['tt133', 'tt99'] as const) {
  const t99 = type === 'tt99';
  const capital = t99 ? '41111' : '4111';
  const dividends = t99 ? '332' : '3388';
  const asset = t99 ? '211' : '2111';
  const [receivables, stock, payables, profit] = t99
    ? ['09', '10', '11', '36']
    : ['10', '11', '12', '35'];
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `vn-entries-${++seq}`,
      agentId: 'cash-agent',
      reason: 'cash flow entries test',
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
  const je = async (date: string, lines: Line[], entryType?: string) => {
    const d = await write('create_draft_journal_entry', {
      date,
      ...(entryType ? { entryType } : {}),
      lines: lines.map(([account, m, more]) => ({
        account,
        [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * M),
        ...more,
      })),
    });
    await post('JournalEntry', d.name);
    return d.name as string;
  };
  const tax = 'Không thuế mẫu';
  const named = async (accountNumber: string) => {
    const [a] = await fyo.db.getAll('Account', {
      fields: ['name'],
      filters: { accountNumber },
    });
    return String(a.name);
  };
  /** A bill, a line per [account, millions]. */
  const bill = async (
    date: string,
    party: string,
    lines: [string, number][],
    more: Record<string, unknown> = {}
  ) => {
    const d = await write('create_draft_purchase_invoice', {
      party,
      date,
      items: lines.map(([, m], k) => ({
        item: ITEMS[k],
        quantity: 1,
        rate: String(m * (more.exchangeRate ? 1 : M)),
        tax,
      })),
      // A party that is also a customer has no payable account of its own.
      payableAccount: await named('331'),
      ...more,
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
  const form = async (fromDate: string, toDate: string) =>
    read('get_statutory_form', {
      form: t99 ? 'VN-B03-DN' : 'VN-B03-DNN',
      fromDate,
      toDate,
    });
  const linesOf = (out: Any): Lines =>
    Object.fromEntries(
      out.lines
        .filter(
          (l: Any) =>
            l.source.kind !== 'formula' &&
            !l.checkOnly &&
            !['60', '61'].includes(l.code) &&
            Number(l.amounts.current)
        )
        .map((l: Any) => [l.code, Number(l.amounts.current) / M])
    );
  const named_ = (out: Any) =>
    (out.warnings as Any[])
      .filter((w) => w.column === 'current')
      .map((w) => [w.code, w.entries.map((e: Any) => e.referenceName)]);
  const month = (year: number, m: number) => {
    const p = String(m).padStart(2, '0');
    const end = new Date(Date.UTC(year, m, 0)).getUTCDate();
    return form(`${year}-${p}-01`, `${year}-${p}-${end}`);
  };
  /**
   * The PDF and the CSV say what the form says: a line per notice, with its
   * column and every entry, and nothing of the kind without one.
   */
  const onPaper = async (t: test.Test, out: Any): Promise<string[]> => {
    const { fromDate, toDate } = out.columns[0];
    const input = { form: out.form.id, fromDate, toDate };
    const said = (lines: string[]) =>
      lines.filter((l) => l.includes('Cần kiểm tra / To check'));
    const { checks } = (await read('print_statutory_form', input)).model;
    const pdf = said(checks);
    const { csv } = await read('get_statutory_form', {
      ...input,
      format: 'csv',
    });
    t.equal(
      checks.length,
      pdf.length + out.checks.length,
      'PDF: no other line'
    );
    t.equal(said(csv.split('\n')).length, pdf.length, 'CSV: the same notices');
    t.equal(pdf.length, out.warnings.length, 'PDF: a line per notice');
    out.warnings.forEach((w: Any, i: number) => {
      const column = out.columns.find((c: Any) => c.key === w.column);
      t.ok(
        pdf[i].startsWith(`Cần kiểm tra / To check, ${column.label.local}: `),
        'its column'
      );
      for (const e of w.entries)
        for (const name of [e.referenceName, e.bill?.referenceName])
          if (name) t.ok(pdf[i].includes(name) && csv.includes(name), name);
    });
    return pdf;
  };
  const made: Record<string, string> = {};
  /** 2028's form before 2029's bills. */
  let unbilled: Any;
  /** 2030's and 2031's, before the next year's entries. */
  const filed: Record<number, Any> = {};
  let closed = 0;

  test(`${type} entries: setup`, async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Bút Toán Mẫu',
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
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    for (const name of [MACHINES, OTHER, OWNER, SECOND])
      await write('create_party', { name, role: 'Both' });
    await write('create_party', { name: BUYER, role: 'Customer' });
    for (const name of ITEMS)
      await write('create_item', {
        name,
        for: 'Purchases',
        itemType: 'Service',
        incomeAccount: await named('5111'),
        expenseAccount: await named(t99 ? '6427' : '6422'),
        tax,
      });
    for (const k of [9, 10])
      await write('create_party', { name: supplier(k), role: 'Supplier' });
    // What the books open with: in no month's lines, nor the year's. Two
    // suppliers had been paid in advance (billed in 2029).
    await je(
      '2026-01-01',
      [
        ['1111', 50],
        [asset, 200],
        ['331', 7, { party: supplier(9) }],
        ['331', 6, { party: supplier(10) }],
        ['3411', -80],
        [capital, -183],
      ],
      'Opening Entry'
    );
    await je('2026-01-02', [
      ['1111', 1000],
      [capital, -1000],
    ]);
    await je('2026-01-05', [
      ['1111', 300],
      ['3411', -300],
    ]);
    for (const party of [BUYER, MACHINES, OWNER])
      await je('2026-01-06', [
        ['131', 100, { party }],
        ['5111', -100],
      ]);
    // Feb: a customer pays the lender for the company.
    await je('2026-02-10', [
      ['3411', 40],
      ['131', -40, { party: BUYER }],
    ]);
    // Mar: a machine's bill set against what its supplier owes.
    const march = await bill('2026-03-01', MACHINES, [[asset, 25]]);
    await je('2026-03-20', [
      ['331', 25, settles(MACHINES, march)],
      ['131', -25, { party: MACHINES }],
    ]);
    // Apr: profit set against what the owner owes as a customer.
    await je('2026-04-05', [
      ['4212', 12],
      [dividends, -12, { party: OWNER }],
    ]);
    await je('2026-04-20', [
      [dividends, 12, { party: OWNER }],
      ['131', -12, { party: OWNER }],
    ]);
    // May: one bill, machine 60 and goods 30; Jun and Jul: paid 45 and 45.
    const may = await bill('2026-05-05', MACHINES, [
      [asset, 60],
      ['1561', 30],
    ]);
    for (const date of ['2026-06-10', '2026-07-10'])
      await je(date, [
        ['331', 45, settles(MACHINES, may)],
        ['1111', -45],
      ]);
    // Aug: a loan and a supplier's debt turned into capital, interest added
    // to a loan: none of it is cash.
    const aug = await bill('2026-08-01', OTHER, [[asset, 18]]);
    await je('2026-08-10', [
      ['3411', 50],
      [capital, -50],
    ]);
    await je('2026-08-11', [
      ['331', 18, settles(OTHER, aug)],
      [capital, -18],
    ]);
    await je('2026-08-12', [
      ['635', 7],
      ['3411', -7],
    ]);
    // Sep: a machine's bill paid with no link to it.
    await bill('2026-09-01', OTHER, [[asset, 33]]);
    made.unlinked = await je('2026-09-10', [
      ['331', 33, { party: OTHER }],
      ['1111', -33],
    ]);
    // Oct: materials from stock used on a building.
    await je('2026-10-01', [
      ['152', 9],
      ['1111', -9],
    ]);
    made.materials = await je('2026-10-10', [
      ['2412', 9],
      ['152', -9],
    ]);
    // Nov: a machine for 70, 20 paid at once and the rest owed, with 5 of
    // repairs in the same entry: the machine takes the cash.
    made.mixed = await je('2026-11-10', [
      [asset, 70],
      [t99 ? '6427' : '6422', 5],
      ['331', -55, { party: OTHER }],
      ['1111', -20],
    ]);
    // Dec: profit declared, paid the next year, 3 more than declared.
    await je('2026-12-20', [
      ['4212', 10],
      [dividends, -10, { party: OWNER }],
    ]);
    // The year closed by hand, in TT133's three entries.
    await je('2026-12-31', [
      ['5111', 300],
      ['911', -300],
    ]);
    await je('2026-12-31', [
      ['911', 12],
      ['635', -7],
      [t99 ? '6427' : '6422', -5],
    ]);
    await je('2026-12-31', [
      ['911', 288],
      ['4212', -288],
    ]);
    await je('2027-01-20', [
      [dividends, 13, { party: OWNER }],
      ['1111', -13],
    ]);
    // Feb 2027: a Payment document, not a journal entry, pays a machine.
    for (const name of [
      THIRD,
      ABROAD,
      FOURTH,
      FIFTH,
      SIXTH,
      THIRD_OWNER,
      ...[1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14].map(supplier),
    ])
      await write('create_party', {
        name,
        role: 'Supplier',
        ...(name === ABROAD ? { currency: 'USD' } : {}),
      });
    const pay = async (
      date: string,
      invoice: string,
      amount: number,
      more: Record<string, unknown> = {}
    ) => {
      const d = await write('create_draft_payment', {
        invoiceType: 'PurchaseInvoice',
        invoice,
        amount: String(amount),
        date,
        cashAccount: await named('1111'),
        paymentMethod: 'Cash',
        ...more,
      });
      // A foreign-currency invoice is paid by a journal entry.
      const doc = d.payment ?? d.journalEntry;
      await post(d.payment ? 'Payment' : 'JournalEntry', doc.name);
      return doc.name as string;
    };
    const feb = await bill('2027-02-01', THIRD, [[asset, 8]]);
    await pay('2027-02-10', feb, 8 * M);
    // Mar 2027: a machine billed in dollars, 1,000 at 25,000, paid at 26,000.
    const usd = await bill('2027-03-01', ABROAD, [[asset, 1000]], {
      exchangeRate: '25000',
    });
    made.foreign = await pay('2027-03-10', usd, 1000, {
      exchangeRate: '26000',
    });
    // Apr 2027: a machine returned after it was paid, and refunded.
    const apr = await bill('2027-04-01', FOURTH, [[asset, 14]]);
    await pay('2027-04-02', apr, 14 * M);
    const back = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: apr,
      date: '2027-04-05',
      returnReason: 'Máy lỗi',
      lines: [{ item: ITEMS[0], quantity: 1 }],
    });
    await post('PurchaseInvoice', back.name);
    made.refund = await je('2027-05-10', [
      ['1111', 14],
      ['331', -14, { party: FOURTH }],
    ]);
    // Jun 2027: the same, refunded by a Payment on the credit note (the
    // app's; the tools can't pay a return yet).
    const jun = await bill('2027-06-01', FOURTH, [[asset, 16]]);
    await pay('2027-06-02', jun, 16 * M);
    const again = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: jun,
      date: '2027-06-05',
      returnReason: 'Máy lỗi',
      lines: [{ item: ITEMS[0], quantity: 1 }],
    });
    await post('PurchaseInvoice', again.name);
    const note = (await fyo.doc.getDoc('PurchaseInvoice', again.name)) as Any;
    const refund = note.getPayment();
    await refund.set('date', '2027-07-10');
    await refund.set('paymentMethod', 'Cash');
    await refund.sync();
    await post('Payment', refund.name);
    // Aug 2027: a finance lease: taking on the debt itself (1.7), no cash.
    await je('2027-08-10', [
      [t99 ? '212' : '2112', 21],
      ['3412', -21],
    ]);
    // Sep 2027: two owners' profit, 10 each; one is paid 14, the other 5.
    for (const party of [OWNER, SECOND])
      await je('2027-09-01', [
        ['4212', 10],
        [dividends, -10, { party }],
      ]);
    for (const [party, m] of [
      [OWNER, 14],
      [SECOND, 5],
    ] as [string, number][])
      await je('2027-09-20', [
        [dividends, m, { party }],
        ['1111', -m],
      ]);
    // Oct and Nov 2027: a machine bought for 24, then sold for 20.
    await je('2027-10-01', [
      [asset, 24],
      ['1111', -24],
    ]);
    await write('create_fixed_asset', {
      code: 'MAY-01',
      name: 'Máy bán lại mẫu',
      assetAccount: await named(asset),
      accumulatedDepreciationAccount: await named('2141'),
      depreciationExpenseAccount: await named(t99 ? '6424' : '6422'),
      cost: String(24 * M),
      usefulLifeMonths: 24,
      inServiceDate: '2027-10-01',
    });
    const worn = await write('create_draft_depreciation', { month: '2027-10' });
    await post('JournalEntry', worn.journalEntry.name);
    const sold = await write('create_draft_asset_disposal', {
      asset: 'MAY-01',
      date: '2027-11-15',
      proceeds: String(20 * M),
      proceedsAccount: await named('1111'),
      gainAccount: await named('711'),
      lossAccount: await named('811'),
    });
    await post('JournalEntry', sold.journalEntry.name);
    // Dec 2027: a loan revalued, up 3.
    // (The tools draft one only from foreign balances.)
    const up = await write('create_draft_journal_entry', {
      date: '2027-12-31',
      lines: [
        { account: '635', debit: String(3 * M) },
        { account: '3411', credit: String(3 * M) },
      ],
    });
    const upDoc = (await fyo.doc.getDoc('JournalEntry', up.name)) as Any;
    await upDoc.set('entryType', 'Exchange Rate Revaluation');
    await upDoc.sync();
    await post('JournalEntry', up.name);
    // Jan and Feb 2028: a machine 20 and goods 10 on one bill, the goods
    // credited before the rest is paid: all of the payment is the machine's.
    const jan = await bill('2028-01-05', THIRD, [
      [asset, 20],
      ['1561', 10],
    ]);
    const credited = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: jan,
      date: '2028-01-10',
      returnReason: 'Hàng lỗi',
      lines: [{ item: ITEMS[1], quantity: 1 }],
    });
    await post('PurchaseInvoice', credited.name);
    await je('2028-02-10', [
      ['331', 20, settles(THIRD, jan)],
      ['1111', -20],
    ]);
    // Mar 2028 (verifier v1 S2 a): a deposit, the bill, then the deposit
    // set against it and the rest paid.
    await je('2028-03-01', [
      ['331', 30, { party: FIFTH }],
      ['1111', -30],
    ]);
    const march28 = await bill('2028-03-10', FIFTH, [[asset, 100]]);
    await je('2028-03-15', [
      ['331', 30, settles(FIFTH, march28)],
      ['331', -30, { party: FIFTH }],
    ]);
    await je('2028-03-20', [
      ['331', 70, settles(FIFTH, march28)],
      ['1111', -70],
    ]);
    // Apr (b): a machine on credit by journal entry, paid; then the same
    // supplier paid for something else.
    await je('2028-04-01', [
      [asset, 50],
      ['331', -50, { party: SIXTH }],
    ]);
    await je('2028-04-10', [
      ['331', 50, { party: SIXTH }],
      ['1111', -50],
    ]);
    await bill('2028-04-11', SIXTH, [['1561', 6]]);
    await je('2028-04-20', [
      ['331', 6, { party: SIXTH }],
      ['1111', -6],
    ]);
    // May (c): a machine bought with a staff advance.
    await je('2028-05-01', [
      ['141', 12, { party: SIXTH }],
      ['1111', -12],
    ]);
    await je('2028-05-10', [
      [asset, 12],
      ['141', -12, { party: SIXTH }],
    ]);
    // Jun (verifier v1 S3): profit of 20 turned into capital; 20 paid to
    // that owner afterwards isn't profit.
    await je('2028-06-01', [
      ['4212', 20],
      [dividends, -20, { party: THIRD_OWNER }],
    ]);
    await je('2028-06-10', [
      [dividends, 20, { party: THIRD_OWNER }],
      [capital, -20],
    ]);
    await je('2028-06-20', [
      ['3388', 20, { party: THIRD_OWNER }],
      ['1111', -20],
    ]);
    // Jul: import duty on a machine, owed to the customs office.
    made.duty = await je('2028-07-10', [
      [asset, 7],
      ['3333', -7],
    ]);
    // Aug: an advance with no bill at all.
    made.open = await je('2028-08-10', [
      ['331', 3, { party: supplier(1) }],
      ['1111', -3],
    ]);
    // Sep: a bill of 10 paid 9, tax of 1 withheld. Oct: 9, a discount of 1.
    for (const [k, month, other] of [
      [2, '09', '3335'],
      [3, '10', '515'],
    ] as [number, string, string][]) {
      const b = await bill(`2028-${month}-01`, supplier(k), [[asset, 10]]);
      made[`partly${k}`] = await je(`2028-${month}-10`, [
        ['331', 10, settles(supplier(k), b)],
        ['1111', -9],
        [other, -1],
      ]);
    }
    // Nov: a machine and goods owed to one supplier, by journal entry and on
    // a bill; 15 paid, linked to neither.
    await je('2028-11-01', [
      [asset, 10],
      ['331', -10, { party: supplier(4) }],
    ]);
    await bill('2028-11-02', supplier(4), [['1561', 20]]);
    made.either = await je('2028-11-10', [
      ['331', 15, { party: supplier(4) }],
      ['1111', -15],
    ]);
    // Dec 2028 and Jan 2029: deposits for a machine (40) and to a building
    // contractor (25) in one year, their bills and the rest in the next.
    for (const [k, m] of [
      [5, 40],
      [6, 25],
    ])
      made[`advance${k}`] = await je('2028-12-10', [
        ['331', m, { party: supplier(k) }],
        ['1111', -m],
      ]);
    unbilled = await form('2028-01-01', '2028-12-31');
    for (const [k, m, account, total] of [
      [5, 40, asset, 90],
      [6, 25, '2412', 60],
    ] as [number, number, string, number][]) {
      const b = await bill('2029-01-10', supplier(k), [[account, total]]);
      made[`billed${k}`] = b;
      await je('2029-01-15', [
        ['331', total, settles(supplier(k), b)],
        ['331', -m, { party: supplier(k) }],
        ['1111', m - total],
      ]);
    }
    // Feb 2029: a contractor and a machine's supplier paid in advance. Mar:
    // their bills, which nobody set the advances against.
    for (const [k, m] of [
      [7, 5],
      [8, 4],
    ])
      made[`advance${k}`] = await je('2029-02-10', [
        ['331', m, { party: supplier(k) }],
        ['1111', -m],
      ]);
    // Apr and May: the bills of the suppliers paid before the books.
    for (const [k, date, account, total] of [
      [7, '2029-03-10', '2412', 5],
      [8, '2029-03-10', asset, 4],
      [9, '2029-04-10', asset, 7],
      [10, '2029-05-10', '2412', 6],
    ] as [number, string, string, number][])
      made[`billed${k}`] = await bill(date, supplier(k), [[account, total]]);
    // 2030: two suppliers owed for a machine and for goods, paid the goods'
    // amount, linked to nothing; a third paid in advance.
    for (const [k, machine, goods] of [
      [11, 70, 30],
      [12, 20, 10],
    ]) {
      made[`machine${k}`] = await bill('2030-06-01', supplier(k), [
        [asset, machine],
      ]);
      await bill('2030-06-01', supplier(k), [['1561', goods]]);
      made[`unlinked${k}`] = await je('2030-07-10', [
        ['331', goods, { party: supplier(k) }],
        ['1111', -goods],
      ]);
    }
    await je('2030-12-10', [
      ['331', 20, { party: supplier(13) }],
      ['1111', -20],
    ]);
    filed[2030] = await form('2030-01-01', '2030-12-31');
    // 2031: the first machine paid, linked; the second given back, unpaid;
    // the third supplier's machine and goods billed.
    made.paid11 = await je('2031-02-10', [
      ['331', 70, settles(supplier(11), made.machine11)],
      ['1111', -70],
    ]);
    const returned = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: made.machine12,
      date: '2031-03-10',
      returnReason: 'Máy lỗi',
      lines: [{ item: ITEMS[0], quantity: 1 }],
    });
    await post('PurchaseInvoice', returned.name);
    made.returned12 = returned.name;
    made.machine13 = await bill('2031-05-10', supplier(13), [[asset, 50]]);
    await bill('2031-05-10', supplier(13), [['1561', 20]]);
    filed[2031] = await form('2031-01-01', '2031-12-31');
    // 2032: that machine paid in full, linked.
    made.paid13 = await je('2032-02-10', [
      ['331', 50, settles(supplier(13), made.machine13)],
      ['1111', -50],
    ]);
    // A contractor paid in stages. 2033: stage 1 billed 70, 30 paid with no
    // link, and the year closed. 2034: the 70 paid, linked, so the 30 is an
    // advance from then. 2035: stage 2 billed 30.
    made.stage1 = await bill('2033-06-01', supplier(14), [['2412', 70]]);
    made.unlinked14 = await je('2033-08-10', [
      ['331', 30, { party: supplier(14) }],
      ['1111', -30],
    ]);
    // Something for the close to close.
    await je('2033-09-10', [
      ['1111', 5],
      ['5111', -5],
    ]);
    filed[2033] = await form('2033-01-01', '2033-12-31');
    const close = await write('create_draft_closing_entries', {
      toDate: '2033-12-31',
    });
    for (const d of close.drafts) await post(d.schemaName, d.name);
    closed = close.drafts.length;
    made.paid14 = await je('2034-03-10', [
      ['331', 70, settles(supplier(14), made.stage1)],
      ['1111', -70],
    ]);
    filed[2034] = await form('2034-01-01', '2034-12-31');
    made.stage2 = await bill('2035-03-10', supplier(14), [['2412', 30]]);
  });

  const LATER: [number, string, Lines, () => [string, string[]][]][] = [
    [2, 'a Payment document for a machine', { '21': -8 }, () => none],
    [
      3,
      'a foreign-currency bill paid: on 21 at its own rate, and named',
      { '01': -1, '21': -25 },
      () => [['CASH_LINES_foreignInvoice', [made.foreign]]],
    ],
    [
      5,
      "a returned machine's refund, not linked: off 21, and named",
      { '21': 14 },
      () => [['CASH_LINES_refund', [made.refund]]],
    ],
    [
      7,
      'a refund paid on the credit note itself: off 21',
      { '21': 16 },
      () => none,
    ],
    [8, 'a machine on a finance lease: no line', {}, () => none],
    [
      9,
      "two owners' profit: each up to what was declared for them",
      t99 ? { '36': -19 } : { '35': -15, [payables]: -4 },
      () => none,
    ],
    [
      12,
      'a loan revalued: an unrealised difference, no borrowing',
      { '01': -3, [t99 ? '04' : '05']: 3 },
      () => none,
    ],
  ];
  const none: [string, string[]][] = [];
  const CASES: [number, string, Lines, () => [string, string[]][]][] = [
    [
      1,
      'the first month: nothing of what the books opened with',
      { '01': 300, [receivables]: -300, '31': 1000, '33': 300 },
      () => none,
    ],
    [
      2,
      "a customer's debt against a loan: both sides (1.11)",
      { '34': -40, [receivables]: 40 },
      () => none,
    ],
    [
      3,
      "a machine's bill against its supplier's debt: both sides",
      { '21': -25, [receivables]: 25 },
      () => none,
    ],
    [
      4,
      "profit against an owner's debt: both sides",
      { [profit]: -12, [receivables]: 12 },
      () => none,
    ],
    [
      5,
      'a machine and goods on one bill: the goods only',
      { [stock]: -30, [payables]: 30 },
      () => none,
    ],
    [
      6,
      "half of it paid: the machine's two thirds on 21",
      { '21': -30, [payables]: -15 },
      () => none,
    ],
    [
      7,
      'the rest paid: what is left of each',
      { '21': -30, [payables]: -15 },
      () => none,
    ],
    [
      8,
      'debts turned into capital and interest added to a loan: no cash',
      { '01': -7, [t99 ? '07' : '08']: 7 },
      () => none,
    ],
    [
      9,
      'a payment linked to nothing: on 21 as if for the machine, and named',
      { '21': -33 },
      () => [['CASH_LINES_unlinkedPayment', [made.unlinked]]],
    ],
    [
      10,
      'materials used on a building: on 21 as they were, and named',
      { '21': -9 },
      () => [['CASH_LINES_materials', [made.materials]]],
    ],
    [
      11,
      'a machine part paid: 21 takes the cash',
      { '01': -5, '21': -20, [payables]: 5 },
      () => none,
    ],
    [12, 'profit declared and the year closed: no line', {}, () => none],
  ];
  const NEXT: typeof LATER = [
    [
      2,
      'what is left of a bill after a credit note: the machine only',
      { '21': -20 },
      () => none,
    ],
    [
      3,
      'a deposit, its bill, the deposit set against it and the rest paid',
      { '21': -100 },
      () => none,
    ],
    [
      4,
      'a machine on credit by journal entry, paid; then goods: each where it belongs',
      { [stock]: -6, '21': -50 },
      () => none,
    ],
    [5, 'a machine bought with a staff advance', { '21': -12 }, () => none],
    [
      6,
      'profit turned into capital, then the owner paid for something else',
      { [payables]: -20 },
      () => none,
    ],
    [
      7,
      'import duty on a machine: on 21 as before, and named',
      { '21': -7, [payables]: 7 },
      () => [['CASH_LINES_assetOtherAccount', [made.duty]]],
    ],
    [
      8,
      'an advance with no bill: in payables, and named',
      { [payables]: -3 },
      () => [['CASH_LINES_openAdvance', [made.open]]],
    ],
    [
      9,
      "a machine's bill paid less tax withheld: all on 21, and named",
      { '21': -10, [payables]: 1 },
      () => [['CASH_LINES_partlyCash', [made.partly2]]],
    ],
    [
      10,
      "a machine's bill paid less a discount: the cash only",
      { '01': 1, '21': -9, [payables]: -1 },
      () => none,
    ],
    [
      11,
      'a machine and goods owed, part paid: the machine first, and named',
      { [stock]: -20, '21': -10, [payables]: 15 },
      () => [['CASH_LINES_assetByJournal', [made.either]]],
    ],
    [
      12,
      "deposits billed the next year: the contractor's on 21, the machine's in payables",
      { '21': -25, [payables]: -40 },
      () => [['CASH_LINES_advanceBilledLater', [made.advance6]]],
    ],
  ];
  const LAST: typeof LATER = [
    [
      1,
      "their bills and the rest: the machine's deposit on 21 now, and named",
      { '21': -125, [payables]: 40 },
      () => [['CASH_LINES_paidInAdvance', [made.billed5]]],
    ],
    [
      2,
      "two advances, not set against their bills: the contractor's on 21 already",
      { '21': -5, [payables]: -4 },
      () => [['CASH_LINES_advanceBilledLater', [made.advance7]]],
    ],
    [
      3,
      "their bills: the machine's advance on 21 now, and named",
      { '21': -4, [payables]: 4 },
      () => [['CASH_LINES_paidInAdvance', [made.billed8]]],
    ],
    [
      4,
      'a machine paid for before the books: on 21 with its bill, and named',
      { '21': -7, [payables]: 7 },
      () => [['CASH_LINES_paidInAdvance', [made.billed9]]],
    ],
    [5, 'a contractor paid before the books: in no period', {}, () => none],
  ];
  for (const [year, m, what, lines, names] of [
    ...CASES.map((c) => [2026, ...c] as const),
    ...LATER.map((c) => [2027, ...c] as const),
    ...NEXT.map((c) => [2028, ...c] as const),
    ...LAST.map((c) => [2029, ...c] as const),
  ])
    test(`${type} entries ${year}-${m}: ${what}`, async (t) => {
      const out = await month(year, m);
      t.deepEqual(linesOf(out), lines, what);
      t.deepEqual(
        out.checks.filter((c: Any) => !c.ties),
        [],
        '50, 60 and 70 tie'
      );
      t.deepEqual(named_(out), names(), 'the entries named');
      await onPaper(t, out);
    });

  test(`${type} entries: an advance billed the next year: both years side by side`, async (t) => {
    const first = await form('2028-01-01', '2028-12-31');
    const second = await form('2029-01-01', '2029-12-31');
    const column = (out: Any, key: string) =>
      Object.fromEntries(
        out.lines.map((l: Any) => [l.code, Number(l.amounts[key]) / M])
      );
    const [before, after] = [unbilled, first].map((f) => column(f, 'current'));
    const changed = Object.keys(after)
      .filter((c) => after[c] !== before[c])
      .map((c) => [c, after[c] - before[c]]);
    t.deepEqual(
      Object.fromEntries(changed),
      // TT133's 09 is the sum of its 10 to 18.
      {
        [payables]: 25,
        ...(t99 ? {} : { '09': 25 }),
        '20': 25,
        '21': -25,
        '30': -25,
      },
      "the bill moves the contractor's 25 in 2028, and nothing else"
    );
    t.deepEqual(
      column(second, 'comparative'),
      after,
      "2029's last-year column is 2028's form"
    );
    // 2029's own: 125 in January, then 5, 4 and 7.
    t.equal(column(second, 'current')['21'], -141, "2029 hasn't the 25 again");
    for (const f of [unbilled, first, second])
      t.ok(
        f.checks.length && f.checks.every((c: Any) => c.ties),
        '50, 60 and 70 tie in each column'
      );
    const said = (out: Any, key: string, code: string) =>
      out.warnings
        .filter((w: Any) => w.column === key && w.code === `CASH_LINES_${code}`)
        .flatMap((w: Any) => w.entries);
    const notice = [
      {
        referenceType: 'JournalEntry',
        referenceName: made.advance6,
        date: '2028-12-10',
        bill: {
          referenceType: 'PurchaseInvoice',
          referenceName: made.billed6,
          date: '2029-01-10',
        },
        amount: '25000000',
      },
    ];
    t.deepEqual(
      said(first, 'current', 'advanceBilledLater'),
      notice,
      "2028's form names the advance, the bill and the amount"
    );
    t.deepEqual(
      said(second, 'comparative', 'advanceBilledLater'),
      notice,
      "so does 2029's last-year column"
    );
    const billed =
      'ứng trước cho nhà thầu xây dựng, ở mã số 21 theo hóa đơn ghi ngày sau kỳ này / an advance to a building contractor, on line 21 by a bill dated after this period';
    for (const [f, when] of [
      [first, 'Năm nay'],
      [second, 'Năm trước'],
    ] as const)
      t.ok(
        (await onPaper(t, f)).includes(
          `Cần kiểm tra / To check, ${when}: ${billed}: ${made.advance6}, hóa đơn / bill ${made.billed6} (25.000.000)`
        ),
        `${when}: on paper, with the bill and the amount`
      );
    t.deepEqual(
      said(second, 'current', 'advanceBilledLater'),
      [],
      "not 2029's own"
    );
    t.ok(
      said(unbilled, 'current', 'openAdvance').some(
        (e: Any) => e.referenceName === made.advance6
      ),
      'before the bill, the advance is named as one'
    );
  });

  test(`${type} entries: a later payment or credit note leaves a filed year as it was`, async (t) => {
    const column = (out: Any, key: string) =>
      Object.fromEntries(
        out.lines.map((l: Any) => [l.code, Number(l.amounts[key]) / M])
      );
    const corrected = (out: Any, key: string) =>
      out.warnings
        .filter(
          (w: Any) => w.column === key && w.code === 'CASH_LINES_correctedHere'
        )
        .flatMap((w: Any) => w.entries.map((e: Any) => e.referenceName));
    const of: Record<number, Any> = {};
    for (const year of [2030, 2031, 2032])
      of[year] = await form(`${year}-01-01`, `${year}-12-31`);
    for (const year of [2030, 2031]) {
      const was = column(filed[year], 'current');
      t.deepEqual(column(of[year], 'current'), was, `${year}: as filed`);
      t.deepEqual(
        of[year].warnings.filter((w: Any) => w.column === 'current'),
        filed[year].warnings
          .filter((w: Any) => w.column === 'current')
          .filter(
            // The advance has its bill by now.
            (w: Any) => w.code !== 'CASH_LINES_openAdvance'
          ),
        `${year}: the same notices, but for the advance billed since`
      );
      t.deepEqual(
        column(of[year + 1], 'comparative'),
        was,
        `${year + 1}'s last-year column: the same`
      );
    }
    // 2030: 30 and 10, guessed. 2031: 70 paid less 30 had, the 10 back, and
    // 20 of an advance. 2032: 50 paid less the 20 had.
    t.deepEqual(
      [2030, 2031, 2032].map((y) => column(of[y], 'current')['21']),
      [-40, -50, -30],
      'line 21: -120 over the years, the 70 and the 50 paid for machines'
    );
    t.deepEqual(
      [2030, 2031, 2032].map((y) => corrected(of[y], 'current')),
      [[], [made.paid11, made.returned12], [made.paid13]],
      'each correction named in the year it is in'
    );
    // July 2030 to June 2031 has the payments and what corrects them.
    const both = await form('2030-07-01', '2031-06-30');
    t.deepEqual(
      [column(both, 'current')['21'], corrected(both, 'current')],
      [-90, []],
      'in one form with both, line 21 is right and nothing is named'
    );
    for (const y of [2030, 2031, 2032])
      t.ok(
        of[y].checks.length && of[y].checks.every((c: Any) => c.ties),
        `${y}: 50, 60 and 70 tie`
      );
  });

  test(`${type} entries: a contractor paid in stages, with the first year closed`, async (t) => {
    const line = (out: Any, code: string, key = 'current') =>
      Number(out.lines.find((l: Any) => l.code === code).amounts[key]) / M;
    const said = (out: Any, key = 'current') =>
      out.warnings
        .filter((w: Any) => w.column === key)
        .flatMap((w: Any) =>
          w.entries.map((e: Any) => [
            w.code.replace('CASH_LINES_', ''),
            e.referenceName,
            ...(e.bill ? [e.bill.referenceName, Number(e.amount) / M] : []),
          ])
        );
    t.ok(closed > 0, `2033 closed: ${closed} entries`);
    const of: Record<number, Any> = {};
    for (const y of [2033, 2034, 2035])
      of[y] = await form(`${y}-01-01`, `${y}-12-31`);
    t.deepEqual(
      [
        [filed[2033], of[2033]].map((f) => line(f, '21')),
        [filed[2034], of[2034]].map((f) => line(f, '21')),
        line(of[2035], '21'),
      ],
      [[-30, -30], [-40, -70], 0],
      'the 30 stays in 2033; stage 2 takes it to 21 in 2034, where it came off'
    );
    t.deepEqual(
      of[2033].lines.map((l: Any) => [l.code, l.amounts.current]),
      filed[2033].lines.map((l: Any) => [l.code, l.amounts.current]),
      "2033: every line as filed, whatever came after and the year's close"
    );
    t.deepEqual(
      [2033, 2034].map((y) => line(of[y + 1], '21', 'comparative')),
      [-30, -70],
      "each next year's last-year column is that year's form"
    );
    t.deepEqual(
      said(of[2033]),
      [['unlinkedPayment', made.unlinked14]],
      '2033 never names the 30 as an advance: it is on 21'
    );
    t.deepEqual(
      said(filed[2034]),
      [
        ['correctedHere', made.paid14],
        ['advanceFreed', made.paid14],
      ],
      'before stage 2 is billed, 2034 says the 30 is an advance from here'
    );
    const later = ['advanceBilledLater', made.paid14, made.stage2, 30];
    t.deepEqual(
      [said(of[2034]).sort(), said(of[2035], 'comparative').sort()],
      [
        [later, ['correctedHere', made.paid14]],
        [later, ['correctedHere', made.paid14]],
      ],
      'and after it, the bill and the amount, in 2035 too'
    );
    t.deepEqual(said(of[2035]), [], "2035's own: nothing");
    for (const y of [2033, 2034, 2035])
      t.ok(
        of[y].checks.length && of[y].checks.every((c: Any) => c.ties),
        `${y}: 50, 60 and 70 tie`
      );
  });

  test(`${type} entries: each month and year is the same with only what was known by its last day`, async (t) => {
    const numbers = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'accountNumber'],
        })) as { name: string; accountNumber: string | null }[]
      ).map((a) => [a.name, a.accountNumber])
    );
    const codeOf = (a: string) => numbers.get(a) ?? null;
    const classified = new Set(['211', '212', '213', '217', '241']);
    const work = await named('2412');
    /** Read with the ledger as it was at the end of a day. */
    const asOf = async <T>(day: string, run: () => Promise<T>) => {
      const all = fyo.db.getAllRaw.bind(fyo.db);
      let later = 0;
      fyo.db.getAllRaw = (async (schema: string, options: Any) => {
        const rows = (await all(schema, options)) as Any[];
        if (schema !== 'AccountingLedgerEntry') return rows;
        const known = rows.filter((r) => storedCalendarDate(r.date)! <= day);
        later += rows.length - known.length;
        return known;
      }) as typeof fyo.db.getAllRaw;
      try {
        return [await run(), later] as const;
      } finally {
        // The class's own again.
        delete (fyo.db as Any).getAllRaw;
      }
    };
    const spans: [string, string][] = [];
    for (let year = 2026; year <= 2035; year++) {
      spans.push([`${year}-01-01`, `${year}-12-31`]);
      for (let m = 1; m <= 12; m++) {
        const p = `${year}-${String(m).padStart(2, '0')}`;
        const end = new Date(Date.UTC(year, m, 0)).getUTCDate();
        spans.push([`${p}-01`, `${p}-${end}`]);
      }
    }
    let hidden = 0;
    const different: string[] = [];
    const advances: [string, string, number][] = [];
    for (const [fromDate, toDate] of spans) {
      const span = { fromDate, toDate };
      const cf = await read('get_cash_flow_statement', {
        ...span,
        periodicity: 'yearly',
      });
      const all = await cashLines(fyo, cf, span, codeOf);
      const [known, later] = await asOf(toDate, () =>
        cashLines(fyo, cf, span, codeOf)
      );
      hidden += later;
      // A contractor's advance, the one exception, is named with its amount.
      const named = all.unplaced.filter(
        (u) => u.reason === 'advanceBilledLater'
      );
      for (const u of named)
        advances.push([toDate, u.referenceName, Number(u.amount) / M]);
      const per = (
        l: { referenceName: string; account: string; amount: string }[]
      ) => {
        const out: Record<string, number> = {};
        for (const m of l) {
          const on21 = classified.has(codeOf(m.account)?.slice(0, 3) ?? '');
          const k = `${m.referenceName} ${on21 ? '21' : m.account}`;
          out[k] = (out[k] ?? 0) + Number(m.amount);
        }
        return Object.fromEntries(
          Object.entries(out)
            .filter(([, v]) => v)
            .sort()
        );
      };
      const without = per([
        ...all.moves,
        ...named.map((u) => ({
          referenceName: u.referenceName,
          account: work,
          amount: u.amount!,
        })),
      ]);
      if (JSON.stringify(without) !== JSON.stringify(per(known.moves)))
        different.push(`${fromDate} to ${toDate}`);
      if (
        !named.length &&
        JSON.stringify(all.body) !== JSON.stringify(known.body)
      )
        different.push(`${fromDate} to ${toDate}: the statement's lines`);
    }
    t.equal(spans.length, 130, 'ten years and their months');
    t.ok(hidden > 1000, 'the later rows were left out');
    t.deepEqual(different, [], 'none differs by anything else');
    t.deepEqual(
      advances,
      [
        ['2028-12-31', made.advance6, 25],
        ['2028-12-31', made.advance6, 25],
        ['2029-02-28', made.advance7, 5],
        ['2034-12-31', made.paid14, 30],
        ['2034-03-31', made.paid14, 30],
      ],
      'the advances: 2028 and its December, February 2029, 2034 and its March'
    );
  });

  test(`${type} entries: the mixed entry is in line 21's trace`, async (t) => {
    const out = await month(2026, 11);
    const l21 = out.lines.find((l: Any) => l.code === '21');
    const moved = l21.trace
      .filter((x: Any) => x.column === 'current')
      .flatMap((x: Any) => x.cashFlowTerms)
      .flatMap((x: Any) => x.moved ?? []);
    t.deepEqual(
      moved
        .filter((x: Any) => x.rule === 'assetTakesCashFirst')
        .map((x: Any) => [x.referenceName, Number(x.amount) / M]),
      [[made.mixed, -20]],
      'the entry, the rule and the amount'
    );
  });

  test(`${type} entries: an asset sold keeps the statement's lines`, async (t) => {
    const out = await month(2027, 11);
    const all = linesOf(out);
    const dates = {
      fromDate: '2027-11-01',
      toDate: '2027-11-30',
      periodicity: 'yearly',
    };
    const cf = await read('get_cash_flow_statement', dates);
    const of = (key: string) =>
      Number(
        cf.operating.adjustments.find((l: Any) => l.line === key)?.total
          .total ??
          cf.operating.adjustments.find((l: Any) => l.line === key)?.total
      ) / M;
    t.deepEqual(
      [all['21'], all['22']],
      [undefined, 20],
      'the proceeds on 22, nothing on 21'
    );
    t.deepEqual(
      t99 ? [all['02'], all['05']] : [all['03'], all['06']],
      [of('depreciation'), of('disposalGainLoss')],
      "its depreciation and its loss are the statement's"
    );
    t.deepEqual(
      out.checks.filter((c: Any) => !c.ties),
      [],
      '50, 60 and 70 tie'
    );
  });

  test(`${type} entries: last year's profit paid this year`, async (t) => {
    const out = await month(2027, 1);
    t.deepEqual(
      linesOf(out),
      t99 ? { '36': -13 } : { '35': -10, [payables]: -3 },
      t99
        ? '332 is profit only: all of it on 36'
        : 'what was declared on 35, the rest in payables'
    );
    t.deepEqual(
      out.checks.filter((c: Any) => !c.ties),
      [],
      '50, 60 and 70 tie'
    );
  });

  test(`${type} entries: the year, and the statement's own total`, async (t) => {
    const year = { fromDate: '2026-01-01', toDate: '2026-12-31' };
    const out = await form(year.fromDate, year.toDate);
    t.deepEqual(
      out.checks.filter((c: Any) => !c.ties),
      [],
      '50, 60 and 70 tie'
    );
    const cf = await read('get_cash_flow_statement', {
      ...year,
      periodicity: 'yearly',
    });
    t.equal(
      Number(out.lines.find((l: Any) => l.code === '50').amounts.current),
      Number(cf.netCashFromActivities.total),
      "50 is the cash flow statement's net cash"
    );
    const all = linesOf(out);
    t.deepEqual(
      ['01', t99 ? '07' : '08', '31', '33', '34', profit].map((c) => all[c]),
      [288, 7, 1000, 300, -40, -12],
      'profit before the close; capital and loans gross; the profit set against a debt'
    );
  });

  test(`${type} entries: cleanup`, async () => {
    await fyo.close();
  });
}
