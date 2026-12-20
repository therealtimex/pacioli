/**
 * Fixed assets (#37) through the agent tools and approvals, on two
 * synthetic companies:
 * - Vietnam (TT133, VND): a machine on 2112 / 2141 / 6422, put in use on
 *   16 March: the first month by the day (16 of 31 days); monthly drafts,
 *   a second run drafting nothing; the register tied to the ledger; the
 *   cash flow's depreciation add-back; a disposal on 20 May with the
 *   depreciation to that day and a loss to 811.
 * - the United States: office equipment bought on 10 March, depreciated
 *   from April (whole months from the month after); a pending draft blocks
 *   a second draft and a disposal; a disposal before posted depreciation is
 *   refused; a sale in May with a gain.
 *
 * Figures are computed here from the schedule's formula:
 * round(depreciable × elapsed months / life). All names and figures are
 * made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { postingContent } from 'models/posting/postingContent';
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

const APPROVER_TOKEN = 'test-approver-token-fixed-assets-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'fa-agent', reason: 'fixed asset test' };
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
  /** Live ledger rows of a document, per account: debit − credit. */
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

/** round(x) for whole units (VND), half away from zero, as the tools write it. */
const vnd = (x: number) =>
  `${String(Math.sign(x) * Math.round(Math.abs(x)))}.00`;

