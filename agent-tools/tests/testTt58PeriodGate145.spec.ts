/**
 * Pacioli (#116, tools r145; core-dev's S3-3 on 116-1): Circular 58's
 * books are judged by the organization type and the tax group in force
 * for the period read, not today's: the mirror of task 112b v2's rule for
 * Circular 133's DNN forms and books.
 *
 * A tt133 company that has posted this year asks to become micro: the
 * change waits for next year's start (r142), and the owner sets tax group
 * 1 from that day. Then:
 * - this year (tt133): Circular 58's books don't apply and are refused by
 *   address as not for the type; the DNN forms and books still read;
 * - next year (micro): Circular 58's books apply and read, the list's
 *   `micro` block is the group on that day; the DNN forms are refused.
 * And the way back: a micro company becoming tt133 next year.
 *
 * The company's today can't be moved, so the change is dated by it.
 * Synthetic companies, names and figures (shared rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { MICRO_GROUPS, MICRO_OPTIONAL_BOOKS } from 'regional/vnMicro';
import { fiscalYearStartOn } from 'models/organizationType';
import { isFiscalYearStart } from 'models/closing/yearEnd';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-tt58-period-gate-0123456789';
const opened: Fyo[] = [];
const auth = () => ({ authorization: `Bearer ${APPROVER_TOKEN}` });
let seq = 0;

interface Co {
  fyo: Fyo;
  read: (tool: string, input?: Record<string, unknown>) => Promise<Any>;
  /** `code/reason` of a refusal, or "(not refused)". */
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(
  name: string,
  year: number,
  organizationType: string,
  /** The fiscal year's first day (default 1 January of `year`). */
  start = `${year}-01-01`
): Promise<Co> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: start,
      fiscalYearEnd: dayBefore(
        `${Number(start.slice(0, 4)) + 1}${start.slice(4)}`
      ),
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(fyo, tool, input);
    } catch (e) {
      const x = e as Any;
      return `${String(x.code ?? '')}/${String(x.details?.reason ?? '')}`;
    }
    return '(not refused)';
  };
  return { fyo, read, refusal };
}

async function je(co: Co, date: string) {
  const write = (tool: string, input: Record<string, unknown>) =>
    co.read(tool, {
      idempotencyKey: `tt58-gate-${tool}-${++seq}`,
      agentId: 'tt58-gate-agent',
      reason: 'period gate test',
      ...input,
    });
  const code = async (c: string) => {
    const a = await getAccountByCode(co.fyo, c);
    return typeof a === 'string' ? a : (a as Any).name;
  };
  const draft = await write('create_draft_journal_entry', {
    date,
    userRemark: `synthetic ${date}`,
    lines: [
      { account: await code('6422'), debit: '1000000.00' },
      { account: await code('1111'), credit: '1000000.00' },
    ],
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: draft.name }],
  });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'chu-dn',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

const settings = (fyo: Fyo, body: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ Doanh Nghiệp',
        approverKind: 'human',
        reason: 'synthetic',
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const dayBefore = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The company's today, read before it exists: Vietnam's zone (UTC+7). */
const vnToday = () =>
  new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const year = Number(vnToday().slice(0, 4));
const thisYear = { fromDate: `${year}-01-01`, toDate: `${year}-12-31` };
const nextQ1 = { fromDate: `${year + 1}-01-01`, toDate: `${year + 1}-03-31` };
const applies = (out: Any, id: string) =>
  out.books.find((b: Any) => b.id === id)?.applies;
const GROUP1 = MICRO_GROUPS.find((g) => g.group === 1)!;
const addDaysIso = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000)
    .toISOString()
    .slice(0, 10);
/** tools r147: the July fiscal year that holds today (Circular 58's). */
const julyStart =
  vnToday() >= `${year}-07-01` ? `${year}-07-01` : `${year - 1}-07-01`;
