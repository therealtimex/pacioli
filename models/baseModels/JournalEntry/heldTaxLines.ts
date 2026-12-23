/**
 * Issue 229: a journal entry that settles an invoice whose tax is held
 * until payment (a tax template row with a payment account) moves that tax,
 * as a Payment does. It gets generated lines, two per payment account and
 * tax account: a sales invoice's held tax moves Dr the tax account, Cr the
 * payment account; a purchase invoice's the other way. Each names its
 * invoice (`heldTaxOf`, `heldTaxOfType`) and the tax account
 * (`heldTaxFrom`).
 *
 * The amounts are models/baseModels/Invoice/heldTax.ts's: the invoice's
 * posted tax (company currency, at the invoice's rate), this entry's part
 * counted over all its settlements. A foreign-currency invoice's part is
 * counted in its currency, from the entry's foreign amounts; the
 * settlement's own exchange difference stays on the generated 515/635 line
 * (foreignCurrency.ts), and the tax has none.
 *
 * Rebuilt in the entry's formulas, like the exchange line, so the approval
 * signs them; not once the entry is stored as submitted.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { Invoice } from '../Invoice/Invoice';
import { heldTaxMovesOf, heldTaxParts } from '../Invoice/heldTax';
import type { ForeignCurrencyEntry } from './foreignCurrency';

type Line = Doc & {
  account?: string;
  referenceType?: string;
  referenceName?: string;
  heldTaxOf?: string;
  isExchangeDifference?: boolean;
};

const SETTLED = [
  ModelNameEnum.SalesInvoice as string,
  ModelNameEnum.PurchaseInvoice as string,
];

/** What `lines` settle of each invoice, in the invoice's currency. */
async function settledByEntry(
  entry: ForeignCurrencyEntry,
  lines: Line[]
): Promise<Map<string, { invoice: Invoice; settled: Money }>> {
  const fyo = entry.fyo;
  const settled = new Map<string, { invoice: Invoice; settled: Money }>();
  for (const line of lines) {
    const schemaName = line.referenceType;
    const name = line.referenceName;
    if (!schemaName || !name || !SETTLED.includes(schemaName)) {
      continue;
    }
    const key = `${schemaName}:${name}`;
    let found = settled.get(key);
    if (!found) {
      if (!(await fyo.db.exists(schemaName, name))) {
        continue;
      }
      const invoice = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      if (!invoice.submitted || invoice.cancelled) {
        continue;
      }
      found = { invoice, settled: fyo.pesa(0) };
      settled.set(key, found);
    }

    const sales = schemaName === ModelNameEnum.SalesInvoice;
    const n = (v: unknown) => fyo.pesa(Number(v ?? 0) || 0);
    const credit = found.invoice.isMultiCurrency
      ? n(line.foreignCredit).sub(n(line.foreignDebit))
      : (line.credit as Money).sub(line.debit as Money);
    // Issue 317: a note's line is on the other side; its held tax has its own
    // sign (heldTaxMovesOf), so what is settled counts up here too.
    const lowers = sales === !found.invoice.returnAgainst;
    found.settled = found.settled.add(lowers ? credit : credit.neg());
  }
  return settled;
}

/** Rebuilds the entry's generated held-tax lines. */
export async function applyHeldTaxLines(
  entry: ForeignCurrencyEntry
): Promise<void> {
  const fyo = entry.fyo;
  const all = (entry.accounts ?? []) as Line[];
  const lines = all.filter((l) => !l.heldTaxOf);
  const settled = await settledByEntry(
    entry,
    lines.filter((l) => !l.isExchangeDifference)
  );

  const generated: DocValueMap[] = [];
  for (const { invoice, settled: amount } of settled.values()) {
    if (!amount.isPositive()) {
      continue;
    }
    const moves = await heldTaxMovesOf(fyo, invoice);
    const parts = await heldTaxParts(fyo, invoice, moves, amount, {
      schemaName: entry.schemaName,
      name: entry.name,
    });
    const sales = invoice.schemaName === ModelNameEnum.SalesInvoice;
    for (const part of parts) {
      // A sales invoice's held tax is a credit on its account: moving it
      // debits that account and credits the payment account.
      const forward = part.amount.isPositive() === sales;
      const magnitude = part.amount.abs();
      const zero = fyo.pesa(0);
      const of = {
        heldTaxOfType: invoice.schemaName,
        heldTaxOf: invoice.name,
        heldTaxFrom: part.account,
      };
      generated.push(
        {
          account: part.account,
          debit: forward ? magnitude : zero,
          credit: forward ? zero : magnitude,
          ...of,
        },
        {
          account: part.payment_account,
          debit: forward ? zero : magnitude,
          credit: forward ? magnitude : zero,
          ...of,
        }
      );
    }
  }

  const existing = all.filter((l) => l.heldTaxOf);
  if (existing.length === generated.length) {
    // The same rows, values set again (as the exchange line keeps its row).
    existing.forEach((row, i) => Object.assign(row, generated[i]));
    return;
  }

  entry.accounts = lines;
  for (const values of generated) {
    entry.push('accounts', values);
  }
  entry._setChildDocsIdx();
}
