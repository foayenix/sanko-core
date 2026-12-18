import { cpSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deepStrictEqual } from 'node:assert';

const here = new URL('./', import.meta.url);
const website = new URL('../sanko-landing page/public/', here);
function routes(dir) {
  const { rewrites, redirects, headers } = JSON.parse(readFileSync(new URL('vercel.json', dir), 'utf8'));
  return { rewrites, redirects, headers };
}
deepStrictEqual(routes(website), routes(here), 'Keep production routing in sync with public/vercel.json');
cpSync(fileURLToPath(website), fileURLToPath(new URL('dist/', here)), {
  recursive: true,
  filter: file => !basename(file).startsWith('.') &&
    !['api','package.json','vercel.json','node_modules'].includes(basename(file)),
});