const julyNext = `${Number(julyStart.slice(0, 4)) + 1}-07-01`;
const julyYear = { fromDate: julyStart, toDate: addDaysIso(julyNext, -1) };
const julyNextQ1 = {
  fromDate: julyNext,
  toDate: addDaysIso(`${Number(julyStart.slice(0, 4)) + 1}-10-01`, -1),
};
const lastQuarter = `${Number(julyStart.slice(0, 4)) + 1}-04-01`;

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

let into: Co;
test('setup: tt133 this year, micro (group 1) from next year’s start', async (t) => {
  into = await company('Công ty Sắp Siêu nhỏ Thử', year, 'tt133');
  await je(into, `${year}-02-10`);
  const type = await settings(into.fyo, { organizationType: 'micro' });
  t.equal(
    type.payload.organizationTypeRequest?.effectiveFrom,
    nextQ1.fromDate,
    'the change waits for next year'
  );
  const group = await settings(into.fyo, {
    microTaxGroup: {
      vat: GROUP1.vat,
      cit: GROUP1.cit,
      effectiveFrom: nextQ1.fromDate,
    },
  });
  t.equal(group.status, 200, 'group 1 from that day');
  t.end();
});

test('this year (tt133): Circular 58’s books don’t apply and are refused by address as not for the type', async (t) => {
  const list = await into.read('list_accounting_books', {
    asOf: thisYear.toDate,
  });
  t.deepEqual(
    [
      list.organizationType,
      applies(list, 'VN-S1-DNSN'),
      applies(list, 'VN-S03a-DNN'),
      'micro' in list,
    ],
    ['tt133', false, true, false],
    'listed for this year: tt133, no TT58 book, no micro block'
  );
  for (const tool of ['get_accounting_book', 'print_accounting_book'])
    t.equal(
      await into.refusal(tool, { book: 'VN-S1-DNSN', ...thisYear }),
      'BUSINESS_RULE_VIOLATION/BOOK_NOT_FOR_ORGANIZATION_TYPE',
      `${tool} VN-S1-DNSN for this year: not for tt133`
    );
  let words = '';
  try {
    await invokeAgentTool(into.fyo, 'get_accounting_book', {
      book: 'VN-S2d-DNSN',
      ...thisYear,
    });
  } catch (e) {
    words = String((e as Error).message);
  }
  t.ok(
    /Circular 58\/2026/.test(words) &&
      /micro-enterprise/.test(words) &&
      words.includes('tt133') &&
      words.includes(thisYear.fromDate) &&
      /Nothing was read/.test(words),
    `the words say whose book it is and what the company is then: ${words}`
  );
  const dnn = await into.read('get_accounting_book', {
    book: 'VN-S03a-DNN',
    ...thisYear,
  });
  t.equal(dnn.book.id, 'VN-S03a-DNN', 'its own DNN book reads');
  t.end();
});

test('next year (micro, group 1): Circular 58’s books apply and read; the micro block is that day’s', async (t) => {
  const list = await into.read('list_accounting_books', {
    asOf: nextQ1.toDate,
  });
  t.deepEqual(
    [
      list.organizationType,
      applies(list, 'VN-S1-DNSN'),
      applies(list, 'VN-S03a-DNN'),
      list.micro?.asOf,
      list.micro?.group,
      list.micro?.groupWords,
      list.micro?.books,
    ],
    ['micro', true, false, nextQ1.toDate, 1, GROUP1.words, [...GROUP1.books]],
    'listed for next year: micro, group 1 on that day, its books'
  );
  const plain = await into.read('list_accounting_books');
  t.notOk('micro' in plain, 'without asOf: today (tt133), no micro block');
  const book = await into.read('get_accounting_book', {
    book: 'VN-S1-DNSN',
    ...nextQ1,
  });
  t.deepEqual(
    book.micro?.spans.map((s: Any) => [s.fromDate, s.toDate, s.groups]),
    [[nextQ1.fromDate, nextQ1.toDate, [1]]],
    'S1-DNSN reads next year, kept by group 1'
  );
  t.equal(
    await into.refusal('get_accounting_book', {
      book: 'VN-S03a-DNN',
      ...nextQ1,
    }),
    'BUSINESS_RULE_VIOLATION/BOOK_NOT_FOR_ORGANIZATION_TYPE',
    'a DNN book next year: not for micro (112b v2, unchanged)'
  );
  t.end();
});

