// Regenerates src/generated/*.ts from specs/*.openapi.json.
// `npm run generate:fetch` first refreshes specs/ from the live services.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apis = {
  feed: 'https://feed.tensorust.com/openapi.json',
  prices: 'https://prices.tensorust.com/openapi.json',
  uas: 'https://uas.tensorust.com/openapi.json',
  pro: 'https://sbom.tensorust.com/openapi.json',
  router: 'https://router.tensorust.com/openapi.json',
  spend: 'https://spend.tensorust.com/openapi.json',
};

if (process.argv.includes('--fetch')) {
  for (const [name, url] of Object.entries(apis)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const spec = await res.json();
    writeFileSync(join(root, 'specs', `${name}.openapi.json`), JSON.stringify(spec, null, 2) + '\n');
    console.log(`fetched ${name} (${spec.info?.version})`);
  }
}

const bin = join(root, 'node_modules', 'openapi-typescript', 'bin', 'cli.js');
for (const name of Object.keys(apis)) {
  execFileSync(
    process.execPath,
    [bin, join(root, 'specs', `${name}.openapi.json`), '-o', join(root, 'src', 'generated', `${name}.ts`)],
    { stdio: 'inherit' },
  );
}
