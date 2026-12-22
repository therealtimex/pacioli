/**
 * Pacioli (#137, task hh4, VN-4): a Vietnamese household business's opening
 * list, form 01/BK-HTK (regional/vnHouseholdOpeningList.ts), a preview read
 * from the books. Nothing is stored, posted or sent.
 *
 * - **The day:** the form's 31/12/2025 by default. A household whose PIT on
 *   taxable income starts later than 01/01/2026 (its latest switch to
 *   `taxableIncome`) lists at the day before (Pacioli's reading, said). An
 *   agent may name the day.
 * - **Section I, stock:** the stock ledger on the day (`stockBalance`), one
 *   row per item, its stores and batches summed: the item, its unit, the
 *   quantity and the ledger's value.
 * - **Section II, machinery and equipment:** the fixed-asset register on
 *   the day (`fixedAssetRegister`): each asset in service and not disposed,
 *   quantity 1, its value the remaining value (cost less depreciation to
 *   the day; VN-Q11), the cost and the depreciation beside it.
 * - **Who must keep it** (`applies`): a `taxableIncome` status in force the
 *   day after, or the year's revenue (511, to the day) at 3 billion or
 *   more. Otherwise the list is given with words that it isn't required.
 * - **Checks:** section I's value = the stock accounts' balance on the day
 *   (`stockValueTie`); the register = its accounts' balances
 *   (`register.ledger.ties`), naming the accounts with a balance and no
 *   registered asset (task fa4).
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { fixedAssetRegister } from 'models/fixedAssets/fixedAssets';
import { stockBalance, stockValueTie } from 'models/inventory/stockReads';
import { ModelNameEnum } from 'models/types';
import {
  HOUSEHOLD_OPENING_LIST_DAY,
  HOUSEHOLD_OPENING_LIST_FIRST_YEAR,
  HOUSEHOLD_OPENING_LIST_FORM,
  HOUSEHOLD_OPENING_LIST_READING,
  HOUSEHOLD_OPENING_LIST_REVENUE,
  HOUSEHOLD_OPENING_LIST_SOURCES,
  HOUSEHOLD_OPENING_LIST_WORDS,
  HouseholdOpeningListNote,
} from 'regional/vnHouseholdOpeningList';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_STOCK_LEDGER_WORDS,
  householdAmountWords,
} from 'regional/vnHouseholdTax';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { revenueVouchers } from './books/revenue';
import { taxCodeOf } from './companyProfile';
import { fieldError } from './errors';
import {
  householdTaxStatusHistory,
  householdTaxStatusOn,
  requireHouseholdOn,
} from './household';
import { moneyToString } from './money';

const fill = (w: HouseholdWords, vars: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(w).map(([k, v]) => [
      k,
      v.replace(/\{(\w+)\}/g, (_, x: string) => vars[x] ?? `{${x}}`),
    ])
  ) as HouseholdWords;

const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

const shiftDay = (d: string, by: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + by);
  return t.toISOString().slice(0, 10);
};

const isDay = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** A quantity as the form prints it: no float noise. */
const qty = (n: number) => String(Number(n.toFixed(6)));

/**
 * The first day of the latest run of PIT on taxable income that starts
 * after 01/01/2026 (a later switch), or null: the form's own day then.
 */
export async function laterIncomeSwitch(fyo: Fyo): Promise<string | null> {
  const history = await householdTaxStatusHistory(fyo);
  const firstDay = `${HOUSEHOLD_OPENING_LIST_FIRST_YEAR}-01-01`;
  const on = (d: string) =>
    history.filter((h) => h.effectiveFrom <= d).pop()?.status ?? null;
  let start: string | null = null;
  for (const h of history) {
    if (h.status !== 'taxableIncome') continue;
    if (on(shiftDay(h.effectiveFrom, -1)) === 'taxableIncome') continue;
    // The last row of its day decides it (as householdTaxStatusOn).
    if (on(h.effectiveFrom) !== 'taxableIncome') continue;
    start = h.effectiveFrom;
  }
  return start && start > firstDay ? start : null;
}

