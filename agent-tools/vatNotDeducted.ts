/**
 * Pacioli (issue 287, task wo1): a journal entry draft that puts VAT on
 * account 133 as VAT to deduct, in a company that can't deduct it on the
 * entry's date: a micro-enterprise paying VAT as a percentage of revenue (tax
 * groups 1 and 2), a household business, a landlord. That VAT belongs in the
 * cost.
 *
 * A purchase invoice needs no such note: its VAT is posted to its lines
 * (models/baseModels/Invoice/vatInCost.ts, and vatInCost.ts here for what is
 * said of it). An entry posts the rows it is given, so it is only told.
 *
 * It is display only, as vatCut.ts's note is: on a draft's answer, the
 * draft's page, the approval and the batch. Nothing is hashed or signed by
 * it, nothing is refused, and what the draft posts is as before.
 *
 * A company whose VAT method isn't known gets no note: a micro-enterprise
 * with no group set on the day, and companies of other types.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { householdTaxStatusOn } from './household';
import { microTaxGroupOn } from './micro';
import { dateToISO, moneyToString } from './money';

/** Who can't deduct input VAT, and what follows from it. */
export interface NoDeduction {
  who: 'micro' | 'household' | 'landlord';
  /** The micro-enterprise's tax group on the day (1 or 2), else null. */
  group: number | null;
  /** The income tax is on profit, so a cost left out makes it too high. */
  incomeTax: boolean;
}

export interface VatNotDeductedNote extends NoDeduction {
  /** The entry's date: the day whose rule applies. */
  date: string;
  /** What the draft puts on 133, in the company's currency. */
  amount: string;
  /** The recurring template it was drafted from: it needs the change too. */
  template: string | null;
  /** The agent's words. */
  message: string;
}

/** Who can't deduct on the day; null when they can, or it isn't known. */
export async function noDeductionOn(
  fyo: Fyo,
  day: string
): Promise<NoDeduction | null> {
  const type = await organizationTypeOn(fyo, day);
  if (type === 'micro') {
    const row = (await microTaxGroupOn(fyo, day)).inForce;
    if (!row || row.vat === 'deduction') return null;
    return {
      who: 'micro',
      group: row.group,
      incomeTax: row.cit === 'taxableIncome',
    };
  }
  if (type === 'household') {
    const status = (await householdTaxStatusOn(fyo, day)).inForce?.status;
    return {
      who: 'household',
      group: null,
      incomeTax: status === 'taxableIncome',
    };
  }
  if (type === 'landlord')
    return { who: 'landlord', group: null, incomeTax: false };
  return null;
}

/** The accounts under 133 among these. */
async function deductibleAmong(fyo: Fyo, accounts: unknown[]) {
  const names = [...new Set(accounts.filter(Boolean).map(String))];
  if (!names.length) return new Set<string>();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
    filters: { name: ['in', names] },
  })) as { name: string; accountNumber?: string | null }[];
  return new Set(
    rows
      .filter((r) => String(r.accountNumber ?? '').startsWith('133'))
      .map((r) => r.name)
  );
}

async function templateOf(doc: Doc): Promise<string | null> {
  const rows = (await doc.fyo.db.getAllRaw('RecurringRun', {
    fields: ['parent'],
    filters: { referenceType: doc.schemaName, document: doc.name ?? '' },
  })) as { parent: string }[];
  return rows[0]?.parent ?? null;
}

const WHO: Record<NoDeduction['who'], (group: number | null) => string> = {
  micro: (group) =>
    `This company pays VAT as a percentage of revenue (tax group ${String(
      group
    )})`,
  household: () => 'This is a household business',
  landlord: () => 'This is a landlord',
};

/** "This is a household business, so it can't deduct the VAT on purchases." */
export const whyNoDeduction = (n: NoDeduction): string =>
  `${WHO[n.who](n.group)}, so it can't deduct the VAT on purchases.`;

function messageOf(n: Omit<VatNotDeductedNote, 'message'>): string {
  return [
    `${whyNoDeduction(n)} This draft puts ${
      n.amount
    } on account 133 as if it could; that VAT belongs in the cost.`,
    'discard_draft it and draft it again with the VAT on the line of the cost or the asset it belongs to, and nothing on 133. Never on a stock account by a journal entry: the stock would no longer tie.',
    // A discard is refused while a request could still post the draft
    // (lapse.ts), and this note refuses no submit, so an approved request
    // never lapses by itself.
    "If a request holds this draft (DRAFT_IN_APPROVAL), don't submit it. A waiting request: the approver rejects it first. An approved one: nothing can change or discard it, so tell the owner. With their go-ahead, let it post, then request approval to cancel it, and draft it again. Never post a second entry while the first can still post. If its month is closed by then, or it is for goods in stock, the owner asks the accountant first.",
    ...(n.template
      ? [
          `It comes from the recurring template "${n.template}": change that too, or the next draft is the same.`,
        ]
      : []),
  ].join(' ');
}

/** The note on a draft; null when there is nothing to say. */
export async function vatNotDeductedNote(
  doc: Doc
): Promise<VatNotDeductedNote | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return null;
  if (doc.submitted || doc.cancelled || !isVietnamCompany(fyo)) return null;
  if (doc.entryType === 'Opening Entry') return null;
  const date = dateToISO(doc.date);
  if (!date) return null;
  const who = await noDeductionOn(fyo, date);
  if (!who) return null;

  let amount = fyo.pesa(0);
  const rows = (doc.accounts ?? []) as Doc[];
  const ours = await deductibleAmong(
    fyo,
    rows.map((r) => r.account)
  );
  for (const r of rows)
    if (ours.has(String(r.account)))
      amount = amount
        .add((r.debit as Money) ?? 0)
        .sub((r.credit as Money) ?? 0);
  if (amount.isZero() || amount.isNegative()) return null;
  const note = {
    ...who,
    date,
    amount: moneyToString(amount),
    template: await templateOf(doc),
  };
  return { ...note, message: messageOf(note) };
}

/** `{ vatNotDeducted }` for an answer, only when there is something to say. */
export async function vatNotDeductedField(
  doc: Doc
): Promise<{ vatNotDeducted?: VatNotDeductedNote }> {
  const note = await vatNotDeductedNote(doc);
  return note ? { vatNotDeducted: note } : {};
}
