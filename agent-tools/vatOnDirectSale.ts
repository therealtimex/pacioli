/**
 * Pacioli (issue 321, task dm1): a sales invoice draft with VAT on 3331, for
 * a sale on a day the company pays VAT as a percentage of revenue: on the
 * direct method, a micro-enterprise in tax groups 1 and 2, a household
 * business or a landlord. VAT isn't added to its prices, so the draft books
 * VAT that isn't owed that way.
 *
 * - **The day** is when the goods left (the posted shipment, else the
 *   delivery day stated on the line), and the invoice's date when neither is
 *   known. Goods delivered before the change of method keep their VAT, so in
 *   the year after one the note asks for the day (`since`).
 * - **Delivered on revenue, invoiced after the change to deduction,** or
 *   around a change to or from a household business: the accountant says
 *   which VAT it has (`ask`), and the note has no step that changes anything.
 * - **No note:** a credit note (it follows its sale), a line that books no
 *   VAT, a company whose method isn't known, a journal entry (the accountant
 *   books the direct method's own VAT there).
 *
 * It is display only, as vatNotDeducted.ts's note is: nothing is hashed or
 * signed by it, nothing is refused, and what the draft posts is as before.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { taxRowShares } from 'models/baseModels/Invoice/vatInCost';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  onRevenueSince,
  saleVatOn,
} from 'models/regionalModels/vn/deliveryDay';
import type {
  OnRevenueSince,
  SaleDay,
  SaleVat,
} from 'models/regionalModels/vn/deliveryDay';
import { saleLineDay } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString } from './money';
import { NoDeduction, noDeductionOn, templateOf } from './vatNotDeducted';

type Raw = Record<string, unknown>;

/** An item whose own tax puts VAT on its sales, and how to put it right. */
export interface ItemWithVat {
  item: string;
  /** Its default tax template. */
  tax: string;
  /**
   * Its item group, when that has a tax, also beside the item's own: taking
   * the item's off leaves the group's, and no tool changes a group.
   */
  group: string | null;
  /**
   * A service without stock. Goods keep their item: a new one has none of
   * their stock or cost.
   */
  isService: boolean;
  /** Its price now, before that tax; null when it has none. */
  rate: string | null;
  /** What the customer pays: its price with that tax, not rounded. */
  fullRate: string | null;
  /** Price lists for sales, and pricing rules, that hold an amount for it. */
  priceLists: string[];
  pricingRules: string[];
}

export interface VatOnDirectSaleNote {
  who: NoDeduction['who'];
  /** The micro-enterprise's tax group on the day (1 or 2), else null. */
  group: number | null;
  /** The day whose rule applies. */
  date: string;
  /** The VAT this draft books on 3331, in the company's currency. */
  amount: string;
  /** The customer has a VAT invoice for it already: its number. */
  issued: string | null;
  /** The till session it was sold in. */
  till: string | null;
  /** The recurring template it was drafted from: it needs the change too. */
  template: string | null;
  /** The invoice's own date. */
  invoiceDate: string;
  /** Only the accountant can say which VAT it has: change nothing. */
  ask: SaleVatAsk | null;
  /**
   * The change to VAT on revenue, in the year after it, when the day of
   * delivery isn't known: goods delivered before it keep their VAT.
   */
  since: OnRevenueSince | null;
  /** What the customer pays, in the invoice's currency: it should stay. */
  total: string;
  /**
   * Its lines with that VAT, from 1. `fullRate` is with the tax in it, and
   * not rounded: a rounded one times the quantity is another total.
   */
  lines: { line: number; item: string; tax: string; fullRate: string }[];
  items: ItemWithVat[];
  /** For the owner, in the agent's words. */
  message: string;
  /** What the agent does, in order. */
  steps: string[];
}

/** The accounts whose number starts with one of these. */
async function accountsUnder(
  fyo: Fyo,
  ...numbers: string[]
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber?: string | null }[];
  return new Set(
    rows
      .filter((r) =>
        numbers.some((n) => String(r.accountNumber ?? '').startsWith(n))
      )
      .map((r) => r.name)
  );
}

