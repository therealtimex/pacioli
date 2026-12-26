<script setup lang="ts">
/**
 * #77 G2 (task 77): the till's pay bar, pulled out of pages/Till.vue
 * unchanged so the design gallery can draw the real one. #97: on a phone,
 * the total and Sale stay at the bottom while the cart scrolls; why there
 * is no total yet; after a sale, its done line (or the error) until the
 * next scan. The page decides when it shows. Its styles came with it, unscoped as
 * they were on the page.
 */
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import Button from '../ui/Button.vue';
import Icon from '../ui/Icon.vue';

defineProps<{
  /** Lines in the cart: the total and Sale; else the done or error line. */
  hasCart: boolean;
  /** The priced total; null before pricing. */
  total: string | null;
  currency: string | null;
  /** Being priced. */
  updating: boolean;
  /** Why there is no total yet (the page's words); '' when there is one. */
  why: string;
  /** Still due or the change; null before pricing. */
  status: string | null;
  saleError: string;
  /** Issue 341: the total changed when Sale was pressed: marked as new. */
  newTotal?: boolean;
  /** The last sale's done line; null: none. */
  done: string | null;
  canSell: boolean;
  sending: boolean;
}>();
const emit = defineEmits<{ (e: 'sell'): void }>();
</script>

<template>
  <div class="till-paybar" data-test="till-paybar">
    <template v-if="hasCart">
      <div class="min-w-0">
        <div class="text-xs text-text-muted">
          {{ newTotal ? t('till.total.new') : t('till.receipt.total') }}
        </div>
        <div
          v-if="total !== null && !(why && !updating)"
          class="text-lg font-semibold tnum"
        >
          {{ amt(total, currency) }}
          <Icon v-if="updating" name="spinner" />
        </div>
        <div
          v-else
          class="text-sm text-status-warn-fg"
          data-test="till-paybar-why"
        >
          <Icon v-if="updating" name="spinner" /> {{ why }}
        </div>
        <div
          v-if="status !== null && total !== null && !why"
          class="text-xs tnum"
        >
          {{ status }}
        </div>
        <div
          v-if="saleError"
          class="text-xs text-status-danger-fg"
          role="alert"
          data-test="till-paybar-error"
        >
          {{ saleError }}
        </div>
      </div>
      <Button
        :disabled="!canSell"
        :loading="sending"
        data-test="till-paybar-sell"
        @click="emit('sell')"
        >{{ t('till.sell') }}</Button
      >
    </template>
    <p
      v-else-if="done !== null"
      class="text-sm font-semibold"
      role="status"
      data-test="till-paybar-done"
    >
      {{ done }}
    </p>
    <p
      v-else
      class="text-sm text-status-danger-fg"
      role="alert"
      data-test="till-paybar-error"
    >
      {{ saleError }}
    </p>
  </div>
</template>

<style>
.till-paybar {
  position: sticky;
  bottom: var(--busy-band);
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
}
/* #97 v2 (S4 4): wherever the till is one column (the grid's own
   breakpoint, 60 rem of content), not only on a phone. */
@container content (min-width: 60rem) {
  .till-paybar {
    display: none;
  }
}
</style>
