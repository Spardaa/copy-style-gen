'use strict';
const assert = require('assert').strict;
const page = require('./workspace-app');
const mock = require('./cos-mock');

function openTab(values, options = {}) {
  return page({beforeApp(box) {
    box.localStorage.removeItem('apiKey');
    if (options.cloud) {
      box.fetch = options.cloud.fetch;
      box.btoa = btoa;
      box.localStorage.setItem('ssorcon.cos.config', JSON.stringify(mock.config));
    }
    if (options.locked) {
      box.document.getElementById('appWrap').style.display = 'none';
      box.MutationObserver = function (fn) {
        this.observe = el => { box.unlock = () => { el.style.display = ''; fn(); }; };
        this.disconnect = () => {};
      };
    }
    if (options.block === 'access') {
      Object.defineProperty(box, 'sessionStorage', { get() { throw Error('blocked'); } });
    } else {
      box.sessionStorage = {
        getItem(k) { if (options.block === 'read') throw Error('blocked'); return values[k] || null; },
        setItem(k, v) { if (options.block === 'write') throw Error('blocked'); values[k] = String(v); }
      };
    }
  }});
}

async function session() {
  const values = {};
  const first = openTab(values);
  assert(!first.el('settingsModal').hidden && first.el('library').hidden);
  assert(openTab({...values}).el('settingsModal').hidden, '同一标签页只自动弹一次');
  first.tabs[1].click();
  await first.later();
  assert.deepEqual(values, {'ssorcon.module':'library','ssorcon.settingsClosed':'1'});
  first.click('add'); first.click('addType','body');
  first.el('entryName').value = '临时文字'; first.el('entryName').oninput();
  first.click('manual'); first.click('saveItem'); await first.later();
  assert.equal(first.items().length,1);
  assert.deepEqual(values, {'ssorcon.module':'library','ssorcon.settingsClosed':'1'});

  const back = openTab(values);
  await back.later();
  assert(back.el('settingsModal').hidden && back.el('studio').hidden && !back.el('library').hidden);
  assert.deepEqual(back.items(),[]);
  back.tabs[0].click();
  assert.equal(values['ssorcon.module'],'studio');
  const studio = openTab(values);
  assert(studio.el('settingsModal').hidden && studio.el('library').hidden);
  assert.equal(studio.reports.length,0);
  const closed = {};
  openTab(closed).el('setupLater').click();
  assert.equal(closed['ssorcon.settingsClosed'],'1');
  assert(openTab({'ssorcon.settingsClosed':'1'}).el('settingsModal').hidden);
  assert(!openTab({}).el('settingsModal').hidden);
  for (const block of ['access','read','write']) {
    const tab = openTab({}, {block});
    assert(!tab.el('settingsModal').hidden);
    tab.tabs[1].click(); await tab.later();
    assert(tab.el('settingsModal').hidden && !tab.el('library').hidden);
    assert.deepEqual(tab.logs,[]);
  }

  // 从已连云的标签页恢复必须等登录放行，且重新读目录。
  const net = mock.mock(), W = first.box.Workspace, d = W.catalog.initial();
  d.version = 1; d.parent = 0; d.operation = 'fixture'; d.operations.fixture = 1;
  d.items.push({id:'one',kind:'title',tags:[],text:'测试',original:'测试'});
  net.objects.set(W.cos.catalog+W.sync.filename(1), new Blob([JSON.stringify(d)]));
  values['ssorcon.module'] = 'library';
  const reload = openTab(values, {cloud:net,locked:true});
  assert.equal(net.calls.length,0);
  assert(reload.el('library').hidden && reload.el('settingsModal').hidden);
  reload.box.unlock();
  for (let i = 0; i < 100 && !reload.sync.current(); i++) await reload.later();
  assert.deepEqual(net.calls.map(c=>c.op), ['list','get']);
  assert.equal(reload.items()[0].id,'one');
  assert(!reload.el('library').hidden && reload.el('settingsModal').hidden);
  assert.deepEqual(values, {'ssorcon.module':'library','ssorcon.settingsClosed':'1'});
}


function linkCapture(box) {
  const links = [], doc = box.document, create = doc.createElement;
  doc.createElement = tag => tag === 'a' ? {
    click() { links.push({name:this.download,target:this.target,rel:this.rel}); }
  } : create(tag);
  doc.body.removeChild = link => { doc.body.childNodes.splice(doc.body.childNodes.indexOf(link),1); };
  return links;
}

