/**
 * Pacioli (issue 287, task wo1): a draft that puts VAT on account 133 as VAT
 * to deduct, in a company that can't deduct it on the draft's date: a
 * micro-enterprise paying VAT as a percentage of revenue (tax groups 1 and
 * 2), a household business, a landlord. That VAT belongs in the cost.
 *
 * It is display only, as vatCut.ts's note is: on a draft's answer, the
 * draft's page, the approval and the batch. Nothing is hashed or signed by
 * it, nothing is refused, and what the draft posts is as before.
 *
 * `way` is the way out that works for this draft. Each is run to the end in
 * testVatNotDeducted287.spec.ts:
 *
 * - `change`: the draft is changed to the price including VAT, with no tax;
 * - `again`: no draft can drop a VAT stated from the supplier's invoice, and
 *   a draft made from a receipt stays tied to it, so it is discarded and
 *   made again;
 * - `claim`: an employee's expense claim made it: the bill is discarded and
 *   the claim filed again for the whole amount;
 * - `asset`: its line posts to a fixed asset, which no item of a drafted
 *   bill can: a journal entry takes its place;
 * - `posting`: the same for any other account that isn't an expense, such as
 *   242;
 * - `entry`: a journal entry: the VAT goes on the cost's own account.
 *
 * `receipts` are posted receipts of its goods at another price than the one
 * including VAT. Changing the bill alone would leave the difference on 3389,
 * with the stock still tying, so they are cancelled and made again first.
 *
 * A company whose VAT method isn't known gets no note: a micro-enterprise
 * with no group set on the day, and companies of other types.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import { receiptRatesOf } from 'models/inventory/valuation';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { CLAIM_SOURCE } from './claims/claims';
import { householdTaxStatusOn } from './household';
import { AGENT_IMPORT_RECORD } from './imports/records';
import { microTaxGroupOn } from './micro';
import { dateToISO, moneyToString } from './money';

export type VatNotDeductedWho = 'micro' | 'household' | 'landlord';
export type VatNotDeductedWay =
  | 'change'
  | 'again'
  | 'claim'
  | 'asset'
  | 'posting'
  | 'entry';

export interface VatNotDeductedNote {
  who: VatNotDeductedWho;
  /** The micro-enterprise's tax group on the day (1 or 2), else null. */
  group: number | null;
  /**
   * The day whose rule applies: when the VAT arose (VAT Law 48/2024,
   * Art. 14(1)(đ)). A bill's own invoice date, else its date.
   */
  date: string;
  /** What the draft puts on 133, in the company's currency. */
  amount: string;
  /** The income tax is on profit, so a cost left out makes it too high. */
  incomeTax: boolean;
  way: VatNotDeductedWay;
  /** It bills goods, and not all are in stock at the price including VAT. */
  goods: boolean;
  /** Their receipts posted at another price: made again first. */
  receipts: string[];
  /** Several unbilled receipts fit a line, and not all of them brought it. */
  receiptsToCheck: boolean;
  /** The recurring template it was drafted from: it needs the change too. */
  template: string | null;
  /** The agent's words. */
  message: string;
}

