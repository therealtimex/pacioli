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
import { otherSign, readAmount } from './csvImport';
import type { DecimalSign, SeeCell } from './fileAmounts';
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
    reason: 'bad-row' | 'invalid-account' | 'unpaired' | 'unbalanced';
    message: string;
    rows: number[];
  } | null;
}

export interface NkcParseResult {
  vouchers: NkcVoucher[];
  /** Rows with an amount that are unusable on their own (no date, both sides). */
  badRows: BadRow[];
  /** No safe voucher assignment. Reject the file before making any drafts. */
  unassignedRows: BadRow[];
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

function amountOf(text: string, sign?: DecimalSign): Units | null {
  if (!text) return ZERO;
  return parseUnits(readAmount(text, sign) ?? '');
}

type BadRow = { row: number; message: string };

interface VoucherGroup {
  fields: Omit<NkcVoucher, 'sourceKey' | 'refusal' | 'rows'>;
  rows: NkcRow[];
  key: string;
  first: number;
  last: number;
  issues: BadRow[];
}

function voucherFields(r: string[]) {
  const doc = cell(r, 2);
  return {
    voucherDate: parseSourceDate(cell(r, 0)),
    voucherNo: cell(r, 1),
    // A supplied but invalid date must never join an undated voucher.
    documentDate: doc ? parseSourceDate(doc) ?? doc : null,
    partyCode: cell(r, 3),
    description: cell(r, 4).replace(/\s+/g, ' '),
  };
}

export function parseNkc(
  grid: string[][],
  /** Issue 471: the file's decimal sign, if stated; and its amounts. */
  sign?: DecimalSign,
  see?: SeeCell
): NkcParseResult {
  const source = new Map<number, string[]>();
  const rows: NkcRow[] = [];
  const badRows: BadRow[] = [];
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
    for (const [c, column] of [
      [10, 'debit'],
      [11, 'credit'],
    ] as const)
      if (/\d/.test(cell(r, c)))
        see?.({ line: row, column, text: cell(r, c), of: 'money' });
    const dr = amountOf(cell(r, 10), sign);
    const cr = amountOf(cell(r, 11), sign);
    source.set(row, r);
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
          )}" is not a number${otherSign([cell(r, 10), cell(r, 11)], sign)}`,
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

  const entries = [...rows, ...badRows].sort((a, b) => a.row - b.row);
  const { groups, unassignedRows } = groupVouchers(entries, source);
  const occurrences = new Map<string, number>();
  const vouchers = groups.map((group) => {
    const { fields, rows: g, issues } = group;
    issues.sort((a, b) => a.row - b.row);
    const content = canonical({
      v: 1,
      ...fields,
      rows: g.map((r) => [r.account, r.contra, formatUnits(r.amount)]),
      // A damaged subset must not consume an intact voucher's occurrence.
      ...(issues.length ? { issues: issues.map((r) => r.message) } : {}),
    });
    const n = (occurrences.get(content) ?? 0) + 1;
    occurrences.set(content, n);
    const sourceKey = `${createHash('sha256')
      .update(content)
      .digest('hex')
      .slice(0, 32)}#${n}`;
    return {
      sourceKey,
      ...fields,
      rows: g,
      refusal: issues.length ? badRowRefusal(group) : refusalOf(g),
    };
  });

  return { vouchers, badRows, unassignedRows, skippedRows };
}

// Bad rows can invalidate a balanced pair or separate two otherwise identical
// vouchers. Keep them in source order, even when no amount could be read.
function groupVouchers(
  entries: (NkcRow | BadRow)[],
  source: Map<number, string[]>
) {
  const groups: VoucherGroup[] = [];
  const numbered = new Map<string, VoucherGroup | null>();
  // Rows whose voucher can't be read from their own cells: a broken voucher
  // date, or a broken document date (its raw text would otherwise make a
  // voucher of its own and split the real one, letting the rest draft).
  const loose: {
    issue: BadRow;
    no: string;
    date: string | null;
    index: number;
  }[] = [];
  for (const [index, entry] of entries.entries()) {
    const { voucherDate, voucherNo, documentDate, partyCode, description } =
      'amount' in entry ? entry : voucherFields(source.get(entry.row)!);
    const doc = 'amount' in entry ? '' : cell(source.get(entry.row)!, 2);
    if (!voucherDate || (doc && !parseSourceDate(doc))) {
      if ('message' in entry)
        loose.push({ issue: entry, no: voucherNo, date: voucherDate, index });
      continue;
    }
    const fields = {
      voucherDate,
      voucherNo,
      documentDate,
      partyCode,
      description,
    };
    const key = canonical(fields);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, fields, rows: [], issues: [], first: index, last: index };
      groups.push(group);
      // A repeated number, even in a distant run, is ambiguous.
      if (voucherNo)
        numbered.set(voucherNo, numbered.has(voucherNo) ? null : group);
    }
    group.last = index;
    if ('message' in entry) group.issues.push(entry);
    else group.rows.push(entry);
  }

  // Check uniqueness across the entire file before trusting either neighbor.
  // A run of loose rows may sit between two groups: only those two neighbor it.
  const unassignedRows: BadRow[] = [];
  for (const { issue, no, date, index } of loose) {
    const group = numbered.get(no);
    const before = groups.filter((g) => g.first < index).pop();
    const after = groups.find((g) => g.first > index);
    if (
      !group ||
      (group !== before && group !== after) ||
      (date !== null && date !== group.fields.voucherDate)
    ) {
      unassignedRows.push(issue);
      continue;
    }
    group.issues.push(issue);
  }
  return { groups, unassignedRows };
}

function badRowRefusal({
  fields,
  rows,
  issues,
}: VoucherGroup): NkcVoucher['refusal'] {
  const reasons = issues.map((r) => `row ${r.row}: ${r.message}`).join(', ');
  const label =
    fields.voucherNo || `${fields.voucherDate} ${fields.description}`.trim();
  return {
    reason: 'bad-row',
    rows: [...rows, ...issues].map((r) => r.row).sort((a, b) => a - b),
    message: `Voucher ${label} was skipped. Correct the listed rows and import the file again. Chứng từ ${label} bị bỏ qua. Hãy sửa các dòng sau rồi nhập lại tệp. ${reasons}`,
  };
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
