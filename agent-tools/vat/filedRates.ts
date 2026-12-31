/**
 * Issue 470: books in another currency, and a VND rate that was changed after
 * a return was recorded as filed. The return's VAT in đồng changes with it, but
 * no document was entered: this names the document, by the rate it had then.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import {
  DocRef,
  DocumentVnd,
  refKey,
  VND_RATE,
  VND_RATE_DOCUMENTS,
  vndFiguresFor,
} from 'models/regionalModels/vn/vndFigures';
import { ModelNameEnum } from 'models/types';
import { abs, formatUnits, Units, WHOLE, ZERO } from '../decimal';
import { u } from '../finance/tax/common';
import { asFiled, ENTRY_OF, isNamed, Review } from './entryReviews';
import { RATE_OF } from './filedAnswers';
import {
  enteredBetween,
  LateItem,
  NOW,
  OnBox,
  RateHad,
  VatBooks,
} from './filedLater';
import type { FiledReturn, FiledRow, KeptAt } from './filedReturns';
import { importKinds, inParts } from './importVat';
import { Said, saidInEnglish, Words } from './importVatReturn';

export interface RateChange extends DocRef {
  /** Đồng for one unit, when the return was recorded and now. */
  was: string;
  rate: string;
  /** Its VAT in đồng now, and how much more than then; below zero: less. */
  output: { vat: Units; more: Units };
  input: { vat: Units; more: Units };
  /** What later returns have of it, and what is left: more tax, or less. */
  had: RateHad;
  left: Units;
  /**
   * A journal entry, whose VAT is on no return that Pacioli works out. Nobody
   * but the owner knows what the filed one has of it: they are asked, without
   * an amount, until a later return has something for it. One of an import and
   * nothing else is no such entry: Pacioli says itself how much of its VAT is
   * for [24a]. `isMixed`: an import, and other VAT beside it.
   * `on`: what later returns have for it, each box by itself. `cancelled`: that
   * was so before the cancel. `isGone`: deleted since, so the ledger doesn't
   * tell any more when it was cancelled.
   */
  entry?: {
    isAsked: boolean;
    isMixed?: boolean;
    on: OnBox[];
    cancelled?: true;
    isGone?: true;
    /** The number of its last VND rate, and the owner's answer that holds. */
    number?: number;
    review?: Review;
  };
}

const ENTRY = 'JournalEntry';

/** When the figures of a record were read; a corrected one keeps that. */
const momentOf = (row: FiledRow): string | null =>
  row.kept ? (JSON.parse(row.kept) as KeptAt).at ?? null : null;

type Books = Pick<VatBooks, 'inputs' | 'output' | 'takenBack' | 'foreign'>;
type Filed = Pick<FiledReturn, 'from' | 'to' | 'last' | 'reviews'>;

/** When the rates of each document were recorded (vndRateMoments). */
type Moments = Map<string, number[]>;
const keysOf = (
  moments: Moments,
  isOf: (x: number[], key: string) => boolean
) =>
  new Set([...moments].filter(([key, x]) => isOf(x, key)).map(([key]) => key));

/**
 * Of the documents asked for, those with VAT that were in the books when the
 * last return of a period was recorded and still are, and that moment. With
 * none to ask for, no ledger is read: that is so in most books.
 */
async function onRecord(
  fyo: Fyo,
  one: Filed,
  books: Books,
  askedFor: (at: number) => Set<string>
) {
  const at = books.foreign ? momentOf(one.last) : null;
  if (!at) return null;
  const asked = askedFor(Date.parse(at));
  if (!asked.size) return null;
  const { ledgerUpTo } = one.last;
  const key = (x: { type: string; name: string }) =>
    refKey({ referenceType: x.type, referenceName: x.name });
  const since = await enteredBetween(fyo, one, ledgerUpTo, NOW, books);
  const moved = new Set(since.map(key));
  const refs = (await enteredBetween(fyo, one, 0, ledgerUpTo, books))
    .filter(
      (x) =>
        asked.has(key(x)) &&
        !moved.has(key(x)) &&
        (x.input !== ZERO || x.output !== ZERO) &&
        (VND_RATE_DOCUMENTS as readonly string[]).includes(x.type)
    )
    .map((x) => ({ referenceType: x.type, referenceName: x.name }));
  return refs.length ? { at, refs } : null;
}

