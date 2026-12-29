/**
 * What the VAT return says of declared imports (issue 403): what isn't on it,
 * and why. Each amount is in one place: a slip is on a return, or named here.
 * No figure goes by these words.
 */
import { formatUnits, Units, ZERO } from '../decimal';
import { vatPeriod } from '../tools/taxPeriod';
import type { Customs, PlacedSlip } from './customs';
import { highSaid } from './filedHigh';
import type { Higher } from './filedLater';
import { Said, saidInEnglish } from './importVatReturn';

type Words = Said['words'];
const W: Record<
  | 'entry'
  | 'slip'
  | 'due'
  | 'left'
  | 'leftHigh'
  | 'partHigh'
  | 'part'
  | 'asks'
  | 'asks22'
  | 'unsaid'
  | 'bill'
  | 'unapproved'
  | 'unchecked'
  | 'full',
  Words
> = {
  full: {
    en: 'All {vat} of VAT paid at customs counts as deductible here. Is a part not deductible, such as for a passenger car over 1.6 billion đồng, or goods for sales without VAT? Then have your accountant take it off [25] before you file.',
    vi: 'Toàn bộ {vat} thuế GTGT đã nộp ở khâu nhập khẩu đang được tính là được khấu trừ. Có phần nào không được khấu trừ không, ví dụ ô tô chở người trên 1,6 tỷ đồng hoặc hàng dùng cho hoạt động không chịu thuế GTGT? Nếu có, hãy nhờ kế toán trừ phần đó khỏi chỉ tiêu [25] trước khi nộp tờ khai.',
    pl: 'Cały VAT zapłacony przy imporcie, {vat}, liczy się tu jako podlegający odliczeniu. Czy jakaś część nie podlega, np. od samochodu osobowego powyżej 1,6 mld đồngów albo towarów do sprzedaży zwolnionej? Wtedy przed złożeniem niech księgowy odejmie ją od pola [25].',
  },
  unchecked: {
    en: 'Compare the customs papers of {numbers} with what you have from customs before you file. They were approved with an approver key that was replaced since, so Pacioli can’t check that approval any more.',
    vi: 'Trước khi nộp tờ khai, hãy đối chiếu hồ sơ của tờ khai hải quan {numbers} với chứng từ bạn có từ hải quan. Hồ sơ này được duyệt bằng khóa duyệt đã được thay từ đó, nên Pacioli không còn kiểm tra được lần duyệt đó.',
    pl: 'Przed złożeniem deklaracji porównaj dokumenty celne zgłoszeń {numbers} z tym, co masz z urzędu celnego. Zatwierdzono je kluczem, który od tego czasu wymieniono, więc Pacioli nie może już sprawdzić tego zatwierdzenia.',
  },
  unapproved: {
    en: 'Customs papers that no person approved as they are now aren’t counted: declaration {numbers}. They were changed or entered outside Pacioli’s approvals. Ask your agent to cancel them and enter them again for you to approve.',
    vi: 'Chứng từ hải quan chưa được người nào duyệt theo đúng nội dung hiện tại nên không được tính: tờ khai {numbers}. Các chứng từ này đã bị sửa hoặc được nhập mà không qua bước duyệt của Pacioli. Hãy yêu cầu agent hủy và nhập lại để bạn duyệt.',
    pl: 'Dokumenty celne, których nikt nie zatwierdził w obecnej postaci, nie są liczone: zgłoszenie {numbers}. Zmieniono je albo wpisano z pominięciem zatwierdzania w Pacioli. Poproś agenta, aby je anulował i wpisał ponownie do zatwierdzenia.',
  },
  entry: {
    en: 'Customs declaration {numbers}: no entry has all of its VAT on 1331 yet, {vat}. So it is on no return. Your agent can draft the entry, or correct the one there is, for you to approve.',
    vi: 'Tờ khai hải quan {numbers}: chưa có bút toán nào ghi đủ thuế GTGT {vat} vào 1331, nên số này chưa có trên tờ khai thuế nào. Agent có thể soạn bút toán, hoặc sửa bút toán đã có, để bạn duyệt.',
    pl: 'Zgłoszenie celne {numbers}: żaden zapis nie ma jeszcze całego jego VAT na 1331, {vat}. Nie ma go więc w żadnej deklaracji. Agent może przygotować zapis albo poprawić istniejący, a Ty go zatwierdzisz.',
  },
  slip: {
    en: 'Customs declaration {numbers}: {vat} of VAT isn’t paid yet: it has no payment slip, or the entry that paid it was cancelled. It can be deducted only once it is paid, so it is on no return yet.',
    vi: 'Tờ khai hải quan {numbers}: {vat} thuế GTGT chưa được nộp: chưa có chứng từ nộp thuế, hoặc bút toán nộp thuế đã bị hủy. Chỉ được khấu trừ sau khi đã nộp, nên số này chưa có trên tờ khai thuế nào.',
    pl: 'Zgłoszenie celne {numbers}: {vat} VAT nie jest jeszcze zapłacone: brak dowodu zapłaty albo zapis zapłaty anulowano. Można go odliczyć dopiero po zapłacie, więc nie ma go jeszcze w żadnej deklaracji.',
  },
  due: {
    en: 'The return for {period} was due, and Pacioli doesn’t know what you filed. Until you record it, {vat} of VAT paid at customs for that period is on no return here. Open the return for {period} and record it as filed.',
    vi: 'Tờ khai kỳ {period} đã đến hạn nộp, nhưng Pacioli chưa biết bạn đã nộp số liệu nào. Khi bạn chưa ghi nhận, {vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ đó chưa được tính vào tờ khai nào trong Pacioli. Hãy mở tờ khai kỳ {period} và ghi nhận tờ khai đã nộp.',
    pl: 'Termin deklaracji za {period} minął, a Pacioli nie wie, co złożono. Dopóki tego nie zapiszesz, {vat} VAT zapłaconego przy imporcie w tym okresie nie ma tu w żadnej deklaracji. Otwórz deklarację za {period} i zapisz, co złożono.',
  },
  left: {
    en: '{vat} of VAT paid at customs for {period} isn’t on the return filed for that period. Look at the returns you filed before you file it. Ask your accountant about [38] of the return being made. Declarations: {numbers}.',
    vi: '{vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period} không có trên tờ khai đã nộp của kỳ đó. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập. Tờ khai hải quan: {numbers}.',
    pl: '{vat} VAT zapłaconego przy imporcie za {period} nie ma w deklaracji złożonej za ten okres. Zanim to wykażesz, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji. Zgłoszenia celne: {numbers}.',
  },
  leftHigh: {
    en: '{vat} of VAT paid at customs for {period} isn’t on the return filed for that period. Declarations: {numbers}.',
    vi: '{vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period} không có trên tờ khai đã nộp của kỳ đó. Tờ khai hải quan: {numbers}.',
    pl: '{vat} VAT zapłaconego przy imporcie za {period} nie ma w deklaracji złożonej za ten okres. Zgłoszenia celne: {numbers}.',
  },
  partHigh: {
    en: 'Of {vat} of VAT paid at customs for {period}, the return filed for {later} has {part}. That leaves {rest}. Declarations: {numbers}.',
    vi: 'Trong {vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period}, tờ khai đã nộp kỳ {later} có {part}. Còn lại {rest}. Tờ khai hải quan: {numbers}.',
    pl: 'Z {vat} VAT zapłaconego przy imporcie za {period} deklaracja złożona za {later} ma {part}. Pozostaje {rest}. Zgłoszenia celne: {numbers}.',
  },
  part: {
    en: 'Of {vat} of VAT paid at customs for {period}, the return filed for {later} has {part}. Look at the returns you filed before you file the other {rest}. Ask your accountant about [38] of the return being made. Declarations: {numbers}.',
    vi: 'Trong {vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period}, tờ khai đã nộp kỳ {later} có {part}. Hãy xem lại các tờ khai đã nộp trước khi khai phần còn lại {rest}. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập. Tờ khai hải quan: {numbers}.',
    pl: 'Z {vat} VAT zapłaconego przy imporcie za {period} deklaracja złożona za {later} ma {part}. Zanim wykażesz pozostałe {rest}, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji. Zgłoszenia celne: {numbers}.',
  },
  asks: {
    en: 'Pacioli can’t tell whether a filed return already has {vat} of VAT paid at customs for {period}: [24a] of the filed returns doesn’t match the payment slips. It is on no return here until you say which slips the return for {period} had. Declarations: {numbers}.',
    vi: 'Pacioli không biết tờ khai đã nộp nào đã có {vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period} hay chưa: chỉ tiêu [24a] của các tờ khai đã nộp không khớp với chứng từ nộp thuế. Số này chưa được tính vào tờ khai nào trong Pacioli cho đến khi bạn cho biết tờ khai kỳ {period} đã có những chứng từ nào. Tờ khai hải quan: {numbers}.',
    pl: 'Pacioli nie wie, czy {vat} VAT zapłaconego przy imporcie za {period} jest już w złożonej deklaracji: pole [24a] złożonych deklaracji nie zgadza się z dowodami zapłaty. Nie ma go tu w żadnej deklaracji, dopóki nie powiesz, które dowody obejmowała deklaracja za {period}. Zgłoszenia celne: {numbers}.',
  },
  asks22: {
    en: 'Pacioli can’t tell whether the return filed for {later} has {vat} of VAT paid at customs for {period} in its [22]: the figures filed differ from Pacioli’s own of that day by another amount. It is on no return here until that is clear. Open the return for {period} and record it as filed, with its [24a], also when it is 0. Check the record of the return for {later}, too. Declarations: {numbers}.',
    vi: 'Pacioli không biết chỉ tiêu [22] của tờ khai đã nộp kỳ {later} có {vat} thuế GTGT đã nộp ở khâu nhập khẩu của kỳ {period} hay không: số liệu đã nộp chênh với tờ khai của Pacioli khi đó một số tiền khác. Số này chưa được tính vào tờ khai nào trong Pacioli cho đến khi rõ. Hãy mở tờ khai kỳ {period} và ghi nhận tờ khai đã nộp, kèm chỉ tiêu [24a], kể cả khi bằng 0. Hãy kiểm tra cả ghi nhận của tờ khai kỳ {later}. Tờ khai hải quan: {numbers}.',
    pl: 'Pacioli nie wie, czy {vat} VAT zapłaconego przy imporcie za {period} jest w polu [22] deklaracji złożonej za {later}: złożone kwoty różnią się od ówczesnej deklaracji z Pacioli o inną kwotę. Do wyjaśnienia nie ma go tu w żadnej deklaracji. Otwórz deklarację za {period} i zapisz, co złożono, razem z polem [24a], także gdy wynosi 0. Sprawdź też zapis deklaracji za {later}. Zgłoszenia celne: {numbers}.',
  },
  unsaid: {
    en: 'Pacioli can’t tell whether the return filed for {period} has {vat} of VAT paid at customs: [24a] wasn’t recorded. It is on no return here until then. Correct the record of that return and give [24a] as filed, also when it is 0. Declarations: {numbers}.',
    vi: 'Pacioli không biết tờ khai đã nộp kỳ {period} có {vat} thuế GTGT đã nộp ở khâu nhập khẩu hay không: chỉ tiêu [24a] chưa được ghi nhận. Số này chưa được tính vào tờ khai nào trong Pacioli cho đến khi có số đó. Hãy sửa ghi nhận của tờ khai đó và nhập [24a] đúng như đã nộp, kể cả khi bằng 0. Tờ khai hải quan: {numbers}.',
    pl: 'Pacioli nie wie, czy deklaracja złożona za {period} ma {vat} VAT zapłaconego przy imporcie: nie zapisano pola [24a]. Do tego czasu nie ma go tu w żadnej deklaracji. Popraw zapis tej deklaracji i podaj [24a] tak, jak złożono, także gdy wynosi 0. Zgłoszenia celne: {numbers}.',
  },
  bill: {
    en: 'Customs declaration {numbers} names bill {bill}, which was cancelled. If it was entered again, its goods count twice in [23]: enter the declaration again with the new bill.',
    vi: 'Tờ khai hải quan {numbers} ghi hóa đơn {bill}, nhưng hóa đơn này đã bị hủy. Nếu đã nhập lại hóa đơn, hàng hóa bị tính hai lần ở chỉ tiêu [23]: hãy nhập lại tờ khai với hóa đơn mới.',
    pl: 'Zgłoszenie celne {numbers} wskazuje fakturę {bill}, którą anulowano. Jeśli wprowadzono ją ponownie, jej towary liczą się w [23] dwa razy: wprowadź zgłoszenie ponownie, z nową fakturą.',
  },
};

