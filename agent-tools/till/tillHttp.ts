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
import { authorizeApprover } from '../approverHttp';
import { composeBody } from '../spec';
import {
  closeSession,
  discardSale,
  openSession,
  previewClose,
  priceSale,
  recordReturn,
  recordSale,
  tillError,
} from './tillWrites';

export interface TillRequest {
  method: string;
  /** The path after /api/till/sessions, split: [] for open, [name, 'sales'], … */
  parts: string[];
  body: unknown;
  headers: IncomingMessage['headers'];
}

export async function handleTillRequest(
  request: TillRequest,
  options: { getFyo: () => Fyo | null }
): Promise<{ status: number; payload: unknown }> {
  try {
    authorizeApprover(request.headers);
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
    let out: Record<string, unknown>;
    if (!name) out = await openSession(fyo, body);
    else if (what === 'price') out = await priceSale(fyo, name, body);
    else if (what === 'sales' && !invoice)
      out = await recordSale(fyo, name, body);
    else if (what === 'sales' && invoice && action === 'discard')
      out = await discardSale(fyo, name, invoice, body);
    else if (what === 'returns') out = await recordReturn(fyo, name, body);
    else if (what === 'close-preview')
      out = await previewClose(fyo, name, body);
    else if (what === 'close') out = await closeSession(fyo, name, body);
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
