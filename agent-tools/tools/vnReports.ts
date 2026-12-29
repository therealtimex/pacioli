/**
 * The Vietnamese reports as read tools (Spike 05 / WP2.1):
 *
 * - `get_trial_balance_tt133` over the core's `getTrialBalanceTT133`
 *   (Bảng cân đối số phát sinh, CĐSPS);
 * - `get_vat_invoice_list` over the core's `getVatInvoiceList` (Bảng kê
 *   hóa đơn bán ra / mua vào).
 *
 * The figures are the core's, from the live ledger, unchanged. With
 * `format: "csv"` the rows also come as CSV in the layout of the files the
 * accountant keeps, so the two can be compared line by line: the CĐSPS
 * columns (code, name, opening Dr/Cr, period Dr/Cr, closing Dr/Cr, as
 * `import_chart_from_trial_balance` reads them) and the Bảng kê columns (as
 * `import_purchase_invoices` / `import_sales_invoices` with `layout:
 * "vat-list"` read them).
 */
import { ValidationError } from 'fyo/utils/errors';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { INPUT_VAT_ACCOUNT, OUTPUT_VAT_ACCOUNT } from 'regional/vn';
import {
  TrialBalanceAmounts,
  TrialBalanceRow,
  getTrialBalanceTT133,
} from 'reports/vn/trialBalanceTT133';
import {
  UnreadTax,
  VatListRow,
  getVatInvoiceList,
  VatVndMissingError,
} from 'reports/vn/vatInvoiceList';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { LEFTOVER_NOTE, leftoversInReport } from '../leftoverDiscounts';
import { NO_VAT_POSTED_NOTE, noVatPosted } from '../noVatPosted';
import { VAT_CUT_LISTED_NOTE, vatCutListed } from '../vatCut';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { listedImports } from '../vat/customsList';
import type { ListedImports } from '../viewTypes';
import { filedReturns } from '../vat/filedReturns';
import { OWNER_GIVES_NUMBER } from '../vat/numbersGiven';
import { vatMethodNotSaved } from '../vatMethod';
import { mayBeSalesVat, mayBeVat } from '../vatReturnSides';

/** The refusal's reason; the page has its own words for it. */
export const VAT_LIST_NO_ACCOUNT = 'VAT_LIST_NO_ACCOUNT';

const format = s.optional(
  s.enum(
    ['json', 'csv'] as const,
    '"json" (default): rows as objects. "csv": the rows as CSV text in `csv`, in the layout of the accountant\'s file, instead of `rows`; the totals are given either way.'
  )
);

const tbInput = s.object({
  fromDate: s.date('First day of the period (inclusive).'),
  toDate: s.date('Last day of the period (inclusive).'),
  includeZero: s.optional(
    s.boolean('Also list accounts with nothing in any column (default false).')
  ),
  format,
});

const listInput = s.object({
  kind: s.enum(
    ['sales', 'purchase'] as const,
    '"sales": Bảng kê hóa đơn bán ra (output VAT, 33311). "purchase": Bảng kê hóa đơn mua vào (input VAT, 1331).'
  ),
  fromDate: s.date('First day of the period (inclusive), by posting date.'),
  toDate: s.date('Last day of the period (inclusive), by posting date.'),
  format,
});

/** One CSV line: quoted where needed. */
export function csvLine(cells: (string | number | null | undefined)[]): string {
  return cells
    .map((c) => {
      const t = c === null || c === undefined ? '' : String(c);
      return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    })
    .join(',');
}

function checkDates(from: string, to: string) {
  if (to < from) {
    throw fieldError('toDate', `must be on or after fromDate (${from})`);
  }
}

/** The core's ValidationError (bad input) as a field error. */
async function core<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof VatVndMissingError)
      throw new AgentToolError('VALIDATION_ERROR', e.message, {
        reason: 'VND_RATE_MISSING',
        documents: e.documents,
        count: e.documents.length,
      });
    if (e instanceof ValidationError) throw fieldError('fromDate', e.message);
    throw e;
  }
}

/**
 * The rows in code order. The core lists each top-level account's block (it
 * and its descendants, already in code order) under the chart's root groups,
 * which it orders by name (Chi phí, Nợ phải trả, Tài sản, …): here the
 * blocks are put in code order, 111 … 911, as the CĐSPS lists them.
 */
