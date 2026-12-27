/**
 * Issue 310: a message is handed to the agent, which sends it. Everything
 * that decides whether it may go out is read here, in the transaction that
 * writes it and in one turn of the company's queue: nothing is taken over
 * from an earlier read, an earlier message or the call log.
 *
 * Handing it out counts, whatever becomes of it. Without a word from the
 * agent it may have been sent, so it is never given out a second time.
 */
import type { Fyo } from 'fyo';
import {
  companyTimeZoneSync,
  dateIn,
  wallClockIn,
} from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { AgentToolError, validationError } from '../errors';
import { recordApproverAction } from '../selfApproval';
import { ensureRedactionKey, storedKey } from '../secretInputs';
import type { CallHandle } from '../store';
import { assertOwnerThemselves, forgetTheRemoved, OwnerAct } from './acts';
import { mayRemind } from './limits';
import { inOneGo } from './oneGo';
import { AboutDocument, AboutLine, messageText } from './message';
import {
  addressMark,
  AskMessage,
  messageName,
  Outcome,
  writeMessage,
} from './messages';
import { isNote, writeNoteWith } from './note';
import {
  approvedPerson,
  askingNow,
  changeQuestion,
  checkedQuestion,
  closed,
  Checked,
  companyNameOf,
  Question,
  readQuestions,
} from './questions';
import { PEOPLE } from './signedRow';
import { onePerson, people, readSwitch, Switch, unsettled } from './state';
import type { AskChannel, AskLimitValues, AskPerson } from './viewTypes';

const GOOD_MS = 10 * 60_000;
export const QUESTIONS_AT_MOST = 5;

export interface GivenOut {
  number: number;
  person: { id: string; name: string };
  channel: AskChannel;
  /** Nowhere else: no list, no log. */
  address: string;
  text: string;
  goodUntil: string;
  /** The same in the company's time zone. */
  goodUntilHere: string;
  timeZone: string;
  givenOutBefore: boolean;
  questions: string[];
  /** Closed now: there is nothing to ask about them any more. */
  closedNow: { question: string; why: string }[];
}

/* ---- the clock and the day ---- */

const WEEKDAYS =
  'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split(' ');

/** Until when it may be sent: not beyond the owner's hours. */
function insideHours(limits: AskLimitValues, now: Date, zone: string): Date {
  const clock = wallClockIn(now, zone);
  const [day, time] = clock.split('T');
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  const at = time.slice(0, 5);
  const off = limits.daysOff.includes(day);
  if (
    off ||
    !limits.weekdays.includes(weekday) ||
    at < limits.from ||
    at >= limits.to
  )
    throw new AgentToolError(
      'OUTSIDE_HOURS',
      `It is ${WEEKDAYS[weekday - 1]} ${day}, ${at} in ${zone}${
        off ? ', a day off' : ''
      }. The owner lets people be asked from ${limits.from} to ${
        limits.to
      } on ${limits.weekdays.map((d) => WEEKDAYS[d - 1]).join(', ')}${
        limits.daysOff.length ? ', except on the days off' : ''
      }. Nothing was given out and nothing counted.`,
      { now: clock, timeZone: zone, from: limits.from, to: limits.to }
    );
  const [h, m] = limits.to.split(':').map(Number);
  const [ch, cm, cs] = time.split(':').map(Number);
  const left = ((h - ch) * 60 + m - cm) * 60_000 - cs * 1000;
  return new Date(now.getTime() + Math.min(GOOD_MS, left));
}

/**
 * The newest message. After askingNow: one whose seal doesn't fit has stopped
 * everything there, so the newest with a seal is the newest of all. One from
 * before the owner's last "go on" counts no more.
 */
const newest = (s: Switch): AskMessage | undefined =>
  s.messages.all.find((m) => m.messageNumber >= s.numbersFrom);

function refuseEarlierClock(last: AskMessage | undefined, now: Date): void {
  if (!last || now.getTime() >= Date.parse(last.givenOutAt)) return;
  // By hours, it is askingNow's: then the owner has to say to go on.
  throw new AgentToolError(
    'ASKING_STOPPED',
    `The last message was given out at ${last.givenOutAt}, and this computer's clock says that it is earlier now. Nobody is asked until the clock is right.`,
    { why: 'clock' }
  );
}

