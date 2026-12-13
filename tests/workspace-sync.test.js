var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var crypto = require('crypto').webcrypto;
var box = { crypto: crypto, setTimeout: setTimeout };
box.window = box;
vm.createContext(box);
['catalog','sync','views'].forEach(function (s) {
  vm.runInContext(fs.readFileSync('workspace/' + s + '.js', 'utf8'), box, { filename: s + '.js' });
});
var W = box.Workspace, S = W.sync, C = W.catalog;
function plain(v) { return JSON.parse(JSON.stringify(v)); }
function version(n) {
  var d = C.initial();
  d.version = n; d.parent = n - 1; d.operation = W.uid();
  d.operations[d.operation] = n;
  return d;
}
function item(name, tags) {
  return { type: 'item', create: true, item: { id: W.uid(), kind: 'title', text: name, original: name, tags: tags || [] } };
}
function create(name, dim) {
  return { type: dim ? 'tag' : 'dim', id: W.uid(), create: true, name: name, dim: dim };
}
function start(client, change) {
  return client.begin(client.current(), change.item ? [change.item.id] : []);
}
function save(client, change) { return client.save(start(client, change), change); }
function status(result, state, next) {
  assert.strictEqual(result.state, state);
  if (next) assert.deepStrictEqual(plain(result.next), next);
  ['operationId','sentBytes','totalBytes','itemIds','fileIds','version','next','error','differences'].forEach(function (k) {
    assert.ok(k in result);
  });
  return result;
}
function deferred() {
  var resolve;
  var promise = new Promise(function (r) { resolve = r; });
  return { promise: promise, resolve: resolve };
}

async function concurrent() {
  var store = S.memory([version(20)]), a = S.client(store), b = S.client(store);
  assert.ok(S.filename(21) < S.filename(20));
  assert.strictEqual(S.filename(21), '999999999978.json');
  var dims = [create('试验甲'), create('试验乙')];
  var tags = [create('同名', dims[0].id), create('同名', dims[1].id)];
  var items = [item('甲', [tags[0].id]), item('乙', [tags[1].id])];
  var ids = [];
  for (var changes of [dims, tags, items]) {
    await Promise.all([a.read(), b.read()]);
    var answers = await Promise.all([save(a, changes[0]), save(b, changes[1])]);
    answers.forEach(function (r, i) {
      status(r, 'saved', []);
      ids.push(r.operationId, changes[i].id || changes[i].item.id);
    });
  }
  assert.strictEqual(new Set(ids).size, 12);
  await a.read();
  await b.read();
  var d = a.current();
  assert.strictEqual(d.version, 26);
  assert.ok(C.same(d, b.current()));
  items.forEach(function (x, i) {
    assert.strictEqual(C.byId(d.values, C.byId(d.items, x.item.id).tags[0]).dim, dims[i].id);
  });

  for (var parent of [null, 'color']) {
    await a.read(); await b.read();
    var result = await Promise.all([save(a, create('重复', parent)), save(b, create('重复', parent))]);
    var bad = result.find(function (r) { return r.state === 'conflict'; });
    status(bad, 'conflict', ['useRemote','redo']);
    assert.strictEqual(bad.differences.before.named.length, 0);
    assert.strictEqual(bad.differences.remote.named.length, 1);
    assert.notStrictEqual(bad.differences.draft.id, bad.differences.remote.named[0].id);
    assert.strictEqual(result.filter(function (r) { return r.state === 'saved'; }).length, 1);
    var msg = W.views.diffText(bad.differences);
    assert.ok(msg.includes(parent ? '「颜色」下的值「重复」' : '维度「重复」'));
    var winner = await store.get(result.find(function (r) { return r.state === 'saved'; }).version);
    var list = parent ? C.values(winner, parent) : winner.dims;
    assert.strictEqual(list.filter(function (v) { return v.name === '重复'; }).length, 1);
    assert.strictEqual(C.byId(list, bad.differences.draft.id), null);
  }
  await a.read(); await b.read();
  var edit = { type: 'item', item: Object.assign({}, items[0].item, { tags: ['blue'] }) };
  var earlier = start(b, edit);
  status(await save(a, { type: 'tag', id: 'blue', name: '改名' }), 'saved');
  status(await b.save(earlier, edit), 'conflict');
  var c = start(b, edit);
  status(await save(a, edit), 'saved');
  edit.item.tags = ['daily'];
  status(await b.save(c, edit), 'conflict');
  var merge = { type: 'tag', id: 'blue', target: 'green' };
  var old = start(b, merge);
  await save(a, item('影响范围变化', ['blue']));
  var conflict = status(await b.save(old, merge), 'conflict');
  assert.strictEqual(conflict.differences.before.impact.items.length + 1, conflict.differences.remote.impact.items.length);
  var different = { type: 'item', item: Object.assign({}, items[1].item, { tags: ['self'] }) };
  var left = start(b, different);
  await save(a, item('不相关'));
  status(await b.save(left, different), 'saved');
  assert.ok(b.current().items.some(function (v) { return v.text === '不相关'; }));
}

