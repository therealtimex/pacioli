/**
 * Pacioli (issue 329): Vietnam's year start after a second close. The
 * entries of the fiscal year's first day together move last year's result
 * from 4212 to 4211, so closing a corrected year again drafts the
 * difference, or nothing; before, it moved the whole amount once more.
 *
 * Every company goes through the tools, approvals and postings. Balances
 * are credit − debit. Synthetic names and amounts only (rule 9).
 */
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-yearstart-0123456789';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'yearstart-agent',
      reason: 'year start test',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
    try {
      await fn();
    } catch (e) {
      return e;
    }
    return null;
  };
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const post = async (names: string[]) => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length) {
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
    }
    return req.batch;
  };
  /** A year's income and expense, posted. */
  const year = async (
    tag: string,
    dates: [string, string],
    income: string,
    expense: string,
    codes: { income: string; expense: string; cash: string }
  ) => {
    const a = await je(dates[0], `${tag}-IN`, [
      { account: codes.cash, debit: income },
      { account: codes.income, credit: income },
    ]);
    const b = await je(dates[1], `${tag}-EX`, [
      { account: codes.expense, debit: expense },
      { account: codes.cash, credit: expense },
    ]);
    await post([a, b]);
  };
  /** Balance (credit − debit) of the account with `code`, rows dated ≤ upTo. */
  const credit = async (code: string, upTo: string) => {
    const acc = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: code },
      })) as Any[]
    )[0].name as string;
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { account: acc, reverted: false },
    })) as Any[];
    let n = 0;
    for (const r of rows) {
      if (String(r.date).slice(0, 10) > upTo) continue;
      n += Number(r.credit ?? 0) - Number(r.debit ?? 0);
    }
    return n;
  };
  return { read, write, refused, je, post, year, credit };
}

const CODES = { income: '5113-05', expense: '64227', cash: '1111' };

function company(tag: string, codes = CODES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = helpers(fyo, tag);
  const close = (toDate: string, more: Any = {}): Promise<Any> =>
    h.write('create_draft_closing_entries', { toDate, ...more });
  const names = (out: Any) => (out.drafts as Any[]).map((d) => String(d.name));
  const postClose = async (toDate: string, more: Any = {}) => {
    const out = await close(toDate, more);
    await h.post(names(out));
    return out;
  };
  const only = (toDate: string, more: Any = {}) =>
    close(toDate, { yearStartOnly: true, ...more });
  /** The close, its year start discarded. */
  const closeWithout = async (toDate: string) => {
    const out = await close(toDate);
    const start = (out.entries as Any[]).find((e) => e.purpose === 'yearStart');
    const name = String(start.journalEntry.name);
    await h.write('discard_draft', { schemaName: 'JournalEntry', name });
    await h.post(names(out).filter((n) => n !== name));
  };
  /** An entry by hand from 4212 to 4211. */
  const hand = async (date: string, amount: number, ref = 'HAND') => {
    const n = String(Math.abs(amount));
    const [from, to] = amount > 0 ? ['4212', '4211'] : ['4211', '4212'];
    const name = await h.je(date, ref, [
      { account: from, debit: n },
      { account: to, credit: n },
    ]);
    await h.post([name]);
    return name;
  };
  /** More profit (or less) in a year that is closed. */
  const correct = async (date: string, amount: number) => {
    const n = String(Math.abs(amount));
    const lines =
      amount > 0
        ? [
            { account: codes.cash, debit: n },
            { account: codes.income, credit: n },
          ]
        : [
            { account: codes.expense, debit: n },
            { account: codes.cash, credit: n },
          ];
    await h.post([await h.je(date, `FIX${amount}`, lines)]);
  };
  const on = async (day: string) => [
    await h.credit('4211', day),
    await h.credit('4212', day),
  ];
  const check = (fromDate: string, toDate: string): Promise<Any> =>
    h.read('get_period_close_check', { fromDate, toDate });
  const start = (out: Any) =>
    out.yearStart?.skipped
      ? out.yearStart.skipped.code
      : out.yearStart
      ? [out.yearStart.amount, out.yearStart.direction]
      : null;
  const remarks = async (name: string) => {
    const doc = await fyo.doc.getDoc('JournalEntry', name, {
      skipDocumentCache: true,
    });
    return [String(doc.userRemark), String(doc.remarkEn)];
  };
  return {
    ...h,
    fyo,
    close,
    names,
    postClose,
    only,
    closeWithout,
    hand,
    correct,
    on,
    check,
    start,
    remarks,
  };
}
type Company = ReturnType<typeof company>;

/** Issue 349: what was wrong on the period's last day. */
const onDay = (check: Any): unknown[][] =>
  (check.yearStart.onToDate ?? []).map((o: Any) => [
    o.kind,
    o.moved,
    o.right,
    o.off,
    o.entries.map((e: Any) => e.date),
    o.since,
    o.by?.map((e: Any) => e.date),
  ]);
/** What is still to move today, and why it isn't all that was off. */
const left = (check: Any): unknown[][] =>
  (check.yearStart.onToDate ?? []).map((o: Any) => [
    o.date,
    o.stillToMove,
    o.evened,
    o.byMoved,
  ]);
/** The year starts it names. */
const offOn = (check: Any): string[] =>
  (check.yearStart.onToDate ?? []).map((o: Any) => o.date);
const reason = (e: Any) => e?.details?.closingCode ?? e?.message ?? e;

/** One made-up company of Circular 133, a calendar year from 2025. */
function scenario(
  tag: string,
  title: string,
  run: (t: Test, c: Company) => Promise<void>,
  profit: [string, string] | null = ['1000000', '400000']
) {
  const c = company(tag);
  setupVnTestFyo(c.fyo, `${tag}.spec.ts`, { fiscalYear: 2025 });
  test(title, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    if (profit)
      await c.year('Y25', ['2025-03-10', '2025-04-10'], ...profit, CODES);
    await run(t, c);
  });
  test(`${tag}: closed`, async () => {
    await closeTestFyo(c.fyo, `${tag}.spec.ts`);
  });
}

/* ================================================================== */
/* A year corrected and closed again                                   */
/* ================================================================== */

