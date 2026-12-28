/**
 * Pacioli (#54, lead core2-task r25/r27): the books are sound when a test
 * company closes. Every company built with `getTestFyo` runs these rules in
 * `fyo.close()` (tests/helpers.ts); specs that build their company another
 * way call `assertBooksSound` themselves.
 *
 * The rules read raw rows only (AccountingLedgerEntry, StockLedgerEntry and
 * the documents), never the readers they check (`stockValueTie`,
 * `stockBalance`, the outstanding views), so a reader can't agree with itself.
 *
 *   R1  every voucher's live rows balance (Dr = Cr); no negative amount
 *   R2  every reversal mirrors a reverted original (same account, party and
 *       voucher, amounts swapped), and every reverted original has one
 *   R3  no ledger rows for a draft; no live rows for a cancelled document
 *   R4  per Receivable / Payable account and party: the ledger balance equals
 *       the documents' (invoice outstanding, unallocated payments, journal
 *       lines that settle no invoice). Lines with a party on an untyped
 *       Asset / Liability leaf (#44: an employee's advance on 141, a claim on
 *       3388) are outside R4 by construction: R4 reads only accounts typed
 *       Receivable or Payable.
 *   R5  the stock ledger's value (sum of StockLedgerEntry.value) equals the
 *       ledger balance of the stock accounts (Stock-typed accounts, the
 *       stock-in-hand account and its ancestors). Duplicates part of
 *       stockValueTie on purpose (lead r27). Only for a company that keeps
 *       a stock ledger (any StockLedgerEntry, lead r30 C): one that books
 *       its stock by journal alone (periodic inventory) has none to tie.
 *       A company with a stock ledger and a journal straight to the stock
 *       account is still caught.
 *
 * BOOKS_SOUND=on (the default, since the ledger fixes found by the first
 * pass are on master, lead r35) fails the close, naming every problem;
 * `report` prints each as a `[books-sound]` line on stdout and never fails;
 * `off` skips. BOOKS_SOUND_REPORT=<file> also appends JSON lines.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { POSTING_SCHEMAS } from 'models/posting/gate';
import fs from 'fs';
import os from 'os';
import path from 'path';

export type BooksRule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
export interface BooksProblem {
  rule: BooksRule;
  detail: string;
}

/** A raw row, every value as a string (null and undefined as ''). */
type Row = Record<string, string>;

const exemptions = new WeakMap<Fyo, Map<BooksRule, string>>();
const specOf = new WeakMap<Fyo, string>();

/**
 * A spec that leaves a rule broken on purpose names the rule and why. An
 * exemption whose rule holds at close is stale and is reported as a problem.
 */
export function exemptBooksRule(fyo: Fyo, rule: BooksRule, reason: string) {
  const map = exemptions.get(fyo) ?? new Map<BooksRule, string>();
  map.set(rule, reason);
  exemptions.set(fyo, map);
}

/** Drops a company's exemptions (testBooksSound only). */
export function clearBooksExemptions(fyo: Fyo) {
  exemptions.delete(fyo);
}

/** Remembers which spec built a company (the first `.spec.ts` frame). */
export function noteSpec(fyo: Fyo) {
  const frame = (new Error().stack ?? '')
    .split('\n')
    .find((l) => l.includes('.spec.ts'));
  const file = frame?.match(/\(?([^()\s]+\.spec\.ts)/)?.[1];
  specOf.set(fyo, file ? path.basename(file) : 'unknown');
}

function money(fyo: Fyo, value: unknown) {
  return fyo.pesa(String(value ?? 0) || '0');
}

async function raw(fyo: Fyo, schema: string, fields: string[]): Promise<Row[]> {
  if (!fyo.schemaMap[schema]) {
    return [];
  }
  const rows = (await fyo.db.getAllRaw(schema, { fields })) as Record<
    string,
    unknown
  >[];
  return rows.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, v == null ? '' : String(v)])
    )
  );
}

const live = (r: Row) => !Number(r.reverted);
const key = (...parts: unknown[]) =>
  parts.map((p) => String(p ?? '')).join('|');

/**
 * R5's stock accounts: every Stock-typed account, and the stock-in-hand
 * account (InventorySettings) with its ancestors. Exported for the
 * as-at-date stock tie (tests/stockTie.ts, #54 lead r63), so the two read
 * the same accounts. `accounts`: the Account rows, if already read.
 */
