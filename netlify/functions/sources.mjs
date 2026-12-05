import { json, error, preflight } from '../lib/http.js';
import { withCompliance } from '../lib/rights.js';
import { publicSources } from '../lib/public-source-directory.js';

export default withCompliance('/api/sources', async (request) => {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  try {
    return json(publicSources(new URL(request.url).searchParams), { cache: 'no-store' });
  } catch (err) {
    if (err instanceof RangeError) return error(err.message, 400);
    throw err;
  }
});
