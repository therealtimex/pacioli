<script setup lang="ts">
/**
 * task u104 (issue 104 P6, on P3b's list_assessment_schedules; Product/UX
 * PRODUCTUX-1): an association's assessment schedules (GET
 * /api/view/assessment-schedules?asOf). Each schedule's terms, what's due
 * and not drafted, the next period, and the periods drafted (posted,
 * waiting for approval, discarded, cancelled, skipped with why), newest
 * first, the latest 12 then "Show all".
 *
 * Read only: drafting is the agent's (draft_due_assessments), so the page
 * says how to ask for it and has no button that drafts. A viewer gets the
 * facts only (Product/UX S3-1).
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh); how to ask the agent a note under it; the schedules in
 * StateBlock, none its empty state (today's words); each schedule's "due,
 * not drafted" and "units skipped" an attention in its card. No Pager: a
 * handful of schedules.
 */
import { computed, onMounted, ref } from 'vue';
import {
  dueWork,
  nextPeriod,
  periodName,
  periodSummaries,
  scheduleEnded,
  scheduleTerms,
  skipWhy,
  type AssessmentScheduleView,
  type AssessmentSchedulesAnswer,
} from '../lib/association';
import { andList } from '../lib/projectComparison';
import { amt, today } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('assess.title'));
/** An approver (the owner or a named one) approves; a viewer reads. */
const approver = computed(() => session.role === 'approver');
const asOf = today();
const LATEST = 12;

const list = useLoad<AssessmentSchedulesAnswer>(
  async () =>
    (
      await api.view<{ assessmentSchedules: AssessmentSchedulesAnswer }>(
        token(),
        'assessment-schedules',
        { asOf }
      )
    ).assessmentSchedules
);
onMounted(list.load);

/** Running schedules first, ended ones after (Product/UX S4). */
const schedules = computed(() => {
  const all = list.data.value?.schedules ?? [];
  return [
    ...all.filter((s) => !scheduleEnded(s, asOf)),
    ...all.filter((s) => scheduleEnded(s, asOf)),
  ];
});
const money = (v: string) => amt(v);
const terms = (s: AssessmentScheduleView) => scheduleTerms(s, t, tn, money, session.lang);
const periods = (s: AssessmentScheduleView) => periodSummaries(s.runs ?? []);
const name = (p: string) => periodName(p, session.lang);
const due = (s: AssessmentScheduleView) => dueWork(s);
const dueWords = (s: AssessmentScheduleView) =>
  t('assess.dueNotDrafted', {
    periods: andList(due(s).notDrafted.map(name), session.lang),
  });
const periodList = (ps: string[]) => andList(ps.map(name), session.lang);

const showAll = ref<Record<string, boolean>>({});
const shown = (s: AssessmentScheduleView) => {
  const all = periods(s);
  return showAll.value[s.name] ? all : all.slice(0, LATEST);
};
const toggle = (s: AssessmentScheduleView) =>
  (showAll.value = { ...showAll.value, [s.name]: !showAll.value[s.name] });