async function lateLabelResponses() {
  for (var dim of [null, 'color']) {
    var written = deferred(), gate = deferred(), writes = [];
    var store = S.memory([version(20)], async function (method, number, run) {
      if (method !== 'create') return run();
      writes.push(number);
      if (number !== 21) return run();
      run();
      written.resolve();
      await gate.promise;
      return run(); // 另一端已到第 22 版，原操作内部重试撞上第 21 版。
    });
    var a = S.client(store), b = S.client(store);
    await Promise.all([a.read(), b.read()]);
    var first = create('先存', dim), second = create('后存', dim);
    var op = start(a, first), other = start(b, second);
    var delayed = a.save(op, first);
    await written.promise;
    status(await a.save(op, first), 'registering');
    status(await b.save(other, second), 'saved');
    await a.read();
    var newer = start(a, create('另一份草稿', dim));
    gate.resolve();
    var receipt = status(await delayed, 'saved');
    assert.strictEqual(receipt.version, 21);
    assert.strictEqual(receipt.operationId, op.operationId);
    status(newer.result, 'editable');
    assert.strictEqual(a.current().version, 22);
    assert.ok(C.same(a.current(), b.current()));
    assert.deepStrictEqual(writes, [21, 22]);
    assert.strictEqual(new Set([op.operationId, other.operationId, first.id, second.id]).size, 4);
    var list = dim ? C.values(a.current(), dim) : a.current().dims;
    assert.strictEqual(C.byId(list, first.id).name, '先存');
    assert.strictEqual(C.byId(list, second.id).name, '后存');
  }
}

async function lostResponse() {
  var gate = deferred(), written = deferred(), calls = [], reports = [];
  var store = S.memory([version(20)], async function (method, v, run) {
    calls.push(method + v);
    if (method === 'create' && v === 21) {
      run();
      written.resolve();
      await gate.promise;
      return run(); // SDK 内部再次提交，撞上自己写成的版本，返回 409。
    }
    return run();
  });
  var a = S.client(store, function (result) { reports.push(result); }), b = S.client(store);
  await a.read();
  var change = item('第一份'), op = start(a, change);
  var first = a.save(op, change);
  await written.promise;
  status(await a.save(op, change), 'registering');
  await b.read();
  status(await save(b, item('下一份')), 'saved');
  gate.resolve();
  var result = status(await first, 'saved');
  assert.strictEqual(result.version, 21);
  assert.strictEqual(calls[calls.length - 1], 'get21');
  assert.strictEqual(calls.filter(function (v) { return v.startsWith('create'); }).length, 2);
  assert.strictEqual((await store.list(0, 1))[0], 22);
  assert.strictEqual((await store.get(22)).items.length, 2);
  assert.deepStrictEqual(reports.filter(function (r) { return r.operationId === op.operationId; }).map(function (r) {
    return r.state;
  }), ['editable','registering','saved']);
  status(await a.save(op, change), 'saved');
  await a.read();
  assert.strictEqual(a.current().version, 22);
}

