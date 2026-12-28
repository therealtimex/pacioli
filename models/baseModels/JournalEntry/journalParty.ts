/**
 * Pacioli (Spike 04 r2, lead decision 1): a party on journal-entry lines.
 *
 * A line on a Receivable or Payable account may name a party. It posts to
 * the ledger row's `party` (rows are kept apart per account and party) and
 * is part of the approval hash. The party counts in `Party.outstandingAmount`
 * (see journalOutstanding), together with the part of its payments that is
 * not allocated to an invoice (unallocatedPayments): a receivable from a
 * journal entry is settled by an ordinary payment, which cannot reference a
 * journal entry (core-verify s04r2 R2).
 *
 * #44 (lead r22): a line on an **untyped balance-sheet leaf** (root Asset or
 * Liability, no `accountType`, e.g. TT133's 141 advances or 3388 other
 * payables) may name a party too, with no role check: the ledger row keeps
 * it and the general ledger reads it per party (an employee's advance or
 * reimbursement). It counts in no party outstanding and no statement or
 * ageing (journalOutstanding and the #45 reads take typed Receivable and
 * Payable accounts only), and the cash flow classification is unchanged.
 *
 * Refused:
 * - a party on any other account (`JOURNAL_PARTY_NOT_ALLOWED`): untyped
 *   Income, Expense and Equity leaves, and every typed account other than
 *   Receivable and Payable (Bank, Cash, Stock, Tax, …);
 * - a party whose role does not fit the account (`PARTY_ROLE_MISMATCH`): a
 *   receivable needs a Customer (or Both), a payable a Supplier (or Both).
 *   A customer advance sits on 131 and a supplier advance on 331, so the
 *   account, not the sign, decides; a party that is both needs role Both.
 * - an unknown party (`PARTY_NOT_FOUND`).
 *
 * #91 (lead, BLOCKED-1 A): a line on an Income leaf that is a contribution
 * account (Account.contribution, own or inherited) may name a party of any
 * role: the donor of a gift recorded without an invoice.
 *
 * #101 part 3's prerequisite (core r109, the lead's option B, as #91): a
 * line on the Shareholder Distributions account (models/sCorp/accounts.ts,
 * an Equity leaf) may name a party when, on the entry's day, the company
 * is an S corporation (the dated type, organizationTypeOn) and the party
 * holds shares (models/sCorp/shareholding.ts; the seller holds on the day
 * of a sale). The shareholder's distribution is then one entry, Dr
 * Shareholder Distributions (the shareholder) / Cr Bank, approved once.
 * Otherwise refused (`JOURNAL_PARTY_NOT_ALLOWED`, `reason`
 * NOT_S_CORPORATION or NOT_A_SHAREHOLDER). The row counts in no
 * outstanding, statement, ageing or 1099 (an Equity account).
 *
 * #100 P1 (core r115; plan-100-partnership.md §2, words-p1 with Product/UX
 * S2-2): for a company that is a partnership on the entry's day, a line on
 * Partners' Capital, Partners' Drawings or a guaranteed-payments account
 * (models/partnership/accounts.ts) **must** name a partner, of any role:
 * - on Partners' Capital and Drawings, anyone who has been a partner by
 *   that day (a partner who left is paid out after their last day, often
 *   in instalments), never someone not yet one;
 * - on a guaranteed payment, a partner of that day.
 * Otherwise refused (`PARTNER_NOT_NAMED`, `PARTNERS_NOT_RECORDED`,
 * `NOT_A_PARTNER`, `NOT_A_PARTNER_ON_DAY`). The rows count in no
 * outstanding, statement, ageing or 1099.
 *
 * Lines without a party, and existing entries, are unchanged. An entry
 * posted while its line was allowed stays valid (#91 v3, postedLines).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { contributionKindOf } from 'models/regionalModels/us/donorAcknowledgment';
import { referencedJournalAmounts } from './journalReference';
import {
  ORGANIZATION_TYPES,
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { SHAREHOLDER_DISTRIBUTIONS } from 'models/sCorp/accounts';
import { holdingsOn, shareholdingHistory } from 'models/sCorp/shareholding';
import {
  PartnerAccountKind,
  partnerAccountKind,
} from 'models/partnership/accounts';
import {
  firstPartnerDay,
  partnerLeftBy,
  partnerChanges,
  partnerShareHistory,
  partnersOn,
} from 'models/partnership/partners';
import { calendarDateString } from 'models/posting/postingContent';
import {
  capitalAtLeaving,
  membersCapitalAccountOf,
  memberRows,
  memberStatusOn,
} from 'models/cooperative/cooperative';
import { assertNotDividedAmongMembers } from 'models/cooperative/indivisible';

export class JournalPartyError extends ValidationError {
  code: string;
  /** core r109: why a distribution line's party was refused. */
  reason?:
    | 'NOT_S_CORPORATION'
    | 'NOT_A_SHAREHOLDER'
    // #100 P1: a partnership's line.
    | 'PARTNER_NOT_NAMED'
    | 'PARTNERS_NOT_RECORDED'
    | 'NOT_A_PARTNER'
    | 'NOT_A_PARTNER_ON_DAY'
    // #113 C1: a cooperative's members' capital line.
    | 'MEMBER_CAPITAL_PARTY'
    // #113 task r113: a return after leaving beyond what they held.
    | 'MEMBER_CAPITAL_RETURN_OVER';
  constructor(
    code: string,
    message: string,
    reason?: JournalPartyError['reason']
  ) {
    super(message);
    this.code = code;
    this.name = 'JournalPartyError';
    if (reason) this.reason = reason;
  }
}