export async function stockAccountsOf(
  fyo: Fyo,
  accounts?: Row[]
): Promise<Set<string>> {
  const rows =
    accounts ??
    (await raw(fyo, ModelNameEnum.Account, [
      'name',
      'accountType',
      'parentAccount',
    ]));
  const stockInHand = (
    (await fyo.db.getAllRaw('SingleValue', {
      fields: ['value'],
      filters: { parent: 'InventorySettings', fieldname: 'stockInHand' },
    })) as { value?: string | null }[]
  )[0]?.value;
  const parentOf = new Map(rows.map((a) => [a.name, a.parentAccount]));
  const stockAccounts = new Set(
    rows.filter((a) => a.accountType === 'Stock').map((a) => a.name)
  );
  for (
    let a = stockInHand, depth = 0;
    a && depth < 100;
    a = parentOf.get(a), depth++
  ) {
    stockAccounts.add(a);
  }
  return stockAccounts;
}

export async function booksProblems(fyo: Fyo): Promise<BooksProblem[]> {
  const problems: BooksProblem[] = [];
  const add = (rule: BooksRule, detail: string) =>
    problems.push({ rule, detail });
  const zero = fyo.pesa(0);

  const ale = await raw(fyo, ModelNameEnum.AccountingLedgerEntry, [
    'name',
    'account',
    'party',
    'debit',
    'credit',
    'referenceType',
    'referenceName',
    'reverted',
    'reverts',
  ]);

  // R1: each voucher's live rows balance; no negative amount.
  const byVoucher = new Map<
    string,
    { dr: ReturnType<Fyo['pesa']>; cr: ReturnType<Fyo['pesa']> }
  >();
  for (const r of ale) {
    const dr = money(fyo, r.debit);
    const cr = money(fyo, r.credit);
    if (dr.lt(0) || cr.lt(0)) {
      add(
        'R1',
        `${r.name} (${r.referenceType} ${r.referenceName}): negative amount ${dr.float}/${cr.float}`
      );
    }
    if (!live(r)) {
      continue;
    }
    const k = key(r.referenceType, r.referenceName);
    const v = byVoucher.get(k) ?? { dr: zero, cr: zero };
    byVoucher.set(k, { dr: v.dr.add(dr), cr: v.cr.add(cr) });
  }
  for (const [k, v] of byVoucher) {
    if (!v.dr.eq(v.cr)) {
      add('R1', `${k.replace('|', ' ')}: Dr ${v.dr.float} != Cr ${v.cr.float}`);
    }
  }

  // R2: reversals mirror reverted originals, one each.
  const byName = new Map(ale.map((r) => [r.name, r]));
  const reversalsOf = new Map<string, Row[]>();
  for (const r of ale.filter((x) => x.reverts)) {
    const list = reversalsOf.get(r.reverts) ?? [];
    list.push(r);
    reversalsOf.set(r.reverts, list);
    const o = byName.get(r.reverts);
    if (!o) {
      add('R2', `${r.name} reverts ${r.reverts}, which doesn't exist`);
      continue;
    }
    if (!Number(r.reverted) || !Number(o.reverted)) {
      add(
        'R2',
        `${r.name} / ${o.name}: a reversal pair not both marked reverted`
      );
    }
    if (
      key(r.account, r.party, r.referenceType, r.referenceName) !==
        key(o.account, o.party, o.referenceType, o.referenceName) ||
      !money(fyo, r.debit).eq(money(fyo, o.credit)) ||
      !money(fyo, r.credit).eq(money(fyo, o.debit))
    ) {
      add(
        'R2',
        `${r.name} doesn't mirror ${o.name} (account, party, voucher or amounts)`
      );
    }
  }
  for (const o of ale.filter((x) => !x.reverts && Number(x.reverted))) {
    const n = reversalsOf.get(o.name)?.length ?? 0;
    if (n !== 1) {
      add(
        'R2',
        `${o.name} (${o.referenceType} ${o.referenceName}) is reverted with ${n} reversals`
      );
    }
  }

  // R3: no rows for drafts, no live rows for cancelled documents.
  const rowsByVoucher = new Map<string, Row[]>();
  for (const r of ale) {
    const k = key(r.referenceType, r.referenceName);
    rowsByVoucher.set(k, [...(rowsByVoucher.get(k) ?? []), r]);
  }
  for (const schema of POSTING_SCHEMAS) {
    for (const d of await raw(fyo, schema, [
      'name',
      'submitted',
      'cancelled',
    ])) {
      const rows = rowsByVoucher.get(key(schema, d.name)) ?? [];
      if (!Number(d.submitted) && rows.length) {
        add('R3', `draft ${schema} ${d.name} has ${rows.length} ledger rows`);
      }
      const liveRows = rows.filter(live).length;
      if (Number(d.cancelled) && liveRows) {
        add(
          'R3',
          `cancelled ${schema} ${d.name} has ${liveRows} live ledger rows`
        );
      }
    }
  }

  // R4: Receivable / Payable balance per (account, party) = the documents'.
  const accounts = await raw(fyo, ModelNameEnum.Account, [
    'name',
    'accountType',
    'parentAccount',
    'isGroup',
  ]);
  const typeOf = new Map(accounts.map((a) => [a.name, a.accountType]));
  const sign = (account: string) =>
    typeOf.get(account) === 'Receivable'
      ? 1
      : typeOf.get(account) === 'Payable'
      ? -1
      : 0;
  const ledger = new Map<string, ReturnType<Fyo['pesa']>>();
  // What makes up each side, by voucher or document, for the message.
  const parts = new Map<string, Map<string, ReturnType<Fyo['pesa']>>>();
  const part = (k: string, label: string, v: ReturnType<Fyo['pesa']>) => {
    const m = parts.get(k) ?? new Map<string, ReturnType<Fyo['pesa']>>();
    m.set(label, (m.get(label) ?? zero).add(v));
    parts.set(k, m);
  };
  const docs = new Map<string, ReturnType<Fyo['pesa']>>();
  const bump = (m: typeof ledger, k: string, v: ReturnType<Fyo['pesa']>) =>
    m.set(k, (m.get(k) ?? zero).add(v));
  for (const r of ale.filter(live)) {
    const s = sign(r.account);
    if (s) {
      const net = money(fyo, r.debit).sub(money(fyo, r.credit));
      const v = s > 0 ? net : net.neg();
      bump(ledger, key(r.account, r.party), v);
      part(key(r.account, r.party), `ledger ${r.referenceName}`, v);
    }
  }
  const isLive = (d: Row) => Number(d.submitted) && !Number(d.cancelled);
  for (const schema of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ]) {
    for (const d of (
      await raw(fyo, schema, [
        'name',
        'account',
        'party',
        'outstandingAmount',
        'submitted',
        'cancelled',
      ])
    ).filter(isLive)) {
      if (sign(d.account)) {
        bump(docs, key(d.account, d.party), money(fyo, d.outstandingAmount));
        part(
          key(d.account, d.party),
          `outstanding ${d.name}`,
          money(fyo, d.outstandingAmount)
        );
      }
    }
  }
  const allocated = new Map<string, ReturnType<Fyo['pesa']>>();
  for (const f of await raw(fyo, 'PaymentFor', ['parent', 'amount'])) {
    bump(allocated, f.parent, money(fyo, f.amount));
  }
  for (const p of (
    await raw(fyo, ModelNameEnum.Payment, [
      'name',
      'party',
      'paymentType',
      'account',
      'paymentAccount',
      'amount',
      'roundOff',
      'submitted',
      'cancelled',
    ])
  ).filter(isLive)) {
    // A payment debits `paymentAccount` and credits `account` by `amount`,
    // whatever its paymentType (Payment.getPosting; a write-off comes off
    // the cash side). The party's side is whichever is Receivable or
    // Payable; what it moves beyond the invoices it settles is unallocated,
    // but for a rounding, which goes to the round-off account (issue 420).
    const unallocated = money(fyo, p.amount)
      .sub(money(fyo, p.roundOff))
      .sub(allocated.get(p.name) ?? zero);
    for (const [account, debit] of [
      [p.paymentAccount, true],
      [p.account, false],
    ] as const) {
      const s = sign(account);
      if (!s) {
        continue;
      }
      const net = debit ? unallocated : unallocated.neg();
      bump(docs, key(account, p.party), s > 0 ? net : net.neg());
      part(
        key(account, p.party),
        `unallocated ${p.name}`,
        s > 0 ? net : net.neg()
      );
    }
  }
  const jeLive = new Set(
    (
      await raw(fyo, ModelNameEnum.JournalEntry, [
        'name',
        'submitted',
        'cancelled',
      ])
    )
      .filter(isLive)
      .map((j) => j.name)
  );
  for (const l of await raw(fyo, 'JournalEntryAccount', [
    'parent',
    'account',
    'party',
    'debit',
    'credit',
    'referenceName',
  ])) {
    const s = sign(l.account);
    if (!s || !jeLive.has(l.parent) || l.referenceName) {
      continue;
    }
    const net = money(fyo, l.debit).sub(money(fyo, l.credit));
    bump(docs, key(l.account, l.party), s > 0 ? net : net.neg());
    part(
      key(l.account, l.party),
      `journal ${l.parent}`,
      s > 0 ? net : net.neg()
    );
  }
  for (const k of new Set([...ledger.keys(), ...docs.keys()])) {
    const a = ledger.get(k) ?? zero;
    const b = docs.get(k) ?? zero;
    if (!a.eq(b)) {
      add(
        'R4',
        `${k.replace('|', ' / party ')}: ledger ${a.float} != documents ${
          b.float
        } (${[...(parts.get(k) ?? new Map<string, ReturnType<Fyo['pesa']>>())]
          .filter(([, v]) => !v.isZero())
          // The documents' side first: it is the shorter list.
          .sort(([a], [b]) =>
            a.startsWith('ledger') === b.startsWith('ledger')
              ? 0
              : a.startsWith('ledger')
              ? 1
              : -1
          )
          .slice(0, 10)
          .map(([label, v]) => `${label} ${v.float}`)
          .join('; ')})`
      );
    }
  }

  // R5: the stock ledger's value = the stock accounts' ledger balance.
  const stockAccounts = await stockAccountsOf(fyo, accounts);
  // Per voucher too, so a difference names the documents that make it.
  const glBy = new Map<string, ReturnType<Fyo['pesa']>>();
  const sleBy = new Map<string, ReturnType<Fyo['pesa']>>();
  let gl = zero;
  for (const r of ale.filter((x) => live(x) && stockAccounts.has(x.account))) {
    const v = money(fyo, r.debit).sub(money(fyo, r.credit));
    gl = gl.add(v);
    bump(glBy, key(r.referenceType, r.referenceName), v);
  }
  let sle = zero;
  const sleRows = await raw(fyo, ModelNameEnum.StockLedgerEntry, [
    'value',
    'referenceType',
    'referenceName',
  ]);
  for (const r of sleRows) {
    const v = money(fyo, r.value);
    sle = sle.add(v);
    bump(sleBy, key(r.referenceType, r.referenceName), v);
  }
  if (sleRows.length && !gl.eq(sle)) {
    const differing = [...new Set([...glBy.keys(), ...sleBy.keys()])]
      .filter((k) => !(glBy.get(k) ?? zero).eq(sleBy.get(k) ?? zero))
      .map(
        (k) =>
          `${k.replace('|', ' ')} ${(sleBy.get(k) ?? zero).float}/${
            (glBy.get(k) ?? zero).float
          }`
      );
    add(
      'R5',
      `stock ledger value ${sle.float} != stock accounts' ledger ${
        gl.float
      } (stock/ledger by voucher: ${differing.slice(0, 6).join('; ')}${
        differing.length > 6 ? `; +${differing.length - 6}` : ''
      })`
    );
  }

  return problems;
}

