/**
 * A saved draft keeps a line without tax as it is, also when its item gets a
 * default tax afterwards (Invoice.isUntaxed). So the tax may have been
 * forgotten, and nobody would see it: this names such lines of a sale or a bill
 * that isn't posted yet, on the draft, its approval (approved ones too: the
 * item may have changed since) and the batch, and once more in the answer that
 * posts it. A question: not hashed, not signed, nothing is refused.
 *
 * Not named: a credit or debit note, which has its invoice's tax; an exempt
 * sale, whose own notice says it (issue 407); a sale of a company that adds no
 * VAT to its sales; a line that the fuel question names already (issue 462);
 * an item whose tax is 0% or no VAT. finance-architect's words.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { itemTaxOf } from 'models/baseModels/Tax/counterpartTax';
import { vatInvoiceDate } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { vatNotDeclaredNote } from './fuelVat';
import { inParts } from './salesAcrossPeriods';
import { chargingOf } from './taxLeftOut';
import { taxOnRevenueOn } from './taxOnRevenue';
import type { ItemTaxNowView } from './viewTypes';

const SHOWN = 5;
type Line = ItemTaxNowView['lines'][number];

async function linesOf(doc: Doc): Promise<Line[]> {
  const isSale = doc.schemaName === ModelNameEnum.SalesInvoice;
  if (!isSale && doc.schemaName !== ModelNameEnum.PurchaseInvoice) return [];
  if (doc.isReturn || doc.returnAgainst || doc.cancelled) return [];
  if (doc.customerTaxExempt) return [];
  const bare = ((doc.items ?? []) as Doc[]).flatMap((row, i) =>
    row.tax ? [] : [{ line: i + 1, item: String(row.item ?? '') }]
  );
  if (!bare.length) return [];
  const { fyo } = doc;
  const taxes = new Map<string, string>();
  for (const { item } of bare)
    if (!taxes.has(item)) taxes.set(item, await itemTaxOf(fyo, item));
  const charging = await chargingOf(fyo, new Set(taxes.values()));
  const its = bare.flatMap((b) => {
    const tax = taxes.get(b.item) ?? '';
    return charging.has(tax) ? [{ ...b, tax }] : [];
  });
  if (!its.length || !isSale) return its;
  if ((await taxOnRevenueOn(fyo, vatInvoiceDate(doc))).vat === true) return [];
  const asked = (await vatNotDeclaredNote(doc))?.lines ?? [];
  return its.filter((l) => !asked.some((a) => a.line === l.line));
}

/** On a bill the item's tax is only its setting: not what the supplier charged. */
function factOf(lines: Line[], isBill: boolean): Words {
  const shown = lines.slice(0, SHOWN);
  const more = lines.length - shown.length;
  const all = (say: (l: Line) => string, rest: string) =>
    [...shown.map(say), ...(more ? [rest] : [])].join(' ');
  if (isBill)
    return {
      en: `${all(
        (l) =>
          `Line ${l.line}, ${l.item}: no tax on this bill; the item’s tax setting is ${l.tax} now.`,
        `And ${more} more.`
      )} That setting doesn’t tell whether the supplier charged tax.`,
      vi: `${all(
        (l) =>
          `Dòng ${l.line}, ${l.item}: không có thuế trên hóa đơn mua này; thuế hiện đặt cho mặt hàng là ${l.tax}.`,
        `Và ${more} dòng khác.`
      )} Thiết lập đó không cho biết nhà cung cấp có tính thuế hay không.`,
      pl: `${all(
        (l) =>
          `Wiersz ${l.line}, ${l.item}: bez podatku na tej fakturze zakupu; podatek ustawiony teraz dla tej pozycji to ${l.tax}.`,
        `I jeszcze ${more}.`
      )} To ustawienie nie mówi, czy dostawca naliczył podatek.`,
    };
  return {
    en: all(
      (l) =>
        `Line ${l.line}, ${l.item}: no tax, but the item has ${l.tax} now.`,
      `And ${more} more.`
    ),
    vi: all(
      (l) =>
        `Dòng ${l.line}, ${l.item}: không có thuế, nhưng mặt hàng này hiện đã đặt ${l.tax}.`,
      `Và ${more} dòng khác.`
    ),
    pl: all(
      (l) =>
        `Wiersz ${l.line}, ${l.item}: bez podatku, ale ta pozycja ma teraz ${l.tax}.`,
      `I jeszcze ${more}.`
    ),
  };
}

