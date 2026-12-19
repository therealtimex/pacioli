/**
 * Pacioli (issue 241, round 2): the owner's covenant sets, one per lender,
 * saved with POST /api/approvals/settings `covenants` (one approver action
 * per save) and read by the packs. The agent reads them (get_covenants) and
 * never saves one (set_covenants is owner-only): what a lender requires is
 * the owner's agreement with the lender. A Delegate can't save one either.
 *
 * - The table is append-only (CovenantSet): the latest row per lender is in
 *   force, its approver action id is the set's version, and the earlier
 *   rows stay as the history. A set with no covenants stops the testing.
 * - A named account may be a group: the read expands it to its leaves, so a
 *   child account added later joins without a new save.
 * - The checks are in one place (`checkedCovenantSet`), so a saved set is
 *   one the packs can read.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

export const COVENANT_SET = 'CovenantSet';
const NOTHING = 'Nothing was saved.';

export const MEASURES = [
  'currentRatio',
  'quickRatio',
  'debtToEquity',
  'dscr',
  'minimumCash',
] as const;
export type Measure = typeof MEASURES[number];
export const COMPARATORS = ['>=', '<='] as const;
export type Comparator = typeof COMPARATORS[number];
export const FREQUENCIES = ['monthly', 'quarterly', 'annually'] as const;
export type TestFrequency = typeof FREQUENCIES[number];
export const BASES = ['totalLiabilities', 'borrowings'] as const;
export type DebtBasis = typeof BASES[number];

/** The account lists of a set, and the root type each must have. */
export const ACCOUNT_LISTS = {
  loanAccounts: 'Liability',
  interestAccounts: 'Expense',
  incomeTaxAccounts: 'Expense',
  depreciationAccounts: 'Expense',
  amortisationAccounts: 'Expense',
} as const;
export type AccountList = keyof typeof ACCOUNT_LISTS;
const LISTS = Object.keys(ACCOUNT_LISTS) as AccountList[];

export const MEASURE_WORDS: Record<Measure, string> = {
  currentRatio: 'current ratio',
  quickRatio: 'quick ratio',
  debtToEquity: 'debt to equity',
  dscr: 'debt service cover (DSCR)',
  minimumCash: 'minimum cash',
};
const LIST_WORDS: Record<AccountList, string> = {
  loanAccounts: 'loan accounts',
  interestAccounts: 'interest accounts',
  incomeTaxAccounts: 'income tax accounts',
  depreciationAccounts: 'depreciation accounts',
  amortisationAccounts: 'amortisation accounts',
};

export interface Covenant {
  measure: Measure;
  comparator: Comparator;
  /** A positive decimal string: a ratio, or an amount for minimumCash. */
  threshold: string;
  testFrequency: TestFrequency;
  /** debtToEquity only; totalLiabilities unless given. */
  basis?: DebtBasis;
}

export interface CovenantSetValue {
  lender: string;
  covenants: Covenant[];
  loanAccounts: string[];
  interestAccounts: string[];
  incomeTaxAccounts: string[] | null;
  depreciationAccounts: string[] | null;
  amortisationAccounts: string[] | null;
  nextTwelveMonthsDebtService: { amount: string; statedOn: string } | null;
  note: string | null;
}

export interface CovenantSetInput {
  lender: string;
  covenants: {
    measure: Measure;
    comparator: Comparator;
    threshold: string;
    testFrequency: TestFrequency;
    basis?: DebtBasis;
  }[];
  loanAccounts?: string[];
  interestAccounts?: string[];
  incomeTaxAccounts?: string[] | null;
  depreciationAccounts?: string[] | null;
  amortisationAccounts?: string[] | null;
  nextTwelveMonthsDebtService?: { amount: string; statedOn: string } | null;
  note?: string | null;
}

interface ChartAccount {
  name: string;
  rootType: string;
  isGroup: boolean;
  parent: string | null;
}

