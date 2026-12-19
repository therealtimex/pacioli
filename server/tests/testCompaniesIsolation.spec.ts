/**
 * #46 (plan §6, lead tools-task r57 item 4): one company's books are never
 * shown to another company's token.
 *
 * One real server with two synthetic Vietnamese companies, `main` and
 * `acme-vn`. Each has the same document names (its first journal entry and
 * its first sales invoice), so a lookup in the wrong file would *find*
 * something rather than 404, and text only it has: its company name, a
 * customer and a journal remark.
 *
 * - **Every read tool** in the registry is called with each company's agent
 *   token, its required fields filled from that company's own values. No
 *   answer, success or error, may contain the other company's text.
 * - **Every `/api/view/*` route**, read from server/routes/view.ts so a new
 *   route can't skip the sweep, is called with each company's approver
 *   token, the same way.
 * - The sweep must reach: enough tools and views answer, and the key ones
 *   show the company's own text, so it can't pass by answering nothing.
 *
 * Rule 9: synthetic companies only.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { AGENT_TOOLS } from '../../agent-tools/registry';
import { companies } from '../companies';
import { Router } from '../http';
import { register as registerViews } from '../routes/view';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-isolation-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-isolation-0123456789';
const MAIN_AGENT = 'main-agent-token-for-isolation-0123456789abc';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let seq = 0;

type Co = {
  id: string;
  name: string;
  agent: string;
  approver: string;
  party: string;
  mark: string;
  jv: string;
  sinv: string;
  rate: string;
  item: string;
  apr: string;
};
const cos: Record<'main' | 'acme', Co> = {
  main: {
    id: 'main',
    name: 'Isolation Test Co',
    agent: MAIN_AGENT,
    approver: MAIN_TOKEN,
    party: 'Khách Riêng Main',
    mark: 'ONLY-MAIN-REMARK',
    jv: '',
    sinv: '',
    rate: '1111000',
    item: 'Dịch vụ Riêng Main',
    apr: '',
  },
  acme: {
    id: 'acme-vn',
    name: 'Công ty Tách Biệt',
    agent: '',
    approver: '',
    party: 'Khách Riêng Acme',
    mark: 'ONLY-ACME-REMARK',
    jv: '',
    sinv: '',
    // Not a sum of main's (1111000 twice is 2222000): a total of main's
    // own must not look like acme's amount.
    rate: '3333777',
    item: 'Dịch vụ Riêng Acme',
    apr: '',
  },
};
const other = (c: Co) => (c === cos.main ? cos.acme : cos.main);

/**
 * The text of a PDF, as pdf.js reads it (pdfjs-dist, already a dependency:
 * the UI build ships its two files; nothing the server runs loads it).
 * Joined with and without spaces, whitespace collapsed, NFC, so a name
 * split across text items is still found.
 */
async function pdfText(bytes: Buffer): Promise<string> {
  // ESM only: a real import(), not the require() ts-node would make of it.
  const pdfjs = (await (
    new Function('s', 'return import(s)') as (s: string) => Promise<unknown>
  )('pdfjs-dist/legacy/build/pdf.mjs')) as {
    getDocument: (o: Record<string, unknown>) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getTextContent: () => Promise<{ items: { str?: string }[] }>;
        }>;
      }>;
      destroy: () => Promise<void>;
    };
  };
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
  });
  const doc = await task.promise;
  const words: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    words.push(...content.items.map((i) => i.str ?? ''));
  }
  await task.destroy();
  const norm = (x: string) => x.normalize('NFC').replace(/\s+/g, ' ');
  return `${norm(words.join(' '))}\n${norm(words.join(''))}`;
}

