/**
 * Pacioli (#112 #116, agent r191; task 112b follow-up 8, the agent part):
 * the statutory forms' and accounting books' lists judge `applies` by the
 * organization type in force on a day. A company that becomes micro or a
 * household on a fiscal year's start still reaches last year's Circular
 * 133 statements and books: read with `asOf` (a position's date or a
 * period's last day), the lists answer by the type then, and name it.
 * Without `asOf` they answer by today's type, exactly as before.
 *
 * `get_organization_types_in_force` (view: organization-types) says which
 * types have been in force since the books began and whether any had the
 * DNN forms or books, so a page keeps its Reports link.
 *
 * The company's today can't be moved, so the change is dated by it (as
 * task 112b's 2f/2g): micro from this year's start, with last year booked.
 *
 * Synthetic companies, names and figures (shared rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-forms-in-force-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

let seq = 0;
const opened: Fyo[] = [];
const auth = () => ({ authorization: `Bearer ${APPROVER_TOKEN}` });

interface Co {
  fyo: Fyo;
  read: (tool: string, input?: Record<string, unknown>) => Promise<Any>;
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(
  name: string,
  year: number,
  /** tools r147: the fiscal year's first day (default 1 January). */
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
      // The day before the next year's start.
      fiscalYearEnd: new Date(
        Date.parse(`${Number(start.slice(0, 4)) + 1}${start.slice(4)}`) -
          86400_000
      )
        .toISOString()
        .slice(0, 10),
      chartOfAccounts: VN_CHART,
      organizationType: 'tt133',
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
      return `${String(x.code ?? '')}/${String(x.details?.field ?? '')}`;
    }
    return '(not refused)';
  };
  return { fyo, read, refusal };
}

