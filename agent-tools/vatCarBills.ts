/**
 * Issue 381: bills on which a passenger car may be over the limit of what can
 * be deducted. Of a car with up to 9 seats, only the VAT on the first 1.6
 * billion đồng of its price can be, with exceptions (Decree 181/2025 Art.
 * 24(4)). The books don't say what an asset is, so the return asks, and names
 * the bill: it changes no figure.
 *
 * - A bill is named when its lines on tangible fixed assets, leased ones too,
 *   or on their purchase (2411) come to more than the limit before VAT, and
 *   the return deducts more than the VAT on the limit. One entered with that
 *   part in the cost already isn't.
 * - The limit is for each car, and the bill's lines don't say how many cars
 *   they are. The VAT over it is the most it can be: that of one car.
 * - Debit notes in the same return are taken off their bill. One in a later
 *   return isn't seen, nor are import duty and special consumption tax, which
 *   are in an imported car's price (Art. 5(2)).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  accountSideOf,
  IMPORT_VAT_ACCOUNT,
  isUnderCode,
} from 'models/baseModels/Tax/taxSide';
import { accountsBelow } from './accountsBelow';
import { CAR_LIMIT } from './carLimit';
import { closingPack } from 'models/closing/yearEnd';
import { refKey, toVnd } from 'models/regionalModels/vn/vndFigures';
import { ModelNameEnum } from 'models/types';
import { taxRowsByLine, VatListResult } from 'reports/vn/vatInvoiceList';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import type { ContractorBill } from './vatContractorBills';
import { namedDocuments } from './vatReturnSides';

const LIMIT = CAR_LIMIT;

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

export interface CarBill {
  invoice: string;
  /** Its lines on fixed assets, before VAT. */
  net: string;
  /** The most VAT over the limit that the return deducts. */
  vat: string;
}

export interface CarBillsIssue {
  code: 'BILLS_CAR_LIMIT';
  documents: string[];
  bills: CarBill[];
  message: string;
}

/**
 * The accounts a car is bought on: 211 and 212 (Circular 99), 2111 and 2112
 * (Circular 133), 2411. Not intangible assets: 213, and Circular 133's 2113;
 * on other charts 2113 is for vehicles.
 */
async function carAccounts(fyo: Fyo): Promise<Set<string>> {
  const intangible =
    (await closingPack(fyo)).kind === 'TT133' ? ['2113'] : ([] as string[]);
  // Asking once too often costs nothing: whatever number it has.
  return accountsBelow(fyo, ['211', '212', '2411'], {
    except: intangible,
    anyNumber: true,
  });
}

/** A bill's or debit note's line on a fixed asset, in đồng. */
export interface AssetLine {
  /** The row's own name, which stays. */
  line: string;
  item: string;
  /** The fixed asset's account, and the one its deducted VAT is on. */
  account: string;
  vatAccount: string;
  quantity: number;
  tax: string;
  /** Before VAT, after its share of every discount; a note's is below zero. */
  net: Units;
  /** What the return deducts for it. */
  vat: Units;
  /** The rate of what is deducted, in percent. */
  rate: number;
}

export interface AssetBill {
  document: string;
  /** The bill a debit note is for; else the document itself. */
  bill: string;
  isReturn: boolean;
  lines: AssetLine[];
  /** All its lines on fixed assets together. */
  net: Units;
  vat: Units;
  /** VAT there is on them, whether deducted or not. */
  charged: Units;
  /** The company owes some of the VAT itself, such as on an import. */
  owed: boolean;
}

