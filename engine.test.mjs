import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SCENARIO, SCENARIOS, normalizeScenario, planScenario } from './engine.mjs';

const material = 'Sample';
const scenario = (lengths, capacities, stockLength, kerfMm = 0) => ({
  kerfMm,
  stock: stockLength === null ? [] : [{ material, lengthMm: stockLength }],
  offcuts: capacities.map((lengthMm, i) => ({ id: `off-${i}`, material, lengthMm })),
  requests: lengths.map((lengthMm, i) => ({ id: `req-${i}`, material, lengthMm, quantity: 1 })),
});
const orderedScore = p => [p.newBoards, -p.offcutPieceMm || 0, p.offcutsUsed];
const tupleCompare = (a,b) => a[0]-b[0] || a[1]-b[1] || a[2]-b[2];

function assertWitness(result, plan) {
  const assigned = [];
  const rack = new Map(result.scenario.offcuts.map(board => [board.id, board]));
  const stock = new Map(result.scenario.stock.map(board => [board.material, board.lengthMm]));
  assert.equal(new Set(plan.boards.map(b => b.id)).size, plan.boards.length);
  for (const b of plan.boards) {
    assert.ok(b.pieces.length > 0);
    assert.equal(b.kerfMm, b.pieces.length * result.scenario.kerfMm);
    assert.equal(b.remainingMm + b.kerfMm + b.pieces.reduce((n,p) => n+p.lengthMm,0), b.lengthMm);
    assert.ok(b.remainingMm >= 0);
    assert.ok(b.pieces.every(p => p.material === b.material));
    if (b.source === 'offcut') {
      assert.equal(rack.get(b.id)?.lengthMm, b.lengthMm);
      assert.equal(rack.get(b.id)?.material, b.material);
    } else {
      assert.equal(b.source,'stock');
      assert.equal(stock.get(b.material), b.lengthMm);
    }
    assigned.push(...b.pieces.map(p => p.id));
  }
  assigned.push(...plan.unplaced.map(p => p.id));
  assert.deepEqual(assigned.sort(), result.items.map(p => p.id).sort());
  assert.equal(plan.feasible, plan.unplaced.length === 0);
  assert.equal(plan.kerfMm, plan.boards.reduce((n,b) => n+b.kerfMm,0));
  assert.equal(plan.remainderMm, plan.boards.reduce((n,b) => n+b.remainingMm,0));
}

test('Campus repair counts two new boards and 4,800 mm avoided', () => {
  const p = planScenario();
  assert.deepEqual(p.savings, { newBoards: 2, newStockMm: 4800 });
  assert.equal(p.baseline.newBoards, 3);
  assert.equal(p.optimized.newBoards, 1);
  assert.equal(p.optimized.exact, true);
  assert.equal(p.baseline.exact, true);
  assert.equal(p.items.length, 7);
  assert.equal(p.optimized.offcutPieceMm, 4290);
  assert.equal(p.optimized.kerfMm, 21);
});

test('all stock-only and optimized fixture plans account for every requested piece', () => {
  for (const s of SCENARIOS) {
    const p = planScenario(s);
    assertWitness(p,p.baseline);
    assertWitness(p,p.optimized);
    assert.ok(p.baseline.boards.every(b => b.source === 'stock'));
  }
});

test('material groups never cross: mixed fixture saves only one pine stock board', () => {
  const p = planScenario(SCENARIOS[1]);
  assert.deepEqual(p.savings,{ newBoards: 1, newStockMm: 2400 });
  assert.equal(new Set(p.optimized.boards.map(b => b.material)).size, 2);
  assert.ok(p.optimized.boards.every(b => b.pieces.every(piece => piece.material === b.material)));
});

test('2 mm per piece fills one offcut exactly; 3 mm per piece does not', () => {
  const high = planScenario(SCENARIOS[2]);
  const low = planScenario({ ...SCENARIOS[2], kerfMm: 2 });
  assert.deepEqual([high.baseline.newBoards,high.optimized.newBoards], [2,1]);
  assert.deepEqual([low.baseline.newBoards,low.optimized.newBoards], [1,0]);
  assert.equal(low.optimized.boards[0].remainingMm,0);
  assert.equal(low.optimized.boards[0].kerfMm,4);
});

test('an incompatible longer board cannot cure exact infeasibility', () => {
  const p = planScenario(SCENARIOS[3], { maxNodes: 0 });
  assert.equal(p.optimized.feasible,false);
  assert.equal(p.optimized.exact,true);
  assert.equal(p.savings,null);
  assert.deepEqual(p.optimized.unplaced.map(i => i.requestId),['Oak rail']);
});

test('an offcut permits an exact plan even when no stock-only plan exists', () => {
  const p = planScenario(scenario([12], [20], 10, 1));
  assert.equal(p.baseline.feasible,false);
  assert.equal(p.baseline.exact,true);
  assert.equal(p.optimized.feasible,true);
  assert.equal(p.optimized.exact,true);
  assert.equal(p.optimized.newBoards,0);
  assert.equal(p.savings,null);
});

