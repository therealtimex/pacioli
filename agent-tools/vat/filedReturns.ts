/**
 * The VAT returns as the owner filed them (issue 403): which records count,
 * and what a return, the tax calendar and the page read of them.
 *
 * A record counts only as the owner saved it: its approver action verifies
 * with the approver's key, is the owner's own as a Human, and says the same
 * period, kind, figures and digest. And the rows count only as a whole: a
 * signed act whose row is gone, or in another place or period, is a row that
 * doesn't. What follows such a row is read from there on, so a period can be
 * saved again; until then it has no record.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import {
  FILED_LINES,
  FiledLine,
  FILING_KINDS,
  VatFilingKind,
  VAT_RETURN_FILING,
} from 'models/regionalModels/vn/VatReturnFiling';
import { approverToken, keyIdFor } from '../approvals';
import { above } from '../contractorTaxPaid';
import { parseUnits, Units, ZERO } from '../decimal';
import {
  ACTION_SIGNED_FIELDS,
  actionRowVerifies,
  APPROVER_ACTION,
} from '../selfApproval';
import { vatPeriod } from '../tools/taxPeriod';
import {
  ANSWER_VAT_FILED,
  answersIn,
  FiledAnswers,
  HeldPlace,
  isAnswerUnread,
  LaterAnswer,
  laterAnswerIn,
  Way,
  RATE_OF,
} from './filedAnswers';
import { AnswerAct, Review, reviewIn, reviewsOf } from './entryReviews';
import { importKinds } from './importVat';
import { BELOW } from './below33311';

export const SET_VAT_FILED = 'set_vat_filed';

/** Whole đồng by the form's line. One that isn't there wasn't given. */
export type FiledFigures = Partial<Record<FiledLine, string>>;

/** Pacioli's own return when a record was saved. */
export interface FiledSnapshot {
  v: 1;
  at: string;
  pacioli: string;
  /** The last ledger entry there was: a later one was posted after it. */
  ledgerUpTo: number;
  /** What that reading was given. */
  given: { carriedForwardIn?: string; takenOver?: string };
  contractors: unknown;
  /** Where [22] came from: the books, a record or what was given. */
  from22: string;
  /** From the books: the last ledger entry there was when it was read. */
  booksAt?: number;
  /** By line, and the contractors' part of [24] (filedLater.ts). */
  lines: Record<string, string>;
  /** What the return named then as in no filed return, by filed period. */
  named: {
    period: string;
    favour: string;
    against: string;
    /**
     * As much of these as it only asked about: a filed return can have had it
     * already (filedHigh.ts). Not in records of before that was asked.
     */
    favourHigh?: string;
    againstHigh?: string;
    /** What they were made of, by document. Not in records of before that. */
    items?: { of: string; way: Way; vat: string }[];
  }[];
  /** VAT on imports that it named as in no return, for [38]. */
  imports: string;
  /**
   * The same where it only asked whether a filed return has it: in [38], it
   * was for this.
   */
  importsAsked?: string;
  importsBackAsked?: string;
  /** Of `imports`, the same as `favourHigh`. */
  importsHigh?: string;
  /** Slips of declared imports that it named as left out, for [38]; by paper. */
  importsLeft?: { slip: string; vat: string; high?: string }[];
  /** The same, of slips that Pacioli couldn't tell the return of. */
  slipsAsked?: string;
  /**
   * The slips of its period, by paper: they were on it, or waited for this
   * record. Filed with their VAT in [24a], it had them; with just that, no
   * others, also when more papers for the period come later.
   */
  slips?: SlipAnswer[];
  /** The numbers of the declarations that [22] from the books left out. */
  declared?: string[];
  /** And what the filed returns had of it that is taken back, for [37]. */
  importsBack: string;
  /** What the owner's answers on cars put in its [37] (issue 381). */
  car37: string;
}

/** What is kept for a period before the form: there is nothing to compare. */
export type KeptAt = Pick<FiledSnapshot, 'v' | 'at' | 'pacioli' | 'ledgerUpTo'>;