/** By document, the recorded return that it is on, and its VND rate then. */
export async function ratesOnRecord(
  fyo: Fyo,
  filed: (Filed & Pick<FiledReturn, 'period'>)[],
  books: Books,
  moments: Moments
): Promise<Map<string, { period: string; rate: string }>> {
  const out = new Map<string, { period: string; rate: string }>();
  for (const one of filed) {
    const its = await onRecord(fyo, one, books, (at) =>
      keysOf(moments, (x) => x.some((y) => y <= at))
    );
    if (!its) continue;
    const { documents } = await vndFiguresFor(fyo, its.refs, its.at);
    for (const [key, x] of documents)
      if (x.basis === 'recorded')
        out.set(key, { period: one.period, rate: x.rate });
  }
  return out;
}

/**
 * The documents of a filed period that were in the books when its last return
 * was recorded, still are, and have another VND rate since then; and those of
 * which a later return has something (ratesHad), as it can have that beside
 * the last return, or be the only one that takes it back.
 */
export async function ratesChanged(
  fyo: Fyo,
  one: Filed,
  books: Books,
  hadBy: Map<string, RateHad>,
  boxes: Map<string, OnBox[]>,
  moments: Moments
): Promise<RateChange[]> {
  const its = [
    ...(await changedSince(fyo, one, books, hadBy, boxes, moments)),
    ...(await cancelledSince(fyo, boxes)),
  ];
  const names = its.flatMap((x) => (x.entry ? x.referenceName : []));
  if (!names.length) return its;
  const numbers = await lastRates(fyo, names);
  return its.map((x) => {
    if (!x.entry) return x;
    const number = numbers.get(x.referenceName) ?? 0;
    const review = one.reviews?.get(`${ENTRY_OF}${x.referenceName}`);
    const said = review?.part;
    const isHeld =
      x.entry.isAsked &&
      !review?.ended &&
      (said?.say === 'never' || said?.say === 'checked') &&
      said.rate === number &&
      said.cancelled === !!x.entry.cancelled;
    return {
      ...x,
      entry: {
        ...{ ...x.entry, number },
        ...(isHeld ? { isAsked: false, review } : {}),
      },
    };
  });
}

/** By entry, the number of the last VND rate that was recorded for it. */
async function lastRates(fyo: Fyo, names: string[]) {
  const out = new Map<string, number>();
  for (const part of inParts([...new Set(names)]))
    for (const r of (await fyo.db.getAllRaw(VND_RATE, {
      fields: ['name', 'referenceName'],
      filters: { referenceType: ENTRY, referenceName: ['in', part] },
    })) as Record<'name' | 'referenceName', unknown>[]) {
      const name = String(r.referenceName);
      out.set(name, Math.max(out.get(name) ?? 0, Number(r.name)));
    }
  return out;
}

async function changedSince(
  fyo: Fyo,
  one: Filed,
  books: Books,
  hadBy: Map<string, RateHad>,
  boxes: Map<string, OnBox[]>,
  moments: Moments
): Promise<RateChange[]> {
  const nameOf = (ref: DocRef) => `${ref.referenceType}/${ref.referenceName}`;
  const isHad = (ref: DocRef) => hadBy.has(nameOf(ref));
  // A new document's first rate is no change. An entry can have had one of its
  // own, by its lines, before any was recorded.
  const entry = refKey({ referenceType: ENTRY, referenceName: '' });
  const its = await onRecord(
    fyo,
    one,
    books,
    (at) =>
      new Set([
        ...[...hadBy.keys()].map((of) => refKey(refOfHad(of))),
        ...keysOf(
          moments,
          (x, key) =>
            x.some((y) => y > at) &&
            (key.startsWith(entry) || x.some((y) => y <= at))
        ),
      ])
  );
  if (!its) return [];
  const { at, refs } = its;
  const now = (await vndFiguresFor(fyo, refs)).documents;
  const isLater = (day: string) => Date.parse(day) > Date.parse(at);
  const changed = refs.filter(
    (r) =>
      isHad(r) || now.get(refKey(r))?.history.some((x) => isLater(x.recordedAt))
  );
  const then = (await vndFiguresFor(fyo, changed, at)).documents;
  const net = (x: DocumentVnd) => {
    const of = (accounts: string[]) =>
      accounts.reduce((n, k) => n + u(x.byAccount[k] ?? 0), ZERO);
    return -of(books.output) - of(books.inputs);
  };
  // On both only if the rate changed between the record that the later return
  // was made with and the last one. Else it went back: that return is too high.
  for (const ref of changed.filter(isHad))
    for (const y of hadBy.get(`${ref.referenceType}/${ref.referenceName}`)!
      .on) {
      const before = y.before && momentOf(y.before);
      if (!before) continue;
      const { documents } = await vndFiguresFor(fyo, [ref], before);
      const [old, last] = [documents.get(refKey(ref)), then.get(refKey(ref))];
      const more = old && last ? net(last) - net(old) : ZERO;
      y.twice = y.net > ZERO ? more >= y.net - WHOLE : more <= y.net + WHOLE;
    }
  const imports = await importKinds(
    fyo,
    changed.filter((x) => x.referenceType === ENTRY).map((x) => x.referenceName)
  );
  return changed.flatMap((ref) => {
    const its = [then.get(refKey(ref)), now.get(refKey(ref))];
    const [a, b] = its;
    // It had no rate then, so it was on no return that Pacioli worked out.
    if (!a || !b) return [];
    const on = (accounts: string[], sign: bigint) => {
      const [old, vat] = [a, b].map((x) =>
        accounts.reduce((n, k) => n + sign * u(x.byAccount[k] ?? 0), ZERO)
      );
      return { vat, more: vat - old };
    };
    const output = on(books.output, BigInt(-1));
    const input = on(books.inputs, BigInt(1));
    const of = `${ref.referenceType}/${ref.referenceName}`;
    const had = hadBy.get(of) ?? { net: ZERO, on: [] };
    const kind = imports.get(ref.referenceName);
    if (ref.referenceType === ENTRY && kind !== 'alone') {
      const since = b.history
        .map((x) => Date.parse(x.recordedAt))
        .filter((x) => x > Date.parse(at));
      const isMoved = abs(output.more) >= WHOLE || abs(input.more) >= WHOLE;
      const on = boxes.get(of) ?? [];
      if (!since.length || (!isMoved && !on.length)) return [];
      const entry = {
        on,
        isAsked: !had.on.some((x) => isSaid(x.by, since)),
        ...(kind === 'mixed' ? { isMixed: true } : {}),
      };
      const asIs = { was: a.rate, rate: b.rate, output, input, had };
      return [{ ...ref, ...asIs, left: ZERO, entry }];
    }
    const left = output.more - input.more - had.net;
    // Also one whose rate is as it was, if a later return has something for it.
    return [output.more, input.more, left].some((x) => abs(x) >= WHOLE)
      ? [{ ...ref, was: a.rate, rate: b.rate, output, input, had, left }]
      : [];
  });
}