export function inCodeOrder(rows: TrialBalanceRow[]): TrialBalanceRow[] {
  const blocks: TrialBalanceRow[][] = [];
  for (const r of rows) {
    if (r.level === 1 || !blocks.length) blocks.push([r]);
    else blocks[blocks.length - 1].push(r);
  }
  const code = (b: TrialBalanceRow[]) => b[0].accountNumber ?? b[0].account;
  return blocks
    .sort((a, b) => (code(a) < code(b) ? -1 : code(a) > code(b) ? 1 : 0))
    .flat();
}

const TB_AMOUNTS: (keyof TrialBalanceAmounts)[] = [
  'openingDebit',
  'openingCredit',
  'periodDebit',
  'periodCredit',
  'closingDebit',
  'closingCredit',
];

export const getTrialBalanceTT133Tool: ReadTool = {
  name: 'get_trial_balance_tt133',
  kind: 'read',
  description:
    "Bảng cân đối số phát sinh (TT133 trial balance) for fromDate..toDate (both inclusive), from the live ledger: one row per numbered account in code order, each parent right before its children and rolled up from them, with `level` (1 for 111, 112, …) and `isGroup`. Opening and closing are net on the side they fall (for parents too); period debit and credit are gross. `totals` are the level-1 rows: opening and closing debit equal credit, and the period totals equal the ledger's debits and credits in the period exactly (`balanced`). Amounts are exact decimal strings in the company currency. format \"csv\" gives the rows in the CĐSPS columns (code, name, opening Dr, opening Cr, period Dr, period Cr, closing Dr, closing Cr), as import_chart_from_trial_balance reads them, to compare with the accountant's file line by line. When the books start on fromDate with an opening entry (one with no posted row before it), its rows are the opening, not the period's debits and credits, as B01 and F01-DNN read them (core2 r127).",
  input: tbInput,
  async run(ctx, args: InferShape<typeof tbInput.shape>) {
    checkDates(args.fromDate, args.toDate);
    const report = await core(() =>
      getTrialBalanceTT133(ctx.fyo, {
        fromDate: args.fromDate,
        toDate: args.toDate,
        includeZero: Boolean(args.includeZero),
      })
    );
    const tb = { ...report, rows: inCodeOrder(report.rows) };
    const t = tb.totals;
    const balanced =
      t.openingDebit === t.openingCredit &&
      t.periodDebit === t.periodCredit &&
      t.closingDebit === t.closingCredit;
    if (args.format !== 'csv') {
      return { ...tb, balanced };
    }
    const lines = [
      csvLine(['BẢNG CÂN ĐỐI SỐ PHÁT SINH']),
      csvLine([`Từ ngày ${args.fromDate} đến ngày ${args.toDate}`]),
      csvLine([`Đơn vị tiền: ${tb.currency}`]),
      csvLine([
        'Số hiệu tài khoản',
        'Tên tài khoản',
        'Số dư đầu kỳ - Nợ',
        'Số dư đầu kỳ - Có',
        'Số phát sinh trong kỳ - Nợ',
        'Số phát sinh trong kỳ - Có',
        'Số dư cuối kỳ - Nợ',
        'Số dư cuối kỳ - Có',
      ]),
      ...tb.rows.map((r) =>
        csvLine([
          r.accountNumber ?? r.account,
          r.name,
          ...TB_AMOUNTS.map((k) => r[k]),
        ])
      ),
      csvLine(['Tổng cộng', '', ...TB_AMOUNTS.map((k) => t[k])]),
    ];
    const { rows, ...rest } = tb;
    return {
      ...rest,
      rowCount: rows.length,
      balanced,
      csv: `${lines.join('\n')}\n`,
    };
  },
};

/** A category as the Bảng kê writes the rate: 10 → 0.1, KCT → KCT, none → "". */
function rateCell(rate: string): string {
  if (rate === 'none') return '';
  const n = Number(rate);
  return Number.isFinite(n) ? String(n / 100) : rate;
}

/** 1234.5 → "1.234,5": as a Vietnamese list writes a stated amount. */
function vnNumber(text: string): string {
  const [int, frac] = text.replace(/^-/, '').split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const trimmed = (frac ?? '').replace(/0+$/, '');
  return `${text.startsWith('-') ? '-' : ''}${grouped}${
    trimmed ? `,${trimmed}` : ''
  }`;
}

/** Issue 287: the note of a purchase whose VAT can't be deducted. */
const VAT_IN_COST_CSV =
  'Không được khấu trừ thuế GTGT, đã tính vào chi phí hoặc giá gốc';

