/**
 * Pacioli (#109 part 1, agent r181, preview): `get_vat_return`, Vietnam's
 * VAT return 01/GTGT (deduction method) as a read-only summary for a month
 * or a quarter. Pacioli never files or submits it.
 *
 * The form: Circular 89/2026/TT-BTC, Appendix II, Mẫu số 01/GTGT, read in
 * the signed text (pp. 241–243). It replaced Circular 80/2021 from
 * 2026-07-01; returns for periods before then keep the old forms (Art.
 * 100.1), which were not read from a primary source, so those periods are
 * refused (BUSINESS_RULE_VIOLATION, reason VAT_RETURN_FORM_NOT_VERIFIED). The indicator map and the
 * sources: docs/statutory-forms.md, "Vietnam: VAT return 01/GTGT".
 *
 * Figures:
 * - from the VAT lists (get_vat_invoice_list, by posting date): sales by
 *   category onto [26] (KCT), [29] (0%), [30]/[31] (5%), [32]/[33] (10%,
 *   and 8%: see below), [32a] (KKKNT); purchases (every category) onto
 *   [23]/[24], and [25] = [24], because the books carry input VAT on 1331
 *   only when it is deducted;
 * - 8%: the form has no line for it. Secondary practitioner guidance says
 *   8% sales go on [32]/[33] with the reduced tax, with the reduction
 *   decree's appendix; that is done here and marked `basis: "secondary"`,
 *   with the 10% and 8% parts apart;
 * - [22]: as stated (`carriedForwardIn`, the last return's [43]), else
 *   from the ledger: 1331's balance less 33311's on the day before the
 *   period, when more than zero;
 * - [37], [38], [39a], [40b], [42], [23a]/[24a], [32b], [34a]: the books
 *   don't tell them. The caller may state [37], [38], [39a], [40b], [42];
 *   the rest are left out, and `notFilled` says so;
 * - the formulas as printed: [27]=[29]+[30]+[32]+[32a]-[32b];
 *   [28]=[31]+[33]; [34]=[26]+[27]+[34a]; [35]=[28]; [36]=[35]-[25];
 *   [40a]=([36]-[22]+[37]-[38]-[39a]) when ≥ 0, else [41] (given as a
 *   positive amount); [40]=[40a]-[40b]; [43]=[41]-[42].
 *
 * The ledger tie: the period's 33311 and 1331 movements against [28] and
 * [24]. Entries that only settle VAT (Dr 33311 against 1331, the offset, or
 * against a bank or cash account, the payment) are left out and listed;
 * any other entry on either account is a difference, named.
 */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { getVatInvoiceList, VatListResult } from 'reports/vn/vatInvoiceList';
import { INPUT_VAT_ACCOUNT, OUTPUT_VAT_ACCOUNT } from 'regional/vn';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { ledgerDateToISO } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

export const VAT_RETURN_PREVIEW_NOTE =
  'Preview: a Vietnamese accountant must review this before it is used. Pacioli never files or submits a tax return.';

/** When [22] from the ledger isn't the last return's [43] (r182). */
export const LEDGER_22_CAVEAT =
  "From the ledger: 1331 less 33311 on the day before the period. It equals the last return's [43] only when that return's VAT was settled before this period starts. Two cases where it does not, so state carriedForwardIn: a refund asked for on an earlier return ([42]) and not yet received (1331 still holds it, so this figure is too high by it); an earlier payable still unpaid while a later period ended in credit (33311 still holds it, so this figure is too low by it).";

/** The first period the Circular 89/2026 form applies to. */
export const VAT_RETURN_FORM_FROM = '2026-07-01';

export const VAT_RETURN_SOURCE = {
  form: 'Mẫu số 01/GTGT, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
  inForceFrom: VAT_RETURN_FORM_FROM,
  read: 'the signed text, pp. 241–243 (form and notes), Art. 99–100 (in force 01/07/2026; periods before keep the old forms), Art. 19.1 (monthly or quarterly)',
  eightPercent:
    'secondary: practitioner guidance, not the signed text: 8% sales on [32]/[33] with the reduced tax, and the reduction decree’s appendix; not confirmed from a primary text',
};

