import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { createRelease } from '../scripts/release.mjs';

const runtime = [
  'server.js', 'server/static.js', 'config.js', 'bot.js',
  'game/engine.js', 'game/map-layouts.js', 'game/bot-scheduling.js',
  'bots/agent-tools.js', 'bots/llm-api.js', 'bots/memory.js', 'bots/narration.js',
  'bots/profiles.js', 'bots/road-planner.js',
  'package.json', 'package-lock.json', 'LICENSE', '.env.example', 'README.md', 'DEPLOY.md',
];
const compiled = [
  'index.html', 'assets/index-abcd1234.js', 'assets/index-ZYXW_123.css', 'assets/board-1abCD2_3.js',
  'assets/fonts/title.woff2', 'assets/ore.svg', 'assets/terrain/wood.webp', 'assets/ui/build-city.webp',
  'assets/coastline/config/coastline_config.json', 'assets/coastline/layers/water_bg.png',
].map(file => 'dist/client/' + file);

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'katan-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'dist/katanpro-release');
  function put(file, contents = file) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), contents);
  }
  for (const file of [...runtime, ...compiled]) put(file);
  const run = () => createRelease(root);
  return { root, output, put, run };
}

test('release includes only runtime modules, metadata and compiled client assets', t => {
  const { output, put, run } = fixture(t);
  put('README.md', 'Developer source marker\n[Refactor](docs/REFACTOR.md)\nnpm run build:client\nnpm run release\n');
  for (const dir of ['server', 'game', 'bots', 'dist/client/assets']) {
    for (const file of ['.env', '.env.local', 'tests/example.js', 'design/draft.png', 'private.test.js']) {
      put(dir + '/' + file);
    }
  }
  for (const file of [
    '.env', 'game/unused.js', 'bots/notes.txt', 'server/draft.js', 'ui/draft.png',
    'dist/client/.env', 'dist/client/assets/.cache/hidden.js', 'dist/client/assets/index-abcd1234.js.map',
    'dist/client/test/example.js', 'dist/client/design/draft.webp', 'dist/katanpro-release/stale.js',
  ]) put(file);
  const { size } = run();
  const files = readdirSync(output, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => relative(output, join(entry.parentPath, entry.name)).split(sep).join('/'));
  assert.deepEqual(files.sort(), [...runtime, ...compiled].sort());
  const readme = readFileSync(join(output, 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /Developer source marker|docs\/REFACTOR\.md|npm run (?:build|release)/);
  assert.match(readme, /npm ci --omit=dev\nnpm start/);
  assert.match(readme, /\[DEPLOY\.md\]\(DEPLOY\.md\)/);
  for (const file of files.filter(file => file !== 'README.md')) {
    assert.equal(readFileSync(join(output, file), 'utf8'), file);
  }
  const bytes = files.reduce((total, file) => total + readFileSync(join(output, file)).length, 0);
  assert.equal(size, bytes);
});

test('release rejects symlinked compiled assets before copying', t => {
  const { root, put, run } = fixture(t);
  put('.env');
  symlinkSync(join(root, '.env'), join(root, 'dist/client/assets/secret.svg'));
  assert.throws(run, /secret\.svg/);
});

test('release rejects unknown compiled files and preserves the previous release on validation failure', t => {
  const { output, put, run } = fixture(t);
  put('dist/katanpro-release/previous.js');
  put('dist/client/assets/secret.pem');
  assert.throws(run, /secret\.pem/);
  assert.equal(readFileSync(join(output, 'previous.js'), 'utf8'), 'dist/katanpro-release/previous.js');
});

test('release rejects a symlink in place of an allowlisted source file', t => {
  const { root, put, run } = fixture(t);
  put('.env');
  rmSync(join(root, 'server/static.js'));
  symlinkSync(join(root, '.env'), join(root, 'server/static.js'));
  assert.throws(run, /static\.js/);
});
