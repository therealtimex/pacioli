/**
 * The owner records a VAT return as it was filed (issue 403): POST
 * /api/approvals/settings `vatFiled`, an approver action `set_vat_filed`. The
 * owner's only, as a Human; no agent tool does it. It posts nothing, changes
 * no document and locks no period.
 *
 * The owner types the figures. What Pacioli's own return shows is given with
 * them (`shown`), as the page had it: so a difference was on the screen before
 * anything is saved. It stays named afterwards (filedIssues.ts).
 */
import type { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  FILING_KINDS,
  FiledLine,
  FILED_LINES,
  VatFilingKind,
  VAT_RETURN_FILING,
} from 'models/regionalModels/vn/VatReturnFiling';
import { filingPeriods, savedFiling, stretchAt } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import packageJson from '../../package.json';
import { requireApproverToken } from '../approvals';
import { carLimitAnswers } from '../carLimitAnswers';
import { above, least } from '../contractorTaxPaid';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { addDays, dateToISO } from '../money';
import { returnDeadline } from '../returnDeadline';
import { timeOfAct } from '../recordedAct';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { s } from '../spec';
import { AgentCallStore } from '../store';
import { vatPeriod } from '../tools/taxPeriod';
import {
  entriesOnRecord,
  filedIn,
  getVatReturnTool,
  oneReading,
  readingWith,
  VAT_RETURN_FORM_FROM,
} from '../tools/vatReturn';
import {
  digestOf,
  filedDifference,
  FiledFigures,
  FiledReturn,
  FiledReturns,
  filedReturns,
  FiledRow,
  filedSaid,
  FiledSnapshot,
  KeptAt,
  lineOr0,
  pacioliNet,
  SET_VAT_FILED,
  signedPart,
  SlipAnswer,
  slipsKnown,
} from './filedReturns';
import {
  BELOW_OF,
  countedFor,
  countsUnasked,
  mostNamed,
  returnLines,
  ReturnRead,
} from './filedLater';
import { listed } from './filedList';
import { speaksAgainst } from './filedIssues';
import { customsToday } from './customs';
import { IN22_OF } from './filedBelow';
import { importVatOf } from './importVat';
import {
  AnswerPart,
  answersIn,
  toStore,
  ASKED_LINES,
  AskedLine,
  ELSE,
  FiledAnswers,
  HeldPlace,
  IMPORTS,
  SLIPS,
  sumOf,
  vatOf,
} from './filedAnswers';

const KEY = 'vatFiled';
const NOTHING = 'Nothing was saved.';
const figure = () => s.optional(s.nullable(s.string({ min: 1, max: 20 })));

export const answerParts = () =>
  s.optional(
    s.nullable(
      s.array(
        s.object({
          of: s.string({ min: 1, max: 300 }),
          period: s.string({ min: 0, max: 7 }),
          way: s.enum(['favour', 'against'] as const),
          vat: s.string({ min: 1, max: 15 }),
        }),
        { max: 500 }
      )
    )
  );

export const vatFiledInput = s.object({
  period: s.string({ min: 7, max: 7, description: 'YYYY-MM or YYYY-Qn.' }),
  kind: s.enum(
    FILING_KINDS,
    'first: no record yet. resent: sent again by the due day. supplementary: after it. corrected: a typing mistake in a record. undone: a record taken back.'
  ),
  /** The record it follows, as the page showed it: for all but `first`. */
  record: s.optional(s.nullable(s.int({ min: 1 }))),
  filedOn: s.optional(s.nullable(s.date('The day it was filed.'))),
  /** By the form's line, whole đồng. One left out wasn't given. */
  figures: s.optional(
    s.nullable(
      s.object({
        '40': figure(),
        '42': figure(),
        '43': figure(),
        '24a': figure(),
        '37': figure(),
        '38': figure(),
        '40b': figure(),
      })
    )
  ),
  /**
   * Of the filed [24a], what each customs slip has: whole đồng, 0 for none,
   * null for not answered. Left out, a corrected record keeps its answers.
   */
  slips: s.optional(
    s.nullable(
      s.array(
        s.object({
          slip: s.string({ min: 3, max: 200 }),
          vat: s.nullable(s.string({ min: 1, max: 20 })),
        }),
        { max: 500 }
      )
    )
  ),
  /**
   * What the filed [37] and [38] were for, as the owner says it. Left out: not
   * asked, and a corrected record keeps its answers. Null: "I don't know".
   */
  answers: s.optional(
    s.nullable(s.object({ '37': answerParts(), '38': answerParts() }))
  ),
  /** Pacioli's own [40] and [43], as the page showed them beside. */
  shown: s.optional(s.nullable(s.object({ '40': figure(), '43': figure() }))),
  /** The last day had moved, such as for a public holiday. */
  dueDayMoved: s.optional(s.boolean()),
  /** What the page's return was given. */
  carriedForwardIn: s.optional(s.nullable(s.string({ min: 1, max: 40 }))),
  takenOver: s.optional(s.nullable(s.string({ min: 1, max: 40 }))),
});

export interface VatFiledInput {
  period: string;
  kind: VatFilingKind;
  record?: number | null;
  filedOn?: string | null;
  figures?: Partial<Record<FiledLine, string | null>> | null;
  slips?: { slip: string; vat: string | null }[] | null;
  answers?: Partial<Record<AskedLine, unknown[] | null>> | null;
  shown?: { '40'?: string | null; '43'?: string | null } | null;
  dueDayMoved?: boolean;
  carriedForwardIn?: string | null;
  takenOver?: string | null;
}

