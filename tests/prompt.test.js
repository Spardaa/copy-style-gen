var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var context = { window: {}, console: console };
context.window = context;
vm.createContext(context);

['styles/common.js', 'styles/vivid.js', 'styles/daily.js', 'prompt.js'].forEach(function (file) {
  var code = fs.readFileSync(path.join(root, file), 'utf8');
  if (file === 'prompt.js') {
    code = code.replace(/\}\)\(\);\s*$/, 'window.normalizeFactForTest = normalizeFact;\n})();');
  }
  vm.runInContext(code, context, { filename: file });
});

var engine = context.PromptEngine;


function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function validate(lines, facts) {
  return Array.from(engine.validateCopies([{ title: '测试', lines: lines }], facts, 1));
}

function factMatches(text, category) {
  var pattern = engine.FACT_PATTERNS[category];
  pattern.lastIndex = 0;
  return Array.from(text.match(pattern) || []);
}

function hookBlock(system) {
  var start = system.indexOf('# 可用话术钩');
  return start === -1 ? '' : system.slice(start, system.indexOf('# 写作要求', start)).trim();
}

function testFactTokens() {
  var prices = [
    ['19r', '19r'], ['29r', '29r'], ['💰19r', '💰19'], ['19元', '19元'],
    ['19一副', '19一副'], ['29三副任选', '29三副'], ['69十副任选', '69十副'],
    ['29拿下三副', '29拿下三副'], ['29元一副', '29元一副'],
    ['29元拿下三副', '29元拿下三副'], ['原价59r', '59r'], ['29💰', '29💰'],
    ['三副29', '三副29'], ['三副 29', '三副 29'], ['一副只要29', '一副只要29'], ['三副任选69', '三副任选69'],
    ['两副到手59', '两副到手59'], ['29.9米', '29.9米'], ['二十九块', '二十九块'], ['十九元', '十九元'],
    ['一百二十元', '一百二十元'], ['两百块', '两百块'], ['九块九', '九块九'],
    ['10副29', '10副29'], ['9块9', '9块9'], ['29元3副', '29元3副'], ['29 3副', '29 3副'], ['29r三副', '29r三副']
  ];
  prices.forEach(function (sample) {
    assert.deepStrictEqual(factMatches(sample[0], 'prices'), [sample[1]], sample[0]);
    assert.strictEqual(engine.hasFactToken(sample[0]), true, sample[0]);
  });
  ['这一副', '三副任选', '19天', '一副眼镜', '第19回', '两副500度', '一副2种戴法', '一副12小时', '第2副免运费',
    '一块带出门', '一块一起', '两块钱', '十片装', '一盒三副',
    '三副6枚', '两副3号色', '三副2组', '十米开外', '二十米', '10副', '两副'].forEach(function (sample) {
    assert.deepStrictEqual(factMatches(sample, 'prices'), [], sample);
    assert.strictEqual(engine.hasFactToken(sample), false, sample);
  });
  assert.strictEqual(context.normalizeFactForTest('手慢🈚'), context.normalizeFactForTest('手慢无'));
  assert.strictEqual(context.normalizeFactForTest('手慢🈚️'), context.normalizeFactForTest('手慢无'));
  var facts = engine.extractProductFacts('', '手慢无');
  assert.deepStrictEqual(validate(['手慢🈚', '手慢🈚️', '第三行'], facts), []);
}

function testInputModes() {
  var past = '# 翡翠绿太绝了\n> 14.5mm 半年抛\n> 29r最后一批';
  var pastStart = '# 本次产品资料\n\n# 同款产品的过往文案（同一款美瞳上一篇帖子的文案）\n' +
    '用途：理解并继承文案中明确表达的产品内容；只继承产品信息，语气、标题、句式不要照抄，语气由上方风格档决定。\n';
  var pastOnly = engine.buildPrompt({ style: 'vivid', count: 5, pastCopies: past, keywords: '   ' });
  assert.strictEqual(pastOnly.inputMode, 'past_only');
  assert.deepStrictEqual(Array.from(pastOnly.facts.prices), ['29r']);
  assert.deepStrictEqual(Array.from(pastOnly.facts.diameters), ['14.5mm']);
  assert.deepStrictEqual(Array.from(pastOnly.facts.cycles), ['半年抛']);
  assert.strictEqual(pastOnly.facts.hasColor, true);
  assert.strictEqual(pastOnly.messages[1].content, pastStart + '<past_copy_data>\n' + past +
    '\n</past_copy_data>\n根据上方同款过往文案提取产品信息，按所选风格重新创作 5 条文案。');

  var descriptive = '像雨夜玻璃一样通透，外圈柔和，上眼是清冷又破碎的氛围感。';
  var descriptiveOnly = engine.buildPrompt({ pastCopies: descriptive, count: 3 });
  assert.strictEqual(descriptiveOnly.inputMode, 'past_only');
  assert.strictEqual(descriptiveOnly.facts.source, '');
  assert.strictEqual(descriptiveOnly.messages[1].content, pastStart + '<past_copy_data>\n' + descriptive +
    '\n</past_copy_data>\n根据上方同款过往文案提取产品信息，按所选风格重新创作 3 条文案。');
  assert.strictEqual(engine.extractProductFacts('', '深瞳显白 原相机出片').hasColor, false);
  assert.strictEqual(engine.extractProductFacts('', '奶凶暗黑感 氛围很绝').hasColor, false);

  var built = engine.buildPrompt({ style: 'vivid', count: 99, keywords: '翡翠绿 29r' });
  assert.strictEqual(built.count, 10, '生成数量必须限制到 1～10');
  assert.strictEqual(built.inputMode, 'keywords_only');
  assert.ok(built.messages[0].content.includes('每条只负责一个主角度'));
  assert.strictEqual(built.messages[1].content, '# 本次产品资料\n关键词：翡翠绿 29r\n按上述风格档生成 10 条文案。');
  assert.strictEqual(engine.buildPrompt({ pastCopies: past, fixedFacts: '定轴' }).inputMode, 'past_and_keywords');
  assert.strictEqual(engine.buildPrompt({ pastCopies: past, imageElements: '紫贝壳' }).inputMode, 'past_and_keywords');
}

