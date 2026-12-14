/**
 * Task vf1 (issue 153; sw1 follow-up 1): every field issue the input check
 * gives names its rule (`rule`) with its bounds (`params`), beside the
 * agent's sentence, so a page can say it in the owner's language.
 *
 * The agent side is additive only (lead, LEAD-OK-plan 1): each answer
 * below is pinned as it was before vf1 (code, error and details, the same
 * bytes), and the only change is the added `rule`/`params` on its issues.
 * - The validator (spec.ts): every rule, with the sentence unchanged.
 * - Tools through invokeAgentTool: create_draft_payment, create_party,
 *   list_overdue, get_stock_ledger (its handwritten onOrAfter and unknown).
 * - Views through handleViewRequest: general-ledger, stock-ledger,
 *   party-statement (period()), donors (a year's pattern).
 * Synthetic company (the test fixture).
 */
import { Fyo } from 'fyo';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError, FIELD_RULES, FieldIssue } from '../errors';
import { invokeAgentTool } from '../invoke';
import { s } from '../spec';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-fieldrules153-0123456789ab';
const TOKEN_BEFORE = process.env.PACIOLI_APPROVER_TOKEN;

/** One value through a spec: its issues. */
function issuesOf(spec: { parse: Any }, value: unknown, path = 'f') {
  const issues: FieldIssue[] = [];
  spec.parse(value, path, issues);
  return issues;
}

/** An issue as it was before vf1: rule and params taken off. */
function before(issue: Any) {
  const { rule: _r, params: _p, ...rest } = issue;
  void [_r, _p];
  return rest;
}

