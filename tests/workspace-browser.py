"""独立浏览器回归，临时生成彩条，拦截全部外部请求。不连接预览服务。"""
import os
import struct
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost'


def samples(folder, seconds='1.5'):
    small = folder / 'bars.mp4'
    large = folder / 'long.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'quiet', '-f', 'lavfi', '-i',
                    'smptebars=size=320x240:rate=24', '-t', seconds, '-c:v', 'libx264',
                    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(small)], check=True)
    # 合法的空闲区让同一段短片经过 >30 MB 的本机录制分支，不用大样本或用户资料。
    with large.open('wb') as output:
        output.write(small.read_bytes())
        size = 31 * 1024 * 1024
        output.write(struct.pack('>I4s', size - output.tell(), b'free'))
        output.truncate(size)
    return small, large


def serve(route):
    req = route.request
    path = urlsplit(req.url).path
    file = (ROOT / path.lstrip('/')).resolve()
    if req.url.startswith((ORIGIN + '/', 'http://workspace.test/', 'https://workspace.test/')) and ROOT in file.parents and file.is_file() and (
            path == '/index.html' or file.suffix in ('.js', '.png')):
        route.fulfill(path=file)
    else:
        route.fulfill(status=404, body='')


# 采样彩条上部，纯黑、空画布或灰阶均失败。只返回布尔值。
COLORS = '''async el => {
    if (el.tagName === 'IMG') await el.decode();
    else {
      el.muted = true;
      await el.play();
      if (el.requestVideoFrameCallback) await new Promise(done => {
        el.requestVideoFrameCallback(done);
        setTimeout(done, 1000);
      });
      el.pause();
    }
    const c = document.createElement('canvas'); c.width = 28; c.height = 8;
    const ctx = c.getContext('2d'); ctx.drawImage(el,0,0,28,8);
    const p = ctx.getImageData(0,1,28,1).data;
    let color = 0;
    for (let i=0; i<p.length; i+=4) if (Math.max(...p.slice(i,i+3))-Math.min(...p.slice(i,i+3))>70) color++;
    return color >= 12;
}'''


def layout(page):
    assert page.evaluate('''() => {
      const sheet = document.getElementById('sheet');
      const body = document.getElementById('sheetBody');
      const foot = document.getElementById('sheetFoot');
      const rect = node => node.getBoundingClientRect();
      const hit = node => {
        const r = rect(node);
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
          node.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
      };
      const ok = body.scrollWidth <= body.clientWidth+1 && rect(body).bottom <= rect(foot).top+1 &&
        hit(sheet.querySelector('#sheetClose')) && hit(foot.querySelector('[data-do=saveItem]'));
      const last = [...body.querySelectorAll('[data-do=tag]')].pop();
      body.scrollTop = body.scrollHeight;
      const visible = hit(last) && rect(last).bottom <= rect(foot).top;
      body.scrollTop = 0;
      return ok && visible && hit(body.querySelector('[data-do=addType]'));
    }''')


def interrupted_reads(page):
    # 选择后替换了上传按钮，焦点可能落回 body。用真正的键盘事件和关闭按钮中心点击。
    page.evaluate("""() => {
      window.savedSlice = File.prototype.slice;
      File.prototype.slice = function () { throw new Error('fixture'); };
    }""")
    try:
        for opener, action, state in [('storeBtn', 'file', 'fileState'), ('findBtn', 'queryFile', 'queryState')]:
            for escape in [True, False]:
                page.click('#' + opener)
                with page.expect_file_chooser() as chooser:
                    page.click('#sheet [data-do=' + action + ']')
                chooser.value.set_files({'name':'fixture.png', 'mimeType':'image/png', 'buffer':b'fixture'})
                page.wait_for_function("id => document.getElementById(id).textContent.includes('读取中断')", arg=state)
                if escape:
                    page.keyboard.press('Escape')
                else:
                    page.click('#sheetClose')
                assert page.is_hidden('#sheet') and page.evaluate('document.activeElement.id') == opener
    finally:
        page.evaluate('() => { File.prototype.slice = window.savedSlice; delete window.savedSlice; }')


