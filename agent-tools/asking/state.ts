/**
 * Issue 310: whom the agent may ask now, and whether anybody at all. Read
 * from the file each time, so a stop, a removal or another owner's key holds
 * from the next question on, also for a message given out but not sent yet.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from '../companyCopy';
import { APPROVER_ACTION } from '../selfApproval';
import { Messages, Numbered, readMessages } from './messages';
import { isNote, NoteRead, readNote } from './note';
import { AskReply, readReplies } from './replies';
import { LIMITS, PEOPLE, Row, rowsOf, signingOf } from './signedRow';
import { tillCustomers } from './standsForMany';
import type { SamePerson } from './replies';
import type {
  AskAccount,
  AskingStopped,
  AskingView,
  AskMessageView,
  AskLimitValues,
  AskPerson,
  AskPersonState,
} from './viewTypes';

export const LIMITS_ROW = 'limits';
export const REMOVED = 'remove_ask_person';
export const APPROVED = 'approve_ask_person';

const ENTERED_MS = 24 * 3_600_000;
/**
 * Entered more than a day ago and never approved: it can't be approved any
 * more, and isn't shown. The row itself goes at the owner's next act, since
 * reading writes nothing.
 */
export const enteredTooLongAgo = (row: Row, now = new Date()): boolean =>
  row.state === 'entered' &&
  !(now.getTime() < Date.parse(String(row.enteredAt)) + ENTERED_MS);

/** Small on purpose; the owner may choose others. */
export const FIRST_LIMITS: AskLimitValues = {
  perDay: 5,
  perPerson: 1,
  from: '09:00',
  to: '17:00',
  weekdays: [1, 2, 3, 4, 5],
  daysOff: [],
};

/** The limits' row and the note beside the file, together. */
export interface Switch {
  /** Only what today's key signed; otherwise the first limits, and off. */
  limits: AskLimitValues;
  on: boolean;
  signing: 'none' | 'signed' | 'earlierKey' | 'changed';
  /** The owner's acts, by the file. */
  acts: number;
  /** The messages are counted from this one: the owner said to go on there. */
  numbersFrom: number;
  messages: Messages;
  /** The same for the answers. */
  repliesFrom: number;
  replies: Numbered<AskReply>;
  note: NoteRead;
  /** The file may be older than what the owner did last. */
  behind: boolean;
  /** The last message is from well after now: a clock was or is wrong. */
  clockAhead: boolean;
}

const list = <T>(text: unknown): T[] => {
  const v: unknown = JSON.parse(String(text || '[]'));
  if (!Array.isArray(v)) throw new Error('no list');
  return v as T[];
};

/** A clock set right again by minutes: only waited for (giving.ts). */
const CLOCK_MS = 3_600_000;

export async function readSwitch(fyo: Fyo, now = new Date()): Promise<Switch> {
  const [row] = await rowsOf(fyo, LIMITS, LIMITS_ROW);
  const signing = row ? signingOf(fyo, LIMITS, row) : 'none';
  const acts = Number(row?.acts ?? 0);
  const note = readNote();
  // Only what today's key signed can skip numbers that are missing.
  const numbersFrom =
    signing === 'signed' ? Math.max(1, Number(row.numbersFrom ?? 1)) : 1;
  const messages = await readMessages(fyo, numbersFrom);
  const given = Math.max(messages.highest, numbersFrom - 1);
  const repliesFrom =
    signing === 'signed' ? Math.max(1, Number(row.repliesFrom ?? 1)) : 1;
  const replies = await readReplies(fyo, repliesFrom);
  const answered = Math.max(replies.highest, repliesFrom - 1);
  const people = await fyo.db.getAllRaw(PEOPLE.table, { fields: ['state'] });
  // Entered only: nobody said yes to anything yet.
  const any = !!row || people.some((p) => p.state !== 'entered');
  return {
    limits:
      row && signing === 'signed'
        ? {
            perDay: Number(row.perDay),
            perPerson: Number(row.perPerson),
            from: String(row.fromTime),
            to: String(row.toTime),
            weekdays: list<number>(row.weekdays),
            daysOff: list<string>(row.daysOff),
          }
        : FIRST_LIMITS,
    on: signing === 'signed' && !!row.asking,
    signing,
    acts,
    numbersFrom,
    messages,
    repliesFrom,
    replies,
    note,
    // Not those before the owner's last "go on".
    clockAhead: messages.all.some(
      (m) =>
        m.messageNumber >= numbersFrom &&
        Date.parse(m.givenOutAt) > now.getTime() + CLOCK_MS
    ),
    behind:
      !messages.whole ||
      !replies.whole ||
      (note !== 'nowhere' &&
        (isNote(note)
          ? // A row that was changed may say any number.
            note.acts > acts ||
            note.lastMessage > given ||
            note.lastReply > answered ||
            (note.acts > 0 && signing === 'changed')
          : any)),
  };
}

