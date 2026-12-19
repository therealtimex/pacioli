<script setup lang="ts">
/**
 * Issue 241, round 2: Settings' Lenders group: a row per lender's saved
 * covenants (CovenantsRow), then a row that adds a lender. The owner
 * changes them; anyone else reads the saved rows, and sees no add row.
 */
import type { CovenantSet } from '../lib/covenants';
import { t } from '../lib/session';
import CovenantsRow from './CovenantsRow.vue';
import SettingsGroup from './ui/SettingsGroup.vue';

const props = defineProps<{
  sets: CovenantSet[];
  owner: boolean;
  reload: () => Promise<boolean>;
}>();
const lenders = () => props.sets.map((s) => s.lender);
</script>

<template>
  <SettingsGroup
    v-if="sets.length || owner"
    id-base="set-lenders"
    :title="t('settings.group.lenders')"
    :intro="t('settings.covenants.intro')"
    data-group="lenders"
  >
    <CovenantsRow
      v-for="s in sets"
      :key="s.lender"
      :set="s"
      :lenders="lenders()"
      :owner="owner"
      :reload="reload"
    />
    <CovenantsRow
      v-if="owner"
      :set="null"
      :lenders="lenders()"
      :owner="owner"
      :reload="reload"
    />
  </SettingsGroup>
</template>
