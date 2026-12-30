<script setup lang="ts">
/**
 * Issue 247 (task st247): Settings' Active company tab, the owner's: this
 * was pages/Settings.vue, moved here unchanged but for the page's header
 * (pages/Settings.vue has it, with the tabs), a link's row kept through a
 * failed first read and its Try again, and hasEdits() for the page's
 * reload guard. pages/Settings.vue mounts it for the owner only, so no one
 * else's sign-in reads the company's settings.
 *
 * #11: the approval settings and their action log.
 *
 * "Require a second approver" (AccountingSettings.requireSecondApprover, off
 * by default): when on, nobody approves a draft they made in the UI; someone
 * else must. Changing it is an approver action: the signed-in Human, with a
 * required reason and a confirmation, through POST /api/approvals/settings
 * (approver token only; agents cannot change it). The core records it
 * (ApproverAction, APA-…), and the log below lists every change.
 *
 * #53: the purchase order sign-off threshold, beside it, the same way: an
 * amount in the company currency (a purchase order above it needs a Human's
 * approval to be confirmed; 0: every one with a positive total), or cleared
 * (null: none needs one).
 *
 * #84: the company's time zone, the same way: shown with where it came from
 * (picked, the country's, or UTC for want of one), set to an IANA name, or
 * back to the country's (null). The server checks the name and says why it
 * refuses one; those words are shown as they come. Once changed, every
 * time on the pages follows it (the session's company and company view are
 * updated).
 *
 * ui r135 (Product/UX's S3s and S4s on #84 P2):
 * - A country with no single zone (its `countryTimeZones`, core-dev-2 r105): "Go
 *   back to UTC", saying why, instead of "Use the country's"; the fallback
 *   line names the country and its case.
 * - A refused name stays under the field after Go back, with the server's
 *   words from the quoted name on, and the field takes focus.
 * - This computer's zone in one tap, when it isn't the company's; a typed
 *   place ("los angeles") is read as the list's name before the
 *   confirmation, which shows the list's spelling; the country's zones are
 *   listed first.
 * - `?focus=zone` (Home's "Pick the time zone") scrolls to this card and
 *   puts focus on its field.
 * - The log words every action, not only the three settings.
 *
 * task set3 (issue 142; Product/UX's settings audit §2, sketch answer):
 * the page in nine groups, every setting a SettingsRow: Company; Tax;
 * Owners and members; Approvals; Selling; Stock; Accounts Pacioli posts
 * to; Your agent and people; Approver actions. The agent's choices are
 * read only, from GET /api/view/settings. Second approver and the
 * purchase order sign-off are change rows whose Save opens the same
 * confirmation (Q3: Cancel or Esc goes back to the open row; Yes saves it).
 *
 * ui r136 (Product/UX on r135):
 * - A name is checked against the list before the confirmation (S3 1): a
 *   place, an older name or an alias the browser reads ("US/Pacific") is
 *   confirmed as the list's name; one nothing matches, or an offset
 *   ("GMT+7"), is said at the field in the page's language and nothing
 *   opens. The server's refusal stays for what the page can't foresee.
 * - "has several time zones" when the country lists more than one, the
 *   country named in the page's language (S4 1, S4 2); no "Go back to
 *   UTC" while the zone is UTC (S4 3); a missing reason takes focus (S4 4).
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { SETTINGS_FOCUS_KEYS, SETTINGS_SECTIONS } from '../lib/deviceSettings';
import { useRoute } from 'vue-router';
import {
  ApiError,
  isTokenRefusal,
  ownRefusal,
  type ApprovalSettings,
  type ApproverAction,
  type AssociationSettings,
  type MicroTaxGroupSettings,
  type OrganizationTypeRequest,
  type SElectionFrom,
  type SCorpStatedFigures,
  type PartnersSettings,
  type CooperativeSettings,
  type ShareholdingSettings,
  type HouseholdTaxStatusCorrectable,
} from '../lib/api';
import { refusalText } from '../lib/ownDraft';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { plain } from '../lib/ownerWords';
import SCorpCard from './SCorpCard.vue';
import { allocationMatters } from '../lib/partners';
import {
  aaaFirstYear,
  keepsShareholders,
  shareholdersFirstDay,
} from '../lib/sCorp';
import PartnersCard from './PartnersCard.vue';
import CoopCharterCard from './CoopCharterCard.vue';
import CardClearingRow from './CardClearingRow.vue';
import AssociationRows from './AssociationRows.vue';
import EInvoiceRow from './EInvoiceRow.vue';
import type { EInvoiceSettings } from '../lib/einvoiceSettings';
import CompanyGroup from './CompanyGroup.vue';
import TaxGroup from './TaxGroup.vue';
import CovenantsGroup from './CovenantsGroup.vue';
import type { CovenantSet } from '../lib/covenants';
import DraftsForRow from './DraftsForRow.vue';
import BackupsGroup from './BackupsGroup.vue';
import SettingsAgentGroups from './SettingsAgentGroups.vue';
import CompanyFileGroup from './CompanyFileGroup.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import type { SettingsView } from '../../../agent-tools/viewTypes';
import type { Credential } from '../lib/credentials';
import {
  charterLine,
  aaaLine,
  allocationsLine,
  partnersLine,
  shareholdersLine,
} from '../lib/settingsSummary';
import SettingsRow from './ui/SettingsRow.vue';
import { provideSettingsRows } from '../lib/settingsRows';
import { provideUnsavedEdits } from '../lib/unsavedEdits';
import { approverActionWords } from '../lib/approverLog';
import { companyLogWords } from '../lib/companyProfile';
import type { CompanyProfile } from '../lib/companyProfile';
import {
  thresholdWords as thresholdWordsIn,
  zoneState as zoneStateIn,
} from '../lib/settingsWords';
import { sgLogWords } from '../lib/sgIdentifiers';
import type { SgIdentifiers } from '../lib/sgIdentifiers';
import { groupWordsIn } from '../lib/accountingBooks';
import { amt, day, num, today, whenBare, zoned } from '../lib/format';
import {
  computerZone,
  countryZoneCase,
  readZone,
  sameZone,
  zoneChoices,
  zoneReadKey,
  zoneRefusal,
  zoneWords,
} from '../lib/zone';
import { countryName } from '../lib/countryName';
import {
  chartChange,
  PRIVATE_FOUNDATION,
  typeBrings,
  typeInSentence,
  typeOptionText,
  typesLater,
  typeWords,
} from '../lib/organizationType';
import { availableFirst } from '../lib/setup';
import type { OrganizationTypeOption } from '../lib/setup';
import Select from './ui/Select.vue';
import { currencyDecimals, toUnits } from '../lib/money';
import { typedIssue, typedValue } from '../lib/typedNumber';
import type { TypedIssue } from '../lib/typedNumber';
import TypedNumber from './TypedNumber.vue';
import { api, handleError, token } from '../lib/useApi';
import { focusAfter } from '../lib/focusHeading';
import Alert from './ui/Alert.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import StateBlock from './ui/StateBlock.vue';
import { errorWords } from '../lib/pageState';

const current = ref<boolean | null>(null);
/** ui r186 (core r138): an association's kind; absent for another company. */
const association = ref<AssociationSettings | null>(null);
/** #53: the sign-off threshold now (null: none set). */
const threshold = ref<string | null>(null);
const thAmount = ref('');
const thReason = ref('');
const thIssue = ref<TypedIssue | null>(null);
/** #84: the company's time zone now, and where it came from. */
const tz = ref<{
  timeZone: string;
  timeZoneSource: 'set' | 'country' | 'fallback';
} | null>(null);
const tzName = ref('');
const tzReason = ref('');
/** ui r136: the field's words when the page can't take the name (none, or not one it knows). */
const tzIssue = ref('');
const tzReasonMissing = ref(false);
/** ui r135 (S3 3): the server's refusal of the last name sent, kept at the field. */
const tzRefused = ref('');
/** The field's list: the country's zones first (r105), then every zone. */
const tzChoices = computed(() => zoneChoices(session.companyView?.countryTimeZones));
/** The company's country, in the page's language (r136 S4 2), and whether it gives a zone (null: not known). */
const country = computed(() =>
  countryName(session.companyView?.country ?? '', session.lang)
);
const countryCase = computed(() =>
  countryZoneCase(session.companyView?.countryTimeZones)
);
/** "Use the country's" goes back to UTC: the country gives no zone. */
const backToUtc = computed(
  () => countryCase.value === 'several' || countryCase.value === 'none'
);
/** ui r136 (S4 3): "Go back to UTC" changes nothing while the zone is UTC: not offered. */
const offerCountry = computed(
  () =>
    tz.value?.timeZoneSource === 'set' &&
    !(backToUtc.value && sameZone(tz.value.timeZone, 'UTC'))
);
/** ui r135 (S3 5.1): this computer's zone, offered when it isn't the company's. */
const computer = computerZone();
const offerComputer = computed(
  () => !!tz.value && !sameZone(computer, tz.value.timeZone)
);
/**
 * issue 107/98 (core r95): the organization's type (null: none yet) and the
 * country's list ([]: no card); the type picked, and the reason.
 */
const orgType = ref<string | null>(null);
const orgTypes = ref<OrganizationTypeOption[]>([]);
const otNew = ref('');
/**
 * tools r144 (issue 116): a change into or out of micro waiting for its day (a
 * fiscal year's start), from the settings' `organizationTypeChange`; null
 * when none waits.
 */
const otHeld = ref<{ value: string; effectiveFrom: string } | null>(null);
/**
 * tools r144b (issue 116, Product/UX S2 on r144): a micro-enterprise's tax group
 * (the settings' `microTaxGroup`: today's, or from the day micro takes
 * effect), set on this card by the owner (MicroTaxGroupForm).
 */
const microGroup = ref<MicroTaxGroupSettings | null>(null);
/** tools r146: the day a change into or out of micro would take effect. */
const microChangeFrom = ref<string | null>(null);
// verifier-2 r146 S2-1: today's fiscal year's start, from the server (the
// company view's is the setup year's, never rolled forward).
const thisYearStart = ref<string | null>(null);
/**
 * ui r155b (issue 101, tools r152b; Product/UX r152b S3-1): an S election
 * takes effect from the first day of a tax year (IRC §1362(b)), so a change
 * into S corporation is recorded from this fiscal year's start or the
 * next's, as the owner chooses: the two days the server gives
 * (`sElectionFrom`), null where S corporation isn't a type.
 */
const S_CORP = 's-corp';
/**
 * ui r156 (issue 101 part 4a): an S corporation's shareholders and the
 * figures Form 1120-S takes from the owner (SCorpCard), from the
 * settings; null before the first. The card shows for an S corporation,
 * one with an S election held (from its day), or one with rows.
 */
const shareholding = ref<ShareholdingSettings | null>(null);
const sCorpFigures = ref<SCorpStatedFigures | null>(null);
/**
 * ui r162 (issue 100 P5): a partnership's partners; null unless the server
 * sends them (a partnership today, or one with partner rows): no card.
 */
const partners = ref<PartnersSettings | null>(null);
/**
 * task k113 (issue 113 C7): a cooperative's charter and members; null
 * unless the server sends them (a cooperative, or one with rows): no cards.
 */
const cooperative = ref<CooperativeSettings | null>(null);
/**
 * ui r158 (issue 114, agent r205): a Vietnamese company's e-invoice template
 * and series; null outside Vietnam (no card).
 */