/**
 * core r109: a line on an S corporation's Shareholder Distributions account
 * (an Equity leaf) naming a shareholder of the entry's day. False: not that
 * account, so the usual rule applies. Otherwise throws in words.
 */
async function distributionLine(
  entry: Doc,
  account: string,
  party: string,
  label: string
): Promise<boolean> {
  const fyo = entry.fyo;
  if (account !== SHAREHOLDER_DISTRIBUTIONS) return false;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['rootType', 'isGroup'],
    filters: { name: account },
  })) as { rootType?: string; isGroup?: unknown }[];
  if (row?.rootType !== 'Equity' || row.isGroup) return false;

  const day = calendarDateString(entry.date);
  if (!day) return false;
  const type = await organizationTypeOn(fyo, day);
  if (type !== 's-corp') {
    // core r109b (Product/UX r109 S4-1): the type in words, and the day
    // the company became an S corporation when one is recorded after.
    const typeLabel = ORGANIZATION_TYPES.find((x) => x.value === type)?.label;
    const was = typeLabel
      ? `${/^[AEIOU]/i.test(typeLabel) ? 'an' : 'a'} ${
          /^[A-Z][a-z]/.test(typeLabel)
            ? typeLabel[0].toLowerCase() + typeLabel.slice(1)
            : typeLabel
        }`
      : 'not an S corporation';
    const election = (await organizationTypeHistory(fyo))
      .filter((h) => h.toType === 's-corp' && h.effectiveFrom > day)
      .map((h) => h.effectiveFrom)
      .sort()[0];
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: a party on this equity account is allowed only for an S ` +
        `corporation's shareholder, and the company was ${was} on ${day}. ` +
        (election
          ? `Date the entry on or after ${election}, when it became an S ` +
            `corporation, or leave the party off.`
          : `Leave the party off: no S election is recorded after that day.`),
      'NOT_S_CORPORATION'
    );
  }
  if (!holdingsOn(await shareholdingHistory(fyo), day).has(party)) {
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: a distribution names a shareholder, and ${party} holds no ` +
        `shares on ${day} as recorded. Have the owner record their shares ` +
        `on the Shareholders page, under Lists, first, or name the ` +
        `shareholder of that day.`,
      'NOT_A_SHAREHOLDER'
    );
  }
  return true;
}

const PARTNER_ACCOUNT_WORDS: Record<PartnerAccountKind, string> = {
  capital: "Partners' Capital",
  drawings: "Partners' Drawings",
  guaranteed: 'a guaranteed-payments account',
};

/**
 * #100 P1: a line on a partner account while the company is a partnership
 * on the entry's day: null when it isn't (the usual rule applies), else
 * true when its party is allowed; throws in words otherwise, also for a
 * line with no party.
 */
async function partnerLine(
  entry: Doc,
  account: string,
  party: string,
  label: string
): Promise<boolean | null> {
  const fyo = entry.fyo;
  const kind = await partnerAccountKind(fyo, account);
  if (!kind) return null;
  const day = calendarDateString(entry.date);
  if (!day || (await organizationTypeOn(fyo, day)) !== 'partnership')
    return null;
  const what = PARTNER_ACCOUNT_WORDS[kind];
  if (!party)
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: this row is on ${what}, so it needs the partner it belongs to. Choose the partner on the row.`,
      'PARTNER_NOT_NAMED'
    );
  const changes = partnerChanges(await partnerShareHistory(fyo));
  const now = partnersOn(changes, day);
  const first = firstPartnerDay(changes, party);
  if (!changes.length || (!now && !first))
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: this row is on ${what}, but no partners are recorded by ${day}. The owner records them first.`,
      'PARTNERS_NOT_RECORDED'
    );
  const thatDay = now?.partners.map((p) => p.party) ?? [];
  // r115c: a Closing Entry's guaranteed-payments line moves the year's
  // payments to the partner's share (P2 closes them per partner, dated the
  // year's last day). It is no payment, so it may name a partner who left
  // during the year, as Capital and Drawings do.
  if (kind === 'guaranteed' && entry.entryType !== CLOSING_ENTRY) {
    if (thatDay.includes(party)) return true;
    // r115b (Product/UX as-built S3-1): never suggest recording a partner
    // who left again (they would share profit after leaving).
    const left = partnerLeftBy(changes, party, day);
    if (left)
      throw new JournalPartyError(
        'JOURNAL_PARTY_NOT_ALLOWED',
        `${label}: ${party} left on ${left}, so a guaranteed payment can't go to them. A payment to a partner who has left, for their interest, goes on Partners' Capital or Partners' Drawings, naming them; your US preparer treats it under section 736.`,
        'NOT_A_PARTNER_ON_DAY'
      );
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: a guaranteed payment goes to a partner of that day, and ${party} isn't one on ${day} (${
        thatDay.length
          ? `partners that day: ${thatDay.join(', ')}`
          : 'no partners that day'
      }). Name a partner of that day, or have the owner record ${party}'s share from that day first.`,
      'NOT_A_PARTNER_ON_DAY'
    );
  }
  if (first && first <= day) return true;
  throw new JournalPartyError(
    'JOURNAL_PARTY_NOT_ALLOWED',
    `${label}: this row is on ${what}, and ${party} isn't a partner by ${day} (${
      first ? `their first day is ${first}` : 'no share is recorded for them'
    }). Name a partner, or have the owner record ${party}'s share from that day first.`,
    'NOT_A_PARTNER'
  );
}

