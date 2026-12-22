/**
 * Pacioli (issue 265, task co1 round 2 step 4): what a draft's line is for,
 * as the agent proposes it. The purpose is stored on the line, so the
 * approver sees and signs it; on a posted line only the owner says it
 * (cooperativeSplit.ts). Vietnamese cooperatives only.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import {
  Agreements,
  agreementsInForce,
  nothingOn,
  writtenOn,
  yearOfNothing,
} from 'models/cooperative/agreements';
import {
  COOPERATIVE,
  isOfficialOn,
  memberRows,
} from 'models/cooperative/cooperative';
import {
  EntryIncome,
  entryIncome,
  partiesOfLines,
  tradeAccounts,
} from 'models/cooperative/entryIncome';
import {
  CooperativePurpose,
  isPurpose,
  LINE_PURPOSE,
  LinePurposes,
  PURPOSES,
  sideOfPurpose,
} from 'models/cooperative/linePurposes';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { FieldIssue } from './errors';
import { s } from './spec';
import type { MemberAgreementView } from './viewTypes';

const HELP =
  "Issue 265, a Vietnamese cooperative only: what this line is for, so the year's income can be split (Decree 113/2024 Art. 20). With members: member-goods (goods supplied to them), member-services, member-produce (storing, processing or selling their produce), member-brokering, member-loan (internal loans). Else others, or fund (the indivisible fund's own money). Set it when the document shows what a cost was for, above all on a bill for goods or services that don't go through stock: without it the year can't be split until the owner says. A sale needs none: it follows memberTransaction and the member's written agreement. Income in a journal entry counts with members by the same rule: name the member as `party` on the entry's receivable or payable line, one entry for each member; money received straight at the bank names nobody, so tell the Human that the owner must name the member once it is posted. Never guess; leave it out and tell the Human which lines you can't place. Part of the approved content: changing it after approval makes the approval stale. Once posted, only the owner can say it.";

/** The input of one line. */
export const linePurposeInput = {
  [LINE_PURPOSE]: s.optional(s.enum(PURPOSES, HELP)),
};

type PurposeLine = { cooperativePurpose?: string };

/**
 * What is wrong with the purposes given, by line. `account` gives a journal
 * line's root type: only income and expenses are split.
 */
export async function linePurposeIssues(
  fyo: Fyo,
  doc: { schemaName: string; date: string; party?: string },
  lines: readonly PurposeLine[],
  path: 'items' | 'lines',
  /** A journal entry's lines; `amount`: debit less credit. */
  journal?: {
    rootType: (index: number) => string | undefined;
    lines: readonly { account: string; party?: string; amount: bigint }[];
  }
): Promise<FieldIssue[]> {
  const given = lines.flatMap((l, i) =>
    isPurpose(l.cooperativePurpose)
      ? [{ purpose: l.cooperativePurpose, i }]
      : []
  );
  if (!given.length) return [];
  const at = (i: number) => `${path}[${i}].${LINE_PURPOSE}`;
  const type = fyo.schemaMap.CooperativeMark
    ? await organizationTypeOn(fyo, doc.date)
    : null;
  if (type !== COOPERATIVE)
    return given.map(({ i }) => ({
      field: at(i),
      message: `only a Vietnamese cooperative's line has a purpose, and this company isn't one on ${doc.date}. Leave ${LINE_PURPOSE} out`,
      code: 'NOT_A_COOPERATIVE',
      params: { date: doc.date, organizationType: type },
    }));
  const issues: FieldIssue[] = [];
  const party = doc.party ?? '';
  const sale = doc.schemaName === (ModelNameEnum.SalesInvoice as string);
  const members = await memberRows(fyo);
  const official = sale && isOfficialOn(members, party, doc.date);
  // An entry's income goes by who it is with, as an invoice does.
  const entry = partiesOfLines(
    doc.date,
    (journal?.lines ?? []).map((l) => ({
      account: l.account,
      party: l.party ?? '',
      debit: l.amount > 0n,
    })),
    journal ? await tradeAccounts(fyo) : new Set()
  );
  /** Who an entry's income is with, when they rule out members. */
  const strangerTo = (
    purpose: CooperativePurpose,
    i: number
  ): string | null => {
    const lowersIncome = (journal?.lines[i].amount ?? 0n) > 0n;
    const found = entryIncome(
      { purpose, marked: false, member: '', lowersIncome },
      entry,
      {
        members,
        agreements: { written: [], nothing: [] },
        checkMembers: true,
      }
    );
    return found.left === 'notMember' ? found.parties[0] : null;
  };
  for (const { purpose, i } of given) {
    const root = journal?.rootType(i);
    const stranger =
      root === 'Income' && sideOfPurpose(purpose) === 'members'
        ? strangerTo(purpose, i)
        : null;
    if (journal && root !== 'Income' && root !== 'Expense')
      issues.push({
        field: at(i),
        message:
          'only a line on an income or expense account has a purpose. Leave it out here',
        code: 'PURPOSE_NOT_SPLIT',
      });
    else if (
      sale &&
      !official &&
      purpose !== 'member-brokering' &&
      sideOfPurpose(purpose) === 'members'
    )
      issues.push({
        field: at(i),
        message: `${party} isn't an official member on ${doc.date}, so this sale can't be for members. If ${party} is of a member's household, the owner says so once it is posted`,
        code: 'PURPOSE_NOT_MEMBER',
        params: { party, date: doc.date },
      });
    else if (stranger)
      issues.push({
        field: at(i),
        message: `${stranger} isn't an official member on ${doc.date}, so this income can't be for members. If ${stranger} is of a member's household, leave ${LINE_PURPOSE} out here: the owner says so once it is posted`,
        code: 'PURPOSE_NOT_MEMBER',
        params: { party: stranger, date: doc.date },
      });
  }
  return issues;
}