const refuse = (
  field: string,
  message: string,
  code:
    | 'VALIDATION_ERROR'
    | 'BUSINESS_RULE_VIOLATION'
    | 'CONFLICT' = 'VALIDATION_ERROR',
  extra: Record<string, unknown> = {}
) => fieldError(`${KEY}.${field}`, `${message} ${NOTHING}`, code, extra);

const money = (x: Units) => formatUnits(x);
const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
/** Whole đồng of a formatted amount, as an answer has it. */
const dongIn = (v: string) => v.replace(/\.\d+$/, '');

interface Issue {
  code: string;
  amount?: unknown;
  in38?: unknown;
  in38AtMost?: unknown;
  overAtMost?: unknown;
  over?: unknown;
  in38High?: unknown;
  amountHigh?: unknown;
  period?: string;
  periods?: (FiledSnapshot['named'][number] & {
    asks33311?: unknown;
    below33311?: Record<'toPay' | 'in37', string> & {
      lessToPay?: string;
      in38?: string;
    };
  })[];
}

/** What a record for one period goes by, before anything is typed. */
interface Ground {
  period: string;
  from: string;
  to: string;
  kind: 'month' | 'quarter';
  today: string;
  /** Before the form of July 2026, or before the books began: only [43]. */
  only43: boolean;
  dueOn: string | null;
  filed: FiledReturns;
  record: FiledReturn | null;
  /** Another record that has a part of the period. */
  overlaps: string | null;
  /** The company files other periods then. */
  notAPeriod: boolean;
  /** The filing period before, once the books have it. */
  before: string | null;
}

type Stretches = Awaited<ReturnType<typeof savedFiling>>['stretches'];
/** Whether the company files other periods then, by what is saved. */
const otherPeriod = (stretches: Stretches, from: string, to: string) => {
  const months = [from.slice(0, 7), to.slice(0, 7)] as const;
  const saved = filingPeriods(stretches, ...months);
  return (
    !!stretchAt(stretches, months[0]) &&
    !(
      saved.length === 1 &&
      saved[0].from === months[0] &&
      saved[0].to === months[1]
    )
  );
};
export const isOtherPeriod = async (fyo: Fyo, from: string, to: string) =>
  otherPeriod((await savedFiling(fyo)).stretches, from, to);