/**
 * #113 C1 (core r139; words-c1 C1-3 with Product/UX's S4): a row on a
 * cooperative's members' capital account names a member who holds capital
 * on the entry's day: an official member, or an associate member with
 * capital (through their leaving day). After the leaving day, only a
 * return within what they held (task r113, afterLeavingLine). Null for any other account (the
 * usual rule applies), true when allowed; throws in words otherwise.
 */
async function memberCapitalLine(
  entry: Doc,
  account: string,
  party: string,
  label: string
): Promise<boolean | null> {
  const fyo = entry.fyo;
  const capital = await membersCapitalAccountOf(fyo);
  if (!capital || account !== capital) return null;
  const day = calendarDateString(entry.date) ?? '';
  const head = `${label}: A members' capital row must name a member who holds capital on ${day}.`;
  if (!party)
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${head} Choose the member on the row. Nothing was saved.`,
      'MEMBER_CAPITAL_PARTY'
    );
  const status = memberStatusOn(await memberRows(fyo), party, day);
  if (status && 'left' in status)
    return await afterLeavingLine(entry, capital, party, status.left, label);
  if (
    status &&
    'kind' in status &&
    (status.kind === 'official' || status.kind === 'associate-capital')
  )
    return true;
  const why = status ? 'an associate member without capital' : 'not a member';
  const wayOut = status
    ? `Change ${party}'s kind to associate member with capital, from ${day} or earlier, first.`
    : `Record ${party} as an official member, or an associate member with capital, from ${day} or earlier on the Members page, under Lists, first.`;
  throw new JournalPartyError(
    'JOURNAL_PARTY_NOT_ALLOWED',
    `${head} ${party} isn't one: ${why}. ${wayOut} Nothing was saved.`,
    'MEMBER_CAPITAL_PARTY'
  );
}

/**
 * #113 task r113 (lead's decision, a preview): after a member's leaving
 * day, a members' capital row naming them may only return capital (a
 * debit), and the entry's debits naming them stay within what they held on
 * the leaving day less what was returned since (models/cooperative's
 * capitalAtLeaving). New capital (a credit) stays refused. True when
 * allowed; throws in words otherwise.
 */
