/**
 * Pacioli (#116 round 116-3, core2): the `stock` kind of accounting book,
 * S2c-DNSN (Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa, TT58
 * Art. 6(2), c), built so #112's S2d-HKD (the same weighted average) reads
 * it too.
 *
 * One section per item and location (the form's "Tên vật liệu, dụng cụ,
 * sản phẩm, hàng hóa" and "Kho"), from the stock ledger:
 *
 * - **The opening** is the stock ledger's quantity and value before the
 *   period: each period opens at Pacioli's own value (FIFO or moving
 *   average), not at an earlier period's book closing.
 * - **In:** a document that adds the item, at its value (column 3), its
 *   price (column 1) = its value / its quantity.
 *   A later change of that value with no quantity (a supplier's bill whose
 *   discount or VAT is in the goods' cost, issues 221 and 287) is in column
 *   3 on a row of its own, below zero when it lowers it, and so in the
 *   average.
 * - **Out:** at the period's weighted average, the form's column 1
 *   formula: (opening value + value in) / (opening quantity + quantity
 *   in), "tính riêng cho từng loại"; each row's value is its quantity ×
 *   that, rounded to the currency's minor unit (column 5 = 1 × 4); the
 *   period's last issue takes the pool less the others when the period
 *   ends with no stock (no −1 đồng on none). With
 *   nothing on hand or in, the ledger's own value.
 * - **The difference** between that and the ledger's own cost of what
 *   went out (the cost of sales and issues Pacioli posted) is a row of its
 *   own (116-3: shown, not hidden), so book closing + difference = the
 *   ledger's closing.
 * - **The tie:** the ledger's closing stock (the book's closing plus the
 *   differences) = the stock accounts' balance (stockValueTie).
 */
import { stockLedger, stockValueTie } from 'models/inventory/stockReads';
import { decimalsOf } from 'models/inventory/valuation';
import { Money } from 'pesa';
import type { AccountingBookDefinition } from 'regional/books/types';
import type { Label } from 'regional/forms/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { remarksOf } from '../ledgerAccounts';
import { moneyToString } from '../money';
import type { ToolContext } from '../types';
import {
  BookArgs,
  BookCheck,
  BookRow,
  BookRowKind,
  BookSection,
  DOCUMENT_WORDS,
  EvaluatedBook,
  pick,
} from './engine';

/** A quantity as the book prints it: no float noise. */
const qty = (n: number) => String(Number(n.toFixed(6)));

interface Movement {
  date: string;
  referenceType: string;
  referenceName: string;
  quantity: number;
  /** The ledger's value, signed like the quantity. */
  value: Money;
}