const einvoice = ref<EInvoiceSettings | null>(null);
/** issue 120 SG5: a Singapore company's UEN and GST number; null otherwise. */
const sgIds = ref<SgIdentifiers | null>(null);
/** task set1 (issue 129): what the company is (null from an older server). */
const company = ref<CompanyProfile | null>(null);
/** task set3: the agent's choices (null: not read, an older server). */
const view = ref<SettingsView | null>(null);
/** Issue 361: before it is turned on the folder has to be copied. */
const recordIsOff = ref(false);
async function readRecordIsOff(tk: string): Promise<boolean> {
  try {
    return (await api.booksChanged(tk)).booksCheck.state !== 'on';
  } catch {
    // Then the line says what it is for, and the page says the rest.
    return false;
  }
}
/** Issue 413: only a company with such notes from Frappe Books has the row. */
const hasNoteTotals = ref(false);
async function readNoteTotals(tk: string): Promise<boolean> {
  try {
    return (await api.noteTotals(tk)).notes.length > 0;
  } catch {
    return false;
  }
}
/** Issue 416: the same for open amounts from Frappe Books. */
const hasOpenAmounts = ref(false);
async function readOpenAmounts(tk: string): Promise<boolean> {
  try {
    return (await api.openAmounts(tk)).invoices.length > 0;
  } catch {
    return false;
  }
}
/** task set3: the drafts-for row's choices (the owner's sign-ins). */
const credentials = ref<Credential[]>([]);
const draftsFor = ref<string | null | undefined>(undefined);
const ownerName = ref<string | null>(null);
const household = ref<{
  status: string | null;
  effectiveFrom: string | null;
  correctable?: HouseholdTaxStatusCorrectable | null;
} | null>(null);
const citChoices = ref<ApprovalSettings['citReturnChoices'] | null>(null);
const taxDep = ref<ApprovalSettings['taxDepreciation'] | null>(null);
/** Issue 258: the 8 % VAT rate and what is on it (Vietnam). */
const vatCut = ref<ApprovalSettings['vatCut'] | null>(null);
/** Issue 287: the VAT method, and what the last change of it leaves. */
const vatMethod = ref<ApprovalSettings['vatMethod'] | null>(null);
const inputVatChange = ref<ApprovalSettings['inputVatChange'] | null>(null);
/** issue 120 (task cs1): Singapore's Form C-S lists (null: not Singapore). */
const sgCit = ref<{
  lists: NonNullable<ApprovalSettings['sgCitChoices']>;
  savedOn: ApprovalSettings['sgCitChoicesSavedOn'] | null;
} | null>(null);
/** Issue 241: every lender's covenants (an empty list: none saved). */
const covenantSets = ref<CovenantSet[]>([]);
const taxGroup = ref<{
  openStatus(): void;
  openGroup(): void;
  openMethod(): void;
} | null>(null);
const draftsRow = ref<{ start(): void } | null>(null);
const cardRow = ref<{ start(): void } | null>(null);
const einvRow = ref<{ start(): void } | null>(null);
/** task set3 P3: an association's kind and late-fee rows. */
const associationRows = ref<{
  openKind(): void;
  openLateFee(): void;
} | null>(null);
/** "You (Name) and 2 named approvers", or only you (task set3). */
const whoApproves = computed(() => {
  const name = ownerName.value || t('settings.who.owner');
  const n = view.value?.approvals.namedApprovers ?? 0;
  return n > 0
    ? tn('settings.who.value', n, { name })
    : t('settings.who.onlyYou', { name });
});
/**
 * S2-2: the CIT return's choices only where the menu shows the CIT page
 * (Vietnam, not a household: a household files no CIT).
 */
const citShown = computed(() =>
  citChoices.value && orgType.value !== 'household' ? citChoices.value : null
);
/** The page's rows open one at a time, across its groups (G3 S7). */
const settingsRows = provideSettingsRows();
/** Issue 247: its forms that aren't rows (registers, charter) as well. */
const forms = provideUnsavedEdits();
const companyGroup = ref<{ openTax(): void } | null>(null);
const zoneRow = ref<{ start(): void } | null>(null);
const typeRow = ref<{ start(): void } | null>(null);
/** task set1: the time zone row's "the country's zone" choice. */
const tzUseCountry = ref(false);
/** A row's error: its own check's, or the confirmation's refusal. */
type RowKind = 'zone' | 'orgType' | 'second' | 'threshold';
const rowChecks = ref<Record<RowKind, string>>({
  zone: '',
  orgType: '',
  second: '',
  threshold: '',
});
function rowError(kind: RowKind): string {
  if (rowChecks.value[kind]) return rowChecks.value[kind];
  // task set3 (Q3): second approver's and the sign-off's refusal is said in
  // their row, not in the confirmation (closed on a refusal).
  if (kind === 'second' || kind === 'threshold')
    return pending.value.kind === kind ? rowRefused.value : '';
  return pending.value.kind === kind ? sendError.value : '';
}
/** task set3: what a second-approver or sign-off save said (the row's Saved). */
const rowSaved = ref<{ second: string; threshold: string }>({
  second: '',
  threshold: '',
});
/** task set3 (Q3): the refusal of a row whose confirmation then closed. */
const rowRefused = ref('');
/* ---- task set3 (Q3): Second approver, a change row (On / Off radios) ---- */
const secondNew = ref<boolean | null>(null);
function openSecondRow() {
  secondNew.value = current.value;
  rowChecks.value.second = '';
  rowSaved.value.second = '';
  if (pending.value.kind === 'second') rowRefused.value = '';
}
function saveSecondRow(why: string) {
  rowChecks.value.second = '';
  rowRefused.value = '';
  // No confirmation when nothing changes: the row says so.
  if (secondNew.value === current.value) {
    rowChecks.value.second = t('settings.second.same');
    return;
  }
  reason.value = why;
  ask();
}
/* ---- task set3 (Q3, S3-2): the sign-off, none or above an amount ---- */
const thMode = ref<'none' | 'above'>('none');
function openThresholdRow() {
  thMode.value = threshold.value === null ? 'none' : 'above';
  thAmount.value = threshold.value ?? '';
  thIssue.value = null;
  rowChecks.value.threshold = '';
  rowSaved.value.threshold = '';
  if (pending.value.kind === 'threshold') rowRefused.value = '';
}
async function saveThresholdRow(why: string) {
  rowChecks.value.threshold = '';
  rowRefused.value = '';
  thReason.value = why;
  const clear = thMode.value === 'none';
  if (clear && threshold.value === null) {
    rowChecks.value.threshold = t('settings.threshold.same');
    return;
  }
  askThreshold(clear);
  // A wrong amount is said at its field, which takes focus.
  if (thIssue.value) await focusAfter('#threshold-amount');
}
const thresholdDirty = computed(() =>
  thMode.value === 'none'
    ? threshold.value !== null
    : thAmount.value.trim() !== (threshold.value ?? '')
);
function openZoneRow() {
  tzName.value = '';
  tzIssue.value = '';
  tzRefused.value = '';
  tzUseCountry.value = false;
  rowChecks.value.zone = '';
  if (pending.value.kind === 'zone') sendError.value = '';
}
function chooseCountryZone() {
  tzUseCountry.value = true;
  tzName.value = '';
  tzIssue.value = '';
  tzRefused.value = '';
}
/** The row's Save: its reason, then the card's own check and confirmation. */
async function saveZoneRow(reason: string) {
  rowChecks.value.zone = '';
  tzReason.value = reason;
  // A name the list doesn't have is said at the field, which takes focus.
  await askZone(tzUseCountry.value);
}
function openTypeRow() {
  otNew.value = orgType.value ?? orgTypes.value.find((x) => x.available)?.value ?? '';
  otSFrom.value = '';
  otSFromMissing.value = false;
  rowChecks.value.orgType = '';
  if (pending.value.kind === 'orgType') sendError.value = '';
}
async function saveTypeRow(reason: string) {
  rowChecks.value.orgType = '';
  otReason.value = reason;
  if (!otNew.value || (otNew.value === orgType.value && !otHeld.value)) {
    rowChecks.value.orgType = t('company.orgType.pickAnother');
    return;
  }
  if (otSElectionHeld.value) {
    rowChecks.value.orgType = otWhat.value;
    return;
  }
  // A missing "from" day is said at its field, which takes focus.
  await askType();
}
/** task set5: the shared tests (lib/sCorp), as the Shareholders page reads. */
const sCorpPart = computed(() => ({
  organizationType: orgType.value,
  organizationTypeChange: otHeld.value,
  shareholding: shareholding.value,
  sCorpStatedFigures: sCorpFigures.value,
}));
const sCorpCard = computed(() => keepsShareholders(sCorpPart.value));
const sCorpFirstDay = computed(() =>
  shareholdersFirstDay(sCorpPart.value, today())
);
/** The year the opening AAA form starts on (lib/sCorp aaaFirstYear). */
const sCorpFirstYear = computed(() => aaaFirstYear(sCorpPart.value, today()));
/** task set5: what the opening AAA and allocation rows say is stated. */
const aaaRowValue = computed(() =>
  aaaLine(
    sCorpFigures.value,
    t,
    (iso) => day(iso),
    (v) => amt(v),
    tn
  )
);
const allocRowValue = computed(() =>
  allocationsLine(
    partners.value,
    session.companyView?.fiscalYearStart,
    t,
    (iso) => day(iso)
  )
);
const sElection = ref<{ thisFiscalYear: string; nextFiscalYear: string } | null>(
  null
);
const otSFrom = ref<SElectionFrom | ''>('');
const otSFromMissing = ref(false);
function pickSFrom(v: SElectionFrom) {
  otSFrom.value = v;
  otSFromMissing.value = false;
}
/**
 * The day is asked for a change into S corporation, and only while no
 * change waits: with one held, choosing it again changes nothing, and
 * choosing today's type takes it back (the server's order).
 */
function sElectionTo(next: string): boolean {
  return (
    next === S_CORP &&
    orgType.value !== S_CORP &&
    otHeld.value === null &&
    sElection.value !== null
  );
}
/**
 * ui r181 (issue 105, tools 105-1; Product/UX 105-1 S2): a change into
 * private foundation, or out of it to a type on the same chart (the
 * nonprofit), starts on a fiscal year's first day, this one's or the
 * next's, as the owner chooses: the S election's way, with the server's
 * two days (`foundationFrom`). Only while no change waits.
 */
const foundationDays = ref<{
  thisFiscalYear: string;
  nextFiscalYear: string;
} | null>(null);
function foundationTo(next: string): 'into' | 'out' | null {
  if (!foundationDays.value || otHeld.value !== null) return null;
  if (!next || next === orgType.value) return null;
  if (next === PRIVATE_FOUNDATION) return 'into';
  if (
    orgType.value === PRIVATE_FOUNDATION &&
    chartChange(orgType.value, next, orgTypes.value)?.key ===
      'settings.orgType.chartStays'
  )
    return 'out';
  return null;
}
/** A change whose day the owner chooses: an S election or a foundation's. */
function yearStartTo(next: string): boolean {
  return sElectionTo(next) || foundationTo(next) !== null;
}
/** The two days for the change chosen; null for a change without a choice. */
function yearDaysFor(next: string) {
  return sElectionTo(next)
    ? sElection.value
    : foundationTo(next)
    ? foundationDays.value
    : null;
}
const otSElection = computed(
  () => otCanChange.value && yearStartTo(otNew.value)
);
const otYearDays = computed(() =>
  otCanChange.value ? yearDaysFor(otNew.value) : null
);
/** issue 105 (Product/UX words-105 A5): the gap, said once on the card. */
const otNotCoveredHere = computed(
  () =>
    otCanChange.value &&
    otNew.value === PRIVATE_FOUNDATION &&
    orgType.value !== PRIVATE_FOUNDATION
);
const otNotCoveredState = computed(
  () =>
    !otNotCoveredHere.value &&
    (orgType.value === PRIVATE_FOUNDATION ||
      otHeld.value?.value === PRIVATE_FOUNDATION)
);
/** The day the owner chose, in words for the confirmation; '' for none. */
const otSElectionWords = computed(() => {
  const p = pending.value;
  if (p.kind !== 'orgType' || !otSFrom.value) return '';
  // ui r181 (Product/UX words-105 A2): a foundation's change, by name.
  const fdays = foundationTo(p.value) ? foundationDays.value : null;
  if (fdays)
    return otSFrom.value === 'thisFiscalYear'
      ? t('settings.orgType.confirmFoundationThisYear', {
          type: typeInSentence(p.value, t),
          date: fdays.thisFiscalYear,
        })
      : t('settings.orgType.confirmFoundationNextYear', {
          type: typeInSentence(p.value, t),
          date: fdays.nextFiscalYear,
          now: typeInSentence(orgType.value, t),
        });
  const days = sElection.value;
  if (!sElectionTo(p.value) || !days) return '';
  return otSFrom.value === 'thisFiscalYear'
    ? t('settings.orgType.confirmSElectionThisYear', {
        date: days.thisFiscalYear,
      })
    : t('settings.orgType.confirmSElectionNextYear', {
        date: days.nextFiscalYear,
        now: typeLabel(orgType.value),
      });
});
/**
 * tools r144b (Product/UX S3 1): a change into or out of micro waits for a
 * fiscal year's start; the confirmation says which, before "Yes".
 */
const otWaits = computed(() => {
  const p = pending.value;
  if (p.kind !== 'orgType' || p.value === orgType.value) return '';
  if (p.value !== 'micro' && orgType.value !== 'micro') return '';
  // tools r146 (Product/UX S4 on r144b): the one day that applies, as the
  // server works it out (posted this fiscal year or not). verifier-2 r146
  // S2-1: "this year" is the server's, not the company view's setup year;
  // r144b's two-day line read that one, so it's gone.
  return microWaitWords();
});
/**
 * ui r153 (the bookkeeper's v0.4.10 check; Product/UX r153 S3): a change
 * into a household business takes effect today, and Circular 133's books
 * and forms stop for the company from today. Not called final: a same-day
 * change back works. Said on the card and in the confirmation, before
 * "Yes".
 */
