/**
 * Pacioli (issue 265, task co1 round 2 step 4): what the owner says so a
 * cooperative's year can be split by the decree:
 * - what a posted line was for (`cooperativePurposes`);
 * - a member's written agreement, by its days (`memberAgreement`);
 * - for a year (`cooperativeYear`): the parts of income tax, the basis for
 *   management costs, the list of costs and entries by side, that it can't
 *   be separated, or whether interest is the indivisible fund's.
 *
 * Saved with POST /api/approvals/settings, a Human only (the route refuses
 * a Delegate first). Each is one approver action and its rows, in one
 * transaction. The newest counts; an older one is withdrawn, never
 * rewritten. None of them posts anything or changes a document.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import {
  Agreements,
  agreementsInForce,
  COOPERATIVE_AGREEMENT,
  overlapping,
  yearOfNothing,
} from 'models/cooperative/agreements';
import {
  COOPERATIVE,
  isOfficialOn,
  memberRows,
} from 'models/cooperative/cooperative';
import {
  distributionYear,
  unitDecimals,
  unitsToString,
} from 'models/cooperative/distribution';
import {
  entryIncome,
  entryParties,
  mayName,
  otherSide,
} from 'models/cooperative/entryIncome';
import {
  COOPERATIVE_MARK,
  CooperativePurpose,
  hasLinePurposes,
  isPurpose,
  marksInForce,
  PostedLine,
  postedLines,
  PURPOSES,
  sideOfPurpose,
  STOCK_DOCUMENTS,
} from 'models/cooperative/linePurposes';
import { ShipmentSales } from 'models/cooperative/shipmentSales';
import {
  CostListItem,
  readStatementValue,
  StatementValues,
  ValueKind,
  writeStatementValue,
} from 'models/cooperative/statementValues';
import { yearSides } from 'models/cooperative/yearSides';
import { COOP_YEAR_STATEMENT } from 'models/cooperative/yearStatements';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import {
  decidedElsewhere,
  maySharePurpose,
} from 'models/regionalModels/vn/cooperativeSides';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import type { Who } from './cooperative';
import {
  YearDistribution,
  yearClosedWords,
  yearDistributions,
  yearsAgreementReaches,
  yearsMarksReach,
  yearsReachedWords,
} from './coopYearsReached';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was saved.';
type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? '');
const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

export interface CooperativeSplitResult {
  changed: boolean;
  actionId: string | null;
  words: string;
  /** The years with a distribution that it reaches; absent: none. */
  reaches?: YearDistribution[];
}

/** A recorded answer, with the years it reaches named. */
const recorded = (
  actionId: string,
  words: string,
  reaches: YearDistribution[]
): CooperativeSplitResult => ({
  changed: true,
  actionId,
  words: `${words}${yearsReachedWords(reaches)}`,
  ...(reaches.length ? { reaches } : {}),
});

const refuse = (
  field: string,
  reason: string,
  message: string,
  more: Record<string, unknown> = {}
) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', `${message} ${NOTHING}`, {
    field,
    reason,
    ...more,
  });

const unchanged = (words: string): CooperativeSplitResult => ({
  changed: false,
  actionId: null,
  words: `Nothing changed: ${words}`,
});

/** Withdraws rows in the caller's transaction; the rows stay. */
async function withdrawRows(
  fyo: Fyo,
  schemaName: string,
  names: readonly string[],
  who: Who,
  actionId: string
) {
  for (const name of names)
    await fyo.db.update(schemaName, {
      name,
      withdrawn: true,
      withdrawnAt: new Date(),
      withdrawnBy: who.approverId,
      withdrawnReason: who.reason,
      withdrawActionId: actionId,
    });
}

const action = (
  fyo: Fyo,
  name: string,
  who: Who,
  detail: Record<string, unknown>
) =>
  recordApproverAction(fyo, {
    action: name,
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail,
  });

/* ------------------------------------------------------------------ */
/* What a posted line was for                                           */
/* ------------------------------------------------------------------ */

export interface PurposeInput {
  documentType: string;
  document: string;
  /** The line's row name. */
  line: string;
  purpose: string;
  /** A sale to, or an entry's income from, a member's household: that member. */
  household?: string;
  /** Income in a journal entry: the member it is from. */
  member?: string;
}

interface CheckedMark {
  documentType: string;
  document: string;
  line: PostedLine;
  purpose: CooperativePurpose;
  member: string;
  ofHousehold: boolean;
}

/** Every account, by name. */
const accountRows = async (fyo: Fyo): Promise<ReadonlyMap<string, Row>> =>
  new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: [
          'name',
          'rootType',
          'accountNumber',
          'parentAccount',
          'isGroup',
        ],
      })) as Row[]
    ).map((a) => [text(a.name), a])
  );

/** What the checks of marks read, each once; make one for each request. */
export class MarkReads {
  readonly shipments: ShipmentSales;
  private readonly kept = new Map<string, Promise<unknown>>();

