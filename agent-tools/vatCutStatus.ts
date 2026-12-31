/**
 * Pacioli (#258, task vt1): what in a Vietnamese company is still on the 8 %
 * VAT rate, and when that rate ends: for get_vat_cut_status, for the owner's
 * card in Settings, and in short for get_company_context. Read-only.
 *
 * Only the pack's own VAT-8-OUT and VAT-8-IN count. Listed: items with one as
 * their own tax, item groups with one and the items that take it from them,
 * recurring documents, open orders, open quotes, and invoice drafts dated
 * after the rate ended. Disabled recurring documents are left out: nothing is
 * drafted from them.
 *
 * Issue 462: beside them, in `notDeclared`, what is on "no VAT declared"
 * (VAT-KKKNT-OUT and -IN). Fuel was until 31/12/2026, and other goods
 * rightly are, so it is a question for the owner: which of these is fuel?
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyToday } from 'models/companyTimeZone';
import { ownCutTemplates } from 'models/regionalModels/vn/ownSalesTax';
import {
  VatCutSpan,
  isVatCutTemplate,
  usualTemplate,
  vatCutDay,
  vatCutReading,
  vatCutSpans,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import {
  VN_FUEL_VAT_RELIEF,
  VN_VAT_NOT_DECLARED_TEMPLATES,
} from 'regional/vnFuelVat';
import { VN_VAT_CUT, VN_VAT_CUT_TEMPLATES } from 'regional/vnVatCut';
import { storedCalendarDate } from 'utils/dates';
import { addDays } from './money';
import { listTemplates, loadTemplate, nextDue } from './recurring/recurring';
import { s } from './spec';
import type { ReadTool } from './types';
import { taxOnRevenueOn } from './taxOnRevenue';
import { GROUP_FIRST, METHOD_FIRST, paysVatOn } from './vatCutMethod';

type Row = Record<string, unknown>;

interface OwnTemplates {
  names: string[];
  counts: { items: number; itemGroups: number; recurring: number };
  items: { name: string; tax: string; fromGroup: string | null }[];
  itemGroups: { name: string; tax: string }[];
  recurring: VatCutStatus['recurring'];
}

/** Issue 462: what is on "no VAT declared", as fuel was. */
export interface NotDeclared {
  /** The last day on which no VAT is declared on fuel, and its text. */
  through: string;
  basis: string;
  /** Whether that day is over. */
  ended: boolean;
  /** The company pays VAT as a share of its revenue: none on its sales. */
  onRevenue: boolean;
  /** What nobody has said yet, so that how it pays VAT isn't known. */
  vatUnknown: 'vatMethod' | 'microTaxGroup' | null;
  /** An extension of the 8% rate, recorded by the owner, applies after it. */
  lowerRate: boolean;
  counts: VatCutStatus['counts'];
  items: { name: string; tax: string; fromGroup: string | null }[];
  itemGroups: { name: string; tax: string }[];
  recurring: VatCutStatus['recurring'];
  orders: VatCutStatus['orders'];
  quotes: VatCutStatus['quotes'];
  /** Unposted invoices dated after `through`; no credit or debit note. */
  drafts: VatCutStatus['drafts'];
}

