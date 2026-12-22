/**
 * Pacioli (issue 265, task co1 round 2 step 5): income in a journal entry
 * said to be for members. The law asks for an official member and their
 * written agreement whatever the document (Law 17/2023 Art. 4(1)), so an
 * entry's income follows the invoice's rule. Who it is with, in this order:
 * 1. the member the owner's mark names: by that member's agreement;
 * 2. else the only customer or supplier on the entry's other side: as an
 *    invoice to them;
 * 3. several of them: with members when all are official members with an
 *    agreement that day, else it waits (whose part is whose?);
 * 4. nobody: it waits, until the owner names the member or says otherwise.
 *
 * A customer or supplier is a party on a receivable or payable account (131,
 * 331), so an employee whose advance (141) took the money is none. The other
 * side is the debits, or the credits for a line that lowers income. A mark
 * may not name a member against them (`mayName`), as on an invoice.
 *
 * A cost stays as it is marked.
 */
import type { Fyo } from 'fyo';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { agreementOn, Agreements } from 'models/cooperative/agreements';
import { isOfficialOn, MemberRow } from 'models/cooperative/cooperative';
import type { CooperativePurpose } from 'models/cooperative/linePurposes';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

/** An entry's customers and suppliers by side, each once, in line order. */
export interface EntryParties {
  date: string;
  debit: string[];
  credit: string[];
}

export interface EntryPartyLine {
  account: string;
  party: string;
  /** Whether it is a debit. */
  debit: boolean;
}

export interface EntryIncome {
  /** `nobody`, `several` and `agreement` wait: it isn't known. */
  side: 'members' | 'others' | 'agreement' | 'nobody' | 'several';
  /** Who it is about: the member, the party, or all of several. */
  parties: string[];
  /** Its official members under an agreement: whose business it is. */
  members: string[];
  /** Said to be for members, but counted with others, and why. */
  left?: 'notMember' | 'outside';
}

const text = (v: unknown) => String(v ?? '');

/** The accounts whose party is a customer or a supplier. */
export async function tradeAccounts(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: {
      accountType: [
        'in',
        [AccountTypeEnum.Receivable, AccountTypeEnum.Payable],
      ],
    } as never,
  })) as Record<string, unknown>[];
  return new Set(rows.map((r) => text(r.name)));
}

/** One entry's customers and suppliers, from its lines. */
export function partiesOfLines(
  date: string,
  lines: readonly EntryPartyLine[],
  trade: ReadonlySet<string>
): EntryParties {
  const out: EntryParties = { date, debit: [], credit: [] };
  for (const { account, party, debit } of lines) {
    const side = debit ? out.debit : out.credit;
    if (party && trade.has(account) && !side.includes(party)) side.push(party);
  }
  return out;
}

/** Who a line is with: those on the entry's other side. */
export const otherSide = (entry: EntryParties, lowersIncome: boolean) =>
  lowersIncome ? entry.credit : entry.debit;

/** The date and parties of one entry, or of every entry in one read. */
export async function entryParties(
  fyo: Fyo,
  entry?: string
): Promise<Map<string, EntryParties>> {
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    ...(entry === undefined ? {} : { filters: { name: entry } }),
  })) as Record<string, unknown>[];
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'party', 'account', 'debit'],
    filters: {
      party: ['!=', ''],
      ...(entry === undefined ? {} : { parent: entry }),
    } as never,
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const byEntry = new Map<string, EntryPartyLine[]>();
  for (const l of lines) {
    const parent = text(l.parent);
    const of = byEntry.get(parent) ?? [];
    byEntry.set(parent, of);
    of.push({
      account: text(l.account),
      party: text(l.party),
      debit: Number(l.debit ?? 0) !== 0,
    });
  }
  const trade = await tradeAccounts(fyo);
  return new Map(
    heads.map((h) => [
      text(h.name),
      partiesOfLines(
        calendarDateString(h.date) ?? '',
        byEntry.get(text(h.name)) ?? [],
        trade
      ),
    ])
  );
}

/**
 * Whether the owner's mark may name a member beside the entry's own
 * customers and suppliers:
 * - `several`: no, whose part is whose isn't known;
 * - `party`: no, it is with one who isn't that member (they may be of that
 *   member's household, which the mark then says);
 * - `official`: no, a household is named, but it is with an official member.
 */
export function mayName(
  parties: readonly string[],
  named: { member: string; ofHousehold: boolean },
  isOfficial: (party: string) => boolean
): 'yes' | 'several' | 'party' | 'official' {
  if (parties.length > 1) return 'several';
  const [party] = parties;
  if (!party) return 'yes';
  if (named.ofHousehold) return isOfficial(party) ? 'official' : 'yes';
  return party === named.member ? 'yes' : 'party';
}

/** Where such income counts; `purpose` is one of the members' purposes. */
export function entryIncome(
  p: {
    purpose: CooperativePurpose;
    marked: boolean;
    member: string;
    /** A debit on an income account. */
    lowersIncome: boolean;
  },
  entry: EntryParties,
  books: {
    members: readonly MemberRow[];
    agreements: Agreements;
    /** False: a member the owner named, as named. */
    checkMembers: boolean;
  }
): EntryIncome {
  const { date } = entry;
  const official = (party: string) =>
    isOfficialOn([...books.members], party, date);
  const byAgreement = (party: string): EntryIncome => {
    const on = agreementOn(books.agreements, party, date);
    if (on === 'covered')
      return { side: 'members', parties: [party], members: [party] };
    return on === 'none'
      ? { side: 'agreement', parties: [party], members: [] }
      : { side: 'others', parties: [party], members: [], left: 'outside' };
  };
  const notMember = (party: string): EntryIncome => ({
    side: 'others',
    parties: [party],
    members: [],
    left: 'notMember',
  });
  if (p.member)
    return !books.checkMembers || official(p.member)
      ? byAgreement(p.member)
      : notMember(p.member);

  const parties = otherSide(entry, p.lowersIncome);
  if (!parties.length) return { side: 'nobody', parties, members: [] };
  const [party] = parties;
  if (parties.length === 1) {
    if (official(party)) return byAgreement(party);
    // Somebody else may pay the fee, or buy members' produce resold.
    return p.purpose === 'member-brokering' ||
      (p.purpose === 'member-produce' && p.marked)
      ? { side: 'members', parties, members: [] }
      : notMember(party);
  }
  const each = parties.map((x) => (official(x) ? byAgreement(x) : null));
  if (each.every((e) => e?.side === 'members'))
    return { side: 'members', parties, members: parties };
  // Only agreements to record are missing: the first one says so.
  if (each.every((e) => e && e.side !== 'others'))
    return each.find((e) => e?.side === 'agreement')!;
  return { side: 'several', parties, members: [] };
}