function refuseOverLimit(
  s: Switch,
  p: AskPerson,
  isTheirs: (m: AskMessage) => boolean,
  now: Date,
  zone: string
): void {
  const day = dateIn(now, zone);
  const today = s.messages.all.filter(
    (m) => dateIn(new Date(m.givenOutAt), zone) === day
  );
  const over = (used: number, of: number, limit: string, who: string) => {
    if (used < of) return;
    throw new AgentToolError(
      'DAY_LIMIT',
      `${used} of ${of} messages were given out ${who}today, and each counts, also one that wasn't sent. Nothing more goes out before tomorrow; only the owner changes the limits.`,
      { limit, used, of, day }
    );
  };
  const { perDay, perPerson } = s.limits;
  const theirs = today.filter(isTheirs);
  over(theirs.length, perPerson, 'person', `to ${p.person} `);
  over(today.length, perDay, 'day', '');
}

/* ---- the message ---- */

const textOf = async (
  fyo: Fyo,
  p: AskPerson,
  messageNumber: number,
  about: (AboutDocument | AboutLine)[],
  askedOn: string | null = null
) =>
  messageText(p.language, {
    personName: p.person,
    companyName: await companyNameOf(fyo),
    messageNumber,
    askedOn,
    // Of one kind: a person is asked about documents or about bank lines.
    about: about as AboutDocument[] | AboutLine[],
  });

function handed(
  m: AskMessage,
  p: AskPerson,
  givenOutBefore: boolean,
  closedNow: GivenOut['closedNow'],
  timeZone: string
): GivenOut {
  return {
    number: m.messageNumber,
    person: { id: p.id, name: p.person },
    channel: p.channel,
    address: p.address,
    text: m.messageText,
    goodUntil: m.goodUntil,
    goodUntilHere: wallClockIn(new Date(m.goodUntil), timeZone),
    timeZone,
    givenOutBefore,
    questions: m.questions,
    closedNow,
  };
}

export interface TakeMessage {
  agentId: string;
  person: string;
  channel: string;
  /** To read a message again that was given out before. */
  number?: number | null;
  /** The number of the message to ask about a second time. */
  reminder?: number | null;
}

/** What the call log keeps: neither the text nor the address. */
export const withoutAddress = (g: GivenOut) => ({
  number: g.number,
  person: g.person.id,
  goodUntil: g.goodUntil,
  questions: g.questions,
  closedNow: g.closedNow,
});

function refuseOtherChannel(p: AskPerson, channel: string): void {
  if (p.channel === channel) return;
  throw new AgentToolError(
    'NOT_YOUR_CHANNEL',
    `channel: the owner approved ${p.person} on ${p.channel}, and nowhere else. If you can't send there, tell the owner. Nothing was given out and nothing counted.`,
    { field: 'channel', approved: p.channel }
  );
}

const nothingToAsk = (p: AskPerson, closedNow: GivenOut['closedNow']) =>
  new AgentToolError(
    'NOT_FOUND',
    closedNow.length
      ? `There is nothing left to ask ${p.person}: what was open is settled or may not be asked any more, and is closed now. Nothing was given out.`
      : `There is no open question to ${p.person}. Write one first, with write_question. Nothing was given out.`,
    { field: 'person', closedNow }
  );

