'use strict';
var assert = require('assert').strict, fs = require('fs'), crypto = require('crypto');
var mock = require('./cos-mock'), config = mock.config;
var digest = b => crypto.createHash('sha256').update(b).digest('hex');
var vendor = fs.readFileSync('assets/cos/cos-js-sdk-v5.min.js');
assert.equal(digest(vendor),'16a5fa25ad090647e9e5e928fb260e5a9d8ddf8a063cedb5a3a7cbc2105a66e7');
assert.doesNotMatch(vendor.toString(),/\?\.|\?\?/);
var envs = [], plain = obj => JSON.parse(JSON.stringify(obj));
function environment(net) {
  net = net || mock.mock();
  var e = mock.context(net), W = e.W, X = W.cos, C = W.catalog, S = W.sync;
  var api = X.connect(config), store = X.store(api);
  var c = S.client(store,null,1);
  function key(v) { return X.catalog + S.filename(v); }
  function version(n) {
    var d=C.initial();
    if(n) { d.operation=W.uid(); d.operations[d.operation]=n; d.version=n; d.parent=n-1; }
    return d;
  }
  function seed(v,d) { net.objects.set(key(v),new Blob([typeof d==='string'?d:JSON.stringify(d||version(v))])); }
  function edit(client=c) {
    var id=W.uid(), op=client.begin(client.current(),[id]);
    return {op,change:{type:'item',create:true,item:{id,kind:'title',tags:[],text:'fixture',original:'fixture'}}};
  }
  function media(client=c,big=true) {
    var t=edit(client);
    var a={source:new Blob([new Uint8Array(big?W.media.block+1:3)],{type:'image/png'}),thumb:new Blob(['ab'],{type:'image/jpeg'})};
    t.change.item={id:t.op.itemIds[0],kind:'image',tags:[],name:'fixture'};
    assert(client.attach(t.op,a));
    return t;
  }
  envs.push(e);
  return {...e,X,S,C,api,net,c,store,key,version,seed,edit,media};
}
function deferred() { var resolve; var promise=new Promise(done=>resolve=done); return {promise,resolve}; }
function error(code) { return e=>e===code; }
function state(r,s) { assert.equal(r.state,s); return r; }
function audit(n) {
  for (var c of n.calls) {
    assert(c.authorized && c.secure);
    assert.equal(c.host,config.Bucket+'.cos.'+config.Region+'.myqcloud.com');
    if (c.op==='list'||c.op==='tasks') assert(c.prefix.startsWith('ssorcon/'));
    if (c.op==='abort') assert(c.id);
    if (c.op==='part') {assert.equal(c.guard,null);assert.equal(c.signed,false);}
    if (!c.key.startsWith('ssorcon/test/') && ['put','init','complete'].includes(c.op)) {
      assert.equal(c.guard,'true');
      assert(c.signed);
    }
  }
}
async function probe() {
  var {X,api,net,c,store,box}=environment();
  assert.equal(box.COS.version,'1.10.1');
  for (var bad of [{Bucket:'ftp://invalid-1'},{Region:'ap-demo.evil'},{Bucket:'../evil-1'},{Region:'ap-a/b'},{Bucket:'no-id'}]) {
    assert.throws(()=>X.connect({...config,...bad}),error('bucket'));
  }
  assert.throws(()=>api.signed('ssorcon/media/../other'),error('unknown'));
  assert.equal(net.calls.length,0);
  assert.equal(await X.probe(api,()=>false),false);
  assert.deepEqual(net.calls.map(c=>c.op),['list']);
  assert(await X.probe(api,()=>true));
  assert.equal(net.uploads.size,0);
  for (var op of ['put','init','complete']) {
    var headers=net.calls.filter(c=>c.op===op).map(c=>c.guard);
    assert(headers.includes(null)&&headers.includes('false')&&headers.includes('true'));
  }
  assert(Array.from(net.objects.keys()).every(k=>k.startsWith(X.test)));
  assert.equal(state(await c.read(),'failed').error,'empty');
  assert.equal(await store.initialize(()=>false),false);
  assert(!net.calls.some(c=>c.op==='put'&&c.key.startsWith(X.catalog)));
  assert(await store.initialize(()=>true));
  state(await c.read(),'ready');
  assert.equal(c.current().version,0);
  await assert.rejects(store.initialize(()=>true));
  net.handle=(q,run)=>q.op==='put'&&!q.guard?new Response(''):run();
  await assert.rejects(X.probe(api,()=>true),error('protection'));
  net.handle=()=>new Response('<invalid/>');
  assert.equal(state(await c.read(),'failed').error,'unknown');
  net.handle=()=>net.error('NoSuchBucket',404);
  assert.equal(state(await c.read(),'failed').error,'bucket');
  net.handle=()=>net.error('AccessDenied',403);
  assert.equal(state(await c.read(),'failed').error,'denied');
  assert.match(X.hint('denied'),/90 天.*禁用.*时间/);
  audit(net);
}
async function claim() {
  var {net,c,seed,key,edit,W}=environment();
  seed(20); state(await c.read(),'ready');
  var {op,change}=edit(), attempts=0;
  net.handle=async (q,run)=>{
    if(q.op==='put'){
      attempts++;
      await run(); // 云端已写成，客户端只收到重复请求的冲突回信
      var other=plain(op.target);
      other.parent=21;other.version=22;other.operation=W.uid();other.operations[other.operation]=22;
      seed(22,other);
      return run();
    }
    return run();
  };
  var job=c.save(op,change);
  state(await c.save(op,change),'registering');
  state(await job,'saved');
  assert.equal(attempts,1);
  assert.equal(net.calls.at(-1).key,key(21));
  state(await c.read(),'ready');assert.equal(c.current().version,22);
  assert(!net.objects.has(key(23)));
  var stale=0;
  net.handle=async(q,run)=>{
    if(q.op==='list'&&++stale===1) {
      var hold=net.objects.get(key(22));net.objects.delete(key(22));
      var r=await run(); net.objects.set(key(22),hold);return r;
    }
    return run();
  };
  state(await c.read(),'ready');assert.equal(stale,2);
  audit(net);
}
// 同一个前缀一直返回旧首项。对象本身照常按路径取回，首读不能猜测更高版。
async function knownVersion() {
  var {net,c,seed,key,edit,X,version}=environment();
  seed(20);
  var previous;
  net.handle=async(q,run)=>{
    if(q.op!=='list'||q.prefix!==X.catalog) return run();
    if(!previous) previous=await (await run()).text();
    return new Response(previous);
  };
  state(await c.read(),'ready');
  var t=edit();
  state(await c.save(t.op,t.change),'saved');
  var other=environment(net).c, from=net.calls.length;
  state(await other.read(),'ready');
  assert.equal(other.current().version,20);
  assert.deepEqual(net.calls.slice(from).map(q=>q.op),['list','get']);
  assert.equal(net.calls.at(-1).key,key(20));
  state(await c.read(),'ready');
  assert.equal(net.calls.at(-1).key,key(21));
  assert.deepEqual(plain(c.current()),plain(t.op.target));

  var original=net.objects.get(key(21));
  net.objects.delete(key(21));
  assert.equal(state(await c.read(),'failed').error,'missing');
  assert.match(X.hint('missing'),/未读到指定版本/);
  assert.equal(c.highest(),21);
  seed(21,version(21));
  assert.equal(state(await c.read(),'readonly').error,'mismatch');
  assert.deepEqual(plain(c.current()),plain(t.op.target));
  assert(!(await c.restore(20)).restore);
  seed(21,'broken');
  from=net.calls.length;
  assert.equal(state(await c.read(),'readonly').error,'corrupt');
  assert.deepEqual(net.calls.slice(from).filter(q=>q.op==='get').map(q=>q.key),[key(21),key(21)]);
  assert.equal(c.highest(),21);
  await assert.rejects(c.history(),error('stale'));
  var restore=await c.restore(20);
  assert.equal(state(await c.confirmRestore(restore),'readonly').error,'stale');
  assert(!net.objects.has(key(22)));
  seed(21,{...version(21),format:2});
  assert.equal(state(await c.read(),'readonly').error,'upgrade');
  assert.equal(c.highest(),21);
  net.objects.set(key(21),original);
  state(await c.read(),'ready');
  assert.equal(net.calls.filter(q=>q.op==='put').length,1);
  audit(net);
}
async function missing() {
  var {net,c,seed,key,edit}=environment();
  seed(20);await c.read();
  var {op,change}=edit(), late, blocked, attempts=0;
  net.handle=(q,run)=>{
    if(q.op==='put'&&++attempts===1) { late=run;throw Error('fakeSecret fake-name.jpg'); }
    if(q.key===key(21)&&q.op==='get'&&blocked) {
      if (blocked==='proxy') return new Response('<html><Code>NoSuchKey</Code></html>',{status:404});
      if (blocked==='network') throw Error('fakeSecret fake-name.jpg');
      return net.error(blocked,blocked==='AccessDenied'?403:404);
    }
    return run();
  };
  state(await c.save(op,change),'uncertain');
  var target=plain(op.target);
  for(blocked of ['AccessDenied','NoSuchBucket','network','Unknown','proxy']) {
    assert.deepEqual(plain(state(await c.check(op),'uncertain').next),['check']);
    state(await c.retry(op),'uncertain');
    assert.equal(attempts,1);
  }
  blocked=null;
  var before=net.calls.length;
  assert.deepEqual(plain((await c.check(op)).next),['check','retry','cancel']);
  assert.equal(net.calls.slice(before).filter(q=>q.key===key(21)).length,2);
  state(await c.retry(op),'saved');
  assert.equal(attempts,2);
  assert.equal((await late()).status,409);
  assert.deepEqual(plain(c.current()),target);
  assert(!net.objects.has(key(22)));
  audit(net);
  var other=environment();
  other.seed(20);await other.c.read();
  var t=other.edit();
  other.net.handle=async(q,run)=>{
    var r=await run();
    if(q.op==='put') {
      var d=plain(t.op.target);d.items[0].tags=['pink'];other.seed(21,d);
      return other.net.error('FileAlreadyExists',409);
    }
    return r;
  };
  state(await other.c.save(t.op,t.change),'uncertain');
  state(await other.c.check(t.op),'uncertain');
}
async function lostTwice() {
  for (var media of [false,true]) for (var cancel of [false,true]) {
    var e=environment(),{c,net,key}=e;
    e.seed(20);await c.read();
    var t=media?e.media(c,false):e.edit(),writes=0;
    net.handle=(q,run)=>{
      if(q.op==='put'&&q.key===key(21)&&++writes<=2) throw Error('offline');
      return run();
    };
    state(await c.save(t.op,t.change),'uncertain');
    var target=plain(t.op.target);
    for (var i=0;i<2;i++) {
      var from=net.calls.length;
      assert.deepEqual(plain((await c.check(t.op)).next),['check','retry','cancel']);
      assert.equal(net.calls.slice(from).filter(q=>q.key===key(21)&&q.op==='get').length,2);
      if (!i) state(await c.retry(t.op),'uncertain');
    }
    if (cancel) {
      state(await c.cancel(t.op),media?'unregistered':'cancelled');
      assert.equal(writes,2);
      if(media) assert(!(await c.inventory())[0].pending);
    } else {
      state(await c.retry(t.op),'saved');
      assert.equal(writes,3);
      assert.deepEqual(plain(c.current()),target);
    }
    assert(!net.objects.has(key(22)));
    audit(net);
  }
}
async function checkRace() {
  for(var owner of ['other','own','later']) {
    var e=environment(),{net,c,key}=e;
    e.seed(20);await c.read();
    var t=e.edit(),armed=false;
    net.handle=(q,run)=>{
      if(q.op==='put'&&q.key===key(21)) throw Error('offline');
      if(armed&&q.op==='list') {
        armed=false;
        e.seed(21,owner==='own'?t.op.target:e.version(21));
        if(owner==='later') e.seed(22);
      }
      return run();
    };
    state(await c.save(t.op,t.change),'uncertain');
    armed=true;
    state(await c.check(t.op),'saved');
    assert.equal(c.current().version,owner==='own'?21:owner==='later'?23:22);
    assert.equal(c.current().operation,t.op.operationId);
    assert.equal(c.current().items.length,1);
    audit(net);
  }
  var e=environment();e.seed(20);await e.c.read();
  var t=e.edit(),races=0;
  e.net.handle=(q,run)=>{
    if(q.op==='put'&&races<2) e.seed(21+races++);
    return run();
  };
  state(await e.c.save(t.op,t.change),'paused');
  assert.equal(races,2);
  assert(!e.net.objects.has(e.key(23)));
  state(await e.c.retry(t.op),'saved');
  assert.equal(e.c.current().version,23);
}
async function confirmCorrupt() {
  var e=environment(),reads=0;
  e.seed(20);
  e.net.handle=(q,run)=>q.op==='get'&&++reads===1?new Response('broken'):run();
  state(await e.c.read(),'ready');
  assert.equal(reads,2);
  e.seed(21,'broken');reads=0;
  e.net.handle=(q,run)=>q.op==='get'&&++reads===2?e.net.error('AccessDenied',403):run();
  assert.equal(state(await e.c.read(),'failed').error,'denied');
  assert(!(await e.c.restore(20)).restore);
  reads=0;e.net.handle=(q,run)=>{if(q.op==='get')reads++;return run();};
  assert.equal(state(await e.c.read(),'readonly').error,'corrupt');
  assert.equal(reads,2);
}
async function concurrent() {
  var {net,c,seed,edit}=environment(), b=environment(net).c;
  seed(20);await Promise.all([c.read(),b.read()]);
  var x=edit(),y=edit(b);
  for (var r of await Promise.all([c.save(x.op,x.change),b.save(y.op,y.change)])) state(r,'saved');
  await c.read();await b.read();
  assert.equal(c.current().items.length,2);
  var row=c.current().items[0], l=c.begin(c.current(),[row.id]), r2=b.begin(b.current(),[row.id]);
  var change=tag=>({type:'item',item:{...row,tags:[tag]}});
  state(await c.save(l,change('pink')),'saved');
  assert(state(await b.save(r2,change('blue')),'conflict').differences);
  audit(net);
}
async function upload() {
  var {net,c,seed,media,X}=environment();
  seed(20);await c.read();
  var {op,change}=media(),count=0;
  net.handle=(q,run)=>q.op==='part'&&q.n===2&&++count<=4?net.error('InternalError',503):run();
  state(await c.save(op,change),'paused');
  assert.equal(count,4);assert.equal(net.uploads.size,1);
  assert.equal(op.sentBytes,8388608);
  state(await c.retry(op),'saved');
  assert.equal(count,5);
  assert.equal(net.calls.filter(q=>q.op==='part'&&q.n===1).length,1);
  assert(net.calls.some(q=>q.op==='parts'));
  assert.equal(net.uploads.size,0);
  var item=c.current().items[0],index=net.calls.findIndex(q=>q.op==='put'&&q.key.startsWith(X.catalog));
  for (var m of Object.values(item.files)) {
    assert(net.calls.slice(0,index).some(q=>q.op==='range'&&q.key===m.key));
  }
  var signature=JSON.stringify(item);
  assert(!/q-signature|blob:|FakeKey/.test(signature));
  assert.equal((await c.inventory()).length,0);
  audit(net);
  return {net,item,c};
}
async function cancel() {
  var {net,c,seed,media,edit}=environment();
  seed(20);await c.read();
  var t=media(),gate=deferred(),entered=deferred();
  net.handle=async(q,run)=>{
    if(q.op==='part'){entered.resolve();await gate.promise;}
    return run();
  };
  var job=c.save(t.op,t.change);
  await entered.promise;
  var cancel=c.cancel(t.op);assert.equal(cancel,c.cancel(t.op));
  state(await cancel,'cancelled');
  gate.resolve();state(await job,'cancelled');
  assert.equal(net.uploads.size,0);
  assert.equal(net.calls.filter(q=>q.op==='abort').length,1);
  var held=deferred(),verified=deferred(),once=true;
  net.handle=async(q,run)=>{
    var r=await run();
    if(once&&q.op==='range'&&r.ok){once=false;verified.resolve();await held.promise;}
    return r;
  };
  t=media(c,false);job=c.save(t.op,t.change);
  await verified.promise;
  state(await c.cancel(t.op),'unregistered');
  held.resolve();state(await job,'unregistered');
  var other=environment(net).c;
  await other.read();
  var groups=await other.inventory();
  assert.equal(groups.length,1);assert(!groups[0].pending);
  assert.deepEqual(plain(groups[0].missing),['thumb']);
  var draft=await other.recover(groups[0]);
  draft.asset.thumb=new Blob(['rebuilt'],{type:'image/jpeg'});
  assert(other.attach(draft.op,draft.asset));
  state(await other.save(draft.op,t.change),'saved');
  assert.equal(net.calls.filter(q=>q.op==='put'&&q.key===t.op.plan[0].key).length,1);
  assert.equal((await other.recover(groups[0])).item.id,t.op.itemIds[0]);
  audit(net);
}
async function refreshParts() {
  var {net,c,seed,media}=environment();
  seed(0);await c.read();
  var t=media(),src=t.op.payload.source;
  net.handle=(q,run)=>q.op==='part'&&q.n===2?net.error('InternalError',503):run();
  state(await c.save(t.op,t.change),'paused');
  net.handle=null;
  var other=environment(net), client=other.c;
  other.W.media.inspect=async()=>({type:src.type});
  other.W.media.prepare=async file=>({source:file,thumb:t.op.payload.thumb});
  await client.read();
  var row=(await client.inventory())[0];
  assert(row.pending&&row.reselect);
  await assert.rejects(client.recover(row,new Blob([src.slice(1),'x'],{type:src.type})),error('verify'));
  var recovered=await client.recover(row,src);
  assert(client.attach(recovered.op,recovered.asset));
  state(await client.save(recovered.op,t.change),'saved');
  assert.equal(net.calls.filter(q=>q.op==='part'&&q.n===1).length,1);
  assert.equal(net.calls.filter(q=>q.op==='init').length,1);
  assert.equal(client.current().operation,t.op.operationId);
  net.limit=1;
  assert.equal((await client.inventory()).length,0);
  assert(net.calls.filter(q=>q.prefix===other.X.media&&q.op==='list').length>=3);
  audit(net);
}
async function lostRestore() {
  var {net,c,seed,key}=environment();
  seed(20);seed(21,'broken');
  state(await c.read(),'readonly');
  var op=await c.restore(20), drop=true;
  net.handle=(q,run)=>{
    if (q.op==='put'&&drop) {drop=false; throw Error('offline');}
    return run();
  };
  state(await c.confirmRestore(op),'uncertain');
  assert.deepEqual(plain((await c.check(op)).next),['check','retry','cancel']);
  state(await c.retry(op),'saved');
  assert(net.objects.has(key(22))&&!net.objects.has(key(23)));
  audit(net);
}
async function restore() {
  var e=environment(),{net,c,seed,key,media,edit}=e;
  seed(19);await c.read();
  var t=media(c,false);
  state(await c.save(t.op,t.change),'saved');
  seed(21,'{');
  var old=new Map();
  for (var [k,b] of net.objects) old.set(k,digest(Buffer.from(await b.arrayBuffer())));
  state(await c.read(),'readonly');
  var x=edit();state(await c.save(x.op,x.change),'readonly');
  var cancel=await c.restore(20);
  state(c.cancel(cancel),'cancelled');
  state(await c.confirmRestore(cancel),'cancelled');
  assert(!net.objects.has(key(22)));
  var b=environment(net).c;
  state(await b.read(),'readonly');
  var a1=await c.restore(20),b1=await b.restore(20);
  var rs=await Promise.all([c.confirmRestore(a1),b.confirmRestore(b1)]);
  assert.deepEqual(rs.map(r=>r.state).sort(),['conflict','saved']);
  var winner=rs[0].state==='saved'?c:b, second=environment(net).c;
  assert.equal(winner.current().version,22);
  assert.equal(winner.current().restoredFrom,20);
  state(await winner.read(),'readonly');
  state(await second.read(),'readonly');
  await assert.rejects(winner.audit(),error('review'));
  await assert.rejects(winner.audit('wrong'),error('review'));
  assert(await winner.audit(await second.audit()));
  state(await winner.read(),'ready');
  for (var [k,hash] of old) assert.equal(digest(Buffer.from(await net.objects.get(k).arrayBuffer())),hash);
  assert(!net.objects.has(key(23)));
  seed(23,{...e.version(23),format:2});
  assert.equal((await winner.read()).error,'upgrade');
  assert(!(await winner.restore(20)).restore);
  audit(net);
}
async function preview() {
  var {net,c,seed,media,W,box,api}=environment();
  seed(20);await c.read();
  var t=media(c,false);state(await c.save(t.op,t.change),'saved');
  var item=c.current().items[0],n=0;
  net.handle=(q,run)=>q.op==='get'&&++n===1?net.error('AccessDenied',403):run();
  var blob=await c.fetchBlob(item.files.thumb);
  assert.equal(blob.size,2);assert.equal(n,2);assert.equal(net.calls.at(-1).expires,300);
  net.handle=()=>net.error('AccessDenied',403);
  var before=net.calls.length;
  await assert.rejects(c.fetchBlob(item.files.thumb),error('denied'));
  assert.equal(net.calls.length-before,2);
  net.handle=null;
  before=net.calls.length;
  await assert.rejects(api.fetchFile('ssorcon/media/sample',true,1073741824),error('verify'));
  assert.equal(net.calls.length,before);
  net.objects.set('ssorcon/media/sample',new Blob(['clip']));
  await api.fetchFile('ssorcon/media/sample',true,4);
  assert.equal(net.calls.at(-1).expires,1800);
  var used=[],freed=[],nodes={};
  box.URL={createObjectURL:b=>{used.push(b.size);return 'blob:sample'+used.length;},revokeObjectURL:url=>freed.push(url)};
  box.document={getElementById:k=>nodes[k]||(nodes[k]={})};
  var urls=W.mediaView.urls(c), sample=W.mediaView.art(item,urls,false);
  assert(!sample.includes('q-signature')&&!sample.includes('https:'));
  for (var tick=0;tick<12;tick++) await new Promise(setImmediate);
  assert.deepEqual(used,[2]);
  urls.clear();W.mediaView.art(item,urls,true);
  for (var tick=0;tick<12;tick++) await new Promise(setImmediate);urls.clear();
  assert.deepEqual(used,[2,3]);
  assert.deepEqual(freed,['blob:sample1','blob:sample2']);
  var wait=deferred();
  net.handle=async(q,run)=>{await wait.promise;return run();};
  W.mediaView.art(item,urls,true);urls.clear();wait.resolve();
  for (var tick=0;tick<12;tick++) await new Promise(setImmediate);
  assert.equal(used.length,2);
  audit(net);
}
async function pages() {
  var {net,c,seed,key}=environment();
  for (var j=0;j<10000;j++) net.objects.set(key(j),new Blob(['{}']));
  seed(10000);
  state(await c.read(),'ready');
  assert.equal(net.calls.length,2);
  assert.equal(net.calls[0].count,1);
  assert.equal(net.calls[1].key,key(10000));
  var all=await c.history();
  assert.equal(all.length,10001);assert.equal(new Set(all).size,10001);
  assert.equal(all[10000],0);
  assert.equal(net.calls.length,13);
  net.objects.set('ssorcon/media/fake-name.jpg',new Blob(['x']));
  var orphan=await c.inventory();
  assert(orphan[0].pending);
  assert(!JSON.stringify(orphan).includes('fake-name.jpg'));
  audit(net);
}
async function uploadFaults() {
  for (var failure of ['offline','lost','denied','invalid']) {
    var e=environment(),{c,net}=e;
    e.seed(20);await c.read();
    var t=e.media(),down=false;
    net.handle=async(q,run)=>{
      if (failure==='offline'&&q.op==='part'&&q.n===2) down=true;
      if (down) throw Error('offline');
      if (q.op==='complete') {
        if (failure==='lost') { await run(); throw Error('lost'); }
        if (failure==='denied') return net.error('AccessDenied',403);
        if (failure==='invalid') return net.error('InvalidPart',400);
      }
      return run();
    };
    var r=await c.save(t.op,t.change);
    if (failure==='lost') {
      state(r,'saved');
      assert.equal(c.current().version,21);
      assert.equal(net.calls.filter(q=>q.op==='complete').length,1);
    } else if (failure==='offline') {
      state(r,'uncertain');assert(!net.objects.has(e.key(21)));
      net.handle=null;
      state(await c.check(t.op),'paused');
      state(await c.retry(t.op),'saved');
      assert.equal(net.calls.filter(q=>q.op==='part'&&q.n===1).length,1);
    } else {
      assert.equal(state(r,'paused').error,failure==='denied'?'denied':'mergeRejected');
      assert.deepEqual(plain(r.next),['retry','cancel']);
      assert(!net.objects.has(e.key(21)));
      state(await c.cancel(t.op),'cancelled');
      assert.equal(net.uploads.size,0);
    }
    audit(net);
  }
}
async function responseHandling() {
  var {box,net,X,api}=environment(),alarm;
  net.handle=()=>new Response('OK');
  try {
    await Promise.race([Promise.all([
      assert.rejects(api.list(X.catalog),error('unknown')),
      assert.rejects(api.put(X.test+'sample',new Blob(['sample'])),error('unknown'))
    ]),
      new Promise((resolve,reject)=>{alarm=setTimeout(()=>reject(Error('callback stalled')),500);})]);
  } finally { clearTimeout(alarm); }
  // 模拟 3 个 60 秒间隔，接着分别模拟停滞和持续接收超过总时限。
  var now=0,timers=new Set();
  box.setTimeout=(fn,ms)=>{var t={fn,at:now+(ms||0)};timers.add(t);return t;};
  box.clearTimeout=t=>timers.delete(t);
  function tick(ms) {
    now+=ms;
    for (var t of timers) if(t.at<=now){timers.delete(t);t.fn();}
  }
  for (var mode of ['progress','idle','limit']) {
    var count=mode==='limit'?32:3;
    net.handle=(q,run,signal)=>{
      var n=0;
      return {ok:true,status:200,headers:new Headers({'content-length':count}),
        body:{getReader:()=>({read:async()=>{
          if(n++===count)return {done:true};
          tick(mode==='idle'?91000:60000);
          if(signal.aborted) throw Error('aborted');
          return {value:new Uint8Array([1])};
        }})}};
    };
    var result=api.fetchFile(X.media+'sample',false,count);
    if(mode==='progress') assert.equal((await result).size,3);
    else await assert.rejects(result,error('offline'));
    assert.equal(timers.size,0);
  }
}
async function mediaActions() {
  var e=environment(),{box,c,W,net}=e;
  e.seed(0);await c.read();
  var t=e.media(c,false);state(await c.save(t.op,t.change),'saved');
  var item=c.current().items[0],link,aborted=false,notes=[];
  var urls=W.mediaView.urls(c);
  box.document={createElement:()=>({click(){link={target:this.target,rel:this.rel};}}),
    body:{appendChild(){},removeChild(){}}};
  urls.download(item,false,()=>assert.fail());
  assert.deepEqual(link,{target:'_blank',rel:'noopener noreferrer'});
  var key=item.files.thumb.key.replace('.st/thumb.','.scp/clip.').replace('.jpeg','.mp4');
  var clip={files:{source:{size:1073741824,type:'video/mp4'},clip:{...item.files.thumb,role:'clip',type:'video/mp4',key}}};
  var start=deferred(),button={disabled:false};
  net.handle=(q,run,signal)=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>{aborted=true;reject(Error('cancelled'));});
    start.resolve();
  });
  var job=urls.play(clip,button,text=>notes.push(text));
  await start.promise;
  assert.equal(net.calls.at(-1).key,key);assert.equal(net.calls.at(-1).expires,1800);
  urls.clear();
  assert(aborted);
  await job;
  assert.deepEqual(notes,[]);
  net.handle=()=>net.error('AccessDenied',403);
  button={disabled:false};
  await urls.play(clip,button,text=>notes.push(text));
  assert.equal(button.disabled,false);
  assert.equal(notes.length,1);
  assert.match(notes[0],/取回失败.*重试/);
  assert.doesNotMatch(notes[0],/fakeSecret|q-signature|fake-name/);
}
async function transferCost() {
  var {net,c,media,seed,key}=environment();
  seed(19);await c.read();
  var t=media(c,false);
  state(await c.save(t.op,t.change),'saved');
  function downloads(){return net.calls.filter(q=>['get','range'].includes(q.op)&&q.key.startsWith('ssorcon/media/')).length;}
  seed(21,'bad');net.calls.length=0;
  state(await c.read(),'readonly');
  var op=await c.restore(20);
  assert.equal(downloads(),0);
  state(await c.confirmRestore(op),'saved');
  assert.equal(downloads(),2);
  var b=environment(net).c;state(await b.read(),'readonly');
  var code=await b.audit();
  assert(await c.audit(code));assert.equal(downloads(),2);
  // 列表仍有相同长度的对象，但 ETag 已变，不能复用旧核验。
  var source=c.current().items[0].files.source;
  net.objects.set(source.key,new Blob(['abc']));
  await assert.rejects(b.audit(code),error('review'));
  net.objects.delete(source.key);
  await assert.rejects(b.audit(),error('verify'));
  assert.equal(downloads(),2);

  var q=environment();net=q.net;q.seed(0);await q.c.read();
  var m=q.media(q.c,false);
  net.handle=(call,run)=>{if(call.op==='put'&&call.key===q.key(1))throw Error('offline');return run();};
  state(await q.c.save(m.op,m.change),'uncertain');
  net.handle=null;
  var other=environment(net).c;await other.read();net.calls.length=0;
  var rows=await other.inventory();
  assert.equal(downloads(),0);
  var task=await other.recover(rows[0]);
  assert.equal(downloads(),1);
  assert(other.attach(task.op,task.asset));
  state(await other.save(task.op,m.change),'saved');
  assert.equal(downloads(),2);
  assert.equal((await other.recover(rows[0])).item.id,m.op.itemIds[0]);
  assert.equal(downloads(),2);
}
async function settings() {
  var raw=null;
  var storage={read:()=>raw,write:v=>{raw=v;}};
  function tab(noSdk,watch) {
    var {W,box,net}=environment(),nodes={},events={},sync,changes=0;
    if(noSdk) box.COS=undefined;
    var el=k=>nodes[k]||(nodes[k]={value:''});
    box.document={getElementById:el};box.confirm=()=>true;
    box.addEventListener=(k,f)=>events[k]=f;
    function replace(s) {changes++;sync=W.sync.client(s);}
    var closes=[], connect=W.cos.connect;
    W.cos.connect=function (config) {
      var api=connect(config),close=api.close,index=closes.length;
      closes.push(0);
      api.close=function () {closes[index]++;close();};
      return api;
    };
    if(watch) box.confirm=watch.confirm;
    var cloud=W.cloud.setup(storage,{replace,busy:()=>!!watch,hold:()=>{watch.held=true;}});
    replace(cloud.current());
    function fill(values) {
      for(var k in values) {el('cos'+k).value=values[k];el('cos'+k).oninput();}
    }
    return {el,net,cloud,fill,closes,sync:()=>sync,change:()=>events.storage({key:'ssorcon.cos.config'}),changes:()=>changes};
  }
  var noSdk=tab(true);
  state(await noSdk.sync().read(),'ready');
  noSdk.fill(config);
  await noSdk.el('cosTest').onclick();
  assert(noSdk.el('cosSave').disabled);
  assert.equal(noSdk.net.calls.length,0);
  var a=tab();state(await a.sync().read(),'ready');
  assert.equal(a.net.calls.length,0);
  a.fill(config);
  assert(!raw);a.el('cosSave').onclick();assert(!raw);
  await a.el('cosTest').onclick();assert(!a.el('cosSave').disabled);
  assert.deepEqual(a.closes,[1],'试连通过也必须关闭临时连接');
  assert(!raw);a.el('cosSave').onclick();
  assert.deepEqual(a.closes,[1,0]);
  assert.deepEqual(JSON.parse(raw),config);
  var failedSdk=tab(true);
  assert.equal((await failedSdk.sync().read()).error,'sdk');
  assert(failedSdk.sync().cloud);
  assert.equal(failedSdk.net.calls.length,0);
  var b=tab(),reopen=tab();
  for (var p of [a,b,reopen]) {
    assert(p.sync().cloud);assert.equal((await p.sync().read()).error,'empty');
  }
  a.el('cosDisconnect').onclick();assert.equal((await a.sync().read()).error,'disconnected');
  assert.deepEqual(a.closes,[1,1],'断开时停用旧连接');
  assert.deepEqual(JSON.parse(raw),config);a.el('cosReconnect').onclick();
  assert.equal((await a.sync().read()).error,'empty');
  var gate=deferred();
  a.net.handle=async(q,run)=>{await gate.promise;return run();};
  var pending=a.el('cosTest').onclick();
  a.fill(config);gate.resolve();await pending;
  assert(a.el('cosSave').disabled);
  var newer={...config,SecretId:'NextId',SecretKey:'NextKey'};
  a.fill(newer);a.net.handle=()=>a.net.error('AccessDenied',403);
  await a.el('cosTest').onclick();
  assert(a.el('cosSave').disabled);assert.match(a.el('cosMessage').textContent,/禁用/);
  assert.equal(a.closes.at(-1),1,'失败的试连也必须关闭');
  assert(!/fakeSecret|q-signature|fake-name/.test(a.el('cosMessage').textContent));
  assert.deepEqual(JSON.parse(raw),config);
  a.net.handle=null;await a.el('cosTest').onclick();
  var write=storage.write;storage.write=()=>{};
  a.el('cosSave').onclick();assert.match(a.el('cosMessage').textContent,/保存未完成/);
  assert.deepEqual(JSON.parse(raw),config);
  var attempts=0;
  storage.write=value=>{raw=value;if(++attempts===1)throw Error('write then fail');};
  a.el('cosSave').onclick();
  assert.equal(attempts,2);
  assert.deepEqual(JSON.parse(raw),config,'已经改写才抛错，也要恢复旧值');
  assert.match(a.el('cosMessage').textContent,/保存未完成/);
  storage.write=write;
  var stale=tab();stale.fill({...newer,SecretId:'OutdatedId'});
  await stale.el('cosTest').onclick();assert(!stale.el('cosSave').disabled);
  var old=b.sync(),hold=deferred();
  b.net.handle=async(q,run)=>{await hold.promise;return run();};
  var late=old.read();
  a.el('cosSave').onclick();b.change();
  assert.equal(a.closes[2],1,'成功更换后关闭原连接');
  assert.equal(b.closes[0],1);
  stale.el('cosSave').onclick(); // storage 事件尚未送达，主动读回检测到别处已改配置
  assert.match(stale.el('cosMessage').textContent,/其他标签页/);
  assert(stale.el('cosSave').disabled);
  assert.deepEqual(JSON.parse(raw),newer);
  hold.resolve();state(await late,'failed');
  assert.deepEqual(JSON.parse(raw),newer);assert.equal(b.el('cosSecretKey').value,newer.SecretKey);
  b.net.handle=()=>b.net.error('AccessDenied',403);
  assert.equal((await b.sync().read()).error,'denied');assert(b.sync().cloud);
  var watch={confirm:()=>{assert.equal(held.closes[0],1);watch.asked=true;return false;}};
  var held=tab(false,watch),original=held.sync();
  a.el('cosForget').onclick();b.change();reopen.change();held.change();
  assert(watch.asked&&watch.held&&held.cloud.waiting());
  assert.equal(held.sync(),original);
  assert.equal(held.el('cosSecretKey').value,'');
  assert.equal(held.el('cosSecretId').value,'');
  assert.equal((await original.read()).error,'disconnected');
  assert.equal(held.net.calls.length,0);
  assert.equal(held.el('cosReconnect').hidden,false);

  assert.deepEqual(Object.keys(JSON.parse(raw)),['Bucket','Region']);
  for (p of [a,b,reopen]) {
    assert.equal(p.el('cosSecretId').value,'');assert.equal(p.el('cosSecretKey').value,'');assert(!p.sync().cloud);
  }
  raw='{malformed';
  var damaged=tab();
  assert.match(damaged.el('cosMessage').textContent,/配置损坏.*忘记密钥/);
  damaged.fill(config);await damaged.el('cosTest').onclick();damaged.el('cosSave').onclick();
  assert.match(damaged.el('cosMessage').textContent,/配置损坏.*忘记密钥/);
  assert.equal(raw,'{malformed');
  damaged.el('cosForget').onclick();assert.equal(raw,null);
  raw=JSON.stringify(config);
  var broken=tab();storage.write=()=>{};broken.el('cosForget').onclick();
  assert.match(broken.el('cosMessage').textContent,/清除未完成/);
  assert(broken.sync().cloud);
  assert.equal((await broken.sync().read()).error,'storage');
}
(async()=>{
  for (var fn of [probe,claim,knownVersion,missing,lostTwice,checkRace,confirmCorrupt,concurrent,upload,cancel,refreshParts,restore,lostRestore,preview,pages,settings,uploadFaults,responseHandling,mediaActions,transferCost]) {
    await fn();
    console.log('COS mock passed',fn.name);
  }
  for (var e of envs) {
    assert.equal(e.logs.length,0);
    assert.equal(e.accesses.length,0);
  }
  console.log('workspace COS tests passed');
})().catch(e=>{
  console.error('COS mock failed',e instanceof Error?e.name:'unexpected rejection',
    String(e.stack||'').split('\n').filter(s=>s.includes('workspace-cos.test.js:')).slice(0,2));
  process.exitCode=1;
});
