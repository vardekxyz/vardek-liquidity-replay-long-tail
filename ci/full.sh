#!/bin/bash
# Runs only in the disposable, network-disabled test container.
set -Eeuo pipefail
umask 077
stage=21
trap 'exit "$stage"' ERR
mkdir /work/home /work/app
cd /work/app
cp -R /src/. .
test ! -e fixtures && test ! -L fixtures || exit 21
ln -s /recordings fixtures
test "$(node -v)" = v22.24.0

# Check the six recorded cases separately from the other 41. No dependencies
# are needed for either Node test invocation.
stage=22
node --test --test-reporter=tap --test-concurrency=1 test/real-fixtures.test.mjs > /work/history.tap
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const tap = readFileSync('/work/history.tap', 'utf8');
const titles = [...tap.matchAll(/^ok \d+ - (.+)$/gm)].map(m => m[1]);
assert.equal(titles.length, 6);
assert.equal(new Set(titles).size, 6);
assert.equal(createHash('sha256').update(titles.sort().join('\n')+'\n').digest('hex'),
  '01c19289ba3c50d667f513b46f7dd139bd14cafb8addd7cfd4355772651aa3da');
for (const [k,v] of Object.entries({tests:6, pass:6, fail:0, skipped:0, cancelled:0, todo:0}))
  assert.deepEqual(tap.split('\n').filter(l => l.startsWith('# '+k+' ')), ['# '+k+' '+v]);
JS

stage=23
test "$(pnpm --version)" = 10.34.10
cp -R /tools/store /work/store
chmod -R u+rwX /work/store
pnpm install --frozen-lockfile --offline --store-dir /work/store
test "$(pnpm exec playwright --version)" = "Version $1"

stage=24
pnpm run build
test -s .next/BUILD_ID
stage=25
pnpm run check

stage=26
cat > playwright.ci.config.ts <<'TS'
import config from './playwright.config';
import { defineConfig } from '@playwright/test';
if (!config.webServer || Array.isArray(config.webServer)) throw Error('local server required');
export default defineConfig({
  ...config, retries: 0, forbidOnly: true, workers: 2,
  use: { ...config.use, trace: 'off', screenshot: 'off', video: 'off' },
  outputDir: '/work/results',
  webServer: { ...config.webServer, reuseExistingServer: false,
    command: 'pnpm start -H 127.0.0.1 -p 3100' },
  reporter: [['json', { outputFile: '/work/browser.json' }]]
});
TS
pnpm run test:e2e --config=playwright.ci.config.ts

stage=27
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const report = JSON.parse(readFileSync('/work/browser.json', 'utf8'));
assert.equal(report.errors.length, 0);
const rows = [];
function visit(suite) {
  for (const spec of suite.specs || []) for (const t of spec.tests) {
    assert.equal(t.expectedStatus, 'passed');
    assert.equal(t.results.length, 1);
    assert.equal(t.results[0].status, 'passed');
    rows.push([t.projectName, spec.file.replace(/^e2e\//,''), spec.title].join('\t'));
  }
  for (const child of suite.suites || []) visit(child);
}
visit(report);
assert.equal(rows.length, 72);
assert.equal(new Set(rows).size, 72);
assert.equal(createHash('sha256').update(rows.sort().join('\n')+'\n').digest('hex'),
  'c6fd3bfa4bce05d0a89a8815bebd0ed09f6e6ff6b4327fc043196a925634bf92');
JS
