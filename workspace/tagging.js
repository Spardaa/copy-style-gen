(function () {
  'use strict';
  var W = window.Workspace, C = W.catalog;
  // 手选的值和动过的维度分开记。撤掉自动标签时也保留用户明确的取消。
  function draft(data, request, changed) {
    var revision = 0, timer, closed = false;
    var d = { text: '', manual: [], automatic: [], touched: [], status: 'empty', error: null };
    function update(status, error) {
      d.status = status;
      d.error = error || null;
      changed(d);
    }
    function invalidate() {
      clearTimeout(timer);
      revision++;
      d.automatic = [];
    }
    d.selected = function () { return C.migrate(data, d.manual.concat(d.automatic)); };
    d.fill = function (ids) {
      d.automatic = ids.filter(function (id) {
        var v = C.byId(data.values, id);
        return v && d.manual.indexOf(id) < 0 && d.touched.indexOf(v.dim) < 0;
      });
    };
    d.toggle = function (id) {
      var v = C.byId(data.values, id);
      if (!v) return;
      if (d.touched.indexOf(v.dim) < 0) d.touched.push(v.dim);
      var selected = d.selected().indexOf(id) !== -1;
      d.manual = d.manual.filter(function (k) { return k !== id; });
      d.automatic = d.automatic.filter(function (k) { return k !== id; });
      if (!selected) d.manual.push(id);
      changed(d);
    };
    d.undo = function () {
      d.automatic.forEach(function (id) {
        var v = C.byId(data.values, id);
        if (d.touched.indexOf(v.dim) < 0) d.touched.push(v.dim);
      });
      d.automatic = [];
      changed(d);
    };
    d.recognize = async function () {
      if (closed || (!d.picture && !d.text.trim())) return;
      invalidate();
      var ticket = revision, candidates = C.candidates(data);
      update('tagging');
      try {
        var engine = window.PromptEngine;
        var raw = await request(d.picture ? engine.buildPhotoTagMessages(d.picture, candidates) :
          engine.buildTagMessages(d.text, candidates), !!d.picture);
        if (ticket !== revision || closed) return;
        var ids = window.PromptEngine.parseTags(raw, candidates);
        d.fill(ids);
        update('editable');
      } catch (e) {
        if (ticket !== revision || closed) return;
        var code = ['config','timeout','http','network','empty','parse','service'].indexOf(e) >= 0 ? e : 'service';
        update('failed', code);
      }
    };
    d.photo = function (url) {
      invalidate();
      d.text = '';
      d.picture = url || '';
      if (url) return d.recognize();
      update('empty');
    };
    d.input = function (text) {
      invalidate();
      d.text = text;
      update(text.trim() ? 'tagging' : 'empty');
      if (text.trim()) timer = setTimeout(d.recognize, 600);
    };
    d.remap = function (next) {
      if (C.same([data.dims, data.values], [next.dims, next.values])) return false;
      invalidate();
      data = next;
      d.manual = C.migrate(next, d.manual).filter(function (id) { return C.byId(next.values, id); });
      d.touched = C.migrate(next, d.touched);
      return true;
    };
    d.reconcile = function (next) {
      if (!d.remap(next)) return;
      if (d.status === 'manual') d.manualMode();
      else if (d.picture) d.recognize();
      else d.input(d.text);
    };
    d.manualMode = function () { invalidate(); update('manual'); };
    d.close = function () { closed = true; d.picture = null; invalidate(); };
    return d;
  }
  W.draft = draft;
})();