function householdToday(next: string): boolean {
  return (
    next === 'household' &&
    orgType.value !== 'household' &&
    orgType.value !== 'micro'
  );
}
const otHouseholdToday = computed(() => {
  const p = pending.value;
  return p.kind === 'orgType' && householdToday(p.value)
    ? t('settings.orgType.householdToday')
    : '';
});
/** The day a change into or out of micro takes effect, in words. */
function microWaitWords(): string {
  if (!microChangeFrom.value) return '';
  return t(
    thisYearStart.value === microChangeFrom.value
      ? 'settings.orgType.confirmWaitsNow'
      : 'settings.orgType.confirmWaitsNext',
    { date: microChangeFrom.value }
  );
}
const otReason = ref('');
const otReasonMissing = ref(false);
const route = useRoute();
/** What the confirmation is for: the second approver, the threshold, the zone or the type. */
const pending = ref<
  | { kind: 'second' }
  | { kind: 'threshold'; value: string | null }
  | { kind: 'zone'; value: string | null }
  | { kind: 'orgType'; value: string }
>({ kind: 'second' });
const companyCurrency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? ''
);
const thDecimals = computed(() => currencyDecimals(companyCurrency.value));
/** A threshold in words: none, 0 (every positive total), or above an amount. */
const thresholdWords = (v: unknown) =>
  thresholdWordsIn(v, t, companyCurrency.value);
/**
 * task set3: the same words as a row's value, on their own: first letter
 * up ("Off (no purchase order needs one)").
 */
function thresholdValue(v: unknown): string {
  const w = thresholdWords(v);
  return w.charAt(0).toLocaleUpperCase(session.lang) + w.slice(1);
}
const actions = ref<ApproverAction[]>([]);
const loading = ref(false);
/** Task a5l: the first read's state (StateBlock); later reads keep the page. */
const firstRead = computed(() =>
  current.value !== null ? 'ready' : error.value ? 'error' : 'loading'
);
const error = ref('');
const reason = ref('');
const confirming = ref(false);
/**
 * ui r144 (verifier-2 r99 S4-4): the server refused what the confirmation
 * sends (a 4xx, not the token): its words show alone, with Go back, and
 * no Send that would be refused again. A failure to reach the server (no
 * answer, 5xx) keeps Send, to try again. Reset each time it opens.
 */
const sendRefused = ref(false);
watch(confirming, (open) => {
  if (open) sendRefused.value = false;
});
const sending = ref(false);
const sendError = ref('');
const notice = ref('');
// The log, a page at a time (newest first): the route takes a limit, so
// "Show older" asks for one more page.
const PAGE = 20;
const shown = ref(PAGE);
const more = ref(false);
const loadingMore = ref(false);

/** Read the page's settings and log; true when this read worked. */
async function load(): Promise<boolean> {
  loading.value = true;
  error.value = '';
  try {
    const tk = token();
    const [s, a, v, c, r, , notes, amounts] = await Promise.all([
      api.approvalSettings(tk),
      api.approverActions(tk, shown.value),
      // task set3: the agent's choices, and the owner's sign-ins for the
      // drafts-for row; either missing (an older server, a named
      // approver) leaves its rows out, not the page.
      readSettingsView(tk),
      isOwnerSignIn() ? readCredentials(tk) : Promise.resolve([]),
      isOwnerSignIn() ? readRecordIsOff(tk) : Promise.resolve(false),
      isOwnerSignIn() ? readAsking(tk) : undefined,
      isOwnerSignIn() ? readNoteTotals(tk) : Promise.resolve(false),
      isOwnerSignIn() ? readOpenAmounts(tk) : Promise.resolve(false),
    ]);
    view.value = v;
    recordIsOff.value = r;
    hasNoteTotals.value = notes;
    hasOpenAmounts.value = amounts;
    credentials.value = c;
    draftsFor.value = s.settings.agentDraftsFor;
    ownerName.value = s.settings.ownerApproverName ?? null;
    household.value = s.settings.householdTaxStatus ?? null;
    citChoices.value = s.settings.citReturnChoices ?? null;
    taxDep.value = s.settings.taxDepreciation ?? null;
    vatCut.value = s.settings.vatCut ?? null;
    vatMethod.value = s.settings.vatMethod ?? null;
    inputVatChange.value = s.settings.inputVatChange ?? null;
    sgCit.value = s.settings.sgCitChoices
      ? {
          lists: s.settings.sgCitChoices,
          savedOn: s.settings.sgCitChoicesSavedOn ?? null,
        }
      : null;
    covenantSets.value = s.settings.covenants ?? [];
    current.value = s.settings.requireSecondApprover;
    threshold.value = s.settings.purchaseOrderApprovalAbove ?? null;
    tz.value = s.settings.timeZone
      ? {
          timeZone: s.settings.timeZone,
          timeZoneSource: s.settings.timeZoneSource ?? 'set',
        }
      : null;
    keepZone(s.settings);
    orgType.value = s.settings.organizationType ?? null;
    otHeld.value = s.settings.organizationTypeChange ?? null;
    microGroup.value = s.settings.microTaxGroup ?? null;
    microChangeFrom.value = s.settings.microChangeFrom ?? null;
    thisYearStart.value = s.settings.thisFiscalYearStart ?? null;
    sElection.value = s.settings.sElectionFrom ?? null;
    foundationDays.value = s.settings.foundationFrom ?? null;
    shareholding.value = s.settings.shareholding ?? null;
    sCorpFigures.value = s.settings.sCorpStatedFigures ?? null;
    partners.value = s.settings.partners ?? null;
    cooperative.value = s.settings.cooperative ?? null;
    einvoice.value = s.settings.einvoice ?? null;
    association.value = s.settings.association ?? null;
    sgIds.value = s.settings.sgIdentifiers ?? null;
    company.value = s.settings.company ?? null;
    orgTypes.value = availableFirst(s.settings.organizationTypes ?? []);
    otNew.value =
      orgType.value ?? orgTypes.value.find((x) => x.available)?.value ?? '';
    actions.value = a.actions;
    more.value = a.actions.length >= shown.value;
    return true;
  } catch (err) {
    error.value = handleError(err);
    return false;
  } finally {
    loading.value = false;
  }
}
/**
 * task set3: the agent's choices (GET /api/view/settings). An older server,
 * or any refusal, leaves their rows out, never the page.
 */
async function readSettingsView(tk: string): Promise<SettingsView | null> {
  try {
    return (await api.view<{ settingsView: SettingsView }>(tk, 'settings'))
      .settingsView;
  } catch {
    return null;
  }
}
/** task set3: the owner's sign-ins, for the drafts-for row's choices. */
/** Issue 310: whether the agent may ask people; null: not known. */
const asksPeople = ref<boolean | null>(null);
async function readAsking(tk: string) {
  try {
    asksPeople.value = (await api.askingSwitch(tk)).stopped === null;
  } catch {
    asksPeople.value = null;
  }
}
async function readCredentials(tk: string): Promise<Credential[]> {
  try {
    return (await api.credentials(tk)).credentials;
  } catch {
    return [];
  }
}
/**
 * issue 120 SG5: the read a card waits for after its save, and whether it
 * worked (the page's error says when it didn't). Sweep-3b (the sweep-1
 * verifier's S4-1): this read's own answer, so another failing meanwhile
 * ("Show older", another card's read) doesn't flip it.
 */
async function reloadSettings(): Promise<boolean> {
  return load();
}
/** Issue 376: as it was when the page opened. */
const fileFirst = !!session.companyCopy?.undecided;
const emit = defineEmits<{
  /** Issue 247: a link's row this company doesn't show (or no such row). */
  (e: 'focus-missed', key: string): void;
}>();
/**
 * Issue 247: the row a link asked for (`?focus=`), kept until the settings
 * have been read: a failed first read keeps it for Try again.
 */
let pendingFocus = '';
onMounted(async () => {
  pendingFocus = String(route?.query.focus ?? '');
  if (await load()) await focusPending();
});
/** Try again after a failed read: then the link's row, if one is waiting. */
async function retry() {
  if (await load()) await focusPending();
}
// Back or Forward to a link with another row: that row.
watch(
  () => route?.query.focus,
  (focus, was) => {
    if (!focus || focus === was) return;
    pendingFocus = String(focus);
    if (current.value !== null) void focusPending();
  }
);
async function focusPending() {
  const key = pendingFocus;
  pendingFocus = '';
  if (!key) return;
  if (!SETTINGS_FOCUS_KEYS.includes(key)) {
    emit('focus-missed', key);
    return;
  }
  await focusRowFor(key);
  if (rowMissing(key)) emit('focus-missed', key);
}
/**
 * Issue 247: a link's row this company doesn't show (an e-invoice series
 * outside Vietnam, a UEN outside Singapore). Unknown when the page itself
 * can't be looked up (no document to ask): not said.
 */
function rowMissing(key: string): boolean {
  if (typeof document === 'undefined') return false;
  if (!document.querySelector('[data-test=company-settings]')) return false;
  const sel = FOCUS_ROWS[key];
  return !!sel && !document.querySelector(sel);
}
/**
 * Issue 247: whether a change here isn't saved yet: an open row with edits,
 * an open register or charter form, or the confirmation open. The page asks
 * before Reload to update.
 */
function hasEdits(): boolean {
  return settingsRows.dirty() || forms.dirty() || confirming.value;
}
/** Issue 247 ("Go back to the change"): focus where the change is. */
function focusChange(): void {
  if (settingsRows.dirty() && settingsRows.focusOpen()) return;
  forms.focusDirty();
}
/**
 * Issue 247: the groups this company shows, in the jump list's order (each
 * group's own condition, as drawn below), by their headings' ids.
 */
const sections = computed<string[]>(() => {
  if (current.value === null) return [];
  const shows: Record<string, boolean> = {
    'company-title': true,
    'set-tax-title': !!(
      microGroup.value ||
      household.value ||
      citShown.value ||
      taxDep.value ||
      vatCut.value ||
      vatMethod.value ||
      sgCit.value
    ),
    'set-owners-title': !!(
      sCorpCard.value ||
      partners.value ||
      cooperative.value ||
      association.value
    ),
    'set-approvals-title': true,
    'set-lenders-title': true,
    'set-selling-title': true,
    'set-stock-title': !!view.value?.stock,
    'set-accounts-title': !!view.value,
    'set-people-title': true,
    'set-file-title': true,
    'set-backups-title': true,
    'set-log-title': true,
  };
  return SETTINGS_SECTIONS.map((x) => x.heading).filter((h) => shows[h]);
});
defineExpose({ hasEdits, focusChange, sections });
async function focusRowFor(key: string) {
  if (key === 'zone') await focusZone();
  if (key === 'company-file') await focusAfter('#set-file-title');
  if (key === 'tax-group') await focusTaxGroup();
  if (key === 'vat-method')
    await focusRow('vat-method', () => taxGroup.value?.openMethod());
  if (key === 'einvoice') await focusEInvoice();
  if (key === 'card-clearing') await focusCardClearing();
  if (key === 's-corp-aaa') await focusAAA();
  // task set5: ?focus=s-corp-codes and ?focus=partners go to the registers'
  // pages (router.ts, lib/nav settingsMoved).
  // task u126: the Form 1065 page's link to the allocation method.
  if (key === 'partners-allocation') {
    await nextTick();
    document
      .querySelector<HTMLElement>('[data-test=partners-alloc]')
      ?.scrollIntoView?.({ block: 'start' });
    if (!(await focusAfter('#partners-alloc-year')))
      await focusAfter('#partners-allocation');
  }
  if (key === 'gst-number') await focusGstNumber();
  // task set3 (Q5): Sign-ins' and the Household page's links open their row.
  if (key === 'drafts-for') await focusRow('drafts-for', () =>
    draftsRow.value?.start()
  );
  if (key === 'household-tax-status')
    await focusRow('household-tax-status', () => taxGroup.value?.openStatus());
  if (key === 'uen') await focusUen();
  // task a5l (hh5 FU 2, issue 139): the Landlord page's "not a landlord"
  // way out opens the organization type row (a reader: its heading).
  if (key === 'org-type')
    await focusRow('org-type', () => typeRow.value?.start());
  // task set3 P3b (lead note, hh3 S3-3): the Household page's tax code link.
  if (key === 'company-tax') await focusCompanyTax();
  if (key === 'coop-charter') await focusCoopCharter();
  // task u104 (Product/UX PRODUCTUX-1 S4): Delinquent units' rule link.
  // task set3 P3: Delinquent units' and Units' links open their rows.
  if (key === 'late-fee')
    await focusRow('late-fee', () => associationRows.value?.openLateFee());
  if (key === 'association')
    await focusRow('association', () => associationRows.value?.openKind());
}
/** Issue 247: each link's row (or card, or field), to say when it's absent. */
const FOCUS_ROWS: Record<string, string> = {
  'company-file': '#set-file-title',
  zone: '[data-row=time-zone]',
  'tax-group': '[data-row=tax-group]',
  'vat-method': '[data-row=vat-method]',
  einvoice: '[data-row=einvoice]',
  'card-clearing': '[data-row=card-clearing]',
  's-corp-aaa': '[data-row=s-corp-aaa]',
  'partners-allocation': '[data-test=partners-alloc]',
  'gst-number': '#sg-ids-gst',
  'drafts-for': '[data-row=drafts-for]',
  'household-tax-status': '[data-row=household-tax-status]',
  uen: '#sg-ids-uen',
  'org-type': '[data-row=org-type]',
  'company-tax': '[data-row=company-tax]',
  'coop-charter': '[data-test=coop-charter-card]',
  'late-fee': '[data-row=late-fee]',
  association: '[data-row=association]',
};
/**
 * tools r146 (Product/UX S4 on r144b): Forms' and Books' "Set the tax
 * group" link: the card's tax group in view, focus on its first choice.
 */