function testEmptyPrompt() {
  ['vivid', 'daily'].forEach(function (style) {
    for (var i = 0; i < 12; i++) {
      var built = engine.buildPrompt({ style: style, count: 3 });
      var system = built.messages[0].content;
      assert.strictEqual(built.inputMode, 'empty');
      assert.strictEqual(built.messages.length, 2);
      built.messages.forEach(function (message) {
        assert.ok(!/[\[\]]|严禁|不许|拿不准|用户已给/.test(message.content), style + ' ' + message.role);
        Object.keys(engine.FACT_PATTERNS).forEach(function (category) {
          assert.deepStrictEqual(factMatches(message.content, category), [], style + ' ' + message.role + ' ' + category);
        });
      });
      assert.ok(system.includes('# 写作要求') && system.includes('不替产品起色名'));
      assert.ok(!hookBlock(system));
      assert.ok(!system.includes('同色系氛围色词'));
      assert.ok(system.includes('emoji 配色：使用与风格相符的中性情绪 emoji'));
      assert.strictEqual(built.messages[1].content,
        '# 本次产品资料\n这次资料比较少：重点写人设、氛围和上眼情绪，按所选风格直接生成 3 条文案。');
    }
  });
  assert.ok(!engine.buildPrompt({ count: 10 }).messages[0].content.includes('融瞳'));
  ['vivid', 'daily', 'unknown', 'toString'].forEach(function (style) {
    var chosen = style === 'daily' ? 'daily' : 'vivid';
    var system = engine.buildPrompt({ style: style, keywords: '定轴' }).messages[0].content;
    assert.ok(system.includes('# 本次风格档：' + context.STYLES[chosen].label + '\n'));
  });
}

