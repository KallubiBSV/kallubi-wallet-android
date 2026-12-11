import { handle } from './proxy.js';

// Cloudflare erlaubt in der Einstiegsdatei nur Handler-Exporte – die Logik liegt in proxy.js (getestet).
export default { fetch: (request, env) => handle(request, env) };