export async function groundOf(fyo: Fyo, period: string): Promise<Ground> {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[VAT_RETURN_FILING]
  )
    throw fieldError(
      KEY,
      `Filed VAT returns are recorded for a company in Vietnam only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const { fromDate: from, toDate: to, kind } = vatPeriod(period);
  const filed = await filedReturns(fyo);
  const [first] = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: unknown }[];
  const booksFrom = first ? dateToISO(first.date) : null;
  const { stretches } = await savedFiling(fyo);
  const eve = dayBefore(from);
  const [last] = filingPeriods(stretches, eve.slice(0, 7), eve.slice(0, 7));
  return {
    period,
    from,
    to,
    kind,
    today: await companyToday(fyo),
    only43: from < VAT_RETURN_FORM_FROM || !booksFrom || to < booksFrom,
    dueOn: (await returnDeadline(fyo, kind, to))?.dueOn ?? null,
    filed,
    record: filed.all.find((x) => x.period === period) ?? null,
    overlaps:
      filed.all.find((x) => x.period !== period && x.from <= to && x.to >= from)
        ?.period ?? null,
    notAPeriod: otherPeriod(stretches, from, to),
    before:
      booksFrom && booksFrom <= eve
        ? (last ? last.months === 3 : kind === 'quarter')
          ? `${eve.slice(0, 4)}-Q${Math.ceil(Number(eve.slice(5, 7)) / 3)}`
          : eve.slice(0, 7)
        : null,
  };
}

/** What a record keeps of Pacioli's own return. */
interface OwnReturn extends ReturnRead {
  indicators: { id: string; value: unknown; source?: unknown }[];
  issues: Issue[];
  choices: { fctContractors: unknown };
  /** The documents that its [37] and [38] can be for (filedIssues.ts). */
  lateDocuments?: LateDocument[];
}
export interface LateDocument {
  of: string;
  period: string;
  way: string;
  vat: string;
  left: string;
  on: { period: string; at?: string }[];
  /** On none of the returns recorded when the owner said so. */
  none?: true;
  /** On no list of what is late: only what the return can have had. */
  gone?: true;
  /** Issue 427: said beside this record, and for no [37] or [38]. */
  beside?: number;
  /** Of a filed [22]: the two figures it can have had. */
  in22?: { shown: string; filed: string };
  /** Issue 470: a journal entry, for which the owner alone knows an amount. */
  asks?: true;
}

/** The moment of a record: what is entered later has a higher number. */
async function keptNow(fyo: Fyo): Promise<KeptAt> {
  const [last] = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: unknown }[];
  return {
    v: 1,
    at: timeOfAct(),
    pacioli: packageJson.pacioliVersion,
    ledgerUpTo: Number(last?.name ?? 0),
  };
}

/**
 * What was asked about is said for all slips of a period: of just that slip if
 * there is one, or else of the oldest.
 */
function askedOf<T extends { period: string; rest: Units }>(
  slips: T[],
  issues: Issue[]
): Map<T, Units> {
  const of = new Map<T, Units>();
  for (const period of new Set(slips.map((s) => s.period))) {
    const its = slips.filter((s) => s.period === period);
    let high = issues
      .filter((x) => x.period === period)
      .reduce((n, x) => n + u(x.amountHigh), ZERO);
    const one = its.find((s) => s.rest === high);
    for (const s of one ? [one] : its) {
      const part = least(high, s.rest);
      if (part > ZERO) of.set(s, part);
      high -= part;
    }
  }
  return of;
}

/** Issue 427: one that is only asked about has no amount for a line. */
const isNamed = (x: {
  asks33311?: unknown;
  favour: string;
  against: string;
  items?: unknown[];
}) =>
  !x.asks33311 ||
  !!x.items?.length ||
  u(x.favour) !== ZERO ||
  u(x.against) !== ZERO;

/** Pacioli's own return now, as if this period had no record. */
export async function snapshotOf(
  fyo: Fyo,
  g: Ground,
  given: FiledSnapshot['given'],
  /** Worked out already, by nothing given and with no record of its own. */
  ready?: OwnReturn
): Promise<{ snapshot: FiledSnapshot; late: LateDocument[] }> {
  const ctx = readingWith(
    { fyo, store: new AgentCallStore(fyo) },
    {
      all: g.filed.all.filter((x) => x.period !== g.period),
      leftOut: g.filed.leftOut,
      ...(g.filed.places ? { places: g.filed.places } : {}),
      ...(g.record ? { own: g.record } : {}),
    }
  );
  // A further return for a period has the [22] of its first one. From the
  // books it would have what was entered since for the periods before.
  const was = g.record?.first.snapshot;
  const held = was?.booksAt && !given.carriedForwardIn ? was : null;
  // Issue 427: once the owner said which [22] was filed, [43] of the return
  // before is the right one for whatever corrects it.
  const eve = g.filed.places?.some(
    (p) =>
      p.of === `${IN22_OF}${g.period}` &&
      p.beside === g.record?.first.number &&
      p.at !== 'open'
  )
    ? g.filed.all.find((x) => x.to === addDays(g.from, -1))
    : undefined;
  const held22 = eve ? money(lineOr0(eve.first, '43')) : held?.lines['22'];
  const ret =
    ready ??
    ((await getVatReturnTool.run(ctx, {
      period: g.period,
      ...given,
      ...(held ? { carriedForwardIn: held22 } : {}),
    })) as OwnReturn);
  const issue = (code: string) => ret.issues.find((x) => x.code === code);
  const back = u(issue('IMPORT_VAT_NOT_ON_RETURN')?.amount);
  const before = issue('IMPORT_VAT_IN_22');
  const at = await keptNow(fyo);
  // Issue 403: what IMPORT_VAT_LEFT_OUT names, slip by slip.
  const customs = await customsToday(
    fyo,
    g.filed.all.filter((x) => x.period !== g.period),
    g.record
  );
  const left = customs?.slips.filter(
    (s) =>
      s.day <= g.to &&
      'none' in s.place &&
      s.place.none === 'left' &&
      s.rest > ZERO
  );
  const highOf = askedOf(
    left ?? [],
    ret.issues.filter((x) => x.code === 'IMPORT_VAT_LEFT_OUT')
  );
  const asked = (customs?.slips ?? [])
    .filter((s) => s.day <= g.to && 'asks' in s.place && s.period !== g.period)
    .reduce((n, s) => n + s.rest, ZERO);
  const its = customs?.slips.filter(
    ({ place, period }) =>
      ('on' in place && place.on === g.period) ||
      ('none' in place && place.none === 'due' && period === g.period)
  );
  const declared = held
    ? held.declared
    : customs?.declarations
        // Without its entry its VAT was read as of an undeclared import.
        .filter((d) => !customs.waitForEntry.includes(d))
        .map((d) => d.number);
  const from22 = held
    ? held.from22
    : String(ret.indicators.find((x) => x.id === '22')?.source ?? '');
  const booksAt = held?.booksAt ?? (from22 === 'ledger' ? at.ledgerUpTo : 0);
  const in37 = [...(await carLimitAnswers(fyo)).values()]
    .flatMap((a) => a.counts)
    .filter((c) => c.line === '37' && (c.enteredIn ?? c.period) === g.period);
  const snapshot: FiledSnapshot = {
    ...at,
    given,
    contractors: ret.choices.fctContractors,
    from22,
    ...(booksAt ? { booksAt } : {}),
    car37: money(in37.reduce((n, c) => n + u(c.amount), ZERO)),
    lines: returnLines(ret),
    named: (issue('FILED_LATER')?.periods ?? [])
      .filter(isNamed)
      .map(
        ({
          period,
          favour,
          against,
          favourHigh,
          againstHigh,
          items,
          below33311,
        }) => ({
          period,
          // Issue 427: what a supplementary return pays was not for [37], and
          // what was too much to pay not for [38].
          favour: money(u(favour) - u(below33311?.lessToPay)),
          against: money(u(against) - u(below33311?.toPay)),
          ...(favourHigh ? { favourHigh } : {}),
          ...(againstHigh ? { againstHigh } : {}),
          ...(items?.length
            ? {
                items: items
                  .map(({ of, way, vat }) => ({
                    of,
                    way,
                    vat: dongIn(
                      of.startsWith(BELOW_OF)
                        ? (way === 'against'
                            ? below33311?.in37
                            : below33311?.in38) ?? vat
                        : vat
                    ),
                  }))
                  .filter((x) => u(x.vat) !== ZERO),
              }
            : {}),
        })
      ),
    imports: String(before?.in38 ?? '0'),
    ...(before?.in38AtMost ? { importsAsked: String(before.in38AtMost) } : {}),
    ...(before?.overAtMost
      ? { importsBackAsked: String(before.overAtMost) }
      : {}),
    ...(before?.in38High ? { importsHigh: String(before.in38High) } : {}),
    importsBack: money(u(before?.over) + above(-back)),
    ...(booksAt && declared ? { declared } : {}),
    ...(left?.length
      ? {
          importsLeft: left.map((s) => ({
            slip: s.paper,
            vat: money(s.rest),
            ...(highOf.has(s) ? { high: money(highOf.get(s) ?? ZERO) } : {}),
          })),
        }
      : {}),
    ...(asked > ZERO ? { slipsAsked: money(asked) } : {}),
    ...(its?.length
      ? { slips: its.map((s) => ({ slip: s.paper, vat: money(s.vat) })) }
      : {}),
  };
  return { snapshot, late: ret.lateDocuments ?? [] };
}

/** The lines beside [40], [42] and [43] that matter for this return. */
export interface AskedLines {
  '24a': boolean;
  '37': string | null;
  '38': string | null;
}

async function askedLines(
  fyo: Fyo,
  g: Ground,
  snapshot: FiledSnapshot
): Promise<AskedLines> {
  const sum = (key: 'favour' | 'against') =>
    snapshot.named.reduce((n, x) => n + u(x[key]), ZERO);
  const in38 =
    sum('favour') +
    u(snapshot.imports) +
    (snapshot.importsLeft ?? []).reduce((n, x) => n + u(x.vat), ZERO);
  const in37 = sum('against') + u(snapshot.importsBack) + u(snapshot.car37);
  return {
    // Of declared ones too: Pacioli's own return can have them, or not yet.
    // And where the last record has some: gone from the books, it says so.
    '24a':
      (!!g.record && lineOr0(g.record.last, '24a') !== ZERO) ||
      !!(await importVatOf(fyo, g.to))?.booked.length ||
      !!(await customsToday(fyo, g.filed.all))?.slips.some(
        (s) => s.day <= g.to
      ),
    '37': in37 > ZERO ? money(in37) : null,
    '38': in38 > ZERO ? money(in38) : null,
  };
}

/** Beside what is typed for [40] and [43]: [36] less [22] and [39a]. */
const besideOf = async (fyo: Fyo, g: Ground, snapshot: FiledSnapshot) => {
  const line = (id: string) => u(snapshot.lines[id]);
  const most = companyCurrency(fyo) === 'VND' ? mostNamed(snapshot) : null;
  return {
    net: money(line('36') - line('22') - line('39a')),
    /** [22] isn't known here (issue 419): the owner gives it; \`net\` is without. */
    ...(snapshot.lines['22'] ? {} : { asks22: true }),
    /** Of it, VAT paid at customs that Pacioli's own [24a] has. */
    ...(line('24a') !== ZERO ? { own24a: money(line('24a')) } : {}),
    asks: await askedLines(fyo, g, snapshot),
    /** Of [37], a car's part over the limit: it needs no answer. */
    ...(u(snapshot.car37) !== ZERO ? { car37: snapshot.car37 } : {}),
    /** The figures that need no answer, and what they count for. */
    unasked: countsUnasked(snapshot).map((x) => ({
      ...x,
      amount: money(x.amount),
    })),
    /** All that Pacioli has for [37] and [38]: more is asked about. */
    ...(most
      ? { most: { '37': money(most['37']), '38': money(most['38']) } }
      : {}),
  };
};

/** A slip that the owner can say of whether this return has it. */
export interface AskedSlip {
  slip: string;
  declaration: string;
  slipNo: string;
  day: string;
  vat: string;
  /** Of it, what other filed returns have. */
  elsewhere: string;
  /** No more than this can be on this return. */
  atMost: string;
  /** The owner's answer; null: not answered. */
  answer: string | null;
}

/**
 * The slips up to the period's end, with what other filed returns have of each:
 * the ones to ask about and the ones answered, or `all`.
 */
async function slipsOf(
  fyo: Fyo,
  g: Ground,
  all: boolean
): Promise<AskedSlip[]> {
  const { period, to } = g;
  const others = g.filed.all.filter((f) => f.period !== period);
  const [now, without] = await Promise.all([
    customsToday(fyo, g.filed.all),
    customsToday(fyo, others),
  ]);
  const answers = new Map(
    (g.record?.last.slips ?? []).map((x) => [x.slip, x.vat])
  );
  const asks = new Set(
    (now?.slips ?? [])
      .filter(
        ({ place }) => 'asks' in place && place.asks === period && !place.in22
      )
      .map((x) => x.paper)
  );
  // What a later return has only by its figures gives way to an answer here:
  // then it is asked about there.
  const stays = (slip: string, of: string) =>
    others.some(
      (f) =>
        f.period === of &&
        (f.to < g.from || f.last.slips?.some((x) => x.slip === slip))
    );
  return (without?.slips ?? [])
    .filter((x) => x.day <= to)
    .map((x) => {
      const elsewhere =
        'on' in x.place
          ? stays(x.paper, x.place.on)
            ? x.vat
            : ZERO
          : x.had
              .filter((h) => stays(x.paper, h.in))
              .reduce((n, h) => n + h.vat, ZERO);
      return {
        slip: x.paper,
        declaration: x.declaration.number,
        slipNo: x.slipNo,
        day: x.day,
        vat: money(x.vat),
        elsewhere: money(elsewhere),
        atMost: money(above(x.vat - elsewhere)),
        answer: answers.get(x.paper) ?? null,
      };
    })
    .filter((x) => all || asks.has(x.slip) || x.answer !== null);
}

/**
 * Said to be on this return, but its figures are Pacioli's own without it.
 */
const notOnRecord = (g: Ground): HeldPlace[] =>
  (g.filed.places ?? []).filter((x) => {
    if (x.period !== g.period || x.root === undefined) return false;
    const by = g.record?.standing.filter((r) => r.root === x.root).pop();
    return !!by?.snapshot && !filedDifference(by)?.rest;
  });

/** What the page shows of one period's filing (GET view `vat-filed`). */
export async function vatFiledPage(
  fyo: Fyo,
  period: string,
  /** Its return, where the page has it already. */
  ret?: OwnReturn
) {
  const g = await groundOf(fyo, period);
  const ended = g.today > g.to;
  const page = {
    period,
    ended,
    to: g.to,
    today: g.today,
    dueOn: g.dueOn,
    only43: g.only43,
    record: g.record && filedSaid(g.record),
    leftOut: g.filed.leftOut.find((x) => x.period === period)?.why ?? null,
    overlaps: g.overlaps,
    notAPeriod: g.notAPeriod,
    before:
      g.before && !g.filed.all.some((x) => x.period === g.before)
        ? g.before
        : null,
  };
  const last = g.record?.last;
  const d = last && filedDifference(last);
  /** As the record has it: a typing mistake is corrected beside that. */
  const recorded = {
    then: last?.snapshot ? await besideOf(fyo, g, last.snapshot) : null,
    difference: d
      ? { net: money(d.net), imports: money(d.imports), rest: money(d.rest) }
      : null,
  };
  const counted = g.record ? countedFor(g.record) : [];
  if (counted.length)
    Object.assign(recorded, {
      countedFor: counted.map((x) => ({
        ...x,
        amount: money(x.amount),
        open: money(x.open),
      })),
    });
  const entries = g.record
    ? await entriesOnRecord(fyo, g.filed.all, g.record)
    : [];
  if (entries.length)
    Object.assign(recorded, {
      entries: entries.map(({ rate: _, ...x }) => x),
    });
  const against = speaksAgainst(period, notOnRecord(g));
  if (against.length) {
    // Of this period itself, so on no list of the page: named as there.
    const its = against.map((x) => ({ ...x, period }));
    const papers = await listed(fyo, { ...g, records: [] }, its);
    Object.assign(recorded, {
      speaksAgainst: against.map((x, k) => ({ ...x, paper: papers[k].paper })),
    });
  }
  const slips = g.record ? await slipsOf(fyo, g, false) : [];
  if (slips.length) Object.assign(recorded, { slips });
  if (!ended || g.only43 || g.overlaps || g.notAPeriod)
    return { ...page, now: null, ...recorded };
  let snapshot: FiledSnapshot;
  let late: LateDocument[];
  try {
    ({ snapshot, late } = await snapshotOf(
      fyo,
      g,
      {},
      g.record ? undefined : ret
    ));
  } catch (e) {
    // The return says itself why it can't be worked out.
    if (e instanceof AgentToolError) return { ...page, now: null, ...recorded };
    throw e;
  }
  const records = g.filed.all.filter((x) => x.period !== period);
  if (g.record) records.push(g.record);
  const list = (of: FiledSnapshot) =>
    listed(fyo, { ...g, records }, canBeFor(of, late));
  return {
    ...page,
    now: {
      ...(await besideOf(fyo, g, snapshot)),
      canBe: await list(snapshot),
    },
    ...recorded,
    // A typing mistake: beside what was named then, what came since as well.
    ...(recorded.then && last?.snapshot
      ? {
          then: { ...recorded.then, canBe: await list(last.snapshot) },
          answers: last.answers ?? {},
        }
      : {}),
  };
}

/** What was typed, checked by the form's own rules. */
function checkedFigures(
  given: VatFiledInput['figures'],
  only43: boolean
): FiledFigures {
  const out: FiledFigures = {};
  for (const line of FILED_LINES) {
    const typed = given?.[line]?.trim();
    if (!typed) continue;
    if (!(line === '24a' ? /^-?\d{1,15}$/ : /^\d{1,15}$/).test(typed))
      throw refuse(
        `figures.${line}`,
        `[${line}] is "${typed}": give it in whole đồng, digits only, as on the filed return.`
      );
    // "007" and "-0" read as what they are.
    out[line] = String(BigInt(typed));
  }
  const at = (line: FiledLine) => parseUnits(out[line] ?? '0') ?? ZERO;
  if (out['43'] === undefined)
    throw refuse('figures.43', 'Give [43] as filed, 0 if there was none.');
  if (only43) {
    const more = Object.keys(out).find((x) => x !== '43');
    if (more)
      throw refuse(
        `figures.${more}`,
        'For a period before July 2026, or before these books began, only [43] is recorded.'
      );
    return out;
  }
  if (out['40'] === undefined)
    throw refuse('figures.40', 'Give [40] as filed, 0 if there was none.');
  const toPay = (['40', '40b'] as const).find((x) => at(x) > ZERO);
  const credit = (['43', '42'] as const).find((x) => at(x) > ZERO);
  if (toPay && credit)
    throw refuse(
      `figures.${credit}`,
      `[${toPay}] and [${credit}] can't both be above 0: a return has either tax to pay or a credit.`
    );
  return out;
}

