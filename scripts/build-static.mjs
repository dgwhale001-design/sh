import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const template = await readFile(resolve(root, 'site/index.html'), 'utf8');
const specialProgramCss = await readFile(resolve(root, 'site/special-program.css'), 'utf8');
const specialProgramJs = await readFile(resolve(root, 'site/special-program.js'), 'utf8');
const vocabularyCSS = await readFile(resolve(root, 'site/vocabulary-test.css'), 'utf8');
const vocabularyJS = await readFile(resolve(root, 'site/vocabulary-test.js'), 'utf8');
const logo = await readFile(resolve(root, 'public/brand-logo.png'));
const html = template
  .replaceAll('__LOGO_DATA__', `data:image/png;base64,${logo.toString('base64')}`)
  .replaceAll('__SUPABASE_URL__', process.env.SUPABASE_URL || '')
  .replaceAll('__SUPABASE_ANON_KEY__', process.env.SUPABASE_ANON_KEY || '')
  .replace('__SPECIAL_PROGRAM_CSS__', specialProgramCss)
  .replace('__SPECIAL_PROGRAM_JS__', () => specialProgramJs)
  .replace('__VOCAB_TEST_CSS__', () => vocabularyCSS)
  .replace('__VOCAB_TEST_JS__', () => vocabularyJS);
const worker = `const html=${JSON.stringify(html)};\nexport default {async fetch(request){const url=new URL(request.url);if(url.pathname==='/favicon.ico'){return new Response(null,{status:204});}return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});}};\n`;

await mkdir(resolve(root, 'dist/server'), { recursive: true });
await writeFile(resolve(root, 'dist/server/index.js'), worker, 'utf8');
await mkdir(resolve(root, 'dist/public'), { recursive: true });
await writeFile(resolve(root, 'dist/public/index.html'), html, 'utf8');
await copyFile(resolve(root, 'public/favicon.svg'), resolve(root, 'dist/public/favicon.svg'));
console.log('Built Cloudflare Worker and Vercel static output');
