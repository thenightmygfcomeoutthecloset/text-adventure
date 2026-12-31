const { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const output = resolve(root, 'vercel-public');
const publicFiles = [
  '样式.css', '界面.css', '世界库.css', '阅读界面.css',
  '数据.js', '游戏.js', '界面.js', '世界库.js', '阅读界面.js',
];

const index = readFileSync(resolve(root, 'index.html'), 'utf8');
const mode = '<meta name="app-model-mode" content="auto">';
if (!index.includes(mode)) {
  throw new Error('The standalone page must specify its default model mode.');
}

mkdirSync(output, { recursive: true });
writeFileSync(resolve(output, 'index.html'), index.replace(mode, mode.replace('auto', 'hosted')));
for (const file of publicFiles) {
  copyFileSync(resolve(root, file), resolve(output, file));
}
cpSync(resolve(root, 'assets', 'ui'), resolve(output, 'assets', 'ui'), { recursive: true });