export interface VatCutStatus {
  today: string;
  /** Whether 8 % applies today. */
  inForce: boolean;
  /**
   * The last day of the cut in force, with those recorded that follow it
   * without a gap; else of the last one before today. `basis` is its text.
   */
  through: string;
  basis: string;
  url: string;
  /** The extensions the owner recorded. */
  recorded: VatCutSpan[];
  /**
   * The company's own sales templates at 8 % (`ownCutTemplates`) and what uses
   * them, apart from the lists and counts. Null when it has none.
   */
  ownTemplates: OwnTemplates | null;
  /** It pays VAT as a share of its revenue: 8 % and 10 % aren't its rates. */
  onRevenue: boolean;
  /** The same on the last day of 8 %: no sale of that time is at 8 % either. */
  onRevenueThen: boolean;
  /** Nobody has said yet how it pays VAT: that comes before any rate. */
  vatUnknown: boolean;
  /** Issue 462: apart from the lists and counts; null when there is nothing. */
  notDeclared: NotDeclared | null;
  counts: {
    items: number;
    itemGroups: number;
    recurring: number;
    orders: number;
    quotes: number;
    drafts: number;
  };
  /** By name, with where the tax comes from and the usual rate's template. */
  items: {
    name: string;
    tax: string;
    fromGroup: string | null;
    usual: string | null;
  }[];
  itemGroups: { name: string; tax: string }[];
  recurring: {
    name: string;
    documentType: string;
    nextDue: string | null;
    lines: number[];
  }[];
  orders: {
    schemaName: string;
    name: string;
    party: string;
    lines: number[];
  }[];
  quotes: { name: string; party: string; lines: number[] }[];
  /** Unposted invoices dated after the rate ended. */
  drafts: { schemaName: string; name: string; date: string; lines: number[] }[];
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

const INVOICES = [
  [ModelNameEnum.SalesInvoice, ModelNameEnum.SalesInvoiceItem],
  [ModelNameEnum.PurchaseInvoice, ModelNameEnum.PurchaseInvoiceItem],
] as const;

/** The rows' parents that `open` keeps, each with its lines on `taxes`. */
async function linesOnTaxes(
  fyo: Fyo,
  taxes: readonly string[],
  schemaName: string,
  itemSchema: string,
  open: (row: Row) => boolean,
  fields: string[]
): Promise<{ row: Row; name: string; lines: number[] }[]> {
  const rows = (await fyo.db.getAllRaw(itemSchema, {
    fields: ['parent', 'idx', 'tax'],
    filters: { tax: ['in', [...taxes]] },
  })) as Row[];
  if (!rows.length) return [];
  const lines = new Map<string, number[]>();
  for (const r of rows) {
    const list = lines.get(String(r.parent)) ?? [];
    list.push(Number(r.idx) + 1);
    lines.set(String(r.parent), list);
  }
  const parents = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', ...fields],
  })) as Row[];
  return parents
    .filter((p) => lines.has(String(p.name)) && open(p))
    .map((row) => ({
      row,
      name: String(row.name),
      lines: lines.get(String(row.name))!.sort((a, b) => a - b),
    }))
    .sort(byName);
}

async function openOrders(fyo: Fyo, taxes: readonly string[]) {
  const orders: VatCutStatus['orders'] = [];
  for (const [schemaName, itemSchema] of [
    [ModelNameEnum.SalesOrder, ModelNameEnum.SalesOrderItem],
    [ModelNameEnum.PurchaseOrder, ModelNameEnum.PurchaseOrderItem],
  ])
    for (const o of await linesOnTaxes(
      fyo,
      taxes,
      schemaName,
      itemSchema,
      (r) => r.status === 'draft' || r.status === 'confirmed',
      ['party', 'status']
    ))
      orders.push({
        schemaName,
        name: o.name,
        party: String(o.row.party ?? ''),
        lines: o.lines,
      });
  return orders;
}

/** A quote is open until an invoice or an order is made from it. */
async function openQuotes(
  fyo: Fyo,
  taxes: readonly string[]
): Promise<VatCutStatus['quotes']> {
  const used = new Set(
    (
      await Promise.all(
        [ModelNameEnum.SalesInvoice, ModelNameEnum.SalesOrder].map(
          (schemaName) => fyo.db.getAllRaw(schemaName, { fields: ['quote'] })
        )
      )
    )
      .flat()
      .map((r) => String((r as Row).quote ?? ''))
  );
  return (
    await linesOnTaxes(
      fyo,
      taxes,
      ModelNameEnum.SalesQuote,
      ModelNameEnum.SalesQuoteItem,
      (r) => !Number(r.cancelled) && !used.has(String(r.name)),
      ['party', 'cancelled']
    )
  ).map((q) => ({
    name: q.name,
    party: String(q.row.party ?? ''),
    lines: q.lines,
  }));
}

const isNotDeclared = (tax: unknown) =>
  (VN_VAT_NOT_DECLARED_TEMPLATES as readonly unknown[]).includes(tax);

