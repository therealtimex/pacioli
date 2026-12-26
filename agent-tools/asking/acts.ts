/**
 * Issue 310: what the owner does about asking people: approve a person, one
 * by one, change or remove them, set the limits, turn questions on or stop
 * them, and go on after an older file was put back. The owner's only, as a
 * Human with the owner's key: never a Delegate, a named approver or a tool.
 *
 * **The address is only in that person's row.** So approving takes two steps.
 * `enterPerson` keeps what was typed, which allows nothing yet; `approvePerson`
 * names that row and the mark of what was shown. What waits for a passkey, what
 * it signs and the approver log therefore hold the mark and the address's last
 * characters. A removed person's row is emptied of it, and one that was entered
 * and never approved goes after a day, at the owner's next act.
 *
 * Every act counts up in the limits' row and in the note beside the file
 * (note.ts). While the file may be older than the note, only what refuses more
 * is taken, and it doesn't end that.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { inDbTransaction, withDbTransaction } from 'models/dbTransaction';
import {
  companyTimeZoneSync,
  companyTodaySync,
  dateIn,
} from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from '../companyCopy';
import { countryCodeOf } from '../companyProfile';
import { AgentToolError, validationError } from '../errors';
import { timeOfAct } from '../recordedAct';
import {
  assertDeciderName,
  personName,
  recordApproverAction,
} from '../selfApproval';
import { rowSignature } from '../signInRow';
import { ownerKey } from '../signInSignature';
import { addressOf, CHANNELS, endOf, sameAddress } from './address';
import { limitsOf, tightens } from './limits';
import { exampleMessage, FIELDS_OF } from './message';
import { forgetMarks } from './messages';
import { isNote, writeNoteWith } from './note';
import { closeQuestionsOf } from './questions';
import { readyFor } from './sentence';
import { PEOPLE, Row, rowsOf, writeSigned, LIMITS } from './signedRow';
import {
  APPROVED,
  bankAccounts,
  enteredTooLongAgo,
  LIMITS_ROW,
  madeAt,
  people,
  readSwitch,
  REMOVED,
  Switch,
  unsettled,
} from './state';
import { tillCustomers } from './standsForMany';
import type {
  AskAccount,
  AskChannel,
  AskLanguage,
  AskLimitValues,
  EnteredPerson,
} from './viewTypes';

export interface OwnerAct {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}
type Body = Record<string, unknown>;

const LANGUAGES: AskLanguage[] = ['vi', 'en', 'pl'];
const ENTERED_AT_MOST = 50;

const conflict = (message: string, reason: string) =>
  new AgentToolError('CONFLICT', `${message} Nothing was changed.`, { reason });

export async function assertOwnerThemselves(
  fyo: Fyo,
  who: OwnerAct
): Promise<void> {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      "Only the owner says whom the agent may ask, and when, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'asking' }
    );
  await assertDeciderName(fyo, 'owner', who);
}

async function refuseInCopy(fyo: Fyo): Promise<void> {
  if ((await companyCopy(fyo)).sendsNothing)
    throw new AgentToolError(
      'COPY_ASKS_NOBODY',
      'This company file is a copy, or it is still to be decided whether it is one. Nobody is asked from it, so nothing is approved for that here. Nothing was changed.'
    );
}

function refuseBehind(s: Switch): void {
  if (!s.behind) return;
  throw new AgentToolError(
    'RESTORED_ASKS_NOBODY',
    'This company file may be older than what the owner did last about asking people, so nobody is asked. The owner looks through the list of people first and says to go on. Nothing was changed.'
  );
}

/* ---- people ---- */

const ENTERED_FIELDS = [
  'name',
  'party',
  'partyCreated',
  'bankAccounts',
  'personName',
  'channel',
  'address',
  'language',
  'replaces',
];
/** With the owner's key, so that nobody can find the address by trying. */
function markOf(fyo: Fyo, row: Row): string {
  const key = ownerKey(fyo);
  if (!key) throw new Error('No approver key is set');
  return rowSignature(key.token, 'ask-entered-1', ENTERED_FIELDS, row);
}

