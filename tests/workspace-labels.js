// 由 workspace-text.test.js 调用，沿用同一个抽屉和模拟存储，走正式的点击与保存路径。
var assert = require('assert');

module.exports = async function testLabels(W, el, click, store) {
  var C = W.catalog, other = W.sync.client(store);
  var body = el('sheetBody'), foot = el('sheetFoot');
  function idle() { return new Promise(setImmediate); }
  async function latest() {
    var versions = await store.list(0, 1);
    return store.get(versions[0]);
  }
  function fill(name) {
    el('newName').value = name;
    el('newName').oninput();
  }
  function open(dim) {
    var action = dim ? 'newTag' : 'newDim';
    assert.ok(body.innerHTML.includes('data-do="' + action + '" data-id="' + (dim || '') + '"'));
    click(action, dim);
    assert.strictEqual(el('sheetTitle').textContent, dim ? '添加值' : '添加维度');
    assert.ok(foot.innerHTML.includes('data-do="saveLabel"'));
  }
  async function create(dim, name) {
    var before = await latest();
    open(dim);
    fill(name);
    click('saveLabel');
    click('saveLabel');
    await idle();
    var after = await latest();
    assert.strictEqual(after.version, before.version + 1);
    assert.strictEqual(el('sheetTitle').textContent, '标签管理');
    var list = dim ? C.values(after, dim) : after.dims;
    var found = list.filter(function (v) { return v.name === name.trim(); });
    assert.strictEqual(found.length, 1);
    assert.notStrictEqual(found[0].id, after.operation);
    assert.ok(body.innerHTML.includes('data-id="' + found[0].id + '"'));
    return found[0].id;
  }

  var removed = /添加维度|addDimension|newDim/;
  assert.doesNotMatch(el('libraryState').innerHTML + el('browseTools').innerHTML, removed);
  click('addDimension');
  assert.ok(el('sheet').hidden);
  click('manage');
  assert.strictEqual(el('sheetTitle').textContent, '标签管理');
  assert.strictEqual((body.innerHTML.match(/data-do="changeDim"/g) || []).length, 3);
  assert.match(body.innerHTML, /添加维度/);
  assert.ok(body.innerHTML.indexOf('添加维度') < body.innerHTML.indexOf('<section class="dim"'));
  assert.strictEqual((body.innerHTML.match(/data-do="newTag"/g) || []).length, 3);
  assert.ok(body.innerHTML.includes('给「颜色」添加值'));
  var before = await latest();
  click('changeDim', 'style');
  assert.strictEqual(el('sheetTitle').textContent, '编辑维度');
  click('manage');
  open();
  fill('    ');
  click('saveLabel');
  assert.match(el('labelError').textContent, /请填写维度名称/);
  fill(' 颜色 ');
  click('saveLabel');
  assert.match(el('labelError').textContent, /同名维度/);
  click('manage');
  open('style');
  fill('日常');
  click('saveLabel');
  assert.match(el('labelError').textContent, /同名值/);
  fill('取消添加');
  click('manage');
  await idle();
  assert.strictEqual((await latest()).version, before.version);

  var occasion = await create(null, ' 场合 ');
  assert.ok(body.innerHTML.includes('添加第一个值'));
  assert.match(el('notice').textContent, /已添加维度/);
  assert.match(el('browseTools').innerHTML, /场合[\s\S]*还没有值/);
  click('close');
  click('filter');
  assert.doesNotMatch(body.innerHTML + foot.innerHTML, removed);
  assert.match(body.innerHTML, /场合[\s\S]*还没有值/);
  click('close');
  click('add');
  assert.match(el('draftTags').innerHTML, /场合[\s\S]*还没有值/);
  click('close');
  click('manage');
  var work = await create(occasion, '通勤');
  assert.match(el('notice').textContent, /已添加值/);
  assert.doesNotMatch(el('browseTools').innerHTML, /还没有值/);
  var color = await create('color', '测试色');
  var style = await create('style', '测试风格');
  var source = await create('source', '通勤');
  assert.strictEqual(new Set([occasion, work, color, style, source]).size, 5);
  var data = await latest();
  var usable = C.candidates(data);
  assert.ok(usable.color.some(function (v) { return v.id === color; }));
  assert.ok(usable.style.some(function (v) { return v.id === style; }));
  assert.ok(!JSON.stringify(usable).includes('通勤'));
  var draft = W.draft(data, function (messages) {
    assert.ok(!messages[1].content.includes('通勤'));
    return Promise.resolve(JSON.stringify({ color: [color, source], style: [style, work] }));
  }, function () {});
  draft.input('当前候选');
  await draft.recognize();
  assert.deepStrictEqual(Array.from(draft.selected()), [color, style]);
  draft.close();

  click('close');
  click('add');
  assert.match(el('draftTags').innerHTML, /场合/);
  click('addType','title');
  el('entryName').value = '录入测试';
  el('entryName').oninput();
  click('manual');
  [work, color, style].forEach(function (id) {
    assert.ok(el('draftTags').innerHTML.includes('data-id="' + id + '"'));
    click('tag', id);
  });
  click('saveItem');
  await idle();
  data = await latest();
  assert.deepStrictEqual(Array.from(data.items[0].tags), [work, color, style]);
  assert.ok(el('browseTools').innerHTML.includes('data-id="' + work + '"'));
  click('tag', work);
  assert.match(el('browseTools').innerHTML, /aria-label="全部 1 条"/);
  click('filter');
  assert.ok(body.innerHTML.includes('data-id="' + source + '"'));
  click('tag', source);
  click('applyFilter');
  assert.match(el('browseTools').innerHTML, /aria-label="全部 0 条"/);
  click('reset');

  // 在本端开始输入后，模拟另一端先保存同名维度或同一维度内的同名值。
  for (var dim of [null, occasion]) {
    var name = dim ? '周末' : '产品';
    click('manage');
    open(dim);
    fill(name);
    await other.read();
    var change = { type: dim ? 'tag' : 'dim', dim: dim, create: true, name: name, id: W.uid() };
    var saved = await other.save(other.begin(other.current()), change);
    assert.strictEqual(saved.state, 'saved');
    click('saveLabel');
    await idle();
    assert.ok(foot.innerHTML.includes(dim ? '「场合」下的值「周末」' : '维度「产品」'));
    assert.ok(foot.innerHTML.includes('用最新版') && foot.innerHTML.includes('按新版重做'));
    assert.strictEqual(el('newName').value, name);
    assert.strictEqual((await latest()).version, saved.version);
    if (dim) {
      click('redo');
      assert.strictEqual(el('newName').value, name);
      fill('假日');
      click('saveLabel');
      await idle();
      var values = C.values(await latest(), occasion);
      assert.strictEqual(values.filter(function (v) { return v.name === '周末' && v.id === change.id; }).length, 1);
      assert.strictEqual(values.filter(function (v) { return v.name === '假日' && v.id !== change.id; }).length, 1);
      click('close');
    } else {
      click('remote');
      assert.ok(el('sheet').hidden);
      assert.strictEqual((await latest()).version, saved.version);
    }
  }

  // 从标签管理添加维度。拼音选字和按键重复不提交，最终回车与紧接着的点击只登记一次。
  var start = await latest();
  click('manage');
  open();
  fill('时段');
  function enter(props) {
    var stopped = false;
    el('newName').onkeydown(Object.assign({ key: 'Enter', preventDefault: function () { stopped = true; } }, props));
    return stopped;
  }
  assert.ok(!enter({ isComposing: true }));
  assert.ok(!enter({ keyCode: 229 }));
  assert.ok(!enter({ repeat: true }));
  await idle();
  assert.strictEqual((await latest()).version, start.version);
  assert.ok(enter());
  click('saveLabel');
  await idle();
  var created = await latest();
  assert.strictEqual(created.version, start.version + 1);
  var added = created.dims.filter(function (v) { return v.name === '时段'; });
  assert.strictEqual(added.length, 1);
  open(added[0].id);
  fill('早上');
  assert.ok(enter());
  await idle();
  assert.match(el('browseTools').innerHTML, /早上/);
  click('close');
};
