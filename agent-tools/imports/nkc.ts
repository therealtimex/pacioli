/**
 * The Vietnamese general journal ("Nhật ký chung", NKC) layout, as kept in
 * Excel by small-business accountants (Spike 04 / WP2.4).
 *
 * Columns, in order (A..L):
 *   0 voucher date (ngày ghi sổ)   1 voucher number (số hiệu, often empty)
 *   2 document date                3 party code (MST)
 *   4 description (diễn giải)      5 posted flag ("v")
 *   6 page                         7 line
 *   8 account (TK)                 9 contra account (TK đối ứng)
 *  10 debit (Nợ)                  11 credit (Có)
 *
 * Every journal line appears twice, once from each side: the row for
 * account A with contra B and the mirror row for B with contra A, the same
 * amount on the other side. A voucher is a run of consecutive rows with the
 * same voucher date, voucher number, document date, party code and
 * description. One journal entry per voucher takes one line per row (the
 * row's own account side), so each pair gives its debit and its credit once.
 *
 * Title blocks, column headers, totals and footers are skipped. A dated
 * account line without an amount is reported. A row with an amount must have a voucher
 * date. A voucher is refused, never guessed, when any of its rows has an
 * account or contra that is not an account code (e.g. "Đã ĐK"), when a row
 * has no mirror, or when it has both a debit and a credit.
 */
import { csvLineIndex } from 'models/bank/csvSource';
import { createHash } from 'crypto';
import { Units, ZERO, abs, formatUnits, parseUnits } from '../decimal';
import { isAccountCode } from './accounts';
import { canonical } from '../store';

export interface NkcRow {
  /** 1-based line number in the file. */
  row: number;
  voucherDate: string;
  voucherNo: string;
  documentDate: string | null;
  partyCode: string;
  description: string;
  account: string;
  contra: string;
  /** Signed: debit positive, credit negative. */
  amount: Units;
}

export interface NkcVoucher {
  /** Stable across re-imports of the same file content. */
  sourceKey: string;
  voucherDate: string;
  voucherNo: string;
  documentDate: string | null;
  partyCode: string;
  description: string;
  rows: NkcRow[];
  /** Why it cannot be imported; null if it can. */
  refusal: {
    reason: 'invalid-account' | 'unpaired' | 'unbalanced';
    message: string;
    rows: number[];
  } | null;
}

export interface NkcParseResult {
  vouchers: NkcVoucher[];
  /** Rows with an amount that are unusable on their own (no date, both sides). */
  badRows: { row: number; message: string }[];
  skippedRows: number;
}

const cell = (r: string[], i: number) => (r[i] ?? '').trim();

