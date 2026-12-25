/**
 * Issue 298 (agent-dev): `contractorVat` beside a supplier's bill draft with a
 * VAT template on a line, when the supplier is a foreign contractor whose tax
 * this company withholds. Their invoice carries no Vietnamese VAT, so the bill
 * would owe them VAT they didn't charge, and it can't be deducted.
 *
 * - Not VAT on imports (a template with a row on 33312): the company's own.
 * - A contractor for whom no VAT is withheld (`notSubject`) may give a
 *   Vietnamese VAT invoice: the note asks for it (`mayCharge`).
 * - A bill with a Vietnamese VAT invoice’s series and number keeps its tax:
 *   either they charge the VAT or the company withholds it (`vatInvoice`).
 * - A debit note keeps the taxes of the bill it returns (`isReturn`): the
 *   words send the reader to the bill, never to take the tax off.
 *
 * Display only, as keptVatNote.ts: nothing is hashed or signed by it, nothing
 * is refused, and what the draft posts is as before.
 */
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  accountSideOf,
  IMPORT_VAT_ACCOUNT,
  isUnderCode,
} from 'models/baseModels/Tax/taxSide';
import { fctDefaultsFor } from 'models/regionalModels/vn/fctParty';
import { ModelNameEnum } from 'models/types';
import type { Fyo } from 'fyo';
import { isVietnamVatInvoice } from './vatContractorBills';
import type { ContractorVatView } from './viewTypes';

type Words = ContractorVatView['words'];
const WITHHELD: Words = {
  en: '{party} is a foreign contractor whose tax you withhold, so their invoice normally carries no Vietnamese VAT. With a VAT template ({lines}), this bill can make you owe them VAT that they didn’t charge, and that VAT can’t be deducted. Take the tax off. Only if they gave you a Vietnamese VAT invoice, leave it, and have that invoice’s series and number entered on this bill.',
  vi: '{party} là nhà thầu nước ngoài mà bạn giữ lại và nộp thay thuế, nên thông thường hóa đơn của họ không có thuế GTGT của Việt Nam. Vì có mẫu thuế GTGT ({lines}), hóa đơn này có thể làm bạn nợ họ cả số thuế GTGT mà họ không tính, và số thuế đó không được khấu trừ. Hãy bỏ mẫu thuế. Chỉ khi họ đã giao cho bạn hóa đơn GTGT của Việt Nam thì mới giữ nguyên, và nhập ký hiệu và số của hóa đơn đó vào đây.',
  pl: '{party} to zagraniczny wykonawca, któremu firma potrąca podatek, więc jego faktura zwykle nie zawiera wietnamskiego VAT. Z szablonem VAT ({lines}) firma może być na tej fakturze winna wykonawcy VAT, którego on nie naliczył i którego nie można odliczyć. Usuń podatek. Zostaw go tylko wtedy, gdy wykonawca wystawił wietnamską fakturę VAT, i wpisz tu jej serię i numer.',
};
/** Their bill has a Vietnamese VAT invoice’s series and number. */
const INVOICED: Words = {
  en: 'This bill has the series and number of a Vietnamese VAT invoice ({series} {number}), but you withhold the VAT of {party}, a foreign contractor. For one bill only one can be right: they charge the VAT, or you withhold it. Leave the tax ({lines}) as the invoice shows it, and ask your accountant before you approve or pay the bill.',
  vi: 'Hóa đơn này có ký hiệu và số của một hóa đơn GTGT của Việt Nam ({series} {number}), nhưng bạn đang giữ lại và nộp thay thuế GTGT cho {party}, một nhà thầu nước ngoài. Với một hóa đơn chỉ có thể đúng một trong hai: họ tính thuế GTGT, hoặc bạn giữ lại và nộp thay. Hãy để thuế ({lines}) như trên hóa đơn, và hỏi kế toán trước khi duyệt hoặc thanh toán.',
  pl: 'Ta faktura ma serię i numer wietnamskiej faktury VAT ({series} {number}), ale firma potrąca VAT wykonawcy zagranicznemu {party}. Dla jednej faktury tylko jedno może być prawidłowe: albo wykonawca nalicza VAT, albo firma go potrąca. Zostaw podatek ({lines}) taki jak na fakturze i zapytaj księgowego, zanim ją zatwierdzisz lub zapłacisz.',
};
const MAY_CHARGE: Words = {
  en: '{party} is a foreign contractor for whom you withhold no VAT, but this bill has a VAT template ({lines}). The VAT can be deducted only if they gave you a Vietnamese VAT invoice. Check the invoice before you approve the bill.',
  vi: '{party} là nhà thầu nước ngoài mà bạn không nộp thay thuế GTGT, nhưng hóa đơn này có mẫu thuế GTGT ({lines}). Số thuế đó chỉ được khấu trừ nếu họ đã giao cho bạn hóa đơn GTGT của Việt Nam. Hãy kiểm tra hóa đơn của họ trước khi duyệt.',
  pl: '{party} to zagraniczny wykonawca, któremu firma nie potrąca VAT, ale ta faktura ma szablon VAT ({lines}). VAT można odliczyć tylko wtedy, gdy wykonawca wystawił wietnamską fakturę VAT. Sprawdź jego fakturę, zanim zatwierdzisz tę w Pacioli.',
};
const RETURNED: Words = {
  en: 'This debit note takes back VAT ({lines}) on a bill of {party}, a foreign contractor whose tax you withhold. Leave its tax as it is on the bill. But check the bill before you approve this: that VAT can’t be deducted, unless they gave you a Vietnamese VAT invoice.',
  vi: 'Chứng từ trả lại hàng mua này ghi giảm thuế GTGT ({lines}) trên hóa đơn của {party}, nhà thầu nước ngoài mà bạn giữ lại và nộp thay thuế. Hãy để thuế như trên hóa đơn. Nhưng hãy kiểm tra hóa đơn đó trước khi duyệt chứng từ này: số thuế này không được khấu trừ, trừ khi họ đã giao cho bạn hóa đơn GTGT của Việt Nam.',
  pl: 'Ta korekta zakupu cofa VAT ({lines}) z faktury, którą wystawił {party}, zagraniczny wykonawca, któremu firma potrąca podatek. Zostaw podatek taki jak na fakturze. Zanim jednak zatwierdzisz tę korektę, sprawdź fakturę: tego VAT nie można odliczyć, chyba że wykonawca wystawił wietnamską fakturę VAT.',
};
const RETURNED_MAY_CHARGE: Words = {
  en: 'This debit note takes back VAT ({lines}) on a bill of {party}, a foreign contractor for whom you withhold no VAT. Leave its tax as it is on the bill. But check the bill before you approve this: its VAT can be deducted only if they gave you a Vietnamese VAT invoice.',
  vi: 'Chứng từ trả lại hàng mua này ghi giảm thuế GTGT ({lines}) trên hóa đơn của {party}, nhà thầu nước ngoài mà bạn không nộp thay thuế GTGT. Hãy để thuế như trên hóa đơn. Nhưng hãy kiểm tra hóa đơn đó trước khi duyệt chứng từ này: thuế GTGT chỉ được khấu trừ nếu họ đã giao cho bạn hóa đơn GTGT của Việt Nam.',
  pl: 'Ta korekta zakupu cofa VAT ({lines}) z faktury, którą wystawił {party}, zagraniczny wykonawca, któremu firma nie potrąca VAT. Zostaw podatek taki jak na fakturze. Zanim jednak zatwierdzisz tę korektę, sprawdź fakturę: jej VAT można odliczyć tylko wtedy, gdy wykonawca wystawił wietnamską fakturę VAT.',
};

