/**
 * A person's word on a recurring document's period that nobody billed or
 * booked: "not billed on purpose", or on a template that an agent ended:
 * "that's right"; and taking either back. The owner's key or a named approver,
 * never a Delegate and never the agent. It changes nothing in the books.
 *
 * Kept as control findings' answers are, in ControlFindingAnswer (core-dev):
 * insert-only, one ApproverAction for each act, in one transaction. The rules
 * here are its own, and are part of the key, so no finding can have it and the
 * control log, its digest and a sign-off never meet these rows. Each way in
 * refuses the other's rules: answerFinding looks for a finding by its key.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { AgentToolError } from '../errors';
import type { RecurringAnswerView as PeriodAnswer } from '../viewTypes';
import { assertDeciderName, recordApproverAction } from '../selfApproval';
import {
  Answer,
  answersByFingerprint,
  CONTROL_FINDING_ANSWER,
  MIN_NOTE,
  nextAnswerName,
  refuseDelegate,
  Who,
} from './answers';
import { fingerprintOf } from './duplicates';

export const RECURRING_PERIOD = 'RECURRING_PERIOD';
export const RECURRING_STOPPED = 'RECURRING_STOPPED';
/** What "open" means (recurring/openPeriods.ts), when a row was written. */
export const RECURRING_RULE_VERSION = 'recurring-1';

export const periodKey = (template: string, period: string) =>
  fingerprintOf(RECURRING_PERIOD, [template], { period });
/** By its change: a second switch-off is a new question. */
export const stoppedKey = (template: string, auditRecord: string) =>
  fingerprintOf(RECURRING_STOPPED, [template], { auditRecord });

/**
 * Two answers (finance-architect): one who reads "not billed" of a sale that
 * was billed by hand would look for income that isn't lost.
 */
export const HOW = ['elsewhere', 'notNeeded'] as const;
export type How = typeof HOW[number];
/** As the stored record names them (its categories are control findings'). */
const CATEGORY = { elsewhere: 'supportElsewhere', notNeeded: 'other' } as const;

/** The latest answer of each key. */
export async function latestAnswers(
  fyo: Fyo
): Promise<Map<string, PeriodAnswer>> {
  const out = new Map<string, PeriodAnswer>();
  for (const [key, list] of await answersByFingerprint(fyo)) {
    const a = list[list.length - 1];
    if (a.rule !== RECURRING_PERIOD && a.rule !== RECURRING_STOPPED) continue;
    const isPeriod = a.rule === RECURRING_PERIOD;
    out.set(key, {
      answer: a.answer,
      how: !isPeriod
        ? null
        : a.category === CATEGORY.elsewhere
        ? 'elsewhere'
        : 'notNeeded',
      document: (isPeriod && a.subject[2]) || null,
      period: isPeriod ? a.subject[1] : null,
      auditRecord: isPeriod ? null : a.subject[1],
      note: a.note,
      by: a.answeredBy,
      at: a.answeredAt ?? '',
    });
  }
  return out;
}

export interface RecurringAnswer {
  template: string;
  /** The periods it is about. */
  periods?: string[];
  /** Or the change that ended the template, by its AuditRecord. */
  stopped?: string;
  answer: Answer;
  /** Of periods that are answered. */
  how?: How;
  /** `elsewhere`, for one period: the document, if there is one. */
  document?: string;
  note?: string;
}

/** An invoice or entry that there is, not cancelled: a draft counts. */
async function isLive(fyo: Fyo, name: string): Promise<boolean> {
  for (const schemaName of [
    'SalesInvoice',
    'PurchaseInvoice',
    'JournalEntry',
  ]) {
    const [row] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['cancelled'],
      filters: { name },
    })) as { cancelled?: unknown }[];
    if (row) return !Number(row.cancelled);
  }
  return false;
}