export interface FiledRow {
  number: number;
  period: string;
  kind: VatFilingKind;
  filedOn: string;
  figures: FiledFigures;
  refersTo: number | null;
  /** Null for a period before the form of July 2026. */
  snapshot: FiledSnapshot | null;
  /** The last ledger entry there was when it was saved. */
  ledgerUpTo: number;
  /** All that was kept then, as it is stored: a correction keeps it. */
  kept: string;
  /**
   * The record it stands for: a corrected typing mistake is the one it
   * corrects, with other figures. Else its own number.
   */
  root: number;
  by: string;
  actionId: string;
  /**
   * What the owner says its [24a] has of customs slips, by paper; signed with
   * the act that saved it. One that isn't here wasn't answered.
   */
  slips?: SlipAnswer[];
  /** What the owner says its [37] and [38] were for, signed as well. */
  answers?: FiledAnswers;
}
export interface SlipAnswer {
  slip: string;
  vat: string;
}

export interface FiledReturn {
  period: string;
  from: string;
  to: string;
  /** The return that the next one's [22] goes by. */
  first: FiledRow;
  /** The last one filed for the period: what it owes. Often the same. */
  last: FiledRow;
  /** From the first to the last, in the order in which they were saved. */
  rows: FiledRow[];
  /** All that stand, also those before a return that was sent again. */
  standing: FiledRow[];
  /**
   * When its [22] was read: the record of then, and the last ledger entry.
   * Sent again it keeps that [22], and what was entered since isn't in it.
   */
  base: Pick<FiledRow, 'root' | 'ledgerUpTo'>;
  /**
   * Issue 427: [22] from the books of an older version, as a record showed it
   * that was taken back since.
   */
  was22?: Units;
  /**
   * Issue 470: of the entries that a recorded [37] or [38] names, those with
   * the VAT of an import and no other: Pacioli's own return can have that.
   */
  imports?: Set<string>;
  /** Issue 470: by journal entry of the period, the owner's last answer. */
  reviews?: Map<string, Review>;
}

/** Why a record is left out: changed since, or signed with an earlier key. */
export type LeftOutWhy = 'mismatch' | 'earlierKey';

export interface FiledReturns {
  /** By period, the oldest first. */
  all: FiledReturn[];
  leftOut: { period: string; why: LeftOutWhy }[];
  /** Left out of `all` as its return is worked out without it. */
  own?: FiledReturn;
  /** Which return has a document, as the owner said it last. */
  places?: HeldPlace[];
}

export const NONE_FILED: FiledReturns = { all: [], leftOut: [] };
type Raw = Record<string, unknown>;
const str = (v: unknown) => String(v ?? '');

export const digestOf = (snapshot: string) =>
  snapshot ? createHash('sha256').update(snapshot).digest('hex') : '';

/** One reading of a line for everybody: null where it wasn't given. */
export function filedLine(
  row: { figures: FiledFigures },
  line: FiledLine
): Units | null {
  const value = row.figures[line];
  return value === undefined ? null : parseUnits(value);
}
export const lineOr0 = (row: { figures: FiledFigures }, line: FiledLine) =>
  filedLine(row, line) ?? ZERO;

/** What the approver action's detail says of a row, in one order. */
export function signedPart(row: {
  period: string;
  kind: string;
  filedOn: string;
  figures: string;
  refersTo: string;
  digest: string;
}) {
  const { period, kind, filedOn, figures, refersTo, digest } = row;
  return { period, kind, filedOn, figures, refersTo, digest };
}

const partOf = (r: Raw) =>
  signedPart({
    period: str(r.period),
    kind: str(r.kind),
    filedOn: str(r.filedOn),
    figures: str(r.figures),
    refersTo: str(r.refersTo),
    digest: str(r.digest),
  });

