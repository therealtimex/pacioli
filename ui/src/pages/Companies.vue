<script setup lang="ts">
/**
 * #46 (lead r63): the companies of this installation.
 * - The company this token is for (GET /api/session), and how to switch:
 *   sign out, then sign in with the other company's approver token. There
 *   is no picker across tokens, and no token is kept for another company.
 * - For the owner (main's approver token): every company, the folders that
 *   didn't open with their reason in words, and New company (POST
 *   /api/companies). The two new tokens are shown once, here, in memory
 *   only: never in browser storage, never in the URL, never logged; gone
 *   when the page is left or the owner says they are saved.
 * - Anyone else: their own company, and plainly that only the owner sees
 *   every company and makes new ones (the server answers 403 owner_only).
 * - #64 (lead r66), the owner: rename, archive (a reason; the approved work
 *   not yet posted that stops it, linked), the archived companies with
 *   Unarchive (the backup it made, said), and a company's approver token
 *   (never main's) after a confirmation, shown once like New company's.
 *   Every action sends the owner's name and a reason (main's action log).
 *   New company's country comes from the server's list; its currency,
 *   chart and fiscal year are filled from it, as on the setup page.
 * - #68 (lead r85 Q3 option A; Product/UX S1-1, S3-8), the owner: any open
 *   company's agent key, main's too, after a confirmation, shown like an
 *   approver token and recorded. Before the first further company the form
 *   says every agent will need its own company's key; when one open
 *   company becomes two (made, or unarchived: agentKeysNowRequired) a
 *   "Connect your agents" step offers main's agent key.
 * - #83 P3 (lead r101, r106, r108; Product/UX S2-1, S3-4, S4-7, S4-8), the
 *   owner: each company's RealTimeX workspace and since when (or that the
 *   first workspace its agent calls from will keep it), Replace agent key,
 *   Unlink and Link (each with a reason and a confirmation, recorded), a
 *   flag on the row while the company's agent key is refused for its
 *   workspace, and `?company=<id>` (Home's "Open Companies" for those
 *   alerts) lands on that company's row. Refusals in words only; the code
 *   is a data attribute (Product/UX r121 e).
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  brokenReasonKey,
  companyFromQuery,
  COMPANY_REFUSALS,
  emptyNewCompany,
  newCompanyBody,
  newCompanyIssues,
  ownerAct,
  pendingWork,
  renameIssue,
  suggestedId,
  withCountry,
  latestRefusalAt,
  refusalLineKey,
  shownRefusalLines,
  sinceKey,
  tieRefusals,
  refusedBeforeLink,
  workspaceSlugIssue,
  type BrokenCompany,
  type CompaniesView,
  type MadeCompany,
  type NewCompanyForm,
} from '../lib/companies';
import { copyLine } from '../lib/companyCopy';
import {
  fiscalYearEnd,
  fiscalYearStartFrom,
  offersNonprofitChart,
  refusalWords,
  typesOf,
  withOrganizationType,
} from '../lib/setup';
import {
  typeBrings,
  typeOptionText,
  typesLater,
} from '../lib/organizationType';
import SetupTimeZone from '../components/SetupTimeZone.vue';
import { checkZoneField } from '../lib/zone';
import { today, when, whenBare, zoned } from '../lib/format';
import { leave } from '../lib/leave';
import { isPasswordSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { newCompanyFill } from '../lib/withdrawnCurrency';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import SettingsGroup from '../components/ui/SettingsGroup.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import DateField from '../components/ui/DateField.vue';
import Dialog from '../components/ui/Dialog.vue';
import Select from '../components/ui/Select.vue';
import Textarea from '../components/ui/Textarea.vue';
import WholeText from '../components/WholeText.vue';

usePageTitle(() => t('companies.title'));
const router = useRouter();
const route = useRoute();
const list = useLoad(async () => api.companies(token()));
/**
 * #83 P3: Home's "Open Companies" for a workspace alert names the company
 * (`?company=<id>`): its row is marked, scrolled to and focused, once.
 */
const landed = ref<string | null>(companyFromQuery(route.query.company));
onMounted(async () => {
  await list.load();
  if (await fillFromWithdrawn()) return;
  if (!landed.value) return;
  await nextTick();
  const row = document.querySelector<HTMLElement>(
    `[data-test="companies-row"][data-company="${landed.value}"]`
  );
  if (!row) return;
  row.scrollIntoView?.({ block: 'center' });
  row.focus();
});
/**
 * Issue 168 (task cur2, Product/UX cur2 ask 2 Q2): Home's "Set up a company
 * in euro" fills the New company form from the company kept in a currency
 * no longer in use (lib/withdrawnCurrency newCompanyLink): the country first
 * (its chart and defaults), then its type, then the name, currency and
 * fiscal year given. The owner checks it and presses Create. The form is
 * below the first screen, so it's brought into view with focus on its
 * first field. True when it was such a link and the form is here.
 */
async function fillFromWithdrawn(): Promise<boolean> {
  const fill = newCompanyFill(route.query);
  if (!fill) return false;
  chooseCountry(fill.country);
  if (fill.organizationType) chooseType(fill.organizationType);
  const { country: _country, organizationType: _type, ...rest } = fill;
  Object.assign(form, rest);
  await nextTick();
  const first = document.querySelector<HTMLElement>('#companies-name');
  if (!first) return false;
  first.scrollIntoView?.({ block: 'center' });
  first.focus();
  return true;
}
const view = computed<CompaniesView | null>(() => list.data.value);
/** A company's name by its id, for a notice; the id where none is known. */
const companyName = (id: string) =>
  view.value?.companies.find((c) => c.id === id)?.name || id;
/** Task a5l: the list's StateBlock (a read again keeps the page). */
const listState = computed(() =>
  view.value ? 'ready' : list.error.value ? 'error' : 'loading'
);
const brokenWords = (b: BrokenCompany) => {
  // Issue 387 (v0.4.59): a newer file names the version it asks for.
  if (b.reason === 'newer_file' && b.needs)
    return t('companies.broken.newerFileNeeds', { needs: b.needs });
  if (b.cut) {
    const { table, rows, missing, backup } = b.cut;
    const params = { table, rows: String(rows), missing: String(missing) };
    return backup
      ? t('companies.broken.updateCutOffBackup', {
          ...params,
          backup: backup.file,
          backupRows: String(backup.rows),
        })
      : t('companies.broken.updateCutOffNoBackup', params);
  }
  const k = brokenReasonKey(b.reason);
  return k ? t(k) : b.reason;
};
/**
 * #83 P4 (Product/UX on 727d3146): the count spans the alert's reasons, so
 * more than one says since when, not "of this reason".
 */
const refusedCountWords = (r: { count: number; firstAt?: string }) =>
  r.count > 1 && r.firstAt
    ? aroundDate(
        tn('companies.workspace.refusedSince', r.count, { since: DATE_MARK }),
        r.firstAt
      )
    : aroundDate(tn('companies.workspace.refusedCount', r.count), null);
/**
 * lead r113 (Product/UX S4-4): a sentence's date stays on one line ("2026-12-"
 * / "06 22:43" was split). The sentence is translated with a mark where the
 * date goes and cut there, so the date can sit in a <time> that doesn't wrap.
 * The text read is the same as before. A sentence without a date has none.
 */
const DATE_MARK = '\u0001';
function aroundDate(
  text: string,
  iso: string | null | undefined
): { before: string; at: string; iso: string; after: string } {
  const i = text.indexOf(DATE_MARK);
  return i < 0
    ? { before: text, at: '', iso: '', after: '' }
    : {
        before: text.slice(0, i),
        at: when(iso),
        iso: iso ?? '',
        after: text.slice(i + DATE_MARK.length),
      };
}
/** #83 P4: the other companies of a contest, by name where it has one. */
const contestNames = (ids: readonly string[]) =>
  ids
    .map((id) => view.value?.companies.find((x) => x.id === id)?.name ?? id)
    .join(', ');