def run(browser, width, height, clips):
    page = browser.new_page(viewport={'width':width, 'height':height}, reduced_motion='reduce', has_touch=width == 390)
    page.set_default_timeout(10000)
    page.route('**/*', serve)
    page.add_init_script("localStorage.setItem('auth_ok','1')")
    errors, failures = [], []
    phase = 'open'
    page.on('pageerror', lambda _: errors.append(phase))
    page.on('requestfailed', lambda r: failures.append((phase, urlsplit(r.url).scheme, r.resource_type)))
    page.goto(ORIGIN + '/index.html')
    assert page.is_visible('#settingsModal')
    page.click('[data-go=library]')
    assert page.is_hidden('#settingsModal') and page.is_visible('#library')
    interrupted_reads(page)
    if width == 390:
        page.click('[data-do=filter]')
        page.click('#sheet [data-do=tag][data-id=blue]')
        page.click('[data-do=applyFilter]')
        page.click('.filter-row [data-do=reset]')
        assert page.locator('#browseTools [data-do=reset]').count() == 0
    phase = 'image'
    page.click('#storeBtn')
    page.wait_for_function("document.querySelector('#sheet .drawer-card').getAnimations().every(a=>a.playState==='finished')")
    layout(page)
    # 模拟看图回信，测试的图像压缩、消息构造、解析和回填均用运行时代码。
    page.evaluate('''async () => {
      document.querySelector('#apiKey').value = 'fixture';
      document.querySelector('#baseUrl').value = location.origin;
      window.photoChecks = [];
      window.fetch = async (_, opt) => {
        const payload = JSON.parse(opt.body);
        const img = new Image(); img.src = payload.messages[1].content[1].image_url.url;
        await img.decode();
        photoChecks.push(!payload.tools && img.src.startsWith('data:image/jpeg;base64,') && img.width===1280);
        return Response.json({choices:[{message:{content:'{"color":["blue"],"style":["daily"]}'}}]});
      };
      const c = document.createElement('canvas'); c.width=1600; c.height=900;
      c.getContext('2d').fillRect(0,0,c.width,c.height);
      const dt = new DataTransfer();
      dt.items.add(new File([await new Promise(done=>c.toBlob(done))], 'fixture.png', {type:'image/png'}));
      const input = document.querySelector('#localFile'); input.files=dt.files;
      input.dispatchEvent(new Event('change'));
    }''')
    page.wait_for_selector('#draftTags [data-id=blue][aria-pressed=true]')
    assert page.is_visible('#draftTags [data-id=daily][aria-pressed=true]')
    layout(page)
    page.click('#sheetClose')
    if width == 1000:
        for index, clip in enumerate(clips):
            phase = 'prepare'
            page.click('#storeBtn')
            page.click('[data-do=addType][data-id=video]')
            page.set_input_files('#localFile',clip)
            page.wait_for_selector('#fileArea video',timeout=60000)
            if index:
                assert '已配短预览' in page.inner_text('#shortVideo')
            assert page.eval_on_selector('#fileArea video',COLORS)
            phase = 'save'
            page.click('[data-do=saveItem]')
            page.wait_for_selector('#sheet',state='hidden')
            assert page.locator('#listing .tile').count() == index+1
            tile = page.locator('#listing .tile').first
            tile.locator('img').scroll_into_view_if_needed()
            page.wait_for_function('''() => {
              const img=document.querySelector('#listing .tile img');
              return img && img.complete && img.naturalWidth>0;
            }''')
            assert tile.locator('img').evaluate(COLORS)
            phase = 'replay'
            tile.locator('[data-do=detail]').click()
            page.click('#sheet [data-do=play]')
            assert page.eval_on_selector('#sheet video',COLORS)
            page.click('#sheetClose')
            tile.locator('[data-do=mark]').click()
            assert page.locator('#marks video').count() == 0
            assert page.locator('#marks .mark-thumb').count() == index+1
            page.locator('#marks [data-do=markDetail]').last.click()
            assert page.locator('#sheet video').count() == 1
            assert page.eval_on_selector('#sheet video',COLORS)
            phase = 'close'
            page.click('#sheetClose')
        page.click('[data-do=inventory]')
        page.wait_for_selector('#sheetBody')
        assert '暂无未登记文件' in page.inner_text('#sheetBody')
    assert page.evaluate('photoChecks') == [True]
    if width == 1000:
        phase = 'native'
        native_control(page, clips[1])
    else:
        phase = 'flow'
        flow(page, width)
        if width == 390:
            phase = 'touch'
            flight_touch(page)
        phase = 'reference'
        reference_rounds(page, width)
        if width == 390:
            phase = 'phone'
            phone_actions(page)
    print(width, height, '中止请求的阶段、协议和类型', failures, flush=True)
    assert not errors and all(kind == 'blob' and resource in ('media','image') for _,kind,resource in failures)
    page.close()


