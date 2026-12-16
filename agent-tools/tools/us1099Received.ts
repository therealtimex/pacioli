/**
 * Pacioli (#174, task us6): `record_1099_received`, the agent's own tool for
 * the 1099-NEC and 1099-K forms a US sole proprietor received
 * (agent-tools/received1099.ts).
 *
 * A recorded configuration change, as set_party_1099: no approval. It posts
 * nothing and moves no figure on any line (Schedule C's summary lists and
 * matches the forms against line 1, never adjusts it); what it records is a
 * copy of a paper form. Each call that changes something leaves one config
 * AuditRecord (Received1099Changed) with before and after, in the same
 * transaction as the rows. The agent changes or removes only the forms it
 * recorded: an owner's form is refused (RECEIVED_1099_OWNERS_ENTRY).
 */
import { withDbTransaction } from 'models/dbTransaction';
import {
  FORMS_MAX,
  NOTE_MAX,
  PAYER_MAX,
  RECEIVED_1099,
  RECEIVED_FORMS,
  resumedAgentRecord,
  saveReceived1099,
  savedReceived1099,
} from '../received1099';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const formField = s.enum(
  RECEIVED_FORMS,
  'The form received: "1099-NEC" or "1099-K".'
);
const payerField = s.string({
  max: PAYER_MAX,
  description: 'Who sent it, as on the form.',
});
const amountField = s.money({
  description:
    'The amount as on the form, in dollars, above 0: the nonemployee compensation box (box 1) of a 1099-NEC, box 1a (gross amount) of a 1099-K.',
});
const noteField = s.string({
  min: 0,
  max: NOTE_MAX,
  description:
    'Optional, e.g. "includes $310 refunded in March". Empty or null clears it.',
});

const recordInput = s.object({
  ...writeFields,
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2026',
    description: "The tax year; only one in Schedule C's dated table (2026).",
  }),
  add: s.optional(
    s.array(
      s.object({
        form: formField,
        payer: payerField,
        amount: amountField,
        note: s.optional(noteField),
      }),
      { max: FORMS_MAX, description: 'Forms to add, each as on the form.' }
    )
  ),
  change: s.optional(
    s.array(
      s.object({
        entry: s.string({
          max: 40,
          description: 'The form to change, by its entry id (R1099-0001).',
        }),
        form: s.optional(formField),
        payer: s.optional(payerField),
        amount: s.optional(amountField),
        note: s.optional(s.nullable(noteField)),
      }),
      {
        max: FORMS_MAX,
        description:
          'Forms the agent recorded, to change: only the keys given change.',
      }
    )
  ),
  remove: s.optional(
    s.array(s.string({ max: 40 }), {
      max: FORMS_MAX,
      description: 'Forms the agent recorded, to remove, by entry id.',
    })
  ),
});
type RecordInput = InferShape<typeof recordInput.shape>;

export const record1099Received: WriteTool = {
  name: 'record_1099_received',
  kind: 'write',
  description: `United States sole proprietors and single-member LLCs (#174, preview): record the 1099-NEC and 1099-K forms the business received for a tax year, as on the forms (form, payer, amount, an optional note), for get_schedule_c_summary, which lists them and matches them to line 1 (it never adjusts line 1). \`add\` forms; \`change\` or \`remove\` forms by entry id, only ones the agent recorded: a form the owner entered or changed is refused (BUSINESS_RULE_VIOLATION, details.reason RECEIVED_1099_OWNERS_ENTRY); the owner enters, changes and removes any on the Schedule C page. Up to ${FORMS_MAX} forms a year. Master data: a recorded configuration change, no approval, posts nothing. Only for a US sole proprietor (BUSINESS_RULE_VIOLATION, RECEIVED_1099_NOT_A_SOLE_PROPRIETOR) and a year in Schedule C's table (VALIDATION_ERROR, RECEIVED_1099_BAD_YEAR); an unknown or removed entry is RECEIVED_1099_NO_ENTRY. The same forms again: changed false, no record. Leaves an AuditRecord (Received1099Changed) with before and after for each form. Returns taxYear, changed, entries (the ids given to the forms added), changes (entry, before, after), forms (the year's forms now), auditRecord and words.`,
  input: recordInput,
  async run(ctx, input: RecordInput, call) {
    const { fyo } = ctx;
    const year = String(input.year);
    // An interrupted call that got as far as its record: done already.
    if (call.reference?.schemaName === RECEIVED_1099) {
      const auditRecord = await resumedAgentRecord(fyo, call.key, year);
      if (auditRecord)
        return {
          result: {
            taxYear: year,
            changed: true,
            resumed: true,
            auditRecord,
            forms: await savedReceived1099(fyo, year),
          },
          reference: call.reference,
        };
    }
    const reference = { schemaName: RECEIVED_1099, name: year };
    const out = await withDbTransaction(fyo, async () => {
      const r = await saveReceived1099(
        fyo,
        {
          year,
          add: input.add?.map((a) => ({ ...a, amount: String(a.amount) })),
          change: input.change?.map((c) => ({
            ...c,
            ...(c.amount === undefined ? {} : { amount: String(c.amount) }),
          })),
          remove: input.remove,
        },
        {
          kind: 'agent',
          agentId: input.agentId,
          reason: input.reason,
          key: call.key,
        }
      );
      if (r.changed) await call.attach(RECEIVED_1099, year);
      return r;
    });
    return {
      result: {
        taxYear: out.taxYear,
        changed: out.changed,
        entries: out.entries,
        changes: out.changes,
        forms: await savedReceived1099(fyo, year),
        auditRecord: out.actionId,
        words: out.words,
      },
      reference,
    };
  },
};
