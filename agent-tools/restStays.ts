/**
 * Issue 440: what the owner reads where an amount of a goods return can stay
 * on the cost of goods sold (models/inventory/restStays.ts): beside a
 * customer's return, beside the cancel of a sale, and at Month end. Read live,
 * not signed. It stops nothing.
 */
import type { Fyo } from 'fyo';
import { customerReturnsWrongWay } from 'models/inventory/customerReturnsWrongWay';
import { restsThatStay } from 'models/inventory/restStays';
import type { RestStays } from 'models/inventory/restStays';
import { worthsOutside } from 'models/inventory/worthOutside';
import type { WorthOutside } from 'models/inventory/worthOutside';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import { amountIn } from './lateBills';
import {
  REST_STAYS,
  REST_STAYS_LINE,
  WORTH_OUTSIDE,
  WORTH_OUTSIDE_LINE,
  WRONG_WAY_LINE,
  wrongWayWords,
} from './restStaysWords';
import type { RestStaysView } from './viewTypes';

const view = (fyo: Fyo, all: RestStays[]): RestStaysView | null =>
  all.length
    ? {
        lines: all.map(({ item, documents, most, way }) =>
          fillReturnWords(REST_STAYS_LINE[way], {
            item,
            documents: documents.join(', '),
            amount: amountIn(fyo, most),
          })
        ),
        words: REST_STAYS,
      }
    : null;

/** Issue 443: goods returns that left the stock a wrong value. */
function outsideView(fyo: Fyo, all: WorthOutside[]): RestStaysView | null {
  const lines = all.map(({ item, document, units, value, from, to }) => {
    const way = !units ? 'none' : from.eq(to) ? 'one' : 'several';
    return fillReturnWords(WORTH_OUTSIDE_LINE[way], {
      item,
      document,
      units: String(units),
      value: amountIn(fyo, value),
      from: amountIn(fyo, from.mul(units)),
      to: amountIn(fyo, to.mul(units)),
    });
  });
  return lines.length ? { lines, words: WORTH_OUTSIDE } : null;
}

/** Issue 451: customers' returns that an earlier version posted wrongly. */
async function wrongWayView(
  fyo: Fyo,
  toDate: string
): Promise<RestStaysView | null> {
  const its = await customerReturnsWrongWay(fyo, toDate);
  if (!its) return null;
  const way = its.isExact ? 'exact' : 'unsure';
  return {
    lines: its.returns.map(({ document, items, amount }) =>
      fillReturnWords(WRONG_WAY_LINE[way], {
        document,
        items: items.join(', '),
        amount: amountIn(fyo, amount),
      })
    ),
    words: wrongWayWords(way, its.returns.length > 1),
  };
}

/** At Month end, on `toDate`: each only where there is one. */
export async function restsOn(
  fyo: Fyo,
  toDate: string
): Promise<{
  restStays?: RestStaysView;
  worthOutside?: RestStaysView;
  returnsWrongWay?: RestStaysView;
}> {
  const outside = await worthsOutside(fyo, { toDate });
  // Each item once: a value that is known to be off, before what can be.
  const stays = (await restsThatStay(fyo, { toDate })).filter(
    (r) => !outside.some((w) => w.item === r.item)
  );
  const restStays = view(fyo, stays);
  const worthOutside = outsideView(fyo, outside);
  const returnsWrongWay = await wrongWayView(fyo, toDate);
  return {
    ...(restStays ? { restStays } : {}),
    ...(worthOutside ? { worthOutside } : {}),
    ...(returnsWrongWay ? { returnsWrongWay } : {}),
  };
}

/** Beside a customer's return that waits, or the cancel of a sale. */
export async function withRestStays(
  fyo: Fyo,
  approval: { schemaName: string; name: string; action?: string }
): Promise<{ restStays?: RestStaysView }> {
  const { Shipment } = ModelNameEnum;
  if (approval.schemaName !== Shipment) return {};
  const [doc] = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'returnAgainst', 'submitted', 'cancelled'],
    filters: { name: approval.name },
  })) as Record<string, string | number | null>[];
  if (!doc || Number(doc.cancelled)) return {};
  const isCancel = approval.action === 'cancel';
  if (isCancel ? doc.returnAgainst : !doc.returnAgainst || doc.submitted)
    return {};
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
    fields: ['item'],
    filters: { parent: approval.name },
  })) as { item: string }[];
  const sale = String(isCancel ? doc.name : doc.returnAgainst);
  const its = (await restsThatStay(fyo, { sale })).filter((r) =>
    rows.some((l) => l.item === r.item)
  );
  const restStays = view(fyo, its);
  return restStays ? { restStays } : {};
}