const oneOf = <T extends string>(value: unknown, of: T[], field: string): T => {
  if (of.includes(value as T)) return value as T;
  throw validationError([{ field, message: `one of ${of.join(', ')}` }]);
};

async function refuseMany(fyo: Fyo, party: string): Promise<void> {
  if (!(await tillCustomers(fyo)).has(party)) return;
  throw new AgentToolError(
    'STANDS_FOR_MANY',
    `${party} is, or was, the customer of a till, so its documents are many people's. Nobody can be asked about them. Nothing was changed.`,
    { field: 'party' }
  );
}

/** The accounts as asked for, each with when it was made. */
async function accountsOf(fyo: Fyo, value: unknown) {
  const banks = await bankAccounts(fyo);
  const given = Array.isArray(value) ? (value as Partial<AskAccount>[]) : [];
  const bad = (message: string) =>
    validationError([{ field: 'accounts', message }]);
  if (!given.length) throw bad('name at least one bank account');
  const out = given.map((a) => {
    const account = String(a?.account ?? '');
    const created = banks.get(account);
    if (!created) throw bad(`${account || '?'} is no bank account here`);
    const end = a.end ?? null;
    if (end !== null && !/^\d{4}$/.test(String(end)))
      throw bad(
        `${account}: the last 4 digits of its number, or leave them out`
      );
    return { account, created, end: end === null ? null : String(end) };
  });
  if (new Set(out.map((a) => a.account)).size !== out.length)
    throw bad('each bank account once');
  return out.sort((x, y) => (x.account < y.account ? -1 : 1));
}

/**
 * Every write here: together or not at all, and nothing it replaces stays in
 * the file's bytes. An address is written again when it is approved, so
 * clearing up only at its removal would leave the earlier place.
 */
export async function inOneGo<T>(fyo: Fyo, fn: () => Promise<T>): Promise<T> {
  await fyo.db.overwriteFreed(true);
  try {
    return await withDbTransaction(fyo, fn);
  } finally {
    await fyo.db.overwriteFreed(false);
    // The act is done by now, whatever becomes of this. Not where a passkey
    // confirms it: that has a transaction of its own around this one, still
    // open here. An address replaced so stays in the `-wal` of a file that
    // another program put into WAL mode, until the owner's next act without
    // a passkey, or until Pacioli closes the file.
    if (!inDbTransaction(fyo))
      await fyo.db.emptyWriteAheadLog().catch(() => undefined);
  }
}

async function clearOldEntries(fyo: Fyo, now: Date): Promise<number> {
  const entered = (await rowsOf(fyo, PEOPLE)).filter(
    (r) => r.state === 'entered'
  );
  let left = entered.length;
  for (const r of entered) {
    if (!enteredTooLongAgo(r, now)) continue;
    await deleteEntered(fyo, String(r.name));
    left--;
  }
  return left;
}
const deleteEntered = async (fyo: Fyo, id: string) =>
  (
    await fyo.doc.getDoc(PEOPLE.table, id, { skipDocumentCache: true })
  ).delete();