/** `YYYY-MM-DD`, `YYYY-MM-DD hh:mm[:ss]`, `YYYY-MM-DDThh:mm…`, or `DD/MM/YYYY`. */
export function parseSourceDate(value: string): string | null {
  const v = value.trim();
  let m =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?$/.exec(
      v
    );
  let y: number, mo: number, d: number;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo - 1 ||
    date.getUTCDate() !== d
  )
    return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(
    d
  ).padStart(2, '0')}`;
}

function amountOf(text: string): Units | null {
  if (!text) return ZERO;
  return parseUnits(text);
}

export function parseNkc(grid: string[][]): NkcParseResult {
  const rows: NkcRow[] = [];
  const badRows: { row: number; message: string }[] = [];
  let skippedRows = 0;

  grid.forEach((r, index) => {
    const i = csvLineIndex(r, index);
    const row = i + 1;
    const dateText = cell(r, 0);
    const voucherDate = parseSourceDate(dateText);
    const dated =
      !!voucherDate ||
      /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})/.test(dateText);
    const hasAccounts = !!(cell(r, 8) || cell(r, 9));
    const dr = amountOf(cell(r, 10));
    const cr = amountOf(cell(r, 11));
    if (dr === null || cr === null) {
      // Text in an amount column: a header row ("NỢ", "SỐ TIỀN"), unless the
      // row otherwise looks like data.
      // A unit label can follow a placeholder date in the title block.
      if (dated && (hasAccounts || /\d/.test(cell(r, 10) + cell(r, 11)))) {
        badRows.push({
          row,
          message: `debit/credit "${cell(r, 10)}"/"${cell(
            r,
            11
          )}" is not a number`,
        });
      } else {
        skippedRows++;
      }
      return;
    }
    if (dr === ZERO && cr === ZERO) {
      if (dated && hasAccounts) {
        badRows.push({
          row,
          message: 'has an account but neither a debit nor a credit',
        });
      } else {
        skippedRows++;
      }
      return;
    }
    if (!voucherDate) {
      // Totals rows ("Tổng số phát sinh") carry amounts but no date and no
      // account code.
      if (!dated && !isAccountCode(cell(r, 8)) && !isAccountCode(cell(r, 9))) {
        skippedRows++;
        return;
      }
      badRows.push({
        row,
        message: `voucher date "${cell(r, 0)}" is not a date`,
      });
      return;
    }
    if (dr !== ZERO && cr !== ZERO) {
      badRows.push({ row, message: 'has both a debit and a credit' });
      return;
    }
    const docText = cell(r, 2);
    const documentDate = docText ? parseSourceDate(docText) : null;
    if (docText && !documentDate) {
      badRows.push({
        row,
        message: `document date "${docText}" is not a date`,
      });
      return;
    }
    rows.push({
      row,
      voucherDate,
      voucherNo: cell(r, 1),
      documentDate,
      partyCode: cell(r, 3),
      description: cell(r, 4).replace(/\s+/g, ' '),
      account: cell(r, 8),
      contra: cell(r, 9),
      amount: dr !== ZERO ? dr : -cr,
    });
  });

  // Group consecutive rows into vouchers.
  const groups: NkcRow[][] = [];
  const keyOf = (r: NkcRow) =>
    canonical([
      r.voucherDate,
      r.voucherNo,
      r.documentDate,
      r.partyCode,
      r.description,
    ]);
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && keyOf(last[0]) === keyOf(r)) last.push(r);
    else groups.push([r]);
  }

  const occurrences = new Map<string, number>();
  const vouchers = groups.map((g) => {
    const head = g[0];
    const content = canonical({
      v: 1,
      voucherDate: head.voucherDate,
      voucherNo: head.voucherNo,
      documentDate: head.documentDate,
      partyCode: head.partyCode,
      description: head.description,
      rows: g.map((r) => [r.account, r.contra, formatUnits(r.amount)]),
    });
    const n = (occurrences.get(content) ?? 0) + 1;
    occurrences.set(content, n);
    const sourceKey = `${createHash('sha256')
      .update(content)
      .digest('hex')
      .slice(0, 32)}#${n}`;
    return {
      sourceKey,
      voucherDate: head.voucherDate,
      voucherNo: head.voucherNo,
      documentDate: head.documentDate,
      partyCode: head.partyCode,
      description: head.description,
      rows: g,
      refusal: refusalOf(g),
    };
  });

  return { vouchers, badRows, skippedRows };
}

function refusalOf(g: NkcRow[]): NkcVoucher['refusal'] {
  const invalid = g.filter(
    (r) => !isAccountCode(r.account) || !isAccountCode(r.contra)
  );
  if (invalid.length) {
    const values = [
      ...new Set(
        invalid
          .flatMap((r) => [r.account, r.contra])
          .filter((v) => !isAccountCode(v))
      ),
    ];
    return {
      reason: 'invalid-account',
      message: `no valid account: ${values
        .map((v) => `"${v}"`)
        .join(', ')} (rows ${invalid.map((r) => r.row).join(', ')})`,
      rows: g.map((r) => r.row),
    };
  }

  // Each row needs its mirror: contra ↔ account, the opposite amount.
  const open = [...g];
  const unpaired: NkcRow[] = [];
  while (open.length) {
    const r = open.shift()!;
    const j = open.findIndex(
      (o) =>
        o.account === r.contra &&
        o.contra === r.account &&
        o.amount === -r.amount
    );
    if (j === -1) unpaired.push(r);
    else open.splice(j, 1);
  }
  if (unpaired.length) {
    return {
      reason: 'unpaired',
      message: `rows ${unpaired
        .map((r) => r.row)
        .join(
          ', '
        )} have no mirror row (account and contra swapped, same amount on the other side)`,
      rows: g.map((r) => r.row),
    };
  }

  const sum = g.reduce((s, r) => s + r.amount, ZERO);
  if (sum !== ZERO) {
    return {
      reason: 'unbalanced',
      message: `debits and credits differ by ${formatUnits(abs(sum))}`,
      rows: g.map((r) => r.row),
    };
  }
  return null;
}
