/**
 * Issue 310: an answer is recorded. It says what happened, so it is taken at
 * any time, also while questions are off, from somebody who was removed and
 * into an older file; only a copy receives nothing. What Pacioli can't tie is
 * kept for the owner (tie.ts). It changes no document, no approval and no
 * party, whatever it says.
 */
import type { Fyo } from 'fyo';
import { companyTimeZoneSync, dateIn } from 'models/companyTimeZone';
import { companyCopy } from '../companyCopy';
import { countryCodeOf } from '../companyProfile';
import { AgentToolError, fieldError } from '../errors';
import { ensureRedactionKey } from '../secretInputs';
import {
  checkContent,
  checkExtension,
  checkFileName,
  SourceLink,
  storeBytes,
} from '../sources/store';
import type { CallHandle } from '../store';
import { inOneGo } from './acts';
import { endOf, sameAddress } from './address';
import { settle } from './giving';
import { messageName } from './messages';
import { isNote, writeNoteWith } from './note';
import { AskReply, REPLY, replyName, writeReply } from './replies';
import { people, readSwitch, unsettled } from './state';
import { cameFrom, NotTied, whyNotTied } from './tie';
import type { AskChannel, AskPerson } from './viewTypes';

export const REPLY_AT_MOST = 4000;
export const REPLY_FILES_AT_MOST = 5;

export interface RecordReply {
  agentId: string;
  text?: string | null;
  day: string;
  channel: AskChannel;
  fromAddress: string;
  person?: string | null;
  message?: number | null;
  files?:
    | { fileName: string; mediaType: string; contentBase64: string }[]
    | null;
}
/** What the agent gets back: neither the words nor an address. */
export interface Recorded {
  number: number;
  tied: boolean;
  why: NotTied | null;
  message: number | null;
  /** It ended a message of which nobody knew whether it was sent. */
  settled: 'sent' | null;
  /** How many were kept with it. */
  files: number;
}

const DAY = /^\d{4}-\d\d-\d\d$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function checkedDay(day: string, today: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  if (
    !DAY.test(day) ||
    Number.isNaN(+at) ||
    at.toISOString().slice(0, 10) !== day
  )
    throw fieldError('day', 'a day such as 2026-12-24');
  if (day > today)
    throw fieldError('day', `it is ${today} in this company's time zone`);
  return day;
}

/** Kept under their hash first, as attach_source does. */
function keptFiles(fyo: Fyo, files: RecordReply['files']): SourceLink[] {
  const checked = (files ?? []).map((f, i) => {
    const field = `files.${i}`;
    const fileName = checkFileName(f.fileName, `${field}.fileName`);
    const b64 = f.contentBase64.replace(/\s+/g, '');
    if (!BASE64.test(b64) || b64.length % 4 !== 0)
      throw fieldError(`${field}.contentBase64`, 'must be standard base64');
    const bytes = Buffer.from(b64, 'base64');
    const mediaType = checkContent(f.mediaType, bytes);
    checkExtension(fileName, mediaType);
    return { fileName, mediaType, bytes };
  });
  if (new Set(checked.map((f) => f.fileName)).size !== checked.length)
    throw fieldError('files', 'each file needs a name of its own');
  return checked.map((f) => ({
    ...f,
    bytes: f.bytes.length,
    sha256: storeBytes(fyo, f.bytes),
  }));
}

const recorded = (
  r: AskReply,
  message: number | null,
  settled: Recorded['settled']
): Recorded => ({
  number: r.replyNumber,
  tied: r.state === 'tied',
  why: r.why,
  message,
  settled,
  files: r.files.length,
});

/** The one whose approved address it is; nobody if the owner didn't sign it. */
const whoseAddress = (
  all: AskPerson[],
  channel: AskChannel,
  from: string | null
) =>
  from === null
    ? undefined
    : all.find(
        (p) =>
          p.channel === channel &&
          !['entered', 'earlierKey', 'changed'].includes(p.state) &&
          sameAddress(p.address) === sameAddress(from)
      );

