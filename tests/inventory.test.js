'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replaceAll('\r\n', '\n');
const pages = ['scanner.html', 'scanner-v2.html'];
const key = 'inv-scanner-v1';
const noop = () => {};
function element() {
  return {
    value: '', style: {}, classList: { add: noop, remove: noop, toggle: noop },
    setAttribute: noop, removeAttribute: noop, addEventListener: noop, querySelector: element,
    showModal() { this.open = true; }
  };
}

function scanner(page, db = new Map(), locks) {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const listeners = {};
  const storage = {
    getItem: k => db.get(k) ?? null,
    setItem(k, v) {
      if (this.full) throw new Error('QuotaExceededError');
      db.set(k, v);
    }
  };
  const ctx = vm.createContext({
    document: { getElementById: get, querySelectorAll: () => [], addEventListener: noop },
    navigator: { locks }, localStorage: storage, window: { addEventListener(k, fn) { listeners[k] = fn; } },
    setTimeout: noop, clearTimeout: noop, clearInterval: noop, cancelAnimationFrame: noop, confirm: () => true
  });
  const run = code => vm.runInContext(code, ctx);
  const html = source(page);
  run(html.slice(html.indexOf('const APP_VERSION ='), html.lastIndexOf('</script>')));
  return { get, run, storage, listeners, db, start() { get('inBoxId').value = 'Box'; get('btnStartBox').onclick(); } };
}

function manager() {
  const html = source('inventory-manager.html');
  const section = (start, end) => {
    const i = html.indexOf(start), j = html.indexOf(end, i);
    assert.ok(i >= 0 && j > i, start);
    return html.slice(i, j);
  };
  const month = { counts: {} };
  const state = { current: '2026-12', registry: {}, months: { '2026-12': month } };
  const controls = { impCounts: element(), impMonthSel: {value: state.current} };
  const ctx = vm.createContext({
    state, ensureMonth: () => month, $: id => controls[id] || element(), confirm: () => true, save: noop, renderAll: noop,
    ccDirHandle: {}, dfEnsureRead: noop, impPopulateMonths: noop, impLoadSummaryRender: noop,
    toast(msg, error) { if (error) throw new Error(msg); }
  });
  vm.runInContext([
    section('const shHash =', '\n'),
    section('function syncCountMode()', 'function impPopulateMonths()'),
    section('function norm(v)', '\n'),
    section('function parseCSV(', 'function hookDropzone('),
    section('const scanSource =', '(function()'),
    section('async function impAutoload(', 'function impLoadSnow('),
    section('function importPhone(', '/* ================= reconciliation'),
    'async function readAnyP(file){ return rowsToObjects(parseCSV(file.csv)); }'
  ].join('\n'), ctx);
  return { state, month, ctx, controls };
}

function csv(app, day, values, extra = {}) {
  const at = '2026-12-' + day + 'T12:00:00Z';
  const box = { id: 'BOX', location: 'L' + day, closedAt: at, scans: values.map(value => ({ at, value, type: 'serial' })), ...extra };
  return { csv: app.run('csvForBoxes([' + JSON.stringify(box) + '])') };
}

