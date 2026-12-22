/**
 * Task fa5 (#250): what `create_draft_depreciation` answers when an asset
 * has depreciation, or its disposal, dated outside the month; and fa3's
 * warning on the same figures.
 *
 * - A: what is missing is drafted, in part or whole; later entries that hold
 *   the month are named (`coveredLater`); more than the schedule is said so.
 * - C1: core-dev's five steps, as far as today's guards let them happen.
 * - C2: an asset whose disposal is drafted by the month's end is left out
 *   and named.
 * - P: a posted disposal dated later refuses the whole month.
 * - W: a fresh draft never disagrees with its approval; an older short or
 *   too large draft does, and drafting it again ends on the schedule.
 *
 * Synthetic Vietnamese companies; TS-W takes 2,000,000 a month from 1 March
 * 2026: 2,000,000 to 31 March, 3,000,000 to 15 April (shared rule 9).
 */
import test from 'tape';
import {
  assetMatchBook,
  depreciationDue,
  fixedAssets,
} from 'models/fixedAssets/fixedAssets';
import { getTestFyo } from 'tests/helpers';
import { withFixedAssetWarnings } from '../fixedAssetDraftWarnings';
import { approvalsPostingGate } from '../postingGate';
import { getApprovalTool, requestApproval } from '../tools/approvals';
import { Any, byHand, fa3Company } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
type Company = Awaited<ReturnType<typeof fa3Company>>;