/** Whether a template puts input VAT on a bill, and none for an import. */
async function chargesVat(fyo: Fyo, tax: string): Promise<boolean> {
  let input = false;
  for (const { account, payment_account, rate } of (await fyo.db.getAllRaw(
    ModelNameEnum.TaxDetail,
    {
      fields: ['account', 'payment_account', 'rate'],
      filters: { parent: tax },
    }
  )) as { account: string; payment_account?: string | null; rate: unknown }[]) {
    if (!Number(rate)) continue;
    if (await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT)) return false;
    // Held until it is paid: the account it goes to then.
    for (const on of [account, payment_account])
      if (on && (await accountSideOf(fyo, on)) === 'purchase') input = true;
  }
  return input;
}

export async function contractorVatNote(
  doc: Doc
): Promise<ContractorVatView | null> {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    doc.submitted ||
    doc.cancelled ||
    !doc.party ||
    !isVietnamCompany(doc.fyo)
  )
    return null;
  const { fyo } = doc;
  const party = doc.party as string;
  const terms = await fctDefaultsFor(fyo, party);
  if (!terms?.foreignContractor) return null;
  const known = new Map<string, boolean>();
  const lines: ContractorVatView['lines'] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    const tax = row.tax as string | undefined;
    if (!tax) continue;
    if (!known.has(tax)) known.set(tax, await chargesVat(fyo, tax));
    if (known.get(tax)) lines.push({ line: i + 1, tax });
  }
  if (!lines.length) return null;
  const mayCharge = terms.vatGroup === 'notSubject';
  const isReturn = Boolean(doc.isReturn);
  const { invoiceSeries: series, invoiceNumber: number } = doc as {
    invoiceSeries?: string | null;
    invoiceNumber?: string | null;
  };
  const vatInvoice =
    !isReturn && !mayCharge && isVietnamVatInvoice(series, number)
      ? { series: String(series), number: String(number) }
      : null;
  const words = isReturn
    ? mayCharge
      ? RETURNED_MAY_CHARGE
      : RETURNED
    : mayCharge
    ? MAY_CHARGE
    : vatInvoice
    ? INVOICED
    : WITHHELD;
  const taxes = [...new Set(lines.map((l) => l.tax))].join(', ');
  const fill = (text: string) =>
    text
      .replace('{party}', () => party)
      .replace('{lines}', () => taxes)
      .replace('{series}', () => vatInvoice?.series ?? '')
      .replace('{number}', () => vatInvoice?.number ?? '');
  return {
    party,
    mayCharge,
    isReturn,
    ...(vatInvoice ? { vatInvoice } : {}),
    lines,
    words: { en: fill(words.en), vi: fill(words.vi), pl: fill(words.pl) },
  };
}

/** `{ contractorVat }` for an answer, only when there is something to say. */
export async function contractorVatField(
  doc: Doc
): Promise<{ contractorVat?: ContractorVatView }> {
  const note = await contractorVatNote(doc);
  return note ? { contractorVat: note } : {};
}
