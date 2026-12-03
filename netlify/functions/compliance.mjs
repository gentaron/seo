/**
 * GET /api/compliance — 権利台帳と、公開面・収集ごとの現在の判定
 *
 * 外部のデータを含まない自前の公開面。止めている理由と、許諾の付け方を誰でも確かめられる。
 */

import { compliancePayload, withCompliance } from '../lib/rights.js';
import { json, error, preflight } from '../lib/http.js';

async function handler(request) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  return json({ ok: true, ...compliancePayload() }, { cache: 'no-store' });
}

export default withCompliance('/api/compliance', handler);
