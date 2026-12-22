/**
 * Task fa1 (#246): fixed assets and hand-booked or imported depreciation,
 * on four synthetic Vietnamese companies (TT133, VND). All names and
 * figures are made up (shared rule 9).
 *
 * - A: `lines[].fixedAsset` on create_draft_journal_entry: each refusal,
 *   a linked hand-booked month counted (the next draft drafts nothing),
 *   signing (a changed link is stale), a linked reversal and a cancel,
 *   recurring templates (checked at save and at each draft; fromDocument
 *   keeps the link), a disposed asset.
 * - B: an unlinked hand-booked month: `unreconciled` with the entry
 *   listed, the S09 check's lines unchanged, and UNLINKED_DEPRECIATION on
 *   the draft (amounts unchanged) and on a manual linked pair.
 * - C: books that start with an Opening Entry: it is the openings'
 *   history (`reconciled`); an opening below the ledger: `contradicted`;
 *   a line naming an opened asset on or before its opening: refused.
 * - D: two assets on 2141 with different openings, the later absorbing an
 *   unlinked month of the earlier: never `reconciled` (`indeterminate`,
 *   ties false), and the draft warns only the asset in the register then.
 * - E (verifier v1 S1): a `Next Month` asset in service mid-March and an
 *   unlinked entry inside its first month (15 April): the April draft
 *   warns; a later opening of another asset covering it gives no green tie.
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
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-fa1-links-246-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function company(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'fa1-agent', reason: 'fixed asset links test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      if (err instanceof AgentToolError) return err as Any;
      throw err;
    }
    throw new Error(`${tool} was not refused`);
  };
  const approve = async (name: string, action?: 'cancel') => {
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
      APPROVER_TOKEN
    );
  };
  const post = async (name: string) => {
    await approve(name);
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[], extra: Any = {}) => {
    const d = await write('create_draft_journal_entry', { date, lines, ...extra });
    await post(d.name);
    return d.name as string;
  };
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Công ty Thử ${prefix}`,
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, { parent: '1121', code: '1121-07', name: `NH thử ${prefix}` });
  code.set('1121-07', bank.name);
  const acc = (c: string) => code.get(c)!;
  const journals = async () =>
    ((await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })) as Any[]).length;
  const accRow = (reg: Any, account: string) =>
    reg.ledger.accumulatedDepreciationAccounts.find((r: Any) => r.account === acc(account));
  const assetRow = (reg: Any, account: string) =>
    reg.ledger.assetAccounts.find((r: Any) => r.account === acc(account));
  return { read, write, refused, approve, post, je, acc, journals, accRow, assetRow };
}

const pair = (amount: string, asset: string | null, date: string, reverse = false) => ({
  date,
  lines: [
    { account: '6422', [reverse ? 'credit' : 'debit']: amount, ...(asset ? { fixedAsset: asset } : {}) },
    { account: '2141', [reverse ? 'debit' : 'credit']: amount, ...(asset ? { fixedAsset: asset } : {}) },
  ],
});

const asset = (code: string, more: Any = {}) => ({
  code,
  name: `Máy ${code}`,
  inServiceDate: '2026-03-01',
  cost: '120000000',
  usefulLifeMonths: 60,
  assetAccount: '2111',
  accumulatedDepreciationAccount: '2141',
  depreciationExpenseAccount: '6422',
  ...more,
});

/* ================================================================== */
/* A: linking a hand-booked entry                                      */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let aprilName = '';

  test('A: setup, a machine bought on 1 March', async () => {
    c = await company(fyo, 'fa1a');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '500000000' }, { account: '4111', credit: '500000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '120000000' }, { account: '1121-07', credit: '120000000' }]);
    await c.write('create_fixed_asset', asset('TS-A'));
  });

  test('A: every refusal names the line and its assetCode, and drafts nothing', async (t) => {
    const before = await c.journals();
    const cases: [string, Any, string, string, string][] = [
      ['no such asset', pair('2000000', 'TS-NONE', '2026-03-31'), 'NOT_FOUND', 'NOT_FOUND', 'lines[0].fixedAsset'],
      [
        'another account',
        { date: '2026-03-31', lines: [{ account: '1121-07', debit: '1000', fixedAsset: 'TS-A' }, { account: '4111', credit: '1000' }] },
        'VALIDATION_ERROR',
        'FIXED_ASSET_ACCOUNT',
        'lines[0].fixedAsset',
      ],
      [
        'a credit to its asset account (a disposal)',
        { date: '2026-03-31', lines: [{ account: '1121-07', debit: '1000' }, { account: '2111', credit: '1000', fixedAsset: 'TS-A' }] },
        'BUSINESS_RULE_VIOLATION',
        'FIXED_ASSET_DISPOSAL_LINE',
        'lines[1].fixedAsset',
      ],
      [
        'the expense named, the accumulated not',
        { date: '2026-03-31', lines: [{ account: '6422', debit: '2000000', fixedAsset: 'TS-A' }, { account: '2141', credit: '2000000' }] },
        'BUSINESS_RULE_VIOLATION',
        'FIXED_ASSET_UNPAIRED',
        'lines[0].fixedAsset',
      ],
      [
        // Task fa5 (#250): the register's depreciation counts the expense
        // line, so this entry would be in neither the count nor a warning.
        'the accumulated named, the expense not',
        { date: '2026-03-31', lines: [{ account: '6422', debit: '2000000' }, { account: '2141', credit: '2000000', fixedAsset: 'TS-A' }] },
        'BUSINESS_RULE_VIOLATION',
        'FIXED_ASSET_UNPAIRED',
        'lines[1].fixedAsset',
      ],
      [
        'both named, different amounts',
        {
          date: '2026-03-31',
          lines: [
            { account: '6422', debit: '2000000', fixedAsset: 'TS-A' },
            { account: '2141', credit: '1500000', fixedAsset: 'TS-A' },
            { account: '1121-07', credit: '500000' },
          ],
        },
        'BUSINESS_RULE_VIOLATION',
        'FIXED_ASSET_UNPAIRED',
        'lines[0].fixedAsset',
      ],
      ['depreciation before in service', pair('2000000', 'TS-A', '2026-02-28'), 'BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_BEFORE_IN_SERVICE', 'lines[0].fixedAsset'],
      ['above cost − residual', pair('120000001', 'TS-A', '2026-03-31'), 'BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_OVER_DEPRECIATED', 'lines[0].fixedAsset'],
      ['a reversal of more than is booked', pair('1', 'TS-A', '2026-03-31', true), 'BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_OVER_DEPRECIATED', 'lines[0].fixedAsset'],
    ];
    for (const [what, input, code, assetCode, field] of cases) {
      const e = await c.refused('create_draft_journal_entry', input);
      t.deepEqual(
        [e.code, e.details?.assetCode, e.details?.field],
        [code, assetCode, field],
        `${what}: ${code} ${assetCode} on ${field} (${e.message})`
      );
    }
    t.equal(await c.journals(), before, 'nothing was drafted');
    t.ok(
      (await c.write('create_draft_journal_entry', pair('120000000', 'TS-A', '2026-03-31'))).name,
      'exactly cost − residual: drafted (the boundary)'
    );
    const acquisition = await c.write('create_draft_journal_entry', {
      date: '2026-02-15',
      lines: [{ account: '2111', debit: '1000', fixedAsset: 'TS-A' }, { account: '1121-07', credit: '1000' }],
    });
    t.ok(acquisition.name, 'an acquisition debit naming it, before in service, no opening: allowed');
  });

  test('A: a linked hand-booked month counts; the draft for it drafts nothing', async (t) => {
    // The boundary draft above still counts as booked: discard it first.
    const drafts = (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'], filters: { submitted: false } })) as Any[];
    for (const d of drafts) await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.name });
    const d = await c.write('create_draft_journal_entry', pair('2000000', 'TS-A', '2026-03-31'));
    t.equal(d.fixedAssetWarnings, undefined, 'no entry names no asset: no warning');
    const doc = await fyo.doc.getDoc('JournalEntry', d.name, { skipDocumentCache: true });
    t.deepEqual(
      (doc.accounts as Any[]).map((l) => l.fixedAsset),
      ['TS-A', 'TS-A'],
      'both lines name the asset'
    );
    await c.post(d.name);
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-03-31' });
    t.deepEqual(
      [reg.ledger.ties, c.accRow(reg, '2141').ledger, c.accRow(reg, '2141').register, c.accRow(reg, '2141').state, c.assetRow(reg, '2111').state],
      [true, '2000000.00', '2000000.00', 'reconciled', 'reconciled'],
      'the register ties: 2141 2,000,000 on both sides, both accounts reconciled'
    );
    t.deepEqual(
      [c.accRow(reg, '2141').unlinked, c.accRow(reg, '2141').unlinkedTotal, c.accRow(reg, '2141').mixed, c.accRow(reg, '2141').words],
      [[], '0.00', null, null],
      'nothing unlinked, no words'
    );
    t.deepEqual([reg.assets[0].state, reg.assets[0].words], ['reconciled', null], 'the asset line: reconciled');
    t.equal(
      (await c.write('create_draft_depreciation', { month: '2026-03' })).journalEntry,
      null,
      'March is booked: create_draft_depreciation drafts nothing'
    );
  });

  test('A: `fixedAsset` from the tool is signed: a changed link is stale', async (t) => {
    const d = await c.write('create_draft_journal_entry', pair('2000000', 'TS-A', '2026-04-30'));
    await c.approve(d.name);
    const setLink = async (link: string | null) => {
      const doc = await fyo.doc.getDoc('JournalEntry', d.name, { skipDocumentCache: true });
      for (const l of doc.accounts as Any[]) await l.set('fixedAsset', link);
      await doc.sync();
    };
    await setLink(null);
    t.equal(
      (await c.refused('submit_document', { schemaName: 'JournalEntry', name: d.name })).code,
      'APPROVAL_STALE',
      'the links taken off after approval: stale'
    );
    await setLink('TS-A');
    await c.write('submit_document', { schemaName: 'JournalEntry', name: d.name });
    aprilName = d.name;
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-04-30' });
    t.deepEqual([reg.ledger.ties, c.accRow(reg, '2141').register], [true, '4000000.00'], 'as approved: posted, April counted');
  });

  test('A: a linked reversal, then its cancel', async (t) => {
    const r = await c.je('2026-04-30', pair('2000000', 'TS-A', '2026-04-30', true).lines);
    let reg = await c.read('get_fixed_asset_register', { asOf: '2026-04-30' });
    t.deepEqual([reg.ledger.ties, c.accRow(reg, '2141').register], [true, '2000000.00'], 'the reversal (Dr 2141 / Cr 6422, both naming it): 2,000,000 left');
    await c.approve(r, 'cancel');
    await c.write('cancel_document', { schemaName: 'JournalEntry', name: r });
    reg = await c.read('get_fixed_asset_register', { asOf: '2026-04-30' });
    t.deepEqual(
      [reg.ledger.ties, c.accRow(reg, '2141').register, c.accRow(reg, '2141').unlinked],
      [true, '4000000.00', []],
      'cancelled: out of the register and the ledger alike, nothing unlinked'
    );
  });

  test('A: recurring templates: checked at save, at each draft; fromDocument keeps the link', async (t) => {
    const bad = await c.refused('create_recurring_template', {
      name: 'Khấu hao sai',
      documentType: 'JournalEntry',
      body: { lines: pair('2000000', 'TS-NONE', '').lines },
      frequency: 'monthly',
      startDate: '2026-05-31',
      count: 1,
    });
    t.ok(/TS-NONE/.test(bad.message) && /does not exist/.test(bad.message), `an unknown asset: refused at save (${bad.code}: ${bad.message})`);
    // Task fa5: only the accumulated line named, the expense line not.
    const oneSided = await c.refused('create_recurring_template', {
      name: 'Khấu hao thiếu',
      documentType: 'JournalEntry',
      body: {
        lines: pair('2000000', 'TS-A', '').lines.map((l: Any) => {
          if (l.credit) return l;
          const { fixedAsset, ...rest } = l;
          return fixedAsset ? rest : l;
        }),
      },
      frequency: 'monthly',
      startDate: '2026-05-31',
      count: 1,
    });
    t.deepEqual(
      [oneSided.code, oneSided.details?.reason ?? oneSided.details?.assetCode, oneSided.details?.field],
      ['BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_UNPAIRED', 'lines[1].fixedAsset'],
      `one line named only: refused at save (${JSON.stringify(oneSided.details)}: ${oneSided.message})`
    );
    await c.write('create_recurring_template', {
      name: 'Khấu hao TS-A',
      documentType: 'JournalEntry',
      fromDocument: { name: aprilName },
      frequency: 'monthly',
      startDate: '2026-05-31',
      count: 1,
    });
    const got = await c.read('get_recurring_template', { name: 'Khấu hao TS-A' });
    t.deepEqual(
      got.template.body.lines.map((l: Any) => l.fixedAsset),
      ['TS-A', 'TS-A'],
      'fromDocument copies each line with its fixedAsset'
    );
  });

  test('A: a disposed asset takes no line; the recurring draft is skipped', async (t) => {
    const d = await c.write('create_draft_asset_disposal', { asset: 'TS-A', date: '2026-05-15', gainAccount: '711', lossAccount: '811' });
    await c.post(d.journalEntry.name);
    const e = await c.refused('create_draft_journal_entry', pair('1000', 'TS-A', '2026-05-31'));
    t.deepEqual([e.code, e.details?.assetCode], ['BUSINESS_RULE_VIOLATION', 'ASSET_DISPOSED'], `disposed: ${e.message}`);
    const due = await c.write('draft_due_recurring', { asOf: '2026-05-31', templates: ['Khấu hao TS-A'] });
    t.deepEqual(
      [due.drafted.length, due.skipped.length, /ASSET_DISPOSED|disposed/.test(due.skipped[0]?.message ?? '')],
      [0, 1, true],
      `the period is skipped, by the journal tool's rule (${due.skipped[0]?.code}: ${due.skipped[0]?.message})`
    );
  });

  test('cleanup: A', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* B: an unlinked hand-booked month                                    */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';

  test('B: setup; March hand-booked naming no asset', async () => {
    c = await company(fyo, 'fa1b');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '500000000' }, { account: '4111', credit: '500000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '120000000' }, { account: '1121-07', credit: '120000000' }]);
    await c.write('create_fixed_asset', asset('TS-B'));
    march = await c.je('2026-03-31', pair('2000000', null, '2026-03-31').lines);
  });

  test('B: unreconciled, with the entry listed; the amounts and S09 lines as before', async (t) => {
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-03-31' });
    const r = c.accRow(reg, '2141');
    t.deepEqual(
      [reg.ledger.ties, r.ledger, r.register, r.state, r.difference, r.unlinked, r.unlinkedTotal, r.mixed],
      [
        false,
        '2000000.00',
        '0.00',
        'unreconciled',
        '2000000.00',
        [{ schemaName: 'JournalEntry', name: march, date: '2026-03-31', amount: '2000000.00' }],
        '2000000.00',
        null,
      ],
      'existing fields unchanged (ledger, register, ties false); state unreconciled, the entry listed'
    );
    t.ok(
      r.words.en.includes(march) &&
        r.words.en.includes("Pacioli can't tell which asset, if any") &&
        r.words.en.includes('if their period is still open and nothing filed relies on them') &&
        r.words.en.includes('leave this account unreconciled') &&
        r.words.vi.includes(march) &&
        r.words.vi.includes('2.000.000'),
      `words in en and vi: ${r.words.en}`
    );
    t.deepEqual(
      [reg.assets[0].state, /whether any of them is TS-B's, Pacioli can't tell/.test(reg.assets[0].words.en)],
      ['unreconciled', true],
      'the asset line inherits the state, without saying the entry is its own'
    );
    t.equal(c.assetRow(reg, '2111').state, 'reconciled', '2111 ties: reconciled');
    const s09 = await c.read('get_accounting_book', { book: 'VN-S09-DNN', fromDate: '2026-01-01', toDate: '2026-03-31' });
    const check = s09.checks[0];
    t.deepEqual(
      [check.ties, check.differences],
      [false, [`${c.acc('2141')}: register 0.00, ledger 2000000.00`]],
      "S09's check: ties and differences as before"
    );
    const rc = check.reconciliation.find((x: Any) => x.account === c.acc('2141'));
    t.deepEqual(
      [rc.kind, rc.state, rc.unlinked.map((e: Any) => e.name), typeof rc.words.local, typeof rc.words.en],
      ['accumulated', 'unreconciled', [march], 'string', 'string'],
      'and its reconciliation: 2141 unreconciled, the entry, words local and en'
    );
  });

  test('B: the draft keeps its amounts and warns; so does a manual linked pair', async (t) => {
    const dep = await c.write('create_draft_depreciation', { month: '2026-03' });
    t.deepEqual(
      [dep.lines[0].amount, dep.lines[0].bookedBefore],
      ['2000000.00', '0.00'],
      'amounts as today (lead L-2: warn, not refuse)'
    );
    const w = dep.fixedAssetWarnings?.[0];
    t.deepEqual(
      [dep.fixedAssetWarnings?.length, w?.code, w?.asset, w?.account, w?.entries.map((e: Any) => e.name), w?.amount],
      [1, 'UNLINKED_DEPRECIATION', 'TS-B', c.acc('2141'), [march], '2000000.00'],
      'UNLINKED_DEPRECIATION: the account, the entry, the amount'
    );
    t.ok(
      w.words.en.includes("If any of it is TS-B's depreciation, this draft books it a second time") &&
        w.words.vi.includes('lần thứ hai'),
      `its words: ${w.words.en}`
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: dep.journalEntry.name });
    const manual = await c.write('create_draft_journal_entry', pair('2000000', 'TS-B', '2026-04-30'));
    t.deepEqual(
      [manual.fixedAssetWarnings?.[0]?.code, manual.fixedAssetWarnings?.[0]?.entries.map((e: Any) => e.name)],
      ['UNLINKED_DEPRECIATION', [march]],
      "a manual linked pair: the same warning (lead's control 3)"
    );
    // Verifier v1 S2: a reversal un-books, so it can't book the March entry
    // a second time: no warning, and no "books it a second time" words.
    const reversal = await c.write('create_draft_journal_entry', pair('2000000', 'TS-B', '2026-04-30', true));
    t.deepEqual(
      [typeof reversal.name, reversal.fixedAssetWarnings],
      ["string", undefined],
      'a linked reversal (Cr 6422 / Dr 2141, both naming TS-B): no UNLINKED_DEPRECIATION'
    );
  });

  test('cleanup: B', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* C: books that start with an Opening Entry                           */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;

  test('C: setup; the Opening Entry on 1 January; two assets opened as at 31 December', async () => {
    c = await company(fyo, 'fa1c');
    await c.je(
      '2026-01-01',
      [
        { account: '2111', debit: '120000000' },
        { account: '2113', debit: '60000000' },
        { account: '1121-07', debit: '500000000' },
        { account: '2141', credit: '36000000' },
        { account: '2143', credit: '15000000' },
        { account: '4111', credit: '629000000' },
      ],
      { entryType: 'Opening Entry' }
    );
    await c.write('create_fixed_asset', asset('TS-C', {
      inServiceDate: '2024-07-01', openingDate: '2025-12-31', openingAccumulatedDepreciation: '36000000', remainingLifeMonths: 42,
    }));
    // The ledger holds 15,000,000 of amortisation; the opening says 12,000,000.
    await c.write('create_fixed_asset', asset('TS-D', {
      cost: '60000000', inServiceDate: '2024-01-01', assetAccount: '2113', accumulatedDepreciationAccount: '2143',
      openingDate: '2025-12-31', openingAccumulatedDepreciation: '12000000', remainingLifeMonths: 36,
    }));
  });

  test("C: the Opening Entry is the openings' history; an opening below the ledger: contradicted", async (t) => {
    const reg = await c.read('get_fixed_asset_register', { asOf: '2025-12-31' });
    t.deepEqual(
      [c.accRow(reg, '2141').state, c.accRow(reg, '2141').unlinked, c.assetRow(reg, '2111').state],
      ['reconciled', [], 'reconciled'],
      'the Opening Entry dated 1 January is read as at 31 December: not unlinked'
    );
    const d = c.accRow(reg, '2143');
    t.deepEqual(
      [reg.ledger.ties, d.ledger, d.register, d.state, d.difference, d.unlinked],
      [false, '15000000.00', '12000000.00', 'contradicted', '3000000.00', []],
      '2143: 3,000,000 no entry naming no asset explains: contradicted'
    );
    t.ok(
      d.words.en.includes('There are no posted entries dated after 2025-12-31 that name no asset to explain it') &&
        d.words.en.includes("Check each asset's opening") &&
        d.words.vi.includes('31/12/2025'),
      `words: ${d.words.en}`
    );
    const dep = await c.write('create_draft_depreciation', { month: '2026-01' });
    await c.post(dep.journalEntry.name);
    t.equal(dep.fixedAssetWarnings, undefined, 'January: no warning (nothing unnamed after the openings)');
    const jan = await c.read('get_fixed_asset_register', { asOf: '2026-01-31' });
    t.equal(c.accRow(jan, '2141').state, 'reconciled', 'January posted, linked: 2141 still reconciled');
  });

  test("C: a line naming an opened asset on or before its opening: refused (lead's control 2)", async (t) => {
    const dep = await c.refused('create_draft_journal_entry', pair('2000000', 'TS-C', '2025-12-31'));
    t.deepEqual([dep.code, dep.details?.assetCode], ['BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_BEFORE_OPENING'], `depreciation: ${dep.message}`);
    const buy = await c.refused('create_draft_journal_entry', {
      date: '2025-12-31',
      lines: [{ account: '2111', debit: '1000', fixedAsset: 'TS-C' }, { account: '1121-07', credit: '1000' }],
    });
    t.deepEqual([buy.code, buy.details?.assetCode], ['BUSINESS_RULE_VIOLATION', 'FIXED_ASSET_BEFORE_OPENING'], `an acquisition debit: ${buy.message}`);
  });

  test('cleanup: C', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* D: two openings on one account                                      */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  const unnamed: string[] = [];

  test('D: setup; TS-E opened at 31 Dec, TS-F at 31 Mar absorbing an unlinked month of TS-E', async () => {
    c = await company(fyo, 'fa1d');
    await c.je(
      '2026-01-01',
      [
        { account: '2111', debit: '240000000' },
        { account: '1121-07', debit: '300000000' },
        { account: '2141', credit: '36000000' },
        { account: '4111', credit: '504000000' },
      ],
      { entryType: 'Opening Entry' }
    );
    await c.write('create_fixed_asset', asset('TS-E', {
      inServiceDate: '2024-07-01', openingDate: '2025-12-31', openingAccumulatedDepreciation: '36000000', remainingLifeMonths: 42,
    }));
    for (const month of ['2026-01', '2026-02']) {
      const d = await c.write('create_draft_depreciation', { month });
      await c.post(d.journalEntry.name);
    }
    // TS-E's March and TS-F's January to March, imported naming no asset.
    unnamed.push(await c.je('2026-03-31', pair('2000000', null, '2026-03-31').lines));
    for (const day of ['2026-01-31', '2026-02-28', '2026-03-31'])
      unnamed.push(await c.je(day, pair('2000000', null, day).lines));
    // TS-F's opening says 8,000,000: its own 6,000,000 and TS-E's March.
    await c.write('create_fixed_asset', asset('TS-F', {
      inServiceDate: '2026-01-01', openingDate: '2026-03-31', openingAccumulatedDepreciation: '8000000', remainingLifeMonths: 57,
    }));
  });

  test("D: equal totals, entries an opening covers while TS-E was in the register: never reconciled (lead's control 1)", async (t) => {
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-03-31' });
    const r = c.accRow(reg, '2141');
    t.deepEqual(
      [r.ledger, r.register, r.state, reg.ledger.ties, r.unlinked],
      ['48000000.00', '48000000.00', 'indeterminate', false, []],
      "2141 agrees in total, yet indeterminate and not tied (lead's L-3)"
    );
    t.deepEqual(
      [r.mixed?.from, r.mixed?.to, r.mixed?.entries.map((e: Any) => e.name).sort(), r.mixed?.total],
      ['2025-12-31', '2026-03-31', [...unnamed].sort(), '8000000.00'],
      'the four entries from the first opening to the last, listed'
    );
    t.ok(
      r.words.en.includes("Pacioli can't tell which") && r.words.en.includes("until that is settled, don't treat it as reconciled"),
      `words: ${r.words.en}`
    );
    // Task fa6: the entries' own dates, not the openings' (from 2025-12-31).
    t.deepEqual(
      [
        r.words.en.includes('Entries from 2026-01-31 to 2026-03-31 name no asset ('),
        r.words.vi.includes('Các bút toán từ ngày 31/01/2026 đến ngày 31/03/2026 không ghi tên tài sản nào ('),
        /2025-12-31|31\/12\/2025/.test(r.words.en + r.words.vi),
      ],
      [true, true, false],
      `dated by the entries: ${r.words.vi}`
    );
    const e = reg.assets.find((a: Any) => a.asset === 'TS-E');
    t.deepEqual(
      [e.state, /whether any of them is TS-E's, Pacioli can't tell/.test(e.words.en)],
      ['indeterminate', true],
      'TS-E: indeterminate, never told an entry is its own'
    );
    const s09 = await c.read('get_accounting_book', { book: 'VN-S09-DNN', fromDate: '2026-01-01', toDate: '2026-03-31' });
    t.deepEqual(
      [s09.checks[0].ties, s09.checks[0].differences],
      [false, [`${c.acc('2141')}: register 48000000.00, ledger 48000000.00; 4 entries name no asset`]],
      "S09: not tied, one added line (the amounts' lines unchanged: none)"
    );
  });

  test('D: the April draft warns TS-E (in the register then), not TS-F', async (t) => {
    const dep = await c.write('create_draft_depreciation', { month: '2026-04' });
    t.deepEqual(
      dep.lines.map((l: Any) => l.asset),
      ['TS-E', 'TS-F'],
      'both drafted, amounts by the schedule'
    );
    t.deepEqual(
      dep.fixedAssetWarnings.map((w: Any) => [w.asset, w.entries.length, w.amount]),
      [['TS-E', 4, '8000000.00']],
      "only TS-E: TS-F's opening holds what is dated up to 31 March"
    );
  });

  test('cleanup: D', async () => {
    await fyo.close();
    delete process.env.PACIOLI_APPROVER_TOKEN;
  });
}

/* ================================================================== */
/* E: an entry inside a Next Month asset's first month (verifier v1 S1) */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let mid = '';

  test('E: setup; TS-NM (Next Month) in service 15 March; 2,000,000 by hand on 15 April naming no asset', async () => {
    c = await company(fyo, 'fa1e');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '500000000' }, { account: '4111', credit: '500000000' }]);
    await c.je('2026-03-15', [{ account: '2111', debit: '240000000' }, { account: '1121-07', credit: '240000000' }]);
    await c.write('create_fixed_asset', asset('TS-NM', { inServiceDate: '2026-03-15', firstMonthRule: 'Next Month' }));
    mid = await c.je('2026-04-15', pair('2000000', null, '2026-04-15').lines);
  });

  test("E: the entry inside TS-NM's first month is unlinked, and the April draft warns", async (t) => {
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-04-30' });
    const r = c.accRow(reg, '2141');
    t.deepEqual(
      [r.state, r.unlinked.map((e: Any) => [e.name, e.date, e.amount]), reg.ledger.ties],
      ['unreconciled', [[mid, '2026-04-15', '2000000.00']], false],
      '15 April is on or after the in-service date: it may be TS-NM\'s'
    );
    const dep = await c.write('create_draft_depreciation', { month: '2026-04' });
    t.deepEqual(
      [dep.lines.map((l: Any) => [l.asset, l.amount]), dep.fixedAssetWarnings?.map((w: Any) => [w.asset, w.entries.map((e: Any) => e.name)])],
      [[['TS-NM', '2000000.00']], [['TS-NM', [mid]]]],
      'April drafted as today, with UNLINKED_DEPRECIATION naming the 15 April entry'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: dep.journalEntry.name });
  });

  test('E: a later opening of TS-OPEN covering 15 April: no green tie', async (t) => {
    await c.write(
      'create_fixed_asset',
      asset('TS-OPEN', {
        inServiceDate: '2026-04-01',
        firstMonthRule: 'Next Month',
        openingDate: '2026-04-30',
        openingAccumulatedDepreciation: '2000000',
        remainingLifeMonths: 59,
      })
    );
    const reg = await c.read('get_fixed_asset_register', { asOf: '2026-04-30' });
    const r = c.accRow(reg, '2141');
    t.deepEqual(
      [r.ledger, r.register, r.state, reg.ledger.ties, r.unlinked, r.mixed?.entries.map((e: Any) => e.name)],
      ['2000000.00', '2000000.00', 'indeterminate', false, [], [mid]],
      "equal totals, but 15 April may be TS-OPEN's history or TS-NM's first month: indeterminate (lead's controls 1 and 5)"
    );
    const nm = reg.assets.find((a: Any) => a.asset === 'TS-NM');
    t.ok(nm.state === 'indeterminate' && nm.words.en.includes("whether any of them is TS-NM's, Pacioli can't tell"), `TS-NM's line: ${nm.words.en}`);
  });

  test('cleanup: E', async () => {
    await fyo.close();
    delete process.env.PACIOLI_APPROVER_TOKEN;
  });
}