async function missing() {
  var delayed, writes = 0, denied = false, merging = false, attempts = [], checks = 0;
  var store = S.memory([version(20)], function (method, v, run) {
    if (method === 'get' && v === 21) {
      checks++;
      if (denied) throw 'denied';
      if (merging) throw 'merging';
    }
    if (method === 'create') {
      attempts.push(v);
      if (++writes === 1) { delayed = run; throw 'timeout'; }
    }
    return run();
  });
  var a = S.client(store, null, 1);
  await a.read();
  var change = item('原请求'), op = start(a, change);
  status(await a.save(op, change), 'uncertain', ['check']);
  var frozen = plain(op.target);
  denied = true;
  status(await a.check(op), 'uncertain', ['check']);
  status(await a.retry(op), 'uncertain');
  assert.strictEqual(writes, 1);
  denied = false;
  merging = true;
  status(await a.check(op), 'uncertain', ['check']);
  status(await a.retry(op), 'uncertain', ['check']);
  assert.strictEqual(writes, 1);
  merging = false;
  checks = 0;
  status(await a.check(op), 'uncertain', ['check','retry']);
  assert.strictEqual(checks, 2);
  status(await a.retry(op), 'saved');
  assert.deepStrictEqual(attempts, [21,21]);
  assert.deepStrictEqual(plain(await store.get(21)), frozen);
  assert.throws(delayed, function (e) { return e === 409; });
  assert.strictEqual(a.current().items.length, 1);

  var mismatch = S.client(S.memory([version(20)], function (method, v, run) {
    var value = run();
    if (method === 'get' && v === 21) value.items[0].tags = ['brand'];
    return value;
  }));
  await mismatch.read();
  var sameId = start(mismatch, change);
  status(await mismatch.save(sameId, change), 'uncertain', ['check']);
  status(await mismatch.check(sameId), 'uncertain', ['check']);
}

// 登记已发出但请求未到达。取消不能把拒读算作缺失，也不能重交。
async function cancelMissing() {
  var pending = deferred(), started = deferred(), checks = 0, writes = 0, blocked = 'denied';
  var store = S.memory([version(20)], function (method, v, run) {
    if (method === 'create') {
      writes++;
      started.resolve();
      return pending.promise;
    }
    if (method === 'get' && v === 21) {
      checks++;
      if (checks === 2 && blocked) throw blocked;
    }
    return run();
  });
  var client = S.client(store, null, 1);
  await client.read();
  var change = item('取消登记'), op = start(client, change);
  var late = client.save(op, change);
  await started.promise;
  status(client.cancel(op), 'uncertain', ['check']);
  for (blocked of ['denied', 'offline', 'merging']) {
    checks = 0;
    status(await client.check(op), 'uncertain', ['check']);
    assert.strictEqual(checks, 2);
    status(await client.retry(op), 'uncertain', ['check']);
  }
  checks = 0;
  blocked = null;
  status(await client.check(op), 'cancelled', []);
  assert.strictEqual(checks, 2);
  pending.resolve();
  status(await late, 'cancelled', []);
  status(client.cancel(op), 'cancelled', []);
  status(await client.retry(op), 'cancelled', []);
  assert.strictEqual(writes, 1);
  assert.strictEqual(client.current().version, 20);
  assert.deepStrictEqual(plain(await store.list(0, 5)), [20]);

  // 已经核对两次才点取消，同样无需重试。
  var second = start(client, change);
  status(await client.save(second, change), 'uncertain', ['check']);
  status(await client.check(second), 'uncertain', ['check','retry']);
  status(client.cancel(second), 'cancelled', []);
  assert.strictEqual(writes, 2);
}