/** The accounts of output VAT owed. */
export const outputVatAccounts = (fyo: Fyo) => accountsUnder(fyo, '3331');

export interface VatOnSale {
  amount: Money;
  /** The first of the days that count, and its lines' indexes. */
  day: string;
  lines: number[];
  /** Only the accountant can say which VAT it has, by `day`. */
  ask: SaleVatAsk | null;
  /** No shipment and no stated day says when some of it was delivered. */
  dayUnknown: boolean;
}
export type SaleVatAsk = Extract<SaleVat, 'askMethod' | 'askTaxpayer'>;

/**
 * A sales invoice's VAT on 3331 that its day (deliveryDay.ts `saleVatOn`)
 * doesn't say is owed; null when there is none. A credit note isn't judged.
 */
export async function vatOnSale(
  doc: Doc,
  output?: Set<string>
): Promise<VatOnSale | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!isVietnamCompany(fyo) || (doc as Invoice).isReturn) return null;
  const date = dateToISO(doc.date);
  const taxes = (doc.taxes ?? []) as Doc[];
  if (!date || !taxes.length) return null;
  const ours = output ?? (await outputVatAccounts(fyo));
  const rows = new Set(
    taxes.flatMap((r, i) =>
      ours.has(String(r.account)) && !(r.amount as Money).isZero() ? [i] : []
    )
  );
  if (!rows.size) return null;

  const judged = new Map<string, SaleVat>();
  const lineDays = new Map<number, SaleDay & { vat: SaleVat }>();
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    const at = await saleLineDay(doc, row);
    if (!judged.has(at.day))
      judged.set(at.day, await saleVatOn(fyo, at.day, date));
    const vat = judged.get(at.day)!;
    if (vat !== 'owed') lineDays.set(i, { ...at, vat });
  }
  if (!lineDays.size) return null;
  const shares = (await taxRowShares(doc as Invoice, rows))?.shares;
  let amount = fyo.pesa(0);
  const lines: number[] = [];
  for (const [i, share] of shares ?? []) {
    if (!lineDays.has(i) || share.isZero()) continue;
    lines.push(i);
    amount = amount.add(share);
  }
  if (!amount.gt(0)) return null;
  lines.sort((a, b) => a - b);
  const found = lines.map((i) => lineDays.get(i)!);
  const ask =
    (['askTaxpayer', 'askMethod'] as const).find((a) =>
      found.some((l) => l.vat === a)
    ) ?? null;
  const [day] = found
    .filter((l) => !ask || l.vat === ask)
    .map((l) => l.day)
    .sort();
  const dayUnknown = found.some((l) => l.of === 'invoice');
  return { amount, day, lines, ask, dayUnknown };
}

/** What a template adds to a price, in percent, by template. */
async function ratesOf(fyo: Fyo, templates: string[]) {
  const out = new Map<string, number>();
  // An item for both sides may carry the purchase template of its rate.
  const ours = await accountsUnder(fyo, '3331', '133');
  for (const d of templates.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
        fields: ['parent', 'account', 'rate'],
        filters: { parent: ['in', templates] },
      })) as Raw[])
    : [])
    if (ours.has(String(d.account)))
      out.set(
        String(d.parent),
        (out.get(String(d.parent)) ?? 0) + Number(d.rate ?? 0)
      );
  return out;
}

/** The items of these whose own tax has a rate, by name. */
export async function itemsWithVat(
  fyo: Fyo,
  names: string[]
): Promise<ItemWithVat[]> {
  const wanted = [...new Set(names)];
  if (!wanted.length) return [];
  const items = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['name', 'tax', 'itemGroup', 'rate', 'trackItem', 'itemType'],
    filters: { name: ['in', wanted] },
  })) as Raw[];
  const groups = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.ItemGroup, {
        fields: ['name', 'tax'],
      })) as Raw[]
    ).map((g) => [String(g.name), (g.tax as string) || ''])
  );
  const taxOf = (i: Raw) =>
    (i.tax as string) || groups.get(String(i.itemGroup ?? '')) || '';
  const rates = await ratesOf(fyo, [...new Set(items.map(taxOf))]);
  const having = items.filter((i) => (rates.get(taxOf(i)) ?? 0) > 0);
  if (!having.length) return [];
  const { lists, rules } = await amountsFor(
    fyo,
    having.map((i) => String(i.name))
  );
  return having
    .map((i) => {
      const item = String(i.name);
      const tax = taxOf(i);
      const rate = fyo.pesa(String(i.rate ?? 0));
      return {
        item,
        tax,
        group: groups.get(String(i.itemGroup ?? ''))
          ? String(i.itemGroup)
          : null,
        isService: i.itemType === 'Service' && !Number(i.trackItem),
        rate: rate.gt(0) ? moneyToString(rate) : null,
        fullRate: rate.gt(0)
          ? moneyToString(withTax(rate, rates.get(tax)!))
          : null,
        priceLists: lists.get(item) ?? [],
        pricingRules: rules.get(item) ?? [],
      };
    })
    .sort((a, b) => a.item.localeCompare(b.item));
}

