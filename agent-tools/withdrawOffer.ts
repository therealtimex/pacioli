/**
 * Issue 268: what a person can withdraw of an approval now, for its page. It
 * goes by the checks of the act itself (withdraw.ts), which looks again when it
 * is done.
 */
import type { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  approvalContent,
  contentMatches,
  documentContentOf,
  requireApproverToken,
} from './approvals';
import { formatUnits } from './decimal';
import { AgentToolError } from './errors';
import { WITHDRAW_NEED, wouldNeed } from './needVersion';
import { foreignLinesIn } from './ruleForeign';
import { bankAccounts, moneyMoved } from './ruleMoney';
import type {
  MoneyLaterOfferView,
  WithdrawOfferView,
  WithdrawStateView,
} from './viewTypes';
import type { Covered, ReadCovered } from './withdraw';
import { isSame, isWhole, paysOut, readCovered, scopeNow } from './withdraw';
import { moneyNow, paymentsLike } from './withdrawalAnswers';
import { numberOf, OWNER, withdrawalsIn } from './withdrawals';
import { requestSince } from './withdrawnAtClose';
import {
  dayOf,
  enteredSince,
  oneOf,
  postedAsMuch,
  rowOf,
  withdrawnMoney,
} from './withdrawnMoney';

type Pays = NonNullable<WithdrawOfferView['documents'][number]['pays']>;

/**
 * What leaves, as the bank statement has it: from an account in another
 * currency that currency's amount, not what the books make of it.
 */
function amountsOf(fyo: Fyo, d: Covered, banks: Set<string>): Pays['amounts'] {
  if (!d.posting) return null;
  const lines = foreignLinesIn(fyo, documentContentOf(d.snapshot));
  if (!lines) return null;
  const sums = new Map<string, bigint>();
  const foreign = new Set<string>();
  for (const l of lines) {
    if (!banks.has(l.account)) continue;
    foreign.add(l.account);
    if (l.side === 'credit')
      sums.set(l.currency, (sums.get(l.currency) ?? 0n) + l.amount);
  }
  const { out } = moneyMoved(
    d.posting.filter((r) => !foreign.has(r.account)),
    banks
  );
  if (out === null) return null;
  const own = companyCurrency(fyo);
  if (out > 0n) sums.set(own, (sums.get(own) ?? 0n) + out);
  return [...sums].map(([currency, amount]) => ({
    amount: formatUnits(amount),
    currency,
  }));
}

function moneyOf(fyo: Fyo, d: Covered, banks: Set<string>) {
  if (d.schemaName !== 'Payment' && d.schemaName !== 'JournalEntry') return {};
  const rows = d.posting ?? [];
  if (!paysOut(d, banks))
    return (moneyMoved(rows, banks).in ?? 0n) > 0n
      ? { receives: true as const }
      : {};
  const parties = [...new Set(rows.flatMap((r) => r.party ?? []))];
  const from = rows.filter(
    (r) => banks.has(r.account) && moneyMoved([r], banks).out !== 0n
  );
  const pays: Pays = {
    to: parties.length ? parties.join(', ') : null,
    amounts: amountsOf(fyo, d, banks),
    from: [...new Set(from.map((r) => r.account))],
  };
  return { pays };
}

const shownState = (d: Covered) =>
  d.stopped && d.state === 'open' ? 'withdrawn' : d.state;

/**
 * What this person can withdraw of it now, and how each document stands, also
 * where nothing can be withdrawn (any more): the page says that by document.
 */
export async function withdrawView(
  fyo: Fyo,
  id: string,
  credential: string
): Promise<{
  withdraw?: WithdrawOfferView;
  withdrawStates?: WithdrawStateView[];
  moneyLater?: MoneyLaterOfferView[];
}> {
  const read = await readCovered(fyo, id);
  if (read.of.status === 'pending') return {};
  const withdraw = await offerOf(fyo, read, credential);
  const later = await laterOf(fyo, read, credential);
  return {
    ...(withdraw ? { withdraw } : {}),
    ...(later.length ? { moneyLater: later } : {}),
    withdrawStates: read.covered.map((d) => ({
      schemaName: d.schemaName,
      name: d.name,
      state: shownState(d),
    })),
  };
}

/**
 * Of which withdrawn payments this person can say now whether the money was
 * sent (withdrawalAnswers.ts). It shows what was withdrawn, never the draft of
 * today, and says beside it how that one stands.
 */
