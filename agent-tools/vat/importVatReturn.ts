/**
 * What the VAT return says of VAT on imports (issue 403). No figure of the
 * return changes by it:
 *
 * - IMPORT_VAT_NOT_ON_RETURN: the VAT that belongs on this return and isn't in
 *   [24] and [25], and what customs hasn't been paid yet.
 * - IMPORT_VAT_IN_22: [22] comes from the books, so it holds such VAT that
 *   Pacioli's earlier returns left out.
 * - IMPORT_VAT_ON_SUPPLIER: posted bills that owe it to the supplier.
 *
 * `say` has the sentences for the page, in its languages, with their amounts
 * apart; `message` is the English for the agent.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  importVatAccounts,
  ImportVatPart,
  importVatIn,
  importVatOf,
} from './importVat';
import { importVatEffectOf } from 'models/baseModels/Tax/importVat';
import { abs, formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { dongFigures } from '../finance/tax/dong';
import { above, least } from '../contractorTaxPaid';
import { dayBefore } from 'models/vatMethod';
import { dateToISO } from '../money';

type Words = { en: string; vi: string; pl: string };
export interface Said {
  words: Words;
  /** The amounts in {braces}, in đồng, as decimals. */
  amounts: Record<string, string>;
  /** Names in {braces}. */
  names?: Record<string, string>;
}
export interface ImportVatIssue {
  code:
    | 'IMPORT_VAT_NOT_ON_RETURN'
    | 'IMPORT_VAT_IN_22'
    | 'IMPORT_VAT_ON_SUPPLIER';
  entries?: string[];
  documents?: string[];
  [amount: string]: unknown;
  say: Said[];
  message: string;
}

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const money = (x: Units) => formatUnits(x);

export const saidInEnglish = (say: Said[]): string =>
  say
    .map(({ words, amounts, names }) =>
      words.en.replace(
        /\{(\w+)\}/g,
        (all, key: string) => amounts[key] ?? names?.[key] ?? all
      )
    )
    .join(' ');