export async function giveOut(
  fyo: Fyo,
  input: TakeMessage,
  call: CallHandle,
  now = new Date()
): Promise<GivenOut> {
  // Broken off after the commit, or asked for by its number: no new one.
  if (call.reference) return giveAgain(fyo, call.reference.name, input, now);
  if (input.number)
    return giveAgain(fyo, messageName(input.number), input, now);
  const key = await ensureRedactionKey(fyo);
  const zone = companyTimeZoneSync(fyo).timeZone;
  const done = await inOneGo(fyo, async () => {
    const s = await askingNow(fyo, now);
    const p = await approvedPerson(fyo, input.person);
    refuseOtherChannel(p, input.channel);
    refuseEarlierClock(newest(s), now);
    const until = insideHours(s.limits, now, zone);
    const mark = addressMark(key, p.address);
    // The same address under another name, or a new address in the place of
    // an earlier one: one person.
    const ids = await onePerson(fyo, p.id);
    const isTheirs = (m: AskMessage) =>
      m.addressMark === mark || ids.has(m.person);
    refuseUnsettled(s, p, isTheirs);
    refuseOverLimit(s, p, isTheirs, now, zone);
    await forgetTheRemoved(fyo, s, now);

    const before = input.reminder
      ? toRemindOf(s, p, input.reminder, ids, now, zone)
      : null;
    const { fits, closedNow } = before
      ? { fits: await stillHold(fyo, p, before), closedNow: [] }
      : await stillToAsk(fyo, p, now);
    if (!fits.length) return { p, closedNow, message: null };
    const number =
      Math.max(
        s.messages.highest,
        s.numbersFrom - 1,
        isNote(s.note) ? s.note.lastMessage : 0
      ) + 1;
    const message: AskMessage = {
      name: messageName(number),
      messageNumber: number,
      person: p.id,
      kind: before ? 'reminder' : 'first',
      remindsOf: before?.name ?? null,
      messageText: await textOf(
        fyo,
        p,
        number,
        fits.map((f) => f.about),
        before && dateIn(new Date(before.givenOutAt), zone)
      ),
      channel: p.channel,
      addressEnd: p.addressEnd,
      addressMark: mark,
      questions: fits.map((f) => f.question.id),
      givenOutAt: now.toISOString(),
      goodUntil: until.toISOString(),
      outcome: null,
      outcomeAt: null,
      outcomeBy: null,
      noReminder: false,
      withoutNumber: fits
        .filter((f) => f.withoutNumber)
        .map((f) => f.question.about.name),
    };
    await writeMessage(fyo, key, message);
    // The second time they stay what they are: asked, in the first message.
    for (const id of before ? [] : message.questions)
      await changeQuestion(fyo, id, {
        state: 'givenOut',
        message: message.name,
      });
    await call.attach('AskMessage', message.name);
    if (isNote(s.note)) writeNoteWith(fyo, { ...s.note, lastMessage: number });
    return { p, closedNow, message };
  });
  // Outside: what is closed stays closed.
  if (!done.message && input.reminder)
    throw noReminder(
      'settled',
      `what message ${input.reminder} asked about is settled or may not be asked any more.`
    );
  if (!done.message) throw nothingToAsk(done.p, done.closedNow);
  return handed(done.message, done.p, false, done.closedNow, zone);
}

/** As long as one may be on its way, no second one follows it. */
function refuseUnsettled(
  s: Switch,
  p: AskPerson,
  isTheirs: (m: AskMessage) => boolean
): void {
  const m = s.messages.all.find((x) => isTheirs(x) && unsettled(x));
  if (!m) return;
  throw new AgentToolError(
    'OUTCOME_UNKNOWN',
    m.outcome
      ? `Nobody knows whether message ${m.messageNumber} to ${p.person} was sent. The owner looks in ${m.channel} and says so on the page “People your agent may ask”. Until then nothing more goes to them.`
      : `Message ${m.messageNumber} to ${p.person} was given out, and you haven't said what became of it. Tell with report_question_message: sent, failed, or unknown if you don't know.`,
    { number: m.messageNumber, outcome: m.outcome }
  );
}

const noReminder = (why: string, words: string) =>
  new AgentToolError(
    'REMINDER_REFUSED',
    `reminder: ${words} Nothing was given out and nothing counted. Don't ask them in your own words.`,
    { field: 'reminder', why }
  );

/** The message that may be followed by a second one, or why not. */
function toRemindOf(
  s: Switch,
  p: AskPerson,
  number: number,
  ids: Set<string>,
  now: Date,
  zone: string
): AskMessage {
  const m = s.messages.all.find((x) => x.messageNumber === number);
  if (!m || m.person !== p.id)
    throw new AgentToolError(
      'NOT_FOUND',
      'reminder: there is no such message to this person.',
      { field: 'reminder' }
    );
  if (m.kind === 'reminder')
    throw noReminder('once', `message ${number} was the second one already.`);
  if (m.outcome !== 'sent')
    throw noReminder('notSent', `message ${number} wasn't sent.`);
  if (m.noReminder)
    throw noReminder(
      'ownerEnded',
      `the owner says that ${p.person} needn't be asked again.`
    );
  const second = s.messages.all.find(
    (x) => x.remindsOf === m.name && x.outcome !== 'failed'
  );
  if (second)
    throw noReminder(
      'once',
      `${p.person} was asked a second time already, in message ${second.messageNumber}.`
    );
  // Tied or not: also one that only says it is about this message.
  const since = s.replies.all.find(
    (r) =>
      r.message === m.name ||
      (r.person !== null && ids.has(r.person) && r.recordedAt >= m.givenOutAt)
  );
  if (since)
    throw noReminder(
      'answered',
      `answer ${since.replyNumber} came after message ${number}. Look at it with the owner.`
    );
  if (
    !mayRemind(
      s.limits,
      dateIn(new Date(m.givenOutAt), zone),
      dateIn(now, zone)
    )
  )
    throw noReminder(
      'tooSoon',
      `two of the owner's working days have to pass after message ${number}.`
    );
  return m;
}

