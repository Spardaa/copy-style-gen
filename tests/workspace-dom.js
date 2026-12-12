// 用原页面的 click 委托和抽屉节点跑流程。这里不模拟排版和媒体解码。
module.exports = function workspaceDom(box, width) {
  var doc = box.document, original = doc.getElementById, select = doc.querySelectorAll;
  var nodes = {}, events = {}, buttons = [el('studioTab'),el('libraryTab')];
  function el(id) {
    if (nodes[id]) return nodes[id];
    var n = nodes[id] = original && original(id) || {};
    n.style = n.style || {};
    n.id = id;
    n.dataset = {};
    n.childNodes = [];
    n.value = '';
    n.innerHTML = '';
    n.getClientRects = function () { return [1]; };
    n.insertAdjacentHTML = function (_, v) { this.innerHTML += v; };
    n.addEventListener = function (key, fn) { this[key] = fn; };
    n.setAttribute = n.setAttribute || function (key,v) { this[key] = v; };
    n.removeAttribute = n.removeAttribute || function (key) { delete this[key]; };
    n.focus = function () { doc.activeElement = this; };
    n.querySelector = function (s) {
      if (s === '#byteProgress' && !this.innerHTML.includes('id="byteProgress"')) return null;
      if (s === 'video') return null;
      return el(s);
    };
    n.querySelectorAll = function () { return []; };
    n.contains = function () { return true; };
    n.closest = function () { return this; };
    n.appendChild = function (node) { node.parentNode = this; this.childNodes.push(node); };
    return n;
  }
  buttons[0].dataset.go = 'studio';
  buttons[1].dataset.go = 'library';
  buttons[1].getBoundingClientRect = function () {
    return width === 390 ? {right:374,bottom:182} : {right:421,bottom:69};
  };
  el('.drawer-card').offsetWidth = Math.min(540,width);
  el('settingsModal').hidden = el('library').hidden = el('sheet').hidden = true;
  el('listing').firstChild = el('grid');
  el('imagePick').querySelector('svg').outerHTML = '<svg></svg>';
  doc.getElementById = el;
  doc.querySelector = doc.querySelector || el;
  doc.querySelectorAll = function (s) { return s === '.modules [data-go]' ? buttons : select ? select(s) : []; };
  doc.body = doc.body || el('body');
  doc.body.style.overflow = '';
  doc.body.setAttribute = function (k,v) { this[k] = v; };
  doc.scrollingElement = {scrollTop:0};
  doc.addEventListener = doc.addEventListener || function (k,f) { events[k] = f; };
  box.innerWidth = width;
  box.addEventListener = function (k,f) { (events[k] || (events[k] = [])).push(f); };
  box.removeEventListener = function (k,f) { events[k] = events[k].filter(function (fn) { return fn !== f; }); };
  function click(act,id) {
    var target = el('button-' + act);
    target.dataset = {do:act,id:id || ''};
    (el('sheet').hidden ? el('library') : el('sheet')).click({target:target});
  }
  return { el:el, click:click, buttons:buttons };
};
