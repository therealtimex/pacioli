/**
 * The till receipt's model (#21, lead tools-task r10): a till sale's
 * invoice draft (or a return), its `TillSession` and its payments, read as
 * stored. The renderer is receipt.ts.
 *
 * - The number is the invoice's own name, the one that posts.
 * - The lines, taxes and totals are the invoice's (the print model's), as
 *   the session's batch signs them: nothing is recomputed. The discount
 *   total is the invoice's own (`getTotalDiscount`); the loyalty amount is
 *   what the redeemed points post (`getPostedLoyaltyValue`), at the value
 *   they had when the sale was rung up; the grand total, stored, is after
 *   both.
 * - The payments are the session's Payment documents against this invoice
 *   (split tender: one per method), cancelled ones left out.
 * - Cash tendered is stored on the session's cash payment (`Payment.
 *   cashTendered`, core d5c4621e; the sale route records it): the cash
 *   payments show as tendered and the change is tendered − cash, on the
 *   first print and every reprint alike. Nothing stored: cash shows as
 *   recorded and no change line.
 * - `cashTendered` given (lead tools-task r16): it must agree with the
 *   stored value, or it is refused. With nothing stored it is refused too
 *   (lead tools-task r31: every till sale stores it since agent-dev's sale
 *   route, master 8a48ff36), so no receipt shows a tendered amount or a
 *   change the books don't hold. A sale recorded before then prints cash as
 *   recorded, with no change line.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { companyTimeZone } from 'models/companyTimeZone';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { moneyToString } from '../money';
import { batchOfLines } from '../till/returnBatches';
import { printModel, printedPoints } from './printModel';
import { ReceiptLanguage, ReceiptModel, receiptLanguage } from './receipt';
import { taxIdLabel } from './language';
import { sgReceiptOf } from './sgReceipt';

const SALES_INVOICE = 'SalesInvoice';

export interface TillReceiptOptions {
  language?: ReceiptLanguage;
  /**
   * The cash the customer handed over (all cash methods together): checked
   * against the stored value, refused if it disagrees or nothing is stored.
   * Not needed: the receipt reads the stored value.
   */
  cashTendered?: string;
}

export interface TillReceipt extends ReceiptModel {
  /** The invoice's state: a till sale is a draft until its session posts. */
  status: 'draft' | 'submitted';
}

function units(v: string): Units {
  return parseUnits(v) ?? ZERO;
}

