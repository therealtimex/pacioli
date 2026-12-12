/**
 * Pacioli (#113 C3, task c113): a cooperative's indivisible assets and its
 * indivisible fund (Law 17/2023 Art. 84.3, 87, 88; plan-113 C3; words W5
 * with Product/UX's marks in PRODUCTUX-words-113.md, and task c113's
 * PRODUCTUX-1.md for the book).
 *
 * - A Vietnamese FixedAsset takes `indivisible` and `fundingSource`
 *   ("Came from", Art. 88.2's list; schemas/regional/vn/FixedAsset.json).
 * - **Never divided among members** (Art. 87): for a company that is a
 *   cooperative on the entry's day, a journal entry that debits an
 *   indivisible fund's account, or credits an indivisible asset's account
 *   on a row carrying that asset, is refused when any row names a party
 *   admitted as a member by that day (one who left too: paying a former
 *   member from the fund still divides it). The rows on the fund or the
 *   asset can't carry a party themselves, so the entry is read whole.
 * - **The disposal check** (Art. 88, 84): disposing of an indivisible
 *   asset lists the General Meeting's approval and where the proceeds go.
 *   A check, never a posting or a refusal.
 * - **The book** (Art. 87.1): indivisible assets by where they came from,
 *   and each indivisible fund's balance.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Money } from 'pesa';
import {
  charterChanges,
  COOPERATIVE,
  LEFT,
  memberRows,
} from 'models/cooperative/cooperative';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

export const INDIVISIBLE = 'indivisible';
export const FUNDING_SOURCE = 'fundingSource';

export const FUNDING_SOURCES = [
  'state-land',
  'indivisible-fund',
  'state-support',
  'gift',
  'community-works',
  'charter',
] as const;
export type FundingSource = typeof FUNDING_SOURCES[number];

export const INDIVISIBLE_DISPOSAL_CHECK =
  "Selling or liquidating an indivisible asset needs the General Meeting's approval (Art. 88): approve this only if the General Meeting has. The proceeds go to the indivisible fund (Art. 84).";

/** Product/UX N3: what this draft does with the proceeds. */
export const proceedsNotInFund = (account: string) =>
  `This draft puts them in ${account}, not in the fund.`;

export class IndivisibleError extends ValidationError {
  code: string;
  constructor(code: string, message: string, more: Record<string, unknown>) {
    super(message);
    this.name = 'IndivisibleError';
    this.code = code;
    this.more = { code, ...more };
  }
}

const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** Every account a charter change ever named for an indivisible fund. */
export async function indivisibleFundAccounts(fyo: Fyo): Promise<string[]> {
  const out = new Set<string>();
  for (const c of await charterChanges(fyo))
    for (const f of c.funds) if (f.indivisible && f.account) out.add(f.account);
  return [...out];
}

/** The assets marked indivisible (none when the field isn't there). */
export async function indivisibleAssets(fyo: Fyo): Promise<Set<string>> {
  if (!fyo.getField(ModelNameEnum.FixedAsset, INDIVISIBLE)) return new Set();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.FixedAsset, {
    fields: ['name'],
    filters: { [INDIVISIBLE]: true },
  })) as { name: string }[];
  return new Set(rows.map((r) => String(r.name)));
}

/** True when `party` was admitted as a member on or before `date`. */
function admittedBy(
  rows: Awaited<ReturnType<typeof memberRows>>,
  party: string,
  date: string
): boolean {
  return rows.some(
    (r) => r.party === party && r.memberKind !== LEFT && r.effectiveFrom <= date
  );
}

/**
 * JournalEntry (journalParty.ts): refuse an entry that divides the
 * indivisible fund or an indivisible asset among members (see the header).
 */
export async function assertNotDividedAmongMembers(entry: Doc): Promise<void> {
  const fyo = entry.fyo;
  const lines = (entry.accounts ?? []) as Doc[];
  if (!lines.some((l) => l.party)) return;
  const date = day(entry.date);
  if (!date) return;
  if ((await organizationTypeOn(fyo, date)) !== COOPERATIVE) return;

  const funds = await indivisibleFundAccounts(fyo);
  const assets = await indivisibleAssets(fyo);
  const pos = (v: unknown) => !!v && !(v as Money).isZero?.();
  const touches = lines.some(
    (l) =>
      (funds.includes(String(l.account)) && pos(l.debit)) ||
      (!!l.fixedAsset && assets.has(String(l.fixedAsset)) && pos(l.credit))
  );
  if (!touches) return;

  const rows = await memberRows(fyo);
  for (const l of lines) {
    const party = String(l.party ?? '');
    if (!party || !admittedBy(rows, party, date)) continue;
    const label = `${entry.name ?? 'Journal entry'} row ${
      typeof l.idx === 'number' ? l.idx + 1 : '?'
    } (${String(l.account)})`;
    throw new IndivisibleError(
      'INDIVISIBLE_TO_MEMBER',
      `${label}: The indivisible fund and indivisible assets are never divided among members while the cooperative operates (Art. 87). This row pays ${party}, a member. Nothing was saved.`,
      { field: 'party', party, date }
    );
  }
}

/**
 * The disposal's checks: W5's line for an indivisible asset of a company
 * that is a cooperative on the disposal's day; otherwise none.
 */
export async function indivisibleDisposalChecks(
  fyo: Fyo,
  asset: string,
  date: string,
  proceedsAccount?: string
): Promise<string[]> {
  if ((await organizationTypeOn(fyo, date)) !== COOPERATIVE) return [];
  if (!(await indivisibleAssets(fyo)).has(asset)) return [];
  const funds = await indivisibleFundAccounts(fyo);
  return [
    proceedsAccount && !funds.includes(proceedsAccount)
      ? `${INDIVISIBLE_DISPOSAL_CHECK} ${proceedsNotInFund(proceedsAccount)}`
      : INDIVISIBLE_DISPOSAL_CHECK,
  ];
}
