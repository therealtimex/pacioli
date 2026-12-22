/**
 * Pacioli (issue 265, task co1 round 2 step 4): what each line of a posted
 * invoice was worth, before tax: its amount, less its own discount, less its
 * share of the discount on the whole invoice. A line's stored `amount` and
 * the invoice's `netTotal` are before every discount, so sharing the ledger
 * or a member's use by them gives a discount to lines that had none.
 *
 * The invoice's own figures as it posted (Invoice.postedBases), not worked
 * out again here. In Vietnam points are a way of paying, so they stay in.
 * Only invoices that carry a discount are read; for the others the stored
 * amounts are the value.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';

export interface LineValue {
  /** The line's row name. */
  line: string;
  item: string;
  account: string;
  /** What it was worth, in the invoice's currency, signed as its amount. */
  value: string;
  /** What its account's row holds of it: more, for a discount after tax. */
  posted: string;
  /** Where a discount that isn't in the lines' rows is posted, or ''. */
  discountAccount: string;
}

const INVOICES: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];
const text = (v: unknown) => String(v ?? '');
type Row = Record<string, unknown>;

export class LineValues {
  private readonly answers = new Map<string, Promise<LineValue[]>>();

  private constructor(
    private readonly fyo: Fyo,
    private readonly discounted: ReadonlySet<string>
  ) {}

  /** The books as they are now; make a new one for each calculation. */
  static async read(fyo: Fyo): Promise<LineValues> {
    const discounted = new Set<string>();
    for (const type of INVOICES) {
      const names = async (
        table: string,
        field: 'name' | 'parent',
        filters: Row
      ) => {
        for (const r of (await fyo.db.getAllRaw(table, {
          fields: [field],
          filters: filters as never,
        })) as Row[])
          discounted.add(`${type}\n${text(r[field])}`);
      };
      await names(type, 'name', { discountPercent: ['!=', 0] });
      await names(type, 'name', { setDiscountAmount: true });
      await names(`${type}Item`, 'parent', { itemDiscountPercent: ['!=', 0] });
      await names(`${type}Item`, 'parent', { setItemDiscountAmount: true });
      // A return takes back what its original charged, discounts and all.
      for (const r of (await fyo.db.getAllRaw(type, {
        fields: ['name', 'returnAgainst'],
        filters: { returnAgainst: ['!=', ''] } as never,
      })) as Row[])
        if (discounted.has(`${type}\n${text(r.returnAgainst)}`))
          discounted.add(`${type}\n${text(r.name)}`);
    }
    return new LineValues(fyo, discounted);
  }

  /** Each line's value, in the lines' order; null: no discount to take off. */
  async of(type: string, name: string): Promise<LineValue[] | null> {
    const key = `${type}\n${name}`;
    if (!this.discounted.has(key)) return null;
    let answer = this.answers.get(key);
    if (!answer) {
      answer = this.answer(type, name);
      this.answers.set(key, answer);
    }
    return answer;
  }

  /** What the invoice comes to before tax, after its discounts, or null. */
  async netOf(type: string, name: string): Promise<string | null> {
    const lines = await this.of(type, name);
    return lines
      ? lines.reduce(
          (sum, l) => sum.add(this.fyo.pesa(l.value)),
          this.fyo.pesa(0)
        ).store
      : null;
  }

  private async answer(type: string, name: string): Promise<LineValue[]> {
    const invoice = (await this.fyo.doc.getDoc(type, name, {
      skipDocumentCache: true,
    })) as Invoice;
    await invoice.loadPostedDiscounting();
    const state = await invoice.loadTaxBase();
    // One posted before the discounts were shared over the lines has them on
    // none: they are shared here as they are now.
    const values =
      state.way === 'old'
        ? invoice.basesOf(await invoice.computeTaxBase('spread'))
        : await invoice.postedBases();
    const { lines } = invoice.getPostedLineAmounts();
    const discountAccount = text(
      invoice.discountAccount ||
        this.fyo.singles.AccountingSettings?.discountAccount
    );
    return (invoice.items ?? []).map((item, i) => ({
      line: text(item.name),
      item: text(item.item),
      account: text(item.account),
      value: values[i].store,
      posted: lines[i].store,
      discountAccount,
    }));
  }
}