test('a period across the change: read for its micro days only (unchanged)', async (t) => {
  const book = await into.read('get_accounting_book', {
    book: 'VN-S1-DNSN',
    fromDate: `${year}-10-01`,
    toDate: nextQ1.toDate,
  });
  t.deepEqual(
    book.micro?.spans.map((s: Any) => [s.fromDate, s.toDate]),
    [[nextQ1.fromDate, nextQ1.toDate]],
    'kept from the change on'
  );
  t.end();
});

test('the way back: micro this year, tt133 from next year’s start', async (t) => {
  // tools r147: a group applies only in a Circular 58 year, so a July
  // fiscal year: the one that holds today began on or after 2026-07-01.
  const back = await company(
    'Công ty Rời Siêu nhỏ Thử',
    Number(julyStart.slice(0, 4)),
    'micro',
    julyStart
  );
  const thisYear = julyYear;
  const nextQ1 = julyNextQ1;
  const g = await settings(back.fyo, {
    microTaxGroup: {
      vat: GROUP1.vat,
      cit: GROUP1.cit,
      effectiveFrom: thisYear.fromDate,
    },
  });
  t.equal(g.status, 200, 'group 1 this year');
  await je(back, addDaysIso(julyStart, 40));
  const type = await settings(back.fyo, { organizationType: 'tt133' });
  t.equal(
    type.payload.organizationTypeRequest?.effectiveFrom,
    nextQ1.fromDate,
    'tt133 waits for next year'
  );
  const now = await back.read('list_accounting_books', {
    asOf: thisYear.toDate,
  });
  const then = await back.read('list_accounting_books', {
    asOf: nextQ1.toDate,
  });
  t.deepEqual(
    [now.micro?.group, applies(now, 'VN-S1-DNSN'), 'micro' in then],
    [1, true, false],
    'this year: micro, group 1; next year: no micro block'
  );
  t.deepEqual(
    [
      await back.refusal('get_accounting_book', {
        book: 'VN-S1-DNSN',
        ...thisYear,
      }),
      await back.refusal('get_accounting_book', {
        book: 'VN-S1-DNSN',
        ...nextQ1,
      }),
    ],
    ['(not refused)', 'BUSINESS_RULE_VIOLATION/BOOK_NOT_FOR_ORGANIZATION_TYPE'],
    'S1-DNSN: this year reads; next year is not for tt133'
  );
  const across = await back.read('get_accounting_book', {
    book: 'VN-S1-DNSN',
    fromDate: lastQuarter,
    toDate: nextQ1.toDate,
  });
  t.deepEqual(
    across.micro?.spans.map((s: Any) => [s.fromDate, s.toDate]),
    [[lastQuarter, thisYear.toDate]],
    'a period ending on tt133: its micro days read, not refused'
  );
  t.end();
});

test('item 2: one fiscal year start: the type’s fiscalYearStartOn and the closing’s, on a July year', async (t) => {
  const july = await company('Công ty Năm Tháng Bảy Thử', year, 'tt133');
  const settings = await july.fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('fiscalYearStart', `${year}-07-01`);
  // core2 r163: a July year states its end too (the year model reads the
  // stored start..end; the start alone would state a 6-month year).
  await settings.setAndSync('fiscalYearEnd', `${year + 1}-06-30`);
  const days = [`${year + 1}-06-30`, `${year + 1}-07-01`, `${year}-12-31`];
  const starts = [];
  for (const d of days) starts.push(await fiscalYearStartOn(july.fyo, d));
  t.deepEqual(
    starts,
    [`${year}-07-01`, `${year + 1}-07-01`, `${year}-07-01`],
    'the year that holds each day starts on 1 July'
  );
  t.deepEqual(
    await Promise.all(starts.map((d) => isFiscalYearStart(july.fyo, d))),
    [true, true, true],
    'each is a fiscal year start to the closing code too'
  );
  t.end();
});

