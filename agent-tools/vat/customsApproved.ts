/**
 * Issue 403: which customs papers count: those that a person approved as they
 * are now. A row that was submitted or changed outside Pacioli is on no return,
 * and is named.
 *
 * The approval was used when it was given, so what can change afterwards says
 * nothing against it: another approver key, a sign-in that was revoked since.
 * What is approved is taken back by cancelling the papers (core-dev's four
 * conditions, 27 December).
 *
 * A signature of a replaced key can't be checked, and which key signed isn't
 * signed: a made-up row can say so too. These count, as a company that replaced
 * its key would lose its imports, but the return says it (`unchecked`).
 */
import type { Fyo } from 'fyo';
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import {
  PapersOf,
  PapersRead,
  signedHas,
} from 'models/regionalModels/vn/customsPapers';
import {
  AGENT_APPROVAL,
  approvalCheckOf,
  ApprovalRecord,
  approverToken,
  documentContentOf,
  rowToApproval,
  snapshotValid,
  uncheckable,
} from '../approvals';

type Raw = Record<string, unknown>;
const keyOf = (schemaName: string, name: unknown) =>
  `${schemaName}\u0000${String(name)}`;

/** Null: it doesn't count. */
export type PaperCheck = 'checked' | 'unchecked' | null;

/** Approved by a person, signed, and used by that same decision. */
async function checkOf(
  fyo: Fyo,
  token: string | null,
  a: ApprovalRecord
): Promise<PaperCheck> {
  if (
    a.status !== 'approved' ||
    a.approverKind !== 'human' ||
    a.consumedByKey !== `decide:${a.id}` ||
    !a.consumedAt ||
    !snapshotValid(a)
  )
    return null;
  // Without a key here nothing can be told, as for any other approval.
  if (!token) return 'checked';
  const check = await approvalCheckOf(fyo, token, a);
  if (check === 'valid') return 'checked';
  // Of an earlier key, or from before the rules: it was checked when used.
  return uncheckable(check) && check !== 'noKey' ? 'unchecked' : null;
}

export interface CountedPapers {
  /** Whether this record counts; a booking or slip with its declaration's row. */
  check(schemaName: PapersOf, record: Raw, p: Partial<PapersRead>): PaperCheck;
}

export async function approvedPapers(fyo: Fyo): Promise<CountedPapers> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: Object.keys(fyo.db.fieldMap[AGENT_APPROVAL]),
    filters: {
      referenceType: [
        'in',
        [CUSTOMS_DECLARATION, CUSTOMS_BOOKING, CUSTOMS_SLIP],
      ],
      status: 'approved',
    } as never,
  })) as Raw[];
  const token = approverToken();
  type Its = { a: ApprovalRecord; check: PaperCheck }[];
  const confirms = new Map<string, Its>();
  const cancels = new Map<string, Its>();
  for (const a of rows.map(rowToApproval)) {
    const check = await checkOf(fyo, token, a);
    const of = a.action === 'cancel' ? cancels : confirms;
    if (!check || (a.action !== 'confirm' && a.action !== 'cancel')) continue;
    const key = keyOf(a.schemaName, a.name);
    of.set(key, [...(of.get(key) ?? []), { a, check }]);
  }
  /** A record made again under the same name has no old approval. */
  const isLater = (a: ApprovalRecord, record: Raw) =>
    Date.parse(a.requestedAt ?? '') >= Date.parse(String(record.created));
  const best = (its: Its): PaperCheck =>
    its.find((x) => x.check === 'checked')?.check ?? its[0]?.check ?? null;
  return {
    check(schemaName, record, p) {
      const key = keyOf(schemaName, record.name);
      // Taken back by a person: put back outside Pacioli, it doesn't count.
      if (cancels.get(key)?.some(({ a }) => isLater(a, record))) return null;
      const itself: PapersRead = { ...p, schemaName, record };
      const own = (confirms.get(key) ?? []).filter(
        ({ a }) =>
          isLater(a, record) &&
          signedHas(documentContentOf(a.snapshot), 'record', itself)
      );
      if (schemaName === CUSTOMS_DECLARATION) return best(own);
      // Approved with its declaration.
      const { declaration } = p;
      const along: PapersRead = {
        schemaName: CUSTOMS_DECLARATION,
        record: declaration ?? {},
        ...(schemaName === CUSTOMS_BOOKING
          ? { booking: record }
          : { slips: [record] }),
      };
      const withIt = (
        confirms.get(keyOf(CUSTOMS_DECLARATION, record.declaration)) ?? []
      ).filter(
        ({ a }) =>
          isLater(a, record) &&
          signedHas(
            documentContentOf(a.snapshot),
            schemaName === CUSTOMS_BOOKING ? 'booking' : 'slip',
            along
          )
      );
      return best([...own, ...withIt]);
    },
  };
}