async function afterLeavingLine(
  entry: Doc,
  capital: string,
  party: string,
  left: string,
  label: string
): Promise<true> {
  const fyo = entry.fyo;
  const day = calendarDateString(entry.date) ?? '';
  const lines = ((entry.accounts ?? []) as Doc[]).filter(
    (l) => l.account === capital && l.party === party
  );
  const money = (m: Money) => fyo.format(m, 'Currency');
  const amount = (v: unknown) => fyo.pesa(0).add((v as Money) ?? 0);
  if (lines.some((l) => amount(l.credit).isPositive()))
    throw new JournalPartyError(
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: ${party} left the cooperative on ${left}, so no new members' capital can be recorded for them on ${day}. After leaving, their capital can only be returned: what they held on ${left}, less what has been returned since. If they have rejoined, record that on the Members page, under Lists, from ${day} or earlier first. Nothing was saved.`,
      'MEMBER_CAPITAL_PARTY'
    );
  const out = lines.reduce((a, l) => a.add(amount(l.debit)), fyo.pesa(0));
  const { held, returned } = await capitalAtLeaving(fyo, party, left);
  const room = held.sub(returned);
  if (out.lte(room)) return true;
  const why = room.isPositive()
    ? `${party} left the cooperative on ${left} holding ${money(
        held
      )} of members' capital${
        returned.isZero()
          ? ''
          : `; ${money(returned)} of it has been returned since`
      }, so at most ${money(
        room
      )} can still be returned. This entry returns ${money(
        out
      )}. Lower it to ${money(room)} or less.`
    : `${party} left the cooperative on ${left} and has no members' capital left to return: ${
        held.isPositive()
          ? `all ${money(
              held
            )} they held then has been returned. If a return was recorded twice, cancel one first`
          : 'they held none then'
      }.`;
  throw new JournalPartyError(
    'JOURNAL_PARTY_NOT_ALLOWED',
    `${label}: ${why} Nothing was saved.`,
    'MEMBER_CAPITAL_RETURN_OVER'
  );
}

/**
 * models/closing/yearEnd's CLOSING_ENTRY_TYPE (pinned equal in
 * testPartners100): not imported, as yearEnd loads with JournalEntry.
 */
const CLOSING_ENTRY = 'Closing Entry';

/** #44: the roots whose untyped leaves may carry a party (any role). */
const UNTYPED_PARTY_ROOTS: readonly string[] = ['Asset', 'Liability'];

/**
 * An entry stored as submitted: its stored lines by row name (account and
 * party). Otherwise null.
 */
async function postedLines(
  entry: Doc
): Promise<Map<string, { account: string; party: string }> | null> {
  if (
    !entry.name ||
    !(await entry.fyo.db.exists(entry.schemaName, entry.name))
  ) {
    return null;
  }
  const [row] = (await entry.fyo.db.getAllRaw(entry.schemaName, {
    fields: ['submitted'],
    filters: { name: entry.name },
  })) as { submitted?: unknown }[];
  if (!row?.submitted) {
    return null;
  }
  const lines = (await entry.fyo.db.getAllRaw(
    ModelNameEnum.JournalEntryAccount,
    { fields: ['name', 'account', 'party'], filters: { parent: entry.name } }
  )) as { name: string; account?: string; party?: string }[];
  return new Map(
    lines.map((l) => [
      l.name,
      { account: String(l.account ?? ''), party: String(l.party ?? '') },
    ])
  );
}

/**
 * #91 v3 (core-dev P2): the accounts a journal line could name a party on
 * before #91: Receivable, Payable, or an untyped asset or liability. A
 * contribution line's party is a donor, not a payee or a debtor.
 */
export function isPartyLedgerAccount(
  accountType: string | null | undefined,
  rootType: string | null | undefined
): boolean {
  return (
    !!ROLES[accountType ?? ''] ||
    (!accountType && UNTYPED_PARTY_ROOTS.includes(rootType ?? ''))
  );
}

const ROLES: Record<string, string[]> = {
  [AccountTypeEnum.Receivable]: ['Customer', 'Both'],
  [AccountTypeEnum.Payable]: ['Supplier', 'Both'],
};

