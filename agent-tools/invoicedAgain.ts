/**
 * Pacioli (issue 466): beside a draft invoice or bill that was typed by itself,
 * the posted ones of the same customer or supplier, made from an order or a
 * delivery, that may be for the same goods already. looseInvoices.ts asks in
 * the other order of events: an invoice of the order, after one typed by
 * itself. When to ask: invoicedAgainRule.ts.
 *
 * It asks, and refuses nothing: a customer may buy the same again. Read live,
 * for display only: neither hashed nor signed, and nothing is stored.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { normalizeBillNumber } from './billNumber';
import { withControlFindings } from './controls/findings';
import { DUPLICATE_BILL } from './controls/rules';
import { OF_GOODS } from './goodsAcrossYearEnd';
import { invoicedAgain, NEAR_DAYS, notInvoiced } from './invoicedAgainRule';
import type { InvoicedAgain, Paper, Papers } from './invoicedAgainRule';
import { INVOICED_AGAIN } from './invoicedAgainWords';
import { dayWords } from './lateBills';
import { numberIn } from './leavesOut';
import { addDays, dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import type { MaybeTwiceView } from './viewTypes';

const { SalesInvoice, PurchaseInvoice, Shipment, PurchaseReceipt, Item } =
  ModelNameEnum;
const NAMED = 5;
const PART = 500;
const LINE = ['parent', 'item', 'orderItem', 'quantity', 'rate'];
const text = (v: unknown) => String(v ?? '');
type Named = { schemaName: string; name: string };

/** The fields of these that the company's own country has. */
const has = (fyo: Fyo, schemaName: string, fields: string[]) =>
  fields.filter((f) =>
    fyo.schemaMap[schemaName]?.fields.some((x) => x.fieldname === f)
  );
/** What is printed on the supplier's bill, or the number of an e-invoice. */
const NUMBERS = ['supplierReference', 'invoiceNumber'];
const numbersOf = (r: Row) =>
  NUMBERS.map((f) => normalizeBillNumber(text(r[f]))).filter(Boolean);

/** Typed by itself: of no order, and made from nothing. */
const isTyped = (r: Row) => !r.order && !r.returnAgainst && !r.backReference;

/** Live documents of these parties, returns too: all, or from a day on. */
async function postedOf(
  fyo: Fyo,
  schemaName: string,
  parties: string[],
  from = ''
): Promise<Row[]> {
  const fields = [
    ...OF_GOODS,
    'created',
    ...has(fyo, schemaName, ['order', ...NUMBERS]),
  ];
  const out: Row[] = [];
  for (let i = 0; i < parties.length; i += PART)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields,
        filters: {
          party: ['in', parties.slice(i, i + PART)],
          submitted: true,
          cancelled: false,
          // A stored moment can be on another day here: read below.
          ...(from ? { date: ['>=', addDays(from, -2)] } : {}),
        },
      })) as Row[])
    );
  return out.filter((r) => isLive(r) && dayOf(r) >= from);
}

const addTo = <T>(lists: Map<string, T[]>, key: string, x: T) => {
  const its = lists.get(key);
  if (its) its.push(x);
  else lists.set(key, [x]);
};

/** As the rule takes them, by party. */
async function papersOf(
  fyo: Fyo,
  schemaName: string,
  rows: Row[],
  tracked: (items: string[]) => Promise<Set<string>>
): Promise<Map<string, Paper[]>> {
  const lines = new Map<string, Row[]>();
  for (const l of await inParts(
    fyo,
    `${schemaName}Item`,
    LINE,
    'parent',
    rows.map((r) => text(r.name))
  ))
    addTo(lines, text(l.parent), l);
  const kept = await tracked(
    [...lines.values()].flat().map((l) => text(l.item))
  );
  const goods = (r: Row) =>
    (lines.get(text(r.name)) ?? [])
      .filter((l) => kept.has(text(l.item)))
      .map((l) => ({
        item: text(l.item),
        order: text(l.orderItem),
        units: Math.abs(Number(l.quantity ?? 0)),
        isFree: Number(l.rate ?? 0) === 0,
      }));
  const papers = new Map<string, Paper>();
  const out = new Map<string, Paper[]>();
  for (const r of rows.filter((x) => !x.returnAgainst)) {
    const paper: Paper = {
      name: text(r.name),
      day: dayOf(r),
      entered: r.created ? new Date(text(r.created)).toISOString() : '',
      from: text(r.backReference),
      lines: goods(r),
      off: {},
      numbers: numbersOf(r),
      isDraft: !isLive(r),
    };
    if (!paper.lines.length) continue;
    papers.set(paper.name, paper);
    addTo(out, text(r.party), paper);
  }
  for (const r of rows.filter((x) => x.returnAgainst)) {
    const off = papers.get(text(r.returnAgainst))?.off;
    if (off)
      for (const { item, units } of goods(r))
        off[item] = (off[item] ?? 0) + units;
  }
  return out;
}