/** Issue 462: what is on "no VAT declared"; null when there is nothing. */
async function notDeclaredStatus(
  fyo: Fyo,
  today: string,
  spans: VatCutSpan[],
  on: Pick<NotDeclared, 'items' | 'itemGroups' | 'recurring'>
): Promise<NotDeclared | null> {
  const { through, basis } = VN_FUEL_VAT_RELIEF;
  const taxes = VN_VAT_NOT_DECLARED_TEMPLATES;
  const drafts: NotDeclared['drafts'] = [];
  for (const [schemaName, itemSchema] of INVOICES)
    for (const d of await linesOnTaxes(
      fyo,
      taxes,
      schemaName,
      itemSchema,
      // A credit or debit note takes the tax of its invoice.
      (r) =>
        !Number(r.submitted) &&
        !Number(r.cancelled) &&
        !r.returnAgainst &&
        (storedCalendarDate(r.date as string) ?? '') > through,
      ['submitted', 'cancelled', 'returnAgainst', 'date']
    ))
      drafts.push({
        schemaName,
        name: d.name,
        date: storedCalendarDate(d.row.date as string) ?? '',
        lines: d.lines,
      });
  const lists = {
    ...on,
    orders: await openOrders(fyo, taxes),
    quotes: await openQuotes(fyo, taxes),
    drafts,
  };
  const counts = {
    items: lists.items.length,
    itemGroups: lists.itemGroups.length,
    recurring: lists.recurring.length,
    orders: lists.orders.length,
    quotes: lists.quotes.length,
    drafts: lists.drafts.length,
  };
  if (!Object.values(counts).some((n) => n > 0)) return null;
  const ended = today > through;
  const day = ended ? today : addDays(through, 1);
  const { vat, unknown } = await taxOnRevenueOn(fyo, day);
  return {
    through,
    basis,
    ended,
    onRevenue: vat === true,
    vatUnknown:
      vat !== null
        ? null
        : unknown.includes('microTaxGroup')
        ? 'microTaxGroup'
        : 'vatMethod',
    lowerRate: vatCutDay(spans, day).inForce,
    counts,
    ...lists,
  };
}

