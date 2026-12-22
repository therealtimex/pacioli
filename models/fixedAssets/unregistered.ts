/**
 * Task fa4 (#246 round 4): the fixed asset and accumulated depreciation
 * accounts that have a balance and no asset in the register.
 *
 * The register compares only the accounts its assets use, so an asset that
 * was never registered isn't compared at all, and an empty register would
 * tie. S09 found these accounts itself (task vn12, #116); now the register
 * does, and S09, the Fixed assets page and the household's opening list read
 * them from it.
 *
 * **Which:** a leaf account of type Fixed Asset or Accumulated Depreciation
 * whose balance as at the date (balanceWithBookStart) isn't zero, and which
 * no asset in the register at that date uses, on either side. Not 2147 in
 * Vietnam: investment property (217) isn't in this register.
 *
 * **Its kind** is the one an asset still to come (a later opening) uses it
 * as: the registration says what the account is. Else its account type,
 * which can be wrong: Canada's accumulated depreciation accounts inherit
 * Fixed Asset from their group. So a credit on an asset-type account no
 * asset uses may be right, and is never called the wrong side.
 *
 * **The words** say that no asset is registered on an account only when that
 * is true at every date: following "register its assets" for an asset whose
 * opening is still to come would register it twice.
 */
import type { Fyo } from 'fyo';
import { formAccountNumbers } from 'models/accountCodes';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { balancesWithBookStart } from 'models/openings/bookStart';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { MatchBook } from './matches';
import {
  AccountReconciliation,
  Words,
  amountIn,
  dayIn,
  matchesOut,
} from './reconciliation';

/**
 * - `CREDIT_BALANCE`: a credit on an asset-type account no asset uses; it
 *   may be right (accumulated depreciation).
 * - `WRONG_SIDE`: a debit on an accumulated depreciation account, or a
 *   credit on an account a later asset uses as its asset account.
 * - `OPENING_LATER`: its registered assets come in at a later opening.
 * - `NO_REGISTERED_ASSET`: no asset uses it, at any date.
 */
export type UnregisteredReason =
  | 'CREDIT_BALANCE'
  | 'WRONG_SIDE'
  | 'OPENING_LATER'
  | 'NO_REGISTERED_ASSET';

/** The household's check also gives Polish. */
export type UnregisteredWords = Words & { pl: string };

export interface UnregisteredAccount {
  account: string;
  /** By its kind: debit − credit (asset), credit − debit (accumulated). */
  balance: Money;
  /** Zero: no asset in the register uses it. */
  register: Money;
  reconciliation: AccountReconciliation & { words: UnregisteredWords };
  reason: UnregisteredReason;
  /** The earliest later opening of an asset on it; null when none. */
  registeredFrom: string | null;
  /** The assets with a later opening on it, the earliest first. */
  registeredAssets: string[];
}

/** A registered asset as this file reads it. */
export interface LaterAsset {
  name: string;
  openingDate: string | null;
  assetAccount: string;
  accumulatedDepreciationAccount: string;
  inServiceDate: string;
  openingAccumulated: Money;
}

interface ChartRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  accountType: string;
  isGroup: boolean;
}

/** The chart in the database's own name order (S09's). */
async function chartRows(fyo: Fyo): Promise<ChartRow[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: [
        'name',
        'accountNumber',
        'parentAccount',
        'accountType',
        'isGroup',
      ],
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).map((a) => ({
    name: String(a.name),
    accountNumber: (a.accountNumber as string) || null,
    parentAccount: (a.parentAccount as string) || null,
    accountType: String(a.accountType ?? ''),
    isGroup: Boolean(a.isGroup),
  }));
}

/** 2147, investment property's depreciation, and its sub-accounts. */
export const isInvestmentPropertyDepreciation = (
  code: string | null | undefined
): boolean => !!code?.startsWith('2147');

/**
 * Whether an account is investment property's depreciation, by its code or
 * its nearest numbered ancestor's; never outside Vietnam, where 2147 is an
 * account like any other.
 */
function investmentPropertyIn(
  fyo: Fyo,
  chart: ChartRow[]
): (account: string) => boolean {
  if (!isVietnamCompany(fyo)) return () => false;
  const codes = formAccountNumbers(chart);
  return (account) => isInvestmentPropertyDepreciation(codes.get(account));
}

/** investmentPropertyIn, for a caller without the chart (get_micro_status). */
export async function investmentPropertyAccounts(
  fyo: Fyo
): Promise<(account: string) => boolean> {
  return investmentPropertyIn(fyo, await chartRows(fyo));
}

const kindOn = (a: LaterAsset, account: string): 'asset' | 'accumulated' =>
  a.assetAccount === account ? 'asset' : 'accumulated';