const W: Record<string, Words> = {
  missing: {
    en: '{amount} of VAT paid at customs (33312) is in the books and not on this return: [24] and [25] are too low by it.',
    vi: 'Sổ sách có {amount} thuế GTGT đã nộp ở khâu nhập khẩu (33312), nhưng tờ khai này không có: chỉ tiêu [24] và [25] thiếu số đó.',
    pl: 'W księgach jest {amount} VAT zapłaconego przy imporcie (33312), którego nie ma w tej deklaracji: pola [24] i [25] są o tyle za niskie.',
  },
  toPay: {
    en: '[40] is too high by up to {high}.',
    vi: 'Chỉ tiêu [40] có thể cao hơn số đúng, nhiều nhất là {high}.',
    pl: 'Pole [40] jest za wysokie, najwyżej o {high}.',
  },
  toCarry: {
    en: '[41] and [43] are too low by up to {low}.',
    vi: 'Chỉ tiêu [41] và [43] có thể thấp hơn số đúng, nhiều nhất là {low}.',
    pl: 'Pola [41] i [43] są za niskie, najwyżej o {low}.',
  },
  add: {
    en: 'Before you file, have your accountant add it to [24] and [24a], what of it can be deducted to [25], and the value on the customs declaration to [23] and [23a]. You need the slip that shows it was paid.',
    vi: 'Trước khi nộp tờ khai, hãy nhờ kế toán cộng số này vào [24] và [24a], phần được khấu trừ vào [25], và giá trị trên tờ khai hải quan vào [23] và [23a]. Bạn cần có chứng từ nộp thuế.',
    pl: 'Przed złożeniem deklaracji poproś księgowego o dodanie tej kwoty do pól [24] i [24a], części podlegającej odliczeniu do pola [25], a wartości ze zgłoszenia celnego do pól [23] i [23a]. Potrzebny jest dowód zapłaty.',
  },
  back: {
    en: '{amount} of VAT paid at customs (33312) was taken back in this period, and this return doesn’t have it. If it was added to an earlier return, have your accountant take it off [24], [24a] and [25] of this one.',
    vi: 'Trong kỳ này có {amount} thuế GTGT khâu nhập khẩu (33312) được ghi giảm, và tờ khai này không có số đó. Nếu số này đã được cộng vào một tờ khai trước, hãy nhờ kế toán trừ khỏi [24], [24a] và [25] của tờ khai này.',
    pl: 'W tym okresie wycofano {amount} VAT zapłaconego przy imporcie (33312), a ta deklaracja tego nie uwzględnia. Jeśli dodano go do wcześniejszej deklaracji, poproś księgowego o odjęcie go od pól [24], [24a] i [25] tej deklaracji.',
  },
  unpaid: {
    en: 'Customs isn’t paid by the books for {unpaid} of VAT on imports (33312) booked in this period. It belongs on the return of the month in which it is paid.',
    vi: 'Theo sổ sách, {unpaid} thuế GTGT hàng nhập khẩu (33312) ghi trong kỳ này chưa được nộp. Số này thuộc tờ khai của tháng nộp thuế.',
    pl: 'Według ksiąg {unpaid} VAT od importu (33312) zaksięgowanego w tym okresie nie zapłacono jeszcze. Należy do deklaracji za miesiąc zapłaty.',
  },
  allOfTie: {
    en: 'This is the difference between the VAT accounts (1331, 1332) and [24]: don’t look for another.',
    vi: 'Đây chính là chênh lệch giữa tài khoản 133 và chỉ tiêu [24], không có chênh lệch nào khác.',
    pl: 'To jest cała różnica między kontami VAT (1331, 1332) a polem [24]; innej nie ma.',
  },
  partOfTie: {
    en: '{tie} of the difference between the VAT accounts (1331, 1332) and [24] is this.',
    vi: 'Trong chênh lệch giữa tài khoản 133 và chỉ tiêu [24], {tie} là do khoản này.',
    pl: 'Z różnicy między kontami VAT (1331, 1332) a polem [24] przypada na to {tie}.',
  },
  noRate: {
    en: 'The đồng of {entries} aren’t known, so their VAT is in no amount here: record the rate.',
    vi: 'Chưa biết số tiền đồng của {entries}, nên các số trên không gồm khoản đó. Hãy ghi tỷ giá.',
    pl: 'Nie są znane kwoty w dongach dla {entries}, więc nie ma ich w tych kwotach. Zapisz kurs.',
  },
  in22: {
    en: '[22] has {in22} of VAT paid at customs (33312) that Pacioli’s earlier returns left out. If your accountant didn’t add it to them, give [43] as it was filed, and have the accountant add the VAT to this return.',
    vi: 'Chỉ tiêu [22] có {in22} thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có. Nếu kế toán chưa cộng số này vào các tờ khai đó, hãy cho agent biết [43] trên tờ khai đã nộp, và nhờ kế toán cộng số thuế này vào tờ khai này.',
    pl: 'Pole [22] zawiera {in22} VAT zapłaconego przy imporcie (33312), którego nie było we wcześniejszych deklaracjach z Pacioli. Jeśli księgowy go tam nie dodał, podaj [43] ze złożonej deklaracji i poproś księgowego o dodanie tego VAT do tej deklaracji.',
  },
  partIn22: {
    en: '[22] has {in22} of the {all} of VAT paid at customs (33312) that Pacioli’s earlier returns left out. If your accountant didn’t add it to them, give [43] as it was filed, and have the accountant add all {all} to this return.',
    vi: 'Chỉ tiêu [22] có {in22} trong số {all} thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có. Nếu kế toán chưa cộng số này vào các tờ khai đó, hãy cho agent biết [43] trên tờ khai đã nộp, và nhờ kế toán cộng toàn bộ {all} vào tờ khai này.',
    pl: 'Pole [22] zawiera {in22} z {all} VAT zapłaconego przy imporcie (33312), którego nie było we wcześniejszych deklaracjach z Pacioli. Jeśli księgowy go tam nie dodał, podaj [43] ze złożonej deklaracji i poproś księgowego o dodanie całej kwoty {all} do tej deklaracji.',
  },
  tooSoon: {
    en: '[22] has {early} of VAT on imports (33312) from earlier months that customs isn’t paid for by the books. It can’t be deducted yet: give [43] as it was filed.',
    vi: 'Chỉ tiêu [22] có {early} thuế GTGT hàng nhập khẩu (33312) của các tháng trước mà theo sổ sách chưa được nộp. Số này chưa được khấu trừ: hãy cho agent biết [43] trên tờ khai đã nộp.',
    pl: 'Pole [22] zawiera {early} VAT od importu (33312) z wcześniejszych miesięcy, którego według ksiąg nie zapłacono. Nie można go jeszcze odliczyć: podaj [43] ze złożonej deklaracji.',
  },
  onSupplier: {
    en: '{bill} has {vat} of VAT on imports (33312) in what you owe the supplier, and [23] is too high by it. Check it before you pay.',
    vi: 'Hóa đơn {bill} có {vat} thuế GTGT hàng nhập khẩu (33312) nằm trong số phải trả nhà cung cấp, nên chỉ tiêu [23] cao hơn thực tế đúng số đó. Hãy kiểm tra trước khi thanh toán.',
    pl: 'Faktura {bill} ma {vat} VAT od importu (33312) w kwocie należnej dostawcy, a pole [23] jest o tyle za wysokie. Sprawdź ją przed zapłatą.',
  },
  offSupplier: {
    en: '{bill} takes {vat} of VAT on imports (33312) off what you owe the supplier. Check it before you pay.',
    vi: 'Hóa đơn {bill} trừ {vat} thuế GTGT hàng nhập khẩu (33312) khỏi số phải trả nhà cung cấp. Hãy kiểm tra trước khi thanh toán.',
    pl: 'Faktura {bill} odejmuje {vat} VAT od importu (33312) od kwoty należnej dostawcy. Sprawdź ją przed zapłatą.',
  },
  correct: {
    en: 'To correct a bill, cancel it and enter it again without that tax. If the bill is paid, or its month is closed or filed, ask your accountant first.',
    vi: 'Để sửa hóa đơn, hãy hủy và nhập lại không có mẫu thuế đó. Nếu hóa đơn đã thanh toán, hoặc tháng của hóa đơn đã khóa sổ hay đã nộp tờ khai, hãy hỏi kế toán trước.',
    pl: 'Aby poprawić fakturę, anuluj ją i wprowadź ponownie bez tego podatku. Jeśli faktura jest zapłacona albo jej miesiąc zamknięto lub rozliczono, najpierw zapytaj księgowego.',
  },
  entry: {
    en: 'Then book the VAT with an entry: debit 1331, credit 33312.',
    vi: 'Sau đó ghi thuế GTGT bằng một bút toán: Nợ 1331, Có 33312.',
    pl: 'Następnie zaksięguj VAT zapisem: Wn 1331, Ma 33312.',
  },
};

