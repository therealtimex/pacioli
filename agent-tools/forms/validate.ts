/**
 * Pacioli (#32): checking a statutory form definition
 * (regional/forms/types.ts), on its own and against a company's chart.
 *
 * validateDefinition: codes unique; columns that fit the form's kind; every
 * formula over existing lines and well formed, with no cycle; every line
 * reachable (a formula refers to it, or it is a `top` total or a `memo`);
 * account terms well formed (a gross measure takes side `net`).
 *
 * coverageOf: the chart's leaf accounts in the form's coverage (root types)
 * that no account term takes (`unmapped`), that two terms take on the same
 * side (`overlapping`), or that are taken on one side only (`oneSided`: a
 * receivable's debit balances mapped and its credit balances not).
 */
import { findBook } from 'regional/books';
import { LOANS_MADE_NUMBER, MOVEMENT_COLUMNS } from 'regional/forms/types';
import type {
  AccountTerm,
  FormDefinition,
  FormLine,
  Measure,
} from 'regional/forms/types';

export interface FormIssue {
  code?: string;
  problem: string;
}

/** "110 + 120 - 124" → terms; throws on anything else. */
export function parseFormula(
  expression: string
): { code: string; sign: 1 | -1 }[] {
  const tokens = expression.trim().split(/\s+/);
  const out: { code: string; sign: 1 | -1 }[] = [];
  let sign: 1 | -1 = 1;
  let expectCode = true;
  for (const token of tokens) {
    if (expectCode) {
      if (token === '-' && !out.length) {
        sign = -1;
        continue;
      }
      if (!/^[A-Za-z0-9.]+$/.test(token)) {
        throw new Error(`"${token}" is not a line code`);
      }
      out.push({ code: token, sign });
      expectCode = false;
    } else {
      if (token !== '+' && token !== '-') {
        throw new Error(
          `expected + or - after ${out[out.length - 1].code}, got "${token}"`
        );
      }
      sign = token === '-' ? -1 : 1;
      expectCode = true;
    }
  }
  if (expectCode || !out.length) {
    throw new Error(`"${expression}" ends without a line code`);
  }
  return out;
}

const GROSS: Measure[] = ['debitMovement', 'creditMovement'];

