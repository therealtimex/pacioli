/**
 * #21: the till's pages, one chunk loaded only when a till page is opened
 * (router.ts), so the approval pages don't carry the till.
 */
export { default as Till } from './Till.vue';
export { default as TillClose } from './TillClose.vue';
export { default as TillSessions } from './TillSessions.vue';
export { default as TillSession } from './TillSession.vue';