const money = (u: Units) => formatUnits(u, 2);
const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;

const amount = (what: string) =>
  s.optional(
    s.string({
      max: 40,
      description: `${what} As a decimal string in đồng, 0 or more.`,
    })
  );

const vatReturnInput = s.object({
  period: s.string({
    max: 7,
    description:
      'The tax period declared: a month "YYYY-MM" (monthly declarers, the default under Circular 89/2026 Art. 19.1) or a quarter "YYYY-Qn" (a company whose revenue the year before was 50 billion đồng or less may declare quarterly). From 2026-07 (the Circular 89/2026 form).',
  }),
  carriedForwardIn: amount(
    '[22]: the deductible VAT carried from the last return ([43] there). Default: from the ledger (1331 less 33311 on the day before the period, when more than zero).'
  ),
  adjustmentDown: amount(
    '[37]: decrease of deductible VAT of earlier periods (the form’s note 5). Default 0, said in notFilled.'
  ),
  adjustmentUp: amount(
    '[38]: increase of deductible VAT of earlier periods (note 5). Default 0, said in notFilled.'
  ),
  takenOver: amount(
    '[39a]: deductible VAT taken over this period (an investment project, a closed branch, a division or merger; note 6). Default 0, said in notFilled.'
  ),
  investmentOffset: amount(
    '[40b]: input VAT of an investment project offset against [40a] (from form 02/GTGT; note 7), at most [40a]. Default 0, said in notFilled.'
  ),
  refundRequested: amount(
    '[42]: the VAT refund asked for, at most [41]. Default 0.'
  ),
});
type VatReturnArgs = InferShape<typeof vatReturnInput.shape>;

/** "2026-07" or "2026-Q3" → its first and last day. */
export function vatPeriod(period: string): {
  kind: 'month' | 'quarter';
  fromDate: string;
  toDate: string;
  label: string;
} {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (!m && !q)
    throw fieldError(
      'period',
      `"${period}" is not a month "YYYY-MM" or a quarter "YYYY-Qn" (e.g. 2026-10 or 2026-Q4)`
    );
  const year = Number((m ?? q)![1]);
  const first = m ? Number(m[2]) : (Number(q![2]) - 1) * 3 + 1;
  const last = m ? first : first + 2;
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  return {
    kind: m ? 'month' : 'quarter',
    fromDate: `${year}-${pad(first)}-01`,
    toDate: `${year}-${pad(last)}-${pad(lastDay)}`,
    label: m ? `Tháng ${pad(first)} năm ${year}` : `Quý ${q![2]} năm ${year}`,
  };
}

function stated(name: string, value: string | undefined): Units | null {
  if (value === undefined) return null;
  const v = parseUnits(value);
  if (v === null || v < ZERO)
    throw fieldError(name, `"${value}" is not an amount of 0 or more`);
  return v;
}

/** The list's total VAT and net for some categories. */
function sum(list: VatListResult, rates: string[]) {
  let net = ZERO;
  let vat = ZERO;
  let invoices = 0;
  for (const r of list.byRate)
    if (rates.includes(r.rate)) {
      net += u(r.net);
      vat += u(r.vat);
      invoices += r.invoices;
    }
  return { net, vat, invoices };
}

interface LedgerRow {
  account: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

async function balanceBefore(
  fyo: Fyo,
  account: string,
  fromDate: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false },
  })) as unknown as LedgerRow[]) {
    if ((ledgerDateToISO(r.date) ?? '') >= fromDate) continue;
    b += u(r.debit) - u(r.credit);
  }
  return b;
}