function testPromptStructure() {
  var built = engine.buildPrompt({ style: 'vivid', count: 3, keywords: '紫贝壳 19r' });
  var system = built.messages[0].content;
  var sections = ['# 角色', '# 笔记结构', '# 标点与 emoji', '# 通用句式与网感词',
    '# 本次风格档：', '氛围定位：', '## 该风格偏好句式', '## 该风格口头禅',
    '## 可用素材', '## 标题参考模板', '# 该风格真实样例', '# 可用话术钩',
    '# 写作要求', '# 本次内容角度', '# 输出契约'];
  var previous = -1;
  sections.forEach(function (section) {
    var at = system.indexOf(section);
    assert.ok(at > previous, section);
    previous = at;
  });
  assert.ok(system.includes(context.COMMON.outputContract));
  assert.ok(system.endsWith('必须恰好输出 3 条，最后一条之后不要输出任何内容。'));
  var fewShots = system.slice(system.indexOf('# 该风格真实样例'), system.indexOf('# 可用话术钩')).trim();
  assert.strictEqual((fewShots.match(/^# /gm) || []).length - 1, 6);
  ['通用句式：', '通用网感词：', '通用谐音卖萌：'].forEach(function (label, i) {
    var line = system.split('\n').find(function (entry) { return entry.startsWith(label); });
    assert.strictEqual(line.slice(label.length).split(i === 2 ? '；' : '、').length, [10, 14, 12][i]);
  });
}

function testLayeringAndNegation() {
  var past = '129r最后一批！！手慢无🥲';
  var keywords = '29r 清仓';
  var built = engine.buildPrompt({ pastCopies: past, keywords: keywords });
  assert.strictEqual(built.inputMode, 'past_and_keywords');
  assert.deepStrictEqual(Array.from(built.facts.prices), ['29r']);
  assert.deepStrictEqual(Array.from(built.facts.promotions), ['清仓']);
  assert.strictEqual(built.facts.source, '29r 清仓');
  assert.strictEqual(built.facts.rawSource, keywords + '\n' + past + '\n');
  assert.strictEqual(built.facts.pastForPrompt, '', '过往文案只剩未授权事实和标点时整行去掉');
  assert.ok(built.messages[1].content.includes('<past_copy_data>\n\n</past_copy_data>'));
  assert.ok(built.messages[1].content.endsWith('综合过往文案与本次资料，按所选风格生成 1 条文案；冲突信息以关键词为准。'));
  assert.deepStrictEqual(plain(built.facts.layers.keywords.promotions), ['清仓']);
  assert.deepStrictEqual(plain(built.facts.layers.past.promotions), ['最后一批', '手慢无']);
  var descriptive = engine.buildPrompt({ pastCopies: '棕色 14.2mm 39r', keywords: '本次价格29r，最后一批' });
  assert.deepStrictEqual(Array.from(descriptive.facts.prices), ['29r']);
  assert.deepStrictEqual(Array.from(descriptive.facts.diameters), ['14.2mm']);

  var negated = engine.buildPrompt({ keywords: '不要清仓，不是定轴' });
  assert.deepStrictEqual(Array.from(negated.facts.promotions), []);
  assert.deepStrictEqual(Array.from(negated.facts.axis), []);
  assert.deepStrictEqual(Array.from(negated.facts.negated).sort(), ['定轴', '清仓']);
  assert.ok(!hookBlock(negated.messages[0].content));
  assert.ok(negated.messages[1].content.includes('关键词：不要清仓，不是定轴'));
  assert.deepStrictEqual(validate(['清仓', '二', '三'], negated.facts), ['第 1 条出现未授权促销信息：清仓']);

  ['不', '不是', '别', '勿', '没', '没有', '未', '非', '无', '暂无', '毫无', '不再', '不要', '不用', '无需', '不打算', '不考虑']
    .forEach(function (word) {
      var result = engine.extractProductFacts('', word + ' 「， 清仓');
      assert.deepStrictEqual(Array.from(result.promotions), [], word);
      assert.deepStrictEqual(Array.from(result.negated), ['清仓'], word);
    });
  var preserved = engine.extractProductFacts('', '非定轴 无度数 无滤镜 不磨眼');
  assert.deepStrictEqual(Array.from(preserved.negated), []);
  assert.deepStrictEqual(Array.from(preserved.axis), ['非定轴']);
  assert.deepStrictEqual(Array.from(preserved.degrees), ['无度数']);
  assert.deepStrictEqual(Array.from(preserved.claims), ['无滤镜', '不磨眼']);
  var noStock = engine.extractProductFacts('', '暂无现货，等补货');
  assert.deepStrictEqual(Array.from(noStock.promotions), [], '「暂无现货」不算授权');
  assert.deepStrictEqual(Array.from(noStock.negated), ['现货']);
  assert.deepStrictEqual(Array.from(engine.extractProductFacts('', '毫无舒适感').claims), []);
  var intact = engine.extractProductFacts('', '无感舒适 无损显白 无滤镜实拍');
  assert.deepStrictEqual(Array.from(intact.negated), [], '「无感」「无损」是完整的词，不算否定');
  assert.deepStrictEqual(Array.from(intact.claims), ['舒适', '显白', '无滤镜', '实拍']);
  var rejected = engine.extractProductFacts('手慢无', '不要手慢🈚️，别手慢无', '定轴');
  assert.strictEqual(rejected.pastForPrompt, '');
  assert.strictEqual(rejected.negated.length, 1);
  assert.deepStrictEqual(Array.from(rejected.promotions), []);
  var noFallback = engine.extractProductFacts('29r', '19r，不要19r');
  assert.deepStrictEqual(Array.from(noFallback.prices), []);
}

function testFixedAndImageMaterials() {
  var exactFixed = '  定轴  ';
  var supplemented = engine.buildPrompt({ fixedFacts: exactFixed, keywords: ' 19r ' });
  assert.deepStrictEqual(Array.from(supplemented.facts.axis), ['定轴']);
  assert.deepStrictEqual(Array.from(supplemented.facts.prices), ['19r']);
  assert.deepStrictEqual(plain(supplemented.facts.layers.fixed.axis), ['定轴']);
  assert.strictEqual(supplemented.facts.rawSource, ' 19r \n\n' + exactFixed);
  assert.strictEqual(supplemented.messages[1].content,
    '# 本次产品资料\n固定卖点（每款产品都成立）：' + exactFixed + '\n关键词： 19r \n按上述风格档生成 1 条文案。');
  assert.deepStrictEqual(Array.from(engine.extractProductFacts('', '不是定轴', '定轴').axis), []);
  var replaced = engine.buildPrompt({ fixedFacts: '29r', keywords: '19r' });
  assert.deepStrictEqual(Array.from(replaced.facts.prices), ['19r']);
  assert.ok(replaced.messages[1].content.includes('固定卖点（每款产品都成立）：29r'));
  assert.deepStrictEqual(validate(['29r', '二', '三'], replaced.facts), ['第 1 条出现未授权价格：29r']);
  assert.deepStrictEqual(Array.from(engine.extractProductFacts('29r', '', '19r').prices), ['29r']);

  var image = engine.buildPrompt({ imageElements: '紫贝壳 虹彩' });
  assert.strictEqual(image.inputMode, 'keywords_only');
  assert.strictEqual(image.facts.hasColor, true);
  assert.ok(image.facts.colorSource.includes('紫'));
  assert.ok(/^同色系氛围色词：.*紫/m.test(image.messages[0].content));
  assert.ok(image.messages[0].content.includes('和关键词冲突时以关键词为准'));
  assert.ok(image.messages[1].content.includes('图中元素：紫贝壳 虹彩'));
  var colors = engine.extractProductFacts('酒红', '翡翠绿', '金色', '紫贝壳 19r');
  ['酒红', '翡翠', '金色', '紫'].forEach(function (word) { assert.ok(colors.colorSource.includes(word)); });
  assert.deepStrictEqual(Array.from(colors.prices), []);
  assert.ok(!colors.rawSource.includes('紫贝壳'));
}

function testHooks() {
  var built = engine.buildPrompt({ keywords: '定轴 半年抛 14.2mm 19r 最后一批清仓 实拍' });
  var system = built.messages[0].content;
  var hooks = hookBlock(system);
  ['价格钩放在标题最前面，例如「19r！！X」', '最后一批！！！', '清仓', '定轴', 'Live实拍']
    .forEach(function (phrase) { assert.ok(hooks.includes(phrase), phrase); });
  ['{price}', '手慢无', '绝版', '下架', '原相机']
    .forEach(function (phrase) { assert.ok(!hooks.includes(phrase), phrase); });
  assert.ok(!system.includes('不替产品起色名'));

  var many = engine.buildPrompt({ keywords: '19一副 29三副任选' });
  assert.deepStrictEqual(Array.from(many.facts.prices), ['19一副', '29三副']);
  assert.ok(many.messages[0].content.includes('不要自己组合套餐'));
  assert.ok(!hookBlock(many.messages[0].content).includes('三连任选'));
  var custom = [
    { when: ['price'], say: '至少两个价格 {price}', minPrices: 2 },
    { when: ['贝壳花纹', 'price'], say: '{price} {price}' },
    { when: ['定轴'], say: '定轴' },
    { when: ['非定轴设计'], say: '非定轴设计' }
  ];
  var facts = engine.extractProductFacts('', '19r 贝壳花纹 非定轴设计');
  assert.deepStrictEqual(plain(engine.selectHooks(facts, custom)), [{ when: ['贝壳花纹', 'price'], say: '19r 19r' }]);
  assert.deepStrictEqual(plain(engine.selectHooks(many.facts, custom)), [{ when: ['price'], say: '至少两个价格 19一副' }]);
  assert.ok(hookBlock(engine.buildPrompt({ keywords: '手慢🈚' }).messages[0].content).includes('手慢无'));
}

var parsed = engine.parseCopies('# 标题1\n> 一\n> 二\n> 三\n# 标题2\n> 四\n> 五\n> 六');
assert.strictEqual(parsed.length, 2, '漏写 --- 时也应按标题拆成两条');

var unauthorized = engine.validateCopies([
  { title: '测试', lines: ['29r拿下', '14.5mm上眼', '半年抛', '最后一批'] }
], engine.extractProductFacts('', '翡翠绿'), 1);
assert.ok(unauthorized.some(function (x) { return x.indexOf('未授权价格') !== -1; }));
assert.ok(unauthorized.some(function (x) { return x.indexOf('未授权直径') !== -1; }));
assert.ok(unauthorized.some(function (x) { return x.indexOf('未授权抛型') !== -1; }));
assert.ok(unauthorized.some(function (x) { return x.indexOf('未授权促销') !== -1; }));

var claimIssue = engine.validateCopies([
  { title: '测试', lines: ['原相机实拍', '深瞳显色', '氛围拉满'] }
], engine.extractProductFacts('', '翡翠绿'), 1);
assert.ok(claimIssue.some(function (x) { return x.indexOf('未授权效果声明') !== -1; }));

var authorized = engine.validateCopies([
  { title: '测试', lines: ['29r拿下', '14.5mm上眼', '半年抛定轴', '最后一批'] }
], engine.extractProductFacts('', '定轴 翡翠绿 14.5mm 半年抛 29r 最后一批 深瞳显白'), 1);
assert.deepStrictEqual(Array.prototype.slice.call(authorized), []);

var grouped = engine.classifyIssues([
  '应输出 5 条，实际解析到 4 条',
  '第 1 条正文必须为 3～5 行',
  '第 2 条出现未授权价格：29r',
  '第 3 条与第 1 条标题重复'
]);
assert.strictEqual(grouped.format.length, 2);
assert.strictEqual(grouped.safety.length, 1);
assert.strictEqual(grouped.quality.length, 1);

var formatMessages = engine.buildFormatRepairMessages(
  '# 标题\n正文一\n正文二\n正文三',
  grouped.format,
  1
);
assert.strictEqual(formatMessages.length, 2, '格式修复应使用独立短提示词');
assert.ok(formatMessages[0].content.indexOf('纯文本格式整理器') !== -1);
assert.ok(formatMessages[0].content.indexOf('禁止润色、改写') !== -1);
assert.ok(formatMessages[1].content.indexOf('<draft>') !== -1);

var recoveryMessages = engine.buildEmptyRecoveryMessages(
  [{ role: 'system', content: '原系统提示' }, { role: 'user', content: '原任务' }],
  3,
  { finishReason: 'stop' }
);
assert.strictEqual(recoveryMessages.length, 3, '空响应恢复应保留原任务并追加审查指令');
assert.strictEqual(recoveryMessages[0].content, '原系统提示');
assert.ok(recoveryMessages[2].content.indexOf('恰好 3 条') !== -1);
assert.ok(recoveryMessages[2].content.indexOf('第一个字符必须是 #') !== -1);


var placeholders = validate(['[价格]', '第二行', '第三行'], engine.extractProductFacts('', '29r'));
assert.deepStrictEqual(placeholders, ['第 1 条错误输出了参考占位符']);
assert.deepStrictEqual(Array.from(engine.classifyIssues(placeholders).safety), placeholders);
assert.deepStrictEqual(validate(['【用户已给价格】', '第二行', '第三行']), ['第 1 条错误输出了参考占位符']);
assert.deepStrictEqual(validate(['平光', '非定轴', '第三行']), [
  '第 1 条出现未授权规格：非定轴', '第 1 条出现未授权度数：平光'
]);
var memes = [
  { meme: '有亿点心动', meaning: '表示很喜欢', usage: '这个氛围有亿点心动' },
  { meme: '老天奶', meaning: '表示惊叹', usage: '老天奶这也太好看了' }
];
var withMemes = engine.buildPrompt({ count: 3, memes: memes, memeOffset: 0 }).messages[0].content;
assert.ok(withMemes.indexOf('# 本次要融入的热梗') < withMemes.indexOf('# 输出契约'));
assert.ok(withMemes.includes('- 有亿点心动：表示很喜欢。用法示例：这个氛围有亿点心动'));
// 打开热梗后每条文案在「内容角度」里被指定一个梗，按顺序轮着分（实测让模型自己挑只有约四成文案会用梗）
assert.ok(/^1\. .+（这条必须融入的热梗：有亿点心动）$/m.test(withMemes));
assert.ok(/^2\. .+（这条必须融入的热梗：老天奶）$/m.test(withMemes));
assert.ok(/^3\. .+（这条必须融入的热梗：有亿点心动）$/m.test(withMemes));
assert.ok(withMemes.includes('这次要融入热梗：每条文案都带上给它指定的那个梗。'));
assert.ok(withMemes.includes('要出现这个梗的原词') && withMemes.includes('不要原句照抄'));
assert.ok(withMemes.includes('不得借梗编造价格、促销、规格、功效或佩戴感受'));
assert.ok(!withMemes.includes('不贴切就不用'), '规则不再把用梗写成可选');
// 每批的起点可指定；不指定就随机，多次生成能把取到的梗轮着用完
assert.strictEqual(engine.buildPrompt({ count: 1, memes: memes, memeOffset: 1 }).memeOffset, 1);
assert.ok(engine.buildPrompt({ count: 1, memes: memes, memeOffset: 1 }).messages[0].content.includes('（这条必须融入的热梗：老天奶）'));
var offsets = {};
for (var draw = 0; draw < 40; draw++) offsets[engine.buildPrompt({ count: 1, memes: memes }).memeOffset] = true;
assert.deepStrictEqual(Object.keys(offsets).sort(), ['0', '1']);
// 没有梗时没有这一节，角度后面也不指定梗
assert.ok(!engine.buildPrompt({ memes: [] }).messages[0].content.includes('热梗'));
assert.ok(!engine.buildPrompt({ memes: [{ meaning: '没有梗名' }] }).messages[0].content.includes('热梗'));
assert.ok(!engine.buildPrompt().messages[0].content.includes('热梗'));


var sceneList = [
  '早八通勤：赶时间出门，素颜或淡妆也要有气色，到公司也是精神的状态',
  '上课或学生党：教室、图书馆、赶课，近距离看也自然',
  '约会或见朋友：约会、聚会、见面的场合，想让眼神加分',
  '拍照出片：自拍、旅拍、演唱会或夜景灯光下',
  '妆容搭配：配什么妆容和色系，什么妆容衬得出它',
  '穿搭造型：和当天的穿衣风格怎么搭',
  '谁最适合：什么瞳色、什么肤色、什么样的人戴最好看',
  '连赶几个场合：上班、下班后的聚会，同一副怎么接得上',
  '什么情况值得入：什么样的人会反复戴它',
  '特定场合：面试、见家长、参加婚礼、过节、旅行'
];
var sceneRules = [
  '这次从实用场景出发：每条文案围绕「本次内容角度」里指定的那个真实戴用场景来写，谁、在什么时候、做什么事，它在这个场景里解决了什么、带来什么。',
  '像在分享自己的用法：什么时候戴、为什么这时候戴它、谁最适合，说清楚；好看点到为止，不再是主体。标题也从场景切入。',
  '佩戴感受只写资料里给了的：资料没提，就不写佩戴体验（闷不闷、干不干、舒不舒服、累不累、能戴多久）。场景和梗带出来的身体感受，只借来说心情和状态，不往眼睛和佩戴上落。从场合、搭配、人群、气色这些角度写它的用处。'
];
var sceneHeading = '# 本次内容角度（每条文案写指定的这个场景）';
var sceneOrder = '按序号一一对应：第 1 条文案写第 1 个场景，第 2 条写第 2 个，依次下去，不要调换顺序。';

function angleLines(built) {
  return built.messages[0].content.split('\n').filter(function (line) { return /^\d+\. /.test(line); });
}

function testSceneOffPreservesPrompt() {
  // 固定风格数据，让完整提示词的断言不受样例抽样影响。
  var fixture = { STYLES: { daily: { label: '日常风格', vibe: '淡妆出门' } } };
  fixture.window = fixture;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'prompt.js'), 'utf8'), fixture);
  var opts = {
    style: 'daily', count: 2, keywords: '淡妆 氛围感', memeOffset: 1,
    memes: [
      { meme: '好耶', meaning: '高兴', usage: '好耶，出门啦' },
      { meme: '太会了', meaning: '夸赞', usage: '搭得太会了' }
    ]
  };
  var legacySystem = [
    '# 角色', '你是顶级小红书/电商美瞳种草文案写手。', '',
    '# 笔记结构', '', '',
    '# 标点与 emoji', '', '', '',
    '# 通用句式与网感词', '通用句式：', '通用网感词：', '通用谐音卖萌：', '',
    '# 本次风格档：日常风格', '氛围定位：淡妆出门', '',
    '## 该风格偏好句式（叠加在通用句式之上，拉开本风格差异）', '（无）', '',
    '## 该风格口头禅', '', '',
    '## 可用素材', '人设/氛围：', '夸张赞美：', 'emoji 配色：使用与风格相符的中性情绪 emoji', '',
    '## 标题参考模板（体会节奏和情绪，不要逐字套用）', '', '',
    '# 该风格真实样例（体会语气和节奏；产品信息以本次资料为准，不要照抄样例里的具体描述）', '（无）', '',
    '# 写作要求',
    '产品信息以本次资料为准：资料里有的（颜色、花纹、价格、促销、规格、效果）放心写、写足、放在显眼的位置；没给的颜色和参数不提，也不解释为什么没提。',
    '语气笃定、敢夸，直接给成品；不写免责、提示核对、「以实物为准」这类话。',
    '样例里的角色名、品牌名、系列名只是语气参考，文案里不要出现；2 条之间标题、角度、卖点互不相同。',
    '这次的资料里没有颜色和花纹：写人设、氛围和上眼情绪，照样写得饱满；不替产品起色名、编花纹。',
    '这次要融入热梗：每条文案都带上给它指定的那个梗。', '',
    '# 本次内容角度（每条只负责一个主角度，禁止换词复述）',
    '1. 第一眼氛围冲击：不提具体颜色，用气质和情绪描述上眼感受（这条必须融入的热梗：太会了）',
    '2. 人设氛围：把这副美瞳写成一种具体人物气质（这条必须融入的热梗：好耶）', '',
    '# 本次要融入的热梗（联网取到的最近热梗，只借语气，不是产品事实）',
    '- 好耶：高兴。用法示例：好耶，出门啦',
    '- 太会了：夸赞。用法示例：搭得太会了',
    '每条文案必须带上「本次内容角度」里给它指定的那个梗：标题或正文里要出现这个梗的原词，自然融进语气里；想再带 1 个别的梗也可以，最多 2 个。',
    '用法示例只用来体会这个梗怎么说话，不要原句照抄，要结合这款产品重写。',
    '梗只借语气和氛围，不带来任何产品信息：不得借梗编造价格、促销、规格、功效或佩戴感受（舒不舒服、干不干、累不累、眼睛撑不撑），这些只写资料里有的；用法示例里的产品描述也不要照搬，产品信息仍然只以本次资料为准。', '',
    '# 输出契约', '', '必须恰好输出 2 条，最后一条之后不要输出任何内容。'
  ];
  var emptyFacts = { prices: [], diameters: [], cycles: [], axis: [], degrees: [], promotions: [], claims: [] };
  var expected = {
    messages: [
      { role: 'system', content: legacySystem.join('\n') },
      { role: 'user', content: '# 本次产品资料\n关键词：淡妆 氛围感\n按上述风格档生成 2 条文案。' }
    ],
    facts: Object.assign({
      rawSource: '淡妆 氛围感\n\n', colorSource: '', hasColor: false, negated: [],
      layers: { keywords: emptyFacts, past: emptyFacts, fixed: emptyFacts },
      source: '', pastForPrompt: ''
    }, emptyFacts),
    count: 2, inputMode: 'keywords_only', memeOffset: 1
  };
  [opts, Object.assign({}, opts, { scene: false })].forEach(function (input) {
    var built = plain(fixture.PromptEngine.buildPrompt(input));
    assert.ok(!built.messages[0].content.includes('从实用场景出发'));
    delete built.scene;
    delete built.sceneOffset;
    assert.deepStrictEqual(built, expected);
  });
  vm.runInNewContext('Math.random = function () { return 0.64; };', fixture);
  [undefined, '3', NaN].forEach(function (offset) {
    var input = Object.assign({}, opts, { scene: true, sceneOffset: offset });
    assert.strictEqual(fixture.PromptEngine.buildPrompt(input).sceneOffset, 6);
  });
  assert.strictEqual(fixture.PromptEngine.buildPrompt(Object.assign({}, opts, { sceneOffset: -1 })).sceneOffset, 9);
  // 开关关着：没给偏移时是 0，不取随机数（取了会是 6）
  assert.strictEqual(fixture.PromptEngine.buildPrompt(opts).sceneOffset, 0);
  assert.strictEqual(fixture.PromptEngine.buildPrompt(Object.assign({}, opts, { scene: false })).sceneOffset, 0);
  var on = fixture.PromptEngine.buildPrompt(Object.assign({}, opts, { scene: true, sceneOffset: 0 }));
  assert.strictEqual(on.messages[1].content, expected.messages[1].content);
  assert.strictEqual(on.messages[0].content, expected.messages[0].content
    .replace(legacySystem[legacySystem.indexOf('# 写作要求') + 3], function (line) {
      return line + '\n' + sceneRules.join('\n');
    })
    .replace('# 本次内容角度（每条只负责一个主角度，禁止换词复述）', sceneHeading)
    .replace('第一眼氛围冲击：不提具体颜色，用气质和情绪描述上眼感受', sceneList[0])
    .replace('2. 人设氛围：把这副美瞳写成一种具体人物气质（这条必须融入的热梗：好耶）', '2. ' + sceneList[1] + '（这条必须融入的热梗：好耶）\n' + sceneOrder));
}

