import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

/**
 * The three scenarios of the API's Fake extractor, picked from SHA-256(file)[0] % 3, in this order
 * (FakeInvoiceExtractor.ScenarioFor): CleanInvoice, NeedsAttentionInvoice, SecondCleanInvoice.
 */
export type FakeScenario = 'clean' | 'needs-attention' | 'second-clean';

const SCENARIOS: readonly FakeScenario[] = ['clean', 'needs-attention', 'second-clean'];

/**
 * A valid PNG that the Fake extractor maps to the given scenario.
 * The header colour is varied until the hash picks that scenario.
 */
export function scenarioPng(
  scenario: FakeScenario,
  { width = 64, height = 40 }: { width?: number; height?: number } = {},
): Buffer {
  const wanted = SCENARIOS.indexOf(scenario);
  for (let seed = 0; ; seed++) {
    const png = documentPng(width, height, [seed % 256, 120, 200]);
    if (createHash('sha256').update(png).digest()[0] % 3 === wanted) return png;
  }
}

/** A light "page" with a coloured header band and a few grey text lines, so it reads as a document. */
function documentPng(width: number, height: number, [r, g, b]: number[]): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3); // filter byte 0 + RGB
    const header = y < Math.max(4, Math.round(height * 0.12));
    const line = !header && y % 8 < 2 && y > height * 0.2 && y < height * 0.9;
    for (let x = 0; x < width; x++) {
      const margin = x < width * 0.1 || x > width * 0.9;
      const [pr, pg, pb] = header ? [r, g, b] : line && !margin ? [190, 190, 196] : [250, 250, 247];
      row.set([pr, pg, pb], 1 + x * 3);
    }
    rows.push(row);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}