async function closedAgain(
  t: Test,
  c: Company,
  d: { end: string; first: string; month: [string, string] }
) {
  const first = await c.postClose(d.end);
  t.deepEqual(
    [c.start(first), await c.on(d.first), first.yearStart.before],
    [['600000.00', 'profit'], [600000, 0], undefined],
    'closed once: 600,000 moved'
  );
  const [old] = c.names(first).slice(-1);

  await c.correct(d.end, 10000);
  const second = await c.postClose(d.end);
  t.deepEqual(
    [c.start(second), await c.on(d.first)],
    [
      ['10000.00', 'profit'],
      [610000, 0],
    ],
    '610,000 now: 10,000 more, not 610,000 again'
  );
  t.deepEqual(
    second.yearStart.before,
    { moved: '600000.00', entries: [old], together: '610000.00' },
    'the answer: moved before, by which entry, and together'
  );
  t.ok(
    /filed already, ask your accountant/.test(second.yearStart.notes.join()),
    'and what to ask when the statements are filed'
  );
  const [vi, en] = await c.remarks(c.names(second).slice(-1)[0]);
  t.ok(
    vi.includes(`đã kết chuyển 600.000 (${old}), số đúng là 610.000`),
    `the approver reads it: ${vi}`
  );
  t.ok(
    en.includes(
      `600,000 was moved already (${old}), the right amount is 610,000`
    ),
    `and in English: ${en}`
  );

  await c.correct(d.end, -610000);
  const third = await c.postClose(d.end);
  t.deepEqual(
    [c.start(third), third.yearStart.before.entries.length],
    [['610000.00', 'loss'], 2],
    'no profit left: 610,000 back'
  );
  t.deepEqual(await c.on(d.first), [0, 0], 'nothing moved in all');

  await c.correct(d.end, -200000);
  t.deepEqual(
    [c.start(await c.postClose(d.end)), await c.on(d.first)],
    [
      ['200000.00', 'loss'],
      [-200000, 0],
    ],
    'a loss of 200,000'
  );
  await c.correct(d.end, 500000);
  t.deepEqual(
    [c.start(await c.postClose(d.end)), await c.on(d.first)],
    [
      ['500000.00', 'profit'],
      [300000, 0],
    ],
    'a profit of 300,000 again'
  );
  const check = await c.check(...d.month);
  t.deepEqual(
    [check.yearStart, check.ready],
    [{ missing: [] }, true],
    'month end: nothing to say'
  );
}

scenario('ysa133', 'Circular 133: a year closed again', (t, c) =>
  closedAgain(t, c, {
    end: '2025-12-31',
    first: '2026-01-01',
    month: ['2026-01-01', '2026-01-31'],
  })
);

const april = company('ysa99', {
  income: '5113',
  expense: '6422',
  cash: '1111',
});
test('Circular 99, a year from 1 April: closed again', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(april.fyo, {
      companyName: 'Công ty TNHH Mẫu Năm Tài Chính',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      organizationType: 'tt99',
      fiscalYearStart: '2025-04-01',
      fiscalYearEnd: '2026-03-31',
    } as Any),
    april.fyo
  );
  await april.year('F1', ['2025-06-10', '2025-07-10'], '1000000', '400000', {
    income: '5113',
    expense: '6422',
    cash: '1111',
  });
  await closedAgain(t, april, {
    end: '2026-03-31',
    first: '2026-04-01',
    month: ['2026-04-01', '2026-04-30'],
  });
  await closeTestFyo(april.fyo, 'ysa99.spec.ts');
});

scenario(
  'ysasame',
  'corrected between two costs, the profit unchanged: no year start',
  async (t, c) => {
    await c.postClose('2025-12-31');
    const fix = await c.je('2025-12-30', 'FIX', [
      { account: '642290', debit: '100000' },
      { account: '64227', credit: '100000' },
    ]);
    await c.post([fix]);
    const again = await c.postClose('2025-12-31');
    t.deepEqual(
      [(again.entries as Any[]).map((e) => e.purpose), again.yearStart],
      [['expense'], undefined],
      'only the costs are closed'
    );
    t.deepEqual(await c.on('2026-01-01'), [600000, 0], '600,000, once');
    const e = await c.refused(() => c.only('2025-12-31'));
    t.equal(reason(e), 'CLOSING_DRAFT_EXISTS', `nothing left: ${e?.message}`);
  }
);

/* ================================================================== */
/* An entry made by hand                                                */
/* ================================================================== */

scenario(
  'ysahand',
  'made by hand on the first day: it counts',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    const name = await c.hand('2026-01-01', 600000);
    const check = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [check.yearStart, check.ready],
      [{ missing: [] }, true],
      'month end no longer calls it missing'
    );
    const e = await c.refused(() => c.only('2025-12-31'));
    t.ok(
      reason(e) === 'CLOSING_DRAFT_EXISTS' && e.message.includes(name),
      `not drafted again: ${e?.message}`
    );
    await c.correct('2025-12-31', 10000);
    // One made by hand that waits: named, and no second one beside it.
    const waits = await c.je('2026-01-01', 'WAITS', [
      { account: '4212', debit: '10000' },
      { account: '4211', credit: '10000' },
    ]);
    const out = await c.close('2025-12-31');
    t.ok(
      c.start(out) === 'CLOSING_DRAFT_EXISTS' &&
        out.yearStart.skipped.message.includes(waits),
      `a draft that waits is named: ${out.yearStart?.skipped?.message}`
    );
    await c.post([...c.names(out), waits]);
    t.deepEqual(await c.on('2026-01-01'), [610000, 0], '610,000');
  }
);

scenario(
  'ysaten',
  'made by hand on 10 January, the right amount: it counts',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await c.hand('2026-01-10', 600000);
    const check = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [check.yearStart, check.ready],
      [{ missing: [] }, true],
      'silent'
    );
    t.equal(
      reason(await c.refused(() => c.only('2025-12-31'))),
      'CLOSING_DRAFT_EXISTS',
      'not drafted again'
    );
    await c.correct('2025-12-31', 10000);
    const out = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(out), await c.on('2026-01-10')],
      [
        ['10000.00', 'profit'],
        [610000, 0],
      ],
      'the year corrected: 10,000 more'
    );
    t.deepEqual(
      (await c.check('2026-01-01', '2026-01-31')).yearStart,
      { missing: [] },
      'the two together are right: silent'
    );
  }
);

