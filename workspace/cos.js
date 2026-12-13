// COS 1.10.1 只负责低层接口、签名与解析。收发边界锁定域名，拒绝跳转和旧连接。
(function () {
  'use strict';
  var W = window.Workspace, root = 'ssorcon/', catalog = root + 'catalog/', media = root + 'media/', test = root + 'test/';
  var guard = 'x-cos-forbid-overwrite';
  var hints = {
    config: '补配置，请填完整桶名、地域和两项密钥。',
    bucket: '检查桶名和地域，请使用带数字后缀的完整桶名与地域代码。',
    denied: '检查授权或设备时间。先查密钥是否因超过 90 天未使用被禁用，去控制台重新启用或换新的，再查子账号权限和设备时间。',
    offline: '检查网络或跨域，请核对当前网页来源和桶的跨域规则。',
    sdk: '云端工具未加载或浏览器不支持，请刷新或更换浏览器。',
    protection: '防覆盖或读回核验未通过，请检查桶策略、版本控制和跨域设置。',
    disconnected: '已断开连接，请到云端存储重新连接。',
    empty: '尚未建库，请到云端存储确认建库。',
    stale: '云端目录还没更新，请稍后重试。',
    missing: '未读到指定版本的云端目录，请稍后重试。',
    mismatch: '同一版云端目录的内容不一致，已只读，请刷新后重试。',
    corrupt: '目录损坏，已只读。请到云端存储恢复历史目录。',
    review: '恢复后只读，请在另一台设备复查目录。',
    upgrade: '目录格式较新，已只读，请升级工作台。',
    mergeRejected: '云端拒绝合并分块，请检查上传权限与分块状态后重试。',
    badConfig: '本机云配置损坏，请点「忘记密钥」清除损坏的配置，再重新填写并测试。',
    storage: '无法核实浏览器存储，请检查站点权限后重试。',
    unknown: '请依次检查配置、桶名和地域、密钥状态与授权、设备时间、网络和跨域。'
  };
  function hint(code) { return Object.prototype.hasOwnProperty.call(hints,code) ? hints[code] : hints.unknown; }
  function host(c) {
    if (!c || !c.Bucket || !c.Region || !c.SecretId || !c.SecretKey) throw 'config';
    var name = c.Bucket + '.cos.' + c.Region + '.myqcloud.com';
    if (name.length > 60 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-[0-9]+$/.test(c.Bucket) ||
        !/^[a-z]{2,4}-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(c.Region)) throw 'bucket';
    if (!/^[a-zA-Z0-9_-]+$/.test(c.SecretId) || !/^[a-zA-Z0-9_+\/=-]+$/.test(c.SecretKey)) throw 'config';
    return name;
  }
  function errorCode(text) {
    // 只接受错误信封里的 Code，不从 Message、HTML 或其他代理故障页推断对象缺失。
    var match = /^\s*(?:<\?xml[^>]*>\s*)?<Error(?:\s[^>]*)?>\s*<Code>([a-zA-Z]+)<\/Code>[\s\S]*<\/Error>\s*$/.exec(text);
    return match ? match[1] : 'Unknown';
  }
  function classify(status, code) {
    if (status === 409) return 409;
    if (code === 'MergeRejected') return 'mergeRejected';
    if (status === 404 && code === 'NoSuchKey') return 'missing';
    if (status === 404 && code === 'NoSuchUpload') return 'noUpload';
    if (/^(NoSuchBucket|InvalidBucketName|InvalidRegion|PermanentRedirect)$/.test(code)) return 'bucket';
    if (status === 401 || status === 403 || /^(SignatureDoesNotMatch|RequestTimeTooSkewed|InvalidAccessKeyId)$/.test(code)) return 'denied';
    if (!status || status >= 500) return 'offline';
    return 'unknown';
  }
  function path(key) {
    if (!/^ssorcon\/(catalog|media|test)\/[a-zA-Z0-9./_-]*$/.test(key) || /(^|\/)\.\.?($|\/)/.test(key)) throw 'unknown';
    return key;
  }
  var idleMs = 90000, totalMs = 30 * 60000;
  function connect(c) {
    var domain = host(c), origin = 'https://' + domain + '/', closed = false, pending = [];
    if (typeof window.COS !== 'function' || window.COS.version !== '1.10.1' ||
        typeof window.fetch !== 'function' || typeof AbortController !== 'function' || typeof Blob !== 'function') throw 'sdk';
    function check() { if (closed) throw 'disconnected'; }
    async function send(url, method, headers, body, consume, signal) {
      check();
      if (url.indexOf(origin) !== 0) throw 'bucket';
      if (signal && signal.aborted) throw 'cancelled';
      var controller = new AbortController(), idle, deadline, reader;
      function abort() { controller.abort(); }
      function progress() {
        clearTimeout(idle);
        idle = setTimeout(abort,idleMs);
      }
      async function read(res,limit) {
        // 旧内核无法观察响应体进度，收到头部后只保留总时限。
        if (!res.body || typeof res.body.getReader !== 'function' || (!limit && !Blob.prototype.text)) {
          clearTimeout(idle);
          return limit ? res.blob() : res.text();
        }
        reader = res.body.getReader();
        var chunks = [], size = 0;
        for (;;) {
          var chunk = await reader.read();
          if (controller.signal.aborted) throw 'offline';
          if (chunk.done) break;
          if (!chunk.value.byteLength) continue;
          progress();
          size += chunk.value.byteLength;
          if (limit && size > limit) { abort(); throw 'verify'; }
          chunks.push(chunk.value);
        }
        var blob = new Blob(chunks);
        return limit ? blob : blob.text();
      }
      pending.push(controller);
      if (signal) signal.addEventListener('abort',abort);
      deadline = setTimeout(abort,totalMs);
      progress();
      try {
        var res = await window.fetch(url,{ method:method, headers:headers, body:body, signal:controller.signal,
          credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer' });
        check();
        if (controller.signal.aborted) throw 'offline';
        progress();
        var value = await consume(res,read);
        check();
        if (controller.signal.aborted) throw 'offline';
        return value;
      } catch (e) {
        check();
        if (signal && signal.aborted) throw 'cancelled';
        if (['verify','missing','denied','bucket','unknown','expired'].indexOf(e) >= 0) throw e;
        throw 'offline';
      } finally {
        clearTimeout(idle);
        clearTimeout(deadline);
        if (reader && reader.releaseLock) reader.releaseLock();
        if (signal) signal.removeEventListener('abort',abort);
        pending.splice(pending.indexOf(controller),1);
      }
    }
    // 拒绝将响应正文、签名或原始异常交给上层。仅 UploadPart 和读请求使用 SDK 自带的有限重试。
    function request(opt, callback) {
      var url = opt.url, headers = {}, write = opt.method !== 'GET' && opt.method !== 'HEAD';
      var retry = !write || opt.action === 'name/cos:UploadPart';
      Object.keys(opt.qs || {}).forEach(function (key) {
        if (opt.qs[key] != null) url += (url.indexOf('?') < 0 ? '?' : '&') + encodeURIComponent(key) + '=' + encodeURIComponent(opt.qs[key]);
      });
      Object.keys(opt.headers).forEach(function (k) {
        if (!/^(host|origin|user-agent|content-length)$/i.test(k)) headers[k] = opt.headers[k];
      });
      function finish(result) {
        try { callback(result); }
        catch (e) {
          // SDK 解析非结构化成功响应时可能抛错。走同一请求的失败回调，不交出原文。
          callback({statusCode:400, error:new Error('invalid response')});
        }
      }
      send(url,opt.method,headers,opt.body,async function (res,read) {
        var body = await read(res), h = {}, status = res.status;
        ['etag','content-length','content-type'].forEach(function (k) { var v = res.headers.get(k); if (v) h[k] = v; });
        if (!res.ok || /^\s*(?:<\?xml[^>]*>\s*)?<Error[ >]/.test(body)) {
          var code = errorCode(body);
          if (res.ok || (!retry && status >= 500)) status = 400;
          if (opt.action === 'name/cos:CompleteMultipartUpload' &&
              ((res.status >= 400 && res.status < 500 && [403,401,408,409,429].indexOf(res.status) < 0) ||
              (res.ok && code !== 'Unknown'))) code = 'MergeRejected';
          body = '<Error><Code>' + code + '</Code></Error>';
        }
        return { statusCode:status, headers:h, body:body };
      }).then(finish,function () {
        finish({ error:new Error(retry && !closed ? 'CORS blocked or network error' : 'offline') });
      });
      return { abort:function () {} };
    }
    var sdk = new window.COS({ SecretId:c.SecretId, SecretKey:c.SecretKey, Domain:domain, Protocol:'https:',
      Request:request, EnableLog:false, EnableLogcat:false, AutoSwitchHost:false, CorrectClockSkew:false,
      ChunkRetryTimes:0, FileParallelLimit:1, ChunkParallelLimit:1 });
    var bucket = c.Bucket, region = c.Region;
    c = null;
    function params(key) {
      check();
      var p = { Bucket:bucket, Region:region, Headers:{} };
      if (key) p.Key = path(key);
      return p;
    }
    function call(method, p) {
      return new Promise(function (resolve,reject) {
        var timer = setTimeout(function () { reject('offline'); },4*totalMs+10000);
        try {
          check();
          sdk[method](p,function (err,r) {
            clearTimeout(timer);
            if (closed) return reject('disconnected');
            if (err) return reject(classify(err.statusCode,err.code || (err.error && err.error.Code)));
            if (!r || r.Error || (r.statusCode !== 200 && !(method === 'multipartAbort' && r.statusCode === 204))) return reject('unknown');
            resolve(r);
          });
        } catch (e) { clearTimeout(timer); reject(closed ? 'disconnected' : 'unknown'); }
      });
    }
    function write(key, mode, type) {
      var p = params(key);
      if (mode !== undefined && key.indexOf(test) !== 0) throw 'protection';
      if (mode !== 'omit') p.Headers[guard] = mode === 'false' ? 'false' : 'true';
      if (type) p.Headers['Content-Type'] = type;
      return p;
    }
    function put(key,blob,mode) {
      var p = write(key,mode,blob.type);
      p.SkipTask = true;
      p.Body = blob;
      return call('putObject',p);
    }
    function get(key) { return call('getObject',params(key)).then(function (r) { return r.Body; }); }
    async function list(prefix,uploads,first) {
      path(prefix);
      var p = params(), rows = [], seen = Object.create(null);
      p.Prefix = prefix;
      if (uploads) p.MaxUploads = 1000;
      else p.MaxKeys = first ? 1 : 1000;
      for (;;) {
        var result = await call(uploads ? 'multipartList' : 'getBucket',p);
        var page = uploads ? result.Upload : result.Contents, more = String(result.IsTruncated);
        if (result.Prefix !== prefix || !Array.isArray(page) || !/^(true|false)$/.test(more) ||
            (more === 'true' && !page.length) || (first && page.length > 1)) throw 'unknown';
        page.forEach(function (row) {
          if (typeof row.Key !== 'string' || row.Key.indexOf(prefix) !== 0) throw 'unknown';
          rows.push(row);
        });
        if (first || more === 'false') return rows;
        var next = uploads ? result.NextKeyMarker : result.NextMarker, id = uploads ? result.NextUploadIdMarker : '';
        if (!next || next.indexOf(prefix) !== 0 || seen[next + ':' + id]) throw 'unknown';
        seen[next + ':' + id] = true;
        if (uploads) { p.KeyMarker = next; p.UploadIdMarker = id; }
        else p.Marker = next;
      }
    }
    async function init(key,type,mode) {
      var r = await call('multipartInit',write(key,mode,type));
      if (!r.UploadId || r.Key !== key) throw 'verify';
      return r.UploadId;
    }
    async function upload(key,id,n,blob,md5) {
      var p = params(key);
      p.Body = blob;
      p.UploadId = id;
      p.PartNumber = n;
      if (md5) p.Headers['Content-MD5'] = md5;
      var r = await call('multipartUpload',p);
      if (!r.ETag) throw 'verify';
      return { PartNumber:n, ETag:r.ETag };
    }
    async function complete(key,id,parts,mode) {
      var p = write(key,mode);
      p.UploadId = id;
      p.Parts = parts;
      var r = await call('multipartComplete',p);
      if (!r.ETag || r.Key !== key) throw 'verify';
    }
    function abort(key,id) {
      if (!id) throw 'verify';
      var p = params(key);
      p.UploadId = id;
      return call('multipartAbort',p);
    }
    async function parts(key,id) {
      var p = params(key);
      p.UploadId = id;
      p.MaxParts = 1000; // 2 GB / 8 MB 最多 256 块
      var r = await call('multipartListPart',p);
      if (r.Key !== key || r.UploadId !== id || String(r.IsTruncated) !== 'false') throw 'verify';
      return r.Part;
    }
    function signed(key,video) {
      var p = params(key), url;
      p.Sign = true;
      p.Expires = video ? 1800 : 300;
      try { url = sdk.getObjectUrl(p); } catch (e) { throw 'unknown'; }
      if (!url || url.indexOf(origin + key + '?') !== 0 || url.indexOf('q-signature=') < 0) throw 'unknown';
      return url;
    }
    async function fetchFile(key,video,size,start,signal) {
      var range = start != null, length = range ? Math.min(W.media.block,size-start) : size;
      if (!(length > 0) || (!range && length > (video ? W.media.limit : 52428800))) throw 'verify';
      var span = start + '-' + (start + length - 1);
      function once() {
        return send(signed(key,video),'GET',range ? {Range:'bytes=' + span} : {},undefined,async function (res,read) {
          if (!res.ok) {
            var code = errorCode(await read(res));
            if (res.status === 403) throw 'expired';
            throw classify(res.status,code);
          }
          if (+res.headers.get('content-length') !== length || (range && (res.status !== 206 ||
              res.headers.get('content-range') !== 'bytes ' + span + '/' + size))) throw 'verify';
          var blob = await read(res,length);
          if (blob.size !== length) throw 'verify';
          return blob;
        },signal);
      }
      for (var i = 0; i < 2; i++) {
        try { return await once(); }
        catch (e) { if (e !== 'expired') throw e; }
      }
      throw 'denied';
    }
    function close() {
      closed = true;
      pending.forEach(function (controller) { controller.abort(); });
      sdk.options.SecretId = sdk.options.SecretKey = '';
    }
    return { list:list, get:get, put:put, init:init, upload:upload, complete:complete, abort:abort, parts:parts,
      signed:signed, fetchFile:fetchFile, close:close };
  }
  W.cos = { connect:connect, host:host, hint:hint, catalog:catalog, media:media, test:test };
})();
