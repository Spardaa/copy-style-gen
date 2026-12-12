// 模拟分块存储。块只保留校验值，完成后引用不可变 Blob，不拼接整份原件。
(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog, M = W.media;
  var roles = ['source','thumb','cover','clip'];
  function sameFile(a,b) {
    return a && b && a.role === b.role && a.id === b.id && a.operationId === b.operationId &&
      a.size === b.size && a.type === b.type && a.checksum === b.checksum;
  }
  function memory(request) {
    var files = Object.create(null), groups = Object.create(null), parts = Object.create(null);
    function group(op) {
      var id = op.operationId;
      if (!groups[id]) groups[id] = { operationId: id, created: Date.now(), itemId: op.itemIds[0],
        kind: op.change.item.kind, plan: C.copy(op.plan) };
      var g = groups[id];
      if (g.itemId !== op.itemIds[0] || g.kind !== op.change.item.kind) throw 'collision';
      if (!C.same(g.plan,op.plan)) {
        // 重开后只能重建从未写成的派生文件，已写成的目标与原件不可替换。
        if (!op.recovered || g.plan.some(function (p) {
          return (p.role === 'source' || files[p.id] || parts[p.id]) &&
            !op.plan.some(function (q) { return C.same(p,q); });
        })) throw 'collision';
        g.plan = C.copy(op.plan);
      }
      g.active = true;
      return g;
    }
    function inspect(id) {
      return request('inspect', id, function () {
        if (!files[id]) throw 'missing';
        return C.copy(files[id].meta);
      });
    }
    function open(op, spec) {
      var attempt = op.attempt;
      return request('parts', spec.id, function () {
        if (op.stopped || op.attempt !== attempt) throw 'stopped';
        var g = group(op), p = parts[spec.id];
        if (files[spec.id] || (p && p.owner !== g.operationId)) throw 'collision';
        if (!p) p = parts[spec.id] = { owner: g.operationId, sums: [] };
        return p.sums.slice();
      });
    }
    function part(op, spec, index, sum) {
      var attempt = op.attempt;
      return request('part', { id: spec.id, index: index }, function () {
        var p = parts[spec.id];
        if (op.stopped || op.attempt !== attempt || !p) throw 'stopped';
        if (p.owner !== op.operationId || (p.sums[index] && p.sums[index] !== sum)) throw 'collision';
        p.sums[index] = sum;
      });
    }
    function finish(op, meta, blob) {
      var attempt = op.attempt;
      return request('finish', meta.id, function () {
        var p = parts[meta.id];
        if (files[meta.id]) throw 409;
        if (!p || op.stopped || op.attempt !== attempt) throw 'stopped';
        if (p.owner !== meta.operationId || p.sums.length !== Math.ceil(meta.size / M.block) ||
            p.sums.join('-') !== meta.checksum || blob.size !== meta.size) throw 'collision';
        files[meta.id] = { meta: C.copy(meta), blob: blob };
        delete parts[meta.id];
      });
    }
    function abort(op) {
      return request('abort', op.operationId, function () {
        op.fileIds.forEach(function (id) {
          if (parts[id] && parts[id].owner === op.operationId) delete parts[id];
        });
        if (!op.fileIds.some(function (id) { return files[id]; })) delete groups[op.operationId];
      });
    }
    function blob(meta) {
      var found = meta && files[meta.id];
      return found && sameFile(found.meta,meta) ? found.blob : null;
    }
    function page(offset, count) {
      return request('inventory', offset, function () {
        return Object.keys(groups).slice(offset,offset + count).map(function (id) {
          var g = C.copy(groups[id]);
          g.active = !!groups[id].active;
          g.missing = [];
          g.plan.forEach(function (p) {
            if (parts[p.id]) g.active = true;
            if (!files[p.id]) g.missing.push(p.role);
            else if (files[p.id].meta.operationId !== id) g.active = true;
          });
          return g;
        });
      });
    }
    return { inspect: inspect, open: open, part: part, finish: finish, abort: abort, blob: blob, page: page,
      active: function (id, value) { if (groups[id]) groups[id].active = value; } };
  }

  var table = [];
  function crc(bytes) {
    if (!table.length) for (var i = 0; i < 256; i++) {
      var v = i;
      for (var n = 0; n < 8; n++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
      table.push(v);
    }
    var value = -1;
    for (var j = 0; j < bytes.length; j++) value = (value >>> 8) ^ table[(value ^ bytes[j]) & 255];
    return ('00000000' + ((value ^ -1) >>> 0).toString(16)).slice(-8);
  }
  async function checksum(blob, index) {
    var data = await M.bytes(blob,index * M.block,M.block);
    if (data.length !== Math.min(M.block,blob.size - index * M.block)) throw 'read';
    return crc(data);
  }
  function client(store, api, state, register, latest, interval) {
    function attach(op, asset) {
      if (op.plan || op.result.state !== 'editable') return false;
      if (!asset.source || (!asset.video && !asset.thumb) || !asset.source.size ||
          asset.source.size > (asset.video ? 2147483648 : 52428800) ||
          (asset.clip && (!asset.video || asset.clip.size > M.limit || asset.source.size <= M.limit))) return false;
      op.plan = roles.filter(function (k) { return asset[k]; }).map(function (k) {
        if (op.recovered && op.recovered[k]) return op.recovered[k];
        return { role: k, id: W.uid(), operationId: op.operationId, size: asset[k].size, type: asset[k].type };
      });
      op.payload = {};
      op.sums = op.sums || {};
      op.fileIds = op.plan.map(function (p) { op.payload[p.role] = asset[p.role]; return p.id; });
      op.totalBytes = op.plan.reduce(function (n, p) { return n + p.size; },0);
      if (op.fileIds.indexOf(null) >= 0) { state(op,'readonly','random'); return false; }
      state(op,'editable');
      return true;
    }
    function guard(op, ticket) { if (ticket !== op.attempt || op.stopped) throw 'stopped'; }
    function uncertain(op) {
      op.fileCheck = true;
      op.retryable = false;
      return state(op,'uncertain','verify');
    }
    function metadata(plan, sums) {
      var info = C.copy(plan);
      info.checksum = sums.join('-');
      return info;
    }
    async function lookup(spec) {
      try { return await store.inspect(spec.id); }
      catch (e) { if (e !== 'missing') throw 'verify'; }
      return null;
    }
    async function transfer(op, spec, ticket, offset) {
      var blob = op.payload[spec.role], sums = op.sums[spec.id] || (op.sums[spec.id] = []);
      var found = await lookup(spec);
      guard(op,ticket);
      if (!found) {
        var sent = await store.open(op,spec);
        guard(op,ticket);
        var confirmed = 0;
        sent.forEach(function (sum, index) {
          if (sum && sum !== sums[index]) throw 'collision';
          if (sum) confirmed += Math.min(M.block,spec.size - index * M.block);
        });
        for (var i = 0; i * M.block < spec.size; i++) {
          if (!sums[i]) sums[i] = await checksum(blob,i);
          guard(op,ticket);
          if (sent[i]) continue;
          await store.part(op,spec,i,sums[i]);
          guard(op,ticket);
          confirmed += Math.min(M.block,spec.size - i * M.block);
          op.sentBytes = offset + confirmed;
          state(op,'uploading');
          guard(op,ticket);
        }
        if (confirmed !== spec.size) throw 'verify';
        op.finishing = spec;
        try { await store.finish(op,metadata(spec,sums),blob); }
        catch (e) { /* 可能已写成，始终查同一个文件。 */ }
        guard(op,ticket);
        found = await lookup(spec);
        guard(op,ticket);
      }
      if (!found || !sameFile(found,metadata(spec,sums))) throw 'verify';
      op.finishing = null;
      if (spec.role === 'source') op.hasSource = true;
      op.change.item.files[spec.role] = found;
      op.sentBytes = offset + spec.size;
    }
    async function upload(op) {
      var ticket = ++op.attempt;
      op.stopped = op.cancelRequested = op.fileCheck = false;
      state(op,'uploading');
      try {
        var d = await latest();
        guard(op,ticket);
        if (d.operations[op.operationId]) return recognized(op,d);
        var diff = C.differences(op.base,d,op.change);
        if (diff) return state(op,'conflict',null,diff);
        var offset = 0;
        for (var i = 0; i < op.plan.length; i++) {
          await transfer(op,op.plan[i],ticket,offset);
          guard(op,ticket);
          offset += op.plan[i].size;
        }
        op.completeFile = true;
        store.active(op.operationId,true);
        state(op,'registering');
        return await register(op,ticket);
      } catch (e) {
        if (ticket !== op.attempt) return op.result;
        if (op.finishing || e === 'collision' || e === 'verify') return uncertain(op);
        return state(op,'paused',e === 'read' ? 'read' : 'upload');
      }
    }
    function recognized(op,d) {
      // 找回时另一端可以补标签、改名称和重建缺件。按不可变原件认领，沿用已登记的条目。
      var item = C.byId(d.items,op.itemIds[0]), source = op.plan[0];
      if (!item || item.kind !== op.change.item.kind || !item.files ||
          !sameFile(item.files.source,metadata(source,op.sums[source.id] || []))) return uncertain(op);
      op.registered = item.id;
      op.base = d;
      op.target = op.finishing = null;
      op.fileCheck = op.cancelRequested = false;
      op.completeFile = true;
      op.fileIds = Object.keys(item.files).map(function (key) { return item.files[key].id; });
      op.sentBytes = op.totalBytes = Object.keys(item.files).reduce(function (n,key) { return n + item.files[key].size; },0);
      return state(op,'saved');
    }
    function pause(op) {
      if (op.result.state !== 'uploading') return op.result;
      op.stopped = true;
      op.attempt++;
      return op.finishing ? uncertain(op) : state(op,'paused');
    }
    async function cancel(op) {
      op.stopped = op.cancelRequested = true;
      var ticket = ++op.attempt;
      state(op,'registering');
      try {
        await store.abort(op);
        var found = await lookup(op.plan[0]);
        if (ticket !== op.attempt) return op.result;
        if (found && !sameFile(found,metadata(op.plan[0],op.sums[op.fileIds[0]] || []))) return uncertain(op);
        op.finishing = null;
        return state(op,found ? 'unregistered' : 'cancelled');
      } catch (e) { return ticket === op.attempt ? uncertain(op) : op.result; }
    }
    async function check(op) {
      var ticket = ++op.attempt;
      state(op,'registering');
      try {
        var d = await latest();
        if (ticket !== op.attempt) return op.result;
        if (d.operations[op.operationId]) return recognized(op,d);
        for (var i = 0; i < op.plan.length; i++) {
          var p = op.plan[i], found = await lookup(p);
          if (!found) {
            await new Promise(function (done) { setTimeout(done,interval == null ? 600 : interval); });
            found = await lookup(p);
          }
          if (ticket !== op.attempt) return op.result;
          if (!found) break;
          if (!sameFile(found,metadata(p,op.sums[p.id] || []))) return uncertain(op);
        }
        op.fileCheck = op.finishing = null;
        if (!op.cancelRequested) return state(op,'paused');
        state(op,'paused');
        return api.cancel(op);
      } catch (e) { return ticket === op.attempt ? uncertain(op) : op.result; }
    }
    async function inventory() {
      var d = await latest(), rows = [], page, offset = 0;
      do {
        page = await store.page(offset,1000);
        page.forEach(function (g) {
          if (C.byId(d.items,g.itemId)) return;
          g.pending = g.active || !!d.operations[g.operationId] || g.missing.indexOf('source') >= 0;
          rows.push(g);
        });
        offset += page.length;
      } while (page.length === 1000);
      return rows;
    }
    async function recover(group) {
      var d = await latest(), existing = C.byId(d.items,group.itemId);
      if (existing) {
        if (!d.operations[group.operationId] || existing.kind !== group.kind || !existing.files ||
            existing.files.source.operationId !== group.operationId || existing.files.source.id !== group.plan[0].id ||
            !store.blob(existing.files.source)) throw 'verify';
        return { item: existing };
      }
      var row = (await inventory()).filter(function (g) { return g.operationId === group.operationId; })[0];
      if (!row || row.pending) throw 'verify';
      var asset = {}, sums = {}, kept = {};
      for (var i = 0; i < row.plan.length; i++) {
        var p = row.plan[i], meta = await lookup(p);
        if (!meta) continue;
        if (meta.operationId !== row.operationId || !store.blob(meta)) throw 'verify';
        asset[p.role] = store.blob(meta);
        kept[p.role] = p;
        sums[p.id] = meta.checksum.split('-');
      }
      if (!asset.source) throw 'verify';
      asset.video = asset.source.type.indexOf('video/') === 0;
      var op = api.begin(d,[row.itemId],null,false,row.operationId);
      op.recovered = kept;
      op.sums = sums;
      op.hasSource = true;
      return { op: op, asset: asset, kind: row.kind, missing: row.missing };
    }
    api.attach = attach;
    api.rebase = function (op, data) {
      if (op.result.state !== 'conflict' || !op.plan) return;
      op.base = data;
      op.target = null;
      op.completeFile = false;
      op.clashes = 0;
      state(op,'editable');
    };
    api.pause = pause;
    function safe(fn) {
      return async function (arg) {
        try { return await fn(arg); }
        catch (e) { throw 'verify'; }
      };
    }
    api.inventory = safe(inventory);
    api.recover = safe(recover);
    api.blob = store.blob;
    return { upload: upload, cancel: cancel, check: check, recognized: recognized };
  }
  W.files = { memory: memory, client: client };
})();