def phone_actions(page):
    # 两个来源都由路由在本机响应。用浏览器实际的安全上下文、图片编码和 ClipboardItem。
    for protocol in ('http', 'https'):
        page.goto(protocol + '://workspace.test/index.html')
        assert page.evaluate('isSecureContext') == (protocol == 'https')
        assert page.is_visible('#settingsModal')
        page.click('[data-go=library]')
        page.click('#storeBtn')
        page.evaluate("""async () => {
          const c = document.createElement('canvas'); c.width=720; c.height=960;
          c.getContext('2d').fillRect(0,0,720,960);
          const jpg=await new Promise(done=>c.toBlob(done,'image/jpeg'));
          const dt=new DataTransfer();
          dt.items.add(new File([jpg],'fixture.jpeg',{type:jpg.type}));
          localFile.files=dt.files;
          localFile.dispatchEvent(new Event('change',{bubbles:true}));
          if (!isSecureContext) return;
          Object.defineProperty(navigator,'clipboard',{value:{write:async ([item])=>{
            const clicked=window.event && window.event.type==='click';
            const blob=await item.getType('image/png');
            const bytes=new Uint8Array(await blob.slice(0,8).arrayBuffer());
            window.wrote=clicked && blob.type==='image/png' && bytes.join(',')==='137,80,78,71,13,10,26,10';
          }}});
          Object.defineProperty(navigator,'canShare',{value:()=>true});
          Object.defineProperty(navigator,'share',{value:async ({files:[file]})=>{
            window.shared=window.event && window.event.type==='click' && file instanceof File &&
              file.type==='image/jpeg' && file.size===jpg.size;
          }});
        }""")
        page.click('[data-do=manual]')
        page.click('[data-do=saveItem]')
        page.click('.tile-title')
        if protocol == 'https':
            page.click('#mediaCopy')
            page.wait_for_function('window.wrote===true')
            assert page.inner_text('#sheetNote') == '已复制'
            page.click('#mediaDownload')
            assert page.evaluate('window.shared===true') and page.is_visible('#sheet')
            page.evaluate("() => { navigator.clipboard.write=async ()=>{throw Error('private-marker')}; }")
        else:
            with page.expect_download() as download:
                page.click('#mediaDownload')
            assert download.value.failure() is None
            assert page.is_visible('#sheet') and page.is_visible('#library')
        page.click('#mediaCopy')
        page.wait_for_function("(document.querySelector('#mediaFallback img') || {}).naturalWidth===720")
        assert '长按图片可以拷贝或存储' in page.inner_text('#mediaFallback')
        assert 'private-marker' not in page.inner_text('#sheet')
        assert page.evaluate("""() => {
          const img=document.querySelector('#mediaFallback img'),r=img.getBoundingClientRect();
          return img.src.startsWith('blob:') && r.width>document.querySelector('.hero-img.detail').clientWidth &&
            document.elementFromPoint(r.x+r.width/2,r.y+24)===img && sheetBody.scrollWidth===sheetBody.clientWidth;
        }""")
        assert page.evaluate('Object.keys(sessionStorage).sort()') == ['ssorcon.module','ssorcon.settingsClosed']
        page.reload()
        assert page.is_visible('#library') and page.is_hidden('#settingsModal') and page.is_hidden('#sheet')
        assert page.locator('.tile').count() == 0
        page.click('[data-go=studio]')
        page.reload()
        assert page.is_visible('#studio') and page.is_hidden('#settingsModal')
    print('390 HTTP 长按大图、HTTPS PNG 和分享调用、标签页重载通过',flush=True)


def native_control(page, clip):
    # 原生播放器对照组。只赋一次 src，不调用应用的媒体函数，不卸载、不撤销，直到 ended。
    page.evaluate("""() => {
      const input = document.createElement('input');
      input.id = 'controlFile'; input.type = 'file'; document.body.appendChild(input);
    }""")
    page.set_input_files('#controlFile', clip)
    assert page.evaluate("""async () => {
      const v = document.createElement('video');
      v.preload = 'metadata'; v.muted = true; v.playsInline = true;
      document.body.appendChild(v);
      const ended = new Promise(resolve => {
        v.onended = () => resolve(true);
        v.onerror = () => resolve(false);
        setTimeout(() => resolve(false), 15000);
      });
      v.onloadedmetadata = () => {v.currentTime = 0.01};
      v.src = URL.createObjectURL(document.querySelector('#controlFile').files[0]);
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => v.play());
      else v.onseeked = () => v.play();
      return ended;
    }""")


def hit(page, selector):
    assert page.eval_on_selector(selector, """el => {
      const r=el.getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
        el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }"""), selector


def fits(page):
    assert page.evaluate("""() => document.documentElement.scrollWidth<=innerWidth &&
      Array.from(document.querySelectorAll('.drawer-body,.drawer-card,.sheet-foot,.copy-card,.match-group,.match-box,.tile,.mobile-bar'))
      .every(el=>el.scrollWidth<=el.clientWidth+1)""")


def notice_clear(page, selector, controls):
    page.wait_for_selector(selector)
    assert page.evaluate("""([selector,controls]) => {
      const n = document.querySelector(selector).getBoundingClientRect();
      const buttons = [...document.querySelectorAll(controls)];
      return buttons.length>0 && n.top>=0 && n.bottom<=innerHeight &&
        buttons.every(el => {
          const r = el.getBoundingClientRect();
          return n.bottom<=r.top || n.top>=r.bottom || n.right<=r.left || n.left>=r.right;
        });
    }""",[selector,controls])