function testSceneMode() {
  var built = engine.buildPrompt({ scene: true, count: 3, sceneOffset: 4 }, 0);
  assert.strictEqual(built.scene, true);
  var system = built.messages[0].content.split('\n');
  assert.ok(system.includes(sceneHeading));
  assert.ok(system.includes('按序号一一对应：第 1 条文案写第 1 个场景，第 2 条写第 2 个，依次下去，不要调换顺序。'), '场景模式写明按序号对应');
  assert.deepStrictEqual(angleLines(built), ['1. ' + sceneList[4], '2. ' + sceneList[5], '3. ' + sceneList[6]]);
  assert.deepStrictEqual(angleLines(engine.buildPrompt({ scene: true, sceneOffset: 0 }, 6)), ['1. ' + sceneList[6]]);
  var ruleStart = system.findIndex(function (line) { return line.indexOf('样例里的角色名') === 0; }) + 1;
  assert.deepStrictEqual(Array.from(system.slice(ruleStart, ruleStart + 3)), sceneRules);

  [['3'], [-1, 9], [NaN], [2.7, 2], [99, 9], [undefined]].forEach(function (sample) {
    var offset = engine.buildPrompt({ scene: true, sceneOffset: sample[0] }).sceneOffset;
    assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 10, String(sample[0]));
    if (sample.length > 1) assert.strictEqual(offset, sample[1]);
  });
  assert.strictEqual(engine.buildPrompt({ scene: false }).scene, false);

  var shared = { count: 3, memes: memes, memeOffset: 1 };
  var normalAngles = angleLines(engine.buildPrompt(shared));
  var sceneAngles = angleLines(engine.buildPrompt(Object.assign({}, shared, { scene: true, sceneOffset: 9 })));
  assert.deepStrictEqual(sceneAngles, [
    '1. ' + sceneList[9] + '（这条必须融入的热梗：老天奶）',
    '2. ' + sceneList[0] + '（这条必须融入的热梗：有亿点心动）',
    '3. ' + sceneList[1] + '（这条必须融入的热梗：老天奶）'
  ]);
  sceneAngles.forEach(function (line, i) {
    assert.strictEqual(line.slice(line.indexOf('（这条必须')), normalAngles[i].slice(normalAngles[i].indexOf('（这条必须')));
  });

  sceneList.concat(sceneRules).forEach(function (line) {
    assert.strictEqual(engine.hasFactToken(line), false, line);
  });
  ['vivid', 'daily'].forEach(function (style) {
    var empty = engine.buildPrompt({ style: style, scene: true, count: 10, sceneOffset: 0 });
    assert.strictEqual(empty.inputMode, 'empty');
    assert.deepStrictEqual(angleLines(empty), sceneList.map(function (line, i) { return (i + 1) + '. ' + line; }));
    empty.messages.forEach(function (message) {
      Object.keys(engine.FACT_PATTERNS).forEach(function (category) {
        assert.deepStrictEqual(factMatches(message.content, category), [], style + ' ' + message.role + ' ' + category);
      });
    });
  });

  var replaced = { title: '被换掉的文案' };
  var regenerated = engine.buildRegenerateMessages({ scene: built.scene, sceneOffset: built.sceneOffset, index: 2, replaced: replaced });
  assert.deepStrictEqual(angleLines(regenerated), ['1. ' + sceneList[6]]);
  assert.ok(regenerated.messages[1].content.includes('场景保持为：' + sceneList[6] + '（换一种切入和措辞，不要换场景）'));
  var normal = engine.buildRegenerateMessages({ scene: false, index: 1, replaced: replaced });
  assert.ok(normal.messages[1].content.includes('主角度保持为：人设氛围：把这副美瞳写成一种具体人物气质（换一种切入和措辞，不要换角度）'));
}