scenario(
  'ysaask',
  'made by hand on 10 January, another amount: the accountant is asked',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    const name = await c.hand('2026-01-10', 250000);
    const check = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [
        check.yearStart.missing,
        check.yearStart.wrong,
        check.yearStart.askAccountant.map((a: Any) => [
          a.date,
          a.stillToMove,
          a.entries[0].name,
          a.entries[0].date,
          a.entries[0].amount,
        ]),
        check.ready,
      ],
      [
        [],
        undefined,
        [['2026-01-01', '600000.00', name, '2026-01-10', '250000.00']],
        true,
      ],
      'month end asks, a reminder'
    );
    const e = await c.refused(() => c.only('2025-12-31'));
    t.ok(
      reason(e) === 'CLOSING_YEAR_START_UNSURE' && e.message.includes(name),
      `not drafted: ${e?.message}`
    );
    await c.correct('2025-12-31', 10000);
    const out = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(out), c.names(out).length],
      ['CLOSING_YEAR_START_UNSURE', 2],
      'the close: the rest is drafted, the year start is not'
    );

    const bad = await c.refused(() =>
      c.only('2025-12-31', { notYearStart: ['JV-none'] })
    );
    t.equal(reason(bad), 'CLOSING_YEAR_START_NOT_AN_ENTRY', bad?.message);
    const alone = await c.refused(() =>
      c.close('2025-12-31', { notYearStart: [name] })
    );
    t.equal(alone?.code, 'VALIDATION_ERROR', alone?.message);

    const said = await c.only('2025-12-31', { notYearStart: [name] });
    const [vi] = await c.remarks(c.names(said)[0]);
    t.ok(
      vi.includes(`không tính ${name}`),
      `the approver reads which one is left out: ${vi}`
    );
    t.deepEqual(c.start(said), ['610000.00', 'profit'], 'at their word');
    await c.post(c.names(said));
    const after = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [
        after.yearStart.wrong,
        after.yearStart.askAccountant,
        after.yearStart.alsoMoved.map((a: Any) => a.entries[0].name),
        after.ready,
      ],
      [undefined, undefined, [name], true],
      'the first day alone is right: only the reminder is left'
    );
  }
);

scenario(
  'ysaword',
  'the exact amount on 10 January, and the accountant says it is not it',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    const name = await c.hand('2026-01-10', 600000);
    const out = await c.only('2025-12-31', { notYearStart: [name] });
    await c.post(c.names(out));
    t.deepEqual(
      [c.start(out), await c.on('2026-01-01')],
      [
        ['600000.00', 'profit'],
        [600000, 0],
      ],
      'drafted and posted at their word'
    );
    const { yearStart } = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [yearStart.wrong, yearStart.alsoMoved.length],
      [undefined, 1],
      'the first day is right; the reminder stays'
    );
    await c.correct('2025-12-31', 10000);
    const again = await c.postClose('2025-12-31');
    t.equal(
      c.start(again),
      'CLOSING_YEAR_START_UNSURE',
      'the year corrected: asked again, never 590,000 back'
    );
    const rest = await c.only('2025-12-31', { notYearStart: [name] });
    await c.post(c.names(rest));
    t.deepEqual(
      [c.start(rest), await c.on('2026-01-01')],
      [
        ['10000.00', 'profit'],
        [610000, 0],
      ],
      'at their word: 10,000'
    );
  }
);

scenario(
  'ysafirst',
  'an entry of the first day can’t be left out',
  async (t, c) => {
    const own = c.names(await c.postClose('2025-12-31')).slice(-1)[0];
    const e = await c.refused(() =>
      c.only('2025-12-31', { notYearStart: [own] })
    );
    t.ok(
      reason(e) === 'CLOSING_YEAR_START_NOT_AN_ENTRY' &&
        /always counts/.test(e.message),
      `the close's own: ${e?.message}`
    );
    const hand = await c.hand('2026-01-01', 250000);
    const e2 = await c.refused(() =>
      c.only('2025-12-31', { notYearStart: [hand] })
    );
    t.ok(/always counts/.test(String(e2?.message)), `by hand: ${e2?.message}`);
    // Nor by a draft whose text says so.
    const account = async (code: string) =>
      (
        (await c.fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: code },
        })) as Any[]
      )[0].name as string;
    const doc = c.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Closing Entry',
      date: '2026-01-01',
      userRemark: `synthetic; không tính ${own}, ${hand}`,
      accounts: [
        { account: await account('4212'), debit: 600000, credit: 0 },
        { account: await account('4211'), debit: 0, credit: 600000 },
      ],
    });
    await doc.sync();
    const e3 = await c.refused(() => c.post([String(doc.name)]));
    t.ok(/still to move/.test(String(e3?.message)), `refused: ${e3?.message}`);
  }
);

scenario(
  'ysadays',
  'moved on two days: judged on the period’s last day, never when unsure',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await c.hand('2026-01-01', 500000);
    await c.hand('2026-01-10', 60000, 'OTHER');
    const unsure = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [unsure.ready, unsure.yearStart.askAccountant.length],
      [true, 1],
      '560,000 for 600,000: asked, no block'
    );
    await c.hand('2026-01-12', 40000, 'REST');
    const whole = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [whole.ready, whole.yearStart],
      [true, { missing: [] }],
      'exactly 600,000 on 12 January: silent'
    );
    const early = await c.check('2026-01-01', '2026-01-05');
    t.equal(early.ready, false, 'on 5 January 4211 has 500,000: not ready');
    t.deepEqual(
      [early.notReady, early.yearStart.wrong, onDay(early)],
      [
        ['yearStart'],
        undefined,
        [
          [
            'wrong',
            '500000.00',
            '600000.00',
            '100000.00',
            ['2026-01-01'],
            'entry',
            ['2026-01-10', '2026-01-12'],
          ],
        ],
      ],
      'issue 349: it says why, and that the entries of 10 and 12 January set it right'
    );
  }
);