  constructor(readonly fyo: Fyo) {
    this.shipments = new ShipmentSales(fyo);
  }

  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    const kept = (this.kept.get(key) as Promise<T> | undefined) ?? read();
    this.kept.set(key, kept);
    return kept;
  }

  members = () => this.once('members', () => memberRows(this.fyo));
  agreements = () => this.once('agreements', () => agreementsInForce(this.fyo));
  accounts = () => this.once('accounts', () => accountRows(this.fyo));

  /** A posted document that stands. */
  posted = (type: string, name: string): Promise<Row | undefined> =>
    this.once(`posted\n${type}\n${name}`, async () => {
      const invoice =
        type === (ModelNameEnum.SalesInvoice as string) ||
        type === (ModelNameEnum.PurchaseInvoice as string);
      const returns = !!this.fyo.getField(type, 'returnAgainst');
      const rows = (await this.fyo.db.getAllRaw(type, {
        fields: [
          'name',
          'date',
          ...(invoice ? ['party'] : []),
          ...(returns ? ['returnAgainst'] : []),
        ],
        filters: { name, submitted: true, cancelled: false },
      })) as Row[];
      return rows[0];
    });

  lines = (type: string, name: string) =>
    this.once(`lines\n${type}\n${name}`, () =>
      postedLines(this.fyo, type, name)
    );

  entry = (name: string) =>
    this.once(`entry\n${name}`, async () =>
      (await entryParties(this.fyo, name)).get(name)
    );
}

async function checkMark(
  reads: MarkReads,
  input: PurposeInput,
  at: string
): Promise<CheckedMark> {
  const { fyo } = reads;
  const { documentType, document, purpose } = input;
  if (!hasLinePurposes(documentType))
    throw fieldError(
      `${at}.documentType`,
      `a line is marked on an invoice, a journal entry or a stock document. ${NOTHING}`
    );
  if (!isPurpose(purpose))
    throw fieldError(
      `${at}.purpose`,
      `"${purpose}" isn't a purpose Pacioli knows. ${NOTHING}`
    );
  const doc = await reads.posted(documentType, document);
  if (!doc)
    throw refuse(
      `${at}.document`,
      'PURPOSE_NOT_POSTED',
      `${document} isn't a posted document that stands. On a draft, set the purpose on its line instead.`,
      { document }
    );
  if (doc.returnAgainst)
    throw refuse(
      `${at}.document`,
      'PURPOSE_ON_RETURN',
      `${document} is a return, and counts as what it returns does. Mark ${text(
        doc.returnAgainst
      )} instead.`,
      { document, original: text(doc.returnAgainst) }
    );
  const line = (await reads.lines(documentType, document)).find(
    (l) => l.line === input.line
  );
  if (!line)
    throw fieldError(
      `${at}.line`,
      `${document} has no line "${input.line}"${
        STOCK_DOCUMENTS.includes(documentType)
          ? ': on a stock document, give the income or expense account its goods are posted to'
          : ''
      }. ${NOTHING}`,
      'NOT_FOUND'
    );
  const root = await checkCounts(
    fyo,
    reads.shipments,
    documentType,
    document,
    line.account,
    at
  );
  const household = text(input.household).trim();
  const member = text(input.member).trim();
  const forMembers = sideOfPurpose(purpose) === 'members';
  if (
    forMembers &&
    root === 'Income' &&
    documentType === (ModelNameEnum.JournalEntry as string)
  )
    await checkMemberIncome(
      reads,
      doc,
      { purpose, lowersIncome: Number(line.amount) > 0 },
      { household, member },
      at
    );
  else if (member)
    throw fieldError(
      `${at}.member`,
      `only a journal entry's income for members names the member it is from. ${NOTHING}`
    );
  else if (
    forMembers &&
    documentType === (ModelNameEnum.SalesInvoice as string)
  )
    await checkMemberSale(reads, doc, purpose, household, at);
  else if (household)
    throw fieldError(
      `${at}.household`,
      `only a sale or an entry's income for members names a member's household. ${NOTHING}`
    );
  return {
    documentType,
    document,
    line,
    purpose,
    member: household || member,
    ofHousehold: !!household,
  };
}

/**
 * A mark that would change nothing is refused, not recorded. Gives what kind
 * of account the line is on.
 */
async function checkCounts(
  fyo: Fyo,
  shipments: ShipmentSales,
  documentType: string,
  document: string,
  account: string,
  at: string
): Promise<'Income' | 'Expense'> {
  const root = text(
    await fyo.getValue(ModelNameEnum.Account, account, 'rootType')
  );
  if (root !== 'Income' && root !== 'Expense')
    throw refuse(
      `${at}.line`,
      'PURPOSE_NOT_SPLIT',
      `That line of ${document} is on ${account}, which is no income or expense account, so it isn't split.`,
      { document, account }
    );
  if (
    documentType === (ModelNameEnum.Shipment as string) &&
    !(await shipments.hasUnbilledGoods(document))
  )
    throw refuse(
      `${at}.document`,
      'PURPOSE_FOLLOWS_SALE',
      `All the goods of ${document} are on an invoice, and their cost goes where that sale goes. Mark the invoice's line instead.`,
      { document }
    );
  return root;
}

/** Supplies to a member's household count as that member's (Circular 71). */
const OF_A_HOUSEHOLD: readonly CooperativePurpose[] = [
  'member-goods',
  'member-services',
];