test('task vf1: the validator names each rule, its sentence unchanged', (t) => {
  const cases: [string, { parse: Any }, unknown, Any][] = [
    [
      'string, wrong type',
      s.string(),
      5,
      {
        message: 'must be a string, got number',
        rule: 'type',
        params: { expected: 'string' },
      },
    ],
    [
      'string, empty',
      s.string(),
      '  ',
      { message: 'must not be empty', rule: 'empty' },
    ],
    [
      'string, min',
      s.string({ min: 8 }),
      'abc',
      {
        message: 'must be at least 8 characters',
        rule: 'minLength',
        params: { min: 8 },
      },
    ],
    [
      'string, max',
      s.string({ max: 3 }),
      'abcd',
      {
        message: 'must be at most 3 characters',
        rule: 'maxLength',
        params: { max: 3 },
      },
    ],
    [
      'string, pattern with a hint and a form',
      s.string({
        pattern: /^\d{4}$/,
        patternHint: 'a calendar year, e.g. 2026',
        format: 'year',
      }),
      '26',
      {
        message: 'a calendar year, e.g. 2026',
        rule: 'pattern',
        params: { format: 'year' },
      },
    ],
    [
      'string, pattern with no form',
      s.string({ pattern: /^a$/ }),
      'b',
      { message: 'must match /^a$/', rule: 'pattern' },
    ],
    [
      'money, a JSON number',
      s.money(),
      12.5,
      {
        message:
          'must be a decimal string such as "12.5" (JSON numbers are rejected for money to avoid float rounding)',
        rule: 'money',
        params: { signed: 0 },
      },
    ],
    [
      'money, signed, a bad string',
      s.money({ signed: true }),
      'x',
      {
        message:
          'must be a decimal string with at most 6 decimals, such as "-1250.00"; got "x"',
        rule: 'money',
        params: { signed: 1 },
      },
    ],
    [
      'money, positive',
      s.money({ positive: true }),
      '0.00',
      { message: 'must be greater than zero', rule: 'positive' },
    ],
    [
      'column, index',
      s.column(),
      1001,
      {
        message: 'a column index must be an integer from 0 to 1000; got 1001',
        rule: 'column',
      },
    ],
    [
      'column, header',
      s.column(),
      '',
      {
        message:
          'must be a header name (string, 1-200 characters) or a 0-based column index; got ""',
        rule: 'column',
      },
    ],
    [
      'date, form',
      s.date(),
      '2026-1-5',
      {
        message: 'must be a date string YYYY-MM-DD; got "2026-1-5"',
        rule: 'date',
      },
    ],
    [
      'date, calendar',
      s.date(),
      '2026-02-30',
      {
        message: 'is not a valid calendar date: 2026-02-30',
        rule: 'calendarDate',
      },
    ],
    [
      'quantity, not a number',
      s.quantity(),
      'two',
      {
        message: 'must be a positive number such as 2 or 1.5; got "two"',
        rule: 'number',
      },
    ],
    [
      'quantity, zero',
      s.quantity(),
      0,
      { message: 'must be greater than zero', rule: 'positive' },
    ],
    [
      'quantity, decimals',
      s.quantity(),
      1.1234567,
      {
        message: 'must have at most 6 decimals',
        rule: 'decimals',
        params: { max: 6 },
      },
    ],
    [
      'int, not whole',
      s.int({ min: 1, max: 9 }),
      1.5,
      {
        message: 'must be an integer; got 1.5',
        rule: 'integer',
        params: { min: 1, max: 9 },
      },
    ],
    [
      'int, no bounds',
      s.int({}),
      'x',
      { message: 'must be an integer; got "x"', rule: 'integer' },
    ],
    [
      'int, below min (both bounds)',
      s.int({ min: 1, max: 36500 }),
      0,
      { message: 'must be >= 1', rule: 'min', params: { min: 1, max: 36500 } },
    ],
    [
      'int, below min (min only)',
      s.int({ min: 0 }),
      -1,
      { message: 'must be >= 0', rule: 'min', params: { min: 0 } },
    ],
    [
      'int, above max (max only)',
      s.int({ max: 10 }),
      11,
      { message: 'must be <= 10', rule: 'max', params: { max: 10 } },
    ],
    [
      'boolean',
      s.boolean(),
      'yes',
      { message: 'must be true or false; got "yes"', rule: 'boolean' },
    ],
    [
      'enum',
      s.enum(['a', 'b'] as const),
      'c',
      { message: 'must be one of "a", "b"; got "c"', rule: 'enum' },
    ],
    [
      'array, wrong type',
      s.array(s.string()),
      'x',
      {
        message: 'must be an array, got string',
        rule: 'type',
        params: { expected: 'array' },
      },
    ],
    [
      'array, min 1',
      s.array(s.string(), { min: 1 }),
      [],
      {
        message: 'must contain at least 1 entry',
        rule: 'minItems',
        params: { min: 1 },
      },
    ],
    [
      'array, min 2',
      s.array(s.string(), { min: 2 }),
      ['a'],
      {
        message: 'must contain at least 2 entries',
        rule: 'minItems',
        params: { min: 2 },
      },
    ],
    [
      'array, max',
      s.array(s.string(), { max: 1 }),
      ['a', 'b'],
      {
        message: 'must contain at most 1 entries',
        rule: 'maxItems',
        params: { max: 1 },
      },
    ],
    [
      'object, wrong type',
      s.object({ a: s.string() }),
      null,
      {
        message: 'must be a JSON object, got null',
        rule: 'type',
        params: { expected: 'object' },
      },
    ],
  ];
  const seen = new Set<string>();
  for (const [name, spec, value, want] of cases) {
    const got = issuesOf(spec, value);
    t.deepEqual(got, [{ field: 'f', ...want }], name);
    seen.add(want.rule);
  }

  // The object's own: an unknown field, a required one, at their paths.
  t.deepEqual(
    issuesOf(s.object({ name: s.string() }), { nmae: 'x' }, ''),
    [
      {
        field: 'nmae',
        message: 'unknown field; allowed fields are name',
        rule: 'unknownField',
      },
      { field: 'name', message: 'is required', rule: 'required' },
    ],
    'object: unknown and required, at their paths'
  );
  t.deepEqual(
    issuesOf(s.object({ a: s.string() }), 7, ''),
    [
      {
        field: '(body)',
        message: 'must be a JSON object, got number',
        rule: 'type',
        params: { expected: 'object' },
      },
    ],
    'object: the body itself'
  );
  ['unknownField', 'required'].forEach((r) => seen.add(r));
  // onOrAfter and unknown are handwritten (pinned below).
  t.deepEqual(
    FIELD_RULES.filter((r) => !seen.has(r)),
    ['onOrAfter', 'unknown'],
    'every validator rule is pinned here; the handwritten two below'
  );
  t.end();
});

