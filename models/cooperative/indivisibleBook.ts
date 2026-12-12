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
import {
  charterChanges,
  COOPERATIVE,
  LEFT,
  memberRows,
} from 'models/cooperative/cooperative';
import { organizationTypeOn } from 'models/organizationType';
import {
  FUNDING_SOURCES,
  FundingSource,
  IndivisibleError,
} from 'models/cooperative/indivisible';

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

/**
 * Task c113 item 4 (the lead's option 1 on verdict v3's S3): the journal
 * tool takes no fixedAsset on a line, so an indivisible asset handed to a
 * member there credits the asset's account with no asset named. For a
 * cooperative on `date`, an entry whose lines name a member admitted by
 * that day and credit an account holding an indivisible asset not
 * disposed of by that day is refused; the way out is the disposal draft,
 * which carries the General Meeting check. Words: PRODUCTUX-2.md.
 */
export async function assertNoIndivisibleAccountToMember(
  fyo: Fyo,
  date: string,
  lines: { account: string; party?: string; credit: boolean }[]
): Promise<void> {
  const named = [...new Set(lines.map((l) => l.party ?? '').filter(Boolean))];
  if (!named.length) return;
  if ((await organizationTypeOn(fyo, date)) !== COOPERATIVE) return;
  const credited = new Set(lines.filter((l) => l.credit).map((l) => l.account));
  if (!credited.size) return;
  const held = (await fixedAssetRegister(fyo, date)).lines.filter(
    (l) =>
      l.indivisible &&
      !l.disposal &&
      l.inServiceDate <= date &&
      credited.has(l.accounts.asset)
  );
  if (!held.length) return;
  const rows = await memberRows(fyo);
  const party = named.find((p) =>
    rows.some(
      (r) => r.party === p && r.memberKind !== LEFT && r.effectiveFrom <= date
    )
  );
  if (!party) return;
  const account = held[0].accounts.asset;
  const row = lines.findIndex((l) => l.credit && l.account === account) + 1;
  const onIt = held.filter((l) => l.accounts.asset === account);
  const names = onIt.map((l) => `${l.asset} ${l.assetName}`);
  const words = indivisibleAccountWords(row, account, names, party);
  throw new IndivisibleError('INDIVISIBLE_ACCOUNT_TO_MEMBER', words.en, {
    field: `lines[${row - 1}]`,
    account,
    party,
    assets: onIt.map((l) => l.asset),
    words,
    next: `create_draft_asset_disposal { asset } to sell or liquidate it; otherwise the member's rows in a separate create_draft_journal_entry`,
  });
}

/** PRODUCTUX-2 R1, en and vi; up to three assets, then "and N more". */
export function indivisibleAccountWords(
  row: number,
  account: string,
  assets: string[],
  party: string
): { en: string; vi: string } {
  const shown = assets.slice(0, 3).join(', ');
  const rest = assets.length - 3;
  const en = rest > 0 ? `${shown} and ${rest} more` : shown;
  const vi = rest > 0 ? `${shown} và ${rest} tài sản khác` : shown;
  const held =
    assets.length === 1
      ? `an indivisible asset (${en})`
      : `indivisible assets (${en})`;
  return {
    en: `Row ${row} credits ${account}, which holds ${held}, and this entry names ${party}, a member. Indivisible assets are never divided among members while the cooperative operates (Art. 87). To sell or liquidate one, draft that asset's disposal instead: the draft tells whoever approves it that the General Meeting must approve the sale first (Art. 88). If the row isn't for an indivisible asset, record the member's rows in a separate entry. Nothing was saved.`,
    vi: `Dòng ${row} ghi có ${account}, tài khoản đang ghi nhận tài sản không chia (${vi}), và bút toán này ghi tên ${party}, là thành viên. Tài sản không chia không được chia cho thành viên trong quá trình hợp tác xã hoạt động (Điều 87). Để nhượng bán hoặc thanh lý tài sản đó, hãy lập bút toán thanh lý của chính tài sản đó: bản nháp này nhắc người phê duyệt rằng Đại hội thành viên phải chấp thuận trước (Điều 88). Nếu dòng này không dành cho tài sản không chia, hãy ghi các dòng của thành viên thành một bút toán riêng. Chưa có gì được lưu.`,
  };
}