/** Null for a company outside Vietnam. */
export async function vatCutStatus(
  fyo: Fyo,
  asOf?: string
): Promise<VatCutStatus | null> {
  if (!isVietnamCompany(fyo)) return null;
  const today = asOf ?? (await companyToday(fyo));
  const spans = await vatCutSpans(fyo);
  const now = vatCutDay(spans, today);
  // Recorded before its first day, it goes on: the rate doesn't end between.
  if (now.inForce)
    for (const x of spans)
      if (x.from === addDays(now.through, 1))
        Object.assign(now, { through: x.through, basis: x.basis });

  const groups = (
    (await fyo.db.getAllRaw(ModelNameEnum.ItemGroup, {
      fields: ['name', 'tax'],
    })) as Row[]
  )
    .map((g) => ({ name: String(g.name), tax: String(g.tax ?? '') }))
    .sort(byName);
  const itemGroups = groups.filter((g) => isVatCutTemplate(g.tax));
  const taxes = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Tax, { fields: ['name'] })) as Row[]
    ).map((r) => String(r.name))
  );
  // While the rate runs, what comes after it goes by the method of then.
  const { vat } = await taxOnRevenueOn(
    fyo,
    now.inForce ? addDays(now.through, 1) : today
  );
  const onRevenue = vat === true;
  const usualOf = (tax: string) => {
    if (onRevenue) return null;
    const usual = usualTemplate(tax);
    return usual && taxes.has(usual) ? usual : null;
  };
  const ownNames = await ownCutTemplates(fyo, [...taxes]);
  const groupTax = new Map(groups.map((g) => [g.name, g.tax]));
  const taxed = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['name', 'tax', 'itemGroup'],
    })) as Row[]
  )
    .map((i) => ({
      name: String(i.name),
      tax: i.tax ? String(i.tax) : groupTax.get(String(i.itemGroup)) ?? '',
      fromGroup: i.tax || !i.itemGroup ? null : String(i.itemGroup),
    }))
    .sort(byName);
  const items = taxed
    .filter((i) => isVatCutTemplate(i.tax))
    .map((i) => ({ ...i, usual: usualOf(i.tax) }));

  const recurring: VatCutStatus['recurring'] = [];
  const ownRecurring: VatCutStatus['recurring'] = [];
  const undeclaredRecurring: VatCutStatus['recurring'] = [];
  for (const name of await listTemplates(fyo)) {
    const t = await loadTemplate(fyo, name);
    if (!t || t.disabled) continue;
    const next = nextDue(t);
    if (!next) continue;
    const linesOn = (has: (tax: unknown) => boolean) =>
      ((t.body.items ?? []) as Row[]).flatMap((l, i) =>
        has(l?.tax) ? [i + 1] : []
      );
    const its = { name, documentType: t.documentType, nextDue: next };
    const lines = linesOn(isVatCutTemplate);
    if (lines.length) recurring.push({ ...its, lines });
    const own = linesOn((tax) => ownNames.has(String(tax)));
    if (own.length) ownRecurring.push({ ...its, lines: own });
    const undeclared = linesOn(isNotDeclared);
    if (undeclared.length)
      undeclaredRecurring.push({ ...its, lines: undeclared });
  }

  const orders = await openOrders(fyo, VN_VAT_CUT_TEMPLATES);
  const quotes = await openQuotes(fyo, VN_VAT_CUT_TEMPLATES);

  const drafts: VatCutStatus['drafts'] = [];
  for (const [schemaName, itemSchema] of INVOICES)
    for (const d of await linesOnTaxes(
      fyo,
      VN_VAT_CUT_TEMPLATES,
      schemaName,
      itemSchema,
      (r) => !Number(r.submitted) && !Number(r.cancelled),
      ['submitted', 'cancelled']
    )) {
      const reading = await vatCutReading(
        await fyo.doc.getDoc(schemaName, d.name)
      );
      const lines = (reading?.lines ?? [])
        .filter((l) => l.ended)
        .map((l) => l.line);
      if (lines.length)
        drafts.push({
          schemaName,
          name: d.name,
          date: reading!.invoiceDate,
          lines,
        });
    }

  const ownItems = taxed.filter((i) => ownNames.has(i.tax));
  const ownGroups = groups.filter((g) => ownNames.has(g.tax));

  return {
    today,
    inForce: now.inForce,
    through: now.through,
    basis: now.basis,
    url: VN_VAT_CUT.url,
    recorded: spans.slice(1),
    ownTemplates: ownNames.size
      ? {
          names: [...ownNames].sort(),
          counts: {
            items: ownItems.length,
            itemGroups: ownGroups.length,
            recurring: ownRecurring.length,
          },
          items: ownItems,
          itemGroups: ownGroups,
          recurring: ownRecurring,
        }
      : null,
    onRevenue,
    onRevenueThen: (await paysVatOn(fyo, now.through)) === 'onRevenue',
    vatUnknown: vat === null,
    notDeclared: await notDeclaredStatus(fyo, today, spans, {
      items: taxed.filter((i) => isNotDeclared(i.tax)),
      itemGroups: groups.filter((g) => isNotDeclared(g.tax)),
      recurring: undeclaredRecurring,
    }),
    counts: {
      items: items.length,
      itemGroups: itemGroups.length,
      recurring: recurring.length,
      orders: orders.length,
      quotes: quotes.length,
      drafts: drafts.length,
    },
    items,
    itemGroups,
    recurring,
    orders,
    quotes,
    drafts,
  };
}

/** Whether anything is on 8 %. */
const anyAt8 = (v: VatCutStatus) => Object.values(v.counts).some((n) => n > 0);

