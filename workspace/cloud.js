// 已保存值、输入草稿和测试连接彼此独立。切换时先撤销旧请求，再替换视图。
(function () {
  'use strict';
  var W = window.Workspace, X = W.cos, fields = ['Bucket','Region','SecretId','SecretKey'];
  function $(id) { return document.getElementById(id); }
  function read(storage) {
    var raw;
    try { raw = storage.read(); } catch (e) { throw 'storage'; }
    if (raw == null) return {};
    try {
      var c = JSON.parse(raw);
      if (!c || typeof c !== 'object' || Array.isArray(c) || !c.Bucket || !c.Region ||
          Object.keys(c).some(function (k) { return fields.indexOf(k) < 0 || typeof c[k] !== 'string'; })) throw 'storage';
      if (c.SecretId || c.SecretKey) X.host(c);
      return c;
    } catch (e) { throw 'badConfig'; }
  }
  function persist(storage,c) {
    var raw = JSON.stringify(c), previous;
    try {
      previous = storage.read();
      storage.write(raw);
      if (storage.read() === raw) return;
    } catch (e) { /* 保留旧配置 */ }
    try { if (previous !== undefined) storage.write(previous); } catch (ignored) {}
    throw 'storage';
  }
  function blocked(reason) {
    function fail() { return Promise.reject(reason); }
    return { cloud:true, list:fail, get:fail, create:fail, close:function () {}, blocked:reason };
  }
  function setup(storage,ui) {
    var saved, store, trial, deferred = false, ticket = 0, tested = '', dirty = false, stopped = false, busy = false;
    var message = $('cosMessage'), save = $('cosSave'), test = $('cosTest'), restore = $('cosRestore');
    var init = $('cosInitialize'), inventory = $('cosInventory'), reconnect = $('cosReconnect');
    function form() {
      var c = {};
      fields.forEach(function (k) { c[k] = $('cos'+k).value.trim(); });
      return c;
    }
    function fill(c) {
      fields.forEach(function (k) { $('cos'+k).value = c[k] || ''; });
      dirty = false;
    }
    function say(text) { message.textContent = text; }
    function controls() {
      test.disabled = busy;
      save.disabled = busy || !tested;
      $('cosDisconnect').disabled = !store.cloud || !!store.blocked;
      reconnect.hidden = !deferred && (!store.blocked || !saved.SecretKey);
      reconnect.textContent = deferred ? '应用当前配置' : '重新连接';
    }
    function cancelTrial() {
      ticket++;
      if (trial) trial.close();
      trial = null;
      tested = '';
      busy = false;
      controls();
    }
    function reset(c,reason,initial) {
      if (store && store.close) store.close();
      deferred = false;
      saved = c;
      stopped = !!reason;
      if (reason) store = blocked(reason);
      else if (!c.SecretKey) store = W.sync.memory();
      else {
        try {
          store = X.store(X.connect(c));
          store.scope = c.Bucket + '.' + c.Region;
        }
        catch (e) { store = blocked(e === 'sdk' ? 'sdk' : 'config'); }
      }
      cancelTrial();
      fill(c);
      $('cosHistory').innerHTML = '';
      inventory.disabled = restore.disabled = true;
      init.hidden = true;
      say(store.blocked ? X.hint(store.blocked) : store.cloud ? '配置已保存，打开积累库读取目录。' : '未连接。本页暂存，刷新即清空。');
      if (!initial) ui.replace(store);
    }
    function load(initial) {
      var config = {}, reason;
      try { config = read(storage); } catch (e) { reason = e; }
      if (initial) return reset(config,reason,true);
      if (!reason && !deferred && W.catalog.same(saved,config)) return;
      // 先废止旧连接和正在测试的密钥。后台页的确认框可能被浏览器拒绝，按保留草稿处理。
      if (store.close) store.close();
      store = blocked('disconnected');
      stopped = true;
      saved = {};
      cancelTrial();
      fill(saved);
      init.hidden = true;
      inventory.disabled = restore.disabled = true;
      $('cosHistory').innerHTML = '';
      if (ui.busy() && !window.confirm('另一标签页已更改云配置，旧连接已停用。现在切换会清空本页草稿和待确认任务。确定切换吗？取消可保留本页内容。')) {
        deferred = true;
        controls();
        say('旧连接已停用，本页草稿已保留。处理完草稿后点「应用当前配置」。');
        if (ui.hold) ui.hold();
        return;
      }
      reset(config,reason);
    }
    load(true);
    fields.forEach(function (k) {
      $('cos'+k).oninput = function () {
        dirty = true;
        init.hidden = true;
        restore.disabled = inventory.disabled = true;
        $('cosHistory').innerHTML = '';
        cancelTrial();
        say('改动尚未保存，请先测试连接。');
      };
    });
    test.onclick = async function () {
      if (busy) return;
      cancelTrial();
      var t = ticket, c = form();
      busy = true;
      controls();
      say('正在读取目录…');
      try {
        trial = X.connect(c);
        var passed = await X.probe(trial,function () {
          if (ticket !== t || !window.confirm('目录可读。允许在专用测试目录写入并读回测试文件，检查防覆盖和分块权限吗？完整测试文件会保留，可能产生少量费用。')) return false;
          say('正在核对防覆盖、分块和读回结果…');
          return true;
        });
        if (ticket !== t) return;
        if (passed && W.catalog.same(c,form())) tested = JSON.stringify(c);
        say(tested ? '测试通过。点「保存」后才用这套配置。' : '已取消，配置未更改。');
      } catch (e) { if (ticket === t) say('测试未通过。' + X.hint(e)); }
      finally {
        if (ticket === t) { if (trial) trial.close(); trial = null; busy = false; controls(); }
      }
    };
    function changeAllowed() {
      return !ui.busy() || window.confirm('仍有暂存内容或未完成的任务。切换会清空本页草稿和旧库视图，已上传的文件需回原库核对。确定继续吗？');
    }
    save.onclick = function () {
      var c = form();
      if (!tested || tested !== JSON.stringify(c) || !changeAllowed()) return;
      try {
        if (!W.catalog.same(read(storage),saved)) {
          load(false);
          if (!deferred) say('配置已在其他标签页更改，请重新测试。');
          return;
        }
        persist(storage,c);
      }
      catch (e) { say('保存未完成。' + X.hint(e)); return; }
      reset(c);
    };
    $('cosDisconnect').onclick = function () {
      if (changeAllowed()) reset(saved,'disconnected');
    };
    reconnect.onclick = function () {
      if ((!deferred && !saved.SecretKey) || !changeAllowed()) return;
      try { reset(read(storage)); } catch (e) { say(X.hint(e)); }
    };
    $('cosForget').onclick = function () {
      if (!changeAllowed()) return;
      var current = saved;
      try { current = read(storage); } catch (e) { /* 损坏时仍可清除。 */ }
      var c = current.Bucket ? {Bucket:current.Bucket,Region:current.Region} : {};
      try {
        if (current.Bucket) persist(storage,c);
        else if (storage.read() != null) {
          storage.write(null);
          if (storage.read() != null) throw 'storage';
        }
      } catch (e) {
        reset(c,'storage');
        say('清除未完成，本机可能仍保留密钥。请检查站点权限再试。');
        return;
      }
      reset(c);
      say('已忘记本机密钥。未连接，本页暂存，刷新即清空。');
    };
    init.onclick = async function () {
      if (init.disabled || init.hidden) return;
      var current = store;
      init.disabled = true;
      try {
        if (await current.initialize(function () {
          return current === store && window.confirm('已再次确认目录为空。现在创建第 0 版空目录吗？本页暂存内容不会自动迁入。');
        }) && store === current) await ui.refresh();
      } catch (e) { if (current === store) say('未确认建库结果，请刷新后重查。' + X.hint(e)); }
      finally { init.disabled = false; }
    };
    inventory.onclick = function () { if (!inventory.disabled) ui.inventory(); };
    restore.onclick = function () { if (!restore.disabled) ui.history(); };
    window.addEventListener('storage',function (e) {
      if (e.key == null || e.key === 'ssorcon.cos.config') load(false);
    });
    window.addEventListener('pageshow',function (e) { if (e.persisted) load(false); });
    return { current:function () { return store; }, waiting:function () { return deferred; },
      show:function () {
        if (store.cloud && !store.blocked && !dirty && !tested && !busy) ui.refresh();
      },
      hide:function () {
        if (trial) { cancelTrial(); say('已取消测试。'); }
      },
      status:function (r) {
        if (!store.cloud || stopped || dirty) return;
        inventory.disabled = r.state !== 'ready';
        restore.disabled = ['review','corrupt'].indexOf(r.error) < 0;
        init.hidden = r.error !== 'empty';
        if (!busy && !tested && !dirty) say(r.state === 'ready' ? '已连接，云端目录可用。' :
          r.state === 'reading' ? '正在读取云端目录…' : X.hint(r.error));
      }
    };
  }
  W.cloud = { setup:setup, read:read, persist:persist };
})();