async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  const isPdf = /application\/pdf/.test(res.headers.get('content-type') ?? '');
  let text = isPdf ? '' : bytes.toString('utf8');
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // a page, a PDF
  }
  // r52 note 2 (lead r64): a PDF's words, as pdf.js reads them, join the
  // text the leak check reads: a PDF answer, or a tool's pdfBase64.
  const base64 = (json.result as { pdfBase64?: string } | undefined)?.pdfBase64;
  if (isPdf) text = await pdfText(bytes);
  else if (base64)
    text += '\n' + (await pdfText(Buffer.from(base64, 'base64')));
  return { status: res.status, text, json, pdf: isPdf || !!base64 };
}

async function ok(c: Co, tool: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${tool}`, c.agent, {
    idempotencyKey: `isolation-${++seq}`,
    agentId: 'isolation-agent',
    reason: '#46 isolation test',
    ...input,
  });
  if (!r.json.success)
    throw new Error(`${c.id} ${tool}: ${r.status} ${r.text.slice(0, 300)}`);
  return r.json.result as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function approveAndPost(c: Co, schemaName: string, name: string) {
  const req = await ok(c, 'request_approval', { schemaName, name });
  const id = req.approval.id as string;
  c.apr = id;
  const d = await call('POST', `/api/approvals/${id}/decide`, c.approver, {
    decision: 'approve',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Checked; OK to post.',
  });
  if (!d.json.success)
    throw new Error(`${c.id} decide ${id}: ${d.text.slice(0, 300)}`);
  await ok(c, 'submit_document', { schemaName, name });
}

/** What only `c` has: the other company must never see any of it. */
/** An amount as views and prints write it, with thousands separators. */
const grouped = (amount: string, sep: string) =>
  amount.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
/**
 * Issue 239 (lead: words for people may group figures; data fields never
 * do): an owner sentence is a `sentence` object holding the words `en` and
 * `vi` (strings) and their `parts`. Only those words may group a figure.
 * Issue 241: a pack line's `sentence` has no `parts`: the line itself is the
 * typed data (its value, its detail), and its words also say dates, day
 * counts and document names, which are no amounts.
 */
const isSentence = (key: string, value: unknown): boolean => {
  if (key !== 'sentence' || !value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.en === 'string' &&
    typeof v.vi === 'string' &&
    (v.parts === undefined || Array.isArray(v.parts))
  );
};

/** An answer's text without its owner sentences. */
const withoutSentences = (text: string): string => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return text;
  }
  return JSON.stringify(json, (key, value) =>
    isSentence(key, value) ? undefined : value
  );
};

/**
 * Each figure an owner sentence says (en grouped with commas, vi with
 * dots and a decimal comma) and whether the same answer gives it, without
 * its sign, as a typed amount: in a data field or the sentence's `parts`,
 * never its words (null: no sentence). A sentence with `parts` (issue 239)
 * answers for every run of digits it says; one without (issue 241's pack
 * lines) for every figure it formats: grouped, or with a decimal mark.
 * A label a sentence's parts give (issue 239 round 2: an account such as
 * "131 - Receivables", a party, a document) is a name, not a figure, and
 * is read past.
 */
function sentenceFigures(
  text: string
): { figure: string; typed: boolean }[] | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const sentences: { en: string; vi: string; parts?: unknown }[] = [];
  const typed = new Set<string>();
  const norm = (v: string) => {
    const [int, frac = ''] = v.replace(/^[-+−]/, '').split('.');
    const f = frac.replace(/0+$/, '');
    return `${int.replace(/^0+(?=\d)/, '')}${f ? `.${f}` : ''}`;
  };
  const walk = (key: string, value: unknown) => {
    if (isSentence(key, value)) {
      // Its words are said; its parts are typed data like any other.
      sentences.push(value as { en: string; vi: string; parts?: unknown });
      walk('parts', (value as { parts?: unknown }).parts);
      return;
    }
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value))
      typed.add(norm(value));
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(k, v);
  };
  walk('', json);
  if (!sentences.length) return null;
  const out: { figure: string; typed: boolean }[] = [];
  for (const sentence of sentences) {
    const { parts } = sentence;
    const every = parts !== undefined;
    // Issue 239 round 2: the labels its parts give (an account, a party, a
    // document) are names, not figures: taken out of the words first.
    const names: string[] = [];
    // v49 S4-2: only the names its parts give (label, party), never any
    // other text a part might hold.
    const collect = (v: unknown, key = '') => {
      if (typeof v === 'string') {
        if (key === 'label' || key === 'party') names.push(v);
      } else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) collect(x, k);
    };
    collect(parts);
    names.sort((a, b) => b.length - a.length);
    const strip = (words: string) =>
      names.reduce((w, n) => w.split(n).join(' '), words);
    const en = strip(sentence.en);
    const vi = strip(sentence.vi);
    const enFigures = every
      ? /\d{1,3}(,\d{3})*(\.\d+)?/g
      : /\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d+/g;
    const viFigures = every
      ? /\d{1,3}(\.\d{3})*(,\d+)?/g
      : /\d{1,3}(\.\d{3})+(,\d+)?|\d+,\d+/g;
    for (const m of en.match(enFigures) ?? [])
      out.push({ figure: m, typed: typed.has(norm(m.replace(/,/g, ''))) });
    for (const m of vi.match(viFigures) ?? [])
      out.push({
        figure: m,
        typed: typed.has(norm(m.replace(/\./g, '').replace(',', '.'))),
      });
  }
  return out;
}
// verifier-2 r50 note 2: the amount as typed and as formatted (1.111.000,
// 1,111,000), so a formatted total alone would be caught too.
const secrets = (c: Co) => [
  c.name,
  c.party,
  c.mark,
  c.rate,
  grouped(c.rate, '.'),
  grouped(c.rate, ','),
  c.item,
];
const leaks = (text: string, from: Co) =>
  secrets(from).filter((s) => text.includes(s));

test('isolation: two Vietnamese companies with the same document names and their own text', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: cos.main.name, country: 'Vietnam' },
  });
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: cos.acme.id,
    companyName: cos.acme.name,
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'acme-vn made');
  cos.acme.agent = made.json.agentToken as string;
  cos.acme.approver = made.json.approverToken as string;

  for (const c of [cos.main, cos.acme]) {
    await ok(c, 'create_party', { name: c.party, role: 'Customer' });
    const fyo = companies()
      .find((x) => x.id === c.id)!
      .fyo()!;
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
          orderBy: 'name',
          order: 'asc',
          limit: 1,
        })) as { name: string }[]
      )[0].name;
    await ok(c, 'create_item', {
      name: c.item,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
      tax: null,
    });
    c.jv = (
      await ok(c, 'create_draft_journal_entry', {
        date: '2026-06-15',
        referenceNumber: c.mark,
        userRemark: c.mark,
        lines: [
          { account: '6422', debit: c.rate },
          { account: '4111', credit: c.rate },
        ],
      })
    ).name as string;
    await approveAndPost(c, 'JournalEntry', c.jv);
    const [r131] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { name: ['like', '131%'], isGroup: false },
      limit: 1,
    })) as { name: string }[];
    c.sinv = (
      await ok(c, 'create_draft_sales_invoice', {
        party: c.party,
        receivableAccount: r131.name,
        date: '2026-06-20',
        items: [{ item: c.item, quantity: 1, rate: c.rate, tax: null }],
      })
    ).name as string;
    await approveAndPost(c, 'SalesInvoice', c.sinv);
    const discarded = await ok(c, 'create_draft_sales_invoice', {
      party: c.party,
      receivableAccount: r131.name,
      date: '2026-06-21',
      items: [{ item: c.item, quantity: 1, rate: c.rate, tax: null }],
    });
    await ok(c, 'discard_draft', {
      schemaName: 'SalesInvoice',
      name: discarded.name,
      reason: c.mark,
    });
  }
  t.deepEqual(
    [cos.main.jv, cos.main.sinv, cos.main.apr],
    [cos.acme.jv, cos.acme.sinv, cos.acme.apr],
    `the same document and approval names in both: ${cos.main.jv}, ${cos.main.sinv}, ${cos.main.apr}`
  );
});

/** A value for a field, from the company's own data (null: none). */
function valueFor(
  c: Co,
  field: string,
  spec: Record<string, unknown>
): unknown {
  const pool: Record<string, unknown> = {
    schemaName: 'SalesInvoice',
    name: c.sinv,
    invoice: c.sinv,
    document: c.sinv,
    party: c.party,
    item: c.item,
    id: c.apr,
    account: '4111',
    // Issue 239 round 2: explain_change (an income account).
    subject: '4111',
    prefix: 'SINV-',
    from: '2026-01-01',
    to: '2026-12-31',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    date: '2026-12-31',
    asOf: '2026-12-31',
    asOfDate: '2026-12-31',
    // Issue 241 round 2: get_lender_pack (a month end).
    testDate: '2026-12-31',
    // Issue 241 round 3: get_board_summary (a month).
    month: '2026-12',
    year: 2026,
    // #94: get_form_990_summary (these companies have no nonprofit pack,
    // so it answers with its refusal, swept like any answer).
    fiscalYear: '2026',
    // #109: get_vat_return (these companies aren't Vietnamese, so it
    // answers with its refusal, swept like any answer).
    period: '2026-10',
    // #109 part 2: get_cit_quarters (swept like get_vat_return).
    annualEstimate: '0',
    // #103 round 4 (task 103p): get_form_941.
    quarter: 1,
    // #102 (core2 r138): get_form_1120_summary (these companies aren't
    // US C corporations, so it answers with its refusal, swept like any).
    taxYear: '2025',
  };
  if (field in pool) return pool[field];
  if (Array.isArray(spec.enum) && spec.enum.length) return spec.enum[0];
  return null;
}

/** Each must answer with the company's own text: the sweep reads data. */
const KEY_TOOLS = [
  'get_company_context',
  'get_number_series_history',
  'get_setup_status',
  'get_trial_balance',
  'get_general_ledger',
  'get_balance_sheet',
  'get_profit_and_loss',
  'get_party_statement',
  'list_outstanding_invoices',
  'get_vat_invoice_list',
  'get_approval',
  'list_approvals',
  'print_document',
  'list_agent_actions',
];
const UNREACHED_TOOLS = [
  // #128: documents to read, and only a Vietnamese company keeping its books
  // in another currency has VND rates; neither company here is one.
  'get_vnd_rates (documents)',
  // #104 P3a: a unit exists only on an association's books, and neither
  // company here is one.
  'get_unit_ledger (unit)',
  'where_is_batch (batch)',
  'where_is_serial (serialNumber)',
  'get_order (order)',
  'get_statutory_form (form)',
  // #108: the form's PDF, as get_statutory_form.
  'print_statutory_form (form)',
  // #108 part 3: the accounting books, as the forms.
  'get_accounting_book (book)',
  'print_accounting_book (book)',
  // #109 part 2: the PIT return takes the quarter's payroll runs.
  'get_pit_return (runs)',
  // #109 part 4: the year's runs. (#111 P4: get_fct_return's contractors
  // are optional now, so it is swept.)
  'get_pit_finalisation (runs)',
  'suggest_matches (line)',
  'get_bank_reconciliation (statement)',
  'calculate_vn_payroll (employees)',
  // Issue 233 round 2: get_budget_variance's budget is optional now (the
  // one in force), so it is swept.
  // #93: the sweep's companies have no projects.
  'get_project_comparison (projects)',
];

const results: Record<
  string,
  {
    tool: string;
    status: number;
    ok: boolean;
    own: boolean;
    formatted: boolean;
    raw: boolean;
    pdf: boolean;
    leaked: string[];
  }[]
> = {
  main: [],
  acme: [],
};
const unreached: string[] = [];

const before: Record<string, unknown> = {};

test('isolation: every read tool, with each company agent token', async (t) => {
  const said: string[] = [];
  before.main = await fileState(cos.main);
  before.acme = await fileState(cos.acme);
  const reads = Object.values(AGENT_TOOLS).filter((x) => x.kind === 'read');
  for (const tool of reads) {
    const schema = tool.input.schema() as {
      properties?: Record<string, Record<string, unknown>>;
      required?: string[];
    };
    for (const key of ['main', 'acme'] as const) {
      const c = cos[key];
      const input: Record<string, unknown> = {};
      let missing = '';
      for (const f of schema.required ?? []) {
        const v = valueFor(c, f, schema.properties?.[f] ?? {});
        if (v === null) missing = f;
        else input[f] = v;
      }
      for (const f of ['fromDate', 'toDate'])
        if (schema.properties?.[f] && !(f in input))
          input[f] = valueFor(c, f, {});
      if (missing) {
        if (key === 'main') unreached.push(`${tool.name} (${missing})`);
        continue;
      }
      const r = await call(
        'POST',
        `/api/agent-tools/${tool.name}`,
        c.agent,
        input
      );
      results[key].push({
        tool: tool.name,
        status: r.status,
        ok: !!r.json.success,
        own: secrets(c).some((s) => r.text.includes(s)),
        formatted: [grouped(c.rate, '.'), grouped(c.rate, ',')].some((s) =>
          withoutSentences(r.text).includes(s)
        ),
        raw: r.text.includes(c.rate),
        pdf: r.pdf,
        leaked: leaks(r.text, other(c)),
      });
      const figures = sentenceFigures(r.text);
      if (figures) {
        said.push(tool.name);
        t.deepEqual(
          figures.filter((x) => !x.typed).map((x) => x.figure),
          [],
          `${key}: ${tool.name}: each figure its sentence says (${figures.length}) is an amount the answer gives as typed`
        );
      }
    }
  }
  t.ok(
    said.includes('get_cash_bridge'),
    'an owner sentence was read (get_cash_bridge)'
  );
  t.ok(
    said.includes('explain_change'),
    'a driver sentence was read (explain_change)'
  );
  t.ok(
    said.includes('get_owner_brief'),
    "a pack line's sentence was read (get_owner_brief)"
  );
  for (const key of ['main', 'acme'] as const) {
    const leaked = results[key].filter((r) => r.leaked.length);
    t.deepEqual(
      leaked,
      [],
      `${key}: no read tool shows the other company's text`
    );
  }
  for (const key of ['main', 'acme'] as const) {
    const answered = results[key].filter((r) => r.ok);
    t.ok(
      answered.length >= 50,
      `${key}: ${answered.length} read tools answered (at least 50)`
    );
    t.ok(
      answered.some((r) => r.tool === 'get_number_series_history'),
      `${key}: number-series history is swept successfully`
    );
    const own = new Set(
      results[key].filter((r) => r.ok && r.own).map((r) => r.tool)
    );
    t.deepEqual(
      KEY_TOOLS.filter((x) => !own.has(x)),
      [],
      `${key}: the key read tools answer with the company's own text (${KEY_TOOLS.join(
        ', '
      )})`
    );
  }
  // A read tool the sweep can't fill (a required field with no value of the
  // company's here) is named, so a new one is seen and given a value.
  t.deepEqual(
    unreached,
    UNREACHED_TOOLS,
    'the read tools not swept are these, each for a field this sweep has no value for'
  );
});