function readRow(r: Raw): FiledRow | null {
  const figures: FiledFigures = {};
  let kept: (KeptAt & Partial<FiledSnapshot>) | null = null;
  try {
    vatPeriod(str(r.period));
    for (const [line, value] of Object.entries(
      JSON.parse(str(r.figures) || '{}') as Raw
    )) {
      if (!(FILED_LINES as readonly string[]).includes(line)) return null;
      if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null;
      figures[line as FiledLine] = value;
    }
    if (r.snapshot) kept = JSON.parse(str(r.snapshot)) as FiledSnapshot;
  } catch {
    return null;
  }
  // A kind or a snapshot of a newer Pacioli can't be read here.
  if (!(FILING_KINDS as readonly string[]).includes(str(r.kind))) return null;
  if (kept && kept.v !== 1) return null;
  return {
    number: Number(r.name),
    period: str(r.period),
    kind: r.kind as VatFilingKind,
    filedOn: str(r.filedOn),
    figures,
    refersTo: r.refersTo ? Number(r.refersTo) : null,
    snapshot: kept?.lines ? (kept as FiledSnapshot) : null,
    ledgerUpTo: kept?.ledgerUpTo ?? 0,
    kept: str(r.snapshot),
    root: Number(r.name),
    by: str(r.approverId),
    actionId: str(r.actionId),
  };
}

/**
 * The slips that a record knows as on its return: filed with their VAT at
 * least. What is more is of imports without papers, added by hand.
 */
export function slipsKnown({
  snapshot,
  figures,
}: Pick<FiledRow, 'snapshot' | 'figures'>) {
  const slips = snapshot?.slips ?? [];
  const all = slips.reduce((n, x) => n + (parseUnits(x.vat) ?? ZERO), ZERO);
  const claimed = parseUnits(figures['24a'] ?? 0) ?? ZERO;
  return all > ZERO && claimed >= all ? { slips, just: claimed === all } : null;
}

/**
 * Which records of one period count, from all of its rows in the order in
 * which they were saved:
 * - a return sent again by the due day replaces the one before;
 * - a supplementary one says what the period owes, but the next period's [22]
 *   stays [43] of the first (Decree 252/2026 Art. 12(6)(a); preview, VN-Q75);
 * - a corrected typing mistake replaces the figures of the record it names,
 *   and one taken back takes it away, so that what it replaced counts again.
 */
export function foldFilings(
  rows: FiledRow[]
): Pick<
  FiledReturn,
  'first' | 'last' | 'rows' | 'standing' | 'base' | 'was22'
> | null {
  const standing: { as: VatFilingKind; row: FiledRow }[] = [];
  let was22: Units | undefined;
  for (const row of rows) {
    if (row.kind !== 'corrected' && row.kind !== 'undone') {
      standing.push({ as: row.kind, row });
      continue;
    }
    const k = standing.findIndex((x) => x.row.number === row.refersTo);
    if (k < 0) continue;
    if (row.kind === 'undone') {
      const [{ row: gone }] = standing.splice(k, 1);
      const { booksAt, lines } = gone.snapshot ?? {};
      if (booksAt && lines && !(BELOW in lines))
        was22 = parseUnits(lines['22'] ?? 0) ?? ZERO;
    } else {
      const { as, row: was } = standing[k];
      standing[k] = { as, row: { ...row, root: was.root } };
    }
  }
  let first: FiledRow | null = null;
  let last: FiledRow | null = null;
  let counted: FiledRow[] = [];
  for (const { as, row } of standing) {
    if (as !== 'supplementary') {
      first = row;
      counted = [];
    }
    counted.push(row);
    last = row;
  }
  if (!first || !last) return null;
  const { booksAt } = first.snapshot ?? {};
  const read =
    standing.find(
      (x) => x.as !== 'supplementary' && x.row.snapshot?.booksAt === booksAt
    )?.row ?? first;
  return {
    first,
    last,
    rows: counted,
    standing: standing.map((x) => x.row),
    base: { root: read.root, ledgerUpTo: booksAt ?? read.ledgerUpTo },
    ...(was22 === undefined ? {} : { was22 }),
  };
}

interface Checked {
  period: string;
  row: FiledRow | null;
  why: LeftOutWhy | null;
  /** The number of the act that saved it; 0: not known. */
  act: number;
  /** A part of its [37] or [38] can't be read here. */
  isUnread?: boolean;
}

