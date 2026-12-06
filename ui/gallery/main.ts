/**
 * The Pacioli design gallery (#77): the review bar, or (with `?frame`) one
 * page inside its iframe. The app's own styles, no second copy. Nothing
 * here talks to a server: no fetch, no token, sample data only.
 */
import { createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import '../src/styles.css';
import Frame from './Frame.vue';
import Gallery from './Gallery.vue';
import { manifest } from './registry';

// Every page and scenario, as data, for the headless pass
// (ui/tests/testGallery.spec.ts) and anyone scripting a review.
(window as unknown as { pacioliGallery: unknown }).pacioliGallery = {
  manifest: manifest(),
};

if (new URLSearchParams(window.location.search).has('frame')) {
  // Components that link (Button with `to`, Card as a router-link) need a
  // router; in memory, so a click never leaves the gallery page.
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      // #69 D1: the document and approval links of the Document entries,
      // by the app's own route names (ui/src/router.ts).
      {
        path: '/doc/:schemaName/:name',
        name: 'document',
        component: { render: () => null },
      },
      { path: '/a/:id', name: 'detail', component: { render: () => null } },
      { path: '/:any(.*)*', component: { render: () => null } },
    ],
  });
  createApp(Frame).use(router).mount('#app');
} else {
  createApp(Gallery).mount('#app');
}
