/**
 * Pacioli #104 P1 (core-dev, team/core-dev/plan-104.md §P1; core-dev-2's
 * reading, team/core-dev-2/reading-plan-104.md M1–M3): a homeowners'
 * association's funds.
 *
 * - **A fund is on the account** (`Account.fund`), as #91's contribution
 *   flag: empty means as the parent; an account with no fund up its tree
 *   is the operating fund's. The chart's setup gives each root the
 *   operating fund and the reserve's accounts the reserve fund
 *   (`seedHoaFunds`), so an account added under a group takes its fund.
 * - **Every posting balances within each fund** (`balanceFunds`, called by
 *   Transactional.getPosting, M1): for each fund other than Operating whose
 *   rows don't net to zero, one row on its interfund account (1191) and the
 *   opposite on the operating fund's (1190). So each fund's own balance
 *   sheet balances, and the pair nets to 0 in the total. The rows are the
 *   posting's own: the approval preview, the gate, validate, reverse and
 *   return repair all see them. They carry no party (M2) and no dimension.
 * - Only on the homeowners' association pack (`us-hoa`); any other company
 *   posts exactly as before.
 */
import { HoaError } from 'models/hoa/errors';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import {
  reportingPack,
  US_HOA,
  US_HOA_ACCOUNTS,
} from 'models/statements/packWords';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';

export const OPERATING = 'Operating';
export const RESERVE = 'Reserve';

/** The chart's two funds (Product/UX words-104 W2). */
export const HOA_FUND_NAMES = {
  operating: 'Operating fund',
  reserve: 'Reserve fund',
} as const;

/**
 * The accounts (and groups) of the chart that are the reserve fund's: its
 * bank accounts, its side of the interfund pair, its investments and
 * payables, its fund balance, transfers in, interest and expenditures.
 */
export const HOA_RESERVE_NUMBERS = [
  '1050',
  '1191',
  '1400',
  '2020',
  '3200',
  '3920',
  '4950',
  '7000',
] as const;

/** The interfund pair: the operating fund's account, then the reserve's. */
export const HOA_INTERFUND_NUMBERS = {
  operating: '1190',
  reserve: '1191',
} as const;

const byNumber = async (fyo: Fyo, number: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber: number },
    })) as { name: string }[]
  )[0]?.name ?? null;

/**
 * At setup of a company on the homeowners' association chart (and when a
 * type change brings the chart back): the two funds, made or linked to
 * this chart's interfund pair again; each root account the operating
 * fund's, the reserve's accounts the reserve fund's.
 */
export async function seedHoaFunds(fyo: Fyo): Promise<void> {
  const operatingLinks = {
    balanceAccount: await byNumber(fyo, US_HOA_ACCOUNTS.operatingFundBalance),
  };
  const reserveLinks = {
    balanceAccount: await byNumber(fyo, US_HOA_ACCOUNTS.reserveFundBalance),
    interfundAccount: await byNumber(fyo, HOA_INTERFUND_NUMBERS.reserve),
    operatingInterfundAccount: await byNumber(
      fyo,
      HOA_INTERFUND_NUMBERS.operating
    ),
  };
  for (const [name, kind, links] of [
    [HOA_FUND_NAMES.operating, OPERATING, operatingLinks],
    [HOA_FUND_NAMES.reserve, RESERVE, reserveLinks],
  ] as const) {
    if (await fyo.db.exists(ModelNameEnum.Fund, name))
      await fyo.db.update(ModelNameEnum.Fund, { name, kind, ...links });
    else
      await fyo.doc
        .getNewDoc(ModelNameEnum.Fund, { name, kind, ...links })
        .sync();
  }
  const roots = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount'],
  })) as { name: string; parentAccount: string | null }[];
  for (const r of roots.filter((x) => !x.parentAccount))
    await fyo.db.update(ModelNameEnum.Account, {
      name: r.name,
      fund: HOA_FUND_NAMES.operating,
    });
  for (const n of HOA_RESERVE_NUMBERS) {
    const name = await byNumber(fyo, n);
    if (name)
      await fyo.db.update(ModelNameEnum.Account, {
        name,
        fund: HOA_FUND_NAMES.reserve,
      });
  }
}

