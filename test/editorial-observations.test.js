import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../netlify/lib/editorial-observations.json' with { type: 'json' };
import { buildPublicObservations } from '../netlify/lib/editorial-observations.js';

const now = new Date('2026-12-05T16:00:00Z');

test('published records are bounded, linked and projected to editorial fields', () => {
  const source = structuredClone(catalog);
  source.items[0].internalNote = 'internal only';
  source.items[0].articleBody = 'unpublished third-party content';
  source.rawDump = 'internal source dump';
  const published = buildPublicObservations(source, now);
  assert.equal(published.status, 'ok');
  assert.equal(published.producer, 'urn:gentaron:workload:a:seo');
  assert.equal(published.items.length, 12);
  assert.equal(published.items.find(({ id }) => id === "wmo-djf-2026-outlook").publishedOn, "2026-12-03");
  assert.equal(new Set(published.items.map((item) => item.category)).size, 5);
  assert.doesNotMatch(JSON.stringify(published), /internalNote|articleBody|rawDump|unpublished third-party/);
});

test('expired or withdrawn notes leave the public feed', () => {
  const late = buildPublicObservations(catalog, new Date('2026-12-20T16:00:00Z'));
  assert.equal(late.status, 'stale');
  assert.deepEqual(late.items, []);
  const source = structuredClone(catalog);
  source.items[0].withdrawn = true;
  const published = buildPublicObservations(source, now);
  assert.equal(published.items.length, 11);
  assert.ok(!published.items.some(({ id }) => id === source.items[0].id));
});

test('refuses unreviewed source hosts, non-HTTPS links and duplicated IDs', () => {
  for (const url of ['https://www.eia.gov.example.test/path', 'http://www.eia.gov/', 'https://private.test/']) {
    const source = structuredClone(catalog);
    source.items[0].url = url;
    assert.throws(() => buildPublicObservations(source, now), /Unreviewed/);
  }
  assert.throws(() => buildPublicObservations({ ...catalog, items: [catalog.items[0], catalog.items[0]] }, now), /duplicate/);
  assert.throws(() => buildPublicObservations({ ...catalog, expiresOn: '2027-01-30' }, now), /publication window/);
});
