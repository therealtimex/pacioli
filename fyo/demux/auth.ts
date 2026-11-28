import { AuthDemuxBase } from 'utils/auth/types';
import { Creds } from 'utils/types';

/**
 * Default auth demux: no telemetry or error-log credentials. The desktop app
 * read them from the main process over IPC.
 */
export class AuthDemux extends AuthDemuxBase {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(isElectron?: boolean) {
    super();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async getCreds(): Promise<Creds> {
    return { errorLogUrl: '', tokenString: '', telemetryUrl: '' };
  }
}