for (const page of pages) {
  test(page + ' keeps the latest complete count in either order, manual and auto-load', async () => {
    const app = scanner(page);
    const old = csv(app, 10, ['A', 'B'], { disposal: true, special: true });
    const latest = csv(app, 11, ['B', 'C']);
    for (const files of [[old, latest], [latest, old]]) {
      for (const auto of [false, true]) {
        const { ctx, state, month, controls } = manager();
        if (auto) {
          controls.impCounts.value = 'latest';
          controls.impCounts.onchange();
          assert.equal(month.latestCountOnly, true);
        }
        ctx.impReadDir = async folder => ({
          files: folder === 'PhysicalCount' ? await Promise.all(files.map(async f => ({ objs: await ctx.readAnyP(f) }))) : []
        });
        const result = auto ? await ctx.impAutoload(state.current) : await ctx.importPhoneFiles(files);
        assert.equal(result.phone.boxesSkippedOlder, 1);
        assert.deepEqual(Array.from(month.counts.BOX.serials, s => s.value).sort(), ['B', 'C']);
        assert.equal(state.registry.BOX.location, 'L11');
        assert.ok(!state.registry.BOX.disposal && !state.registry.BOX.snExemptProposed);
        await ctx.importPhoneFiles([old]);
        assert.equal(state.registry.BOX.location, 'L11');
        assert.equal(state.registry.BOX.closedAt, '2026-12-11T12:00:00Z');
        assert.ok(!state.registry.BOX.disposal && !state.registry.BOX.snExemptProposed);
      }
    }
  });

  test(page + ' preserves an unfinished label after a failed write and saves it once on retry', () => {
    const app = scanner(page);
    app.get('inDisposal').checked = true;
    app.start();
    app.run("rec = {serial:'S123',asset:'AT123',part:'P',warranty:'W'}");
    app.storage.full = true;
    assert.equal(app.run('commitRec()'), false);
    assert.equal(app.run('state.active.scans.length'), 0);
    assert.equal(app.run('rec.serial'), 'S123');
    assert.equal(app.run('recentCodes.size'), 0);
    app.storage.full = false;
    assert.equal(app.run('commitRec()'), true);
    assert.equal(JSON.parse(app.db.get(key)).active.scans.length, 1);
    app.storage.full = true;
    app.get('btnCloseBox').onclick();
    assert.equal(app.run('state.active.scans.length'), 1);
    assert.equal(app.run('state.boxes.length'), 0);
  });
}

test('legacy CSVs without close times stay separate and a later move wins', async () => {
  const app = scanner(pages[0]);
  const { ctx, month } = manager();
  await ctx.importPhoneFiles([csv(app, 11, ['B', 'C'], {closedAt:''}), csv(app, 10, ['A', 'B'], {closedAt:''}), csv(app, 12, ['C'], {id:'NEXT'})]);
  assert.deepEqual(Array.from(month.counts.BOX.serials, s => s.value), ['B']);
  assert.deepEqual(Array.from(month.counts.NEXT.serials, s => s.value), ['C']);
});

test('a full store never confirms or pauses a failed serial scan', () => {
  const app = scanner(pages[0]);
  app.start();
  app.storage.full = true;
  app.run("let beeps = 0; beep = () => beeps++; captureAsset('A123','serial','HP')");
  assert.equal(app.run('beeps'), 0);
  assert.equal(app.run('paused'), false);
  assert.equal(app.run('state.active.scans.length'), 0);
  app.storage.full = false;
  app.run("captureAsset('A123','serial','HP')");
  assert.equal(app.run('beeps'), 1);
  assert.equal(JSON.parse(app.db.get(key)).active.scans.length, 1);
});

test('a stale tab cannot overwrite a saved count even without Web Locks', () => {
  const a = scanner(pages[0]);
  const b = scanner(pages[1], a.db);
  a.start();
  a.run("captureAsset('A123','serial','HP')");
  b.start();
  assert.ok(b.get('storageWarning').open);
  assert.equal(JSON.parse(a.db.get(key)).active.scans[0].value, 'A123');
});

test('both scanners request the same exclusive lock and release on pagehide', async () => {
  let held = false;
  const locks = { async request(name, options, fn) {
    assert.equal(name, key);
    assert.equal(options.ifAvailable, true);
    if (held) return fn(null);
    held = true;
    await fn({});
    held = false;
  } };
  const a = scanner(pages[0], new Map(), locks);
  const b = scanner(pages[1], a.db, locks);
  assert.ok(a.run('writable'));
  assert.ok(!b.run('writable') && b.get('storageWarning').open);
  a.listeners.pagehide();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!held);
  a.listeners.pageshow({ persisted:true });
  assert.ok(a.run('writable'));
});

test('an older month can be populated without changing the current box registry', async () => {
  const app = scanner(pages[0]);
  const { ctx, state, month } = manager();
  state.registry.BOX = { closedAt: '2026-12-18T12:00:00Z', location: 'NEW' };
  await ctx.importPhoneFiles([csv(app, 10, ['A'], {disposal: true})]);
  assert.equal(month.counts.BOX.serials[0].value, 'A');
  assert.equal(state.registry.BOX.location, 'NEW');
  assert.ok(!state.registry.BOX.disposal);
});