export interface ReturnPeriod {
  from: string;
  to: string;
  /** Its own figures, in đồng. */
  v22: Units;
  v40: Units;
  /** [22] is from the books. */
  from22: boolean;
  /** 1331 and [24] differ by this, in the books' currency. */
  tie: Units;
  foreign: boolean;
  inputs: string[];
  /** The first day of the returns this goes by. */
  first: string;
  /** The books' VAT credit before a day. */
  creditBefore: (day: string) => Promise<Units>;
}

export async function importVatIssues(
  fyo: Fyo,
  p: ReturnPeriod
): Promise<ImportVatIssue[]> {
  const issues: ImportVatIssue[] = [];
  const put = (
    code: ImportVatIssue['code'],
    say: Said[],
    more: Record<string, unknown>
  ) => issues.push({ code, ...more, say, message: saidInEnglish(say) });
  const vat = await importVatOf(fyo, p.to);
  if (vat) {
    const inDong = await dongOf(fyo, vat.booked, p.foreign ? p.inputs : null);
    const here = (x: ImportVatPart) => x.date >= p.from && x.date <= p.to;
    const now = vat.deductible.filter(here);
    const open = vat.unpaidOn(p.to);
    // [22] first: VAT that was booked before and is paid now can be in it.
    const in22 = await vatIn22(p, vat.booked);
    const early = least(
      in22.amount,
      inDong.sum(open.filter((x) => x.date < p.from))
    );
    const already = least(
      in22.amount - early,
      above(inDong.sum(now.filter((x) => in22.entries.includes(x.entry))))
    );
    const amount = inDong.sum(now) - already;
    const openHere = open.filter((x) => x.date >= p.from);
    const unpaid = inDong.sum(openHere);
    const names = [
      ...new Set([
        ...importVatIn(now, p.from, p.to).entries,
        ...openHere.map((x) => x.entry),
      ]),
    ].sort();
    const unknown = names.filter((x) => inDong.unknown.has(x));
    if (amount !== ZERO || unpaid > ZERO || unknown.length) {
      const high = least(above(amount), above(p.v40));
      const booked = importVatIn(vat.booked, p.from, p.to).amount;
      const say: Said[] = [];
      const add = (
        words: Words,
        amounts: Record<string, Units> = {},
        given?: Record<string, string>
      ) =>
        say.push({
          words,
          amounts: Object.fromEntries(
            Object.entries(amounts).map(([k, x]) => [k, money(x)])
          ),
          ...(given ? { names: given } : {}),
        });
      if (amount > ZERO) {
        add(W.missing, { amount });
        if (high > ZERO) add(W.toPay, { high });
        if (amount > high) add(W.toCarry, { low: amount - high });
        add(W.add);
      } else if (amount < ZERO) add(W.back, { amount: -amount });
      if (unpaid > ZERO) add(W.unpaid, { unpaid });
      if (unknown.length) add(W.noRate, {}, { entries: unknown.join(', ') });
      // Compared in the books' currency, and said only where that is đồng.
      if (!p.foreign && booked !== ZERO && p.tie !== ZERO)
        if (booked === p.tie) add(W.allOfTie);
        else add(W.partOfTie, { tie: booked });
      put('IMPORT_VAT_NOT_ON_RETURN', say, {
        entries: names,
        amount: money(amount),
        ...(unpaid > ZERO ? { unpaid: money(unpaid) } : {}),
      });
    }
    if (in22.amount > ZERO) {
      const all = in22.all - inDong.sum(open.filter((x) => x.date < p.from));
      const rest = in22.amount - early;
      put(
        'IMPORT_VAT_IN_22',
        [
          ...(early > ZERO
            ? [{ words: W.tooSoon, amounts: { early: money(early) } }]
            : []),
          ...(rest > ZERO
            ? [
                {
                  words: rest === all ? W.in22 : W.partIn22,
                  amounts: { in22: money(rest), all: money(all) },
                },
              ]
            : []),
        ],
        {
          entries: in22.entries,
          in22: money(in22.amount),
          amount: money(in22.all),
        }
      );
    }
  }
  const bills = await billsOnSupplier(fyo, p.from, p.to);
  if (bills.length)
    put(
      'IMPORT_VAT_ON_SUPPLIER',
      [
        ...bills.map((b) => ({
          words: b.vat > ZERO ? W.onSupplier : W.offSupplier,
          amounts: { vat: money(abs(b.vat)) },
          names: { bill: b.name },
        })),
        { words: W.correct, amounts: {} },
        { words: W.entry, amounts: {} },
      ],
      { documents: bills.map((b) => b.name) }
    );
  return issues;
}