/**
 * Official members only, but for a brokering fee, members' produce resold,
 * or a member's household, whose member is named.
 */
async function checkMemberSale(
  reads: MarkReads,
  doc: Row,
  purpose: CooperativePurpose,
  household: string,
  at: string
) {
  const rows = await reads.members();
  const party = text(doc.party);
  const on = day(doc.date);
  if (isOfficialOn(rows, party, on)) {
    if (household)
      throw fieldError(
        `${at}.household`,
        `${party} is an official member, so leave the household out. ${NOTHING}`
      );
    return;
  }
  if (household) {
    if (!OF_A_HOUSEHOLD.includes(purpose))
      throw fieldError(
        `${at}.household`,
        `only goods or services sold to a member's household name the member. ${NOTHING}`
      );
    if (isOfficialOn(rows, household, on)) return;
    throw refuse(
      `${at}.household`,
      'PURPOSE_NOT_MEMBER',
      `${household} wasn't an official member on ${on}.`,
      { party: household, date: on }
    );
  }
  // A fee somebody else pays, or members' produce resold: no member's use.
  if (!OF_A_HOUSEHOLD.includes(purpose) && purpose !== 'member-loan') return;
  throw refuse(
    `${at}.${purpose === 'member-loan' ? 'purpose' : 'household'}`,
    'PURPOSE_NOT_MEMBER',
    purpose === 'member-loan'
      ? `${party} wasn't an official member on ${on}, and internal loans are to official members only. Mark it With others.`
      : `${party} wasn't an official member on ${on}. Name the official member whose household this sale was for, or mark it With others.`,
    { party, date: on }
  );
}

/**
 * Income in a journal entry, by the invoice's rule (entryIncome.ts). A mark
 * that would leave it waiting is refused: the owner is there to name the
 * member. One waiting only for an agreement is recorded.
 */
async function checkMemberIncome(
  reads: MarkReads,
  doc: Row,
  line: { purpose: CooperativePurpose; lowersIncome: boolean },
  named: { household: string; member: string },
  at: string
) {
  const { household, member } = named;
  const { purpose, lowersIncome } = line;
  const document = text(doc.name);
  if (household && member)
    throw fieldError(
      `${at}.household`,
      `give the member, or the member whose household it was for, not both. ${NOTHING}`
    );
  if (household && !OF_A_HOUSEHOLD.includes(purpose))
    throw fieldError(
      `${at}.household`,
      `only goods or services for a member's household name it. Name the member the income is from instead. ${NOTHING}`
    );
  const entry = (await reads.entry(document)) ?? {
    date: day(doc.date),
    debit: [],
    credit: [],
  };
  const members = await reads.members();
  const found = entryIncome(
    { purpose, marked: true, member: household || member, lowersIncome },
    entry,
    { members, agreements: await reads.agreements(), checkMembers: true }
  );
  const field = `${at}.${household ? 'household' : 'member'}`;
  const parties = otherSide(entry, lowersIncome);
  const official = (party: string) => isOfficialOn(members, party, entry.date);
  const may =
    household || member
      ? mayName(
          parties,
          { member: household || member, ofHousehold: !!household },
          official
        )
      : 'yes';
  if (may === 'official' || (may === 'party' && official(parties[0])))
    throw refuse(
      field,
      'PURPOSE_NAMES_ANOTHER',
      `${document} is with ${parties[0]}, an official member, so this income is theirs. Name nobody.`,
      { document, party: parties[0] }
    );
  if (may === 'party')
    throw refuse(
      field,
      'PURPOSE_NOT_MEMBER',
      `${parties[0]} wasn't an official member on ${entry.date}. ${
        OF_A_HOUSEHOLD.includes(purpose)
          ? 'If this was for the household of an official member, name that member as such. Otherwise mark it With others.'
          : 'Mark it With others.'
      }`,
      { party: parties[0], date: entry.date }
    );
  if (found.left === 'notMember')
    throw refuse(
      field,
      'PURPOSE_NOT_MEMBER',
      `${found.parties[0]} wasn't an official member on ${entry.date}.${
        household || member
          ? ''
          : OF_A_HOUSEHOLD.includes(purpose)
          ? ' If this was for the household of an official member, name that member as such. Otherwise mark it With others.'
          : ' Mark it With others.'
      }`,
      { party: found.parties[0], date: entry.date }
    );
  if (found.side === 'nobody')
    throw refuse(
      field,
      'PURPOSE_NAMES_NOBODY',
      `${document} doesn't say which member this income is from. Name the member, or mark it With others.`,
      { document }
    );
  if (may === 'several' || found.side === 'several')
    throw refuse(
      field,
      'PURPOSE_SEVERAL_PARTIES',
      `${document} is with several parties (${parties.join(', ')}), ${
        may === 'several'
          ? 'so no one member can be named for all of it'
          : `and not all of them are official members with a written agreement on ${entry.date}`
      }. Have it cancelled and entered again, one entry for each, or mark it With others.`,
      { document, parties }
    );
}

export interface OfferedPurpose {
  purpose: CooperativePurpose;
  /** Who must be named with it: the member, or a household's; empty: nobody. */
  names: ('member' | 'household')[];
}

