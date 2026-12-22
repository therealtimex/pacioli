/**
 * Task al1 (#255): the accounts for costs or income in advance that hold a
 * balance as at a date while no schedule compared with the ledger uses them.
 * Which accounts: advanceAccounts.ts, and any account a schedule brought in
 * with a later opening uses. Reads only.
 *
 * It is a reminder. Such a balance can be right (spread by hand, or earned on
 * delivery), so the words say when there is nothing to do.
 */
import type { Fyo } from 'fyo';
import { amountIn, dayIn } from 'models/fixedAssets/reconciliation';
import { balancesWithBookStart } from 'models/openings/bookStart';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AdvanceKind, advanceAccounts } from './advanceAccounts';

export type NoScheduleReason = 'NO_SCHEDULE' | 'STARTS_LATER' | 'WRONG_SIDE';

type Language = 'en' | 'vi' | 'pl';
export interface AccountWithoutSchedule {
  account: string;
  kind: AdvanceKind;
  /** On the kind's own side: below 0 when it is on the wrong one. */
  balance: Money;
  reason: NoScheduleReason;
  /** STARTS_LATER: the schedules that start from this balance, and when. */
  schedules: string[];
  openingDate: string | null;
  words: Record<Language, string>;
}

/** The two charts whose 242 and 3387 are these accounts by Circular. */
const VIETNAM_CHART = /^Vietnam - Hệ thống tài khoản TT(133|99)$/;

/**
 * Whether the codes apply. The chart's name is stored since 2026-12-19; a
 * company in Vietnam set up before has none, and is on one of the two.
 */
function onVietnamCodes(fyo: Fyo): boolean {
  const { chartOfAccounts, country } = fyo.singles.AccountingSettings ?? {};
  return chartOfAccounts
    ? VIETNAM_CHART.test(String(chartOfAccounts))
    : country === 'Vietnam';
}

export async function accountsWithoutSchedule(
  fyo: Fyo,
  asOf: string,
  /** The accounts the schedules are compared on already. */
  compared: string[],
  /** Schedules brought in with an opening after `asOf`. */
  later: {
    name: string;
    kind: AdvanceKind;
    balanceAccount: string;
    openingDate: string;
    total: Money;
  }[]
): Promise<AccountWithoutSchedule[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'parentAccount',
      'rootType',
      'accountType',
      'isGroup',
    ],
  })) as Record<string, unknown>[];
  const text = (v: unknown) => (v ? String(v) : null);
  const found = advanceAccounts(
    rows.map((r) => ({
      name: String(r.name),
      accountNumber: text(r.accountNumber),
      parentAccount: text(r.parentAccount),
      rootType: String(r.rootType),
      accountType: text(r.accountType),
      isGroup: Boolean(r.isGroup),
    })),
    onVietnamCodes(fyo)
  );
  for (const s of later) found.set(s.balanceAccount, s.kind);
  for (const account of compared) found.delete(account);
  const names = [...found.keys()].sort();
  const balances = await balancesWithBookStart(fyo, names, asOf);
  const out: AccountWithoutSchedule[] = [];
  for (const account of names) {
    const kind = found.get(account)!;
    const net = balances.get(account)!;
    if (net.isZero()) continue;
    const balance = kind === 'Deferred Revenue' ? net.neg() : net;
    const first = later
      .filter((s) => s.balanceAccount === account)
      .map((s) => s.openingDate)
      .sort()[0];
    const starting = later.filter(
      (s) => s.balanceAccount === account && s.openingDate === first
    );
    const reason: NoScheduleReason = balance.isNegative()
      ? 'WRONG_SIDE'
      : starting.length &&
        starting.reduce((a, s) => a.add(s.total), fyo.pesa(0)).eq(balance)
      ? 'STARTS_LATER'
      : 'NO_SCHEDULE';
    const x = {
      account,
      kind,
      balance,
      reason,
      schedules:
        reason === 'STARTS_LATER' ? starting.map((s) => s.name).sort() : [],
      openingDate: reason === 'STARTS_LATER' ? first : null,
    };
    out.push({
      ...x,
      words: {
        en: wordsOf(fyo, x, asOf, 'en'),
        vi: wordsOf(fyo, x, asOf, 'vi'),
        pl: wordsOf(fyo, x, asOf, 'pl'),
      },
    });
  }
  return out;
}

