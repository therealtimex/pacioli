/**
 * Task set3 (Product/UX's settings audit §2, §3.4): the choices the agent
 * sets, in one read for the owner's Settings page (`GET /api/view/settings`).
 * Read only: nothing here writes, and no core rule changes. Each value is
 * what the core reads when it posts:
 *
 * - selling: part payments, the default payment terms, the pricing
 *   switches and the discount account, each document type's default series
 *   with the name its next document takes, and how many tills there are;
 * - stock (null while stock is off): the valuation method, fixed once a
 *   stock ledger entry exists (the core refuses a change then), the default
 *   location and the stock accounts;
 * - accounts: the exchange gain, loss and revaluation, write-off, round-off
 *   and discount accounts (stored names, as the ledger shows them);
 * - payroll: the payroll mappings' names;
 * - approvals: the owner's approver name, how many named approvers can
 *   sign in, and the day the books are closed up to;
 * - agentKey: whether agents need their key now, and why (issue 363). The
 *   owner sets that, not the agent.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { getPeriodLock } from 'models/closing/periodLock';
import { agentKeyNeed } from './agentKeyAlways';
import { livePersonNames, loadPersonCredentials } from './personCredential';
import { ownerApproverName } from './selfApproval';
import { numberSeriesFor, SERIES_TYPES } from './tools/numberSeries';
import { PAYROLL_MAPPING } from './tools/payrollImport';
import type { SettingsView, SettingsViewNumbering } from './viewTypes';

export type { SettingsView, SettingsViewNumbering };

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v : null;
const days = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || !Number.isFinite(n) || n <= 0
    ? null
    : n;
};

/** Always listed (every company sells); the core's order starts with it. */
const ALWAYS = 'SalesInvoice';

/**
 * Each document type's default series and its next name, for the types the
 * company uses: one with documents, or a number issued (a discarded draft
 * keeps its number used), and sales invoices always.
 */
async function numbering(fyo: Fyo): Promise<SettingsViewNumbering[]> {
  const out: SettingsViewNumbering[] = [];
  // The core's order (numberSeriesDefaultsMap): sales invoices first.
  for (const schemaName of SERIES_TYPES) {
    const t = await numberSeriesFor(fyo, schemaName);
    const s = t.series.find((x) => x.prefix === t.defaultPrefix);
    if (!s) continue;
    if (schemaName !== ALWAYS && !s.documents && !s.lastIssued) continue;
    out.push({ schemaName, prefix: s.prefix, nextName: s.nextName });
  }
  return out;
}

export async function settingsView(fyo: Fyo): Promise<SettingsView> {
  const acc = fyo.singles.AccountingSettings;
  const inv = fyo.singles.InventorySettings;
  const stockOn = Boolean(acc?.enableInventory);
  const lock = await getPeriodLock(fyo);
  // The named approvers in force: the file's list, read once.
  await loadPersonCredentials(fyo);
  const payroll = (
    (await fyo.db.getAllRaw(PAYROLL_MAPPING, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  return {
    selling: {
      partialPayments: Boolean(acc?.enablePartialPayment),
      paymentTerms: {
        salesDays: days(acc?.salesPaymentTermDays),
        purchaseDays: days(acc?.purchasePaymentTermDays),
      },
      pricing: {
        pricingRules: Boolean(acc?.enablePricingRule),
        coupons: Boolean(acc?.enableCouponCode),
        discounting: Boolean(acc?.enableDiscounting),
        discountAccount: text(acc?.discountAccount),
      },
      numbering: await numbering(fyo),
      tills: await fyo.db.count(ModelNameEnum.POSProfile),
    },
    stock: stockOn
      ? {
          valuationMethod:
            text(inv?.valuationMethod) === 'MovingAverage'
              ? 'MovingAverage'
              : 'FIFO',
          // The core refuses a valuation change once stock has posted
          // (get_inventory_settings' valuationMethodLocked, the same test).
          fixed: (await fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0,
          defaultLocation: text(inv?.defaultLocation),
          stockInHand: text(inv?.stockInHand),
          stockReceivedButNotBilled: text(inv?.stockReceivedButNotBilled),
          costOfGoodsSold: text(inv?.costOfGoodsSold),
        }
      : null,
    accounts: {
      exchangeGain: text(acc?.exchangeGainAccount),
      exchangeLoss: text(acc?.exchangeLossAccount),
      exchangeRevaluation: text(acc?.exchangeRevaluationAccount),
      writeOff: text(acc?.writeOffAccount),
      roundOff: text(acc?.roundOffAccount),
      discount: text(acc?.discountAccount),
    },
    payroll: { mappings: payroll },
    approvals: {
      ownerApproverName: await ownerApproverName(fyo),
      namedApprovers: livePersonNames(fyo, 'approver').length,
      lockDate: lock.lockDate ?? null,
    },
    agentKey: await agentKeyNeed(fyo),
  };
}