/** Who can't deduct on the day; null when they can, or it isn't known. */
async function whoOn(
  fyo: Fyo,
  day: string
): Promise<Pick<VatNotDeductedNote, 'who' | 'group' | 'incomeTax'> | null> {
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

interface BillLine {
  item: string;
  batch: string;
  orderItem: string;
  quantity: number;
  /** Company currency: before tax, and with the VAT it puts on 133. */
  net: Money;
  gross: Money;
}

/** What a bill puts on 133, and its lines on goods received (3389). */
async function readBill(
  doc: Invoice
): Promise<{ amount: Money; goods: BillLine[] } | null> {
  const { fyo } = doc;
  const taxes = doc.taxes ?? [];
  const ours = await deductibleAmong(
    fyo,
    taxes.map((r) => r.account)
  );
  if (!ours.size) return null;
  const fx = doc.isMultiCurrency ? foreignBaseAmounts(doc) : null;
  const zero = fyo.pesa(0);
  let amount = zero;
  for (const [i, row] of taxes.entries())
    if (ours.has(String(row.account)))
      amount = amount.add(fx?.taxes[i] ?? (row.amount as Money));
  if (amount.isZero() || amount.isNegative()) return null;

  const received = receivedNotBilledAccount(fyo);
  await doc.loadTaxBase();
  const posted = doc.getPostedLineAmounts();
  const goods: BillLine[] = [];
  for (const [i, line] of (doc.items ?? []).entries()) {
    if (!received || line.account !== received) continue;
    const net = fx?.lines[i] ?? posted.lines[i];
    const details = line.tax
      ? ((await fyo.db.getAllRaw('TaxDetail', {
          fields: ['account', 'rate'],
          filters: { parent: line.tax },
        })) as { account: string; rate: unknown }[])
      : [];
    const rate = details
      .filter((d) => ours.has(d.account))
      .reduce((a, d) => a + Number(d.rate ?? 0), 0);
    goods.push({
      item: String(line.item ?? ''),
      batch: String(line.batch ?? ''),
      orderItem: String((line as unknown as Doc).orderItem ?? ''),
      quantity: Number(line.quantity ?? 0),
      net,
      gross: net.add(net.percent(rate)),
    });
  }
  return { amount, goods };
}

const LIVE = { submitted: true, cancelled: false };

/**
 * Posted receipts of the units this bill bills, by its own link or its
 * order's. An order's bill names no receipt, so its units are taken in the
 * order they came, after those its posted bills cover.
 */
async function linkedReceipts(doc: Invoice, goods: BillLine[]) {
  const { fyo } = doc;
  const own = doc.backReference
    ? await liveReceipts(fyo, { name: String(doc.backReference) })
    : [];
  if (own.length) return own.map((r) => r.name);
  const names = new Set<string>();
  const billing = new Map<string, number>();
  for (const g of goods)
    if (g.orderItem)
      billing.set(
        g.orderItem,
        (billing.get(g.orderItem) ?? 0) + Math.abs(g.quantity)
      );
  for (const [orderItem, quantity] of billing) {
    const rowsOf = async (schemaName: string) =>
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'quantity'],
        filters: { orderItem },
      })) as { parent: string; quantity: unknown }[];
    const received = await rowsOf('PurchaseReceiptItem');
    const receipts = await liveReceipts(fyo, {
      name: ['in', received.map((r) => r.parent)],
    });
    const billed = await rowsOf('PurchaseInvoiceItem');
    const posted = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
          fields: ['name', 'returnAgainst'],
          filters: { name: ['in', billed.map((r) => r.parent)], ...LIVE },
        } as never)) as { name: string; returnAgainst?: string | null }[]
      )
        .filter((i) => !i.returnAgainst)
        .map((i) => i.name)
    );
    const from = billed
      .filter((r) => posted.has(r.parent))
      .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
    let at = 0;
    for (const { name } of receipts) {
      const units = received
        .filter((r) => r.parent === name)
        .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
      if (at + units > from && at < from + quantity) names.add(name);
      at += units;
    }
  }
  return [...names];
}

/** Live receipts that aren't returns, in the order the goods came. */
async function liveReceipts(fyo: Fyo, filters: Record<string, unknown>) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'created', 'returnAgainst', 'backReference'],
    filters: { ...filters, ...LIVE } as never,
  })) as {
    name: string;
    date: string;
    created: string;
    returnAgainst?: string | null;
    backReference?: string | null;
  }[];
  const when = (r: { date: string; created: string }) =>
    `${dateToISO(r.date) ?? ''} ${String(r.created)}`;
  return rows
    .filter((r) => !r.returnAgainst)
    .sort((a, b) => when(a).localeCompare(when(b)));
}

/** The same amount but for a unit price's own rounding. */
const same = (a: Money, b: Money) => a.sub(b).abs().float < 1;

/**
 * The posted receipts that a bill changed to the price including VAT would
 * leave with something open on 3389. Tied to the bill, whatever their price
 * is; not tied, only when the supplier's receipt of the same goods has no
 * bill and is at the bill's price before VAT.
 */