/**
 * Entries that a later return has something for, and that were cancelled after
 * it: by the ledger's numbers, as a computer's clock can go back. What was said
 * of the entry since then, on any return, is the answer to that. One that is
 * deleted too left no numbers: it's asked about while any box still has it.
 */
async function cancelledSince(
  fyo: Fyo,
  boxes: Map<string, OnBox[]>
): Promise<RateChange[]> {
  const its = [...boxes]
    .map(([of, on]) => ({ ref: refOfHad(of), on }))
    .filter((x) => x.ref.referenceType === ENTRY);
  const rows: Record<'name' | 'referenceName' | 'reverts', unknown>[] = [];
  for (const names of inParts(its.map((x) => x.ref.referenceName)))
    rows.push(
      ...((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['name', 'referenceName', 'reverts'],
        filters: { referenceType: ENTRY, referenceName: ['in', names] },
      })) as typeof rows)
    );
  const back = new Map(
    rows.filter((r) => r.reverts).map((r) => [String(r.reverts), r.name])
  );
  return its.flatMap(({ ref, on }) => {
    const by = rows
      .filter((r) => !r.reverts && r.referenceName === ref.referenceName)
      .map((r) => Number(back.get(String(r.name)) ?? Infinity));
    // One that still stands. Without any row it was cancelled and deleted.
    if (by.includes(Infinity)) return [];
    const isGone = !by.length;
    const when = isGone ? Infinity : Math.max(...by);
    if (on.some((x) => x.by.ledgerUpTo >= when)) return [];
    const none = { vat: ZERO, more: ZERO };
    return [
      {
        ...{ ...ref, was: '', rate: '', output: none, input: none },
        ...{ had: { net: ZERO, on: [] }, left: ZERO },
        entry: {
          ...{ isAsked: true, on, cancelled: true as const },
          ...(isGone ? { isGone } : {}),
        },
      },
    ];
  });
}

/**
 * Whether a later return speaks of the last change: by the first record with
 * its amount. A corrected record keeps the moment of the one it corrects, so
 * nobody can tell whether it is an answer to a change since: then it's asked.
 */
function isSaid(by: FiledRow, since: number[]) {
  const at = momentOf(by);
  return !!at && Date.parse(at) >= Math.max(...since);
}

/** A document by its name in an answer: type/name, and a name can have a /. */
function refOfHad(of: string): DocRef {
  const at = of.indexOf('/');
  return { referenceType: of.slice(0, at), referenceName: of.slice(at + 1) };
}

