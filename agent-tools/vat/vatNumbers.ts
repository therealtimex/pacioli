/**
 * Issue 419: an existing account gets the number of an account for VAT, 33311
 * or 1331, as in a company file from Frappe Books. Pacioli proposes, the owner
 * chooses, as a Human; no agent tool does it. Nothing is posted and nothing
 * posted changes, but every list, return and statement has the VAT from then
 * on, those of filed periods too. So the page shows all of that first, and the
 * yes is for exactly that (`state`).
 *
 * [22] of the next return can't come from the books here (numbersGiven.ts), so
 * the last filed return is recorded in the same step.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { syncWithNumber } from 'models/baseModels/Account/numberChange';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { vatMethodOn, whoCannotDeductOn } from 'models/vatMethod';
import { requireApproverToken } from '../approvals';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import { loadAccountIndex } from '../imports/accounts';
import { dateToISO } from '../money';
import {
  APPROVER_ACTION,
  nextActionId,
  recordApproverAction,
} from '../selfApproval';
import { s } from '../spec';
import { accountUsage, findChartAccount, whyInUse } from '../tools/chart';
import { vatPeriod } from '../tools/taxPeriod';
import {
  GIVE_VAT_NUMBERS,
  TAKE_BACK_VAT_NUMBERS,
  vatNumbersGiven,
} from './numbersGiven';
import { companyCopy, refuseReadOnlyCopy } from '../companyCopy';
import { needVersion, VAT_NUMBERS_NEED } from '../needVersion';
import { VatBeforeFirst, vatBeforeFirst } from './beforeFirst';
import { filedReturns } from './filedReturns';
import {
  isOtherPeriod,
  setVatFiled,
  vatFiledInput,
  vatFiledPage,
} from './setVatFiled';

const KEY = 'vatNumbers';
const NOTHING = 'Nothing was saved.';
export const VAT_NUMBERS = ['33311', '1331'] as const;
export type VatNumber = typeof VAT_NUMBERS[number];

export const vatNumbersInput = s.object({
  numbers: s.array(
    s.object({
      number: s.enum(VAT_NUMBERS, 'VAT on sales, or on purchases.'),
      account: s.string({ min: 1, max: 200 }),
    }),
    { min: 1, max: 2 }
  ),
  /** Taken back: the accounts lose the number that this gave them. */
  takeBack: s.optional(s.boolean()),
  /** The VAT return that was filed last. */
  lastReturn: s.optional(s.nullable(vatFiledInput)),
  /** None was filed yet: the period of the first one. */
  firstReturn: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
  /** What the page showed. */
  state: s.optional(s.nullable(s.string({ min: 64, max: 64 }))),
});

/** What the page asks before that. */
const askedInput = s.object({
  ...vatNumbersInput.shape,
  /** Only the form for this filed return, as it is with the numbers. */
  lastPeriod: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
});

export interface VatNumbersInput {
  numbers: { number: VatNumber; account: string }[];
  takeBack?: boolean;
  lastReturn?: Parameters<typeof setVatFiled>[1] | null;
  firstReturn?: string | null;
  state?: string | null;
}

type Raw = Record<string, unknown>;
const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const str = (v: unknown) => String(v ?? '');
const refuse = (
  field: string,
  reason: string,
  message: string,
  more: Raw = {}
) =>
  fieldError(
    `${KEY}.${field}`,
    `${message} ${NOTHING}`,
    'BUSINESS_RULE_VIOLATION',
    { reason, ...more }
  );

interface AccountRow {
  name: string;
  number: string | null;
  isGroup: boolean;
  disabled: boolean;
  rootType: string;
  isRoot: boolean;
}
async function accountsOf(fyo: Fyo): Promise<AccountRow[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: [
        'name',
        'accountNumber',
        'isGroup',
        'disabled',
        'rootType',
        'parentAccount',
      ],
      orderBy: 'name',
      order: 'asc',
    })) as Raw[]
  ).map((a) => ({
    name: str(a.name),
    number: str(a.accountNumber) || null,
    isGroup: !!Number(a.isGroup),
    disabled: !!Number(a.disabled),
    rootType: str(a.rootType),
    isRoot: !a.parentAccount,
  }));
}

