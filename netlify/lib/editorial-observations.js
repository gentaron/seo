import editorial from './editorial-observations.json' with { type: 'json' };

const CATEGORIES = new Set(['economy', 'technology', 'science', 'trade', 'energy']);
// Source hosts are reviewed as first-party publication pages. They are links
// in editorial copy and do not grant collection or redistribution rights.
const PUBLISHERS = new Set([
  'www.federalreserve.gov', 'www.nist.gov', 'www.esa.int', 'science.nasa.gov',
  'www.stat.go.jp', 'www.dosm.gov.my', 'www.oecd.org', 'portwatch.imf.org',
  'www.eia.gov', 'thedocs.worldbank.org', 'wmo.int', 'csrc.nist.gov',
]);

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid date');
  }
  return value;
}

function editorialText(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max ||
      /[<>\u0000-\u001f\u007f]/.test(value)) throw new Error('Invalid editorial text');
  return value;
}

function selectObservation(entry) {
  const { id, category, state, title, summary, nextCheck, eventEndOn, publishedOn, publisher, url } = entry;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(id) ||
      !CATEGORIES.has(category) || (state !== 'scheduled' && state !== 'published')) {
    throw new Error('Invalid editorial observation');
  }
  const source = new URL(url);
  if (source.protocol !== 'https:' || source.username || source.password || source.port ||
      !PUBLISHERS.has(source.hostname)) throw new Error('Unreviewed publication URL');
  return {
    id, category, state,
    title: editorialText(title, 130),
    summary: editorialText(summary, 360),
    nextCheck: editorialText(nextCheck, 360),
    publishedOn: publishedOn == null ? null : date(publishedOn),
    eventEndOn: state === 'scheduled' ? date(eventEndOn) : null,
    publisher: editorialText(publisher, 80),
    url: source.href,
  };
}

export function buildPublicObservations(data = editorial, now = new Date()) {
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  const reviewedOn = date(data.reviewedOn);
  const expiresOn = date(data.expiresOn);
  if (reviewedOn > today || expiresOn < reviewedOn ||
      Date.parse(expiresOn) - Date.parse(reviewedOn) > 21 * 86_400_000) {
    throw new Error('Invalid editorial publication window');
  }
  const fresh = today <= expiresOn;
  const items = fresh ? data.items.filter((row) => row.withdrawn !== true).map(selectObservation) : [];
  if (items.some((item) => item.publishedOn && item.publishedOn > today) ||
      items.length > 12 || new Set(items.map((row) => row.id)).size !== items.length) {
    throw new Error('Invalid observation dates, item count, or duplicate IDs');
  }
  return {
    schema: 'research.observations/1',
    federation: 'A',
    producer: 'urn:gentaron:workload:a:seo',
    kind: 'public-editorial',
    status: fresh ? 'ok' : 'stale',
    reviewedOn,
    expiresOn,
    items,
  };
}