/** The customer has paid and gone, and the agent can't change such a sale. */
const AT_TILL: Words = {
  en: 'Pacioli cannot add tax to this paid till sale at closing. Declining won’t change the sale. If tax was due on it, ask your accountant what to do. Check the tax on the next sale.',
  vi: 'Khi đóng ca, Pacioli không thể thêm thuế vào đơn đã thanh toán tại quầy này. Từ chối duyệt không làm thay đổi đơn hàng. Nếu lần bán này phải tính thuế, hãy hỏi kế toán cần làm gì. Hãy kiểm tra thuế ở lần bán tiếp theo.',
  pl: 'Przy zamknięciu zmiany Pacioli nie może doliczyć podatku do tej opłaconej sprzedaży. Odmowa zatwierdzenia jej nie zmieni. Jeśli od tej sprzedaży należał się podatek, zapytaj księgowego, co zrobić. Sprawdź podatek przy następnej sprzedaży.',
};

function questionOf(doc: Doc, many: boolean, isApproved: boolean): Words {
  if (doc.tillSession) return AT_TILL;
  // Approved: the owner doesn't post it, the agent does.
  const then = (add: Words, again: Words): Words =>
    isApproved
      ? {
          en: `Then tell your agent not to post it, but to ${again.en} and ask you again.`,
          vi: `Nếu vậy, hãy bảo agent của bạn đừng ghi sổ, mà ${again.vi} rồi xin duyệt lại.`,
          pl: `Wtedy powiedz agentowi, żeby tego nie księgował, tylko ${again.pl} i poprosił o zgodę jeszcze raz.`,
        }
      : {
          en: `Then don’t approve this: ask your agent to ${add.en}.`,
          vi: `Nếu vậy, đừng duyệt: hãy bảo agent của bạn ${add.vi}.`,
          pl: `Wtedy nie zatwierdzaj: poproś agenta, żeby ${add.pl}.`,
        };
  if (doc.schemaName === ModelNameEnum.PurchaseInvoice) {
    const enter = {
      en: 'enter it as the invoice shows it',
      vi: 'nhập đúng như trên hóa đơn',
      pl: 'wpisał go tak, jak na fakturze',
    };
    const stop = then(enter, enter);
    return {
      en: `Look at the supplier’s invoice. Does it show tax on ${
        many ? 'these lines' : 'this line'
      }? ${stop.en} If it shows none, it is right as it is.`,
      vi: `Hãy xem hóa đơn của nhà cung cấp. ${
        many ? 'Những dòng này' : 'Dòng này'
      } trên hóa đơn có thuế không? ${
        stop.vi
      } Nếu không có, giữ nguyên là đúng.`,
      pl: `Sprawdź fakturę dostawcy. Czy jest na niej podatek w ${
        many ? 'tych wierszach' : 'tym wierszu'
      }? ${stop.pl} Jeśli go nie ma, tak jest poprawnie.`,
    };
  }
  const forgotten = {
    en: 'Was the tax forgotten here?',
    vi: 'Có phải đã quên thuế ở đây không?',
    pl: 'Czy podatek został tu pominięty?',
  };
  const right = {
    en: 'If no tax is due on this sale, it is right as it is.',
    vi: 'Nếu lần bán này không phải tính thuế thì giữ nguyên là đúng.',
    pl: 'Jeśli od tej sprzedaży podatek się nie należy, tak jest poprawnie.',
  };
  const what: Words = doc.invoiceNumber
    ? {
        en: `Then the invoice already issued to the customer must be corrected itself: ${
          isApproved
            ? 'tell your agent not to post it yet, and ask your accountant.'
            : 'ask your accountant before you decide.'
        }`,
        vi: `Nếu vậy, phải điều chỉnh hoặc thay thế chính hóa đơn đã lập cho khách: ${
          isApproved
            ? 'hãy bảo agent của bạn khoan ghi sổ, và hỏi kế toán.'
            : 'hãy hỏi kế toán trước khi quyết định.'
        }`,
        pl: `Wtedy trzeba skorygować samą fakturę wystawioną już klientowi: ${
          isApproved
            ? 'powiedz agentowi, żeby jeszcze tego nie księgował, i zapytaj księgowego.'
            : 'zapytaj księgowego, zanim zdecydujesz.'
        }`,
      }
    : ((w: Words): Words => ({
        en: `${w.en} Adding tax here increases the total. Check the agreed price before approving.`,
        vi: `${w.vi} Thêm thuế ở đây sẽ làm tăng tổng số tiền. Hãy kiểm tra giá đã thỏa thuận trước khi duyệt.`,
        pl: `${w.pl} Doliczenie tu podatku zwiększy kwotę do zapłaty. Przed zatwierdzeniem sprawdź uzgodnioną cenę.`,
      }))(
        then(
          { en: 'add it', vi: 'thêm vào', pl: 'go dodał' },
          { en: 'add the tax', vi: 'thêm thuế', pl: 'dodał podatek' }
        )
      );
  return {
    en: `${forgotten.en} ${what.en} ${right.en}`,
    vi: `${forgotten.vi} ${what.vi} ${right.vi}`,
    pl: `${forgotten.pl} ${what.pl} ${right.pl}`,
  };
}

