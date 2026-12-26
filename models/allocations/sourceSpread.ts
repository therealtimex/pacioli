/**
 * Issue 319: a schedule beside the document it spreads.
 *
 * - `sourceSpread`: what the source has on the account (posted, less its
 *   returns), and what its schedules together take of it. More than it has is
 *   only in older files: a new schedule can't go past it
 *   (create_allocation_schedule). Nothing is stopped for it; it is named.
 * - `withoutSchedule`: posted bills on an account for costs paid in advance,
 *   or invoices on one for income, that no schedule spreads, while the account holds more than its
 *   schedules explain. A reminder: they may have been spread by hand.
 *
 * Reads only.
 */
import type { Fyo } from 'fyo';
import { amountIn } from 'models/fixedAssets/reconciliation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import type { ScheduleRow } from './allocations';
import type { PageWords } from './returnedWords';

type Raw = Record<string, unknown>;
type Language = 'en' | 'vi' | 'pl';
const LANGUAGES: Language[] = ['en', 'vi', 'pl'];

export const inEach = (f: (l: Language) => string): PageWords => {
  const [en, vi, pl] = LANGUAGES.map(f);
  return { en, vi, pl };
};

/** What documents have on an account now, on its own side, by name. */
export async function postedOn(
  fyo: Fyo,
  on: { type: string; names?: string[]; account: string; prepaid: boolean }
): Promise<Map<string, Money>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: {
      referenceType: on.type,
      ...(on.names ? { referenceName: ['in', on.names] } : {}),
      account: on.account,
      reverted: false,
    },
  })) as Raw[];
  const out = new Map<string, Money>();
  for (const r of rows) {
    const net = fyo.pesa(String(r.debit ?? 0)).sub(String(r.credit ?? 0));
    const name = String(r.referenceName);
    out.set(
      name,
      (out.get(name) ?? fyo.pesa(0)).add(on.prepaid ? net : net.neg())
    );
  }
  return out;
}

export interface SourceSpread {
  source: { schemaName: string; name: string };
  account: string;
  /** What it posted there, less its returns. */
  has: Money;
  /** Something of it was returned, so `has` is less than it posted. */
  returned: boolean;
  /** What its schedules spread together. */
  spread: Money;
  schedules: string[];
  /** Earlier months were booked outside the schedules (openingDate). */
  partOutside: boolean;
  /** By how much they spread more than it has. */
  above: Money | null;
}

/** "With SCH-2, 14,000,000 are spread from PINV-1001, which has 12,000,000 on 242." */
export function aboveSourceWords(
  fyo: Fyo,
  x: SourceSpread,
  /** The schedule whose month is read; without it, all are named. */
  of?: string
): PageWords {
  const others = x.schedules.filter((s) => s !== of).join(', ');
  const a = (m: Money, l: Language) => amountIn(fyo, m, l);
  const { name } = x.source;
  if (!of)
    return inEach(
      (l) =>
        ({
          en: `${others} together spread ${a(
            x.spread,
            l
          )} from ${name}, which has ${a(x.has, l)} on ${x.account}.`,
          vi: `${others} cùng phân bổ tổng cộng ${a(
            x.spread,
            l
          )} từ ${name}, trong khi chứng từ này chỉ có ${a(x.has, l)} trên ${
            x.account
          }.`,
          pl: `${others} rozliczają razem ${a(
            x.spread,
            l
          )} z ${name}, z którego ${a(x.has, l)} jest na koncie ${x.account}.`,
        }[l])
    );
  return inEach(
    (l) =>
      ({
        en: `With ${others}, ${a(
          x.spread,
          l
        )} are spread from ${name}, which has ${a(x.has, l)} on ${x.account}.`,
        vi: `Cùng với ${others}, tổng cộng ${a(
          x.spread,
          l
        )} được phân bổ từ ${name}, trong khi chứng từ này chỉ có ${a(
          x.has,
          l
        )} trên ${x.account}.`,
        pl: `Razem z ${others} rozliczane jest ${a(
          x.spread,
          l
        )} z ${name}, z którego ${a(x.has, l)} jest na koncie ${x.account}.`,
      }[l])
  );
}

/** A bill, or an invoice on an account for income in advance. */
export interface BillWithoutSchedule {
  account: string;
  name: string;
  date: string;
  /** What it has on the account, less its returns. */
  amount: Money;
  words: PageWords;
}

/**
 * The latest bills first, until they explain what the account holds beyond
 * its schedules: older ones are taken to have been spread by hand.
 */
export async function sourcesWithoutSchedule(
  fyo: Fyo,
  type: ModelNameEnum.PurchaseInvoice | ModelNameEnum.SalesInvoice,
  asOf: string,
  /** Each account of that kind, with what no schedule explains. */
  accounts: { account: string; beyond: Money }[],
  schedules: Pick<ScheduleRow, 'sourceType' | 'sourceName' | 'balanceAccount'>[]
): Promise<BillWithoutSchedule[]> {
  const prepaid = type === ModelNameEnum.PurchaseInvoice;
  const out: BillWithoutSchedule[] = [];
  for (const { account, beyond } of accounts) {
    if (!beyond.isPositive()) continue;
    const posted = await postedOn(fyo, { type, account, prepaid });
    if (!posted.size) continue;
    const bills = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', 'returnAgainst'],
      filters: { name: ['in', [...posted.keys()]] },
    })) as Raw[];
    const has = new Map<string, Money>();
    for (const b of bills) {
      if ((storedCalendarDate(b.date as string) ?? '') > asOf) continue;
      const of = String(b.returnAgainst || b.name);
      has.set(
        of,
        (has.get(of) ?? fyo.pesa(0)).add(posted.get(String(b.name))!)
      );
    }
    const spread = new Set(
      schedules
        .filter((s) => s.sourceType === type && s.balanceAccount === account)
        .map((s) => s.sourceName)
    );
    let left = beyond;
    for (const b of bills
      .filter((x) => !x.returnAgainst && !spread.has(String(x.name)))
      .map((x) => ({
        name: String(x.name),
        date: storedCalendarDate(x.date as string) ?? '',
      }))
      .sort(
        (x, y) => y.date.localeCompare(x.date) || y.name.localeCompare(x.name)
      )) {
      const amount = has.get(b.name);
      if (!amount?.isPositive()) continue;
      if (!left.isPositive()) break;
      left = left.sub(amount);
      out.push({
        account,
        ...b,
        amount,
        words: inEach(
          (l) =>
            ({
              en: `${b.name} put ${amountIn(
                fyo,
                amount,
                l
              )} on ${account}, and no schedule spreads it. Tell your agent over which months to spread it, and to which ${
                prepaid ? 'cost' : 'income'
              } account. If you have spread part of it by hand, say how much is left.`,
              vi: `${b.name} đã ghi ${amountIn(
                fyo,
                amount,
                l
              )} vào ${account} nhưng chưa có lịch phân bổ. Hãy cho agent biết cần phân bổ vào những tháng nào và vào tài khoản ${
                prepaid ? 'chi phí' : 'doanh thu'
              } nào. Nếu bạn đã tự phân bổ một phần, hãy cho biết còn lại bao nhiêu.`,
              pl: `${b.name} ma ${amountIn(
                fyo,
                amount,
                l
              )} na koncie ${account}, ale żaden harmonogram tego nie rozlicza. Powiedz agentowi, na które miesiące i na jakie konto ${
                prepaid ? 'kosztów' : 'przychodów'
              } to rozłożyć. Jeśli część rozliczono już ręcznie, podaj, ile zostało.`,
            }[l])
        ),
      });
    }
  }
  return out;
}
