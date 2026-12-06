import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(ROOT, 'public', 'dist');
fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT, 'public', 'js', 'main.js')],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(distDir, 'app.min.js'),
});

const combinedCss = [
  fs.readFileSync(path.join(ROOT, 'public', 'css', 'tokens.css'), 'utf8'),
  fs.readFileSync(path.join(ROOT, 'public', 'css', 'public.css'), 'utf8'),
  fs.readFileSync(path.join(ROOT, 'public', 'css', 'app.css'), 'utf8'),
].join('\n');

const cssRes = await esbuild.transform(combinedCss, {
  loader: 'css',
  minify: true,
});
fs.writeFileSync(path.join(distDir, 'app.min.css'), cssRes.code, 'utf8');

const jsSize = fs.statSync(path.join(distDir, 'app.min.js')).size;
const cssSize = fs.statSync(path.join(distDir, 'app.min.css')).size;
console.log(`Built production assets: app.min.js (${jsSize} bytes), app.min.css (${cssSize} bytes)`);
