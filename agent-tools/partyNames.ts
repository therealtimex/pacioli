/**
 * #13 (lead's rule after verifier-2's r24 note 2): party names are the keys
 * the books use, so no two may differ only in letter case, spaces or
 * compatibility forms. "Taken Co" next to "taken co" would split one
 * customer's receivable in two, as account codes would (#7).
 *
 * Names compare by principalKey (#11): NFKC, Unicode format characters
 * dropped, trimmed, spaces collapsed, letter case folded. A name is taken
 * when it equals an existing party's, or an open lead's (a lead converts to
 * a party of its own name).
 */
import { Fyo } from 'fyo';
import { principalKey } from './selfApproval';

export interface NameHolder {
  schemaName: 'Party' | 'Lead';
  name: string;
  role?: string;
  status?: string;
}

/** The party or open lead whose name equals `name` by principalKey, or null. */
export async function partyNameTakenBy(
  fyo: Fyo,
  name: string,
  options: { exceptLead?: string } = {}
): Promise<NameHolder | null> {
  const key = principalKey(name);
  const parties = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'role'],
  })) as { name: string; role: string }[];
  const party = parties.find((p) => principalKey(p.name) === key);
  if (party) {
    return { schemaName: 'Party', name: party.name, role: party.role };
  }
  if (!fyo.schemaMap.Lead) return null;
  const leads = (await fyo.db.getAllRaw('Lead', {
    fields: ['name', 'status'],
  })) as { name: string; status: string | null }[];
  const lead = leads.find(
    (l) =>
      l.name !== options.exceptLead &&
      l.status !== 'Converted' &&
      principalKey(l.name) === key
  );
  return lead
    ? { schemaName: 'Lead', name: lead.name, status: lead.status || 'Open' }
    : null;
}

/** The CONFLICT message for a name `holder` already has. */
export function nameTakenMessage(name: string, holder: NameHolder): string {
  const what = holder.schemaName === 'Party' ? 'party' : 'lead';
  const same =
    holder.name === name.trim()
      ? ''
      : ` ("${holder.name}": names are compared ignoring letter case and extra spaces)`;
  return `A ${what} named "${name.trim()}" already exists${same}`;
}