def reachable(page, selector):
    # 长列表允许纵向滚动。逐个滚入视口后核对整块控件和底栏、抽屉页脚的边界及中心命中。
    assert page.evaluate("""selector => {
      const root=document.scrollingElement, body=document.querySelector('#sheetBody');
      const top=root.scrollTop, sheetTop=body.scrollTop;
      const controls=[...document.querySelectorAll(selector)].filter(el=>el.getClientRects().length);
      const ok=controls.length>0 && controls.every(el=>{
        el.scrollIntoView({block:'center',inline:'nearest'});
        const r=el.getBoundingClientRect();
        const bar=document.querySelector('#bar');
        const edge=el.closest('#sheetBody') ? body.getBoundingClientRect().bottom :
          bar.getClientRects().length ? bar.getBoundingClientRect().top : innerHeight;
        return r.top>=0 && r.bottom<=edge+1 && r.left>=0 && r.right<=innerWidth &&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
      root.scrollTop=top; body.scrollTop=sheetTop;
      return ok;
    }""",selector), selector


def theme_then_action(page, width, action):
    selector = '[data-action=' + action + ']'
    if width == 390:
        # 页头与结果不在同一屏，滚动会按设计收尾。先停在页头，再用键盘产生可信 click。
        page.evaluate("""async () => {
          window.scrollTo(0,0);
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        }""")
    page.click('.seg-item:has([value=daily])')
    if width in (1440,390):
        assert page.evaluate("document.documentElement.dataset.switching==='flight'")
    if width == 390:
        page.eval_on_selector(selector,'el=>el.focus({preventScroll:true})')
        page.keyboard.press('Enter')
    else:
        page.click(selector)


def flight_touch(page):
    # 和页头可见时的键盘 click 互补。先聚焦风格，再滚到结果卡，按空格起飞后原位触摸。
    page.click('[data-go=studio]')
    page.evaluate("""() => {
      window.taps=[];
      window.addEventListener('pointerdown',e=>{
        const b=e.target.closest('[data-action=store],[data-action=editTags]');
        if (b) taps.push([b.dataset.action,e.pointerType,e.isTrusted,document.documentElement.dataset.switching]);
      },true);
    }""")
    for action in ['store','editTags']:
        page.click('.seg-item:has([value=vivid])')
        page.click('#genBtn')
        target = page.locator('[data-action='+action+']').first
        target.wait_for()
        page.focus('input[name=style][value=daily]')
        target.evaluate("""async el=>{
          el.scrollIntoView({block:'center'});
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        }""")
        before = page.evaluate('fixture.pairs')
        page.keyboard.press('Space')
        x,y = target.evaluate("""el=>{
          const r=el.getBoundingClientRect(), flight=document.getElementById('flight');
          if (document.documentElement.dataset.switching!=='flight' || Number(flight.getAttribute('height'))<0)
            throw Error('飞行层状态或高度异常');
          return [r.x+r.width/2,r.y+r.height/2];
        }""")
        page.touchscreen.tap(x,y)
        assert page.evaluate('taps.at(-1)') == [action,'touch',True,'flight']
        assert page.evaluate("document.querySelector('#flight').hasAttribute('hidden')")
        if action == 'store':
            page.wait_for_selector('[data-action=viewPair]')
            assert page.is_hidden('#sheet')
        else:
            page.wait_for_selector('#pair-title [aria-pressed=true][data-id=blue]')
            assert page.locator('[data-do=savePair]').count() == 1
            page.click('#sheetClose')
        assert page.evaluate('fixture.pairs') == before+1
        assert page.inner_text('#total') == '15 条'
    assert page.evaluate('taps.length') == 2
    print('390 蝶归期间两个触摸入口均只响应一次',flush=True)