export async function householdOpeningList(fyo: Fyo, asked?: string) {
  if (asked !== undefined && !isDay(asked))
    throw fieldError('asOf', `"${asked}" is not a date (YYYY-MM-DD).`);
  const switchDay = asked === undefined ? await laterIncomeSwitch(fyo) : null;
  const asOf =
    asked ?? (switchDay ? shiftDay(switchDay, -1) : HOUSEHOLD_OPENING_LIST_DAY);
  const next = shiftDay(asOf, 1);
  await requireHouseholdOn(
    fyo,
    next,
    '01/BK-HTK is for a household business. Nothing was worked out.'
  );
  const money = (m: Money) => moneyToString(m);
  const zero = fyo.pesa(0);
  const F = HOUSEHOLD_OPENING_LIST_FORM;

  // Who must keep it.
  const status =
    (await householdTaxStatusOn(fyo, next)).inForce?.status ?? null;
  const yearRevenue = (
    await revenueVouchers(fyo, `${asOf.slice(0, 4)}-01-01`, asOf)
  ).reduce((a, v) => a.add(v.net), zero);
  const overRevenue = yearRevenue.gte(fyo.pesa(HOUSEHOLD_OPENING_LIST_REVENUE));
  const applies = status === 'taxableIncome' || overRevenue;

  // Section I: the stock ledger, one row per item.
  const items = new Map<string, { quantity: number; value: Money }>();
  for (const r of (await stockBalance(fyo, { asOf })).rows) {
    const x = items.get(r.item) ?? { quantity: 0, value: zero };
    items.set(r.item, {
      quantity: x.quantity + r.quantity,
      value: x.value.add(r.value),
    });
  }
  const itemInfo = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Item, {
        fields: ['name', 'itemCode', 'itemGroup', 'unit'],
      })) as Record<string, unknown>[]
    ).map((r) => [String(r.name), r])
  );
  const stockRows = [...items]
    .filter(([, x]) => x.quantity !== 0 || !x.value.isZero())
    .sort(([a], [b]) => a.localeCompare(b, 'vi'))
    .map(([item, x], i) => {
      const info = itemInfo.get(item);
      return {
        no: i + 1,
        item,
        itemCode: (info?.itemCode as string) || null,
        itemGroup: (info?.itemGroup as string) || null,
        unit: (info?.unit as string) || null,
        quantity: qty(x.quantity),
        value: money(x.value),
      };
    });
  const stockValue = [...items.values()].reduce((a, x) => a.add(x.value), zero);
  const stockQuantity = stockRows.reduce((a, r) => a + Number(r.quantity), 0);

  // Section II: the register, each asset in service and held.
  const register = await fixedAssetRegister(fyo, asOf);
  const held = register.lines.filter(
    (l) => l.status === 'In service' || l.status === 'Fully depreciated'
  );
  const notInService = register.lines.filter(
    (l) => l.status === 'Not in service'
  );
  const assetRows = held
    .slice()
    .sort((a, b) => a.assetName.localeCompare(b.assetName, 'vi'))
    .map((l, i) => ({
      no: i + 1,
      asset: l.asset,
      name: l.assetName,
      unit: F.assetUnit,
      quantity: '1',
      value: money(l.netBookValue),
      cost: money(l.cost),
      accumulated: money(l.accumulated),
      inServiceDate: l.inServiceDate,
      status: l.status,
    }));
  const assetValue = held.reduce((a, l) => a.add(l.netBookValue), zero);

  // Checks against the ledger.
  const unregistered = register.ledger.unregisteredAccounts;
  const tie = await stockValueTie(fyo, asOf);
  const checks = [
    {
      id: 'stock-equals-ledger',
      words: {
        vi: 'Giá trị hàng tồn kho (mục I) = số dư các tài khoản hàng tồn kho',
        en: 'Section I’s value = the stock accounts’ balance',
        pl: 'Wartość sekcji I = saldo kont zapasów',
      } as HouseholdWords,
      ties: tie.ties && tie.stockValue.eq(stockValue),
      list: money(stockValue),
      ledger: money(tie.ledger),
    },
    {
      id: 'register-equals-ledger',
      words: {
        vi: 'Sổ tài sản cố định = số dư các tài khoản tài sản cố định và hao mòn',
        en: 'The fixed-asset register = its asset and depreciation accounts’ balances',
        pl: 'Rejestr środków trwałych = salda kont środków i umorzenia',
      } as HouseholdWords,
      ties: register.ledger.ties,
      list: money(register.totals.netBookValue),
      ledger: money(
        [
          ...register.ledger.assetAccounts,
          ...register.ledger.accumulatedAccounts,
          ...unregistered,
        ].reduce(
          (a, r) =>
            r.reconciliation.kind === 'asset'
              ? a.add(r.balance)
              : a.sub(r.balance),
          zero
        )
      ),
      // Task fa4 (#246 round 4): the accounts with a balance and no asset in
      // the register, and what to do about each.
      unregisteredAccounts: unregistered.map((r) => ({
        account: r.account,
        kind: r.reconciliation.kind,
        ledger: money(r.balance),
        reason: r.reason,
        registeredFrom: r.registeredFrom,
        registeredAssets: r.registeredAssets,
        words: r.reconciliation.words as HouseholdWords,
      })),
    },
  ];

  const profile = await taxCodeOf(fyo);
  const taxCode = profile?.value ?? null;
  const company =
    ((
      await fyo.db.getSingleValues({
        fieldname: 'companyName',
        parent: 'AccountingSettings',
      })
    )[0]?.value as string) || null;

  const notes: { key: HouseholdOpeningListNote; words: HouseholdWords }[] = [];
  const note = (
    key: HouseholdOpeningListNote,
    vars: Record<string, string> = {}
  ) =>
    notes.push({ key, words: fill(HOUSEHOLD_OPENING_LIST_WORDS[key], vars) });
  if (switchDay) note('laterSwitch', { start: ddmmyyyy(switchDay) });
  else if (asked !== undefined && asked !== HOUSEHOLD_OPENING_LIST_DAY)
    note('askedDay', { date: ddmmyyyy(asOf) });
  if (!applies)
    note('notRequired', {
      next: ddmmyyyy(next),
      from: ddmmyyyy(`${asOf.slice(0, 4)}-01-01`),
      date: ddmmyyyy(asOf),
    });
  if (!taxCode) note('taxCodeMissing');
  if (assetRows.length) note('assetValue', { date: ddmmyyyy(asOf) });
  if (stockRows.length + assetRows.length > 1) note('quantityCount');
  note('notCovered');
  // The form's own due date for its own day; Pacioli's reading for a
  // later switch; none for a day an agent named (askedDay says the form's).
  if (asOf === HOUSEHOLD_OPENING_LIST_DAY)
    note(applies ? 'due' : 'dueIfNeeded');
  else if (switchDay) note('laterDue', { start: ddmmyyyy(switchDay) });

  return {
    form: F.code,
    title: F.title,
    asOf,
    preview: true as const,
    posted: false as const,
    filed: false as const,
    reading: fill(HOUSEHOLD_OPENING_LIST_READING, { date: ddmmyyyy(asOf) }),
    sources: HOUSEHOLD_OPENING_LIST_SOURCES,
    header: {
      taxpayer: { code: F.header.taxpayer, value: company },
      taxCode: { code: F.header.taxCode, value: taxCode },
    },
    applies: {
      required: applies,
      status,
      statusOn: next,
      yearRevenue: money(yearRevenue),
      yearRevenueFrom: `${asOf.slice(0, 4)}-01-01`,
      threshold: money(fyo.pesa(HOUSEHOLD_OPENING_LIST_REVENUE)),
    },
    ...(switchDay ? { switchedOn: switchDay } : {}),
    columns: F.columns,
    sections: [
      {
        no: F.sections.stock.no,
        key: 'stock' as const,
        words: F.sections.stock.words,
        rows: stockRows,
        totals: {
          quantity: {
            code: F.sections.stock.totals.quantity,
            value: qty(stockQuantity),
          },
          value: {
            code: F.sections.stock.totals.value,
            value: money(stockValue),
          },
        },
        // task hh6 (hh4 follow-up 7): the stock ledger's items only, said;
        // no item but a balance on the stock accounts: what they hold.
        note: HOUSEHOLD_STOCK_LEDGER_WORDS.openingList,
        ledgerOnly:
          !stockRows.length && !tie.ledger.isZero()
            ? {
                asOf,
                stockAccounts: money(tie.ledger),
                words: fillReturnWords(
                  HOUSEHOLD_STOCK_LEDGER_WORDS.ledgerOnly,
                  {
                    amount: householdAmountWords(money(tie.ledger)),
                    date: ddmmyyyy(asOf),
                  }
                ),
              }
            : null,
      },
      {
        no: F.sections.equipment.no,
        key: 'equipment' as const,
        words: F.sections.equipment.words,
        rows: assetRows,
        totals: {
          quantity: {
            code: F.sections.equipment.totals.quantity,
            value: String(assetRows.length),
          },
          value: {
            code: F.sections.equipment.totals.value,
            value: money(assetValue),
          },
        },
      },
    ],
    total: {
      quantity: {
        code: F.total.quantity,
        value: qty(stockQuantity + assetRows.length),
      },
      value: { code: F.total.value, value: money(stockValue.add(assetValue)) },
    },
    /** Registered but not in service on the day: left out, named. */
    notInService: notInService.map((l) => ({
      asset: l.asset,
      name: l.assetName,
      inServiceDate: l.inServiceDate,
    })),
    checks,
    notes,
    note: 'Preview only: nothing is posted, stored or sent, and Pacioli never prepares personal returns.',
  };
}

export type HouseholdOpeningList = Awaited<
  ReturnType<typeof householdOpeningList>
>;
