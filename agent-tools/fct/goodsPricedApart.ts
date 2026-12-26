/**
 * Issue 382: the owner says whether a foreign contractor's goods and services
 * have prices of their own, for all their bills or for one. With "yes", the
 * contractor's saved rates are those of the services, and goods have no
 * contractor VAT and 1% corporate tax (Circular 69/2025 Art. 9(3)(c); Decree
 * 320/2025 Art. 12(3)(a)).
 *
 * Saved with POST /api/approvals/settings `goodsPricedApart`, by the owner as
 * a Human only (the route refuses a Delegate): one approver action and one
 * FctReturnChoice row, in one transaction. It posts nothing.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  fctDefaultsOf,
  FCT_PARTY_FIELDS,
} from 'models/regionalModels/vn/fctParty';
import {
  FCT_RETURN_CHOICE,
  GOODS_PRICED_APART,
  savedGoodsApart,
} from 'models/regionalModels/vn/fctReturnChoices';
import { ModelNameEnum } from 'models/types';
import { fieldError } from '../errors';
import { ledgerDateToISO } from '../money';
import { recordApproverAction } from '../selfApproval';
import { s } from '../spec';
import {
  FCT_CIT_RATES,
  FCT_VAT_RATES,
  rateOn,
  UNSPLIT_LINE,
} from '../tools/fctReturn';
import { billGoods } from './billGoods';

export const SET_GOODS_APART_ACTION = 'set_fct_goods_priced_apart';
const PREFIX = 'goodsPricedApart.';
const NOTHING = 'Nothing was saved.';

export const goodsPricedApartInput = s.object({
  party: s.string({ min: 1, max: 140, description: 'The contractor.' }),
  bill: s.optional(
    s.nullable(
      s.string({
        min: 1,
        max: 140,
        description:
          'A posted purchase invoice of theirs, for an answer of its own; without it, the answer is for all their bills that have none.',
      })
    )
  ),
  apart: s.nullable(
    s.boolean(
      'true: goods and services have prices of their own; false: they have not; null takes the answer back.'
    )
  ),
  goods: s.optional(
    s.array(s.string({ min: 1, max: 140 }), {
      max: 1000,
      description:
        "The bill's lines (row names) that are imported goods without VAT on imports. Those with it count by themselves.",
    })
  ),
  ratesAreForServices: s.optional(
    s.boolean(
      "true: the owner has checked that the contractor's saved rates are those of the services."
    )
  ),
});

export interface GoodsPricedApartInput {
  party: string;
  bill?: string | null;
  apart: boolean | null;
  goods?: string[];
  ratesAreForServices?: boolean;
}

/** The two answers contradict each other, whichever comes first. */
export const unsplitContradicts = (party: string) =>
  `${party}'s corporate tax is set to services with goods that aren't split (2%), so their goods and services can't have prices of their own as well. If the contract does price them separately, choose the services' own corporate tax first.`;

export async function setGoodsPricedApart(
  fyo: Fyo,
  input: GoodsPricedApartInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
) {
  const refuse = (field: string, words: string) =>
    fieldError(`${PREFIX}${field}`, `${words} ${NOTHING}`);
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[FCT_RETURN_CHOICE]
  )
    throw fieldError(
      GOODS_PRICED_APART,
      `Whether a contractor's goods and services are priced separately is saved for a company in Vietnam only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const party = input.party.trim();
  const bill = input.bill?.trim() || null;
  const { apart } = input;
  const named = [...new Set(input.goods ?? [])];
  const [found] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', ...FCT_PARTY_FIELDS],
    filters: { name: party },
  })) as Record<string, unknown>[];
  if (!found) throw refuse('party', `There's no supplier named ${party}.`);
  if (named.length && (!bill || !apart))
    throw refuse(
      'goods',
      'Lines are named only for one bill whose goods have prices of their own.'
    );

  const today = await companyToday(fyo);
  let year = today.slice(0, 4);
  let goods: string[] = [];
  if (bill && apart !== null) {
    const parts = await billGoods(fyo, bill, named);
    if (!parts || parts.party !== party)
      throw refuse('bill', `${bill} isn't a posted bill of ${party}'s.`);
    const unknown = named.filter((l) => !parts.lines.includes(l));
    if (unknown.length)
      throw refuse(
        'goods',
        `${bill} has no line ${unknown.join(
          ', '
        )}: it may have changed since the page was opened.`
      );
    if (apart && !parts.lines.length)
      throw refuse(
        'goods',
        `No line of ${bill} has VAT on imports, so say which of its lines are imported goods.`
      );
    goods = named.filter((l) => !parts.imported.includes(l));
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['date'],
      filters: { name: bill },
    })) as Record<string, unknown>[];
    year = (ledgerDateToISO(row.date as string) ?? today).slice(0, 4);
  }
  if (apart) {
    const { citLine, vatGroup } = fctDefaultsOf(found);
    if (citLine === UNSPLIT_LINE)
      throw refuse('apart', unsplitContradicts(party));
    const percent = (rates: typeof FCT_VAT_RATES, key: string | null) =>
      (key && rateOn(rates[key] ?? [], today)?.percent) || 0;
    const vat = percent(FCT_VAT_RATES, vatGroup);
    const odd = [
      ...(vat === 3 ? ['VAT 3%, which is for work with its materials'] : []),
      ...(citLine === 'goods'
        ? [
            `corporate tax ${percent(
              FCT_CIT_RATES,
              citLine
            )}%, which is for goods`,
          ]
        : []),
    ];
    if (odd.length && !input.ratesAreForServices)
      throw refuse(
        'ratesAreForServices',
        `${party} has ${odd.join(
          ', and '
        )}. With this answer the saved rates are for the services only. Check that they are the services' rates, or change them first.`
      );
  }

  const before =
    (await savedGoodsApart(fyo)).find(
      (a) => a.party === party && a.bill === bill
    ) ?? null;
  const same =
    (before?.apart ?? null) === apart &&
    [...(before?.goods ?? [])].sort().join('\0') ===
      [...goods].sort().join('\0');
  const of = bill ? `${party}'s bill ${bill}` : `${party}'s bills`;
  const state =
    apart === null
      ? `there is no answer of its own for ${of}`
      : `goods and services on ${of} ${
          apart ? 'have' : "don't have"
        } prices of their own`;
  if (same)
    return {
      changed: false,
      actionId: null,
      words: `Nothing changed: ${state}.`,
    };
  const value = { party, bill, goods, apart };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_GOODS_APART_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        ...value,
        before: before && { apart: before.apart, goods: before.goods },
        ...(input.ratesAreForServices ? { ratesAreForServices: true } : {}),
      },
    });
    await fyo.doc
      .getNewDoc(FCT_RETURN_CHOICE, {
        choice: GOODS_PRICED_APART,
        year,
        value: JSON.stringify(value),
        approverId: who.approverId,
        reason: who.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    changed: true,
    actionId,
    words: `Saved: ${state}. Recorded as ${actionId}.`,
  };
}
