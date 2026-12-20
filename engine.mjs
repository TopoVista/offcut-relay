/**
 * Offcut Relay — dependency-free planning engine.
 * Original AI-authored prototype. Dimension-only planning, not shop operation.
 */

export const DEFAULT_MAX_NODES = 50_000;
const MAX_PIECES = 36;
const MAX_OFFCUTS = 32;
const MAX_MATERIALS = 8;
const MAX_LENGTH_MM = 1_000_000;
const MAX_KERF_MM = 1000;
const orderText = (a, b) => a < b ? -1 : a > b ? 1 : 0;

const campus = {
  id: 'campus-repair',
  title: 'Campus repair day',
  description: 'The makerspace needs rails, braces, and shelf supports. Five compatible offcuts are available on the rack.',
  kerfMm: 3,
  stock: [{ material: 'Pine 38 × 19', lengthMm: 2400 }],
  offcuts: [
    { id: 'P-12', material: 'Pine 38 × 19', lengthMm: 1220 },
    { id: 'P-10', material: 'Pine 38 × 19', lengthMm: 1060 },
    { id: 'P-09', material: 'Pine 38 × 19', lengthMm: 920 },
    { id: 'P-08', material: 'Pine 38 × 19', lengthMm: 850 },
    { id: 'P-04', material: 'Pine 38 × 19', lengthMm: 410 },
  ],
  requests: [
    { id: 'Long rail', material: 'Pine 38 × 19', lengthMm: 1180, quantity: 1 },
    { id: 'Short rail', material: 'Pine 38 × 19', lengthMm: 1040, quantity: 1 },
    { id: 'Crossbar', material: 'Pine 38 × 19', lengthMm: 890, quantity: 1 },
    { id: 'Brace', material: 'Pine 38 × 19', lengthMm: 790, quantity: 2 },
    { id: 'Support', material: 'Pine 38 × 19', lengthMm: 390, quantity: 2 },
  ],
};

const mixed = {
  id: 'mixed-material',
  title: 'Mixed-material refresh',
  description: 'Pine support rails and birch display pieces must be packed separately, even if a different material appears to fit.',
  kerfMm: 3,
  stock: [{ material: 'Pine 38 × 19', lengthMm: 2400 }, { material: 'Birch 40 × 18', lengthMm: 1800 }],
  offcuts: [
    { id: 'P-17', material: 'Pine 38 × 19', lengthMm: 1180 },
    { id: 'P-18', material: 'Pine 38 × 19', lengthMm: 790 },
    { id: 'B-07', material: 'Birch 40 × 18', lengthMm: 710 },
    { id: 'B-11', material: 'Birch 40 × 18', lengthMm: 460 },
  ],
  requests: [
    { id: 'Pine rail', material: 'Pine 38 × 19', lengthMm: 1160, quantity: 1 },
    { id: 'Pine support', material: 'Pine 38 × 19', lengthMm: 750, quantity: 2 },
    { id: 'Birch edge', material: 'Birch 40 × 18', lengthMm: 700, quantity: 1 },
    { id: 'Birch trim', material: 'Birch 40 × 18', lengthMm: 450, quantity: 2 },
  ],
};

const boundary = {
  id: 'kerf-boundary',
  title: 'The 3 mm decision',
  description: 'Two 498 mm pieces may look as if they fit on a 1,000 mm offcut. At 3 mm per piece they need 1,002 mm.',
  kerfMm: 3,
  stock: [{ material: 'Pine 38 × 19', lengthMm: 1000 }],
  offcuts: [{ id: 'P-10', material: 'Pine 38 × 19', lengthMm: 1000 }],
  requests: [{ id: 'Shelf slat', material: 'Pine 38 × 19', lengthMm: 498, quantity: 2 }],
};