/** Of a message that was sent: what is still to be asked. */
async function stillHold(fyo: Fyo, p: AskPerson, m: AskMessage) {
  const fits: (Checked & { question: Question })[] = [];
  for (const id of m.questions) {
    const [question] = await readQuestions(fyo, { name: id });
    if (question?.state !== 'asked') continue;
    try {
      const { about, sentence } = question;
      fits.push({
        question,
        ...(await checkedQuestion(fyo, p, about, sentence)),
      });
    } catch (err) {
      if (!(err instanceof AgentToolError && whyNotAny(err))) throw err;
    }
  }
  return fits;
}

/** The oldest open questions that still hold; the others are closed. */
async function stillToAsk(fyo: Fyo, p: AskPerson, now: Date) {
  const fits: (Checked & { question: Question })[] = [];
  const closedNow: GivenOut['closedNow'] = [];
  const open = await readQuestions(fyo, { person: p.id, state: 'open' });
  for (const question of open) {
    if (fits.length === QUESTIONS_AT_MOST) break;
    const { about, sentence, id } = question;
    try {
      fits.push({
        question,
        ...(await checkedQuestion(fyo, p, about, sentence)),
      });
    } catch (err) {
      const why = err instanceof AgentToolError && whyNotAny(err);
      if (!why) throw err;
      await changeQuestion(fyo, id, closed(why, now));
      closedNow.push({ question: id, why });
    }
  }
  return { fits, closedNow };
}

function whyNotAny(err: AgentToolError): string | null {
  if (err.code === 'NOT_THEIR_TRANSACTION') return String(err.details?.why);
  return err.code === 'QUESTION_HAS_FORBIDDEN' ? 'sentence' : null;
}

const askedOnOf = (s: Switch, m: AskMessage, zone: string) => {
  const before = s.messages.all.find((x) => x.name === m.remindsOf);
  return before ? dateIn(new Date(before.givenOutAt), zone) : null;
};

/**
 * The same number once more, within its time: the same text, or none. Writes
 * nothing, so its reads need no transaction: the company's calls and acts run
 * one at a time. Everything but the day's count is checked as for a new one.
 */
export async function giveAgain(
  fyo: Fyo,
  name: string,
  input: TakeMessage,
  now = new Date()
): Promise<GivenOut> {
  const s = await askingNow(fyo, now);
  const m = s.messages.all.find((x) => x.name === name);
  if (!m || m.person !== input.person)
    throw new AgentToolError(
      'NOT_FOUND',
      `number: there is no such message to this person.`,
      { field: 'number' }
    );
  const number = m.messageNumber;
  if (m.outcome)
    throw new AgentToolError(
      'OUTCOME_REPORTED',
      `Message ${number} was reported as ${m.outcome} at ${String(
        m.outcomeAt
      )}, so its text isn't given out again.`,
      { number, outcome: m.outcome }
    );
  const zone = companyTimeZoneSync(fyo).timeZone;
  refuseEarlierClock(newest(s), now);
  refuseEarlierClock(m, now);
  const expired = (why: string, words: string) =>
    new AgentToolError(
      'MESSAGE_EXPIRED',
      `Message ${number} ${words}. If you know that it didn't go out, report failed; if you don't know, report unknown and tell the owner.`,
      { number, why, goodUntil: m.goodUntil }
    );
  if (now.getTime() >= Date.parse(m.goodUntil))
    throw expired('time', `was good until ${m.goodUntil}: don't send it now`);
  const p = await approvedPerson(fyo, m.person);
  refuseOtherChannel(p, input.channel);
  insideHours(s.limits, now, zone);
  const about: (AboutDocument | AboutLine)[] = [];
  for (const id of m.questions) {
    const [q] = await readQuestions(fyo, { name: id });
    try {
      if (q)
        about.push((await checkedQuestion(fyo, p, q.about, q.sentence)).about);
    } catch (err) {
      if (!(err instanceof AgentToolError && whyNotAny(err))) throw err;
    }
  }
  if (
    about.length !== m.questions.length ||
    (await textOf(fyo, p, number, about, askedOnOf(s, m, zone))) !==
      m.messageText
  )
    throw expired(
      'changed',
      "doesn't say what is in the books any more: don't send it"
    );
  return handed(m, p, true, [], zone);
}

