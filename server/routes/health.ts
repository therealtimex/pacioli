import { companySetupPending } from '../companySetup';
import { companies } from '../companies';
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
      if (!isCoreReady()) {
        throw new HttpError(503, 'not_ready', 'Core is not initialised');
      }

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