export async function validateJournalParties(entry: Doc) {
  const fyo = entry.fyo;
  // #91 v3 (core-dev P1, lead option a): an entry stored as submitted had
  // its lines checked when it was posted. Its cancel (or any re-sync) must
  // not be refused because an account's setting changed since, such as a
  // contribution account set back to None. Only lines as they were posted
  // skip: Doc.sync() stores a posted entry's changed line, so a line whose
  // account or party differs from its stored row is checked as before.
  const posted = await postedLines(entry);
  // #113 C3: a cooperative's indivisible fund and assets never go to a
  // member (read across the entry; a posted one stays valid).
  if (!posted) await assertNotDividedAmongMembers(entry);
  for (const line of (entry.accounts ?? []) as Doc[]) {
    const party = line.party as string | undefined;
    const was = posted?.get(String(line.name ?? ''));
    if (was && was.account === line.account && was.party === (party ?? '')) {
      continue;
    }
    const account = line.account as string;
    const label = `${entry.name ?? 'Journal entry'} row ${
      typeof line.idx === 'number' ? line.idx + 1 : '?'
    } (${account})`;
    // #100 P1: a partnership's partner accounts need the partner, of any
    // role, so this is checked with or without a party.
    const partner = account
      ? (await partnerLine(entry, account, party ?? '', label)) ??
        // #113 C1: a cooperative's members' capital needs a member.
        (await memberCapitalLine(entry, account, party ?? '', label))
      : null;
    if (!party) {
      continue;
    }
    // A partner row's party was recorded as a partner, so it exists
    // (partnerLine refuses anyone else first; core-verify r78 S4-1).
    if (partner) continue;
    const accountType = (await fyo.getValue(
      ModelNameEnum.Account,
      account,
      'accountType'
    )) as string | undefined;
    const allowed = ROLES[accountType ?? ''];
    const untypedBalanceSheet =
      !accountType &&
      UNTYPED_PARTY_ROOTS.includes(
        (await fyo.getValue(
          ModelNameEnum.Account,
          account,
          'rootType'
        )) as string
      );
    // #91 (lead, BLOCKED-1 A): a line on an Income leaf that is a
    // contribution account (Cash or In-kind, own or inherited) may name the
    // donor, of any role. Validation only: the ledger row takes the party
    // as for any line, and counts in no outstanding, statement or ageing
    // (those read Receivable and Payable accounts only).
    const contributionLine =
      !allowed &&
      !untypedBalanceSheet &&
      (await contributionKindOf(fyo, account)) !== null &&
      !(await fyo.getValue(ModelNameEnum.Account, account, 'isGroup'));
    // core r109: an S corporation's distribution to a shareholder.
    const distribution =
      !allowed &&
      !untypedBalanceSheet &&
      !contributionLine &&
      (await distributionLine(entry, account, party, label));
    if (
      !allowed &&
      !untypedBalanceSheet &&
      !contributionLine &&
      !distribution
    ) {
      throw new JournalPartyError(
        'JOURNAL_PARTY_NOT_ALLOWED',
        `${label}: a party is allowed only on a Receivable or Payable ` +
          `account, or an asset or liability account without a type (such ` +
          `as advances to employees); this one is ${
            accountType ||
            `an untyped ${String(
              await fyo.getValue(ModelNameEnum.Account, account, 'rootType')
            )} account`
          }.`
      );
    }

    if (!(await fyo.db.exists(ModelNameEnum.Party, party))) {
      throw new JournalPartyError(
        'PARTY_NOT_FOUND',
        `${label}: party ${party} does not exist.`
      );
    }

    // #44: an untyped asset or liability line takes any party role; so
    // does a contribution line (#91) and a distribution line (r109: a
    // shareholder is any party, plan-101 S4-2).
    if (!allowed) {
      continue;
    }

    const role = (await fyo.getValue(ModelNameEnum.Party, party, 'role')) as
      | string
      | undefined;
    if (!allowed.includes(role ?? '')) {
      throw new JournalPartyError(
        'PARTY_ROLE_MISMATCH',
        `${label}: ${party} is a ${role || 'party without a role'}; a ` +
          `${String(accountType)} account takes a ${allowed.join(
            ' or '
          )} party. ` +
          `Set the party's role to Both if it is a customer and a supplier.`
      );
    }
  }
}

/** The distinct parties named on the entry's lines. */
export function journalParties(entry: Doc): string[] {
  return [
    ...new Set(
      ((entry.accounts ?? []) as Doc[])
        .map((line) => line.party as string | undefined)
        .filter((p): p is string => !!p)
    ),
  ];
}

/**
 * A party's balance from its live journal-entry ledger rows: on receivable
 * accounts debit − credit (what it owes), on payable accounts credit − debit
 * (what is owed to it). Spike 06 WP10: less its lines that settle an invoice
 * (journalReference.ts), which the invoice's outstanding holds.
 */
