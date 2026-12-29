import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'packages', 'web', 'dist');
const dstDir = path.join(root, 'android-tv', 'app', 'src', 'main', 'assets', 'web');

if (!fs.existsSync(srcDir)) {
  console.error(`Web build not found at ${srcDir}. Run "npm run build:web" first.`);
  process.exit(1);
}

fs.rmSync(dstDir, { recursive: true, force: true });
fs.mkdirSync(dstDir, { recursive: true });
fs.cpSync(srcDir, dstDir, { recursive: true });
console.log(`Synced Crown & Clash web bundle -> ${dstDir}`);
