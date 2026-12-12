/**
 * Pacioli (task k113, issue 113 C7; m113 FU 1, c113 FU 5): a cooperative's
 * checks shown with an approval request, so the person approving sees what
 * the agent was told. Stored at the request in the approval's display-only
 * checks column (as #101's distribution checks: not signed, not in the
 * content hash), each put into words again by the page in its language.
 *
 * For a journal entry of a company that is a cooperative on the entry's day:
 * - rows on the members' capital account naming members: Art. 74's caps
 *   against capital contributed after the entry (C5's capChecks); for a
 *   member whose capital goes down alone, Art. 90 with their open items on
 *   the day (art90); for a transfer between members, the charter's word
 *   (transferRule);
 * - a row crediting an indivisible asset with that asset: Art. 88 and 84
 *   (indivisibleDisposal, C3's check).
 * Nothing here refuses or posts; a failure leaves the request without
 * checks rather than stopping it.
 */
import type { Fyo } from 'fyo';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import {
  indivisibleAssets,
  indivisibleDisposalChecks,
  indivisibleFundAccounts,
} from 'models/cooperative/indivisible';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import {
  capChecks,
  openWithMember,
  TRANSFER_NOTE,
} from './tools/memberCapital';

export interface CoopCheck {
  check:
    | 'memberCap'
    | 'associatesCap'
    | 'foreignCap'
    | 'art90'
    | 'transferRule'
    | 'indivisibleDisposal';
  status: 'listed' | 'clear' | 'notChecked';
  words: string;
  source: string;
  details: Record<string, unknown>;
}

export const COOP_CHECKS: readonly CoopCheck['check'][] = [
  'memberCap',
  'associatesCap',
  'foreignCap',
  'art90',
  'transferRule',
  'indivisibleDisposal',
];

const u = (v: unknown): Units => {
  const x = (v as { float?: number } | null)?.float ?? v;
  return parseUnits(String(x ?? '0') || '0') ?? ZERO;
};

export async function coopChecksOfEntry(
  fyo: Fyo,
  entry: object
): Promise<CoopCheck[] | null> {
  try {
    if (!fyo.schemaMap[ModelNameEnum.CooperativeSettings]) return null;
    const doc = entry as { date?: unknown; accounts?: unknown };
    // verifier k113 v1 S2-1: the draft's calendar day in any time zone
    // (a Date at local midnight is the day before at UTC+7 via toISOString).
    const date =
      storedCalendarDate(doc.date as Date | string | null | undefined) ?? '';
    if (!date || (await organizationTypeOn(fyo, date)) !== COOPERATIVE)
      return null;
    const lines = (doc.accounts ?? []) as Record<string, unknown>[];
    const out: CoopCheck[] = [];

    // Members' capital (C5).
    const settings = await fyo.doc.getDoc(ModelNameEnum.CooperativeSettings);
    const capital = (settings.membersCapitalAccount as string) || '';
    const change = new Map<string, Units>();
    if (capital)
      for (const l of lines) {
        if (l.account !== capital || typeof l.party !== 'string' || !l.party)
          continue;
        change.set(
          l.party,
          (change.get(l.party) ?? ZERO) + u(l.credit) - u(l.debit)
        );
      }
    for (const [p, v] of change) if (v === ZERO) change.delete(p);
    if (change.size) {
      // Product/UX k113 S4: a member whose capital goes down can't rise
      // above a cap; only the others' shares can, so their own line goes.
      out.push(
        ...(await capChecks(fyo, date, change)).checks.filter(
          (c) =>
            !(
              c.check === 'memberCap' &&
              (change.get(
                String((c.details as { party?: unknown } | null)?.party)
              ) ?? ZERO) < ZERO
            )
        )
      );
      const down = [...change].filter(([, v]) => v < ZERO);
      const up = [...change].filter(([, v]) => v > ZERO);
      if (down.length && up.length)
        out.push({
          check: 'transferRule',
          status: 'listed',
          words: TRANSFER_NOTE,
          source: 'Law on Cooperatives 2023 (no rule found)',
          details: {
            from: down.map(([p]) => p).join(', '),
            to: up.map(([p]) => p).join(', '),
          },
        });
      else
        for (const [party] of down) {
          const open = await openWithMember(fyo, party, date);
          out.push({
            check: 'art90',
            status: open.receivable > ZERO ? 'listed' : 'clear',
            words: `Capital is returned to a member only after they have met their financial obligations to the cooperative (Law on Cooperatives 2023, Art. 90). On ${date}, ${party} owes the cooperative ${formatUnits(
              open.receivable,
              2
            )} and the cooperative owes ${party} ${formatUnits(
              open.payable,
              2
            )} on its receivable and payable accounts. Pacioli sees only those accounts, so ask your accountant about any other obligation, such as a loan.`,
            source: 'Law on Cooperatives 2023, Art. 90',
            details: {
              party,
              date,
              receivable: formatUnits(open.receivable, 2),
              payable: formatUnits(open.payable, 2),
            },
          });
        }
    }

    // An indivisible asset's disposal (C3).
    const credited = lines.filter(
      (l) =>
        typeof l.fixedAsset === 'string' && l.fixedAsset && u(l.credit) > ZERO
    );
    if (credited.length) {
      const indivisible = await indivisibleAssets(fyo);
      const funds = await indivisibleFundAccounts(fyo);
      // The proceeds: a debit row on a Bank, Cash or Receivable account.
      let proceeds: string | undefined;
      for (const l of lines) {
        if (l.fixedAsset || u(l.debit) <= ZERO) continue;
        const type = String(
          (await fyo.getValue(
            ModelNameEnum.Account,
            String(l.account),
            'accountType'
          )) ?? ''
        );
        if (['Bank', 'Cash', 'Receivable'].includes(type)) {
          proceeds = String(l.account);
          break;
        }
      }
      for (const asset of new Set(credited.map((l) => String(l.fixedAsset)))) {
        if (!indivisible.has(asset)) continue;
        const words = await indivisibleDisposalChecks(
          fyo,
          asset,
          date,
          proceeds
        );
        if (!words.length) continue;
        out.push({
          check: 'indivisibleDisposal',
          status: 'listed',
          words: words[0],
          source: 'Law on Cooperatives 2023, Art. 84, 88',
          details: {
            asset,
            proceedsAccount: proceeds ?? null,
            proceedsInFund: proceeds ? funds.includes(proceeds) : null,
          },
        });
      }
    }
    return out.length ? out : null;
  } catch {
    return null;
  }
}
