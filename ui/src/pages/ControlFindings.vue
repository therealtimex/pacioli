<script setup lang="ts">
/**
 * Issue 237 round 3: Control findings, a period's review (GET
 * /api/view/control-findings?from&to, get_control_findings with every
 * status). A person dismisses what they checked (POST
 * /api/approvals/control-finding-answer), takes a dismissal back, and signs
 * off the period's review as they saw it (POST
 * /api/approvals/control-signoff). Nothing here posts, approves or blocks.
 *
 * Product/UX 237 r3:
 * - Q2: under Month end in the menu; the period and the status filter in
 *   the address (Back, reload and a link keep them); the PeriodPicker and
 *   default of Month end.
 * - Q3: Dismiss only here, never beside the approve button.
 * - Q4: the sign-off says counts, not the digest (that sits in a closed
 *   "Record details" under a past sign-off); "changed since" in words.
 * - S3-1: a refused sign-off (the findings changed) keeps the note and
 *   says what changed; the next press signs the new list.
 * - S3-2: the inline form offers only the categories the server accepts,
 *   states the note's minimum, says when the record will name the person
 *   as approver or drafter; after a dismiss or undo, focus moves to the
 *   next open finding, or the list heading.
 * - S3-4: a viewer reads the page, its history and sign-offs, with no form.
 * - S4: "couldn't check" per kind; what was examined in a closed
 *   disclosure at the foot; groups in the spec's order, open first, status
 *   as a word badge; the filter defaults to all, with counts.
 *
 * Product/UX 237 r3b:
 * - Q1: an entry both unsupported and a new pair is listed under each
 *   kind; the unsupported one's pair marker links to the pair finding, and
 *   the pair finding says it is also listed above, with a link.
 * - Q2: the markers one per line, most telling first.
 * - Q3: a viewer reads each sign-off's "Changed since", not the owner's
 *   prompt that the last one is out of date.
 * - S3-1: the status filter is the Tabs component (arrow keys, a clear
 *   current tab), with the counts in the labels.
 * - S3-2: the past sign-offs under their own heading, so the form ends at
 *   its button.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  allowedCategories,
  categoryKey,
  changesWords,
  findingAnchor,
  findingGroups,
  latestAnswer,
  listDiff,
  MIN_NOTE,
  orderedMarkers,
  pageFindingLine,
  nextOpenFinding,
  samePersonWords,
  STATUS_ORDER,
  statusFilter,
  subjectSchema,
  totalCounts,
  type ControlFindingsLog,
  type FindingCategory,
  type FindingStatus,
  type LogFinding,
} from '../lib/controlFindings';
import { closeDefault } from '../lib/periodClose';
import { session, t } from '../lib/session';
import { amt, day, num, today, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { focusAfter } from '../lib/focusHeading';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import Textarea from '../components/ui/Textarea.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import TellOwnerRow from '../components/TellOwnerRow.vue';

usePageTitle(() => t('controlFindings.page.title'));
const route = useRoute();
const router = useRouter();
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The period in the address; without one, Month end's default. */
const period = computed<{ from: string; to: string } | null>(() => {
  const from = String(route.query.from ?? '');
  const to = String(route.query.to ?? '');
  return ISO.test(from) && ISO.test(to) && from <= to ? { from, to } : null;
});
async function settleDefault() {
  if (period.value) return;
  let lockDate: string | null = null;
  // A viewer doesn't read the lock: the month before this one.
  if (session.role !== 'viewer')
    try {
      lockDate = (await api.periodLock(token())).periodLock.lockDate;
    } catch {
      lockDate = null;
    }
  const p = closeDefault(lockDate, today());
  void router.replace({ query: { ...route.query, from: p.from, to: p.to } });
}

const status = computed(() => statusFilter(route.query.status));
function setStatus(s: FindingStatus | 'all') {
  const query = { ...route.query };
  if (s === 'all') delete query.status;
  else query.status = s;
  void router.replace({ query });
}