/** Broken off after the commit: what was written then. */
async function again(fyo: Fyo, name: string): Promise<Recorded> {
  const { replies, messages } = await readSwitch(fyo);
  const r = replies.all.find((x) => x.name === name);
  if (!r)
    throw new AgentToolError(
      'CONFLICT',
      `The answer ${name} was changed outside Pacioli. Tell the owner.`
    );
  const m = messages.all.find((x) => x.name === r.message);
  return recorded(
    r,
    r.state === 'tied' ? m?.messageNumber ?? null : null,
    m?.outcomeBy === r.name ? 'sent' : null
  );
}

export async function recordReply(
  fyo: Fyo,
  input: RecordReply,
  call: CallHandle,
  now = new Date()
): Promise<Recorded> {
  if (call.reference) return again(fyo, call.reference.name);
  if ((await companyCopy(fyo)).sendsNothing)
    throw new AgentToolError(
      'COPY_ASKS_NOBODY',
      'This company file is a copy, or it is still to be decided whether it is one. Nobody was asked from it, so no answer belongs in it. Nothing was recorded.'
    );
  const text = input.text ?? '';
  if (!text.trim() && !input.files?.length)
    throw fieldError('text', 'the words of the answer, or a file');
  const zone = companyTimeZoneSync(fyo).timeZone;
  const day = checkedDay(input.day, dateIn(now, zone));
  const country = countryCodeOf(fyo);
  const key = await ensureRedactionKey(fyo);
  const files = keptFiles(fyo, input.files);
  return inOneGo(fyo, async () => {
    const s = await readSwitch(fyo, now);
    const all = await people(fyo);
    const number = input.message ?? null;
    const message = s.messages.all.find((m) => m.messageNumber === number);
    const from = cameFrom(input.channel, input.fromAddress, country);
    const why = whyNotTied(
      {
        number,
        person: input.person ?? null,
        channel: input.channel,
        fromAddress: input.fromAddress,
      },
      {
        behind: s.behind,
        message,
        to: all.find((p) => p.id === message?.person),
        country,
      }
    );
    const tied = why === null;
    const replyNumber =
      Math.max(
        s.replies.highest,
        s.repliesFrom - 1,
        isNote(s.note) ? s.note.lastReply : 0
      ) + 1;
    const theirs = whoseAddress(all, input.channel, from);
    const reply: AskReply = {
      name: replyName(replyNumber),
      replyNumber,
      person: tied ? message!.person : theirs?.id ?? null,
      message: number === null ? null : messageName(number),
      channel: input.channel,
      replyText: text,
      replyDay: day,
      recordedAt: now.toISOString(),
      recordedBy: input.agentId,
      fromApproved: tied || !!theirs,
      fromAddress: tied ? '' : input.fromAddress,
      fromEnd: endOf(from ?? input.fromAddress),
      state: tied ? 'tied' : 'unmatched',
      why,
      seenIn: [],
      onlyOwner: false,
      readAt: null,
      tiedAt: null,
      files,
    };
    await writeReply(fyo, key, reply);
    await call.attach(REPLY, reply.name);
    // Whoever answers has got it. The message says which answer it was.
    const settled = tied && unsettled(message!);
    if (settled) await settle(fyo, number!, 'sent', reply.name, now, unsettled);
    if (isNote(s.note))
      writeNoteWith(fyo, { ...s.note, lastReply: replyNumber });
    return recorded(reply, tied ? number : null, settled ? 'sent' : null);
  });
}

type FileInput = { mediaType?: unknown };
/**
 * What the call log keeps: neither words nor files nor what a file is called,
 * so that the owner can remove them all. The address stays masked there (secretInputs).
 */
export function logReply(
  input: Record<string, unknown>
): Record<string, unknown> {
  const { text, files, ...rest } = input;
  return {
    ...rest,
    textLength: typeof text === 'string' ? text.length : 0,
    files: (Array.isArray(files) ? (files as FileInput[]) : []).map(
      ({ mediaType }) => ({ mediaType })
    ),
  };
}

/** A named approver: not what the owner keeps, or hasn't looked at yet. */
export async function mayReadFilesOf(
  fyo: Fyo,
  name: string,
  isOwner: boolean
): Promise<boolean> {
  const { replies } = await readSwitch(fyo);
  const r = replies.all.find((x) => x.name === name);
  return !!r && (isOwner || (r.state === 'tied' && !r.onlyOwner));
}