/* ================================================================== */
/* Vietnam                                                             */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, post, je, rowsOf } = harness(fyo, 'fa-vn');
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  // 120,000,000 over 60 months: 2,000,000 a month; in use from 16 March
  // (16 of March's 31 days).
  const monthly = 120000000 / 60;
  const cumTo = (months: number) => vnd(monthly * months);

  test('Vietnam: setup, the machine bought', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Tài Sản Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    const bank = await createSubAccount(fyo, { parent: '1121', code: '1121-07', name: 'Ngân hàng Tài Sản (VND)' });
    code.set('1121-07', bank.name);
    await je('2026-01-02', [
      { account: acc('1121-07'), debit: '500000000' },
      { account: acc('4111'), credit: '500000000' },
    ]);
    await je('2026-03-16', [
      { account: acc('2112'), debit: '120000000' },
      { account: acc('1121-07'), credit: '120000000' },
    ]);
    const asset = await write('create_fixed_asset', {
      code: 'TSCD-001',
      name: 'Máy đóng gói (thử)',
      inServiceDate: '2026-03-16',
      cost: '120000000',
      usefulLifeMonths: 60,
      assetAccount: '2112',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
    });
    t.deepEqual(
      [asset.firstMonthRule, asset.status, asset.accounts.asset, asset.accounts.accumulated],
      ['Daily', 'In service', acc('2112'), acc('2141')],
      'Vietnam: the first month by the day; accounts resolved from codes'
    );
    t.equal(
      (await refused('create_fixed_asset', {
        code: 'TSCD-001', name: 'x', inServiceDate: '2026-03-16', cost: '1', usefulLifeMonths: 1,
        assetAccount: '2112', accumulatedDepreciationAccount: '2141', depreciationExpenseAccount: '6422',
      })).code,
      'CONFLICT',
      'the same code again: CONFLICT'
    );
  });

  test('Vietnam: March by the day, April a full month; a second run drafts nothing', async (t) => {
    const march = await write('create_draft_depreciation', { month: '2026-03' });
    const remark = await fyo.doc.getDoc('JournalEntry', march.journalEntry.name);
    t.ok(
      String(remark.userRemark).includes('03') &&
        String(remark.remarkEn).startsWith('Depreciation for 2026-03') &&
        remark.userRemark !== remark.remarkEn,
      `Vietnamese depreciation draft keeps its English copy: ${remark.userRemark} / ${remark.remarkEn}`
    );
    const marchAmount = cumTo(16 / 31);
    t.deepEqual(
      [march.date, march.lines[0].amount, march.journalEntry.entryType],
      ['2026-03-31', marchAmount, 'Depreciation Entry'],
      `March: 2,000,000 × 16/31 = ${marchAmount}`
    );
    const again = await write('create_draft_depreciation', { month: '2026-03' });
    t.equal(again.journalEntry, null, 'March again, the draft not posted yet: nothing new');
    await post(march.journalEntry.name);
    t.deepEqual(
      await rowsOf(march.journalEntry.name),
      { [acc('6422')]: marchAmount, [acc('2141')]: `-${marchAmount}` },
      'posted: Nợ 6422 / Có 2141'
    );
    t.equal((await write('create_draft_depreciation', { month: '2026-03' })).journalEntry, null, 'March again, posted: nothing new');

    const settings = fyo.singles.AccountingSettings as Any;
    const country = settings.country;
    settings.country = 'Poland';
    let april: Any;
    try {
      april = await write('create_draft_depreciation', { month: '2026-04' });
    } finally {
      settings.country = country;
    }
    const polish = await fyo.doc.getDoc('JournalEntry', april.journalEntry.name);
    t.ok(
      String(polish.userRemark).includes('2026') &&
        String(polish.remarkEn).startsWith('Depreciation for 2026-04') &&
        polish.userRemark !== polish.remarkEn,
      `Polish depreciation draft keeps its English copy: ${polish.userRemark} / ${polish.remarkEn}`
    );
    const n = (v: string) => Number(v.replace('.00', ''));
    const aprilAmount = vnd(n(cumTo(1 + 16 / 31)) - n(marchAmount));
    t.equal(april.lines[0].amount, aprilAmount, `April: ${aprilAmount} (to-date ${cumTo(1 + 16 / 31)} less ${marchAmount})`);
    await post(april.journalEntry.name);

    const reg = await read('get_fixed_asset_register', { asOf: '2026-04-30' });
    const line = reg.assets[0];
    t.deepEqual(
      [line.accumulatedDepreciation, line.netBookValue, line.scheduledToDate],
      [cumTo(1 + 16 / 31), vnd(120000000 - n(cumTo(1 + 16 / 31))), cumTo(1 + 16 / 31)],
      'the register at 30 April: accumulated, net book value, the schedule reached'
    );
    t.deepEqual(
      [reg.ledger.ties, reg.ledger.assetAccounts[0].ledger, reg.ledger.accumulatedDepreciationAccounts[0].ledger],
      [true, '120000000.00', cumTo(1 + 16 / 31)],
      'and ties to the ledger: 2112 and 2141'
    );
  });

  test('Vietnam: the cash flow adds the depreciation back', async (t) => {
    const cf = await read('get_cash_flow_statement', { fromDate: '2026-03-01', toDate: '2026-04-30', periodicity: 'yearly' });
    const find = (o: Any, line: string): Any => {
      if (!o || typeof o !== 'object') return null;
      if (o.line === line) return o;
      for (const v of Object.values(o)) {
        const f = find(v, line);
        if (f) return f;
      }
      return null;
    };
    t.equal(find(cf.operating, 'depreciation')?.total, cumTo(1 + 16 / 31), 'operating: depreciation added back');
    t.equal(find(cf.investing, 'fixedAssets')?.total, '-120000000.00', 'investing: the machine');
    t.ok(cf.reconciles, 'reconciles');
  });

  test('Vietnam: disposal on 20 May, the depreciation to that day, a loss', async (t) => {
    const toDate = cumTo(1 + 36 / 31); // 16/31 + April + 20/31
    const n = (v: string) => Number(v.replace('.00', ''));
    const catchUp = vnd(n(toDate) - n(cumTo(1 + 16 / 31)));
    const nbv = 120000000 - n(toDate);
    const out = await write('create_draft_asset_disposal', {
      asset: 'TSCD-001',
      date: '2026-05-20',
      proceeds: '110000000',
      proceedsAccount: '1121-07',
      gainAccount: '711',
      lossAccount: '811',
    });
    t.deepEqual(
      [out.depreciationToDate, out.accumulatedDepreciation, out.netBookValue, out.gain],
      [catchUp, toDate, vnd(nbv), vnd(110000000 - nbv)],
      `May to the 20th ${catchUp}; accumulated ${toDate}; NBV ${vnd(nbv)}; loss ${vnd(nbv - 110000000)}`
    );
    await post(out.journalEntry.name);
    t.deepEqual(
      await rowsOf(out.journalEntry.name),
      {
        [acc('6422')]: catchUp,
        [acc('2141')]: vnd(n(toDate) - n(catchUp)),
        [acc('1121-07')]: '110000000.00',
        [acc('811')]: vnd(nbv - 110000000),
        [acc('2112')]: '-120000000.00',
      },
      'the entry: depreciation to the day, 2141 cleared, proceeds, the loss, 2112 cleared'
    );
    const reg = await read('get_fixed_asset_register', { asOf: '2026-05-31' });
    t.deepEqual(
      [reg.assets[0].status, reg.assets[0].netBookValue, reg.ledger.ties, reg.totals.cost],
      ['Disposed', '0.00', true, '0.00'],
      'disposed: no cost or NBV left, and the ledger ties'
    );
    t.equal((await write('create_draft_depreciation', { month: '2026-05' })).journalEntry, null, 'May after the disposal: nothing');
    t.equal(
      (await refused('create_draft_asset_disposal', { asset: 'TSCD-001', date: '2026-06-01', gainAccount: '711', lossAccount: '811' })).details?.assetCode,
      'ASSET_DISPOSED',
      'disposed again: refused'
    );
  });

  test('Vietnam: the disposal in the cash flow (IAS 7, B03 codes 05 and 22)', async (t) => {
    const n = (v: string) => Number(v.replace('.00', ''));
    const catchUp = vnd(n(cumTo(1 + 36 / 31)) - n(cumTo(1 + 16 / 31)));
    const loss = vnd(120000000 - n(cumTo(1 + 36 / 31)) - 110000000);
    const may = await read('get_cash_flow_statement', { fromDate: '2026-05-01', toDate: '2026-05-31', periodicity: 'yearly' });
    t.deepEqual(
      [
        cfLine(may.operating, 'depreciation')?.total,
        cfLine(may.operating, 'disposalGainLoss')?.total,
        cfLine(may.investing, 'fixedAssetDisposals')?.total,
        cfLine(may.investing, 'fixedAssets')?.total ?? null,
        may.operating.total.total,
        may.reconciles,
      ],
      [catchUp, loss, '110000000.00', null, '0.00', true],
      `May: depreciation ${catchUp} (the charge only), the loss ${loss} added back, proceeds 110,000,000 in investing, no cost movement left in property, plant and equipment`
    );
    const all = await read('get_cash_flow_statement', { fromDate: '2026-03-01', toDate: '2026-05-31', periodicity: 'yearly' });
    t.deepEqual(
      [
        cfLine(all.operating, 'depreciation')?.total,
        cfLine(all.investing, 'fixedAssets')?.total,
        cfLine(all.investing, 'fixedAssetDisposals')?.total,
        all.reconciles,
      ],
      [cumTo(1 + 36 / 31), '-120000000.00', '110000000.00', true],
      'March to May: all the depreciation charged, the purchase and the proceeds apart'
    );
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
  const { read, write, refused, post, je, rowsOf } = harness(fyo, 'fa-us');

  test('United States: setup, equipment bought on 10 March', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Larchmont Assets Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const [name, parent] of [
      ['Gain on Disposal', 'Indirect Income'],
      ['Loss on Disposal', 'Indirect Expenses'],
    ]) {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc.getNewDoc('Account', { name, parentAccount: parent, rootType, isGroup: false }).sync();
    }
    await je('2026-01-02', [
      { account: 'Cash', debit: '50000' },
      { account: 'Capital Stock', credit: '50000' },
    ]);
    await je('2026-03-10', [
      { account: 'Office Equipments', debit: '12000' },
      { account: 'Cash', credit: '12000' },
    ]);
    const asset = await write('create_fixed_asset', {
      code: 'EQ-001',
      name: 'Survey drone',
      inServiceDate: '2026-03-10',
      cost: '12000.00',
      usefulLifeMonths: 12,
      assetAccount: 'Office Equipments',
      accumulatedDepreciationAccount: 'Accumulated Depreciation',
      depreciationExpenseAccount: 'Depreciation',
    });
    t.equal(asset.firstMonthRule, 'Next Month', 'elsewhere: whole months from the month after');
  });

  test('United States: nothing for March; April 1,000; a pending draft blocks', async (t) => {
    t.equal((await write('create_draft_depreciation', { month: '2026-03' })).journalEntry, null, 'March (bought on the 10th): nothing');
    const april = await write('create_draft_depreciation', { month: '2026-04' });
    t.equal(april.lines[0].amount, '1000.00', 'April: 12,000 / 12');
    t.equal((await write('create_draft_depreciation', { month: '2026-04' })).journalEntry, null, 'April again: nothing new');
    t.equal(
      (await refused('create_draft_asset_disposal', { asset: 'EQ-001', date: '2026-05-15', gainAccount: 'Gain on Disposal', lossAccount: 'Loss on Disposal' })).details?.assetCode,
      'DEPRECIATION_DRAFT_PENDING',
      'a disposal while April is a draft: refused'
    );
    await post(april.journalEntry.name);
    t.equal(
      (await refused('create_draft_asset_disposal', { asset: 'EQ-001', date: '2026-04-15', gainAccount: 'Gain on Disposal', lossAccount: 'Loss on Disposal' })).details?.assetCode,
      'DEPRECIATION_AFTER_DISPOSAL',
      'a disposal dated before posted depreciation: refused'
    );
  });

  test('United States: sold on 15 May for 11,500: a gain of 500', async (t) => {
    const out = await write('create_draft_asset_disposal', {
      asset: 'EQ-001',
      date: '2026-05-15',
      proceeds: '11500.00',
      proceedsAccount: 'Cash',
      gainAccount: 'Gain on Disposal',
      lossAccount: 'Loss on Disposal',
    });
    t.deepEqual(
      [out.depreciationToDate, out.accumulatedDepreciation, out.netBookValue, out.gain],
      ['0.00', '1000.00', '11000.00', '500.00'],
      'May has not ended: no depreciation for it; NBV 11,000; gain 500'
    );
    await post(out.journalEntry.name);
    t.deepEqual(
      await rowsOf(out.journalEntry.name),
      {
        'Accumulated Depreciation': '1000.00',
        Cash: '11500.00',
        'Office Equipments': '-12000.00',
        'Gain on Disposal': '-500.00',
      },
      'the entry'
    );
    const reg = await read('get_fixed_asset_register', { asOf: '2026-05-31' });
    t.deepEqual([reg.assets[0].status, reg.ledger.ties], ['Disposed', true], 'disposed, and the ledger ties');
  });

  test('United States: the sale in the cash flow', async (t) => {
    const may = await read('get_cash_flow_statement', { fromDate: '2026-05-01', toDate: '2026-05-31', periodicity: 'yearly' });
    t.deepEqual(
      [
        may.operating.netProfit.total,
        cfLine(may.operating, 'disposalGainLoss')?.total,
        cfLine(may.operating, 'depreciation')?.total ?? null,
        cfLine(may.investing, 'fixedAssetDisposals')?.total,
        cfLine(may.investing, 'fixedAssetDisposals')?.accounts?.length,
        may.operating.total.total,
        may.reconciles,
      ],
      ['500.00', '-500.00', null, '11500.00', 3, '0.00', true],
      'May: the gain of 500 taken out of operating, 11,500 received in investing (cost, accumulated depreciation and gain shown under it)'
    );
  });

  test('United States: `fixedAsset` is signed (verifier-2 r14)', async (t) => {
    const approve = async (name: string) => {
      const req = await write('request_approval', { schemaName: 'JournalEntry', name });
      await decideApproval(
        fyo,
        req.approval.id,
        { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
        APPROVER_TOKEN
      );
      return req.approval;
    };
    const setLink = async (name: string, link: string | null) => {
      const doc = await fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true });
      await (doc.accounts as Any[])[0].set('fixedAsset', link);
      await doc.sync();
      return doc;
    };
    const submit = async (name: string) =>
      (await refused('submit_document', { schemaName: 'JournalEntry', name })).code;
    const d = await write('create_draft_journal_entry', {
      date: '2026-06-30',
      lines: [
        { account: 'Depreciation', debit: '1.00' },
        { account: 'Accumulated Depreciation', credit: '1.00' },
      ],
    });
    const plain = await fyo.doc.getDoc('JournalEntry', d.name, { skipDocumentCache: true });
    t.ok(
      (postingContent(plain).accounts as Any[]).every((l) => !('fixedAsset' in l)),
      'a line without it: no key in the content, so the hash of every other entry stays'
    );
    await approve(d.name);
    const linked = await setLink(d.name, 'EQ-001');
    t.ok(
      (postingContent(linked).accounts as Any[]).some((l) => l.fixedAsset === 'EQ-001'),
      'with it: the content names it'
    );
    t.equal(await submit(d.name), 'APPROVAL_STALE', 'a line gaining `fixedAsset` after approval: stale');
    await setLink(d.name, null); // back to what was approved: books nothing

    // Linked before its only approval, then unlinked. (Unlinking the first
    // draft would match its first approval again, which is right.)
    const e = await write('create_draft_journal_entry', {
      date: '2026-06-30',
      lines: [
        { account: 'Depreciation', debit: '2.00' },
        { account: 'Accumulated Depreciation', credit: '2.00' },
      ],
    });
    await setLink(e.name, 'EQ-001');
    const signed = await approve(e.name);
    t.ok(JSON.stringify(signed.snapshot ?? {}).includes('"fixedAsset":"EQ-001"'), 'the approval signs it');
    await setLink(e.name, null);
    t.equal(await submit(e.name), 'APPROVAL_STALE', 'a line losing `fixedAsset` after approval: stale');
  });

  test('cleanup: United States', async () => {
    await fyo.close();
  });
}
