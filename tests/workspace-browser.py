"""独立浏览器回归，临时生成彩条，拦截全部外部请求。不连接预览服务。"""
import struct
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost'


def samples(folder):
    small = folder / 'bars.mp4'
    large = folder / 'long.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'quiet', '-f', 'lavfi', '-i',
                    'smptebars=size=320x240:rate=24', '-t', '1.5', '-c:v', 'libx264',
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
    if req.url.startswith(ORIGIN + '/') and ROOT in file.parents and file.is_file() and (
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


def run(browser, width, height, clips):
    page = browser.new_page(viewport={'width':width, 'height':height}, reduced_motion='reduce')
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
            assert tile.locator('img').evaluate(COLORS)
            phase = 'replay'
            tile.locator('[data-do=detail]').click()
            page.click('#sheet [data-do=play]')
            assert page.eval_on_selector('#sheet video',COLORS)
            phase = 'close'
            page.click('#sheetClose')
        page.click('[data-do=inventory]')
        page.wait_for_selector('#sheetBody')
        assert '暂无未登记文件' in page.inner_text('#sheetBody')
    assert page.evaluate('photoChecks') == [True]
    print(width, height, '中止请求的阶段、协议和类型', failures, flush=True)
    assert not errors and all(kind == 'blob' and resource in ('media','image') for _,kind,resource in failures)
    page.close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        clips = samples(Path(folder))
        browser = playwright.chromium.launch(channel='chromium')
        for w,h in [(390,844),(1440,900),(820,1180),(1000,900)]:
            run(browser,w,h,clips)
        browser.close()
