/**
 * Issue 268: that an approval was withdrawn, and what a new request follows, as
 * its page and the agent read it.
 */
import type { Fyo } from 'fyo';
import { inOneRequest } from 'models/requestReads';
import type { ApprovalRecord } from './approvals';
import { getApproval } from './approvals';
import type { BatchRecord } from './batches';
import { getBatch, getBatchItems } from './batches';
import { batchDecision, withdrawnNearby } from './lastDecision';
import { needsJust, WITHDRAW_NEED } from './needVersion';
import type {
  AfterWithdrawalView,
  LaterMoneyView,
  WithdrawnNearbyView,
  WithdrawnView,
} from './viewTypes';
import type { WithdrawalAnswer } from './withdrawalAnswers';
import { moneyNow } from './withdrawalAnswers';
import type { Withdrawal } from './withdrawals';
import { isBefore, numberOf, OWNER, withdrawalsIn } from './withdrawals';
import type { SaidOfMoney } from './withdrawnMoney';
import { isMoneyOpen, moneySaid } from './withdrawnMoney';

type Request = ApprovalRecord | BatchRecord;

interface Named {
  schemaName: string;
  name: string;
}
const isOf = (a: Named, b: Named) =>
  a.schemaName === b.schemaName && a.name === b.name;

/** By name, beside the owner; null: the owner alone. */
export const mayDecide = (w: Withdrawal): string | null =>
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

export const laterView = (a: WithdrawalAnswer): LaterMoneyView => ({
  said: a.money,
  by: a.approverId,
  at: a.at,
  ...(a.on ? { on: a.on } : {}),
  ...(a.payments ? { payments: a.payments } : {}),
});

/** `withdrawnView`, with what was said of the money since. */
export async function withdrawnViewNow(
  fyo: Fyo,
  w: Withdrawal
): Promise<WithdrawnView> {
  const view = withdrawnView(w);
  const documents: WithdrawnView['documents'] = [];
  for (const d of view.documents) {
    const last = d.money ? (await moneyNow(fyo, w, d))?.answer : undefined;
    documents.push(last ? { ...d, later: laterView(last) } : d);
  }
  // The oldest one in the file is the one that raised what it needs.
  const [first] = (await withdrawalsIn(fyo)).filter(numberOf).slice(-1);
  const opensFrom =
    first?.id === w.id ? await needsJust(fyo, WITHDRAW_NEED) : null;
  return { ...view, documents, ...(opensFrom ? { opensFrom } : {}) };
}

/** What was withdrawn of this request, and what withdrawals came before it. */
export function withWithdrawals(fyo: Fyo, of: Request): Promise<Withdrawals> {
  return inOneRequest(fyo, () => readWithdrawals(fyo, of));
}

interface Withdrawals {
  withdrawn?: WithdrawnView[];
  afterWithdrawal?: AfterWithdrawalView[];
  withdrawnNearby?: WithdrawnNearbyView[];
}

async function readWithdrawals(fyo: Fyo, of: Request): Promise<Withdrawals> {
  const all = await withdrawalsIn(fyo);
  if (!all.length) return {};
  const isBatch = !('schemaName' in of);
  const action = isBatch ? 'submit' : of.action;
  const items: (Named & { snapshot: Record<string, unknown> })[] = isBatch
    ? await getBatchItems(fyo, of.id)
    : [of];
  const documents: Named[] = items;
  const its = all.filter(
    (w) =>
      w.action === action &&
      w.documents.some((d) => documents.some((x) => isOf(x, d)))
  );
  const withdrawn: WithdrawnView[] = [];
  for (const w of its)
    if (w.approval === of.id) withdrawn.push(await withdrawnViewNow(fyo, w));
  // Only the last one of each document says who may decide it now.
  const lastOf = (d: Named) =>
    its.find((w) => w.documents.some((x) => isOf(x, d)));
  const last = new Set(documents.flatMap((d) => lastOf(d) ?? []));
  /** The newest first: those of the same document before this one. */
  const earlierOf = (w: Withdrawal, d: Named) => {
    const at = all.findIndex((x) => x.id === w.id && x.approval === w.approval);
    return all.filter(
      (x, i) =>
        at >= 0 &&
        i > at &&
        x.action === action &&
        x.documents.some((y) => isOf(y, d))
    );
  };
  const after: AfterWithdrawalView[] = [];
  let nearby: WithdrawnNearbyView[] = [];
  if (of.status === 'pending') {
    const said = async (w: Withdrawal, of: Named[], as?: string) => {
      const first = w.isBatch
        ? await getBatch(fyo, w.approval)
        : await getApproval(fyo, w.approval);
      const money: AfterWithdrawalView['money'] = [];
      const notSent: AfterWithdrawalView['notSent'] = [];
      for (const { name, schemaName } of of) {
        const d = { schemaName, name };
        // Of another draft, what is asked for now can be the same money.
        const asked = as ? null : items.find((x) => isOf(x, d))?.snapshot;
        const said = await moneySaid(fyo, w, d, asked);
        if (said) money.push({ name, ...said });
        // Said of an earlier withdrawal of it: that money left as well.
        for (const e of earlierOf(w, d)) {
          const before = await moneySaid(fyo, e, d, asked);
          if (before) money.push({ name, ...before, earlier: e.approval });
        }
        // A warning that an answer took away: who said so stays beside it.
        const last = said ? undefined : (await moneyNow(fyo, w, d))?.answer;
        if (last?.money === 'notSent')
          notSent.push({ name, by: last.approverId, at: last.at });
      }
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
        ...(notSent.length ? { notSent } : {}),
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
    // One line for each: what weighs most of all that was said of it.
    const worstOf = async (w: Withdrawal, d: Named) => {
      const its: SaidOfMoney[] = [];
      for (const x of [w, ...earlierOf(w, d)]) {
        const m = await moneySaid(fyo, x, d);
        if (m) its.push(m);
      }
      const weight = (m: SaidOfMoney) =>
        m.inBooks ? 0 : ['unknown', 'sentOther', 'sent'].indexOf(m.said) + 1;
      return its.sort((a, b) => weight(b) - weight(a))[0] as
        | SaidOfMoney
        | undefined;
    };
    const informs = [];
    for (const x of others) {
      if (x.isAlike) continue;
      if (x.isCancelled && !(await isMoneyOpen(fyo, x.w, x.of))) continue;
      informs.push({ ...x, money: await worstOf(x.w, x.of) });
    }
    nearby = informs
      // Those whose money may have left are never cut off by the others.
      .sort(
        (a, b) =>
          Number(!!b.money) - Number(!!a.money) ||
          (b.w.at ?? '').localeCompare(a.w.at ?? '')
      )
      .slice(0, 5)
      .map(({ w, of: d, party, money }) => ({
        approval: w.approval,
        ...{ schemaName: d.schemaName, name: d.name, party },
        ...{ by: w.approverId, at: w.at, reason: w.reason },
        ...(money
          ? {
              money: money.said,
              ...(money.on ? { on: money.on } : {}),
              ...(money.inBooks ? { inBooks: money.inBooks } : {}),
              ...(money.otherDay ? { otherDay: money.otherDay } : {}),
            }
          : {}),
      }));
  }
  return {
    ...(withdrawn.length ? { withdrawn } : {}),
    ...(after.length ? { afterWithdrawal: after } : {}),
    ...(nearby.length ? { withdrawnNearby: nearby } : {}),
  };
}
