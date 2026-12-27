/**
 * Issue 310: the messages given out, by their numbers. What may still go out
 * today is counted from them, so a row that was deleted, moved to another day
 * or made up has to be seen: the numbers have no gaps, and each row carries a
 * seal. If either doesn't fit, the file counts as an older one, and nobody is
 * asked until the owner says to go on.
 *
 * Seal and address mark are made with the company's redaction key, which
 * never changes. With the owner's key, a new one would make today's messages
 * to a person look like somebody else's.
 */
import { createHmac } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { storedKey } from '../secretInputs';
import { sameSignature } from '../signInRow';
import { sameAddress } from './address';
import { goesFrom, inOneGo } from './oneGo';
import type { AskChannel } from './viewTypes';

export const MESSAGE = 'AskMessage';
export type Outcome = 'sent' | 'failed' | 'unknown';

export interface AskMessage {
  name: string;
  messageNumber: number;
  person: string;
  kind: 'first' | 'reminder';
  /** A reminder: the message it is the second one for. */
  remindsOf: string | null;
  messageText: string;
  channel: AskChannel;
  addressEnd: string;
  addressMark: string;
  /** Ids, in the order of the text. */
  questions: string[];
  /** Instants, as ISO text. */
  givenOutAt: string;
  goodUntil: string;
  /** Null: nobody has said yet. */
  outcome: Outcome | null;
  outcomeAt: string | null;
  outcomeBy: string | null;
  /** The owner: they needn't be asked again. */
  noReminder: boolean;
  /** Documents whose number doesn't look like one, so it isn't in the text. */
  withoutNumber: string[];
}

/** The order of the seal. */
const FIELDS = [
  'name',
  'messageNumber',
  'person',
  'kind',
  'remindsOf',
  'messageText',
  'channel',
  'addressEnd',
  'addressMark',
  'questions',
  'givenOutAt',
  'goodUntil',
  'outcome',
  'outcomeAt',
  'outcomeBy',
  'noReminder',
  'withoutNumber',
] as const;
type Row = Record<string, unknown>;

export const keyed = (key: string, v: string, parts: unknown[]) =>
  createHmac('sha256', key)
    .update([v, JSON.stringify(parts)].join('\0'))
    .digest('hex');
const sealOf = (key: string, row: Row) =>
  keyed(
    key,
    'ask-message-1',
    FIELDS.map((f) => String(row[f] ?? ''))
  );
/** Without the channel: one number on two of them is one person. */
export const addressMark = (key: string, address: string) =>
  keyed(key, 'ask-address-1', [sameAddress(address)]);

/** A stored list; none if it was changed into something else. */
export function listOf<T>(stored: unknown): T[] {
  try {
    const list = JSON.parse(String(stored || '[]')) as unknown;
    return Array.isArray(list) ? (list as T[]) : [];
  } catch {
    return [];
  }
}

function messageOf(row: Row): AskMessage {
  const text = (v: unknown) => (v ? String(v) : null);
  return {
    name: String(row.name),
    messageNumber: Number(row.messageNumber),
    person: String(row.person),
    kind: row.kind as AskMessage['kind'],
    remindsOf: text(row.remindsOf),
    messageText: String(row.messageText),
    channel: row.channel as AskChannel,
    addressEnd: String(row.addressEnd),
    addressMark: String(row.addressMark ?? ''),
    questions: listOf<string>(row.questions),
    givenOutAt: String(row.givenOutAt),
    goodUntil: String(row.goodUntil),
    outcome: text(row.outcome) as Outcome | null,
    outcomeAt: text(row.outcomeAt),
    outcomeBy: text(row.outcomeBy),
    noReminder: !!row.noReminder,
    withoutNumber: listOf<string>(row.withoutNumber),
  };
}

export interface Numbered<T> {
  /** Newest first; only those whose seal fits. */
  all: T[];
  /** Those whose seal doesn't fit: changed in the file, not by Pacioli. */
  unfit: T[];
  /** The highest number in the file, whatever its seal. */
  highest: number;
  /** From `from` on there is each number once, with its seal. */
  whole: boolean;
}
export type Messages = Numbered<AskMessage>;

/** `rows`: all there are, the highest number first. */
export function numbered<T>(
  rows: Row[],
  from: number,
  numberOf: (row: Row) => number,
  fitsSeal: (row: Row) => boolean,
  as: (row: Row) => T
): Numbered<T> {
  const all: T[] = [];
  const unfit: T[] = [];
  let whole = true;
  // Counted down from the highest: each has to be the next one.
  let next: number | null = null;
  for (const row of rows) {
    const n = numberOf(row);
    const fits = fitsSeal(row);
    if (n >= from) {
      whole &&= fits && (next === null || n === next);
      next = n - 1;
    }
    (fits ? all : unfit).push(as(row));
  }
  if (next !== null && next !== from - 1) whole = false;
  return { all, unfit, highest: rows.length ? numberOf(rows[0]) : 0, whole };
}

export async function readMessages(fyo: Fyo, from: number): Promise<Messages> {
  const rows = (await fyo.db.getAllRaw(MESSAGE, {
    fields: [...FIELDS, 'seal'],
    orderBy: 'messageNumber',
    order: 'desc',
  })) as Row[];
  const key = rows.length ? await storedKey(fyo) : null;
  return numbered(
    rows,
    from,
    (r) => Number(r.messageNumber),
    (r) => !!key && sameSignature(sealOf(key, r), r.seal),
    messageOf
  );
}

/**
 * With the company's key, which is in the same file, a telephone number can be
 * found from its mark by trying all of them. So the marks of people who were
 * removed go as soon as nothing is counted by them: the day is over, and what
 * became of the message is known.
 */
export async function forgetMarks(
  fyo: Fyo,
  messages: AskMessage[],
  stays: (person: string) => boolean,
  isOver: (m: AskMessage) => boolean
): Promise<void> {
  const old = messages.filter(
    (m) => m.addressMark && !stays(m.person) && isOver(m)
  );
  const key = old.length ? await storedKey(fyo) : null;
  if (key)
    for (const m of old)
      await writeMessage(fyo, key, { ...m, addressMark: '' });
}

/** Writes it and seals it as it is stored then. */
export async function writeMessage(
  fyo: Fyo,
  key: string,
  m: AskMessage
): Promise<void> {
  // In one piece: between the two steps its seal doesn't fit.
  await inOneGo(fyo, async () => {
    const values: DocValueMap = {
      ...m,
      questions: JSON.stringify(m.questions),
      withoutNumber: JSON.stringify(m.withoutNumber),
    };
    const doc = (await fyo.db.exists(MESSAGE, m.name))
      ? await fyo.doc.getDoc(MESSAGE, m.name, { skipDocumentCache: true })
      : fyo.doc.getNewDoc(MESSAGE, { name: m.name }, false);
    if (doc.addressMark && !m.addressMark) goesFrom(fyo, MESSAGE);
    await doc.setMultiple(values);
    await doc.sync();
    const [row] = (await fyo.db.getAllRaw(MESSAGE, {
      fields: [...FIELDS],
      filters: { name: m.name },
    })) as Row[];
    await doc.setMultiple({ seal: sealOf(key, row) });
    await doc.sync();
  });
}

export const messageName = (n: number) => `message-${n}`;
