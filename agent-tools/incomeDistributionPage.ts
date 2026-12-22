/**
 * task d113 (issue 113 C7 part 2; plan team/task/d113/plan.md): what the
 * owner's Income distribution page reads, `GET
 * /api/view/income-distribution?year`. Read only.
 *
 * - `distribution`: get_income_distribution's answer for the fiscal year,
 *   or null when the year refuses (`refusal`: its code, words and, for a
 *   loss, the loss), e.g. DISTRIBUTION_LOSS.
 * - `entries`: the year's distribution entries (reference "Income
 *   distribution {year}", not cancelled), each with its latest approval
 *   and its status (task g113: a rejected one too), and
 *   `stale`: why posting would refuse a draft (DISTRIBUTION_STALE), or for
 *   a posted one what has changed in the books since (kind `changed`
 *   only). As facts, to word in the page's language.
 * - `years`: the company's fiscal years from its stated year to today's,
 *   latest first; `fiscalYear` defaults to the latest that has ended.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  distributionDifferences,
  DistributionError,
  distributionReference,
  DistributionStaleness,
  distributionStaleness,
  distributionYear,
  IncomeDistribution,
  incomeDistribution,
  previewNote,
  SplitNotKnownError,
  unitsToString,
} from 'models/cooperative/distribution';
import { saidNotSeparable } from 'models/cooperative/yearSides';
import { namedDistributions } from 'models/cooperative/yearStatements';
import { fiscalYearOf, statedFiscalYear } from 'models/fiscalYear';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { listApprovalRecords } from './approvals';
import { distributionCandidates } from './distributionEntry';
import { companyCurrency } from './helpers';
import { splitAnswers, splitInterest, splitQuestions } from './splitQuestions';
import { distributionView } from './tools/incomeDistribution';
import type {
  DistributionEntryView,
  IncomeDistributionPageView,
} from './viewTypes';

/** At most this many years in the picker. */
const YEARS_SHOWN = 10;

export type DistributionEntry = DistributionEntryView;
export type IncomeDistributionPage = IncomeDistributionPageView;

/** The fiscal years by the calendar year each starts in, latest first. */
async function fiscalYears(fyo: Fyo, today: string) {
  const current = await fiscalYearOf(fyo, today);
  const stated = await statedFiscalYear(fyo);
  const first = Number((stated?.start ?? current.start).slice(0, 4));
  const last = Number(current.start.slice(0, 4));
  const years: string[] = [];
  for (let y = last; y >= first && years.length < YEARS_SHOWN; y--)
    years.push(String(y));
  // The latest year that has ended (the one before today's); today's in a
  // company's first year.
  const withDates = [];
  for (const year of years)
    withDates.push({ year, ...(await distributionYear(fyo, year)) });
  return { years: withDates, def: years[1] ?? years[0] };
}

const splitUnsure = (stale: DistributionStaleness | null) =>
  stale?.fact.what === 'refused' &&
  ['DISTRIBUTION_NOT_KNOWN', 'DISTRIBUTION_SPLIT_CORRECTED'].includes(
    stale.fact.code
  );

async function entriesOf(
  fyo: Fyo,
  fiscalYear: string,
  figures: IncomeDistribution | null
): Promise<DistributionEntry[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      referenceNumber: distributionReference(fiscalYear),
      cancelled: false,
    },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const out: DistributionEntry[] = [];
  for (const { name } of rows) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
    const posted = !!doc.submitted;
    let stale = await distributionStaleness(doc, fiscalYear);
    // A posted entry: what has changed since matters. A year that refuses
    // now matters only when its split isn't known, or was corrected (issue
    // 265): then nobody can say that the entry matches.
    if (posted && stale?.kind !== 'changed' && !splitUnsure(stale))
      stale = null;
    let approval: DistributionEntry['approval'] = null;
    if (!posted) {
      // task g113 (d113 FU 6): the latest asked for (newest first), a
      // rejected one too; a superseded one has a newer request above it.
      const latest = (
        await listApprovalRecords(fyo, {
          schemaName: ModelNameEnum.JournalEntry,
          name,
          action: 'submit',
        })
      ).find((a) => a.status !== 'superseded');
      if (latest) approval = { id: latest.id, status: latest.status };
    }
    out.push({
      name,
      date: calendarDateString(doc.date) ?? '',
      status: posted ? 'posted' : 'draft',
      approval,
      stale,
      ...(posted
        ? {
            differences: figures
              ? (await distributionDifferences(doc, figures)).map((x) => ({
                  ...x,
                  was: unitsToString(x.was, figures.decimals),
                  now: unitsToString(x.now, figures.decimals),
                }))
              : [],
          }
        : {}),
    });
  }
  // Issue 265: the accountant's entry the owner named, while it stands.
  for (const n of await namedDistributions(fyo, fiscalYear)) {
    if (n.lapsed) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, n.entry);
    out.push({
      name: n.entry,
      date: calendarDateString(doc.date) ?? '',
      status: 'posted',
      approval: null,
      stale: null,
      named: { change: n.change, by: n.approverId, reason: n.reason },
    });
  }
  return out;
}

export async function incomeDistributionPage(
  fyo: Fyo,
  year?: string
): Promise<IncomeDistributionPage> {
  const today = await companyToday(fyo);
  const { years, def } = await fiscalYears(fyo, today);
  const fiscalYear = year ?? def;
  const { fromDate, toDate } = await distributionYear(fyo, fiscalYear);
  let distribution: IncomeDistributionPage['distribution'] = null;
  let refusal: IncomeDistributionPage['refusal'] = null;
  let figures: IncomeDistribution | null = null;
  let notKnown: SplitNotKnownError | null = null;
  try {
    figures = await incomeDistribution(fyo, fiscalYear);
    distribution = distributionView(
      figures
    ) as IncomeDistributionPage['distribution'];
  } catch (e) {
    if (!(e instanceof DistributionError)) throw e;
    if (e instanceof SplitNotKnownError) notKnown = e;
    const loss = (e.more as Record<string, unknown> | undefined)?.loss;
    refusal = {
      code: e.code,
      message: e.message.replace(/ Nothing was drafted\.$/, ''),
      ...(typeof loss === 'string' ? { loss } : {}),
    };
  }
  const notSeparable = await saidNotSeparable(fyo, fiscalYear);
  const entries = await entriesOf(fyo, fiscalYear, figures);
  // Issue 265: a year with a distribution isn't asked.
  const dated = { fiscalYear, fromDate, toDate };
  const asked = !entries.length;
  const questions =
    asked && notKnown ? await splitQuestions(fyo, dated, notKnown) : null;
  return {
    fiscalYear,
    fromDate,
    toDate,
    years: years.some((y) => y.year === fiscalYear)
      ? years
      : [{ year: fiscalYear, fromDate, toDate }, ...years],
    inProgress: toDate >= today,
    currency: companyCurrency(fyo),
    note: previewNote(notSeparable),
    notSeparable,
    distribution,
    refusal,
    entries,
    questions,
    interest: asked
      ? await splitInterest(fyo, fiscalYear, notKnown?.year ?? figures)
      : null,
    answers: await splitAnswers(fyo, dated, [
      ...(questions?.management?.moved ? (['management-basis'] as const) : []),
      ...(questions?.tax?.moved ? (['tax'] as const) : []),
    ]),
    candidates: entries.some((e) => e.status === 'posted')
      ? []
      : await distributionCandidates(fyo, toDate),
  };
}
