/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Issue 403: imports that filed returns had, for the specs of what is named twice. */
import { imported } from './customsPapers403';
import { Any } from './vatCompany287';
import { Company, customs } from './vatFiled403';

export const M = 1e6;
export const KINDS = ['plain', 'declared'] as const;
export type Kind = typeof KINDS[number];

/** An import whose VAT is paid on its day, and how its payment is undone. */
export async function importOf(c: Company, kind: Kind, n: number, day: string) {
  if (kind === 'plain') return customs(c, day, 10);
  await imported(c, n, day, 10);
  const slips = (await c.fyo.db.getAllRaw('CustomsSlip', {
    fields: ['name', 'slipNo'],
  })) as Any[];
  const { name } = slips.find((s) => s.slipNo === `S${n}`);
  return c.fyo.doc.getDoc('CustomsSlip', name);
}

/** All that a month names: for [38] above zero, for [37] below. */
export async function named(c: Company, period: string) {
  const { ret } = await c.read(period);
  let later = 0;
  let imports = 0;
  const words: string[] = [];
  for (const x of ret.issues as Any[]) {
    if (x.code === 'FILED_LATER')
      for (const its of x.periods as Any[])
        later += (Number(its.favour) - Number(its.against)) / M;
    else if (x.code === 'IMPORT_VAT_LEFT_OUT') imports += Number(x.amount) / M;
    else if (x.code === 'IMPORT_VAT_IN_22') {
      const more = /have (\d+\.\d\d) more of VAT/.exec(String(x.message));
      imports += (more ? -Number(more[1]) : Number(x.amount)) / M;
    } else continue;
    words.push(String(x.message));
  }
  return { later, imports, all: later + imports, words: words.join('\n') };
}
