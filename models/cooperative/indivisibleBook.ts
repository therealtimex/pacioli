/**
 * Pacioli (#113 C3, task c113): the book of a cooperative's indivisible
 * assets and its indivisible fund (Law 17/2023 Art. 87.1; words N2 in
 * team/task/c113/pux-ask-1.md, with Product/UX's answer in PRODUCTUX-1.md).
 *
 * The indivisible assets in the register on `asOf` (not disposed), grouped
 * by where they came from in Art. 88.2's order, then those with no source;
 * and each indivisible fund's balance (credit − debit) on `asOf`. A preview,
 * as the rest of the cooperative.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { fixedAssetRegister } from 'models/fixedAssets/fixedAssets';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { charterChanges } from 'models/cooperative/cooperative';
import { FUNDING_SOURCES, FundingSource } from 'models/cooperative/indivisible';

export const FUNDING_SOURCE_LABELS: Record<FundingSource, string> = {
  'state-land': 'Land the State allocated free of land-use fees',
  'indivisible-fund': 'Bought or built with the indivisible fund',
  'state-support': 'State support',
  gift: 'A gift',
  'community-works': 'Works handed over to the cooperative',
  charter: 'Made indivisible by the charter',
};

export const INDIVISIBLE_BOOK_FOOTER =
  'Never divided among members while the cooperative operates (Law on Cooperatives 2023, Art. 87).';

export interface IndivisibleGroup {
  /** The source, or null when "Came from" isn't filled in. */
  source: FundingSource | null;
  assets: string[];
  cost: Money;
  bookValue: Money;
}

export interface IndivisibleBook {
  asOf: string;
  groups: IndivisibleGroup[];
  total: { count: number; cost: Money; bookValue: Money };
  funds: { fund: string; account: string; balance: Money }[];
  words: string[];
}

const plural = (n: number) => `${n} asset${n === 1 ? '' : 's'}`;

export async function indivisibleBook(
  fyo: Fyo,
  asOf: string
): Promise<IndivisibleBook> {
  const zero = fyo.pesa(0);
  const fmt = (m: Money) => fyo.format(m, 'Currency');
  const register = await fixedAssetRegister(fyo, asOf);
  const keys: (FundingSource | null)[] = [...FUNDING_SOURCES, null];
  const groups: IndivisibleGroup[] = keys.map((source) => ({
    source,
    assets: [],
    cost: zero,
    bookValue: zero,
  }));
  for (const l of register.lines) {
    if (!l.indivisible || l.disposal) continue;
    const src = (l.indivisible.fundingSource ?? null) as FundingSource | null;
    const g = groups.find((x) => x.source === src) ?? groups[groups.length - 1];
    g.assets.push(l.asset);
    g.cost = g.cost.add(l.cost);
    g.bookValue = g.bookValue.add(l.netBookValue);
  }
  const used = groups.filter((g) => g.assets.length);
  const total = used.reduce(
    (a, g) => ({
      count: a.count + g.assets.length,
      cost: a.cost.add(g.cost),
      bookValue: a.bookValue.add(g.bookValue),
    }),
    { count: 0, cost: zero, bookValue: zero }
  );

  // Each indivisible fund the charter named on or before asOf, its balance.
  const funds: IndivisibleBook['funds'] = [];
  for (const c of await charterChanges(fyo)) {
    if (c.effectiveFrom > asOf) continue;
    for (const f of c.funds) {
      if (!f.indivisible || !f.account) continue;
      if (funds.some((x) => x.account === f.account)) continue;
      const rows = (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['debit', 'credit', 'date'],
          filters: { account: f.account, reverted: false },
        }
      )) as Record<string, unknown>[];
      const balance = rows
        .filter((r) => (calendarDateString(r.date) ?? '') <= asOf)
        .reduce(
          (a, r) =>
            a
              .add(fyo.pesa((r.credit as string) ?? 0))
              .sub(fyo.pesa((r.debit as string) ?? 0)),
          zero
        );
      funds.push({ fund: f.name, account: f.account, balance });
    }
  }

  const words = [
    `Indivisible assets and the indivisible fund on ${asOf} (preview)`,
  ];
  if (!used.length)
    words.push(
      'No indivisible assets yet. To add one, mark it Indivisible on the asset.'
    );
  for (const g of used) {
    const tail = `${plural(g.assets.length)}, cost ${fmt(
      g.cost
    )}, book value ${fmt(g.bookValue)}`;
    words.push(
      g.source
        ? `${FUNDING_SOURCE_LABELS[g.source]}: ${tail}`
        : `“Came from” not filled in: ${tail}. Fill it in on each asset.`
    );
  }
  if (used.length)
    words.push(
      `All indivisible assets: ${total.count}, cost ${fmt(
        total.cost
      )}, book value ${fmt(total.bookValue)}.`
    );
  for (const f of funds) words.push(`${f.fund}: balance ${fmt(f.balance)}.`);
  words.push(INDIVISIBLE_BOOK_FOOTER);
  return { asOf, groups: used, total, funds, words };
}