interface AgreementCase {
  party: string;
  date: string;
  /** The sale a credit note takes back. */
  original?: string;
  /** Whether a line of it is for members, by its purpose or the sale's mark. */
  forMembers: boolean;
}

/** A line's own purpose goes before the sale's mark, With members or not. */
const countsForMembers = (
  purposes: readonly unknown[],
  marked: unknown
): boolean =>
  (purposes.length ? purposes : [null]).some((p) =>
    isPurpose(p) ? sideOfPurpose(p) === 'members' : marked === 'internal'
  );

/** A cooperative's official member on that day. */
const isMemberOfCooperative = async (fyo: Fyo, party: string, date: string) =>
  !!date &&
  (await organizationTypeOn(fyo, date)) === COOPERATIVE &&
  isOfficialOn(await memberRows(fyo), party, date);

/** A credit note counts as the sale it takes back, on that sale's day. */
async function returnedSale(
  doc: Doc,
  original: string
): Promise<AgreementCase | null> {
  const [sale] = (await doc.fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['party', 'date', 'memberTransaction'],
    filters: { name: original },
  })) as Record<string, unknown>[];
  if (!sale) return null;
  const party = String(sale.party ?? '');
  const date = calendarDateString(sale.date) ?? '';
  // Before the marks are read, which only a cooperative has.
  if (!(await isMemberOfCooperative(doc.fyo, party, date))) return null;
  const items = new Set(
    ((doc.items as Doc[] | undefined) ?? []).map((l) => String(l.item ?? ''))
  );
  const lines = await (
    await LinePurposes.read(doc.fyo)
  ).of(ModelNameEnum.SalesInvoice, original);
  const back = lines.filter((l) => items.has(l.item));
  return {
    party,
    date,
    original,
    forMembers: countsForMembers(
      (back.length ? back : lines).flatMap((l) =>
        l.parts.map((p) => p.purpose)
      ),
      sale.memberTransaction
    ),
  };
}

/** What the approver has to know first, of an entry's several lines. */
const FIRST: readonly EntryIncome['side'][] = [
  'nobody',
  'several',
  'agreement',
  'others',
  'members',
];

const isDebit = (l: Doc) => !!l.debit && !(l.debit as Money).isZero();