/** What the agent does about it, in order. */
function whatToDo(v: VatCutStatus): string {
  const begun = v.recorded.filter((x) => x.from <= v.today).pop();
  // After a gap: one that follows without is in `through` already.
  const next = v.recorded.find((x) => x.from > v.today && x.from > v.through);
  const goesOn = v.recorded.find(
    (x) => x.from > v.today && x.from <= v.through
  );
  const when = v.inForce
    ? `8% VAT applies to ${v.through} (${v.basis})${
        next
          ? `, and again from ${next.from} to ${next.through} (${next.basis}), as the owner recorded`
          : ''
      }.${
        goesOn
          ? ` From ${goesOn.from} it goes by what the owner recorded: Pacioli hasn't read that text.`
          : ''
      }`
    : next
    ? `8% VAT ended on ${v.through} and applies again from ${next.from} to ${next.through} (${next.basis}), as the owner recorded. Sales dated between those days are at the usual rate. Don't move items back to 8% before ${next.from}.`
    : `8% VAT ended on ${v.through} (${v.basis}).`;
  // Recorded late: what was sold or changed since its first day.
  const since = begun
    ? ` The owner recorded 8% VAT from ${begun.from} to ${begun.through} (${begun.basis}). Pacioli hasn't read that text. Items moved to 10% stay there until you change them: ask the Human which go back. Sales since ${begun.from} may have been invoiced at 10%. Under the last decree (174/2025 Art. 1(5)) such an invoice was corrected first, and then seller and buyer adjusted their VAT. Ask the accountant what the new text says before you change any.`
    : '';
  /** While 8 % runs: it pays on revenue only from the day after. */
  const startsLater =
    v.inForce && v.onRevenue && !v.onRevenueThen ? addDays(v.through, 1) : null;
  const ask = v.onRevenue
    ? `${
        startsLater ? `From ${startsLater} this business` : 'This company'
      } pays VAT on ${
        startsLater ? '' : 'its '
      }revenue, so 10% isn't its rate: ask the Human to have their accountant say whether the reduction in its percentage still applies after that day, and what these items should have. Its sales${
        startsLater ? ' from that day' : ''
      } have no separate VAT line.`
    : `${
        v.vatUnknown ? `${METHOD_FIRST} ` : ''
      }Before changing anything, ask the Human which rate each item takes: 10% is the usual one, and some goods have their own.`;
  const change = v.inForce
    ? `Review the items now. Apply the new settings from the first day after ${v.through} (update_item tax), not before; read this again then. Check the VAT method and eligibility separately for earlier sales.`
    : v.onRevenue
    ? `${GROUP_FIRST} Once they have confirmed, and the group has no tax, take the tax off the items you sell that are still on 8% and set their full selling price (update_item { tax: null, rate }): the till uses both.`
    : 'Items still on 8% can be changed now (update_item tax).';
  const periods = `Draft recurring periods up to ${v.through} before changing a recurring document's body, which its undrafted periods take too.`;
  const extended =
    "If the State has extended the rate, the owner records it in Settings; you can't.";
  // finance-architect: the method of both days first, then a tax.
  const later = (tax: string) =>
    `For a later invoice, first check the VAT method when the goods were transferred and on the invoice date. If it changed or either is uncertain, stop and ask the owner's accountant before choosing a tax or requesting approval. If the business paid VAT on revenue throughout, use the full agreed price without a separate VAT line.${
      v.onRevenueThen
        ? ''
        : ` Use 8% only on the deduction method for a confirmed eligible delivery: a sale made later for goods delivered by ${v.through} needs both deliveredOn and that line's tax as ${tax}, since the item now gives another rate.`
    }`;
  const own = v.ownTemplates
    ? ` The company also has a tax template of its own at 8%: ${v.ownTemplates.names.join(
        ', '
      )}. \`ownTemplates\` names the items, item groups and recurring documents on it, not its orders, quotes and drafts. A sale on it isn't refused after the rate ends, so tell the Human about them${
        anyAt8(v)
          ? ', and change them as the others.'
          : `. ${ask} ${change} ${later(
              'the template at 8%'
            )} ${periods} ${extended}`
      }`
    : '';
  if (!anyAt8(v))
    return `${when} ${
      own
        ? 'Nothing here is on VAT-8-OUT or VAT-8-IN.'
        : 'Nothing here is on it.'
    }${own}${since}`;
  // With another one to come, "it" would be read as its first day.
  const refused = next
    ? `after ${v.through} and before ${next.from}`
    : 'after it';
  return `${when} Sales dated ${refused} are refused at 8%${
    v.onRevenueThen ? '' : ` unless delivered by ${next ? v.through : 'then'}`
  }; suppliers' bills are kept as issued. ${ask} ${change} ${later(
    'VAT-8-OUT'
  )} ${periods} An order or a quote needs no change: once the method of both days is checked as above, give lineTaxes when you make its invoice${
    v.onRevenue
      ? ' (tax: null for a sale without a VAT line), and check that its price is the full one agreed: it can still be the price before tax'
      : ''
  }. ${extended}${own}${since}`;
}