const refused = (message: string, reason: string, field: string) =>
  new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${message} Nothing was recorded.`,
    { field, reason }
  );

/**
 * `read` gives the template as Home shows it, asked again in this write's
 * transaction. One period that isn't open any more and nothing is written.
 */
export async function answerRecurring(
  fyo: Fyo,
  input: RecurringAnswer & Who,
  read: () => Promise<{
    open: { period: string }[];
    stopped: { auditRecord: string; day: string } | null;
    answered: PeriodAnswer[];
  } | null>
): Promise<{ template: string; answer: Answer; answers: string[] }> {
  refuseDelegate(input, 'An answer on a recurring document');
  await assertDeciderName(fyo, input.credential, input);
  const periods = [...new Set(input.periods ?? [])].sort();
  if (!periods.length === !input.stopped)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'periods or stopped: give one of them. Nothing was recorded.',
      { field: 'periods' }
    );
  const note = input.note?.trim() ?? '';
  const how = periods.length && input.answer === 'dismissed' ? input.how : null;
  if (how === undefined)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `how: say which it is (${HOW.join(', ')}). Nothing was recorded.`,
      { field: 'how', issues: [{ field: 'how', message: 'required' }] }
    );
  const document = input.document?.trim() || null;
  if (document && (how !== 'elsewhere' || periods.length > 1))
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'document: only for one period that was entered another way. Nothing was recorded.',
      { field: 'document' }
    );
  // The others say it all; one that isn't needed needs its reason.
  if (how === 'notNeeded' && note.length < MIN_NOTE)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `note: say why, in at least ${MIN_NOTE} characters. Nothing was recorded.`,
      {
        field: 'note',
        issues: [{ field: 'note', message: `at least ${MIN_NOTE} characters` }],
      }
    );
  return await withDbTransaction(fyo, async () => {
    const now = await read();
    if (document && !(await isLive(fyo, document)))
      throw new AgentToolError(
        'NOT_FOUND',
        `document: there is no ${document} among the invoices and entries, or it was cancelled. Nothing was recorded.`,
        { field: 'document' }
      );
    const rows: {
      key: string;
      rule: string;
      subject: string[];
      day: string;
    }[] = [];
    if (periods.length) {
      const has = new Set(
        input.answer === 'dismissed'
          ? now?.open.map((o) => o.period)
          : now?.answered.flatMap((a) => a.period ?? [])
      );
      const gone = periods.filter((p) => !has.has(p));
      if (gone.length)
        throw refused(
          `${input.template}: ${gone.join(', ')} ${
            input.answer === 'dismissed'
              ? "isn't open any more: it was drafted or answered since"
              : 'has no answer to take back'
          }. Read the page again.`,
          input.answer === 'dismissed' ? 'NOT_OPEN' : 'NOTHING_TO_UNDO',
          'periods'
        );
      for (const p of periods)
        rows.push({
          key: periodKey(input.template, p),
          rule: RECURRING_PERIOD,
          subject: [input.template, p, ...(document ? [document] : [])],
          day: p,
        });
    } else {
      const key = stoppedKey(input.template, input.stopped!);
      const was = (await latestAnswers(fyo)).get(key);
      const isRight =
        input.answer === 'dismissed'
          ? now?.stopped?.auditRecord === input.stopped
          : was?.answer === 'dismissed';
      if (!isRight)
        throw refused(
          `${input.template}: this change isn't open to an answer any more. Read the page again.`,
          input.answer === 'dismissed' ? 'NOT_OPEN' : 'NOTHING_TO_UNDO',
          'stopped'
        );
      rows.push({
        key,
        rule: RECURRING_STOPPED,
        subject: [input.template, input.stopped!],
        day: now?.stopped?.day ?? was!.at.slice(0, 10),
      });
    }
    const said =
      note ||
      (input.answer === 'undone'
        ? 'Taken back'
        : how
        ? 'Entered another way'
        : 'Ended on purpose');
    const actionId = await recordApproverAction(fyo, {
      action: 'answer_recurring_period',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: said,
      detail: {
        template: input.template,
        answer: input.answer,
        ...(periods.length ? { periods } : { stopped: input.stopped }),
        ...(how ? { how } : {}),
        ...(document ? { document } : {}),
        credential: input.credential,
      },
    });
    const answers: string[] = [];
    for (const r of rows) {
      const name = await nextAnswerName(fyo, r.key);
      await fyo.doc
        .getNewDoc(
          CONTROL_FINDING_ANSWER,
          {
            name,
            fingerprint: r.key,
            rule: r.rule,
            subject: JSON.stringify(r.subject),
            answer: input.answer,
            category:
              input.answer === 'dismissed'
                ? CATEGORY[how ?? 'notNeeded']
                : null,
            note: said,
            fromDate: r.day,
            toDate: r.day,
            answeredBy: input.approverId,
            approverKind: input.approverKind,
            credential: input.credential,
            ruleVersion: RECURRING_RULE_VERSION,
            samePerson: false,
            samePersonAs: '[]',
            actionId,
          } as DocValueMap,
          false
        )
        .sync();
      answers.push(name);
    }
    return { template: input.template, answer: input.answer, answers };
  });
}
