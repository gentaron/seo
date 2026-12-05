import { json, error, preflight } from '../lib/http.js';
import { withCompliance } from '../lib/rights.js';
import { buildPublicObservations } from '../lib/editorial-observations.js';

export default withCompliance('/api/observations', async (request) => {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  try {
    return json(buildPublicObservations(), { cache: 'no-store' });
  } catch {
    return error('Editorial observations unavailable', 503);
  }
});