const KEY_VIEWS = [
  '/api/view/company',
  '/api/view/number-series-history',
  '/api/view/trial-balance',
  '/api/view/ledger',
  '/api/view/general-ledger',
  '/api/view/balance-sheet',
  '/api/view/document/:schemaName/:name',
  '/api/view/party-statement',
  '/api/view/print/:schemaName/:name',
  '/api/view/vat-invoices',
  '/api/view/agent-actions',
];

/**
 * Every GET route under /api/view, as server/routes/view.ts registers it on a
 * router (r129: it registers from VIEW_PATHS now, so not read from its text).
 */
function viewRoutes(): string[] {
  const router = new Router();
  registerViews(router);
  return router.routes
    .filter((r) => r.method === 'GET' && r.pattern.startsWith('/api/view/'))
    .map((r) => r.pattern);
}

/** A view's query value from the company's own data (null: none). */
function viewValue(c: Co, field: string): string | null {
  const pool: Record<string, string> = {
    from: '2026-01-01',
    to: '2026-12-31',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    date: '2026-12-31',
    asOf: '2026-12-31',
    account: '4111',
    party: c.party,
    item: c.item,
    kind: 'sales',
    invoice: c.sinv,
    schemaName: 'SalesInvoice',
    prefix: 'SINV-',
  };
  return pool[field] ?? null;
}