/** Kept for the owner to read before they approve it. */
export async function enterPerson(
  fyo: Fyo,
  body: Body,
  who: OwnerAct,
  now = new Date()
): Promise<EnteredPerson> {
  await assertOwnerThemselves(fyo, who);
  await refuseInCopy(fyo);
  const name = personName(body.person, 'person');
  const channel = oneOf<AskChannel>(body.channel, CHANNELS, 'channel');
  const address = addressOf(channel, body.address, countryCodeOf(fyo));
  const language = oneOf<AskLanguage>(body.language, LANGUAGES, 'language');
  const party = typeof body.party === 'string' ? body.party : '';
  if (!!party === (body.accounts !== undefined))
    throw validationError([
      {
        field: 'party',
        message:
          'a customer or supplier, or, for a person of this company, its bank accounts',
      },
    ]);
  const partyCreated = party ? await madeAt(fyo, party) : null;
  if (party && partyCreated === null)
    throw new AgentToolError('NOT_FOUND', `There is no ${party} here.`, {
      field: 'party',
    });
  if (party) await refuseMany(fyo, party);
  const accounts = party ? [] : await accountsOf(fyo, body.accounts);

  const known = (await people(fyo)).filter((p) => p.state !== 'entered');
  const replaces = body.replaces ? String(body.replaces) : null;
  if (replaces && !known.some((p) => p.id === replaces))
    throw conflict('That person was removed meanwhile.', 'PERSON_GONE');
  const same = known.find(
    (p) =>
      p.id !== replaces &&
      p.state === 'approved' &&
      p.party === (party || null) &&
      p.channel === channel &&
      sameAddress(p.address) === sameAddress(address)
  );
  if (same)
    throw conflict(
      `${same.person} is approved with this address already.`,
      'ALREADY_APPROVED'
    );

  const id = `ASK-${randomBytes(4).toString('hex')}`;
  await inOneGo(fyo, async () => {
    if ((await clearOldEntries(fyo, now)) >= ENTERED_AT_MOST)
      throw conflict(
        `${ENTERED_AT_MOST} people are entered and not approved yet. Approve or discard those first.`,
        'TOO_MANY_ENTERED'
      );
    await fyo.doc
      .getNewDoc(
        PEOPLE.table,
        {
          name: id,
          party,
          partyCreated: partyCreated ?? '',
          bankAccounts: JSON.stringify(accounts),
          personName: name,
          channel,
          address,
          addressEnd: endOf(address),
          language,
          state: 'entered',
          replaces: replaces ?? '',
          enteredAt: now.toISOString(),
        },
        false
      )
      .sync();
  });
  return enteredPerson(fyo, id);
}

/** What the owner reads before approving, also on their own device. */
export async function enteredPerson(
  fyo: Fyo,
  id: string
): Promise<EnteredPerson> {
  const [row] = await rowsOf(fyo, PEOPLE, id);
  const [entered] = await people(fyo, id);
  if (!row || entered?.state !== 'entered')
    throw conflict(
      'This person was approved or discarded, or entered more than a day ago. Enter them again.',
      'NOT_ENTERED'
    );
  const of = entered.party ? 'party' : 'company';
  const { companyName, currency } = await companyWords(fyo);
  return {
    entered,
    mark: markOf(fyo, row),
    example: exampleMessage(entered.language, {
      personName: entered.person,
      companyName,
      of,
      buys: Boolean(entered.party) && (await onlyBuys(fyo, entered.party!)),
      ends: entered.accounts.flatMap((a) => (a.end ? [a.end] : [])),
      currency,
      day: companyTodaySync(fyo),
    }),
    fields: FIELDS_OF[of].filter(
      (f) => f !== 'accountEnd' || entered.accounts.some((a) => a.end)
    ),
    ready: entered.party ? Object.values(readyFor(entered)) : [],
  };
}

async function onlyBuys(fyo: Fyo, party: string): Promise<boolean> {
  const [row] = await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['role'],
    filters: { name: party },
  });
  return row?.role === 'Customer';
}

async function companyWords(fyo: Fyo) {
  const one = async (parent: string, fieldname: string) =>
    String((await fyo.getValue(parent, fieldname)) ?? '');
  return {
    companyName: await one(ModelNameEnum.AccountingSettings, 'companyName'),
    currency: await one(ModelNameEnum.SystemSettings, 'currency'),
  };
}

export async function approvePerson(
  fyo: Fyo,
  body: Body,
  who: OwnerAct
): Promise<{ id: string }> {
  await assertOwnerThemselves(fyo, who);
  await refuseInCopy(fyo);
  const s = await readSwitch(fyo);
  refuseBehind(s);
  const id = String(body.contact ?? '');
  const { entered: p, mark } = await enteredPerson(fyo, id);
  if (mark !== body.mark)
    throw conflict(
      'This person is not entered as it was shown.',
      'NOT_AS_SHOWN'
    );
  // As on the day it was entered: the row holds which record it was.
  const [row] = await rowsOf(fyo, PEOPLE, id);
  if (p.party) {
    if ((await madeAt(fyo, p.party)) !== row.partyCreated)
      throw conflict(`${p.party} isn't the same record any more.`, 'PARTY');
    await refuseMany(fyo, p.party);
  } else if (
    JSON.stringify(await accountsOf(fyo, p.accounts)) !== row.bankAccounts
  )
    throw conflict("A bank account isn't the same any more.", 'ACCOUNT');
  const old = p.replaces ? (await people(fyo, p.replaces))[0] : undefined;
  if (p.replaces && !old)
    throw conflict('That person was removed meanwhile.', 'PERSON_GONE');

  await inOneGo(fyo, async () => {
    const at = timeOfAct();
    if (old) await emptyRow(fyo, old.id, who, at);
    await writeSigned(fyo, PEOPLE, id, {
      state: 'approved',
      addressMark: mark,
      approvedAt: at,
      approvedBy: who.approverId,
    });
    await act(fyo, s, who, APPROVED, {
      contact: id,
      ...named(p),
      addressMark: mark,
      ...(old ? { removed: old.id, inPlaceOf: named(old) } : {}),
    });
  });
  return { id };
}