async function media() {
  for (const mode of ['http','missing','denied','success','cover','encode']) {
    const p = page(), {box,click,el} = p, W = box.Workspace, other = p.otherClient();
    const video = mode === 'cover', source = new Blob(['source'],{type:video?'video/mp4':'image/jpeg'});
    const small = new Blob(['mini'],{type:'image/jpeg'}), png = new Blob(['png'],{type:'image/png'});
    const item = {id:'media',kind:video?'video':'image',tags:[],name:'测试'};
    await other.read();
    const op = other.begin(other.current(), [item.id]);
    assert(other.attach(op,{video,source,[video?'cover':'thumb']:small}));
    assert.equal((await other.save(op,{type:'item',create:true,item})).state,'saved');
    const conversions = [], writes = [], freed = [], blobs = [];
    box.URL = {createObjectURL(blob) { blobs.push(blob); return 'blob:fixture'+blobs.length; },
      revokeObjectURL(url) { freed.push(url); }};
    box.isSecureContext = mode !== 'http';
    if (mode !== 'missing') box.ClipboardItem = class {
      constructor(data) {
        if (!(data['image/png'] instanceof Blob)) throw Error('requires blob');
        this.data = data;
      }
    };
    box.navigator.clipboard.write = async entries => {
      writes.push(entries[0].data);
      if (mode === 'denied') throw Error('private-marker');
    };
    W.media.png = async blob => {
      conversions.push(blob);
      if (mode === 'encode') throw Error('private-marker');
      return png;
    };
    p.tabs[1].click(); await p.later();
    click('detail', item.id);
    await p.later();
    assert(!el('mediaCopy').disabled);
    const area = el('mediaFallback');
    let scrolled = false;
    area.scrollIntoView = () => { scrolled = true; };
    click('copyMedia', item.id);
    const unsupported = mode === 'http' || mode === 'missing';
    assert.deepEqual(conversions,unsupported ? [] : [video ? small : source]);
    // 还在 click 的同一轮，write 就必须已经拿到 Blob。
    assert.equal(writes.length,unsupported || mode === 'encode' ? 0 : 1);
    if (writes.length) {
      assert.deepEqual(Object.keys(writes[0]),['image/png']);
      assert.equal(writes[0]['image/png'],png);
    }
    await p.later();
    if (mode === 'success' || video) {
      assert.equal(el('sheetNote').textContent,'已复制');
      assert.equal(area.innerHTML,'');
    } else {
      assert.match(area.innerHTML,/长按图片可以拷贝或存储.*保存图片.*<img .*src="blob:fixture/);
      assert(!area.innerHTML.includes('private-marker') && scrolled);
      const url = area.innerHTML.match(/src="(blob:fixture(\d+))"/);
      assert.equal(blobs[+url[2]-1], source);
      click('close');
      assert(freed.includes(url[1]));
    }
    assert.deepEqual(p.logs,[]);
  }
}

async function sharing() {
  const source = new Blob(['original'],{type:'image/jpeg'});
  const item = {id:'i',name:'样例',files:{source:{id:'s',role:'source',type:source.type,size:source.size}}};
  for (const mode of ['http','missing','noFile','unsupported','cancel','failed','throws','success']) {
    const p = page(), box = p.box, shares = [], notes = [], links = linkCapture(box);
    const urls = box.Workspace.mediaView.urls({blob:()=>source});
    box.isSecureContext = mode !== 'http';
    if (mode !== 'noFile') box.File = File;
    box.navigator.canShare = () => mode !== 'unsupported';
    if (mode !== 'missing') box.navigator.share = data => {
      shares.push(data);
      if (mode === 'throws') throw Error('private-marker');
      if (mode === 'failed') return Promise.reject(Error('private-marker'));
      if (mode === 'cancel') return Promise.reject({name:'AbortError'});
      return Promise.resolve();
    };
    const task = urls.download(item,false,s=>notes.push(s),p.el('mediaDownload'));
    assert.equal(shares.length,['success','cancel','failed','throws'].includes(mode)?1:0);
    await task;
    if (shares.length) {
      assert.deepEqual(Object.keys(shares[0]),['files']);
      const [file] = shares[0].files;
      assert(file instanceof File);
      assert.equal(file.type,source.type);
      assert.equal(file.name,'样例.jpeg');
      assert.equal(await file.text(),'original');
    }
    assert.equal(links.length,['success','cancel'].includes(mode)?0:1);
    if (links.length) assert.deepEqual(links[0],{name:'样例.jpeg',target:'_blank',rel:'noopener noreferrer'});
    assert.deepEqual(notes,[]);
    assert.deepEqual(p.el('body').childNodes,[]);
    assert.deepEqual(p.logs,[]);
    urls.clear();
  }
}

async function remote() {
  const p = page(), box = p.box, links = linkCapture(box), requests = [], shares = [], notes = [];
  const note = s => notes.push(s), button = p.el('mediaDownload');
  box.File = File;
  box.navigator.share = data => { shares.push(data.files[0]); return Promise.resolve(); };
  const W = box.Workspace;
  const urls = W.mediaView.urls({
    fetchBlob:async meta => {
      requests.push(meta.id);
      return new Blob(['fixture'],{type:meta.type});
    },
    download:()=>'https://example.invalid/'
  });
  const video = {id:'v',name:'短片',files:{source:{id:'video',role:'source',size:7,type:'video/mp4'}}};
  await urls.prepare(video);
  assert.deepEqual(requests,[]);
  await urls.download(video,false,note,button);
  assert(!button.disabled);
  assert.equal(shares.length,0);
  assert.equal(button.textContent,'分享原件');
  const task = urls.download(video,false,note,button);
  assert.equal(shares[0].type,'video/mp4');
  await task;
  assert.deepEqual(requests,['video']);
  urls.clear();
  video.files.source.size = W.media.limit+1;
  await urls.download(video,false,note,button);
  assert.deepEqual(requests,['video']);
  assert.equal(links.length,1);
  assert.equal(shares.length,1);
  const image = {id:'i',name:'图片',files:{source:{id:'image',type:'image/png',role:'source',size:7}}};
  urls.image(image.files.source,'alt=""');
  urls.prepare(image);
  await p.later();
  const sharing = urls.download(image,false,note,button);
  assert.equal(shares[1].type,'image/png');
  await sharing;
  assert.deepEqual(requests,['video','image']);
  assert.equal(links.length,1);
  urls.clear();
  // 慢回复不能在换条或关闭后显示旧图片或打开下载页。
  const late = urls.copy(image,note);
  urls.clear();
  await late;
  assert.doesNotMatch(p.el('mediaFallback').innerHTML,/<img/);
  box.navigator.share = () => Promise.reject(Error('private-marker'));
  await urls.obtain(image.files.source);
  const rejected = urls.download(image,false,note,button);
  urls.clear();
  await rejected;
  assert.equal(links.length,1);
}

(async () => {
  await session();
  await media();
  await sharing();
  await remote();
  console.log('workspace iPhone tests passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