/** The return's bills and debit notes with VAT deducted on a fixed asset. */
export async function assetBills(
  fyo: Fyo,
  list: VatListResult,
  /** Issue 298: contractors' VAT that the return leaves out. */
  leftOut: ContractorBill[]
): Promise<AssetBill[]> {
  const vatOf = new Map<string, Units>();
  for (const r of list.rows)
    if (!r.vatInCost)
      vatOf.set(r.invoice, (vatOf.get(r.invoice) ?? ZERO) + u(r.vat));
  for (const b of leftOut)
    vatOf.set(b.invoice, (vatOf.get(b.invoice) ?? ZERO) - b.vat);
  const accounts = await carAccounts(fyo);
  if (!vatOf.size || !accounts.size) return [];
  const lines = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['parent'],
    filters: { account: ['in', [...accounts]] } as never,
  })) as { parent: string }[];
  const rates = new Map(
    (list.vndFrom?.documents ?? []).map((d) => [refKey(d), d.rate])
  );
  const sides = new Map<string, 'input' | 'owed' | 'other'>();
  const sideOf = async (account: string) => {
    let side = sides.get(account);
    if (!side) {
      const vat = await accountSideOf(fyo, account);
      side =
        vat === 'purchase'
          ? 'input'
          : vat === 'sales' ||
            (await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT))
          ? 'owed'
          : 'other';
      sides.set(account, side);
    }
    return side;
  };

  const out: AssetBill[] = [];
  for (const invoice of new Set(lines.map((l) => l.parent))) {
    const inReturn = vatOf.get(invoice) ?? ZERO;
    if (inReturn === ZERO) continue;
    const doc = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      invoice
    )) as Invoice;
    await doc.loadTaxBase();
    const taxed = ((doc.items ?? []) as Doc[]).filter((i) => i.tax);
    const rate = rates.get(
      refKey({
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: invoice,
      })
    );
    const inVnd = (net: Money) =>
      u(
        (rate
          ? toVnd(fyo, net, String(rate))
          : inBooks(net, doc.exchangeRate || 1)
        ).store
      );
    const assets: (Omit<AssetLine, 'vat'> & { input: Units })[] = [];
    let net = fyo.pesa(0);
    let [all, input, charged] = [ZERO, ZERO, ZERO];
    let owed = false;
    for (const [i, rows] of (await taxRowsByLine(doc)).entries()) {
      const row = taxed[i];
      const isAsset = accounts.has(String(row.account));
      // Not a fee without VAT, such as for the registration.
      const counts = isAsset && rows.some((r) => r.details.rate > 0);
      if (counts) net = net.add(rows[0].fullAmount);
      let [ofLine, percent, vatAccount] = [ZERO, 0, ''];
      for (const { details, taxAmount } of rows) {
        const amount = u(taxAmount.store);
        const { account, rate, payment_account: later } = details;
        const side = await sideOf(account);
        const deducted =
          rate > 0 &&
          (side === 'input' || (!!later && (await sideOf(later)) === 'input'));
        if (deducted) all += amount;
        if (!isAsset) continue;
        if (side === 'owed') owed = true;
        if (deducted) {
          ofLine += amount;
          vatAccount ||= side === 'input' ? account : String(later);
          percent += rate;
        }
        // A duty in the cost stands against its own row below zero.
        if (rate > 0 || side === 'other') charged += amount;
      }
      input += ofLine;
      if (counts)
        assets.push({
          line: String(row.name),
          item: String(row.item),
          account: String(row.account),
          vatAccount,
          quantity: Number(row.quantity),
          tax: String(row.tax),
          net: inVnd(rows[0].fullAmount),
          input: ofLine,
          rate: percent,
        });
    }
    if (all === ZERO || input === ZERO) continue;
    // The return's own VAT, by the lines' shares: a stated VAT, or one in
    // another currency, isn't the rate's to the đồng.
    const share = (part: Units) => (inReturn * part) / all;
    out.push({
      document: invoice,
      bill: (doc.isReturn && (doc.returnAgainst as string)) || invoice,
      isReturn: !!doc.isReturn,
      lines: assets.map(({ input: part, ...line }) => ({
        ...line,
        vat: share(part),
      })),
      net: inVnd(net),
      vat: share(input),
      charged: share(charged),
      owed,
    });
  }
  return out;
}

/** The bills to ask about, from a return's purchase list in VND. */
export async function carBills(
  fyo: Fyo,
  list: VatListResult,
  leftOut: ContractorBill[],
  money: (v: Units) => string = formatUnits
): Promise<CarBill[]> {
  /** By bill, with its debit notes: price, VAT deducted, VAT there is. */
  const found = new Map<string, { net: Units; vat: Units; charged: Units }>();
  for (const { bill, net, vat, charged } of await assetBills(
    fyo,
    list,
    leftOut
  )) {
    const at = found.get(bill) ?? { net: ZERO, vat: ZERO, charged: ZERO };
    at.net += net;
    at.vat += vat;
    at.charged += charged;
    found.set(bill, at);
  }

  const DONG = parseUnits('1')!;
  const bills: CarBill[] = [];
  for (const [invoice, { net, vat, charged }] of found) {
    // Also a debit note without its bill: it is below zero.
    if (net <= LIMIT) continue;
    const over = vat - (charged * LIMIT) / net;
    const whole = ((over + DONG / 2n) / DONG) * DONG;
    if (over > ZERO && whole > ZERO)
      bills.push({ invoice, net: money(net), vat: money(whole) });
  }
  return bills.sort((a, b) => a.invoice.localeCompare(b.invoice));
}

/** The question, for the agent; the page has it in the session's language. */
export function carBillsIssue(bills: CarBill[]): CarBillsIssue | null {
  if (!bills.length) return null;
  const who = namedDocuments(
    bills.map(
      (b) => `${b.invoice} (${b.net} before VAT, up to ${b.vat} over the limit)`
    )
  );
  return {
    code: 'BILLS_CAR_LIMIT',
    documents: bills.map((b) => b.invoice),
    bills,
    message: `Bills with more than 1.6 billion đồng before VAT on fixed assets: ${who}. Tell the Human that the VAT return page asks whether there is a passenger car with up to 9 seats on one of them that costs more than 1.6 billion đồng before VAT. If there is, only the VAT on the first 1.6 billion of each such car can be deducted, unless it is used in the business of carrying goods or passengers, of tourism or of hotels, or a car dealer has it for display and test drives (Decree 181/2025 Art. 24(4)). The amount over the limit is for one car; with several on a bill it is less. The price of a car the company imported itself includes import duty and special consumption tax, which aren't counted here. This return applies the limit once the owner has answered on the VAT return page, which asks about each bill: send them there before the return is filed. Only they can answer; don't suggest an answer, a price or a number of cars.`,
  };
}
