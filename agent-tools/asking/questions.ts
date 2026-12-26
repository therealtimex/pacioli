/**
 * Issue 310: the questions the agent writes. Writing one sends nothing: it
 * waits until a message is given out (giving.ts), where everything here is
 * checked again.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from '../companyCopy';
import { AgentToolError } from '../errors';
import type { CallHandle } from '../store';
import { About, aboutFor, AboutRef, AboutType } from './about';
import { AboutDocument, AboutLine, amountText } from './message';
import {
  FAULT_WORDS,
  looksLikeNumber,
  looksLikeSeries,
  READY_ABOUT,
  readyFor,
  ReadyQuestion,
  sentenceRefusal,
  written,
} from './sentence';
import { listOf } from './messages';
import { PEOPLE } from './signedRow';
import { onePerson, people, readSwitch, Switch, whyStopped } from './state';
import type { AskPerson } from './viewTypes';

export const QUESTION = 'AskQuestion';
const OPEN_AT_MOST = 50;

/**
 * - `givenOut`: in a message of which nobody has said that it was sent;
 * - `asked`: it was; - `closed`: withdrawn, or there's nothing to ask now.
 */
export type QuestionState = 'open' | 'givenOut' | 'asked' | 'closed';
export interface Question {
  id: string;
  person: string;
  about: AboutRef;
  sentence: string;
  state: QuestionState;
  writtenAt: string;
  writtenBy: string;
  message: string | null;
  closedWhy: string | null;
  /**
   * Made with the answer, as the agent says, or drafted from the bank line it
   * is about. Each keeps the answers beside it, the ones before too.
   */
  drafts: LinkedDraft[];
}
export interface LinkedDraft {
  type: string;
  name: string;
  linkedAt: string;
}

const FIELDS = [
  'name',
  'person',
  'referenceType',
  'referenceName',
  'sentence',
  'state',
  'askedAt',
  'askedBy',
  'message',
  'closedWhy',
  'drafts',
];

/** Oldest first. */
export async function readQuestions(
  fyo: Fyo,
  filters: { person?: string; state?: QuestionState; name?: string } = {}
): Promise<Question[]> {
  const rows = await fyo.db.getAllRaw(QUESTION, {
    fields: FIELDS,
    filters,
    orderBy: ['askedAt', 'name'],
    order: 'asc',
  });
  return rows.map((r) => ({
    id: String(r.name),
    person: String(r.person),
    about: {
      type: r.referenceType as AboutType,
      name: String(r.referenceName),
    },
    sentence: String(r.sentence),
    state: r.state as QuestionState,
    writtenAt: String(r.askedAt),
    writtenBy: String(r.askedBy ?? ''),
    message: r.message ? String(r.message) : null,
    closedWhy: r.closedWhy ? String(r.closedWhy) : null,
    drafts: listOf<LinkedDraft>(r.drafts),
  }));
}

export async function changeQuestion(
  fyo: Fyo,
  id: string,
  values: DocValueMap
): Promise<void> {
  const doc = await fyo.doc.getDoc(QUESTION, id, { skipDocumentCache: true });
  await doc.setMultiple(values);
  await doc.sync();
}

export const closed = (why: string, now = new Date()): DocValueMap => ({
  state: 'closed',
  closedAt: now.toISOString(),
  closedWhy: why,
});

/* ---- whether anybody may be asked, and who ---- */

const STOPPED: Record<string, string> = {
  switchedOff:
    "The owner hasn't turned questions on, or has stopped them. Only the owner can turn them on, in Settings, “People your agent may ask”.",
  earlierKey:
    "The limits were set under an earlier owner's key. The owner looks through them and turns questions on again.",
  clock:
    "The last message was given out later than this computer's clock says it is now. The owner checks the clock. If it is right now, they look through the people and say to go on, in Settings, “People your agent may ask”.",
  changed:
    'The limits in the company file were changed outside Pacioli, so they count for nothing. The owner sets them again.',
};