scenario(
  'ysamixed',
  'only an entry with both 4212 and 4211 can be a year start',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await c.post([
      await c.je('2026-01-01', 'TAX', [
        { account: '4211', debit: '50000' },
        { account: '3334', credit: '50000' },
      ]),
      await c.je('2026-01-20', 'DIV', [
        { account: '4211', debit: '70000' },
        { account: '3388-05', credit: '70000' },
      ]),
      // Out of both, into neither.
      await c.je('2026-01-01', 'BOTH', [
        { account: '4211', debit: '10000' },
        { account: '4212', debit: '20000' },
        { account: '3388-05', credit: '30000' },
      ]),
    ]);
    const check = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      check.yearStart,
      {
        missing: [
          {
            fiscalYearEnd: '2025-12-31',
            date: '2026-01-01',
            amount: '600000.00',
          },
        ],
      },
      'a tax of earlier years and distributions: neither counted nor asked'
    );
    const mixed = await c.je('2026-01-01', 'MIXED', [
      { account: '4212', debit: '600000' },
      { account: '4211', credit: '500000' },
      { account: '3334', credit: '100000' },
    ]);
    await c.post([mixed]);
    const e = await c.refused(() => c.only('2025-12-31'));
    t.ok(
      reason(e) === 'CLOSING_YEAR_START_UNSURE' && e.message.includes(mixed),
      `both, with another account: asked: ${e?.message}`
    );
    await c.post(
      c.names(await c.only('2025-12-31', { notYearStart: [mixed] }))
    );
    const after = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [
        after.ready,
        after.yearStart.missing,
        after.yearStart.alsoMoved.map((a: Any) => a.entries[0].name),
      ],
      [true, [], [mixed]],
      'left out at the accountant’s word: the reminder stays'
    );
  }
);

/* ================================================================== */
/* Moved twice already, by an earlier version                           */
/* ================================================================== */

const doubled = async (c: Company) => {
  await c.postClose('2025-12-31');
  await c.hand('2026-01-01', 600000, 'TWICE');
};

scenario(
  'ysatwice',
  'moved twice before the update: month end says it, and it is sent back',
  async (t, c) => {
    await doubled(c);
    const jan = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [
        jan.ready,
        jan.yearStart.missing,
        jan.yearStart.wrong.map((w: Any) => [
          w.date,
          w.moved,
          w.right,
          w.stillToMove,
          w.entries.length,
        ]),
      ],
      [false, [], [['2026-01-01', '1200000.00', '600000.00', '-600000.00', 2]]],
      'January is not ready'
    );
    t.deepEqual(
      [jan.notReady, onDay(jan)],
      [
        ['yearStart'],
        [
          [
            'wrong',
            '1200000.00',
            '600000.00',
            '-600000.00',
            ['2026-01-01', '2026-01-01'],
            undefined,
            undefined,
          ],
        ],
      ],
      'issue 349: last year’s result is the only reason, still to correct'
    );
    t.equal(
      (await c.check('2025-12-01', '2025-12-31')).ready,
      true,
      'December is: 4211 is right on its last day'
    );
    // The first month closed: named, nothing drafted, no other day.
    const lock = (lockDate: string | null) =>
      setPeriodLock(c.fyo, {
        lockDate,
        ...(lockDate ? {} : { reopen: true }),
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'synthetic lock',
      } as Any);
    await lock('2026-01-31');
    t.equal(
      reason(await c.refused(() => c.only('2025-12-31'))),
      'CLOSING_YEAR_START_LOCKED',
      'January closed: refused'
    );
    await lock(null);
    const back = await c.only('2025-12-31');
    t.deepEqual(c.start(back), ['600000.00', 'loss'], '600,000 back');
    t.ok(
      /statements of the year that starts on 2026-01-01 are filed already, ask/.test(
        back.yearStart.notes.join()
      ),
      'issue 349: the year whose books the entry is in'
    );
    await c.post(c.names(back));
    const after = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      [await c.on('2026-01-01'), after.ready, after.yearStart],
      [[600000, 0], true, { missing: [] }],
      'right, and ready'
    );
  }
);

scenario(
  'ysanext',
  'moved twice, then the next year closed: oldest first',
  async (t, c) => {
    await doubled(c);
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '500000',
      '200000',
      CODES
    );
    const out = await c.postClose('2026-12-31');
    t.equal(
      c.start(out),
      'CLOSING_YEAR_START_EARLIER_MISSING',
      `waits for the old one: ${out.yearStart?.skipped?.message}`
    );
    const back = await c.only('2025-12-31');
    t.deepEqual(c.start(back), ['600000.00', 'loss'], 'the old year first');
    await c.post(c.names(back));
    const next = await c.only('2026-12-31');
    t.deepEqual(c.start(next), ['300000.00', 'profit'], 'then 300,000');
    await c.post(c.names(next));
    t.deepEqual(
      [await c.on('2026-12-31'), await c.on('2027-01-01')],
      [
        [600000, 300000],
        [900000, 0],
      ],
      'both years right'
    );
  }
);

scenario(
  'ysaquiet',
  'a close with nothing of its own to move says nothing of an older year',
  async (t, c) => {
    await doubled(c);
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '200000',
      '200000',
      CODES
    );
    const out = await c.postClose('2026-12-31');
    t.equal(out.yearStart, undefined, 'no profit in 2026: no year start');
    t.equal(
      (await c.check('2026-12-01', '2026-12-31')).yearStart.wrong.length,
      1,
      'month end names the older year'
    );
  }
);