/** The chart: each account, and each group's leaves. */
export async function chartLeaves(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'parentAccount'],
  })) as Record<string, unknown>[];
  const accounts = new Map<string, ChartAccount>();
  const children = new Map<string, string[]>();
  for (const r of rows) {
    const a: ChartAccount = {
      name: String(r.name),
      rootType: String(r.rootType ?? ''),
      isGroup: Boolean(r.isGroup),
      parent: r.parentAccount ? String(r.parentAccount) : null,
    };
    accounts.set(a.name, a);
    if (a.parent)
      children.set(a.parent, [...(children.get(a.parent) ?? []), a.name]);
  }
  const leaves = (name: string): string[] => {
    const a = accounts.get(name);
    if (!a) return [];
    if (!a.isGroup) return [name];
    return (children.get(name) ?? []).sort().flatMap(leaves);
  };
  return { accounts, leaves };
}

/**
 * Names trimmed, blanks and repeats dropped, each with its index in the
 * list as given (a refusal names the owner's own row, verifier r2a S4-1).
 */
const trimmed = (names: readonly unknown[] | null | undefined) => {
  const out: [name: string, at: number][] = [];
  (names ?? []).forEach((raw, at) => {
    const n = String(raw ?? '').trim();
    if (n && !out.some(([x]) => x === n)) out.push([n, at]);
  });
  return out;
};

/**
 * A set, checked and kept in its stored shape: every named account in the
 * chart with the root type its list needs, thresholds positive, each measure
 * once, a lender named, and the accounts a covenant needs given. A refusal
 * names its field (under `prefix`) and, for a save, ends "Nothing was
 * saved.".
 */
export async function checkedCovenantSet(
  fyo: Fyo,
  input: CovenantSetInput,
  prefix = 'covenants.'
): Promise<CovenantSetValue> {
  const fail = (field: string, text: string, extra = {}) =>
    fieldError(
      `${prefix}${field}`,
      `${text} ${NOTHING}`,
      'VALIDATION_ERROR',
      extra
    );
  const lender = String(input.lender ?? '').trim();
  if (!lender)
    throw fail('lender', 'name the lender these covenants are with.');
  const { accounts } = await chartLeaves(fyo);
  const lists = {} as Record<AccountList, string[] | null>;
  for (const list of LISTS) {
    const given = input[list];
    if (given === undefined || given === null) {
      lists[list] =
        list === 'loanAccounts' || list === 'interestAccounts' ? [] : null;
      continue;
    }
    const named = trimmed(given);
    const names = named.map(([n]) => n);
    for (const [name, i] of named) {
      const acc = accounts.get(name);
      if (!acc)
        throw fail(
          `${list}[${i}]`,
          `"${name}" isn't in this company's chart of accounts. Check the name in the chart (it must match exactly).`,
          { refusal: 'notInChart', account: name }
        );
      const want = ACCOUNT_LISTS[list];
      if (acc.rootType !== want)
        throw fail(
          `${list}[${i}]`,
          `"${name}" is ${
            /^[AEIOU]/.test(acc.rootType) ? 'an' : 'a'
          } ${acc.rootType.toLowerCase()} account, and ${
            LIST_WORDS[list]
          } are ${want.toLowerCase()} accounts.`,
          { refusal: 'rootType', account: name, rootType: acc.rootType }
        );
    }
    lists[list] = names;
  }
  const seen = new Set<Measure>();
  const covenants: Covenant[] = [];
  for (const [i, c] of (input.covenants ?? []).entries()) {
    if (seen.has(c.measure))
      throw fail(
        `covenants[${i}].measure`,
        `${
          MEASURE_WORDS[c.measure]
        } is already in this set: each measure appears once.`,
        { refusal: 'measureTwice' }
      );
    seen.add(c.measure);
    if (
      !/^\d{1,15}(\.\d{1,6})?$/.test(c.threshold) ||
      /^0+(\.0+)?$/.test(c.threshold)
    )
      throw fail(
        `covenants[${i}].threshold`,
        'must be a positive decimal string with at most 6 decimals, such as "1.25".'
      );
    // Minimum cash is a floor: the brief's D1 and the pack test it as one.
    if (c.measure === 'minimumCash' && c.comparator !== '>=')
      throw fail(
        `covenants[${i}].comparator`,
        'minimum cash is a floor: its comparator is ">=" (at least).',
        { refusal: 'minimumAtLeast' }
      );
    if (c.basis !== undefined && c.measure !== 'debtToEquity')
      throw fail(
        `covenants[${i}].basis`,
        'a basis is for debt to equity only.',
        { refusal: 'basisOnlyDebt' }
      );
    const basis =
      c.measure === 'debtToEquity' ? c.basis ?? 'totalLiabilities' : undefined;
    const needs: AccountList[] =
      c.measure === 'dscr'
        ? ['loanAccounts', 'interestAccounts']
        : basis === 'borrowings'
        ? ['loanAccounts']
        : [];
    for (const list of needs)
      if (!lists[list]?.length)
        throw fail(
          list,
          `${
            c.measure === 'dscr'
              ? 'debt service cover reads the principal repaid on the loan accounts and the interest on the interest accounts'
              : 'debt to equity on borrowings reads the loan accounts'
          }: name the ${LIST_WORDS[list]}.`,
          { refusal: 'needsAccounts' }
        );
    covenants.push({
      measure: c.measure,
      comparator: c.comparator,
      threshold: c.threshold,
      testFrequency: c.testFrequency,
      ...(basis ? { basis } : {}),
    });
  }
  const debt = input.nextTwelveMonthsDebtService ?? null;
  if (debt && /^0+(\.0+)?$/.test(debt.amount))
    throw fail(
      'nextTwelveMonthsDebtService.amount',
      'must be greater than zero, or leave the schedule out.'
    );
  const note =
    input.note === undefined || input.note === null
      ? null
      : String(input.note).trim() || null;
  return {
    lender,
    covenants,
    loanAccounts: lists.loanAccounts ?? [],
    interestAccounts: lists.interestAccounts ?? [],
    incomeTaxAccounts: lists.incomeTaxAccounts,
    depreciationAccounts: lists.depreciationAccounts,
    amortisationAccounts: lists.amortisationAccounts,
    nextTwelveMonthsDebtService: debt
      ? { amount: debt.amount, statedOn: debt.statedOn }
      : null,
    note,
  };
}

