/**
 * Goods that are invoiced first and shipped later, around the day a VAT rate
 * changes in Vietnam. When such a sale was approved, no shipment showed the
 * day its goods would leave, so nobody could be asked. The answer that posts
 * the shipment says it: about fuel (fuelVat.ts) and about 8 % (vatCut.ts); and
 * Month end does (vatShippedLater.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ShipmentDays, shipmentDays } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';

/**
 * A posted shipment shows when goods left. What normally counts is when they
 * became the buyer's (Decree 254/2026 Art. 9(1)), and the VAT law names the
 * day of the invoice too (Art. 8(1)(a)). So people are asked.
 */
export const WHEN_PASSED: Words = {
  en: 'When did the buyer take ownership or get the right to use each delivery? Check the invoice date and VAT for each part before approving. If an invoice has already been issued, ask your accountant first.',
  vi: 'Bên mua nhận quyền sở hữu hoặc quyền sử dụng hàng hóa của từng đợt giao vào ngày nào? Hãy kiểm tra ngày hóa đơn và thuế GTGT cho từng đợt trước khi duyệt. Nếu đã xuất hóa đơn, hãy hỏi kế toán trước.',
  pl: 'Kiedy nabywca uzyskał własność towaru lub prawo do korzystania z niego przy każdej dostawie? Przed zatwierdzeniem sprawdź datę faktury i VAT dla każdej części. Jeśli fakturę już wystawiono, najpierw zapytaj księgowego.',
};

/** Instead of 10 %, to a company that pays VAT as a share of its revenue. */
export const ON_REVENUE: Words = {
  en: 'You pay VAT on revenue. Ask your accountant whether the reduction in your percentage still applies to this delivery.',
  vi: 'Bạn nộp thuế GTGT theo tỷ lệ trên doanh thu. Hãy hỏi kế toán xem mức giảm tỷ lệ này có còn áp dụng cho lần giao hàng này không.',
  pl: 'Płacisz VAT od przychodu. Zapytaj księgowego, czy do tej dostawy nadal stosuje się obniżony procent przychodu przy obliczaniu VAT.',
};

/** Beside 10 %, while nobody has said how the company pays VAT. */
export const IF_ON_REVENUE: Words = {
  en: ' Do you pay VAT on revenue? Then ask your accountant whether the reduction in your percentage still applies instead.',
  vi: ' Bạn nộp thuế GTGT theo tỷ lệ trên doanh thu? Khi đó hãy hỏi kế toán xem mức giảm tỷ lệ này có còn áp dụng không.',
  pl: ' Płacisz VAT od przychodu? Wtedy zapytaj księgowego, czy do tej dostawy nadal stosuje się obniżony procent przychodu przy obliczaniu VAT.',
};

/** For the agent, about what is posted: who checks what before a change. */
export const CHECK_FIRST =
  'their accountant has to check the transfer date, any invoice already issued and any return already filed before anything is changed. If an invoice that the customer has already is confirmed to be wrong, it must be corrected itself: changing the books alone doesn’t correct it. Change nothing before they answer.';

/** `{ invoices, message }` of an answer that posted a shipment. */
export interface InvoicedBefore {
  invoices: { name: string; lines: number[] }[];
  message: string;
}

/** A posted sale, and its lines whose goods left on `day`, after `through`. */
export interface LeftAfter {
  sale: Doc;
  /** The sale's own. */
  date: string;
  day: string;
  through: string;
  /** `isPart`: some of the line had left in time. */
  lines: { line: number; item: string; isPart: boolean }[];
}

/** The posted sales that a shipment delivers: its own, or its order lines'. */
export async function salesShipped(
  shipment: Doc
): Promise<{ sale: Doc; isDelivered: (row: Doc) => boolean }[]> {
  const { fyo } = shipment;
  const items = (shipment.items ?? []) as Doc[];
  const names = new Set<string>();
  if (shipment.backReference) names.add(String(shipment.backReference));
  const lines = items.flatMap((row) =>
    row.orderItem ? [String(row.orderItem)] : []
  );
  if (lines.length) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['parent'],
      filters: { orderItem: ['in', lines] } as never,
    })) as { parent: string }[];
    for (const r of rows) names.add(String(r.parent));
  }
  const out = [];
  for (const name of [...names].sort()) {
    if (!(await fyo.db.exists(ModelNameEnum.SalesInvoice, name))) continue;
    const sale = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    });
    if (!sale.submitted || sale.cancelled || sale.isReturn) continue;
    out.push({
      sale,
      isDelivered: (row: Doc) =>
        items.some((x) =>
          row.orderItem ? x.orderItem === row.orderItem : x.item === row.item
        ),
    });
  }
  return out;
}

type Moved = { date?: string; item?: string; quantity?: number };

/**
 * When a posted sale's line left on the shipments made from the sale itself.
 * The others are read by its order's lines (vatCut.ts `shipmentDays`).
 */
