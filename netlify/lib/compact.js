import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const compress = promisify(gzip);
export const COMPACT_HEADER = 'UC-ALLCOPY/1 gzip+base64';

/** Keep the full observation data, including original URLs, values and timestamps. */
export async function buildCompact(observations) {
  const json = JSON.stringify({ schema: 'undercurrent.allcopy/1', ...observations });
  const gzip = await compress(json);
  return { gzip, text: `${COMPACT_HEADER}\n${gzip.toString('base64')}\n`, originalBytes: Buffer.byteLength(json) };
}
