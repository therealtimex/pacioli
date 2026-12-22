/**
 * Pacioli (issue 265, task co1 round 2 step 4): what a draft's line is for,
 * as the agent proposes it. The purpose is stored on the line, so the
 * approver sees and signs it; on a posted line only the owner says it
 * (cooperativeSplit.ts). Vietnamese cooperatives only.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import { agreementsInForce } from 'models/cooperative/agreements';
import {
  COOPERATIVE,
  isOfficialOn,
  memberRows,
} from 'models/cooperative/cooperative';
import {
  isPurpose,
  LINE_PURPOSE,
  LinePurposes,
  PURPOSES,
  sideOfPurpose,
} from 'models/cooperative/linePurposes';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { FieldIssue } from './errors';
import { s } from './spec';
import type { MemberAgreementView } from './viewTypes';

const HELP =
  "Issue 265, a Vietnamese cooperative only: what this line is for, so the year's income can be split (Decree 113/2024 Art. 20). With members: member-goods (goods supplied to them), member-services, member-produce (storing, processing or selling their produce), member-brokering, member-loan (internal loans). Else others, or fund (the indivisible fund's own money). Set it when the document shows what a cost was for, above all on a bill for goods or services that don't go through stock: without it the year can't be split until the owner says. A sale needs none: it follows memberTransaction and the member's written agreement. Never guess; leave it out and tell the Human which lines you can't place. Part of the approved content: changing it after approval makes the approval stale. Once posted, only the owner can say it.";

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
  rootType?: (index: number) => string | undefined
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
  const official = sale && isOfficialOn(await memberRows(fyo), party, doc.date);
  for (const { purpose, i } of given) {
    const root = rootType?.(i);
    if (rootType && root !== 'Income' && root !== 'Expense')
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

/**
 * For the approver of a sale that counts with a member: the member's written
 * agreement on its day, or none. A credit note shows its sale's, as the
 * split counts it. Display only: neither hashed nor signed, and approving
 * stays possible.
 */
export async function memberAgreementOf(
  doc: Doc
): Promise<MemberAgreementView | null> {
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    doc.submitted ||
    doc.cancelled ||
    !doc.fyo.schemaMap.CooperativeAgreement
  )
    return null;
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
  const found = (await agreementsInForce(doc.fyo)).find(
    (a) => a.party === party && a.began <= date && (!a.ended || date <= a.ended)
  );
  return {
    party,
    date,
    ...(original ? { original } : {}),
    agreement: found
      ? { began: found.began, ended: found.ended || null }
      : null,
  };
}
