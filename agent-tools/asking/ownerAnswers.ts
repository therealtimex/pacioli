/**
 * Issue 310: what the owner does about an answer. The words themselves are
 * never changed, only removed with their files, once the answer is put aside.
 * The owner's only, as a Human (acts.ts); each is in the approver log, with
 * neither the words nor an address.
 */
import type { Fyo } from 'fyo';
import { countryCodeOf } from '../companyProfile';
import { AgentToolError, validationError } from '../errors';
import { ensureRedactionKey } from '../secretInputs';
import { recordApproverAction } from '../selfApproval';
import { approvedSourceFile } from '../sources/approved';
import { dropBytes, linksWithHash } from '../sources/store';
import { assertOwnerThemselves, OwnerAct } from './acts';
import { settle } from './giving';
import { messageName, writeMessage } from './messages';
import { inOneGo } from './oneGo';
import { AskReply, SamePerson, writeReply } from './replies';
import { people, personsSame, readSwitch, Switch } from './state';
import { isFrom } from './tie';
import type { AnswerAct, AskPerson } from './viewTypes';

type Body = Record<string, unknown>;
const ACTS: AnswerAct[] = [
  'tie',
  'untie',
  'putAside',
  'onlyMe',
  'everyone',
  'read',
];

const refused = (message: string, reason: string) =>
  new AgentToolError('CONFLICT', `${message} Nothing was changed.`, { reason });

function answerOf(s: Switch, body: Body): AskReply {
  const number = Number(body.number);
  const r = s.replies.all.find((x) => x.replyNumber === number);
  if (r) return r;
  const changed = s.replies.unfit.some((x) => x.replyNumber === number);
  throw changed
    ? refused(
        `Answer ${number} was changed in the company file, not by Pacioli.`,
        'ANSWER_CHANGED'
      )
    : new AgentToolError('NOT_FOUND', `There is no answer ${number}.`, {
        field: 'number',
      });
}

/** What was kept of the address goes with the owner's first look at it. */
const looked = { fromAddress: '' };

/** People and country, to compare an address with. */
interface Known {
  all: AskPerson[];
  country: string;
  samePerson: SamePerson;
}

function tiedTo(
  s: Switch,
  r: AskReply,
  body: Body,
  at: string,
  { all, country, samePerson }: Known
): AskReply {
  // The numbers of an older file may name other messages than the owner means.
  if (s.behind)
    throw new AgentToolError(
      'RESTORED_ASKS_NOBODY',
      'This company file may be older than what was done last. The owner looks through the list of people first and says to go on. Nothing was changed.'
    );
  if (r.state === 'tied')
    throw refused(`Answer ${r.replyNumber} belongs to a message.`, 'TIED');
  if (isRemoved(r)) throw refused('Its text was removed.', 'TEXT_REMOVED');
  const m = s.messages.all.find((x) => x.messageNumber === body.message);
  if (!m)
    throw new AgentToolError('NOT_FOUND', 'There is no such message.', {
      field: 'message',
    });
  return {
    ...r,
    ...looked,
    state: 'tied',
    tiedAt: at,
    why: null,
    message: m.name,
    // Never somebody whose approved address it isn't: the approver is told.
    // An address approved for them since the message is theirs as well.
    person:
      all.find((p) => samePerson(p.id, m.person) && isFrom(r, p, country))
        ?.id ?? r.person,
  };
}

/**
 * Also what Pacioli tied: it can only compare the address, and the agent may
 * have named the wrong message.
 */
function untied(r: AskReply): AskReply {
  if (r.state !== 'tied')
    throw refused(
      `Answer ${r.replyNumber} doesn't belong to a message.`,
      'NOT_TIED'
    );
  return {
    ...r,
    ...{ state: 'unmatched', why: 'untied', message: null },
    ...{ tiedAt: null, readAt: null },
  };
}

/** Put aside, and then its text and files removed. */
export const isRemoved = (r: AskReply): boolean =>
  r.state === 'putAside' && !r.replyText && !r.files.length;

function after(
  s: Switch,
  r: AskReply,
  act: AnswerAct,
  body: Body,
  at: string,
  known: Known
): AskReply {
  if (act === 'tie') return tiedTo(s, r, body, at, known);
  if (act === 'untie') return untied(r);
  if (act === 'read') return { ...r, readAt: r.readAt ?? at };
  if (act === 'putAside') {
    // One that belongs to a message stands beside an approval: it stays.
    if (r.state === 'tied')
      throw refused(`Answer ${r.replyNumber} belongs to a message.`, 'TIED');
    return { ...r, ...looked, state: 'putAside', readAt: r.readAt ?? at };
  }
  return { ...r, onlyOwner: act === 'onlyMe' };
}