async function interrupt() {
  var wait = deferred(), started = deferred(), reports = [];
  var store = S.memory([version(20)], function (method, n, run) {
    if (method !== 'create' || n !== 21) return run();
    run();
    started.resolve();
    return wait.promise;
  });
  var a = S.client(store, function (r) { reports.push(r); });
  status(await a.read(), 'ready', ['refresh']);
  assert.strictEqual(reports.some(function (r) { return r.state === 'reading'; }), true);
  var c = item('晚到'), op = start(a, c);
  var job = a.save(op, c);
  await started.promise;
  status(a.cancel(op), 'uncertain', ['check']);
  status(await a.check(op), 'saved');
  var newer = start(a, item('新草稿'));
  wait.resolve();
  await job;
  assert.strictEqual(reports[reports.length - 1].operationId, newer.operationId);
  status(newer.result, 'editable', ['save','cancel']);
  status(a.progress(newer, 'tagging'), 'tagging', ['cancel']);
  status(a.progress(newer, 'failed'), 'failed', ['retry','manual','cancel']);
  status(await a.retry(newer), 'editable');
  status(a.cancel(newer), 'cancelled', []);
  status(a.progress(newer, 'editable'), 'cancelled');

  var file = a.begin(a.current(), [W.uid()], [{size: 6},{size: 4}]);
  assert.strictEqual(new Set(file.result.fileIds).size, 2);
  var r = status(a.progress(file, 'uploading', 6), 'uploading', ['pause','cancel']);
  assert.strictEqual(r.sentBytes, 6);
  assert.strictEqual(r.totalBytes, 10);
  status(a.progress(file, 'paused'), 'paused', ['retry','cancel']);
  status(await a.retry(file), 'editable');
  status(a.progress(file, 'uploading', 10), 'uploading');
  assert.strictEqual(file.result.operationId, r.operationId);
  status(a.progress(file, 'saved'), 'uploading');
  assert.strictEqual(file.result.sentBytes, file.result.totalBytes);
  a.progress(file, 'uploaded');
  status(a.cancel(file), 'unregistered', ['resume','later']);
  status(await a.retry(file), 'editable');
  assert.strictEqual(file.result.operationId, r.operationId);

  var races = 0, competing = S.memory([version(20)], function (method, v, run) {
    if (method === 'create' && v === 21 + races && races < 2) {
      races++;
      return competing.create(v, version(v)).then(run);
    }
    return run();
  });
  var b = S.client(competing);
  await b.read();
  var paused = start(b, c);
  status(await b.save(paused, c), 'paused');
  status(await b.retry(paused), 'saved');
  assert.strictEqual(b.current().version, 23);
}

async function protection() {
  var good = version(20), broken = version(21);
  broken.items = [{ id: 'x' }];
  var store = S.memory([good, broken]), a = S.client(store), b = S.client(store);
  status(await a.read(), 'readonly', ['refresh','restore']);
  status(await b.read(), 'readonly');
  var cancelled = await a.restore(20);
  status(a.cancel(cancelled), 'cancelled');
  status(await a.confirmRestore(cancelled), 'cancelled');
  status(await save(a, item('只读')), 'readonly');
  assert.strictEqual((await store.list(0, 1))[0], 21);
  var left = await a.restore(20), right = await b.restore(20);
  var rs = await Promise.all([a.confirmRestore(left), b.confirmRestore(right)]);
  assert.deepStrictEqual(rs.map(function (r) { return r.state; }).sort(), ['conflict','saved']);
  assert.strictEqual((await store.get(22)).restoredFrom, 20);
  assert.ok(C.same(good, await store.get(20)) && C.same(broken, await store.get(21)));
  var winner = rs[0].state === 'saved' ? a : b;
  var other = winner === a ? b : a;
  status(await winner.read(), 'readonly');
  status(await save(winner, item('等待第二端复核')), 'readonly');
  assert.strictEqual(await winner.reviewRestore(winner), false);
  assert.strictEqual(await winner.reviewRestore(other), true);
  status(await winner.read(), 'ready');
  status(await b.read(), 'ready');
  assert.strictEqual(b.current().version, 22);
  var tooNew = version(23);
  tooNew.format = 2;
  await store.create(23, tooNew);
  status(await b.read(), 'readonly', ['refresh']);
  var invalid = await b.restore(20);
  assert.ok(!invalid.restore);
  status(await S.client(S.memory([])).read(), 'failed', ['refresh']);
  status(await S.client(S.memory(null, function () { throw 'offline'; })).read(), 'disconnected');
  var wait = deferred(), entered = deferred();
  var delayed = S.client(S.memory([version(20)], async function (method, v, run) {
    if (method === 'get') { entered.resolve(); await wait.promise; }
    return run();
  }));
  var oldRead = delayed.read();
  await entered.promise;
  status(delayed.cancelRead(), 'cancelled');
  wait.resolve();
  status(await oldRead, 'cancelled');
  assert.strictEqual(delayed.current(), null);
  status(await delayed.read(), 'ready');
  var stale = false, retry = 0;
  var oldStore = S.memory([version(20)], function (method, v, run) {
    if (stale && method === 'list' && !retry++) return [19];
    return run();
  });
  var reader = S.client(oldStore);
  await reader.read();
  stale = true;
  status(await reader.read(), 'ready');
  assert.strictEqual(retry, 2);
  box.crypto = { getRandomValues: crypto.getRandomValues.bind(crypto) };
  assert.match(W.uid(), /^[0-9a-f]{32}$/);
  box.crypto = {};
  assert.strictEqual(W.uid(), null);
  status(await reader.read(), 'readonly');
  status(await save(reader, item('无随机源')), 'readonly');
  box.crypto = crypto;
}