/** A saved set: its value and its record. */
export interface SavedCovenantSet extends CovenantSetValue {
  /** The approver action that saved it: the set's version. */
  actionId: string | null;
  savedOn: string | null;
  /** The CovenantSet row. */
  row: string;
  /**
   * The latest row's value can't be read: the lender stays in force with
   * nothing tested (an older set never comes back), until the owner saves
   * again (verifier r2a S4-4).
   */
  unreadable?: true;
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

const valueOf = (raw: unknown): Omit<CovenantSetValue, 'lender'> | null => {
  try {
    const v = JSON.parse(String(raw ?? '')) as Omit<CovenantSetValue, 'lender'>;
    return v && Array.isArray(v.covenants) ? v : null;
  } catch {
    return null;
  }
};

/**
 * The sets in force: the latest row per lender, in the order the lenders
 * were first saved. A set saved with no covenants is in force too (it says
 * the lender is no longer tested). No table yet: none.
 */
export async function savedCovenantSets(fyo: Fyo): Promise<SavedCovenantSet[]> {
  if (!fyo.schemaMap[COVENANT_SET]) return [];
  const rows = (await fyo.db.getAllRaw(COVENANT_SET, {
    fields: ['name', 'lender', 'value', 'actionId', 'created'],
  })) as Record<string, unknown>[];
  // `created` can tie within a second: the autoincrement name breaks it.
  rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  );
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  const byLender = new Map<string, SavedCovenantSet>();
  for (const r of rows) {
    const v = valueOf(r.value);
    const lender = String(r.lender);
    byLender.set(lender, {
      ...(v ?? {
        covenants: [],
        loanAccounts: [],
        interestAccounts: [],
        incomeTaxAccounts: null,
        depreciationAccounts: null,
        amortisationAccounts: null,
        nextTwelveMonthsDebtService: null,
        note: null,
      }),
      ...(v ? {} : { unreadable: true as const }),
      lender,
      actionId: r.actionId ? String(r.actionId) : null,
      savedOn: dayOf(r.created, zone),
      row: String(r.name),
    });
  }
  return [...byLender.values()];
}