const W: Record<string, Words> = {
  title: {
    en: 'VND rates changed after the return for {period} was recorded.',
    vi: 'Tỷ giá VND đã thay đổi sau khi ghi nhận tờ khai của {period}.',
    pl: 'Kursy VND zmieniono po zapisaniu deklaracji za {period}.',
  },
  output: { en: 'VAT on sales:', vi: 'Thuế GTGT đầu ra:', pl: 'VAT należny:' },
  input: {
    en: 'VAT to deduct:',
    vi: 'Thuế GTGT được khấu trừ:',
    pl: 'VAT do odliczenia:',
  },
  more: {
    en: '{document}: {old} when the return was recorded, {new} now. Its VAT in Pacioli is {vat} đồng now, {amount} more than then.',
    vi: '{document}: {old} khi ghi nhận tờ khai, nay là {new}. Thuế GTGT của chứng từ này trong Pacioli nay là {vat} đồng, tăng {amount} so với lúc đó.',
    pl: '{document}: {old} przy zapisaniu deklaracji, teraz {new}. Jego VAT w Pacioli to teraz {vat} đongów, o {amount} więcej niż wtedy.',
  },
  less: {
    en: '{document}: {old} when the return was recorded, {new} now. Its VAT in Pacioli is {vat} đồng now, {amount} less than then.',
    vi: '{document}: {old} khi ghi nhận tờ khai, nay là {new}. Thuế GTGT của chứng từ này trong Pacioli nay là {vat} đồng, giảm {amount} so với lúc đó.',
    pl: '{document}: {old} przy zapisaniu deklaracji, teraz {new}. Jego VAT w Pacioli to teraz {vat} đongów, o {amount} mniej niż wtedy.',
  },
  back: {
    en: '{document} has the same rate again as when the return for {period} was recorded. But the return for {later} has {amount} đồng in {line} because of the change. If the rate is right now, that amount was wrong. Show both returns to your accountant before you file the next one.',
    vi: 'Tỷ giá của {document} đã trở lại như khi ghi nhận tờ khai của {period}. Nhưng tờ khai của {later} có {amount} đồng ở chỉ tiêu {line} do lần thay đổi đó. Nếu tỷ giá hiện nay là đúng thì số tiền đó đã khai sai. Hãy cho kế toán xem cả hai tờ khai trước khi nộp tờ khai tiếp theo.',
    pl: '{document} ma znowu taki kurs jak przy zapisaniu deklaracji za {period}. Ale deklaracja za {later} ma z powodu tamtej zmiany {amount} đongów w polu {line}. Jeśli obecny kurs jest właściwy, ta kwota była błędna. Pokaż obie deklaracje księgowemu, zanim złożysz następną.',
  },
  // finance-architect's words: which of the two to change, nobody can tell.
  twice: {
    en: '{document} — The exchange rate adjustment of {amount} VND appears twice, in box {line} for {later} and in the return for {period} recorded afterwards. Show both returns to your accountant before making another adjustment or filing.',
    vi: '{document} — Khoản điều chỉnh {amount} đồng do thay đổi tỷ giá xuất hiện hai lần, ở chỉ tiêu {line} của kỳ {later} và trên tờ khai kỳ {period} được ghi nhận sau đó. Hãy cho kế toán xem cả hai tờ khai trước khi điều chỉnh tiếp hoặc nộp tờ khai.',
    pl: '{document} — Korekta o {amount} VND z tytułu zmiany kursu występuje dwa razy, w polu {line} za okres {later} oraz w zapisanej później deklaracji za okres {period}. Pokaż obie deklaracje księgowemu przed kolejną korektą lub złożeniem deklaracji.',
  },
  monthEnd: {
    en: 'A VND exchange rate changed after the return for {period} was recorded. Open that return and check any later adjustments before filing.',
    vi: 'Tỷ giá quy đổi sang VND đã thay đổi sau khi ghi nhận tờ khai kỳ {period}. Hãy mở tờ khai đó và kiểm tra các điều chỉnh sau đó trước khi nộp.',
    pl: 'Po zapisaniu deklaracji za okres {period} zmienił się kurs przeliczenia na VND. Przed złożeniem deklaracji otwórz tamtą deklarację i sprawdź późniejsze korekty.',
  },
  hadMore: {
    en: 'Counting what later returns have for it in [37] and [38], {left} đồng is still missing from the tax declared.',
    vi: 'Tính cả phần đã có cho chứng từ này ở chỉ tiêu [37] và [38] của các tờ khai sau, số thuế đã khai còn thiếu {left} đồng.',
    pl: 'Razem z tym, co mają za to pola [37] i [38] późniejszych deklaracji, w zadeklarowanym podatku brakuje jeszcze {left} đongów.',
  },
  hadLess: {
    en: 'Counting what later returns have for it in [37] and [38], {left} đồng too much tax has been declared.',
    vi: 'Tính cả phần đã có cho chứng từ này ở chỉ tiêu [37] và [38] của các tờ khai sau, số thuế đã khai còn thừa {left} đồng.',
    pl: 'Razem z tym, co mają za to pola [37] i [38] późniejszych deklaracji, zadeklarowany podatek jest za wysoki o {left} đongów.',
  },
  compare: {
    en: 'Compare the VAT of each document with its e-invoice, or with the customs payment slip for an import.',
    vi: 'Hãy so thuế GTGT của từng chứng từ với hóa đơn điện tử, hoặc với giấy nộp tiền thuế ở hải quan nếu là hàng nhập khẩu.',
    pl: 'Porównaj VAT każdego dokumentu z jego e-fakturą, a przy imporcie z dowodem zapłaty podatku w urzędzie celnym.',
  },
  isNew: {
    en: 'Is the new amount on it? Then the filed return was wrong. Ask your accountant soon where to correct it: on a supplementary return for {period}, or in [37] or [38] of a later one. If there is more tax to pay, interest can be due.',
    vi: 'Trên đó là số mới? Vậy tờ khai đã nộp bị sai. Hãy sớm hỏi kế toán nên sửa ở đâu: tờ khai bổ sung của {period}, hay chỉ tiêu [37] hoặc [38] của một kỳ sau. Nếu phải nộp thêm thuế, có thể phát sinh tiền chậm nộp.',
    pl: 'Jest na nim nowa kwota? Złożona deklaracja była błędna. Zapytaj wkrótce księgowego, gdzie to poprawić: w korekcie deklaracji za {period} czy w polu [37] lub [38] późniejszej. Jeśli podatku do zapłaty jest więcej, mogą być należne odsetki.',
  },
  isOld: {
    en: 'Is the old amount on it? Then the change was a mistake: before you change it back on "VND rates", check all documents that have this rate, as they change together.',
    vi: 'Trên đó là số cũ? Vậy thay đổi này là nhầm: trước khi đổi lại ở "Tỷ giá VND", hãy kiểm tra mọi chứng từ dùng tỷ giá này, vì chúng thay đổi cùng nhau.',
    pl: 'Jest na nim stara kwota? Zmiana była pomyłką: zanim cofniesz ją w "Kursy VND", sprawdź wszystkie dokumenty z tym kursem, bo zmieniają się razem.',
  },
  // finance-architect's words: Pacioli can't know what was filed of an entry.
  entryOut: {
    en: 'Pacioli doesn’t include the VAT from this journal entry in the return it prepares.',
    vi: 'Pacioli không đưa thuế GTGT của bút toán này vào tờ khai do Pacioli lập.',
    pl: 'Pacioli nie uwzględnia VAT z tego zapisu księgowego w sporządzanej deklaracji.',
  },
  entry: {
    en: 'Did the return you filed for {period} include the VAT from {entry}? Check any supplementary returns too.',
    vi: 'Tờ khai bạn đã nộp cho {period} có gồm thuế GTGT của {entry} không? Hãy kiểm tra cả các tờ khai bổ sung.',
    pl: 'Czy złożona deklaracja za {period} zawierała VAT z {entry}? Sprawdź też korekty deklaracji.',
  },
  entryYes: {
    en: 'If yes, compare the amount in đồng you declared with the correct amount. Ask your accountant whether any difference still belongs in [37] or [38] and for which period. Don’t count it twice.',
    vi: 'Nếu có, hãy so sánh số tiền đã kê khai bằng VND với số tiền đúng. Hãy hỏi kế toán xem phần chênh lệch có còn phải ghi vào chỉ tiêu [37] hoặc [38] không và cho kỳ nào. Đừng tính hai lần.',
    pl: 'Jeśli tak, porównaj zadeklarowaną kwotę w VND z prawidłową kwotą. Zapytaj księgowego, czy różnicę trzeba jeszcze ująć w polu [37] lub [38] i za który okres. Nie licz jej dwa razy.',
  },
  cancelled: {
    en: 'You recorded an adjustment for {entry} in {box} on the return for {period}. The entry was later cancelled in Pacioli. Check the filed return and any supplementary returns with your accountant before making another adjustment. Cancelling the entry doesn’t change what you filed.',
    vi: 'Bạn đã ghi nhận khoản điều chỉnh cho {entry} tại chỉ tiêu {box} trên tờ khai kỳ {period}. Sau đó, bút toán này đã bị hủy trong Pacioli. Hãy cùng kế toán kiểm tra tờ khai đã nộp và các tờ khai bổ sung trước khi điều chỉnh thêm. Việc hủy bút toán không làm thay đổi tờ khai đã nộp.',
    pl: 'W deklaracji za {period} w polu {box} odnotowano korektę dotyczącą zapisu {entry}. Później ten zapis anulowano w Pacioli. Przed kolejną korektą sprawdź z księgowym złożoną deklarację i jej ewentualne korekty. Anulowanie zapisu nie zmienia złożonej deklaracji.',
  },
  // finance-architect's words: nothing left says that it was cancelled later.
  gone: {
    en: 'You recorded an adjustment for {entry} in {box} on the return for {period}. Pacioli can no longer find the entry in the ledger. Check the filed return and any supplementary returns with your accountant before making another adjustment.',
    vi: 'Bạn đã ghi nhận khoản điều chỉnh cho {entry} tại chỉ tiêu {box} trên tờ khai kỳ {period}. Pacioli không còn tìm thấy bút toán này trong sổ kế toán. Hãy cùng kế toán kiểm tra tờ khai đã nộp và các tờ khai bổ sung trước khi điều chỉnh thêm.',
    pl: 'W deklaracji za {period} w polu {box} odnotowano korektę dotyczącą zapisu {entry}. Pacioli nie może już znaleźć tego zapisu w księgach. Przed kolejną korektą sprawdź z księgowym złożoną deklarację i jej ewentualne korekty.',
  },
  entryNo: {
    en: 'If no or unsure, don’t use the rate change as an adjustment. Ask your accountant whether the VAT itself needs declaring.',
    vi: 'Nếu không hoặc không chắc, đừng dùng thay đổi tỷ giá này làm khoản điều chỉnh. Hãy hỏi kế toán xem bản thân số thuế GTGT đó có phải khai không.',
    pl: 'Jeśli nie lub nie wiesz, nie traktuj zmiany kursu jako korekty. Zapytaj księgowego, czy sam ten VAT trzeba zadeklarować.',
  },
  neither: {
    en: 'Neither? Change nothing, and ask your accountant.',
    vi: 'Không phải số nào trong hai số? Đừng thay đổi gì và hãy hỏi kế toán.',
    pl: 'Żadna z nich? Niczego nie zmieniaj i zapytaj księgowego.',
  },
  calendar: {
    en: "A VND rate changed after the return for {period} was recorded. Look at that return before you file the next one: the amounts here don't include the change.",
    vi: 'Một tỷ giá VND đã thay đổi sau khi ghi nhận tờ khai của {period}. Hãy xem tờ khai đó trước khi nộp tờ khai tiếp theo: các số tiền ở đây chưa gồm thay đổi đó.',
    pl: 'Kurs VND zmienił się po zapisaniu deklaracji za {period}. Sprawdź tamtą deklarację, zanim złożysz następną: kwoty tutaj nie obejmują tej zmiany.',
  },
  later: {
    en: "A VND rate changed after the return for {period} was recorded. Look at that return before you file this one: the amounts here don't include the change.",
    vi: 'Một tỷ giá VND đã thay đổi sau khi ghi nhận tờ khai của {period}. Hãy xem tờ khai đó trước khi nộp tờ khai này: các số tiền ở đây chưa gồm thay đổi đó.',
    pl: 'Kurs VND zmienił się po zapisaniu deklaracji za {period}. Sprawdź tamtą deklarację, zanim złożysz tę: kwoty tutaj nie obejmują tej zmiany.',
  },
};

