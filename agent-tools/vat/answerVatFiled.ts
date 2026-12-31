/**
 * What a filed [37] or [38] was for, said after the return was recorded (issue
 * 403): POST /api/approvals/settings `vatAnswered`, an approver action
 * `answer_vat_filed`. The owner's only, as a Human; no agent tool does it. It
 * posts nothing and changes no record: what it says is in the signed act.
 * `reviewed` is about a journal entry (entryReviews.ts), in an act of its own.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { requireApproverToken } from '../approvals';
import { formatUnits } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { s } from '../spec';
import { isNoDocument } from './filedLater';
import { vatPeriod } from '../tools/taxPeriod';
import { entriesOnRecord } from '../tools/vatReturn';
import { ReviewPart, ReviewSay, REVIEW_SAYS } from './entryReviews';
import {
  ANSWER_VAT_FILED,
  AnswerPlace,
  AskedLine,
  PlaceAt,
  PLACES,
  SeenReturn,
  Way,
  toStore,
} from './filedAnswers';
import { lineOr0 } from './filedReturns';
import {
  answerParts,
  checkedAnswers,
  groundOf,
  LateDocument,
  snapshotOf,
} from './setVatFiled';

const KEY = 'vatAnswered';
const NOTHING = 'Nothing was saved.';

export const vatAnsweredInput = s.object({
  period: s.string({
    min: 7,
    max: 7,
    description: 'The return: YYYY-MM or YYYY-Qn.',
  }),
  /** Its record, as the page showed it: for `answers`. */
  record: s.optional(s.nullable(s.int({ min: 1 }))),
  answers: s.optional(
    s.nullable(s.object({ '37': answerParts(), '38': answerParts() }))
  ),
  /** Which return has a document of a period before. */
  places: s.optional(
    s.nullable(
      s.array(
        s.object({
          of: s.string({ min: 1, max: 300 }),
          period: s.string({ min: 7, max: 7 }),
          way: s.enum(['favour', 'against'] as const),
          at: s.enum(PLACES),
          /** For `unrecorded`: the period of that return. */
          in: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
        }),
        { max: 500 }
      )
    )
  ),
  /** Issue 470: that a journal entry needs nothing more; an act of its own. */
  reviewed: s.optional(
    s.nullable(
      s.object({
        of: s.string({ min: 1, max: 300 }),
        say: s.enum(REVIEW_SAYS),
        /** "No further action is needed": for every answer but `open`. */
        nothingToDo: s.optional(s.boolean()),
        /** The page's mark of what it showed. */
        shown: s.string({ min: 64, max: 64 }),
      })
    )
  ),
});

export interface VatAnsweredInput {
  period: string;
  record?: number | null;
  answers?: Partial<Record<AskedLine, unknown[] | null>> | null;
  places?:
    | {
        of: string;
        period: string;
        way: Way;
        at: PlaceAt;
        in?: string | null;
      }[]
    | null;
  reviewed?: {
    of: string;
    say: ReviewSay;
    nothingToDo?: boolean;
    shown: string;
  } | null;
}

const refuse = (
  field: string,
  message: string,
  code:
    | 'VALIDATION_ERROR'
    | 'BUSINESS_RULE_VIOLATION'
    | 'CONFLICT' = 'VALIDATION_ERROR',
  extra: Record<string, unknown> = {}
) => fieldError(`${KEY}.${field}`, `${message} ${NOTHING}`, code, extra);
type Ground = Awaited<ReturnType<typeof groundOf>>;

/** One place, against the documents and the records there are. */
function checkedPlace(
  g: Ground,
  x: NonNullable<VatAnsweredInput['places']>[number],
  late: LateDocument[]
): AnswerPlace {
  const its = late.find(
    (d) => d.of === x.of && d.period === x.period && d.way === x.way
  );
  if (!its || its.gone || isNoDocument(its.of))
    throw refuse(
      'places',
      `${x.of} isn't a document that can be said of here. Open the page again.`,
      'CONFLICT',
      { reason: 'ANSWER_NOT_KNOWN', of: x.of }
    );
  const place: AnswerPlace = {
    of: x.of,
    period: x.period,
    way: x.way,
    vat: its.vat.replace(/\.\d+$/, ''),
    at: x.at,
    ...(its.beside ? { beside: its.beside } : {}),
  };
  if (x.at === 'open') return place;
  if (x.at === 'unrecorded') {
    if (!x.in)
      throw refuse('places', 'Give the period of the return that has it.');
    // Neither before the document's own period, nor one that isn't over.
    const by = vatPeriod(x.in);
    if (by.toDate < vatPeriod(x.period).fromDate || by.toDate >= g.today)
      throw refuse(
        'places',
        `A return for ${x.in} can't have a document of ${x.period}.`
      );
    if ([...g.filed.all, g.record].some((r) => r?.period === x.in))
      throw refuse(
        'places',
        `The return for ${x.in} is recorded: say what its [37] or [38] was for.`,
        'CONFLICT',
        { reason: 'RETURN_IS_RECORDED', period: x.in }
      );
    return { ...place, in: x.in };
  }
  if (x.at === 'none' || x.at === 'cannot') {
    if (x.at === 'cannot' && !x.of.startsWith('PurchaseInvoice/'))
      throw refuse(
        'places',
        `${x.of} isn't a bill: only a bill's VAT can be said not to be deductible.`
      );
    // The later answer counts, but never without a word.
    const on = its.on.filter((o) => !o.at).map((o) => o.period);
    if (on.length)
      throw refuse(
        'places',
        `${x.of} is counted on the return for ${on.join(
          ', '
        )}: change what that return was for first.`,
        'CONFLICT',
        { reason: 'ANSWER_ON_RETURN', of: x.of, on }
      );
    return place;
  }
  const own = [...g.filed.all, ...(g.record ? [g.record] : [])].find(
    (r) => r.period === x.period
  );
  if (!own || (x.at === 'supplementary' && own.first === own.last))
    throw refuse(
      'places',
      `No ${x.at === 'supplementary' ? 'supplementary ' : ''}return for ${
        x.period
      } is recorded.`,
      'CONFLICT',
      { reason: 'RETURN_NOT_RECORDED', period: x.period }
    );
  return { ...place, root: (x.at === 'own' ? own.first : own.last).root };
}