def reference_rounds(page, width):
    # 每档从空库开始，走正式保存和首次查询。核对实际命中数、DOM 顺序与屏幕上的阅读顺序。
    page.reload()
    page.emulate_media(reduced_motion='reduce')
    page.click('[data-go=library]')
    page.evaluate("""() => {
      document.getElementById('apiKey').value='fixture';
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedTitle=text}}});
      window.fetch=async (_,options)=>{
        const p=JSON.parse(options.body);
        if (p.tools) throw Error('unexpected tools');
        return Response.json({choices:[{message:{content:JSON.stringify(window.testTags)}}]});
      };
    }""")
    def tags(colors, styles):
        page.evaluate("v=>{window.testTags=v}",{'color':colors,'style':styles})

    saved = []
    for name, colors, styles in [('只日常标题',[],['daily']),('早双项',['blue'],['daily']),
                                  ('只蓝标题',['blue'],[]),('晚日常',[],['daily']),('晚双项',['blue'],['daily'])]:
        tags(colors,styles)
        page.click('#storeBtn')
        page.click('[data-do=addType][data-id=title]')
        page.fill('#entryName',name)
        page.wait_for_selector('#draftTags [aria-pressed=true]')
        page.click('[data-do=saveItem]')
        page.wait_for_selector('#sheet',state='hidden')
        saved.insert(0,name)
        assert page.locator('#listing .excerpt').all_text_contents() == saved
    for change in ['blue','pink']:
        page.click('#findBtn')
        tags(['blue'],['daily'])
        page.set_input_files('#queryFile',ROOT/'assets/ssorcon-icon-blue-64.png')
        page.wait_for_selector('#draftTags [data-id=blue][aria-pressed=true]')
        page.click('[data-do=runQuery]')
        tiles = page.locator('[data-group=title] .tile')
        expected = ['晚双项','早双项','晚日常','只蓝标题','只日常标题']
        assert tiles.locator('.excerpt').all_text_contents() == expected
        assert tiles.locator('.tile-meta').all_text_contents() == [
            '命中 蓝色 · 日常','命中 蓝色 · 日常','命中 日常','命中 蓝色','命中 日常']
        assert tiles.evaluate_all("""els=>els.map(e=>e.getBoundingClientRect()).every((r,i,rs)=>
          !i || r.top>rs[i-1].top || (r.top===rs[i-1].top && r.left>rs[i-1].left))""")
        page.click('[data-do=editQuery]')
        page.click('#draftTags [data-id='+change+']')
        page.click('[data-do=runQuery]')
        page.click('#findBtn')
        tags(['green'],['daily'])
        page.set_input_files('#queryFile',ROOT/'assets/ssorcon-icon-64.png')
        page.wait_for_selector('#draftTags [data-id=daily][aria-pressed=true]')
        assert page.locator('#draftTags [aria-pressed=true]').evaluate_all('els=>els.map(e=>e.dataset.id)') == ['green','daily']
        assert '已自动填入 2 项' in page.inner_text('#tagState')
        page.click('[data-do=runQuery]')
        page.click('[data-do=quitQuery]')
        assert page.locator('#listing .excerpt').all_text_contents() == saved
    first = page.locator('#listing .tile').first
    first.locator('[data-do=copyItem]').click()
    assert page.is_hidden('#sheet') and page.evaluate('window.copiedTitle') == saved[0]
    first.locator('[data-do=mark]').click()
    assert page.is_hidden('#sheet') and '标记 1' in page.text_content('#bar')
    first.locator('.tile-meta').click()
    assert page.inner_text('#sheetTitle') == '标题详情'
    fits(page)
    for action in ('removeItem','saveTags','mark'):
        hit(page, '#sheetFoot [data-do=' + action + ']')
    page.once('dialog', lambda dialog: dialog.dismiss())
    page.click('[data-do=removeItem]')
    assert page.is_visible('#sheet') and page.inner_text('#total') == '5 条'
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('[data-do=removeItem]')
    page.wait_for_selector('#sheet',state='hidden')
    assert page.locator('#listing .excerpt').all_text_contents() == saved[1:]
    assert page.inner_text('#total') == '4 条' and '标记 0' in page.text_content('#bar')
    print(width,'首次查询、同分交错排序、取消及增选后换图通过',flush=True)


