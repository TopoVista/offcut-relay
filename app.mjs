import { planScenario, normalizeScenario, SCENARIOS, DEFAULT_SCENARIO } from './engine.mjs';

const $ = (id) => document.getElementById(id);
const selector = $('scenario');
const allowance = $('kerf');
const number = new Intl.NumberFormat('en');
const mm = (n) => `${number.format(n)} mm`;
const count = (n, noun) => `${number.format(n)} ${noun}${n === 1 ? '' : 's'}`;
const material = (name) => String(name).replace(/[-_]/g, ' ');
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const state = { plan: 'optimized', scenario: null, result: null, imported: null };
const CUSTOM_ID = 'offcut-relay-local-import';
let importVersion = 0;
const plans = { optimized: 'Reuse first', baseline: 'New stock only' };

function status(plan) {
  if (plan.feasible) return plan.exact ? 'Complete · verified best in model' : 'Complete · best found within search limit';
  return plan.exact ? 'No complete fit' : 'Full fit not found within search limit';
}

function summary(key, plan) {
  const card = node('article', undefined, `plan-summary ${key === 'optimized' ? 'recommended' : ''}`);
  card.append(node('h4', plans[key]));
  if (plan.feasible) {
    const metric = node('div', number.format(plan.newBoards), 'metric');
    metric.append(node('span', `new board${plan.newBoards === 1 ? '' : 's'} required`));
    card.append(metric, node('p', `${mm(plan.newStockMm)} new stock${key === 'optimized' ? ` · ${count(plan.offcutsUsed, 'offcut')} used` : ''}`));
  } else card.append(node('p', status(plan), 'blocked'));
  return card;
}

function renderComparison() {
  const { optimized, baseline, savings } = state.result;
  const row = $('comparison');
  row.replaceChildren(summary('optimized', optimized), summary('baseline', baseline));
  const exact = optimized.exact && baseline.exact;
  let words;
  if (!savings) words = 'No comparable savings: both plans need a complete fit before savings can be reported.';
  else if (savings.newStockMm > 0 || savings.newBoards > 0) {
    const changes = [];
    if (savings.newStockMm > 0) changes.push(`${mm(savings.newStockMm)} less new stock`);
    if (savings.newStockMm < 0) changes.push(`${mm(-savings.newStockMm)} more new stock`);
    if (savings.newBoards > 0) changes.push(`${count(savings.newBoards, 'fewer new board')}`);
    words = `${changes.join(' · ')}${exact ? '' : ' in the best plans found'}.`;
  } else if (savings.newStockMm < 0 || savings.newBoards < 0) words = 'The current reuse plan does not reduce new stock in this comparison.';
  else words = 'Same new stock in both plans.';
  row.append(node('p', words, `difference${!savings ? ' caution' : ''}`));
}

function segment(length, total, kind) {
  const el = node('span', undefined, `segment ${kind}`);
  el.style.flexBasis = `${100 * length / total}%`;
  return el;
}

function renderBoard(board) {
  const article = node('article', undefined, 'board');
  const labels = node('div');
  const heading = node('div', undefined, 'board-title');
  const reused = board.source === 'offcut';
  heading.append(node('h4', board.id), node('span', reused ? 'Offcut' : 'New stock', `tag${reused ? '' : ' new'}`));
  labels.append(heading, node('p', `${material(board.material)} · ${mm(board.lengthMm)}`, 'board-meta'));

  const content = node('div', undefined, 'board-content');
  const track = node('div', undefined, 'track');
  track.setAttribute('aria-hidden', 'true');
  const list = node('ul', undefined, 'pieces');
  list.setAttribute('aria-label', 'Placed pieces');
  for (const piece of board.pieces) {
    track.append(segment(piece.lengthMm, board.lengthMm, reused ? 'reuse' : 'stock'));
    list.append(node('li', `${piece.id}: ${mm(piece.lengthMm)}`));
  }
  if (board.kerfMm) track.append(segment(board.kerfMm, board.lengthMm, 'allowance'));
  if (board.remainingMm) track.append(segment(board.remainingMm, board.lengthMm, 'remainder'));
  content.append(track, list, node('p', `${mm(board.kerfMm)} allowance · ${mm(board.remainingMm)} remaining`, 'tally'));
  article.append(labels, content);
  return article;
}