const withTax = (price: Money, percent: number) =>
  price.add(price.mul(percent).div(100));

/** The enabled price lists and rules that hold an amount before tax. */
async function amountsFor(fyo: Fyo, items: string[]) {
  const enabled = async (schemaName: string, fields: string[]) =>
    new Map(
      (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['name', ...fields],
          filters: { isEnabled: true },
        })) as Raw[]
      ).map((r) => [String(r.name), r])
    );
  const named = async (schemaName: string, keep: (r: Raw) => boolean) => {
    const parents = await enabled(
      schemaName,
      schemaName === ModelNameEnum.PriceList
        ? ['isSales']
        : ['discountType', 'priceDiscountType', 'minAmount', 'maxAmount']
    );
    const out = new Map<string, string[]>();
    for (const r of (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'item'],
      filters: { item: ['in', items] },
    })) as Raw[]) {
      const parent = parents.get(String(r.parent));
      if (!parent || !keep(parent)) continue;
      const at = out.get(String(r.item)) ?? [];
      if (!at.includes(String(r.parent))) at.push(String(r.parent));
      out.set(String(r.item), at.sort());
    }
    return out;
  };
  return {
    lists: await named(ModelNameEnum.PriceList, (l) => !!l.isSales),
    // A percentage stays right; a price, an amount off or a limit doesn't.
    rules: await named(
      ModelNameEnum.PricingRule,
      (r) =>
        Number(r.minAmount ?? 0) > 0 ||
        Number(r.maxAmount ?? 0) > 0 ||
        (r.discountType === 'Price Discount' &&
          ['rate', 'amount'].includes(String(r.priceDiscountType)))
    ),
  };
}

/** The first sentence, by who the company is (finance-architect). */
export const whyNoVat = (n: Pick<NoDeduction, 'who'>): string =>
  n.who === 'direct'
    ? "This company is on the direct VAT method, so VAT isn't added to its prices and a sale has no VAT line."
    : n.who === 'micro'
    ? "In this company's tax group, VAT is a percentage of revenue, so it isn't added to the price and a sale has no VAT line."
    : "The owner pays VAT as a percentage of revenue, so it isn't added to the price and a sale has no VAT line.";

const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(', ');

/** Its stock and cost stay on it, so nothing is changed before they are asked. */
const isStopped = (i: ItemWithVat) => !!i.group && !i.isService;