/** The number of an approver action: a later act has a higher one. */
const actNumber = (id: string) => Number(/^APA-(\d+)$/.exec(id)?.[1] ?? 0);

/** All rows, each with why it doesn't count, if it doesn't. */
async function checkedRows(fyo: Fyo): Promise<Checked[]> {
  const rows = (await fyo.db.getAllRaw(VAT_RETURN_FILING, {
    fields: [
      'name',
      'period',
      'kind',
      'filedOn',
      'figures',
      'refersTo',
      'snapshot',
      'digest',
      'approverId',
      'actionId',
    ],
  })) as Raw[];
  const actions = new Map(
    (
      (await fyo.db.getAllRaw(APPROVER_ACTION, {
        fields: ACTION_SIGNED_FIELDS,
        filters: { action: SET_VAT_FILED },
      })) as Raw[]
    ).map((a) => [str(a.name), a])
  );
  // By the number it got, never by the computer's clock.
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  const token = approverToken();
  /** What an action signs, if it verifies. */
  const signedBy = (action: Raw): Raw | null => {
    if (!token || !actionRowVerifies(token, action)) return null;
    try {
      const { filed } = JSON.parse(str(action.detail)) as { filed?: Raw };
      return filed ?? {};
    } catch {
      return {};
    }
  };
  const saidIn = (action: Raw): Pick<FiledRow, 'slips' | 'answers'> => {
    const detail = JSON.parse(str(action.detail)) as { slips?: SlipAnswer[] };
    const answers = answersIn(detail);
    return {
      ...(detail.slips?.length ? { slips: detail.slips } : {}),
      ...(answers ? { answers } : {}),
    };
  };
  /** By period, the last act that has its row. */
  const lastAct = new Map<string, number>();
  const checked = rows.map((r): Checked => {
    const id = str(r.actionId);
    const action = actions.get(id);
    const period = str(r.period);
    const act = actNumber(id);
    const why = ((): LeftOutWhy | null => {
      if (!action) return 'mismatch';
      const filed = signedBy(action);
      if (!filed)
        return token && action.keyId === keyIdFor(token)
          ? 'mismatch'
          : 'earlierKey';
      if (
        action.approverKind !== 'human' ||
        action.approverId !== r.approverId ||
        JSON.stringify(filed) !== JSON.stringify(partOf(r)) ||
        digestOf(str(r.snapshot)) !== str(r.digest)
      )
        return 'mismatch';
      // Its own: one action saves one row.
      actions.delete(id);
      if (act <= (lastAct.get(period) ?? 0)) return 'mismatch';
      lastAct.set(period, act);
      return null;
    })();
    const row = readRow(r);
    if (row && action && !why) Object.assign(row, saidIn(action));
    const isUnread =
      !!action && !why && isAnswerUnread(JSON.parse(str(action.detail)));
    return { period, row, why: row ? why : 'mismatch', act, isUnread };
  });
  // An act of the owner that no row has: it stood before the next one's.
  for (const [id, action] of actions) {
    const filed = signedBy(action);
    if (!filed?.period) continue;
    const act = actNumber(id);
    const period = str(filed.period);
    const next = checked.findIndex(
      (x) => !x.why && x.period === period && x.act > act
    );
    checked.splice(next < 0 ? checked.length : next, 0, {
      period,
      row: null,
      why: 'mismatch',
      act,
    });
  }
  return checked;
}

