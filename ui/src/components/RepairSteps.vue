<script setup lang="ts">
/**
 * Issue 379: how to put documents right, one step after the other, in the
 * notice that asks whether it has to be done. Closed at first: the person
 * decides before reading them.
 */
import { ref } from 'vue';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';

const props = defineProps<{
  steps: string[];
  documents: { schemaName: string; name: string }[];
  /** Open at first: for the gallery. */
  isOpen?: boolean;
}>();
const open = ref(props.isOpen);
</script>

<template>
  <div class="mt-1">
    <button
      type="button"
      class="link"
      :aria-expanded="open"
      data-test="repair-steps-toggle"
      @click="open = !open"
    >
      {{ t(open ? 'repairSteps.hide' : 'repairSteps.show') }}
    </button>
    <ol
      v-if="open"
      class="mt-1 list-decimal space-y-1 pl-5"
      data-test="repair-steps"
    >
      <li v-for="step in steps" :key="step" class="break-words">
        <LinkedText :text="step" :documents="documents" />
      </li>
    </ol>
  </div>
</template>