const SIDES = ['output', 'input'] as const;
const money = (x: Units) => formatUnits(x);
const issueOf = (say: Said[], more: Record<string, unknown>) => ({
  code: 'VND_RATE_CHANGED' as const,
  ...more,
  say,
  message: saidInEnglish(say),
});

/** What no later return has yet, as far as the owner says. */
export const isOpen = (x: RateChange) =>
  x.entry ? x.entry.isAsked : abs(x.left) >= WHOLE;

/**
 * For the list of what [37] and [38] of a later return can be for. The most of
 * it is the change itself, and what later returns have of it the other way: as
 * after a rate that went up, was put in [38], and then went down. A journal
 * entry is there for the owner to say what they declared for it, either way,
 * and with no amount.
 */
export const rateItems = (period: string, changes: RateChange[]): LateItem[] =>
  changes.flatMap((x) => {
    const net = x.output.more - x.input.more;
    const of = `${RATE_OF}${x.referenceType}/${x.referenceName}`;
    if (x.entry)
      return (['against', 'favour'] as const).map((way) => ({
        ...{ of, period, way, on: [], vat: ZERO, left: ZERO },
        asks: true as const,
      }));
    // What a later return has too much of it goes the other way.
    const isOver = net > ZERO ? x.left < ZERO : x.left > ZERO;
    const item = (more: Units, left: Units): LateItem[] => {
      const isMore = more > ZERO;
      const other = x.had.on.filter((y) => y.net < ZERO === isMore);
      const most = other.reduce((n, y) => n + abs(y.net), isMore ? net : -net);
      return abs(more) < WHOLE
        ? []
        : [
            {
              ...{ of, period, on: [], vat: most, left: abs(left) },
              way: isMore ? 'against' : 'favour',
            },
          ];
    };
    return net === ZERO
      ? item(x.left, x.left)
      : [
          ...item(net, isOver ? ZERO : x.left),
          ...(isOver ? item(x.left, x.left) : []),
        ];
  });

