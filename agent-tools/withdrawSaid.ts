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

const saidSpec = s.object(said);
export type Said = InferShape<typeof saidSpec.shape>;
/** Of a body whose person comes from the sign-in. */
export function readSaid(body: Record<string, unknown>): Said {
  const issues: FieldIssue[] = [];
  const out = saidSpec.parse(body, '', issues);
  if (!out || issues.length) throw validationError(issues);
  return out as Said;
}