/** Why the account that has the number can't be deleted, or null. */
const holderStays = async (fyo: Fyo, holder: AccountRow) =>
  holder.isRoot
    ? 'it is a root account of the chart'
    : whyInUse(holder.name, await accountUsage(fyo, holder.name))?.message ??
      null;

/** What stands on one account: the page's own words are made of it. */
export interface VatAccountLook {
  account: string;
  rootType: string;
  sales: number;
  purchases: number;
  /** VAT of its invoices and bills by month: credit less debit. */
  months: { month: string; sales: string; purchases: string }[];
  /** What isn't from an invoice or a bill, by year: is it VAT too? */
  others: { year: string; entries: number; amount: string }[];
  /** Debit less credit. */
  balance: string;
  /** Bills of a time when their VAT couldn't be deducted. */
  notDeducted: { bill: string; date: string; vat: string }[];
}

async function lookAt(fyo: Fyo, a: AccountRow): Promise<VatAccountLook> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit', 'referenceType', 'referenceName'],
    filters: { account: a.name, reverted: false },
    orderBy: 'name',
    order: 'asc',
  })) as Raw[];
  // An account of an invoice's lines isn't one for VAT: only its tax counts.
  const taxed = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
        fields: ['parent', 'parentSchemaName'],
        filters: { account: a.name },
      })) as Raw[]
    ).map((x) => `${str(x.parentSchemaName)} ${str(x.parent)}`)
  );
  const documents = { SalesInvoice: new Set(), PurchaseInvoice: new Set() };
  // Deducted or not goes by the bill's own date, as when it is posted.
  const own = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name', 'invoiceDate'],
      })) as Raw[]
    ).map((b) => [str(b.name), str(dateToISO(b.invoiceDate) ?? '')])
  );
  const months = new Map<string, { sales: Units; purchases: Units }>();
  const others = new Map<string, { entries: Set<string>; amount: Units }>();
  const bills = new Map<string, { date: string; vat: Units }>();
  let balance = ZERO;
  for (const r of rows) {
    const day = str(dateToISO(r.date));
    const amount = u(r.credit) - u(r.debit);
    balance -= amount;
    const type = str(r.referenceType);
    const name = str(r.referenceName);
    if (!(type in documents) || !taxed.has(`${type} ${name}`)) {
      const at = others.get(day.slice(0, 4)) ?? {
        entries: new Set<string>(),
        amount: ZERO,
      };
      at.entries.add(`${type} ${name}`);
      at.amount += amount;
      others.set(day.slice(0, 4), at);
      continue;
    }
    documents[type as keyof typeof documents].add(name);
    const at = months.get(day.slice(0, 7)) ?? { sales: ZERO, purchases: ZERO };
    if (type === 'SalesInvoice') at.sales += amount;
    else {
      at.purchases -= amount;
      const bill = bills.get(name) ?? {
        date: own.get(name) || day,
        vat: ZERO,
      };
      bill.vat -= amount;
      bills.set(name, bill);
    }
    months.set(day.slice(0, 7), at);
  }
  // By the bill's day, whenever the method was saved.
  const cannot = new Map<string, boolean>();
  const notDeducted: VatAccountLook['notDeducted'] = [];
  for (const [bill, { date, vat }] of bills) {
    if (!cannot.has(date))
      cannot.set(date, !!(await whoCannotDeductOn(fyo, date)));
    if (cannot.get(date) && vat !== ZERO)
      notDeducted.push({ bill, date, vat: formatUnits(vat) });
  }
  const sorted = <T>(m: Map<string, T>) =>
    [...m].sort(([x], [y]) => x.localeCompare(y));
  return {
    account: a.name,
    rootType: a.rootType,
    sales: documents.SalesInvoice.size,
    purchases: documents.PurchaseInvoice.size,
    months: sorted(months).map(([month, x]) => ({
      month,
      sales: formatUnits(x.sales),
      purchases: formatUnits(x.purchases),
    })),
    others: sorted(others).map(([year, x]) => ({
      year,
      entries: x.entries.size,
      amount: formatUnits(x.amount),
    })),
    balance: formatUnits(balance),
    notDeducted: notDeducted.sort(
      (x, y) => x.date.localeCompare(y.date) || x.bill.localeCompare(y.bill)
    ),
  };
}