/** StateBlock's state: a failure, still loading, none, or the schedules. */
const block = computed(() => {
  if (list.error.value) return 'error';
  if (!list.data.value) return 'loading';
  return schedules.value.length ? 'ready' : 'empty';
});
const slug = (n: string) => n.replace(/[^A-Za-z0-9]+/g, '-');
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="assessments">
    <PageHeader
      :title="t('assess.title')"
      :intro="approver ? t('assess.intro') : t('assess.introViewer')"
    >
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="list.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="list.load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Notice
      v-if="approver && schedules.length"
      level="note"
      data-test="assessments-ask"
      >{{ t('assess.howToAsk') }}</Notice
    >
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(list.error.value)"
      retry-focus="block"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="assessments-none">{{
          approver ? t('assess.none') : t('assess.noneViewer')
        }}</span></template
      >
      <div class="space-y-4">
        <Card
          v-for="s in schedules"
          :key="s.name"
          as="section"
          class="p-4 space-y-3"
          :class="scheduleEnded(s, asOf) ? 'text-text-muted' : ''"
          :aria-labelledby="`schedule-${slug(s.name)}`"
          :data-schedule="s.name"
          :data-ended="scheduleEnded(s, asOf) ? 'true' : undefined"
          data-test="assessment-schedule"
        >
          <div class="flex flex-wrap items-baseline gap-2">
            <h2
              :id="`schedule-${slug(s.name)}`"
              class="text-lg font-semibold break-words"
            >
              {{ s.name }}
            </h2>
            <Badge
              v-if="s.special"
              variant="info"
              data-test="assessment-special"
              >{{ t('assess.special') }}</Badge
            >
            <Badge
              v-if="scheduleEnded(s, asOf)"
              variant="outline"
              data-test="assessment-ended"
              >{{ t('assess.ended') }}</Badge
            >
          </div>
          <!-- Product/UX S4: what's due comes first, as the action. -->
          <Notice
            v-if="due(s).notDrafted.length"
            level="attention"
            data-test="assessment-due"
            >{{ dueWords(s) }}</Notice
          >
          <!-- Product/UX PRODUCTUX-2 S2-1: drafted periods with units
               skipped are not "not drafted"; the cause comes first, at the
               top (not behind Show all). -->
          <Notice
            v-if="due(s).skipped.length"
            level="attention"
            data-test="assessment-due-skipped"
          >
            <p>{{ t('assess.dueSkipped.title') }}</p>
            <ul class="ml-4 list-disc">
              <li
                v-for="x in due(s).skipped"
                :key="`${x.unit}|${x.code}`"
                :data-unit="x.unit"
              >
                <router-link
                  :to="{ name: 'unit-ledger', params: { unit: x.unit } }"
                  class="link"
                  data-test="assessment-due-skipped-unit"
                  >{{
                    t('assess.dueSkipped.unit', {
                      unit: x.unit,
                      why: skipWhy(x.code, t),
                      periods: periodList(x.periods),
                    })
                  }}</router-link
                >
              </li>
            </ul>
            <p v-if="approver" data-test="assessment-due-skipped-next">
              {{ t('assess.dueSkipped.next') }}
            </p>
          </Notice>
          <dl class="assess-terms text-sm">
            <template v-for="[k, v] in terms(s)" :key="k">
              <dt>{{ t(k) }}</dt>
              <dd class="break-words" :data-term="k">{{ v }}</dd>
            </template>
          </dl>
          <p v-if="nextPeriod(s)" class="text-sm" data-test="assessment-next">
            {{ t('assess.next', { period: name(nextPeriod(s)!) }) }}
          </p>
          <div class="space-y-1">
            <h3 class="font-semibold">{{ t('assess.drafted.title') }}</h3>
            <p
              v-if="!periods(s).length"
              class="text-sm text-text-muted"
              data-test="assessment-drafted-none"
            >
              {{ t('assess.drafted.none') }}
            </p>
            <ul v-else class="space-y-1 text-sm">
              <li
                v-for="p in shown(s)"
                :key="p.period"
                :data-period="p.period"
                data-test="assessment-period"
              >
                <span class="font-medium">{{ name(p.period) }}:</span>{{ ' ' }}
                <template v-if="p.whole !== null">
                  {{ t('assess.skip.whole', { why: skipWhy(p.whole, t) }) }}
                </template>
                <template v-else>
                  <span v-if="p.posted" data-part="posted">{{
                    t('assess.part.posted', { n: p.posted })
                  }}</span>
                  <template v-if="p.waiting">
                    <span v-if="p.posted" aria-hidden="true"> · </span>
                    <router-link
                      v-if="approver"
                      :to="{ name: 'list' }"
                      class="link"
                      data-part="waiting"
                      >{{
                        t('assess.part.waiting', { n: p.waiting })
                      }}</router-link
                    >
                    <span v-else data-part="waiting">{{
                      t('assess.part.waiting', { n: p.waiting })
                    }}</span>
                  </template>
                  <template v-if="p.discarded">
                    <span v-if="p.posted || p.waiting" aria-hidden="true">
                      ·
                    </span>
                    <span data-part="discarded">{{
                      t('assess.part.discarded', { n: p.discarded })
                    }}</span>
                  </template>
                  <template v-if="p.cancelled">
                    <span
                      v-if="p.posted || p.waiting || p.discarded"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span data-part="cancelled">{{
                      t('assess.part.cancelled', { n: p.cancelled })
                    }}</span>
                  </template>
                  <template v-if="p.skipped.length">
                    <span
                      v-if="p.posted || p.waiting || p.discarded || p.cancelled"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span data-part="skipped">{{
                      t('assess.part.skipped', { n: p.skipped.length })
                    }}</span>
                  </template>
                </template>
                <!-- Product/UX S3-2: each skipped unit to its ledger, and
                     the way forward. -->
                <ul
                  v-if="p.skipped.length"
                  class="ml-4 list-disc"
                  data-test="assessment-skipped"
                >
                  <li v-for="x in p.skipped" :key="x.unit">
                    <router-link
                      :to="{ name: 'unit-ledger', params: { unit: x.unit } }"
                      class="link"
                      data-test="assessment-skipped-unit"
                      >{{
                        t('assess.skip.unit', {
                          unit: x.unit,
                          why: skipWhy(x.code, t),
                        })
                      }}</router-link
                    >
                  </li>
                </ul>
                <span
                  v-if="approver && (p.skipped.length || p.whole !== null)"
                  class="block text-text-muted"
                  data-test="assessment-skip-next"
                  >{{ t('assess.skip.next', { period: name(p.period) }) }}</span
                >
              </li>
            </ul>
            <Button
              v-if="periods(s).length > LATEST"
              variant="outline"
              size="sm"
              :aria-expanded="showAll[s.name] ? 'true' : 'false'"
              data-test="assessment-show-all"
              @click="toggle(s)"
              >{{
                showAll[s.name]
                  ? t('assess.showLatest')
                  : t('assess.showAll', { count: periods(s).length })
              }}</Button
            >
          </div>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>

<style scoped>
/* Product/UX PRODUCTUX-1: the terms beside their labels; stacked on a phone. */
.assess-terms {
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
  gap: 0.25rem 1rem;
}
.assess-terms dt {
  color: var(--color-text-muted);
}
@media (max-width: 479px) {
  .assess-terms {
    grid-template-columns: minmax(0, 1fr);
    gap: 0 1rem;
  }
  .assess-terms dd {
    margin-bottom: 0.25rem;
  }
}
</style>
