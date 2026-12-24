import { companySetupPending } from '../companySetup';
import { companies, companiesOpening, mainRefusal } from '../companies';
import { getCoreInfo, isCoreReady } from '../core';
import { HttpError, Router } from '../http';

export function register(router: Router) {
  router.get(
    '/health',
    () => {
      // #25: running and waiting for the setup page is healthy (the host
      // swaps an update in on /health), with no company to report.
      if (companySetupPending()) {
        return { ok: true, setupNeeded: true };
      }
      // Issue 234: main refused (a what-if copy): running, at the company
      // list. No path or evidence without a token: the reason only.
      const refused = mainRefusal();
      if (refused && !companiesOpening())
        return {
          ok: true,
          mainRefused: { code: refused.shownAs, reason: refused.reason },
          ...(companies().length > 1 ? { companies: companies().length } : {}),
        };
      if (!isCoreReady()) {
        throw new HttpError(503, 'not_ready', 'Core is not initialised');
      }
      // lead r82 (#46): while the companies open, only main is registered
      // and the folders may hold more: none is named until every one has
      // opened or been refused. Still healthy, as before this window (the
      // host's update check waits for main only); the company routes answer
      // 503 core_not_ready meanwhile.
      if (companiesOpening()) return { ok: true, companiesOpening: true };

      // #46: with several companies, none is named without a token.
      if (companies().length > 1)
        return { ok: true, companies: companies().length };
      const info = getCoreInfo();
      return {
        ok: true,
        dbPath: info.dbPath,
        companyName: info.companyName,
        countryCode: info.countryCode,
        currency: info.currency,
        pacioliVersion: info.pacioliVersion,
        appVersion: info.appVersion,
        dbVersion: info.dbVersion,
        created: info.created,
      };
    },
    { concurrent: true, noCompany: true }
  );
}