const viewResults: Record<
  string,
  {
    route: string;
    status: number;
    own: boolean;
    formatted: boolean;
    raw: boolean;
    pdf: boolean;
    leaked: string[];
  }[]
> = {
  main: [],
  acme: [],
};

test('isolation: every /api/view route, with each company approver token', async (t) => {
  const routes = viewRoutes();
  t.ok(
    routes.length >= 60,
    `${routes.length} view routes read from server/routes/view.ts`
  );
  for (const key of ['main', 'acme'] as const) {
    const c = cos[key];
    const params: Record<string, string> = {
      schemaName: 'SalesInvoice',
      name: c.sinv,
      invoice: c.sinv,
      party: c.party,
      sha256: '0'.repeat(64),
    };
    for (const route of routes) {
      const p = route.replace(/:([A-Za-z0-9]+)/g, (_, k: string) =>
        encodeURIComponent(params[k] ?? 'x')
      );
      // A view that needs parameters names them (400, details.issues "is
      // required"); they are filled from this company's own values and
      // the view is asked again.
      let r = await call('GET', p, c.approver);
      const query: Record<string, string> = {};
      for (let round = 0; round < 2 && r.status === 400; round++) {
        const issues = (
          (r.json.details as { issues?: { field: string; message: string }[] })
            ?.issues ?? []
        ).filter((i) => /is required/.test(i.message));
        const fill = issues
          .map((i) => [i.field, viewValue(c, i.field)] as const)
          .filter(([, v]) => v !== null);
        if (!fill.length || fill.length < issues.length) break;
        for (const [f, v] of fill) query[f] = v as string;
        r = await call(
          'GET',
          `${p}?${new URLSearchParams(query).toString()}`,
          c.approver
        );
      }
      viewResults[key].push({
        route,
        status: r.status,
        own: secrets(c).some((s) => r.text.includes(s)),
        formatted: [grouped(c.rate, '.'), grouped(c.rate, ',')].some((s) =>
          withoutSentences(r.text).includes(s)
        ),
        raw: r.text.includes(c.rate),
        pdf: r.pdf,
        leaked: leaks(r.text, other(c)),
      });
    }
    t.deepEqual(
      viewResults[key].filter((r) => r.leaked.length),
      [],
      `${key}: no view shows the other company's text`
    );
  }
  for (const key of ['main', 'acme'] as const) {
    const answered = viewResults[key].filter((r) => r.status === 200);
    t.ok(
      answered.length >= 45,
      `${key}: ${answered.length} views answered (at least 45)`
    );
    const own = new Set(
      viewResults[key]
        .filter((r) => r.status === 200 && r.own)
        .map((r) => r.route)
    );
    t.deepEqual(
      KEY_VIEWS.filter((x) => !own.has(x)),
      [],
      `${key}: the key views answer with the company's own text`
    );
  }
});