/** Owner and named approvers answer and sign off; a viewer reads. */
const canAnswer = computed(() => session.role === 'approver');

const log = useLoad(async () => {
  const p = period.value;
  if (!p) return null;
  return (
    await api.view<{ controlFindings: ControlFindingsLog }>(
      token(),
      'control-findings',
      { from: p.from, to: p.to }
    )
  ).controlFindings;
});
onMounted(async () => {
  await settleDefault();
  void log.load();
});
watch(
  () => JSON.stringify(period.value),
  () => {
    if (period.value) void log.load();
    else void settleDefault();
  }
);
const state = computed(() =>
  reportState({
    data: log.error.value ? null : log.data.value,
    error: log.error.value,
  })
);
const data = computed(() => log.data.value);
const counts = computed(() => totalCounts(data.value?.counts ?? {}));
const groups = computed(() =>
  data.value ? findingGroups(data.value.findings, status.value) : []
);
const money = (a: string, currency?: string) => (a ? amt(a, currency) : '');
const line = (f: LogFinding) => pageFindingLine(f, t, money, num);
const periodWords = computed(() =>
  period.value
    ? t('controlFindings.page.period', {
        from: day(period.value.from),
        to: day(period.value.to),
      })
    : ''
);
const docLink = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
const statusVariant = (s: FindingStatus) =>
  s === 'open' ? 'warning' : s === 'dismissed' ? 'outline' : 'success';

// The finding a note linked to: scrolled to and marked (Q2).
const target = computed(() =>
  route.hash.startsWith('#finding-') ? route.hash.slice(1) : ''
);
watch(
  () => [target.value, !!data.value],
  async () => {
    if (!target.value || !data.value) return;
    await nextTick();
    void focusAfter(`#${CSS.escape(target.value)}`);
  }
);

// ------------------------------------------------------------ answers
const form = ref<{ fingerprint: string; answer: 'dismissed' | 'undone' } | null>(
  null
);
const category = ref<FindingCategory | ''>('');
const note = ref('');
const formError = ref('');
const noteError = ref('');
const saving = ref(false);
const said = ref('');
function openForm(f: LogFinding, answer: 'dismissed' | 'undone') {
  form.value = { fingerprint: f.fingerprint, answer };
  category.value = '';
  note.value = '';
  formError.value = '';
  noteError.value = '';
  void focusAfter(`#answer-${CSS.escape(f.fingerprint)} select, #answer-${CSS.escape(f.fingerprint)} textarea`);
}
function closeForm(f: LogFinding) {
  form.value = null;
  void focusAfter(`#${CSS.escape(findingAnchor(f.fingerprint))} [data-test="finding-${f.status === 'dismissed' ? 'undo' : 'dismiss'}"]`);
}
const categoryError = ref('');
async function sendAnswer(f: LogFinding) {
  if (saving.value || !form.value || !period.value) return;
  const answer = form.value.answer;
  categoryError.value = '';
  noteError.value = '';
  formError.value = '';
  if (answer === 'dismissed' && !category.value) {
    categoryError.value = t('controlFindings.page.form.categoryRequired');
    void focusAfter(`#answer-${CSS.escape(f.fingerprint)} select`);
    return;
  }
  if (note.value.trim().length < MIN_NOTE) {
    noteError.value = t('controlFindings.page.form.noteShort', {
      min: MIN_NOTE,
    });
    void focusAfter(`#answer-${CSS.escape(f.fingerprint)} textarea`);
    return;
  }
  saving.value = true;
  try {
    await api.controlFindingAnswer(token(), {
      fromDate: period.value.from,
      toDate: period.value.to,
      fingerprint: f.fingerprint,
      answer,
      ...(answer === 'dismissed' ? { category: category.value } : {}),
      note: note.value.trim(),
      approverId: session.name,
      approverKind: 'human',
    });
  } catch (err) {
    formError.value = errorWords(handleError(err));
    saving.value = false;
    void focusAfter(`#answer-${CSS.escape(f.fingerprint)} [data-test="answer-error"]`);
    return;
  }
  saving.value = false;
  form.value = null;
  said.value = t(
    answer === 'dismissed'
      ? 'controlFindings.page.form.saidDismissed'
      : 'controlFindings.page.form.saidUndone',
    { documents: f.subject.map((s) => s.name).join(', ') }
  );
  const order = data.value
    ? findingGroups(data.value.findings, status.value).flatMap((g) => g.findings)
    : [];
  await log.load({ keep: true });
  const after = data.value
    ? findingGroups(data.value.findings, status.value).flatMap((g) => g.findings)
    : [];
  const next = nextOpenFinding(order, after, f.fingerprint);
  void focusAfter(
    next ? `#${CSS.escape(findingAnchor(next.fingerprint))}` : '#findings-title'
  );
}