async function focusTaxGroup() {
  // task set3: the tax group is a row of the Tax group: opened (the
  // owner's), focus on its first choice.
  await focusRow('tax-group', () => taxGroup.value?.openGroup());
}
/**
 * task set3: a row in view and, for the owner, open (the row puts focus on
 * its first field); a reader's focus goes to its heading.
 */
async function focusRow(row: string, open: () => void) {
  await nextTick();
  document
    .querySelector<HTMLElement>(`[data-row=${row}]`)
    ?.scrollIntoView?.({ block: 'start' });
  if (isOwnerSignIn()) open();
  else await focusAfter(`[data-row=${row}] h3`);
}
/**
 * ui r158b (Product/UX r158 S3-2): the e-invoice page's "Set them in
 * Settings." link: the e-invoice row in view; task set3 P3b: it opens,
 * focus on the template (a reader: the row's heading).
 */
async function focusEInvoice() {
  await focusRow('einvoice', () => einvRow.value?.start());
}
/**
 * ui r156c (Product/UX r157b S4-2): the card-clearing page's "in Settings."
 * link: the card-clearing card in view, focus on its method's field.
 */
async function focusCardClearing() {
  // task set3 P3: the row opens, focus on the method's field.
  await focusRow('card-clearing', () => cardRow.value?.start());
}
/**
 * ui r161 (issue 101, words-r161): Form 1120-S's Settings link: the opening
 * AAA in view, focus on its button (the owner's). task set5: its own row
 * now; the payroll codes are on the Shareholders page.
 */
async function focusAAA() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-row=s-corp-aaa]')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter('#s-corp-open-aaa');
}
/**
 * issue 120 SG7: the GST F5 return's "Add the GST registration number"
 * link: the UEN and GST card in view, focus on its GST number field (the
 * owner's form).
 */
async function focusGstNumber() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-row=company-tax]')
    ?.scrollIntoView?.({ block: 'start' });
  // task set1: the number is a row of the Company group now: open it.
  if (isOwnerSignIn()) companyGroup.value?.openTax();
  await focusAfter('#sg-ids-gst');
}
/**
 * issue 120 sweep-3b (Product/UX S3 on the readiness screen): the InvoiceNow
 * readiness section's "add the UEN in Settings" link: the tax row in view,
 * open (the owner's), focus on its UEN field.
 */
async function focusUen() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-row=company-tax]')
    ?.scrollIntoView?.({ block: 'start' });
  if (isOwnerSignIn()) companyGroup.value?.openTax();
  await focusAfter('#sg-ids-uen');
}
/**
 * task set3 P3b (lead note from hh3, Product/UX hh3 S3-3): the Household
 * page's tax code link: the tax code row in view, open (the owner's), focus
 * on the tax code, as ?focus=uen does; a reader's focus goes to its heading.
 */
async function focusCompanyTax() {
  await focusRow('company-tax', () => companyGroup.value?.openTax());
  if (isOwnerSignIn()) await focusAfter('#company-tax-value');
}
/**
 * task k113 (Product/UX Q1): links to the cooperative's charter: the card
 * in view, focus on Record (the owner) or on the charter's heading.
 */
async function focusCoopCharter() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-test=coop-charter-card]')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter(
    isOwnerSignIn() ? '#coop-charter-open' : '#coop-charter-heading'
  );
}
/** ui r135 (S3 4): the Time zone row in view, open, focus on its field. */
async function focusZone() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-row=time-zone]')
    ?.scrollIntoView?.({ block: 'start' });
  if (isOwnerSignIn()) zoneRow.value?.start();
  await focusAfter('#zone-name');
}

/** Issue 376: the log again. If that fails, it stays as it was read. */
async function readLog() {
  try {
    const a = await api.approverActions(token(), shown.value);
    actions.value = a.actions;
    more.value = a.actions.length >= shown.value;
  } catch {
    // The act itself is done, and its group has said so.
  }
}

async function showOlder() {
  loadingMore.value = true;
  try {
    const a = await api.approverActions(token(), shown.value + PAGE);
    shown.value += PAGE;
    actions.value = a.actions;
    more.value = a.actions.length >= shown.value;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loadingMore.value = false;
  }
}

const next = computed(() => !current.value);

/**
 * #76 S3-10: the switch opens the confirmation, which asks for the reason
 * (the audit keeps one: ApproverAction.reason); nothing changes before Send.
 */
function ask() {
  sendError.value = '';
  notice.value = '';
  pending.value = { kind: 'second' };
  confirming.value = true;
}

/** #53: set the threshold (an amount of at most 6 decimals) or clear it. */
function askThreshold(clear: boolean) {
  sendError.value = '';
  notice.value = '';
  const typed = thAmount.value.trim();
  const v =
    typed === threshold.value ? typed : typedValue(typed, thDecimals.value);
  const bad = { key: 'settings.threshold.badAmount' };
  const issue = typedIssue(typed, thDecimals.value);
  // Its own words for what isn't a number at all, and the shared ones else.
  const isPlain = !issue || issue.key === 'draft.issue.amountFormat';
  thIssue.value = clear || v ? null : isPlain ? bad : issue;
  if (thIssue.value) return;
  const value = clear ? null : v;
  // No confirmation when nothing changes (Q3): the row says so.
  if (value !== null && threshold.value !== null && toUnits(value) === toUnits(threshold.value)) {
    rowChecks.value.threshold = t('settings.threshold.same');
    return;
  }
  pending.value = { kind: 'threshold', value };
  confirming.value = true;
}
/** #84: set the zone (a name, checked by the server) or go back to the country's. */
async function askZone(country: boolean) {
  sendError.value = '';
  notice.value = '';
  // ui r135 (S3 5.2, S4 4): a place or another spelling, as the list has it;
  // ui r136 (S3 1): a name the list doesn't have is said here, not sent.
  const r = country ? null : readZone(tzName.value, tzChoices.value, session.lang);
  if (r && 'zone' in r) tzName.value = r.zone;
  tzIssue.value = country
    ? ''
    : !r
    ? t('settings.zone.badName')
    : 'refused' in r
    ? t(zoneReadKey(r), { name: r.name })
    : '';
  if (tzIssue.value) tzRefused.value = '';
  tzReasonMissing.value = !tzReason.value.trim();
  if (tzIssue.value || tzReasonMissing.value) {
    // ui r136 (S4 4): focus where the page asks for something.
    await focusAfter(tzIssue.value ? '#zone-name' : '#zone-reason');
    return;
  }
  pending.value = {
    kind: 'zone',
    value: r && 'zone' in r ? r.zone : null,
  };
  confirming.value = true;
}
/** issue 107/98: change the type (one with a pack; the server checks the chart). */
async function askType() {
  sendError.value = '';
  notice.value = '';
  otReasonMissing.value = !otReason.value.trim();
  if (otReasonMissing.value) {
    await focusAfter('#org-type-reason');
    return;
  }
  // ui r155b: an S election's day, chosen before the confirmation.
  otSFromMissing.value = yearStartTo(otNew.value) && !otSFrom.value;
  if (otSFromMissing.value) {
    await focusAfter('#org-type-s-from-this');
    return;
  }
  pending.value = { kind: 'orgType', value: otNew.value };
  confirming.value = true;
}
/**
 * ui r143 (Product/UX S3-2): the notice says the chart too: once the type
 * changed, the company's chart is the type's (replaced, or already it).
 */
/** A type in words, with the server's label when the page has none. */
function typeLabel(value: string | null | undefined) {
  return value
    ? typeWords(value, t, orgTypes.value.find((x) => x.value === value)?.label)
    : t('settings.orgType.none');
}
/**
 * tools r144 (issue 116): what the type request did, when the server says
 * (`organizationTypeRequest`): held for a day, already set for it, taken
 * back; else null (changed today: typeChanged).
 */
function typeRequestWords(
  r: OrganizationTypeRequest | undefined,
  id: string,
  /** ui r181: the type, and the held change, before the request. */
  before: { type: string | null; held: string | null } = {
    type: null,
    held: null,
  }
): string | null {
  if (!r) return null;
  const date = r.effectiveFrom ?? '';
  // ui r181 (Product/UX 105-1 Q1): sentence names in sentences.
  const say = (v: string | null | undefined) =>
    v ? typeInSentence(v, t) : typeLabel(v);
  if (r.takenBack) {
    const back = t('settings.orgType.takenBack', { date, now: say(r.now), id });
    // Product/UX 105-1 S4: a change into the foundation, taken back, leaves
    // the accounts it made.
    return before.held === PRIVATE_FOUNDATION
      ? `${back} ${t('settings.orgType.foundationAccountsStay')}`
      : back;
  }
  // ui r181 (issue 105; Product/UX words-105 A2, A3): into or out of
  // private foundation, from the day chosen, with the accounts it made.
  if (
    r.changed &&
    date &&
    (r.value === PRIVATE_FOUNDATION || before.type === PRIVATE_FOUNDATION)
  ) {
    const words = r.held
      ? t('settings.orgType.foundationSet', {
          type: say(r.value),
          date,
          now: say(r.now),
          id,
        })
      : t('settings.orgType.foundationDone', {
          type: say(r.value),
          date,
          id,
        });
    const made = (r.foundationAccounts ?? []).filter(Boolean);
    return made.length
      ? `${words} ${t('settings.orgType.foundationAccounts', {
          accounts: made.join(', '),
        })}`
      : words;
  }
  // ui r155b (Product/UX r152b S3-1): an S election names its day.
  if (r.value === S_CORP && r.changed && date)
    return r.held
      ? t('settings.orgType.sElectionSet', {
          type: typeLabel(r.value),
          date,
          now: typeLabel(r.now),
          id,
        })
      : t('settings.orgType.sElectionDone', {
          type: typeLabel(r.value),
          date,
          id,
        });
  if (r.held && r.changed)
    return t('settings.orgType.heldSet', {
      type: typeLabel(r.value),
      date,
      now: typeLabel(r.now),
      id,
    });
  if (r.held)
    return t('settings.orgType.heldAlready', {
      type: say(r.value),
      date,
      now: say(r.now),
    });
  return null;
}
function typeChanged(value: string | null | undefined, id: string) {
  const type = typeWords(value, t);
  const chart = orgTypes.value.find((x) => x.value === value)?.chartOfAccounts;
  return chart
    ? t('settings.orgType.changedChart', { type, chart, id })
    : t('settings.orgType.changed', { type, id });
}
/**
 * ui r144 (Product/UX r142 S4-3): a type to change to. With none (Vietnam
 * today: only TT133 can be had), the card says the type and the types to
 * come, and has no list, reason or Change that could do nothing.
 */
const otCanChange = computed(() =>
  orgTypes.value.some((x) => x.available && x.value !== orgType.value)
);
/**
 * tools r144: with a change held, choosing today's type takes it back (the
 * server's take-back), so Change is offered for it.
 */
const otTakesBack = computed(
  () => otHeld.value !== null && otNew.value === orgType.value
);
const otLater = computed(() => typesLater(orgTypes.value, t));
/**
 * ui r146 (issue 110-5): what the type brings (Circular 99: its chart, its
 * statements, the TT200 opening): the one chosen in the card, else the
 * company's own.
 */
const otBrings = computed(() =>
  typeBrings(otCanChange.value ? otNew.value : orgType.value, t, true)
);
/**
 * A household or a landlord that becomes a company is another taxpayer from
 * its certificate's day: its books belong in a company of their own here.
 */
const otOwnBooks = computed(() => {
  const own = (type: string | null) =>
    type === 'household' || type === 'landlord';
  return (
    otCanChange.value && own(orgType.value) && !!otNew.value && !own(otNew.value)
  );
});
/** The chart the type chosen in the card brings, said under it. */
const otChart = computed(
  () => orgTypes.value.find((x) => x.value === otNew.value)?.chartOfAccounts
);
/**
 * tools r147c (the bookkeeper's v0.4.9 check, item 3): the card's words
 * follow the type chosen, before the confirmation. A type that keeps this
 * company's chart (micro or a household on TT133's, hidden underneath)
 * replaces nothing, so the "only while nothing is posted" rule isn't
 * theirs; a change into or out of micro waits for a fiscal year's start.
 */