export type CustomsIssueCode =
  | 'IMPORT_WAITS_FOR_ENTRY'
  | 'IMPORT_WAITS_FOR_SLIP'
  | 'IMPORT_RETURN_NOT_RECORDED'
  | 'IMPORT_VAT_LEFT_OUT'
  | 'IMPORT_VAT_WHICH_RETURN'
  | 'IMPORT_VAT_NOT_SAID'
  | 'IMPORT_BILL_CANCELLED'
  | 'IMPORT_NOT_APPROVED'
  | 'IMPORT_NOT_CHECKED'
  | 'IMPORT_DEDUCTED_IN_FULL';

export interface CustomsIssue {
  code: CustomsIssueCode;
  message: string;
  say: Said[];
  /** What is on no return; not given where nothing is missing. */
  amount?: string;
  /** As much of it as a filed return can have already (filedHigh.ts). */
  amountHigh?: string;
  /** The declarations' numbers. */
  declarations: string[];
  /** Whose return it is about. */
  period?: string;
}

/** Up to a day: the last one of a return's period, or of the period closed. */
export function customsIssues(
  customs: Customs,
  /** `from`: for the return of these days, not for all up to its last one. */
  p: { from?: string; to: string; recorded: boolean; higher?: Higher }
): CustomsIssue[] {
  const issues: CustomsIssue[] = [];
  const sum = (of: Units[]) => of.reduce((a, b) => a + b, ZERO);
  const put = (
    code: CustomsIssueCode,
    words: Words,
    vat: Units,
    numbers: string[],
    of: {
      period?: string;
      amounts?: Record<string, string>;
      names?: Record<string, string>;
      then?: Said[];
      high?: Units;
      on?: Units;
    } = {}
  ) => {
    if (vat === ZERO) return;
    const all = [...new Set(numbers)];
    const period: Record<string, string> = of.period
      ? { period: of.period }
      : {};
    const say: Said[] = [
      {
        words,
        amounts: { vat: formatUnits(vat), ...of.amounts },
        names: { numbers: all.join(', '), ...period, ...of.names },
        ...(of.on === undefined
          ? {}
          : { on: { line: '38', ...period, amount: formatUnits(of.on) } }),
      },
      ...(of.then ?? []),
    ];
    issues.push({
      code,
      message: saidInEnglish(say),
      amount: formatUnits(vat),
      ...(of.high ? { amountHigh: formatUnits(of.high) } : {}),
      declarations: all,
      ...period,
      say,
    });
  };
  if (customs.unapproved.length) {
    const say: Said[] = [
      {
        words: W.unapproved,
        amounts: {},
        names: { numbers: customs.unapproved.join(', ') },
      },
    ];
    issues.push({
      code: 'IMPORT_NOT_APPROVED',
      message: saidInEnglish(say),
      declarations: customs.unapproved,
      say,
    });
  }
  // Only what this return has, and only before it is filed.
  if (p.from !== undefined && !p.recorded) {
    const { vat, slips, free } = customs.on(p.from, p.to);
    if (vat > ZERO) {
      const say: Said[] = [
        { words: W.full, amounts: { vat: formatUnits(vat) }, names: {} },
      ];
      issues.push({
        code: 'IMPORT_DEDUCTED_IN_FULL',
        message: saidInEnglish(say),
        declarations: [
          ...new Set(slips.map(({ declaration }) => declaration.number)),
        ],
        say,
      });
    }
    const here = new Set(
      [...slips, ...free].map(({ declaration }) => declaration.number)
    );
    const numbers = customs.unchecked.filter((no) => here.has(no));
    if (numbers.length) {
      const say: Said[] = [
        {
          words: W.unchecked,
          amounts: {},
          names: { numbers: numbers.join(', ') },
        },
      ];
      issues.push({
        code: 'IMPORT_NOT_CHECKED',
        message: saidInEnglish(say),
        declarations: numbers,
        say,
      });
    }
  }
  const upTo = <T extends { date: string }>(d: T) => d.date <= p.to;
  const entry = customs.waitForEntry.filter(upTo);
  put(
    'IMPORT_WAITS_FOR_ENTRY',
    W.entry,
    sum(entry.map((d) => d.vat)),
    entry.map((d) => d.number)
  );
  // Paid after the period is said on the return that has it.
  const slip = customs.waitForSlip.filter((x) => upTo(x.declaration));
  put(
    'IMPORT_WAITS_FOR_SLIP',
    W.slip,
    sum(slip.map((x) => x.unpaid)),
    slip.map((x) => x.declaration.number)
  );
  const open = customs.slips.filter(
    (s) => s.day <= p.to && !('on' in s.place) && s.rest > ZERO
  );
  const say = (
    code: CustomsIssueCode,
    words: Words,
    which: (s: PlacedSlip) => boolean,
    /** Of one group: what its sentence has beside the VAT. */
    more: (slips: PlacedSlip[]) => Parameters<typeof put>[4] = () => ({}),
    ifHigh?: Words
  ) => {
    const periods = new Map<string, PlacedSlip[]>();
    for (const s of open.filter(which))
      periods.set(s.period, [...(periods.get(s.period) ?? []), s]);
    for (const [period, slips] of periods) {
      const rest = sum(slips.map((s) => s.rest));
      // A filed [38] can have it already, for something Pacioli didn't know.
      const { fromDate: from, toDate: to } = vatPeriod(period);
      const high = ifHigh && p.higher?.('favour', { from, to }, rest);
      put(
        code,
        high ? ifHigh : words,
        rest,
        slips.map((s) => s.declaration.number),
        {
          period,
          ...more(slips),
          ...(high
            ? { then: highSaid(high, 'then38'), high: high.fits }
            : ifHigh
            ? { on: rest }
            : {}),
        }
      );
    }
  };
  const none = (why: 'due' | 'left') => (s: PlacedSlip) =>
    'none' in s.place && s.place.none === why;
  say('IMPORT_RETURN_NOT_RECORDED', W.due, none('due'));
  // A return that is filed names nothing that belongs on the next one.
  if (!p.recorded) {
    const isLeft = none('left');
    const has = (s: PlacedSlip) => s.rest < s.vat;
    say(
      'IMPORT_VAT_LEFT_OUT',
      W.left,
      (s) => isLeft(s) && !has(s),
      undefined,
      W.leftHigh
    );
    say(
      'IMPORT_VAT_LEFT_OUT',
      W.part,
      (s) => isLeft(s) && has(s),
      (slips) => {
        const all = sum(slips.map((s) => s.vat));
        const rest = sum(slips.map((s) => s.rest));
        const later = slips.flatMap((s) => s.had.map((h) => h.in));
        return {
          amounts: {
            vat: formatUnits(all),
            part: formatUnits(all - rest),
            rest: formatUnits(rest),
          },
          names: { later: [...new Set(later)].sort().join(', ') },
        };
      },
      W.partHigh
    );
  }
  say(
    'IMPORT_VAT_WHICH_RETURN',
    W.asks,
    (s) => 'asks' in s.place && !s.place.in22
  );
  say(
    'IMPORT_VAT_WHICH_RETURN',
    W.asks22,
    (s) => 'asks' in s.place && !!s.place.in22,
    (slips) => {
      const later = slips.flatMap((s) =>
        'asks' in s.place ? s.place.asks : []
      );
      return { names: { later: [...new Set(later)].join(', ') } };
    }
  );
  say('IMPORT_VAT_NOT_SAID', W.unsaid, (s) => 'unsaid' in s.place);
  if (!p.recorded)
    for (const d of customs.declarations.filter(upTo)) {
      const bills = d.goods.flatMap((g) =>
        g.billGone && g.bill ? g.bill : []
      );
      if (!bills.length) continue;
      const say: Said[] = [
        {
          words: W.bill,
          amounts: {},
          names: { numbers: d.number, bill: [...new Set(bills)].join(', ') },
        },
      ];
      issues.push({
        code: 'IMPORT_BILL_CANCELLED',
        message: saidInEnglish(say),
        declarations: [d.number],
        say,
      });
    }
  return issues;
}
