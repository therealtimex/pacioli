/**
 * Task lr1: the vi and pl words of every remark Pacioli writes on a draft
 * (plan team/task/lr1/plan.md §6). The en words stay at each site,
 * unchanged. Every argument comes already formatted for the language
 * (utils/remarks.ts); names (parties, accounts, funds, invoices) are as
 * stored.
 */
import type { LocalRemarkLanguage } from './remarks';

type Words<T> = Record<LocalRemarkLanguage, T>;

/** ": {text}" when there is a text, else nothing. */
const tail = (text?: string | null) => (text ? `: ${text}` : '');

export const REMARK_WORDS = {
  /** A1 draft_card_payout. */
  cardPayout: {
    vi: (clearing: string) => `Tiền thẻ chuyển về từ ${clearing}`,
    pl: (clearing: string) => `Wypłata środków z kart z konta ${clearing}`,
  } as Words<(clearing: string) => string>,

  /** A2 an employee's advance. */
  advance: {
    vi: (employee: string, remark?: string | null) =>
      `Tạm ứng cho ${employee}${tail(remark)}`,
    pl: (employee: string, remark?: string | null) =>
      `Zaliczka dla ${employee}${tail(remark)}`,
  } as Words<(employee: string, remark?: string | null) => string>,

  /** A3/A4 an expense claim's head, before ": ". */
  claimHead: {
    vi: (volunteer: boolean, reference: string, employee: string) =>
      `${
        volunteer
          ? 'Đề nghị thanh toán chi phí của tình nguyện viên'
          : 'Đề nghị thanh toán chi phí'
      } ${reference} (${employee})`,
    pl: (volunteer: boolean, reference: string, employee: string) =>
      `${
        volunteer
          ? 'Rozliczenie wydatków wolontariusza'
          : 'Rozliczenie wydatków'
      } ${reference} (${employee})`,
  } as Words<
    (volunteer: boolean, reference: string, employee: string) => string
  >,

  /** A3 a receipt line with no receipt. */
  noReceipt: {
    vi: (why: string) => ` (không có hóa đơn, chứng từ: ${why})`,
    pl: (why: string) => ` (bez paragonu: ${why})`,
  } as Words<(why: string) => string>,

  /** A3 the cash collected, the advance and what is left to pay. */
  claimCollected: {
    vi: (collected: string, fromAdvance: string | null, toPay: string) =>
      `; trừ tiền đã thu: ${collected}${
        fromAdvance ? `; trừ vào tạm ứng ${fromAdvance}` : ''
      }; còn phải trả ${toPay}`,
    pl: (collected: string, fromAdvance: string | null, toPay: string) =>
      `; pomniejszone o pobraną gotówkę: ${collected}${
        fromAdvance ? `; z zaliczki ${fromAdvance}` : ''
      }; do zapłaty ${toPay}`,
  } as Words<
    (collected: string, fromAdvance: string | null, toPay: string) => string
  >,

  /** A4 a claim settling VAT invoices, after the head's ": ". */
  claimSettlesVat: {
    vi: (names: string) => `thanh toán các hóa đơn GTGT ${names}`,
    pl: (names: string) => `rozlicza faktury VAT ${names}`,
  } as Words<(names: string) => string>,

  /** A5 an advance returned. */
  advanceReturned: {
    vi: (
      employee: string,
      how: 'cash' | 'bank' | 'salary',
      remark?: string | null
    ) =>
      `${employee} hoàn trả tạm ứng (${
        { cash: 'tiền mặt', bank: 'chuyển khoản', salary: 'trừ vào lương' }[how]
      })${tail(remark)}`,
    pl: (
      employee: string,
      how: 'cash' | 'bank' | 'salary',
      remark?: string | null
    ) =>
      `Zwrot zaliczki przez ${employee} (${
        { cash: 'gotówką', bank: 'przelewem', salary: 'z wynagrodzenia' }[how]
      })${tail(remark)}`,
  } as Words<
    (
      employee: string,
      how: 'cash' | 'bank' | 'salary',
      remark?: string | null
    ) => string
  >,

  /** A6 a reimbursement. */
  reimbursement: {
    vi: (employee: string, remark?: string | null) =>
      `Hoàn trả chi phí cho ${employee}${tail(remark)}`,
    pl: (employee: string, remark?: string | null) =>
      `Zwrot wydatków dla ${employee}${tail(remark)}`,
  } as Words<(employee: string, remark?: string | null) => string>,

  /** A7 the fair value adjustment. */
  fairValue: {
    vi: (date: string, amount: string) =>
      `Điều chỉnh giá trị hợp lý đến ngày ${date}: các khoản đầu tư được đưa về giá trị đã ghi nhận, ${amount}.`,
    pl: (date: string, amount: string) =>
      `Korekta do wartości godziwej na dzień ${date}: inwestycje doprowadzone do zarejestrowanej wartości, ${amount}.`,
  } as Words<(date: string, amount: string) => string>,

  /** A8 a transfer between funds (the funds' names as stored). */
  fundTransfer: {
    vi: (from: string, to: string, why: string) =>
      `Chuyển từ ${from} sang ${to}${tail(why)}`,
    pl: (from: string, to: string, why: string) =>
      `Przeniesienie z ${from} do ${to}${tail(why)}`,
  } as Words<(from: string, to: string, why: string) => string>,

  /** A9 a grant's entries. */
  grant: {
    vi: (
      grant: string,
      grantee: string,
      what: 'commitment' | 'payment' | 'reduction'
    ) =>
      `Khoản tài trợ ${grant} cho ${grantee}: ${
        {
          commitment: 'cam kết của hội đồng quản trị',
          payment: 'thanh toán',
          reduction: 'giảm',
        }[what]
      }`,
    pl: (
      grant: string,
      grantee: string,
      what: 'commitment' | 'payment' | 'reduction'
    ) =>
      `Grant ${grant} dla ${grantee}: ${
        {
          commitment: 'zobowiązanie zarządu',
          payment: 'płatność',
          reduction: 'zmniejszenie',
        }[what]
      }`,
  } as Words<
    (
      grant: string,
      grantee: string,
      what: 'commitment' | 'payment' | 'reduction'
    ) => string
  >,

  /** A10 the income distribution's entry. */
  incomeDistribution: {
    vi: (year: string, total: string) =>
      `Phân phối thu nhập sau thuế năm ${year}: ${total} (bản xem trước). Các quỹ và phần của thành viên cộng lại bằng ${total}, thu nhập sau thuế của năm.`,
    pl: (year: string, total: string) =>
      `Podział dochodu po opodatkowaniu za rok ${year}: ${total} (podgląd). Fundusze i udziały członków sumują się do ${total}, dochodu roku po opodatkowaniu.`,
  } as Words<(year: string, total: string) => string>,

  /** A11 a member's capital: the summary line. */
  memberCapitalSummary: {
    vi: (
      kind: 'contributed' | 'returned' | 'transferred',
      party: string,
      toParty?: string
    ) =>
      kind === 'contributed'
        ? `Thành viên ${party} góp vốn`
        : kind === 'returned'
        ? `Hoàn trả vốn góp cho ${party}`
        : `Chuyển vốn góp từ ${party} sang ${toParty ?? ''}`,
    pl: (
      kind: 'contributed' | 'returned' | 'transferred',
      party: string,
      toParty?: string
    ) =>
      kind === 'contributed'
        ? `Wkład kapitałowy od ${party}`
        : kind === 'returned'
        ? `Zwrot kapitału dla ${party}`
        : `Przeniesienie kapitału z ${party} do ${toParty ?? ''}`,
  } as Words<
    (
      kind: 'contributed' | 'returned' | 'transferred',
      party: string,
      toParty?: string
    ) => string
  >,

  /** A11 a return: Art. 90, and what the member still owes. */
  memberCapitalArt90: {
    vi: (owed: { date: string; amount: string } | null) =>
      `Chỉ duyệt khi thành viên đã hoàn thành nghĩa vụ tài chính với hợp tác xã (Luật Hợp tác xã 2023, Điều 90).${
        owed
          ? ` Đến ngày ${owed.date}, thành viên vẫn còn nợ hợp tác xã ${owed.amount} trên các hóa đơn chưa thanh toán và các khoản chưa tất toán khác.`
          : ''
      }`,
    pl: (owed: { date: string; amount: string } | null) =>
      `Zatwierdź dopiero, gdy członek wypełni zobowiązania finansowe wobec spółdzielni (wietnamska ustawa o spółdzielniach z 2023 r., art. 90).${
        owed
          ? ` Na dzień ${owed.date} nadal jest jej winien ${owed.amount} z niezapłaconych faktur i innych otwartych pozycji.`
          : ''
      }`,
  } as Words<(owed: { date: string; amount: string } | null) => string>,

  /** A11 a transfer. */
  memberCapitalTransfer: {
    vi: 'Chỉ duyệt nếu điều lệ cho phép thành viên chuyển nhượng vốn góp cho nhau.',
    pl: 'Zatwierdź tylko, jeśli statut pozwala członkom przenosić kapitał między sobą.',
  } as Words<string>,

  /** A11 one member above Art. 74's cap. */
  memberCap: {
    vi: (party: string, pct: string, limit: number, union: boolean) =>
      `${party} sẽ nắm ${pct} vốn đã góp, vượt mức ${limit}% mà một thành viên được nắm trong ${
        union ? 'liên hiệp hợp tác xã' : 'hợp tác xã'
      } (Luật Hợp tác xã 2023, Điều 74).`,
    pl: (party: string, pct: string, limit: number, union: boolean) =>
      `${party} miałby ${pct} wniesionego kapitału, ponad ${limit}%, które może mieć jeden członek ${
        union ? 'związku spółdzielni' : 'spółdzielni'
      } (ustawa o spółdzielniach z 2023 r., art. 74).`,
  } as Words<
    (party: string, pct: string, limit: number, union: boolean) => string
  >,

  /** A11 associate members above Art. 74's cap together. */
  associatesCap: {
    vi: (pct: string, limit: number) =>
      `Các thành viên liên kết góp vốn sẽ cùng nắm ${pct}, vượt mức ${limit}% mà họ được cùng nắm (Điều 74).`,
    pl: (pct: string, limit: number) =>
      `Członkowie stowarzyszeni z kapitałem mieliby razem ${pct}, ponad ${limit}%, które mogą mieć łącznie (art. 74).`,
  } as Words<(pct: string, limit: number) => string>,

  /** A11 the ending when a cap is above. */
  capEnding: {
    vi: 'Vốn điều lệ còn tính cả vốn đã cam kết góp nhưng chưa góp, mà Pacioli không biết: hãy đối chiếu tỷ lệ với số đó trước khi duyệt.',
    pl: 'Kapitał statutowy obejmuje też kapitał zadeklarowany, a jeszcze niewniesiony, którego Pacioli nie zna: przed zatwierdzeniem sprawdź udział także względem niego.',
  } as Words<string>,

  /** A12 the micro opening, when the agent gives no remark. */
  microOpening: {
    vi: 'Số dư đầu kỳ từ sổ theo Thông tư 132 (Thông tư 58, Điều 11 khoản 1). Bản xem trước: hãy hỏi kế toán của bạn nên ghi các số dư này vào tài khoản nào.',
    pl: 'Bilans otwarcia z sald według okólnika 132 (okólnik 58, art. 11 ust. 1). Podgląd: na jakich kontach otworzyć te salda, ustal z księgowym.',
  } as Words<string>,

  /** Task vn12: the opening's stock total, once it is received by item. */
  openingStockOffset: {
    vi: (entries: string) =>
      `Bỏ phần hàng tồn kho bị tính hai lần: số dư đầu kỳ (${entries}) đã có giá trị này, và hàng cũng đã được nhập kho theo từng mặt hàng.`,
    pl: (entries: string) =>
      `Usunięcie zapasów policzonych dwa razy: ta wartość jest już w bilansie otwarcia (${entries}), a towar przyjęto też na magazyn według pozycji.`,
  } as Words<(entries: string) => string>,

  /** A13 a partner's entry. */
  partner: {
    vi: (
      which: 'contribution' | 'distribution' | 'guaranteed',
      party: string,
      kind?: 'capital' | 'services'
    ) =>
      which === 'contribution'
        ? `Thành viên hợp danh ${party} góp vốn`
        : which === 'distribution'
        ? `Phân phối cho thành viên hợp danh ${party}`
        : `Khoản thanh toán bảo đảm (${
            kind === 'capital' ? 'theo vốn' : 'theo dịch vụ'
          }) cho ${party}`,
    pl: (
      which: 'contribution' | 'distribution' | 'guaranteed',
      party: string,
      kind?: 'capital' | 'services'
    ) =>
      which === 'contribution'
        ? `Wkład wspólnika ${party}`
        : which === 'distribution'
        ? `Wypłata dla wspólnika ${party}`
        : `Płatność gwarantowana (${
            kind === 'capital' ? 'za kapitał' : 'za usługi'
          }) dla ${party}`,
  } as Words<
    (
      which: 'contribution' | 'distribution' | 'guaranteed',
      party: string,
      kind?: 'capital' | 'services'
    ) => string
  >,

  /** A14 a foreign invoice settled at a rate. */
  foreignSettle: {
    vi: (
      pay: boolean,
      invoice: string,
      amount: string,
      rate: string,
      method: string
    ) =>
      `${
        pay ? 'Thanh toán' : 'Thu tiền'
      } ${invoice}: ${amount} theo tỷ giá ${rate} (${method})`,
    pl: (
      pay: boolean,
      invoice: string,
      amount: string,
      rate: string,
      method: string
    ) =>
      `${
        pay ? 'Płatność za' : 'Wpływ za'
      } ${invoice}: ${amount} po kursie ${rate} (${method})`,
  } as Words<
    (
      pay: boolean,
      invoice: string,
      amount: string,
      rate: string,
      method: string
    ) => string
  >,

  /** A15 the foreign contractor tax payment (Product/UX p111 R2, S3-1, S4-1). */
  fct: {
    vi: {
      head: (invoice: string, party: string) =>
        `Thanh toán ${invoice} cho ${party}:`,
      /** "2.000,00 USD theo tỷ giá 25.400, " */
      fx: (amount: string, rate: string) => `${amount} theo tỷ giá ${rate}, `,
      withheld: (base: string, vat: string, cit: string, paid: string) =>
        `${base} trừ thuế nhà thầu khấu trừ (GTGT ${vat}, TNDN ${cit}), thực trả ${paid}`,
      inFull: (paid: string) => `trả đủ ${paid}`,
      goods: (amount: string, cit: number) =>
        `Trong đó ${amount} là tiền hàng hóa có giá riêng: không chịu GTGT, TNDN ${cit}%`,
      exchange: (
        rate: string,
        book: string,
        amount: string,
        gain: boolean,
        account: string
      ) =>
        `Theo tỷ giá trên hóa đơn ${rate} thì số này là ${book}, nên chênh lệch ${amount} là ${
          gain ? 'lãi' : 'lỗ'
        } tỷ giá, ghi vào ${account}`,
      borne: (account: string, parts: string[], total: string | null) =>
        `Thuế nhà thầu công ty này chịu, ghi vào ${account}: ${parts.join(
          ' và '
        )}${total ? `, tổng cộng ${total}` : ''}`,
      vat: (x: string) => `GTGT ${x}`,
      cit: (x: string) => `TNDN ${x}`,
      preview: ' (bản xem trước).',
    },
    pl: {
      head: (invoice: string, party: string) =>
        `Płatność za ${invoice} dla ${party}:`,
      fx: (amount: string, rate: string) => `${amount} po kursie ${rate}, `,
      withheld: (base: string, vat: string, cit: string, paid: string) =>
        `${base} pomniejszone o podatek u źródła zagranicznego kontrahenta (VAT ${vat}, CIT ${cit}), zapłacono ${paid}`,
      inFull: (paid: string) => `zapłacono w całości ${paid}`,
      goods: (amount: string, cit: number) =>
        `Z tego ${amount} to towary z osobną ceną: bez VAT, CIT ${cit}%`,
      exchange: (
        rate: string,
        book: string,
        amount: string,
        gain: boolean,
        account: string
      ) =>
        `Po kursie z faktury ${rate} to ${book}, więc różnica ${amount} to ${
          gain ? 'dodatnia' : 'ujemna'
        } różnica kursowa na ${account}`,
      borne: (account: string, parts: string[], total: string | null) =>
        `Podatek zagranicznego kontrahenta ponoszony przez tę firmę, na ${account}: ${parts.join(
          ' i '
        )}${total ? `, razem ${total}` : ''}`,
      vat: (x: string) => `VAT ${x}`,
      cit: (x: string) => `CIT ${x}`,
      preview: ' (podgląd).',
    },
  },

  /** A16 an imported payroll's entries. */
  payrollImport: {
    vi: (period: string, what: string, employees: number) =>
      `Bảng lương ${period} (${what}): ${employees} nhân viên`,
    pl: (period: string, what: string, employees: number) =>
      `Lista płac ${period} (${what}): pracownicy: ${employees}`,
  } as Words<(period: string, what: string, employees: number) => string>,
  netPay: {
    vi: (period: string, what: string) => `Lương thực trả ${period} (${what})`,
    pl: (period: string, what: string) =>
      `Wynagrodzenie netto ${period} (${what})`,
  } as Words<(period: string, what: string) => string>,

  /** A17 a release from a donor restriction. */
  release: {
    vi: (restriction: string, why: string) =>
      `Giải tỏa hạn chế "${restriction}"${tail(why)}`,
    pl: (restriction: string, why: string) =>
      `Zwolnienie z ograniczenia „${restriction}”${tail(why)}`,
  } as Words<(restriction: string, why: string) => string>,

  /** A18 a settlement from the amount on a party's account. */
  settlement: {
    vi: (names: string, party: string) =>
      `Cấn trừ ${names} bằng số dư trên tài khoản của ${party}`,
    pl: (names: string, party: string) =>
      `Rozlicza ${names} kwotą z konta ${party}`,
  } as Words<(names: string, party: string) => string>,

  /** Issue 317: a refund posted on account, tied to its note. */
  refundTie: {
    vi: (refund: string, note: string) =>
      `${refund} là khoản hoàn tiền của ${note}`,
    pl: (refund: string, note: string) => `${refund} to zwrot do ${note}`,
  } as Words<(refund: string, note: string) => string>,

  /** A19 a shareholder distribution. */
  shareholderDistribution: {
    vi: (party: string) => `Chia lợi nhuận cho cổ đông ${party}`,
    pl: (party: string) => `Wypłata dla udziałowca ${party}`,
  } as Words<(party: string) => string>,

  /** A20 an opening from a trial balance. */
  trialBalanceOpening: {
    vi: (column: 'closing' | 'opening') =>
      `Số dư đầu kỳ (số dư ${
        column === 'closing' ? 'cuối kỳ' : 'đầu kỳ'
      } của bảng cân đối số phát sinh)`,
    pl: (column: 'closing' | 'opening') =>
      `Bilans otwarcia (salda ${
        column === 'closing' ? 'końcowe' : 'początkowe'
      } z zestawienia obrotów i sald)`,
  } as Words<(column: 'closing' | 'opening') => string>,

  /** A21 the TT200 → TT99 opening. */
  tt200Opening: {
    vi: 'Số dư đầu kỳ chuyển từ Thông tư 200/2014 sang Thông tư 99/2025 (Điều 29, Điều 30 khoản 3)',
    pl: 'Salda otwarcia przeniesione z okólnika 200/2014 do okólnika 99/2025 (art. 29, art. 30 ust. 3)',
  } as Words<string>,

  /** B1 the month's allocations. */
  allocations: {
    vi: (month: string, n: number) =>
      `Phân bổ tháng ${month} (${n} lịch phân bổ)`,
    pl: (month: string, n: number) =>
      `Rozliczenia międzyokresowe za ${month} (harmonogramy: ${n})`,
  } as Words<(month: string, n: number) => string>,

  /** B2 the month's depreciation. */
  depreciation: {
    vi: (month: string, n: number) => `Khấu hao tháng ${month} (${n} tài sản)`,
    pl: (month: string, n: number) =>
      `Amortyzacja za ${month} (środki trwałe: ${n})`,
  } as Words<(month: string, n: number) => string>,

  /** B3 an asset's disposal. */
  disposal: {
    vi: (asset: string, assetName: string) =>
      `Thanh lý ${asset} (${assetName})`,
    pl: (asset: string, assetName: string) =>
      `Likwidacja ${asset} (${assetName})`,
  } as Words<(asset: string, assetName: string) => string>,

  /** B4 a foreign-currency revaluation. */
  revaluation: {
    vi: {
      head: (invoices: boolean, date: string) =>
        `Đánh giá lại số dư ngoại tệ${
          invoices ? ' và các hóa đơn chưa thanh toán' : ''
        } tại ngày ${date}: `,
      sides: (currency: string, receivable: string, payable: string) =>
        `${currency} phải thu ${receivable}, phải trả ${payable}`,
    },
    pl: {
      head: (invoices: boolean, date: string) =>
        `Przeszacowanie sald walutowych${
          invoices ? ' i otwartych faktur' : ''
        } na dzień ${date}: `,
      sides: (currency: string, receivable: string, payable: string) =>
        `${currency} należności ${receivable}, zobowiązania ${payable}`,
    },
  },

  /** B5 a till session's close. */
  tillClose: {
    vi: {
      head: (session: string) => `Đóng ca quầy ${session}`,
      over: (amount: string) => `thừa ${amount}`,
      short: (amount: string) => `thiếu ${amount}`,
      cashOut: (amount: string, account: string) =>
        `rút tiền mặt ${amount} về ${account}`,
    },
    pl: {
      head: (session: string) => `Zamknięcie zmiany kasowej ${session}`,
      over: (amount: string) => `nadwyżka ${amount}`,
      short: (amount: string) => `niedobór ${amount}`,
      cashOut: (amount: string, account: string) =>
        `wypłata gotówki ${amount} na ${account}`,
    },
  },

  /** B7 the year-end close to retained earnings (the VN close is vi already). */
  yearEndClose: {
    vi: (from: string, to: string, retained: string) =>
      `Kết chuyển các tài khoản doanh thu và chi phí từ ${from} đến ${to} sang ${retained}`,
    pl: (from: string, to: string, retained: string) =>
      `Zamknięcie kont przychodów i kosztów od ${from} do ${to} na ${retained}`,
  } as Words<(from: string, to: string, retained: string) => string>,

  /** Issue 170: a sole proprietor's close, the owner's draws with it. */
  yearEndCloseWithDraws: {
    vi: (from: string, to: string, capital: string) =>
      `Kết chuyển các tài khoản doanh thu, chi phí và rút vốn của chủ sở hữu từ ${from} đến ${to} sang ${capital}`,
    pl: (from: string, to: string, capital: string) =>
      `Zamknięcie kont przychodów i kosztów oraz wypłat właściciela od ${from} do ${to} na ${capital}`,
  } as Words<(from: string, to: string, capital: string) => string>,

  /** Issue 221: the correction of a purchase invoice's discount. */
  receiptDiscountCorrection: {
    vi: (invoice: string, receipt: string) =>
      `Điều chỉnh chiết khấu của hóa đơn ${invoice} trên hàng nhận theo ${receipt}: ghi giảm giá trị hàng còn tồn kho và giá vốn hàng đã bán`,
    pl: (invoice: string, receipt: string) =>
      `Korekta rabatu z faktury ${invoice} na towar przyjęty dokumentem ${receipt}: zmniejszenie wartości towaru w magazynie i kosztu towaru sprzedanego`,
  } as Words<(invoice: string, receipt: string) => string>,

  /** Issue 301: a bill's part for goods that left in a later year. */
  lateBill: {
    first: {
      vi: (bill: string, on: string) =>
        `Đưa phần của ${bill} thuộc về hàng xuất kho từ ngày ${on} ra khỏi chi phí của năm này. Bút toán tiếp theo ghi phần đó vào năm hàng xuất kho.`,
      pl: (bill: string, on: string) =>
        `Wyłącza z kosztów tego roku część dokumentu ${bill} dotyczącą towaru wydanego od ${on}. Następny zapis ujmuje ją w roku wydania.`,
    } as Words<(bill: string, on: string) => string>,
    later: {
      vi: (bill: string, from: string, on: string, first: string) =>
        `Phần của ${bill} (ngày ${from}) thuộc về hàng xuất kho từ ngày ${on}. Đi cùng ${first}, bút toán đưa phần đó ra khỏi năm của hóa đơn.`,
      pl: (bill: string, from: string, on: string, first: string) =>
        `Część dokumentu ${bill} (z ${from}) dotycząca towaru wydanego od ${on}. Należy do niej zapis ${first}, który wyłącza ją z roku faktury.`,
    } as Words<
      (bill: string, from: string, on: string, first: string) => string
    >,
  },

  /** B6 a bank line with no description. */
  bankLine: {
    vi: (name: string) => `Dòng sao kê ${name}`,
    pl: (name: string) => `Pozycja wyciągu ${name}`,
  } as Words<(name: string) => string>,
};