const fyo: Fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const who = { agentId: 'vf1-agent', reason: 'field rules test' };
let seq = 0;
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err.toJSON() as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly answered`);
}
const view = (route: string, query: Record<string, string>) =>
  handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/**
 * An answer, pinned as before vf1 (`was`: the issues without rule/params)
 * and as now (`rules`: each issue's rule and params, in order).
 */
function pin(
  t: test.Test,
  name: string,
  answer: { code: string; error: string; details: Any },
  was: { code: string; error: string; details: Any },
  rules: [string, Any?][]
) {
  t.deepEqual(
    {
      ...answer,
      details: {
        ...answer.details,
        issues: answer.details.issues.map(before),
      },
    },
    was,
    `${name}: the answer as before vf1, byte for byte`
  );
  t.deepEqual(
    answer.details.issues.map((i: Any) =>
      i.params === undefined ? [i.rule] : [i.rule, i.params]
    ),
    rules,
    `${name}: each issue's rule and params`
  );
}

test('task vf1: tools: only rule and params are added to details.issues', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const payment = await refused('create_draft_payment', {
    idempotencyKey: `vf1-pay-${++seq}`,
    ...who,
    invoiceType: 'Nope',
    invoice: ' ',
    amount: 100,
    date: '2026-02-30',
    cashAccount: 'Cash',
  });
  t.equal(payment.code, 'VALIDATION_ERROR', 'create_draft_payment refused');
  const pay = (field: string) =>
    payment.details.issues.find((i: Any) => i.field === field);
  t.deepEqual(
    ['invoiceType', 'invoice', 'amount', 'date'].map((f) => [
      f,
      pay(f)?.rule,
      pay(f)?.params,
    ]),
    [
      ['invoiceType', 'enum', undefined],
      ['invoice', 'empty', undefined],
      ['amount', 'money', { signed: 0 }],
      ['date', 'calendarDate', undefined],
    ],
    'create_draft_payment: an enum, an empty name, a JSON number for money, a date not on the calendar'
  );
  t.equal(
    payment.error,
    payment.details.issues
      .map((i: Any) => `${i.field}: ${i.message}`)
      .join('; '),
    'create_draft_payment: the error is the sentences, as before'
  );
  t.deepEqual(
    pay('amount') && before(pay('amount')),
    {
      field: 'amount',
      message:
        'must be a decimal string such as "100" (JSON numbers are rejected for money to avoid float rounding)',
    },
    'create_draft_payment: the money sentence unchanged'
  );

  const party = await refused('create_party', {
    idempotencyKey: `vf1-party-${++seq}`,
    ...who,
    nmae: 'Typo Ltd',
    role: 'Customer',
  });
  // The allowed list is the tool's (it grows): pinned by its start.
  const allowed = String(party.details?.issues?.[0]?.message ?? '');
  t.ok(
    allowed.startsWith(
      'unknown field; allowed fields are idempotencyKey, agentId, reason, name, role'
    ),
    'create_party: the unknown-field sentence unchanged'
  );
  pin(
    t,
    'create_party',
    party,
    {
      code: 'VALIDATION_ERROR',
      error: `nmae: ${allowed}; name: is required`,
      details: {
        field: 'nmae',
        issues: [
          { field: 'nmae', message: allowed },
          { field: 'name', message: 'is required' },
        ],
      },
    },
    [['unknownField'], ['required']]
  );
  pin(
    t,
    'list_overdue',
    await refused('list_overdue', { asOf: '2026-12-01', minDaysOverdue: 0 }),
    {
      code: 'VALIDATION_ERROR',
      error: 'minDaysOverdue: must be >= 1',
      details: {
        field: 'minDaysOverdue',
        issues: [{ field: 'minDaysOverdue', message: 'must be >= 1' }],
      },
    },
    [['min', { min: 1, max: 36500 }]]
  );

  pin(
    t,
    'get_stock_ledger, to before from',
    await refused('get_stock_ledger', {
      fromDate: '2026-02-01',
      toDate: '2026-01-31',
    }),
    {
      code: 'VALIDATION_ERROR',
      error: 'toDate: must be on or after fromDate (2026-02-01)',
      details: {
        field: 'toDate',
        issues: [
          {
            field: 'toDate',
            message: 'must be on or after fromDate (2026-02-01)',
          },
        ],
      },
    },
    [['onOrAfter', { after: 'fromDate', date: '2026-02-01' }]]
  );

  pin(
    t,
    'get_stock_ledger, an unknown item and place',
    await refused('get_stock_ledger', {
      toDate: '2026-01-31',
      item: 'Nope',
      location: 'Nowhere',
    }),
    {
      code: 'VALIDATION_ERROR',
      error:
        'item: Item "Nope" does not exist; location: Location "Nowhere" does not exist',
      details: {
        field: 'item',
        issues: [
          { field: 'item', message: 'Item "Nope" does not exist' },
          { field: 'location', message: 'Location "Nowhere" does not exist' },
        ],
      },
    },
    [
      ['unknown', { value: 'Nope' }],
      ['unknown', { value: 'Nowhere' }],
    ]
  );
  t.end();
});

