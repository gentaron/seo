/**
 * テスト用: 台帳の全出所・全機能を「確認済み」にした写しを作る。
 * 本物の data_rights.json は書き換えない。既存の機能テスト (観測・採点・API の形) は、
 * これを useRegistryForTesting に渡してから動かす。出荷時の停止状態は compliance.test.js が検査する。
 */
import { REGISTRY } from '../netlify/lib/rights.js';

const OK = { reviewChecks: {"necessity":"test-only evidence","licenseScope":"test-only evidence","storageAndDeletion":"test-only evidence","processingAndDerivatives":"test-only evidence","privacyAndAttribution":"test-only evidence","legalAndRights":"test-only evidence","provenanceAndAccuracy":"test-only evidence","misinterpretationPrevention":"test-only evidence","privacyAndTransparency":"test-only evidence","correctionAndWithdrawal":"test-only evidence","distributionAndCache":"test-only evidence"}, reviewer: 'test-fixture', reviewedAt: '2026-12-03', evidence: ['test fixture — not a real clearance'] };

export function clearedRegistry() {
  const reg = structuredClone(REGISTRY);
  reg.sources = reg.sources.map((s) => ({
    ...s, ...OK, licenseStatus: 'cleared', automatedAccess: 'allowed', commercialUse: 'allowed',
    redistribution: 'allowed', mcpDistribution: 'allowed',
  }));
  reg.features = Object.fromEntries(Object.entries(reg.features).map(([k, f]) => [k, { ...f, ...OK, status: 'cleared' }]));
  return reg;
}