/** What [22] from the books has of it, and from which entries. */
async function vatIn22(
  p: Pick<ReturnPeriod, 'from' | 'from22' | 'v22' | 'first' | 'creditBefore'>,
  booked: ImportVatPart[]
) {
  const none = { amount: ZERO, all: ZERO, entries: [] as string[] };
  if (!p.from22 || p.v22 <= ZERO || !booked.some((x) => x.date < p.from))
    return none;
  // Since the books last had no credit at the end of a month.
  let since = p.from;
  while (since > p.first) {
    since = monthBefore(since);
    if ((await p.creditBefore(since)) <= ZERO) break;
  }
  const { amount: all, entries } = importVatIn(
    booked,
    since < p.first ? p.first : since,
    dayBefore(p.from)
  );
  const still = all - netBack(booked.filter((x) => x.date >= p.from));
  return still > ZERO
    ? { amount: least(still, p.v22), all: still, entries: entries.sort() }
    : none;
}

/**
 * What entries of a period took off 1331 against 33312: no refund, for which
 * [22] goes down (vatCarriedIn.ts), as far as there is a credit. By nothing
 * else: `vatIn22` can miss VAT of a month that was paid as shown, what is in
 * the opening balance is no such entry, and what the period books itself isn't
 * in [22], so it covers nothing there. Each would ask for too little tax.
 */