/** What a company's file holds: ledger rows, approvals, tool calls. */
async function fileState(c: Co) {
  const fyo = companies()
    .find((x) => x.id === c.id)!
    .fyo()!;
  return {
    ledger: await fyo.db.count('AccountingLedgerEntry'),
    approvals: await fyo.db.count('AgentApproval'),
    calls: await fyo.db.count('AgentToolCall'),
  };
}

test('isolation: the JSON answers give amounts as typed; only the PDFs format them, and the leak check reads both forms (verifier-2 r50 note 2, r52 note 2)', (t) => {
  for (const key of ['main', 'acme'] as const) {
    const all = [
      ...results[key].map((r) => ({
        at: r.tool,
        raw: r.raw,
        formatted: r.formatted,
        pdf: r.pdf,
      })),
      ...viewResults[key].map((r) => ({
        at: r.route,
        raw: r.raw,
        formatted: r.formatted,
        pdf: r.pdf,
      })),
    ];
    const raw = all.filter((r) => r.raw && !r.pdf).map((r) => r.at);
    t.ok(
      raw.length >= 15,
      `${key}: its own amount ${cos[key].rate} appears as typed in ${raw.length} JSON answers`
    );
    t.deepEqual(
      all.filter((r) => r.formatted && !r.pdf).map((r) => r.at),
      [],
      `${key}: no JSON answer formats it`
    );
    t.ok(
      all.some((r) => r.formatted && r.pdf),
      `${key}: a PDF prints it formatted (${grouped(
        cos[key].rate,
        '.'
      )} or ${grouped(
        cos[key].rate,
        ','
      )}), which the leak check also looks for`
    );
  }
  t.end();
});

