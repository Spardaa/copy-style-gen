"""Only local files and synthetic in-memory HTTP responses. Never send test credentials."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost/copy-style-gen/'
MOCK = (ROOT / 'tests/cos-mock.js').read_text().split('function mock()')[1].split('module.exports')[0]
MOCK = MOCK.replace("crypto.createHash('md5').update(Buffer.from(b)).digest('hex')","COS.util.md5(String.fromCharCode(...new Uint8Array(b)))")


def marks_reload(tab, width):
    # 重载后重建同一份内存目录，只有标记编号与时间通过浏览器存储恢复。
    seed = """() => {
      const d=Workspace.catalog.initial();
      Object.assign(d,{version:1,parent:0,operation:'sample',operations:{sample:1}});
      for(let i=0;i<60;i++){
        const text='临时样本 '+i;
        d.items.push({id:'item'+i,kind:i%2?'title':'body',text,original:text,tags:[]});
      }
      net.objects.set(Workspace.cos.catalog+Workspace.sync.filename(1),new Blob([JSON.stringify(d)]));
    }"""
    tab.evaluate(seed)
    tab.click('[data-go=library]')
    tab.wait_for_selector('#listing [data-id=item59]')
    tab.eval_on_selector_all('#listing [data-do=mark]', 'buttons=>buttons.forEach(b=>b.click())')
    assert tab.evaluate("""JSON.parse(localStorage.getItem('ssorcon.marks')).every((r,i)=>
      Object.keys(r).sort().join()==='at,id' && typeof r.at==='number' && r.id==='item'+i)""")
    tab.click('[data-go=studio]')
    tab.reload()
    tab.evaluate(seed)
    tab.click('[data-go=library]')
    tab.wait_for_selector('#listing [data-id=item59][aria-pressed=true]')
    assert tab.locator('#listing .tile.selected').count()==60
    if width==390:
        tab.evaluate('window.scrollTo(0,document.body.scrollHeight)')
        y=tab.evaluate('window.scrollY')
        assert y>0
        assert tab.eval_on_selector('#listing [data-id=item59][data-do=mark]',
            "b=>b.getBoundingClientRect().bottom<=document.querySelector('#bar').getBoundingClientRect().top")
        tab.click('#bar button')
        tab.locator('#marks [data-do=markDetail]').last.click()
        tab.click('#sheetClose')
        assert tab.eval_on_selector('#sheetBody','el=>el.scrollTop>0')
        tab.click('#sheetFoot [data-do=close]')
        assert tab.evaluate('window.scrollY')==y
        tab.click('#bar button')
        tab.set_viewport_size({'width':820,'height':1180})
        tab.wait_for_selector('#sheet',state='hidden')
    assert tab.locator('#marksDock .mark-row').count()==60
    assert tab.eval_on_selector('#marks .mark-list','el=>el.scrollHeight>el.clientHeight')
    tab.click('[data-do=clearMarks]')
    tab.click('[data-do=confirmClear]')
    assert tab.evaluate("""!localStorage.getItem('ssorcon.marks') &&
      net.calls.every(c=>['list','get'].includes(c.op))""")
    assert tab.locator('#listing .tile.selected').count()==0
    tab.close()


def run(browser,w,h):
    context = browser.new_context(viewport={'width':w,'height':h},reduced_motion='reduce')
    unexpected = []
    def local(route):
        url = route.request.url
        if url.startswith(ORIGIN):
            file = (ROOT / urlsplit(url[len(ORIGIN):]).path).resolve()
            if ROOT in file.parents and file.is_file() and file.suffix in ('.js','.png','.html'):
                route.fulfill(path=file)
                return
        unexpected.append('blocked')
        route.abort()
    context.route('**/*',local)
    context.add_init_script('''localStorage.setItem('auth_ok','1');
      localStorage.setItem('apiKey','fixture');
      window.hits=0;
      for(const k of ['setItem','getItem','removeItem']){
        const orig=Storage.prototype[k];
        Storage.prototype[k]=function(name,...rest){
          if(name==='cos_sdk_upload_cache')hits++;
          return orig.call(this,name,...rest)
        }
      }
      window.net=(function mock()''' + MOCK + ''')();
      window.fetch=net.fetch;
      window.confirm=()=>true;''')
    errors=[]
    def page():
        p=context.new_page()
        p.set_default_timeout(5500)
        p.on('pageerror',lambda e:errors.append('script'))
        p.on('console',lambda e:errors.append('console') if e.type in ['error','warning','log'] else None)
        p.goto(ORIGIN+'index.html')
        assert p.evaluate("typeof COS==='function' && COS.version==='1.10.1'")
        return p
    p=page()
    p.click('[data-go=library]')
    p.wait_for_selector('#listing [data-do=cloud]')
    assert p.evaluate('!net.calls.length && !hits')
    p.click('#libraryState [data-do=cloud]')
    assert p.is_visible('#pane-cloud')
    for name in ['Bucket','Region','SecretId','SecretKey']:
        p.evaluate("""name=>{let e=document.getElementById('cos'+name);
          e.value=({Bucket:'fake-1000000000',Region:'ap-fake',SecretId:'FakeId',SecretKey:'FakeKey'})[name];
          e.dispatchEvent(new Event('input'))}""",name)
    for sel in ['#tab-cloud','#tab-about','#cosTest','#cosSave','#cosDisconnect','#cosForget','#cosRestore']:
        assert p.eval_on_selector(sel,'''e=>{
          e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect();
          return document.documentElement.scrollWidth<=innerWidth && e.closest('.drawer-card').scrollWidth<=innerWidth &&
            r.width>0 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight+1 &&
            e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
        }''')
    p.evaluate('''()=>{let first=true;net.handle=(q,run)=>{
        if(first&&q.op==='part'){first=false;return net.error('InternalError',503);}
        return run();
    }}''')
    p.click('#cosTest')
    p.wait_for_function("!document.querySelector('#cosSave').disabled")
    assert p.evaluate("!hits&&!localStorage.getItem('ssorcon.cos.config') && net.calls.every(c=>!c.key||c.key.startsWith('ssorcon/test/'))")
    assert p.evaluate('''net.calls.filter(q=>q.op==='part').length===5 &&
      net.calls.filter(q=>q.op==='part').every(q=>q.authorized&&!q.signed&&q.guard===null) &&
      net.calls.filter(q=>q.op==='abort').length===3''')
    p.click('#cosSave')
    p.wait_for_selector('#cosInitialize')
    p.click('#cosInitialize')
    p.wait_for_function("!document.getElementById('cosInventory').disabled")
    p.keyboard.press('Escape')
    assert p.is_hidden('#settingsModal')
    assert p.evaluate("document.activeElement.matches('#libraryState [data-do=cloud]')")
    p.wait_for_selector('#listing [data-do=add]')
    p.click('#storeBtn')
    p.click('[data-do=addType][data-id=title]')
    p.evaluate("document.getElementById('apiKey').value=''")
    p.fill('#entryName','模拟标题')
    p.click('[data-do=manual]')
    p.click('[data-do=saveItem]')
    p.wait_for_selector('.tile')
    assert p.inner_text('#total')=='1 条'
    p.click('#storeBtn')
    p.evaluate("""async ()=>{
      const canvas=document.createElement('canvas');
      canvas.width=320;canvas.height=240;
      canvas.getContext('2d').fillRect(0,0,160,120);
      const file=new File([await new Promise(done=>canvas.toBlob(done))],"fixture.png",{type:'image/png'});
      const dt=new DataTransfer();dt.items.add(file);
      const input=document.getElementById('localFile');
      input.files=dt.files;input.dispatchEvent(new Event("change"));
    }""")
    p.click('[data-do=manual]')
    p.click('[data-do=saveItem]')
    p.wait_for_function("""()=>(document.querySelector('#listing img')||{}).naturalWidth>0""")
    assert p.inner_text('#total')=='2 条'
    assert p.evaluate("""net.calls.filter(c=>c.op==='get'&&c.key.includes('/media/')).every(c=>c.key.includes('/thumb.'))""")
    count_thumbs = "net.calls.filter(c=>c.op==='get'&&c.key.includes('/thumb.')).length"
    assert p.evaluate(count_thumbs)==1
    for category in ['title','image','all']:
        p.click('#browseTools [data-do=type][data-id='+category+']')
    p.click('#listing .tile:first-child [data-do=mark]')
    p.click('#listing .tile:first-child [data-do=mark]')
    p.click('#libraryState [data-do=refresh]')
    p.wait_for_function("!document.getElementById('storeBtn').disabled")
    assert p.evaluate(count_thumbs)==1
    p.click('[data-go=studio]')
    p.click('[data-go=library]')
    p.wait_for_function("()=>(document.querySelector('#listing img')||{}).naturalWidth>0")
    assert p.evaluate(count_thumbs)==2
    p.click('#listing .tile:first-child [data-do=detail]')
    p.wait_for_function("""()=>(document.querySelector('#sheet img')||{}).naturalWidth===320""")
    assert p.evaluate("""document.querySelector('#sheet img').src.startsWith('blob:')""")
    p.keyboard.press('Escape')
    p.click('#libraryState [data-do=cloud]')
    p.click('#cosInventory')
    p.wait_for_selector('#sheet:not([hidden])')
    assert '暂无未登记文件' in p.inner_text('#sheetBody')
    p.keyboard.press('Escape')
    p.click('#libraryState [data-do=cloud]')
    p.click('#cosDisconnect')
    p.wait_for_selector('#cosReconnect')
    assert p.evaluate("!!localStorage.getItem('ssorcon.cos.config')")
    p.click('#cosReconnect')
    p.wait_for_function("!document.getElementById('cosInventory').disabled")
    marks_reload(page(),w)
    if w==390:
        p.evaluate('''()=>net.objects.set(Workspace.cos.catalog+Workspace.sync.filename(3),new Blob(['broken']))''')
        p.keyboard.press('Escape')
        p.click('#libraryState [data-do=refresh]')
        p.wait_for_function("document.getElementById('libraryState').textContent.includes('只读')")
        assert p.is_disabled('#storeBtn')
        p.click('#libraryState [data-do=cloud]')
        p.click('#cosRestore')
        p.click('#cosInspect')
        p.click('#cosCancel')
        assert p.evaluate("!net.objects.has(Workspace.cos.catalog+Workspace.sync.filename(4))")
        p.click('#cosRestore')
        p.click('#cosInspect')
        p.click('#cosCommit')
        p.wait_for_selector('#cosCode')
        assert p.evaluate("net.objects.has(Workspace.cos.catalog+Workspace.sync.filename(4))")
        assert p.is_disabled('#storeBtn')
        with p.expect_popup() as popup:
            p.evaluate("window.open(location.href,'_blank');void 0")
        second=popup.value
        second.wait_for_load_state()
        second.evaluate("()=>{ window.fetch=window.opener.net.fetch; }")
        second.click('[data-go=library]')
        second.click('#libraryState [data-do=cloud]')
        second.click('#cosRestore')
        second.click('#cosAudit')
        second.wait_for_function("document.getElementById('cosHistory').textContent.includes('复查通过')")
        code=second.evaluate("document.querySelector('#cosHistory').innerText.match(/[0-9a-f]{10}/)[0]")
        p.fill('#cosCode',code)
        p.click('#cosUnlock')
        p.wait_for_function("!document.querySelector('#storeBtn').disabled")
        second.close()
    other=page()
    other.click('#settingsBtn')
    other.click('#tab-cloud')
    assert other.evaluate("!!document.getElementById('cosSecretKey').value")
    if w==820:
        other.click('#cosInitialize')
        other.wait_for_function("!document.getElementById('cosInventory').disabled")
        other.keyboard.press('Escape')
        other.click('[data-go=library]')
        other.click('#storeBtn')
        other.click('[data-do=addType][data-id=title]')
        other.evaluate('''()=>{document.getElementById('apiKey').value='';
            net.handle=(q,run)=>{if(q.op==='put')throw Error('offline');return run()};
            window.confirm=()=>{window.asked=true;return false};}''')
        other.fill('#entryName','尚待确认')
        other.click('[data-do=manual]')
        other.click('[data-do=saveItem]')
        for i in range(2):
            other.click('#sheetFoot [data-do=check]')
            other.wait_for_selector('#sheetFoot [data-do=retry]')
            assert other.is_visible('#sheetFoot [data-do=cancelOp]')
            if i==0:
                other.click('#sheetFoot [data-do=retry]')
        other.click('#sheetFoot [data-do=later]')
        other.click('#storeBtn')
        other.click('[data-do=addType][data-id=title]')
        other.fill('#entryName','未完草稿')
    p.click('#cosForget')
    other.wait_for_function("!document.getElementById('cosSecretKey').value")
    if w==820:
        assert other.evaluate("window.asked===true")
        assert other.is_visible('#sheet') and other.input_value('#entryName')=='未完草稿'
        other.keyboard.press('Escape')
        other.click('#libraryState [data-do=resume]')
        assert other.input_value('#entryName')=='尚待确认'
        other.click('#sheetFoot [data-do=cancelOp]')
        other.wait_for_selector('#sheet',state='hidden')
        other.click('#libraryState [data-do=cloud]')
        other.evaluate("()=>{window.confirm=()=>true}")
        other.click('#cosReconnect')
        assert '本页暂存' in other.inner_text('#cosMessage')
    assert p.evaluate("""!hits && Object.keys(JSON.parse(localStorage.getItem('ssorcon.cos.config'))).length===2 &&
                          localStorage.getItem('apiKey')==='fixture'""")
    assert not unexpected and not errors,(len(unexpected),errors)
    print(w,h,'云设置与模拟读写通过',flush=True)
    context.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for width,height in [(390,844),(820,1180),(1440,900)]:
            b=pw.chromium.launch(args=['--single-process','--disable-gpu'])
            try:
                run(b,width,height)
            finally:
                b.close()