export async function importVatTakenBack(
  fyo: Fyo,
  p: Pick<ReturnPeriod, 'from' | 'to'>,
  credit: Units
): Promise<{ entries: Map<string, Units>; off: Units }> {
  const entries = new Map<string, Units>();
  for (const x of (await importVatOf(fyo, p.to))?.booked ?? [])
    if (x.date >= p.from && x.amount < ZERO)
      entries.set(x.entry, (entries.get(x.entry) ?? ZERO) - x.amount);
  const back = [...entries.values()].reduce((n, x) => n + x, ZERO);
  return { entries, off: least(back, above(credit)) };
}

const netBack = (parts: ImportVatPart[]) =>
  above(-parts.reduce((n, x) => n + x.amount, ZERO));

/** The first day of the month before a day's own. */
const monthBefore = (day: string) => {
  const [y, m] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
};

/**
 * Parts of entries in đồng. On books in another currency by the entry's own
 * đồng, or its saved rate; one with neither is named, and in no amount.
 */
export async function dongOf(
  fyo: Fyo,
  booked: ImportVatPart[],
  /** The input VAT accounts, on books in another currency; else null. */
  inputs: string[] | null
) {
  const unknown = new Set<string>();
  const of = new Map<string, { vnd: Units; amount: Units }>();
  if (inputs && booked.length) {
    const docs = booked.map((x) => ({
      schemaName: ModelNameEnum.JournalEntry as string,
      name: x.entry,
    }));
    const figures = await dongFigures(fyo, docs);
    for (const [k, x] of booked.entries()) {
      const amount = abs(x.amount);
      const dong = await figures.part(docs[k], inputs, amount);
      if (dong) of.set(x.entry, { vnd: dong.vnd, amount });
      else unknown.add(x.entry);
    }
  }
  const one = (x: ImportVatPart): Units => {
    if (!inputs) return x.amount;
    const its = of.get(x.entry);
    return its && its.amount !== ZERO
      ? (x.amount * its.vnd) / its.amount
      : ZERO;
  };
  return {
    unknown,
    one,
    sum: (parts: ImportVatPart[]) => parts.reduce((n, x) => n + one(x), ZERO),
  };
}

/** Posted bills of a period whose tax puts this VAT on the supplier. */
async function billsOnSupplier(fyo: Fyo, from: string, to: string) {
  const accounts = await importVatAccounts(fyo);
  if (!accounts.size) return [];
  const net = new Map<string, Units>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: {
      account: ['in', [...accounts]],
      referenceType: ModelNameEnum.PurchaseInvoice,
      reverted: false,
    } as never,
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    net.set(name, (net.get(name) ?? ZERO) + u(r.debit) - u(r.credit));
  }
  if (!net.size) return [];
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: { name: ['in', [...net.keys()]] },
  })) as { name: string; date: unknown; returnAgainst?: string | null }[];
  // What a debit note took back is owed no more.
  for (const b of bills)
    if (b.returnAgainst && net.has(b.returnAgainst))
      net.set(
        b.returnAgainst,
        (net.get(b.returnAgainst) as Units) + (net.get(b.name) as Units)
      );
  const effects = new Map<string, boolean>();
  const found: { name: string; vat: Units }[] = [];
  for (const b of bills) {
    const date = dateToISO(b.date) ?? '';
    const vat = net.get(b.name) as Units;
    if (b.returnAgainst || date < from || date > to || vat === ZERO) continue;
    for (const { tax } of (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['tax'],
      filters: { parent: b.name },
    })) as { tax?: string | null }[]) {
      if (!tax) continue;
      if (!effects.has(tax))
        effects.set(tax, (await importVatEffectOf(fyo, tax)) !== null);
      if (!effects.get(tax)) continue;
      found.push({ name: b.name, vat });
      break;
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}