async function leftOnItsOwn(
  sale: Doc,
  row: Doc
): Promise<Pick<ShipmentDays, 'first' | 'last' | 'leftBy'> | null> {
  const { fyo } = sale;
  if (!sale.submitted || sale.backReference || row.orderItem) return null;
  const made = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: {
      backReference: String(sale.name),
      submitted: true,
      cancelled: false,
    },
  })) as (Moved & { name: string; returnAgainst?: string })[];
  const left: { day: string; quantity: number }[] = [];
  for (const s of made) {
    const day = storedCalendarDate(s.date);
    if (!day || s.returnAgainst) continue;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
      fields: ['quantity'],
      filters: { parent: s.name, item: String(row.item) },
    })) as Moved[];
    const quantity = rows.reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
    if (quantity > 0) left.push({ day, quantity });
  }
  if (!left.length) return null;
  const days = left.map((l) => l.day).sort();
  return {
    first: days[0],
    last: days[days.length - 1],
    leftBy: (by) =>
      left.reduce((sum, l) => sum + (l.day <= by ? l.quantity : 0), 0),
  };
}

/** When a sale's line left, whichever its shipments were made from. */
export const saleLineLeft = async (
  fyo: Fyo,
  sale: Doc,
  row: Doc,
  /** The day somebody gave, for units that no shipment shows. */
  stated?: string | null
): Promise<Pick<ShipmentDays, 'first' | 'last' | 'leftBy'>> =>
  (await leftOnItsOwn(sale, row)) ??
  (await shipmentDays(fyo, sale, row, stated));

type Row = Record<string, unknown>;

/**
 * Whether a posted sale still bills more of a line's order line, or of its item
 * when it has no order, than the buyer kept of what left by `through`: less what
 * its posted credit notes took off. A credit note doesn't say which of the
 * sale's lines it is for, nor whether for goods that left or that never did:
 * its goods return does.
 */
export async function billsMoreThanLeft(
  sale: Doc,
  row: Doc,
  inTime: number,
  through: string
): Promise<boolean> {
  const { fyo } = sale;
  const isSame = (r: Row) =>
    row.orderItem ? r.orderItem === row.orderItem : r.item === row.item;
  const units = (rows: Row[]) =>
    rows.filter(isSame).reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
  const billed = units(
    ((sale.items ?? []) as Doc[]).map((r) => ({
      ...{ item: r.item, orderItem: r.orderItem, quantity: r.quantity },
    }))
  );
  const notes = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: {
      returnAgainst: String(sale.name),
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  if (!notes.length) return billed > inTime + 1e-6;
  const credited = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['item', 'orderItem', 'quantity'],
    filters: { parent: ['in', notes.map((n) => n.name)] },
  })) as Row[];
  // A credit note's quantities are negative.
  const off = -units(credited);
  const own = notes.map((n) => n.name);
  const back = Math.min(off, await cameBack(sale, row, own, through));
  return billed - off > Math.max(0, inTime - back) + 1e-6;
}

/** Units of what left by `through` that came back, not for another sale. */
async function cameBack(
  sale: Doc,
  row: Doc,
  notes: string[],
  through: string
): Promise<number> {
  const { fyo } = sale;
  const { Shipment, ShipmentItem, SalesInvoice } = ModelNameEnum;
  const read = async (schemaName: string, fields: string[], filters: Row) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: filters as never,
    })) as Row[];
  const from = new Set<unknown>(
    (await read(Shipment, ['name'], { backReference: String(sale.name) })).map(
      (s) => s.name
    )
  );
  if (sale.backReference) from.add(sale.backReference);
  if (row.orderItem)
    for (const r of await read(ShipmentItem, ['parent'], {
      orderItem: String(row.orderItem),
    }))
      from.add(r.parent);
  const left = (
    await read(Shipment, ['name', 'date', 'returnAgainst'], {
      ...{ name: ['in', [...from]], submitted: true, cancelled: false },
    })
  ).filter((s) => {
    const day = storedCalendarDate(s.date as string);
    return !s.returnAgainst && day && day <= through;
  });
  // A credit note's own return counts from its draft on.
  const returns = (
    await read(Shipment, ['name', 'backReference', 'submitted'], {
      ...{ returnAgainst: ['in', left.map((s) => s.name)], cancelled: false },
    })
  ).filter(
    (r) => Number(r.submitted) || notes.includes(String(r.backReference))
  );
  if (!returns.length) return 0;
  const ofOthers = (
    await read(SalesInvoice, ['name', 'returnAgainst'], {
      name: ['in', returns.map((r) => String(r.backReference ?? ''))],
    })
  )
    .filter((n) => n.returnAgainst && n.returnAgainst !== sale.name)
    .map((n) => n.name);
  const names = returns
    .filter((r) => !ofOthers.includes(r.backReference))
    .map((r) => r.name);
  const rows = await read(ShipmentItem, ['item', 'orderItem', 'quantity'], {
    parent: ['in', names],
  });
  return rows
    .filter((r) =>
      row.orderItem && r.orderItem
        ? r.orderItem === row.orderItem
        : r.item === row.item
    )
    .reduce((sum, r) => sum + Math.abs(Number(r.quantity ?? 0)), 0);
}
