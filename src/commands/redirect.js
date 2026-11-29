/**
 * Internal `redirect` command.
 *
 * Spawned detached by `startShort`. It writes one plain line to the log (no
 * colors: this output is also redirected to `.dsh-web/dsh-web.log`) and then
 * serves 302s until it is signalled.
 */

import { createRedirectServer, shortBindHost } from '../shortlink.js';

export async function redirect(cfg) {
  const host = shortBindHost(cfg);
  const port = cfg.shortPort;
  const server = createRedirectServer();

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      console.log(`short: http://${host}:${port}/`);
      resolve();
    });
  });

  return 0;
}