/** Issue 462: what the agent does about goods on "no VAT declared". */
function whatAboutFuel(n: NotDeclared): string {
  const { through, basis, ended, onRevenue, vatUnknown, lowerRate } = n;
  const from = addDays(through, 1);
  const what = `No VAT is declared on petrol, diesel, kerosene, fuel oil and aviation fuel up to ${through} (${basis}); from ${from} they carry 10% again, unless a new text says otherwise. Look for a new resolution before you change anything.`;
  const ask = `These lists name what is on VAT-KKKNT-OUT or VAT-KKKNT-IN. Pacioli can't tell which of it is fuel, and other goods are rightly not declared: ask the Human which of these are fuel, and leave the rest as it is. A fuel item with no tax at all, or on another tax without VAT, isn't in these lists: ask about those too.`;
  const bills = `A supplier's bill for fuel dated from ${from} is entered with the rate and the VAT printed on it.`;
  if (onRevenue)
    return `${what} ${ask} This company pays VAT as a share of its revenue, so it adds none to its sales: don't set what it sells to 10%. ${bills} Did they sell fuel themselves between ${VN_FUEL_VAT_RELIEF.from} and ${through}? The texts don't clearly say whether that revenue counts for this VAT. Pacioli counts it: ask the accountant before the return for that time is filed.`;
  const rate = lowerRate
    ? ' The owner recorded an extension of the 8% rate that applies then: ask the accountant whether it covers fuel before you use 10%.'
    : '';
  const first = vatUnknown
    ? " Nobody has said yet how this company pays VAT (its VAT method, or a micro-enterprise's tax group). Ask the Human before you change any tax; the owner says it in Settings. When it pays VAT as a share of its revenue, it adds none to its sales: then don't set what it sells to 10%, and what follows isn't for it."
    : '';
  return `${what}${first}${rate} ${ask} First draft the recurring invoices that are due by ${through}: they keep VAT-KKKNT-OUT. Then, for what is fuel, ${
    ended ? 'now' : `from ${from}, not before`
  }: set the item's tax to VAT-10-OUT, or VAT-10-IN when it is only bought (update_item tax), and give that tax on the lines you draft. An item's price is before VAT, also at the till: ask the Human whether it is to stay the price before VAT or to become the price with it. Change the tax and the price in the recurring documents too: they have their own. A draft dated from ${from} keeps its old tax until you change it. What normally counts is the day the goods pass to the buyer, usually the day of delivery; when that day and the invoice's fall on opposite sides of the last day, their accountant comes first. Orders and quotes need no change: give lineTaxes when you invoice them for goods delivered from ${from}; a copied VAT-KKKNT-OUT is refused once the item has VAT. On any sale that may have the wrong tax for that day, the draft's \`vatNotDeclared\` and the approval ask. Tell the Human which quotes and orders with fuel will cost the customer more than they say. A sale delivered by ${through} and invoiced or entered later normally needs VAT-KKKNT-OUT on its line by name: without an order it takes the item's 10%. A credit note keeps the tax of its invoice. ${bills}${
    ended
      ? ` Fuel sold without VAT since ${from}: change nothing that is posted before the accountant has said how, since the customer may have the invoice.`
      : ''
  }`;
}

/** Whether a posted sale dated after the relief has no VAT declared. */
async function soldSince(fyo: Fyo): Promise<boolean> {
  const sales = await linesOnTaxes(
    fyo,
    ['VAT-KKKNT-OUT'],
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.SalesInvoiceItem,
    (r) =>
      !!Number(r.submitted) &&
      !Number(r.cancelled) &&
      !r.returnAgainst &&
      (storedCalendarDate(r.date as string) ?? '') > VN_FUEL_VAT_RELIEF.through,
    ['submitted', 'cancelled', 'returnAgainst', 'date']
  );
  return sales.length > 0;
}