async function laterOf(
  fyo: Fyo,
  { of, batch, single, items, covered }: ReadCovered,
  credential: string
): Promise<MoneyLaterOfferView[]> {
  const out: MoneyLaterOfferView[] = [];
  let banks: Set<string> | null = null;
  for (const w of await withdrawalsIn(fyo)) {
    const withdrawal = numberOf(w);
    if (w.approval !== of.id || !withdrawal) continue;
    if (credential !== OWNER && !(w.isSigned && w.by === credential)) continue;
    for (const d of w.documents) {
      const its = covered.find((x) => isSame(x, d));
      if (!d.money || !its) continue;
      banks ??= await bankAccounts(fyo);
      const now = await moneyNow(fyo, w, d);
      const since =
        its.state === 'open'
          ? await requestSince(fyo, its.stopped ?? w, d)
          : null;
      const stored = batch ? items.find((i) => isSame(i, d)) : single;
      const books = await withdrawnMoney(fyo);
      const x = oneOf(books, w, d);
      const inBooks = x && books.inBooks.get(x);
      const otherDay = x && books.otherDay.get(x);
      const wrongDay = x && books.wrongDay.get(x);
      const entered =
        x && now!.money === 'sent' && !inBooks
          ? await enteredSince(fyo, books, x)
          : [];
      const row = await rowOf(fyo, d);
      const on = now!.answer?.on;
      const date = its.state === 'open' && row && dayOf(row.date);
      out.push({
        withdrawal,
        ...{ schemaName: d.schemaName, name: d.name },
        said: now!.money,
        passkey: !!of.passkey,
        ...(on ? { on } : {}),
        ...(on && date && date !== on ? { dated: date } : {}),
        ...(inBooks ? { inBooks } : {}),
        ...(otherDay ? { otherDay } : {}),
        ...(wrongDay ? { wrongDay } : {}),
        ...(entered.length ? { entered } : {}),
        ...(since?.is === 'pending' ? { request: since.id } : {}),
        ...moneyOf(fyo, its, banks),
        draft:
          its.state === 'done'
            ? Number(row?.cancelled ?? 0)
              ? 'cancelled'
              : 'posted'
            : its.state === 'gone'
            ? 'gone'
            : contentMatches(stored!, {
                ...approvalContent(
                  await fyo.doc.getDoc(d.schemaName, d.name, {
                    skipDocumentCache: true,
                  }),
                  'submit'
                ),
                // Its day may have to change: that is no other payment.
                date: documentContentOf(stored!.snapshot)?.date,
              })
            ? 'same'
            : 'changed',
        payments: await paymentsLike(fyo, w, {
          ...its,
          date: String(documentContentOf(its.snapshot)?.date ?? '').slice(
            0,
            10
          ),
        }),
      });
    }
  }
  return out;
}

async function offerOf(
  fyo: Fyo,
  read: ReadCovered,
  credential: string
): Promise<WithdrawOfferView | undefined> {
  const { of, batch, items, action, covered } = read;
  if (of.status !== 'approved') return undefined;
  const isOpen = (d: Covered) => d.state === 'open' && !d.stopped;
  if (!covered.some(isOpen)) return undefined;
  const together = !!batch && isWhole(batch, items);
  if (together && covered.some((d) => d.state === 'done')) return undefined;
  let scope: WithdrawOfferView['scope'];
  try {
    scope = await scopeNow(fyo, read, credential, requireApproverToken(fyo));
  } catch (error) {
    if (error instanceof AgentToolError) return undefined;
    throw error;
  }
  const asksMoney = action === 'submit' && !batch?.till;
  const banks = asksMoney ? await bankAccounts(fyo) : new Set<string>();
  const documents: WithdrawOfferView['documents'] = [];
  for (const d of covered) {
    const money = asksMoney && isOpen(d) ? moneyOf(fyo, d, banks) : {};
    const asMuch = 'pays' in money ? await postedAsMuch(fyo, d) : [];
    documents.push({
      ...{ schemaName: d.schemaName, name: d.name, state: shownState(d) },
      ...money,
      ...(asMuch.length ? { asMuch } : {}),
    });
  }
  const opensFrom = await wouldNeed(fyo, WITHDRAW_NEED);
  return {
    ...{ scope, approvedBy: of.approverId, passkey: !!of.passkey, together },
    ...(opensFrom ? { opensFrom } : {}),
    documents,
  };
}