/** Its rate is as on the record, but a later return has something for it. */
const isAsItWas = (x: RateChange) =>
  SIDES.every((side) => abs(x[side].more) < WHOLE);
const isTwice = (x: RateChange) =>
  !x.entry && isAsItWas(x) && x.had.on.some((y) => y.twice);
const onLater = (period: string, x: RateChange) =>
  x.had.on.map(
    (y): Said => ({
      words: y.twice ? W.twice : W.back,
      names: {
        ...{ document: x.referenceName, period, later: y.period },
        line: y.net > ZERO ? '[37]' : '[38]',
      },
      amounts: { amount: money(abs(y.net)) },
      apart: true,
    })
  );

/** For an entry cancelled since: which return has something for it, and where. */
const cancelledOn = (all: RateChange[]) =>
  all.flatMap((x) =>
    (x.entry?.cancelled ? x.entry.on : []).map(
      ({ period, line }): Said => ({
        words: x.entry?.isGone ? W.gone : W.cancelled,
        names: { entry: x.referenceName, period, box: line },
        amounts: {},
        apart: true,
      })
    )
  );
const isCancelled = (x: RateChange) => !!x.entry?.cancelled;

/** At month end: which return to open, or what two returns have. */
export function ratesAtMonthEnd(period: string, all: RateChange[]) {
  const changes = all.filter(isOpen);
  if (!changes.length) return [];
  const twice = changes.filter(isTwice);
  const gone = changes.filter(isCancelled);
  const say = [
    ...(twice.length + gone.length < changes.length
      ? [
          {
            words: W.monthEnd,
            names: { period },
            amounts: {},
            apart: true as const,
          },
        ]
      : []),
    ...twice.flatMap((x) => onLater(period, x)),
    ...cancelledOn(gone),
  ];
  return [issueOf(say, { period })];
}