const taken = async (check: Promise<unknown>): Promise<boolean> => {
  try {
    await check;
    return true;
  } catch (e) {
    if (e instanceof AgentToolError) return false;
    throw e;
  }
};

/**
 * The purposes the save would take for a posted line, by its own checks, so
 * a page never offers one it refuses. Names are tried with any official
 * member of that day.
 */
export async function purposesOffered(
  reads: MarkReads,
  line: { documentType: string; document: string; line: string }
): Promise<OfferedPurpose[]> {
  if (!hasLinePurposes(line.documentType)) return [];
  const doc = await reads.posted(line.documentType, line.document);
  if (!doc) return [];
  const members = await reads.members();
  const someone = members.find((r) =>
    isOfficialOn(members, r.party, day(doc.date))
  )?.party;
  const out: OfferedPurpose[] = [];
  for (const purpose of PURPOSES) {
    const takes = (named: { member?: string; household?: string }) =>
      taken(checkMark(reads, { ...line, purpose, ...named }, 'line'));
    if (await takes({})) {
      out.push({ purpose, names: [] });
      continue;
    }
    const names: OfferedPurpose['names'] = [];
    if (someone)
      for (const name of ['member', 'household'] as const)
        if (await takes({ [name]: someone })) names.push(name);
    if (names.length) out.push({ purpose, names });
  }
  return out;
}

/** The sides the save would take for a whole account in the year's list. */
export async function listSidesOffered(
  reads: MarkReads,
  year: { fromDate: string; toDate: string },
  account: string
): Promise<string[]> {
  const accounts = await reads.accounts();
  const out: string[] = [];
  for (const side of [...PURPOSES, 'shared'])
    if (await taken(checkItems(reads.fyo, year, [{ account, side }], accounts)))
      out.push(side);
  return out;
}

/** Marks posted lines, all of them or none, as one approver action. */
export async function markCooperativePurposes(
  fyo: Fyo,
  input: { marks: PurposeInput[] } & Who
): Promise<CooperativeSplitResult> {
  const checked: CheckedMark[] = [];
  const reads = new MarkReads(fyo);
  const seen = new Set<string>();
  for (const [i, m] of input.marks.entries()) {
    const at = `cooperativePurposes[${i}]`;
    const mark = await checkMark(reads, m, at);
    const k = `${m.documentType}\n${m.document}\n${m.line}`;
    if (seen.has(k))
      throw fieldError(
        `${at}.line`,
        `the same line is marked twice. ${NOTHING}`
      );
    seen.add(k);
    checked.push(mark);
  }
  return withDbTransaction(fyo, async () => {
    const inForce = await marksInForce(fyo);
    const on = (m: CheckedMark) =>
      inForce.find(
        (f) =>
          f.documentType === m.documentType &&
          f.document === m.document &&
          f.line === m.line.line
      );
    const same = (m: CheckedMark) => {
      const f = on(m);
      return (
        !!f &&
        f.purpose === m.purpose &&
        f.member === m.member &&
        f.ofHousehold === m.ofHousehold &&
        f.account === m.line.account &&
        f.amount === m.line.amount &&
        f.item === m.line.item
      );
    };
    const next = checked.filter((m) => !same(m));
    if (!next.length) return unchanged('the lines are already marked so.');
    const actionId = await action(fyo, 'mark_cooperative_purposes', input, {
      name: [...new Set(next.map((m) => m.document))].join(', '),
      marks: next.map((m) => ({
        documentType: m.documentType,
        document: m.document,
        line: m.line.line,
        account: m.line.account,
        purpose: m.purpose,
        ...(m.member
          ? { [m.ofHousehold ? 'household' : 'member']: m.member }
          : {}),
        ...(on(m) ? { was: on(m)!.purpose } : {}),
      })),
    });
    for (const m of next) {
      await withdrawRows(
        fyo,
        COOPERATIVE_MARK,
        await markRows(fyo, m.documentType, m.document, m.line.line),
        input,
        actionId
      );
      await fyo.doc
        .getNewDoc(COOPERATIVE_MARK, {
          documentType: m.documentType,
          document: m.document,
          line: m.line.line,
          account: m.line.account,
          amount: m.line.amount,
          item: m.line.item,
          purpose: m.purpose,
          ...(m.member ? { member: m.member, ofHousehold: m.ofHousehold } : {}),
          approverId: input.approverId,
          reason: input.reason,
          actionId,
        } as DocValueMap)
        .sync();
    }
    return recorded(
      actionId,
      `Recorded what ${next.length} line${
        next.length === 1 ? ' was' : 's were'
      } for. The documents themselves are unchanged.`,
      await yearsMarksReach(fyo, next)
    );
  });
}

/** Every row in force on one line, so none older comes back. */
async function markRows(
  fyo: Fyo,
  documentType: string,
  document: string,
  line: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(COOPERATIVE_MARK, {
    fields: ['name'],
    filters: { documentType, document, line, withdrawn: false },
  })) as Row[];
  return rows.map((r) => text(r.name));
}

