/**
 * #21, the till's write routes (lead team-250d18e0), on the approver
 * surface (owner-run tills: the approver token, pos decision 3):
 *
 *   POST /api/till/sessions                                 open
 *   POST /api/till/sessions/:name/price                     a sale priced, nothing saved
 *   POST /api/till/sessions/:name/sales                     one sale (invoice, payments, shipment)
 *   POST /api/till/sessions/:name/sales/:invoice/discard    a sale of this session discarded
 *   POST /api/till/sessions/:name/returns                   a return of an earlier posted sale
 *   POST /api/till/sessions/:name/close-preview             the closing, nothing saved
 *   POST /api/till/sessions/:name/close                     count, closing entry, the batch
 *
 * Writes take `idempotencyKey` (tillWrites.ts). The envelope is the
 * approver surface's: `{ success: true, … }`, or `{ success: false, error,
 * code, details }` with the till's codes (TILL_CODES).
 */
import { IncomingMessage } from 'http';
import { Fyo } from 'fyo';
import { authorizeTill } from '../approverHttp';
import type { TillCredential } from '../approverHttp';
import { ownerApproverName } from '../selfApproval';
import { TillOp, actorOf, assertTillAccess } from './tillCashier';
import { composeBody } from '../spec';
import {
  closeSession,
  discardSale,
  openSession,
  previewClose,
  priceSale,
  previewReturn,
  recordReturn,
  recordSale,
  tillError,
} from './tillWrites';
import type { OwnName } from './tillWrites';

export interface TillRequest {
  method: string;
  /** The path after /api/till/sessions, split: [] for open, [name, 'sales'], … */
  parts: string[];
  body: unknown;
  headers: IncomingMessage['headers'];
}

/**
 * Issue 199: the name an approver's decision would carry: their sign-in's, or
 * the owner's as set in Settings; null when the owner set none (then the name
 * typed at the till is all there is, as at approval).
 */
async function ownName(fyo: Fyo, cred: TillCredential): Promise<OwnName> {
  if (cred.kind !== 'approver' || !cred.who) return null;
  if (cred.who.kind === 'approver')
    return { name: cred.who.fullName, shared: false };
  const name = await ownerApproverName(fyo);
  return name ? { name, shared: true } : null;
}

export async function handleTillRequest(
  request: TillRequest,
  options: { getFyo: () => Fyo | null }
): Promise<{ status: number; payload: unknown }> {
  try {
    // #65 P2 (lead r121): the approver, or a live cashier of this company
    // (P1's authorizeTill); every other credential is refused as before.
    const cred = authorizeTill(request.headers);
    if (request.method !== 'POST') {
      return {
        status: 405,
        payload: {
          success: false,
          error: 'Use POST',
          code: 'METHOD_NOT_ALLOWED',
          details: null,
        },
      };
    }
    const fyo = options.getFyo();
    if (!fyo) {
      return {
        status: 503,
        payload: {
          success: false,
          error: 'No company is open',
          code: 'SERVICE_UNAVAILABLE',
          details: null,
        },
      };
    }
    // lead r49 (NFC): names typed decomposed are composed, as for the tools.
    const body = composeBody(request.body ?? {}) as Record<string, unknown>;
    const [name, what, invoice, action] = request.parts;
    const op: TillOp | null = !name
      ? 'open'
      : what === 'price'
      ? 'price'
      : what === 'return-preview'
      ? 'return-preview'
      : what === 'sales' && !invoice
      ? 'sale'
      : what === 'sales' && invoice && action === 'discard'
      ? 'discard'
      : what === 'returns'
      ? 'return'
      : what === 'close-preview'
      ? 'close-preview'
      : what === 'close'
      ? 'close'
      : null;
    // #65 P2: a cashier in their own session only; the approver never
    // sells or takes returns in a cashier's. The actor is the server's.
    if (op) await assertTillAccess(fyo, cred, op, name ?? null);
    const actor = actorOf(cred);
    let out: Record<string, unknown>;
    if (op === 'open') out = await openSession(fyo, body, actor);
    else if (op === 'price') out = await priceSale(fyo, name, body, actor);
    else if (op === 'sale') out = await recordSale(fyo, name, body, actor);
    else if (op === 'discard')
      out = await discardSale(fyo, name, invoice, body, actor);
    else if (op === 'return') out = await recordReturn(fyo, name, body, actor);
    else if (op === 'return-preview')
      out = await previewReturn(fyo, name, body, actor);
    else if (op === 'close-preview')
      out = await previewClose(
        fyo,
        name,
        body,
        actor,
        await ownName(fyo, cred)
      );
    else if (op === 'close')
      out = await closeSession(
        fyo,
        name,
        body,
        actor,
        await ownName(fyo, cred)
      );
    else
      return {
        status: 404,
        payload: {
          success: false,
          error: 'No such till route',
          code: 'NOT_FOUND',
          details: null,
        },
      };
    return { status: 200, payload: { success: true, ...out } };
  } catch (err) {
    const e = tillError(err);
    return {
      status: e.status,
      payload: {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details,
      },
    };
  }
}
