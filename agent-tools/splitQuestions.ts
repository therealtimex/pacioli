/**
 * Pacioli (issue 265, task co1 round 2 step 5): what the owner still has to
 * say before a cooperative's year can be split, and what they have said, for
 * the Income distribution page. Read only, and no rule of its own:
 * - the questions are the calculation's own list of what it doesn't know
 *   (`SplitNotKnownError`), grouped for the page;
 * - the purposes a line may have come from the checks the save runs;
 * - an answer's keys are the ones that take it back.
 *
 * A year that has a distribution, drafted, posted or named, is not asked.
 */
import type { Fyo } from 'fyo';
import {
  agreementsInForce,
  Agreement,
  COOPERATIVE_AGREEMENT,
  yearOfNothing,
} from 'models/cooperative/agreements';
import { memberRows } from 'models/cooperative/cooperative';
import {
  IncomeDistribution,
  SplitNotKnownError,
  unitDecimals,
  unitsToString,
} from 'models/cooperative/distribution';
import {
  COOPERATIVE_MARK,
  hasLinePurposes,
  marksInForce,
} from 'models/cooperative/linePurposes';
import {
  readStatementValue,
  VALUE_KINDS,
  ValueKind,
} from 'models/cooperative/statementValues';
import { PendingAmount } from 'models/cooperative/yearSides';
import { COOP_YEAR_STATEMENT } from 'models/cooperative/yearStatements';
import { fiscalYearOf } from 'models/fiscalYear';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { YearReach } from './coopYearsReached';
import {
  listSidesOffered,
  MarkReads,
  OfferedPurpose,
  purposesOffered,
} from './cooperativeSplit';
import type {
  MemberAgreementLine,
  SplitAnswerView,
  SplitInterestView,
  SplitQuestionLineView,
  SplitQuestionsView,
} from './viewTypes';

type Year = { fiscalYear: string; fromDate: string; toDate: string };
type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? '');
const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** The pending amounts that aren't one document's. */
const TOTALS: readonly PendingAmount['why'][] = [
  'basis',
  'basis-moved',
  'tax',
  'tax-moved',
  'interest',
];

class Documents {
  private readonly types = new Map<string, Promise<Map<string, Row>>>();
  constructor(private readonly fyo: Fyo) {}

  private read(type: string) {
    let found = this.types.get(type);
    if (!found) {
      const returns = !!this.fyo.getField(type, 'returnAgainst');
      found = this.fyo.db
        .getAllRaw(type, {
          fields: ['name', 'date', ...(returns ? ['returnAgainst'] : [])],
        })
        .then((rows) => new Map((rows as Row[]).map((r) => [text(r.name), r])));
      this.types.set(type, found);
    }
    return found;
  }

  async date(type: string, name: string): Promise<string> {
    return day((await this.read(type)).get(name)?.date);
  }

  /** The document an answer is about: a return counts as its original does. */
  async original(type: string, name: string): Promise<string> {
    return text((await this.read(type)).get(name)?.returnAgainst) || name;
  }

  /** The documents that are dated in the year, or have a return that is. */
  async countIn(year: Year, type: string): Promise<Set<string>> {
    const out = new Set<string>();
    for (const r of (await this.read(type)).values()) {
      const date = day(r.date);
      if (year.fromDate <= date && date <= year.toDate)
        out.add(text(r.name)).add(text(r.returnAgainst));
    }
    return out;
  }
}

