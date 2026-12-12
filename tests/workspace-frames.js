// 手动交错解码、定位、合成与取消事件，不检查真实像素或编码质量。
var assert = require('assert').strict;
module.exports = async function (box,later) {
  var M = box.Workspace.media, original = box.document;
  var header = Buffer.alloc(32);
  header.write('ftypisom',4);
  var clip = new Blob([header],{type:'video/mp4'});
  var big = clip.slice(0,clip.size,clip.type);
  Object.defineProperty(big,'size',{value:M.limit+1});
  var videos = [], draws = [], paints = [], tracks = 0, callbacks = true, blank = false, encoded, captured;
  function video() {
    var v = { videoWidth:640,videoHeight:480,duration:1,readyState:1,
      set currentTime(t) { this.seeking = true; this.time = t; },
      get currentTime() { return this.time; },
      play:function () { setImmediate(function () { v.onended(); }); },
      pause:function () {}, removeAttribute:function (k) { delete this[k]; },
      load:function () { this.released = true; }
    };
    if (callbacks) {
      v.requestVideoFrameCallback = function (fn) { v.frame = fn; return 1; };
      v.cancelVideoFrameCallback = function () { v.cancelled = true; };
    }
    videos.push(v);
    return v;
  }
  function canvas() {
    return {
      getContext:function () { return {
        drawImage:function (v) { draws.push(v); },
        getImageData:function () {
          var alpha = blank ? 0 : 255;
          blank = false;
          return {data:[0,0,0,alpha]};
        }
      }; },
      toBlob:function (fn,type) { encoded = this; fn(new Blob(['x'],{type:type})); },
      captureStream:function () { captured = this; return {getTracks:function () { return [{stop:function () { tracks++; }}]; }}; }
    };
  }
  box.document = { createElement:function (k) { return k === 'video' ? video() : canvas(); } };
  box.requestAnimationFrame = function (fn) { return paints.push(fn); };
  box.setInterval = setInterval; box.clearInterval = clearInterval;
  box.MediaRecorder = function () {
    this.start = function () { this.state = 'recording'; };
    this.stop = function () {
      this.state = 'inactive';
      this.ondataavailable({data:clip});
      this.onstop();
    };
  };
  async function seeking(v) {
    v.onloadedmetadata();
    assert(v.seeking);
    v.readyState = 2;
    v.onloadeddata();
    v.oncanplay();
    var count = draws.length;
    await later();
    assert.equal(draws.length,count);
    v.seeking = false;
    v.onseeked();
    await later();
    assert.equal(draws.length,count);
  }
  try {
    var pending = M.prepare(big,'video');
    await later();
    await seeking(videos[0]);
    videos[0].frame();
    await later(); await later();
    assert.deepEqual(draws,[videos[0]]);
    assert(captured && encoded);
    assert.equal(captured,encoded); // 640px 测试片的封面和录制共用验证过的画布
    await seeking(videos[1]); // 录完还须能解出短片自身的帧
    videos[1].frame();
    var result = await pending;
    assert.equal(result.cover.type,'image/jpeg');
    assert.equal(result.clip.size,clip.size);
    assert.equal(tracks,1);
    assert(videos.every(function (v) { return v.released && !v.src; }));
    var job = {};
    pending = M.prepare(clip,'video',job);
    await later();
    var v = videos[2];
    v.onloadedmetadata();
    v.frame(); // 定位中到达的旧帧
    v.readyState = 2; v.seeking = false; v.onseeked();
    await later();
    assert.equal(draws.length,2);
    M.cancel(job);
    v.frame();
    await assert.rejects(pending,function (e) { return e === 'cancelled'; });
    assert(v.cancelled && v.released);
    assert.equal(draws.length,2);
    callbacks = false;
    pending = M.prepare(clip,'video');
    await later();
    await seeking(videos[3]);
    await new Promise(function (done) { setTimeout(done,65); });
    paints.shift()();
    await later();
    assert.equal(draws.length,2);
    blank = true; // 首次绘制无像素，第二次为真正的黑帧，应保留。
    paints.shift()();
    assert((await pending).cover);
    assert.equal(draws.length,4);
  } finally {
    box.document = original;
    delete box.requestAnimationFrame; delete box.MediaRecorder;
    delete box.setInterval; delete box.clearInterval;
  }
};