export async function ownerAnswers(
  fyo: Fyo,
  body: Body,
  who: OwnerAct,
  now = new Date()
): Promise<{ number: number; changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  const act = body.act as AnswerAct;
  if (!ACTS.includes(act))
    throw validationError([
      { field: 'act', message: `one of ${ACTS.join(', ')}` },
    ]);
  const s = await readSwitch(fyo, now);
  const before = answerOf(s, body);
  const number = before.replyNumber;
  const samePerson = await personsSame(fyo);
  const next = after(s, before, act, body, now.toISOString(), {
    all: act === 'tie' ? await people(fyo) : [],
    country: countryCodeOf(fyo),
    samePerson,
  });
  if (JSON.stringify(next) === JSON.stringify(before))
    return { number, changed: false };
  const key = await ensureRedactionKey(fyo);
  await inOneGo(fyo, async () => {
    await writeReply(fyo, key, next);
    const m = s.messages.all.find((x) => x.name === next.message);
    // Somebody who answered has got it (answers.ts).
    if (act === 'tie' && m && m.outcome !== 'sent')
      await settle(fyo, m.messageNumber, 'sent', next.name, now, () => true);
    if (act === 'untie') await unsettle(fyo, s, before, now);
    await recordApproverAction(fyo, {
      action: 'settle_ask_answer',
      ...who,
      detail: {
        ...{ number, act, contact: next.person },
        ...(act === 'tie'
          ? {
              message: m!.messageNumber,
              otherAddress: next.person !== m!.person,
            }
          : {}),
      },
    });
  });
  return { number, changed: true };
}

/** Only this answer said that the message was sent: then nobody knows it. */
async function unsettle(fyo: Fyo, s: Switch, r: AskReply, now: Date) {
  const m = s.messages.all.find((x) => x.name === r.message);
  if (m?.outcomeBy !== r.name) return;
  const other = s.replies.all.find(
    (x) => x.state === 'tied' && x.message === m.name && x.name !== r.name
  );
  const [outcome, by] = other
    ? (['sent', other.name] as const)
    : (['unknown', 'owner'] as const);
  await settle(fyo, m.messageNumber, outcome, by, now, () => true);
}

/**
 * Its text and files, for good: from the row, from the bytes of the company
 * file and from the folder with the files, unless a document or another answer
 * has the same one. Backups made before keep them, as everything.
 */
export async function removeAnswerText(
  fyo: Fyo,
  body: Body,
  who: OwnerAct
): Promise<{ number: number; changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  const r = answerOf(await readSwitch(fyo), body);
  const number = r.replyNumber;
  if (r.state !== 'putAside')
    throw refused(`Put answer ${number} aside first.`, 'NOT_ASIDE');
  if (isRemoved(r)) return { number, changed: false };
  // It was matched then, and whoever decided had read it.
  if (r.seenIn.length)
    throw refused(
      `An approval's page showed answer ${number}, so its text stays.`,
      'SHOWN'
    );
  // A decision that is still open was asked for with this file.
  for (const { sha256 } of r.files)
    if (await approvedSourceFile(fyo, sha256))
      throw refused(
        `An approval that is waiting, or that nothing was posted with yet, has a file of answer ${number}, so both stay until then.`,
        'FILE_IN_APPROVAL'
      );
  const key = await ensureRedactionKey(fyo);
  await inOneGo(fyo, async () => {
    await writeReply(fyo, key, { ...r, replyText: '', files: [] });
    await recordApproverAction(fyo, {
      ...{ action: 'remove_ask_answer', ...who },
      detail: { number, files: r.files.length },
    });
  });
  // In the company's one queue, as attach_source: nothing takes one up between.
  for (const { sha256 } of r.files)
    if (!(await linksWithHash(fyo, sha256)).length) dropBytes(fyo, sha256);
  return { number, changed: true };
}

/** The owner has told them otherwise: no second message about this one. */
export async function ownerDoesntRemind(
  fyo: Fyo,
  body: Body,
  who: OwnerAct
): Promise<{ number: number; changed: boolean }> {
  await assertOwnerThemselves(fyo, who);
  const number = Number(body.number);
  const { messages } = await readSwitch(fyo);
  const m = messages.all.find((x) => x.name === messageName(number));
  if (!m)
    throw new AgentToolError('NOT_FOUND', 'There is no such message.', {
      field: 'number',
    });
  if (m.noReminder) return { number, changed: false };
  const key = await ensureRedactionKey(fyo);
  await inOneGo(fyo, async () => {
    await writeMessage(fyo, key, { ...m, noReminder: true });
    await recordApproverAction(fyo, {
      ...{ action: 'no_ask_reminder', ...who },
      detail: { number, contact: m.person },
    });
  });
  return { number, changed: true };
}