const RATE_TITLE: Record<string, string> = {
  KCT: 'Hàng hóa, dịch vụ không chịu thuế GTGT (KCT)',
  KKKNT: 'Hàng hóa, dịch vụ không kê khai, tính nộp thuế GTGT (KKKNT)',
  none: 'Không có thuế suất',
};

/**
 * A Vietnamese company whose chart has no VAT account by its number (a file
 * from Frappe Books), with tax on these invoices: every VAT of the list would
 * read 0 while the books have it. The VAT return refuses there too.
 */
function refuseWithoutVatAccount(
  kind: 'sales' | 'purchase',
  accounts: string[],
  unread: UnreadTax[]
): void {
  if (accounts.length || !unread.length) return;
  const account = kind === 'sales' ? OUTPUT_VAT_ACCOUNT : INPUT_VAT_ACCOUNT;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Pacioli reads this list's VAT from the account with the number ${account}, and this company's chart has none. A number that is only part of an account's name doesn't count. So there is no list, instead of one with VAT 0. The books have tax for these invoices, on ${[
      ...new Set(unread.map((r) => r.account)),
    ].join(
      ', '
    )}: read it there (get_trial_balance, get_general_ledger) and tell the Human. A new account with the number doesn't move what is posted. ${OWNER_GIVES_NUMBER} The VAT return 01/GTGT refuses this company for the same reason.`,
    { field: 'kind', reason: VAT_LIST_NO_ACCOUNT, account }
  );
}

/** Tax on an account that the list doesn't read: named, in neither column. */
const vatElsewhereNote = (
  sales: boolean,
  accounts: string[],
  inCost: string[],
  all: boolean
) =>
  `These invoices have tax on ${accounts.join(
    ', '
  )}, and this list doesn't read VAT from there: it reads ${
    sales
      ? 'VAT on sales only from accounts whose own number begins with 33311'
      : 'VAT on bills only from the accounts under 133, by their number'
  }. That tax is in none of the list's figures: not in the VAT, and not in the amount before tax.${
    accounts.some((name) => /33311|133\d/.test(name))
      ? " A number that is only part of an account's name doesn't count."
      : ''
  } Tell the Human the invoices and the amounts, and have the accountant say whether it is VAT, before the list is used${
    all ? '' : ' or the return is filed'
  }. Don't cancel or correct one before that.${
    inCost.length
      ? ` The company can't deduct ${
          all ? 'its VAT' : `the VAT of ${inCost.join(', ')}`
        }: so if this is VAT, it belongs in the cost of what was bought, and not on this account. The accountant decides.`
      : ''
  }`;
const VAT_ELSEWHERE_CSV = (rows: UnreadTax[]) =>
  rows
    .map(
      (r) =>
        `Chưa gồm thuế ${vnNumber(r.vat)} hạch toán ở tài khoản "${r.account}"`
    )
    .join('. ');

/**
 * Issue 403: below the bills. With the numbers and days in the description:
 * the import of such a list reads a row with a number or a day as a bill.
 */
function importLines(x: ListedImports, currency: string): string[] {
  const line = (text: string, net: string, vat: string, party = '') =>
    csvLine(['', '', '', '', '', party, text, net, '', vat, currency]);
  return [
    csvLine([
      '',
      'Hàng hóa nhập khẩu, theo chứng từ nộp thuế GTGT ở khâu nhập khẩu',
    ]),
    ...x.rows.map((r) =>
      line(
        `Tờ khai hải quan ${r.declaration} ngày ${r.declaredOn}; ${
          r.slip
            ? `chứng từ nộp thuế ${r.slip} ngày ${r.day}`
            : 'không có thuế GTGT ở khâu nhập khẩu'
        }`,
        r.net,
        r.vat,
        r.party
      )
    ),
    line(
      'Trừ: giá trị của hàng này trên các hóa đơn ở trên',
      Number(x.onBills) ? `-${x.onBills}` : x.onBills,
      ''
    ),
    line('Tổng cộng, kể cả hàng hóa nhập khẩu', x.total.net, x.total.vat),
  ];
}