export async function journalOutstanding(
  fyo: Fyo,
  party: string
): Promise<{ receivable: Money; payable: Money }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      party,
      referenceType: ModelNameEnum.JournalEntry,
      reverted: false,
    },
  })) as { account: string; debit: string; credit: string }[];

  let receivable = fyo.pesa(0);
  let payable = fyo.pesa(0);
  const types = new Map<string, string | undefined>();
  const referenced = await referencedJournalAmounts(fyo, party);
  const all = [
    ...rows,
    ...[...referenced].map(([account, net]) => ({
      account,
      debit: net.neg().store,
      credit: '0',
    })),
  ];
  for (const row of all) {
    if (!types.has(row.account)) {
      types.set(
        row.account,
        (await fyo.getValue(
          ModelNameEnum.Account,
          row.account,
          'accountType'
        )) as string | undefined
      );
    }

    const net = fyo.pesa(row.debit ?? 0).sub(row.credit ?? 0);
    const type = types.get(row.account);
    if (type === AccountTypeEnum.Receivable) {
      receivable = receivable.add(net);
    } else if (type === AccountTypeEnum.Payable) {
      payable = payable.sub(net);
    }
  }

  return { receivable, payable };
}

/**
 * The part of a party's live payments not allocated to an invoice
 * (amount − Σ `for` amounts; the write-off is part of `amount`, Spike 05
 * WP1.2), on the side of the party's account
 * (`account` is credited, `paymentAccount` debited, whatever the
 * paymentType): an advance, or the settlement of a journal-entry balance. Upstream left it out of the party's outstanding,
 * which then disagreed with the ledger.
 */
export async function unallocatedPayments(
  fyo: Fyo,
  party: string
): Promise<{ receivable: Money; payable: Money }> {
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'account', 'paymentAccount', 'amount', 'roundOff'],
    filters: { party, submitted: true, cancelled: false },
  })) as {
    name: string;
    account: string;
    paymentAccount: string;
    amount?: string;
    roundOff?: string | null;
  }[];

  let receivable = fyo.pesa(0);
  let payable = fyo.pesa(0);
  if (!payments.length) {
    return { receivable, payable };
  }

  const allocated = new Map<string, Money>();
  for (const row of (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'amount'],
    filters: { parent: ['in', payments.map((p) => p.name)] },
  })) as { parent: string; amount?: string }[]) {
    allocated.set(
      row.parent,
      (allocated.get(row.parent) ?? fyo.pesa(0)).add(row.amount ?? 0)
    );
  }

  for (const p of payments) {
    // Issue 420: a rounding difference is on no party's account.
    const left = fyo
      .pesa(p.amount ?? 0)
      .sub(p.roundOff ?? 0)
      .sub(allocated.get(p.name) ?? 0);
    if (!left.isPositive()) {
      continue;
    }

    // By the side of the posting, not by paymentType: Payment.getPosting
    // always debits `paymentAccount` and credits `account`, and until issue
    // 271 the paymentType formula followed the party's role, so an older
    // payment to a role-Both party's 331 can be stored as a Receive
    // (core-verify s04r2 r2). Whichever of the two is a receivable or payable account is the
    // party's; as a debit − credit amount on it:
    for (const [partyAccount, net] of [
      [p.account, left.neg()],
      [p.paymentAccount, left],
    ] as const) {
      const type = (await fyo.getValue(
        ModelNameEnum.Account,
        partyAccount,
        'accountType'
      )) as string | undefined;
      if (type === AccountTypeEnum.Receivable) {
        receivable = receivable.add(net);
      } else if (type === AccountTypeEnum.Payable) {
        payable = payable.sub(net);
      }
    }
  }

  return { receivable, payable };
}

/**
 * What a party's outstanding adds to its invoices' outstanding amounts:
 * its journal-entry lines and its unallocated payments.
 */
export async function partyLedgerOutstanding(
  fyo: Fyo,
  party: string
): Promise<{ receivable: Money; payable: Money }> {
  const journal = await journalOutstanding(fyo, party);
  const payments = await unallocatedPayments(fyo, party);
  return {
    receivable: journal.receivable.add(payments.receivable),
    payable: journal.payable.add(payments.payable),
  };
}

/** Refreshes the outstanding amount of every party on the entry. */
export async function updateJournalParties(entry: Doc) {
  for (const party of journalParties(entry)) {
    const doc = await entry.fyo.doc.getDoc(ModelNameEnum.Party, party);
    await (
      doc as Doc & { updateOutstandingAmount(): Promise<void> }
    ).updateOutstandingAmount();
  }
}