/**
 * Null when there is nothing to ask, or it is posted, or the books can't be read
 * for it: a note never stops an approval.
 */
export async function itemTaxNow(
  doc: Doc,
  isApproved = false
): Promise<ItemTaxNowView | null> {
  if (doc.submitted) return null;
  const lines = await linesOf(doc).catch((): Line[] => []);
  if (!lines.length) return null;
  const fact = factOf(lines, doc.schemaName === ModelNameEnum.PurchaseInvoice);
  const question = questionOf(doc, lines.length > 1, isApproved);
  return { lines, fact, question, message: `${fact.en} ${question.en}` };
}

/** `{ itemTaxNow }` for an answer about a draft, only when there is one. */
export async function itemTaxNowField(
  doc: Doc
): Promise<{ itemTaxNow?: ItemTaxNowView }> {
  const its = await itemTaxNow(doc);
  return its ? { itemTaxNow: its } : {};
}

/** For the answer that posted it: the agent tells the Human. */
export async function postedWithoutTax(doc: Doc): Promise<{
  postedWithoutTax?: { lines: Line[]; message: string };
}> {
  const lines = await linesOf(doc).catch((): Line[] => []);
  if (!lines.length) return {};
  const isSale = doc.schemaName === ModelNameEnum.SalesInvoice;
  const ask = doc.tillSession
    ? 'It was sold and paid at the till. Tell the Human, and that their accountant says what to do if tax was due on it. Change nothing before they answer.'
    : isSale
    ? 'Tell the Human, and ask whether the tax was forgotten. Change nothing before they answer. If it was forgotten, ask how to correct it: an invoice that the customer has already must be corrected itself.'
    : "Tell the Human, and ask them to look at the supplier's invoice. Change nothing before they answer. If it shows tax there, ask how to correct the bill.";
  return {
    postedWithoutTax: {
      lines,
      message: `${String(doc.name)} is posted without tax, as approved. ${
        factOf(lines, !isSale).en
      } ${ask}`,
    },
  };
}

/** At most so many unposted documents are read for one answer. */
const READ = 100;

/**
 * For the answer that gave an item a tax: the unposted sales and bills, the
 * approved ones too, that keep it without one. Nobody opens an approved
 * request again, and the agent posts it at once (finance-architect). Not a
 * till's sale: it is paid, and nobody can change it. Its closing names it.
 */
export async function draftsWithoutTax(
  fyo: Fyo,
  item: string
): Promise<{ draftsWithoutTax?: DraftsWithoutTax }> {
  const its = await unpostedOf(fyo, item).catch(() => null);
  return its?.documents.length ? { draftsWithoutTax: its } : {};
}
export interface DraftsWithoutTax {
  documents: { schemaName: string; name: string; lines: number[] }[];
  /** So many more have the item without tax, and weren't looked at. */
  notRead?: number;
  message: string;
}
async function unpostedOf(fyo: Fyo, item: string): Promise<DraftsWithoutTax> {
  const found: { schemaName: string; name: string }[] = [];
  const { SalesInvoice } = ModelNameEnum;
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ]) {
    const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'tax'],
      filters: { item },
    })) as Record<string, unknown>[];
    const parents = await inParts(
      fyo,
      schemaName,
      [
        ...['name', 'submitted', 'cancelled'],
        ...(schemaName === SalesInvoice ? ['tillSession'] : []),
      ],
      'name',
      rows.flatMap((r) => (r.tax ? [] : [String(r.parent)]))
    );
    for (const p of parents)
      if (!Number(p.submitted) && !Number(p.cancelled) && !p.tillSession)
        found.push({ schemaName, name: String(p.name) });
  }
  const documents: DraftsWithoutTax['documents'] = [];
  for (const { schemaName, name } of found.slice(0, READ)) {
    const lines = (await linesOf(await fyo.doc.getDoc(schemaName, name)))
      .filter((l) => l.item === item)
      .map((l) => l.line);
    if (lines.length) documents.push({ schemaName, name, lines });
  }
  const notRead = Math.max(0, found.length - READ);
  const has = (isSale: boolean) =>
    documents.some((d) => (d.schemaName === SalesInvoice) === isSale);
  const asks = [
    has(true) ? 'For a sale: was the tax forgotten?' : '',
    has(false) ? "For a bill: does the supplier's invoice show tax?" : '',
  ].filter(Boolean);
  return {
    documents,
    ...(notRead ? { notRead } : {}),
    message: `Not posted yet, and still without tax on ${item}: ${documents
      .map((d) => d.name)
      .join(', ')}${
      notRead ? `, and maybe ${notRead} more that weren't looked at` : ''
    }. A draft keeps its lines as they were saved. Ask the Human about each before you post it, also one that is approved already. ${asks.join(
      ' '
    )}`,
  };
}
