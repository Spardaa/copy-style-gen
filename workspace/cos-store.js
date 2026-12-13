// 目录使用不可变的完整快照。只有明确的空列表能进入独立建库入口。
(function () {
  'use strict';
  var W = window.Workspace, X = W.cos, C = W.catalog;
  function file(v) {
    if (typeof v !== 'number' || v < 0 || v > 999999999999 || v % 1 !== 0) throw 'invalid';
    return X.catalog + W.sync.filename(v);
  }
  function version(row) {
    var name = row.Key.slice(X.catalog.length);
    if (!/^\d{12}\.json$/.test(name)) throw 'unknown';
    return 999999999999 - Number(name.slice(0,12));
  }
  function integer(n) { return typeof n === 'number' && n % 1 === 0; }
  function only(record,names) {
    return record && typeof record === 'object' && !Array.isArray(record) &&
      Object.keys(record).every(function (name) { return names.indexOf(name) >= 0; });
  }
  function valid(d,v) {
    if (!d || !C.valid(d,v) || typeof d.version !== 'number' || typeof d.operations !== 'object' ||
        Array.isArray(d.operations) || !d.aliases || Array.isArray(d.aliases)) return false;
    if (!only(d,['format','version','parent','operation','operations','items','dims','values','aliases','styles','restoredFrom']) ||
        !only(d.styles,['vivid','daily']) || !d.dims.every(function (dim) { return only(dim,['id','name','roles']); }) ||
        !d.values.every(function (val) { return only(val,['id','name','dim','role']); })) return false;
    if (v === 0 && !C.same(d,C.initial())) return false;
    if (d.restoredFrom != null && !(integer(d.restoredFrom) && d.restoredFrom >= 0 && d.restoredFrom < v-1)) return false;
    var seen = Object.create(null);
    return Object.keys(d.operations).every(function (k) {
      var n = d.operations[k];
      if (!/^[a-zA-Z0-9-]+$/.test(k) || k in Object.prototype || !integer(n) || n <= 0 || n > v || seen[n]) return false;
      seen[n] = true;
      return true;
    }) && d.items.every(function (a) {
      if (!only(a,a.files ? ['id','kind','name','tags','files'] : ['id','kind','text','original','tags','origin'])) return false;
      if (a.origin && (!only(a.origin,['style','operationId','facts']) || !d.operations[a.origin.operationId])) return false;
      return !a.files || Object.keys(a.files).every(function (role) {
        var m = a.files[role];
        return only(m,['role','id','operationId','size','type','checksum','key']) &&
          d.operations[m.operationId] && W.cos.validFile(m,a);
      });
    });
  }
  function store(net) {
    var seen = false, max = -1, files = X.files(net);
    async function list() {
      var rows = await net.list(X.catalog,false,true);
      if (!rows.length) return [];
      var v = version(rows[0]);
      seen = true;
      max = Math.max(max,v);
      return [v];
    }
    async function history(highest) {
      var rows = (await net.list(X.catalog)).map(version);
      if (!rows.length || rows[0] < max || rows[0] < highest) throw 'stale';
      if (rows.some(function (v,i) { return i && rows[i-1] <= v; })) throw 'unknown';
      return rows;
    }
    async function get(v) {
      var raw = await net.get(file(v)), d;
      try { d = JSON.parse(raw); } catch (e) { return null; }
      if (d && (d.error || d.Error || d.Code)) throw 'unknown';
      return d && d.format > 1 ? {format:d.format} : valid(d,v) ? d : null;
    }
    async function create(v,d) {
      if (!valid(d,v)) throw 'invalid';
      return net.put(file(v),new Blob([JSON.stringify(d)],{type:'application/json'}));
    }
    async function initialize(confirm) {
      if (seen || (await list()).length || (await list()).length) throw 'unknown';
      if ((await net.list(X.media,false,true)).length || (await net.list(X.media,true,true)).length) throw 'verify';
      if (!confirm()) return false;
      if ((await list()).length) throw 'unknown';
      try { await create(0,C.initial()); } catch (e) { /* 只认领同一个空目录 */ }
      if (!C.same(await get(0),C.initial())) throw 'verify';
      seen = true;
      return true;
    }
    return { cloud:true, files:files, list:list, get:get, create:create, history:history, initialize:initialize,
      empty:function () { return !seen; }, close:net.close };
  }

  // 负例只可写入随机的测试路径。拒绝访问与同名冲突必须有明确返回。
  async function probe(net,confirm) {
    var id = W.uid();
    if (!id) throw 'sdk';
    var folder = X.test + id + '/', key = folder + 'simple', multi = folder + 'multipart';
    var original = new Blob(['original'],{type:'text/plain'}), changed = new Blob(['changed'],{type:'text/plain'});
    var listed = await net.list(X.catalog,false,true);
    if (listed.length) await net.get(file(version(listed[0])));
    if (!confirm()) return false;
    function conflict(e) { if (e !== 409) throw 'protection'; }
    async function denied(job) {
      try { await job; } catch (e) { if (e === 'denied') return; throw e; }
      throw 'protection';
    }
    async function duplicate(job) {
      try { await job; } catch (e) { conflict(e); return; }
      throw 'protection';
    }
    var open = [];
    async function start(k,mode) {
      var upload = await net.init(k,'text/plain',mode);
      open.push({key:k,id:upload});
      return upload;
    }
    async function finish(k,u,blob,mode) {
      var part = await net.upload(k,u,1,blob);
      await net.complete(k,u,[part],mode);
      open = open.filter(function (p) { return p.id !== u; });
    }
    async function cleanup() {
      while (open.length) {
        var p = open.pop();
        try { await net.abort(p.key,p.id); } catch (e) { if (e !== 'noUpload') throw e; }
      }
    }
    try {
      await net.put(key,original);
      if (await net.get(key) !== 'original') throw 'protection';
      for (var i = 0; i < 2; i++) {
        var mode = i ? 'false' : 'omit', fresh = folder + mode;
        await denied(net.put(fresh + '-put',changed,mode));
        await denied(start(fresh + '-init',mode));
        var target = fresh + '-finish', u = await start(target);
        var part = await net.upload(target,u,1,changed);
        await denied(net.complete(target,u,[part],mode));
      }
      await duplicate(net.put(key,changed));
      var first = await start(multi), rival = await start(multi);
      await finish(multi,first,original);
      await duplicate(start(multi));
      var second = await net.upload(multi,rival,1,changed);
      if (!(await net.parts(multi,rival)).length || !(await net.list(folder,true)).some(function (p) {
        return p.UploadId === rival && p.Key === multi;
      })) throw 'protection';
      await duplicate(net.complete(multi,rival,[second]));
      if (await net.get(key) !== 'original' || await net.get(multi) !== 'original') throw 'protection';
      return true;
    } finally { await cleanup(); }
  }
  X.store = store;
  X.probe = probe;
})();
