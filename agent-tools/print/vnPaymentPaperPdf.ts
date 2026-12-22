/**
 * Issue 266: draws a Vietnamese company's payment (vnPaymentPaper.ts) in the
 * order of the circulars' own forms: the company, the number and accounts,
 * the title and date, who paid or was paid, why, the amount in figures and
 * in words, then what the payment settles, and the signatures.
 *
 * What a person writes by hand is left as a dotted line: a missing address
 * or reason, the papers attached, the date of signing, and "Đã nhận đủ số
 * tiền", which confirms that the cash was received.
 */
import type { RGB } from 'pdf-lib';
import type { Layout } from './pdfEngine';
import type { PrintModel, PrintParty } from './printModel';
import type { VnPaymentPaper } from './vnPaymentPaper';

const WORDS = {
  address: 'Địa chỉ',
  number: 'Số',
  debit: 'Nợ',
  credit: 'Có',
  amount: 'Số tiền',
  inWords: '(Viết bằng chữ)',
  attached: 'Kèm theo',
  originals: 'chứng từ gốc',
  signedOn: 'Ngày ..... tháng ..... năm .........',
  receivedInFull: 'Đã nhận đủ số tiền (viết bằng chữ):',
  bankPaper: 'Chứng từ để ghi sổ là giấy báo hoặc sao kê của ngân hàng.',
};

/** Every string of its own the paper may draw, for a fallback font. */
export function vnPaymentPaperTexts(paper: VnPaymentPaper): string[] {
  return [
    ...Object.values(WORDS),
    paper.title,
    paper.unitLabel,
    ...(paper.accounts?.debit ?? []),
    ...(paper.accounts?.credit ?? []),
    ...Object.values(paper.labels),
    paper.reason ?? '',
    paper.method ?? '',
    paper.inWords ?? '',
    ...paper.signatures.flatMap((s) => [s.role, s.how]),
    'Ngày tháng năm 0123456789',
  ];
}

interface Frame {
  left: number;
  right: number;
  grey: RGB;
  /** An amount with its currency. */
  money: (v: string) => string;
  figure: (v: string) => string;
  /** The Vietnamese labels every A4 print has. */
  labels: Record<
    | 'taxId'
    | 'phone'
    | 'method'
    | 'reference'
    | 'cleared'
    | 'settles'
    | 'received'
    | 'paid'
    | 'closed'
    | 'settled',
    string
  >;
}

const LINE_HEIGHT = 14;
/** Room to sign: about 2 cm. */
const SIGNING = 58;

