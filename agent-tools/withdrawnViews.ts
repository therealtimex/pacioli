/**
 * Issue 268: that an approval was withdrawn, and what a new request follows, as
 * its page and the agent read it.
 */
import type { Fyo } from 'fyo';
import type { ApprovalRecord } from './approvals';
import { getApproval } from './approvals';
import type { BatchRecord } from './batches';
import { getBatch, getBatchItems } from './batches';
import { batchDecision, withdrawnNearby } from './lastDecision';
import type {
  AfterWithdrawalView,
  WithdrawnNearbyView,
  WithdrawnView,
} from './viewTypes';
import type { Withdrawal } from './withdrawals';
import { isBefore, numberOf, OWNER, withdrawalsIn } from './withdrawals';

type Request = ApprovalRecord | BatchRecord;

interface Named {
  schemaName: string;
  name: string;
}
const isOf = (a: Named, b: Named) =>
  a.schemaName === b.schemaName && a.name === b.name;

/** By name, beside the owner; null: the owner alone. */
const mayDecide = (w: Withdrawal): string | null =>
  w.isSigned && w.scope === 'own' && w.by !== OWNER ? w.approverId : null;

export const withdrawnView = (w: Withdrawal): WithdrawnView => ({
  number: numberOf(w),
  by: w.approverId,
  at: w.at,
  reason: w.reason,
  scope: w.scope,
  documents: w.documents,
  newRequest: w.newRequest,
  mayDecide: mayDecide(w),
});

/** What the next approver has to know of the money, or it is sent twice. */
const moneySaid = (w: Withdrawal, of: Named) => {
  const { money } = w.documents.find((d) => isOf(d, of)) ?? {};
  return money === 'unknown' || money === 'sentOther' ? money : undefined;
};

/** What was withdrawn of this request, and what withdrawals came before it. */
export async function withWithdrawals(
  fyo: Fyo,
  of: Request
): Promise<{
  withdrawn?: WithdrawnView[];
  afterWithdrawal?: AfterWithdrawalView[];
  withdrawnNearby?: WithdrawnNearbyView[];
}> {
  const all = await withdrawalsIn(fyo);
  if (!all.length) return {};
  const isBatch = !('schemaName' in of);
  const action = isBatch ? 'submit' : of.action;
  const documents: Named[] = isBatch ? await getBatchItems(fyo, of.id) : [of];
  const its = all.filter(
    (w) =>
      w.action === action &&
      w.documents.some((d) => documents.some((x) => isOf(x, d)))
  );
  const withdrawn = its.filter((w) => w.approval === of.id).map(withdrawnView);
  // Only the last one of each document says who may decide it now.
  const lastOf = (d: Named) =>
    its.find((w) => w.documents.some((x) => isOf(x, d)));
  const last = new Set(documents.flatMap((d) => lastOf(d) ?? []));
  const after: AfterWithdrawalView[] = [];
  let nearby: WithdrawnNearbyView[] = [];
  if (of.status === 'pending') {
    const said = async (w: Withdrawal, of: Named[], as?: string) => {
      const first = w.isBatch
        ? await getBatch(fyo, w.approval)
        : await getApproval(fyo, w.approval);
      const money = of.flatMap((d) => {
        const said = moneySaid(w, d);
        return said ? [{ name: d.name, said }] : [];
      });
      after.push({
        approval: w.approval,
        askedAt: first?.requestedAt ?? null,
        by: w.approverId,
        at: w.at,
        reason: w.reason,
        scope: w.scope,
        mayDecide: mayDecide(w),
        ...(as ? { as } : {}),
        ...(money.length ? { money } : {}),
      });
    };
    for (const w of last)
      if (!isBefore(w, { id: of.id, isBatch }))
        // Of each document only its last withdrawal: that answer stands.
        await said(
          w,
          documents.filter((d) => lastOf(d) === w)
        );
    const others = await withdrawnNearby(
      fyo,
      isBatch
        ? (await getBatchItems(fyo, of.id)).map((i) => batchDecision(of, i))
        : [of]
    );
    for (const { w, of: d, isAlike } of others)
      if (isAlike) await said(w, [d], d.name);
    nearby = others
      .filter((x) => !x.isAlike)
      // Those whose money may have left are never cut off by the others.
      .sort(
        (a, b) =>
          Number(!!moneySaid(b.w, b.of)) - Number(!!moneySaid(a.w, a.of)) ||
          (b.w.at ?? '').localeCompare(a.w.at ?? '')
      )
      .slice(0, 5)
      .map(({ w, of: d, party }) => ({
        approval: w.approval,
        ...{ schemaName: d.schemaName, name: d.name, party },
        ...{ by: w.approverId, at: w.at, reason: w.reason },
        ...(moneySaid(w, d) ? { money: moneySaid(w, d) } : {}),
      }));
  }
  return {
    ...(withdrawn.length ? { withdrawn } : {}),
    ...(after.length ? { afterWithdrawal: after } : {}),
    ...(nearby.length ? { withdrawnNearby: nearby } : {}),
  };
}
