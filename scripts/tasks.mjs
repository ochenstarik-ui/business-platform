#!/usr/bin/env node
/**
 * Раздача задач плана разработки нескольким агентам одновременно.
 *
 * План (`docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md`) остаётся единственным
 * источником состава задач и зависимостей — скрипт его читает, а не дублирует.
 * Занятость живёт в `agents/assignments.yaml`, состав агентов и правила
 * несовместимости — в `agents/roster.yaml`.
 *
 * Команды:
 *   node scripts/tasks.mjs list                 доступные к взятию задачи
 *   node scripts/tasks.mjs board                текущее состояние доски
 *   node scripts/tasks.mjs dispatch [--agents a,b]   предложить параллельный набор
 *   node scripts/tasks.mjs validate             проверить доску (используется в CI)
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLAN = join(ROOT, 'docs', 'pilot1', 'PILOT-1-DEVELOPMENT-PLAN.md');
const ROSTER = join(ROOT, 'agents', 'roster.yaml');
const BOARD = join(ROOT, 'agents', 'assignments.yaml');

const STATES = ['claimed', 'in_progress', 'in_review', 'done', 'blocked'];
const ACTIVE = ['claimed', 'in_progress', 'in_review'];

/* ---------- разбор плана ---------- */

/**
 * Строки задач имеют вид:
 *   | F-04 | Название | F-02 | 0.5 | критерий |
 * Этап Pilot использует три колонки и зависимостей не несёт.
 */
export function parsePlan(text) {
  const tasks = new Map();
  for (const line of text.split('\n')) {
    const m = /^\|\s*([A-Z]-\d{2})\s*\|(.+)$/.exec(line.trim());
    if (!m) continue;
    const id = m[1];
    const cells = m[2].split('|').map((c) => c.trim());
    const hasDeps = cells.length >= 4;
    const depsCell = hasDeps ? cells[1] : '';
    const deps = depsCell === '—' || !depsCell
      ? []
      : [...depsCell.matchAll(/[A-Z]-\d{2}/g)].map((d) => d[0]);
    tasks.set(id, {
      id,
      stage: id[0],
      title: cells[0],
      deps,
      estimate: hasDeps ? cells[2] : null,
      doneWhen: hasDeps ? cells[3] : cells[1],
    });
  }
  return tasks;
}

/* ---------- разбор конфигурации ----------
 * Намеренно не тянем YAML-библиотеку: файлы плоские и под нашим контролем,
 * а лишняя зависимость в репозитории спецификации не окупается.
 */