/** A set as stored: its own fields only (the lender is the row's). */
const stored = (v: CovenantSetValue) =>
  JSON.stringify({
    covenants: v.covenants,
    loanAccounts: v.loanAccounts,
    interestAccounts: v.interestAccounts,
    incomeTaxAccounts: v.incomeTaxAccounts,
    depreciationAccounts: v.depreciationAccounts,
    amortisationAccounts: v.amortisationAccounts,
    nextTwelveMonthsDebtService: v.nextTwelveMonthsDebtService,
    note: v.note,
  });

/**
 * The owner saves one lender's set, whole. One approver action, its row
 * carrying its id, in one transaction; a save that changes nothing records
 * nothing. A Delegate is refused OWNER_ONLY: the settings body accepts one,
 * and a lender's covenants are the owner's agreement.
 */
export async function setCovenants(
  fyo: Fyo,
  input: CovenantSetInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  changed: boolean;
  actionId: string | null;
  lender: string;
  words: string;
}> {
  if (input.approverKind === 'delegate') throw delegateRefused();
  const set = await checkedCovenantSet(fyo, input);
  const before = (await savedCovenantSets(fyo)).find(
    (s) => s.lender === set.lender
  );
  if (before && !before.unreadable && stored(before) === stored(set))
    return {
      changed: false,
      actionId: null,
      lender: set.lender,
      words: `Nothing changed: this is already the saved covenant set for ${set.lender}.`,
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_covenants',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        lender: set.lender,
        before: before ? JSON.parse(stored(before)) : null,
        after: JSON.parse(stored(set)),
      },
    });
    await fyo.doc
      .getNewDoc(COVENANT_SET, {
        lender: set.lender,
        value: stored(set),
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  const n = set.covenants.length;
  return {
    changed: true,
    actionId,
    lender: set.lender,
    words: `${
      n
        ? `Saved ${n} covenant${n === 1 ? '' : 's'} for ${
            set.lender
          }: ${set.covenants
            .map(
              (c) =>
                `${MEASURE_WORDS[c.measure]} ${
                  c.comparator === '>=' ? 'at least' : 'at most'
                } ${c.threshold}, tested ${c.testFrequency}`
            )
            .join('; ')}`
        : `Saved: ${set.lender} has no covenants to test`
    }. Recorded as ${actionId}.`,
  };
}

/** The settings refusal for a Delegate saving covenants. */
export function delegateRefused() {
  return new AgentToolError(
    'OWNER_ONLY',
    "covenants: only the owner saves a lender's covenants, with the owner's approver key as a Human; a Delegate can't. " +
      NOTHING,
    { field: 'approverKind', route: 'settings' }
  );
}

/** A set as read: each list with the leaves it reaches. */
export interface CovenantSetRead extends SavedCovenantSet {
  leaves: Partial<Record<AccountList, string[]>>;
}

/** The sets in force with their lists' leaves (get_covenants, the packs). */
export async function covenantSetsRead(fyo: Fyo): Promise<CovenantSetRead[]> {
  const sets = await savedCovenantSets(fyo);
  if (!sets.length) return [];
  const { leaves } = await chartLeaves(fyo);
  return sets.map((s) => ({
    ...s,
    leaves: Object.fromEntries(
      LISTS.filter((l) => s[l] !== null).map((l) => [
        l,
        [...new Set((s[l] ?? []).flatMap(leaves))],
      ])
    ),
  }));
}

/** A set without its row name, which is the table's, not the owner's. */
export function withoutRow<T extends { row: string }>(set: T): Omit<T, 'row'> {
  const { row, ...rest } = set;
  void row;
  return rest;
}

/** Settings: every set in force, with its version and the day it was saved. */
export async function covenantSettings(
  fyo: Fyo
): Promise<{ covenants: Omit<SavedCovenantSet, 'row'>[] }> {
  return {
    covenants: (await savedCovenantSets(fyo)).map(withoutRow),
  };
}
