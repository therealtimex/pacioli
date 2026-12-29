/**
 * yarn rta:check: invariants 15–18 of Spike 04 on RTA's own data, run
 * locally only. It reads `~/.pacioli/rta/` (or `--dir`), never writes there,
 * and builds its companies in memory. The output contains RTA figures:
 * keep it out of the repository, commits and notes (shared rule 9).
 *
 *   yarn rta:check [--dir <rta dir>] [--db <company file>] [--only 15,16,17,18,23]
 *                  [--sales-account <code>] [--purchase-account <code>]
 *                  [--seller-tax-id <the company's tax code>]
 *                  [--through 2026-MM] [--bank <currency>=<code> …]
 *                  [--blank-rate KCT|KKKNT|0]
 *
 * 15 Opening. A company with the Vietnam pack gets its chart and its
 *    1/1/2026 opening balances from CĐSPS 2025's closing columns through
 *    import_chart_from_trial_balance and import_opening_balances, approved
 *    in one batch. Its trial balance on 1/1/2026 must equal CĐSPS's
 *    closing balance on every leaf account; the only differences allowed
 *    are the import's whole-đồng roundings, each printed. With `--db`, a
 *    copy of that company file is checked instead (every difference is
 *    printed; each must be under 1 đồng and they must sum to zero).
 *    Foreign-currency accounts come from `derived/fx-opening-2026.json`
 *    (`{ date, accounts: { "<code>": { currency, foreign, vnd } } }`): the
 *    chart import creates them in their currency, the opening posts each
 *    one's VND balance with its foreign balance. After posting, each
 *    account's foreign balance must equal `foreign`: the opening's fidelity
 *    to the file, since that is where it came from. Its VND balance, which
 *    came from CĐSPS, must equal the file's `vnd` within the whole-đồng
 *    rounding: the independent check of the file. Where the chart has 515-08 / 635-08, they are set as the
 *    exchange gain / loss accounts (update_accounting_settings).
 * 16 2025 replay. A 2025 company gets CĐSPS's 1/1/2025 opening balances,
 *    then NKC 2025 through import_journal. At 31/12/2025 its trial balance
 *    must equal CĐSPS's closing balances, allowing only the roundings and
 *    the vouchers rounded to nothing (each per account). The refused
 *    vouchers must account for the difference between NKC's period total
 *    and CĐSPS's. NKC and the 2025 opening have no foreign amounts, so
 *    their lines on foreign-currency accounts post as fxAdjustment lines
 *    (VND only), counted in the report: acceptable for this replay
 *    company only, since it leaves the foreign balances untouched.
 *    get_trial_balance_tt133 for 2025 must balance, equal get_trial_balance
 *    on every leaf, and give each parent as the sum of its children.
 * 17 Q3 2026 VAT. Sales e-invoice XML and the purchase list for Q3 2026
 *    (`source/2026/`), imported and posted; sales, output VAT, purchases,
 *    input VAT and VAT carried forward must equal `expected.json`
 *    (`q3_2026: { sales, outputVat, purchases, inputVat,
 *    vatCarriedForward }`), with no invoice refused. Sales lines go to
 *    `--sales-account` (default 5113; give the leaf when 5113 has
 *    sub-accounts), purchase lines to `--purchase-account` (default 64227).
 *    A USD or EUR invoice on the VND purchase list is booked at the list's
 *    VND amounts and printed as converted. The purchase list is the one
 *    whose name says q3 when source/2026 has several. On the posted ledger,
 *    get_vat_invoice_list must give the same four figures, its VAT must be
 *    the Q3 movement on 33311 and 1331 in get_trial_balance_tt133, and that
 *    must agree with get_trial_balance as in 16. Skipped until those files
 *    exist.
 * 18 Re-import. Every import above, run again with new keys, creates
 *    nothing, and the counts of accounts, parties, documents, ledger rows
 *    and import records are unchanged.
 *
 * 23 Backfill (Spike 05; runs with `--db`, on a copy of the company file
 *    taken with SQLite's online backup). For each month from January to
 *    `--through` (default 2026-09):
 *    - each bank account's balance at the statement's last day ("Đến/ To")
 *      equals the VCB statement's closing balance, in the account's
 *      currency (the VND balance for a VND account, the foreign balance
 *      for USD and EUR). The statements are `source/2026/vcb/*` (.xls,
 *      .xlsx or CSV, read by the vcb layout); each currency's account is
 *      the one Bank account in it, or `--bank VND=1121-01`;
 *    - each quarter's VAT (get_vat_invoice_list) equals `expected.json`
 *      `q<n>_2026`: sales, output VAT, purchases, input VAT, and VAT
 *      carried forward as the return computes it: max(0, the previous
 *      return's carried forward + input − output);
 *    - the trial balance balances, and get_trial_balance_tt133 agrees;
 *    - re-importing every source creates nothing and finds no conflict:
 *      the VND, USD and EUR statements (each in its account's currency),
 *      the sales e-invoice XML, the sales lists (`sales-lists/`) and
 *      purchase lists (`purchases/`) of the quarters checked. Refused rows
 *      are listed, not failures.
 *
 * `--blank-rate` is the VAT category of list rows with no rate and no VAT,
 * passed to every `vat-list` import as `blankRate`, as the books were
 * imported. Without it such rows are refused (listed in 23).
 *
 * Copies of the company file go in a private temporary directory
 * (`rta-check-XXXXXX`, mode 700) that is removed at exit. A run that was
 * killed leaves its copy: each run first removes its own stale copies,
 * those directories older than an hour that hold only plain SQLite files
 * (no subdirectory, no symlink). One of ours that holds anything else is
 * left alone and named in a line of its own.
 *
 * Exit code 1 if an invariant fails. A skipped invariant is printed with
 * what is missing.
 */
import { randomBytes } from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { createServerFyo } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { initializeInstance } from 'setup/initialization';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from 'agent-tools/batches';
import { Units, ZERO, abs, formatUnits, parseUnits } from 'agent-tools/decimal';
import { loadAccountIndex } from 'agent-tools/imports/accounts';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { getForeignBalance } from 'models/baseModels/JournalEntry/foreignCurrency';
import { parseNkc } from 'agent-tools/imports/nkc';
import { roundBalanced } from 'agent-tools/imports/rounding';
import {
  inferHierarchy,
  parseTrialBalance,
} from 'agent-tools/imports/trialBalance';
import { invokeAgentTool } from 'agent-tools/invoke';
import { moveBookStartOpening } from 'reports/statements/ledger';
import { parseCsv } from 'models/bank/csv';
import Database from 'better-sqlite3';
import { normalizeStatement } from 'agent-tools/imports/bankLayouts';
import { parseSourceDate } from 'agent-tools/imports/nkc';
import { fold } from 'agent-tools/imports/vatInvoices';
import { getCurrencyMinorUnit } from 'utils/currency';