const trackedIn = (fyo: Fyo) => {
  const known = new Map<string, boolean>();
  return async (items: string[]) => {
    const fresh = items.filter((x) => !known.has(x));
    for (const r of await inParts(
      fyo,
      Item,
      ['name', 'trackItem'],
      'name',
      fresh
    ))
      known.set(text(r.name), !!Number(r.trackItem));
    return new Set(items.filter((x) => known.get(x)));
  };
};

/**
 * Reads once for all of `names`, the drafts that are asked about: one, or a
 * batch's, which count as posted for each other. Then answers for each.
 */
function readerOf(
  fyo: Fyo,
  schemaName: string,
  names: string[],
  /** Also where no order's or delivery's invoice is near. */
  always = false
) {
  const bought = schemaName === PurchaseInvoice;
  const delivery = bought ? PurchaseReceipt : Shipment;
  const tracked = trackedIn(fyo);
  const read = async (also: string[]) => {
    const fields = (of: string) => [
      ...OF_GOODS,
      'created',
      ...has(fyo, of, ['order', ...NUMBERS]),
    ];
    const drafts = async (of: string, its: string[]) =>
      (await inParts(fyo, of, fields(of), 'name', its)).filter(
        (r) => !Number(r.submitted) && !Number(r.cancelled)
      );
    const own = await drafts(schemaName, names);
    const typed = own.filter(isTyped);
    const none = new Map<string, Papers>();
    if (!typed.length) return none;
    const days = typed.map(dayOf).sort();
    const parties = [...new Set(typed.map((r) => text(r.party)))];
    const near = addDays(days[0], -NEAR_DAYS);
    // Mostly nothing of an order or a delivery is near, and that is all.
    const isOf = (r: Row) => !r.returnAgainst && !isTyped(r);
    const posted = await postedOf(fyo, schemaName, parties, near);
    const may = new Set(
      [...posted, ...own].filter(isOf).map((r) => text(r.party))
    );
    const asked = parties.filter((p) => always || may.has(p));
    if (!asked.length) return none;
    const isAsked = (r: Row) => asked.includes(text(r.party));
    // Of any day: a delivery whose invoice isn't read would look open.
    const all = async (of: string, more: Row[]) =>
      papersOf(
        fyo,
        of,
        [...(await postedOf(fyo, of, asked)), ...more.filter(isAsked)],
        tracked
      );
    const invoices = await all(schemaName, own);
    const deliveries = await all(delivery, await drafts(delivery, also));
    for (const p of asked)
      none.set(p, {
        invoices: invoices.get(p) ?? [],
        deliveries: deliveries.get(p) ?? [],
      });
    return none;
  };
  let papers: Promise<Map<string, Papers>> | null = null;
  return async (
    doc: Doc,
    also: string[]
  ): Promise<{ found: InvoicedAgain[]; open: InvoicedAgain[] }> => {
    papers ??= read(also);
    const its = (await papers).get(text(doc.party));
    if (!its) return { found: [], open: [] };
    const row = doc as unknown as Row;
    const lines = (doc.items ?? []) as Doc[];
    const kept = await tracked(lines.map((l) => text(l.item)));
    const others = {
      ...its,
      invoices: its.invoices.filter((p) => p.name !== doc.name),
    };
    const draft = {
      day: dayOf(row),
      numbers: numbersOf(row),
      lines: lines
        .filter((l) => kept.has(text(l.item)))
        .map((l) => ({
          item: text(l.item),
          order: '',
          units: Number(l.quantity ?? 0),
          isFree: isFree(l),
        })),
    };
    const found = invoicedAgain(draft, others);
    const open = always ? notInvoiced(draft, others) : [];
    if (!found.length || !bought) return { found, open };
    // The control for the same bill names it already, or a person said no.
    const { controlFindings = [], controlFindingsDismissed = [] } =
      await withControlFindings(fyo, { schemaName, name: text(doc.name) });
    const told = new Set(
      [...controlFindings, ...controlFindingsDismissed]
        .filter((f) => f.rule === DUPLICATE_BILL)
        .flatMap((f) => f.others)
    );
    return { found: found.filter((x) => !told.has(x.name)), open };
  };
}
const isFree = (l: Doc) =>
  Number((l.rate as { float?: number } | undefined)?.float ?? l.rate ?? 0) ===
  0;