export function validateDefinition(def: FormDefinition): FormIssue[] {
  const issues: FormIssue[] = [];
  const byCode = new Map<string, FormLine>();
  for (const line of def.lines) {
    if (byCode.has(line.code)) {
      issues.push({ code: line.code, problem: 'the code is used twice' });
    }
    byCode.set(line.code, line);
  }

  // #108: a period form's movement table (B09-DNN) has the four movement
  // columns, not current.
  const movement = def.columns.some((c) => MOVEMENT_COLUMNS.includes(c));
  const allowed =
    def.kind === 'position'
      ? ['current', 'opening', 'comparative']
      : movement
      ? [...MOVEMENT_COLUMNS]
      : def.interim
      ? // #110 (core2 r135): an interim form's year to date.
        ['current', 'comparative', 'ytd', 'ytdComparative']
      : ['current', 'comparative'];
  for (const c of def.columns) {
    if (!allowed.includes(c)) {
      issues.push({ problem: `column "${c}" does not fit a ${def.kind} form` });
    }
    if (!def.columnLabels[c]) {
      issues.push({ problem: `column "${c}" has no label` });
    }
  }
  // #110 (core2 r136): a condensed form's lines are the form's own.
  for (const c of def.shownLines ?? []) {
    if (!byCode.has(c)) {
      issues.push({ code: c, problem: 'a shown line the form does not have' });
    }
  }
  if (new Set(def.shownLines ?? []).size !== (def.shownLines ?? []).length) {
    issues.push({ problem: 'a shown line is listed twice' });
  }
  if (
    !def.columns.includes(movement ? 'periodClosing' : 'current') &&
    // #110 (core2 r135): B03a-DN has the year to date only.
    !(def.interim && def.columns.includes('ytd'))
  ) {
    issues.push({
      problem: movement
        ? 'the movement table has no periodClosing column'
        : 'the form has no current column',
    });
  }

  const checkIds = new Set<string>();
  for (const check of def.checks ?? []) {
    if (checkIds.has(check.id)) {
      issues.push({ problem: `check "${check.id}" is declared twice` });
    }
    checkIds.add(check.id);
    if (check.lines.length !== 2 || check.lines[0] === check.lines[1]) {
      issues.push({
        problem: `check "${check.id}" must name two different lines`,
      });
    }
    for (const code of check.lines) {
      if (!byCode.has(code)) {
        issues.push({
          problem: `check "${check.id}" refers to line ${code}, which the form does not have`,
        });
      }
    }
  }
  for (const line of def.lines) {
    for (const c of line.onlyColumns ?? []) {
      if (!def.columns.includes(c)) {
        issues.push({
          code: line.code,
          problem: `onlyColumns names "${c}", which the form does not have`,
        });
      }
    }
  }

  // #116 (116-4): the books a line names are books Pacioli has.
  for (const line of def.lines) {
    for (const b of line.books ?? []) {
      if (!findBook(b)) {
        issues.push({
          code: line.code,
          problem: `names the book ${b}, which is not built`,
        });
      }
    }
  }

  const refs = new Map<string, string[]>();
  for (const line of def.lines) {
    const src = line.source;
    if (src.kind === 'formula') {
      try {
        const terms = parseFormula(src.expression);
        refs.set(
          line.code,
          terms.map((t) => t.code)
        );
        for (const t of terms) {
          if (!byCode.has(t.code)) {
            issues.push({
              code: line.code,
              problem: `the formula refers to line ${t.code}, which the form does not have`,
            });
          }
        }
      } catch (e) {
        issues.push({
          code: line.code,
          problem: `the formula is not valid: ${(e as Error).message}`,
        });
      }
    } else if (src.kind === 'accounts') {
      if (!src.terms.length) {
        issues.push({
          code: line.code,
          problem: 'an accounts line with no term',
        });
      }
      for (const term of src.terms) {
        if (
          !term.prefixes?.length &&
          !term.accounts?.length &&
          !term.groups?.length &&
          !term.rootTypes?.length
        ) {
          issues.push({
            code: line.code,
            problem:
              'a term chooses no account (prefixes, accounts, groups or rootTypes)',
          });
        }
        if (GROSS.includes(term.measure) && term.side !== 'net') {
          issues.push({
            code: line.code,
            problem: `${term.measure} is gross: its side is net`,
          });
        }
        if (
          def.kind === 'position' &&
          term.measure !== 'balance' &&
          // #110 (core2 r135): an interim form's reporting period.
          !(def.interim && term.reportingPeriod && term.measure === 'movement')
        ) {
          issues.push({
            code: line.code,
            problem: `a position form takes balances; ${term.measure} is a period measure`,
          });
        }
        // #108: byColumn reads the movement columns; nature and groupNet
        // mean nothing elsewhere.
        if (term.measure === 'byColumn' && (!movement || term.side !== 'net')) {
          issues.push({
            code: line.code,
            problem:
              'byColumn is for a movement table (periodOpening, increase, decrease, periodClosing), with side net',
          });
        }
        if (
          term.measure !== 'byColumn' &&
          (term.nature !== undefined || term.groupNet !== undefined)
        ) {
          issues.push({
            code: line.code,
            problem: 'nature and groupNet go with measure byColumn',
          });
        }
        if (movement && term.measure !== 'byColumn') {
          issues.push({
            code: line.code,
            problem: `a movement table's terms are byColumn; ${term.measure} would read the same figure in every column`,
          });
        }
      }
    } else if (src.kind === 'cashFlow') {
      const SECTIONS = [
        'adjustments',
        'workingCapital',
        'investing',
        'financing',
        'unclassified',
      ];
      if (!src.terms.length) {
        issues.push({
          code: line.code,
          problem: 'a cash flow line with no terms',
        });
      }
      if (def.kind !== 'period') {
        issues.push({
          code: line.code,
          problem: 'a cash flow line is for a period form',
        });
      }
      for (const term of src.terms) {
        const section = SECTIONS.includes(term.from);
        if (
          !section &&
          (term.lines ||
            term.excludeLines ||
            term.prefixes ||
            term.exclude ||
            term.side)
        ) {
          issues.push({
            code: line.code,
            problem: `${term.from} is one figure: it takes no lines, codes or side`,
          });
        }
        if (term.from === 'unclassified' && (term.lines || term.excludeLines)) {
          issues.push({
            code: line.code,
            problem: 'unclassified has accounts, not lines',
          });
        }
        if (term.lines && term.excludeLines) {
          issues.push({
            code: line.code,
            problem: 'a cash flow term takes lines or excludeLines, not both',
          });
        }
      }
    } else if (src.kind === 'statement') {
      if (!src.path.trim()) {
        issues.push({
          code: line.code,
          problem: 'a statement line with no path',
        });
      }
    } else if (src.kind === 'none' && !src.reason.trim()) {
      issues.push({ code: line.code, problem: 'a line left empty says why' });
    }
  }

  // Cycles: depth-first over the formula references.
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (code: string, path: string[]) => {
    if (state.get(code) === 'done') return;
    if (state.get(code) === 'visiting') {
      issues.push({
        code,
        problem: `the formulas go round: ${[...path, code].join(' → ')}`,
      });
      return;
    }
    state.set(code, 'visiting');
    for (const next of refs.get(code) ?? []) visit(next, [...path, code]);
    state.set(code, 'done');
  };
  for (const line of def.lines) visit(line.code, []);

  const referenced = new Set([...refs.values()].flat());
  for (const line of def.lines) {
    if (
      !referenced.has(line.code) &&
      !line.top &&
      !line.memo &&
      !line.checkOnly
    ) {
      issues.push({
        code: line.code,
        problem:
          'no formula refers to it, and it is not a top total or a memo line',
      });
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Coverage                                                            */
/* ------------------------------------------------------------------ */

export interface ChartAccount {
  name: string;
  accountNumber: string | null;
  rootType: string;
  isGroup: boolean;
  /** Its own name, then its parent's, up to the root (for `groups`). */
  lineage?: string[];
}

/** Each account's lineage: its name, its parent's, … up to the root. */
export function accountLineages(
  chart: { name: string; parentAccount: string | null }[]
): Map<string, string[]> {
  const parent = new Map(chart.map((a) => [a.name, a.parentAccount]));
  const out = new Map<string, string[]>();
  for (const a of chart) {
    const line: string[] = [];
    let cur: string | null | undefined = a.name;
    while (cur && !line.includes(cur)) {
      line.push(cur);
      cur = parent.get(cur);
    }
    out.set(a.name, line);
  }
  return out;
}

/**
 * The account code a form matches each account by: its own `accountNumber`
 * or, for an account without one (e.g. a bank account made under 112 with
 * no code), the code of its nearest numbered ancestor; null when no
 * ancestor has one. Lead core-task r7 item 0 (verifier-2 ui r22): an
 * unnumbered sub-account was unmapped, and B01a went out of balance.
 */
export function formAccountNumbers(
  chart: {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
  }[]
): Map<string, string | null> {
  const byName = new Map(chart.map((a) => [a.name, a]));
  const out = new Map<string, string | null>();
  const resolve = (name: string): string | null => {
    if (out.has(name)) return out.get(name)!;
    const seen = new Set<string>();
    let cur = byName.get(name);
    let found: string | null = null;
    while (cur && !seen.has(cur.name)) {
      seen.add(cur.name);
      if (cur.accountNumber) {
        found = cur.accountNumber;
        break;
      }
      if (out.has(cur.name)) {
        found = out.get(cur.name)!;
        break;
      }
      cur = cur.parentAccount ? byName.get(cur.parentAccount) : undefined;
    }
    for (const n of seen) if (!out.has(n)) out.set(n, found);
    return found;
  };
  for (const a of chart) resolve(a.name);
  return out;
}

/** Whether an account's name says it is loans made: "cho vay" or "loan(s)". */
const saysLoans = (name: string) =>
  / (cho vay|loans?) /.test(
    ` ${name
      .normalize('NFC')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .join(' ')} `
  );

/**
 * Issue 198: the company's own accounts numbered for loans made, each
 * `counted` as loans only when the name it is shown by says so (a third
 * deposit may have the number), and the accounts read as loans: those, and
 * the ones without a number under them.
 */
export function loansMadeAccounts(
  def: FormDefinition,
  chart: {
    name: string;
    label?: string | null;
    accountNumber: string | null;
    parentAccount: string | null;
  }[]
): { own: { account: string; counted: boolean }[]; read: Set<string> } {
  const read = new Set<string>();
  if (!def.loansMade) return { own: [], read };
  const numbered = chart.filter((a) => a.accountNumber === LOANS_MADE_NUMBER);
  const own = numbered.map((a) => {
    const shown = a.label || a.name;
    const counted = saysLoans(shown);
    if (counted) read.add(a.name);
    return {
      account: shown.includes(LOANS_MADE_NUMBER)
        ? shown
        : `${LOANS_MADE_NUMBER} - ${shown}`,
      counted,
    };
  });
  for (let size = -1; size !== read.size; ) {
    size = read.size;
    for (const a of chart)
      if (!a.accountNumber && a.parentAccount && read.has(a.parentAccount))
        read.add(a.name);
  }
  return { own, read };
}

export function termTakes(term: AccountTerm, a: ChartAccount): boolean {
  const code = a.accountNumber ?? '';
  const lineage = a.lineage ?? [a.name];
  if (code && term.exclude?.some((p) => code.startsWith(p))) return false;
  if (term.excludeAccounts?.some((n) => lineage.includes(n))) return false;
  return (
    (!!code && !!term.prefixes?.some((p) => code.startsWith(p))) ||
    !!term.accounts?.includes(a.name) ||
    !!term.groups?.some((g) => lineage.includes(g)) ||
    !!term.rootTypes?.includes(a.rootType)
  );
}

/** What a term covers of an account: its debit (D) and/or credit (C) side. */
function slots(term: AccountTerm): { group: string; sides: string[] } {
  const group =
    term.measure === 'balance'
      ? 'balance'
      : term.measure === 'openingBalance'
      ? 'opening'
      : 'movement';
  if (term.measure === 'debitMovement') return { group, sides: ['D'] };
  if (term.measure === 'creditMovement') return { group, sides: ['C'] };
  return {
    group,
    sides:
      term.side === 'net' ? ['D', 'C'] : term.side === 'debit' ? ['D'] : ['C'],
  };
}

export interface Coverage {
  /** Leaf accounts in scope that no account term takes. */
  unmapped: { account: string; accountNumber: string | null }[];
  /** Taken twice on the same side (and measure group): counted twice. */
  overlapping: {
    account: string;
    accountNumber: string | null;
    lines: string[];
  }[];
  /** Taken on one side only: the other side's balances go nowhere. */
  oneSided: {
    account: string;
    accountNumber: string | null;
    lines: string[];
    missing: 'debit' | 'credit';
  }[];
}

/** An account's code, or one above it, is among these. */
const codeIn = (chain: ChartAccount[], codes?: string[]) =>
  chain.some((x) => codes?.some((p) => x.accountNumber?.startsWith(p)));
/**
 * Task vn10 (#108): whether a term reads this account, or one above it
 * whatever this one's own code. What the term excludes, with all under it,
 * it doesn't.
 */
export function termReads(
  term: AccountTerm,
  a: ChartAccount,
  byName: Map<string, ChartAccount>
): boolean {
  const above = (a.lineage ?? [])
    .filter((n) => n !== a.name)
    .flatMap((n) => byName.get(n) ?? []);
  const chain = [a, ...above];
  return (
    !codeIn(chain, term.exclude) &&
    !chain.some((x) => term.excludeAccounts?.includes(x.name)) &&
    chain.some((x) => termTakes(term, x))
  );
}

/**
 * Task vn10 (#108): the leaf accounts a note misses (`coverage.underRead`):
 * the form reads them or an account above them, and no line but a check
 * takes them.
 * The engine adds them to the checks' own lines, so the check fails.
 */
export function missedUnderRead(
  def: FormDefinition,
  chart: ChartAccount[]
): ChartAccount[] {
  if (!def.coverage.underRead) return [];
  const byName = new Map(chart.map((a) => [a.name, a]));
  const read = def.lines.flatMap((line) =>
    line.source.kind === 'accounts'
      ? line.source.terms.map((term) => ({ term, check: !!line.checkOnly }))
      : []
  );
  return chart.filter(
    (a) =>
      !a.isGroup &&
      !codeIn(
        [a, ...(a.lineage ?? []).flatMap((n) => byName.get(n) ?? [])],
        def.coverage.exclude
      ) &&
      !read.some(({ term, check }) => !check && termTakes(term, a)) &&
      read.some(({ term }) => termReads(term, a, byName))
  );
}

export function coverageOf(
  def: FormDefinition,
  chart: ChartAccount[]
): Coverage {
  const scope = chart.filter(
    (a) =>
      !a.isGroup &&
      def.coverage.rootTypes.includes(a.rootType) &&
      !(
        a.accountNumber &&
        def.coverage.exclude?.some((p) => a.accountNumber!.startsWith(p))
      )
  );
  const out: Coverage = { unmapped: [], overlapping: [], oneSided: [] };
  for (const a of missedUnderRead(def, chart))
    out.unmapped.push({ account: a.name, accountNumber: a.accountNumber });
  for (const a of scope) {
    const takers: { line: string; group: string; sides: string[] }[] = [];
    for (const line of def.lines) {
      if (line.source.kind !== 'accounts') continue;
      for (const term of line.source.terms) {
        // #110 (core2 r135): a term read in some columns only is a part
        // of a figure another line takes whole (B01a-DN's 420b of 420).
        if (term.columns) continue;
        if (termTakes(term, a))
          takers.push({ line: line.code, ...slots(term) });
      }
    }
    const ref = { account: a.name, accountNumber: a.accountNumber };
    if (!takers.length) {
      out.unmapped.push(ref);
      continue;
    }
    const groups = new Map<string, { line: string; sides: string[] }[]>();
    for (const t of takers)
      groups.set(t.group, [...(groups.get(t.group) ?? []), t]);
    for (const list of groups.values()) {
      const seen = new Map<string, string>();
      const clash = new Set<string>();
      for (const t of list) {
        for (const side of t.sides) {
          if (seen.has(side)) {
            clash.add(seen.get(side)!);
            clash.add(t.line);
          } else seen.set(side, t.line);
        }
      }
      if (clash.size) {
        out.overlapping.push({ ...ref, lines: [...clash].sort() });
      } else if (seen.size === 1) {
        out.oneSided.push({
          ...ref,
          lines: list.map((t) => t.line),
          missing: seen.has('D') ? 'credit' : 'debit',
        });
      }
    }
  }
  return out;
}
