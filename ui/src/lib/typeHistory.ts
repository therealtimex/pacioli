/**
 * ui r149 (112b follow-up 8, issues 112 and 116): the organization types
 * the company has been since its books started, as the server's
 * get_organization_types_in_force answers (GET /api/view/organization-types):
 * whether any of them had Circular 133's DNN statements (`dnnForms`) or
 * books (`dnnBooks`). The menu's Statutory forms link stays for a
 * household business while an earlier type had DNN forms, which it still
 * reads for those years by the period (asOf).
 *
 * Kept by company id, so a company switched to never reads another's;
 * null while not read (or not readable): the link follows today's type.
 */
import { reactive } from 'vue';

export interface TypeStretch {
  organizationType: string | null;
  from: string;
  to: string | null;
  dnnForms: boolean;
  dnnBooks: boolean;
}
export interface TypesInForce {
  booksStart: string;
  today: string;
  types: TypeStretch[];
  dnnForms: boolean;
  dnnBooks: boolean;
}

export const typeHistory = reactive<{
  companyId: string | null;
  types: TypesInForce | null;
}>({ companyId: null, types: null });

/** The history for `companyId`, or null when it isn't the one read. */
export function typesFor(companyId: string | null | undefined) {
  return companyId && typeHistory.companyId === companyId
    ? typeHistory.types
    : null;
}

/**
 * Read the history for `companyId` (once per company); a failed read
 * leaves it unknown. `read` is the view call (mocked in specs).
 */
export async function loadTypeHistory(
  companyId: string,
  read: () => Promise<{ organizationTypes: TypesInForce }>
): Promise<void> {
  if (typeHistory.companyId === companyId && typeHistory.types) return;
  try {
    const out = (await read()).organizationTypes;
    typeHistory.companyId = companyId;
    typeHistory.types = out;
  } catch {
    /* unknown: the menu follows today's type */
  }
}

/** Forget it (sign-out, another company). */
export function clearTypeHistory() {
  typeHistory.companyId = null;
  typeHistory.types = null;
}

/**
 * ui r151 (Product/UX, from r149): the last type earlier in the period
 * whose Circular 133 forms (`dnnForms`) or books (`dnnBooks`) the period's
 * type doesn't have: it ended inside the period, so a period ending on
 * its last day reads them. Null when none.
 */
export function earlierTypeIn(
  types: TypesInForce | null | undefined,
  period: { from: string; to: string },
  kind: 'dnnForms' | 'dnnBooks'
): (TypeStretch & { to: string }) | null {
  const s = [...(types?.types ?? [])]
    .reverse()
    .find((x) => x[kind] && x.to && x.to >= period.from && x.to < period.to);
  return s && s.to ? { ...s, to: s.to } : null;
}

/**
 * ui r154 (Product/UX r153 S4-4): the first day after `asOf` the company is
 * a household business, from its type history; null when the history is
 * unknown or has none.
 */
export function householdFromAfter(
  types: TypesInForce | null | undefined,
  asOf: string
): string | null {
  const s = (types?.types ?? []).find(
    (x) => x.organizationType === 'household' && x.from > asOf
  );
  return s?.from ?? null;
}