/** One company, closed after its checks. */
function company(
  what: string,
  prefix: string,
  run: (t: Any, c: Company, fyo: Any) => Promise<void>
) {
  test(what, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    try {
      await run(t, await fa3Company(fyo, prefix), fyo);
    } finally {
      await fyo.close();
    }
  });
}
const second = (c: Company, code = 'TS-B') =>
  c.write('create_fixed_asset', {
    code,
    name: `Máy Mẫu ${code}`,
    inServiceDate: '2026-03-01',
    cost: '60000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
const dispose = async (c: Company, date: string, asset = 'TS-W') =>
  (
    await c.write('create_draft_asset_disposal', {
      asset,
      date,
      gainAccount: '711',
      lossAccount: '811',
    })
  ).journalEntry.name as string;
const discard = (c: Company, name: string) =>
  c.write('discard_draft', { schemaName: 'JournalEntry', name });
const reversal = (amount: string, asset: string) => [
  { account: '2141', debit: amount, fixedAsset: asset },
  { account: '6422', credit: amount, fixedAsset: asset },
];
const refusal = async (run: () => Promise<unknown>): Promise<Any> => {
  try {
    await run();
  } catch (err) {
    return err;
  }
  return null;
};
const lines = (out: Any) => out.lines.map((l: Any) => [l.asset, l.amount]);
const names = (es: Any[]) => es.map((e) => [e.name, e.date, e.amount]);
const warnings = async (fyo: Any, name: string) =>
  ((await withFixedAssetWarnings(fyo, { schemaName: 'JournalEntry', name }))
    .fixedAssetWarnings ?? []) as Any[];
const entries = async (c: Company) =>
  Number((await c.knex('JournalEntry').count({ n: '*' }))[0].n);

company(
  'A: later months drafted first: each month asked again is drafted whole, with no later entry named',
  'fa5a',
  async (t, c, fyo) => {
    const march = await c.depreciation('2026-03');
    const april = await c.depreciation('2026-04');
    await c.depreciation('2026-05');
    await discard(c, march.journalEntry.name);
    await c.post(april.journalEntry.name);
    const again = await c.depreciation('2026-03');
    t.deepEqual(
      [lines(again), again.coveredLater, again.disposalDrafts],
      [[['TS-W', '2000000.00']], undefined, undefined],
      'March: 2,000,000, nothing left out'
    );
    t.notOk('words' in again.lines[0], 'whole: the line has nothing to add');
    t.deepEqual(
      await warnings(fyo, again.journalEntry.name),
      [],
      'its approval agrees'
    );
    const twice = await c.depreciation('2026-03');
    t.deepEqual(
      [twice.journalEntry, twice.lines, twice.coveredLater],
      [null, [], undefined],
      'asked twice: nothing, and nothing to name'
    );
  }
);

company(
  'A: a later entry holds part of the month: the rest is drafted and the entry named',
  'fa5b',
  async (t, c, fyo) => {
    await second(c);
    const april = await c.je('2026-04-30', byHand('2800000', 'TS-W'));
    const out = await c.depreciation('2026-03');
    const [b, w] = ['TS-B', 'TS-W'].map((a) =>
      out.lines.find((l: Any) => l.asset === a)
    );
    t.deepEqual(
      [b.amount, 'words' in b, w.amount, w.dueToDate, w.bookedBefore],
      ['1000000.00', false, '1200000.00', '2000000.00', '0.00'],
      'TS-B whole; TS-W 1,200,000 of 2,000,000'
    );
    t.deepEqual(
      [names(w.laterPosted), w.laterDrafts],
      [[[april, '2026-04-30', '2800000.00']], []],
      'the entry that holds the rest'
    );
    t.deepEqual(
      w.words,
      {
        en: `TS-W: 1,200,000 of the 2,000,000 due to 2026-03-31 is drafted. Entries dated later already hold the other 800,000: ${april} (2026-04-30, 2,800,000). If one of them books too much, have it corrected, then draft the month again.`,
        vi: `TS-W: lập 1.200.000 trong 2.000.000 còn phải khấu hao đến ngày 31/03/2026. 800.000 còn lại đã nằm trong các bút toán ghi ngày sau: ${april} (30/04/2026, 2.800.000). Nếu có bút toán ghi thừa thì cho sửa, rồi lập lại khấu hao tháng này.`,
      },
      'en and vi, word for word'
    );
    t.deepEqual(
      await warnings(fyo, out.journalEntry.name),
      [],
      'a fresh partial draft: its approval agrees'
    );
    const next = await c.depreciation('2026-04');
    t.deepEqual(
      lines(next),
      [['TS-B', '1000000.00']],
      'April: TS-W is complete'
    );
    // agent-dev S4-1, followed: April booked 800,000 too much; corrected,
    // March drafted again adds the rest.
    await c.cancel(april);
    await c.je('2026-04-30', byHand('2000000', 'TS-W'));
    t.deepEqual(
      lines(await c.depreciation('2026-03')),
      [['TS-W', '800000.00']],
      'corrected, then drafted again: the other 800,000'
    );
  }
);

company(
  'A: later entries hold the month, or more than the schedule: named, never silent, never "include" when over',
  'fa5d',
  async (t, c) => {
    await second(c);
    const covering = await c.draft('2026-04-30', byHand('4000000', 'TS-W'));
    const over = await c.je('2026-04-15', byHand('2500000', 'TS-B'));
    const before = await entries(c);
    const out = await c.depreciation('2026-03');
    t.deepEqual(
      [out.journalEntry, out.lines, await entries(c)],
      [null, [], before],
      'nothing is drafted'
    );
    t.deepEqual(
      out.coveredLater.map((a: Any) => [
        a.asset,
        a.dueToDate,
        a.aboveSchedule,
        names(a.laterDrafts),
        names(a.laterPosted),
      ]),
      [
        [
          'TS-B',
          '1000000.00',
          '500000.00',
          [],
          [[over, '2026-04-15', '2500000.00']],
        ],
        [
          'TS-W',
          '2000000.00',
          '0.00',
          [[covering, '2026-04-30', '4000000.00']],
          [],
        ],
      ],
      'both named with their entries'
    );
    t.deepEqual(
      out.coveredLater.map((a: Any) => a.words),
      [
        {
          en: `Nothing is drafted for TS-B for 2026-03: with the entries dated later, its depreciation is 500,000 above its schedule: ${over} (2026-04-15, 2,500,000). Check those entries.`,
          vi: `Không lập khấu hao tháng 03/2026 cho TS-B: với các bút toán ghi ngày sau, số đã ghi vượt lịch khấu hao 500.000: ${over} (15/04/2026, 2.500.000). Hãy kiểm tra các bút toán đó.`,
        },
        {
          en: `Nothing is drafted for TS-W for 2026-03: the entries dated later already include it: ${covering} (2026-04-30, 4,000,000, a draft).`,
          vi: `Không lập khấu hao tháng 03/2026 cho TS-W: các bút toán ghi ngày sau đã gồm khấu hao tháng này: ${covering} (30/04/2026, 4.000.000, bản nháp).`,
        },
      ],
      'en and vi, word for word'
    );
  }
);

company(
  'C1: core-dev’s five steps: March is not drafted on top of an entry after the disposal, in the same month',
  'fa5e',
  async (t, c) => {
    // Step 2 needs March out of the drafts: today's guard refuses it so.
    const march = (await c.depreciation('2026-03')).journalEntry.name;
    t.equal(
      (await refusal(() => dispose(c, '2026-04-15')))?.details?.assetCode,
      'DEPRECIATION_DRAFT_PENDING',
      'the disposal beside March’s draft: refused by today’s guard'
    );
    await c.post(march);
    const disposal = await dispose(c, '2026-04-15');
    await c.cancel(march);
    // Step 4: the tool now leaves the asset out (C2).
    const april = await c.depreciation('2026-04');
    t.deepEqual(
      [april.journalEntry, april.lines, april.disposalDrafts],
      [
        null,
        [],
        [
          {
            asset: 'TS-W',
            name: 'Máy Mẫu W',
            disposal: { entry: disposal, date: '2026-04-15' },
            words: {
              en: `Nothing is drafted for TS-W for 2026-04: its disposal draft ${disposal}, dated 2026-04-15, books its depreciation to that date. If the disposal isn't going ahead, discard that draft and draft 2026-04 again.`,
              vi: `Không lập khấu hao tháng 04/2026 cho TS-W: bản nháp ghi giảm ${disposal} ngày 15/04/2026 đã ghi khấu hao của tài sản đến ngày đó. Nếu không ghi giảm nữa, hãy hủy bản nháp đó rồi lập lại khấu hao tháng 04/2026.`,
            },
          },
        ],
      ],
      'April: TS-W left out and named with its disposal draft, en and vi'
    );
    const back = await c.depreciation('2026-03');
    t.deepEqual(
      lines(back),
      [['TS-W', '2000000.00']],
      'March asked with the disposal draft alone: 2,000,000, up to the 3,000,000 at 15 April'
    );
    await discard(c, back.journalEntry.name);
    // The 3,000,000 today's drafting made on 30 April, as a draft by hand.
    const late = await c.draft('2026-04-30', byHand('3000000', 'TS-W'));
    const again = await c.depreciation('2026-03');
    t.deepEqual(
      [
        again.journalEntry,
        again.coveredLater.map((a: Any) => [
          a.asset,
          a.dueToDate,
          a.aboveSchedule,
          a.laterDrafts.map((e: Any) => e.name),
        ]),
      ],
      [null, [['TS-W', '2000000.00', '1000000.00', [disposal, late]]]],
      'step 5: 4,000,000 against the 3,000,000 at the disposal: nothing drafted'
    );
  }
);

company(
  'C1: the other order: a disposal after April’s draft, or April posted, is refused by today’s guards',
  'fa5f',
  async (t, c) => {
    const april = await c.draft('2026-04-30', byHand('2000000', 'TS-W'));
    t.equal(
      (await refusal(() => dispose(c, '2026-04-15')))?.details?.assetCode,
      'DEPRECIATION_DRAFT_PENDING',
      'April drafted'
    );
    await c.post(april);
    t.equal(
      (await refusal(() => dispose(c, '2026-04-15')))?.details?.assetCode,
      'DEPRECIATION_AFTER_DISPOSAL',
      'April posted'
    );
  }
);

company(
  'C1, E2: two disposal drafts: the earliest date holds the schedule; a posted one behind a draft still refuses',
  'fa5g',
  async (t, c, fyo) => {
    const march = await c.je('2026-03-31', byHand('2000000', 'TS-W'));
    await c.je('2026-04-15', byHand('1000000', 'TS-W'));
    // No catch-up line, so today's guard lets a second disposal be drafted.
    const first = await dispose(c, '2026-04-15');
    const other = await dispose(c, '2026-05-31');
    const due = async () => {
      const asset = (await fixedAssets(fyo)).find((a) => a.name === 'TS-W')!;
      return depreciationDue(
        fyo,
        asset,
        '2026-03-31',
        await assetMatchBook(fyo)
      );
    };
    const d = await due();
    t.deepEqual(
      [d.laterDisposal?.entry, d.laterPostedDisposal],
      [first, null],
      'the earliest; neither is posted'
    );
    await c.post(other);
    await c.cancel(march);
    const e = await due();
    t.deepEqual(
      [e.laterDisposal?.entry, e.laterPostedDisposal?.entry],
      [first, other],
      'the draft is earlier; the posted one is known too'
    );
    const mayEnd = await depreciationDue(
      fyo,
      (await fixedAssets(fyo)).find((a) => a.name === 'TS-W')!,
      '2026-05-31',
      await assetMatchBook(fyo)
    );
    t.deepEqual(
      mayEnd.skip,
      { reason: 'disposed', disposal: { entry: other, date: '2026-05-31' } },
      'in May both are past: the posted one says it is disposed of'
    );
    // 1,000,000 + 3,000,000 catch-up against the 3,000,000 at 15 April.
    t.equal(e.missing.float, -1000000, 'every entry against 15 April');
    await discard(c, first);
    const refused = await refusal(() => c.depreciation('2026-03'));
    t.equal(
      refused?.details?.assetCode,
      'DEPRECIATION_BEFORE_DISPOSAL',
      'the draft gone, March missing before the posted one: refused'
    );
  }
);

company(
  'P: a posted disposal dated later: missing depreciation refuses the whole month and leaves nothing',
  'fa5h',
  async (t, c) => {
    await second(c);
    const march = await c.je('2026-03-31', byHand('2000000', 'TS-W'));
    const disposal = await dispose(c, '2026-04-15');
    await c.post(disposal);
    await c.cancel(march);
    const before = await entries(c);
    const err = await refusal(() => c.depreciation('2026-03'));
    t.deepEqual(
      [err?.code, err?.details?.assetCode, err?.details?.field],
      ['BUSINESS_RULE_VIOLATION', 'DEPRECIATION_BEFORE_DISPOSAL', 'month'],
      'the refusal'
    );
    t.deepEqual(
      err?.details?.assets,
      [
        {
          asset: 'TS-W',
          name: 'Máy Mẫu W',
          missing: '2000000.00',
          disposal: { entry: disposal, date: '2026-04-15' },
        },
      ],
      'the asset, what is missing, its disposal'
    );
    t.deepEqual(
      err?.details?.words,
      {
        en: `Depreciation for 2026-03 was not drafted for any asset. Depreciation is missing for an asset that was disposed of later: TS-W (2,000,000 missing, disposed of on 2026-04-15 by ${disposal}). Adding it now would make that disposal's gain or loss wrong. Have an accountant cancel the disposal; then draft 2026-03, have it approved and posted, and draft the disposal again.`,
        vi: `Chưa lập khấu hao tháng 03/2026 cho tài sản nào. Có tài sản còn thiếu khấu hao tháng này nhưng đã được ghi giảm sau đó: TS-W (còn thiếu 2.000.000, đã ghi giảm ngày 15/04/2026 bởi ${disposal}). Ghi thêm khấu hao lúc này sẽ làm sai lãi hoặc lỗ của lần ghi giảm. Hãy nhờ kế toán hủy bút toán ghi giảm; rồi lập khấu hao tháng 03/2026, cho duyệt và ghi sổ, rồi lập lại bút toán ghi giảm.`,
      },
      'en and vi, word for word'
    );
    t.equal(await entries(c), before, 'TS-B was due too: nothing was drafted');
    // Followed: the disposal cancelled, March drafted, the disposal again.
    await c.cancel(disposal);
    const out = await c.depreciation('2026-03');
    t.deepEqual(
      lines(out),
      [
        ['TS-B', '1000000.00'],
        ['TS-W', '2000000.00'],
      ],
      'the way out: March is drafted'
    );
    // agent-dev S3-1: March is posted before the disposal is drafted again.
    const early = await refusal(() => dispose(c, '2026-04-15'));
    t.equal(
      early?.details?.assetCode,
      'DEPRECIATION_DRAFT_PENDING',
      'the disposal waits while March is a draft'
    );
    await c.post(out.journalEntry.name);
    t.ok(await dispose(c, '2026-04-15'), 'March posted: it is drafted again');
  }
);

company(
  'P: a posted disposal whose catch-up holds the month refuses nothing',
  'fa5i',
  async (t, c) => {
    await second(c);
    await c.post(await dispose(c, '2026-04-15'));
    const out = await c.depreciation('2026-03');
    t.deepEqual(
      [
        lines(out),
        out.coveredLater.map((a: Any) => [a.asset, a.aboveSchedule]),
      ],
      [[['TS-B', '1000000.00']], [['TS-W', '0.00']]],
      'TS-B drafted, TS-W named'
    );
    const april = await c.depreciation('2026-04');
    t.deepEqual(
      [lines(april), april.disposalDrafts, april.coveredLater],
      [[['TS-B', '1000000.00']], undefined, undefined],
      'April: disposed of, as today'
    );
  }
);

company(
  'W: an older draft made short by a later month: warned, and drafted again it ends on the schedule',
  'fa5j',
  async (t, c, fyo) => {
    const april = await c.draft('2026-04-30', byHand('2000000', 'TS-W'));
    // What drafting March gave before this round: 2,000,000 less 1,500,000.
    const old = await c.draft('2026-03-31', byHand('500000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
    const [w, ...rest] = await warnings(fyo, old);
    t.deepEqual(
      [w.code, w.drafted, w.due, w.heldLater, rest.length],
      ['DEPRECIATION_BASIS_CHANGED', '500000.00', '2000000.00', '0.00', 0],
      'short: 2,000,000 is what drafting gives'
    );
    t.ok(
      w.words.en.includes(
        'have this draft discarded, then draft the month again'
      ) && !w.words.en.includes('later drafts too'),
      `only this draft is discarded: ${w.words.en}`
    );
    await discard(c, old);
    const out = await c.depreciation('2026-03');
    t.deepEqual(lines(out), [['TS-W', '2000000.00']], 'followed: March whole');
    t.deepEqual(
      [
        await warnings(fyo, out.journalEntry.name),
        (await c.depreciation('2026-04')).journalEntry,
      ],
      [[], null],
      `no warning; April (${april}) left alone and complete`
    );
  }
);

company(
  'W: an older draft made too large by a later reversal is warned too',
  'fa5k',
  async (t, c, fyo) => {
    await c.je('2026-03-31', byHand('2000000', 'TS-W'));
    await c.je('2026-05-10', reversal('2000000', 'TS-W'));
    // What drafting April gave before this round: 4,000,000 less a net 0.
    const old = await c.draft('2026-04-30', byHand('4000000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
    const [w] = await warnings(fyo, old);
    t.deepEqual(
      [w?.drafted, w?.due, w?.heldLater],
      ['4000000.00', '2000000.00', '0.00'],
      'April is 2,000,000'
    );
    await discard(c, old);
    const out = await c.depreciation('2026-04');
    t.deepEqual(lines(out), [['TS-W', '2000000.00']], 'drafted again: right');
    t.deepEqual(await warnings(fyo, out.journalEntry.name), [], 'no warning');
  }
);

company(
  'W: a month complete by its own date is said so, whatever later months hold',
  'fa5n',
  async (t, c, fyo) => {
    await c.je('2026-03-31', byHand('2000000', 'TS-W'));
    await c.je('2026-04-30', byHand('2500000', 'TS-W'));
    const old = await c.draft('2026-03-31', byHand('2000000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
    const [w] = await warnings(fyo, old);
    t.deepEqual(
      [w?.due, w?.heldLater, w?.schedule, w?.bookedOrDrafted],
      ['0.00', '0.00', '2000000.00', '2000000.00'],
      'March is booked: April’s 500,000 too many is not March’s cause'
    );
    t.ok(
      w.words.en.includes('its schedule needs nothing more to 2026-03-31') &&
        !w.words.en.includes('Check those later entries first'),
      w.words.en
    );
  }
);

company(
  'W, E1: a later entry that books too much is named as the cause, first to be checked',
  'fa5l',
  async (t, c, fyo) => {
    const march = (await c.depreciation('2026-03')).journalEntry.name;
    const april = (await c.depreciation('2026-04')).journalEntry.name;
    t.deepEqual(
      [await warnings(fyo, march), await warnings(fyo, april)],
      [[], []],
      'drafted ahead in order: no warning'
    );
    const may = await c.je('2026-05-31', byHand('3000000', 'TS-W'));
    const [w] = await warnings(fyo, march);
    t.deepEqual(
      [w?.drafted, w?.due, w?.heldLater, names(w?.laterPosted ?? [])],
      [
        '2000000.00',
        '1000000.00',
        '1000000.00',
        [[may, '2026-05-31', '3000000.00']],
      ],
      'March: May leaves room for 1,000,000'
    );
    t.ok(
      w.words.en.startsWith(
        'TS-W: this draft books 2,000,000, but on the books as they are now it needs 1,000,000: 2,000,000 is due to 2026-03-31, and depreciation dated later (named below) already holds 1,000,000 of it.'
      ) &&
        w.words.en.includes(
          'Check those later entries first: if one of them books too much, have it corrected, and this draft may be right as it is.'
        ) &&
        w.words.en.includes(may),
      `en: ${w.words.en}`
    );
    t.ok(
      w.words.vi.startsWith(
        'TS-W: bản nháp này ghi 2.000.000, nhưng theo sổ sách hiện tại chỉ cần ghi 1.000.000: đến ngày 31/03/2026 còn 2.000.000, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm 1.000.000 trong số đó.'
      ) &&
        w.words.vi.includes(
          'Trước hết hãy kiểm tra các bút toán ghi ngày sau: nếu có bút toán ghi thừa thì cho sửa, và bản nháp này có thể vẫn đúng.'
        ),
      `vi: ${w.words.vi}`
    );
    t.ok(
      w.words.en.endsWith(
        "the month drafted again takes it into account. Don't approve it yet. Check those later entries first: if one of them books too much, have it corrected, and this draft may be right as it is. Only if it still isn't right after that: reject the request, have this draft discarded, then draft the month again; the new draft is checked again."
      ),
      `en: rejected only if it isn't right after the check: ${w.words.en}`
    );
    t.ok(
      w.words.vi.endsWith(
        'các bút toán đó sẽ được tính đến. Khoan duyệt bản nháp này. Trước hết hãy kiểm tra các bút toán ghi ngày sau: nếu có bút toán ghi thừa thì cho sửa, và bản nháp này có thể vẫn đúng. Chỉ khi sau đó bản nháp vẫn chưa đúng: từ chối yêu cầu, cho hủy bản nháp này, rồi lập lại khấu hao tháng; bản nháp mới sẽ được kiểm tra lại.'
      ),
      `vi: the same: ${w.words.vi}`
    );
    // With an entry naming no asset, the open later draft is in the way too.
    const unnamed = await c.je('2026-03-20', byHand('500000'));
    const both = (await warnings(fyo, march)).find(
      (x) => x.code === 'DEPRECIATION_BASIS_CHANGED'
    );
    t.ok(
      both.words.en.includes(
        "Only if it still isn't right after that: reject the request (rejecting doesn't discard the draft); have this draft discarded (while it is open, it blocks matching), and those later drafts too;"
      ) &&
        both.words.vi.includes(
          'Chỉ khi sau đó bản nháp vẫn chưa đúng: từ chối yêu cầu (từ chối không hủy bản nháp); cho hủy bản nháp này'
        ) &&
        !both.words.en.includes('To settle it:') &&
        !both.words.vi.includes('Cách xử lý:'),
      `the same condition where later drafts go too: ${both.words.en}`
    );
    await c.cancel(unnamed);
    await c.cancel(may);
    t.deepEqual(
      [await warnings(fyo, march), await warnings(fyo, april)],
      [[], []],
      'May corrected: both drafts were right as they are'
    );
    const all = await c.je('2026-05-31', byHand('4000000', 'TS-W'));
    const over = await c.je('2026-05-20', byHand('500000', 'TS-W'));
    const [z] = await warnings(fyo, march);
    t.ok(
      z.due === '-500000.00' &&
        z.heldLater === '2500000.00' &&
        z.words.en.includes(
          'it needs nothing more: 2,000,000 is due to 2026-03-31, but with the depreciation dated later (named below) it is already 500,000 above its schedule.'
        ) &&
        z.words.vi.includes('thì số đã ghi vượt lịch khấu hao 500.000.'),
      `over, with ${over}: ${z.words.en}`
    );
    await c.cancel(over);
    const [y] = await warnings(fyo, march);
    t.ok(
      y.due === '0.00' &&
        y.words.en.includes('already holds all of it.') &&
        y.words.vi.includes('đã gồm toàn bộ số đó.'),
      `exactly held, by ${all}: ${y.words.en}`
    );
  }
);

company(
  'W: a draft dated on or after the asset’s disposal draft is warned with it',
  'fa5m',
  async (t, c, fyo) => {
    const disposal = await dispose(c, '2026-04-15');
    const april = await c.draft('2026-04-30', byHand('1000000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
    const [w] = await warnings(fyo, april);
    t.deepEqual(
      [w?.reason, w?.disposal, w?.due],
      ['disposalDrafted', { entry: disposal, date: '2026-04-15' }, '0.00'],
      'the disposal draft'
    );
    t.ok(
      w.words.en.includes(
        `its disposal is drafted for 2026-04-15 (${disposal}), and that draft books its depreciation to that date`
      ) &&
        w.words.vi.includes(
          `việc ghi giảm tài sản đã được lập nháp cho ngày 15/04/2026 (${disposal})`
        ),
      `never "was disposed of": ${w.words.en}`
    );
  }
);

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});

test('fa5: the approval tools describe the warnings as their words now say (agent-dev S3-2)', (t) => {
  for (const { name, description: d } of [requestApproval, getApprovalTool]) {
    t.ok(
      d.includes('`heldLater`') &&
        d.includes('the month drafted again takes them into account') &&
        d.includes(
          'discarded too only when entries naming no asset must be matched first'
        ),
      `${name}: heldLater, and when later drafts go too`
    );
    t.notOk(
      /accountant decides first|no simple redraft/.test(d),
      `${name}: no accountant step`
    );
  }
  t.end();
});