/** What to change so that this item's next sales have no VAT line. */
export function itemStep(i: ItemWithVat): string {
  if (isStopped(i))
    return `Item "${i.item}" sells with ${i.tax}, and its item group "${String(
      i.group
    )}" has a tax that no tool changes. Stop before changing the item or selling it, including at the till: with its own tax off, the group's can be added to a new price. The owner asks their accountant how to keep the correct stock and cost on the sale. Don't sell existing stock under a new item. Check that the sale shows the agreed total with no extra VAT before approving.`;
  const more = [
    ...(i.priceLists.length
      ? [
          `Price list ${quoted(i.priceLists)} has a price for it too: ${
            i.group
              ? 'give the new item one there, higher by the same tax'
              : 'raise that by the same tax'
          } (update_price_list).`,
        ]
      : []),
    ...(i.pricingRules.length
      ? [
          `Pricing rule ${quoted(
            i.pricingRules
          )} has a price, an amount off or a limit in money for it: ${
            i.group
              ? 'make one for the new item, with those higher by the same tax (create_pricing_rule)'
              : 'raise those by the same tax too (update_pricing_rule)'
          }. A percentage stays.`,
        ]
      : []),
  ];
  if (i.group)
    return [
      `Item "${i.item}" sells with ${i.tax}, and its item group "${i.group}" has a tax that no tool changes. Don't take the tax off this item or raise its price: the group's tax would come on top. Only for a new, separate sale of this service with no stock to track: a service item without a group and without a tax (create_item), at the full price agreed with the customer, with the same income account and unit and the total agreed after discounts. A sale made from an order, a shipment or a recurring document, or invoiced already, isn't changed that way: if unsure, stop and ask.`,
      ...more,
    ].join(' ');
  return [
    `update_item { name: "${i.item}", tax: null${
      i.fullRate ? `, rate: "${i.fullRate}"` : ''
    } }: it takes ${i.tax} off the item${
      i.fullRate
        ? ` and makes its price (${String(
            i.rate
          )} before tax) what the customer pays`
        : '; it has no price of its own'
    }.`,
    ...more,
  ].join(' ');
}

export const ASK_ITEM =
  "Ask the owner before you change an item: it changes the till's price and every new sale's. The price given is exact, so that the customer pays the same; the owner may want a round one.";

const ASK_ISSUED =
  "Ask the owner first: does the customer already have an invoice with VAT for this sale? If so, the accountant decides, and the draft isn't changed.";
const WHEN_ISSUED =
  'Change nothing on a draft with `issued`: the customer already has that invoice. The accountant decides how it is put right first; the VAT on it may have to be paid.';

const KEEP_DRAFT = 'call update_draft_invoice with the draft as it is';
const WHO_INVOICES =
  'ask the accountant who gives the invoice for this sale, and with which VAT';

/** Which VAT the sale has isn't ours to say (finance-architect). */
export const askAccountant = (
  ask: SaleVatAsk,
  sale: { day: string; date: string }
): string =>
  ask === 'askMethod'
    ? `It was delivered or completed on ${sale.day}, when the company paid VAT as a percentage of revenue, but is invoiced on ${sale.date}, after the company began to deduct VAT. Before anything is changed, ask the accountant whether this sale's VAT is a percentage of revenue or the rate on the invoice.`
    : `It was delivered or completed on ${sale.day}, and is invoiced on ${sale.date}, after a change to or from a household business or a landlord. Before anything is changed, ${WHO_INVOICES}.`;

/** The day of delivery isn't known, and one before the change decides. */
export const deliveredBefore = (since: OnRevenueSince, keep: string): string =>
  since.taxpayer
    ? `Ask the owner first whether the goods were delivered, or the service completed, before ${since.day}, when the business was of another type. If so, change nothing and ${WHO_INVOICES}.`
    : `Ask the owner first whether the goods were delivered, or the service completed, before ${since.day}, when the company still deducted VAT. If so, this VAT is right: ${keep}, give that day as deliveredOn, and tell the owner to ask their accountant whether this VAT belongs on the return for the period of delivery. The rest is only for a sale delivered from ${since.day} on.`;

