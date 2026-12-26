/**
 * Pacioli (issue 381, task wo1): a journal entry draft that books a purchase
 * with VAT against a supplier. The VAT return and the list of purchase
 * invoices read bills only, so that VAT is on neither: the return can only say
 * that the ledger differs. The way is the bill.
 *
 * Told on the draft's answer, beside vatNotDeducted.ts's note (VAT in a
 * company that can't deduct it, which this one leaves to it). Nothing is
 * refused, and what the draft posts is as before.
 *
 * Not said of:
 * - an opening entry;
 * - an entry that also credits 3331 (customs VAT, a foreign contractor's):
 *   that VAT comes from no supplier's invoice;
 * - an entry linked to a purchase invoice: it corrects one.
 */
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { journalLinksOf } from 'models/baseModels/JournalEntry/journalLinks';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString } from './money';
import { noDeductionOn, templateOf } from './vatNotDeducted';

export interface VatNotOnReturnNote {
  /** What the draft puts on 133, in the company's currency. */
  amount: string;
  /** The suppliers it names; empty when its line on 331 names none. */
  suppliers: string[];
  /** The recurring template it was drafted from: it needs the change too. */
  template: string | null;
  /** The agent's words. */
  message: string;
}

const messageOf = (n: Omit<VatNotOnReturnNote, 'message'>): string =>
  [
    `This entry books ${n.amount} of VAT on a purchase from ${
      n.suppliers.join(', ') || 'a supplier'
    }. The VAT return and the list of purchase invoices read bills only, so this VAT will be on neither; the return will only say that the ledger differs.`,
    "If the supplier gave a VAT invoice, don't post this entry: discard_draft it and draft the bill, with create_draft_purchase_invoice and the invoice's series and number, or import_purchase_invoices. For a fixed asset, such as a car or a machine, see JOURNAL_RECIPES.md, 5a.",
    // As vatNotDeducted.ts: a draft in a request can't be discarded.
    'If a request holds this draft (DRAFT_IN_APPROVAL), the approver rejects it first.',
    'If there is no VAT invoice, or this entry corrects something, ask the Human, who asks the accountant.',
    ...(n.template
      ? [
          `It comes from the recurring template "${n.template}": change that too, or the next draft is the same.`,
        ]
      : []),
  ].join(' ');

/** The note on a draft; null when there is nothing to say. */
export async function vatNotOnReturnNote(
  doc: Doc
): Promise<VatNotOnReturnNote | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return null;
  if (doc.submitted || doc.cancelled || !isVietnamCompany(fyo)) return null;
  if (doc.entryType === 'Opening Entry') return null;
  if (journalLinksOf(doc).some((l) => l.linkedType === 'PurchaseInvoice'))
    return null;
  const date = dateToISO(doc.date);
  const rows = (doc.accounts ?? []) as Doc[];
  if (!date || !rows.length) return null;

  const accounts = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber', 'accountType'],
        filters: {
          name: ['in', [...new Set(rows.map((r) => String(r.account ?? '')))]],
        },
      })) as {
        name: string;
        accountNumber?: string | null;
        accountType?: string | null;
      }[]
    ).map((a) => [a.name, a])
  );
  let amount = fyo.pesa(0);
  let isOwed = false;
  const suppliers = new Set<string>();
  for (const row of rows) {
    const account = accounts.get(String(row.account));
    const number = String(account?.accountNumber ?? '');
    const credit = ((row.credit as Money) ?? fyo.pesa(0)).sub(
      (row.debit as Money) ?? 0
    );
    if (number.startsWith('133')) amount = amount.sub(credit);
    if (!credit.isPositive()) continue;
    if (number.startsWith('3331')) return null;
    if (account?.accountType !== AccountTypeEnum.Payable) continue;
    isOwed = true;
    if (row.party) suppliers.add(String(row.party));
  }
  if (!isOwed || !amount.isPositive()) return null;
  if (await noDeductionOn(fyo, date)) return null;
  const note = {
    amount: moneyToString(amount),
    suppliers: [...suppliers],
    template: await templateOf(doc),
  };
  return { ...note, message: messageOf(note) };
}

/** `{ vatNotOnReturn }` for an answer, only when there is something to say. */
export async function vatNotOnReturnField(
  doc: Doc
): Promise<{ vatNotOnReturn?: VatNotOnReturnNote }> {
  const note = await vatNotOnReturnNote(doc);
  return note ? { vatNotOnReturn: note } : {};
}