/** The owner's answers on slips: each within what is left of it, and [24a]. */
async function checkedSlips(
  fyo: Fyo,
  g: Ground,
  input: VatFiledInput,
  figures: FiledFigures,
  follows: FiledRow | null
): Promise<SlipAnswer[]> {
  const given = input.slips
    ? input.slips.map((x) => ({ slip: x.slip, vat: x.vat?.trim() ?? '' }))
    : // The same return in what they say: nobody answers twice.
    input.kind === 'corrected' || figures['24a'] === follows?.figures['24a']
    ? follows?.slips ?? []
    : [];
  const answers = given.filter((x) => x.vat);
  if (!answers.length) return [];
  const known = new Map(
    (await slipsOf(fyo, g, true)).map((x) => [x.slip, x] as const)
  );
  let all = ZERO;
  const out: SlipAnswer[] = [];
  for (const { slip, vat } of answers) {
    const field = `slips.${slip}`;
    const its = known.get(slip);
    // Cancelled since: an answer that is kept says nothing any more.
    if (!its && !input.slips) continue;
    if (!its || out.some((x) => x.slip === slip))
      throw refuse(
        field,
        its
          ? `Slip ${slip} is given twice.`
          : `Slip ${slip} isn't one that the return for ${g.period} can have.`
      );
    if (!/^\d{1,15}$/.test(vat))
      throw refuse(field, `"${vat}": give it in whole đồng, digits only.`);
    const x = parseUnits(vat) ?? ZERO;
    if (x > u(its.atMost))
      throw refuse(
        field,
        `Slip ${its.slipNo} of declaration ${its.declaration} has ${its.atMost} that can be on this return, not ${vat}.`,
        'VALIDATION_ERROR',
        { reason: 'SLIP_AT_MOST', atMost: its.atMost }
      );
    all += x;
    out.push({ slip, vat: String(BigInt(vat)) });
  }
  const claimed = figures['24a'];
  if (all > (parseUnits(claimed ?? '0') ?? ZERO)) {
    // Kept from the record before, whose [24a] was another: asked again.
    if (!input.slips) return [];
    throw refuse(
      'slips',
      `The slips have ${money(all)} together, and the filed [24a] has ${
        claimed === undefined ? 'no figure here' : claimed
      }.`,
      'VALIDATION_ERROR',
      { reason: 'SLIPS_ABOVE_24A' }
    );
  }
  return out;
}