/** A reason that says something, as to reopen a period. */
const REASON_AT_LEAST = 10;

/** An answer on a journal entry, against what the page has of it now. */
async function checkedReview(
  fyo: Fyo,
  g: Ground,
  x: NonNullable<VatAnsweredInput['reviewed']>,
  reason: string
): Promise<ReviewPart> {
  const { period } = g;
  const its = g.record
    ? (await entriesOnRecord(fyo, g.filed.all, g.record)).find(
        (y) => y.of === x.of
      )
    : undefined;
  if (!its || its.shown !== x.shown)
    throw refuse(
      'reviewed',
      `What Pacioli asks about ${x.of} for ${period} changed since the page showed it. Open the page again.`,
      'CONFLICT',
      { reason: 'ENTRY_CHANGED', of: x.of }
    );
  if ((x.say === 'open') !== !!its.answer)
    throw refuse(
      'reviewed.say',
      its.answer
        ? `${x.of} has an answer: take it back first.`
        : `${x.of} has no answer to take back.`,
      'CONFLICT'
    );
  if (x.say === 'never' && !its.canNever)
    throw refuse(
      'reviewed.say',
      `That can't be said of ${x.of}: it was cancelled, a recorded [37] or [38] names it, or it has VAT on an import beside other VAT.`,
      'BUSINESS_RULE_VIOLATION'
    );
  if (x.say !== 'open') {
    if (!x.nothingToDo)
      throw refuse(
        'reviewed.nothingToDo',
        'Only an entry that was checked and needs nothing more is answered. Otherwise leave the question open.'
      );
    if (reason.trim().length < REASON_AT_LEAST)
      throw refuse(
        'reviewed.reason',
        `Say what was checked, in at least ${REASON_AT_LEAST} characters.`
      );
  }
  const { of, rate, cancelled } = its;
  return { of, period, say: x.say, rate, cancelled };
}

export async function answerVatFiled(
  fyo: Fyo,
  input: VatAnsweredInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  /** Asked again where it is written: a sign-in can have ended by then. */
  stillOwner: () => void = () => undefined
) {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      `${KEY}: only the owner says what a filed return had, with the owner's approver key as a Human; a Delegate can't. ${NOTHING}`,
      { field: 'approverKind' }
    );
  return withDbTransaction(fyo, async () => {
    stillOwner();
    const { period } = input;
    const g = await groundOf(fyo, period);
    const last = g.record?.last;
    // Null takes an answer back: "I don't know".
    const { '37': a37, '38': a38 } = input.answers ?? {};
    const says = a37 !== undefined || a38 !== undefined;
    if (input.reviewed) {
      if (input.answers || input.places)
        throw refuse(
          'reviewed',
          'An answer on a journal entry goes by itself.'
        );
      const part = await checkedReview(fyo, g, input.reviewed, who.reason);
      return save({ period, reviewed: part });
    }
    if (!says && !input.places?.length)
      throw refuse('answers', 'No answer is given.');
    if (says && (!last || last.number !== input.record))
      throw refuse(
        'record',
        `The record for ${period} changed since the page showed it. Open the page again.`,
        'CONFLICT'
      );
    const { late } = await snapshotOf(fyo, g, {});
    const answers =
      says && last
        ? checkedAnswers(
            { kind: 'first', answers: input.answers },
            { figures: last.figures, snapshot: last.snapshot },
            null,
            late
          )
        : {};
    const places = (input.places ?? []).map((x) => checkedPlace(g, x, late));
    if (new Set(places.map((x) => `${x.of}/${x.way}`)).size < places.length)
      throw refuse('places', 'One document is given twice.');
    const seen: SeenReturn[] = g.filed.all.map((r) => ({
      period: r.period,
      '37': whole(r.last, '37'),
      '38': whole(r.last, '38'),
    }));
    return save({
      period,
      ...(says && last
        ? { record: last.number, answers: toStore(answers) }
        : {}),
      ...(places.length ? { places } : {}),
      ...(places.some((x) => x.at === 'none') ? { seen } : {}),
    });
  });

  async function save(answered: { period: string } & Record<string, unknown>) {
    const actionId = await recordApproverAction(
      fyo,
      { action: ANSWER_VAT_FILED, ...who, detail: { answered } },
      {
        id: await nextActionId(fyo),
        token: requireApproverToken(fyo),
        rulesVersion: null,
        rulesHash: null,
      }
    );
    return {
      period: answered.period,
      // As the other settings say it: with passkeys the route goes by it.
      changed: true,
      actionId,
      words: `Answered: what filed VAT returns had. Recorded as ${actionId}.`,
    };
  }
}

const whole = (row: Parameters<typeof lineOr0>[0], line: AskedLine) =>
  formatUnits(lineOr0(row, line)).replace(/\.\d+$/, '');