test("isolation: PDF answers too: their text is read, shows the company's own, and nothing of the other's (verifier-2 r52 note 2)", (t) => {
  for (const key of ['main', 'acme'] as const) {
    const pdfs = [
      ...results[key]
        .filter((r) => r.pdf)
        .map((r) => ({ at: r.tool, own: r.own, leaked: r.leaked })),
      ...viewResults[key]
        .filter((r) => r.pdf)
        .map((r) => ({ at: r.route, own: r.own, leaked: r.leaked })),
    ];
    t.deepEqual(
      pdfs.map((p) => p.at).sort(),
      [
        '/api/view/party-statement.pdf',
        'print_document',
        'print_pack',
        'print_party_statement',
      ],
      `${key}: the PDF answers read: the party statement (view and tool), print_document and print_pack (issue 241)`
    );
    t.deepEqual(
      pdfs.filter((p) => !p.own).map((p) => p.at),
      [],
      `${key}: each PDF's text shows the company's own (so the text is really read)`
    );
    t.deepEqual(
      pdfs.filter((p) => p.leaked.length),
      [],
      `${key}: no PDF shows the other company's text`
    );
  }
  t.end();
});

test('isolation: the sweeps wrote nothing in either file', async (t) => {
  t.deepEqual(
    { main: await fileState(cos.main), acme: await fileState(cos.acme) },
    before,
    'ledger rows, approvals and recorded tool calls unchanged in both'
  );
});

