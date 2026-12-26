import { execFileSync } from 'node:child_process';
if(process.env.CI)throw new Error('Reference updates are not permitted in CI');
// This is deliberately separate from normal test commands. Review image
// diffs before committing new screenshots.
execFileSync(process.execPath,['--test','tests/browser/visual.test.mjs'],{
  env:{...process.env,BROWSER:'chromium',UPDATE_VISUAL:'1'},stdio:'inherit'
});