/* ---------------- arguments and files ---------------- */

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const DIR = flag('dir') ?? path.join(os.homedir(), '.pacioli', 'rta');
const DB = flag('db');
const ONLY = new Set(
  (flag('only') ?? (DB ? '15,16,17,18,23' : '15,16,17,18'))
    .split(',')
    .map((s) => s.trim())
);
/** The last month invariant 23 checks, `YYYY-MM` (default 2026-09). */
const THROUGH = flag('through') ?? '2026-09';
/** `--blank-rate KCT`: the category of list rows with no rate and no VAT. */
const BLANK_RATE = flag('blank-rate');
const blankRate = BLANK_RATE ? { blankRate: BLANK_RATE } : {};
/** `--bank VND=1121-01` (repeatable): the account a currency's statements are for. */
const BANK_FLAGS = new Map(
  args.flatMap((a, i) =>
    a === '--bank' && args[i + 1]?.includes('=')
      ? [args[i + 1].split('=') as [string, string]]
      : []
  )
);
const XLSX_CSV = path.join(
  __dirname,
  '..',
  '..',
  'agent-tools',
  'xlsx-csv.mjs'
);

function findFile(dir: string, test: RegExp): string | null {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(p, test);
      if (found) return found;
    } else if (test.test(entry.name)) return p;
  }
  return null;
}
function findFiles(dir: string, test: RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = path.join(dir, entry.name);
    return entry.isDirectory()
      ? findFiles(p, test)
      : test.test(entry.name)
      ? [p]
      : [];
  });
}
/**
 * The list for a quarter: the one file, or among several the one whose name
 * says the quarter ("…-q3-2026.csv", "Q03"); null if that is not one file.
 */
function quarterFile(files: string[], quarter: number): string | null {
  if (files.length === 1) return files[0];
  const named = files.filter((f) =>
    new RegExp(`(^|[^a-z0-9])q0?${quarter}([^0-9]|$)`, 'i').test(
      path.basename(f)
    )
  );
  return named.length === 1 ? named[0] : null;
}
const sheetCsv = (file: string, sheet?: string) =>
  execFileSync('node', [XLSX_CSV, file, ...(sheet ? ['--sheet', sheet] : [])], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
const csvOf = (file: string) =>
  /\.xlsx?$/i.test(file) ? sheetCsv(file) : fs.readFileSync(file, 'utf8');

/* ---------------- output ---------------- */

type Verdict = 'PASS' | 'FAIL' | 'SKIP';
const verdicts: [string, Verdict][] = [];
function report(
  id: string,
  title: string,
  verdict: Verdict,
  summary: string,
  details: string[] = []
) {
  verdicts.push([id, verdict]);
  console.log(`\n[${id}] ${title.padEnd(26, '.')} ${verdict}  ${summary}`);
  for (const d of details.slice(0, 200)) console.log(`     ${d}`);
  if (details.length > 200) console.log(`     … ${details.length - 200} more`);
}
const fmt = (u: Units) => formatUnits(u, 0);
/**
 * An amount as the source shows it. Spreadsheet numbers carry binary float
 * noise (31415.300000000003 for 31415.3); the checks stay exact, and the
 * report prints each amount to 15 significant digits, as a spreadsheet keeps
 * it.
 */
function show(u: Units | string): string {
  const units = typeof u === 'string' ? parseUnits(u) : u;
  if (units === null) return String(u);
  return String(Number(Number(formatUnits(units)).toPrecision(15)));
}

/**
 * Run one invariant; an error (a refused import, e.g. a trial balance whose
 * sides differ) is that invariant's FAIL line, not the end of the run.
 */
async function guarded<T>(
  id: string,
  title: string,
  run: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await run();
  } catch (error) {
    const e = error as {
      code?: string;
      message?: string;
      details?: { accounts?: unknown };
    };
    const accounts = Array.isArray(e.details?.accounts)
      ? (e.details!.accounts as unknown[]).map((a) =>
          typeof a === 'string' ? a : JSON.stringify(a)
        )
      : [];
    report(
      id,
      title,
      'FAIL',
      `${e.code ?? (error as Error).name ?? 'Error'}: ${
        e.message ?? String(error)
      }`,
      accounts
    );
    return undefined;
  }
}

/* ---------------- company helpers ---------------- */

const APPROVER_TOKEN = randomBytes(24).toString('hex');
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
let keySeq = 0;
const key = (label: string) => `rta-check-${label}-${Date.now()}-${++keySeq}`;
const who = {
  agentId: 'rta-check',
  reason: 'rta:check local invariant run (scratch company)',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function tool(
  fyo: Fyo,
  name: string,
  input: Record<string, unknown>
): Promise<any> {
  return (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: key(name),
      ...who,
      ...input,
    })
  ).result;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function read(
  fyo: Fyo,
  name: string,
  input: Record<string, unknown>
): Promise<any> {
  return (await invokeAgentTool(fyo, name, input)).result;
}

async function scratchCompany(year: number): Promise<Fyo> {
  const fyo = createServerFyo();
  await setupInstance(
    ':memory:',
    {
      logo: null,
      companyName: `rta:check scratch ${year}`,
      country: 'Vietnam',
      fullname: 'rta:check',
      email: 'rta-check@example.invalid',
      bankName: 'Scratch',
      currency: 'VND',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
      chartOfAccounts: VN_CHART,
    },
    fyo
  );
  return fyo;
}

// The company file is never opened itself: a copy in a private temporary
// directory is, and the directory is removed at exit.
const copies: { fyo: Fyo; dir: string }[] = [];
async function openCopy(file: string): Promise<Fyo> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-check-'));
  fs.chmodSync(dir, 0o700);
  const copy = path.join(dir, path.basename(file));
  // SQLite's online backup: a consistent copy even if the app is running.
  const source = new Database(file, { readonly: true, fileMustExist: true });
  try {
    await source.backup(copy);
  } finally {
    source.close();
  }
  fs.chmodSync(copy, 0o600);
  const fyo = createServerFyo();
  copies.push({ fyo, dir });
  const country = await fyo.db.connectToDatabase(copy);
  await initializeInstance(copy, false, country, fyo);
  return fyo;
}
const COPY_DIR = /^rta-check-[A-Za-z0-9]{6}$/;
const COPY_FILE = /\.(db|db-journal|db-wal|db-shm)$/;
const STALE_MS = 60 * 60 * 1000;

/**
 * Removes copies a killed run left behind: only this script's own
 * directories (`rta-check-` + mkdtemp's six characters, owned by this user,
 * mode 700, older than an hour), and only when every entry is a plain
 * SQLite file (`lstat().isFile()`, not a directory or a symlink). Files are
 * unlinked one by one and the directory removed empty, never recursively.
 * A directory of ours that holds anything else is left alone and returned
 * in `leftAlone`.
 */