/**
 * tools r124 (lead r122 S3): an archived company's name for a row's words
 * (the archived list, or the open list once it's back), null when unknown.
 */
const archivedName = (id: string | undefined): string | null =>
  !id
    ? null
    : view.value?.archived?.find((x) => x.id === id)?.name ??
      view.value?.companies.find((x) => x.id === id)?.name ??
      null;

// ------------------------------------------------------------ new company
/** #64: the server's countries (the owner's list); none from an older one. */
const countries = computed(() => view.value?.countries ?? []);
const form = reactive<NewCompanyForm>(emptyNewCompany());
const chosen = computed(
  () => countries.value.find((c) => c.name === form.country) ?? null
);
/** A country chosen from the list fills its currency, chart and year. */
function chooseCountry(name: string) {
  const c = countries.value.find((x) => x.name === name);
  if (c) Object.assign(form, withCountry(form, c, today()));
  else form.country = name;
}
/** issue 107/98 (core r95): the chosen country's types; a type brings its chart. */
const types = computed(() => typesOf(chosen.value));
function chooseType(v: string) {
  if (chosen.value)
    Object.assign(form, withOrganizationType(form, chosen.value, v));
}
// Either day of the fiscal year fills the other (one year apart).
function setStart(v: string) {
  form.fiscalYearStart = v;
  const e = fiscalYearEnd(v);
  if (e) form.fiscalYearEnd = e;
}
function setEnd(v: string) {
  form.fiscalYearEnd = v;
  const s = fiscalYearStartFrom(v);
  if (s) form.fiscalYearStart = s;
}
/** The id follows the name until the owner types one of their own. */
const idTouched = ref(false);
watch(
  () => form.companyName,
  (name) => {
    if (!idTouched.value) form.id = suggestedId(name);
  }
);
const tried = ref(false);
const issues = computed(() =>
  tried.value ? newCompanyIssues(form, countries.value) : {}
);
const sending = ref(false);
const sendError = ref('');
/** The new company and its two tokens: this page's memory, nowhere else. */
const made = ref<MadeCompany | null>(null);
const copied = ref('');

/**
 * A refusal in words. Product/UX (#83 r121 e): no "(code)" on the page; the
 * code goes on the alert as `data-code` (refusalCode).
 */
function refusal(err: unknown): string {
  if (err instanceof ApiError) {
    const k = COMPANY_REFUSALS[err.code];
    // Through a web server: the tunnel and the page, with the server's port.
    if (k) return refusalWords(t, k, err.details);
  }
  return handleError(err);
}
const refusalCode = (err: unknown): string | undefined =>
  err instanceof ApiError ? err.code : undefined;
const sendErrorCode = ref<string | undefined>();
/**
 * ui r135 (S4 1): the server's refusal of the zone, at the zone field (as
 * on the setup page), from the quoted name on; gone once the zone changes.
 */
const zoneIssue = ref('');
watch(
  () => form.timeZone,
  () => (zoneIssue.value = '')
);

async function create() {
  tried.value = true;
  sendError.value = '';
  if (Object.keys(newCompanyIssues(form, countries.value)).length) return;
  // ui r136 (Product/UX S3 1): a zone name the list doesn't have is said at
  // the field, in the page's language, before anything is sent.
  if (chosen.value && chosen.value.timeZone === null) {
    const z = checkZoneField(
      form.timeZone,
      chosen.value.timeZones,
      session.lang,
      t
    );
    if ('issue' in z) {
      zoneIssue.value = z.issue;
      void focusAfter('#companies-zone');
      return;
    }
    if (z.zone) form.timeZone = z.zone;
  }
  sending.value = true;
  try {
    made.value = await api.newCompany(
      token(),
      newCompanyBody(form, countries.value)
    );
    keysNowRequired.value = made.value.agentKeysNowRequired === true;
    Object.assign(form, emptyNewCompany());
    idTouched.value = false;
    tried.value = false;
    copied.value = '';
    // The new company's keys stay on the page while the list reloads.
    await list.load({ keep: true });
  } catch (err) {
    const field =
      err instanceof ApiError
        ? (err.details as { field?: unknown } | null | undefined)?.field
        : undefined;
    if (field === 'timeZone' && err instanceof ApiError) {
      zoneIssue.value = err.message;
      void focusAfter('#companies-zone');
    } else {
      sendError.value = refusal(err);
      sendErrorCode.value = refusalCode(err);
    }
  } finally {
    sending.value = false;
  }
}

