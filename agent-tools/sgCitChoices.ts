/**
 * Pacioli (issue 120, CIT slice 2b, task c2b): the owner's three account
 * lists for Singapore's Form C-S Part B, saved with POST
 * /api/approvals/settings `sgCitChoices` (one approver action per save) and
 * read by get_sg_form_cs_tax_adjustments when the call passes none. The
 * agent never saves one: which accounts aren't deductible, aren't taxable
 * or aren't part of the trade are the owner's tax positions. Nothing here is
 * signed, posted or read by the approval gate.
 *
 * - The lists' checks are the read's own, in one place
 *   (`checkedSgCitLists`), so a saved list is never one the read refuses.
 * - The table is append-only (SgCitChoice): the latest row per list is in
 *   force, the earlier rows stay as the history, and an empty value is a
 *   cleared list. A list is kept trimmed, each name once, in its order.
 * - Vietnam's pattern (citReturnChoices.ts) is copied, not shared: only its
 *   type is imported.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { isSingaporeCompany } from 'regional/sg';
import type { ChoiceSource } from './citReturnChoices';
import { AgentToolErrorCode, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { chartOf, REVENUE_GROUP, SgCitChart, TAX_GROUP } from './sgCitBooks';

export const SG_CIT_CHOICE = 'SgCitChoice';
const NOTHING = 'Nothing was saved.';

export type ListKey =
  | 'nonDeductibleAccounts'
  | 'nonTaxableAccounts'
  | 'separateSourceAccounts';
export const LISTS: ListKey[] = [
  'nonDeductibleAccounts',
  'nonTaxableAccounts',
  'separateSourceAccounts',
];
export const LIST_WORDS: Record<ListKey, string> = {
  nonDeductibleAccounts: 'the non-deductible accounts',
  nonTaxableAccounts: 'the non-taxable accounts',
  separateSourceAccounts: 'the separate-source accounts',
};

export interface SgCitChoiceReport {
  value: string[] | null;
  from: ChoiceSource;
  savedOn?: string | null;
  actionId?: string | null;
}

export interface CheckedSgCitList {
  /** The list as checked: trimmed, each name once; null when not given. */
  value: string[] | null;
  /** Each leaf the list reaches, and the name in the list that reached it. */
  leaves: Map<string, string>;
}

/**
 * How a check runs. The read passes nothing for its argument lists, so
 * their refusals are as 2a's. `saved` names the lists that are the
 * owner's saved ones: a refusal at one (or against one, for an account in
 * two lists) says so and gives the way out, with `details.savedChoice`.
 * `saving` is the save's: fields under `sgCitChoices.`, and every refusal
 * ends "Nothing was saved.".
 */
/** task cs1: why a save was refused (`details.refusal`), for Settings. */
export type SgCitRefusal =
  | 'notInChart'
  | 'notExpense'
  | 'notIncome'
  | 'taxExpenses'
  | 'directIncome'
  | 'twoLists';

export interface SgCitListCheck {
  saved?: ReadonlySet<ListKey>;
  saving?: boolean;
}

/**
 * The lists, checked: each name in the chart, of the right kind, not Tax
 * Expenses (non-deductible) or Direct Income (income lists), and no
 * account in two lists. Returns each list's leaves.
 */
