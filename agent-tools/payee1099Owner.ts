/**
 * Pacioli task n99 (#172 follow-ups; Product/UX us2 ask 1 S3-1): the owner
 * marks a supplier as a 1099 payee, or not, from the Forms 1099 page.
 *
 * `POST /api/approvals/settings` with `payee1099 { party, is1099Payee,
 * form?, box?, tin? }`: the settings' owner gate (a named approver gets
 * OWNER_ONLY, a viewer VIEWER_NOT_ALLOWED, the agent key FORBIDDEN). The
 * agent keeps its own tool, `set_party_1099`; both check a change with
 * `nextPayee1099` (tools/us1099.ts), so the rules and their words are the
 * same.
 *
 * A change is one approver action (`set_party_1099`) and the party's
 * Party1099Changed AuditRecord tied to it, in one transaction with the
 * party's fields; nothing changed records nothing.
 *
 * The TIN (lead's n99 Q1) is write-only: the answer, the action's detail
 * and the AuditRecord carry its last four at most. A save that fails for
 * any reason but the payee rules leaves here as fixed words: a database
 * error's message carries the statement's bound values (knex), the TIN
 * among them, so neither its message nor the error itself is passed on or
 * logged.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import type { Form1099 } from 'models/regionalModels/us/payee1099';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, fieldError } from './errors';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import { nextPayee1099, payee1099Of, requireUs } from './tools/us1099';

export const SET_PARTY_1099_ACTION = 'set_party_1099';

/** The words for a save that failed for a reason of the database's. */
export const PAYEE_1099_NOT_SAVED =
  "The supplier's 1099 details couldn't be saved, and nothing changed. Try again; if it keeps failing, ask your agent to look at the server's log.";

export interface Payee1099OwnerInput {
  party: string;
  is1099Payee: boolean;
  form?: Form1099;
  box?: string;
  tin?: string | null;
}

type Fields = ReturnType<typeof payee1099Of>;

export interface Payee1099OwnerResult {
  party: string;
  before: Fields;
  after: Fields;
  changed: boolean;
  actionId: string | null;
  auditRecord: string | null;
}

export async function setPayee1099ByOwner(
  fyo: Fyo,
  input: Payee1099OwnerInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<Payee1099OwnerResult> {
  await requireUs(fyo, 'party');
  const party = String(input.party ?? '').trim();
  if (!party || !(await fyo.db.exists(ModelNameEnum.Party, party))) {
    throw fieldError(
      'party',
      `There's no supplier named ${party || '(none)'}.`,
      'NOT_FOUND'
    );
  }
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  });
  const { before, after, tin, form, box, tinChanged, same } = nextPayee1099(
    doc,
    input
  );
  if (same) {
    return {
      party,
      before,
      after: before,
      changed: false,
      actionId: null,
      auditRecord: null,
    };
  }

  try {
    return await withDbTransaction(fyo, async () => {
      await doc.set('is1099Payee', input.is1099Payee);
      await doc.set('form1099', form);
      await doc.set('box1099', box);
      await doc.set('tin', tin);
      await doc.sync();
      const detail = { party, before, after, tinChanged };
      const actionId = await recordApproverAction(fyo, {
        action: SET_PARTY_1099_ACTION,
        approverId: who.approverId,
        approverKind: who.approverKind,
        reason: who.reason,
        detail,
      });
      // The agent tool's audit kind, so the party's history reads the same
      // whoever changed it; tied to the owner's action, not a call.
      const auditRecord = `approver-action:${actionId}#${party}`;
      await fyo.doc
        .getNewDoc(ModelNameEnum.AuditRecord, {
          name: auditRecord,
          run: `approver-action:${actionId}`,
          source: SET_PARTY_1099_ACTION,
          kind: 'Party1099Changed',
          referenceType: APPROVER_ACTION,
          referenceName: actionId,
          targetType: ModelNameEnum.Party,
          targetName: party,
          before: JSON.stringify(before),
          after: JSON.stringify({ ...after, tinChanged }),
          note: `${SET_PARTY_1099_ACTION} by ${who.approverId} (owner): ${who.reason}`,
        })
        .sync();
      return {
        party,
        before,
        after,
        changed: true,
        actionId,
        auditRecord,
      };
    });
  } catch (err) {
    if (err instanceof AgentToolError) throw err;
    // Only the core's own payee messages (payee1099.ts, which never name
    // the TIN) become field errors, as the agent's tool does.
    const field =
      err instanceof ValidationError &&
      /^(tin|form1099|box1099|is1099Payee):/.exec(err.message)?.[1];
    if (field) {
      throw fieldError(
        field === 'form1099' ? 'form' : field === 'box1099' ? 'box' : field,
        err.message
      );
    }
    // Anything else: fixed words. Its kind only, never its message (a
    // database error's message carries the bound values, the TIN too).
    // eslint-disable-next-line no-console
    console.error(
      "[pacioli] payee1099: the owner's save failed:",
      (err as { code?: unknown })?.code ?? (err as Error)?.name ?? 'error'
    );
    throw new AgentToolError('EXECUTION_ERROR', PAYEE_1099_NOT_SAVED, {
      field: 'party',
      reason: 'PAYEE_1099_NOT_SAVED',
    });
  }
}
