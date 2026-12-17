<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX vn11 ask 2): the owner marks a related
 * party on the Related parties page, or changes one. Opened inline, one at
 * a time.
 *
 * - The relationships: 12 full sentences as checkboxes under four headings
 *   (S3-1), every one that applies ticked alike, as on the form (ask 12).
 *   On Change the list is closed behind "Change these" (S3-2), but an older
 *   "(đ) or (e)" opens with nothing ticked (S4-5). The help on (d) shows
 *   once (d) is ticked, tied to it.
 * - "Not related" isn't a choice (S2-1): a relationship that ended has its
 *   "Related until", and the cap still applies to that year. "Remove this
 *   mark", for a party marked by mistake, is apart at the foot, and asks
 *   again with the years it changes.
 * - Above Save: the years whose CIT return starts or stops showing the
 *   interest cap, each said on its own (S3-3).
 * - A name no customer or supplier has can be added by the same save
 *   (S4-4): a parent company is often neither. "Add … and save" does both
 *   (ask 2b S3-1).
 * - The dates are the app's own field (ask 2b S3-2); a half-typed one is
 *   refused, never saved as no date.
 *
 * Save sends only what changed (`relatedParty`, one approver action).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { NO_REASON_GIVEN } from '../lib/fctTerms';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { andList } from '../lib/projectComparison';
import {
  NOT_RELATED,
  picksOf,
  picksProblem,
  relatedBody,
  relatedRefusal,
  RELATION_GROUPS,
  yearsChanged,
  type CitYear,
  type RelatedBody,
  type RelatedPicks,
  type RelatedTerms,
} from '../lib/relatedParties';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** The party to change; '' asks for the name first. */
  party: string;
  now: RelatedTerms;
  /** A prefix for the ids (one form open at a time). */
  idBase: string;
  relationships: string[];
  citYears: CitYear[];
  /** What the page knows of a typed name. */
  known: (party: string) => RelatedTerms;
}>();
const emit = defineEmits<{
  (
    e: 'saved',
    out: {
      party: string;
      changed: boolean;
      removed: boolean;
      added: boolean;
      actionId: string | null;
    }
  ): void;
  (e: 'cancel'): void;
}>();

const id = (part: string) => `${props.idBase}-${part}`;
const typed = !props.party;
const was = ref<RelatedTerms>(props.now);
const picks = ref<RelatedPicks>(picksOf(props.party, props.now));
/** The list of 12: open unless there's a current one to show (S3-2). */
const choosing = ref(!picks.value.letters.length);
const removing = ref(false);
/** The owner said to add the name typed, which nobody has yet. */
const adding = ref(false);
const issue = ref<{ field: string; key: string; other: string } | null>(null);
const error = ref('');
const sending = ref(false);

const groups = computed(() =>
  RELATION_GROUPS.map(([key, letters]) => ({
    key,
    letters: (letters as readonly string[]).filter((l) =>
      props.relationships.includes(l)
    ),
  })).filter((g) => g.letters.length)
);

const found = partySuggester(async (text) => {
  const out = await api.partyNames(token(), text);
  return out.parties?.names ?? [];
});
const suggested = computed(() => mergeNames([], found.names.value));
function onParty(v: string) {
  const next = props.known(v.trim());
  // A party already marked: its relationship and dates. Between two names
  // with none, what the owner chose stays.
  if (JSON.stringify(next) !== JSON.stringify(was.value)) {
    picks.value = { ...picksOf(v, next), why: picks.value.why };
    choosing.value = !picks.value.letters.length;
  }
  was.value = next;
  picks.value.party = v;
  adding.value = false;
  if (issue.value?.field === 'party') issue.value = null;
  found.ask(v);
}

/* ---- the dates: a half-typed one is no date yet ---- */
const DATES = ['since', 'until'] as const;
const whole = ref({ since: true, until: true });
function onWhole(f: (typeof DATES)[number], v: boolean) {
  whole.value[f] = v;
  if (issue.value && ['since', 'until'].includes(issue.value.field))
    issue.value = null;
}

