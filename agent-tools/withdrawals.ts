/**
 * Issue 268: an approval that a person withdrew before it posted, as every
 * reader sees it. The act itself is in withdraw.ts.
 *
 * It is one signed ApproverAction, `approval_withdrawn`, beside a `lapsed`
 * event on the approval. Either one refuses. What it says:
 * - the approval it names never posts again, whatever the clocks say; nor does
 *   any other yes to those documents whose request is older. By the order in
 *   the file (`after`), never by a time;
 * - a later request of the same document and action is approved by a person
 *   only: who withdrew it, or the owner; after the owner's stop, the owner. For
 *   any content and without an end, until the document posts.
 *
 * It only ever refuses, so it counts signed or not. Whom it lets approve
 * counts only if today's key signed it; otherwise that is the owner alone.
 */
import type { Fyo } from 'fyo';
import { keptInRequest } from 'models/requestReads';
import type { ApprovalAction } from './approvals';
import {
  ACTION_SIGNED_FIELDS,
  actionRowVerifies,
  APPROVER_ACTION,
} from './selfApproval';
import { keyOf as approverKeyOf } from './signInEnd';
import { onlyNoted } from './withdrawnNote';

/** The act's name in the approver's log. */
export const APPROVAL_WITHDRAWN = 'approval_withdrawn';
/** The code of the `lapsed` event, which older versions stop at too. */
export const WITHDRAWN = 'WITHDRAWN';
export const OWNER = 'owner';

/** Rule 5: what the person said of the money of a payment that goes out. */
export type MoneyAnswer = 'notSent' | 'sentOther' | 'unknown';

export interface WithdrawnDocument {
  schemaName: string;
  name: string;
  /** Only of a payment that goes out. */
  money?: MoneyAnswer;
  /** `wait`: the draft waits for a decision; `change`: it has to change. */
  then: 'wait' | 'change';
}

/** What a withdrawal records beside who, why and when. */
export interface WithdrawalDetail {
  approval: string;
  isBatch: boolean;
  action: ApprovalAction;
  documents: WithdrawnDocument[];
  /** `own`: by who approved it; `owner`: the owner stopped somebody else's. */
  scope: 'own' | 'owner';
  /** The sign-in it was withdrawn with: `owner` or an approver's APC id. */
  by: string;
  /** The last request of each kind there was in the file. */
  after: { approval: number; batch: number };
  /** The request made with it, if one could be. */
  newRequest: { id: string; isBatch: boolean } | null;
}

export interface Withdrawal extends WithdrawalDetail {
  id: string;
  approverId: string;
  reason: string;
  at: string | null;
  isSigned: boolean;
  /**
   * Known from the note beside the file alone (withdrawnNote.ts), as the file
   * was put back from a backup: the requests that it took back, by their ids.
   * Numbers were given out again since, so no other order counts.
   */
  overtaken?: string[];
}

type Row = Record<string, unknown>;

/** The number at the end of a request's id: its place in the file. */
export const placeOf = (id: string): number =>
  Number(/-(\d+)$/.exec(id)?.[1] ?? 0);

function detailOf(json: unknown): WithdrawalDetail | null {
  try {
    const d = JSON.parse(String(json)) as WithdrawalDetail;
    return typeof d.approval === 'string' && Array.isArray(d.documents)
      ? d
      : null;
  } catch {
    return null; // Damaged: the event beside it still refuses its approval.
  }
}

/** Every withdrawal of the company, the newest first. Kept for the request. */
export function withdrawalsIn(fyo: Fyo): Promise<Withdrawal[]> {
  return keptInRequest(fyo, 'withdrawals', async () => {
    const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
      fields: [...ACTION_SIGNED_FIELDS, 'created'],
      filters: { action: APPROVAL_WITHDRAWN },
    })) as Row[];
    const key = approverKeyOf(fyo);
    const read = (r: Row): Withdrawal[] => {
      const detail = detailOf(r.detail);
      if (!detail) return [];
      const at = new Date(r.created as string);
      return [
        {
          ...detail,
          id: String(r.name),
          approverId: String(r.approverId),
          reason: String(r.reason),
          at: Number.isNaN(at.getTime()) ? null : at.toISOString(),
          isSigned: !!key && actionRowVerifies(key, r),
        },
      ];
    };
    const newestFirst = (all: Withdrawal[]) =>
      all.sort((a, b) => placeOf(b.id) - placeOf(a.id));
    const noted = (await onlyNoted(fyo, rows)).flatMap(
      ({ act, overtaken, documents }) =>
        read(act).map((w) => ({
          ...w,
          overtaken,
          approval: overtaken.includes(w.approval) ? w.approval : '',
          documents: w.documents.filter((d) =>
            documents.some(
              (x) => x.schemaName === d.schemaName && x.name === d.name
            )
          ),
          newRequest: null,
        }))
    );
    return [
      ...newestFirst(rows.flatMap(read)),
      // Another act can have that number by now.
      ...newestFirst(noted).map((w) => ({ ...w, id: `${w.id} (note)` })),
    ];
  });
}

/** Whether a request was in the file when `w` was made, or is the one in it. */
export const isBefore = (
  w: Withdrawal,
  { id, isBatch }: { id: string; isBatch: boolean }
): boolean =>
  w.overtaken
    ? w.overtaken.includes(id)
    : id === w.approval ||
      !(placeOf(id) > (isBatch ? w.after?.batch : w.after?.approval));

/** Whether a request for any of `documents` is older than a withdrawal of it. */
export const isOvertaken = async (
  fyo: Fyo,
  request: { id: string; isBatch: boolean },
  documents: { schemaName: string; name: string }[],
  action: ApprovalAction = 'submit'
): Promise<boolean> =>
  (await withdrawalsIn(fyo)).some(
    (w) =>
      w.action === action &&
      isBefore(w, request) &&
      w.documents.some((d) =>
        documents.some(
          (x) => x.schemaName === d.schemaName && x.name === d.name
        )
      )
  );

/** The act's number; none from the note alone, as another act can have it. */
export const numberOf = (w: Withdrawal): string | null =>
  w.overtaken ? null : w.id;

/** Who alone may approve after it. The owner always may. */
export const mayDecideAfter = (
  w: Withdrawal,
  a: { approverKind: string | null; approverCredential?: string | null }
): boolean =>
  a.approverKind === 'human' &&
  // Null: from before named sign-ins, decided with the owner's key.
  ((a.approverCredential ?? OWNER) === OWNER ||
    (w.isSigned && w.scope === 'own' && a.approverCredential === w.by));

/** Whether an approval gives way to a withdrawal, not to a rejection. */
export const isWithdrawnWhy = ({ why }: { why: string }): boolean =>
  why === 'WITHDRAWN' || why === 'NEEDS_WITHDRAWER';
