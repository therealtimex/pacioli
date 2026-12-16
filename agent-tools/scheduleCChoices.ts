/**
 * Pacioli (#172, task us2): Schedule C's header facts for a US sole
 * proprietor or single-member LLC, each stated by the owner, never assumed.
 *
 * - Line F, the accounting method: cash, accrual or other (with words), as
 *   printed on the 2026 Schedule C ("F Accounting method: (1) Cash
 *   (2) Accrual (3) Other (specify)").
 * - The inventory treatment under section 471(c). The 2026 Schedule C
 *   instructions, Part III, "Exception for small business taxpayers", give
 *   three: keep an inventory and value it each year (Part III); or keep
 *   none, and treat inventory as nonincidental materials or supplies
 *   (deducted in the year first used or consumed); or keep none, and
 *   conform to the financial accounting treatment of inventories (the
 *   applicable financial statement, or the books and records). Stored as
 *   'inventory', 'supplies' or 'books'. Nothing on Part III's figures
 *   changes with it: that is the preparer's (US-Q2).
 * - Line J, Forms 1099 filed or to be filed: yes or no, the owner's answer
 *   for the year. Line I is the books' (get_1099_totals), never stored.
 *
 * The owner saves them on the Schedule C page (POST /api/approvals/settings
 * `scheduleCChoices`, one approver action a POST, as the tax depreciation
 * figure is). The agent never saves one; get_schedule_c_summary reads them,
 * or a one-off answer passed to it (argument > saved > none). Nothing here
 * is signed, posted or read by the approval gate.
 *
 * Append-only (ScheduleCChoice). Line F and 471(c) carry: a year reads its
 * own latest row, else the latest of the nearest earlier year with one, so
 * a save never changes an earlier year's answer. An empty value clears it
 * from that year on. Line J is the year's own only.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  storedOrganizationType,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { scheduleCYear, SCHEDULE_C_YEARS } from 'regional/forms/usScheduleC';
import { getForm1099Totals } from 'reports/us/form1099';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';

export const SCHEDULE_C_CHOICE = 'ScheduleCChoice';
const SOLE_PROPRIETOR = 'sole-proprietor';
const NOTHING = 'Nothing was saved.';
export const OTHER_METHOD_MAX = 60;

export const ACCOUNTING_METHODS = ['cash', 'accrual', 'other'] as const;
export const INVENTORY_471C = ['inventory', 'supplies', 'books'] as const;
export const FILED_1099 = ['yes', 'no'] as const;
export type AccountingMethod = typeof ACCOUNTING_METHODS[number];
export type Inventory471c = typeof INVENTORY_471C[number];
export type Filed1099 = typeof FILED_1099[number];
type Choice = 'accountingMethod' | 'inventory471c' | 'filed1099';
/** Line F and 471(c) carry to later years; line J doesn't. */
const CARRIED: Record<Choice, boolean> = {
  accountingMethod: true,
  inventory471c: true,
  filed1099: false,
};

/** What each inventory treatment means, in the owner's words. */
export const INVENTORY_WORDS: Record<Inventory471c, string> = {
  inventory: 'keeps an inventory and values it each year (Part III)',
  supplies:
    'keeps no inventory and treats it as nonincidental materials and supplies, deducted in the year first used or consumed',
  books:
    "keeps no inventory and follows its books' own treatment of inventory (its financial accounting treatment)",
};
export const INVENTORY_SOURCE =
  '2026 Schedule C instructions, Part III, "Exception for small business taxpayers" (section 471(c))';

/** Line F's answer in words: "the cash method", "other (hybrid)". */
export function methodWords(method: string, other: string | null): string {
  if (method === 'other') return `other (${other ?? ''})`;
  return `the ${method} method`;
}

interface Row {
  name: number;
  taxYear: string;
  choice: Choice;
  value: string;
  other: string;
  approverId: string;
  actionId: string | null;
  created: unknown;
}