/** The assets still to come that use `account`, by opening then name. */
function laterOn(later: LaterAsset[], account: string): LaterAsset[] {
  const key = (a: LaterAsset) => `${a.openingDate ?? ''}\u0000${a.name}`;
  return later
    .filter(
      (a) =>
        a.assetAccount === account ||
        a.accumulatedDepreciationAccount === account
    )
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export async function unregisteredAccounts(
  fyo: Fyo,
  input: {
    asOf: string;
    /** The accounts the register's assets use, either side. */
    registered: Set<string>;
    /** The assets whose opening is after asOf. */
    later: LaterAsset[];
    book: MatchBook;
  }
): Promise<UnregisteredAccount[]> {
  const { asOf, registered, later, book } = input;
  const chart = await chartRows(fyo);
  const investmentProperty = investmentPropertyIn(fyo, chart);
  const accounts = chart.filter(
    (a) =>
      !a.isGroup &&
      ['Fixed Asset', 'Accumulated Depreciation'].includes(a.accountType) &&
      !registered.has(a.name) &&
      !investmentProperty(a.name)
  );
  const balances = await balancesWithBookStart(
    fyo,
    accounts.map((a) => a.name),
    asOf
  );
  const out: UnregisteredAccount[] = [];
  for (const { name: account, accountType } of accounts) {
    const debit = balances.get(account)!;
    if (debit.isZero()) continue;
    const coming = laterOn(later, account);
    const kind = coming.length
      ? kindOn(coming[0], account)
      : accountType === 'Fixed Asset'
      ? 'asset'
      : 'accumulated';
    const balance = kind === 'asset' ? debit : debit.neg();
    const reason: UnregisteredReason = balance.isNegative()
      ? !coming.length && kind === 'asset'
        ? 'CREDIT_BALANCE'
        : 'WRONG_SIDE'
      : coming.length
      ? 'OPENING_LATER'
      : 'NO_REGISTERED_ASSET';
    out.push({
      account,
      balance,
      register: fyo.pesa(0),
      reconciliation: {
        account,
        kind,
        state: 'unreconciled',
        ledger: balance,
        register: fyo.pesa(0),
        difference: balance,
        unlinked: [],
        unlinkedTotal: fyo.pesa(0),
        mixed: null,
        words: unregisteredWords(fyo, {
          account,
          kind,
          balance,
          reason,
          coming,
        }),
        ...matchesOut(fyo, book, account, asOf),
      },
      reason,
      registeredFrom: coming[0]?.openingDate ?? null,
      registeredAssets: coming.map((a) => a.name),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

/** ", and 2 more registered assets at their own openings" (en, vi). */
function moreAssets(n: number): Words {
  if (n <= 0) return { en: '', vi: '' };
  return {
    en:
      n === 1
        ? ', and 1 more registered asset at its own opening'
        : `, and ${n} more registered assets at their own openings`,
    vi: `, cùng ${n} tài sản đã đăng ký khác vào sổ theo ngày số dư đầu kỳ riêng`,
  };
}

function unregisteredWords(
  fyo: Fyo,
  r: {
    account: string;
    kind: 'asset' | 'accumulated';
    balance: Money;
    reason: UnregisteredReason;
    coming: LaterAsset[];
  }
): UnregisteredWords {
  const { account, kind, reason, coming } = r;
  const x = (language: 'en' | 'vi' | 'pl') =>
    amountIn(fyo, r.balance.abs(), language);
  if (reason === 'NO_REGISTERED_ASSET')
    return {
      en: `${account} has a balance (${x(
        'en'
      )}) and no registered asset on it: register its assets (with an opening if their depreciation so far is already booked).`,
      vi: `${account} có số dư (${x(
        'vi'
      )}) nhưng chưa có tài sản nào được đăng ký trên tài khoản này: hãy đăng ký các tài sản (kèm số dư đầu kỳ nếu khấu hao đến nay đã được ghi sổ).`,
      pl: `${account} ma saldo (${x(
        'pl'
      )}), a nie ma na nim żadnego zarejestrowanego środka trwałego: zarejestruj środki z tego konta (z bilansem otwarcia, jeśli ich dotychczasowe umorzenie jest już zaksięgowane).`,
    };
  if (reason === 'CREDIT_BALANCE')
    return {
      en: `${account} has a credit balance (${x(
        'en'
      )}) and no registered asset on it. If it holds accumulated depreciation, register the assets with this account as their accumulated depreciation account. Otherwise, check the entries posted to it.`,
      vi: `${account} có số dư bên Có (${x(
        'vi'
      )}) và chưa có tài sản nào được đăng ký trên tài khoản này. Nếu đây là tài khoản hao mòn, hãy đăng ký các tài sản với tài khoản này là tài khoản hao mòn của chúng. Nếu không, hãy kiểm tra các bút toán đã ghi vào tài khoản.`,
      pl: `${account} ma saldo po stronie Ma (${x(
        'pl'
      )}) i żadnego zarejestrowanego środka trwałego. Jeśli to konto umorzenia, zarejestruj środki, podając je jako ich konto umorzenia. W przeciwnym razie sprawdź zapisy na tym koncie.`,
    };

  // The first asset still to come, and how many follow.
  const [first] = coming;
  const several = coming.length > 1;
  const more = moreAssets(coming.length - 1);
  const day = first?.openingDate ?? '';
  const comes = first && {
    en: `${
      first.name
    } is already registered on it and comes into the register at its opening on ${dayIn(
      day,
      'en'
    )}${more.en}.`,
    vi: `${
      first.name
    } đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ ${dayIn(
      day,
      'vi'
    )}${more.vi}.`,
    pl: `Środek ${
      first.name
    } jest już zarejestrowany na tym koncie i wchodzi do ewidencji z bilansem otwarcia ${dayIn(
      day,
      'pl'
    )}${
      several
        ? `; inne zarejestrowane środki na tym koncie (${
            coming.length - 1
          }) wejdą z własnym bilansem otwarcia`
        : ''
    }.`,
  };
  if (reason === 'OPENING_LATER')
    return {
      en: `${account} has a balance (${x('en')}). ${comes.en} Don't register ${
        several ? 'them' : 'it'
      } again. If the account holds other assets too, register those.`,
      vi: `${account} có số dư (${x('vi')}). ${comes.vi} Đừng đăng ký lại ${
        several ? 'các tài sản' : 'tài sản'
      } này. Nếu tài khoản còn giữ tài sản khác, hãy đăng ký các tài sản đó.`,
      pl: `${account} ma saldo (${x('pl')}). ${comes.pl} Nie rejestruj ${
        several ? 'ich' : 'go'
      } ponownie. Jeśli konto obejmuje też inne środki, zarejestruj je.`,
    };

  // The wrong side for what the account is.
  const asset = kind === 'asset';
  const side = asset
    ? { en: 'credit', vi: 'Có', pl: 'Ma' }
    : { en: 'debit', vi: 'Nợ', pl: 'Wn' };
  const is = asset
    ? {
        en: 'an asset account',
        vi: 'tài khoản nguyên giá',
        pl: 'konta wartości początkowej',
      }
    : {
        en: 'an accumulated depreciation account',
        vi: 'tài khoản hao mòn',
        pl: 'konta umorzenia',
      };
  const head = {
    en: `${account} has a ${side.en} balance (${x('en')}), the wrong side for ${
      is.en
    }`,
    vi: `${account} có số dư bên ${side.vi} (${x('vi')}), ngược bên đối với ${
      is.vi
    }`,
    pl: `${account} ma saldo po stronie ${side.pl} (${x(
      'pl'
    )}), niewłaściwej dla ${is.pl}`,
  };
  const check = {
    en: 'Check the entries posted to this account.',
    vi: 'Hãy kiểm tra các bút toán đã ghi vào tài khoản.',
    pl: 'Sprawdź zapisy na tym koncie.',
  };
  return comes
    ? {
        en: `${head.en}. ${comes.en} ${check.en}`,
        vi: `${head.vi}. ${comes.vi} ${check.vi}`,
        pl: `${head.pl}. ${comes.pl} ${check.pl}`,
      }
    : {
        en: `${head.en}, and no registered asset on it. ${check.en}`,
        vi: `${head.vi}, và chưa có tài sản nào được đăng ký trên tài khoản này. ${check.vi}`,
        pl: `${head.pl}, i żadnego zarejestrowanego środka trwałego. ${check.pl}`,
      };
}

/**
 * L-4: an account that is compared and isn't reconciled may also be used by
 * an asset whose opening is still to come. Its words then name that asset
 * (the earliest), so nobody registers it twice. They say it may explain the
 * difference only when the ledger is above the register, and the asset uses
 * the account as the same kind; on a depreciation account, only when it also
 * brings depreciation in and was in use by `asOf`. Nothing else can come from
 * it. (A cost may be booked before the asset is in use.)
 */
export function laterAssetWords(
  r: AccountReconciliation,
  later: LaterAsset[],
  asOf: string
): Words | null {
  if (!r.words || r.state === 'reconciled') return r.words;
  const coming = laterOn(later, r.account);
  if (!coming.length) return r.words;
  const [first] = coming;
  const several = coming.length > 1;
  const more = moreAssets(coming.length - 1);
  const day = first.openingDate ?? '';
  const explains =
    r.difference.isPositive() &&
    kindOn(first, r.account) === r.kind &&
    (r.kind === 'asset' ||
      (first.openingAccumulated.isPositive() && first.inServiceDate <= asOf));
  const may = explains
    ? {
        en: `, so ${
          several ? first.name : 'it'
        } may explain some or all of this difference`,
        vi: `, nên ${
          several ? `${first.name} ` : ''
        }có thể giải thích một phần hoặc toàn bộ chênh lệch này`,
      }
    : { en: '', vi: '' };
  return {
    en: `${r.words.en} ${
      first.name
    } is already registered on this account and comes into the register at its opening on ${dayIn(
      day,
      'en'
    )}${more.en}${may.en}. Don't register ${several ? 'them' : 'it'} again.`,
    vi: `${r.words.vi} ${
      first.name
    } đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ ${dayIn(
      day,
      'vi'
    )}${more.vi}${may.vi}. Đừng đăng ký lại ${
      several ? 'các tài sản' : 'tài sản'
    } này.`,
  };
}