export const getVatInvoiceListTool: ReadTool = {
  name: 'get_vat_invoice_list',
  kind: 'read',
  description:
    'For a Vietnamese company keeping its books in another currency, this list is in VND from each invoice (as entered in VND, otherwise at its recorded VND rate); missing rates refuse the list with VND_RATE_MISSING and the invoices to complete with set_vnd_rates. A Vietnamese company whose chart has no account with the number 33311 (sales) or 1331 (purchases) is refused with VAT_LIST_NO_ACCOUNT when its invoices have tax: that tax is on an account without the number. `vatElsewhere` { note, vat, invoices: [{ invoice, account, vat }] }: invoices with tax on an account that this list does not read; it is in no figure here, neither VAT nor net; tell the Human the note, change nothing. vndFrom.documents names sources and changed rate history. On VND books the ledger figures are unchanged. Bảng kê hóa đơn bán ra (kind "sales") or mua vào ("purchase") for fromDate..toDate (both inclusive, by posting date), from the live ledger: one row per submitted, uncancelled invoice and VAT category on it (10, 8, 5, 0, KCT, KKKNT; none for lines with no VAT template; a sale on a template the company made itself with one row at 10, 8 or 5 % on 33311 is at that rate, with `ownTemplate` naming it, and any other such template is listed by its name), with series, number, invoice date, party and tax code; a supplier\'s invoice entered in parts (issue 340) has a row for each of its bills, and `invoices` counts the bills; credit and debit notes count negative (isReturn). `vat` is the invoice\'s movement on the side\'s VAT account (33311 for sales, 1331 for purchases) and `net` its movement on the party account less `vat`, so the totals equal the ledger exactly; a purchase whose VAT the company couldn\'t deduct (issue 287: posted to its cost, nothing on 133 or held for it) is listed with the VAT its supplier printed and `vatInCost` true, and the result\'s `vatInCost` { invoices, net, vat } adds those up: leave it out when comparing `total.vat` with 1331; `vatMethodNotSaved` (purchases): the owner hasn\'t saved the VAT method: ask them once, as its message says; an invoice with several rates has its posted VAT split by category from its lines. A rate whose stated VAT has a foreign basis gives it as `foreignBasis` { currency, foreignNet, exchangeRate }. `noVatPosted` { note, invoices } (issue 133): their lines have a VAT rate and the books have no VAT for them; tell the Human the note, change nothing. `byRate` and `total` give invoices, net and VAT. `imports` (purchases, issue 403), only with customs declarations: `rows` by VAT slip { declaration, slip, day, period (the return it is on), net, vat }, `onBills` what the bills listed have for the same goods, and `total`, the list with the imports and without `onBills`: for a whole filing period that is [23] and [24] of the return, except the VAT withheld for foreign contractors. `rows`, `byRate` and the list’s own `total` are bills only. format "csv" gives the rows grouped by rate in the Bảng kê columns (STT, series, number, date, tax code, name, description, net, rate as a fraction, VAT, currency, note), as the vat-list import reads them; a foreign basis is written in the description as "1,25 EUR * Tỷ giá 27.000 VND/EUR".',
  input: listInput,
  async run(ctx, args: InferShape<typeof listInput.shape>) {
    checkDates(args.fromDate, args.toDate);
    // For the VAT return: issues 297 and 298 (bills) and 299 (sales).
    const {
      selfOwed: _,
      splitAnew: __,
      importVat: ___,
      notPaid: ____,
      mayOwe: _____,
      unread = [],
      ...list
    } = await core(() =>
      getVatInvoiceList(ctx.fyo, {
        kind: args.kind,
        fromDate: args.fromDate,
        toDate: args.toDate,
        ...(isVietnamCompany(ctx.fyo)
          ? {
              mayBeVat: (account: string) =>
                (args.kind === 'sales' ? mayBeSalesVat : mayBeVat)(
                  ctx.fyo,
                  account
                ),
            }
          : {}),
      })
    );
    refuseWithoutVatAccount(args.kind, list.vatAccounts, unread);
    const elsewhere = [...new Set(unread.map((r) => r.account))];
    const notDeducted = unread.filter((r) => r.vatInCost);
    // Issue 258: 8 % invoices dated after the rate ended, by name.
    const afterCut = await vatCutListed(ctx.fyo, args.kind, list.rows);
    // Issue 388: invoices whose sums at each rate are wrong, by name.
    const leftover = await leftoversInReport(ctx.fyo, args, [
      args.kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice',
    ]);
    // Issue 133: a rate on the lines and no VAT in the books, by name.
    const noVat = await noVatPosted(ctx.fyo, args.kind, list.rows);
    // Issue 403: imports with their customs papers, by their slips.
    const imports =
      args.kind === 'purchase'
        ? await listedImports(
            ctx.fyo,
            (
              await filedReturns(ctx.fyo)
            ).all,
            { from: args.fromDate, to: args.toDate },
            list
          )
        : undefined;
    const cut = {
      ...(unread.length
        ? {
            vatElsewhere: {
              note: vatElsewhereNote(
                args.kind === 'sales',
                elsewhere,
                [...new Set(notDeducted.map((r) => r.invoice))],
                notDeducted.length === unread.length
              ),
              vat: formatUnits(
                unread.reduce((n, r) => n + (parseUnits(r.vat) ?? ZERO), ZERO)
              ),
              invoices: unread,
            },
          }
        : {}),
      ...(imports ? { imports } : {}),
      ...(afterCut.length
        ? { vatCut: { note: VAT_CUT_LISTED_NOTE, invoices: afterCut } }
        : {}),
      ...(leftover.length
        ? { leftoverDiscounts: { note: LEFTOVER_NOTE, invoices: leftover } }
        : {}),
      ...(noVat.length
        ? {
            noVatPosted: {
              note: NO_VAT_POSTED_NOTE[args.kind],
              invoices: noVat,
            },
          }
        : {}),
    };
    if (args.format !== 'csv') {
      return {
        ...list,
        ...cut,
        ...(args.kind === 'purchase'
          ? await vatMethodNotSaved(ctx.fyo, args.fromDate, args.toDate)
          : {}),
      };
    }
    const sales = args.kind === 'sales';
    const who = sales ? 'người mua' : 'người bán';
    const lines = [
      csvLine([
        `BẢNG KÊ HOÁ ĐƠN, CHỨNG TỪ HÀNG HOÁ, DỊCH VỤ ${
          sales ? 'BÁN RA' : 'MUA VÀO'
        }`,
      ]),
      csvLine([`Kỳ: từ ngày ${args.fromDate} đến ngày ${args.toDate}`]),
      csvLine([
        `Đơn vị tiền: ${list.currency === 'VND' ? 'Đồng Việt Nam ' : ''}(${
          list.currency
        })`,
      ]),
      csvLine([
        'STT',
        'Ký hiệu hóa đơn',
        'Số hóa đơn',
        'Ngày, tháng, năm lập hóa đơn',
        `Mã số thuế ${who}`,
        `Tên ${who}`,
        'Mặt hàng',
        `Giá trị HHDV ${sales ? 'bán ra' : 'mua vào'} chưa có thuế`,
        'Thuế suất',
        'Thuế GTGT',
        'Đơn vị tiền tệ',
        'Ghi chú',
      ]),
    ];
    let n = 0;
    const byRate = new Map<string, VatListRow[]>();
    const apart = new Map<string, UnreadTax[]>();
    for (const r of unread)
      apart.set(r.invoice, [...(apart.get(r.invoice) ?? []), r]);
    for (const r of list.rows) {
      byRate.set(r.rate, [...(byRate.get(r.rate) ?? []), r]);
    }
    for (const total of list.byRate) {
      const rows = byRate.get(total.rate) ?? [];
      lines.push(
        csvLine([
          '',
          RATE_TITLE[total.rate] ??
            `Hàng hóa, dịch vụ chịu thuế suất thuế GTGT ${total.rate}%`,
        ])
      );
      for (const r of rows) {
        const b = r.foreignBasis;
        lines.push(
          csvLine([
            ++n,
            r.invoiceSeries,
            r.invoiceNumber,
            r.invoiceDate ?? r.date,
            r.taxId,
            r.party,
            b
              ? `${vnNumber(b.foreignNet)} ${b.currency} * Tỷ giá ${vnNumber(
                  b.exchangeRate
                )} ${list.currency}/${b.currency}`
              : '',
            r.net,
            rateCell(r.rate),
            r.vat,
            b ? b.currency : list.currency,
            `${
              r.isReturn
                ? `Hàng ${sales ? 'bán' : 'mua'} trả lại (${r.invoice})`
                : r.invoice
            }${r.vatInCost ? `. ${VAT_IN_COST_CSV}` : ''}${
              apart.has(r.invoice)
                ? `. ${VAT_ELSEWHERE_CSV(apart.get(r.invoice)!)}`
                : ''
            }`,
          ])
        );
      }
      lines.push(
        csvLine(['', 'Tổng', '', '', '', '', '', total.net, '', total.vat])
      );
    }
    lines.push(
      csvLine([
        '',
        'Tổng cộng',
        '',
        '',
        '',
        '',
        '',
        list.total.net,
        '',
        list.total.vat,
      ]),
      ...(imports ? importLines(imports, list.currency) : [])
    );
    const { rows, ...rest } = list;
    return {
      ...rest,
      ...cut,
      rowCount: rows.length,
      csv: `${lines.join('\n')}\n`,
    };
  },
};
