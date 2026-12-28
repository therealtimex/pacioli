<script setup lang="ts">
/**
 * Issue 414: /till/cashiers is the Users page at its cashiers. A page of its
 * own, so that going from here to Users opens that page anew: one page that
 * serves both would stop loading after the change (lib/useLoad.ts, ui r142).
 */
import Credentials from './Credentials.vue';
</script>

<template><Credentials /></template>
