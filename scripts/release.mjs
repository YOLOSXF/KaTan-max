// A Node runtime deployment: compiled frontend + authoritative server + ws only.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const runtime = [
  'server.js', 'server/static.js', 'config.js', 'bot.js',
  'game/engine.js', 'game/map-layouts.js', 'game/bot-scheduling.js',
  'bots/agent-tools.js', 'bots/llm-api.js', 'bots/memory.js', 'bots/narration.js',
  'bots/profiles.js', 'bots/road-planner.js',
  'package.json', 'package-lock.json', 'LICENSE', '.env.example',
];

// Shared by the source release and SEA. Omit known non-runtime inputs, but fail
// on links and unrecognised files so new asset types cannot silently disappear.
export function listClientAssets(clientDir) {
  const files = [];
  function walk(relative) {
    for (const entry of readdirSync(join(clientDir, relative), { withFileTypes: true })) {
      const name = entry.name;
      const file = relative ? relative + '/' + name : name;
      if (entry.isSymbolicLink()) throw new Error(`前端资源不能是符号链接：${file}`);
      if (name.startsWith('.') || /^(?:__tests__|tests?|specs?|designs?)$/i.test(name) ||
          /(?:^|\.)(?:test|spec|env)(?:\.|$)|\.map$/i.test(name) || file === 'ui') continue;
      if (entry.isDirectory()) {
        walk(file);
        continue;
      }
      const supported = file === 'index.html' ||
        /^assets\/.+\.(?:js|css|json|svg|png|webp|jpe?g|gif|avif|ico|woff2?|ttf|otf)$/i.test(file);
      if (!entry.isFile() || !supported) throw new Error(`未知前端资源，请检查发布清单：${file}`);
      files.push(file);
    }
  }
  if (!lstatSync(clientDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`缺少前端构建目录或目录为符号链接：${clientDir}`);
  }
  walk('');
  if (!files.includes('index.html')) throw new Error('缺少前端构建产物，请先运行 npm run build:client');
  return files.sort();
}

export function createRelease(root) {
  const output = join(root, 'dist/katanpro-release');
  for (const dir of ['dist', 'server', 'game', 'bots']) {
    if (!lstatSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`缺少运行目录或目录为符号链接：${dir}`);
    }
  }
  const docs = ['README.md', 'DEPLOY.md'].filter(file => existsSync(join(root, file)));
  const assets = listClientAssets(join(root, 'dist/client')).map(file => 'dist/client/' + file);
  const files = [...runtime, ...docs, ...assets];
  let size = 0;
  for (const file of files) {
    const info = lstatSync(join(root, file), { throwIfNoEntry: false });
    if (!info?.isFile()) throw new Error(`缺少运行文件或文件为符号链接：${file}`);
    size += info.size;
  }
  rmSync(output, { recursive: true, force: true });
  for (const file of files) {
    const target = join(output, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, file), target);
  }
  return { output, size };
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === script) {
  const { output, size } = createRelease(resolve(dirname(script), '..'));
  console.log(`发布目录：${output}`);
  console.log('部署：传输该目录，在目标机器运行 npm ci --omit=dev，再运行 npm start。');
  console.log(`文件总量：${(size / 1024 / 1024).toFixed(2)} MiB`);
}