/** A journal entry's income for members, by who the entry is with. */
async function entryAgreementOf(doc: Doc): Promise<MemberAgreementView | null> {
  const { fyo } = doc;
  const lines = (doc.accounts as Doc[] | undefined) ?? [];
  const given = lines.flatMap((l) => {
    const purpose = l.get(LINE_PURPOSE);
    return isPurpose(purpose) && sideOfPurpose(purpose) === 'members'
      ? [{ purpose, account: String(l.account ?? ''), debit: isDebit(l) }]
      : [];
  });
  const date = calendarDateString(doc.date) ?? '';
  if (
    !given.length ||
    !date ||
    (await organizationTypeOn(fyo, date)) !== COOPERATIVE
  )
    return null;
  const entry = partiesOfLines(
    date,
    lines.map((l) => ({
      account: String(l.account ?? ''),
      party: String(l.party ?? ''),
      debit: isDebit(l),
    })),
    await tradeAccounts(fyo)
  );
  const agreements = await agreementsInForce(fyo);
  const books = {
    members: await memberRows(fyo),
    agreements,
    checkMembers: true,
  };
  const found: EntryIncome[] = [];
  for (const { purpose, account, debit } of given)
    if ((await fyo.getValue('Account', account, 'rootType')) === 'Income')
      found.push(
        entryIncome(
          { purpose, marked: false, member: '', lowersIncome: debit },
          entry,
          books
        )
      );
  const [first] = found
    // A fee from somebody who is no member needs no agreement.
    .filter((f) => f.side !== 'members' || f.members.length)
    .sort((a, b) => FIRST.indexOf(a.side) - FIRST.indexOf(b.side));
  if (!first) return null;
  const { side, parties } = first;
  const [party = ''] = parties;
  // With several members, each under an agreement: nothing to look at.
  if (side === 'members' && parties.length > 1) return null;
  if (side === 'nobody' || side === 'several')
    return { party: parties.join(', '), date, income: side, agreement: null };
  return {
    party,
    date,
    income: 'party',
    ...agreementFor(agreements, party, date),
  };
}

/**
 * For the agent, with the draft it just made: income for members whose
 * member the entry doesn't tell, so it can ask before the approver has to.
 */
export async function memberIncomeDraftWarnings(doc: Doc): Promise<string[]> {
  const seen = await memberAgreementOf(doc);
  if (seen?.income === 'nobody')
    return [
      'This income is marked for members, but no receivable or payable line of the entry names a customer or supplier. If you know the member, discard this draft and name them on such a line. If the money came straight to the bank or in cash, tell the owner: they name the member once it is posted, and until then the year has no split.',
    ];
  if (seen?.income === 'several')
    return [
      `This income is marked for members, but the entry is with several parties (${seen.party}), and not all of them are official members with a written agreement recorded for ${seen.date}. Discard this draft and make one entry for each party; until then the year has no split.`,
    ];
  return [];
}

/**
 * The days of the agreement that covers `date`, or null, and then the year
 * for which the owner said that nothing is in writing.
 */
function agreementFor(
  agreements: Agreements,
  party: string,
  date: string
): Pick<MemberAgreementView, 'agreement' | 'nothingIn'> {
  const found = writtenOn(agreements, party, date);
  if (found)
    return { agreement: { began: found.began, ended: found.ended || null } };
  const nothing = nothingOn(agreements, party, date);
  return {
    agreement: null,
    ...(nothing ? { nothingIn: yearOfNothing(nothing) } : {}),
  };
}

/**
 * For the approver of a sale that counts with a member, or of an entry's
 * income for members: the member's written agreement on its day, or none. A
 * credit note shows its sale's, as the split counts it. Display only:
 * neither hashed nor signed, and approving stays possible.
 */
export async function memberAgreementOf(
  doc: Doc
): Promise<MemberAgreementView | null> {
  if (doc.submitted || doc.cancelled || !doc.fyo.schemaMap.CooperativeAgreement)
    return null;
  if (doc.schemaName === ModelNameEnum.JournalEntry)
    return entryAgreementOf(doc);
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  const returns = String(doc.returnAgainst ?? '');
  const sale: AgreementCase | null = returns
    ? await returnedSale(doc, returns)
    : {
        party: String(doc.party ?? ''),
        date: calendarDateString(doc.date) ?? '',
        forMembers: countsForMembers(
          ((doc.items as Doc[] | undefined) ?? []).map((l) =>
            l.get(LINE_PURPOSE)
          ),
          doc.get('memberTransaction')
        ),
      };
  if (!sale) return null;
  const { party, date, original } = sale;
  if (!sale.forMembers || !(await isMemberOfCooperative(doc.fyo, party, date)))
    return null;
  return {
    party,
    date,
    ...(original ? { original } : {}),
    ...agreementFor(await agreementsInForce(doc.fyo), party, date),
  };
}
