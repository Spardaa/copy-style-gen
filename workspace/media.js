// 本机解码与预览。正式页和独立真机检查页复用，同一时间只读一个分块。
(function () {
  'use strict';
  var W = window.Workspace, MB = 1024 * 1024, block = 8 * MB, limit = 30 * MB;
  var errors = {
    imageSize: '图片不能超过 50 MB，请先缩小图片。',
    videoSize: '视频不能超过 2 GB，请分段或压缩后再选。',
    clipSize: '短预览不能超过 30 MB，请另选一段短片。',
    format: '文件格式不符，请转换成 JPEG、PNG、WebP、GIF 或可播放的 MP4、MOV、WebM。',
    pixels: '画面尺寸过大，请先降低分辨率或换电脑处理。',
    decode: '本机无法安全读取，请转成 JPEG 或 H.264 MP4，或换电脑处理。',
    read: '读取中断，请重新选择原文件。', cancelled: '已取消'
  };
  function message(e) { return typeof e === 'string' && Object.prototype.hasOwnProperty.call(errors, e) ? errors[e] : errors.decode; }
  async function bytes(file, start, length) {
    try {
      var piece = file.slice(start, Math.min(file.size, start + Math.min(block, length)));
      if (typeof piece.arrayBuffer === 'function') return new Uint8Array(await piece.arrayBuffer());
      return await new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onerror = reader.onabort = function () { reject('read'); };
        reader.onload = function () { resolve(new Uint8Array(reader.result)); };
        reader.readAsArrayBuffer(piece);
      });
    } catch (e) { throw 'read'; }
  }
  function pixels(w, h, video) {
    if (!(w > 0 && h > 0)) throw 'decode';
    if (w > 16384 || h > 16384 || w * h > (video ? 7680 * 4320 : 50000000)) throw 'pixels';
  }
  // 在解码前检查容器和图片尺寸，扩展名及选择器给出的 MIME 不作为凭据。
  function header(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    function str(i, n) { return String.fromCharCode.apply(null, b.subarray(i, i + n)); }
    function photo(mime, w, h) { pixels(w, h, false); return { type: 'image/' + mime, video: false }; }
    if (b.length < 24) throw 'format';
    if (v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && str(12,4) === 'IHDR') {
      return photo('png', v.getUint32(16), v.getUint32(20));
    }
    if (/^GIF8[79]a$/.test(str(0,6))) return photo('gif', v.getUint16(6,true), v.getUint16(8,true));
    if (str(0,4) === 'RIFF' && str(8,4) === 'WEBP' && b.length >= 30) {
      var code = str(12,4);
      if (code === 'VP8X') return photo('webp', 1 + (v.getUint16(24,true) + b[26] * 65536),
        1 + (v.getUint16(27,true) + b[29] * 65536));
      if (code === 'VP8L' && b[20] === 47) return photo('webp', 1 + (v.getUint16(21,true) & 16383),
        1 + ((v.getUint32(21,true) >>> 14) & 16383));
      if (code === 'VP8 ') return photo('webp', v.getUint16(26,true) & 16383, v.getUint16(28,true) & 16383);
    }
    if (v.getUint16(0) === 0xffd8) {
      var i = 2;
      while (i + 9 < b.length && b[i++] === 255) {
        while (b[i] === 255) i++;
        var k = b[i++], length = v.getUint16(i);
        if (length < 2 || k === 218) break;
        if (k >= 192 && k <= 207 && k !== 196 && k !== 200 && k !== 204) {
          return photo('jpeg', v.getUint16(i + 5), v.getUint16(i + 3));
        }
        i += length;
      }
    }
    if (str(4,4) === 'ftyp' && /^(?:isom|iso[2-9]|mp4[12]|avc1|qt  |M4V |dash|MSNV|cmf[cs])$/.test(str(8,4))) {
      return { type: str(8,4) === 'qt  ' ? 'video/quicktime' : 'video/mp4', video: true };
    }
    if (v.getUint32(0) === 0x1a45dfa3 && str(4,128).indexOf('webm') >= 0) return { type: 'video/webm', video: true };
    throw 'format';
  }
  async function inspect(file, kind) {
    if (!file || !file.size || typeof file.slice !== 'function') throw 'format';
    if (kind === 'clip' && file.size > limit) throw 'clipSize';
    if (kind === 'image' && file.size > 50 * MB) throw 'imageSize';
    if (file.size > 2048 * MB) throw 'videoSize';
    var info;
    try { info = header(await bytes(file, 0, MB)); }
    catch (e) { throw e === 'pixels' || e === 'read' ? e : 'format'; }
    if (kind !== 'template' && (kind === 'image') === info.video) throw 'format';
    if (!info.video && file.size > 50 * MB) throw 'imageSize';
    return info;
  }
  function objectURL(blob) {
    if (!window.URL || !URL.createObjectURL || !URL.revokeObjectURL) throw 'decode';
    return URL.createObjectURL(blob);
  }
  function canvas(source, w, h, edge, white) {
    var c = document.createElement('canvas'), scale = Math.min(1, edge / Math.max(w,h));
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    var ctx = c.getContext('2d');
    if (!ctx) throw 'decode';
    if (white) { ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height); }
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return c;
  }
  function encode(c, type) {
    return new Promise(function (resolve, reject) {
      if (!c.toBlob) return reject('decode');
      c.toBlob(function (blob) {
        if (blob && blob.size) resolve(blob);
        else reject('decode');
      }, type, 0.85);
    });
  }
  async function picture(file, asPNG) {
    var img, url, c, thumb;
    try {
      if (typeof createImageBitmap === 'function') {
        try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) {}
      }
      if (!img) {
        url = objectURL(file);
        img = await new Promise(function (resolve, reject) {
          var el = new Image();
          el.onload = function () { resolve(el); };
          el.onerror = function () { reject('decode'); };
          el.src = url;
        });
      }
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      pixels(w,h,false);
      c = canvas(img,w,h,asPNG ? Math.max(w,h) : 1280,!asPNG);
      if (asPNG) return await encode(c, 'image/png');
      var small = c.toDataURL('image/jpeg', 0.85);
      if (small.indexOf('data:image/jpeg;base64,') !== 0) throw 'decode';
      thumb = canvas(c,c.width,c.height,480);
      return { width: w, height: h, small: small, thumb: await encode(thumb, 'image/jpeg') };
    } finally {
      if (c) c.width = c.height = 0;
      if (thumb) thumb.width = thumb.height = 0;
      if (img && img.close) img.close();
      if (url) URL.revokeObjectURL(url);
    }
  }
  function loadVideo(video, url, job) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { end('decode'); }, 20000);
      var finished, checked, seeking, frame, presented, fallback, paint;
      function end(error) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearTimeout(fallback);
        if (paint != null && window.cancelAnimationFrame) window.cancelAnimationFrame(paint);
        if (frame != null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(frame);
        video.onloadeddata = video.onloadedmetadata = video.onseeked = video.oncanplay = video.onerror = job.stop = null;
        if (error) reject(error);
        else resolve();
      }
      function ready() {
        return !finished && checked && !seeking && !video.seeking && video.readyState >= 2;
      }
      // 暂停的离屏播放器有时不回报合成帧。定位结束后再跨两次绘制检查当前帧。
      function afterPaint() {
        if (!ready()) { fallback = null; return; }
        if (typeof window.requestAnimationFrame !== 'function') return end();
        paint = window.requestAnimationFrame(function () {
          if (finished) return;
          paint = window.requestAnimationFrame(function () {
            fallback = null;
            if (ready()) end();
          });
        });
      }
      function check() {
        if (!ready()) return;
        if (presented) return end();
        if (fallback == null) fallback = setTimeout(afterPaint, frame != null ? 1000 : 50);
      }
      function watchFrame() {
        if (typeof video.requestVideoFrameCallback !== 'function') return;
        try {
          frame = video.requestVideoFrameCallback(function () {
            if (finished) return;
            frame = null;
            if (video.seeking) return watchFrame();
            presented = true;
            check();
          });
        } catch (e) { frame = null; }
      }
      job.stop = function () { end('cancelled'); };
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.onerror = function () { end('decode'); };
      video.onloadedmetadata = function () {
        try { pixels(video.videoWidth,video.videoHeight,true); }
        catch (e) { return end(e); }
        checked = true;
        // 仅预读元数据的浏览器可能要定位才解首帧。loadeddata 可能先于 seeked。
        if (video.readyState < 2 && isFinite(video.duration) && video.duration > 0.05) {
          try { video.currentTime = 0.01; seeking = video.seeking; presented = false; } catch (e) {}
        }
        check();
      };
      video.onseeked = function () { seeking = false; check(); };
      video.onloadeddata = video.oncanplay = check;
      video.src = url;
      watchFrame();
    });
  }
  // 空画布直接转 JPEG 会变黑。检查透明度，不按亮度丢弃真正的黑帧。
  async function firstFrame(video, job, edge) {
    for (var attempt = 0; attempt < 5 && !job.cancelled; attempt++) {
      if (attempt) await new Promise(function (done) { setTimeout(done, 80); });
      if (job.cancelled || video.seeking || video.readyState < 2) continue;
      var c = canvas(video,video.videoWidth,video.videoHeight,edge);
      var ctx = c.getContext('2d');
      if (!ctx.getImageData) return c;
      var row = ctx.getImageData(0,Math.floor(c.height / 2),c.width,1).data;
      for (var i = 3; i < row.length; i += 4) if (row[i]) return c;
      c.width = c.height = 0;
    }
    return null;
  }
  function release(video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  // 不捕获音轨，只录缩小画面。封顶时立即停止，拒绝部分输出。
  function record(video, job, c) {
    return new Promise(function (resolve) {
      var stream, recorder, tick, timeout, finished, chunks = [], size = 0;
      function done(blob) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        clearInterval(tick);
        video.pause();
        video.onended = video.onerror = job.stop = null;
        if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
        if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
        if (c) c.width = c.height = 0;
        resolve(blob || null);
      }
      try {
        if (typeof MediaRecorder !== 'function' || typeof Blob !== 'function') return done();
        if (typeof c.captureStream !== 'function') return done();
        stream = c.captureStream(24);
        if (!stream || !stream.getTracks) { stream = null; return done(); }
        recorder = new MediaRecorder(stream, { videoBitsPerSecond: 1800000 });
        recorder.ondataavailable = function (e) {
          if (finished || !e.data || !e.data.size) return;
          size += e.data.size;
          if (size > limit) return done();
          chunks.push(e.data);
        };
        recorder.onstop = function () {
          if (finished || !size || !video.currentTime) return done();
          done(new Blob(chunks, { type: (recorder.mimeType || chunks[0].type).split(';')[0] }));
        };
        job.stop = video.onerror = recorder.onerror = function () { done(); };
        timeout = setTimeout(function () { done(); }, 15000);
        function stop() {
          clearInterval(tick);
          video.pause();
          if (recorder.state === 'recording') recorder.stop();
        }
        video.onended = stop;
        recorder.start(500);
        tick = setInterval(function () {
          try {
            if (!video.seeking && video.readyState >= 2) c.getContext('2d').drawImage(video,0,0,c.width,c.height);
            if (video.currentTime >= 6) stop();
          } catch (e) { done(); }
        }, 42);
        var play = video.play();
        if (play && play.catch) play.catch(function () { done(); });
      } catch (e) { done(); }
    });
  }
  async function movie(blob, job, makeClip, progress) {
    var video = document.createElement('video'), url = objectURL(blob), c, cover;
    try {
      await loadVideo(video,url,job);
      var w = video.videoWidth, h = video.videoHeight;
      pixels(w,h,true);
      var result = { width: w, height: h };
      try {
        c = await firstFrame(video,job,makeClip ? 720 : 640);
        if (c && !job.cancelled) {
          cover = Math.max(c.width,c.height) > 640 ? canvas(c,c.width,c.height,640) : c;
          result.cover = await encode(cover,'image/jpeg');
        }
      } catch (e) { /* 没封面仍可使用视频占位。 */ }
      if (makeClip && c && !job.cancelled) {
        progress('正在本机生成短预览…');
        var clip = await record(video,job,c);
        if (clip && !job.cancelled) {
          try {
            var info = await inspect(clip,'clip');
            if (!job.cancelled) {
              await movie(clip,job,false);
              result.clip = clip.slice(0,clip.size,info.type);
            }
          } catch (e) { /* 不可回放的片段只提供另选入口。 */ }
        }
      }
      return result;
    } finally {
      if (c) c.width = c.height = 0;
      if (cover && cover !== c) cover.width = cover.height = 0;
      release(video);
      URL.revokeObjectURL(url);
    }
  }
  async function prepare(file, kind, job, progress) {
    job = job || {};
    try {
      var info = await inspect(file,kind);
      if (job.cancelled) throw 'cancelled';
      var source = file.type === info.type ? file : file.slice(0,file.size,info.type);
      var result = info.video ? await movie(source,job,file.size > limit,progress || function () {}) : await picture(source);
      if (job.cancelled) throw 'cancelled';
      result.video = info.video;
      result.source = source;
      return result;
    } catch (e) {
      if (job.cancelled) throw 'cancelled';
      throw typeof e === 'string' && Object.prototype.hasOwnProperty.call(errors, e) ? e : 'decode';
    }
  }
  W.media = { prepare: prepare, inspect: inspect, message: message, block: block, limit: limit, bytes: bytes,
    cancel: function (job) { if (job) { job.cancelled = true; if (job.stop) job.stop(); } },
    png: function (blob) { return picture(blob,true); }, url: objectURL, release: release };
})();
