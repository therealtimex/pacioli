/**
 * discard_draft (Spike 06 WP8.2): delete a draft that must never post.
 *
 * Only a draft that was never submitted, and that nothing could still post
 * (lead's discard rule, lapse.ts):
 * - a pending approval or batch blocks it;
 * - an approved one, unused and holding the draft's current content,
 *   blocks it unless a submit under it was refused by a core or tool rule:
 *   then the discard is allowed and the approval or batch lapses (an
 *   event; the decision is never rewritten);
 * - an approved one for other content (stale) can never post it, so it
 *   doesn't block.
 * A rejected, superseded or lapsed approval or batch does not stop it; nor
 * (agent r216) an approved one of a closing draft posting would refuse now.
 *
 * A draft made from a bank line (create_draft_from_bank_line) is pointed to
 * by that line. When the line is Drafted and links to exactly this draft,
 * the core releases it (models/bank releaseDraftedBankLine: back to
 * Unreconciled, no link) and the draft is deleted in one database
 * transaction (withDbTransaction), so both happen or neither does. Any other
 * link (a Reconciled line, a second line, or a record the database's foreign
 * keys find at the delete) is refused with DRAFT_LINKED. A delete that fails
 * for any other reason (lead r9 item 3) is DISCARD_FAILED, with the
 * database's own message in `details.cause` (the SQL statement left out).
 *
 * Before the delete, the call saves the draft's content hash, its stored
 * rows hash and its content (the same projection an approval would show)
 * with `checkpoint`, so the agent action log keeps them even if the process
 * stops between the delete and the end of the call.
 */
import { Fyo } from 'fyo';
import { LinkValidationError } from 'fyo/utils/errors';
import { BankError } from 'models/bank/errors';
import { GrantError } from 'models/foundation/errors';
import { releaseGrantDraft } from 'models/foundation/grants';
import { releaseDraftedBankLine } from 'models/bank/bankStatement';
import { withDbTransaction } from 'models/dbTransaction';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import {
  POSTABLE_SCHEMAS,
  approvalContent,
  contentHashOf,
  loadProjected,
} from '../approvals';
import { sourceHashOf } from '../batches';
import {
  closingWayOut,
  discardCovers,
  recordLapses,
  onlyUnchecked,
  wayToFree,
} from '../lapse';
import {
  assertNotTillDocument,
  CASH_OUT_NO_ENTRY_WORDS,
  cashOutLeftNaming,
} from '../till/tillWall';
import { AgentToolError, fieldError } from '../errors';
import {
  CUSTOMS_PAPERS,
  customsDraftsWith,
  isCustomsPaper,
} from '../vat/customsApproval';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { AGENT_TOOL_CALL } from '../store';
import { DATABASE_ERROR_MESSAGE, isRawDatabaseError } from 'utils/sqlError';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

const discardInput = s.object({
  ...writeFields,
  schemaName: s.enum(
    [...POSTABLE_SCHEMAS, ...CUSTOMS_PAPERS] as const,
    'Type of the draft to delete.'
  ),
  name: s.string({
    max: 200,
    description: 'Document name, e.g. "JV-1015".',
  }),
});

interface Discarded {
  discarded: { schemaName: string; name: string };
  /** Issue 403: the drafts that were entered with it. */
  along?: { schemaName: string; name: string }[];
  contentHash: string | null;
  sourceHash: string | null;
  snapshot: Record<string, unknown> | null;
  /**
   * Lead's discard rule: the approvals and batches that covered it, under
   * which a submit was refused; each lapses with the discard.
   */
  lapsed: { id: string; kind: 'approval' | 'batch'; code: string | null }[];
  /**
   * The bank line released with the draft (it pointed to it while Drafted),
   * with its previous status and link: the core writes no audit record of
   * its own, so this result (kept in the action log) is the record.
   */
  releasedBankLine: {
    name: string;
    previousStatus: string;
    previousLink: { schemaName: string; name: string };
  } | null;
  /**
   * #105 105-2b: the grant the entry was linked to, its row removed with
   * the draft; `removed` when it was the grant's draft commitment, which
   * takes the grant (it never counted) with it.
   */
  grant?: { grant: string; kind: string; removed: boolean } | null;
  /**
   * Issue 375 (agent-dev's reading 3): a till session's cash-out entered on
   * its own, rejected, discarded after the session posted: that cash now
   * has no entry. Absent for any other draft.
   */
  cashOutLeft?: {
    session: string;
    account: string;
    amount: string;
    noEntry: true;
    words: string;
  };
}