export interface FundInfo {
  name: string;
  kind: string;
  /** The equity account its year closes into. */
  balanceAccount: string | null;
  interfundAccount: string | null;
  operatingInterfundAccount: string | null;
}

/** The company's funds, the operating one first; [] for most companies. */
export async function listFunds(fyo: Fyo): Promise<FundInfo[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Fund, {
    fields: [
      'name',
      'kind',
      'balanceAccount',
      'interfundAccount',
      'operatingInterfundAccount',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      kind: String(r.kind ?? ''),
      balanceAccount: (r.balanceAccount as string) || null,
      interfundAccount: (r.interfundAccount as string) || null,
      operatingInterfundAccount:
        (r.operatingInterfundAccount as string) || null,
    }))
    .sort((a, b) =>
      a.kind === b.kind
        ? a.name < b.name
          ? -1
          : 1
        : a.kind === OPERATING
        ? -1
        : b.kind === OPERATING
        ? 1
        : 0
    );
}

/**
 * Every account's fund, resolved up its tree (the nearest account with a
 * fund set); an account with none up its tree is the operating fund's.
 */
export async function accountFunds(
  fyo: Fyo,
  operating: string
): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'fund'],
  })) as { name: string; parentAccount: string | null; fund: string | null }[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const out = new Map<string, string>();
  const resolve = (name: string, seen: Set<string>): string => {
    const known = out.get(name);
    if (known) return known;
    const r = byName.get(name);
    let fund = operating;
    if (r?.fund) fund = r.fund;
    else if (r?.parentAccount && !seen.has(r.parentAccount)) {
      seen.add(name);
      fund = resolve(r.parentAccount, seen);
    }
    out.set(name, fund);
    return fund;
  };
  for (const r of rows) resolve(r.name, new Set());
  return out;
}

/**
 * M1: makes `posting` balance within each fund, on the homeowners'
 * association pack; nothing elsewhere. Run after the model has built every
 * row (round-off included).
 */
export async function balanceFunds(posting: LedgerPosting): Promise<void> {
  const fyo = posting.fyo;
  if ((await reportingPack(fyo)) !== US_HOA) return;
  const funds = await listFunds(fyo);
  const operating = funds.find((f) => f.kind === OPERATING);
  if (!operating) return;
  const fundOf = await accountFunds(fyo, operating.name);
  await assertInterfundUntouched(posting, funds);
  const net = new Map<string, Money>();
  for (const e of posting.entries) {
    const fund = fundOf.get(String(e.account)) ?? operating.name;
    const d = (e.debit as Money).sub(e.credit as Money);
    net.set(fund, (net.get(fund) ?? fyo.pesa(0)).add(d));
  }
  for (const f of funds) {
    if (f.kind === OPERATING) continue;
    const x = net.get(f.name);
    if (!x || x.isZero()) continue;
    if (!f.interfundAccount || !f.operatingInterfundAccount)
      throw new Error(
        `The ${f.name} has no interfund accounts, so this entry can't be balanced within each fund.`
      );
    // The fund's rows net to x (debit − credit): its interfund account
    // takes −x, and the operating fund's takes +x.
    if (x.isPositive()) {
      posting.addFundRow(f.interfundAccount, 'credit', x);
      posting.addFundRow(f.operatingInterfundAccount, 'debit', x);
    } else {
      posting.addFundRow(f.interfundAccount, 'debit', x.neg());
      posting.addFundRow(f.operatingInterfundAccount, 'credit', x.neg());
    }
  }
}