function testRegeneration() {
  var regenerated = engine.buildRegenerateMessages({
    style: 'daily', keywords: '棕色 清仓', fixedFacts: '定轴', imageElements: '紫贝壳', memes: memes, index: 1,
    others: [{ title: '保留的第一条' }, '49r清仓！！', { title: '49r' }, { title: '保留的第三条' }],
    replaced: { title: '被换掉的文案' }
  });
  assert.strictEqual(regenerated.count, 1);
  assert.ok(regenerated.messages[0].content.includes('1. 人设氛围'));
  assert.ok(regenerated.messages[0].content.includes('# 本次要融入的热梗'));
  assert.ok(/^1\. 人设氛围[^\n]*（这条必须融入的热梗：老天奶）$/m.test(regenerated.messages[0].content), '第 2 条位置分到第 2 个梗');
  assert.ok(regenerated.messages[1].content.includes('这条融入的热梗换成：老天奶'));
  // 被替换的那条已经用过某个梗时，「换一条」给它换一个
  var swapped = engine.buildRegenerateMessages({
    memes: memes, index: 0, others: [], replaced: { title: '有亿点心动', lines: ['这个氛围有亿点心动', '第二行', '第三行'] }
  });
  assert.ok(swapped.messages[0].content.includes('（这条必须融入的热梗：老天奶）'));
  assert.ok(swapped.messages[1].content.includes('这条融入的热梗换成：老天奶'));
  // 其余几条文案正在用的梗也尽量避开；全都被占用时才重复
  var allTaken = engine.buildRegenerateMessages({
    memes: memes, index: 0, others: [{ title: '老天奶', lines: ['第二行', '第三行'] }], replaced: { title: '有亿点心动', lines: ['第二行', '第三行'] }
  });
  assert.ok(allTaken.messages[0].content.includes('（这条必须融入的热梗：有亿点心动）'));
  assert.ok(allTaken.messages[1].content.includes('这条融入的热梗换成：有亿点心动'));
  var avoidOthers = engine.buildRegenerateMessages({
    memes: memes, index: 0, others: [{ title: '别的标题', lines: ['这个氛围有亿点心动', '第二行'] }], replaced: { title: '被换掉的文案', lines: ['第二行', '第三行'] }
  });
  assert.ok(avoidOthers.messages[0].content.includes('（这条必须融入的热梗：老天奶）'), '第 1 条本来分到「有亿点心动」，但别的文案已经在用，改分「老天奶」');
  var request = regenerated.messages[1].content;
  assert.ok(request.includes('# 替换要求'));
  assert.ok(request.includes('替换第 2 条'));
  assert.ok(request.includes('主角度保持为：人设氛围'));
  assert.ok(/被替换的原?标题：被换掉的文案/.test(request));
  assert.ok(request.endsWith('- 保留的第一条\n- 清仓！！\n- 保留的第三条'));
  assert.ok(!request.includes('49r'));
  assert.ok(request.includes('固定卖点（每款产品都成立）：定轴'));
  assert.ok(request.includes('图中元素：紫贝壳'));
  assert.deepStrictEqual(Array.from(regenerated.facts.axis), ['定轴']);
}

