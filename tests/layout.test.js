import test from 'node:test';
import assert from 'node:assert/strict';
import { fitBoardWidth, boardAspect, landscapeLayoutReady } from '../dist/layout.js';
import { dimensionsForLevel } from '../dist/maze.js';

test('board sizing maximizes the reserved playing area and retains square cells in both orientations', () => {
  // Representative post-toolbar/safe-area dimensions, including browser
  // chrome reductions; not actual rendered-device measurements.
  const cases = [
    ['compact portrait', 410, 660, false, 10, 10],
    ['compact landscape', 820, 280, true, 10, 10],
    ['mini portrait', 724, 845, false, 12, 12],
    ['mini landscape', 1117, 665, true, 10, 10],
    ['mini landscape browser', 1117, 565, true, 10, 10],
  ];
  for (const [name, width, height, landscape, px, py] of cases) {
    for (let level=1; level<=5; level++) {
      const { cols, rows } = dimensionsForLevel(level, landscape, width/height);
      for (const ratio of [cols/rows, landscape ? 9/5 : 1]) {
        const fit = fitBoardWidth(width,height,px,py,ratio);
        const frameHeight = (fit-px)/ratio + py;
        assert.ok(fit <= width && frameHeight <= height+1e-8, name);
        assert.ok(width-fit < 1 || height-frameHeight < 1/ratio+1e-8, name+' maximizes one dimension');
        assert.ok(landscape ? cols>rows : cols===rows);
      }
    }
  }
});

test('existing compact screen sizing remains identical to the v0.15 formula', () => {
  for (const [width,height,ratio] of [[410,630,1],[414,290,1],[820,335,7/3],[932,280,2.5],[390,620,1]]) {
    assert.equal(fitBoardWidth(width,height,10,10,ratio), Math.max(1,Math.floor(Math.min(width-10,(height-10)*ratio)+10)));
  }
});

test('rotation rejects stale portrait measurements until the landscape layout is ready', () => {
  assert.equal(landscapeLayoutReady(410, 630, 932, 430), false);
  assert.equal(landscapeLayoutReady(410, 290, 932, 430), false);
  assert.equal(landscapeLayoutReady(814, 630, 932, 430), false);
  assert.equal(landscapeLayoutReady(814, 335, 430, 932), false);
  assert.equal(landscapeLayoutReady(814, 335, 932, 430), true);
  assert.equal(landscapeLayoutReady(814, 248, 932, 320), true);
  assert.equal(landscapeLayoutReady(1117, 665, 1133, 744), true);
});

test('short landscape game dimensions fill the safe width at every difficulty', () => {
  for (const [width,height] of [[814,248],[814,335],[1117,665]]) {
    for (let level=1;level<=5;level++) {
      const {cols,rows} = dimensionsForLevel(level,true,boardAspect(width,height,10,10));
      const fit=fitBoardWidth(width,height,10,10,cols/rows);
      assert.ok(fit >= width*.94, `${width}×${height} level ${level}: ${fit}`);
    }
  }
});