/** For the agent, in order. */
function stepsOf(n: Omit<VatOnDirectSaleNote, 'steps' | 'message'>, doc: Doc) {
  if (n.ask)
    return [askAccountant(n.ask, { day: n.date, date: n.invoiceDate })];
  const items = n.items.length ? [ASK_ITEM, ...n.items.map(itemStep)] : [];
  const inGroup = new Set(n.items.filter((i) => i.group).map((i) => i.item));
  // A service of an order, a shipment or a recurring document isn't swapped.
  const isMadeFrom =
    !!n.template ||
    !!doc.backReference ||
    ((doc.items ?? []) as Doc[]).some((row) => row.orderItem);
  const stop = new Set(
    n.items
      .filter((i) => isStopped(i) || (!!i.group && isMadeFrom))
      .map((i) => i.item)
  );
  const stopped = n.lines.filter((l) => stop.has(l.item));
  const open = n.lines.filter((l) => !stop.has(l.item));
  if (n.issued) return [WHEN_ISSUED, ...items];
  if (n.till)
    return [
      `Don't change or discard this draft: it was sold at the till (session ${n.till}), and only the till can. Once the session is counted, the owner approves it as it is; a rejected one can't be rung up again. The accountant then goes by get_sales_vat_check.`,
      ...items,
    ];
  return [
    ...(n.since ? [deliveredBefore(n.since, KEEP_DRAFT)] : []),
    ASK_ISSUED,
    ...items,
    ...(stopped.length
      ? [
          `Leave line ${stopped
            .map((l) => l.line)
            .join(
              ', '
            )} of this draft as it is, and don't ask for its approval, until the accountant has answered.`,
        ]
      : []),
    ...(open.length
      ? [
          `update_draft_invoice { schemaName: "SalesInvoice", name: "${String(
            doc.name
          )}", … }: ${open
            .map((l) =>
              inGroup.has(l.item)
                ? `line ${l.line} with the new item, tax: null and the full price agreed as its rate`
                : `line ${l.line} with tax: null and rate: "${l.fullRate}"`
            )
            .join(
              ', '
            )}, the full price the customer pays; the rest as it is. A discount given as an amount before tax goes up too: choose it so that the answer's grandTotal is ${
            open.some((l) => inGroup.has(l.item))
              ? 'the total agreed with the customer'
              : `still ${n.total}`
          }. When rounding makes it differ, tell the owner.${
            stopped.length
              ? ''
              : ' An approval asked for before is then out of date: ask again.'
          }`,
          ...(n.template
            ? [
                `update_recurring_template { name: "${n.template}", … }: the same change, or the next draft has VAT again.`,
              ]
            : []),
        ]
      : []),
  ];
}

const messageOf = (n: Omit<VatOnDirectSaleNote, 'steps' | 'message'>) =>
  [
    ...(n.ask ? [] : [whyNoVat(n)]),
    `This draft books ${n.amount} as VAT owed (33311).`,
    n.ask
      ? askAccountant(n.ask, { day: n.date, date: n.invoiceDate })
      : n.issued
      ? `The customer already has invoice ${n.issued}: ask the accountant before anything else.`
      : n.till
      ? 'It was sold at the till and paid: approve the counted session as it is, and give the accountant the list of sales with VAT (get_sales_vat_check).'
      : `${
          n.since
            ? n.since.taxpayer
              ? `If the goods were delivered, or the service completed, before ${n.since.day}, ${WHO_INVOICES}. Otherwise, if`
              : `If the goods were delivered, or the service completed, before ${n.since.day}, when the company still deducted VAT, this VAT is right: keep it. Otherwise, if`
            : 'If'
        } the customer doesn't have an invoice with VAT yet, enter it without a tax, at the full price the customer pays.`,
  ].join(' ');

/** The note on a draft; null when there is nothing to say. */
export async function vatOnDirectSaleNote(
  doc: Doc
): Promise<VatOnDirectSaleNote | null> {
  if (doc.submitted || doc.cancelled) return null;
  const { fyo } = doc;
  const found = await vatOnSale(doc);
  if (!found) return null;
  const invoiceDate = dateToISO(doc.date) ?? found.day;
  const who =
    (await noDeductionOn(fyo, found.day)) ??
    (await noDeductionOn(fyo, invoiceDate));
  if (!who) return null;
  const rows = (doc.items ?? []) as Doc[];
  const percents = await ratesOf(fyo, [
    ...new Set(found.lines.map((i) => String(rows[i].tax))),
  ]);
  const note = {
    who: who.who,
    group: who.group,
    date: found.day,
    invoiceDate,
    amount: moneyToString(found.amount),
    ask: found.ask,
    since:
      found.dayUnknown && !found.ask && !doc.tillSession
        ? await onRevenueSince(fyo, invoiceDate)
        : null,
    total: moneyToString(doc.grandTotal),
    issued: (doc.invoiceNumber as string) || null,
    till: (doc.tillSession as string) || null,
    template: await templateOf(doc),
    lines: found.lines.map((i) => {
      const { item, tax, rate } = rows[i];
      const percent = percents.get(String(tax)) ?? 0;
      return {
        line: i + 1,
        item: String(item),
        tax: String(tax),
        fullRate: moneyToString(withTax(rate as Money, percent)),
      };
    }),
    items: found.ask
      ? []
      : await itemsWithVat(
          fyo,
          found.lines.map((i) => String(rows[i].item))
        ),
  };
  return { ...note, message: messageOf(note), steps: stepsOf(note, doc) };
}

