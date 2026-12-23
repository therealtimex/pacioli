<script setup lang="ts">
/**
 * Issue 287, part 2b: one quiet line on the pages whose figures rest on the
 * VAT method, while the owner hasn't saved it (the server's
 * `vatMethodNotSaved`). No figure changes; it is gone once saved. `before`:
 * one is saved from that day, and not for the days before it.
 */
import { day } from '../lib/format';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{ about: 'vat' | 'cit'; before?: string }>();
</script>

<template>
  <Notice level="note" data-test="vat-method-not-saved"
    >{{
      before
        ? t(`vatMethodRow.noteBefore.${about}`, { date: day(before) })
        : t(`vatMethodRow.note.${about}`)
    }}
    <template #action>
      <router-link
        :to="{ name: 'settings', query: { focus: 'vat-method' } }"
        class="link"
        >{{ t('vatMethodRow.choose') }}</router-link
      >
    </template>
  </Notice>
</template>
