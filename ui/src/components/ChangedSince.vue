<script setup lang="ts">
/**
 * Issue 383: what of a draft changed since a rejection, from what was stored
 * then: the summary, then for each kind of change what it was and what it is
 * now, each below its own label, so that long account names have the whole
 * width of a phone.
 */
import { changedRows, changedShort } from '../lib/rejectedBefore';
import { t } from '../lib/session';
import type { RejectedBeforeView } from '../lib/view';

defineProps<{ changed: RejectedBeforeView['last'][number]['changed'] }>();
const SIDES = [
  ['was', 'rejectedBefore.before'],
  ['now', 'rejectedBefore.after'],
] as const;
</script>

<template>
  <div class="space-y-2" data-test="changed-since">
    <p>{{ changedShort(changed, t) }}</p>
    <div
      v-for="row in changedRows(changed, t)"
      :key="row.what"
      class="space-y-1"
      data-test="changed-since-row"
    >
      <p class="font-semibold">{{ row.what }}</p>
      <dl class="space-y-1">
        <template v-for="[side, label] in SIDES" :key="side">
          <dt class="text-text-muted">{{ t(label) }}</dt>
          <dd class="wrap-anywhere">
            <p v-for="(line, i) in row[side]" :key="i">{{ line }}</p>
          </dd>
        </template>
      </dl>
    </div>
  </div>
</template>
