// 两次都执行真实的生成、换条、格式修复、抽样、扩库、复制和降权。只在第二轮使用积累库。
var assert = require('assert').strict, page = require('./workspace-app');
var price = '9573r', color = '潮汐灯塔蓝', promo = '售空不补', mark = [price,color,promo].join(' ');
var sample = '美到有种不在现实的虚幻', candidate = '突然想把这一刻收起来';
var violation = '# 同一个标题\n> ' + sample + '\n> ' + mark + '\n> 结束';
function plain(x) { return JSON.parse(JSON.stringify(x)); }
async function withLibrary(p) {
  var el = p.el, click = p.click;
  p.tabs[1].click();
  await p.later();
  click('add'); click('addType','title');
  el('entryName').value = mark;
  el('entryName').oninput();
  p.replies.push('{"color":["blue"],"style":["daily"]}');
  await p.tick(600);
  click('saveItem');
  await p.later();
  var item = p.items()[0];
  assert.equal(item.text,mark);
  assert.deepEqual(item.tags,['blue','daily']);
  click('tag','blue');
  click('mark',item.id);
  click('copyMarks');
  await p.later();
  click('detail',item.id);
  click('phrase');
  el('pattern').value = mark + ' {颜色}';
  click('savePhrase');
  await p.later();
  click('close');
  click('copyItem',item.id);
  await p.later();
  assert.deepEqual(p.clipboard,[mark,mark+' {颜色}']);
  click('match');
  p.box.Workspace.media.prepare = async function () {
    return {small:'data:image/jpeg;base64,' + Buffer.from(mark).toString('base64'),thumb:new Blob(['tiny'])};
  };
  p.replies.push('{"color":["blue"],"style":["daily"]}');
  el('queryFile').files = [{}];
  el('queryFile').onchange();
  await p.later();
  click('runQuery');
  assert.match(el('listing').innerHTML,/data-group="title"/);
  click('quitQuery');
  p.tabs[0].click();
  assert.equal(el('imageElements').value,'');
  assert.equal(p.requests.length,2);
  assert.equal(JSON.parse(p.requests[0].messages[1].content).text,mark);
  assert(Array.isArray(p.requests[1].messages[1].content));
}
async function round(populate) {
  var sampled = [], feedback = [], actual = [], writes, expansion;
  var p = page({beforeApp:function (box) {
    var E = box.EVOLVE, P = box.PromptEngine, pick = E.sample, expand = E.expand;
    E.sample = function (cat,n) {
      var rows = pick(cat,n);
      sampled.push([cat,n,plain(rows)]);
      return rows;
    };
    ['recordCopy','banCard'].forEach(function (name) {
      var call = E[name];
      E[name] = function () { feedback.push([name,Array.from(arguments)]); return call.apply(E,arguments); };
    });
    E.expand = function (key) { expansion = expand(key); return expansion; };
    ['buildPrompt','buildRegenerateMessages','buildFormatRepairMessages'].forEach(function (key) {
      var build = P[key];
      P[key] = function () { actual.push(key); return build.apply(P,arguments); };
    });
  }});
  var el = p.el, P = p.box.PromptEngine;
  var before = JSON.stringify(p.storage);
  if (populate) await withLibrary(p);
  else {
    p.tabs[1].click(); await p.later();
    assert.deepEqual(p.items(),[]);
    p.tabs[0].click();
  }
  var expected = JSON.parse(before);
  if (populate) expected['ssorcon.marks'] = JSON.stringify([{id:p.items()[0].id,at:1700000000000}]);
  assert.equal(JSON.stringify(p.storage),JSON.stringify(expected));
  assert.deepEqual([feedback,sampled,actual],[[],[],[]]);
  var start = p.requests.length;
  var facts = P.extractProductFacts('','','',''), provided = P.extractProductFacts('棕 49r','39r','蓝 19r','紫');
  assert.equal(facts.hasColor,false);
  assert.equal(facts.colorSource,'');
  assert.equal(provided.colorSource,'棕、蓝、紫');
  assert.deepEqual(plain(provided.prices),['39r']);
  assert.deepEqual(plain(facts.prices),[]);
  assert.deepEqual(plain(facts.promotions),[]);
  var issues = P.validateCopies(P.parseCopies(violation),facts,1);
  assert.equal(issues.length,2);
  assert.match(issues.join(' '),/未授权价格：9573r/);
  assert.match(issues.join(' '),/未授权促销信息：售空不补/);
  assert(!issues.join(' ').includes(color));
  p.replies.push('# 格式待修\n> 只有一行',violation);
  await el('genBtn').onclick();
  assert.match(p.card().innerHTML,/9573r 不是你资料/);
  assert.match(p.card().innerHTML,/资料里没有的促销信息/);
  assert.match(p.requests[start].messages[0].content,/不.*色名/);
  p.action('copy').onclick();
  await p.later();
  p.action('reduce').onclick();
  p.replies.push('# 换条待修\n> 一行',violation);
  await p.action('redo').onclick();
  assert.match(p.card().innerHTML,/资料里没有的促销信息/);
  p.replies.push(JSON.stringify([candidate,'只要859r','最后一批']));
  p.tick(0);
  await expansion;
  var requests = p.requests.slice(start);
  assert.deepEqual(actual,['buildPrompt','buildFormatRepairMessages','buildRegenerateMessages','buildFormatRepairMessages']);
  assert.equal(requests.length,5);
  assert.match(requests[4].messages[0].content,/风格词库扩充器/);
  [price,color,promo,Buffer.from(mark).toString('base64')].forEach(function (token) {
    assert(!JSON.stringify(requests).includes(token));
  });
  assert(sampled.length && sampled.some(function (entry) { return entry[2].includes(sample); }));
  assert.deepEqual(feedback.map(function (v) { return v[0]; }),['recordCopy','banCard']);
  writes = JSON.parse(p.storage.evolve_lib_v4);
  var entries = Object.values(writes.items).flat();
  assert(entries.some(function (item) { return item.copy > 0; }));
  assert(entries.some(function (item) { return item.dislike > 0; }));
  assert.deepEqual(entries.filter(function (it) { return it.tier === 'candidate'; }).map(function (it) { return it.payload; }),[candidate]);
  assert.deepEqual(p.logs,[]);
  return plain({requests:requests, facts:facts, provided:provided, sampled:sampled, writes:writes, feedback:feedback, issues:issues});
}
(async function () {
  var empty = await round(false), full = await round(true);
  assert.deepEqual(full,empty);
  console.log('workspace-isolation 通过，五次工坊请求、授权、抽样、候选和反馈一致');
})().catch(function (e) { console.error(e); process.exitCode = 1; });
