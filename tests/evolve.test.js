var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var storageKey = 'evolve_lib_v4';
var formulasKey = 'style.vivid.formulas';
var formulaSig = '就这个X爽';

function loadEvolve(storage, options) {
  options = options || {};
  var context = {
    localStorage: {
      getItem: function (key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
      setItem: function (key, value) {
        if (options.failWrite) throw new Error('storage unavailable');
        storage[key] = String(value);
      },
      removeItem: function (key) { delete storage[key]; }
    }
  };
  context.window = context;
  vm.createContext(context);
  ['styles/common.js', 'styles/vivid.js', 'styles/daily.js', 'evolve.js'].forEach(function (file) {
    var code = fs.readFileSync(path.join(root, file), 'utf8');
    if (file === 'evolve.js') {
      code = code.replace(/\}\)\(\);\s*$/, 'window.expandOneForTest = expandOne;})();');
    }
    vm.runInContext(code, context, { filename: file });
  });
  return context;
}

function inspectedItem(evolve, catKey, sig) {
  var category = evolve.inspect().categories.filter(function (entry) { return entry.catKey === catKey; })[0];
  assert.ok(category, '词库中应存在类别 ' + catKey);
  var item = category.items.filter(function (entry) { return entry.sig === sig; })[0];
  assert.ok(item, '类别中应存在词条 ' + sig);
  return item;
}

var storage = {};
var context = loadEvolve(storage);
var evolve = context.EVOLVE;
assert.deepStrictEqual(Object.keys(context.STYLES).sort(), ['daily', 'vivid']);
assert.deepStrictEqual(Object.keys(storage), [storageKey]);
assert.strictEqual(JSON.parse(storage[storageKey]).version, 4);

var categories = evolve.stats().categories;
var catKeys = Object.keys(categories);
assert.strictEqual(catKeys.length, 19);
assert.ok(catKeys.every(function (catKey) { return catKey.indexOf('sakura') === -1 && catKey.indexOf('ssorcon') === -1; }));
var seedCounts = {
  'common.sharedFormulas': 26, 'common.sharedVocab': 44, 'common.homophones': 44,
  'style.vivid.formulas': 10, 'style.vivid.signatures': 10, 'style.vivid.titlePatterns': 20,
  'style.vivid.praise': 13, 'style.vivid.persona': 13, 'style.vivid.emojiCombos': 18,
  'style.vivid.fewShots': 19, 'style.vivid.palette': 35,
  'style.daily.formulas': 10, 'style.daily.signatures': 10, 'style.daily.titlePatterns': 16,
  'style.daily.praise': 7, 'style.daily.persona': 12, 'style.daily.emojiCombos': 13,
  'style.daily.fewShots': 18, 'style.daily.palette': 25
};
assert.deepStrictEqual(catKeys.sort(), Object.keys(seedCounts).sort());
Object.keys(seedCounts).forEach(function (key) {
  assert.strictEqual(categories[key].seed, seedCounts[key], key);
  assert.strictEqual(categories[key].total, seedCounts[key], key);
});
assert.strictEqual(catKeys.reduce(function (total, catKey) { return total + categories[catKey].total; }, 0), 363);

var orphanKey = 'style.sakura_blue.formulas';
var validKey = 'common.sharedVocab';
var savedSig = '已保存的词条！带标点';
var savedItems = {};
savedItems[orphanKey] = [{ payload: { tpl: '旧句式X', ex: '旧句式示例' }, tier: 'seed' }];
savedItems[validKey] = [{ payload: savedSig, tier: 'active', copy: 4 }];
var savedStorage = {};
savedStorage[storageKey] = JSON.stringify({ version: 4, items: savedItems });
var restored = loadEvolve(savedStorage).EVOLVE;
var restoredCatKeys = restored.inspect().categories.map(function (category) { return category.catKey; });
assert.strictEqual(restoredCatKeys.indexOf(orphanKey), -1);
assert.strictEqual(inspectedItem(restored, validKey, savedSig).copy, 4);
restored.sample(validKey, 1);
restored.recordCopy('已保存的词条');
assert.strictEqual(inspectedItem(restored, validKey, savedSig).copy, 5);

var copy = '就这个定轴爽了！！！！';
evolve.sample(formulasKey, 12);
evolve.recordCopy(copy);
assert.strictEqual(inspectedItem(evolve, formulasKey, formulaSig).copy, 1);
assert.strictEqual(inspectedItem(evolve, formulasKey, 'X简直要溢出屏了').copy, 0);

evolve.banCard(copy);
assert.strictEqual(inspectedItem(evolve, formulasKey, formulaSig).dislike, 1);
assert.strictEqual(evolve.inspect().blacklist.length, 0);
evolve.banCard(copy);
assert.ok(evolve.inspect().blacklist.indexOf(formulaSig) !== -1);

