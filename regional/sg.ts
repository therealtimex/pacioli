/**
 * Pacioli (#120 SG1): Singapore's regional records.
 *
 * - The date format, dd/MM/yyyy, set whatever the chart. Upstream never
 *   applies countryInfo's `date_format`, so it is set here, as Vietnam's is
 *   (regional/vn.ts).
 *
 * The financial year is countryInfo's: 1 January to 31 December by default,
 * which setup keeps when the owner states another. ACRA: "You can choose any
 * date as your company's FYE. Common FYE dates include: 31 March, 30 June,
 * 30 September, and 31 December." (Choosing a company's financial year end,
 * acra.gov.sg, updated 29 Jan 2026.)
 *
 * The GST templates (#120 SG4) are not made yet.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const SG_DATE_FORMAT = 'dd/MM/yyyy';

export async function createSingaporeRecords(fyo: Fyo) {
  await fyo.doc
    .getDoc(ModelNameEnum.SystemSettings)
    .then((s) => s.setAndSync({ dateFormat: SG_DATE_FORMAT }));
}
