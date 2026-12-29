/**
 * Issue 268: what a person can withdraw of an approval now, for its page. It
 * goes by the checks of the act itself (withdraw.ts), which looks again when it
 * is done.
 */
import type { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { documentContentOf, requireApproverToken } from './approvals';
import { formatUnits } from './decimal';
import { AgentToolError } from './errors';
import { foreignLinesIn } from './ruleForeign';
import { bankAccounts, moneyMoved } from './ruleMoney';
import type { WithdrawOfferView, WithdrawStateView } from './viewTypes';
import type { Covered, ReadCovered } from './withdraw';
import { isWhole, paysOut, readCovered, scopeNow } from './withdraw';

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
}> {
  const read = await readCovered(fyo, id);
  if (read.of.status === 'pending') return {};
  const withdraw = await offerOf(fyo, read, credential);
  return {
    ...(withdraw ? { withdraw } : {}),
    withdrawStates: read.covered.map((d) => ({
      schemaName: d.schemaName,
      name: d.name,
      state: shownState(d),
    })),
  };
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
  return {
    scope,
    approvedBy: of.approverId,
    passkey: !!of.passkey,
    together,
    documents: covered.map((d) => ({
      schemaName: d.schemaName,
      name: d.name,
      state: shownState(d),
      ...(asksMoney && isOpen(d) ? moneyOf(fyo, d, banks) : {}),
    })),
  };
}