/** Accounts without a number with tax from posted sales or bills. */
async function looksOf(
  fyo: Fyo,
  accounts: AccountRow[]
): Promise<VatAccountLook[]> {
  const taxed = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
        fields: ['account'],
      })) as Raw[]
    ).map((r) => str(r.account))
  );
  const looks: VatAccountLook[] = [];
  for (const a of accounts)
    if (taxed.has(a.name) && !a.number && !a.isGroup) {
      const look = await lookAt(fyo, a);
      if (look.sales + look.purchases) looks.push(look);
    }
  return looks;
}

/** Why this company can't do it at all; null: it can. */
async function whyNot(
  fyo: Fyo
): Promise<{ reason: string; message: string } | null> {
  if (!isVietnamCompany(fyo))
    return {
      reason: 'NOT_VIETNAM',
      message: 'These numbers are for a company in Vietnam only.',
    };
  if (companyCurrency(fyo) !== 'VND')
    return {
      reason: 'NOT_IN_DONG',
      message:
        "These books aren't in đồng, and giving a number there hasn't been tried yet. Ask the accountant to use new accounts with the numbers 33311 and 1331, and new tax templates, from the first day of a month.",
    };
  const { asks, inForce } = await vatMethodOn(fyo, await companyToday(fyo));
  if (!asks)
    return {
      reason: 'OWN_VAT_RULE',
      message:
        "This company pays VAT by the rule of its own kind, not by the method that these accounts are for, and giving a number there hasn't been tried yet.",
    };
  if (!inForce)
    return {
      reason: 'VAT_METHOD_NOT_SAVED',
      message:
        'Save the VAT method first, with the day it holds from, on the VAT return page: whether the VAT of a bill can be deducted goes by it.',
    };
  return null;
}

/** What the page starts from (GET view `vat-numbers`). */
export async function vatNumbersPage(fyo: Fyo) {
  const cannot = await whyNot(fyo);
  if (cannot?.reason === 'NOT_VIETNAM')
    return { cannot, numbers: [], accounts: [], given: [], direct: false };
  const accounts = await accountsOf(fyo);
  const looks = await looksOf(
    fyo,
    accounts.filter((a) => !a.disabled)
  );
  const numbers = [];
  for (const number of VAT_NUMBERS) {
    const holder = accounts.find((a) => a.number === number);
    numbers.push({
      number,
      /** The account that has it, and whether it was ever used. */
      holder: holder?.name ?? null,
      holderFree: holder ? !(await holderStays(fyo, holder)) : null,
      /** Proposed: the one account with this side's tax, if there is one. */
      proposed: only(
        looks.filter((x) => (number === '33311' ? x.sales : x.purchases))
      ),
    });
  }
  return {
    cannot,
    numbers,
    accounts: looks,
    given: await stillGiven(fyo),
    /** On the direct method: with the numbers only the lists can be made. */
    direct:
      (await whoCannotDeductOn(fyo, await companyToday(fyo)))?.who === 'direct',
  };
}

/** The numbers that this gave and that the accounts still have. */
export async function stillGiven(fyo: Fyo) {
  const numbers = (await vatNumbersGiven(fyo))?.numbers ?? [];
  if (!numbers.length) return [];
  const accounts = await accountsOf(fyo);
  return VAT_NUMBERS.flatMap((number) => {
    const account = accounts.find((a) => a.number === number)?.name;
    return account &&
      numbers.some((n) => n.number === number && n.account === account)
      ? [{ number, account }]
      : [];
  });
}
const only = (looks: VatAccountLook[]) =>
  looks.length === 1 && !(looks[0].sales && looks[0].purchases)
    ? looks[0].account
    : null;

interface Chosen {
  number: VatNumber;
  account: AccountRow;
  look: VatAccountLook;
  /** Never used, and it has the number: deleted in the same step. */
  replaces: string | null;
}

/**
 * 1331, in a company that can't deduct VAT today: the VAT of a new bill goes
 * into its cost while the account has the number (vatInCost.ts).
 */
const costRule = async (fyo: Fyo, chosen: Chosen[]) =>
  chosen.some((c) => c.number === '1331') &&
  !!(await whoCannotDeductOn(fyo, await companyToday(fyo)));

