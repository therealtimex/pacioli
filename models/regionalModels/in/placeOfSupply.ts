/**
 * Pacioli (#24, lead r12): a party's place of supply, guarded in the core.
 *
 * India's GST register (reports/in/gstRegister.ts) takes an invoice's place
 * of supply from the state of the party's billing address: the state kept
 * on the invoice when it was posted (`partyAddressSnapshot`, issue #50),
 * or, for an invoice posted before #50 (no snapshot), the address as it is
 * now. A change to that address's state, or to which address the party
 * has, would then move such an invoice to another state, or between
 * inter- and intra-state, in a return already filed. So while a party has
 * posted invoices or notes that read the live address, the change is
 * refused here, in the models' validation, whatever makes it (an agent
 * tool, a CSV import, the UI): PLACE_OF_SUPPLY_LOCKED, naming the count.
 *
 * Invoices posted with a snapshot keep their state, so they do not lock
 * the address (lead r11: "if the invoices already carry it, allow the
 * change"). This is the chosen rule (lead r14, option A): what an invoice
 * carries is what the return reads, and a business can still move.
 * LOCK_ONLY_WITHOUT_SNAPSHOT = false would lock on every posted invoice
 * instead (option B, not chosen: a party could then never move).
 *
 * Only the place of supply counts: another address field, or a state that
 * is not an Indian state either way, changes nothing and is allowed.
 * India only: the India models call this; other countries' do not.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { codeStateMap } from 'regional/in';

export const PLACE_OF_SUPPLY_LOCKED = 'PLACE_OF_SUPPLY_LOCKED';

/** Lock only on posted invoices without an address snapshot (#50). */
export const LOCK_ONLY_WITHOUT_SNAPSHOT = true;

export interface LiveAddressInvoices {
  sales: number;
  purchase: number;
}

export class PlaceOfSupplyError extends ValidationError {
  code = PLACE_OF_SUPPLY_LOCKED;
  constructor(message: string, public readonly invoices: LiveAddressInvoices) {
    super(message);
    this.name = 'PlaceOfSupplyError';
  }
}

const STATES = new Set<string>(Object.values(codeStateMap));

/** The place of supply a state gives (as Address.pos): an Indian state or none. */
export function placeOfSupplyOf(state: unknown): string | null {
  return typeof state === 'string' && STATES.has(state) ? state : null;
}

/**
 * A party's state as the register reads it: its address's, else its
 * GSTIN's (the first two digits).
 */
export function partyStateOf(
  addressState: unknown,
  gstin: unknown
): string | null {
  const code = typeof gstin === 'string' ? gstin.trim().slice(0, 2) : '';
  return placeOfSupplyOf(addressState) ?? (codeStateMap[code] || null);
}

export interface PlaceOfSupplyChange {
  party: string;
  from: string | null;
  to: string | null;
}

/**
 * The parties' posted (submitted, not cancelled) sales and purchase
 * invoices and notes whose place of supply the register reads from the
 * live address.
 */
export async function invoicesReadingLiveAddress(
  fyo: Fyo,
  parties: string[]
): Promise<LiveAddressInvoices> {
  const out: LiveAddressInvoices = { sales: 0, purchase: 0 };
  if (!parties.length) return out;
  for (const [schemaName, key] of [
    [ModelNameEnum.SalesInvoice, 'sales'],
    [ModelNameEnum.PurchaseInvoice, 'purchase'],
  ] as const) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'partyAddressSnapshot'],
      filters: { party: ['in', parties], submitted: true, cancelled: false },
    })) as { partyAddressSnapshot?: unknown }[];
    out[key] = rows.filter(
      (r) => !LOCK_ONLY_WITHOUT_SNAPSHOT || !r.partyAddressSnapshot
    ).length;
  }
  return out;
}

/**
 * Refuses (PLACE_OF_SUPPLY_LOCKED) the changes of place of supply among
 * `changes` while those parties have invoices that read it.
 */
export async function assertPlaceOfSupplyFree(
  fyo: Fyo,
  changes: PlaceOfSupplyChange[],
  what: string
): Promise<void> {
  const moved = changes.filter((c) => c.from !== c.to);
  if (!moved.length) return;
  const n = await invoicesReadingLiveAddress(
    fyo,
    moved.map((c) => c.party)
  );
  const total = n.sales + n.purchase;
  if (!total) return;
  const how = moved
    .map((c) => `${c.party} from ${c.from ?? 'none'} to ${c.to ?? 'none'}`)
    .join('; ');
  const one = total === 1;
  throw new PlaceOfSupplyError(
    `${what} would change the place of supply of ${how}, but ${total} posted invoice${
      one ? '' : 's'
    } or note${one ? '' : 's'} (${n.sales} sales, ${n.purchase} purchase) ${
      one ? 'takes its' : 'take their'
    } place of supply from it${
      LOCK_ONLY_WITHOUT_SNAPSHOT
        ? ' (posted before invoices kept their address)'
        : ''
    }: the GST returns would move ${
      one ? 'it' : 'them'
    } to another state in a period already filed. Keep this address; for supplies from the new state, create a new party with its own address.`,
    n
  );
}
