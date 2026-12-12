// 严禁回落真实网络。仅在内存里处理 SDK 发出的 HTTP 方法、头、XML 和 Blob。
var fs = require('fs'), vm = require('vm'), crypto = require('crypto');
var config = {Bucket:'fake-1000000000',Region:'ap-fake',SecretId:'FakeId',SecretKey:'FakeKey'};
function context(net,storage) {
  var logs = [], accesses = [];
  var box = {Blob,URL,btoa,Uint8Array,ArrayBuffer,AbortController,crypto:crypto.webcrypto,console:{},
    navigator:{userAgent:'Mock'},setTimeout,clearTimeout,fetch:net.fetch, localStorage:storage || {
      getItem:k=>accesses.push(k),setItem:k=>accesses.push(k),removeItem:k=>accesses.push(k)
    }};
  for (var k of ['log','error','debug','warn','info']) box.console[k] = (...args)=>logs.push(args);
  box.window = box;
  vm.createContext(box);
  for (var s of ['catalog','media','files','sync','sdk','cos','cos-files','cos-store','cloud','views','media-view']) {
    var path = s==='sdk' ? 'assets/cos/cos-js-sdk-v5.min.js' : 'workspace/'+s+'.js';
    if (fs.existsSync(path)) vm.runInContext(fs.readFileSync(path,'utf8'),box,{filename:path});
  }
  return {box,logs,accesses,W:box.Workspace};
}
function mock() {
  var objects = new Map(), uploads = new Map(), count = 0, calls = [];
  var tags=new WeakMap(), serial=0;
  function etag(b) {
    if(!tags.has(b)) tags.set(b,'mock-'+(++serial));
    return tags.get(b);
  }
  function error(code,status) {
    return new Response('<Error><Code>'+code+'</Code><Message>fakeSecret https://invalid/?q-signature=fake fake-name.jpg</Message></Error>',{status});
  }
  function reply(tag,content) {return new Response('<'+tag+'>'+content+'</'+tag+'>');}
  function md5(blob) {return blob.arrayBuffer().then(b=>crypto.createHash('md5').update(Buffer.from(b)).digest('hex'));}
  var net = {objects,uploads,calls,error,fetch:async (url,opt)=>{
    var u = new URL(url), q=u.searchParams, method=opt.method, key=u.pathname.slice(1);
    var h=new Headers(opt.headers), id=q.get('uploadId'), init=q.has('uploads'), prefix=q.get('prefix');
    var op=method==='DELETE'?'abort':method==='POST'?init?'init':'complete':method==='PUT'?id?'part':'put':
      !key?init?'tasks':'list':id?'parts':h.has('Range')?'range':'get';
    var call={key,op,id,prefix,host:u.host,guard:h.get('x-cos-forbid-overwrite'),n:+q.get('partNumber'),
      signed:(h.get('Authorization')||'').includes('x-cos-forbid-overwrite'),expires:(q.get('q-sign-time')||'').split(';').reduce((a,b)=>b-a),
      count:+q.get('max-keys'),secure:u.protocol==='https:'&&opt.redirect==='error'&&opt.cache==='no-store',
      authorized:h.has('Authorization')||q.has('q-signature')};
    calls.push(call);
    async function run() {
      if (!key) {
        if (!prefix || !prefix.startsWith('ssorcon/')) return error('AccessDenied',403);
        var marker=q.get('marker')||q.get('key-marker')||'';
        var rows=(init?Array.from(uploads.values()):Array.from(objects,([key,b])=>({key,size:b.size,tag:etag(b)})))
          .filter(r=>r.key.startsWith(prefix)&&r.key>marker).sort((a,b)=>a.key<b.key?-1:1);
        var page=rows.slice(0,Math.min(net.limit||1000,+q.get('max-keys')||1000)), next=rows.length>page.length;
        var body='<Prefix>'+prefix+'</Prefix><IsTruncated>'+next+'</IsTruncated>';
        if (next) body+=init?'<NextKeyMarker>'+page.at(-1).key+'</NextKeyMarker><NextUploadIdMarker>'+page.at(-1).id+'</NextUploadIdMarker>':
          '<NextMarker>'+page.at(-1).key+'</NextMarker>';
        for (var r of page) body+=init?'<Upload><Key>'+r.key+'</Key><UploadId>'+r.id+'</UploadId><Initiated>2026-12-13T00:00:00Z</Initiated></Upload>':
          '<Contents><Key>'+r.key+'</Key><ETag>'+r.tag+'</ETag><Size>'+r.size+'</Size><LastModified>2026-12-13T00:00:00Z</LastModified></Contents>';
        return reply(init?'ListMultipartUploadsResult':'ListBucketResult',body);
      }
      if (['put','init','complete'].includes(op)) {
        if (call.guard!=='true') return error('AccessDenied',403);
        if (objects.has(key)) return error('FileAlreadyExists',409);
      }
      if (op==='init') {
        id='upload'+(++count);
        uploads.set(id,{id,key,parts:[],type:h.get('content-type')});
        return reply('InitiateMultipartUploadResult','<Key>'+key+'</Key><UploadId>'+id+'</UploadId>');
      }
      if (id) {
        var task=uploads.get(id);
        if (!task || task.key!==key) return error('NoSuchUpload',404);
        if (op==='abort') {uploads.delete(id);return new Response(null,{status:204});}
        if (op==='parts') {
          var xml='<Key>'+key+'</Key><UploadId>'+id+'</UploadId><IsTruncated>false</IsTruncated>';
          for (var [index,b] of task.parts.entries()) if(b) xml+='<Part><PartNumber>'+(index+1)+'</PartNumber><Size>'+b.size+'</Size><ETag>"'+await md5(b)+'"</ETag></Part>';
          return reply('ListPartsResult',xml);
        }
        if (op==='part') {
          var sum=await md5(opt.body);
          if (h.has('content-md5') && h.get('content-md5')!==Buffer.from(sum,'hex').toString('base64')) return error('BadDigest',400);
          task.parts[call.n-1]=opt.body;
          return new Response('',{headers:{etag:'"'+sum+'"'}});
        }
        if (!String(opt.body).includes('CompleteMultipartUpload')) return error('MalformedXML',400);
        objects.set(key,new Blob(task.parts,{type:task.type}));uploads.delete(id);
        return reply('CompleteMultipartUploadResult','<Key>'+key+'</Key><ETag>done</ETag>');
      }
      if (op==='put') { objects.set(key,opt.body);return new Response('',{headers:{etag:'done'}}); }
      var file=objects.get(key);
      if (!file) return error('NoSuchKey',404);
      var headers={'content-type':file.type,'content-length':file.size};
      if (op==='range') {
        var [a,z]=h.get('Range').slice(6).split('-').map(Number);
        headers['content-range']='bytes '+a+'-'+z+'/'+file.size;
        headers['content-length']=z-a+1;
        return new Response(file.slice(a,z+1),{status:206,headers});
      }
      return new Response(file,{headers});
    }
    return net.handle?net.handle(call,run,opt.signal):run();
  }};
  return net;
}
module.exports={config,context,mock};