/** Issue 462: for get_company_context, while a return can still miss it. */
export async function fuelBrief(fyo: Fyo, v: VatCutStatus) {
  const n = v.notDeclared;
  const { askedThrough, toldThrough } = VN_FUEL_VAT_RELIEF;
  if (!n || v.today > toldThrough) return {};
  if (v.today > askedThrough && !(await soldSince(fyo))) return {};
  return {
    vatNotDeclared: {
      through: n.through,
      ended: n.ended,
      counts: n.counts,
      items: n.items.slice(0, 5).map((i) => i.name),
      message: `VAT on fuel ${n.ended ? 'came' : 'comes'} back on ${addDays(
        n.through,
        1
      )}, and this company has goods or documents with no VAT declared. Ask the Human whether any of them is fuel, and see notDeclared in get_vat_cut_status. If they have said already that none is fuel, don't ask again.`,
    },
  };
}

/** For get_company_context: the end, the counts and the first names. */
export async function vatCutBrief(fyo: Fyo) {
  const v = await vatCutStatus(fyo);
  if (!v) return {};
  const fuel = await fuelBrief(fyo, v);
  if (!anyAt8(v)) return fuel;
  return {
    ...fuel,
    vatCut: {
      through: v.through,
      inForce: v.inForce,
      stillOn8: v.counts,
      items: v.items.slice(0, 5).map((i) => i.name),
      message: `${
        v.inForce
          ? `Vietnam's 8% VAT rate ends on ${v.through}`
          : `Vietnam's 8% VAT rate ended on ${v.through}`
      }, and some of this company's records still use it. Tell the Human, and see get_vat_cut_status.`,
    },
  };
}

const input = s.object({
  limit: s.optional(
    s.int({
      min: 1,
      max: 500,
      description: 'Names per list. Default 100; counts are always complete.',
    })
  ),
});

export const getVatCutStatusTool: ReadTool = {
  name: 'get_vat_cut_status',
  kind: 'read',
  description:
    "Issue 258, a company in Vietnam: the temporary 8% VAT rate: its last day (31/12/2026, or a later one the owner recorded, with the legal basis), whether it applies today, and what is still on it: items (their own tax, or their group's, and `usual`, the usual rate's template; null when the company pays VAT on its revenue, `onRevenue`, as 10% isn't its rate; `vatUnknown`: nobody has said how it pays, so ask that first), item groups, recurring documents with the next due date, open orders and quotes with their line numbers, and invoice drafts dated after it ended. `whatToDo` says what to change and when. Only the VAT-8-OUT and VAT-8-IN templates count; `ownTemplates` names the company's own sales templates at 8% and the items, item groups and recurring documents on them; it is null when there are none. `notDeclared` (issue 462; null when there is nothing) names what is on VAT-KKKNT-OUT or -IN, no VAT declared, as fuel was up to its `through`; only the Human knows which of it is fuel, and its own `whatToDo` says what to ask and change. Reads only. A preview: which day decides (delivery or invoice) waits for an accountant. Outside Vietnam: applies false.",
  input,
  async run(ctx, { limit = 100 }: { limit?: number }) {
    const v = await vatCutStatus(ctx.fyo);
    if (!v) return { applies: false };
    const cut = <T>(rows: T[]) => rows.slice(0, limit);
    return {
      applies: true,
      ...v,
      items: cut(v.items),
      itemGroups: cut(v.itemGroups),
      recurring: cut(v.recurring),
      orders: cut(v.orders),
      quotes: cut(v.quotes),
      drafts: cut(v.drafts),
      ownTemplates: v.ownTemplates && {
        names: v.ownTemplates.names,
        counts: v.ownTemplates.counts,
        items: cut(v.ownTemplates.items),
        itemGroups: cut(v.ownTemplates.itemGroups),
        recurring: cut(v.ownTemplates.recurring),
      },
      notDeclared: v.notDeclared && {
        ...v.notDeclared,
        items: cut(v.notDeclared.items),
        itemGroups: cut(v.notDeclared.itemGroups),
        recurring: cut(v.notDeclared.recurring),
        orders: cut(v.notDeclared.orders),
        quotes: cut(v.notDeclared.quotes),
        drafts: cut(v.notDeclared.drafts),
        whatToDo: whatAboutFuel(v.notDeclared),
      },
      whatToDo: whatToDo(v),
    };
  },
};

/** For GET /api/approvals/settings: the owner's card (Vietnam only). */
export async function vatCutSettings(fyo: Fyo) {
  const vatCut = await vatCutStatus(fyo);
  return vatCut ? { vatCut } : {};
}