export async function stockBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks'>> {
  const { fyo } = ctx;
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const decimals = decimalsOf(fyo);
  const price = (v: Money, q: number) =>
    money(roundHalfAwayFromZero(v.div(q), Math.max(decimals, 2)));

  const opening = new Map<string, { quantity: number; value: Money }>();
  const moves = new Map<string, Map<string, Movement>>();
  const keyOf = (item: string, location: string) => `${item}\u0000${location}`;
  for (const r of await stockLedger(fyo, { toDate: args.toDate })) {
    const k = keyOf(r.item, r.location);
    if (r.date < args.fromDate) {
      const o = opening.get(k) ?? { quantity: 0, value: zero() };
      o.quantity += r.quantity;
      o.value = o.value.add(r.valueChange);
      opening.set(k, o);
      continue;
    }
    const m = moves.get(k) ?? new Map<string, Movement>();
    const d = `${r.date}\u0000${r.referenceType}\u0000${r.referenceName}`;
    const x = m.get(d) ?? {
      date: r.date,
      referenceType: r.referenceType,
      referenceName: r.referenceName,
      quantity: 0,
      value: zero(),
    };
    x.quantity += r.quantity;
    x.value = x.value.add(r.valueChange);
    m.set(d, x);
    moves.set(k, m);
  }

  const items = [...new Set([...opening.keys(), ...moves.keys()])].map(
    (k) => k.split('\u0000')[0]
  );
  const units = new Map<string, string>();
  for (const item of new Set(items))
    units.set(
      item,
      ((await fyo.getValue('Item', item, 'unit')) as string | undefined) ?? ''
    );
  const all = [...moves.values()].flatMap((m) => [...m.values()]);
  const remarks = await remarksOf(
    fyo,
    all as unknown as Record<string, unknown>[],
    { bookWords: true }
  );
  const describe = (m: Movement) =>
    remarks.get(`${m.referenceType}:${m.referenceName}`) ??
    DOCUMENT_WORDS[m.referenceType] ??
    m.referenceType;

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const fixed = (
    kind: BookRowKind,
    label: Label | undefined,
    cells: Record<string, string>
  ): BookRow => {
    const c = { ...blank(), ...cells };
    if (label) c.description = label.local;
    return { kind, cells: pick(def, c) };
  };

  const sections: BookSection[] = [];
  let inTotal = zero();
  let outTotal = zero();
  let ledgerClosing = zero();
  const keys = [...new Set([...opening.keys(), ...moves.keys()])].sort((a, b) =>
    a.localeCompare(b, 'vi')
  );
  for (const k of keys) {
    const [item, location] = k.split('\u0000');
    const o = opening.get(k) ?? { quantity: 0, value: zero() };
    const list = [...(moves.get(k)?.values() ?? [])]
      .filter((m) => m.quantity !== 0 || !m.value.isZero())
      .sort((a, b) =>
        `${a.date}\u0000${a.referenceType}\u0000${a.referenceName}`.localeCompare(
          `${b.date}\u0000${b.referenceType}\u0000${b.referenceName}`
        )
      );
    if (!list.length && o.quantity === 0 && o.value.isZero()) continue;
    const ins = list.filter((m) => m.quantity >= 0);
    const inQuantity = ins.reduce((a, m) => a + m.quantity, 0);
    const inValue = ins.reduce((a, m) => a.add(m.value), zero());
    // The period's weighted average, per item (and store).
    const pool = o.value.add(inValue);
    const poolQuantity = o.quantity + inQuantity;
    const averaged = poolQuantity > 0;
    const outValueOf = (m: Movement) =>
      averaged
        ? roundHalfAwayFromZero(
            pool.mul(-m.quantity).div(poolQuantity),
            decimals
          )
        : m.value.neg();

    // core2 116-4 (verifier-2 r128 S3 1): when the period ends with no
    // stock, its last issue takes the pool less the others, so the rows,
    // each rounded, never pass it (no −1 đồng on no stock).
    const outs = list.filter((m) => m.quantity < 0);
    const outValues = new Map(outs.map((m) => [m, outValueOf(m)]));
    const left = outs.reduce((a, m) => a + m.quantity, poolQuantity);
    if (averaged && outs.length && Number(left.toFixed(6)) === 0) {
      const lastOut = outs[outs.length - 1];
      outValues.set(
        lastOut,
        outs.slice(0, -1).reduce((a, m) => a.sub(outValues.get(m)!), pool)
      );
    }
    const rows: BookRow[] = [
      fixed('opening', def.rows.opening, {
        balanceQuantity: qty(o.quantity),
        balanceValue: money(o.value),
      }),
    ];
    let onHand = o.quantity;
    let onHandValue = o.value;
    let outQuantity = 0;
    let outValue = zero();
    let ledgerOut = zero();
    for (const m of list) {
      const c = blank();
      c.voucherNo = m.referenceName;
      c.voucherDate = m.date;
      c.description = describe(m);
      c.unit = units.get(item) ?? '';
      if (m.quantity >= 0) {
        if (m.quantity) {
          c.unitPrice = price(m.value, m.quantity);
          c.inQuantity = qty(m.quantity);
        }
        c.inValue = money(m.value);
        onHand += m.quantity;
        onHandValue = onHandValue.add(m.value);
      } else {
        const v = outValues.get(m)!;
        c.unitPrice = averaged
          ? price(pool, poolQuantity)
          : price(v, -m.quantity);
        c.outQuantity = qty(-m.quantity);
        c.outValue = money(v);
        outQuantity += -m.quantity;
        outValue = outValue.add(v);
        ledgerOut = ledgerOut.sub(m.value);
        onHand += m.quantity;
        onHandValue = onHandValue.sub(v);
      }
      c.balanceQuantity = qty(onHand);
      c.balanceValue = money(onHandValue);
      rows.push({
        kind: 'entry',
        cells: pick(def, c),
        reference: {
          referenceType: m.referenceType,
          referenceName: m.referenceName,
        },
      });
    }
    const difference = outValue.sub(ledgerOut);
    rows.push(
      fixed('total', def.rows.total, {
        inQuantity: qty(inQuantity),
        inValue: money(inValue),
        outQuantity: qty(outQuantity),
        outValue: money(outValue),
      }),
      fixed('priceDifference', def.stockRows?.priceDifference, {
        outValue: money(difference),
      }),
      fixed('closing', def.rows.closing, {
        balanceQuantity: qty(onHand),
        balanceValue: money(onHandValue),
      })
    );
    inTotal = inTotal.add(inValue);
    outTotal = outTotal.add(outValue);
    ledgerClosing = ledgerClosing.add(onHandValue).add(difference);
    const h = def.headings;
    sections.push({
      key: k,
      account: null,
      party: null,
      heading: [
        `${h.item?.local ?? 'Item'}: ${item}`,
        `${h.store?.local ?? 'Store'}: ${location}`,
      ].join('; '),
      rows,
      opening: money(o.value),
      debit: money(inValue),
      credit: money(outValue),
      closing: money(onHandValue),
    });
  }

  const tie = await stockValueTie(fyo, args.toDate);
  const ties = tie.ledger.eq(ledgerClosing);
  const checks: BookCheck[] = [
    {
      id: 'stock-value-equals-trial-balance',
      label: {
        local:
          'Tồn kho cuối kỳ (sổ này cộng chênh lệch giá xuất) = số dư các tài khoản hàng tồn kho',
        en: 'The closing stock (this book’s plus the issue price differences) = the stock accounts’ balance',
      },
      ties,
      differences: ties
        ? []
        : [
            `book ${money(ledgerClosing)}, stock accounts ${money(
              tie.ledger
            )} (${tie.accounts
              .map((a) => `${a.account} ${money(a.balance)}`)
              .join(', ')})`,
          ],
    },
  ];
  return {
    sections,
    totals: { debit: money(inTotal), credit: money(outTotal) },
    checks,
  };
}