test('zero search budget reports a witness but not optimality', () => {
  const p = planScenario(DEFAULT_SCENARIO,{maxNodes:0});
  assert.equal(p.optimized.feasible,true);
  assert.equal(p.optimized.exact,false);
  assert.equal(p.optimized.visitedNodes,0);
  assert.equal(p.baseline.exact,false);
  assertWitness(p,p.optimized);
});

test('exhaustive search rescues a failed greedy assignment; cutoff is not a proof', () => {
  const s = scenario([6,5,3,2,2,2],[10,10],null);
  const bounded = planScenario(s,{maxNodes:0});
  const exact = planScenario(s);
  assert.equal(bounded.optimized.feasible,false);
  assert.equal(bounded.optimized.exact,false);
  assert.equal(exact.optimized.feasible,true);
  assert.equal(exact.optimized.exact,true);
  assert.equal(exact.optimized.offcutsUsed,2);
});

test('tertiary tie-break uses one offcut instead of opening both', () => {
  const p = planScenario(scenario([6,4],[10,4],null));
  assert.deepEqual(orderedScore(p.optimized),[0,-10,1]);
  assert.equal(p.optimized.exact,true);
});

test('zero requests are genuinely trivial, even at a zero budget', () => {
  const p = planScenario(scenario([],[],null),{maxNodes:0});
  assert.equal(p.optimized.feasible,true);
  assert.equal(p.optimized.exact,true);
  assert.deepEqual(p.savings,{newBoards:0,newStockMm:0});
});

test('keeps input separate and returns deterministic results', () => {
  const s = structuredClone(DEFAULT_SCENARIO);
  const saved = structuredClone(s);
  const a = planScenario(s);
  const b = planScenario(s);
  assert.deepEqual(s,saved);
  assert.deepEqual(a,b);
  assert.notEqual(a.scenario.requests,s.requests);
});

test('rejects ambiguous or out-of-range user input', () => {
  const s = scenario([8],[10],12,1);
  assert.throws(() => normalizeScenario({...s,kerfMm:-1}), /kerfMm/);
  assert.throws(() => normalizeScenario({...s,offcuts:[s.offcuts[0],s.offcuts[0]]}), /unique/);
  assert.throws(() => normalizeScenario({...s,stock:[s.stock[0],s.stock[0]]}), /unique/);
  assert.throws(() => normalizeScenario({...s,requests:[{...s.requests[0],quantity:37}]}), /quantity/);
  assert.throws(() => normalizeScenario({...s,requests:[{...s.requests[0],quantity:1.5}]}), /quantity/);
  assert.throws(() => planScenario(s,{maxNodes:-1}), /maxNodes/);
  assert.throws(() => normalizeScenario({...s,requests:[null]}), /object/);
});

// An independent enumerator tries every board including preallocated unlimited
// stock. It does not use engine sorting, bounds, or symmetry rules.
function brute(lengths, capacities, stockLength, kerf) {
  const bins = [...capacities.map(cap => ({ remaining: cap, original: cap, offcut: true })),
    ...Array.from({length: stockLength ? lengths.length : 0}, () =>
      ({remaining: stockLength, original: stockLength, offcut:false}))];
  let best = null;
  function visit(i, reused) {
    if (i === lengths.length) {
      const used = b => b.remaining < b.original;
      const score = [
        bins.filter(b => used(b) && !b.offcut).length,
        -reused || 0,
        bins.filter(b => used(b) && b.offcut).length,
      ];
      if (!best || tupleCompare(score,best) < 0) best = score;
      return;
    }
    const need = lengths[i] + kerf;
    for (const bin of bins) {
      if (bin.remaining < need) continue;
      bin.remaining -= need;
      visit(i+1,reused + (bin.offcut ? lengths[i] : 0));
      bin.remaining += need;
    }
  }
  visit(0,0);
  return best;
}

test('exhaustive results agree with independent brute force on 120 seeded small instances', () => {
  let seed = 973;
  const rand = n => ((seed = (48271 * seed) % 2147483647) % n);
  for (let run = 0; run < 120; run++) {
    const lengths = Array.from({length: 1+rand(5)}, () => 1+rand(10));
    const caps = Array.from({length: rand(4)}, () => 4+rand(11));
    const stock = rand(5) ? 4+rand(13) : null;
    const kerf = rand(3);
    const result = planScenario(scenario(lengths,caps,stock,kerf));
    for (const [actual,available] of [[result.baseline,[]],[result.optimized,caps]]) {
      const expected = brute(lengths,available,stock,kerf);
      assert.equal(actual.exact,true,`run ${run}`);
      assert.equal(actual.feasible,Boolean(expected),`run ${run}`);
      if (expected) assert.deepEqual(orderedScore(actual),expected,`run ${run}`);
      assertWitness(result,actual);
    }
  }
});