/**
 * ui r185 (Product/UX v0.4.11 S3, words-r185 W2): S corporation chosen
 * while an S election is already held: nothing to change; say so and how
 * to move it to this year (list names: they say what to choose).
 */
const otSElectionHeld = computed(
  () =>
    otCanChange.value &&
    otNew.value === S_CORP &&
    otHeld.value?.value === S_CORP
);
const otWhat = computed(() => {
  const next = otCanChange.value ? otNew.value : '';
  const what = t('settings.orgType.what');
  if (!next || next === orgType.value) return what;
  if (otSElectionHeld.value)
    return `${what} ${t('settings.orgType.sElectionHeld', {
      date: otHeld.value!.effectiveFrom,
      c: typeLabel('c-corp'),
      s: typeLabel(S_CORP),
    })}`;
  const c = chartChange(orgType.value, next, orgTypes.value);
  // ui r155b: an S election's rule, whichever chart it keeps.
  if (c?.key !== 'settings.orgType.chartStays')
    return sElectionTo(next)
      ? `${what} ${t('settings.orgType.sElectionRule')}`
      : foundationTo(next)
      ? `${what} ${t('settings.orgType.foundationRule')}`
      : what;
  const keeps = t('settings.orgType.whatKeeps', { chart: c.chart });
  const day =
    next === 'micro' || orgType.value === 'micro'
      ? microWaitWords()
      : sElectionTo(next)
      ? t('settings.orgType.sElectionRule')
      : foundationTo(next)
      ? t('settings.orgType.foundationRule')
      : householdToday(next)
      ? t('settings.orgType.householdToday')
      : t('settings.orgType.whatToday');
  return day ? `${keeps} ${day}` : keeps;
});
/**
 * tools r148 (Product/UX r147c S4): the select is described by the lines
 * under it (the chart, what the type brings, taking a held change back).
 */
const otDescribedBy = computed(
  () =>
    [
      otChart.value ? 'org-type-chart' : '',
      otBrings.value ? 'org-type-brings' : '',
      otTakesBack.value && otHeld.value ? 'org-type-take-back' : '',
      otSElection.value ? 'org-type-what' : '',
      otNotCoveredHere.value ? 'org-type-not-covered' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined
);
/** What the pending change does to the chart, for the confirmation. */
const otChartChange = computed(() =>
  pending.value.kind === 'orgType'
    ? chartChange(orgType.value, pending.value.value, orgTypes.value)
    : null
);
/** A record type in words (the refusal's "in use"): ours, else its name. */
function schemaWord(schema: string): string {
  for (const key of [`docType.${schema}`, `groupRefs.schema.${schema}`]) {
    const w = t(key);
    if (w !== key) return w;
  }
  return schema;
}
/**
 * ui r181 (issue 105, tools 105-4; Product/UX words-r181 Q1): a private
 * foundation's account clash, as the server's details say it: the account
 * in the way, its group, and the account the foundation needs. '' for a
 * kind the page has no words for (the reason's own words then).
 */
interface FoundationClash {
  kind?: string;
  account?: string | null;
  accountUnder?: string | null;
  accountIs?: string | null;
  number?: string | null;
  needs?: string | null;
  needsUnder?: string | null;
  needsIs?: string | null;
}
function foundationClashWords(c: FoundationClash | undefined): string {
  const key =
    c?.kind === 'number-root'
      ? 'numberRoot'
      : c?.kind === 'number-kind'
      ? 'numberKind'
      : c?.kind === 'name'
      ? 'name'
      : '';
  if (!c || !key || !c.needs) return '';
  if (key !== 'name' && (!c.account || !c.number)) return '';
  const is = (v: string | null | undefined) =>
    t(v === 'group' ? 'settings.orgType.clashIs.group' : 'settings.orgType.clashIs.account');
  return t(`settings.orgType.refused.clash.${key}`, {
    account: c.account ?? '',
    accountUnder: c.accountUnder ?? '',
    accountIs: is(c.accountIs),
    number: c.number ?? '',
    needs: c.needs,
    needsUnder: c.needsUnder ?? '',
    // Product/UX words-r181b C2: "for an account, …" (pl: the genitive).
    needsIs: t(
      c.needsIs === 'group'
        ? 'settings.orgType.clashFor.group'
        : 'settings.orgType.clashFor.account'
    ),
    now: typeInSentence(orgType.value, t),
  });
}
/**
 * issue 107/98: a refusal of the type in the session's words, by its reason
 * (details.reason); null for one the page doesn't know.
 */
function typeRefusal(err: ApiError): string | null {
  const d = (err.details ?? {}) as {
    reason?: string;
    issue?: number;
    chart?: { from?: string | null; to?: string | null };
    inUse?: { schemaName: string; count: number }[];
    pending?: { value?: string; effectiveFrom?: string };
    changedOn?: string;
    account?: string;
    clash?: FoundationClash;
  };
  // ui r181 (issue 105): a foundation's change has its own words, by way.
  const nextType = pending.value.kind === 'orgType' ? pending.value.value : '';
  const foundation =
    nextType === PRIVATE_FOUNDATION || orgType.value === PRIVATE_FOUNDATION;
  const reason =
    d.reason === 'FOUNDATION_FROM_NEEDED' && nextType !== PRIVATE_FOUNDATION
      ? 'FOUNDATION_FROM_NEEDED_OUT'
      : d.reason === 'TYPE_CHANGED_THIS_YEAR' && foundation
      ? 'TYPE_CHANGED_THIS_YEAR_FOUNDATION'
      : d.reason;
  const key = `settings.orgType.refused.${reason ?? ''}`;
  if (!d.reason || t(key) === key) return null;
  // Product/UX words-r181 Q1 (S3): an account clash names the account and
  // the number, by the server's details (tools 105-4, details.clash).
  const clash = foundationClashWords(d.clash);
  if (clash) return clash;
  // Without them (a server before 105-4): its own en words in en, the
  // general words in vi and pl.
  if (reason === 'FOUNDATION_ACCOUNT_CONFLICT' && session.lang === 'en')
    return err.message;
  const value = pending.value.kind === 'orgType' ? pending.value.value : '';
  return t(key, {
    type: typeWords(
      value,
      t,
      orgTypes.value.find((x) => x.value === value)?.label
    ),
    issue: String(d.issue ?? ''),
    held: typeLabel(d.pending?.value),
    date: d.pending?.effectiveFrom ?? '',
    now: foundation ? typeInSentence(orgType.value, t) : typeLabel(orgType.value),
    from: d.chart?.from ?? t('settings.orgType.ownChart'),
    to: d.chart?.to ?? '',
    inUse: (d.inUse ?? [])
      .map((u) => `${u.count} × ${schemaWord(u.schemaName)}`)
      .join(', '),
    // ui r155b: an S election's days, and a change already in the year;
    // ui r181: a foundation's.
    thisYear: (yearDaysFor(nextType) ?? sElection.value)?.thisFiscalYear ?? '',
    nextYear: (yearDaysFor(nextType) ?? sElection.value)?.nextFiscalYear ?? '',
    account: d.account ?? '',
    chart:
      orgTypes.value.find((x) => x.value === PRIVATE_FOUNDATION)
        ?.chartOfAccounts ?? '',
    changedOn: d.changedOn ?? '',
  });
}
/** issue 107/98: a type change in the log, with the chart when it was replaced. */
function typeChange(a: ApproverAction): string {
  const d = (a.detail ?? {}) as {
    from?: string | null;
    to?: string | null;
    chart?: { from?: string | null; to?: string | null };
  };
  const none = t('settings.orgType.none');
  const x = d as { effectiveFrom?: string; takenBack?: boolean };
  // tools r146 (r144 S3 2, Product/UX S3 6): a take-back reads as one, and
  // a change says the day it takes effect.
  if (x.takenBack && x.effectiveFrom)
    return t('settings.orgType.logTakenBack', {
      type: typeWords(d.from, t) || none,
      date: x.effectiveFrom,
      stays: typeWords(d.to, t) || none,
    });
  const words = x.effectiveFrom
    ? t('settings.orgType.logFrom', {
        from: typeWords(d.from, t) || none,
        to: typeWords(d.to, t) || none,
        date: x.effectiveFrom,
      })
    : t('settings.orgType.log', {
        from: typeWords(d.from, t) || none,
        to: typeWords(d.to, t) || none,
      });
  return d.chart
    ? `${words} ${t('settings.orgType.logChart', {
        from: d.chart.from ?? t('settings.orgType.ownChart'),
        to: d.chart.to ?? '',
      })}`
    : words;
}
/**
 * tools r146 (Product/UX S3 1 on r144b): a tax group change in the log, in
 * words: "Tax group: none → 2 (VAT as a % of revenue, …) from 2026-07-01".
 */
function groupChange(a: ApproverAction): string {
  const d = (a.detail ?? {}) as {
    group?: number;
    effectiveFrom?: string;
    before?: { group?: number } | null;
  };
  const named = (g: number | undefined) => {
    if (g === undefined) return t('settings.orgType.none');
    const row = microGroup.value?.groups.find((x) => x.group === g);
    const words = groupWordsIn(row?.words, session.lang);
    return words
      ? t('settings.microGroup.logGroup', { group: String(g), words })
      : String(g);
  };
  return t('settings.microGroup.log', {
    from: named(d.before?.group),
    to: named(d.group),
    date: d.effectiveFrom ?? '',
  });
}
/** ui r135 (S3 5.1): this computer's zone into the field, then the confirmation. */
/** task set1: in the row, this computer's zone fills the field; Save sends it. */
function useComputer() {
  tzName.value = computer;
  tzRefused.value = '';
  tzIssue.value = '';
  tzUseCountry.value = false;
}
/**
 * #84: the zone the server now gives, into the session's company and its
 * company view (ui r135: the two always agree), so every page's times
 * follow it at once.
 */
function keepZone(s: { timeZone?: string; timeZoneSource?: string }) {
  if (!s.timeZone) return;
  const source = s.timeZoneSource as 'set' | 'country' | 'fallback' | undefined;
  for (const kept of [session.company, session.companyView]) {
    if (!kept) continue;
    kept.timeZone = s.timeZone;
    kept.timeZoneSource = source;
  }
}
/** ui r135 (S4 5): why the company is on UTC, naming its country when known. */
const fallbackWhy = computed(() =>
  country.value && countryCase.value === 'several'
    ? t('settings.zone.source.fallbackSeveral', { country: country.value })
    : country.value && countryCase.value === 'none'
    ? t('settings.zone.source.fallbackNone', { country: country.value })
    : t('settings.zone.source.fallback')
);
/** ui r135 (S3 3): Go back from a refused zone: its words stay at the field. */
async function goBack() {
  confirming.value = false;
  if (pending.value.kind === 'zone' && tzRefused.value)
    await focusAfter('#zone-name');
  // task set3 (Q3): back to the open row, its field and reason kept, on Save.
  if (pending.value.kind === 'second')
    await focusAfter('[data-row=second-approver] [data-test=setting-save]');
  if (pending.value.kind === 'threshold')
    await focusAfter('[data-row=po-threshold] [data-test=setting-save]');
}
/** A zone in words, with where it came from (the log, the state line). */
const zoneState = (zone: unknown, source: unknown) =>
  zoneStateIn(zone, source, t, session.lang);
/** The reason the confirmation shows and sends. */
const activeReason = computed(() =>
  (pending.value.kind === 'second'
    ? reason.value
    : pending.value.kind === 'zone'
    ? tzReason.value
    : pending.value.kind === 'orgType'
    ? otReason.value
    : thReason.value
  ).trim()
);

async function send() {
  sending.value = true;
  rowRefused.value = '';
  sendError.value = '';
  try {
    const who = {
      approverId: session.name,
      approverKind: 'human' as const,
      reason: activeReason.value,
    };
    const p = pending.value;
    // ui r181: what the type request's words compare with.
    const typeBefore = orgType.value;
    const heldBefore = otHeld.value?.value ?? null;
    const out = await api.setApprovalSettings(
      token(),
      p.kind === 'second'
        ? { requireSecondApprover: next.value, ...who }
        : p.kind === 'zone'
        ? { timeZone: p.value, ...who }
        : p.kind === 'orgType'
        ? {
            organizationType: p.value,
            // ui r155b: an S election's day, the owner's choice.
            ...(yearStartTo(p.value) && otSFrom.value
              ? { organizationTypeFrom: otSFrom.value }
              : {}),
            ...who,
          }
        : { purchaseOrderApprovalAbove: p.value, ...who }
    );
    confirming.value = false;
    if (p.kind === 'second') reason.value = '';
    else if (p.kind === 'zone') {
      tzReason.value = '';
      tzName.value = '';
      tzRefused.value = '';
    } else if (p.kind === 'orgType') {
      otReason.value = '';
      otSFrom.value = '';
      // The session's company has the new type at once (as the zone).
      if (session.companyView && out.settings.organizationType !== undefined)
        session.companyView.organizationType = out.settings.organizationType;
    } else {
      thReason.value = '';
      thAmount.value = '';
    }
    await load();
    // task set3 (Q3): the row closes and says it; no page notice.
    if (p.kind === 'second' || p.kind === 'threshold') {
      rowSaved.value[p.kind] = !out.changed
        ? t('settings.unchanged')
        : p.kind === 'second'
        ? t('settings.changed', {
            state: t(
              out.settings.requireSecondApprover ? 'settings.on' : 'settings.off'
            ),
            id: out.actionId ?? '',
          })
        : t('settings.threshold.changed', {
            state: thresholdWords(out.settings.purchaseOrderApprovalAbove),
            id: out.actionId ?? '',
          });
      return;
    }
    const typeRequest =
      p.kind === 'orgType'
        ? typeRequestWords(out.organizationTypeRequest, out.actionId ?? '', {
            type: typeBefore,
            held: heldBefore,
          })
        : null;
    notice.value = typeRequest
      ? typeRequest
      : !out.changed
      ? t('settings.unchanged')
      : p.kind === 'orgType'
      ? typeChanged(out.settings.organizationType, out.actionId ?? '')
      : t('settings.zone.changed', {
          zone: zoneState(out.settings.timeZone, out.settings.timeZoneSource),
          id: out.actionId ?? '',
        });
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=settings-notice]')?.focus();
  } catch (err) {
    const zoneRefused =
      pending.value.kind === 'zone' &&
      err instanceof ApiError &&
      !isTokenRefusal(err) &&
      /^timeZone:/.test(err.message.trim());
    // ui r135 (S4 1): from the quoted name on, without "VALIDATION_ERROR:
    // timeZone:"; kept at the field too (S3 3).
    tzRefused.value = zoneRefused ? zoneRefusal(err.message) : '';
    const typeRefused =
      pending.value.kind === 'orgType' &&
      err instanceof ApiError &&
      !isTokenRefusal(err)
        ? typeRefusal(err)
        : null;
    sendRefused.value =
      ownRefusal(err) && err.status >= 400 && err.status < 500;
    // task set3 (Q3): a refused second approver or sign-off: the
    // confirmation closes and the open row says why.
    const k = pending.value.kind;
    if ((k === 'second' || k === 'threshold') && sendRefused.value) {
      rowRefused.value =
        ownRefusal(err)
          ? refusalText(err, 'settings.refused', t)
          : handleError(err);
      confirming.value = false;
      return;
    }
    sendError.value = zoneRefused
      ? t('settings.refused', { message: tzRefused.value })
      : typeRefused
      ? typeRefused
      : ownRefusal(err)
      ? refusalText(err, 'settings.refused', t)
      : handleError(err);
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=settings-error]')?.focus();
  } finally {
    sending.value = false;
  }
}