const blocked = {
  id: 'material-shortage',
  title: 'No compatible fit',
  description: 'A 1,600 mm oak request cannot use a long pine offcut. The compatible oak stock and oak offcut are both shorter.',
  kerfMm: 3,
  stock: [{ material: 'Oak 45 × 20', lengthMm: 1400 }, { material: 'Pine 38 × 19', lengthMm: 2400 }],
  offcuts: [
    { id: 'O-08', material: 'Oak 45 × 20', lengthMm: 820 },
    { id: 'P-19', material: 'Pine 38 × 19', lengthMm: 1920 },
  ],
  requests: [
    { id: 'Oak rail', material: 'Oak 45 × 20', lengthMm: 1600, quantity: 1 },
    { id: 'Oak trim', material: 'Oak 45 × 20', lengthMm: 680, quantity: 1 },
  ],
};

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const SCENARIOS = deepFreeze([campus, mixed, boundary, blocked]);
export const DEFAULT_SCENARIO = SCENARIOS[0];

function whole(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}
function nonempty(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(`${name} must be a nonempty string.`);
  }
  if (value.length > 100) throw new RangeError(`${name} is longer than 100 characters.`);
  return value.trim();
}
function list(value, name, max) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array.`);
  if (value.length > max) throw new RangeError(`${name} can contain at most ${max} entries.`);
  return value;
}
function unique(values, name) {
  if (new Set(values).size !== values.length) throw new RangeError(`${name} must be unique.`);
}
function entry(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object.`);
  }
  return value;
}

export function normalizeScenario(input) {
  entry(input, 'scenario');
  const kerfMm = whole(input.kerfMm, 'kerfMm', 0, MAX_KERF_MM);
  const stock = Array.from(list(input.stock, 'stock', MAX_MATERIALS), (row, i) => {
    const n = `stock[${i}]`;
    entry(row, n);
    return {
      material: nonempty(row.material, `${n}.material`),
      lengthMm: whole(row.lengthMm, `${n}.lengthMm`, 1, MAX_LENGTH_MM),
    };
  });
  unique(stock.map(b => b.material), 'stock materials');
  const offcuts = Array.from(list(input.offcuts, 'offcuts', MAX_OFFCUTS), (row, i) => {
    const n = `offcuts[${i}]`;
    entry(row, n);
    return {
      id: nonempty(row.id, `${n}.id`),
      material: nonempty(row.material, `${n}.material`),
      lengthMm: whole(row.lengthMm, `${n}.lengthMm`, 1, MAX_LENGTH_MM),
    };
  });
  unique(offcuts.map(b => b.id), 'offcut IDs');
  const requests = Array.from(list(input.requests, 'requests', MAX_PIECES), (row, i) => {
    const n = `requests[${i}]`;
    entry(row, n);
    return {
      id: nonempty(row.id, `${n}.id`),
      material: nonempty(row.material, `${n}.material`),
      lengthMm: whole(row.lengthMm, `${n}.lengthMm`, 1, MAX_LENGTH_MM),
      quantity: whole(row.quantity, `${n}.quantity`, 1, MAX_PIECES),
    };
  });
  unique(requests.map(r => r.id), 'request IDs');
  if (requests.reduce((n, r) => n + r.quantity, 0) > MAX_PIECES) {
    throw new RangeError(`Expanded requests can contain at most ${MAX_PIECES} pieces.`);
  }
  const materials = new Set([...stock, ...offcuts, ...requests].map(row => row.material));
  if (materials.size > MAX_MATERIALS) {
    throw new RangeError(`At most ${MAX_MATERIALS} different materials are supported.`);
  }
  return {
    id: input.id === undefined ? 'custom' : nonempty(input.id, 'scenario.id'),
    title: input.title === undefined ? 'Custom scenario' : nonempty(input.title, 'scenario.title'),
    description: typeof input.description === 'string' ? input.description.slice(0, 1500) : '',
    kerfMm, stock, offcuts, requests,
  };
}

function expandRequests(requests) {
  return requests.flatMap(({ id, material, lengthMm, quantity }) =>
    Array.from({ length: quantity }, (_, i) => ({
      id: `${id}#${i + 1}`,
      requestId: id,
      material,
      lengthMm,
    })));
}

function makeBoard(row, source) {
  return { ...row, source, remainingMm: row.lengthMm, pieces: [] };
}

function copyUsedBoards(boards, kerf) {
  return boards.filter(b => b.pieces.length > 0).map(b => ({
    ...b,
    pieces: [...b.pieces],
    kerfMm: kerf * b.pieces.length,
  }));
}