export async function tillReceiptModel(
  fyo: Fyo,
  invoice: string,
  options: TillReceiptOptions = {}
): Promise<TillReceipt> {
  const doc = await loadDoc(fyo, SALES_INVOICE, invoice, 'invoice');
  const session = (doc.tillSession as string | undefined) || null;
  if (!session) {
    throw fieldError(
      'invoice',
      `SalesInvoice "${invoice}" is not a till sale (it has no tillSession); print it with print_document`,
      'VALIDATION_ERROR',
      { receiptCode: 'NOT_A_TILL_SALE' }
    );
  }
  if (doc.cancelled) {
    throw new AgentToolError(
      'CONFLICT',
      `invoice: SalesInvoice "${invoice}" is cancelled; a cancelled sale has no receipt`,
      {
        field: 'invoice',
        issues: [{ field: 'invoice', message: 'is cancelled' }],
        receiptCode: 'CANCELLED',
      }
    );
  }
  const pm = await printModel(fyo, SALES_INVOICE, invoice, 'invoice');
  const decimals = pm.numberStyle.decimals;
  const show = (u: Units) => formatUnits(u, decimals);
  /** A stored amount at the currency's minor unit (more places kept). */
  const norm = (v: string) => show(units(v));

  const [till] = (await fyo.db.getAllRaw('TillSession', {
    fields: ['name', 'till', 'cashier'],
    filters: { name: session },
  })) as { name: string; till: string | null; cashier: string | null }[];

  const isReturn = Boolean(doc.returnAgainst);
  const sign = isReturn ? -1n : 1n;

  // Taxes: the stored rows, added.
  const taxTotal = pm.taxes.reduce((t, x) => t + units(x.amount), ZERO);

  // Issue 120 (L43): the lines, the Discount row and the points are all
  // read with the discounting the sale was made with, never today's
  // setting alone (the owner may have switched discounting off since), the
  // way its posting reads it (Invoice.loadPostedDiscounting): a posted sale
  // or return by the discounting it stored when posted (postedDiscounting,
  // task pd1), else its stored totals, else on (#167); a till draft by its
  // saved totals (#159); a return draft as its invoice posted (#125). A
  // draft is read as the close will post it.
  // The doc is this read's own (loadDoc skips the cache).
  const sale = doc as Invoice;
  await sale.loadPostedDiscounting();
  // #122: a discount after tax and the points carry their own tax, which
  // the tax rows leave out, so both are shown as posted, less that tax: the
  // parts add up to the total (zero carve on an invoice posted before #122).
  await sale.loadTaxBase();
  // A return with its discount after tax: what its stored totals leave,
  // the model's own rule for a stored one (Invoice.getCarvedTotalDiscount),
  // a draft's too: a draft read fresh has lost its completion's remainder,
  // so its own figures don't add up. It is the part the discount gives
  // back (total − before tax − tax), a magnitude, so a refund drawn without
  // the minus adds up as read; where the stored totals say the discount
  // runs the other way it keeps that sign, and still adds up: a partial
  // credit note after tax mixing an amount line and a percentage line,
  // stored before #158, over-credited.
  const abs = (u: Units) => (u < ZERO ? -u : u);
  const discountTotal =
    isReturn && doc.discountAfterTax
      ? show(
          units(pm.totals?.grandTotal ?? '0') -
            units(pm.totals?.netTotal ?? '0') -
            taxTotal
        )
      : norm(moneyToString(sale.getCarvedTotalDiscount().abs()));

  // Loyalty: the points redeemed, at the value they had when the sale was
  // rung up (#176, #178), less the tax they carry (#122).
  let loyaltyRedeemed: ReceiptModel['loyaltyRedeemed'] = null;
  const points = Number(doc.loyaltyPoints ?? 0);
  if (
    !isReturn &&
    doc.redeemLoyaltyPoints &&
    points > 0 &&
    doc.loyaltyProgram
  ) {
    const { amount, worth } = await printedPoints(sale);
    loyaltyRedeemed = {
      points: String(points),
      amount: norm(amount),
      ...(worth ? { worth: norm(worth) } : {}),
    };
  }

  // #201 part 2: the points a return gives back, as the sale's row shows
  // what it redeemed: at the value they posted, and what they were worth.
  let loyaltyReturned: ReceiptModel['loyaltyReturned'] = null;
  if (isReturn && doc.redeemLoyaltyPoints && points > 0 && doc.loyaltyProgram) {
    const { amount, worth } = await printedPoints(sale);
    loyaltyReturned = {
      points: String(points),
      amount: norm(amount),
      ...(worth ? { worth: norm(worth) } : {}),
    };
  }

  const codes = ((doc.coupons as Doc[] | undefined) ?? [])
    .map((r) => (r.coupons as string) || '')
    .filter(Boolean);

  // The session's payments against this invoice.
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: SALES_INVOICE, referenceName: invoice },
  })) as { parent: string; amount: unknown }[];
  const byPayment = new Map<string, Units>();
  for (const r of rows)
    byPayment.set(
      r.parent,
      (byPayment.get(r.parent) ?? ZERO) + units(String(r.amount ?? '0'))
    );
  const payDocs = byPayment.size
    ? ((await fyo.db.getAllRaw('Payment', {
        fields: [
          'name',
          'paymentMethod',
          'cancelled',
          'tillSession',
          'cashTendered',
        ],
        filters: { name: ['in', [...byPayment.keys()]] },
        orderBy: 'name',
        order: 'asc',
      })) as {
        name: string;
        paymentMethod: string | null;
        cancelled: unknown;
        tillSession: string | null;
        cashTendered: unknown;
      }[])
    : [];
  const methodTypes = new Map(
    (
      (await fyo.db.getAllRaw('PaymentMethod', {
        fields: ['name', 'type'],
      })) as { name: string; type: string }[]
    ).map((m) => [m.name, m.type])
  );
  const live = payDocs.filter((p) => !p.cancelled && p.tillSession === session);
  const isCash = (p: { paymentMethod: string | null }) =>
    methodTypes.get(p.paymentMethod ?? '') === 'Cash';
  const cash = live
    .filter(isCash)
    .reduce((t, p) => t + abs(byPayment.get(p.name) ?? ZERO), ZERO);

  // verifier-2 r15: a cash payment that also pays another sale (one
  // handover for a basket rung up as two sales): the tendered amount
  // belongs to the whole payment, so this sale's receipt cannot show the
  // change.
  const cashLive = live.filter(isCash);
  const shared = cashLive.length
    ? (
        (await fyo.db.getAllRaw('PaymentFor', {
          fields: ['parent', 'referenceName'],
          filters: { parent: ['in', cashLive.map((p) => p.name)] },
        })) as { parent: string; referenceName: string }[]
      ).filter((r) => r.referenceName !== invoice)
    : [];
  const storedOf = (p: { cashTendered: unknown }) =>
    units(String(p.cashTendered ?? '0'));
  const storedOn = cashLive.filter((p) => storedOf(p) !== ZERO);
  // The stored tendered amount: each cash payment's own, or its share
  // where none is stored. Not for a refund or a shared payment.
  const stored =
    !isReturn && storedOn.length && !shared.length
      ? cashLive.reduce(
          (t, p) =>
            t +
            (storedOf(p) !== ZERO
              ? storedOf(p)
              : abs(byPayment.get(p.name) ?? ZERO)),
          ZERO
        )
      : null;

  const tendered: Units | null = stored;
  if (options.cashTendered !== undefined) {
    const given = parseUnits(options.cashTendered);
    if (isReturn || cash === ZERO) {
      throw fieldError(
        'cashTendered',
        isReturn
          ? 'a refund has no cash tendered'
          : `SalesInvoice "${invoice}" has no cash payment in its session`
      );
    }
    if (shared.length) {
      const pay = shared[0].parent;
      const others = [
        ...new Set(
          shared.filter((r) => r.parent === pay).map((r) => r.referenceName)
        ),
      ];
      throw fieldError(
        'cashTendered',
        `the cash tendered belongs to ${pay}, which also pays ${others.join(
          ', '
        )}; this receipt cannot show the change for it. Print without cashTendered (the change is the tendered amount less ${pay}'s whole amount)`,
        'VALIDATION_ERROR',
        { receiptCode: 'PAYMENT_SHARED', payment: pay, alsoPays: others }
      );
    }
    if (stored !== null) {
      if (given !== stored)
        throw fieldError(
          'cashTendered',
          `disagrees with the ${show(stored)} stored on ${storedOn
            .map((p) => p.name)
            .join(
              ', '
            )}; the receipt reads the stored value: print without cashTendered`
        );
    } else {
      // Nothing stored: a sale recorded before the sale route stored it
      // (lead tools-task r31: the fallback that showed a given value is
      // gone). Its receipt shows cash as recorded and no change.
      throw fieldError(
        'cashTendered',
        `nothing is stored on ${cashLive
          .map((p) => p.name)
          .join(
            ', '
          )} (a sale recorded before the till stored the cash handed over); its receipt shows cash as recorded and no change: print without cashTendered`,
        'VALIDATION_ERROR',
        { receiptCode: 'CASH_TENDERED_NOT_STORED' }
      );
    }
  }

  const payments: ReceiptModel['payments'] = [];
  let cashShown = false;
  for (const p of live) {
    const method = p.paymentMethod || 'Payment';
    const amount = abs(byPayment.get(p.name) ?? ZERO) * sign;
    if (tendered !== null && isCash(p)) {
      // Cash as tendered, once for all cash payments.
      if (!cashShown) payments.push({ method, amount: show(tendered) });
      cashShown = true;
      continue;
    }
    payments.push({ method, amount: show(amount) });
  }

  // A line's discount: the invoice's own for that line
  // (Invoice.getDiscountAmount, as getItemDiscountAmount adds it up for the
  // posting), without its sign, to the minor unit, in every country: an
  // amount is off each unit (rd2, #133), so the line's is that amount
  // times the quantity; a percentage (a pricing rule's too) is of the
  // line's amount, or of its amount with tax when the discount is after
  // tax. So it is the discount the A4 shows on the line (printModel's, per
  // unit), for the whole line. With the discount after tax it keeps the
  // tax it carries; the Discount row above shows the posted total, less
  // that tax (#122). Read with the discounting the sale was made with
  // (`sale`, above). The model's figures are magnitudes: on a refund the
  // renderers draw the discounts as giving back (receipt.ts).
  //
  // Print sweep 2 (D, the lead's L21): it was the line's amount less its
  // stored discounted total, which with the discount after tax is a total
  // after tax, so it mixed a pre-tax amount with an after-tax total.
  const items = (doc.items as Doc[] | undefined) ?? [];
  const lineDiscount = (i: number) => {
    const row = items[i];
    if (!row) return norm('0');
    const off = sale.getDiscountAmount(row as never).abs();
    return norm(moneyToString(off));
  };

  const country = (fyo.singles.AccountingSettings?.country as string) ?? null;
  // #84 (lead core2 r105 item 3): the sale's instant (UTC, `Z`), never
  // the machine's wall clock; the receipt prints it in the company's zone,
  // named. With no stored time, the invoice's date only.
  const created = doc.created as Date | string | undefined;
  const createdAt =
    created instanceof Date
      ? created
      : typeof created === 'string' && created
      ? new Date(created)
      : null;
  const at =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? createdAt.toISOString()
      : pm.date ?? '';
  const { timeZone } = await companyTimeZone(fyo);
  // Issue 464: which batch each line's goods came back into.
  const batches = isReturn
    ? await batchOfLines(
        fyo,
        pm.name,
        items as unknown as Record<string, unknown>[],
        true
      )
    : [];
  // #120 SG6b-1: a GST-registered Singapore company's part (sgReceipt.ts).
  const sg = await sgReceiptOf(fyo, doc, norm, isReturn);

  return {
    status: pm.status === 'submitted' ? 'submitted' : 'draft',
    language: receiptLanguage(country, options.language),
    taxIdLabel: taxIdLabel(country, receiptLanguage(country, options.language)),
    company: {
      name: pm.company.name,
      address: pm.company.address?.lines ?? [],
      taxId: pm.company.taxId,
    },
    number: pm.name,
    session,
    till: till?.till ?? '',
    at,
    timeZone,
    customer: pm.party?.name ?? '',
    currency: pm.currency,
    lines: pm.lines.map((l, i) => ({
      itemName: l.item,
      ...(batches[i] ? { batch: batches[i] as string } : {}),
      quantity: String(l.entered?.quantity ?? l.quantity),
      unit: l.entered?.unit ?? l.unit ?? '',
      rate: norm(l.entered?.rate ?? l.rate),
      discount: lineDiscount(i),
      // Print sweep 2 (the lead's S3-1 decision): after tax, the line's
      // discount carries the tax on it (an amount's too: it comes off the
      // total with tax), so its row says "incl. tax"; both figures stand.
      discountIncludesTax:
        Boolean(doc.discountAfterTax) && units(lineDiscount(i)) !== ZERO,
      amount: norm(l.amount),
    })),
    netTotal: norm(pm.totals?.netTotal ?? '0'),
    discountTotal,
    taxTotal: show(taxTotal),
    grandTotal: norm(pm.totals?.grandTotal ?? '0'),
    payments,
    change: tendered !== null ? show(tendered - cash) : '0',
    coupon: codes.length ? { code: codes.join(', ') } : null,
    loyaltyRedeemed,
    ...(loyaltyReturned ? { loyaltyReturned } : {}),
    isReturn,
    vatInvoiceFollows: (country ?? '').toLowerCase() === 'vietnam',
    numberStyle: pm.numberStyle,
    ...(sg ? { sg } : {}),
  };
}
