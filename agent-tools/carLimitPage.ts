/**
 * Issue 381: what the VAT return's page needs to ask the owner about a car
 * over the limit, beside the return itself (view `vat-return`). Reads only,
 * and only for a return with such a bill; the answer goes through
 * carLimitOwner.ts, which checks everything again.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { filingPeriods, savedFiling } from 'models/taxFilingChoices';
import { CAR_LIMIT } from './carLimit';
import { unsaidIn37 } from './carLimitOwner';
import type { CarLimitOnBill, PeriodCars } from './carLimitReturn';
import { above } from './contractorTaxPaid';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { AgentCallStore } from './store';
import { vatPeriod } from './tools/taxPeriod';
import { getVatReturnTool } from './tools/vatReturn';

export interface CarLimitPageBill {
  bill: string;
  /** The bill's own return; its answer is given and changed there. */
  period: string;
  here: boolean;
  /** Its lines over the limit, in đồng; none is: all on fixed assets. */
  lines: {
    line: string;
    item: string;
    quantity: number;
    net: string;
    vat: string;
    /** In percent. */
    rate: number;
  }[];
  /** One car's price can be on several of its lines. */
  severalLines: boolean;
  /** What debit notes in the same period take off its price; null: none. */
  notes: string | null;
  /** Its period is over, so the return can have been filed. */
  ended: boolean;
  /** [41] as it would be with all of this VAT in [25]. */
  credit: string;
  /** The company owes tax on it itself: its price is for the accountant. */
  owed: boolean;
  /** The later returns that have begun, the oldest first. */
  later: string[];
  /**
   * For [37] of a return that can be filed, and the owner hasn't said if it has
   * it: asked before the answer is changed or taken back.
   */
  unsaid37: { period: string; amount: string } | null;
  car: CarLimitOnBill | null;
}

export interface CarLimitPage {
  bills: CarLimitPageBill[];
}

interface ReturnRead {
  period: string;
  indicators: { id: string; value: unknown }[];
  issues: { code: string; documents?: string[]; amount?: unknown }[];
  carLimit?: CarLimitOnBill[];
}

export async function carLimitPage(
  fyo: Fyo,
  period: string,
  ret: ReturnRead
): Promise<CarLimitPage | null> {
  const asked =
    ret.issues.find((i) => i.code === 'BILLS_CAR_LIMIT')?.documents ?? [];
  const cars = new Map((ret.carLimit ?? []).map((c) => [c.bill, c]));
  const names = [...new Set([...asked, ...cars.keys()])].sort();
  if (!names.length) return null;
  let seen: PeriodCars = { documents: [], rateOf: () => null };
  await getVatReturnTool.run(
    { fyo, store: new AgentCallStore(fyo) },
    { period },
    (x) => {
      seen = x;
    }
  );
  const today = await companyToday(fyo);
  const { stretches } = await savedFiling(fyo);
  const u = (id: string): Units =>
    parseUnits(String(ret.indicators.find((i) => i.id === id)?.value ?? 0)) ??
    ZERO;
  // Older VAT still unpaid makes [22] from the books too low, and [43] with it.
  const older = ret.issues.find((i) => i.code === 'UNPAID_VAT_IN_22')?.amount;
  const net = u('41') - u('40') + (parseUnits(String(older ?? 0)) ?? ZERO);
  const bills = names.map((bill): CarLimitPageBill => {
    const car = cars.get(bill) ?? null;
    const own = seen.documents.find((d) => d.document === bill && !d.isReturn);
    const at = car?.period ?? period;
    const all = own?.lines ?? [];
    const over = all.filter((l) => l.net > CAR_LIMIT);
    const known = own ? car?.counts ?? [] : [];
    // On another return, a debit note is asked about by itself (`car.notes`).
    const notes = own
      ? seen.documents.filter((d) => d.isReturn && d.bill === bill)
      : [];
    // What the answer took off this return's [25] was in it when it was filed.
    const off = known.length ? parseUnits(car!.off25)! : ZERO;
    const unsaid = car && !car.ended ? unsaidIn37(car.counts, today) : [];
    return {
      bill,
      period: at,
      here: !!own,
      lines: (over.length ? over : all).map(
        ({ line, item, quantity, net, vat, rate }) => ({
          line,
          item,
          quantity,
          net: formatUnits(net),
          vat: formatUnits(vat),
          rate,
        })
      ),
      severalLines: all.length > 1,
      notes: notes.length
        ? formatUnits(notes.reduce((n, d) => n - d.net, ZERO))
        : null,
      ended: today > vatPeriod(at).toDate,
      credit: formatUnits(above(net + off)),
      owed: !!own?.owed,
      later: laterPeriods(at, today, stretches),
      unsaid37: unsaid.length
        ? {
            period: unsaid[0].period,
            amount: formatUnits(
              unsaid.reduce((n, c) => n + parseUnits(c.amount)!, ZERO)
            ),
          }
        : null,
      car,
    };
  });
  return { bills };
}

/** The returns after this one, up to the one of today. */
function laterPeriods(
  period: string,
  today: string,
  stretches: Parameters<typeof filingPeriods>[0]
): string[] {
  const { toDate } = vatPeriod(period);
  const next = new Date(`${toDate}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const from = next.toISOString().slice(0, 7);
  const to = today.slice(0, 7);
  if (from > to) return [];
  const all = filingPeriods(
    stretches.length
      ? stretches
      : [{ from: '0000-01', months: period.includes('Q') ? 3 : 1 }],
    from,
    to
  );
  return all.map((p) =>
    p.months === 1
      ? p.from
      : `${p.from.slice(0, 4)}-Q${Math.ceil(Number(p.from.slice(5)) / 3)}`
  );
}