/** On the page of the recorded return itself: each document, by its VAT. */
export function ratesOwn(period: string, all: RateChange[]) {
  const open = all.filter(isOpen);
  if (!open.length) return [];
  const gone = open.filter(isCancelled);
  const entries = open.filter((x) => x.entry && !isCancelled(x));
  const changes = open.filter((x) => !x.entry);
  const rows = SIDES.flatMap((side) => {
    const its = changes.filter((x) => abs(x[side].more) >= WHOLE);
    return its.flatMap((x, i): Said[] => [
      {
        words: i
          ? wordsOf(x[side].more)
          : joined(W[side], wordsOf(x[side].more)),
        names: { document: x.referenceName },
        rates: { old: x.was, new: x.rate },
        amounts: { vat: money(x[side].vat), amount: money(abs(x[side].more)) },
        apart: true,
      },
      ...(x.had.net === ZERO
        ? []
        : [
            {
              words: x.left > ZERO ? W.hadMore : W.hadLess,
              amounts: { left: money(abs(x.left)) },
            },
          ]),
    ]);
  });
  const back = changes.filter(isAsItWas).flatMap((x) => onLater(period, x));
  const plain = (words: Words, apart?: true): Said => ({
    words,
    names: { period },
    amounts: {},
    ...(apart ? { apart } : {}),
  });
  const say = [
    ...(gone.length < open.length ? [plain(W.title, true)] : []),
    ...rows,
    ...back,
    ...(rows.length
      ? [
          plain(W.compare, true),
          plain(W.isNew, true),
          plain(W.isOld, true),
          plain(W.neither, true),
        ]
      : []),
    ...entries.map((x) => entryAsked(period, x)),
    ...(entries.length
      ? [plain(W.entryYes, true), plain(W.entryNo, true)]
      : []),
    ...cancelledOn(gone),
  ];
  const changed = changes.map((x) => ({
    ...{ referenceType: x.referenceType, referenceName: x.referenceName },
    ...{ was: x.was, rate: x.rate },
    vatOnSales: money(x.output.more),
    vatToDeduct: money(x.input.more),
    ...(x.had.net === ZERO
      ? {}
      : {
          onReturns: [...new Set(x.had.on.map((y) => y.period))],
          left: money(x.left),
        }),
  }));
  const asked = entries.map((x) => ({
    ...{ referenceType: x.referenceType, referenceName: x.referenceName },
    ...{ was: x.was, rate: x.rate },
  }));
  const cancelled = gone.map((x) => ({
    ...{ referenceType: x.referenceType, referenceName: x.referenceName },
    on: x.entry?.on.map(({ period, line }) => ({ period, line })),
    ...(x.entry?.isGone ? { notInLedger: true } : {}),
  }));
  return [
    issueOf(say, {
      ...{ period, changed },
      ...(asked.length ? { entries: asked } : {}),
      ...(cancelled.length ? { cancelled } : {}),
    }),
  ];
}
const entryAsked = (period: string, x: RateChange): Said => ({
  // Of a mixed one, the VAT on the import can be on a return in [24a].
  words: x.entry?.isMixed ? W.entry : joined(W.entryOut, W.entry),
  names: { period, entry: x.referenceName },
  amounts: {},
  apart: true,
});