test('task vf1: views: only rule and params are added to details.issues', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const answer = async (route: string, query: Record<string, string>) => {
    const r = await view(route, query);
    t.equal(r.status, 400, `${route}: 400`);
    const { success, ...rest } = r.payload;
    t.equal(success, false, `${route}: not a success`);
    return rest;
  };

  pin(
    t,
    'general-ledger limit=0',
    await answer('general-ledger', {
      from: '2026-01-01',
      to: '2026-12-31',
      limit: '0',
    }),
    {
      code: 'VALIDATION_ERROR',
      error: 'limit: must be >= 1',
      details: {
        field: 'limit',
        issues: [{ field: 'limit', message: 'must be >= 1' }],
      },
    },
    [['min', { min: 1, max: 5000 }]]
  );

  pin(
    t,
    'stock-ledger toDate=2026-13-01',
    await answer('stock-ledger', { toDate: '2026-13-01' }),
    {
      code: 'VALIDATION_ERROR',
      error: 'toDate: is not a valid calendar date: 2026-13-01',
      details: {
        field: 'toDate',
        issues: [
          {
            field: 'toDate',
            message: 'is not a valid calendar date: 2026-13-01',
          },
        ],
      },
    },
    [['calendarDate']]
  );

  pin(
    t,
    'stock-ledger toDate=31/01/2026',
    await answer('stock-ledger', { toDate: '31/01/2026' }),
    {
      code: 'VALIDATION_ERROR',
      error: 'toDate: must be a date string YYYY-MM-DD; got "31/01/2026"',
      details: {
        field: 'toDate',
        issues: [
          {
            field: 'toDate',
            message: 'must be a date string YYYY-MM-DD; got "31/01/2026"',
          },
        ],
      },
    },
    [['date']]
  );

  pin(
    t,
    'party-statement to before from (period())',
    await answer('party-statement', {
      party: 'Anyone',
      from: '2026-03-01',
      to: '2026-02-01',
    }),
    {
      code: 'VALIDATION_ERROR',
      error: 'to: must be on or after from (2026-03-01)',
      details: {
        field: 'to',
        issues: [
          { field: 'to', message: 'must be on or after from (2026-03-01)' },
        ],
      },
    },
    [['onOrAfter', { after: 'from', date: '2026-03-01' }]]
  );

  pin(
    t,
    'donors year=26',
    await answer('donors', { year: '26' }),
    {
      code: 'VALIDATION_ERROR',
      error: 'year: a calendar year, e.g. 2026',
      details: {
        field: 'year',
        issues: [{ field: 'year', message: 'a calendar year, e.g. 2026' }],
      },
    },
    [['pattern', { format: 'year' }]]
  );
  t.end();
});

test('task vf1: the approver token as it was', (t) => {
  if (TOKEN_BEFORE === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = TOKEN_BEFORE;
  t.end();
});

closeTestFyo(fyo, __filename);