/**
 * Runs the rules, minus the spec's exemptions; a stale exemption is a
 * problem. Returns what is reported (or, with BOOKS_SOUND=on, thrown).
 */
export async function assertBooksSound(fyo: Fyo, spec?: string) {
  // Lead r40: never a real company. A file under ~/.pacioli (RTA's live
  // file, its copies) is refused before anything is read.
  const dbPath = fyo.db?.dbPath;
  if (dbPath && underPacioliHome(dbPath)) {
    throw new Error(
      `books-sound: refused, ${dbPath} is under ~/.pacioli; the check runs on test companies only. Nothing was read.`
    );
  }
  const mode = process.env.BOOKS_SOUND ?? 'on';
  if (mode === 'off' || !fyo.db?.isConnected) {
    return [];
  }
  const name = spec ?? specOf.get(fyo) ?? 'unknown';
  const found = await booksProblems(fyo);
  const exempt = exemptions.get(fyo) ?? new Map<BooksRule, string>();
  const problems = found.filter((p) => !exempt.has(p.rule));
  for (const [rule, reason] of exempt) {
    if (!found.some((p) => p.rule === rule)) {
      problems.push({
        rule,
        detail: `stale exemption: ${rule} holds ("${reason}")`,
      });
    }
  }
  if (!problems.length) {
    return problems;
  }
  for (const p of problems) {
    // stdout: tap-spec passes it through, so it reaches the farm's log.
    // eslint-disable-next-line no-console
    console.log(`[books-sound] ${name} ${p.rule} ${p.detail}`);
  }
  const file = process.env.BOOKS_SOUND_REPORT;
  if (file) {
    fs.appendFileSync(
      file,
      problems.map((p) => JSON.stringify({ spec: name, ...p })).join('\n') +
        '\n'
    );
  }
  // Anything but `off` or `report` fails the close: a mistyped or stray
  // value can't quietly switch the check off.
  if (mode !== 'report') {
    throw new Error(
      `books not sound (${name}): ${problems
        .map((p) => `${p.rule} ${p.detail}`)
        .join('; ')}`
    );
  }
  return problems;
}

