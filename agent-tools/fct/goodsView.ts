/**
 * Issue 382: what the owner's page shows to answer whether a contractor's
 * goods and services are priced separately: which contractors have imported
 * goods on their bills, and each bill's lines (GET /api/view/contractor-goods).
 * Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { IMPORT_VAT_ACCOUNT } from 'models/baseModels/Tax/taxSide';
import {
  goodsApartFor,
  savedGoodsApart,
} from 'models/regionalModels/vn/fctReturnChoices';
import { ModelNameEnum } from 'models/types';
import { formatUnits } from '../decimal';
import { ledgerDateToISO } from '../money';
import { billGoods } from './billGoods';

type Row = Record<string, unknown>;

/** What the contractors page says of one of them. */
export interface GoodsState {
  /** For all their bills; null: nobody has said. */
  apart: boolean | null;
  savedOn: string | null;
  /** Posted bills with an answer of their own. */
  bills: number;
  /** Posted bills with VAT on imports that no answer is for. */
  unanswered: number;
}

export interface GoodsBillView {
  bill: string;
  date: string;
  currency: string;
  /** What the bill puts on the payable, and what of it is goods. */
  total: string;
  goods: string;
  /** Its own answer; null: none. */
  apart: boolean | null;
  lines: {
    name: string;
    item: string;
    description: string;
    amount: string;
    /** VAT on imports: goods by itself. */
    imported: boolean;
    /** The owner said so. */
    named: boolean;
  }[];
}

/** The newest bills shown; those with an answer or imported goods always. */
export const GOODS_BILLS_SHOWN = 30;

/** Every posted bill, not a debit note, that has VAT on imports. */
async function importedBills(fyo: Fyo): Promise<Set<string>> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'accountNumber'],
  })) as Row[];
  // As isUnderCode, for every account at once.
  const byName = new Map(accounts.map((a) => [String(a.name), a]));
  const isImport = (name: string): boolean => {
    const seen = new Set<string>();
    for (let at = name; at && !seen.has(at); ) {
      seen.add(at);
      const row = byName.get(at);
      if (String(row?.accountNumber ?? '').startsWith(IMPORT_VAT_ACCOUNT))
        return true;
      at = String(row?.parentAccount ?? '');
    }
    return false;
  };
  const imports = [...byName.keys()].filter(isImport);
  if (!imports.length) return new Set();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName'],
    filters: {
      account: ['in', imports],
      referenceType: ModelNameEnum.PurchaseInvoice,
      reverted: false,
    } as never,
  })) as Row[];
  return new Set(rows.map((r) => String(r.referenceName)));
}

const postedBills = async (fyo: Fyo, party?: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'party', 'date', 'returnAgainst'],
      filters: {
        submitted: true,
        cancelled: false,
        ...(party ? { party } : {}),
      },
    })) as Row[]
  ).filter((b) => !b.returnAgainst);

/** By contractor. */
export async function goodsStates(
  fyo: Fyo,
  parties: string[]
): Promise<Map<string, GoodsState>> {
  const answers = await savedGoodsApart(fyo);
  const imports = await importedBills(fyo);
  const posted =
    imports.size || answers.some((a) => a.bill !== null)
      ? await postedBills(fyo)
      : [];
  const names = new Set(posted.map((b) => String(b.name)));
  const withGoods = posted.filter((b) => imports.has(String(b.name)));
  return new Map(
    parties.map((party) => {
      const theirs = answers.filter((a) => a.party === party);
      const all = theirs.find((a) => a.bill === null);
      return [
        party,
        {
          apart: all?.apart ?? null,
          savedOn: all?.savedOn ?? null,
          bills: theirs.filter((a) => a.bill !== null && names.has(a.bill))
            .length,
          unanswered: withGoods.filter(
            (b) =>
              b.party === party &&
              !goodsApartFor(answers, party, String(b.name))
          ).length,
        },
      ];
    })
  );
}

/** One contractor's bills, the newest first. */
export async function goodsBillsView(
  fyo: Fyo,
  party: string
): Promise<{ party: string; bills: GoodsBillView[]; more: number }> {
  const answers = (await savedGoodsApart(fyo)).filter(
    (a) => a.party === party && a.bill !== null
  );
  const imports = await importedBills(fyo);
  const day = (b: Row) => ledgerDateToISO(b.date as string) ?? '';
  const all = (await postedBills(fyo, party)).sort(
    (a, b) =>
      day(b).localeCompare(day(a)) ||
      String(b.name).localeCompare(String(a.name))
  );
  const shown = all.filter(
    (b, i) =>
      i < GOODS_BILLS_SHOWN ||
      imports.has(String(b.name)) ||
      answers.some((a) => a.bill === b.name)
  );
  const bills: GoodsBillView[] = [];
  for (const b of shown) {
    const bill = String(b.name);
    const answer = answers.find((a) => a.bill === bill);
    const parts = await billGoods(fyo, bill, answer?.goods ?? []);
    if (!parts) continue;
    const doc = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      bill
    )) as Invoice;
    bills.push({
      bill,
      date: day(b),
      currency: parts.currency,
      total: formatUnits(parts.total, 2),
      goods: formatUnits(parts.goods, 2),
      apart: answer?.apart ?? null,
      lines: (doc.items ?? []).map((l) => {
        const name = String(l.name);
        return {
          name,
          item: String(l.item ?? ''),
          description: String(l.description ?? ''),
          amount: formatUnits(parts.shares.get(name) ?? BigInt(0), 2),
          imported: parts.imported.includes(name),
          named: answer?.goods.includes(name) ?? false,
        };
      }),
    });
  }
  return { party, bills, more: all.length - shown.length };
}