function renderPlan() {
  const plan = state.result[state.plan];
  const intro = $('plan-intro');
  const conflicts = $('conflicts');
  const boards = $('boards');
  const fallback = state.plan === 'optimized' && plan.newBoards > 0;
  intro.textContent = `${status(plan)} · ${count(plan.boards.length, 'board')}${fallback ? ` · ${count(plan.newBoards, 'fallback board')} from new stock` : ''}`;
  conflicts.replaceChildren();
  if (plan.unplaced.length || !plan.feasible) {
    const box = node('div', undefined, 'notice');
    box.append(node('h4', plan.unplaced.length ? `${count(plan.unplaced.length, 'piece')} not placed` : 'No complete placement'));
    box.append(node('p', plan.exact ? 'Available lengths and matching materials do not cover the full job at this allowance.' : 'The search limit was reached; a complete fit may still exist.'));
    const list = node('ul');
    for (const piece of plan.unplaced) list.append(node('li', `${piece.id} · ${material(piece.material)} · ${mm(piece.lengthMm)}`));
    if (list.children.length) box.append(list);
    conflicts.append(box);
  }
  const placements = plan.boards.map(renderBoard);
  boards.replaceChildren(...(placements.length ? placements : [node('p', 'No material boards are allocated in this plan.', 'empty-note')]));
}

function renderInputs(scenario) {
  const grid = node('div', undefined, 'input-grid');
  const groups = [
    ['Offcut inventory', scenario.offcuts.map((x) => `${x.id} · ${material(x.material)} · ${mm(x.lengthMm)}`)],
    ['New stock sizes', scenario.stock.map((x) => `${material(x.material)} · ${mm(x.lengthMm)}`)],
    ['Job requests', scenario.requests.map((x) => `${x.id} · ${x.quantity} × ${mm(x.lengthMm)} · ${material(x.material)}`)],
  ];
  for (const [label, rows] of groups) {
    const group = node('section');
    const ul = node('ul');
    for (const row of rows.length ? rows : ['None in this scenario.']) ul.append(node('li', row));
    group.append(node('h4', label), ul);
    grid.append(group);
  }
  $('input-content').replaceChildren(grid);
}

function update() {
  const value = allowance.valueAsNumber;
  const error = $('field-error');
  if (!Number.isInteger(value) || value < 0 || value > 50) {
    error.textContent = 'Enter a whole number from 0 to 50 mm.';
    error.hidden = false;
    allowance.setAttribute('aria-invalid', 'true');
    allowance.focus();
    return;
  }
  error.hidden = true;
  allowance.removeAttribute('aria-invalid');
  try {
    state.result = planScenario({ ...state.scenario, kerfMm: value });
    renderComparison();
    renderPlan();
    renderInputs(state.scenario);
    $('failure').hidden = true;
    $('live-status').textContent = `${state.scenario.title}, ${mm(value)} allowance. Reuse first: ${status(state.result.optimized)}.`;
  } catch (error) {
    console.error(error);
    $('failure').className = 'notice';
    $('failure').textContent = 'The planner could not calculate this scenario. Pick a different sample and try again.';
    $('failure').hidden = false;
    ['comparison', 'conflicts', 'boards', 'plan-intro', 'input-content'].forEach((id) => $(id).replaceChildren());
    state.result = null;
  }
}

function selectScenario(id) {
  state.scenario = (id === CUSTOM_ID ? state.imported : SCENARIOS.find((scenario) => scenario.id === id)) ?? DEFAULT_SCENARIO;
  selector.value = state.scenario.id;
  $('data-state').textContent = id === CUSTOM_ID ? 'Local JSON' : 'Sample data';
  allowance.value = state.scenario.kerfMm;
  $('scenario-description').textContent = state.scenario.description;
  update();
}