/** Read now, from the file and the note; throws unless questions are on. */
export async function askingNow(fyo: Fyo, now = new Date()): Promise<Switch> {
  const s = await readSwitch(fyo, now);
  const why = whyStopped(s, (await companyCopy(fyo)).sendsNothing);
  if (!why) return s;
  if (why === 'copy')
    throw new AgentToolError(
      'COPY_ASKS_NOBODY',
      'This company file is a copy, or it is still to be decided whether it is one. Nobody is asked from it.'
    );
  if (why === 'restored' || why === 'noteUnreadable')
    throw new AgentToolError(
      'RESTORED_ASKS_NOBODY',
      'This company file may be older than what was done last about asking people, or messages are missing in it. Nobody is asked until the owner has looked through the people and says to go on, in Settings, “People your agent may ask”.',
      { why }
    );
  throw new AgentToolError(
    'ASKING_STOPPED',
    `${STOPPED[why]} Nobody is asked.`,
    { why }
  );
}

export async function approvedPerson(fyo: Fyo, id: string): Promise<AskPerson> {
  const [p] = id ? await people(fyo, id) : [];
  if (p?.state === 'approved') return p;
  if (p?.state === 'standsForMany')
    throw new AgentToolError(
      'STANDS_FOR_MANY',
      `${String(
        p.party
      )} is a till's customer and stands for many people, so nobody is asked about its documents.`,
      { field: 'person' }
    );
  throw new AgentToolError(
    'CONTACT_NOT_APPROVED',
    `The owner hasn't approved this person, or not any more, so they aren't asked. list_questions has everybody who may be asked. Only the owner approves somebody, in Settings, “People your agent may ask”.`,
    { field: 'person', state: p?.state ?? null }
  );
}

/* ---- one question, checked ---- */

/** Everybody else in the books: customers, suppliers, people to be asked. */
async function otherNames(fyo: Fyo, p: AskPerson): Promise<string[]> {
  const parties = await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name'],
  });
  const asked = await fyo.db.getAllRaw(PEOPLE.table, {
    fields: ['name', 'personName'],
  });
  return [
    ...parties.map((r) => String(r.name)).filter((n) => n !== p.party),
    ...asked.filter((r) => r.name !== p.id).map((r) => String(r.personName)),
  ];
}

export const companyNameOf = async (fyo: Fyo): Promise<string> =>
  String(
    (await fyo.getValue(ModelNameEnum.AccountingSettings, 'companyName')) ?? ''
  );

/** `withoutNumber`: one stands in the books, and the message leaves it out. */
export interface Checked {
  about: AboutDocument | AboutLine;
  withoutNumber: boolean;
}

const isLine = (f: About['facts']): f is Omit<AboutLine, 'sentence'> =>
  'lineDate' in f;

/**
 * The numbers in a message to an outsider, or none where what stands there
 * could be anything: a supplier's number is what the agent typed.
 */
export function onlyNumbers(
  facts: Omit<AboutDocument, 'sentence'>,
  series: string | undefined,
  names: { own: string[]; others: string[] }
): Omit<AboutDocument, 'sentence'> {
  const number = (n: string | null) =>
    n && looksLikeNumber(n, names) ? n : null;
  return {
    ...facts,
    theirNumber:
      series && !looksLikeSeries(series) ? null : number(facts.theirNumber),
    ownNumber: number(facts.ownNumber),
  };
}