/** Everything that the yes is for, read again when it is saved. */
async function look(fyo: Fyo, input: VatNumbersInput): Promise<Chosen[]> {
  const cannot = await whyNot(fyo);
  if (cannot) throw refuse('numbers', cannot.reason, cannot.message);
  const accounts = await accountsOf(fyo);
  if (
    new Set(input.numbers.map((n) => n.number)).size !== input.numbers.length ||
    new Set(input.numbers.map((n) => n.account)).size !== input.numbers.length
  )
    throw refuse(
      'numbers',
      'TWICE',
      'Each number goes to one account, and each account gets one number.'
    );
  const chosen: Chosen[] = [];
  if (input.takeBack) {
    if (input.lastReturn || input.firstReturn)
      throw refuse(
        'takeBack',
        'NO_RETURN_HERE',
        'Taking a number back changes no record of a filed return.'
      );
    const given = await stillGiven(fyo);
    for (const { number, account: name } of input.numbers) {
      const account = accounts.find((a) => a.name === name);
      if (
        !account ||
        !given.some((n) => n.number === number && n.account === name)
      )
        throw refuse(
          'numbers',
          'NOT_GIVEN_HERE',
          `${name} didn't get the number ${number} on this page, so it can't be taken back here.`
        );
      await refuseWaiting(fyo, name);
      chosen.push({
        number,
        account,
        look: await lookAt(fyo, account),
        replaces: null,
      });
    }
    return chosen;
  }
  for (const { number, account: name } of input.numbers) {
    const account = accounts.find((a) => a.name === name);
    if (!account)
      throw refuse('numbers', 'NO_ACCOUNT', `There is no account "${name}".`);
    if (account.number)
      throw refuse(
        'numbers',
        'HAS_NUMBER',
        `${name} has the number ${account.number} already.`
      );
    if (account.isGroup || account.disabled)
      throw refuse(
        'numbers',
        'NOT_USABLE',
        `${name} is ${account.isGroup ? 'a group' : 'disabled'}.`
      );
    const its = await lookAt(fyo, account);
    const wrong = number === '33311' ? its.purchases : its.sales;
    if (its.sales && its.purchases)
      throw refuse(
        'numbers',
        'BOTH_SIDES',
        `${name} has VAT on sales and on purchases, and an account can have one number only. Use two new accounts with the numbers 33311 and 1331, and two new tax templates, from the first day of a month, or of a quarter if the company files by the quarter. Once the return for the period before that is filed, the accountant moves the credit in its [43] from ${name} to the new 1331, or the tax it has to pay to the new 33311, dated the last day of that period.`
      );
    if (wrong || !(its.sales + its.purchases))
      throw refuse(
        'numbers',
        'OTHER_SIDE',
        `${name} has no VAT on ${
          number === '33311' ? 'sales' : 'purchases'
        }, which ${number} is for.`
      );
    await refuseWaiting(fyo, name);
    const holder = accounts.find((a) => a.number === number);
    const why = holder && (await holderStays(fyo, holder));
    if (holder && why)
      throw refuse(
        'numbers',
        'NUMBER_IN_USE',
        `${holder.name} has the number ${number} and is in use: ${why}. Two accounts can't have one number.`,
        { holder: holder.name, number }
      );
    chosen.push({
      number,
      account,
      look: its,
      replaces: holder?.name ?? null,
    });
  }
  return chosen;
}

/** The drafts with this account that a request in this state is for. */
async function requestsFor(
  fyo: Fyo,
  name: string,
  status: 'pending' | 'approved'
): Promise<{ schemaName: string; name: string }[]> {
  const { drafts } = await accountUsage(fyo, name);
  if (!drafts.length) return [];
  const those = async (table: string, fields: string[]) =>
    (await fyo.db.getAllRaw(table, {
      fields,
      filters: { status },
    })) as Raw[];
  const refs = ['referenceType', 'referenceName'];
  const batches = (
    await those('AgentApprovalBatch', ['name', 'supersededBy'])
  ).filter((b) => !b.supersededBy);
  const items = batches.length
    ? ((await fyo.db.getAllRaw('AgentApprovalBatchItem', {
        fields: refs,
        filters: { batch: ['in', batches.map((b) => str(b.name))] },
      })) as Raw[])
    : [];
  const asked = new Set(
    [...(await those('AgentApproval', refs)), ...items].map(
      (r) => `${str(r.referenceType)} ${str(r.referenceName)}`
    )
  );
  return drafts.filter((d) => asked.has(`${d.schemaName} ${d.name}`));
}