/** en and vi: finance-architect's (2026-12-22); pl from them. */
function wordsOf(
  fyo: Fyo,
  x: Omit<AccountWithoutSchedule, 'words'>,
  asOf: string,
  l: Language
): string {
  const { account: a } = x;
  const costs = x.kind === 'Prepaid Expense';
  const amount = amountIn(
    fyo,
    x.balance.isNegative() ? x.balance.neg() : x.balance,
    l
  );
  const day = (d: string) => dayIn(d, l);
  if (x.reason === 'STARTS_LATER') {
    const s = x.schedules.join(', ');
    const [on, from] = [day(asOf), day(x.openingDate!)];
    const many = x.schedules.length > 1;
    return {
      en: `${a} has a balance of ${amount} on ${on}. ${
        many ? `Its schedules ${s} start` : `Its schedule ${s} starts`
      } from the balance on ${from}, so there is nothing to do.`,
      vi: `${a} có số dư ${amount} tại ngày ${on}. Lịch phân bổ ${s} bắt đầu từ số dư ngày ${from}, nên không cần làm gì.`,
      pl: `${a} ma na dzień ${on} saldo ${amount}. ${
        many ? `Harmonogramy ${s} zaczynają` : `Harmonogram ${s} zaczyna`
      } się od salda na dzień ${from}, więc nie trzeba nic robić.`,
    }[l];
  }
  if (x.reason === 'WRONG_SIDE')
    return {
      en: costs
        ? `${a} has a credit balance of ${amount}. An account for costs paid in advance normally has a debit balance. Check its entries: more was taken out than was put in, or an entry is on the wrong account.`
        : `${a} has a debit balance of ${amount}. An account for income in advance normally has a credit balance. Check its entries: more was taken out than was put in, or an entry is on the wrong account.`,
      vi: costs
        ? `${a} đang có số dư bên Có ${amount}. Tài khoản chi phí trả trước thường có số dư bên Nợ. Hãy kiểm tra các bút toán: số đã phân bổ nhiều hơn số đã ghi nhận, hoặc có bút toán ghi nhầm tài khoản.`
        : `${a} đang có số dư bên Nợ ${amount}. Tài khoản doanh thu nhận trước thường có số dư bên Có. Hãy kiểm tra các bút toán: số đã phân bổ nhiều hơn số đã ghi nhận, hoặc có bút toán ghi nhầm tài khoản.`,
      pl: costs
        ? `${a} ma saldo po stronie Ma: ${amount}. Konto kosztów opłaconych z góry ma zwykle saldo po stronie Wn. Sprawdź zapisy: rozliczono więcej, niż ujęto, albo zapis trafił na niewłaściwe konto.`
        : `${a} ma saldo po stronie Wn: ${amount}. Konto przychodów otrzymanych z góry ma zwykle saldo po stronie Ma. Sprawdź zapisy: rozliczono więcej, niż ujęto, albo zapis trafił na niewłaściwe konto.`,
    }[l];
  return {
    en: `${a} has a balance of ${amount} and no schedule. ${
      costs
        ? 'If it should be spread over months, ask your agent to set up a schedule for what is left. If you spread it by hand and it is up to date, or it should stay as it is, there is nothing to do.'
        : 'If it is earned month by month, ask your agent to set up a schedule for what is left. If it is earned another way, for example on delivery, or you record it by hand and it is up to date, there is nothing to do.'
    }`,
    vi: `${a} có số dư ${amount} nhưng chưa có lịch phân bổ. ${
      costs
        ? 'Nếu cần phân bổ dần theo tháng, hãy nhờ trợ lý lập lịch phân bổ cho số còn lại. Nếu bạn đang phân bổ thủ công và đã ghi đủ đến nay, hoặc số dư này cần giữ nguyên, thì không cần làm gì.'
        : 'Nếu khoản này được ghi vào doanh thu dần theo tháng, hãy nhờ trợ lý lập lịch phân bổ cho số còn lại. Nếu được ghi vào doanh thu theo cách khác, ví dụ khi giao hàng, hoặc bạn đang ghi thủ công và đã ghi đủ đến nay, thì không cần làm gì.'
    }`,
    pl: `${a} ma saldo ${amount}, ale nie ma harmonogramu. ${
      costs
        ? 'Jeśli tę kwotę trzeba rozłożyć na miesiące, poproś agenta o harmonogram dla pozostałej kwoty. Jeśli rozliczasz ją ręcznie i wszystko jest ujęte na bieżąco albo saldo ma pozostać bez zmian, nie trzeba nic robić.'
        : 'Jeśli przychód należy się miesiąc po miesiącu, poproś agenta o harmonogram dla pozostałej kwoty. Jeśli należy się inaczej, na przykład przy dostawie, albo ujmujesz go ręcznie i na bieżąco, nie trzeba nic robić.'
    }`,
  }[l];
}