export function checkedSgCitLists(
  chart: SgCitChart,
  given: Partial<Record<ListKey, readonly unknown[] | null | undefined>>,
  opts: SgCitListCheck = {}
): Record<ListKey, CheckedSgCitList> {
  const prefix = opts.saving ? 'sgCitChoices.' : '';
  const fail = (
    list: ListKey,
    i: number,
    text: string,
    why: { refusal: SgCitRefusal; account: string },
    code: AgentToolErrorCode = 'VALIDATION_ERROR',
    other?: ListKey,
    /** False when `text` already gives the way out. */
    wayOut = true
  ) => {
    const saved = [list, other].find(
      (l): l is ListKey => !!l && !!opts.saved?.has(l)
    );
    const words = saved ? LIST_WORDS[saved].replace(/^the /, '') : '';
    const tail =
      !saved || !wayOut
        ? ''
        : opts.saving
        ? ` This is the owner's saved list of ${words}: give ${saved} in the same save to replace it.`
        : ` This is the owner's saved list of ${words}: pass ${saved} to use another list for this answer, or ask the owner to save a new one.`;
    return fieldError(
      `${prefix}${list}[${i}]`,
      `${text}${tail}${opts.saving ? ` ${NOTHING}` : ''}`,
      code,
      {
        ...(saved ? { savedChoice: saved } : {}),
        // task cs1: the save's refusals say which, for Settings' own words;
        // the read's stay as they were.
        ...(opts.saving
          ? { ...why, ...(other ? { otherList: other } : {}) }
          : {}),
      }
    );
  };
  const out = {} as Record<ListKey, CheckedSgCitList>;
  /** Each leaf already in a list: the list and the name that reached it. */
  const taken = new Map<string, { list: ListKey; name: string }>();
  const related = (a: string, b: string) =>
    chart.ancestors(a).includes(b) || chart.ancestors(b).includes(a);
  for (const list of LISTS) {
    const names = given[list];
    const leaves = new Map<string, string>();
    if (names === undefined || names === null) {
      out[list] = { value: null, leaves };
      continue;
    }
    const value: string[] = [];
    for (const [i, raw] of names.entries()) {
      const name = String(raw ?? '').trim();
      if (!name || value.includes(name)) continue;
      const acc = chart.get(name);
      // issue 120: the agent can't leave a name out of the owner's saved
      // list, so for one the words say why it may be missing instead.
      if (!acc)
        throw fail(
          list,
          i,
          `"${name}" isn't in this company's chart of accounts${
            opts.saved?.has(list)
              ? ': it may have been renamed or removed since the owner saved the list.'
              : '. Check the name in the chart (it must match exactly), or leave it out.'
          }${opts.saving ? '' : ' Nothing else was read.'}`,
          { refusal: 'notInChart', account: name },
          'NOT_FOUND'
        );
      const income = list !== 'nonDeductibleAccounts';
      const want = income ? 'Income' : 'Expense';
      if (acc.rootType !== want)
        throw fail(
          list,
          i,
          `"${name}" is ${
            acc.rootType === 'Income' || acc.rootType === 'Expense'
              ? `an ${acc.rootType.toLowerCase()}`
              : `a ${acc.rootType.toLowerCase()}`
          } account, and ${
            LIST_WORDS[list]
          } are ${want.toLowerCase()} accounts. Name ${want.toLowerCase()} accounts only.`,
          { refusal: income ? 'notIncome' : 'notExpense', account: name }
        );
      if (!income && chart.has(TAX_GROUP) && related(name, TAX_GROUP))
        throw fail(
          list,
          i,
          `"${name}" ${
            name === TAX_GROUP
              ? 'is'
              : chart.ancestors(name).includes(TAX_GROUP)
              ? 'is under'
              : 'takes in'
          } Tax Expenses, which item 1 already adds back, so naming it here would count it twice. Name the other expense accounts that aren't deductible.`,
          { refusal: 'taxExpenses', account: name }
        );
      if (income && chart.has(REVENUE_GROUP) && related(name, REVENUE_GROUP))
        throw fail(
          list,
          i,
          `"${name}" ${
            name === REVENUE_GROUP
              ? 'is'
              : chart.ancestors(name).includes(REVENUE_GROUP)
              ? 'is under'
              : 'takes in'
          } Direct Income, the revenue from the company's trade, so it can't be ${
            list === 'nonTaxableAccounts' ? 'non-taxable' : 'separate-source'
          } income here. Name the income accounts outside it.`,
          { refusal: 'directIncome', account: name }
        );
      for (const leaf of chart.under(name) ?? []) {
        const other = taken.get(leaf.name);
        if (other && other.list !== list) {
          // issue 120: a save that clashes with a saved list it doesn't
          // give says which list this save puts the account in.
          const kept = opts.saving
            ? [list, other.list].filter((l) => opts.saved?.has(l))
            : [];
          if (kept.length === 1) {
            const [keptList, keptName, givenList, givenName] =
              kept[0] === list
                ? [list, name, other.list, other.name]
                : [other.list, other.name, list, name];
            const keptWords = LIST_WORDS[keptList].replace(/^the /, '');
            const givenWords = LIST_WORDS[givenList];
            // A group that reached the account is named.
            const keptAs = keptName === leaf.name ? '' : ` (as "${keptName}")`;
            const givenAs =
              givenName === leaf.name ? '' : ` (as "${givenName}")`;
            const keptIt = keptName === leaf.name ? 'it' : `"${keptName}"`;
            const givenIt = givenName === leaf.name ? 'it' : `"${givenName}"`;
            throw fail(
              list,
              i,
              `"${leaf.name}" is in the owner's saved list of ${keptWords}${keptAs}, and this save puts it in ${givenWords} too${givenAs}: an account can be in one list only. Take ${givenIt} out of ${givenWords}, or give ${keptList} in the same save without ${keptIt}.`,
              { refusal: 'twoLists', account: name },
              'VALIDATION_ERROR',
              other.list,
              false
            );
          }
          throw fail(
            list,
            i,
            `"${name}" ${
              leaf.name === name ? 'is' : `takes in "${leaf.name}", which is`
            } also in ${LIST_WORDS[other.list]} (as "${
              other.name
            }"): an account can be in one list only. Take it out of one of them.`,
            { refusal: 'twoLists', account: name },
            'VALIDATION_ERROR',
            other.list
          );
        }
        if (!other) taken.set(leaf.name, { list, name });
        if (!leaves.has(leaf.name)) leaves.set(leaf.name, name);
      }
      value.push(name);
    }
    out[list] = { value, leaves };
  }
  return out;
}