function testImageAnalysis() {
  var urls = ['data:image/png;base64,AA==', 'data:image/jpeg;base64,BB=='];
  var messages = plain(engine.buildImageAnalysisMessages(urls, 'daily'));
  assert.strictEqual(messages.length, 2);
  assert.strictEqual(messages[0].role, 'system');
  assert.strictEqual(messages[1].role, 'user');
  assert.ok(Array.isArray(messages[1].content));
  var blocks = messages[1].content;
  assert.strictEqual(blocks[0].type, 'text');
  assert.ok(blocks[0].text.includes('候选色感词'));
  assert.ok(blocks[0].text.includes(context.STYLES.daily.palette.join('、')));
  assert.deepStrictEqual(blocks.slice(1), urls.map(function (url) {
    return { type: 'image_url', image_url: { url: url } };
  }));

  var raw = JSON.stringify({
    colorWords: [' 紫贝壳 ', '烟灰紫', '14.5mm', '19r', 12],
    pattern: ['细黑锁边', '紫贝壳', '定轴', '硅水凝胶', '这是一个超出限制长度的测试条目'],
    light: ['玻璃珠水光', '舒适', '透气工艺', '品牌图'],
    vibe: ['  ', '仙气', '清冷'],
    summary: '不列入返回值'
  });
  var expected = ['紫贝壳', '烟灰紫', '细黑锁边', '玻璃珠水光', '仙气', '清冷'];
  assert.deepStrictEqual(Array.from(engine.parseImageElements(raw)), expected);
  assert.deepStrictEqual(Array.from(engine.parseImageElements('前文\n```json\n' + raw + '\n```\n后文')), expected);
  assert.deepStrictEqual(Array.from(engine.parseImageElements('非 JSON')), []);
  assert.deepStrictEqual(Array.from(engine.parseImageElements('{损坏的 JSON}')), []);
  var many = [];
  for (var i = 1; i <= 17; i++) many.push('气质' + i);
  assert.deepStrictEqual(Array.from(engine.parseImageElements(JSON.stringify({ vibe: many }))), many.slice(0, 16));
}

