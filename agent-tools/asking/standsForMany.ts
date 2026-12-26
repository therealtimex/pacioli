/**
 * Issue 310: a customer whom a till uses stands for many people, so nobody is
 * asked about "their" documents: those are other people's too. Also when a
 * till had it before, as far as the record of the tills' settings says so.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export async function tillCustomers(fyo: Fyo): Promise<Set<string>> {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && v) out.add(v);
  };
  const [byDefault] = await fyo.db.getSingleValues({
    fieldname: 'posCustomer',
    parent: ModelNameEnum.Defaults,
  });
  add(byDefault?.value);
  for (const p of await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
    fields: ['posCustomer'],
  }))
    add(p.posCustomer);
  for (const r of await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['before', 'after'],
    filters: {
      kind: 'SettingChanged',
      targetType: ModelNameEnum.POSProfile,
    },
  }))
    for (const side of [r.before, r.after]) add(customerIn(side));
  return out;
}

function customerIn(side: unknown): unknown {
  try {
    return (JSON.parse(String(side)) as { customer?: unknown } | null)
      ?.customer;
  } catch {
    return null;
  }
}
