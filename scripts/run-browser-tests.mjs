// Run the retained browser checks and the expanded browser suite against
// exactly the dist artifact built by npm test / CI. No implicit rebuild.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
const files=readdirSync('tests/browser').filter(f=>f.endsWith('.test.mjs')).map(f=>'tests/browser/'+f);
let failed=false;
for(const engine of process.env.BROWSER?[process.env.BROWSER]:['chromium','webkit']){
  if(!['chromium','webkit'].includes(engine))throw new Error('Unsupported test engine: '+engine);
  const env={...process.env,BROWSER:engine};
  console.log('\nBrowser regression suite: '+engine);
  for(const args of [['scripts/check-layout.mjs'],['--test','--test-concurrency=1',...files]]){
    const result=spawnSync(process.execPath,args,{env,stdio:'inherit'});
    if(result.error)console.error(result.error);
    if(result.status!==0)failed=true;
  }
}
if(failed)process.exitCode=1;