var fetchMessages = engine.buildMemeFetchMessages();
assert.strictEqual(fetchMessages[0].role, 'system');
assert.ok(fetchMessages[1].content.includes('请联网搜索最近 30 天内'));
assert.ok(fetchMessages[1].content.includes('只借语气说场合、心情或状态'));
assert.ok(fetchMessages[1].content.includes('不要写戴上之后的感受'));
var memeJson = JSON.stringify([{ meme: ' 有亿点心动 ', meaning: ' 很喜欢 ', usage: ' 有亿点心动啦 ', other: '丢弃' }]);
var expectedMemes = [{ meme: '有亿点心动', meaning: '很喜欢', usage: '有亿点心动啦' }];
function parseMemes(raw) { return JSON.parse(JSON.stringify(engine.parseMemes(raw))); }
assert.deepStrictEqual(parseMemes(memeJson), expectedMemes);
assert.deepStrictEqual(parseMemes('结果如下\n```json\n' + memeJson + '\n```\n完'), expectedMemes);
assert.deepStrictEqual(parseMemes(JSON.stringify([
  { meme: '很心动', meaning: '形容疗效' },
  { meme: '好耶', usage: '试了 14.5mm' },
  { meme: '爱住了', usage: '29r 拿下' },
  { meme: '有氛围', usage: '原来是半年抛' },
  { meme: '日抛' },
  { meme: '会搭', usage: '好会搭' },
  { meme: ' 会搭 ', meaning: '重复' },
  { meme: '太会了', meaning: false, usage: 3 },
  { meme: '一二三四五六七八九十一二三' },
  { meme: '  ' },
  null
])), [{ meme: '会搭', meaning: '', usage: '好会搭' }, { meme: '太会了', meaning: '', usage: '' }]);
var manyMemes = [];
for (var i = 1; i <= 13; i++) manyMemes.push({ meme: '好耶' + i });
assert.strictEqual(parseMemes(JSON.stringify(manyMemes)).length, 12);
assert.deepStrictEqual(parseMemes('{"meme":"哇"}'), []);
assert.deepStrictEqual(parseMemes('[]但 JSON 已坏['), []);
// 梗名或含义本身讲佩戴感受的整条不要；只有例句写了佩戴感受的，去掉例句，梗名和含义保留
assert.deepStrictEqual(parseMemes(JSON.stringify([
  { meme: '不舒服文学', meaning: '温和表达真实感受', usage: '当时以为是我敏感了，但戴上这副确实舒服，眼睛没在硬撑。' },
  { meme: '硬撑哥', meaning: '形容眼睛累到硬撑', usage: '打工人硬撑' },
  { meme: '水润感', usage: '戴一整天也不干' },
  { meme: '想躺平', meaning: '累到不想动', usage: '戴上它眼睛水润一整天' },
  { meme: 'colorfit', meaning: '适配', usage: '和今天的穿搭很 colorfit' }
])), [
  { meme: '想躺平', meaning: '累到不想动', usage: '' },
  { meme: 'colorfit', meaning: '适配', usage: '和今天的穿搭很 colorfit' }
]);
// 漏网的佩戴感受说法也拦得住；讲心情的「我不干了」不误杀；透氧、含水量按参数处理
assert.deepStrictEqual(parseMemes(JSON.stringify([
  { meme: '干眼星人', usage: '戴上也没感觉' },
  { meme: '打工人语录', usage: '戴一天也不闷' },
  { meme: '熬夜党', usage: '戴到眼睛有红血丝' },
  { meme: '我不干了', usage: '打工人今天不干了' },
  { meme: '透氧一下', usage: '透氧性好' },
  { meme: '会呼吸', usage: '含水量高' }
])), [
  { meme: '打工人语录', meaning: '', usage: '' },
  { meme: '熬夜党', meaning: '', usage: '' },
  { meme: '我不干了', meaning: '', usage: '打工人今天不干了' }
]);
var noUsage = engine.buildPrompt({ count: 1, memes: [{ meme: '不舒服文学', meaning: '温和表达真实感受', usage: '' }], memeOffset: 0 }).messages[0].content;
assert.ok(noUsage.includes('- 不舒服文学：温和表达真实感受\n'), '没有例句时不留空的「用法示例：」');
assert.ok(!noUsage.includes('用法示例：\n'));


