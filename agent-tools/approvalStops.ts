/**
 * What makes an approval not stand though its document's content does: a
 * customer's tax exemption that changed (issue 407, exemptionMoved.ts), a
 * foreign invoice with less left than the approver was shown (issue 432,
 * lessLeft.ts), or a sale whose order moved, so that 8 % VAT had ended for
 * goods on it (issue 458, shippedSince.ts). Each is about documents of its own type.
 */
import type { Fyo } from 'fyo';
import {
  AskedFor,
  exemptionStop,
  exemptionStopError,
  exemptionStops,
} from './exemptionMoved';
import { AskedToPay, lessLeftError, lessLeftStop } from './lessLeft';
import { shippedSinceError, shippedSinceStop } from './shippedSince';
import type { StaleWhy } from './staleCause';

export type Asked = AskedFor & AskedToPay;

export const stopOf = async (
  fyo: Fyo,
  asked: Asked,
  /** Whether it stands for a new request. */
  isForNew = false
): Promise<StaleWhy | null> =>
  (await exemptionStop(fyo, asked, isForNew)) ??
  (await lessLeftStop(fyo, asked)) ??
  (await shippedSinceStop(fyo, asked));

/** `schemaName name` of a document. */
export const stopKey = (of: { schemaName: string; name: string }) =>
  `${of.schemaName} ${of.name}`;

/** The same for the documents of a batch, by `stopKey`. */
export async function stopsOf(
  fyo: Fyo,
  asked: Asked[],
  isForNew = false
): Promise<Map<string, StaleWhy>> {
  const out = new Map<string, StaleWhy>();
  const exempt = await exemptionStops(fyo, asked, isForNew);
  for (const [name, why] of exempt)
    out.set(stopKey({ schemaName: 'SalesInvoice', name }), why);
  for (const one of asked) {
    const why =
      (await lessLeftStop(fyo, one)) ?? (await shippedSinceStop(fyo, one));
    if (why && !out.has(stopKey(one))) out.set(stopKey(one), why);
  }
  return out;
}

/** The posting's refusal, or a decision's without `posting`. */
export const stopError = (
  ...of: Parameters<typeof exemptionStopError>
): ReturnType<typeof exemptionStopError> => {
  const [why, document, what, posting] = of;
  if (why.cause === 'SHIPPED_AFTER_CUT' && posting)
    return shippedSinceError(why, document, what, posting);
  return why.left && posting
    ? lessLeftError(why, document, what, posting)
    : exemptionStopError(...of);
};
