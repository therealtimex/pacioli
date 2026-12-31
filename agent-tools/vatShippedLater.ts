/**
 * Issues 258 and 462: posted sales dated up to 31/12/2026 at 8 % VAT, or
 * without VAT as fuel had until then, whose goods left after that day. The answer that posts such a
 * shipment says it once; Month end of the period in which the rate ended names
 * them all, also those shipped before Pacioli said anything.
 *
 * Which sale and which line is decided where the shipment's answer has it
 * (vatCutInvoicedBefore.ts, fuelVat.ts), one rule for both. Here the shipments
 * that can matter are picked, so that only their documents are read whole.
 * Not a part of goodsAcrossYearEnd.ts: the rate ends on its day whatever the
 * financial year is. Read-only: no figure, and `ready` stays as it is.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ownCutTemplates } from 'models/regionalModels/vn/ownSalesTax';
import { isVatCutTemplate, vatCutSpans } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { VN_FUEL_VAT_RELIEF } from 'regional/vnFuelVat';
import {
  FUEL_QUESTION,
  fuelInvoicedBefore,
  fuelRule,
  WITHOUT_VAT,
} from './fuelVat';
import { ON_REVENUE } from './invoicedBefore';
import { dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import {
  cutShippedLaterWords,
  fuelShippedLaterWords,
  shippedLaterLine,
} from './vatShippedLaterWords';
import type { ShippedLater } from './vatShippedLaterWords';
import { cutInvoicedBefore } from './vatCutInvoicedBefore';
import type { VatShippedLaterView } from './viewTypes';

const { Shipment, ShipmentItem, SalesInvoice, SalesInvoiceItem } =
  ModelNameEnum;
const text = (v: unknown) => String(v ?? '');

/**
 * The posted shipments after `day` that deliver a posted sale dated by then
 * with a line whose tax `matters`, the first shipped first.
 */
async function shipmentsAfter(
  fyo: Fyo,
  day: string,
  matters: (tax: string) => boolean
): Promise<string[]> {
  const moved = (
    (await fyo.db.getAllRaw(Shipment, {
      fields: ['name', 'date', 'backReference', 'returnAgainst'],
      filters: { submitted: true, cancelled: false, date: ['>', day] },
    })) as Row[]
  ).filter((r) => !r.returnAgainst && dayOf(r) > day);
  if (!moved.length) return [];
  const names = moved.map((r) => text(r.name));
  const rows = await inParts(
    fyo,
    ShipmentItem,
    ['parent', 'orderItem'],
    'parent',
    names
  );
  const FIELDS = ['parent', 'orderItem', 'tax'];
  const billed = [
    ...(await inParts(
      fyo,
      SalesInvoiceItem,
      FIELDS,
      'orderItem',
      rows.map((r) => text(r.orderItem))
    )),
    ...(await inParts(
      fyo,
      SalesInvoiceItem,
      FIELDS,
      'parent',
      moved.map((r) => text(r.backReference))
    )),
  ].filter((r) => matters(text(r.tax)));
  const sales = new Set(
    (
      await inParts(
        fyo,
        SalesInvoice,
        ['name', 'date', 'returnAgainst', 'submitted', 'cancelled'],
        'name',
        billed.map((r) => text(r.parent))
      )
    )
      .filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) <= day)
      .map((r) => text(r.name))
  );
  const its = billed.filter((r) => sales.has(text(r.parent)));
  const orderItems = new Set(its.map((r) => text(r.orderItem)).filter(Boolean));
  const from = new Set(
    rows
      .filter((r) => orderItems.has(text(r.orderItem)))
      .map((r) => text(r.parent))
  );
  return moved
    .filter((r) => from.has(text(r.name)) || sales.has(text(r.backReference)))
    .sort(
      (a, b) =>
        dayOf(a).localeCompare(dayOf(b)) || byNumber(text(a.name), text(b.name))
    )
    .map((r) => text(r.name));
}

const byNumber = (a: string, b: string) =>
  a.localeCompare(b, 'en', { numeric: true });