function sweepStaleCopies(): { removed: number; leftAlone: string[] } {
  const root = os.tmpdir();
  const uid = process.getuid?.();
  let removed = 0;
  const leftAlone: string[] = [];
  for (const name of fs.readdirSync(root)) {
    if (!COPY_DIR.test(name)) continue;
    const dir = path.join(root, name);
    try {
      const st = fs.lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) continue;
      if (uid !== undefined && st.uid !== uid) continue;
      if ((st.mode & 0o777) !== 0o700) continue;
      const entries = fs
        .readdirSync(dir)
        .map((e) => ({ file: path.join(dir, e), name: e }))
        .map((e) => ({ ...e, st: fs.lstatSync(e.file) }));
      if (!entries.every((e) => e.st.isFile() && COPY_FILE.test(e.name))) {
        leftAlone.push(dir);
        continue;
      }
      // A long run still writing its copy is not stale: the newest time.
      const newest = Math.max(st.mtimeMs, ...entries.map((e) => e.st.mtimeMs));
      if (Date.now() - newest < STALE_MS) continue;
      for (const e of entries) fs.unlinkSync(e.file);
      fs.rmdirSync(dir);
      removed++;
    } catch {
      // Gone already, not ours to read, or not empty now: leave it.
    }
  }
  return { removed, leftAlone };
}