test('item 3 (verifier-2 r144 S4 1): on a fiscal year’s first day, nothing posted: micro from today, not held', async (t) => {
  const today = vnToday();
  if (today.slice(5) === '02-29') {
    t.pass('29 February: no fiscal year starts on it; skipped');
    return t.end();
  }
  const co = await company(
    'Công ty Năm Bắt Đầu Hôm Nay Thử',
    Number(today.slice(0, 4)),
    'tt133',
    today
  );
  const r = await settings(co.fyo, { organizationType: 'micro' });
  const req = r.payload.organizationTypeRequest;
  t.deepEqual(
    [r.status, req?.effectiveFrom, req?.held, req?.now],
    [200, today, false, 'micro'],
    `the year starts today (${today}): micro now; held only for a later day`
  );
  t.end();
});

/* tools r147: a tax group's From, and kept from microBooksOn */

const settingsOf147 = async (fyo: Fyo) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        action: 'settings',
        query: {},
        body: {},
        headers: auth(),
      },
      { getFyo: () => fyo }
    )) as { payload: Any }
  ).payload.settings;
const groupFrom = (fyo: Fyo, g: number, effectiveFrom: string) => {
  const row = MICRO_GROUPS.find((x) => x.group === g)!;
  return settings(fyo, {
    microTaxGroup: { vat: row.vat, cit: row.cit, effectiveFrom },
  });
};
const refusedAs = (r: Any) => [
  r.status >= 400,
  r.payload.details?.reason ?? null,
  r.payload.details?.earliestFrom ?? null,
];

test('tools r147 1: a From in a Circular 132 year is refused, naming the first Circular 58 fiscal year’s start', async (t) => {
  // Fixed years, whatever today is: set up for 2025 (a Circular 132 year),
  // micro since setup.
  const co = await company('Công ty Nhóm Năm Cũ Thử', 2025, 'micro');
  t.equal(
    (await settingsOf147(co.fyo))?.microTaxGroup?.earliestFrom,
    '2027-01-01',
    'the settings give the first day a group may apply from'
  );
  for (const from of ['2025-01-01', '2026-03-01', '2026-12-31']) {
    const r = await groupFrom(co.fyo, 1, from);
    t.deepEqual(
      refusedAs(r),
      [true, 'TT132_YEAR', '2027-01-01'],
      `${from}: refused as a Circular 132 year`
    );
    t.ok(
      String(r.payload.error).startsWith(
        'The tax group applies from 2027-01-01: '
      ) &&
        String(r.payload.error).includes('Circular 58/2026') &&
        String(r.payload.error).includes('Nothing was changed'),
      `${from}: in words`
    );
  }
  t.equal(
    (await groupFrom(co.fyo, 1, '2027-01-01')).status,
    200,
    'from that day: set'
  );
  t.equal(
    (await co.fyo.db.getAllRaw('MicroTaxGroup', { fields: ['name'] })).length,
    1,
    'only the one group was recorded'
  );
  t.end();
});

test('tools r147 1: a July fiscal year: Circular 58 from 2026-07-01, the day before is refused', async (t) => {
  const co = await company(
    'Công ty Năm Tháng Bảy Thử',
    2025,
    'micro',
    '2025-07-01'
  );
  t.deepEqual(
    refusedAs(await groupFrom(co.fyo, 2, '2026-06-30')),
    [true, 'TT132_YEAR', '2026-07-01'],
    '2026-06-30: refused'
  );
  t.equal(
    (await groupFrom(co.fyo, 2, '2026-07-01')).status,
    200,
    '2026-07-01: set'
  );
  t.end();
});

