// The standalone Chrome acceptance page. The committed page embeds the library as it
// was at the Aug 9 Canary acceptance run (0.1.0-alpha.3, emitting provider-conformance-report/1). It is
// the page behind evidence/chrome-webmcp-2026-08-09, so it is kept as it was and marked historical rather
// than presented as the current lane. A rebuild must name the contract the current library emits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

test('the committed acceptance page says it is historical, and which library it embeds', () => {
  const html = read('acceptance/chrome-webmcp-acceptance.html');
  assert.match(html, /id="historical"/);
  assert.match(html, /Historical/);
  assert.match(html, /0\.1\.0-alpha\.3/);
  assert.match(html, /evidence\/chrome-webmcp-2026-08-09/);
  assert.match(html, /provider-conformance-single-report\/2/, 'the banner names the current contract');
});

test('the acceptance README marks the page historical', () => {
  const md = read('acceptance/README.md');
  assert.match(md, /historical/i);
  assert.match(md, /0\.1\.0-alpha\.3/);
});

test('a rebuilt page names the contract the current library emits, not a hard-coded /1', () => {
  const script = read('scripts/build-acceptance.ts');
  assert.doesNotMatch(script, /<code>provider-conformance-report\/1<\/code>/);
  assert.match(script, /REPORT_VERSION/);
});
