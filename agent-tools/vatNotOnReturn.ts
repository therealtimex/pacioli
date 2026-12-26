/**
 * Pacioli (issue 381, task wo1): a journal entry draft that books a purchase
 * with VAT, owed to a supplier or paid at once. The VAT return and the list of
 * purchase invoices read bills only, so that VAT is on neither: the return can
 * only say that the ledger differs. The way is the bill.
 *
 * Told on the draft's answer, beside vatNotDeducted.ts's note (VAT in a
 * company that can't deduct it, which this one leaves to it). Nothing is
 * refused, and what the draft posts is as before.
 *
 * Not said of an opening entry, or of one linked to a purchase invoice, which
 * it corrects. VAT that the entry also credits to 3331 (customs, a foreign
 * contractor's) comes from no supplier's invoice and is taken off. That
 * against 33312, for customs, is right, and the return leaves it out all the
 * same (issue 403): said by the same reading as the return's (importVat.ts).
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { journalLinksOf } from 'models/baseModels/JournalEntry/journalLinks';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, ZERO } from './decimal';
import { importVatAccounts, importVatLines } from './vat/importVat';
import { dateToISO, moneyToString } from './money';
import { noDeductionOn, templateOf } from './vatNotDeducted';

export interface VatNotOnReturnNote {
  /**
   * Owed to a supplier, paid at once, VAT with no purchase beside it, or VAT
   * on imports, booked as it should be (issue 403).
   */
  kind: 'owed' | 'paid' | 'vatOnly' | 'import';
  /** The VAT it leaves on 133, in the company's currency. */
  amount: string;
  /** The suppliers it names. */
  suppliers: string[];
  /** The recurring template it was drafted from: it needs the change too. */
  template: string | null;
  /** The agent's words. */
  message: string;
}

const NOT_THERE =
  'The VAT return and the list of purchase invoices read bills only, so this VAT will be on neither; the return will only say that the ledger differs.';

const WORDS: Record<
  VatNotOnReturnNote['kind'],
  (n: { amount: string; suppliers: string[] }) => string[]
> = {
  owed: ({ amount, suppliers }) => [
    `This entry books ${amount} of VAT on a purchase from ${
      suppliers.join(', ') || 'a supplier'
    }.`,
    NOT_THERE,
    "Ask the Human whether there is a VAT invoice. If there is, and they agree, don't post this entry: discard_draft it and draft the bill, with create_draft_purchase_invoice and the invoice's series and number, or import_purchase_invoices. For a fixed asset, such as a car or a machine, see JOURNAL_RECIPES.md, 5a.",
  ],
  paid: ({ amount }) => [
    `This entry books ${amount} of VAT on a purchase that was paid at once.`,
    NOT_THERE,
    "Ask the Human whether there is a VAT invoice. If there is, and they agree, don't post this entry: discard_draft it, draft the bill with the seller and the invoice's series and number, and then its payment. A bank usually gives one VAT invoice for a whole month's fees: that is one bill, and each fee is a payment to the bank.",
  ],
  vatOnly: ({ amount }) => [
    `This entry has only VAT, ${amount}, and no purchase.`,
    NOT_THERE,
    "Ask the Human where it comes from. If they say it was paid at customs, book it through 33312. It won't be on the VAT return then either: the accountant adds it to the form by hand. Otherwise the Human asks the accountant.",
  ],
  import: ({ amount }) => [
    `This entry books ${amount} of VAT on imports against 33312: that is right for VAT paid at customs.`,
    "Pacioli's VAT return leaves it out. Tell the Human that the accountant adds it by hand to [24] and [24a], and what of it can be deducted to [25], in the month in which customs is paid, and the value on the customs declaration to [23] and [23a].",
  ],
};

const messageOf = (n: Omit<VatNotOnReturnNote, 'message'>): string =>
  [
    ...WORDS[n.kind](n),
    // As vatNotDeducted.ts: a draft in a request can't be discarded.
    ...(n.kind === 'vatOnly' || n.kind === 'import'
      ? []
      : [
          'If a request holds this draft (DRAFT_IN_APPROVAL), the approver rejects it first.',
          'If there is no VAT invoice, or this entry corrects something, the Human asks the accountant.',
        ]),
    ...(n.template
      ? [
          `It comes from the recurring template "${n.template}": change that too, or the next draft is the same.`,
        ]
      : []),
  ].join(' ');

/** The draft's lines, as importVat.ts reads a posted entry's. */
async function linesOf(fyo: Fyo, rows: Doc[]) {
  const imports = await importVatAccounts(fyo);
  const lines = [];
  for (const row of rows) {
    const account = String(row.account ?? '');
    const onImports = imports.has(account);
    lines.push({
      onImports,
      onInput: !onImports && (await accountSideOf(fyo, account)) === 'purchase',
      debit: parseUnits(moneyToString(row.debit as Money)) ?? ZERO,
      credit: parseUnits(moneyToString(row.credit as Money)) ?? ZERO,
    });
  }
  return lines;
}

/** What pays a purchase at once: money, an employee's advance, others. */
const PAID_TYPES: unknown[] = [AccountTypeEnum.Cash, AccountTypeEnum.Bank];
const PAID_CODES = ['111', '112', '113', '141', '338'];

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
  let isPaid = false;
  let hasPurchase = false;
  const suppliers = new Set<string>();
  for (const row of rows) {
    const { accountNumber, accountType } =
      accounts.get(String(row.account)) ?? {};
    const is = (...codes: string[]) =>
      codes.some((c) => String(accountNumber ?? '').startsWith(c));
    const credit = ((row.credit as Money) ?? fyo.pesa(0)).sub(
      (row.debit as Money) ?? 0
    );
    if (is('133')) amount = amount.sub(credit);
    else if (credit.isNegative()) hasPurchase = true;
    else if (!credit.isPositive()) continue;
    else if (is('3331')) amount = amount.sub(credit);
    else if (accountType === AccountTypeEnum.Payable) {
      isOwed = true;
      if (row.party) suppliers.add(String(row.party));
    } else if (PAID_TYPES.includes(accountType) || is(...PAID_CODES))
      isPaid = true;
  }
  const said = (isOwed || isPaid) && amount.isPositive();
  const booked = said ? ZERO : importVatLines(await linesOf(fyo, rows)).booked;
  if (!said && booked <= ZERO) return null;
  if (await noDeductionOn(fyo, date)) return null;
  const template = await templateOf(doc);
  if (!said) {
    const note = {
      kind: 'import' as const,
      amount: moneyToString(fyo.pesa(formatUnits(booked))),
      suppliers: [],
      template: null,
    };
    return { ...note, message: messageOf(note) };
  }
  const note = {
    kind: !hasPurchase
      ? ('vatOnly' as const)
      : isOwed
      ? ('owed' as const)
      : ('paid' as const),
    amount: moneyToString(amount),
    suppliers: [...suppliers],
    template,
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