/** VAT paid at customs that a [38] or [37] can have, and what of it is asked. */
const importsIn = (way: string, x: FiledSnapshot) =>
  way === 'favour'
    ? [u(x.imports), u(x.importsAsked)]
    : [u(x.importsBack), u(x.importsBackAsked)];
const slipsIn = (way: string, x: FiledSnapshot) =>
  way === 'favour'
    ? [
        (x.importsLeft ?? []).reduce((n: Units, s) => n + u(s.vat), ZERO),
        u(x.slipsAsked),
      ]
    : [ZERO, ZERO];

/** The most that a line can have of this, or nothing if it can't have it. */
function mostOf(
  x: Pick<AnswerPart, 'of' | 'period' | 'way'>,
  snapshot: FiledSnapshot,
  late: LateDocument[]
): Units {
  if (x.of === IMPORTS || x.of === SLIPS) {
    const of = x.of === IMPORTS ? importsIn : slipsIn;
    return of(x.way, snapshot).reduce((n, v) => n + v, ZERO);
  }
  return u(
    late.find(
      (d) =>
        d.of === x.of && d.period === x.period && d.way === x.way && !d.beside
    )?.vat
  );
}

/**
 * All that [37] and [38] can be for, as an answer names it: the most, and what
 * no other recorded return has. The page's list, and nothing that isn't on it
 * is taken (checkPart).
 */