async function je(co: Co, date: string) {
  const write = (tool: string, input: Record<string, unknown>) =>
    co.read(tool, {
      idempotencyKey: `in-force-${tool}-${++seq}`,
      agentId: 'in-force-agent',
      reason: 'type in force test',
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

const changeType = (fyo: Fyo, organizationType: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType,
        approverId: 'Chủ Doanh Nghiệp',
        approverKind: 'human',
        reason: `to ${organizationType}`,
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const view = (fyo: Fyo, route: string, query: Record<string, string>) =>
  handleViewRequest(
    {
      method: 'GET',
      route: route as Parameters<typeof handleViewRequest>[0]['route'],
      params: {},
      query,
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/** The company's today, read before it exists: Vietnam's zone (UTC+7). */
const vnToday = () =>
  new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

const formApplies = (out: Any, id: string) =>
  out.forms.find((f: Any) => f.id === id)?.applies;
const bookApplies = (out: Any, id: string) =>
  out.books.find((b: Any) => b.id === id)?.applies;

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const year = Number(vnToday().slice(0, 4));
const lastYearEnd = `${year - 1}-12-31`;
const thisYearEnd = `${year}-12-31`;
let micro: Co;

test('micro from this year’s start, last year booked on tt133: the lists by the type in force on asOf', async (t) => {
  micro = await company('Công ty Siêu nhỏ Theo Ngày Thử', year);
  await je(micro, `${year - 1}-06-15`);
  const r = await changeType(micro.fyo, 'micro');
  t.equal(r.status, 200, `tt133 → micro (${String(r.payload?.error ?? '')})`);

  const today = await micro.read('list_statutory_forms');
  t.deepEqual(
    [
      formApplies(today, 'VN-B01a-DNN'),
      'organizationType' in today,
      'asOf' in today,
    ],
    [false, false, false],
    'no asOf: today’s type (micro), the answer’s keys as before'
  );
  const then = await micro.read('list_statutory_forms', { asOf: lastYearEnd });
  t.deepEqual(
    [
      formApplies(then, 'VN-B01a-DNN'),
      formApplies(then, 'VN-B02-DNN'),
      formApplies(then, 'VN-F01-DNN'),
      then.asOf,
      then.organizationType,
    ],
    [true, true, true, lastYearEnd, 'tt133'],
    `asOf ${lastYearEnd}: tt133 then, the DNN forms apply, and the type is named`
  );
  const now = await micro.read('list_statutory_forms', { asOf: thisYearEnd });
  t.deepEqual(
    [formApplies(now, 'VN-B01a-DNN'), now.organizationType],
    [false, 'micro'],
    `asOf ${thisYearEnd}: micro, the DNN forms don't apply`
  );

  const booksThen = await micro.read('list_accounting_books', {
    asOf: lastYearEnd,
  });
  const booksNow = await micro.read('list_accounting_books', {
    asOf: thisYearEnd,
  });
  t.deepEqual(
    [
      bookApplies(booksThen, 'VN-S03a-DNN'),
      bookApplies(booksThen, 'VN-S1-DNSN'),
      booksThen.organizationType,
      bookApplies(booksNow, 'VN-S03a-DNN'),
      bookApplies(booksNow, 'VN-S1-DNSN'),
      booksNow.organizationType,
    ],
    [true, false, 'tt133', false, true, 'micro'],
    'the books: S03a-DNN last year, S1-DNSN this year'
  );
  t.equal(
    await micro.refusal('list_statutory_forms', { asOf: '2026-13-01' }),
    'VALIDATION_ERROR/asOf',
    'a bad day: refused by field'
  );
});

test('the types in force since the books began: tt133 then micro; the DNN forms and books were had', async (t) => {
  const out = await micro.read('get_organization_types_in_force');
  t.deepEqual(
    [
      out.booksStart,
      out.types.map((x: Any) => [x.organizationType, x.from, x.to]),
      out.types.map((x: Any) => [x.dnnForms, x.dnnBooks]),
      out.dnnForms,
      out.dnnBooks,
    ],
    [
      `${year - 1}-06-15`,
      [
        ['tt133', `${year - 1}-06-15`, lastYearEnd],
        ['micro', `${year}-01-01`, null],
      ],
      [
        [true, true],
        [false, false],
      ],
      true,
      true,
    ],
    'tt133 from the books’ start to last year’s end, micro since; DNN had'
  );
});

test('the view routes take the same day', async (t) => {
  const forms = await view(micro.fyo, 'statutory-forms', { asOf: lastYearEnd });
  const books = await view(micro.fyo, 'accounting-books', {
    asOf: lastYearEnd,
  });
  const types = await view(micro.fyo, 'organization-types', {});
  t.deepEqual(
    [
      forms.status,
      formApplies(forms.payload.statutoryForms, 'VN-B01a-DNN'),
      books.status,
      bookApplies(books.payload.accountingBooks, 'VN-S03b-DNN'),
      types.status,
      types.payload.organizationTypes?.dnnForms,
    ],
    [200, true, 200, true, 200, true],
    'statutory-forms?asOf, accounting-books?asOf, organization-types'
  );
  const plain = await view(micro.fyo, 'statutory-forms', {});
  t.equal(
    formApplies(plain.payload.statutoryForms, 'VN-B01a-DNN'),
    false,
    'statutory-forms without asOf: today’s type, as before'
  );
  const bad = await view(micro.fyo, 'accounting-books', { asOf: 'soon' });
  t.equal(bad.status, 400, 'a bad asOf: 400');
});

test('a change waiting for next year: today still tt133; next year micro', async (t) => {
  const co = await company('Công ty Chờ Siêu nhỏ Theo Ngày Thử', year);
  await je(co, `${year}-01-05`);
  const r = await changeType(co.fyo, 'micro');
  t.equal(r.status, 200, 'tt133 → micro, posted this year: waits');
  const plain = await co.read('list_statutory_forms');
  const next = await co.read('list_statutory_forms', {
    asOf: `${year + 1}-01-31`,
  });
  t.deepEqual(
    [
      formApplies(plain, 'VN-B01a-DNN'),
      formApplies(next, 'VN-B01a-DNN'),
      next.organizationType,
    ],
    [true, false, 'micro'],
    'no asOf: tt133 (today); asOf next January: micro'
  );
  const types = await co.read('get_organization_types_in_force');
  t.deepEqual(
    [types.types.map((x: Any) => x.organizationType), types.dnnForms],
    [['tt133'], true],
    'in force so far: tt133 only (the change is still to come)'
  );
});

const setGroup = (fyo: Fyo, vat: string, cit: string, effectiveFrom: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        microTaxGroup: { vat, cit, effectiveFrom },
        approverId: 'Chủ Doanh Nghiệp',
        approverKind: 'human',
        reason: `group ${vat}/${cit} from ${effectiveFrom}`,
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const keptOf = (out: Any) =>
  Object.fromEntries(
    out.books.filter((b: Any) => 'kept' in b).map((b: Any) => [b.id, b.kept])
  );

test('agent r192 item 1: kept on each DNSN book, by the micro group on the day', async (t) => {
  // tools r147: a tax group applies only in a Circular 58 year (one that
  // starts on or after 2026-07-01), so this test's own company on a July
  // fiscal year: tt133 last year (booked), micro from this year's start.
  const julyStart =
    vnToday() >= `${year}-07-01` ? `${year}-07-01` : `${year - 1}-07-01`;
  const julyYear = Number(julyStart.slice(0, 4));
  const lastYearEnd = `${julyYear}-06-30`;
  const thisYearEnd = `${julyYear + 1}-06-30`;
  const micro = await company(
    'Công ty Giữ Sổ Năm Tháng Bảy Thử',
    julyYear - 1,
    `${julyYear - 1}-07-01`
  );
  await je(micro, `${julyYear - 1}-09-15`);
  t.equal(
    (await changeType(micro.fyo, 'micro')).payload.settings?.organizationType,
    'micro',
    'tt133 → micro from this year’s start'
  );
  const none = await micro.read('list_accounting_books');
  t.ok(
    Object.values(keptOf(none)).length > 0 &&
      Object.values(keptOf(none)).every((k) => k === false),
    'micro, no group set yet: every DNSN book kept false'
  );
  const r = await setGroup(micro.fyo, 'deduction', 'revenuePercent', julyStart);
  t.equal(
    r.status,
    200,
    `group 3 from ${julyStart} (${String(r.payload?.error ?? '')})`
  );
  const today = await micro.read('list_accounting_books');
  const kept = keptOf(today);
  t.deepEqual(
    [
      kept['VN-S3a-DNSN'],
      kept['VN-S3b-DNSN'],
      kept['VN-S1-DNSN'],
      kept['VN-S2a-DNSN'],
    ],
    [true, true, false, false],
    'group 3 today: S3a and S3b kept; S1 and S2a not'
  );
  t.ok(
    today.books
      .filter((b: Any) => !b.id.endsWith('-DNSN'))
      .every((b: Any) => !('kept' in b)),
    'only the DNSN books carry kept'
  );
  t.deepEqual(
    today.books.map((b: Any) => [b.id, b.applies]),
    (
      await micro.read('list_accounting_books', { asOf: thisYearEnd })
    ).books.map((b: Any) => [b.id, b.applies]),
    'applies unchanged by kept'
  );
  const then = keptOf(
    await micro.read('list_accounting_books', { asOf: lastYearEnd })
  );
  t.ok(
    Object.values(then).length > 0 &&
      Object.values(then).every((k) => k === false),
    `asOf ${lastYearEnd}: tt133 then, no DNSN book kept`
  );
  t.equal(
    keptOf(await micro.read('list_accounting_books', { asOf: thisYearEnd }))[
      'VN-S3a-DNSN'
    ],
    true,
    `asOf ${thisYearEnd}: group 3, S3a kept`
  );
});

test('agent r192 item 2 (verifier-2 r124 S4 1): a change taken back on the same day: one tt133 stretch', async (t) => {
  const co = await company('Công ty Đổi Rồi Thôi Thử', year);
  await je(co, `${year - 1}-06-15`);
  const a = await changeType(co.fyo, 'micro');
  const b = await changeType(co.fyo, 'tt133');
  const rows = (await co.fyo.db.getAllRaw('OrganizationTypeChange', {
    fields: ['effectiveFrom', 'fromType', 'toType'],
  })) as Any[];
  t.deepEqual(
    [
      a.status,
      b.status,
      rows.map((x) => `${x.effectiveFrom} ${x.fromType}→${x.toType}`).sort(),
    ],
    [200, 200, [`${year}-01-01 micro→tt133`, `${year}-01-01 tt133→micro`]],
    'into micro and straight back: two rows on this year’s start'
  );
  const out = await co.read('get_organization_types_in_force');
  t.deepEqual(
    out.types.map((x: Any) => [x.organizationType, x.from, x.to]),
    [['tt133', `${year - 1}-06-15`, null]],
    'one tt133 stretch from the books’ start: the change never shows'
  );
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