scenario(
  'ysaeven',
  'moved twice, and the next year start has evened it out: left alone',
  async (t, c) => {
    await doubled(c);
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '500000',
      '200000',
      CODES
    );
    await c.postClose('2026-12-31');
    // As the earlier versions did: 4212's whole balance.
    await c.hand('2027-01-01', -300000, 'WHOLE');
    t.deepEqual(await c.on('2027-01-01'), [900000, 0], '4211 is right');
    const e = await c.refused(() => c.only('2025-12-31'));
    t.equal(reason(e), 'CLOSING_YEAR_START_EVENED', `nothing: ${e?.message}`);
    const jan27 = await c.check('2027-01-01', '2027-01-31');
    t.deepEqual(
      [
        jan27.ready,
        jan27.yearStart.wrong,
        jan27.yearStart.evened.map((x: Any) => x.date),
      ],
      [true, undefined, ['2026-01-01', '2027-01-01']],
      'January 2027 is ready'
    );
    const dec = await c.check('2026-12-01', '2026-12-31');
    t.equal(dec.ready, false, 'December 2026 is not: 4211 was wrong then');
    t.deepEqual(
      [dec.notReady, dec.yearStart.wrong, onDay(dec), offOn(dec)],
      [
        ['yearStart'],
        undefined,
        [
          [
            'wrong',
            '1200000.00',
            '600000.00',
            '-600000.00',
            ['2026-01-01', '2026-01-01'],
            'laterYearStart',
            [],
          ],
        ],
        ['2026-01-01'],
      ],
      'issue 349: the reason, and that the next year start has set it right'
    );
    t.deepEqual(
      [jan27.notReady, jan27.yearStart.onToDate],
      [undefined, undefined],
      'none on a month that is ready'
    );
    await c.correct('2025-12-31', 10000);
    const again = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(again), await c.on('2027-01-01')],
      [
        ['10000.00', 'profit'],
        [910000, 0],
      ],
      'the old year corrected: only its 10,000'
    );
    const [vi, en] = await c.remarks(c.names(again).slice(-1)[0]);
    t.ok(
      vi.includes('số đúng là 610.000; phần chênh 600.000 đã được bù trừ') &&
        en.includes(
          'the right amount is 610,000; 600,000 of the difference has evened out'
        ),
      `the approver reads the right amount: ${vi} / ${en}`
    );
    t.equal(again.yearStart.before.evened, '600000.00', 'and in the answer');
    // The later year corrected: its own day, never the old year's.
    await c.correct('2026-12-31', 20000);
    const closing = await c.close('2026-12-31');
    t.deepEqual(
      [c.start(closing), closing.yearStart.date],
      [['20000.00', 'profit'], '2027-01-01'],
      'the later year corrected: 20,000 on its own day'
    );
    await c.post(c.names(closing).slice(0, -1));
    const between = await c.check('2027-01-01', '2027-01-31');
    t.deepEqual(
      [
        between.ready,
        between.yearStart.wrong.map((w: Any) => [w.date, w.stillToMove]),
      ],
      [false, [['2027-01-01', '20000.00']]],
      'month end names that day alone'
    );
    await c.post(c.names(closing).slice(-1));
    t.deepEqual(await c.on('2027-01-01'), [930000, 0], 'posted: 930,000');
    t.equal(
      (await c.check('2027-01-01', '2027-01-31')).ready,
      true,
      'and ready'
    );
    // Something new on the later day: that alone, the evened years stay so.
    await c.hand('2027-01-01', 50000, 'MORE');
    t.deepEqual(
      (await c.check('2027-01-01', '2027-01-31')).yearStart.wrong.map(
        (w: Any) => [w.date, w.stillToMove]
      ),
      [['2027-01-01', '-50000.00']],
      '50,000 too much on 1 January 2027'
    );
  }
);

scenario(
  'ysaevenaside',
  'an evened year with an entry nobody counted: the reminder is still given',
  async (t, c) => {
    await doubled(c);
    const aside = await c.hand('2026-03-10', 40000, 'ASIDE');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '500000',
      '200000',
      CODES
    );
    await c.postClose('2026-12-31');
    // 4212's whole balance: 300,000 less 600,000 and the 40,000.
    await c.hand('2027-01-01', -340000, 'WHOLE');
    const dec = await c.check('2026-12-01', '2026-12-31');
    t.deepEqual(
      [
        dec.ready,
        dec.notReady,
        onDay(dec).map((x) => [x[0], x[5]]),
        offOn(dec),
      ],
      [false, ['yearStart'], [['unsure', 'laterYearStart']], ['2026-01-01']],
      'issue 349: December 2026 names the year evened later, not the next one'
    );
    const { ready, yearStart } = await c.check('2027-01-01', '2027-01-31');
    t.deepEqual(
      [
        ready,
        yearStart.wrong,
        yearStart.askAccountant,
        yearStart.evened?.map((x: Any) => x.date),
        yearStart.alsoMoved?.map((a: Any) => [a.date, a.entries[0].name]),
      ],
      [
        true,
        undefined,
        undefined,
        ['2026-01-01', '2027-01-01'],
        [['2026-01-01', aside]],
      ],
      'both years evened out, and the entry of 10 March is still named'
    );
  }
);

scenario(
  'ysatwo',
  'an older year corrected when the next one is closed too',
  async (t, c) => {
    await c.postClose('2025-12-31');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '2000000',
      '500000',
      CODES
    );
    await c.postClose('2026-12-31');
    await c.correct('2025-12-31', 10000);
    t.deepEqual(
      c.start(await c.postClose('2025-12-31')),
      ['10000.00', 'profit'],
      '10,000 for the old year'
    );
    t.deepEqual(
      [await c.on('2026-12-31'), await c.on('2027-01-01')],
      [
        [610000, 1500000],
        [2110000, 0],
      ],
      'both years right, the newer entry as it was'
    );
    t.deepEqual(
      (await c.check('2027-01-01', '2027-01-31')).yearStart,
      { missing: [] },
      'nothing to say'
    );
  }
);

scenario(
  'ysamatch',
  'the later year corrected by just what the older one moved too much',
  async (t, c) => {
    await c.postClose('2025-12-31');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '2000000',
      '500000',
      CODES
    );
    await c.postClose('2026-12-31');
    await c.hand('2026-01-01', 600000, 'TWICE');
    await c.correct('2026-12-31', 600000);
    const out = await c.postClose('2026-12-31');
    t.equal(out.yearStart, undefined, '4211 is right now: nothing to move');
    t.deepEqual(await c.on('2027-01-01'), [2700000, 0], '600,000 + 2,100,000');
    t.equal(
      (await c.check('2027-01-01', '2027-01-31')).ready,
      true,
      'January 2027 is ready'
    );
  }
);