/** VAT that waits for a payment, or a request that somebody still decides. */
async function refuseWaiting(fyo: Fyo, name: string) {
  const held = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['parent', 'account', 'payment_account'],
    })) as Raw[]
  ).find(
    (r) => r.payment_account && [r.account, r.payment_account].includes(name)
  );
  if (held)
    throw refuse(
      'numbers',
      'WAITS_FOR_PAYMENT',
      `The tax template ${str(
        held.parent
      )} moves VAT to or from ${name} when it is paid, and giving a number there hasn't been tried yet. Ask the accountant.`,
      { template: held.parent, account: name }
    );
  const [waiting] = await requestsFor(fyo, name, 'pending');
  if (waiting)
    throw refuse(
      'numbers',
      'REQUEST_WAITS',
      `${waiting.name} uses ${name} and waits for approval. Approve or reject it first.`,
      { document: waiting.name, account: name }
    );
}

/** Bills whose posting the cost rule changes after somebody approved it. */
const askedAgain = async (fyo: Fyo, chosen: Chosen[]) => {
  const account = chosen.find((c) => c.number === '1331')?.account.name ?? '';
  return (await requestsFor(fyo, account, 'approved'))
    .filter((d) => d.schemaName === ModelNameEnum.PurchaseInvoice)
    .map((d) => d.name);
};

/** What the yes brings beside the numbers themselves. */
interface Brings {
  cost: boolean;
  /** VAT before the return that the owner calls the first. */
  beforeFirst: VatBeforeFirst | null;
  /** Approved, not posted: they post otherwise then, so they are refused. */
  askAgain: string[];
  /** Others with the code only in the name: what the code means changes. */
  sameCodeInName: { number: VatNumber; accounts: string[] }[];
  /** Tax of posted sales and bills there isn't counted as VAT: no number. */
  notCounted: string[];
}

async function sameCodeInName(
  fyo: Fyo,
  chosen: Chosen[]
): Promise<Brings['sameCodeInName']> {
  const all = [...(await loadAccountIndex(fyo)).all.values()];
  return chosen
    .map(({ number, account }) => ({
      number,
      accounts: all
        .filter(
          (a) => a.code === number && !a.hasNumber && a.name !== account.name
        )
        .map((a) => a.name)
        .sort(),
    }))
    .filter((n) => n.accounts.length);
}

async function bringsOf(
  fyo: Fyo,
  chosen: Chosen[],
  input: VatNumbersInput
): Promise<Brings> {
  const first = firstFrom(input);
  await checkFirst(fyo, input);
  // With the account that has the other number already.
  const accounts = [
    ...chosen.map((c) => c.account.name),
    ...(await accountsOf(fyo))
      .filter((a) => VAT_NUMBERS.some((n) => n === a.number))
      .map((a) => a.name),
  ];
  const cost = await costRule(fyo, chosen);
  return {
    cost,
    beforeFirst: first ? await vatBeforeFirst(fyo, accounts, first) : null,
    askAgain: cost ? await askedAgain(fyo, chosen) : [],
    sameCodeInName: await sameCodeInName(fyo, chosen),
    // Disabled ones too: what is posted there stays.
    notCounted: input.takeBack
      ? []
      : (
          await looksOf(
            fyo,
            (
              await accountsOf(fyo)
            ).filter((a) => !chosen.some((c) => c.account.name === a.name))
          )
        ).map((x) => x.account),
  };
}

const stateOf = (chosen: Chosen[], input: VatNumbersInput, brings: Brings) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        !!input.takeBack,
        chosen.map((c) => [c.number, c.look, c.replaces]),
        input.lastReturn ?? null,
        input.firstReturn ?? null,
        brings,
      ])
    )
    .digest('hex');

