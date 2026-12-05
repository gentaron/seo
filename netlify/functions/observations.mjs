import { json, error, preflight } from '../lib/http.js';
import { withCompliance } from '../lib/rights.js';
import editorial from '../lib/editorial-observations.json' with { type: 'json' };

export default withCompliance('/api/observations', async (request) => {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  return json({
    schema: 'research.observations/1',
    federation: 'A',
    producer: 'urn:gentaron:workload:a:seo',
    kind: 'public-editorial',
    ...editorial,
  }, { cache: 'no-store' });
});