function refuse(
  draftCode: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError('CONFLICT', message, {
    field: 'name',
    draftCode,
    ...extra,
  });
}

/**
 * Why a delete failed, as a caller may see it: the error's code, and its
 * message without the SQL statement knex puts in front of the driver's text
 * ("delete from … - <message>"). Anything still SQL-like is masked, as
 * utils/sqlError.ts does for every database error.
 */
function causeOf(err: unknown): { cause: string; causeCode?: string } {
  const code = (err as { code?: unknown })?.code;
  let text = (err instanceof Error ? err.message : String(err))
    .replace(/^\s*(delete from|insert into|update|select)\b[\s\S]*? - /i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || isRawDatabaseError(new Error(text))) {
    text = DATABASE_ERROR_MESSAGE;
  }
  return {
    cause: text,
    ...(typeof code === 'string' ? { causeCode: code } : {}),
  };
}

/** A delete refused by a foreign key: another record points to the draft. */
function isLinkFailure(err: unknown) {
  const code = (err as { code?: unknown })?.code;
  return (
    err instanceof LinkValidationError ||
    code === 'SQLITE_CONSTRAINT_FOREIGNKEY' ||
    /FOREIGN KEY constraint failed/i.test(
      err instanceof Error ? err.message : String(err)
    )
  );
}