// ------------------------------------------------------------ sign-off
const signNote = ref('');
const signError = ref('');
const signNoteError = ref('');
const signing = ref(false);
const signSaid = ref('');
/** What changed when a sign-off was refused (S3-1). */
const conflict = ref('');
const latest = computed(() => data.value?.signOffs[0] ?? null);
async function signOff() {
  if (signing.value || !data.value || !period.value) return;
  signError.value = '';
  signNoteError.value = '';
  if (!signNote.value.trim()) {
    signNoteError.value = t('controlFindings.page.sign.noteRequired');
    void focusAfter('#sign-note');
    return;
  }
  signing.value = true;
  const read = data.value;
  try {
    await api.controlSignOff(token(), {
      fromDate: period.value.from,
      toDate: period.value.to,
      note: signNote.value.trim(),
      digest: read.digest,
      approverId: session.name,
      approverKind: 'human',
    });
  } catch (err) {
    signing.value = false;
    if (err instanceof ApiError && err.code === 'CONFLICT') {
      await log.load({ keep: true });
      const now = data.value?.findings ?? [];
      conflict.value = t('controlFindings.page.sign.conflict', {
        changes:
          changesWords(listDiff(read.findings, now), t) ||
          t('controlFindings.page.sign.conflictAnswers'),
      });
      void focusAfter('[data-test="sign-conflict"]');
      return;
    }
    signError.value = errorWords(handleError(err));
    void focusAfter('[data-test="sign-error"]');
    return;
  }
  signing.value = false;
  conflict.value = '';
  signNote.value = '';
  signSaid.value = t('controlFindings.page.sign.said', {
    period: periodWords.value,
  });
  await log.load({ keep: true });
  void focusAfter('[data-test="sign-said"]');
}
const signSentence = computed(() =>
  t('controlFindings.page.sign.counts', {
    period: periodWords.value,
    all: counts.value.all,
    open: counts.value.open,
    dismissed: counts.value.dismissed,
    resolved: counts.value.resolved,
  })
);

/** The quiet line per reason a kind couldn't check (S4). */
const cannotWords = (rule: string) =>
  (data.value?.cannotCheck[rule as keyof ControlFindingsLog['cannotCheck']] ?? [])
    .map((c) =>
      t(`controlFindings.page.cannot.${c.reason}`, { count: c.count })
    );
const cannotRules = computed(() =>
  data.value
    ? Object.keys(data.value.cannotCheck).filter(
        (r) =>
          !groups.value.some((g) => g.rule === r) && cannotWords(r).length
      )
    : []
);
const markerWords = (f: LogFinding) =>
  orderedMarkers(f.markers).map((m) => t(`controlFindings.marker.${m}`));
/** The status filter's tabs, the counts in the labels (S3-1). */
const statusTabs = computed(() =>
  (['all', ...STATUS_ORDER] as const).map((s) => ({
    value: s,
    label: t(`controlFindings.page.status.${s}`, {
      count: s === 'all' ? counts.value.all : counts.value[s],
    }),
    attrs: { 'data-status': s },
  }))
);
/**
 * Q1: the same entry's finding of the other journal kind (an unsupported
 * entry's new pair, or a new pair's unsupported entry), or undefined.
 */