var fragmentMatch = loadEvolve({}).EVOLVE;
fragmentMatch.sample(formulasKey, 12);
// 使用不同的填词，避免示例原句命中而掩盖模板归因回归。
var differentCopy = '就这个新花纹爽了！！！！';
fragmentMatch.recordCopy(differentCopy);
assert.strictEqual(inspectedItem(fragmentMatch, formulasKey, formulaSig).copy, 1);
fragmentMatch.banCard(differentCopy);
assert.strictEqual(inspectedItem(fragmentMatch, formulasKey, formulaSig).dislike, 1);

var legacyStorage = { evolve_lib_v1: '{}', evolve_lib_v2: '{}', evolve_lib_v3: '{}' };
loadEvolve(legacyStorage);
assert.deepStrictEqual(Object.keys(legacyStorage), [storageKey]);
assert.strictEqual(JSON.parse(legacyStorage[storageKey]).version, 4);
legacyStorage.evolve_lib_v1 = '{}';
legacyStorage.evolve_lib_v2 = '{}';
legacyStorage.evolve_lib_v3 = '{}';
loadEvolve(legacyStorage);
assert.deepStrictEqual(Object.keys(legacyStorage), [storageKey]);

var pendingStorage = { evolve_lib_v1: '{}', evolve_lib_v2: '{}', evolve_lib_v3: '{}' };
var storageOptions = { failWrite: true };
var pending = loadEvolve(pendingStorage, storageOptions).EVOLVE;
assert.deepStrictEqual(Object.keys(pendingStorage), ['evolve_lib_v1', 'evolve_lib_v2', 'evolve_lib_v3']);
storageOptions.failWrite = false;
pending.bumpEpoch();
assert.deepStrictEqual(Object.keys(pendingStorage), [storageKey]);
assert.strictEqual(JSON.parse(pendingStorage[storageKey]).epoch, 1);

function loadPrompt(context) {
  vm.runInContext(fs.readFileSync(path.join(root, 'prompt.js'), 'utf8'), context, { filename: 'prompt.js' });
}

function testSampleGuard() {
  var categories = {};
  categories[validKey] = [
    { payload: '清仓捡漏', tier: 'seed' },
    { payload: '最后一批', tier: 'active' },
    { payload: '29三副任选', tier: 'candidate' },
    { payload: '雨夜心情', tier: 'active' }
  ];
  categories[formulasKey] = [{ payload: { tpl: '披着X而来', ex: '定轴' }, tier: 'seed' }];
  categories['common.homophones'] = [{ payload: { w: '莓', m: '今天清仓' }, tier: 'active' }];
  categories['style.vivid.fewShots'] = [
    { payload: { title: '不要错过', lines: ['不磨眼', '第二行', '第三行'] }, tier: 'candidate' }
  ];
  var storage = {};
  storage[storageKey] = JSON.stringify({ version: 4, items: categories });
  var context = loadEvolve(storage);
  var evolve = context.EVOLVE;
  assert.strictEqual(context.PromptEngine, undefined);
  assert.strictEqual(evolve.isCleanText('定轴'), false, '未加载提示词引擎时用原本的检查');
  assert.strictEqual(evolve.isCleanText('19元的X'), true, '调用时才切换到共享事实规则');
  loadPrompt(context);
  assert.strictEqual(evolve.isCleanText('19元的X'), false);
  assert.strictEqual(evolve.isCleanText('紫贝壳'), true);
  assert.deepStrictEqual(Array.from(evolve.sample(validKey, 10)), ['雨夜心情']);
  [formulasKey, 'common.homophones', 'style.vivid.fewShots'].forEach(function (key) {
    assert.deepStrictEqual(Array.from(evolve.sample(key, 10)), [], key);
  });
  ['清仓捡漏', '最后一批', '29三副任选'].forEach(function (sig) {
    assert.strictEqual(inspectedItem(evolve, validKey, sig).shown, 0);
  });
  assert.deepStrictEqual(JSON.parse(storage[storageKey]).items[formulasKey], categories[formulasKey]);
}

async function testCandidateGuard() {
  var context = loadEvolve({});
  loadPrompt(context);
  context.callLLM = async function () {
    return JSON.stringify([
      { tpl: '19元的X', ex: '上眼太会了' },
      { tpl: 'X把我迷住了', ex: '29三副任选' },
      { tpl: '被X美懵了', ex: '被这眼神美懵了' }
    ]);
  };
  await context.EVOLVE.expand('vivid');
  var contextSamples = context.EVOLVE.inspect().categories.find(function (category) {
    return category.catKey === formulasKey;
  });
  assert.deepStrictEqual(Array.from(contextSamples.items.filter(function (item) {
    return item.tier === 'candidate';
  }), function (item) { return item.sig; }), ['被X美懵了']);

  context.callLLM = async function () {
    return JSON.stringify(['19元的X', '一眼坠进旧梦']);
  };
  await context.expandOneForTest(validKey, 'sharedVocab', 'string');
  assert.strictEqual(context.EVOLVE.stats().categories[validKey].candidate, 1);
  assert.strictEqual(inspectedItem(context.EVOLVE, validKey, '一眼坠进旧梦').tier, 'candidate');

}

testSampleGuard();
testCandidateGuard().then(function () {
  console.log('evolve tests passed');
}).catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