test('tools r147 1: before the books start: refused; a first posting mid-year doesn’t move it from the year’s start', async (t) => {
  const co = await company('Công ty Sổ Năm Sau Thử', 2028, 'micro');
  const r = await groupFrom(co.fyo, 3, '2027-06-01');
  t.deepEqual(
    refusedAs(r),
    [true, 'BEFORE_BOOKS_START', '2028-01-01'],
    'a From in the year before the books: refused'
  );
  t.ok(
    String(r.payload.error).startsWith(
      'The tax group applies from 2028-01-01: '
    ),
    'in words'
  );
  await je(co, '2028-03-10');
  t.equal(
    (await groupFrom(co.fyo, 3, '2028-01-01')).status,
    200,
    'the books’ first year from its first day: set (the first posting is in March)'
  );
  t.end();
});

test('tools r147 1: a first posting before the setup year: the books start in its fiscal year', async (t) => {
  const co = await company('Công ty Sổ Ghi Trước Thử', 2028, 'micro');
  await je(co, '2027-09-15');
  t.equal(
    (await settingsOf147(co.fyo))?.microTaxGroup?.earliestFrom,
    '2027-01-01',
    'the fiscal year of the first posting'
  );
  t.equal(
    (await groupFrom(co.fyo, 1, '2027-01-01')).status,
    200,
    'a group from that year’s start: set'
  );
  t.end();
});

test('tools r147b (Product/UX S2 on r147): before the first day a group may apply, the group set for it is said, and none is asked for', async (t) => {
  // Set up for a later year, so today is before the books start whatever
  // the date (the same path as a Circular 132 year's).
  const Y = year + 2;
  const co = await company('Công ty Chờ Nhóm Thử', Y, 'micro');
  const first = `${Y}-01-01`;
  const look = async () => {
    const list = (await co.read('list_accounting_books')).micro;
    const card = (await settingsOf147(co.fyo))?.microTaxGroup;
    return [list, card].map((m: Any) => [
      m?.earliestFrom,
      m?.next ? [m.next.effectiveFrom, m.next.group, m.next.books] : null,
      'missing' in (m ?? {}) ? String(m.missing.en).includes(first) : false,
    ]);
  };
  t.deepEqual(
    await look(),
    [
      [first, null, true],
      [first, null, true],
    ],
    'no group yet: the first day, nothing ahead, and the ask names that day (list and card)'
  );
  const G1 = MICRO_GROUPS.find((g) => g.group === 1)!;
  const G3 = MICRO_GROUPS.find((g) => g.group === 3)!;
  t.equal(
    (await groupFrom(co.fyo, 3, `${Y}-03-01`)).status,
    200,
    'group 3 from March'
  );
  t.deepEqual(
    await look(),
    [
      [first, [`${Y}-03-01`, 3, [...G3.books]], false],
      [first, [`${Y}-03-01`, 3, [...G3.books]], false],
    ],
    'a group set for a later day: said, and nothing asked'
  );
  t.equal(
    (await groupFrom(co.fyo, 1, first)).status,
    200,
    'group 1 from the first day'
  );
  t.deepEqual(
    (await look()).map((x) => x[1]),
    [
      [first, 1, [...G1.books]],
      [first, 1, [...G1.books]],
    ],
    'the first group from that day on'
  );
  t.end();
});

