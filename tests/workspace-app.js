// 让 app.js、词库和工作台在同一页运行。只替代浏览器节点、剪贴板和请求边界。
var assert = require('assert').strict, fs = require('fs'), vm = require('vm');
module.exports = function page(options) {
  options = options || {};
  var storage = { apiKey: 'fixture', count: '1' }, logs = [], requests = [], clipboard = [], replies = [], timers = [];
  var doc = {}, box = { document:doc, URL:URL, Blob:Blob, AbortController:AbortController,
    crypto:require('crypto').webcrypto, console:{}, isSecureContext:true,
    navigator:{userAgent:'fixture',clipboard:{writeText:async function (s) { clipboard.push(s); }}},
    setTimeout:function (fn,ms) { var t = {fn:fn,ms:ms}; timers.push(t); return t; },
    clearTimeout:function (t) { if (t) t.cancelled = true; },
    localStorage:{getItem:function (k) { return storage[k]; }, setItem:function (k,v) { storage[k] = v; },
      removeItem:function (k) { delete storage[k]; }},
    fetch:async function (url,o) {
      var body = JSON.parse(o.body);
      requests.push(body);
      var value = replies.shift();
      if (typeof value === 'function') value = await value(o.signal);
      if (value && value.ok != null) return value;
      return {ok:true,json:async function () { return {choices:[{message:{content:value}}]}; }};
    }
  };
  box.window = box;
  ['error','warn','info','debug','log'].forEach(function (k) {
    box.console[k] = function () { logs.push(Array.from(arguments).map(String)); };
  });
  var dom = require('./workspace-dom')(box,390), el = dom.el;
  var count = 0, radio = el('daily'), results = el('results'), children = [];
  doc.documentElement = el('root');
  doc.querySelector = function (s) { return s.includes('data-go') ? dom.buttons[1] : null; };
  var select = doc.querySelectorAll;
  radio.value = 'daily';
  doc.querySelectorAll = function (s) { return s === 'input[name="style"]' ? [radio] : select(s); };
  ['actionRow','imageStrip'].forEach(function (k) { el(k).classList = {add:function () {},remove:function () {}}; });
  Object.defineProperty(results,'innerHTML',{ set:function (s) { this.html = s; children = []; },get:function () { return this.html; }});
  results.appendChild = function (node) { children.push(node); };
  results.insertBefore = function (node) { children.unshift(node); };
  results.contains = function (node) { return children.includes(node); };
  results.replaceChild = function (node,old) { children[children.indexOf(old)] = node; };
  results.removeChild = function (node) { children.splice(children.indexOf(node),1); };
  results.querySelectorAll = function (s) { return children.filter(function (n) { return '.' + n.className === s; }); };
  results.querySelector = function (s) { return s === '.callout' ? results.querySelectorAll(s)[0] : el(s); };
  doc.createElement = function () {
    var node = el('node-' + ++count);
    node.querySelector = function (s) {
      if (s === '.error' || s === '.card-issues') return null;
      if (s.startsWith('[data-action=')) assert(node.innerHTML.includes(s.slice(1,-1)));
      var button = el(node.id + s);
      button.querySelector = function (sub) { return el(button.id + sub); };
      return button;
    };
    node.insertBefore = node.appendChild;
    return node;
  };
  function card(i) { return results.querySelectorAll('.copy-card')[i || 0]; }
  function action(key,i) { return card(i).querySelector('[data-action="' + key + '"]'); }
  function click(key,id,part) {
    if (!part) return dom.click(key,id);
    var b = el('button-' + key);
    b.dataset = {do:key,id:id};
    b.closest = function (s) { return s === '[data-part]' ? {dataset:{part:part}} : b; };
    el('sheet').click({target:b});
  }
  var page = { box:box, el:el, click:click, card:card, action:action, radio:radio, tabs:dom.buttons,
    storage:storage, logs:logs, requests:requests, replies:replies, clipboard:clipboard, reports:[],
    later:function () { return new Promise(setImmediate); },
    tick:function (ms) {
      var t = timers.find(function (t) { return t.ms === ms && !t.cancelled; });
      assert(t,'未安排 ' + ms + 'ms 定时器');
      t.cancelled = true;
      return t.fn();
    } };
  vm.createContext(box);
  vm.runInContext('Math.random = function () { return 0; }; Date.now = function () { return 1700000000000; };',box);
  for (var match of fs.readFileSync('index.html','utf8').matchAll(/<script src="([^"?]+)\?v=/g)) {
    var path = match[1];
    if (path === 'auth.js') continue;
    if (path === 'app.js') {
      var S = box.Workspace.sync, create = S.client;
      page.store = S.memory(null,options.intercept);
      page.otherClient = function () { return create(page.store); };
      S.memory = function () { return page.store; };
      S.client = function (store,notify) {
        return page.sync = create(store,function (r) { page.reports.push(r); notify(r); },0);
      };
      if (options.beforeApp) options.beforeApp(box);
    }
    vm.runInContext(fs.readFileSync(path,'utf8'),box,{filename:path});
  }
  page.items = function () { return JSON.parse(JSON.stringify(page.sync.current().items)); };
  return page;
};