test('isolation: asking for the other company is refused (plan §6)', async (t) => {
  for (const key of ['main', 'acme'] as const) {
    const c = cos[key];
    const o = other(c);
    const named = await call(
      'POST',
      '/api/agent-tools/get_company_context',
      c.agent,
      { company: o.id }
    );
    t.deepEqual(
      [named.status, named.json.code],
      [400, 'VALIDATION_ERROR'],
      `${key}: a "company" field in a tool's input is an unknown field`
    );
    const header = async (
      p: string,
      token: string,
      method = 'GET',
      body?: unknown
    ) => {
      const res = await fetch(`${running.url}${p}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          'x-pacioli-company': o.id,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, text: await res.text() };
    };
    const asTool = await header(
      '/api/agent-tools/get_company_context',
      c.agent,
      'POST',
      {}
    );
    t.deepEqual(
      [
        asTool.status,
        /company_mismatch/.test(asTool.text),
        leaks(asTool.text, o),
      ],
      [403, true, []],
      `${key}: an agent tool with X-Pacioli-Company: ${o.id}: 403 company_mismatch`
    );
    for (const p of [
      '/api/session',
      '/api/companies',
      '/api/approvals',
      `/api/approvals/${c.apr}`,
      '/api/view/company',
    ]) {
      const r = await header(p, c.approver);
      t.deepEqual(
        [r.status, /company_mismatch/.test(r.text), leaks(r.text, o)],
        [403, true, []],
        `${key}: ${p} with X-Pacioli-Company: ${o.id}: 403 company_mismatch, nothing of ${o.id}'s`
      );
    }
  }
});

