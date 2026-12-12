/**
 * Pacioli (#111 P5, core2 r185): a Vietnamese company's year filings, the
 * CIT finalization and the audited financial statements, recorded by the
 * approver only (POST /api/approvals/settings `annualFiling`, recorded as
 * an approver action, as investment values are). An agent never records
 * one. Pacioli never files: the owner records the day it was filed. A
 * later record for the same filing is a correction (the earlier stays in
 * the history). Words: Product/UX words-core2-r185 W4/W5 with their S4s.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  ANNUAL_FILING,
  FILING_WORDS,
  filingsOf,
  FilingKind,
  fiscalYearEndingIn,
  filingIs,
} from 'models/regionalModels/vn/profitRemittance';
import { fieldError } from './errors';
import { dateFromISO } from './money';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was saved.';
const addDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export interface AnnualFilingInput {
  year: string;
  filing: FilingKind;
  filedOn: string;
}

export async function setAnnualFiling(
  fyo: Fyo,
  input: AnnualFilingInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  year: string;
  filing: FilingKind;
  filedOn: string;
  before: string | null;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn')
    throw fieldError(
      'annualFiling',
      `Filings are recorded for a Vietnamese company only. ${NOTHING}`
    );
  const year = input.year.trim();
  if (!/^\d{4}$/.test(year))
    throw fieldError(
      'annualFiling.year',
      `"${year}" isn't a year: give it as YYYY, e.g. 2026. ${NOTHING}`
    );
  const today = await companyToday(fyo);
  const fy = await fiscalYearEndingIn(fyo, year);
  if (!fy)
    throw fieldError(
      'annualFiling.year',
      `No fiscal year of this company ends in ${year}. ${NOTHING}`
    );
  if (fy.end >= today)
    throw fieldError(
      'annualFiling.year',
      `${year} hasn't ended, so nothing for it can be filed yet. ${NOTHING}`
    );
  if (input.filedOn > today)
    throw fieldError(
      'annualFiling.filedOn',
      `${input.filedOn} is after today, so it can't be recorded as filed yet. ${NOTHING}`
    );
  if (input.filedOn <= fy.end)
    throw fieldError(
      'annualFiling.filedOn',
      `${year} ends on ${fy.end}, so its filing must be dated ${addDay(
        fy.end
      )} or later. ${NOTHING}`
    );
  const what = `the ${year} ${FILING_WORDS[input.filing]}`;
  const prev = (await filingsOf(fyo, year))[input.filing]?.filedOn ?? null;
  if (prev === input.filedOn)
    return {
      year,
      filing: input.filing,
      filedOn: input.filedOn,
      before: prev,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${what} ${filingIs(
        input.filing
      )} already recorded as filed on ${prev}.`,
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_annual_filing',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        year,
        filing: input.filing,
        filedOn: input.filedOn,
        before: prev,
      },
    });
    await fyo.doc
      .getNewDoc(ANNUAL_FILING, {
        year,
        filing: input.filing,
        filedOn: dateFromISO(input.filedOn),
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    year,
    filing: input.filing,
    filedOn: input.filedOn,
    before: prev,
    changed: true,
    actionId,
    words: prev
      ? `Corrected: ${what} ${filingIs(
          input.filing
        )} now recorded as filed on ${
          input.filedOn
        } (it was ${prev}). Recorded as ${actionId}.`
      : `Recorded: ${what}, filed on ${input.filedOn}. Recorded as ${actionId}.`,
  };
}

/** Settings: the filings by year, newest year first (Vietnam only). */
export async function annualFilingSettings(
  fyo: Fyo
): Promise<Record<string, unknown>> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return {};
  const rows = (await fyo.db.getAllRaw(ANNUAL_FILING, {
    fields: ['year'],
  })) as { year: string }[];
  const years = [...new Set(rows.map((r) => String(r.year)))].sort().reverse();
  const out: Record<string, unknown> = {};
  for (const y of years) out[y] = await filingsOf(fyo, y);
  return { annualFilings: out };
}
