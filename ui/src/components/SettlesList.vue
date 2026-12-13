<script setup lang="ts">
/**
 * What a journal entry settles: each invoice (linked to its page), its
 * party and the amount. On a batch these come from the stored summary.
 *
 * The entry's own party is not repeated on every row (settlesRows in
 * lib/view.ts): a row names its party only when it differs from the
 * entry's. When the entry's line does not show that party (it shows a
 * remark), the list names it once, first.
 */
import { computed } from 'vue';
import { settlesRows, type Settlement } from '../lib/view';
import { t } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt } from '../lib/format';

const props = withDefaults(
  defineProps<{
    settles: Settlement[];
    /** The settling entry's own party (journalParty). */
    entryParty?: string | null;
    /** Whether the page already shows that party next to the entry. */
    partyShown?: boolean;
  }>(),
  { entryParty: null, partyShown: true }
);
const view = computed(() =>
  settlesRows(props.settles, props.entryParty, props.partyShown)
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <ul class="space-y-0.5 text-sm" data-test="settles">
    <li
      v-if="view.partyOnce"
      class="text-text-muted wrap-anywhere"
      data-test="settles-party-once"
    >
      {{ t('settles.party', { party: view.partyOnce }) }}
    </li>
    <li
      v-for="(s, i) in view.rows"
      :key="`${s.invoice.schemaName} ${s.invoice.name} ${i}`"
      class="flex flex-wrap gap-x-2 wrap-anywhere"
      data-test="settles-line"
    >
      <span class="text-text-muted">{{ t('settles.label') }}</span>
      <router-link
        :to="{
          name: 'document',
          params: { schemaName: s.invoice.schemaName, name: s.invoice.name },
        }"
        class="link font-medium wrap-anywhere"
        data-test="settles-invoice"
        >{{ typeName(s.invoice.schemaName) }}
        <span class="id">{{ s.invoice.name }}</span></router-link
      >
      <span
        v-if="s.party && s.showParty"
        class="wrap-anywhere"
        data-test="settles-party"
        >{{ s.party }}</span
      >
      <span class="num whitespace-nowrap font-medium" data-test="settles-amount"
        >· {{ amt(s.amount) }}</span
      >
    </li>
  </ul>
</template>