/** Takes a line's mark back: the line counts as it did without one. */
export async function withdrawCooperativePurpose(
  fyo: Fyo,
  input: { documentType: string; document: string; line: string } & Who
): Promise<CooperativeSplitResult> {
  const { documentType, document, line } = input;
  return withDbTransaction(fyo, async () => {
    const rows = await markRows(fyo, documentType, document, line);
    if (!rows.length)
      throw fieldError(
        'withdrawCooperativePurpose.line',
        `that line of ${document} has no mark in force. ${NOTHING}`,
        'NOT_FOUND'
      );
    const actionId = await action(fyo, 'withdraw_cooperative_purpose', input, {
      name: document,
      documentType,
      line,
    });
    await withdrawRows(fyo, COOPERATIVE_MARK, rows, input, actionId);
    return recorded(
      actionId,
      `Withdrawn. That line of ${document} counts as it did without the mark.`,
      await yearsMarksReach(fyo, [{ documentType, document }])
    );
  });
}

/* ------------------------------------------------------------------ */
/* A member's written agreement                                         */
/* ------------------------------------------------------------------ */

async function checkInRegister(fyo: Fyo, party: string, field: string) {
  if (!(await memberRows(fyo)).some((r) => r.party === party))
    throw refuse(
      field,
      'AGREEMENT_NOT_MEMBER',
      `${party} isn't in the members register.`,
      { party }
    );
}

export async function recordMemberAgreement(
  fyo: Fyo,
  input: { party: string; began: string; ended?: string | null } & Who
): Promise<CooperativeSplitResult> {
  const party = input.party.trim();
  const { began } = input;
  const ended = input.ended ?? '';
  if (ended && ended < began)
    throw fieldError(
      'memberAgreement.ended',
      `the last day, ${ended}, is before the first, ${began}. ${NOTHING}`
    );
  await checkInRegister(fyo, party, 'memberAgreement.party');
  return withDbTransaction(fyo, async () => {
    const inForce = await agreementsInForce(fyo);
    if (
      inForce.written.some(
        (a) => a.party === party && a.began === began && a.ended === ended
      )
    )
      return unchanged(`that agreement with ${party} is already recorded.`);
    checkOverlap(inForce, { party, began, ended }, 'memberAgreement.began');
    const actionId = await action(fyo, 'record_member_agreement', input, {
      name: party,
      began,
      ...(ended ? { ended } : {}),
    });
    await fyo.doc
      .getNewDoc(COOPERATIVE_AGREEMENT, {
        party,
        began: parseCalendarDate(began),
        ...(ended ? { ended: parseCalendarDate(ended) } : {}),
        approverId: input.approverId,
        reason: input.reason,
        actionId,
      } as DocValueMap)
      .sync();
    return recorded(
      actionId,
      `Recorded ${party}'s written agreement from ${began}${
        ended ? ` to ${ended}` : ''
      }. Sales marked With members count as with members on those days only.`,
      await reachedSince(fyo, party, inForce)
    );
  });
}

/** The years reached by what was just recorded or taken back. */
const reachedSince = async (fyo: Fyo, party: string, before: Agreements) =>
  yearsAgreementReaches(fyo, party, before, await agreementsInForce(fyo));

/** No two rows of a member may share a day, an agreement or "nothing". */
function checkOverlap(
  inForce: Agreements,
  next: { party: string; began: string; ended: string },
  field: string
) {
  const { party } = next;
  const written = overlapping(inForce.written, next);
  if (written)
    throw refuse(
      field,
      'AGREEMENT_OVERLAPS',
      `${party} already has an agreement recorded from ${written.began}${
        written.ended ? ` to ${written.ended}` : ''
      }. Withdraw it first, then record this one.`,
      {
        party,
        change: written.change,
        began: written.began,
        ended: written.ended,
      }
    );
  const nothing = overlapping(inForce.nothing, next);
  if (nothing)
    throw refuse(
      field,
      'AGREEMENT_OVERLAPS',
      `It is recorded that nothing is in writing with ${party} in ${yearOfNothing(
        nothing
      )}. Withdraw that first, then record this one.`,
      {
        party,
        change: nothing.change,
        began: nothing.began,
        ended: nothing.ended,
        nothingInWriting: true,
      }
    );
}

/** The owner has nothing in writing with a member, for one fiscal year. */
export async function recordNoMemberAgreement(
  fyo: Fyo,
  input: { party: string; fiscalYear: string } & Who
): Promise<CooperativeSplitResult> {
  const party = input.party.trim();
  const { fiscalYear } = input;
  const year = await distributionYear(fyo, fiscalYear);
  await checkInRegister(fyo, party, 'noMemberAgreement.party');
  return withDbTransaction(fyo, async () => {
    const inForce = await agreementsInForce(fyo);
    const next = { party, began: year.fromDate, ended: year.toDate };
    if (
      inForce.nothing.some((a) => a.party === party && a.began === next.began)
    )
      return unchanged(
        `it is already recorded that nothing is in writing with ${party} in ${fiscalYear}.`
      );
    checkOverlap(inForce, next, 'noMemberAgreement.party');
    const actionId = await action(fyo, 'record_no_member_agreement', input, {
      name: party,
      fiscalYear,
      began: next.began,
      ended: next.ended,
    });
    await fyo.doc
      .getNewDoc(COOPERATIVE_AGREEMENT, {
        party,
        began: parseCalendarDate(next.began),
        ended: parseCalendarDate(next.ended),
        nothingInWriting: true,
        approverId: input.approverId,
        reason: input.reason,
        actionId,
      } as DocValueMap)
      .sync();
    return recorded(
      actionId,
      `Recorded that nothing is in writing with ${party} in ${fiscalYear}. Their business counts as with others that year, and not in their use.`,
      await reachedSince(fyo, party, inForce)
    );
  });
}