export function drawVnPaymentPaper(
  l: Layout,
  m: PrintModel,
  paper: VnPaymentPaper,
  f: Frame
): void {
  const payment = m.payment!;
  const t = f.labels;
  const dots = (width: number) =>
    '.'.repeat(Math.max(3, Math.floor(width / l.width('.', 9))));
  const centred = (
    text: string,
    middle: number,
    opts: { size: number; bold?: boolean; color?: RGB }
  ) =>
    l.text(text, middle - l.width(text, opts.size, opts.bold) / 2, {
      ...opts,
    });
  const middle = (f.left + f.right) / 2;

  // The company on the left; the number and the accounts on the right.
  const top = l.y;
  const column = (f.right - f.left) * 0.64;
  const company: [string, string | null, boolean?][] = [
    [paper.unitLabel, m.company.name, true],
    // The law asks for it on the paper: a line to fill in when there is none.
    [
      WORDS.address,
      addressOf(m.company) ??
        dots(column - l.width(`${WORDS.address}: `, 9) - 6),
    ],
    [t.taxId, m.company.taxId],
    [t.phone, m.company.phone],
  ];
  for (const [label, value, bold] of company) {
    if (!value) continue;
    for (const part of l.wrap(`${label}: ${value}`, 9, column, bold)) {
      l.text(part, f.left, { bold });
      l.y -= 12;
    }
  }
  const under = l.y;
  l.y = top;
  const refs: [string, string | null, boolean?][] = [
    [WORDS.number, m.name, true],
    ...(paper.accounts
      ? ([
          [WORDS.debit, paper.accounts.debit.join(', ') || dots(50)],
          [WORDS.credit, paper.accounts.credit.join(', ') || dots(50)],
        ] as [string, string][])
      : []),
  ];
  const narrow = f.right - f.left - column - 12;
  for (const [label, value, bold] of refs)
    for (const part of l.wrap(`${label}: ${value ?? ''}`, 9, narrow, bold)) {
      l.text(part, f.right, { bold, right: true });
      l.y -= 12;
    }
  l.y = Math.min(under, l.y) - 20;

  centred(paper.title.toUpperCase(), middle, { size: 16, bold: true });
  l.y -= 16;
  if (m.date) centred(dayInWords(m.date), middle, { size: 9 });
  l.y -= 24;

  const cameIn = paper.direction === 'in';
  const money = payment.money;
  const main = money ? (cameIn ? t.received : t.paid) : WORDS.amount;
  const who = paper.labels.party;
  const settles: [string, string][] = money
    ? [
        [t.closed, f.money(money.writtenOff)],
        [t.settled, f.money(money.settled)],
      ]
    : [];
  const valueX =
    f.left +
    12 +
    Math.max(
      ...[who, main, WORDS.inWords, ...settles.map(([label]) => label)].map(
        (label) => l.width(label, 9)
      )
    );
  const room = f.right - valueX;
  /** A label and its value, or a dotted line to fill in. */
  const row = (label: string, value: string | null, bold = false) => {
    const parts = value ? l.wrap(value, 9, room, bold) : [dots(room)];
    parts.forEach((part, i) => {
      l.need(LINE_HEIGHT);
      if (!i) l.text(label, f.left, { color: f.grey });
      l.text(part, valueX, { bold });
      l.y -= LINE_HEIGHT;
    });
  };
  row(who, m.party?.name ?? null, true);
  row(WORDS.address, m.party ? addressOf(m.party) : null);
  if (m.party?.taxId) row(m.party.taxIdLabel ?? t.taxId, m.party.taxId);
  row(paper.labels.reason, paper.reason);
  row(main, f.money(money?.moved ?? payment.amount), true);
  if (paper.movedOn !== 'none') row(WORDS.inWords, paper.inWords);
  const originals = l.width(WORDS.originals, 9) + 6;
  row(WORDS.attached, `${dots(room - originals)} ${WORDS.originals}`);

  // What today's paper says of a payment besides, under the form's fields.
  const more: [string, string | null][] = [
    [t.method, paper.method],
    [t.reference, payment.referenceId],
    [t.cleared, payment.clearanceDate && dayInFigures(payment.clearanceDate)],
    ...settles,
  ];
  l.y -= 6;
  for (const [label, value] of more) if (value) row(label, value);
  payment.for.forEach((line, i) => {
    l.need(LINE_HEIGHT);
    if (!i) l.text(t.settles, f.left, { color: f.grey });
    l.text(line.referenceName, valueX);
    l.text(f.figure(line.amount), f.right, { right: true });
    l.y -= LINE_HEIGHT;
  });

  if (paper.movedOn === 'bank') {
    l.y -= 10;
    l.need(LINE_HEIGHT);
    l.text(WORDS.bankPaper, f.left, { color: f.grey });
    l.y -= LINE_HEIGHT;
  }
  if (paper.signatures.length) signatures(l, paper, f, centred, dots);
}

/** The signatures and the receipt under them, together on one page. */
function signatures(
  l: Layout,
  paper: VnPaymentPaper,
  f: Frame,
  centred: (
    text: string,
    middle: number,
    opts: { size: number; bold?: boolean; color?: RGB }
  ) => void,
  dots: (width: number) => string
) {
  const each = (f.right - f.left) / paper.signatures.length;
  l.y -= 16;
  l.need(16 + 24 + SIGNING + 2 * LINE_HEIGHT);
  l.text(WORDS.signedOn, f.right, { right: true });
  l.y -= 18;
  const roles = l.y;
  paper.signatures.forEach(({ role, how }, i) => {
    const at = f.left + each * (i + 0.5);
    l.y = roles;
    centred(role, at, { size: 9, bold: true });
    l.y -= 11;
    centred(how, at, { size: 7.5, color: f.grey });
  });
  l.y = roles - 11 - SIGNING - LINE_HEIGHT;
  l.text(WORDS.receivedInFull, f.left);
  const from = f.left + l.width(WORDS.receivedInFull, 9) + 4;
  l.text(dots(f.right - from), from);
  l.y -= LINE_HEIGHT;
}

const addressOf = (p: PrintParty) => p.address?.lines.join(', ') || null;

/** 2026-03-02: 02/03/2026. */
const dayInFigures = (iso: string) =>
  iso.slice(0, 10).split('-').reverse().join('/');

/** 2026-03-02: "Ngày 02 tháng 03 năm 2026". */
function dayInWords(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `Ngày ${d} tháng ${m} năm ${y}`;
}