async function copy(which: 'approverToken' | 'agentToken') {
  if (!made.value) return;
  try {
    await navigator.clipboard.writeText(made.value[which]);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}
/** Saved: the tokens leave the page. */
function forget() {
  made.value = null;
  copied.value = '';
}
onBeforeUnmount(() => {
  forget();
  forgetRevealed();
});

// ------------------------------------------------- the owner's actions (#64)
type ActKind =
  | 'rename'
  | 'archive'
  | 'unarchive'
  | 'reveal'
  | 'agentKey'
  // #83 P3, the owner's workspace actions.
  | 'replaceKey'
  | 'unlink'
  | 'link';
const act = ref<{
  kind: ActKind;
  id: string;
  name: string;
  /** #83 P3: the workspace the company is linked to, for the words. */
  slug: string;
  /** lead r113 (S4-3): its tie, for Link's words (what happens to the other). */
  contest: { workspaceSlug: string; with: string[] } | null;
} | null>(null);
const actReason = ref('');
/** #83 P3, Link: the workspace's slug. */
const actSlug = ref('');
const actErrorCode = ref<string | undefined>();
const actName = ref('');
const actTried = ref(false);
const actSending = ref(false);
const actError = ref('');
/** company_has_pending: the approved work not yet posted that stops it. */
const actPending = ref<{ approvals: string[]; batches: string[] } | null>(
  null
);
const notice = ref('');
/** A company's approver or agent token: this page's memory only. */
const revealed = ref<{
  id: string;
  name: string;
  which: 'approverToken' | 'agentToken';
  token: string;
  /**
   * #83 P3 (Product/UX S3-4): a replaced key: put it in the workspace's
   * secret; `slug` names the workspace when the company is linked.
   */
  replaced?: { slug: string };
} | null>(null);
/**
 * #68: one open company became two: every agent needs its own key now.
 * lead r97 (Product/UX S4 10): also when Home's installation alert sent the
 * owner here (?agents=1).
 */
const keysNowRequired = ref(!!route.query.agents);
const mainCompany = computed(
  () => view.value?.companies.find((c) => c.id === 'main') ?? null
);
/** The form's note before the first further company (one open now). */
const firstFurther = computed(() => view.value?.companies.length === 1);
const revealCopied = ref('');

function openAct(
  kind: ActKind,
  c: {
    id: string;
    name: string | null;
    workspace?: { workspaceSlug: string } | null;
    workspaceContest?: { workspaceSlug: string; with: string[] } | null;
  }
) {
  act.value = {
    kind,
    id: c.id,
    name: c.name || c.id,
    slug: c.workspace?.workspaceSlug ?? '',
    contest: c.workspaceContest ?? null,
  };
  actReason.value = '';
  actName.value = kind === 'rename' ? c.name ?? '' : '';
  actSlug.value = '';
  actTried.value = false;
  actError.value = '';
  actErrorCode.value = undefined;
  actPending.value = null;
}
function closeAct() {
  if (actSending.value) return;
  const id = act.value?.id;
  act.value = null;
  // tools r116: a dialog closed without acting: back to its row's Actions.
  if (id) void focusAfter(`#companies-actions-button-${id}`);
}

/**
 * tools r116 (lead r116 (2), Product/UX): each row's actions are in one
 * Actions disclosure, like the account menu: ordinary buttons inside, no
 * menu role. Escape closes it and puts focus back on its button; a click
 * outside closes it and leaves focus where the click put it; so does focus
 * leaving the panel (tools r118, below).
 */
const menuFor = ref<string | null>(null);
const actionsId = (id: string) => `companies-actions-button-${id}`;
const actionsButton = (id: string) => document.getElementById(actionsId(id));
function closeMenu(focus: boolean) {
  const id = menuFor.value;
  menuFor.value = null;
  if (focus && id) void focusAfter(`#${actionsId(id)}`);
}
function onMenuKey(e: KeyboardEvent) {
  pointerOnToggle = false;
  if (e.key !== 'Escape' || !menuFor.value) return;
  e.stopPropagation();
  closeMenu(true);
}
/**
 * tools r118 (lead r118, Product/UX S2 on 54959bc4): focus leaving the open
 * panel closes it, so a Tab past its last item doesn't land on the next
 * row's Actions button under it (WCAG 2.2 2.4.11), and Shift+Tab out of its
 * first item (to its own Actions button) closes it too. Focus isn't moved:
 * it's already where the person sent it. Focus moving into the panel (from
 * its Actions button, or item to item) keeps it open.
 * - No relatedTarget (focus went nowhere, or a click on something that
 *   takes no focus, as a button in Safari): left to the outside pointerdown.
 * - A pointer pressed on the row's own Actions button while focus is in the
 *   panel: its click toggles the panel shut. Closing it here first would
 *   make that click open it again.
 */
let pointerOnToggle = false;
function onMenuFocusOut(e: FocusEvent, id: string) {
  if (menuFor.value !== id) return;
  if (pointerOnToggle) {
    pointerOnToggle = false;
    return;
  }
  const to = e.relatedTarget as Node | null;
  const box = e.currentTarget as Element | null;
  const panel = box?.querySelector('[data-test="companies-actions-panel"]');
  if (to && panel && !panel.contains(to)) closeMenu(false);
}
function toggleMenu(id: string) {
  pointerOnToggle = false;
  menuFor.value = menuFor.value === id ? null : id;
}
function menuOutside(e: Event) {
  const id = menuFor.value;
  if (!id) return;
  const box = document.querySelector(`[data-actions-for="${id}"]`);
  // tools r119: the target as a Node by what it is (pointerdown's target
  // is always one), so the outside click can be pinned without a DOM.
  const target = e.target as Node | null;
  if (box && target && !box.contains(target)) closeMenu(false);
}
watch(menuFor, (id) => {
  if (typeof document === 'undefined') return;
  if (id) document.addEventListener('pointerdown', menuOutside);
  else document.removeEventListener('pointerdown', menuOutside);
});
onBeforeUnmount(() => {
  if (typeof document !== 'undefined')
    document.removeEventListener('pointerdown', menuOutside);
});
/**
 * An item: the menu closes and focus goes back to the row's Actions button
 * first, so the dialog (which returns focus to whatever opened it) hands
 * it back there when it closes. After a Link, the notice still takes it.
 */
function pick(kind: ActKind, c: Parameters<typeof openAct>[1]) {
  menuFor.value = null;
  actionsButton(c.id)?.focus();
  openAct(kind, c);
}
const actIssues = computed(() => {
  if (!actTried.value || !act.value) return {};
  const out: { reason?: string; name?: string; slug?: string } = {};
  if (!actReason.value.trim()) out.reason = 'companies.act.reasonRequired';
  if (act.value.kind === 'rename') {
    const k = renameIssue(actName.value);
    if (k) out.name = k;
  }
  if (act.value.kind === 'link') {
    const k = workspaceSlugIssue(actSlug.value);
    if (k) out.slug = k;
  }
  return out;
});
async function sendAct() {
  const a = act.value;
  if (!a) return;
  actTried.value = true;
  actError.value = '';
  actErrorCode.value = undefined;
  actPending.value = null;
  if (Object.keys(actIssues.value).length) {
    // lead r97 (Product/UX S4 12): to the first field that says what's missing.
    void focusAfter(
      actIssues.value.name
        ? '#companies-act-name'
        : actIssues.value.slug
        ? '#companies-act-slug'
        : '#companies-act-reason'
    );
    return;
  }
  const body = ownerAct(session.name, actReason.value);
  actSending.value = true;
  try {
    if (a.kind === 'archive') {
      const r = await api.archiveCompany(token(), a.id, body);
      notice.value = t('companies.done.archived', { name: a.name });
      // tools r124 (lead r122 S3): its tie of two ended, so the other
      // company is linked to that workspace now.
      if (r.settled)
        notice.value += ` ${t('companies.done.linkSettled', {
          name: contestNames([r.settled.id]),
          slug: r.settled.workspace.workspaceSlug,
        })}`;
    } else if (a.kind === 'unarchive') {
      const r = await api.unarchiveCompany(token(), a.id, body);
      keysNowRequired.value = r.agentKeysNowRequired === true;
      // The backup it made; none when the launcher didn't need one (the
      // server's reason, e.g. the same build opened it last).
      notice.value = r.backup.backup
        ? t('companies.done.unarchived', {
            name: a.name,
            backup: r.backup.backup,
          })
        : t('companies.done.unarchivedNoBackup', {
            name: a.name,
            reason: r.backup.reason,
          });
    } else if (a.kind === 'rename') {
      const r = await api.renameCompany(token(), a.id, {
        ...body,
        companyName: actName.value.trim(),
      });
      notice.value = t('companies.done.renamed', {
        before: r.before || a.id,
        after: r.after,
      });
    } else if (a.kind === 'replaceKey') {
      // #83 P3: the old key is refused from the next call; the link stays.
      const r = await api.replaceAgentKey(token(), a.id, body);
      notice.value = '';
      revealCopied.value = '';
      revealed.value = {
        id: a.id,
        name: a.name,
        which: 'agentToken',
        token: r.agentToken,
        replaced: { slug: a.slug },
      };
    } else if (a.kind === 'link') {
      const r = await api.linkWorkspace(token(), a.id, {
        ...body,
        workspaceSlug: actSlug.value.trim().toLowerCase(),
      });
      notice.value = t('companies.done.linked', {
        name: a.name,
        slug: r.workspace.workspaceSlug,
      });
      // lead r113 (S4-3): the tie it was in had one other company left,
      // which is now linked to the shared workspace.
      if (r.settled)
        notice.value += ` ${t('companies.done.linkSettled', {
          name: contestNames([r.settled.id]),
          slug: r.settled.workspace.workspaceSlug,
        })}`;
    } else if (a.kind === 'unlink') {
      const r = await api.unlinkWorkspace(token(), a.id, body);
      // Words of our own, never the server's `why` (an English sentence).
      notice.value = r.stillBound
        ? t('companies.done.unlinkStillLinked', {
            name: a.name,
            slug: r.stillBound.workspaceSlug,
          })
        : r.agentKeyReplaced
        ? t('companies.done.unlinked', { name: a.name, slug: a.slug })
        : t('companies.done.unlinkedKeyKept', { name: a.name, slug: a.slug });
      revealCopied.value = '';
      revealed.value = r.agentToken
        ? {
            id: a.id,
            name: a.name,
            which: 'agentToken',
            token: r.agentToken,
            replaced: { slug: r.stillBound?.workspaceSlug ?? '' },
          }
        : null;
    } else if (a.kind === 'agentKey') {
      const r = await api.companyAgentToken(token(), a.id, body);
      notice.value = '';
      revealCopied.value = '';
      revealed.value = {
        id: a.id,
        name: a.name,
        which: 'agentToken',
        token: r.agentToken,
      };
    } else {
      const r = await api.companyApproverToken(token(), a.id, body);
      notice.value = '';
      revealCopied.value = '';
      revealed.value = {
        id: a.id,
        name: a.name,
        which: 'approverToken',
        token: r.approverToken,
      };
    }
    act.value = null;
    // lead r97 (Product/UX r2, S3 4's last part), ui r171 (Product/UX
    // words-r171 C1): to the new card's heading, which names what appeared
    // and that it shows once; the key is the next stop (lead r99 addendum
    // 1: focusAfter waits a turn, so the closing dialog has handed focus
    // back to the row's button first).
    if (revealed.value) void focusAfter('#companies-revealed-title');
    // #83 P3 (Product/UX S3-3): after a Link, or an Unlink that kept the
    // key (no key to show), to the notice that says what happened.
    else if (notice.value && (a.kind === 'link' || a.kind === 'unlink'))
      void focusAfter('#companies-notice');
    // tools r116 (lead r116 (2)): otherwise (Rename), back to the row's
    // Actions button. Archive and Unarchive move the row between the lists:
    // the notice that says so.
    else if (a.kind === 'archive' || a.kind === 'unarchive')
      void focusAfter('#companies-notice');
    else void focusAfter(`#companies-actions-button-${a.id}`);
    // tools-verify2 r72: the list reloads with what's shown kept, so the key
    // card (and the focus on it) stays while it does.
    await list.load({ keep: true });
  } catch (err) {
    actError.value = refusal(err);
    actErrorCode.value = refusalCode(err);
    actPending.value =
      err instanceof ApiError && err.code === 'company_has_pending'
        ? pendingWork(err.details)
        : null;
    // #83 P3 (Product/UX S3-3): a refusal (main's key in the environment,
    // say) is read where it is, in the dialog.
    void focusAfter('#companies-act-error');
  } finally {
    actSending.value = false;
  }
}
async function copyRevealed() {
  if (!revealed.value) return;
  try {
    await navigator.clipboard.writeText(revealed.value.token);
    revealCopied.value = t('setup.claim.copied');
  } catch {
    revealCopied.value = t('setup.claim.copyFailed');
  }
}
/** Saved, or the page left: the token leaves the page. */
function forgetRevealed() {
  revealed.value = null;
  revealCopied.value = '';
}

function switchCompany() {
  forget();
  forgetRevealed();
  leave();
  void router.push({ name: 'signin' });
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="companies">
    <!-- Task a5l (G3 area 5, issue 165): the Settings template. Where the
         owner is signed in shows at once, from the session (Q6). -->
    <PageHeader :title="t('companies.title')" :intro="t('companies.intro')" />

    <SettingsGroup
      id-base="companies-current"
      :title="t('companies.group.current')"
    >
      <div class="p-4 space-y-2" data-test="companies-current">
        <p>
          {{ t('companies.current') }}{{ ' '
          }}<strong data-test="companies-current-name">{{
            session.company?.name || session.company?.id || '—'
          }}</strong>
          <span v-if="session.company" class="text-text-muted id">
            ({{ session.company.id }})</span
          >
        </p>
        <p class="text-sm">{{ t('companies.switchHow') }}</p>
        <Button
          variant="outline"
          data-test="companies-switch"
          @click="switchCompany"
        >
          {{ t('companies.switch') }}
        </Button>
      </div>
    </SettingsGroup>

    <!-- A read again that fails keeps the list (the first: StateBlock). -->
    <Alert v-if="list.error.value && view" tone="error">{{
      list.error.value
    }}</Alert>
    <StateBlock
      :state="listState"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <div class="space-y-4">
        <Notice
          v-if="view && !view.owner"
          level="note"
          data-test="companies-not-owner"
          >{{ t('companies.notOwner') }}</Notice
        >

        <template v-if="view && view.owner">
          <Alert
            v-if="notice"
            id="companies-notice"
            tone="ok"
            role="status"
            data-test="companies-notice"
            >{{ notice }}</Alert
          >
          <!-- The owner's release for one showing through a web server: only
               behind the owner's sign-in (core-dev's D3). -->
          <Notice
            v-if="view.keyRelease?.openUntil"
            level="note"
            data-test="companies-release-open"
            >{{
              t('companies.release.open', {
                until: when(view.keyRelease.openUntil),
              })
            }}</Notice
          >
          <!-- One notice for each showing, with whose keys (Product/UX). -->
          <Notice
            v-for="s in view.keyRelease?.shownThroughWebServer ?? []"
            :key="s.at"
            level="attention"
            data-test="companies-release-shown"
            >{{
              t('companies.release.shown', {
                company: companyName(s.company),
                at: when(s.at),
              })
            }}</Notice
          >
          <SettingsGroup id-base="companies-all" :title="t('companies.list')">
            <div class="p-4 space-y-3">
              <!-- #76 S3-8 (lead's answer to the task 76 PLAN): the one rule for
             showing a key again, said once. It is the server's own rule
             (server/companyArchive.ts): this page shows nothing more. -->
              <p class="text-sm text-text-muted" data-test="companies-key-rule">
                {{ t('companies.keyRule') }}
              </p>
              <!-- lead r113 (Product/UX S4-4): on a 72 rem page (nav.ts), the
             workspace column has a floor and the buttons a cap, so a flag
             reads in a few lines at 1280 px, not seven. -->
              <!-- tools r119 (Product/UX S3 1 on 54959bc4): the table needs about
             550 px, so it turns to cards below 640 (tbl-cards-wide), not
             480: no sideways scroll at 480-560, and no scroll box to hide
             the Actions column. -->
              <table
                class="tbl tbl-cards-wide"
                role="table"
                data-test="companies-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('companies.col.name') }}</th>
                    <th role="columnheader">{{ t('companies.col.id') }}</th>
                    <th role="columnheader">
                      {{ t('companies.col.country') }}
                    </th>
                    <th role="columnheader">
                      {{ t('companies.col.currency') }}
                    </th>
                    <th role="columnheader">
                      {{ t('companies.col.workspace') }}
                    </th>
                    <th role="columnheader">
                      <span class="sr-only">{{
                        t('companies.col.actions')
                      }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <!-- #83 P3: Home's "Open Companies" lands here (?company=). -->
                  <tr
                    v-for="c in view.companies"
                    :key="c.id"
                    role="row"
                    tabindex="-1"
                    :data-company="c.id"
                    :data-landed="landed === c.id ? 'true' : undefined"
                    :class="
                      landed === c.id ? 'bg-status-info-surface' : undefined
                    "
                    data-test="companies-row"
                  >
                    <td class="break-words" role="cell">
                      {{ c.name ?? '—' }}
                      <span
                        v-if="session.company?.id === c.id"
                        class="text-text-muted text-sm"
                        data-test="companies-this"
                        >· {{ t('companies.thisOne') }}</span
                      >
                      <!-- Issue 376: which of them are copies. -->
                      <strong
                        v-if="c.companyCopy"
                        class="block text-sm"
                        data-test="companies-copy"
                        >{{ copyLine(c.companyCopy, t) }}</strong
                      >
                    </td>
                    <td
                      class="id companies-id"
                      role="cell"
                      :data-label="t('companies.col.id')"
                    >
                      {{ c.id }}
                    </td>
                    <td role="cell" :data-label="t('companies.col.country')">
                      {{ c.country ?? '—' }}
                    </td>
                    <td role="cell" :data-label="t('companies.col.currency')">
                      {{ c.currency ?? '—' }}
                    </td>
                    <!-- #83 P3 (Product/UX S2-1): which workspace keeps it, since
                   when; or that its agent's first workspace will. -->
                    <td
                      role="cell"
                      class="break-words companies-ws"
                      :data-label="t('companies.col.workspace')"
                      data-test="companies-workspace"
                    >
                      <template v-if="c.workspace">
                        <span class="id" data-test="companies-workspace-slug">{{
                          c.workspace.workspaceSlug
                        }}</span>
                        <span
                          v-for="p in [
                            aroundDate(
                              t(
                                sinceKey(
                                  c.workspace,
                                  archivedName(c.workspace.settledByArchiveOf)
                                ),
                                {
                                  at: DATE_MARK,
                                  other:
                                    archivedName(
                                      c.workspace.settledByArchiveOf
                                    ) ?? '',
                                }
                              ),
                              c.workspace.boundAt
                            ),
                          ]"
                          :key="c.id"
                          class="block text-sm text-text-muted"
                          data-test="companies-workspace-since"
                          >{{ p.before
                          }}<time
                            :datetime="p.iso"
                            class="whitespace-nowrap"
                            data-test="companies-date"
                            >{{ p.at }}</time
                          >{{ p.after }}</span
                        >
                      </template>
                      <!-- lead r113 (S3): in a tie, the tie line says it. -->
                      <span
                        v-else-if="!c.workspaceContest"
                        class="text-sm text-text-muted"
                        data-test="companies-workspace-none"
                        >{{ t('companies.workspace.none') }}</span
                      >
                      <!-- tools r125 (follow-up S4 1): the tie line first, the
                     other refusals after it, under "Earlier:".
                     #83 P4 (verifier r79 note 1): two folders set to one
                     workspace from the same moment: neither is linked. -->
                      <p
                        v-if="c.workspaceContest"
                        class="mt-1 text-sm text-status-warn-fg"
                        role="note"
                        :data-slug="c.workspaceContest.workspaceSlug"
                        data-test="companies-workspace-contest"
                      >
                        {{
                          t('companies.workspace.contest', {
                            slug: c.workspaceContest.workspaceSlug,
                            others: contestNames(c.workspaceContest.with),
                          })
                        }}<!-- lead r113 (S3): the calls it refused, here and not as
                       a sentence of their own; tools r116 (Product/UX S4-3):
                       one call has words of its own ("at", not "since"). --><template
                          v-for="n in [tieRefusals(c.workspaceRefusal)]"
                          :key="c.id"
                          ><template v-if="n"
                            >{{ ' '
                            }}<span
                              v-for="p in [
                                aroundDate(
                                  n.count === 1
                                    ? t(
                                        'companies.workspace.contestRefusedOnce',
                                        {
                                          since: DATE_MARK,
                                        }
                                      )
                                    : tn(
                                        'companies.workspace.contestRefused',
                                        n.count,
                                        {
                                          since: DATE_MARK,
                                        }
                                      ),
                                  n.firstAt
                                ),
                              ]"
                              :key="n.count"
                              data-test="companies-workspace-contest-refused"
                              >{{ p.before
                              }}<time
                                :datetime="p.iso"
                                class="whitespace-nowrap"
                                data-test="companies-date"
                                >{{ p.at }}</time
                              >{{ p.after }}</span
                            ></template
                          ></template
                        >
                      </p>
                      <!-- lead r106: a further company's workspace refusal reaches
                     only its own approver, who can't act: the owner sees it
                     here while its alert is up. -->
                      <p
                        v-if="
                          c.workspaceRefusal &&
                          shownRefusalLines(
                            c.workspaceRefusal,
                            !!c.workspaceContest
                          ).length
                        "
                        class="mt-1 text-sm text-status-warn-fg"
                        role="note"
                        :data-reason="c.workspaceRefusal.reason"
                        data-test="companies-workspace-refused"
                      >
                        <template v-if="c.workspaceContest"
                          ><span
                            data-test="companies-workspace-refused-earlier"
                            >{{ t('companies.workspace.refusedEarlier') }}</span
                          >{{ ' ' }}</template
                        >
                        <!-- #83 P4 (S3-4): an owner's act closes the alert; a
                       refusal from before the current link says so. -->
                        <template
                          v-if="
                            c.workspace &&
                            refusedBeforeLink(
                              { lastAt: latestRefusalAt(c.workspaceRefusal) },
                              c.workspace
                            )
                          "
                          ><span
                            data-test="companies-workspace-refused-before"
                            >{{
                              t(
                                c.workspace.boundBy === 'owner' &&
                                  !c.workspace.settledByArchiveOf
                                  ? 'companies.workspace.refusedBefore.owner'
                                  : 'companies.workspace.refusedBefore.first_call'
                              )
                            }}</span
                          >{{ ' ' }}</template
                        >
                        <!-- lead r113: each reason with its own count, the told
                       one first (not the first reason with all of them). -->
                        <!-- lead r113 (S3): during a tie, its refusals are the tie
                       line's. tools r116 (Product/UX S4-1): each reason on a
                       line of its own. -->
                        <template
                          v-for="(x, i) in shownRefusalLines(
                            c.workspaceRefusal,
                            !!c.workspaceContest
                          )"
                          :key="refusalLineKey(x)"
                          ><template v-if="i">{{ ' ' }}</template
                          ><span
                            class="block"
                            :data-reason="x.reason"
                            data-test="companies-workspace-refused-reason"
                            ><template
                              v-for="(p, j) in [
                                aroundDate(
                                  t(refusalLineKey(x), {
                                    at: DATE_MARK,
                                  }),
                                  x.lastAt
                                ),
                                refusedCountWords(x),
                              ]"
                              :key="j"
                              ><template v-if="j">{{ ' ' }}</template
                              >{{ p.before
                              }}<time
                                v-if="p.at"
                                :datetime="p.iso"
                                class="whitespace-nowrap"
                                data-test="companies-date"
                                >{{ p.at }}</time
                              >{{ p.after }}</template
                            ></span
                          ></template
                        >
                      </p>
                    </td>
                    <td
                      role="cell"
                      class="companies-acts"
                      :data-label="t('companies.col.actions')"
                    >
                      <div
                        class="companies-menu"
                        :data-actions-for="c.id"
                        @keydown="onMenuKey"
                        @focusout="onMenuFocusOut($event, c.id)"
                      >
                        <Button
                          :id="actionsId(c.id)"
                          variant="outline"
                          size="sm"
                          :aria-expanded="menuFor === c.id ? 'true' : 'false'"
                          :aria-controls="`companies-actions-${c.id}`"
                          :aria-label="
                            t('companies.actionsFor', { name: c.name || c.id })
                          "
                          data-test="companies-actions"
                          @pointerdown="pointerOnToggle = true"
                          @click="toggleMenu(c.id)"
                          >{{ t('companies.actions') }}</Button
                        >
                        <!-- Each item keeps its full words, in this order: the
                       agent key, Replace, Link or Unlink; then the approver
                       key and Rename; Archive last. -->
                        <div
                          v-show="menuFor === c.id"
                          :id="`companies-actions-${c.id}`"
                          class="companies-menu-panel"
                          data-test="companies-actions-panel"
                        >
                          <!-- #68: every open company's agent key, main's too. -->
                          <Button
                            variant="ghost"
                            size="sm"
                            data-test="companies-agent-key"
                            @click="pick('agentKey', c)"
                            >{{ t('companies.agentKey') }}</Button
                          >
                          <!-- #83 P3 (lead r101): the owner-only workspace actions. -->
                          <Button
                            variant="ghost"
                            size="sm"
                            data-test="companies-replace-key"
                            @click="pick('replaceKey', c)"
                            >{{ t('companies.replaceKey') }}</Button
                          >
                          <Button
                            v-if="c.workspace"
                            variant="ghost"
                            size="sm"
                            data-test="companies-unlink"
                            @click="pick('unlink', c)"
                            >{{ t('companies.unlink') }}</Button
                          >
                          <Button
                            v-else
                            variant="ghost"
                            size="sm"
                            data-test="companies-link"
                            @click="pick('link', c)"
                            >{{ t('companies.link') }}</Button
                          >
                          <!-- main's approver key is never shown here. -->
                          <Button
                            v-if="c.id !== 'main'"
                            variant="ghost"
                            size="sm"
                            data-test="companies-reveal"
                            @click="pick('reveal', c)"
                            >{{ t('companies.reveal') }}</Button
                          >
                          <Button
                            variant="ghost"
                            size="sm"
                            data-test="companies-rename"
                            @click="pick('rename', c)"
                            >{{ t('companies.rename') }}</Button
                          >
                          <!-- main is never archived. -->
                          <Button
                            v-if="c.id !== 'main'"
                            variant="ghost"
                            size="sm"
                            data-test="companies-archive"
                            @click="pick('archive', c)"
                            >{{ t('companies.archive') }}</Button
                          >
                        </div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
              <!-- #83 P3: how a company gets its workspace; verifier r75 note 5:
             with one company (and no cashiers) the link isn't a boundary. -->
              <p
                class="text-sm text-text-muted"
                data-test="companies-workspace-how"
              >
                {{ t('companies.workspace.how') }}
              </p>
              <p
                v-if="view.companies.length === 1"
                class="text-sm text-text-muted"
                data-test="companies-workspace-one"
              >
                {{ t('companies.workspace.oneCompany') }}
              </p>
              <div v-if="view.broken.length" class="space-y-1">
                <h3 class="font-semibold">{{ t('companies.brokenTitle') }}</h3>
                <ul class="text-sm space-y-1" data-test="companies-broken">
                  <li
                    v-for="b in view.broken"
                    :key="b.id"
                    :data-company="b.id"
                    data-test="companies-broken-row"
                  >
                    <span class="id">{{ b.id }}:</span>{{ ' '
                    }}{{ brokenWords(b) }}
                  </li>
                </ul>
              </div>
            </div>
          </SettingsGroup>

          <SettingsGroup
            v-if="view.archived?.length"
            id-base="companies-archived"
            :title="t('companies.archivedTitle')"
            :intro="t('companies.archivedIntro')"
          >
            <div class="p-4 space-y-3" data-test="companies-archived">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('companies.col.name') }}</th>
                    <th role="columnheader">{{ t('companies.col.id') }}</th>
                    <th role="columnheader">
                      {{ zoned(t('companies.col.archivedAt')) }}
                    </th>
                    <th role="columnheader">
                      <span class="sr-only">{{
                        t('companies.col.actions')
                      }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="a in view.archived"
                    :key="a.id"
                    role="row"
                    :data-company="a.id"
                    data-test="companies-archived-row"
                  >
                    <td class="break-words" role="cell">{{ a.name ?? '—' }}</td>
                    <td
                      class="id"
                      role="cell"
                      :data-label="t('companies.col.id')"
                    >
                      {{ a.id }}
                    </td>
                    <td
                      class="tnum whitespace-nowrap"
                      role="cell"
                      :data-label="zoned(t('companies.col.archivedAt'))"
                    >
                      {{ whenBare(a.archivedAt) }}
                    </td>
                    <td role="cell" :data-label="t('companies.col.actions')">
                      <Button
                        variant="outline"
                        size="sm"
                        data-test="companies-unarchive"
                        @click="openAct('unarchive', a)"
                        >{{ t('companies.unarchive') }}</Button
                      >
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </SettingsGroup>

          <Card
            v-if="revealed"
            class="p-4 space-y-3"
            data-test="companies-revealed"
            role="status"
          >
            <h2
              id="companies-revealed-title"
              class="font-semibold"
              tabindex="-1"
            >
              {{
                t(
                  revealed.which === 'agentToken'
                    ? 'companies.revealedAgent'
                    : 'companies.revealed',
                  { name: revealed.name }
                )
              }}
            </h2>
            <div class="space-y-1">
              <Label for="companies-revealed-token">{{
                t(`companies.token.${revealed.which}`)
              }}</Label>
              <div class="flex flex-wrap items-center gap-2">
                <Input
                  id="companies-revealed-token"
                  :model-value="revealed.token"
                  :data-which="revealed.which"
                  readonly
                  spellcheck="false"
                  autocomplete="off"
                  class="font-mono min-w-0 flex-1"
                  data-test="companies-revealed-token"
                />
                <Button
                  variant="outline"
                  data-test="companies-revealed-copy"
                  @click="copyRevealed"
                  >{{ t('setup.claim.copy') }}</Button
                >
              </div>
              <HelpText>{{
                t(`companies.token.${revealed.which}Help`)
              }}</HelpText>
              <!-- #83 P3 (Product/UX S3-4, S4-9): a replaced key goes in the
               workspace's secret, the old one stops working. -->
              <p
                v-if="revealed.replaced"
                class="text-sm"
                data-test="companies-revealed-secret"
              >
                {{
                  revealed.replaced.slug
                    ? t('companies.replaced.putIn', {
                        slug: revealed.replaced.slug,
                        item: `pacioli-agent-${revealed.id}`,
                      })
                    : t('companies.replaced.putInNew', {
                        item: `pacioli-agent-${revealed.id}`,
                      })
                }}
              </p>
            </div>
            <p class="text-sm" role="status">{{ revealCopied }}</p>
            <p class="text-sm">{{ t('companies.revealedNotAgain') }}</p>
            <Button
              data-test="companies-revealed-saved"
              @click="forgetRevealed"
              >{{ t('companies.revealedSaved') }}</Button
            >
          </Card>

          <Card
            v-if="made"
            class="p-4 space-y-3"
            data-test="companies-made"
            role="status"
          >
            <h2 class="font-semibold">
              {{
                t('companies.made', {
                  name: made.company.name ?? made.company.id,
                })
              }}
            </h2>
            <div
              v-for="which in ['approverToken', 'agentToken'] as const"
              :key="which"
              class="space-y-1"
            >
              <Label :for="`companies-${which}`">{{
                t(`companies.token.${which}`)
              }}</Label>
              <div class="flex flex-wrap items-center gap-2">
                <Input
                  :id="`companies-${which}`"
                  :model-value="made[which]"
                  readonly
                  spellcheck="false"
                  autocomplete="off"
                  class="font-mono min-w-0 flex-1"
                  :data-test="`companies-${which}`"
                />
                <Button
                  variant="outline"
                  :data-test="`companies-copy-${which}`"
                  @click="copy(which)"
                  >{{ t('setup.claim.copy') }}</Button
                >
              </div>
              <HelpText>{{ t(`companies.token.${which}Help`) }}</HelpText>
            </div>
            <p class="text-sm" role="status" data-test="companies-copied">
              {{ copied }}
            </p>
            <p class="text-sm">{{ t('companies.notAgain') }}</p>
            <Button data-test="companies-saved" @click="forget">{{
              t('companies.saved')
            }}</Button>
          </Card>

          <!-- #68: one open company became two (made or unarchived); lead r97
           (Product/UX S4 8): after the new company's keys. -->
          <!-- Task a5l: an attention with two actions (named gap 2). -->
          <Notice
            v-if="keysNowRequired"
            level="attention"
            :title="t('companies.agents.stepTitle')"
            data-test="companies-agents-now"
          >
            <p>{{ t('companies.agents.now') }}</p>
            <p class="text-sm">
              <router-link
                :to="{ name: 'agent-key', query: { where: '1' } }"
                class="link"
                data-test="companies-agents-where"
                >{{ t('agentKey.where') }}</router-link
              >
            </p>
            <template #action>
              <Button
                v-if="mainCompany"
                size="sm"
                data-test="companies-agents-main"
                @click="openAct('agentKey', mainCompany)"
                >{{ t('companies.agents.showMain') }}</Button
              >
              <Button
                variant="outline"
                size="sm"
                data-test="companies-agents-done"
                @click="keysNowRequired = false"
                >{{ t('companies.agents.done') }}</Button
              >
            </template>
          </Notice>

          <SettingsGroup
            id-base="companies-new"
            :title="t('companies.new.title')"
            :intro="t('companies.new.intro')"
          >
            <!-- Issue 414: said here, not after the form is filled in. -->
            <p v-if="isPasswordSignIn()" class="p-4" data-test="key-itself">
              {{ t('password.keyItself') }}
            </p>
            <form
              v-else
              class="p-4 space-y-3"
              novalidate
              data-test="companies-new"
              @submit.prevent="create"
            >
              <!-- What Create changes, before it's pressed (as Cashiers'). -->
              <Notice
                v-if="firstFurther"
                level="attention"
                data-test="companies-agents-before"
                >{{ t('companies.agents.before') }}</Notice
              >
              <div class="space-y-1" data-field="companyName">
                <Label for="companies-name">{{ t('setup.companyName') }}</Label>
                <Input
                  id="companies-name"
                  v-model="form.companyName"
                  autocomplete="off"
                  :aria-invalid="!!issues.companyName"
                  data-test="companies-new-name"
                />
                <FieldError v-if="issues.companyName" field="companyName">{{
                  t(issues.companyName)
                }}</FieldError>
              </div>
              <!-- #76 S3-8: the id is filled from the name; it waits behind
             Advanced, open by itself when it was typed or is refused. -->
              <details
                class="text-sm"
                :open="idTouched || !!issues.id"
                data-test="companies-advanced"
              >
                <summary class="link cursor-pointer w-fit">
                  {{ t('companies.new.advanced') }}
                </summary>
                <div class="pt-2">
                  <div class="space-y-1" data-field="id">
                    <Label for="companies-id">{{
                      t('companies.new.id')
                    }}</Label>
                    <Input
                      id="companies-id"
                      :model-value="form.id"
                      autocomplete="off"
                      spellcheck="false"
                      class="font-mono"
                      :aria-invalid="!!issues.id"
                      data-test="companies-new-id"
                      @update:model-value="
                        (v) => {
                          idTouched = true;
                          form.id = v;
                        }
                      "
                    />
                    <HelpText>{{ t('companies.new.idHelp') }}</HelpText>
                    <FieldError v-if="issues.id" field="id">{{
                      t(issues.id)
                    }}</FieldError>
                  </div>
                </div>
              </details>
              <div class="space-y-1" data-field="country">
                <Label for="companies-country">{{ t('setup.country') }}</Label>
                <!-- #64: the server's countries; an older server: typed. -->
                <Select
                  v-if="countries.length"
                  id="companies-country"
                  :model-value="form.country"
                  class="w-full max-w-full"
                  :aria-invalid="!!issues.country"
                  data-test="companies-new-country"
                  @update:model-value="(v) => chooseCountry(String(v))"
                >
                  <option value="" disabled>
                    {{ t('companies.new.chooseCountry') }}
                  </option>
                  <option v-for="c in countries" :key="c.code" :value="c.name">
                    {{ c.name }}
                  </option>
                </Select>
                <Input
                  v-else
                  id="companies-country"
                  v-model="form.country"
                  autocomplete="off"
                  :aria-invalid="!!issues.country"
                  data-test="companies-new-country"
                />
                <HelpText v-if="countries.length">{{
                  t('companies.new.countryListHelp')
                }}</HelpText>
                <HelpText v-else>{{ t('companies.new.countryHelp') }}</HelpText>
                <FieldError v-if="issues.country" field="country">{{
                  t(issues.country)
                }}</FieldError>
              </div>
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="space-y-1" data-field="currency">
                  <Label for="companies-currency">{{
                    t('setup.currency')
                  }}</Label>
                  <Input
                    id="companies-currency"
                    v-model="form.currency"
                    autocomplete="off"
                    maxlength="3"
                    class="w-32 uppercase"
                    :aria-invalid="!!issues.currency"
                    data-test="companies-new-currency"
                  />
                  <HelpText>{{ t('companies.new.currencyHelp') }}</HelpText>
                  <FieldError v-if="issues.currency" field="currency">{{
                    t(issues.currency)
                  }}</FieldError>
                </div>
                <!-- issue 107/98 (core r95): as on the setup page. -->
                <div
                  v-if="types.length"
                  class="space-y-1 sm:col-span-2"
                  data-field="organizationType"
                >
                  <Label for="companies-org-type">{{
                    t('setup.orgType')
                  }}</Label>
                  <Select
                    id="companies-org-type"
                    :model-value="form.organizationType ?? ''"
                    class="w-full max-w-full"
                    :aria-invalid="!!issues.organizationType"
                    :aria-describedby="
                      [
                        'companies-chart-of-type',
                        typeBrings(form.organizationType, t)
                          ? 'companies-type-brings'
                          : '',
                        form.organizationType === 'micro'
                          ? 'companies-micro-eligibility'
                          : '',
                        'companies-chart-later',
                      ]
                        .filter(Boolean)
                        .join(' ')
                    "
                    data-test="companies-new-org-type"
                    @update:model-value="(v) => chooseType(String(v))"
                  >
                    <option
                      v-for="o in types"
                      :key="o.value"
                      :value="o.value"
                      :disabled="!o.available"
                    >
                      {{ typeOptionText(o, t) }}
                    </option>
                  </Select>
                  <HelpText
                    id="companies-chart-of-type"
                    data-test="companies-chart-of-type"
                    >{{
                      t('setup.chartOfType', { chart: form.chartOfAccounts })
                    }}</HelpText
                  >
                  <HelpText
                    v-if="typeBrings(form.organizationType, t)"
                    id="companies-type-brings"
                    data-test="companies-type-brings"
                    ><WholeText :text="typeBrings(form.organizationType, t)"
                  /></HelpText>
                  <!-- ui r149 (issue 116, 116-6): who is micro, a note, never a check. -->
                  <HelpText
                    v-if="form.organizationType === 'micro'"
                    id="companies-micro-eligibility"
                    data-test="companies-micro-eligibility"
                    >{{ t('setup.microEligibility') }}
                    <span class="block" data-test="companies-micro-basis">{{
                      t('setup.microEligibilityBasis')
                    }}</span></HelpText
                  >
                  <!-- ui r148 (Product/UX r102b S4): when the chart can still change. -->
                  <HelpText
                    id="companies-chart-later"
                    data-test="companies-chart-later"
                    >{{ t('setup.chartLater') }}</HelpText
                  >
                  <HelpText
                    v-if="typesLater(types, t)"
                    data-test="companies-types-later"
                    >{{ typesLater(types, t) }}</HelpText
                  >
                  <FieldError
                    v-if="issues.organizationType"
                    field="organizationType"
                    >{{ t(issues.organizationType) }}</FieldError
                  >
                </div>
                <div
                  v-else-if="chosen?.charts.length"
                  class="space-y-1"
                  data-field="chartOfAccounts"
                >
                  <Label for="companies-chart">{{ t('setup.chart') }}</Label>
                  <Select
                    id="companies-chart"
                    v-model="form.chartOfAccounts"
                    class="w-full max-w-full"
                    :aria-describedby="
                      offersNonprofitChart(chosen.charts)
                        ? 'companies-chart-help'
                        : undefined
                    "
                    data-test="companies-new-chart"
                  >
                    <option v-for="c in chosen.charts" :key="c" :value="c">
                      {{ c }}
                    </option>
                  </Select>
                  <HelpText
                    v-if="offersNonprofitChart(chosen.charts)"
                    id="companies-chart-help"
                    >{{ t('setup.chartNonprofitHelp') }}</HelpText
                  >
                  <FieldError
                    v-if="issues.chartOfAccounts"
                    field="chartOfAccounts"
                    >{{ t(issues.chartOfAccounts) }}</FieldError
                  >
                </div>
              </div>
              <fieldset v-if="countries.length" class="space-y-1">
                <legend class="font-medium text-sm">
                  {{ t('setup.fiscalYear') }}
                </legend>
                <div class="grid gap-4 sm:grid-cols-2">
                  <div class="space-y-1" data-field="fiscalYearStart">
                    <Label for="companies-fy">{{
                      t('setup.fiscalYearStart')
                    }}</Label>
                    <!-- Product/UX a5l S3-1: YYYY-MM-DD in every language. -->
                    <DateField
                      id="companies-fy"
                      :model-value="form.fiscalYearStart"
                      blank-when-invalid
                      :error="
                        issues.fiscalYearStart
                          ? t(issues.fiscalYearStart)
                          : null
                      "
                      data-test="companies-new-fy-start"
                      @update:model-value="setStart"
                    />
                  </div>
                  <div class="space-y-1" data-field="fiscalYearEnd">
                    <Label for="companies-fy-end">{{
                      t('setup.fiscalYearEnd')
                    }}</Label>
                    <DateField
                      id="companies-fy-end"
                      :model-value="form.fiscalYearEnd"
                      blank-when-invalid
                      :error="
                        issues.fiscalYearEnd ? t(issues.fiscalYearEnd) : null
                      "
                      data-test="companies-new-fy-end"
                      @update:model-value="setEnd"
                    />
                  </div>
                </div>
                <HelpText>{{ t('setup.fiscalYearHelp') }}</HelpText>
              </fieldset>
              <!-- #84: the zone the company starts with (asked when its country
             has no single one; the server's refusal shows below). -->
              <SetupTimeZone
                id="companies-zone"
                v-model="form.timeZone"
                :country="chosen"
                :issue="zoneIssue"
              />
              <Alert
                v-if="sendError"
                tone="error"
                :data-code="sendErrorCode"
                data-test="companies-new-error"
                >{{ sendError }}</Alert
              >
              <Button
                type="submit"
                :loading="sending"
                data-test="companies-new-send"
                >{{ t('companies.new.send') }}</Button
              >
            </form>
          </SettingsGroup>

          <!-- #64: one dialog for the owner's actions; each asks for a reason. -->
          <Dialog
            id="companies-act"
            :open="!!act"
            dismissal="explicit"
            role="alertdialog"
            data-test="companies-act"
            @close="closeAct"
          >
            <template #title>{{
              act
                ? t(`companies.act.title.${act.kind}`, {
                    name: act.name,
                    slug: act.slug,
                  })
                : ''
            }}</template>
            <template #description>
              <p v-if="act" data-test="companies-act-what">
                {{
                  t(
                    act.kind === 'replaceKey' && !act.slug
                      ? 'companies.act.what.replaceKeyUnlinked'
                      : act.kind === 'archive' && act.slug
                      ? 'companies.act.what.archiveLinked'
                      : `companies.act.what.${act.kind}`,
                    { name: act.name, slug: act.slug }
                  )
                }}
              </p>
              <!-- lead r113 (S4-3): Link on a company in a tie says what
               happens to the other. -->
              <p
                v-if="act && act.kind === 'link' && act.contest"
                data-test="companies-act-tie"
              >
                {{
                  t('companies.act.what.linkTied', {
                    name: act.name,
                    slug: act.contest.workspaceSlug,
                    others: contestNames(act.contest.with),
                  })
                }}
              </p>
              <!-- tools r124 (lead r122 S3): Archive on a company in a tie of
               two says the other is then linked; a tie of three, nothing. -->
              <p
                v-if="
                  act &&
                  act.kind === 'archive' &&
                  act.contest &&
                  act.contest.with.length === 1
                "
                data-test="companies-act-tie"
              >
                {{
                  t('companies.act.what.archiveTied', {
                    other: contestNames(act.contest.with),
                    slug: act.contest.workspaceSlug,
                  })
                }}
              </p>
              <!-- #83 P3 (Product/UX S3-4): where the new key goes. -->
              <p
                v-if="
                  act && (act.kind === 'replaceKey' || act.kind === 'unlink')
                "
                data-test="companies-act-then"
              >
                {{
                  t(
                    act.kind === 'replaceKey' && !act.slug
                      ? 'companies.act.then.replaceKeyUnlinked'
                      : `companies.act.then.${act.kind}`,
                    { name: act.name, slug: act.slug }
                  )
                }}
              </p>
            </template>
            <div v-if="act" class="space-y-3">
              <div
                v-if="act.kind === 'rename'"
                class="space-y-1"
                data-field="name"
              >
                <Label for="companies-act-name">{{
                  t('companies.rename.name')
                }}</Label>
                <Input
                  id="companies-act-name"
                  v-model="actName"
                  autocomplete="off"
                  maxlength="200"
                  :aria-invalid="!!actIssues.name"
                  data-test="companies-act-name"
                />
                <FieldError v-if="actIssues.name" field="name">{{
                  t(actIssues.name)
                }}</FieldError>
              </div>
              <!-- #83 P3: Link asks for the workspace (S4-7: where its slug is). -->
              <div
                v-if="act.kind === 'link'"
                class="space-y-1"
                data-field="slug"
              >
                <Label for="companies-act-slug">{{
                  t('companies.workspace.slug')
                }}</Label>
                <Input
                  id="companies-act-slug"
                  v-model="actSlug"
                  autocomplete="off"
                  spellcheck="false"
                  maxlength="100"
                  class="font-mono"
                  :aria-invalid="!!actIssues.slug"
                  data-test="companies-act-slug"
                />
                <HelpText>{{ t('companies.workspace.slugHelp') }}</HelpText>
                <FieldError v-if="actIssues.slug" field="slug">{{
                  t(actIssues.slug)
                }}</FieldError>
              </div>
              <div class="space-y-1" data-field="reason">
                <Label for="companies-act-reason">{{
                  t('companies.act.reason')
                }}</Label>
                <Textarea
                  id="companies-act-reason"
                  v-model="actReason"
                  rows="2"
                  :aria-invalid="!!actIssues.reason"
                  data-test="companies-act-reason"
                />
                <HelpText>{{
                  t('companies.act.reasonHelp', { name: session.name })
                }}</HelpText>
                <FieldError v-if="actIssues.reason" field="reason">{{
                  t(actIssues.reason)
                }}</FieldError>
              </div>
              <Alert
                v-if="actError"
                id="companies-act-error"
                tone="error"
                :data-code="actErrorCode"
                data-test="companies-act-error"
              >
                <p>{{ actError }}</p>
                <div
                  v-if="actPending"
                  class="mt-2 space-y-1"
                  data-test="companies-act-pending"
                >
                  <!-- The ids are that company's: this session is main's, so no
                   link here would open them (one would open main's). -->
                  <p v-if="actPending.approvals.length">
                    {{ t('companies.pending.approvals') }}{{ ' '
                    }}<span
                      class="id"
                      data-test="companies-act-pending-approvals"
                      >{{ actPending.approvals.join(', ') }}</span
                    >
                  </p>
                  <p v-if="actPending.batches.length">
                    {{ t('companies.pending.batches') }}{{ ' '
                    }}<span
                      class="id"
                      data-test="companies-act-pending-batches"
                      >{{ actPending.batches.join(', ') }}</span
                    >
                  </p>
                  <p class="text-sm">{{ t('companies.pending.where') }}</p>
                </div>
              </Alert>
            </div>
            <template #footer>
              <Button
                variant="outline"
                :disabled="actSending"
                data-test="companies-act-cancel"
                @click="closeAct"
              >
                {{ t('decide.cancel') }}
              </Button>
              <Button
                v-if="act"
                :variant="
                  act.kind === 'archive' || act.kind === 'unlink'
                    ? 'destructive'
                    : 'primary'
                "
                :loading="actSending"
                data-test="companies-act-send"
                @click="sendAct"
              >
                {{ t(`companies.act.send.${act.kind}`) }}
              </Button>
            </template>
          </Dialog>
        </template>
      </div>
    </StateBlock>
  </main>
</template>

<style>
/* lead r113 (Product/UX S4-4): with room for them (1280 px with the sidebar
   gives 64 rem), the workspace column gets a floor and an id isn't broken at
   its hyphen, so a flag isn't squeezed into a narrow column. Narrower, the
   table is as before. tools r116: the actions are one button now, so the
   16 rem cap on their column is gone and the name gets the room. */
@container content (min-width: 62rem) {
  .companies-ws {
    min-width: 18rem;
  }
  .companies-id {
    white-space: nowrap;
  }
}
/* tools r116 (lead r116 (2)): a row's Actions disclosure, laid out as the
   account menu's panel: under its button, its right edge on the button's. */
.companies-menu {
  position: relative;
  display: inline-block;
}
.companies-menu-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 0.375rem);
  z-index: 30;
  width: max-content;
  max-width: calc(100vw - 1.5rem);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.25rem;
  padding: 0.5rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
}
.companies-menu-panel .ui-btn {
  justify-content: flex-start;
}
/* tools r121 (lead r121, Product/UX S2 on fb5cf359): in cards (the table's
   tbl-cards-wide step, below 640 px) the button sits at the card's left, so
   the panel opens from its left edge; with its right edge on the button's,
   a long panel (vi, pl) began off the window. */
@media (max-width: 639px) {
  .companies-menu-panel {
    left: 0;
    right: auto;
  }
  /* tools r122 (lead r121 S4 1): the cell's label ("What you can do",
     "Việc có thể làm") on a line of its own, so the button is at the card's
     left in every language and a long label doesn't push the panel off the
     window at 390 px. */
  .companies-acts[data-label]::before {
    display: block;
  }
}
</style>