/** Who it is, for the approver log: never the whole address. */
const named = (p: EnteredPerson['entered']) => ({
  person: p.person,
  party: p.party,
  ...(p.party ? {} : { accounts: p.accounts }),
  channel: p.channel,
  addressEnd: p.addressEnd,
  language: p.language,
});

async function emptyRow(fyo: Fyo, id: string, who: OwnerAct, at: string) {
  await closeQuestionsOf(fyo, id);
  const doc = await fyo.doc.getDoc(PEOPLE.table, id, {
    skipDocumentCache: true,
  });
  await doc.setMultiple({
    state: 'removed',
    address: '',
    removedAt: at,
    removedBy: who.approverId,
    signature: '',
  });
  await doc.sync();
}

/** At once; whoever was only entered goes without a trace. */
export async function removePerson(
  fyo: Fyo,
  body: Body,
  who: OwnerAct
): Promise<{ id: string }> {
  await assertOwnerThemselves(fyo, who);
  const id = String(body.contact ?? '');
  const [p] = await people(fyo, id);
  if (!p)
    throw conflict('There is no such person, or not any more.', 'PERSON_GONE');
  const s = await readSwitch(fyo);
  await inOneGo(fyo, async () => {
    if (p.state === 'entered') return deleteEntered(fyo, id);
    await emptyRow(fyo, id, who, timeOfAct());
    await act(fyo, s, who, REMOVED, { removed: id, ...named(p) });
  });
  return { id };
}

/* ---- limits, the switch, an older file ---- */

/** The new limits; with `on`, questions are turned on under them. */
export async function setLimits(
  fyo: Fyo,
  body: Body,
  who: OwnerAct,
  on = false
): Promise<{ changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  await refuseInCopy(fyo);
  const to = limitsOf(body.limits);
  const s = await readSwitch(fyo);
  if (on || !tightens(s.limits, to)) refuseBehind(s);
  if (on && !(await people(fyo)).some((p) => p.state === 'approved'))
    throw conflict('Approve a person first.', 'NOBODY');
  const same = JSON.stringify(to) === JSON.stringify(s.limits);
  const isOn = s.on && !(isNote(s.note) && s.note.stopped);
  if (same && (!on || isOn)) return { changed: false };
  await inOneGo(fyo, () =>
    act(
      fyo,
      s,
      who,
      on ? 'start_asking' : 'set_ask_limits',
      { from: s.signing === 'signed' ? s.limits : null, to },
      { limits: to, ...(on ? { on } : {}) }
    )
  );
  return { changed: true };
}

export async function stopAsking(
  fyo: Fyo,
  who: OwnerAct
): Promise<{ changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  const s = await readSwitch(fyo);
  if (!s.on && !(isNote(s.note) && !s.note.stopped)) return { changed: false };
  await inOneGo(fyo, () => act(fyo, s, who, 'stop_asking', {}, { on: false }));
  return { changed: true };
}

/**
 * The owner has looked through the people of a file that may be an older one.
 * `people`: exactly those they saw approved, so nobody is approved again whom
 * the page didn't show. Questions stay as they were only if the file and the
 * note both say that they were on.
 */