/**
 * A path under ~/.pacioli (the real companies' home), resolved and with its
 * links followed. Both homes count: $HOME's (os.homedir()) and the user's
 * own (os.userInfo()), which a spec setting HOME to a scratch folder doesn't
 * move.
 *
 * Letter case (verifier-2 r57): macOS and Windows disks ignore it, so
 * `~/.Pacioli` there is `~/.pacioli`. On those platforms paths are compared
 * without case, and links are followed with `realpathSync.native`, which
 * gives each folder's own case (the JS `realpathSync` keeps the case it was
 * given). A missing file is resolved through its folder.
 */
export function underPacioliHome(
  file: string,
  // Where case doesn't count. A parameter only so the spec can pin each
  // layer alone; callers take the platform's.
  caseless = process.platform === 'darwin' || process.platform === 'win32'
): boolean {
  const norm = (f: string) => (caseless ? f.toLowerCase() : f);
  const realOr = (f: string) => {
    try {
      return fs.realpathSync.native(f);
    } catch {
      try {
        return path.join(
          fs.realpathSync.native(path.dirname(f)),
          path.basename(f)
        );
      } catch {
        return f;
      }
    }
  };
  const users = [os.homedir()];
  try {
    users.push(os.userInfo().homedir);
  } catch {
    // no passwd entry: $HOME only
  }
  const under = (f: string, homes: string[]) =>
    homes.some(
      (home) =>
        norm(f) === norm(home) || norm(f).startsWith(norm(home) + path.sep)
    );
  const homes = users.map((h) => path.join(h, '.pacioli'));
  const resolved = path.resolve(file);
  // The path as written first: a file named under ~/.pacioli, in any case
  // where case doesn't count, is refused without a filesystem call on it.
  if (under(resolved, homes)) {
    return true;
  }
  return under(realOr(resolved), [...homes, ...homes.map(realOr)]);
}