/** The period's 33311 / 1331 movements, invoices apart from other entries. */
async function ledgerTie(
  fyo: Fyo,
  out: string,
  inp: string,
  fromDate: string,
  toDate: string,
  declared: { output: Units; input: Units }
) {
  const rows = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
        'date',
      ],
      filters: { account: ['in', [out, inp]], reverted: false } as never,
    })) as unknown as LedgerRow[]
  ).filter((r) => {
    const d = ledgerDateToISO(r.date) ?? '';
    return d >= fromDate && d <= toDate;
  });
  const moneyAccounts = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const isInvoice = (t: string) =>
    t === 'SalesInvoice' || t === 'PurchaseInvoice';
  let outputLedger = ZERO;
  let inputLedger = ZERO;
  const byDoc = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    if (r.account === out) outputLedger += u(r.credit) - u(r.debit);
    else inputLedger += u(r.debit) - u(r.credit);
    if (isInvoice(r.referenceType)) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    byDoc.set(key, [...(byDoc.get(key) ?? []), r]);
  }
  const settlements: Record<string, unknown>[] = [];
  const differences: Record<string, unknown>[] = [];
  for (const [key, docRows] of byDoc) {
    const [schemaName, name] = key.split('\u0000');
    let outNet = ZERO; // credit − debit on 33311
    let inNet = ZERO; // debit − credit on 1331
    for (const r of docRows) {
      if (r.account === out) outNet += u(r.credit) - u(r.debit);
      else inNet += u(r.debit) - u(r.credit);
    }
    // Settles VAT: 33311 debited, 1331 only credited (the offset), the rest
    // of the entry on bank or cash (the payment); or (r182, verifier r136
    // S3-1) 1331 credited against bank or cash debits alone (a refund
    // received).
    const refund = outNet === ZERO && inNet < ZERO;
    let settles = (outNet < ZERO && inNet <= ZERO) || refund;
    if (settles) {
      const all = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: {
          referenceType: schemaName,
          referenceName: name,
          reverted: false,
        },
      })) as unknown as LedgerRow[];
      let paid = ZERO;
      let received = ZERO;
      for (const r of all) {
        if (r.account === out || r.account === inp) continue;
        if (!moneyAccounts.has(r.account)) settles = false;
        if (refund ? u(r.credit) > ZERO : u(r.debit) > ZERO) settles = false;
        paid += u(r.credit);
        received += u(r.debit);
      }
      if (refund) {
        if (settles && received !== -inNet) settles = false;
      } else if (settles && -outNet !== -inNet + paid) settles = false;
    }
    const row = {
      schemaName,
      name,
      outputVat: money(outNet),
      inputVat: money(inNet),
    };
    if (settles) {
      settlements.push({
        ...row,
        kind: refund ? 'refund' : inNet < ZERO ? 'offset' : 'payment',
      });
      outputLedger -= outNet;
      inputLedger -= inNet;
    } else differences.push(row);
  }
  const outDiff = outputLedger - declared.output;
  const inDiff = inputLedger - declared.input;
  return {
    ties: outDiff === ZERO && inDiff === ZERO,
    outputVat: {
      account: out,
      ledger: money(outputLedger),
      declared28: money(declared.output),
      difference: money(outDiff),
    },
    inputVat: {
      account: inp,
      ledger: money(inputLedger),
      declared24: money(declared.input),
      difference: money(inDiff),
    },
    differences,
    settlementsLeftOut: settlements,
  };
}

