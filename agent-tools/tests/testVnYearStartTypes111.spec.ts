/**
 * Pacioli (core r111, the lead's gap check on core r100's year start): the
 * year start (Nợ 4212 / Có 4211, a Closing Entry on the next fiscal year's
 * first day) for the types core r100's pins didn't cover, and the ledger
 * book's rows.
 *
 * - A micro-enterprise (Circular 58) keeps TT133's chart hidden underneath,
 *   so the close and its year start are TT133's. Two closings: 4211 and 4212
 *   after each, nothing missing. Its balance sheet (B01-DNSN 420, 421 whole)
 *   doesn't move with the year start.
 * - A household business (Circular 152) keeps that chart too, but gets no
 *   year start since issue 138 (Q-111-b, a preview until an accountant
 *   answers): its results stay on 4212, and nothing is missing.
 * - S03b (Sổ Cái): TT133's S03b-DNN and Circular 99's S03b-DN keep one page
 *   for 421 (4211 and 4212 both), so the year start shows as two rows on
 *   it, each against the other sub-account; its opening and closing are as
 *   they were.
 *
 * Synthetic names and amounts only (rule 9).
 */
import type { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-yearstart111-0123456789';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const opened: Fyo[] = [];

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Cơ sở Mẫu ${organizationType} (synthetic)`,
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const [parent, code, name] of [
    ['5113', '5113-11', 'Doanh thu dịch vụ (synthetic)'],
    ['6422', '6422-11', 'Chi phí quản lý (synthetic)'],
  ])
    await createSubAccount(fyo, { parent, code, name });
  opened.push(fyo);
  return fyo;
}

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'yearstart-agent',
      reason: 'year start gap check',
      ...input,
    });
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
    if (out.posted !== names.length)
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
  };
  /** A year's income and expense, posted. */
  const year = async (y: number, income: string, expense: string) => {
    const a = await je(`${y}-03-10`, `Y${y}-IN`, [
      { account: '1111', debit: income },
      { account: '5113-11', credit: income },
    ]);
    const b = await je(`${y}-04-10`, `Y${y}-EX`, [
      { account: '6422-11', debit: expense },
      { account: '1111', credit: expense },
    ]);
    await post([a, b]);
  };
  /** The close of a calendar year, posted; its `yearStart`. */
  const close = async (y: number) => {
    const out = await write('create_draft_closing_entries', {
      toDate: `${y}-12-31`,
    });
    const purposes = (out.entries as Any[]).map((e) => e.purpose);
    await post((out.drafts as Any[]).map((d) => d.name as string));
    return { purposes, yearStart: out.yearStart };
  };
  /** Balance (credit − debit) of `code`'s leaf, rows dated ≤ upTo. */
  const credit = async (code: string, upTo: string) => {
    const [acc] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: code },
    })) as Any[];
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { account: acc.name, reverted: false },
    })) as Any[];
    let n = 0;
    for (const r of rows)
      if (String(r.date).slice(0, 10) <= upTo)
        n += Number(r.credit ?? 0) - Number(r.debit ?? 0);
    return n;
  };
  return { read, write, je, post, year, close, credit };
}

/** Two closings: 2025 a profit of 600,000, 2026 of 1,500,000. */
async function twoClosings(
  t: test.Test,
  h: ReturnType<typeof helpers>,
  between?: () => Promise<void>
) {
  await h.year(2025, '1000000', '400000');
  const c25 = await h.close(2025);
  t.deepEqual(
    [c25.purposes, c25.yearStart?.date, c25.yearStart?.amount],
    [['income', 'expense', 'result', 'yearStart'], '2026-01-01', '600000.00'],
    "2025's close: four drafts, the year start last, 600,000 on 2026-01-01"
  );
  t.deepEqual(
    [
      await h.credit('4211', '2026-01-01'),
      await h.credit('4212', '2026-01-01'),
    ],
    [600000, 0],
    '2026 opens with 4211 600,000, 4212 0'
  );
  if (between) await between();
  await h.year(2026, '2000000', '500000');
  const c26 = await h.close(2026);
  t.deepEqual(
    [c26.yearStart?.date, c26.yearStart?.amount],
    ['2027-01-01', '1500000.00'],
    "2026's close: the year start, 1,500,000 on 2027-01-01"
  );
  t.deepEqual(
    [
      await h.credit('4211', '2027-01-01'),
      await h.credit('4212', '2027-01-01'),
    ],
    [2100000, 0],
    '2027 opens with 4211 2,100,000, 4212 0'
  );
  const check = await h.read('get_period_close_check', {
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
  });
  t.deepEqual(
    check.yearStart?.missing ?? [],
    [],
    'get_period_close_check: no year start missing'
  );
}

test('a household business (Circular 152): two closings, no year start (issue 138)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = await company('household');
  const h = helpers(fyo, 'hh');
  await h.year(2025, '1000000', '400000');
  const c25 = await h.close(2025);
  await h.year(2026, '2000000', '500000');
  const c26 = await h.close(2026);
  t.deepEqual(
    [c25.purposes, c25.yearStart ?? null, c26.purposes, c26.yearStart ?? null],
    [
      ['income', 'expense', 'result'],
      null,
      ['income', 'expense', 'result'],
      null,
    ],
    'three drafts each, no year start'
  );
  t.deepEqual(
    [
      await h.credit('4211', '2027-01-01'),
      await h.credit('4212', '2027-01-01'),
    ],
    [0, 2100000],
    'both results stay on 4212'
  );
  const check = await h.read('get_period_close_check', {
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
  });
  t.deepEqual(
    check.yearStart?.missing ?? [],
    [],
    'get_period_close_check: no year start missing'
  );
  t.end();
});

test('a micro-enterprise (Circular 58): two closings; B01-DNSN 420 doesn’t move with the year start', async (t) => {
  const fyo = await company('micro');
  const h = helpers(fyo, 'micro');
  const line420 = async (asOf: string) =>
    (
      (
        await h.read('get_statutory_form', { form: 'VN-B01-DNSN', asOf })
      ).lines.find((l: Any) => l.code === '420') as Any
    )?.amounts;
  await twoClosings(t, h, async () => {
    // The year start is posted: B01-DNSN 420 (421 whole) reads the same on
    // 2026-01-01 and on 2025-12-31, last year's profit.
    t.deepEqual(
      [
        (await line420('2025-12-31'))?.current,
        (await line420('2026-01-01'))?.current,
      ],
      ['600000.00', '600000.00'],
      '420 (421 whole): 600,000 on 2025-12-31 and on 2026-01-01'
    );
  });
  t.end();
});

/** S03b over 2026 for 421: its one section, in the book's own cells. */
async function s03b(h: ReturnType<typeof helpers>, book: string) {
  const out = await h.read('get_accounting_book', {
    book,
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    account: '421',
  });
  return (out.sections as Any[]).map((x) => ({
    code: x.account?.code,
    rows: (x.rows as Any[])
      .filter((r) => ['opening', 'entry', 'total', 'closing'].includes(r.kind))
      .map((r) => [
        r.kind,
        r.cells.postingDate,
        r.cells.contraAccount,
        r.cells.debit,
        r.cells.credit,
      ]),
  }));
}

for (const [type, book] of [
  ['tt133', 'VN-S03b-DNN'],
  ['tt99', 'VN-S03b-DN'],
] as const)
  test(`${book} (${type}): the year start is two rows on 421's page, Nợ against 4211 and Có against 4212`, async (t) => {
    const fyo = await company(type);
    const h = helpers(fyo, type);
    await twoClosings(t, h);
    // Sổ Cái keeps one page per first-level account, so 4211 and 4212 are
    // both 421: the year start moves within it (opening and closing as
    // they were), and shows on both sides, each line against the other.
    t.deepEqual(
      await s03b(h, book),
      [
        {
          code: '421',
          rows: [
            ['opening', '', '', '', '600000.00'],
            ['entry', '2026-01-01', '4211', '600000.00', ''],
            ['entry', '2026-01-01', '4212', '', '600000.00'],
            ['entry', '2026-12-31', '911', '', '1500000.00'],
            ['total', '', '', '600000.00', '2100000.00'],
            ['closing', '', '', '', '2100000.00'],
          ],
        },
      ],
      "421's page over 2026: opens 600,000 Có; the year start's two rows; the close; closes 2,100,000 Có"
    );
    t.end();
  });

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