/** Takes back an agreement, or that nothing is in writing. */
export async function withdrawMemberAgreement(
  fyo: Fyo,
  input: { change: string } & Who
): Promise<CooperativeSplitResult> {
  return withDbTransaction(fyo, async () => {
    const inForce = await agreementsInForce(fyo);
    const { written, nothing } = inForce;
    const is = (a: { change: string }) =>
      !!a.change && a.change === input.change;
    const none = nothing.find(is);
    const found = none ?? written.find(is);
    if (!found)
      throw fieldError(
        'withdrawMemberAgreement.change',
        `"${input.change}" isn't an agreement in force. ${NOTHING}`,
        'NOT_FOUND'
      );
    const actionId = await action(fyo, 'withdraw_member_agreement', input, {
      name: found.party,
      change: found.change,
      began: found.began,
      ...(found.ended ? { ended: found.ended } : {}),
      ...(none ? { nothingInWriting: true } : {}),
    });
    await withdrawRows(
      fyo,
      COOPERATIVE_AGREEMENT,
      [found.row],
      input,
      actionId
    );
    return recorded(
      actionId,
      none
        ? `Withdrawn: that nothing is in writing with ${
            found.party
          } in ${yearOfNothing(found)}.`
        : `Withdrawn. ${found.party}'s agreement from ${found.began} no longer counts.`,
      await reachedSince(fyo, found.party, inForce)
    );
  });
}

/* ------------------------------------------------------------------ */
/* A year's statements                                                  */
/* ------------------------------------------------------------------ */

/** What the owner gives; Pacioli adds the figures a basis was stated on. */
export type YearStatementInput =
  | { kind: 'tax'; tax: StatementValues['tax'] }
  | {
      kind: 'management-basis';
      basis: { numerator: string; denominator: string; words: string };
    }
  | {
      kind: 'cost-list';
      items: { account: string; entry?: string; side: string }[];
    }
  | { kind: 'not-separable' }
  | { kind: 'fund-interest'; answer: 'yes' | 'no' };

const KIND_WORDS: Record<ValueKind, string> = {
  tax: 'the parts of income tax',
  'management-basis': 'the basis for management costs',
  'cost-list': 'the list of costs and entries by side',
  'not-separable': "that the year can't be separated",
  'fund-interest': "whether interest is on the indivisible fund's savings",
};

async function rowsOfKind(
  fyo: Fyo,
  fiscalYear: string,
  kind: ValueKind
): Promise<{ name: string; value: string }[]> {
  const rows = (await fyo.db.getAllRaw(COOP_YEAR_STATEMENT, {
    fields: ['name', 'value'],
    filters: { fiscalYear, kind, withdrawn: false },
  })) as Row[];
  return rows
    .map((r) => ({ name: text(r.name), value: text(r.value) }))
    .sort((a, b) => Number(b.name) - Number(a.name));
}

/** An answer about one year alone: not once its distribution is posted. */
async function checkYearOpen(fyo: Fyo, fiscalYear: string, field: string) {
  for (const y of await yearDistributions(fyo, fiscalYear)) {
    const closed = yearClosedWords(y);
    if (closed)
      throw refuse(
        field,
        y.state === 'named' ? 'DISTRIBUTION_NAMED' : 'DISTRIBUTION_POSTED',
        closed,
        { fiscalYear, entry: y.entry }
      );
  }
}

export async function stateCooperativeYear(
  fyo: Fyo,
  input: { fiscalYear: string; statement: YearStatementInput } & Who
): Promise<CooperativeSplitResult> {
  const { fiscalYear, statement } = input;
  const { kind } = statement;
  const year = await distributionYear(fyo, fiscalYear);
  if ((await organizationTypeOn(fyo, year.toDate)) !== COOPERATIVE)
    throw refuse(
      'cooperativeYear.fiscalYear',
      'NOT_A_COOPERATIVE',
      `On ${year.toDate} this company isn't a cooperative, so its income isn't split.`
    );
  await checkYearOpen(fyo, fiscalYear, 'cooperativeYear.fiscalYear');
  const stored = await valueOf(fyo, { fiscalYear, ...year }, statement);
  return withDbTransaction(fyo, async () => {
    const rows = await rowsOfKind(fyo, fiscalYear, kind);
    if (rows[0]?.value === stored)
      return unchanged(`${KIND_WORDS[kind]} for ${fiscalYear} is the same.`);
    const actionId = await action(fyo, 'state_cooperative_year', input, {
      name: fiscalYear,
      kind,
      value: JSON.parse(stored) as Row,
    });
    await withdrawRows(
      fyo,
      COOP_YEAR_STATEMENT,
      rows.map((r) => r.name),
      input,
      actionId
    );
    await fyo.doc
      .getNewDoc(COOP_YEAR_STATEMENT, {
        fiscalYear,
        kind,
        value: stored,
        approverId: input.approverId,
        reason: input.reason,
        actionId,
      })
      .sync();
    return recorded(
      actionId,
      `Recorded ${KIND_WORDS[kind]} for ${fiscalYear}.`,
      await yearDistributions(fyo, fiscalYear)
    );
  });
}