type LaterAct = AnswerAct & { answer: LaterAnswer | null };
/** The owner's later answers, in the order they were given. */
async function laterActs(fyo: Fyo): Promise<LaterAct[]> {
  const token = approverToken();
  if (!token) return [];
  const acts = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: [...ACTION_SIGNED_FIELDS, 'created'],
    filters: { action: ANSWER_VAT_FILED },
  })) as Raw[];
  return acts
    .map((a): LaterAct => {
      const act = actNumber(str(a.name));
      const unread = { act, answer: null, isUnread: true };
      if (a.approverKind !== 'human' || !actionRowVerifies(token, a))
        return unread;
      let detail: unknown;
      try {
        detail = JSON.parse(str(a.detail));
      } catch {
        return unread;
      }
      const answer = laterAnswerIn(detail);
      const review = reviewIn(detail);
      if (!answer || review === null) return { ...unread, answer };
      const { answered } = detail as { answered: unknown };
      return {
        ...{ act, answer, isUnread: isAnswerUnread(answered) },
        ...(review
          ? {
              review: {
                key: review.key,
                is: {
                  ...{ actionId: str(a.name), part: review.part },
                  ...{ by: str(a.approverId), reason: str(a.reason) },
                  at: isoOf(a.created),
                },
              },
            }
          : {}),
      };
    })
    .sort((a, b) => a.act - b.act);
}
const isoOf = (v: unknown) => {
  const at = v ? new Date(v as string) : null;
  return at && !Number.isNaN(+at) ? at.toISOString() : null;
};

/** The last word on each document, while the record it goes by stands. */
function placesOf(later: LaterAnswer[], all: FiledReturn[]): HeldPlace[] {
  const last = new Map<string, HeldPlace>();
  for (const x of later.flatMap(({ places }) => places))
    last.set(JSON.stringify([x.of, x.way, !!x.beside]), x);
  return [...last.values()].filter(
    ({ at, root, period, in: by }) =>
      at !== 'open' &&
      !all.some((x) => x.period === by) &&
      (root === undefined ||
        all.some(
          (x) => x.period === period && x.standing.some((r) => r.root === root)
        ))
  );
}

/** The returns by these rows, with what was said of them later. */
function foldAll(checked: Checked[], later: LaterAnswer[]) {
  // Of its own: the same rows are read as of another moment too.
  const rows = checked.map((x) => ({ ...x, row: x.row && { ...x.row } }));
  // Answered later: as if it had been said with the record.
  for (const { record, period, answers } of later) {
    const row = rows.find(
      (x) => !x.why && x.row?.number === record && x.period === period
    )?.row;
    if (row && answers) row.answers = { ...row.answers, ...answers };
  }
  const byPeriod = new Map<string, FiledRow[]>();
  const bad = new Map<string, LeftOutWhy>();
  for (const { period, row, why } of rows) {
    if (why || !row) {
      byPeriod.set(period, []);
      bad.set(period, why ?? 'mismatch');
      continue;
    }
    const its = byPeriod.get(period) ?? [];
    // After one that doesn't count, only a return recorded anew does.
    if (its.length || !bad.has(period) || row.kind === 'first')
      byPeriod.set(period, [...its, row]);
  }
  const all: FiledReturn[] = [];
  for (const [period, its] of byPeriod) {
    const counts = foldFilings(its);
    if (!counts) continue;
    bad.delete(period);
    const { fromDate: from, toDate: to } = vatPeriod(period);
    all.push({ period, from, to, ...counts });
  }
  all.sort((a, b) => a.from.localeCompare(b.from));
  return { all, bad };
}

/** The records that count. None: every figure is as without them. */
export async function filedReturns(fyo: Fyo): Promise<FiledReturns> {
  if (!fyo.schemaMap[VAT_RETURN_FILING]) return NONE_FILED;
  const rows = await checkedRows(fyo);
  if (!rows.length) return NONE_FILED;
  const acts = await laterActs(fyo);
  const later = acts.flatMap((x) => x.answer ?? []);
  const { all, bad } = foldAll(rows, later);
  const reviews = reviewsOf(
    rows.map((x) => ({ ...x, isUnread: !!(x.why || !x.row || x.isUnread) })),
    acts,
    (act) =>
      foldAll(
        rows.filter((x) => x.act <= act),
        acts.flatMap((x) => (x.act <= act && x.answer) || [])
      ).all
  );
  for (const x of reviews.size ? all : [])
    x.reviews = new Map(
      [...reviews].flatMap(([key, review]) => {
        const [period, of] = JSON.parse(key) as [string, string];
        return period === x.period ? [[of, review] as const] : [];
      })
    );
  const imports = await importsNamed(fyo, all);
  if (imports.size) for (const x of all) x.imports = imports;
  const places = placesOf(later, all);
  return {
    all,
    ...(places.length ? { places } : {}),
    leftOut: [...bad]
      .map(([period, why]) => ({ period, why }))
      .sort((a, b) => a.period.localeCompare(b.period)),
  };
}

