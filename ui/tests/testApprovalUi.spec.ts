/**
 * The approval UI (Spike 06 WP1), against a real server on a synthetic
 * company:
 *
 * - serving: `/` is the built UI, `/api/…` unchanged, assets only from
 *   ui/dist/assets, no token in any served file;
 * - the gate, through the UI's own API client (ui/src/lib/api.ts): no token,
 *   a wrong token and the agent token are refused, and the UI adds no route
 *   that decides;
 * - the detail shows the stored snapshot even after the live draft changes;
 * - an unbalanced summary or document is flagged and Approve is withheld;
 * - decide, then the list and detail show the decision; submit_batch posts
 *   the approved batch;
 * - the read-only views (WP5) through the same client on the real
 *   /api/view routes: approver token only, the payloads the pages read;
 * - money is shown exactly, in the currency's decimals.
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { startServer, RunningServer } from 'server/app';
import { frameCsp } from 'server/routes/ui';
import { CASH_FLOW_LINES as MODEL_CASH_FLOW_LINES } from 'models/statements/classification';
import { ApprovalRecord, describeApproval } from 'agent-tools/approvals';
import {
  BatchItem as ServerBatchItem,
  summarizeBatch,
} from 'agent-tools/batches';
import { getFyo } from 'server/core';
import { AGENT_TOKEN_NOTE } from 'server/cashiers';
import test from 'tape';
import { COMPANY as SAMPLE_COMPANY } from '../gallery/sample/company';
import { INBOX as SAMPLE_INBOX } from '../gallery/sample/inbox';
import { ApiError, createApi, isTokenRefusal } from '../src/lib/api';
import {
  emptyInvoiceLine,
  invoiceBody,
  invoiceIssues,
  invoiceSubtotal,
  journalBody,
  newInvoiceForm,
  quantityIssue,
  sentItems,
  serverIssues,
} from '../src/lib/draftForm';
import {
  REFUSALS,
  batchStopText,
  ownDraftNote,
  refusalKey,
  refusalText,
  refusalWords,
  requestReason,
  samePrincipal,
} from '../src/lib/ownDraft';
import { buildAssets, isNewerBuild } from '../src/lib/build';
import * as agentAccessLib from '../src/lib/agentAccess';
import * as focusLib from '../src/lib/focusHeading';
import {
  formatDay,
  i18nDev,
  LANGUAGES,
  TABLES,
  translate,
  translateCount,
} from '../src/lib/i18n';
import { langFor, pack } from '../src/locales';
import {
  documentEnteredUnits,
  enteredUnits,
  isSignedShape,
  quoteFilterParam,
  rateInUnit,
  signedEnteredUnits,
} from '../src/lib/catalog';
import { canPrint, fontMissing, isPdf, pdfBytes } from '../src/lib/print';
import type { PrintResult } from '../src/lib/print';
import {
  attachedBy,
  dispositionName,
  fileChanged,
  filesDiff,
  sameFiles,
  sourcePairs,
  sourceState,
  showAs,
  signedSources,
  sizeParts,
  sniff,
  viewable,
} from '../src/lib/sources';
import type { SourceFile, SourceHistory } from '../src/lib/sources';
import {
  GROUP_REFERENCE_SCHEMAS,
  groupFix,
  referenceSchemaKey,
} from '../src/lib/groupAccounts';
import type { GroupAccountReferencesView } from '../src/lib/groupAccounts';
import {
  dateExample,
  fiscalYearEnd,
  fiscalYearFor,
  fiscalYearStartFrom,
  formFor,
  isDate,
  SETUP_REFUSALS,
  setupBody,
  setupField,
  setupIssues,
} from '../src/lib/setup';
import type { SetupCountry, SetupStatus } from '../src/lib/setup';
import {
  MOVEMENT_TYPES,
  movementTypeKey,
  rnbSums,
  serialStatusKey,
  stockLinks,
  stockPostedTotal,
  VALUATION_METHODS,
  valuationKey,
  viewFieldIssues,
} from '../src/lib/stock';
import type {
  ReceivedNotBilledView,
  StockBalanceView,
  StockLedgerView,
  StockValueTie,
} from '../src/lib/stock';
import {
  ALLOCATION_KIND_KEY,
  ALLOCATION_KINDS,
  ASSET_STATUS,
  ASSET_STATUSES,
  assetStatus,
  lastMonth,
  registerTie,
  scheduleTie,
  unpostedAllocation,
  unpostedDepreciation,
} from '../src/lib/assets';
import {
  DISCOUNT_KIND_KEY,
  DISCOUNT_KINDS,
  entryState,
  hasAmount,
  notRedeemable,
  pointsWorth,
  recordedAsOf,
  usedUp,
  validity,
} from '../src/lib/lists';
import type {
  CouponCode,
  CustomerLoyalty,
  LoyaltyEntry,
} from '../src/lib/lists';
import type {
  AllocationSchedule,
  AllocationsView,
  FixedAssetRegister,
  RegisterAsset,
} from '../src/lib/assets';
import {
  allNodes,
  loadSfc,
  mountedNodes,
  mountPage,
  mountSfc,
  renderSfc,
  settle,
  testBody,
  textOf,
} from './sfc';
import type { TestNode } from './sfc';
import { h } from 'vue';
import type {
  PriceListView,
  PriceListsView,
  QuoteView,
  QuotesView,
  UnitsView,
} from '../src/lib/catalog';
import {
  addDays,
  checkItems,
  closeDefault,
  historyPage,
  lockBody,
  lockChange,
  lockReasonIssue,
  monthEnd,
} from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import {
  addressText,
  ceTable,
  CASH_FLOW_LINES,
  LEAD_STATUSES,
  leadStatusKey,
  cfColumns,
  cfRows,
  contactChange,
  coverageCount,
  equityLabel,
  formParams,
  hasTrace,
  rowsText,
  termParts,
  traceFor,
  formTieProblems,
  tieLines,
} from '../src/lib/reports';
import type {
  CashFlow,
  ChangesInEquity,
  ContactsView,
  FormLine,
  FormSummary,
  Lead,
  StatutoryForm,
  TaxTemplate,
} from '../src/lib/reports';
import type { LanguagePack } from '../src/locales/types';
import {
  currencyDecimals,
  formatAmount,
  toUnits,
  unitsToString,
} from '../src/lib/money';
import { bsRows, csvFileName, plColumns, plRows } from '../src/lib/statements';
import {
  balanceAt,
  cashMonths,
  compactNumber,
  fiscalYearToDate,
  niceTicks,
  profitMonths,
  shortMonth,
} from '../src/lib/charts';
import type {
  BalanceSheet,
  GeneralLedger,
  ProfitAndLoss,
} from '../src/lib/statements';
import {
  clipboardCommand,
  clipboardCommands,
  powershellQuote,
  serverOs,
  shellQuote,
} from '../src/lib/signin';
import {
  CompanyView,
  DocumentViewPayload,
  LedgerView,
  PlainTrialBalance,
  AgentAction,
  AgentActionsView,
  creatingReason,
  defaultPeriod,
  documentState,
  documentStatusKey,
  DOCUMENT_SCHEMAS,
  fetchCreatingReason,
  ledgerProblems,
  referenceLink,
  trialBalanceRows,
} from '../src/lib/views';
import {
  documentTypeKey,
  documentTypeKeys,
  documentTypeName,
  NAMED_TYPES,
  paymentTypeKey,
} from '../src/lib/docTypes';
import { titleHold } from '../src/lib/usePageTitle';
import {
  ORDER_SCHEMAS,
  deliveryTracked,
  orderShownKey,
  orderStateKey,
  returnedOf,
} from '../src/lib/orders';
import {
  Approval,
  Batch,
  BatchSummary,
  approvalApproveBlockers,
  approvalImbalance,
  batchApproveBlockers,
  approvalRow,
  batchRow,
  contentOf,
  decisionInput,
  decisionLabel,
  documentSummary,
  documentView,
  isDecidable,
  isLapsed,
  listRows,
  looksLikeAgentId,
  missingFields,
  postingNotice,
  journalParty,
  journalSettles,
  lineParts,
  settlesOf,
  settlesRows,
  summaryBalanceIssue,
  unbalancedDocuments,
} from '../src/lib/view';
import type { Snapshot } from '../src/lib/view';

/**
 * #57 (lead r37): a day `n` days before today, as the core reads today (the
 * local calendar date). The till sells today, so its stock and earlier sales
 * are dated just before it, whatever today is (a fixed November date was in
 * the future under a pinned clock before November).
 */
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const two = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

const APPROVER_TOKEN = 'ui-test-approver-token-0123456789abcdef';
const AGENT_TOKEN = 'ui-test-agent-token-0123456789abcdef01';

const root = path.resolve(__dirname, '..', '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ui-'));
const uiDist = path.join(tmpDir, 'dist');
const dbPath = path.join(tmpDir, 'ui.books.db');
// #57: the company's year is stated. The spec's documents and periods are
// in 2026, and a company set up without one takes the year of "today".
const newCompany = {
  companyName: 'UI Test Co',
  country: 'United States',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
};

let server: RunningServer | undefined;
let api = createApi();
let expense = '';

async function agentTool(name: string, input: Record<string, unknown>) {
  const res = await fetch(`${server!.url}/api/agent-tools/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: JSON.stringify({
      agentId: 'ui-test-agent',
      reason: 'ui test',
      ...input,
    }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await res.json()) as any;
  if (!json.success) throw new Error(`${name}: ${json.code} ${json.error}`);
  return json.result;
}

let seq = 0;
const key = (label: string) => `ui-test-${label}-${++seq}`;

/**
 * What the mounted pages saved (`downloadBytes`'s arguments): there is no
 * browser to save to. Mocked for every page from the first mount, since a
 * page compiled once keeps the modules it bound then.
 */
const downloads: unknown[][] = [];
/**
 * #68 (lead r90): where the pages moved focus after an action (focusAfter's
 * selectors; no DOM here), and how often Connect your agent reads again.
 * Mocked for every page from the first mount, as downloads are.
 */
const focusedAfter: string[] = [];
/**
 * tools-verify2 r72: whether each selector the pages asked focus to move to
 * was on the rendered page when the real focusAfter would look (a turn
 * later). Recording the selector alone passed while Companies' reload had
 * unmounted the key card the selector named.
 */
const focusChecks: { sel: string; found: boolean }[] = [];
/** focusAfter's selectors, looked up in the mounted pages' nodes. */
function findFocusTarget(sel: string): boolean {
  const nodes = mountedNodes();
  let m: RegExpMatchArray | null;
  if ((m = /^#([\w-]+)$/.exec(sel)))
    return nodes.some((n) => n.props.id === m![1]);
  if ((m = /^\[data-test="([\w-]+)"\]$/.exec(sel)))
    return nodes.some((n) => n.props['data-test'] === m![1]);
  // The shell's <main> isn't mounted here: the page's own heading.
  if (sel === 'main h1') return nodes.some((n) => n.tag === 'h1');
  throw new Error(`focusAfter mock: no lookup for ${sel}`);
}
let agentPollMs = agentAccessLib.AGENT_POLL_MS;

/**
 * #58: a page of the app mounted against the suite's server, rendered (not
 * read as text): the real API client at the server, signed in with the
 * approver token; the build check left out; downloads recorded.
 */
function mountApp(
  page: string,
  route: string,
  props: Record<string, unknown> = {},
  mocks: Record<string, Record<string, unknown>> = {}
) {
  return mountPage(path.join(root, 'ui/src/pages', page), {
    route,
    props,
    mocks: {
      'lib/useApi': {
        api,
        token: () => APPROVER_TOKEN,
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => undefined },
      'lib/download': {
        downloadBytes: (...a: unknown[]) => downloads.push(a),
      },
      'lib/focusHeading': {
        ...focusLib,
        focusAfter: (sel: string) => {
          focusedAfter.push(sel);
          // The real one looks a turn later (setTimeout 0): so does this.
          return new Promise<boolean>((resolve) =>
            setTimeout(() => {
              const found = findFocusTarget(sel);
              focusChecks.push({ sel, found });
              resolve(found);
            }, 0)
          );
        },
      },
      'lib/agentAccess': { ...agentAccessLib, AGENT_POLL_MS: agentPollMs },
      ...mocks,
    },
  });
}

/**
 * #58: a card table as rendered: its classes and role; its rows (`rowTest`,
 * else every body row); the cells after a row's first that carry no label;
 * and the cells left out (cell-none) anywhere in it that hold something.
 */
function cardsOf(tbl: TestNode | undefined, rowTest?: string) {
  const nodes = tbl ? allNodes(tbl) : [];
  const rows = rowTest
    ? nodes.filter((n) => n.props['data-test'] === rowTest)
    : nodes
        .filter((n) => n.tag === 'tbody')
        .flatMap((b) => b.children.filter((r) => r.tag === 'tr'));
  const tds = (r: TestNode) => r.children.filter((c) => c.tag === 'td');
  const classes = (n: TestNode) =>
    String(n.props.class ?? '')
      .split(/\s+/)
      .filter(Boolean);
  return {
    classes: tbl ? classes(tbl) : [],
    role: tbl?.props.role,
    rows: rows.length,
    cells: rows.map((r) => tds(r).length),
    unlabelled: rows
      .flatMap((r) => tds(r).slice(1))
      .filter((c) => !c.props['data-label']).length,
    leftOut: nodes.filter(
      (n) => n.tag === 'td' && classes(n).includes('cell-none')
    ).length,
    leftOutFull: nodes.filter(
      (n) =>
        n.tag === 'td' &&
        classes(n).includes('cell-none') &&
        textOf(n).trim() !== ''
    ).length,
  };
}

/**
 * #58: the nav as rendered at each route: its top links, the group row
 * shown there (its links and label), the links marked current, and the
 * route's name as the app's routes resolve it.
 */
async function navAt(routes: string[]) {
  const nav = await mountPage(path.join(root, 'ui/src/components/NavBar.vue'), {
    route: '/',
  });
  const hrefs = (n?: TestNode) =>
    (n ? allNodes(n) : [])
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
  const out: Record<
    string,
    {
      top: string[];
      row: string[];
      label: unknown;
      current: string[];
      name: string;
      path: string;
    }
  > = {};
  try {
    for (const r of routes) {
      await nav.push(r);
      const sub = nav.byTest('subnav')[0];
      out[r] = {
        top: allNodes(nav.root)
          .filter((n) => n.tag === 'a' && n.props['data-nav'])
          .map((n) => String(n.props.href)),
        row: hrefs(sub),
        label: sub?.props['aria-label'] ?? null,
        current: allNodes(nav.root)
          .filter((n) => n.tag === 'a' && n.props['aria-current'] === 'page')
          .map((n) => String(n.props.href)),
        name: String(nav.router.currentRoute.value.name ?? ''),
        path: nav.router.currentRoute.value.path,
      };
    }
  } finally {
    nav.unmount();
  }
  return out;
}

/** A view fixture (synthetic), as the server's view gives it. */
function viewFixture(file: string) {
  return JSON.parse(
    fs.readFileSync(path.join(root, 'ui/tests/fixtures/view', file), 'utf8')
  );
}

/** Mount a component with the real api behind it (no page mocks). */
function mountPart(file: string, props: Record<string, unknown>) {
  return mountPage(path.join(root, 'ui/src/components', file), {
    props,
    mocks: {
      'lib/useApi': {
        api,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    },
  });
}

async function draftJE(date: string, amount: string, remark: string) {
  const fyo = getFyo();
  if (!expense) {
    const leaf = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[];
    expense = leaf[0].name;
  }
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts: [
      { account: expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  return je.name as string;
}

async function requestBatch(names: string[]) {
  const out = await agentTool('request_batch_approval', {
    idempotencyKey: key('batch'),
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  return out.batch as Batch;
}

const get = (p: string, headers: Record<string, string> = {}) =>
  fetch(`${server!.url}${p}`, { headers });

/* ------------------------------------------------------------------ */

test('ui: build the UI and start a server that serves it', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  process.env.PACIOLI_UI_DIR = uiDist;
  execFileSync(
    process.execPath,
    [path.join(root, 'ui', 'build.mjs'), '--out', uiDist, '--quiet'],
    {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
    }
  );
  t.ok(
    fs.existsSync(path.join(uiDist, 'index.html')),
    'ui/build.mjs wrote index.html'
  );

  server = await startServer({ port: 0, dbPath, newCompany });
  api = createApi(`${server.url}/`);
  t.pass(`server on ${server.url}`);
});

test('ui: / serves the page, /api stays JSON, /api/health unchanged', async (t) => {
  const page = await get('/');
  t.equal(page.status, 200);
  t.ok(page.headers.get('content-type')?.startsWith('text/html'), 'HTML at /');
  t.equal(page.headers.get('cache-control'), 'no-store');
  const csp = page.headers.get('content-security-policy') ?? '';
  t.ok(
    csp.includes("script-src 'self'") && !csp.includes('unsafe'),
    `CSP: ${csp}`
  );
  t.equal(
    csp,
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob:",
      "frame-src 'self'",
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "object-src 'none'",
    ].join('; '),
    '#36 r19: frames from this server only (the PDF frame); blob: for images only; object-src none'
  );
  t.notOk(
    /frame-src[^;]*blob:/.test(csp),
    'no PDF in a blob frame any more: blob: is out of frame-src'
  );
  t.equal(page.headers.get('x-content-type-options'), 'nosniff');
  const html = await page.text();
  t.ok(html.includes('<div id="app">'), 'the SPA shell');
  t.notOk(
    /<script(?![^>]*\bsrc=)[^>]*>|<style|\sstyle=/.test(html),
    'no inline script or style (the CSP allows none)'
  );

  const index = (await (await get('/api')).json()) as {
    app: string;
    endpoints: Record<string, string>;
  };
  t.equal(index.app, 'pacioli', '/api is still the JSON index');
  t.ok(index.endpoints.ui.startsWith('GET /'), '/api names the UI');

  const health = await get('/api/health');
  t.equal(health.status, 200);
  const h = (await health.json()) as {
    status: string;
    app: string;
    company: { currency: string };
  };
  t.equal(h.status, 'ok', 'Local App health check unchanged');
  t.equal(h.app, 'pacioli');
  t.equal((await get('/health')).status, 200, '/health unchanged');
});

test('ui r19: the PDF frame (#36): its files, its CSP, and pdf.js as shipped', async (t) => {
  const host = new URL(server!.url).host;
  const frame = await get('/pdf-frame/pdf-frame.html');
  const fcsp = frame.headers.get('content-security-policy') ?? '';
  t.equal(frame.status, 200, 'the frame page is served');
  t.equal(
    fcsp,
    [
      "default-src 'none'",
      `script-src 'self' http://${host}`,
      `worker-src blob: 'self' http://${host}`,
      `style-src 'self' http://${host}`,
      'img-src blob: data:',
      "base-uri 'none'",
      "form-action 'none'",
    ].join('; '),
    'its own CSP: default none; this server for its scripts, styles and the worker; images from blob:/data:'
  );
  t.ok(
    !/connect-src|frame-src|object-src|unsafe|\*/.test(fcsp),
    'no connect-src (no fetch, XHR or WebSocket), no frames or objects, nothing unsafe, no wildcard'
  );
  const html = await frame.text();
  t.ok(
    /<script src="pdf-frame\.js" defer><\/script>/.test(html) &&
      !/<script(?![^>]*\bsrc=)[^>]*>|<style|\sstyle=/.test(html),
    'its script and styles are files (nothing inline)'
  );
  const pdfjsDir = path.join(
    root,
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build'
  );
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const res = await get(`/pdf-frame/pdfjs/${f}`);
    const body = Buffer.from(await res.arrayBuffer());
    t.deepEqual(
      [
        res.status,
        res.headers.get('content-type'),
        res.headers.get('access-control-allow-origin'),
        res.headers.get('content-security-policy') === fcsp,
        body.equals(fs.readFileSync(path.join(pdfjsDir, f))),
      ],
      [200, 'text/javascript; charset=utf-8', '*', true, true],
      `${f}: pdfjs-dist's own file, as a module any origin may import (the frame's origin is opaque)`
    );
  }
  for (const p of [
    '/pdf-frame/pdfjs/pdf.sandbox.min.mjs',
    '/pdf-frame/pdfjs/pdf.mjs',
    '/pdf-frame/index.html',
    '/pdf-frame/%2E%2E%2Findex.html',
    '/pdf-frame/pdfjs/..%2F..%2Findex.html',
  ]) {
    const res = await get(p);
    t.equal(res.status, 404, `${p}: 404`);
    await res.arrayBuffer();
  }
  const sandboxFiles = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? sandboxFiles(path.join(dir, d.name))
          : /sandbox|viewer|\.map$|cmaps|standard_fonts|\.wasm$/.test(d.name)
          ? [d.name]
          : []
      );
  t.deepEqual(
    [
      fs.readdirSync(path.join(uiDist, 'pdf-frame')).sort(),
      fs.readdirSync(path.join(uiDist, 'pdf-frame', 'pdfjs')).sort(),
      sandboxFiles(uiDist),
    ],
    [
      ['pdf-frame.css', 'pdf-frame.html', 'pdf-frame.js', 'pdfjs'],
      ['pdf.min.mjs', 'pdf.worker.min.mjs'],
      [],
    ],
    'the build ships the frame and two pdf.js files: no pdf.sandbox, viewer, maps, CMaps, fonts or wasm'
  );
  t.deepEqual(
    [
      '127.0.0.1:7430',
      'localhost',
      '[::1]:7430',
      'a b',
      'x"y',
      'e.example/p',
      "x';",
      '',
    ].map((h) => frameCsp(h).split('; ')[1]),
    [
      "script-src 'self' http://127.0.0.1:7430",
      "script-src 'self' http://localhost",
      "script-src 'self' http://[::1]:7430",
      "script-src 'self'",
      "script-src 'self'",
      "script-src 'self'",
      "script-src 'self'",
      "script-src 'self'",
    ],
    "the server's address only when Host is a plain host[:port]; otherwise 'self' alone"
  );
  t.end();
});

test('ui: every built asset is served with its own type (the font as font/ttf)', async (t) => {
  const assets = fs.readdirSync(path.join(uiDist, 'assets'));
  const TYPE: Record<string, RegExp> = {
    '.js': /^text\/javascript/,
    '.css': /^text\/css/,
    '.ttf': /^font\/ttf$/,
  };
  t.ok(
    assets.some((a) => a.endsWith('.ttf')),
    `the bundled font is an asset (${assets.join(', ')})`
  );
  for (const a of assets) {
    const res = await get(`/assets/${a}`);
    const type = res.headers.get('content-type') ?? '';
    const want = TYPE[path.extname(a)];
    t.ok(want?.test(type), `${a}: ${type}`);
    t.equal(res.headers.get('x-content-type-options'), 'nosniff');
    await res.arrayBuffer();
  }
  // The stylesheet loads the font from this server only.
  const css = assets.find((a) => a.endsWith('.css'));
  const text = css ? await (await get(`/assets/${css}`)).text() : '';
  const urls = [...text.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  t.ok(
    urls.length > 0 &&
      urls.every((u) => /^["']?(\.\/|\/assets\/)?[\w.-]+\.ttf["']?$/.test(u)),
    `the CSS loads only bundled files: ${urls.join(', ')}`
  );
});

test('ui: no token in any served file; assets only from ui/dist/assets', async (t) => {
  const html = await (await get('/')).text();
  const refs = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map(
    (m) => m[1]
  );
  t.ok(refs.length >= 2, `index.html references ${refs.join(', ')}`);

  const served: string[] = [html];
  for (const ref of refs) {
    const res = await get(`/${ref}`);
    t.equal(res.status, 200, `${ref} served`);
    served.push(await res.text());
  }
  served.push(await (await get('/api/health')).text());
  served.push(await (await get('/api')).text());
  for (const body of served) {
    if (body.includes(APPROVER_TOKEN) || body.includes(AGENT_TOKEN)) {
      t.fail('a token appears in a served file');
    }
  }
  t.pass(`${served.length} responses checked: neither token appears`);

  // Every file the build wrote, too.
  const files = [uiDist, path.join(uiDist, 'assets')].flatMap((d) =>
    fs
      .readdirSync(d)
      .map((f) => path.join(d, f))
      .filter((f) => fs.statSync(f).isFile())
  );
  t.ok(
    files.every((f) => !fs.readFileSync(f, 'utf8').includes(APPROVER_TOKEN)),
    `${files.length} built files hold no token`
  );

  for (const bad of [
    '/assets/..%2Findex.html',
    '/assets/..%2F..%2F..%2Fpackage.json',
    '/assets/%2E%2E%2Fpackage.json',
    '/assets/.hidden',
    '/assets/nope.js',
    '/index.html',
  ]) {
    t.equal((await get(bad)).status, 404, `${bad} → 404`);
  }
  // A literal dot segment is resolved by the URL parser before routing.
  t.equal(
    await (await get('/assets/%2E%2E')).text(),
    html,
    '/assets/%2E%2E is just /'
  );
});

test('ui: the UI adds only static GET and HEAD routes; none of them decides', async (t) => {
  const ui = server!.router.routes.filter(
    (r) => r.pattern === '/' || r.pattern.startsWith('/assets')
  );
  t.deepEqual(
    ui.map((r) => `${r.method} ${r.pattern}`).sort(),
    ['GET /', 'GET /assets/:file', 'HEAD /', 'HEAD /assets/:file'],
    'GET and HEAD on / and /assets/:file only'
  );
  t.deepEqual(
    server!.router.routes
      .filter((r) => r.method === 'HEAD')
      .map((r) => r.pattern)
      .filter((p) => p.startsWith('/api')),
    [],
    'no /api route takes HEAD'
  );
  const decide = server!.router.routes.filter(
    (r) => r.method === 'POST' && r.pattern.startsWith('/api/approvals')
  );
  // #11 adds request, post and settings: approver token only, like decide.
  t.deepEqual(
    decide.map((r) => r.pattern).sort(),
    // #11's routes, and #35's period lock (Spike 08 r3): all approver token
    // only, like decide.
    [
      '/api/approvals/:id/decide',
      '/api/approvals/:id/post',
      '/api/approvals/period-lock',
      '/api/approvals/request',
      '/api/approvals/settings',
    ],
    'every POST under /api/approvals is the approver surface (the only decide route is there)'
  );
  const post = await fetch(`${server!.url}/`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${AGENT_TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ decision: 'approve' }),
  });
  t.equal(post.status, 405, 'POST / is not a route');
});

/** One raw HTTP request; the exact bytes back (fetch would hide a body). */
function rawRequest(
  method: string,
  pathname: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  const url = new URL(server!.url);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(url.port), url.hostname);
    const chunks: Buffer[] = [];
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('error', reject);
    socket.on('end', () => {
      const all = Buffer.concat(chunks);
      const split = all.indexOf('\r\n\r\n');
      const [statusLine, ...lines] = all
        .subarray(0, split)
        .toString()
        .split('\r\n');
      resolve({
        status: Number(statusLine.split(' ')[1]),
        headers: Object.fromEntries(
          lines.map((l) => {
            const i = l.indexOf(':');
            return [l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()];
          })
        ),
        body: all.subarray(split + 4),
      });
    });
    socket.write(
      [
        `${method} ${pathname} HTTP/1.1`,
        `Host: ${url.host}`,
        'Connection: close',
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
        '',
        '',
      ].join('\r\n')
    );
  });
}

test('ui: HEAD on / and on an asset answers like GET, with no body and nothing private', async (t) => {
  const html = await (await get('/')).text();
  const asset = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map(
    (m) => `/${m[1]}`
  );
  const font = fs
    .readdirSync(path.join(uiDist, 'assets'))
    .find((a) => a.endsWith('.ttf'));
  const paths = ['/', ...asset, `/assets/${font}`, '/assets/nope.js'];
  for (const p of paths) {
    // The approver token on the request must not come back in any form.
    const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
    const g = await rawRequest('GET', p, auth);
    const h = await rawRequest('HEAD', p, auth);
    t.equal(h.status, g.status, `HEAD ${p}: ${h.status}, as GET`);
    t.equal(
      h.body.length,
      0,
      `HEAD ${p}: no body (GET has ${g.body.length} bytes)`
    );
    for (const k of [
      'content-type',
      'content-length',
      'cache-control',
      'content-security-policy',
      'x-content-type-options',
    ])
      t.equal(h.headers[k], g.headers[k], `HEAD ${p}: ${k} as GET`);
    t.notOk(h.headers['set-cookie'], `HEAD ${p}: no cookie`);
    const head = JSON.stringify(h.headers);
    t.ok(
      !head.includes(APPROVER_TOKEN) && !head.includes(AGENT_TOKEN),
      `HEAD ${p}: no token in the headers`
    );
  }
  const ttf = await rawRequest('HEAD', `/assets/${font}`);
  t.equal(
    ttf.headers['content-type'],
    'font/ttf',
    'HEAD on the font: font/ttf'
  );

  // /api keeps its methods: HEAD is not routed there.
  for (const p of [
    '/api/health',
    '/api/approvals',
    '/api/approvals/APB-0001/decide',
  ]) {
    const r = await rawRequest('HEAD', p);
    t.equal(r.status, 405, `HEAD ${p}: 405, unchanged`);
  }
  t.end();
});

test('ui s07 r6: the sign-in page names the token file this server read, never the token', async (t) => {
  const saved = {
    file: process.env.PACIOLI_APPROVER_TOKEN_FILE,
    mode: process.env.PACIOLI_INSTALL_MODE,
    claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
  };
  const help = async (headers: Record<string, string> = {}) => {
    const res = await get('/api/sign-in-help', headers);
    const text = await res.text();
    return { res, text, json: JSON.parse(text) as Record<string, unknown> };
  };
  try {
    // A source install whose token came from the environment (this test's
    // server): no file to name.
    delete process.env.PACIOLI_APPROVER_TOKEN_FILE;
    delete process.env.PACIOLI_INSTALL_MODE;
    delete process.env.PACIOLI_SETUP_CLAIM_FILE;
    let h = await help();
    t.equal(h.res.status, 200, 'GET /api/sign-in-help, no token needed');
    t.deepEqual(
      { ...h.json, platform: undefined },
      {
        mode: 'source',
        tokenFile: null,
        fromEnv: true,
        setup: null,
        platform: undefined,
      },
      'from the environment: no path, fromEnv'
    );
    t.equal(h.json.platform, process.platform, "the server's platform");

    // A source install that read a file (local-app/start.js sets this).
    const file = "/home/demo user/.pacioli data/approver's.token";
    process.env.PACIOLI_APPROVER_TOKEN_FILE = file;
    h = await help({ origin: 'https://another.example' });
    t.equal(h.json.tokenFile, file, 'names the file this server read');
    t.equal(h.json.fromEnv, false);
    t.equal(h.res.headers.get('cache-control'), 'no-store', 'never cached');
    t.deepEqual(
      [...h.res.headers.keys()].filter((k) => k.startsWith('access-control')),
      [],
      'no CORS header, even asked from another origin: another site cannot read it'
    );
    t.ok(
      !h.text.includes(APPROVER_TOKEN) && !h.text.includes(AGENT_TOKEN),
      'the response holds neither token'
    );

    // A path that holds the token itself is never sent.
    process.env.PACIOLI_APPROVER_TOKEN_FILE = `/tmp/${APPROVER_TOKEN}`;
    h = await help();
    t.equal(h.json.tokenFile, null, 'a path holding the token: not sent');
    t.notOk(
      h.text.includes(APPROVER_TOKEN),
      'and the token is not in the body'
    );

    // A plugin install: the setup page, no path.
    process.env.PACIOLI_APPROVER_TOKEN_FILE = file;
    process.env.PACIOLI_INSTALL_MODE = 'plugin';
    h = await help();
    t.deepEqual(
      [h.json.mode, h.json.tokenFile, h.json.fromEnv, h.json.setup],
      ['plugin', null, false, 'setup'],
      'plugin: the setup page, never a path'
    );

    // s07 r7: the plugin's launcher sets PACIOLI_SETUP_CLAIM_FILE (its /setup
    // is on exactly then), with or without the mode flag: plugin mode.
    delete process.env.PACIOLI_INSTALL_MODE;
    process.env.PACIOLI_SETUP_CLAIM_FILE =
      '/home/demo/.pacioli/approver.claimed';
    h = await help();
    t.deepEqual(
      [h.json.mode, h.json.tokenFile, h.json.setup],
      ['plugin', null, 'setup'],
      'the setup claim file alone: plugin mode, no path'
    );
    process.env.PACIOLI_SETUP_CLAIM_FILE = '  ';
    h = await help();
    t.equal(h.json.mode, 'source', 'a blank claim file is not plugin mode');
    delete process.env.PACIOLI_SETUP_CLAIM_FILE;

    // Read-only: GET only.
    const post = await fetch(`${server!.url}/api/sign-in-help`, {
      method: 'POST',
    });
    t.equal(post.status, 405, 'POST is not a route');
    await post.arrayBuffer();
  } finally {
    if (saved.file === undefined)
      delete process.env.PACIOLI_APPROVER_TOKEN_FILE;
    else process.env.PACIOLI_APPROVER_TOKEN_FILE = saved.file;
    if (saved.mode === undefined) delete process.env.PACIOLI_INSTALL_MODE;
    else process.env.PACIOLI_INSTALL_MODE = saved.mode;
    if (saved.claim === undefined) delete process.env.PACIOLI_SETUP_CLAIM_FILE;
    else process.env.PACIOLI_SETUP_CLAIM_FILE = saved.claim;
  }

  // The client reads it with no token.
  const client = await api.signInHelp();
  t.equal(client.mode, 'source', 'api.signInHelp() reads it, no token sent');
  t.end();
});

test('ui s07 r6: "Copy the command" shows a command that names the file, never the token', async (t) => {
  const file = '/home/demo/.pacioli/approver.token';
  t.equal(clipboardCommand('macos', file), `pbcopy < '${file}'`, 'macOS');
  t.equal(
    clipboardCommand('linux', file),
    `xclip -selection clipboard < '${file}'`,
    'Linux'
  );
  t.equal(
    clipboardCommand('windows', 'C:\\Users\\demo\\.pacioli\\approver.token'),
    "Get-Content -LiteralPath 'C:\\Users\\demo\\.pacioli\\approver.token' | Set-Clipboard",
    'Windows (PowerShell)'
  );
  // Paths with spaces and quotes stay one argument.
  t.equal(shellQuote("/a b/it's"), "'/a b/it'\\''s'", 'POSIX quoting');
  t.equal(
    powershellQuote("C:\\a b\\it's"),
    "'C:\\a b\\it''s'",
    'PowerShell quoting'
  );
  // s07 r7: PowerShell takes curly quotes as quotes too; doubled, each one.
  t.equal(
    powershellQuote('C:\\a\\it\u2019s \u2018x\u2019 \u201Ay\u201B'),
    "'C:\\a\\it\u2019\u2019s \u2018\u2018x\u2019\u2019 \u201A\u201Ay\u201B\u201B'",
    'PowerShell quoting: curly quotes doubled'
  );
  t.equal(
    clipboardCommand('windows', 'C:\\data [2026]\\approver.token'),
    "Get-Content -LiteralPath 'C:\\data [2026]\\approver.token' | Set-Clipboard",
    'PowerShell: -LiteralPath, so [ and ] are not wildcards'
  );
  t.deepEqual(
    [
      serverOs('darwin'),
      serverOs('linux'),
      serverOs('win32'),
      serverOs('freebsd'),
    ],
    ['macos', 'linux', 'windows', null],
    'the OS from the server platform'
  );
  t.deepEqual(
    clipboardCommands({ tokenFile: file, platform: 'darwin' }).map((c) => c.os),
    ['macos'],
    "the server's OS only"
  );
  t.deepEqual(
    clipboardCommands({ tokenFile: file, platform: 'freebsd' }).map(
      (c) => c.os
    ),
    ['macos', 'linux', 'windows'],
    'unknown: all three'
  );
  t.deepEqual(
    clipboardCommands({ tokenFile: null, platform: 'darwin' }),
    [],
    'no file: no command'
  );

  // The page, mounted (#58; was: TokenWhere and SignIn read as text): the
  // sign-in page shows where the token is; each button copies the command
  // shown beside it (a recording clipboard). An unknown OS: all three.
  const copiedText: string[] = [];
  const navBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (x: string) => void copiedText.push(x),
      },
    },
  });
  let shownCommands: string[] = [];
  let copiedSaid = 0;
  let whereShown = 0;
  try {
    const page = await mountApp(
      'SignIn.vue',
      '/sign-in',
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            signInHelp: async () => ({
              mode: 'source',
              tokenFile: file,
              fromEnv: false,
              setup: null,
              platform: 'freebsd',
            }),
          },
          token: () => null,
          handleError: String,
        },
      }
    );
    try {
      for (let i = 0; i < 40 && !page.byTest('token-command').length; i++)
        await settle(2);
      whereShown = page.byTest('token-where').length;
      shownCommands = page
        .byTest('token-command-text')
        .map((n) => textOf(n).trim());
      for (const b of page.byTest('token-command-copy')) {
        await (b.props.onClick as (e: unknown) => unknown)({});
        await settle();
      }
      copiedSaid = page.byTest('token-copied').length;
    } finally {
      page.unmount();
    }
  } finally {
    if (navBefore) Object.defineProperty(globalThis, 'navigator', navBefore);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
  t.deepEqual(
    [whereShown, shownCommands, copiedText, copiedSaid],
    [
      1,
      clipboardCommands({ tokenFile: file, platform: 'freebsd' }).map(
        (c) => c.command
      ),
      clipboardCommands({ tokenFile: file, platform: 'freebsd' }).map(
        (c) => c.command
      ),
      1,
    ],
    'the sign-in page shows it; each button copies the command shown beside it, and says so'
  );
  // Stays text: an absence in code (nothing here can reach the token).
  const vue = fs.readFileSync(
    path.join(root, 'ui', 'src', 'components', 'TokenWhere.vue'),
    'utf8'
  );
  t.notOk(
    /session\.|sessionStorage|localStorage|token\(\)|APPROVER_TOKEN/.test(
      vue.replace(/\/\*\*[\s\S]*?\*\//, '')
    ),
    'no token, session or storage in the component'
  );
  // The labels themselves (was: i18n.ts read as text).
  t.deepEqual(
    Object.entries(TABLES).flatMap(([lang, table]) =>
      Object.entries(table as Record<string, string>)
        .filter(([, v]) => /\.pacioli[\\/]approver\.token/.test(v))
        .map(([k]) => `${lang} ${k}`)
    ),
    [],
    'no fixed default path in the labels, in any language'
  );
  t.end();
});

test('ui #11: drafts from the UI, approver session only; the agent gets 403', async (t) => {
  const post = (kind: string, body: unknown, token?: string) =>
    fetch(`${server!.url}/api/ui/drafts/${kind}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  const read = async (res: Response) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ({ status: res.status, json: (await res.json()) as any });
  const leaf = (await getFyo().db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as { name: string }[];
  const expenseAccount = leaf[0].name;
  const je = (key: string, extra: Record<string, unknown> = {}) => ({
    draftedBy: '  Demo Approver ',
    idempotencyKey: key,
    date: '2026-03-12',
    userRemark: 'Office supplies paid in cash (UI draft)',
    lines: [
      { account: expenseAccount, debit: '25.00' },
      { account: 'Cash', credit: '25.00' },
    ],
    ...extra,
  });

  // The gate: every UI draft route.
  for (const kind of ['journal-entry', 'sales-invoice', 'purchase-invoice']) {
    t.equal(
      (await read(await post(kind, je('k-none-0001')))).status,
      401,
      `${kind}: no token, 401`
    );
    const agent = await read(await post(kind, je('k-agent-0001'), AGENT_TOKEN));
    t.deepEqual(
      [agent.status, agent.json.code],
      [403, 'FORBIDDEN'],
      `${kind}: the agent token, 403`
    );
    t.equal(
      (
        await read(
          await post(kind, je('k-wrong-0001'), 'not-the-approver-token-000000')
        )
      ).status,
      401,
      `${kind}: another token, 401`
    );
  }
  const get = await fetch(`${server!.url}/api/ui/drafts/journal-entry`, {
    headers: { authorization: `Bearer ${AGENT_TOKEN}` },
  });
  t.equal(get.status, 405, 'GET is not a route (POST only)');
  await get.arrayBuffer();

  // A person drafts a journal entry.
  const made = await read(
    await post('journal-entry', je('je-ui-0001'), APPROVER_TOKEN)
  );
  t.equal(made.status, 200, 'the approver drafts a journal entry');
  const name = (made.json.draft?.journalEntry?.name ??
    made.json.draft?.name) as string;
  t.ok(/^JV-/.test(name ?? ''), `draft ${name}`);
  t.equal(made.json.draftedBy, 'Demo Approver', 'draftedBy, trimmed');
  t.equal(made.json.replayed, false);
  if (!name) t.comment(JSON.stringify(made.json).slice(0, 400));
  const fyo = getFyo();
  const doc = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['name', 'submitted', 'userRemark'],
    filters: { name },
  })) as { submitted: number; userRemark: string }[];
  t.deepEqual(
    [doc[0]?.submitted ? 1 : 0, doc[0]?.userRemark],
    [0, 'Office supplies paid in cash (UI draft)'],
    'a DRAFT: nothing is posted by a UI draft route'
  );
  const actions = await api.view<AgentActionsView>(
    APPROVER_TOKEN,
    'agent-actions',
    {
      referenceType: 'JournalEntry',
      referenceName: name,
    }
  );
  t.deepEqual(
    actions.actions.map((a) => [a.tool, a.agentId, a.reason]),
    [
      [
        'create_draft_journal_entry',
        'human:Demo Approver',
        'Drafted in the approval UI by Demo Approver',
      ],
    ],
    'the action log names the person and the UI'
  );

  // A retry of the same Save replays; it never drafts twice.
  const again = await read(
    await post('journal-entry', je('je-ui-0001'), APPROVER_TOKEN)
  );
  t.deepEqual(
    [
      again.status,
      again.json.replayed,
      again.json.draft?.journalEntry?.name ?? again.json.draft?.name,
    ],
    [200, true, name],
    'the same key: replayed, the same draft'
  );

  // The core's own validation, word for word.
  const unbalanced = await read(
    await post(
      'journal-entry',
      je('je-ui-0002', {
        lines: [
          { account: expenseAccount, debit: '25.00' },
          { account: 'Cash', credit: '20.00' },
        ],
      }),
      APPROVER_TOKEN
    )
  );
  t.equal(unbalanced.status, 400, 'unbalanced: refused');
  t.ok(
    JSON.stringify(unbalanced.json.details).includes('differ by 5.00'),
    `the tool's own message: ${JSON.stringify(unbalanced.json.details).slice(
      0,
      160
    )}`
  );

  // Who drafted is the server's to set.
  for (const bad of [
    je('je-ui-0003', { agentId: 'ui-test-agent' }),
    je('je-ui-0004', { reason: 'mine' }),
    je('je-ui-0005', { draftedBy: '   ' }),
    je('short'),
  ]) {
    const r = await read(await post('journal-entry', bad, APPROVER_TOKEN));
    t.equal(
      r.status,
      400,
      `refused: ${JSON.stringify(
        r.json.details?.issues?.map((i: { field: string }) => i.field) ??
          r.json.code
      )}`
    );
  }
  t.end();
});

test('ui #2 #3 #4: the statements, as the views give them', async (t) => {
  const fixture = <T>(file: string, key: string) =>
    (
      JSON.parse(
        fs.readFileSync(
          path.join(root, 'ui', 'tests', 'fixtures', 'view', file),
          'utf8'
        )
      ) as Record<string, T>
    )[key];

  // Profit and loss: periods, total, comparison periods, comparison total.
  const pl = fixture<ProfitAndLoss>(
    'statement-pl-compare.json',
    'profitAndLoss'
  );
  const cols = plColumns(pl);
  t.deepEqual(
    cols.map((c) => (c.labelKey ? `[${c.label}]` : c.label)),
    [
      '2026-10',
      '2026-11',
      '2026-12',
      '[pl.total]',
      '2025-10',
      '2025-11',
      '2025-12',
      '[pl.compareTotal]',
    ],
    'P&L columns: the periods, the total, the comparison periods and total'
  );
  const rows = plRows(pl);
  t.deepEqual(
    rows.map((r) => r.kind),
    [
      ...pl.income.accounts.map(() => 'account'),
      'total',
      ...pl.expense.accounts.map(() => 'account'),
      'total',
      'net',
    ],
    'income, its total, expense, its total, net profit'
  );
  t.ok(
    rows.every((r) => r.values.length === cols.length),
    'every row has one value per column'
  );
  const net = rows[rows.length - 1];
  t.deepEqual(
    net.values,
    [
      ...pl.netProfit.amounts,
      pl.netProfit.total,
      ...pl.netProfit.comparative!.amounts,
      pl.netProfit.comparative!.total,
    ],
    'net profit as the view gives it, comparison included'
  );
  t.deepEqual(
    rows.filter((r) => r.kind === 'account').map((r) => [r.level, r.isGroup]),
    [...pl.income.accounts, ...pl.expense.accounts].map((a) => [
      a.level,
      a.isGroup,
    ]),
    'the account tree: level and group as given'
  );

  // An unpaired comparison (three periods against two): shown as given,
  // never re-paired; a missing comparison figure is empty, not zero.
  const unpaired: ProfitAndLoss = {
    ...pl,
    comparative: {
      ...pl.comparative!,
      periods: pl.comparative!.periods.slice(0, 2),
    },
    income: {
      accounts: [],
      total: {
        amounts: ['1.00', '2.00', '3.00'],
        total: '6.00',
        comparative: { amounts: ['4.00'], total: '4.00' },
      },
    },
    expense: {
      accounts: [],
      total: {
        amounts: ['0.00', '0.00', '0.00'],
        total: '0.00',
        comparative: { amounts: ['0.00', '0.00'], total: '0.00' },
      },
    },
    netProfit: {
      amounts: ['1.00', '2.00', '3.00'],
      total: '6.00',
      comparative: { amounts: ['4.00', '0.00'], total: '4.00' },
    },
  };
  t.equal(
    plColumns(unpaired).length,
    3 + 1 + 2 + 1,
    'three periods, two comparison periods: 7 columns'
  );
  t.deepEqual(
    plRows(unpaired)[0].values,
    ['1.00', '2.00', '3.00', '6.00', '4.00', '', '4.00'],
    'a comparison figure the view does not give: empty'
  );

  // Balance sheet: sections, the two profit rows, the totals, balanced.
  const bs = fixture<BalanceSheet>('statement-bs-compare.json', 'balanceSheet');
  const b = bsRows(bs);
  const labels = b.filter((r) => r.labelKey).map((r) => r.label);
  t.deepEqual(
    labels,
    [
      'bs.asset',
      'bs.totalAsset',
      'bs.liability',
      'bs.totalLiability',
      'bs.equity',
      'bs.profitBroughtForward',
      'bs.profitForPeriod',
      'bs.totalEquity',
      'bs.totalLiabilityAndEquity',
    ],
    'assets, liabilities, equity with the profit brought forward and for the period'
  );
  const at = (k: string) => b.find((r) => r.label === k)!;
  t.equal(
    at('bs.profitForPeriod').balance,
    bs.equity.profitForPeriod,
    'profit for the period as given'
  );
  t.equal(
    at('bs.totalLiabilityAndEquity').balance,
    bs.totalLiabilityAndEquity,
    'the grand total as given'
  );
  t.equal(
    at('bs.totalAsset').comparative,
    bs.comparative!.totalAsset,
    'the comparison column as given'
  );
  t.equal(
    b.filter((r) => r.kind === 'account').length,
    bs.asset.accounts.length +
      bs.liability.accounts.length +
      bs.equity.accounts.length,
    'every account'
  );
  t.ok(
    bsRows({ ...bs, comparative: null }).every((r) => r.comparative === ''),
    'no comparison: no comparison figures'
  );

  // General ledger: a page with brought and carried forward.
  const gl = fixture<GeneralLedger>('statement-gl-page2.json', 'generalLedger');
  t.deepEqual(
    [
      gl.offset,
      gl.lines.length,
      typeof gl.broughtForward,
      typeof gl.carriedForward,
    ],
    [5, 5, 'string', 'string'],
    'a GL page has its brought and carried forward'
  );

  t.equal(
    csvFileName('profit-and-loss', '2026-10-01', '2026-12-31', 'monthly', null),
    'profit-and-loss_2026-10-01_2026-12-31_monthly.csv',
    'the CSV file name: kind and dates'
  );
  t.equal(
    csvFileName('general-ledger', '2026-01-01', '', '131 - Phải thu'),
    'general-ledger_2026-01-01_131-Ph-i-thu.csv',
    'only plain characters'
  );

  // The pages, mounted with these views (#58; was: the pages read as text):
  // tables from 640 px, labelled cards below; every figure labelled.
  const withView = (name: string, payload: unknown) => ({
    'lib/useApi': {
      api: {
        ...api,
        view: (tk: string, n: string, q?: Record<string, string | undefined>) =>
          n === name ? Promise.resolve(payload) : api.view(tk, n, q),
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  });
  const pages: [string, string, string, string, string, unknown][] = [
    [
      'ProfitAndLoss.vue',
      '/pl',
      'pl-table',
      'pl-row',
      'profit-and-loss',
      { profitAndLoss: pl },
    ],
    [
      'BalanceSheet.vue',
      '/bs',
      'bs-table',
      'bs-row',
      'balance-sheet',
      { balanceSheet: bs },
    ],
    [
      'GeneralLedger.vue',
      '/gl',
      'gl-table',
      'gl-line',
      'general-ledger',
      { generalLedger: gl },
    ],
  ];
  for (const [page, at, table, row, view, payload] of pages) {
    const m = await mountApp(page, at, {}, withView(view, payload));
    for (let i = 0; i < 40 && !m.byTest(table).length; i++) await settle(2);
    const tbl = m.byTest(table)[0];
    const cls = String(tbl?.props.class ?? '').split(/\s+/);
    t.ok(
      ['tbl', 'tbl-cards', 'tbl-cards-wide'].every((c) => cls.includes(c)) &&
        tbl?.props.role === 'table',
      `${page}: cards up to 639 px, still a table`
    );
    const rows = m.byTest(row);
    const unlabelled = rows.flatMap((r) =>
      r.children
        .filter((c) => c.tag === 'td')
        .slice(1)
        .filter((c) => !c.props['data-label'])
    );
    t.ok(
      rows.length > 0 &&
        rows.every(
          (r) => r.children.filter((c) => c.tag === 'td').length >= 2
        ) &&
        !unlabelled.length,
      `${page}: ${rows.length} rows, every figure labelled`
    );
    if (page === 'GeneralLedger.vue')
      for (const fwd of ['gl-brought-forward', 'gl-carried-forward']) {
        const tds = (m.byTest(fwd)[0]?.children ?? []).filter(
          (c) => c.tag === 'td'
        );
        t.deepEqual(
          [
            tds.length,
            Boolean(tds[0]?.props['data-label']),
            tds[1]?.props['data-label'],
          ],
          [2, false, translate('en', 'ledger.col.balance')],
          `${fwd}: its title and its balance, the balance labelled`
        );
      }
    m.unmount();
  }
  const balanced: string[] = [];
  for (const b of [true, false]) {
    const m = await mountApp(
      'BalanceSheet.vue',
      '/bs',
      {},
      withView('balance-sheet', { balanceSheet: { ...bs, balanced: b } })
    );
    for (let i = 0; i < 40 && !m.byTest('bs-table').length; i++)
      await settle(2);
    balanced.push(
      ['bs-balanced', 'bs-unbalanced']
        .filter((id) => m.byTest(id).length)
        .join()
    );
    m.unmount();
  }
  t.deepEqual(
    balanced,
    ['bs-balanced', 'bs-unbalanced'],
    'the balance sheet says whether it balances'
  );
  t.end();
});

test('ui #2 #3 #4: the statement views through the UI client, approver only', async (t) => {
  const pl = (
    await api.view<{ profitAndLoss: ProfitAndLoss }>(
      APPROVER_TOKEN,
      'profit-and-loss',
      {
        from: '2026-01-01',
        to: '2026-12-31',
        periodicity: 'quarterly',
        compare: 'previousYear',
      }
    )
  ).profitAndLoss;
  t.deepEqual(
    [pl.periods.length, pl.comparative?.periods.length],
    [4, 4],
    'P&L by quarter, compared with the previous year'
  );
  t.ok(
    plRows(pl).every((r) => r.values.length === plColumns(pl).length),
    'rows and columns line up on the real payload'
  );
  const bs = (
    await api.view<{ balanceSheet: BalanceSheet }>(
      APPROVER_TOKEN,
      'balance-sheet',
      { date: '2026-12-31' }
    )
  ).balanceSheet;
  t.equal(
    typeof bs.balanced,
    'boolean',
    'the balance sheet says whether it balances'
  );
  t.ok(bsRows(bs).length >= 9, 'its rows');
  const gl = (
    await api.view<{ generalLedger: GeneralLedger }>(
      APPROVER_TOKEN,
      'general-ledger',
      { from: '2026-01-01', to: '2026-12-31', limit: '2' }
    )
  ).generalLedger;
  t.ok(gl.lines.length <= 2 && 'nextOffset' in gl, 'the GL is paged');
  for (const [route, key] of [
    ['profit-and-loss', 'profitAndLoss'],
    ['balance-sheet', 'balanceSheet'],
    ['general-ledger', 'generalLedger'],
  ] as const) {
    const params: Record<string, string> =
      route === 'balance-sheet'
        ? { date: '2026-12-31', format: 'csv' }
        : { from: '2026-01-01', to: '2026-12-31', format: 'csv' };
    const out = await api.view<Record<string, { csv?: string }>>(
      APPROVER_TOKEN,
      route,
      params
    );
    t.ok(
      typeof out[key]?.csv === 'string' && out[key].csv!.includes(','),
      `${route}: format=csv gives the CSV text`
    );
    const agent = await fetch(
      `${server!.url}/api/view/${route}?${new URLSearchParams(params)}`,
      { headers: { authorization: `Bearer ${AGENT_TOKEN}` } }
    );
    t.equal(agent.status, 403, `${route}: the agent token, 403`);
    await agent.arrayBuffer();
  }
  t.end();
});

test('ui #26: the charts take the views’ own figures', async (t) => {
  // The range: the fiscal year so far.
  t.deepEqual(
    fiscalYearToDate('2026-01-01', '2026-12-31', '2026-11-28'),
    { from: '2026-01-01', to: '2026-11-28' },
    'so far: to today'
  );
  t.deepEqual(
    fiscalYearToDate('2025-04-01', '2026-03-31', '2026-11-28'),
    { from: '2025-04-01', to: '2026-03-31' },
    'a year that is over: to its end'
  );
  t.equal(
    fiscalYearToDate('2027-01-01', '2027-12-31', '2026-11-28'),
    null,
    'not started: nothing'
  );
  t.deepEqual(
    fiscalYearToDate(null, undefined, '2026-11-28'),
    { from: '2026-01-01', to: '2026-11-28' },
    'no fiscal year: the calendar year'
  );

  // Income, expenses and net profit: the view's own amounts, month by month.
  const pl = (
    JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          'ui',
          'tests',
          'fixtures',
          'view',
          'statement-pl-compare.json'
        ),
        'utf8'
      )
    ) as { profitAndLoss: ProfitAndLoss }
  ).profitAndLoss;
  const pm = profitMonths(pl);
  t.deepEqual(
    pm.months.map((m) => m.label),
    pl.periods.map((p) => p.label),
    'one entry per period, in order'
  );
  t.deepEqual(
    [pm.income, pm.expense, pm.net],
    [pl.income.total.amounts, pl.expense.total.amounts, pl.netProfit.amounts],
    'the totals as the view gives them, never recomputed'
  );

  // Cash: the running balance on the last line by each month end.
  const ledger = (
    account: string,
    opening: string,
    lines: [string, string][]
  ) =>
    ({
      account,
      openingBalance: opening,
      lines: lines.map(([date, balance]) => ({ date, balance })),
    } as unknown as LedgerView);
  const a = ledger('A', '100.00', [
    ['2026-01-05', '150.00'],
    ['2026-01-31', '120.00'],
    ['2026-02-01', '90.00'],
    ['2026-03-15', '0.10'],
  ]);
  t.deepEqual(
    ['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31'].map((d) =>
      balanceAt(a, d)
    ),
    ['100.00', '120.00', '90.00', '0.10'],
    'opening before any line; the last line on or before the day'
  );
  const months = ['2026-01-31', '2026-02-28', '2026-03-31'].map((toDate) => ({
    label: toDate.slice(0, 7),
    fromDate: `${toDate.slice(0, 7)}-01`,
    toDate,
  }));
  const cash = cashMonths(months, [
    a,
    ledger('B', '-0.01', [['2026-03-31', '0.20']]),
  ]);
  t.deepEqual(
    cash.byAccount,
    [
      ['120.00', '-0.01'],
      ['90.00', '-0.01'],
      ['0.10', '0.20'],
    ],
    'each account at each month end'
  );
  t.deepEqual(
    cash.total,
    ['119.99', '89.99', '0.30'],
    'the total added exactly: 0.10 + 0.20 is 0.30, as no float sum gives it'
  );

  // Axis helpers.
  const ticks = niceTicks([-76900000, -20033000, 0]);
  t.ok(
    ticks.includes(0) && ticks[0] <= -76900000 && ticks[ticks.length - 1] >= 0,
    `ticks cover the values and zero: ${ticks.join(' ')}`
  );
  const empty = niceTicks([]);
  t.ok(
    empty[0] === 0 && empty[empty.length - 1] === 1,
    `no values: a 0..1 axis (${empty.join(' ')})`
  );
  t.equal(
    shortMonth(
      { label: '2026-10', fromDate: '2026-10-01', toDate: '2026-10-31' },
      'en'
    ),
    'Oct',
    'a month by name'
  );
  // English months come from en.ts's locale (en-US) since #23, like its
  // compact ticks: "Sep", where the charts' en-GB months said "Sept".
  t.equal(
    shortMonth(
      { label: '2026-09', fromDate: '2026-09-01', toDate: '2026-09-30' },
      'en'
    ),
    'Sep',
    'English months follow en.ts (en-US): Sep'
  );
  t.equal(
    shortMonth(
      {
        label: '2026-10-15..2026-11-14',
        fromDate: '2026-10-15',
        toDate: '2026-11-14',
      },
      'en'
    ),
    '15/10',
    'a period from mid-month by its first day'
  );
  t.equal(compactNumber(25000000, 'en'), '25M', 'compact tick labels');

  // The page, mounted (#58; was: Home, HomeCharts and ChartSvg read as
  // text): Home starts the charts only after the approvals and bank
  // sections answered, and shows them after both; each chart is named by
  // its caption and has a table of its figures behind a summary, labelled
  // in cards; the expense bars are hatched as well as coloured; every mark
  // has its figure as a tooltip. The charts' own views are the repo's
  // fixtures; the approvals and the bank are held until the test lets go.
  const fx26 = (file: string) =>
    JSON.parse(
      fs.readFileSync(path.join(root, 'ui/tests/fixtures/view', file), 'utf8')
    );
  const pl26 = fx26('statement-pl-compare.json').profitAndLoss;
  const ledger26 = fx26('ledger-1111.json').ledger;
  const held: (() => void)[] = [];
  const hold = <T>(p: () => Promise<T>) =>
    new Promise<T>((resolve, reject) =>
      held.push(() => p().then(resolve, reject))
    );
  const bank26 = {
    count: 1,
    accounts: [
      {
        account: '1111 Cash (sample)',
        currency: 'USD',
        latestStatement: null,
        unreconciledLines: 0,
        ledgerBalance: '100.00',
        baseLedgerBalance: '100.00',
      },
    ],
  };
  const home = await mountApp(
    'Home.vue',
    '/',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          listBatches: (...a: Parameters<typeof api.listBatches>) =>
            hold(() => api.listBatches(...a)),
          listApprovals: (...a: Parameters<typeof api.listApprovals>) =>
            hold(() => api.listApprovals(...a)),
          view: (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) =>
            n === 'bank'
              ? hold(async () => bank26)
              : n === 'profit-and-loss'
              ? Promise.resolve({ profitAndLoss: pl26 })
              : n === 'ledger'
              ? Promise.resolve({ ledger: ledger26 })
              : api.view(tk, n, q),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    await settle(10);
    const before = home.byTest('chart-income').length;
    for (const go of held.splice(0)) go();
    for (let i = 0; i < 60 && !home.byTest('chart-cash').length; i++)
      await settle(2);
    const order = allNodes(home.root);
    const at = (id: string) => order.indexOf(home.byTest(id)[0]);
    const sections = [
      'home-waiting',
      'home-bank',
      'chart-income',
      'home-activity',
    ].map(at);
    t.deepEqual(
      [
        before,
        sections.every((v, k) => v >= 0 && (k === 0 || v > sections[k - 1])),
      ],
      [0, true],
      'Home: no chart until the approvals and the bank answered; then approvals, the bank, the charts, the activity'
    );
    for (const name of ['income', 'net', 'cash']) {
      const fig = home.byTest(`chart-${name}`)[0];
      const inFig = (pred: (n: import('./sfc').TestNode) => boolean) =>
        fig ? allNodes(fig).filter(pred) : [];
      const caption = inFig((n) => n.tag === 'figcaption')[0];
      const svg = inFig((n) => n.props['data-test'] === 'chart-svg')[0];
      const table = inFig(
        (n) => n.props['data-test'] === `chart-${name}-table`
      )[0];
      const details = inFig((n) => n.tag === 'details')[0];
      const tdsUnlabelled = table
        ? allNodes(table)
            .filter((n) => n.tag === 'tr' && n.parent?.tag === 'tbody')
            .flatMap((tr) => tr.children.filter((c) => c.tag === 'td').slice(1))
            .filter((c) => !c.props['data-label'])
        : [null];
      t.deepEqual(
        [
          caption?.props.id,
          svg?.props.role,
          svg?.props['aria-labelledby'],
          Boolean(details && inFig((n) => n.tag === 'summary').length),
          String(table?.props.class ?? '')
            .split(/\s+/)
            .includes('tbl-cards'),
          table?.props.role,
          tdsUnlabelled.length,
        ],
        [
          `chart-${name}-caption`,
          'img',
          `chart-${name}-caption`,
          true,
          true,
          'table',
          0,
        ],
        `${name}: an image named by its caption; its figures in a table behind a summary, each labelled in the cards`
      );
    }
    const income = home.byTest('chart-income')[0];
    const marks = income
      ? allNodes(income).filter((n) => n.props['data-test'] === 'chart-bar')
      : [];
    t.ok(
      income !== undefined &&
        marks.some((m) =>
          String(m.props.fill ?? '').startsWith('url(#chart-income-hatch')
        ) &&
        marks.length > 0 &&
        marks.every((m) =>
          m.children.some((c) => c.tag === 'title' && textOf(c).trim())
        ),
      `expenses hatched, not told apart by colour alone; every mark (${marks.length}) has its figure as a tooltip`
    );
  } finally {
    home.unmount();
  }
  t.end();
});

/**
 * #23: what every language must have, against English. Returns the
 * problems found (empty when the language is complete).
 */
function languageProblems(
  pack: LanguagePack,
  reference: LanguagePack
): string[] {
  const problems: string[] = [];
  const ph = (text: string) =>
    [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]
      .sort()
      .join(',');
  const own = pack.messages;
  const ref = reference.messages;
  // Plural families: an English key ending in .one/.other.
  const families = new Set(
    Object.keys(ref)
      .filter((k) => /\.(one|other)$/.test(k))
      .map((k) => k.replace(/\.(one|other)$/, ''))
  );
  const categories = new Intl.PluralRules(pack.locale).resolvedOptions()
    .pluralCategories as string[];
  const familyOf = (k: string) => {
    const m = /^(.*)\.(zero|one|two|few|many|other)$/.exec(k);
    return m && families.has(m[1]) ? m[1] : null;
  };
  for (const key of Object.keys(ref)) {
    if (familyOf(key)) continue;
    if (!(key in own)) problems.push(`missing ${key}`);
    else if (ph(own[key]) !== ph(ref[key]))
      problems.push(
        `placeholders differ in ${key}: {${ph(own[key])}} vs {${ph(ref[key])}}`
      );
  }
  for (const fam of families) {
    const forms = Object.keys(own)
      .filter((k) => familyOf(k) === fam)
      .map((k) => k.slice(fam.length + 1))
      .sort();
    if (forms.join(',') !== [...categories].sort().join(','))
      problems.push(
        `plural forms of ${fam}: ${forms.join(',') || 'none'}, ${
          pack.locale
        } needs ${[...categories].sort().join(',')}`
      );
    for (const form of forms)
      if (ph(own[`${fam}.${form}`]) !== ph(ref[`${fam}.other`]))
        problems.push(`placeholders differ in ${fam}.${form}`);
  }
  for (const key of Object.keys(own))
    if (!(key in ref) && !familyOf(key))
      problems.push(`not in English: ${key}`);
  for (const key of Object.keys(own))
    if (!own[key].trim()) problems.push(`empty: ${key}`);
  return problems;
}

test('ui #23 i18n: every language has every key, the same placeholders, its own plural forms', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!;
  for (const lang of LANGUAGES)
    t.deepEqual(
      languageProblems(lang, en),
      [],
      `${lang.code} (${lang.name}): complete`
    );

  // The check catches each kind of mistake.
  const pl = LANGUAGES.find((l) => l.code === 'pl')!;
  const broken = (change: (m: Record<string, string>) => void) => {
    const messages = { ...pl.messages };
    change(messages);
    return languageProblems({ ...pl, messages }, en);
  };
  t.deepEqual(
    broken((m) => delete m['nav.bank']),
    ['missing nav.bank'],
    'a missing key fails'
  );
  t.ok(
    broken((m) => (m['bs.balance'] = 'Saldo na {data}'))[0]?.startsWith(
      'placeholders differ in bs.balance'
    ),
    'a renamed placeholder fails'
  );
  t.ok(
    broken((m) => delete m['count.batch.few'])[0]?.startsWith(
      'plural forms of count.batch'
    ),
    'a missing plural form fails'
  );
  t.ok(
    broken((m) => (m['count.batch.zero'] = '{count}'))[0]?.startsWith(
      'plural forms of count.batch'
    ),
    'a form the locale does not have fails'
  );
  t.deepEqual(
    broken((m) => (m['no.such'] = 'x')),
    ['not in English: no.such'],
    'a key English lacks fails'
  );

  // One file per language, every file listed.
  const dir = path.join(root, 'ui', 'src', 'locales');
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^[a-z]{2,3}(-[A-Za-z]+)?\.ts$/.test(f))
    .map((f) => f.slice(0, -3))
    .sort();
  t.deepEqual(
    files,
    LANGUAGES.map((l) => l.code).sort(),
    `one file per language, all listed: ${files.join(', ')}`
  );
  for (const l of LANGUAGES) {
    t.ok(
      Intl.NumberFormat.supportedLocalesOf(l.locale).length === 1 &&
        l.name.trim(),
      `${l.code}: locale ${l.locale}, name ${l.name}`
    );
  }
  t.equal(
    pl.review,
    'machine-assisted, needs native review',
    'Polish is marked for native review'
  );
  t.ok(
    /MACHINE-ASSISTED TRANSLATION, NEEDS NATIVE REVIEW/.test(
      fs.readFileSync(path.join(dir, 'pl.ts'), 'utf8')
    ),
    'and says so in its header'
  );

  // The picker: every language, each in its own name and marked as such
  // (#58: checked on the mounted shell, in "ui r63 (#46) …").
  // Any listed language passes (README, "How to add a language"): each has
  // a name, no two share one, and these three keep theirs.
  const names = LANGUAGES.map((l) => l.name);
  t.ok(
    names.every((n) => n.trim() !== '') && new Set(names).size === names.length,
    `each has its own name, none empty or shared: ${names.join(', ')}`
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((c) => pack(c).name),
    ['English', 'Tiếng Việt', 'Polski'],
    'each in its own name'
  );
  t.deepEqual(
    ['pl-PL', 'pl', 'vi-VN', 'en-GB', 'de-CH', '', undefined].map((b) =>
      langFor(b)
    ),
    ['pl', 'pl', 'vi', 'en', 'en', 'en', 'en'],
    'the browser language picks the first language, else English'
  );
  t.end();
});

test('ui #23 i18n: plurals, numbers and dates follow the locale; a missing key falls back to English', (t) => {
  // Polish: four forms.
  t.deepEqual(
    [1, 2, 4, 5, 12, 22, 25, 101, 1.5].map((n) =>
      translateCount('pl', 'count.batch', n)
    ),
    [
      '1 pakiet',
      '2 pakiety',
      '4 pakiety',
      '5 pakietów',
      '12 pakietów',
      '22 pakiety',
      '25 pakietów',
      '101 pakietów',
      '1.5 pakietu',
    ],
    'Polish: pakiet, pakiety, pakietów, pakietu'
  );
  t.deepEqual(
    [1, 2, 5].map((n) => translateCount('en', 'count.batch', n)),
    ['1 batch', '2 batches', '5 batches'],
    'English unchanged'
  );
  t.deepEqual(
    [1, 5].map((n) => translateCount('vi', 'count.batch', n)),
    ['1 lô', '5 lô'],
    'Vietnamese unchanged'
  );

  // Numbers: the locale's marks, as Intl writes them.
  const intl = (v: number) =>
    new Intl.NumberFormat('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(v);
  for (const v of ['1234.5', '12345.5', '1234567.89', '-98765.4', '999.99'])
    t.equal(
      formatAmount(v, 2, 'pl'),
      intl(Number(v)).replace('−', '-'),
      `pl ${v} → ${formatAmount(v, 2, 'pl')}`
    );
  t.deepEqual(
    [formatAmount('1234567.5', 2, 'en'), formatAmount('1234567.5', 2, 'vi')],
    ['1,234,567.50', '1.234.567,50'],
    'English and Vietnamese unchanged'
  );

  // Dates: Polish by its locale; English and Vietnamese keep YYYY-MM-DD.
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => formatDay(l, '2026-11-28')),
    ['2026-11-28', '2026-11-28', '28.11.2026'],
    'a date the language’s way'
  );
  t.equal(
    translate('pl', 'bs.balance', { date: '2026-11-28' }),
    'Saldo na 28.11.2026',
    'a date in a sentence too'
  );
  t.equal(
    translate('pl', 'gl.shown', { first: 1, last: 20, count: 2026 }),
    'Zapisy od 1 do 20 z 2026',
    'other parameters as they are'
  );
  t.equal(formatDay('pl', '2026-10'), '2026-10', 'a month label is left alone');
  // Every date a page shows goes through day(), when() or a sentence:
  // no template prints a raw date field.
  const raw: string[] = [];
  const walkVue = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walkVue(p);
      else if (e.name.endsWith('.vue'))
        for (const m of fs
          .readFileSync(p, 'utf8')
          .matchAll(
            /\{\{\s*[\w.?]+\.(date|fromDate|toDate|from|to|dateFrom|dateTo|invoiceDate|referenceDate|fiscalYearStart|fiscalYearEnd)\s*(\?\?[^}]*)?\}\}/g
          ))
          raw.push(`${e.name}: ${m[0]}`);
    }
  };
  walkVue(path.join(root, 'ui', 'src'));
  t.deepEqual(raw, [], 'no page prints a raw date');

  // A missing key: English, and a warning in development only.
  const table = TABLES.pl as Record<string, string>;
  const saved = table['nav.bank'];
  delete table['nav.bank'];
  const warn = console.warn;
  const warnings: string[] = [];
  console.warn = (m: string) => warnings.push(m);
  try {
    i18nDev.warn = false;
    t.equal(translate('pl', 'nav.bank'), 'Bank', 'falls back to English');
    t.equal(warnings.length, 0, 'quiet in the build');
    i18nDev.warn = true;
    translate('pl', 'nav.bank');
    translate('pl', 'nav.bank');
    t.deepEqual(
      warnings,
      ['[i18n] pl: no "nav.bank", showing English'],
      'one warning in development'
    );
  } finally {
    console.warn = warn;
    i18nDev.warn = false;
    table['nav.bank'] = saved;
  }
  t.equal(
    translate('pl', 'no.such.key'),
    'no.such.key',
    'a key nobody has shows itself'
  );
  const build = fs.readFileSync(path.join(root, 'ui', 'build.mjs'), 'utf8');
  const vite = fs.readFileSync(
    path.join(root, 'ui', 'vite.config.mjs'),
    'utf8'
  );
  t.ok(
    /__PACIOLI_DEV__: 'false'/.test(build) &&
      /__PACIOLI_DEV__: 'true'/.test(vite),
    'the dev server warns; the build does not'
  );
  t.end();
});

let pendingBatch: Batch;
let changedDraft = '';
let otherBatch: Batch;

test('ui gate: no token, a wrong token and the agent token are refused', async (t) => {
  const names = [
    await draftJE('2026-01-03', '100.50', 'fee a'),
    await draftJE('2026-01-05', '200.25', 'fee b'),
  ];
  pendingBatch = await requestBatch(names);
  changedDraft = names[0];

  const noToken = await get('/api/approvals');
  t.equal(noToken.status, 401, 'no token → 401');

  try {
    await api.check('wrong-token-wrong-token-wrong-token');
    t.fail('a wrong token was accepted');
  } catch (err) {
    t.ok(err instanceof ApiError);
    t.equal((err as ApiError).status, 401, 'wrong token → 401');
    t.equal(
      (err as ApiError).message,
      'Invalid approver token.',
      'the refusal says so'
    );
  }

  try {
    await api.check(AGENT_TOKEN);
    t.fail('the agent token was accepted');
  } catch (err) {
    t.equal((err as ApiError).status, 403, 'agent token → 403');
    t.equal((err as ApiError).code, 'FORBIDDEN');
  }

  for (const tk of [AGENT_TOKEN, 'wrong-token-wrong-token-wrong-token']) {
    try {
      await api.decide(tk, pendingBatch.id, {
        decision: 'approve',
        approverId: 'x',
        reason: 'x',
      });
      t.fail('decided without the approver token');
    } catch (err) {
      t.ok(
        [401, 403].includes((err as ApiError).status),
        `decide refused (${(err as ApiError).status})`
      );
    }
  }
  const raw = await fetch(
    `${server!.url}/api/approvals/${pendingBatch.id}/decide`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        decision: 'approve',
        approverId: 'x',
        approverKind: 'human',
        reason: 'x',
      }),
    }
  );
  t.equal(raw.status, 401, 'decide with no token → 401');

  const still = (await api.getBatch(APPROVER_TOKEN, pendingBatch.id)).batch;
  t.equal(still.status, 'pending', 'nothing was decided');
  const ok = await api.check(APPROVER_TOKEN);
  t.equal(
    typeof ok.count,
    'number',
    'the approver token signs in (the harmless read succeeds)'
  );
});

test('ui detail: the stored snapshot, even after the live draft changes', async (t) => {
  const before = (await api.getBatch(APPROVER_TOKEN, pendingBatch.id)).batch;
  t.equal(before.items?.length, 2, 'items returned');
  t.ok(
    before.items?.every((i) => i.snapshot),
    'with their stored snapshots'
  );

  // The agent edits a draft after asking for approval.
  const fyo = getFyo();
  const doc = await fyo.doc.getDoc('JournalEntry', changedDraft);
  const rows = doc.accounts as unknown as {
    set: (f: string, v: unknown) => Promise<void>;
  }[];
  await rows[0].set('debit', fyo.pesa('999.00'));
  await rows[1].set('credit', fyo.pesa('999.00'));
  await doc.sync();

  const after = (await api.getBatch(APPROVER_TOKEN, pendingBatch.id)).batch;
  const item = after.items!.find((i) => i.name === changedDraft)!;
  const view = documentView(item.snapshot, 'USD');
  t.deepEqual(
    view.lines.map((l) => [l.debit, l.credit]),
    [
      ['100.50', '0.00'],
      ['0.00', '100.50'],
    ],
    'the lines shown are the stored ones (100.50), not the live draft (999.00)'
  );
  t.deepEqual(
    after.summary.totals,
    { debit: '300.75', credit: '300.75' },
    'the summary is the stored one'
  );
  t.equal(after.batchHash, before.batchHash, 'same batch hash');
  t.deepEqual(
    after.notCurrent?.map((n) => n.name),
    [changedDraft],
    'the changed draft is listed as not current'
  );
  t.ok(
    batchApproveBlockers(after).includes('block.notCurrent'),
    'so Approve is withheld'
  );
  t.equal(after.effectiveStatus, 'stale');

  // r4 (WP7 item 9): the list says so too, from the list's own check.
  const listed = (await api.listBatches(APPROVER_TOKEN, 'pending')).batches;
  const stale = listed.find((b) => b.id === pendingBatch.id)!;
  t.equal(stale.effectiveStatus, 'stale', 'list: effectiveStatus stale');
  t.deepEqual(
    stale.notCurrent?.map((n) => n.name),
    [changedDraft],
    'list: the same notCurrent as the detail'
  );
  const row = batchRow(stale);
  t.deepEqual(
    [row.effectiveStatus, row.notCurrent],
    ['stale', 1],
    'list row: flagged stale, with the count'
  );
  t.equal(
    translate('en', 'batch.notCurrent', { count: row.notCurrent }),
    'Documents changed since the request: 1. Approving will be refused; ask the agent to request again.',
    'list row: the detail’s wording'
  );
  t.equal(
    batchRow({ ...stale, status: 'approved', notCurrent: stale.notCurrent })
      .notCurrent,
    0,
    'only a pending batch is flagged'
  );

  // A single approval, the same way.
  const name = await draftJE('2026-01-07', '42.00', 'single');
  const req = await agentTool('request_approval', {
    idempotencyKey: key('one'),
    schemaName: 'JournalEntry',
    name,
  });
  const one = await fyo.doc.getDoc('JournalEntry', name);
  await one.set('userRemark', 'edited after the request');
  await one.sync();
  const a = (await api.getApproval(APPROVER_TOKEN, req.approval?.id ?? req.id))
    .approval;
  t.equal(
    a.snapshot.userRemark,
    'single',
    'the single approval shows the stored remark'
  );
  t.equal(a.current, false, 'and says the document changed');
  t.ok(approvalApproveBlockers(a).includes('block.stale'), 'Approve withheld');
  t.equal(a.imbalance, null, 'the real imbalance field: null when it balances');
  t.equal(approvalImbalance(a), null, 'so the UI warns of nothing');
});

test('ui decide: reject one batch, approve another, the status shows it; submit_batch posts', async (t) => {
  const rejected = pendingBatch;
  const out = await api.decide(APPROVER_TOKEN, rejected.id, {
    decision: 'reject',
    approverId: 'Demo Approver',
    reason: 'a draft changed after the request',
  });
  t.equal(out.replayed, false);
  t.equal(out.batch?.status, 'rejected');

  otherBatch = await requestBatch([
    await draftJE('2026-01-10', '12.34', 'fee c'),
    await draftJE('2026-01-11', '0.66', 'fee d'),
  ]);
  t.deepEqual(
    batchApproveBlockers(
      (await api.getBatch(APPROVER_TOKEN, otherBatch.id)).batch
    ),
    [],
    'nothing withholds Approve'
  );
  await api.decide(APPROVER_TOKEN, otherBatch.id, {
    decision: 'approve',
    approverId: 'Demo Approver',
    reason: 'checked against the receipts',
  });

  const detail = (await api.getBatch(APPROVER_TOKEN, otherBatch.id)).batch;
  t.equal(detail.status, 'approved');
  t.equal(detail.decision?.approverId, 'Demo Approver', 'who');
  t.equal(detail.decision?.approverKind, 'human', 'as a human');
  t.equal(detail.decision?.reason, 'checked against the receipts', 'why');
  t.ok(detail.decision?.decidedAt, 'when');
  t.equal(detail.decision?.signatureValid, true, 'signature valid');
  t.equal(isDecidable(detail), false, 'cannot be decided again from the UI');

  // WP7.1: one line per document, from the stored snapshot.
  t.deepEqual(
    (detail.items ?? []).map((i) => {
      const l = documentSummary(i.snapshot, 'USD');
      return [l.date, l.what, l.total, l.currency, l.tag];
    }),
    [
      ['2026-01-10', 'fee c', '12.34', null, null],
      ['2026-01-11', 'fee d', '0.66', null, null],
    ],
    'WP7.1: date, remark and total of each journal entry, from the snapshot'
  );
  // WP7.5: approved, nothing posted yet: the agent's step comes next.
  t.deepEqual(
    postingNotice(detail),
    { key: 'posting.next', posted: 0, documents: 2 },
    'WP7.5: "Approved. The agent posts it next"'
  );
  const light = (await api.getBatchItems(APPROVER_TOKEN, otherBatch.id)).batch;
  t.equal(light.items?.length, 2, 'the light read lists the items');
  t.notOk(
    light.items?.some((i) => i.snapshot),
    'without their snapshots (what the page polls)'
  );

  const [b, a] = await Promise.all([
    api.listBatches(APPROVER_TOKEN),
    api.listApprovals(APPROVER_TOKEN),
  ]);
  const rows = listRows(b.batches, a.approvals);
  t.equal(rows[0].status, 'pending', 'pending first');
  const byId = new Map(rows.map((r) => [r.id, r]));
  t.equal(byId.get(rejected.id)?.status, 'rejected', 'list: rejected');
  t.equal(byId.get(otherBatch.id)?.status, 'approved', 'list: approved');
  const onlyRejected = await api.listBatches(APPROVER_TOKEN, 'rejected');
  t.deepEqual(
    onlyRejected.batches.map((x) => x.id),
    [rejected.id],
    'filter by status'
  );

  // Deciding a decided batch the other way is refused by the server too.
  try {
    await api.decide(APPROVER_TOKEN, rejected.id, {
      decision: 'approve',
      approverId: 'x',
      reason: 'x',
    });
    t.fail('re-decided a rejected batch');
  } catch (err) {
    t.ok(
      err instanceof ApiError,
      `re-deciding refused: ${(err as ApiError).code}`
    );
  }

  await agentTool('submit_batch', {
    idempotencyKey: key('submit'),
    batchId: otherBatch.id,
  });
  const posted = (await api.getBatch(APPROVER_TOKEN, otherBatch.id)).batch;
  t.equal(
    posted.effectiveStatus,
    'posted',
    'after submit_batch the batch shows as posted'
  );
  t.equal(posted.posted, 2);
  t.equal(postingNotice(posted), null, 'WP7.5: all posted, no notice');
  const lightPosted = (await api.getBatchItems(APPROVER_TOKEN, otherBatch.id))
    .batch;
  t.equal(lightPosted.posted, 2, 'the light read sees the postings');
  t.ok(
    lightPosted.items?.every((i) => i.posted?.at),
    'and each item posted'
  );
});

test('ui WP3: a Delegate decides, recorded and shown as a Delegate', async (t) => {
  const batch = await requestBatch([
    await draftJE('2026-01-12', '7.00', 'fee e'),
    await draftJE('2026-01-13', '8.00', 'fee f'),
  ]);
  const input = decisionInput({
    kind: 'delegate',
    humanName: 'Demo Approver',
    delegateId: 'pacioli-lead',
    authority: "the Human's standing delegation of 2026-11-26",
    reason: 'checked against the bank statement',
  });
  t.deepEqual(input, {
    approverKind: 'delegate',
    approverId: 'pacioli-lead',
    reason:
      "On the authority of the Human's standing delegation of 2026-11-26: checked against the bank statement",
  });
  const out = await api.decide(APPROVER_TOKEN, batch.id, {
    decision: 'approve',
    ...input!,
  });
  t.equal(out.replayed, false);

  const detail = (await api.getBatch(APPROVER_TOKEN, batch.id)).batch;
  t.equal(
    detail.decision?.approverKind,
    'delegate',
    'stored as approverKind delegate'
  );
  t.equal(detail.decision?.approverId, 'pacioli-lead', 'with the delegate id');
  t.ok(
    detail.decision?.reason.startsWith('On the authority of '),
    'the reason says on whose authority'
  );
  t.equal(
    detail.decision?.signatureValid,
    true,
    'signed like any decision (same approver token)'
  );
  const label = decisionLabel(detail.decision!);
  t.equal(
    translate('en', 'decision.label', {
      kind: translate('en', label.key),
      id: label.id,
    }),
    'Delegate: pacioli-lead',
    'shown as "Delegate: pacioli-lead"'
  );

  const b = await api.listBatches(APPROVER_TOKEN, 'approved');
  const row = listRows(b.batches, []).find((r) => r.id === batch.id)!;
  t.equal(
    decisionLabel(row.decision!).key,
    'approverKind.delegate',
    'the list row carries the same label'
  );

  // A single approval, too; and Human stays the default.
  const name = await draftJE('2026-01-14', '9.00', 'single delegate');
  const req = await agentTool('request_approval', {
    idempotencyKey: key('one-d'),
    schemaName: 'JournalEntry',
    name,
  });
  await api.decide(APPROVER_TOKEN, req.approval?.id ?? req.id, {
    decision: 'reject',
    ...input!,
  });
  const a = (await api.getApproval(APPROVER_TOKEN, req.approval?.id ?? req.id))
    .approval;
  t.equal(a.decision?.approverKind, 'delegate', 'single approval: delegate');
  t.equal(a.decision?.approverId, 'pacioli-lead');
  t.equal(
    decisionLabel({ approverKind: 'human', approverId: 'Demo Approver' }).key,
    'approverKind.human'
  );

  // The agent token still cannot decide, whatever kind it claims.
  try {
    await api.decide(AGENT_TOKEN, batch.id, { decision: 'approve', ...input! });
    t.fail('agent token decided as a delegate');
  } catch (err) {
    t.equal((err as ApiError).status, 403, 'agent token as "delegate" → 403');
  }
});

test('ui WP3: the panel needs an id and an authority for a Delegate; the client sends only human or delegate', async (t) => {
  const base = {
    humanName: 'Demo Approver',
    delegateId: '',
    authority: '',
    reason: 'ok',
  };
  t.deepEqual(decisionInput({ ...base, kind: 'human' }), {
    approverKind: 'human',
    approverId: 'Demo Approver',
    reason: 'ok',
  });
  t.equal(
    decisionInput({ ...base, kind: 'delegate' }),
    null,
    'no delegate id → nothing to send'
  );
  t.equal(
    decisionInput({ ...base, kind: 'delegate', delegateId: 'pacioli-lead' }),
    null,
    'no authority → nothing to send'
  );
  t.equal(
    decisionInput({ ...base, kind: 'human', reason: '  ' }),
    null,
    'no reason → nothing to send'
  );
  t.equal(
    decisionInput({ ...base, kind: 'human', humanName: '' }),
    null,
    'no name → nothing to send'
  );

  const bodies: Record<string, unknown>[] = [];
  const fake = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body) as Record<string, unknown>);
    return new Response(JSON.stringify({ success: true, replayed: false }), {
      status: 200,
    });
  }) as unknown as typeof fetch;
  const client = createApi('', fake);
  await client.decide('tk', 'APB-0001', {
    decision: 'approve',
    approverId: 'x',
    reason: 'r',
  });
  await client.decide('tk', 'APB-0001', {
    decision: 'approve',
    approverId: 'x',
    reason: 'r',
    approverKind: 'agent' as unknown as 'human',
  });
  await client.decide('tk', 'APB-0001', {
    decision: 'approve',
    approverId: 'x',
    reason: 'r',
    approverKind: 'delegate',
  });
  t.deepEqual(
    bodies.map((b) => b.approverKind),
    ['human', 'human', 'delegate'],
    'default human; anything but delegate is sent as human'
  );
  t.deepEqual(
    Object.keys(bodies[0]).sort(),
    ['approverId', 'approverKind', 'decision', 'reason'],
    'only the four fields'
  );
});

/* ------------------------------------------------------------------ */
/* Without a server                                                    */
/* ------------------------------------------------------------------ */

const summary = (over: Partial<BatchSummary>): BatchSummary => ({
  documents: 1,
  bySchema: { JournalEntry: 1 },
  dateRange: { from: '2026-01-01', to: '2026-01-01' },
  accounts: [],
  totals: { debit: '100.00', credit: '100.00' },
  balanced: true,
  unbalanced: [],
  partial: [],
  ...over,
});

const batchOf = (over: Partial<Batch>): Batch => ({
  id: 'APB-0099',
  kind: 'batch',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  batchHash: 'h',
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  summary: summary({}),
  requestedBy: 'agent',
  requestReason: 'r',
  requestedAt: '2026-01-01T00:00:00.000Z',
  decision: null,
  ...over,
});

test('ui view: an unbalanced summary is flagged, never quietly', (t) => {
  t.equal(summaryBalanceIssue(summary({})), null, 'balanced totals: no issue');
  t.deepEqual(
    summaryBalanceIssue(
      summary({ totals: { debit: '100.00', credit: '99.99' } })
    ),
    { debit: '100.00', credit: '99.99', difference: '0.01' },
    'totals that differ → issue with the difference'
  );
  t.ok(
    summaryBalanceIssue(summary({ balanced: false })),
    'the API saying unbalanced is enough (agent r5 flag)'
  );
  t.ok(
    summaryBalanceIssue(summary({ totals: { debit: 'x', credit: '1' } })),
    'unreadable totals → issue'
  );
  const row = batchRow(
    batchOf({ summary: summary({ totals: { debit: '1.00', credit: '2.00' } }) })
  );
  t.ok(row.flags.includes('flag.unbalanced'), 'flagged in the list as well');
  t.end();
});

test('ui view: an unbalanced document is flagged and Approve withheld', (t) => {
  const unbalancedJE = {
    schemaName: 'JournalEntry',
    name: 'JV-0002',
    date: '2026-01-02',
    accounts: [
      {
        account: '1122-01 - Ngân hàng (USD)',
        debit: '0.00',
        credit: '2541000.00',
        currency: 'USD',
        foreignDebit: '0',
        foreignCredit: '100',
        exchangeRate: '0',
        fxAdjustment: false,
        isExchangeDifference: false,
      },
      { account: '6422 - Chi phí', debit: '2600000.00', credit: '0.00' },
    ],
  };
  const fromSnapshot = batchOf({
    items: [
      {
        position: 1,
        schemaName: 'JournalEntry',
        name: 'JV-0002',
        contentHash: 'c',
        posted: null,
        snapshot: unbalancedJE,
      },
    ],
  });
  const w = unbalancedDocuments(fromSnapshot);
  t.equal(w.size, 1, 'found from the stored snapshot (before agent r5)');
  t.deepEqual([...w.values()][0], {
    schemaName: 'JournalEntry',
    name: 'JV-0002',
    debit: '2600000.00',
    credit: '2541000.00',
    cause: null,
  });
  t.ok(
    batchApproveBlockers(fromSnapshot).includes('block.unbalancedDocs'),
    'Approve withheld'
  );

  const v = documentView(unbalancedJE, 'VND');
  t.equal(v.balanced, false, 'the document view marks it');
  t.deepEqual(v.totals, { debit: '2600000.00', credit: '2541000.00' });
  t.equal(v.lines[0].currency, 'USD', 'foreign line: currency');
  t.equal(
    v.lines[0].foreignAmount,
    '-100.00',
    'foreign line: amount (credit negative)'
  );
  t.equal(v.lines[0].rate, '0', 'foreign line: the rate as stored');

  const fromApi = batchOf({
    summary: summary({
      balanced: true,
      unbalanced: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-0003',
          debit: '5.00',
          credit: '4.00',
          cause: 'a foreign-currency line has no exchangeRate',
        },
      ],
    }),
    items: [
      {
        position: 1,
        schemaName: 'JournalEntry',
        name: 'JV-0003',
        contentHash: 'c',
        posted: null,
      },
    ],
  });
  const w2 = unbalancedDocuments(fromApi);
  t.equal(w2.size, 1, 'found from summary.unbalanced (agent r5)');
  t.equal(
    [...w2.values()][0].cause,
    'a foreign-currency line has no exchangeRate',
    'with its cause'
  );
  t.ok(
    batchRow(fromApi).flags.includes('flag.unbalancedDocs'),
    'flagged in the list'
  );

  const flagged = batchOf({
    items: [
      {
        position: 1,
        schemaName: 'Payment',
        name: 'PAY-1',
        contentHash: 'c',
        posted: null,
        balanced: false,
      },
    ],
  });
  t.equal(
    unbalancedDocuments(flagged).size,
    1,
    'a per-item balanced:false flag counts too'
  );

  t.deepEqual(
    batchApproveBlockers(batchOf({})),
    [],
    'a clean batch: nothing withheld'
  );
  t.ok(
    batchApproveBlockers(
      batchOf({ integrity: { ok: false, problem: 'x' } })
    ).includes('block.integrity')
  );
  t.end();
});

test('ui view: the warning reads the real r5 fields (summarizeBatch, describeApproval)', async (t) => {
  // A journal entry requested before the r5 check, stored without its 515
  // line: the server's own functions report it, the UI turns that into the
  // warning and withholds Approve. Made-up figures (shared rule 9).
  const snapshot = {
    schemaName: 'JournalEntry',
    name: 'JV-OLD',
    date: '2026-01-12',
    accounts: [
      { account: '6422 - Chi phí', debit: '25387.00', credit: '0.00' },
      {
        account: '1122-01 - Ngân hàng (USD)',
        debit: '0.00',
        credit: '25013.00',
        currency: 'USD',
        foreignDebit: '0',
        foreignCredit: '1',
        exchangeRate: '0',
        fxAdjustment: false,
        isExchangeDifference: false,
      },
    ],
  };
  const balancedJE = {
    schemaName: 'JournalEntry',
    name: 'JV-OK',
    date: '2026-01-12',
    accounts: [
      { account: '6422 - Chi phí', debit: '10.00', credit: '0.00' },
      { account: '1111 - Tiền mặt', debit: '0.00', credit: '10.00' },
    ],
  };
  const items = [
    {
      position: 1,
      schemaName: 'JournalEntry',
      name: 'JV-OK',
      snapshot: balancedJE,
    },
    { position: 2, schemaName: 'JournalEntry', name: 'JV-OLD', snapshot },
  ];
  const real = summarizeBatch(items as unknown as ServerBatchItem[]);
  t.equal(real.balanced, false, 'server summary: balanced false');
  t.equal(real.unbalanced.length, 1, 'server summary: one unbalanced entry');

  // Only the summary, as the list returns it: no items, no snapshots.
  const listed = batchOf({ summary: real as unknown as BatchSummary });
  t.deepEqual(
    summaryBalanceIssue(listed.summary),
    { debit: '25397.00', credit: '25023.00', difference: '374.00' },
    'the totals issue, from the real summary'
  );
  const w = [...unbalancedDocuments(listed).values()];
  t.deepEqual(
    w.map((x) => [
      x.name,
      x.debit,
      x.credit,
      /no exchangeRate/.test(x.cause ?? ''),
    ]),
    [['JV-OLD', '25387.00', '25013.00', true]],
    'the entry named from summary.unbalanced, with its totals and cause'
  );
  t.ok(
    batchRow(listed).flags.includes('flag.unbalancedDocs'),
    'flagged in the list'
  );
  t.ok(
    batchApproveBlockers(listed).includes('block.unbalancedDocs'),
    'Approve withheld'
  );

  const clean = summarizeBatch(
    items.slice(0, 1) as unknown as ServerBatchItem[]
  );
  t.equal(clean.balanced, true, 'a balanced batch: balanced true');
  t.deepEqual(
    batchApproveBlockers(
      batchOf({ summary: clean as unknown as BatchSummary })
    ),
    [],
    'and the UI withholds nothing'
  );

  const shown = (await describeApproval(getFyo(), {
    id: 'APR-OLD',
    schemaName: 'JournalEntry',
    name: 'JV-OLD',
    action: 'submit',
    status: 'pending',
    contentHash: 'x',
    snapshot,
  } as unknown as ApprovalRecord)) as unknown as Approval;
  t.deepEqual(
    approvalImbalance(shown),
    {
      debit: '25387.00',
      credit: '25013.00',
      cause: shown.imbalance?.cause ?? null,
    },
    'a single approval: the real imbalance field is used as given'
  );
  t.ok(/no exchangeRate/.test(shown.imbalance?.cause ?? ''), 'with its cause');
  t.ok(
    approvalApproveBlockers(shown).includes('block.unbalancedDoc'),
    'Approve withheld'
  );
});

test('ui view: invoices and payments show what they post', (t) => {
  const sale = documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1',
      party: 'Khách hàng A',
      date: '2026-01-02',
      account: 'Debtors',
      currency: 'USD',
      exchangeRate: '1',
      items: [
        {
          item: 'Consulting',
          account: 'Sales',
          quantity: '2',
          rate: '50.00',
          amount: '100.00',
        },
      ],
      taxes: [{ account: 'VAT', rate: '10', amount: '10.00' }],
      netTotal: '100.00',
      grandTotal: '110.00',
      baseGrandTotal: '110.00',
    },
    'USD'
  );
  t.deepEqual(
    sale.lines.map((l) => [l.account, l.party, l.debit, l.credit]),
    [
      ['Debtors', 'Khách hàng A', '110.00', '0.00'],
      ['Sales', null, '0.00', '100.00'],
      ['VAT', null, '0.00', '10.00'],
    ]
  );
  t.equal(sale.balanced, true);

  const pay = documentView(
    {
      schemaName: 'Payment',
      name: 'PAY-1',
      party: 'Supplier B',
      paymentType: 'Pay',
      date: '2026-01-03',
      account: 'Bank',
      paymentAccount: 'Creditors',
      amount: '75.50',
      for: [
        {
          referenceType: 'PurchaseInvoice',
          referenceName: 'PINV-1',
          amount: '75.50',
        },
      ],
      taxes: [],
    },
    'USD'
  );
  t.deepEqual(
    pay.lines.map((l) => [l.account, l.party, l.debit, l.credit]),
    [
      ['Creditors', 'Supplier B', '75.50', '0.00'],
      ['Bank', null, '0.00', '75.50'],
    ],
    'Pay: Dr paymentAccount (party), Cr account (bank)'
  );
  t.equal(pay.references.length, 1);

  const cancel = documentView(
    {
      action: 'cancel',
      document: { schemaName: 'JournalEntry', name: 'JV-9', accounts: [] },
    },
    'USD'
  );
  t.equal(cancel.cancel, true, 'a cancel approval is marked');
  t.end();
});

test('ui WP7: document lines, posting notice, the Human label, plurals', (t) => {
  // 1. One line per document, from the stored snapshot.
  const sinv = documentSummary(
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1',
      date: '2026-02-03',
      party: 'Demo Customer',
      currency: 'EUR',
      exchangeRate: '1.1',
      grandTotal: '100.00',
      baseGrandTotal: '110.00',
    },
    'USD'
  );
  t.deepEqual(
    [sinv.date, sinv.what, sinv.total, sinv.currency, sinv.tag],
    ['2026-02-03', 'Demo Customer', '100.00', 'EUR', null],
    'an invoice: date, party, grand total in its own currency'
  );
  const ret = documentSummary(
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-2',
      date: '2026-02-04',
      party: 'Demo Supplier',
      currency: 'USD',
      exchangeRate: '1',
      grandTotal: '-20.00',
      isReturn: true,
    },
    'USD'
  );
  t.deepEqual(
    [ret.total, ret.currency, ret.tag],
    ['-20.00', null, null],
    'a return: no tag (r24: its name says "Debit note"); the company currency is not named'
  );
  const pay = documentSummary(
    {
      schemaName: 'Payment',
      name: 'PAY-1',
      date: '2026-02-05',
      party: 'Demo Customer',
      paymentType: 'Receive',
      amount: '50.00',
    },
    'USD'
  );
  t.deepEqual(
    [pay.what, pay.total, pay.tag],
    ['Demo Customer', '50.00', null],
    'a payment: party, amount; no tag (r24: its name says the direction)'
  );
  const je = documentSummary(
    {
      schemaName: 'JournalEntry',
      name: 'JV-1',
      date: '2026-02-06',
      accounts: [
        { account: '6427 Bank fees', debit: '3.00', credit: '0' },
        { account: '1121 Bank', debit: '0', credit: '3.00' },
      ],
    },
    'USD'
  );
  t.deepEqual(
    [je.what, je.total],
    ['6427 Bank fees', '3.00'],
    'a journal entry without a remark: its first account and total debit'
  );
  t.equal(
    documentSummary(
      {
        schemaName: 'JournalEntry',
        name: 'JV-2',
        accounts: [
          { account: '131', party: 'Demo Customer', debit: '5', credit: '0' },
          { account: '511', debit: '0', credit: '5' },
        ],
      },
      'USD'
    ).what,
    'Demo Customer',
    'a journal entry with a party and no remark: the party'
  );
  const cancel = documentSummary(
    {
      action: 'cancel',
      document: { schemaName: 'Payment', name: 'PAY-2', amount: '1.00' },
    },
    'USD'
  );
  t.deepEqual(
    [cancel.cancel, cancel.tag, cancel.total],
    [true, 'summary.cancel', '1.00'],
    'a cancellation says so'
  );
  t.deepEqual(
    documentSummary(undefined, 'USD'),
    {
      date: null,
      what: null,
      total: null,
      currency: null,
      tag: null,
      cancel: false,
      needsReason: false,
    },
    'no snapshot: an empty line, nothing invented'
  );

  // 2. The banner names the kind, as the Decision section does.
  t.equal(
    translate('en', 'decide.recorded', {
      decision: 'Approved',
      who: 'pacioli-lead',
      kind: translate(
        'en',
        decisionLabel({ approverKind: 'delegate', approverId: 'x' }).key
      ),
    }),
    'Recorded: Approved by pacioli-lead (Delegate).'
  );

  // 3. Plurals through the table, in both languages.
  const counts = (lang: 'en' | 'vi', k: string) =>
    [0, 1, 2].map((n) => translateCount(lang, k, n));
  t.deepEqual(counts('en', 'count.batch'), [
    '0 batches',
    '1 batch',
    '2 batches',
  ]);
  t.deepEqual(counts('en', 'count.single'), [
    '0 single approvals',
    '1 single approval',
    '2 single approvals',
  ]);
  t.deepEqual(counts('en', 'count.document'), [
    '0 documents',
    '1 document',
    '2 documents',
  ]);
  t.deepEqual(counts('vi', 'count.batch'), ['0 lô', '1 lô', '2 lô']);
  t.deepEqual(counts('vi', 'count.document'), [
    '0 chứng từ',
    '1 chứng từ',
    '2 chứng từ',
  ]);
  t.equal(
    translate('en', 'home.waitingCount', {
      what: [
        translateCount('en', 'count.batch', 1),
        translateCount('en', 'count.single', 1),
      ].join(translate('en', 'list.and')),
    }),
    '1 batch and 1 single approval waiting'
  );

  // 5. After approval: the agent's step, then the count as it advances.
  const approve = { decision: 'approve' };
  t.deepEqual(postingNotice({ decision: approve, posted: 0, documents: 14 }), {
    key: 'posting.next',
    posted: 0,
    documents: 14,
  });
  t.deepEqual(postingNotice({ decision: approve, posted: 5, documents: 14 }), {
    key: 'posting.advancing',
    posted: 5,
    documents: 14,
  });
  t.equal(
    postingNotice({ decision: approve, posted: 14, documents: 14 }),
    null
  );
  t.equal(
    postingNotice({
      decision: { decision: 'reject' },
      posted: 0,
      documents: 3,
    }),
    null,
    'a rejection posts nothing and says nothing about posting'
  );
  t.equal(postingNotice({ decision: null, posted: 0, documents: 3 }), null);
  t.equal(
    translate('en', 'posting.next', { tool: 'submit_batch' }),
    'Approved. The agent posts it next (submit_batch).'
  );

  // 7. "Human", with the name apart; an id-like name is pointed out.
  t.equal(translate('en', 'decide.asHuman', { name: 'x' }), 'Human');
  for (const name of ['pacioli-lead', 'agent-dev', ' ops-bot '])
    t.ok(looksLikeAgentId(name), `"${name}" looks like an id`);
  for (const name of [
    'Demo Approver',
    'Nguyễn Văn A',
    'Anne-Marie Dupont',
    'Demo',
    '',
  ])
    t.notOk(looksLikeAgentId(name), `"${name}" is a person's name`);
  t.end();
});

test('ui r4: a reload keeps "Deciding as" whole; Approve never fails silently', async (t) => {
  let restoreSession = () => undefined as void;
  // What a reload does: a new page reads the session back from sessionStorage.
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  g.window = { sessionStorage: storage, localStorage: storage };
  try {
    // Before the reload: signed in, Delegate chosen, both fields filled.
    store.set(
      'pacioli.approver.session',
      JSON.stringify({ token: 'tk', name: 'pacioli-lead' })
    );
    store.set(
      'pacioli.approver.decider',
      JSON.stringify({
        kind: 'delegate',
        delegateId: 'pacioli-lead',
        authority: 'the Human’s standing delegation',
      })
    );
    // A reload: a fresh copy of the module, which reads the storage as it
    // loads (#58: pages mounted earlier loaded it already; the original is
    // put back after, so later pages and tests share one session again).
    const sessionPath = require.resolve('../src/lib/session');
    const sessionBefore = require.cache[sessionPath];
    delete require.cache[sessionPath];
    restoreSession = () => {
      if (sessionBefore) require.cache[sessionPath] = sessionBefore;
    };
    const { session, signOut, readDecider } = await import(
      '../src/lib/session'
    );
    const { nextTick } = await import('vue');
    t.deepEqual(
      { ...session.decider },
      {
        kind: 'delegate',
        delegateId: 'pacioli-lead',
        authority: 'the Human’s standing delegation',
      },
      'after the reload: Delegate, with its id and authority'
    );
    t.deepEqual(
      missingFields({
        ...session.decider,
        humanName: session.name,
        reason: 'ok',
      }),
      [],
      'so Approve has everything it needs'
    );
    session.decider.authority = 'another authority';
    await nextTick();
    t.equal(
      JSON.parse(store.get('pacioli.approver.decider') ?? '{}').authority,
      'another authority',
      'an edit is kept for the next reload'
    );
    signOut();
    await nextTick();
    t.deepEqual(
      [
        store.has('pacioli.approver.session'),
        store.has('pacioli.approver.decider'),
        session.decider.kind,
        session.decider.delegateId,
      ],
      [false, false, 'human', ''],
      'sign-out forgets the choice with the token'
    );
    t.deepEqual(
      readDecider('{"kind":"agent","delegateId":7}'),
      { kind: 'human', delegateId: '', authority: '' },
      'anything odd stored reads as Human'
    );
    t.deepEqual(readDecider('not json').kind, 'human', 'unreadable: Human');
  } finally {
    restoreSession();
    if (hadWindow) g.window = undefined;
    else delete g.window;
  }

  // The other half: every empty required field is named, in order.
  const f = {
    kind: 'delegate' as const,
    humanName: 'pacioli-lead',
    delegateId: '',
    authority: ' ',
    reason: '',
  };
  t.deepEqual(
    missingFields(f),
    ['delegateId', 'authority', 'reason'],
    'Delegate with nothing filled: id, authority and reason'
  );
  t.deepEqual(
    missingFields({ ...f, delegateId: 'pacioli-lead', reason: 'ok' }),
    ['authority'],
    'only the authority'
  );
  t.deepEqual(
    missingFields({ ...f, kind: 'human', humanName: ' ', reason: 'ok' }),
    ['name'],
    'a Human with no sign-in name'
  );
  // Never silent: whenever decisionInput gives nothing, a field is named.
  for (const kind of ['human', 'delegate'] as const)
    for (const humanName of ['', 'A'])
      for (const delegateId of ['', 'd'])
        for (const authority of ['', 'a'])
          for (const reason of ['', 'r']) {
            const x = { kind, humanName, delegateId, authority, reason };
            if (decisionInput(x) === null && !missingFields(x).length)
              t.fail(`silent: ${JSON.stringify(x)}`);
            if (decisionInput(x) !== null && missingFields(x).length)
              t.fail(`refused although complete: ${JSON.stringify(x)}`);
          }
  t.pass('decisionInput is null exactly when a field is missing (32 cases)');
  // #58: mounted (was: DecidePanel read as text).
  const panel4 = await mountPage(
    path.join(root, 'ui/src/components/DecidePanel.vue'),
    {
      props: {
        id: '1',
        status: 'pending',
        blockers: [],
        confirm: {
          kind: 'single',
          schemaName: 'JournalEntry',
          name: 'JV-0004',
        },
      },
      mocks: {
        'lib/useApi': {
          api,
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      },
    }
  );
  const radios4 = ['as-human', 'as-delegate'].map((id) =>
    panel4.byTest(id).map((n) => [n.tag, n.props.type, n.props.autocomplete])
  );
  panel4.unmount();
  t.deepEqual(
    radios4,
    [[['input', 'radio', 'off']], [['input', 'radio', 'off']]],
    'the browser does not restore the radios behind the page’s back (autocomplete off on both)'
  );
  t.end();
});

test('ui r4: settlements, from the stored summary and the document', (t) => {
  // A settlement entry as create_draft_settlement drafts it (made-up figures).
  const snapshot = {
    schemaName: 'JournalEntry',
    name: 'JV-SET',
    date: '2026-11-20',
    userRemark: 'Settles SINV-1001, SINV-1002 from the amount on account',
    accounts: [
      {
        account: '131',
        party: 'Khách hàng Mẫu C',
        debit: '5000000.00',
        credit: '0.00',
      },
      {
        account: '131',
        party: 'Khách hàng Mẫu C',
        debit: '0.00',
        credit: '3000000.00',
        referenceType: 'SalesInvoice',
        referenceName: 'SINV-1001',
      },
      {
        account: '131',
        party: 'Khách hàng Mẫu C',
        debit: '0.00',
        credit: '2000000.00',
        referenceType: 'SalesInvoice',
        referenceName: 'SINV-1002',
      },
    ],
  };
  const other = {
    schemaName: 'JournalEntry',
    name: 'JV-FEE',
    date: '2026-11-20',
    accounts: [
      { account: '6422', debit: '10.00', credit: '0.00' },
      { account: '1111', debit: '0.00', credit: '10.00' },
    ],
  };
  const real = summarizeBatch([
    { position: 1, schemaName: 'JournalEntry', name: 'JV-SET', snapshot },
    {
      position: 2,
      schemaName: 'JournalEntry',
      name: 'JV-FEE',
      snapshot: other,
    },
  ] as unknown as ServerBatchItem[]) as unknown as BatchSummary;
  const mine = settlesOf(real, { schemaName: 'JournalEntry', name: 'JV-SET' });
  t.deepEqual(
    mine.map((x) => [x.invoice.name, x.party, x.amount]),
    [
      ['SINV-1001', 'Khách hàng Mẫu C', '3000000.00'],
      ['SINV-1002', 'Khách hàng Mẫu C', '2000000.00'],
    ],
    'under the entry: each invoice, the party and the amount (server summary)'
  );
  t.deepEqual(
    settlesOf(real, { schemaName: 'JournalEntry', name: 'JV-FEE' }),
    [],
    'nothing under an entry that settles nothing'
  );
  t.deepEqual(
    settlesOf(summary({}), { schemaName: 'JournalEntry', name: 'JV-SET' }),
    [],
    'a summary stored before settles existed: nothing'
  );
  t.deepEqual(
    journalSettles(snapshot),
    mine,
    'the document page reads the entry’s own lines the same way the server sums them'
  );
  // The document view serialises the same line as `against` (agent tools).
  const viewed = {
    ...snapshot,
    accounts: snapshot.accounts.map((l) => {
      const { referenceType, referenceName, ...rest } = l as Record<
        string,
        string
      >;
      return referenceName
        ? {
            ...rest,
            against: { schemaName: referenceType, name: referenceName },
          }
        : rest;
    }),
  };
  t.deepEqual(
    journalSettles(viewed),
    mine,
    'the same from the document view’s `against` lines'
  );
  t.deepEqual(journalSettles(other), [], 'no against lines: none');
  t.deepEqual(
    journalSettles({ schemaName: 'SalesInvoice', name: 'SINV-1' }),
    [],
    'an invoice: none (it shows settledBy instead)'
  );
  t.end();
});

test("ui s07 r2: a settles row names its party only when it is not the entry's", async (t) => {
  // One entry settling three invoices: two of its own supplier, one of
  // another (made-up names and figures), summed by the real server code.
  const own =
    'Ngân hàng Thương mại Cổ phần Mẫu Thử Nghiệm Chi nhánh Số Một (mẫu)';
  const otherParty = 'Nhà cung cấp Mẫu Khác (mẫu)';
  const line = (party: string, debit: string, invoice?: string) => ({
    account: '331',
    party,
    debit,
    credit: '0.00',
    ...(invoice
      ? { referenceType: 'PurchaseInvoice', referenceName: invoice }
      : {}),
  });
  const entry = (remark?: string) => ({
    schemaName: 'JournalEntry',
    name: 'JV-PAY',
    date: '2026-11-25',
    ...(remark ? { userRemark: remark } : {}),
    accounts: [
      line(own, '28452.00', 'PINV-1008'),
      line(own, '1000.00', 'PINV-1009'),
      line(otherParty, '500.00', 'PINV-2001'),
      { account: '1121', debit: '0.00', credit: '29952.00' },
    ],
  });
  const settlesFor = (snap: Record<string, unknown>) =>
    settlesOf(
      summarizeBatch([
        {
          position: 1,
          schemaName: 'JournalEntry',
          name: 'JV-PAY',
          snapshot: snap,
        },
      ] as unknown as ServerBatchItem[]) as unknown as BatchSummary,
      { schemaName: 'JournalEntry', name: 'JV-PAY' }
    );

  const plain = entry();
  t.equal(
    journalParty(plain),
    own,
    'the entry’s party: the first party on its lines'
  );
  t.equal(
    documentSummary(plain as unknown as Snapshot, 'VND').what,
    own,
    'which its summary line names (no remark)'
  );
  const shown = settlesRows(settlesFor(plain), journalParty(plain), true);
  t.deepEqual(
    shown.rows.map((r) => [
      r.invoice.name,
      r.showParty ? r.party : null,
      r.amount,
    ]),
    [
      ['PINV-1008', null, '28452.00'],
      ['PINV-1009', null, '1000.00'],
      ['PINV-2001', otherParty, '500.00'],
    ],
    'same party: invoice and amount only; a different party stays on its row'
  );
  t.equal(shown.partyOnce, null, 'the line already names the party: not again');

  // A remark wins on the line, so the party is not shown there: name it once.
  const remarked = entry('Thanh toán hóa đơn tháng 11 (mẫu)');
  const once = settlesRows(
    settlesFor(remarked),
    journalParty(remarked),
    documentSummary(remarked as unknown as Snapshot, 'VND').what ===
      journalParty(remarked)
  );
  t.equal(
    once.partyOnce,
    own,
    'a remark on the line: the party is named once, first'
  );
  t.deepEqual(
    once.rows.map((r) => r.showParty),
    [false, false, true],
    'and still kept on the row with another party'
  );

  // The document page (the view's `against` lines) follows the same rule.
  const viewed = {
    ...plain,
    accounts: plain.accounts.map((l) => {
      const { referenceType, referenceName, ...rest } = l as Record<
        string,
        string
      >;
      return referenceName
        ? {
            ...rest,
            against: { schemaName: referenceType, name: referenceName },
          }
        : rest;
    }),
  };
  t.deepEqual(
    settlesRows(journalSettles(viewed), journalParty(viewed), true).rows.map(
      (r) => r.showParty
    ),
    [false, false, true],
    'the document page: the same rows'
  );

  t.deepEqual(
    settlesRows(settlesFor(plain), null, true).rows.map((r) => r.showParty),
    [true, true, true],
    'no entry party known: every row keeps its party'
  );
  t.deepEqual(
    settlesRows(settlesFor(plain), `  ${own} `, true).rows.map(
      (r) => r.showParty
    ),
    [false, false, true],
    'surrounding spaces do not make a different party'
  );
  t.equal(
    journalParty({ schemaName: 'PurchaseInvoice', name: 'PINV-1', party: own }),
    null,
    'an invoice has no entry party'
  );

  // #58: rendered (was: SettlesList read as text).
  const listParties = async (partyShown: boolean) => {
    const m = await mountPart('SettlesList.vue', {
      settles: settlesFor(plain),
      entryParty: journalParty(plain),
      partyShown,
    });
    const out = [
      m.byTest('settles-line').map((l) =>
        allNodes(l)
          .filter((n) => n.props['data-test'] === 'settles-party')
          .map((n) => textOf(n).trim())
          .join('')
      ),
      m.byTest('settles-party-once').map((n) => textOf(n).includes(own)),
    ];
    m.unmount();
    return out;
  };
  t.deepEqual(
    [await listParties(true), await listParties(false)],
    [
      [['', '', otherParty], []],
      [['', '', otherParty], [true]],
    ],
    'SettlesList shows a row’s party only when settlesRows says so (the other supplier’s); the entry’s own once, first, when its line does not show it'
  );
  t.end();
});

test('ui s07 r3: ledger lines name what they settle, and become cards under 480 px', async (t) => {
  const party =
    'Ngân hàng Thương mại Cổ phần Mẫu Thử Nghiệm Chi nhánh Số Một Dài (mẫu)';
  const snap = {
    schemaName: 'JournalEntry',
    name: 'JV-12',
    date: '2026-11-25',
    accounts: [
      ...Array.from({ length: 12 }, (_, i) => ({
        account: '331',
        party,
        debit: '1000.00',
        credit: '0.00',
        referenceType: 'PurchaseInvoice',
        referenceName: `PINV-${1001 + i}`,
      })),
      { account: '1121', debit: '0.00', credit: '12000.00' },
    ],
  };
  const v = documentView(snap as unknown as Snapshot, 'VND');
  t.equal(v.lines.length, 13, 'a 12-invoice settling entry: 13 lines');
  t.deepEqual(
    v.lines[0].reference,
    { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
    'a line against an invoice names it (snapshot: referenceType/Name)'
  );
  t.equal(v.lines[12].reference, null, 'the bank line settles nothing');
  const viewed = {
    ...snap,
    accounts: snap.accounts.map((l) => {
      const { referenceType, referenceName, ...rest } = l as Record<
        string,
        string
      >;
      return referenceName
        ? {
            ...rest,
            against: { schemaName: referenceType, name: referenceName },
          }
        : rest;
    }),
  };
  t.deepEqual(
    documentView(viewed as unknown as Snapshot, 'VND').lines.map(
      (l) => l.reference
    ),
    v.lines.map((l) => l.reference),
    'the same from the document view’s `against`'
  );
  t.deepEqual(
    journalSettles(snap).map((s) => s.invoice),
    v.lines.slice(0, 12).map((l) => l.reference),
    'the lines and the settles list agree'
  );

  // The layout, rendered (#58; was: DocumentContent and DocumentPage read
  // as text): both ledger tables, an invoice's items and taxes, a
  // payment's references are tbl-cards; every body cell but the first is
  // labelled, so each card names each fact; a cell is left out only when
  // empty; still a table for screen readers. The phone rule stays read
  // from styles.css below (CSS: nothing here lays it out).
  const cardOk = (c: ReturnType<typeof cardsOf>) => [
    c.classes.includes('tbl') && c.classes.includes('tbl-cards'),
    c.role,
    c.rows > 0 && c.cells.every((n) => n >= 3),
    c.unlabelled,
    c.leftOutFull,
  ];
  const OK = [true, 'table', true, 0, 0];
  const sinv = viewFixture('document-SalesInvoice-SINV-1001.json').document;
  const pay = viewFixture('document-Payment-PAY-1001.json').document;
  const shown3: Record<string, unknown> = {};
  let refInFirst: [boolean, boolean] = [false, false];
  for (const [snapshot, tests] of [
    [snap, ['lines']],
    [sinv, ['items', 'taxes']],
    [pay, ['references']],
  ] as const) {
    const m = await mountPart('DocumentContent.vue', { snapshot });
    for (const id of tests) shown3[id] = cardOk(cardsOf(m.byTest(id)[0]));
    if (tests[0] === 'lines') {
      // The invoice a line settles: in its account cell, a real space
      // after its label.
      const first = cardsOf(m.byTest('lines')[0]);
      const row0 = allNodes(m.byTest('lines')[0]).find(
        (n) =>
          n.tag === 'tr' &&
          n.props.role === 'row' &&
          first.rows > 0 &&
          n.children.some((c) => c.tag === 'td')
      );
      const cell0 = row0?.children.find((c) => c.tag === 'td');
      const ref0 = m.byTest('line-reference')[0];
      refInFirst = [
        Boolean(cell0 && ref0 && allNodes(cell0).includes(ref0)),
        Boolean(ref0) &&
          textOf(ref0).startsWith(`${translate('en', 'settles.label')} `) &&
          textOf(ref0).includes('PINV-1001'),
      ];
    }
    m.unmount();
  }
  const dp3 = await mountApp(
    'DocumentPage.vue',
    '/doc/SalesInvoice/SINV-1001',
    { schemaName: 'SalesInvoice', name: 'SINV-1001' },
    {
      'lib/useApi': {
        api: {
          ...api,
          view: (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) =>
            n.startsWith('document/')
              ? Promise.resolve(
                  viewFixture('document-SalesInvoice-SINV-1001.json')
                )
              : api.view(tk, n, q),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  for (let i = 0; i < 40 && !dp3.byTest('doc-ledger').length; i++)
    await settle(2);
  const docLedger = cardsOf(dp3.byTest('doc-ledger')[0]);
  dp3.unmount();
  shown3['doc-ledger'] = cardOk(docLedger);
  t.deepEqual(
    shown3,
    {
      lines: OK,
      items: OK,
      taxes: OK,
      references: OK,
      'doc-ledger': OK,
    },
    'the lines, items, taxes, references and the document page’s ledger: tbl-cards, still tables, every body cell after the first labelled, a cell left out only when empty'
  );
  t.ok(
    docLedger.leftOut > 0,
    `the document page’s ledger leaves out its empty cells (${docLedger.leftOut})`
  );
  t.deepEqual(
    refInFirst,
    [true, true],
    'the invoice a line settles is in its account cell, a real space after its label'
  );
  const css = fs.readFileSync(path.join(root, 'ui/src/styles.css'), 'utf8');
  const phone =
    /@media \(max-width: 479px\) \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
  t.ok(
    /\.tbl-cards tfoot,/.test(phone),
    'under 480 px the footer is a card too'
  );
  t.ok(
    /\.tbl-cards td\.cell-none \{\s*display: none;/.test(phone),
    'empty cells left out'
  );
  t.ok(
    /content: attr\(data-label\)/.test(phone),
    'each value named by its column'
  );
  t.notOk(
    /overflow:\s*hidden|text-overflow|line-clamp/.test(
      phone.replace(/\.tbl-cards thead \{[\s\S]*?\}/, '')
    ),
    'nothing is clipped in the cards'
  );
  t.end();
});

test('ui s07 r4: a ledger with foreign columns is cards up to 639 px (the 560 px panel)', async (t) => {
  const src = (p: string) =>
    fs.readFileSync(path.join(root, 'ui', 'src', p), 'utf8');
  // #58: rendered (was: DocumentContent read as text). The CSS rules stay
  // read below: nothing here lays them out.
  const linesOf = async (file: string) => {
    const m = await mountPart('DocumentContent.vue', {
      snapshot: viewFixture(file).document,
    });
    const tbl = m.byTest('lines')[0];
    const out = {
      wide: cardsOf(tbl).classes.includes('tbl-cards-wide'),
      labels: new Set(
        (tbl ? allNodes(tbl) : [])
          .filter((n) => n.tag === 'td')
          .map((n) => String(n.props['data-label'] ?? ''))
      ),
      unlabelled: cardsOf(tbl).unlabelled,
    };
    m.unmount();
    return out;
  };
  const foreign4 = await linesOf('document-JournalEntry-JV-1004.json');
  const plain4 = await linesOf('document-JournalEntry-JV-1001.json');
  t.deepEqual(
    [foreign4.wide, plain4.wide],
    [true, false],
    'the lines table takes tbl-cards-wide exactly when the foreign columns show'
  );
  const css = src('styles.css');
  const phone = [...css.matchAll(/@media \(max-width: 479px\) \{[\s\S]*?\n\}/g)]
    .map((m) => m[0])
    .find((b) => b.includes('.tbl-cards'));
  const wide = [...css.matchAll(/@media \(max-width: 639px\) \{[\s\S]*?\n\}/g)]
    .map((m) => m[0])
    .find((b) => b.includes('.tbl-cards-wide'));
  t.ok(phone && wide, 'a phone rule (479 px) and a wide rule (639 px)');
  t.equal(
    (wide ?? '').replace('639px', 'W').replace(/\.tbl-cards-wide/g, 'T'),
    (phone ?? '').replace('479px', 'W').replace(/\.tbl-cards(?!-)/g, 'T'),
    'the wide rule is the phone rule word for word, only the width and class differ'
  );
  // r29: and the 767 px rule (the received-not-invoiced receipts).
  const md = [...css.matchAll(/@media \(max-width: 767px\) \{[\s\S]*?\n\}/g)]
    .map((m) => m[0])
    .find((b) => b.includes('.tbl-cards-md'));
  t.equal(
    (md ?? '').replace('767px', 'W').replace(/\.tbl-cards-md/g, 'T'),
    (phone ?? '').replace('479px', 'W').replace(/\.tbl-cards(?!-)/g, 'T'),
    'the 767 px rule too, word for word'
  );
  // lead r103 (Product/UX U1 S2 3): the content-width rule (the general
  // ledger with the sidebar open at 1024 px).
  const content = [
    ...css.matchAll(/@container content \(max-width: 831px\) \{[\s\S]*?\n\}/g),
  ]
    .map((m) => m[0])
    .find((b) => b.includes('.tbl-cards-content'));
  t.equal(
    (content ?? '')
      .replace('@container content (max-width: 831px)', '@media (max-width: W)')
      .replace(/\.tbl-cards-content/g, 'T'),
    (phone ?? '').replace('479px', 'W').replace(/\.tbl-cards(?!-)/g, 'T'),
    'the content-width rule (under 52 rem of content, lead r106) too, word for word'
  );
  // r29: the received-not-invoiced receipts' table is checked mounted, in
  // "ui r28: refusal codes in words …" (#58).

  // A foreign line's facts are all labelled in its card.
  for (const key of ['doc.col.currency', 'doc.col.foreign', 'doc.col.rate'])
    t.ok(
      foreign4.labels.has(translate('en', key)) && foreign4.unlabelled === 0,
      `a foreign line's ${key} is labelled`
    );
  t.end();
});

test("ui s07 r5: an invoice line's text whole, and the ledger report as cards in the panel", async (t) => {
  // #58: DocumentContent and Ledger rendered (were read as text); the
  // .item-description rule stays read from styles.css (CSS).
  const css = fs.readFileSync(path.join(root, 'ui/src/styles.css'), 'utf8');

  // 1. Items: wide cards (up to 639 px), the line's description under the
  // item, whole: wrapped and its line breaks kept.
  const desc =
    'Dịch vụ tư vấn kế toán tháng 11/2026 theo hợp đồng số 01/2026/HĐDV (mẫu).\nBao gồm: lập báo cáo thuế GTGT, đối chiếu công nợ, rà soát chứng từ ngân hàng và hỗ trợ quyết toán thuế thu nhập doanh nghiệp năm tài chính 2025 (mẫu thử).';
  const sinv5 = viewFixture('document-SalesInvoice-SINV-1001.json').document;
  const im = await mountPart('DocumentContent.vue', {
    snapshot: {
      ...sinv5,
      items: sinv5.items.map((it: Record<string, unknown>, i: number) =>
        i === 0 ? { ...it, description: desc } : it
      ),
    },
  });
  const itemsTbl = im.byTest('items')[0];
  const itemRow = cardsOf(itemsTbl);
  const firstItemCell = (itemsTbl ? allNodes(itemsTbl) : [])
    .find((n) => n.tag === 'tbody')
    ?.children.find((r) => r.tag === 'tr')
    ?.children.find((c) => c.tag === 'td');
  const inCell = firstItemCell ? allNodes(firstItemCell) : [];
  const nameAt = inCell.findIndex((n) => n.props['data-test'] === 'item-name');
  const descAt = inCell.findIndex(
    (n) => n.props['data-test'] === 'item-description'
  );
  const itemShown = [
    itemRow.classes.includes('tbl-cards') &&
      itemRow.classes.includes('tbl-cards-wide'),
    nameAt >= 0 && textOf(inCell[nameAt]).trim() === sinv5.items[0].item,
    descAt > nameAt &&
      String(inCell[descAt].props.class).includes('item-description') &&
      textOf(inCell[descAt]).trim() === desc,
  ];
  im.unmount();
  t.deepEqual(
    itemShown,
    [true, true, true],
    'the items table is cards up to 639 px; the description is under the item name, in the item cell, whole'
  );
  const rule = /\.item-description \{[^}]*\}/.exec(css)?.[0] ?? '';
  t.ok(
    /white-space: pre-line/.test(rule) &&
      /overflow-wrap: anywhere/.test(rule) &&
      !/overflow: hidden|line-clamp|text-overflow/.test(rule),
    'shown whole: wrapped, line breaks kept, never clipped'
  );
  const viewed = documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-9',
      party: 'P',
      items: [
        {
          item: 'X',
          description: desc,
          quantity: 1,
          rate: '1.00',
          amount: '1.00',
        },
      ],
    } as unknown as Snapshot,
    'VND'
  );
  t.equal(
    viewed.items[0].description,
    desc,
    'the document view keeps the line text whole'
  );
  const snap = documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-9',
      party: 'P',
      items: [{ item: 'X', quantity: '1', rate: '1.00', amount: '1.00' }],
    } as unknown as Snapshot,
    'VND'
  );
  t.equal(
    snap.items[0].description,
    undefined,
    'a snapshot recorded before descriptions were hashed has none, so none is shown'
  );

  // 2. The ledger report: wide cards, every fact of a line labelled, only
  // empty cells left out, opening/totals/closing cards too. Mounted on a
  // plain account, a foreign one and a group.
  const balance = translate('en', 'ledger.col.balance');
  const ledgers: Record<string, unknown> = {};
  for (const file of [
    'ledger-131.json',
    'ledger-1122-01.json',
    'ledger-642.json',
  ]) {
    const payload = viewFixture(file);
    const lm = await mountApp(
      'Ledger.vue',
      `/ledger?account=${encodeURIComponent(payload.ledger.account)}`,
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n === 'ledger' ? Promise.resolve(payload) : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    for (let i = 0; i < 40 && !lm.byTest('ledger-line').length; i++)
      await settle(2);
    const tbl = lm.byTest('ledger-line')[0]
      ? allNodes(lm.root).find((n) => n.tag === 'table')
      : undefined;
    const c = cardsOf(tbl, 'ledger-line');
    const heads = (tbl ? allNodes(tbl) : []).filter(
      (n) => n.tag === 'th'
    ).length;
    const balanceLabelled = (row: string) =>
      lm
        .byTest(row)
        .flatMap((r) => r.children)
        .some((td) => td.tag === 'td' && td.props['data-label'] === balance);
    ledgers[file] = [
      ['tbl', 'tbl-cards', 'tbl-cards-wide'].every((k) =>
        c.classes.includes(k)
      ) && c.role === 'table',
      c.rows === payload.ledger.lines.length &&
        c.cells.every((n) => n === heads),
      c.unlabelled,
      balanceLabelled('ledger-opening') && balanceLabelled('ledger-closing'),
      c.leftOut > 0,
      c.leftOutFull,
    ];
    lm.unmount();
  }
  const fine = [true, true, 0, true, true, 0];
  t.deepEqual(
    ledgers,
    {
      'ledger-131.json': fine,
      'ledger-1122-01.json': fine,
      'ledger-642.json': fine,
    },
    'the ledger report (plain, foreign, group): cards up to 639 px, still a table; each line a cell per column, every cell after the date labelled; the opening and closing balances labelled; cells left out hold nothing'
  );
  t.end();
});

test('ui r4: a new UI build on the server is noticed', async (t) => {
  const built = fs.readFileSync(path.join(uiDist, 'index.html'), 'utf8');
  const assets = buildAssets(built);
  t.equal(assets.length, 2, `the build names its assets: ${assets.join(', ')}`);
  t.ok(
    assets.some((a) => /^\.\/assets\/index-[\w-]+\.js$/.test(a)) &&
      assets.some((a) => /^\.\/assets\/index-[\w-]+\.css$/.test(a)),
    'a hashed entry script and stylesheet'
  );
  const served = await get('/');
  t.equal(served.headers.get('cache-control'), 'no-store', '/ is never cached');
  t.deepEqual(
    buildAssets(await served.text()),
    assets,
    'what / serves is what the tab compares'
  );
  t.deepEqual(
    buildAssets(fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8')),
    ['./src/main.ts'],
    'the dev page names its entry the same way'
  );
  t.deepEqual(
    buildAssets(
      `<script src="./a.js"></script><link rel=stylesheet href='./b.css'><script data-type="module" src="x.js"></script><link rel="icon" href="i.svg">`
    ),
    ['./b.css'],
    'only module scripts and stylesheets, any quoting'
  );
  t.equal(isNewerBuild(assets, assets), false, 'same build: nothing to say');
  t.equal(
    isNewerBuild(assets, [assets[0], './assets/index-NEW.js']),
    true,
    'a new hash: newer'
  );
  t.equal(isNewerBuild(assets, []), false, 'the "not built" page: not newer');
  t.equal(
    isNewerBuild([], assets),
    false,
    'nothing loaded to compare: not newer'
  );
  // Lead r85 (verifier-2's r70 note 1): the tab's side is what its
  // index.html named, read at start; a lazily loaded page's stylesheet (the
  // till's) added later is the same build. A document whose tags change:
  const tags: { sel: string; v: string }[] = assets.map((v) => ({
    sel: v.endsWith('.css') ? 'link' : 'script',
    v,
  }));
  const doc = {
    querySelectorAll: (q: string) =>
      tags
        .filter((x) => q.startsWith(x.sel))
        .map((x) => ({ getAttribute: () => x.v })),
  } as unknown as Document;
  const b = await import('../src/lib/build');
  const atStart = b.rememberBuild(doc);
  tags.push({ sel: 'link', v: './assets/tillPages-AbC123.css' });
  const fetchBefore = globalThis.fetch;
  let serve = built;
  globalThis.fetch = (async () => new Response(serve)) as typeof fetch;
  try {
    const tillLoaded = [
      b.pageAssets(doc).length,
      b.rememberBuild(doc),
      await b.checkBuild(true),
      b.build.newer,
    ];
    serve = built.replace(/index-[\w-]+\.js/, 'index-NEWBUILD.js');
    const rebuilt = [await b.checkBuild(true), b.build.newer];
    t.deepEqual(
      [atStart, tillLoaded, rebuilt],
      [assets, [3, assets, false, false], [true, true]],
      'the build compared is what index.html named at start: a till page’s stylesheet loaded later is not a new build (no banner); a new hash on the server still is'
    );
  } finally {
    globalThis.fetch = fetchBefore;
    b.build.newer = false;
  }
  // Read at start: main.ts starts the watch (which reads it) before the
  // app mounts, so before any page is loaded.
  const mainSrc = fs.readFileSync(path.join(root, 'ui/src/main.ts'), 'utf8');
  const buildSrc = fs.readFileSync(
    path.join(root, 'ui/src/lib/build.ts'),
    'utf8'
  );
  t.deepEqual(
    [
      mainSrc.indexOf('watchBuild();') > 0 &&
        mainSrc.indexOf('watchBuild();') < mainSrc.indexOf('createApp(App)'),
      /export function watchBuild\(\) \{\s*\/\/[^\n]*\n\s*rememberBuild\(\);/.test(
        buildSrc
      ),
      /isNewerBuild\(rememberBuild\(\), buildAssets\(/.test(buildSrc),
    ],
    [true, true, true],
    'the start list is read before the app mounts, and is the one compared'
  );
  t.end();
});

test('ui money: exact, grouped, in the currency decimals', (t) => {
  t.equal(currencyDecimals('VND'), 0, 'VND: 0 decimals');
  t.equal(currencyDecimals('USD'), 2);
  t.equal(currencyDecimals('JPY'), 0);
  t.equal(currencyDecimals(null), 2);
  t.equal(
    formatAmount('1500000.00', 0),
    '1,500,000',
    'VND grouped, no decimals'
  );
  t.equal(
    formatAmount('1500000.00', 0, 'vi'),
    '1.500.000',
    'Vietnamese separators'
  );
  t.equal(formatAmount('1234.5', 2), '1,234.50');
  t.equal(formatAmount('1234.5', 2, 'vi'), '1.234,50');
  t.equal(
    formatAmount('0.5', 0),
    '0.5',
    'a non-zero fraction is never rounded away'
  );
  t.equal(formatAmount('-30492000.00', 0), '-30,492,000');
  t.equal(
    formatAmount('0.00', 0, 'en', { blankZero: true }),
    '',
    'blank zero in debit/credit columns'
  );
  t.equal(
    formatAmount('123456789012345.67', 2),
    '123,456,789,012,345.67',
    'large amounts exact'
  );
  t.equal(
    formatAmount('1e-7', 2),
    '1e-7',
    'not a plain decimal: shown as stored'
  );
  t.equal(
    toUnits('0.1')! + toUnits('0.2')!,
    toUnits('0.3'),
    'no floating point'
  );
  t.end();
});

test('ui i18n: one table, every key used exists, Vietnamese complete', (t) => {
  const src = path.join(root, 'ui', 'src');
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (/\.(vue|ts)$/.test(e.name)) files.push(path.join(d, e.name));
    }
  };
  walk(src);
  const used = new Set<string>();
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\bt\('([a-zA-Z0-9.-]+)'/g)) used.add(m[1]);
    // Plurals: tn('count.batch', n) reads count.batch.<form>; .other must exist.
    for (const m of text.matchAll(/\btn\('([a-zA-Z0-9.-]+)'/g))
      used.add(`${m[1]}.other`);
    for (const m of text.matchAll(
      /'((?:block|flag|line|partial|approverKind|ledger|decide)\.[a-zA-Z]+)'/g
    ))
      used.add(m[1]);
  }
  const missing = [...used].filter((k) => !(k in TABLES.en));
  t.deepEqual(
    missing,
    [],
    `${used.size} literal keys used, all in the English table`
  );
  // Vietnamese has one plural form: an English `.one` needs no Vietnamese twin
  // when the `.other` is there.
  const viMissing = Object.keys(TABLES.en).filter(
    (k) =>
      !(k in TABLES.vi) &&
      !(k.endsWith('.one') && `${k.slice(0, -4)}.other` in TABLES.vi)
  );
  t.deepEqual(viMissing, [], 'every English key has a Vietnamese label');
  t.equal(
    translate('en', 'decide.recorded', {
      decision: 'Approved',
      who: 'A',
      kind: 'Human',
    }),
    'Recorded: Approved by A (Human).'
  );
  t.equal(
    translate('vi', 'no.such.key'),
    'no.such.key',
    'an unknown key shows itself'
  );

  // The token is kept for the session only: never localStorage, never a cookie.
  const all = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  t.notOk(/document\.cookie/.test(all), 'no cookies');
  const localWrites = [...all.matchAll(/localStorage\.setItem\(([^,]+),/g)].map(
    (m) => m[1].trim()
  );
  t.deepEqual(
    localWrites,
    ['LANG_KEY'],
    'localStorage holds only the language'
  );
  t.ok(
    /sessionStorage\.setItem\(SESSION_KEY/.test(all),
    'the token goes to sessionStorage'
  );
  t.ok(
    /sessionStorage\.setItem\(DECIDER_KEY/.test(all) &&
      /sessionStorage\.removeItem\(DECIDER_KEY\)/.test(all),
    '"Deciding as" goes to sessionStorage too, and sign-out removes it'
  );
  t.notOk(
    /agent-tools/.test(
      fs
        .readFileSync(path.join(src, 'lib', 'api.ts'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
    ),
    'the UI client never calls /api/agent-tools'
  );
  t.end();
});

test('ui WP5: the read-only views through the UI client, on the real /api/view routes', async (t) => {
  const { company } = await api.view<{ company: CompanyView }>(
    APPROVER_TOKEN,
    'company'
  );
  t.deepEqual(
    [company.companyName, company.currency],
    ['UI Test Co', 'USD'],
    'company: the { company } payload'
  );
  const period = defaultPeriod(company, '2026-06-01');

  for (const [tk, status] of [
    [AGENT_TOKEN, 403],
    ['wrong-token-wrong-token-wrong-token', 401],
  ] as const) {
    try {
      await api.view(tk, 'company');
      t.fail('a view without the approver token');
    } catch (err) {
      t.equal((err as ApiError).status, status, `view refused (${status})`);
    }
  }
  t.equal((await get('/api/view/company')).status, 401, 'no token → 401');
  const extra = await get('/api/view/company?x=1', {
    authorization: `Bearer ${APPROVER_TOKEN}`,
  });
  t.deepEqual(
    [extra.status, ((await extra.json()) as { code: string }).code],
    [400, 'VALIDATION_ERROR'],
    'an unknown param → 400 (the client never sends one)'
  );

  const { trialBalance } = await api.view<{
    trialBalance: PlainTrialBalance;
  }>(APPROVER_TOKEN, 'trial-balance', period);
  const tb = trialBalanceRows(trialBalance);
  t.ok(tb.balanced, 'trial balance: balanced');
  const row = tb.rows.find((r) => r.account === expense);
  t.ok(row, `trial balance: ${expense} listed`);

  const { ledger } = await api.view<{ ledger: LedgerView }>(
    APPROVER_TOKEN,
    'ledger',
    { account: expense, ...period, ignored: '' }
  );
  t.deepEqual(ledgerProblems(ledger), [], 'ledger: it adds up');
  t.equal(
    toUnits(ledger.closingBalance),
    (toUnits(row?.closingDebit) ?? 0n) - (toUnits(row?.closingCredit) ?? 0n),
    'ledger: closes at the trial-balance closing'
  );
  t.ok(ledger.lines.length >= 2, `ledger: ${ledger.lines.length} lines`);

  const line = ledger.lines.find((l) => l.referenceType === 'JournalEntry');
  const doc = await api.view<DocumentViewPayload>(
    APPROVER_TOKEN,
    `document/JournalEntry/${encodeURIComponent(line?.referenceName ?? '')}`
  );
  t.equal(documentState(doc.document.status), 'posted', 'document: posted');
  t.ok(
    doc.batches.some((b) => b.decision),
    'document: the batch that approved it, with its decision'
  );
});

test('ui r5: a journal entry without a remark shows the reason of the call that created it', async (t) => {
  // The summary line says when it may: a JE with no remark, nothing else.
  const jeLine = (userRemark?: string) =>
    documentSummary(
      {
        schemaName: 'JournalEntry',
        name: 'JV-R',
        ...(userRemark === undefined ? {} : { userRemark }),
        accounts: [
          { account: '6427', debit: '3', credit: '0' },
          { account: '1121', debit: '0', credit: '3' },
        ],
      },
      'USD'
    );
  t.deepEqual(
    [jeLine().needsReason, jeLine('').needsReason, jeLine('Fees').needsReason],
    [true, true, false],
    'needsReason: a JE without a remark (or an empty one); a remark wins'
  );
  t.equal(
    documentSummary(
      { schemaName: 'SalesInvoice', name: 'SINV-R', grandTotal: '1' },
      'USD'
    ).needsReason,
    false,
    'never for an invoice'
  );

  const call = (
    tool: string,
    created: string,
    reason: string,
    status = 'completed'
  ): AgentAction => ({
    idempotencyKey: `${tool}-${created}`,
    tool,
    status,
    agentId: 'a',
    reason,
    error: null,
    referenceType: 'JournalEntry',
    referenceName: 'JV-R',
    attempts: 1,
    created,
    completedAt: created,
  });
  // Newest first, as the view returns them.
  const calls = [
    call('submit_document', '2026-03-05T10:00:00.000Z', 'post it'),
    call('update_draft_journal_entry', '2026-03-04T10:00:00.000Z', 'fix date'),
    call(
      'create_draft_journal_entry',
      '2026-03-03T10:00:00.000Z',
      ' Bank fee for March, from the advice '
    ),
    call(
      'create_draft_journal_entry',
      '2026-03-02T10:00:00.000Z',
      'a failed try',
      'failed'
    ),
  ];
  t.equal(
    creatingReason(calls),
    'Bank fee for March, from the advice',
    'the earliest completed creating call, trimmed; updates, submits and failures are not it'
  );
  t.equal(
    creatingReason([...calls].reverse()),
    'Bank fee for March, from the advice',
    'whatever the order'
  );
  for (const tool of [
    'create_draft_from_bank_line',
    'create_draft_settlement',
    'import_journal',
  ]) {
    t.equal(
      creatingReason([call(tool, '2026-03-01T00:00:00.000Z', `by ${tool}`)]),
      `by ${tool}`,
      `${tool} creates`
    );
  }
  t.equal(
    creatingReason([
      call('create_draft_journal_entry', '2026-03-01T00:00:00.000Z', '  '),
      call('create_draft_journal_entry', '2026-03-02T00:00:00.000Z', 'later'),
    ]),
    null,
    'a blank reason on the creating call: none (a later call is not the creating one)'
  );
  t.equal(
    creatingReason([call('request_approval', '2026-03-01T00:00:00.000Z', 'x')]),
    null,
    'no creating call: none'
  );
  t.equal(creatingReason([]), null, 'no calls: none');
  t.equal(
    creatingReason([
      call('submit_document', '2026-03-05T10:00:00.000Z', 'post it'),
      call('submit_batch', '2026-03-06T10:00:00.000Z', 'post the batch'),
      call(
        'update_draft_journal_entry',
        '2026-03-04T10:00:00.000Z',
        'fix date'
      ),
    ]),
    null,
    'only non-creating calls, each with a reason: none (r6, the verifier’s note 2)'
  );

  // r6 RULE: the facts from the hashed snapshot always stay on the line; the
  // agent's words are only ever added beside them.
  const noRemark = documentSummary(
    {
      schemaName: 'JournalEntry',
      name: 'JV-P',
      accounts: [
        { account: '6422', debit: '9', credit: '0' },
        { account: '331', party: 'Supplier B', debit: '0', credit: '9' },
      ],
    },
    'USD'
  );
  t.deepEqual(
    lineParts(noRemark, 'Utilities accrual'),
    { facts: 'Supplier B', agent: 'Utilities accrual' },
    'a JE without a remark: its party, and the reason beside it'
  );
  t.deepEqual(
    lineParts(jeLine(), 'Bank fee'),
    { facts: '6427', agent: 'Bank fee' },
    'no party: the first account, and the reason beside it'
  );
  t.deepEqual(
    lineParts(jeLine('Fees'), 'Bank fee'),
    { facts: 'Fees', agent: null },
    'a remark: the remark only'
  );
  t.deepEqual(
    [lineParts(noRemark, null), lineParts(noRemark, '')],
    [
      { facts: 'Supplier B', agent: null },
      { facts: 'Supplier B', agent: null },
    ],
    'no reason: the facts only'
  );
  t.deepEqual(
    lineParts(
      documentSummary(
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-P',
          party: 'Customer A',
          grandTotal: '1',
        },
        'USD'
      ),
      'stray'
    ),
    { facts: 'Customer A', agent: null },
    'an invoice never takes a reason'
  );

  // Paging: newest first, so the creating call is on the last page.
  const seen: Record<string, string>[] = [];
  const pages: AgentActionsView[] = [
    { count: 1, actions: [calls[0]], nextBefore: 'p2' },
    { count: 3, actions: calls.slice(1), nextBefore: null },
  ];
  const reason = await fetchCreatingReason(
    async (params) => {
      seen.push(params);
      return pages[seen.length - 1];
    },
    'JournalEntry',
    'JV-R'
  );
  t.equal(
    reason,
    'Bank fee for March, from the advice',
    'found on the second page'
  );
  t.deepEqual(
    seen,
    [
      { referenceType: 'JournalEntry', referenceName: 'JV-R', limit: '1000' },
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-R',
        limit: '1000',
        before: 'p2',
      },
    ],
    'filtered by the document; the next page by nextBefore'
  );
  let asked = 0;
  await fetchCreatingReason(
    async () => {
      asked++;
      return { count: 0, actions: [], nextBefore: 'more' };
    },
    'JournalEntry',
    'JV-R'
  );
  t.equal(asked, 3, 'at most three pages');

  // The real route: the create call's reason, not request_approval's.
  const fyo = getFyo();
  const leaf = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as { name: string }[];
  const created = await agentTool('create_draft_journal_entry', {
    idempotencyKey: key('je-reason'),
    reason: 'Courier fee paid in cash, receipt 17',
    date: '2026-03-10',
    lines: [
      { account: leaf[0].name, debit: '12.00' },
      { account: 'Cash', credit: '12.00' },
    ],
  });
  const jeName = (created.journalEntry?.name ?? created.name) as string;
  t.ok(jeName, `the agent created ${jeName}`);
  await agentTool('request_batch_approval', {
    idempotencyKey: key('je-reason-batch'),
    reason: 'please approve',
    documents: [{ schemaName: 'JournalEntry', name: jeName }],
  });
  const viewGet = (params: Record<string, string>) =>
    api.view<AgentActionsView>(APPROVER_TOKEN, 'agent-actions', params);
  t.equal(
    await fetchCreatingReason(viewGet, 'JournalEntry', jeName),
    'Courier fee paid in cash, receipt 17',
    'through the UI client on /api/view/agent-actions: the creating call'
  );
  t.equal(
    await fetchCreatingReason(viewGet, 'JournalEntry', 'JV-NO-SUCH'),
    null,
    'a name with no calls: none (the page keeps the first account)'
  );
  try {
    await fetchCreatingReason(
      (params) =>
        api.view<AgentActionsView>(AGENT_TOKEN, 'agent-actions', params),
      'JournalEntry',
      jeName
    );
    t.fail('the agent token reads the reasons');
  } catch (err) {
    t.equal((err as ApiError).status, 403, 'the agent token is refused (403)');
  }
});

test('ui #11: draft, ask, approve yourself and post, on the final core (self-approved, logged, filtered)', async (t) => {
  const me = 'Demo Approver';
  const fails = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'ok';
    } catch (err) {
      return err instanceof ApiError
        ? `${err.status} ${err.code}`
        : String(err);
    }
  };
  const raw = async (
    method: string,
    p: string,
    body?: unknown,
    tk?: string
  ) => {
    const res = await fetch(`${server!.url}${p}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(tk ? { authorization: `Bearer ${tk}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, json: (await res.json()) as any };
  };
  const leaf = async (rootType: string) =>
    (
      (await getFyo().db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  const expenseAccount = await leaf('Expense');
  const jeBody = (k: string, amount: string) =>
    journalBody(
      {
        date: '2026-03-14',
        userRemark: `Stationery ${amount} (UI draft)`,
        referenceNumber: '',
        lines: [
          { account: expenseAccount, party: '', debit: amount, credit: '' },
          { account: 'Cash', party: '', debit: '', credit: amount },
        ],
      },
      me,
      k
    );
  const draft = async (k: string, amount: string) => {
    const out = await api.createDraft(
      APPROVER_TOKEN,
      'journal-entry',
      jeBody(k, amount)
    );
    return String((out.draft as { name: string }).name);
  };
  const ask = (name: string, schemaName = 'JournalEntry') =>
    api.requestApproval(APPROVER_TOKEN, {
      draftedBy: me,
      reason: requestReason(me, 'test'),
      schemaName,
      name,
    });
  const approve = (
    id: string,
    who = me,
    kind: 'human' | 'delegate' = 'human'
  ) =>
    api.decide(APPROVER_TOKEN, id, {
      decision: 'approve',
      approverId: who,
      approverKind: kind,
      reason: 'checked against the receipt',
    });
  const setSecond = (on: boolean) =>
    api.setApprovalSettings(APPROVER_TOKEN, {
      requireSecondApprover: on,
      approverId: me,
      approverKind: 'human',
      reason: on ? 'two people from now on' : 'one person again',
    });
  const submitted = async (schemaName: string, name: string) =>
    (
      (await getFyo().db.getAllRaw(schemaName, {
        fields: ['submitted'],
        filters: { name },
      })) as { submitted: number }[]
    )[0]?.submitted
      ? 1
      : 0;

  // The gate: every new approver route refuses the agent token (403) and no
  // token (401); the agent token never signs the person out of the UI.
  for (const [method, p] of [
    ['POST', '/api/approvals/request'],
    ['POST', '/api/approvals/APR-0001/post'],
    ['GET', '/api/approvals/settings'],
    ['POST', '/api/approvals/settings'],
    ['GET', '/api/approvals/actions'],
    ['GET', '/api/approvals?selfApproved=1'],
  ]) {
    const body = method === 'POST' ? {} : undefined;
    const agent = await raw(method, p, body, AGENT_TOKEN);
    const none = await raw(method, p, body);
    t.deepEqual(
      [agent.status, agent.json.code, none.status],
      [403, 'FORBIDDEN', 401],
      `${method} ${p}: the agent token 403, no token 401`
    );
    t.ok(
      isTokenRefusal(
        new ApiError(agent.status, agent.json.code, '', agent.json.details)
      ),
      `${method} ${p}: the UI reads the agent token's 403 as a refused token`
    );
  }
  t.equal(
    await fails(api.listApprovals(APPROVER_TOKEN, undefined, 'x' as never)),
    'ok',
    'the client sends only 1 or 0 for the filter'
  );
  t.equal(
    (
      await raw(
        'GET',
        '/api/approvals?selfApproved=maybe',
        undefined,
        APPROVER_TOKEN
      )
    ).status,
    400,
    'the core refuses any other filter value'
  );

  // Off by default.
  t.equal(
    (await api.approvalSettings(APPROVER_TOKEN)).settings.requireSecondApprover,
    false,
    'Require a second approver: off by default'
  );

  // 1. Draft, ask: the request records who drafted it; nothing posts.
  const je1 = await draft('ui11-je-0001', '40.00');
  const r1 = await ask(je1);
  t.deepEqual(
    [
      r1.created,
      r1.approval.draftedBy,
      r1.approval.selfApproved,
      r1.approval.status,
    ],
    [true, me, false, 'pending'],
    'asked: an APR with draftedBy, pending, not self-approved'
  );
  t.ok(
    r1.approval.requestReason.startsWith(`Drafted in the approval UI by ${me}`),
    'the request says it was drafted in the UI'
  );
  t.equal(
    (await ask(je1)).approval.id,
    r1.approval.id,
    'asking again: the same APR'
  );
  t.equal(
    await fails(api.postApproval(APPROVER_TOKEN, r1.approval.id, me)),
    '409 APPROVAL_PENDING',
    'posting before a decision: APPROVAL_PENDING'
  );
  const pendingErr = new ApiError(409, 'APPROVAL_PENDING', 'x');
  t.ok(
    !isTokenRefusal(pendingErr) &&
      refusalKey(pendingErr.code) === 'own.refused.pending',
    'the confirm step explains it, and the person stays signed in'
  );

  // 2. A Delegate under the drafter's own name is refused.
  t.equal(
    await fails(approve(r1.approval.id, '  demo   APPROVER ', 'delegate')),
    '403 SELF_APPROVAL_REFUSED',
    'a Delegate never self-approves (names compared like the core)'
  );
  t.ok(
    samePrincipal('  demo   APPROVER ', me) && !samePrincipal('Lan', me),
    'the page compares names as the core does'
  );

  // 3. Require a second approver: on, logged; self-approval refused.
  const on = await setSecond(true);
  t.deepEqual(
    [
      on.settings.requireSecondApprover,
      on.changed,
      /^APA-\d+$/.test(on.actionId ?? ''),
    ],
    [true, true, true],
    'turned on, recorded as an approver action'
  );
  t.equal(
    await fails(approve(r1.approval.id)),
    '403 SECOND_APPROVER_REQUIRED',
    'with the setting on, the drafter cannot approve'
  );
  const err403 = new ApiError(403, 'SECOND_APPROVER_REQUIRED', 'x', {
    field: 'approverId',
  });
  t.ok(
    !isTokenRefusal(err403) &&
      refusalKey('SECOND_APPROVER_REQUIRED') === 'own.refused.secondApprover',
    'a policy 403 is explained, never taken for a refused token'
  );
  // Someone else approves it; its drafter posts it from the UI.
  const other = await approve(r1.approval.id, 'Lan Nguyen');
  t.deepEqual(
    [other.approval?.selfApproved, other.approval?.decision?.selfApproved],
    [false, false],
    'approved by someone else: not self-approved'
  );
  const p1 = await api.postApproval(APPROVER_TOKEN, r1.approval.id, me);
  t.deepEqual(
    [p1.replayed, p1.approval.posted?.by, await submitted('JournalEntry', je1)],
    [false, me, 1],
    'posted from the UI by the drafter, after a second approver'
  );
  t.equal(
    (await api.postApproval(APPROVER_TOKEN, r1.approval.id, me)).replayed,
    true,
    'posting again replays'
  );

  // 4. A self-approval given while off does not post once it is turned on.
  t.equal((await setSecond(false)).settings.requireSecondApprover, false);
  const je2 = await draft('ui11-je-0002', '41.00');
  const r2 = await ask(je2);
  const d2 = await approve(r2.approval.id);
  t.deepEqual(
    [
      d2.approval?.selfApproved,
      d2.approval?.decision?.selfApproved,
      d2.approval?.decision?.signatureValid,
    ],
    [true, true, true],
    'the drafter approves: self-approved, signed'
  );
  await setSecond(true);
  t.equal(
    await fails(api.postApproval(APPROVER_TOKEN, r2.approval.id, me)),
    '403 SECOND_APPROVER_REQUIRED',
    'turned on afterwards: the self-approval does not post'
  );
  t.equal(await submitted('JournalEntry', je2), 0, 'nothing posted');
  await setSecond(false);
  const p2 = await api.postApproval(APPROVER_TOKEN, r2.approval.id, me);
  t.deepEqual(
    [
      p2.approval.selfApproved,
      p2.approval.posted?.by,
      await submitted('JournalEntry', je2),
    ],
    [true, me, 1],
    'off again: it posts, with the self-approved record'
  );

  // 5. An invoice, drafted, self-approved and posted the same way.
  await agentTool('create_party', {
    idempotencyKey: key('party'),
    name: 'UI Eleven Customer',
    role: 'Customer',
  });
  await agentTool('create_item', {
    idempotencyKey: key('item'),
    name: 'UI Eleven Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount,
    tax: null,
  });
  const inv = await api.createDraft(
    APPROVER_TOKEN,
    'sales-invoice',
    invoiceBody(
      {
        party: 'UI Eleven Customer',
        date: '2026-03-15',
        account: '',
        terms: '',
        items: [
          {
            item: 'UI Eleven Service',
            quantity: '2',
            rate: '75.50',
            tax: '',
            description: 'Two hours',
          },
          emptyInvoiceLine(),
        ],
      },
      'sales',
      me,
      'ui11-inv-0001'
    )
  );
  const sinv = String((inv.draft as { name: string }).name);
  t.ok(/^SINV-/.test(sinv), `a sales invoice drafted in the UI: ${sinv}`);
  const r3 = await ask(sinv, 'SalesInvoice');
  t.ok(
    JSON.stringify(r3.approval.snapshot).includes('151'),
    "the request's stored content is what the confirm step shows (151.00)"
  );
  await approve(r3.approval.id);
  const p3 = await api.postApproval(APPROVER_TOKEN, r3.approval.id, me);
  t.deepEqual(
    [p3.approval.selfApproved, await submitted('SalesInvoice', sinv)],
    [true, 1],
    'the invoice: self-approved and posted'
  );

  // 6. The filter lists self-approvals, any status; 0 the others.
  const self = (
    await api.listApprovals(APPROVER_TOKEN, undefined, true)
  ).approvals.map((a) => a.id);
  const notSelf = (
    await api.listApprovals(APPROVER_TOKEN, undefined, false)
  ).approvals.map((a) => a.id);
  t.deepEqual(
    [r2.approval.id, r3.approval.id].every((id) => self.includes(id)) &&
      !self.includes(r1.approval.id) &&
      notSelf.includes(r1.approval.id) &&
      !notSelf.includes(r2.approval.id),
    true,
    'selfApproved=1 lists the self-approvals, 0 the rest'
  );
  t.deepEqual(
    (await api.listBatches(APPROVER_TOKEN, undefined, true)).batches,
    [],
    'batches take the filter too'
  );
  const rows = listRows(
    [],
    (await api.listApprovals(APPROVER_TOKEN)).approvals
  );
  const row = (id: string) => rows.find((r) => r.id === id)!;
  t.deepEqual(
    [
      row(r2.approval.id).selfApproved,
      row(r2.approval.id).draftedBy,
      row(r1.approval.id).selfApproved,
    ],
    [true, me, false],
    "the list's rows carry the record's own flag and drafter"
  );

  // 7. The UI never posts an agent's request.
  const agentJe = await draftJE('2026-03-16', '9.00', 'agent draft (#11 test)');
  const agentReq = await agentTool('request_approval', {
    idempotencyKey: key('req'),
    schemaName: 'JournalEntry',
    name: agentJe,
  });
  await approve(agentReq.approval.id);
  const forbidden = await raw(
    'POST',
    `/api/approvals/${agentReq.approval.id}/post`,
    { postedBy: me },
    APPROVER_TOKEN
  );
  t.deepEqual(
    [forbidden.status, forbidden.json.code],
    [403, 'FORBIDDEN'],
    "posting an agent's request from the UI: FORBIDDEN"
  );
  t.ok(
    !isTokenRefusal(
      new ApiError(403, 'FORBIDDEN', '', forbidden.json.details)
    ) && refusalKey('FORBIDDEN') === 'own.refused.agentsRequest',
    'it names a field: explained, the person stays signed in'
  );
  t.equal(
    (await api.getApproval(APPROVER_TOKEN, agentReq.approval.id)).approval
      .selfApproved,
    false,
    'an agent request approved by the same name is never self-approved (no draftedBy)'
  );

  // 8. The action log: every change, newest first.
  const log = (await api.approverActions(APPROVER_TOKEN)).actions;
  t.deepEqual(
    log
      .slice(0, 4)
      .map((a) => [a.action, a.approverId, a.detail.from, a.detail.to]),
    [
      ['set_require_second_approver', me, true, false],
      ['set_require_second_approver', me, false, true],
      ['set_require_second_approver', me, true, false],
      ['set_require_second_approver', me, false, true],
    ],
    'four changes, recorded with who and from → to'
  );
  t.equal(
    (await api.approvalSettings(APPROVER_TOKEN)).settings.requireSecondApprover,
    false,
    'left off'
  );

  // 9. #35: a closed period, in the steps' own words with its dates. A
  // self-approval and a UI batch approved before March is closed, and a
  // draft not yet asked for; then March is reopened (later tests post in it).
  const tEn = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  const tPl = (k: string, p?: Record<string, string | number>) =>
    translate('pl', k, p);
  const lockedSelf = (await ask(await draft('period-lock-1', '41.00'))).approval
    .id;
  t.equal(await fails(approve(lockedSelf)), 'ok', '#35: self-approved first');
  const batchDocs = [
    await draft('period-lock-2', '42.00'),
    await draft('period-lock-3', '43.00'),
  ];
  const uiBatch = await raw(
    'POST',
    '/api/approvals/request',
    {
      draftedBy: me,
      reason: requestReason(me, 'two entries'),
      documents: batchDocs.map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    },
    APPROVER_TOKEN
  );
  t.equal(uiBatch.status, 201, '#35: a UI batch');
  const uiBatchId = String(uiBatch.json.batch.id);
  t.equal(
    await fails(approve(uiBatchId)),
    'ok',
    '#35: the batch self-approved'
  );
  const late = await draft('period-lock-4', '44.00');
  const lock = (lockDate: string | null, reason: string) =>
    raw(
      'POST',
      '/api/approvals/period-lock',
      {
        lockDate,
        ...(lockDate === null ? { reopen: true } : {}),
        approverId: me,
        approverKind: 'human',
        reason,
      },
      APPROVER_TOKEN
    );
  t.equal(
    (await lock('2026-03-31', 'March closed (UI test)')).status,
    200,
    '#35: March closed'
  );
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (err) {
      return err as ApiError;
    }
    return null;
  };
  const words =
    'The books are closed until 2026-03-31, that day included; this is dated 2026-03-14. It cannot be approved or posted unless an approver reopens the period. Nothing was approved or posted. (PERIOD_LOCKED)';
  const asked = await refused(ask(late));
  t.deepEqual(
    [
      asked?.status,
      asked?.code,
      (asked?.details as { lockDate?: string })?.lockDate,
      (asked?.details as { date?: string })?.date,
    ],
    [409, 'PERIOD_LOCKED', '2026-03-31', '2026-03-14'],
    '#35: asking for approval of a March draft: PERIOD_LOCKED with both dates'
  );
  t.equal(
    asked && refusalText(asked, 'own.requestFailed', tEn),
    words,
    '#35: said with both dates'
  );
  const posted = await refused(
    api.postApproval(APPROVER_TOKEN, lockedSelf, me)
  );
  t.deepEqual(
    [posted?.status, posted?.code],
    [409, 'PERIOD_LOCKED'],
    '#35: posting the self-approval: PERIOD_LOCKED'
  );
  t.equal(
    posted && refusalText(posted, 'own.failed', tEn),
    words,
    '#35: the post step says it the same way'
  );
  t.ok(
    posted &&
      /do 31\.03\.2026 włącznie; ten dokument ma datę 14\.03\.2026/.test(
        refusalText(posted, 'own.failed', tPl)
      ),
    '#35: in Polish, the dates the Polish way'
  );
  const stopped = await api.postBatch(APPROVER_TOKEN, uiBatchId, me);
  t.deepEqual(
    [stopped.result.posted, stopped.result.stoppedAt?.code],
    [0, 'PERIOD_LOCKED'],
    '#35: the batch post stops at its first entry, nothing posted'
  );
  t.ok(
    stopped.result.stoppedAt &&
      batchStopText(
        stopped.result.posted,
        stopped.result.stoppedAt,
        tEn
      ).startsWith(
        `Not all posted. Documents posted: 0. Stopped at Journal entry ${batchDocs[0]}: The books are closed until 2026-03-31`
      ),
    '#35: the batch page says how far it got and why, never "posted"'
  );
  t.deepEqual(
    [
      await submitted('JournalEntry', batchDocs[0]),
      await submitted('JournalEntry', batchDocs[1]),
    ],
    [0, 0],
    '#35: neither batch entry posted'
  );
  t.equal(
    (await lock(null, 'reopened after the UI lock test')).status,
    200,
    '#35: reopened'
  );
  t.equal(
    (await api.postApproval(APPROVER_TOKEN, lockedSelf, me)).approval.id,
    lockedSelf,
    '#35: once reopened, the same self-approval posts'
  );
  t.equal(
    (await api.postBatch(APPROVER_TOKEN, uiBatchId, me)).result.complete,
    true,
    '#35: and the batch'
  );
  t.end();
});

test('ui r18: the company setup page (#25), without a server', async (t) => {
  t.deepEqual(
    ['2026-04-01', '2026-02-30', '2028-02-29', '2026-13-01', '26-01-01'].map(
      isDate
    ),
    [true, false, true, false, false],
    'calendar dates only'
  );
  t.deepEqual(
    ['2026-04-01', '2026-01-01', '2026-03-01', '2028-02-29', 'x'].map(
      fiscalYearEnd
    ),
    ['2027-03-31', '2026-12-31', '2027-02-28', '2029-02-28', ''],
    'a fiscal year ends a year later, less a day (29 Feb starts end on 28 Feb)'
  );
  t.deepEqual(
    [
      '2027-03-31',
      '2026-12-31',
      '2027-02-28',
      '2028-02-29',
      '2029-02-28',
      '2028-02-28',
      '2026-02-30',
      '',
    ].map(fiscalYearStartFrom),
    [
      '2026-04-01',
      '2026-01-01',
      '2026-03-01',
      '2027-03-01',
      '2028-03-01',
      '',
      '',
      '',
    ],
    'r18: the start from the end, the server’s rule (2028-02-28 ends no one-year fiscal year)'
  );
  t.deepEqual(
    [
      dateExample('MMM d, y', '2026-04-01'),
      dateExample('dd/MM/yyyy', '2026-04-01'),
      dateExample('d.M.yyyy', '2026-12-09'),
      dateExample('MMM d, y', '2026-02-30'),
    ],
    ['Apr 1, 2026', '01/04/2026', '9.12.2026', ''],
    'r18: a date format shown by an example (the countries use MMM d, y and dd/MM/yyyy)'
  );
  for (const start of ['2026-04-01', '2027-03-01', '2028-02-29', '2026-07-15'])
    t.equal(
      fiscalYearStartFrom(fiscalYearEnd(start)) || start,
      fiscalYearEnd(start) === '2029-02-28' ? '2028-03-01' : start,
      `${start}: end and back`
    );
  t.deepEqual(
    [
      fiscalYearFor('04-01', '2026-11-29'),
      fiscalYearFor('04-01', '2026-02-10'),
      fiscalYearFor(null, '2026-11-29'),
      fiscalYearFor('01-01', '2026-01-01'),
    ],
    [
      { start: '2026-04-01', end: '2027-03-31' },
      { start: '2025-04-01', end: '2026-03-31' },
      { start: '2026-01-01', end: '2026-12-31' },
      { start: '2026-01-01', end: '2026-12-31' },
    ],
    'the fiscal year that contains today, from the country’s start (the calendar year without one)'
  );
  const vn: SetupCountry = {
    name: 'Vietnam',
    code: 'vn',
    currency: 'VND',
    fiscalYearStart: '01-01',
    dateFormat: 'dd/MM/yyyy',
    charts: ['TT133', 'TT200'],
    defaultChart: 'TT133',
  };
  const india: SetupCountry = {
    name: 'India',
    code: 'in',
    currency: 'INR',
    fiscalYearStart: '04-01',
    dateFormat: 'dd/MM/yyyy',
    charts: [],
    defaultChart: null,
  };
  t.deepEqual(
    [formFor(vn, '2026-11-29', 'Công ty Mẫu'), formFor(india, '2026-11-29')],
    [
      {
        companyName: 'Công ty Mẫu',
        country: 'Vietnam',
        currency: 'VND',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        chartOfAccounts: 'TT133',
      },
      {
        companyName: '',
        country: 'India',
        currency: 'INR',
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
        chartOfAccounts: '',
      },
    ],
    'a country’s defaults: currency, chart, fiscal year'
  );
  t.equal(
    formFor({ ...vn, name: 'Åland Islands', currency: null }, '2026-11-29')
      .currency,
    '',
    'a country with no currency: the person types it (none proposed)'
  );
  t.deepEqual(
    setupIssues(
      {
        companyName: ' ',
        country: 'Atlantis',
        currency: 'vn',
        fiscalYearStart: '2026-02-30',
        fiscalYearEnd: '',
        chartOfAccounts: 'X',
      },
      [vn, india]
    ).map((i) => i.field),
    ['companyName', 'country', 'currency', 'fiscalYearStart'],
    'what the page refuses before sending'
  );
  t.deepEqual(
    [
      { ...formFor(vn, '2026-11-29', 'A'), fiscalYearEnd: '2027-01-01' },
      { ...formFor(vn, '2026-11-29', 'A'), fiscalYearEnd: '' },
      {
        ...formFor(vn, '2026-11-29', 'A'),
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
      },
    ].map((f) => setupIssues(f, [vn]).map((i) => `${i.field} ${i.key}`)),
    [['fiscalYearEnd setup.issue.end'], ['fiscalYearEnd setup.issue.end'], []],
    'r18: an end that is not a year from the start is refused at the end; a stated year of its own is kept'
  );
  t.deepEqual(
    setupIssues(
      { ...formFor(vn, '2026-11-29', 'A'), chartOfAccounts: 'IFRS' },
      [vn]
    ).map((i) => i.key),
    ['setup.issue.chart'],
    'a chart the country does not have'
  );
  t.deepEqual(
    [
      setupBody({
        ...formFor(vn, '2026-11-29', ' Công ty Mẫu '),
        currency: ' VND ',
      }),
      setupBody(formFor(india, '2026-11-29', 'I')),
      setupBody({
        ...formFor(vn, '2026-11-29', 'V'),
        fiscalYearStart: '2026-07-01',
        fiscalYearEnd: '2027-06-30',
      }),
    ],
    [
      {
        companyName: 'Công ty Mẫu',
        country: 'Vietnam',
        currency: 'VND',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        chartOfAccounts: 'TT133',
      },
      {
        companyName: 'I',
        country: 'India',
        currency: 'INR',
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
      },
      {
        companyName: 'V',
        country: 'Vietnam',
        currency: 'VND',
        fiscalYearStart: '2026-07-01',
        fiscalYearEnd: '2027-06-30',
        chartOfAccounts: 'TT133',
      },
    ],
    'the POST body: trimmed, the end with the start, no chart when the country has none; the year as stated'
  );
  t.deepEqual(
    ['currency', 'fiscalYearEnd', 'somethingElse', undefined].map((f) =>
      setupField(f)
    ),
    ['currency', 'fiscalYearEnd', null, null],
    'a server field shown at the page’s field (r18: the end has its own)'
  );
  t.deepEqual(
    Object.keys(SETUP_REFUSALS).sort(),
    [
      'already_shown',
      'approver_not_configured',
      'approver_token_required',
      'company_exists',
      'invalid_setup',
      'setup_browser_only',
      'setup_claim_pending',
      'setup_not_for_agents',
    ],
    'every refusal the server gives is said in words'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const k of Object.values(SETUP_REFUSALS))
      t.ok(TABLES[lang][k], `${lang}: ${k}`);

  // The client: no credentials to ask; the token in the header to create.
  const seen: {
    url: string;
    method: string;
    auth: string | null;
    body: string | null;
  }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    seen.push({
      url,
      method: init?.method ?? 'GET',
      auth: new Headers(init?.headers).get('authorization'),
      body: (init?.body as string) ?? null,
    });
    if (url.endsWith('missing/api/setup/company'))
      return new Response('{"error":{"code":"not_found"}}', { status: 404 });
    if (
      init?.method === 'POST' &&
      JSON.parse(String(init.body)).currency === 'XX'
    )
      return new Response(
        JSON.stringify({
          error: {
            code: 'invalid_setup',
            message: 'currency: not a code',
            field: 'currency',
          },
        }),
        { status: 400 }
      );
    if (init?.method === 'POST')
      return new Response(
        JSON.stringify({
          created: true,
          company: { name: 'A', country: 'Vietnam' },
        }),
        { status: 200 }
      );
    return new Response(
      JSON.stringify({
        setupNeeded: true,
        mode: 'page',
        claim: { required: false, done: true },
        countries: [vn],
      }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;
  const c = createApi('', fake);
  const st = await c.setupStatus();
  const none = await createApi('missing/', fake).setupStatus();
  const made = await c.createCompany(
    'approver-token-0123',
    setupBody(formFor(vn, '2026-11-29', 'A'))
  );
  const bad = await c
    .createCompany('approver-token-0123', {
      ...setupBody(formFor(vn, '2026-11-29', 'A')),
      currency: 'XX',
    })
    .catch((e: ApiError) => e);
  t.deepEqual(
    [
      st.setupNeeded,
      st.countries?.[0].name,
      none.setupNeeded,
      seen[0].auth,
      made.created,
      seen[2].auth,
      seen[2].url.includes('approver-token'),
      (bad as ApiError).code,
      ((bad as ApiError).details as { field?: string }).field,
    ],
    [
      true,
      'Vietnam',
      false,
      null,
      true,
      'Bearer approver-token-0123',
      false,
      'invalid_setup',
      'currency',
    ],
    'GET without credentials (404: nothing to set up); POST with the token in the header; a field refusal names the field'
  );

  // Wiring.
  const src = (f: string) =>
    fs.readFileSync(path.join(root, 'ui', 'src', f), 'utf8');
  t.ok(
    /if \(await setupNeeded\(\)\) \{\s*return to\.name === 'setup-company' \? true : \{ name: 'setup-company' \};/.test(
      src('router.ts')
    ),
    'while the server has no company, every page is the setup page'
  );
  // #58: the page is checked mounted in "ui r18 add" (the token typed as a
  // password, an explicit confirmation, created with the token, setup
  // over, then signed in; no storage). The guard above stays read:
  // router.ts imports every page, which these tests don't load.
  t.end();
});

test('ui r18 add: the setup page shows the token once, keeps it in memory, polls', async (t) => {
  const file = path.join(root, 'ui', 'src', 'pages', 'SetupCompany.vue');
  const TOKEN = 'approver-token-shown-once-0123456789';
  const vn = {
    name: 'Vietnam',
    code: 'vn',
    currency: 'VND',
    fiscalYearStart: '01-01',
    dateFormat: 'dd/MM/yyyy',
    charts: ['TT133', 'TT200'],
    defaultChart: 'TT133',
  };
  const status: SetupStatus = {
    setupNeeded: true,
    mode: 'page',
    claim: { required: true, done: false },
    countries: [vn],
  };
  const calls: string[] = [];
  const created: { token: string; body: Record<string, unknown> }[] = [];
  const signedIn: string[][] = [];
  const routes: unknown[] = [];
  let claimAnswer: () => Promise<unknown> = async () => ({
    token: TOKEN,
    shownAt: '2026-11-29T00:00:00.000Z',
  });
  const api = {
    setupStatus: async () => {
      calls.push('status');
      return JSON.parse(JSON.stringify(status));
    },
    claimToken: async (...args: unknown[]) => {
      calls.push(`claim ${args.length}`);
      return claimAnswer();
    },
    createCompany: async (token: string, body: Record<string, unknown>) => {
      created.push({ token, body });
      return { created: true, company: {} };
    },
  };
  // Dialog shows its slots when open (no document for its focus handling).
  const DialogStub = {
    default: {
      props: ['open', 'dismissal'],
      setup(
        p: { open: boolean; dismissal?: string },
        {
          slots,
          attrs,
        }: {
          slots: Record<string, (() => unknown) | undefined>;
          attrs: Record<string, unknown>;
        }
      ) {
        return () =>
          p.open
            ? h(
                'div',
                {
                  'data-test': attrs['data-test'],
                  'data-dismissal': p.dismissal ?? 'quick',
                },
                [
                  slots.title?.(),
                  slots.description?.(),
                  slots.default?.(),
                  slots.footer?.(),
                ] as never
              )
            : null;
      },
    },
  };
  const mocks = {
    'vue-router': {
      useRouter: () => ({
        replace: async (to: unknown) => {
          routes.push(to);
        },
      }),
    },
    '../lib/useApi': { api },
    '../lib/session': {
      session: { token: '', name: '' },
      signIn: (token: string, name: string) => {
        calls.push('signIn');
        signedIn.push([token, name]);
      },
      t: (k: string) => k,
    },
    '../lib/setupGate': { setupFinished: () => calls.push('finished') },
    '../components/ui/Dialog.vue': DialogStub,
  };
  // Storage and the address bar, watched: the token must reach neither.
  const g = globalThis as Record<string, unknown>;
  const before = {
    document: g.document,
    sessionStorage: g.sessionStorage,
    localStorage: g.localStorage,
    setInterval: g.setInterval,
    clearInterval: g.clearInterval,
  };
  const stored: string[] = [];
  const storage = {
    getItem: () => null,
    setItem: (k: string, v: string) => stored.push(`${k}=${v}`),
    removeItem: () => undefined,
  };
  const ticks: (() => Promise<void>)[] = [];
  let cleared = 0;
  Object.assign(g, {
    document: { querySelector: () => null },
    sessionStorage: storage,
    localStorage: storage,
    setInterval: (fn: () => Promise<void>) => {
      ticks.push(fn);
      return 1;
    },
    clearInterval: () => {
      cleared++;
    },
  });
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  const type = (v: ReturnType<typeof mountSfc>, id: string, value: string) =>
    (v.byTest(id)!.props.onInput as (e: unknown) => void)({
      target: { value },
    });
  const submit = (v: ReturnType<typeof mountSfc>) =>
    (
      allNodes(v.root).find((n) => n.tag === 'form')!.props.onSubmit as (
        e: unknown
      ) => void
    )({ preventDefault() {} });
  try {
    const v = mountSfc(file, {}, mocks);
    await flush();
    t.deepEqual(
      [
        !!v.byTest('setup-show-token'),
        v.byTest('setup-ask')?.props.disabled,
        v.byTest('setup-token')?.props.value,
        ticks.length,
      ],
      [true, true, '', 1],
      'plugin mode, the claim pending: the token is offered, nothing can be created yet, and the page polls'
    );
    t.ok(
      textOf(v.root).includes('setup.claim.once') &&
        textOf(v.root).includes('setup.claim.never'),
      'it says the token is shown once, and never to give it to an agent'
    );

    v.click('setup-show-token');
    await flush();
    t.deepEqual(
      [
        calls.filter((c) => c.startsWith('claim')),
        v.byTest('setup-shown-token')?.props.value,
        v.byTest('setup-token')?.props.value,
        v.byTest('setup-ask')?.props.disabled,
        !!v.byTest('setup-show-token'),
      ],
      [['claim 0'], TOKEN, TOKEN, false, false],
      'shown once (POST /api/setup/claim, no credentials), and the token field filled from it'
    );

    type(v, 'setup-company-name', 'Công ty TNHH Mẫu');
    type(v, 'setup-person', 'Demo Approver');
    // The end edited: the start follows.
    (v.byTest('setup-fy-end')!.props.onInput as (e: unknown) => void)({
      target: { value: '2027-03-31' },
    });
    await flush();
    t.deepEqual(
      [
        v.byTest('setup-fy-start')?.props.value,
        v.byTest('setup-fy-end')?.props.value,
        textOf(v.byTest('setup-date-format')!).trim(),
      ],
      ['2026-04-01', '2027-03-31', 'setup.dateFormatExample'],
      'the last day given, the first follows; the country’s date format shown'
    );

    submit(v);
    await flush();
    t.ok(
      !v.byTest('setup-confirm') &&
        textOf(v.root).includes('setup.issue.saved'),
      'not before the person says they saved the token'
    );
    (v.byTest('setup-saved')!.props.onChange as (e: unknown) => void)({
      target: { checked: true },
    });
    submit(v);
    await flush();
    t.ok(
      textOf(v.byTest('setup-confirm')!).includes('setup.confirm.what'),
      'then the confirmation (that this creates the company’s books)'
    );
    // r18 (#58; was: SetupCompany read as text).
    t.deepEqual(
      [
        v.byTest('setup-token')?.tag,
        v.byTest('setup-token')?.props.type,
        v.byTest('setup-confirm')?.props['data-dismissal'],
      ],
      ['input', 'password', 'explicit'],
      'the token typed as a password; the confirmation closes only by its buttons (explicit)'
    );
    t.deepEqual(stored, [], 'nothing stored before the company is created');

    v.click('setup-send');
    await flush();
    t.deepEqual(
      [
        created.map((c) => [
          c.token,
          c.body.fiscalYearStart,
          c.body.fiscalYearEnd,
        ]),
        signedIn,
        calls.filter((c) => c === 'finished' || c === 'signIn'),
        routes,
        cleared > 0,
      ],
      [
        [[TOKEN, '2026-04-01', '2027-03-31']],
        [[TOKEN, 'Demo Approver']],
        ['finished', 'signIn'],
        [{ name: 'home' }],
        true,
      ],
      'created with the shown token and the stated year; setup over, then signed in (the sign-in page’s session); Home; polling stopped'
    );
    t.notOk(
      routes.some((r) => JSON.stringify(r).includes(TOKEN)),
      'the token is in no route'
    );
    v.unmount();

    // The token already shown (/setup, another tab, a reload): said; the
    // person gives the one they saved.
    ticks.length = 0;
    routes.length = 0;
    claimAnswer = async () => {
      status.claim = { required: true, done: true };
      throw new ApiError(410, 'already_shown', 'already shown');
    };
    status.claim = { required: true, done: false };
    const w = mountSfc(file, {}, mocks);
    await flush();
    w.click('setup-show-token');
    await flush();
    t.deepEqual(
      [
        textOf(w.byTest('setup-claim-error') ?? w.root).includes(
          'setup.claim.shown'
        ),
        w.byTest('setup-token')?.props.value,
        w.byTest('setup-ask')?.props.disabled,
        textOf(w.root).includes('setup.tokenShownElsewhere'),
      ],
      [false, '', false, true],
      '410 already_shown: the claim card gives way, the token field asks for the saved one'
    );

    // Created elsewhere (another tab): the next poll leaves the page.
    status.setupNeeded = false;
    await ticks[0]();
    await flush();
    t.deepEqual(
      routes,
      [{ name: 'signin' }],
      'the poll sees the company created: setup is over, to sign in'
    );
    w.unmount();
  } finally {
    Object.assign(g, before);
    for (const [k, val] of Object.entries(before))
      if (val === undefined) delete g[k];
  }

  // The code, not its comments (which say where the session lives).
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  t.notOk(
    /sessionStorage|localStorage|location\.|query:|params:|indexedDB|document\.cookie/.test(
      code
    ),
    'the page writes the token to no storage, cookie or address'
  );
  t.ok(
    /if \(!companySetupPending\(\) && redirectToSetup\(ctx\)\)/.test(
      fs.readFileSync(path.join(root, 'server', 'routes', 'ui.ts'), 'utf8')
    ),
    '"/" serves the UI while the company is to be created (no redirect to /setup)'
  );
  t.end();
});

test('ui r19: the PDF frame is sandboxed, gets bytes only, and draws a canvas only (#36)', (t) => {
  const read = (...p: string[]) =>
    fs.readFileSync(path.join(root, ...p), 'utf8');
  // The code, not its comments (which name what is NOT used).
  const code = (src: string) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/^\s*\/\/.*$/gm, '');
  const frameJs = code(read('ui', 'pdf-frame', 'pdf-frame.js'));
  const everywhere = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? everywhere(path.join(dir, d.name))
          : /\.(vue|ts|js|html)$/.test(d.name)
          ? [fs.readFileSync(path.join(dir, d.name), 'utf8')]
          : []
      );
  const sources = [
    ...everywhere(path.join(root, 'ui', 'src')),
    ...everywhere(path.join(root, 'ui', 'pdf-frame')),
  ];
  // #58: the frame's own sandbox and page are checked mounted ("PdfFrame
  // sends a copy …": sandbox allow-scripts, pdf-frame/pdf-frame.html), and
  // no PDF in a blob frame on r26's mounted batch page. What stays read
  // here is code checking code: nothing in the UI grants the frame more,
  // and pdf.js's options in the frame's own script (not a Vue page).
  t.notOk(
    sources.some((s) =>
      /allow-same-origin|allow-popups|allow-top-navigation|allow-forms/.test(
        code(s)
      )
    ),
    'nothing in the UI grants the frame more than allow-scripts (an opaque origin)'
  );
  t.ok(
    /enableXfa: false/.test(frameJs) &&
      /isOffscreenCanvasSupported: false/.test(frameJs) &&
      /annotationMode: pdfjs\.AnnotationMode\.ENABLE,/.test(frameJs) &&
      !/enableScripting|AnnotationLayer|TextLayer|XfaLayer|ENABLE_FORMS|ENABLE_STORAGE|pdf\.sandbox|renderer|cMapUrl|standardFontDataUrl|wasmUrl|iccUrl|fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|document\.cookie|window\.open|location\s*=|\.href\s*=/.test(
        frameJs
      ),
    'pdf.js: canvas only (annotations drawn as pictures, no annotation, form, text or XFA layer), no scripting, no URLs it could fetch; the frame opens nothing'
  );
  t.ok(
    !sources.some((s) => /enableScripting/.test(code(s))),
    'enableScripting is used nowhere'
  );
  t.end();
});

test('ui r19: PdfFrame sends a copy of the bytes to its sandboxed frame only (#36)', async (t) => {
  const file = path.join(root, 'ui', 'src', 'components', 'PdfFrame.vue');
  const g = globalThis as Record<string, unknown>;
  const before = { window: g.window, document: g.document };
  const listeners: ((e: unknown) => void)[] = [];
  Object.assign(g, {
    window: {
      addEventListener: (_: string, fn: (e: unknown) => void) =>
        listeners.push(fn),
      removeEventListener: (_: string, fn: (e: unknown) => void) =>
        listeners.splice(listeners.indexOf(fn), 1),
      matchMedia: () => ({ matches: true }),
    },
    document: { documentElement: { getAttribute: () => null } },
  });
  try {
    const bytes = new Uint8Array(Buffer.from('%PDF-1.7 the page keeps these'));
    const errors: string[] = [];
    const v = mountSfc(
      file,
      { bytes, title: 'hoa-don.pdf', onError: (m: string) => errors.push(m) },
      {
        '../lib/session': {
          session: { lang: 'vi' },
          t: (k: string) => k,
        },
      }
    );
    const iframe = v.byTest('source-pdf')!;
    const posted: {
      msg: Record<string, unknown>;
      target: string;
      transfer: unknown[];
    }[] = [];
    const win = {
      postMessage: (
        msg: Record<string, unknown>,
        target: string,
        transfer: unknown[]
      ) => posted.push({ msg, target, transfer }),
    };
    // The renderer's node stands for the element; its window is ours.
    (iframe as unknown as { contentWindow: unknown }).contentWindow = win;
    const fire = (data: unknown, origin = 'null', source: unknown = win) =>
      listeners.forEach((fn) => fn({ data, origin, source }));
    t.deepEqual(
      [iframe.props.sandbox, iframe.props.src, iframe.props.referrerpolicy],
      ['allow-scripts', 'pdf-frame/pdf-frame.html', 'no-referrer'],
      'sandboxed, our own frame page, no referrer'
    );
    fire({ pacioliPdf: 1, type: 'ready' }, 'http://127.0.0.1:7430');
    fire({ pacioliPdf: 1, type: 'ready' }, 'null', {});
    t.equal(
      posted.length,
      0,
      'not to a frame that is not sandboxed (a real origin), nor to another window'
    );
    fire({ pacioliPdf: 1, type: 'ready' });
    fire({ pacioliPdf: 1, type: 'ready' });
    const sent = posted[0];
    t.deepEqual(
      [
        posted.length,
        sent?.target,
        sent?.msg.type,
        sent?.msg.lang,
        sent?.msg.theme,
        sent?.transfer.length === 1 && sent?.transfer[0] === sent?.msg.data,
        sent?.msg.data instanceof ArrayBuffer,
        sent?.msg.data !== bytes.buffer,
        Buffer.from(sent?.msg.data as ArrayBuffer).toString(),
        Buffer.from(bytes).toString(),
        Object.keys(sent?.msg ?? {}).sort(),
      ],
      [
        1,
        '*',
        'pdf',
        'vi',
        'dark',
        true,
        true,
        true,
        '%PDF-1.7 the page keeps these',
        '%PDF-1.7 the page keeps these',
        ['data', 'labels', 'lang', 'mode', 'theme', 'type'],
      ],
      'once: a transferred copy of the bytes (the page keeps its own for Save), the words, the theme and language, the mode; no URL, no token'
    );
    t.equal(sent?.msg.mode, 'view', 'the viewer’s mode: view');
    const PNG = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0];
    fire({
      pacioliPdf: 1,
      type: 'images',
      images: [{ png: new Uint8Array(PNG).buffer, width: 226, height: 400 }],
    });
    await new Promise((r) => setImmediate(r));
    t.equal(
      iframe.props['data-state'],
      'loading',
      'a viewer takes no page pictures (print mode only)'
    );
    fire({ pacioliPdf: 1, type: 'error', message: 'Invalid PDF structure.' });
    await new Promise((r) => setImmediate(r));
    t.deepEqual(
      [errors, iframe.props['data-state']],
      [['Invalid PDF structure.'], 'error'],
      'a PDF pdf.js cannot read: the viewer is told'
    );
    v.unmount();
    t.equal(listeners.length, 0, 'the listener goes with the frame');

    // r33 (#21): print mode, for the till receipt. The frame draws each
    // page as a PNG; only PNG bytes with a page size reach the page.
    const images: { png: Uint8Array; width: number }[][] = [];
    const printErrors: string[] = [];
    const pv = mountSfc(
      file,
      {
        bytes,
        title: 'receipt',
        mode: 'print',
        onImages: (x: { png: Uint8Array; width: number }[]) => images.push(x),
        onError: (m: string) => printErrors.push(m),
      },
      {
        '../lib/session': {
          session: { lang: 'en' },
          t: (k: string) => k,
        },
      }
    );
    const pframe = pv.byTest('print-pdf')!;
    t.ok(pframe, 'print mode: its own frame, out of sight (pdf-print-frame)');
    const pposted: Record<string, unknown>[] = [];
    const pwin = {
      postMessage: (msg: Record<string, unknown>) => pposted.push(msg),
    };
    (pframe as unknown as { contentWindow: unknown }).contentWindow = pwin;
    const pfire = (data: unknown) =>
      listeners.forEach((fn) => fn({ data, origin: 'null', source: pwin }));
    pfire({ pacioliPdf: 1, type: 'ready' });
    t.equal(pposted[0]?.mode, 'print', 'the frame is told: print');
    const png = new Uint8Array(PNG);
    pfire({
      pacioliPdf: 1,
      type: 'images',
      images: [
        { png: png.slice().buffer, width: 226.77, height: 500 },
        {
          png: new Uint8Array([60, 115, 118, 103, 0, 0, 0, 0, 0, 0]).buffer,
          width: 226,
          height: 500,
        },
        { png: png.slice().buffer, width: 0, height: 500 },
        { png: 'data:image/png;base64,AAAA', width: 226, height: 500 },
      ],
    });
    await new Promise((r) => setImmediate(r));
    t.deepEqual(
      images.map((x) => x.map((i) => [i.png.length, i.width])),
      [[[10, 226.77]]],
      'one picture taken: PNG bytes with a size; SVG bytes, a zero width and a URL dropped'
    );
    pfire({
      pacioliPdf: 1,
      type: 'images',
      images: [{ png: 'x', width: 1, height: 1 }],
    });
    await new Promise((r) => setImmediate(r));
    t.deepEqual(
      [images.length, printErrors.length, pframe.props['data-state']],
      [1, 1, 'error'],
      'nothing usable: an error, not an empty print'
    );
    pv.unmount();
  } finally {
    Object.assign(g, before);
    for (const [k, val] of Object.entries(before))
      if (val === undefined) delete g[k];
  }
  t.end();
});

test('ui r20: the fixed asset register and the schedules (#37 #38), without a server', async (t) => {
  // The words the UI keeps for the views' own values, against the models.
  const literals = (file: string, re: RegExp) => {
    const m = re.exec(fs.readFileSync(path.join(root, file), 'utf8'));
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
  };
  t.deepEqual(
    [...ASSET_STATUSES],
    literals(
      'models/fixedAssets/fixedAssets.ts',
      /export interface RegisterLine \{[\s\S]*?\bstatus:\s*([^;]+);/
    ),
    'the UI knows every status the register gives (models/fixedAssets RegisterLine.status), in its order'
  );
  t.deepEqual(
    [...ALLOCATION_KINDS],
    literals(
      'models/allocations/allocations.ts',
      /export type AllocationKind =\s*([^;]+);/
    ),
    'the UI knows every schedule kind (models/allocations AllocationKind)'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      [
        ...Object.values(ASSET_STATUS).map((s) => s.key),
        ...Object.values(ALLOCATION_KIND_KEY),
      ]
        .filter((k) => !TABLES[lang][k])
        .map((k) => `${lang}: ${k}`)
    ),
    [],
    'each status and kind has words in en, vi and pl'
  );
  t.deepEqual(
    [assetStatus('Disposed'), assetStatus('Written off')],
    [
      { label: 'assets.status.disposed', labelKey: true, variant: 'outline' },
      { label: 'Written off', labelKey: false, variant: 'outline' },
    ],
    'a status the UI does not know keeps the view’s own text'
  );

  // The register on 30 June of the r20 company (seed-r20a.py): 2141 has
  // 500,000 booked by hand, so it does not tie.
  const reg = {
    asOf: '2026-06-30',
    assets: [],
    totals: {
      cost: '50000000.00',
      accumulatedDepreciation: '30555557.00',
      netBookValue: '19444443.00',
    },
    ledger: {
      assetAccounts: [
        {
          account: '2111 - TSCĐ hữu hình',
          ledger: '50000000.00',
          register: '50000000.00',
        },
      ],
      accumulatedDepreciationAccounts: [
        {
          account: '2141 - Hao mòn TSCĐ hữu hình',
          ledger: '31055557.00',
          register: '30555557.00',
        },
      ],
      ties: false,
    },
  } as unknown as FixedAssetRegister;
  t.deepEqual(
    registerTie(reg).map((r) => [
      r.account.slice(0, 4),
      r.kindKey,
      r.difference,
      r.ties,
    ]),
    [
      ['2111', 'assets.tie.asset', '0.00', true],
      ['2141', 'assets.tie.accumulated', '500000.00', false],
    ],
    'the tie, account by account: ledger − register, exactly'
  );
  const al = {
    asOf: '2026-06-30',
    schedules: [],
    ledger: [
      {
        account: '242 - Chi phí trả trước',
        ledger: '7900000.00',
        remaining: '8000000.00',
      },
      {
        account: '3387 - Doanh thu chưa thực hiện',
        ledger: '18000000.00',
        remaining: '18000000.00',
      },
    ],
    ties: false,
  } as unknown as AllocationsView;
  t.deepEqual(
    scheduleTie(al).map((r) => [r.account.slice(0, 4), r.difference, r.ties]),
    [
      ['242 ', '-100000.00', false],
      ['3387', '0.00', true],
    ],
    'the schedules’ tie: ledger − remaining (242 is 100,000 short)'
  );
  const asset = (over: Partial<RegisterAsset>) =>
    ({
      status: 'In service',
      accumulatedDepreciation: '1000.00',
      scheduledToDate: '1000.00',
      ...over,
    } as RegisterAsset);
  t.deepEqual(
    [
      unpostedDepreciation(asset({ scheduledToDate: '1250.50' })),
      unpostedDepreciation(asset({})),
      unpostedDepreciation(
        asset({
          status: 'Disposed',
          accumulatedDepreciation: '0.00',
          scheduledToDate: '4322581.00',
        })
      ),
      unpostedAllocation({
        scheduledToDate: '6000000.00',
        posted: '4000000.00',
      } as AllocationSchedule),
      unpostedAllocation({
        scheduledToDate: '6000000.00',
        posted: '6000000.00',
      } as AllocationSchedule),
    ],
    ['250.50', null, null, '2000000.00', null],
    'not yet posted: what the schedule reached less what is posted; nothing for a disposed asset'
  );
  t.deepEqual(
    [
      lastMonth('2026-04', 12),
      lastMonth('2026-11', 3),
      lastMonth('2026-02', 1),
      lastMonth('x', 3),
    ],
    ['2027-03', '2027-01', '2026-02', ''],
    'a schedule’s last month'
  );
  // #58: the nav mounted (was: NavBar and router.ts read as text).
  const me20 = await navAt(['/month-end', '/assets', '/schedules']);
  t.deepEqual(
    [
      me20['/month-end'].top.includes('/month-end'),
      me20['/month-end'].row,
      me20['/month-end'].label,
      me20['/assets'].name,
      me20['/assets'].row,
      me20['/schedules'].name,
      me20['/schedules'].current,
    ],
    [
      true,
      ['/month-end', '/assets', '/schedules'],
      translate('en', 'nav.monthEnd'),
      'fixed-assets',
      ['/month-end', '/assets', '/schedules'],
      'schedules',
      ['/schedules'],
    ],
    'Month end is a group: closing, fixed assets, prepaid and deferred'
  );
  t.end();
});

test('ui r20: loyalty, pricing rules, coupons and leads (#13 #15 #16), without a server', async (t) => {
  const literals = (file: string, re: RegExp) => {
    const m = re.exec(fs.readFileSync(path.join(root, file), 'utf8'));
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
  };
  t.deepEqual(
    [...DISCOUNT_KINDS],
    literals(
      'agent-tools/tools/pricingRules.ts',
      /export const DISCOUNT_KINDS = \[([^\]]*)\]/
    ),
    'the UI knows every discount kind (agent-tools/tools/pricingRules.ts DISCOUNT_KINDS)'
  );
  const toolStatuses = literals(
    'agent-tools/tools/leads.ts',
    /export const LEAD_STATUSES = \[([^\]]*)\]/
  );
  t.deepEqual(
    [...LEAD_STATUSES],
    toolStatuses ? [...toolStatuses, 'Converted'] : null,
    'the UI knows every lead status (agent-tools/tools/leads.ts LEAD_STATUSES, and Converted)'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      [
        ...Object.values(DISCOUNT_KIND_KEY),
        ...LEAD_STATUSES.map((s) => leadStatusKey(s) as string),
      ]
        .filter((k) => !TABLES[lang][k])
        .map((k) => `${lang}: ${k}`)
    ),
    [],
    'each kind and status has words in en, vi and pl'
  );
  t.deepEqual(
    [leadStatusKey('Interested'), leadStatusKey('Lost')],
    ['lead.status.Interested', null],
    'a lead status the UI does not know keeps the view’s text'
  );

  // The r20 company's customer (seed-r20b.py): a Gold lot of 2,400 earned
  // 10 Jan expiring 9 Feb; 500 on 1 Nov; 200 redeemed on 20 Nov.
  const entries: LoyaltyEntry[] = [
    {
      invoice: 'SINV-1001',
      date: '2026-01-10',
      points: 2400,
      program: 'Sample Club',
      tier: 'Gold',
      expiryDate: '2026-02-09',
      invoiceTotal: '1200.00',
    },
    {
      invoice: 'SINV-1002',
      date: '2026-11-01',
      points: 500,
      program: 'Sample Club',
      tier: 'Member',
      expiryDate: '2026-12-01',
      invoiceTotal: '500.00',
    },
    {
      invoice: 'SINV-1003',
      date: '2026-11-20',
      points: -200,
      program: 'Sample Club',
      tier: null,
      expiryDate: '2026-12-20',
      invoiceTotal: '298.00',
    },
  ];
  t.deepEqual(
    [
      entries.map((e) => entryState(e, '2026-11-29')),
      entries.map((e) => entryState(e, '2026-01-31')),
      entryState(entries[0], '2026-02-09'),
      entryState(entries[0], '2026-02-08'),
    ],
    [
      ['expired', 'active', 'redeemed'],
      ['active', 'later', 'later'],
      'expired',
      'active',
    ],
    'each entry as at a date, as redemption counts it (a lot counts while its expiry is after the date; anything dated after it, a redemption too, is later)'
  );
  const c: CustomerLoyalty = {
    party: 'Sample Loyal Customer',
    program: 'Sample Club',
    points: 2700,
    asOf: '2026-11-29',
    redeemable: 300,
    entries,
  };
  t.deepEqual(
    [notRedeemable(c), pointsWorth(300, '0.01'), recordedAsOf(c)],
    [2400, '3.00', 2700],
    'recorded 2,700 as at 29 Nov, redeemable 300: 2,400 not redeemable; 300 points worth 3.00'
  );
  t.deepEqual(
    [
      validity(null, null, '2026-11-29'),
      validity('2026-12-01', null, '2026-11-29'),
      validity('2026-10-01', '2026-11-29', '2026-11-29'),
      validity('2026-03-01', '2026-05-31', '2026-11-29'),
      validity(null, '2026-11-30', '2026-11-29'),
    ],
    ['always', 'notYet', 'valid', 'ended', 'valid'],
    'a rule’s or coupon’s validity today (either end may be open; the last day counts)'
  );
  const coupon = (over: Partial<CouponCode>) =>
    ({ maximumUse: 3, used: 1, remaining: 2, ...over } as CouponCode);
  t.deepEqual(
    [
      usedUp(coupon({})),
      usedUp(coupon({ used: 3, remaining: 0 })),
      usedUp(coupon({ maximumUse: null, remaining: null })),
      hasAmount(null),
      hasAmount('0.00'),
      hasAmount('10.00'),
    ],
    [false, true, false, false, false, true],
    'used up only with a limit reached; an amount limit only when set'
  );
  // #58: the nav mounted (was: NavBar, router.ts and Contacts read as
  // text); the contact page's points link is checked on r30's mounted
  // contact page.
  const l20 = await navAt([
    '/pricing',
    '/leads/LEAD-0001',
    '/loyalty/customer/Demo%20Customer',
  ]);
  t.deepEqual(
    [
      ['/pricing', '/loyalty', '/contacts'].every((h) =>
        l20['/pricing'].row.includes(h)
      ),
      l20['/pricing'].label,
      l20['/leads/LEAD-0001'].name,
      l20['/leads/LEAD-0001'].current,
      l20['/loyalty/customer/Demo%20Customer'].path,
      l20['/loyalty/customer/Demo%20Customer'].name,
    ],
    [
      true,
      translate('en', 'nav.lists'),
      'lead',
      ['/contacts'],
      '/loyalty/customer/Demo%20Customer',
      'customer-loyalty',
    ],
    'Lists: pricing rules and loyalty; a lead’s page under Contacts; a customer’s points page'
  );
  t.end();
});

test('ui r21 add: a customer’s points as at a date (#16)', async (t) => {
  // seed-r20b.py: 2,400 earned 10 Jan (expires 9 Feb), 500 on 1 Nov, 200
  // redeemed 20 Nov. The view's figures for three dates (the core's).
  const entries: LoyaltyEntry[] = [
    {
      invoice: 'SINV-1001',
      date: '2026-01-10',
      points: 2400,
      program: 'Sample Club',
      tier: 'Gold',
      expiryDate: '2026-02-09',
      invoiceTotal: '1200.00',
    },
    {
      invoice: 'SINV-1002',
      date: '2026-11-01',
      points: 500,
      program: 'Sample Club',
      tier: 'Member',
      expiryDate: '2026-12-01',
      invoiceTotal: '500.00',
    },
    {
      invoice: 'SINV-1003',
      date: '2026-11-20',
      points: -200,
      program: 'Sample Club',
      tier: null,
      expiryDate: '2026-12-20',
      invoiceTotal: '298.00',
    },
  ];
  const at = (asOf: string, redeemable: number): CustomerLoyalty => ({
    party: 'Sample Loyal Customer',
    program: 'Sample Club',
    points: 2700,
    asOf,
    redeemable,
    entries,
  });
  t.deepEqual(
    [
      ['2026-02-01', 2400],
      ['2026-03-01', 0],
      ['2026-11-10', 300],
    ].map(([d, r]) => {
      const c = at(d as string, r as number);
      return [
        recordedAsOf(c),
        notRedeemable(c),
        entries.map((e) => entryState(e, c.asOf)),
      ];
    }),
    [
      [2400, 0, ['active', 'later', 'later']],
      [2400, 2400, ['expired', 'later', 'later']],
      [2900, 2600, ['expired', 'active', 'later']],
    ],
    'before the expiry: all 2,400 redeemable; after it: none; before the 20 Nov redemption: 2,900 recorded, 300 redeemable (200 held for it, 2,400 expired)'
  );
  // verifier-2's r30 shape: a redemption dated after the date.
  const v2: CustomerLoyalty = {
    party: 'V2 Member',
    program: 'V2 Club',
    points: 700,
    asOf: '2026-11-29',
    redeemable: 300,
    entries: [
      {
        invoice: 'A',
        date: '2026-10-20',
        points: 400,
        program: 'V2 Club',
        tier: 'Base',
        expiryDate: '2026-11-19',
        invoiceTotal: '400.00',
      },
      {
        invoice: 'B',
        date: '2026-11-10',
        points: 400,
        program: 'V2 Club',
        tier: 'Base',
        expiryDate: '2026-12-10',
        invoiceTotal: '400.00',
      },
      {
        invoice: 'C',
        date: '2026-11-25',
        points: 400,
        program: 'V2 Club',
        tier: 'Base',
        expiryDate: '2026-12-25',
        invoiceTotal: '400.00',
      },
      {
        invoice: 'D',
        date: '2026-11-27',
        points: -300,
        program: 'V2 Club',
        tier: null,
        expiryDate: null,
        invoiceTotal: '100.00',
      },
      {
        invoice: 'E',
        date: '2026-12-02',
        points: -200,
        program: 'V2 Club',
        tier: null,
        expiryDate: null,
        invoiceTotal: '100.00',
      },
    ],
  };
  t.deepEqual(
    [recordedAsOf(v2), notRedeemable(v2), v2.points],
    [900, 600, 700],
    'recorded as at 29 Nov 900 (the 2 Dec redemption is later), redeemable 300: 600 not (400 expired, 200 held for 2 Dec); the balance now 700 is said apart'
  );
  t.deepEqual(
    ['2026-11-20', '2026-11-28'].map((d) =>
      v2.entries.map((e) => entryState(e, d))
    ),
    [
      ['expired', 'active', 'later', 'later', 'later'],
      ['expired', 'active', 'active', 'redeemed', 'later'],
    ],
    'verifier-2 r31: a redemption dated after the date is "after the date", not "redeemed"'
  );
  // #58: the page mounted (was: CustomerLoyalty read as text), its view
  // answered here: the date from the address (none: today), kept in the
  // address; the view's refusal said at the field; the balance now only
  // when it differs from what is recorded as at the date.
  const asked21: (string | undefined)[] = [];
  let answer21: 'v2' | 'same' | 'refuse' = 'v2';
  const mocks21 = {
    'lib/useApi': {
      api: {
        ...api,
        view: async (
          tk: string,
          n: string,
          q?: Record<string, string | undefined>
        ) => {
          if (n.startsWith('customer-loyalty/')) {
            asked21.push(q?.asOf);
            if (answer21 === 'refuse')
              throw new ApiError(400, 'invalid_view', 'asOf: not a date', {
                field: 'asOf',
              });
            return {
              customerLoyalty:
                answer21 === 'v2' ? v2 : { ...v2, points: recordedAsOf(v2) },
            };
          }
          if (n === 'loyalty-programs')
            return { loyaltyPrograms: { loyaltyPrograms: [] } };
          return api.view(tk, n, q);
        },
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const at21 = '/loyalty/customer/Demo%20Customer';
  const lp = await mountApp(
    'CustomerLoyalty.vue',
    `${at21}?asOf=2026-11-29`,
    { party: 'Demo Customer' },
    mocks21
  );
  const submit21 = async (value: string) => {
    const input = lp.byTest('loyalty-as-of')[0];
    (input.props.onInput as (e: unknown) => void)({ target: { value } });
    await settle();
    (lp.byTest('loyalty-form')[0].props.onSubmit as (e: unknown) => void)({
      preventDefault() {},
    });
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const nowShown = lp.byTest('loyalty-balance-now').length;
  await submit21('2026-11-28');
  const kept = lp.route().query.asOf;
  await submit21('');
  const cleared = 'asOf' in lp.route().query;
  lp.unmount();
  answer21 = 'same';
  const same = await mountApp(
    'CustomerLoyalty.vue',
    at21,
    {
      party: 'Demo Customer',
    },
    mocks21
  );
  const sameShown = same.byTest('loyalty-balance-now').length;
  same.unmount();
  answer21 = 'refuse';
  const bad = await mountApp(
    'CustomerLoyalty.vue',
    `${at21}?asOf=29-11`,
    { party: 'Demo Customer' },
    mocks21
  );
  const refusal = bad
    .byTest('field-error')
    .map((n) => [n.props['data-field'], n.props.title, textOf(n).trim()]);
  bad.unmount();
  t.deepEqual(
    [asked21, nowShown, kept, cleared, sameShown, refusal],
    [
      ['2026-11-29', '2026-11-28', undefined, undefined, '29-11'],
      1,
      '2026-11-28',
      false,
      0,
      [['asOf', 'asOf: not a date', translate('en', 'loyalty.badDate')]],
    ],
    'the date from the address (none: today), kept in the address; the view’s refusal said at the field (its own words as the title); the balance now only when it differs'
  );
  t.end();
});

test('ui r22: stock (#18) pages and stock documents, without a server', async (t) => {
  // The words the UI keeps for the views' own values, against the models.
  const src = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const enumValues = [
    ...(
      /export enum MovementTypeEnum \{([^}]*)\}/.exec(
        src('models/inventory/types.ts')
      )?.[1] ?? ''
    ).matchAll(/'(\w+)' = '\w+'/g),
  ].map((m) => m[1]);
  const valuation = (
    JSON.parse(src('schemas/app/inventory/InventorySettings.json')) as {
      fields: { fieldname: string; options?: { value: string }[] }[];
    }
  ).fields
    .find((f) => f.fieldname === 'valuationMethod')
    ?.options?.map((o) => o.value);
  t.deepEqual(
    [[...MOVEMENT_TYPES], [...VALUATION_METHODS]],
    [enumValues, valuation],
    'the UI knows every movement type (MovementTypeEnum) and valuation method (InventorySettings), in order'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      [
        ...MOVEMENT_TYPES.map((m) => movementTypeKey(m) as string),
        ...VALUATION_METHODS.map((m) => valuationKey(m) as string),
      ]
        .filter((k) => !TABLES[lang][k])
        .map((k) => `${lang}: ${k}`)
    ),
    [],
    'each has words in en, vi and pl; an unknown one keeps the view’s text'
  );
  t.deepEqual(
    [movementTypeKey('Repack'), valuationKey('LIFO')],
    [null, null],
    'unknown: no key'
  );

  // The pending shipment's approval snapshot (seed-r22.py, APR-0007): its
  // lines carry a reference price of 0.00; its cost is what it posts.
  const shipment = {
    schemaName: 'Shipment',
    name: 'SHPM-1002',
    party: 'Khách Hàng Lẻ (mẫu)',
    date: '2026-05-20',
    backReference: null,
    isReturn: false,
    returnAgainst: null,
    items: [
      {
        item: 'Gạo ST25 (mẫu)',
        location: 'Kho Chính (mẫu)',
        quantity: '10',
        rate: '0.00',
        amount: '0.00',
        batch: null,
        serialNumber: null,
      },
    ],
    grandTotal: '0.00',
    posting: [
      { account: '1561 - Giá mua hàng hóa', debit: '0', credit: '250000' },
      { account: '632 - Giá vốn hàng bán', debit: '250000', credit: '0' },
    ],
  };
  const v = documentView(shipment as unknown as Snapshot, 'VND');
  t.deepEqual(
    [
      v.fields,
      v.items.length,
      v.stock.map((l) => [l.item, l.location, l.quantity, l.rate]),
      v.lines.map((l) => [l.account.slice(0, 4), l.debit, l.credit]),
      v.balanced,
      v.partial,
    ],
    [
      [
        ['field.date', '2026-05-20'],
        ['field.party', 'Khách Hàng Lẻ (mẫu)'],
      ],
      0,
      [['Gạo ST25 (mẫu)', 'Kho Chính (mẫu)', '10', '0.00']],
      [
        ['1561', '0', '250000'],
        ['632 ', '250000', '0'],
      ],
      true,
      null,
    ],
    'a shipment on its approval: its party, its stock lines (not the invoice table), and what it posts from the signed posting'
  );
  // A posted issue as the document view gives it (SMOV-1002).
  const issue = {
    schemaName: 'StockMovement',
    name: 'SMOV-1002',
    status: 'Posted',
    submitted: true,
    date: '2026-04-15',
    movementType: 'MaterialIssue',
    items: [
      {
        item: 'Nước mắm (mẫu)',
        fromLocation: 'Kho Chính (mẫu)',
        toLocation: null,
        account: null,
        quantity: 5,
        unit: 'Unit',
        rate: '0.00',
        amount: '0.00',
      },
    ],
    total: '0.00',
    posting: [
      {
        account: '1381 - Tài sản thiếu chờ xử lý',
        debit: '200000',
        credit: '0',
      },
      { account: '1561 - Giá mua hàng hóa', debit: '0', credit: '200000' },
    ],
    stockLedgerEntries: [
      {
        date: '2026-04-15',
        item: 'Nước mắm (mẫu)',
        location: 'Kho Chính (mẫu)',
        quantity: -5,
        value: '-200000.00',
      },
    ],
  };
  const vi = documentView(issue as unknown as Snapshot, 'VND');
  t.deepEqual(
    [
      vi.fields.find(([k]) => k === 'field.movementType'),
      vi.stock.map((l) => [l.fromLocation, l.toLocation, l.quantity, l.unit]),
      vi.lines.map((l) => l.account.slice(0, 4)),
      vi.stockEntries.length,
    ],
    [
      ['field.movementType', 'MaterialIssue'],
      [['Kho Chính (mẫu)', null, '5', 'Unit']],
      ['1381', '1561'],
      1,
    ],
    'a movement: its type, its places and unit, what it posts, and (document view) its stock entries'
  );
  const transfer = {
    ...issue,
    movementType: 'MaterialTransfer',
    posting: [],
    stockLedgerEntries: [],
  };
  const old = { ...shipment, posting: undefined };
  t.deepEqual(
    [
      documentView(transfer as unknown as Snapshot, 'VND').lines.length,
      documentView(old as unknown as Snapshot, 'VND').partial,
      [
        stockPostedTotal(shipment),
        stockPostedTotal(transfer),
        stockPostedTotal(old),
      ],
      [
        documentSummary(shipment as unknown as Snapshot, 'VND').total,
        documentSummary(transfer as unknown as Snapshot, 'VND').tag,
        documentSummary(transfer as unknown as Snapshot, 'VND').what,
      ],
    ],
    [
      0,
      'partial.stockNoPosting',
      ['250000.00', null, null],
      ['250000.00', null, 'Nước mắm (mẫu)'],
    ],
    'a transfer posts nothing; a snapshot without posting says so; a batch line shows the cost a shipment posts (not its 0.00 reference price), a movement its item (r24: its type is in its name, no tag)'
  );
  t.deepEqual(
    [
      viewFieldIssues(
        new ApiError(400, 'VALIDATION_ERROR', 'x', {
          field: 'item',
          issues: [{ field: 'item', message: 'Item "Nope" does not exist' }],
        })
      ),
      viewFieldIssues(new ApiError(500, 'EXECUTION_ERROR', 'x')),
      viewFieldIssues(new Error('x')),
    ],
    [{ item: 'Item "Nope" does not exist' }, null, null],
    'a view’s refusal by field is said at the field; anything else is the page’s error'
  );
  // #58: the nav mounted (was: NavBar and router.ts read as text).
  const s22 = await navAt(['/stock/balance', '/stock/ledger', '/stock/tie']);
  t.deepEqual(
    [
      s22['/stock/balance'].top.includes('/stock/balance'),
      s22['/stock/balance'].row.slice(0, 3),
      s22['/stock/balance'].label,
      ['/stock/balance', '/stock/ledger', '/stock/tie'].map((r) => s22[r].name),
    ],
    [
      true,
      ['/stock/balance', '/stock/ledger', '/stock/tie'],
      translate('en', 'nav.stock'),
      ['stock-balance', 'stock-ledger', 'stock-tie'],
    ],
    'a Stock group: balance, ledger, tie'
  );
  t.end();
});

test('ui r18: the source viewer’s Save, clicked', (t) => {
  const file = path.join(root, 'ui', 'src', 'components', 'SourceViewer.vue');
  const saved: { bytes: Uint8Array; name: string; type: string }[] = [];
  // Dialog shows its slots (no focus handling without a document); the
  // download is recorded instead of saved.
  const DialogStub = {
    default: {
      props: ['open'],
      setup(
        _: unknown,
        { slots }: { slots: Record<string, (() => unknown) | undefined> }
      ) {
        return () =>
          h('div', { 'data-test': 'dialog' }, [
            slots.title?.(),
            slots.default?.(),
            slots.footer?.(),
          ] as never);
      },
    },
  };
  const mocks = {
    './ui/Dialog.vue': DialogStub,
    // r19: the PDF frame itself is tested on its own (no window here).
    './PdfFrame.vue': {
      default: { render: () => h('iframe', { 'data-test': 'source-pdf' }) },
    },
    '../lib/download': {
      downloadBytes: (bytes: Uint8Array, name: string, type: string) =>
        saved.push({ bytes, name, type }),
    },
  };
  const pdf = new Uint8Array(Buffer.from('%PDF-1.7 shown bytes'));
  const shown = {
    fileName: 'hoa-don.pdf',
    mediaType: 'application/pdf',
    bytes: pdf.length,
    sha256: 'a'.repeat(64),
  };
  const v = mountSfc(
    file,
    {
      file: shown,
      kind: 'pdf',
      url: 'blob:x',
      bytes: pdf,
      labels: { save: 'Save', close: 'Close', unreadable: 'Unreadable' },
    },
    mocks
  );
  t.ok(
    v.byTest('source-pdf') &&
      textOf(v.byTest('source-save-shown')!).includes('Save'),
    'the PDF frame and Save are there'
  );
  v.click('source-save-shown');
  t.deepEqual(
    saved.map((s) => [Buffer.from(s.bytes).toString(), s.name, s.type]),
    [['%PDF-1.7 shown bytes', 'hoa-don.pdf', 'application/pdf']],
    'Save hands the bytes shown to the download, under the file’s name and type'
  );
  v.unmount();
  const empty = mountSfc(
    file,
    {
      file: shown,
      kind: 'pdf',
      url: 'blob:x',
      bytes: null,
      labels: { save: 'Save', close: 'Close', unreadable: 'Unreadable' },
    },
    mocks
  );
  empty.click('source-save-shown');
  t.equal(
    saved.length,
    1,
    'with no bytes kept, Save saves nothing (no second request either)'
  );
  empty.unmount();
  t.notOk(
    /\bfetch\(/.test(fs.readFileSync(file, 'utf8')) ||
      /\bfetch\(/.test(
        fs.readFileSync(
          path.join(root, 'ui', 'src', 'components', 'SourceFiles.vue'),
          'utf8'
        )
      ),
    'neither the viewer nor the list reads a blob URL back'
  );
  t.end();
});

test('ui r17: the tie alert renders; source files, without a server', async (t) => {
  // The tie alert, rendered from the component itself (server-side).
  const b01 = {
    form: { id: 'VN-B01a-DNN' },
    columns: [{ key: 'current' }],
    lines: [
      { code: '200', amounts: { current: '85000000.00' } },
      { code: '500', amounts: { current: '565000000.00' } },
    ],
    // r18: the engine's own check, which now drives the alert.
    checks: [
      {
        id: 'assets-equal-sources',
        label: 'x',
        lines: ['200', '500'],
        ties: false,
        difference: '-480000000.00',
        byColumn: [
          { column: 'current', ties: false, difference: '-480000000.00' },
        ],
      },
    ],
  } as unknown as StatutoryForm;
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  const lines = tieLines(formTieProblems(b01), {
    t: en,
    amt: (v) => v,
    columnLabel: () => 'End of year (2026-12-31)',
  });
  const file = path.join(root, 'ui', 'src', 'components', 'FormTieAlert.vue');
  const html = await renderSfc(file, {
    title: en('forms.tie.title'),
    lines,
    linkText: en('forms.tie.seeLeftOut', { count: 1 }),
  });
  t.ok(
    /data-test="form-tie"/.test(html) &&
      html.includes(
        'line 200 is 85000000.00 and line 500 is 565000000.00, a difference of -480000000.00'
      ) &&
      html.includes('This form does not tie') &&
      /data-test="form-tie-left-out"/.test(html),
    'the alert renders, with both lines and the difference, and the way to the figures left out'
  );
  const none = await renderSfc(file, { title: 'x', lines: [], linkText: 'y' });
  t.notOk(/form-tie/.test(none), 'nothing to say: nothing rendered');
  // The page, mounted (#58; was: StatutoryForms read as text): a form whose
  // check doesn't tie shows the alert with the form's own tie lines; one
  // that ties shows none.
  const same17 = (x: string) => ({ local: x, en: x });
  const b01Page = (ties: boolean, status = 'final') => ({
    form: {
      id: 'VN-B01a-DNN',
      country: 'Vietnam',
      name: same17('B01a-DNN'),
      basis: 'TT133',
      kind: 'balance',
      status,
      statusNote: status === 'preview' ? 'Mapping not reviewed yet' : null,
    },
    currency: 'VND',
    columns: [
      {
        key: 'current',
        label: same17('End of year'),
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      },
    ],
    lines: ['200', '500'].map((code) => ({
      code,
      label: same17(`Line ${code}`),
      level: 1,
      note: null,
      source: { kind: 'none', reason: 'x' },
      amounts: {
        current:
          code === '200'
            ? '85000000.00'
            : ties
            ? '85000000.00'
            : '565000000.00',
      },
      trace: [],
    })),
    checks: [
      {
        id: 'assets-equal-sources',
        label: 'x',
        lines: ['200', '500'],
        ties,
        difference: ties ? '0.00' : '-480000000.00',
        byColumn: [
          {
            column: 'current',
            ties,
            difference: ties ? '0.00' : '-480000000.00',
          },
        ],
      },
    ],
    coverage: { unmapped: [], overlapping: [], oneSided: [] },
    leftOut: ties
      ? []
      : [
          {
            account: '3388 Sample',
            column: 'current',
            balance: '480000000.00',
          },
        ],
    warnings: [],
  });
  const tieShown: [number, string][] = [];
  let tieFirst: [boolean, boolean, boolean] = [false, false, false];
  // r15 (#58; was: StatutoryForms read as text): a preview form says so in
  // a banner, with its note; a final one has none.
  const previewShown: string[] = [];
  for (const [ties, status] of [
    [false, 'final'],
    [true, 'final'],
    [true, 'preview'],
  ] as const) {
    const fp = await mountApp(
      'StatutoryForms.vue',
      '/forms?form=VN-B01a-DNN&from=2026-01-01&to=2026-12-31',
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n === 'statutory-form'
                ? Promise.resolve({ statutoryForm: b01Page(ties, status) })
                : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    if (!ties) {
      const order17 = allNodes(fp.root);
      const tie = fp.byTest('form-tie')[0];
      const header = order17.find((n) => n.tag === 'header');
      const leftOut = fp.where('id', 'form-left-out')[0];
      tieFirst = [
        Boolean(tie && header) &&
          order17.indexOf(tie) < order17.indexOf(header!),
        fp.byTest('form-tie-left-out').length === 1,
        Boolean(leftOut) && textOf(leftOut).includes('3388 Sample'),
      ];
    }
    previewShown.push(
      fp
        .byTest('form-preview')
        .map((n) => textOf(n).replace(/\s+/g, ' ').trim())
        .join('|')
    );
    if (status === 'preview') {
      fp.unmount();
      continue;
    }
    tieShown.push([
      fp.byTest('form-tie').length,
      fp
        .byTest('form-tie')
        .map((n) => textOf(n).replace(/\s+/g, ' '))
        .join(''),
    ]);
    fp.unmount();
  }
  t.deepEqual(
    [
      tieShown[0][0],
      tieShown[0][1].includes('line 200') &&
        tieShown[0][1].includes('line 500') &&
        tieShown[0][1].includes(en('forms.tie.title')),
      tieShown[1][0],
    ],
    [1, true, 0],
    'the forms page: a form that does not tie shows the alert with its tie lines; one that ties, none'
  );
  t.deepEqual(
    tieFirst,
    [true, true, true],
    'a form that does not tie says so first, before the form, with a way to the figures left out (#form-left-out)'
  );
  t.deepEqual(
    [
      previewShown[0],
      previewShown[1],
      previewShown[2].includes(en('forms.preview')) &&
        previewShown[2].includes('Mapping not reviewed yet'),
    ],
    ['', '', true],
    `a preview form says so in a banner, with its note ("${previewShown[2]}"); a final one has none`
  );

  // Source files: what can be shown, and how.
  const bytes = (s: string, ...more: number[]) =>
    new Uint8Array([...Buffer.from(s, 'latin1'), ...more]);
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0,
  ]);
  const webp = bytes('RIFF\u0000\u0000\u0000\u0000WEBP');
  t.deepEqual(
    [
      sniff(bytes('%PDF-1.7')),
      sniff(png),
      sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
      sniff(webp),
      sniff(bytes('<html>')),
    ],
    ['pdf', 'png', 'jpeg', 'webp', null],
    'the first bytes'
  );
  t.deepEqual(
    [
      showAs('application/pdf', bytes('%PDF-1.4')),
      showAs('image/png', png),
      showAs('application/pdf', bytes('<html><script>')),
      showAs('image/png', bytes('%PDF-1.4')),
      showAs('text/xml', bytes('<?xml')),
      showAs('image/svg+xml', bytes('<svg')),
    ],
    ['pdf', 'image', 'download', 'download', 'download', 'download'],
    'shown in place only when the stated type and the bytes agree (a PDF, an image); everything else is saved'
  );
  t.deepEqual(
    [
      'application/pdf',
      'image/jpeg',
      'text/csv',
      'application/vnd.ms-excel',
    ].map(viewable),
    [true, true, false, false],
    '"View" for PDF and images, "Save" for the rest'
  );
  const apiErr = (status: number, code: string, details?: unknown) =>
    Object.assign(new Error('x'), {
      status,
      code,
      details,
    }) as unknown as ApiError;
  t.deepEqual(
    [
      fileChanged(apiErr(409, 'CONFLICT', { sourceCode: 'FILE_CHANGED' })),
      fileChanged(apiErr(409, 'FILE_CHANGED')),
      fileChanged(apiErr(409, 'CONFLICT', { sourceCode: 'OTHER' })),
      fileChanged(apiErr(404, 'NOT_FOUND')),
    ],
    [true, true, false, false],
    '409 FILE_CHANGED (as a source code, or a code) is a warning'
  );
  t.deepEqual(
    [sizeParts(512), sizeParts(12_600), sizeParts(3_250_000)],
    [
      { value: '512', unit: 'sources.size.b' },
      { value: '12.3', unit: 'sources.size.kb' },
      { value: '3.1', unit: 'sources.size.mb' },
    ],
    'sizes'
  );
  const f = {
    fileName: 'hoa-don.pdf',
    mediaType: 'application/pdf',
    bytes: 9,
    sha256: 'a'.repeat(64),
  };
  const hist: SourceHistory[] = [
    {
      auditRecord: '1',
      tool: 'attach_source',
      kind: 'SourceAttached',
      before: null,
      after: { ...f, sha256: 'b'.repeat(64) },
      note: 'first version',
    },
    {
      auditRecord: '2',
      tool: 'attach_source',
      kind: 'SourceAttached',
      before: null,
      after: f,
      note: 'attach_source by agent-1: the supplier PDF',
    },
    {
      auditRecord: '3',
      tool: 'detach_source',
      kind: 'SourceRemoved',
      before: { fileName: 'old.csv' },
      after: null,
      note: null,
    },
  ];
  t.equal(
    attachedBy(f, hist)?.note,
    'attach_source by agent-1: the supplier PDF',
    'who attached this very file (same name and hash)'
  );
  t.equal(
    attachedBy({ ...f, fileName: 'other.pdf' }, hist),
    null,
    'no record for another file'
  );
  t.deepEqual(
    [
      signedSources({ items: [], sourceFiles: [f] }),
      signedSources({ action: 'cancel', document: { sourceFiles: [f] } }),
      signedSources({ items: [] }),
      signedSources(null),
    ],
    [[f], [f], null, null],
    'the files an approval signed (content shape 4), or none'
  );
  t.deepEqual(
    [
      sameFiles([f], [{ ...f }]),
      sameFiles([f], [{ ...f, sha256: 'c'.repeat(64) }]),
      sameFiles([f], []),
    ],
    [true, false, false],
    'the same files: name and hash'
  );
  t.deepEqual(
    [
      dispositionName(
        `inline; filename="hoa-don.pdf"; filename*=UTF-8''h%C3%B3a-%C4%91%C6%A1n.pdf`
      ),
      dispositionName('attachment; filename="sheet.xlsx"'),
      dispositionName(null),
    ],
    ['hóa-đơn.pdf', 'sheet.xlsx', null],
    'the file name from Content-Disposition, UTF-8 first'
  );

  // The bytes are fetched with the token in the header, never in the URL.
  const seen: { url: string; auth: string | null }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: new Headers(init?.headers).get('authorization') });
    if (url.endsWith('b'.repeat(64)))
      return new Response(
        JSON.stringify({
          success: false,
          code: 'CONFLICT',
          error: 'changed',
          details: { sourceCode: 'FILE_CHANGED' },
        }),
        { status: 409 }
      );
    return new Response(Buffer.from('%PDF-1.7 x'), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `inline; filename*=UTF-8''h%C3%B3a.pdf`,
      },
    });
  }) as unknown as typeof fetch;
  const client = createApi('', fake);
  const got = await client.sourceFile('secret-token-0123', 'a'.repeat(64));
  const refused = await client
    .sourceFile('secret-token-0123', 'b'.repeat(64))
    .catch((e: ApiError) => e);
  t.deepEqual(
    [
      Buffer.from(got.bytes).toString(),
      got.mediaType,
      got.fileName,
      seen.every(
        (s) =>
          s.auth === 'Bearer secret-token-0123' &&
          !s.url.includes('secret-token')
      ),
      seen[0].url,
      (refused as ApiError).status,
      fileChanged(refused as ApiError),
    ],
    [
      '%PDF-1.7 x',
      'application/pdf',
      'hóa.pdf',
      true,
      `api/view/source-file/${'a'.repeat(64)}`,
      409,
      true,
    ],
    'source-file: the token in the Authorization header only; FILE_CHANGED comes back as a 409'
  );

  // #58: the wiring (the bytes fetched with the token, no file URL on the
  // page, Save without a second fetch, the lists on the batch and document
  // pages) is checked on the mounted pages, on the server ("ui r26 (#36)").
  t.end();
});

test('ui r16: printing, the signed entered unit and a form that does not tie, without a server', (t) => {
  // #51: the unit as entered, from a shape-3 snapshot.
  t.deepEqual(
    [
      rateInUnit('7500.00', '24'),
      rateInUnit('8.33333333333', '12'),
      rateInUnit('1.50', '2.5'),
      rateInUnit('-2.00', '3'),
    ],
    ['180000.00', '100.00', '3.75', '-6.00'],
    'the rate per entered unit: the signed stock rate × the factor, exactly, to 6 places'
  );
  const box = {
    item: 'Water',
    quantity: '48',
    rate: '7500.00',
    amount: '360000.00',
    transferUnit: 'Box',
    transferQuantity: '2',
    unitConversionFactor: '24',
  };
  const plain = {
    ...box,
    item: 'Paper',
    quantity: '3',
    rate: '75000.00',
    transferUnit: 'Unit',
    transferQuantity: '3',
    unitConversionFactor: '1',
  };
  const ream = { ...plain, item: 'Ream paper', transferUnit: 'Ream' };
  t.deepEqual(
    signedEnteredUnits([box, plain, ream], ['Unit', null, 'Sheet']),
    [
      {
        unit: 'Box',
        quantity: 2,
        rate: '180000.00',
        conversionFactor: 24,
        stockUnit: 'Unit',
        signed: true,
      },
      null,
      {
        unit: 'Ream',
        quantity: 3,
        rate: '75000.00',
        conversionFactor: 1,
        stockUnit: 'Sheet',
        signed: true,
      },
    ],
    'a line in boxes, signed; a line in its stock unit, none; factor 1 in another unit, shown'
  );
  t.deepEqual(
    [isSignedShape(box), isSignedShape({ item: 'Water', quantity: '48' })],
    [true, false],
    'shape 3 carries transferUnit; an older snapshot does not'
  );
  // The live fallback for an older approval: the core's `current`, or the hash.
  const old = {
    item: 'Water',
    quantity: '48',
    rate: '7500.00',
    amount: '360000.00',
  };
  const live = {
    contentHash: 'full-shape-hash',
    cancelled: false,
    items: [
      {
        ...old,
        quantity: 48,
        stockUnit: 'Unit',
        inUnit: {
          unit: 'Box',
          quantity: 2,
          rate: '180000.00',
          conversionFactor: 24,
        },
      },
    ],
  };
  const approval = {
    contentHash: 'shape-2-hash',
    status: 'pending',
    effectiveStatus: 'pending',
  };
  t.deepEqual(
    [
      enteredUnits({
        approval: { ...approval, current: true },
        snapshotItems: [old],
        live,
      })[0]?.unit,
      enteredUnits({
        approval: { ...approval, current: false },
        snapshotItems: [old],
        live,
      })[0],
      enteredUnits({ approval, snapshotItems: [old], live })[0],
      enteredUnits({ approval, snapshotItems: [old], live })[0]?.signed,
    ],
    ['Box', null, null, undefined],
    'an older approval: shown (unsigned) when the core says current although the hashes differ; not when it is not'
  );

  // #6 printing.
  t.deepEqual(
    [
      canPrint('SalesInvoice', 'posted'),
      canPrint('PurchaseInvoice', 'draft'),
      canPrint('Payment', 'posted'),
      canPrint('SalesInvoice', 'cancelled'),
      canPrint('JournalEntry', 'posted'),
    ],
    [true, true, true, false, false],
    'Print on posted and draft invoices and payments; not cancelled ones or journal entries'
  );
  const pdf = pdfBytes(Buffer.from('%PDF-1.7 x').toString('base64'));
  t.deepEqual(
    [
      isPdf(pdf),
      pdf.length,
      isPdf(pdfBytes(Buffer.from('<html>').toString('base64'))),
    ],
    [true, 10, false],
    'the PDF from base64, checked by its header'
  );
  const font = (code: string, details: Record<string, unknown>) =>
    fontMissing(
      Object.assign(new Error('x'), {
        code,
        details,
        status: 400,
      }) as unknown as ApiError
    );
  t.deepEqual(
    [
      font('VALIDATION_ERROR', {
        printCode: 'FONT_MISSING',
        characters: ['テ', 'ス'],
        suggestedFont: 'NotoSansJP-Regular.ttf',
        fontDir: '/data/fonts',
      }),
      font('FONT_MISSING', {}),
      font('VALIDATION_ERROR', { field: 'party' }),
    ],
    [
      {
        characters: 'テ ス',
        font: 'NotoSansJP-Regular.ttf',
        folder: '/data/fonts',
      },
      { characters: '', font: '', folder: '' },
      null,
    ],
    'FONT_MISSING (as a print code or a code): the characters, the font and the folder'
  );

  // A form whose own check does not tie (r18: the engine's checks decide;
  // the page has no rule of its own).
  const b01 = (a200: string, a500: string, checks?: unknown) =>
    ({
      form: { id: 'VN-B01a-DNN' },
      columns: [{ key: 'current' }, { key: 'opening' }],
      lines: [
        { code: '200', amounts: { current: a200, opening: '0.00' } },
        { code: '500', amounts: { current: a500, opening: '0.00' } },
      ],
      ...(checks === undefined ? {} : { checks }),
    } as unknown as StatutoryForm);
  const check = (current: string, opening = '0.00') => [
    {
      id: 'assets-equal-sources',
      label: 'x',
      lines: ['200', '500'],
      ties: current === '0.00' && opening === '0.00',
      difference: current,
      byColumn: [
        { column: 'current', ties: current === '0.00', difference: current },
        { column: 'opening', ties: opening === '0.00', difference: opening },
      ],
    },
  ];
  t.deepEqual(
    formTieProblems(b01('85000000.00', '565000000.00', check('-480000000.00'))),
    [
      {
        column: 'current',
        left: { code: '200', amount: '85000000.00' },
        right: { code: '500', amount: '565000000.00' },
        difference: '-480000000.00',
      },
    ],
    'B01a: the engine says 200 ≠ 500 in a column: that column, both lines and its difference'
  );
  t.deepEqual(
    formTieProblems(
      b01('85000000.00', '565000000.00', check('-480000000.00', '-3.00'))
    ).map((p) => [p.column, p.difference]),
    [
      ['current', '-480000000.00'],
      ['opening', '-3.00'],
    ],
    'each column that does not tie, by byColumn, with its own difference'
  );
  t.deepEqual(
    [
      formTieProblems(b01('10.00', '10.00', check('0.00'))),
      formTieProblems(b01('85000000.00', '565000000.00', [])),
      formTieProblems(b01('85000000.00', '565000000.00')),
    ],
    [[], [], []],
    'ties; a form with no checks; an engine without checks: the page has no rule of its own (FORM_TIES dropped)'
  );
  t.notOk(
    /FORM_TIES/.test(
      fs.readFileSync(path.join(root, 'ui', 'src', 'lib', 'reports.ts'), 'utf8')
    ),
    'no tie rule kept in the UI'
  );

  // #58: Print on the document page is checked mounted (a draft invoice in
  // r14, a journal entry in r26), and the tie alert first with its way to
  // the figures left out on the mounted forms page (r17).
  t.end();
});

test('ui r16/r14 (#58): useEntered by what it returns: a signed snapshot first; else the live draft, only while the snapshot still describes it', async (t) => {
  // #58: was useEntered.ts read as text (r16, r14). fetchEntered reads the
  // live document through the page's API: called here while a page is
  // mounted, so it gets this answer (the document as the view gives it).
  const liveDoc = {
    contentHash: 'h-live',
    cancelled: false,
    items: [
      {
        item: 'Tea',
        quantity: 24,
        rate: '1.25',
        amount: '30.00',
        stockUnit: 'Unit',
        inUnit: { unit: 'Crate', quantity: 1, rate: '30.00', factor: 24 },
      },
    ],
  };
  const host = await mountApp(
    'Overdue.vue',
    '/overdue',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: async (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) =>
            n.startsWith('document/')
              ? { document: liveDoc }
              : api.view(tk, n, q),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    const { fetchEntered } = await import('../src/lib/useEntered');
    const base = {
      schemaName: 'SalesInvoice',
      name: 'SINV-X',
      status: 'pending',
    };
    const signed = await fetchEntered({
      ...base,
      contentHash: 'h-snap',
      snapshot: {
        items: [
          {
            item: 'Tea',
            transferUnit: 'Box',
            transferQuantity: 2,
            unitConversionFactor: 12,
            rate: '1.25',
          },
        ],
      },
    });
    const older = {
      items: [{ item: 'Tea', quantity: 24, rate: '1.25', amount: '30.00' }],
    };
    const current = await fetchEntered({
      ...base,
      contentHash: 'h-old',
      current: true,
      snapshot: older,
    });
    const stale = await fetchEntered({
      ...base,
      contentHash: 'h-old',
      current: false,
      snapshot: older,
    });
    t.deepEqual(
      [
        signed?.map((e) => e && [e.unit, e.signed, e.stockUnit]),
        current?.map((e) => e && [e.unit, Boolean(e.signed), e.stockUnit]),
        stale,
      ],
      [[['Box', true, 'Unit']], [['Crate', false, 'Unit']], null],
      'a shape-3 snapshot: its own unit, signed (the live Crate ignored); an older one still describing the draft: the live unit, not signed; no longer describing it: nothing'
    );
  } finally {
    host.unmount();
  }
  t.end();
});

test('ui r15: cash flow, equity, statutory forms, tax templates and contacts, without a server', async (t) => {
  const pa = (a: string[], total: string, c?: [string[], string]) => ({
    amounts: a,
    total,
    ...(c ? { comparative: { amounts: c[0], total: c[1] } } : {}),
  });
  const cf = {
    periods: [
      {
        label: '2026-01..2026-12',
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      },
    ],
    comparative: {
      compare: 'previousYear',
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      periods: [
        {
          label: '2025-01..2025-12',
          fromDate: '2025-01-01',
          toDate: '2025-12-31',
        },
      ],
    },
    operating: {
      netProfit: pa(['100.00'], '100.00', [['80.00'], '80.00']),
      adjustments: [],
      workingCapital: [
        {
          line: 'receivables',
          label: 'Trade receivables',
          ...pa(['-30.00'], '-30.00', [['0.00'], '0.00']),
          accounts: [
            {
              account: 'Debtors',
              ...pa(['-30.00'], '-30.00', [['0.00'], '0.00']),
            },
          ],
        },
        {
          line: 'myOwnLine',
          label: 'A line a setting named',
          ...pa(['5.00'], '5.00'),
          accounts: [],
        },
      ],
      total: pa(['75.00'], '75.00', [['80.00'], '80.00']),
    },
    investing: { lines: [], total: pa(['0.00'], '0.00') },
    financing: { lines: [], total: pa(['0.00'], '0.00') },
    unclassified: { accounts: [], total: pa(['0.00'], '0.00') },
    netCashFromActivities: pa(['75.00'], '75.00'),
    exchangeEffect: pa(['0.00'], '0.00'),
    netChange: pa(['75.00'], '75.00'),
    openingCash: pa(['10.00'], '10.00'),
    closingCash: pa(['85.00'], '85.00'),
  } as unknown as CashFlow;
  t.deepEqual(
    cfColumns(cf).map((c) => c.key),
    ['p0', 'total', 'c0', 'ctotal'],
    'cash flow columns: the periods, the total, the comparison and its total'
  );
  const rows = cfRows(cf);
  t.deepEqual(
    rows.map((r) => [r.kind, r.label, r.level]),
    [
      ['section', 'cf.operating', 0],
      ['line', 'cf.netProfit', 1],
      ['line', 'cf.line.receivables', 1],
      ['account', 'Debtors', 2],
      ['line', 'A line a setting named', 1],
      ['total', 'cf.operatingTotal', 0],
      ['section', 'cf.investing', 0],
      ['total', 'cf.investingTotal', 0],
      ['section', 'cf.financing', 0],
      ['total', 'cf.financingTotal', 0],
      ['total', 'cf.netCashFromActivities', 0],
      ['total', 'cf.exchangeEffect', 0],
      ['net', 'cf.netChange', 0],
      ['total', 'cf.openingCash', 0],
      ['net', 'cf.closingCash', 0],
    ],
    'operating with its accounts indented, investing, financing, then the cash; a line the UI has no words for keeps the view’s; no unclassified section when empty'
  );
  t.deepEqual(
    [rows[2].values, rows[4].values, rows[0].values],
    [['-30.00', '-30.00', '0.00', '0.00'], ['5.00', '5.00', '', ''], []],
    'figures as the view gives them, the comparison where it has one'
  );
  t.ok(
    cfRows({
      ...cf,
      unclassified: {
        accounts: [{ account: 'Suspense', ...pa(['1.00'], '1.00') }],
        total: pa(['1.00'], '1.00'),
      },
    } as CashFlow).some((r) => r.label === 'cf.unclassified'),
    'unclassified accounts get their own section when there are any'
  );

  // r19 add: every line key the view can give has the UI's words, in the
  // view's order. The view's keys are models/statements/classification.ts
  // CASH_FLOW_LINES: a new one there fails this until it is added here.
  t.deepEqual(
    [...CASH_FLOW_LINES],
    MODEL_CASH_FLOW_LINES.map((l) => l.key),
    'the UI knows every cash flow line the view gives, in its order (fixedAssetDisposals, disposalGainLoss included)'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      CASH_FLOW_LINES.filter((k) => !TABLES[lang][`cf.line.${k}`]).map(
        (k) => `${lang}: ${k}`
      )
    ),
    [],
    'each has words in en, vi and pl'
  );
  t.deepEqual(
    [
      TABLES.vi['cf.line.disposalGainLoss'],
      TABLES.vi['cf.line.fixedAssetDisposals'],
      TABLES.en['cf.line.disposalGainLoss'],
      TABLES.en['cf.line.fixedAssetDisposals'],
    ],
    [
      'Lãi, lỗ từ hoạt động đầu tư',
      'Tiền thu từ thanh lý, nhượng bán TSCĐ, BĐSĐT và các tài sản dài hạn khác',
      MODEL_CASH_FLOW_LINES.find((l) => l.key === 'disposalGainLoss')?.label,
      MODEL_CASH_FLOW_LINES.find((l) => l.key === 'fixedAssetDisposals')?.label,
    ],
    'Vietnamese: TT133 B03 codes 05 and 22; English: the view’s own labels'
  );
  t.deepEqual(
    cfRows({
      ...cf,
      investing: {
        lines: [
          {
            line: 'fixedAssetDisposals',
            label: 'Proceeds from disposal of fixed assets',
            accounts: [],
            ...pa(['40.00'], '40.00'),
          },
        ],
        total: pa(['40.00'], '40.00'),
      },
    } as unknown as CashFlow)
      .filter((r) => r.kind === 'line')
      .map((r) => [r.label, r.labelKey]),
    [
      ['cf.netProfit', true],
      ['cf.line.receivables', true],
      ['A line a setting named', false],
      ['cf.line.fixedAssetDisposals', true],
    ],
    'a disposal’s proceeds in investing: the UI’s own words'
  );

  const ceCols = [
    { key: 'capital', label: 'Capital' },
    { key: 'unclosedProfit', label: 'Profit not yet closed' },
  ];
  t.deepEqual(
    ceTable(ceCols, [
      {
        row: 'opening',
        label: 'Opening balance',
        amounts: { capital: '100.00', unclosedProfit: '0.00' },
        total: '100.00',
      },
      {
        row: 'other',
        label: 'Other movements',
        amounts: { capital: '1.00' },
        total: '1.00',
      },
      { row: 'newRow', label: 'A new row', amounts: {}, total: '0.00' },
    ]).map((r) => [r.label, r.labelKey, r.values]),
    [
      ['ce.row.opening', true, ['100.00', '0.00', '100.00']],
      ['ce.row.others', true, ['1.00', '', '1.00']],
      ['A new row', false, ['', '', '0.00']],
    ],
    'equity: a row per movement, a column per component, the total; "other" is "others" (no plural clash); an unknown row keeps its label'
  );
  t.deepEqual(
    [
      equityLabel('col', 'capital', 'x'),
      equityLabel('col', 'reserve', 'Reserve'),
    ],
    [
      { label: 'ce.col.capital', labelKey: true },
      { label: 'Reserve', labelKey: false },
    ],
    'equity columns the UI knows, else the view’s label'
  );

  // Statutory forms.
  t.deepEqual(
    [
      formParams('position', '2026-01-01', '2026-12-31'),
      formParams('period', '2026-01-01', '2026-12-31'),
    ],
    [{ asOf: '2026-12-31' }, { from: '2026-01-01', to: '2026-12-31' }],
    'a position form at a date, a period form over a range'
  );
  t.deepEqual(
    [
      termParts({
        prefixes: ['131'],
        measure: 'balance',
        side: 'debit',
        byParty: true,
      }).map((p) => p.key),
      termParts({
        prefixes: ['511'],
        measure: 'creditMovement',
        side: 'net',
      }).map((p) => p.key),
      termParts({
        rootTypes: ['Income'],
        exclude: ['515'],
        measure: 'movement',
        side: 'net',
        sign: -1,
      }).map((p) => p.key),
    ],
    [
      [
        'forms.term.prefixes',
        'forms.measure.balance',
        'forms.side.debit',
        'forms.term.byParty',
      ],
      ['forms.term.prefixes', 'forms.measure.creditMovement'],
      [
        'forms.term.rootTypes',
        'forms.term.exclude',
        'forms.measure.movement',
        'forms.term.subtracted',
      ],
    ],
    'a term in words: which accounts, the measure, the side, by party, subtracted'
  );
  const line = {
    code: '131',
    trace: [
      {
        column: 'current',
        terms: [
          {
            term: {
              prefixes: ['131'],
              measure: 'balance',
              side: 'debit',
              byParty: true,
            },
            accounts: [
              {
                account: '131 Receivables',
                accountNumber: '131',
                party: 'A',
                amount: '5.00',
              },
            ],
          },
        ],
      },
      {
        column: 'opening',
        terms: [
          {
            term: { prefixes: ['131'], measure: 'balance', side: 'debit' },
            accounts: [],
          },
        ],
      },
    ],
  } as unknown as FormLine;
  t.deepEqual(
    [
      traceFor(line, 'current')?.terms?.[0].accounts[0].party,
      traceFor(line, 'opening')?.terms?.[0].accounts,
      traceFor(line, 'x'),
    ],
    ['A', [], null],
    'the trace per column: accounts with their party'
  );
  t.deepEqual(
    [hasTrace(line), hasTrace({ ...line, trace: [] } as FormLine)],
    [true, false],
    'every line with a trace opens it, figures or not (the mapping is what is reviewed)'
  );
  t.equal(
    coverageCount({
      coverage: {
        unmapped: [{ account: '611' }],
        overlapping: [],
        oneSided: [{ account: '331' }],
      },
      leftOut: [{ account: '999', column: 'current', balance: '1.00' }],
    } as unknown as StatutoryForm),
    3,
    'coverage findings counted'
  );

  // Tax templates and contacts.
  t.equal(
    rowsText({
      details: [
        { accountNumber: '33381', rate: 2.5 },
        { account: 'VAT', rate: 10 },
      ],
    }),
    '33381 2.5% + VAT 10%',
    'a template’s rows in a history entry'
  );
  t.equal(
    addressText({ addressLine1: 'Số 1', city: 'Hà Nội', country: 'Vietnam' }),
    'Số 1, Hà Nội, Vietnam',
    'an address without the core’s formatting: its fields in order'
  );
  t.deepEqual(
    contactChange({
      auditRecord: 'x',
      tool: 'set_party_contact',
      kind: 'ContactChanged',
      before: { email: null, phone: '1', address: null },
      after: {
        email: 'a@example.com',
        phone: '1',
        address: { addressLine1: 'Số 1', city: 'Hà Nội' },
      },
      note: null,
    }),
    [
      { field: 'email', before: '', after: 'a@example.com' },
      { field: 'address', before: '', after: 'Số 1, Hà Nội' },
    ],
    'a contact change: only the fields that changed'
  );

  // Wiring, mounted (#58; was: DecidePanel and NavBar read as text):
  // Approve hidden on a stale approval; the nav's groups. The preview
  // banner is on r17's mounted forms page.
  const panelButtons = async (blockers: string[]) => {
    const m = await mountPage(
      path.join(root, 'ui/src/components/DecidePanel.vue'),
      {
        props: {
          id: '1',
          status: 'pending',
          blockers,
          confirm: {
            kind: 'single',
            schemaName: 'JournalEntry',
            name: 'JV-0015',
          },
        },
        mocks: {
          'lib/useApi': {
            api,
            token: () => APPROVER_TOKEN,
            handleError: String,
          },
        },
      }
    );
    const out = [
      m.byTest('approve').length,
      m.byTest('approve').some((n) => Boolean(n.props.disabled)),
      m.byTest('reject').length,
      m.byTest('blockers').length,
    ];
    m.unmount();
    return out;
  };
  t.deepEqual(
    [
      await panelButtons([]),
      await panelButtons(['block.stale']),
      await panelButtons(['block.notCurrent']),
      await panelButtons(['block.integrity']),
    ],
    [
      [1, false, 1, 0],
      [0, false, 1, 1],
      [0, false, 1, 1],
      [1, true, 1, 1],
    ],
    'a stale approval (or a batch with an item not current) offers Reject, not Approve; another blocker leaves Approve shown, disabled'
  );
  const nav15 = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    { route: '/' }
  );
  // Each group's row shows while one of its pages is open: visit each top
  // link, and collect what the nav links to there.
  const hrefs15 = () =>
    allNodes(nav15.root)
      .filter((n) => n.tag === 'a')
      .map((n) => String(n.props.href));
  const navHrefs = new Set(hrefs15());
  for (const top of [...navHrefs]) {
    await nav15.push(top);
    for (const h of hrefs15()) navHrefs.add(h);
  }
  nav15.unmount();
  const navWanted = [
    '/cf',
    '/equity',
    '/forms',
    '/tax-templates',
    '/contacts',
    '/month-end',
    '/quotes',
    '/prices',
  ];
  t.deepEqual(
    navWanted.filter((r) => !navHrefs.has(r)),
    [],
    'every page is in the navigation (Reports and Lists open their own row)'
  );
  t.end();
});

test('ui r14: month end, quotes and the entered unit, without a server', async (t) => {
  // Dates, the default period, what a change does.
  t.deepEqual(
    [
      addDays('2026-10-31', 1),
      addDays('2026-03-01', -1),
      monthEnd('2028-02-10'),
      monthEnd('2026-12-05'),
    ],
    ['2026-11-01', '2026-02-28', '2028-02-29', '2026-12-31'],
    'calendar arithmetic, leap year included'
  );
  t.deepEqual(
    [
      closeDefault(null, '2026-11-29'),
      closeDefault(null, '2026-01-05'),
      closeDefault('2026-10-31', '2026-11-29'),
      closeDefault('2026-10-15', '2026-11-29'),
    ],
    [
      { from: '2026-10-01', to: '2026-10-31' },
      { from: '2025-12-01', to: '2025-12-31' },
      { from: '2026-11-01', to: '2026-11-30' },
      { from: '2026-10-16', to: '2026-10-31' },
    ],
    'month end starts after the lock, or with last month'
  );
  t.deepEqual(
    [
      lockChange(null, '2026-10-31'),
      lockChange('2026-09-30', '2026-10-31'),
      lockChange('2026-10-31', '2026-09-30'),
      lockChange('2026-10-31', null),
      lockChange('2026-10-31', '2026-10-31'),
      lockChange(null, null),
    ],
    ['close', 'close', 'reopen', 'reopen', 'same', 'same'],
    'forward closes, back or removed reopens'
  );
  t.deepEqual(
    [
      lockReasonIssue('close', '  '),
      lockReasonIssue('close', 'October'),
      lockReasonIssue('reopen', 'fix it'),
      lockReasonIssue('reopen', 'a late supplier invoice'),
    ],
    ['close.issue.reason', null, 'close.issue.reopenReason', null],
    'a reason always; ten characters or more to reopen (the core rule)'
  );
  t.deepEqual(
    [
      lockBody(null, '2026-10-31', 'Lan', ' October done '),
      lockBody('2026-10-31', null, 'Lan', 'reopened for a fix'),
    ],
    [
      {
        lockDate: '2026-10-31',
        approverId: 'Lan',
        approverKind: 'human',
        reason: 'October done',
      },
      {
        lockDate: null,
        reopen: true,
        approverId: 'Lan',
        approverKind: 'human',
        reason: 'reopened for a fix',
      },
    ],
    'reopen: true only when reopening, always as the Human'
  );
  const check = {
    drafts: { count: 2, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 1, lines: [] },
    trialBalance: { balanced: true, totals: {} },
  } as unknown as PeriodCloseCheck;
  t.deepEqual(
    checkItems(check).map((i) => [i.key, i.count, i.ok]),
    [
      ['drafts', 2, false],
      ['approvals', 0, true],
      ['bank', 1, false],
      ['trialBalance', 0, true],
    ],
    'the check, in the order to clear it'
  );
  const hist = [1, 2, 3, 4, 5].map((n) => ({ n }));
  t.deepEqual(
    [historyPage(hist, 2), historyPage(hist, 10).more],
    [{ rows: [{ n: 5 }, { n: 4 }], more: true }, false],
    'the lock history newest first, a page at a time'
  );
  t.deepEqual(
    (['all', 'open', 'invoiced'] as const).map(quoteFilterParam),
    [undefined, 'false', 'true'],
    'the quotes tabs ask the view for invoiced=false / true'
  );

  // The entered unit on an approval: only while the snapshot describes the
  // live draft, line by line.
  const snapLine = {
    item: 'Water',
    quantity: '48',
    rate: '8.33333333333',
    amount: '400.00',
  };
  const liveLine = {
    item: 'Water',
    quantity: 48,
    rate: '8.333333333330',
    amount: '400.00',
    stockUnit: 'Unit',
    inUnit: { unit: 'Box', quantity: 2, rate: '200.00', conversionFactor: 24 },
  };
  const other = { item: 'Paper', quantity: '1', rate: '5.00', amount: '5.00' };
  const approval = {
    contentHash: 'h1',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
  };
  const live = (over: Record<string, unknown> = {}) => ({
    contentHash: 'h1',
    cancelled: false,
    items: [liveLine, { ...other, quantity: 1 }],
    ...over,
  });
  const entered = (a: typeof approval, l: ReturnType<typeof live> | null) =>
    enteredUnits({ approval: a, snapshotItems: [snapLine, other], live: l });
  t.deepEqual(
    entered(approval, live()),
    [
      {
        unit: 'Box',
        quantity: 2,
        rate: '200.00',
        conversionFactor: 24,
        stockUnit: 'Unit',
      },
      null,
    ],
    'current, same hash, same stock figures: the line as entered (11 places compared exactly)'
  );
  t.deepEqual(
    [
      entered(
        { ...approval, status: 'approved', effectiveStatus: 'approved' },
        live()
      )[0]?.unit,
      entered({ ...approval, effectiveStatus: 'stale' }, live())[0],
      entered(
        { ...approval, status: 'rejected', effectiveStatus: 'rejected' },
        live()
      )[0],
      entered({ ...approval, effectiveStatus: 'superseded' }, live())[0],
      entered({ ...approval, action: 'cancel' }, live())[0],
      entered(approval, live({ contentHash: 'h2' }))[0],
      entered(approval, live({ contentHash: null }))[0],
      entered(approval, live({ cancelled: true }))[0],
      entered(approval, null)[0],
    ],
    ['Box', null, null, null, null, null, null, null, null],
    'approved shows it; stale, rejected, superseded, a cancel, another hash, no hash, cancelled or no document: none'
  );
  t.deepEqual(
    [
      entered(
        approval,
        live({ items: [{ ...liveLine, rate: '8.33333333334' }, other] })
      )[0],
      entered(
        approval,
        live({ items: [{ ...liveLine, item: 'Juice' }, other] })
      )[0],
      entered(
        approval,
        live({ items: [{ ...liveLine, quantity: 47 }, other] })
      )[0],
      entered(
        approval,
        live({ items: [{ ...liveLine, amount: '399.99' }, other] })
      )[0],
      entered(approval, live({ items: [other] }))[0],
    ],
    [null, null, null, null, null],
    'a line that differs from its snapshot line in item, quantity, rate or amount: the signed line alone'
  );
  t.deepEqual(
    documentEnteredUnits([liveLine, other]).map(
      (e) => e && `${e.quantity} ${e.unit} / ${e.stockUnit}`
    ),
    ['2 Box / Unit', null],
    'the document page: its own lines as entered'
  );

  // Wiring: labelled "not signed" on approvals, never on the document page;
  // the lock as the Human; month end where it is found.
  // #58: rendered (was: DocumentContent read as text).
  const r14Line = {
    schemaName: 'SalesInvoice',
    name: 'SINV-R14',
    party: 'Demo Customer',
    date: '2026-05-01',
    items: [{ item: 'Tea', quantity: 24, rate: '1.25', amount: '30.00' }],
  };
  const unit = (signed: boolean) => ({
    unit: 'Box',
    quantity: 2,
    rate: '15.00',
    factor: 12,
    stockUnit: 'Unit',
    signed,
  });
  const labelOf = async (signed: boolean, onApproval: boolean) => {
    const html = await renderSfc(
      path.join(root, 'ui/src/components/DocumentContent.vue'),
      {
        snapshot: r14Line,
        entered: [unit(signed)],
        enteredOnApproval: onApproval,
      }
    );
    const m = /data-test="item-entered"[^>]*>([^<]*)/.exec(html);
    return (m?.[1] ?? '').trim().split(':')[0];
  };
  const asIs = translate('en', 'unit.asEntered', {
    entered: '',
    stock: '',
  }).split(':')[0];
  const notSigned = translate('en', 'unit.asEnteredUnsigned', {
    entered: '',
    stock: '',
  }).split(':')[0];
  t.deepEqual(
    [
      await labelOf(true, true),
      await labelOf(false, true),
      await labelOf(false, false),
    ],
    [asIs, notSigned, asIs],
    'DocumentContent: "as entered" when signed (#51) or on the document page; "not signed" for the live fallback on an approval'
  );
  // #58: the approval page and the document page are checked mounted on
  // a real invoice in cases ("ui r14: quotes, … on a real server"); the
  // batch page on a batch in cases ("ui r16: a signed unit, … on a real
  // server").
  // #58: useEntered's guard is checked by what it returns ("ui r16/r14
  // (#58): useEntered by what it returns …").
  // Month end, mounted (#58; was: MonthEnd, NavBar and Home read as text):
  // closing asks first in an explicit dialog, then sends the lock as the
  // Human (lockBody), never as a Delegate, and reads the lock and its
  // history again. The send is recorded and answered here, so the suite's
  // books stay open.
  const ses14 = await import('../src/lib/session');
  ses14.signIn(APPROVER_TOKEN, 'Demo Approver');
  const sent14: Record<string, unknown>[] = [];
  let lockReads = 0;
  const me = await mountApp(
    'MonthEnd.vue',
    '/month-end',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          periodLock: (tk: string) => {
            lockReads++;
            return api.periodLock(tk);
          },
          setPeriodLock: async (_tk: string, body: Record<string, unknown>) => {
            sent14.push(body);
            const now = (await api.periodLock(APPROVER_TOKEN)).periodLock;
            return {
              changed: true,
              action: 'close',
              after: body.lockDate,
              periodLock: now,
            };
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    for (let i = 0; i < 60 && !me.byTest('close-send-ask').length; i++)
      await settle(2);
    const box = me.where('id', 'close-reason')[0];
    for (const key of ['onInput', 'onUpdate:modelValue']) {
      const h = box?.props[key];
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)(
            key === 'onInput'
              ? {
                  target: { value: 'Month closed after the check (synthetic)' },
                }
              : 'Month closed after the check (synthetic)'
          );
    }
    await settle();
    await me.click('close-send-ask');
    const dialog = me.byTest('close-confirm')[0];
    const readsBefore = lockReads;
    await me.click('close-send');
    for (let i = 0; i < 40 && !sent14.length; i++) await settle(2);
    await settle(10);
    t.deepEqual(
      [
        dialog?.props['data-dismissal'],
        sent14.length,
        sent14[0]?.approverKind,
        sent14[0]?.approverId,
        String(sent14[0]?.reason ?? '').includes('synthetic'),
        lockReads > readsBefore,
      ],
      ['explicit', 1, 'human', 'Demo Approver', true, true],
      'month end: Close asks in an explicit dialog, then sends the lock as the Human (lockBody), never as a Delegate, and reads the lock and its history again'
    );
  } finally {
    me.unmount();
    ses14.signOut();
  }
  const nav14 = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    {
      route: '/month-end',
    }
  );
  const home14 = await mountApp('Home.vue', '/');
  t.deepEqual(
    [
      allNodes(nav14.root).some(
        (n) => n.tag === 'a' && n.props.href === '/month-end'
      ),
      String(nav14.router.resolve('/month-end').name),
      allNodes(home14.root).some(
        (n) => n.tag === 'a' && n.props.href === '/month-end'
      ),
    ],
    [true, 'month-end', true],
    'month end in the navigation and on Home'
  );
  nav14.unmount();
  home14.unmount();
  t.end();
});

test('ui #11: the forms check what they can; the pages say self-approval as such', async (t) => {
  // Invoice form checks.
  const form = newInvoiceForm('2026-03-01');
  t.deepEqual(
    invoiceIssues(form).map((i) => i.key),
    ['draft.issue.party', 'draft.issue.oneItem'],
    'an empty invoice: the party and an item'
  );
  form.party = 'Acme';
  form.items = [
    { item: '', quantity: '0', rate: '1.2345678', tax: '', description: 'x' },
    {
      item: 'Widget',
      quantity: '1.5',
      rate: '10',
      tax: 'GST 10%',
      description: '',
    },
    emptyInvoiceLine(),
  ];
  t.deepEqual(
    invoiceIssues(form).map((i) => `${i.field} ${i.key}`),
    [
      'items[0].item draft.issue.item',
      'items[0].quantity draft.issue.quantity',
      'items[0].rate draft.issue.amountDecimals',
    ],
    'a line: item, quantity above zero, a rate of at most 6 places'
  );
  t.deepEqual(sentItems(form), [0, 1], 'the blank line is not sent');
  form.items[0] = {
    item: 'Bolt',
    quantity: '3',
    rate: '0.10',
    tax: '',
    description: '',
  };
  t.equal(
    invoiceSubtotal(form),
    '15.30',
    'quantity × rate, exact (3 × 0.10 + 1.5 × 10)'
  );
  const body = invoiceBody(form, 'sales', 'Lan', 'inv-key-0001') as {
    items: { tax: string | null }[];
    receivableAccount?: string;
  };
  t.deepEqual(
    [
      body.items.length,
      body.items[0].tax,
      body.items[1].tax,
      'receivableAccount' in body,
    ],
    [2, null, 'GST 10%', false],
    "no tax is null; blank lines are left out; no account: the party's default"
  );
  form.account = ' Debtors ';
  t.deepEqual(
    [
      (
        invoiceBody(form, 'sales', 'Lan', 'k-00000001') as Record<
          string,
          unknown
        >
      ).receivableAccount,
      (
        invoiceBody(form, 'purchase', 'Lan', 'k-00000001') as Record<
          string,
          unknown
        >
      ).payableAccount,
    ],
    ['Debtors', 'Debtors'],
    "the account goes in the tool's own field for each side"
  );
  t.deepEqual(
    serverIssues(
      { issues: [{ field: 'items[1].tax', message: 'no such tax' }] },
      [0, 2],
      'items'
    ),
    [{ field: 'items[2].tax', message: 'no such tax' }],
    "the core's field error lands on the page's own line"
  );
  t.deepEqual(
    [quantityIssue('1.0000001'), quantityIssue('0.000'), quantityIssue('2')],
    ['draft.issue.quantity', 'draft.issue.quantity', null],
    "the core's quantity rule"
  );

  // The decide step's note, before deciding.
  const note = (kind: 'human' | 'delegate', id: string, second = false) =>
    ownDraftNote({
      draftedBy: 'Lan Nguyen',
      approverKind: kind,
      approverId: id,
      requireSecondApprover: second,
    });
  t.deepEqual(
    [
      note('human', 'lan  nguyen'),
      note('human', 'Lan Nguyen', true),
      note('delegate', 'Lan Nguyen'),
      note('human', 'Minh'),
      ownDraftNote({
        draftedBy: null,
        approverKind: 'human',
        approverId: 'Lan',
        requireSecondApprover: false,
      }),
    ],
    ['own.note.self', 'own.note.second', 'own.note.delegate', null, null],
    'self, refused while a second approver is required, a Delegate, someone else, an agent request'
  );
  t.deepEqual(
    Object.keys(REFUSALS).sort(),
    [
      'APPROVAL_INVALID',
      'APPROVAL_PENDING',
      'APPROVAL_REJECTED',
      'APPROVAL_STALE',
      'FORBIDDEN',
      'PERIOD_LOCKED',
      'SECOND_APPROVER_REQUIRED',
      'SELF_APPROVAL_REFUSED',
    ],
    'every refusal the confirm step meets is explained'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const k of [
      ...Object.values(REFUSALS),
      'own.refused.periodLockedPlain',
      'own.batchStopped',
    ])
      t.ok(TABLES[lang][k], `${lang}: ${k}`);
  // #35: PERIOD_LOCKED names both dates, the language's way; without them
  // it says so plainly; any other code is not one of these.
  const tr =
    (lang: 'en' | 'vi' | 'pl') =>
    (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
  const lockDetails = { lockDate: '2026-05-31', date: '2026-05-12' };
  t.ok(
    /^The books are closed until 2026-05-31, that day included; this is dated 2026-05-12\..*\(PERIOD_LOCKED\)$/.test(
      refusalWords('PERIOD_LOCKED', lockDetails, tr('en')) ?? ''
    ),
    'PERIOD_LOCKED in English, with the lock date and the date'
  );
  t.ok(
    /31\.05\.2026.*12\.05\.2026/.test(
      refusalWords('PERIOD_LOCKED', lockDetails, tr('pl')) ?? ''
    ) &&
      /2026-05-31.*2026-05-12/.test(
        refusalWords('PERIOD_LOCKED', lockDetails, tr('vi')) ?? ''
      ),
    'Polish writes the dates its way; Vietnamese keeps ISO'
  );
  t.ok(
    /^This is dated in a closed period\./.test(
      refusalWords('PERIOD_LOCKED', { lockDate: 'x' }, tr('en')) ?? ''
    ),
    'PERIOD_LOCKED without its dates: said plainly, no empty date'
  );
  t.equal(refusalWords('NOT_FOUND', null, tr('en')), null, 'other codes: none');
  t.equal(
    batchStopText(
      1,
      {
        schemaName: 'JournalEntry',
        name: 'JV-0009',
        code: 'APPROVAL_STALE',
        error: 'changed',
        details: null,
      },
      tr('en')
    ),
    'Not all posted. Documents posted: 1. Stopped at Journal entry JV-0009: The draft changed after it was approved. Ask for approval again. Nothing was posted. (APPROVAL_STALE)',
    'a stopped batch: how far, where and why'
  );
  t.equal(
    batchStopText(
      0,
      {
        schemaName: 'JournalEntry',
        name: 'JV-0010',
        code: 'SOMETHING_ELSE',
        error: 'the core said no',
        details: null,
      },
      tr('en')
    ),
    'Not all posted. Documents posted: 0. Stopped at Journal entry JV-0010: SOMETHING_ELSE: the core said no',
    "a stop the pages don't explain: the core's own words"
  );
  // #58: the batch page mounted (was: BatchDetail read as text). A batch
  // asked for in the UI, approved; Post now answers with a stop: the page
  // says how far it got and why, never "Posted".
  const stop = {
    schemaName: 'JournalEntry',
    name: 'JV-0011',
    code: 'PERIOD_LOCKED',
    error: 'the period is locked',
    details: null,
  };
  const ownBatch = {
    id: 'B-OWN-11',
    kind: 'batch',
    action: 'post',
    batchHash: 'h',
    integrity: { ok: true },
    summary: {
      documents: 2,
      bySchema: { JournalEntry: 2 },
      dateRange: { from: '2026-04-20', to: '2026-04-20' },
      accounts: [],
      totals: { debit: '24.00', credit: '24.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    status: 'approved',
    effectiveStatus: 'approved',
    lapsed: null,
    draftedBy: 'Lan',
    requestedBy: 'Lan',
    requestedAt: '2026-04-20T09:00:00Z',
    requestReason: 'Drafted in the approval UI by Lan: two entries',
    decision: {
      decision: 'approve',
      approverId: 'Lan',
      approverKind: 'human',
      reason: 'checked',
      decidedAt: '2026-04-20T10:00:00Z',
      signatureValid: true,
      selfApproved: true,
    },
    posted: 0,
    documents: 2,
    items: [],
  };
  const stopPosts: unknown[] = [];
  let stopShown = '';
  let stopNotice = -1;
  const stopPage = await mountApp(
    'BatchDetail.vue',
    `/a/${ownBatch.id}`,
    { id: ownBatch.id },
    {
      'lib/useApi': {
        api: {
          ...api,
          getBatch: async () => ({ batch: ownBatch }),
          getBatchItems: async () => ({ batch: ownBatch }),
          postBatch: async (...a: unknown[]) => {
            stopPosts.push(a.slice(1));
            return {
              result: {
                posted: 1,
                complete: false,
                remaining: 1,
                stoppedAt: stop,
              },
              batch: { ...ownBatch, posted: 1 },
            };
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    await stopPage.click('own-post-send');
    for (let i = 0; i < 40 && !stopPage.byTest('own-post-error').length; i++)
      await settle(30);
    stopShown = stopPage
      .byTest('own-post-error')
      .map((n) => textOf(n).trim())
      .join('');
    stopNotice = stopPage.byTest('notice').length;
  } finally {
    stopPage.unmount();
  }
  t.deepEqual(
    [stopPosts.length, stopShown, stopNotice],
    [1, batchStopText(1, stop, tr('en')), 0],
    'the batch page reports a stop (how far it got, where and why), not "Posted"'
  );
  t.equal(
    requestReason(' Lan ', '  Office\n rent  '),
    'Drafted in the approval UI by Lan: Office rent',
    "the request's reason"
  );

  // The decision record: a self-approval in its own words, in the place of
  // "Approved by", never as an approval by someone else.
  // #58: rendered and mounted (was: DecisionRecord, OwnDraftActions and
  // ApprovalList read as text).
  // The record: its own signed flag decides, never a name comparison.
  const recordText = async (selfApproved: boolean | undefined) =>
    (
      await renderSfc(path.join(root, 'ui/src/components/DecisionRecord.vue'), {
        decision: {
          decision: 'approve',
          approverId: 'Lan',
          approverKind: 'human',
          reason: 'checked',
          decidedAt: '2026-04-20T10:00:00Z',
          signatureValid: true,
          ...(selfApproved === undefined ? {} : { selfApproved }),
        },
        draftedBy: 'Lan',
      })
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
  const selfLead = translate('en', 'decision.selfApproved', {
    name: 'Lan',
    kind: 'Human',
    at: 'x',
  }).split(' at ')[0];
  const [flagged, notFlagged] = [
    await recordText(true),
    await recordText(false),
  ];
  t.deepEqual(
    [flagged.includes(selfLead), notFlagged.includes(selfLead)],
    [true, false],
    'self-approved by the record’s own signed flag: "Drafted and approved by … (self-approved)"; the same name drafting and approving, without the flag, is not called so'
  );
  t.equal(
    translate('en', 'decision.selfApproved', {
      name: 'Lan',
      kind: 'Human',
      at: 'x',
    }),
    'Drafted and approved by Lan (Human, self-approved) at x'
  );
  // Approving one's own draft: the confirmation shows the stored request,
  // and the decision goes as the Human (a draft on the suite's server).
  const ses11 = await import('../src/lib/session');
  ses11.signIn(APPROVER_TOKEN, 'Lan Demo');
  const je11 = await draftJE(
    '2026-04-20',
    '12.00',
    'r11 own draft (synthetic)'
  );
  const decided11: Record<string, unknown>[] = [];
  const own = await mountPage(
    path.join(root, 'ui/src/components/OwnDraftActions.vue'),
    {
      props: { schemaName: 'JournalEntry', name: je11, summary: 'r11 own' },
      mocks: {
        'lib/useApi': {
          api: {
            ...api,
            decide: (tk: string, id: string, body: Record<string, unknown>) => {
              decided11.push(body);
              return api.decide(tk, id, body as never);
            },
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
        'lib/build': { checkBuild: async () => undefined },
      },
    }
  );
  try {
    for (let i = 0; i < 40 && !own.byTest('own-approve-post').length; i++)
      await settle(2);
    await own.click('own-approve-post');
    for (let i = 0; i < 40 && !own.byTest('own-confirm').length; i++)
      await settle(2);
    const dialog = own.byTest('own-confirm')[0];
    const shown = dialog
      ? allNodes(dialog).filter((n) => n.props['data-test'] === 'document')
      : [];
    const box =
      own.where('id', 'own-confirm-reason')[0] ??
      own.byTest('own-confirm-reason')[0];
    for (const key of ['onInput', 'onUpdate:modelValue']) {
      const h = box?.props[key];
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)(
            key === 'onInput'
              ? { target: { value: 'my own, checked (synthetic)' } }
              : 'my own, checked (synthetic)'
          );
    }
    await settle();
    await own.click('own-confirm-send');
    for (let i = 0; i < 40 && !decided11.length; i++) await settle(2);
    t.deepEqual(
      [
        shown.length,
        shown[0] ? textOf(shown[0]).includes('12.00') : false,
        decided11.length,
        decided11[0]?.approverKind,
        decided11[0]?.approverId,
      ],
      [1, true, 1, 'human', 'Lan Demo'],
      'approving your own draft: the confirmation shows the stored request (its content), and the decision goes as the Human'
    );
  } finally {
    own.unmount();
    ses11.signOut();
  }
  // The list shows the latest filter's answer only: "All" answering late
  // never lands under "Self-approved"; a new tab starts empty.
  const heldAll: (() => void)[] = [];
  const listOf = async (
    kind: 'approvals' | 'batches',
    tk: string,
    status?: string,
    self?: boolean
  ) =>
    kind === 'approvals'
      ? api.listApprovals(tk, status, self)
      : api.listBatches(tk, status, self);
  const heldSelf: (() => void)[] = [];
  const lateAll = <T>(self: boolean | undefined, run: () => Promise<T>) =>
    new Promise<T>((resolve, reject) =>
      (self ? heldSelf : heldAll).push(() => run().then(resolve, reject))
    );
  const tabs = await mountApp(
    'ApprovalList.vue',
    '/approvals',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          listApprovals: (tk: string, st?: string, self?: boolean) =>
            lateAll(self, () => listOf('approvals', tk, st, self)),
          listBatches: (tk: string, st?: string, self?: boolean) =>
            lateAll(self, () => listOf('batches', tk, st, self)),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    const rowIds = () =>
      allNodes(tabs.root)
        .filter((n) => n.tag === 'tr' && n.props['data-id'])
        .map((n) => String(n.props['data-id']));
    // "All" answers first: its rows shown.
    for (const go of heldAll.splice(0)) go();
    for (let i = 0; i < 40 && !rowIds().length; i++) await settle(2);
    const allShown = rowIds().length;
    // Self-approved, its answer held: the tab starts empty.
    await tabs.push('/approvals?status=self-approved');
    const emptyAtSwitch = rowIds().length;
    for (const go of heldSelf.splice(0)) go();
    for (let i = 0; i < 40 && !rowIds().length; i++) await settle(2);
    // Then All again (held) and back to Self-approved: All answers last.
    await tabs.push('/approvals');
    await tabs.push('/approvals?status=self-approved');
    for (const go of heldSelf.splice(0)) go();
    for (let i = 0; i < 40 && !rowIds().length; i++) await settle(2);
    const selfIds = rowIds();
    for (const go of heldAll.splice(0)) go();
    for (let i = 0; i < 20; i++) await settle(2);
    const afterLate = rowIds();
    const selfOnServer = (
      await api.listApprovals(APPROVER_TOKEN, undefined, true)
    ).approvals.map((a) => String(a.id));
    t.deepEqual(
      [
        selfIds.length > 0,
        selfIds.every(
          (id) => selfOnServer.includes(id) || id.startsWith('APB')
        ),
        afterLate,
      ],
      [true, true, selfIds],
      `the list drops an earlier filter’s late answer: "All" answering after "Self-approved" leaves its ${selfIds.length} rows`
    );
    t.deepEqual(
      [allShown > 0, emptyAtSwitch],
      [true, 0],
      'a new tab starts empty, never under the last tab’s rows'
    );
  } finally {
    tabs.unmount();
  }
  t.end();
});

test('ui r15: the report and list views through the UI client, on a real server', async (t) => {
  // The gate on every new view.
  for (const route of [
    'cash-flow?from=2026-01-01&to=2026-12-31',
    'changes-in-equity?from=2026-01-01&to=2026-12-31',
    'statutory-forms',
    'tax-templates',
    'contacts',
    'leads',
  ]) {
    const status = async (tk?: string) =>
      (
        await fetch(`${server!.url}/api/view/${route}`, {
          headers: tk ? { authorization: `Bearer ${tk}` } : {},
        })
      ).status;
    t.deepEqual(
      [await status(), await status(AGENT_TOKEN), await status(APPROVER_TOKEN)],
      [401, 403, 200],
      `${
        route.split('?')[0]
      }: no token 401, the agent token 403, the approver 200`
    );
  }
  const cf = (
    await api.view<{ cashFlow: CashFlow }>(APPROVER_TOKEN, 'cash-flow', {
      from: '2026-01-01',
      to: '2026-12-31',
      periodicity: 'quarterly',
      compare: 'previousYear',
    })
  ).cashFlow;
  const rows = cfRows(cf);
  t.ok(
    typeof cf.reconciles === 'boolean' &&
      cfColumns(cf).length === 4 + 1 + cf.comparative!.periods.length + 1 &&
      rows.every(
        (r) => r.kind === 'section' || r.values.length === cfColumns(cf).length
      ),
    `cash flow: quarters, a comparison, every row one value per column (reconciles ${cf.reconciles})`
  );
  t.ok(
    Array.isArray(cf.basis.cashAccounts) && cf.basis.cashAccounts.length > 0,
    `the basis names the cash accounts (${cf.basis.cashAccounts.join(', ')})`
  );
  const ce = (
    await api.view<{ changesInEquity: ChangesInEquity }>(
      APPROVER_TOKEN,
      'changes-in-equity',
      {
        from: '2026-01-01',
        to: '2026-12-31',
      }
    )
  ).changesInEquity;
  t.deepEqual(
    ce.rows.map((r) => r.row),
    [
      'opening',
      'profit',
      'contributions',
      'distributions',
      'other',
      'profitClosed',
      'closing',
    ],
    'changes in equity: the seven rows'
  );
  t.ok(
    ceTable(ce.columns, ce.rows).every(
      (r) => r.values.length === ce.columns.length + 1
    ),
    'a value per component and the total'
  );
  const csv = (
    await api.view<{ cashFlow: { csv?: string } }>(
      APPROVER_TOKEN,
      'cash-flow',
      {
        from: '2026-01-01',
        to: '2026-12-31',
        format: 'csv',
      }
    )
  ).cashFlow.csv;
  t.ok(
    typeof csv === 'string' && csv.length > 0,
    'the cash flow CSV comes inside the payload'
  );

  const forms = (
    await api.view<{ statutoryForms: { forms: FormSummary[] } }>(
      APPROVER_TOKEN,
      'statutory-forms'
    )
  ).statutoryForms.forms;
  t.deepEqual(
    forms.map((f) => [f.id, f.status, f.applies]),
    [
      ['VN-B01a-DNN', 'preview', false],
      ['VN-B02-DNN', 'preview', false],
      ['IN-SCH3-BS', 'preview', false],
      ['IN-SCH3-PL', 'preview', false],
      ['IN-GSTR-3B', 'preview', false],
    ],
    'the forms list: Vietnam’s two and India’s three (#33, #24), previews, not for this US company'
  );

  // Tax templates: one added and changed, with its history.
  const fyo = getFyo();
  const liab = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: {
        isGroup: false,
        rootType: 'Liability',
        accountType: ['not in', ['Payable', 'Bank', 'Cash']],
      } as never,
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  await agentTool('create_tax_template', {
    idempotencyKey: key('r15-tax'),
    name: 'UI Levy 2',
    details: [{ account: liab, rate: '2' }],
  });
  await agentTool('update_tax_template', {
    idempotencyKey: key('r15-tax-upd'),
    template: 'UI Levy 2',
    details: [{ account: liab, rate: '2.5' }],
  });
  const one = await api.view<{
    taxTemplates: { templates: TaxTemplate[] };
    history: {
      kind: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    }[];
  }>(APPROVER_TOKEN, 'tax-templates', { name: 'UI Levy 2' });
  t.deepEqual(
    [
      one.taxTemplates.templates[0].totalRate,
      one.taxTemplates.templates[0].frozen,
      one.history.map((h) => h.kind),
      rowsText(one.history[1].before),
      rowsText(one.history[1].after).endsWith('2.5%'),
    ],
    [
      2.5,
      false,
      ['TaxTemplateAdded', 'TaxTemplateChanged'],
      rowsText(one.history[0].after),
      true,
    ],
    'a template: its total rate, not frozen, added then changed (2% → 2.5%)'
  );

  // Contacts and leads.
  await agentTool('create_lead', {
    idempotencyKey: key('r15-lead'),
    name: 'UI Prospect',
    email: 'prospect@example.com',
    status: 'Interested',
  });
  await agentTool('convert_lead_to_customer', {
    idempotencyKey: key('r15-conv'),
    lead: 'UI Prospect',
  });
  await agentTool('set_party_contact', {
    idempotencyKey: key('r15-contact'),
    party: 'UI Prospect',
    phone: '+1 555 0100',
  });
  const leads = (
    await api.view<{ leads: { leads: Lead[] } }>(APPROVER_TOKEN, 'leads')
  ).leads.leads;
  t.deepEqual(
    leads.find((l) => l.name === 'UI Prospect')?.customer,
    'UI Prospect',
    'a converted lead links to its customer'
  );
  const contacts = await api.view<{
    contacts: ContactsView;
    history: Parameters<typeof contactChange>[0][];
  }>(APPROVER_TOKEN, 'contacts', { party: 'UI Prospect' });
  t.deepEqual(
    [
      contacts.contacts.party?.phone,
      contacts.history.flatMap((h) => contactChange(h).map((c) => c.field)),
    ],
    ['+1 555 0100', ['phone']],
    'the customer’s contacts, and the change that set its phone'
  );
  const missing = await api
    .view(APPROVER_TOKEN, 'contacts', { party: 'Nobody Such' })
    .then(() => 0)
    .catch((e: ApiError) => e.status);
  t.equal(missing, 404, 'an unknown party: 404');
  t.end();
});

test('ui r14: quotes, price lists, units, the entered unit and month end, on a real server', async (t) => {
  const fyo = getFyo();
  const leafOf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  await agentTool('create_item', {
    idempotencyKey: key('r14-item'),
    name: 'UI Bottled Water',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: await leafOf('Income'),
    expenseAccount: await leafOf('Expense'),
    tax: null,
    rate: '1.00',
    unit: 'Unit',
  });
  await agentTool('create_unit', {
    idempotencyKey: key('r14-unit'),
    name: 'UICase',
    whole: true,
  });
  await agentTool('set_item_units', {
    idempotencyKey: key('r14-conv'),
    item: 'UI Bottled Water',
    conversions: [{ unit: 'UICase', factor: 24 }],
  });
  await agentTool('create_price_list', {
    idempotencyKey: key('r14-list'),
    name: 'UI Retail',
    for: 'Sales',
    prices: [
      { item: 'UI Bottled Water', rate: '1.00' },
      { item: 'UI Bottled Water', rate: '20.00', unit: 'UICase' },
    ],
  });
  await agentTool('create_party', {
    idempotencyKey: key('r14-party'),
    name: 'UI Quote Customer',
    role: 'Customer',
  });
  const q1 = await agentTool('create_draft_quote', {
    idempotencyKey: key('r14-q1'),
    party: 'UI Quote Customer',
    date: '2026-10-05',
    priceList: 'UI Retail',
    items: [
      { item: 'UI Bottled Water', unit: 'UICase', quantity: 2, tax: null },
    ],
  });
  const q2 = await agentTool('create_draft_quote', {
    idempotencyKey: key('r14-q2'),
    party: 'UI Quote Customer',
    date: '2026-10-06',
    items: [{ item: 'UI Bottled Water', quantity: 3, rate: '1.10', tax: null }],
  });
  const conv = await agentTool('convert_quote_to_invoice', {
    idempotencyKey: key('r14-conv-inv'),
    quote: q1.name,
    date: '2026-10-10',
  });
  const invoice = String(conv.invoice.name);

  // The views through the UI's own client, approver token.
  const quotes = (
    await api.view<{ quotes: QuotesView }>(APPROVER_TOKEN, 'quotes', {
      limit: '500',
    })
  ).quotes;
  const listed = (n: string) => quotes.quotes.find((q) => q.name === n);
  t.deepEqual(
    [listed(q1.name)?.invoices.map((i) => i.name), listed(q2.name)?.invoices],
    [[invoice], []],
    'quotes: each with the invoices made from it'
  );
  const only = async (f: 'open' | 'invoiced') =>
    (
      await api.view<{ quotes: QuotesView }>(APPROVER_TOKEN, 'quotes', {
        invoiced: quoteFilterParam(f),
      })
    ).quotes.quotes.map((q) => q.name);
  t.deepEqual(
    [
      (await only('open')).includes(q2.name),
      (await only('open')).includes(q1.name),
      (await only('invoiced')).includes(q1.name),
    ],
    [true, false, true],
    'the Not invoiced and Invoiced tabs'
  );
  const quote = (
    await api.view<{ quote: QuoteView }>(
      APPROVER_TOKEN,
      `quotes/${encodeURIComponent(q1.name)}`
    )
  ).quote;
  t.deepEqual(
    [
      quote.postsToLedger,
      quote.priceList,
      quote.items[0].quantity,
      quote.items[0].stockUnit,
      quote.items[0].inUnit?.unit,
      quote.items[0].inUnit?.quantity,
      quote.items[0].inUnit?.rate,
    ],
    [false, 'UI Retail', 48, 'Unit', 'UICase', 2, '20.00'],
    'a quote: never posts, its price list, a line in cases stored in units'
  );
  const lists = (
    await api.view<{ priceLists: PriceListsView }>(
      APPROVER_TOKEN,
      'price-lists',
      { includeDisabled: 'true' }
    )
  ).priceLists;
  const list = (
    await api.view<{ priceList: PriceListView }>(
      APPROVER_TOKEN,
      `price-lists/${encodeURIComponent('UI Retail')}`
    )
  ).priceList;
  t.deepEqual(
    [
      lists.priceLists.find((l) => l.name === 'UI Retail')?.prices,
      list.prices.map((p) => `${p.unit} ${p.rate}`),
    ],
    [2, ['Unit 1.00', 'UICase 20.00']],
    'price lists: the count, and the rates by unit'
  );
  const units = (await api.view<{ units: UnitsView }>(APPROVER_TOKEN, 'units'))
    .units;
  t.deepEqual(
    [
      units.units.find((u) => u.name === 'UICase'),
      units.conversions.find((c) => c.item === 'UI Bottled Water'),
    ],
    [
      { name: 'UICase', whole: true },
      {
        item: 'UI Bottled Water',
        stockUnit: 'Unit',
        unit: 'UICase',
        factor: 24,
      },
    ],
    'units and conversions'
  );
  const err404 = await api
    .view(APPROVER_TOKEN, 'quotes/SQUOT-404404')
    .then(() => 0)
    .catch((e: ApiError) => e.status);
  t.equal(err404, 404, 'an unknown quote: 404');

  // The entered unit on the invoice's approval: shown while current.
  const req = await agentTool('request_approval', {
    idempotencyKey: key('r14-req'),
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  const approvalOf = async () =>
    (await api.getApproval(APPROVER_TOKEN, String(req.approval.id))).approval;
  const liveDoc = async () =>
    (
      await api.view<{ document: Record<string, unknown> }>(
        APPROVER_TOKEN,
        `document/SalesInvoice/${encodeURIComponent(invoice)}`
      )
    ).document;
  const enteredNow = async () => {
    const a = await approvalOf();
    return enteredUnits({
      approval: a,
      snapshotItems: (a.snapshot as { items: Record<string, unknown>[] }).items,
      live: (await liveDoc()) as never,
    });
  };
  const shown = await enteredNow();
  t.deepEqual(
    shown.map((e) => e && [e.quantity, e.unit, e.rate, e.stockUnit]),
    [[2, 'UICase', '20.00', 'Unit']],
    'the approval of an invoice in cases: 2 UICase at 20.00, stock in Unit'
  );
  // The pages, mounted (#58; was: ApprovalDetail, BatchDetail,
  // DocumentPage and useEntered read as text, here and in r14/r16): the
  // approval shows the line as entered, signed when its snapshot carries
  // it (shape 3), else labelled not signed; the document page shows its
  // own line as entered, never labelled as approval content.
  const enteredOn = async (
    page: string,
    at: string,
    props: Record<string, unknown>
  ) => {
    const m = await mountApp(page, at, props);
    for (let i = 0; i < 40 && !m.byTest('item-entered').length; i++)
      await settle(2);
    const out = m
      .byTest('item-entered')
      .map((n): [string, string] => [
        String(n.props['data-signed']),
        textOf(n).replace(/\s+/g, ' ').trim(),
      ]);
    m.unmount();
    return out;
  };
  const a14 = await approvalOf();
  const signedSnap = (
    (a14.snapshot as { items: Record<string, unknown>[] }).items ?? []
  ).every((x) => 'transferUnit' in x);
  const onApproval = await enteredOn(
    'ApprovalDetail.vue',
    `/a/${req.approval.id}`,
    {
      id: String(req.approval.id),
    }
  );
  const onDocument = await enteredOn(
    'DocumentPage.vue',
    `/doc/SalesInvoice/${invoice}`,
    { schemaName: 'SalesInvoice', name: invoice }
  );
  const printPage = await mountApp(
    'DocumentPage.vue',
    `/doc/SalesInvoice/${invoice}`,
    {
      schemaName: 'SalesInvoice',
      name: invoice,
    }
  );
  for (let i = 0; i < 40 && !printPage.byTest('print-send').length; i++)
    await settle(2);
  t.equal(
    printPage
      .byTest('print-send')
      .map((n) => textOf(n).trim())
      .join(''),
    translate('en', 'print.draft'),
    `the draft invoice's page offers Print, saying it prints the draft (${invoice})`
  );
  printPage.unmount();
  const asEntered = (key: string) =>
    translate('en', key, {
      entered: translate('en', 'unit.line', {
        quantity: '2',
        unit: 'UICase',
        rate: '20.00',
      }),
      stock: '',
    }).split(':')[0];
  t.deepEqual(
    [
      onApproval.length,
      onApproval[0]?.[1].startsWith(
        asEntered(signedSnap ? 'unit.asEntered' : 'unit.asEnteredUnsigned')
      ),
      onApproval[0]?.[1].includes('UICase'),
      onDocument.length,
      onDocument[0]?.[1].startsWith(asEntered('unit.asEntered')),
    ],
    [1, true, true, 1, true],
    `the approval page shows the line as entered (${
      signedSnap ? 'signed, shape 3' : 'not signed, from the live draft'
    }): "${
      onApproval[0]?.[1]
    }"; the document page, as entered, not labelled as approval content`
  );
  t.equal(
    (await liveDoc()).quote,
    q1.name,
    'the invoice links back to its quote'
  );
  await agentTool('update_draft_invoice', {
    idempotencyKey: key('r14-upd'),
    schemaName: 'SalesInvoice',
    name: invoice,
    items: [
      { item: 'UI Bottled Water', unit: 'UICase', quantity: 3, tax: null },
    ],
  }).catch(() => null);
  const after = await enteredNow();
  const changed =
    (await liveDoc()).contentHash !== (await approvalOf()).contentHash;
  // After the change, the approval page (an older snapshot) shows no line
  // as entered from the live draft; a signed snapshot keeps its own.
  const afterOnApproval = await enteredOn(
    'ApprovalDetail.vue',
    `/a/${req.approval.id}`,
    { id: String(req.approval.id) }
  );
  t.equal(
    afterOnApproval.length,
    signedSnap ? 1 : changed ? 0 : 1,
    `the approval page after the draft changed: ${
      signedSnap
        ? 'the signed line as entered still shown (it is what was approved)'
        : 'no live line shown as entered'
    }`
  );
  t.ok(
    !changed || after.every((e) => e === null),
    `the draft changed after the request (hash ${
      changed ? 'differs' : 'same'
    }): no entered unit`
  );

  // Month end: the check, close, refuse a short reopening, reopen; history.
  const gate = async (method: string, tk?: string) =>
    (
      await fetch(`${server!.url}/api/approvals/period-lock`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(tk ? { authorization: `Bearer ${tk}` } : {}),
        },
        ...(method === 'POST'
          ? { body: JSON.stringify(lockBody(null, '2026-10-31', 'Agent', 'x')) }
          : {}),
      })
    ).status;
  t.deepEqual(
    [
      await gate('GET'),
      await gate('POST'),
      await gate('GET', AGENT_TOKEN),
      await gate('POST', AGENT_TOKEN),
    ],
    [401, 401, 403, 403],
    'the lock: no token 401, the agent token 403'
  );
  const lockNow = async () => (await api.periodLock(APPROVER_TOKEN)).periodLock;
  const before = await lockNow();
  t.equal(before.lockDate, null, 'not closed to start with');
  const oct = (
    await api.view<{ periodClose: PeriodCloseCheck }>(
      APPROVER_TOKEN,
      'period-close',
      {
        from: '2026-10-01',
        to: '2026-10-31',
      }
    )
  ).periodClose;
  t.ok(
    !oct.ready && checkItems(oct).find((i) => i.key === 'drafts')!.count >= 1,
    `October: not ready, drafts open (${oct.drafts.count})`
  );
  const closed = await api.setPeriodLock(
    APPROVER_TOKEN,
    lockBody(before.lockDate, '2026-10-31', 'Demo Approver', 'October reported')
  );
  t.deepEqual(
    [closed.changed, closed.action, closed.after, closed.periodLock.lockDate],
    [true, 'lock', '2026-10-31', '2026-10-31'],
    'closed up to 31 October, as the Human'
  );
  t.notOk(
    'history' in closed.periodLock,
    "the POST answer's lock has no history: the page reads it again (GET)"
  );
  // #58: the page reading the lock again after a change is checked on the
  // mounted month-end page ("ui r14: month end, quotes and the entered unit").
  const shortReason = await api
    .setPeriodLock(
      APPROVER_TOKEN,
      lockBody('2026-10-31', null, 'Demo Approver', 'oops')
    )
    .then(() => 'ok')
    .catch((e: ApiError) => `${e.status} ${e.code}`);
  t.equal(
    lockReasonIssue(lockChange('2026-10-31', null), 'oops'),
    'close.issue.reopenReason',
    'the page refuses a short reopening reason first'
  );
  t.notEqual(shortReason, 'ok', `and the core refuses it too (${shortReason})`);
  const reopened = await api.setPeriodLock(
    APPROVER_TOKEN,
    lockBody('2026-10-31', null, 'Demo Approver', 'reopened after the UI test')
  );
  t.deepEqual(
    [reopened.action, reopened.after, (await lockNow()).lockDate],
    ['reopen', null, null],
    'reopened: no lock'
  );
  const hist = historyPage((await lockNow()).history, 2).rows;
  t.deepEqual(
    hist.map((h) => [
      h.action,
      h.before,
      h.after,
      h.approverId,
      h.approverKind,
    ]),
    [
      ['reopen', '2026-10-31', null, 'Demo Approver', 'human'],
      ['lock', null, '2026-10-31', 'Demo Approver', 'human'],
    ],
    'the history, newest first, with who and from → to'
  );

  // The approver action log, a page at a time.
  const one = await api.approverActions(APPROVER_TOKEN, 1);
  const three = await api.approverActions(APPROVER_TOKEN, 3);
  t.ok(
    one.actions.length === 1 &&
      three.actions.length <= 3 &&
      three.actions[0].id === one.actions[0].id,
    `the log takes a limit, newest first (${three.actions.length} of 3)`
  );
  t.end();
});

test('ui r16: a signed unit, printing and the print gate, on a real server', async (t) => {
  // An invoice in cases (the r14 test made the item, the unit and the customer).
  const inv = await agentTool('create_draft_sales_invoice', {
    idempotencyKey: key('r16-inv'),
    party: 'UI Quote Customer',
    date: '2026-10-12',
    items: [
      {
        item: 'UI Bottled Water',
        unit: 'UICase',
        quantity: 3,
        rate: '20.00',
        tax: null,
      },
    ],
  });
  const req = await agentTool('request_approval', {
    idempotencyKey: key('r16-req'),
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const a = (await api.getApproval(APPROVER_TOKEN, String(req.approval.id)))
    .approval;
  const items = (a.snapshot as { items: Record<string, unknown>[] }).items;
  t.deepEqual(
    [
      isSignedShape(items[0]),
      items[0].transferUnit,
      items[0].transferQuantity,
      items[0].unitConversionFactor,
    ],
    [true, 'UICase', '3', '24'],
    '#51: the approval snapshot carries the unit as entered'
  );
  t.deepEqual(
    signedEnteredUnits(items, ['Unit']).map(
      (e) => e && [e.quantity, e.unit, e.rate, e.signed]
    ),
    [[3, 'UICase', '20.00', true]],
    'read from the snapshot: 3 UICase at 20.00, signed'
  );

  // Printing: the draft, watermarked; nothing else printable; the gate.
  const p = (
    await api.view<{ print: PrintResult }>(
      APPROVER_TOKEN,
      `print/SalesInvoice/${encodeURIComponent(inv.name)}`
    )
  ).print;
  const bytes = pdfBytes(p.pdfBase64);
  t.deepEqual(
    [
      isPdf(bytes),
      bytes.length === p.bytes,
      p.watermark,
      p.pages >= 1,
      /DRAFT/.test(p.fileName),
    ],
    [true, true, 'DRAFT', true, true],
    `a draft prints, watermarked (${p.fileName}, ${p.bytes} bytes)`
  );
  const refused = async (route: string, tk?: string) =>
    (
      await fetch(`${server!.url}/api/view/${route}`, {
        headers: tk ? { authorization: `Bearer ${tk}` } : {},
      })
    ).status;
  t.deepEqual(
    [
      await refused(`print/SalesInvoice/${encodeURIComponent(inv.name)}`),
      await refused(
        `print/SalesInvoice/${encodeURIComponent(inv.name)}`,
        AGENT_TOKEN
      ),
      await refused('print/JournalEntry/JV-0001', APPROVER_TOKEN),
      await refused('print/SalesInvoice/SINV-404404', APPROVER_TOKEN),
    ],
    [401, 403, 400, 404],
    'print: no token 401, the agent token 403, a journal entry 400, an unknown invoice 404'
  );

  // #58: the batch page's unit as entered, mounted (was: BatchDetail read
  // as text for fetchEntered and entered-on-approval). A batch of one
  // invoice in cases: opened, its line as entered, signed. The same batch
  // given as an older snapshot (no unit in it): the live unit, labelled
  // on an approval as not signed.
  const binv = await agentTool('create_draft_sales_invoice', {
    idempotencyKey: key('r16-binv'),
    party: 'UI Quote Customer',
    date: '2026-10-13',
    items: [
      {
        item: 'UI Bottled Water',
        unit: 'UICase',
        quantity: 3,
        rate: '20.00',
        tax: null,
      },
    ],
  });
  const b16 = (
    await agentTool('request_batch_approval', {
      idempotencyKey: key('r16-batch'),
      documents: [{ schemaName: 'SalesInvoice', name: binv.name }],
    })
  ).batch as Batch;
  const older = (b: Batch): Batch => ({
    ...b,
    items: (b.items ?? []).map((i) => {
      const snap = i.snapshot as { items?: Record<string, unknown>[] };
      return {
        ...i,
        snapshot: {
          ...snap,
          items: (snap.items ?? []).map((x) => {
            const rest = { ...x };
            delete rest.transferUnit;
            delete rest.transferQuantity;
            delete rest.unitConversionFactor;
            return rest;
          }),
        },
      };
    }),
  });
  const batchEntered = async (asOlder: boolean) => {
    const m = await mountApp(
      'BatchDetail.vue',
      `/a/${b16.id}`,
      { id: b16.id },
      asOlder
        ? {
            'lib/useApi': {
              api: {
                ...api,
                getBatch: async (tk: string, id: string) => {
                  const out = await api.getBatch(tk, id);
                  return { ...out, batch: older(out.batch) };
                },
              },
              token: () => APPROVER_TOKEN,
              handleError: String,
            },
          }
        : {}
    );
    try {
      for (let i = 0; i < 40 && !m.where('aria-expanded', false).length; i++)
        await settle(2);
      await m.clickWhere('aria-expanded', false);
      for (let i = 0; i < 40 && !m.byTest('item-entered').length; i++)
        await settle(2);
      return m
        .byTest('item-entered')
        .map((n) => [
          String(n.props['data-signed']),
          textOf(n).replace(/\s+/g, ' ').trim(),
        ]);
    } finally {
      m.unmount();
    }
  };
  const label16 = (k: string) =>
    translate('en', k, {
      entered: translate('en', 'unit.line', {
        quantity: '3',
        unit: 'UICase',
        rate: '20.00',
      }),
      stock: '',
    }).split(' (')[0];
  const signedB = await batchEntered(false);
  const olderB = await batchEntered(true);
  t.deepEqual(
    [
      signedB.length,
      signedB[0]?.[0],
      signedB[0]?.[1].startsWith(label16('unit.asEntered')),
      olderB.length,
      olderB[0]?.[0],
      olderB[0]?.[1].startsWith(label16('unit.asEnteredUnsigned')),
    ],
    [1, 'true', true, 1, 'false', true],
    `the batch page, its invoice opened: the line as entered, signed ("${signedB[0]?.[1]}"); from an older snapshot, the live unit, labelled on an approval as not signed ("${olderB[0]?.[1]}")`
  );
  await api.decide(APPROVER_TOKEN, b16.id, {
    decision: 'reject',
    approverId: 'Demo Approver',
    reason: 'r16 batch page check done',
  });
  t.end();
});

test('ui #26: the chart figures equal the views on a real server', async (t) => {
  // Two months of bank movements (Bank against Cash), approved and posted
  // the usual way, so the month-end balances have lines to come from.
  const fyo = getFyo();
  const names: string[] = [];
  for (const [date, debit, credit] of [
    ['2026-03-10', '500.00', '0.00'],
    ['2026-05-20', '0.00', '120.25'],
  ] as const) {
    const je = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date,
      userRemark: `chart bank ${date}`,
      accounts: [
        { account: 'Bank', debit: fyo.pesa(debit), credit: fyo.pesa(credit) },
        { account: 'Cash', debit: fyo.pesa(credit), credit: fyo.pesa(debit) },
      ],
    });
    await je.sync();
    names.push(je.name as string);
  }
  const batch = await requestBatch(names);
  await api.decide(APPROVER_TOKEN, batch.id, {
    decision: 'approve',
    approverId: 'Demo Approver',
    reason: 'chart test',
  });
  await agentTool('submit_batch', {
    idempotencyKey: key('submit'),
    batchId: batch.id,
  });

  const { company } = await api.view<{ company: CompanyView }>(
    APPROVER_TOKEN,
    'company'
  );
  const range = fiscalYearToDate(
    company.fiscalYearStart,
    company.fiscalYearEnd,
    '2026-12-31'
  )!;
  t.ok(range, `the range ${range.from}..${range.to}`);
  const { profitAndLoss: pl } = await api.view<{
    profitAndLoss: ProfitAndLoss;
  }>(APPROVER_TOKEN, 'profit-and-loss', { ...range, periodicity: 'monthly' });
  const pm = profitMonths(pl);
  t.equal(pm.months.length, pl.periods.length, `${pm.months.length} months`);
  const { accounts } = await api.view<{ accounts: { account: string }[] }>(
    APPROVER_TOKEN,
    'bank'
  );
  const ledgers = await Promise.all(
    accounts.map(
      async (a) =>
        (
          await api.view<{ ledger: LedgerView }>(APPROVER_TOKEN, 'ledger', {
            account: a.account,
            ...range,
          })
        ).ledger
    )
  );
  const cash = cashMonths(pm.months, ledgers);
  let checked = 0;
  for (const [i, m] of pm.months.entries())
    for (const [j, a] of accounts.entries()) {
      const at = (
        await api.view<{ ledger: LedgerView }>(APPROVER_TOKEN, 'ledger', {
          account: a.account,
          from: range.from,
          to: m.toDate,
        })
      ).ledger;
      if (cash.byAccount[i][j] !== at.closingBalance)
        t.fail(
          `${a.account} at ${m.toDate}: ${cash.byAccount[i][j]} ≠ ${at.closingBalance}`
        );
      checked++;
    }
  t.pass(
    `${checked} month-end balances equal the ledger view asked for that day`
  );
  t.ok(
    ledgers.some((l) => l.lines.length >= 2),
    'with a bank account that has lines'
  );
  const bankAt = cash.accounts.indexOf('Bank');
  t.deepEqual(
    ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map(
      (label) =>
        cash.byAccount[pm.months.findIndex((m) => m.label === label)][bankAt]
    ),
    ['0.00', '500.00', '500.00', '379.75', '379.75'],
    'Bank: nothing, then 500 from March, 379.75 from May'
  );
  for (const route of ['profit-and-loss', 'ledger']) {
    const res = await fetch(
      `${server!.url}/api/view/${route}?${new URLSearchParams(
        route === 'ledger' ? { account: accounts[0].account, ...range } : range
      )}`,
      { headers: { authorization: `Bearer ${AGENT_TOKEN}` } }
    );
    t.equal(res.status, 403, `${route}: the agent token, 403`);
    await res.arrayBuffer();
  }
  t.end();
});

test('ui r20: the register and schedules views answer in the shape the pages read (#37 #38)', async (t) => {
  const fa = await api.view<{ fixedAssets: FixedAssetRegister }>(
    APPROVER_TOKEN,
    'fixed-assets',
    { asOf: '2026-06-30' }
  );
  const al = await api.view<{ allocations: AllocationsView }>(
    APPROVER_TOKEN,
    'allocations',
    { asOf: '2026-06-30' }
  );
  t.deepEqual(
    [
      Object.keys(fa.fixedAssets).sort(),
      Object.keys(fa.fixedAssets.totals).sort(),
      Object.keys(fa.fixedAssets.ledger).sort(),
      Object.keys(al.allocations).sort(),
    ],
    [
      ['asOf', 'assets', 'ledger', 'totals'],
      ['accumulatedDepreciation', 'cost', 'netBookValue'],
      ['accumulatedDepreciationAccounts', 'assetAccounts', 'ties'],
      ['asOf', 'ledger', 'schedules', 'ties'],
    ],
    'the real views: the fields the pages read'
  );
  const agent = await fetch(
    `${server!.url}/api/view/fixed-assets?asOf=2026-06-30`,
    {
      headers: { authorization: `Bearer ${AGENT_TOKEN}` },
    }
  );
  t.equal(agent.status, 403, 'the agent token: 403');
  await agent.arrayBuffer();
  t.end();
});

test('ui r20: the loyalty, pricing and lead views answer in the shape the pages read (#13 #15 #16)', async (t) => {
  const lp = await api.view<Record<string, Record<string, unknown>>>(
    APPROVER_TOKEN,
    'loyalty-programs',
    { includeDisabled: 'true' }
  );
  const pr = await api.view<Record<string, Record<string, unknown>>>(
    APPROVER_TOKEN,
    'pricing-rules',
    { includeDisabled: 'true' }
  );
  const cc = await api.view<Record<string, Record<string, unknown>>>(
    APPROVER_TOKEN,
    'coupon-codes',
    { includeDisabled: 'true' }
  );
  t.deepEqual(
    [
      Object.keys(lp.loyaltyPrograms).sort(),
      Object.keys(pr.pricingRules).sort(),
      Object.keys(cc.couponCodes).sort(),
    ],
    [
      ['count', 'loyaltyPrograms'],
      ['count', 'pricingRules'],
      ['count', 'couponCodes'],
    ],
    'each list as { count, <list> }, as the pages read it'
  );
  const lead = await api
    .view(APPROVER_TOKEN, 'leads/No such lead (sample)')
    .catch((e) => e);
  t.equal((lead as ApiError).status, 404, 'an unknown lead: 404');
  // agent-dev (lead's agent-task team-2ff3a3cb): the view takes ?asOf now,
  // as get_customer_loyalty does. The page can give it a date field.
  const loyaltyAt = async (asOf: string) => {
    const res = await fetch(
      `${server!.url}/api/view/customer-loyalty/${encodeURIComponent(
        'Anyone'
      )}?asOf=${asOf}`,
      { headers: { authorization: `Bearer ${APPROVER_TOKEN}` } }
    );
    const body = (await res.json()) as { code?: string; error?: string };
    return [res.status, body.code, /asOf/.test(body.error ?? '')];
  };
  t.deepEqual(
    await loyaltyAt('2026-11-29'),
    [404, 'NOT_FOUND', false],
    'customer-loyalty takes ?asOf: past the query, an unknown customer is a 404'
  );
  t.deepEqual(
    await loyaltyAt('29-11-2026'),
    [400, 'VALIDATION_ERROR', true],
    'and a date not in YYYY-MM-DD is refused on asOf'
  );
  t.end();
});

test('ui r23: every document type in words, en/vi/pl; nothing shows a schema name raw (#1)', async (t) => {
  const src = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  // The document route's types, read from source (agent-tools/approvals.ts
  // POSTABLE_SCHEMAS, what GET /api/view/document/:schemaName accepts), and
  // the quote's (agent-tools/tools/quotes.ts SALES_QUOTE).
  const postable = [
    ...(
      /export const POSTABLE_SCHEMAS = \[([^\]]*)\]/.exec(
        src('agent-tools/approvals.ts')
      )?.[1] ?? ''
    ).matchAll(/'(\w+)'/g),
  ].map((m) => m[1]);
  const quote = /export const SALES_QUOTE = '(\w+)'/.exec(
    src('agent-tools/tools/quotes.ts')
  )?.[1];
  // #47: the orders' types (agent-tools/tools/orders.ts SALES_ORDER and
  // PURCHASE_ORDER, ModelNameEnum names), which never post.
  const orderTools = src('agent-tools/tools/orders.ts');
  const orders = ['SALES_ORDER', 'PURCHASE_ORDER'].map(
    (c) =>
      new RegExp(`export const ${c} = ModelNameEnum\\.(\\w+)`).exec(
        orderTools
      )?.[1]
  );
  t.ok(
    postable.length >= 7 && quote && orders.every(Boolean),
    'the route types, the quote and the orders were read'
  );
  t.deepEqual(
    [...ORDER_SCHEMAS],
    orders,
    'the order pages know the tools’ two order types'
  );
  t.deepEqual(
    [...DOCUMENT_SCHEMAS],
    postable,
    'the UI links every type the document route serves (stock documents too)'
  );
  t.deepEqual(
    [...NAMED_TYPES],
    [...postable, quote, ...orders],
    'every one of them, the quote and the orders have a name'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      documentTypeKeys()
        .filter((k) => !TABLES[lang][k])
        .map((k) => `${lang}: ${k}`)
    ),
    [],
    'every name, return, direction and movement type has words in en, vi and pl'
  );

  // Refined by the document's own fields; unknown: as given.
  const en = (k: string) => translate('en', k);
  const vi = (k: string) => translate('vi', k);
  t.deepEqual(
    [
      documentTypeName(en, 'SalesInvoice', {}),
      documentTypeName(en, 'SalesInvoice', { isReturn: true }),
      documentTypeName(en, 'PurchaseInvoice', { returnAgainst: 'PINV-1001' }),
      documentTypeName(en, 'Payment', { paymentType: 'Receive' }),
      documentTypeName(en, 'Payment', { paymentType: 'Pay' }),
      documentTypeName(en, 'Payment'),
      documentTypeName(en, 'JournalEntry'),
      documentTypeName(en, 'StockMovement', {
        movementType: 'MaterialReceipt',
      }),
      documentTypeName(en, 'StockMovement', { movementType: 'Repack' }),
      documentTypeName(en, 'Shipment'),
      documentTypeName(en, 'PurchaseReceipt'),
      documentTypeName(en, 'SalesQuote'),
    ],
    [
      'Sales invoice',
      'Credit note',
      'Debit note',
      'Payment received',
      'Payment made',
      'Payment',
      'Journal entry',
      'Material receipt',
      'Stock movement',
      'Shipment',
      'Purchase receipt',
      'Quote',
    ],
    'en: by type, return, direction and movement type'
  );
  t.deepEqual(
    [
      documentTypeName(vi, 'SalesInvoice', {}),
      documentTypeName(vi, 'Payment', { paymentType: 'Receive' }),
      documentTypeName(vi, 'Payment', { paymentType: 'Pay' }),
      documentTypeName(vi, 'JournalEntry'),
      documentTypeName(vi, 'PurchaseReceipt'),
      documentTypeName(vi, 'StockMovement', { movementType: 'MaterialIssue' }),
    ],
    [
      'Hóa đơn bán hàng',
      'Phiếu thu',
      'Phiếu chi',
      'Bút toán',
      'Phiếu nhập kho mua hàng',
      'Phiếu xuất kho',
    ],
    'vi: the usual accounting names'
  );
  t.deepEqual(
    [
      documentTypeKey('Lead'),
      documentTypeName(en, 'Lead'),
      documentTypeName(en, null),
    ],
    [null, 'Lead', ''],
    'a type without a name keeps its schema name'
  );
  t.deepEqual(
    referenceLink('Shipment', 'SHPM-1001'),
    { name: 'document', params: { schemaName: 'Shipment', name: 'SHPM-1001' } },
    'a reference to a stock document links to its page'
  );
  t.ok(
    ledgerProblems(
      {
        account: 'x',
        openingBalance: '0.00',
        closingBalance: '0.00',
        totals: { debit: '0.00', credit: '0.00' },
        lines: [
          {
            date: '2026-04-01',
            referenceType: 'StockMovement',
            referenceName: 'SMOV-1001',
            debit: '1.00',
            credit: '0.00',
            balance: '5.00',
          },
        ],
      } as unknown as Parameters<typeof ledgerProblems>[0],
      (s) => documentTypeName(en, s)
    ).some((p) => p.params.doc === 'Stock movement SMOV-1001'),
    'a ledger problem names its document in words'
  );

  // Nothing shows a schema name raw: every {{ … }} in ui/src that reads a
  // schemaName or referenceType does so through typeName(…), and no text is
  // built as `${x.schemaName} ${x.name}` (keys and addresses apart).
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(vue|ts)$/.test(e.name)) files.push(f);
    }
  };
  walk(path.join(root, 'ui', 'src'));
  const raw: string[] = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    const rel = path.relative(root, f);
    for (const m of s.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      // A comparison (`x.schemaName === 'Shipment'`) shows nothing.
      const shown = m[1].replace(
        /\.(schemaName|referenceType)\s*[!=]==/g,
        ' compared'
      );
      if (
        /\b(schemaName|referenceType)\b/.test(shown) &&
        !/[tT]ypeName\(/.test(shown)
      )
        raw.push(`${rel}: {{${m[1].trim()}}}`);
    }
    for (const line of s.split('\n'))
      if (
        /\$\{[\w.!()?]*\.(schemaName|referenceType)\} \$\{/.test(line) &&
        !/:key=|encodeURIComponent/.test(line)
      )
        raw.push(`${rel}: ${line.trim()}`);
  }
  t.deepEqual(raw, [], 'no page shows a document type by its schema name');
  // #58: the pages mounted (was: GeneralLedger, BatchDetail, DocumentPage
  // and ApprovalDetail read as text). The view's list stays read from the
  // server's code (agent-tools/tools/statements.ts).
  const en23 = (k: string) => translate('en', k);
  const viewTypes = [
    ...(
      /export const GL_REFERENCE_TYPES = \[([^\]]*)\]/.exec(
        src('agent-tools/tools/statements.ts')
      )?.[1] ?? ''
    ).matchAll(/'(\w+)'/g),
  ].map((m) => m[1]);
  const viewOf = (name: string, payload: unknown) => ({
    'lib/useApi': {
      api: {
        ...api,
        view: (tk: string, n: string, q?: Record<string, string | undefined>) =>
          n === name || n.startsWith(`${name}/`)
            ? Promise.resolve(payload)
            : api.view(tk, n, q),
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  });
  const gl23 = await mountApp(
    'GeneralLedger.vue',
    '/gl',
    {},
    viewOf('general-ledger', viewFixture('statement-gl-page2.json'))
  );
  for (let i = 0; i < 40 && !gl23.byTest('gl-type').length; i++)
    await settle(2);
  const offered = allNodes(gl23.byTest('gl-type')[0] ?? gl23.root)
    .filter((n) => n.tag === 'option')
    .map((n) => [String(n.props.value), textOf(n).trim()]);
  gl23.unmount();
  t.deepEqual(
    offered.map(([v]) => v).filter(Boolean),
    viewTypes,
    'the general ledger filter offers the types the view accepts'
  );
  t.deepEqual(
    offered
      .filter(([v]) => v)
      .filter(
        ([v, label]) =>
          !documentTypeKey(v) || label !== documentTypeName(en23, v)
      ),
    [],
    'each in words'
  );
  // A batch's count by type, on the mounted batch page.
  const typed = {
    id: 'B-TYPES-23',
    kind: 'batch',
    action: 'post',
    batchHash: 'h',
    integrity: { ok: true },
    summary: {
      documents: 3,
      bySchema: { SalesInvoice: 1, JournalEntry: 2 },
      dateRange: { from: '2026-04-20', to: '2026-04-20' },
      accounts: [],
      totals: { debit: '1.00', credit: '1.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    status: 'pending',
    effectiveStatus: 'pending',
    lapsed: null,
    requestedBy: 'agent',
    requestedAt: '2026-04-20T09:00:00Z',
    requestReason: 'three documents',
    decision: null,
    posted: 0,
    documents: 3,
    items: [],
  };
  const bp23 = await mountApp(
    'BatchDetail.vue',
    `/a/${typed.id}`,
    { id: typed.id },
    {
      'lib/useApi': {
        api: {
          ...api,
          getBatch: async () => ({ batch: typed }),
          getBatchItems: async () => ({ batch: typed }),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const batchText = textOf(bp23.root).replace(/\s+/g, ' ');
  bp23.unmount();
  t.deepEqual(
    [
      batchText.includes(
        `${documentTypeName(en23, 'SalesInvoice')} × 1, ${documentTypeName(
          en23,
          'JournalEntry'
        )} × 2`
      ),
      /SalesInvoice|JournalEntry/.test(batchText),
    ],
    [true, false],
    "a batch's count by type names each type in words"
  );
  // The tab's title on the document and approval pages.
  const titleOf = async (
    page: string,
    at: string,
    props: Record<string, unknown>,
    mocks: Record<string, Record<string, unknown>> = {}
  ) => {
    const m = await mountApp(page, at, props, mocks);
    let title = '';
    for (let i = 0; i < 40; i++) {
      title =
        (globalThis as { document?: { title?: string } }).document?.title ?? '';
      if (/\d/.test(title)) break;
      await settle(2);
    }
    m.unmount();
    // The page's part, before the app's own name.
    return title.split(' · ')[0];
  };
  const docTitle = await titleOf(
    'DocumentPage.vue',
    '/doc/SalesInvoice/SINV-1001',
    { schemaName: 'SalesInvoice', name: 'SINV-1001' },
    viewOf('document', viewFixture('document-SalesInvoice-SINV-1001.json'))
  );
  const single = (await api.listApprovals(APPROVER_TOKEN)).approvals.find(
    (x) => x.schemaName === 'JournalEntry'
  );
  const apTitle = single
    ? await titleOf('ApprovalDetail.vue', `/a/${single.id}`, {
        id: String(single.id),
      })
    : '';
  t.deepEqual(
    [docTitle, apTitle],
    [
      `${documentTypeName(en23, 'SalesInvoice')} SINV-1001`,
      single ? `${documentTypeName(en23, 'JournalEntry')} ${single.name}` : '',
    ],
    'the document and approval pages title the tab with the type in words'
  );
  t.ok(single, `an approval of a journal entry to title (${single?.id})`);
  t.end();
});

test('ui r24: no tag the name already says; a payment type in words, rendered; the tab owned by a token (#1)', async (t) => {
  const en = (k: string) => translate('en', k);
  // 1. The batch line's tag: only what the document's name doesn't say.
  const line = (c: Record<string, unknown>) => {
    const sum = documentSummary(c as unknown as Snapshot, 'VND');
    const content = contentOf(c as unknown as Snapshot);
    return [documentTypeName(en, content.schemaName, content), sum.tag];
  };
  t.deepEqual(
    [
      line({
        schemaName: 'SalesInvoice',
        name: 'SINV-2',
        isReturn: true,
        returnAgainst: 'SINV-1',
        grandTotal: '-5.00',
      }),
      line({
        schemaName: 'PurchaseInvoice',
        name: 'PINV-2',
        isReturn: true,
        grandTotal: '-5.00',
      }),
      line({
        schemaName: 'Payment',
        name: 'PAY-1',
        paymentType: 'Receive',
        amount: '5.00',
      }),
      line({
        schemaName: 'Payment',
        name: 'PAY-2',
        paymentType: 'Pay',
        amount: '5.00',
      }),
      line({
        schemaName: 'StockMovement',
        name: 'SMOV-1',
        movementType: 'MaterialIssue',
        items: [],
      }),
    ],
    [
      ['Credit note', null],
      ['Debit note', null],
      ['Payment received', null],
      ['Payment made', null],
      ['Material issue', null],
    ],
    'a return, a direction, a movement type: said by the name, no tag'
  );
  t.deepEqual(
    line({
      action: 'cancel',
      document: {
        schemaName: 'SalesInvoice',
        name: 'SINV-2',
        isReturn: true,
        grandTotal: '-5.00',
      },
    }),
    ['Credit note', 'summary.cancel'],
    'a cancellation, which the name does not say, keeps its tag'
  );
  t.deepEqual(
    (['summary.return', 'summary.receive', 'summary.pay'] as const).filter(
      (k) => k in TABLES.en || k in TABLES.vi || k in TABLES.pl
    ),
    [],
    'the dropped tags’ words are gone in every language'
  );

  // 2. A payment's type in words, on the rendered document.
  const html = await renderSfc(
    path.join(root, 'ui/src/components/DocumentContent.vue'),
    {
      snapshot: {
        schemaName: 'Payment',
        name: 'PAY-9',
        paymentType: 'Receive',
        party: 'Demo Customer',
        amount: '5.00',
        date: '2026-05-01',
      },
    }
  );
  const fields = html.replace(/<[^>]+>/g, '|');
  t.ok(
    fields.includes(en('paymentType.Receive')) &&
      !/\|\s*Receive\s*\|/.test(fields),
    'the payment type reads "Money in", not "Receive"'
  );

  // 3. The tab: two pages with the same title can't release each other's.
  const doc = { title: 'Pacioli Approvals' };
  const a = titleHold(doc, 'Pacioli Approvals');
  const b = titleHold(doc, 'Pacioli Approvals');
  a.set('Journal entry JV-1001');
  b.set('Journal entry JV-1001'); // the next page titles the tab at once
  a.release(); // the first page unmounts after
  t.equal(
    doc.title,
    'Journal entry JV-1001 · Pacioli',
    'the old page leaves the new page’s title (same text)'
  );
  b.release();
  t.equal(doc.title, 'Pacioli Approvals', 'the owner gives it back');
  a.release();
  t.equal(doc.title, 'Pacioli Approvals', 'a released page does nothing more');
  t.end();
});

test('ui r23 (r35): the tab title between titled pages; the list names a return; stock returns; payment type in words', async (t) => {
  // 1. A document page, then straight to an approval page (the new page
  // sets up before the old unmounts), then the list: the app's title.
  const doc = { title: 'Pacioli Approvals' };
  const app = doc.title;
  const a = titleHold(doc, app);
  a.set('Credit note SINV-1005');
  t.equal(
    doc.title,
    'Credit note SINV-1005 · Pacioli',
    'the document page titles the tab'
  );
  const b = titleHold(doc, app);
  b.set(null); // the approval page, still loading
  a.release(); // the document page unmounts after
  t.equal(
    doc.title,
    app,
    'the old page gives the tab back while the new one loads'
  );
  b.set('Credit note SINV-1005');
  t.equal(
    doc.title,
    'Credit note SINV-1005 · Pacioli',
    'the approval page titles it'
  );
  const c = titleHold(doc, app);
  c.set('Journal entry JV-1001'); // a third page loads before b unmounts
  b.release();
  t.equal(
    doc.title,
    'Journal entry JV-1001 · Pacioli',
    "an old page never wipes a newer page's title"
  );
  c.release();
  t.equal(doc.title, app, 'leaving the last titled page: the app’s title');
  // #58: by what it does (was: usePageTitle.ts read as text). A fresh
  // copy loads with the app's title in the tab; a page opened over another
  // page's title gives the tab back to the app's title, not that one.
  const g35 = globalThis as unknown as { document?: { title: string } };
  const doc35Before = g35.document;
  const titlePath = require.resolve('../src/lib/usePageTitle');
  const titleCached = require.cache[titlePath];
  let titleSeen: string[] = [];
  try {
    g35.document = { title: 'Pacioli Approvals (as loaded)' };
    delete require.cache[titlePath];
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fresh =
      require(titlePath) as typeof import('../src/lib/usePageTitle');
    g35.document.title = 'Another page · Pacioli';
    const titled = mountSfc(
      {
        setup() {
          fresh.usePageTitle(() => 'Journal entry JV-0035');
          return () => null;
        },
      },
      {}
    );
    const shown35 = g35.document.title;
    titled.unmount();
    titleSeen = [fresh.APP_TITLE, shown35, g35.document.title];
  } finally {
    g35.document = doc35Before;
    if (titleCached) require.cache[titlePath] = titleCached;
    else delete require.cache[titlePath];
  }
  t.deepEqual(
    titleSeen,
    [
      'Pacioli Approvals (as loaded)',
      'Journal entry JV-0035 · Pacioli',
      'Pacioli Approvals (as loaded)',
    ],
    "the app's title is read once, at load, never from the page before"
  );

  // 2. The approvals list names a single document as its page does.
  const credit = {
    id: 'APR-0003',
    schemaName: 'SalesInvoice',
    name: 'SINV-1005',
    action: 'submit',
    snapshot: {
      schemaName: 'SalesInvoice',
      name: 'SINV-1005',
      isReturn: true,
      returnAgainst: 'SINV-1001',
      date: '2026-05-02',
    },
    requestedBy: 'seed-agent',
    requestedAt: '2026-05-02T00:00:00Z',
    requestReason: 'x',
    status: 'pending',
    effectiveStatus: 'pending',
    decision: null,
    contentHash: 'x',
  } as unknown as Parameters<typeof listRows>[1][number];
  const w = listRows([], [credit])[0].what[0];
  const en = (k: string) => translate('en', k);
  t.equal(
    documentTypeName(en, w.schemaName, w.content),
    'Credit note',
    'the list: Credit note, as its page'
  );
  // #58: the list mounted (was: ApprovalList read as text).
  const list35 = await mountApp(
    'ApprovalList.vue',
    '/approvals',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          listBatches: async () => ({ batches: [] }),
          listApprovals: async () => ({ approvals: [credit] }),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  for (let i = 0; i < 40 && !textOf(list35.root).includes('SINV-1005'); i++)
    await settle(2);
  const listed35 = textOf(list35.root).replace(/\s+/g, ' ');
  list35.unmount();
  t.deepEqual(
    [
      listed35.includes('Credit note SINV-1005'),
      listed35.includes('Sales invoice SINV-1005'),
    ],
    [true, false],
    'the list names it from the row’s content'
  );

  // 3. A returned shipment or purchase receipt has its own name.
  t.deepEqual(
    [
      documentTypeName(en, 'Shipment', { isReturn: true }),
      documentTypeName(en, 'PurchaseReceipt', { returnAgainst: 'PREC-1001' }),
      documentTypeName((k) => translate('vi', k), 'Shipment', {
        isReturn: true,
      }),
    ],
    ['Sales return', 'Purchase return', 'Phiếu nhập kho hàng bán trả lại'],
    'a stock return: a sales or purchase return'
  );

  // 4. A payment's type field in words; an unknown value as given.
  t.deepEqual(
    [paymentTypeKey('Receive'), paymentTypeKey('Pay'), paymentTypeKey('Other')],
    ['paymentType.Receive', 'paymentType.Pay', null],
    'payment type: Receive and Pay have words'
  );
  // #58: rendered (was: DocumentContent read as text): the fixture's
  // payment (Receive), and one of an unknown type, shown as given.
  const pay35 = viewFixture('document-Payment-PAY-1001.json').document;
  const payText = async (snapshot: unknown) => {
    const m = await mountPart('DocumentContent.vue', { snapshot });
    const out = textOf(m.root).replace(/\s+/g, ' ');
    m.unmount();
    return out;
  };
  const received = await payText(pay35);
  const other = await payText({ ...pay35, paymentType: 'Other' });
  t.deepEqual(
    [
      pay35.paymentType,
      received.includes(en('paymentType.Receive')),
      /\bReceive\b/.test(received.replace(en('paymentType.Receive'), '')),
      other.includes('Other'),
    ],
    ['Receive', true, false, true],
    `the document shows the payment type in words ("${en(
      'paymentType.Receive'
    )}"); an unknown one as given`
  );
  t.end();
});

test('ui r22 (r33): every status a document view gives has words; the page shows a stock draft its posting', async (t) => {
  const src = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const body = (f: string, fn: string) => {
    const s = src(f);
    const i = s.indexOf(`function ${fn}(`);
    return i < 0 ? '' : s.slice(i, s.indexOf('\n}\n', i));
  };
  // The statuses the document view's serializers give (viewHttp.ts
  // /api/view/document): the `status:` line of each, and docStatus's returns.
  const fromStatusLine = (code: string) =>
    [
      ...(/\n\s*status: ([^\n]*)/.exec(code)?.[1] ?? '').matchAll(/'(\w+)'/g),
    ].map((m) => m[1]);
  const given = new Set([
    ...fromStatusLine(
      body('agent-tools/tools/stock.ts', 'serializeStockDocument')
    ),
    ...fromStatusLine(body('agent-tools/helpers.ts', 'serializeJournalEntry')),
    ...fromStatusLine(
      body('agent-tools/tools/payments.ts', 'serializePaymentDoc')
    ),
    ...[
      ...body('agent-tools/helpers.ts', 'docStatus').matchAll(/return [^;]*/g),
    ].flatMap((m) => [...m[0].matchAll(/'(\w+)'/g)].map((x) => x[1])),
  ]);
  t.ok(given.has('Posted') && given.has('Paid'), 'the serializers were read');
  t.deepEqual(
    [...given].filter((s) => !documentStatusKey(s)).sort(),
    [],
    'every status a document view gives has a key (the stock view says Posted)'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).flatMap((lang) =>
      [...given]
        .map((s) => documentStatusKey(s) as string)
        .filter((k) => !TABLES[lang][k])
        .map((k) => `${lang}: ${k}`)
    ),
    [],
    'and words in en, vi and pl'
  );
  t.deepEqual(
    [
      documentStatusKey('Posted'),
      documentStatusKey('Submitted'),
      documentStatusKey('Saved'),
    ],
    ['docStatus.Submitted', 'docStatus.Submitted', null],
    'Posted reads as posted; an unknown status has no key (shown as given)'
  );
  t.equal(TABLES.en['docStatus.Submitted'], 'Posted', 'en: Posted');

  // The pages read a status through its key, never `docStatus.${…}` raw
  // (#58: mounted; was: DocumentPage and QuoteDetail read as text):
  // "Posted" in its words, an unknown status as given.
  const sinv33 = viewFixture('document-SalesInvoice-SINV-1001.json');
  const docPage33 = async (document: Record<string, unknown>) => {
    const m = await mountApp(
      'DocumentPage.vue',
      `/doc/${document.schemaName}/${document.name}`,
      { schemaName: document.schemaName, name: document.name },
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n.startsWith('document/')
                ? Promise.resolve({ ...sinv33, document })
                : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    for (let i = 0; i < 40 && !m.byTest('doc-status').length; i++)
      await settle(2);
    const out = {
      status: m
        .byTest('doc-status')
        .map((n) => textOf(n).trim())
        .join(''),
      lines: m.byTest('lines').length,
    };
    m.unmount();
    return out;
  };
  const posted33 = await docPage33({ ...sinv33.document, status: 'Posted' });
  const saved33 = await docPage33({ ...sinv33.document, status: 'Saved' });
  const quotes33 = (
    await api.view<{ quotes: QuotesView }>(APPROVER_TOKEN, 'quotes', {})
  ).quotes.quotes;
  let quoteStatuses: string[] = [];
  if (quotes33[0]) {
    const real = (
      await api.view<{ quote: QuoteView }>(
        APPROVER_TOKEN,
        `quotes/${encodeURIComponent(quotes33[0].name)}`
      )
    ).quote;
    const qp = await mountApp(
      'QuoteDetail.vue',
      `/quotes/${encodeURIComponent(real.name)}`,
      { name: real.name },
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n.startsWith('quotes/')
                ? Promise.resolve({
                    quote: {
                      ...real,
                      invoices: [
                        {
                          name: 'SINV-9033',
                          date: '2026-05-01',
                          grandTotal: '1.00',
                          status: 'Posted',
                        },
                        {
                          name: 'SINV-9034',
                          date: '2026-05-02',
                          grandTotal: '1.00',
                          status: 'Saved',
                        },
                      ],
                    },
                  })
                : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    for (let i = 0; i < 40 && !textOf(qp.root).includes('SINV-9034'); i++)
      await settle(2);
    quoteStatuses = allNodes(qp.root)
      .filter((n) => n.tag === 'li' && /SINV-903[34]/.test(textOf(n)))
      .map((n) =>
        textOf(n.children.filter((c) => c.tag === 'span').slice(-1)[0]).trim()
      );
    qp.unmount();
  }
  t.deepEqual(
    [posted33.status, saved33.status, quoteStatuses],
    [
      TABLES.en['docStatus.Submitted'],
      'Saved',
      [TABLES.en['docStatus.Submitted'], 'Saved'],
    ],
    'the document page and the quote page read the status through documentStatusKey: Posted in words, an unknown status as given'
  );
  // A stock draft shows what it would post as lines (verifier-2's r33
  // note): the page's lines table for a draft shipment, none once posted;
  // an invoice shows none.
  const ship33 = {
    schemaName: 'Shipment',
    name: 'SHP-0033',
    date: '2026-05-03',
    party: 'Demo Customer',
    status: 'Draft',
    submitted: false,
    cancelled: false,
    items: [],
    ledgerEntries: [],
    posting: [
      { account: '632', debit: '10.00', credit: '0.00' },
      { account: '1561', debit: '0.00', credit: '10.00' },
    ],
  };
  const draftShip = await docPage33(ship33);
  const postedShip = await docPage33({
    ...ship33,
    status: 'Posted',
    submitted: true,
  });
  t.deepEqual(
    [draftShip.lines, postedShip.lines, posted33.lines],
    [1, 0, 0],
    'the document page shows a stock draft its posting as lines'
  );
  t.end();
});

test('ui r22: the stock views answer in the shape the pages read (#18)', async (t) => {
  const asOf = { asOf: '2026-06-30' };
  const bal = await api.view<{ stockBalance: StockBalanceView }>(
    APPROVER_TOKEN,
    'stock-balance',
    asOf
  );
  const led = await api.view<{ stockLedger: StockLedgerView }>(
    APPROVER_TOKEN,
    'stock-ledger',
    { toDate: '2026-06-30' }
  );
  const tie = await api.view<{ stockValueTie: StockValueTie }>(
    APPROVER_TOKEN,
    'stock-value-tie',
    asOf
  );
  t.deepEqual(
    [
      Object.keys(bal.stockBalance).sort(),
      Object.keys(led.stockLedger).sort(),
      Object.keys(tie.stockValueTie).sort(),
    ],
    [
      ['asOf', 'rows', 'total', 'valuationMethod'],
      ['count', 'entries', 'fromDate', 'toDate'],
      ['accounts', 'asOf', 'difference', 'ledger', 'stockValue', 'ties'],
    ],
    'the real views: the fields the pages read'
  );
  const bad = await api
    .view(APPROVER_TOKEN, 'stock-balance', {
      asOf: '2026-06-30',
      item: 'No such item (sample)',
    })
    .catch((e) => e);
  t.deepEqual(
    Object.keys(viewFieldIssues(bad) ?? {}),
    ['item'],
    'an unknown item is refused on its field, as the page says it'
  );
  const agent = await fetch(
    `${server!.url}/api/view/stock-value-tie?asOf=2026-06-30`,
    {
      headers: { authorization: `Bearer ${AGENT_TOKEN}` },
    }
  );
  t.equal(agent.status, 403, 'the agent token: 403');
  await agent.arrayBuffer();
  t.end();
});

test('ui r26 (#36): source files on a real server: shown with the token only, stale once replaced, markup refused, XML and CSV saved', async (t) => {
  // tools-dev's routes (master 08fddae1), as the page calls them. Every file
  // is made up here (shared rule 9).
  const pdf = (text: string) =>
    Buffer.from(
      `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% ${text}\ntrailer << /Root 1 0 R >>\n%%EOF\n`
    );
  const FILES = {
    a: pdf('sample A (made up)'),
    b1: pdf('sample B, version 1 (made up)'),
    b2: pdf('sample B, version 2 (made up)'),
    xml: Buffer.from(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice><Number>SAMPLE-2</Number><Total>2200</Total></Invoice>\n'
    ),
    csv: Buffer.from('line,item,amount\n1,Sample service,2200\n'),
  };
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  async function attachRaw(
    name: string,
    fileName: string,
    mediaType: string,
    bytes: Buffer
  ) {
    const res = await fetch(`${server!.url}/api/agent-tools/attach_source`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${AGENT_TOKEN}`,
      },
      body: JSON.stringify({
        idempotencyKey: key('attach'),
        agentId: 'ui-test-agent',
        reason: 'ui test',
        schemaName: 'JournalEntry',
        name,
        fileName,
        mediaType,
        contentBase64: bytes.toString('base64'),
      }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  }
  const attach = async (...a: Parameters<typeof attachRaw>) => {
    const r = await attachRaw(...a);
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    return r.body.result as { changed: boolean; sources: SourceFile[] };
  };

  const je1 = await draftJE('2026-03-10', '165.00', 'r26 source A');
  const je2 = await draftJE('2026-03-11', '2200.00', 'r26 source A-2');
  const je3 = await draftJE('2026-03-12', '88.00', 'r26 source B');
  await attach(je1, 'sample-A-001.pdf', 'application/pdf', FILES.a);
  await attach(je2, 'sample-A-002.xml', 'application/xml', FILES.xml);
  await attach(je2, 'sample-A-002.csv', 'text/csv', FILES.csv);
  await attach(je3, 'sample-B-001.pdf', 'application/pdf', FILES.b1);
  const batchA = await requestBatch([je1, je2]);
  const batchB = await requestBatch([je3]);
  const replaced = await attach(
    je3,
    'sample-B-001.pdf',
    'application/pdf',
    FILES.b2
  );
  t.ok(
    replaced.changed,
    'the PDF replaced under the same name after the request'
  );

  // The list the page reads.
  const listed = await api.view<{
    sources: SourceFile[];
    history: SourceHistory[];
  }>(APPROVER_TOKEN, `sources/JournalEntry/${encodeURIComponent(je2)}`);
  t.deepEqual(
    listed.sources.map((f) => [f.fileName, f.mediaType, f.bytes, f.sha256]),
    [
      ['sample-A-002.csv', 'text/csv', FILES.csv.length, sha(FILES.csv)],
      ['sample-A-002.xml', 'application/xml', FILES.xml.length, sha(FILES.xml)],
    ],
    'GET api/view/sources: { fileName, mediaType, bytes, sha256 } as the page types them'
  );
  t.ok(
    listed.history.length === 2 &&
      listed.history.every(
        (h) =>
          h.kind === 'SourceAttached' &&
          /^attach_source by ui-test-agent/.test(h.note ?? '')
      ) &&
      listed.sources.every((f) => attachedBy(f, listed.history) !== null),
    'its history names who attached each file (the page’s "Attached: …")'
  );

  // Batch A: current, its files signed; the PDF shown with the token.
  const a = (await api.getBatch(APPROVER_TOKEN, batchA.id)).batch;
  const item1 = a.items!.find((i) => i.name === je1)!;
  t.equal(a.effectiveStatus, 'pending', 'batch A: pending, not stale');
  t.deepEqual(
    signedSources(item1.snapshot)?.map((f) => f.sha256),
    [sha(FILES.a)],
    'batch A: the item’s snapshot signed the PDF (what the page lists as approved)'
  );
  const got = await api.sourceFile(APPROVER_TOKEN, sha(FILES.a));
  t.ok(
    Buffer.from(got.bytes).equals(FILES.a) &&
      got.mediaType === 'application/pdf' &&
      showAs('application/pdf', got.bytes) === 'pdf',
    'the PDF’s bytes with the token in the header, shown as a PDF'
  );
  const head = await get(`/api/view/source-file/${sha(FILES.a)}`, {
    authorization: `Bearer ${APPROVER_TOKEN}`,
  });
  t.ok(
    /^inline/.test(head.headers.get('content-disposition') ?? '') &&
      head.headers.get('x-content-type-options') === 'nosniff' &&
      /sandbox/.test(head.headers.get('content-security-policy') ?? '') &&
      head.headers.get('cache-control') === 'no-store',
    'served inline, nosniff, sandboxed, not cached'
  );
  await head.arrayBuffer();

  // XML and CSV: a download, never in place.
  for (const [f, mediaType] of [
    [FILES.xml, 'application/xml'],
    [FILES.csv, 'text/csv'],
  ] as const) {
    const r = await get(`/api/view/source-file/${sha(f)}`, {
      authorization: `Bearer ${APPROVER_TOKEN}`,
    });
    const bytes = new Uint8Array(await r.arrayBuffer());
    t.ok(
      r.status === 200 &&
        r.headers.get('content-type') === 'application/octet-stream' &&
        /^attachment/.test(r.headers.get('content-disposition') ?? '') &&
        !viewable(mediaType) &&
        showAs(mediaType, bytes) === 'download',
      `${mediaType}: octet-stream as an attachment; the page offers Save and saves it`
    );
  }

  // No token, no file.
  const none = await get(`/api/view/source-file/${sha(FILES.a)}`);
  t.equal(none.status, 401, 'without the header: 401');
  t.ok(
    /json/.test(none.headers.get('content-type') ?? ''),
    'and JSON, not the file'
  );
  await none.arrayBuffer();
  const agent = await get(`/api/view/source-file/${sha(FILES.a)}`, {
    authorization: `Bearer ${AGENT_TOKEN}`,
  });
  t.equal(agent.status, 403, 'the agent token: 403');
  await agent.arrayBuffer();
  const inUrl = await get(
    `/api/view/source-file/${sha(FILES.a)}?token=${APPROVER_TOKEN}`
  );
  t.equal(inUrl.status, 401, 'the token in the URL counts for nothing: 401');
  await inUrl.arrayBuffer();
  try {
    await api.sourceFile('', sha(FILES.a));
    t.fail('no token, no bytes');
  } catch (err) {
    t.ok(
      err instanceof ApiError && err.status === 401 && isTokenRefusal(err),
      'the page’s client without a token: 401, read as signed out'
    );
  }

  // Batch B: replaced after the request, so stale. r27 (master 373aa914):
  // the approved version and the current one side by side, both served
  // while the batch can still post; once rejected, the approved one is not.
  const b = (await api.getBatch(APPROVER_TOKEN, batchB.id)).batch;
  t.equal(
    b.effectiveStatus,
    'stale',
    'batch B: stale once the PDF was replaced'
  );
  const live = (
    await api.view<{ sources: SourceFile[] }>(
      APPROVER_TOKEN,
      `sources/JournalEntry/${encodeURIComponent(je3)}`
    )
  ).sources;
  const signed = signedSources(b.items![0].snapshot)!;
  const d = filesDiff(signed, live);
  t.deepEqual(
    [d.gone.map((f) => f.sha256), d.added.map((f) => f.sha256)],
    [[sha(FILES.b1)], [sha(FILES.b2)]],
    'the signed version is not on the draft now; the draft’s version is not signed'
  );
  const paired = sourcePairs(signed, live);
  t.deepEqual(
    [
      paired.unchanged,
      paired.pairs.map((p) => [
        p.fileName,
        p.approved?.sha256,
        p.current?.sha256,
      ]),
    ],
    [[], [['sample-B-001.pdf', sha(FILES.b1), sha(FILES.b2)]]],
    'one pair: the approved file and the current one, by name'
  );
  const f = (fileName: string, h: string): SourceFile => ({
    fileName,
    mediaType: 'application/pdf',
    bytes: 1,
    sha256: h.repeat(64),
  });
  t.deepEqual(
    sourcePairs(
      [f('kept.pdf', 'a'), f('gone.pdf', 'b')],
      [f('kept.pdf', 'a'), f('added.pdf', 'c')]
    ).pairs.map((p) => [p.fileName, !!p.approved, !!p.current]),
    [
      ['added.pdf', false, true],
      ['gone.pdf', true, false],
    ],
    'a file added since: current only; removed since: approved only; the unchanged one not paired'
  );
  t.deepEqual(
    [
      sourceState('approved'),
      sourceState(' Attached '),
      sourceState('x'),
      sourceState(null),
    ],
    ['approved', 'attached', null, null],
    'X-Source-State read as given; anything else is null'
  );
  const approvedNow = await api.sourceFile(APPROVER_TOKEN, sha(FILES.b1));
  const now = await api.sourceFile(APPROVER_TOKEN, sha(FILES.b2));
  t.deepEqual(
    [
      Buffer.from(approvedNow.bytes).equals(FILES.b1),
      approvedNow.state,
      Buffer.from(now.bytes).equals(FILES.b2),
      now.state,
    ],
    [true, 'approved', true, 'attached'],
    'while the batch is pending: the approved version served (X-Source-State: approved), and the current one (attached)'
  );
  await api.decide(APPROVER_TOKEN, batchB.id, {
    decision: 'reject',
    approverId: 'Demo Approver',
    reason: 'the file changed after the request (r27 test)',
  });
  try {
    await api.sourceFile(APPROVER_TOKEN, sha(FILES.b1));
    t.fail('the approved version of a rejected batch is not served');
  } catch (err) {
    t.ok(
      err instanceof ApiError && err.status === 404,
      'rejected: the approved version is 404 (the page says it is not served)'
    );
  }
  t.equal(
    (await api.sourceFile(APPROVER_TOKEN, sha(FILES.b2))).state,
    'attached',
    'the current one still served'
  );

  // Markup is refused at attach, whatever it is called.
  for (const [label, fileName, mediaType, bytes] of [
    ['HTML', 'page.html', 'text/html', '<!doctype html><p>x</p>'],
    [
      'SVG',
      'image.svg',
      'image/svg+xml',
      '<svg xmlns="http://www.w3.org/2000/svg"/>',
    ],
    [
      'HTML as XML',
      'page.xml',
      'application/xml',
      '<html><body>x</body></html>',
    ],
    [
      'SVG as XML',
      'image.xml',
      'text/xml',
      '<svg xmlns="http://www.w3.org/2000/svg"/>',
    ],
    ['HTML as CSV', 'page.csv', 'text/csv', '<!doctype html><p>x</p>'],
  ] as const) {
    const r = await attachRaw(je2, fileName, mediaType, Buffer.from(bytes));
    t.ok(
      r.status === 400 && r.body.details?.sourceCode === 'TYPE_REFUSED',
      `${label}: refused at attach (TYPE_REFUSED)`
    );
  }
  t.equal(
    (
      await api.view<{ sources: SourceFile[] }>(
        APPROVER_TOKEN,
        `sources/JournalEntry/${encodeURIComponent(je2)}`
      )
    ).sources.length,
    2,
    'nothing refused was attached'
  );

  // The page's side of it, mounted (#58; was: SourceFiles, SourceViewer,
  // and the batch and document pages read as text, here and in r17).
  type N26 = import('./sfc').TestNode;
  const g26 = globalThis as unknown as { window?: unknown };
  const hadWindow26 = 'window' in g26;
  if (!hadWindow26)
    g26.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  // r19 (#58; was: SourceViewer and SourceFiles read as text): no PDF in a
  // blob frame. Every blob URL the pages make is recorded.
  const blobTypes26: string[] = [];
  const createUrl26 = URL.createObjectURL;
  URL.createObjectURL = (b: Blob) => {
    blobTypes26.push(b.type);
    return createUrl26.call(URL, b);
  };
  const fetched26: string[] = [];
  const mocks26 = {
    'lib/useApi': {
      api: {
        ...api,
        sourceFile: (tk: string, s: string) => {
          fetched26.push(s);
          return api.sourceFile(tk, s);
        },
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const under = (n: N26 | undefined, id: string) =>
    n ? allNodes(n).filter((x) => x.props['data-test'] === id) : [];
  const press = async (n: N26 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 60; i++) await settle(2);
  };
  const openItems = async (page: Awaited<ReturnType<typeof mountApp>>) => {
    const items = (page.byTest('items')[0]?.children ?? []).filter(
      (c) => c.tag === 'li'
    );
    for (const li of items)
      await press(li.children.find((c) => c.tag === 'button'));
  };
  const attrsWith = (root: N26, text: string) =>
    allNodes(root).filter((n) =>
      Object.values(n.props).some(
        (v) => typeof v === 'string' && v.includes(text)
      )
    ).length;
  try {
    // Batch A, pending: each item lists its files; the PDF shown from the
    // bytes fetched with the token (no URL of the file anywhere on the
    // page); Save saves those bytes, no second fetch; the XML is saved,
    // never shown in place.
    const bA = await mountApp(
      'BatchDetail.vue',
      `/a/${batchA.id}`,
      { id: batchA.id },
      mocks26
    );
    await openItems(bA);
    const lists = bA.byTest('sources').length;
    await press(bA.byTest('source-view')[0]);
    const viewer = bA.byTest('source-viewer')[0];
    const shownPdf = under(viewer, 'source-pdf').length;
    const frames26 = (viewer ? allNodes(viewer) : [])
      .filter((n) => n.tag === 'iframe')
      .map((n) => [n.props['data-test'], n.props.sandbox]);
    const blobsForPdf = [...blobTypes26];
    const fetchedFirst = [...fetched26];
    const savedFrom = downloads.length;
    await press(bA.byTest('source-save-shown')[0]);
    const savedPdf = downloads.slice(savedFrom);
    const xmlCard = bA
      .byTest('source-save')
      .find((n) => /sample-A-002\.xml/.test(textOf(n.parent ?? n)));
    const xmlFrom = downloads.length;
    await press(xmlCard ?? bA.byTest('source-save')[0]);
    const savedXml = downloads.slice(xmlFrom);
    t.deepEqual(
      [
        lists,
        shownPdf,
        fetchedFirst,
        attrsWith(bA.root, 'source-file/'),
        savedPdf.length,
        savedPdf[0] &&
          Buffer.from(savedPdf[0][0] as Uint8Array).equals(FILES.a),
        fetched26.length,
        savedXml.length,
        savedXml[0]?.[2],
      ],
      [2, 1, [sha(FILES.a)], 0, 1, true, 2, 1, 'application/octet-stream'],
      'the batch page: each item lists its source files; the PDF shown from the bytes fetched with the token, no file URL on the page; Save saves those bytes without fetching again; the XML saved, not shown'
    );
    t.deepEqual(
      [blobsForPdf, frames26],
      [[], [['source-pdf', 'allow-scripts']]],
      'no PDF in a blob frame: showing the PDF makes no blob URL; the viewer’s only frame is the sandboxed one'
    );
    bA.unmount();

    // Batch B, rejected after its file was replaced: the pair (approved,
    // current); the current one shown, said "attached"; the approved one
    // no longer served, said so.
    const bB = await mountApp(
      'BatchDetail.vue',
      `/a/${batchB.id}`,
      { id: batchB.id },
      mocks26
    );
    await openItems(bB);
    const pair = bB.byTest('source-pair')[0];
    await press(under(under(pair, 'pair-current')[0], 'source-view')[0]);
    const state = bB
      .byTest('source-state')
      .map((n) => textOf(n).trim())
      .join('');
    await press(under(under(pair, 'pair-approved')[0], 'source-view')[0]);
    const notServed = under(under(pair, 'pair-approved')[0], 'source-error')
      .map((n) => textOf(n).trim())
      .join('');
    t.deepEqual(
      [
        bB.byTest('sources-changed').length,
        bB.byTest('source-pair').length,
        state,
        notServed,
      ],
      [
        1,
        1,
        translate('en', 'sources.state.attached'),
        translate('en', 'sources.notServed'),
      ],
      'the replaced file as a pair, approved and current; the current one said attached (X-Source-State); the approved one, once rejected, said not served'
    );
    bB.unmount();

    // The document page lists the draft's source files too.
    const dp = await mountApp(
      'DocumentPage.vue',
      `/doc/JournalEntry/${je1}`,
      { schemaName: 'JournalEntry', name: je1 },
      mocks26
    );
    t.deepEqual(
      [dp.byTest('sources').length, dp.byTest('print').length],
      [1, 0],
      `the document page of ${je1} lists its source files; a journal entry offers no Print`
    );
    dp.unmount();
  } finally {
    if (!hadWindow26) delete g26.window;
    URL.createObjectURL = createUrl26;
  }
  t.end();
});

test('ui r27: a lapsed approval and batch on a real server (lead’s discard rule): the badge, the line, nothing offered to post', async (t) => {
  // Approved, then the period locked, so each submit is refused
  // (PERIOD_LOCKED, recorded); then a draft discarded: the approval, and the
  // whole batch, lapse. 2019, before anything else here; reopened after.
  const { session } = await import('../src/lib/session');
  const raw = async (
    method: string,
    p: string,
    body?: unknown,
    tk = APPROVER_TOKEN
  ) => {
    const res = await fetch(`${server!.url}${p}`, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${tk}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, json: (await res.json()) as any };
  };
  const tool = (name: string, input: Record<string, unknown>) =>
    raw(
      'POST',
      `/api/agent-tools/${name}`,
      {
        idempotencyKey: key(name),
        agentId: 'ui-test-agent',
        reason: 'ui test',
        ...input,
      },
      AGENT_TOKEN
    );
  const before = (await raw('GET', '/api/approvals/period-lock')).json
    .periodLock;
  t.equal(
    before?.lockDate ?? null,
    null,
    'no period lock in force before this test'
  );

  const single = await draftJE('2019-01-15', '15.00', 'r27 lapse single');
  const inBatch = [
    await draftJE('2019-01-16', '16.00', 'r27 lapse batch 1'),
    await draftJE('2019-01-17', '17.00', 'r27 lapse batch 2'),
  ];
  const approval = (
    await agentTool('request_approval', {
      idempotencyKey: key('req'),
      schemaName: 'JournalEntry',
      name: single,
    })
  ).approval.id as string;
  const batchId = (await requestBatch(inBatch)).id;
  for (const id of [approval, batchId])
    await api.decide(APPROVER_TOKEN, id, {
      decision: 'approve',
      approverId: 'Demo Approver',
      reason: 'checked (synthetic, r27)',
    });
  const lock = (lockDate: string | null, reason: string) =>
    raw('POST', '/api/approvals/period-lock', {
      lockDate,
      ...(lockDate === null ? { reopen: true } : {}),
      approverId: 'Demo Approver',
      approverKind: 'human',
      reason,
    });
  t.equal(
    (await lock('2019-12-31', 'r27: 2019 closed (UI test)')).status,
    200,
    '2019 closed'
  );
  try {
    const s1 = await tool('submit_document', {
      schemaName: 'JournalEntry',
      name: single,
    });
    const s2 = await tool('submit_batch', { batchId });
    t.ok(
      s1.json.code === 'PERIOD_LOCKED' &&
        (s2.json.success === false || !!s2.json.result?.stoppedAt),
      `both submits refused (${s1.json.code}; ${
        s2.json.code ?? JSON.stringify(s2.json.result?.stoppedAt)
      })`
    );
    const pre = (await api.getApproval(APPROVER_TOKEN, approval)).approval;
    t.deepEqual(
      [pre.effectiveStatus, pre.submitRefusals?.map((r) => r.code)],
      ['approved', ['PERIOD_LOCKED']],
      'the refused submit is recorded on the approval; not lapsed yet'
    );
    const d1 = await tool('discard_draft', {
      schemaName: 'JournalEntry',
      name: single,
    });
    const d2 = await tool('discard_draft', {
      schemaName: 'JournalEntry',
      name: inBatch[0],
    });
    t.deepEqual(
      [d1.json.success, d2.json.success],
      [true, true],
      'both drafts discarded after the refusals'
    );
  } finally {
    t.equal(
      (await lock(null, 'reopened after the r27 lapse test')).status,
      200,
      '2019 reopened'
    );
  }

  // What the pages read.
  const a = (await api.getApproval(APPROVER_TOKEN, approval)).approval;
  const b = (await api.getBatch(APPROVER_TOKEN, batchId)).batch;
  t.deepEqual(
    [a.status, a.effectiveStatus, a.lapsed?.discarded, a.decision?.approverId],
    [
      'approved',
      'lapsed',
      { schemaName: 'JournalEntry', name: single },
      'Demo Approver',
    ],
    'the approval: lapsed, the draft named; the decision as it was'
  );
  t.deepEqual(
    [
      b.status,
      b.effectiveStatus,
      b.lapsed?.discarded.name,
      (b.submitRefusals ?? []).length > 0,
    ],
    ['approved', 'lapsed', inBatch[0], true],
    'the batch: lapsed whole, from its one discarded draft, after its refused submit'
  );
  t.ok(isLapsed(a) && isLapsed(b), 'isLapsed, both');
  t.deepEqual(
    [
      postingNotice({
        decision: a.decision,
        posted: 0,
        documents: 1,
        effectiveStatus: a.effectiveStatus,
        lapsed: a.lapsed,
      }),
      postingNotice(b),
    ],
    [null, null],
    'nothing offered to post: no "next step" for the agent, no "post it now"'
  );
  t.ok(
    postingNotice({ ...b, effectiveStatus: 'approved', lapsed: null }) !== null,
    'the same batch, not lapsed, would be offered (the guard is the lapse)'
  );
  const rows = listRows(
    (await api.listBatches(APPROVER_TOKEN)).batches,
    (await api.listApprovals(APPROVER_TOKEN)).approvals
  );
  t.deepEqual(
    rows
      .filter((r) => r.id === approval || r.id === batchId)
      .map((r) => [r.id, r.effectiveStatus, r.lapsed]),
    [
      [batchId, 'lapsed', true],
      [approval, 'lapsed', true],
    ].sort(
      (x, y) =>
        rows.findIndex((r) => r.id === x[0]) -
        rows.findIndex((r) => r.id === y[0])
    ),
    'the list: both rows lapsed'
  );
  t.notOk(
    rows.some((r) => r.lapsed && r.effectiveStatus !== 'lapsed' && !r.id),
    'no other row marked'
  );
  t.equal(
    approvalRow({ ...a, lapsed: null, effectiveStatus: 'approved' }).lapsed,
    false,
    'a row not lapsed is not marked'
  );
  t.equal(batchRow(b).lapsed, true);

  // The words and the rendered note, in each language.
  const note = path.join(root, 'ui/src/components/LapsedNote.vue');
  const badge = path.join(root, 'ui/src/components/StatusBadge.vue');
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const one = await renderSfc(note, {
      lapsed: a.lapsed,
      refusals: a.submitRefusals,
    });
    const all = await renderSfc(note, {
      lapsed: b.lapsed,
      refusals: b.submitRefusals,
      batch: true,
    });
    const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    t.ok(
      text(one).includes(translate(lang, 'lapsed.title')) &&
        text(one).includes(single) &&
        text(one).includes('PERIOD_LOCKED') &&
        !text(one).includes(translate(lang, 'lapsed.batchWhole')),
      `${lang}: the approval's note: can't post, the draft discarded, the refusal it followed`
    );
    t.ok(
      text(all).includes(translate(lang, 'lapsed.batchTitle')) &&
        text(all).includes(translate(lang, 'lapsed.batchWhole')) &&
        text(all).includes(inBatch[0]),
      `${lang}: the batch's note: it lapses whole`
    );
    const shown = await renderSfc(badge, {
      status: 'approved',
      effectiveStatus: 'lapsed',
    });
    t.ok(
      /data-status="lapsed"/.test(shown) &&
        text(shown).includes(translate(lang, 'status.lapsed')),
      `${lang}: the badge says "${translate(lang, 'status.lapsed')}"`
    );
  }
  session.lang = 'en';
  t.equal(translate('en', 'status.lapsed'), 'Lapsed');
  t.equal(
    (await renderSfc(note, { lapsed: null })).replace(/<!--.*?-->/g, '').trim(),
    '',
    'not lapsed: nothing rendered'
  );

  // The pages, mounted (#58; was: ApprovalDetail, BatchDetail and
  // ApprovalList read as text): each says it; the batch's Check again
  // keeps it; the list marks both rows.
  const ap27 = await mountApp('ApprovalDetail.vue', `/a/${approval}`, {
    id: String(approval),
  });
  const bp27 = await mountApp('BatchDetail.vue', `/a/${batchId}`, {
    id: batchId,
  });
  const lapsedTitle = (m: Awaited<ReturnType<typeof mountApp>>) =>
    m
      .byTest('lapsed-title')
      .map((n) => textOf(n).trim())
      .join('');
  const beforeCheck = [
    lapsedTitle(ap27),
    lapsedTitle(bp27),
    bp27.byTest('lapsed-whole').length,
  ];
  ap27.unmount();
  bp27.unmount();
  // A batch that lapses while its page is open: loaded approved and not
  // lapsed, then Check again reads it fresh, lapsed: the page says so.
  let afterCheck = -1;
  const lapsing = await mountApp(
    'BatchDetail.vue',
    `/a/${batchId}`,
    { id: batchId },
    {
      'lib/useApi': {
        api: {
          ...api,
          getBatch: async (tk: string, id: string) => {
            const out = await api.getBatch(tk, id);
            return {
              ...out,
              batch: {
                ...out.batch,
                lapsed: null,
                effectiveStatus: 'approved',
              },
            };
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    const before = lapsing.byTest('lapsed').length;
    await lapsing.click('posting-check');
    afterCheck = before === 0 ? lapsing.byTest('lapsed').length : -2;
  } finally {
    lapsing.unmount();
  }
  const list27 = await mountApp('ApprovalList.vue', '/approvals');
  for (let i = 0; i < 40 && !list27.where('data-id', batchId).length; i++)
    await settle(2);
  const rowOf = (id: string) => list27.where('data-id', id)[0];
  const marked = (id: string) =>
    rowOf(id)
      ? allNodes(rowOf(id)!).some((n) => n.props['data-test'] === 'row-lapsed')
      : null;
  const cards27 = list27.byTest('card-lapsed').length;
  const rowsMarked = [marked(batchId), marked(String(approval))];
  list27.unmount();
  t.deepEqual(
    [...beforeCheck, afterCheck, ...rowsMarked, cards27 >= 2],
    [
      translate('en', 'lapsed.title'),
      translate('en', 'lapsed.batchTitle'),
      1,
      1,
      true,
      true,
      true,
    ],
    'the approval and batch pages say it (the batch whole); a batch that lapses while its page is open says so after Check again; the list marks both, in the table and in the cards'
  );
  // A lapsed self-approval offers no "Post now": the same approval, made
  // one's own, with its lapse and without (a fake answer of the server's).
  const ownWith = (lapsed: boolean) => ({
    ...api,
    getApproval: async (tk: string, id: string) => {
      const out = await api.getApproval(tk, id);
      return {
        ...out,
        approval: {
          ...out.approval,
          draftedBy: 'Demo Approver',
          ...(lapsed
            ? {}
            : { lapsed: null, effectiveStatus: 'approved', posted: false }),
        },
      };
    },
  });
  const ownPost: number[] = [];
  for (const lapsed of [true, false]) {
    const m = await mountApp(
      'ApprovalDetail.vue',
      `/a/${approval}`,
      { id: String(approval) },
      {
        'lib/useApi': {
          api: ownWith(lapsed),
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    ownPost.push(m.byTest('own-post-send').length);
    m.unmount();
  }
  t.deepEqual(
    ownPost,
    [0, 1],
    'a lapsed self-approval offers no "Post now"; the same one not lapsed would'
  );
  t.end();
});

test('ui r27: #19 links between invoices and receipts or shipments; #20 where a batch or serial number is', async (t) => {
  const { session } = await import('../src/lib/session');
  // #19, the view's shapes (agent-tools/VIEW.md), read as given.
  t.equal(
    stockLinks({ schemaName: 'JournalEntry', name: 'JV-1' }),
    null,
    'none: no card'
  );
  const bill = stockLinks({
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1001',
    stockTransfers: [
      { schemaName: 'PurchaseReceipt', name: 'PREC-1001', status: 'Posted' },
      { schemaName: 'PurchaseReceipt', name: 'PREC-1002', status: 'Draft' },
      { name: 'malformed' },
    ],
    notTransferred: [{ item: 'Sample item', quantity: 3 }, { item: 5 }],
  });
  t.deepEqual(
    [
      bill?.stockTransfers.map((d) => [d.name, d.status]),
      bill?.notTransferred,
      bill?.madeFrom,
    ],
    [
      [
        ['PREC-1001', 'Posted'],
        ['PREC-1002', 'Draft'],
      ],
      [{ item: 'Sample item', quantity: 3 }],
      null,
    ],
    'an invoice: what was received under it, and what is left; malformed rows left out'
  );
  t.deepEqual(
    stockLinks({ schemaName: 'SalesInvoice', notTransferred: [] })
      ?.notTransferred,
    [],
    'all of it shipped: [] (said, not hidden)'
  );
  const receipt = stockLinks({
    schemaName: 'PurchaseReceipt',
    madeFrom: { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
  });
  t.deepEqual(
    receipt?.madeFrom,
    { schemaName: 'PurchaseInvoice', name: 'PINV-1001', status: null },
    'a receipt: its invoice'
  );
  const card = path.join(root, 'ui/src/components/StockLinksCard.vue');
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const html = (
      await renderSfc(card, { links: bill, schemaName: 'PurchaseInvoice' })
    ).replace(/<[^>]+>/g, ' ');
    const sales = (
      await renderSfc(card, {
        links: stockLinks({ schemaName: 'SalesInvoice', notTransferred: [] }),
        schemaName: 'SalesInvoice',
      })
    ).replace(/<[^>]+>/g, ' ');
    t.ok(
      html.includes(translate(lang, 'links.transfers')) &&
        html.includes('PREC-1002') &&
        html.includes(translate(lang, 'docStatus.Draft')) &&
        html.includes(translate(lang, 'links.notReceived')) &&
        html.includes('Sample item') &&
        sales.includes(translate(lang, 'links.allShipped')),
      `${lang}: the card: received under it (with status), not yet received; a sales invoice all shipped`
    );
  }
  session.lang = 'en';
  // #42 (lead r84): one item on two cost centres is two entries, each with
  // its centre and project (agent-dev's remainingByLine, the view's own
  // function, on an invoice's rows); shown as two rows, each with them.
  const { remainingByLine } = await import('agent-tools/stockLinkView');
  const twoCentres = remainingByLine({
    items: [
      {
        item: 'Sample item',
        costCenter: 'East (sample)',
        project: 'Fit-out (sample)',
        stockNotTransferred: 2,
      },
      {
        item: 'Sample item',
        costCenter: 'West (sample)',
        project: null,
        stockNotTransferred: 1,
      },
      {
        item: 'Sample item',
        costCenter: 'East (sample)',
        project: 'Fit-out (sample)',
        stockNotTransferred: 1,
      },
    ],
  } as never);
  const split = stockLinks({
    schemaName: 'SalesInvoice',
    name: 'SINV-1001',
    notTransferred: [
      ...twoCentres,
      { item: 'Other (sample)', costCenter: '', project: 7, quantity: 1 },
    ],
  });
  const splitHtml = await renderSfc(card, {
    links: split,
    schemaName: 'SalesInvoice',
  });
  const splitRows = splitHtml
    .split('data-test="links-not-transferred-row"')
    .slice(1)
    .map((r) =>
      r
        .split('</tr>')[0]
        // The rest of the row's own tag, then its cells' text.
        .replace(/^[^>]*>/, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    );
  t.deepEqual(
    [split?.notTransferred, splitRows],
    [
      [
        {
          item: 'Sample item',
          costCenter: 'East (sample)',
          project: 'Fit-out (sample)',
          quantity: 3,
        },
        { item: 'Sample item', costCenter: 'West (sample)', quantity: 1 },
        { item: 'Other (sample)', quantity: 1 },
      ],
      [
        `Sample item ${translate('en', 'dims.costCenter', {
          name: 'East (sample)',
        })} · ${translate('en', 'dims.project', {
          name: 'Fit-out (sample)',
        })} 3`,
        `Sample item ${translate('en', 'dims.costCenter', {
          name: 'West (sample)',
        })} 1`,
        'Other (sample) 1',
      ],
    ],
    'not yet shipped per item, cost centre and project (the view’s own function): one item on two centres, two rows, each naming its centre and project; an empty or malformed one left out'
  );
  // #58: the document page mounted (was: DocumentPage read as text): the
  // purchase invoice fixture, with links and without.
  const pinv27 = viewFixture('document-PurchaseInvoice-PINV-1001.json');
  const cardOn = async (document: Record<string, unknown>) => {
    const m = await mountApp(
      'DocumentPage.vue',
      '/doc/PurchaseInvoice/PINV-1001',
      { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n.startsWith('document/')
                ? Promise.resolve({ ...pinv27, document })
                : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    for (let i = 0; i < 40 && !m.byTest('doc-status').length; i++)
      await settle(2);
    const out = m
      .byTest('doc-stock-links')
      .map((n) => textOf(n).includes('PREC-1002'));
    m.unmount();
    return out;
  };
  t.deepEqual(
    [
      await cardOn({
        ...pinv27.document,
        stockTransfers: [
          { schemaName: 'PurchaseReceipt', name: 'PREC-1002', status: 'Draft' },
        ],
        notTransferred: [],
      }),
      await cardOn(pinv27.document),
    ],
    [[true], []],
    'the document page shows the card when the view gives links'
  );
  const jv = (await agentTool('create_draft_journal_entry', {
    idempotencyKey: key('jv19'),
    date: '2026-04-01',
    lines: [
      { account: expense || 'Cash', debit: '1.00' },
      { account: 'Cash', credit: '1.00' },
    ],
  })) as { name: string };
  const view = await api.view<{ document: Record<string, unknown> }>(
    APPROVER_TOKEN,
    `document/JournalEntry/${encodeURIComponent(jv.name)}`
  );
  t.equal(
    stockLinks(view.document),
    null,
    'a real journal entry’s view: no links, no card'
  );

  // #20: the routes the page calls, on the real server.
  const err = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return e as ApiError;
    }
  };
  const nb = await err(
    api.view(APPROVER_TOKEN, 'batch', { batch: 'NO-SUCH-BATCH' })
  );
  const ns = await err(
    api.view(APPROVER_TOKEN, 'serial', { serialNumber: 'NO-SUCH-SN' })
  );
  const ni = await err(
    api.view(APPROVER_TOKEN, 'item-batches', { item: 'No such item' })
  );
  t.deepEqual(
    [nb?.status, ns?.status, ni?.status],
    [404, 404, 404],
    'an unknown batch, serial number or item: 404 (the page says "not found" at its field)'
  );
  const bad = await err(
    api.view(APPROVER_TOKEN, 'batch', { batch: 'X', asOf: '2026-13-45' })
  );
  t.ok(
    bad && viewFieldIssues(bad)?.asOf,
    'a date the view refuses: VALIDATION_ERROR on asOf (said at the date field)'
  );
  t.deepEqual(
    [
      serialStatusKey('Active'),
      serialStatusKey('Delivered'),
      serialStatusKey('Odd'),
    ],
    ['stock.serialStatus.Active', 'stock.serialStatus.Delivered', null],
    'a serial number’s status in words; one not listed, as given'
  );
  // #58: the trace page mounted on the suite's server (was: StockTrace
  // read as text): each lookup calls its view(s); an unknown one is said
  // at its field (404); a refused date at the date field.
  const traced: string[] = [];
  const tr27 = await mountApp(
    'StockTrace.vue',
    '/stock/trace?batch=NO-SUCH-BATCH',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) => {
            traced.push(n);
            return api.view(tk, n, q);
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const fieldErrors27 = async () => {
    for (let i = 0; i < 40 && !tr27.byTest('field-error').length; i++)
      await settle(2);
    return tr27.byTest('field-error').map((n) => String(n.props['data-field']));
  };
  const seen27: [string[], string[]][] = [];
  let notFound27 = '';
  for (const at of [
    null,
    '/stock/trace?serial=NO-SUCH-SN',
    '/stock/trace?item=No%20such%20item',
    '/stock/trace?batch=X&asOf=2026-13-45',
  ]) {
    if (at) {
      traced.length = 0;
      await tr27.push(at);
    }
    seen27.push([[...traced].sort(), await fieldErrors27()]);
    if (!at)
      notFound27 = tr27
        .byTest('field-error')
        .map((n) => textOf(n).trim())
        .join('');
  }
  tr27.unmount();
  t.deepEqual(
    [seen27, notFound27],
    [
      [
        [['batch'], ['value']],
        [['serial'], ['value']],
        [['item-batches', 'item-serials'], ['value']],
        [['batch'], ['asOf']],
      ],
      translate('en', 'stock.trace.notFound', { value: 'NO-SUCH-BATCH' }),
    ],
    'the trace page calls the four views and says a 404 at its field (a refused date at the date field)'
  );
  // Routed, in the Stock group, and linked from a batch on the balance.
  const n27 = await navAt(['/stock/trace']);
  const bal27 = await mountApp(
    'StockBalance.vue',
    '/stock/balance?asOf=2026-06-30',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) =>
            n === 'stock-balance'
              ? Promise.resolve({
                  stockBalance: {
                    asOf: '2026-06-30',
                    valuationMethod: 'FIFO',
                    rows: [
                      {
                        item: 'Sample item',
                        location: 'Main',
                        batch: 'LOT-27',
                        quantity: 3,
                        value: '30.00',
                      },
                    ],
                    total: '30.00',
                  },
                })
              : api.view(tk, n, q),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  for (let i = 0; i < 40 && !bal27.byTest('stock-batch').length; i++)
    await settle(2);
  const batchLink = bal27.byTest('stock-batch').map((n) => n.props.href);
  bal27.unmount();
  t.deepEqual(
    [
      n27['/stock/trace'].name,
      n27['/stock/trace'].row.includes('/stock/trace'),
      n27['/stock/trace'].label,
      batchLink,
    ],
    [
      'stock-trace',
      true,
      translate('en', 'nav.stock'),
      ['/stock/trace?batch=LOT-27&asOf=2026-06-30'],
    ],
    'routed, in the Stock group, and linked from a batch on the balance'
  );
  t.end();
});

test('ui r29 (#21): the till pages on the core’s shapes (master 87daa889), pinned to its source; split tender; a stale or superseded batch', async (t) => {
  const till = await import('../src/lib/till');
  const view = await import('../src/lib/view');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  const core = read('models/inventory/Point of Sale/tillSection.ts');
  const mine = read('ui/src/lib/till.ts');
  const fieldsOf = (src: string, name: string) => {
    const m = new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`).exec(
      src
    );
    return [...(m?.[1] ?? '').matchAll(/^\s{2}(\w+)\??:/gm)]
      .map((x) => x[1])
      .sort();
  };
  // 1. The till section and the tie: every field the core gives, the page types.
  const coreSection = fieldsOf(core, 'TillSection');
  t.ok(
    coreSection.length > 15,
    `the core's TillSection read (${coreSection.length} fields)`
  );
  t.deepEqual(
    coreSection.filter((f) => !fieldsOf(mine, 'TillSection').includes(f)),
    [],
    'every field of the core’s TillSection is in the page’s (taxesByAccount added)'
  );
  t.deepEqual(
    fieldsOf(core, 'TillTie').filter(
      (f) => !fieldsOf(mine, 'TillTie').includes(f)
    ),
    [],
    'and of its TillTie (session, batch, posted)'
  );
  const keys =
    /key:\s*([\s\S]*?);/.exec(
      /export interface TillTieRow \{[\s\S]*?\n\}/.exec(core)?.[0] ?? ''
    )?.[1] ?? '';
  const coreKeys = [...keys.matchAll(/'(\w+)'/g)].map((x) => x[1]).sort();
  t.deepEqual(
    [...till.TIE_ROW_KEYS].sort(),
    coreKeys,
    `the tie's rows are the core's (${coreKeys.join(', ')})`
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      till.TIE_ROW_KEYS.filter((k) => !(`till.tie.row.${k}` in TABLES[lang])),
      [],
      `${lang}: each tie row in words`
    );
  // 2. r33: the till routes' refusal codes (TILL_CODES, by the page's
  // names), each in words; every code the core throws is mapped there.
  const { TILL_CODES } = await import('agent-tools/till/tillWrites');
  const pageCodes = [
    ...new Set(Object.values(TILL_CODES).map(([code]) => code)),
  ].sort();
  t.deepEqual(
    [...till.TILL_REFUSAL_CODES].sort(),
    pageCodes,
    `every code the till routes give (${pageCodes.length})`
  );
  const coreCodes = [
    ...new Set(
      [
        ...read('models/inventory/Point of Sale/tillSessionCore.ts').matchAll(
          /new TillSessionError\(\s*'([A-Z_]+)'/g
        ),
      ].map((x) => x[1])
    ),
  ].sort();
  t.deepEqual(
    coreCodes.filter((c) => !(c in TILL_CODES)),
    [],
    `and every TillSessionError code the core throws (${coreCodes.length}) is one of them`
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      till.TILL_REFUSAL_CODES.filter(
        (c) => !(till.tillRefusalKey(c)! in TABLES[lang])
      ),
      [],
      `${lang}: each in words`
    );
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  t.equal(
    till.tillRefusalKey('SESSION_OPEN'),
    'till.wait.sessionOpen',
    '#80: SESSION_OPEN maps to its wait words; no unused refusal key'
  );
  t.equal(
    tillRefusalText(new ApiError(409, 'SESSION_OPEN', 'x')),
    translate('en', 'till.wait.sessionOpen'),
    '#80: an opening race is a wait without its code'
  );
  t.equal(
    tillRefusalText(
      new ApiError(409, 'RETURN_EXCEEDS_SOLD', 'At most 1 of Tea is left')
    ),
    `${translate('en', 'till.refusal.RETURN_EXCEEDS_SOLD')} ${translate(
      'en',
      'till.refusal.detail',
      { message: 'At most 1 of Tea is left' }
    )} (RETURN_EXCEEDS_SOLD)`,
    'one whose message names the particulars: the words, the message, the code'
  );
  t.equal(
    tillRefusalText(new ApiError(409, 'OTHER', 'x')),
    null,
    'another: the page’s usual text'
  );
  // Lead r85: the return form's NOT_FOUND (its lookup's and its send's),
  // in words with the number, in every language; elsewhere as usual.
  t.deepEqual(
    [
      (['en', 'vi', 'pl'] as const).filter(
        (l) => !('till.return.notFound' in TABLES[l])
      ),
      till.returnNotFoundText(
        new ApiError(
          404,
          'NOT_FOUND',
          'Sales invoice "SINV-9" does not exist',
          {
            field: 'invoice',
          }
        ),
        'SINV-9'
      ),
      till.returnNotFoundText(
        new ApiError(
          404,
          'NOT_FOUND',
          'returnAgainst: sales invoice SINV-9 does not exist',
          {
            field: 'returnAgainst',
          }
        ),
        'SINV-9'
      ),
      // Lead r87 (verifier-2's r74 note 1): an unknown session, or no
      // field named, reads as before.
      till.returnNotFoundText(
        new ApiError(404, 'NOT_FOUND', 'Till session "TS-9" does not exist', {
          field: 'session',
        }),
        'SINV-9'
      ),
      till.returnNotFoundText(new ApiError(404, 'NOT_FOUND', 'x'), 'SINV-9'),
      // The fields are the server's: every NOT_FOUND naming the invoice in
      // the lookup and the send.
      [
        ...read('agent-tools/viewHttp.ts').matchAll(
          /'NOT_FOUND',\s*`Sales invoice[^`]*`,\s*\{ field: '(\w+)' \}/g
        ),
        ...read('agent-tools/till/tillViews.ts').matchAll(
          /'NOT_FOUND',\s*`Sales invoice[^`]*`,\s*\{\s*field: '(\w+)',?\s*\}/g
        ),
        ...read('agent-tools/till/tillWrites.ts').matchAll(
          /'NOT_FOUND',\s*`returnAgainst: sales invoice[^`]*`,\s*\{ field: '(\w+)' \}/g
        ),
      ]
        .map((m) => m[1])
        .filter((f, i, all) => all.indexOf(f) === i)
        .sort(),
      till.returnNotFoundText(new ApiError(409, 'SESSION_OPEN', 'x'), 'SINV-9'),
      till.returnNotFoundText(new Error('x'), 'SINV-9'),
      tillRefusalText(new ApiError(404, 'NOT_FOUND', 'x')),
      [
        /returnNotFoundText\(err, invoice\.value\.trim\(\)\) \?\? handleError\(err\)/.test(
          read('ui/src/components/till/ReturnForm.vue')
        ),
        /returnNotFoundText\(err, String\(body\.returnAgainst \?\? ''\)\) \?\?\s*handleError\(err\)/.test(
          read('ui/src/pages/Till.vue')
        ),
      ],
    ],
    [
      [],
      `${translate('en', 'till.return.notFound', {
        invoice: 'SINV-9',
      })} (NOT_FOUND)`,
      `${translate('en', 'till.return.notFound', {
        invoice: 'SINV-9',
      })} (NOT_FOUND)`,
      null,
      null,
      [...till.RETURN_SOURCE_FIELDS].sort(),
      null,
      null,
      null,
      [true, true],
    ],
    'the return form’s unknown invoice in words with its number, in en, vi and pl (its lookup’s and its send’s field, the server’s); an unknown session, another refusal, or NOT_FOUND on any other till call, as before'
  );
  // #58: that the till and closing pages say them is checked on the
  // mounted pages ("ui #58 (#21): the till pages, mounted …").
  // 3. The weight barcode: the core's POSSettings fields, as the tills view
  // gives them.
  const pos = JSON.parse(
    read('schemas/app/inventory/Point of Sale/POSSettings.json')
  ) as { fields: { fieldname: string; fieldtype: string }[] };
  const f = (n: string) => pos.fields.find((x) => x.fieldname === n);
  t.deepEqual(
    [
      f('weightBarcodePrefix')?.fieldtype,
      f('itemCodeDigits')?.fieldtype,
      f('itemWeightDigits')?.fieldtype,
    ],
    ['Data', 'Int', 'Int'],
    'POSSettings: a text prefix (leading zeros kept), item code digits, item weight digits'
  );
  const views = read('agent-tools/till/tillViews.ts');
  t.ok(
    /prefix: String\(pos\.weightBarcodePrefix/.test(views) &&
      /itemCodeDigits: Number\(pos\.itemCodeDigits/.test(views) &&
      /weightDigits: Number\(pos\.itemWeightDigits/.test(views),
    'the tills view: prefix, itemCodeDigits, weightDigits'
  );
  t.deepEqual(
    till.parseScan('021234500125', {
      prefix: '02',
      itemCodeDigits: 5,
      weightDigits: 5,
    }),
    { code: '12345', weight: '125' },
    'a weight barcode with a leading-zero prefix, on the view’s field names'
  );
  // 4. Over/short: signed, as the core's tillSectionProblem.
  t.ok(
    /if \(!diff\.eq\(os\)\)/.test(core),
    'the core requires over/short = difference, signed (the page checks the same)'
  );
  // 5. Split tender: cash + card on one sale, change from cash only.
  const methods = [
    { name: 'Cash', type: 'Cash' as const, account: 'C' },
    { name: 'Card', type: 'Bank' as const, account: 'B' },
  ];
  const paid = [
    { method: 'Card', amount: '27500' },
    { method: 'Cash', amount: '100000' },
  ];
  const ps = till.paymentState('93500.00', paid, methods);
  t.deepEqual(
    [ps.problem, ps.change],
    [null, '34000.00'],
    'card 27,500 + cash 100,000 for 93,500: change 34,000, from the cash'
  );
  t.deepEqual(
    till.paymentsBody(paid, ps.change, methods),
    [
      { method: 'Card', amount: '27500.00' },
      { method: 'Cash', amount: '66000.00' },
    ].map((x) => ({
      ...x,
      amount: till.paymentsBody([x], '0', methods)[0].amount,
    })),
    'the payments sent: the card as given, the cash net of change (they add up to the total)'
  );
  t.equal(
    till
      .paymentsBody(paid, ps.change, methods)
      .reduce((a, x) => a + Number(x.amount), 0),
    93500,
    'and they add up to the total'
  );
  t.equal(
    till.paymentState(
      '93500.00',
      [
        { method: 'Card', amount: '95000' },
        { method: 'Cash', amount: '1000' },
      ],
      methods
    ).problem,
    'nonCashOver',
    'a card paying over the total: refused (change comes from cash only)'
  );
  // 6. Asked again; superseded.
  const counted = {
    status: 'closingRequested',
    closedAt: '2026-11-29T21:00:00Z',
  };
  const b = (o: Record<string, unknown>) => ({
    status: 'pending',
    effectiveStatus: 'pending',
    ...o,
  });
  t.deepEqual(
    [
      till.canRequestAgain(counted, b({ effectiveStatus: 'stale' })),
      till.canRequestAgain(
        counted,
        b({ status: 'rejected', effectiveStatus: 'rejected' })
      ),
      till.canRequestAgain(
        counted,
        b({ status: 'approved', effectiveStatus: 'approved', notCurrent: [{}] })
      ),
      till.canRequestAgain(counted, b({})),
      till.canRequestAgain(
        counted,
        b({ status: 'approved', effectiveStatus: 'approved' })
      ),
      till.canRequestAgain(
        counted,
        b({ effectiveStatus: 'superseded', supersededBy: 'APB-2' })
      ),
      till.canRequestAgain(
        counted,
        b({
          status: 'approved',
          effectiveStatus: 'superseded',
          supersededBy: 'APB-3',
          notCurrent: [{}],
        })
      ),
      till.canRequestAgain({ status: 'open', closedAt: null }, null),
      till.canRequestAgain({ ...counted, status: 'posted' }, null),
      till.canRequestAgain({ ...counted, status: 'closed' }, null),
    ],
    [true, true, true, false, false, false, false, false, false, false],
    'asked again: stale, rejected, or approved but no longer able to post; never a current one, a superseded one, an open, a posted or an empty closed session'
  );
  t.equal(
    view.postingNotice({
      decision: { decision: 'approve' },
      posted: 0,
      documents: 3,
      effectiveStatus: 'superseded',
    }),
    null,
    'a superseded batch offers no posting'
  );
  // #58: the batch page's superseded state and the session page's ask
  // again are checked on the mounted pages, on the suite's server ("ui r33
  // (#21)", step 11).
  t.end();
});

test('ui r28: refusal codes in words, pinned to the server’s list; accounts on groups and goods received not invoiced, on a real server', async (t) => {
  const { session } = await import('../src/lib/session');
  const { SUBMIT_REFUSAL_CODES: SERVER_CODES } = await import(
    'agent-tools/approvalEvents'
  );
  const { SUBMIT_REFUSAL_CODES, refusalKey } = await import(
    '../src/lib/refusals'
  );
  // 1. The codes: exactly the server's, each in words in every language.
  t.deepEqual(
    [...SUBMIT_REFUSAL_CODES].sort(),
    [...SERVER_CODES].sort(),
    'the page knows exactly the codes the core and tools record as a refused submit (a new one fails here until it has words)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      SUBMIT_REFUSAL_CODES.filter((c) => !(`refusal.${c}` in TABLES[lang])),
      [],
      `${lang}: a sentence for each`
    );
  t.equal(
    refusalKey('SOMETHING_NEW'),
    null,
    'an unknown code: no words (the server’s text as given)'
  );
  const note = path.join(root, 'ui/src/components/LapsedNote.vue');
  const lapsed = {
    at: '2026-03-01T10:00:00.000Z',
    code: 'PERIOD_LOCKED',
    discarded: { schemaName: 'JournalEntry', name: 'JV-9001' },
    by: 'ui-test-agent',
  };
  const message =
    'JournalEntry JV-9001 is dated 2026-01-16, and the books are closed up to 2026-01-31: it was not posted.';
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const html = await renderSfc(note, {
      lapsed,
      refusals: [
        {
          at: lapsed.at,
          schemaName: 'JournalEntry',
          name: 'JV-9001',
          code: 'PERIOD_LOCKED',
          message,
        },
        {
          at: lapsed.at,
          schemaName: 'JournalEntry',
          name: 'JV-9001',
          code: 'SOMETHING_NEW',
          message: 'new words',
        },
      ],
    });
    const text = html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ');
    t.ok(
      text.includes(translate(lang, 'refusal.PERIOD_LOCKED')) &&
        /data-test="refusal-code"[^>]*>PERIOD_LOCKED</.test(html) &&
        /<details[\s\S]*data-test="refusal-message"[^>]*>JournalEntry JV-9001 is dated/.test(
          html
        ) &&
        text.includes(translate(lang, 'lapsed.serverWords')) &&
        text.includes('SOMETHING_NEW: new words'),
      `${lang}: a known code in words (the code and the server’s text kept, folded); an unknown one as given`
    );
  }
  session.lang = 'en';

  // 2. Accounts on groups, on the suite's server: a party pointed at a group.
  const fyo = getFyo();
  const group = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, rootType: 'Asset' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  await agentTool('create_party', {
    idempotencyKey: key('party'),
    name: 'R28 Group Test Party',
    role: 'Customer',
  });
  const before = (await fyo.getValue(
    'Party',
    'R28 Group Test Party',
    'defaultAccount'
  )) as string | null;
  await fyo.db.update('Party', {
    name: 'R28 Group Test Party',
    defaultAccount: group,
  });
  try {
    const v = (
      await api.view<{ groupAccountReferences: GroupAccountReferencesView }>(
        APPROVER_TOKEN,
        'group-account-references'
      )
    ).groupAccountReferences;
    const ref = v.references.find((r) => r.name === 'R28 Group Test Party');
    t.deepEqual(
      [
        ref?.schemaName,
        ref?.fieldname,
        ref?.account,
        ref && groupFix(ref).kind,
        ref && referenceSchemaKey(ref.schemaName),
      ],
      ['Party', 'defaultAccount', group, 'none', 'groupRefs.schema.Party'],
      'the view names the party, its field and the group; no tool fixes it yet, said in words'
    );
    t.ok(
      typeof v.entriesOnGroups === 'number' && Array.isArray(v.entries),
      'and counts the entries on groups'
    );
  } finally {
    await fyo.db.update('Party', {
      name: 'R28 Group Test Party',
      defaultAccount: before ?? null,
    });
  }
  t.deepEqual(
    [
      groupFix({
        schemaName: 'Item',
        name: 'X',
        fieldname: 'incomeAccount',
        account: 'G',
        fix: 'update_item incomeAccount',
      }),
      groupFix({
        schemaName: 'InventorySettings',
        name: 'InventorySettings',
        fieldname: 'stockInHand',
        account: 'G',
        fix: 'update_inventory_settings stockInHand',
      }).kind,
      groupFix({
        schemaName: 'Tax',
        name: 'T',
        fieldname: 'account',
        account: 'G',
        fix: "update_tax_template (the row's account); a template posted documents used is frozen: create_tax_template a new one",
      }).kind,
      groupFix({
        schemaName: 'Odd',
        name: 'O',
        fieldname: 'f',
        account: 'G',
        fix: 'something else',
      }),
    ],
    [
      { kind: 'tool', tool: 'update_item incomeAccount' },
      'tool',
      'tax',
      { kind: 'given', text: 'something else' },
    ],
    'each fix the tool gives, in words; one the page does not know, as given'
  );
  // Every place the core can name, in words: the settings singles with an
  // account field (the server's schemas) and the core's MASTER_ACCOUNTS
  // (read from its source: it is not exported).
  const singles = Object.values(fyo.schemaMap)
    .filter(
      (sch) =>
        sch?.isSingle &&
        sch.fields.some(
          (f) =>
            f.fieldtype === 'Link' &&
            (f as { target?: string }).target === 'Account'
        )
    )
    .map((sch) => sch!.name);
  const src = fs.readFileSync(
    path.join(root, 'models/Transactional/groupAccounts.ts'),
    'utf8'
  );
  const block = /const MASTER_ACCOUNTS[\s\S]*?\n\];/.exec(src)?.[0] ?? '';
  const masters = [...block.matchAll(/ModelNameEnum\.(\w+)/g)].map((m) =>
    m[1] === 'TaxDetail' ? 'Tax' : m[1]
  );
  t.ok(masters.length >= 7, `the core's masters read (${masters.join(', ')})`);
  t.deepEqual(
    [...new Set([...singles, ...masters])]
      .filter((x) => !referenceSchemaKey(x))
      .sort(),
    [],
    'every settings single and master the core can name has words (a new one fails here)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      GROUP_REFERENCE_SCHEMAS.filter(
        (x) => !(`groupRefs.schema.${x}` in TABLES[lang])
      ),
      [],
      `${lang}: each place in words`
    );

  // 3. Goods received not invoiced: the view, and the page's own sums.
  const rnb = (
    await api.view<{ receivedNotBilled: ReceivedNotBilledView }>(
      APPROVER_TOKEN,
      'received-not-billed',
      {
        asOf: '2026-12-31',
      }
    )
  ).receivedNotBilled;
  t.ok(
    typeof rnb.account === 'string' &&
      Array.isArray(rnb.receipts) &&
      Array.isArray(rnb.unattributed) &&
      typeof rnb.balance === 'string' &&
      rnb.ties === rnbSums(rnb).zero,
    `the view as the page reads it; the page's sums agree with the server's ties (${rnb.ties})`
  );
  const view = (
    open: string[],
    un: string[],
    balance: string,
    ties: boolean
  ): ReceivedNotBilledView => ({
    asOf: '2026-06-30',
    account: '3389',
    receipts: open.map((o, i) => ({
      receipt: `PREC-${i}`,
      date: '2026-06-01',
      party: 'P',
      invoices: [],
      received: o,
      billed: '0.00',
      open: o,
      priceDifferences: [],
    })),
    unattributed: un.map((a, i) => ({
      referenceType: 'PurchaseInvoice',
      referenceName: `PINV-${i}`,
      amount: a,
    })),
    balance,
    ties,
  });
  t.deepEqual(
    rnbSums(view(['0.10', '0.20'], ['500000.00'], '500000.30', true)),
    {
      open: '0.30',
      unattributed: '500000.00',
      explained: '500000.30',
      difference: '0.00',
      zero: true,
    },
    'exact: 0.10 + 0.20 is 0.30, and it ties'
  );
  t.deepEqual(
    rnbSums(view(['320000.00'], [], '500000.00', false)).difference,
    '-180000.00',
    'a difference, shown as it is (together − balance)'
  );
  const bad = await (async () => {
    try {
      await api.view(APPROVER_TOKEN, 'received-not-billed', {
        asOf: '2026-13-45',
      });
      return null;
    } catch (e) {
      return e as ApiError;
    }
  })();
  t.ok(
    bad && viewFieldIssues(bad)?.asOf,
    'a date the view refuses: said at the date field'
  );

  // 4. Wiring, mounted (#58; was: router.ts, NavBar, GroupAccounts and
  // ReceivedNotBilled read as text).
  const n28 = await navAt(['/group-accounts', '/stock/received-not-billed']);
  t.deepEqual(
    [
      n28['/group-accounts'].name,
      n28['/group-accounts'].row.includes('/group-accounts'),
      n28['/group-accounts'].label,
      n28['/stock/received-not-billed'].name,
      n28['/stock/received-not-billed'].row.includes(
        '/stock/received-not-billed'
      ),
      n28['/stock/received-not-billed'].label,
    ],
    [
      'group-accounts',
      true,
      translate('en', 'nav.lists'),
      'received-not-billed',
      true,
      translate('en', 'nav.stock'),
    ],
    'both pages routed: accounts on groups in Lists, received not invoiced in Stock'
  );
  const asked28: string[] = [];
  const mocks28 = (answer?: ReceivedNotBilledView) => ({
    'lib/useApi': {
      api: {
        ...api,
        view: (
          tk: string,
          n: string,
          q?: Record<string, string | undefined>
        ) => {
          asked28.push(n);
          return n === 'received-not-billed' && answer
            ? Promise.resolve({ receivedNotBilled: answer })
            : api.view(tk, n, q);
        },
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  });
  const ga28 = await mountApp(
    'GroupAccounts.vue',
    '/group-accounts',
    {},
    mocks28()
  );
  ga28.unmount();
  const rnbPage = async (answer: ReceivedNotBilledView) => {
    const m = await mountApp(
      'ReceivedNotBilled.vue',
      '/stock/received-not-billed',
      {},
      mocks28(answer)
    );
    for (let i = 0; i < 40 && !m.byTest('rnb-figures').length; i++)
      await settle(2);
    const receipts = cardsOf(m.byTest('rnb-receipts')[0]);
    const out = {
      disagree: m.byTest('rnb-disagree').length,
      cards: [
        ['tbl', 'tbl-cards', 'tbl-cards-md'].every((c) =>
          receipts.classes.includes(c)
        ),
        receipts.role,
      ],
    };
    m.unmount();
    return out;
  };
  const agrees = await rnbPage(
    view(['0.10', '0.20'], ['500000.00'], '500000.30', true)
  );
  const disagrees = await rnbPage(view(['320000.00'], [], '500000.00', true));
  t.deepEqual(
    [
      ['group-account-references', 'received-not-billed'].every((v) =>
        asked28.includes(v)
      ),
      agrees.disagree,
      disagrees.disagree,
    ],
    [true, 0, 1],
    'each page reads its view; a disagreement between the server’s tie and the page’s sums is said'
  );
  t.deepEqual(
    agrees.cards,
    [true, 'table'],
    'r29: the received-not-invoiced receipts are cards below 768 px, still a table (verifier-2 r40 note 1)'
  );
  t.end();
});

test('ui r30 (#45): a party’s statement and the overdue list, on a real server', async (t) => {
  const st = await import('../src/lib/statement');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  // 1. Pinned to agent-dev's source: the buckets and the line kinds.
  const core = read('agent-tools/tools/partyStatement.ts');
  const coreBuckets = [
    ...(/export const BUCKETS = \[([^\]]*)\]/.exec(core)?.[1] ?? '').matchAll(
      /'([^']+)'/g
    ),
  ].map((m) => m[1]);
  t.deepEqual(
    [...st.BUCKETS],
    coreBuckets,
    `the ageing's buckets, in the core's order (${coreBuckets.join(', ')})`
  );
  const kindExpr = /const kind =([\s\S]*?);/.exec(core)?.[1] ?? '';
  const literal = [
    ...[...kindExpr.matchAll(/'([A-Z][^']*)'/g)].map((m) => m[1]),
    ...[...core.matchAll(/kind: '([A-Z][^']*)'/g)].map((m) => m[1]),
  ];
  t.ok(
    literal.length >= 4,
    `the core's kinds read (${[...new Set(literal)].join(', ')})`
  );
  t.deepEqual(
    [...new Set(literal)].filter((k) => !st.lineKindKey(k)),
    [],
    'every kind the core names has words (plus Receive and Pay, a payment’s type)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      [
        ...st.LINE_KINDS.map((k) => st.lineKindKey(k) as string),
        ...st.BUCKETS.map((b) => `statement.bucket.${b}`),
      ].filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: each kind and bucket in words`
    );
  t.deepEqual(
    [
      st.thisMonth('2026-02-15'),
      st.thisMonth('2028-02-03'),
      st.thisMonth('2026-12-31'),
    ],
    [
      { from: '2026-02-01', to: '2026-02-28' },
      { from: '2028-02-01', to: '2028-02-29' },
      { from: '2026-12-01', to: '2026-12-31' },
    ],
    'the default period: this month'
  );

  // 2. On the suite's server: a customer, two posted invoices.
  const fyo = getFyo();
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  await agentTool('create_party', {
    idempotencyKey: key('r30-party'),
    name: 'R30 Statement Customer',
    role: 'Customer',
  });
  await agentTool('create_item', {
    idempotencyKey: key('r30-item'),
    name: 'R30 Advice',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax: null,
  });
  const post = async (date: string, rate: string) => {
    const inv = await agentTool('create_draft_sales_invoice', {
      idempotencyKey: key('r30-inv'),
      party: 'R30 Statement Customer',
      date,
      items: [{ item: 'R30 Advice', quantity: 1, rate, tax: null }],
    });
    const req = await agentTool('request_approval', {
      idempotencyKey: key('r30-req'),
      schemaName: 'SalesInvoice',
      name: inv.name,
    });
    await api.decide(APPROVER_TOKEN, String(req.approval.id), {
      decision: 'approve',
      approverId: 'Demo Approver',
      reason: 'checked (synthetic, r30)',
    });
    await agentTool('submit_document', {
      idempotencyKey: key('r30-post'),
      schemaName: 'SalesInvoice',
      name: inv.name,
    });
    return inv.name as string;
  };
  const jan = await post('2026-01-10', '100.00');
  const mar = await post('2026-03-05', '250.00');
  const view = (
    await api.view<{
      partyStatement: import('../src/lib/statement').PartyStatementView;
    }>(APPROVER_TOKEN, 'party-statement', {
      party: 'R30 Statement Customer',
      from: '2026-03-01',
      to: '2026-03-31',
    })
  ).partyStatement;
  t.deepEqual(
    [
      view.side,
      view.opening,
      view.lines?.map((l) => [l.name, l.kind, l.amount, l.balance]),
      view.closing,
    ],
    ['receivable', '100.00', [[mar, 'Invoice', '250.00', '350.00']], '350.00'],
    'March: opening 100 (January’s invoice), the March invoice, closing 350'
  );
  t.deepEqual(
    [
      view.ageing.buckets['61-90'],
      view.ageing.buckets['1-30'],
      view.ageing.onAccount,
      view.ageing.total,
      view.ageing.difference,
    ],
    ['100.00', '250.00', '0.00', '350.00', '0.00'],
    'the ageing at 31 March: 100 in 61–90, 250 in 1–30, difference 0'
  );
  t.deepEqual(st.statementProblems(view), [], 'the page’s own sums agree');
  const csv = (
    await api.view<{
      partyStatement: import('../src/lib/statement').PartyStatementView;
    }>(APPROVER_TOKEN, 'party-statement', {
      party: 'R30 Statement Customer',
      from: '2026-03-01',
      to: '2026-03-31',
      format: 'csv',
    })
  ).partyStatement;
  t.ok(
    typeof csv.csv === 'string' && csv.csv.includes(mar) && !csv.lines,
    'format=csv: the CSV the Download button saves'
  );
  const overdue = async (min: number) =>
    (
      await api.view<{ overdue: import('../src/lib/statement').OverdueView }>(
        APPROVER_TOKEN,
        'overdue',
        { asOf: '2026-03-31', minDaysOverdue: String(min) }
      )
    ).overdue;
  const o30 = await overdue(30);
  const mine30 = o30.parties.find((p) => p.party === 'R30 Statement Customer');
  t.deepEqual(
    [
      mine30?.items.map((i) => [i.name, i.daysOverdue, i.outstanding]),
      mine30?.total,
    ],
    [[[jan, 80, '100.00']], '100.00'],
    'overdue at 30 days: only January’s invoice, 80 days, 100'
  );
  t.equal(
    (await overdue(1)).parties.find((p) => p.party === 'R30 Statement Customer')
      ?.items.length,
    2,
    'at 1 day: both'
  );
  t.equal(
    st.overdueTotal(o30),
    o30.parties.reduce((a, p) => a + Number(p.total), 0).toFixed(2),
    'the list’s total, exact'
  );

  // 3. The page's checks, on a statement that doesn't add up.
  t.deepEqual(
    st.statementProblems({
      ...view,
      ageing: { ...view.ageing, difference: '1.00' },
    }),
    ['statement.problem.difference'],
    'a non-zero difference, said plainly'
  );
  t.deepEqual(
    st.statementProblems({ ...view, closing: '351.00' }),
    ['statement.problem.closing', 'statement.problem.ageing'],
    'a closing that isn’t opening + lines, nor the ageing'
  );
  t.deepEqual(
    st.statementProblems({
      ...view,
      lines: view.lines!.map((l) => ({ ...l, balance: '349.00' })),
    }),
    ['statement.problem.running'],
    'a running balance that isn’t the one before plus its line'
  );
  const bad = await (async () => {
    try {
      await api.view(APPROVER_TOKEN, 'party-statement', {
        party: 'No Such Party',
        from: '2026-03-01',
        to: '2026-03-31',
      });
      return null;
    } catch (e) {
      return e as ApiError;
    }
  })();
  t.ok(bad && bad.status === 404, 'an unknown party: 404 (said on the page)');

  // 4. Wiring, on the pages mounted against the server (#58; was: their
  // templates and the router read as text).
  const R30 = 'R30 Statement Customer';
  const stCalls: [string, Record<string, unknown>][] = [];
  const stFake: Record<string, unknown> = {};
  const stRecording = {
    ...api,
    view: (
      tk: string,
      name: string,
      q?: Record<string, string | undefined>
    ) => {
      stCalls.push([name, { ...(q ?? {}) }]);
      return name in stFake
        ? Promise.resolve(stFake[name])
        : api.view(tk, name, q);
    },
  };
  const stMocks = {
    'lib/useApi': {
      api: stRecording,
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const { today: todayOf } = await import('../src/lib/format');
  const month = st.thisMonth(todayOf());
  const viewCalls = () =>
    stCalls.filter(([n]) => n === 'party-statement').map(([, q]) => q);
  // A customer only, no period asked: this month, no side, the CSV.
  const p1 = await mountApp(
    'PartyStatement.vue',
    `/statement?party=${encodeURIComponent(R30)}`,
    {},
    stMocks
  );
  t.deepEqual(
    [
      viewCalls(),
      p1.byTest('statement-side').length,
      p1.byTest('csv').length,
      p1.byTest('statement-problems').length,
    ],
    [
      [{ party: R30, from: month.from, to: month.to, side: undefined }],
      0,
      1,
      0,
    ],
    'the statement page: the view for this month by default; no side switch for a customer only; the CSV button (the view’s CSV, no second renderer); no problem shown'
  );
  p1.unmount();
  // In both roles: the switch, and the receivable side asked.
  stCalls.length = 0;
  stFake.contacts = { contacts: { party: { role: 'Both' } } };
  const p2 = await mountApp(
    'PartyStatement.vue',
    `/statement?party=${encodeURIComponent(R30)}&from=2026-03-01&to=2026-03-31`,
    {},
    stMocks
  );
  t.deepEqual(
    [
      p2.byTest('statement-side').length,
      p2.where('data-side', 'payable').length,
      viewCalls().map((q) => q.side),
      p2.byTest('statement-line').length > 0,
    ],
    [1, 1, ['receivable'], true],
    'a party in both roles: the side switch, the receivable side by default'
  );
  p2.unmount();
  // A statement whose sums don't agree: the page's own check says so.
  delete stFake.contacts;
  stFake['party-statement'] = {
    partyStatement: { ...view, closing: '351.00' },
  };
  const p3 = await mountApp(
    'PartyStatement.vue',
    `/statement?party=${encodeURIComponent(R30)}&from=2026-03-01&to=2026-03-31`,
    {},
    stMocks
  );
  const probText = p3
    .byTest('statement-problems')
    .map((n) => textOf(n))
    .join(' ');
  t.ok(
    probText.includes(translate('en', 'statement.problem.closing')) &&
      probText.includes(translate('en', 'statement.problem.ageing')),
    'a closing that isn’t opening + lines, nor the ageing: said on the page'
  );
  p3.unmount();
  delete stFake['party-statement'];
  // Routed; Overdue in Lists, also open on a statement; the statement
  // linked from the party's contact page and from the overdue list.
  const nav30 = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    { route: `/statement?party=${encodeURIComponent(R30)}` }
  );
  const overdueLink = allNodes(nav30.root).find(
    (n) => n.tag === 'a' && n.props.href === '/overdue'
  );
  const routeName = (to: string) => String(nav30.router.resolve(to).name);
  t.deepEqual(
    [
      routeName('/statement'),
      routeName('/overdue'),
      overdueLink && textOf(overdueLink).trim(),
      overdueLink?.props['aria-current'],
    ],
    ['party-statement', 'overdue', translate('en', 'nav.overdue'), 'page'],
    'routed (/statement, /overdue); Overdue in Lists, the current one on a statement'
  );
  nav30.unmount();
  const linkTo = (n: import('./sfc').TestNode | undefined) => {
    const href = n?.props.href;
    if (typeof href !== 'string') return null;
    const u = new URL(href, 'http://x');
    return [u.pathname, Object.fromEntries(u.searchParams)];
  };
  const c30 = await mountApp(
    'Contacts.vue',
    `/contacts?party=${encodeURIComponent(R30)}`,
    {},
    stMocks
  );
  const o30page = await mountApp(
    'Overdue.vue',
    '/overdue?asOf=2026-03-20',
    {},
    stMocks
  );
  t.deepEqual(
    [
      linkTo(c30.byTest('contact-statement')[0]),
      linkTo(c30.byTest('contact-loyalty')[0]),
      linkTo(
        o30page
          .byTest('overdue-statement')
          .find((n) => textOf(n).trim() === R30)
      ),
    ],
    [
      ['/statement', { party: R30 }],
      [`/loyalty/customer/${encodeURIComponent(R30)}`, {}],
      ['/statement', { party: R30, from: '2026-03-01', to: '2026-03-20' }],
    ],
    'the statement linked from the party’s page, and from the overdue list (its month, to its date); r20: a customer’s points from the party’s page'
  );
  c30.unmount();
  o30page.unmount();
  t.end();
});

test('ui r33 (#21): the till pages’ calls on the real routes, end to end on the suite’s server (United States)', async (t) => {
  const till = await import('../src/lib/till');
  type TillT = typeof import('../src/lib/till');
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  const fieldsOf = (src: string, name: string) => {
    const m = new RegExp(
      `export interface ${name}(?: extends \\w+)? \\{([\\s\\S]*?)\\n\\}`
    ).exec(src);
    return [...(m?.[1] ?? '').matchAll(/^\s{2}(\w+)\??:/gm)]
      .map((x) => x[1])
      .sort();
  };
  // 1. Pinned to the routes' source.
  const statuses = (
    JSON.parse(
      read('schemas/app/inventory/Point of Sale/TillSession.json')
    ) as { fields: { fieldname: string; options?: { value: string }[] }[] }
  ).fields
    .find((f) => f.fieldname === 'status')!
    .options!.map((o) => o.value)
    .sort();
  t.deepEqual(
    [...till.TILL_STATUSES].sort(),
    statuses,
    `a session's statuses are the core's (${statuses.join(', ')})`
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      till.TILL_STATUSES.filter((s) => !(`till.status.${s}` in TABLES[lang])),
      [],
      `${lang}: each status in words`
    );
  const receiptSrc = read('agent-tools/print/receipt.ts');
  const model = fieldsOf(receiptSrc, 'ReceiptModel');
  t.ok(model.length > 15, `tools-dev's ReceiptModel read (${model.length})`);
  const shown = [
    'company',
    'number',
    'session',
    'till',
    'at',
    'customer',
    'currency',
    'lines',
    'netTotal',
    'discountTotal',
    'taxTotal',
    'grandTotal',
    'payments',
    'change',
    'coupon',
    'loyaltyRedeemed',
    'isReturn',
    'vatInvoiceFollows',
  ];
  t.deepEqual(
    shown.filter((f) => !model.includes(f)),
    [],
    'every field the on-screen receipt shows is in tools-dev’s model'
  );
  const lineFields = fieldsOf(receiptSrc, 'ReceiptLine');
  t.deepEqual(
    ['itemName', 'quantity', 'unit', 'rate', 'discount', 'amount'].filter(
      (f) => !lineFields.includes(f)
    ),
    [],
    'and of its lines'
  );
  t.ok(
    // agent-dev, lead r64: the link carries no cashTendered (stored).
    /pdf: `\/api\/view\/till-receipt\/\$\{encodeURIComponent\(invoice\)\}`/.test(
      read('agent-tools/till/tillWrites.ts')
    ),
    'the sale’s receipt.pdf is the till-receipt view, which the page asks with the token'
  );
  t.deepEqual(
    [
      till.receiptRequest(
        '/api/view/till-receipt/SINV-1001?cashTendered=20.00'
      ),
      till.receiptRequest('/api/view/till-receipt/SINV%2F7'),
      till.receiptRequest('https://elsewhere.example/api/view/till-receipt/X'),
      till.receiptRequest('/api/view/print/SalesInvoice/X'),
    ],
    [
      { route: 'till-receipt/SINV-1001', query: { cashTendered: '20.00' } },
      { route: 'till-receipt/SINV%2F7', query: {} },
      null,
      null,
    ],
    'the receipt link as a view request; any other link is not followed'
  );

  // 2. Masters on the suite's server (synthetic).
  const fyo = getFyo();
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  const income = await leaf({ rootType: 'Income' });
  const expenseLeaf = await leaf({ rootType: 'Expense' });
  const bank = await leaf({ accountType: 'Bank' });
  const PLACE = 'R33 Counter';
  const CUSTOMER = 'R33 Walk-in';
  await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
  await fyo.db.update('POSSettings', { inventory: PLACE });
  await fyo.singles.POSSettings!.load();
  await (
    await fyo.doc.getDoc('PaymentMethod', 'Bank')
  ).setAndSync('account', bank);
  await fyo.doc
    .getNewDoc('Item', {
      name: 'R33 Tea',
      rate: fyo.pesa(4.5),
      for: 'Both',
      trackItem: true,
      incomeAccount: income,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'R33 Cake',
      rate: fyo.pesa(3),
      for: 'Both',
      incomeAccount: income,
    })
    .sync();
  await agentTool('update_accounting_settings', {
    idempotencyKey: key('r33-settings'),
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount: expenseLeaf,
  });
  const rule = await agentTool('create_pricing_rule', {
    idempotencyKey: key('r33-rule'),
    title: 'R33 Cake at 2.00 with a coupon',
    items: [{ item: 'R33 Cake' }],
    discount: { kind: 'rate', value: '2' },
    couponOnly: true,
  });
  await agentTool('create_coupon_code', {
    idempotencyKey: key('r33-coupon'),
    code: 'R33CAKE',
    name: 'R33 Cake coupon',
    pricingRule: rule.name,
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    maximumUse: 5,
  });
  const lp = fyo.doc.getNewDoc('LoyaltyProgram', {
    name: 'R33 Points',
    isEnabled: true,
    fromDate: new Date('2026-01-01T00:00:00'),
    toDate: new Date('2027-12-31T00:00:00'),
    conversionFactor: 0.1,
    expenseAccount: expenseLeaf,
  });
  await lp.append('collectionRules', {
    tierName: 'Base',
    collectionFactor: 1,
    minimumTotalSpent: 1,
  });
  await lp.sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await (
    await fyo.doc.getDoc('Party', CUSTOMER)
  ).setAndSync('loyaltyProgram', 'R33 Points');
  await fyo.doc
    .getNewDoc('Party', { name: 'R33 Supplier', role: 'Supplier' })
    .sync();
  /** Posts drafts as the books do: an agent batch, a Human's approval. */
  const postAgent = async (docs: { schemaName: string; name?: string }[]) => {
    const req = await agentTool('request_batch_approval', {
      idempotencyKey: key('r33-batch'),
      documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
    });
    await api.decide(APPROVER_TOKEN, req.batch.id, {
      decision: 'approve',
      approverId: 'R33 Owner',
      reason: 'checked (synthetic, r33)',
    });
    const out = await agentTool('submit_batch', {
      idempotencyKey: key('r33-submit'),
      batchId: req.batch.id,
    });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'R33 Supplier',
    date: new Date(`${daysAgo(5)}T00:00:00`),
  });
  await pr.append('items', {
    item: 'R33 Tea',
    location: PLACE,
    quantity: 20,
    rate: fyo.pesa(2),
  });
  await pr.sync();
  // An earlier sale on account (2 × 4.50, unpaid): loyalty points earned,
  // and the source of a return.
  const earlier = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: new Date(`${daysAgo(4)}T00:00:00`),
  });
  await earlier.append('items', {
    item: 'R33 Tea',
    quantity: 2,
    rate: fyo.pesa(4.5),
  });
  await earlier.sync();
  const eShp = fyo.doc.getNewDoc('Shipment', {
    party: CUSTOMER,
    date: new Date(`${daysAgo(4)}T00:00:00`),
    backReference: earlier.name,
  });
  await eShp.append('items', {
    item: 'R33 Tea',
    location: PLACE,
    quantity: 2,
    rate: fyo.pesa(4.5),
  });
  await eShp.sync();
  await postAgent([pr, earlier, eShp]);

  // 3. The tills view: the company's one till (no POS profile).
  const tills = (await api.view<{ tills: Any[] }>(APPROVER_TOKEN, 'tills'))
    .tills as import('../src/lib/till').Till[];
  const one = tills[0];
  t.deepEqual(
    [
      tills.length,
      one.name,
      till.tillLabel(one.name),
      one.location,
      one.openSession,
    ],
    [1, null, 'Main till', PLACE, null],
    'one till, no POS profile: name null, said as "Main till"; its location; nothing open'
  );
  t.ok(
    one.cashAccount &&
      one.denominations.length > 3 &&
      one.methods.some((m) => m.name === 'Bank' && m.account === bank),
    `its cash account (${
      one.cashAccount
    }), denominations (${one.denominations.join(
      ', '
    )}), the bank method on ${bank}`
  );

  // 4. Open: 150.00 counted, as the page sends it.
  /** A count as the page sends it, by the till's own denomination strings. */
  const counts = (o: Record<string, string>) =>
    till.countBody(
      one.denominations,
      Object.fromEntries(
        Object.entries(o).map(([k, v]) => [
          one.denominations.find((d) => Number(d) === Number(k)) ?? k,
          v,
        ])
      )
    );
  const opening = counts({ '50': '2', '10': '5' });
  t.equal(till.countTotal(opening), '150.00', 'the count: 150.00');
  const opened = await api.till.open(APPROVER_TOKEN, {
    idempotencyKey: till.tillKey('open'),
    till: one.name,
    openedBy: 'R33 Cashier',
    openingCount: opening,
  });
  const S = opened.session.name;
  t.equal(opened.session.openingTotal, '150.00', `opened ${S}: 150.00`);
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (err) {
      return err as ApiError;
    }
    throw new Error('not refused');
  };
  const twice = await refusal(
    api.till.open(APPROVER_TOKEN, {
      idempotencyKey: till.tillKey('open'),
      openedBy: 'R33 Cashier',
      openingCount: opening,
    })
  );
  t.deepEqual(
    [
      twice.status,
      twice.code,
      tillRefusalText(twice)?.startsWith(
        translate('en', 'till.wait.sessionOpen')
      ),
    ],
    [409, 'SESSION_OPEN', true],
    'a second open: SESSION_OPEN, in words'
  );
  const agentOpen = await fetch(`${server!.url}/api/till/sessions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: JSON.stringify({
      idempotencyKey: till.tillKey('open'),
      openedBy: 'x',
    }),
  });
  const signedOut = await fetch(`${server!.url}/api/till/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  t.deepEqual(
    [agentOpen.status, signedOut.status],
    [403, 401],
    'the agent token: 403; no token: 401 (the page signs out)'
  );

  // 5. A sale: stock, a coupon, loyalty points, split tender.
  const item = async (q: Record<string, string>) =>
    (
      await api.view<{ items: import('../src/lib/till').TillItem[] }>(
        APPROVER_TOKEN,
        'till-items',
        { till: one.name, ...q }
      )
    ).items;
  const [tea] = await item({ barcode: 'R33 Tea' });
  const [cake] = await item({ search: 'r33 cake' });
  t.deepEqual(
    [
      tea?.item,
      tea?.stocked,
      Number(tea?.available),
      cake?.item,
      cake?.available,
    ],
    ['R33 Tea', true, 18, 'R33 Cake', null],
    'till-items: tea stocked, 18 left (20 received, 2 shipped); cake not stocked'
  );
  const cart = till.addToCart([], tea);
  till.addToCart(cart, tea);
  till.addToCart(cart, cake);
  t.deepEqual(till.cartIssues(cart), [], 'the cart is fine');
  const cartSale = {
    customer: CUSTOMER,
    coupon: 'R33CAKE',
    redeemLoyaltyPoints: '5',
    lines: till.cartBody(cart, one.canChangeRate),
  };
  const priced = (await api.till.price(APPROVER_TOKEN, S, cartSale)).priced;
  t.deepEqual(
    [priced.coupon?.applied, Number(priced.loyalty?.points), priced.grandTotal],
    [true, 5, '10.50'],
    'priced: 2 × 4.50 + the cake at 2.00 with the coupon − 5 points (0.50) = 10.50'
  );
  // r33: the price answer's parts didn't add up to its total (discountTotal
  // read discountAmount, loyalty.amount a field the invoice doesn't have);
  // agent-dev's till round (lead r46) fixed both: the discount is the
  // invoice's getTotalDiscount and the loyalty amount the points at the
  // program's factor, so the parts add up and the page shows them. The page
  // still shows the parts only when they do.
  t.deepEqual(
    [
      priced.discountTotal,
      priced.loyalty?.amount,
      till.pricedAddsUp(priced),
      till.pricedAddsUp({
        ...priced,
        netTotal: '11.00',
        loyalty: { points: 5, amount: '0.50' },
      }),
    ],
    ['0.00', '0.50', true, true],
    'the price route’s parts add up (5 points = 0.50; no rule discount here): the parts are shown'
  );
  // r44 (lead: the price breakdown back, pinned to sum to the total): a
  // sale where every part is there: a 10% rule discount, a taxed item and
  // points redeemed. net − discount + tax − loyalty = the grand total.
  // The suite's US chart has no tax account: one under a liability group.
  const [liabilities] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Liability', isGroup: true },
    orderBy: 'name',
    order: 'asc',
    limit: 1,
  })) as { name: string }[];
  const taxLeaf = 'R44 Sales Tax Payable';
  await agentTool('create_account', {
    idempotencyKey: key('r44-tax-account'),
    name: taxLeaf,
    parentAccount: liabilities.name,
    isGroup: false,
    accountType: 'Tax',
  });
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'R44 Sales Tax 8%',
      details: [{ account: taxLeaf, rate: 8 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'R44 Juice',
      rate: fyo.pesa(5),
      for: 'Both',
      incomeAccount: income,
      expenseAccount: expenseLeaf,
      tax: 'R44 Sales Tax 8%',
    })
    .sync();
  await agentTool('create_pricing_rule', {
    idempotencyKey: key('r44-rule'),
    title: 'R44 Juice 10% off',
    items: [{ item: 'R44 Juice' }],
    discount: { kind: 'percentage', value: '10' },
  });
  const [juice] = await item({ search: 'r44 juice' });
  const juiceCart = till.addToCart([], juice);
  till.addToCart(juiceCart, juice);
  const full = (
    await api.till.price(APPROVER_TOKEN, S, {
      customer: CUSTOMER,
      redeemLoyaltyPoints: '3',
      lines: till.cartBody(juiceCart, one.canChangeRate),
    })
  ).priced;
  const nonZero = (x: string | undefined) => Number(x ?? 0) !== 0;
  t.ok(
    nonZero(full.netTotal) &&
      nonZero(full.discountTotal) &&
      nonZero(full.taxTotal) &&
      nonZero(full.loyalty?.amount) &&
      till.pricedAddsUp(full),
    `every part, and they add up: ${full.netTotal} − ${full.discountTotal} + ${full.taxTotal} − ${full.loyalty?.amount} (3 points) = ${full.grandTotal}`
  );
  // The page, mounted on this open session (#58; was: its template read
  // as text): each part on its own line, a zero discount or tax left out,
  // the total always; the parts only when they add up.
  const g33 = globalThis as unknown as { window?: unknown };
  const hadWindow33 = 'window' in g33;
  if (!hadWindow33)
    g33.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  const fire33 = (
    n: import('./sfc').TestNode | undefined,
    key: string,
    e: unknown
  ) => {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') (f as (x: unknown) => unknown)(e);
  };
  // Up to ~10 s: the full suite runs under load.
  const until33 = async (ok: () => boolean) => {
    for (let i = 0; i < 330 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const priceOnPage = async (
    codes: string[],
    fields: Record<string, string>,
    mocks: Record<string, Record<string, unknown>> = {}
  ) => {
    const page = await mountApp('Till.vue', '/till', {}, mocks);
    const byId = (id: string) => page.where('id', id)[0];
    await until33(() => Boolean(byId('till-scan')));
    for (const code of codes) {
      const lines = page.byTest('till-cart-line').length;
      fire33(byId('till-scan'), 'onInput', { target: { value: code } });
      await settle();
      fire33(byId('till-scan'), 'onKeydown', {
        key: 'Enter',
        preventDefault() {},
      });
      await until33(() => page.byTest('till-cart-line').length > lines);
    }
    for (const [id, v] of Object.entries(fields)) {
      fire33(byId(id), 'onInput', { target: { value: v } });
      await settle();
    }
    // The button is enabled once the cart has its lines (under load, the
    // last scan can still be answering).
    await until33(
      () =>
        typeof page.byTest('till-price')[0]?.props.onClick === 'function' &&
        !page.byTest('till-price')[0]?.props.disabled
    );
    await page.click('till-price');
    await until33(() => page.byTest('till-priced').length > 0);
    const shown = [
      'till-priced-net',
      'till-priced-discount',
      'till-priced-tax',
      'till-priced-loyalty',
      'till-grand-total',
    ].filter((id) => page.byTest(id).length > 0);
    const total = page
      .byTest('till-grand-total')
      .map((n) => textOf(n).trim())
      .join('');
    page.unmount();
    return { shown, total };
  };
  try {
    const all33 = await priceOnPage(['R44 Juice', 'R44 Juice'], {
      'till-customer': CUSTOMER,
      'till-points': '3',
    });
    const plain33 = await priceOnPage(['R33 Tea'], {
      'till-customer': CUSTOMER,
    });
    const off33 = await priceOnPage(
      ['R44 Juice'],
      { 'till-customer': CUSTOMER },
      {
        'lib/useApi': {
          api: {
            ...api,
            till: {
              ...api.till,
              price: async (tk: string, name: string, body: unknown) => {
                const out = await api.till.price(tk, name, body as never);
                return {
                  ...out,
                  priced: { ...out.priced, netTotal: '999.00' },
                };
              },
            },
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    const parts = (shown: string[]) =>
      ['net', 'discount', 'tax', 'grand-total'].filter(
        (p) => shown.includes(`till-priced-${p}`) || shown.includes(`till-${p}`)
      );
    t.deepEqual(
      [
        all33.shown,
        parts(plain33.shown),
        parts(off33.shown),
        off33.shown.includes('till-priced-loyalty'),
        Boolean(off33.total),
      ],
      [
        [
          'till-priced-net',
          'till-priced-discount',
          'till-priced-tax',
          'till-priced-loyalty',
          'till-grand-total',
        ],
        ['net', 'grand-total'],
        ['grand-total'],
        false,
        true,
      ],
      `the till page: every part on its own line (two juices, 3 points: total ${all33.total}); a tea alone: net and total, no zero discount or tax line; parts that don't add up: the total only`
    );
  } finally {
    if (!hadWindow33) delete g33.window;
  }
  t.deepEqual(
    [till.pricedPartShown('0.00'), till.pricedPartShown('0.72')],
    [false, true],
    'a zero part is left out'
  );
  // The profile set_till_settings makes is "Main till": said in the
  // viewer's words, as the unnamed till is.
  const { MAIN_TILL } = await import('agent-tools/tools/tillSettings');
  const { session: ses } = await import('../src/lib/session');
  const was = ses.lang;
  try {
    const said = (['en', 'vi', 'pl'] as const).map((l) => {
      ses.lang = l;
      return [
        till.tillLabel(MAIN_TILL),
        till.tillLabel(null),
        till.tillLabel('Quầy 2'),
      ];
    });
    t.deepEqual(
      [till.MAIN_TILL === MAIN_TILL, said],
      [
        true,
        [
          ['Main till', 'Main till', 'Quầy 2'],
          ['Quầy chính', 'Quầy chính', 'Quầy 2'],
          ['Kasa główna', 'Kasa główna', 'Quầy 2'],
        ],
      ],
      'the tool’s "Main till" profile in the viewer’s words (pinned to agent-tools); another till by its name'
    );
    // The core's default payment methods and item unit, in words too
    // (labels only); another name as it is. The approval's stored till
    // section stays as approved.
    const patch = read('backend/patches/createPaymentMethods.ts');
    const itemSchema = JSON.parse(read('schemas/app/Item.json')) as {
      fields: { fieldname: string; default?: string }[];
    };
    const words = (['en', 'vi', 'pl'] as const).map((l) => {
      ses.lang = l;
      return [
        ...till.DEFAULT_METHODS.map((m) => till.methodLabel(m)),
        till.methodLabel('Card'),
        till.unitLabel(till.DEFAULT_UNIT),
        till.unitLabel('Kg'),
      ];
    });
    t.deepEqual(
      [
        till.DEFAULT_METHODS.every((m) => patch.includes(`name: '${m}'`)),
        itemSchema.fields.find((f) => f.fieldname === 'unit')?.default,
        words,
      ],
      [
        true,
        till.DEFAULT_UNIT,
        [
          ['Cash', 'Bank', 'Transfer', 'Card', 'pcs', 'Kg'],
          ['Tiền mặt', 'Ngân hàng', 'Chuyển khoản', 'Card', 'cái', 'Kg'],
          ['Gotówka', 'Bank', 'Przelew', 'Card', 'szt.', 'Kg'],
        ],
      ],
      'the default payment methods (the core’s patch) and unit (Item’s default) in words; others as named (the approved till section as stored: on the mounted batch page, step 9)'
    );
  } finally {
    ses.lang = was;
  }
  // (The parts only when they add up: on the mounted page, above.)
  const paid = [
    { method: 'Bank', amount: '5' },
    { method: 'Cash', amount: '10' },
  ];
  const state = till.paymentState(priced.grandTotal, paid, one.methods);
  t.deepEqual(
    [state.problem, state.change],
    [null, '4.50'],
    'card 5 + cash 10: change 4.50'
  );
  const saleBody = {
    ...cartSale,
    draftedBy: 'R33 Cashier',
    payments: till.paymentsBody(paid, state.change, one.methods),
    cashTendered: till.cashTendered(paid, one.methods),
    expectedGrandTotal: priced.grandTotal,
  };
  const moved = await refusal(
    api.till.sale(APPROVER_TOKEN, S, {
      ...saleBody,
      idempotencyKey: till.tillKey('sale'),
      expectedGrandTotal: '11.00',
    })
  );
  t.deepEqual(
    [moved.status, moved.code],
    [409, 'PRICE_CHANGED'],
    'a total other than the one shown: PRICE_CHANGED, nothing recorded'
  );
  const mismatch = await refusal(
    api.till.sale(APPROVER_TOKEN, S, {
      ...saleBody,
      idempotencyKey: till.tillKey('sale'),
      payments: [{ method: 'Cash', amount: '1.00' }],
      cashTendered: undefined,
    })
  );
  t.deepEqual(
    [mismatch.status, mismatch.code],
    [400, 'PAYMENT_MISMATCH'],
    'payments short of the total: PAYMENT_MISMATCH'
  );
  const saleKey = till.tillKey('sale');
  const sale = (
    await api.till.sale(APPROVER_TOKEN, S, {
      ...saleBody,
      idempotencyKey: saleKey,
    })
  ).sale;
  const replay = await api.till.sale(APPROVER_TOKEN, S, {
    ...saleBody,
    idempotencyKey: saleKey,
  });
  t.deepEqual(
    [replay.replayed, replay.sale.invoice],
    [true, sale.invoice],
    'the same key again (Try again): the same sale, replayed, not a second'
  );
  t.deepEqual(
    [
      sale.payments.map((p) => [p.method, p.amount]),
      sale.change,
      Boolean(sale.shipment),
    ],
    [
      [
        ['Bank', '5.00'],
        ['Cash', '5.50'],
      ],
      '4.50',
      true,
    ],
    `sale ${sale.invoice}: Bank 5.00 + Cash 5.50 (net of change), change 4.50, its shipment`
  );
  const r = sale.receipt;
  t.deepEqual(
    [
      r.number,
      r.grandTotal,
      r.payments.map((p) => [p.method, p.amount]),
      r.change,
      r.coupon?.code,
      r.loyaltyRedeemed?.amount,
      r.vatInvoiceFollows,
      r.status,
    ],
    [
      sale.invoice,
      '10.50',
      [
        ['Bank', '5.00'],
        ['Cash', '10.00'],
      ],
      '4.50',
      'R33CAKE',
      '0.50',
      false,
      'draft',
    ],
    'the receipt model: the draft’s own number, cash as tendered (10.00), change 4.50, the coupon, the points; no VAT line in the US'
  );
  const req = till.receiptRequest(r.pdf);
  // agent-dev, lead r64 (tools-dev's 52ba77b2): the receipt reads the cash
  // handed over stored on the payment, so the link carries none.
  t.deepEqual(
    req?.query ?? {},
    {},
    `the PDF link carries no cashTendered; the receipt reads the stored cash (${r.pdf})`
  );
  const printed = (
    await api.view<{ receipt: PrintResult & { receipt: Any } }>(
      APPROVER_TOKEN,
      req!.route,
      req!.query
    )
  ).receipt;
  const bytes = pdfBytes(printed.pdfBase64);
  t.ok(
    isPdf(bytes) &&
      bytes.length === printed.bytes &&
      printed.receipt.change === '4.50',
    `tools-dev's PDF, as printed (${printed.fileName}, ${printed.bytes} bytes, ${printed.pages} page)`
  );
  t.equal(
    Number((await item({ barcode: 'R33 Tea' }))[0].available),
    16,
    'stock available net of the sale’s shipment, not yet posted: 16'
  );

  // 6. A sale discarded, who and why.
  const extra = (
    await api.till.sale(APPROVER_TOKEN, S, {
      idempotencyKey: till.tillKey('sale'),
      customer: CUSTOMER,
      draftedBy: 'R33 Cashier',
      lines: [{ item: 'R33 Cake', quantity: '1' }],
      payments: [{ method: 'Cash', amount: '3.00' }],
      expectedGrandTotal: '3.00',
    })
  ).sale;
  const gone = await api.till.discard(APPROVER_TOKEN, S, extra.invoice, {
    idempotencyKey: till.tillKey('discard'),
    discardedBy: 'R33 Cashier',
    reason: 'rang up twice',
  });
  t.equal(gone.sale.discarded?.reason, 'rang up twice', 'discarded, with why');

  // 7. A return of the earlier (unpaid) sale: nothing back in cash.
  const src = (
    await api.view<{ source: import('../src/lib/till').ReturnSource }>(
      APPROVER_TOKEN,
      'till-return-source',
      { session: S, invoice: earlier.name! }
    )
  ).source;
  t.deepEqual(
    [
      src.posted,
      src.sameSession,
      src.lines.map((l) => [l.item, Number(l.returnable)]),
    ],
    [true, false, [['R33 Tea', 2]]],
    'the return source: posted, another session’s, 2 returnable'
  );
  const tooMany = await refusal(
    api.till.returnSale(APPROVER_TOKEN, S, {
      idempotencyKey: till.tillKey('return'),
      draftedBy: 'R33 Cashier',
      returnAgainst: earlier.name,
      lines: [{ item: 'R33 Tea', quantity: '3' }],
      refundMethod: 'Cash',
    })
  );
  t.deepEqual(
    [tooMany.status, tooMany.code],
    [409, 'RETURN_EXCEEDS_SOLD'],
    'three back of two: RETURN_EXCEEDS_SOLD'
  );
  const ret = (
    await api.till.returnSale(APPROVER_TOKEN, S, {
      idempotencyKey: till.tillKey('return'),
      draftedBy: 'R33 Cashier',
      returnAgainst: earlier.name,
      lines: [{ item: 'R33 Tea', quantity: '1' }],
      refundMethod: 'Cash',
    })
  ).sale;
  t.deepEqual(
    [ret.isReturn, ret.payments, ret.creditedToAccount, ret.receipt.isReturn],
    [true, [], '4.50', true],
    'returned 1: the sale was unpaid, so 4.50 comes off what is owed and nothing is paid back'
  );

  // 8. The session as the page reads it.
  const sessionOf = async (name: string) =>
    (
      await api.view<{ session: import('../src/lib/till').TillSession }>(
        APPROVER_TOKEN,
        `till-sessions/${encodeURIComponent(name)}`
      )
    ).session;
  const sv = await sessionOf(S);
  const cashLine = sv.expected?.find((e) => e.type === 'Cash');
  t.deepEqual(
    [
      sv.status,
      sv.sales.filter((x) => !x.discarded).length,
      sv.sales.find((x) => x.discarded)?.discarded?.by,
      cashLine?.expected,
    ],
    ['open', 2, 'R33 Cashier', '155.50'],
    'open: a sale and a return kept, the discarded one with who; cash expected 150 + 5.50 = 155.50'
  );

  // 9. Closing short 0.50, 100.00 out to the bank: previewed, then closed.
  const closingBody = {
    closingCount: counts({ '50': '3', '5': '1' }),
    cashOut: { account: bank, amount: '100.00' },
  };
  t.equal(
    till.countTotal(closingBody.closingCount),
    '155.00',
    'counted 155.00'
  );
  const preview = (await api.till.closePreview(APPROVER_TOKEN, S, closingBody))
    .preview;
  t.deepEqual(
    [
      preview.difference,
      preview.section && till.sectionProblems(preview.section),
      preview.warnings,
    ],
    ['-0.50', [], []],
    'the preview: 0.50 short; its section adds up; no warning'
  );
  const wrong = await refusal(
    api.till.close(APPROVER_TOKEN, S, {
      ...closingBody,
      idempotencyKey: till.tillKey('close'),
      closedBy: 'R33 Cashier',
      expectedDifference: '0.00',
    })
  );
  t.deepEqual(
    [wrong.status, wrong.code],
    [409, 'DIFFERENCE_CHANGED'],
    'a difference other than the preview’s: DIFFERENCE_CHANGED'
  );
  const closed = await api.till.close(APPROVER_TOKEN, S, {
    ...closingBody,
    idempotencyKey: till.tillKey('close'),
    closedBy: 'R33 Cashier',
    expectedDifference: preview.difference,
  });
  t.ok(
    closed.batch?.id && !closed.closed,
    `closed: batch ${closed.batch?.id} requested`
  );
  const batchId = closed.batch!.id;
  const batch = (await api.getBatch(APPROVER_TOKEN, batchId)).batch;
  const section = till.tillSectionOf(batch.summary);
  t.deepEqual(
    [
      section?.session,
      section?.difference,
      section && till.sectionProblems(section),
    ],
    [S, '-0.50', []],
    'the batch carries the stored till section; it adds up'
  );
  // #58: the batch's page, mounted (was: BatchDetail and TillSectionCard
  // read as text): the stored section above the summary, its methods as
  // stored, in Vietnamese too (not the till's words for them).
  const { session: ses33 } = await import('../src/lib/session');
  const lang33 = ses33.lang;
  ses33.lang = 'vi';
  const bp33 = await mountApp('BatchDetail.vue', `/a/${batchId}`, {
    id: batchId,
  });
  try {
    const order33 = allNodes(bp33.root);
    const card33 = bp33.byTest('till-section')[0];
    const summary33 = bp33.byTest('summary')[0];
    const methods33 = bp33
      .byTest('till-section-methods')
      .map((n) => textOf(n))
      .join(' ');
    const stored33 = (section?.byMethod ?? []).map((m) => m.method);
    t.deepEqual(
      [
        Boolean(card33 && summary33),
        card33 && summary33
          ? order33.indexOf(card33) < order33.indexOf(summary33)
          : null,
        stored33.length > 0 && stored33.every((m) => methods33.includes(m)),
        stored33.some((m) => till.methodLabel(m) !== m) &&
          stored33.every(
            (m) =>
              till.methodLabel(m) === m ||
              !methods33.includes(till.methodLabel(m))
          ),
      ],
      [true, true, true, true],
      `the batch page (vi): the stored till section above the summary; its methods as stored (${stored33.join(
        ', '
      )}), not in the till's words`
    );
    // #73 (lead r127): the till's first session: the server stores no
    // close to measure against, and the batch page says so (vi).
    const { amt: amt33 } = await import('../src/lib/format');
    const open33 = bp33.byTest('till-section-opening');
    t.deepEqual(
      [
        section?.openingDifference,
        section?.expectedFrom,
        open33.length,
        open33[0]?.props['data-tone'],
        open33[0] ? textOf(open33[0]) : null,
      ],
      [
        null,
        null,
        1,
        'first',
        pack('vi').messages['till.session.openingFirst'].replace(
          '{opening}',
          amt33(section?.openingTotal ?? '', section?.currency)
        ),
      ],
      "the batch page (vi): the till's first session: the server's opening fields are null; the line says there's no earlier count"
    );
  } finally {
    bp33.unmount();
    ses33.lang = lang33;
  }

  // 10. A Delegate can't decide it; the Human approves; posted; the tie.
  const delegate = await refusal(
    api.decide(APPROVER_TOKEN, batchId, {
      decision: 'approve',
      approverId: 'Delegate',
      approverKind: 'delegate',
      reason: 'x',
    })
  );
  t.equal(delegate.status, 403, `a Delegate: 403 (${delegate.code})`);
  await api.decide(APPROVER_TOKEN, batchId, {
    decision: 'approve',
    approverId: 'R33 Owner',
    reason: 'counted and checked (synthetic, r33)',
  });
  const posted = await api.postBatch(APPROVER_TOKEN, batchId, 'R33 Owner');
  t.ok(posted.result.complete, `posted (${posted.result.posted})`);
  const after = await sessionOf(S);
  t.deepEqual(
    [
      after.status,
      after.tie?.ties,
      after.tie?.rows.every((x) => till.sign(x.difference) === 0),
    ],
    ['posted', true, true],
    `posted; the ledger ties to the approved section (${after.tie?.rows.length} rows, each difference 0)`
  );
  t.deepEqual(
    (after.tie?.rows ?? [])
      .map((x) => x.key as string)
      .filter((k) => !(till.TIE_ROW_KEYS as readonly string[]).includes(k)),
    [],
    'every tie row is one the page names'
  );

  // 11. A second session counted 1.00 over: rejected, asked again (the
  // close route with the recorded count), approved, posted, tied.
  const ledger = (await api.view<{ tills: Any[] }>(APPROVER_TOKEN, 'tills'))
    .tills[0].cashBalance;
  t.equal(
    till.minus(ledger, one.cashBalance ?? '0'),
    '-95.00',
    'the till cash account moved by the session exactly: 5.50 taken − 0.50 short − 100.00 out'
  );
  // #73 (lead r125): the Open screen compares with the tills view's
  // lastClose; the server measures the opening against the same close.
  const lastClose = (
    await api.view<{ tills: import('../src/lib/till').Till[] }>(
      APPROVER_TOKEN,
      'tills'
    )
  ).tills[0].lastClose;
  const twoOpened = (
    await api.till.open(APPROVER_TOKEN, {
      idempotencyKey: till.tillKey('open'),
      openedBy: 'R33 Cashier',
      openingCount: counts({ '50': '1' }),
    })
  ).session;
  t.deepEqual(
    [
      lastClose?.session === S,
      twoOpened.expectedFrom,
      twoOpened.expectedAtOpen,
      twoOpened.openingDifference,
    ],
    [
      true,
      lastClose?.session,
      lastClose?.expected,
      till.minus('50.00', lastClose?.expected ?? '0'),
    ],
    `the tills view's lastClose is ${String(lastClose?.session)} (${String(
      lastClose?.expected
    )} left); the open answer measures the 50.00 count against it, as the Open screen does`
  );
  const two = twoOpened.name;
  const twoCount = counts({ '50': '1', '1': '1' });
  const pv2 = (
    await api.till.closePreview(APPROVER_TOKEN, two, {
      closingCount: twoCount,
      cashOut: null,
    })
  ).preview;
  t.equal(pv2.difference, '1.00', 'counted 51.00 against 50.00: 1.00 over');
  const c2 = await api.till.close(APPROVER_TOKEN, two, {
    idempotencyKey: till.tillKey('close'),
    closingCount: twoCount,
    cashOut: null,
    closedBy: 'R33 Cashier',
    expectedDifference: pv2.difference,
  });
  await api.decide(APPROVER_TOKEN, c2.batch!.id, {
    decision: 'reject',
    approverId: 'R33 Owner',
    reason: 'count it again (synthetic)',
  });
  const s2 = await sessionOf(two);
  const b2 = (await api.getBatchItems(APPROVER_TOKEN, c2.batch!.id)).batch;
  t.ok(
    till.canRequestAgain(s2, b2 as Parameters<TillT['canRequestAgain']>[1]),
    `rejected (${s2.status}): the page offers to ask again`
  );
  const recounted = await refusal(
    api.till.close(APPROVER_TOKEN, two, {
      idempotencyKey: till.tillKey('request'),
      closingCount: counts({ '50': '1' }),
      cashOut: null,
      closedBy: 'R33 Cashier',
    })
  );
  t.deepEqual(
    [recounted.status, recounted.code],
    [409, 'COUNT_RECORDED'],
    'asked again with another count: COUNT_RECORDED'
  );
  // #58: asked again from the session page itself, mounted (was: its
  // template read as text): one click sends the close route again with
  // the recorded count and cash-out, under one key.
  const closes33: Record<string, unknown>[] = [];
  const asking33 = {
    ...api,
    till: {
      ...api.till,
      // The first send gets no answer (nothing reaches the server); Try
      // again sends it, under the same key.
      close: (tk: string, name: string, body: Record<string, unknown>) => {
        closes33.push({ name, ...body });
        return closes33.length === 1
          ? Promise.reject(new ApiError(0, 'NETWORK', 'no answer (test)'))
          : api.till.close(tk, name, body);
      },
    },
  };
  const sp33 = await mountApp(
    'TillSession.vue',
    `/till/sessions/${two}`,
    { name: two },
    {
      'lib/useApi': {
        api: asking33,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  let again: { batch?: { id: string } | null } = {};
  try {
    const offered33 = sp33.byTest('till-session-request-again').length;
    // Not awaited: the page waits, blocked, until Try again answers.
    void (
      sp33.byTest('till-session-request-again')[0]?.props.onClick as (
        e: unknown
      ) => unknown
    )?.({});
    await settle();
    const blocked33 = sp33.byTest('till-not-recorded').length;
    void (
      sp33.byTest('till-retry')[0]?.props.onClick as (e: unknown) => unknown
    )?.({});
    // The real close route answers: until the page names the new batch.
    for (let i = 0; i < 100 && !sp33.byTest('till-session-asked').length; i++)
      await new Promise((r) => setTimeout(r, 50));
    const asked33 = sp33
      .byTest('till-session-asked')
      .map((n) => textOf(n))
      .join(' ');
    // The page names the new batch, linked: what the test decides next.
    const askedId = asked33.match(/APB-\d+/)?.[0] ?? null;
    again = { batch: askedId ? { id: askedId } : null };
    t.deepEqual(
      [
        offered33,
        blocked33,
        closes33.length,
        closes33[1]?.name,
        JSON.stringify(closes33[1]?.closingCount),
        closes33[1]?.cashOut ?? null,
        typeof closes33[1]?.idempotencyKey === 'string' &&
          closes33[0]?.idempotencyKey === closes33[1]?.idempotencyKey,
        Boolean(askedId) && askedId !== c2.batch!.id,
      ],
      [
        1,
        1,
        2,
        two,
        JSON.stringify(s2.closingCount ?? []),
        s2.section?.cashOut ?? null,
        true,
        true,
      ],
      `the session page: ask again, one click: the close route again with the recorded count and cash-out; no answer blocks it ("Not recorded"); Try again sends it under the same key; the new batch named (${askedId})`
    );
  } finally {
    sp33.unmount();
  }
  t.ok(
    again.batch?.id && again.batch.id !== c2.batch!.id,
    `asked again as the session page does (the recorded count): ${again.batch?.id}`
  );
  // The batch it replaced, mounted: superseded, its replacement linked, no
  // decision offered and no "ask the agent to request again".
  const old33 = await mountApp('BatchDetail.vue', `/a/${c2.batch!.id}`, {
    id: c2.batch!.id,
  });
  try {
    const sup33 = old33.byTest('superseded')[0];
    t.deepEqual(
      [
        Boolean(sup33),
        sup33
          ? allNodes(sup33).some(
              (n) => n.tag === 'a' && n.props.href === `/a/${again.batch?.id}`
            )
          : null,
        old33.byTest('decide').length,
        old33.byTest('not-current').length,
      ],
      [true, true, 0, 0],
      `the replaced batch ${c2.batch!.id}: superseded, ${
        again.batch?.id
      } linked; no decision; not "ask the agent to request again"`
    );
  } finally {
    old33.unmount();
  }
  await api.decide(APPROVER_TOKEN, again.batch!.id, {
    decision: 'approve',
    approverId: 'R33 Owner',
    reason: 'checked (synthetic, r33)',
  });
  await api.postBatch(APPROVER_TOKEN, again.batch!.id, 'R33 Owner');
  const s2p = await sessionOf(two);
  t.deepEqual(
    [s2p.status, s2p.tie?.ties],
    ['posted', true],
    'over: posted, tied'
  );
  // #73 (lead r127): the second session's batch page measures the opening
  // as the server stored it: against what S left, in words (lead r130).
  {
    const { amt: amtB } = await import('../src/lib/format');
    const sec2 = till.tillSectionOf(
      (await api.getBatch(APPROVER_TOKEN, again.batch!.id)).batch.summary
    );
    const bpB = await mountApp('BatchDetail.vue', `/a/${again.batch!.id}`, {
      id: again.batch!.id,
    });
    try {
      const lineB = bpB.byTest('till-section-opening');
      const diffB = sec2?.openingDifference ?? '';
      const m = (x: string) => amtB(x, sec2?.currency);
      const wordsB =
        till.sign(diffB) === 0
          ? `Opening count ${m('50.00')}: the same as what ${S} left.`
          : `Opening count ${m('50.00')}: ${m(till.magnitude(diffB))} ${
              till.sign(diffB) > 0 ? 'more' : 'less'
            } than ${S} left (${m(sec2?.expectedAtOpen ?? '')}).`;
      t.deepEqual(
        [
          sec2?.expectedFrom,
          sec2?.expectedAtOpen,
          diffB,
          lineB.length,
          lineB[0]?.props['data-tone'],
          lineB[0] ? textOf(lineB[0]) : null,
        ],
        [
          S,
          twoOpened.expectedAtOpen,
          twoOpened.openingDifference,
          1,
          till.sign(diffB) === 0 ? 'same' : 'differs',
          wordsB,
        ],
        `the second session's batch page: the opening 50.00 against what ${S} left (${String(
          sec2?.expectedAtOpen
        )}), as the server stored it: "${wordsB}"`
      );
    } finally {
      bpB.unmount();
    }
  }

  // 12. An empty session: nothing sold, counted even: closed, nothing to post.
  const evenCount = counts({ '50': '1', '1': '1' });
  const three = (
    await api.till.open(APPROVER_TOKEN, {
      idempotencyKey: till.tillKey('open'),
      openedBy: 'R33 Cashier',
      openingCount: evenCount,
    })
  ).session.name;
  const pv3 = (
    await api.till.closePreview(APPROVER_TOKEN, three, {
      closingCount: evenCount,
      cashOut: null,
    })
  ).preview;
  t.deepEqual(
    [pv3.section, pv3.closingTotal, pv3.difference],
    [null, '51.00', '0.00'],
    'the preview of an empty session: no section (no batch), what was counted, even'
  );
  const c3 = await api.till.close(APPROVER_TOKEN, three, {
    idempotencyKey: till.tillKey('close'),
    closingCount: evenCount,
    cashOut: null,
    closedBy: 'R33 Cashier',
    expectedDifference: pv3.difference,
  });
  t.deepEqual(
    [c3.batch, c3.closed?.closingTotal, c3.session.status],
    [null, '51.00', 'closed'],
    'closed with nothing to approve or post'
  );
  const s3 = await sessionOf(three);
  t.deepEqual(
    [s3.status, s3.batch, till.canRequestAgain(s3, null), s3.tie?.ties],
    ['closed', null, false, true],
    'the session: closed, no batch, nothing to ask again, tied'
  );
  const list = (
    await api.view<{ sessions: import('../src/lib/till').TillSessionRow[] }>(
      APPROVER_TOKEN,
      'till-sessions',
      { status: 'closed' }
    )
  ).sessions;
  t.ok(
    list.some((x) => x.name === three),
    'the sessions list filters by closed'
  );
  t.end();
});

test('ui r34 (#22): the import source on the approver pages, and the CSV imports page, on a real server', async (t) => {
  const im = await import('../src/lib/imports');
  const core = await import('agent-tools/imports/csvImport');
  const { session } = await import('../src/lib/session');
  // 1. Pinned to tools-dev's source.
  t.deepEqual(
    [...im.CSV_DOCUMENT_TYPES],
    [...core.CSV_DOCUMENT_TYPES],
    'the document types import_csv makes'
  );
  t.deepEqual(
    [...im.CSV_DATE_FORMATS],
    [...core.DATE_FORMATS],
    'the date formats a mapping reads'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      [
        ...im.CSV_DOCUMENT_TYPES.map((x) => im.csvTypeKey(x) as string),
        'csvImports.delimiter.comma',
        'csvImports.delimiter.semicolon',
        'csvImports.delimiter.tab',
      ].filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: each type and separator in words`
    );
  t.deepEqual(
    [
      im.importSourceOf(null),
      im.importSourceOf({ mapping: null, number: null, importedAt: null }),
      im.importSourceOf({ mapping: 'M', number: '', importedAt: 'x' }),
    ],
    [null, null, { mapping: 'M', number: null, importedAt: 'x' }],
    'an import source: the shape, or null'
  );
  t.deepEqual(
    [
      im
        .importSourceParts({ mapping: 'M', number: 'A-1', importedAt: 'T' })
        .map((p) => p.key),
      im
        .importSourceParts({ mapping: null, number: null, importedAt: 'T' })
        .map((p) => p.key),
    ],
    [
      ['importSource.from', 'importSource.number', 'importSource.on'],
      ['importSource.fromFile', 'importSource.on'],
    ],
    'its words leave out what it does not have'
  );
  const note = path.join(root, 'ui/src/components/ImportSourceNote.vue');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const html = await renderSfc(note, {
        source: {
          mapping: 'R34 Old sales',
          number: 'A-7',
          importedAt: '2026-11-30T09:15:00.000Z',
        },
      });
      const text = html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      t.ok(
        text.includes('R34 Old sales') &&
          text.includes('A-7') &&
          text.includes(translate(lang, 'importSource.unsigned')),
        `${lang}: "${text.slice(0, 90)}…"`
      );
    }
    t.equal(
      (await renderSfc(note, { source: null })).replace(/<!--.*?-->/g, ''),
      '',
      'no import source: nothing shown'
    );
  } finally {
    session.lang = before;
  }

  // 2. On the suite's server: a party mapping and a sales mapping, imported.
  await agentTool('set_csv_mapping', {
    idempotencyKey: key('r34-map-p'),
    name: 'R34 Customers',
    documentType: 'Party',
    delimiter: ';',
    fields: [
      { field: 'name', column: 'Name' },
      { field: 'role', constant: 'Customer' },
      { field: 'email', column: 'Email' },
    ],
  });
  await agentTool('set_csv_mapping', {
    idempotencyKey: key('r34-map-s'),
    name: 'R34 Old sales',
    documentType: 'SalesInvoice',
    dateFormat: 'DD/MM/YYYY',
    fields: [
      { field: 'invoice', column: 'No' },
      { field: 'party', column: 'Customer' },
      { field: 'date', column: 'Date' },
      { field: 'item', column: 'Item' },
      { field: 'quantity', column: 'Qty' },
      { field: 'rate', column: 'Price' },
      { field: 'tax', constant: '' },
    ],
  });
  const parties = await agentTool('import_csv', {
    idempotencyKey: key('r34-imp-p'),
    mapping: 'R34 Customers',
    content: 'Name;Email\nR34 Import Customer;r34@example.test\n',
  });
  const sales = await agentTool('import_csv', {
    idempotencyKey: key('r34-imp-s'),
    mapping: 'R34 Old sales',
    content: [
      'No,Customer,Date,Item,Qty,Price',
      'A-7,R34 Import Customer,15/11/2026,R30 Advice,2,40.00',
      'A-7,R34 Import Customer,15/11/2026,R33 Cake,1,20.00',
      'A-8,R34 Import Customer,16/11/2026,R30 Advice,1,15.00',
    ].join('\n'),
  });
  t.deepEqual(
    [parties.totals.created, sales.totals.created, sales.drafts.length],
    [1, 2, 2],
    'imported: one party; two draft invoices (A-7 of two lines, A-8)'
  );
  const view = await api.view<import('../src/lib/imports').CsvImportsView>(
    APPROVER_TOKEN,
    'csv-imports'
  );
  const mine = view.mappings.filter((m) => m.name.startsWith('R34 '));
  t.deepEqual(
    mine.map((m) => [m.name, m.documentType, m.delimiter, m.dateFormat]),
    [
      ['R34 Customers', 'Party', ';', 'YYYY-MM-DD'],
      ['R34 Old sales', 'SalesInvoice', ',', 'DD/MM/YYYY'],
    ],
    'the view: the mappings, with their formats'
  );
  t.deepEqual(
    mine.map((m) => im.unmappedRequired(m, view.fields[m.documentType])),
    [[], []],
    'each maps every required field of its type (the page warns otherwise)'
  );
  const party = view.fields.Party.map((f) => f.field);
  t.deepEqual(
    im
      .mappedFields(mine[0], view.fields.Party)
      .map((f) => f.field)
      .filter((f) => party.includes(f)),
    ['name', 'role', 'email'],
    'fields shown in the type’s order'
  );
  const last = view.imports.slice(0, 2);
  t.deepEqual(
    last.map((i) => [
      i.mapping,
      i.documentType,
      i.dryRun,
      i.totals?.created,
      i.documents.length,
      i.file?.lines,
      i.file?.sha256.length,
    ]),
    [
      ['R34 Old sales', 'SalesInvoice', false, 2, 2, 4, 64],
      ['R34 Customers', 'Party', false, 1, 1, 2, 64],
    ],
    'the imports, newest first: mapping, type, counts, documents made, the file as its hash and size only'
  );
  t.notOk(
    JSON.stringify(view.imports).includes('r34@example.test'),
    'the file’s content is not in the view (its hash only)'
  );
  const one = await api.view<import('../src/lib/imports').CsvImportsView>(
    APPROVER_TOKEN,
    'csv-imports',
    { mapping: 'R34 Old sales' }
  );
  t.deepEqual(
    [
      one.mappings.map((m) => m.name),
      one.imports.every((i) => i.mapping === 'R34 Old sales'),
      one.history?.map((h) => h.kind),
    ],
    [['R34 Old sales'], true, ['CsvMappingAdded']],
    'one mapping: its imports only, and its history'
  );

  // 3. The import source on the document and on the batch's items.
  const [a7, a8] = sales.drafts as { schemaName: string; name: string }[];
  const doc = await api.view<{ document: Record<string, unknown> }>(
    APPROVER_TOKEN,
    `document/SalesInvoice/${encodeURIComponent(a7.name)}`
  );
  const src = im.importSourceOf(doc.document.importSource);
  t.deepEqual(
    [src?.mapping, src?.number, Boolean(src?.importedAt)],
    ['R34 Old sales', 'A-7', true],
    `the document view: ${a7.name} imported from R34 Old sales, source number A-7, with when`
  );
  const req = await agentTool('request_batch_approval', {
    idempotencyKey: key('r34-batch'),
    documents: [a7, a8].map((d) => ({
      schemaName: d.schemaName,
      name: d.name,
    })),
  });
  const batch = (await api.getBatchItems(APPROVER_TOKEN, req.batch.id)).batch;
  t.deepEqual(
    (batch.items ?? []).map((i) => [i.name, i.importSource?.number]),
    [
      [a7.name, 'A-7'],
      [a8.name, 'A-8'],
    ],
    'the batch items carry it too'
  );
  t.deepEqual(
    [batch.effectiveStatus, batch.integrity.ok],
    ['pending', true],
    'and the batch is current and whole: the import source is outside what is signed'
  );
  await api.decide(APPROVER_TOKEN, req.batch.id, {
    decision: 'reject',
    approverId: 'R34 Owner',
    reason: 'test only (synthetic, r34)',
  });

  // 4. The wiring, on the pages mounted against the server (#58; was:
  // their templates read as text): shown outside the approved content.
  type N34 = import('./sfc').TestNode;
  const ancestors34 = (n: N34) => {
    const out: N34[] = [];
    for (let p = n.parent; p; p = p.parent) out.push(p);
    return out;
  };
  const below = (n: N34, id: string) =>
    allNodes(n).filter((x) => x.props['data-test'] === id);
  const bp34 = await mountApp('BatchDetail.vue', `/a/${req.batch.id}`, {
    id: req.batch.id,
  });
  const items34 = () =>
    (bp34.byTest('items')[0]?.children ?? []).filter((c) => c.tag === 'li');
  // Every item opened: its content (what is signed) on the page too.
  for (const li of items34()) {
    const toggle = li.children.find((c) => c.tag === 'button');
    await (toggle?.props.onClick as (e: unknown) => unknown)?.({});
    await settle();
  }
  const order34 = allNodes(bp34.root);
  t.deepEqual(
    items34().map((li) => {
      const note = below(li, 'import-source')[0];
      const docNode = below(li, 'document')[0];
      return [
        li.props['data-name'],
        note ? textOf(note).includes('A-') : null,
        note
          ? textOf(note).includes(
              li.props['data-name'] === a7.name ? 'A-7' : 'A-8'
            )
          : null,
        Boolean(docNode),
        note ? ancestors34(note).some((a) => a.tag === 'button') : null,
        note && docNode
          ? ancestors34(note).includes(docNode) ||
            ancestors34(docNode).includes(note)
          : null,
        note && docNode
          ? order34.indexOf(note) < order34.indexOf(docNode)
          : null,
      ];
    }),
    [a7.name, a8.name].map((n) => [n, true, true, true, false, false, true]),
    'the batch page: each item’s import source (A-7, A-8), outside its content and its toggle, before the content'
  );
  bp34.unmount();
  const dp34 = await mountApp(
    'DocumentPage.vue',
    `/doc/SalesInvoice/${encodeURIComponent(a7.name)}`,
    { schemaName: 'SalesInvoice', name: a7.name }
  );
  const note34 = dp34.byTest('import-source')[0];
  const doc34 = dp34.byTest('document')[0];
  const card34 =
    note34 && doc34
      ? [doc34, ...ancestors34(doc34)].find((a) => a.parent === note34.parent)
      : undefined;
  const dOrder = allNodes(dp34.root);
  t.deepEqual(
    [
      note34 ? textOf(note34).includes('R34 Old sales') : null,
      note34 ? textOf(note34).includes('A-7') : null,
      Boolean(card34) && card34 !== doc34,
      card34 && note34 ? dOrder.indexOf(card34) < dOrder.indexOf(note34) : null,
    ],
    [true, true, true, true],
    'the document page: below the document’s card, not in it'
  );
  dp34.unmount();
  const used34: string[] = [];
  const reading34 = new Proxy(api, {
    get(target, prop: string) {
      const f = (target as unknown as Record<string, unknown>)[prop];
      return typeof f === 'function'
        ? (...args: unknown[]) => {
            used34.push(prop === 'view' ? `view ${String(args[1])}` : prop);
            return (f as (...a: unknown[]) => unknown).apply(target, args);
          }
        : f;
    },
  });
  const cp34 = await mountApp(
    'CsvImports.vue',
    '/csv-imports',
    {},
    {
      'lib/useApi': {
        api: reading34,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const nav34 = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    { route: '/csv-imports' }
  );
  const link34 = allNodes(nav34.root).find(
    (n) => n.tag === 'a' && n.props.href === '/csv-imports'
  );
  t.deepEqual(
    [
      String(nav34.router.resolve('/csv-imports').name),
      link34 && textOf(link34).trim(),
      link34?.props['aria-current'],
      textOf(cp34.root).includes('R34 Old sales'),
      [...new Set(used34)],
    ],
    [
      'csv-imports',
      translate('en', 'nav.csvImports'),
      'page',
      true,
      ['view csv-imports'],
    ],
    'routed, in Lists; the page only reads (the csv-imports view)'
  );
  nav34.unmount();
  cp34.unmount();
  t.end();
});

test('ui r35 (#45): the statement as tools-dev’s PDF on the statement page; one print path with the till receipt', async (t) => {
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  // 1. The route, through the page's client (the suite's server; r30's
  // synthetic customer and its two posted invoices).
  const out = await api.statementPdf(APPROVER_TOKEN, {
    party: 'R30 Statement Customer',
    from: '2026-03-01',
    to: '2026-03-31',
    side: 'receivable',
  });
  t.ok(
    isPdf(out.bytes) &&
      out.mediaType === 'application/pdf' &&
      /^statement-.*\.pdf$/.test(out.fileName ?? ''),
    `the bytes: a PDF, ${out.bytes.length} bytes, "${out.fileName}"`
  );
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (err) {
      return err as ApiError;
    }
    throw new Error('not refused');
  };
  const unknown = await refused(
    api.statementPdf(APPROVER_TOKEN, {
      party: 'No Such Party R35',
      from: '2026-03-01',
      to: '2026-03-31',
    })
  );
  const backwards = await refused(
    api.statementPdf(APPROVER_TOKEN, {
      party: 'R30 Statement Customer',
      from: '2026-03-31',
      to: '2026-03-01',
    })
  );
  const signedOut = await refused(
    api.statementPdf('', {
      party: 'R30 Statement Customer',
      from: '2026-03-01',
      to: '2026-03-31',
    })
  );
  t.deepEqual(
    [
      unknown.status,
      backwards.status,
      signedOut.status,
      isTokenRefusal(signedOut),
    ],
    [404, 400, 401, true],
    'refusals in the JSON envelope: an unknown party 404, to before from 400, no token 401 (signed out)'
  );
  // 2. The page: the view, save and print of that PDF; the CSV kept; no
  // statement drawn by the page itself (#58: mounted against the server,
  // was: its template read as text).
  const R30 = 'R30 Statement Customer';
  // No browser here: what the PDF frame and the print touch of `window`
  // and the page's body, as a recording stub, put back at the end.
  const g = globalThis as unknown as {
    window?: unknown;
    document?: {
      documentElement?: unknown;
      body: { classList: Record<string, unknown> };
    };
  };
  const hadWindow = 'window' in g;
  const prints: string[] = [];
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      print: () => prints.push('print'),
    };
  const pdfCalls: unknown[] = [];
  let pdfOut: typeof out = out;
  const savedFrom = downloads.length;
  const pdfMocks = {
    'lib/useApi': {
      api: {
        ...api,
        statementPdf: async (tk: string, q: unknown) => {
          pdfCalls.push(q);
          return pdfOut;
        },
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const sp = await mountApp(
    'PartyStatement.vue',
    `/statement?party=${encodeURIComponent(R30)}&from=2026-03-01&to=2026-03-31`,
    {},
    pdfMocks
  );
  const docStub = g.document!;
  const hadRoot = 'documentElement' in docStub;
  if (!hadRoot) docStub.documentElement = { getAttribute: () => null };
  const bodyClass = docStub.body.classList;
  const classAdd = bodyClass.add;
  const classRemove = bodyClass.remove;
  const bodyClasses: string[] = [];
  bodyClass.add = (c: string) => bodyClasses.push(`+${c}`);
  bodyClass.remove = (c: string) => bodyClasses.push(`-${c}`);
  try {
    const buttons = [
      'statement-pdf-view',
      'statement-pdf-print',
      'statement-pdf-save',
      'csv',
    ].map((id) => sp.byTest(id).length);
    await sp.click('statement-pdf-view');
    const viewer = sp.byTest('source-pdf');
    await sp.click('statement-pdf-save');
    await sp.click('statement-pdf-print');
    const printer = sp.byTest('print-pdf');
    t.deepEqual(
      [
        buttons,
        pdfCalls,
        viewer.length,
        viewer[0]?.props.sandbox,
        downloads
          .slice(savedFrom)
          .map(([bytes, name, type]) => [
            (bytes as Uint8Array).length,
            name,
            type,
          ]),
        printer.length,
        sp.byTest('statement-line').length > 0,
      ],
      [
        [1, 1, 1, 1],
        [{ party: R30, from: '2026-03-01', to: '2026-03-31', side: undefined }],
        1,
        'allow-scripts',
        [[out.bytes.length, out.fileName, 'application/pdf']],
        1,
        true,
      ],
      'the statement page: View PDF (the sandboxed viewer), Save PDF, Print (the print frame), beside Download CSV; the PDF fetched once for all three'
    );
    // Another period: the PDF held is dropped (the viewer closes, and the
    // next View fetches the new one).
    await sp.push(
      `/statement?party=${encodeURIComponent(
        R30
      )}&from=2026-02-01&to=2026-03-31`
    );
    const closed = sp.byTest('source-pdf').length;
    await sp.click('statement-pdf-view');
    t.deepEqual(
      [closed, pdfCalls.length, sp.byTest('source-pdf').length],
      [0, 2, 1],
      'another party, period or side: the PDF held is dropped'
    );
    // Bytes that aren't a PDF: refused, said on the page, nothing shown.
    pdfOut = { ...out, bytes: new TextEncoder().encode('<html>not a pdf') };
    await sp.push(
      `/statement?party=${encodeURIComponent(
        R30
      )}&from=2026-01-01&to=2026-03-31`
    );
    await sp.click('statement-pdf-view');
    t.deepEqual(
      [
        sp.byTest('source-pdf').length,
        sp
          .byTest('statement-pdf-error')
          .map((n) => textOf(n).trim())
          .join(''),
      ],
      [
        0,
        translate('en', 'statement.pdf.failed', {
          message: translate('en', 'print.bad'),
        }),
      ],
      'bytes that aren’t a PDF: not shown, said plainly'
    );
  } finally {
    sp.unmount();
  }
  // verifier-2 r54 note 2: with no page mounted, an import gets the real
  // module, not a mounted page's fake (here the download recorder).
  const dlPath = require.resolve('../src/lib/download');
  const dlCached = require.cache[dlPath];
  delete require.cache[dlPath];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const dlNow = require('../src/lib/download') as Record<string, unknown>;
  if (dlCached) require.cache[dlPath] = dlCached;
  t.ok(
    typeof dlNow.downloadBytes === 'function' &&
      !String(dlNow.downloadBytes).includes('downloads.push'),
    'no page mounted: an import gets the real module, not a page’s fake'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      ['view', 'hide', 'print', 'save', 'failed', 'frameTitle']
        .map((k) => `statement.pdf.${k}`)
        .filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: the PDF's words`
    );
  // 3. One print path: the receipt and the statement both print through
  // PdfPrint, which prints only the frame's pictures, each at its page's
  // width. PdfPrint mounted with a frame that draws two pages at once (an
  // 80 mm receipt and an A4 page); the receipt with PdfPrint as a stub.
  const vue = await import('vue');
  const frameModes: unknown[] = [];
  const DrawingFrame = vue.defineComponent({
    props: ['bytes', 'title', 'mode'],
    emits: ['images', 'error'],
    setup(p, { emit }) {
      frameModes.push(p.mode);
      vue.onMounted(() =>
        emit('images', [
          { png: new Uint8Array([1]), width: 226.77 },
          { png: new Uint8Array([2]), width: 595.28 },
        ])
      );
      return () => vue.h('i', { 'data-test': 'drawing-frame' });
    },
  });
  const printedEvents: string[] = [];
  const PdfPrintC = loadSfc(path.join(root, 'ui/src/components/PdfPrint.vue'), {
    './PdfFrame.vue': { default: DrawingFrame },
  });
  const printBytes = vue.shallowRef<Uint8Array | null>(null);
  const PrintHost = vue.defineComponent({
    setup: () => () =>
      vue.h(PdfPrintC as import('vue').DefineComponent, {
        bytes: printBytes.value,
        title: 'Statement',
        onPrinted: () => printedEvents.push('printed'),
      }),
  });
  const pp = mountSfc(PrintHost, {});
  try {
    const nodesOf = (id: string) =>
      allNodes(pp.root).filter((n) => n.props['data-test'] === id);
    const before = [nodesOf('drawing-frame').length, prints.length];
    printBytes.value = out.bytes;
    await settle();
    t.deepEqual(
      [
        before,
        frameModes,
        nodesOf('drawing-frame').length,
        nodesOf('print-page').map((n) =>
          String((n.props.style as Record<string, string>)?.width)
        ),
        prints,
        bodyClasses.filter((c) => c === '+pdf-printing'),
        printedEvents,
      ],
      [
        [0, 0],
        ['print'],
        0,
        ['80mm', '210mm'],
        ['print'],
        ['+pdf-printing'],
        ['printed'],
      ],
      'PdfPrint: the frame in print mode draws the PDF; only its pictures stay, each at its own page’s width (80 mm, A4), then the print dialog, once'
    );
  } finally {
    pp.unmount();
  }
  // The receipt prints through PdfPrint (a stub here), never by itself.
  const handed: number[] = [];
  const StubPrint = vue.defineComponent({
    props: ['bytes', 'title'],
    setup(p) {
      return () => {
        if (p.bytes) handed.push((p.bytes as Uint8Array).length);
        return vue.h('i', { 'data-test': 'stub-print' });
      };
    },
  });
  const viewed: unknown[] = [];
  const rp = mountSfc(
    path.join(root, 'ui/src/components/till/ReceiptPrint.vue'),
    { receipt: { pdf: '/api/view/till-receipt/SINV-R35' } },
    {
      '../PdfPrint.vue': { default: StubPrint },
      '../../lib/useApi': {
        api: {
          view: async (tk: string, route: string, q: unknown) => {
            viewed.push([route, q]);
            return {
              receipt: {
                pdfBase64: Buffer.from(out.bytes).toString('base64'),
                bytes: out.bytes.length,
                fileName: 'receipt-SINV-R35.pdf',
                contentType: 'application/pdf',
              },
            };
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    const printsBefore = prints.length;
    rp.click('till-print');
    await settle();
    t.deepEqual(
      [
        viewed,
        handed.slice(-1),
        allNodes(rp.root).filter((n) => n.tag === 'iframe').length,
        prints.length - printsBefore,
      ],
      [[['till-receipt/SINV-R35', {}]], [out.bytes.length], 0, 0],
      'the receipt prints through PdfPrint: its PDF handed over; no frame or print dialog of its own'
    );
  } finally {
    rp.unmount();
  }
  // What only the stylesheet says: in print, only the pictures show.
  t.ok(
    /body\.pdf-printing \.pdf-print/.test(
      read('ui/src/components/PdfPrint.vue')
    ),
    'PdfPrint’s print styles: only its pictures show while it prints'
  );
  bodyClass.add = classAdd;
  bodyClass.remove = classRemove;
  if (!hadRoot) delete docStub.documentElement;
  if (!hadWindow) delete g.window;
  // verifier-2 r45 note 1: each picture prints at its own page's width.
  const { pointsToMm } = await import('../src/lib/print');
  t.deepEqual(
    [pointsToMm(226.77), pointsToMm(595.28), pointsToMm(612)],
    ['80mm', '210mm', '215.9mm'],
    'a page’s width from points: an 80 mm receipt, A4 (210 mm), US Letter'
  );
  t.end();
});

test('#86 (lead r165): a draft whose pricing or loyalty redemption changed since the request: said on its detail, Approve withheld', async (t) => {
  const v = await import('../src/lib/view');
  const { session } = await import('../src/lib/session');
  const why = ['loyalty program Club is disabled'];
  const base = {
    id: 'APR-1',
    schemaName: 'SalesInvoice',
    name: 'SINV-1',
    status: 'pending',
    effectiveStatus: 'pending',
    action: 'submit',
    posting: [
      { account: 'Debtors', party: 'Loyal', debit: '150.00', credit: '0.00' },
      { account: 'Sales', party: null, debit: '0.00', credit: '150.00' },
    ],
    postsDifferently: null,
    postingChecked: true,
    posted: null,
    documentStatus: 'Draft',
    current: true,
    snapshotValid: true,
  };
  const drifted = { ...base, effectiveStatus: 'stale', pricingDrift: why };
  t.deepEqual(
    [
      v.signedPostingState(base as never),
      v.signedPostingState(drifted as never),
      v.signedPostingState({
        ...drifted,
        postsDifferently: {
          account: 'Sales',
          party: null,
          approved: 'Cr $150.00',
          now: 'Cr $140.00',
        },
      } as never),
    ],
    ['same', 'pricing', 'differs'],
    'the rows the same but the pricing changed: "pricing", not "same"; rows that differ say so first'
  );
  t.deepEqual(
    [
      v.approvalApproveBlockers(base as never),
      v.approvalApproveBlockers(drifted as never),
      v.approvalApproveBlockers({
        ...drifted,
        status: 'approved',
      } as never),
    ],
    [[], ['block.pricingDrift'], []],
    'pending with drift: Approve withheld, saying why; approved: nothing to approve'
  );
  const file = path.join(root, 'ui/src/components/SignedPosting.vue');
  const plain = (h: string) =>
    h
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const html = await renderSfc(file, { approval: drifted });
      t.ok(
        /data-test="pricing-drift"/.test(html) &&
          /data-state="pricing"/.test(html) &&
          plain(html).includes(translate(lang, 'signedPosting.pricingTitle')) &&
          plain(html).includes(
            translate(lang, 'signedPosting.pricing', { why: why.join('; ') })
          ) &&
          !plain(html).includes(translate(lang, 'signedPosting.same')) &&
          (html.match(/data-test="signed-posting-line"/g) ?? []).length === 2,
        `${lang}: why, stale, ask the agent to update it; the signed rows, not "still posts exactly this"`
      );
      const fresh = await renderSfc(file, { approval: base });
      t.notOk(/pricing-drift/.test(fresh), `${lang}: fresh: no warning`);
      t.ok(
        translate(lang, 'block.pricingDrift') !== 'block.pricingDrift',
        `${lang}: the Approve blocker in words`
      );
    }
  } finally {
    session.lang = before;
  }
  t.end();
});

test('ui r36: what a single approval signed it posts, on its detail; a draft that now posts differently said', async (t) => {
  const v = await import('../src/lib/view');
  const { session } = await import('../src/lib/session');
  const posting = [
    {
      account: 'Office Expenses',
      party: null,
      debit: '120.00',
      credit: '0.00',
    },
    { account: 'Cash', party: null, debit: '0.00', credit: '120.00' },
  ];
  const base = {
    action: 'submit',
    posting,
    postsDifferently: null,
    postingChecked: true,
    posted: null,
    documentStatus: 'Draft',
    current: true,
  };
  t.deepEqual(
    [
      v.signedPostingState(base),
      v.signedPostingState({
        ...base,
        postsDifferently: {
          account: 'Cash',
          party: null,
          approved: 'Cr $120.00',
          now: 'Cr $125.00',
        },
      }),
      v.signedPostingState({ ...base, posting: null }),
      v.signedPostingState({ ...base, action: 'cancel', posting: null }),
      v.signedPostingState({ ...base, postingChecked: false }),
      v.signedPostingState({
        ...base,
        posted: { at: 'x', by: 'y' },
        documentStatus: 'Submitted',
      }),
    ],
    ['same', 'differs', 'notRecorded', 'none', 'signed', 'signed'],
    'checked and the same; differs; not recorded (v2/v3); a cancel shows none; unchecked or posted: shown, not claimed the same'
  );
  // Rendered, in each language.
  const file = path.join(root, 'ui/src/components/SignedPosting.vue');
  const approval = (o: Record<string, unknown>) => ({
    approval: {
      id: 'APR-1',
      schemaName: 'JournalEntry',
      name: 'JV-1',
      ...base,
      ...o,
    },
  });
  const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const same = await renderSfc(file, approval({}));
      t.ok(
        /data-state="same"/.test(same) &&
          (same.match(/data-test="signed-posting-line"/g) ?? []).length === 2 &&
          plain(same).includes(translate(lang, 'signedPosting.same')) &&
          !same.includes('posts-differently'),
        `${lang}: the signed rows, "still posts exactly this", no warning`
      );
      const differs = await renderSfc(
        file,
        approval({
          postsDifferently: {
            account: 'Cash',
            party: null,
            approved: 'Cr $120.00',
            now: 'Cr $125.00',
          },
        })
      );
      t.ok(
        /data-test="posts-differently"/.test(differs) &&
          plain(differs).includes(
            translate(lang, 'signedPosting.differs', {
              account: 'Cash',
              approved: 'Cr $120.00',
              now: 'Cr $125.00',
            })
          ) &&
          !plain(differs).includes(translate(lang, 'signedPosting.same')),
        `${lang}: posts differently: the account, approved and now, stale, ask again`
      );
      const old = await renderSfc(file, approval({ posting: null }));
      t.ok(
        /data-test="signed-posting-not-recorded"/.test(old) &&
          !old.includes('posts-differently') &&
          !old.includes('signed-posting-line'),
        `${lang}: an approval made before: not recorded, no warning`
      );
      const cancel = await renderSfc(
        file,
        approval({ action: 'cancel', posting: null })
      );
      t.notOk(
        /signed-posting|posts-differently/.test(cancel),
        `${lang}: a cancel: nothing`
      );
      const newAccount = await renderSfc(
        file,
        approval({
          postsDifferently: {
            account: '6422 Admin',
            party: 'Walk-in',
            approved: 'nothing',
            now: 'Dr $1.00',
          },
        })
      );
      t.ok(
        plain(newAccount).includes(
          translate(lang, 'signedPosting.differs', {
            account: translate(lang, 'signedPosting.accountParty', {
              account: '6422 Admin',
              party: 'Walk-in',
            }),
            approved: translate(lang, 'signedPosting.nothing'),
            now: 'Dr $1.00',
          })
        ) &&
          !/font-semibold[^>]*signed-posting-line|signed-posting-line[^>]*font-semibold/.test(
            newAccount
          ),
        `${lang}: a new account in what it posts now: named with its party, "approved: nothing" in words; no signed row marked`
      );
    }
  } finally {
    session.lang = before;
  }

  // On the suite's server: a journal entry asked for approval signs its posting.
  const je = await draftJE('2026-11-20', '120.00', 'r36 signed posting');
  const req = await agentTool('request_approval', {
    idempotencyKey: key('r36-req'),
    schemaName: 'JournalEntry',
    name: je,
  });
  const got = (await api.getApproval(APPROVER_TOKEN, String(req.approval.id)))
    .approval;
  const sum = (side: 'debit' | 'credit') =>
    (got.posting ?? []).reduce((a, l) => a + Number(l[side]), 0);
  t.deepEqual(
    [
      Array.isArray(got.posting),
      sum('debit'),
      sum('credit'),
      got.postsDifferently,
      got.postingChecked,
      v.signedPostingState(got),
    ],
    [true, 120, 120, null, true, 'same'],
    'the detail: the posting it signed (120 debit, 120 credit), checked, the same'
  );
  const list = (await api.listApprovals(APPROVER_TOKEN, 'pending')).approvals;
  const row = list.find((a) => a.id === got.id);
  t.deepEqual(
    [row?.postingChecked, row?.postsDifferently],
    [false, null],
    'the list does not check (nothing is shown there)'
  );
  // #58: the detail and the list, mounted against the server (was: their
  // templates read as text): the signed posting on the detail only.
  const detail36 = await mountApp('ApprovalDetail.vue', `/a/${got.id}`, {
    id: String(got.id),
  });
  const list36 = await mountApp('ApprovalList.vue', '/approvals');
  t.ok(
    detail36.byTest('signed-posting').length === 1 &&
      detail36.byTest('signed-posting-line').length ===
        (got.posting ?? []).length &&
      allNodes(list36.root).some(
        (n) =>
          n.tag === 'a' && String(n.props.href ?? '').endsWith(`/a/${got.id}`)
      ) &&
      list36.byTest('signed-posting').length === 0 &&
      list36.byTest('posts-differently').length === 0,
    'on the approval detail only: its signed rows there; the list (which lists it) shows none'
  );
  detail36.unmount();
  list36.unmount();
  await api.decide(APPROVER_TOKEN, got.id, {
    decision: 'reject',
    approverId: 'R36 Owner',
    reason: 'test only (synthetic, r36)',
  });
  // Posting differently, approved: the same detail with the server's
  // answer as it would be (postsDifferently, stale). No "the agent posts it
  // next" and no Post now: posting would be refused.
  const differs = {
    ...got,
    status: 'approved',
    effectiveStatus: 'stale',
    decision: {
      decision: 'approve',
      approverId: 'R36 Owner',
      approverKind: 'human',
      reason: 'ok',
      decidedAt: '2026-11-20T00:00:00.000Z',
      signatureValid: true,
    },
    postsDifferently: {
      account: 'Cash',
      party: null,
      approved: 'Cr $120.00',
      now: 'Cr $125.00',
    },
  };
  const differsPage = await mountApp(
    'ApprovalDetail.vue',
    `/a/${got.id}`,
    { id: String(got.id) },
    {
      'lib/useApi': {
        api: { ...api, getApproval: async () => ({ approval: differs }) },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  t.deepEqual(
    [
      differsPage.byTest('posts-differently').length,
      differsPage.byTest('posting').length,
      differsPage.byTest('own-post').length,
    ],
    [1, 0, 0],
    'posting differently: the warning; no "the agent posts it next" and no Post now (posting would be refused)'
  );
  differsPage.unmount();
  t.end();
});

test('ui r39: an unused approval said apart (Not used), and an invoice’s due date on what is approved', async (t) => {
  const v = await import('../src/lib/view');
  // 1. The badge, pinned in each language (the lead's words).
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) => translate(l, 'status.unused')),
    ['Not used', 'Không dùng', 'Nieużyta'],
    'the badge: Not used / Không dùng / Nieużyta'
  );
  const badge = await renderSfc(
    path.join(root, 'ui/src/components/StatusBadge.vue'),
    { status: 'approved', effectiveStatus: 'unused' }
  );
  t.ok(
    /data-status="unused"/.test(badge) &&
      !/success|danger|warning/.test(badge) &&
      badge.includes('Not used'),
    'muted (neither approved’s green nor a warning)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      [
        'unused.posted',
        'unused.postedBy',
        'unused.postedThenCancelled',
        'unused.postedByThenCancelled',
        'unused.cancelled',
        'unused.cancelledBy',
        'unused.discarded',
        'unused.nothing',
        'unused.open',
        'filter.unused',
        'field.dueDate',
      ].filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: the note’s words, the tab, the due date`
    );
  // 2. The note's words, case by case.
  const a = (unused: unknown, documentStatus = 'Submitted') => ({
    schemaName: 'SalesInvoice',
    name: 'SINV-1',
    documentStatus,
    unused: unused as import('../src/lib/view').Unused,
  });
  t.deepEqual(
    [
      v.unusedWords(a({ because: 'posted', by: 'APR-9', message: 'm' })),
      v.unusedWords(a({ because: 'posted', by: null, message: 'm' })),
      v.unusedWords(
        a({ because: 'posted', by: 'APR-9', message: 'm' }, 'Cancelled')
      ),
      v.unusedWords(a({ because: 'cancelled', by: null, message: 'm' })),
      v.unusedWords(a({ because: 'discarded', by: null, message: 'm' }, '')),
      v.unusedWords(a(null)),
    ],
    [
      { key: 'unused.postedBy', by: 'APR-9' },
      { key: 'unused.posted', by: null },
      { key: 'unused.postedByThenCancelled', by: 'APR-9' },
      { key: 'unused.cancelled', by: null },
      { key: 'unused.discarded', by: null },
      null,
    ],
    'posted under one approval (linked) or another; then cancelled; cancelled; discarded; none'
  );
  // 3. Lists: apart from approved; no next step.
  const row = (effectiveStatus: string) =>
    ({
      id: effectiveStatus,
      status: 'approved',
      effectiveStatus,
    } as import('../src/lib/view').ListRow);
  const rows = [row('approved'), row('unused'), row('stale')];
  t.deepEqual(
    [
      v.rowsForFilter(rows, 'approved').map((r) => r.id),
      v.rowsForFilter(rows, 'unused').map((r) => r.id),
      v.rowsForFilter(rows, 'all').length,
    ],
    [['approved', 'stale'], ['unused'], 3],
    'the Approved tab keeps live approvals; Not used has its own tab; All shows all'
  );
  t.equal(
    v.postingNotice({
      decision: { decision: 'approve' },
      posted: 0,
      documents: 1,
      effectiveStatus: 'unused',
    }),
    null,
    'no "the agent posts it next" for an unused approval'
  );

  // 4. On the suite's server: an approval made unused by a batch posting
  // its document; a due date on what is approved.
  const je = await draftJE('2026-11-22', '30.00', 'r39 unused');
  const single = await agentTool('request_approval', {
    idempotencyKey: key('r39-single'),
    schemaName: 'JournalEntry',
    name: je,
  });
  await api.decide(APPROVER_TOKEN, String(single.approval.id), {
    decision: 'approve',
    approverId: 'R39 Owner',
    reason: 'checked (synthetic, r39)',
  });
  // The draft changed after A was approved; B approved and posted it.
  const fyoJe = getFyo();
  const doc = await fyoJe.doc.getDoc('JournalEntry', je, {
    skipDocumentCache: true,
  });
  const rowsJe = doc.accounts as import('fyo/model/doc').Doc[];
  await rowsJe[0].set('debit', fyoJe.pesa(35));
  await rowsJe[1].set('credit', fyoJe.pesa(35));
  await doc.sync();
  const second = await agentTool('request_approval', {
    idempotencyKey: key('r39-second'),
    schemaName: 'JournalEntry',
    name: je,
  });
  t.notEqual(second.approval.id, single.approval.id, 'a second approval, B');
  await api.decide(APPROVER_TOKEN, String(second.approval.id), {
    decision: 'approve',
    approverId: 'R39 Owner',
    reason: 'checked (synthetic, r39)',
  });
  await agentTool('submit_document', {
    idempotencyKey: key('r39-submit'),
    schemaName: 'JournalEntry',
    name: je,
  });
  const got = (
    await api.getApproval(APPROVER_TOKEN, String(single.approval.id))
  ).approval;
  t.deepEqual(
    [
      got.status,
      got.effectiveStatus,
      got.unused?.because,
      v.unusedWords(got)?.key,
      v.postingNotice({
        decision: got.decision,
        posted: got.posted ? 1 : 0,
        documents: 1,
        effectiveStatus: got.effectiveStatus,
      }),
    ],
    ['approved', 'unused', 'posted', 'unused.postedBy', null],
    `the single approval: approved, effectively unused (posted under another: "${got.unused?.message}"); no next step`
  );
  const approvedTab = v.rowsForFilter(
    v.listRows(
      [],
      (await api.listApprovals(APPROVER_TOKEN, 'approved')).approvals
    ),
    'unused'
  );
  t.ok(
    approvedTab.some((r) => r.id === got.id),
    'the list: under Not used'
  );
  // #58: the list's tabs and the detail, mounted against the server (was:
  // their templates read as text).
  const linked = (pg: { root: import('./sfc').TestNode }, id: string) =>
    allNodes(pg.root).some(
      (n) => n.tag === 'a' && String(n.props.href ?? '').endsWith(`/a/${id}`)
    );
  const unusedTab = await mountApp(
    'ApprovalList.vue',
    '/approvals?status=unused'
  );
  const approvedTab2 = await mountApp(
    'ApprovalList.vue',
    '/approvals?status=approved'
  );
  const unusedPage = await mountApp('ApprovalDetail.vue', `/a/${got.id}`, {
    id: String(got.id),
  });
  t.deepEqual(
    [
      linked(unusedTab, String(got.id)),
      linked(approvedTab2, String(got.id)),
      unusedPage.byTest('unused').length,
      unusedPage.byTest('posting').length +
        unusedPage.byTest('own-post').length +
        unusedPage.byTest('current-check').length,
    ],
    [true, false, 1, 0],
    'the list: under Not used, not under Approved; the detail: the note, no next step, no Post now, no current check'
  );
  unusedTab.unmount();
  approvedTab2.unmount();
  unusedPage.unmount();
  const fyo = getFyo();
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'R30 Statement Customer',
    date: new Date('2026-11-23T00:00:00'),
  });
  await inv.append('items', {
    item: 'R30 Advice',
    quantity: 1,
    rate: fyo.pesa(40),
  });
  await inv.set('dueDate', new Date('2026-12-23T00:00:00'));
  await inv.sync();
  const due = await agentTool('request_approval', {
    idempotencyKey: key('r39-due'),
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const dueApproval = (
    await api.getApproval(APPROVER_TOKEN, String(due.approval.id))
  ).approval;
  const shown = v.documentView(dueApproval.snapshot, null);
  t.deepEqual(
    shown.fields.find(([k]) => k === 'field.dueDate'),
    ['field.dueDate', '2026-12-23'],
    'the approval’s snapshot carries the due date; the page shows it as "Due"'
  );
  await api.decide(APPROVER_TOKEN, String(due.approval.id), {
    decision: 'reject',
    approverId: 'R39 Owner',
    reason: 'test only (synthetic, r39)',
  });
  t.end();
});

test('ui r38 (#43): the budgets page, read-only: by fiscal year, history, the variance in words', async (t) => {
  const b = await import('../src/lib/budgets');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  // 1. The lib, case by case.
  const s = (name: string, fromDate: string, toDate: string) => ({
    name,
    fromDate,
    toDate,
    description: null,
    lineCount: 1,
    accountCount: 1,
  });
  const listed = [
    s('Revised 2026', '2026-01-01', '2026-12-31'),
    s('Plan 2027', '2027-01-01', '2027-12-31'),
    s('Original 2026', '2026-01-01', '2026-12-31'),
  ];
  t.deepEqual(
    b
      .budgetsByYear(listed)
      .map((y) => [y.fromDate, y.budgets.map((x) => x.name)]),
    [
      ['2027-01-01', ['Plan 2027']],
      ['2026-01-01', ['Original 2026', 'Revised 2026']],
    ],
    'by fiscal year, the latest first, names in order'
  );
  t.deepEqual(
    [
      b.chosenBudget(listed, ''),
      b.chosenBudget(listed, 'original 2026'),
      b.chosenBudget([], ''),
    ],
    ['Plan 2027', 'original 2026', null],
    'the page shows the one asked for (any case: the view finds it), else the latest year’s first'
  );
  t.deepEqual(
    [
      b.budgetMonths('2026-04-01', '2027-03-31').length,
      b.budgetMonths('2026-04-01', '2027-03-31')[9],
      b.monthEnd('2027-02'),
      b.monthEnd('2028-02'),
    ],
    [12, '2027-01', '2027-02-28', '2028-02-29'],
    'a fiscal year’s months across the new year; a month’s last day'
  );
  t.deepEqual(
    [
      b.varianceWords('70.00'),
      b.varianceWords('-70.5'),
      b.varianceWords('0.00'),
    ],
    [
      { key: 'budgets.over', amount: '70.00' },
      { key: 'budgets.under', amount: '70.50' },
      { key: 'budgets.on', amount: '0.00' },
    ],
    'the variance as the view gives it (actual − budget): over, under, on budget'
  );
  const p = {
    period: '2026-11',
    budget: '100.00',
    actual: '30.00',
    variance: '-70.00',
    cumulativeBudget: '150.00',
    cumulativeActual: '30.00',
    cumulativeVariance: '-120.00',
  };
  t.deepEqual(
    [
      b.cellOf(p, 'variance', false),
      b.cellOf(p, 'actual', false),
      b.cellOf(p, 'budget', true),
      b.cellOf(p, 'variance', true),
    ],
    ['-70.00', '30.00', '150.00', '-120.00'],
    'a month shows the figure chosen, or its running figure'
  );
  t.deepEqual(
    [
      b.isBalanceSheet('Asset'),
      b.isBalanceSheet('Liability'),
      b.isBalanceSheet('Equity'),
      b.isBalanceSheet('Expense'),
      b.isBalanceSheet('Income'),
    ],
    [true, true, true, false, false],
    'balance sheet accounts (the movement, not the balance)'
  );
  const content = (
    lines: [string, string, string][],
    description: string | null = null,
    toDate = '2026-12-31'
  ) => ({
    name: 'P',
    fromDate: '2026-01-01',
    toDate,
    description,
    lines: lines.map(([account, period, amount]) => ({
      account,
      period,
      amount,
    })),
  });
  t.deepEqual(
    b.budgetChangeSummary({
      before: content([
        ['A', '2026-01', '10.00'],
        ['A', '2026-02', '10.00'],
        ['B', '2026-01', '5.00'],
        ['C', '2026-03', '1.00'],
      ]),
      after: content(
        [
          ['A', '2026-01', '10.00'],
          ['A', '2026-02', '12.00'],
          ['C', '2026-03', '1.00'],
          ['D', '2026-04', '7.00'],
        ],
        'new'
      ),
    }),
    {
      lines: [
        { account: 'A', before: '20.00', after: '22.00', months: ['2026-02'] },
        { account: 'B', before: '5.00', after: null, months: ['2026-01'] },
        { account: 'D', before: null, after: '7.00', months: ['2026-04'] },
      ],
      dates: false,
      description: true,
    },
    'a change per account: totals before and after, the months that moved; unchanged accounts left out'
  );
  t.equal(
    b.budgetChangeSummary({
      before: null,
      after: content([['A', '2026-01', '1.00']]),
    }).lines[0].before,
    null,
    'a budget created: every account added'
  );
  t.equal(
    b.budgetCsvName({
      budget: 'Kế hoạch 2026 / bản 2',
      fromPeriod: '2026-01',
      toPeriod: '2026-06',
      account: '642',
      cumulative: true,
    }),
    'budget-Kế-hoạch-2026-bản-2-2026-01-2026-06-642-cumulative.csv',
    'the CSV’s file name'
  );
  // 2. The words, in each language.
  const keys = Object.keys(TABLES.en).filter(
    (k) => k.startsWith('budgets.') || k === 'nav.budgets'
  );
  t.ok(keys.length > 40, `${keys.length} keys`);
  const base = (k: string) => k.replace(/\.(one|few|many|other)$/, '');
  for (const lang of ['vi', 'pl'] as const)
    t.deepEqual(
      [...new Set(keys.map(base))].filter(
        (k) => !(k in TABLES[lang]) && !(`${k}.other` in TABLES[lang])
      ),
      [],
      `${lang}: every budgets word`
    );
  t.deepEqual(
    b.ROOT_TYPES.map((r) => `budgets.root.${r}`).filter(
      (k) => !['en', 'vi', 'pl'].every((l) => k in TABLES[l as 'en'])
    ),
    [],
    'each root type named in en/vi/pl'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) =>
      translate(l, 'budgets.over', { amount: '70' })
    ),
    ['over budget by 70', 'vượt ngân sách 70', 'ponad budżet o 70'],
    'over budget in words'
  );
  // 4. On the suite's server.
  const fyo = getFyo();
  const { dateToISO } = await import('agent-tools/money');
  const [stored] = await fyo.db.getSingleValues({
    fieldname: 'fiscalYearStart',
    parent: 'AccountingSettings',
  });
  const md = (dateToISO(stored?.value) ?? '2026-01-01').slice(5);
  const startYear = md <= '11-24' ? 2026 : 2025;
  const fromDate = `${startYear}-${md}`;
  const end = new Date(`${fromDate}T00:00:00.000Z`);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  end.setUTCDate(end.getUTCDate() - 1);
  const toDate = end.toISOString().slice(0, 10);
  const months = b.budgetMonths(fromDate, toDate);
  const [group] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  for (const name of ['R38 Travel', 'R38 Closed Line'])
    await agentTool('create_account', {
      idempotencyKey: key(`r38-acc-${name.replace(/\s+/g, '-')}`),
      name,
      parentAccount: group.name,
      isGroup: false,
    });
  const other = months.find((m) => m !== '2026-11')!;
  await agentTool('set_budget', {
    idempotencyKey: key('r38-set'),
    name: 'R38 Plan',
    fromDate,
    toDate,
    description: 'synthetic (r38)',
    lines: [
      { account: 'R38 Travel', period: '2026-11', amount: '100' },
      { account: 'R38 Closed Line', period: other, amount: '50' },
    ],
  });
  await agentTool('set_budget', {
    idempotencyKey: key('r38-change'),
    budget: 'r38 plan',
    fromDate,
    toDate,
    description: 'synthetic (r38)',
    lines: [
      { account: 'R38 Travel', period: '2026-11', amount: '120' },
      { account: 'R38 Closed Line', period: other, amount: '50' },
    ],
  });
  await agentTool('set_account_disabled', {
    idempotencyKey: key('r38-off'),
    account: 'R38 Closed Line',
    disabled: true,
  });
  // 30 spent on R38 Travel from Cash, posted through approval.
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-11-24',
    userRemark: 'r38 travel (synthetic)',
    accounts: [
      { account: 'R38 Travel', debit: fyo.pesa(30), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(30) },
    ],
  });
  await je.sync();
  const batch = await requestBatch([je.name as string]);
  await api.decide(APPROVER_TOKEN, batch.id, {
    decision: 'approve',
    approverId: 'R38 Owner',
    reason: 'checked (synthetic, r38)',
  });
  const posted = await agentTool('submit_batch', {
    idempotencyKey: key('r38-submit'),
    batchId: batch.id,
  });
  t.ok(posted.complete, `${je.name} posted`);

  const all = (await api.view(APPROVER_TOKEN, 'budgets', {})) as {
    budgets: import('../src/lib/budgets').BudgetSummary[];
  };
  const mine = all.budgets.find((x) => x.name === 'R38 Plan');
  t.deepEqual(
    mine && [mine.fromDate, mine.toDate, mine.lineCount, mine.accountCount],
    [fromDate, toDate, 2, 2],
    `listed: ${fromDate}..${toDate}, 2 lines, 2 accounts`
  );
  t.ok(
    b
      .budgetsByYear(all.budgets)
      .some(
        (y) =>
          y.fromDate === fromDate &&
          y.budgets.some((x) => x.name === 'R38 Plan')
      ),
    'under its fiscal year'
  );
  const one = (
    (await api.view(APPROVER_TOKEN, 'budgets', { name: 'R38 PLAN' })) as {
      budgets: import('../src/lib/budgets').BudgetDetail[];
    }
  ).budgets[0];
  t.equal(one.name, 'R38 Plan', 'found whatever the case (b10bad36)');
  const hist = one.history.map((h) => ({
    kind: h.kind,
    agentId: h.agentId,
    reason: h.reason,
    at: Boolean(h.at),
    lines: b.budgetChangeSummary(h).lines,
  }));
  t.deepEqual(
    hist.map((h) => [h.kind, h.agentId, h.reason, h.at]),
    [
      ['BudgetAdded', 'ui-test-agent', 'ui test', true],
      ['BudgetChanged', 'ui-test-agent', 'ui test', true],
    ],
    'its history: created, then changed; who, why, when'
  );
  t.deepEqual(
    hist[1].lines,
    [
      {
        account: 'R38 Travel',
        before: '100.00',
        after: '120.00',
        months: ['2026-11'],
      },
    ],
    'the change in words: R38 Travel 100 → 120, one month'
  );
  const vary = async (q: Record<string, string>) =>
    (await api.view(APPROVER_TOKEN, 'budget-variance', {
      budget: 'R38 Plan',
      ...q,
    })) as import('../src/lib/budgets').BudgetVariance;
  const v = await vary({});
  const row = (name: string) => v.rows.find((r) => r.account === name);
  const travel = row('R38 Travel')!;
  const nov = travel.periods.find((x) => x.period === '2026-11')!;
  t.deepEqual(
    [
      nov.budget,
      nov.actual,
      nov.variance,
      b.varianceWords(travel.total.variance),
    ],
    ['120.00', '30.00', '-90.00', { key: 'budgets.under', amount: '90.00' }],
    'R38 Travel in 2026-11: budget 120, actual 30, variance −90: under budget by 90'
  );
  t.deepEqual(
    [
      row('R38 Closed Line')?.disabled,
      row('R38 Closed Line')?.total.budget,
      row(group.name)?.isGroup,
      row(group.name)?.total.budget,
    ],
    [true, '50.00', true, '170.00'],
    'the disabled account’s line still shows, marked; its group sums both'
  );
  // Cash: the month's movement (its ledger's debits − credits), not its
  // balance; other tests post to Cash in this month too.
  const cash = row('Cash');
  const cashLedger = (
    (await api.view(APPROVER_TOKEN, 'ledger', {
      account: 'Cash',
      from: '2026-11-01',
      to: '2026-11-30',
    })) as {
      ledger: {
        totals: { debit: string; credit: string };
        closingBalance: string;
      };
    }
  ).ledger;
  const units = (x: string) => BigInt(Math.round(Number(x) * 100));
  const cashNov =
    cash?.periods.find((x) => x.period === '2026-11')?.actual ?? '';
  t.ok(
    cash &&
      b.isBalanceSheet(cash.rootType) &&
      units(cashNov) ===
        units(cashLedger.totals.debit) - units(cashLedger.totals.credit) &&
      units(cashNov) !== units(cashLedger.closingBalance),
    `Cash in 2026-11: ${cashNov}, the movement (debit ${cashLedger.totals.debit} − credit ${cashLedger.totals.credit}), not the balance ${cashLedger.closingBalance}: the page says so`
  );
  const roots = b.rowSections(v.rows).map((x) => x.rootType);
  t.deepEqual(
    roots,
    b.ROOT_TYPES.filter((r) => roots.includes(r)),
    `sections in the view’s order: ${roots.join(', ')}`
  );
  // The running figures (the page asks the view since lead r51): the
  // lib's sums equal the tool's own.
  type BV = import('../src/lib/budgets').BudgetVariance;
  // A read tool takes its input alone (no agentId or reason).
  const readTool = async (name: string, input: Record<string, unknown>) => {
    const res = await fetch(`${server!.url}/api/agent-tools/${name}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${AGENT_TOKEN}`,
      },
      body: JSON.stringify(input),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    if (!json.success) throw new Error(`${name}: ${json.code} ${json.error}`);
    return json.result as BV;
  };
  const tool = (await readTool('get_budget_variance', {
    budget: 'R38 Plan',
    cumulative: true,
  })) as BV;
  const pick = (x: BV) =>
    x.rows.map((r) =>
      r.periods.map((q) => [
        q.cumulativeBudget,
        q.cumulativeActual,
        q.cumulativeVariance,
      ])
    );
  t.deepEqual(
    pick(b.withRunning(v)),
    pick(tool),
    `the running figures, ${tool.rows.length} rows × ${months.length} months: as get_budget_variance's cumulative`
  );
  const last = months[months.length - 1];
  const sub = await vary({
    account: group.name,
    fromPeriod: '2026-11',
    toPeriod: last,
  });
  const subTool = (await readTool('get_budget_variance', {
    budget: 'R38 Plan',
    account: group.name,
    fromPeriod: '2026-11',
    toPeriod: last,
    cumulative: true,
  })) as BV;
  t.ok(
    sub.rows.every((r) => !b.isBalanceSheet(r.rootType)) &&
      sub.rows.some((r) => r.account === 'R38 Travel') &&
      !sub.rows.some((r) => r.account === 'Cash') &&
      sub.rows[0].periods[0].period === '2026-11' &&
      JSON.stringify(pick(b.withRunning(sub))) ===
        JSON.stringify(pick(subTool)),
    'a group’s subtree from 2026-11, running from its first month'
  );
  const csv = (await vary({ format: 'csv' })).csv ?? '';
  t.ok(
    csv.startsWith(
      'account,accountNumber,rootType,level,isGroup,disabled,period,budget,actual,variance'
    ) && csv.includes('R38 Travel'),
    'Download CSV: the view’s CSV'
  );

  // #58: the pages, mounted against the server (was: their templates read
  // as text). Reports links the budgets; the page only reads views, also
  // when its controls are used; what it shows of R38 Plan.
  const nav = await mountPage(path.join(root, 'ui/src/components/NavBar.vue'), {
    route: '/budgets',
  });
  const navLink = allNodes(nav.root).find(
    (n) => n.tag === 'a' && n.props.href === '/budgets'
  );
  t.ok(
    navLink !== undefined &&
      textOf(navLink).trim() === translate('en', 'nav.budgets') &&
      nav.byTest('subnav').length === 1,
    '#/budgets, in Reports (the open group’s links)'
  );
  nav.unmount();
  const used: string[] = [];
  const watching = new Proxy(api, {
    get(target, prop: string) {
      const f = (target as unknown as Record<string, unknown>)[prop];
      return typeof f === 'function'
        ? (...args: unknown[]) => {
            used.push(prop);
            return (f as (...a: unknown[]) => unknown).apply(target, args);
          }
        : f;
    },
  });
  const bp = await mountApp(
    'Budgets.vue',
    `/budgets?budget=${encodeURIComponent('R38 Plan')}`,
    {},
    {
      'lib/useApi': {
        api: watching,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const row38 = (acct: string) =>
    bp
      .byTest('budget-row')
      .find((n) => n.props['data-account'] === acct && !n.props['data-own']);
  const inRow = (n: import('./sfc').TestNode | undefined, id: string) =>
    n ? allNodes(n).find((x) => x.props['data-test'] === id) : undefined;
  // Read before the month changes (R38 Closed Line has nothing in 2026-11).
  const closedMarked = Boolean(
    inRow(row38('R38 Closed Line'), 'budget-disabled')
  );
  const bsNote = bp.byTest('budget-balance-sheet-note').length;
  const travelRow = row38('R38 Travel');
  const order = travelRow
    ? allNodes(travelRow).findIndex(
        (x) => x.props['data-test'] === 'budget-total-variance'
      ) <
      allNodes(travelRow).findIndex((x) => x.props['data-period'] !== undefined)
    : false;
  const monthCells = () =>
    bp
      .byTest('budget-row')
      .flatMap((r) =>
        allNodes(r).filter((x) => x.props['data-period'] !== undefined)
      );
  const longRange = monthCells().every((c) =>
    String(c.props.class ?? '').includes('cell-none')
  );
  await bp.clickWhere('data-figure', 'actual');
  await bp.clickWhere('data-cumulative', '1');
  await bp.push(
    `/budgets?budget=${encodeURIComponent(
      'R38 Plan'
    )}&fromPeriod=2026-11&toPeriod=2026-11`
  );
  const oneMonth =
    monthCells().length > 0 &&
    monthCells().every(
      (c) => !String(c.props.class ?? '').includes('cell-none')
    );
  t.deepEqual(
    [
      bsNote,
      closedMarked,
      inRow(travelRow, 'budget-variance-words')
        ? textOf(inRow(travelRow, 'budget-variance-words')!)
            .trim()
            .startsWith(translate('en', 'budgets.under', { amount: '' }).trim())
        : false,
      order,
      longRange,
      oneMonth,
      [...new Set(used)],
    ],
    [1, true, true, true, true, true, ['view']],
    'the page: the balance sheet note; R38 Closed Line marked disabled; R38 Travel “under budget by …”; the range totals before the months; a year as totals only on a phone, one month not; only views read, also after its tabs and months were used'
  );
  bp.unmount();
  t.end();
});

test('ui r45: a document that posts to an account disabled after the approval, named before Post (batch; single when it comes)', async (t) => {
  const v = await import('../src/lib/view');
  const { session } = await import('../src/lib/session');
  // 1. What the warning says, by state.
  const items = [
    { schemaName: 'JournalEntry', name: 'JV-1', accounts: ['A', 'B'] },
  ];
  const rec = (status: string, effectiveStatus: string, lapsed?: unknown) => ({
    status,
    effectiveStatus,
    lapsed: (lapsed ?? null) as import('../src/lib/view').Lapse | null,
  });
  const say = (r: ReturnType<typeof rec>, batch = true, its = items) => {
    const w = v.disabledWarning(r, its, batch);
    return w ? `${w.title} ${w.key}` : null;
  };
  t.deepEqual(
    [
      say(rec('approved', 'approved')),
      say(rec('approved', 'partly-posted')),
      say(rec('approved', 'approved'), false),
      say(rec('pending', 'pending')),
      say(rec('pending', 'stale')),
      // verifier-2 r48: a lapsed batch stays `approved`; it posts nothing.
      say(rec('approved', 'lapsed')),
      say(rec('approved', 'approved', { id: 'APB-1', kind: 'batch' })),
      say(rec('approved', 'superseded')),
      say(rec('approved', 'invalid')),
      say(rec('approved', 'stale')),
      say(rec('approved', 'unused'), false),
      say(rec('approved', 'posted')),
      say(rec('pending', 'invalid')),
      say(rec('pending', 'superseded')),
      say(rec('rejected', 'rejected')),
      say(rec('approved', 'approved'), true, []),
      v.disabledWarning(rec('approved', 'approved'), undefined, true),
    ],
    [
      'disabled.title disabled.whatBatch',
      'disabled.title disabled.whatBatch',
      'disabled.title disabled.whatSingle',
      'disabled.titlePending disabled.whatPending',
      'disabled.titlePending disabled.whatPending',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    'by the effective state: approved or partly posted, “posting would stop… the approval holds”; pending, “can’t be approved”; lapsed (even stored as approved), superseded, invalid, stale, unused, posted or rejected: nothing'
  );
  const pendingBatch = {
    status: 'pending',
    integrity: { ok: true },
    effectiveStatus: 'pending',
    postsToDisabled: items,
  } as unknown as import('../src/lib/view').Batch;
  t.deepEqual(
    [
      v.batchApproveBlockers(pendingBatch).includes('block.postsToDisabled'),
      v
        .batchApproveBlockers({ ...pendingBatch, status: 'approved' })
        .includes('block.postsToDisabled'),
      v
        .approvalApproveBlockers({
          status: 'pending',
          snapshotValid: true,
          effectiveStatus: 'pending',
          current: true,
          postsToDisabled: items,
        } as unknown as import('../src/lib/view').Approval)
        .includes('block.postsToDisabled'),
    ],
    [true, false, true],
    'Approve is not offered while a document posts to a disabled account (the server refuses it: ACCOUNT_DISABLED)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      [
        'disabled.title',
        'disabled.titlePending',
        'disabled.item',
        'disabled.whatSingle',
        'disabled.whatBatch',
        'disabled.whatPending',
        'block.postsToDisabled',
      ].filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: the warning's words`
    );

  // 3. On the suite's server: a batch approved, then its account disabled.
  const fyo = getFyo();
  const [group] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await agentTool('create_account', {
    idempotencyKey: key('r45-acc'),
    name: 'R45 Postage',
    parentAccount: group.name,
    isGroup: false,
  });
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-11-26',
    userRemark: 'r45 postage (synthetic)',
    accounts: [
      { account: 'R45 Postage', debit: fyo.pesa(12), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(12) },
    ],
  });
  await je.sync();
  const batch = await requestBatch([je.name as string]);
  await api.decide(APPROVER_TOKEN, batch.id, {
    decision: 'approve',
    approverId: 'R45 Owner',
    reason: 'checked (synthetic, r45)',
  });
  // Disabled directly, as agent-dev's and core-dev's tests do
  // (set_account_disabled refuses while a draft names the account).
  const setDisabled = (disabled: boolean) =>
    fyo.db.update('Account', { name: 'R45 Postage', disabled } as never);
  await setDisabled(true);
  const got = (await api.getBatchItems(APPROVER_TOKEN, batch.id)).batch;
  t.deepEqual(
    [got.status, got.effectiveStatus, got.postsToDisabled],
    [
      'approved',
      'approved',
      [
        {
          schemaName: 'JournalEntry',
          name: je.name,
          accounts: ['R45 Postage'],
        },
      ],
    ],
    `${batch.id}: still approved (not stale), ${je.name} named with R45 Postage`
  );
  // #58: the batch's page, mounted against the server (was: its template
  // read as text): the warning names the entry and the account, above
  // the posting notice; Check again (Post's way here) is still offered.
  const batchPage = await mountApp('BatchDetail.vue', `/a/${batch.id}`, {
    id: batch.id,
  });
  t.ok(
    batchPage.text('posts-to-disabled').includes(je.name as string) &&
      batchPage.text('posts-to-disabled').includes('R45 Postage') &&
      batchPage.before('posts-to-disabled', 'posting') &&
      batchPage.byTest('posting-check').length === 1,
    'the batch page: the warning above the posting notice, naming the entry and the account; Check again still there'
  );
  const card = path.join(root, 'ui/src/components/PostsToDisabled.vue');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const text = (
        await renderSfc(card, {
          record: got,
          items: got.postsToDisabled,
          batch: true,
        })
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      t.ok(
        text.includes(translate(lang, 'disabled.title')) &&
          text.includes(`${je.name} `) &&
          text.includes('R45 Postage') &&
          text.includes(translate(lang, 'disabled.whatBatch')),
        `${lang}: "${text.slice(0, 110)}…"`
      );
    }
    session.lang = 'en';
    t.equal(
      (
        await renderSfc(card, {
          record: { status: 'approved', effectiveStatus: 'approved' },
          items: [],
          batch: true,
        })
      ).replace(/<!--.*?-->/g, ''),
      '',
      'nothing when no document posts to one'
    );
  } finally {
    session.lang = before;
  }
  const stopped = await agentTool('submit_batch', {
    idempotencyKey: key('r45-submit'),
    batchId: batch.id,
  });
  t.deepEqual(
    [stopped.complete, stopped.stoppedAt?.code],
    [false, 'ACCOUNT_DISABLED'],
    'Post stops at it: ACCOUNT_DISABLED'
  );
  await setDisabled(false);
  const again = (await api.getBatchItems(APPROVER_TOKEN, batch.id)).batch;
  t.equal(again.postsToDisabled, undefined, 'enabled again: the warning goes');
  // The page's own poll (Check again) takes the fresh batch: no warning.
  await batchPage.click('posting-check');
  t.equal(
    batchPage.byTest('posts-to-disabled').length,
    0,
    'the page: Check again refreshes it, and the warning goes'
  );
  batchPage.unmount();
  const posted = await agentTool('submit_batch', {
    idempotencyKey: key('r45-submit-2'),
    batchId: batch.id,
  });
  t.ok(posted.complete, `and it posts under the same approval (${batch.id})`);

  // verifier-2 r48: a batch lapsed by a discard stays `approved`, and the
  // server still names its other drafts; the warning must say nothing
  // there (enabling the account would not let it post).
  const draft = async (remark: string) => {
    const d = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: '2026-11-26',
      userRemark: remark,
      accounts: [
        { account: 'R45 Postage', debit: fyo.pesa(5), credit: fyo.pesa(0) },
        { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(5) },
      ],
    });
    await d.sync();
    return d.name as string;
  };
  const [j1, j2] = [await draft('r45 lapse one'), await draft('r45 lapse two')];
  const two = await requestBatch([j1, j2]);
  await api.decide(APPROVER_TOKEN, two.id, {
    decision: 'approve',
    approverId: 'R45 Owner',
    reason: 'checked (synthetic, r45 lapse)',
  });
  await setDisabled(true);
  const stop2 = await agentTool('submit_batch', {
    idempotencyKey: key('r45-submit-3'),
    batchId: two.id,
  });
  await agentTool('discard_draft', {
    idempotencyKey: key('r45-discard'),
    schemaName: 'JournalEntry',
    name: j1,
  });
  const lapsedBatch = (await api.getBatchItems(APPROVER_TOKEN, two.id)).batch;
  t.deepEqual(
    [
      stop2.stoppedAt?.code,
      lapsedBatch.status,
      lapsedBatch.effectiveStatus,
      lapsedBatch.postsToDisabled?.map((x) => x.name),
      v.disabledWarning(lapsedBatch, lapsedBatch.postsToDisabled, true),
    ],
    ['ACCOUNT_DISABLED', 'approved', 'lapsed', [j2], null],
    `${two.id}: stopped, ${j1} discarded: lapsed (stored as approved), ${j2} still named by the server: no "approval still holds"`
  );
  t.equal(
    (
      await renderSfc(card, {
        record: lapsedBatch,
        items: lapsedBatch.postsToDisabled,
        batch: true,
      })
    ).replace(/<!--.*?-->/g, ''),
    '',
    'the lapsed batch’s page: no disabled-account warning (its lapsed note says what to do)'
  );
  await setDisabled(false);
  t.end();
});

test('ui note 1 (lead r43): the signed rows say they name the document’s party on each account', async (t) => {
  const { session } = await import('../src/lib/session');
  const file = path.join(root, 'ui/src/components/SignedPosting.vue');
  const approval = (party: string | null) => ({
    approval: {
      id: 'APR-1',
      schemaName: 'SalesInvoice',
      name: 'SINV-1',
      action: 'submit',
      status: 'approved',
      effectiveStatus: 'approved',
      current: true,
      documentStatus: 'Draft',
      posted: null,
      postingChecked: false,
      postsDifferently: null,
      posting: [
        {
          account: '131 - Phải thu của khách hàng',
          party,
          debit: '100.00',
          credit: '0.00',
        },
        {
          account: '5111 - Doanh thu bán hàng hóa',
          party,
          debit: '0.00',
          credit: '100.00',
        },
      ],
    },
  });
  const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const html = await renderSfc(file, approval('Khách Quầy (mẫu)'));
      t.ok(
        /data-test="signed-posting-party-note"/.test(html) &&
          plain(html).includes(translate(lang, 'signedPosting.partyNote')),
        `${lang}: "${translate(lang, 'signedPosting.partyNote')}"`
      );
    }
    session.lang = 'en';
    t.notOk(
      /signed-posting-party-note/.test(await renderSfc(file, approval(null))),
      'no party on any row: no line'
    );
  } finally {
    session.lang = before;
  }
  // verifier-2 r49: only a one-party document whose every row names that
  // party; a journal entry has no document party (it signs a party on its
  // party lines only).
  const { signedPartyNote } = await import('../src/lib/view');
  const rows = (...parties: (string | null)[]) =>
    parties.map((party) => ({ party }));
  t.deepEqual(
    [
      signedPartyNote({ schemaName: 'SalesInvoice', posting: rows('A', 'A') }),
      signedPartyNote({ schemaName: 'Payment', posting: rows('A', 'A', 'A') }),
      signedPartyNote({
        schemaName: 'PurchaseInvoice',
        posting: rows('S', 'S'),
      }),
      signedPartyNote({ schemaName: 'SalesInvoice', posting: rows('A', null) }),
      signedPartyNote({ schemaName: 'Payment', posting: rows('A', 'B') }),
      signedPartyNote({ schemaName: 'JournalEntry', posting: rows(null, 'A') }),
      signedPartyNote({ schemaName: 'JournalEntry', posting: rows('A', 'B') }),
      signedPartyNote({ schemaName: 'JournalEntry', posting: rows('A', 'A') }),
      signedPartyNote({ schemaName: 'SalesInvoice', posting: [] }),
      signedPartyNote({ schemaName: 'SalesInvoice', posting: null }),
    ],
    [true, true, true, false, false, false, false, false, false, false],
    'the line: an invoice or payment whose every signed row names its one party; never a journal entry (one party line, two parties, or all one), nor rows with none or two'
  );
  session.lang = 'en';
  const je = await renderSfc(file, {
    approval: {
      ...approval('Khách Quầy (mẫu)').approval,
      schemaName: 'JournalEntry',
      name: 'JV-1',
      posting: [
        {
          account: '1111 - Tiền Việt Nam',
          party: null,
          debit: '0.00',
          credit: '100.00',
        },
        {
          account: '131 - Phải thu của khách hàng',
          party: 'V2 Khách A',
          debit: '100.00',
          credit: '0.00',
        },
      ],
    },
  });
  t.ok(
    /data-test="signed-posting-line"/.test(je) &&
      !/signed-posting-party-note/.test(je),
    'a journal entry with a party line: its signed rows, no line'
  );
  session.lang = before;
  t.deepEqual(
    [translate('en', 'signedPosting.partyNote')],
    ['The signed rows name the document’s party on each account.'],
    'the lead’s words'
  );
  t.end();
});

test('ui r40 (#24): India GST: the register, GSTR-1 and GSTR-3B’s warnings, the refusals in words; India only', async (t) => {
  const g = await import('../src/lib/gst');
  const views = await import('../src/lib/views');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  // 1. Pinned to core-dev's #24 source.
  const register = read('reports/in/gstRegister.ts');
  const union = register.slice(
    register.indexOf('export interface GstIssue'),
    register.indexOf(
      'message: string;',
      register.indexOf('export interface GstIssue')
    )
  );
  t.deepEqual(
    [...union.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]),
    [...g.GST_ISSUE_CODES],
    'the register’s issue codes'
  );
  const returns = read('reports/in/gstReturns.ts');
  const notFilled = returns.slice(
    returns.indexOf('const NOT_FILLED'),
    returns.indexOf('];', returns.indexOf('const NOT_FILLED'))
  );
  t.deepEqual(
    [...notFilled.matchAll(/table: '([^']+)'/g)].map((m) => m[1]),
    g.GSTR1_NOT_FILLED,
    'the GSTR-1 tables Pacioli does not fill'
  );
  const viewSrc = read('agent-tools/viewHttp.ts');
  const tableEnum = viewSrc.slice(
    viewSrc.indexOf('const gstr1Query'),
    viewSrc.indexOf('});', viewSrc.indexOf('const gstr1Query'))
  );
  // #52 (lead r68): every name in the view's table enum, not a list of
  // known ones, so the next table added on the server fails here.
  const tableList = tableEnum.slice(tableEnum.indexOf('table:'));
  t.deepEqual(
    [...tableList.matchAll(/'([^']+)'/g)].map((m) => m[1]),
    [...g.GSTR1_TABLES],
    'GSTR-1’s tables, as the view takes them'
  );
  // 2. The words, in each language.
  const keys = Object.keys(TABLES.en).filter(
    (k) =>
      /^(gst|gstr1)\./.test(k) ||
      ['nav.gst', 'forms.warningsTitle', 'forms.statement.gstr3b'].includes(k)
  );
  for (const lang of ['vi', 'pl'] as const)
    t.deepEqual(
      keys.filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: every GST word (${keys.length})`
    );
  t.deepEqual(
    [
      [...g.GST_ISSUE_CODES, 'GST_JOURNAL_ENTRIES'].filter(
        (c) => !(g.gstIssueKey(c)! in TABLES.en)
      ),
      g.GSTR1_NOT_FILLED.filter((x) => !(g.notFilledKey(x)! in TABLES.en)),
      g.GSTR1_TABLES.filter((x) => !(g.gstr1TableKey(x) in TABLES.en)),
      g.gstIssueKey('SOMETHING_NEW'),
      g.notFilledKey('99'),
    ],
    [[], [], [], null, null],
    'each issue, table not filled and GSTR-1 table in words; another code keeps the server’s'
  );
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) => translate(l, 'gst.col.afterTax')),
    ['After-tax adjustment', 'Điều chỉnh sau thuế', 'Korekta po podatku'],
    'the “After-tax adjustment” column'
  );
  // 3. The helpers.
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  t.deepEqual(
    [
      g.supplyWords({ supply: 'taxable', rate: 18 }, en),
      g.supplyWords({ supply: 'nil', rate: 0 }, en),
      g.supplyWords({ supply: 'exempt', rate: 0 }, en),
      g.supplyWords({ supply: 'nonGst', rate: 0 }, en),
      [true, false, null].map((x) => g.stateKey(x)),
      g.hsnText(
        {
          hsn: [
            { hsnCode: '8471', unit: 'Unit', quantity: 2, taxableValue: '1' },
            { hsnCode: '8471', unit: 'Box', quantity: 1, taxableValue: '1' },
            { hsnCode: null, unit: null, quantity: 1, taxableValue: '1' },
          ],
        },
        'no HSN'
      ),
      [g.isIndia('India'), g.isIndia('Vietnam'), g.isIndia(undefined)],
      [
        g.isGstForm('IN-GSTR-3B'),
        g.isGstForm(g.GSTR1_ID),
        g.isGstForm('IN-SCH3-BS'),
        g.isGstForm('VN-B01a-DNN'),
      ],
    ],
    [
      '18%',
      'Nil rated',
      'Exempt',
      'Non-GST',
      ['gst.state.inter', 'gst.state.intra', 'gst.state.unknown'],
      '8471, no HSN',
      [true, false, false],
      [true, true, false, false],
    ],
    'a category in words; inter/intra/unknown; HSN codes once each; India; the GST forms'
  );
  t.deepEqual(
    [
      g.gstRefusalKey('set_party_contact', {
        code: 'BUSINESS_RULE_VIOLATION',
        details: { coreCode: 'PLACE_OF_SUPPLY_LOCKED' },
      }),
      g.gstRefusalKey('set_party_gst', {
        code: 'BUSINESS_RULE_VIOLATION',
        details: { field: 'gstin' },
      }),
      g.gstRefusalKey('set_party_gst', {
        code: 'VALIDATION_ERROR',
        details: { field: 'gstin' },
      }),
      g.gstRefusalKey('create_party', {
        code: 'BUSINESS_RULE_VIOLATION',
        details: { field: 'gstin' },
      }),
      g.gstRefusalKey('set_party_gst', null),
      views.actionError({
        code: 'BUSINESS_RULE_VIOLATION',
        error: 'gstin: posted',
        details: {},
      }),
      views.actionError('a plain message'),
      views.actionError(null),
    ],
    [
      'gst.refusal.PLACE_OF_SUPPLY_LOCKED',
      'gst.refusal.GSTIN_LOCKED',
      null,
      null,
      null,
      { code: 'BUSINESS_RULE_VIOLATION', message: 'gstin: posted' },
      { code: null, message: 'a plain message' },
      null,
    ],
    'the refusals in words: a place of supply locked (details.coreCode), set_party_gst’s GSTIN lock; a failed call’s code and words from either shape'
  );
  // 4. #58: the pages mounted (was: their templates read as text). India
  // only: the nav's GST register, the GST forms and GSTR-1; GSTR-3B's
  // warnings; the activity log's refusal in words.
  const { session: ses } = await import('../src/lib/session');
  const wasView = ses.companyView;
  try {
    const navFor = async (country: string) => {
      ses.companyView = {
        ...(wasView ?? { companyName: 'x', currency: 'USD' }),
        country,
      } as never;
      const n = await mountPage(
        path.join(root, 'ui/src/components/NavBar.vue'),
        { route: '/tb' }
      );
      const has = allNodes(n.root).some(
        (x) => x.tag === 'a' && x.props.href === '/gst'
      );
      n.unmount();
      return has;
    };
    const formsFor = async (country: string) => {
      ses.companyView = {
        ...(wasView ?? { companyName: 'x', currency: 'USD' }),
        country,
      } as never;
      const f = await mountApp('StatutoryForms.vue', '/forms');
      const ids = allNodes(f.root)
        .filter((x) => x.tag === 'option')
        .map((x) => String(x.props.value));
      f.unmount();
      return ids.filter((x) => /^IN-GSTR-/.test(x));
    };
    t.deepEqual(
      [
        await navFor('India'),
        await navFor('United States'),
        await formsFor('India'),
        await formsFor('United States'),
      ],
      [true, false, ['IN-GSTR-3B', g.GSTR1_ID], []],
      'India: the GST register in Reports, GSTR-3B and GSTR-1 in the forms; another country: neither'
    );
    ses.companyView = {
      ...(wasView ?? { companyName: 'x', currency: 'USD' }),
      country: 'India',
    } as never;
    const gstr1Page = await mountApp(
      'StatutoryForms.vue',
      '/forms?form=IN-GSTR-1&from=2026-07-01&to=2026-07-31'
    );
    t.deepEqual(
      [
        gstr1Page.byTest('gstr1').length,
        gstr1Page.byTest('form-preview').length,
      ],
      [1, 0],
      'GSTR-1 chosen: its own tables (Gstr1Tables), not a form of the engine'
    );
    gstr1Page.unmount();
    // GSTR-3B as an India server gives it (the shape of my r40 shop's).
    const same = (x: string) => ({ local: x, en: x });
    const form3b = {
      form: {
        id: 'IN-GSTR-3B',
        country: 'India',
        name: same('GSTR-3B'),
        basis: 'CGST Rules',
        kind: 'period',
        status: 'final',
        statusNote: null,
      },
      currency: 'INR',
      columns: [
        {
          key: 'current',
          label: same('Tax period'),
          fromDate: '2026-07-01',
          toDate: '2026-07-31',
        },
      ],
      lines: [
        {
          code: '3.1.a.tv',
          label: same('(a) Outward taxable supplies'),
          level: 1,
          note: null,
          source: { kind: 'none', reason: 'x' },
          amounts: { current: '100.00' },
          trace: [],
        },
      ],
      checks: [],
      coverage: { unmapped: [], overlapping: [], oneSided: [] },
      leftOut: [],
      warnings: [
        {
          column: 'current',
          statement: 'gstr3b',
          code: 'GST_JOURNAL_ENTRIES',
          message: 'm',
          journalEntries: ['JV-1001'],
          count: 1,
          debit: '500.00',
          credit: '0.00',
        },
        {
          column: 'current',
          statement: 'gstr3b',
          code: 'PLACE_OF_SUPPLY_UNKNOWN',
          message: 'm',
          invoice: 'SINV-1006',
        },
      ],
    };
    const viewWith = (name: string, payload: unknown) => ({
      ...api,
      view: (tk: string, n: string, q?: Record<string, string | undefined>) =>
        n === name ? Promise.resolve(payload) : api.view(tk, n, q),
    });
    const f3 = await mountApp(
      'StatutoryForms.vue',
      '/forms?form=IN-GSTR-3B&from=2026-07-01&to=2026-07-31',
      {},
      {
        'lib/useApi': {
          api: viewWith('statutory-form', { statutoryForm: form3b }),
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    const entry = f3.one('form-warning-entry');
    t.deepEqual(
      [
        f3
          .text('form-warnings')
          .startsWith(translate('en', 'forms.warningsTitle')),
        f3
          .text('form-warnings')
          .includes(translate('en', 'gst.issue.PLACE_OF_SUPPLY_UNKNOWN')),
        entry ? String(entry.props.href) : null,
        ['(a) Outward taxable supplies', 'Tax period', 'GSTR-3B'].map(
          (x) =>
            allNodes(f3.root).filter(
              (n) => n.kind === 'text' && n.text.trim() === x
            ).length
        ),
        allNodes(f3.root).some(
          (x) =>
            x.tag === 'h2' &&
            x.props.lang === 'en' &&
            textOf(x).trim() === 'GSTR-3B'
        ),
      ],
      [true, true, '/doc/JournalEntry/JV-1001', [1, 1, 1], true],
      'GSTR-3B: its warnings in words, the journal entry linked; its English name and labels not said twice (only the heading, in English)'
    );
    f3.unmount();
  } finally {
    ses.companyView = wasView;
  }
  const failed = {
    count: 1,
    nextBefore: null,
    actions: [
      {
        idempotencyKey: 'r40-gst-refused',
        tool: 'set_party_gst',
        status: 'failed',
        agentId: 'agent',
        reason: 'r40 (synthetic)',
        error: {
          code: 'BUSINESS_RULE_VIOLATION',
          error: 'gstin: the party has posted invoices',
          details: { field: 'gstin' },
        },
        referenceType: null,
        referenceName: null,
        attempts: 1,
        created: '2026-07-20T00:00:00.000Z',
        completedAt: null,
      },
    ],
  };
  const act = await mountApp(
    'Activity.vue',
    '/activity',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) =>
            n === 'agent-actions'
              ? Promise.resolve(failed)
              : api.view(tk, n, q),
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  t.ok(
    act
      .text('activity-error')
      .includes(translate('en', 'gst.refusal.GSTIN_LOCKED')) &&
      act.text('activity-error').includes('BUSINESS_RULE_VIOLATION') &&
      !act.text('activity-error').includes('{"'),
    `the activity log: set_party_gst's refusal in words, its code, no JSON ("${act
      .text('activity-error')
      .slice(0, 60)}…")`
  );
  act.unmount();
  // 5. The suite's company is in the United States: the GST views refuse.
  const refused: unknown[] = [];
  for (const [view, q] of [
    ['gst-register', { kind: 'sales', from: '2026-07-01', to: '2026-07-31' }],
    ['gstr-1', { from: '2026-07-01', to: '2026-07-31' }],
  ] as const)
    try {
      await api.view(APPROVER_TOKEN, view, q);
      refused.push('answered');
    } catch (err) {
      refused.push((err as ApiError).code);
    }
  t.ok(
    refused.every((x) => x !== 'answered'),
    `a US company: the GST views refuse (${refused.join(', ')})`
  );
  t.end();
});

test('ui r69 (#52): GSTR-1’s 6A exports with their shipping bills, cdnur’s UR type; an invoice’s export and its shipping bill', async (t) => {
  const g = await import('../src/lib/gst');
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  // The suite's company is in the United States (its GST views refuse): the
  // GSTR-1 view is answered here, in the shape of #52's (reports/in/gstReturns.ts).
  const tax = (v: string) => ({
    taxableValue: v,
    igst: '0.00',
    cgst: '0.00',
    sgst: '0.00',
    cess: '0.00',
  });
  const total = (v: string, rows: number) => ({ ...tax(v), rows });
  const gstr1 = {
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
    currency: 'INR',
    companyGstin: null,
    companyState: 'Karnataka',
    b2b: [],
    b2cl: [],
    b2cs: [],
    exp: [
      {
        ...tax('2000.00'),
        igst: '360.00',
        exportType: 'WPAY',
        invoice: 'SINV-0701',
        date: '2026-07-05',
        invoiceValue: '2360.00',
        placeOfSupply: '96-Other Countries',
        portCode: 'INNSA1',
        shippingBillNo: 'SB-0701',
        shippingBillDate: '2026-07-10',
        rate: 18,
      },
      {
        ...tax('500.00'),
        exportType: 'WOPAY',
        invoice: 'SINV-0702',
        date: '2026-07-06',
        invoiceValue: '500.00',
        placeOfSupply: '96-Other Countries',
        portCode: null,
        shippingBillNo: null,
        shippingBillDate: null,
        rate: 0,
      },
    ],
    // A registered customer's note: its table has no UR type column.
    cdnr: [
      {
        ...tax('-50.00'),
        gstin: '29ABCDE1234F1Z5',
        party: 'Registered Buyer (sample)',
        invoice: 'SINV-0704',
        date: '2026-07-21',
        invoiceValue: '-59.00',
        placeOfSupply: '29-Karnataka',
        rate: 18,
        noteType: 'C',
        against: 'SINV-0600',
      },
    ],
    cdnur: [
      {
        ...tax('-100.00'),
        gstin: null,
        party: 'Overseas Buyer (sample)',
        invoice: 'SINV-0703',
        date: '2026-07-20',
        invoiceValue: '-118.00',
        placeOfSupply: '96-Other Countries',
        rate: 18,
        noteType: 'C',
        against: 'SINV-0701',
        urType: 'EXPWP',
      },
    ],
    nil: [],
    hsn: [],
    totals: {
      b2b: total('0.00', 0),
      b2cl: total('0.00', 0),
      b2cs: total('0.00', 0),
      exp: { ...total('2500.00', 2), igst: '360.00' },
      cdnr: total('-50.00', 1),
      cdnur: total('-100.00', 1),
      hsn: total('0.00', 0),
      nil: { nil: '0.00', exempt: '0.00', nonGst: '0.00' },
    },
    total: { ...tax('2400.00'), otherTax: '0.00' },
    notFilled: [],
    issues: [],
  };
  const asked: (Record<string, string | undefined> | undefined)[] = [];
  const m = await mountPage(
    path.join(root, 'ui/src/components/Gstr1Tables.vue'),
    {
      props: { from: '2026-07-01', to: '2026-07-31' },
      mocks: {
        'lib/useApi': {
          api: {
            ...api,
            view: async (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) => {
              if (n !== 'gstr-1') return api.view(tk, n, q);
              asked.push(q);
              return {
                gstr1: q?.format === 'csv' ? { ...gstr1, csv: 'x' } : gstr1,
              };
            },
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      },
    }
  );
  for (let i = 0; i < 40 && !m.byTest('gstr1-exp-row').length; i++)
    await settle(2);
  const flat = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const order = m.byTest('gstr1-table').map((n) => n.props['data-table']);
  const expCard = m
    .byTest('gstr1-table')
    .find((n) => n.props['data-table'] === 'exp');
  const expRows = m.byTest('gstr1-exp-row');
  const cellsOf = (r: import('./sfc').TestNode) =>
    r.children.filter((c) => c.tag === 'td');
  const unlabelled = expRows.flatMap((r) =>
    cellsOf(r)
      .slice(1)
      .filter((c) => !c.props['data-label'])
  ).length;
  const heads = (table: string) =>
    allNodes(
      m.byTest('gstr1-table').find((n) => n.props['data-table'] === table) ??
        m.root
    )
      .filter((n) => n.tag === 'th')
      .map((n) => flat(n));
  t.deepEqual(
    [
      order.indexOf('exp') >= 0 && order.indexOf('exp') < order.indexOf('b2cs'),
      flat(allNodes(expCard ?? m.root).find((n) => n.tag === 'h3')),
      expRows.length,
      m.byTest('gstr1-exp-bill').map((n) => flat(n)),
      expRows.map((r) => flat(cellsOf(r)[1])),
      unlabelled,
    ],
    [
      true,
      en('gstr1.table.exp'),
      2,
      [
        en('gst.shippingBill.value', {
          number: 'SB-0701',
          date: formatDay('en', '2026-07-10'),
          port: 'INNSA1',
        }),
        en('gst.shippingBill.none'),
      ],
      [en('gst.export.WPAY'), en('gst.export.WOPAY')],
      0,
    ],
    '6A on the page: each export with its type in words and its shipping bill (or none yet, said); every figure labelled'
  );
  t.deepEqual(
    [
      heads('cdnur').includes(en('gstr1.col.urType')),
      heads('cdnr').includes(en('gstr1.col.urType')),
      m.byTest('gstr1-ur-type').map((n) => flat(n)),
    ],
    [true, false, [en('gstr1.urType.EXPWP')]],
    'cdnur has a UR type column (an export’s note: EXPWP, in words); cdnr has none'
  );
  // Its CSV asks the view for the exp table.
  const csvButton = allNodes(expCard ?? m.root).find(
    (n) => typeof n.props.onClick === 'function'
  );
  await (csvButton?.props.onClick as ((e: unknown) => unknown) | undefined)?.(
    {}
  );
  for (let i = 0; i < 20; i++) await settle(2);
  t.ok(
    asked.some((q) => q?.format === 'csv' && q?.table === 'exp'),
    '6A’s CSV is the view’s own (format csv, table exp)'
  );
  m.unmount();

  // The invoice: its export type in words; on the document page its
  // shipping bill, or none yet; an approval's snapshot has no bill.
  const fieldsOf = async (snapshot: Record<string, unknown>) => {
    const html = (
      await renderSfc(
        path.join(root, 'ui/src/components/DocumentContent.vue'),
        { snapshot }
      )
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    return html;
  };
  const inv = {
    schemaName: 'SalesInvoice',
    name: 'SINV-0701',
    party: 'Overseas Buyer (sample)',
    date: '2026-07-05',
    gstExport: 'WPAY',
    grandTotal: '2360.00',
    items: [],
  };
  const withBill = await fieldsOf({
    ...inv,
    shippingBill: {
      name: 'SB-1',
      portCode: 'INNSA1',
      billNumber: 'SB-0701',
      billDate: '2026-07-10',
    },
  });
  const noBill = await fieldsOf({ ...inv, shippingBill: null });
  const signed = await fieldsOf(inv);
  const billLine = en('gst.shippingBill.value', {
    number: 'SB-0701',
    date: formatDay('en', '2026-07-10'),
    port: 'INNSA1',
  });
  t.deepEqual(
    [
      withBill.includes(`${en('field.gstExport')}: ${en('gst.export.WPAY')}`),
      withBill.includes(`${en('field.shippingBill')}: ${billLine}`),
      noBill.includes(
        `${en('field.shippingBill')}: ${en('gst.shippingBill.none')}`
      ),
      signed.includes(en('field.gstExport')),
      signed.includes(en('field.shippingBill')),
      g.gstExportKey('OTHER'),
    ],
    [true, true, true, true, false, null],
    'an invoice: its export type in words; its shipping bill on the document page, or none yet; a snapshot without one shows no bill line'
  );
  t.end();
});

test('ui r50 (#45 tools): the statement and the overdue list by due date; the invoice page shows its due date', async (t) => {
  const v = await import('../src/lib/view');
  // An invoice due 2026-12-10, posted (the tools set the due date now).
  const draft = await agentTool('create_draft_sales_invoice', {
    idempotencyKey: key('r50-due'),
    party: 'R30 Statement Customer',
    date: '2026-11-20',
    dueDate: '2026-12-10',
    items: [{ item: 'R30 Advice', quantity: 1, rate: '25.00', tax: null }],
  });
  const batch = await agentTool('request_batch_approval', {
    idempotencyKey: key('r50-batch'),
    documents: [{ schemaName: 'SalesInvoice', name: draft.name }],
  });
  await api.decide(APPROVER_TOKEN, batch.batch.id, {
    decision: 'approve',
    approverId: 'R50 Owner',
    reason: 'checked (synthetic, r50)',
  });
  const posted = await agentTool('submit_batch', {
    idempotencyKey: key('r50-submit'),
    batchId: batch.batch.id,
  });
  t.ok(posted.complete, `${draft.name} posted, due 2026-12-10`);
  // The statement as at 2026-12-05: not yet due; the overdue list on
  // 2026-12-20: 10 days past its due date.
  const st = (
    await api.view<{
      partyStatement: import('../src/lib/statement').PartyStatementView;
    }>(APPROVER_TOKEN, 'party-statement', {
      party: 'R30 Statement Customer',
      from: '2026-11-01',
      to: '2026-12-05',
    })
  ).partyStatement;
  const item = st.ageing.items.find((i) => i.name === draft.name);
  const od = (
    await api.view<{ overdue: import('../src/lib/statement').OverdueView }>(
      APPROVER_TOKEN,
      'overdue',
      { asOf: '2026-12-20' }
    )
  ).overdue;
  const odItem = od.parties
    .flatMap((p) => p.items)
    .find((i) => i.name === draft.name);
  t.deepEqual(
    [
      item?.dueDate,
      item?.bucket,
      item?.daysOverdue,
      odItem?.dueDate,
      odItem?.daysOverdue,
    ],
    ['2026-12-10', 'notDue', 0, '2026-12-10', 10],
    'aged by its due date: not due on 2026-12-05; 10 days overdue on 2026-12-20'
  );
  // The document view gives the due date: the invoice page shows it.
  const doc = (
    await api.view<{ document: Record<string, unknown> }>(
      APPROVER_TOKEN,
      `document/SalesInvoice/${draft.name}`
    )
  ).document;
  t.deepEqual(
    v
      .documentView(doc as never, null)
      .fields.find(([k]) => k === 'field.dueDate'),
    ['field.dueDate', '2026-12-10'],
    'the invoice page’s fields: Due 2026-12-10, from the document view'
  );
  // #58: the pages, mounted against the server (was: their templates read
  // as text). The statement as at 2026-12-05: the invoice not due yet,
  // with its due date; the overdue list on 2026-12-20: its Due column; the
  // invoice page: Due in its fields.
  const within = (n: import('./sfc').TestNode, id: string) =>
    allNodes(n).find((x) => x.props['data-test'] === id);
  const flatText = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const stPage = await mountApp(
    'PartyStatement.vue',
    `/statement?party=${encodeURIComponent(
      'R30 Statement Customer'
    )}&from=2026-11-01&to=2026-12-05`
  );
  const aged = stPage
    .byTest('statement-aged-item')
    .find((n) => textOf(n).includes(draft.name));
  const odPage = await mountApp('Overdue.vue', '/overdue?asOf=2026-12-20');
  const odRow = odPage.where('data-document', draft.name)[0];
  const docPage = await mountApp(
    'DocumentPage.vue',
    `/doc/SalesInvoice/${draft.name}`,
    {
      schemaName: 'SalesInvoice',
      name: draft.name,
    }
  );
  t.deepEqual(
    [
      flatText(aged && within(aged, 'statement-aged-days')),
      flatText(aged && within(aged, 'statement-aged-due')),
      flatText(odRow && within(odRow, 'overdue-due')),
      flatText(odRow && within(odRow, 'overdue-days')),
      flatText(docPage.root)
        .replace(/\s+/g, '')
        .includes(`${translate('en', 'field.dueDate')}:2026-12-10`),
    ],
    [
      translate('en', 'statement.notDueYet'),
      translate('en', 'statement.dueOn', { date: '2026-12-10' }),
      '2026-12-10',
      '10',
      true,
    ],
    'the statement: not due yet, due 2026-12-10; the overdue list: due 2026-12-10, 10 days; the invoice page: Due 2026-12-10'
  );
  stPage.unmount();
  odPage.unmount();
  docPage.unmount();
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      ['statement.notDueYet', 'statement.dueOn', 'overdue.col.due'].filter(
        (k) => !(k in TABLES[lang])
      ),
      [],
      `${lang}: the words`
    );
  t.ok(
    !/no due date yet|chưa có hạn thanh toán|nie mają jeszcze terminu/.test(
      ['en', 'vi', 'pl']
        .map((l) => translate(l as 'en', 'statement.ageingHelp'))
        .join(' ')
    ),
    'the ageing help no longer says invoices have no due date'
  );
  t.ok(
    (['en', 'vi', 'pl'] as const).every(
      (l) =>
        !/no due date yet|chưa có hạn thanh toán, nên|nie mają jeszcze terminu/.test(
          translate(l, 'overdue.dueHelp')
        )
    ),
    'nor the overdue list’s help'
  );
  t.end();
});

test('ui r51 (#43 follow-up): running figures from the view; a group’s own rows apart, not budgeted', async (t) => {
  const b = await import('../src/lib/budgets');
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      ['budgets.ownRow', 'budgets.notBudgeted'].filter(
        (k) => !(k in TABLES[lang])
      ),
      [],
      `${lang}: the words`
    );
  t.notEqual(
    b.rowKey({ account: 'G' }),
    b.rowKey({ account: 'G', postedOnGroup: true }),
    'a group and its own row: two keys'
  );

  // On the suite's server: an account posted to, then made a group (as
  // older books have them), with a budgeted child.
  const fyo = getFyo();
  const { dateToISO } = await import('agent-tools/money');
  const [stored] = await fyo.db.getSingleValues({
    fieldname: 'fiscalYearStart',
    parent: 'AccountingSettings',
  });
  const md = (dateToISO(stored?.value) ?? '2026-01-01').slice(5);
  const fromDate = `${md <= '11-24' ? 2026 : 2025}-${md}`;
  const end = new Date(`${fromDate}T00:00:00.000Z`);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  end.setUTCDate(end.getUTCDate() - 1);
  const toDate = end.toISOString().slice(0, 10);
  const [parent] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await agentTool('create_account', {
    idempotencyKey: key('r51-old'),
    name: 'R51 Old Group',
    parentAccount: parent.name,
    isGroup: false,
  });
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-11-24',
    userRemark: 'r51 posted before it became a group (synthetic)',
    accounts: [
      { account: 'R51 Old Group', debit: fyo.pesa(30), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(30) },
    ],
  });
  await je.sync();
  const batch = await requestBatch([je.name as string]);
  await api.decide(APPROVER_TOKEN, batch.id, {
    decision: 'approve',
    approverId: 'R51 Owner',
    reason: 'checked (synthetic, r51)',
  });
  t.ok(
    (
      await agentTool('submit_batch', {
        idempotencyKey: key('r51-submit'),
        batchId: batch.id,
      })
    ).complete,
    `${je.name} posted on R51 Old Group`
  );
  await fyo.db.update('Account', {
    name: 'R51 Old Group',
    isGroup: true,
  } as never);
  await agentTool('create_account', {
    idempotencyKey: key('r51-child'),
    name: 'R51 Child',
    parentAccount: 'R51 Old Group',
    isGroup: false,
  });
  await agentTool('set_budget', {
    idempotencyKey: key('r51-budget'),
    name: 'R51 Plan',
    fromDate,
    toDate,
    lines: [{ account: 'R51 Child', period: '2026-11', amount: '100' }],
  });
  type BV = import('../src/lib/budgets').BudgetVariance;
  const vary = async (q: Record<string, string>) =>
    (await api.view(APPROVER_TOKEN, 'budget-variance', {
      budget: 'R51 Plan',
      account: 'R51 Old Group',
      ...q,
    })) as BV;
  const plain = await vary({});
  const rows = plain.rows.map((r) => [
    r.account,
    Boolean(r.isGroup),
    Boolean(r.postedOnGroup),
    r.total.budget,
    r.total.actual,
  ]);
  t.deepEqual(
    rows,
    [
      ['R51 Old Group', true, false, '100.00', '30.00'],
      ['R51 Old Group', false, true, '0.00', '30.00'],
      ['R51 Child', false, false, '100.00', '0.00'],
    ],
    'the group, its own row first under it (posted on the group, 30, budget 0), the child (budget 100): the group’s totals are both'
  );
  t.equal(
    new Set(plain.rows.map((r) => b.rowKey(r))).size,
    plain.rows.length,
    'every row its own key'
  );
  // The running figures: the view's own (cumulative=true), and the same as
  // the page's former sums (withRunning) as a cross-check.
  const running = await vary({ cumulative: 'true' });
  const pick = (x: BV) =>
    x.rows.map((r) =>
      r.periods.map((p) => [
        p.cumulativeBudget,
        p.cumulativeActual,
        p.cumulativeVariance,
      ])
    );
  t.deepEqual(
    pick(running),
    pick(b.withRunning(plain)),
    'cumulative=true from the view = the running sums of its own month figures'
  );
  // #58: the budgets page, mounted against the server through a recording
  // API (was: its template read as text). The group, its own row (keyed
  // apart, labelled, not budgeted) and the child; Running total asks the
  // view for cumulative=true, and the child's December shows its running
  // variance (−100), not the month's (0).
  const calls: [string, Record<string, unknown>][] = [];
  const recording = {
    ...api,
    view: (
      tk: string,
      name: string,
      q?: Record<string, string | undefined>
    ) => {
      calls.push([name, { ...(q ?? {}) }]);
      return api.view(tk, name, q);
    },
  };
  const bPage = await mountApp(
    'Budgets.vue',
    `/budgets?budget=${encodeURIComponent(
      'R51 Plan'
    )}&account=${encodeURIComponent('R51 Old Group')}`,
    {},
    {
      'lib/useApi': {
        api: recording,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const rowsShown = bPage
    .byTest('budget-row')
    .map((n) => [n.props['data-account'], n.props['data-own'] ?? null]);
  const own = bPage.where('data-own', '1')[0];
  const ownText = own ? textOf(own).replace(/\s+/g, ' ') : '';
  const childDec = () => {
    const row = bPage
      .byTest('budget-row')
      .find((n) => n.props['data-account'] === 'R51 Child');
    const cell =
      row &&
      allNodes(row).find(
        (n) =>
          n.props['data-period'] ===
          b.budgetMonths(fromDate, toDate).slice(-1)[0]
      );
    return cell ? textOf(cell).trim() : '';
  };
  const before = childDec();
  await bPage.clickWhere('data-cumulative', '1');
  t.deepEqual(
    [
      rowsShown,
      ownText.includes(translate('en', 'budgets.ownRow')) &&
        ownText.includes(translate('en', 'budgets.notBudgeted')),
      before,
      childDec(),
      calls.some(
        ([n, q]) => n === 'budget-variance' && q.cumulative === 'true'
      ),
    ],
    [
      [
        ['R51 Old Group', null],
        ['R51 Old Group', '1'],
        ['R51 Child', null],
      ],
      true,
      '0.00',
      '-100.00',
      true,
    ],
    'the page: the group, its own row (labelled, not budgeted), the child; Running total asks the view (cumulative=true): December −100, not 0'
  );
  bPage.unmount();
  t.end();
});

test('ui r52: a single approval names an account disabled since, before Post (as a batch does)', async (t) => {
  const v = await import('../src/lib/view');
  const { session } = await import('../src/lib/session');
  const fyo = getFyo();
  const [group] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await agentTool('create_account', {
    idempotencyKey: key('r52-acc'),
    name: 'R52 Stamps',
    parentAccount: group.name,
    isGroup: false,
  });
  const draft = async (remark: string) => {
    const d = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: '2026-11-27',
      userRemark: remark,
      accounts: [
        { account: 'R52 Stamps', debit: fyo.pesa(7), credit: fyo.pesa(0) },
        { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(7) },
      ],
    });
    await d.sync();
    return d.name as string;
  };
  const [j1, j2] = [
    await draft('r52 approved (synthetic)'),
    await draft('r52 pending (synthetic)'),
  ];
  const a1 = await agentTool('request_approval', {
    idempotencyKey: key('r52-a1'),
    schemaName: 'JournalEntry',
    name: j1,
  });
  await api.decide(APPROVER_TOKEN, String(a1.approval.id), {
    decision: 'approve',
    approverId: 'R52 Owner',
    reason: 'checked (synthetic, r52)',
  });
  const a2 = await agentTool('request_approval', {
    idempotencyKey: key('r52-a2'),
    schemaName: 'JournalEntry',
    name: j2,
  });
  const setDisabled = (disabled: boolean) =>
    fyo.db.update('Account', { name: 'R52 Stamps', disabled } as never);
  await setDisabled(true);
  const approved = (
    await api.getApproval(APPROVER_TOKEN, String(a1.approval.id))
  ).approval;
  const pending = (
    await api.getApproval(APPROVER_TOKEN, String(a2.approval.id))
  ).approval;
  t.deepEqual(
    [
      approved.status,
      approved.effectiveStatus,
      approved.postsToDisabled,
      v.disabledWarning(approved, approved.postsToDisabled, false)?.key,
      pending.postsToDisabled?.[0]?.name,
      v.disabledWarning(pending, pending.postsToDisabled, false)?.key,
      v.approvalApproveBlockers(pending).includes('block.postsToDisabled'),
    ],
    [
      'approved',
      'approved',
      [{ schemaName: 'JournalEntry', name: j1, accounts: ['R52 Stamps'] }],
      'disabled.whatSingle',
      j2,
      'disabled.whatPending',
      true,
    ],
    `${a1.approval.id} (approved) and ${a2.approval.id} (pending): R52 Stamps named; the single's words; Approve not offered on the pending one`
  );
  // #58: the two detail pages, mounted against the server (was: the
  // template read as text).
  const approvedPage = await mountApp(
    'ApprovalDetail.vue',
    `/a/${a1.approval.id}`,
    { id: String(a1.approval.id) }
  );
  const pendingPage = await mountApp(
    'ApprovalDetail.vue',
    `/a/${a2.approval.id}`,
    { id: String(a2.approval.id) }
  );
  const approveButton = pendingPage.one('approve');
  t.ok(
    approvedPage
      .text('posts-to-disabled')
      .startsWith(translate('en', 'disabled.title')) &&
      approvedPage.text('posts-to-disabled').includes(j1) &&
      approvedPage
        .text('posts-to-disabled')
        .includes(translate('en', 'disabled.whatSingle')) &&
      approvedPage.before('posts-to-disabled', 'posting') &&
      pendingPage
        .text('posts-to-disabled')
        .startsWith(translate('en', 'disabled.titlePending')) &&
      pendingPage
        .text('blockers')
        .includes(translate('en', 'block.postsToDisabled')) &&
      approveButton !== null &&
      Boolean(approveButton.props.disabled),
    'the pages: the approved one warns with the single words above the posting notice; the pending one says it can’t be approved, names why, Approve disabled'
  );
  approvedPage.unmount();
  pendingPage.unmount();
  const card = path.join(root, 'ui/src/components/PostsToDisabled.vue');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const text = (
        await renderSfc(card, {
          record: approved,
          items: approved.postsToDisabled,
        })
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
      t.ok(
        text.includes(translate(lang, 'disabled.title')) &&
          text.includes(j1) &&
          text.includes(translate(lang, 'disabled.whatSingle')),
        `${lang}: the single approval's words`
      );
    }
  } finally {
    session.lang = before;
  }
  const refused = await agentTool('submit_document', {
    idempotencyKey: key('r52-submit'),
    schemaName: 'JournalEntry',
    name: j1,
  }).then(
    () => 'posted',
    (e: Error) => e.message
  );
  t.ok(
    /ACCOUNT_DISABLED/.test(refused),
    `Post stops at it (${refused.slice(0, 60)})`
  );
  await setDisabled(false);
  t.equal(
    (await api.getApproval(APPROVER_TOKEN, String(a1.approval.id))).approval
      .postsToDisabled,
    undefined,
    'enabled again: no warning'
  );
  await agentTool('submit_document', {
    idempotencyKey: key('r52-submit-2'),
    schemaName: 'JournalEntry',
    name: j1,
  });
  const after = (await api.getApproval(APPROVER_TOKEN, String(a1.approval.id)))
    .approval;
  t.ok(
    Boolean(after.posted),
    `${j1} posts under the same approval (posted ${after.posted?.at ?? ''})`
  );
  t.end();
});

test('ui r91/r94 U1 (#71, S4-1): the left sidebar from 1024 px (Home, Approvals, then Trading, Books, Manage; the account at its foot; Hide, remembered); below it one bar and the Menu’s panel (modal; Escape, Close, the backdrop and a choice close it); a cashier has no menu; the account menu; tab titles "Page · Company · Pacioli"; the heading takes focus after navigation', async (t) => {
  const ses = await import('../src/lib/session');
  const navLib = await import('../src/lib/nav');
  const side = await import('../src/lib/sidebar');
  const titles = await import('../src/lib/usePageTitle');
  const { focusHeading, focusIsFree } = await import('../src/lib/focusHeading');
  const { LANGUAGES } = await import('../src/locales');
  const flat = (n: TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const call = (n: TestNode | undefined, prop: string, e: unknown = {}) => {
    const h = n?.props[prop];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') (f as (x: unknown) => unknown)(e);
  };
  const escape = { key: 'Escape', stopPropagation() {} };
  const roleBefore = ses.session.role;
  const tokenBefore = ses.session.token;
  const nameBefore = ses.session.name;
  const restoreSession = () => {
    // As it was before this test (the suite's pages use the token mock).
    if (tokenBefore)
      ses.signIn(tokenBefore, nameBefore, roleBefore ?? 'approver');
    else ses.signOut();
  };

  // 1. The list (NavBar), as the owner: Home and Approvals, then the
  // sections in their groups; an open section's pages under it.
  const navKeys = (n: TestNode) =>
    allNodes(n)
      .filter((x) => x.props['data-nav'])
      .map((x) => String(x.props['data-nav']));
  const navGroups = (n: TestNode) =>
    allNodes(n)
      .filter((x) => x.props['data-nav-group'])
      .map((x) => String(x.props['data-nav-group']));
  const hrefsIn = (n: TestNode | undefined) =>
    (n ? allNodes(n) : [])
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
  const list = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    { route: '/approvals' }
  );
  let listSeen: unknown[] = [];
  let cashierList: unknown[] = [];
  try {
    const owner = [
      navKeys(list.root),
      navGroups(list.root),
      list.byTest('subnav').length,
      allNodes(list.root)
        .filter((n) => n.props['aria-current'] === 'page')
        .map((n) => n.props['data-nav']),
    ];
    await list.push('/pl');
    const sub = list.byTest('subnav')[0];
    listSeen = [
      owner,
      [
        sub?.props['aria-label'],
        hrefsIn(sub),
        hrefsIn(sub).filter(
          (h, i) =>
            allNodes(sub!).filter((x) => x.tag === 'a')[i]?.props[
              'aria-current'
            ] === 'page'
        ),
      ],
    ];
    ses.session.role = 'cashier';
    await list.push('/till');
    cashierList = [
      navKeys(list.root),
      navGroups(list.root),
      hrefsIn(list.byTest('subnav')[0]),
    ];
  } finally {
    ses.session.role = roleBefore;
    list.unmount();
  }
  const reports = navLib.GROUPS.find((g) => g.key === 'nav.reports')!;
  t.deepEqual(
    [
      listSeen,
      cashierList,
      [...navLib.NAV_TOP, ...navLib.NAV_GROUPS.flatMap((g) => g.sections)]
        .slice()
        .sort(),
    ],
    [
      [
        [
          [
            'nav.home',
            'nav.approvals',
            'nav.till',
            'nav.bank',
            'nav.stock',
            'nav.reports',
            'nav.monthEnd',
            'nav.lists',
            'nav.activity',
            'nav.settings',
            'nav.companies',
          ],
          ['nav.group.trading', 'nav.group.books', 'nav.group.manage'],
          0,
          ['nav.approvals'],
        ],
        [
          translate('en', 'nav.reports'),
          reports.children!.filter((l) => !l.india).map((l) => l.to),
          ['/pl'],
        ],
      ],
      [
        ['nav.till'],
        ['nav.group.trading'],
        ['/till', '/till/close', '/till/sessions'],
      ],
      navLib.GROUPS.map((g) => g.key).sort(),
    ],
    'the list: Home and Approvals, then Trading (Till, Bank, Stock), Books (Reports, Month end), Manage (Lists, Agent activity, Settings, Companies), every section once; on the P&L, Reports’ pages under it, the P&L current; a cashier’s, the till’s pages only'
  );

  // 2. The Menu's panel (MenuDrawer), open: a modal with Close, the list
  // and the account, no Hide. Escape, Close and the backdrop close it with
  // focus back to Menu; a choice closes it without (the heading takes it).
  const closes: boolean[] = [];
  const drawer = await mountPage(
    path.join(root, 'ui/src/components/MenuDrawer.vue'),
    {
      route: '/approvals',
      props: { open: true, onClose: (back: boolean) => closes.push(back) },
    }
  );
  let drawerSeen: unknown[] = [];
  try {
    const dialog = allNodes(drawer.root).find((n) => n.props.role === 'dialog');
    drawerSeen = [
      drawer.byTest('menu-panel').length,
      dialog?.props['aria-modal'],
      dialog?.props['aria-label'],
      drawer.byTest('nav').length,
      drawer.byTest('menu-close').length,
      drawer.byTest('account').length,
      drawer.byTest('sidebar-hide').length,
    ];
    call(drawer.byTest('menu-panel')[0], 'onKeydown', escape);
    call(drawer.byTest('menu-close')[0], 'onClick');
    call(drawer.byTest('menu-backdrop')[0], 'onClick');
    await drawer.push('/pl');
    await settle();
  } finally {
    drawer.unmount();
  }
  t.deepEqual(
    [drawerSeen, closes],
    [
      [1, 'true', translate('en', 'app.menu'), 1, 1, 1, 0],
      [true, true, true, false],
    ],
    'the Menu’s panel is a modal dialog (aria-modal) with Close, the list and the account (no Hide); Escape, Close and the backdrop close it giving focus back to Menu; a choice closes it, focus to the new page’s heading'
  );

  // 3. Hide, remembered on this device (localStorage, as the theme).
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  const hideSeen: unknown[] = [side.storedSidebarHidden(store)];
  side.storeSidebarHidden(true, store);
  hideSeen.push([...kept.entries()], side.storedSidebarHidden(store));
  side.storeSidebarHidden(false, store);
  hideSeen.push([...kept.entries()]);
  kept.set(side.SIDEBAR_KEY, 'yes');
  hideSeen.push(
    side.storedSidebarHidden(store),
    side.storedSidebarHidden(broken)
  );
  side.storeSidebarHidden(true, broken);
  t.deepEqual(
    hideSeen,
    [false, [['pacioli.ui.sidebar', 'hidden']], true, [], false, false],
    'Hide is kept under pacioli.ui.sidebar ("hidden"; shown removes it); anything else, or storage that throws, is shown'
  );

  // 4. The shell (App.vue): the owner has the sidebar and Menu; Hide takes
  // the sidebar away (stored) and Menu brings it back from 1024 px, or
  // opens the panel below it. A cashier has no menu: the account in the bar.
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const windowBefore = g.window;
  let wideNow = true;
  // lead r102: the breakpoint's change listeners, to widen the window.
  const wideListeners = new Set<(e: { matches: boolean }) => void>();
  g.window = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({
      matches: wideNow,
      addEventListener: (_: string, fn: (e: { matches: boolean }) => void) =>
        wideListeners.add(fn),
      removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) =>
        wideListeners.delete(fn),
    }),
    localStorage: store,
    // The session's own store, apart (only the sidebar's key is looked at).
    sessionStorage: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
  };
  const shellMocks = {
    'lib/useApi': {
      api,
      token: () => ses.session.token ?? '',
      handleError: String,
    },
    'lib/build': {
      checkBuild: async () => undefined,
      build: { newer: false },
    },
  };
  const shellSeen: unknown[] = [];
  let roleSeen: string[] = [];
  try {
    kept.clear();
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const app = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/approvals',
      mocks: shellMocks,
    });
    const shape = () => [
      app.byTest('sidebar').length,
      app.byTest('menu-button').length,
      app.byTest('menu-panel').length,
      app.byTest('nav').length,
      app.byTest('account').length,
      app.byTest('sidebar-hide').length,
    ];
    shellSeen.push(shape());
    for (let i = 0; i < 10; i++) await settle(2);
    // The account at the sidebar's foot: the name and the role.
    roleSeen = [
      flat(app.byTest('account-role')[0]),
      translate(
        'en',
        ses.session.owner ? 'app.role.owner' : 'app.role.approver'
      ),
    ];
    call(app.byTest('sidebar-hide')[0], 'onClick');
    await settle();
    shellSeen.push(shape(), [...kept.entries()]);
    call(app.byTest('menu-button')[0], 'onClick');
    await settle();
    shellSeen.push(shape(), [...kept.entries()]);
    wideNow = false;
    call(app.byTest('menu-button')[0], 'onClick');
    await settle();
    shellSeen.push(
      shape(),
      app.byTest('menu-button')[0]?.props['aria-expanded']
    );
    call(app.byTest('menu-close')[0], 'onClick');
    await settle();
    shellSeen.push(shape());
    // lead r102 (verifier-2 r77 note): the panel open below 1024 px, then
    // the window widened past it: the panel closes.
    call(app.byTest('menu-button')[0], 'onClick');
    await settle();
    const openNarrow = app.byTest('menu-panel').length;
    wideNow = true;
    for (const fn of wideListeners) fn({ matches: true });
    await settle();
    shellSeen.push([
      openNarrow,
      app.byTest('menu-panel').length,
      app.byTest('menu-button')[0]?.props['aria-expanded'],
      wideListeners.size,
    ]);
    app.unmount();
    shellSeen.push(wideListeners.size);
    // Stored hidden: the next start opens without the sidebar.
    kept.set('pacioli.ui.sidebar', 'hidden');
    const again = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/approvals',
      mocks: shellMocks,
    });
    shellSeen.push(again.byTest('sidebar').length);
    again.unmount();
    // lead r103 (Product/UX U1 review S4 13): the new-build banner on the
    // frame's left, like the content, not a centred column.
    const banner = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/approvals',
      mocks: {
        ...shellMocks,
        'lib/build': {
          checkBuild: async () => undefined,
          build: { newer: true },
        },
      },
    });
    const bannerBox = allNodes(banner.byTest('new-build')[0]).find(
      (n) => n.tag === 'div' && n.props['data-test'] !== 'new-build'
    );
    const bannerClass = String(bannerBox?.props.class ?? 'missing');
    shellSeen.push([
      banner.byTest('new-build').length,
      /\bmx-auto\b|\bmax-w-/.test(bannerClass),
      /\bpx-3\b/.test(bannerClass) && /\bsm:px-6\b/.test(bannerClass),
    ]);
    banner.unmount();
    // A cashier.
    ses.signIn(APPROVER_TOKEN, 'R94 Cashier', 'cashier');
    const till = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/till',
      mocks: shellMocks,
    });
    shellSeen.push([
      till.byTest('sidebar').length,
      till.byTest('menu-button').length,
      till.byTest('nav').length,
      till.byTest('account').length,
      till.byTest('signout').length,
    ]);
    till.unmount();
  } finally {
    if (hadWindow) g.window = windowBefore;
    else delete g.window;
    restoreSession();
  }
  t.deepEqual(
    shellSeen,
    [
      [1, 1, 0, 1, 1, 1],
      [0, 1, 0, 0, 0, 0],
      [['pacioli.ui.sidebar', 'hidden']],
      [1, 1, 0, 1, 1, 1],
      [],
      [1, 1, 1, 2, 2, 1],
      'true',
      [1, 1, 0, 1, 1, 1],
      [1, 0, 'false', 1],
      0,
      0,
      [1, false, true],
      [0, 0, 0, 1, 1],
    ],
    'the shell: the owner’s sidebar (the list, the account, Hide) and the bar’s Menu; Hide removes it and is stored; Menu from 1024 px brings it back and forgets Hide; below 1024 px Menu opens the panel, Close shuts it; the panel open, widening past 1024 px closes it (one listener, removed on unmount); stored hidden, it starts hidden; the new-build banner on the frame’s left with the content’s padding (r103 S4 13); a cashier has no sidebar, Menu or list, only the account with Sign out'
  );
  t.ok(
    roleSeen[0] !== '' && roleSeen[0] === roleSeen[1],
    `the sidebar's account shows the role: "${roleSeen[0]}"`
  );

  // 5. The account menu: signed out, the language and the theme; signed in,
  // who, the language, the theme and Sign out; in the sidebar, upward, with
  // the role.
  let signOuts = 0;
  const shown = (n: TestNode | undefined) =>
    n
      ? (n as unknown as { style: Record<string, string> }).style.display !==
        'none'
      : false;
  try {
    ses.session.token = null as unknown as string;
    const out = await mountPage(
      path.join(root, 'ui/src/components/AccountMenu.vue'),
      { route: '/signin' }
    );
    const signedOut = [
      flat(out.byTest('account-button')[0]),
      out.byTest('signed-in-as').length,
      out.byTest('signout').length,
      out.byTest('lang').length,
      out.byTest('theme').length,
      shown(out.byTest('account-panel')[0]),
    ];
    out.unmount();
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const acct = await mountPage(
      path.join(root, 'ui/src/components/AccountMenu.vue'),
      { route: '/', props: { onSignOut: () => signOuts++ } }
    );
    const b = () => acct.byTest('account-button')[0];
    const before = [
      flat(b()),
      b()?.props['aria-label'],
      b()?.props['aria-expanded'],
      shown(acct.byTest('account-panel')[0]),
    ];
    call(b(), 'onClick');
    await settle();
    const opened = [
      b()?.props['aria-expanded'],
      shown(acct.byTest('account-panel')[0]),
      flat(acct.byTest('signed-in-as')[0]),
      allNodes(acct.byTest('lang')[0] ?? acct.root)
        .filter((n) => n.tag === 'option')
        .map((n) => n.props.value),
      acct.byTest('theme').length,
    ];
    call(acct.byTest('account')[0], 'onKeydown', escape);
    await settle();
    const escaped = [
      b()?.props['aria-expanded'],
      shown(acct.byTest('account-panel')[0]),
    ];
    call(b(), 'onClick');
    await settle();
    await acct.push('/approvals');
    const navigated = b()?.props['aria-expanded'];
    call(b(), 'onClick');
    await settle();
    call(acct.byTest('signout')[0], 'onClick');
    await settle();
    const afterSignOut = [signOuts, b()?.props['aria-expanded']];
    acct.unmount();
    const en = (k: string, v: Record<string, string> = {}) =>
      Object.entries(v).reduce(
        (s, [key, val]) => s.replace(`{${key}}`, val),
        pack('en').messages[k]
      );
    t.deepEqual(
      [signedOut, before, opened, escaped, navigated, afterSignOut],
      [
        [en('app.preferences'), 0, 0, 1, 1, false],
        [
          'Demo Owner',
          en('app.accountOf', { name: 'Demo Owner' }),
          'false',
          false,
        ],
        [
          'true',
          true,
          en('app.signedInAs', { name: 'Demo Owner' }),
          LANGUAGES.map((l) => l.code),
          1,
        ],
        ['false', false],
        'false',
        [1, 'false'],
      ],
      'the account menu: signed out, "Language and theme" with the language and the theme only; signed in, the name, then who, every language, the theme and Sign out; Escape and navigation close it; Sign out closes it and signs out'
    );
    // At the sidebar's foot: upward, the name and the role.
    const foot = await mountPage(
      path.join(root, 'ui/src/components/AccountMenu.vue'),
      { route: '/', props: { up: true, role: 'Owner' } }
    );
    t.deepEqual(
      [
        String(foot.byTest('account')[0]?.props.class ?? '').includes(
          'account-up'
        ),
        flat(foot.byTest('account-role')[0]),
        flat(foot.byTest('account-button')[0]).startsWith('Demo Owner'),
      ],
      [true, 'Owner', true],
      'at the sidebar’s foot the account opens upward and shows the name and the role'
    );
    foot.unmount();
  } finally {
    // As it was before this test (the suite's pages use the token mock).
    if (tokenBefore)
      ses.signIn(tokenBefore, nameBefore, roleBefore ?? 'approver');
    else ses.signOut();
  }

  // 6. Tab titles: "Page · Company · Pacioli", a page's own over the route's.
  const doc = { title: 'Pacioli' };
  const seen: string[] = [];
  titles.setTitleBase(doc, 'Pacioli', 'Approvals', 'R91 Sample Co');
  seen.push(doc.title);
  const hold = titles.titleHold(doc, 'Pacioli');
  hold.set('Sales invoice SINV-1001');
  seen.push(doc.title);
  titles.setTitleBase(doc, 'Pacioli', 'Document', 'R91 Other Co');
  seen.push(doc.title);
  hold.release();
  seen.push(doc.title);
  titles.setTitleBase(doc, 'Pacioli', 'Sign in', null);
  seen.push(doc.title);
  titles.setTitleBase(doc, 'Pacioli', null, null);
  seen.push(doc.title);
  t.deepEqual(
    seen,
    [
      'Approvals · R91 Sample Co · Pacioli',
      'Sales invoice SINV-1001 · R91 Sample Co · Pacioli',
      'Sales invoice SINV-1001 · R91 Other Co · Pacioli',
      'Document · R91 Other Co · Pacioli',
      'Sign in · Pacioli',
      'Pacioli',
    ],
    'S4-1: the route’s page and the company; a page’s own title over it, with the company; released, the route’s again; signed out, no company'
  );
  const routerSrc = fs.readFileSync(
    path.join(root, 'ui/src/router.ts'),
    'utf8'
  );
  const named = [
    ...new Set(
      [
        ...routerSrc
          .slice(0, routerSrc.indexOf('router.beforeEach'))
          .matchAll(/\bname:\s*'([^']+)'/g),
      ].map((m) => m[1])
    ),
  ];
  const untitled = named.filter((n) => !navLib.ROUTE_TITLES[n]);
  const unknownRoutes = Object.keys(navLib.ROUTE_TITLES).filter(
    (n) => !named.includes(n)
  );
  const unworded = LANGUAGES.flatMap((l) =>
    Object.values(navLib.ROUTE_TITLES)
      .filter((k) => !pack(l.code).messages[k])
      .map((k) => `${l.code}:${k}`)
  );
  t.deepEqual(
    [named.length > 50, untitled, unknownRoutes, unworded],
    [true, [], [], []],
    `S4-1: every named route (${
      named.length
    }) has its page’s name for the tab, worded in ${LANGUAGES.map(
      (l) => l.code
    ).join('/')}`
  );
  const widths = navLib.PAGE_WIDTHS;
  t.deepEqual(
    [
      named.filter((n) => !widths[n]),
      Object.keys(widths).filter((n) => !named.includes(n)),
      [...new Set(Object.values(widths))].sort(),
      [
        widths['profit-and-loss'],
        widths['general-ledger'],
        widths.till,
        widths.detail,
        widths.list,
        widths.document,
        widths.settings,
        widths['month-end'],
        widths['new-journal-entry'],
      ],
      [...navLib.PAGE_CENTRED].sort(),
      [...navLib.PAGE_CENTRED].map((n) => widths[n]),
    ],
    [
      [],
      [],
      ['48', '56', '72', 'full'],
      ['full', 'full', 'full', '72', '72', '56', '48', '48', '48'],
      ['setup-company', 'signin'],
      ['48', '48'],
    ],
    'r95: every named route has its page width (full, 72, 56 or 48 rem): the P&L, the general ledger and the till full; review and decide 72, and Approvals (lead r103, until #70); a document 56; settings, month end and forms 48; sign-in and setup centred at 48 (r103)'
  );

  // 7. The heading after navigation: found once rendered, focused, made
  // focusable; focus a page put on purpose stays.
  const heading = () => {
    const attrs: Record<string, string> = {};
    let focused = 0;
    return {
      attrs,
      get focused() {
        return focused;
      },
      focus: () => void focused++,
      hasAttribute: (k: string) => k in attrs,
      setAttribute: (k: string, v: string) => void (attrs[k] = v),
    };
  };
  const h1 = heading();
  let polls = 0;
  const body = {};
  const later = {
    activeElement: body,
    body,
    querySelector: (sel: string) =>
      sel === 'main h1' && ++polls > 2 ? h1 : null,
  };
  const moved = await focusHeading(later, 20, 1);
  const field = {
    activeElement: { closest: () => null },
    body,
    querySelector: () => heading(),
  };
  const inHeader = {
    activeElement: {
      closest: (s: string) => (s === 'header, nav' ? {} : null),
    },
    body,
    querySelector: () => null,
  };
  t.deepEqual(
    [
      moved,
      h1.focused,
      h1.attrs,
      polls,
      await focusHeading(field, 3, 1),
      focusIsFree(inHeader),
      await focusHeading(later, 1, 1),
    ],
    [true, 1, { tabindex: '-1' }, 3, false, true, true],
    'after navigation the page heading takes focus once rendered (made focusable); a field the page focused keeps it; focus in the header or the Menu is free to move'
  );
  t.end();
});

/**
 * #77: where a gallery sample's shape and the server's answer differ, as
 * "path: what". Keys must match both ways; arrays compare their first
 * items; null on either side matches anything; `snapshot` (shaped by the
 * document type) is compared at the top only.
 */
function shapeDiff(sample: unknown, real: unknown, at = ''): string[] {
  const obj = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  if (sample === null || real === null) return [];
  if (Array.isArray(sample) || Array.isArray(real)) {
    if (!Array.isArray(sample) || !Array.isArray(real))
      return [`${at}: a list on one side only`];
    return sample.length && real.length
      ? shapeDiff(sample[0], real[0], `${at}[0]`)
      : [];
  }
  if (obj(sample) || obj(real)) {
    if (!obj(sample) || !obj(real))
      return [`${at}: an object on one side only`];
    const out: string[] = [];
    for (const k of Object.keys(real))
      if (!(k in sample))
        out.push(`${at}.${k}: sent by the server, not in the sample`);
    for (const k of Object.keys(sample))
      if (!(k in real))
        out.push(`${at}.${k}: in the sample, not sent by the server`);
    for (const k of Object.keys(sample))
      if (k in real && k !== 'snapshot')
        out.push(...shapeDiff(sample[k], real[k], `${at}.${k}`));
    return out;
  }
  return typeof sample === typeof real
    ? []
    : [`${at}: ${typeof sample} in the sample, ${typeof real} from the server`];
}

test('ui #77 G1: the gallery’s sample data has the server’s shapes (the company view; the inbox with a waiting journal entry)', async (t) => {
  const get = async (p: string) => {
    const res = await fetch(`${server!.url}${p}`, {
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    });
    const body = (await res.json()) as Record<string, unknown>;
    delete body.success;
    return body;
  };
  const company = await get('/api/view/company');
  const je = await draftJE('2026-10-31', '420.00', 'gallery shape (synthetic)');
  const req = await agentTool('request_approval', {
    idempotencyKey: key('gallery-shape'),
    schemaName: 'JournalEntry',
    name: je,
  });
  const inbox = await get('/api/approvals?kind=all&waiting=1&limit=200');
  const row = (inbox.requests as { id: string }[]).find(
    (r) => r.id === String(req.approval.id)
  );
  const [sampleRow] = SAMPLE_INBOX.requests;
  t.ok(
    row,
    `the waiting journal entry is in the inbox (${String(req.approval.id)})`
  );
  t.deepEqual(
    [
      shapeDiff({ company: SAMPLE_COMPANY }, company),
      shapeDiff({ ...SAMPLE_INBOX, requests: [] }, { ...inbox, requests: [] }),
      shapeDiff(sampleRow, row),
    ],
    [[], [], []],
    'ui/gallery/sample: the company view, the inbox answer and its row have the keys the server sends, no more, no fewer'
  );
  // The check catches what it is for.
  t.deepEqual(
    shapeDiff(
      { a: 1, b: { c: '' }, d: [{ e: 1 }] },
      { a: 1, b: { c: '', x: 1 }, d: [{}], f: 2 }
    ),
    [
      '.f: sent by the server, not in the sample',
      '.b.x: sent by the server, not in the sample',
      '.d[0].e: in the sample, not sent by the server',
    ],
    'a key the server adds, and one it drops, are each named with their path'
  );
  t.end();
});

test('ui #58: the approve flow in a browser (Playwright smoke): sign in, open a pending approval, approve, see it posted', async (t) => {
  // A Chromium: PACIOLI_CHROMIUM; else, on Linux, Playwright's headless
  // shell (lead r62: the full chrome-linux/chrome exits with SIGTRAP under
  // the suite on dgx, the headless shell starts; Playwright adds
  // --no-sandbox there itself); else Playwright's own download.
  const envChromium = process.env.PACIOLI_CHROMIUM ?? '';
  const { chromium } = await import('playwright');
  const linuxShell =
    process.platform === 'linux' &&
    !(envChromium && fs.existsSync(envChromium));
  let chromiumPath = envChromium;
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    try {
      chromiumPath = chromium.executablePath();
    } catch {
      chromiumPath = '';
    }
  }
  // lead r57: "SKIP:" first, so a farm log can be grepped for it.
  const noChromium = `SKIP: no Chromium on this host (PACIOLI_CHROMIUM unset or missing; Playwright's not downloaded): the browser smoke did not run`;
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    t.skip(noChromium);
    t.end();
    return;
  }
  // The page as built (ui/build.mjs), served by the suite's server. Built
  // before the browser starts: the build blocks this process (the suite's
  // server is in it), and the launch's wait lets it settle before the
  // first request (with the build just before it, imacpro's first fetch
  // failed on a connection closed meanwhile).
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ui-smoke-'));
  fs.rmdirSync(out);
  execFileSync(
    process.execPath,
    [path.join(root, 'ui/build.mjs'), '--out', out],
    { cwd: root, stdio: 'pipe' }
  );
  let browser: import('playwright').Browser;
  try {
    browser = await chromium.launch(
      linuxShell ? {} : { executablePath: chromiumPath }
    );
  } catch (err) {
    // Only a browser that isn't installed is a skip; a crash at launch stays
    // a failure (lead r61, r62: never turn a crash into a pass).
    fs.rmSync(out, { recursive: true, force: true });
    if (linuxShell && /Executable doesn't exist/i.test(String(err))) {
      t.skip(noChromium);
      t.end();
      return;
    }
    throw err;
  }
  const wasDir = process.env.PACIOLI_UI_DIR;
  process.env.PACIOLI_UI_DIR = out;
  try {
    const je = await draftJE(
      '2026-11-28',
      '15.00',
      'smoke approve flow (synthetic)'
    );
    const req = await agentTool('request_approval', {
      idempotencyKey: key('smoke-req'),
      schemaName: 'JournalEntry',
      name: je,
    });
    const id = String(req.approval.id);
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server!.url}/`);
    // lead r103 (Product/UX U1 review S3 6): sign-in stands alone, centred
    // at its width (48 rem), not at the frame's left.
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.waitForSelector('[data-test=token]');
    const signInCentred = await page.evaluate(() => {
      const c = document
        .querySelector('[data-test=content]')!
        .getBoundingClientRect();
      const m = document.querySelector('main')!.getBoundingClientRect();
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize
      );
      return {
        centred: Math.abs(m.left - c.left - (c.right - m.right)) <= 1,
        width: Math.abs(m.width - 48 * rem) <= 1,
      };
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    t.deepEqual(
      signInCentred,
      { centred: true, width: true },
      'r103 in Chromium at 1920: sign-in centred in the window at 48 rem'
    );
    await page.fill('[data-test=token]', APPROVER_TOKEN);
    await page.fill('[data-test=name]', 'Smoke Owner');
    await page.click('button[type=submit]');
    await page.waitForSelector('[data-test=nav]');
    await page.goto(`${server!.url}/#/a/${id}`);
    await page.waitForSelector('[data-test=decide]');
    const before = await page.getAttribute('main [data-status]', 'data-status');
    await page.fill('[data-test=reason]', 'checked (synthetic smoke)');
    await page.click('[data-test=approve]');
    await page.waitForSelector('[data-test=confirm-send]');
    await page.click('[data-test=confirm-send]');
    await page.waitForSelector('[data-test=posting]');
    const approved = await page.getAttribute(
      'main [data-status]',
      'data-status'
    );
    // The agent posts it; the page is told so (Check again).
    await agentTool('submit_document', {
      idempotencyKey: key('smoke-submit'),
      schemaName: 'JournalEntry',
      name: je,
    });
    await page.click('[data-test=posting-check]');
    await page.waitForSelector('main [data-status=posted]', { timeout: 15000 });
    const server_ = (await api.getApproval(APPROVER_TOKEN, id)).approval;
    t.deepEqual(
      [
        before,
        approved,
        await page.getAttribute('main [data-status]', 'data-status'),
        await page.locator('[data-test=posting]').count(),
        server_.effectiveStatus,
        Boolean(server_.posted),
        errors,
      ],
      ['pending', 'approved', 'posted', 0, 'posted', true, []],
      `${id} (${je}) in Chromium: pending; approved by the Human with a reason, "the agent posts it next"; posted after the agent posts and Check again; no page errors`
    );

    // ui r91/r94 U1 (#71, S4-1): the sidebar at 1280 and 1024; one bar row
    // below it (1023, 560, 390); no sideways scroll; the content is the
    // window less the sidebar; the tab names the page and the company.
    const company = String((await api.session(APPROVER_TOKEN)).company.name);
    const measure = () =>
      page.evaluate(() => {
        const seen = (sel: string) =>
          (document.querySelector(sel)?.getClientRects().length ?? 0) > 0;
        const row = document.querySelector('[data-test=header-row]');
        const boxes =
          row && seen('[data-test=header-row]')
            ? [...row.children]
                .filter((c) => c.getClientRects().length > 0)
                .map((c) => c.getBoundingClientRect())
            : [];
        const el = document.documentElement;
        const sideW = seen('[data-test=sidebar]')
          ? document
              .querySelector('[data-test=sidebar]')!
              .getBoundingClientRect().width
          : 0;
        const content = document
          .querySelector('[data-test=content]')!
          .getBoundingClientRect().width;
        return {
          sideways: el.scrollWidth > el.clientWidth,
          sidebar: sideW,
          bar: seen('[data-test=header-row]'),
          oneRow: boxes.every(
            (b) => b.top < boxes[0].bottom && b.bottom > boxes[0].top
          ),
          contentFills: Math.abs(content - (el.clientWidth - sideW)) <= 1,
          content: Math.round(content),
          title: document.title,
        };
      });
    const widths: unknown[] = [];
    for (const width of [1280, 1024, 1023, 560, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${server!.url}/#/approvals`);
      await page.waitForSelector('main h1');
      widths.push(await measure());
    }
    const at = (width: number, sidebar: boolean) => ({
      sideways: false,
      sidebar: sidebar ? 256 : 0,
      bar: !sidebar,
      oneRow: true,
      contentFills: true,
      content: width - (sidebar ? 256 : 0),
      title: `Approvals · ${company} · Pacioli`,
    });
    t.deepEqual(
      widths,
      [
        at(1280, true),
        at(1024, true),
        at(1023, false),
        at(560, false),
        at(390, false),
      ],
      'ui r94 U1 in Chromium: the 256 px sidebar at 1280 and 1024 (content 1024 and 768 wide), the bar (one row) at 1023, 560 and 390; no sideways scroll; the tab reads "Approvals · <company> · Pacioli"'
    );
    const active = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return (
          a?.getAttribute('data-nav') ??
          a?.getAttribute('data-test') ??
          a?.tagName ??
          ''
        );
      });
    // At 1280: Hide gives the page the full width, focus to Menu; it lasts
    // a reload; Menu brings the sidebar back, focus on the current item.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${server!.url}/#/approvals`);
    await page.waitForSelector('[data-test=sidebar-hide]');
    await page.click('[data-test=sidebar-hide]');
    await page.waitForSelector('[data-test=menu-button]', { state: 'visible' });
    const hidden = [await active(), (await measure()).content];
    await page.reload();
    await page.waitForSelector('main h1');
    const afterReload = [
      (await measure()).sidebar,
      await page.isVisible('[data-test=menu-button]'),
    ];
    await page.click('[data-test=menu-button]');
    await page.waitForSelector('[data-test=sidebar]', { state: 'visible' });
    const back = [await active(), (await measure()).sidebar];
    // The account at the sidebar's foot: it opens with the language; a
    // click outside closes it.
    await page.click('[data-test=sidebar] [data-test=account-button]');
    const footLang = await page.isVisible(
      '[data-test=sidebar] [data-test=lang]'
    );
    await page.click('main h1');
    const footClosed = !(await page.isVisible(
      '[data-test=sidebar] [data-test=lang]'
    ));
    t.deepEqual(
      [hidden, afterReload, back, footLang, footClosed],
      [['menu-button', 1280], [0, true], ['nav.approvals', 256], true, true],
      'ui r94 U1 in Chromium at 1280: Hide gives the content the full width with focus on Menu, and lasts a reload; Menu brings the sidebar back with focus on the current page’s item; the account at its foot opens with the language and closes on a click outside'
    );
    // At 390, by keyboard: Menu opens the panel with focus on the current
    // item; Tab stays inside it; Escape gives focus back to Menu; the
    // account in it opens, and Escape closes only the account first; a
    // choice closes the panel and the new page's heading has focus.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`${server!.url}/#/approvals`);
    await page.waitForSelector('main h1');
    await page.focus('[data-test=menu-button]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#app-menu');
    await page.waitForFunction(
      () => document.activeElement?.closest('#app-menu') !== null
    );
    const onOpen = await active();
    let outside = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (
        await page.evaluate(
          () => document.activeElement?.closest('#app-menu') === null
        )
      )
        outside++;
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#app-menu', { state: 'detached' });
    const afterEscape = await active();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#app-menu');
    await page.click('#app-menu [data-test=account-button]');
    const panelLang = await page.isVisible('#app-menu [data-test=lang]');
    await page.keyboard.press('Escape');
    const accountClosed = [
      await page.isVisible('#app-menu [data-test=lang]'),
      await page.locator('#app-menu').count(),
      await active(),
    ];
    // By keyboard, so the heading's focus counts as keyboard focus (a
    // focus ring would show if the page drew one).
    await page.focus('#app-menu [data-nav="nav.reports"]');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/tb$/);
    await page.waitForFunction(
      () => document.activeElement?.tagName === 'H1',
      undefined,
      { timeout: 5000 }
    );
    const chosen = [
      await page.locator('#app-menu').count(),
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest('main'))
      ),
      // The heading isn't a control: no focus ring on it.
      await page.evaluate(
        () => getComputedStyle(document.activeElement!).outlineStyle
      ),
      await page.title(),
      errors,
    ];
    t.deepEqual(
      [onOpen, outside, afterEscape, panelLang, accountClosed, chosen],
      [
        'nav.approvals',
        0,
        'menu-button',
        true,
        [false, 1, 'account-button'],
        [
          0,
          true,
          'none',
          `${pack('en').messages['tb.title']} · ${company} · Pacioli`,
          [],
        ],
      ],
      'ui r94 U1 in Chromium at 390, by keyboard: the panel opens with focus on Approvals; 40 Tabs stay inside it; Escape gives focus back to Menu; its account opens with the language and Escape closes the account only; choosing Reports closes the panel and focuses the trial balance’s heading (no focus ring); no page errors'
    );
    // lead r102 (verifier-2 r77 note): the panel open at 390, the window
    // widened to 1280: the panel closes and focus goes to the sidebar's
    // current page, not lost on the hidden Menu.
    await page.goto(`${server!.url}/#/approvals`);
    await page.waitForSelector('main h1');
    await page.focus('[data-test=menu-button]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#app-menu');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('#app-menu', { state: 'detached' });
    await page.waitForFunction(
      () => document.activeElement?.closest('[data-test=sidebar]') !== null,
      undefined,
      { timeout: 5000 }
    );
    t.deepEqual(
      [
        await page.locator('#app-menu').count(),
        await active(),
        await page.evaluate(
          () => document.activeElement?.getAttribute('aria-current') ?? ''
        ),
        errors,
      ],
      [0, 'nav.approvals', 'page', []],
      'lead r102 in Chromium: the panel open at 390, the window widened to 1280: the panel closes and focus is on the sidebar’s current page (Approvals), not lost'
    );
    // verifier-2 r79 suggestion 1: the other half, the sidebar hidden.
    // Hide at 1280, narrow to 390, open the panel, widen: the panel closes
    // and focus goes to Menu (shown, with the sidebar hidden), not BODY.
    await page.click('[data-test=sidebar-hide]');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.focus('[data-test=menu-button]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#app-menu');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('#app-menu', { state: 'detached' });
    // Lost focus (BODY) is the failure, said by the check below.
    await page
      .waitForFunction(
        () => document.activeElement !== document.body,
        undefined,
        { timeout: 5000 }
      )
      .catch(() => undefined);
    const hiddenHalf = [
      await page.locator('#app-menu').count(),
      await page.locator('[data-test=sidebar]').count(),
      await page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset.test
      ),
      errors,
    ];
    // Menu brings the sidebar back (and forgets Hide) for what follows.
    await page.click('[data-test=menu-button]');
    await page.waitForSelector('[data-test=sidebar]');
    t.deepEqual(
      hiddenHalf,
      [0, 0, 'menu-button', []],
      'verifier-2 r79 in Chromium: the sidebar hidden at 1280, the panel open at 390, the window widened to 1280: the panel closes and focus is on Menu, not lost'
    );
    // lead r103 (Product/UX U1 review S4 9–12), on the trial balance (a
    // page in Reports): at 390 Menu names the panel only while it's there;
    // open, no id twice in the page (the sidebar's list and account are
    // still in it) and the page behind doesn't scroll, back after Escape.
    // At 1280 only the current page looks selected: Reports, open, is bold
    // without the fill.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`${server!.url}/#/tb`);
    await page.waitForSelector('main h1');
    const closedControls = await page.getAttribute(
      '[data-test=menu-button]',
      'aria-controls'
    );
    await page.click('[data-test=menu-button]');
    await page.waitForSelector('#app-menu');
    const openShell = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      const controls = document
        .querySelector('[data-test=menu-button]')!
        .getAttribute('aria-controls');
      const labelledBy = [...document.querySelectorAll('[aria-labelledby]')]
        .map((e) => e.getAttribute('aria-labelledby')!)
        .filter((x) => !document.getElementById(x));
      return {
        twice: [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))],
        controls:
          controls && document.getElementById(controls) ? controls : null,
        unlabelled: labelledBy,
        overflow: getComputedStyle(document.documentElement).overflow,
      };
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#app-menu', { state: 'detached' });
    const afterClose = await page.evaluate(
      () => getComputedStyle(document.documentElement).overflow
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${server!.url}/#/tb`);
    await page.waitForSelector('[data-test=sidebar] [aria-current=page]');
    await page.mouse.move(1270, 790);
    const selected = await page.evaluate(() => {
      const links = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-test=sidebar] .nav-link'
        ),
      ];
      const filled = links.filter(
        (l) => getComputedStyle(l).backgroundColor !== 'rgba(0, 0, 0, 0)'
      );
      const reports = document.querySelector<HTMLElement>(
        '[data-test=sidebar] [data-nav="nav.reports"]'
      )!;
      return {
        filled: filled.map((l) => l.getAttribute('aria-current')),
        reportsBold: Number(getComputedStyle(reports).fontWeight) >= 600,
      };
    });
    // The U1 recheck (lead r106): Till › Sell, a section whose first page
    // has the section's own address, has one row filled too.
    await page.goto(`${server!.url}/#/till`);
    await page.waitForSelector('[data-test=sidebar] [aria-current=page]');
    await page.mouse.move(1270, 790);
    const tillSelected = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-test=sidebar] .nav-link'
        ),
      ]
        .filter(
          (l) =>
            getComputedStyle(l).backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            l.getAttribute('aria-current')
        )
        .map(
          (l) => `${l.textContent!.trim()} ${l.getAttribute('aria-current')}`
        )
    );
    t.deepEqual(
      tillSelected,
      ['Sell page'],
      'lead r106 in Chromium: at #/till only Sell is filled and current, not Till too'
    );
    t.deepEqual(
      [closedControls, openShell, afterClose, selected],
      [
        null,
        { twice: [], controls: 'app-menu', unlabelled: [], overflow: 'hidden' },
        'visible',
        { filled: ['page'], reportsBold: true },
      ],
      'r103 S4 9–12 in Chromium: Menu names the panel only while it is open; open at 390, no id twice and every aria-labelledby found; the page behind locked, unlocked after Escape; at 1280 one row filled (the current page), Reports open and bold without the fill'
    );
    // r95 (#71): page widths in a wide window, 1920 with the sidebar and
    // 1440 with it hidden: each capped page's main is no wider than its cap
    // and starts at the content's left edge; a full page fills the content;
    // the balance sheet's table (four columns or fewer) is within 48 rem.
    const capOf: Record<string, number> = {
      // lead r103 (Product/UX U1 review S2 2): 72 until #70's list.
      '/approvals': 72,
      // S2 1: a statement of four figure columns or fewer: a 48 rem page.
      '/bs': 48,
      [`/a/${id}`]: 72,
      [`/doc/JournalEntry/${je}`]: 56,
      '/settings': 48,
      '/month-end': 48,
      // #72 R1: one column is the P&L's default now; by month is asked.
      '/pl?periodicity=monthly': 0,
      '/gl': 0,
    };
    const wideWalk = async () => {
      const out: Record<string, unknown> = {};
      for (const [route, cap] of Object.entries(capOf)) {
        await page.goto(`${server!.url}/#${route}`);
        await page.waitForSelector('main h1');
        const m = await page.evaluate(() => {
          const c = document
            .querySelector('[data-test=content]')!
            .getBoundingClientRect();
          const main = document.querySelector('main')!.getBoundingClientRect();
          return {
            left: Math.round(main.left - c.left),
            width: main.width,
            content: c.width,
            rem: parseFloat(
              getComputedStyle(document.documentElement).fontSize
            ),
          };
        });
        out[route] =
          cap === 0
            ? m.left === 0 && Math.abs(m.width - m.content) <= 1
            : m.left === 0 &&
              m.width <= cap * m.rem + 0.5 &&
              m.width > (cap - 8) * m.rem;
      }
      await page.goto(`${server!.url}/#/bs`);
      await page.waitForSelector('[data-test=bs-table]');
      out.bsTable = await page.evaluate(
        () =>
          document
            .querySelector('[data-test=bs-table]')!
            .getBoundingClientRect().width <=
          48 * parseFloat(getComputedStyle(document.documentElement).fontSize) +
            0.5
      );
      // The cap applies to a statement of four figure columns or fewer (the
      // balance sheet), not to the P&L by month; a table on a full-width
      // page is as wide as its columns (the general ledger), not stretched.
      const capPx = (sel: string) =>
        page.evaluate((q) => {
          const el = document.querySelector(q);
          return el ? getComputedStyle(el).maxWidth : 'missing';
        }, sel);
      out.bsCapped = await capPx('[data-test=bs-table]');
      // r103 (S3 4, statements): the box is as wide as its table.
      out.bsBoxHugs = await page.evaluate(() => {
        const tbl = document.querySelector('[data-test=bs-table]')!;
        const box = tbl.closest('.overflow-x-auto') as HTMLElement;
        return (
          Math.abs(box.clientWidth - tbl.getBoundingClientRect().width) <= 2
        );
      });
      await page.goto(`${server!.url}/#/pl?periodicity=monthly`);
      await page.waitForSelector('[data-test=pl-table]');
      out.plMonthlyUncapped = (await capPx('[data-test=pl-table]')) !== '768px';
      await page.goto(`${server!.url}/#/gl`);
      await page.waitForSelector('[data-test=gl-table]');
      out.glNotStretched = await page.evaluate(() => {
        const tbl = document.querySelector('[data-test=gl-table]')!;
        // Against the page's inner width (lead r106: the box now hugs the
        // table, so the page is the measure).
        const box = document.querySelector('main') as HTMLElement;
        const cs = getComputedStyle(box);
        const inner =
          box.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight);
        return tbl.getBoundingClientRect().width < inner - 1;
      });
      out.sideways = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth
      );
      return out;
    };
    await page.setViewportSize({ width: 1920, height: 900 });
    const at1920 = await wideWalk();
    await page.click('[data-test=sidebar-hide]');
    await page.setViewportSize({ width: 1440, height: 900 });
    const at1440 = await wideWalk();
    const allTrue = {
      ...Object.fromEntries(Object.keys(capOf).map((r) => [r, true])),
      bsTable: true,
      bsCapped: '768px',
      bsBoxHugs: true,
      plMonthlyUncapped: true,
      glNotStretched: true,
      sideways: false,
    };
    t.deepEqual(
      [at1920, at1440],
      [allTrue, allTrue],
      'r95 in Chromium at 1920 (sidebar) and 1440 (hidden): a document within 56 rem, Approvals (r103) and review and decide within 72, the balance sheet (r103), settings and month end within 48, each from the content’s left edge; the P&L by month and the general ledger fill it; the balance sheet’s table within 48 rem (capped; the P&L by month not), its box as wide as it (r103); the general ledger’s table as wide as its columns; no sideways scroll'
    );

    // lead r103 (Product/UX U1 review S2 2, S2 3): with the sidebar open at
    // 1024, 1152 and 1279 (about 720 to 975 px of content), Approvals (all)
    // and the general ledger never scroll sideways, the page or a table's
    // box; a Delegate whose id has no spaces decided one approval, and at
    // 1280 its chip breaks between words only, never inside the id.
    const dje = await draftJE('2026-11-28', '16.00', 'r103 chip (synthetic)');
    const dreq = await agentTool('request_approval', {
      idempotencyKey: key('r103-chip-req'),
      schemaName: 'JournalEntry',
      name: dje,
    });
    const delegateId = 'delegate:r103-sample-spend-policy-v1';
    await api.decide(APPROVER_TOKEN, String(dreq.approval.id), {
      decision: 'reject',
      approverKind: 'delegate',
      approverId: delegateId,
      reason: 'r103: a long Delegate id (synthetic)',
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${server!.url}/#/approvals`);
    await page.waitForSelector('main h1');
    if (!(await page.isVisible('[data-test=sidebar]')))
      await page.click('[data-test=menu-button]');
    const narrowWalk: Record<string, unknown> = {};
    for (const w of [1024, 1152, 1279]) {
      await page.setViewportSize({ width: w, height: 900 });
      for (const route of ['/approvals?filter=all', '/gl']) {
        await page.goto(`${server!.url}/#${route}`);
        await page.waitForSelector(
          route === '/gl' ? '[data-test=gl-table]' : 'main h1'
        );
        narrowWalk[`${w} ${route}`] = await page.evaluate(() => {
          const d = document.documentElement;
          const boxes = [...document.querySelectorAll('main .overflow-x-auto')]
            .filter((b) => b.getClientRects().length)
            .map((b) => b.scrollWidth - b.clientWidth);
          return {
            sidebar:
              (document.querySelector('[data-test=sidebar]')?.getClientRects()
                .length ?? 0) > 0,
            page: d.scrollWidth - d.clientWidth,
            box: Math.max(0, ...boxes),
            // The ledger is cards under 52 rem of content (1024 with the
            // sidebar), a table from there (1152, 1279).
            glCards: (() => {
              const row = document.querySelector(
                '[data-test=gl-table] tbody tr'
              );
              return row ? getComputedStyle(row).display === 'block' : null;
            })(),
          };
        });
      }
    }
    // At 1312 (the table's tightest, 1056 px of content: verifier-2 r80
    // moved the switch to 66 rem) and 1440.
    const chip: Record<number, unknown> = {};
    for (const w of [1312, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(`${server!.url}/#/approvals?filter=all`);
      await page.waitForSelector('[data-test=list] [data-test=decider-label]');
      chip[w] = await page.evaluate((id) => {
        const c = [
          ...document.querySelectorAll(
            '[data-test=list] [data-test=decider-label]'
          ),
        ].find((x) => x.textContent!.includes(id));
        if (!c) return 'missing';
        const broken: string[] = [];
        // The chip, and each row's dates and time (which now wrap between
        // their dates, never inside one).
        const cells = [
          c,
          ...document.querySelectorAll(
            '[data-test=list] tbody td:nth-child(5), [data-test=list] tbody td:nth-child(7)'
          ),
          // lead r106 (the U1 recheck 3): Kind's documents and the
          // requester too ("JV-1004", "scenario-driver" stay whole).
          ...document.querySelectorAll(
            '[data-test=list] tbody td:nth-child(3) > span.block, [data-test=list] tbody td:nth-child(6)'
          ),
        ];
        for (const cell of cells) {
          // Each piece of a date or time is kept whole on purpose: it only
          // shows when the table is tight, so check it even when it isn't.
          if (cell !== c) {
            const pieces = cell.querySelectorAll(
              ':scope > span.whitespace-nowrap'
            );
            // Every cell with text is made of pieces (each word kept).
            if (cell.textContent!.trim() && !pieces.length)
              broken.push(`not in pieces: ${cell.textContent!.trim()}`);
            for (const piece of pieces)
              if (getComputedStyle(piece).whiteSpace !== 'nowrap')
                broken.push(`not kept whole: ${piece.textContent!}`);
          }
          const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            for (const m of n.textContent!.matchAll(/\S+/g)) {
              const r = document.createRange();
              r.setStart(n, m.index!);
              r.setEnd(n, m.index! + m[0].length);
              const tops = new Set(
                [...r.getClientRects()].map((x) => Math.round(x.top))
              );
              if (tops.size > 1) broken.push(m[0]);
            }
          }
        }
        return broken;
      }, delegateId);
    }
    t.deepEqual(
      [narrowWalk, chip],
      [
        Object.fromEntries(
          Object.keys(narrowWalk).map((k) => [
            k,
            {
              sidebar: true,
              page: 0,
              box: 0,
              glCards: k.endsWith('/gl') ? k.startsWith('1024') : null,
            },
          ])
        ),
        { 1312: [], 1440: [] },
      ],
      'r103 in Chromium, the sidebar open at 1024, 1152 and 1279: Approvals (all) and the general ledger never scroll sideways, page or box; the ledger is cards at 1024 and a table at 1152 and 1279; at 1312 and 1440 a Delegate chip with an id without spaces breaks between its words only, and no date in the Dates and Requested at cells breaks inside'
    );

    // #72 R1 (lead r124; the bookkeeper's v0.4.1 note: the P&L by month at
    // 1280, 1084 px in 976): with the sidebar open, a P&L by month for a
    // year never moves the page sideways; the table scrolls in its own
    // frame, the account column staying put, and the frame says what it is.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(
      `${server!.url}/#/pl?from=2026-01-01&to=2026-12-31&periodicity=monthly`
    );
    await page.waitForSelector('[data-test=pl-table] tbody tr');
    const wide = await page.evaluate(() => {
      const d = document.documentElement;
      const frame = document.querySelector(
        '[data-test=statement-frame]'
      ) as HTMLElement;
      const tbl = document.querySelector('[data-test=pl-table]')!;
      const before = (
        tbl.querySelector('tbody td:first-child') as HTMLElement
      ).getBoundingClientRect().left;
      frame.scrollLeft = frame.scrollWidth;
      const after = (
        tbl.querySelector('tbody td:first-child') as HTMLElement
      ).getBoundingClientRect().left;
      const scrolls = frame.scrollWidth > frame.clientWidth;
      return {
        page: d.scrollWidth - d.clientWidth,
        // The frame holds the whole table: it scrolls when narrower.
        frameHolds:
          frame.scrollWidth >= Math.floor(tbl.getBoundingClientRect().width),
        accountStays: !scrolls || Math.abs(after - before) < 1,
        frameInContent:
          frame.getBoundingClientRect().right <=
          document.querySelector('main')!.getBoundingClientRect().right + 0.5,
        role: frame.getAttribute('role'),
        named: Boolean(frame.getAttribute('aria-label')),
        widths: `${Math.round(tbl.getBoundingClientRect().width)} px in ${
          frame.clientWidth
        }${scrolls ? ', scrolling' : ', fitting'}`,
      };
    });
    const { widths: plWidths, ...wideFacts } = wide;
    t.deepEqual(
      wideFacts,
      {
        page: 0,
        frameHolds: true,
        accountStays: true,
        frameInContent: true,
        role: 'region',
        named: true,
      },
      `#72 R1 in Chromium at 1280, the sidebar open: the P&L by month for a year (${plWidths}) scrolls in its own frame, never the page; the account column stays; the frame is a named region`
    );

    // lead r106 (Product/UX's U1 recheck 1, 2 and 5), in both themes (light
    // is the system font, dark Plus Jakarta Sans: widths differ): the trial
    // balance fits 1024 with the sidebar; the ledger is cards to 831 px of
    // content (1087) and a table that fits from 832 (1088); at 1920 the
    // boxes of the trial balance, the ledger and Home's bank accounts are as
    // wide as their tables.
    const setTheme = (th: string) =>
      page.evaluate(
        (x) => document.documentElement.setAttribute('data-theme', x),
        th
      );
    const fits: Record<string, unknown> = {};
    for (const th of ['light', 'dark']) {
      for (const [w, route, sel] of [
        [1024, '/tb', '[data-test=tb-table]'],
        [1087, '/gl', '[data-test=gl-table]'],
        [1088, '/gl', '[data-test=gl-table]'],
        [1920, '/tb', '[data-test=tb-table]'],
        [1920, '/gl', '[data-test=gl-table]'],
        [1920, '/', 'main h1'],
      ] as const) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(`${server!.url}/#${route}`);
        await page.waitForSelector(sel);
        await setTheme(th);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(100);
        fits[`${th} ${w} ${route}`] = await page.evaluate(
          ({ s, w }) => {
            const d = document.documentElement;
            const table = document.querySelector(
              s === 'main h1' ? '[data-test=bank-accounts]' : s
            ) as HTMLElement | null;
            if (!table) return 'no table';
            // At 1024, an account named as long as a real one can be (the
            // suite's are short): it wraps, the figures still fit.
            if (w === 1024) {
              const a = table.querySelector('[data-test=tb-account]');
              if (a)
                a.textContent =
                  'Office Maintenance and Administrative Expenses (sample)';
            }
            const box = table.closest('.overflow-x-auto') as HTMLElement;
            const main = document.querySelector('main') as HTMLElement;
            const ms = getComputedStyle(main);
            const mainInner =
              main.clientWidth -
              parseFloat(ms.paddingLeft) -
              parseFloat(ms.paddingRight);
            return {
              sidebar:
                (document.querySelector('[data-test=sidebar]')?.getClientRects()
                  .length ?? 0) > 0,
              page: d.scrollWidth - d.clientWidth,
              box: box.scrollWidth - box.clientWidth,
              cards: getComputedStyle(table).display === 'block',
              // The box hugs: no band wider than a pixel beside the table.
              band: Math.max(
                0,
                Math.round(
                  box.clientWidth - table.getBoundingClientRect().width
                ) - 1
              ),
              // Cards take the page's width, not their longest line's.
              fills:
                getComputedStyle(table).display === 'block'
                  ? Math.abs(box.offsetWidth - mainInner) <= 1
                  : null,
            };
          },
          { s: sel, w }
        );
      }
    }
    // At 390 the trial balance scrolls inside its box; its account column
    // keeps 9 rem, so a name wraps in a few lines, not a word per line.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`${server!.url}/#/tb`);
    await page.waitForSelector('[data-test=tb-table]');
    const tbAccount390 = await page.evaluate(() =>
      Math.round(
        document
          .querySelector('[data-test=tb-table] tbody td')!
          .getBoundingClientRect().width
      )
    );
    t.ok(
      tbAccount390 >= 144,
      `lead r106 in Chromium: at 390 the trial balance's account column keeps 9 rem (${tbAccount390} px)`
    );
    await setTheme('light');
    t.deepEqual(
      fits,
      Object.fromEntries(
        Object.keys(fits).map((k) => [
          k,
          {
            sidebar: true,
            page: 0,
            box: 0,
            cards: k.includes(' 1087 '),
            band: 0,
            fills: k.includes(' 1087 ') ? true : null,
          },
        ])
      ),
      'lead r106 in Chromium, light and dark: the trial balance fits 1024 with the sidebar, a long account name wrapping; the ledger is cards at 1087 (831 px of content), across the page, and a table that fits at 1088 (832); at 1920 the trial balance, the ledger and Home’s bank accounts sit in boxes as wide as their tables'
    );

    // verifier-2 r80 (lead r106: pin the switch edges in both themes): with
    // the scenario's requester "verifier-invariants", a Human chip
    // "verifier-probe" and r103's long Delegate id in the list, the
    // approvals list is cards to 1055 px of content (1311 with the sidebar)
    // and a table that fits its box from 1056 (1312), light and dark; the
    // requester on one line.
    const vje = await draftJE('2026-11-28', '17.00', 'r80 edge (synthetic)');
    const vreq = await agentTool('request_approval', {
      agentId: 'verifier-invariants',
      idempotencyKey: key('r80-edge-req'),
      schemaName: 'JournalEntry',
      name: vje,
    });
    await api.decide(APPROVER_TOKEN, String(vreq.approval.id), {
      decision: 'reject',
      approverKind: 'human',
      approverId: 'verifier-probe',
      reason: 'r80: a Human chip at the edge (synthetic)',
    });
    const edge: Record<string, unknown> = {};
    for (const th of ['light', 'dark']) {
      for (const w of [1311, 1312]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(`${server!.url}/#/approvals?filter=all`);
        await page.waitForFunction(() =>
          document
            .querySelector('main')
            ?.textContent?.includes('verifier-probe')
        );
        await setTheme(th);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(100);
        edge[`${th} ${w}`] = await page.evaluate(() => {
          const d = document.documentElement;
          const wide = document.querySelector('main .list-wide') as HTMLElement;
          const shown = wide.getClientRects().length > 0;
          const who = [
            ...wide.querySelectorAll('tbody td:nth-child(6) span'),
          ].find((x) => x.textContent === 'verifier-invariants');
          return {
            sidebar:
              (document.querySelector('[data-test=sidebar]')?.getClientRects()
                .length ?? 0) > 0,
            content: Math.round(
              document
                .querySelector('[data-test=content]')!
                .getBoundingClientRect().width
            ),
            table: shown,
            page: d.scrollWidth - d.clientWidth,
            box: shown ? wide.scrollWidth - wide.clientWidth : null,
            oneLine: shown ? who?.getClientRects().length === 1 : null,
          };
        });
      }
    }
    await setTheme('light');
    t.deepEqual(
      edge,
      Object.fromEntries(
        Object.keys(edge).map((k) => {
          const table = k.endsWith(' 1312');
          return [
            k,
            {
              sidebar: true,
              content: table ? 1056 : 1055,
              table,
              page: 0,
              box: table ? 0 : null,
              oneLine: table ? true : null,
            },
          ];
        })
      ),
      'verifier-2 r80 in Chromium, light and dark, the sidebar open: with "verifier-invariants" as a requester, a Human chip and a long Delegate id, the approvals list is cards at 1311 (1055 px of content) and a table that fits its box at 1312 (1056 px, 66 rem), the requester on one line'
    );

    // r103 (S3 7): a cashier with a long name at 390: the account button
    // shrinks and truncates; the bar never overflows the window.
    const long = await api.newCashier(APPROVER_TOKEN, {
      fullName: 'Alexandria Montgomery-Featherstonehaugh (sample)',
      approverId: 'Smoke Owner',
      approverKind: 'human',
      reason: 'r103: the cashier’s bar at 390 (synthetic)',
    });
    const cashierPage = await browser.newPage({
      viewport: { width: 390, height: 800 },
    });
    const bars: Record<number, unknown> = {};
    try {
      await cashierPage.goto(`${server!.url}/`);
      await cashierPage.fill('[data-test=token]', long.token);
      if (await cashierPage.locator('[data-test=name]').count())
        await cashierPage.fill(
          '[data-test=name]',
          'Alexandria Montgomery-Featherstonehaugh (sample)'
        );
      await cashierPage.click('button[type=submit]');
      await cashierPage.waitForSelector('[data-test=account-button]');
      // 390, and 320 (the smallest phone), where a fixed-width button would
      // overflow whatever the company's name.
      for (const w of [390, 320]) {
        await cashierPage.setViewportSize({ width: w, height: 800 });
        await cashierPage.waitForTimeout(100);
        bars[w] = await cashierPage.evaluate(() => {
          const d = document.documentElement;
          const b = document
            .querySelector('[data-test=account-button]')!
            .getBoundingClientRect();
          const name = document.querySelector(
            '[data-test=account-button] span'
          ) as HTMLElement;
          return {
            inside: b.right <= d.clientWidth,
            sideways: d.scrollWidth > d.clientWidth,
            // Truncated or whole (fonts differ by host), never past the
            // button.
            nameInside: name.getBoundingClientRect().right <= b.right + 0.5,
            // lead r106 (the U1 recheck 4): the account takes at most its
            // 11 rem, so the company keeps the rest (not squeezed to 0).
            company:
              (document.querySelector('[data-test=company]') as HTMLElement)
                .clientWidth >= (d.clientWidth > 360 ? 32 : 1),
          };
        });
      }
      const fine = {
        inside: true,
        sideways: false,
        nameInside: true,
        company: true,
      };
      t.deepEqual(
        bars,
        { 390: fine, 320: fine },
        'r103 in Chromium at 390 and 320: a cashier with a long name: the account button within the window, its name within the button (truncated when it must), no sideways scroll; r106: the company still shows beside it at 390'
      );
      // lead r106 (the U1 recheck 4): a short name at 320 (the suite's
      // company, "UI Test Co", fits beside it at 390), light and dark: the
      // company truncates, the name is whole (it says who is in at a shared
      // till).
      const short = await api.newCashier(APPROVER_TOKEN, {
        fullName: 'Lee Nguyen (sample)',
        approverId: 'Smoke Owner',
        approverKind: 'human',
        reason: 'r106: the company gives way first (synthetic)',
      });
      const shortPage = await browser.newPage({
        viewport: { width: 320, height: 800 },
      });
      const giveWay: Record<string, unknown> = {};
      try {
        await shortPage.goto(`${server!.url}/`);
        await shortPage.fill('[data-test=token]', short.token);
        if (await shortPage.locator('[data-test=name]').count())
          await shortPage.fill('[data-test=name]', 'Lee Nguyen (sample)');
        await shortPage.click('button[type=submit]');
        await shortPage.waitForSelector('[data-test=account-button]');
        for (const th of ['light', 'dark']) {
          await shortPage.evaluate(
            (x) => document.documentElement.setAttribute('data-theme', x),
            th
          );
          await shortPage.evaluate(() => document.fonts.ready);
          await shortPage.waitForTimeout(100);
          giveWay[th] = await shortPage.evaluate(() => {
            const c = document.querySelector(
              '[data-test=company]'
            ) as HTMLElement;
            const n = document.querySelector(
              '[data-test=account-button] span'
            ) as HTMLElement;
            const d = document.documentElement;
            return {
              companyCut: c.scrollWidth > c.clientWidth,
              nameWhole: n.scrollWidth <= n.clientWidth,
              sideways: d.scrollWidth > d.clientWidth,
            };
          });
        }
      } finally {
        await shortPage.close();
        await api
          .revokeCashier(APPROVER_TOKEN, short.cashier.id, {
            approverId: 'Smoke Owner',
            approverKind: 'human',
            reason: 'r106: test done',
          })
          .catch(() => undefined);
      }
      const gave = { companyCut: true, nameWhole: true, sideways: false };
      t.deepEqual(
        giveWay,
        { light: gave, dark: gave },
        'lead r106 in Chromium at 320, light and dark: a cashier with a short name: the company truncates and the name is whole'
      );
    } finally {
      await cashierPage.close();
      await api
        .revokeCashier(APPROVER_TOKEN, long.cashier.id, {
          approverId: 'Smoke Owner',
          approverKind: 'human',
          reason: 'r103: test done',
        })
        .catch(() => undefined);
    }
  } finally {
    await browser.close();
    if (wasDir === undefined) delete process.env.PACIOLI_UI_DIR;
    else process.env.PACIOLI_UI_DIR = wasDir;
    // The build is this test's own (#55's isolate names what a file leaves).
    fs.rmSync(out, { recursive: true, force: true });
  }
  t.end();
});

test('ui r54 (#47): the order pages on the suite’s server: the list and the order with its progress, Print, the order on what it made and in the approval, the over-quantity refusal in words', async (t) => {
  const fyo = getFyo();
  type N54 = import('./sfc').TestNode;
  const within54All = (n: N54, id: string) =>
    allNodes(n).filter((x) => x.props['data-test'] === id);
  const within54 = (n: N54, id: string) => within54All(n, id)[0] ?? n;
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  await agentTool('create_party', {
    idempotencyKey: key('r54-customer'),
    name: 'R54 Order Customer',
    role: 'Customer',
  });
  await agentTool('create_party', {
    idempotencyKey: key('r54-supplier'),
    name: 'R54 Order Supplier',
    role: 'Supplier',
  });
  await agentTool('create_item', {
    idempotencyKey: key('r54-item'),
    name: 'R54 Fitting',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax: null,
  });
  // 1. A sales order of 5, confirmed; 2 billed and posted; then drafts of
  // 1 and 3, which together are more than the 3 left: refused at the
  // request. A purchase order left in draft.
  const so = await agentTool('create_draft_sales_order', {
    idempotencyKey: key('r54-so'),
    party: 'R54 Order Customer',
    date: '2026-04-01',
    expectedDate: '2026-04-20',
    paymentTermDays: 30,
    items: [{ item: 'R54 Fitting', quantity: 5, rate: '10.00', tax: null }],
  });
  const soName = so.name as string;
  const line = so.lines[0].orderItem as string;
  await agentTool('confirm_order', {
    idempotencyKey: key('r54-confirm'),
    order: soName,
  });
  const made = async (quantity: number, date: string) =>
    (
      await agentTool('draft_invoice_from_order', {
        idempotencyKey: key('r54-inv'),
        order: soName,
        date,
        lines: [{ orderItem: line, quantity }],
      })
    ).draft.name as string;
  const inv1 = await made(2, '2026-04-05');
  const req1 = await agentTool('request_approval', {
    idempotencyKey: key('r54-req'),
    schemaName: 'SalesInvoice',
    name: inv1,
  });
  await api.decide(APPROVER_TOKEN, String(req1.approval.id), {
    decision: 'approve',
    approverId: 'Demo Approver',
    reason: 'checked (synthetic, r54)',
  });
  await agentTool('submit_document', {
    idempotencyKey: key('r54-post'),
    schemaName: 'SalesInvoice',
    name: inv1,
  });
  const inv2 = await made(1, '2026-04-06');
  // The tools count drafts too, so the second is made by hand, as the
  // core's own test does (testOrderPosting): each draft alone is within
  // the 3 left; together they are 4.
  const byHand = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'R54 Order Customer',
    date: '2026-04-07',
    order: soName,
  });
  await byHand.append('items', {
    item: 'R54 Fitting',
    quantity: 3,
    rate: fyo.pesa(10),
    orderItem: line,
  });
  await byHand.sync();
  const inv3 = byHand.name as string;
  const refusedWith = await agentTool('request_batch_approval', {
    idempotencyKey: key('r54-batch'),
    documents: [inv2, inv3].map((name) => ({
      schemaName: 'SalesInvoice',
      name,
    })),
  }).then(
    () => null,
    (e: Error) => e.message
  );
  t.ok(
    refusedWith !== null && /VALIDATION_ERROR/.test(refusedWith),
    `both drafts in one batch: refused at the request (${refusedWith})`
  );
  const po = await agentTool('create_draft_purchase_order', {
    idempotencyKey: key('r54-po'),
    party: 'R54 Order Supplier',
    date: '2026-04-02',
    items: [{ item: 'R54 Fitting', quantity: 4, rate: '6.00', tax: null }],
  });
  const poName = po.name as string;

  // 2. The views, as the pages read them.
  const orderView = (
    await api.view<{ order: import('../src/lib/orders').OrderView }>(
      APPROVER_TOKEN,
      `order/${encodeURIComponent(soName)}`
    )
  ).order;
  const p = orderView.progress.lines[0];
  t.deepEqual(
    [
      orderView.status,
      p.ordered,
      p.billed,
      p.billingDrafts,
      p.toBill,
      p.deliveryTracked,
      p.delivered,
      p.toDeliver,
    ],
    ['confirmed', 5, 2, 4, 3, false, null, 0],
    `${soName}: confirmed; 5 ordered, 2 billed (posted), 4 in drafts, 3 left to bill; a service line has no delivery side (core-dev-2, master 2076b1f9)`
  );

  // A purchase order's goods are received, not delivered: its own words.
  t.deepEqual(
    [
      orderStateKey('partly done', 'purchase'),
      orderStateKey('partly done'),
      orderStateKey('completed', 'purchase'),
      orderStateKey('something new'),
    ],
    [
      'orders.state.purchase.partlyDone',
      'orders.state.partlyDone',
      'orders.state.completed',
      null,
    ],
    'the state in words, by side; an unknown state keeps the server’s word'
  );

  // 3. The list, mounted.
  const rowOf = (page: Awaited<ReturnType<typeof mountApp>>, name: string) =>
    page.where('data-order', name)[0];
  const list = await mountApp('Orders.vue', '/orders');
  const soRow = rowOf(list, soName);
  const words = (k: string | null) => (k ? translate('en', k) : null);
  t.deepEqual(
    [
      Boolean(soRow),
      soRow && textOf(within54(soRow, 'order-state')).trim(),
      soRow &&
        textOf(within54(soRow, 'order-left')).includes(
          translateCount('en', 'orders.left.toBill', 1)
        ),
      soRow && within54(soRow, 'order-link').props.href,
      rowOf(list, poName) ?? null,
    ],
    [
      true,
      words(orderStateKey(orderView.progress.state)),
      true,
      `/orders/${soName}`,
      null,
    ],
    `the list (sales, open): ${soName} with its state in words, 1 line to bill, linked; the draft purchase order not among the open ones`
  );
  list.unmount();
  // A services-only order is to bill, not to deliver (lead r60).
  const toDeliverList = await mountApp('Orders.vue', '/orders?show=toDeliver');
  const toBillList = await mountApp('Orders.vue', '/orders?show=toBill');
  t.deepEqual(
    [
      toDeliverList.where('data-order', soName).length,
      toBillList.where('data-order', soName).length,
      textOf(
        within54(rowOf(toBillList, soName) ?? toBillList.root, 'order-left')
      ).includes(translateCount('en', 'orders.left.toDeliver', 1)),
    ],
    [0, 1, false],
    `${soName} (services only): under To bill, not under To deliver; no line to deliver`
  );
  toDeliverList.unmount();
  toBillList.unmount();
  const pos = await mountApp('Orders.vue', '/orders?side=purchase&show=all');
  const poRow = rowOf(pos, poName);
  const posOpen = await mountApp('Orders.vue', '/orders?side=purchase');
  t.deepEqual(
    [
      poRow && textOf(within54(poRow, 'order-state')).trim(),
      poRow && textOf(within54(poRow, 'order-left')).trim(),
      rowOf(pos, soName) ?? null,
      posOpen.where('data-order', poName).length,
    ],
    [translate('en', 'orders.status.draft'), '—', null, 0],
    'purchase orders, all: the draft one says Draft, nothing left counted; the sales order not there; not among the open ones'
  );
  pos.unmount();
  posOpen.unmount();

  // 4. The order, mounted: its lines' progress, the documents made from
  // it, Print.
  const od = await mountApp('OrderDetail.vue', `/orders/${soName}`, {
    name: soName,
  });
  const cell = (id: string) =>
    od.byTest(id).map((n) => textOf(n).replace(/\s+/g, ' ').trim())[0];
  const dash54 = od.byTest('line-delivered')[0];
  t.deepEqual(
    [
      dash54 && textOf(dash54).trim(),
      dash54?.props['data-tracked'],
      dash54?.children.find((c) => c.tag === 'span')?.props.title,
    ],
    ['—', 'false', translate('en', 'orders.notStock')],
    `${soName}'s service line on the order page: "—" for delivery, titled why (the server's deliveryTracked false, not a stand-in)`
  );
  const docs = od
    .byTest('order-document')
    .map((n) => [
      n.props['data-name'],
      textOf(within54(n, 'order-document-status')).trim(),
    ]);
  t.deepEqual(
    [
      cell('order-status'),
      cell('order-progress-state'),
      cell('line-billed'),
      cell('line-left'),
      od.byTest('print').length,
      od.byTest('order-never-posts').length,
      docs.sort(),
    ],
    [
      translate('en', 'orders.status.confirmed'),
      words(orderStateKey(orderView.progress.state)),
      `2 ${translate('en', 'orders.inDrafts', { quantity: '4' })}`,
      [
        p.toDeliver
          ? translate('en', 'orders.lineLeft.toDeliver', {
              quantity: String(p.toDeliver),
            })
          : '',
        translate('en', 'orders.lineLeft.toBill', { quantity: '3' }),
      ]
        .filter(Boolean)
        .join(' '),
      1,
      1,
      [
        [inv1, translate('en', 'orders.made.posted')],
        [inv2, translate('en', 'orders.made.draft')],
        [inv3, translate('en', 'orders.made.draft')],
      ].sort(),
    ],
    `${soName}: Confirmed, its state; billed 2 with 4 in drafts; 3 left to bill; Print; never posts; the three invoices made from it with their states`
  );
  // Print on the page: the confirmation saved, its page count in words by
  // the plural rules (lead r58: "1 page", not "1 pages").
  const savedFrom54 = downloads.length;
  await od.click('print-send');
  const saved54 = downloads.slice(savedFrom54);
  const note54 = od
    .byTest('print-done')
    .map((n) => textOf(n).replace(/\s+/g, ' ').trim())
    .join('');
  t.deepEqual(
    [
      saved54.length,
      saved54[0] && isPdf(saved54[0][0] as Uint8Array),
      saved54[0]?.[1],
      note54,
    ],
    [
      1,
      true,
      `${soName}.pdf`,
      translateCount('en', 'print.saved', 1, { file: `${soName}.pdf` }),
    ],
    `${soName}: Print saves its PDF, "${note54}"`
  );
  t.deepEqual(
    [
      translateCount('en', 'print.saved', 1, { file: 'a.pdf' }),
      translateCount('en', 'print.saved', 3, { file: 'a.pdf' }),
      [1, 2, 5].map(
        (n) =>
          translateCount('pl', 'print.savedDraft', n, { file: 'a.pdf' }).split(
            ','
          )[0]
      ),
      translateCount('vi', 'print.saved', 2, { file: 'a.pdf' }).split('.')[0],
    ],
    [
      'Saved a.pdf (1 page). Nothing is kept on the server.',
      'Saved a.pdf (3 pages). Nothing is kept on the server.',
      [
        'Zapisano a.pdf (1 strona)',
        'Zapisano a.pdf (2 strony)',
        'Zapisano a.pdf (5 stron)',
      ],
      'Đã lưu a',
    ],
    'the page count by each language’s plural rules'
  );
  od.unmount();
  // r56: an order prints in every status, through the same print route.
  const printed = await Promise.all(
    [
      ['SalesOrder', soName],
      ['PurchaseOrder', poName],
    ].map(async ([schemaName, name]) => {
      const pr = (
        await api.view<{ print: PrintResult }>(
          APPROVER_TOKEN,
          `print/${schemaName}/${encodeURIComponent(name)}`
        )
      ).print;
      return isPdf(pdfBytes(pr.pdfBase64));
    })
  );
  t.deepEqual(
    [
      printed,
      canPrint('SalesOrder', null),
      canPrint('PurchaseOrder', 'cancelled'),
      canPrint('SalesInvoice', 'cancelled'),
      canPrint('JournalEntry', 'posted'),
    ],
    [[true, true], true, true, false, false],
    'Print: the confirmed sales order and the draft purchase order as PDFs; an order prints in any status, a cancelled invoice still not'
  );

  // 5. What it made: the invoice's page links the order; the approval
  // shows it in what was approved.
  // The document view (agent-tools/helpers.ts serializeInvoice) names a
  // quote and a price list but not yet the order: asked of agent-dev via
  // the lead. Until then the page gets the real answer with `order` added.
  const realDoc = await api.view<{ document: Record<string, unknown> }>(
    APPROVER_TOKEN,
    `document/SalesInvoice/${encodeURIComponent(inv1)}`
  );
  const docViewHasOrder = 'order' in realDoc.document;
  const withOrder = {
    ...api,
    view: async (
      tk: string,
      name: string,
      q?: Record<string, string | undefined>
    ) => {
      const out = (await api.view(tk, name, q)) as {
        document?: Record<string, unknown>;
      };
      return name.startsWith('document/SalesInvoice/') && out.document
        ? { ...out, document: { order: soName, ...out.document } }
        : out;
    },
  };
  const docPage = await mountApp(
    'DocumentPage.vue',
    `/doc/SalesInvoice/${inv1}`,
    { schemaName: 'SalesInvoice', name: inv1 },
    {
      'lib/useApi': {
        api: withOrder,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  const orderLink = docPage.byTest('doc-order')[0];
  const approval = await mountApp(
    'ApprovalDetail.vue',
    `/a/${req1.approval.id}`,
    { id: String(req1.approval.id) }
  );
  const approved = textOf(approval.root).replace(/\s+/g, '');
  t.deepEqual(
    [
      orderLink?.props.href,
      orderLink && textOf(orderLink).trim(),
      approved.includes(
        `${translate('en', 'field.order')}:${soName}`.replace(/\s+/g, '')
      ),
    ],
    [`/orders/${soName}`, soName, true],
    `${inv1}: its page links ${soName} (the view's order${
      docViewHasOrder ? '' : ' added: not in the document view yet'
    }); its approval shows the order in the approved content (the stored snapshot)`
  );
  docPage.unmount();
  approval.unmount();

  // 6. The refused request in the activity log: in words, each line's issue.
  const activity = await mountApp('Activity.vue', '/activity');
  const refused = activity
    .byTest('activity-error')
    .find((n) =>
      textOf(n).includes(
        translate('en', 'orders.refusal.ORDER_QUANTITY_REFUSED')
      )
    );
  const issues = refused
    ? within54All(refused, 'activity-error-issues')
        .flatMap((u) => u.children.filter((c) => c.tag === 'li'))
        .map((li) => textOf(li).trim())
    : [];
  t.ok(
    refused !== undefined &&
      textOf(refused).includes('VALIDATION_ERROR') &&
      issues.length === 1 &&
      issues[0].includes(soName) &&
      issues[0].includes(inv3),
    `the activity log: the refused batch request in words, its code, and the line's issue (${issues[0]})`
  );
  activity.unmount();

  // 7. A return on the line (verifier-2 r56 note 1): 1 of the 2 billed is
  // credited and posted. Billed is net; what came back is said apart.
  const cn = await agentTool('create_draft_credit_note', {
    idempotencyKey: key('r54-cn'),
    invoiceType: 'SalesInvoice',
    invoice: inv1,
    date: '2026-04-08',
    lines: [{ item: 'R54 Fitting', quantity: 1 }],
  });
  const reqCn = await agentTool('request_approval', {
    idempotencyKey: key('r54-cn-req'),
    schemaName: 'SalesInvoice',
    name: cn.name,
  });
  await api.decide(APPROVER_TOKEN, String(reqCn.approval.id), {
    decision: 'approve',
    approverId: 'Demo Approver',
    reason: 'checked (synthetic, r54 return)',
  });
  await agentTool('submit_document', {
    idempotencyKey: key('r54-cn-post'),
    schemaName: 'SalesInvoice',
    name: cn.name,
  });
  const after = (
    await api.view<{ order: import('../src/lib/orders').OrderView }>(
      APPROVER_TOKEN,
      `order/${encodeURIComponent(soName)}`
    )
  ).order.progress.lines[0];
  const od2 = await mountApp('OrderDetail.vue', `/orders/${soName}`, {
    name: soName,
  });
  const cell2 = (id: string) =>
    od2.byTest(id).map((n) => textOf(n).replace(/\s+/g, ' ').trim())[0];
  // The service line has no delivery side (master 2076b1f9): what came
  // back is what was credited, one number.
  const returnedWant = '1';
  t.deepEqual(
    [
      after.billed,
      after.billingReturned,
      after.deliveryTracked,
      cell2('line-returned'),
    ],
    [1, 1, false, returnedWant],
    `a credit note of 1: billed 1 net, 1 credited; the line says "${returnedWant}"`
  );
  od2.unmount();

  // 8. A line with no delivery side: the service line above, on the
  // server's view since core-dev-2's 2076b1f9 (lead r60; was a stand-in
  // answer), and returnedOf by case.
  const prog = (o: Partial<import('../src/lib/orders').OrderLineProgress>) =>
    ({
      orderItem: 'x',
      item: 'x',
      ordered: 5,
      delivered: 3,
      deliveryReturned: 0,
      deliveryDrafts: 0,
      billed: 3,
      billingReturned: 0,
      billingDrafts: 0,
      toDeliver: 2,
      toBill: 2,
      ...o,
    } as import('../src/lib/orders').OrderLineProgress);
  t.deepEqual(
    [
      returnedOf(prog({})),
      returnedOf(prog({ deliveryReturned: 2, billingReturned: 2 })),
      returnedOf(prog({ deliveryReturned: 2, billingReturned: 1 })),
      returnedOf(
        prog({
          deliveryTracked: false,
          delivered: null,
          deliveryReturned: null,
          billingReturned: 1,
        })
      ),
    ],
    [null, { same: 2 }, { delivery: 2, billing: 1 }, { same: 1 }],
    'returned: nothing; alike as one number; told apart when they differ; a line with no delivery side as credited'
  );
  // verifier-2 r57 note 1 (lead r61): no delivery side when the server says
  // so, or, from a server without the flag, when delivered is null.
  t.deepEqual(
    [
      deliveryTracked(prog({})),
      deliveryTracked(prog({ deliveryTracked: false })),
      deliveryTracked(prog({ delivered: null })),
      deliveryTracked(prog({ deliveryTracked: true, delivered: 0 })),
    ],
    [true, false, false, true],
    'a delivery side: by the flag, else a null delivered means none'
  );
  t.end();
});

test('ui r111 (#75): a closed or cancelled order’s state in the status’s words; no state or status reaches the page raw', async (t) => {
  // 1. The words (agent r141, ed4b7246: a closed or cancelled order's state
  // is its status). An unknown word, a prototype name among them, has no key.
  t.deepEqual(
    [
      orderStateKey('closed'),
      orderStateKey('closed', 'purchase'),
      orderStateKey('cancelled'),
      orderStateKey('cancelled', 'purchase'),
      orderStateKey('something new'),
      orderStateKey('constructor'),
      orderStateKey('toString', 'purchase'),
    ],
    [
      'orders.status.closed',
      'orders.status.closed',
      'orders.status.cancelled',
      'orders.status.cancelled',
      null,
      null,
      null,
    ],
    'closed and cancelled: the status’s words on both sides; an unknown state, even a prototype name, has none'
  );
  const shownCases: [string, string, string][] = [
    ['SalesOrder', 'confirmed', 'partly done'],
    ['PurchaseOrder', 'confirmed', 'partly done'],
    ['SalesOrder', 'closed', 'closed'],
    ['PurchaseOrder', 'cancelled', 'cancelled'],
    ['SalesOrder', 'confirmed', 'something new'],
    ['SalesOrder', 'archived', 'archived'],
  ];
  const shownKeys = shownCases.map(([schemaName, status, state]) =>
    orderShownKey({ schemaName, status, state })
  );
  t.deepEqual(
    shownKeys,
    [
      'orders.state.partlyDone',
      'orders.state.purchase.partlyDone',
      'orders.status.closed',
      'orders.status.cancelled',
      'orders.status.confirmed',
      null,
    ],
    'shown: the state while confirmed, else the status; a state with no words falls back to the status’s; a status with none gives nothing'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      shownKeys.filter((k) => k && !(k in TABLES[lang])),
      [],
      `${lang}: each in words`
    );

  // 2. The pages, mounted on the suite's server, its answers rewritten to
  // a closed order, a cancelled one, and words the page has no key for.
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const realView = api.view;
  const all = (
    await realView<{ orders: import('../src/lib/orders').OrdersView }>(
      APPROVER_TOKEN,
      'orders',
      { side: 'sales', filter: 'all', limit: '500' }
    )
  ).orders.orders;
  t.ok(all.length >= 1, `the suite has a sales order (${all[0]?.name})`);
  const as111: [string, string][] = [
    ['closed', 'closed'],
    ['cancelled', 'cancelled'],
    ['confirmed', 'something new'],
    ['archived', 'archived'],
  ];
  // The list: the suite's order four times over, as each case (names of
  // its own); the order page: the suite's order, as each case in turn.
  const names = as111.map((_, i) => `${all[0].name}-R111-${i + 1}`);
  let detail: [string, string] | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (api as any).view = async (token: string, route: string, params?: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = await realView(token, route, params);
    if (route === 'orders')
      r.orders.orders.push(
        ...as111.map(([status, state], i) => ({
          ...all[0],
          name: names[i],
          status,
          state,
        }))
      );
    if (route.startsWith('order/') && detail)
      [r.order.status, r.order.progress.state] = detail;
    return r;
  };
  try {
    const list = await mountApp('Orders.vue', '/orders?show=all');
    await until(() => list.where('data-order', names[3]).length > 0);
    const rowOf = (n: string) => list.where('data-order', n)[0];
    const stateIn = (n: string) =>
      allNodes(rowOf(n)).find((x) => x.props['data-test'] === 'order-state');
    const cellOf = (n: string) =>
      allNodes(rowOf(n)).find(
        (x) =>
          x.tag === 'td' &&
          x.props['data-label'] === translate('en', 'orders.col.state')
      );
    t.deepEqual(
      [
        ...names.map((n) => {
          const b = stateIn(n);
          return b ? textOf(b).trim() : null;
        }),
        String(cellOf(names[3])?.props.class ?? '').includes('cell-none'),
        /something new|archived/.test(textOf(list.root)),
      ],
      [
        translate('en', 'orders.status.closed'),
        translate('en', 'orders.status.cancelled'),
        translate('en', 'orders.status.confirmed'),
        null,
        true,
        false,
      ],
      'the list: Closed, Cancelled; a confirmed order’s unknown state says Confirmed; an unknown status leaves the cell empty (cell-none); no raw word on the page'
    );
    list.unmount();
    const detailOf = async (d: [string, string]) => {
      detail = d;
      const od = await mountApp('OrderDetail.vue', `/orders/${all[0].name}`, {
        name: all[0].name,
      });
      await until(() => od.byTest('order-lines').length > 0);
      const shown = od.byTest('order-lines').length > 0;
      const out = [
        shown,
        od.byTest('order-status').map((n) => textOf(n).trim()),
        od.byTest('order-progress-state').map((n) => textOf(n).trim()),
        /something new|archived/.test(textOf(od.root)),
      ];
      od.unmount();
      return out;
    };
    t.deepEqual(
      [
        await detailOf(['closed', 'closed']),
        await detailOf(['cancelled', 'cancelled']),
        await detailOf(['confirmed', 'something new']),
        await detailOf(['archived', 'archived']),
      ],
      [
        [true, [translate('en', 'orders.status.closed')], [], false],
        [true, [translate('en', 'orders.status.cancelled')], [], false],
        [true, [translate('en', 'orders.status.confirmed')], [], false],
        [true, [], [], false],
      ],
      'the order: Closed, Cancelled (no state badge); a confirmed order’s unknown state shows no state badge; an unknown status no status badge; no raw word on the page'
    );
  } finally {
    api.view = realView;
  }
  t.end();
});

test('ui #58 (#21): the till pages, mounted on the suite’s server: owner-run said on each; "Not recorded" blocks until Try again', async (t) => {
  // #58: each till page, mounted against the suite's server (was: its
  // template read as text), says the till is owner-run. No browser here:
  // the till's keys listen on `window`, a quiet stub, put back after.
  const g25 = globalThis as unknown as { window?: unknown };
  const hadWindow25 = 'window' in g25;
  if (!hadWindow25)
    g25.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  const sessions25 = (
    await api.view<{ sessions: { name: string }[] }>(
      APPROVER_TOKEN,
      'till-sessions',
      {}
    )
  ).sessions;
  const ownerRun: [string, number][] = [];
  for (const [page, at, props] of [
    ['Till.vue', '/till', {}],
    ['TillClose.vue', '/till/close', {}],
    ['TillSessions.vue', '/till/sessions', {}],
    [
      'TillSession.vue',
      `/till/sessions/${sessions25[0]?.name}`,
      { name: sessions25[0]?.name },
    ],
  ] as const) {
    const m = await mountApp(page, at, props);
    ownerRun.push([page, m.byTest('till-owner-run').length]);
    m.unmount();
  }
  t.deepEqual(
    ownerRun,
    [
      ['Till.vue', 1],
      ['TillClose.vue', 1],
      ['TillSessions.vue', 1],
      ['TillSession.vue', 1],
    ],
    `every till page says the till is owner-run (the session page: ${sessions25[0]?.name})`
  );
  // Not recorded, mounted (#58; was: the component and the pages read as
  // text): the till's opening sent and no answer. The block is an explicit
  // alertdialog (Esc and a click outside leave it), its only button Try
  // again, which resends the same request under its key.
  const tills25 = (
    await api.view<{ tills: Record<string, unknown>[] }>(
      APPROVER_TOKEN,
      'tills'
    )
  ).tills;
  const opens25: Record<string, unknown>[] = [];
  const noAnswer = {
    ...api,
    view: async (
      tk: string,
      name: string,
      q?: Record<string, string | undefined>
    ) =>
      name === 'tills'
        ? {
            tills: tills25.map((x) => ({
              ...x,
              openSession: null,
              waitingSession: null,
            })),
          }
        : api.view(tk, name, q),
    till: {
      ...api.till,
      open: async (_tk: string, body: Record<string, unknown>) => {
        opens25.push(body);
        throw new ApiError(0, 'NETWORK', 'no answer (test)');
      },
    },
  };
  const tp25 = await mountApp(
    'Till.vue',
    '/till',
    {},
    {
      'lib/useApi': {
        api: noAnswer,
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    const form25 = tp25.byTest('till-open')[0];
    // Not awaited: the opening waits, blocked, until Try again answers.
    void (form25?.props.onSubmit as (e: unknown) => unknown)?.({
      preventDefault() {},
    });
    await settle();
    const box25 = tp25.byTest('till-not-recorded')[0];
    const buttons25 = box25
      ? allNodes(box25).filter((n) => n.tag === 'button')
      : [];
    const onKey25 = box25?.props.onKeydown as
      | ((e: unknown) => unknown)
      | undefined;
    onKey25?.({ key: 'Escape', preventDefault() {} });
    await settle();
    const stays25 = tp25.byTest('till-not-recorded').length;
    void (
      tp25.byTest('till-retry')[0]?.props.onClick as (e: unknown) => unknown
    )?.({});
    await settle();
    t.deepEqual(
      [
        box25?.props.role,
        box25?.props['data-dismissal'],
        buttons25.map((n) => n.props['data-test']),
        stays25,
        opens25.length,
        opens25.length === 2 &&
          opens25[0].idempotencyKey === opens25[1].idempotencyKey,
      ],
      ['alertdialog', 'explicit', ['till-retry'], 1, 2, true],
      'the till’s opening with no answer: "Not recorded", an explicit alertdialog that Esc leaves; its only button, Try again, resends the same request under its key'
    );
  } finally {
    tp25.unmount();
  }
  // r29's refusals in the till's words, on the till and closing pages
  // (#58; was: their handleError read as text): a till code refused
  // (SESSION_NOT_OPEN) says the till's words and the code, not the page's
  // usual "CODE: message"; another refusal keeps the usual text.
  const refusing = (code: string) => ({
    ...api,
    view: async (
      tk: string,
      name: string,
      q?: Record<string, string | undefined>
    ) =>
      name === 'tills' || name.startsWith('till-sessions/')
        ? Promise.reject(new ApiError(409, code, 'refused (test)'))
        : api.view(tk, name, q),
  });
  const usual = (e: unknown) =>
    e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
  const said: string[][] = [];
  for (const code of ['SESSION_NOT_OPEN', 'SOMETHING_ELSE'])
    for (const [page, at] of [
      ['Till.vue', '/till'],
      ['TillClose.vue', `/till/close?session=${sessions25[0]?.name}`],
    ] as const) {
      const m = await mountApp(
        page,
        at,
        {},
        {
          'lib/useApi': {
            api: refusing(code),
            token: () => APPROVER_TOKEN,
            handleError: usual,
          },
        }
      );
      const text = textOf(m.root).replace(/\s+/g, ' ');
      said.push([
        page,
        code,
        String(
          text.includes(
            code === 'SESSION_NOT_OPEN'
              ? `${translate(
                  'en',
                  'till.refusal.SESSION_NOT_OPEN'
                )} (SESSION_NOT_OPEN)`
              : 'SOMETHING_ELSE: refused (test)'
          )
        ),
        String(text.includes(`${code}: refused (test)`)),
      ]);
      m.unmount();
    }
  t.deepEqual(
    said,
    [
      ['Till.vue', 'SESSION_NOT_OPEN', 'true', 'false'],
      ['TillClose.vue', 'SESSION_NOT_OPEN', 'true', 'false'],
      ['Till.vue', 'SOMETHING_ELSE', 'true', 'true'],
      ['TillClose.vue', 'SOMETHING_ELSE', 'true', 'true'],
    ],
    'the till and closing pages: a till refusal in the till’s words with its code; another as the page usually says it'
  );
  // A session opened for the rest, on the suite's till.
  const tl = await import('../src/lib/till');
  const till58 = (
    await api.view<{ tills: import('../src/lib/till').Till[] }>(
      APPROVER_TOKEN,
      'tills'
    )
  ).tills[0];
  const open58 = (
    await api.till.open(APPROVER_TOKEN, {
      idempotencyKey: tl.tillKey('open'),
      openedBy: 'R58 Cashier',
      // One of the smallest coin: closing counted at zero is then short,
      // so the session has a batch to approve.
      openingCount: tl.countBody(till58.denominations, {
        [till58.denominations[till58.denominations.length - 1]]: '1',
      }),
    })
  ).session.name;
  const until58 = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const fire58 = (
    n: import('./sfc').TestNode | undefined,
    key: string,
    e: unknown
  ) => {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') (f as (x: unknown) => unknown)(e);
  };
  // A scanner types the next code before this one is found (r25 probe;
  // #58: on the mounted till page, was its source read as text): Enter
  // empties the field at once; what is typed during the lookup stays.
  const tp58 = await mountApp('Till.vue', '/till');
  try {
    const scan58 = () => tp58.where('id', 'till-scan')[0];
    await until58(() => Boolean(scan58()));
    fire58(scan58(), 'onInput', { target: { value: 'R33 Tea' } });
    await settle(1);
    fire58(scan58(), 'onKeydown', { key: 'Enter', preventDefault() {} });
    await settle(1);
    const atEnter = scan58()?.props.value;
    fire58(scan58(), 'onInput', { target: { value: 'R44' } });
    await until58(() => tp58.byTest('till-cart-line').length > 0);
    await settle();
    t.deepEqual(
      [atEnter, tp58.byTest('till-cart-line').length, scan58()?.props.value],
      ['', 1, 'R44'],
      'the scan field is emptied at Enter, before the lookup; the found code leaves the next code typed alone'
    );
  } finally {
    tp58.unmount();
  }
  // The closing page, mounted, closes and opens the batch's approval page;
  // it never decides or posts (was: its source read as text). Counted at
  // zero (short of the coin it opened with): checked, confirmed, closed.
  const used58: string[] = [];
  const recordAll = <T extends object>(o: T, at: string): T =>
    new Proxy(o, {
      get(target, prop: string) {
        const v = (target as Record<string, unknown>)[prop];
        if (prop === 'till' && v && typeof v === 'object')
          return recordAll(v as object, 'till.');
        return typeof v === 'function'
          ? (...a: unknown[]) => {
              used58.push(`${at}${prop}`);
              return (v as (...x: unknown[]) => unknown).apply(target, a);
            }
          : v;
      },
    });
  const cp58 = await mountApp(
    'TillClose.vue',
    `/till/close?session=${open58}`,
    {},
    {
      'lib/useApi': {
        api: recordAll(api, ''),
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    await until58(() => cp58.byTest('till-close-form').length > 0);
    void (
      cp58.byTest('till-close-form')[0]?.props.onSubmit as (
        e: unknown
      ) => unknown
    )?.({ preventDefault() {} });
    await until58(() => cp58.byTest('till-close-send').length > 0);
    await cp58.click('till-close-send');
    void (
      cp58.byTest('till-close-confirm-send')[0]?.props.onClick as (
        e: unknown
      ) => unknown
    )?.({});
    await until58(() => cp58.route().name === 'detail');
    const to58 = cp58.route();
    t.deepEqual(
      [
        to58.name,
        /^APB-/.test(String(to58.params.id)),
        used58.includes('till.closePreview'),
        used58.includes('till.close'),
        used58.filter((u) => /decide|postBatch|submit/i.test(u)),
      ],
      ['detail', true, true, true, []],
      `the closing page: checked, then closed; it opens the approval (${String(
        to58.params.id
      )}), and never decides or posts (${[...new Set(used58)].join(', ')})`
    );
  } finally {
    cp58.unmount();
  }
  // The routes and the nav's Till group (was: router.ts and NavBar read).
  const nav58 = await mountPage(
    path.join(root, 'ui/src/components/NavBar.vue'),
    { route: '/till/sessions' }
  );
  const group58 = allNodes(nav58.root).find(
    (n) => n.props['data-nav'] === 'nav.till'
  );
  const sub58 = nav58
    .byTest('subnav')
    .flatMap((n) => allNodes(n))
    .filter((n) => n.tag === 'a')
    .map((n) => n.props.href);
  t.deepEqual(
    [
      group58?.props.href,
      sub58,
      [
        '/till',
        '/till/close',
        '/till/sessions',
        `/till/sessions/${open58}`,
      ].map((r) => String(nav58.router.resolve(r).name)),
    ],
    [
      '/till',
      // #65 P3 (r80): Cashiers, the approver's (signed in as approver here).
      ['/till', '/till/close', '/till/sessions', '/till/cashiers'],
      ['till', 'till-close', 'till-sessions', 'till-session'],
    ],
    'the Till group in the nav, its pages under it; each till route'
  );
  nav58.unmount();
  if (!hadWindow25) delete g25.window;
  t.end();
});

test('ui (r73): browser storage only through window.*, never the bare names', (t) => {
  // verifier-2's r65 note 1: the tests record window.sessionStorage and
  // window.localStorage (and now the bare globals); the code itself names
  // them through window, so no write goes by a name a test doesn't watch.
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(vue|ts)$/.test(e.name)) files.push(f);
    }
  };
  walk(path.join(root, 'ui', 'src'));
  const bare = files.flatMap((f) =>
    fs
      .readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .split('\n')
      .filter((line) => !/^\s*\/\//.test(line))
      .filter((line) =>
        /(^|[^.\w$'"])(sessionStorage|localStorage)\b/.test(line)
      )
      .map((line) => `${path.relative(root, f)}: ${line.trim()}`)
  );
  t.deepEqual(bare, [], 'no bare sessionStorage or localStorage in ui/src');
  t.end();
});

test('ui r63 (#46): the company you are in, and New company for the owner, on the suite’s server', async (t) => {
  const ses = await import('../src/lib/session');
  // No browser here: storage that records what is written, so the new
  // company's tokens can be looked for in it; put back at the end.
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const written: string[] = [];
  const store = () => ({
    getItem: () => null,
    setItem: (k: string, v: string) => written.push(`${k}=${v}`),
    removeItem: () => undefined,
  });
  // r73 (verifier-2's r65 note 1): the same recording stores as the bare
  // globals too: a page writing \`sessionStorage\` without \`window.\` is
  // seen (in a browser both are the same object).
  const stores = { sessionStorage: store(), localStorage: store() };
  const gs = globalThis as unknown as Record<string, unknown>;
  const storesBefore = {
    sessionStorage: gs.sessionStorage,
    localStorage: gs.localStorage,
  };
  Object.assign(gs, stores);
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      ...stores,
    };
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  // An input fires input; a select (#64: New company's country) change.
  const fire = (n: import('./sfc').TestNode | undefined, e: unknown) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function') (f as (x: unknown) => unknown)(e);
  };
  const flat = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const shellName = async () => {
    const app = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/',
      mocks: {
        'lib/useApi': {
          api,
          token: () => ses.session.token ?? '',
          handleError: String,
        },
        'lib/build': {
          checkBuild: async () => undefined,
          build: { newer: false },
        },
      },
    });
    await until(() => app.byTest('company').length > 0);
    const name = flat(app.byTest('company')[0]);
    // #23's picker (#58; was: App.vue read as text): each language's
    // option, by its code and in its own name, with lang set.
    picker = allNodes(app.byTest('lang')[0] ?? app.root)
      .filter((n) => n.tag === 'option')
      .map((n) => [n.props.value, n.props.lang, flat(n)]);
    app.unmount();
    return name;
  };
  let picker: unknown[] = [];
  try {
    // 1. Main, the owner: the shell names its company (GET /api/session).
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const mainName = await shellName();
    t.ok(
      mainName.includes(newCompany.companyName),
      `the shell names the company the token is for: "${mainName}"`
    );
    t.deepEqual(
      picker,
      LANGUAGES.map((l) => [l.code, l.code, l.name]),
      '#23: the picker lists LANGUAGES by their own names, with lang set'
    );

    // 2. New company, on the owner's page: the id follows the name; the two
    // tokens shown once; nothing written to storage; gone when left.
    const page = await mountApp('Companies.vue', '/companies');
    await until(() => page.byTest('companies-new').length > 0);
    const byId = (id: string) => page.where('id', id)[0];
    fire(byId('companies-name'), {
      target: { value: 'R63 Second Co (sample)' },
    });
    fire(byId('companies-country'), { target: { value: 'Vietnam' } });
    await settle();
    const suggested = byId('companies-id')?.props.value;
    const writtenBefore = written.length;
    void (
      page.byTest('companies-new')[0]?.props.onSubmit as (e: unknown) => unknown
    )?.({ preventDefault() {} });
    await until(() => page.byTest('companies-made').length > 0);
    // The list refreshes after the tokens show: wait for the new row (up to
    // 10 s) rather than reading it at once; it was flaky under load.
    for (
      let i = 0;
      i < 333 &&
      !page
        .byTest('companies-row')
        .some((n) => n.props['data-company'] === 'r63-second-co-sample');
      i++
    )
      await new Promise((r) => setTimeout(r, 30));
    const appTok = String(
      page.byTest('companies-approverToken')[0]?.props.value ?? ''
    );
    const agentTok = String(
      page.byTest('companies-agentToken')[0]?.props.value ?? ''
    );
    // The list reloads after the keys are shown (#83 P3: a longer row):
    // wait for it rather than race it.
    await until(() =>
      page
        .byTest('companies-row')
        .some((n) => n.props['data-company'] === 'r63-second-co-sample')
    );
    const rows = page
      .byTest('companies-row')
      .map((n) => n.props['data-company']);
    t.deepEqual(
      [
        suggested,
        appTok.length >= 32 && agentTok.length >= 32 && appTok !== agentTok,
        rows.includes('r63-second-co-sample'),
        written
          .slice(writtenBefore)
          .filter((w) => w.includes(appTok) || w.includes(agentTok)).length,
        String(page.route().fullPath).includes(appTok),
        flat(page.byTest('companies-made')[0]).includes(
          translate('en', 'companies.notAgain')
        ),
      ],
      ['r63-second-co-sample', true, true, 0, false, true],
      'New company: the id from the name; two tokens shown once with the claim page’s words; listed; neither written to browser storage nor in the URL'
    );
    await page.click('companies-saved');
    const afterSaved = page.byTest('companies-approverToken').length;
    page.unmount();
    const again = await mountApp('Companies.vue', '/companies');
    await until(() => again.byTest('companies-row').length > 0);
    t.deepEqual(
      [
        afterSaved,
        again.byTest('companies-made').length,
        textOf(again.root).includes(appTok),
      ],
      [0, 0, false],
      'the tokens are gone once saved, and on coming back to the page'
    );
    again.unmount();
    // verifier-2 r59 note 1: left WITHOUT "I saved both". A second company,
    // then away and back: neither of its tokens is on the page (they live
    // in the page's memory only, not in a store that outlives it).
    const page2 = await mountApp('Companies.vue', '/companies');
    await until(() => page2.byTest('companies-new').length > 0);
    fire(page2.where('id', 'companies-name')[0], {
      target: { value: 'R63 Left Co (sample)' },
    });
    fire(page2.where('id', 'companies-country')[0], {
      target: { value: 'Vietnam' },
    });
    await settle();
    void (
      page2.byTest('companies-new')[0]?.props.onSubmit as (
        e: unknown
      ) => unknown
    )?.({ preventDefault() {} });
    await until(() => page2.byTest('companies-made').length > 0);
    const leftTok = String(
      page2.byTest('companies-approverToken')[0]?.props.value ?? ''
    );
    const leftAgent = String(
      page2.byTest('companies-agentToken')[0]?.props.value ?? ''
    );
    page2.unmount();
    const back2 = await mountApp('Companies.vue', '/companies');
    await until(() => back2.byTest('companies-row').length > 0);
    const backText = textOf(back2.root);
    t.deepEqual(
      [
        leftTok.length >= 32,
        back2.byTest('companies-made').length,
        backText.includes(leftTok),
        backText.includes(leftAgent),
        back2.where('data-company', 'r63-left-co-sample').length,
      ],
      [true, 0, false, false, 1],
      'left without “I saved both”, then back: the company is listed, neither token is there'
    );
    back2.unmount();

    // 3. Switching is signing in with the other company's approver token:
    // its name, never the first one's; no New company; said plainly.
    ses.signIn(appTok, 'Demo Owner');
    const otherName = await shellName();
    const notOwner = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      {
        'lib/useApi': {
          api,
          token: () => appTok,
          handleError: String,
        },
      }
    );
    await until(() => notOwner.byTest('companies-not-owner').length > 0);
    t.deepEqual(
      [
        otherName.includes('R63 Second Co (sample)'),
        otherName.includes(newCompany.companyName),
        notOwner.byTest('companies-new').length,
        flat(notOwner.byTest('companies-not-owner')[0]),
      ],
      [true, false, 0, translate('en', 'companies.notOwner')],
      `signed in with the new company's approver token: the shell names it ("${otherName}"), not main's; no New company, said plainly`
    );
    notOwner.unmount();
    // Even if a page thought it the owner, the server says no, in words.
    const forced = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            companies: async (tk: string) => ({
              ...(await api.companies(tk)),
              owner: true,
            }),
          },
          token: () => appTok,
          handleError: String,
        },
      }
    );
    await until(() => forced.byTest('companies-new').length > 0);
    fire(forced.where('id', 'companies-name')[0], {
      target: { value: 'R63 Third Co (sample)' },
    });
    fire(forced.where('id', 'companies-country')[0], {
      target: { value: 'Vietnam' },
    });
    await settle();
    void (
      forced.byTest('companies-new')[0]?.props.onSubmit as (
        e: unknown
      ) => unknown
    )?.({ preventDefault() {} });
    await until(() => forced.byTest('companies-new-error').length > 0);
    // #83 P3 (Product/UX r121 e): words only on the page; the code is the
    // alert's data-code.
    t.deepEqual(
      [
        flat(forced.byTest('companies-new-error')[0]),
        forced.byTest('companies-new-error')[0]?.props['data-code'],
      ],
      [translate('en', 'companies.refused.ownerOnly'), 'owner_only'],
      'a non-owner’s New company: refused (403 owner_only), in plain words, no "(code)"; the code is data-code'
    );
    forced.unmount();

    // 4. A folder that didn't open: its reason in words.
    const broken = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            companies: async (tk: string) => ({
              ...(await api.companies(tk)),
              broken: [
                { id: 'b-one', reason: 'incomplete' },
                { id: 'b-two', reason: 'company_limit' },
                { id: 'b-three', reason: 'open_failed' },
              ],
            }),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    await until(() => broken.byTest('companies-broken-row').length > 0);
    t.deepEqual(
      broken.byTest('companies-broken-row').map((n) => flat(n)),
      [
        `b-one: ${translate('en', 'companies.broken.incomplete')}`,
        `b-two: ${translate('en', 'companies.broken.company_limit')}`,
        `b-three: ${translate('en', 'companies.broken.open_failed')}`,
      ],
      'the folders that didn’t open, each with its reason in words'
    );
    broken.unmount();

    // 5. Back to main: main's name, nothing kept from the other company.
    const backName = await shellName();
    t.deepEqual(
      [
        backName.includes(newCompany.companyName),
        backName.includes('R63 Second'),
      ],
      [true, false],
      `signed in to main again: "${backName}"`
    );
  } finally {
    ses.signOut();
    if (!hadWindow) delete g.window;
    for (const [k, v] of Object.entries(storesBefore))
      if (v === undefined) delete gs[k];
      else gs[k] = v;
  }
  t.end();
});

test('#83 P3 (lead r108; Product/UX S2-1, S3-4, S4-7, S4-8; lead r106): Companies shows each company’s workspace and since when, flags a workspace refusal, replaces, unlinks and links (reason, recorded), says where the new key goes, and lands on ?company=', async (t) => {
  const ses = await import('../src/lib/session');
  const co = await import('../src/lib/companies');
  const { when } = await import('../src/lib/format');
  type N83 = import('./sfc').TestNode;
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const flat = (n: N83 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const fire = (n: N83 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const press = async (n: N83 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const AT_A = '2026-12-05T03:04:00.000Z';
  const AT_B = '2026-12-04T02:00:00.000Z';
  const REFUSED_AT = '2026-12-06T08:30:00.000Z';
  const KEY = 'p3-synthetic-new-agent-key-0123456789abcdef0123456789abcdef';
  const companiesOf = (
    n: number
  ): import('../src/lib/companies').CompaniesView => ({
    owner: true,
    companies: [
      {
        id: 'main',
        name: 'Synth Main (sample)',
        currency: 'VND',
        country: 'Vietnam',
        workspace: null,
        workspaceRefusal: null,
      },
      {
        id: 'synth-a',
        name: 'Synth A (sample)',
        currency: 'VND',
        country: 'Vietnam',
        workspace: {
          workspaceSlug: 'synth-ws-a',
          boundAt: AT_A,
          boundBy: 'first_call',
        },
        workspaceRefusal: {
          reason: 'workspace_mismatch' as const,
          count: 3,
          lastAt: REFUSED_AT,
        },
      },
      {
        id: 'synth-b',
        name: 'Synth B (sample)',
        currency: 'VND',
        country: 'Vietnam',
        workspace: {
          workspaceSlug: 'synth-ws-b',
          boundAt: AT_B,
          boundBy: 'owner',
        },
        workspaceRefusal: null,
      },
    ].slice(0, n),
    broken: [],
    archived: [],
    countries: [],
  });
  const sent: [string, string, Record<string, unknown>][] = [];
  let answer: (name: string) => Promise<unknown> = async () => ({});
  const owner = (name: string) =>
    (async (_tk: string, id: string, body: Record<string, unknown>) => {
      sent.push([name, id, body]);
      return answer(name);
    }) as never;
  let listed = 3;
  const mocks = {
    'lib/useApi': {
      api: {
        ...api,
        companies: async () => companiesOf(listed),
        replaceAgentKey: owner('replaceAgentKey'),
        linkWorkspace: owner('linkWorkspace'),
        unlinkWorkspace: owner('unlinkWorkspace'),
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const rowOf = (m: Awaited<ReturnType<typeof mountApp>>, id: string) =>
    m.byTest('companies-row').find((n) => n.props['data-company'] === id);
  const inRow = (n: N83 | undefined, id: string) =>
    (n ? allNodes(n) : []).filter((x) => x.props['data-test'] === id);
  try {
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const page = await mountApp('Companies.vue', '/companies', {}, mocks);
    await until(() => page.byTest('companies-row').length === 3);

    // 1. Each company's workspace, since when, by whom; or none yet.
    t.deepEqual(
      ['main', 'synth-a', 'synth-b'].map((id) => {
        const r = rowOf(page, id);
        return [
          id,
          inRow(r, 'companies-workspace-slug').map(flat),
          inRow(r, 'companies-workspace-since').map(flat),
          inRow(r, 'companies-workspace-none').map(flat),
        ];
      }),
      [
        ['main', [], [], [ses.t('companies.workspace.none')]],
        [
          'synth-a',
          ['synth-ws-a'],
          [ses.t('companies.workspace.sinceFirstCall', { at: when(AT_A) })],
          [],
        ],
        [
          'synth-b',
          ['synth-ws-b'],
          [ses.t('companies.workspace.sinceOwner', { at: when(AT_B) })],
          [],
        ],
      ],
      'each company’s workspace and since when (its agent’s first call, or you); none yet: the first workspace its agent calls from keeps it'
    );

    // 2. lead r106: a workspace refusal flagged on the owner's row, in words.
    const flags = page.byTest('companies-workspace-refused');
    t.deepEqual(
      flags.map((n) => [
        n.props['data-reason'],
        flat(n),
        rowOf(page, 'synth-a') &&
          inRow(rowOf(page, 'synth-a'), 'companies-workspace-refused').length,
      ]),
      [
        [
          'workspace_mismatch',
          `${ses.t('companies.workspace.refused.workspace_mismatch', {
            at: when(REFUSED_AT),
          })} ${ses.tn('companies.workspace.refusedCount', 3)}`,
          1,
        ],
      ],
      'a company whose agent key is refused for its workspace is flagged on its row (words, the count), only that row'
    );
    t.deepEqual(
      co.workspaceRefusalKey('workspace_has_company') ===
        'companies.workspace.refused.workspace_has_company' &&
        co.workspaceRefusalKey('anything else') ===
          'companies.workspace.refused.workspace_required',
      true,
      'each of the three reasons has its words (an unknown one reads as none named)'
    );

    // 3. The owner's actions per row: Replace on every company; Unlink when
    // linked, Link when not.
    t.deepEqual(
      ['main', 'synth-a', 'synth-b'].map((id) =>
        ['companies-replace-key', 'companies-unlink', 'companies-link'].map(
          (b) => inRow(rowOf(page, id), b).length
        )
      ),
      [
        [1, 0, 1],
        [1, 1, 0],
        [1, 1, 0],
      ],
      'Replace agent key on every row; Unlink when linked, Link when not'
    );
    t.deepEqual(
      [
        page.byTest('companies-workspace-how').map(flat),
        page.byTest('companies-workspace-one').length,
      ],
      [[ses.t('companies.workspace.how')], 0],
      'how a company gets its workspace, said once; the one-company line only with one company'
    );

    // 3b. lead r110 (Product/UX S2, S3-2): every dialog the rows open, read
    // as rendered and held to the real English words: the mocked pin passed
    // while Unlink's heading read "from {slug}".
    const dialogs: string[][] = [];
    for (const id of ['main', 'synth-a', 'synth-b'])
      for (const b of [
        'companies-rename',
        'companies-agent-key',
        'companies-replace-key',
        'companies-unlink',
        'companies-link',
        'companies-reveal',
        'companies-archive',
      ]) {
        const btn = inRow(rowOf(page, id), b)[0];
        if (!btn) continue;
        await press(btn);
        await until(() => page.byTest('companies-act-cancel').length > 0);
        dialogs.push([
          id,
          b,
          flat(
            mountedNodes().find((n) => n.props.id === 'companies-act-title')
          ),
          flat(page.byTest('companies-act-what')[0]),
          flat(page.byTest('companies-act-then')[0]),
        ]);
        await press(page.byTest('companies-act-cancel')[0]);
        await until(() => page.byTest('companies-act-cancel').length === 0);
      }
    const heading = (id: string, b: string) =>
      dialogs.find((d) => d[0] === id && d[1] === b)?.[2];
    const what = (id: string, b: string) =>
      dialogs.find((d) => d[0] === id && d[1] === b)?.[3] ?? '';
    t.deepEqual(
      [
        dialogs.length,
        dialogs.filter((d) => d.slice(2).some((x) => /[{}]/.test(x))),
        heading('synth-a', 'companies-unlink'),
        heading('synth-b', 'companies-unlink'),
        heading('synth-a', 'companies-replace-key'),
        heading('main', 'companies-link'),
      ],
      [
        16,
        [],
        'Unlink Synth A (sample) from synth-ws-a',
        'Unlink Synth B (sample) from synth-ws-b',
        'Replace Synth A (sample)’s agent key',
        'Link Synth Main (sample) to a workspace',
      ],
      'every dialog the rows open (16 here): no heading, what or then keeps a "{" or "}"; Unlink’s heading names the workspace (Product/UX S2), held to the English words'
    );
    t.deepEqual(
      [
        what('main', 'companies-replace-key').includes(
          'It isn’t linked to a workspace yet.'
        ),
        what('main', 'companies-replace-key').includes(
          'Its workspace link stays.'
        ),
        what('synth-a', 'companies-replace-key').includes(
          'Its workspace link stays.'
        ),
        what('main', 'companies-link').includes(
          'from this workspace only, even before its agent’s first call from it.'
        ),
      ],
      [true, false, true, true],
      'Replace on a company not linked yet says so, not that its link stays (S3-2); Link: even before its agent’s first call (S4-1)'
    );

    // 4. Replace: what it does and where the new key goes (S3-4), a reason
    // required, then the key shown once with the secret's item and field.
    await press(inRow(rowOf(page, 'synth-a'), 'companies-replace-key')[0]);
    await until(() => page.byTest('companies-act-what').length > 0);
    const replaceWords = [
      flat(page.byTest('companies-act-what')[0]),
      flat(page.byTest('companies-act-then')[0]),
    ];
    await press(page.byTest('companies-act-send')[0]);
    const noReason = sent.length;
    fire(page.byTest('companies-act-reason')[0], 'P3: the key was in a chat');
    answer = async () => ({ id: 'synth-a', agentToken: KEY });
    await press(page.byTest('companies-act-send')[0]);
    await until(() => page.byTest('companies-revealed-token').length > 0);
    t.deepEqual(
      [
        replaceWords,
        noReason,
        sent[0],
        page.byTest('companies-revealed-token')[0]?.props.value,
        flat(page.byTest('companies-revealed-secret')[0]),
      ],
      [
        [
          ses.t('companies.act.what.replaceKey', {
            name: 'Synth A (sample)',
            slug: 'synth-ws-a',
          }),
          ses.t('companies.act.then.replaceKey', {
            name: 'Synth A (sample)',
            slug: 'synth-ws-a',
          }),
        ],
        0,
        [
          'replaceAgentKey',
          'synth-a',
          {
            approverId: 'Demo Owner',
            approverKind: 'human',
            reason: 'P3: the key was in a chat',
          },
        ],
        KEY,
        ses.t('companies.replaced.putIn', {
          slug: 'synth-ws-a',
          item: 'pacioli-agent-synth-a',
        }),
      ],
      'Replace: what it does and where the new key goes (S3-4); nothing sent without a reason; then the new key, shown once, with the Login item and field to put it in (S4-9)'
    );
    await press(page.byTest('companies-revealed-saved')[0]);

    // 5. Link: the slug (where to find it, S4-7), checked as the server
    // checks it, sent small.
    await press(inRow(rowOf(page, 'main'), 'companies-link')[0]);
    await until(() => page.byTest('companies-act-slug').length > 0);
    fire(page.byTest('companies-act-reason')[0], 'P3: link ahead');
    const slugErr = async (v: string) => {
      fire(page.byTest('companies-act-slug')[0], v);
      await press(page.byTest('companies-act-send')[0]);
      return page
        .byTest('field-error')
        .filter((n) => n.props['data-field'] === 'slug')
        .map(flat)
        .join(' ');
    };
    const before = sent.length;
    const errs = [await slugErr(''), await slugErr('Not a slug!')];
    answer = async () => ({
      id: 'main',
      workspace: {
        workspaceSlug: 'synth-ws-m',
        boundAt: AT_A,
        boundBy: 'owner',
      },
    });
    fire(page.byTest('companies-act-slug')[0], ' Synth-WS-M ');
    const linkFocus = focusChecks.length;
    await press(page.byTest('companies-act-send')[0]);
    await until(() => page.byTest('companies-notice').length > 0);
    await until(() => focusChecks.length > linkFocus);
    t.deepEqual(
      focusChecks.slice(linkFocus),
      [{ sel: '#companies-notice', found: true }],
      'after a Link, focus goes to the notice that says it (S3-3), which is on the page'
    );
    t.deepEqual(
      [
        errs,
        sent.length - before,
        sent[sent.length - 1],
        flat(page.byTest('companies-notice')[0]),
      ],
      [
        [
          ses.t('companies.workspace.slugRequired'),
          ses.t('companies.refused.workspaceSlug'),
        ],
        1,
        [
          'linkWorkspace',
          'main',
          {
            approverId: 'Demo Owner',
            approverKind: 'human',
            reason: 'P3: link ahead',
            workspaceSlug: 'synth-ws-m',
          },
        ],
        ses.t('companies.done.linked', {
          name: 'Synth Main (sample)',
          slug: 'synth-ws-m',
        }),
      ],
      'Link: no slug, or one the server wouldn’t keep, is refused here in words; a good one is sent in small letters, with who and why'
    );

    // 6. Unlink: the three answers, in our words (never the server's why).
    const unlink = async (r: Record<string, unknown>) => {
      answer = async () => r;
      await press(inRow(rowOf(page, 'synth-b'), 'companies-unlink')[0]);
      await until(() => page.byTest('companies-act-reason').length > 0);
      const words = [
        flat(page.byTest('companies-act-what')[0]),
        flat(page.byTest('companies-act-then')[0]),
      ];
      fire(
        page.byTest('companies-act-reason')[0],
        'P3: moved to a new workspace'
      );
      const f0 = focusChecks.length;
      await press(page.byTest('companies-act-send')[0]);
      await until(() => page.byTest('companies-notice').length > 0);
      await until(() => focusChecks.length > f0);
      const out = [
        focusChecks.slice(f0).map((c) => `${c.sel} ${c.found}`),
        words,
        flat(page.byTest('companies-notice')[0]),
        page.byTest('companies-revealed-token')[0]?.props.value ?? null,
        flat(page.byTest('companies-revealed-secret')[0]),
        flat(page.root).includes('SERVER WHY'),
      ];
      if (page.byTest('companies-revealed-saved').length)
        await press(page.byTest('companies-revealed-saved')[0]);
      return out;
    };
    const was = {
      workspaceSlug: 'synth-ws-b',
      boundAt: AT_B,
      boundBy: 'owner',
    };
    const B = { name: 'Synth B (sample)', slug: 'synth-ws-b' };
    t.deepEqual(
      [
        await unlink({
          id: 'synth-b',
          unbound: was,
          agentToken: KEY,
          agentKeyReplaced: true,
        }),
        await unlink({
          id: 'synth-b',
          unbound: null,
          stillBound: was,
          agentToken: KEY,
          agentKeyReplaced: true,
          why: 'SERVER WHY',
        }),
        await unlink({
          id: 'synth-b',
          unbound: was,
          agentToken: null,
          agentKeyReplaced: false,
          why: 'SERVER WHY',
        }),
      ],
      [
        [
          ['#companies-revealed-token true'],
          [
            ses.t('companies.act.what.unlink', B),
            ses.t('companies.act.then.unlink', B),
          ],
          ses.t('companies.done.unlinked', B),
          KEY,
          ses.t('companies.replaced.putInNew', {
            item: 'pacioli-agent-synth-b',
          }),
          false,
        ],
        [
          ['#companies-revealed-token true'],
          [
            ses.t('companies.act.what.unlink', B),
            ses.t('companies.act.then.unlink', B),
          ],
          ses.t('companies.done.unlinkStillLinked', B),
          KEY,
          ses.t('companies.replaced.putIn', {
            slug: 'synth-ws-b',
            item: 'pacioli-agent-synth-b',
          }),
          false,
        ],
        [
          ['#companies-notice true'],
          [
            ses.t('companies.act.what.unlink', B),
            ses.t('companies.act.then.unlink', B),
          ],
          ses.t('companies.done.unlinkedKeyKept', B),
          null,
          '',
          false,
        ],
      ],
      'Unlink: unlinked with a new key (for the next workspace’s secret); still linked after the key was replaced (for that workspace’s secret); main’s key kept where Pacioli starts (no key shown, focus on the notice, S3-3); always in our words, never the server’s why'
    );

    // 7. A refusal: words only, the code as data-code (Product/UX r121 e).
    answer = async () => {
      throw new ApiError(
        409,
        'company_not_bound',
        'refused: company_not_bound'
      );
    };
    await press(inRow(rowOf(page, 'synth-b'), 'companies-unlink')[0]);
    fire(page.byTest('companies-act-reason')[0], 'P3: again');
    const refusedFocus = focusChecks.length;
    await press(page.byTest('companies-act-send')[0]);
    await until(() => page.byTest('companies-act-error').length > 0);
    await until(() => focusChecks.length > refusedFocus);
    const err = page.byTest('companies-act-error')[0];
    t.deepEqual(
      [
        flat(err),
        err?.props['data-code'],
        err?.props.id,
        focusChecks.slice(refusedFocus),
      ],
      [
        ses.t('companies.refused.companyNotBound'),
        'company_not_bound',
        'companies-act-error',
        [{ sel: '#companies-act-error', found: true }],
      ],
      'a refused Unlink in words only; the code is data-code; focus goes to the error, in the dialog (S3-3)'
    );
    page.unmount();

    // 8. ?company= (Home's Open Companies for a workspace alert): that row
    // is marked; an id that isn't one marks none.
    const landedOn = async (q: string) => {
      const m = await mountApp(
        'Companies.vue',
        `/companies?company=${q}`,
        {},
        mocks
      );
      await until(() => m.byTest('companies-row').length === 3);
      const out = m
        .byTest('companies-row')
        .filter((n) => n.props['data-landed'] === 'true')
        .map((n) => [n.props['data-company'], n.props.tabindex]);
      m.unmount();
      return out;
    };
    t.deepEqual(
      [
        await landedOn('synth-a'),
        await landedOn('main'),
        await landedOn('Not%20an%20id!'),
        await landedOn('synth-zz'),
      ],
      [[['synth-a', '-1']], [['main', '-1']], [], []],
      '?company=<id> marks that company’s row (focusable, scrolled to); a value that isn’t a company id, or no such company, marks none'
    );

    // 9. verifier r75 note 5: with one company, the link keeps no one out.
    listed = 1;
    const one = await mountApp('Companies.vue', '/companies', {}, mocks);
    await until(() => one.byTest('companies-row').length === 1);
    t.deepEqual(
      one.byTest('companies-workspace-one').map(flat),
      [ses.t('companies.workspace.oneCompany')],
      'one company: the line that the link keeps no one out until a company or a cashier is added'
    );
    one.unmount();
  } finally {
    ses.signOut();
  }
  t.end();
});

test('ui r66 (#64): the owner renames, archives and unarchives a company and shows its approver token once; New company’s country from the list', async (t) => {
  const ses = await import('../src/lib/session');
  const co = await import('../src/lib/companies');
  const { today: todayOf } = await import('../src/lib/format');
  // Storage that records what is written (the shown token must reach none).
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const written: string[] = [];
  const store = () => ({
    getItem: () => null,
    setItem: (k: string, v: string) => written.push(`${k}=${v}`),
    removeItem: () => undefined,
  });
  // r73 (verifier-2's r65 note 1): the same recording stores as the bare
  // globals too: a page writing \`sessionStorage\` without \`window.\` is
  // seen (in a browser both are the same object).
  const stores = { sessionStorage: store(), localStorage: store() };
  const gs = globalThis as unknown as Record<string, unknown>;
  const storesBefore = {
    sessionStorage: gs.sessionStorage,
    localStorage: gs.localStorage,
  };
  Object.assign(gs, stores);
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      ...stores,
    };
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  type N64 = import('./sfc').TestNode;
  const fire = (n: N64 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const flat = (n: N64 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const LEFT = 'r63-left-co-sample';
  // The owner's calls, recorded; an action may be answered here instead.
  const sent: [string, string, Record<string, unknown>][] = [];
  let answer: ((name: string) => Promise<unknown> | null) | null = null;
  const answers: unknown[] = [];
  const owner = (name: keyof typeof api) =>
    (async (tk: string, id: string, body: Record<string, unknown>) => {
      sent.push([String(name), id, body]);
      const faked = answer?.(String(name));
      if (faked) return faked;
      const out = await (api[name] as (...a: unknown[]) => Promise<unknown>)(
        tk,
        id,
        body
      );
      answers.push(out);
      return out;
    }) as never;
  const mocks = {
    'lib/useApi': {
      api: {
        ...api,
        archiveCompany: owner('archiveCompany'),
        unarchiveCompany: owner('unarchiveCompany'),
        renameCompany: owner('renameCompany'),
        companyApproverToken: owner('companyApproverToken'),
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const rowOf = (m: Awaited<ReturnType<typeof mountApp>>, id: string) =>
    m.byTest('companies-row').find((n) => n.props['data-company'] === id);
  const buttonIn = (n: N64 | undefined, id: string) =>
    (n ? allNodes(n) : []).find((x) => x.props['data-test'] === id);
  const press = async (n: N64 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 20; i++) await settle(2);
  };
  try {
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const listed = await api.companies(APPROVER_TOKEN);

    // 1. New company's country from the server's list; its defaults follow.
    const page = await mountApp('Companies.vue', '/companies', {}, mocks);
    await until(() => page.byTest('companies-new').length > 0);
    const byId = (id: string) => page.where('id', id)[0];
    const options = allNodes(byId('companies-country'))
      .filter((n) => n.tag === 'option' && n.props.value)
      .map((n) => String(n.props.value));
    const shownFor = async (name: string) => {
      fire(byId('companies-country'), name);
      await settle();
      return [
        byId('companies-currency')?.props.value,
        byId('companies-chart')?.props.value ?? null,
        byId('companies-fy')?.props.value,
        byId('companies-fy-end')?.props.value,
      ];
    };
    const want = (name: string) => {
      const c = listed.countries!.find((x) => x.name === name)!;
      const f = co.withCountry(co.emptyNewCompany(), c, todayOf());
      return [
        f.currency,
        c.charts.length ? f.chartOfAccounts : null,
        f.fiscalYearStart,
        f.fiscalYearEnd,
      ];
    };
    const india = await shownFor('India');
    const vietnam = await shownFor('Vietnam');
    t.deepEqual(
      [
        options,
        listed.countries!.length > 2,
        india,
        vietnam,
        india[0] !== vietnam[0] && india[2] !== vietnam[2],
      ],
      [
        listed.countries!.map((c) => c.name),
        true,
        want('India'),
        want('Vietnam'),
        true,
      ],
      `New company: the country is one of the server's (${
        listed.countries!.length
      }); choosing it fills its currency, chart and fiscal year (India ${india.join(
        ' '
      )}; Vietnam ${vietnam.join(' ')})`
    );

    // 2. Main has Rename only; another company has all three.
    const mainRow = rowOf(page, 'main');
    const leftRow = rowOf(page, LEFT);
    t.deepEqual(
      [
        ['companies-rename', 'companies-reveal', 'companies-archive'].map((b) =>
          Boolean(buttonIn(mainRow, b))
        ),
        ['companies-rename', 'companies-reveal', 'companies-archive'].map((b) =>
          Boolean(buttonIn(leftRow, b))
        ),
      ],
      [
        [true, false, false],
        [true, true, true],
      ],
      'main can be renamed only (never archived, its token never shown); another company has rename, show token and archive'
    );

    // 3. Rename: a reason and a name of at most 200, then sent as the owner.
    await press(buttonIn(leftRow, 'companies-rename'));
    const dialog = () => page.byTest('companies-act')[0];
    const nameField = () => page.byTest('companies-act-name')[0];
    const reasonField = () => page.byTest('companies-act-reason')[0];
    const fieldErrors = () =>
      page
        .byTest('field-error')
        .filter((n) =>
          ['name', 'reason'].includes(String(n.props['data-field']))
        )
        .map((n) => [n.props['data-field'], flat(n)]);
    const opened = [
      dialog()?.props['data-dismissal'] ?? dialog()?.props.role,
      nameField()?.props.value,
    ];
    fire(nameField(), 'x'.repeat(201));
    await press(page.byTest('companies-act-send')[0]);
    const refusedHere = [fieldErrors(), sent.length];
    fire(nameField(), 'R66 Renamed Co (sample)');
    fire(reasonField(), 'r66: the name changed');
    await press(page.byTest('companies-act-send')[0]);
    await until(() => page.byTest('companies-notice').length > 0);
    t.deepEqual(
      [
        opened[1],
        refusedHere,
        sent.slice(-1),
        flat(page.byTest('companies-notice')[0]),
        flat(rowOf(page, LEFT)).includes('R66 Renamed Co (sample)'),
      ],
      [
        'R63 Left Co (sample)',
        [
          [
            ['name', translate('en', 'companies.rename.tooLong')],
            ['reason', translate('en', 'companies.act.reasonRequired')],
          ],
          0,
        ],
        [
          [
            'renameCompany',
            LEFT,
            {
              approverId: 'Demo Owner',
              approverKind: 'human',
              reason: 'r66: the name changed',
              companyName: 'R66 Renamed Co (sample)',
            },
          ],
        ],
        translate('en', 'companies.done.renamed', {
          before: 'R63 Left Co (sample)',
          after: 'R66 Renamed Co (sample)',
        }),
        true,
      ],
      'rename: a name over 200 and no reason are said at their fields, nothing sent; then the name, with the owner’s name and reason; said, and listed'
    );

    // 4. Show its approver token: asked first, shown once, in the page's
    // memory only (no storage, no URL), and it is that company's token.
    const writtenBefore = written.length;
    await press(buttonIn(rowOf(page, LEFT), 'companies-reveal'));
    const asked = [
      dialog()?.props.role,
      flat(page.byTest('companies-act-what')[0]),
      page.byTest('companies-revealed').length,
    ];
    fire(reasonField(), 'r66: give the token to the bookkeeper');
    await press(page.byTest('companies-act-send')[0]);
    await until(() => page.byTest('companies-revealed').length > 0);
    const shownTok = String(
      page.byTest('companies-revealed-token')[0]?.props.value ?? ''
    );
    const whose = shownTok ? (await api.session(shownTok)).company.id : '';
    // r70 (verifier-2's r63 note 3): not even part of it. Nothing is written
    // to storage while it is shown, and no 12-character piece of it is in
    // storage or the URL.
    const pieces = Array.from(
      { length: Math.max(shownTok.length - 11, 0) },
      (_, i) => shownTok.slice(i, i + 12)
    );
    const holdsPiece = (text: string) => pieces.some((x) => text.includes(x));
    t.deepEqual(
      [
        asked,
        shownTok.length >= 32,
        whose,
        sent.slice(-1)[0]?.slice(0, 2),
        written.slice(writtenBefore),
        written.some(holdsPiece),
        holdsPiece(decodeURIComponent(String(page.route().fullPath))),
      ],
      [
        [
          'alertdialog',
          translate('en', 'companies.act.what.reveal', {
            name: 'R66 Renamed Co (sample)',
          }),
          0,
        ],
        true,
        LEFT,
        ['companyApproverToken', LEFT],
        [],
        false,
        false,
      ],
      'show token: a confirmation first; then shown once, that company’s own; nothing written to storage meanwhile, and no piece of it in storage or the URL'
    );
    page.unmount();
    const back = await mountApp('Companies.vue', '/companies', {}, mocks);
    await until(() => back.byTest('companies-row').length > 0);
    t.deepEqual(
      [
        back.byTest('companies-revealed').length,
        textOf(back.root).includes(shownTok),
      ],
      [0, false],
      'the shown token is gone once the page is left'
    );

    // 5. Archive refused: the approved work not yet posted, named (that
    // company's ids, not links into main's), and a busy company, in words.
    const archiveFails = async (code: string, details?: unknown) => {
      answer = (name) =>
        name === 'archiveCompany'
          ? Promise.reject(new ApiError(409, code, `refused: ${code}`, details))
          : null;
      await press(buttonIn(rowOf(back, LEFT), 'companies-archive'));
      fire(back.byTest('companies-act-reason')[0], 'r66: closing it');
      await press(back.byTest('companies-act-send')[0]);
      await until(() => back.byTest('companies-act-error').length > 0);
      const out = [
        // #83 P3 (Product/UX r121 e): words, no "(code)"; data-code has it.
        flat(back.byTest('companies-act-error')[0]).startsWith(
          translate('en', co.COMPANY_REFUSALS[code] ?? code)
        ) &&
          !flat(back.byTest('companies-act-error')[0]).includes(`(${code})`) &&
          back.byTest('companies-act-error')[0]?.props['data-code'] === code,
        back
          .byTest('companies-act-pending-approvals')
          .map((n) => flat(n))
          .join(''),
        back
          .byTest('companies-act-pending-batches')
          .map((n) => flat(n))
          .join(''),
        allNodes(back.byTest('companies-act')[0] ?? back.root).filter(
          (n) => n.tag === 'a'
        ).length,
      ];
      await press(back.byTest('companies-act-cancel')[0]);
      answer = null;
      return out;
    };
    t.deepEqual(
      [
        await archiveFails('company_has_pending', {
          approvals: ['APR-0007', 'APR-0009'],
          batches: ['B-0002'],
        }),
        await archiveFails('company_busy'),
      ],
      [
        [true, 'APR-0007, APR-0009', 'B-0002', 0],
        [true, '', '', 0],
      ],
      'archive refused: company_has_pending names that company’s approvals and batches (no link into main’s); company_busy said in words'
    );

    // 6. Archive, for real: listed as archived, with when; then unarchive:
    // the backup it made is said, and it is listed again.
    await press(buttonIn(rowOf(back, LEFT), 'companies-archive'));
    fire(back.byTest('companies-act-reason')[0], 'r66: archive check');
    await press(back.byTest('companies-act-send')[0]);
    await until(() => back.byTest('companies-archived-row').length > 0);
    const archivedRow = back
      .byTest('companies-archived-row')
      .find((n) => n.props['data-company'] === LEFT);
    const archivedState = [
      flat(back.byTest('companies-notice')[0]),
      Boolean(archivedRow),
      Boolean(rowOf(back, LEFT)),
      flat(archivedRow).includes('R66 Renamed Co (sample)'),
    ];
    await press(buttonIn(archivedRow, 'companies-unarchive'));
    fire(back.byTest('companies-act-reason')[0], 'r66: unarchive check');
    await press(back.byTest('companies-act-send')[0]);
    await until(() => Boolean(rowOf(back, LEFT)));
    const unarchived = sent.slice(-1)[0];
    const backupMade = (
      answers.slice(-1)[0] as {
        backup: { backup: string | null; reason: string };
      }
    ).backup;
    const notice = flat(back.byTest('companies-notice')[0]);
    t.deepEqual(
      [
        archivedState,
        unarchived?.slice(0, 2),
        notice ===
          (backupMade.backup
            ? translate('en', 'companies.done.unarchived', {
                name: 'R66 Renamed Co (sample)',
                backup: backupMade.backup,
              })
            : translate('en', 'companies.done.unarchivedNoBackup', {
                name: 'R66 Renamed Co (sample)',
                reason: backupMade.reason,
              })),
        Boolean(rowOf(back, LEFT)),
        back
          .byTest('companies-archived-row')
          .some((n) => n.props['data-company'] === LEFT),
      ],
      [
        [
          translate('en', 'companies.done.archived', {
            name: 'R66 Renamed Co (sample)',
          }),
          true,
          false,
          true,
        ],
        ['unarchiveCompany', LEFT],
        true,
        true,
        false,
      ],
      `archived: said, listed apart with when; unarchived: the backup said ("${notice}"), listed again`
    );
    back.unmount();

    // 7. Each action is in main's action log, as the owner, with its reason.
    const log = (await api.approverActions(APPROVER_TOKEN, 50)).actions;
    const ofLeft = (action: string) =>
      log.find(
        (a) =>
          a.action === action &&
          (a.detail as { id?: string } | null)?.id === LEFT
      );
    t.deepEqual(
      [
        'company_rename',
        'company_token_shown',
        'company_archive',
        'company_unarchive',
      ].map((a) => [a, ofLeft(a)?.approverId, ofLeft(a)?.reason]),
      [
        ['company_rename', 'Demo Owner', 'r66: the name changed'],
        [
          'company_token_shown',
          'Demo Owner',
          'r66: give the token to the bookkeeper',
        ],
        ['company_archive', 'Demo Owner', 'r66: archive check'],
        ['company_unarchive', 'Demo Owner', 'r66: unarchive check'],
      ],
      'each action is in main’s action log, as the owner, with its reason'
    );
    t.notOk(
      JSON.stringify(log).includes(shownTok),
      'the shown token is not in the action log'
    );

    // 8. Not the owner: no actions; a forced one is refused (owner_only), in
    // words. Signed in with the second company's own token.
    const secondTok = shownTok;
    ses.signIn(secondTok, 'Demo Owner');
    const forced = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      {
        'lib/useApi': {
          api: {
            ...api,
            companies: async (tk: string) => ({
              ...(await api.companies(tk)),
              owner: true,
            }),
          },
          token: () => secondTok,
          handleError: String,
        },
      }
    );
    await until(() => forced.byTest('companies-row').length > 0);
    await press(forced.byTest('companies-rename')[0]);
    fire(forced.byTest('companies-act-reason')[0], 'r66: not mine to do');
    await press(forced.byTest('companies-act-send')[0]);
    await until(() => forced.byTest('companies-act-error').length > 0);
    const forcedText = flat(forced.byTest('companies-act-error')[0]);
    forced.unmount();
    const plain = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      {
        'lib/useApi': { api, token: () => secondTok, handleError: String },
      }
    );
    await until(() => plain.byTest('companies-not-owner').length > 0);
    const plainButtons = [
      'companies-rename',
      'companies-reveal',
      'companies-archive',
      'companies-unarchive',
      // #83 P3: the workspace actions are the owner's too.
      'companies-replace-key',
      'companies-unlink',
      'companies-link',
    ].map((b) => plain.byTest(b).length);
    plain.unmount();
    t.deepEqual(
      [forcedText, plainButtons],
      [translate('en', 'companies.refused.ownerOnly'), [0, 0, 0, 0, 0, 0, 0]],
      'not the owner: no actions; a forced one is refused (403 owner_only), in words'
    );
  } finally {
    ses.signOut();
    if (!hadWindow) delete g.window;
    for (const [k, v] of Object.entries(storesBefore))
      if (v === undefined) delete gs[k];
      else gs[k] = v;
  }

  // 9. Every refusal the company routes give has words (pinned to the
  // server's code: a new code fails here), in en, vi and pl.
  const codes = new Set<string>();
  for (const f of [
    'server/routes/companies.ts',
    'server/companyArchive.ts',
    'server/companies.ts',
    'server/companyFolders.ts',
  ])
    for (const m of fs
      .readFileSync(path.join(root, f), 'utf8')
      .matchAll(/(?:HttpError|CompanyError)\(\s*\d+,\s*'([a-z_]+)'/g))
      codes.add(m[1]);
  t.ok(codes.size >= 15, `the server's codes read (${[...codes].join(', ')})`);
  t.deepEqual(
    [...codes].flatMap((c) => {
      const k = co.COMPANY_REFUSALS[c];
      return !k
        ? [`${c}: no key`]
        : (['en', 'vi', 'pl'] as const)
            .filter((l) => !(k in TABLES[l]))
            .map((l) => `${c}: no ${l}`);
    }),
    [],
    'every refusal code the company routes give is in words, in en, vi and pl'
  );
  // r70: why a folder didn't open, pinned to the server's BrokenReason (a
  // new reason fails here), each in words in en, vi and pl.
  const folders = fs.readFileSync(
    path.join(root, 'server/companyFolders.ts'),
    'utf8'
  );
  const union = /export type BrokenReason =([^;]*);/.exec(folders)?.[1] ?? '';
  t.deepEqual(
    [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]),
    [...co.BROKEN_REASONS],
    'the broken-folder reasons are the server’s (BrokenReason), in its order'
  );
  t.deepEqual(
    co.BROKEN_REASONS.flatMap((r) => {
      const k = co.brokenReasonKey(r);
      return !k
        ? [`${r}: no key`]
        : (['en', 'vi', 'pl'] as const)
            .filter((l) => !(k in TABLES[l]))
            .map((l) => `${r}: no ${l}`);
    }),
    [],
    'each in words, in en, vi and pl'
  );
  t.end();
});

test('ui r73 (#53): a purchase order’s sign-off: the threshold setting, the approval card, the order page, the list by action, the refusals in words', async (t) => {
  const ses = await import('../src/lib/session');
  const v = await import('../src/lib/view');
  const ord = await import('../src/lib/orders');
  const { amt } = await import('../src/lib/format');
  ses.signIn(APPROVER_TOKEN, 'Demo Approver');
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  type N73 = import('./sfc').TestNode;
  const flat = (n: N73 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const fire = (n: N73 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const usd = (x: string) => amt(x, 'USD');
  // The company the token is for, as the shell sets it (GET /api/session).
  ses.session.company = (await api.session(APPROVER_TOKEN)).company as never;
  // 1. The threshold, on the settings page: an amount in the company
  // currency, with a reason and a confirmation; a bad amount said at the
  // field, nothing sent; cleared later (null).
  const sent: Record<string, unknown>[] = [];
  const settingsMocks = {
    'lib/useApi': {
      api: {
        ...api,
        setApprovalSettings: async (
          tk: string,
          body: Parameters<typeof api.setApprovalSettings>[1]
        ) => {
          sent.push(body);
          return api.setApprovalSettings(tk, body);
        },
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const setThreshold = async (amount: string | null, reason: string) => {
    const sp = await mountApp('Settings.vue', '/settings', {}, settingsMocks);
    await until(() => sp.byTest('po-threshold').length > 0);
    const before = flat(sp.byTest('threshold-state')[0]);
    const issues: string[] = [];
    if (amount !== null) {
      fire(sp.byTest('threshold-amount')[0], 'abc');
      fire(sp.byTest('threshold-reason')[0], reason);
      await sp.click('threshold-set');
      issues.push(
        ...sp
          .byTest('field-error')
          .map((n) => `${n.props['data-field']} ${flat(n)}`)
      );
      fire(sp.byTest('threshold-amount')[0], amount);
    } else fire(sp.byTest('threshold-reason')[0], reason);
    await sp.click(amount === null ? 'threshold-clear' : 'threshold-set');
    const dialog = flat(sp.byTest('settings-confirm')[0]);
    void (sp.byTest('settings-send')[0]?.props.onClick as () => unknown)();
    await until(() => sp.byTest('settings-notice').length > 0);
    const after = flat(sp.byTest('threshold-state')[0]);
    await until(() => sp.byTest('actions-table').length > 0);
    // The newest action's change, as the log labels it.
    const logged = flat(
      allNodes(sp.byTest('actions-table')[0]).find(
        (n) =>
          n.tag === 'td' &&
          n.props['data-label'] === translate('en', 'settings.log.change')
      )
    );
    sp.unmount();
    return { before, issues, dialog, after, logged };
  };
  const set = await setThreshold('100.00', 'r73: purchase orders above 100');
  t.deepEqual(
    [
      set.issues,
      sent.length,
      sent[0],
      set.dialog.includes(translate('en', 'settings.threshold.confirmWhat')),
      set.after,
      set.logged,
    ],
    [
      [`threshold ${translate('en', 'settings.threshold.badAmount')}`],
      1,
      {
        purchaseOrderApprovalAbove: '100.00',
        approverId: 'Demo Approver',
        approverKind: 'human',
        reason: 'r73: purchase orders above 100',
      },
      true,
      translate('en', 'settings.threshold.state', {
        state: translate('en', 'settings.threshold.above', {
          amount: usd('100.00'),
        }),
      }),
      `${translate('en', 'settings.threshold.title')}: ${translate(
        'en',
        'settings.threshold.none'
      )} → ${translate('en', 'settings.threshold.above', {
        amount: usd('100.00'),
      })}`,
    ],
    'the threshold: a bad amount said at the field, nothing sent; then sent as the Human with a reason after a confirmation; the page says it, and its log names the change'
  );

  // 2. A purchase order of 3 × 50.00 = 150.00, above it, and its confirm
  // approval.
  const po = await agentTool('create_draft_purchase_order', {
    idempotencyKey: key('r73-po'),
    party: 'R54 Order Supplier',
    date: '2026-04-02',
    expectedDate: '2026-04-25',
    items: [{ item: 'R54 Fitting', quantity: 3, rate: '50.00', tax: null }],
  });
  const poName = po.name as string;
  const req = await agentTool('request_approval', {
    idempotencyKey: key('r73-req'),
    schemaName: 'PurchaseOrder',
    name: poName,
    action: 'confirm',
  });
  const approvalId = String(req.approval.id);

  // 3. The order page: "Needs sign-off", its approval pending, linked.
  const orderPage = async () => {
    const m = await mountApp('OrderDetail.vue', `/orders/${poName}`, {
      name: poName,
    });
    await until(() => m.byTest('order-status').length > 0);
    const out = {
      badge: flat(m.byTest('order-sign-off')[0]),
      state: flat(m.byTest('order-sign-off-state')[0]),
      used: flat(m.byTest('order-sign-off-used')[0]),
      links: allNodes(m.root)
        .filter((n) => n.tag === 'a')
        .map((n) => String(n.props.href))
        .filter((h) => h.includes(approvalId)),
    };
    m.unmount();
    return out;
  };
  const draftPage = await orderPage();
  t.deepEqual(
    [draftPage.badge, draftPage.state, draftPage.used, draftPage.links],
    [
      translate('en', 'orders.signOff.needed'),
      `${translate('en', 'orders.signOff.approval', {
        status: translate('en', 'status.pending'),
      })} ${approvalId}`,
      '',
      [`/a/${approvalId}`],
    ],
    'the draft order’s page: “Needs sign-off”, its approval pending, linked'
  );

  // 4. The approval card: the order as signed, its total against the
  // threshold, and it posts nothing (no posting preview).
  const card = await mountApp('ApprovalDetail.vue', `/a/${approvalId}`, {
    id: approvalId,
  });
  await until(() => card.byTest('confirm-company').length > 0);
  const lines = card
    .byTest('confirm-line')
    .map((r) => r.children.filter((c) => c.tag === 'td').map((c) => flat(c)));
  const cardOut = {
    title: flat(card.byTest('confirm-title')[0]),
    badge: flat(card.byTest('action-confirm')[0]),
    lines,
    total: flat(card.byTest('confirm-total')[0]),
    company: flat(card.byTest('confirm-company')[0]),
    postsNothing: flat(card.byTest('confirm-posts-nothing')[0]),
    preview: card.byTest('signed-posting').length,
    documentContent: card.byTest('lines').length,
    decide: card.byTest('decide').length,
    what: textOf(card.root).includes(translate('en', 'doc.confirm')),
  };
  card.unmount();
  t.deepEqual(
    cardOut,
    {
      title: translate('en', 'confirm.title', { name: poName }),
      badge: translate('en', 'action.confirm'),
      lines: [['R54 Fitting', '3', 'Unit', usd('50.00'), '', usd('150.00')]],
      total: usd('150.00'),
      company: translate('en', 'confirm.company.above', {
        currency: 'USD',
        total: usd('150.00'),
        threshold: usd('100.00'),
      }),
      postsNothing: translate('en', 'confirm.postsNothing'),
      preview: 0,
      documentContent: 0,
      decide: 1,
      what: true,
    },
    `the approval card: “${cardOut.title}”, the order as signed (each line as entered), its total against the threshold; it posts nothing, no posting preview`
  );

  // 5. The list by action: confirm shows it; post doesn't.
  const listAt = async (action: string) => {
    const m = await mountApp('ApprovalList.vue', `/approvals?action=${action}`);
    await until(
      () => m.byTest('list').length > 0 || m.byTest('empty').length > 0
    );
    const ids = m.byTest('list')[0]
      ? allNodes(m.byTest('list')[0])
          .filter((n) => n.tag === 'tr' && n.props['data-id'])
          .map((n) => String(n.props['data-id']))
      : [];
    const confirmBadges = m.byTest('row-confirm').length;
    m.unmount();
    return { ids, confirmBadges };
  };
  const confirmRows = await listAt('confirm');
  const postRows = await listAt('submit');
  t.deepEqual(
    [
      confirmRows.ids.includes(approvalId),
      confirmRows.ids.length === confirmRows.confirmBadges,
      postRows.ids.includes(approvalId),
      postRows.ids.length > 0,
    ],
    [true, true, false, true],
    'the list by action: “Confirm an order” lists confirm approvals only (each marked); “Post” lists none of them'
  );
  // verifier-2's r66 note 1: the filter is kept in the address. Chosen in
  // the select, it writes ?action= beside the status; "every action"
  // removes it.
  const chooser = await mountApp(
    'ApprovalList.vue',
    '/approvals?status=pending'
  );
  await until(() => chooser.byTest('action-filter').length > 0);
  const choose = async (value: string) => {
    fire(chooser.byTest('action-filter')[0], value);
    for (let i = 0; i < 10; i++) await settle(2);
    return { ...chooser.route().query };
  };
  const chosen = [await choose('confirm'), await choose('all')];
  chooser.unmount();
  t.deepEqual(
    chosen,
    [{ status: 'pending', action: 'confirm' }, { status: 'pending' }],
    'the action chosen is kept in the address beside the status; “every action” takes it out'
  );

  // 6. Approved, then confirmed by the agent: the order page names the
  // approval it used.
  await api.decide(APPROVER_TOKEN, approvalId, {
    decision: 'approve',
    approverId: 'Demo Approver',
    reason: 'r73: checked the order',
  });
  await agentTool('confirm_order', {
    idempotencyKey: key('r73-confirm'),
    order: poName,
  });
  const confirmedPage = await orderPage();
  t.deepEqual(
    [confirmedPage.badge, confirmedPage.used, confirmedPage.links],
    [
      '',
      `${translate('en', 'orders.signOff.used')} ${approvalId}`,
      [`/a/${approvalId}`],
    ],
    'confirmed: no “Needs sign-off”; the page names the approval it used, linked'
  );

  // 7. Cleared from the page: null is sent; no threshold now.
  const cleared = await setThreshold(null, 'r73: no sign-off');
  t.deepEqual(
    [sent[sent.length - 1]?.purchaseOrderApprovalAbove, cleared.after],
    [
      null,
      translate('en', 'settings.threshold.state', {
        state: translate('en', 'settings.threshold.none'),
      }),
    ],
    'cleared: null is sent; no purchase order needs a sign-off'
  );
  t.deepEqual(
    [
      translate('en', 'settings.threshold.zero'),
      ord.signOffCompare('0.01', '0'),
      ord.signOffCompare('0', '0'),
      ord.signOffCompare('150.00', null),
      ord.signOffCompare(null, '100'),
    ],
    [
      'every purchase order with a positive total',
      'above',
      'notAbove',
      'noThreshold',
      'unknown',
    ],
    '0 means every purchase order with a positive total (said so); no threshold; an unknown total'
  );

  // 8. The actions and the refusals, pinned to the server's code; each in
  // words in en, vi and pl.
  const approvalsTs = fs.readFileSync(
    path.join(root, 'agent-tools/approvals.ts'),
    'utf8'
  );
  t.deepEqual(
    [
      ...(
        /export const APPROVAL_ACTIONS = \[([^\]]*)\]/.exec(approvalsTs)?.[1] ??
        ''
      ).matchAll(/'([a-z]+)'/g),
    ].map((m) => m[1]),
    [...v.APPROVAL_ACTIONS],
    'the UI knows every approval action the core takes (APPROVAL_ACTIONS)'
  );
  const signoffTs = fs.readFileSync(
    path.join(root, 'models/baseModels/Order/orderSignoff.ts'),
    'utf8'
  );
  t.deepEqual(
    ord.SIGN_OFF_REFUSALS.filter(
      (c) => !`${approvalsTs}\n${signoffTs}`.includes(`'${c}'`)
    ),
    [],
    'each sign-off refusal is one the core gives'
  );
  t.deepEqual(
    [
      ord.orderRefusal(
        {
          code: 'VALIDATION_ERROR',
          details: { coreCode: 'SIGN_OFF_NOT_NEEDED' },
        },
        'request_approval'
      )?.key,
      ord.orderRefusal({ code: 'APPROVAL_REQUIRED' }, 'confirm_order')?.key,
      ord.orderRefusal({ code: 'APPROVAL_REQUIRED' }, 'submit_document'),
      ord.orderRefusal(
        {
          code: 'BUSINESS_RULE_VIOLATION',
          details: { reason: 'AMEND_NEEDS_SIGNOFF' },
        },
        'amend_order'
      )?.key,
      ord.orderRefusal(
        {
          code: 'VALIDATION_ERROR',
          details: { reason: 'RATE_REQUIRED', field: 'exchangeRate' },
        },
        'confirm_order'
      )?.key,
    ],
    [
      'orders.refusal.SIGN_OFF_NOT_NEEDED',
      'orders.refusal.APPROVAL_REQUIRED',
      null,
      'orders.refusal.AMEND_NEEDS_SIGNOFF',
      'orders.refusal.RATE_REQUIRED',
    ],
    'the refusals in words, by where the core puts the code; submit_document’s APPROVAL_REQUIRED is not an order’s'
  );
  const keys73 = Object.keys(TABLES.en).filter(
    (k) =>
      /^(confirm\.|settings\.threshold\.|orders\.signOff\.|list\.action)/.test(
        k
      ) ||
      ['action.confirm', 'doc.confirm', 'posting.nextConfirm'].includes(k) ||
      ord.SIGN_OFF_REFUSALS.some((c) => k === `orders.refusal.${c}`)
  );
  t.deepEqual(
    (['vi', 'pl'] as const).flatMap((l) =>
      keys73.filter((k) => !(k in TABLES[l])).map((k) => `${l} ${k}`)
    ),
    [],
    `every #53 word in vi and pl (${keys73.length})`
  );
  ses.signOut();
  t.end();
});

test('ui r74 (#42 P4, step 1): the approval card shows each line’s cost centre and project, as signed', async (t) => {
  const v = await import('../src/lib/view');
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  const flat = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  // 1. On the suite's server: a cost centre and a project (made through the
  // core: #42 P4's tools are not on master yet), a journal entry whose
  // expense line has both, its approval. The card shows them on that line,
  // from the stored snapshot; the bank line has none.
  const fyo = getFyo();
  const cc = fyo.doc.getNewDoc('CostCenter', {
    name: 'R74 East (sample)',
    isGroup: false,
  });
  await cc.sync();
  const pj = fyo.doc.getNewDoc('Project', {
    name: 'R74 Fit-out (sample)',
    status: 'open',
  });
  await pj.sync();
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-04-03',
    userRemark: 'r74 dimensions',
    accounts: [
      {
        account: expense,
        debit: fyo.pesa('42.00'),
        credit: fyo.pesa(0),
        costCenter: 'R74 East (sample)',
        project: 'R74 Fit-out (sample)',
      },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa('42.00') },
    ],
  });
  await je.sync();
  const req = await agentTool('request_approval', {
    idempotencyKey: key('r74-req'),
    schemaName: 'JournalEntry',
    name: je.name as string,
  });
  const id = String(req.approval.id);
  const a = (await api.getApproval(APPROVER_TOKEN, id)).approval;
  const signed = (
    v.contentOf(a.snapshot).accounts as Record<string, unknown>[]
  ).map((r) => [r.costCenter ?? null, r.project ?? null]);
  const page = await mountApp('ApprovalDetail.vue', `/a/${id}`, { id });
  for (let i = 0; i < 40 && !page.byTest('lines').length; i++) await settle(2);
  const rows = allNodes(page.byTest('lines')[0] ?? page.root)
    .filter((n) => n.tag === 'tr' && n.children.some((c) => c.tag === 'td'))
    .map((r) =>
      allNodes(r)
        .filter((n) => n.props['data-test'] === 'line-dimensions')
        .map((n) => flat(n))
        .join('')
    );
  page.unmount();
  const both = `${en('dims.costCenter', { name: 'R74 East (sample)' })} · ${en(
    'dims.project',
    { name: 'R74 Fit-out (sample)' }
  )}`;
  t.deepEqual(
    [signed, rows.filter(Boolean)],
    [
      [
        ['R74 East (sample)', 'R74 Fit-out (sample)'],
        [null, null],
      ],
      [both],
    ],
    `a journal entry’s approval: the expense line shows “${both}” from the stored snapshot (#42 P2 signs it); the bank line nothing`
  );

  // 2. Every kind of line, rendered from snapshots in #42 P2's shape: an
  // invoice item, a stock line, an order line (the confirm card); each
  // only when set (a centre alone, a project alone, neither).
  const shown = async (snapshot: Record<string, unknown>) => {
    const m = await mountPart('DocumentContent.vue', { snapshot });
    const out = m.byTest('line-dimensions').map((n) => flat(n));
    m.unmount();
    return out;
  };
  const cOnly = en('dims.costCenter', { name: 'East' });
  const pOnly = en('dims.project', { name: 'Fit-out' });
  t.deepEqual(
    [
      await shown({
        schemaName: 'PurchaseInvoice',
        name: 'PINV-0074',
        party: 'P',
        items: [
          {
            item: 'Paper',
            quantity: '1',
            rate: '5.00',
            amount: '5.00',
            costCenter: 'East',
          },
          {
            item: 'Ink',
            quantity: '1',
            rate: '5.00',
            amount: '5.00',
            project: 'Fit-out',
          },
          { item: 'Pens', quantity: '1', rate: '5.00', amount: '5.00' },
        ],
      }),
      await shown({
        schemaName: 'StockMovement',
        name: 'SM-0074',
        movementType: 'MaterialIssue',
        items: [
          {
            item: 'Paper',
            fromLocation: 'Main',
            quantity: '1',
            rate: '5.00',
            amount: '5.00',
            account: 'Office Supplies',
            costCenter: 'East',
            project: 'Fit-out',
          },
        ],
        posting: [],
      }),
    ],
    [[cOnly, pOnly], [`${cOnly} · ${pOnly}`]],
    'an invoice’s items and a stock line: each line its own, only what is set'
  );
  const posting = await mountPart('SignedPosting.vue', {
    approval: {
      action: 'submit',
      posting: [
        {
          account: 'Office Supplies',
          party: null,
          debit: '5.00',
          credit: '0',
          costCenter: 'East',
        },
        { account: 'Cash', party: null, debit: '0', credit: '5.00' },
      ],
      postsDifferently: null,
      postingChecked: false,
      posted: true,
      documentStatus: 'Submitted',
      current: false,
    },
  });
  const postingRows = posting.byTest('line-dimensions').map((n) => flat(n));
  posting.unmount();
  t.deepEqual(
    postingRows,
    [cOnly],
    'a posting row shows its dimensions once the preview gives them (none on master yet: agent-tools/postingPreview.ts sums by account and party)'
  );

  // 3. Pinned to the core: the two fields #42 P2 signs, and every line
  // shape that carries them (models/posting/postingContent.ts).
  const pc = fs.readFileSync(
    path.join(root, 'models/posting/postingContent.ts'),
    'utf8'
  );
  const signer =
    /function dimensionsOf\(row: Doc\): PostingContent \{([\s\S]*?)\n\}/.exec(
      pc
    )?.[1] ?? '';
  t.deepEqual(
    [...signer.matchAll(/row\.(\w+) \?/g)].map((m) => m[1]),
    ['costCenter', 'project'],
    'the core signs a line’s costCenter and project (dimensionsOf); the card reads the same two'
  );
  t.deepEqual(
    (['vi', 'pl'] as const).flatMap((l) =>
      ['dims.costCenter', 'dims.project']
        .filter((k) => !(k in TABLES[l]))
        .map((k) => `${l} ${k}`)
    ),
    [],
    'in words in vi and pl'
  );
  t.end();
});

test('ui r79 (#42 P4 step 2): the cost centres and projects page, read-only, on the real dimensions view', async (t) => {
  const dl = await import('../src/lib/dimensions');
  const { listDimensions } = await import('../../agent-tools/tools/dimensions');
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  const flat = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  // On the suite's server (r81: through agent-dev's GET /api/view/dimensions,
  // r120, on master aafa7cd4): a group with a centre and a disabled centre under it; a closed
  // project for a party, a disabled one. r74 made "R74 East" and "R74
  // Fit-out" already.
  const fyo = getFyo();
  const make = async (schema: string, values: Record<string, unknown>) =>
    (await fyo.doc
      .getNewDoc(schema, values as Parameters<typeof fyo.doc.getNewDoc>[1])
      .sync()) as unknown;
  await make('CostCenter', { name: 'R79 Group (sample)', isGroup: true });
  await make('CostCenter', {
    name: 'R79 North (sample)',
    parentCostCenter: 'R79 Group (sample)',
  });
  await make('CostCenter', {
    name: 'R79 Old (sample)',
    parentCostCenter: 'R79 Group (sample)',
    disabled: true,
  });
  await make('Project', {
    name: 'R79 Done (sample)',
    status: 'closed',
    party: 'R54 Order Supplier',
  });
  await make('Project', { name: 'R79 Paused (sample)', disabled: true });
  const core = await listDimensions(fyo);
  // The route's own answer: as VIEW.md has it, flat (a group before its
  // children, each naming parentCostCenter), every field the page reads.
  const viewed = await api.view<Record<string, unknown>>(
    APPROVER_TOKEN,
    'dimensions'
  );
  const vc = (viewed.costCenters ?? []) as Record<string, unknown>[];
  const vp = (viewed.projects ?? []) as Record<string, unknown>[];
  const at = (n: string) => vc.findIndex((c) => c.name === n);
  t.deepEqual(
    [
      Object.keys(viewed).sort(),
      [...new Set(vc.map((c) => Object.keys(c).sort().join(',')))],
      [...new Set(vp.map((c) => Object.keys(c).sort().join(',')))],
      at('R79 Group (sample)') < at('R79 North (sample)') &&
        at('R79 Group (sample)') < at('R79 Old (sample)'),
      vc.find((c) => c.name === 'R79 Old (sample)'),
      dl
        .treeRows(dl.readDimensions(viewed).costCenters)
        .map((r) => [r.node.name, r.depth]),
    ],
    [
      ['costCenters', 'projects'],
      ['disabled,isGroup,name,parentCostCenter'],
      ['disabled,name,party,status'],
      true,
      {
        name: 'R79 Old (sample)',
        parentCostCenter: 'R79 Group (sample)',
        isGroup: false,
        disabled: true,
      },
      dl
        .treeRows(dl.readDimensions({ dimensions: core }).costCenters)
        .map((r) => [r.node.name, r.depth]),
    ],
    'the view: flat, as VIEW.md says (a group before its children, disabled ones included); read as the same tree as the core’s list'
  );
  const asked: string[] = [];
  const m = await mountApp(
    'Dimensions.vue',
    '/dimensions',
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: async (
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) => {
            if (n === 'dimensions') asked.push(n);
            return api.view(tk, n, q);
          },
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  for (let i = 0; i < 40 && !m.byTest('dims-cost-center').length; i++)
    await settle(2);
  const tree = m
    .byTest('dims-cost-center')
    .map((n) => [
      n.props['data-name'],
      Number(n.props['data-depth']),
      allNodes(n).some((x) => x.props['data-test'] === 'dims-group'),
      allNodes(n).some((x) => x.props['data-test'] === 'dims-disabled'),
    ]);
  const projects = m.byTest('dims-project').map((r) => [
    r.props['data-name'],
    flat(
      allNodes(r).find((x) => x.props['data-test'] === 'dims-project-status')
    ),
    allNodes(r)
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href)),
    allNodes(r).some((x) => x.props['data-test'] === 'dims-disabled'),
  ]);
  const said = flat(m.byTest('dims-cost-centers')[0]).includes(
    en('dims.leavesOnly')
  );
  m.unmount();
  const ours = (n: unknown) => /^R(74|79) /.test(String(n));
  t.deepEqual(
    [asked, said, tree.filter((r) => ours(r[0]))],
    [
      ['dimensions'],
      true,
      [
        ['R74 East (sample)', 0, false, false],
        ['R79 Group (sample)', 0, true, false],
        ['R79 North (sample)', 1, false, false],
        ['R79 Old (sample)', 1, false, true],
      ],
    ],
    'the cost centres as a tree: a group marked, its centres under it, a disabled one marked; “a line takes a centre that isn’t a group or disabled” said'
  );
  t.deepEqual(
    projects.filter((r) => ours(r[0])),
    [
      ['R74 Fit-out (sample)', en('dims.open'), [], false],
      [
        'R79 Done (sample)',
        en('dims.closed'),
        [
          `/contacts?party=${encodeURIComponent('R54 Order Supplier').replace(
            /%20/g,
            '+'
          )}`,
        ],
        false,
      ],
      ['R79 Paused (sample)', en('dims.open'), [], true],
    ],
    'the projects: each with its status in words, its party linked, a disabled one marked'
  );
  // The core's list (a tree with children) and a flat list read the same.
  const fromFlat = dl.readDimensions({
    costCenters: [
      { name: 'B', parentCostCenter: 'A', isGroup: false, disabled: false },
      { name: 'A', isGroup: true, disabled: false },
    ],
    projects: [{ name: 'P', party: null, status: 'open', disabled: false }],
  });
  t.deepEqual(
    [
      dl.treeRows(fromFlat.costCenters).map((r) => [r.node.name, r.depth]),
      dl.postable(fromFlat.costCenters[0]),
      dl.postable(fromFlat.costCenters[0].children[0]),
      dl.usableProject(fromFlat.projects[0]),
    ],
    [
      [
        ['A', 0],
        ['B', 1],
      ],
      false,
      true,
      true,
    ],
    'a flat list (each naming its parent) reads as the same tree; a group takes no line, a leaf does'
  );
  const nav = await navAt(['/dimensions']);
  t.deepEqual(
    [nav['/dimensions'].name, nav['/dimensions'].row.includes('/dimensions')],
    ['dimensions', true],
    'routed, in Lists'
  );
  t.end();
});

test('ui r81 (#42 P4 step 3): a draft line’s cost centre and project in the UI’s own forms; one item per document said; the core’s refusals at the line, in words', async (t) => {
  const dl = await import('../src/lib/dimensions');
  const df = await import('../src/lib/draftForm');
  const ses = await import('../src/lib/session');
  const en = (k: string, p?: Record<string, string | number>) =>
    translate('en', k, p);
  type N81 = import('./sfc').TestNode;
  const flat = (n: N81 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const fire = (n: N81 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const press = async (n: N81 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const submit = async (m: Awaited<ReturnType<typeof mountApp>>) => {
    const form = allNodes(m.root).find((n) => n.tag === 'form');
    await (form?.props.onSubmit as ((e: unknown) => unknown) | undefined)?.({
      preventDefault() {},
    });
    for (let i = 0; i < 40; i++) await settle(2);
  };
  const fieldErr = (m: Awaited<ReturnType<typeof mountApp>>, f: string) =>
    flat(m.byTest('field-error').find((n) => n.props['data-field'] === f));
  const optionsOf = (n: N81 | undefined) =>
    (n ? allNodes(n) : [])
      .filter((x) => x.tag === 'option')
      .map((x) => String(x.props.value));
  const ours = (n: string) => /^R(74|79) /.test(n);

  // 1. What a line's pickers offer, from the real view: enabled leaves (not
  // r79's group nor its disabled centre); open, enabled projects (not r79's
  // closed or disabled one).
  const opts = dl.pickerOptions(
    dl.readDimensions(
      await api.view<Record<string, unknown>>(APPROVER_TOKEN, 'dimensions')
    )
  );
  t.deepEqual(
    [opts.costCenters.filter(ours), opts.projects.filter(ours)],
    [['R74 East (sample)', 'R79 North (sample)'], ['R74 Fit-out (sample)']],
    'the pickers offer enabled leaf centres and open, enabled projects only'
  );

  // 2. The bodies, the repeated-line check (lead r84: one item may be on
  // several lines that differ by cost centre or project, never repeating
  // both), the route's refusal at the line (no blank lines sent, so the
  // route's index maps back).
  const line = (
    o: Partial<import('../src/lib/draftForm').InvoiceLineForm>
  ) => ({
    ...df.emptyInvoiceLine(),
    ...o,
  });
  const invForm = {
    party: 'UI Eleven Customer',
    date: '2026-03-16',
    account: '',
    terms: '',
    items: [
      line({
        item: 'UI Eleven Service',
        rate: '10',
        costCenter: 'R74 East (sample)',
        project: 'R74 Fit-out (sample)',
      }),
      line({}),
      line({
        item: 'UI Eleven Service',
        rate: '5',
        costCenter: 'R79 North (sample)',
      }),
    ],
  };
  const twinForm = {
    ...invForm,
    items: [
      ...invForm.items,
      // Line 1's item, centre and project again (spaces aside).
      line({
        item: ' UI Eleven Service ',
        rate: '7',
        costCenter: ' R74 East (sample)',
        project: 'R74 Fit-out (sample) ',
      }),
      // Neither centre nor project, twice: the second one said.
      line({ item: 'UI Eleven Other', rate: '1' }),
      line({ item: 'UI Eleven Other', rate: '2' }),
    ],
  };
  t.deepEqual(
    [
      df.invoiceIssues(invForm),
      df.invoiceIssues(twinForm),
      (
        df.invoiceBody(invForm, 'sales', 'Demo Owner', 'r81-k-0001')
          .items as unknown[]
      ).map((i) => {
        const { costCenter, project } = i as Record<string, unknown>;
        return [costCenter ?? null, project ?? null];
      }),
      (
        df.journalBody(
          {
            date: '2026-03-16',
            userRemark: '',
            referenceNumber: '',
            lines: [
              {
                ...df.emptyLine(),
                account: 'A',
                debit: '1',
                costCenter: 'R74 East (sample)',
              },
              { ...df.emptyLine(), account: 'B', credit: '1', project: ' ' },
            ],
          },
          'Demo Owner',
          'r81-k-0002'
        ).lines as Record<string, unknown>[]
      ).map((l) => [l.costCenter ?? null, l.project ?? null]),
      df.serverIssues(
        {
          field: 'items[1].costCenter',
          reason: 'COST_CENTER_GROUP',
          coreCode: 'x',
        },
        [0, 2],
        'items',
        'the core’s words'
      ),
      df.serverIssues(
        { field: 'lines[0].project', reason: 'SOMETHING_NEW' },
        [3],
        'lines',
        'the core’s words'
      ),
    ],
    [
      [],
      [
        {
          field: 'items[3].item',
          key: 'draft.issue.itemTwice',
          params: { n: 1 },
        },
        {
          field: 'items[5].item',
          key: 'draft.issue.itemTwice',
          params: { n: 5 },
        },
      ],
      [
        ['R74 East (sample)', 'R74 Fit-out (sample)'],
        ['R79 North (sample)', null],
      ],
      [
        ['R74 East (sample)', null],
        [null, null],
      ],
      [
        {
          field: 'items[2].costCenter',
          key: 'dims.refused.group',
          message: 'the core’s words',
        },
      ],
      [{ field: 'lines[3].project', message: 'the core’s words' }],
    ],
    'one item on two lines of different cost centres: nothing said; a line repeating an earlier line’s item, centre and project said there (spaces aside), before saving; each line sends only the centre and project set; the route’s refusal lands on the page’s line, in words for a known code, else the core’s own'
  );

  // 3. Every DimensionError code the core gives is in words (a new code
  // fails here), in en, vi and pl.
  const codes = [
    ...fs
      .readFileSync(
        path.join(root, 'models/baseModels/CostCenter/dimensions.ts'),
        'utf8'
      )
      .matchAll(/new DimensionError\(\s*'([A-Z_]+)'/g),
  ].map((m) => m[1]);
  // Lead r88: core-dev-2's r86 (a8885085) adds five codes; their words
  // come first, so this holds whichever lands first. Every code the core
  // throws is worded; a worded code the core doesn't throw (yet) is one of
  // those five.
  const R88_CODES = [
    'COST_CENTER_UNKNOWN',
    'DEFAULT_COST_CENTER_DISABLED',
    'DEFAULT_COST_CENTER_GROUP',
    'DEFAULT_COST_CENTER_UNKNOWN',
    'PROJECT_UNKNOWN',
  ];
  t.deepEqual(
    [
      Object.keys(dl.DIMENSION_REFUSALS).filter(
        (c) => !codes.includes(c) && !R88_CODES.includes(c)
      ),
      R88_CODES.filter((c) => !(c in dl.DIMENSION_REFUSALS)),
      [...new Set(codes)].flatMap((c) => {
        const k = dl.dimensionRefusalKey(c);
        return !k
          ? [`${c}: no key`]
          : (['en', 'vi', 'pl'] as const)
              .filter((l) => !(k in TABLES[l]))
              .map((l) => `${c}: no ${l}`);
      }),
      (['en', 'vi', 'pl'] as const).flatMap((l) =>
        [
          'draft.col.costCenter',
          'draft.col.project',
          'draft.dims.costCenterDefault',
          'draft.dims.projectNone',
          'draft.issue.itemTwice',
        ]
          .filter((k) => !(k in TABLES[l]))
          .map((k) => `${l}: ${k}`)
      ),
    ],
    [[], [], [], []],
    'the core’s dimension codes, each in words in en, vi and pl (and r88’s five, before or after they land); the form’s new words too'
  );

  // 4. The journal entry form on the suite's server: the pickers; a centre
  // on the cash line refused by the core at that line, in words; then
  // saved, the expense line keeping its centre and project.
  ses.signIn(APPROVER_TOKEN, 'Demo Owner');
  const expense = (
    (await getFyo().db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  const sent: unknown[] = [];
  const mocks = {
    'lib/useApi': {
      api: {
        ...api,
        createDraft: (async (...a: Parameters<typeof api.createDraft>) => {
          sent.push(a[2]);
          return api.createDraft(...a);
        }) as typeof api.createDraft,
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const je = await mountApp(
    'NewJournalEntry.vue',
    '/new/journal-entry',
    {},
    mocks
  );
  await until(() => je.byTest('line-pick-cost-center').length === 2);
  const offered = [
    optionsOf(je.byTest('line-pick-cost-center')[0]),
    optionsOf(je.byTest('line-pick-project')[0]),
  ];
  const at = (id: string) => je.where('id', id)[0];
  fire(at('je-account-0'), expense);
  fire(at('je-debit-0'), '12.00');
  fire(at('je-0-cc'), 'R74 East (sample)');
  fire(at('je-0-pj'), 'R74 Fit-out (sample)');
  fire(at('je-account-1'), 'Cash');
  fire(at('je-credit-1'), '12.00');
  fire(at('je-1-cc'), 'R79 North (sample)');
  await submit(je);
  const refusedAt = [
    fieldErr(je, 'lines[1].costCenter'),
    je.byTest('draft-saved').length,
  ];
  fire(at('je-1-cc'), '');
  await submit(je);
  await until(() => je.byTest('draft-saved').length > 0);
  const jeName = String(
    (je.byTest('draft-saved')[0] &&
      flat(je.byTest('draft-saved')[0]).match(/JV-\d+|\S+-\d+/)?.[0]) ??
      ''
  );
  je.unmount();
  const jeRows = (await getFyo().db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'costCenter', 'project'],
    filters: { parent: jeName },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  t.deepEqual(
    [
      offered,
      refusedAt,
      (sent as Record<string, unknown>[]).map((b) =>
        (b.lines as Record<string, unknown>[]).map((l) => [
          l.costCenter ?? null,
          l.project ?? null,
        ])
      ),
      jeRows.map((r) => [r.account, r.costCenter ?? null, r.project ?? null]),
    ],
    [
      [
        ['', ...opts.costCenters],
        ['', ...opts.projects],
      ],
      [en('dims.refused.balanceSheet'), 0],
      [
        [
          ['R74 East (sample)', 'R74 Fit-out (sample)'],
          ['R79 North (sample)', null],
        ],
        [
          ['R74 East (sample)', 'R74 Fit-out (sample)'],
          [null, null],
        ],
      ],
      [
        [expense, 'R74 East (sample)', 'R74 Fit-out (sample)'],
        ['Cash', null, null],
      ],
    ],
    'journal entry: each line offers the centres and projects a line can take; a centre on the cash line refused by the core at that line, in words, nothing saved; then saved, the expense line keeping its centre and project'
  );

  // 5. The sales invoice form: the same item twice with the same (no)
  // centre and project said at the second line, nothing sent; then the two
  // lines on two cost centres: saved, each line with its own.
  const sentBefore = sent.length;
  const inv = await mountApp(
    'NewInvoice.vue',
    '/new/sales-invoice',
    { side: 'sales' },
    mocks
  );
  await until(() => inv.byTest('line-pick-cost-center').length === 1);
  const iat = (id: string) => inv.where('id', id)[0];
  fire(iat('inv-party'), 'UI Eleven Customer');
  fire(iat('inv-item-0'), 'UI Eleven Service');
  fire(iat('inv-rate-0'), '10');
  await press(inv.byTest('inv-add')[0]);
  fire(iat('inv-item-1'), 'UI Eleven Service');
  fire(iat('inv-rate-1'), '5');
  await submit(inv);
  const twice = [fieldErr(inv, 'items[1].item'), sent.length - sentBefore];
  fire(iat('inv-0-cc'), 'R74 East (sample)');
  fire(iat('inv-0-pj'), 'R74 Fit-out (sample)');
  fire(iat('inv-1-cc'), 'R79 North (sample)');
  await submit(inv);
  await until(() => inv.byTest('draft-saved').length > 0);
  const invSaid = flat(inv.byTest('draft-saved')[0]);
  inv.unmount();
  const invBody = sent[sent.length - 1] as Record<string, unknown>;
  const invRows = (await getFyo().db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'item', 'costCenter', 'project'],
    filters: { item: 'UI Eleven Service' },
  })) as Record<string, unknown>[];
  const savedInv = invRows.filter((r) => invSaid.includes(String(r.parent)));
  t.deepEqual(
    [
      twice,
      (invBody.items as Record<string, unknown>[]).map((i) => [
        i.item,
        i.costCenter ?? null,
        i.project ?? null,
      ]),
      savedInv
        .map((r) => [r.costCenter ?? null, r.project ?? null])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ],
    [
      [en('draft.issue.itemTwice', { n: 1 }), 0],
      [
        ['UI Eleven Service', 'R74 East (sample)', 'R74 Fit-out (sample)'],
        ['UI Eleven Service', 'R79 North (sample)', null],
      ],
      [
        ['R74 East (sample)', 'R74 Fit-out (sample)'],
        ['R79 North (sample)', null],
      ],
    ],
    'sales invoice: the same item again with the same (no) centre and project said at its line, nothing sent; on two cost centres, saved: one invoice, a line per centre, each with its own'
  );
  t.end();
});

test('ui r89 (#42): the order page shows each line’s cost centre and project, only what’s set (agent-dev’s r124 get_order lines)', async (t) => {
  // r74's and r79's centres and projects are on the suite's server. A sales
  // order with one item on two lines: one on R74 East + R74 Fit-out, one on
  // neither (lines of one item may differ by centre or project).
  const so = (await agentTool('create_draft_sales_order', {
    idempotencyKey: key('r89-so'),
    party: 'UI Eleven Customer',
    date: '2026-04-02',
    items: [
      {
        item: 'UI Eleven Service',
        quantity: 2,
        rate: '10.00',
        tax: null,
        costCenter: 'R74 East (sample)',
        project: 'R74 Fit-out (sample)',
      },
      { item: 'UI Eleven Service', quantity: 1, rate: '10.00', tax: null },
    ],
  })) as { name: string };
  const view = await api.view<{
    order: { lines: import('../src/lib/orders').OrderLine[] };
  }>(APPROVER_TOKEN, `order/${encodeURIComponent(so.name)}`);
  const od = await mountApp('OrderDetail.vue', `/orders/${so.name}`, {
    name: so.name,
  });
  try {
    for (let i = 0; i < 40 && od.byTest('order-line').length < 2; i++)
      await settle(2);
    const flat = (n: import('./sfc').TestNode) =>
      textOf(n).replace(/\s+/g, ' ').trim();
    const rows = od.byTest('order-line').map((r) => {
      const dims = allNodes(r).find(
        (n) => n.props['data-test'] === 'line-dimensions'
      );
      return dims ? flat(dims) : null;
    });
    t.deepEqual(
      [
        view.order.lines.map((l) => [l.costCenter ?? null, l.project ?? null]),
        rows,
      ],
      [
        [
          ['R74 East (sample)', 'R74 Fit-out (sample)'],
          [null, null],
        ],
        [
          `${translate('en', 'dims.costCenter', {
            name: 'R74 East (sample)',
          })} · ${translate('en', 'dims.project', {
            name: 'R74 Fit-out (sample)',
          })}`,
          null,
        ],
      ],
      `${so.name}: the view gives each line its centre and project (null when unset); the order page shows them under the line on both, nothing on the line with neither`
    );
  } finally {
    od.unmount();
  }
  t.end();
});

test('ui r81 (#42 P4 step 4): the P&L by cost centre or project, and the P&L and GL filtered by one, on the real views', async (t) => {
  const dl = await import('../src/lib/dimensions');
  const st = await import('../src/lib/statements');
  const ses = await import('../src/lib/session');
  type N4 = import('./sfc').TestNode;
  const flat = (n: N4 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const fire = (n: N4 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };

  // 1. The filter in the address: one "none set" at a time; a name and
  // "none set" of the same never together.
  const q0 = dl.dimensionQuery({
    costCenter: 'A',
    unassigned: 'costCenter',
    project: ' ',
    groupBy: 'x',
  });
  const q1 = dl.withDimensionSelect(
    { unassigned: 'project' },
    'costCenter',
    '@none'
  );
  const q2 = dl.withDimensionSelect(
    { costCenter: 'A', project: 'P' },
    'project',
    ''
  );
  const q3 = dl.withDimensionSelect(
    { unassigned: 'costCenter' },
    'costCenter',
    '=B'
  );
  t.deepEqual(
    [
      q0,
      q1,
      q2,
      q3,
      dl.dimensionSelectValue(q1, 'costCenter'),
      dl.dimensionSelectValue(q3, 'costCenter'),
      dl.dimensionSelectValue(q3, 'project'),
    ],
    [
      { costCenter: 'A' },
      { unassigned: 'costCenter' },
      { costCenter: 'A' },
      { costCenter: 'B' },
      '@none',
      '=B',
      '',
    ],
    'the filter: a name, or none set (one at a time: choosing it on one clears it on the other), or all'
  );

  // 2. Posted in September 2026 (synthetic): an expense on R74 East and
  // R74 Fit-out, one on R79 North, one with neither.
  const expense = (
    (await getFyo().db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  const postJe = async (
    date: string,
    amount: string,
    dims: Record<string, string>
  ) => {
    const d = await agentTool('create_draft_journal_entry', {
      idempotencyKey: key('r81-je'),
      date,
      userRemark: `r81 step 4 (synthetic) ${amount}`,
      lines: [
        { account: expense, debit: amount, ...dims },
        { account: 'Cash', credit: amount },
      ],
    });
    const name = String(d.name ?? d.journalEntry?.name);
    const asked = await agentTool('request_approval', {
      idempotencyKey: key('r81-ask'),
      schemaName: 'JournalEntry',
      name,
    });
    await api.decide(APPROVER_TOKEN, String(asked.approval.id), {
      decision: 'approve',
      approverId: 'R81 Owner',
      reason: 'checked (synthetic, r81)',
    });
    await agentTool('submit_document', {
      idempotencyKey: key('r81-post'),
      schemaName: 'JournalEntry',
      name,
    });
    return name;
  };
  await postJe('2026-09-10', '40.00', {
    costCenter: 'R74 East (sample)',
    project: 'R74 Fit-out (sample)',
  });
  await postJe('2026-09-11', '25.00', { costCenter: 'R79 North (sample)' });
  const FROM = '2026-09-01';
  const TO = '2026-09-30';

  // 3. The grouped P&L as the view gives it, read into the page's rows:
  // a column per centre, Unassigned, the total; each row's columns add up.
  const g = (
    await api.view<{
      profitAndLoss: import('../src/lib/statements').GroupedProfitAndLoss;
    }>(APPROVER_TOKEN, 'profit-and-loss', {
      from: FROM,
      to: TO,
      groupBy: 'costCenter',
    })
  ).profitAndLoss;
  const cols = st.groupedPlColumns(g);
  const rows = st.groupedPlRows(g);
  const sumOk = rows.every((r) => {
    const parts = r.values.slice(0, -1).map((v) => toUnits(v) ?? 0n);
    return (
      parts.reduce((a, b) => a + b, 0n) === (toUnits(r.values.at(-1)!) ?? 0n)
    );
  });
  const expRow = rows.find((r) => r.kind === 'account' && r.label === expense);
  const at = (name: string) => cols.findIndex((c) => c.label === name);
  t.deepEqual(
    [
      st.isGrouped(g),
      cols.filter((c) => c.plain).map((c) => c.label),
      cols.slice(-2).map((c) => [c.label, c.labelKey ?? false]),
      rows.every((r) => r.values.length === cols.length),
      sumOk,
      expRow
        ? [
            expRow.values[at('R74 East (sample)')],
            expRow.values[at('R79 North (sample)')],
          ]
        : null,
    ],
    [
      true,
      g.columns.filter((c) => c.key !== null).map((c) => c.key),
      [
        ['pl.unassigned', true],
        ['pl.total', true],
      ],
      true,
      true,
      ['40.00', '25.00'],
    ],
    'the grouped P&L: a column per cost centre found, Unassigned, the total; each row has every column, and they add up to the total; September’s two centres as posted'
  );

  // 4. The P&L page: by cost centre, only the dates are sent (no
  // periodicity, comparison, filter or CSV); the columns are the view's.
  ses.signIn(APPROVER_TOKEN, 'Demo Owner');
  const asked: Record<string, unknown>[] = [];
  const mocks = {
    'lib/useApi': {
      api: {
        ...api,
        view: (async (
          tk: string,
          n: string,
          q?: Record<string, string | undefined>
        ) => {
          if (n !== 'dimensions') asked.push({ view: n, ...q });
          return api.view(tk, n, q);
        }) as typeof api.view,
      },
      token: () => APPROVER_TOKEN,
      handleError: String,
    },
  };
  const strip = (o: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const plG = await mountApp(
    'ProfitAndLoss.vue',
    `/pl?from=${FROM}&to=${TO}&groupBy=costCenter`,
    {},
    mocks
  );
  await until(() => plG.byTest('pl-dim-column').length > 0);
  const groupedSeen = [
    strip(asked[asked.length - 1]),
    plG.byTest('pl-dim-column').map((n) => flat(n)),
    // #72 R1: the bar's Columns says by cost centre; no Compare with.
    plG.byTest('bar-columns')[0]?.props.value,
    plG.byTest('dim-filter').length,
    plG.byTest('pl-grouped-note').length,
    plG.byTest('bar-compare').length,
  ];
  plG.unmount();
  // Filtered by the group (its centres too), then "none set" chosen.
  const plF = await mountApp(
    'ProfitAndLoss.vue',
    `/pl?from=${FROM}&to=${TO}&costCenter=${encodeURIComponent(
      'R79 Group (sample)'
    )}`,
    {},
    mocks
  );
  await until(
    () =>
      plF.byTest('dim-filter-cost-center').length > 0 &&
      plF.byTest('pl-row').length > 0
  );
  const filteredSent = strip(asked[asked.length - 1]);
  const ccSelect = plF.byTest('dim-filter-cost-center')[0];
  const offered = allNodes(ccSelect)
    .filter((n) => n.tag === 'option')
    .map((n) => String(n.props.value))
    .filter((v) => !v.startsWith('=') || /^=R(74|79) /.test(v));
  const shownValue = ccSelect?.props.value;
  fire(ccSelect, '@none');
  for (let i = 0; i < 20; i++) await settle(2);
  const afterNone = plF.route().query;
  plF.unmount();
  t.deepEqual(
    [
      groupedSeen,
      filteredSent,
      offered,
      shownValue,
      [afterNone.costCenter, afterNone.unassigned],
    ],
    [
      [
        { view: 'profit-and-loss', from: FROM, to: TO, groupBy: 'costCenter' },
        g.columns.filter((c) => c.key !== null).map((c) => c.key),
        'costCenter',
        0,
        1,
        0,
      ],
      {
        view: 'profit-and-loss',
        from: FROM,
        to: TO,
        periodicity: 'none',
        costCenter: 'R79 Group (sample)',
      },
      [
        '',
        '@none',
        '=R74 East (sample)',
        '=R79 Group (sample)',
        '=R79 North (sample)',
        '=R79 Old (sample)',
      ],
      '=R79 Group (sample)',
      [undefined, 'costCenter'],
    ],
    'the P&L page: by cost centre it sends only the dates and shows the view’s columns (no periodicity, filter, comparison or CSV; Columns says by cost centre, #72), with a note; filtered, it sends the centre with one column (#72 R1, a group, disabled ones offered too); "none set" puts unassigned in the address'
  );

  // 5. The GL page: filtered by a centre and summed by centre; each line
  // shows its centre and project.
  const glPath = `/gl?from=${FROM}&to=${TO}&groupBy=costCenter&costCenter=${encodeURIComponent(
    'R74 East (sample)'
  )}`;
  const gl = await mountApp('GeneralLedger.vue', glPath, {}, mocks);
  await until(() => gl.byTest('gl-dim-row').length > 0);
  const glSent = strip(asked[asked.length - 1]);
  const dimRows = gl.byTest('gl-dim-row').map((r) => [
    r.props['data-key'],
    ...r.children
      .filter((c) => c.tag === 'td')
      .slice(1)
      .map((c) => flat(c)),
  ]);
  const ourLine = gl
    .byTest('gl-line')
    .find((r) =>
      flat(r).includes(
        translate('en', 'dims.costCenter', { name: 'R74 East (sample)' })
      )
    );
  gl.unmount();
  t.deepEqual(
    [
      [glSent.costCenter, glSent.groupBy],
      dimRows.map((r) => r[0]),
      Boolean(ourLine),
      ourLine
        ? flat(ourLine).includes(
            translate('en', 'dims.project', { name: 'R74 Fit-out (sample)' })
          )
        : false,
    ],
    [['R74 East (sample)', 'costCenter'], ['R74 East (sample)'], true, true],
    'the GL page: the filter and the sums by centre sent; the sums as the view gives them (filtered by the centre: that centre only); a line shows its centre and project'
  );
  t.end();
});

test('ui r124 (#72 R1/R2): every statement figure opens a ledger that adds up to it, on the suite’s server', async (t) => {
  const st = await import('../src/lib/statements');
  const rp = await import('../src/lib/reports');
  type LV = import('../src/lib/views').LedgerView;
  type N = import('./sfc').TestNode;
  const u = (v: string | undefined | null) => toUnits(v ?? '') ?? 0n;
  const ledgerOf = async (q: Record<string, string>) =>
    (await api.view<{ ledger: LV }>(APPROVER_TOKEN, 'ledger', q)).ledger;
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  /** A rendered link's target: its path and query. */
  const target = (n: N) => {
    const href = String(n.props.href ?? '');
    const [p, q = ''] = href.split('?');
    return { path: p, query: Object.fromEntries(new URLSearchParams(q)) };
  };

  // 1. The P&L by quarter against the previous year: every account's (and
  // a section total's root account's) figure in every column is its
  // ledger's movement for an expense, −movement for income, the ledger
  // opened with that column's query (VIEW.md, "Drill-down").
  const PL_Q = {
    from: '2026-01-01',
    to: '2026-12-31',
    periodicity: 'quarterly',
    compare: 'previousYear',
  };
  const pl = (
    await api.view<{
      profitAndLoss: import('../src/lib/statements').ProfitAndLoss;
    }>(APPROVER_TOKEN, 'profit-and-loss', PL_Q)
  ).profitAndLoss;
  const cols = st.plColumns(pl);
  const rows = st.plRows(pl);
  const plOff: string[] = [];
  let plChecked = 0;
  let expected = 0;
  let income = true;
  for (const r of rows) {
    if (r.account)
      for (let j = 0; j < cols.length; j++) {
        if (r.values[j] === '') continue;
        const link = st.ledgerLink(r.account, cols[j].ledger);
        if (!link) {
          plOff.push(`${r.account} ${cols[j].key}: no link`);
          continue;
        }
        expected++;
        const l = await ledgerOf(link.query);
        plChecked++;
        const fig = income ? -u(l.movement) : u(l.movement);
        if (fig !== u(r.values[j]))
          plOff.push(
            `${r.account} ${cols[j].key}: ${r.values[j]}, ledger ${l.movement}`
          );
      }
    if (r.label === 'pl.totalIncome') income = false;
  }
  t.deepEqual(
    [plChecked > 10, cols.every((c) => Boolean(c.ledger)), plOff],
    [true, true, []],
    `the P&L by quarter with the previous year: ${plChecked} figures, each its ledger’s movement (expense) or −movement (income) with its column’s query`
  );

  // 2. The P&L page, mounted with those settings: a link on every such
  // figure (none on net profit), each to that ledger.
  const plp = await mountApp(
    'ProfitAndLoss.vue',
    `/pl?${new URLSearchParams(PL_Q).toString()}`
  );
  try {
    await until(() => plp.byTest('pl-figure-link').length > 0);
    const links = plp.byTest('pl-figure-link');
    const netRow = plp
      .byTest('pl-row')
      .find((n) => n.props['data-kind'] === 'net');
    const firstAccount = rows.find((r) => r.account)!;
    const j0 = firstAccount.values.findIndex((v) => v !== '');
    t.deepEqual(
      [
        links.length,
        allNodes(netRow!).some(
          (n) => n.props['data-test'] === 'pl-figure-link'
        ),
        target(links[0]),
        plp.byTest('bar-columns')[0]?.props.value,
        plp.byTest('bar-compare')[0]?.props.value,
      ],
      [
        expected,
        false,
        st.ledgerLink(firstAccount.account, cols[j0].ledger, {
          via: 'pl',
          back: PL_Q,
        }),
        'quarterly',
        'previousYear',
      ],
      'the P&L page: one link per figure with an account (none on net profit), to its ledger; the bar shows the address'
    );
  } finally {
    plp.unmount();
  }

  // 3. By cost centre (September, r81's postings): each column's figure is
  // its ledger's movement with the column's centre, Unassigned too.
  const g = (
    await api.view<{
      profitAndLoss: import('../src/lib/statements').GroupedProfitAndLoss;
    }>(APPROVER_TOKEN, 'profit-and-loss', {
      from: '2026-09-01',
      to: '2026-09-30',
      groupBy: 'costCenter',
    })
  ).profitAndLoss;
  const gcols = st.groupedPlColumns(g);
  const grows = st.groupedPlRows(g);
  const gOff: string[] = [];
  let gChecked = 0;
  let gIncome = true;
  const queries = new Set<string>();
  for (const r of grows) {
    if (r.account)
      for (let j = 0; j < gcols.length; j++) {
        if (r.values[j] === '') continue;
        const link = st.ledgerLink(r.account, gcols[j].ledger);
        if (!link) {
          gOff.push(`${r.account} ${gcols[j].key}: no link`);
          continue;
        }
        queries.add(
          String(link.query.costCenter ?? link.query.unassigned ?? 'all')
        );
        const l = await ledgerOf(link.query);
        gChecked++;
        const fig = gIncome ? -u(l.movement) : u(l.movement);
        if (fig !== u(r.values[j]))
          gOff.push(
            `${r.account} ${gcols[j].key}: ${r.values[j]}, ledger ${l.movement}`
          );
      }
    if (r.label === 'pl.totalIncome') gIncome = false;
  }
  t.deepEqual(
    [
      gChecked > 0,
      ['R74 East (sample)', 'R79 North (sample)', 'costCenter', 'all'].every(
        (k) => queries.has(k)
      ),
      gOff,
    ],
    [true, true, []],
    `the P&L by cost centre: ${gChecked} figures, each its ledger’s movement for that centre (Unassigned: the rows with none; the total: all)`
  );

  // 4. The balance sheet at the year's end: an account's balance is its
  // ledger's closing balance from the period start (an asset) or
  // −closing (a liability or equity); the profit for the period is the
  // P&L its link opens.
  const bs = (
    await api.view<{
      balanceSheet: import('../src/lib/statements').BalanceSheet;
    }>(APPROVER_TOKEN, 'balance-sheet', { date: '2026-12-31' })
  ).balanceSheet;
  const bsOff: string[] = [];
  let bsChecked = 0;
  for (const [sec, sign] of [
    [bs.asset, 1n],
    [bs.liability, -1n],
    [bs.equity, -1n],
  ] as const)
    for (const a of sec.accounts) {
      const link = st.ledgerLink(a.account, bs.ledger);
      if (!link) {
        bsOff.push(`${a.account}: no link`);
        continue;
      }
      const l = await ledgerOf(link.query);
      bsChecked++;
      if (sign * u(l.closingBalance) !== u(a.balance))
        bsOff.push(`${a.account}: ${a.balance}, ledger ${l.closingBalance}`);
    }
  const profitRow = st
    .bsRows(bs)
    .find((r) => r.label === 'bs.profitForPeriod')!;
  const pLink = st.profitLink(profitRow.profit);
  const pl2 = pLink
    ? (
        await api.view<{
          profitAndLoss: import('../src/lib/statements').ProfitAndLoss;
        }>(APPROVER_TOKEN, 'profit-and-loss', pLink.query)
      ).profitAndLoss
    : null;
  t.deepEqual(
    [bsChecked > 3, bsOff, pLink?.path, pl2 ? pl2.netProfit.total : null],
    [true, [], '/pl', bs.equity.profitForPeriod],
    `the balance sheet: ${bsChecked} balances, each its ledger’s closing from the period start; the profit for the period opens the P&L that gives it`
  );

  // 5. The cash flow, one column: an account row's figure is −movement −
  // moved for its ledger (VIEW.md, r81).
  const cf = (
    await api.view<{ cashFlow: import('../src/lib/reports').CashFlow }>(
      APPROVER_TOKEN,
      'cash-flow',
      { from: '2026-01-01', to: '2026-12-31', periodicity: 'none' }
    )
  ).cashFlow;
  const cfOff: string[] = [];
  let cfChecked = 0;
  for (const line of [
    ...cf.operating.adjustments,
    ...cf.operating.workingCapital,
    ...cf.investing.lines,
    ...cf.financing.lines,
  ])
    for (const a of line.accounts) {
      const link = st.ledgerLink(a.account, cf.ledger);
      if (!link) {
        cfOff.push(`${a.account}: no link`);
        continue;
      }
      const l = await ledgerOf(link.query);
      cfChecked++;
      if (-u(l.movement) - u(a.moved?.total) !== u(a.total))
        cfOff.push(
          `${a.account}: ${a.total}, ledger ${l.movement}, moved ${a.moved?.total}`
        );
    }
  t.deepEqual(
    [cf.periods.length, rp.cfColumns(cf).length, cfChecked > 0, cfOff],
    [1, 1, true, []],
    `the cash flow in one column: ${cfChecked} account figures, each −movement − moved for its ledger`
  );

  // 6. The ledger page, opened from a P&L expense figure: it asks with the
  // statement's query, says it in a chip, and the chip's ✕ shows the whole
  // ledger.
  const expRow = rows.filter((r) => r.account).at(-1)!;
  const jt = cols.findIndex((c) => c.key === 'total');
  // Lead r130: opened from the P&L, with its query, so the way back is it.
  const plBack = { from: '2026-01-01', to: '2026-12-31', periodicity: 'none' };
  const eLink = st.ledgerLink(expRow.account, cols[jt].ledger, {
    via: 'pl',
    back: plBack,
  })!;
  const eLedger = await ledgerOf(
    Object.fromEntries(
      Object.entries(eLink.query).filter(
        ([k]) => !['via', 'back', 'figure'].includes(k)
      )
    )
  );
  const fmt = await import('../src/lib/format');
  const asked: Record<string, unknown>[] = [];
  const lp = await mountApp(
    'Ledger.vue',
    `/ledger?${new URLSearchParams(eLink.query).toString()}`,
    {},
    {
      'lib/useApi': {
        api: {
          ...api,
          view: ((
            tk: string,
            n: string,
            q?: Record<string, string | undefined>
          ) => {
            if (n === 'ledger') asked.push({ ...q });
            return api.view(tk, n, q);
          }) as typeof api.view,
        },
        token: () => APPROVER_TOKEN,
        handleError: String,
      },
    }
  );
  try {
    await until(() => lp.byTest('ledger-filters').length > 0);
    const parts = textOf(lp.byTest('ledger-filter-parts')[0]).replace(
      /\s+/g,
      ' '
    );
    const sent = asked[asked.length - 1];
    const backLink = lp.byTest('ledger-back')[0];
    // Lead r130 (S3 1, S3 2): the movement as the balance column says it,
    // and the way back to the P&L, for the same period.
    t.deepEqual(
      [
        parts.includes(
          translate('en', 'ledger.filter.movement', {
            amount: fmt.drcr(eLedger.movement),
          })
        ),
        /\b(Dr|Cr)\b/.test(parts),
        Object.keys(sent).filter((k) => ['via', 'back', 'figure'].includes(k)),
        backLink?.props.href,
        backLink?.props['data-via'],
        backLink && textOf(backLink).trim(),
      ],
      [
        true,
        true,
        [],
        `/pl?${new URLSearchParams(plBack).toString()}`,
        'pl',
        `← ${translate('en', 'pl.title')}`,
      ],
      `lead r130: the chip says the movement as the balance column does ("${fmt.drcr(
        eLedger.movement
      )}"); the view isn't asked the link's origin; "← Profit and loss" goes back to the same period`
    );
    const clear = lp.byTest('ledger-filters-clear')[0];
    (clear?.props.onClick as () => void)?.();
    for (let i = 0; i < 20; i++) await settle(2);
    const after = lp.route().query;
    t.deepEqual(
      [
        sent.closingEntries,
        sent.since,
        parts.includes('closing entries left out'),
        parts.includes('the start of the fiscal year'),
        parts.includes('movement in the period'),
        [after.closingEntries, after.since, after.account],
      ],
      [
        'excluded',
        'fiscalYear',
        true,
        true,
        true,
        [undefined, undefined, expRow.account],
      ],
      'the ledger from a P&L figure: asked with closing entries left out and the opening from the fiscal year, said in a chip with the movement; ✕ keeps the account and drops the statement’s query'
    );
  } finally {
    lp.unmount();
  }

  // Lead r130: a cash-flow figure's ledger says the figure as the cash flow
  // shows it, beside the movement; its way back is the cash flow.
  const cfAccount = [
    ...cf.operating.adjustments,
    ...cf.operating.workingCapital,
    ...cf.investing.lines,
    ...cf.financing.lines,
  ]
    .flatMap((line) => line.accounts)
    .find((a) => u(a.total) !== 0n)!;
  const cfBack = { from: '2026-01-01', to: '2026-12-31', periodicity: 'none' };
  const cLink = st.ledgerLink(cfAccount.account, cf.ledger, {
    via: 'cf',
    back: cfBack,
    figure: cfAccount.total,
  })!;
  const cp = await mountApp(
    'Ledger.vue',
    `/ledger?${new URLSearchParams(cLink.query).toString()}`,
    {}
  );
  try {
    await until(() => cp.byTest('ledger-filters').length > 0);
    const cparts = textOf(cp.byTest('ledger-filter-parts')[0]).replace(
      /\s+/g,
      ' '
    );
    const cBack = cp.byTest('ledger-back')[0];
    t.deepEqual(
      [
        cparts.includes(
          translate('en', 'ledger.filter.inCashFlow', {
            amount: fmt.amt(cfAccount.total),
          }).replace(/\s+/g, ' ')
        ),
        cBack?.props.href,
        cBack && textOf(cBack).trim(),
      ],
      [
        true,
        `/cf?${new URLSearchParams(cfBack).toString()}`,
        `← ${translate('en', 'cf.title')}`,
      ],
      `lead r130: from the cash flow (${
        cfAccount.account
      }): "(in the cash flow: ${fmt.amt(
        cfAccount.total
      )})" beside the movement; "← Cash flow statement" goes back`
    );
  } finally {
    cp.unmount();
  }

  /** A link's query as a comparable key: non-empty values, sorted. */
  const qKey = (q: Record<string, unknown>) =>
    JSON.stringify(
      Object.entries(q)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => [k, String(v)])
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    );
  const withoutOrigin = (q: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(q).filter(([k]) => !['via', 'back', 'figure'].includes(k))
    );

  // verifier-2 r24 Y5: the P&L by cost centre, mounted. The Unassigned
  // column's figures link to the ledger of the rows with no centre; that
  // ledger's chip says so, its movement is the figure, and its way back is
  // the same P&L. The whole year: September's postings all have a centre,
  // so its Unassigned figures are all 0.00.
  const G_Q = { from: '2026-01-01', to: '2026-12-31', groupBy: 'costCenter' };
  const gy = (
    await api.view<{
      profitAndLoss: import('../src/lib/statements').GroupedProfitAndLoss;
    }>(APPROVER_TOKEN, 'profit-and-loss', G_Q)
  ).profitAndLoss;
  const ycols = st.groupedPlColumns(gy);
  const yrows = st.groupedPlRows(gy);
  const jU = ycols.findIndex((c) => c.label === 'pl.unassigned');
  const wantU = new Map<string, { value: string; income: boolean }>();
  let uIncome = true;
  for (const r of yrows) {
    if (r.account && jU >= 0 && r.values[jU] !== '') {
      const l = st.ledgerLink(r.account, ycols[jU].ledger, {
        via: 'pl',
        back: G_Q,
      })!;
      wantU.set(qKey(l.query), { value: r.values[jU], income: uIncome });
    }
    if (r.label === 'pl.totalIncome') uIncome = false;
  }
  const gp = await mountApp(
    'ProfitAndLoss.vue',
    `/pl?${new URLSearchParams(G_Q).toString()}`
  );
  let uLink: { path: string; query: Record<string, string> } | undefined;
  try {
    await until(() =>
      gp
        .byTest('pl-figure-link')
        .some((n) => target(n).query.unassigned === 'costCenter')
    );
    const gotU = gp
      .byTest('pl-figure-link')
      .map(target)
      .filter((x) => x.query.unassigned === 'costCenter');
    // A figure that moves: a 0.00 one would match any empty ledger.
    uLink = gotU.find((x) => u(wantU.get(qKey(x.query))?.value) !== 0n);
    t.deepEqual(
      [
        jU >= 0,
        wantU.size > 0,
        gotU.map((x) => x.path).every((p) => p === '/ledger'),
        [...new Set(gotU.map((x) => qKey(x.query)))].sort(),
      ],
      [true, true, true, [...wantU.keys()].sort()],
      `verifier-2 r24 Y5: the P&L page by cost centre: ${gotU.length} Unassigned figures, each linking to its ledger of the rows with no centre (a total to its root’s), with the page as the way back`
    );
  } finally {
    gp.unmount();
  }
  const uWant = uLink ? wantU.get(qKey(uLink.query)) : undefined;
  t.ok(
    uWant,
    `verifier-2 r24 Y5: a non-zero Unassigned figure on the page links to one of the view's Unassigned ledgers`
  );
  if (uLink && uWant) {
    const uLedger = await ledgerOf(withoutOrigin(uLink.query));
    const up = await mountApp(
      'Ledger.vue',
      `/ledger?${new URLSearchParams(uLink.query).toString()}`,
      {}
    );
    try {
      await until(() => up.byTest('ledger-filters').length > 0);
      const uparts = textOf(up.byTest('ledger-filter-parts')[0]).replace(
        /\s+/g,
        ' '
      );
      const uBack = up.byTest('ledger-back')[0];
      t.deepEqual(
        [
          uparts.includes(translate('en', 'ledger.filter.noCostCenter')),
          (uWant.income ? -u(uLedger.movement) : u(uLedger.movement)) ===
            u(uWant.value),
          uBack?.props.href,
          uBack && textOf(uBack).trim(),
        ],
        [
          true,
          true,
          `/pl?${new URLSearchParams(G_Q).toString()}`,
          `← ${translate('en', 'pl.title')}`,
        ],
        `verifier-2 r24 Y5: the Unassigned ledger (${uLink.query.account}, ${uWant.value}) says "no cost centre", moves by the figure, and goes back to the P&L by cost centre`
      );
    } finally {
      up.unmount();
    }
  }

  // verifier-2 r24 Y6: the balance sheet compared with a date, mounted.
  // Every account's figure in either column links to its ledger with that
  // column's query; a comparative one's ledger closes, at the comparison
  // date, at that figure (an asset) or its negative.
  const BS_Q = {
    date: '2026-12-31',
    compare: 'date',
    compareDate: '2026-06-30',
  };
  const bsc = (
    await api.view<{
      balanceSheet: import('../src/lib/statements').BalanceSheet;
    }>(APPROVER_TOKEN, 'balance-sheet', {
      date: BS_Q.date,
      compareDate: BS_Q.compareDate,
    })
  ).balanceSheet;
  const wantBs = new Map<
    string,
    { value: string; sign: bigint; comparative: boolean }
  >();
  for (const [sec, sign] of [
    [bsc.asset, 1n],
    [bsc.liability, -1n],
    [bsc.equity, -1n],
  ] as const)
    for (const a of sec.accounts) {
      const cur = st.ledgerLink(a.account, bsc.ledger, {
        via: 'bs',
        back: BS_Q,
      });
      if (cur)
        wantBs.set(qKey(cur.query), {
          value: a.balance,
          sign,
          comparative: false,
        });
      const cmp = a.comparativeBalance
        ? st.ledgerLink(a.account, bsc.comparative?.ledger, {
            via: 'bs',
            back: BS_Q,
          })
        : null;
      if (cmp)
        wantBs.set(qKey(cmp.query), {
          value: a.comparativeBalance!,
          sign,
          comparative: true,
        });
    }
  const bsp = await mountApp(
    'BalanceSheet.vue',
    `/bs?${new URLSearchParams(BS_Q).toString()}`
  );
  try {
    await until(() => bsp.byTest('bs-figure-link').length > 0);
    const gotBs = bsp
      .byTest('bs-figure-link')
      .map(target)
      .filter((x) => x.path === '/ledger');
    const bsOff2: string[] = [];
    let cmpChecked = 0;
    for (const x of gotBs) {
      const w = wantBs.get(qKey(x.query));
      if (!w) {
        bsOff2.push(`${x.query.account}: not a column's link`);
        continue;
      }
      if (!w.comparative) continue;
      const l = await ledgerOf(withoutOrigin(x.query));
      cmpChecked++;
      if (w.sign * u(l.closingBalance) !== u(w.value))
        bsOff2.push(
          `${x.query.account} at ${x.query.to}: ${w.value}, ledger ${l.closingBalance}`
        );
    }
    t.deepEqual(
      [
        bsc.comparative?.date,
        bsc.comparative?.ledger?.to,
        [...new Set(gotBs.map((x) => qKey(x.query)))].length,
        cmpChecked > 3,
        bsOff2,
      ],
      [BS_Q.compareDate, BS_Q.compareDate, wantBs.size, true, []],
      `verifier-2 r24 Y6: the balance sheet against ${BS_Q.compareDate}, mounted: ${gotBs.length} account links, both columns (a total links to its root account’s ledger too); ${cmpChecked} comparative ledgers each close at their figure on the comparison date`
    );
  } finally {
    bsp.unmount();
  }
  t.end();
});

test('ui r124 (#72 R1/R2): the statement bar, the date field and the links, by case', async (t) => {
  const st = await import('../src/lib/statements');
  const fmt = await import('../src/lib/format');
  type N = import('./sfc').TestNode;
  const comp = (f: string) => path.join(root, 'ui/src/components', f);
  const fire = (
    n: N | undefined,
    ev: 'onInput' | 'onChange' | 'onBlur',
    value?: string
  ) => {
    const h = n?.props[ev];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)({ target: { value } });
  };

  // The model: a whole, real date; the link keeps the view's query whole.
  t.deepEqual(
    ['2026-12-31', '2026-02-30', '2026-1-31', '26-12-31', '2028-02-29', ''].map(
      fmt.isIsoDate
    ),
    [true, false, false, false, true, false],
    'isIsoDate: a whole, real date only'
  );
  // Lead r130: a link carries where it came from; the ledger's way back.
  const per = { from: '2026-01-01', to: '2026-03-31' };
  t.deepEqual(
    [
      st.ledgerLink('Cash', per, {
        via: 'cf',
        back: { from: '2026-01-01', periodicity: 'none', compare: '' },
        figure: '-190050.10',
      })?.query,
      st.ledgerLink('Sales', per, {
        via: 'pl',
        back: { to: '2026-03-31' },
        figure: '5.00',
      })?.query,
      st.ledgerBack(
        { via: 'pl', back: 'from=2026-01-01&periodicity=monthly' },
        per
      ),
      st.ledgerBack({ via: 'bs', back: 'date=2026-03-31' }, per),
      st.ledgerBack({ via: 'cf', back: '', figure: '-190050.10' }, per),
      st.ledgerBack({ via: 'cf', figure: '1e3' }, per).figure,
      st.ledgerBack({ via: 'pl', figure: '5.00' }, per).figure,
      st.ledgerBack({ via: 'toString' }, per),
      st.ledgerBack({}, per),
    ],
    [
      {
        account: 'Cash',
        ...per,
        via: 'cf',
        back: 'from=2026-01-01&periodicity=none',
        figure: '-190050.10',
      },
      { account: 'Sales', ...per, via: 'pl', back: 'to=2026-03-31' },
      {
        via: 'pl',
        to: {
          path: '/pl',
          query: { from: '2026-01-01', periodicity: 'monthly' },
        },
        figure: null,
      },
      {
        via: 'bs',
        to: { path: '/bs', query: { date: '2026-03-31' } },
        figure: null,
      },
      { via: 'cf', to: { path: '/cf', query: {} }, figure: '-190050.10' },
      null,
      null,
      { via: null, to: { path: '/tb', query: per }, figure: null },
      { via: null, to: { path: '/tb', query: per }, figure: null },
    ],
    'lead r130: the link carries via, back (the statement’s query, empty values dropped) and a cash flow’s figure only; the way back is that statement with its query; an unknown or inherited via, or none, is the trial balance; a figure only from a cash flow, only a decimal'
  );
  t.deepEqual(
    [
      st.ledgerLink('Sales', {
        from: '2026-01-01',
        to: '2026-03-31',
        closingEntries: 'excluded',
        since: 'fiscalYear',
        costCenter: 'Main',
      }),
      st.ledgerLink('', { from: '2026-01-01', to: '2026-03-31' }),
      st.ledgerLink('Sales', undefined),
      st.profitLink({
        from: '2026-01-01',
        to: '2026-12-31',
        periodicity: 'none',
        includeClosingEntries: 'true',
      }),
    ],
    [
      {
        path: '/ledger',
        query: {
          account: 'Sales',
          from: '2026-01-01',
          to: '2026-03-31',
          closingEntries: 'excluded',
          since: 'fiscalYear',
          costCenter: 'Main',
        },
      },
      null,
      null,
      {
        path: '/pl',
        query: {
          from: '2026-01-01',
          to: '2026-12-31',
          periodicity: 'none',
          includeClosingEntries: 'true',
        },
      },
    ],
    'ledgerLink: the account and the column’s whole query; nothing without an account or a query (a view before #72); profitLink: the P&L with its own query'
  );

  // The date field: a half-typed or impossible date isn't applied and,
  // once whole or left, says the form; a whole date is applied; picked too.
  const emitted: string[] = [];
  const df = await mountPage(comp('ui/DateField.vue'), {
    props: {
      id: 'c-df',
      modelValue: '2026-11-30',
      'onUpdate:modelValue': (v: string) => emitted.push(v),
    },
  });
  try {
    const input = () =>
      df.root &&
      allNodes(df.root).find(
        (n) => n.tag === 'input' && n.props.type === 'text'
      );
    const native = () =>
      allNodes(df.root).find(
        (n) => n.tag === 'input' && n.props.type === 'date'
      );
    fire(input(), 'onInput', '2026-12-3');
    await settle(2);
    const half = [emitted.length, df.byTest('field-error').length];
    fire(input(), 'onInput', '2026-02-30');
    await settle(2);
    const impossible = [
      emitted.length,
      textOf(df.byTest('field-error')[0] ?? ({ children: [] } as unknown as N)),
      input()?.props['aria-invalid'],
    ];
    fire(input(), 'onInput', '2026-12-31');
    await settle(2);
    fire(native(), 'onChange', '2026-10-01');
    await settle(2);
    t.deepEqual(
      [
        half,
        impossible,
        emitted,
        df.byTest('field-error').length,
        input()?.props.placeholder,
      ],
      [
        [0, 0],
        [0, 'Type the date as YYYY-MM-DD, for example 2026-12-31.', 'true'],
        ['2026-12-31', '2026-10-01'],
        0,
        'YYYY-MM-DD',
      ],
      'the date field: half typed, nothing applied or said; 2026-02-30 said, not applied; 2026-12-31 applied; picked 2026-10-01 applied'
    );
  } finally {
    df.unmount();
  }

  // The period: a whole date applies at once (no Show button); To before
  // From is said on To and not applied.
  const pp = await mountPage(comp('PeriodPicker.vue'), {
    props: { from: '2026-01-01', to: '2026-11-30' },
    route: '/pl?from=2026-01-01&to=2026-11-30',
  });
  try {
    const field = (id: string) =>
      allNodes(pp.root).find((n) => n.tag === 'input' && n.props.id === id);
    fire(field('period-to'), 'onInput', '2026-06-30');
    for (let i = 0; i < 10; i++) await settle(2);
    const applied = { ...pp.route().query };
    fire(field('period-from'), 'onInput', '2026-07-01');
    for (let i = 0; i < 10; i++) await settle(2);
    t.deepEqual(
      [
        applied.to,
        pp.route().query.from,
        textOf(
          pp.byTest('field-error')[0] ?? ({ children: [] } as unknown as N)
        ),
        allNodes(pp.root).some(
          (n) => n.tag === 'button' && n.props.type === 'submit'
        ),
      ],
      ['2026-06-30', '2026-01-01', 'To is before From.', false],
      'the period: To 2026-06-30 applied at once; From 2026-07-01 after it said on To and not applied; no Show button'
    );
  } finally {
    pp.unmount();
  }

  // The P&L page with a hand-made view: one column by default (asked as
  // none, no dates: the view's year to date shown), Columns and Compare
  // with go to the address at once, by cost centre drops the comparison.
  const asked: Record<string, unknown>[] = [];
  const view = {
    fromDate: '2026-01-01',
    toDate: '2026-12-06',
    periodicity: 'none',
    currency: 'USD',
    periods: [
      {
        label: '2026-01-01..2026-12-06',
        fromDate: '2026-01-01',
        toDate: '2026-12-06',
        ledger: {
          from: '2026-01-01',
          to: '2026-12-06',
          closingEntries: 'excluded',
          since: 'fiscalYear',
        },
      },
    ],
    ledger: {
      from: '2026-01-01',
      to: '2026-12-06',
      closingEntries: 'excluded',
      since: 'fiscalYear',
    },
    comparative: null,
    income: {
      accounts: [
        {
          account: 'Sales',
          parentAccount: null,
          rootType: 'Income',
          accountType: null,
          accountNumber: null,
          level: 0,
          isGroup: false,
          amounts: ['300.00'],
          total: '300.00',
        },
      ],
      total: { amounts: ['300.00'], total: '300.00' },
      totalAccount: 'Sales',
    },
    expense: {
      accounts: [
        {
          account: 'Rent',
          parentAccount: null,
          rootType: 'Expense',
          accountType: null,
          accountNumber: null,
          level: 0,
          isGroup: false,
          amounts: ['100.00'],
          total: '100.00',
        },
      ],
      total: { amounts: ['100.00'], total: '100.00' },
      totalAccount: null,
    },
    netProfit: { amounts: ['200.00'], total: '200.00' },
  };
  const pm = await mountPage(
    path.join(root, 'ui/src/pages/ProfitAndLoss.vue'),
    {
      route: '/pl',
      mocks: {
        'lib/useApi': {
          api: {
            view: async (
              _tk: string,
              n: string,
              q?: Record<string, unknown>
            ) => {
              if (n === 'profit-and-loss') {
                asked.push({ ...q });
                return { profitAndLoss: view };
              }
              return {};
            },
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    }
  );
  try {
    for (let i = 0; i < 20 && !pm.byTest('pl-row').length; i++) await settle(2);
    const first = asked[0];
    const fieldVal = (id: string) =>
      allNodes(pm.root).find((n) => n.tag === 'input' && n.props.id === id)
        ?.props.value;
    const hrefs = pm.byTest('pl-figure-link').map((n) => String(n.props.href));
    const shown = [fieldVal('pl-period-from'), fieldVal('pl-period-to')];
    const cells = pm
      .byTest('pl-row')
      .map((r) => r.children.filter((c) => c.tag === 'td').length);
    fire(pm.byTest('bar-columns')[0], 'onChange', 'monthly');
    for (let i = 0; i < 10; i++) await settle(2);
    const q1 = { ...pm.route().query };
    fire(pm.byTest('bar-compare')[0], 'onChange', 'previousYear');
    for (let i = 0; i < 10; i++) await settle(2);
    const q2 = { ...pm.route().query };
    fire(pm.byTest('bar-columns')[0], 'onChange', 'costCenter');
    for (let i = 0; i < 10; i++) await settle(2);
    const q3 = { ...pm.route().query };
    t.deepEqual(
      [
        [first.from, first.to, first.periodicity],
        shown,
        hrefs.length,
        hrefs.filter((h) => h.includes('account=Rent')).length,
        hrefs.some(
          (h) =>
            h.includes('account=Sales') &&
            h.includes('since=fiscalYear') &&
            h.includes('closingEntries=excluded')
        ),
        cells,
        pm.byTest('statement-frame')[0]?.props.role,
        [q1.periodicity, q1.groupBy],
        q2.compare,
        [q3.groupBy, q3.periodicity],
      ],
      [
        [undefined, undefined, 'none'],
        ['2026-01-01', '2026-12-06'],
        // One column (#72: not the period and Total, the same figure
        // twice): Sales, Rent, and the income total through Sales (its
        // root); not the expense total (no root), not net profit.
        3,
        1,
        true,
        [2, 2, 2, 2, 2],
        'region',
        ['monthly', undefined],
        'previousYear',
        ['costCenter', undefined],
      ],
      'the P&L page: one column (one figure per row), no dates asked (the view’s year to date shown); a link on each account figure and on the income total (its root), none on net profit; Columns and Compare with apply at once; by cost centre drops the periodicity'
    );
  } finally {
    pm.unmount();
  }

  // From the balance sheet's profit: the P&L counts closing entries, asks
  // for them and says so.
  const asked2: Record<string, unknown>[] = [];
  const pc = await mountPage(
    path.join(root, 'ui/src/pages/ProfitAndLoss.vue'),
    {
      route:
        '/pl?from=2026-01-01&to=2026-12-06&periodicity=none&includeClosingEntries=true',
      mocks: {
        'lib/useApi': {
          api: {
            view: async (
              _tk: string,
              n: string,
              q?: Record<string, unknown>
            ) => {
              if (n === 'profit-and-loss') asked2.push({ ...q });
              return n === 'profit-and-loss' ? { profitAndLoss: view } : {};
            },
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    }
  );
  try {
    for (let i = 0; i < 20 && !pc.byTest('pl-row').length; i++) await settle(2);
    t.deepEqual(
      [asked2[0]?.includeClosingEntries, pc.byTest('pl-with-closing').length],
      ['true', 1],
      'the P&L from the balance sheet’s profit: asks with closing entries and says it counts them'
    );
  } finally {
    pc.unmount();
  }

  // The cash flow, one column with a hand-made view: the tie-out in
  // figures; an account row's figures and the cash lines (one cash
  // account) open ledgers; line totals and net change don't.
  const amounts = (v: string) => ({ amounts: [v], total: v });
  const cfLedger = {
    from: '2026-01-01',
    to: '2026-12-06',
    closingEntries: 'excluded',
  };
  const cfView = (reconciles: boolean, cash: string[]) => ({
    fromDate: '2026-01-01',
    toDate: '2026-12-06',
    periodicity: 'none',
    method: 'indirect',
    currency: 'USD',
    periods: [
      {
        label: '2026-01-01..2026-12-06',
        fromDate: '2026-01-01',
        toDate: '2026-12-06',
        ledger: cfLedger,
      },
    ],
    ledger: cfLedger,
    comparative: null,
    operating: {
      netProfit: amounts('200.00'),
      adjustments: [],
      workingCapital: [
        {
          line: 'receivables',
          label: 'Trade receivables',
          ...amounts('-50.00'),
          accounts: [
            {
              account: 'Debtors',
              ...amounts('-50.00'),
              moved: amounts('0.00'),
            },
          ],
        },
      ],
      total: amounts('150.00'),
    },
    investing: { lines: [], total: amounts('0.00') },
    financing: { lines: [], total: amounts('0.00') },
    unclassified: { accounts: [], total: amounts('0.00') },
    netCashFromActivities: amounts('150.00'),
    exchangeEffect: amounts('0.00'),
    netChange: amounts('150.00'),
    openingCash: amounts('1000.00'),
    closingCash: amounts(reconciles ? '1150.00' : '1160.00'),
    reconciles,
    basis: {
      chart: 'Standard',
      cashAccounts: cash,
      accounts: [],
      unclassified: [],
      settings: [],
      closingEntries: [],
      revaluationEntries: [],
    },
  });
  const cfCase = async (reconciles: boolean, cash: string[]) => {
    const m = await mountPage(path.join(root, 'ui/src/pages/CashFlow.vue'), {
      route: '/cf',
      mocks: {
        'lib/useApi': {
          api: {
            view: async (_tk: string, n: string) =>
              n === 'cash-flow' ? { cashFlow: cfView(reconciles, cash) } : {},
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    try {
      for (let i = 0; i < 20 && !m.byTest('cf-row').length; i++)
        await settle(2);
      const hrefs = m.byTest('cf-figure-link').map((n) => String(n.props.href));
      return [
        m.text('cf-reconciles'),
        hrefs.filter((h) => h.includes('account=Debtors')).length,
        hrefs.filter((h) => h.includes('account=Cash')).length,
        hrefs.length,
        m.byTest('bar-columns')[0]?.props.value,
      ];
    } finally {
      m.unmount();
    }
  };
  t.deepEqual(
    [await cfCase(true, ['Cash']), await cfCase(false, ['Cash', 'Bank'])],
    [
      [
        'Cash at the start 1,000.00 + net change 150.00 = cash at the end 1,150.00, as the cash accounts say.',
        1,
        2,
        3,
        'none',
      ],
      [
        "Cash at the start 1,000.00 + net change 150.00 isn't the cash at the end, 1,160.00, that the cash accounts say. Check the classification below.",
        1,
        0,
        1,
        'none',
      ],
    ],
    'the cash flow: one column; the tie-out in figures (and when it doesn’t tie, said with what to check); an account row opens its ledger; the opening and closing cash open the cash account’s only when there is one'
  );

  // The balance sheet's bar: As at and the comparison apply at once.
  const bm = await mountPage(path.join(root, 'ui/src/pages/BalanceSheet.vue'), {
    route: '/bs?date=2026-11-30',
    mocks: {
      'lib/useApi': {
        api: { view: async () => ({ balanceSheet: null }) },
        token: () => 'tk',
        handleError: String,
      },
    },
  });
  try {
    const asAt = () =>
      allNodes(bm.root).find(
        (n) => n.tag === 'input' && n.props.id === 'bs-date'
      );
    fire(asAt(), 'onInput', '2026-10-31');
    for (let i = 0; i < 10; i++) await settle(2);
    const d = bm.route().query.date;
    fire(bm.byTest('bar-compare')[0], 'onChange', 'date');
    for (let i = 0; i < 10; i++) await settle(2);
    const cmpField = allNodes(bm.root).find(
      (n) => n.tag === 'input' && n.props.id === 'bs-compare-date'
    );
    fire(cmpField, 'onInput', '2025-10-31');
    for (let i = 0; i < 10; i++) await settle(2);
    t.deepEqual(
      [
        d,
        bm.route().query.compare,
        bm.route().query.compareDate,
        allNodes(bm.root)
          .filter((n) => n.tag === 'input' && n.props.type === 'text')
          .map((n) => n.props.id),
      ],
      ['2026-10-31', 'date', '2025-10-31', ['bs-date', 'bs-compare-date']],
      'the balance sheet: As at, compare with a date, and that date each apply at once; no period start to fill in (Product/UX)'
    );
  } finally {
    bm.unmount();
  }
  t.end();
});

test('ui r75 (#65 P1): the cashier sign-in refusals in words, pinned to the server', async (t) => {
  const cash = await import('../src/lib/cashiers');
  const co = await import('../src/lib/companies');
  // The codes the cashier routes and the company resolver give (HttpError /
  // CompanyError), and the agent tools' own (AgentErrorCode CASHIER_*).
  const codes = new Set<string>();
  for (const f of [
    'server/cashiers.ts',
    'server/routes/cashiers.ts',
    'server/companies.ts',
  ])
    for (const m of fs
      .readFileSync(path.join(root, f), 'utf8')
      .matchAll(/(?:HttpError|CompanyError)\(\s*\d+,\s*'([a-z_]+)'/g))
      if (/cashier|approver_fields/.test(m[1])) codes.add(m[1]);
  for (const m of fs
    .readFileSync(path.join(root, 'agent-tools/errors.ts'), 'utf8')
    .matchAll(/\| '(CASHIER_[A-Z_]+)'/g))
    codes.add(m[1]);
  t.deepEqual(
    [...codes].sort(),
    [
      'CASHIER_NOT_ALLOWED',
      'CASHIER_TOKEN_INVALID',
      'approver_fields',
      'cashier_fields',
      'cashier_id',
      'cashier_not_found',
      'cashier_revoked',
      'cashier_token_invalid',
    ],
    `the server's cashier codes read (${codes.size})`
  );
  t.deepEqual(
    [...codes].flatMap((c) => {
      const k = cash.cashierRefusalKey(c);
      return !k
        ? [`${c}: no key`]
        : (['en', 'vi', 'pl'] as const)
            .filter((l) => !(k in TABLES[l]))
            .map((l) => `${c}: no ${l}`);
    }),
    [],
    'every cashier refusal is in words, in en, vi and pl (a new code fails here)'
  );
  t.deepEqual(
    [
      co.COMPANY_REFUSALS.cashier_token_invalid,
      cash.cashierRefusalKey('CASHIER_TOKEN_INVALID'),
      cash.cashierRefusalKey('SOMETHING_ELSE'),
    ],
    ['cashiers.refused.tokenInvalid', 'cashiers.refused.tokenInvalid', null],
    'the resolver’s and the till’s invalid-token codes say the same; the company page knows it too; another code keeps the server’s words'
  );
  t.end();
});

test('ui r80 (#65 P3): the Cashiers page (new: the sign-in once; revoke), a cashier’s sign-in, and their menu: the till only', async (t) => {
  const ses = await import('../src/lib/session');
  const { when } = await import('../src/lib/format');
  const cash = await import('../src/lib/cashiers');
  const before = { token: ses.session.token, name: ses.session.name };
  // Storage that records what is written (the new sign-in must reach none).
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const written: string[] = [];
  const store = () => ({
    getItem: () => null,
    setItem: (k: string, v: string) => written.push(`${k}=${v}`),
    removeItem: () => undefined,
  });
  const stores = { sessionStorage: store(), localStorage: store() };
  const gs = globalThis as unknown as Record<string, unknown>;
  const storesBefore = {
    sessionStorage: gs.sessionStorage,
    localStorage: gs.localStorage,
  };
  Object.assign(gs, stores);
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      ...stores,
    };
  // A recording clipboard (Copy).
  const copied: string[] = [];
  const navBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      language: 'en',
      clipboard: { writeText: async (x: string) => void copied.push(x) },
    },
  });
  // The logs: a token printed anywhere would be seen.
  const logged: string[] = [];
  const consoleBefore = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
  };
  // Recorded and passed on (the test's own report goes through them too).
  for (const k of ['log', 'warn', 'error', 'info'] as const)
    console[k] = (...a: unknown[]) => {
      logged.push(a.map(String).join(' '));
      consoleBefore[k](...a);
    };
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  type N80 = import('./sfc').TestNode;
  const fire = (n: N80 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const flat = (n: N80 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const press = async (n: N80 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const submit = async (n: N80 | undefined) => {
    await (n?.props.onSubmit as ((e: unknown) => unknown) | undefined)?.({
      preventDefault() {},
    });
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const fieldErr = (m: Awaited<ReturnType<typeof mountApp>>, f: string) =>
    m.byTest('field-error').filter((n) => n.props['data-field'] === f);
  // The approver's cashier calls, recorded.
  const sent: [string, unknown[]][] = [];
  // The server's answers too (whether it sent the agent-token note).
  const answered: Record<string, unknown>[] = [];
  const rec = (name: 'newCashier' | 'revokeCashier') =>
    (async (...a: unknown[]) => {
      sent.push([name, a.slice(1)]);
      const out = await (api[name] as (...x: unknown[]) => Promise<unknown>)(
        ...a
      );
      answered.push(out as Record<string, unknown>);
      return out;
    }) as never;
  const mocks = {
    'lib/useApi': {
      api: {
        ...api,
        newCashier: rec('newCashier'),
        revokeCashier: rec('revokeCashier'),
      },
      token: () => APPROVER_TOKEN,
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
  const NAME = 'R80 Cashier (sample)';
  let tok = '';
  try {
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const listedBefore = (await api.cashiers(APPROVER_TOKEN)).cashiers;

    // 1. New cashier: no name and no reason said at their fields, nothing
    // sent; then sent with the approver's name and reason.
    const page = await mountApp('Cashiers.vue', '/till/cashiers', {}, mocks);
    await until(() => page.byTest('cashiers-new').length > 0);
    const byId = (id: string) => page.where('id', id)[0];
    await submit(page.byTest('cashiers-new')[0]);
    const empty = [
      fieldErr(page, 'fullName').length,
      fieldErr(page, 'reason').length,
      sent.length,
    ];
    fire(byId('cashiers-name'), 'Bad\u0007name');
    fire(byId('cashiers-reason'), 'r80: a new person at the counter');
    await submit(page.byTest('cashiers-new')[0]);
    const bad = [flat(fieldErr(page, 'fullName')[0]), sent.length];
    fire(byId('cashiers-name'), `  ${NAME}  `);
    const writtenBefore = written.length;
    await submit(page.byTest('cashiers-new')[0]);
    await until(() => page.byTest('cashiers-made').length > 0);
    tok = String(page.byTest('cashiers-token')[0]?.props.value ?? '');
    const who = tok ? await api.session(tok) : null;
    const made = (await api.cashiers(APPROVER_TOKEN)).cashiers.find(
      (c) => c.fullName === NAME
    );
    // verifier-2 r70: the server sends the note only for the one open
    // company's first live cashier (32145f1e); this suite has opened others,
    // so the page follows the answer: the note iff agentTokenNowRequired.
    const answer = answered[0] ?? {};
    const noteSent = answer.agentTokenNowRequired === true;
    t.deepEqual(
      [
        empty,
        bad,
        sent,
        cash.isCashierToken(tok),
        who?.role,
        who?.cashier?.fullName,
        page.byTest('cashiers-made')[0]?.props.role,
        flat(page.byTest('cashiers-made-once')[0]),
        [
          page.byTest('cashiers-agent-note').length,
          flat(page.byTest('cashiers-agent-note')[0]),
        ],
        page
          .byTest('cashiers-row')
          .some((r) => r.props['data-id'] === made?.id),
      ],
      [
        [1, 1, 0],
        [translate('en', 'cashiers.new.nameBad'), 0],
        [
          [
            'newCashier',
            [
              {
                approverId: 'Demo Owner',
                approverKind: 'human',
                reason: 'r80: a new person at the counter',
                fullName: NAME,
              },
            ],
          ],
        ],
        true,
        'cashier',
        NAME,
        'alertdialog',
        translate('en', 'cashiers.made.once'),
        noteSent
          ? [
              1,
              [
                translate('en', 'cashiers.agent.stepTitle'),
                translate('en', 'cashiers.agent.now'),
                translate('en', 'agentAccess.do.connect'),
              ].join(''),
            ]
          : [0, ''],
        true,
      ],
      'new cashier: no name, a control character or no reason said at the field, nothing sent; then sent with the approver’s name and reason; the sign-in shown once, in a dialog, "the only time"; it is that cashier’s; the connect-your-agent step iff the server sent agentTokenNowRequired; listed'
    );

    // 2. Copy copies it; nothing written to storage, the URL or the logs;
    // closing the dialog drops it; a new mount never has it.
    await press(page.byTest('cashiers-copy')[0]);
    const pieces = Array.from(
      { length: Math.max(tok.length - 11, 0) },
      (_, i) => tok.slice(i, i + 12)
    );
    const holdsPiece = (text: string) => pieces.some((x) => text.includes(x));
    const holdsTok = () =>
      page.byTest('cashiers-token').some((n) => n.props.value === tok) ||
      allNodes(testBody).some((n) => Object.values(n.props).includes(tok)) ||
      textOf(page.root).includes(tok);
    const shownNow = holdsTok();
    await press(page.byTest('cashiers-made-close')[0]);
    const afterClose = [
      page.byTest('cashiers-made').length,
      page.byTest('cashiers-token').length,
      holdsTok(),
    ];
    t.deepEqual(
      [
        shownNow,
        copied,
        written.slice(writtenBefore),
        written.some(holdsPiece),
        holdsPiece(decodeURIComponent(String(page.route().fullPath))),
        logged.some(holdsPiece),
        afterClose,
      ],
      [true, [tok], [], false, false, false, [0, 0, false]],
      'Copy copies it; no piece of it in storage, the URL or the logs; "I’ve saved it" closes the dialog and the page no longer holds it'
    );

    // 2b. The note as the server words it: shown with agentTokenNowRequired
    // (the one open company's first live cashier), never without it. The
    // answers stubbed (a made-up token, nothing created).
    const stubbedNote = async (extra: Record<string, unknown>) => {
      const m = await mountApp(
        'Cashiers.vue',
        '/till/cashiers',
        {},
        {
          'lib/useApi': {
            ...mocks['lib/useApi'],
            api: {
              ...api,
              newCashier: async () => ({
                cashier: {
                  id: 'CSH-0000abcd',
                  fullName: 'R80 Stub (sample)',
                  madeAt: null,
                  madeBy: 'Demo Owner',
                  revokedAt: null,
                  revokedBy: null,
                  revokeReason: null,
                },
                token: `pacioli-cashier-${'0f'.repeat(32)}`,
                ...extra,
              }),
              // lead r90: the agent hasn't sent its key (the step's case).
              agentAccess: async () => ({
                owner: true,
                company: {
                  id: 'main',
                  open: false,
                  count: 0,
                  firstAt: null,
                  last: null,
                  byReason: [],
                  keyInUseAt: null,
                  dismissedAt: null,
                  recent: [],
                },
              }),
            },
          },
        }
      );
      await until(() => m.byTest('cashiers-new').length > 0);
      fire(m.where('id', 'cashiers-name')[0], 'R80 Stub (sample)');
      fire(m.where('id', 'cashiers-reason')[0], 'r80: stub');
      await submit(m.byTest('cashiers-new')[0]);
      await until(() => m.byTest('cashiers-made').length > 0);
      // lead r90 (Product/UX S2 1): the dialog shows the sign-in only; the
      // step is on the page once "I've saved it" closes it.
      const inDialog = m.byTest('cashiers-agent-note').length;
      await press(m.byTest('cashiers-made-close')[0]);
      const note = m.byTest('cashiers-agent-note')[0];
      const out = [
        inDialog,
        m.byTest('cashiers-made').length,
        m.byTest('cashiers-agent-note').length,
        note
          ? allNodes(note)
              .filter((n) => n.tag === 'h2' || n.tag === 'p')
              .map(flat)
          : [],
        flat(m.byTest('cashiers-agent-connect')[0]),
        String(m.byTest('cashiers-agent-connect')[0]?.props.href ?? ''),
      ];
      m.unmount();
      return out;
    };
    // #68 P2: the step in words, with Connect your agent; lead r90: on the
    // page after the dialog.
    const agentStep = [
      translate('en', 'cashiers.agent.stepTitle'),
      translate('en', 'cashiers.agent.now'),
    ];
    t.deepEqual(
      [
        await stubbedNote({
          agentTokenNowRequired: true,
          agentTokenNote: AGENT_TOKEN_NOTE,
        }),
        await stubbedNote({ agentTokenNote: AGENT_TOKEN_NOTE }),
        await stubbedNote({}),
      ],
      [
        [
          0,
          0,
          1,
          agentStep,
          translate('en', 'agentAccess.do.connect'),
          '/agent-key',
        ],
        [0, 0, 0, [], '', ''],
        [0, 0, 0, [], '', ''],
      ],
      'the agent-token note (#68 P2, lead r90): never in the sign-in’s dialog; after "I’ve saved it", the page’s step in words, with Connect your agent (to /agent-key), when the server sends agentTokenNowRequired; not without the flag, nor when it sends nothing'
    );

    // 3. The menu by role, the till's owner-run line, the header.
    const navOf = async (route: string) => {
      const nav = await mountPage(
        path.join(root, 'ui/src/components/NavBar.vue'),
        { route }
      );
      const top = allNodes(nav.root)
        .filter((n) => n.tag === 'a' && n.props['data-nav'])
        .map((n) => String(n.props.href));
      const sub = nav
        .byTest('subnav')
        .flatMap((n) => allNodes(n))
        .filter((n) => n.tag === 'a')
        .map((n) => String(n.props.href));
      nav.unmount();
      return { top, sub };
    };
    const ownerRun = async () => {
      const m = await mountPage(
        path.join(root, 'ui/src/components/till/OwnerRunLine.vue'),
        {}
      );
      const n = m.byTest('till-owner-run').length;
      m.unmount();
      return n;
    };
    // What the shell asks for besides the session (the approver's only).
    const shellCalls: string[] = [];
    const shellApi = {
      ...api,
      companies: ((...a: Parameters<typeof api.companies>) => {
        shellCalls.push('companies');
        return api.companies(...a);
      }) as typeof api.companies,
      view: ((...a: unknown[]) => {
        shellCalls.push('view');
        return (api.view as (...x: unknown[]) => unknown)(...a);
      }) as typeof api.view,
    };
    const header = async () => {
      const app = await mountPage(path.join(root, 'ui/src/App.vue'), {
        route: '/till',
        mocks: {
          'lib/useApi': {
            api: shellApi,
            token: () => ses.session.token ?? '',
            handleError: String,
          },
          'lib/build': {
            checkBuild: async () => undefined,
            build: { newer: false },
          },
        },
      });
      await until(() => app.byTest('company').length > 0);
      for (let i = 0; i < 10; i++) await settle(2);
      const out = [
        flat(app.byTest('signed-in-as')[0]),
        ses.session.owner,
        [...shellCalls],
      ];
      app.unmount();
      return out;
    };
    const approverNav = await navOf('/till');
    const approverRun = await ownerRun();

    // 4. The cashier signs in with their own sign-in: no name asked; the
    // till opens, under their name.
    ses.signOut();
    const signin = await mountApp(
      'SignIn.vue',
      '/signin?next=/approvals',
      {},
      {
        'lib/useApi': {
          api,
          token: () => null,
          handleError: String,
        },
      }
    );
    await until(() => signin.where('id', 'signin-token').length > 0);
    fire(signin.where('id', 'signin-token')[0], tok);
    await settle();
    const asked = [
      signin.byTest('signin-cashier').length,
      signin.where('id', 'signin-name').length,
    ];
    const writtenAtSignIn = written.length;
    await submit(allNodes(signin.root).find((n) => n.tag === 'form'));
    await until(() => ses.session.token === tok);
    const landed = String(signin.route().fullPath);
    signin.unmount();
    const signedIn = [
      ses.session.role,
      ses.session.name,
      ses.session.cashier?.fullName,
      landed,
      written
        .slice(writtenAtSignIn)
        .map((w) => JSON.parse(w.slice(w.indexOf('=') + 1)))
        .map((v) => [v.role, v.name, v.cashier?.fullName]),
    ];
    const cashierNav = await navOf('/till');
    const cashierRun = await ownerRun();
    const cashierHeader = await header();
    t.deepEqual(
      [asked, signedIn],
      [
        [1, 0],
        ['cashier', NAME, NAME, '/till', [['cashier', NAME, NAME]]],
      ],
      'sign-in with a cashier’s: no name asked (said instead); signed in as the cashier, under their name; a page they can’t open (next=/approvals) gives the till'
    );
    t.deepEqual(
      [
        approverNav.sub,
        approverNav.top.length > 1,
        cashierNav,
        approverRun,
        cashierRun,
        cashierHeader,
      ],
      [
        ['/till', '/till/close', '/till/sessions', '/till/cashiers'],
        true,
        { top: ['/till'], sub: ['/till', '/till/close', '/till/sessions'] },
        1,
        0,
        [translate('en', 'app.signedInAsCashier', { name: NAME }), false, []],
      ],
      'the menu: the approver’s has Cashiers; a cashier’s is the till only (Sell, Close, Sessions); "anyone at it can approve" for the approver only; the header names the cashier; the shell asks a cashier’s session for nothing else (the approver’s companies and company view would be refused)'
    );

    // 5. Where a cashier may go (the router's guard): the till's pages only.
    t.deepEqual(
      [
        '/till',
        '/till/close',
        '/till/sessions',
        '/till/sessions/TS-0001',
        '/till/cashiers',
        '/',
        '/approvals',
        '/companies',
        '/till-x',
      ].map(cash.cashierMayOpen),
      [true, true, true, true, false, false, false, false, false],
      'a cashier reaches the till, its closing and its sessions; not Cashiers, nor anything else'
    );
    const src = (f: string) =>
      fs.readFileSync(path.join(root, 'ui', 'src', f), 'utf8');
    t.ok(
      /if \(session\.role === 'cashier' && !cashierMayOpen\(to\.path\)\) \{\s*return \{ name: 'till' \};/.test(
        src('router.ts')
      ) &&
        (() => {
          // In handleError: after a refused token signs out, before the
          // server's own words.
          const u = src('lib/useApi.ts');
          const at = u.search(
            /const words = cashierRefusalKey\(err\.code\);\s*if \(words\) return `\$\{t\(words\)\} \(\$\{err\.code\}\)`;/
          );
          return (
            at > u.indexOf('if (isTokenRefusal(err))') &&
            u.indexOf('if (isTokenRefusal(err))') > 0 &&
            at < u.indexOf('return `${err.code}: ${err.message}`')
          );
        })(),
      'the guard sends a cashier anywhere else to the till (router.ts imports every page, so read); a cashier refusal in words wherever handleError says it'
    );

    // 6. Revoke: asked with a reason (none: said, nothing sent); then the
    // sign-in is refused from the next request; the sign-in page says so.
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');
    const page2 = await mountApp('Cashiers.vue', '/till/cashiers', {}, mocks);
    await until(() => page2.byTest('cashiers-row').length > 0);
    const row = () =>
      page2.byTest('cashiers-row').find((r) => r.props['data-id'] === made?.id);
    const revokeBtn = allNodes(row()!).find(
      (n) => n.props['data-test'] === 'cashiers-revoke'
    );
    await press(revokeBtn);
    const sentBefore = sent.length;
    await press(page2.byTest('cashiers-revoke-send')[0]);
    const noReason = [
      fieldErr(page2, 'revokeReason').length,
      sent.length - sentBefore,
    ];
    fire(page2.where('id', 'cashiers-revoke-reason')[0], 'r80: left the shop');
    await press(page2.byTest('cashiers-revoke-send')[0]);
    await until(() => page2.byTest('cashiers-notice').length > 0);
    const notice = flat(page2.byTest('cashiers-notice')[0]);
    const state = flat(
      allNodes(row()!).find((n) => n.props['data-test'] === 'cashiers-state')
    );
    const listedNow = (await api.cashiers(APPROVER_TOKEN)).cashiers;
    const gone = listedNow.find((c) => c.id === made?.id);
    // Each revoked cashier's empty actions cell is left out: this one, and
    // any an earlier test revoked on the suite's server (r103's at 390).
    const revokedListed = listedNow.filter((c) => c.revokedAt).length;
    const stillRevocable = allNodes(row()!).some(
      (n) => n.props['data-test'] === 'cashiers-revoke'
    );
    // On a phone (cards): each cell labelled; the revoked one's empty
    // actions cell left out, nothing that holds something.
    const cards = cardsOf(page2.byTest('cashiers-table')[0], 'cashiers-row');
    const cardsSaid = [
      cards.classes.includes('tbl-cards'),
      cards.unlabelled,
      cards.leftOut,
      cards.leftOutFull,
    ];
    const refused = await api.session(tok).then(
      () => 'accepted',
      (e: unknown) =>
        e instanceof ApiError ? `${e.status} ${e.code}` : String(e)
    );
    page2.unmount();
    ses.signOut();
    const again = await mountApp(
      'SignIn.vue',
      '/signin',
      {},
      {
        'lib/useApi': { api, token: () => null, handleError: String },
      }
    );
    await until(() => again.where('id', 'signin-token').length > 0);
    fire(again.where('id', 'signin-token')[0], tok);
    await submit(allNodes(again.root).find((n) => n.tag === 'form'));
    await until(() => again.byTest('signin-error').length > 0);
    const refusedSaid = flat(again.byTest('signin-error')[0]);
    again.unmount();
    t.deepEqual(
      [
        noReason,
        sent.slice(sentBefore),
        notice,
        state,
        [gone?.revokedBy, gone?.revokeReason],
        [revokeBtn ? 1 : 0, stillRevocable],
        cardsSaid,
        refused,
        refusedSaid,
        ses.session.token,
        revokedListed >= 1,
      ],
      [
        [1, 0],
        [
          [
            'revokeCashier',
            [
              made?.id,
              {
                approverId: 'Demo Owner',
                approverKind: 'human',
                reason: 'r80: left the shop',
              },
            ],
          ],
        ],
        translate('en', 'cashiers.revoked', { name: NAME }),
        translate('en', 'cashiers.revokedAt', {
          at: when(gone?.revokedAt ?? null),
          by: 'Demo Owner',
          reason: 'r80: left the shop',
        }),
        ['Demo Owner', 'r80: left the shop'],
        [1, false],
        [true, 0, revokedListed, 0],
        '401 cashier_token_invalid',
        translate('en', 'cashiers.refused.tokenInvalid'),
        null,
        true,
      ],
      'revoke: asked first; no reason said, nothing sent; then sent with the approver’s name and reason; listed as revoked, by whom and why (on a phone, no empty actions); the sign-in refused from then on, in words on the sign-in page'
    );
  } finally {
    for (const k of ['log', 'warn', 'error', 'info'] as const)
      console[k] = consoleBefore[k];
    if (navBefore) Object.defineProperty(globalThis, 'navigator', navBefore);
    else delete (globalThis as { navigator?: unknown }).navigator;
    ses.signOut();
    if (before.token) ses.signIn(before.token, before.name);
    if (!hadWindow) delete g.window;
    for (const [k, v] of Object.entries(storesBefore))
      if (v === undefined) delete gs[k];
      else gs[k] = v;
  }
  t.end();
});

test('ui r84 (#65 P3 items 4–5): a cashier’s own sessions at the till, their name on each, the approver kept from selling in one; the batch drafted by the cashier, named', async (t) => {
  const ses = await import('../src/lib/session');
  const cash = await import('../src/lib/cashiers');
  const tl = await import('../src/lib/till');
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const { tillWaitOf } = await import('../src/lib/tillWait');
  const vue = await import('vue');
  // #79 (lead r115): the real handleError, its router a stand-in that
  // records where it sends the page (the real router imports every page).
  // Loaded as a module of its own (Module#load, not require: a page left
  // mounted by an earlier test would have the page mock answer require);
  // the router's cache entry is put back after.
  const { Module } = await import('module');
  const routerPath = require.resolve('../src/router');
  const useApiPath = require.resolve('../src/lib/useApi');
  const cachedRouter = require.cache[routerPath];
  const pushes: unknown[] = [];
  require.cache[routerPath] = {
    id: routerPath,
    filename: routerPath,
    loaded: true,
    exports: {
      router: {
        push: async (to: unknown) => {
          pushes.push(to);
        },
      },
    },
  } as unknown as NodeJS.Module;
  let realUseApi: typeof import('../src/lib/useApi');
  try {
    const m = new Module(useApiPath) as InstanceType<typeof Module> & {
      load(f: string): void;
    };
    m.filename = useApiPath;
    m.paths = (
      Module as unknown as { _nodeModulePaths(d: string): string[] }
    )._nodeModulePaths(path.dirname(useApiPath));
    m.load(useApiPath);
    realUseApi = m.exports as typeof import('../src/lib/useApi');
  } finally {
    if (cachedRouter) require.cache[routerPath] = cachedRouter;
    else delete require.cache[routerPath];
  }
  t.equal(
    realUseApi.api !== api && typeof realUseApi.handleError === 'function',
    true,
    'the real useApi, not a page mock'
  );
  const before = { token: ses.session.token, name: ses.session.name };
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  const flat = (n: import('./sfc').TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  type M84 = Awaited<ReturnType<typeof mountApp>>;
  const as = (tk: string) => ({
    'lib/useApi': {
      api,
      token: () => tk,
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  });

  // 1. The words keyed on details.reason (lead r82): the server's reasons
  // (agent-tools/till/tillCashier.ts) are the map's keys; a write's code or
  // a view's FORBIDDEN both say them; nothing else is taken for one.
  const serverReasons = [
    ...read('agent-tools/till/tillCashier.ts').matchAll(
      /reason: '(TILL_[A-Z_]+)'/g
    ),
  ].map((m) => m[1]);
  const view403 = new ApiError(
    403,
    'FORBIDDEN',
    'Till session TS-1 was opened by another cashier',
    { reason: 'TILL_SESSION_NOT_YOURS', session: 'TS-1' }
  );
  const write403 = new ApiError(403, 'SESSION_CASHIER_ONLY', 'x', {
    reason: 'TILL_SESSION_CASHIER_ONLY',
  });
  const useApiSrc = read('ui/src/lib/useApi.ts');
  t.deepEqual(
    [
      [...new Set(serverReasons)].sort(),
      Object.keys(cash.TILL_REASONS).sort(),
      tillRefusalText(view403),
      tillRefusalText(write403),
      cash.tillReason({ reason: 'toString' }),
      cash.tillReason({ reason: 'OTHER' }),
      cash.tillReason(null),
      // The page-wide handler says them too (a till view on any page: the
      // session page's load), and asks before the refused-token check
      // (#79: a till view's FORBIDDEN is never a refused token).
      /const wait = tillWaitOf\(err\);\s*if \(wait\) return wait\.words;\s*if \(isTokenRefusal\(err\)\)/.test(
        useApiSrc
      ),
      [
        'cashier:CSH-0a1b2c3d',
        'till:cashier:CSH-0a1b2c3d',
        'cashier:CSH-0A1B2C3D',
        'Demo Owner',
        'till:Demo Owner',
        null,
      ].map((w) => cash.cashierIdOf(w)),
    ],
    [
      ['TILL_SESSION_CASHIER_ONLY', 'TILL_SESSION_NOT_YOURS'],
      ['TILL_SESSION_CASHIER_ONLY', 'TILL_SESSION_NOT_YOURS'],
      // #79 (Product/UX r111 S3): the words only, no code in brackets.
      translate('en', 'till.refusal.SESSION_NOT_YOURS'),
      translate('en', 'till.refusal.SESSION_CASHIER_ONLY'),
      null,
      null,
      null,
      true,
      ['CSH-0a1b2c3d', 'CSH-0a1b2c3d', null, null, null, null],
    ],
    'the till’s two cashier refusals said by details.reason (the server’s), from a write or a view, on the till pages and every page; a cashier’s id read from draftedBy and requestedBy only'
  );
  // #73 (lead r111, verifier-2 r109 note 3): "not yours" by who opened the
  // session (details.openedBy, agent r138): the owner, or another cashier;
  // a receipt of an invoice that is no till sale (session null, no
  // openedBy) its own words; anything else another cashier's, as before.
  const notYours = (details: Record<string, unknown>) =>
    new ApiError(403, 'FORBIDDEN', 'x', {
      reason: 'TILL_SESSION_NOT_YOURS',
      ...details,
    });
  const notYoursWrite = new ApiError(403, 'SESSION_NOT_YOURS', 'x', {
    reason: 'TILL_SESSION_NOT_YOURS',
    session: 'TS-1',
    openedBy: 'owner',
  });
  // #79: the words only (the code stays a data attribute on the page).
  const said = (k: string) => translate('en', k);
  t.deepEqual(
    [
      tillRefusalText(notYours({ session: 'TS-1', openedBy: 'owner' })),
      tillRefusalText(notYoursWrite),
      tillRefusalText(notYours({ session: 'TS-1', openedBy: 'cashier' })),
      tillRefusalText(notYours({ session: null })),
      tillRefusalText(notYours({ session: 'TS-1' })),
      tillRefusalText(notYours({ session: null, openedBy: 'cashier' })),
      tillRefusalText(notYours({ session: 'TS-1', openedBy: 'someone' })),
      cash.tillReasonKey({
        reason: 'TILL_SESSION_CASHIER_ONLY',
        openedBy: 'owner',
      }),
      cash.tillReasonKey({ reason: 'OTHER', openedBy: 'owner' }),
      cash.tillReasonKey(null),
      /const wait = tillWaitOf\(err\);\s*if \(wait\) return wait\.words;/.test(
        read('ui/src/lib/useTillSend.ts')
      ),
    ],
    [
      said('till.refusal.SESSION_NOT_YOURS_OWNER'),
      said('till.refusal.SESSION_NOT_YOURS_OWNER'),
      said('till.refusal.SESSION_NOT_YOURS'),
      said('till.refusal.NOT_A_TILL_SALE'),
      said('till.refusal.SESSION_NOT_YOURS'),
      said('till.refusal.SESSION_NOT_YOURS'),
      said('till.refusal.SESSION_NOT_YOURS'),
      'till.refusal.SESSION_CASHIER_ONLY',
      null,
      null,
      true,
    ],
    'not yours: the owner’s session says the owner (from a view or a write); another cashier’s as before; a receipt of no till sale says so; without openedBy, or an unknown one, another cashier’s words'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      [
        'till.refusal.SESSION_NOT_YOURS_OWNER',
        'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW',
        'till.refusal.NOT_A_TILL_SALE',
        'till.wait.retry',
        'till.wait.toTill',
      ].filter((k) => !(k in TABLES[lang])),
      [],
      `${lang}: the owner’s case (at the till and on the session’s page), the receipt’s, Try again and Go to the till in words`
    );
  // Lead r118 (Product/UX): the words as asked.
  t.deepEqual(
    [
      translate('en', 'till.refusal.SESSION_NOT_YOURS_OWNER').endsWith(
        ' Ask the owner to close it and approve its closing, then open your own.'
      ),
      translate('en', 'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW'),
      translate('en', 'till.wait.toTill'),
    ],
    [
      true,
      'The owner opened this session: a cashier sees only the sessions they opened.',
      'Go to the till',
    ],
    'lead r118: at the till, the owner must close the session and approve its closing; on the session’s page, a cashier sees only the sessions they opened; Go to the till'
  );

  // 2. Two cashiers of the suite's company, A and B (revoked at the end).
  const act = (reason: string) => ({
    approverId: 'Demo Owner',
    approverKind: 'human' as const,
    reason,
  });
  const A = await api.newCashier(APPROVER_TOKEN, {
    fullName: 'R84 Cashier A (sample)',
    ...act('r84: the till test'),
  });
  const B = await api.newCashier(APPROVER_TOKEN, {
    fullName: 'R84 Cashier B (sample)',
    ...act('r84: the till test'),
  });
  const asA = () =>
    ses.signIn(A.token, A.cashier.fullName, 'cashier', {
      id: A.cashier.id,
      fullName: A.cashier.fullName,
    });
  const asB = () =>
    ses.signIn(B.token, B.cashier.fullName, 'cashier', {
      id: B.cashier.id,
      fullName: B.cashier.fullName,
    });
  const asOwner = () => ses.signIn(APPROVER_TOKEN, 'Demo Owner');
  const mounted: M84[] = [];
  const mount = async (...a: Parameters<typeof mountApp>) => {
    const m = await mountApp(...a);
    mounted.push(m);
    return m;
  };
  // #79 (lead r115, Product/UX r111 S3): a till's refusal on a page is a
  // wait: the warn tone, its words, Try again, the reason kept as a data
  // attribute only (no code in brackets), and no error box.
  const waitOf = (m: { root: import('./sfc').TestNode }) => {
    const nodes = allNodes(m.root);
    const box = nodes.find((n) => n.props['data-test'] === 'till-wait');
    return {
      tone: box?.props['data-tone'] ?? null,
      reason: box?.props['data-reason'] ?? null,
      words: box ? flat(allNodes(box).find((n) => n.tag === 'p')) : null,
      // Try again (reads again), or, on a session's own page, a link to
      // the till (lead r118: reading it again can't help there).
      action: box
        ? allNodes(box).some((n) => n.props['data-test'] === 'till-wait-retry')
          ? 'retry'
          : allNodes(box).some(
              (n) => n.props['data-test'] === 'till-wait-to-till'
            )
          ? 'to-till'
          : null
        : null,
      bracketed: /\((TILL_|SESSION_)[A-Z_]+\)/.test(flat(m.root)),
      errors: nodes.filter((n) => n.props['data-tone'] === 'error').length,
    };
  };
  const waitIs = (
    k: string,
    action: 'retry' | 'to-till' | null = 'retry',
    reason = 'TILL_SESSION_NOT_YOURS'
  ) => ({
    tone: 'warn',
    reason,
    words: translate('en', k),
    action,
    bracketed: false,
    errors: 0,
  });
  try {
    // A opens the suite's till (one of the smallest coin: counted at zero
    // it is short, so the closing has a batch). The name typed is ignored.
    const till84 = (
      await api.view<{ tills: import('../src/lib/till').Till[] }>(
        APPROVER_TOKEN,
        'tills'
      )
    ).tills[0];
    // #58's session on this till waits for its batch (closing requested);
    // a till opens again once it posts: approved and posted here.
    const waiting = (
      await api.view<{ sessions: import('../src/lib/till').TillSessionRow[] }>(
        APPROVER_TOKEN,
        'till-sessions',
        {}
      )
    ).sessions.filter(
      (x) =>
        x.till === till84.name &&
        (x.status === 'closingRequested' || x.status === 'approved') &&
        x.batch
    );
    for (const w of waiting) {
      if (w.status === 'closingRequested')
        await api.decide(APPROVER_TOKEN, String(w.batch), {
          decision: 'approve',
          approverId: 'R84 Second Approver (sample)',
          approverKind: 'human',
          reason: 'r84: the earlier till test’s session, so the till opens',
        });
      await api.postBatch(APPROVER_TOKEN, String(w.batch), 'Demo Owner');
    }
    const free = till84.openSession;
    const S = (
      await api.till.open(A.token, {
        idempotencyKey: tl.tillKey('open'),
        openedBy: 'Typed By The Page',
        openingCount: tl.countBody(till84.denominations, {
          [till84.denominations[till84.denominations.length - 1]]: '1',
        }),
      })
    ).session.name;
    const seen = (
      await api.view<{ session: import('../src/lib/till').TillSession }>(
        APPROVER_TOKEN,
        `till-sessions/${S}`
      )
    ).session;
    t.deepEqual(
      [free, seen.cashier, seen.cashierLogin],
      [null, A.cashier.fullName, A.cashier.id],
      `A’s session ${S}: the server names A, not what the page sent`
    );

    // 3. The approver: the list and the till mark A's session as a
    // cashier's sign-in; the till offers no sale or return in it.
    asOwner();
    const list = await mount('TillSessions.vue', '/till/sessions');
    await until(() => list.where('data-session', S).length > 0);
    const rowA = list.where('data-session', S)[0];
    const cellA = rowA
      ? allNodes(rowA).find(
          (n) => n.props['data-test'] === 'till-session-cashier'
        )
      : undefined;
    const marks = list.byTest('cashier-mark');
    const ownerRows = list
      .byTest('till-session-row')
      .filter((r) => r.props['data-session'] !== S);
    const till = await mount('Till.vue', '/till');
    await until(() => till.byTest('till-cashier-only').length > 0);
    t.deepEqual(
      [
        flat(cellA),
        marks.map((m) => m.props['data-login']),
        ownerRows.length > 0,
        flat(till.byTest('till-cashier-only')[0]),
        till.where('id', 'till-scan').length,
        till.byTest('till-keys').length,
        flat(till.byTest('till-session-line')[0]).includes(
          translate('en', 'till.signInMark')
        ),
        till.byTest('till-to-close').length,
      ],
      [
        `${A.cashier.fullName}${translate('en', 'till.signInMark')}`,
        [A.cashier.id],
        true,
        translate('en', 'till.cashierOnly', { name: A.cashier.fullName }),
        0,
        0,
        true,
        1,
      ],
      'the approver: A’s session named with A’s sign-in marked (only there); at the till, A’s session says only A sells in it: no scan, no keys, closing still offered'
    );

    // 4. B: their own sessions only (none); the till's open session is A's,
    // said in words; a page that asks for it is refused the same way.
    asB();
    const listB = await mount(
      'TillSessions.vue',
      '/till/sessions',
      {},
      as(B.token)
    );
    await until(() => listB.byTest('till-sessions-none').length > 0);
    const tillB = await mount('Till.vue', '/till', {}, as(B.token));
    await until(() =>
      flat(tillB.root).includes(
        translate('en', 'till.refusal.SESSION_NOT_YOURS')
      )
    );
    t.deepEqual(
      [
        listB.byTest('till-session-row').length,
        flat(listB.byTest('till-sessions-intro')[0]),
        listB.byTest('cashier-mark').length,
        waitOf(tillB),
        tillB.where('id', 'till-scan').length,
      ],
      [
        0,
        translate('en', 'till.sessions.introCashier'),
        0,
        waitIs('till.refusal.SESSION_NOT_YOURS'),
        0,
      ],
      'cashier B: no session of theirs, said as theirs; the till’s open session is another cashier’s, said in words (a wait in the warn tone with Try again, the reason a data attribute, no code in brackets, no error)'
    );

    // 5. A: their session; the till sells for them; closing goes to their
    // session's page, never the approval (a cashier doesn't open those).
    asA();
    const listA = await mount(
      'TillSessions.vue',
      '/till/sessions',
      {},
      as(A.token)
    );
    await until(() => listA.byTest('till-session-row').length > 0);
    const tillA = await mount('Till.vue', '/till', {}, as(A.token));
    await until(() => tillA.where('id', 'till-scan').length > 0);
    // Lead r85: a cashier's return of a posted sale that isn't a till sale
    // is the unknown invoice's NOT_FOUND (agent-dev's r122b), said in the
    // return form in words with the number. The approver's view finds it.
    const nonTill = (
      (await getFyo().db.getAllRaw('SalesInvoice', {
        fields: [
          'name',
          'submitted',
          'cancelled',
          'tillSession',
          'returnAgainst',
        ],
      })) as Record<string, unknown>[]
    ).find(
      (r) =>
        Number(r.submitted) &&
        !Number(r.cancelled) &&
        !r.tillSession &&
        !r.returnAgainst
    )?.name as string | undefined;
    const approverSees = nonTill
      ? await api
          .view<{ source: { invoice: string } }>(
            APPROVER_TOKEN,
            'till-return-source',
            { session: S, invoice: nonTill }
          )
          .then((x) => x.source.invoice)
          .catch((e: unknown) => String(e))
      : null;
    const typed = tillA.where('id', 'till-return-invoice')[0];
    for (const h of [typed?.props.onInput, typed?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value: nonTill } });
    await settle(2);
    const lookForm = allNodes(tillA.byTest('till-return')[0]!).find(
      (n) => n.tag === 'form'
    );
    await (lookForm?.props.onSubmit as (e: unknown) => unknown)?.({
      preventDefault() {},
    });
    await until(() => tillA.byTest('till-return-lookup-error').length > 0);
    t.deepEqual(
      [
        Boolean(nonTill),
        approverSees,
        flat(tillA.byTest('till-return-lookup-error')[0]),
      ],
      [
        true,
        nonTill,
        `${translate('en', 'till.return.notFound', {
          invoice: String(nonTill),
        })} (NOT_FOUND)`,
      ],
      `cashier A asks to take back ${nonTill}, a posted sale not made at the till: the return form says no till sale of that number, in words (the approver’s lookup finds it)`
    );
    const used: string[] = [];
    const recorded = new Proxy(api, {
      get(target, prop: string) {
        const v = (target as unknown as Record<string, unknown>)[prop];
        if (prop === 'till' && v && typeof v === 'object')
          return new Proxy(v as object, {
            get(t2, p2: string) {
              const f = (t2 as Record<string, unknown>)[p2];
              return typeof f === 'function'
                ? (...a: unknown[]) => {
                    used.push(`till.${p2}`);
                    return (f as (...x: unknown[]) => unknown).apply(t2, a);
                  }
                : f;
            },
          });
        return typeof v === 'function'
          ? (...a: unknown[]) => {
              used.push(prop);
              return (v as (...x: unknown[]) => unknown).apply(target, a);
            }
          : v;
      },
    });
    const withA = {
      'lib/useApi': { ...as(A.token)['lib/useApi'], api: recorded },
    };
    const close = await mount(
      'TillClose.vue',
      `/till/close?session=${S}`,
      {},
      withA
    );
    await until(() => close.byTest('till-close-form').length > 0);
    void (
      close.byTest('till-close-form')[0]?.props.onSubmit as (
        e: unknown
      ) => unknown
    )?.({ preventDefault() {} });
    await until(() => close.byTest('till-close-send').length > 0);
    await close.click('till-close-send');
    void (
      close.byTest('till-close-confirm-send')[0]?.props.onClick as (
        e: unknown
      ) => unknown
    )?.({});
    await until(() => close.route().name === 'till-session');
    const to = close.route();
    const page = await mount(
      'TillSession.vue',
      `/till/sessions/${S}`,
      { name: S },
      withA
    );
    await until(() => page.byTest('till-session-batch').length > 0);
    const closedS = (
      await api.view<{ session: import('../src/lib/till').TillSession }>(
        APPROVER_TOKEN,
        `till-sessions/${S}`
      )
    ).session;
    const listA2 = await mount(
      'TillSessions.vue',
      '/till/sessions',
      {},
      as(A.token)
    );
    await until(() => listA2.byTest('till-session-batch').length > 0);
    t.deepEqual(
      [
        listA.byTest('till-session-row').map((r) => r.props['data-session']),
        tillA.byTest('till-cashier-only').length,
        [to.name, to.params.name],
        closedS.closedByLogin,
        closedS.closedBy,
        /^APB-/.test(String(closedS.batch)),
        page.byTest('till-session-batch')[0]?.tag,
        flat(page.byTest('till-session-batch')[0]),
        listA2.byTest('till-session-batch').map((n) => n.tag),
        page.byTest('till-session-again').length,
        page.byTest('cashier-mark').length,
        used.filter((u) => /getBatch|decide|postBatch|approval/i.test(u)),
      ],
      [
        [S],
        0,
        ['till-session', S],
        A.cashier.id,
        A.cashier.fullName,
        true,
        'span',
        String(closedS.batch),
        ['span'],
        0,
        0,
        [],
      ],
      'cashier A: their own session only; the till sells for them; closed, it goes to their session’s page (its batch named, not linked; nothing asked again; no batch read), closed in A’s name'
    );

    // 6. The approver: the batch is drafted by A, named on its page and in
    // the list; the session page marks who opened and who closed it.
    asOwner();
    const batchId = String(closedS.batch);
    const b = (await api.getBatchItems(APPROVER_TOKEN, batchId)).batch;
    const bp = await mount('BatchDetail.vue', `/a/${batchId}`, { id: batchId });
    const named = translate('en', 'own.draftedByCashier', {
      name: A.cashier.fullName,
    });
    await until(() => flat(bp.byTest('drafted-by')[0]) === named);
    const al = await mount('ApprovalList.vue', '/approvals');
    await until(() => al.where('data-id', batchId).length > 0);
    await until(() =>
      flat(al.where('data-id', batchId)[0]).includes(A.cashier.fullName)
    );
    const sp = await mount('TillSession.vue', `/till/sessions/${S}`, {
      name: S,
    });
    await until(() => sp.byTest('cashier-mark').length > 1);
    const { cashierName } = await import('../src/lib/cashierNames');
    cashierName('cashier:CSH-00000000');
    await settle(4);
    t.deepEqual(
      [
        b.draftedBy,
        b.requestedBy,
        flat(bp.byTest('drafted-by')[0]),
        // Lead r86 (agent-dev's r123b): the stored request reason names who
        // closed it (A, by name and id), shown as stored; `cashier:<id>`
        // is nowhere on the page.
        b.requestReason,
        flat(bp.root).includes(b.requestReason),
        flat(bp.root).split(`cashier:${A.cashier.id}`).length - 1,
        b.requestReason.split(`cashier:${A.cashier.id}`).length - 1,
        flat(al.where('data-id', batchId)[0]).includes(
          translate('en', 'own.draftedAtTill')
        ),
        flat(al.where('data-id', batchId)[0]).split('cashier:').length - 1,
        // verifier-2 r73: the phone's card layout says the same (lead r87:
        // with the new reason, no `cashier:` there either).
        ((c) => [
          c.includes(A.cashier.fullName),
          c.includes(translate('en', 'own.draftedAtTill')),
          c.split('cashier:').length - 1,
          c.includes(b.requestReason),
        ])(
          flat(
            (al.byTest('list-cards')[0]?.children ?? []).find((li) =>
              flat(li).includes(batchId)
            )
          )
        ),
        sp.byTest('cashier-mark').map((m) => m.props['data-login']),
        sp.byTest('till-session-batch')[0]?.tag,
        cashierName('cashier:CSH-00000000'),
        cashierName('Demo Owner'),
      ],
      [
        `cashier:${A.cashier.id}`,
        `till:cashier:${A.cashier.id}`,
        named,
        `Till session ${S}, closed by ${A.cashier.fullName} (${A.cashier.id})`,
        true,
        0,
        0,
        true,
        0,
        [true, true, 0, true],
        [A.cashier.id, A.cashier.id],
        'a',
        translate('en', 'cashiers.someone'),
        null,
      ],
      'the approver: the batch drafted by cashier:<id>, said with A’s name on its page and in the list, its table and its cards; its stored request reason names A, who closed it, by name and id (never cashier:<id>), on the page and the card; A marked as opener and closer; an id not listed: “a cashier”; anyone else as before'
    );

    // 7. Approved: the decision's record names A as the drafter too.
    await api.decide(APPROVER_TOKEN, batchId, {
      decision: 'approve',
      approverId: 'Demo Owner',
      approverKind: 'human',
      reason: 'r84: the cashier’s closing checked',
    });
    const bp2 = await mount('BatchDetail.vue', `/a/${batchId}`, {
      id: batchId,
    });
    await until(() => bp2.byTest('decision-drafted-by').length > 0);
    t.deepEqual(
      [
        flat(bp2.byTest('decision-drafted-by')[0]),
        bp2.byTest('decision-self-approved').length,
      ],
      [named, 0],
      'approved by the owner: the record says A drafted it (not a self-approval)'
    );
    await api.postBatch(APPROVER_TOKEN, batchId, 'Demo Owner');

    // 7. #73 (lead r111): the owner opens the till; B, a cashier, is told
    // the owner opened it (details.openedBy 'owner', agent r138), not
    // another cashier. Then the owner closes it, counted as opened.
    asOwner();
    const opening = tl.countBody(till84.denominations, {
      [till84.denominations[till84.denominations.length - 1]]: '1',
    });
    const O = (
      await api.till.open(APPROVER_TOKEN, {
        idempotencyKey: tl.tillKey('open'),
        openedBy: 'Demo Owner',
        openingCount: opening,
      })
    ).session.name;
    // The owner's close, counted as opened: its batch (if any) approved by
    // a second approver and posted, so the till opens again.
    let closedO = false;
    const closeO = async () => {
      closedO = true;
      asOwner();
      const closing = { closingCount: opening };
      const pv = (await api.till.closePreview(APPROVER_TOKEN, O, closing))
        .preview;
      const shut = await api.till.close(APPROVER_TOKEN, O, {
        ...closing,
        idempotencyKey: tl.tillKey('close'),
        closedBy: 'Demo Owner',
        expectedDifference: pv.difference,
      });
      if (shut.batch) {
        await api.decide(APPROVER_TOKEN, shut.batch.id, {
          decision: 'approve',
          approverId: 'R111 Second Approver (sample)',
          approverKind: 'human',
          reason: 'r111: the owner’s test session, closed',
        });
        await api.postBatch(APPROVER_TOKEN, shut.batch.id, 'Demo Owner');
      }
    };
    try {
      asB();
      const tillO = await mount('Till.vue', '/till', {}, as(B.token));
      await until(() => tillO.byTest('till-wait').length > 0);
      t.deepEqual(
        [
          waitOf(tillO),
          flat(tillO.root).includes(
            translate('en', 'till.refusal.SESSION_NOT_YOURS')
          ),
          tillO.where('id', 'till-scan').length,
        ],
        [waitIs('till.refusal.SESSION_NOT_YOURS_OWNER'), false, 0],
        `cashier B at the till while the owner’s session ${O} is open: the owner opened it, said in words (a wait in the warn tone with Try again, the reason a data attribute, no code in brackets); not “another cashier”; no scan`
      );

      // 8. #79 (lead r115, verifier-2 r83's note): a till view's refusal
      // is a 403 FORBIDDEN with details.reason and no field, which
      // isTokenRefusal takes for a refused token; it never is one. The real
      // handleError, given the server's own answer to B asking for the
      // owner's session: B stays signed in, is sent nowhere, and is told
      // the owner's words. Before #79 it signed B out.
      const sessionRead = (tk: string) =>
        api.view(tk, `till-sessions/${encodeURIComponent(O)}`).then(
          () => null,
          (e: unknown) => e
        );
      const shape = (e: unknown) =>
        e instanceof ApiError
          ? [
              e.status,
              e.code,
              (e.details as { reason?: unknown } | undefined)?.reason ?? null,
              isTokenRefusal(e),
            ]
          : String(e);
      const refused = await sessionRead(B.token);
      asB();
      pushes.length = 0;
      const said79 = realUseApi.handleError(refused);
      t.deepEqual(
        [
          shape(refused),
          said79,
          ses.session.token === B.token,
          ses.session.role,
          pushes.slice(),
        ],
        [
          [403, 'FORBIDDEN', 'TILL_SESSION_NOT_YOURS', true],
          translate('en', 'till.refusal.SESSION_NOT_YOURS_OWNER'),
          true,
          'cashier',
          [],
        ],
        `#79: the server’s refusal of the owner’s session ${O} to B (403 FORBIDDEN, details.reason, what isTokenRefusal alone takes for a refused token): the real handleError keeps B signed in, sends them nowhere, and says the owner’s words, without the code`
      );

      // The session's page, as B, through useLoad and the real handleError
      // (#/till/sessions/<the owner's>): a wait, still signed in.
      const realApi = {
        'lib/useApi': { ...realUseApi, api, token: () => B.token },
      };
      asB();
      pushes.length = 0;
      const pageO = await mount(
        'TillSession.vue',
        `/till/sessions/${O}`,
        { name: O },
        realApi
      );
      await until(() => pageO.byTest('till-wait').length > 0);
      const toTill = pageO.byTest('till-wait-to-till')[0];
      const waitO = waitOf(pageO);
      const hrefO = toTill?.props.href;
      await pageO.click('till-wait-to-till');
      t.deepEqual(
        [
          waitO,
          hrefO,
          pageO.route().name,
          ses.session.token === B.token,
          pushes.slice(),
        ],
        [
          waitIs('till.refusal.SESSION_NOT_YOURS_OWNER_VIEW', 'to-till'),
          '/till',
          'till',
          true,
          [],
        ],
        `#79 (lead r118): B opens the owner’s session ${O} by its address: a wait (warn tone, the reason a data attribute, no code) saying a cashier sees only the sessions they opened, with “Go to the till” (to the till page, not Try again); still signed in, not sent to sign-in`
      );

      // The receipt print page: B asks for the receipt of a sale that isn't
      // a till sale (the server's own refusal, session null): a wait too.
      const handed79: number[] = [];
      const Stub79 = vue.defineComponent({
        props: ['bytes', 'title'],
        setup(p) {
          return () => {
            if (p.bytes) handed79.push((p.bytes as Uint8Array).length);
            return vue.h('i', { 'data-test': 'stub-print' });
          };
        },
      });
      const receiptRefused = await api
        .view(B.token, `till-receipt/${encodeURIComponent(String(nonTill))}`)
        .then(
          () => null,
          (e: unknown) => e
        );
      asB();
      pushes.length = 0;
      const rp79 = mountSfc(
        path.join(root, 'ui/src/components/till/ReceiptPrint.vue'),
        {
          receipt: {
            pdf: `/api/view/till-receipt/${encodeURIComponent(
              String(nonTill)
            )}`,
          },
        },
        {
          '../PdfPrint.vue': { default: Stub79 },
          '../../lib/useApi': { ...realUseApi, api, token: () => B.token },
        }
      );
      try {
        rp79.click('till-print');
        await until(() => rp79.byTest('till-wait') !== null);
        t.deepEqual(
          [
            Boolean(nonTill),
            shape(receiptRefused),
            receiptRefused instanceof ApiError &&
            receiptRefused.details &&
            typeof receiptRefused.details === 'object' &&
            'session' in receiptRefused.details
              ? (receiptRefused.details as { session: unknown }).session
              : 'none',
            waitOf(rp79),
            handed79,
            ses.session.token === B.token,
            pushes.slice(),
          ],
          [
            true,
            [403, 'FORBIDDEN', 'TILL_SESSION_NOT_YOURS', true],
            null,
            waitIs('till.refusal.NOT_A_TILL_SALE', null),
            [],
            true,
            [],
          ],
          `#79: the receipt page, B asking for ${String(
            nonTill
          )} (no till sale): the server’s refusal, said as a wait in the receipt’s words; nothing printed; B still signed in`
        );
      } finally {
        rp79.unmount();
      }

      // Try again reads the till again: once the owner has closed the
      // session, B is led on to open their own (Product/UX r111 S3).
      asB();
      pushes.length = 0;
      const tillR = await mount('Till.vue', '/till', {}, realApi);
      await until(() => tillR.byTest('till-wait').length > 0);
      const waitBefore = waitOf(tillR);
      await closeO();
      asB();
      await tillR.click('till-wait-retry');
      await until(() => tillR.byTest('till-open-send').length > 0);
      t.deepEqual(
        [
          waitBefore,
          tillR.byTest('till-wait').length,
          tillR.byTest('till-open').length,
          tillR.byTest('till-open-send').length,
          ses.session.token === B.token,
          pushes.slice(),
        ],
        [waitIs('till.refusal.SESSION_NOT_YOURS_OWNER'), 0, 1, 1, true, []],
        `#79: Try again after the owner closed ${O}: the wait goes, and B is shown the form to open their own session`
      );

      // A refused token still signs out (isTokenRefusal, unchanged): a key
      // that was never issued, and a cashier's revoked key.
      const C = await api.newCashier(APPROVER_TOKEN, {
        fullName: 'R115 Cashier C (sample)',
        ...act('r115: a key revoked for the test'),
      });
      await api.revokeCashier(
        APPROVER_TOKEN,
        C.cashier.id,
        act('r115: a key revoked for the test')
      );
      const outs: unknown[] = [];
      for (const [tk, signIn] of [
        ['pacioli-r115-not-a-key', asB],
        [
          C.token,
          () =>
            ses.signIn(C.token, C.cashier.fullName, 'cashier', {
              id: C.cashier.id,
              fullName: C.cashier.fullName,
            }),
        ],
      ] as const) {
        const e = await api.view(tk, 'tills').then(
          () => null,
          (x: unknown) => x
        );
        signIn();
        pushes.length = 0;
        realUseApi.handleError(e);
        outs.push([
          e instanceof ApiError && isTokenRefusal(e),
          e instanceof ApiError && tillWaitOf(e) === null,
          ses.session.token === null,
          pushes.slice(),
        ]);
      }
      t.deepEqual(
        outs,
        [
          [true, true, true, [{ name: 'signin' }]],
          [true, true, true, [{ name: 'signin' }]],
        ],
        '#79: a refused token still signs out and goes to sign-in: a key never issued, and a cashier’s revoked key'
      );
    } finally {
      if (!closedO) await closeO();
    }
  } finally {
    for (const m of mounted) m.unmount();
    for (const c of [A, B])
      await api
        .revokeCashier(APPROVER_TOKEN, c.cashier.id, act('r84: test done'))
        .catch(() => undefined);
    ses.signOut();
    if (before.token) ses.signIn(before.token, before.name);
    if (!hadWindow) delete g.window;
  }
  t.end();
});

test('ui #68 P2: the agent’s refused calls on Home and Agent activity in words; its key on Connect your agent; the Cashiers and Companies steps', async (t) => {
  const ses = await import('../src/lib/session');
  const acc = await import('../src/lib/agentAccess');
  const { when } = await import('../src/lib/format');
  const before = { token: ses.session.token, name: ses.session.name };
  // Storage that records what is written (a key must reach none).
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const written: string[] = [];
  const store = () => ({
    getItem: () => null,
    setItem: (k: string, v: string) => written.push(`${k}=${v}`),
    removeItem: () => undefined,
  });
  const stores = { sessionStorage: store(), localStorage: store() };
  const gs = globalThis as unknown as Record<string, unknown>;
  const storesBefore = {
    sessionStorage: gs.sessionStorage,
    localStorage: gs.localStorage,
  };
  Object.assign(gs, stores);
  if (!hadWindow)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      ...stores,
    };
  const copied: string[] = [];
  const navBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      language: 'en',
      clipboard: { writeText: async (x: string) => void copied.push(x) },
    },
  });
  const logged: string[] = [];
  const consoleBefore = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
  };
  for (const k of ['log', 'warn', 'error', 'info'] as const)
    console[k] = (...a: unknown[]) => {
      logged.push(a.map(String).join(' '));
      consoleBefore[k](...a);
    };
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 30));
  };
  type N68 = import('./sfc').TestNode;
  const fire = (n: N68 | undefined, value: string) => {
    for (const h of [n?.props.onInput, n?.props.onChange])
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function')
          (f as (x: unknown) => unknown)({ target: { value } });
  };
  const flat = (n: N68 | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const press = async (n: N68 | undefined) => {
    await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({});
    for (let i = 0; i < 20; i++) await settle(2);
  };
  const handleError = (e: unknown) =>
    e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
  const withApi = (extra: Record<string, unknown>) => ({
    'lib/useApi': {
      api: { ...api, ...extra },
      token: () => APPROVER_TOKEN,
      handleError,
    },
  });
  type Reason = import('../src/lib/agentAccess').RefusalReason;
  type Scope = import('../src/lib/agentAccess').RefusalScope;
  const AT = '2026-12-05T03:04:05.000Z';
  const FIRST = '2026-12-05T02:00:00.000Z';
  const scope = (reason: Reason, extra: Partial<Scope> = {}): Scope => ({
    open: true,
    count: 3,
    firstAt: FIRST,
    last: { at: AT, code: 'X_CODE', reason, tool: null, companyId: null },
    byReason: [],
    keyInUseAt: null,
    dismissedAt: null,
    recent: [],
    ...extra,
  });
  const closed = (): Scope => ({ ...scope('cashier_sign_ins'), open: false });
  const COMPANY_REASONS: Reason[] = [
    'cashier_sign_ins',
    'approver_key',
    'remote_bad_key',
    // #83: the company's key from the wrong workspace, or from none.
    'workspace_required',
    'workspace_mismatch',
    'workspace_has_company',
  ];
  /** #83: the three that say the company's agent key is out of place. */
  const isWs = (r: Reason) =>
    r === 'workspace_required' ||
    r === 'workspace_mismatch' ||
    r === 'workspace_has_company';
  const INSTALLATION_REASONS: Reason[] = [
    'no_key',
    'unknown_key',
    'archived_company',
    'unopened_company',
  ];
  try {
    ses.signIn(APPROVER_TOKEN, 'Demo Owner');

    // 1. The reasons are the server's own, each in words in every language.
    const serverText = fs.readFileSync(
      path.join(root, 'server', 'agentRefusals.ts'),
      'utf8'
    );
    const typeBlock =
      /export type RefusalReason =([\s\S]*?);/.exec(serverText)?.[1] ?? '';
    const serverReasons = [...typeBlock.matchAll(/\|\s*'([a-z_]+)'/g)].map(
      (m) => m[1]
    );
    const missingWords = acc.REFUSAL_REASONS.flatMap((r) => [
      acc.reasonKey(r)!,
      acc.shortKey(r)!,
      acc.actionKey(r),
    ]).flatMap((k) =>
      (['en', 'vi', 'pl'] as const)
        .filter((l) => !(TABLES[l] as Record<string, string>)[k])
        .map((l) => `${l}:${k}`)
    );
    t.deepEqual(
      [
        [...acc.REFUSAL_REASONS].sort(),
        missingWords,
        acc.reasonKey('made_up'),
        acc.REFUSAL_REASONS.map((r) => [r, acc.reasonAction(r)]),
      ],
      [
        [...serverReasons].sort(),
        [],
        null,
        [
          ['cashier_sign_ins', 'agent-key'],
          ['approver_key', 'agent-key'],
          ['remote_bad_key', 'agent-key'],
          ['no_key', 'companies'],
          ['unknown_key', 'companies'],
          ['archived_company', 'companies'],
          ['unopened_company', 'companies'],
          ['workspace_required', 'companies'],
          ['workspace_mismatch', 'companies'],
          ['workspace_has_company', 'companies'],
        ],
      ],
      'the UI’s reasons are server/agentRefusals.ts’s, each with its words and action in en, vi and pl; an unknown one has none; the company’s reasons go to Connect your agent, the installation’s to Companies'
    );

    // 2. Which alerts: open scopes only; the installation's for the owner only.
    const view = (
      company: Scope,
      installation: Scope | null,
      owner = true,
      companies: import('../src/lib/agentAccess').RefusedCompany[] = []
    ): import('../src/lib/agentAccess').AgentAccessView => ({
      owner,
      company: { ...company, id: 'main' },
      ...(installation ? { installation: { ...installation, companies } } : {}),
    });
    const kinds = (v: import('../src/lib/agentAccess').AgentAccessView) =>
      acc.openAlerts(v).map((a) => [a.scope, a.reason, a.name, a.action]);
    const archived = scope('archived_company', {
      last: {
        at: AT,
        code: 'company_token_required',
        reason: 'archived_company',
        tool: null,
        companyId: 'synth-larkspur',
      },
    });
    t.deepEqual(
      [
        kinds(view(scope('cashier_sign_ins'), scope('no_key'))),
        kinds(view(scope('cashier_sign_ins'), scope('no_key'), false)),
        kinds(view(closed(), { ...scope('no_key'), open: false })),
        kinds(
          view(closed(), archived, true, [
            {
              id: 'synth-larkspur',
              name: 'Larkspur (sample)',
              state: 'archived',
            },
          ])
        ),
        kinds(view(closed(), archived)),
        kinds(view(scope('made_up' as Reason), null)),
      ],
      [
        [
          ['company', 'cashier_sign_ins', '', 'agent-key'],
          ['installation', 'no_key', '', 'companies'],
        ],
        [['company', 'cashier_sign_ins', '', 'agent-key']],
        [],
        [
          [
            'installation',
            'archived_company',
            'Larkspur (sample)',
            'companies',
          ],
        ],
        [['installation', 'archived_company', 'synth-larkspur', 'companies']],
        [],
      ],
      'alerts: each open scope, the company’s first; the installation’s only for the owner; none when closed or for an unknown reason; a refused folder named by its name, else its id'
    );

    // 3. Home, per reason: the words, the count, one action, the code under Details.
    const home = async (
      v: import('../src/lib/agentAccess').AgentAccessView
    ) => {
      const m = await mountApp(
        'Home.vue',
        '/',
        {},
        withApi({ agentAccess: async () => v })
      );
      await until(() => m.byTest('home-agent-alert').length > 0);
      const out = m.byTest('home-agent-alert').map((a) => {
        const inner = allNodes(a);
        const by = (id: string) =>
          inner.find((n) => n.props['data-test'] === id);
        return [
          a.props['data-scope'],
          a.props['data-reason'],
          flat(by('home-agent-alert-words')),
          flat(by('home-agent-alert-count')),
          String(by('home-agent-alert-action')?.props.href ?? ''),
          flat(by('home-agent-alert-action')),
          // lead r99 addendum 2: no raw code anywhere in the alert; Details
          // only when it holds the approver key's How to replace it.
          flat(a).includes('X_CODE'),
          by('home-agent-alert-details')
            ? flat(by('home-agent-alert-details'))
            : null,
        ];
      });
      m.unmount();
      return out;
    };
    const expectHome = (scopeName: string, r: Reason, name = '') => [
      scopeName,
      r,
      ses.t(acc.reasonKey(r)!, { at: when(AT), name }),
      ses.tn('agentAccess.count', 3, { first: when(FIRST) }),
      r === 'cashier_sign_ins' || r === 'approver_key' || r === 'remote_bad_key'
        ? '/agent-key'
        : // lead r97 (Product/UX S4 10): Companies with its agents note, for
        // the reasons that mean "connect your agents" only (lead r122, #83
        // reading 3a): a workspace refusal or a refused folder isn't that.
        r === 'no_key' || r === 'unknown_key'
        ? '/companies?agents=1'
        : // #83 P3 (Product/UX S2-1): a workspace alert lands on this
        // company's row.
        isWs(r)
        ? '/companies?company=main'
        : '/companies',
      ses.t(acc.actionKey(r)),
      false,
      r === 'approver_key'
        ? `${ses.t('agentAccess.details')}${ses.t('agentAccess.howReplace')}`
        : null,
    ];
    const homes: unknown[] = [];
    const expected: unknown[] = [];
    // #83 P3: a workspace alert's Companies is the owner's (main's token);
    // a further company's approver is pinned below (ask the owner).
    for (const r of COMPANY_REASONS) {
      homes.push(await home(view(scope(r), null, isWs(r))));
      expected.push([expectHome('company', r)]);
    }
    for (const r of INSTALLATION_REASONS) {
      const sc = scope(r, {
        last: {
          at: AT,
          code: 'X_CODE',
          reason: r,
          tool: null,
          companyId: 'synth-a',
        },
      });
      homes.push(
        await home(
          view(closed(), sc, true, [
            { id: 'synth-a', name: 'Synth A (sample)', state: 'archived' },
          ])
        )
      );
      expected.push([expectHome('installation', r, 'Synth A (sample)')]);
    }
    // lead r122 (#83 reading 3a): the Companies link's agents note, by
    // reason, read off the rendered alerts (index 4 is the action's href).
    const hrefOf = (r: Reason) =>
      (
        homes[
          [...COMPANY_REASONS, ...INSTALLATION_REASONS].indexOf(r)
        ] as unknown[][]
      )[0][4];
    t.deepEqual(
      (
        [
          'workspace_required',
          'workspace_mismatch',
          'workspace_has_company',
          'archived_company',
          'unopened_company',
          'no_key',
          'unknown_key',
        ] as Reason[]
      ).map((r) => [r, hrefOf(r)]),
      [
        ['workspace_required', '/companies?company=main'],
        ['workspace_mismatch', '/companies?company=main'],
        ['workspace_has_company', '/companies?company=main'],
        ['archived_company', '/companies'],
        ['unopened_company', '/companies'],
        ['no_key', '/companies?agents=1'],
        ['unknown_key', '/companies?agents=1'],
      ],
      'lead r122 (#83 reading 3a): only "Connect your agents" (no key, an unknown key) opens Companies on that step (?agents=1); a refused folder opens Companies without it, and (#83 P3, Product/UX S2-1) a workspace refusal lands on the company\'s row (?company=main)'
    );
    // #83 P3 (lead r106): a further company's approver can't replace or
    // unlink its key: the alert says to ask the installation's owner, with
    // no Companies button; Dismiss stays.
    const furtherHome = async (r: Reason) => {
      const m = await mountApp(
        'Home.vue',
        '/',
        {},
        withApi({
          agentAccess: async () => ({
            ...view(scope(r), null, false),
            company: { ...scope(r), id: 'synth-a' },
          }),
        })
      );
      await until(() => m.byTest('home-agent-alert').length > 0);
      const out = [
        r,
        m.byTest('home-agent-alert-ask-owner').map((n) => flat(n)),
        m.byTest('home-agent-alert-action').length,
        m.byTest('home-agent-alert-dismiss').length,
      ];
      m.unmount();
      return out;
    };
    const further: unknown[] = [];
    for (const r of COMPANY_REASONS) further.push(await furtherHome(r));
    t.deepEqual(
      further,
      COMPANY_REASONS.map((r) =>
        isWs(r)
          ? [
              r,
              [
                // Product/UX S3-1: that alert's own fix needs no owner.
                r === 'workspace_has_company'
                  ? 'If you’d rather the owner link it to a new workspace, ask them on Companies.'
                  : ses.t('agentAccess.askOwner'),
              ],
              0,
              1,
            ]
          : [
              r,
              [],
              // the approver key's alert has its How to replace it as the
              // action until the agent connects
              1,
              1,
            ]
      ),
      "#83 P3 (lead r106): a further company's approver reads, for a workspace alert, to ask the installation's owner (no Companies button; Dismiss stays); its other alerts are as before"
    );
    t.deepEqual(
      homes,
      expected,
      'Home: one alert per open scope, for each of the ten reasons (#83 adds three): its words with the time (and the refused company’s name), the count since the first, one action (Connect your agent, or Companies); no raw code (lead r99 addendum 2), Details only for the approver key’s How to replace it'
    );
    const quiet = await mountApp(
      'Home.vue',
      '/',
      {},
      withApi({ agentAccess: async () => view(closed(), null) })
    );
    await until(() => quiet.byTest('home-company').length > 0);
    await settle(10);
    const quietAlerts = quiet.byTest('home-agent-alert').length;
    quiet.unmount();
    const failing = await mountApp(
      'Home.vue',
      '/',
      {},
      withApi({
        agentAccess: async () => {
          throw new ApiError(500, 'internal', 'synthetic');
        },
      })
    );
    await until(() => failing.byTest('home-company').length > 0);
    await settle(10);
    const failingShown = [
      failing.byTest('home-agent-alert').length,
      failing.byTest('home-waiting').length,
    ];
    failing.unmount();
    t.deepEqual(
      [quietAlerts, failingShown],
      [0, [0, 1]],
      'Home: no alert when nothing is open; a failed read shows none and holds up nothing else'
    );

    // 4. Dismiss: a reason, said at the field; then sent as the approver's act.
    let open = true;
    const dismissed: unknown[] = [];
    const dm = await mountApp(
      'Home.vue',
      '/',
      {},
      withApi({
        agentAccess: async () =>
          view(open ? scope('cashier_sign_ins') : closed(), null, false),
        dismissAgentAccess: async (_tok: string, sc: string, body: unknown) => {
          dismissed.push([sc, body]);
          open = false;
          return { scope: sc, dismissedAt: AT };
        },
      })
    );
    await until(() => dm.byTest('home-agent-alert').length > 0);
    const dialogBefore = dm.byTest('home-agent-dismiss').length;
    await press(dm.byTest('home-agent-alert-dismiss')[0]);
    const dialogOpen = [dialogBefore, dm.byTest('home-agent-dismiss').length];
    await press(dm.byTest('home-agent-dismiss-send')[0]);
    const noReason = [
      dm.byTest('field-error').filter((n) => n.props['data-field'] === 'reason')
        .length,
      dismissed.length,
    ];
    fire(
      dm.where('id', 'home-agent-dismiss-reason')[0],
      'r68: the agent has its key now'
    );
    await press(dm.byTest('home-agent-dismiss-send')[0]);
    await until(() => dm.byTest('home-agent-alert').length === 0);
    t.deepEqual(
      [dialogOpen, noReason, dismissed, dm.byTest('home-agent-alert').length],
      [
        [0, 1],
        [1, 0],
        [
          [
            'company',
            {
              approverId: 'Demo Owner',
              approverKind: 'human',
              reason: 'r68: the agent has its key now',
            },
          ],
        ],
        0,
      ],
      'Dismiss asks for a reason (said at the field, nothing sent); then sends the scope with the approver’s name and reason; the alert goes'
    );
    dm.unmount();

    // 5. Connect your agent, on the suite's server: the key on purpose.
    // The agent's keyed call (a read, which takes no agentId or reason).
    const keyed = await fetch(
      `${server!.url}/api/agent-tools/get_setup_status`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${AGENT_TOKEN}`,
        },
        body: '{}',
      }
    );
    t.equal(keyed.status, 200, 'the agent’s keyed read is answered');
    const live = await api.agentAccess(APPROVER_TOKEN);
    // The page's key requests, recorded and passed to the server.
    const keyAsked: unknown[] = [];
    const page = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      withApi({
        agentToken: async (tok: string, body: unknown) => {
          keyAsked.push(body);
          return api.agentToken(tok, body as never);
        },
      })
    );
    await until(() => page.byTest('agent-key-in-use').length > 0);
    const inUse = flat(page.byTest('agent-key-in-use')[0]);
    const holdsKey = () =>
      page
        .byTest('agent-key-token')
        .some((n) => n.props.value === AGENT_TOKEN) ||
      textOf(page.root).includes(AGENT_TOKEN);
    const beforeShow = holdsKey();
    const askBefore = page.byTest('agent-key-confirm').length;
    await press(page.byTest('agent-key-show')[0]);
    const askOpen = [askBefore, page.byTest('agent-key-confirm').length];
    await press(page.byTest('agent-key-send')[0]);
    const askNoReason = [
      page
        .byTest('field-error')
        .filter((n) => n.props['data-field'] === 'reason').length,
      holdsKey(),
      keyAsked.length,
    ];
    fire(
      page.where('id', 'agent-key-reason')[0],
      'r68: to give my agent its key'
    );
    const writtenBefore = written.length;
    await press(page.byTest('agent-key-send')[0]);
    await until(() => page.byTest('agent-key-token').length > 0);
    const shownKey = page.byTest('agent-key-token')[0]?.props.value;
    await press(page.byTest('agent-key-copy')[0]);
    const header = flat(page.byTest('agent-key-header')[0]);
    await press(page.byTest('agent-key-hide')[0]);
    const pieces = Array.from({ length: AGENT_TOKEN.length - 11 }, (_, i) =>
      AGENT_TOKEN.slice(i, i + 12)
    );
    const holdsPiece = (text: string) => pieces.some((x) => text.includes(x));
    t.deepEqual(
      [
        inUse,
        beforeShow,
        askOpen,
        askNoReason,
        shownKey,
        keyAsked,
        copied.slice(-1),
        header,
        holdsPiece(header),
        holdsKey(),
        written.slice(writtenBefore).some(holdsPiece),
        logged.some(holdsPiece),
        holdsPiece(decodeURIComponent(String(page.route().fullPath))),
      ],
      [
        ses.t('agentKey.inUse', { at: when(live.company.keyInUseAt!) }),
        false,
        [0, 1],
        [1, false, 0],
        AGENT_TOKEN,
        [
          {
            approverId: 'Demo Owner',
            approverKind: 'human',
            reason: 'r68: to give my agent its key',
          },
        ],
        [AGENT_TOKEN],
        acc.AGENT_KEY_HEADER,
        false,
        false,
        false,
        false,
        false,
      ],
      'Connect your agent: the agent’s last keyed call said; the key only after a confirmation with a reason (said at the field, nothing sent or shown without); then asked with the approver’s name and reason, this company’s agent key, Copy copies it; the header names no key; Hide drops it; never in storage, the logs or the address'
    );
    page.unmount();

    // 6. Agent activity: the refused calls, both scopes, newest first; S3-11.
    const actView = view(
      scope('cashier_sign_ins', {
        recent: [
          {
            at: '2026-12-05T03:00:00.000Z',
            code: 'UNAUTHORIZED',
            reason: 'cashier_sign_ins',
            tool: 'get_setup_status',
            keySent: false,
            companyId: null,
            count: 4,
          },
        ],
      }),
      scope('archived_company', {
        recent: [
          {
            at: '2026-12-05T03:30:00.000Z',
            code: 'company_token_required',
            reason: 'archived_company',
            tool: null,
            keySent: true,
            companyId: 'synth-a',
            count: 1,
          },
        ],
      }),
      true,
      [{ id: 'synth-a', name: 'Synth A (sample)', state: 'archived' }]
    );
    const failedAction = {
      idempotencyKey: 'r68-failed',
      tool: 'submit_batch',
      status: 'failed',
      agentId: 'ui-test-agent',
      reason: 'r68: a failed call',
      error: {
        code: 'PERIOD_LOCKED',
        error: 'The period is locked up to 2026-01-31',
      },
      referenceType: null,
      referenceName: null,
      attempts: 1,
      created: AT,
      completedAt: AT,
    };
    const am = await mountApp(
      'Activity.vue',
      '/activity',
      {},
      withApi({
        agentAccess: async () => actView,
        view: async (_tok: string, name: string) =>
          name === 'agent-actions'
            ? { count: 1, actions: [failedAction], nextBefore: null }
            : api.view(APPROVER_TOKEN, name),
      })
    );
    await until(
      () =>
        am.byTest('activity-refused-row').length > 0 &&
        am.byTest('activity-error').length > 0
    );
    // Cell by cell (the text of a cell's blocks joins without spaces here).
    const rows = am
      .byTest('activity-refused-row')
      .map((r) => [
        r.props['data-scope'],
        r.props['data-reason'],
        r.children.filter((c) => c.tag === 'td').map(flat),
      ]);
    const errNode = am.byTest('activity-error')[0];
    const errText = flat(errNode);
    const codeInDetails = flat(am.byTest('activity-error-code')[0]);
    am.unmount();
    const row = (
      when_: string,
      tool: string,
      words: string,
      code: string,
      n: number
    ) => [
      when_,
      tool,
      `${words} ${ses.t('agentAccess.details')}${code}`,
      String(n),
    ];
    t.deepEqual(
      [rows, errText.startsWith(ses.t('refusal.PERIOD_LOCKED')), codeInDetails],
      [
        [
          [
            'installation',
            'archived_company',
            row(
              when('2026-12-05T03:30:00.000Z'),
              '—',
              ses.t('agentAccess.short.archived_company', {
                name: 'Synth A (sample)',
              }),
              'company_token_required',
              1
            ),
          ],
          [
            'company',
            'cashier_sign_ins',
            row(
              when('2026-12-05T03:00:00.000Z'),
              'get_setup_status',
              ses.t('agentAccess.short.cashier_sign_ins'),
              'UNAUTHORIZED',
              4
            ),
          ],
        ],
        true,
        'PERIOD_LOCKED',
      ],
      'Agent activity: the refused calls of both scopes, newest first, each with its time, tool, words, code under Details and count; a failed action’s common refusal in words (S3-11), its code under Details'
    );

    // 7. Cashiers: before the first one, what changes for the agent.
    const cashiersNote = async (keyInUseAt: string | null, live_: boolean) => {
      const m = await mountApp(
        'Cashiers.vue',
        '/till/cashiers',
        {},
        withApi({
          cashiers: async () => ({
            cashiers: live_
              ? [
                  {
                    id: 'CSH-0000abcd',
                    fullName: 'R68 Stub (sample)',
                    madeAt: null,
                    madeBy: 'Demo Owner',
                    revokedAt: null,
                    revokedBy: null,
                    revokeReason: null,
                  },
                ]
              : [],
          }),
          agentAccess: async () =>
            view({ ...closed(), keyInUseAt }, null, false),
        })
      );
      await until(() => m.byTest('cashiers-new').length > 0);
      await settle(10);
      const out = [
        m.byTest('cashiers-agent-before').length,
        flat(m.byTest('cashiers-agent-before')[0]),
      ];
      m.unmount();
      return out;
    };
    t.deepEqual(
      [
        await cashiersNote(null, false),
        await cashiersNote(AT, false),
        await cashiersNote(null, true),
      ],
      [
        [1, ses.t('cashiers.agent.willNeed')],
        [1, ses.t('cashiers.agent.keyInUse')],
        [0, ''],
      ],
      'Cashiers: before the first live cashier, the agent will need its key (or, when it already sends it, nothing changes for it); nothing said once there is a live cashier'
    );

    // 8. Companies: one becomes two (an unarchive), Connect your agents, main's agent key.
    let two = false;
    const coSent: unknown[] = [];
    const main = {
      id: 'main',
      name: 'UI Test Co',
      currency: 'USD',
      country: 'United States',
    };
    const other = {
      id: 'synth-b',
      name: 'Synth B (sample)',
      currency: 'USD',
      country: 'United States',
    };
    const MAIN_KEY = `pacioli-agent-${'0e'.repeat(24)}`;
    const cm = await mountApp(
      'Companies.vue',
      '/companies',
      {},
      withApi({
        companies: async () => ({
          owner: true,
          companies: two ? [main, other] : [main],
          broken: [],
          archived: two
            ? []
            : [{ id: other.id, name: other.name, archivedAt: AT }],
          countries: [],
        }),
        unarchiveCompany: async (_tok: string, id: string, body: unknown) => {
          coSent.push(['unarchive', id, body]);
          two = true;
          return {
            company: { id, name: other.name },
            backup: { backup: null, reason: 'synthetic' },
            agentKeysNowRequired: true,
          };
        },
        companyAgentToken: async (_tok: string, id: string, body: unknown) => {
          coSent.push(['agentKey', id, body]);
          return { id, agentToken: MAIN_KEY };
        },
      })
    );
    await until(() => cm.byTest('companies-row').length > 0);
    const beforeNote = [
      cm.byTest('companies-agents-before').length,
      cm.byTest('companies-agent-key').length,
    ];
    await press(cm.byTest('companies-unarchive')[0]);
    fire(
      cm.where('id', 'companies-act-reason')[0],
      'r68: back for the year end'
    );
    await press(cm.byTest('companies-act-send')[0]);
    await until(() => cm.byTest('companies-agents-now').length > 0);
    const afterTwo = [
      cm.byTest('companies-agents-before').length,
      cm.byTest('companies-agent-key').length,
      flat(cm.byTest('companies-agents-now')[0]).includes(
        ses.t('companies.agents.now')
      ),
    ];
    await press(cm.byTest('companies-agents-main')[0]);
    const actTitle = flat(cm.byTest('companies-act-what')[0]);
    fire(
      cm.where('id', 'companies-act-reason')[0],
      'r68: main’s agent needs its key'
    );
    await press(cm.byTest('companies-act-send')[0]);
    await until(() => cm.byTest('companies-revealed').length > 0);
    const revealedToken = cm.byTest('companies-revealed-token')[0];
    const revealed = [
      revealedToken?.props.value,
      revealedToken?.props['data-which'],
      flat(cm.byTest('companies-revealed')[0]).startsWith(
        ses.t('companies.revealedAgent', { name: main.name })
      ),
    ];
    await press(cm.byTest('companies-revealed-saved')[0]);
    const gone = cm.byTest('companies-revealed').length;
    cm.unmount();
    const act = (reason: string) => ({
      approverId: 'Demo Owner',
      approverKind: 'human',
      reason,
    });
    t.deepEqual(
      [beforeNote, afterTwo, actTitle, coSent, revealed, gone],
      [
        [1, 1],
        [0, 2, true],
        ses.t('companies.act.what.agentKey', { name: main.name }),
        [
          ['unarchive', 'synth-b', act('r68: back for the year end')],
          ['agentKey', 'main', act('r68: main’s agent needs its key')],
        ],
        [MAIN_KEY, 'agentToken', true],
        0,
      ],
      'Companies: with one open company the form says every agent will need its key; unarchiving back to two shows Connect your agents; Show main’s agent key asks for a reason, sends it for main, and shows the key as an agent key; I saved it drops it; every open company has Show agent key'
    );

    // 9. lead r90 (Product/UX's review of 09530d46): the fixes, pinned.
    // The real helper (the pages get a recording one: no DOM here).
    const fh = focusLib;
    const focused = focusedAfter;
    const withFocus = withApi;
    const at = (v: string) => when(v);
    const indexOf = (m: { root: N68 }, test: string) =>
      allNodes(m.root).findIndex((n) => n.props['data-test'] === test);

    // 9a. focusAfter: after a closing dialog's own focus (a turn later);
    // something that isn't a control takes tabindex -1; nothing: false.
    const fakeEl = (tagName: string, log: string[]) => {
      const attrs: Record<string, string> = {};
      return {
        tagName,
        attrs,
        focus: () => log.push(tagName),
        hasAttribute: (k: string) => k in attrs,
        setAttribute: (k: string, v: string) => void (attrs[k] = v),
      };
    };
    const order: string[] = [];
    const h1 = fakeEl('H1', order);
    const btn = fakeEl('BUTTON', order);
    const opener = fakeEl('OPENER', order);
    // The dialog's return of focus: after the page's next render.
    void Promise.resolve().then(() => opener.focus());
    const okH1 = await fh.focusAfter('main h1', {
      querySelector: (sel: string) => (sel === 'main h1' ? h1 : null),
    });
    const okBtn = await fh.focusAfter('b', { querySelector: () => btn });
    const okNone = await fh.focusAfter('x', { querySelector: () => null });
    t.deepEqual(
      [order, okH1, h1.attrs, okBtn, btn.attrs, okNone],
      [['OPENER', 'H1', 'BUTTON'], true, { tabindex: '-1' }, true, {}, false],
      'focusAfter moves focus after a closing dialog has returned it; a heading takes tabindex -1, a button needs none; nothing found: false'
    );

    // 9b. Home: the heading first, then the alerts, then the company card;
    // the approver key's alert in Product/UX's words, "How to replace it"
    // under Details; no focus moved on load.
    focused.length = 0;
    const ho = await mountApp(
      'Home.vue',
      '/',
      {},
      withFocus({ agentAccess: async () => view(scope('approver_key'), null) })
    );
    await until(
      () =>
        ho.byTest('home-agent-alert').length > 0 &&
        ho.byTest('home-company').length > 0
    );
    const homeOrder = [
      indexOf(ho, 'home-name'),
      indexOf(ho, 'home-agent-alert'),
      indexOf(ho, 'home-company'),
    ];
    const replace = ho.byTest('home-agent-alert-replace')[0];
    const homeApprover = [
      homeOrder[0] >= 0 && homeOrder[0] < homeOrder[1],
      homeOrder[1] < homeOrder[2],
      allNodes(ho.root).filter((n) => n.tag === 'h1').length,
      flat(ho.byTest('home-agent-alert-words')[0]),
      flat(replace),
      replace?.props.href,
      replace?.props.target,
      // Under Details.
      (() => {
        for (let n = replace?.parent ?? null; n; n = n.parent)
          if (n.tag === 'details') return true;
        return false;
      })(),
      flat(ho.byTest('home-agent-alert-action')[0]),
      [...focused],
    ];
    ho.unmount();
    t.deepEqual(
      homeApprover,
      [
        true,
        true,
        1,
        `Your agent sent your approver key at ${at(
          AT
        )}. Pacioli refused it here, but anyone holding that key can approve. Take it out of your agent, give the agent its agent key, and replace your approver key.`,
        'How to replace it',
        'https://github.com/therealtimex/pacioli/blob/master/docs/getting-started.md#replace-the-approver-key',
        '_blank',
        true,
        ses.t('agentAccess.do.connect'),
        [],
      ],
      'Home: the h1 (the company’s name) above the alerts, the company card after them; the approver key’s alert in Product/UX’s words, How to replace it under Details (the docs’ section), the action still Connect your agent; no focus moved on load'
    );
    const docText = fs.readFileSync(
      path.join(root, 'docs', 'getting-started.md'),
      'utf8'
    );
    t.ok(
      /^## Replace the approver key$/m.test(docText),
      'the docs have the section the link names (#replace-the-approver-key)'
    );
    // Other reasons: no replace link.
    const otherHome = await mountApp(
      'Home.vue',
      '/',
      {},
      withFocus({
        agentAccess: async () => view(scope('remote_bad_key'), null),
      })
    );
    await until(() => otherHome.byTest('home-agent-alert').length > 0);
    t.equal(
      otherHome.byTest('home-agent-alert-replace').length,
      0,
      'only the approver key’s alert links to replacing it'
    );
    otherHome.unmount();

    // 9c. After Dismiss: to the next alert, then (none left) the heading.
    focused.length = 0;
    let openScopes = ['company', 'installation'];
    const fd = await mountApp(
      'Home.vue',
      '/',
      {},
      withFocus({
        agentAccess: async () =>
          view(
            openScopes.includes('company')
              ? scope('cashier_sign_ins')
              : closed(),
            openScopes.includes('installation')
              ? scope('no_key')
              : { ...scope('no_key'), open: false }
          ),
        dismissAgentAccess: async (_tok: string, sc: string) => {
          openScopes = openScopes.filter((x) => x !== sc);
          return { scope: sc, dismissedAt: AT };
        },
      })
    );
    await until(() => fd.byTest('home-agent-alert').length === 2);
    const dismissOne = async () => {
      await press(fd.byTest('home-agent-alert-dismiss')[0]);
      fire(fd.where('id', 'home-agent-dismiss-reason')[0], 'r90: seen');
      await press(fd.byTest('home-agent-dismiss-send')[0]);
    };
    await dismissOne();
    await until(() => fd.byTest('home-agent-alert').length === 1);
    const afterFirst = [...focused];
    await dismissOne();
    await until(() => fd.byTest('home-agent-alert').length === 0);
    fd.unmount();
    t.deepEqual(
      [afterFirst, focused],
      [
        ['[data-test="home-agent-alert"]'],
        ['[data-test="home-agent-alert"]', 'main h1'],
      ],
      'after Dismiss, focus goes to the next alert; with none left, to the page’s heading'
    );

    // 9d. Connect your agent: focus after Show and Hide; it reads the record
    // again while open, and says Connected when the key arrives (the alert
    // goes); a failed read keeps what it shows. lead r94: a cashier sign-ins
    // alert (one the agent's key closes); the approver key's is 9g.
    focused.length = 0;
    const SYNTH_KEY = `synth-agent-${'5a'.repeat(16)}`;
    const ARRIVED = '2026-12-05T03:10:00.000Z';
    let reads = 0;
    let arrived = false;
    let readsFail = false;
    const ck = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      {
        ...withFocus({
          agentAccess: async () => {
            reads++;
            if (readsFail) throw new Error('r90: a failed read');
            return view(
              arrived
                ? {
                    ...scope('cashier_sign_ins'),
                    open: false,
                    keyInUseAt: ARRIVED,
                  }
                : scope('cashier_sign_ins'),
              null
            );
          },
          agentToken: async () => ({ agentToken: SYNTH_KEY }),
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    await until(() => ck.byTest('agent-key-alert').length > 0);
    const ckReplace = ck.byTest('agent-key-replace').length;
    await press(ck.byTest('agent-key-show')[0]);
    fire(ck.where('id', 'agent-key-reason')[0], 'r90: for my agent');
    await press(ck.byTest('agent-key-send')[0]);
    await until(() => ck.byTest('agent-key-token').length > 0);
    const afterShow = [...focused];
    await press(ck.byTest('agent-key-hide')[0]);
    const afterHide = [...focused];
    // Reads go on; while they fail, nothing changes on the page (no error,
    // the alert and the line kept).
    const readsBefore = reads;
    readsFail = true;
    await until(() => reads >= readsBefore + 3);
    const duringFail = [
      ck.byTest('agent-key-alert').length,
      ck.byTest('agent-key-connected').length,
      flat(ck.byTest('agent-key-in-use')[0]),
      textOf(ck.root).includes('r90: a failed read'),
    ];
    readsFail = false;
    arrived = true;
    await until(() => ck.byTest('agent-key-connected').length > 0);
    const connected = [
      flat(ck.byTest('agent-key-connected')[0]),
      ck.byTest('agent-key-connected')[0]?.props.role,
      ck.byTest('agent-key-alert').length,
      ck.byTest('agent-key-in-use').length,
    ];
    ck.unmount();
    // Unmounted: no more reads.
    const readsAtUnmount = reads;
    await new Promise((r) => setTimeout(r, 120));
    t.deepEqual(
      [
        ckReplace,
        afterShow,
        afterHide,
        duringFail,
        connected,
        reads - readsAtUnmount,
      ],
      [
        0,
        ['#agent-key-token'],
        ['#agent-key-token', '[data-test="agent-key-show"]'],
        [1, 0, ses.t('agentKey.notSeen'), false],
        [ses.t('agentKey.connected', { at: at(ARRIVED) }), 'status', 0, 0],
        0,
      ],
      'Connect your agent: no How to replace it for cashier sign-ins; focus to the key when shown, back to Show the agent key when hidden; it reads again while open (failed reads change nothing, no error); when the key arrives, “Connected: …” and the alert goes; no reads once left'
    );
    t.ok(
      acc.AGENT_POLL_MS > 0 && acc.AGENT_POLL_MS <= 10000,
      'every few seconds'
    );

    // 9g. lead r94 (Product/UX recheck r2): the approver key's alert stays
    // when the agent connects (the server keeps it open until dismissed);
    // Connected then says to replace the approver key, with the link kept.
    let leakArrived = false;
    const lk = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      {
        ...withFocus({
          agentAccess: async () =>
            view(
              leakArrived
                ? { ...scope('approver_key'), keyInUseAt: ARRIVED }
                : scope('approver_key'),
              null
            ),
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    await until(() => lk.byTest('agent-key-alert').length > 0);
    const lkBefore = lk.byTest('agent-key-replace')[0]?.props.href;
    leakArrived = true;
    await until(() => lk.byTest('agent-key-connected').length > 0);
    const lkAfter = [
      flat(lk.byTest('agent-key-connected')[0]),
      lk.byTest('agent-key-connected')[0]?.props.role,
      lk.byTest('agent-key-alert')[0]?.props['data-reason'],
      lk.byTest('agent-key-replace')[0]?.props.href,
      lk.byTest('agent-key-in-use').length,
    ];
    lk.unmount();
    // lead r99 addendum 1: opened fresh after the agent has connected, the
    // page's alert says what Home says (replace the approver key), not the
    // leak's words.
    const lkFresh = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      withFocus({
        agentAccess: async () =>
          view({ ...scope('approver_key'), keyInUseAt: ARRIVED }, null),
      })
    );
    await until(() => lkFresh.byTest('agent-key-alert').length > 0);
    const freshWords = flat(lkFresh.byTest('agent-key-alert')[0]);
    lkFresh.unmount();
    t.ok(
      freshWords.startsWith(ses.t('agentAccess.reason.approver_key_connected')),
      `the agent key page opened after the agent connected: the alert says “${freshWords}”`
    );
    // A mixed run: a cashier refusal after the approver key's; the alert
    // tells the approver key's (the one the agent's key doesn't close).
    const mixed = acc.openAlerts(
      view(
        scope('cashier_sign_ins', {
          count: 4,
          byReason: [
            {
              code: 'UNAUTHORIZED',
              reason: 'cashier_sign_ins',
              companyId: null,
              count: 3,
              firstAt: FIRST,
              lastAt: AT,
              lastTool: null,
            },
            {
              code: 'FORBIDDEN',
              reason: 'approver_key',
              companyId: null,
              count: 1,
              firstAt: FIRST,
              lastAt: FIRST,
              lastTool: null,
            },
          ],
          keyInUseAt: ARRIVED,
        }),
        null
      )
    );
    t.deepEqual(
      [
        lkBefore,
        lkAfter,
        mixed.map((a) => [a.reason, a.code, a.at, a.count, a.action]),
      ],
      [
        acc.REPLACE_KEY_DOC,
        [
          ses.t('agentKey.connectedReplace', { at: at(ARRIVED) }),
          'status',
          'approver_key',
          acc.REPLACE_KEY_DOC,
          0,
        ],
        [['approver_key', 'FORBIDDEN', FIRST, 4, 'agent-key']],
      ],
      'the approver key’s alert: How to replace it; when the agent connects, “Connected: … Now replace your approver key.”, the alert and its link kept; a mixed run tells the approver key’s'
    );
    t.deepEqual(
      (['en', 'vi', 'pl'] as const).filter(
        (l) =>
          !(TABLES[l] as Record<string, string>)['agentKey.connectedReplace']
      ),
      [],
      'Connected … replace your approver key: in en, vi and pl'
    );

    // 9g'. lead r123 (#83, Product/UX on f405a3e8): a workspace run keeps its
    // worst refusal's words. The key from another workspace (or from one
    // that keeps another company) wins over a later call that named none;
    // a leaked approver key still wins over both.
    const bucket = (
      reason: Reason,
      lastAt: string,
      count = 1
    ): Scope['byReason'][number] => ({
      code: reason,
      reason,
      companyId: null,
      count,
      firstAt: lastAt,
      lastAt,
      lastTool: null,
    });
    const WS_LATER = '2026-12-05T03:30:00.000Z';
    const run = (latest: Reason, ...buckets: Scope['byReason']) =>
      view(
        scope(latest, {
          count: buckets.reduce((n, b) => n + b.count, 0),
          last: {
            at: WS_LATER,
            code: latest,
            reason: latest,
            tool: null,
            companyId: null,
          },
          byReason: buckets,
        }),
        null
      );
    const told = (v: ReturnType<typeof run>) =>
      acc.openAlerts(v).map((a) => [a.reason, a.at, a.count, a.action]);
    const mismatchThenNone = run(
      'workspace_required',
      bucket('workspace_mismatch', AT),
      bucket('workspace_required', WS_LATER)
    );
    t.deepEqual(
      [
        told(mismatchThenNone),
        told(
          run(
            'workspace_required',
            bucket('workspace_has_company', AT),
            bucket('workspace_required', WS_LATER)
          )
        ),
        told(run('workspace_required', bucket('workspace_required', WS_LATER))),
        told(
          run(
            'workspace_required',
            bucket('workspace_has_company', FIRST),
            bucket('workspace_mismatch', AT),
            bucket('workspace_required', WS_LATER)
          )
        ),
        told(
          run(
            'workspace_mismatch',
            bucket('approver_key', FIRST),
            bucket('workspace_mismatch', WS_LATER)
          )
        ),
      ],
      [
        [['workspace_mismatch', AT, 2, 'companies']],
        [['workspace_has_company', AT, 2, 'companies']],
        [['workspace_required', WS_LATER, 1, 'companies']],
        [['workspace_mismatch', AT, 3, 'companies']],
        [['approver_key', FIRST, 2, 'agent-key']],
      ],
      'lead r123: another workspace, then a call with none: the alert tells another workspace (its time, the run’s count); a workspace with another company likewise; none alone tells none; of the two worse ones, the later; a leaked approver key still wins'
    );
    const [mismatchHome] = await home(mismatchThenNone);
    t.deepEqual(
      [mismatchHome[1], mismatchHome[2], mismatchHome[3], mismatchHome[4]],
      [
        'workspace_mismatch',
        ses.t('agentAccess.reason.workspace_mismatch', { at: when(AT) }),
        ses.tn('agentAccess.count', 2, { first: when(FIRST) }),
        '/companies?company=main',
      ],
      'lead r123 on Home: Pearl Street’s run (another workspace, then none) shows another workspace’s words, “2 refused calls”, Open Companies without the agents step'
    );

    // 9h. ui-dev r108: left before the first read answers, no reads after.
    let heldReads = 0;
    let release: () => void = () => undefined;
    const held = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      {
        ...withFocus({
          agentAccess: async () => {
            heldReads++;
            if (heldReads === 1)
              await new Promise<void>((r) => {
                release = r;
              });
            return view(scope('cashier_sign_ins'), null);
          },
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    held.unmount();
    release();
    await new Promise((r) => setTimeout(r, 150));
    t.equal(
      heldReads,
      1,
      'Connect your agent left before its first read answered: no reads after (no poll left behind)'
    );

    // 10. lead r97: the follow-up after the merge (the r89 list, Product/UX
    // r3, verifier-2's r71 notes), pinned.
    const LATER = '2026-12-05T03:20:00.000Z';
    // 10a. Home: the approver key's alert once the agent has called with its
    // key after the refusal (Product/UX r3 S3), its Dismiss dialog (S4), and
    // Dismiss with no reason (S4 12).
    const homeAlert = async (reason: Reason, keyInUseAt: string | null) => {
      focused.length = 0;
      const m = await mountApp(
        'Home.vue',
        '/',
        {},
        withFocus({
          agentAccess: async () => view(scope(reason, { keyInUseAt }), null),
        })
      );
      await until(() => m.byTest('home-agent-alert').length > 0);
      const action = m.byTest('home-agent-alert-action')[0];
      const out: unknown[] = [
        flat(m.byTest('home-agent-alert-words')[0]),
        String(action?.props.href ?? ''),
        action?.props.target ?? null,
        flat(action),
        m.byTest('home-agent-alert-replace').length,
        m.byTest('home-agent-alert-dismiss').length,
      ];
      await press(m.byTest('home-agent-alert-dismiss')[0]);
      out.push(flat(m.byTest('home-agent-dismiss-replace')[0]));
      await press(m.byTest('home-agent-dismiss-send')[0]);
      await until(() => focused.length > 0);
      out.push([...focused]);
      m.unmount();
      return out;
    };
    const leakedWords = ses.t(acc.reasonKey('approver_key')!, {
      at: when(AT),
      name: '',
    });
    t.deepEqual(
      [
        await homeAlert('approver_key', LATER),
        await homeAlert('approver_key', FIRST),
        await homeAlert('cashier_sign_ins', LATER),
      ],
      [
        [
          ses.t('agentAccess.reason.approver_key_connected'),
          acc.REPLACE_KEY_DOC,
          '_blank',
          ses.t('agentAccess.howReplace'),
          0,
          1,
          ses.t('agentAccess.dismissReplace'),
          ['#home-agent-dismiss-reason'],
        ],
        [
          leakedWords,
          '/agent-key',
          null,
          ses.t('agentAccess.do.connect'),
          1,
          1,
          ses.t('agentAccess.dismissReplace'),
          ['#home-agent-dismiss-reason'],
        ],
        [
          ses.t(acc.reasonKey('cashier_sign_ins')!, { at: when(AT), name: '' }),
          '/agent-key',
          null,
          ses.t('agentAccess.do.connect'),
          0,
          1,
          '',
          ['#home-agent-dismiss-reason'],
        ],
      ],
      'Home: the approver key’s alert after the agent’s key: “Your agent now sends its agent key …”, its button How to replace it (the docs, a new tab) next to Dismiss, not under Details; before it, as in r94; its Dismiss dialog says to dismiss once replaced (not for other reasons); Dismiss with no reason: focus to the field'
    );
    t.deepEqual(
      (['en', 'vi', 'pl'] as const).flatMap((l) =>
        [
          'agentAccess.reason.approver_key_connected',
          'agentAccess.dismissReplace',
          'cashiers.added',
        ]
          .filter((k) => !(TABLES[l] as Record<string, string>)[k])
          .map((k) => `${l}:${k}`)
      ),
      [],
      'the r97 words in en, vi and pl'
    );

    // #83 (Product/UX S4-6, lead r105): the three workspace alerts' Dismiss
    // dialog says when to dismiss; the approver key's keeps its own line.
    const dismissLines = async (reason: Reason) => {
      const m = await mountApp(
        'Home.vue',
        '/',
        {},
        withFocus({
          agentAccess: async () =>
            view(scope(reason, { keyInUseAt: null }), null),
        })
      );
      await until(() => m.byTest('home-agent-alert').length > 0);
      await press(m.byTest('home-agent-alert-dismiss')[0]);
      const out = [
        flat(m.byTest('home-agent-dismiss-workspace')[0]),
        m.byTest('home-agent-dismiss-replace').length,
      ];
      m.unmount();
      return out;
    };
    const onceOwn = ses.t('agentAccess.dismissWorkspace');
    t.deepEqual(
      [
        await dismissLines('workspace_required'),
        await dismissLines('workspace_mismatch'),
        await dismissLines('workspace_has_company'),
        await dismissLines('approver_key'),
        await dismissLines('cashier_sign_ins'),
      ],
      [
        [onceOwn, 0],
        [onceOwn, 0],
        [onceOwn, 0],
        ['', 1],
        ['', 0],
      ],
      'Home: a workspace alert’s Dismiss dialog says “Dismiss it once this company’s agent key is only in its own workspace”; not for the approver key or other reasons'
    );
    t.deepEqual(
      (['en', 'vi', 'pl'] as const).flatMap((l) =>
        ['agentAccess.dismissWorkspace']
          .filter((k) => !(TABLES[l] as Record<string, string>)[k])
          .map((k) => `${l}:${k}`)
      ),
      [],
      'its words in en, vi and pl'
    );
    t.ok(
      (['en', 'vi', 'pl'] as const).every((l) => {
        const w = TABLES[l] as Record<string, string>;
        const named = {
          en: /^This company’s agent key/,
          vi: /^Mã agent của công ty này/,
          pl: /^Klucz agenta tej firmy/,
        }[l];
        return acc.WORKSPACE_REASONS.every((r) =>
          named.test(w[`agentAccess.reason.${r}`])
        );
      }),
      'the three alerts name the key: this company’s agent key (Product/UX S2-2)'
    );
    t.ok(
      (['en', 'vi', 'pl'] as const).every((l) =>
        ({
          en: /missing or wrong, or came from the wrong workspace\./,
          vi: /thiếu hoặc sai, hoặc được gửi từ sai không gian làm việc\./,
          pl: /brakowało, był błędny albo przyszedł z niewłaściwego obszaru roboczego\./,
        }[l].test(
          (TABLES[l] as Record<string, string>)['agentAccess.refusedIntro']
        ))
      ),
      'Agent activity’s intro also names the wrong workspace (lead r106)'
    );

    // 10b. Connect your agent: Connected only on a change (ui-dev r108 nit);
    // RealTimeX first, then the header, and ?where=1 focuses it (S4 11);
    // Show with no reason: focus to the field (S4 12).
    focused.length = 0;
    let stamp = FIRST;
    let akReads = 0;
    const ak = await mountApp(
      'AgentKey.vue',
      '/agent-key?where=1',
      {},
      {
        ...withFocus({
          agentAccess: async () => {
            akReads++;
            return view({ ...closed(), keyInUseAt: stamp }, null);
          },
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    await until(() => ak.byTest('agent-key-in-use').length > 0);
    await until(() => focused.length > 0);
    const where = [
      [...focused],
      ak.where('id', 'agent-key-where').length,
      indexOf(ak, 'agent-key-realtimex') < indexOf(ak, 'agent-key-header'),
    ];
    stamp = LATER;
    const akFrom = akReads;
    await until(() => akReads >= akFrom + 3);
    const already = [
      ak.byTest('agent-key-connected').length,
      flat(ak.byTest('agent-key-in-use')[0]),
    ];
    focused.length = 0;
    await press(ak.byTest('agent-key-show')[0]);
    await press(ak.byTest('agent-key-send')[0]);
    await until(() => focused.length > 0);
    const akReason = [...focused];
    ak.unmount();
    t.deepEqual(
      [where, already, akReason],
      [
        [['#agent-key-where'], 1, true],
        [0, ses.t('agentKey.inUse', { at: at(LATER) })],
        ['#agent-key-reason'],
      ],
      'Connect your agent: from Companies (?where=1) focus goes to Where to put it, RealTimeX before the header; an agent already connected sending its key again: no “Connected”, the in-use line moves on; Show with no reason: focus to the field'
    );

    // 10c. verifier-2 r71 note 1 (X2, X3): never two reads at once; none
    // while the tab is hidden.
    let x2Reads = 0;
    let x2Release: () => void = () => undefined;
    const x2 = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      {
        ...withFocus({
          agentAccess: async () => {
            x2Reads++;
            if (x2Reads === 2)
              await new Promise<void>((r) => {
                x2Release = r;
              });
            return view(scope('cashier_sign_ins'), null);
          },
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    await until(() => x2Reads >= 2);
    await new Promise((r) => setTimeout(r, 150));
    const whileHeld = x2Reads;
    x2Release();
    await until(() => x2Reads >= 3);
    x2.unmount();
    const docStub = (
      globalThis as unknown as { document: Record<string, unknown> }
    ).document;
    let x3Reads = 0;
    const x3 = await mountApp(
      'AgentKey.vue',
      '/agent-key',
      {},
      {
        ...withFocus({
          agentAccess: async () => {
            x3Reads++;
            return view(scope('cashier_sign_ins'), null);
          },
        }),
        'lib/agentAccess': { ...acc, AGENT_POLL_MS: 20 },
      }
    );
    await until(() => x3Reads >= 1);
    docStub.visibilityState = 'hidden';
    let whileHidden = -1;
    try {
      const x3From = x3Reads;
      await new Promise((r) => setTimeout(r, 150));
      whileHidden = x3Reads - x3From;
    } finally {
      docStub.visibilityState = 'visible';
    }
    const x3Back = x3Reads;
    await until(() => x3Reads > x3Back);
    x3.unmount();
    t.deepEqual(
      [whileHeld, whileHidden],
      [2, 0],
      'Connect your agent: a read still running when the next tick comes starts no other (2 reads while the second is held); none while the tab is hidden, and reads again once it shows'
    );

    // 10d. Companies: from Home's installation alert (?agents=1) the Connect
    // your agents note, with Where to put it (S4 10, 11); Show agent key
    // with no reason: focus to the field, then to the key shown (S4 12,
    // Product/UX r2 S3 4); the new company's keys before the step (S4 8);
    // S4 9's words.
    focused.length = 0;
    // tools-verify2 r72: the list's reload after Send can be held (and can
    // fail), as a real server's answer takes a moment.
    let holdList: Promise<void> | null = null;
    let listDown = false;
    const co = await mountApp(
      'Companies.vue',
      '/companies?agents=1',
      {},
      withFocus({
        companies: async () => {
          if (holdList) await holdList;
          if (listDown) throw new Error('r72: the list is down');
          return {
            owner: true,
            companies: [main, other],
            broken: [],
            archived: [],
            countries: [],
          };
        },
        companyAgentToken: async (_tok: string, id: string) => ({
          id,
          agentToken: MAIN_KEY,
        }),
        newCompany: async () => ({
          company: { id: 'r99-new-co', name: 'R99 New Co (sample)' },
          approverToken: 'r99-approver-'.padEnd(64, 'a'),
          agentToken: 'r99-agent-'.padEnd(64, 'b'),
          agentKeysNowRequired: false,
        }),
      })
    );
    await until(() => co.byTest('companies-row').length > 0);
    const fromAlert = [
      co.byTest('companies-agents-now').length,
      String(co.byTest('companies-agents-where')[0]?.props.href ?? ''),
    ];
    await press(co.byTest('companies-agent-key')[0]);
    await press(co.byTest('companies-act-send')[0]);
    await until(() => focused.length > 0);
    const coNoReason = [...focused];
    fire(co.where('id', 'companies-act-reason')[0], 'r97: for the agent');
    let releaseList = () => {};
    holdList = new Promise<void>((r) => (releaseList = r));
    const checksBefore = focusChecks.length;
    // Not awaited: Send waits for the held reload.
    const sent = press(co.byTest('companies-act-send')[0]);
    // tools-verify2 r72: while the list reloads, the key and the list stay
    // on the page; lead r99 addendum 1: focus is already on the key, found
    // there, before the list answers.
    await new Promise((r) => setTimeout(r, 60));
    const whileReloading = [
      co.byTest('companies-revealed').length,
      co.where('id', 'companies-revealed-token').length,
      co.byTest('companies-row').length,
      focused.length,
      focusChecks.slice(checksBefore),
    ];
    releaseList();
    holdList = null;
    await sent;
    await until(() => focused.length > 1);
    await until(() => focusChecks.length > checksBefore);
    const coShown = [...focused];
    const coShownFound = focusChecks.slice(checksBefore);
    // The reload fails: the key just shown stays, the list's error above it.
    focused.length = 0;
    listDown = true;
    const checksDown = focusChecks.length;
    await press(co.byTest('companies-agent-key')[0]);
    fire(co.where('id', 'companies-act-reason')[0], 'r72: again, list down');
    await press(co.byTest('companies-act-send')[0]);
    await until(() => focused.length > 0);
    await until(() => focusChecks.length > checksDown);
    const whenDown = [
      co.byTest('companies-revealed').length,
      textOf(co.root).includes('Error: r72: the list is down'),
      focused,
      focusChecks.slice(checksDown),
    ];
    listDown = false;
    // lead r99 (verifier-2 r73 note 1): New company reloads the list with
    // keep too: while it's held, the new company's keys, the form and the
    // rows stay on the page.
    fire(co.where('id', 'companies-name')[0], 'R99 New Co (sample)');
    fire(co.where('id', 'companies-id')[0], 'r99-new-co');
    fire(co.where('id', 'companies-country')[0], 'Vietnam');
    holdList = new Promise<void>((r) => (releaseList = r));
    const createSent = (
      co.byTest('companies-new')[0]?.props.onSubmit as
        | ((e: unknown) => Promise<unknown>)
        | undefined
    )?.({ preventDefault() {} });
    await new Promise((r) => setTimeout(r, 60));
    const whileCreating = [
      co.byTest('companies-made').length,
      co.byTest('companies-new').length,
      co.byTest('companies-row').length,
    ];
    releaseList();
    holdList = null;
    await createSent;
    co.unmount();
    const companiesSrc = fs.readFileSync(
      path.join(root, 'ui', 'src', 'pages', 'Companies.vue'),
      'utf8'
    );
    t.deepEqual(
      [
        fromAlert,
        coNoReason,
        coShown,
        companiesSrc.indexOf('data-test="companies-made"') <
          companiesSrc.indexOf('data-test="companies-agents-now"'),
        [ses.t('companies.notAgain'), ses.t('companies.revealedNotAgain')],
        whileReloading,
        coShownFound,
        whenDown,
        whileCreating,
      ],
      [
        [1, '/agent-key?where=1'],
        ['#companies-act-reason'],
        ['#companies-act-reason', '#companies-revealed-token'],
        true,
        [
          'Shown on this page only. You can show them again from the list; each time is recorded.',
          'Shown on this page only. You can show it again from the list; each time is recorded.',
        ],
        [1, 1, 2, 2, [{ sel: '#companies-revealed-token', found: true }]],
        [{ sel: '#companies-revealed-token', found: true }],
        [
          1,
          true,
          ['#companies-revealed-token'],
          [{ sel: '#companies-revealed-token', found: true }],
        ],
        [1, 1, 2],
      ],
      'Companies: from the installation alert, Connect your agents with Where to put it; Show agent key with no reason: focus to the field, then to the key shown, found on the page (tools-verify2 r72: while the list reloads the key and the rows stay; lead r99: focus is on the key before the list answers; a failed reload keeps the key under the error); the new company’s keys come before the step; Product/UX’s words'
    );

    // 10e. Cashiers: Revoke with no reason: focus to the field (S4 12).
    focused.length = 0;
    const cr = await mountApp(
      'Cashiers.vue',
      '/till/cashiers',
      {},
      withFocus({
        cashiers: async () => ({
          cashiers: [
            {
              id: 'CSH-0000r097',
              fullName: 'R97 Stub (sample)',
              madeAt: AT,
              madeBy: 'Demo Owner',
              revokedAt: null,
              revokedBy: null,
              revokeReason: null,
            },
          ],
        }),
        agentAccess: async () => view(closed(), null),
      })
    );
    await until(() => cr.byTest('cashiers-revoke').length > 0);
    await press(cr.byTest('cashiers-revoke')[0]);
    await press(cr.byTest('cashiers-revoke-send')[0]);
    await until(() => focused.length > 0);
    const crFocus = [...focused];
    cr.unmount();
    t.deepEqual(
      crFocus,
      ['#cashiers-revoke-reason'],
      'Cashiers: Revoke with no reason: focus to the field'
    );

    // 9e. Cashiers: the step only while the agent hasn't sent its key; on
    // the page, after the dialog, focus on Connect your agent.
    const cashierStep = async (keyInUseAt: string | null) => {
      focused.length = 0;
      const m = await mountApp(
        'Cashiers.vue',
        '/till/cashiers',
        {},
        withFocus({
          cashiers: async () => ({ cashiers: [] }),
          agentAccess: async () => view({ ...closed(), keyInUseAt }, null),
          newCashier: async () => ({
            cashier: {
              id: 'CSH-0000r090',
              fullName: 'R90 Stub (sample)',
              madeAt: null,
              madeBy: 'Demo Owner',
              revokedAt: null,
              revokedBy: null,
              revokeReason: null,
            },
            token: `pacioli-cashier-${'9a'.repeat(32)}`,
            agentTokenNowRequired: true,
          }),
        })
      );
      await until(() => m.byTest('cashiers-agent-before').length > 0);
      fire(m.where('id', 'cashiers-name')[0], 'R90 Stub (sample)');
      fire(m.where('id', 'cashiers-reason')[0], 'r90: stub');
      const form = m.byTest('cashiers-new')[0];
      await (form?.props.onSubmit as ((e: unknown) => unknown) | undefined)?.({
        preventDefault() {},
      });
      await until(() => m.byTest('cashiers-made').length > 0);
      const inDialog = m.byTest('cashiers-agent-note').length;
      await press(m.byTest('cashiers-made-close')[0]);
      const out = [
        inDialog,
        m.byTest('cashiers-made').length,
        m.byTest('cashiers-agent-note').length,
        [...focused],
        flat(m.byTest('cashiers-notice')[0]),
      ];
      m.unmount();
      return out;
    };
    t.deepEqual(
      [await cashierStep(null), await cashierStep(AT)],
      [
        [0, 0, 1, ['[data-test="cashiers-agent-connect"]'], ''],
        [
          0,
          0,
          0,
          ['[data-test="cashiers-notice"]'],
          ses.t('cashiers.added', { name: 'R90 Stub (sample)' }),
        ],
      ],
      'Cashiers: the sign-in’s dialog holds no step; after it, Next: connect your agent on the page with focus on its button, only while the agent hasn’t sent its key; with no step (lead r97), “{name} added” on the page, with focus on it'
    );

    // 9f. Agent activity: both tables turn into cards when the content is
    // narrow (the general ledger's rule), each cell but the time labelled.
    const ac = await mountApp(
      'Activity.vue',
      '/activity',
      {},
      withApi({ agentAccess: async () => actView })
    );
    await until(() => ac.byTest('activity-refused-row').length > 0);
    const tables = allNodes(ac.root).filter((n) => n.tag === 'table');
    const classes = tables.map((n) =>
      String(n.props.class ?? '')
        .split(/\s+/)
        .includes('tbl-cards-content')
    );
    const actionRows = allNodes(ac.byTest('activity-table')[0]!).filter(
      (n) => n.tag === 'tr' && n.children.some((c) => c.tag === 'td')
    );
    const unlabelled = actionRows.flatMap((r) =>
      r.children
        .filter((c) => c.tag === 'td')
        .slice(1)
        .filter((c) => !c.props['data-label'] && !c.props.colspan)
        .map(flat)
    );
    ac.unmount();
    t.deepEqual(
      [tables.length, classes, actionRows.length > 0, unlabelled],
      [2, [true, true], true, []],
      'Agent activity: the refused calls and the actions are cards under 800 px of content (tbl-cards-content), every cell after the time labelled'
    );

    // tools-verify2 r72: every focus move the pages asked for in this test
    // found its target on the page when it was due.
    await new Promise((r) => setTimeout(r, 0));
    t.deepEqual(
      [
        focusChecks.length > 10,
        focusChecks.filter((c) => !c.found).map((c) => c.sel),
      ],
      [true, []],
      'every focusAfter the #68 pages asked for found its target on the rendered page a turn later'
    );
  } finally {
    for (const k of ['log', 'warn', 'error', 'info'] as const)
      console[k] = consoleBefore[k];
    if (navBefore) Object.defineProperty(globalThis, 'navigator', navBefore);
    else delete (globalThis as { navigator?: unknown }).navigator;
    ses.signOut();
    if (before.token) ses.signIn(before.token, before.name);
    if (!hadWindow) delete g.window;
    for (const [k, v] of Object.entries(storesBefore))
      if (v === undefined) delete gs[k];
      else gs[k] = v;
  }
  t.end();
});

test('r162 (#69): a redeeming invoice’s Ledger lines list the loyalty line and balance, on approval and on cancel, as the signed posting', async (t) => {
  const fyo = getFyo();
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  const expense = await leaf('Expense');
  await agentTool('create_party', {
    idempotencyKey: key('r162-party'),
    name: 'R162 Loyal Customer',
    role: 'Customer',
  });
  await agentTool('create_item', {
    idempotencyKey: key('r162-item'),
    name: 'R162 Beans',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: expense,
    tax: null,
  });
  await agentTool('create_loyalty_program', {
    idempotencyKey: key('r162-program'),
    name: 'R162 Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await agentTool('set_customer_loyalty_program', {
    idempotencyKey: key('r162-enrol'),
    party: 'R162 Loyal Customer',
    program: 'R162 Club',
  });
  const decide = async (name: string, action: 'submit' | 'cancel') => {
    const req = await agentTool('request_approval', {
      idempotencyKey: key('r162-req'),
      schemaName: 'SalesInvoice',
      name,
      ...(action === 'cancel' ? { action } : {}),
    });
    const id = String(req.approval.id);
    const a = (await api.getApproval(APPROVER_TOKEN, id)).approval;
    await api.decide(APPROVER_TOKEN, id, {
      decision: 'approve',
      approverId: 'Demo Approver',
      reason: 'checked (synthetic, r162)',
    });
    await agentTool(
      action === 'cancel' ? 'cancel_document' : 'submit_document',
      {
        idempotencyKey: key('r162-do'),
        schemaName: 'SalesInvoice',
        name,
      }
    );
    return a;
  };
  const draft = (rate: string, extra: Record<string, unknown> = {}) =>
    agentTool('create_draft_sales_invoice', {
      idempotencyKey: key('r162-inv'),
      party: 'R162 Loyal Customer',
      date: '2026-10-05',
      items: [{ item: 'R162 Beans', quantity: 1, rate, tax: null }],
      ...extra,
    });
  // 1000 points earned, then 500 of them (5.00) redeemed on a 200.00 sale.
  await decide((await draft('1000.00')).name, 'submit');
  const inv = await draft('200.00', { redeemLoyaltyPoints: 500 });
  t.equal(inv.grandTotal, '195.00', 'the sale: 200.00 less 500 × 0.01');
  const byAccount = (
    rows: { account: string; debit: string; credit: string }[]
  ) => {
    const m = new Map<string, bigint>();
    for (const r of rows)
      m.set(
        r.account,
        (m.get(r.account) ?? 0n) +
          (toUnits(r.debit) ?? 0n) -
          (toUnits(r.credit) ?? 0n)
      );
    return [...m]
      .filter(([, u]) => u !== 0n)
      .map(([a, u]) => [a, unitsToString(u)])
      .sort();
  };
  const submit = await decide(inv.name, 'submit');
  const sv = documentView(submit.snapshot, 'USD');
  t.deepEqual(
    [sv.balanced, sv.totals, sv.partial],
    [true, { debit: '200.00', credit: '200.00' }, null],
    'the approval’s Ledger lines balance: 195.00 + 5.00 against 200.00'
  );
  t.deepEqual(
    sv.lines
      .filter((l) => l.account === expense)
      .map((l) => [l.debit, l.credit, l.party]),
    [['5.00', '0.00', null]],
    'they list the loyalty line: the program’s expense account, 5.00 Dr'
  );
  t.deepEqual(
    byAccount(sv.lines),
    byAccount(submit.posting ?? []),
    'line for line by account, what the approval signs it posts'
  );
  const posted = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: inv.name, reverted: false },
    })) as { account: string; debit: unknown; credit: unknown }[]
  ).map((r) => ({
    account: r.account,
    debit: fyo.pesa(r.debit as string).round(2),
    credit: fyo.pesa(r.credit as string).round(2),
  }));
  t.deepEqual(
    byAccount(posted),
    byAccount(sv.lines),
    'and the rows it posted are the same'
  );
  const cancel = await decide(inv.name, 'cancel');
  t.equal(
    cancel.posting ?? null,
    null,
    'a cancel approval has no "what posts" card'
  );
  const cv = documentView(cancel.snapshot, 'USD');
  t.deepEqual(
    [cv.cancel, cv.balanced, cv.totals],
    [true, true, { debit: '200.00', credit: '200.00' }],
    'the cancel’s Ledger lines balance too, with no warning'
  );
  t.deepEqual(
    byAccount(cv.lines),
    byAccount(sv.lines),
    'the same lines it reverses'
  );
});

test('ui r124 (#69 D1): the invoice page on the suite’s server: payments and credits, Still owed, the waiting payment, its history (the bookkeeper’s sample)', async (t) => {
  const { amt } = await import('../src/lib/format');
  const fyo = getFyo();
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  await agentTool('create_party', {
    idempotencyKey: key('r124-party'),
    name: 'R124 Blue Door Cafe',
    role: 'Customer',
  });
  await agentTool('create_item', {
    idempotencyKey: key('r124-item'),
    name: 'R124 Catering',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax: null,
  });
  // A part payment needs partial payments on: on for this test only.
  const partialBefore = Boolean(
    await fyo.getValue('AccountingSettings', 'enablePartialPayment')
  );
  if (!partialBefore)
    await agentTool('update_accounting_settings', {
      idempotencyKey: key('r124-partial-on'),
      enablePartialPayment: true,
    });
  try {
    const approve = async (id: string) =>
      api.decide(APPROVER_TOKEN, id, {
        decision: 'approve',
        approverId: 'R124 Owner',
        reason: 'checked (synthetic, r124)',
      });
    const postSingle = async (schemaName: string, name: string) => {
      const req = await agentTool('request_approval', {
        idempotencyKey: key('r124-req'),
        schemaName,
        name,
      });
      await approve(String(req.approval.id));
      await agentTool('submit_document', {
        idempotencyKey: key('r124-post'),
        schemaName,
        name,
      });
      return String(req.approval.id);
    };
    // The invoice, due 2026-02-27. Approval A, approved; then the draft
    // changes to 330.00 (as r39 does), and B is approved and posts it: A
    // was never used.
    const inv = (
      await agentTool('create_draft_sales_invoice', {
        idempotencyKey: key('r124-inv'),
        party: 'R124 Blue Door Cafe',
        date: '2026-02-02',
        dueDate: '2026-02-27',
        items: [
          { item: 'R124 Catering', quantity: 2, rate: '110.00', tax: null },
        ],
      })
    ).name as string;
    const single = await agentTool('request_approval', {
      idempotencyKey: key('r124-inv-single'),
      schemaName: 'SalesInvoice',
      name: inv,
    });
    await approve(String(single.approval.id));
    const invDoc = await fyo.doc.getDoc('SalesInvoice', inv, {
      skipDocumentCache: true,
    });
    await (invDoc.items as import('fyo/model/doc').Doc[])[0].set('quantity', 3);
    await invDoc.sync();
    const usedId = await postSingle('SalesInvoice', inv);
    // A credit note of 110.00, a payment of 100.00 (both posted), and a
    // draft payment of 20.00 waiting for its approval.
    const cn = (
      await agentTool('create_draft_credit_note', {
        idempotencyKey: key('r124-cn'),
        invoiceType: 'SalesInvoice',
        invoice: inv,
        date: '2026-02-05',
        lines: [{ item: 'R124 Catering', quantity: 1 }],
      })
    ).name as string;
    await postSingle('SalesInvoice', cn);
    const pay1 = (
      await agentTool('create_draft_payment', {
        idempotencyKey: key('r124-pay1'),
        invoiceType: 'SalesInvoice',
        invoice: inv,
        date: '2026-02-10',
        amount: '100.00',
        cashAccount: 'Cash',
        paymentMethod: 'Cash',
      })
    ).payment.name as string;
    await postSingle('Payment', pay1);
    const pay2 = (
      await agentTool('create_draft_payment', {
        idempotencyKey: key('r124-pay2'),
        invoiceType: 'SalesInvoice',
        invoice: inv,
        date: '2026-02-12',
        amount: '20.00',
        cashAccount: 'Cash',
        paymentMethod: 'Cash',
      })
    ).payment.name as string;
    const waitReq = await agentTool('request_approval', {
      idempotencyKey: key('r124-pay2-req'),
      schemaName: 'Payment',
      name: pay2,
    });
    const waitId = String(waitReq.approval.id);

    // The server's view: what the page must show.
    const view = await api.view<{
      document: Record<string, unknown>;
      history: { event: string; ref: string | null }[];
    }>(APPROVER_TOKEN, `document/SalesInvoice/${encodeURIComponent(inv)}`);
    const vd = view.document;
    t.deepEqual(
      [
        (
          vd.settlements as { kind: string; name: string; amount: string }[]
        ).map((r) => [r.kind, r.name, r.amount]),
        vd.stillOwed,
        vd.owedTies,
        (
          vd.waitingPayments as { name: string; approval: { id: string } }[]
        ).map((w) => [w.name, w.approval?.id]),
      ],
      [
        [
          ['creditNote', cn, '110.00'],
          ['payment', pay1, '100.00'],
        ],
        '120.00',
        true,
        [[pay2, waitId]],
      ],
      'the server: the credit note 110.00 and the payment 100.00; 120.00 still owed, tied; the draft payment waits on its approval'
    );
    t.ok(
      typeof vd.daysOverdue === 'number' && vd.daysOverdue > 0,
      `the server: ${String(vd.daysOverdue)} days overdue (due 2026-02-27)`
    );

    const m = await mountApp('DocumentPage.vue', `/doc/SalesInvoice/${inv}`, {
      schemaName: 'SalesInvoice',
      name: inv,
    });
    for (let i = 0; i < 40 && !m.byTest('doc-payments').length; i++)
      await settle(2);
    const flat = (n: TestNode | undefined) =>
      n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
    const rows = m.byTest('doc-payment');
    const cell = (r: TestNode) =>
      r.children.filter((c) => c.tag === 'td').map((c) => flat(c));
    const links = m.byTest('doc-payment-link').map((n) => n.props.href);
    const owed = flat(m.byTest('doc-still-owed')[0]);
    const waiting = m.byTest('doc-waiting-row');
    const review = m.byTest('doc-waiting-review')[0];
    t.deepEqual(
      [
        rows.map((r) => r.props['data-kind']),
        rows.map((r) => cell(r).slice(1)),
        links,
      ],
      [
        ['creditNote', 'payment'],
        [
          [
            `${translate('en', 'docType.SalesInvoice.return')} ${cn}`,
            translate('en', 'settle.kind.creditNote'),
            amt('110.00'),
          ],
          [
            `${translate('en', 'docType.Payment')} ${pay1}`,
            `${translate('en', 'settle.kind.payment')} · Cash`,
            amt('100.00'),
          ],
        ],
        [`/doc/SalesInvoice/${cn}`, `/doc/Payment/${pay1}`],
      ],
      'Payments and credits: the credit note and the payment, oldest first, each with its document (linked), how, and amount'
    );
    t.deepEqual(
      [
        flat(m.byTest('doc-still-owed-amount')[0]),
        owed.startsWith(`${translate('en', 'settle.owed')}:`),
        flat(m.byTest('doc-due')[0]),
        flat(m.byTest('doc-overdue')[0]),
        m.byTest('doc-no-tie').length,
      ],
      [
        amt('120.00'),
        true,
        translate('en', 'settle.due', { date: '2026-02-27' }),
        translateCount('en', 'settle.overdue', vd.daysOverdue as number),
        0,
      ],
      'it ends in Still owed 120.00, the due date and the days overdue; they tie, so no warning'
    );
    const state = m.byTest('doc-waiting-state')[0];
    t.deepEqual(
      [
        waiting.length,
        waiting.map(
          (w) =>
            flat(w).startsWith(translate('en', 'settle.waiting')) &&
            flat(w).includes(pay2) &&
            flat(w).includes(amt('20.00'))
        ),
        state?.props['data-state'],
        state && flat(state),
        waiting.flatMap((w) =>
          allNodes(w).filter((n) => n.props['data-status'] !== undefined)
        ).length,
        review?.props.href,
        review && flat(review),
        m.byTest('doc-waiting-see').length,
      ],
      [
        1,
        [true],
        'pending',
        translate('en', 'settle.waitingPending'),
        0,
        `/a/${waitId}`,
        translate('en', 'settle.review.payment'),
        0,
      ],
      'lead r129: the draft payment under "Not posted yet:", 20.00, "Waiting for your approval" (no Pending badge), with "Review the payment" opening its approval'
    );
    // Lead r129 (S3.3): the card says Still owed, so the header doesn't.
    t.deepEqual(
      [
        m.byTest('doc-field').length > 0,
        m
          .byTest('doc-field')
          .some((n) => n.props['data-field'] === 'field.outstandingAmount'),
      ],
      [true, false],
      "lead r129: the card says Still owed, so the header's outstanding amount is left out"
    );
    t.deepEqual(
      [
        m.byTest('doc-settlements').length,
        flat(m.root).includes(translate('en', 'docPage.notSettledByJe')),
      ],
      [0, false],
      'the old "No posted journal entry settles this invoice." is gone where the view has settlements'
    );

    // The history: the server's events, in its order, each in words.
    const hist = m.byTest('doc-history-row');
    const unusedRow = hist.find(
      (r) =>
        r.props['data-event'] === 'requested' &&
        flat(r).includes(String(single.approval.id))
    );
    const refOf = (r: TestNode) =>
      allNodes(r).find((n) => n.props['data-test'] === 'doc-history-ref')?.props
        .href ?? null;
    t.deepEqual(
      [hist.map((r) => r.props['data-event']), hist.map(refOf)],
      [
        view.history.map((e) => e.event),
        view.history.map((e) => (e.ref ? `/a/${e.ref}` : null)),
      ],
      `History: the server's ${view.history.length} events in its order, each linking its approval or batch`
    );
    t.deepEqual(
      [
        view.history.map((e) => e.event).slice(0, 1),
        view.history.some((e) => e.event === 'posted' && e.ref === usedId),
        unusedRow &&
          allNodes(unusedRow).find(
            (n) => n.props['data-test'] === 'doc-history-status'
          )?.props['data-status'],
        unusedRow &&
          flat(
            allNodes(unusedRow).find(
              (n) => n.props['data-test'] === 'doc-history-unused'
            )
          ).startsWith(translate('en', 'status.unused')),
        unusedRow &&
          flat(
            allNodes(unusedRow).find(
              (n) => n.props['data-test'] === 'doc-history-unused'
            )
          ).includes(usedId),
        hist.some((r) => flat(r).includes(translate('en', 'history.posted'))),
        // Lead r129 (S3.1): approval B's request line has no badge: the
        // lines after it say approved and posted.
        hist
          .filter(
            (r) =>
              r.props['data-event'] === 'requested' &&
              refOf(r) === `/a/${usedId}`
          )
          .map(
            (r) =>
              allNodes(r).filter(
                (n) => n.props['data-test'] === 'doc-history-status'
              ).length
          ),
      ],
      [['drafted'], true, 'unused', false, true, true, [0]],
      'drafted first; posted under approval B; approval A, never used: its "Not used" badge and why (lead r129: the why without "Not used: " again); B\'s request line has no badge (approved and posted say it)'
    );
    t.equal(
      m.byTest('doc-approvals').length,
      0,
      'the History replaces the old approvals list'
    );
    m.unmount();
  } finally {
    if (!partialBefore)
      await agentTool('update_accounting_settings', {
        idempotencyKey: key('r124-partial-off'),
        enablePartialPayment: false,
      });
  }
  t.end();
});

test('ui r129 (#69 D1): the waiting line by its approval’s state, History’s badges, and the header’s Still owed, in en, vi and pl', async (t) => {
  const { settlementsOf, historyOf, withoutStatusLead } = await import(
    '../src/lib/settlements'
  );
  const { amt } = await import('../src/lib/format');
  const ses = await import('../src/lib/session');
  const flat = (n: TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
  const base = viewFixture('document-SalesInvoice-SINV-1001.json');
  // The lead's words (r129), as written in the brief: each language's
  // label, then each state's words, and the link's.
  const WORDS: Record<string, Record<string, string>> = {
    en: {
      label: 'Not posted yet:',
      pending: 'Waiting for your approval',
      approved: 'Approved: your agent posts it next',
      rejected: 'Rejected',
      none: 'No approval open',
      see: 'See the approval',
      owedIn: 'Still owed (VND)',
    },
    vi: {
      label: 'Chưa ghi sổ:',
      pending: 'Đang chờ bạn duyệt',
      approved: 'Đã duyệt: agent sẽ ghi sổ tiếp',
      rejected: 'Bị từ chối',
      none: 'Chưa có phê duyệt đang mở',
      see: 'Xem phê duyệt',
      owedIn: 'Còn phải thanh toán (VND)',
    },
    pl: {
      label: 'Jeszcze niezaksięgowane:',
      pending: 'Czeka na Twoje zatwierdzenie',
      approved: 'Zatwierdzona: agent ją zaksięguje',
      rejected: 'Odrzucona',
      none: 'Brak otwartego zatwierdzenia',
      see: 'Zobacz zatwierdzenie',
      owedIn: 'Pozostało do zapłaty (VND)',
    },
  };
  const wait = (name: string, approval: Record<string, string> | null) => ({
    date: '2026-03-05',
    kind: 'payment',
    schemaName: 'Payment',
    name,
    method: 'Cash',
    amount: '20.00',
    approval,
  });
  const s = settlementsOf(
    {
      ...base.document,
      status: 'Unpaid',
      settlements: [],
      waitingPayments: [
        wait('PAY-9101', { id: 'APR-9101', kind: 'single', status: 'pending' }),
        wait('PAY-9102', {
          id: 'APR-9102',
          kind: 'single',
          status: 'approved',
        }),
        wait('PAY-9103', {
          id: 'APR-9103',
          kind: 'single',
          status: 'rejected',
        }),
        wait('PAY-9104', {
          id: 'APB-9104',
          kind: 'batch',
          status: 'partly-posted',
        }),
        wait('PAY-9105', null),
      ],
      stillOwed: '100.00',
      owedTies: true,
      daysOverdue: null,
    },
    'VND'
  );
  const UNUSED_KEYS = [
    'unused.posted',
    'unused.postedBy',
    'unused.postedThenCancelled',
    'unused.postedByThenCancelled',
    'unused.cancelled',
    'unused.cancelledBy',
    'unused.discarded',
  ];
  const history = historyOf({
    history: [
      {
        at: '2026-03-01T01:00:00.000Z',
        event: 'drafted',
        by: 'Agent',
        ref: null,
      },
      ...[
        'pending',
        'approved',
        'posted',
        'rejected',
        'unused',
        'lapsed',
        'stale',
      ].map((status, i) => ({
        at: `2026-03-01T0${i + 2}:00:00.000Z`,
        event: 'requested',
        by: 'Agent',
        ref: `APR-92${i}`,
        effectiveStatus: status,
      })),
    ],
    approvals: [
      {
        id: 'APR-924',
        action: 'submit',
        decision: null,
        unused: { because: 'posted', by: 'APR-930', message: 'x' },
      },
    ],
  });
  const snapshot = {
    ...base.document,
    currency: 'USD',
    exchangeRate: '25000',
    grandTotal: '120.00',
    baseGrandTotal: '3000000.00',
    outstandingAmount: '3000000.00',
  };
  const lang0 = ses.session.lang;
  const company0 = ses.session.company;
  ses.session.company = { ...(company0 ?? {}), currency: 'VND' } as never;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      ses.session.lang = lang;
      const w = WORDS[lang];
      // Every unused sentence is the badge's word, ": ", then the sentence:
      // what History takes off (lead r129, S3.1).
      t.deepEqual(
        UNUSED_KEYS.filter(
          (k) =>
            !translate(lang, k).startsWith(
              `${translate(lang, 'status.unused')}: `
            )
        ),
        [],
        `${lang}: every unused sentence starts with "${translate(
          lang,
          'status.unused'
        )}: "`
      );

      const pc = await mountPart('PaymentsCredits.vue', {
        s,
        schemaName: 'SalesInvoice',
      });
      try {
        const rows = pc.byTest('doc-waiting-row');
        const stateOf = (r: TestNode) =>
          allNodes(r).find((n) => n.props['data-test'] === 'doc-waiting-state');
        const linkOf = (r: TestNode) =>
          allNodes(r).find(
            (n) =>
              n.tag === 'a' &&
              ['doc-waiting-review', 'doc-waiting-see'].includes(
                String(n.props['data-test'])
              )
          );
        t.deepEqual(
          rows.map((r) => {
            const st = stateOf(r);
            const ln = linkOf(r);
            return [
              flat(r).startsWith(w.label),
              st?.props['data-state'] ?? null,
              st ? flat(st) : null,
              ln ? [ln.props['data-test'], ln.props.href, flat(ln)] : null,
            ];
          }),
          [
            [
              true,
              'pending',
              w.pending,
              [
                'doc-waiting-review',
                '/a/APR-9101',
                translate(lang, 'settle.review.payment'),
              ],
            ],
            [
              true,
              'approved',
              w.approved,
              ['doc-waiting-see', '/a/APR-9102', w.see],
            ],
            [
              true,
              'rejected',
              w.rejected,
              ['doc-waiting-see', '/a/APR-9103', w.see],
            ],
            [
              true,
              'partly-posted',
              translate(lang, 'status.partly-posted'),
              ['doc-waiting-see', '/a/APB-9104', w.see],
            ],
            [true, 'none', w.none, null],
          ],
          `${lang}: "${w.label}" on each line; pending: "${w.pending}" and the review link (no Pending badge); approved: "${w.approved}"; rejected: "${w.rejected}"; another status: its badge; each with "${w.see}"; no approval: "${w.none}", no link`
        );
      } finally {
        pc.unmount();
      }

      const h = await mountPart('DocumentHistory.vue', {
        rows: history,
        schemaName: 'SalesInvoice',
        name: 'SINV-1001',
        label: 'SINV-1001',
        documentStatus: 'Paid',
      });
      try {
        const req = h
          .byTest('doc-history-row')
          .filter((r) => r.props['data-event'] === 'requested');
        const badgeOf = (r: TestNode) =>
          allNodes(r).find((n) => n.props['data-test'] === 'doc-history-status')
            ?.props['data-status'] ?? null;
        const note = flat(h.byTest('doc-history-unused')[0]);
        const whole = translate(lang, 'unused.postedBy', {
          document: 'SINV-1001',
          by: 'APR-930',
        });
        t.deepEqual(
          [req.map(badgeOf), note, note === whole],
          [
            ['pending', null, null, null, 'unused', 'lapsed', 'stale'],
            withoutStatusLead(whole, translate(lang, 'status.unused')),
            false,
          ],
          `${lang}: History's badge only where the lines after don't tell it (pending, not used, lapsed, stale); the why without "${translate(
            lang,
            'status.unused'
          )}: " again: "${note}"`
        );
      } finally {
        h.unmount();
      }

      const shown = await mountPart('DocumentContent.vue', { snapshot });
      const hidden = await mountPart('DocumentContent.vue', {
        snapshot,
        hideOutstanding: true,
      });
      try {
        const field = shown
          .byTest('doc-field')
          .find((n) => n.props['data-field'] === 'field.outstandingAmount');
        t.deepEqual(
          [
            field &&
              allNodes(field)
                .filter((n) => n.tag === 'dt' || n.tag === 'dd')
                .map((n) => flat(n)),
            hidden
              .byTest('doc-field')
              .some((n) => n.props['data-field'] === 'field.outstandingAmount'),
          ],
          // flat() reads any space as one (pl groups with no-break spaces).
          [[`${w.owedIn}:`, amt('3000000.00').replace(/\s+/g, ' ')], false],
          `${lang}: a USD invoice's outstanding amount is in the company currency: "${
            w.owedIn
          }: ${amt(
            '3000000.00'
          )}", not in USD; left out when the payments card says it`
        );
      } finally {
        shown.unmount();
        hidden.unmount();
      }
    }
  } finally {
    ses.session.lang = lang0;
    ses.session.company = company0;
  }
  t.end();
});

test('ui r124 (#69 D1): payments and credits by case: foreign, a credit note, rows that don’t tie, a draft not asked yet, an older view', async (t) => {
  const {
    settlementsOf,
    historyOf,
    settlementKindKey,
    reviewKey,
    historyEventKey,
  } = await import('../src/lib/settlements');
  const { amt } = await import('../src/lib/format');
  const base = viewFixture('document-SalesInvoice-SINV-1001.json');
  const row = (o: Record<string, unknown>) => ({
    date: '2026-03-01',
    kind: 'payment',
    schemaName: 'Payment',
    name: 'PAY-9001',
    method: 'Bank transfer',
    amount: '50.00',
    ...o,
  });
  const inv = (o: Record<string, unknown>) => ({
    ...base.document,
    status: 'PartlyPaid',
    dueDate: '2026-03-31',
    settlements: [row({})],
    waitingPayments: [],
    stillOwed: '70.00',
    owedTies: true,
    daysOverdue: null,
    ...o,
  });
  // The model.
  t.equal(
    settlementsOf(base.document, 'VND'),
    null,
    'a view before #69 (no settlements): null'
  );
  t.equal(settlementsOf(null, 'VND'), null, 'no document: null');
  const eur = settlementsOf(
    inv({ currency: 'EUR', settlements: [row({ foreignAmount: '2.00' })] }),
    'VND'
  );
  t.deepEqual(
    [eur?.foreignCurrency, eur?.rows[0].foreignAmount, eur?.isCreditNote],
    ['EUR', '2.00', false],
    'a foreign invoice: its currency, each row’s foreign amount'
  );
  const note = settlementsOf(
    inv({
      appliedToOriginal: { name: 'SINV-1001', amount: '30.00' },
      settlements: [],
    }),
    'VND'
  );
  t.deepEqual(
    [note?.isCreditNote, note?.creditNote, note?.rows],
    [true, { original: 'SINV-1001', applied: '30.00' }, []],
    'a credit note: what it took off its original; no refunds yet'
  );
  t.deepEqual(
    [
      settlementsOf(inv({ daysOverdue: 0 }), 'VND')?.daysOverdue,
      settlementsOf(inv({ owedTies: 'yes' }), 'VND')?.owedTies,
      settlementsOf(
        inv({ settlements: [null, { kind: 'payment' }, row({})] }),
        'VND'
      )?.rows.length,
    ],
    [null, null, 1],
    'malformed: 0 days is not overdue; a tie that isn’t true/false is unknown; a row without an amount left out'
  );
  t.deepEqual(
    [
      ['payment', 'creditNote', 'journal', 'revaluation', 'loyalty', 'odd'].map(
        settlementKindKey
      ),
      ['payment', 'creditNote', 'journal', 'revaluation', 'odd'].map(reviewKey),
      [
        'drafted',
        'requested',
        'approved',
        'rejected',
        'posted',
        'cancelled',
        'confirmed',
        'odd',
      ].map(historyEventKey),
    ],
    [
      [
        'settle.kind.payment',
        'settle.kind.creditNote',
        'settle.kind.journal',
        'settle.kind.revaluation',
        'settle.kind.loyalty',
        null,
      ],
      [
        'settle.review.payment',
        'settle.review.creditNote',
        'settle.review.journal',
        'settle.review.revaluation',
        'settle.review.approval',
      ],
      [
        'history.drafted',
        'history.requested',
        'history.approved',
        'history.rejected',
        'history.posted',
        'history.cancelled',
        'history.confirmed',
        null,
      ],
    ],
    'each kind, review link and event in words; one not known: as given (null)'
  );
  t.equal(
    historyOf({ approvals: [] }),
    null,
    'a view without history: null (the approvals list stays)'
  );
  t.deepEqual(
    historyOf({
      history: [
        { at: null, event: 'drafted', by: null, ref: null },
        {
          at: '2026-03-01T01:00:00.000Z',
          event: 'requested',
          by: 'agent',
          ref: 'APR-1',
          effectiveStatus: 'unused',
        },
        {
          at: '2026-03-01T02:00:00.000Z',
          event: 'approved',
          by: 'Owner',
          ref: 'APR-1',
        },
        {
          at: '2026-03-01T03:00:00.000Z',
          event: 'approved',
          by: 'Owner',
          ref: 'APB-1',
        },
      ],
      approvals: [
        {
          id: 'APR-1',
          action: 'submit',
          decision: { approverKind: 'delegate', approverId: 'delegate-sample' },
          unused: { because: 'posted', by: null, message: 'x' },
        },
      ],
      batches: [{ id: 'APB-1', position: 2, itemCount: 3, decision: null }],
    })?.map((r) => [
      r.refKind,
      r.action,
      r.decision?.approverKind ?? null,
      r.position,
      r.unused?.because ?? null,
    ]),
    [
      [null, null, null, null, null],
      ['single', 'submit', null, null, 'posted'],
      ['single', 'submit', 'delegate', null, null],
      ['batch', null, null, 2, null],
    ],
    'each history line with its approval or batch: the decider on a decision, the why on an unused request, a batch’s place'
  );

  // The page, mounted with each case.
  const pageWith = async (
    document: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ) => {
    const m = await mountApp(
      'DocumentPage.vue',
      '/doc/SalesInvoice/SINV-1001',
      { schemaName: 'SalesInvoice', name: 'SINV-1001' },
      {
        'lib/useApi': {
          api: {
            ...api,
            view: (
              tk: string,
              n: string,
              q?: Record<string, string | undefined>
            ) =>
              n.startsWith('document/')
                ? Promise.resolve({ ...base, ...extra, document })
                : api.view(tk, n, q),
          },
          token: () => APPROVER_TOKEN,
          handleError: String,
        },
      }
    );
    for (let i = 0; i < 40 && !m.byTest('doc-status').length; i++)
      await settle(2);
    return m;
  };
  const flat = (n: TestNode | undefined) =>
    n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

  // The fixture predates #69; an invoice's view then gave settledBy.
  const old = await pageWith({ ...base.document, settledBy: [] });
  t.deepEqual(
    [
      old.byTest('doc-payments').length,
      flat(old.byTest('doc-settlements')[0]).includes(
        translate('en', 'docPage.notSettledByJe')
      ),
      old.byTest('doc-history').length,
      old.byTest('doc-approvals').length,
    ],
    [0, true, 0, 1],
    'an older view (no settlements, no history): the journal-entry settlements card and the approvals list, as before'
  );
  old.unmount();

  const draft = await pageWith(
    inv({
      status: 'Draft',
      submitted: false,
      settlements: [],
      stillOwed: null,
      owedTies: null,
    })
  );
  t.equal(
    draft.byTest('doc-payments').length,
    0,
    'a draft owes nothing yet: no Payments and credits'
  );
  draft.unmount();

  const fx = await pageWith(
    inv({
      currency: 'EUR',
      companyCurrency: 'VND',
      foreignOutstanding: '3.00',
      settlements: [
        row({
          kind: 'journal',
          schemaName: 'JournalEntry',
          name: 'JV-9001',
          method: null,
          foreignAmount: '2.00',
        }),
      ],
      owedTies: false,
      waitingPayments: [
        {
          date: '2026-03-05',
          kind: 'payment',
          schemaName: 'Payment',
          name: 'PAY-9002',
          method: 'Cash',
          amount: '20.00',
          approval: null,
        },
      ],
    }),
    { history: [{ at: null, event: 'drafted', by: null, ref: null }] }
  );
  const fxHead = fx.byTest('doc-payments-rows')[0];
  t.deepEqual(
    [
      fxHead &&
        flat(fxHead).includes(
          translate('en', 'settle.col.inCurrency', { currency: 'EUR' })
        ),
      flat(fx.byTest('doc-still-owed-amount')[0]),
      fx.byTest('doc-no-tie').length,
      fx.byTest('doc-waiting-state')[0]?.props['data-state'],
      flat(fx.byTest('doc-waiting-state')[0]),
      fx.byTest('doc-waiting-review').length +
        fx.byTest('doc-waiting-see').length,
      flat(fx.byTest('doc-history-row')[0]).includes(
        translate('en', 'history.byUnknown')
      ),
    ],
    [
      true,
      `${amt('70.00')} · ${amt('3.00', 'EUR')} EUR`,
      1,
      'none',
      translate('en', 'settle.noApproval'),
      0,
      true,
    ],
    'foreign: an In EUR column; Still owed in the company currency, then in EUR; rows that don’t tie say so; a draft with no approval open says "No approval open" (lead r129), with no link; drafted by no one known says so'
  );
  fx.unmount();

  const cnPage = await pageWith(
    inv({
      isReturn: true,
      returnAgainst: 'SINV-0999',
      appliedToOriginal: { name: 'SINV-0999', amount: '30.00' },
      settlements: [],
      stillOwed: '20.00',
      daysOverdue: null,
    })
  );
  const applied = cnPage.byTest('doc-applied')[0];
  t.deepEqual(
    [
      flat(cnPage.byTest('doc-payments')[0]).startsWith(
        translate('en', 'settle.titleNote')
      ),
      applied && allNodes(applied).find((n) => n.tag === 'a')?.props.href,
      flat(cnPage.byTest('doc-payments-none')[0]),
      flat(cnPage.byTest('doc-still-owed')[0]).startsWith(
        `${translate('en', 'settle.owedBack')}:`
      ),
      cnPage.byTest('doc-due').length,
      cnPage.byTest('doc-overdue').length,
    ],
    [
      true,
      '/doc/SalesInvoice/SINV-0999',
      translate('en', 'settle.noneNote'),
      true,
      0,
      0,
    ],
    'a credit note: what it took off its original (linked), no refunds yet, still owed back; no due date or overdue'
  );
  cnPage.unmount();
  t.end();
});

test('#87 (lead r164): a decision with an earlier approver key is said as one, not as tampered', async (t) => {
  const { session } = await import('../src/lib/session');
  const record = path.join(root, 'ui/src/components/DecisionRecord.vue');
  const badge = path.join(root, 'ui/src/components/StatusBadge.vue');
  // SSR escapes the words' apostrophes ("can't"): decode before comparing.
  const text = (h: string) =>
    h
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  const decision = (
    signatureCheck: string,
    signatureValid: boolean | null
  ) => ({
    decision: 'approve',
    approverId: 'Lan',
    approverKind: 'human',
    reason: 'checked',
    decidedAt: '2026-04-20T10:00:00Z',
    keyId: '0123456789abcdef',
    signatureValid,
    signatureCheck,
  });
  for (const lang of ['en', 'vi', 'pl'] as const) {
    session.lang = lang;
    const earlier = await renderSfc(record, {
      decision: decision('earlierKey', null),
      effectiveStatus: 'unverifiable',
    });
    t.ok(
      text(earlier).includes(translate(lang, 'decision.signatureEarlierKey')) &&
        text(earlier).includes(translate(lang, 'decision.approveAgain')) &&
        !text(earlier).includes(translate(lang, 'decision.signatureInvalid')) &&
        /data-check="earlierKey"/.test(earlier) &&
        /data-tone="warn"/.test(earlier),
      `${lang}: approved, not posted, an earlier key: said so (a warning), and to approve it again; not "invalid"`
    );
    const postedEarlier = await renderSfc(record, {
      decision: decision('earlierKey', null),
      effectiveStatus: 'posted',
    });
    t.ok(
      text(postedEarlier).includes(
        translate(lang, 'decision.signatureEarlierKey')
      ) &&
        !text(postedEarlier).includes(translate(lang, 'decision.approveAgain')),
      `${lang}: posted with an earlier key: said so, nothing to approve again`
    );
    const noKey = await renderSfc(record, {
      decision: decision('noKey', null),
      effectiveStatus: 'unverifiable',
    });
    t.ok(
      text(noKey).includes(translate(lang, 'decision.signatureNoKey')) &&
        !text(noKey).includes(translate(lang, 'decision.signatureInvalid')),
      `${lang}: no key recorded: unchecked, not "invalid"`
    );
    const tampered = await renderSfc(record, {
      decision: decision('invalid', false),
      effectiveStatus: 'invalid',
    });
    t.ok(
      text(tampered).includes(translate(lang, 'decision.signatureInvalid')) &&
        !/data-test="decision-signature-uncheckable"/.test(tampered),
      `${lang}: failing under its own key: still "SIGNATURE INVALID"`
    );
    const shown = await renderSfc(badge, {
      status: 'approved',
      effectiveStatus: 'unverifiable',
    });
    t.ok(
      /data-status="unverifiable"/.test(shown) &&
        text(shown).includes(translate(lang, 'status.unverifiable')),
      `${lang}: the badge says "${translate(lang, 'status.unverifiable')}"`
    );
  }
  session.lang = 'en';
  t.equal(translate('en', 'status.unverifiable'), 'Approve again');
  t.equal(
    postingNotice({
      decision: { decision: 'approve' },
      posted: 0,
      documents: 1,
      effectiveStatus: 'unverifiable',
    }),
    null,
    'no "the agent posts it next" for one that posts nothing'
  );
  t.notEqual(
    postingNotice({
      decision: { decision: 'approve' },
      posted: 0,
      documents: 1,
      effectiveStatus: 'approved',
    }),
    null,
    'control: an approved one still says it'
  );
});

test('cleanup: approval UI server', async (t) => {
  await server?.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  delete process.env.PACIOLI_UI_DIR;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});

test('ui r18 add: page mode on a real server: "/" is the setup page; the page claims, then creates', async (t) => {
  // After the main server's cleanup: the core is one per process.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ui-setup-'));
  const ui = path.join(dir, 'ui');
  fs.mkdirSync(ui);
  fs.writeFileSync(
    path.join(ui, 'index.html'),
    '<!doctype html><div id="app"></div>\n'
  );
  const claimFile = path.join(dir, 'approver.claimed');
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  process.env.PACIOLI_UI_DIR = ui;
  process.env.PACIOLI_SETUP_CLAIM_FILE = claimFile;
  let s: RunningServer | undefined;
  try {
    // Env mode (the default), a plugin's first run: "/" still sends the
    // Human to /setup for the token, as before.
    s = await startServer({
      port: 0,
      dbPath: path.join(dir, 'env.books.db'),
      newCompany,
    });
    const envRoot = await fetch(`${s.url}/`, { redirect: 'manual' });
    t.deepEqual(
      [envRoot.status, envRoot.headers.get('location')],
      [302, '/setup'],
      'env mode, the token not shown: "/" → /setup, as before'
    );
    await envRoot.arrayBuffer();
    await s.close();
    s = undefined;

    // Page mode, no company: "/" serves the UI (its setup page claims).
    s = await startServer({
      port: 0,
      dbPath: path.join(dir, 'page.books.db'),
      newCompany: {},
      companySetup: 'page',
    });
    const url = s.url;
    const home = await fetch(`${url}/`, { redirect: 'manual' });
    t.deepEqual(
      [
        home.status,
        (home.headers.get('content-type') ?? '').split(';')[0],
        (await home.text()).includes('id="app"'),
      ],
      [200, 'text/html', true],
      'page mode, the token not shown: "/" serves the UI, not a redirect'
    );
    // The page as a browser runs it: same origin (the browser's headers).
    const browser = createApi(`${url}/`, (input, init) =>
      fetch(input, {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string>),
          'sec-fetch-site': 'same-origin',
          origin: url,
        },
      })
    );
    const status = await browser.setupStatus();
    t.deepEqual(
      [status.setupNeeded, status.claim],
      [true, { required: true, done: false }],
      'the page polls: setup needed, the claim pending'
    );
    const shown = await browser.claimToken();
    t.equal(shown.token, APPROVER_TOKEN, 'the page shows the approver token');
    const again = await browser.claimToken().catch((e) => e);
    t.deepEqual(
      [(again as ApiError).status, (again as ApiError).code],
      [410, 'already_shown'],
      'once: a second claim is 410 already_shown'
    );
    const outside = await createApi(`${url}/`)
      .claimToken()
      .catch((e) => e);
    t.equal(
      (outside as ApiError).status,
      403,
      'not from outside a browser page (no same-origin headers): 403'
    );
    const vn = (status.countries ?? []).find((c) => c.code === 'vn')!;
    const form = {
      ...formFor(vn, '2026-11-29', 'Công ty TNHH Thiết Lập Mẫu'),
      fiscalYearStart: fiscalYearStartFrom('2027-03-31'),
      fiscalYearEnd: '2027-03-31',
    };
    const agent = await browser
      .createCompany(AGENT_TOKEN, setupBody(form))
      .catch((e) => e);
    t.equal(
      (agent as ApiError).code,
      'setup_not_for_agents',
      "the agent's token cannot create it"
    );
    const made = await browser.createCompany(shown.token, setupBody(form));
    t.deepEqual(
      [
        made.company.fiscalYearStart,
        made.company.fiscalYearEnd,
        made.company.currency,
      ],
      ['2026-04-01', '2027-03-31', 'VND'],
      'created with the token the page showed; the year as stated (the end given)'
    );
    t.deepEqual(
      await browser.setupStatus(),
      { setupNeeded: false },
      'the poll sees it done'
    );
    const after = await fetch(`${url}/`, { redirect: 'manual' });
    t.equal(after.status, 200, '"/" serves the UI after setup');
    await after.arrayBuffer();
  } finally {
    await s?.close();
    delete process.env.PACIOLI_APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    delete process.env.PACIOLI_UI_DIR;
    delete process.env.PACIOLI_SETUP_CLAIM_FILE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('ui r10: line descriptions on approval pages, from the stored snapshot only', async (t) => {
  // The core's file made at ddaa40e0 (approval-content-v1): its approvals
  // and batches were recorded before invoice lines carried a description;
  // its live invoices have one on every line.
  const FIXTURE_TOKEN = 'fixture-approver-token-acv1-0123456789';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ui-acv1-'));
  const copy = path.join(dir, 'acv1.books.db');
  fs.copyFileSync(
    path.join(
      root,
      'tests',
      'fixtures',
      'approval-content-v1',
      'approval-content-v1.books.db'
    ),
    copy
  );
  process.env.PACIOLI_APPROVER_TOKEN = FIXTURE_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  // The file exists, so newCompany is not used.
  const legacy = await startServer({ port: 0, dbPath: copy, newCompany });
  try {
    const a = createApi(`${legacy.url}/`);
    const live = async (schemaName: string, name: string) =>
      (
        (
          await a.view<DocumentViewPayload>(
            FIXTURE_TOKEN,
            `document/${schemaName}/${encodeURIComponent(name)}`
          )
        ).document.items as { description?: string | null }[]
      ).map((i) => i.description);

    // Old approvals: no description in the snapshot, so none shown, even
    // though the live draft has them (never fetched from it).
    const approvals = (await a.listApprovals(FIXTURE_TOKEN)).approvals;
    const single = approvals; // single approvals (batches: kind=batch)
    t.ok(single.length >= 3, `${single.length} single approvals from before`);
    for (const s of single) {
      const one = (await a.getApproval(FIXTURE_TOKEN, s.id)).approval;
      const snap = one.snapshot as Snapshot & {
        items: Record<string, unknown>[];
      };
      const shown = documentView(snap, 'VND').items.map((i) => i.description);
      t.ok(
        snap.items.every((i) => !('description' in i)),
        `${snap.name}: the old snapshot has no description`
      );
      t.deepEqual(
        shown,
        snap.items.map(() => undefined),
        `${snap.name}: so the approval page shows none`
      );
      t.ok(
        (await live(String(snap.schemaName), String(snap.name))).every(
          (d) => typeof d === 'string' && d
        ),
        `${snap.name}: although the live draft has one on every line`
      );
    }
    const batches = (await a.listBatches(FIXTURE_TOKEN)).batches;
    t.equal(batches.length, 2, 'two batches from before');
    for (const b of batches) {
      const full = (await a.getBatch(FIXTURE_TOKEN, b.id)).batch;
      for (const item of full.items ?? []) {
        const snap = item.snapshot as Snapshot & {
          items: Record<string, unknown>[];
        };
        t.deepEqual(
          documentView(snap, 'VND').items.map((i) => i.description),
          snap.items.map(() => undefined),
          `${b.id} ${snap.name}: none shown`
        );
      }
    }

    // A new approval of the same invoice: the snapshot carries each line's
    // description, and that is what the page shows.
    const res = await fetch(`${legacy.url}/api/agent-tools/request_approval`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${AGENT_TOKEN}`,
      },
      body: JSON.stringify({
        agentId: 'ui-test-agent',
        reason: 'ui test',
        idempotencyKey: 'ui-r10-describe-1005',
        schemaName: 'SalesInvoice',
        name: 'SINV-1005',
      }),
    });
    const json = (await res.json()) as {
      success: boolean;
      result?: { approval?: { id: string }; id?: string };
    };
    const req = json.result ?? {};
    t.ok(res.status === 200 && json.success, 'a new approval is requested');
    const fresh = (
      await a.getApproval(FIXTURE_TOKEN, req.approval?.id ?? req.id ?? '')
    ).approval;
    const freshShown = documentView(fresh.snapshot, 'VND').items.map(
      (i) => i.description
    );
    t.deepEqual(
      freshShown,
      await live('SalesInvoice', 'SINV-1005'),
      'a new approval shows each line description, as stored'
    );
    t.ok(
      freshShown.every((d) => typeof d === 'string' && d),
      'one on every line'
    );
  } finally {
    await legacy.close();
    delete process.env.PACIOLI_APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('ui r25 (#21): the till: counts, scans, the cart, payment, one key per sale, the section’s sums', async (t) => {
  const till = await import('../src/lib/till');
  // 1. A count, exactly (VND notes; cents that floats would lose).
  t.equal(
    till.countTotal([
      { denomination: '500000', count: 3 },
      { denomination: '200000', count: 2 },
      { denomination: '1000', count: 7 },
    ]),
    '1907000.00',
    'Σ denomination × count, VND'
  );
  t.equal(
    till.countTotal([
      { denomination: '0.10', count: 3 },
      { denomination: '0.05', count: 1 },
    ]),
    '0.35',
    'cents exactly (0.1 × 3 is 0.30, not 0.30000000000000004)'
  );
  t.deepEqual(
    till.countBody(['100', '50', '20'], {
      '100': ' 2 ',
      '50': 'x',
      '20': '1.5',
    }),
    [
      { denomination: '100', count: 2 },
      { denomination: '50', count: 0 },
      { denomination: '20', count: 0 },
    ],
    'only whole counts are sent; the page says the others are wrong'
  );

  // 2. A scan: a plain code, or a weight barcode.
  const w = { prefix: '21', itemCodeDigits: 5, weightDigits: 5 };
  t.deepEqual(
    till.parseScan('211234501250', w),
    { code: '12345', weight: '1250' },
    'prefix, item code, weight'
  );
  t.equal(till.scanQuantity('1250', 'Kg'), '1.25', 'grams to kg, exactly');
  t.equal(till.scanQuantity('3', 'Unit'), '3', 'else in the item’s unit');
  t.equal(till.scanQuantity(null, 'Unit'), '1', 'a plain code is one');
  t.deepEqual(
    till.parseScan('8934567890123', w),
    { code: '8934567890123', weight: null },
    'another length: a plain barcode'
  );
  t.deepEqual(
    till.parseScan('221234501250', w),
    { code: '221234501250', weight: null },
    'another prefix: a plain barcode'
  );
  t.deepEqual(
    till.parseScan(' ABC ', null),
    { code: 'ABC', weight: null },
    'no weight barcodes set'
  );

  // 3. The cart.
  const item = (over: Partial<import('../src/lib/till').TillItem> = {}) => ({
    item: 'TEA',
    itemName: 'Tea',
    barcode: '8930000000017',
    unit: 'Unit',
    rate: '25000',
    tax: null,
    stocked: true,
    available: '5',
    trackedBy: null,
    ...over,
  });
  const cart = till.addToCart([], item());
  till.addToCart(cart, item());
  t.equal(cart.length, 1, 'the same item again adds to its line');
  t.equal(cart[0].quantity, '2', 'two of it');
  cart[0].rate = '20000';
  till.addToCart(cart, item());
  t.equal(cart.length, 2, 'a line at a changed rate stays its own');
  t.deepEqual(
    till.cartIssues([]).map((x) => x.key),
    ['till.issue.empty']
  );
  t.deepEqual(
    till
      .cartIssues([
        { item: item(), quantity: '0', rate: '1', discountPercent: '0' },
        { item: item(), quantity: '6', rate: '1', discountPercent: '101' },
      ])
      .map((x) => `${x.line}:${x.key}`),
    ['0:till.issue.quantity', '1:till.issue.discount', '1:till.issue.stock'],
    'zero, a discount over 100 %, more than is available'
  );
  t.deepEqual(
    till.cartBody(
      [
        { item: item(), quantity: '2', rate: '25000', discountPercent: '0' },
        { item: item(), quantity: '1', rate: '20000', discountPercent: '10' },
      ],
      true
    ),
    [
      { item: 'TEA', quantity: '2' },
      { item: 'TEA', quantity: '1', rate: '20000', discountPercent: '10' },
    ],
    'the rate only where changed, the discount only where given'
  );
  t.deepEqual(
    till.cartBody(
      [{ item: item(), quantity: '1', rate: '1', discountPercent: '0' }],
      false
    ),
    [{ item: 'TEA', quantity: '1' }],
    'a till that can’t change rates never sends one'
  );

  // 4. Payment against the server's total; change in cash only.
  const methods = [
    { name: 'Cash', type: 'Cash' as const, account: '1111' },
    { name: 'Card', type: 'Bank' as const, account: '1121' },
  ];
  const pay = (cash: string, card: string) =>
    till.paymentState(
      '95000',
      [
        { method: 'Cash', amount: cash },
        { method: 'Card', amount: card },
      ],
      methods
    );
  t.deepEqual(
    pay('50000', ''),
    { paid: '50000.00', due: '45000.00', change: '0.00', problem: 'short' },
    'short'
  );
  t.deepEqual(
    pay('100000', ''),
    { paid: '100000.00', due: '0.00', change: '5000.00', problem: null },
    'change from cash'
  );
  t.equal(pay('0', '96000').problem, 'nonCashOver', 'a card over the total');
  t.equal(pay('5,000', '').problem, 'amount', 'not a number');
  t.deepEqual(
    till.paymentsBody(
      [
        { method: 'Cash', amount: '100000' },
        { method: 'Card', amount: '' },
      ],
      '5000.00',
      methods
    ),
    [{ method: 'Cash', amount: '95000.00' }],
    'cash is sent net of the change; an empty method isn’t sent'
  );

  // 5. One key per sale: a retry after no answer is the same request.
  t.equal(till.failureKind(new ApiError(0, 'NETWORK', 'x')), 'notRecorded');
  t.equal(till.failureKind(new ApiError(503, '503', 'x')), 'notRecorded');
  t.equal(till.failureKind(new ApiError(400, 'INVALID', 'x')), 'refused');
  t.equal(till.failureKind(new ApiError(401, 'UNAUTHORIZED', 'x')), 'signIn');
  const seen: { idempotencyKey: string; n: number }[] = [];
  let answer: 'none' | 'ok' | 'no' = 'none';
  let k = 0;
  const s = till.onceSender<{ n: number }, string>(
    async (b) => {
      seen.push(b);
      if (answer === 'none') throw new ApiError(0, 'NETWORK', 'offline');
      if (answer === 'no') throw new ApiError(400, 'INVALID', 'refused');
      return b.idempotencyKey;
    },
    () => `K${++k}`
  );
  await s.send({ n: 1 }).catch(() => undefined);
  t.ok(s.pending, 'no answer: still pending');
  await s.send({ n: 2 }).then(
    () => t.fail('a second send while one waits'),
    () => t.pass('a second send is refused while one waits')
  );
  answer = 'ok';
  t.equal(await s.retry(), 'K1', 'the retry carries the first key');
  t.deepEqual(seen[1], seen[0], 'and exactly the first body');
  t.notOk(s.pending, 'answered: no longer pending');
  answer = 'no';
  await s.send({ n: 3 }).catch(() => undefined);
  t.equal(seen[2].idempotencyKey, 'K2', 'the next sale has a new key');
  t.notOk(s.pending, 'a refusal isn’t pending: nothing was recorded');

  // 6. The stored section's own sums.
  const section: import('../src/lib/till').TillSection = {
    session: 'TS-0001',
    till: 'Front counter',
    cashier: 'Demo Owner',
    openedAt: '2026-11-30T01:00:00Z',
    closedAt: '2026-11-30T11:00:00Z',
    currency: 'VND',
    sales: { count: 3, total: '285000.00' },
    returns: { count: 1, total: '25000.00' },
    discounts: '15000.00',
    taxes: '25909.00',
    loyaltyRedeemed: { points: '10', amount: '10000.00' },
    byMethod: [
      {
        method: 'Cash',
        type: 'Cash',
        account: '1111',
        taken: '190000.00',
        refunded: '25000.00',
      },
      {
        method: 'Card',
        type: 'Bank',
        account: '1121',
        taken: '95000.00',
        refunded: '0.00',
      },
    ],
    openingCount: [{ denomination: '100000', count: 5 }],
    openingTotal: '500000.00',
    expectedCash: '665000.00',
    closingCount: [
      { denomination: '100000', count: 6 },
      { denomination: '50000', count: 1 },
      { denomination: '10000', count: 1 },
    ],
    closingTotal: '660000.00',
    difference: '-5000.00',
    // r29: signed as the core keeps it (tillSectionOf): a shortage negative.
    overShort: {
      account: '1381 - Tài sản thiếu chờ xử lý',
      amount: '-5000.00',
    },
    cashOut: { account: '1121', amount: '600000.00' },
  };
  t.deepEqual(till.sectionProblems(section), [], 'a section that adds up');
  t.deepEqual(
    till.sectionProblems({
      ...section,
      overShort: {
        account: '1381 - Tài sản thiếu chờ xử lý',
        amount: '5000.00',
      },
    }),
    ['till.problem.overShort'],
    'r29: the over/short is signed as the difference (the core’s rule): a shortage given as +5,000 is flagged'
  );
  t.deepEqual(
    till.sectionProblems({ ...section, expectedCash: '670000.00' }),
    ['till.problem.expected', 'till.problem.difference'],
    'expected cash that isn’t opening + taken − refunded'
  );
  t.deepEqual(
    till.sectionProblems({
      ...section,
      overShort: { account: '1381', amount: '4000.00' },
    }),
    ['till.problem.overShort'],
    'an over/short line that isn’t the difference'
  );
  t.deepEqual(
    till.sectionProblems({
      ...section,
      openingTotal: '400000.00',
      expectedCash: '565000.00',
      difference: '95000.00',
      overShort: { account: '3381', amount: '95000.00' },
    }),
    ['till.problem.openingCount'],
    'an opening total its notes don’t make'
  );
  t.equal(till.tillSectionOf({ till: section }), section);
  t.equal(till.tillSectionOf({ documents: 1 }), null);
  t.end();
});

test('ui r25 (#21): owner-run said on every till page; the receipt never a tax invoice; no storage; the section on the approval', async (t) => {
  const { session } = await import('../src/lib/session');
  const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const pages = [
    'ui/src/pages/Till.vue',
    'ui/src/pages/TillClose.vue',
    'ui/src/pages/TillSessions.vue',
    'ui/src/pages/TillSession.vue',
  ];
  // #58: that each till page says so is checked on the mounted pages, on
  // the suite's server ("ui #58 (#21): the till pages, mounted …").
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.ok(
      translate(lang, 'till.ownerRun').length > 10,
      `${lang}: "anyone at this screen can approve"`
    );
  t.equal(
    translate('en', 'till.ownerRun'),
    'Anyone at this screen can approve.',
    'in plain words'
  );
  const owner = await renderSfc(
    path.join(root, 'ui/src/components/till/OwnerRunLine.vue'),
    {}
  );
  t.ok(owner.includes('Anyone at this screen can approve.'), 'rendered');

  // The receipt (tools-dev's model, r33): rendered in each language, VN and
  // US; outside its two disclaimers, no word of a tax or VAT invoice.
  const receipt = (vatInvoiceFollows: boolean, isReturn = false) => ({
    receipt: {
      pdf: '/api/view/till-receipt/SINV-1042?cashTendered=50000',
      number: 'SINV-1042',
      session: 'TS-0001',
      till: 'Front counter',
      at: '2026-11-30T03:15:00Z',
      customer: 'Walk-in Customer',
      currency: 'VND',
      lines: [
        {
          itemName: 'Tea',
          quantity: '2',
          unit: 'Unit',
          rate: '25000',
          discount: '5000',
          amount: '45000',
        },
      ],
      netTotal: '45000',
      discountTotal: '5000',
      taxTotal: '4500',
      grandTotal: '49500',
      payments: [{ method: 'Cash', amount: '49500' }],
      change: '500',
      coupon: null,
      loyaltyRedeemed: null,
      isReturn,
      vatInvoiceFollows,
    },
  });
  const INVOICE =
    /tax invoice|vat invoice|invoice|hóa đơn|gtgt|faktur|paragon/i;
  const file = path.join(root, 'ui/src/components/till/TillReceipt.vue');
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      for (const [country, ret] of [
        ['Vietnam', false],
        ['United States', false],
        ['Vietnam', true],
      ] as const) {
        const html = await renderSfc(file, receipt(country === 'Vietnam', ret));
        const rest = html.replace(
          /<p[^>]*data-test="till-receipt-(not-invoice|vat-follows)"[^>]*>[\s\S]*?<\/p>/g,
          ''
        );
        t.notOk(
          INVOICE.test(rest.replace(/<[^>]+>/g, ' ')),
          `${lang}, ${country}${
            ret ? ', return' : ''
          }: no invoice words outside the disclaimers`
        );
        t.ok(html.includes('SINV-1042'), `${lang}: the draft’s own number`);
        t.ok(html.includes('TS-0001'), `${lang}: the session`);
        t.ok(
          html.includes('data-test="till-receipt-not-invoice"'),
          `${lang}: says it is not a tax invoice`
        );
        t.equal(
          html.includes('data-test="till-receipt-vat-follows"'),
          country !== 'United States',
          `${lang}, ${country}: the VAT invoice follows (Vietnam only)`
        );
        t.notOk(
          /draft|nháp|robocz/i.test(html.replace(/<[^>]+>/g, ' ')),
          `${lang}: no DRAFT mark`
        );
      }
    }
  } finally {
    session.lang = before;
  }
  t.ok(
    /not|không|nie/.test(
      (['en', 'vi', 'pl'] as const)
        .map((l) => translate(l, 'till.receipt.notInvoice'))
        .join(' ')
    ) &&
      (['en', 'vi', 'pl'] as const).every((l) =>
        /\b(not|không|nie)\b/i.test(translate(l, 'till.receipt.notInvoice'))
      ),
    'the disclaimer says it is not one, in every language'
  );

  // No storage: nothing the till types or sends is kept in the browser.
  const tillFiles = [
    ...pages,
    'ui/src/lib/till.ts',
    'ui/src/lib/useTillSend.ts',
    ...fs
      .readdirSync(path.join(root, 'ui/src/components/till'))
      .map((f) => `ui/src/components/till/${f}`),
  ];
  for (const f of tillFiles)
    t.notOk(
      /localStorage|sessionStorage|indexedDB|document\.cookie/.test(read(f)),
      `${f}: no browser storage`
    );

  // #58: "Not recorded" is checked on the mounted till page ("ui #58
  // (#21): the till pages, mounted …").

  // #58: the approval page's stored till section, above the summary, is
  // checked on the mounted batch page ("ui r33 (#21)", step 9).
  // #58: that the closing page opens the approval and never decides or
  // posts is checked on the mounted page ("ui #58 (#21): the till pages,
  // mounted …").

  // Rendered: the section, stored and as a preview, in words.
  const sec = path.join(root, 'ui/src/components/till/TillSectionCard.vue');
  const stored = await renderSfc(sec, {
    section: {
      session: 'TS-0001',
      till: 'Front counter',
      cashier: 'Demo Owner',
      openedAt: '2026-11-30T01:00:00Z',
      closedAt: '2026-11-30T11:00:00Z',
      currency: 'USD',
      sales: { count: 2, total: '30.00' },
      returns: { count: 0, total: '0.00' },
      discounts: '0.00',
      taxes: '2.00',
      loyaltyRedeemed: { points: '0', amount: '0.00' },
      byMethod: [
        {
          method: 'Cash',
          type: 'Cash',
          account: 'Cash In Hand',
          taken: '30.00',
          refunded: '0.00',
        },
      ],
      openingCount: [{ denomination: '20', count: 5 }],
      openingTotal: '100.00',
      expectedCash: '130.00',
      closingCount: [
        { denomination: '20', count: 6 },
        { denomination: '10', count: 1 },
        { denomination: '1', count: 1 },
      ],
      closingTotal: '131.00',
      difference: '1.00',
      overShort: { account: 'Cash Over/Short', amount: '1.00' },
      cashOut: null,
    },
    source: 'stored',
  });
  const text = stored.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  t.ok(
    text.includes('Cash over by $1.00') || /Cash over by .?1\.00/.test(text),
    'over, in words'
  );
  t.ok(/Expected in the drawer \$?130\.00/.test(text), 'expected cash');
  t.ok(text.includes('Cash Over/Short'), 'the over/short account');
  t.notOk(stored.includes('till-section-problems'), 'it adds up: no warning');
  t.ok(!text.includes('Preview'), 'stored: not a preview');

  // #58: the scan field at Enter (r25 probe) is checked on the mounted
  // till page ("ui #58 (#21): the till pages, mounted …").

  // #58: the routes and the nav's Till group: on the mounted nav ("ui #58
  // (#21): the till pages, mounted …").
  t.end();
});