export async function withdrawCooperativeYear(
  fyo: Fyo,
  input: { fiscalYear: string; kind: ValueKind } & Who
): Promise<CooperativeSplitResult> {
  const { fiscalYear, kind } = input;
  await checkYearOpen(fyo, fiscalYear, 'withdrawCooperativeYear.fiscalYear');
  return withDbTransaction(fyo, async () => {
    const rows = await rowsOfKind(fyo, fiscalYear, kind);
    if (!rows.length)
      throw fieldError(
        'withdrawCooperativeYear.kind',
        `${KIND_WORDS[kind]} isn't recorded for ${fiscalYear}. ${NOTHING}`,
        'NOT_FOUND'
      );
    const actionId = await action(fyo, 'withdraw_cooperative_year', input, {
      name: fiscalYear,
      kind,
    });
    await withdrawRows(
      fyo,
      COOP_YEAR_STATEMENT,
      rows.map((r) => r.name),
      input,
      actionId
    );
    return recorded(
      actionId,
      `Withdrawn: ${KIND_WORDS[kind]} for ${fiscalYear}.`,
      await yearDistributions(fyo, fiscalYear)
    );
  });
}

/** The value to store, checked against the books as they are now. */
async function valueOf(
  fyo: Fyo,
  year: { fiscalYear: string; fromDate: string; toDate: string },
  s: YearStatementInput
): Promise<string> {
  const field = 'cooperativeYear.statement';
  const write = <K extends ValueKind>(kind: K, value: StatementValues[K]) => {
    if (!readStatementValue(kind, JSON.stringify(value)))
      throw fieldError(
        field,
        `this isn't ${KIND_WORDS[kind]} as Pacioli reads it. ${NOTHING}`
      );
    return writeStatementValue(kind, value);
  };
  switch (s.kind) {
    case 'not-separable':
      return write(s.kind, {});
    case 'fund-interest':
      return write(s.kind, { answer: s.answer });
    case 'cost-list':
      return write(s.kind, {
        items: await checkItems(fyo, year, s.items, await accountRows(fyo)),
      });
    default:
  }
  const dec = unitDecimals(fyo);
  const units = (v: unknown) =>
    BigInt(
      fyo
        .pesa(text(v) || '0')
        .mul(10 ** dec)
        .round(0)
    );
  const books = await yearSides(fyo, year, units);
  if (s.kind === 'management-basis')
    return write(s.kind, {
      ...s.basis,
      revenue: unitsToString(books.revenue, dec),
      management: unitsToString(-books.shared, dec),
    });
  const stored = write(s.kind, s.tax);
  const stated = units(s.tax.members) + units(s.tax.others) + units(s.tax.fund);
  if (stated !== books.tax)
    throw refuse(
      field,
      'TAX_PARTS_DIFFER',
      `The three parts add up to ${unitsToString(stated, dec)}, and ${
        year.fiscalYear
      }'s income tax in the books (account 821) is ${unitsToString(
        books.tax,
        dec
      )}. They must be the same.`,
      {
        stated: unitsToString(stated, dec),
        incomeTax: unitsToString(books.tax, dec),
      }
    );
  return stored;
}

/** What to do instead, for an account the list doesn't decide. */
const DECIDED_BY = {
  line: 'Say what each of its lines was for instead.',
  basis: 'State the basis for management costs instead, or mark a line.',
  tax: "State the parts of the year's income tax instead.",
};

async function checkItems(
  fyo: Fyo,
  year: { fromDate: string; toDate: string },
  items: readonly { account: string; entry?: string; side: string }[],
  accounts: ReadonlyMap<string, Row>
): Promise<CostListItem[]> {
  const numbersOf = (name: string) => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let a = name; accounts.has(a) && !seen.has(a); ) {
      seen.add(a);
      const row = accounts.get(a)!;
      if (row.accountNumber) out.push(text(row.accountNumber));
      a = text(row.parentAccount);
    }
    return out;
  };
  const out: CostListItem[] = [];
  for (const [i, item] of items.entries()) {
    const at = `cooperativeYear.statement.items[${i}]`;
    const { account, side } = item;
    const entry = text(item.entry);
    const root = text(accounts.get(account)?.rootType);
    if (root !== 'Income' && root !== 'Expense')
      throw fieldError(
        `${at}.account`,
        `"${account}" isn't an income or expense account of these books. ${NOTHING}`,
        'NOT_FOUND'
      );
    if (side !== 'shared' && !isPurpose(side))
      throw fieldError(
        `${at}.side`,
        `"${side}" isn't a side Pacioli knows. ${NOTHING}`
      );
    if (
      side === 'shared' &&
      !maySharePurpose({ numbers: numbersOf(account), root })
    )
      throw refuse(
        `${at}.side`,
        'NOT_SHARED',
        `${account} can't be shared between members and others: only costs such as wages can. Give it one side.`,
        { account }
      );
    if (accounts.get(account)?.isGroup)
      throw refuse(
        `${at}.account`,
        'LIST_ACCOUNT_GROUP',
        `${account} is a group, and nothing is posted to it. List the accounts under it.`,
        { account }
      );
    const by = decidedElsewhere({ numbers: numbersOf(account), root });
    if (by)
      throw refuse(
        `${at}.account`,
        'LIST_NOT_READ',
        `The list doesn't decide ${account}. ${DECIDED_BY[by]}`,
        { account, by }
      );
    if (entry) await checkEntry(fyo, year, account, entry, `${at}.entry`);
    out.push({ account, entry, side });
  }
  return out;
}

