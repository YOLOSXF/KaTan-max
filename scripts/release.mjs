// A Node runtime deployment: compiled frontend + authoritative server + ws only.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'dist', 'katanpro-release');
const required = ['server.js', 'server', 'config.js', 'bot.js', 'bots', 'game',
  'dist/client', 'package.json', 'package-lock.json', 'LICENSE', '.env.example'];
if (!existsSync(join(root, 'dist/client/index.html'))) {
  throw new Error('缺少前端构建产物，请先运行 npm run build:client');
}
for (const file of required) {
  if (!existsSync(join(root, file))) throw new Error(`缺少运行文件：${file}`);
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const file of required) {
  const target = join(output, file);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(root, file), target, { recursive: true });
}
// Keep the license and operational instructions in the deployed copy as well.
for (const file of ['README.md', 'DEPLOY.md']) {
  if (!existsSync(join(root, file))) continue;
  mkdirSync(dirname(join(output, file)), { recursive: true });
  cpSync(join(root, file), join(output, file));
}
const sizeOf = file => statSync(file).isDirectory()
  ? readdirSync(file).reduce((sum, name) => sum + sizeOf(join(file, name)), 0) : statSync(file).size;
console.log(`发布目录：${output}`);
console.log('部署：传输该目录，在目标机器运行 npm ci --omit=dev，再运行 npm start。');
console.log(`文件总量：${(sizeOf(output) / 1024 / 1024).toFixed(2)} MiB；不包含设计素材、测试或密钥。`);