const ENTRY_OF = `${RATE_OF}JournalEntry/`;
async function importsNamed(fyo: Fyo, all: FiledReturn[]) {
  const names = all
    .flatMap((x) => x.standing)
    .flatMap((x) => Object.values(x.answers ?? {}).flatMap((y) => y ?? []))
    .filter((x) => x.of.startsWith(ENTRY_OF))
    .map((x) => x.of.slice(ENTRY_OF.length));
  const kinds = await importKinds(fyo, [...new Set(names)]);
  return new Set([...kinds].filter(([, x]) => x === 'alone').map(([x]) => x));
}

/** All of a period that ended by that day, also when it was filed later. */
export const filedFor = ({ all }: FiledReturns, day: string): FiledReturn[] =>
  all.filter((x) => x.to <= day || x.first.filedOn <= day);

/**
 * What a filed return comes to, below zero for a credit: before what [40b]
 * and [42] take off, so that it can be set beside Pacioli's.
 */
export const filedNet = (row: FiledRow): Units =>
  lineOr0(row, '40') +
  lineOr0(row, '40b') -
  lineOr0(row, '42') -
  lineOr0(row, '43');

/** Pacioli's own, with what the owner typed that the books don't have. */
export function pacioliNet(
  row: Pick<FiledRow, 'figures' | 'snapshot'>
): Units | null {
  if (!row.snapshot) return null;
  const of = (line: string) => parseUnits(row.snapshot?.lines[line]) ?? ZERO;
  return (
    of('36') - of('22') - of('39a') + lineOr0(row, '37') - lineOr0(row, '38')
  );
}

/** What the period owes by its last filed return, below zero its credit. */
export const filedAmount = ({ first, last }: FiledReturn): Units => {
  const v40 = lineOr0(last, '40');
  return v40 > ZERO ? v40 : -lineOr0(first, '43');
};

/** All records, the one of the return that is made again too. */
export const recordsOf = ({ all, own }: FiledReturns): FiledReturn[] => [
  ...all,
  ...(own ? [own] : []),
];

/** A record for the agent and the page. */
export const filedSaid = ({ first, last }: FiledReturn) => ({
  record: last.number,
  filedOn: last.filedOn,
  figures: last.figures,
  by: last.by,
  actionId: last.actionId,
  ...(last !== first
    ? {
        first: {
          record: first.number,
          filedOn: first.filedOn,
          figures: first.figures,
        },
      }
    : {}),
});

export interface FiledDifference {
  /** Pacioli's [40] and [43] with the [37], [38], [40b] and [42] as filed. */
  v40: Units;
  v43: Units;
  /** The filed tax less Pacioli's: below zero, less was filed. */
  net: Units;
  /** Of it, what VAT at customs in the filed [24a] explains. */
  imports: Units;
  /** Pacioli's own [24a]: declared imports with their slip. */
  own24a: Units;
  /** What is left: a typing mistake, or something Pacioli doesn't know. */
  rest: Units;
}

/** A filed return beside Pacioli's own of that day; null: they agree. */
export function filedDifference(row: FiledRow): FiledDifference | null {
  const x = filedBeside(row);
  return x && x.net !== ZERO ? x : null;
}

/** The same, also where [24a] and all else differ by as much, against. */
export function filedBeside(row: FiledRow): FiledDifference | null {
  const own = pacioliNet(row);
  if (own === null) return null;
  const net = filedNet(row) - own;
  // Pacioli's own has the declared ones, once their slips are on it.
  const own24a = parseUnits(row.snapshot?.lines['24a'] ?? 0) ?? ZERO;
  const imports = own24a - lineOr0(row, '24a');
  // Beyond [24a] nothing of the difference is VAT at customs.
  return {
    v40: above(own) - lineOr0(row, '40b'),
    v43: above(-own) - lineOr0(row, '42'),
    net,
    imports,
    own24a,
    rest: net - imports,
  };
}