async function receiptsLeftOpen(
  doc: Invoice,
  goods: BillLine[],
  linked: string[]
) {
  const { fyo } = doc;
  const none = { receipts: [] as string[], receiptsToCheck: false };
  if (!goods.length) return none;
  const priced = async (name: string, by: 'gross' | 'net', all: boolean) => {
    const rates = await receiptRatesOf(fyo, name);
    return goods.map((g) => {
      const at = rates.get(`${g.item}\u0000${g.batch}`);
      if (!at || (all && at.received !== g.quantity)) return null;
      return same(at.rate.mul(String(g.quantity)), g[by]);
    });
  };
  if (linked.length) {
    const apart: string[] = [];
    for (const name of linked)
      if ((await priced(name, 'gross', false)).includes(false))
        apart.push(name);
    return { receipts: apart.sort(), receiptsToCheck: false };
  }
  const own = (await liveReceipts(fyo, { party: doc.party ?? '' })).filter(
    (r) => !r.backReference
  );
  const out: string[] = [];
  const fits = goods.map(() => 0);
  for (const { name } of own) {
    const billed = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name'],
      filters: { backReference: name, cancelled: false },
    })) as unknown[];
    if (billed.length) continue;
    const at = await priced(name, 'net', true);
    if (at.includes(true)) out.push(name);
    at.forEach((hit, i) => (fits[i] += hit ? 1 : 0));
  }
  return { receipts: out.sort(), receiptsToCheck: fits.some((n) => n > 1) };
}

async function fromClaim(doc: Doc): Promise<boolean> {
  const rows = (await doc.fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['name'],
    filters: {
      source: CLAIM_SOURCE.invoice,
      referenceType: doc.schemaName,
      referenceName: doc.name ?? '',
    },
  })) as unknown[];
  return rows.length > 0;
}

/** A line's account that no item of a drafted bill posts to, if any. */
async function notAnExpense(doc: Invoice): Promise<'asset' | 'posting' | null> {
  const received = receivedNotBilledAccount(doc.fyo);
  const accounts = (doc.items ?? [])
    .map((r) => String(r.account ?? ''))
    .filter((a) => a && a !== received);
  if (!accounts.length) return null;
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['accountNumber', 'rootType'],
    filters: { name: ['in', accounts] },
  })) as { accountNumber?: string | null; rootType?: string }[];
  if (rows.some((r) => /^(21[1237]|241)/.test(r.accountNumber ?? '')))
    return 'asset';
  return rows.some((r) => r.rootType !== 'Expense') ? 'posting' : null;
}

async function templateOf(doc: Doc): Promise<string | null> {
  const rows = (await doc.fyo.db.getAllRaw('RecurringRun', {
    fields: ['parent'],
    filters: { referenceType: doc.schemaName, document: doc.name ?? '' },
  })) as { parent: string }[];
  return rows[0]?.parent ?? null;
}

const WHO: Record<VatNotDeductedWho, (group: number | null) => string> = {
  micro: (group) =>
    `This company pays VAT as a percentage of revenue (tax group ${String(
      group
    )})`,
  household: () => 'This is a household business',
  landlord: () => 'This is a landlord',
};

/**
 * A discard is refused while a request could still post the draft
 * (lapse.ts), and this note refuses no submit, so an approved request never
 * lapses by itself.
 */
const HELD =
  "If a request holds this draft (DRAFT_IN_APPROVAL), don't submit it. A waiting request: the approver rejects it first. An approved one:";
const HELD_BILL = `${HELD} update_draft_invoice with the same content but another line description takes the approval out of date, and then discard_draft works.`;
const HELD_ENTRY = `${HELD} nothing can change or discard it, so tell the owner. With their go-ahead, let it post, then request approval to cancel it, and draft it again. Never post a second entry while the first can still post. If its month is closed by then, or it is for goods in stock, the owner asks the accountant first.`;