async function rowsInOrder(fyo: Fyo): Promise<Row[]> {
  if (!fyo.schemaMap[SCHEDULE_C_CHOICE]) return [];
  const rows = (await fyo.db.getAllRaw(SCHEDULE_C_CHOICE, {
    fields: [
      'name',
      'taxYear',
      'choice',
      'value',
      'other',
      'approverId',
      'actionId',
      'created',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: Number(r.name),
      taxYear: String(r.taxYear ?? ''),
      choice: String(r.choice ?? '') as Choice,
      value: String(r.value ?? '').trim(),
      other: String(r.other ?? '').trim(),
      approverId: String(r.approverId ?? ''),
      actionId: (r.actionId as string) || null,
      created: r.created,
    }))
    .sort((a, b) => a.name - b.name);
}

export interface StatedAnswer {
  value: string;
  /** Line F's words with "other". */
  other: string | null;
  /** The year it was stated for (earlier than the year read: carried). */
  statedFor: string;
  /** The day it was saved, in the company's zone. */
  savedOn: string | null;
  actionId: string | null;
}

/**
 * The row in force for `choice` in `year`, or null (never stated, or
 * cleared). Line F and 471(c): the year's own latest row, else the nearest
 * earlier year's latest; line J: the year's own only.
 */
function inForce(
  rows: Row[],
  choice: Choice,
  year: string,
  zone: string
): StatedAnswer | null {
  let best: Row | null = null;
  for (const r of rows) {
    if (r.choice !== choice) continue;
    if (CARRIED[choice] ? r.taxYear > year : r.taxYear !== year) continue;
    // Rows come oldest first: a later row of the same year wins, and a
    // nearer year wins over an earlier one whenever it was saved.
    if (!best || r.taxYear >= best.taxYear) best = r;
  }
  if (!best || best.value === '') return null;
  return {
    value: best.value,
    other: best.choice === 'accountingMethod' && best.other ? best.other : null,
    statedFor: best.taxYear,
    savedOn: dayOf(best.created, zone),
    actionId: best.actionId,
  };
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

export interface SavedScheduleCChoices {
  taxYear: string;
  accountingMethod: StatedAnswer | null;
  inventory471c: StatedAnswer | null;
  filed1099: StatedAnswer | null;
}

/** The owner's answers in force for `year` (carried ones included). */
export async function savedScheduleCChoices(
  fyo: Fyo,
  year: string | number
): Promise<SavedScheduleCChoices> {
  const y = String(year);
  const rows = await rowsInOrder(fyo);
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  return {
    taxYear: y,
    accountingMethod: inForce(rows, 'accountingMethod', y, zone),
    inventory471c: inForce(rows, 'inventory471c', y, zone),
    filed1099: inForce(rows, 'filed1099', y, zone),
  };
}

/** "15 Dec 2026", as the owner's words elsewhere say a day. */
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export const daySaid = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${
    MONTHS[Number(iso.slice(5, 7)) - 1]
  } ${iso.slice(0, 4)}`;

/** "as the owner stated for 2026 on 15 Dec 2026", carried or not. */
function statedWords(a: StatedAnswer, year: string): string {
  const on = a.savedOn ? ` on ${daySaid(a.savedOn)}` : '';
  return a.statedFor === year
    ? `as the owner stated for ${year}${on}`
    : `as the owner stated for ${a.statedFor}${on} (it carries to later years until changed)`;
}

/* ------------------------------------------------------------------ */
/* The owner's save                                                    */
/* ------------------------------------------------------------------ */

export interface ScheduleCChoicesInput {
  year: string;
  accountingMethod?: string | null;
  accountingMethodOther?: string | null;
  inventory471c?: string | null;
  filed1099?: string | null;
}

const refuse = (field: string, words: string, reason: string) =>
  fieldError(
    `scheduleCChoices.${field}`,
    `${words} ${NOTHING}`,
    'VALIDATION_ERROR',
    {
      reason,
    }
  );

/** The summary's own test: a US company whose type is sole-proprietor. */
async function assertSoleProprietor(fyo: Fyo) {
  const country = await companyCountryCode(fyo);
  const type = await storedOrganizationType(fyo);
  if (country === 'us' && type === SOLE_PROPRIETOR) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Schedule C's answers are saved for a US sole proprietor or single-member LLC only; this company is ${
      country === 'us' ? typeWords(type) : 'not a US company'
    }. ${NOTHING}`,
    {
      field: 'scheduleCChoices',
      reason: 'SCHEDULE_C_CHOICES_NOT_A_SOLE_PROPRIETOR',
      organizationType: type,
      countryCode: country,
    }
  );
}

/** The year, as Schedule C's dated table has it. */
function yearOf(value: unknown): string {
  const y = String(value ?? '').trim();
  if (/^\d{4}$/.test(y) && scheduleCYear(Number(y))) return y;
  const have = SCHEDULE_C_YEARS.map((x) => x.year).join(', ');
  throw refuse(
    'year',
    `Pacioli has Schedule C for ${have} only; "${y}" isn't in its table.`,
    'SCHEDULE_C_CHOICES_BAD_YEAR'
  );
}