/** "Off → On" for a change of the setting. */
function change(a: ApproverAction): string {
  const word = (v: unknown) =>
    v === true ? t('settings.on') : v === false ? t('settings.off') : '—';
  return `${word(a.detail.from)} → ${word(a.detail.to)}`;
}
/** #53: a change of the threshold, named, from → to in words. */
function thresholdChange(a: ApproverAction): string {
  return `${t('settings.threshold.title')}: ${thresholdWords(
    a.detail.from
  )} → ${thresholdWords(a.detail.to)}`;
}
/**
 * #87 3c (lead r170): the approver key replaced at a start, by its ids
 * (never the key): "Approver key replaced: 1a2b… → 3c4d…".
 */
function keyChange(a: ApproverAction): string {
  const id = (v: unknown) => (typeof v === 'string' && v ? v : '—');
  return t('settings.log.keyReplaced', {
    from: id(a.detail.from),
    to: id(a.detail.to),
  });
}
/**
 * ui r135 (S4 7): an action other than the three settings, in words: a
 * cashier made or revoked, an owner's action on a company, a cancellation
 * decided. One the page doesn't know keeps its name.
 */
function actionWords(a: ApproverAction): string {
  return approverActionWords(a.action, a.detail, t);
}
/** #84: a change of the time zone, each side with where it came from. */
function zoneChange(a: ApproverAction): string {
  return t('settings.zone.change', {
    from: zoneState(a.detail.from, a.detail.fromSource),
    to: zoneState(a.detail.to, a.detail.toSource),
  });
}
</script>

