/**
 * Issue 268: what a person says when they withdraw an approval, as both ways
 * to it take it: the approver's route and the one of a passkey's device.
 */
import type { FieldIssue } from './errors';
import { validationError } from './errors';
import type { InferShape } from './spec';
import { s } from './spec';

const MONEY = ['notSent', 'sent', 'sentOther', 'unknown'] as const;
const THEN = ['wait', 'change'] as const;
const said = {
  reason: s.string({
    max: 2000,
    description: 'Why; stored with the withdrawal.',
  }),
  money: s.optional(
    s.enum(
      MONEY,
      'Of a payment that goes out: was its money sent already, to this payee and in this amount?'
    )
  ),
  then: s.optional(
    s.enum(
      THEN,
      'wait: the draft stays as it is and is asked for again; change: it has to change first.'
    )
  ),
  documents: s.optional(
    s.array(
      s.object({
        schemaName: s.string({ max: 200 }),
        name: s.string({ max: 200 }),
        money: s.optional(s.enum(MONEY)),
        then: s.optional(s.enum(THEN)),
      }),
      {
        min: 1,
        // As many as a batch can hold.
        max: 5_000,
        description:
          'Of a batch: which documents; left out, all that didn’t post.',
      }
    )
  ),
};
export const withdrawSpec = s.object({
  approverId: s.string({
    max: 200,
    description: 'Who withdraws it: the person who approved it, or the owner.',
  }),
  approverKind: s.enum(
    ['human', 'delegate'] as const,
    'Only a person withdraws; a Delegate is refused.'
  ),
  ...said,
});

const named = {
  schemaName: s.string({ max: 200 }),
  name: s.string({ max: 200 }),
};
const later = {
  withdrawal: s.string({ max: 40, description: 'Its number, `APA-…`.' }),
  document: s.object(named),
  money: s.enum(
    ['notSent', 'sent', 'sentOther'] as const,
    'sent: to this payee and in this amount; sentOther: in another amount or to another payee.'
  ),
  on: s.optional(
    s.string({
      max: 10,
      description: 'Of sent: the day on the bank’s document, YYYY-MM-DD.',
    })
  ),
  payments: s.optional(
    s.array(s.object(named), {
      max: 50,
      description:
        'Of sentOther: what was posted for it; left out or empty, the books don’t have it yet.',
    })
  ),
};
/** What is said of a payment's money later, on the withdrawn request's page. */
export const laterSpec = s.object({
  approverId: s.string({
    max: 200,
    description: 'Who says it: the person who withdrew it, or the owner.',
  }),
  approverKind: s.enum(
    ['human', 'delegate'] as const,
    'Only a person can say it; a Delegate is refused.'
  ),
  ...later,
});

const saidSpec = s.object(said);
export type Said = InferShape<typeof saidSpec.shape>;
/** Of a body whose person comes from the sign-in. */
export const readSaid = (body: Record<string, unknown>): Said =>
  read<Said>(saidSpec, body);

const saidLaterSpec = s.object(later);
export type SaidLater = InferShape<typeof saidLaterSpec.shape>;
export const readSaidLater = (body: Record<string, unknown>): SaidLater =>
  read<SaidLater>(saidLaterSpec, body);

function read<T>(
  spec: typeof saidSpec | typeof saidLaterSpec,
  body: Record<string, unknown>
): T {
  const issues: FieldIssue[] = [];
  const out = spec.parse(body, '', issues);
  if (!out || issues.length) throw validationError(issues);
  return out as T;
}