def flow(page, width):
    click = page.click
    fixture = ROOT / 'assets/ssorcon-icon-blue-64.png'
    page.evaluate(r"""() => {
      const test = window.fixture = {pairs:0, seen:0, copied:'', matches:0, calls:[]};
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{test.copied=text}}});
      document.getElementById('baseUrl').value='https://api.deepseek.com/v1';
      window.fetch = async (_, opt) => {
        const p=JSON.parse(opt.body), s=p.messages[0].content;
        let c;
        if(p.tools) c=[{meme:'测试语气',meaning:'惊喜',usage:'测试语气'}];
        else if(s.includes('分别给标题')){
          test.pairs++;
          c={title:{color:['blue'],style:['daily']},body:{color:['lilac'],style:['daily']}};
        } else if(s.includes('根据图中可见')){
          test.matches++;
          c={color:['blue'],style:['daily']};
        } else if(s.includes('给这段文字')) c={color:[],style:['daily']};
        else if(s.includes('扩充器')) c=[];
        else if(Array.isArray(p.messages[1].content)){
          test.seen++;
          c={colorWords:['蓝'],pattern:[],light:[],vibe:[]};
        } else {
          const text=JSON.stringify(p.messages);
          test.calls.push([text.includes('测试语气'),text.includes('写指定的这个场景')]);
          c=text.includes('替换要求')?(test.warn?'# 换后标题\n> 一\n> 8635r\n> 三':'# 新标题\n> 新一\n> 新二\n> 新三'):
            '# 第一条\n> 9573r\n> 测试二\n> 测试三\n---\n# 第二条\n> 一\n> 二\n> 三';
        }
        return Response.json({choices:[{message:{content:typeof c==='string'?c:JSON.stringify(c)}}]});
      };
    }""")
    click('#storeBtn')
    click('[data-do=addType][data-id=title]')
    page.fill('#entryName','仅日常')
    page.wait_for_selector('#draftTags [data-id=daily][aria-pressed=true]')
    click('[data-do=saveItem]')
    page.wait_for_selector('#sheet', state='hidden')
    if width == 390:
        assert page.inner_text('#barNote') == '本页暂存' and page.is_hidden('#notice')
        hit(page,'#listing [data-do=mark]')
        notice_clear(page,'#barNote','#listing [data-do=mark]')
    click('#listing [data-do=mark]')
    if width == 390:
        assert '标记 1' in page.inner_text('#bar')
        click('#listing [data-do=detail]')
        click('#sheet [data-do=copyItem]')
        notice_clear(page,'#sheetNote','#sheet .drawer-head, #sheetTitle, #sheetClose')
        assert page.inner_text('#sheetNote') == '已复制' and page.is_hidden('#notice')
        hit(page,'#sheetClose')
        click('#sheetClose')
        assert page.is_hidden('#sheetNote') and page.is_hidden('#notice')
        page.evaluate('window.scrollTo(0,0)')
        hit(page,'#apiStatus')
        hit(page,'#settingsBtn')
    for i, title in enumerate(['双项','单项']):
        click('#storeBtn')
        click('[data-do=addType][data-id=template]')
        page.set_input_files('#localFile',fixture)
        page.wait_for_selector('#draftTags [data-id=daily][aria-pressed=true]')
        if i:
            click('#draftTags [data-id=daily]')
        page.fill('#entryName',title)
        click('[data-do=saveItem]')
    if width == 390:
        click('[data-do=filter]')
        click('#sheet [data-id=lilac]')
        click('[data-do=applyFilter]')
    else:
        click('.filters [data-id=lilac]')
    assert page.locator('#listing .tile').count() == 0
    filters = page.inner_html('#browseTools')
    click('#findBtn')
    fits(page)
    hit(page,'#queryArea button')
    # 拖入由真实画布生成的 PNG。走浏览器的 drop、解码和缩图，文件来自测试页。
    page.evaluate("""async () => {
      const canvas = document.createElement('canvas');canvas.width=1600;canvas.height=900;
      const data = new DataTransfer();
      data.items.add(new File([await new Promise(r=>canvas.toBlob(r))],'fixture.png',{type:'image/png'}));
      const area=document.querySelector('#queryArea');
      for(const type of ['dragover','drop']) area.dispatchEvent(new DragEvent(type,{dataTransfer:data,bubbles:true,cancelable:true}));
    }""")
    page.wait_for_selector('#draftTags [data-id=blue][aria-pressed=true]')
    fits(page)
    reachable(page,'#queryArea button,#draftTags button')
    hit(page,'#sheetClose')
    hit(page,'[data-do=runQuery]')
    click('[data-do=runQuery]')
    assert page.locator('[data-group=template] .tile-title').all_text_contents() == ['双项','单项']
    assert page.locator('.tile-meta').all_text_contents() == ['命中 蓝色 · 日常','命中 蓝色','命中 日常']
    assert '暂时没有相同标签' in page.inner_text('[data-group=body]')
    fits(page)
    reachable(page,'#findBtn,.match-box button,.match-group button')
    click('[data-group=template] .tile-title')
    assert page.inner_text('#sheetTitle') == '成品模版详情'
    page.keyboard.press('Escape')
    click('[data-group=template] [data-do=mark]')
    assert page.locator('#browseTools .match-box img').get_attribute('alt') == '找参考用的图片'
    assert page.locator('#browseTools .match-box img').evaluate('el=>el.naturalWidth>0')
    click('[data-do=viewQuery]')
    page.wait_for_function("document.querySelector('#sheet img.query-photo').naturalWidth===1280")
    assert not page.locator('#sheet [data-do=mark]').count()
    page.keyboard.press('Escape')
    assert page.evaluate("document.activeElement.matches('[data-do=viewQuery]')")
    assert page.locator('.match-group .tile.selected').count() == 2
    assert page.locator('.match-group .tile.selected [data-do=mark][aria-pressed=true]').count() == 2
    if width == 390:
        scroll = page.evaluate('window.scrollY')
        click('[data-do=openMarks]')
        hit(page,'#sheetFoot .cta')
        assert page.evaluate("document.querySelector('#sheet .drawer-card').offsetWidth===innerWidth")
    else:
        assert page.eval_on_selector('#marksDock', "el=>el.getBoundingClientRect().left>=document.querySelector('.catalog').getBoundingClientRect().right")
    assert page.locator('#marks .mark-row').count() == 2
    assert page.locator('#marks img').count() == 1
    fits(page)
    click('#marks [data-kind=template] [data-do=markDetail]')
    assert page.inner_text('#sheetTitle') == '成品模版详情'
    page.wait_for_function("document.querySelector('#sheet img').naturalWidth>0")
    toggle = '#sheetFoot [data-do=mark]'
    assert page.inner_text(toggle) == '取消标记'
    click(toggle)
    assert page.inner_text(toggle) == '标记'
    assert page.locator('.match-group .tile.selected').count() == 1
    click(toggle)
    assert page.inner_text(toggle) == '取消标记'
    assert page.locator('.match-group .tile.selected').count() == 2
    click('#sheetClose')
    assert page.evaluate("document.activeElement.matches('#marks [data-do=markDetail]')")
    click('#marks [data-do=copyItem]')
    assert page.evaluate("fixture.copied==='仅日常'")
    click('[data-do=copyMarks]')
    assert page.evaluate("fixture.copied==='仅日常'")
    page.evaluate("""() => {
      fixture.write=navigator.clipboard.writeText;
      navigator.clipboard.writeText=async()=>{throw Error('denied')};
      document.execCommand=()=>false;
    }""")
    click('[data-do=copyMarks]')
    page.wait_for_selector('#manualCopy')
    assert page.eval_on_selector('#manualCopy',"""el=>el.readOnly && el.value==='仅日常' &&
      document.activeElement===el && !el.selectionStart && el.selectionEnd===el.value.length""")
    page.evaluate("() => {navigator.clipboard.writeText=fixture.write; delete document.execCommand}")
    if width >= 780:
        click('#sheetClose')
    click('[data-do=clearMarks]')
    hit(page,'[data-do=cancelClear]')
    click('[data-do=cancelClear]')
    assert page.locator('#marks .mark-row').count() == 2
    if width == 390:
        click('#sheetFoot .cta')
        assert page.evaluate('window.scrollY') == scroll
        assert page.evaluate("document.activeElement.matches('[data-do=openMarks]')")
    click('#findBtn')
    page.evaluate("document.getElementById('apiKey').value=''")
    page.set_input_files('#queryFile',fixture)
    page.wait_for_selector('[data-do=configure]')
    assert page.locator('#draftTags [aria-pressed=true]').count() == 0
    assert page.is_disabled('[data-do=runQuery]')
    click('#draftTags [data-id=green]')
    click('[data-do=runQuery]')
    assert page.is_visible('.match-empty [data-do=editQuery]') and page.is_visible('.match-empty [data-do=match]')
    click('[data-do=quitQuery]')
    assert page.locator('#listing .tile').count() == 0
    assert page.inner_html('#browseTools') == filters
    if width == 390:
        click('[data-do=openMarks]')
    assert '仅日常' in page.text_content('#marks')
    assert '双项' in page.text_content('#marks')
    click('#marks [data-kind=template] [data-do=unmark]')
    assert page.locator('#marks .mark-row').count() == 1
    click('[data-do=clearMarks]')
    click('[data-do=confirmClear]')
    assert page.is_visible('#marks .mark-empty')
    if width == 390:
        click('#sheetClose')
    assert page.inner_text('#total') == '3 条'
    click('[data-go=studio]')
    page.evaluate("document.getElementById('apiKey').value='fixture'")
    page.set_input_files('#imageFile',fixture)
    page.wait_for_function('fixture.seen===1')
    if width == 1440:
        hit(page,'#genBtn')
    page.fill('#count','2')
    click('[for=memeToggle]')
    click('[for=sceneToggle]')
    click('#genBtn')
    page.wait_for_selector('[data-action=store]')
    assert page.evaluate('fixture.calls[0].every(Boolean)')
    fits(page)
    if width in (1440,390):
        page.emulate_media(reduced_motion='no-preference')
        page.evaluate("""eventName => {
          window.early=[];
          window.addEventListener(eventName,e=>{
            if(e.target.closest('[data-action=store],[data-action=editTags]'))
              early.push(e.isTrusted && !document.querySelector('#flight').hasAttribute('hidden'));
          },true);
        }""",'click' if width == 390 else 'pointerdown')
    if width != 1440:
        page.locator('[data-action=store]').first.scroll_into_view_if_needed()
    hit(page,'[data-action=store]')
    hit(page,'[data-action=editTags]')
    theme_then_action(page,width,'store')
    page.wait_for_selector('[data-action=viewPair]')
    assert page.evaluate("document.activeElement.dataset.action==='viewPair'")
    assert page.evaluate('fixture.pairs===1 && fixture.seen===2')
    assert page.is_hidden('#sheet')
    first = page.locator('.copy-card').first
    assert first.locator('[data-action=store]').is_disabled()
    assert first.locator('[data-action=editTags]').is_hidden()
    assert page.inner_text('#total') == '5 条'
    if width in (1440,390):
        # 这段观察在切风格之前安装，先于动画自己的捕获监听记录按下时的真实状态。
        assert page.evaluate("early.length===1 && early[0] && document.querySelector('#flight').hasAttribute('hidden')")
    # 已存的卡只能查看。重新生成一批同样的测试文字，在新卡上验另一条路径。
    click('.seg-item:has([value=vivid])')
    click('#genBtn')
    first.locator('[data-action=editTags]').wait_for()
    assert first.locator('[data-action=viewPair]').is_hidden()
    theme_then_action(page,width,'editTags')
    page.wait_for_selector('#pair-title [data-id=blue][aria-pressed=true]')
    if width in (1440,390):
        assert page.evaluate("early.length===2 && early[1] && document.querySelector('#flight').hasAttribute('hidden')")
        page.wait_for_function("document.querySelector('#sheet .drawer-card').getAnimations().every(a=>a.playState==='finished')")
    assert page.inner_text('#total') == '5 条'
    assert page.evaluate('fixture.pairs===2')
    fits(page)
    hit(page,'[data-do=savePair]')
    page.eval_on_selector('#sheetBody','el=>el.scrollTop=el.scrollHeight')
    hit(page,'#pair-body [data-id=self]')
    click('#pair-title [data-id=blue]')
    click('#pair-title [data-id=green]')
    click('[data-do=savePair]')
    assert page.evaluate("document.activeElement.dataset.action==='viewPair'")
    assert first.locator('[data-action=store]').is_disabled()
    assert first.locator('[data-action=editTags]').is_hidden()
    if width == 390:
        page.evaluate('window.scrollTo(0,0)')
        notice_clear(page,'#notice','.masthead button, .masthead .seg-item')
        hit(page,'#apiStatus')
        hit(page,'#settingsBtn')
    click('[data-action=viewPair]')
    assert page.inner_text('#total') == '7 条'
    assert page.locator('.tile-meta').all_text_contents()[:4] == ['显色 · 绿色','显色 · 紫色','显色 · 蓝色','显色 · 紫色']
    assert page.locator('.tile .fact-flag').count() == 4
    click('#listing [data-do=copyItem]')
    assert page.evaluate("fixture.copied==='第一条'")
    click('[data-go=studio]')
    click('[data-action=copy]')
    assert page.evaluate(r"fixture.copied==='第一条\n\n9573r\n测试二\n测试三'")
    click('[data-action=reduce]')
    assert page.is_disabled('[data-action=reduce]')
    click('[data-action=redo]')
    page.wait_for_selector('.card-title:text("新标题")')
    assert page.locator('.copy-card .card-issues').count() == 0
    assert page.is_hidden('[data-action=viewPair]')
    click('[data-action=store]')
    page.wait_for_selector('[data-action=viewPair]')
    click('[data-action=viewPair]')
    assert page.inner_text('#total') == '9 条'
    assert page.locator('.tile').first.locator('.fact-flag').count() == 0
    assert page.locator('.tile .fact-flag').count() == 4
    fits(page)
    assert page.evaluate('fixture.pairs===3 && fixture.matches===3')
    click('[data-go=studio]')
    page.evaluate("document.getElementById('apiKey').value=''")
    second = page.locator('.copy-card').nth(1)
    second.locator('[data-action=store]').click()
    page.wait_for_selector('[data-do=manual]')
    assert page.is_disabled('[data-do=savePair]')
    click('[data-do=configure]')
    assert page.is_visible('#settingsModal') and page.is_hidden('#sheet')
    page.keyboard.press('Escape')
    assert page.is_hidden('#settingsModal') and page.is_visible('#sheet')
    page.keyboard.press('Escape')
    assert page.is_hidden('#sheet') and page.inner_text('#total') == '9 条'
    assert page.evaluate("document.activeElement.dataset.action==='store'")
    second.locator('[data-action=editTags]').click()
    click('[data-do=manual]')
    click('[data-do=savePair]')
    assert page.inner_text('#total') == '11 条' and page.evaluate('fixture.pairs===3')
    assert second.locator('[data-action=viewPair]').is_visible()
    assert second.locator('.card-issues').count() == 0
    page.evaluate("document.getElementById('apiKey').value='fixture';fixture.warn=true")
    second.locator('[data-action=redo]').click()
    second.locator('.card-issues').wait_for()
    assert '8635r' in second.locator('.card-issues').inner_text()
    second.locator('[data-action=store]').press('Enter')
    view = second.locator('[data-action=viewPair]')
    view.wait_for()
    assert view.evaluate('el=>document.activeElement===el')
    view.click()
    assert page.inner_text('#total') == '13 条'
    assert page.locator('.tile .excerpt').all_text_contents()[:2] == ['换后标题','一\n8635r\n三']
    assert page.locator('.tile').evaluate_all("els=>els.slice(0,4).map(el=>!!el.querySelector('.fact-flag'))") == [True,True,False,False]
    print(width,'找参考、两条存入、换条和提示通过',flush=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        clips = samples(Path(folder), '10' if os.getenv('LONG_SAMPLE') else '1.5')
        for w,h in [(390,844),(1440,900),(820,1180),(1000,900)]:
            options = {'args':['--single-process','--disable-gpu']} if os.getenv('SINGLE_PROCESS') else {'channel':'chromium'}
            browser = playwright.chromium.launch(**options)
            try:
                run(browser,w,h,clips)
            finally:
                browser.close()
