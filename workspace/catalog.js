// 目录快照只读。所有改动都从一份明确的编辑起点提交。
(function () {
  'use strict';
  var W = window.Workspace = {};
  function uid() {
    var c;
    try {
      c = window.crypto;
      if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    } catch (e) {}
    try {
      if (c && typeof c.getRandomValues === 'function' && typeof Uint8Array === 'function') {
        var bytes = new Uint8Array(16), id = '';
        c.getRandomValues(bytes);
        for (var i = 0; i < bytes.length; i++) id += ('0' + bytes[i].toString(16)).slice(-2);
        return id;
      }
    } catch (e) {}
    return null;
  }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function unique(arr) { return arr.filter(function (k, i) { return arr.indexOf(k) === i; }); }
  function byId(arr, id) {
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function initial() {
    var data = { format: 1, version: 0, parent: null, operation: null, operations: {},
      items: [], dims: [], values: [], aliases: {}, styles: { vivid: 'vivid', daily: 'daily' } };
    function group(id, name, names) {
      data.dims.push({ id: id, name: name, roles: [id] });
      Object.keys(names).forEach(function (k) {
        data.values.push({ id: k, name: names[k], dim: id, role: id });
      });
    }
    group('color', '颜色', { blue: '蓝色', lilac: '紫色', brown: '棕色', pink: '粉色', green: '绿色' });
    group('style', '风格', { vivid: '显色', daily: '日常' });
    group('source', '来源', { brand: '品牌方', self: '自己做的' });
    return data;
  }
  function resolve(data, id) { return data.aliases[id] || id; }
  function migrate(data, ids) { return unique(ids.map(function (k) { return resolve(data, k); })); }
  function values(data, dim) { return data.values.filter(function (v) { return v.dim === dim; }); }
  function candidates(data) {
    var groups = { color: [], style: [] };
    data.values.forEach(function (v) {
      if (v.role === 'color' || v.role === 'style') groups[v.role].push({ id: v.id, name: v.name });
    });
    return groups;
  }
  function filtered(data, ids) {
    var selected = migrate(data, ids);
    var groups = data.dims.map(function (d) {
      return values(data, d.id).filter(function (v) { return selected.indexOf(v.id) !== -1; });
    });
    return data.items.filter(function (a) {
      return groups.every(function (g) {
        return !g.length || g.some(function (v) { return a.tags.indexOf(v.id) !== -1; });
      });
    });
  }
  function mix(data, chosen) {
    return ['title', 'body'].map(function (kind) { return byId(data.items, chosen[kind]); })
      .filter(Boolean).map(function (a) { return a.text; }).join('\n\n');
  }
  function phrase(text) {
    var rest = text.replace(/\{[^{}\r\n\u2028\u2029]+\}/g, '');
    return rest !== text && !/[{}]/.test(rest) && !/\{\s*\}/.test(text);
  }
  function validText(kind, text) {
    return typeof text === 'string' && !!text.trim() &&
      (kind === 'body' || (kind === 'title' && !/[\r\n\u2028\u2029]/.test(text)));
  }
  function media(kind) { return ['image','video','template'].indexOf(kind) >= 0; }
  function slot(kind) { return kind === 'image' || kind === 'video' ? 'source' : kind; }
  function validMedia(item, ids) {
    var f = item.files, source = f.source, video = /^video\//.test(source.type);
    if (!validText('title',item.name) || (item.kind !== 'template' && item.kind !== (video ? 'video' : 'image'))) return false;
    if (video ? f.thumb || source.size > 2147483648 : !f.thumb || f.cover || f.clip || source.size > 52428800) return false;
    if (f.clip && (source.size <= 31457280 || f.clip.size > 31457280)) return false;
    return Object.keys(f).every(function (role) {
      var m = f[role], movie = role === 'clip' || (role === 'source' && video);
      if (['source','thumb','cover','clip'].indexOf(role) < 0 || m.role !== role ||
          !validId(m.id) || ids[m.id] || !validId(m.operationId) || m.operationId !== source.operationId ||
          !(m.size > 0 && m.size % 1 === 0) || !/^[0-9a-f]{8}(-[0-9a-f]{8})*$/.test(m.checksum) ||
          m.checksum.split('-').length !== Math.ceil(m.size / 8388608)) return false;
      ids[m.id] = 'file';
      return movie ? /^video\/(mp4|quicktime|webm)$/.test(m.type) : /^image\/(jpeg|png|gif|webp)$/.test(m.type);
    });
  }
  function validId(k) { return typeof k === 'string' && /^[a-zA-Z0-9-]+$/.test(k) && !(k in Object.prototype); }
  function validOrigin(origin) {
    return origin === undefined || (origin && validId(origin.operationId) &&
      (origin.style === 'vivid' || origin.style === 'daily') && Array.isArray(origin.facts) &&
      origin.facts.every(function (line) { return typeof line === 'string'; }));
  }
  function valid(data, version) {
    try {
      if (data.format !== 1 || data.version !== version || version < 0 || version % 1 || version > 999999999999 ||
          data.parent !== (version ? version - 1 : null) || !data.operations ||
          (version && (!validId(data.operation) || data.operations[data.operation] !== version))) return false;
      var ids = Object.create(null), names = Object.create(null);
      function register(o, type) {
        if (!validId(o.id) || ids[o.id]) return false;
        ids[o.id] = type;
        if (type === 'item') return true;
        var key = (o.dim || '') + ':' + o.name;
        if (names[key] || typeof o.name !== 'string' || !o.name.trim() || o.name.trim() !== o.name) return false;
        names[key] = true;
        return true;
      }
      return Array.isArray(data.dims) && data.dims.length > 0 && data.dims.every(function (d) {
        return register(d, 'dim') && Array.isArray(d.roles) && d.roles.length &&
          d.roles.every(function (r) { return ['color','style','source','custom'].indexOf(r) >= 0; });
      }) && data.values.every(function (v) {
        return register(v, 'tag') && ids[v.dim] === 'dim' &&
          (v.role === 'manual' || byId(data.dims, v.dim).roles.indexOf(v.role) !== -1);
      }) && data.items.every(function (a) {
        return register(a, 'item') && (media(a.kind) ? validMedia(a,ids) :
          !a.files && validOrigin(a.origin) && validText(a.kind, a.text) && validText(a.kind, a.original) &&
          (a.text === a.original || phrase(a.text))) && unique(a.tags).length === a.tags.length &&
          a.tags.every(function (k) { return ids[k] === 'tag'; });
      }) && Object.keys(data.aliases).every(function (k) {
        return validId(k) && !ids[k] && ['dim','tag'].indexOf(ids[data.aliases[k]]) !== -1;
      }) && ['vivid','daily'].every(function (k) { return ids[data.styles[k]] === 'tag'; });
    } catch (e) { return false; }
  }

  function impact(data, id, target) {
    var dim = byId(data.dims, id), from = dim ? values(data, id) : [byId(data.values, id)].filter(Boolean);
    var to = dim ? values(data, target) : [];
    var repeated = from.filter(function (v) {
      return to.some(function (t) { return t.name === v.name; });
    }).map(function (v) { return v.name; });
    var items = data.items.filter(function (a) {
      return from.some(function (v) { return a.tags.indexOf(v.id) >= 0; });
    });
    return { repeated: repeated, items: items };
  }
  function redirect(data, from, to) {
    Object.keys(data.aliases).forEach(function (k) {
      if (data.aliases[k] === from) data.aliases[k] = to;
    });
    data.aliases[from] = to;
  }
  function mergeValue(data, from, to) {
    if (!from || !to || from === to || from.dim !== to.dim) throw 'invalid';
    if (from.role !== to.role) to.role = 'manual';
    redirect(data, from.id, to.id);
    data.values.splice(data.values.indexOf(from), 1);
  }
  function merge(data, from, to, dimension) {
    if (!from || !to || from === to) throw 'invalid';
    if (dimension) {
      to.roles = unique(to.roles.concat(from.roles));
      values(data, from.id).forEach(function (v) {
        var existing = values(data, to.id).filter(function (t) { return t.name === v.name; })[0];
        v.dim = to.id;
        if (existing) mergeValue(data, v, existing);
      });
      redirect(data, from.id, to.id);
      data.dims.splice(data.dims.indexOf(from), 1);
    } else mergeValue(data, from, to);
    data.items.forEach(function (a) { a.tags = migrate(data, a.tags); });
    Object.keys(data.styles).forEach(function (s) { data.styles[s] = resolve(data, data.styles[s]); });
  }
  function label(data, change) {
    var dim = change.type === 'dim', list = dim ? data.dims : data.values;
    var old = byId(list, change.id);
    if (change.target) return merge(data, old, byId(list, change.target), dim);
    var name = change.name.trim();
    if (!name || (!!old === !!change.create)) throw 'invalid';
    if (list.some(function (v) {
      return v !== old && v.name === name && (dim || v.dim === (old ? old.dim : change.dim));
    })) throw 'duplicate';
    if (old) old.name = name;
    else if (dim) list.push({ id: change.id, name: name, roles: ['custom'] });
    else {
      var roles = byId(data.dims, change.dim).roles;
      list.push({ id: change.id, name: name, dim: change.dim, role: roles.length === 1 ? roles[0] : 'manual' });
    }
  }
  function apply(data, change) {
    var next = copy(data);
    if (change.type === 'item') {
      var item = byId(next.items, change.item.id);
      if (change.create) {
        if (item) throw 'duplicate';
        next.items.unshift(copy(change.item));
      } else {
        if (!item) throw 'invalid';
        item.tags = change.item.tags.slice();
        if (!item.files) item.text = change.item.text;
      }
    } else if (change.type === 'remove') {
      var removed = byId(next.items, change.id);
      if (!removed) throw 'invalid';
      // 标签关系、句式和文件引用都在条目上。保留标签表和历次操作记录。
      next.items.splice(next.items.indexOf(removed), 1);
    } else if (change.type === 'pair') {
      var pair = change.items;
      if (pair.length !== 2 || pair[0].kind !== 'title' || pair[1].kind !== 'body' ||
          !pair[0].origin || !same(pair[0].origin, pair[1].origin)) throw 'invalid';
      // 目录一向按存入时间倒序。一次改动写成一版，整版一起核验。
      next.items = copy(pair).concat(next.items);
    } else if (change.type === 'dim' || change.type === 'tag') label(next, change);
    else throw 'invalid';
    if (!valid(next, next.version)) throw 'invalid';
    return next;
  }

  // 只比较本次修改依赖的内容。新增同名、合并范围和已移走的标签也在内。
  function snapshot(data, c, base) {
    var ids, dims = [], result = {};
    if (c.type === 'item' || c.type === 'remove') {
      var removing = c.type === 'remove', itemId = removing ? c.id : c.item.id;
      result.item = byId(data.items, itemId);
      if (result.item) result.selected = result.item.tags.map(function (id) {
        return (byId(data.values, id) || {}).name;
      });
      var original = byId(base.items, itemId);
      ids = unique((removing ? [] : c.item.tags).concat(original ? original.tags : []));
    } else if (c.type === 'pair') {
      ids = unique(c.items[0].tags.concat(c.items[1].tags));
    } else {
      var keys = [c.id, c.target].filter(Boolean);
      var dim = c.type === 'dim';
      var parent = c.dim || (byId(base.values, c.id) || {}).dim;
      if (dim) dims = keys;
      else dims = [parent];
      ids = dim ? [] : keys;
      if (c.target) {
        result.impact = impact(data, c.id, c.target);
        result.target = byId(dim ? data.dims : data.values, resolve(data, c.target));
      }
      else result.named = (dim ? data.dims : values(data, parent)).filter(function (v) { return v.name === c.name.trim(); });
    }
    result.tags = data.values.filter(function (v) {
      return ids.indexOf(v.id) >= 0 || (c.type === 'dim' && c.target && dims.indexOf(v.dim) >= 0);
    });
    result.tags.forEach(function (v) { dims.push(v.dim); });
    result.dims = data.dims.filter(function (d) { return dims.indexOf(d.id) >= 0; });
    return result;
  }
  function differences(base, current, change) {
    var before = snapshot(base, change, base), remote = snapshot(current, change, base);
    if (!same(before, remote)) return { before: before, remote: remote, draft: copy(change) };
    return null;
  }

  W.uid = uid;
  W.catalog = { media: media, slot: slot, initial: initial, copy: copy, same: same, valid: valid, byId: byId, values: values,
    resolve: resolve, migrate: migrate, candidates: candidates, filtered: filtered, mix: mix,
    phrase: phrase, validText: validText, impact: impact, apply: apply, differences: differences };
})();
