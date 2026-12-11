<script setup lang="ts">
/**
 * #90: one donor restriction (the "#90 contract" §1): its name and purpose,
 * Purpose or Time (and from when a time one can be released), the donor,
 * received, released, other and left, a due time restriction, the release
 * drafts waiting for approval, and its posted entries, folded. "Release"
 * shows when something is left and it isn't retired; the release form goes
 * in the default slot, under the figures.
 */
import { amt, day } from '../lib/format';
import {
  canRelease,
  releaseId,
  type DonorRestriction,
} from '../lib/restrictions';
import { t, tn } from '../lib/session';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

defineProps<{
  restriction: DonorRestriction;
  currency: string | null;
  /** The release form is open on this card (its button hides). */
  releasing?: boolean;
  /**
   * ui r172 (core2 r169): the owner can change it (Change shows; its form
   * goes in the default slot, as the release form does).
   */
  editable?: boolean;
  /** ui r172: its change form is open (Change hides). */
  editing?: boolean;
}>();
const emit = defineEmits<{
  (e: 'release', r: DonorRestriction): void;
  (e: 'edit', r: DonorRestriction): void;
}>();

/** Each entry kind's words (keys never end in `.other`, a plural form's). */
const ENTRY_WORDS: Record<string, string> = {
  contribution: 'restrictions.entry.gift',
  release: 'restrictions.entry.release',
  opening: 'restrictions.entry.opening',
  other: 'restrictions.entry.adjusted',
};
const kindWord = (k: string) => (ENTRY_WORDS[k] ? t(ENTRY_WORDS[k]) : k);
const FIGURES = ['contributed', 'released', 'other', 'left'] as const;
/** A figure's label key: `other` reads `restrictions.otherAmount`. */
const figureKey = (f: string) =>
  f === 'other' ? 'restrictions.otherAmount' : `restrictions.${f}`;
</script>

<template>
  <Card
    class="p-4 space-y-3"
    :data-restriction="restriction.name"
    data-test="restriction"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0 space-y-1">
        <h2 class="font-semibold break-words">{{ restriction.name }}</h2>
        <p class="text-sm break-words">{{ restriction.purpose }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="outline" data-test="restriction-kind">{{
          t(`restrictions.kind.${restriction.kind}`)
        }}</Badge>
        <Badge
          v-if="restriction.due"
          variant="warning"
          data-test="restriction-due"
          >{{ t('restrictions.due') }}</Badge
        >
        <Badge v-if="restriction.disabled" variant="default">{{
          t('restrictions.retired')
        }}</Badge>
        <Button
          v-if="canRelease(restriction) && !releasing"
          size="sm"
          variant="outline"
          :aria-label="
            t('restrictions.releaseLabel', { restriction: restriction.name })
          "
          :id="releaseId(restriction.name, 'open')"
          :data-release="restriction.name"
          data-test="restriction-release"
          @click="emit('release', restriction)"
          >{{ t('restrictions.release') }}</Button
        >
        <Button
          v-if="editable && !editing"
          size="sm"
          variant="ghost"
          :aria-label="
            t('restrictions.form.titleEdit', { name: restriction.name })
          "
          :id="releaseId(restriction.name, 'edit')"
          :data-edit="restriction.name"
          data-test="restriction-edit"
          @click="emit('edit', restriction)"
          >{{ t('restrictions.form.edit') }}</Button
        >
      </div>
    </div>
    <p class="text-sm text-text-muted break-words">
      {{ t('restrictions.donor') }}:
      {{ restriction.donor ?? t('restrictions.noDonor') }}
      <template v-if="restriction.kind === 'Time' && restriction.availableFrom">
        ·
        {{
          t('restrictions.availableFrom', {
            date: day(restriction.availableFrom),
          })
        }}
      </template>
    </p>
    <dl
      class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm"
      data-test="restriction-figures"
    >
      <div v-for="f in FIGURES" :key="f" :data-figure="f">
        <dt class="text-text-muted">{{ t(figureKey(f)) }}</dt>
        <dd class="tnum font-semibold">
          {{ amt(restriction[f], currency) }}
        </dd>
      </div>
    </dl>
    <p
      v-if="restriction.pendingReleases.count > 0"
      class="text-sm flex flex-wrap items-center gap-2"
      data-test="restriction-pending"
    >
      <!-- ui r140 (Product/UX): an open release draft may not have been
           asked for approval yet (the view counts every open one): a plain
           Draft outline, not "Waiting for approval". -->
      <Badge variant="outline">{{ t('restrictions.pendingTitle') }}</Badge>
      <span>{{
        tn('restrictions.pending', restriction.pendingReleases.count, {
          amount: amt(restriction.pendingReleases.amount, currency),
        })
      }}</span>
    </p>
    <slot />
    <details v-if="restriction.entries.length" class="text-sm">
      <summary class="cursor-pointer">
        {{ t('restrictions.entries', { count: restriction.entries.length }) }}
      </summary>
      <ul class="mt-2 space-y-1" data-test="restriction-entries">
        <li
          v-for="e in restriction.entries"
          :key="e.entry + e.kind + e.date"
          class="flex flex-wrap gap-x-2"
        >
          <router-link
            :to="{
              name: 'document',
              params: { schemaName: 'JournalEntry', name: e.entry },
            }"
            class="link id"
            >{{ e.entry }}</router-link
          >
          <span class="tnum">{{ day(e.date) }}</span>
          <span>{{ kindWord(e.kind) }}</span>
          <span class="tnum ml-auto">{{ amt(e.amount, currency) }}</span>
        </li>
      </ul>
    </details>
  </Card>
</template>