async function readDuringWrite() {
  var entered = deferred(), gate = deferred(), hold = false;
  var store = S.memory([version(20)], async function (method, v, run) {
    if (hold && method === 'get' && v === 20) {
      hold = false;
      entered.resolve();
      await gate.promise;
    }
    return run();
  });
  var client = S.client(store);
  status(await client.read(), 'ready');
  hold = true;
  var old = client.read();
  await entered.promise;
  status(await save(client, item('保存期间的旧读取')), 'saved');
  gate.resolve();
  assert.strictEqual(status(await old, 'ready').version, 21);
  assert.strictEqual(client.current().version, 21);
  assert.deepStrictEqual(plain(await client.history()), [21,20]);
}

async function performanceCheck(count) {
  var latest = version(count), samples = [], totals = {};
  for (var k = 0; k < 1000; k++) latest.items.push(item('样本' + k, ['blue','daily']).item);
  var calls, bytes;
  // 历史用小文件，只有最新版需要模拟 1,000 条。日常不请求旧文件。
  for (var i = 0; i < count - 1; i++) {
    var sample = version(i + 1);
    samples.push(sample);
    latest.operations[sample.operation] = sample.version;
  }
  samples.push(latest);
  function meter(name, v, run) {
    var value = run();
    calls++;
    if (name !== 'create') bytes += Buffer.byteLength(JSON.stringify(value));
    return value;
  }
  async function measure(label, run) {
    calls = bytes = 0;
    var startTime = performance.now();
    await run();
    var elapsed = performance.now() - startTime;
    if (!totals[label]) totals[label] = [];
    totals[label].push([elapsed, calls, bytes]);
  }
  for (var i = 0; i < 5; i++) {
    var client = S.client(S.memory(samples, meter));
    await measure('open', async function () {
      status(await client.read(), 'ready');
      assert.strictEqual(client.current().version, count);
      var rows = C.filtered(client.current(), []);
      rows.slice(0, 48).forEach(function (a) { W.views.tile(client.current(), a, {}, {}); });
    });
    assert.strictEqual(calls, 2);
    await measure('foreground', function () { return client.read(); });
    assert.strictEqual(calls, 2);
    await measure('save', async function () { status(await save(client, item('新增')), 'saved'); });
    assert.strictEqual(calls, 4);
    await measure('filter', function () {
      var rows = C.filtered(client.current(), ['blue','daily']);
      assert.strictEqual(rows.length, 1000);
      rows.slice(0,48).forEach(function (a) { W.views.tile(client.current(), a, {}, {}); });
    });
    assert.strictEqual(calls, 0);
  }
  var all = await client.history();
  assert.strictEqual(new Set(all).size, count + 1);
  assert.strictEqual(all.length, count + 1);
  assert.strictEqual(all[0], count + 1);
  assert.strictEqual(all[all.length - 1], 1);
  Object.keys(totals).forEach(function (name) {
    var r = totals[name].sort(function (a,b) { return a[0] - b[0]; });
    console.log(count, name, 'median/max ms', r[2][0].toFixed(2), r[4][0].toFixed(2),
      'requests', r[2][1], 'response bytes', r.map(function (v) { return v[2]; }).sort(function (a,b) { return a-b; })[2]);
  });
}
(async function () {
  await concurrent();
  await lateLabelResponses();
  await lostResponse();
  await missing();
  await cancelMissing();
  await interrupt();
  await protection();
  await readDuringWrite();
  await performanceCheck(1000);
  await performanceCheck(10000);
  console.log('workspace sync tests passed');
})().catch(function (e) { console.error(e); process.exitCode = 1; });