/** An entry that is asked about, or that the owner answered for. */
export interface EntryQuestion {
  of: string;
  name: string;
  period: string;
  cancelled: boolean;
  /** `never` can't be said of one that a record names, for instance. */
  canNever: boolean;
  /** The returns that have something for it. */
  on: { period: string; line: string; amount: string }[];
  say: Said[];
  answer?: { say: string; by: string; at: string | null; reason: string };
}
/** With what the server stores, and a mark of all that the page shows. */
export interface EntryState extends EntryQuestion {
  rate: number;
  shown: string;
}
export function entryStates(
  one: FiledReturn,
  /** All that are recorded, this one too. */
  records: FiledReturn[],
  changes: RateChange[]
): EntryState[] {
  return changes.flatMap((x) => {
    const { entry } = x;
    if (!entry || !(entry.isAsked || entry.review)) return [];
    const of = `${ENTRY_OF}${x.referenceName}`;
    const { period } = one;
    const cancelled = !!entry.cancelled;
    const held = entry.review;
    const its = {
      ...{ of, name: x.referenceName, period, cancelled },
      canNever: !cancelled && !entry.isMixed && !isNamed(records, of),
      on: entry.on.map((y) => ({
        ...{ period: y.period, line: y.line, amount: money(y.vat) },
      })),
      say: cancelled ? cancelledOn([x]) : held ? [] : [entryAsked(period, x)],
      ...(held?.part
        ? {
            answer: {
              ...{ say: held.part.say, by: held.by },
              ...{ at: held.at, reason: held.reason },
            },
          }
        : {}),
    };
    const rate = entry.number ?? 0;
    const last = one.reviews?.get(of)?.actionId;
    const all = [its, rate, x.was, x.rate, last, asFiled(one)];
    const shown = createHash('sha256').update(JSON.stringify(all));
    return [{ ...its, rate, shown: shown.digest('hex') }];
  });
}
const wordsOf = (more: Units) => (more > ZERO ? W.more : W.less);
const joined = (a: Words, b: Words): Words => ({
  en: `${a.en} ${b.en}`,
  vi: `${a.vi} ${b.vi}`,
  pl: `${a.pl} ${b.pl}`,
});

/** On a return that isn't recorded yet: which earlier ones to look at. */
export function ratesBefore(its: { period: string; all: RateChange[] }[]) {
  const open = its
    .map((x) => ({ period: x.period, all: x.all.filter(isOpen) }))
    .filter((x) => x.all.length);
  if (!open.length) return [];
  const say = open.flatMap(({ period, all }) => [
    ...(all.every(isCancelled) ? [] : [lookAt(W.later, period)]),
    ...cancelledOn(all),
  ]);
  return [issueOf(say, { periods: open.map((x) => x.period) })];
}
const lookAt = (words: Words, period: string): Said => ({
  ...{ words, names: { period }, amounts: {} },
  apart: true,
});

/** In the calendar, by what the page of the recorded return says. */
export function ratesInCalendar(period: string, own: { say?: Said[] }) {
  const all = own.say ?? [];
  const gone = all.filter((x) => [W.cancelled, W.gone].includes(x.words));
  const isRateToo = !all.length || gone.length < all.length;
  const say = [...(isRateToo ? [lookAt(W.calendar, period)] : []), ...gone];
  return [issueOf(say, { periods: [period] })];
}