/** Puts what each shipment shows together, by sale. */
function bySale() {
  const sales = new Map<string, ShippedLater>();
  return {
    add(one: Omit<ShippedLater, 'shipments'>, shipment: string, date: string) {
      const its = sales.get(one.name) ?? { ...one, lines: [], shipments: [] };
      for (const l of one.lines)
        if (!its.lines.some((x) => x.line === l.line)) its.lines.push(l);
      its.lines.sort((a, b) => a.line - b.line);
      its.shipments.push({ name: shipment, date });
      sales.set(one.name, its);
    },
    view(words: VatShippedLaterView['words'], limit: number) {
      const all = [...sales.values()].sort(
        (a, b) => a.date.localeCompare(b.date) || byNumber(a.name, b.name)
      );
      return {
        count: all.length,
        invoices: all.slice(0, limit).map(({ name, lines, shipments }) => ({
          name,
          lines: lines.map((l) => l.line),
          shipments: shipments.map((s) => s.name),
        })),
        lines: all.slice(0, limit).map(shippedLaterLine),
        words,
      };
    },
    has: () => sales.size > 0,
  };
}

/** For a period's Month end; each absent with none. */
export async function vatShippedLater(
  fyo: Fyo,
  period: { fromDate: string; toDate: string },
  limit = Infinity
): Promise<{
  vatCutShippedLater?: VatShippedLaterView;
  fuelShippedLater?: VatShippedLaterView;
}> {
  if (!isVietnamCompany(fyo)) return {};
  const isIn = (day: string) => day >= period.fromDate && day <= period.toDate;
  const out: Awaited<ReturnType<typeof vatShippedLater>> = {};
  const doc = (name: string) =>
    fyo.doc.getDoc(Shipment, name, { skipDocumentCache: true });

  const spans = await vatCutSpans(fyo);
  // One that goes on in another has no such shipment: `cutInvoicedBefore`.
  const ended = spans.find((s) => isIn(s.through));
  if (ended) {
    const own = await ownCutTemplates(
      fyo,
      (
        (await fyo.db.getAllRaw(ModelNameEnum.Tax, {
          fields: ['name'],
        })) as Row[]
      ).map((r) => r.name)
    );
    const found = bySale();
    const ways = new Set<boolean | null>();
    for (const name of await shipmentsAfter(
      fyo,
      ended.through,
      (tax) => isVatCutTemplate(tax) || own.has(tax)
    ))
      for (const x of await cutInvoicedBefore(await doc(name)))
        if (x.through === ended.through) {
          ways.add(x.onRevenue);
          found.add(
            {
              ...{ kind: 'cut', name: text(x.sale.name), date: x.date },
              ...{ party: text(x.sale.party), lines: x.lines },
              through: x.through,
            },
            name,
            x.day
          );
        }
    if (found.has())
      out.vatCutShippedLater = found.view(
        cutShippedLaterWords(
          ended.through,
          ended.basis,
          // Not said, or changed between two of them: it is asked.
          !ways.has(true) && !ways.has(null)
            ? undefined
            : ways.size === 1 && ways.has(true)
            ? ON_REVENUE
            : null
        ),
        limit
      );
  }

  const { through } = VN_FUEL_VAT_RELIEF;
  if (isIn(through)) {
    const found = bySale();
    let vatUnknown = false;
    for (const name of await shipmentsAfter(fyo, through, (tax) =>
      WITHOUT_VAT.includes(tax)
    ))
      for (const { sale, day, reading } of await fuelInvoicedBefore(
        await doc(name)
      )) {
        vatUnknown ||= reading.vatUnknown;
        found.add(
          {
            ...{ kind: 'fuel', name: text(sale.name) },
            ...{ date: reading.before ?? dayOf({ date: sale.date }) },
            ...{ party: text(sale.party), through },
            lines: reading.lines.map(({ line, item, delivered }) => ({
              ...{ line, item, isPart: delivered === 'part' },
            })),
          },
          name,
          day
        );
      }
    if (found.has())
      out.fuelShippedLater = found.view(
        fuelShippedLaterWords(
          through,
          { question: FUEL_QUESTION, rule: fuelRule() },
          !vatUnknown
        ),
        limit
      );
  }
  return out;
}