/* ---- the years whose return changes ---- */
const after = computed<RelatedTerms>(() =>
  removing.value
    ? NOT_RELATED
    : {
        relationship: picks.value.letters[0] ?? was.value.relationship,
        since: picks.value.since || null,
        until: picks.value.until || null,
      }
);
const years = computed(() =>
  whole.value.since && whole.value.until
    ? yearsChanged(props.citYears, picks.value.party.trim(), after.value)
    : { shows: [], hides: [] }
);
const yearsSaid = computed(() =>
  (
    [
      ['shows', years.value.shows],
      ['hides', years.value.hides],
    ] as const
  )
    .filter(([, list]) => list.length)
    .map(([key, list]) => ({
      key,
      words: t(`related.years.${key}`, { years: andList(list, session.lang) }),
    }))
);

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById(target)?.focus();
}
const first = computed(() =>
  id(`rel-${picks.value.letters[0] ?? groups.value[0]?.letters[0] ?? ''}`)
);
async function focusField(field: string) {
  if (field === 'relationship') {
    choosing.value = true;
    return focus(first.value);
  }
  return focus(id(field === 'party' && !typed ? 'save' : field));
}
const issueFor = (field: string) =>
  issue.value?.field === field
    ? t(issue.value.key, {
        party: picks.value.party.trim(),
        other: issue.value.other,
      })
    : '';
/** Nobody has the name: the way out, at the field (S4-4). */
const canAdd = computed(
  () => typed && !adding.value && issue.value?.key === 'related.r.noParty'
);
async function add() {
  adding.value = true;
  await save();
}
function tick(letter: string, on: boolean) {
  const others = picks.value.letters.filter((l) => l !== letter);
  picks.value.letters = on ? [...others, letter] : others;
  if (issue.value?.field === 'relationship') issue.value = null;
}
async function chooseAnother() {
  choosing.value = true;
  await focus(first.value);
}
async function askRemove() {
  removing.value = true;
  // The date fields go; they come back with the last whole dates.
  whole.value = { since: true, until: true };
  issue.value = null;
  error.value = '';
  await focus(id('remove-title'));
}
async function keep() {
  removing.value = false;
  error.value = '';
  await focus(id('remove'));
}