function parseRoster(text) {
  const agents = [];
  const groups = [];
  let section = null;
  let current = null;

  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (/^agents:/.test(line)) { section = 'agents'; current = null; continue; }
    if (/^exclusion_groups:/.test(line)) { section = 'groups'; current = null; continue; }
    if (/^limits:/.test(line)) { section = 'limits'; current = null; continue; }
    if (/^[a-z_]+:/.test(line) && !/^\s/.test(line)) { section = null; current = null; continue; }
    if (section === null) continue;

    const item = /^\s+-\s+(\w+):\s*(.*)$/.exec(line);
    if (item) {
      current = { [item[1]]: item[2].replace(/^["']|["']$/g, '') };
      (section === 'agents' ? agents : groups).push(current);
      continue;
    }
    const field = /^\s+(\w+):\s*(.*)$/.exec(line);
    if (field && current) {
      const [, key, value] = field;
      current[key] = /^\[.*\]$/.test(value)
        ? value.slice(1, -1).split(',').map((v) => v.trim()).filter(Boolean)
        : value.replace(/^["']|["']$/g, '');
    }
  }

  const limit = /max_active_tasks_per_agent:\s*(\d+)/.exec(text);
  return {
    agents,
    exclusionGroups: groups.map((g) => ({
      id: g.id,
      reason: g.reason,
      tasks: Array.isArray(g.tasks) ? g.tasks : [],
    })),
    maxActive: limit ? Number(limit[1]) : 1,
  };
}

function parseBoard(text) {
  const rows = [];
  let current = null;
  let inList = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').replace(/\s+$/, '');
    if (/^assignments:\s*\[\]/.test(line)) return [];
    if (/^assignments:/.test(line)) { inList = true; continue; }
    if (!inList || !line.trim()) continue;
    const item = /^\s+-\s+task:\s*(\S+)/.exec(line);
    if (item) { current = { task: item[1] }; rows.push(current); continue; }
    const field = /^\s+(\w+):\s*(.*)$/.exec(line);
    if (field && current) {
      const value = field[2].trim().replace(/^["']|["']$/g, '');
      current[field[1]] = value === 'null' || value === '' ? null : value;
    }
  }
  return rows;
}

/* ---------- модель ---------- */

function load() {
  const tasks = parsePlan(readFileSync(PLAN, 'utf8'));
  const roster = parseRoster(readFileSync(ROSTER, 'utf8'));
  const board = existsSync(BOARD) ? parseBoard(readFileSync(BOARD, 'utf8')) : [];
  return { tasks, roster, board };
}

const stateOf = (board, id) => board.find((r) => r.task === id)?.state ?? null;
const isDone = (board, id) => stateOf(board, id) === 'done';

/** Задача доступна, если она не взята, не сделана и все её зависимости приняты. */
function available({ tasks, board }) {
  const out = [];
  for (const task of tasks.values()) {
    if (stateOf(board, task.id)) continue;
    const blocking = task.deps.filter((d) => !isDone(board, d));
    if (blocking.length === 0) out.push(task);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Группы несовместимости, уже занятые активной работой. */
function busyGroups({ roster, board }) {
  const active = new Set(board.filter((r) => ACTIVE.includes(r.state)).map((r) => r.task));
  return roster.exclusionGroups.filter((g) => g.tasks.some((t) => active.has(t)));
}

/* ---------- команды ---------- */

function cmdList() {
  const model = load();
  const free = available(model);
  const busy = busyGroups(model);
  const busyTasks = new Set(busy.flatMap((g) => g.tasks));

  if (free.length === 0) {
    console.log('Доступных задач нет: всё либо взято, либо ждёт зависимостей.');
    return;
  }
  console.log(`Доступно к взятию: ${free.length}\n`);
  for (const t of free) {
    const clash = busyTasks.has(t.id)
      ? `  ⚠ конфликт: ${busy.filter((g) => g.tasks.includes(t.id)).map((g) => g.id).join(', ')}`
      : '';
    console.log(`  ${t.id}  ${t.title.slice(0, 64)}${clash}`);
  }
}

function cmdBoard() {
  const { tasks, board } = load();
  const byState = Object.fromEntries(STATES.map((s) => [s, []]));
  for (const row of board) (byState[row.state] ?? []).push(row);

  console.log(`Задач в плане: ${tasks.size}`);
  for (const state of STATES) {
    const rows = byState[state];
    if (!rows.length) continue;
    console.log(`\n${state} (${rows.length}):`);
    for (const r of rows) console.log(`  ${r.task}  ${r.agent ?? '—'}  ${r.branch ?? ''}`);
  }
  const untouched = tasks.size - board.length;
  console.log(`\nне начато: ${untouched}`);
}

/**
 * Предлагает набор задач, которые можно раздать прямо сейчас: зависимости
 * закрыты, лимит на агента соблюдён, и ни одна пара не попадает в общую
 * группу несовместимости.
 */
function cmdDispatch(args) {
  const model = load();
  const { roster, board } = model;
  const requested = args.agents
    ? args.agents.split(',').map((a) => a.trim())
    : roster.agents.filter((a) => a.role === 'implementer').map((a) => a.id);

  const implementers = requested.filter((id) => {
    const agent = roster.agents.find((a) => a.id === id);
    if (!agent) { console.error(`Неизвестный агент: ${id}`); return false; }
    if (agent.role !== 'implementer') {
      console.error(`${id}: роль ${agent.role} не берёт задачи плана`);
      return false;
    }
    return true;
  });
  if (!implementers.length) { console.error('Нет исполнителей для раздачи.'); process.exit(1); }

  const free = available(model);
  const taken = new Set(busyGroups(model).map((g) => g.id));
  const load_ = Object.fromEntries(
    implementers.map((id) => [id, board.filter((r) => r.agent === id && ACTIVE.includes(r.state)).length]),
  );

  const plan = [];
  for (const task of free) {
    const groups = roster.exclusionGroups.filter((g) => g.tasks.includes(task.id));
    if (groups.some((g) => taken.has(g.id))) continue;

    const agent = implementers
      .filter((id) => load_[id] < roster.maxActive)
      .sort((a, b) => load_[a] - load_[b])[0];
    if (!agent) continue;

    plan.push({ task, agent, groups: groups.map((g) => g.id) });
    load_[agent] += 1;
    for (const g of groups) taken.add(g.id);
  }

  if (!plan.length) {
    console.log('Раздавать нечего: лимиты исчерпаны или всё упирается в конфликты/зависимости.');
    return;
  }

  console.log('Можно вести параллельно прямо сейчас:\n');
  for (const { task, agent, groups } of plan) {
    const suffix = slug(task.title);
    const branch = `${roster.agents.find((a) => a.id === agent).branch_prefix}${task.id}${suffix ? `-${suffix}` : ''}`;
    console.log(`  ${agent.padEnd(12)} ${task.id}  ${task.title.slice(0, 52)}`);
    console.log(`  ${''.padEnd(12)} ветка: ${branch}`);
    if (groups.length) console.log(`  ${''.padEnd(12)} блокирует группу: ${groups.join(', ')}`);
    console.log('');
  }
  console.log('Запись в agents/assignments.yaml делается до начала работы.');
}

/**
 * Имя ветки должно оставаться ASCII: кириллица в ref-именах формально допустима,
 * но ломается в части CI-систем, скриптов и веб-интерфейсов. Если латиницы в
 * названии нет, ветка остаётся просто идентификатором задачи.
 */
const slug = (s) => {
  const words = s
    .toLowerCase()
    .replace(/`[^`]*`/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter((w) => w.length > 1);
  return words.slice(0, 3).join('-');
};

/** Проверки доски. Возвращает список проблем — используется и в CI. */
export function validateBoard({ tasks, roster, board }) {
  const problems = [];
  const seen = new Map();

  for (const row of board) {
    if (!tasks.has(row.task)) {
      problems.push(`${row.task}: задачи нет в плане разработки`);
    }
    if (!STATES.includes(row.state)) {
      problems.push(`${row.task}: недопустимое состояние «${row.state}»`);
    }
    const agent = roster.agents.find((a) => a.id === row.agent);
    if (!agent) {
      problems.push(`${row.task}: неизвестный агент «${row.agent}»`);
    } else {
      if (agent.role !== 'implementer') {
        problems.push(`${row.task}: агент ${row.agent} имеет роль ${agent.role} и не берёт задачи плана`);
      }
      if (row.branch && agent.branch_prefix && !row.branch.startsWith(agent.branch_prefix)) {
        problems.push(`${row.task}: ветка «${row.branch}» не начинается с ${agent.branch_prefix}`);
      }
    }
    if (row.state === 'blocked' && !row.note) {
      problems.push(`${row.task}: состояние blocked без указания причины`);
    }
    if (seen.has(row.task)) {
      problems.push(`${row.task}: задача занята дважды (${seen.get(row.task)} и ${row.agent})`);
    }
    seen.set(row.task, row.agent);
  }

  // Зависимости: нельзя вести задачу, чьи предпосылки не приняты.
  for (const row of board.filter((r) => ACTIVE.includes(r.state))) {
    const task = tasks.get(row.task);
    if (!task) continue;
    const open = task.deps.filter((d) => !isDone(board, d));
    if (open.length) {
      problems.push(`${row.task}: взята при незакрытых зависимостях ${open.join(', ')}`);
    }
  }

  // Несовместимость: две активные задачи из одной группы столкнутся на merge.
  for (const group of roster.exclusionGroups) {
    const active = board.filter((r) => ACTIVE.includes(r.state) && group.tasks.includes(r.task));
    const agents = new Set(active.map((r) => r.agent));
    if (active.length > 1 && agents.size > 1) {
      problems.push(
        `группа ${group.id}: одновременно ${active.map((r) => `${r.task}/${r.agent}`).join(', ')} — ${group.reason}`,
      );
    }
  }

  // Лимит на агента.
  const perAgent = {};
  for (const row of board.filter((r) => ACTIVE.includes(r.state))) {
    perAgent[row.agent] = (perAgent[row.agent] ?? 0) + 1;
  }
  for (const [agent, count] of Object.entries(perAgent)) {
    if (count > roster.maxActive) {
      problems.push(`${agent}: активных задач ${count} при лимите ${roster.maxActive}`);
    }
  }

  return problems;
}

/**
 * Целостность самого графа плана, независимо от доски: дублирующиеся ID,
 * ссылки на несуществующие задачи и циклы зависимостей. Доска (`validateBoard`)
 * этого не ловит, потому что читает план как готовую Map, где дубли уже слиты,
 * а битую ссылку молча трактует как «зависимость ещё не принята».
 */
export function validatePlanGraph(planText, tasks) {
  const problems = [];

  const counts = new Map();
  for (const line of planText.split('\n')) {
    const m = /^\|\s*([A-Z]-\d{2})\s*\|/.exec(line.trim());
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  for (const [id, n] of counts) {
    if (n > 1) problems.push(`план: задача ${id} определена ${n} раза`);
  }

  for (const task of tasks.values()) {
    for (const dep of task.deps) {
      if (!tasks.has(dep)) problems.push(`план: ${task.id} зависит от несуществующей задачи ${dep}`);
    }
  }

  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map();
  const cycles = new Set();
  const dfs = (id, stack) => {
    color.set(id, GRAY);
    stack.push(id);
    for (const dep of tasks.get(id)?.deps ?? []) {
      if (!tasks.has(dep)) continue;
      const c = color.get(dep) ?? WHITE;
      if (c === GRAY) cycles.add(stack.slice(stack.indexOf(dep)).concat(dep).join(' → '));
      else if (c === WHITE) dfs(dep, stack);
    }
    stack.pop();
    color.set(id, BLACK);
  };
  for (const id of tasks.keys()) if ((color.get(id) ?? WHITE) === WHITE) dfs(id, []);
  for (const cycle of cycles) problems.push(`план: цикл зависимостей ${cycle}`);

  return problems;
}

function cmdValidate() {
  const model = load();
  const problems = [
    ...validatePlanGraph(readFileSync(PLAN, 'utf8'), model.tasks),
    ...validateBoard(model),
  ];
  if (!problems.length) {
    console.log(`OK: доска согласована, задач в плане ${model.tasks.size}, записей ${model.board.length}.`);
    return;
  }
  console.error(`Проблем на доске: ${problems.length}\n`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

/* ---------- точка входа ---------- */

const [, , command = 'list', ...rest] = process.argv;
const args = Object.fromEntries(
  rest.filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? rest[rest.indexOf(a) + 1] ?? true];
  }),
);

const commands = { list: cmdList, board: cmdBoard, dispatch: () => cmdDispatch(args), validate: cmdValidate };
if (!commands[command]) {
  console.error(`Неизвестная команда: ${command}. Доступны: ${Object.keys(commands).join(', ')}`);
  process.exit(1);
}
commands[command]();