export function canBeFor(snapshot: FiledSnapshot, late: LateDocument[]) {
  const customs = [
    [IMPORTS, importsIn],
    [SLIPS, slipsIn],
  ] as const;
  return [
    ...late.map((x) => {
      const { of, period, way, vat, left, on, none, gone, beside, in22, asks } =
        x;
      return {
        of,
        period,
        way,
        most: money(u(vat)),
        left: money(u(left)),
        on,
        ...(none ? { none } : {}),
        ...(gone ? { gone } : {}),
        ...(beside ? { beside } : {}),
        ...(in22 ? { in22 } : {}),
        ...(asks ? { asks } : {}),
      };
    }),
    ...customs.flatMap(([of, its]) =>
      (['favour', 'against'] as const).flatMap((way) => {
        const [left, asked] = its(way, snapshot);
        return left + asked > ZERO
          ? [
              {
                of,
                period: '',
                way,
                most: money(left + asked),
                left: money(left),
                on: [],
              },
            ]
          : [];
      })
    ),
  ];
}

const saysMore = ({ answers }: VatFiledInput) =>
  ASKED_LINES.some((line) => !!answers?.[line]);

/** A document that the return can have, and no more than all of it. */
function checkPart(
  field: string,
  x: AnswerPart,
  snapshot: FiledSnapshot,
  late: LateDocument[]
) {
  if (x.of === ELSE) return;
  const isIt = (d: LateDocument) =>
    d.of === x.of && d.period === x.period && d.way === x.way;
  if (late.some((d) => d.asks && isIt(d))) return;
  const most = mostOf(x, snapshot, late);
  if (most === ZERO)
    throw refuse(
      field,
      `${x.of} isn't something that this return can have. Open the page again.`,
      'CONFLICT',
      { reason: 'ANSWER_NOT_KNOWN', of: x.of }
    );
  if (vatOf(x) > most)
    throw refuse(
      field,
      `${x.of} counts ${money(most)} on a return, not ${money(vatOf(x))}.`,
      'VALIDATION_ERROR',
      { reason: 'ANSWER_AT_MOST', of: x.of, atMost: money(most) }
    );
}

/**
 * What the owner says [37] and [38] were for: with the figure they have to come
 * to it, less a car's part. "I don't know", null, says that it's open.
 */