interface Who {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

/** The first day of the first return, for a company that filed none. */
function firstFrom(input: VatNumbersInput): string | null {
  if (!input.firstReturn) return null;
  if (input.lastReturn)
    throw refuse(
      'firstReturn',
      'FILED_AND_NOT',
      'Give the last filed return, or say that none was filed, not both.'
    );
  return vatPeriod(input.firstReturn).fromDate;
}

/** "None was filed yet" has to fit what is saved here. */
async function checkFirst(fyo: Fyo, input: VatNumbersInput): Promise<void> {
  const period = input.firstReturn;
  if (!period) return;
  const { fromDate, toDate } = vatPeriod(period);
  if (await isOtherPeriod(fyo, fromDate, toDate))
    throw refuse(
      'firstReturn',
      'NOT_A_PERIOD',
      `By the filing frequency that is saved, ${period} isn't a period this company files for.`,
      { period }
    );
  const before = (await filedReturns(fyo)).all.filter((x) => x.to < fromDate);
  if (before.length)
    throw refuse(
      'firstReturn',
      'FILED_BEFORE',
      `The return for ${
        before[before.length - 1].period
      } is recorded as filed, so ${period} isn't the first. Give the last filed return, or take that record back first if it is wrong.`,
      { period: before[before.length - 1].period }
    );
}

/** The accounts themselves, each by its own checks. */
async function writeNumbers(
  fyo: Fyo,
  chosen: Chosen[],
  input: VatNumbersInput
) {
  for (const c of chosen) {
    if (c.replaces)
      await (await fyo.doc.getDoc(ModelNameEnum.Account, c.replaces)).delete();
    await syncWithNumber(
      await fyo.doc.getDoc(ModelNameEnum.Account, c.account.name),
      input.takeBack ? null : c.number
    );
  }
}

/** Writes all of it, in the transaction that is open. */
async function write(
  fyo: Fyo,
  chosen: Chosen[],
  input: VatNumbersInput,
  brings: Brings,
  who: Who
) {
  const firstReturnFrom = firstFrom(input);
  // Kept as delete_account keeps one: it is gone afterwards.
  const deleted = new Map<string, Raw>();
  for (const { replaces } of chosen)
    if (replaces)
      deleted.set(replaces, {
        ...(await findChartAccount(fyo, replaces, KEY)),
      });
  await writeNumbers(fyo, chosen, input);
  const filed = input.lastReturn
    ? await setVatFiled(fyo, input.lastReturn, who)
    : null;
  const detail = {
    numbers: chosen.map((c) => ({
      number: c.number,
      account: c.account.name,
      ...(c.replaces ? { deleted: c.replaces } : {}),
    })),
    ...(firstReturnFrom ? { firstReturnFrom } : {}),
    // One yes, two rows: this one names the other.
    ...(filed ? { filedReturn: filed.actionId, period: filed.period } : {}),
    state: stateOf(chosen, input, brings),
  };
  const action = input.takeBack ? TAKE_BACK_VAT_NUMBERS : GIVE_VAT_NUMBERS;
  const actionId = await recordApproverAction(
    fyo,
    { action, ...who, detail },
    {
      id: await nextActionId(fyo),
      token: requireApproverToken(fyo),
      rulesVersion: null,
      rulesHash: null,
    }
  );
  const audit = (
    kind: string,
    target: string,
    before: Raw,
    after: Raw | null
  ) =>
    fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `approver-action:${actionId}#${target}`,
        run: `approver-action:${actionId}`,
        source: action,
        kind,
        referenceType: APPROVER_ACTION,
        referenceName: actionId,
        targetType: ModelNameEnum.Account,
        targetName: target,
        before: JSON.stringify(before),
        after: JSON.stringify(after),
        note: `${action} by ${who.approverId} (owner): ${who.reason}`,
      })
      .sync();
  for (const { number, account, replaces } of chosen) {
    if (replaces)
      await audit(
        'AccountDeleted',
        replaces,
        deleted.get(replaces) ?? {},
        null
      );
    await audit(
      'AccountChanged',
      account.name,
      { accountNumber: input.takeBack ? number : null },
      { accountNumber: input.takeBack ? null : number }
    );
  }
  return { actionId, filed };
}

const UNDO = new Error('only tried');

/** The form for the last filed return, by the books with the numbers. */
async function lastReturnPage(
  fyo: Fyo,
  input: VatNumbersInput,
  period: string
) {
  let page: Awaited<ReturnType<typeof vatFiledPage>> | null = null;
  try {
    await withDbTransaction(fyo, async () => {
      await writeNumbers(fyo, await look(fyo, input), input);
      page = await vatFiledPage(fyo, period);
      throw UNDO;
    });
  } catch (e) {
    if (e !== UNDO) throw e;
  }
  return page;
}

/**
 * What the yes would do, with `state` for it. All of it is tried and undone,
 * so what would be refused then is refused here.
 */