function oneOf<T extends string>(
  field: string,
  value: string,
  allowed: readonly T[]
): T {
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw refuse(
    field,
    `"${value}" isn't one of ${allowed.join(', ')}.`,
    'SCHEDULE_C_CHOICES_BAD_VALUE'
  );
}

interface Change {
  choice: Choice;
  value: string;
  other: string;
  before: { value: string; other: string | null; statedFor: string } | null;
}

/**
 * The owner states (or clears, with null) line F, the 471(c) treatment and
 * line J for a year. Only the keys given change. One approver action and
 * one row per changed key, in one transaction; a save that changes nothing
 * records nothing.
 */
export async function setScheduleCChoices(
  fyo: Fyo,
  input: ScheduleCChoicesInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  taxYear: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  await assertSoleProprietor(fyo);
  const year = yearOf(input.year);
  if (
    input.accountingMethod === undefined &&
    input.accountingMethodOther === undefined &&
    input.inventory471c === undefined &&
    input.filed1099 === undefined
  )
    throw refuse(
      'year',
      'Give accountingMethod, inventory471c or filed1099 with the year.',
      'SCHEDULE_C_CHOICES_NOTHING'
    );

  const text = (v: string | null | undefined) => String(v ?? '').trim();
  const method = text(input.accountingMethod);
  const otherWords = text(input.accountingMethodOther);
  if (method) oneOf('accountingMethod', method, ACCOUNTING_METHODS);
  if (method === 'other' && !otherWords)
    throw refuse(
      'accountingMethodOther',
      `Say which method, in up to ${OTHER_METHOD_MAX} characters, for example "hybrid".`,
      'SCHEDULE_C_CHOICES_OTHER_WORDS'
    );
  if (otherWords && method !== 'other')
    throw refuse(
      'accountingMethodOther',
      'Words go with "other" only.',
      'SCHEDULE_C_CHOICES_OTHER_WORDS'
    );
  if (otherWords.length > OTHER_METHOD_MAX)
    throw refuse(
      'accountingMethodOther',
      `Keep the method to ${OTHER_METHOD_MAX} characters.`,
      'SCHEDULE_C_CHOICES_OTHER_WORDS'
    );
  const inventory = text(input.inventory471c);
  if (inventory) oneOf('inventory471c', inventory, INVENTORY_471C);
  const filed = text(input.filed1099);
  if (filed) oneOf('filed1099', filed, FILED_1099);

  const now = await savedScheduleCChoices(fyo, year);
  const changes: Change[] = [];
  const consider = (
    choice: Choice,
    given: unknown,
    value: string,
    other: string
  ) => {
    if (given === undefined) return;
    const was = now[choice];
    if (!value && !was) return;
    if (was && was.value === value && (was.other ?? '') === other) return;
    changes.push({
      choice,
      value,
      other,
      before: was
        ? { value: was.value, other: was.other, statedFor: was.statedFor }
        : null,
    });
  };
  // The words alone, with no method given, are refused above.
  consider('accountingMethod', input.accountingMethod, method, otherWords);
  consider('inventory471c', input.inventory471c, inventory, '');
  consider('filed1099', input.filed1099, filed, '');

  if (!changes.length)
    return {
      taxYear: year,
      changed: false,
      actionId: null,
      words: `Nothing changed: Schedule C's answers for ${year} are already as given.`,
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_schedule_c_choices',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        taxYear: year,
        changes: Object.fromEntries(
          changes.map((c) => [
            c.choice,
            {
              before: c.before,
              after: c.value
                ? { value: c.value, ...(c.other ? { other: c.other } : {}) }
                : null,
            },
          ])
        ),
      },
    });
    for (const c of changes)
      await fyo.doc
        .getNewDoc(SCHEDULE_C_CHOICE, {
          taxYear: year,
          choice: c.choice,
          value: c.value,
          other: c.other,
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  const said = changes.map((c) => {
    if (c.choice === 'accountingMethod')
      return c.value
        ? `line F is ${methodWords(c.value, c.other)}`
        : 'line F is not set';
    if (c.choice === 'inventory471c')
      return c.value
        ? `for inventory the business ${
            INVENTORY_WORDS[c.value as Inventory471c]
          }`
        : 'the inventory treatment (471(c)) is not set';
    return c.value
      ? `line J (Forms 1099 filed, or to be filed) is ${c.value}`
      : 'line J is not answered';
  });
  return {
    taxYear: year,
    changed: true,
    actionId,
    words: `Saved for ${year}: ${said.join('; ')}. Recorded as ${actionId}.`,
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/approvals/settings                                         */
/* ------------------------------------------------------------------ */

const answerOut = (a: StatedAnswer | null) =>
  a
    ? {
        value: a.value,
        ...(a.other ? { other: a.other } : {}),
        statedFor: a.statedFor,
        savedOn: a.savedOn,
        actionId: a.actionId,
      }
    : null;

/**
 * The answers in force for each year of Schedule C's table, for a US sole
 * proprietor, or a company that has one saved.
 */
export async function scheduleCChoiceSettings(
  fyo: Fyo
): Promise<Record<string, unknown>> {
  if ((await companyCountryCode(fyo)) !== 'us') return {};
  const any = (await rowsInOrder(fyo)).length > 0;
  if (!any && (await storedOrganizationType(fyo)) !== SOLE_PROPRIETOR)
    return {};
  const years = [];
  for (const { year } of SCHEDULE_C_YEARS) {
    const a = await savedScheduleCChoices(fyo, year);
    years.push({
      taxYear: String(year),
      accountingMethod: answerOut(a.accountingMethod),
      inventory471c: answerOut(a.inventory471c),
      filed1099: answerOut(a.filed1099),
    });
  }
  return { scheduleCChoices: { years } };
}

/* ------------------------------------------------------------------ */
/* The summary's header                                                */
/* ------------------------------------------------------------------ */

export type AnswerFrom = 'argument' | 'saved' | 'none';

export interface ScheduleCHeader {
  lineF: {
    method: AccountingMethod | null;
    other: string | null;
    from: AnswerFrom;
    statedFor: string | null;
    savedOn: string | null;
    actionId: string | null;
    note: string;
  };
  inventory471c: {
    choice: Inventory471c | null;
    from: AnswerFrom;
    statedFor: string | null;
    savedOn: string | null;
    actionId: string | null;
    note: string;
    source: string;
  };
  lineI: {
    answer: 'yes' | 'no' | null;
    /** Suppliers marked as 1099 payees, paid at or above their box's threshold. */
    reportablePayees: number;
    /** Suppliers marked as 1099 payees (set_party_1099). */
    markedPayees: number;
    note: string;
  };
  lineJ: {
    answer: Filed1099 | null;
    /** Line J is asked only when line I is yes. */
    asked: boolean;
    from: AnswerFrom;
    statedFor: string | null;
    savedOn: string | null;
    actionId: string | null;
    note: string;
  };
}

export interface HeaderArgs {
  accountingMethod?: AccountingMethod;
  accountingMethodOther?: string;
  inventory471c?: Inventory471c;
  filed1099?: Filed1099;
}

/** The summary's arguments, checked as the save checks them. */
export function checkHeaderArgs(args: HeaderArgs) {
  const other = String(args.accountingMethodOther ?? '').trim();
  if (args.accountingMethod === 'other' && !other)
    throw fieldError(
      'accountingMethodOther',
      `say which method with "other", in up to ${OTHER_METHOD_MAX} characters, for example "hybrid"`
    );
  if (other && args.accountingMethod !== 'other')
    throw fieldError(
      'accountingMethodOther',
      'words go with accountingMethod "other" only'
    );
}

const savedBeside = (a: StatedAnswer | null, year: string, say: string) =>
  a
    ? `The owner's saved answer for ${year} is ${say}.`
    : `Nothing is saved for ${year}.`;

/** Line I from the 1099 totals: the suppliers marked as 1099 payees only. */
async function lineIOf(
  fyo: Fyo,
  year: string
): Promise<ScheduleCHeader['lineI']> {
  const marked = (
    (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name'],
      filters: { is1099Payee: true },
    })) as unknown[]
  ).length;
  if (!marked)
    return {
      answer: 'no',
      reportablePayees: 0,
      markedPayees: 0,
      note: `No, from the marked suppliers: no supplier is marked as needing a 1099 (set_party_1099), so the books show no such payments for ${year}. That doesn't mean none were made: if the business paid contractors, mark them, then read again.`,
    };
  let reportable: { party: string }[];
  try {
    reportable = (await getForm1099Totals(fyo, { year: Number(year) }))
      .reportable;
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    return {
      answer: null,
      reportablePayees: 0,
      markedPayees: marked,
      note: `Not known: the 1099 totals can't be read for ${year} (${e.message}).`,
    };
  }
  const n = new Set(reportable.map((p) => p.party)).size;
  const of = `${marked} supplier${
    marked === 1 ? '' : 's'
  } marked as needing a 1099`;
  return n
    ? {
        answer: 'yes',
        reportablePayees: n,
        markedPayees: marked,
        note: `Yes, from the marked suppliers: ${n} of the ${of} ${
          n === 1 ? 'was' : 'were'
        } paid at or above their box's threshold in ${year} (get_1099_totals).`,
      }
    : {
        answer: 'no',
        reportablePayees: 0,
        markedPayees: marked,
        note: `No, from the marked suppliers: none of the ${of} was paid at or above their box's threshold in ${year} (get_1099_totals). A contractor not marked (set_party_1099) isn't counted.`,
      };
}

/**
 * Lines F, I and J and the 471(c) treatment for the summary: an argument
 * wins; else the owner's saved answer; else none ("not set").
 */
export async function scheduleCHeader(
  fyo: Fyo,
  year: string,
  args: HeaderArgs
): Promise<ScheduleCHeader> {
  const saved = await savedScheduleCChoices(fyo, year);

  // Line F.
  const f = saved.accountingMethod;
  const fSaid = f ? methodWords(f.value, f.other) : '';
  let lineF: ScheduleCHeader['lineF'];
  if (args.accountingMethod) {
    const other =
      args.accountingMethod === 'other'
        ? String(args.accountingMethodOther ?? '').trim()
        : null;
    lineF = {
      method: args.accountingMethod,
      other,
      from: 'argument',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: `Line F uses the accountingMethod passed, ${methodWords(
        args.accountingMethod,
        other
      )}. ${savedBeside(f, year, fSaid)}`,
    };
  } else if (f)
    lineF = {
      method: f.value as AccountingMethod,
      other: f.other,
      from: 'saved',
      statedFor: f.statedFor,
      savedOn: f.savedOn,
      actionId: f.actionId,
      note: `Line F: ${fSaid}, ${statedWords(f, year)}.`,
    };
  else
    lineF = {
      method: null,
      other: null,
      from: 'none',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: 'Line F (the accounting method) is not set. The owner states it (cash, accrual or other) on the Schedule C page; Pacioli assumes none.',
    };

  // 471(c).
  const inv = saved.inventory471c;
  const invSaid = (c: string) => INVENTORY_WORDS[c as Inventory471c];
  const partIII =
    "Part III is the books' figures; how the choice changes lines 35–42 is the preparer's.";
  let inventory471c: ScheduleCHeader['inventory471c'];
  if (args.inventory471c)
    inventory471c = {
      choice: args.inventory471c,
      from: 'argument',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: `Inventory uses the inventory471c passed: the business ${invSaid(
        args.inventory471c
      )}. ${savedBeside(
        inv,
        year,
        inv ? `that it ${invSaid(inv.value)}` : ''
      )} ${partIII}`,
      source: INVENTORY_SOURCE,
    };
  else if (inv)
    inventory471c = {
      choice: inv.value as Inventory471c,
      from: 'saved',
      statedFor: inv.statedFor,
      savedOn: inv.savedOn,
      actionId: inv.actionId,
      note: `Inventory (section 471(c)): the business ${invSaid(
        inv.value
      )}, ${statedWords(inv, year)}. ${partIII}`,
      source: INVENTORY_SOURCE,
    };
  else
    inventory471c = {
      choice: null,
      from: 'none',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: "The inventory treatment (section 471(c): keep an inventory, treat it as materials and supplies, or follow the books' own treatment) is not set. The owner states it; Pacioli doesn't infer it from the books.",
      source: INVENTORY_SOURCE,
    };

  // Line I, then J.
  const lineI = await lineIOf(fyo, year);
  const asked = lineI.answer === 'yes';
  const j = saved.filed1099;
  const notAsked = asked ? '' : ' Line J is asked only when line I is yes.';
  let lineJ: ScheduleCHeader['lineJ'];
  if (args.filed1099)
    lineJ = {
      answer: args.filed1099,
      asked,
      from: 'argument',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: `Line J uses the filed1099 passed, ${args.filed1099}. ${savedBeside(
        j,
        year,
        j?.value ?? ''
      )}${notAsked}`,
    };
  else if (j)
    lineJ = {
      answer: j.value as Filed1099,
      asked,
      from: 'saved',
      statedFor: j.statedFor,
      savedOn: j.savedOn,
      actionId: j.actionId,
      note: `Line J: ${j.value}, ${statedWords(j, year)}.${notAsked}`,
    };
  else
    lineJ = {
      answer: null,
      asked,
      from: 'none',
      statedFor: null,
      savedOn: null,
      actionId: null,
      note: asked
        ? 'Line J (Forms 1099 filed, or to be filed) is not answered. The owner states it; Pacioli never assumes it.'
        : 'Line J is asked only when line I is yes.',
    };

  return { lineF, inventory471c, lineI, lineJ };
}
