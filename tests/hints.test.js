import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, neighbors, distances, generateMaze } from '../dist/maze.js';
import { hintRoute, HintCoach, HINT_STEPS } from '../dist/hints.js';

function branchMaze() {
  const cols=4, rows=3;
  const walls=new Uint8Array(cols*rows).fill(15);
  for(const [a,b] of [[0,1],[1,2],[2,3],[3,7],[7,11],[1,5],[5,4],[4,8],[8,9],[9,10],[10,6]]){
    const dx=b%cols-a%cols, dy=Math.floor(b/cols)-Math.floor(a/cols);
    const direction=DIRECTIONS.find(d=>d.dx===dx && d.dy===dy);
    walls[a]&=~direction.wall;
    walls[b]&=~direction.opposite;
  }
  return {cols,rows,walls,start:0,goal:11};
}

test('short hints follow open edges toward the goal, including backtracking from a dead end', () => {
  const maze=branchMaze();
  assert.equal(HINT_STEPS,4);
  assert.deepEqual(hintRoute(maze,0),[0,1,2,3,7]);
  assert.deepEqual(hintRoute(maze,4),[4,5,1,2,3]);
  assert.deepEqual(hintRoute(maze,7),[7,11]);
  assert.deepEqual(hintRoute(maze,11),[]);
});

test('hints work from every cell of a generated hard maze and reveal at most four steps', () => {
  const maze=generateMaze(25,16,'hard');
  const dist=distances(maze,maze.goal);
  for(let cell=0;cell<dist.length;cell++){
    const path=hintRoute(maze,cell);
    if(cell===maze.goal){assert.deepEqual(path,[]);continue;}
    assert.equal(path[0],cell);
    assert.equal(path.length-1,Math.min(4,dist[cell]));
    for(let i=1;i<path.length;i++){
      assert.ok(neighbors(maze,path[i-1]).includes(path[i]));
      assert.equal(dist[path[i]],dist[path[i-1]]-1);
    }
  }
});

test('only an attempted maze can prompt and progress resets the suggestion', () => {
  const coach=new HintCoach(branchMaze(),0);
  assert.equal(coach.shouldSuggest(60000),false);
  coach.noteAttempt(0,60000);
  assert.equal(coach.shouldSuggest(77999),false);
  assert.equal(coach.shouldSuggest(78000),true);
  coach.noteAttempt(1,79000);
  assert.equal(coach.shouldSuggest(79000),false);
  coach.reset(1);
  assert.equal(coach.shouldSuggest(200000),false);
});

test('repeated blocked attempts cause an earlier, latched suggestion', () => {
  const coach=new HintCoach(branchMaze(),0);
  coach.noteAttempt(0,0);
  coach.noteAttempt(0,3000);
  coach.noteAttempt(0,6400);
  assert.equal(coach.shouldSuggest(6499),false);
  assert.equal(coach.shouldSuggest(6500),true);
  assert.equal(coach.shouldSuggest(10000),true);
  coach.noteAttempt(1,11000);
  assert.equal(coach.shouldSuggest(11000),false);
});

test('oscillation and wrong turns are noticed despite activity but good progress is quiet', () => {
  const coach=new HintCoach(branchMaze(),1);
  coach.noteAttempt(1,0);
  for(let i=1;i<=6;i++) coach.noteAttempt(i%2?5:1,i*2000);
  assert.equal(coach.shouldSuggest(11999),false);
  assert.equal(coach.shouldSuggest(12000),true);
  coach.noteAttempt(2,13000);
  assert.equal(coach.shouldSuggest(13000),false);
  coach.noteAttempt(3,24000);
  assert.equal(coach.shouldSuggest(24000),false);
  coach.noteAttempt(7,35000);
  assert.equal(coach.shouldSuggest(35000),false);
  coach.noteAttempt(11,46000);
  assert.equal(coach.shouldSuggest(46000),false);
});
