/**
 * Documents entered after the return for their period was filed, for goods or
 * services from before the company began to deduct VAT. A later return names
 * their VAT for [38] or [37] like any other, but as we read the law it belongs
 * on neither: the period's own return says so (issues 336 and 450), and that
 * one is filed. So it is said beside the amount too. No figure changes.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import { deductingSince } from '../boughtBeforeDeduction';
import { least } from '../contractorTaxPaid';
import { parseUnits, Units, ZERO } from '../decimal';
import {
  acrossOf,
  dayOf,
  INVOICE,
  inParts,
  isLive,
  onRevenueOf,
  Row,
} from '../salesAcrossPeriods';
import { vatPeriod } from '../tools/taxPeriod';
import type { FiledLater, LateItem } from './filedLater';

const { PurchaseInvoice, SalesInvoice } = ModelNameEnum;
/** One dong: the lists are rounded to it. */
const DONG = parseUnits(1) ?? ZERO;

export interface LateBeforeChange {
  way: LateItem['way'];
  /** The day on which the company began to deduct VAT. */
  since: string;
  documents: string[];
  /** Of what is named for the period; not said where a part isn't sure. */
  vat?: Units;
  /** The period whose page asks what a late bill's VAT was for. */
  asksOn?: string;
}

/** A bill for [38] or a sale for [37]; a note goes the other way. */
const KINDS = [
  { way: 'favour', schemaName: PurchaseInvoice },
  { way: 'against', schemaName: SalesInvoice },
] as const;

/**
 * What of an item is from before the change. Null where that isn't sure: a
 * filed return has a part of it, or had something without saying of which.
 */
function sureOf({ vat, left, on }: LateItem, before: Units): Units | null {
  const isWhole = !on.length && left === vat;
  if (isWhole) return least(left, before);
  // All of it is from before, so what is left is as well.
  const elsewhere = on.reduce((n, x) => n + x.vat, ZERO);
  return vat - elsewhere === left && before + DONG >= vat ? left : null;
}

async function ofPeriod(
  fyo: Fyo,
  later: FiledLater,
  about: { accounts: Set<string>; not: Set<string> }
): Promise<LateBeforeChange[]> {
  const items = KINDS.map(({ way, schemaName }) => ({
    ...{ way, schemaName },
    its: new Map(
      later.items
        .filter(
          (x) =>
            x.way === way && x.left > ZERO && x.of.startsWith(`${schemaName}/`)
        )
        .map((x) => [x.of.slice(schemaName.length + 1), x])
    ),
  })).filter(({ its }) => its.size);
  if (!items.length) return [];
  const since = await deductingSince(fyo, vatPeriod(later.period).toDate);
  if (!since) return [];
  const found: LateBeforeChange[] = [];
  for (const { way, schemaName, its } of items) {
    const rows = (
      await inParts(fyo, schemaName, INVOICE, 'name', its.keys())
    ).filter((r: Row) => isLive(r) && !r.returnAgainst && dayOf(r) >= since);
    const before =
      schemaName === SalesInvoice
        ? await onRevenueOf(fyo, rows, dayBefore(since))
        : await acrossOf(
            fyo,
            rows.filter((r) => !about.not.has(String(r.party ?? ''))),
            null,
            dayBefore(since),
            { accounts: about.accounts }
          );
    if (!before.length) continue;
    const sure = before.map((x) => {
      const item = its.get(x.name);
      return item ? sureOf(item, parseUnits(x.vat) ?? ZERO) : null;
    });
    const vat = sure.reduce<Units>((n, x) => n + (x ?? ZERO), ZERO);
    found.push({
      ...{ way, since },
      documents: before
        .map((x) => x.name)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      ...(sure.includes(null) ? {} : { vat }),
    });
  }
  return found;
}

/** The same periods, each with what of it is from before the change. */
export async function withBeforeChange(
  fyo: Fyo,
  later: FiledLater[],
  about: {
    /** Where the VAT that the return deducts is. */
    accounts: Set<string>;
    /** Contractors, whose own VAT has sentences of its own. */
    not: Set<string>;
    /** The first open period after this one that is over, if there is one. */
    nextOpen: (period: string) => string | undefined;
  }
): Promise<FiledLater[]> {
  const out: FiledLater[] = [];
  for (const x of later) {
    const asksOn = about.nextOpen(x.period);
    const beforeChange = (await ofPeriod(fyo, x, about)).map((b) =>
      b.way === 'favour' && asksOn ? { ...b, asksOn } : b
    );
    out.push(beforeChange.length ? { ...x, beforeChange } : x);
  }
  return out;
}