<template>
  <!-- Issue 247: the page's header and tabs are pages/Settings.vue's. -->
  <div class="space-y-4" data-test="company-settings">
    <!-- A read that fails once the page has loaded (after a save, Show
         older): the page stays, and says it here. The first read's failure
         is the StateBlock's, with Try again. -->
    <!-- Issue 376: a file that doesn't fit its place is decided before any
         other setting. It stays here until the page is opened again. -->
    <CompanyFileGroup v-if="fileFirst" @recorded="readLog" />
    <Alert v-if="error && current !== null" tone="error">{{ error }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="settings-notice">{{
      notice
    }}</Alert>
    <StateBlock
      :state="firstRead"
      :error="errorWords(error)"
      :rows="6"
      @retry="retry"
    >
      <div class="space-y-4">
        <!-- task set1 (issue 129): what the company is, at the top. -->
        <CompanyGroup
          v-if="current !== null"
          ref="companyGroup"
          :company="company"
          :sg-ids="sgIds"
          :owner="isOwnerSignIn()"
          :company-id="session.company?.id ?? null"
          :reload="reloadSettings"
        >
          <!-- #84: the company's time zone (task set1: a row of the Company
           group; the same call, through the same confirmation). -->
          <SettingsRow
            v-if="tz"
            ref="zoneRow"
            kind="change"
            id-base="zone"
            :label="t('settings.zone.title')"
            :read-only="!isOwnerSignIn()"
            :dirty="tzName.trim() !== '' || tzUseCountry"
            :saving="sending && pending.kind === 'zone'"
            :error="rowError('zone')"
            data-row="time-zone"
            :data-zone="tz.timeZone"
            :data-source="tz.timeZoneSource"
            @open="openZoneRow"
            @save="saveZoneRow"
          >
            <template #value
              ><!-- Product/UX set1 S4-2: a row's value is what it is now, with
               no "Now:" (the old card's). --><span data-test="zone-state">{{
                tz.timeZoneSource === 'fallback'
                  ? 'UTC'
                  : zoneWords(tz.timeZone, session.lang)
              }}</span></template
            >
            <!-- set1 FU 7 (Product/UX set1 S4-2): one line closed, where the
             zone came from; what it does is in the open row. -->
            <template #help
              ><span data-test="zone-source">{{
                tz.timeZoneSource === 'fallback'
                  ? fallbackWhy
                  : t(`settings.zone.source.${tz.timeZoneSource}`)
              }}</span></template
            >
            <HelpText data-test="zone-what">{{
              t('settings.zone.what')
            }}</HelpText>
            <div class="space-y-1" data-field="timeZone">
              <Label for="zone-name">{{ t('settings.zone.field') }}</Label>
              <Input
                id="zone-name"
                v-model="tzName"
                list="zone-choices"
                autocomplete="off"
                spellcheck="false"
                class="w-full max-w-sm"
                :aria-invalid="!!tzIssue || !!tzRefused"
                :aria-describedby="
                  tzIssue
                    ? 'zone-help zone-issue'
                    : tzRefused
                    ? 'zone-help zone-refused'
                    : 'zone-help'
                "
                data-test="zone-name"
                @update:model-value="
                  (tzRefused = ''), (tzIssue = ''), (tzUseCountry = false)
                "
              />
              <datalist id="zone-choices">
                <option v-for="z in tzChoices" :key="z" :value="z" />
              </datalist>
              <HelpText id="zone-help">{{ t('settings.zone.help') }}</HelpText>
              <FieldError v-if="tzIssue" id="zone-issue" field="timeZone">{{
                tzIssue
              }}</FieldError>
              <!-- ui r135 (S3 3): the server's refusal stays here after Go back. -->
              <FieldError
                v-else-if="tzRefused"
                id="zone-refused"
                field="timeZone"
                data-test="zone-refused"
                >{{ tzRefused }}</FieldError
              >
              <button
                v-if="offerComputer"
                type="button"
                class="link block text-left text-sm"
                data-test="zone-computer"
                :data-zone="computer"
                @click="useComputer"
              >
                {{
                  t('settings.zone.useComputer', {
                    zone: zoneWords(computer, session.lang),
                  })
                }}
              </button>
            </div>
            <div v-if="offerCountry" class="space-y-1">
              <Button
                variant="outline"
                size="sm"
                :aria-pressed="tzUseCountry"
                data-test="zone-country"
                :data-utc="backToUtc || undefined"
                @click="chooseCountryZone"
              >
                {{
                  t(
                    backToUtc
                      ? 'settings.zone.backToUtc'
                      : 'settings.zone.useCountry'
                  )
                }}
              </Button>
              <p
                v-if="tzUseCountry"
                class="text-sm"
                data-test="zone-country-chosen"
              >
                {{
                  t(
                    backToUtc
                      ? 'company.zone.utcChosen'
                      : 'company.zone.countryChosen'
                  )
                }}
              </p>
            </div>
          </SettingsRow>

          <!-- issue 107/98 (core r95): the organization's type; it decides the
           chart (task set1: a row of the Company group; the same call). -->
          <SettingsRow
            v-if="orgTypes.length"
            ref="typeRow"
            kind="change"
            id-base="org-type"
            :label="t('settings.orgType.title')"
            :read-only="!isOwnerSignIn() || !otCanChange"
            :dirty="otNew !== (orgType ?? '') || !!otSFrom"
            :saving="sending && pending.kind === 'orgType'"
            :error="rowError('orgType')"
            data-row="org-type"
            @open="openTypeRow"
            @save="saveTypeRow"
          >
            <template #value>
              <span data-test="org-type-state">
                {{
                  orgType
                    ? typeWords(
                        orgType,
                        t,
                        orgTypes.find((x) => x.value === orgType)?.label
                      )
                    : t('settings.orgType.none')
                }}
              </span>
            </template>
            <!-- set1 FU 7: one line closed (what it decides, or the change
             that waits); the rest is in the open row. -->
            <template #help>
              <span
                v-if="otHeld"
                class="block font-semibold"
                data-test="org-type-held"
              >
                {{
                  t('settings.orgType.held', {
                    date: otHeld.effectiveFrom,
                    type: typeLabel(otHeld.value),
                  })
                }}
              </span>
              <span v-else class="block" data-test="org-type-short">{{
                t(plain('settings.orgType.short'))
              }}</span>
              <span
                v-if="!otCanChange && otLater"
                class="block"
                data-test="org-type-later"
                >{{ otLater }}</span
              >
              <!-- What Pacioli doesn't cover yet: a limit, said to every reader,
               so it stays when the row is closed. -->
              <span
                v-if="otNotCoveredState"
                class="block"
                data-test="org-type-not-covered"
                >{{ t('orgType.foundationNotCovered') }}</span
              >
            </template>
            <p class="text-sm" aria-live="polite" data-test="org-type-what">
              {{ otWhat }}
            </p>
            <p
              v-if="otHeld"
              class="text-sm text-text-muted"
              data-test="org-type-held-why"
            >
              {{
                otHeld.value === PRIVATE_FOUNDATION ||
                orgType === PRIVATE_FOUNDATION
                  ? t('settings.orgType.heldWhyFoundation', {
                      date: otHeld.effectiveFrom,
                      now: typeInSentence(orgType, t),
                    })
                  : t(
                      otHeld.value === S_CORP
                        ? 'settings.orgType.heldWhySElection'
                        : 'settings.orgType.heldWhy'
                    )
              }}
            </p>
            <div
              v-if="otCanChange"
              class="space-y-1"
              data-field="organizationType"
            >
              <Label for="org-type-new">{{ t('settings.orgType.new') }}</Label>
              <Select
                id="org-type-new"
                v-model="otNew"
                class="w-full max-w-md"
                :aria-describedby="otDescribedBy"
                data-test="org-type-new"
              >
                <option
                  v-for="o in orgTypes"
                  :key="o.value"
                  :value="o.value"
                  :disabled="!o.available"
                >
                  {{ typeOptionText(o, t) }}
                </option>
              </Select>
              <HelpText
                v-if="otChart"
                id="org-type-chart"
                data-test="org-type-chart"
                >{{ t('setup.chartOfType', { chart: otChart }) }}</HelpText
              >
              <HelpText
                v-if="otBrings"
                id="org-type-brings"
                data-test="org-type-brings"
                ><WholeText :text="otBrings"
              /></HelpText>
              <HelpText
                v-if="otNotCoveredHere"
                id="org-type-not-covered"
                data-test="org-type-not-covered"
                >{{ t('orgType.foundationNotCovered') }}</HelpText
              >
              <HelpText
                v-if="otTakesBack && otHeld"
                id="org-type-take-back"
                data-test="org-type-take-back"
                >{{
                  t('settings.orgType.takeBackHelp', {
                    date: otHeld.effectiveFrom,
                    type: typeInSentence(
                      otHeld.value,
                      t,
                      typeLabel(otHeld.value)
                    ),
                  })
                }}</HelpText
              >
            </div>
            <p v-else-if="otBrings" data-test="org-type-brings">
              <WholeText :text="otBrings" />
            </p>
            <Notice
              v-if="otOwnBooks"
              level="attention"
              :title="t('settings.orgType.ownBooks.title')"
              data-test="org-type-own-books"
            >
              <p>{{ t('settings.orgType.ownBooks.what') }}</p>
              <!-- A change to micro waits for a fiscal year's start. -->
              <p v-if="otNew !== 'micro'" class="mt-1">
                {{ t('settings.orgType.ownBooks.vat') }}
              </p>
              <template #action>
                <router-link
                  :to="{ name: 'companies' }"
                  class="link"
                  data-test="org-type-own-books-open"
                  >{{ t('settings.orgType.ownBooks.open') }}</router-link
                >
              </template>
            </Notice>
            <!-- ui r155b (issue 101, Product/UX r152b S3-1): an S election's day,
           this fiscal year's start or the next's; the late-election line
           under this year's only. -->
            <fieldset
              v-if="otSElection && otYearDays"
              class="space-y-2"
              data-test="org-type-s-from"
            >
              <legend class="text-sm font-medium mb-1">
                {{
                  t(
                    foundationTo(otNew)
                      ? 'settings.orgType.foundationFrom'
                      : 'settings.orgType.sElectionFrom'
                  )
                }}
              </legend>
              <label
                class="radio flex flex-wrap items-center gap-2 break-words"
              >
                <input
                  id="org-type-s-from-this"
                  type="radio"
                  class="h-4 w-4"
                  name="org-type-s-from"
                  value="thisFiscalYear"
                  :checked="otSFrom === 'thisFiscalYear'"
                  aria-describedby="org-type-s-late"
                  autocomplete="off"
                  data-test="org-type-s-from-this"
                  @change="pickSFrom('thisFiscalYear')"
                />
                <span class="min-w-0 flex-1" data-test="radio-words">{{
                  t('settings.orgType.sElectionThisYear', {
                    date: otYearDays.thisFiscalYear,
                  })
                }}</span>
              </label>
              <!-- ui r181 (issue 105): a foundation's change has the preparer's
             line instead (Product/UX words-105 A2, 105-1 S3 the way back). -->
              <HelpText id="org-type-s-late" data-test="org-type-s-late">{{
                t(
                  foundationTo(otNew) === 'into'
                    ? 'settings.orgType.foundationPreparerInto'
                    : foundationTo(otNew) === 'out'
                    ? 'settings.orgType.foundationPreparerOut'
                    : 'settings.orgType.sElectionLate'
                )
              }}</HelpText>
              <label
                class="radio flex flex-wrap items-center gap-2 break-words"
              >
                <input
                  type="radio"
                  class="h-4 w-4"
                  name="org-type-s-from"
                  value="nextFiscalYear"
                  :checked="otSFrom === 'nextFiscalYear'"
                  autocomplete="off"
                  data-test="org-type-s-from-next"
                  @change="pickSFrom('nextFiscalYear')"
                />
                <span class="min-w-0 flex-1" data-test="radio-words">{{
                  t('settings.orgType.sElectionNextYear', {
                    date: otYearDays.nextFiscalYear,
                  })
                }}</span>
              </label>
              <FieldError
                v-if="otSFromMissing"
                field="organizationTypeFrom"
                data-test="org-type-s-from-missing"
                >{{
                  t(
                    foundationTo(otNew)
                      ? 'settings.orgType.foundationFromMissing'
                      : 'settings.orgType.sElectionMissing'
                  )
                }}</FieldError
              >
            </fieldset>
          </SettingsRow>
        </CompanyGroup>

        <!-- task set3 (issue 142): Tax (TaxGroup): Vietnam's rows; set4 (issue 143) a US corporation's tax depreciation. -->
        <TaxGroup
          v-if="current !== null"
          ref="taxGroup"
          :micro-group="microGroup"
          :this-year-start="thisYearStart"
          :household="household"
          :cit="citShown"
          :tax-dep="taxDep"
          :vat-cut="vatCut"
          :vat-method="vatMethod"
          :input-vat-change="inputVatChange"
          :s-corp="orgType === 's-corp'"
          :sg-cit="sgCit"
          :owner="isOwnerSignIn()"
          :reload="reloadSettings"
        />

        <!-- task set3 (Product/UX Q1): Owners and members. A register's forms
         sit under its summary row (the row's body) until it has a page. -->
        <SettingsGroup
          v-if="
            current !== null &&
            (sCorpCard || partners || cooperative || association)
          "
          id-base="set-owners"
          :title="t('settings.group.owners')"
          data-group="owners"
        >
          <!-- task set5 (issue 147): the shareholders register on its page;
           the opening AAA keeps its row, today's form in its body. -->
          <SettingsRow
            v-if="sCorpCard"
            kind="open"
            id-base="s-corp"
            :label="t('sCorp.shareholders.title')"
            :value="shareholdersLine(shareholding, t, num, tn)"
            :to="{ name: 'shareholders' }"
            data-row="s-corp"
            data-test="s-corp-card"
          />
          <SettingsRow
            v-if="sCorpCard"
            kind="open"
            id-base="s-corp-aaa-row"
            :label="t('sCorp.aaa.title')"
            :value="aaaRowValue"
            data-row="s-corp-aaa"
          >
            <template #body>
              <SCorpCard
                part="aaa"
                in-row
                :shareholding="shareholding"
                :figures="sCorpFigures"
                :owner="isOwnerSignIn()"
                :first-day="sCorpFirstDay"
                :first-year="sCorpFirstYear"
                @saved="load"
              />
            </template>
          </SettingsRow>
          <!-- task set5: the partners register on its page; how a year is
           split keeps its row where it can matter (task u126:
           ?focus=partners-allocation&year= opens its form on that year). -->
          <SettingsRow
            v-if="partners"
            kind="open"
            id-base="partners"
            :label="t('partners.title')"
            :value="partnersLine(partners, t, num, tn)"
            :to="{ name: 'partners' }"
            data-row="partners"
            data-test="partners-card"
          />
          <SettingsRow
            v-if="partners && allocationMatters(partners)"
            kind="open"
            id-base="partners-alloc-row"
            :label="t('partners.alloc.title')"
            :value="allocRowValue"
            data-row="partners-allocation"
          >
            <template #body>
              <PartnersCard
                part="alloc"
                :partners="partners"
                :owner="isOwnerSignIn()"
                :open-alloc-year="
                  route?.query.focus === 'partners-allocation'
                    ? String(route.query.year ?? '')
                    : undefined
                "
                @saved="load"
              />
            </template>
          </SettingsRow>
          <!-- task k113: a cooperative's charter; its members on their page. -->
          <SettingsRow
            v-if="cooperative"
            kind="open"
            id-base="coop-charter"
            :label="t('coop.card.title')"
            :value="charterLine(cooperative, t, num)"
            data-row="coop-charter"
            data-test="coop-charter-card"
          >
            <!-- Task ga8 (issue 169, Product/UX ga8 ask 2): its dates stay
                 whole (it split "2025-01-01" at 320). -->
            <template #value
              ><WholeText :text="charterLine(cooperative, t, num)"
            /></template>
            <template #body>
              <!-- Task ga8 (G3, issue 169): the preview is an attention at
                   its item, as on the cooperative's members page. -->
              <Notice level="attention" data-test="coop-preview">{{
                t('coop.preview')
              }}</Notice>
              <CoopCharterCard
                :cooperative="cooperative"
                :owner="isOwnerSignIn()"
                @saved="load"
              />
            </template>
          </SettingsRow>
          <SettingsRow
            v-if="cooperative"
            kind="open"
            id-base="coop-members"
            :label="t('settings.owners.members')"
            :value="t('settings.owners.membersValue')"
            :to="{ name: 'coop-members' }"
            data-row="coop-members"
          />
          <!-- task set3 P3 (Product/UX S2-1): an association's kind and its
           late-fee rule, change rows; units on their page. -->
          <AssociationRows
            v-if="association"
            ref="associationRows"
            :association="association"
            :owner="isOwnerSignIn()"
            :reload="load"
          />
          <SettingsRow
            v-if="association"
            kind="open"
            id-base="units"
            :label="t('settings.owners.units')"
            :value="t('settings.owners.unitsValue')"
            :to="{ name: 'units' }"
            data-row="units"
          />
        </SettingsGroup>

        <!-- task set3 (Q3): Approvals. -->
        <SettingsGroup
          v-if="current !== null"
          id-base="set-approvals"
          :title="t('settings.group.approvals')"
          data-group="approvals"
        >
          <SettingsRow
            v-if="view"
            kind="open"
            id-base="who-approves"
            :label="t('settings.who.title')"
            :value="whoApproves"
            :to="{ name: 'credentials' }"
            :link-label="t('settings.agentSet.people.signIns')"
            data-row="who-approves"
          />
          <!-- Issue 359: who has to approve what. -->
          <SettingsRow
            v-if="view && isOwnerSignIn()"
            kind="open"
            id-base="approval-rules"
            :label="t('rules.title')"
            :value="t('rules.settingsValue')"
            :to="{ name: 'approval-rules' }"
            data-row="approval-rules"
          />
          <!-- Issue 360: on the approver's own device. -->
          <SettingsRow
            v-if="view && isOwnerSignIn()"
            kind="open"
            id-base="passkeys"
            :label="t('passkeys.title')"
            :value="t('passkeys.settingsValue')"
            :to="{ name: 'passkeys' }"
            data-row="passkeys"
          />
          <!-- Issue 361: rows that another program changed. -->
          <SettingsRow
            v-if="view && isOwnerSignIn()"
            kind="open"
            id-base="books-check"
            :label="t('booksCheck.title')"
            :value="
              t(
                recordIsOff
                  ? 'booksCheck.settingsOff'
                  : 'booksCheck.settingsValue'
              )
            "
            :to="{ name: 'books-check' }"
            data-row="books-check"
          />
          <!-- Issue 413: notes from Frappe Books with a wrong total. -->
          <SettingsRow
            v-if="view && isOwnerSignIn() && hasNoteTotals"
            kind="open"
            id-base="note-totals"
            :label="t('noteTotals.title')"
            :value="t('noteTotals.settingsValue')"
            :to="{ name: 'note-totals' }"
            data-row="note-totals"
          />
          <!-- Issue 416: open amounts from Frappe Books. -->
          <SettingsRow
            v-if="view && isOwnerSignIn() && hasOpenAmounts"
            kind="open"
            id-base="open-amounts"
            :label="t('openAmounts.title')"
            :value="t('openAmounts.settingsValue')"
            :to="{ name: 'open-amounts' }"
            data-row="open-amounts"
          />
          <!-- Issue 310: whom the agent may ask about a transaction. -->
          <SettingsRow
            v-if="view && isOwnerSignIn()"
            kind="open"
            id-base="asking"
            :label="t('asking.title')"
            :value="
              asksPeople === null ? '' : t(asksPeople ? 'asking.on' : 'asking.off')
            "
            :help="t('asking.settingsHelp')"
            :to="{ name: 'asking' }"
            data-row="asking"
          />
          <SettingsRow
            kind="change"
            id-base="second-approver"
            focus-checked="second-approver"
            :label="t('settings.second.title')"
            :value="t(current ? 'settings.on' : 'settings.off')"
            :read-only="!isOwnerSignIn()"
            :dirty="secondNew !== current"
            :saving="sending && pending.kind === 'second'"
            :error="rowError('second')"
            :saved="rowSaved.second"
            data-row="second-approver"
            data-test="second-approver"
            @open="openSecondRow"
            @save="saveSecondRow"
          >
            <template #value
              ><span data-test="second-state">{{
                t(current ? 'settings.on' : 'settings.off')
              }}</span></template
            >
            <template #help>{{ t('settings.second.short') }}</template>
            <HelpText>{{ t('settings.second.what') }}</HelpText>
            <fieldset class="space-y-2">
              <legend class="text-sm font-medium mb-1">
                {{ t('settings.second.switch') }}
              </legend>
              <label
                v-for="o in [true, false]"
                :key="String(o)"
                class="radio break-words"
              >
                <input
                  type="radio"
                  name="second-approver"
                  :checked="secondNew === o"
                  autocomplete="off"
                  :data-test="o ? 'second-on' : 'second-off'"
                  @change="secondNew = o"
                />
                <span class="min-w-0 flex-1" data-test="radio-words">{{
                  t(
                    o ? 'settings.second.onChoice' : 'settings.second.offChoice'
                  )
                }}</span>
              </label>
            </fieldset>
          </SettingsRow>
          <DraftsForRow
            v-if="draftsFor !== undefined"
            ref="draftsRow"
            :drafts-for="draftsFor"
            :require-second-approver="!!current"
            :credentials="credentials"
            :owner="isOwnerSignIn()"
            :reload="reloadSettings"
          />
          <SettingsRow
            kind="change"
            id-base="po-threshold"
            focus-checked="po-threshold"
            :label="t('settings.threshold.title')"
            :read-only="!isOwnerSignIn()"
            :dirty="thresholdDirty"
            :saving="sending && pending.kind === 'threshold'"
            :error="rowError('threshold')"
            :field-error="!!thIssue"
            :saved="rowSaved.threshold"
            data-row="po-threshold"
            data-test="po-threshold"
            @open="openThresholdRow"
            @save="saveThresholdRow"
          >
            <template #value
              ><span data-test="threshold-state">{{
                thresholdValue(threshold)
              }}</span></template
            >
            <template #help>{{ t('settings.threshold.short') }}</template>
            <HelpText>{{ t('settings.threshold.what') }}</HelpText>
            <fieldset class="space-y-2" data-field="threshold">
              <legend class="text-sm font-medium mb-1">
                {{ t('settings.threshold.title') }}
              </legend>
              <label class="radio break-words">
                <input
                  type="radio"
                  name="po-threshold"
                  :checked="thMode === 'none'"
                  autocomplete="off"
                  data-test="threshold-none"
                  @change="(thMode = 'none'), (thIssue = null)"
                />
                <span class="min-w-0 flex-1" data-test="radio-words">{{
                  t('settings.threshold.noneChoice')
                }}</span>
              </label>
              <label class="radio break-words">
                <input
                  type="radio"
                  name="po-threshold"
                  :checked="thMode === 'above'"
                  autocomplete="off"
                  data-test="threshold-above"
                  @change="thMode = 'above'"
                />
                <span class="min-w-0 flex-1" data-test="radio-words">{{
                  t('settings.threshold.aboveChoice')
                }}</span>
              </label>
              <div v-if="thMode === 'above'" class="ui-setting-field">
                <Label for="threshold-amount">{{
                  t('settings.threshold.amount', { currency: companyCurrency })
                }}</Label>
                <Input
                  id="threshold-amount"
                  v-model="thAmount"
                  inputmode="decimal"
                  autocomplete="off"
                  class="w-48 tnum"
                  :aria-invalid="!!thIssue || undefined"
                  :aria-describedby="
                    thIssue
                      ? 'threshold-help threshold-issue'
                      : 'threshold-help'
                  "
                  data-test="threshold-amount"
                  @update:model-value="thIssue = null"
                />
                <TypedNumber
                  class="w-48"
                  :text="thAmount"
                  :how="thDecimals"
                  :currency="companyCurrency ?? ''"
                />
                <HelpText id="threshold-help">{{
                  t('settings.threshold.zeroHelpRow')
                }}</HelpText>
                <FieldError
                  v-if="thIssue"
                  id="threshold-issue"
                  field="threshold"
                  >{{ t(thIssue.key, thIssue.params) }}</FieldError
                >
              </div>
            </fieldset>
          </SettingsRow>
          <SettingsRow
            v-if="view"
            kind="open"
            id-base="books-closed"
            :label="t('settings.lock.title')"
            :value="
              view.approvals.lockDate
                ? view.approvals.lockDate
                : t('settings.lock.none')
            "
            :help="t('settings.lock.what')"
            :to="{ name: 'month-end' }"
            :link-label="t('settings.lock.open')"
            data-row="books-closed"
          />
        </SettingsGroup>

        <!-- Issue 241: Lenders (CovenantsGroup): each lender's covenants,
         after Approvals: the owner's own decisions together. -->
        <CovenantsGroup
          v-if="current !== null"
          :sets="covenantSets"
          :owner="isOwnerSignIn()"
          :reload="reloadSettings"
        />

        <!-- task set3: Selling, Stock, Accounts Pacioli posts to, Your agent
         and people (SettingsAgentGroups, from GET /api/view/settings). -->
        <SettingsAgentGroups
          v-if="current !== null"
          :view="view"
          :chart="company?.chart"
          selling
        >
          <template #selling>
            <!-- ui r157 (issue 74): card clearing, a change row (task set3 P3). -->
            <CardClearingRow
              ref="cardRow"
              :owner="isOwnerSignIn()"
              :reload="load"
            />
            <!-- ui r158 (issue 114): a Vietnamese company's e-invoice template
             and series, a change row (task set3 P3b). -->
            <EInvoiceRow
              v-if="einvoice"
              ref="einvRow"
              :settings="einvoice"
              :owner="isOwnerSignIn()"
              :reload="load"
            />
          </template>
        </SettingsAgentGroups>

        <!-- Issue 376: the books, or a copy. -->
        <CompanyFileGroup
          v-if="current !== null && !fileFirst"
          @recorded="readLog"
        />

        <!-- Issue 362: the backups and their room (GET /api/view/backups). -->
        <BackupsGroup v-if="current !== null" />

        <SettingsGroup
          id-base="set-log"
          :title="t('settings.log.title')"
          data-group="log"
          data-test="approver-actions"
        >
          <div class="settings-log">
            <p v-if="!loading && !actions.length" class="text-text-muted">
              {{ t('settings.log.empty') }}
            </p>
            <!-- While the page's content is under 52 rem (a phone, the 560 px
           panel, 1024 px with the sidebar) each action is a card, every
           fact labelled (task w1215, Product/UX ask 1 S3-1). A second-approver change reads "Off → On";
           #53's threshold names itself ("Purchase order sign-off: …"). -->
            <table
              v-else-if="actions.length"
              class="tbl tbl-cards tbl-cards-content"
              role="table"
              data-test="actions-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('settings.log.id') }}</th>
                  <th role="columnheader">{{ zoned(t('settings.log.at')) }}</th>
                  <th role="columnheader">{{ t('settings.log.who') }}</th>
                  <th role="columnheader">
                    {{ t('settings.log.change') }}
                  </th>
                  <th role="columnheader">{{ t('settings.log.reason') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr v-for="a in actions" :key="a.id" role="row" :data-id="a.id">
                  <td class="id whitespace-nowrap" role="cell">{{ a.id }}</td>
                  <td role="cell" :data-label="zoned(t('settings.log.at'))">
                    <span class="whitespace-nowrap">{{ whenBare(a.at) }}</span>
                  </td>
                  <td role="cell" :data-label="t('settings.log.who')">
                    {{
                      a.approverKind === 'system'
                        ? t('approverKind.system')
                        : t('decision.label', {
                            kind: t(`approverKind.${a.approverKind}`),
                            id: a.approverId,
                          })
                    }}
                  </td>
                  <!-- Task ga8 (Product/UX ga8 ask 2): document numbers and
                       dates in a change and its reason stay whole. -->
                  <td role="cell" :data-label="t('settings.log.change')">
                    <WholeText
                      :text="
                        a.action === 'set_require_second_approver'
                          ? change(a)
                          : a.action === 'set_purchase_order_approval_above'
                          ? thresholdChange(a)
                          : a.action === 'set_company_time_zone'
                          ? zoneChange(a)
                          : a.action === 'approver_key_replaced'
                          ? keyChange(a)
                          : a.action === 'set_organization_type'
                          ? typeChange(a)
                          : a.action === 'set_micro_tax_group'
                          ? groupChange(a)
                          : a.action === 'set_sg_identifiers'
                          ? sgLogWords(a.detail, t)
                          : a.action === 'set_company_tax_code' ||
                            a.action === 'set_company_contact'
                          ? companyLogWords(a.action, a.detail, t)
                          : actionWords(a)
                      "
                    />
                  </td>
                  <td
                    class="log-reason break-words"
                    role="cell"
                    :data-label="t('settings.log.reason')"
                  >
                    <WholeText
                      :text="
                        a.action === 'approver_key_replaced'
                          ? t('settings.log.keyReplacedReason')
                          : a.reason
                      "
                    />
                  </td>
                </tr>
              </tbody>
            </table>
            <Button
              v-if="more"
              variant="outline"
              :loading="loadingMore"
              data-test="actions-more"
              @click="showOlder"
            >
              {{ t('settings.log.more') }}
            </Button>
          </div>
        </SettingsGroup>
      </div>
    </StateBlock>

    <Dialog
      id="settings-confirm"
      :open="confirming"
      :dismissal="
        !sending && (pending.kind === 'second' || pending.kind === 'threshold')
          ? 'quick'
          : 'explicit'
      "
      role="alertdialog"
      data-test="settings-confirm"
      @close="goBack"
    >
      <template #title>
        {{
          pending.kind === 'threshold'
            ? t(
                pending.value === null
                  ? 'settings.threshold.confirmClear'
                  : 'settings.threshold.confirmSet',
                { state: thresholdWords(pending.value) }
              )
            : pending.kind === 'orgType'
            ? otHeld && pending.value === orgType
              ? t('settings.orgType.confirmTakeBack', {
                  type: typeInSentence(
                    otHeld.value,
                    t,
                    typeLabel(otHeld.value)
                  ),
                  date: otHeld.effectiveFrom,
                })
              : t('settings.orgType.confirm', {
                  type: typeInSentence(pending.value, t),
                })
            : pending.kind === 'zone'
            ? pending.value === null
              ? t(
                  backToUtc
                    ? 'settings.zone.confirmUtc'
                    : 'settings.zone.confirmCountry'
                )
              : t('settings.zone.confirmSet', {
                  zone: zoneWords(pending.value, session.lang),
                })
            : t(next ? 'settings.confirm.on' : 'settings.confirm.off')
        }}
      </template>
      <template #description>
        <p>
          {{
            pending.kind === 'threshold'
              ? t('settings.threshold.confirmWhat')
              : pending.kind === 'orgType'
              ? otChartChange
                ? t(otChartChange.key, { chart: otChartChange.chart })
                : t('settings.orgType.confirmWhat')
              : pending.kind === 'zone' && pending.value === null && backToUtc
              ? t(
                  countryCase === 'several'
                    ? 'settings.zone.confirmUtcWhatSeveral'
                    : 'settings.zone.confirmUtcWhat',
                  { country }
                )
              : pending.kind === 'zone'
              ? t('settings.zone.confirmWhat')
              : t(next ? 'settings.confirm.onWhat' : 'settings.confirm.offWhat')
          }}
        </p>
        <p v-if="otWaits" data-test="settings-confirm-waits">{{ otWaits }}</p>
        <p
          v-if="otSElectionWords"
          class="font-medium"
          data-test="settings-confirm-s-election"
        >
          {{ otSElectionWords }}
        </p>
        <p
          v-if="otHouseholdToday"
          class="font-medium"
          data-test="settings-confirm-household"
        >
          {{ otHouseholdToday }}
        </p>
      </template>
      <div class="space-y-2">
        <p class="font-semibold">
          {{
            t('decide.confirmAs', {
              label: t('decision.label', {
                kind: t('approverKind.human'),
                id: session.name,
              }),
            })
          }}
        </p>
        <!-- task set3 (Q3): the reason comes from the row, shown read only. -->
        <p class="whitespace-pre-wrap break-words">
          {{ t('decide.confirmReason', { reason: activeReason }) }}
        </p>
        <Alert
          v-if="sendError"
          tone="error"
          tabindex="-1"
          data-test="settings-error"
          >{{ sendError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="settings-cancel"
          @click="goBack"
        >
          {{ t('decide.cancel') }}
        </Button>
        <Button
          v-if="!sendRefused"
          :loading="sending"
          data-test="settings-send"
          @click="send"
        >
          {{
            t(
              pending.kind === 'orgType' && otHeld && pending.value === orgType
                ? 'settings.orgType.takeBackSend'
                : 'settings.confirm.send'
            )
          }}
        </Button>
      </template>
    </Dialog>
  </div>
</template>

<style>
/* task set3: the approver actions sit in their group's card, padded like a
   row; the table keeps its own card form below 640 px. */
.settings-log {
  padding: 0.875rem 1rem;
  min-width: 0;
}
/* Task w1215 (hh6 follow-up 17, Product/UX ask 1 S3-1): the log never
   pushes the page sideways. A long word in a reason (a link or a code,
   typed by a person) breaks anywhere, so it doesn't set the table's least
   width; the other cells keep their words whole. The When cell may wrap,
   its date and time moving whole under the label (S3-2): with the label in
   front, one line ran 9 px past a 320 px card in vi. */
.settings-log td.log-reason {
  overflow-wrap: anywhere;
}
</style>