export async function goOnAsking(
  fyo: Fyo,
  body: Body,
  who: OwnerAct
): Promise<{ changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  await refuseInCopy(fyo);
  const s = await readSwitch(fyo);
  if (!s.behind && !s.clockAhead) return { changed: false };
  const highest = Math.max(s.messages.highest, s.replies.highest);
  if (highest >= LAST_SANE)
    throw conflict(
      `The company file has a message or an answer numbered ${highest}, which Pacioli never gives. Going on can't get past it: put back a backup from before it was there.`,
      'MADE_UP_NUMBER'
    );
  const now = (await people(fyo)).filter((p) => p.state === 'approved');
  const seen = Array.isArray(body.people) ? body.people.map(String) : [];
  if (
    seen.sort().join() !==
    now
      .map((p) => p.id)
      .sort()
      .join()
  )
    throw conflict(
      "These aren't the people who are approved now. Look through the list again.",
      'NOT_AS_SHOWN'
    );
  const on = s.on && isNote(s.note) && !s.note.stopped;
  await inOneGo(fyo, () =>
    act(
      fyo,
      s,
      who,
      'go_on_asking',
      { people: now.map((p) => ({ contact: p.id, ...named(p) })), on },
      { on, goOn: true }
    )
  );
  return { changed: true };
}

const LAST_SANE = 1e9;
const sane = (n: number) =>
  Number.isSafeInteger(n) && n >= 0 && n < LAST_SANE ? n : 0;

/**
 * Counts the act, in the limits' row and in the note, and records it; in the
 * caller's transaction. Each act signs that row again: what today's key hadn't
 * signed isn't taken over. `s`: as it was before the caller wrote anything,
 * since the first person approved has no note yet.
 */
async function act(
  fyo: Fyo,
  s: Switch,
  who: OwnerAct,
  action: string,
  detail: Body,
  change: { limits?: AskLimitValues; on?: boolean; goOn?: boolean } = {}
): Promise<void> {
  const note = isNote(s.note) ? s.note : null;
  const stays = s.behind && !change.goOn;
  // A file that may be an older one keeps its distance to the note.
  const acts =
    (stays ? sane(s.acts) : Math.max(sane(s.acts), note?.acts ?? 0)) + 1;
  const limits = change.limits ?? s.limits;
  // Stopped if the file or the note says so: only the owner's start ends it.
  const on = change.on ?? (s.on && !note?.stopped);
  const lastMessage = Math.max(
    sane(note?.lastMessage ?? 0),
    sane(s.messages.highest)
  );
  const lastReply = Math.max(
    sane(note?.lastReply ?? 0),
    sane(s.replies.highest)
  );
  await writeSigned(fyo, LIMITS, LIMITS_ROW, {
    asking: on,
    perDay: limits.perDay,
    perPerson: limits.perPerson,
    fromTime: limits.from,
    toTime: limits.to,
    weekdays: JSON.stringify(limits.weekdays),
    daysOff: JSON.stringify(limits.daysOff),
    acts,
    // Whatever is missing up to here, the owner has said to go on.
    numbersFrom: change.goOn ? lastMessage + 1 : s.numbersFrom,
    repliesFrom: change.goOn ? lastReply + 1 : s.repliesFrom,
    changedAt: timeOfAct(),
    changedBy: who.approverId,
  });
  await recordApproverAction(fyo, { action, ...who, detail });
  writeNoteWith(fyo, {
    acts: stays ? Math.max((note?.acts ?? 0) + 1, acts + 1) : acts,
    lastMessage,
    lastReply,
    // While it stays behind, what the note said stopped stays so.
    stopped: !on || (stays && (note?.stopped ?? true)),
  });
  await clearOldEntries(fyo, new Date());
  await forgetTheRemoved(fyo, s, new Date());
}

/** The address marks of people who aren't in the list any more (messages.ts). */
export async function forgetTheRemoved(
  fyo: Fyo,
  s: Switch,
  now: Date
): Promise<void> {
  const zone = companyTimeZoneSync(fyo).timeZone;
  const today = dateIn(now, zone);
  const listed = new Set((await people(fyo)).map((p) => p.id));
  await forgetMarks(
    fyo,
    s.messages.all,
    (person) => listed.has(person),
    (m) => !unsettled(m) && dateIn(new Date(m.givenOutAt), zone) < today
  );
}