export async function vatNumbersPreview(fyo: Fyo, input: VatNumbersInput) {
  const chosen = await look(fyo, input);
  const brings = await bringsOf(fyo, chosen, input);
  /** Pacioli's [40] and [43] beside the filed ones, if others than shown. */
  let own: unknown = null;
  let filedWords: string | null = null;
  try {
    await withDbTransaction(fyo, async () => {
      const { filed } = await write(fyo, chosen, input, brings, {
        approverId: 'preview',
        approverKind: 'human',
        reason: 'preview',
      });
      filedWords = filed?.words ?? null;
      throw UNDO;
    });
  } catch (e) {
    const details = e instanceof AgentToolError ? (e.details as Raw) : null;
    if (details?.reason === 'SHOWN_CHANGED') own = details.own;
    else if (e !== UNDO) throw e;
  }
  return {
    accounts: chosen.map((c) => ({
      number: c.number,
      replaces: c.replaces,
      ...c.look,
    })),
    own,
    filedWords,
    /** The VAT of new bills goes into the cost, or no longer does. */
    intoCost: brings.cost,
    beforeFirst: brings.beforeFirst,
    /** The oldest Pacioli that opens the company afterwards. */
    needs: VAT_NUMBERS_NEED,
    askAgain: brings.askAgain,
    sameCodeInName: brings.sameCodeInName,
    notCounted: brings.notCounted,
    state: stateOf(chosen, input, brings),
  };
}

export async function giveVatNumbers(
  fyo: Fyo,
  input: VatNumbersInput,
  who: Who,
  /** Asked again where it is written: a sign-in can have ended by then. */
  stillOwner: () => void = () => undefined
) {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      `${KEY}: only the owner gives an account its number, with the owner's approver key as a Human; a Delegate can't. ${NOTHING}`,
      { field: 'approverKind' }
    );
  return withDbTransaction(fyo, async () => {
    stillOwner();
    const chosen = await look(fyo, input);
    const brings = await bringsOf(fyo, chosen, input);
    if (input.state !== stateOf(chosen, input, brings))
      throw fieldError(
        `${KEY}.state`,
        `The books changed since this was shown, or it wasn't shown. Look at it again, then say yes. ${NOTHING}`,
        'CONFLICT',
        { reason: 'STATE_CHANGED' }
      );
    const { actionId, filed } = await write(fyo, chosen, input, brings, who);
    // Not in the preview: that is undone, but not in the settings in memory.
    if (!input.takeBack) await needVersion(fyo, VAT_NUMBERS_NEED);
    return {
      changed: true,
      actionId,
      numbers: chosen.map((c) => ({
        number: c.number,
        account: c.account.name,
      })),
      filedReturn: filed?.actionId ?? null,
      sameCodeInName: brings.sameCodeInName,
    };
  });
}

/** Only who can say yes may try what a yes would do. */
export function refuseTrialToOthers(
  kind: string,
  query: Record<string, unknown> | undefined
): void {
  if (!query?.vatNumbers || kind === 'owner') return;
  throw new AgentToolError(
    'OWNER_ONLY',
    `${KEY}: only the owner tries what giving an account its number would change, with the owner's approver key. ${NOTHING}`,
    { route: 'settings' }
  );
}

/**
 * The settings' query `vatNumbers`: empty for what the page starts from, or
 * the owner's choice as JSON for what a yes to it would do.
 */
export async function vatNumbersAsked(
  fyo: Fyo,
  query: Record<string, unknown> | undefined
): Promise<Record<string, unknown>> {
  const asked = query?.vatNumbers;
  if (typeof asked !== 'string') return {};
  if (!asked) return { vatNumbers: await vatNumbersPage(fyo) };
  // The yes is refused there (server/copyGuard.ts), so nothing is tried.
  refuseReadOnlyCopy(await companyCopy(fyo), 'page');
  let choice: unknown;
  try {
    choice = JSON.parse(asked);
  } catch {
    throw validationError([{ field: KEY, message: 'JSON, as for the save' }]);
  }
  const issues: FieldIssue[] = [];
  const parsed = askedInput.parse(choice, KEY, issues);
  if (!parsed || issues.length) throw validationError(issues);
  const { lastPeriod, ...input } = parsed as VatNumbersInput & {
    lastPeriod?: string | null;
  };
  if (lastPeriod)
    return { vatNumbersFiled: await lastReturnPage(fyo, input, lastPeriod) };
  return {
    vatNumbersPreview: await vatNumbersPreview(fyo, input),
  };
}