/** What the message says of it, or a refusal: written now, or given out now. */
export async function checkedQuestion(
  fyo: Fyo,
  p: AskPerson,
  ref: AboutRef,
  sentence: string
): Promise<Checked> {
  const { facts: read, bankText, series } = await aboutFor(fyo, p, ref);
  const names = {
    own: [p.person, p.party ?? '', await companyNameOf(fyo)],
    others: await otherNames(fyo, p),
  };
  const facts = isLine(read) ? read : onlyNumbers(read, series, names);
  const withoutNumber =
    !isLine(read) &&
    !isLine(facts) &&
    (facts.theirNumber !== read.theirNumber ||
      facts.ownNumber !== read.ownNumber);
  const ready = readyFor(p);
  // Also of a question that stands in the file already.
  if (p.party && !Object.values(ready).includes(sentence))
    throw new AgentToolError(
      'QUESTION_HAS_FORBIDDEN',
      `sentence: ${p.person} is not of the owner's own company, so they are asked only the ready questions: give the key of one as ready. If none fits, tell the owner, who asks ${p.person} themself.`,
      { field: 'sentence', fault: 'readyOnly', ready }
    );
  if (p.party && !isLine(facts)) {
    const fits = Object.fromEntries(
      READY_ABOUT[facts.documentKind].map((id) => [id, ready[id]])
    );
    if (!Object.values(fits).includes(sentence))
      throw new AgentToolError(
        'QUESTION_HAS_FORBIDDEN',
        `ready: this question doesn't fit ${ref.type} ${
          ref.name
        } and could tell them something wrong about it. Those that fit: ${Object.keys(
          fits
        ).join(', ')}.`,
        { field: 'ready', fault: 'notForThis', ready: fits }
      );
  }
  const amount = isLine(facts) ? facts.lineAmount : facts.amount;
  const refused = sentenceRefusal(sentence, {
    language: p.language,
    numbers: [
      ...(isLine(facts)
        ? [facts.accountEnd]
        : [facts.theirNumber, facts.ownNumber]),
      amount && amountText(p.language, amount),
    ].flatMap((n) => (n ? [n] : [])),
    day: isLine(facts) ? facts.lineDate : facts.documentDate,
    ...names,
    bankText,
  });
  if (refused)
    throw new AgentToolError(
      'QUESTION_HAS_FORBIDDEN',
      `sentence: ${FAULT_WORDS[refused.fault]}.${
        refused.found ? ` Yours has: ${refused.found}.` : ''
      } Or take one of the ready questions, as it is: they always pass.`,
      { field: 'sentence', ...refused, ready }
    );
  const about = { ...facts, sentence } as AboutDocument | AboutLine;
  return { about, withoutNumber };
}

/* ---- the agent's acts ---- */

export interface WriteQuestion {
  agentId: string;
  person: string;
  about: AboutRef;
  ready?: ReadyQuestion | null;
  sentence?: string | null;
}

export async function writeQuestion(
  fyo: Fyo,
  input: WriteQuestion,
  call: CallHandle,
  now = new Date()
): Promise<Question> {
  // Broken off after it was written: the same one.
  if (call.reference) return oneQuestion(fyo, call.reference.name);
  const id = `QUESTION-${randomBytes(4).toString('hex')}`;
  await withDbTransaction(fyo, async () => {
    await askingNow(fyo);
    const p = await approvedPerson(fyo, input.person);
    if (!!input.ready === !!input.sentence)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        'sentence: give either ready, the id of a ready question, or a sentence of your own.',
        { field: 'sentence', ready: readyFor(p) }
      );
    const sentence = input.ready
      ? readyFor(p)[input.ready]
      : written(String(input.sentence));
    if (!sentence)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `ready: ${String(
          input.ready
        )} is only for people of the owner's own company.`,
        { field: 'ready', ready: readyFor(p) }
      );
    const { about } = await checkedQuestion(fyo, p, input.about, sentence);
    await refuseTwice(fyo, p, input.about, about);
    await fyo.doc
      .getNewDoc(
        QUESTION,
        {
          name: id,
          person: p.id,
          referenceType: input.about.type,
          referenceName: input.about.name,
          sentence,
          state: 'open',
          askedAt: now.toISOString(),
          askedBy: input.agentId,
        },
        false
      )
      .sync();
    await call.attach(QUESTION, id);
  });
  return oneQuestion(fyo, id);
}

const twice = (q: Question, why: string) =>
  new AgentToolError('CONFLICT', `${why} Nothing was written.`, {
    field: 'about',
    question: q.id,
    state: q.state,
  });

/** One question about one thing, however often the agent thinks of it. */
async function refuseTwice(
  fyo: Fyo,
  p: AskPerson,
  ref: AboutRef,
  facts: AboutDocument | AboutLine
): Promise<void> {
  const now = (await readQuestions(fyo)).filter((q) => q.state !== 'closed');
  if (now.filter((q) => q.state === 'open').length >= OPEN_AT_MOST)
    throw new AgentToolError(
      'CONFLICT',
      `${OPEN_AT_MOST} questions are open already. Withdraw those that nobody needs any more. Nothing was written.`
    );
  const ids = await onePerson(fyo, p.id);
  const theirs = now.filter((q) => ids.has(q.person));
  for (const q of theirs)
    if (q.about.type === ref.type && q.about.name === ref.name)
      throw twice(
        q,
        q.state === 'open'
          ? `${p.person} has an open question about it already. To ask something else, withdraw that one first.`
          : `${p.person} was asked about it already.`
      );
  if (!('lineDate' in facts)) return;
  for (const q of theirs) {
    const other = await sameLine(fyo, q.about, ref);
    if (other)
      throw twice(
        q,
        `${q.about.name} has the same day, amount and account, and nobody could tell the two apart. One question stands for both.`
      );
  }
}