/** #104 P1b: the interfund accounts, which Pacioli keeps itself. */
export function interfundAccountsOf(funds: FundInfo[]): Set<string> {
  const out = new Set<string>();
  for (const f of funds) {
    if (f.interfundAccount) out.add(f.interfundAccount);
    if (f.operatingInterfundAccount) out.add(f.operatingInterfundAccount);
  }
  return out;
}

/**
 * #104 P1b (core-verify r105 S4-1; Product/UX words-p1b B1): a line the
 * document itself puts on an interfund account is refused
 * (INTERFUND_ACCOUNT_MANAGED): balanceFunds would offset it, so it would do
 * nothing its maker meant. An opening entry may carry what the funds owe
 * each other, as balances, but its interfund lines must be equal and
 * opposite (INTERFUND_OPENING_UNEQUAL, Product/UX S3). Refused at save:
 * Transactional.validate reads getPosting.
 */
async function assertInterfundUntouched(
  posting: LedgerPosting,
  funds: FundInfo[]
): Promise<void> {
  const managed = interfundAccountsOf(funds);
  const hits = posting.entries.filter((e) => managed.has(String(e.account)));
  if (!hits.length) return;
  const fyo = posting.fyo;
  const doc = posting.refDoc;
  if (
    doc.schemaName === ModelNameEnum.JournalEntry &&
    doc.entryType === 'Opening Entry'
  ) {
    const diff = hits.reduce(
      (m, e) => m.add(e.debit as Money).sub(e.credit as Money),
      fyo.pesa(0)
    );
    if (diff.isZero()) return;
    const names = [...new Set(hits.map((e) => String(e.account)))].join(
      ' and '
    );
    throw new HoaError(
      'INTERFUND_OPENING_UNEQUAL',
      `This opening entry's lines on ${names} differ by ${grouped(
        diff.abs().round(2)
      )}: what one fund is owed, the other owes, so they must be equal and opposite. Correct the amounts. Nothing was saved.`,
      'lines'
    );
  }
  const account = String(hits[0].account);
  const { label, field } = lineNaming(doc, account);
  const examples = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'accountNumber'],
      filters: { accountNumber: ['in', ['1051', '3910']] },
    })) as { name: string; accountNumber: string }[]
  )
    .sort((a, b) => (a.accountNumber < b.accountNumber ? -1 : 1))
    .map((a) => a.name);
  const such = examples.length ? `, such as ${examples.join(' or ')}` : '';
  throw new HoaError(
    'INTERFUND_ACCOUNT_MANAGED',
    `${label} posts to ${account}, which Pacioli keeps itself: when one fund pays for another, Pacioli adds what they owe each other. Post the line to where the money moved instead${such}; for starting balances between funds, use the opening entry. Nothing was saved.`,
    field
  );
}

/** "Line 2" and `lines[1].account` for the document's first such line. */
function lineNaming(
  doc: LedgerPosting['refDoc'],
  account: string
): { label: string; field: string } {
  const table =
    doc.schemaName === ModelNameEnum.JournalEntry ? 'accounts' : 'items';
  const rows = (doc.get(table) ?? []) as { account?: unknown }[];
  const i = Array.isArray(rows)
    ? rows.findIndex((r) => r.account === account)
    : -1;
  if (i < 0) return { label: 'This entry', field: 'account' };
  return {
    label: `Line ${i + 1}`,
    field: `${table === 'accounts' ? 'lines' : 'items'}[${i}].account`,
  };
}

/**
 * #104 P1b (core-dev-2 r178 S4): a fund's transfer accounts are its equity
 * accounts numbered 39xx (3910 Transfers to reserve fund, 3920 Transfers
 * from operating fund): "Transfers in (out)" on the statement by fund, and
 * the accounts draft_fund_transfer posts to.
 */
export function isFundTransferAccount(account: {
  rootType?: string | null;
  accountNumber?: string | null;
}): boolean {
  return (
    account.rootType === 'Equity' && !!account.accountNumber?.startsWith('39')
  );
}

/** "1234.50" → "1,234.50", as the words write figures. */
const grouped = (x: string) => x.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