function partner(f: LogFinding): LogFinding | undefined {
  const other =
    f.rule === 'UNSUPPORTED_MANUAL_JE'
      ? 'UNUSUAL_PAIR'
      : f.rule === 'UNUSUAL_PAIR'
      ? 'UNSUPPORTED_MANUAL_JE'
      : '';
  const doc = f.subject[0]?.name;
  return other && doc
    ? data.value?.findings.find(
        (x) => x.rule === other && x.subject[0]?.name === doc
      )
    : undefined;
}
/** A link to a finding on this page, whatever the status filter. */
function hereAt(f: LogFinding) {
  const query = { ...route.query };
  if (status.value !== 'all' && status.value !== f.status) delete query.status;
  return { query, hash: `#${findingAnchor(f.fingerprint)}` };
}
const answerLine = (f: LogFinding) => {
  const a = latestAnswer(f);
  if (!a || f.status !== 'dismissed') return '';
  return t('controlFindings.page.dismissedBy', {
    by: a.answeredBy,
    when: when(a.answeredAt),
    category: a.category ? t(categoryKey(a.category)) : '',
  });
};
const earlier = (f: LogFinding) =>
  f.facts.earlierDismissal as
    | { by: string; at: string | null; documents: string[] }
    | undefined;
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="control-findings-page">
    <PageHeader
      :title="t('controlFindings.page.title')"
      :intro="
        t(
          canAnswer
            ? 'controlFindings.page.intro'
            : 'controlFindings.page.introViewer'
        )
      "
      :back="
        canAnswer
          ? {
              to: { name: 'month-end', query: period ?? {} },
              label: t('controlFindings.page.back'),
            }
          : null
      "
    />
    <TellOwnerRow />
    <section v-if="period" class="space-y-3" aria-labelledby="findings-title">
      <PeriodPicker :from="period.from" :to="period.to" id-base="findings" />
      <StateBlock
        :state="state"
        :rows="4"
        :error="errorWords(log.error.value)"
        retry-focus="block"
        @retry="log.load"
      >
        <div v-if="data" class="space-y-4">
          <!-- The status filter: all by default, with counts (S4); the
               Tabs component (Product/UX 237 r3b S3-1). -->
          <Tabs
            :model-value="status"
            :items="statusTabs"
            :label="t('controlFindings.page.filter')"
            id-base="findings-status"
            controls="findings-panel"
            data-test="findings-filter"
            @update:model-value="(v) => setStatus(v as FindingStatus | 'all')"
          />
          <p class="sr-only" aria-live="polite" data-test="answer-said">
            {{ said }}
          </p>
          <div
            id="findings-panel"
            role="tabpanel"
            :aria-labelledby="`findings-status-${status}`"
            class="space-y-4"
          >
            <h2 id="findings-title" class="font-semibold text-lg" tabindex="-1">
              {{ t('controlFindings.page.listTitle', { period: periodWords }) }}
            </h2>
            <p v-if="!groups.length" data-test="findings-none">
              {{
                t(
                  status === 'all'
                    ? 'controlFindings.page.none'
                    : 'controlFindings.page.noneWithStatus'
                )
              }}
            </p>
            <section
              v-for="g in groups"
              :key="g.rule"
              class="space-y-2"
              :aria-labelledby="`group-${g.rule}`"
              :data-rule="g.rule"
              data-test="findings-group"
            >
              <h3 :id="`group-${g.rule}`" class="font-semibold">
                {{ t(`controlFindings.kind.${g.rule}`) }}
              </h3>
              <p
                v-for="(w, i) in cannotWords(g.rule)"
                :key="i"
                class="text-sm text-text-muted"
                data-test="findings-cannot"
              >
                {{ w }}
              </p>
              <Card
                v-for="f in g.findings"
                :id="findingAnchor(f.fingerprint)"
                :key="f.fingerprint"
                class="p-4 space-y-2"
                :class="{
                  'ring-2 ring-focus': target === findingAnchor(f.fingerprint),
                }"
                :data-status="f.status"
                data-test="finding"
              >
                <div class="flex flex-wrap items-start gap-2">
                  <Badge
                    :variant="statusVariant(f.status)"
                    data-test="finding-status"
                    >{{ t(`controlFindings.page.badge.${f.status}`) }}</Badge
                  >
                  <p class="flex-1 break-words" data-test="finding-line">
                    {{ line(f) }}
                  </p>
                </div>
                <ul
                  v-if="markerWords(f).length"
                  class="text-sm list-disc pl-5"
                  data-test="finding-markers"
                >
                  <li
                    v-for="m in orderedMarkers(f.markers)"
                    :key="m"
                    :data-marker="m"
                    data-test="finding-marker"
                  >
                    <router-link
                      v-if="m === 'UNUSUAL_PAIR' && partner(f)"
                      class="link"
                      :to="hereAt(partner(f)!)"
                      data-test="finding-marker-link"
                      >{{ t(`controlFindings.marker.${m}`) }}</router-link
                    ><template v-else>{{
                      t(`controlFindings.marker.${m}`)
                    }}</template>
                  </li>
                </ul>
                <p
                  v-if="f.rule === 'UNUSUAL_PAIR' && partner(f)"
                  class="text-sm"
                  data-test="finding-also-listed"
                >
                  {{ t('controlFindings.page.alsoListed') }}
                  <router-link
                    class="link"
                    :to="hereAt(partner(f)!)"
                    data-test="finding-also-listed-link"
                    >{{
                      t('controlFindings.kind.UNSUPPORTED_MANUAL_JE')
                    }}</router-link
                  >
                </p>
                <p class="text-sm">
                  <template v-for="(s, i) in f.subject" :key="s.name">
                    <router-link
                      class="link"
                      :to="docLink(s.schemaName || subjectSchema(f), s.name)"
                      data-test="finding-doc"
                      >{{ s.name }}</router-link
                    ><template v-if="i < f.subject.length - 1">, </template>
                  </template>
                </p>
                <p
                  v-if="answerLine(f)"
                  class="text-sm text-text-muted"
                  data-test="finding-answer"
                >
                  {{ answerLine(f) }}
                  <span class="block break-words"
                    >“{{ latestAnswer(f)!.note }}”</span
                  >
                </p>
                <p
                  v-if="f.status === 'resolved' && f.resolvedBy?.length"
                  class="text-sm text-text-muted"
                  data-test="finding-resolved"
                >
                  {{
                    t('controlFindings.page.resolvedBy', {
                      documents: f.resolvedBy.map((d) => d.name).join(', '),
                    })
                  }}
                </p>
                <p
                  v-if="earlier(f)"
                  class="text-sm text-text-muted"
                  data-test="finding-earlier"
                >
                  {{
                  t('controlFindings.page.earlier', {
                    by: earlier(f)!.by,
                    when: when(earlier(f)!.at),
                    documents: earlier(f)!.documents.join(', '),
                  })
                  }}
                </p>
                <template v-if="canAnswer && f.status !== 'resolved'">
                  <Button
                    v-if="form?.fingerprint !== f.fingerprint"
                    size="sm"
                    variant="outline"
                    :data-test="
                      f.status === 'open' ? 'finding-dismiss' : 'finding-undo'
                    "
                    @click="
                      openForm(f, f.status === 'open' ? 'dismissed' : 'undone')
                    "
                    >{{
                      t(
                        f.status === 'open'
                          ? 'controlFindings.page.form.dismiss'
                          : 'controlFindings.page.form.undo'
                      )
                    }}</Button
                  >
                  <form
                    v-else
                    :id="`answer-${f.fingerprint}`"
                    class="space-y-2"
                    data-test="answer-form"
                    @submit.prevent="sendAnswer(f)"
                  >
                    <div v-if="form.answer === 'dismissed'" class="space-y-1">
                      <Label :for="`category-${f.fingerprint}`">{{
                        t('controlFindings.page.form.category')
                      }}</Label>
                      <Select
                        :id="`category-${f.fingerprint}`"
                        v-model="category"
                        data-test="answer-category"
                      >
                        <option value="" disabled>
                          {{ t('controlFindings.page.form.choose') }}
                        </option>
                        <option
                          v-for="c in allowedCategories(f)"
                          :key="c"
                          :value="c"
                        >
                          {{ t(categoryKey(c)) }}
                        </option>
                      </Select>
                      <FieldError v-if="categoryError" field="category">{{
                        categoryError
                      }}</FieldError>
                    </div>
                    <div class="space-y-1">
                      <Label :for="`note-${f.fingerprint}`">{{
                        t(
                          form.answer === 'dismissed'
                            ? 'controlFindings.page.form.note'
                            : 'controlFindings.page.form.undoNote'
                        )
                      }}</Label>
                      <HelpText :id="`note-help-${f.fingerprint}`">{{
                        t('controlFindings.page.form.noteHelp', {
                          min: MIN_NOTE,
                        })
                      }}</HelpText>
                      <Textarea
                        :id="`note-${f.fingerprint}`"
                        v-model="note"
                        :aria-describedby="`note-help-${f.fingerprint}`"
                        data-test="answer-note"
                      />
                      <FieldError v-if="noteError" field="note">{{
                        noteError
                      }}</FieldError>
                    </div>
                    <p
                      v-if="samePersonWords(f, session.name, t)"
                      class="text-sm"
                      data-test="answer-same-person"
                    >
                      {{ samePersonWords(f, session.name, t) }}
                    </p>
                    <p
                      v-if="formError"
                      class="text-sm text-status-danger-fg"
                      tabindex="-1"
                      role="alert"
                      data-test="answer-error"
                    >
                      {{ formError }}
                    </p>
                    <div class="flex flex-wrap gap-2">
                      <Button
                        type="submit"
                        size="sm"
                        :disabled="saving"
                        data-test="answer-send"
                        >{{
                          t(
                            form.answer === 'dismissed'
                              ? 'controlFindings.page.form.sendDismiss'
                              : 'controlFindings.page.form.sendUndo'
                          )
                        }}</Button
                      >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-test="answer-cancel"
                        @click="closeForm(f)"
                        >{{ t('controlFindings.page.form.cancel') }}</Button
                      >
                    </div>
                  </form>
                </template>
              </Card>
            </section>
            <p
              v-for="r in cannotRules"
              :key="r"
              class="text-sm text-text-muted"
              data-test="findings-cannot"
            >
              {{ t(`controlFindings.kind.${r}`) }}:
              {{ cannotWords(r).join(' ') }}
            </p>
          </div>

          <!-- The sign-off (Q4). -->
          <section
            class="space-y-3"
            aria-labelledby="sign-title"
            data-test="sign-off"
          >
            <h2 id="sign-title" class="font-semibold text-lg">
              {{
                t(
                  canAnswer
                    ? 'controlFindings.page.sign.title'
                    : 'controlFindings.page.sign.titleViewer'
                )
              }}
            </h2>
            <p data-test="sign-counts">{{ signSentence }}</p>
            <Notice
              v-if="canAnswer && latest?.changedSince"
              level="note"
              data-test="sign-out-of-date"
              >{{
                t('controlFindings.page.sign.outOfDate', {
                  when: when(latest.signedAt),
                  changes: changesWords(latest.changes, t),
                })
              }}</Notice
            >
            <form
              v-if="canAnswer"
              class="space-y-2"
              data-test="sign-form"
              @submit.prevent="signOff"
            >
              <p
                v-if="conflict"
                class="text-sm"
                tabindex="-1"
                role="alert"
                data-test="sign-conflict"
              >
                {{ conflict }}
              </p>
              <Label for="sign-note">{{
                t('controlFindings.page.sign.note')
              }}</Label>
              <Textarea
                id="sign-note"
                v-model="signNote"
                data-test="sign-note"
              />
              <FieldError v-if="signNoteError" field="sign-note">{{
                signNoteError
              }}</FieldError>
              <p class="text-sm" data-test="sign-confirm">
                {{
                  t(
                    counts.open
                      ? 'controlFindings.page.sign.confirmOpen'
                      : 'controlFindings.page.sign.confirm',
                    { count: counts.all, open: counts.open }
                  )
                }}
              </p>
              <p
                v-if="signError"
                class="text-sm text-status-danger-fg"
                tabindex="-1"
                role="alert"
                data-test="sign-error"
              >
                {{ signError }}
              </p>
              <Button type="submit" :disabled="signing" data-test="sign-send">{{
                t('controlFindings.page.sign.send')
              }}</Button>
              <p
                v-if="signSaid"
                class="text-sm"
                tabindex="-1"
                role="status"
                data-test="sign-said"
              >
                {{ signSaid }}
              </p>
            </form>
            <h3
              v-if="canAnswer && data.signOffs.length"
              id="sign-history-title"
              class="font-semibold pt-2"
              data-test="sign-history-title"
            >
              {{ t('controlFindings.page.sign.history') }}
            </h3>
            <ul
              v-if="data.signOffs.length"
              class="space-y-2"
              :aria-labelledby="canAnswer ? 'sign-history-title' : 'sign-title'"
              data-test="sign-history"
            >
              <li
                v-for="s in data.signOffs"
                :key="s.id"
                class="text-sm space-y-1"
                data-test="sign-past"
              >
                <p>
                  {{
                    t('controlFindings.page.sign.past', {
                      by: s.signedBy,
                      when: when(s.signedAt),
                    })
                  }}
                  <span class="block break-words">“{{ s.note }}”</span>
                </p>
                <p v-if="s.changedSince" data-test="sign-changed">
                  {{
                    t('controlFindings.page.sign.changedSince', {
                      changes: changesWords(s.changes, t),
                    })
                  }}
                </p>
                <details data-test="sign-details">
                  <summary>
                    {{ t('controlFindings.page.sign.details') }}
                  </summary>
                  <p class="break-all">
                    {{
                      t('controlFindings.page.sign.detailsBody', {
                        digest: s.digest,
                        version: s.ruleVersion,
                        kind: s.approverKind,
                      })
                    }}
                  </p>
                </details>
              </li>
            </ul>
          </section>

          <!-- What was examined, for an auditor (S4). -->
          <details data-test="findings-population">
            <summary>{{ t('controlFindings.page.population.title') }}</summary>
            <ul class="text-sm space-y-1 mt-2">
              <li>
                {{
                  t('controlFindings.page.population.bills', {
                    count: data.population.purchaseInvoices.examined,
                    drafts: data.population.purchaseInvoices.drafts,
                  })
                }}
              </li>
              <li>
                {{
                  t('controlFindings.page.population.payments', {
                    count: data.population.payments.examined,
                  })
                }}
              </li>
              <li>
                {{
                  t('controlFindings.page.population.entries', {
                    count:
                      data.population.journalEntries.manualOrUnknown.examined,
                    supported:
                      data.population.journalEntries.manualOrUnknown.supported,
                  })
                }}
              </li>
              <li>
                {{
                  t('controlFindings.page.population.lines', {
                    count: data.population.purchaseInvoiceLines.examined,
                  })
                }}
              </li>
            </ul>
          </details>
        </div>
      </StateBlock>
    </section>
  </main>
</template>
