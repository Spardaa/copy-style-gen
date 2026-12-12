// 路径只含随机编号、用途、格式、长度和分块校验摘要。重开后能从列表重建计划。
(function () {
  'use strict';
  var W = window.Workspace, X = W.cos, C = W.catalog, M = W.media;
  var roles = ['source','thumb','cover','clip'];
  var pattern = /^ssorcon\/media\/([a-zA-Z0-9-]+)\/([a-zA-Z0-9-]+)\.(image|video|template)\.(s|st|sc|sp|scp)\/(source|thumb|cover|clip)\.([a-zA-Z0-9-]+)\.(\d+)\.([a-f0-9]{32})\.(jpeg|png|gif|webp|mp4|quicktime|webm)$/;
  function parse(key) {
    var a = pattern.exec(key);
    if (!a) throw 'verify';
    var video = /^(mp4|quicktime|webm)$/.test(a[9]), role = a[5], size = Number(a[7]);
    var expected = roles.filter(function (r,i) { return a[4].indexOf('stcp'[i]) >= 0; });
    if (expected.indexOf(role) < 0 || !size || size > (video ? role === 'clip' ? M.limit : 2147483648 : 52428800) ||
        (role !== 'source' && video !== (role === 'clip')) || (role === 'source' && video === (a[4] === 'st'))) throw 'verify';
    return { kind:a[3], itemId:a[2], expected:expected, hash:a[8], meta:{operationId:a[1], id:a[6],
      role:role, size:size, type:(video ? 'video/' : 'image/') + a[9], key:key} };
  }
  function validFile(m,item) {
    try {
      var p = parse(m.key), t = p.meta;
      return p.itemId === item.id && p.kind === item.kind && t.role === m.role && t.id === m.id &&
        t.operationId === m.operationId && t.size === m.size && t.type === m.type &&
        p.hash === window.COS.util.md5(m.checksum);
    } catch (e) { return false; }
  }
  function files(net) {
    var active = Object.create(null), sessions = Object.create(null), merging = Object.create(null);
    function check(op,ticket) { if (op.stopped || op.attempt !== ticket) throw 'stopped'; }
    async function fingerprint(file,op,ticket) {
      var sums = [], digests = [];
      for (var j = 0; j < file.size; j += M.block) {
        var bytes = await M.bytes(file,j,M.block);
        check(op,ticket);
        if (bytes.length !== Math.min(M.block,file.size-j)) throw 'read';
        sums.push(W.files.crc(bytes));
        var md5 = window.COS.util.md5.getCtx();
        for (var n = 0; n < bytes.length; n += 16384) {
          md5.update(String.fromCharCode.apply(null,bytes.subarray(n,n+16384)),true);
        }
        digests.push(md5.hex());
        bytes = null;
      }
      return {sums:sums,digests:digests,hash:window.COS.util.md5(sums.join('-'))};
    }
    async function plan(op,ticket) {
      var mask = op.plan.map(function (p) { return 'stcp'[roles.indexOf(p.role)]; }).join('');
      for (var i = 0; i < op.plan.length; i++) {
        var p = op.plan[i], file = op.payload[p.role];
        if (p.key) continue;
        var result = await fingerprint(file,op,ticket);
        op.sums[p.id] = result.sums;
        var hash = result.hash;
        p.key = X.media + op.operationId + '/' + [op.itemIds[0],op.change.item.kind,mask].join('.') +
          '/' + [p.role,p.id,p.size,hash,p.type.split('/')[1]].join('.');
        parse(p.key);
        sessions[p.id] = { digests:result.digests, sent:[] };
      }
    }
    async function inspect(id,spec) {
      if (!spec.key) throw 'missing';
      var p = parse(spec.key), t = p.meta, sums = [];
      if (t.id !== id || t.operationId !== spec.operationId) throw 'verify';
      // 逐段读回真实字节；忽略 Range 或大小不符的响应在读取 body 前拦截。
      for (var start = 0; start < t.size; start += M.block) {
        var part;
        try { part = await net.fetchFile(t.key,/^video/.test(t.type),t.size,start); }
        catch (e) { if (start && e === 'missing') throw 'verify'; throw e; }
        sums.push(W.files.crc(await M.bytes(part,0,M.block)));
        part = null;
      }
      t.checksum = sums.join('-');
      if (window.COS.util.md5(t.checksum) !== p.hash || (spec.checksum && t.checksum !== spec.checksum)) throw 'verify';
      return t;
    }
    async function open(op,spec) {
      var ticket = op.attempt, s = sessions[spec.id];
      if (!s || merging[spec.key]) throw 'verify';
      if (spec.size <= M.block) return [];
      if (s.opening) await s.opening;
      check(op,ticket);
      var tasks = (await net.list(spec.key,true)).filter(function (p) { return p.Key === spec.key; });
      check(op,ticket);
      if (tasks.length > 1 || (tasks.length && s.id && s.id !== tasks[0].UploadId)) throw 'collision';
      if (!tasks.length) {
        s.sent = [];
        s.opening = net.init(spec.key,spec.type);
        try { s.id = await s.opening; } finally { s.opening = null; }
        return [];
      }
      s.id = tasks[0].UploadId;
      var existing = await net.parts(spec.key,s.id), sums = [];
      check(op,ticket);
      existing.forEach(function (p) {
        var i = Number(p.PartNumber)-1;
        if (sums[i] || !s.digests[i] || +p.Size !== Math.min(M.block,spec.size-i*M.block) ||
            !(s.sent[i] && s.sent[i].ETag === p.ETag) && String(p.ETag).replace(/"/g,'') !== s.digests[i]) throw 'collision';
        sums[i] = op.sums[spec.id][i];
        s.sent[i] = {PartNumber:i+1,ETag:p.ETag};
      });
      return sums;
    }
    async function part(op,spec,i) {
      if (spec.size <= M.block) return;
      var s = sessions[spec.id], ticket = op.attempt;
      var blob = op.payload[spec.role].slice(i*M.block,Math.min(spec.size,(i+1)*M.block));
      var digest = s.digests[i].replace(/../g,function (v) { return String.fromCharCode(parseInt(v,16)); });
      var sent = await net.upload(spec.key,s.id,i+1,blob,window.btoa(digest));
      check(op,ticket);
      s.sent[i] = sent;
    }
    async function finish(op,m,blob) {
      var s = sessions[m.id];
      if (!s || merging[m.key]) throw 'verify';
      merging[m.key] = true;
      try {
        if (m.size <= M.block) await net.put(m.key,blob);
        else {
          if (s.sent.length !== s.digests.length) throw 'verify';
          await net.complete(m.key,s.id,s.sent);
          s.id = null;
        }
      } finally { delete merging[m.key]; }
    }
    async function abort(op) {
      for (var i = 0; i < op.plan.length; i++) {
        var spec = op.plan[i], s = sessions[spec.id];
        if (!s) continue;
        if (s.opening) await s.opening;
        if (merging[spec.key]) {
          await inspect(spec.id,spec);
          continue;
        }
        if (!s.id) continue;
        try { await net.abort(spec.key,s.id); }
        catch (e) { if (e !== 'noUpload') throw e; }
        s.id = null;
      }
    }
    async function checkMissing(spec) {
      if (merging[spec.key]) throw 'verify';
      var s = sessions[spec.id];
      if (!s || spec.size <= M.block) return;
      var tasks = await net.list(spec.key,true);
      if (tasks.length > 1 || (tasks.length && (tasks[0].Key !== spec.key ||
          !tasks[0].UploadId || (s.id && tasks[0].UploadId !== s.id)))) throw 'verify';
      if (tasks.length) {
        s.id = tasks[0].UploadId;
        await net.parts(spec.key,s.id);
      }
      if (merging[spec.key]) throw 'verify';
    }
    async function inventory() {
      var groups = Object.create(null), unknown = [];
      function include(row,incomplete) {
        var p;
        try { p = parse(row.Key); }
        catch (e) {
          unknown.push({ unknown:true, active:true, created:Date.parse(row.LastModified || row.Initiated),
            plan:[{size:Number(row.Size)}], missing:[] });
          return;
        }
        var t = p.meta, id = t.operationId;
        var g = groups[id] || (groups[id] = {operationId:id,kind:p.kind,itemId:p.itemId,plan:[],
          created:Date.parse(row.LastModified || row.Initiated), active:false, expected:[], files:{}, etags:{}});
        if (incomplete) {
          g.tasks = (g.tasks || 0) + 1;
          if (t.role === 'source') g.upload = row.UploadId;
        }
        if (incomplete || active[id] || g.itemId !== p.itemId || g.kind !== p.kind ||
            (!incomplete && t.size !== +row.Size) || g.files[t.role]) g.active = true;
        if (t.role === 'source') g.created = Date.parse(row.LastModified || row.Initiated);
        if (!incomplete) {
          g.files[t.role] = t;
          g.etags[t.role] = row.ETag || '';
        }
        g.expected = g.expected.concat(p.expected);
        if (!g.sample) g.sample = t;
      }
      (await net.list(X.media)).forEach(function (r) { include(r,false); });
      (await net.list(X.media,true)).forEach(function (r) { include(r,true); });
      return Object.keys(groups).map(function (id) {
        var g = groups[id];
        g.missing = [];
        roles.forEach(function (k) {
          if (g.files[k]) g.plan.push(g.files[k]);
          else if (g.expected.indexOf(k) >= 0) g.missing.push(k);
        });
        g.reselect = !g.plan.length && !!g.upload && g.tasks === 1 && !active[id];
        if (!g.plan.length) g.plan.push(g.sample);
        return g;
      }).concat(unknown);
    }
    async function reselect(row,file,op) {
      var spec = row.sample;
      if (!file || file.size !== spec.size || spec.size <= M.block || !row.reselect) throw 'verify';
      var info = await M.inspect(file,row.kind);
      if (info.type !== spec.type) throw 'verify';
      var result = await fingerprint(file,op,op.attempt);
      if (result.hash !== parse(spec.key).hash) throw 'verify';
      op.sums = {};
      op.sums[spec.id] = result.sums;
      op.recovered = {source:spec};
      sessions[spec.id] = {id:row.upload,digests:result.digests,sent:[]};
      var parts = await net.parts(spec.key,row.upload);
      parts.forEach(function (part) {
        var n = +part.PartNumber-1;
        if (!result.digests[n] || String(part.ETag).replace(/"/g,'') !== result.digests[n]) throw 'verify';
      });
      return M.prepare(file,row.kind,{});
    }
    async function fetchBlob(m,signal,recover) {
      var p = parse(m.key);
      var b = await net.fetchFile(m.key,/^video/.test(m.type),m.size,null,signal), sums = [];
      for (var i = 0; i < m.size; i += M.block) sums.push(W.files.crc(await M.bytes(b,i,M.block)));
      var checksum = sums.join('-');
      if (p.hash !== window.COS.util.md5(checksum) || (!recover && m.checksum !== checksum)) throw 'verify';
      if (recover) m.checksum = checksum;
      return b.slice(0,m.size,m.type);
    }
    async function recovered(m,row) {
      // 刚才的盘点已核对路径与长度。无需本机预览的原件留到用户点保存时逐段核实。
      if (m.role === 'source' && (row.files.thumb || (/^video/.test(m.type) && m.size > M.limit))) {
        return {size:m.size,type:m.type,remote:true};
      }
      return fetchBlob(m,null,true);
    }
    async function present(m,etag) {
      var row = (await net.list(m.key,false,true))[0];
      if (!row || row.Key !== m.key || +row.Size !== m.size || (etag && row.ETag !== etag)) throw 'verify';
      return m;
    }
    async function verify(data,full) {
      var refs = [], listed = Object.create(null), evidence = [];
      data.items.forEach(function (item) {
        Object.keys(item.files || {}).forEach(function (role) { refs.push(item.files[role]); });
      });
      if (refs.length) (await net.list(X.media)).forEach(function (row) { listed[row.Key] = row; });
      for (var i = 0; i < refs.length; i++) {
        var m = refs[i], row = listed[m.key];
        if (!row || +row.Size !== m.size) throw 'verify';
        evidence.push([m.key,m.size,row.ETag || '']);
      }
      if (full) {
        for (var j = 0; j < refs.length; j++) await inspect(refs[j].id,refs[j]);
      }
      return window.COS.util.md5(JSON.stringify(evidence));
    }
    return { plan:plan, reselect:reselect, inspect:inspect, open:open, part:part, finish:finish, abort:abort,
      active:function (id,value) { if (value) active[id] = true; else delete active[id]; },
      checkMissing:checkMissing, inventory:inventory, verify:verify, present:present, recovered:recovered, fetchBlob:fetchBlob,
      download:function (m) { parse(m.key); return net.signed(m.key,/^video/.test(m.type)); } };
  }
  X.files = files;
  X.validFile = validFile;
})();
