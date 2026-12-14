<script setup lang="ts">
/**
 * Task ls1 (issue 148): a list's search box, the List template's (the gallery
 * Screen ApprovalsDecided): its label, a search input, and Enter.
 *
 * - The page keeps the text in the address (lib/listSearch): this only
 *   shows it, says each key (`update:modelValue`) and Enter (`submit`).
 * - 200 characters at most, the server's limit (Product/UX ls1 S3-2).
 * - 18 rem from 640 px of content; full width below, folded in a
 *   FilterBar or on its own row (Product/UX ls1 Q3).
 * - No browser suggestions over the list (autocomplete off), and a phone's
 *   Enter key says Search (Product/UX ls1 S4s).
 */
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

defineProps<{
  /** The input's id (its label's `for`; Clear puts focus back on it). */
  id: string;
  label: string;
  modelValue: string;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void;
  (e: 'submit'): void;
}>();
</script>

<template>
  <form
    class="list-search space-y-1"
    role="search"
    data-test="list-search"
    @submit.prevent="emit('submit')"
  >
    <Label :for="id">{{ label }}</Label>
    <Input
      :id="id"
      :model-value="modelValue"
      type="search"
      size="sm"
      maxlength="200"
      autocomplete="off"
      enterkeyhint="search"
      data-test="filter-search"
      @update:model-value="(v) => emit('update:modelValue', v)"
    />
  </form>
</template>

<style>
.list-search {
  width: 100%;
  min-width: 0;
}
/* By the page's content width, as FilterBar folds (docs/design.md, Widths). */
@container content (min-width: 640px) {
  .list-search {
    width: 18rem;
    max-width: 100%;
  }
}
</style>