/** The members with business, but no agreement recorded, and that business. */
async function agreementsAsked(
  fyo: Fyo,
  year: Year,
  waits: readonly PendingAmount[],
  documents: Documents,
  money: (n: bigint) => string
): Promise<SplitQuestionsView['agreements']> {
  const isShipment = (p: PendingAmount) =>
    p.documentType === (ModelNameEnum.Shipment as string);
  // The day can be in another year: goods shipped in December are invoiced in
  // January, a return takes back last year's sale. "Nothing in writing" is
  // said for a year, so each year is asked by itself.
  const yearOf = async (date: string) =>
    !date || (year.fromDate <= date && date <= year.toDate)
      ? year.fiscalYear
      : (await fiscalYearOf(fyo, date)).start.slice(0, 4);
  const asked = new Map<
    string,
    { party: string; fiscalYear: string; waits: PendingAmount[] }
  >();
  for (const p of waits) {
    const { party } = p;
    const fiscalYear = await yearOf(p.agreedOn ?? '');
    const k = `${fiscalYear}\n${party}`;
    const one = asked.get(k) ?? { party, fiscalYear, waits: [] };
    one.waits.push(p);
    asked.set(k, one);
  }
  const out: SplitQuestionsView['agreements'] = [];
  for (const { party, fiscalYear, waits: theirs } of asked.values()) {
    const invoiceOf = async (p: PendingAmount) =>
      p.invoice ?? (await documents.original(p.documentType, p.document));
    const billed = new Set<string>();
    for (const p of theirs) if (!isShipment(p)) billed.add(await invoiceOf(p));
    const rows = new Map<
      string,
      { p: PendingAmount; invoice: string; amount: bigint }
    >();
    for (const p of theirs) {
      const invoice = await invoiceOf(p);
      // The cost of a sale's goods waits with it, and is no business of its
      // own; but it is all there is when the sale is in another year.
      if (isShipment(p) && billed.has(invoice)) continue;
      const k = `${p.documentType}\n${p.document}\n${invoice}`;
      const amount = (rows.get(k)?.amount ?? 0n) + p.amount;
      rows.set(k, { p, invoice, amount });
    }
    const shown = [];
    for (const { p, invoice, amount } of rows.values()) {
      const { documentType, document } = p;
      const schemaName = isShipment(p)
        ? ModelNameEnum.SalesInvoice
        : documentType;
      shown.push({
        schemaName: documentType,
        name: document,
        date: await documents.date(documentType, document),
        // A bill lowers income, and is business all the same.
        amount:
          documentType === (ModelNameEnum.PurchaseInvoice as string)
            ? -amount
            : amount,
        ...(invoice === document
          ? {}
          : { by: { schemaName, name: invoice, date: p.agreedOn ?? '' } }),
      });
    }
    shown.sort(
      (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
    );
    const days = theirs.map((p) => p.agreedOn ?? '').sort();
    out.push({
      party,
      fiscalYear,
      amount: money(shown.reduce((s, r) => s + r.amount, 0n)),
      first: days[0],
      last: days[days.length - 1],
      documents: shown.map((r) => ({ ...r, amount: money(r.amount) })),
    });
  }
  return out.sort(
    (a, b) =>
      a.party.localeCompare(b.party) || a.fiscalYear.localeCompare(b.fiscalYear)
  );
}

/** One amount to give a side, by the line or lines that are marked for it. */
async function linesAsked(
  reads: MarkReads,
  pending: readonly PendingAmount[],
  documents: Documents,
  sidesOf: (account: string) => Promise<string[]>,
  money: (n: bigint) => string
): Promise<SplitQuestionLineView[]> {
  const out: SplitQuestionLineView[] = [];
  for (const p of pending) {
    const { documentType, account } = p;
    const document = await documents.original(documentType, p.document);
    const own = hasLinePurposes(documentType)
      ? await reads.lines(documentType, document)
      : [];
    const named =
      document === p.document ? own.filter((l) => l.line === p.line) : [];
    const onAccount = own.filter((l) => l.account === account);
    const lines = named.length ? named : onAccount.length ? onAccount : own;
    const targets: { line: string; purposes: OfferedPurpose[] }[] = [];
    for (const { line } of lines) {
      const purposes = await purposesOffered(reads, {
        documentType,
        document,
        line,
      });
      if (purposes.length) targets.push({ line, purposes });
    }
    // One choice for all of an amount's lines: what each of them may be.
    const purposes = (targets[0]?.purposes ?? []).filter((x) =>
      targets.every((l) =>
        l.purposes.some(
          (y) => y.purpose === x.purpose && y.names.join() === x.names.join()
        )
      )
    );
    out.push({
      why: p.why,
      documentType,
      document,
      ...(document === p.document ? {} : { returned: p.document }),
      date: await documents.date(documentType, p.document),
      account,
      amount: money(p.amount),
      party:
        p.party ||
        (own.length
          ? text((await reads.posted(documentType, document))?.party)
          : ''),
      lines: targets.map((l) => l.line),
      purposes,
      accountSides: targets.length ? [] : await sidesOf(account),
    });
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.document.localeCompare(b.document) ||
      a.account.localeCompare(b.account)
  );
}

/** What is still asked, of a year whose split isn't known. */
export async function splitQuestions(
  fyo: Fyo,
  year: Year,
  e: SplitNotKnownError
): Promise<SplitQuestionsView> {
  const documents = new Documents(fyo);
  const reads = new MarkReads(fyo);
  const sides = new Map<string, Promise<string[]>>();
  const sidesOf = (account: string) => {
    const kept = sides.get(account) ?? listSidesOffered(reads, year, account);
    sides.set(account, kept);
    return kept;
  };
  const money = (n: bigint) => unitsToString(n, e.decimals);
  const y = e.year;
  const of = (...whys: PendingAmount['why'][]) =>
    y.pending.find((p) => whys.includes(p.why));
  // Never the same document twice: sales wait in the split, and use waits for
  // bills, or for the sales of a year that can't be separated.
  const agreements = await agreementsAsked(
    fyo,
    year,
    [...y.pending.filter((p) => p.why === 'agreement'), ...e.useWaits],
    documents,
    money
  );
  const interest = of('interest');
  const lines = await linesAsked(
    reads,
    [
      ...y.pending.filter(
        (p) => p.why !== 'agreement' && !TOTALS.includes(p.why)
      ),
      ...(interest ? y.interest : []),
    ],
    documents,
    sidesOf,
    money
  );
  const basis = of('basis', 'basis-moved');
  const tax = of('tax', 'tax-moved');
  const shareable: string[] = [];
  for (const account of new Set(lines.map((l) => l.account)))
    if ((await sidesOf(account)).includes('shared')) shareable.push(account);
  return {
    open: [
      ...(agreements.length ? (['agreements'] as const) : []),
      ...(lines.length ? (['lines'] as const) : []),
      ...(basis ? (['management'] as const) : []),
      ...(tax ? (['tax'] as const) : []),
    ],
    agreements,
    lines,
    management: basis
      ? {
          amount: money(-basis.amount),
          revenue: money(y.revenue),
          moved: basis.why === 'basis-moved',
        }
      : null,
    tax: tax
      ? { amount: money(-tax.amount), moved: tax.why === 'tax-moved' }
      : null,
    shareable: shareable.sort((a, b) => a.localeCompare(b)),
    members: [
      ...new Set(
        (await memberRows(fyo))
          .filter((r) => r.memberKind === 'official')
          .map((r) => r.party)
      ),
    ].sort((a, b) => a.localeCompare(b)),
  };
}

/** Whether the year has interest nobody has said is the fund's or not. */
export async function splitInterest(
  fyo: Fyo,
  fiscalYear: string,
  known: Pick<IncomeDistribution, 'interest' | 'fundHasInterest'> | null
): Promise<SplitInterestView | null> {
  if (!known?.interest.length || known.fundHasInterest) return null;
  const [said] = await statements(fyo, fiscalYear, 'fund-interest');
  if (said && readStatementValue('fund-interest', said.value)) return null;
  const all = known.interest.reduce((s, p) => s + p.amount, 0n);
  return { amount: unitsToString(all, unitDecimals(fyo)) };
}

/** The members' written agreements, and years with nothing in writing. */
export async function memberAgreementsView(
  fyo: Fyo
): Promise<MemberAgreementLine[]> {
  if (!fyo.schemaMap[COOPERATIVE_AGREEMENT]) return [];
  const { written, nothing } = await agreementsInForce(fyo);
  return [...written, ...nothing]
    .sort((a, b) => a.began.localeCompare(b.began))
    .map((a) => ({
      party: a.party,
      began: a.began,
      ended: a.ended || null,
      nothingIn: nothing.includes(a) ? yearOfNothing(a) : null,
    }));
}

/** Rows of a kind in force, the newest first. */
async function statements(fyo: Fyo, fiscalYear: string, kind: ValueKind) {
  if (!fyo.schemaMap[COOP_YEAR_STATEMENT]) return [];
  const rows = (await fyo.db.getAllRaw(COOP_YEAR_STATEMENT, {
    fields: ['name', 'value', 'approverId', 'reason', 'created'],
    filters: { fiscalYear, kind, withdrawn: false },
  })) as Row[];
  return rows.sort((a, b) => Number(b.name) - Number(a.name));
}

/** When each row of a table was recorded, by its name. */
async function recordedAt(fyo: Fyo, table: string) {
  const rows = (await fyo.db.getAllRaw(table, {
    fields: ['name', 'created'],
  })) as Row[];
  return new Map(rows.map((r) => [text(r.name), when(r.created)]));
}

const when = (v: unknown) => {
  const at = new Date(text(v));
  return Number.isNaN(at.getTime()) ? '' : at.toISOString();
};

/**
 * What the owner has said that counts in the year: its own statements, the
 * marks on its documents, and the agreements that hold in it.
 * `moved`: the kinds the books have moved away from since.
 */
export async function splitAnswers(
  fyo: Fyo,
  year: Year,
  moved: readonly ValueKind[] = []
): Promise<SplitAnswerView[]> {
  const { fiscalYear, fromDate, toDate } = year;
  const out: SplitAnswerView[] = [];
  const reach = new YearReach(fyo, true);
  for (const kind of VALUE_KINDS) {
    const [row] = await statements(fyo, fiscalYear, kind);
    if (!row) continue;
    out.push({
      what: 'statement',
      kind,
      // null: Pacioli can't read it, so it doesn't count.
      value: readStatementValue(kind, row.value) as Row | null,
      moved: moved.includes(kind),
      by: text(row.approverId),
      at: when(row.created),
      reason: text(row.reason),
      takeBack: { withdrawCooperativeYear: { fiscalYear, kind } },
    });
  }
  if (fyo.schemaMap[COOPERATIVE_AGREEMENT]) {
    const at = await recordedAt(fyo, COOPERATIVE_AGREEMENT);
    const now = await agreementsInForce(fyo);
    const add = async (a: Agreement, none: boolean) => {
      if (a.began > toDate || (a.ended && a.ended < fromDate)) return;
      const without = {
        written: now.written.filter((x) => x !== a),
        nothing: now.nothing.filter((x) => x !== a),
      };
      out.push({
        what: 'agreement',
        party: a.party,
        began: a.began,
        ended: a.ended || null,
        nothingIn: none ? yearOfNothing(a) : null,
        by: a.approverId,
        at: at.get(a.row) ?? '',
        reason: a.reason,
        reaches: await reach.agreement(a.party, now, without),
        takeBack: { withdrawMemberAgreement: { change: a.change } },
      });
    };
    for (const a of now.written) await add(a, false);
    for (const a of now.nothing) await add(a, true);
  }
  if (fyo.schemaMap[COOPERATIVE_MARK]) {
    const at = await recordedAt(fyo, COOPERATIVE_MARK);
    const documents = new Documents(fyo);
    const inYear = new Map<string, Set<string>>();
    for (const m of await marksInForce(fyo)) {
      const { documentType, document, line } = m;
      const counted =
        inYear.get(documentType) ??
        (await documents.countIn(year, documentType));
      inYear.set(documentType, counted);
      if (!counted.has(document)) continue;
      out.push({
        what: 'mark',
        documentType,
        document,
        date: await documents.date(documentType, document),
        account: m.account,
        amount: m.amount,
        purpose: m.purpose,
        member: m.member,
        ofHousehold: m.ofHousehold,
        by: m.approverId,
        at: at.get(m.row) ?? '',
        reason: m.reason,
        reaches: await reach.documents([m]),
        takeBack: {
          withdrawCooperativePurpose: { documentType, document, line },
        },
      });
    }
  }
  return out;
}