function put(board, item, kerf) {
  board.remainingMm -= item.lengthMm + kerf;
  board.pieces.push(item);
}
function undo(board, item, kerf) {
  board.pieces.pop();
  board.remainingMm += item.lengthMm + kerf;
}

function stockIds(material, reserved, count) {
  const ids = [];
  for (let serial = 1; ids.length < count; serial++) {
    const id = `Stock · ${material} · ${serial}`;
    if (!reserved.has(id)) ids.push(id);
  }
  return ids;
}

function score(boards) {
  let stock = 0;
  let reused = 0;
  let offcuts = 0;
  for (const b of boards) {
    if (!b.pieces.length) continue;
    if (b.source === 'stock') stock++;
    else {
      offcuts++;
      for (const p of b.pieces) reused += p.lengthMm;
    }
  }
  return [stock, -reused, offcuts];
}
function better(a, b) {
  if (!b) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

function solveMaterial(items, available, stock, idList, kerf, search) {
  const offcuts = [...available].sort((a, b) => a.lengthMm - b.lengthMm || orderText(a.id, b.id));
  const makeOffcuts = () => offcuts.map(row => makeBoard(row, 'offcut'));
  const makeStock = index => makeBoard({ material: stock.material, lengthMm: stock.lengthMm, id: idList[index] }, 'stock');
  const inStock = item => stock && stock.lengthMm >= item.lengthMm + kerf;
  const remainingDemand = Array(items.length + 1).fill(0);
  for (let i = items.length - 1; i >= 0; --i) {
    remainingDemand[i] = remainingDemand[i + 1] + items[i].lengthMm + kerf;
  }

  // Safe anytime incumbent: this can fail only when stock is missing or too short.
  const greedy = makeOffcuts();
  const greedyUnplaced = [];
  let stockCount = 0;
  for (const item of items) {
    const need = item.lengthMm + kerf;
    const fitting = greedy.filter(b => b.remainingMm >= need)
      .sort((a, b) => orderText(a.source, b.source) || a.remainingMm - b.remainingMm);
    if (fitting.length) put(fitting[0], item, kerf);
    else if (inStock(item)) {
      const next = makeStock(stockCount++);
      put(next, item, kerf);
      greedy.push(next);
    } else greedyUnplaced.push(item);
  }
  let bestBoards = greedyUnplaced.length ? null : copyUsedBoards(greedy, kerf);
  let bestScore = bestBoards ? score(bestBoards) : null;

  // Trivial instance proofs do not require nodes. With no compatible material
  // large enough for a piece, no complete assignment exists.
  const maxOffcut = offcuts.reduce((max, b) => Math.max(max, b.lengthMm), 0);
  if (items.some(item => item.lengthMm + kerf > Math.max(maxOffcut, stock?.lengthMm ?? 0))) {
    return { boards: copyUsedBoards(greedy, kerf), unplaced: greedyUnplaced, exact: true };
  }
  const boards = makeOffcuts();
  let interrupted = false;
  function visit(i, currentStock) {
    if (search.visited >= search.maxNodes) {
      interrupted = true;
      return;
    }
    search.visited++;
    if (i === items.length) {
      const candidate = score(boards);
      if (better(candidate, bestScore)) {
        bestScore = candidate;
        bestBoards = copyUsedBoards(boards, kerf);
      }
      return;
    }

    const free = boards.reduce((value, board) => value + board.remainingMm, 0);
    const shortage = Math.max(0, remainingDemand[i] - free);
    if (shortage > 0 && !stock) return;
    const additional = shortage === 0 ? 0 : Math.ceil(shortage / stock.lengthMm);
    if (bestScore && currentStock + additional > bestScore[0]) return;

    const item = items[i];
    const need = item.lengthMm + kerf;
    const equivalent = new Set();
    const binOrder = boards.filter(b => b.remainingMm >= need)
      .sort((a, b) => orderText(a.source, b.source) || a.remainingMm - b.remainingMm);
    for (const board of binOrder) {
      // Swapping future placement between equal source/capacity/usage bins
      // cannot change any of the three objective values or future fit.
      const key = `${board.source}:${board.remainingMm}:${Boolean(board.pieces.length)}`;
      if (equivalent.has(key)) continue;
      equivalent.add(key);
      put(board, item, kerf);
      visit(i + 1, currentStock);
      undo(board, item, kerf);
      if (interrupted) return;
    }
    if (inStock(item) && (!bestScore || currentStock < bestScore[0])) {
      const next = makeStock(currentStock);
      put(next, item, kerf);
      boards.push(next);
      visit(i + 1, currentStock + 1);
      boards.pop();
    }
  }
  visit(0, 0);

  return {
    boards: bestBoards ?? copyUsedBoards(greedy, kerf),
    unplaced: bestBoards ? [] : greedyUnplaced,
    exact: !interrupted,
  };
}

function computePlan(scenario, items, permitOffcuts, maxNodes) {
  const search = { maxNodes, visited: 0 };
  const materials = new Map();
  for (const item of items) {
    if (!materials.has(item.material)) materials.set(item.material, []);
    materials.get(item.material).push(item);
  }
  const stockByMaterial = new Map(scenario.stock.map(row => [row.material, row]));
  const reservedIds = new Set(scenario.offcuts.map(b => b.id));
  const groups = [...materials.keys()].sort(orderText);
  const boards = [];
  const unplaced = [];
  let exact = true;
  let provenInfeasible = false;
  for (const material of groups) {
    const group = [...materials.get(material)]
      .sort((a, b) => b.lengthMm - a.lengthMm || orderText(a.id, b.id));
    const available = permitOffcuts ? scenario.offcuts.filter(b => b.material === material) : [];
    const result = solveMaterial(
      group, available, stockByMaterial.get(material),
      stockIds(material, reservedIds, group.length), scenario.kerfMm, search,
    );
    boards.push(...result.boards);
    unplaced.push(...result.unplaced);
    exact &&= result.exact;
    provenInfeasible ||= result.exact && result.unplaced.length > 0;
  }
  const stock = boards.filter(b => b.source === 'stock');
  const offcuts = boards.filter(b => b.source === 'offcut');
  return {
    boards,
    newBoards: stock.length,
    newStockMm: stock.reduce((n, b) => n + b.lengthMm, 0),
    offcutsUsed: offcuts.length,
    offcutPieceMm: offcuts.reduce((n, b) => n + b.pieces.reduce((m, p) => m + p.lengthMm, 0), 0),
    kerfMm: boards.reduce((n, b) => n + b.kerfMm, 0),
    remainderMm: boards.reduce((n, b) => n + b.remainingMm, 0),
    exact: exact || provenInfeasible,
    visitedNodes: search.visited,
    feasible: unplaced.length === 0,
    unplaced,
  };
}

/**
 * Objective (in order): fewest new boards, most requested millimeters from
 * offcuts, fewest offcuts touched. Stock is an unlimited single length per
 * material. Each placed piece is charged its length plus one kerf allowance.
 * 'exact' means the soundly pruned search completed or infeasibility was proved.
 * When a bound stops the work, any returned complete plan is only a witness.
 */
export function planScenario(input = DEFAULT_SCENARIO, { maxNodes = DEFAULT_MAX_NODES } = {}) {
  whole(maxNodes, 'maxNodes', 0, 250_000);
  const scenario = normalizeScenario(input);
  const items = expandRequests(scenario.requests);
  const baseline = computePlan(scenario, items, false, maxNodes);
  const optimized = computePlan(scenario, items, true, maxNodes);
  // The stock-only assignment is also a valid mixed-source assignment. Reuse
  // it as an incumbent when bounded search did not reach an equally good plan.
  const baselineScore = score(baseline.boards);
  if (baseline.feasible && (!optimized.feasible || better(baselineScore, score(optimized.boards)))) {
    Object.assign(optimized, baseline, {
      boards: baseline.boards.map(board => ({ ...board, pieces: [...board.pieces] })),
      exact: optimized.exact,
      visitedNodes: optimized.visitedNodes,
    });
  }
  const savings = baseline.feasible && optimized.feasible ? {
    newBoards: baseline.newBoards - optimized.newBoards,
    newStockMm: baseline.newStockMm - optimized.newStockMm,
  } : null;
  return { scenario, baseline, optimized, savings, items };
}