export function checkedAnswers(
  input: Pick<VatFiledInput, 'answers' | 'kind'>,
  row: { figures: FiledFigures; snapshot: FiledSnapshot | null },
  follows: FiledRow | null,
  late: LateDocument[]
): FiledAnswers {
  const out: FiledAnswers = {};
  for (const line of ASKED_LINES) {
    const given = input.answers?.[line];
    // "I don't know" is kept as an answer that names nothing: also where the
    // figure would have counted without a question.
    if (given === null && row.snapshot && lineOr0(row, line) !== ZERO) {
      out[line] = [];
      continue;
    }
    if (!given) {
      // The same figure in a corrected record was for the same.
      const kept = follows?.answers?.[line];
      if (
        kept &&
        given === undefined &&
        input.kind === 'corrected' &&
        lineOr0(row, line) === lineOr0(follows, line)
      )
        out[line] = kept;
      continue;
    }
    const field = `answers.${line}`;
    const parts = answersIn({ answers: { [line]: given } })?.[line];
    if (!parts) throw refuse(field, `An answer on [${line}] can't be read.`);
    if (!row.snapshot)
      throw refuse(field, 'For this period only [43] is recorded.');
    const keys = parts.map((x) => JSON.stringify([x.of, x.period, x.way]));
    if (new Set(keys).size < keys.length)
      throw refuse(field, `One document is given twice for [${line}].`);
    for (const x of parts) checkPart(field, x, row.snapshot, late);
    const figure = lineOr0(row, line);
    const most = line === '37' ? figure - u(row.snapshot.car37) : figure;
    const all = sumOf(line, parts);
    if (all !== above(most))
      throw refuse(
        field,
        `The answers on [${line}] come to ${money(all)}, and ${money(
          above(most)
        )} was filed that they can be for.`,
        'VALIDATION_ERROR',
        {
          reason: 'ANSWERS_NOT_FIGURE',
          all: money(all),
          of: money(above(most)),
        }
      );
    out[line] = parts;
  }
  return out;
}

/** The record that `kind` follows, and whether the day fits it. */
function checkKind(g: Ground, input: VatFiledInput): FiledRow | null {
  const { kind, record } = input;
  const now = g.record;
  if (kind === 'first') {
    if (now)
      throw refuse(
        'kind',
        `The return for ${g.period} is recorded already, as filed on ${now.last.filedOn}. Say whether it was sent again, a supplementary return was filed, or a typing mistake is corrected.`,
        'CONFLICT'
      );
    return null;
  }
  if (!now)
    throw refuse(
      'kind',
      `There is no record of a filed return for ${g.period} yet: record the first return.`,
      'CONFLICT'
    );
  const follows = [now.last, ...(kind === 'corrected' ? [now.first] : [])].find(
    (x) => x.number === record
  );
  if (!follows)
    throw refuse(
      'record',
      `The record for ${g.period} changed since the page showed it, or an earlier one is named. Open the page again.`,
      'CONFLICT'
    );
  if (kind === 'resent' && now.last !== now.first)
    throw refuse(
      'kind',
      `A supplementary return for ${g.period} is recorded, so a further one is supplementary too.`
    );
  return follows;
}

function checkDay(
  g: Ground,
  input: VatFiledInput,
  follows: FiledRow | null
): string {
  const { kind, filedOn } = input;
  if (!filedOn) throw refuse('filedOn', 'Give the day the return was filed.');
  if (filedOn <= g.to)
    throw refuse(
      'filedOn',
      `${g.period} ends on ${g.to}, so its return was filed later than that.`
    );
  if (filedOn > g.today)
    throw refuse('filedOn', `${filedOn} is after today, ${g.today}.`);
  if (kind === 'corrected' || kind === 'first') return filedOn;
  if (follows && filedOn < follows.filedOn)
    throw refuse(
      'filedOn',
      `The return recorded before it was filed on ${follows.filedOn}.`
    );
  if (!g.dueOn) return filedOn;
  if (kind === 'resent' && filedOn > g.dueOn && !input.dueDayMoved)
    throw refuse(
      'filedOn',
      `The last day for ${g.period} was ${g.dueOn}. After it, a further return is a supplementary one. If the day had moved, such as for a public holiday, say so (dueDayMoved).`,
      'VALIDATION_ERROR',
      { reason: 'AFTER_DUE_DAY', dueOn: g.dueOn }
    );
  if (kind === 'supplementary' && filedOn <= g.dueOn)
    throw refuse(
      'kind',
      `The last day for ${g.period} was ${g.dueOn}. A further return filed by then takes the place of the first: record it as sent again.`
    );
  return filedOn;
}

/** A record that another answer goes by isn't taken back. */
async function checkFree(fyo: Fyo, period: string) {
  const car = [...(await carLimitAnswers(fyo)).values()].find(
    (a) => a.cars && a.filed && a.period === period
  );
  if (car)
    throw refuse(
      'record',
      `The answer about the car on ${car.bill} goes by the filed return for ${period}, so its record can't be taken back before that answer is.`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'CAR_LIMIT_ANSWER', bill: car.bill }
    );
}