async function removeCopies() {
  for (const { fyo, dir } of copies) {
    await fyo.close().catch(() => undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function approveAndPost(
  fyo: Fyo,
  drafts: { schemaName: string; name: string }[]
) {
  let posted = 0;
  for (let i = 0; i < drafts.length; i += 5000) {
    const req = await tool(fyo, 'request_batch_approval', {
      documents: drafts.slice(i, i + 5000),
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'rta-check',
        approverKind: 'delegate',
        reason: 'scratch replay',
      },
      APPROVER_TOKEN
    );
    const out = await tool(fyo, 'submit_batch', { batchId: req.batch.id });
    if (!out.complete)
      throw new Error(`submit_batch stopped: ${JSON.stringify(out.stoppedAt)}`);
    posted += out.posted;
  }
  return posted;
}

/**
 * get_trial_balance_tt133 (Spike 05) against get_trial_balance (its
 * book-start opening moved as get_trial_balance_tt133 reads it): it balances,
 * every leaf equals the ledger's row for that account, and every parent is
 * the sum of its children (net opening and closing, gross period). Returns
 * the row count and the problems found (none when they agree).
 */
async function tt133Problems(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ rows: number; problems: string[] }> {
  const tt = await read(fyo, 'get_trial_balance_tt133', { fromDate, toDate });
  // core2 r132b (verifier-2 r132 S2-1): read as posted, then moved once
  // below; get_trial_balance's default (core2 r132) would move it twice.
  const tb = await read(fyo, 'get_trial_balance', {
    fromDate,
    toDate,
    bookStartOpening: false,
  });
  // core2 r127 (one book-start rule): get_trial_balance_tt133 follows B01,
  // so the opening entry that starts the books on fromDate is its opening;
  // the ledger's trial balance is read the same way to compare.
  await moveBookStartOpening(fyo, fromDate, tb.accounts, false);
  type Row = Record<string, string> & {
    account: string;
    accountNumber: string | null;
    parentAccount: string | null;
    isGroup: boolean;
  };
  const rows = tt.rows as Row[];
  const u = (x: string) => parseUnits(x) ?? ZERO;
  const problems: string[] = [];
  if (!tt.balanced) problems.push('get_trial_balance_tt133: not balanced');
  const ledger = new Map(
    (tb.accounts as Record<string, string>[]).map((a) => [a.account, a])
  );
  const pairs: [string, string][] = [
    ['openingDebit', 'openingDebit'],
    ['openingCredit', 'openingCredit'],
    ['periodDebit', 'debit'],
    ['periodCredit', 'credit'],
    ['closingDebit', 'closingDebit'],
    ['closingCredit', 'closingCredit'],
  ];
  let leaves = 0;
  for (const r of rows.filter((x) => !x.isGroup)) {
    leaves++;
    const a = ledger.get(r.account);
    if (!a || pairs.some(([x, y]) => u(r[x]) !== u(a[y])))
      problems.push(
        `get_trial_balance_tt133: ${
          r.accountNumber ?? r.account
        } differs from get_trial_balance`
      );
  }
  if (leaves !== ledger.size)
    problems.push(
      `get_trial_balance_tt133: ${leaves} leaves, get_trial_balance ${ledger.size} accounts`
    );
  const net = (r: Row, side: string) =>
    u(r[`${side}Debit`]) - u(r[`${side}Credit`]);
  for (const p of rows.filter((x) => x.isGroup)) {
    const kids = rows.filter((x) => x.parentAccount === p.account);
    if (!kids.length) continue;
    const sum = (f: (r: Row) => Units) => kids.reduce((a, r) => a + f(r), ZERO);
    if (
      sum((r) => net(r, 'opening')) !== net(p, 'opening') ||
      sum((r) => u(r.periodDebit)) !== u(p.periodDebit) ||
      sum((r) => u(r.periodCredit)) !== u(p.periodCredit) ||
      sum((r) => net(r, 'closing')) !== net(p, 'closing')
    )
      problems.push(
        `get_trial_balance_tt133: ${
          p.accountNumber ?? p.account
        } is not the sum of its children`
      );
  }
  return { rows: rows.length, problems };
}

/** Net balance (Dr − Cr) per account code from get_trial_balance. */
async function balancesByCode(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<Map<string, Units>> {
  const tb = await read(fyo, 'get_trial_balance', { fromDate, toDate });
  const index = await loadAccountIndex(fyo);
  const codeOf = new Map<string, string>();
  for (const [code, infos] of index.byCode)
    for (const a of infos) codeOf.set(a.name, code);
  const out = new Map<string, Units>();
  for (const r of tb.accounts as {
    account: string;
    closingDebit: string;
    closingCredit: string;
  }[]) {
    const code = codeOf.get(r.account) ?? r.account;
    out.set(
      code,
      (out.get(code) ?? ZERO) +
        parseUnits(r.closingDebit)! -
        parseUnits(r.closingCredit)!
    );
  }
  return out;
}

async function counts(fyo: Fyo) {
  const out: Record<string, number> = {};
  for (const s of [
    'Account',
    'Party',
    'JournalEntry',
    'SalesInvoice',
    'PurchaseInvoice',
    'AccountingLedgerEntry',
    'AgentImportRecord',
  ]) {
    out[s] = await fyo.db.count(s);
  }
  return out;
}

/* ---------------- CĐSPS ---------------- */

const cdspsFile =
  findFile(path.join(DIR, 'derived'), /^cdsps-2025\.csv$/) ??
  findFile(path.join(DIR, 'source'), /CDSPS.*2025.*\.xlsx$/i);
const nkcFile = findFile(
  path.join(DIR, 'source'),
  /NKC.*2025.*\.(xlsx?|csv)$/i
);

/* ---------------- foreign-currency accounts ---------------- */

interface FxOpening {
  date: string;
  accounts: { code: string; currency: string; foreign: string; vnd: string }[];
}
function fxOpening(): FxOpening | null {
  const file = path.join(DIR, 'derived', 'fx-opening-2026.json');
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    date?: string;
    accounts?: Record<
      string,
      { currency?: string; foreign?: unknown; vnd?: unknown }
    >;
  };
  const accounts = Object.entries(raw.accounts ?? {}).map(([code, a]) => {
    if (!a.currency || a.foreign === undefined || a.vnd === undefined)
      throw new Error(
        `fx-opening-2026.json: ${code} needs currency, foreign and vnd`
      );
    return {
      code,
      currency: a.currency,
      foreign: String(a.foreign),
      vnd: String(a.vnd),
    };
  });
  return { date: raw.date ?? '', accounts };
}
const FX = fxOpening();
const currencies = FX
  ? {
      currencies: FX.accounts.map(({ code, currency }) => ({ code, currency })),
    }
  : {};

/** Exchange gain / loss to 515-08 / 635-08 where the chart has them. */
async function exchangeAccounts(fyo: Fyo): Promise<string> {
  const index = await loadAccountIndex(fyo);
  const set: Record<string, string> = {};
  if (index.byCode.has('515-08')) set.exchangeGainAccount = '515-08';
  if (index.byCode.has('635-08')) set.exchangeLossAccount = '635-08';
  if (!Object.keys(set).length) return 'exchange accounts: the defaults';
  await tool(fyo, 'update_accounting_settings', set);
  return `exchange accounts: ${[
    set.exchangeGainAccount ?? 'gain unchanged',
    set.exchangeLossAccount ?? 'loss unchanged',
  ].join(' / ')}`;
}

function cdsps() {
  if (!cdspsFile) return null;
  const content = csvOf(cdspsFile);
  const parsed = parseTrialBalance(parseCsv(content));
  const hierarchy = inferHierarchy(parsed.rows, new Map());
  const leaves = parsed.rows.filter(
    (r) => !hierarchy.parents.has(r.code) && !/^0/.test(r.code)
  );
  return { content, parsed, leaves };
}

/** Compare Pacioli's balances with expected per code, after the allowances. */
function compare(
  actual: Map<string, Units>,
  expected: Map<string, Units>,
  allowance: Map<string, Units>
) {
  const codes = new Set([...actual.keys(), ...expected.keys()]);
  const diffs: string[] = [];
  for (const code of [...codes].sort()) {
    const a = actual.get(code) ?? ZERO;
    const e = expected.get(code) ?? ZERO;
    const allowed = allowance.get(code) ?? ZERO;
    const residual = a - e - allowed;
    if (abs(residual) > parseUnits('0.001')!) {
      diffs.push(
        `${code}: Pacioli ${fmt(a)}, CĐSPS ${show(e)}, roundings ${show(
          allowed
        )}, unexplained ${show(residual)}`
      );
    }
  }
  return diffs;
}
const addTo = (m: Map<string, Units>, code: string, v: Units) =>
  m.set(code, (m.get(code) ?? ZERO) + v);

/* ---------------- invariants ---------------- */

interface Replay {
  fyo: Fyo;
  reimport: (fyo: Fyo) => Promise<Record<string, number>>;
}
const replays: Replay[] = [];

async function invariant15(tb: NonNullable<ReturnType<typeof cdsps>>) {
  const expected = new Map(
    tb.leaves.map((r) => [r.code, r.closeDr - r.closeCr])
  );
  if (DB) {
    const fyo = await openCopy(DB);
    const actual = await balancesByCode(fyo, '2026-01-01', '2026-01-01');
    const diffs: string[] = [];
    let sum = ZERO;
    let bad = false;
    for (const code of [
      ...new Set([...actual.keys(), ...expected.keys()]),
    ].sort()) {
      const d = (actual.get(code) ?? ZERO) - (expected.get(code) ?? ZERO);
      if (d === ZERO) continue;
      sum += d;
      if (abs(d) >= parseUnits('1')!) bad = true;
      diffs.push(
        `${code}: Pacioli ${fmt(actual.get(code) ?? ZERO)}, CĐSPS ${show(
          expected.get(code) ?? ZERO
        )}, difference ${show(d)}`
      );
    }
    const pass = !bad && abs(sum) <= parseUnits('0.001')!;
    report(
      '15',
      'Opening 1/1/2026 (--db)',
      pass ? 'PASS' : 'FAIL',
      `${diffs.length} differences, each under 1 đồng: ${!bad}`,
      diffs
    );
    return;
  }

  const fyo = await scratchCompany(2026);
  const chart = await tool(fyo, 'import_chart_from_trial_balance', {
    content: tb.content,
    ...currencies,
  });
  const exchange = await exchangeAccounts(fyo);
  const foreignBalances = FX?.accounts.map(({ code, currency, foreign }) => ({
    code,
    currency,
    foreign,
  }));
  const opening = await tool(fyo, 'import_opening_balances', {
    content: tb.content,
    date: '2026-01-01',
    ...(foreignBalances ? { foreignBalances } : {}),
  });
  await approveAndPost(fyo, opening.drafts);
  const actual = await balancesByCode(fyo, '2026-01-01', '2026-01-01');
  // Each foreign-currency account: its foreign and VND balances.
  const fxDiffs: string[] = [];
  const fxLines: string[] = [];
  if (FX && FX.date && FX.date !== '2026-01-01')
    fxDiffs.push(`fx-opening-2026.json is dated ${FX.date}, not 2026-01-01`);
  for (const a of FX?.accounts ?? []) {
    const name = (await getAccountByCode(fyo, a.code))?.name;
    if (!name) {
      fxDiffs.push(`${a.code}: no such account after the import`);
      continue;
    }
    const b = await getForeignBalance(fyo, name, '2026-01-01');
    const foreign = parseUnits(b.foreign.round(12))!;
    const vnd = parseUnits(b.base.round(12))!;
    // The foreign amount was taken from the file: equal means the opening
    // is faithful to it. The VND amount came from CĐSPS: equal (within the
    // whole-đồng rounding) is the independent check of the file.
    const faithful = foreign === parseUnits(a.foreign);
    const agrees = abs(vnd - parseUnits(a.vnd)!) < parseUnits('1')!;
    const line = `${a.code} ${a.currency}: opening ${show(foreign)} ${
      a.currency
    }, FX file ${show(a.foreign)} (fidelity to the file); opening VND ${show(
      vnd
    )} from CĐSPS, FX file ${show(a.vnd)} (independent check)`;
    const problems = [
      ...(faithful ? [] : ['the opening differs from the FX file']),
      ...(agrees ? [] : ["the FX file's VND differs from CĐSPS"]),
    ];
    if (problems.length) fxDiffs.push(`${line}: ${problems.join('; ')}`);
    else fxLines.push(line);
  }
  const allowance = new Map<string, Units>();
  const roundings: string[] = [];
  for (const r of opening.rounding as {
    code: string;
    before: string;
    after: string;
    reason: string;
  }[]) {
    addTo(allowance, r.code, parseUnits(r.after)! - parseUnits(r.before)!);
    roundings.push(
      `rounding ${r.code}: ${show(r.before)} → ${show(r.after)} (${r.reason})`
    );
  }
  const diffs = [...compare(actual, expected, allowance), ...fxDiffs];
  report(
    '15',
    'Opening 1/1/2026',
    diffs.length ? 'FAIL' : 'PASS',
    `${expected.size} leaf accounts, ${
      chart.createdCount
    } sub-accounts created, ${roundings.length} roundings, ${
      FX
        ? `${FX.accounts.length} foreign-currency accounts: opening faithful to the FX file, its VND checked against CĐSPS`
        : 'no fx-opening-2026.json'
    }; ${exchange}`,
    [...diffs, ...fxLines, ...roundings]
  );
  replays.push({
    fyo,
    reimport: async (f) => {
      const c = await tool(f, 'import_chart_from_trial_balance', {
        content: tb.content,
        ...currencies,
      });
      const o = await tool(f, 'import_opening_balances', {
        content: tb.content,
        date: '2026-01-01',
        ...(foreignBalances ? { foreignBalances } : {}),
      });
      return { chart: c.createdCount, opening: o.created ? 1 : 0 };
    },
  });
  return fyo;
}

async function invariant16(tb: NonNullable<ReturnType<typeof cdsps>>) {
  if (!nkcFile)
    return report(
      '16',
      '2025 replay',
      'SKIP',
      `no NKC 2025 workbook under ${DIR}/source`
    );
  const nkc = csvOf(nkcFile);
  const fyo = await scratchCompany(2025);
  await tool(fyo, 'import_chart_from_trial_balance', {
    content: tb.content,
    ...currencies,
  });
  const exchange = await exchangeAccounts(fyo);
  // No foreign amounts in the 2025 sources: VND-only lines (fxAdjustment).
  const opening = await tool(fyo, 'import_opening_balances', {
    content: tb.content,
    date: '2025-01-01',
    balances: 'opening',
    foreignAccountLines: 'fxAdjustment',
  });
  const journal = await tool(fyo, 'import_journal', {
    layout: 'nkc',
    content: nkc,
    foreignAccountLines: 'fxAdjustment',
  });
  const fxOpeningLines = (
    (opening as { fxAdjustmentLines?: unknown[] }).fxAdjustmentLines ?? []
  ).length;
  const fxJournalLines =
    (journal as { fxAdjustmentLines?: number }).fxAdjustmentLines ?? 0;
  const posted = await approveAndPost(fyo, [
    ...opening.drafts,
    ...journal.drafts,
  ]);

  const allowance = new Map<string, Units>();
  for (const r of opening.rounding as {
    code: string;
    before: string;
    after: string;
  }[]) {
    addTo(allowance, r.code, parseUnits(r.after)! - parseUnits(r.before)!);
  }
  for (const v of journal.rounding as {
    changes: { account: string; before: string; after: string }[];
  }[]) {
    for (const c of v.changes)
      addTo(allowance, c.account, parseUnits(c.after)! - parseUnits(c.before)!);
  }
  // Vouchers rounded to nothing: their rows are missing on purpose.
  const parsed = parseNkc(parseCsv(nkc));
  for (const v of parsed.vouchers) {
    if (v.refusal) continue;
    const { amounts } = roundBalanced(
      v.rows.map((r) => r.amount),
      0
    );
    if (amounts.every((a) => a === ZERO))
      for (const r of v.rows) addTo(allowance, r.account, -r.amount);
  }

  const expected = new Map(
    tb.leaves.map((r) => [r.code, r.closeDr - r.closeCr])
  );
  const actual = await balancesByCode(fyo, '2025-01-01', '2025-12-31');
  const diffs = compare(actual, expected, allowance);

  // The refused vouchers explain NKC's excess over CĐSPS.
  const nkcPeriod = parsed.vouchers.reduce(
    (s, v) =>
      s + v.rows.reduce((t, r) => (r.amount > ZERO ? t + r.amount : t), ZERO),
    ZERO
  );
  const cdspsPeriod = tb.leaves.reduce((s, r) => s + r.periodDr, ZERO);
  const refused = journal.refused as {
    amount: string;
    voucherDate: string;
    voucherNo: string;
    reason: string;
  }[];
  const refusedTotal = refused.reduce(
    (s, r) => s + parseUnits(r.amount)!,
    ZERO
  );
  const gap = nkcPeriod - cdspsPeriod;
  const gapOk = abs(gap - refusedTotal) <= parseUnits('0.001')!;
  const tt = await tt133Problems(fyo, '2025-01-01', '2025-12-31');
  const details = [
    `NKC period debit ${show(nkcPeriod)}, CĐSPS period debit ${show(
      cdspsPeriod
    )}, difference ${show(gap)}`,
    `refused vouchers ${refused.length}, debit ${show(refusedTotal)}: ${
      gapOk ? 'equal to the difference' : 'NOT equal to the difference'
    }`,
    ...refused.map(
      (r) =>
        `refused ${r.voucherDate} ${r.voucherNo} ${r.reason} ${show(r.amount)}`
    ),
    ...diffs,
    ...tt.problems,
  ];
  report(
    '16',
    '2025 replay',
    diffs.length || !gapOk || tt.problems.length ? 'FAIL' : 'PASS',
    `${journal.created} vouchers + opening posted (${posted}), ${
      diffs.length
    } unexplained differences, get_trial_balance_tt133 ${tt.rows} rows ${
      tt.problems.length ? 'DISAGREE with' : 'equal to'
    } the ledger, ${
      fxOpeningLines + fxJournalLines
    } lines on foreign-currency accounts as fxAdjustment (opening ${fxOpeningLines}, NKC ${fxJournalLines}; VND only, foreign balances untouched), ${exchange}`,
    details
  );
  replays.push({
    fyo,
    reimport: async (f) => {
      const c = await tool(f, 'import_chart_from_trial_balance', {
        content: tb.content,
        ...currencies,
      });
      const o = await tool(f, 'import_opening_balances', {
        content: tb.content,
        date: '2025-01-01',
        balances: 'opening',
        foreignAccountLines: 'fxAdjustment',
      });
      const j = await tool(f, 'import_journal', {
        layout: 'nkc',
        content: nkc,
        foreignAccountLines: 'fxAdjustment',
      });
      return {
        chart: c.createdCount,
        opening: o.created ? 1 : 0,
        journal: j.created,
      };
    },
  });
}

/** What import_sales_invoices / import_purchase_invoices return (the parts used here). */
interface VatImport {
  created: number;
  existing: number;
  refused: {
    series: string;
    number: string;
    reason: string;
    message: string;
  }[];
  convertedOnList: {
    series: string;
    number: string;
    currency: string;
    original: string | null;
    rate: string | null;
    net: string;
    vat: string;
  }[];
  byRate: { net: string; vat: string }[];
  drafts: { schemaName: string; name: string }[];
}

/**
 * Issue 339: whose sales the folder holds, from outside the files, or the
 * check would prove nothing: --seller-tax-id, else `sellerTaxId` in
 * expected.json. Without either the import uses the code saved in the books,
 * and refuses when there is none.
 */
function seller(): { sellerTaxId?: string } {
  const file = path.join(DIR, 'expected.json');
  const given =
    flag('seller-tax-id') ??
    (fs.existsSync(file)
      ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { sellerTaxId?: string })
          .sellerTaxId
      : undefined);
  return given ? { sellerTaxId: given } : {};
}

async function invariant17(fyo2026: Fyo | undefined) {
  const expectedFile = path.join(DIR, 'expected.json');
  const sales = findFiles(path.join(DIR, 'source', '2026'), /\.xml$/i);
  const purchases = quarterFile(
    findFiles(
      path.join(DIR, 'source', '2026'),
      /(mua.?vao|purchase|MV).*\.(csv|xlsx?)$/i
    ),
    3
  );
  const missing = [
    !fs.existsSync(expectedFile) && 'expected.json',
    !sales.length && 'source/2026/**/*.xml (sales e-invoices)',
    !purchases &&
      'source/2026 purchase list for Q3 (…mua vao…q3… / …purchase…; the one whose name says q3 when there are several)',
    !fyo2026 && 'the 2026 company of invariant 15',
  ].filter(Boolean);
  if (missing.length)
    return report(
      '17',
      'Q3 2026 VAT',
      'SKIP',
      `missing: ${missing.join(', ')}`
    );
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8')).q3_2026 as
    | Record<string, number | string>
    | undefined;
  if (!expected)
    return report('17', 'Q3 2026 VAT', 'SKIP', 'expected.json has no q3_2026');
  const fyo = fyo2026!;
  const q3 = { fromDate: '2026-07-01', toDate: '2026-09-30' };
  const salesAccount = flag('sales-account') ?? '5113';
  const purchaseAccount = flag('purchase-account') ?? '64227';
  const s: VatImport = await tool(fyo, 'import_sales_invoices', {
    layout: 'einvoice-xml',
    ...seller(),
    account: salesAccount,
    files: sales.map((f) => ({
      name: path.basename(f),
      content: fs.readFileSync(f, 'utf8'),
    })),
    ...q3,
  });
  const p: VatImport = await tool(fyo, 'import_purchase_invoices', {
    layout: 'vat-list',
    content: csvOf(purchases!),
    account: purchaseAccount,
    ...blankRate,
    ...q3,
  });
  await approveAndPost(fyo, [...s.drafts, ...p.drafts]);
  const total = (rows: { net: string; vat: string }[], k: 'net' | 'vat') =>
    rows.reduce((a, r) => a + parseUnits(r[k])!, ZERO);
  const got: Record<string, Units> = {
    sales: total(s.byRate, 'net'),
    outputVat: total(s.byRate, 'vat'),
    purchases: total(p.byRate, 'net'),
    inputVat: total(p.byRate, 'vat'),
  };
  got.vatCarriedForward = got.inputVat - got.outputVat;
  const details: string[] = [];
  let ok = true;
  for (const [k, v] of Object.entries(got)) {
    const want =
      expected[k] === undefined ? null : parseUnits(String(expected[k]));
    const same = want !== null && want === v;
    ok &&= same;
    details.push(
      `${k}: Pacioli ${fmt(v)}, expected ${
        want === null ? '(missing)' : fmt(want)
      }${same ? '' : '  ← differs'}`
    );
  }
  // The reports (Spike 05) on the ledger: the VAT lists give the same
  // figures, and their VAT is the period's movement on 33311 and 1331.
  const list = async (kind: 'sales' | 'purchase') =>
    (await read(fyo, 'get_vat_invoice_list', { kind, ...q3 })).total as {
      net: string;
      vat: string;
    };
  const ls = await list('sales');
  const lp = await list('purchase');
  const fromList: Record<string, Units> = {
    sales: parseUnits(ls.net)!,
    outputVat: parseUnits(ls.vat)!,
    purchases: parseUnits(lp.net)!,
    inputVat: parseUnits(lp.vat)!,
  };
  const tt = await tt133Problems(fyo, q3.fromDate, q3.toDate);
  const tq = await read(fyo, 'get_trial_balance_tt133', q3);
  const move = (code: string, sign: 1n | -1n) => {
    // With those below it, such as 33311-01 (issue 427).
    return (tq.rows as Record<string, string>[])
      .filter((x) => x.accountNumber?.startsWith(code))
      .reduce(
        (n, r) =>
          n + sign * (parseUnits(r.periodDebit)! - parseUnits(r.periodCredit)!),
        ZERO
      );
  };
  const reportProblems = [
    ...Object.entries(fromList)
      .filter(([key, v]) => got[key] !== v)
      .map(
        ([key, v]) =>
          `get_vat_invoice_list ${key}: ${fmt(v)}, the imports ${fmt(got[key])}`
      ),
    ...(move('33311', -1n) !== fromList.outputVat
      ? [`33311's movement differs from the sales list's VAT`]
      : []),
    ...(move('1331', 1n) !== fromList.inputVat
      ? [`1331's movement differs from the purchase list's VAT`]
      : []),
    ...tt.problems,
  ];
  ok &&= !reportProblems.length;
  details.push(...reportProblems);
  for (const r of [...s.refused, ...p.refused])
    details.push(`refused ${r.series}-${r.number} ${r.reason}: ${r.message}`);
  for (const c of [...s.convertedOnList, ...p.convertedOnList])
    details.push(
      `converted on the list ${c.series}-${c.number}: ${c.currency}${
        c.original ? ` ${c.original}` : ''
      }${c.rate ? ` at ${c.rate}` : ''}, booked at ${show(c.net)} + VAT ${show(
        c.vat
      )}`
    );
  ok &&= !s.refused.length && !p.refused.length;
  report(
    '17',
    'Q3 2026 VAT',
    ok ? 'PASS' : 'FAIL',
    `${s.created + s.existing} sales (to ${salesAccount}), ${
      p.created + p.existing
    } purchase invoices (to ${purchaseAccount}), ${
      s.convertedOnList.length + p.convertedOnList.length
    } converted on the list, ${
      s.refused.length + p.refused.length
    } refused, get_vat_invoice_list and get_trial_balance_tt133 ${
      reportProblems.length ? 'DISAGREE' : 'agree'
    }`,
    details
  );
  replays.push({
    fyo,
    reimport: async (f) => {
      const s2 = await tool(f, 'import_sales_invoices', {
        layout: 'einvoice-xml',
        ...seller(),
        account: salesAccount,
        files: sales.map((x) => ({
          name: path.basename(x),
          content: fs.readFileSync(x, 'utf8'),
        })),
        ...q3,
      });
      const p2 = await tool(f, 'import_purchase_invoices', {
        layout: 'vat-list',
        content: csvOf(purchases!),
        account: purchaseAccount,
        ...blankRate,
        ...q3,
      });
      return { sales: s2.created, purchases: p2.created };
    },
  });
}

async function invariant18() {
  if (!replays.length)
    return report('18', 'Re-import', 'SKIP', 'no import ran');
  const details: string[] = [];
  let ok = true;
  for (const r of replays) {
    const before = await counts(r.fyo);
    const created = await r.reimport(r.fyo);
    const after = await counts(r.fyo);
    for (const [k, v] of Object.entries(created)) {
      if (v) ok = false;
      details.push(
        `${
          r.fyo.singles.AccountingSettings?.companyName as string
        }: ${k} created ${v}`
      );
    }
    for (const k of Object.keys(before)) {
      if (before[k] !== after[k]) {
        ok = false;
        details.push(`${k}: ${before[k]} → ${after[k]}`);
      }
    }
  }
  report(
    '18',
    'Re-import',
    ok ? 'PASS' : 'FAIL',
    'every import again with new keys',
    details
  );
}

/* ---------------- 23: the backfilled company (--db) ---------------- */

interface Statement {
  file: string;
  currency: string;
  /** The statement's last day ("Đến/ To"), `YYYY-MM-DD`. */
  toDate: string;
  closing: Units;
  csv: string;
}

const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const monthsThrough = (through: string) =>
  Array.from(
    { length: Number(through.slice(5, 7)) },
    (_, i) => `${through.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
  );
const decimalsOf = (c: string | null) =>
  c ? getCurrencyMinorUnit(c)?.decimals ?? 2 : 0;

/** The VCB statements under source/2026/vcb, read as the vcb layout reads them. */
function vcbStatements(): { statements: Statement[]; unreadable: string[] } {
  const statements: Statement[] = [];
  const unreadable: string[] = [];
  for (const file of findFiles(
    path.join(DIR, 'source', '2026', 'vcb'),
    /\.(xlsx?|csv)$/i
  )) {
    const csv = csvOf(file);
    const grid = parseCsv(csv);
    const out = normalizeStatement('vcb', grid, decimalsOf);
    let toDate: string | null = null;
    for (const row of grid) {
      const at = row.findIndex((c) => /^den\s*\/\s*to\b/.test(fold(c ?? '')));
      if (at < 0) continue;
      const cell = row.slice(at + 1).find((c) => (c ?? '').trim());
      toDate = cell ? parseSourceDate(cell.trim()) : null;
      break;
    }
    if (
      'error' in out ||
      !out.currency ||
      out.closingBalance === null ||
      !toDate
    ) {
      unreadable.push(path.basename(file));
      continue;
    }
    statements.push({
      file: path.basename(file),
      currency: out.currency,
      toDate,
      closing: parseUnits(out.closingBalance)!,
      csv,
    });
  }
  return { statements, unreadable };
}

/** The account a currency's statements are for: --bank, else the one Bank account in it. */
async function bankAccount(
  fyo: Fyo,
  currency: string
): Promise<{ name: string; code: string } | { problem: string }> {
  const given = BANK_FLAGS.get(currency);
  if (given) {
    const a = await getAccountByCode(fyo, given);
    return a
      ? { name: a.name, code: given }
      : { problem: `--bank ${currency}=${given}: no such account` };
  }
  const company = fyo.singles.SystemSettings?.currency as string;
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'currency'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as {
    name: string;
    accountNumber: string | null;
    currency: string | null;
  }[];
  const fit = rows.filter((r) => (r.currency || company) === currency);
  if (fit.length === 1)
    return { name: fit[0].name, code: fit[0].accountNumber ?? fit[0].name };
  return {
    problem: `${fit.length} ${currency} bank accounts (${fit
      .map((r) => r.accountNumber ?? r.name)
      .sort()
      .join(', ')}): say which with --bank ${currency}=<code>`,
  };
}

async function invariant23() {
  if (!DB)
    return report(
      '23',
      `Backfill to ${THROUGH}`,
      'SKIP',
      'no --db <company file>'
    );
  if (!/^2026-(0[1-9]|1[0-2])$/.test(THROUGH))
    return report(
      '23',
      `Backfill to ${THROUGH}`,
      'FAIL',
      '--through must be 2026-MM'
    );
  const fyo = await openCopy(DB);
  const company = fyo.singles.SystemSettings?.currency as string;
  const end = lastDay(THROUGH);
  const months = monthsThrough(THROUGH);
  const details: string[] = [];
  const problems: string[] = [];

  // Month-end balances against the statements, in the account's currency.
  const { statements, unreadable } = vcbStatements();
  for (const f of unreadable)
    problems.push(`statement ${f}: not read by the vcb layout`);
  const currencies = [...new Set(statements.map((s) => s.currency))].sort();
  const accounts = new Map<string, { name: string; code: string }>();
  let equal = 0;
  let compared = 0;
  for (const currency of currencies) {
    const account = await bankAccount(fyo, currency);
    if ('problem' in account) {
      problems.push(account.problem);
      continue;
    }
    accounts.set(currency, account);
    for (const month of months) {
      const s = statements
        .filter(
          (x) => x.currency === currency && x.toDate.slice(0, 7) === month
        )
        .sort((a, b) => (a.toDate < b.toDate ? 1 : -1))[0];
      if (!s) {
        problems.push(`${currency} ${month}: no statement`);
        continue;
      }
      const b = await getForeignBalance(fyo, account.name, s.toDate);
      const got = parseUnits(
        (currency === company ? b.base : b.foreign).round(12)
      )!;
      compared++;
      if (got === s.closing) {
        equal++;
        continue;
      }
      problems.push(
        `${currency} ${s.toDate} (${account.code}): Pacioli ${show(
          got
        )}, statement ${show(s.closing)}, difference ${show(
          got - s.closing
        )} (${s.file})`
      );
    }
  }

  // VAT per quarter against the filed returns.
  const expected = JSON.parse(
    fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8')
  ) as Record<string, Record<string, number | string> | undefined>;
  const quarters = [1, 2, 3, 4].filter(
    (q) => q * 3 <= Number(THROUGH.slice(5))
  );
  let carried = ZERO;
  const vatResults: string[] = [];
  for (const q of quarters) {
    const range = {
      fromDate: `2026-${String(q * 3 - 2).padStart(2, '0')}-01`,
      toDate: lastDay(`2026-${String(q * 3).padStart(2, '0')}`),
    };
    const list = async (kind: 'sales' | 'purchase') =>
      (await read(fyo, 'get_vat_invoice_list', { kind, ...range })).total as {
        net: string;
        vat: string;
      };
    const s = await list('sales');
    const p = await list('purchase');
    const got: Record<string, Units> = {
      sales: parseUnits(s.net)!,
      outputVat: parseUnits(s.vat)!,
      purchases: parseUnits(p.net)!,
      inputVat: parseUnits(p.vat)!,
    };
    // 01/GTGT: what is left after the output VAT is carried forward.
    const left = carried + got.inputVat - got.outputVat;
    got.vatCarriedForward = left > ZERO ? left : ZERO;
    const want = expected[`q${q}_2026`];
    if (!want) {
      vatResults.push(`Q${q} not in expected.json`);
      problems.push(`expected.json has no q${q}_2026`);
      continue;
    }
    let same = true;
    for (const [k, v] of Object.entries(got)) {
      const w = want[k] === undefined ? null : parseUnits(String(want[k]));
      if (w === v) continue;
      same = false;
      problems.push(
        `Q${q} ${k}: Pacioli ${fmt(v)}, the return ${
          w === null ? '(missing)' : fmt(w)
        }`
      );
    }
    // The return's own carried-forward figure goes on to the next quarter.
    carried =
      want.vatCarriedForward === undefined
        ? got.vatCarriedForward
        : parseUnits(String(want.vatCarriedForward))!;
    vatResults.push(`Q${q} ${same ? 'equal' : 'DIFFERS'}`);
  }

  // The trial balance balances, and the TT133 agrees with it.
  const tb = await read(fyo, 'get_trial_balance', {
    fromDate: '2026-01-01',
    toDate: end,
  });
  if (!tb.balanced) problems.push(`get_trial_balance to ${end}: not balanced`);
  const tt = await tt133Problems(fyo, '2026-01-01', end);
  problems.push(...tt.problems);

  // Re-importing every source creates nothing (on the copy).
  const created: string[] = [];
  const conflicts: string[] = [];
  const refused: string[] = [];
  const failed: string[] = [];
  const upTo = { toDate: end };
  // A tool's refusal is a finding of the re-import, not an error of the
  // check: CONFLICT (e.g. the same lines with other balances) is a
  // conflict; anything else refused the whole source (e.g. a group
  // --sales-account).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const refusedAs = async (label: string, f: () => Promise<any>) => {
    try {
      return await f();
    } catch (error) {
      const e = error as { code?: string; message?: string };
      if (!e.code) throw error;
      (e.code === 'CONFLICT' ? conflicts : failed).push(
        `${label}: ${e.code}: ${e.message}`
      );
      return undefined;
    }
  };
  for (const [currency, account] of accounts) {
    for (const s of statements.filter(
      (x) => x.currency === currency && x.toDate <= end
    )) {
      const out = await refusedAs(s.file, () =>
        tool(fyo, 'import_bank_statement', {
          account: account.name,
          layout: 'vcb',
          content: s.csv,
          source: s.file,
        })
      );
      if (out?.created) created.push(`${s.file}: ${out.created} bank lines`);
    }
  }
  const salesAccount = flag('sales-account') ?? '5113';
  const purchaseAccount = flag('purchase-account') ?? '64227';
  const vatImport = async (
    label: string,
    name: string,
    input: Record<string, unknown>
  ) => {
    const out = await refusedAs(label, () =>
      tool(fyo, name, { ...input, ...upTo })
    );
    if (!out) return;
    if (out.created || out.partiesCreated?.length)
      created.push(
        `${label}: ${out.created} invoices, ${
          out.partiesCreated?.length ?? 0
        } parties`
      );
    for (const c of out.conflicts ?? [])
      conflicts.push(
        `${label} ${c.series}-${c.number}: ${c.differences.join('; ')}`
      );
    for (const r of out.refused ?? [])
      refused.push(
        `${label} ${r.series}-${r.number} ${r.reason}: ${r.message}`
      );
  };
  const xml = findFiles(path.join(DIR, 'source', '2026'), /\.xml$/i);
  if (xml.length)
    await vatImport('sales e-invoices', 'import_sales_invoices', {
      layout: 'einvoice-xml',
      ...seller(),
      account: salesAccount,
      files: xml.map((f) => ({
        name: path.basename(f),
        content: fs.readFileSync(f, 'utf8'),
      })),
    });
  const lists = (folder: string) =>
    findFiles(
      path.join(DIR, 'source', '2026', folder),
      /\.(csv|xlsx?)$/i
    ).filter((f) => {
      const q = /(^|[^a-z0-9])q0?([1-4])([^0-9]|$)/i.exec(path.basename(f));
      return !q || quarters.includes(Number(q[2]));
    });
  for (const f of lists('sales-lists'))
    await vatImport(path.basename(f), 'import_sales_invoices', {
      layout: 'vat-list',
      ...seller(),
      account: salesAccount,
      content: csvOf(f),
      ...blankRate,
    });
  for (const f of lists('purchases'))
    await vatImport(path.basename(f), 'import_purchase_invoices', {
      layout: 'vat-list',
      account: purchaseAccount,
      content: csvOf(f),
      ...blankRate,
    });
  problems.push(
    ...created.map((c) => `re-import created ${c}`),
    ...conflicts.map((c) => `re-import conflict: ${c}`),
    ...failed.map((c) => `re-import failed: ${c}`)
  );
  details.push(
    ...problems,
    ...refused.map((r) => `re-import refused (listed, not a failure): ${r}`)
  );

  report(
    '23',
    `Backfill to ${THROUGH}`,
    problems.length ? 'FAIL' : 'PASS',
    `month-end balances ${equal}/${compared} equal to the statements (${[
      ...accounts.keys(),
    ].join(', ')}), VAT ${
      vatResults.join(', ') || 'no quarter'
    }, trial balance ${tb.balanced ? 'balanced' : 'NOT balanced'}, re-import: ${
      created.length
    } sources created something, ${conflicts.length} conflicts, ${
      failed.length
    } sources failed, ${refused.length} refused`,
    details
  );
}

/* ---------------- main ---------------- */

(async () => {
  console.log(`rta:check — ${DIR}`);
  if (BLANK_RATE && !['KCT', 'KKKNT', '0'].includes(BLANK_RATE)) {
    console.log(`--blank-rate must be KCT, KKKNT or 0, not "${BLANK_RATE}"`);
    process.exit(1);
  }
  const swept = sweepStaleCopies();
  if (swept.removed)
    console.log(
      `removed ${swept.removed} stale temporary copies of a company file`
    );
  if (swept.leftAlone.length)
    console.log(
      `left alone ${
        swept.leftAlone.length
      } temporary directories that hold something other than copies: ${swept.leftAlone.join(
        ', '
      )}`
    );
  console.log(
    'The output below contains RTA figures: keep it out of the repository, commits and notes.'
  );
  const tb = cdsps();
  // 15–17 start from CĐSPS 2025; 18 re-runs them; 23 does not need it.
  if (!tb && ['15', '16', '17', '18'].some((id) => ONLY.has(id))) {
    console.log(
      `no CĐSPS 2025 (derived/cdsps-2025.csv or source/**/…CDSPS…2025….xlsx) under ${DIR}`
    );
    process.exit(1);
  }
  let fyo2026: Fyo | undefined;
  if (ONLY.has('15'))
    fyo2026 =
      (await guarded('15', 'Opening 1/1/2026', () => invariant15(tb!))) ??
      undefined;
  if (ONLY.has('16'))
    await guarded('16', '2025 replay', () => invariant16(tb!));
  if (ONLY.has('17'))
    await guarded('17', 'Q3 2026 VAT', () => invariant17(fyo2026));
  if (ONLY.has('18')) await guarded('18', 'Re-import', () => invariant18());
  if (ONLY.has('23'))
    await guarded('23', `Backfill to ${THROUGH}`, () => invariant23());
  const failed = verdicts.filter(([, v]) => v === 'FAIL').map(([id]) => id);
  console.log(
    `\nrta:check: ${verdicts.map(([id, v]) => `${id} ${v}`).join(', ')}`
  );
  await removeCopies();
  process.exit(failed.length ? 1 : 0);
})().catch(async (error) => {
  console.error(error);
  await removeCopies();
  process.exit(2);
});