test('tools r147c (the lead’s call): a group recorded in a now-refused year, as an r146 file has it, applies from the first allowed day; the record stays', async (t) => {
  const co = await company('Công ty Nhóm Ghi Trước Thử', 2025, 'micro');
  // As r146 stored them (before r147 refused it): straight into the table.
  for (const [vat, cit, effectiveFrom] of [
    ['revenuePercent', 'revenuePercent', '2026-01-01'],
    ['deduction', 'revenuePercent', '2026-06-01'],
  ])
    await co.fyo.doc
      .getNewDoc('MicroTaxGroup', {
        vat,
        cit,
        effectiveFrom,
        approverId: 'Chủ Doanh Nghiệp',
        reason: 'set under r146',
      })
      .sync();
  const list = (asOf: string) => co.read('list_accounting_books', { asOf });
  const before = (await list('2026-12-31')).micro;
  t.deepEqual(
    [
      before.group,
      before.next && [
        before.next.effectiveFrom,
        before.next.recordedFrom,
        before.next.group,
      ],
      'missing' in before,
    ],
    [null, ['2027-01-01', '2026-06-01', 3], false],
    '2026 (Circular 132): no group applies; the latest recorded (group 3) applies from 2027-01-01, nothing asked'
  );
  const after = await list('2027-01-01');
  t.deepEqual(
    [
      after.micro.group,
      after.books
        .filter((b: Any) => b.kept)
        .map((b: Any) => b.id)
        .filter((id: string) => !MICRO_OPTIONAL_BOOKS.includes(id)),
    ],
    [3, [...MICRO_GROUPS.find((g) => g.group === 3)!.books]],
    '2027-01-01: group 3 applies, its books kept'
  );
  t.deepEqual(
    [
      await co.refusal('get_accounting_book', {
        book: 'VN-S3a-DNSN',
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      }),
      (
        await co.read('get_accounting_book', {
          book: 'VN-S3a-DNSN',
          fromDate: '2026-07-01',
          toDate: '2027-03-31',
        })
      ).micro?.spans.map((x: Any) => [x.fromDate, x.toDate, x.groups]),
    ],
    [
      'BUSINESS_RULE_VIOLATION/BOOK_NOT_KEPT',
      [['2027-01-01', '2027-03-31', [3]]],
    ],
    'the books: none in 2026; from 2027-01-01 on'
  );
  t.equal(
    (await groupFrom(co.fyo, 1, '2027-04-01')).status,
    200,
    'a group from a later day is set as before'
  );
  t.deepEqual(
    (await list('2027-12-31')).micro.yearGroups.map((x: Any) => [
      x.fromDate,
      x.toDate,
      x.group,
    ]),
    [
      ['2027-01-01', '2027-03-31', 3],
      ['2027-04-01', '2027-12-31', 1],
    ],
    'the year’s groups: 3 from the first allowed day, then 1'
  );
  const card = (await settingsOf147(co.fyo))?.microTaxGroup;
  t.deepEqual(
    vnToday() < '2027-01-01'
      ? [card.group, card.next?.effectiveFrom, card.next?.recordedFrom]
      : vnToday() < '2027-04-01'
      ? [card.group, card.appliesFrom, card.effectiveFrom]
      : [card.group, card.appliesFrom, card.effectiveFrom],
    vnToday() < '2027-01-01'
      ? [null, '2027-01-01', '2026-06-01']
      : vnToday() < '2027-04-01'
      ? [3, '2027-01-01', '2026-06-01']
      : [1, '2027-04-01', '2027-04-01'],
    'the card: the day it applies and the day recorded'
  );
  t.deepEqual(
    (
      (await co.fyo.db.getAllRaw('MicroTaxGroup', {
        fields: ['effectiveFrom'],
        orderBy: 'effectiveFrom',
        order: 'asc',
      })) as Any[]
    ).map((r) => String(r.effectiveFrom).slice(0, 10)),
    ['2026-01-01', '2026-06-01', '2027-04-01'],
    'the record is as stored: never rewritten'
  );
  // Whatever today is: a July company whose books start this fiscal year,
  // with a row recorded a year before them (before the books start), is
  // in force today from the books' first day.
  const july = await company(
    'Công ty Ghi Trước Sổ Thử',
    Number(julyStart.slice(0, 4)),
    'micro',
    julyStart
  );
  const yearBefore = `${Number(julyStart.slice(0, 4)) - 1}-07-01`;
  await july.fyo.doc
    .getNewDoc('MicroTaxGroup', {
      vat: 'deduction',
      cit: 'taxableIncome',
      effectiveFrom: yearBefore,
      approverId: 'Chủ Doanh Nghiệp',
      reason: 'set under r146',
    })
    .sync();
  const jc = (await settingsOf147(july.fyo))?.microTaxGroup;
  t.deepEqual(
    [
      jc.group,
      jc.appliesFrom,
      jc.effectiveFrom,
      (await july.read('list_accounting_books', {})).micro.group,
    ],
    [4, julyStart, yearBefore, 4],
    'in force today: the card gives the day it applies and the day recorded'
  );
  t.end();
});