function testExactFactAuthorization() {
  [
    { source: '半年抛', token: '年抛', field: '抛型' },
    { source: '非定轴', token: '定轴', field: '规格' },
    { source: '129r', token: '29r', field: '价格' }
  ].forEach(function (item) {
    var facts = engine.extractProductFacts('', item.source);
    assert.strictEqual(engine.stripUnauthorized(item.token, facts), '', item.source + ' 未授权 ' + item.token);
    assert.deepStrictEqual(validate([item.token, '二', '三'], facts),
      ['第 1 条出现未授权' + item.field + '：' + item.token]);
  });
  var supplied = engine.extractProductFacts('', '定轴 半年抛 14.2 mm 19R 最后一批清仓 原相机实拍');
  var lines = ['定轴半年抛 14.2mm', '原相机实拍 19r', '最后一批清仓'];
  lines.forEach(function (line) { assert.strictEqual(engine.stripUnauthorized(line, supplied), line); });
  assert.deepStrictEqual(validate(lines, supplied), []);
  var updated = engine.buildPrompt({ pastCopies: '129r 定轴', keywords: '29r 非定轴' });
  assert.strictEqual(engine.stripUnauthorized(' 129r  定轴 /  29r 非定轴  \n \n  清仓   好看 ', updated.facts),
    '/ 29r 非定轴\n\n好看');
  assert.strictEqual(engine.stripUnauthorized('  原价29元\n\n  三副任选  ', engine.extractProductFacts('', '19r')),
    '原价\n\n任选', '删除跨行价格时保留原有空行');

  // 价格等价比对的人工标注表：[资料里给的价格, 文案里写的价格, 是不是同一个价格]。
  // 第三项为 true 的不该提示；为 false 的必须提示——放行一个没填的价格是这层校验最不能出的错。
  var PRICE_PAIRS = [
    ['29r', '29元', true], ['29元', '29r', true], ['💰29', '29元', true], ['29米', '29r', true], ['29.9米', '29.9元', true], ['只要29元！！', '29r', true], ['29R', '29r', true],
    ['29三副', '三副29', true], ['三副29', '29三副', true], ['29三副', '三副任选29', true], ['三副任选69', '69三副', true], ['29三副', '29元3副', true], ['29元3副', '三副29', true],
    ['29三副', '29拿下三副', true], ['29三副', '29 3副', true], ['29拿下三副', '三副只要29', true], ['29.9米三副', '29.9三副', true], ['两副到手59', '59两副', true], ['2副29', '29两副', true],
    ['十副29', '29十副', true], ['10副29', '29十副', true], ['10副29', '十副29', true], ['10副任选99', '99元10副', true], ['19r三副', '三副19', true], ['19一副', '一副19', true],
    ['1副29', '29一副', true], ['29r', '29一副', true], ['29元', '29一副', true], ['29一副', '29r', true], ['💰29', '29一副', true], ['1副29', '29r', true],
    ['5片装', '5片装', true], ['九块九', '九块九', true], ['二十九块', '二十九块', true], ['9块9', '9块9', true],
    ['19r', '29r', false], ['129r', '29r', false], ['29r', '129r', false], ['29.9r', '29r', false], ['29r', '29.9r', false], ['39三副', '29三副', false], ['29.9三副', '29三副', false],
    ['29r', '29三副', false], ['29元', '29三副', false], ['29三副', '29r', false], ['29三副', '29元', false], ['29三副', '29元三副', true], ['29元', '29元三副', false],
    ['29一副', '29三副', false], ['29三副', '29一副', false], ['29一副', '19r', false], ['29r', '19一副', false], ['29三副', '两副29', false], ['三副29', '两副29', false], ['10副29', '3副29', false], ['10副29', '29三副', false],
    ['两副到手29', '三副到手29', false], ['3副3', '3副29', false], ['10副10', '10副29', false], ['1副2', '1副29', false], ['三副3', '三副29', false], ['三副29.9', '三副29', false],
    ['三副59', '29三副', false], ['5r', '5片装', false], ['29r', '29片装', false], ['5片装', '5r', false], ['9元', '9块9', false], ['9r', '9块9', false], ['9块9', '9元', false],
    ['9块9', '9r', false], ['9块9', '9块9三副', false], ['29块', '二十九块', false], ['29元', '二十九块', false], ['9块9', '九块九', false], ['二十九块', '19元', false],
    ['二十九块', '二十九元', false], ['29十副', '19元', false], ['29r', '10副29', false], ['29三副', '10副29', false], ['19r', '129r', false], ['29三副', '29四副', false]
  ];
  PRICE_PAIRS.forEach(function (pair) {
    var given = engine.extractProductFacts('', pair[1]);
    var issues = validate([pair[0], '二', '三'], given);
    if (pair[2]) assert.deepStrictEqual(issues, [], '同一个价格不该提示：' + pair[1] + ' → ' + pair[0]);
    else assert.deepStrictEqual(issues, ['第 1 条出现未授权价格：' + factMatches(pair[0], 'prices')[0]], '不同的价格必须提示：' + pair[1] + ' → ' + pair[0]);
  });

  // 删过事实、删完只剩标点的行整行去掉；原有的空行和本来只有 emoji 或标点的装饰行照常保留
  assert.strictEqual(engine.stripUnauthorized('129r！！\n\n好看\n，！', engine.extractProductFacts('', '')), '\n\n好看\n，！');
  assert.strictEqual(engine.stripUnauthorized('最后一批现货，手慢无！', engine.extractProductFacts('', '')), '');
  assert.strictEqual(engine.stripUnauthorized('第一行文字\n🌸🌸🌸\n。。。🥲\n第三行', engine.extractProductFacts('', '')),
    '第一行文字\n🌸🌸🌸\n。。。🥲\n第三行');
}

function testMemesRejectFactsInAllFields() {
  var candidates = [
    { meme: '显白', meaning: '氛围词' },
    { meme: '一眼心动', meaning: '形容融瞳' },
    { meme: '真好看', usage: '好显白' },
    { meme: '好好看', usage: '很显白' },
    { meme: '最后冲', usage: '最后一批' },
    { meme: '这感觉', usage: '舒适又自然' },
    { meme: '真不错', usage: '原相机实拍' },
    { meme: '有感觉', meaning: '基弧梗' },
    { meme: '又好看了', meaning: '19元轻松入', usage: '好有氛围' },
    { meme: '好耶' }
  ];
  assert.deepStrictEqual(parseMemes(JSON.stringify(candidates)), [{ meme: '好耶', meaning: '', usage: '' }]);
}

function testCopySeparators() {
  var copy = '# 第一条\n> 一\n> 二\n> 三';
  var next = '# 第二条\n> 四\n> 五\n> 六';
  [
    { raw: copy + '\n\n---\n\n', titles: ['第一条'] },
    { raw: copy + '\n  *** \n', titles: ['第一条'] },
    { raw: copy + '\n\n *** \n\n' + next, titles: ['第一条', '第二条'] },
    { raw: '***\n' + copy + '\n ___ \n' + next + '\n***\n \t\n ---\n ___ ', titles: ['第一条', '第二条'] }
  ].forEach(function (sample) {
    var copies = Array.from(engine.parseCopies(sample.raw));
    assert.deepStrictEqual(copies.map(function (c) { return c.title; }), sample.titles);
    assert.deepStrictEqual(copies.map(function (c) { return Array.from(c.lines); }),
      [['一', '二', '三'], ['四', '五', '六']].slice(0, sample.titles.length));
  });
}

testFactTokens();
testInputModes();
testEmptyPrompt();
testPromptStructure();
testLayeringAndNegation();
testFixedAndImageMaterials();
testHooks();
testRegeneration();
testSceneOffPreservesPrompt();
testSceneMode();
testImageAnalysis();
testExactFactAuthorization();
testMemesRejectFactsInAllFields();
testCopySeparators();

console.log('prompt tests passed');