export function whyStopped(s: Switch, isCopy: boolean): AskingStopped | null {
  if (isCopy) return 'copy';
  if (s.behind) return s.note === 'unreadable' ? 'noteUnreadable' : 'restored';
  if (s.clockAhead) return 'clock';
  if (s.signing === 'earlierKey' || s.signing === 'changed') return s.signing;
  // The file or the note: either is enough.
  return !s.on || (isNote(s.note) && s.note.stopped) ? 'switchedOff' : null;
}

/** What each person is checked against, read once. */
interface Books {
  parties: Map<string, string>;
  tills: Set<string>;
  banks: Map<string, string>;
  /** By the approver log, whatever their row says. */
  removed: Set<string>;
}

export async function bankAccounts(fyo: Fyo): Promise<Map<string, string>> {
  const rows = await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'created'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  });
  return new Map(rows.map((r) => [String(r.name), String(r.created)]));
}

/** When this customer or supplier was made: another one can get its name. */
export async function madeAt(fyo: Fyo, party: string): Promise<string | null> {
  const [row] = await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['created'],
    filters: { name: party },
  });
  return row ? String(row.created) : null;
}

/**
 * Whoever was removed, or replaced by a new approval, as the owner's acts say
 * it. A made-up act can end an approval, but never bring one back.
 */
export async function recordedRemovals(fyo: Fyo): Promise<Set<string>> {
  const acts = await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['detail'],
    filters: { action: ['in', [REMOVED, APPROVED]] },
  });
  const out = new Set<string>();
  for (const { detail } of acts)
    try {
      const d = JSON.parse(String(detail)) as Record<string, unknown>;
      if (typeof d.removed === 'string') out.add(d.removed);
    } catch {
      // Not one of Pacioli's.
    }
  return out;
}

async function books(fyo: Fyo, rows: Row[]): Promise<Books> {
  const parties = new Map<string, string>();
  for (const party of new Set(rows.map((r) => String(r.party ?? '')))) {
    const made = party ? await madeAt(fyo, party) : null;
    if (made !== null) parties.set(party, made);
  }
  return {
    parties,
    tills: await tillCustomers(fyo),
    banks: await bankAccounts(fyo),
    removed: await recordedRemovals(fyo),
  };
}

type StoredAccount = AskAccount & { created: string };
const accountsIn = (row: Row): StoredAccount[] =>
  list<StoredAccount>(row.bankAccounts);

function stateOf(fyo: Fyo, row: Row, b: Books): AskPersonState {
  if (row.state === 'entered') return 'entered';
  const signing = signingOf(fyo, PEOPLE, row);
  if (signing !== 'signed') return signing;
  if (!row.party)
    return accountsIn(row).every((a) => b.banks.get(a.account) === a.created)
      ? 'approved'
      : 'accountChanged';
  const party = String(row.party);
  if (b.parties.get(party) !== String(row.partyCreated)) return 'partyChanged';
  return b.tills.has(party) ? 'standsForMany' : 'approved';
}

function personOf(fyo: Fyo, row: Row, b: Books): AskPerson {
  const text = (v: unknown) => (v ? String(v) : null);
  let accounts: AskAccount[] = [];
  try {
    accounts = accountsIn(row).map(({ account, end }) => ({ account, end }));
  } catch {
    // Changed in the file: its signature says so.
  }
  return {
    id: String(row.name),
    person: String(row.personName),
    party: text(row.party),
    accounts,
    channel: row.channel as AskPerson['channel'],
    address: String(row.address ?? ''),
    addressEnd: String(row.addressEnd ?? ''),
    language: row.language as AskPerson['language'],
    state: stateOf(fyo, row, b),
    replaces: text(row.replaces),
    approvedAt: text(row.approvedAt),
    approvedBy: text(row.approvedBy),
  };
}

