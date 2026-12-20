/**
 * Issue 234, round 2 (RFC research/advisory/10 §4 I4 and §8 C7; plan
 * team/task/tz1/234/PLAN-234-r2.md A1): the trace a posting in a what-if
 * copy leaves, an `AuditRecord` of kind `WhatIfPosted`, is written only by
 * the what-if gate (server/whatif/gate.ts), and only in a copy.
 *
 * A model's write guard runs synchronously (fyo/core/dbHandler.ts
 * #guardWrite), so it can't read the copy's marker. Instead the gate opens a
 * trace permit for its Fyo after it has read the marker for that posting,
 * writes the trace, and closes it. `AuditRecord.guardWrite` refuses an
 * insert of kind `WhatIfPosted` (WHATIF_TRACE_REFUSED) unless both hold:
 * - a permit is open for this Fyo;
 * - this Fyo's posting gate is the what-if gate. A books Fyo has the
 *   approvals gate from the moment it is made (server/core.ts
 *   createServerFyo), and a gate can't be replaced (models/posting/gate.ts
 *   registerPostingGate), so a books Fyo never passes, whoever opens a
 *   permit.
 *
 * It also holds what the current copy call is (`withWhatIfCall`): the gate
 * records it in the trace, and refuses a posting in a copy made outside one.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { getPostingGate } from 'models/posting/gate';

export const WHATIF_GATE_ID = 'whatif';
export const WHATIF_TRACE_KIND = 'WhatIfPosted';
export const WHATIF_TRACE_REFUSED = 'WHATIF_TRACE_REFUSED';

export class WhatIfTraceRefusedError extends ValidationError {
  code = WHATIF_TRACE_REFUSED;
  constructor(message: string) {
    super(message);
    this.name = 'WhatIfTraceRefusedError';
  }
}

const permits = new WeakMap<Fyo, { copyId: string; path: string }>();

/** Only server/whatif/gate.ts calls this, around the trace's insert. */
export async function openTracePermit<T>(
  fyo: Fyo,
  copy: { copyId: string; path: string },
  fn: () => Promise<T>
): Promise<T> {
  if (permits.has(fyo)) throw new Error('a trace permit is open already');
  permits.set(fyo, copy);
  try {
    return await fn();
  } finally {
    permits.delete(fyo);
  }
}

/** The guard `AuditRecord.guardWrite` runs on an insert. */
export function guardTraceInsert(payload: unknown, fyo: unknown): void {
  const kind = (payload as { kind?: unknown } | undefined)?.kind;
  if (kind !== WHATIF_TRACE_KIND) return;
  const company = fyo as Fyo | undefined;
  if (
    company &&
    permits.has(company) &&
    getPostingGate(company)?.id === WHATIF_GATE_ID
  )
    return;
  throw new WhatIfTraceRefusedError(
    `Refused to write an AuditRecord of kind ${WHATIF_TRACE_KIND}: only a posting in a what-if copy leaves one, written by the copy's own gate. Nothing was written.`
  );
}

/** What the current call in a copy is: recorded in each trace. */
export interface WhatIfCall {
  action: 'post' | 'cancel';
  /** The call's input, what refresh replays. */
  input: Record<string, unknown>;
  callKey: string;
  agentId: string;
  reason: string;
}

const calls = new WeakMap<Fyo, WhatIfCall>();

export async function withWhatIfCall<T>(
  fyo: Fyo,
  call: WhatIfCall,
  fn: () => Promise<T>
): Promise<T> {
  if (calls.has(fyo)) throw new Error('a what-if call is running already');
  calls.set(fyo, call);
  try {
    return await fn();
  } finally {
    calls.delete(fyo);
  }
}

export function currentWhatIfCall(fyo: Fyo): WhatIfCall | null {
  return calls.get(fyo) ?? null;
}
