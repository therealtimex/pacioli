/**
 * Bringing existing fixed assets and prepaid / deferred schedules in part-way
 * (lead core2-task r6): a company whose history was booked by hand, month by
 * month, before the register or the schedule existed. Nothing is posted for
 * the opening; the register and the schedules tie to the ledger from the
 * opening date; the next monthly draft continues from it.
 *
 * - Vietnam (TT133, VND): equipment on 2111 bought in January 2025,
 *   1,388,889 a month booked by hand to 2141 for 17 months (to 31 May 2026);
 *   brought in with 23,611,113 accumulated and 19 months left. A prepaid
 *   cost on 242 of 17,000,000 over 12 months from November 2025, 1,416,667 a
 *   month booked by hand for 7 months; brought in with 7,083,331 over 5
 *   months (rounding in the last). Refusals when the ledger does not hold
 *   what is brought in.
 * - the United States: equipment of 24,000 over 24 months, 3 months booked
 *   by hand, brought in on 31 March, depreciated in April and sold on 20 May
 *   at a loss (the disposal takes the opening off too, and shows in the cash
 *   flow); Deferred Revenue of 1,200 with 3 months booked by hand, brought
 *   in with 900 over 9 months.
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
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-openings-0123456';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'ob-agent', reason: 'opening test' };
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError) err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-${tool}-${++seq}`, ...who, ...input });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error(`${tool} was not refused`);
  };
  const post = async (name: string) => {
    const req = await write('request_approval', { schemaName: 'JournalEntry', name });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
      APPROVER_TOKEN
    );
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[]) => {
    const d = await write('create_draft_journal_entry', { date, lines });
    await post(d.name);
    return d.name as string;
  };
  const rowsOf = async (name: string) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[];
    const out: Record<string, string> = {};
    for (const r of rows) {
      const net = fyo.pesa(String(r.debit)).sub(fyo.pesa(String(r.credit)));
      out[r.account] = moneyToString(out[r.account] ? fyo.pesa(out[r.account]).add(net) : net);
    }
    return out;
  };
  return { read, write, refused, post, je, rowsOf };
}

/** Month ends from `from` (YYYY-MM) for `n` months. */
function monthEnds(from: string, n: number): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    out.push(`${y}-${String(m).padStart(2, '0')}-${last}`);
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** A cash flow line by key, anywhere in a section. */
const cfLine = (o: Any, line: string): Any => {
  if (!o || typeof o !== 'object') return null;
  if (o.line === line) return o;
  for (const v of Object.values(o)) {
    const f = cfLine(v, line);
    if (f) return f;
  }
  return null;
};