export const getVatReturnTool: ReadTool = {
  name: 'get_vat_return',
  kind: 'read',
  description:
    'Vietnam (#109, preview): the VAT return 01/GTGT (deduction method, Circular 89/2026/TT-BTC form, periods from 2026-07) for a month ("YYYY-MM") or a quarter ("YYYY-Qn"), read-only, from the VAT lists (get_vat_invoice_list) and the ledger. `indicators` by the form\'s numbers, each with its Vietnamese label and value: [21] nothing bought or sold; [22] carried forward in (carriedForwardIn, else the ledger: 1331 less 33311 the day before, when more than zero); [23]/[24] purchases and their VAT (every purchase invoice; the VAT is what was posted to 1331); [25] deductible = [24] (the books carry input VAT on 1331 only when deducted); [26] KCT sales; [29] 0%; [30]/[31] 5%; [32]/[33] 10% and 8% (8% with its reduced tax: the form has no 8% line; basis "secondary", parts apart in `reducedRate`); [32a] KKKNT; [27], [28], [34], [35], [36] by the printed formulas; [37], [38], [39a], [40b], [42] as stated, else 0; [40a]/[40] payable or [41]/[43] to carry forward. `notFilled` names what the books don\'t tell ([23a]/[24a] imports, [32b], [34a], and any of [37]/[38]/[39a]/[40b] not stated). `ledger` ties [28] to 33311 and [24] to 1331 over the period, leaving out entries that only settle VAT (offset with 1331, payment from bank or cash; listed) and naming each other entry as a difference (`ties` false). `issues`: sales with no VAT category (left out of every line). `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese TT133 companies only (BUSINESS_RULE_VIOLATION, details.reason VAT_RETURN_NOT_VIETNAM_TT133, otherwise); a period before 2026-07: BUSINESS_RULE_VIOLATION, details.reason VAT_RETURN_FORM_NOT_VERIFIED.',
  input: vatReturnInput,
  async run(ctx, args: VatReturnArgs) {
    const { fyo } = ctx;
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    const outAccount = await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT);
    const inAccount = await getAccountByCode(fyo, INPUT_VAT_ACCOUNT);
    if (country !== 'Vietnam' || !outAccount || !inAccount)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The VAT return 01/GTGT is for a Vietnamese company on the TT133 chart (33311 and 1331); this company is in ${
          country ?? 'an unknown country'
        }${outAccount && inAccount ? '' : ' without those accounts'}.`,
        {
          field: 'period',
          reason: 'VAT_RETURN_NOT_VIETNAM_TT133',
          preview: VAT_RETURN_PREVIEW_NOTE,
        }
      );
    const p = vatPeriod(args.period);
    if (p.fromDate < VAT_RETURN_FORM_FROM)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.period} is before 2026-07: its return uses the forms in force before Circular 89/2026 (Art. 100.1), which Pacioli has not checked against their text, so it gives no return for it. Periods from 2026-07 use the Circular 89/2026 form.`,
        {
          field: 'period',
          reason: 'VAT_RETURN_FORM_NOT_VERIFIED',
          preview: VAT_RETURN_PREVIEW_NOTE,
        }
      );
    const st = {
      22: stated('carriedForwardIn', args.carriedForwardIn),
      37: stated('adjustmentDown', args.adjustmentDown),
      38: stated('adjustmentUp', args.adjustmentUp),
      '39a': stated('takenOver', args.takenOver),
      '40b': stated('investmentOffset', args.investmentOffset),
      42: stated('refundRequested', args.refundRequested),
    };

    const range = { fromDate: p.fromDate, toDate: p.toDate };
    const sales = await getVatInvoiceList(fyo, { kind: 'sales', ...range });
    const purchases = await getVatInvoiceList(fyo, {
      kind: 'purchase',
      ...range,
    });

    // [22]
    const net22 =
      (await balanceBefore(fyo, inAccount.name, p.fromDate)) +
      (await balanceBefore(fyo, outAccount.name, p.fromDate));
    const fromLedger22 = net22 > ZERO ? net22 : ZERO;
    const v22 = st[22] ?? fromLedger22;

    // Purchases
    const allPurchases = sum(
      purchases,
      purchases.byRate.map((r) => r.rate)
    );
    const v23 = allPurchases.net;
    const v24 = allPurchases.vat;
    const v25 = v24;
    const withoutVat = purchases.byRate
      .filter((r) => u(r.vat) === ZERO)
      .map((r) => ({
        rate: r.rate,
        invoices: r.invoices,
        net: money(u(r.net)),
      }));

    // Sales
    const kct = sum(sales, ['KCT']);
    const zero = sum(sales, ['0']);
    const five = sum(sales, ['5']);
    const ten = sum(sales, ['10']);
    const eight = sum(sales, ['8']);
    const kkknt = sum(sales, ['KKKNT']);
    const none = sum(sales, ['none']);
    const v26 = kct.net;
    const v29 = zero.net;
    const v30 = five.net;
    const v31 = five.vat;
    const v32 = ten.net + eight.net;
    const v33 = ten.vat + eight.vat;
    const v32a = kkknt.net;
    const v32b = ZERO;
    const v34a = ZERO;
    const v27 = v29 + v30 + v32 + v32a - v32b;
    const v28 = v31 + v33;
    const v34 = v26 + v27 + v34a;
    const v35 = v28;
    const v36 = v35 - v25;
    const v37 = st[37] ?? ZERO;
    const v38 = st[38] ?? ZERO;
    const v39a = st['39a'] ?? ZERO;
    const x = v36 - v22 + v37 - v38 - v39a;
    const v40a = x >= ZERO ? x : ZERO;
    const v40b = st['40b'] ?? ZERO;
    if (v40b > v40a)
      throw fieldError(
        'investmentOffset',
        `[40b] ${money(v40b)} is more than [40a] ${money(
          v40a
        )} (the form: [40b] ≤ [40a])`
      );
    const v40 = v40a - v40b;
    const v41 = x < ZERO ? -x : ZERO;
    const v42 = st[42] ?? ZERO;
    if (v42 > v41)
      throw fieldError(
        'refundRequested',
        `[42] ${money(v42)} is more than [41] ${money(
          v41
        )} (the form: [42] ≤ [41])`
      );
    const v43 = v41 - v42;
    const v21 = sales.rows.length === 0 && purchases.rows.length === 0;

    const line = (
      id: string,
      label: string,
      value: Units | boolean,
      extra: Record<string, unknown> = {}
    ) => ({
      id,
      label,
      value: typeof value === 'boolean' ? value : money(value),
      ...extra,
    });
    const statedOr = (key: keyof typeof st) =>
      st[key] === null ? { source: 'not stated: 0' } : { source: 'stated' };
    const indicators = [
      line('21', 'Không phát sinh hoạt động mua, bán trong kỳ', v21),
      line('22', 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang', v22, {
        source: st[22] === null ? 'ledger' : 'stated',
        ...(st[22] !== null ? { fromLedger: money(fromLedger22) } : {}),
        // r182 (verifier r136 S3-2): when the ledger's figure isn't the last
        // return's [43].
        ...(st[22] === null ? { caveat: LEDGER_22_CAVEAT } : {}),
      }),
      line('23', 'Giá trị hàng hóa, dịch vụ mua vào', v23),
      line('24', 'Thuế GTGT của hàng hóa, dịch vụ mua vào', v24),
      line(
        '25',
        'Thuế GTGT của hàng hóa, dịch vụ mua vào được khấu trừ kỳ này',
        v25
      ),
      line('26', 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT', v26),
      line('27', 'Hàng hóa, dịch vụ bán ra chịu thuế GTGT', v27, {
        formula: '[29]+[30]+[32]+[32a]-[32b]',
      }),
      line('28', 'Thuế GTGT của hàng hóa, dịch vụ bán ra chịu thuế', v28, {
        formula: '[31]+[33]',
      }),
      line('29', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 0%', v29),
      line('30', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 5%', v30),
      line('31', 'Thuế GTGT, thuế suất 5%', v31),
      line('32', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 10%', v32, {
        basis: eight.invoices ? 'secondary' : 'form',
      }),
      line('33', 'Thuế GTGT, thuế suất 10%', v33, {
        basis: eight.invoices ? 'secondary' : 'form',
      }),
      line('32a', 'Hàng hóa, dịch vụ bán ra không kê khai tính nộp thuế', v32a),
      line('34', 'Tổng doanh thu hàng hóa, dịch vụ bán ra', v34, {
        formula: '[26]+[27]+[34a]',
      }),
      line('35', 'Tổng thuế GTGT của hàng hóa, dịch vụ bán ra', v35, {
        formula: '[28]',
      }),
      line('36', 'Thuế GTGT phát sinh trong kỳ', v36, { formula: '[35]-[25]' }),
      line('37', 'Điều chỉnh giảm', v37, statedOr(37)),
      line('38', 'Điều chỉnh tăng', v38, statedOr(38)),
      line(
        '39a',
        'Thuế GTGT nhận bàn giao được khấu trừ trong kỳ',
        v39a,
        statedOr('39a')
      ),
      line(
        '40a',
        'Thuế GTGT phải nộp của hoạt động sản xuất kinh doanh trong kỳ',
        v40a,
        {
          formula: '([36]-[22]+[37]-[38]-[39a]) ≥ 0',
        }
      ),
      line(
        '40b',
        'Thuế GTGT mua vào của dự án đầu tư được bù trừ với thuế GTGT còn phải nộp',
        v40b,
        statedOr('40b')
      ),
      line('40', 'Thuế GTGT còn phải nộp trong kỳ', v40, {
        formula: '[40a]-[40b]',
      }),
      line('41', 'Thuế GTGT chưa khấu trừ hết kỳ này', v41, {
        formula: '([36]-[22]+[37]-[38]-[39a]) ≤ 0, given as a positive amount',
      }),
      line('42', 'Thuế GTGT đề nghị hoàn', v42, statedOr(42)),
      line('43', 'Thuế GTGT còn được khấu trừ chuyển kỳ sau', v43, {
        formula: '[41]-[42]',
      }),
    ];

    const notFilled = [
      {
        ids: ['23a', '24a'],
        why: 'Imports (Trong đó: hàng hóa nhập khẩu): the books don’t mark an imported purchase; VAT paid at customs (33312) is not on a purchase invoice, so it shows as a ledger difference on 1331.',
      },
      {
        ids: ['32b'],
        why: 'Sales not counted in the VAT taxable price (note 3): the books don’t tell them apart; 0 in [27].',
      },
      {
        ids: ['34a'],
        why: 'Sales outside the scope of VAT law (note 4, Decree 181/2025 Art. 40.2): the books don’t tell them apart; 0 in [34].',
      },
      ...(
        [
          ['37', 'adjustmentDown'],
          ['38', 'adjustmentUp'],
          ['39a', 'takenOver'],
          ['40b', 'investmentOffset'],
        ] as const
      )
        .filter(([id]) => st[id as keyof typeof st] === null)
        .map(([id, field]) => ({
          ids: [id],
          why: `Not in the books: 0 unless stated (${field}).`,
        })),
    ];

    const issues: Record<string, unknown>[] = [];
    if (none.invoices)
      issues.push({
        code: 'SALES_WITHOUT_VAT_CATEGORY',
        invoices: sales.rows
          .filter((r) => r.rate === 'none')
          .map((r) => r.invoice),
        net: money(none.net),
        message: `${
          none.invoices
        } sales invoice(s) with lines that have no VAT template (${money(
          none.net
        )}): left out of every line; give them their category (VAT-…-OUT) or say which line they belong on.`,
      });

    const tie = await ledgerTie(
      fyo,
      outAccount.name,
      inAccount.name,
      p.fromDate,
      p.toDate,
      {
        output: v28,
        input: v24,
      }
    );
    if (!tie.ties)
      issues.push({
        code: 'LEDGER_DIFFERS',
        message: `The ledger differs from the return: 33311 ${tie.outputVat.ledger} against [28] ${tie.outputVat.declared28}, 1331 ${tie.inputVat.ledger} against [24] ${tie.inputVat.declared24}; the entries in ledger.differences are on those accounts but not on an invoice in the VAT lists.`,
      });

    return {
      preview: VAT_RETURN_PREVIEW_NOTE,
      form: '01/GTGT',
      source: VAT_RETURN_SOURCE,
      period: args.period,
      declares: p.kind === 'month' ? 'monthly' : 'quarterly',
      periodLabel: p.label,
      fromDate: p.fromDate,
      toDate: p.toDate,
      currency: sales.currency,
      indicators,
      reducedRate: {
        rate: '8',
        basis: 'secondary',
        invoices: eight.invoices,
        net: money(eight.net),
        vat: money(eight.vat),
        tenPercent: {
          invoices: ten.invoices,
          net: money(ten.net),
          vat: money(ten.vat),
        },
        note: 'The form has no 8% line; these are in [32]/[33] with their reduced tax (a secondary source; the reduction decree’s appendix is not produced here).',
      },
      purchasesWithoutVat: withoutVat,
      notFilled,
      ledger: tie,
      issues,
      note: `Read from the VAT lists (get_vat_invoice_list, by posting date) and the ledger. ${VAT_RETURN_PREVIEW_NOTE}`,
    };
  },
};