test('tools r148 (verifier-2 r147c S4): the same group again from the day a recorded one applies from adds no row; another group does', async (t) => {
  const co = await company('Công ty Nhóm Đặt Lại Thử', 2025, 'micro');
  // As r146 stored it: group 1 recorded from 2026-01-01 (Circular 132's
  // year), so it applies from 2027-01-01.
  await co.fyo.doc
    .getNewDoc('MicroTaxGroup', {
      vat: 'revenuePercent',
      cit: 'revenuePercent',
      effectiveFrom: '2026-01-01',
      approverId: 'Chủ Doanh Nghiệp',
      reason: 'set under r146',
    })
    .sync();
  const rows = async () =>
    (await co.fyo.db.getAllRaw('MicroTaxGroup', { fields: ['name'] })).length;
  const same = await groupFrom(co.fyo, 1, '2027-01-01');
  t.deepEqual(
    [same.status, same.payload.changed, same.payload.actionId, await rows()],
    [200, false, null, 1],
    'group 1 from 2027-01-01, the day it applies from: nothing new'
  );
  const other = await groupFrom(co.fyo, 3, '2027-01-01');
  t.deepEqual(
    [other.status, other.payload.changed, await rows()],
    [200, true, 2],
    'group 3 from that day: recorded'
  );
  t.end();
});

test('tools r147 7: kept on each DNSN book is microBooksOn’s answer, for every group and none', async (t) => {
  const co = await company('Công ty Giữ Sổ Thử', 2027, 'micro');
  const dnsn = (out: Any) =>
    out.books
      .filter((b: Any) => /-DNSN$/.test(b.id))
      .filter((b: Any) => b.kept)
      .map((b: Any) => b.id)
      .sort();
  const none = await co.read('list_accounting_books', { asOf: '2027-01-15' });
  t.deepEqual(
    [none.micro?.group, dnsn(none)],
    [null, []],
    'no group: none kept, the optional ones neither'
  );
  for (const [g, from] of [
    [1, '2027-01-01'],
    [2, '2027-04-01'],
    [3, '2027-07-01'],
    [4, '2027-10-01'],
  ] as const) {
    t.equal((await groupFrom(co.fyo, g, from)).status, 200, `group ${g}`);
    const out = await co.read('list_accounting_books', { asOf: from });
    t.deepEqual(
      dnsn(out),
      [...out.micro.books, ...out.micro.optionalBooks].sort(),
      `group ${g}: kept = the micro block's books and optional books`
    );
    t.ok(
      MICRO_OPTIONAL_BOOKS.every((id) => dnsn(out).includes(id)),
      `group ${g}: S4a–S4d kept`
    );
  }
  t.end();
});

/* tools r146: the micro follow-ups */