async function sameLine(fyo: Fyo, a: AboutRef, b: AboutRef): Promise<boolean> {
  const [x, y] = await Promise.all(
    [a, b].map(async ({ type, name }) => {
      const [row] = await fyo.db.getAllRaw(type, {
        fields: ['account', 'date', 'amount', 'currency', 'foreignAmount'],
        filters: { name },
      });
      return row && JSON.stringify(row);
    })
  );
  return !!x && x === y;
}

export async function oneQuestion(fyo: Fyo, id: string): Promise<Question> {
  const [q] = await readQuestions(fyo, { name: id });
  if (q) return q;
  throw new AgentToolError('NOT_FOUND', `question: there is no ${id}.`, {
    field: 'question',
  });
}

export async function withdrawQuestion(
  fyo: Fyo,
  id: string,
  now = new Date()
): Promise<Question> {
  const q = await oneQuestion(fyo, id);
  if (q.state === 'closed') return q;
  if (q.state !== 'open')
    throw new AgentToolError(
      'CONFLICT',
      `question: ${id} was given out in ${String(
        q.message
      )}, so it can't be taken back. Nothing was changed.`,
      { field: 'question', state: q.state }
    );
  await changeQuestion(fyo, id, closed('withdrawn', now));
  return oneQuestion(fyo, id);
}

/** What can be made from an answer and still waits for its approval. */
export const LINKED_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
] as const;

/**
 * The draft was made, or changed, with the answer to this question. Said
 * again after a change: whoever approves is told of one that came later.
 */
export async function linkDraft(
  fyo: Fyo,
  id: string,
  draft: { type: typeof LINKED_TYPES[number]; name: string },
  now = new Date()
): Promise<Question> {
  const q = await oneQuestion(fyo, id);
  if (q.state !== 'asked')
    throw new AgentToolError(
      'CONFLICT',
      `question: ${id} is ${q.state}: only a question that was sent has an answer. Nothing was changed.`,
      { field: 'question', state: q.state }
    );
  const [row] = await fyo.db.getAllRaw(draft.type, {
    fields: ['submitted', 'cancelled'],
    filters: { name: draft.name },
  });
  if (!row || row.submitted || row.cancelled)
    throw new AgentToolError(
      row ? 'CONFLICT' : 'NOT_FOUND',
      `draft: ${draft.type} ${draft.name} ${
        row ? 'is posted or cancelled, not a draft' : "doesn't exist"
      }. Nothing was changed.`,
      { field: 'draft' }
    );
  await addDraft(fyo, q, draft, now);
  return oneQuestion(fyo, id);
}

/** Beside those that were linked before: one payment may be split into two. */
async function addDraft(
  fyo: Fyo,
  q: Question,
  { type, name }: Omit<LinkedDraft, 'linkedAt'>,
  now: Date
): Promise<void> {
  const others = q.drafts.filter((d) => d.type !== type || d.name !== name);
  const drafts = [...others, { type, name, linkedAt: now.toISOString() }];
  await changeQuestion(fyo, q.id, { drafts: JSON.stringify(drafts) });
}

/** Drafted from a bank line that somebody was asked about: Pacioli knows it. */
export async function linkLineDraft(
  fyo: Fyo,
  line: string,
  draft: Omit<LinkedDraft, 'linkedAt'>,
  now = new Date()
): Promise<void> {
  const about = { type: 'BankStatementLine', name: line };
  for (const q of await readQuestions(fyo, {}))
    if (
      q.about.type === about.type &&
      q.about.name === about.name &&
      q.state !== 'closed' &&
      !q.drafts.some((d) => d.type === draft.type && d.name === draft.name)
    )
      await addDraft(fyo, q, draft, now);
}

/** With the owner's removal of a person, in that transaction. */
export async function closeQuestionsOf(fyo: Fyo, person: string) {
  for (const q of await readQuestions(fyo, { person, state: 'open' }))
    await changeQuestion(fyo, q.id, closed('personRemoved'));
}
