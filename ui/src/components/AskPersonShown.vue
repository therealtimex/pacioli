<script setup lang="ts">
/**
 * Issue 310: whom the owner is about to approve, as it was entered: the exact
 * address and all that your agent may ask them and tell them; then, folded, a
 * made-up message, which is long and must not be taken for the whole of it.
 * Somebody at a customer or supplier gets only the ready questions, listed
 * here. On the page, and on the owner's own device beside what their passkey
 * signs.
 */
import type { EnteredPerson } from '../../../agent-tools/asking/viewTypes';
import { accountWords } from '../lib/asking';
import { t } from '../lib/session';

defineProps<{ person: EnteredPerson }>();
</script>

<template>
  <div class="space-y-3" data-test="ask-shown">
    <div>
      <p class="font-medium break-words">{{ person.entered.person }}</p>
      <p class="break-words">
        {{ t(`asking.channel.${person.entered.channel}`) }}:
        <span class="id" data-test="ask-address">{{
          person.entered.address
        }}</span>
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('asking.shown.language', {
            language: t(`asking.language.${person.entered.language}`),
          })
        }}
      </p>
    </div>
    <template v-if="person.entered.party">
      <p>
        {{
          t('asking.shown.party', {
            person: person.entered.person,
            party: person.entered.party,
          })
        }}
      </p>
      <p class="font-medium">{{ t('asking.shown.many') }}</p>
    </template>
    <template v-else>
      <p>{{ t('asking.shown.company', { person: person.entered.person }) }}</p>
      <ul class="list-disc pl-5 text-sm" data-test="ask-accounts">
        <li
          v-for="a in person.entered.accounts"
          :key="a.account"
          class="break-words"
        >
          {{ accountWords(a) }}
        </li>
      </ul>
      <p class="text-sm" data-test="ask-pay">{{ t('asking.shown.pay') }}</p>
    </template>
    <div v-if="person.ready.length" class="space-y-1">
      <p class="text-sm">{{ t('asking.shown.ready') }}</p>
      <ul
        class="list-disc pl-5 text-sm"
        :lang="person.entered.language"
        data-test="ask-ready"
      >
        <li v-for="q in person.ready" :key="q">{{ q }}</li>
      </ul>
    </div>
    <p v-else class="text-sm" data-test="ask-own-words">
      {{ t('asking.shown.own') }}
    </p>
    <p class="text-sm" data-test="ask-fields">
      {{
        t('asking.shown.fields', {
          fields: person.fields.map((f) => t(`asking.field.${f}`)).join(', '),
        })
      }}
    </p>
    <details>
      <summary class="cursor-pointer text-sm">
        {{ t('asking.shown.example') }}
      </summary>
      <p
        class="
          whitespace-pre-wrap
          break-words
          border border-border
          rounded-md
          p-3
          mt-1
          text-sm
        "
        :lang="person.entered.language"
        data-test="ask-example"
      >
        {{ person.example }}
      </p>
    </details>
  </div>
</template>