const getSettings = (fyo: Fyo) =>
  handleApprovalsRequest(
    { method: 'GET', action: 'settings', query: {}, body: {}, headers: auth() },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const GROUP3 = MICRO_GROUPS.find((g) => g.group === 3)!;

test('tools r146: the year’s groups, the one day a micro change takes effect, and a change day before the period (verifier-2 r145 S4 1)', async (t) => {
  // tools r147: a group applies only in a Circular 58 year, so a July
  // fiscal year: the one that holds today began on or after 2026-07-01.
  const co = await company(
    'Công ty Đổi Nhóm Trong Năm Thử',
    Number(julyStart.slice(0, 4)),
    'tt133',
    julyStart
  );
  const thisYear = julyYear;
  const nextQ1 = julyNextQ1;
  const mid = `${Number(julyStart.slice(0, 4)) + 1}-01-01`;
  const day = async () =>
    (await getSettings(co.fyo)).payload.settings?.microChangeFrom;
  t.equal(await day(), thisYear.fromDate, 'nothing posted: this year’s start');
  const into = await settings(co.fyo, { organizationType: 'micro' });
  t.deepEqual(
    [
      into.payload.organizationTypeRequest?.effectiveFrom,
      into.payload.organizationTypeRequest?.held,
    ],
    [thisYear.fromDate, false],
    'and the change takes effect that day'
  );
  for (const [g, from] of [
    [GROUP1, thisYear.fromDate],
    [GROUP3, mid],
  ] as const) {
    const r = await settings(co.fyo, {
      microTaxGroup: { vat: g.vat, cit: g.cit, effectiveFrom: from },
    });
    t.equal(r.status, 200, `group ${g.group} from ${from}`);
  }
  const list = await co.read('list_accounting_books', {
    asOf: thisYear.toDate,
  });
  t.deepEqual(
    list.micro?.yearGroups.map((x: Any) => [
      x.fromDate,
      x.toDate,
      x.group,
      x.words?.en,
      x.books,
    ]),
    [
      [
        thisYear.fromDate,
        addDaysIso(mid, -1),
        1,
        GROUP1.words.en,
        [...GROUP1.books],
      ],
      [mid, thisYear.toDate, 3, GROUP3.words.en, [...GROUP3.books]],
    ],
    'yearGroups: group 1, then group 3 from January, each with its books'
  );
  await je(co, addDaysIso(julyStart, 40));
  t.equal(await day(), nextQ1.fromDate, 'posted: next year’s start');
  const out = await settings(co.fyo, { organizationType: 'tt133' });
  t.deepEqual(
    [
      out.payload.organizationTypeRequest?.effectiveFrom,
      out.payload.organizationTypeRequest?.held,
    ],
    [nextQ1.fromDate, true],
    'and the change out of micro waits for it: the same day'
  );
  t.equal(
    await co.refusal('get_accounting_book', { book: 'VN-S1-DNSN', ...nextQ1 }),
    'BUSINESS_RULE_VIOLATION/BOOK_NOT_FOR_ORGANIZATION_TYPE',
    'next year (tt133), with micro on days before the period: refused'
  );
  t.end();
});

test('tools r146b (verifier-2 S2-1): a company set up the year before: the settings give today’s fiscal year start, not the setup year’s', async (t) => {
  const co = await company('Công ty Năm Thứ Hai Thử', year - 1, 'micro');
  const got = (await getSettings(co.fyo)).payload.settings;
  const ctx = await co.read('get_company_context');
  t.deepEqual(
    [ctx.fiscalYearStart, got?.thisFiscalYearStart, got?.microChangeFrom],
    [`${year - 1}-01-01`, thisYear.fromDate, thisYear.fromDate],
    'the company view keeps the setup year; thisFiscalYearStart and microChangeFrom are this year’s (nothing posted in it)'
  );
  t.end();
});

test('tools r146 (Product/UX S3 3): the no-group words name the methods in words, not identifiers', async (t) => {
  const co = await company('Công ty Chưa Chọn Nhóm Thử', year, 'micro');
  const missing = (await getSettings(co.fyo)).payload.settings?.microTaxGroup
    ?.missing;
  t.deepEqual(
    ['en', 'vi', 'pl'].filter(
      (l) =>
        !missing?.[l] ||
        /revenuePercent|taxableIncome|(or|lub) deduction\b/.test(missing[l])
    ),
    [],
    'en, vi and pl: no revenuePercent, deduction or taxableIncome'
  );
  t.end();
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