export async function setVatFiled(
  fyo: Fyo,
  input: VatFiledInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  /** Asked again where it is written: a sign-in can have ended by then. */
  stillOwner: () => void = () => undefined
) {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      `${KEY}: only the owner records what was filed, with the owner's approver key as a Human; a Delegate can't. ${NOTHING}`,
      { field: 'approverKind' }
    );
  return withDbTransaction(fyo, async () => {
    stillOwner();
    const { kind, period } = input;
    const g = await groundOf(fyo, period);
    if (g.today <= g.to)
      throw refuse(
        'period',
        `${period} ends on ${g.to}, so its return isn't filed yet.`
      );
    const follows = checkKind(g, input);
    let filedOn = '';
    let figures: FiledFigures | null = null;
    let snapshot: FiledSnapshot | null = null;
    let kept = '';
    let slips: SlipAnswer[] = [];
    let answers: FiledAnswers = {};
    if (kind === 'undone') await checkFree(fyo, period);
    else {
      if (g.overlaps)
        throw refuse(
          'period',
          `A filed return for ${g.overlaps} is recorded, which has a part of ${period}. Take that record back first if it is wrong.`,
          'CONFLICT'
        );
      if (g.notAPeriod)
        throw refuse(
          'period',
          `By the filing frequency that is saved, ${period} isn't a period this company files for.`
        );
      filedOn = checkDay(g, input, follows);
      figures = checkedFigures(input.figures, g.only43);
      const now = async () =>
        g.only43
          ? null
          : snapshotOf(fyo, g, {
              ...(input.carriedForwardIn
                ? { carriedForwardIn: input.carriedForwardIn }
                : {}),
              ...(input.takenOver ? { takenOver: input.takenOver } : {}),
            });
      let late: LateDocument[] = [];
      if (kind === 'corrected') {
        snapshot = follows?.snapshot ?? null;
        // Answered later: also for what was entered since.
        if (snapshot && saysMore(input)) late = (await now())?.late ?? [];
      } else {
        const own = await now();
        snapshot = own?.snapshot ?? null;
        late = own?.late ?? [];
      }
      if (snapshot && !snapshot.lines['22'])
        throw refuse(
          'carriedForwardIn',
          "The books don't say what this return had in [22], as the accounts for VAT got their numbers late, or as an earlier return can be without VAT on accounts below 33311. Give [22] as filed, 0 if there was none.",
          'VALIDATION_ERROR',
          { reason: 'CREDIT_BEFORE_NOT_KNOWN' }
        );
      // The same [24a] as before has the same slips, whatever came since.
      const known = follows && slipsKnown(follows);
      if (snapshot && known && figures['24a'] === follows?.figures['24a'])
        snapshot = { ...snapshot, slips: known.slips };
      kept =
        kind === 'corrected'
          ? follows?.kept ?? ''
          : JSON.stringify(snapshot ?? (await keptNow(fyo)));
      slips = await checkedSlips(fyo, g, input, figures, follows);
      answers = checkedAnswers(input, { figures, snapshot }, follows, late);
      if (snapshot) {
        checkAsked(await askedLines(fyo, g, snapshot), figures);
        checkShown(input, { figures, snapshot });
      }
    }
    const row = {
      period,
      kind,
      filedOn,
      figures: figures ? JSON.stringify(figures) : '',
      refersTo:
        kind === 'corrected' || kind === 'undone'
          ? String(follows?.number)
          : '',
      snapshot: kept,
    };
    const digest = digestOf(row.snapshot);
    const actionId = await recordApproverAction(
      fyo,
      {
        action: SET_VAT_FILED,
        ...who,
        detail: {
          filed: signedPart({ ...row, digest }),
          ...(slips.length ? { slips } : {}),
          ...(Object.keys(answers).length ? { answers: toStore(answers) } : {}),
          ...(input.shown ? { shown: input.shown } : {}),
          ...(input.dueDayMoved ? { dueDayMoved: true } : {}),
        },
      },
      {
        id: await nextActionId(fyo),
        token: requireApproverToken(fyo),
        rulesVersion: null,
        rulesHash: null,
      }
    );
    await fyo.doc
      .getNewDoc(VAT_RETURN_FILING, {
        ...row,
        digest,
        approverId: who.approverId,
        reason: who.reason,
        actionId,
      })
      .sync();
    return {
      changed: true,
      period,
      kind,
      actionId,
      words: savedWords(input, actionId),
    };
  });
}

function checkAsked(asks: AskedLines, figures: FiledFigures) {
  if (asks['24a'] && figures['24a'] === undefined)
    throw refuse(
      'figures.24a',
      'The books have VAT paid at customs, so give [24a] as filed, 0 if there was none.'
    );
  for (const line of ['37', '38'] as const)
    if (asks[line] && figures[line] === undefined)
      throw refuse(
        `figures.${line}`,
        `Pacioli named ${String(
          asks[line]
        )} for [${line}] of this return, so give [${line}] as filed, 0 if there was none.`
      );
}

/** The figures were typed beside these: others now, and they are shown again. */
function checkShown(
  input: VatFiledInput,
  row: { figures: FiledFigures; snapshot: FiledSnapshot }
) {
  const own = pacioliNet(row) ?? ZERO;
  const v40 = above(own) - lineOr0(row, '40b');
  const v43 = above(-own) - lineOr0(row, '42');
  const { shown } = input;
  if (shown && u(shown['40']) === v40 && u(shown['43']) === v43) return;
  throw refuse(
    'shown',
    `Pacioli's own return has [40] ${money(v40)} and [43] ${money(
      v43
    )} beside these figures${
      shown ? ', others than the page showed' : ''
    }. Look at the difference, then save.`,
    'CONFLICT',
    { reason: 'SHOWN_CHANGED', own: { '40': money(v40), '43': money(v43) } }
  );
}

const savedWords = (
  { kind, period, filedOn }: VatFiledInput,
  actionId: string
) =>
  `${
    kind === 'undone'
      ? `Taken back: the record of the filed return for ${period}.`
      : kind === 'corrected'
      ? `Corrected: the record of the return for ${period}, filed on ${String(
          filedOn
        )}.`
      : `Recorded: the ${
          kind === 'supplementary' ? 'supplementary ' : ''
        }return for ${period}, filed on ${String(filedOn)}${
          kind === 'resent' ? ', in place of the one before' : ''
        }.`
  } Recorded as ${actionId}.`;