/** A listed entry has a row on the account, in the year. */
async function checkEntry(
  fyo: Fyo,
  year: { fromDate: string; toDate: string },
  account: string,
  entry: string,
  field: string
) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: {
      account,
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: entry,
      reverted: false,
    } as never,
  })) as Row[];
  if (
    !rows.some((r) => {
      const d = text(r.date).slice(0, 10);
      return d >= year.fromDate && d <= year.toDate;
    })
  )
    throw fieldError(
      field,
      `${entry} has no posted row on ${account} in that year. ${NOTHING}`,
      'NOT_FOUND'
    );
}

/* ------------------------------------------------------------------ */
/* The settings route's keys                                            */
/* ------------------------------------------------------------------ */

export const COOPERATIVE_SPLIT_KEYS = [
  'withdrawCooperativePurpose',
  'cooperativePurposes',
  'withdrawMemberAgreement',
  'memberAgreement',
  'noMemberAgreement',
  'withdrawCooperativeYear',
  'cooperativeYear',
] as const;

export interface CooperativeSplitRequest {
  cooperativePurposes?: PurposeInput[];
  withdrawCooperativePurpose?: {
    documentType: string;
    document: string;
    line: string;
  };
  memberAgreement?: { party: string; began: string; ended?: string | null };
  /** Nothing is in writing with that member in the fiscal year. */
  noMemberAgreement?: { party: string; fiscalYear: string };
  withdrawMemberAgreement?: { change: string };
  cooperativeYear?: {
    fiscalYear: string;
    kind: ValueKind;
    tax?: StatementValues['tax'];
    basis?: { numerator: string; denominator: string; words: string };
    items?: { account: string; entry?: string; side: string }[];
    answer?: 'yes' | 'no';
  };
  withdrawCooperativeYear?: { fiscalYear: string; kind: ValueKind };
}

/** The kind's own field, and no other's. */
function statementOf(
  y: NonNullable<CooperativeSplitRequest['cooperativeYear']>
): YearStatementInput {
  const { kind, tax, basis, items, answer } = y;
  const given = { tax, basis, items, answer };
  const wants = {
    tax: 'tax',
    'management-basis': 'basis',
    'cost-list': 'items',
    'fund-interest': 'answer',
    'not-separable': '',
  }[kind];
  for (const [k, v] of Object.entries(given))
    if ((v !== undefined) !== (k === wants))
      throw fieldError(
        `cooperativeYear.${k}`,
        `${
          k === wants ? 'give this' : 'leave this out'
        } for "${kind}". ${NOTHING}`
      );
  if (tax) return { kind: 'tax', tax };
  if (basis) return { kind: 'management-basis', basis };
  if (items) return { kind: 'cost-list', items };
  if (answer) return { kind: 'fund-interest', answer };
  return { kind: 'not-separable' };
}

/** Saves what the request gives, withdrawals first; null: none of it. */
export async function saveCooperativeSplit(
  fyo: Fyo,
  input: CooperativeSplitRequest,
  who: Who
): Promise<Record<string, CooperativeSplitResult> | null> {
  const out: Record<string, CooperativeSplitResult> = {};
  const w = input;
  if (w.withdrawCooperativePurpose)
    out.withdrawCooperativePurpose = await withdrawCooperativePurpose(fyo, {
      ...w.withdrawCooperativePurpose,
      ...who,
    });
  if (w.cooperativePurposes)
    out.cooperativePurposes = await markCooperativePurposes(fyo, {
      marks: w.cooperativePurposes,
      ...who,
    });
  if (w.withdrawMemberAgreement)
    out.withdrawMemberAgreement = await withdrawMemberAgreement(fyo, {
      ...w.withdrawMemberAgreement,
      ...who,
    });
  if (w.memberAgreement)
    out.memberAgreement = await recordMemberAgreement(fyo, {
      ...w.memberAgreement,
      ...who,
    });
  if (w.noMemberAgreement)
    out.noMemberAgreement = await recordNoMemberAgreement(fyo, {
      ...w.noMemberAgreement,
      ...who,
    });
  if (w.withdrawCooperativeYear)
    out.withdrawCooperativeYear = await withdrawCooperativeYear(fyo, {
      ...w.withdrawCooperativeYear,
      ...who,
    });
  if (w.cooperativeYear)
    out.cooperativeYear = await stateCooperativeYear(fyo, {
      fiscalYear: w.cooperativeYear.fiscalYear,
      statement: statementOf(w.cooperativeYear),
      ...who,
    });
  return Object.keys(out).length ? out : null;
}
