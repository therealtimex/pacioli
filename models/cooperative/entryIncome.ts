/**
 * Pacioli (issue 265, task co1 round 2 step 5): income in a journal entry
 * said to be for members. The law asks for an official member and their
 * written agreement whatever the document (Law 17/2023 Art. 4(1)), so an
 * entry's income follows the invoice's rule. Who it is with, in this order:
 * 1. the member the owner's mark names: by that member's agreement;
 * 2. else the only party on the entry's other lines (an income line can't
 *    carry one): as an invoice to that party;
 * 3. several parties: with members when all of them are official members
 *    with an agreement that day, else it waits (whose part is whose?);
 * 4. nobody: it waits, until the owner names the member or says otherwise.
 *
 * The same for a line that lowers income. A cost stays as it is marked.
 */
import type { Fyo } from 'fyo';
import { Agreement, agreementOn } from 'models/cooperative/agreements';
import { isOfficialOn, MemberRow } from 'models/cooperative/cooperative';
import type { CooperativePurpose } from 'models/cooperative/linePurposes';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

export interface EntryParties {
  date: string;
  /** On its lines, each once, in their order. */
  parties: string[];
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

/** The date and parties of one entry, or of every entry in one read. */
export async function entryParties(
  fyo: Fyo,
  entry?: string
): Promise<Map<string, EntryParties>> {
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    ...(entry === undefined ? {} : { filters: { name: entry } }),
  })) as Record<string, unknown>[];
  const out = new Map(
    heads.map((h) => [
      text(h.name),
      { date: calendarDateString(h.date) ?? '', parties: [] as string[] },
    ])
  );
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'party'],
    filters: {
      party: ['!=', ''],
      ...(entry === undefined ? {} : { parent: entry }),
    } as never,
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  for (const l of lines) {
    const parties = out.get(text(l.parent))?.parties;
    const party = text(l.party);
    if (parties && party && !parties.includes(party)) parties.push(party);
  }
  return out;
}

/** Where such income counts; `purpose` is one of the members' purposes. */
export function entryIncome(
  p: { purpose: CooperativePurpose; marked: boolean; member: string },
  entry: EntryParties,
  books: {
    members: readonly MemberRow[];
    agreements: readonly Agreement[];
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

  const { parties } = entry;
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