for (const scenario of SCENARIOS) {
  const option = node('option', scenario.title);
  option.value = scenario.id;
  selector.append(option);
}
selector.addEventListener('change', () => selectScenario(selector.value));
$('controls').addEventListener('submit', (event) => { event.preventDefault(); update(); });
document.querySelectorAll('input[name="plan"]').forEach((input) => input.addEventListener('change', () => {
  state.plan = input.value;
  if (state.result) {
    renderPlan();
    $('live-status').textContent = `${plans[state.plan]} selected. ${status(state.result[state.plan])}.`;
  }
}));
const inventory = $('inputs');
const openLinkedInventory = () => {
  if (location.hash === '#inputs') inventory.open = true;
};
openLinkedInventory();
window.addEventListener('hashchange', openLinkedInventory);
document.querySelector('a[href="#inputs"]').addEventListener('click', () => {
  inventory.open = true;
  inventory.querySelector('summary').focus({preventScroll: true});
});
function reportImport(text, error = false) {
  const message = $('import-message');
  message.textContent = text;
  message.classList.toggle('field-error', error);
  if (error) $('scenario-file').setAttribute('aria-invalid', 'true');
  else $('scenario-file').removeAttribute('aria-invalid');
}

$('scenario-file').addEventListener('change', async (event) => {
  const input = event.target;
  const version = ++importVersion;
  const file = input.files[0];
  if (!file) return;
  try {
    if (file.size > 64 * 1024) throw new Error('Choose a JSON file no larger than 64 KiB.');
    let parsed;
    try { parsed = JSON.parse(await file.text()); }
    catch { throw new Error('This file is not valid JSON. Download a sample for the format.'); }
    if (version !== importVersion) return;
    const normalized = normalizeScenario(parsed);
    if (normalized.kerfMm > 50) throw new Error('The planner accepts a kerf allowance from 0 to 50 mm.');
    state.imported = { ...normalized, id: CUSTOM_ID };
    let option = Array.from(selector.options).find((item) => item.value === CUSTOM_ID);
    if (!option) {
      option = node('option');
      option.value = CUSTOM_ID;
      selector.append(option);
    }
    option.textContent = `Imported: ${state.imported.title}`;
    selectScenario(CUSTOM_ID);
    reportImport(`Loaded “${state.imported.title}”. Its plan is shown above.`);
  } catch (error) {
    if (version === importVersion) reportImport(error.message, true);
  } finally {
    if (version === importVersion) input.value = '';
  }
});

$('download-scenario').addEventListener('click', () => {
  const scenario = state.result?.scenario ?? state.scenario;
  const { id, title, description, kerfMm, stock, offcuts, requests } = scenario;
  const blob = new Blob([JSON.stringify({ id, title, description, kerfMm, stock, offcuts, requests }, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = 'offcut-relay-scenario.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  reportImport('Scenario JSON download started.');
});

selectScenario(DEFAULT_SCENARIO.id);

if (document.documentElement.hasAttribute('data-web-build')) {
  $('reference').hidden = false;
  const check = $('check-reference'), message = $('reference-status');
  check.addEventListener('click', async () => {
    check.disabled = true;
    message.textContent = 'Checking the hosted demo. A cold start may take a moment.';
    try {
      const response = await fetch('/reference-api/api/demo/campus-repair', { signal: AbortSignal.timeout(75000), credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('The reference service returned an error.');
      const remote = await response.json();
      const reference = planScenario(DEFAULT_SCENARIO);
      if (remote.schemaVersion !== 1 || remote.scenario?.id !== reference.scenario.id ||
          remote.baseline?.newBoards !== reference.baseline.newBoards ||
          remote.optimized?.newBoards !== reference.optimized.newBoards ||
          remote.savings?.newStockMm !== reference.savings.newStockMm) {
        message.textContent = 'The hosted reference does not match this browser build.';
      } else {
        message.textContent = `Hosted and local reference match: ${remote.baseline.newBoards} → ${remote.optimized.newBoards} new boards; ${mm(remote.savings.newStockMm)} less new stock in the synthetic example.`;
      }
    } catch {
      message.textContent = 'Hosted reference unavailable right now. Local planning still works; you can retry the check.';
    } finally {
      check.disabled = false;
    }
  });
}