test("isolation (#64): acme archived: only main is open; acme's tokens get 401, and main's key tools and views show nothing of acme's", async (t) => {
  const done = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    {
      approverId: 'owner-1',
      reason: '#64 isolation',
    }
  );
  t.equal(done.status, 200, 'acme archived');
  t.deepEqual(
    companies().map((c) => c.id),
    ['main'],
    'only main is open'
  );
  for (const [what, p, token, method] of [
    [
      'agent tool',
      '/api/agent-tools/get_company_context',
      cos.acme.agent,
      'POST',
    ],
    ['session', '/api/session', cos.acme.approver, 'GET'],
    ['a view', '/api/view/company', cos.acme.approver, 'GET'],
  ] as const) {
    const r = await call(method, p, token, method === 'POST' ? {} : undefined);
    t.deepEqual(
      [
        r.status,
        ((r.json.error as { code?: string }) ?? {}).code,
        leaks(r.text, cos.main),
        leaks(r.text, cos.acme),
      ],
      [401, 'company_token_required', [], []],
      `acme's token on ${what}: 401, and nothing of either company's`
    );
  }
  const c = cos.main;
  const leaked: string[] = [];
  for (const name of KEY_TOOLS) {
    const tool = AGENT_TOOLS[name];
    const schema = tool.input.schema() as {
      properties?: Record<string, Record<string, unknown>>;
      required?: string[];
    };
    const input: Record<string, unknown> = {};
    for (const f of schema.required ?? [])
      input[f] = valueFor(c, f, schema.properties?.[f] ?? {});
    for (const f of ['fromDate', 'toDate'])
      if (schema.properties?.[f] && !(f in input))
        input[f] = valueFor(c, f, {});
    const r = await call('POST', `/api/agent-tools/${name}`, c.agent, input);
    if (leaks(r.text, cos.acme).length) leaked.push(name);
  }
  for (const route of KEY_VIEWS) {
    const p = route.replace(/:([A-Za-z0-9]+)/g, (_, k: string) =>
      encodeURIComponent(
        (
          {
            schemaName: 'SalesInvoice',
            name: c.sinv,
            party: c.party,
          } as Record<string, string>
        )[k] ?? 'x'
      )
    );
    let r = await call('GET', p, c.approver);
    if (r.status === 400) {
      const q: Record<string, string> = {};
      for (const i of (r.json.details as { issues?: { field: string }[] })
        ?.issues ?? [])
        q[i.field] = viewValue(c, i.field) ?? '';
      r = await call(
        'GET',
        `${p}?${new URLSearchParams(q).toString()}`,
        c.approver
      );
    }
    if (leaks(r.text, cos.acme).length) leaked.push(route);
  }
  t.deepEqual(
    leaked,
    [],
    "main's key tools and views: nothing of archived acme's"
  );
});

test('isolation: close', async (t) => {
  await running.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.deepEqual(
    companies().map((c) => c.id),
    ['main'],
    'back to main only'
  );
});
