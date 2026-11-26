/** The page's period from the route query, defaulting to the fiscal year. */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { session } from './session';
import { defaultPeriod, periodFrom } from './views';
import { today } from './format';

export function usePeriod() {
  const route = useRoute();
  return computed(() =>
    periodFrom(route.query, defaultPeriod(session.companyView, today()))
  );
}