/**
 * Pacioli (#54, lead r40): the server companies of a test run. The test
 * runner's harness (tests/harness/isolate.ts, loaded only by scripts/test.sh
 * with `tape -r`) registers SERVER_COMPANY_HOOK; server/core.ts's
 * createServerFyo calls it for each company it makes. Outside that runner
 * the hook doesn't exist and nothing here runs: the Local App, rta:check
 * and every real file are untouched.
 *
 * The close checks the books only for a company of this run: IS_TEST set,
 * the file in memory or under the run's own temp folder (`runTmp`, made by
 * the harness), and never under ~/.pacioli.
 */
export const SERVER_COMPANY_HOOK = Symbol.for('pacioli.test.serverCompany');

export function isRunCompany(fyo: Fyo, runTmp: string): boolean {
  const dbPath = fyo.db?.dbPath;
  if (process.env.IS_TEST !== 'true' || !dbPath) return false;
  if (dbPath === ':memory:') return true;
  if (underPacioliHome(dbPath)) return false;
  let real: string;
  try {
    real = fs.realpathSync(dbPath);
  } catch {
    return false;
  }
  return real.startsWith(runTmp + path.sep);
}

export function checkServerCompany(fyo: Fyo, runTmp: string) {
  noteSpec(fyo);
  const close = fyo.close.bind(fyo);
  fyo.close = async () => {
    try {
      if (isRunCompany(fyo, runTmp)) {
        await assertBooksSound(fyo);
      }
    } finally {
      await close();
    }
  };
}
