/**
 * Pacioli (#112 #116, agent r191; task 112b follow-up 8): the organization
 * types in force from the day the books start to today, and whether any of
 * them had Circular 133's DNN statements or books. A company that becomes
 * micro or a household keeps reaching its earlier years' DNN reports by
 * address (task 112b v2); a page keeps its Reports link while this says
 * they were had.
 */
import { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { ACCOUNTING_BOOKS } from 'regional/books';
import { ACCOUNT_TABLE_FORMS, STATUTORY_FORMS } from 'regional/forms';
import { booksStartDate } from 'reports/statements/ledger';
import { s } from '../spec';
import { ReadTool } from '../types';
import { bookApplies } from './books';
import { formApplies } from './forms';

const isDnn = (id: string) => id.endsWith('-DNN');

export interface TypeInForce {
  organizationType: string | null;
  /** The first day of the stretch (the books' start for the first). */
  from: string;
  /** Its last day; null for the stretch in force today. */
  to: string | null;
  dnnForms: boolean;
  dnnBooks: boolean;
}

/** The calendar day before `day` (YYYY-MM-DD). */
function dayBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export async function typesInForce(fyo: Fyo): Promise<{
  booksStart: string | null;
  today: string;
  types: TypeInForce[];
  dnnForms: boolean;
  dnnBooks: boolean;
}> {
  const today = await companyToday(fyo);
  const booksStart = await booksStartDate(fyo);
  const start = booksStart && booksStart < today ? booksStart : today;
  // The days a type could change on: each change taking effect after the
  // start and by today.
  const days = [
    ...new Set(
      (await organizationTypeHistory(fyo))
        .map((h) => h.effectiveFrom)
        .filter((day) => day > start && day <= today)
    ),
  ].sort();
  const stretches: { organizationType: string | null; from: string }[] = [];
  for (const day of [start, ...days]) {
    const type = await organizationTypeOn(fyo, day);
    if (
      stretches.length &&
      stretches[stretches.length - 1].organizationType === type
    )
      continue;
    stretches.push({ organizationType: type, from: day });
  }
  const types: TypeInForce[] = [];
  for (const [i, st] of stretches.entries()) {
    const at = { type: st.organizationType };
    let dnnForms = false;
    for (const def of [...STATUTORY_FORMS, ...ACCOUNT_TABLE_FORMS]) {
      if (isDnn(def.id) && (await formApplies(fyo, def, at))) {
        dnnForms = true;
        break;
      }
    }
    let dnnBooks = false;
    for (const def of ACCOUNTING_BOOKS) {
      if (isDnn(def.id) && (await bookApplies(fyo, def, at))) {
        dnnBooks = true;
        break;
      }
    }
    const next = stretches[i + 1];
    types.push({
      organizationType: st.organizationType,
      from: st.from,
      to: next ? dayBefore(next.from) : null,
      dnnForms,
      dnnBooks,
    });
  }
  return {
    booksStart,
    today,
    types,
    dnnForms: types.some((x) => x.dnnForms),
    dnnBooks: types.some((x) => x.dnnBooks),
  };
}

export const getOrganizationTypesInForceTool: ReadTool = {
  name: 'get_organization_types_in_force',
  kind: 'read',
  description:
    "agent r191 (#112, #116): the organization types in force from the day the books start (`booksStart`, the earliest live ledger row; today when nothing is posted) to the company's today, as stretches (`types`: organizationType, from, to (null for today's), and whether Circular 133's DNN statements (`dnnForms`) and books (`dnnBooks`) apply to that type), and whether any of them had them (`dnnForms`, `dnnBooks`). A change still to come isn't in force yet and isn't listed. A company that became micro or a household still reads its earlier years' DNN reports by address (asOf / toDate in those years); list_statutory_forms and list_accounting_books with asOf say which apply on a day.",
  input: s.object({}),
  async run(ctx) {
    return typesInForce(ctx.fyo);
  },
};