export const discardDraft: WriteTool = {
  name: 'discard_draft',
  kind: 'write',
  description:
    "Delete a draft that must never post (a duplicate, or one drafted wrong). Only a draft that was never submitted, and that no pending or approved approval or batch covers: reject or let the approver reject those first (a rejected or superseded one is fine; so is an approved one that can post it no more, as the draft, or a journal entry of the same batch, was rejected later: issue 383). Agent r216: an approved approval or batch of a year-end closing draft that posting would refuse now (its own check, e.g. CLOSING_ENTRY_STALE or CLOSING_YEAR_START_STALE) doesn't block: the discard lapses it with that code (`lapsed`, closing: true), as a refused submit would; if the close reads current again, it still blocks. Refused with CONFLICT and details.draftCode: DRAFT_SUBMITTED, DRAFT_CANCELLED, DRAFT_IN_APPROVAL (naming the approvals and batches, and what frees the draft: an approved one is asked for once more, alone, for the Human to reject; agent r217: for a year-end closing draft only approved ones hold, the way out: another draft of its batch posting would refuse to discard first, `discardFirst`, which lapses the batch; or, a Vietnamese close's entry under its own approval, post it and draft the close again) or DRAFT_LINKED (a bank line links to it other than as its one Drafted line, or another record points to it). A delete the database refuses for another reason is EXECUTION_ERROR with draftCode DISCARD_FAILED and its message in details.cause: nothing is deleted, and a retry with the same key works once the cause is fixed. A draft made from a bank line is discarded and its Drafted line released to Unreconciled in the same transaction (releasedBankLine in the result). The agent action log keeps the draft's content hash and content as it was. The number is never reused; an insert-only series event keeps who discarded it, when and why (get_number_series_history). #105 105-2b: a journal entry linked to a foundation's grant leaves the grant in the same transaction (grant, in the result); a draft commitment removes its grant, which never counted (removed: true), and is refused while other entries are linked to it (BUSINESS_RULE_VIOLATION, reason GRANT_COMMITMENT_IN_USE). Issue 403, Vietnam: a customs declaration takes the booking and slips drafted with it along (`along`); a booking or slip of a declaration that is still a draft is changed with draft_customs_declaration instead. The journal entries that they name stay.",
  input: discardInput,
  async run(ctx, input: InferShape<typeof discardInput.shape>, call) {
    const { fyo } = ctx;
    const { schemaName, name } = input;

    if (!(await fyo.db.exists(schemaName, name))) {
      // An earlier attempt of this call deleted it: answer as it would have.
      const saved = call.checkpointed as Discarded | null;
      if (
        saved?.discarded?.schemaName === schemaName &&
        saved.discarded.name === name
      )
        return { result: saved, reference: { schemaName, name } };
      throw fieldError(
        'name',
        `${schemaName} "${name}" does not exist`,
        'NOT_FOUND'
      );
    }

    // #21: a till session's document is discarded by the till (who, why).
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(fyo, schemaName, name);
    await assertNotTillDocument(
      fyo,
      schemaName,
      name,
      "it's discarded (discard a sale, with who and why)"
    );
    const state = (await fyo.db.get(schemaName, name, [
      'submitted',
      'cancelled',
    ])) as { submitted?: boolean | number; cancelled?: boolean | number };
    if (state.cancelled)
      throw refuse(
        'DRAFT_CANCELLED',
        `${schemaName} ${name} was posted and cancelled; it is not a draft, and its ledger rows and their reversal stay.`
      );
    if (state.submitted)
      throw refuse(
        'DRAFT_SUBMITTED',
        `${schemaName} ${name} is posted; it is not a draft. To reverse it, request approval to cancel it.`
      );

    // Issue 403: a declaration takes the booking and slips drafted for it along.
    const along = isCustomsPaper(schemaName)
      ? await customsDraftsWith(fyo, schemaName, name)
      : [];

    // Lead's discard rule (lapse.ts): only what could still post it blocks.
    const open = await discardCovers(fyo, schemaName, name);
    if (open.approvals.length || open.batches.length) {
      const named = [
        ...open.approvals.map((a) => `${a.id} (${a.status})`),
        ...open.batches.map((b) => `${b.id} (${b.status})`),
      ].join(', ');
      // agent r217: a year-end closing draft's refusal says its way out.
      const way = await closingWayOut(fyo, schemaName, name, open, named);
      throw refuse(
        'DRAFT_IN_APPROVAL',
        way
          ? way.words
          : `${schemaName} ${name} is in ${named}${
              onlyUnchecked(open) ? '' : ', which would post it as it is'
            }. Nothing was deleted. ${wayToFree(open, { schemaName, name })}`,
        {
          approvals: open.approvals,
          batches: open.batches,
          ...(way?.discardFirst ? { discardFirst: way.discardFirst } : {}),
        }
      );
    }

    // A bank line drafted to it points to it. A Drafted line linked to
    // exactly this draft is released with the delete; any other link stays
    // and refuses (a Reconciled line, or more than one line).
    const field =
      schemaName === 'Payment'
        ? 'payment'
        : schemaName === 'JournalEntry'
        ? 'journalEntry'
        : null;
    const lines = field
      ? ((await fyo.db.getAllRaw('BankStatementLine', {
          fields: ['name', 'status', 'payment', 'journalEntry'],
          filters: { [field]: name },
        })) as {
          name: string;
          status: string;
          payment?: string | null;
          journalEntry?: string | null;
        }[])
      : [];
    const other = field === 'payment' ? 'journalEntry' : 'payment';
    const releasable =
      lines.length === 1 && lines[0].status === 'Drafted' && !lines[0][other]
        ? lines[0]
        : null;
    if (lines.length && !releasable) {
      throw refuse(
        'DRAFT_LINKED',
        `${schemaName} ${name} is linked from bank line ${lines
          .map((l) => `${l.name} (${l.status})`)
          .join(
            ', '
          )}; only a draft that one Drafted line points to can be discarded (the line is then released). Nothing was deleted.`,
        { bankLines: lines.map((l) => ({ name: l.name, status: l.status })) }
      );
    }

    // The draft as an approval would show it. A draft too broken to project
    // can still be discarded; its stored rows hash is kept.
    let snapshot: Record<string, unknown> | null = null;
    let contentHash: string | null = null;
    try {
      snapshot = approvalContent(
        await loadProjected(fyo, schemaName, name),
        isCustomsPaper(schemaName) ? 'confirm' : 'submit'
      );
      contentHash = contentHashOf(snapshot);
    } catch {
      snapshot = null;
    }
    const cashOut = await cashOutLeftNaming(fyo, schemaName, name);
    const out: Discarded = {
      ...(cashOut
        ? {
            cashOutLeft: {
              session: cashOut.session,
              account: cashOut.left.account,
              amount: cashOut.left.amount,
              noEntry: true as const,
              words: `${name} was the cash taken out at the close of till session ${cashOut.session} (${cashOut.left.amount} to ${cashOut.left.account}). ${CASH_OUT_NO_ENTRY_WORDS}`,
            },
          }
        : {}),
      discarded: { schemaName, name },
      ...(along.length ? { along } : {}),
      contentHash,
      sourceHash: await sourceHashOf(fyo, schemaName, name),
      snapshot,
      lapsed: open.lapsing,
      releasedBankLine: releasable
        ? {
            name: releasable.name,
            previousStatus: releasable.status,
            previousLink: { schemaName, name },
          }
        : null,
    };

    await call.attach(schemaName, name);
    await call.checkpoint(out);
    // Release and delete commit together, or neither does (a rollback
    // empties fyo's doc cache, so nothing held from before is reused).
    try {
      await withDbTransaction(fyo, async () => {
        // #105 105-2b: a grant's draft leaves its grant first (a draft
        // commitment takes the grant, which never counted, with it).
        if (schemaName === 'JournalEntry')
          out.grant = await releaseGrantDraft(fyo, name);
        if (releasable) {
          await releaseDraftedBankLine(fyo, releasable.name, {
            expectedDocument: {
              schemaName: schemaName as 'Payment' | 'JournalEntry',
              name,
            },
          });
        }
        for (const x of along)
          await (
            await fyo.doc.getDoc(x.schemaName, x.name, {
              skipDocumentCache: true,
            })
          ).delete();
        const doc = await fyo.doc.getDoc(schemaName, name, {
          skipDocumentCache: true,
        });
        await recordNumberSeriesDiscard(doc, {
          by: input.agentId,
          reason: input.reason,
          source: 'discard_draft',
          referenceType: AGENT_TOOL_CALL,
          referenceName: call.key,
        });
        await doc.delete();
        // Lead's discard rule: the approvals and batches refused at submit
        // lapse with the delete (their decisions are not touched).
        await recordLapses(
          fyo,
          open.lapsing,
          { schemaName, name },
          { agentId: input.agentId, key: call.key }
        );
      });
    } catch (err) {
      // Not deleted: the call must not keep a checkpoint saying it was.
      await call.clearCheckpoint();
      // The line changed between the check and the release: the bank
      // model's own refusal (BANK_LINE_*) says how.
      if (err instanceof BankError) throw err;
      // A grant's commitment with entries linked to it (its words).
      if (err instanceof GrantError) throw err;
      if (!(await fyo.db.exists(schemaName, name))) throw err;
      // eslint-disable-next-line no-console
      console.error('[pacioli] discard_draft: the delete failed', err);
      const cause = causeOf(err);
      if (isLinkFailure(err)) {
        throw refuse(
          'DRAFT_LINKED',
          `${schemaName} ${name} could not be deleted: another record still points to it. Nothing was deleted, and no bank line was released.`,
          cause
        );
      }
      throw new AgentToolError(
        'EXECUTION_ERROR',
        `${schemaName} ${name} could not be deleted (${cause.cause}). Nothing was deleted, and no bank line was released. Retry with the same key once the cause is fixed.`,
        { field: 'name', draftCode: 'DISCARD_FAILED', ...cause }
      );
    }
    // task w1212 (g105 verdict-v1 nit 3): the grant released is known only
    // after the delete; checkpoint again so a replay answers it too.
    if (out.grant) await call.checkpoint(out);

    return { result: out, reference: { schemaName, name } };
  },
};