scenario(
  'ysaother',
  'an older year corrected while the next year start is wrong itself',
  async (t, c) => {
    await c.postClose('2025-12-31');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '2000000',
      '500000',
      CODES
    );
    await c.postClose('2026-12-31');
    await c.hand('2027-01-01', 1500000, 'TWICE');
    await c.correct('2025-12-31', 10000);
    t.deepEqual(
      c.start(await c.postClose('2025-12-31')),
      ['10000.00', 'profit'],
      'its own 10,000, and it posts'
    );
    const back = await c.only('2026-12-31');
    t.deepEqual(c.start(back), ['1500000.00', 'loss'], 'then the other');
    await c.post(c.names(back));
    t.deepEqual(
      [await c.on('2026-12-31'), await c.on('2027-01-01')],
      [
        [610000, 1500000],
        [2110000, 0],
      ],
      'both right'
    );
  }
);

scenario(
  'ysarandom',
  'three closed years corrected in any order: 4211 is right each time',
  async (t, c) => {
    const profits = [600000, 1500000, -400000];
    await c.postClose('2025-12-31');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '2000000',
      '500000',
      CODES
    );
    await c.postClose('2026-12-31');
    await c.year(
      'Y27',
      ['2027-05-10', '2027-06-10'],
      '100000',
      '500000',
      CODES
    );
    await c.postClose('2027-12-31');
    let seed = 329;
    const next = (n: number) =>
      Math.floor(
        ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) /
          2147483648) *
          n
      );
    const wrong: string[] = [];
    for (let i = 0; i < 12; i++) {
      const k = next(3);
      const amount = (next(30) - 15) * 40000 + 7;
      await c.correct(`${2025 + k}-12-31`, amount);
      profits[k] += amount;
      await c.postClose(`${2025 + k}-12-31`);
      let before = 0;
      for (const y of [0, 1, 2]) {
        before += profits[y];
        const [is4211, is4212] = await c.on(`${2026 + y}-01-01`);
        if (is4211 !== before || is4212 !== 0)
          wrong.push(
            `step ${i}, ${2026 + y}: ${is4211} / ${is4212}, not ${before} / 0`
          );
      }
    }
    t.deepEqual(wrong, [], 'twelve corrections, 36 first days');
    t.deepEqual(
      (await c.check('2028-01-01', '2028-01-31')).yearStart,
      { missing: [] },
      'month end: nothing to say'
    );
  }
);

/* ================================================================== */
/* At posting; the old way; a distribution                              */
/* ================================================================== */

scenario(
  'ysastale',
  'the same difference twice: the second is refused at posting',
  async (t, c) => {
    const [old] = c.names(await c.postClose('2025-12-31')).slice(-1);
    await c.correct('2025-12-31', 10000);
    const out = await c.close('2025-12-31');
    const drafts = c.names(out);
    await c.post(drafts.slice(0, -1));
    // A part of it by hand: 6,000 are left, and the draft moves 10,000.
    const hand = await c.hand('2026-01-01', 4000);
    const part = await c.refused(() => c.post(drafts.slice(-1)));
    t.ok(
      ['6,000.00 is still to move', old, hand].every((w) =>
        String(part?.message).includes(w)
      ),
      `refused, with what is left and which entries count: ${part?.message}`
    );
    await c.hand('2026-01-01', 6000, 'REST');
    const e = await c.refused(() => c.post(drafts.slice(-1)));
    t.ok(/still to move/.test(String(e?.message)), `refused: ${e?.message}`);
    t.deepEqual(await c.on('2026-01-01'), [610000, 0], '610,000');
  }
);

scenario(
  'ysaboth',
  'an earlier year start missing: neither both results nor the later one posts',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '2000000',
      '500000',
      CODES
    );
    await c.postClose('2026-12-31');
    const account = async (code: string) =>
      (
        (await c.fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: code },
        })) as Any[]
      )[0].name as string;
    for (const amount of [2100000, 1500000]) {
      const doc = c.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Closing Entry',
        date: '2027-01-01',
        accounts: [
          { account: await account('4212'), debit: amount, credit: 0 },
          { account: await account('4211'), debit: 0, credit: amount },
        ],
      });
      await doc.sync();
      const e = await c.refused(() => c.post([String(doc.name)]));
      t.ok(
        /an earlier year start is missing \(2026-01-01\)/.test(
          String(e?.message)
        ),
        `${amount}: refused: ${e?.message}`
      );
    }
  }
);

scenario(
  'ysacancel',
  'the old entry cancelled first: the whole amount',
  async (t, c) => {
    const [old] = c.names(await c.postClose('2025-12-31')).slice(-1);
    const req = await c.write('request_approval', {
      schemaName: 'JournalEntry',
      name: old,
      action: 'cancel',
    });
    await decideApproval(c.fyo, req.approval.id, approve, APPROVER_TOKEN);
    const doc = await c.fyo.doc.getDoc('JournalEntry', old, {
      skipDocumentCache: true,
    });
    await doc.cancel();
    await c.correct('2025-12-31', 10000);
    const out = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(out), out.yearStart.before, await c.on('2026-01-01')],
      [['610000.00', 'profit'], undefined, [610000, 0]],
      'as the published advice says'
    );
  }
);

scenario(
  'ysadiv',
  'going back after a distribution: said on the draft and in its remark',
  async (t, c) => {
    await c.postClose('2025-12-31');
    await c.post([
      await c.je('2026-02-10', 'DIV', [
        { account: '4211', debit: '500000' },
        { account: '3388-05', credit: '500000' },
      ]),
    ]);
    await c.correct('2025-12-31', -50000);
    const some = await c.postClose('2025-12-31');
    t.notOk(
      /More was distributed/.test(some.yearStart.notes.join()),
      '550,000 of profit, 500,000 distributed: nothing to say'
    );
    await c.correct('2025-12-31', -200000);
    const out = await c.close('2025-12-31');
    const [vi, en] = await c.remarks(c.names(out).slice(-1)[0]);
    t.ok(
      /More was distributed/.test(out.yearStart.notes.join()) &&
        /đã phân phối nhiều hơn/.test(vi) &&
        /More was distributed/.test(en),
      `350,000 of profit: said: ${vi} / ${en}`
    );
    await c.post(c.names(out));
    t.deepEqual(await c.on('2026-02-10'), [-150000, 0], '4211 in debit');
  }
);