/**
 * Everybody who isn't removed, by name; or only the one with this id. Nobody
 * who was entered too long ago.
 */
export async function people(fyo: Fyo, id?: string): Promise<AskPerson[]> {
  const rows = await rowsOf(fyo, PEOPLE, id);
  const b = await books(fyo, rows);
  return rows
    .filter(
      (r) =>
        r.state !== 'removed' &&
        !b.removed.has(String(r.name)) &&
        !enteredTooLongAgo(r)
    )
    .map((r) => personOf(fyo, r, b))
    .sort((x, y) => x.person.localeCompare(y.person));
}

/**
 * This contact and those whose place it took: one person, whose address the
 * owner changed.
 */
export async function onePerson(fyo: Fyo, id: string): Promise<Set<string>> {
  return idsBefore(await replaced(fyo), id);
}

/** By id, the one it was entered in the place of; '': none. */
async function replaced(fyo: Fyo): Promise<Map<string, string>> {
  const rows = await fyo.db.getAllRaw(PEOPLE.table, {
    fields: ['name', 'replaces'],
  });
  return new Map(rows.map((r) => [String(r.name), String(r.replaces ?? '')]));
}

function idsBefore(before: Map<string, string>, id: string): Set<string> {
  const ids = new Set<string>();
  for (let next = id; next && !ids.has(next); next = before.get(next) ?? '')
    ids.add(next);
  return ids;
}

/** "Change" can also put somebody else in their place: another name or customer. */
const whoIs = (row: Row | undefined): string =>
  JSON.stringify([row?.personName, row?.party, row?.partyCreated]);

/** See SamePerson: a later address counts only while it is approved. */
export async function personsSame(fyo: Fyo): Promise<SamePerson> {
  const before = await replaced(fyo);
  const rows = new Map(
    (await rowsOf(fyo, PEOPLE)).map((r) => [String(r.name), r])
  );
  const approved = new Set(
    (await people(fyo)).filter((p) => p.state === 'approved').map((p) => p.id)
  );
  return (from, to) => {
    if (!from || !to) return false;
    if (from === to) return true;
    const chain = [...idsBefore(before, from)];
    const theirs = chain.slice(0, chain.indexOf(to) + 1);
    return (
      approved.has(from) &&
      theirs.length > 0 &&
      theirs.every((id) => whoIs(rows.get(id)) === whoIs(rows.get(from)))
    );
  };
}

const MESSAGES_SHOWN = 100;

/** Nobody knows yet whether it was sent. */
export const unsettled = (m: { outcome: string | null }) =>
  !m.outcome || m.outcome === 'unknown';

async function messagesShown(fyo: Fyo, s: Switch): Promise<AskMessageView[]> {
  const names = new Map(
    (
      await fyo.db.getAllRaw(PEOPLE.table, { fields: ['name', 'personName'] })
    ).map((r) => [String(r.name), String(r.personName)])
  );
  return s.messages.all
    .filter((m, i) => i < MESSAGES_SHOWN || unsettled(m))
    .map((m) => ({
      number: m.messageNumber,
      person: names.get(m.person) ?? m.person,
      channel: m.channel,
      addressEnd: m.addressEnd,
      text: m.messageText,
      givenOutAt: m.givenOutAt,
      outcome: m.outcome,
      outcomeAt: m.outcomeAt,
      settledBy: Number(/^reply-(\d+)$/.exec(m.outcomeBy ?? '')?.[1]) || null,
      noReminder: m.noReminder,
      withoutNumber: m.withoutNumber,
    }));
}

/** For the owner's page alone, with its answers (besideView.ts): it has the whole addresses. */
export async function askingView(
  fyo: Fyo
): Promise<Omit<AskingView, 'answers'>> {
  const s = await readSwitch(fyo);
  const { sendsNothing } = await companyCopy(fyo);
  return {
    stopped: whyStopped(s, sendsNothing),
    limits: s.limits,
    timeZone: (await companyTimeZone(fyo)).timeZone,
    people: await people(fyo),
    messages: await messagesShown(fyo, s),
    bankAccounts: [...(await bankAccounts(fyo)).keys()],
  };
}
