var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var context = {};
context.window = context;
vm.createContext(context);
['styles/common.js', 'styles/vivid.js', 'styles/daily.js', 'prompt.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
});

var engine = context.PromptEngine;
var common = context.COMMON;
var styles = context.STYLES;

function assertClean(value, label) {
  if (typeof value === 'string') {
    assert.strictEqual(engine.hasFactToken(value), false, label + ' 含事实词：' + value);
  } else if (value && typeof value === 'object') {
    Object.keys(value).forEach(function (key) { assertClean(value[key], label + '.' + key); });
  }
}

Object.keys(common).filter(function (key) { return key !== 'hooks'; }).forEach(function (key) {
  assertClean(common[key], 'COMMON.' + key);
});

function normalized(token) {
  return token.toLowerCase().replace(/\s+/g, '').replace(/🈚️?/g, '无');
}

assert.strictEqual(common.hooks.length, 25);
common.hooks.forEach(function (hook) {
  assert.ok(!/\d/.test(hook.say), '话术不应自带数字：' + hook.say);
  var allowed = hook.when.map(normalized);
  Object.keys(engine.FACT_PATTERNS).forEach(function (category) {
    var pattern = engine.FACT_PATTERNS[category];
    pattern.lastIndex = 0;
    (hook.say.match(pattern) || []).forEach(function (token) {
      assert.ok(allowed.indexOf(normalized(token)) !== -1, '话术含未声明的事实：' + token + ' / ' + hook.say);
    });
  });
});

var required = ['label', 'vibe', 'titlePatterns', 'formulas', 'signatures', 'palette',
  'persona', 'praise', 'emojiCombos', 'fewShots'];
assert.deepStrictEqual(Object.keys(styles).sort(), ['daily', 'vivid']);
Object.keys(styles).forEach(function (key) {
  var style = styles[key];
  required.forEach(function (field) {
    assert.ok(Object.prototype.hasOwnProperty.call(style, field), key + ' 缺少字段 ' + field);
  });
  assertClean(style, key);
  style.fewShots.forEach(function (sample) {
    assert.ok(sample.lines.length >= 3 && sample.lines.length <= 5, key + ' 样例行数：' + sample.title);
  });
});

console.log('library clean tests passed');