/* ================================================================== */
/* Opening entries: neither moved nor asked about                       */
/* ================================================================== */

const opening = async (c: Company, date: string, lines: Any[]) => {
  const { name } = await c.write('create_draft_journal_entry', {
    date,
    entryType: 'Opening Entry',
    userRemark: 'synthetic opening',
    lines,
  });
  await c.post([name as string]);
};

scenario(
  'ysaopen',
  'the books start on 1 January with amounts on 4211 and 4212',
  async (t, c) => {
    await opening(c, '2025-01-01', [
      { account: '4212', debit: '90000' },
      { account: '4211', credit: '90000' },
    ]);
    const jan = await c.check('2025-01-01', '2025-01-31');
    t.deepEqual(
      [jan.yearStart, jan.ready],
      [{ missing: [] }, true],
      'nothing drafted or named for the first day'
    );
    await c.year(
      'Y25',
      ['2025-03-10', '2025-04-10'],
      '1000000',
      '400000',
      CODES
    );
    const out = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(out), await c.on('2026-01-01')],
      [
        ['510000.00', 'profit'],
        [600000, 0],
      ],
      '4212 with its opening: 510,000'
    );
    await c.correct('2025-12-31', 10000);
    const again = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(again), again.yearStart.before.entries.length],
      [['10000.00', 'profit'], 1],
      'corrected after: the difference only, the opening not counted'
    );
  },
  null
);

for (const [tag, year, reversed] of [
  ['ysaprofit25', 2025, false],
  ['ysaprofit26', 2026, false],
  ['ysareversed25', 2025, true],
  ['ysareversed26', 2026, true],
] as const)
  scenario(
    tag,
    `evened out by a second year in profit, ${year} corrected${
      reversed ? ', 4211 first in the entry' : ''
    }`,
    async (t, c) => {
      await doubled(c);
      await c.year(
        'Y26',
        ['2026-05-10', '2026-06-10'],
        '3000000',
        '500000',
        CODES
      );
      await c.postClose('2026-12-31');
      // 4212's whole balance, as the earlier versions did; the ledger's rows
      // follow the entry's lines.
      const lines = [
        { account: '4212', debit: '1900000' },
        { account: '4211', credit: '1900000' },
      ];
      await c.post([
        await c.je(
          '2027-01-01',
          'WHOLE',
          reversed ? [...lines].reverse() : lines
        ),
      ]);
      t.deepEqual(await c.on('2027-01-01'), [3100000, 0], 'evened out');
      await c.correct(`${year}-12-31`, 10000);
      const out = await c.postClose(`${year}-12-31`);
      t.deepEqual(
        [
          c.start(out),
          out.yearStart.date,
          out.yearStart.before.right,
          out.yearStart.before.evened,
        ],
        [
          ['10000.00', 'profit'],
          `${year + 1}-01-01`,
          year === 2025 ? '610000.00' : '2510000.00',
          '600000.00',
        ],
        '10,000 on its own day'
      );
      t.deepEqual(await c.on('2027-01-01'), [3110000, 0], 'and it posts');
      t.equal(
        (await c.check('2027-01-01', '2027-01-31')).ready,
        true,
        'January 2027 is ready'
      );
    }
  );

scenario(
  'ysaevenrandom',
  'an evened company, its years corrected in any order: every close posts',
  async (t, c) => {
    const ends = ['2025-12-31', '2026-12-31', '2027-12-31'];
    const profits = [600000, 300000, 0];
    await doubled(c);
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '500000',
      '200000',
      CODES
    );
    await c.postClose(ends[1]);
    await c.hand('2027-01-01', -300000, 'WHOLE');
    let seed = 3290;
    const next = (n: number) =>
      Math.floor(
        ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) /
          2147483648) *
          n
      );
    const wrong: string[] = [];
    for (let i = 0; i < 14; i++) {
      const k = next(3);
      const amount = (next(30) - 15) * 40000 + 7;
      await c.correct(ends[k], amount);
      profits[k] += amount;
      const out = await c.postClose(ends[k]);
      if (
        JSON.stringify(c.start(out)) !==
        JSON.stringify([
          `${Math.abs(amount)}.00`,
          amount > 0 ? 'profit' : 'loss',
        ])
      )
        wrong.push(`step ${i}: ${JSON.stringify(out.yearStart)}`);
      const [at27] = await c.on('2027-01-01');
      if (at27 !== profits[0] + profits[1])
        wrong.push(`step ${i}, 2027: ${at27}`);
      const [at28, left] = await c.on('2028-01-01');
      if (at28 !== profits[0] + profits[1] + profits[2] || left !== 0)
        wrong.push(`step ${i}, 2028: ${at28} / ${left}`);
      if (!(await c.check('2028-01-01', '2028-01-31')).ready)
        wrong.push(`step ${i}: not ready`);
    }
    t.deepEqual(wrong, [], 'fourteen corrections, each its own amount');
  }
);

scenario(
  'ysaopenlate',
  'an opening entry on the first day after a closed year: not counted',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await opening(c, '2026-01-01', [
      { account: '4212', debit: '600000' },
      { account: '4211', credit: '600000' },
    ]);
    const { yearStart } = await c.check('2026-01-01', '2026-01-31');
    t.deepEqual(
      yearStart,
      {
        missing: [
          {
            fiscalYearEnd: '2025-12-31',
            date: '2026-01-01',
            amount: '600000.00',
          },
        ],
      },
      'the year start is still missing, whatever the opening holds'
    );
    t.deepEqual(
      c.start(await c.postClose('2025-12-31', { yearStartOnly: true })),
      ['600000.00', 'profit'],
      'drafted whole, and it posts'
    );
  }
);

scenario(
  'ysaopenwaits',
  'an opening entry that waits is no waiting year start',
  async (t, c) => {
    await c.postClose('2025-12-31');
    await c.write('create_draft_journal_entry', {
      date: '2026-01-01',
      entryType: 'Opening Entry',
      userRemark: 'synthetic opening',
      lines: [
        { account: '4212', debit: '5000' },
        { account: '4211', credit: '5000' },
      ],
    });
    await c.correct('2025-12-31', 10000);
    t.deepEqual(
      c.start(await c.postClose('2025-12-31')),
      ['10000.00', 'profit'],
      'the difference is drafted'
    );
  }
);