/** `{ vatOnDirectSale }` for an answer, only when there is something to say. */
export async function vatOnDirectSaleField(
  doc: Doc
): Promise<{ vatOnDirectSale?: VatOnDirectSaleNote }> {
  const note = await vatOnDirectSaleNote(doc);
  return note ? { vatOnDirectSale: note } : {};
}

/** An import's drafts with that VAT: once for the file, not on each row. */
export interface VatOnDirectSales {
  amount: string;
  /** Each draft's lines with that VAT; `issued`: the customer's invoice. */
  documents: {
    name: string;
    issued: string | null;
    /** What the accountant has to say first, or null: change nothing. */
    ask: string | null;
    /** What the customer pays: it should stay. */
    total: string;
    lines: { line: number; item: string; fullRate: string }[];
  }[];
  message: string;
  steps: string[];
}

export async function vatOnDirectSalesField(
  fyo: Fyo,
  drafts: { schemaName: string; name: string }[]
): Promise<{ vatOnDirectSale?: VatOnDirectSales }> {
  const found: (VatOnDirectSaleNote & { name: string })[] = [];
  for (const { schemaName, name } of drafts) {
    if (schemaName !== ModelNameEnum.SalesInvoice) continue;
    const note = await vatOnDirectSaleNote(
      await fyo.doc.getDoc(schemaName, name)
    );
    if (note) found.push({ ...note, name });
  }
  if (!found.length) return {};
  const amount = moneyToString(
    found.reduce((a, n) => a.add(fyo.pesa(n.amount)), fyo.pesa(0))
  );
  const issued = found.filter((n) => n.issued && !n.ask).length;
  const asked = found.filter((n) => n.ask).length;
  const again = found.length - issued - asked;
  const since = new Map(
    found.flatMap((n) =>
      n.since && !n.issued
        ? [[n.since.day, deliveredBefore(n.since, KEEP_DRAFT)] as const]
        : []
    )
  );
  const items = new Map(
    found.flatMap((n) => n.items).map((i) => [i.item, itemStep(i)])
  );
  return {
    vatOnDirectSale: {
      amount,
      documents: found.map((n) => ({
        name: n.name,
        issued: n.issued,
        ask: n.ask
          ? askAccountant(n.ask, { day: n.date, date: n.invoiceDate })
          : null,
        total: n.total,
        lines: n.lines.map(({ line, item, fullRate }) => ({
          line,
          item,
          fullRate,
        })),
      })),
      message: [
        ...found
          .filter((n) => !n.ask)
          .slice(0, 1)
          .map(whyNoVat),
        `${found.length} of these drafts book ${amount} in all as VAT owed (33311).`,
        ...(issued
          ? [
              `For ${issued} of them the customer already has a VAT invoice: ask the accountant before anything else.`,
            ]
          : []),
        ...(asked
          ? [
              `For ${asked} of them only the accountant can say which VAT they have.`,
            ]
          : []),
      ].join(' '),
      steps: [
        ...(asked
          ? [
              'Change nothing on a document with `ask`: tell the owner what it says, for their accountant.',
            ]
          : []),
        ...(issued ? [WHEN_ISSUED] : []),
        ...(again ? since.values() : []),
        ...(again ? [ASK_ISSUED] : []),
        ...(items.size ? [ASK_ITEM, ...items.values()] : []),
        ...(again
          ? [
              "update_draft_invoice on each of the other `documents`: each of its `lines` with tax: null and rate: its `fullRate`, the full price the customer pays; the rest as it is. A line whose item is replaced above takes the new item. The answer's grandTotal should still be the document's `total`; when rounding makes it differ, tell the owner. Do this before request_batch_approval.",
            ]
          : []),
      ],
    },
  };
}