function messageOf(n: Omit<VatNotDeductedNote, 'message'>): string {
  const priced =
    'the price including VAT and no tax (tax: null; "VAT-KKKNT-IN", 0%, when the item has a tax of its own)';
  const received = n.receipts.join(', ');
  const brought = n.receiptsToCheck ? 'those receipts' : received;
  const remade = `${priced}, the same invoiceSeries, invoiceNumber and invoiceDate, and an item whose expense account is this one's`;
  const steps: Record<VatNotDeductedWay, string[]> = {
    change: [
      `Before request_approval, change this draft with update_draft_invoice: ${priced}. Keep each line's orderItem when it has one.`,
    ],
    again: n.receipts.length
      ? [
          ...(n.receiptsToCheck
            ? [
                `Several unbilled receipts fit these goods: ${received}. Ask the owner which ones brought them: only those are cancelled and made again below.`,
              ]
            : []),
          `Its goods are already in stock from ${brought} at another price than the one including VAT, and changing only the bill would leave the difference on 3389. Tell the owner. With their go-ahead, in this order: discard_draft this bill; cancel ${brought} and receive the goods again at the price including VAT; make the bill again with ${remade}.`,
          'If some of the goods are already sold, or a period is closed or a return filed, the owner asks the accountant first; the shipments since are cancelled before the receipt and made again after it, on their own dates.',
          HELD_BILL,
        ]
      : [
          `Its VAT is stated from the supplier's invoice, which update_draft_invoice can't drop: discard_draft it, then create_draft_purchase_invoice with ${remade}. A supplier the import created may need payableAccount. The same list, imported again, then names it under conflicts: that is expected.`,
          HELD_BILL,
        ],
    claim: [
      "An expense claim made it. Tell the owner. With their go-ahead, discard the claim's drafts, then file the claim again under the same reference with this receipt's amount including VAT and no vatInvoice.",
      HELD_BILL,
    ],
    asset: [
      "It buys a fixed asset, and an item of a drafted bill can't post there: discard_draft it, then create_draft_journal_entry with the asset debited and the supplier credited at the price including VAT. The asset's cost in the register includes the VAT too.",
      HELD_BILL,
    ],
    posting: [
      "Its line posts to an account that isn't an expense, and an item of a drafted bill can't post there: discard_draft it, then create_draft_journal_entry with that account debited and the supplier credited at the price including VAT. For goods in stock, the owner asks the accountant first.",
      HELD_BILL,
    ],
    entry: [
      'discard_draft it and draft it again with the VAT on the line of the cost or the asset it belongs to, and nothing on 133. Never on a stock account by a journal entry: the stock would no longer tie.',
      HELD_ENTRY,
    ],
  };
  return [
    `${WHO[n.who](
      n.group
    )}, so it can't deduct the VAT on purchases. This draft puts ${
      n.amount
    } on account 133 as if it could; that VAT belongs in the cost.`,
    ...steps[n.way],
    ...(n.goods && !n.receipts.length
      ? ['The receipt for these goods needs the price including VAT too.']
      : []),
    ...(n.template
      ? [
          `It comes from the recurring template "${n.template}": change that too, or the next draft is the same.`,
        ]
      : []),
  ].join(' ');
}

/** The way out of a bill whose goods aren't in stock at another price. */
async function billWay(doc: Invoice): Promise<VatNotDeductedWay> {
  if (await fromClaim(doc)) return 'claim';
  const other = await notAnExpense(doc);
  if (other) return other;
  const stated = (doc.taxes ?? []).some(
    (r) => (r as { statedAmount?: Money }).statedAmount?.isZero() === false
  );
  return stated ? 'again' : 'change';
}

/** The note on a draft; null when there is nothing to say. */
export async function vatNotDeductedNote(
  doc: Doc
): Promise<VatNotDeductedNote | null> {
  const { fyo } = doc;
  const bill = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  if (!bill && doc.schemaName !== ModelNameEnum.JournalEntry) return null;
  if (doc.submitted || doc.cancelled || !isVietnamCompany(fyo)) return null;
  if (bill ? doc.isReturn : doc.entryType === 'Opening Entry') return null;
  const date = dateToISO((bill && doc.invoiceDate) || doc.date);
  if (!date) return null;

  const who = await whoOn(fyo, date);
  if (!who) return null;

  let amount = fyo.pesa(0);
  let goods: BillLine[] = [];
  if (bill) {
    const read = await readBill(doc as Invoice);
    if (!read) return null;
    ({ amount, goods } = read);
  } else {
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
  }
  const linked = bill ? await linkedReceipts(doc as Invoice, goods) : [];
  const { receipts, receiptsToCheck } = await receiptsLeftOpen(
    doc as Invoice,
    goods,
    linked
  );
  const way = !bill
    ? 'entry'
    : receipts.length
    ? 'again'
    : await billWay(doc as Invoice);
  const note = {
    ...who,
    date,
    amount: moneyToString(amount),
    way,
    goods: receipts.length > 0 || (goods.length > 0 && !linked.length),
    receipts,
    receiptsToCheck,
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
