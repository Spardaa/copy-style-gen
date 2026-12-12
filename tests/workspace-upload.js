// 走真实的 mount、抽屉点击委托、编辑器和提交逻辑，只替代浏览器节点与解码。
var assert = require('assert').strict;
module.exports = async function (box, asset, next, wait, later) {
  var W = box.Workspace, S = W.sync, M = W.media;
  var memory = S.memory, client = S.client, createEditor = W.createEditor, prepare = M.prepare;
  var original = box.document, timer = box.setTimeout;
  var recoveries = 0, built = 0, tagged = 0;
  async function mount(store) {
    box.document = {};
    var dom = require('./workspace-dom')(box,390), el = dom.el;
    S.memory = function () { return store; };
    S.client = function (s,notify) { return dom.sync = client(s,notify,0); };
    W.mount({ icons:{ x:'',copy:'' }, tag:async function () {
      tagged++;
      return '{"color":["blue"],"style":["daily"]}';
    } });
    dom.buttons[1].click();
    await later();
    assert.equal(el('library').hidden,false);
    assert.equal(el('storeBtn').disabled,false);
    return dom;
  }
  W.createEditor = function (api,ui) {
    var editor = createEditor(api,ui), recover = editor.recover;
    editor.recover = function (row) { recoveries++; return recover(row); };
    return editor;
  };
  M.prepare = async function (file) {
    if (file.data) return file.data;
    built++;
    return asset();
  };
  box.setTimeout = function (f,ms) { if (ms !== 2400) return timer(f,ms); };
  try {
    for (var action of ['pause','cancelOp','later']) {
      var gate = wait(), entered = wait(), parts = 0, finishes = 0, writes = 0, reads = 0, offline = true;
      var store = memory(null,async function (method,id,run) {
        if (method === 'create') writes++;
        if (method === 'get' && id === 1) reads++;
        if (method === 'finish') finishes++;
        if (method === 'part' && ++parts === (action === 'pause' ? 2 : 1)) {
          entered.resolve();
          await gate.promise;
        }
        if (method === 'list' && finishes === 2 && action === 'later' && offline) {
          offline = false;
          throw 'offline';
        }
        return run();
      });
      var page = await mount(store), el = page.el, click = page.click, foot = el('sheetFoot');
      click('filter'); click('tag','blue'); click('applyFilter');
      assert.match(el('browseTools').innerHTML,/class="mini-action filter-trigger" data-do="reset"[^>]*>清除筛选/);
      click('reset');
      assert(!el('browseTools').innerHTML.includes('清除筛选'));
      click('add'); click('addType','video');
      var detached = [], paused = 0;
      el('fileArea').querySelector = function (s) {
        if (s === 'video') return {
          pause:function () { paused++; }, removeAttribute:function (k) { detached.push(k); },
          load:function () { detached.push([writes,reads]); }
        };
      };
      el('localFile').files = [{data:asset(true)}];
      el('localFile').onchange();
      await later();
      assert.match(el('fileArea').innerHTML,/<video /);
      assert(!el('.cta').disabled);
      click('saveItem'); click('saveItem');
      await entered.promise;
      assert.match(foot.innerHTML,/data-do="pause".*data-do="cancelOp"/);
      assert.equal(el('byteProgress').textContent,action === 'pause' ? '上传中 50%' : '上传中 0%');
      assert.equal(paused,1);
      assert.deepEqual(detached,[]);
      if (action !== 'later') click(action);
      await later();
      if (action === 'pause') {
        assert.match(foot.innerHTML,/已暂停.*取消.*data-do="retry"/);
        click('retry');
        await later();
        assert.equal(el('notice').textContent,'本页暂存');
        assert.deepEqual(detached,['src',[1,1]]);
      } else if (action === 'cancelOp') {
        assert.equal(el('notice').textContent,'已取消');
        assert.deepEqual(detached,['src',[0,0]]);
      }
      gate.resolve();
      await later();
      if (action === 'later') {
        assert.match(foot.innerHTML,/尚未入库.*稍后处理.*继续登记/);
        click('later');
        assert(el('sheet').hidden);
        assert.match(el('libraryState').innerHTML,/未登记，继续登记/);
        var other = client(store), row = (await other.inventory())[0], found = await other.recover(row);
        assert(other.attach(found.op,found.asset));
        var result = await other.save(found.op,{type:'item',create:true,item:{kind:'video',id:row.itemId,tags:['blue'],name:'乙端补录'}});
        assert.equal(result.state,'saved');
        click('resume',row.operationId);
        await later();
        assert.equal(el('sheetTitle').textContent,'视频详情');
        assert.match(el('sheetBody').innerHTML,/乙端补录/);
        assert(!el('libraryState').innerHTML.includes('继续登记'));
        assert.equal(page.sync.current().items[0].id,row.itemId);
        click('close');
      }
      assert(el('sheet').hidden);
      assert.equal(writes,action === 'cancelOp' ? 0 : 1);
      assert.equal(finishes,writes * 2);
      assert.equal(page.sync.current().items.length,writes);
    }
    assert.equal(tagged,0);
    // 旧会话只写成原件，新页面从盘点进入，调用编辑器补小图并确认。
    var ready = wait(), resume = wait(), finished = [];
    store = memory(null,async function (method,id,run) {
      var result = run();
      if (method === 'finish' && finished.push(id) === 1) { ready.resolve(); await resume.promise; }
      return result;
    });
    var old = client(store);
    await old.read();
    var task = next(old,asset()), saving = old.save(task.op,task.edit);
    await ready.promise;
    assert.equal((await old.cancel(task.op)).state,'unregistered');
    resume.resolve();
    await saving;
    page = await mount(store); el = page.el; click = page.click;
    click('inventory');
    await later();
    assert.equal(el('sheetTitle').textContent,'未登记文件');
    assert.match(el('sheetBody').innerHTML,/缺少小图.*data-do="recover".*继续登记/);
    click('recover',task.op.operationId);
    await later();
    assert.equal(recoveries,1);
    assert.equal(built,1);
    assert.match(el('fileState').textContent,/补充名称和标签/);
    assert(!el('.cta').disabled);
    el('entryName').value = '重开补录'; el('entryName').oninput();
    click('tag','daily'); click('saveItem');
    await later();
    assert(el('sheet').hidden);
    var item = page.sync.current().items[0];
    assert.equal(item.id,task.op.itemIds[0]);
    assert.equal(item.name,'重开补录');
    assert.equal(item.tags[0],'daily');
    assert.equal(item.files.source.operationId,task.op.operationId);
    assert.deepEqual(finished,[task.op.fileIds[0],item.files.thumb.id]);
    click('inventory');
    await later();
    assert.match(el('sheetBody').innerHTML,/暂无未登记文件/);
    click('close'); click('add');
    el('localFile').files = [{data:asset()}]; el('localFile').onchange();
    await later();
    assert.equal(tagged,1);
    assert.equal((el('draftTags').innerHTML.match(/aria-pressed="true"/g) || []).length,2);
    click('close');
  } finally {
    box.setTimeout = timer; box.document = original;
    M.prepare = prepare; S.client = client; S.memory = memory; W.createEditor = createEditor;
  }
};
