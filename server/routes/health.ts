import { getCoreInfo, isCoreReady } from '../core';
import { HttpError, Router } from '../http';

export function register(router: Router) {
  router.get(
    '/health',
    () => {
      if (!isCoreReady()) {
        throw new HttpError(503, 'not_ready', 'Core is not initialised');
      }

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
    { concurrent: true }
  );
}