/* ---- what became of it ---- */

/** Also while questions are stopped: it says what has happened already. */
export async function settle(
  fyo: Fyo,
  number: number,
  outcome: Outcome,
  by: string,
  now: Date,
  mayBe: (m: AskMessage) => boolean
): Promise<AskMessage> {
  const { messages } = await readSwitch(fyo);
  const m = messages.all.find((x) => x.messageNumber === number);
  const key = await storedKey(fyo);
  if (!m || !key)
    throw new AgentToolError(
      'NOT_FOUND',
      `number: there is no message ${number}, or it was changed outside Pacioli.`,
      { field: 'number' }
    );
  if (!mayBe(m))
    throw new AgentToolError(
      'OUTCOME_REPORTED',
      `Message ${number} was reported as ${String(m.outcome)} at ${String(
        m.outcomeAt
      )}, and that stays. ${
        m.outcome === 'unknown'
          ? 'Only the owner settles it now, on the page “People your agent may ask”.'
          : 'If it is wrong, tell the owner.'
      }`,
      { number, outcome: m.outcome }
    );
  const after = { ...m, outcome, outcomeAt: now.toISOString(), outcomeBy: by };
  await writeMessage(fyo, key, after);
  // After a second message the questions stay asked: the first one was sent.
  if (outcome === 'unknown' || m.kind === 'reminder') return after;
  const gone = !(await people(fyo, m.person)).length;
  for (const id of m.questions) {
    const [q] = await readQuestions(fyo, { name: id });
    // In a new message since: that one says what becomes of it.
    if (q?.message && q.message !== m.name) continue;
    await changeQuestion(
      fyo,
      id,
      outcome === 'sent'
        ? // Noted as not sent, and then somebody answered it: it had been.
          { state: 'asked', message: m.name, closedAt: '', closedWhy: '' }
        : // Not sent: to be asked in a new message, if there is still somebody.
          {
            message: '',
            ...(gone ? closed('personRemoved') : { state: 'open' }),
          }
    );
  }
  return after;
}

export const reportMessage = (
  fyo: Fyo,
  input: { agentId: string; number: number; outcome: Outcome },
  now = new Date()
): Promise<AskMessage> =>
  inOneGo(fyo, () =>
    settle(
      fyo,
      input.number,
      input.outcome,
      input.agentId,
      now,
      (m) => !m.outcome
    )
  );

/** The owner, as a Human, has looked in the channel. */
export async function ownerSettles(
  fyo: Fyo,
  body: Record<string, unknown>,
  who: OwnerAct,
  now = new Date()
): Promise<{ number: number; outcome: Outcome }> {
  await assertOwnerThemselves(fyo, who);
  const { outcome } = body;
  const number = Number(body.number);
  if (outcome !== 'sent' && outcome !== 'failed')
    throw validationError([{ field: 'outcome', message: 'sent or failed' }]);
  await inOneGo(fyo, async () => {
    const m = await settle(
      fyo,
      number,
      outcome,
      who.approverId,
      now,
      unsettled
    );
    const [row] = await fyo.db.getAllRaw(PEOPLE.table, {
      fields: ['personName'],
      filters: { name: m.person },
    });
    await recordApproverAction(fyo, {
      action: 'settle_ask_message',
      ...who,
      detail: {
        number,
        outcome,
        contact: m.person,
        person: String(row?.personName ?? m.person),
      },
    });
    await forgetTheRemoved(fyo, await readSwitch(fyo), now);
  });
  return { number, outcome };
}