scenario(
  'ysaopenmany',
  'an opening entry with many accounts on the first day',
  async (t, c) => {
    await opening(c, '2025-01-01', [
      { account: '1111', debit: '700000' },
      { account: '4211', credit: '300000' },
      { account: '4212', credit: '400000' },
    ]);
    await c.year(
      'Y25',
      ['2025-03-10', '2025-04-10'],
      '1000000',
      '400000',
      CODES
    );
    const out = await c.postClose('2025-12-31');
    t.deepEqual(c.start(out), ['1000000.00', 'profit'], '4212 whole');
    await c.correct('2025-12-31', 10000);
    const again = await c.postClose('2025-12-31');
    t.deepEqual(
      [c.start(again), await c.on('2026-01-01')],
      [
        ['10000.00', 'profit'],
        [1310000, 0],
      ],
      'corrected after: 10,000'
    );
    t.deepEqual(
      (await c.check('2026-01-01', '2026-01-31')).yearStart,
      { missing: [] },
      'nothing to say'
    );
  },
  null
);

test('cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

scenario(
  'ysaclosed',
  'issue 349: the next year closed too: its start hadn’t come yet',
  async (t, c) => {
    await doubled(c);
    await c.year(
      'Y26',
      ['2026-05-10', '2026-06-10'],
      '500000',
      '200000',
      CODES
    );
    // No year start of 2027 is drafted while the older one is wrong.
    await c.postClose('2026-12-31');
    const row = (more: unknown[]) => [
      'wrong',
      '1200000.00',
      '600000.00',
      '-600000.00',
      ['2026-01-01', '2026-01-01'],
      ...more,
    ];
    const dec = await c.check('2026-12-01', '2026-12-31');
    t.deepEqual(
      [dec.ready, offOn(dec), onDay(dec)],
      [false, ['2026-01-01'], [row([undefined, undefined])]],
      'December 2026: 1 January 2026 alone'
    );
    const jan = await c.check('2027-01-01', '2027-01-31');
    t.deepEqual(
      [jan.ready, offOn(jan)],
      [false, ['2026-01-01', '2027-01-01']],
      'January 2027: both'
    );
  }
);

for (const [tag, older, whole, evened, moved] of [
  // 2025's result moved twice: 4212's whole balance is a loss.
  ['ysaevenedpart', 'moved twice', -300000, '600000.00', '-300000.00'],
  ['ysaevenedgap', 'missing', 900000, '-600000.00', '900000.00'],
] as const)
  scenario(
    tag,
    `issue 349: a start that evened out an older one (${older}), its own year corrected since`,
    async (t, c) => {
      if (whole < 0) await doubled(c);
      else await c.closeWithout('2025-12-31');
      await c.year(
        'Y26',
        ['2026-05-10', '2026-06-10'],
        '500000',
        '200000',
        CODES
      );
      await c.postClose('2026-12-31');
      await c.hand('2027-01-01', whole, 'WHOLE');
      await c.correct('2026-12-31', 100000);
      const closing = await c.close('2026-12-31');
      await c.post(c.names(closing).slice(0, -1));
      const jan = await c.check('2027-01-01', '2027-01-31');
      const last = jan.yearStart.onToDate.slice(-1)[0];
      t.deepEqual(
        [jan.ready, left(jan)],
        [
          false,
          [
            ['2026-01-01', undefined, undefined, undefined],
            ['2027-01-01', '100000.00', evened, undefined],
          ],
        ],
        '100,000 is still to move, whatever evened out'
      );
      t.deepEqual(
        [last.moved, last.own, last.right],
        [moved, '300000.00', '400000.00'],
        'for this start alone 300,000: with the 100,000 it is 400,000'
      );
      t.deepEqual(
        jan.yearStart.wrong.map((w: Any) => [w.stillToMove, w.evened, w.own]),
        [['100000.00', evened, '300000.00']],
        'the same as the books stand today'
      );
      t.deepEqual(
        c.start(closing),
        ['100000.00', 'profit'],
        'the same as the draft'
      );
      await c.post(c.names(closing).slice(-1));
      t.equal((await c.check('2027-01-01', '2027-01-31')).ready, true, 'ready');
    }
  );

scenario(
  'ysapart',
  'issue 349: a part moved after the period, the rest still to move',
  async (t, c) => {
    await c.closeWithout('2025-12-31');
    await c.hand('2026-01-01', 500000);
    await c.hand('2026-01-12', 100000, 'REST');
    await c.correct('2025-12-31', 10000);
    const closing = await c.close('2025-12-31');
    await c.post(c.names(closing).slice(0, -1));
    const early = await c.check('2026-01-01', '2026-01-05');
    t.deepEqual(
      [early.ready, onDay(early).map((x) => x[3]), left(early)],
      [
        false,
        ['110000.00'],
        [['2026-01-01', '10000.00', undefined, '100000.00']],
      ],
      'off by 110,000 then; 100,000 went on 12 January, 10,000 is left'
    );
    t.deepEqual(c.start(closing), ['10000.00', 'profit'], 'as drafted');
  }
);

scenario(
  'ysatb',
  'issue 349: books that don’t balance are a reason with a name',
  async (t, c) => {
    t.equal(
      (await c.check('2025-03-01', '2025-03-31')).notReady,
      undefined,
      'balanced: none'
    );
    // A file damaged outside Pacioli, which writes no such row itself.
    const knex = await knexOf(c.fyo);
    const rows = (await knex('AccountingLedgerEntry')) as Any[];
    const one = rows.find(
      (r) => String(r.date).startsWith('2025-03-10') && Number(r.debit) > 0
    );
    t.equal(
      await knex('AccountingLedgerEntry').where({ name: one.name }).del(),
      1
    );
    const check = await c.check('2025-03-01', '2025-03-31');
    t.deepEqual(
      [check.ready, check.notReady],
      [false, ['trialBalance']],
      'one row gone: not ready, and why'
    );
    await knex('AccountingLedgerEntry').insert(one);
    t.equal(
      (await c.check('2025-03-01', '2025-03-31')).ready,
      true,
      'put back: ready'
    );
  }
);