type Reader = (doc: Doc) => Promise<MaybeTwiceView | null>;
/** For a batch's documents, or for one alone: reads the books once. */
export function invoicedAgainNotes(fyo: Fyo, items: Named[]): Reader {
  const of = (schemaName: string) =>
    items.filter((x) => x.schemaName === schemaName).map((x) => x.name);
  const readers = new Map<string, ReturnType<typeof readerOf>>();
  return async (doc) => {
    const { schemaName } = doc;
    if (!isAskedOf(doc)) return null;
    const reader =
      readers.get(schemaName) ?? readerOf(fyo, schemaName, of(schemaName));
    readers.set(schemaName, reader);
    const delivery =
      schemaName === PurchaseInvoice ? PurchaseReceipt : Shipment;
    return viewOf(schemaName, (await reader(doc, of(delivery))).found);
  };
}

const isAskedOf = (doc: Doc) =>
  (doc.schemaName === SalesInvoice || doc.schemaName === PurchaseInvoice) &&
  !doc.submitted &&
  !doc.cancelled &&
  isTyped(doc as unknown as Row);

function viewOf(
  schemaName: string,
  found: InvoicedAgain[]
): MaybeTwiceView | null {
  if (!found.length) return null;
  const bought = schemaName === PurchaseInvoice;
  const { fact, todo } = INVOICED_AGAIN[bought ? 'purchase' : 'sale'];
  const rest = found.slice(NAMED).map(({ name, date }) => ({ name, date }));
  return {
    of: bought ? PurchaseInvoice : SalesInvoice,
    count: found.length,
    documents: found.slice(0, NAMED).map(({ name, date, goods }) => {
      const said = fillReturnWords(fact, {
        name,
        date: dayWords(date),
        items: goodsIn(goods),
      });
      return {
        name,
        date,
        items: goods.map((g) => g.item),
        words: {
          en: `${said.en} ${todo.en}`,
          vi: `${said.vi} ${todo.vi}`,
          pl: `${said.pl} ${todo.pl}`,
        },
        fact: said,
      };
    }),
    ...(rest.length ? { others: rest } : {}),
  };
}

/** "Chair (4), Table (2)". */
function goodsIn(goods: InvoicedAgain['goods']): HouseholdWords {
  const each = goods.map(({ item, units }) =>
    fillReturnWords(
      { en: '{item} ({n})', vi: '{item} ({n})', pl: '{item} ({n})' },
      { item, n: numberIn(units) }
    )
  );
  const join = (lang: keyof HouseholdWords) =>
    each.map((w) => w[lang]).join(', ');
  return { en: join('en'), vi: join('vi'), pl: join('pl') };
}

export const invoicedAgainNote = (doc: Doc) =>
  invoicedAgainNotes(doc.fyo, [
    { schemaName: doc.schemaName, name: text(doc.name) },
  ])(doc);

/**
 * For the answer that drafted it, and no page: the question, with what to do
 * after it. And for a sale, shipments with these goods that no invoice has:
 * the figure is right, but made from the shipment it would be linked to it.
 */
export async function invoicedAgainField(doc: Doc) {
  if (!isAskedOf(doc)) return {};
  const { schemaName } = doc;
  const isSale = schemaName === SalesInvoice;
  const read = readerOf(doc.fyo, schemaName, [text(doc.name)], isSale);
  const { found, open } = await read(doc, []);
  const its = viewOf(schemaName, found);
  if (!its)
    return open.length
      ? {
          notInvoicedYet: {
            shipments: open.slice(0, NAMED),
            ...(open.length > NAMED ? { more: open.length - NAMED } : {}),
            ifSame:
              'These shipments to the same customer have goods of this draft, and no invoice. If it is for one of them, discard_draft this draft and make it with draft_invoice_from_shipment, so that the two are linked. Otherwise go on. No question for the Human.',
          },
        }
      : {};
  const invoices = its.documents.map(({ fact: _, ...x }) => x);
  const names = [...invoices, ...(its.others ?? [])]
    .map((x) => x.name)
    .join(' and ');
  return {
    maybeInvoiced: {
      count: its.count,
      invoices,
      ifSame: `Look at the order, its ${
        isSale ? 'shipments' : "goods receipts and the supplier's invoice"
      } first. Then ask the Human whether ${names} ${
        its.count > 1 ? 'together have' : 'has'
      } the goods of this draft already, and wait for the answer before request_approval. All of them: discard_draft this draft. Some of them: ${
        isSale
          ? 'keep only the units still to be invoiced (update_draft_invoice)'
          : "compare both with the supplier's invoice before you change this draft"
      }. A separate transaction: go on. Pacioli doesn't store the answer: don't ask the Human the same again.`,
    },
  };
}