/* ================================================================== */
/* Vietnam                                                             */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, post, je } = harness(fyo, 'ob-vn');
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  const asset = {
    code: 'TSCD-OB-01',
    name: 'Máy chủ văn phòng',
    inServiceDate: '2025-01-05',
    cost: '50000000',
    usefulLifeMonths: 36,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  };
  const opening = {
    openingDate: '2026-05-31',
    openingAccumulatedDepreciation: '23611113',
    remainingLifeMonths: 19,
  };

  test('Vietnam: a history booked by hand (2111/2141, 242)', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Số Dư Đầu Kỳ Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2025-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    const bank = await createSubAccount(fyo, { parent: '1121', code: '1121-09', name: 'Ngân hàng Đầu Kỳ (VND)' });
    code.set('1121-09', bank.name);
    await je('2025-01-02', [
      { account: acc('1121-09'), debit: '200000000' },
      { account: acc('4111'), credit: '200000000' },
    ]);
    await je('2025-01-05', [
      { account: acc('2111'), debit: '50000000' },
      { account: acc('1121-09'), credit: '50000000' },
    ]);
    // Depreciation booked by hand, no register: 17 months to May 2026.
    for (const date of monthEnds('2025-01', 17)) {
      await je(date, [
        { account: acc('6422'), debit: '1388889' },
        { account: acc('2141'), credit: '1388889' },
      ]);
    }
    // A year's cover paid in November 2025, allocated by hand for 7 months.
    await je('2025-11-10', [
      { account: acc('242'), debit: '17000000' },
      { account: acc('1121-09'), credit: '17000000' },
    ]);
    for (const date of monthEnds('2025-11', 7)) {
      await je(date, [
        { account: acc('6422'), debit: '1416667' },
        { account: acc('242'), credit: '1416667' },
      ]);
    }
    const tb = async (c: string) =>
      ((await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['debit', 'credit'], filters: { account: acc(c), reverted: false } })) as Any[])
        .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
    t.deepEqual(
      [await tb('2111'), await tb('2141'), await tb('242')],
      [50000000, -23611113, 7083331],
      'the ledger at 31 May 2026: 2111 50,000,000; 2141 23,611,113 (17 × 1,388,889); 242 7,083,331'
    );
  });

  test('Vietnam: refusals, nothing in the register', async (t) => {
    const code = async (input: Record<string, unknown>) => {
      const e = await refused('create_fixed_asset', input);
      return [e.code, e.details?.assetCode ?? e.details?.field];
    };
    t.deepEqual(await code({ ...asset, openingDate: '2026-05-31' }), ['VALIDATION_ERROR', 'openingDate'], 'an opening date alone: refused');
    t.deepEqual(await code({ ...asset, ...opening, openingDate: '2026-05-30' }), ['VALIDATION_ERROR', 'openingDate'], 'not a month end: refused');
    t.deepEqual(
      await code({ ...asset, ...opening, openingAccumulatedDepreciation: '30000000' }),
      ['BUSINESS_RULE_VIOLATION', 'OPENING_NOT_IN_LEDGER'],
      '30,000,000 accumulated, 2141 holds 23,611,113: refused'
    );
    t.deepEqual(
      await code({ ...asset, ...opening, cost: '60000000' }),
      ['BUSINESS_RULE_VIOLATION', 'OPENING_NOT_IN_LEDGER'],
      'a cost of 60,000,000, 2111 holds 50,000,000: refused'
    );
    t.deepEqual(
      await code({ ...asset, ...opening, openingAccumulatedDepreciation: '50000001' }),
      ['VALIDATION_ERROR', 'openingAccumulatedDepreciation'],
      'more than cost − residual: refused'
    );
    const reg = await read('get_fixed_asset_register', { asOf: '2026-05-31' });
    t.equal(reg.assets.length, 0, 'nothing registered by the refusals');
  });

  test('Vietnam: the asset brought in; the register ties from the opening', async (t) => {
    const entries = async () => [await fyo.db.count('JournalEntry'), await fyo.db.count('AccountingLedgerEntry')];
    const before = await entries();
    const out = await write('create_fixed_asset', { ...asset, ...opening });
    t.deepEqual(
      [out.accumulatedDepreciation, out.netBookValue, out.opening],
      ['23611113.00', '26388887.00', { date: '2026-05-31', accumulatedDepreciation: '23611113.00', remainingLifeMonths: 19 }],
      'accumulated 23,611,113, NBV 26,388,887'
    );
    t.deepEqual(await entries(), before, 'nothing drafted or posted for the opening: the same entries and ledger rows');
    const may = await read('get_fixed_asset_register', { asOf: '2026-05-31' });
    t.deepEqual(
      [may.assets[0].accumulatedDepreciation, may.ledger.ties, may.ledger.assetAccounts[0].ledger, may.ledger.accumulatedDepreciationAccounts[0].ledger],
      ['23611113.00', true, '50000000.00', '23611113.00'],
      'at 31 May the register equals the ledger: 2111 50,000,000, 2141 23,611,113'
    );
    const april = await read('get_fixed_asset_register', { asOf: '2026-04-30' });
    t.equal(april.assets.length, 0, 'before the opening it is not in the register');
  });

  test('Vietnam: the next month continues from the opening', async (t) => {
    t.equal((await write('create_draft_depreciation', { month: '2026-05' })).journalEntry, null, 'May (the opening month): nothing');
    const june = await write('create_draft_depreciation', { month: '2026-06' });
    t.equal(june.lines[0].amount, '1388889.00', 'June: 26,388,887 / 19 rounded = 1,388,889');
    await post(june.journalEntry.name);
    t.equal((await write('create_draft_depreciation', { month: '2026-06' })).journalEntry, null, 'June again: nothing');
    const reg = await read('get_fixed_asset_register', { asOf: '2026-06-30' });
    t.deepEqual(
      [reg.assets[0].accumulatedDepreciation, reg.assets[0].netBookValue, reg.ledger.ties],
      ['25000002.00', '24999998.00', true],
      '30 June: accumulated 25,000,002, NBV 24,999,998; ties'
    );
  });

  test('Vietnam: a prepaid balance on 242 brought in part-way', async (t) => {
    const base = {
      kind: 'Prepaid Expense', balanceAccount: '242', targetAccount: '6422',
      openingDate: '2026-05-31', months: 5,
    };
    const e1 = await refused('create_allocation_schedule', { ...base, code: 'X1', total: '8000000' });
    t.deepEqual([e1.code, e1.details?.allocationCode], ['BUSINESS_RULE_VIOLATION', 'OPENING_NOT_IN_LEDGER'], '8,000,000 when 242 holds 7,083,331: refused');
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X2' })).details?.field, 'total', 'no remaining amount: refused');
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X3', total: '7083331', startMonth: '2026-05' })).details?.field, 'startMonth', 'starting in the opening month: refused');
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X4', total: '7083331', openingDate: undefined })).details?.field, 'sourceName', 'no opening and no source: refused');

    const sch = await write('create_allocation_schedule', { ...base, code: 'PB-OB-01', total: '7083331' });
    t.deepEqual(
      [sch.source, sch.openingDate, sch.startMonth, sch.monthly, sch.remaining],
      [null, '2026-05-31', '2026-06', '1416666.00', '7083331.00'],
      'no source; from June; 1,416,666 a month; 7,083,331 remaining'
    );
    const may = await read('get_allocation_schedules', { asOf: '2026-05-31' });
    t.deepEqual([may.ledger[0].ledger, may.ledger[0].remaining, may.ties], ['7083331.00', '7083331.00', true], "at 31 May 242's balance = the remaining");
    t.equal((await read('get_allocation_schedules', { asOf: '2026-04-30' })).schedules.length, 0, 'before the opening it is not registered');
    t.equal((await write('create_draft_allocations', { month: '2026-05' })).journalEntry, null, 'May: nothing');

    const amounts: string[] = [];
    for (const month of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) {
      const out = await write('create_draft_allocations', { month });
      amounts.push(out.lines[0].amount);
      await post(out.journalEntry.name);
    }
    t.deepEqual(amounts, ['1416666.00', '1416666.00', '1416666.00', '1416666.00', '1416667.00'], 'June to October; the rest (1,416,667) in October');
    t.equal((await write('create_draft_allocations', { month: '2026-11' })).journalEntry, null, 'November: nothing left');
    const oct = await read('get_allocation_schedules', { asOf: '2026-10-31' });
    t.deepEqual([oct.schedules[0].remaining, oct.ledger[0].ledger, oct.ties], ['0.00', '0.00', true], '242 cleared, the schedule done');
  });

  test('Vietnam: the asset to the end of its remaining life', async (t) => {
    // 19 months after May 2026 is December 2027: the rest at once.
    const dec = await write('create_draft_depreciation', { month: '2027-12' });
    t.equal(dec.lines[0].amount, '24999998.00', 'to December 2027: 50,000,000 − 25,000,002');
    await post(dec.journalEntry.name);
    const reg = await read('get_fixed_asset_register', { asOf: '2027-12-31' });
    t.deepEqual(
      [reg.assets[0].status, reg.assets[0].accumulatedDepreciation, reg.assets[0].netBookValue, reg.ledger.ties],
      ['Fully depreciated', '50000000.00', '0.00', true],
      'fully depreciated at cost; ties'
    );
    t.equal((await write('create_draft_depreciation', { month: '2028-01' })).journalEntry, null, 'after: nothing');
  });

  test('cleanup: Vietnam', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* United States                                                       */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, post, je, rowsOf } = harness(fyo, 'ob-us');

  test('United States: three months booked by hand; brought in on 31 March', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Halverd Openings Co', fiscalYearStart: '2026-01-01' });
    await setupInstance(':memory:', options, fyo);
    for (const [name, parent] of [
      ['Loss on Disposal', 'Indirect Expenses'],
      ['Gain on Disposal', 'Indirect Income'],
      ['Deferred Revenue', 'Current Liabilities'],
    ]) {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc.getNewDoc('Account', { name, parentAccount: parent, rootType, isGroup: false }).sync();
    }
    await je('2026-01-01', [
      { account: 'Cash', debit: '50000' },
      { account: 'Capital Stock', credit: '50000' },
    ]);
    await je('2026-01-01', [
      { account: 'Office Equipments', debit: '24000' },
      { account: 'Cash', credit: '24000' },
    ]);
    await je('2026-01-15', [
      { account: 'Cash', debit: '1200' },
      { account: 'Deferred Revenue', credit: '1200' },
    ]);
    for (const date of monthEnds('2026-01', 3)) {
      await je(date, [
        { account: 'Depreciation', debit: '1000' },
        { account: 'Accumulated Depreciation', credit: '1000' },
      ]);
      await je(date, [
        { account: 'Deferred Revenue', debit: '100' },
        { account: 'Sales', credit: '100' },
      ]);
    }
    const eq = await write('create_fixed_asset', {
      code: 'EQ-OB-01', name: 'Plotter', inServiceDate: '2026-01-01', cost: '24000', usefulLifeMonths: 24,
      assetAccount: 'Office Equipments', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
      openingDate: '2026-03-31', openingAccumulatedDepreciation: '3000', remainingLifeMonths: 21,
    });
    t.deepEqual([eq.firstMonthRule, eq.accumulatedDepreciation, eq.netBookValue], ['Next Month', '3000.00', '21000.00'], 'brought in: 3,000 accumulated, NBV 21,000');
    const e = await refused('create_allocation_schedule', {
      code: 'DR-X', kind: 'Deferred Revenue', balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', openingDate: '2026-03-31', total: '1000', months: 9,
    });
    t.equal(e.details?.allocationCode, 'OPENING_NOT_IN_LEDGER', 'deferred 1,000 when the account holds 900 (credit): refused');
    const dr = await write('create_allocation_schedule', {
      code: 'DR-OB-01', kind: 'Deferred Revenue', balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', openingDate: '2026-03-31', total: '900', months: 9,
    });
    t.deepEqual([dr.startMonth, dr.monthly], ['2026-04', '100.00'], 'deferred revenue brought in: 900 over 9 months from April');
  });

  test('United States: April continues; the register and the schedule tie', async (t) => {
    const dep = await write('create_draft_depreciation', { month: '2026-04' });
    t.equal(dep.lines[0].amount, '1000.00', 'April depreciation: 21,000 / 21');
    await post(dep.journalEntry.name);
    const alloc = await write('create_draft_allocations', { month: '2026-04' });
    await post(alloc.journalEntry.name);
    t.deepEqual(await rowsOf(alloc.journalEntry.name), { 'Deferred Revenue': '100.00', Sales: '-100.00' }, 'April: Dr Deferred Revenue / Cr Sales 100');
    const reg = await read('get_fixed_asset_register', { asOf: '2026-04-30' });
    const sch = await read('get_allocation_schedules', { asOf: '2026-04-30' });
    t.deepEqual(
      [reg.assets[0].accumulatedDepreciation, reg.ledger.ties, sch.schedules[0].remaining, sch.ledger[0].ledger, sch.ties],
      ['4000.00', true, '800.00', '800.00', true],
      '30 April: accumulated 4,000 = the ledger; deferred 800 = the ledger'
    );
  });

  test('United States: sold on 20 May for 19,000; the opening comes off too', async (t) => {
    const out = await write('create_draft_asset_disposal', {
      asset: 'EQ-OB-01', date: '2026-05-20', proceeds: '19000', proceedsAccount: 'Cash',
      gainAccount: 'Gain on Disposal', lossAccount: 'Loss on Disposal',
    });
    t.deepEqual(
      [out.depreciationToDate, out.accumulatedDepreciation, out.netBookValue, out.gain],
      ['0.00', '4000.00', '20000.00', '-1000.00'],
      'Next Month: nothing for May; accumulated 4,000 (3,000 brought in + April); NBV 20,000; a loss of 1,000'
    );
    await post(out.journalEntry.name);
    t.deepEqual(
      await rowsOf(out.journalEntry.name),
      { 'Accumulated Depreciation': '4000.00', Cash: '19000.00', 'Loss on Disposal': '1000.00', 'Office Equipments': '-24000.00' },
      'the entry clears the accumulated depreciation booked by hand as well'
    );
    const reg = await read('get_fixed_asset_register', { asOf: '2026-05-31' });
    t.deepEqual([reg.assets[0].status, reg.ledger.ties], ['Disposed', true], 'disposed; ties');
    t.equal(
      (await refused('create_draft_asset_disposal', { asset: 'EQ-OB-01', date: '2026-05-25', proceeds: '0', gainAccount: 'Gain on Disposal', lossAccount: 'Loss on Disposal' })).details?.assetCode,
      'ASSET_DISPOSED',
      'disposed again: refused'
    );
  });

  test('United States: the cash flow, January to May', async (t) => {
    const cf = await read('get_cash_flow_statement', { fromDate: '2026-01-01', toDate: '2026-05-31', periodicity: 'yearly' });
    t.deepEqual(
      [
        cfLine(cf.operating, 'depreciation')?.total,
        cfLine(cf.operating, 'disposalGainLoss')?.total,
        cfLine(cf.investing, 'fixedAssets')?.total,
        cfLine(cf.investing, 'fixedAssetDisposals')?.total,
        cf.reconciles,
      ],
      ['4000.00', '1000.00', '-24000.00', '19000.00', true],
      'depreciation 4,000 (3,000 by hand, April 1,000) added back; the loss added back; bought −24,000, sold +19,000'
    );
  });

  test('United States: a disposal before the opening date is refused', async (t) => {
    await je('2026-06-01', [
      { account: 'Office Equipments', debit: '6000' },
      { account: 'Cash', credit: '6000' },
    ]);
    await je('2026-06-30', [
      { account: 'Depreciation', debit: '500' },
      { account: 'Accumulated Depreciation', credit: '500' },
    ]);
    await write('create_fixed_asset', {
      code: 'EQ-OB-02', name: 'Scanner', inServiceDate: '2026-06-01', cost: '6000', usefulLifeMonths: 12,
      assetAccount: 'Office Equipments', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
      openingDate: '2026-06-30', openingAccumulatedDepreciation: '500', remainingLifeMonths: 11,
    });
    const e = await refused('create_draft_asset_disposal', {
      asset: 'EQ-OB-02', date: '2026-06-15', proceeds: '0', gainAccount: 'Gain on Disposal', lossAccount: 'Loss on Disposal',
    });
    t.equal(e.code, 'VALIDATION_ERROR', 'before 30 June (in the history): refused');
  });

  test('cleanup: United States', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* United States: something later registered first (verifier-2 r16)    */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, post, je } = harness(fyo, 'ob-us2');

  test('United States 2: a history by hand, then a later purchase and a later source registered first', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Quillmere Order Co', fiscalYearStart: '2026-01-01' });
    await setupInstance(':memory:', options, fyo);
    const rootType = await fyo.getValue('Account', 'Current Liabilities', 'rootType');
    await fyo.doc.getNewDoc('Account', { name: 'Deferred Revenue', parentAccount: 'Current Liabilities', rootType, isGroup: false }).sync();
    await je('2026-01-01', [
      { account: 'Cash', debit: '60000' },
      { account: 'Capital Stock', credit: '60000' },
    ]);
    await je('2026-01-02', [
      { account: 'Plants and Machineries', debit: '12000' },
      { account: 'Cash', credit: '12000' },
    ]);
    await je('2026-01-15', [
      { account: 'Cash', debit: '1200' },
      { account: 'Deferred Revenue', credit: '1200' },
    ]);
    for (const date of monthEnds('2026-01', 3)) {
      await je(date, [
        { account: 'Depreciation', debit: '500' },
        { account: 'Accumulated Depreciation', credit: '500' },
      ]);
      await je(date, [
        { account: 'Deferred Revenue', debit: '100' },
        { account: 'Sales', credit: '100' },
      ]);
    }
    // P4, in service on the opening date itself, registered normally: it
    // counts against the ledger at 31 March (verifier-2 r18).
    await je('2026-03-31', [
      { account: 'Plants and Machineries', debit: '1200' },
      { account: 'Cash', credit: '1200' },
    ]);
    await write('create_fixed_asset', {
      code: 'P4', name: 'Drill', inServiceDate: '2026-03-31', cost: '1200', usefulLifeMonths: 12,
      assetAccount: 'Plants and Machineries', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
    });
    // Later: a second machine, and a second advance, each registered the
    // ordinary way before the old balances are brought in.
    await je('2026-06-10', [
      { account: 'Plants and Machineries', debit: '8000' },
      { account: 'Cash', credit: '8000' },
    ]);
    await write('create_fixed_asset', {
      code: 'P2', name: 'Press', inServiceDate: '2026-06-10', cost: '8000', usefulLifeMonths: 16,
      assetAccount: 'Plants and Machineries', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
    });
    const late = await je('2026-08-01', [
      { account: 'Cash', debit: '400' },
      { account: 'Deferred Revenue', credit: '400' },
    ]);
    await write('create_allocation_schedule', {
      code: 'DR-LATE', kind: 'Deferred Revenue', sourceType: 'JournalEntry', sourceName: late,
      balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', months: 4,
    });
    t.pass('P4 (31 March), P2 (10 June) and DR-LATE (1 August) registered first');
  });

  test('United States 2: the old machine and the old advance are brought in as at 31 March', async (t) => {
    const p1 = await write('create_fixed_asset', {
      code: 'P1', name: 'Lathe', inServiceDate: '2026-01-02', cost: '12000', usefulLifeMonths: 24,
      assetAccount: 'Plants and Machineries', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
      openingDate: '2026-03-31', openingAccumulatedDepreciation: '1500', remainingLifeMonths: 21,
    });
    t.deepEqual([p1.accumulatedDepreciation, p1.netBookValue], ['1500.00', '10500.00'], 'P1 brought in: P2, in service on 10 June, is not counted against the ledger at 31 March');
    const dr = await write('create_allocation_schedule', {
      code: 'DR-OPEN', kind: 'Deferred Revenue', balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', openingDate: '2026-03-31', total: '900', months: 9,
    });
    t.equal(dr.remaining, '900.00', 'DR-OPEN brought in: DR-LATE, from a source of 1 August, is not counted at 31 March');
    const march = await read('get_allocation_schedules', { asOf: '2026-03-31' });
    t.deepEqual(
      [march.schedules.map((s: Any) => s.schedule), march.ledger[0].ledger, march.ties],
      [['DR-OPEN'], '900.00', true],
      'at 31 March only DR-OPEN exists, and it ties'
    );
    const e1 = await refused('create_fixed_asset', {
      code: 'P3', name: 'Spare', inServiceDate: '2026-01-02', cost: '1', usefulLifeMonths: 24,
      assetAccount: 'Plants and Machineries', accumulatedDepreciationAccount: 'Accumulated Depreciation', depreciationExpenseAccount: 'Depreciation',
      openingDate: '2026-03-31', openingAccumulatedDepreciation: '0', remainingLifeMonths: 21,
    });
    t.equal(e1.details?.assetCode, 'OPENING_NOT_IN_LEDGER', 'still: anything beyond the 13,200 held at 31 March (P1 12,000 + P4 1,200, in service on that day) is refused');
    const e2 = await refused('create_allocation_schedule', {
      code: 'DR-X', kind: 'Deferred Revenue', balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', openingDate: '2026-03-31', total: '1', months: 1,
    });
    t.equal(e2.details?.allocationCode, 'OPENING_NOT_IN_LEDGER', 'and beyond the 900 deferred at 31 March');
  });

  test('United States 2: by 30 June the amounts agree; 31 March can\'t be attributed (#246)', async (t) => {
    const june = await write('create_draft_depreciation', { month: '2026-06' });
    t.deepEqual(
      (june.lines as Any[]).map((l) => [l.asset, l.amount]),
      [['P1', '1500.00'], ['P4', '300.00']],
      'June: P1 April to June (3 × 500); P4 April to June (3 × 100); P2 (in service 10 June) nothing yet'
    );
    await post(june.journalEntry.name);
    const reg = await read('get_fixed_asset_register', { asOf: '2026-06-30' });
    t.deepEqual(
      [reg.ledger.assetAccounts[0].ledger, reg.ledger.assetAccounts[0].register, reg.ledger.accumulatedDepreciationAccounts[0].ledger, reg.ledger.ties],
      ['21200.00', '21200.00', '3300.00', false],
      'Plants and Machineries 21,200 = P1 + P2 + P4; accumulated 3,300 = 1,500 by hand + 1,500 + 300'
    );
    // Task fa1 (#246, verifier v1 S1): P4 is in service on 31 March, the
    // day P1's opening covers, and a line naming P4 dated 31 March would be
    // accepted; so the 500 booked by hand that day may be P1's history or
    // P4's. The totals agree, but the account is indeterminate, not tied.
    const acc = reg.ledger.accumulatedDepreciationAccounts[0];
    t.deepEqual(
      [acc.register, acc.state, acc.unlinked, acc.mixed?.entries.map((e: Any) => [e.date, e.amount])],
      ['3300.00', 'indeterminate', [], [['2026-03-31', '500.00']]],
      "accumulated: register 3,300 = ledger, but 31 March's 500 may be P1's or P4's: indeterminate"
    );
  });

  test('cleanup: United States 2', async () => {
    await fyo.close();
  });
}