/** One saved list: its names and its record. */
export interface SavedSgCitList {
  value: string[];
  name: string;
  actionId: string | null;
  savedOn: string | null;
}
export type SavedSgCitChoices = Record<ListKey, SavedSgCitList | null>;

const NONE: SavedSgCitChoices = {
  nonDeductibleAccounts: null,
  nonTaxableAccounts: null,
  separateSourceAccounts: null,
};

/** A stored value: a JSON array of names; empty (or not a list) is none. */
const namesOf = (v: unknown): string[] => {
  const raw = String(v ?? '').trim();
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((n) => String(n ?? '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
};

/** The day a row was saved, in the company's zone. */
const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

/**
 * The lists in force: the latest row per list. A cleared list (the latest
 * row empty) is null, as one never saved. No table (a company outside
 * Singapore): nothing saved.
 */
export async function savedSgCitChoices(fyo: Fyo): Promise<SavedSgCitChoices> {
  if (!fyo.schemaMap[SG_CIT_CHOICE]) return { ...NONE };
  const rows = (await fyo.db.getAllRaw(SG_CIT_CHOICE, {
    fields: ['name', 'choice', 'value', 'actionId', 'created'],
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  // `created` can tie within a second: the autoincrement name breaks it.
  rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  );
  const out: SavedSgCitChoices = { ...NONE };
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  for (const r of rows) {
    const list = String(r.choice) as ListKey;
    if (!LISTS.includes(list)) continue;
    const names = namesOf(r.value);
    out[list] = names.length
      ? {
          value: names,
          name: String(r.name),
          actionId: r.actionId ? String(r.actionId) : null,
          savedOn: dayOf(r.created, zone),
        }
      : null;
  }
  return out;
}

/**
 * The read's lists: an argument wins; else the owner's saved one; else
 * none. Checked together (an account in a saved list and an argument list
 * is refused); `report` says where each came from.
 */
export async function sgCitListsFor(
  fyo: Fyo,
  chart: SgCitChart,
  args: Partial<Record<ListKey, string[] | undefined>>
): Promise<{
  lists: Record<ListKey, CheckedSgCitList>;
  report: Record<ListKey, SgCitChoiceReport>;
}> {
  const saved = await savedSgCitChoices(fyo);
  const given: Partial<Record<ListKey, readonly unknown[]>> = {};
  const fromSaved = new Set<ListKey>();
  for (const l of LISTS) {
    const arg = args[l];
    if (arg !== undefined) given[l] = arg;
    else if (saved[l]) {
      given[l] = saved[l]!.value;
      fromSaved.add(l);
    }
  }
  const lists = checkedSgCitLists(chart, given, { saved: fromSaved });
  const report = {} as Record<ListKey, SgCitChoiceReport>;
  for (const l of LISTS) {
    const kept = saved[l];
    report[l] =
      lists[l].value === null
        ? { value: null, from: 'none' }
        : fromSaved.has(l) && kept
        ? {
            value: lists[l].value,
            from: 'saved',
            savedOn: kept.savedOn,
            actionId: kept.actionId,
          }
        : { value: lists[l].value, from: 'argument' };
  }
  return { lists, report };
}

export interface SgCitChoicesInput {
  nonDeductibleAccounts?: string[] | null;
  nonTaxableAccounts?: string[] | null;
  separateSourceAccounts?: string[] | null;
}

/** A list in words: "Fines", "Private Car" (names can hold commas). */
const inWords = (names: string[]) =>
  names.length ? names.map((n) => `"${n}"`).join(', ') : 'none';

/**
 * The owner saves the lists given (only those; null or [] clears one).
 * The save runs the read's checks on the lists in force after it, the
 * saved ones not given included. One approver action for the save, its
 * rows carrying its id, in one transaction; a save that changes nothing
 * records nothing.
 */
export async function setSgCitChoices(
  fyo: Fyo,
  input: SgCitChoicesInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  changed: boolean;
  actionId: string | null;
  saved: Record<ListKey, string[] | null>;
  words: string;
}> {
  if (!isSingaporeCompany(fyo) || !fyo.schemaMap[SG_CIT_CHOICE])
    throw fieldError(
      'sgCitChoices',
      `The Form C-S account lists are saved for a Singapore company only. ${NOTHING}`
    );
  const keys = LISTS.filter((l) => input[l] !== undefined);
  if (!keys.length)
    throw fieldError(
      'sgCitChoices',
      `Give nonDeductibleAccounts, nonTaxableAccounts or separateSourceAccounts: null or [] clears a list. ${NOTHING}`
    );

  const before = await savedSgCitChoices(fyo);
  const given: Partial<Record<ListKey, readonly unknown[]>> = {};
  const kept = new Set<ListKey>();
  for (const l of LISTS) {
    if (keys.includes(l)) given[l] = input[l] ?? [];
    else if (before[l]) {
      given[l] = before[l]!.value;
      kept.add(l);
    }
  }
  const checked = checkedSgCitLists(await chartOf(fyo), given, {
    saved: kept,
    saving: true,
  });

  const changes: Partial<
    Record<ListKey, { before: string[]; after: string[] }>
  > = {};
  for (const l of keys) {
    const was = before[l]?.value ?? [];
    const now = checked[l].value ?? [];
    if (JSON.stringify(was) !== JSON.stringify(now))
      changes[l] = { before: was, after: now };
  }
  const changed = LISTS.filter((l) => changes[l]);
  const saved = {} as Record<ListKey, string[] | null>;
  for (const l of LISTS) {
    const v = changes[l] ? changes[l]!.after : before[l]?.value ?? [];
    saved[l] = v.length ? v : null;
  }
  if (!changed.length)
    return {
      changed: false,
      actionId: null,
      saved,
      words: 'Nothing changed: these are already the saved account lists.',
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_sg_cit_choices',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { changed: changes },
    });
    for (const l of changed) {
      const after = changes[l]!.after;
      await fyo.doc
        .getNewDoc(SG_CIT_CHOICE, {
          choice: l,
          value: after.length ? JSON.stringify(after) : '',
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    }
    return id;
  });
  return {
    changed: true,
    actionId,
    saved,
    words: `Saved for Form C-S Part B: ${changed
      .map(
        (l) =>
          `${LIST_WORDS[l]} are ${inWords(
            changes[l]!.after
          )} (they were ${inWords(changes[l]!.before)})`
      )
      .join('; ')}. Recorded as ${actionId}.`,
  };
}

/**
 * Settings: the saved lists, for a Singapore company only, and (task cs1,
 * c2b FU 3) the day each was saved (null: none saved), beside them so the
 * lists keep their shape.
 */
export async function sgCitChoiceSettings(
  fyo: Fyo
): Promise<Record<string, unknown>> {
  if (!isSingaporeCompany(fyo) || !fyo.schemaMap[SG_CIT_CHOICE]) return {};
  const saved = await savedSgCitChoices(fyo);
  return {
    sgCitChoices: {
      nonDeductibleAccounts: saved.nonDeductibleAccounts?.value ?? [],
      nonTaxableAccounts: saved.nonTaxableAccounts?.value ?? [],
      separateSourceAccounts: saved.separateSourceAccounts?.value ?? [],
    },
    sgCitChoicesSavedOn: Object.fromEntries(
      LISTS.map((l) => [l, saved[l]?.savedOn ?? null])
    ),
  };
}