test('different files with an identical close time never get combined', async () => {
  const app = scanner(pages[0]);
  const {ctx, month} = manager();
  await ctx.importPhoneFiles([csv(app, 10, ['A']), csv(app, 10, ['B'])]);
  assert.equal(month.counts.BOX.serials.length, 1);
});

test('invalid saved data is never replaced with an empty box', () => {
  const app = scanner(pages[1], new Map([[key, 'invalid']]));
  app.start();
  assert.ok(app.get('storageWarning').open);
  assert.equal(app.db.get(key), 'invalid');
});

test('folder refresh combines continuations by default, preserves manual removals and supports a recount', async () => {
  const { ctx, state, month, controls } = manager();
  const app = scanner(pages[0]);
  const first = csv(app, 10, ['A', 'B']);
  const next = csv(app, 11, ['B', 'C']);
  const files = [first];
  ctx.impReadDir = async folder => ({
    files: folder === 'PhysicalCount' ? await Promise.all(files.map(async f => ({ objs: await ctx.readAnyP(f) }))) : []
  });
  const ids = () => Array.from(month.counts.BOX.serials, s => s.value).sort();
  const refresh = () => ctx.impAutoload(state.current);
  await refresh();
  files.unshift(next);
  await refresh();
  assert.deepEqual(ids(), ['A', 'B', 'C']);
  assert.equal(month.counts.BOX.countedAt, '2026-12-11T12:00:00Z');
  assert.equal(state.registry.BOX.location, 'L11');
  month.counts.BOX.serials = month.counts.BOX.serials.filter(s => s.value !== 'A');
  files.reverse();
  await refresh();
  assert.deepEqual(ids(), ['B', 'C']);
  files.push(csv(app, 9, ['D']));
  await refresh();
  assert.deepEqual(ids(), ['A', 'B', 'C', 'D']);
  assert.equal(state.registry.BOX.location, 'L11');
  controls.impCounts.value = 'latest';
  ctx.confirm = () => false;
  controls.impCounts.onchange();
  assert.equal(controls.impCounts.value, 'combine');
  ctx.confirm = () => true;
  controls.impCounts.value = 'latest';
  controls.impCounts.onchange();
  await refresh();
  assert.deepEqual(ids(), ['B', 'C']);
  controls.impCounts.value = 'combine';
  controls.impCounts.onchange();
  await refresh();
  assert.deepEqual(ids(), ['A', 'B', 'C', 'D']);
});

test('a scanner file moved to the Disposal folder marks its box even though its devices did not change', async () => {
  const { ctx, state, month } = manager();
  const app = scanner(pages[0]);
  const file = csv(app, 10, ['A', 'B']);                       // scanned in count mode: no disposal mark in the file
  const where = { PhysicalCount: [file], Disposal: [] };
  ctx.impReadDir = async folder => ({ files: await Promise.all((where[folder] || []).map(async f => ({ objs: await ctx.readAnyP(f) }))) });
  const refresh = () => ctx.impAutoload(state.current);
  await refresh();
  assert.ok(!state.registry.BOX.disposal);
  where.Disposal.push(where.PhysicalCount.pop());              // the user moves the file; its content is the same
  await refresh();
  assert.equal(state.registry.BOX.disposal, true);
  assert.deepEqual(Array.from(month.counts.BOX.serials, s => s.value).sort(), ['A', 'B']);
  // a count older than the last closing of the box still cannot set the mark
  const other = manager();
  other.state.registry.BOX = { closedAt: '2026-12-18T12:00:00Z', location: 'NEW' };
  other.month.counts.BOX = { serials: [{ value: 'A' }, { value: 'B' }], countedAt: '2026-12-18T12:00:00Z' };
  other.ctx.impReadDir = async folder => ({ files: folder === 'Disposal' ? [{ objs: await other.ctx.readAnyP(file) }] : [] });
  await other.ctx.impAutoload(other.state.current);
  assert.ok(!other.state.registry.BOX.disposal);
});
