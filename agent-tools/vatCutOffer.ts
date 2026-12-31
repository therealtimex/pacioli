/**
 * Issue 258: 8 % VAT on what isn't an invoice yet, after that rate ended: a
 * quote, an order, and an item's tax. One sentence in the agent's answer.
 * Nothing is refused or changed here: the invoice made from them later is.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyToday } from 'models/companyTimeZone';
import { ownCutTemplates } from 'models/regionalModels/vn/ownSalesTax';
import {
  isVatCutTemplate,
  usualTemplate,
  vatCutOn,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { parseVatTemplateName } from 'regional/vn';
import { toCalendarDate } from 'utils/dates';
import {
  METHOD_FIRST,
  ON_REVENUE_ITEM,
  ON_REVENUE_OFFER,
  paysVatOn,
} from './vatCutMethod';

const dmy = (iso: string) => iso.split('-').reverse().join('/');

export interface VatCutOffer {
  vatCutEnded?: { through: string; lines: number[]; message: string };
}

/** A quote's or an order's lines at 8 %, when it is dated after the cut. */
export async function vatCutOffer(doc: Doc): Promise<VatCutOffer> {
  if (!isVietnamCompany(doc.fyo)) return {};
  const lines = ((doc.items ?? []) as Doc[]).flatMap((row, i) =>
    isVatCutTemplate(row.tax) ? [i + 1] : []
  );
  const date = toCalendarDate(doc.date as Date | string | null);
  if (!lines.length || !date) return {};
  const { ended, through, basis } = await vatCutOn(doc.fyo, date);
  if (!ended) return {};
  const which =
    lines.length > 1 ? `Lines ${lines.join(', ')} are` : `Line ${lines[0]} is`;
  const head = `${which} at 8% VAT, which ended on ${dmy(through)} (${basis}).`;
  const pays = await paysVatOn(doc.fyo, date);
  const message =
    pays === 'onRevenue' && doc.schemaName !== ModelNameEnum.PurchaseOrder
      ? `${head} ${ON_REVENUE_OFFER} Correct it before the customer sees it.`
      : doc.schemaName === ModelNameEnum.PurchaseOrder
      ? `${head} The supplier's invoice will probably charge 10%, so the total can be higher. Ask the Human.`
      : `${head}${
          pays === 'unknown' ? ` ${METHOD_FIRST}` : ''
        } Unless the goods or service were delivered by then, the invoice will be refused at 8%, and at the usual 10% the customer pays more than this total. Ask the Human which rate applies, and correct it before the customer sees it.`;
  return { vatCutEnded: { through, lines, message } };
}

/** An item given 8 % for its sales after the cut. */
export async function vatCutOnItem(
  fyo: Fyo,
  tax: string | null | undefined
): Promise<{ vatCutEnded?: { through: string; message: string } }> {
  if (!tax || !isVietnamCompany(fyo)) return {};
  const pack = isVatCutTemplate(tax);
  if (pack && parseVatTemplateName(tax)?.side !== 'OUT') return {};
  if (!pack && !(await ownCutTemplates(fyo, [tax])).size) return {};
  const { ended, through, basis } = await vatCutOn(
    fyo,
    await companyToday(fyo)
  );
  if (!ended) return {};
  const pays = await paysVatOn(fyo, await companyToday(fyo));
  const at10 = usualTemplate('VAT-8-OUT');
  const usual =
    at10 && (await fyo.db.exists(ModelNameEnum.Tax, at10)) ? ` (${at10})` : '';
  return {
    vatCutEnded: {
      through,
      message: `8% VAT ended on ${dmy(
        through
      )} (${basis}). New sales of this item at 8% ${
        pack ? 'are refused' : 'only get a warning'
      } unless they were delivered by then. ${
        pays === 'onRevenue'
          ? ON_REVENUE_ITEM
          : `${
              pays === 'unknown' ? `${METHOD_FIRST} ` : ''
            }The usual rate is 10%${usual}; ask the Human which rate this item takes.`
      }`,
    },
  };
}