async function send(body: RelatedBody, removed: boolean) {
  sending.value = true;
  error.value = '';
  let failed = false;
  try {
    const out = await api.setApprovalSettings(token(), {
      relatedParty: body,
      ...ownerAct(session.name, picks.value.why.trim() || NO_REASON_GIVEN),
    });
    const r = out.relatedPartyRequest;
    found.stop();
    emit('saved', {
      party: body.party,
      changed: Boolean(r?.changed),
      removed,
      added: Boolean(r?.added),
      actionId: r?.actionId ?? null,
    });
  } catch (err) {
    const refusal = removed ? null : relatedRefusal(err);
    if (refusal) {
      const [field, key, other] = refusal;
      issue.value = { field, key, other };
      if (field === 'party') adding.value = false;
      await focusField(field);
    } else {
      error.value = handleError(err);
      failed = true;
    }
  } finally {
    sending.value = false;
  }
  // The button was off while it waited, which dropped the focus.
  if (failed) await focus(id(removed ? 'remove-yes' : 'save'));
}
async function save() {
  if (sending.value || removing.value) return;
  issue.value = null;
  error.value = '';
  const half = DATES.find((f) => !whole.value[f]);
  // The field says itself what is wrong with its text.
  const problem: [string, string] | null = half
    ? [half, 'related.r.date']
    : picksProblem(picks.value);
  if (problem) {
    issue.value = { field: problem[0], key: problem[1], other: '' };
    await focusField(problem[0]);
    return;
  }
  const body = relatedBody(was.value, picks.value, adding.value);
  if (!body) {
    emit('saved', {
      party: picks.value.party.trim(),
      changed: false,
      removed: false,
      added: false,
      actionId: null,
    });
    return;
  }
  await send(body, false);
}
async function remove() {
  if (sending.value) return;
  await send({ party: picks.value.party.trim(), relationship: null }, true);
}
function cancel() {
  found.stop();
  emit('cancel');
}
onMounted(() =>
  typed
    ? focus(id('party'))
    : choosing.value
    ? focus(first.value)
    : focus(id('another'))
);
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    :aria-labelledby="id('title')"
    data-test="related-form"
    @submit.prevent="save"
    @keydown.esc.prevent="removing ? keep() : cancel()"
  >
    <h3 :id="id('title')" class="wrap-anywhere text-base font-semibold">
      {{ typed ? t('related.mark') : t('related.f.title', { party }) }}
    </h3>

    <template v-if="!removing">
      <div v-if="typed" class="space-y-1 sm:max-w-sm">
        <Label :for="id('party')">{{ t('related.f.party') }}</Label>
        <Input
          :id="id('party')"
          :model-value="picks.party"
          :list="id('parties')"
          autocomplete="off"
          maxlength="140"
          :aria-invalid="issueFor('party') ? true : undefined"
          :aria-describedby="issueFor('party') ? id('party-issue') : undefined"
          data-test="related-party"
          @update:model-value="onParty"
        />
        <datalist :id="id('parties')">
          <option v-for="n in suggested" :key="n" :value="n" />
        </datalist>
        <FieldError
          v-if="issueFor('party')"
          :id="id('party-issue')"
          field="party"
          data-test="related-party-issue"
          >{{ issueFor('party') }}</FieldError
        >
        <Button
          v-if="canAdd"
          type="button"
          variant="outline"
          size="sm"
          data-test="related-add"
          @click="add"
          >{{ t('related.f.add', { party: picks.party.trim() }) }}</Button
        >
        <p v-if="adding" class="text-sm" data-test="related-adding">
          {{ t('related.f.adding', { party: picks.party.trim() }) }}
        </p>
      </div>

      <div v-if="!choosing" class="space-y-2" data-test="related-current">
        <p class="text-sm font-medium">{{ t('related.f.relationship') }}</p>
        <p v-for="l in picks.letters" :key="l" class="text-sm">
          {{ t(`related.rel.${l}`) }}
        </p>
        <Button
          :id="id('another')"
          type="button"
          variant="outline"
          size="sm"
          data-test="related-another"
          @click="chooseAnother"
          >{{ t('related.f.another') }}</Button
        >
      </div>
      <fieldset
        v-else
        class="space-y-3"
        :aria-describedby="`${id('several')}${
          issueFor('relationship') ? ` ${id('relationship-issue')}` : ''
        }`"
        data-test="related-choices"
      >
        <legend class="text-sm font-medium">
          {{ t('related.f.relationship') }}
        </legend>
        <p :id="id('several')" class="text-sm text-text-muted">
          {{ t('related.f.several') }}
        </p>
        <FieldError
          v-if="issueFor('relationship')"
          :id="id('relationship-issue')"
          field="relationship"
          data-test="related-relationship-issue"
          >{{ issueFor('relationship') }}</FieldError
        >
        <div
          v-for="g in groups"
          :key="g.key"
          role="group"
          :aria-labelledby="id(`group-${g.key}`)"
          class="space-y-2"
          :data-test="`related-group-${g.key}`"
        >
          <p
            :id="id(`group-${g.key}`)"
            class="text-sm font-semibold text-text-muted"
          >
            {{ t(`related.group.${g.key}`) }}
          </p>
          <template v-for="l in g.letters" :key="l">
            <label class="flex items-start gap-2 text-sm">
              <input
                :id="id(`rel-${l}`)"
                type="checkbox"
                class="mt-1"
                :checked="picks.letters.includes(l)"
                :aria-describedby="
                  l === 'd' && picks.letters.includes('d')
                    ? id('d-help')
                    : undefined
                "
                autocomplete="off"
                :data-test="`related-rel-${l}`"
                @change="
                  tick(l, ($event.target as HTMLInputElement).checked)
                "
              />
              <span class="min-w-0 flex-1">{{ t(`related.rel.${l}`) }}</span>
            </label>
            <p
              v-if="l === 'd' && picks.letters.includes('d')"
              :id="id('d-help')"
              class="pl-6 text-sm text-text-muted"
              data-test="related-d-help"
            >
              {{ t('related.rel.dHelp') }}
            </p>
          </template>
        </div>
      </fieldset>

      <div
        class="space-y-1"
        role="group"
        :aria-describedby="id('dates-help')"
        data-test="related-dates"
      >
        <div class="flex flex-wrap gap-4">
          <div v-for="f in DATES" :key="f" class="max-w-xs space-y-1">
            <Label :for="id(f)">{{ t(`related.f.${f}`) }}</Label>
            <DateField
              :id="id(f)"
              v-model="picks[f]"
              optional
              :error="issueFor(f) || null"
              :data-test="`related-${f}`"
              @whole="onWhole(f, $event)"
            />
          </div>
        </div>
        <p :id="id('dates-help')" class="text-sm text-text-muted">
          {{ t('related.f.datesHelp') }}
        </p>
      </div>
    </template>

    <div v-else class="space-y-2">
      <h4
        :id="id('remove-title')"
        tabindex="-1"
        class="wrap-anywhere text-sm font-semibold"
        data-test="related-remove-title"
      >
        {{ t('related.remove.ask', { party: picks.party.trim() }) }}
      </h4>
      <p class="text-sm">{{ t('related.remove.ended') }}</p>
    </div>

    <div class="space-y-1 sm:max-w-md">
      <Label :for="id('why')">{{ t('fctTerms.f.why') }}</Label>
      <Input
        :id="id('why')"
        v-model="picks.why"
        autocomplete="off"
        maxlength="500"
        data-test="related-why"
      />
    </div>

    <!-- Stays mounted, so the notice is announced when a change brings it. -->
    <div :id="id('years')" role="status">
      <Notice
        v-if="yearsSaid.length"
        level="attention"
        data-test="related-years"
      >
        <p
          v-for="y in yearsSaid"
          :key="y.key"
          :data-test="`related-years-${y.key}`"
        >
          {{ y.words }}
        </p>
        <p>{{ t('related.years.filed') }}</p>
      </Notice>
    </div>

    <Alert v-if="error" tone="error" data-test="related-error">{{
      error
    }}</Alert>
    <div v-if="!removing" class="flex flex-col gap-2 sm:flex-row">
      <Button
        :id="id('save')"
        type="submit"
        variant="outline"
        class="w-full sm:w-auto"
        :loading="sending"
        :aria-describedby="yearsSaid.length ? id('years') : undefined"
        data-test="related-save"
        >{{ t('fctTerms.f.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="related-cancel"
        @click="cancel"
        >{{ t('fctTerms.f.cancel') }}</Button
      >
    </div>
    <div v-else class="flex flex-col gap-2 sm:flex-row">
      <Button
        :id="id('remove-yes')"
        type="button"
        variant="destructive"
        class="w-full sm:w-auto"
        :loading="sending"
        :aria-describedby="yearsSaid.length ? id('years') : undefined"
        data-test="related-remove-yes"
        @click="remove"
        >{{ t('related.remove.yes') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="related-remove-no"
        @click="keep"
        >{{ t('related.remove.no') }}</Button
      >
    </div>

    <div
      v-if="was.relationship && !removing"
      class="space-y-2 border-t border-border-subtle pt-4"
      data-test="related-remove-part"
    >
      <p class="text-sm text-text-muted">{{ t('related.remove.help') }}</p>
      <Button
        :id="id('remove')"
        type="button"
        variant="outline"
        size="sm"
        :disabled="sending"
        data-test="related-remove"
        @click="askRemove"
        >{{ t('related.remove.button') }}</Button
      >
    </div>
  </form>
</template>
