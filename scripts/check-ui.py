"""Run after npm run build. Requires Python Playwright and Chrome, Edge or WebKit."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / 'dist'

def serve(route):
    url = urlsplit(route.request.url)
    path = (root / (url.path.lstrip('/') or 'index.html')).resolve()
    if url.hostname == 'pintype.test' and path.is_relative_to(root) and path.is_file():
        route.fulfill(path=path)
    else:
        route.abort()

with sync_playwright() as pw:
    engine = os.getenv('PINTYPE_TEST_BROWSER', 'chrome')
    browser = pw.webkit.launch(headless=True) if engine == 'webkit' else pw.chromium.launch(channel=engine, headless=True)
    context = browser.new_context(viewport={'width': 980, 'height': 700})
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', serve)
    page.add_init_script('''
        window.speechSynthesis.getVoices = () => [{lang:'zh-CN', localService:true}];
        window.SpeechSynthesisUtterance = class {};
        window.speechSynthesis.speak = speech => window.finishAudio = () => { window.finishAudio = null; speech.onend(); };
    ''')
    page.goto('https://pintype.test/')
    links = page.locator('.nav-item')
    expect(links).to_have_count(18)
    for link in links.all():
        link.click()
        expect(page.locator('.breadcrumb strong')).to_have_text(link.get_attribute('aria-label'))
        expect(page.locator('.page-wrap')).not_to_be_empty()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), link.inner_text()
    print('18 navigation entries OK')
    # Exercise the production decoder. Only the native file boundary is mocked.
    media = browser.new_page()
    media.route('**/*', serve)
    media.goto('https://pintype.test/')
    media.locator('[aria-label="听音与跟读"]').click()
    media.get_by_role('button', name='录音管理').click()
    media.evaluate("""() => {
        window.isTauri = true;
        window.saved = [];
        window.__TAURI_INTERNALS__ = {invoke: async (cmd,args) => {
            if(cmd === 'list_pronunciations') return {};
            if(cmd !== 'save_pronunciation') throw Error(cmd);
            saved.push(args.extension);
        }};
    }""")
    upload = media.locator('.ear-file input').first
    notice = media.locator('.ear-notice')
    fixtures = Path(__file__).resolve().parent / 'fixtures'
    upload.set_input_files(fixtures / 'silence.wav')
    expect(notice).to_contain_text('已保存')
    assert media.evaluate('saved') == ['wav']
    # A decodable file with the wrong extension must not reach the native writer.
    for actual, claimed in [('ogg','wav'), ('wav','mp3'), ('mp3','wav')]:
        upload.set_input_files({'name':'renamed.'+claimed,'mimeType':'audio/'+claimed,
                                'buffer':(fixtures / ('silence.'+actual)).read_bytes()})
        expect(notice).to_contain_text(f'文件内容是 {actual.upper()}，与扩展名 .{claimed} 不符')
        assert media.evaluate('saved') == ['wav']
    upload.set_input_files(fixtures / 'silence.mp3')
    media.wait_for_function("saved.length === 2")
    assert media.evaluate('saved') == ['wav', 'mp3']
    opus = media.evaluate("""!!new Audio().canPlayType('audio/ogg; codecs="opus"')""")
    if opus:
        assert '.ogg' in upload.get_attribute('accept')
        upload.set_input_files(fixtures / 'silence.ogg')
        media.wait_for_function("saved.length === 3")
        assert media.evaluate('saved') == ['wav', 'mp3', 'ogg']
    upload.set_input_files({'name':'broken.wav','mimeType':'audio/wav','buffer':b'bad'})
    expect(notice).to_contain_text('原录音保留')
    assert media.evaluate('saved.length') == (3 if opus else 2)
    media.add_init_script("""const original = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function(type) {
            return type.startsWith('audio/ogg') ? '' : original.call(this,type);
        };""")
    media.reload()
    media.locator('[aria-label="听音与跟读"]').click()
    media.get_by_role('button', name='录音管理').click()
    assert '.ogg' not in upload.get_attribute('accept')
    # Restored files remain manageable, even when the device cannot play any of them.
    keys = media.locator('.ear-row div[title]').evaluate_all("nodes => nodes.slice(0,2).map(n => n.title)")
    assert len(keys) == 2
    media.evaluate("""keys => {
        window.isTauri = true;
        window.inventory = Object.fromEntries(keys.map(k=>[k,{extension:'ogg',personal:true}]));
        window.__TAURI_INTERNALS__ = {invoke: async cmd => {
            if (cmd === 'list_pronunciations') return {...inventory};
            throw Error(cmd);
        }};
    }""", keys)
    rescan = media.get_by_role('button', name='重新扫描')
    back = media.get_by_role('button', name='返回听力训练')
    rescan.click()
    expect(media.get_by_text('个人 · OGG（本机不支持）')).to_have_count(2)
    expect(media.get_by_role('button', name='移除', exact=True)).to_have_count(2)
    back.click()
    coverage = media.locator('.ear-box .soft-label')
    start = media.get_by_text('开始听音')
    expect(coverage).to_contain_text('已有录音 2 · 本机可用 0 /')
    expect(start).to_be_enabled()
    media.get_by_label('只用本地录音').check()
    expect(start).to_be_disabled()
    expect(media.get_by_text('这一级没有可用录音', exact=False)).to_be_visible()
    media.get_by_role('button', name='录音管理').click()
    media.evaluate("key => { inventory[key] = {extension:'wav',personal:true,format_ok:false}; }", keys[0])
    rescan.click()
    expect(media.get_by_text('个人 · WAV（格式异常）')).to_be_visible()
    back.click()
    expect(start).to_be_disabled()
    expect(coverage).to_contain_text('已有录音 2 · 本机可用 0 /')
    media.get_by_role('button', name='录音管理').click()
    media.evaluate("key => { inventory[key].format_ok = true; }", keys[0])
    rescan.click()
    expect(media.get_by_text('个人 · WAV', exact=True)).to_be_visible()
    back.click()
    expect(coverage).to_contain_text('已有录音 2 · 本机可用 1 /')
    expect(start).to_have_text('开始听音 · 1 题 →')
    expect(start).to_be_enabled()
    media.close()
    print('Recording imports, invalid data and unsupported OGG filtering OK. Opus decoded:', opus)
    # Exercise the reported article in its own temporary profile.
    check = browser.new_page()
    check.set_default_timeout(5000)
    check.route('**/*', serve)
    check.goto('https://pintype.test/')
    check.locator('[aria-label="词语训练"]').click()
    check.get_by_label("选择词语范围").select_option("neutral")
    expect(check.get_by_text("594 个词条")).to_be_visible()
    check.get_by_label("搜索词语").fill("早上")
    expect(check.locator(".word-row .word-pinyin")).to_have_text("zao3 shang5")
    check.locator('[aria-label="连续打字"]').click()
    check.locator('.flow-demo button').click()
    entry = check.locator('.flow-input input')
    progress = check.locator('.flow-practice .section-kicker')
    for n, sound in enumerate("shen1 zhen4 shi4 yi1 zuo4 nian2 qing1 er2 wen1 nuan3 de5 cheng2 shi4 zao3".split(),1):
        entry.press_sequentially(sound)
        expect(progress).to_contain_text(f"· {n} / 34")
    entry.press_sequentially("shang4")
    expect(check.locator(".flow-feedback b")).to_have_text("shang5")
    expect(check.locator(".flow-glyphs .current small")).to_have_text("shang")
    entry.press_sequentially("shang")
    entry.press("Enter")
    expect(progress).to_contain_text("· 15 / 34")
    expect(check.locator(".flow-input strong")).to_have_text("我")
    check.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]).flows[0].cursor===15')
    first = check.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).mistakes[0]')
    assert first["expected"]=="shang5" and first["context"]=="早上"
    # Restore a 1.0.1 run paused on the separate 儿 in 一会儿.
    check.evaluate("""() => {
        const k="pintype.snapshot.v1", s=JSON.parse(localStorage[k]);
        s.flows=[{...s.flows[0],id:"legacy-29",articleId:-29,title:"小组讨论",total:80,
            cursor:57,errors:[],missed:0,correcting:undefined}];
        localStorage[k]=JSON.stringify(s);
    }""")
    check.reload()
    check.locator('[aria-label="连续打字"]').click()
    check.locator(".flow-choice").filter(has_text="小组讨论").click()
    expect(check.locator(".flow-input strong")).to_have_text("会儿")
    entry.press_sequentially("huir4")
    expect(progress).to_contain_text("57 / 79")
    expect(check.locator(".flow-input strong")).to_have_text("最")
    check.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]).flows[0].total===79')
    check.reload()
    check.locator('[aria-label="连续打字"]').click()
    check.locator(".flow-choice").filter(has_text="小组讨论").click()
    expect(check.locator(".flow-input strong")).to_have_text("最")
    check.evaluate('''() => {localStorage.clear(); localStorage.setItem('pintype.arcade.event.partial','{');}''')
    check.reload()
    for mode in ['拼音雨','极速冲刺','弱点 Boss']:
        check.locator('[aria-label="'+mode+'"]').click()
        expect(check.locator('.arcade-launch button')).to_be_enabled()
        expect(check.get_by_text('已隔离 1 份异常游戏记录',exact=False)).to_be_visible()
    check.get_by_text('重新检查并恢复').click()
    expect(check.get_by_text('记录仍无法识别',exact=False)).to_be_visible()
    with check.expect_download() as download:
        check.get_by_text('导出异常记录').click()
    assert 'partial' in download.value.path().read_text(encoding='utf-8')
    check.locator('[aria-label="听音与跟读"]').click()
    check.evaluate('''() => {speechSynthesis.getVoices=()=>[{lang:'zh-CN',localService:true}];
        window.SpeechSynthesisUtterance=class {};speechSynthesis.speak=s=>s.onerror({error:'audio-busy'});}''')
    check.get_by_text('开始听音').click()
    expect(check.get_by_text('不会，查看答案')).to_be_disabled()
    check.locator('.sound-button').click()
    expect(check.locator('.audio-error')).to_be_visible()
    expect(check.get_by_text('不会，查看答案')).to_have_count(0)
    check.get_by_text('语音异常 · 跳过本题（不计成绩）').click()
    expect(check.locator('.practice-count')).to_have_text('2 / 10')
    assert check.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").attempts?.length??0') == 0
    check.evaluate('() => { speechSynthesis.speak=s=>s.onend(); }')
    check.locator('.sound-button').click()
    check.get_by_text('不会，查看答案').click()
    check.get_by_text('再试一次').click()
    expect(check.get_by_text('不会，查看答案')).to_be_disabled()
    check.evaluate('() => { speechSynthesis.speak=s=>s.onerror({error:"audio-busy"}); }')
    check.locator('.sound-button').click()
    expect(check.locator('.audio-error')).to_be_visible()
    check.keyboard.press('1')
    check.keyboard.press('Enter')
    expect(check.get_by_text('不会，查看答案')).to_have_count(0)
    check.get_by_text('语音异常 · 跳过本题（不计成绩）').click()
    expect(check.locator('.practice-count')).to_have_text('3 / 10')
    assert check.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).attempts.length') == 1
    check.close()
    print('Damaged arcade entry isolated and exported; failed listening skip unscored OK')
    print("Mandatory neutral tones, Shenzhen correction, 1.0.1 erhua resume and reload OK")

    page.locator('[aria-label="听音与跟读"]').click()
    page.get_by_text('单字辨音', exact=True).first.click()
    page.get_by_text('开始听音').click()
    choice = page.locator('.pair-grid button').first
    expect(choice).to_be_disabled()
    page.keyboard.press('1')
    page.locator('.sound-button').click()
    page.wait_for_function('!!window.finishAudio')
    page.keyboard.press('2')
    expect(choice).to_be_disabled()
    page.get_by_text('停止播放',exact=True).click()
    expect(page.get_by_text('不会，查看答案')).to_be_disabled()
    page.evaluate('window.finishAudio=null')
    page.locator('.sound-button').click()
    page.wait_for_function('!!window.finishAudio')
    page.evaluate('finishAudio()')
    expect(choice).to_be_enabled()
    page.keyboard.press('1')
    expect(page.locator('.feedback-box')).to_be_visible()
    page.wait_for_function('document.activeElement.id === "pinyin-answer"')
    page.keyboard.press('Enter')
    expect(page.locator('.practice-count')).to_have_text('2 / 10')
    expect(choice).to_be_disabled()
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).attempts.length') == 1
    for number in range(2, 11):
        page.locator('.sound-button').click()
        page.wait_for_function('!!window.finishAudio')
        page.evaluate('finishAudio()')
        page.get_by_text('不会，查看答案').click()
        page.wait_for_function('document.activeElement.id === "pinyin-answer"')
        page.keyboard.press('Enter')
    page.get_by_text('只练错题').click()
    field = page.locator('#pinyin-answer')
    field.fill('ma1')
    field.press('Enter')
    expect(page.locator('.feedback-box')).to_be_visible()
    data = page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"])')
    assert data['attempts'][0]['mode'] == 'retry:review'
    assert data['today_count'] == data['total_count'] == 10
    assert len(data['attempts']) == 11
    print('Wrong-only practice excluded from daily and lifetime totals OK')
    # Use a fresh browser snapshot. Switching on a retry must not lose the old
    # error, count a second first answer, or mark the following word as a retry.
    page.evaluate('localStorage.clear()')
    page.reload()
    page.get_by_text('开始今日计划').click()
    switch = page.get_by_text('本轮剩余听音改为看词拼写')
    for _ in range(10):
        page.locator('.practice-count').wait_for()
        if switch.count():
            break
        page.get_by_text('不会，查看答案').click()
        page.locator('.practice-foot .primary-button').click()
    # Daily listening starts automatically. A second click would race the playback gate.
    expect(switch).to_be_visible()
    page.wait_for_function('!!window.finishAudio')
    expect(page.locator('.sound-button')).to_have_text('停止播放')
    expect(page.get_by_text('不会，查看答案')).to_be_disabled()
    page.evaluate('finishAudio()')
    page.get_by_text('不会，查看答案').click()
    page.get_by_text('再试一次').click()
    switch.click()
    for _ in range(10):
        if page.locator('.practice-end').count():
            break
        page.get_by_text('不会，查看答案').click()
        page.locator('.practice-foot .primary-button').click()
    data = page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"])')
    assert data['today_count'] == len(data['attempts']) == 10
    assert [a['mode'] for a in data['attempts']][5:7] == ['words', 'listening']
    page.get_by_text('只练错题').click()
    expect(page.locator('.practice-count')).to_have_text('1 / 10')
    print('Daily listening retry switch, first answers and retained mistakes OK')

    page.locator('[aria-label="连续打字"]').click()
    page.locator('.flow-demo button').click()
    box = page.locator('.flow-input input')
    box.press_sequentially('shen1')
    page.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").flows?.[0]?.cursor===1')
    page.evaluate('''() => {const old=performance.now.bind(performance); performance.now=()=>old()+12000;}''')
    page.keyboard.press('Escape')
    page.get_by_text('保存并返回').click()
    page.locator('.flow-demo button').click()
    box.press_sequentially('zhen4')
    page.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").flows?.[0]?.cursor===2')
    data = page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"])')
    assert data['flows'][0]['elapsed'] >= 12000
    assert data['total_count'] == 12
    print('Typing pause, return and resume preserve active time without extra attempts')
    page.keyboard.press('Escape')
    page.get_by_text('保存并返回').click()
    page.locator('.flow-demo button').wait_for()
    page.locator('[aria-label="生存挑战"]').click()
    page.locator('.rail-hub .rail-main').click()
    page.locator('.rail-input input').fill('shen')
    page.keyboard.press('Escape')
    page.get_by_text('保存并返回').click()
    page.locator('.rail-hub .rail-main').click()
    expect(page.locator('.rail-input input')).to_have_value('shen')
    # Simulate another window saving a newer revision while this page is open.
    page.evaluate('''() => {
      const key = 'pintype.snapshot.v1', s = JSON.parse(localStorage[key]);
      s.trips[0].rev++; s.trips[0].draft = 'xin'; localStorage[key] = JSON.stringify(s);
    }''')
    page.locator('.rail-input button[type=button]').click()
    expect(page.get_by_role('alert')).to_contain_text('行程已发生变化')
    page.once('dialog', lambda dialog: dialog.accept())
    page.get_by_role('button', name='重新读取存档').click()
    page.locator('.rail-hub .rail-main').click()
    expect(page.locator('.rail-input input')).to_have_value('xin')
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).total_count') == 12
    print('Survival pause, conflict rejection and reload OK')
    # Resume embedded 1.0.1 answers through both actual page entry points.
    page.evaluate("""() => {
      const key='pintype.snapshot.v1', data=JSON.parse(localStorage[key]);
      const trip=data.trips[0];
      trip.deck[0]={id:'清楚',text:'清楚',pinyin:'qing1 chu3'};
      trip.draft='qing1';
      data.flights=[{id:'old-flight',rev:2,active:true,day:trip.day,turns:0,score:0,best:0,
        combo:0,right:0,lives:3,shield:false,paint:0,deck:trip.deck.slice(0,6),recent:[],
        route:'calm',leg:1,elapsed:0,draft:'qing1',misses:[],banner:''}];
      localStorage[key]=JSON.stringify(data);
    }""")
    for label, entry, key in [('生存挑战','.rail-hub .rail-main','trips'), ('无尽挑战','.air-body .primary-button','flights')]:
        page.reload()
        page.get_by_label(label, exact=True).click()
        page.locator(entry).first.click()
        prompt=page.get_by_label("输入目标拼音", exact=True)
        expect(prompt).to_have_value("qing1")
        prompt.fill("qing1 chu5")
        prompt.press("Enter")
        page.wait_for_function('k=>JSON.parse(localStorage["pintype.snapshot.v1"])[k][0].turns===1',arg=key)
        after=page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"])')
        assert after[key][0]['lives']==3 and after[key][0]['right']==1
        assert after['attempts'][0]['correct'] and after['attempts'][0]['expected']=='qing1 chu5'
    print('Survival and endless resume with current pronunciations OK')
    # 1.0.1: a missing pronunciation must never consume the next character.
    page.evaluate('localStorage.clear()')
    page.reload()
    def button(name):
        return page.get_by_role("button", name=name).first
    button("连续打字").click()
    page.locator(".flow-demo button").click()
    box.press_sequentially("shen1")
    page.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").flows?.[0]?.cursor===1')
    page.evaluate("""() => {
      const k="pintype.snapshot.v1",s=JSON.parse(localStorage[k]);
      s.flows[0].rev++; s.flows[0].cursor++; localStorage[k]=JSON.stringify(s);
    }""")
    box.press_sequentially("zhen4")
    button("重新读取最新进度").click()
    with page.expect_download() as download:
        button("导出冲突记录").click()
    assert '"typed": "zhen4"' in download.value.path().read_text(encoding="utf8")
    assert page.evaluate('JSON.parse(localStorage["pintype.flow.conflicts.v1"]).length') == 1
    assert page.evaluate('localStorage.getItem("pintype.flow.pending.v1")') is None
    page.reload()
    button("连续打字").click()
    page.locator(".flow-demo button").click()
    box.press_sequentially("shi4")
    page.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").flows?.[0]?.cursor===3')
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).total_count') == 2
    print("Stale typing branch archived, latest cursor resumes after reload OK")
    page.evaluate("""() => {
      const write=Storage.prototype.setItem;
      window.blockWrite=true;
      Storage.prototype.setItem=function(k,v) {
        if(window.blockWrite && k.startsWith("pintype.flow.event."))
          throw new DOMException("空间不足","QuotaExceededError");
        return write.call(this,k,v);
      };
    }""")
    box.press_sequentially("yi1")
    expect(page.get_by_role("alert")).to_contain_text("这次答案尚未保存")
    expect(button("保留待保存记录并返回选文")).to_have_count(0)
    page.once("dialog",lambda dialog:dialog.dismiss())
    button("放弃这次答案并返回").click()
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).total_count') == 2
    page.evaluate("window.blockWrite=false")
    button("重试保存").click()
    page.wait_for_function('JSON.parse(localStorage["pintype.snapshot.v1"]??"{}").flows?.[0]?.cursor===4')
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).total_count') == 3
    print("Storage full, cancel discard and retry exactly once OK")
    page.evaluate('localStorage.clear()')
    page.reload()
    # A favorite owns its reading, even after the custom word is deleted.
    button('我的词库').click()
    button('添加生词').click()
    page.get_by_label('汉字或词语').fill('温和')
    page.locator('#word-reading').fill('wen1 he2')
    button('保存词条').click()
    page.get_by_label('选择温和').check()
    button('收藏所选').click()
    expect(page.get_by_label('选择温和')).not_to_be_checked()
    page.get_by_label('选择温和').check()
    button('删除所选').click()
    button('确认删除').click()
    expect(page.locator('.vault-entry')).to_have_count(0)
    button('我的收藏').click()
    button('开始练习').click()
    page.locator('#pinyin-answer').fill('wen1 he4')
    button('确认答案').click()
    expect(page.locator('.feedback-box')).to_contain_text('已加入错音库')
    page.reload()
    button('错音库').click()
    expect(page.get_by_text('旧版读音已更新',exact=False)).to_have_count(0)
    button('未到期').click()
    expect(page.locator('.review-row .word-pinyin')).to_have_text('wen1 he2')
    button('复习本组').click()
    page.locator('#pinyin-answer').fill('wen1 he2')
    button('确认答案').click()
    expect(page.locator('.feedback-box')).to_contain_text('回答正确')
    print('Favorite reading survives deletion, reload and mistake review OK')
    page.evaluate('localStorage.clear()')
    page.reload()
    button("我的词库").click()
    button("批量导入").click()
    page.get_by_label("批量生词内容").fill("深圳,shēn zhen\n深圳,shen1 zhen4")
    button("预览导入").click()
    expect(page.locator(".bad-line")).to_contain_text("请标明声调")
    button("确认导入 1 条").click()
    expect(page.locator(".vault-entry")).to_contain_text("shen1 zhen4")
    button("批量导入").click()
    page.get_by_label("批量生词内容").fill("\n".join(["银行","装"*31,"窗"*40,"双"*40,"装"*41,"花,"+"a"*361]))
    button("预览导入").click()
    expect(page.locator(".bad-line")).to_have_count(2)
    button("确认导入 4 条").click()
    expect(page.locator(".vault-entry")).to_have_count(5)
    saved=page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).words')
    assert {row["word"]:len(row["pinyin"]) for row in saved if len(row["word"])>2}=={"装"*31:247,"窗"*40:319,"双"*40:319}
    print("Long generated pinyin saved alongside normal words, malformed rows skipped OK")
    button("文章训练").click()
    body = page.locator(".article-textarea")
    body.fill("𠮷野家在中国")
    button("生成拼音预览").click()
    boxes = page.locator(".preview-row input")
    assert boxes.evaluate_all("els=>els.map(e=>e.value)") == ["","ye3","jia1","zai4","zhong1 guo2"]
    button("保存文章与拼音").click()
    expect(boxes.first).to_be_focused()
    boxes.first.fill("ji2")
    button("校对并另存").click()
    button("保留草稿").click()
    page.reload()
    button("文章训练").click()
    expect(body).to_have_value("𠮷野家在中国")
    expect(boxes.first).to_have_value("ji2")
    page.locator(".article-import input[type=file]").set_input_files(
        {"name":"续练检查.txt","mimeType":"text/plain","buffer":"我。你。".encode()})
    button("放弃修改并继续").click()
    expect(body).to_have_value("我。你。")
    button("生成拼音预览").click()
    button("保存文章与拼音").click()
    page.locator(".article-card").filter(has_text="续练检查").get_by_role("button", name="开始练习").click()
    for py, action in [("wo3","下一题"),("ni3","查看结果"),("wo3","← 返回")]:
        page.locator("#pinyin-answer").fill(py)
        button("确认答案").click()
        page.locator(".feedback-box").wait_for()
        button(action).click()
        if action == "查看结果":
            button("再练一轮").click()
    button("继续练习").click()
    expect(page.locator(".question-word")).to_have_text("你")
    print("Tone validation, unknown characters, guarded imports and replay resume OK")
    previous_count = page.evaluate("""() => {
      const k="pintype.snapshot.v1", data=JSON.parse(localStorage[k]);
      const article=data.articles[0];
      article.revision=(article.revision??0)+1;
      article.content="大。小。";
      article.tokens=[{text:"大",pinyin:"da4"},{text:"小",pinyin:"xiao3"}];
      data.progress=[];
      localStorage[k]=JSON.stringify(data);
      return data.total_count;
    }""")
    page.locator("#pinyin-answer").fill("ni3")
    button("确认答案").click()
    expect(page.locator(".toast")).to_contain_text("本次答案未计分")
    expect(page.locator(".article-card").first).to_contain_text("大。小。")
    updated = page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"])')
    assert updated["progress"] == [] and updated["total_count"] == previous_count
    body.fill("行。行。")
    button("生成拼音预览").click()
    boxes.first.fill("hang2")
    body.fill("行。")
    page.once("dialog",lambda dialog:dialog.dismiss())
    button("更新拼音（保留校对）").click()
    expect(button("更新拼音（保留校对）")).to_be_visible()
    draft=page.evaluate('JSON.parse(localStorage[sessionStorage["pintype.article.slot"]])')
    assert len(draft["tokens"]) == 2 and draft["tokens"][0]["pinyin"] == "hang2"
    body.fill("走。行。")
    page.once("dialog",lambda dialog:dialog.accept())
    button("更新拼音（保留校对）").click()
    expect(boxes.nth(1)).to_have_value("xing2")
    print("Stale article refused, duplicate sentence correction and cancel OK")

    # Other windows may edit an article or advance the same lesson.
    page.evaluate("""() => {
      localStorage.clear();
      localStorage["pintype.snapshot.v1"]=JSON.stringify({articles:[{
        id:1,title:"并行练习",content:"我。你。他。",edit_version:0,revision:0,
        tokens:[{text:"我",pinyin:"wo3"},{text:"你",pinyin:"ni3"},{text:"他",pinyin:"ta1"}]
      }]});
    }""")
    page.reload()
    button("文章训练").click()
    own = page.locator(".article-card").filter(has_text="并行练习")
    own.get_by_role("button", name="开始练习").click()
    page.evaluate("""() => {
      const k="pintype.snapshot.v1", d=JSON.parse(localStorage[k]);
      d.progress=[{article_key:"1",next_index:2,total:3,progress_version:2}];
      localStorage[k]=JSON.stringify(d);
    }""")
    page.locator("#pinyin-answer").fill("wo3")
    button("确认答案").click()
    expect(page.locator(".toast")).to_contain_text("其他窗口已更新练习进度")
    expect(own).to_contain_text("2 / 3")
    own.get_by_role("button",name="从头练").click()
    page.locator("#pinyin-answer").fill("wo3")
    button("确认答案").click()
    page.locator(".feedback-box").wait_for()
    button("← 返回").click()
    expect(own).to_contain_text("1 / 3")
    own.get_by_role("button",name="编辑拼音").click()
    page.locator(".title-input").fill("保留我的草稿")
    page.evaluate("""() => {
      const k="pintype.snapshot.v1", d=JSON.parse(localStorage[k]);
      Object.assign(d.articles[0],{content:"大。小。",revision:1,edit_version:1,
        tokens:[{text:"大",pinyin:"da4"},{text:"小",pinyin:"xiao3"}]});
      d.progress=[{article_key:"1",next_index:1,total:2,progress_version:1}];
      localStorage[k]=JSON.stringify(d);
    }""")
    page.reload()
    button("文章训练").click()
    expect(body).to_have_value("我。你。他。")
    page.evaluate('localStorage.removeItem(sessionStorage["pintype.article.slot"])')
    button("保存文章与拼音").click()
    expect(page.get_by_text("当前草稿已保留",exact=False)).to_be_visible()
    page.reload()
    button("文章训练").click()
    expect(page.get_by_text("当前草稿已保留",exact=False)).to_be_visible()
    expect(body).to_have_value("我。你。他。")
    button("另存为新文章").click()
    expect(own).to_contain_text("大。小。")
    expect(own).to_contain_text("1 / 2")
    expect(page.locator(".article-card").filter(has_text="保留我的草稿")).to_contain_text("我。你。他。")
    own.get_by_role("button",name="连续打字").click()
    box.press_sequentially("da4xiao3")
    expect(page.locator(".flow-result")).to_be_visible()
    page.evaluate("""() => {
      const k="pintype.snapshot.v1", d=JSON.parse(localStorage[k]);
      d.articles=d.articles.filter(a=>a.id!==1);
      d.flows=[]; d.progress=[];
      localStorage[k]=JSON.stringify(d);
    }""")
    button("再打一次").click()
    expect(page.locator(".flow-page [role=alert]")).to_contain_text("文章已删除")
    expect(page.locator(".flow-result")).to_have_count(0)
    print("Progress conflict, intentional restart, stale draft copy and missing replay article OK")

    # Two independent editors on the same origin share saved articles, not drafts.
    page.evaluate("""() => {
      localStorage.clear();
      localStorage["pintype.snapshot.v1"]=JSON.stringify({articles:[{
        id:1,title:"双窗口测试",content:"我。你。",edit_version:0,revision:0,
        tokens:[{text:"我",pinyin:"wo3"},{text:"你",pinyin:"ni3"}]
      }]});
    }""")
    page.reload()
    button("文章训练").click()
    body.fill("第一份未保存的草稿。")
    card = page.locator(".article-card").filter(has_text="双窗口测试")
    card.get_by_role("button",name="删除").click()
    other = context.new_page()
    other.set_default_timeout(5000)
    other.route("**/*",serve)
    other.on("pageerror",lambda error:errors.append(str(error)))
    other.goto("https://pintype.test/")
    other.get_by_role("button",name="文章训练").first.click()
    other_body = other.locator(".article-textarea")
    expect(other_body).to_have_value("")
    other_card = other.locator(".article-card").filter(has_text="双窗口测试")
    other_card.get_by_role("button",name="编辑拼音").click()
    other_body.fill("大。小。")
    other.get_by_role("button",name="更新拼音（保留校对）").click()
    other.get_by_role("button",name="保存文章与拼音").click()
    other_card.get_by_role("button",name="开始练习").click()
    other.locator("#pinyin-answer").fill("da4")
    other.get_by_role("button",name="确认答案").click()
    expect(other.locator(".feedback-box")).to_be_visible()
    card.locator(".danger-button").click()
    expect(page.locator(".toast")).to_contain_text("本次未删除任何记录")
    expect(card).to_contain_text("大。小。")
    expect(card).to_contain_text("1 / 2")
    expect(card.locator(".danger-button")).to_have_count(0)
    button("首页").click()
    button("文章训练").click()
    expect(body).to_have_value("第一份未保存的草稿。")
    other.get_by_role("button",name="← 返回").click()
    other_body.fill("第二份未保存的草稿。")
    other.reload()
    other.get_by_role("button",name="文章训练").first.click()
    expect(other_body).to_have_value("第二份未保存的草稿。")
    page.reload()
    button("文章训练").click()
    expect(body).to_have_value("第一份未保存的草稿。")
    button("取消编辑").click()
    button("放弃修改并继续").click()
    expect(body).to_have_value("")
    button("恢复其他窗口留下的草稿").click()
    expect(page.get_by_text("暂无可恢复的草稿",exact=False)).to_be_visible()
    other_slot = other.evaluate('sessionStorage.getItem("pintype.article.slot")')
    assert other_slot
    other.close()
    page.bring_to_front()
    # Closing the page and releasing its Web Lock are asynchronous.
    page.wait_for_function(
        "async key => !(await navigator.locks.query()).held.some(lock => lock.name === key)",
        arg=other_slot,
    )
    button("恢复其他窗口留下的草稿").click()
    expect(body).to_have_value("第二份未保存的草稿。")
    card.get_by_role("button",name="删除").click()
    card.locator(".danger-button").click()
    expect(card).to_have_count(0)
    expect(body).to_have_value("第二份未保存的草稿。")
    print("Concurrent draft isolation, recovery and versioned deletion OK")

    # Saved, split 儿 must not block unrelated edits or erase a manual reading.
    page.evaluate("""() => {
        localStorage.clear();
        localStorage["pintype.snapshot.v1"]=JSON.stringify({articles:[{
          id:1,title:"旧版儿化",content:"一会儿。行。",edit_version:0,revision:0,
          tokens:[{text:"一",pinyin:"yi1"},{text:"会",pinyin:"hui4"},{text:"儿",pinyin:"er5"},{text:"行",pinyin:"hang2"}]
        }]});
    }""")
    page.reload()
    button("文章训练").click()
    page.locator(".article-card").filter(has_text="旧版儿化").get_by_role("button",name="编辑拼音").click()
    body.fill("一会儿。行。再见。")
    page.once("dialog",lambda dialog:dialog.dismiss())
    button("更新拼音（保留校对）").click()
    assert len(page.evaluate('JSON.parse(localStorage[sessionStorage["pintype.article.slot"]]).tokens'))==4
    page.once("dialog",lambda dialog:dialog.accept())
    button("更新拼音（保留校对）").click()
    expect(boxes.nth(1)).to_have_value("huir4")
    expect(boxes.nth(2)).to_have_value("hang2")
    button("保存文章与拼音").click()
    expect(body).to_have_value("")
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).articles[0].tokens[2].pinyin')=="hang2"
    print("Legacy erhua regroup, cancel, preserve corrections and save OK")

    # A broken preview or unknown draft must never turn into an empty auto-save.
    draft_key = "pintype.article.draft.v1"
    for broken in ('{"version":2,"title":"保留标题","content":"保留正文。","sentences":["保留正文。"],"tokens":[{"text":"保留","pinyin":"bao3 liu2","sentenceIndex":0,"start":0,"end":2}]}',
                   '{"version":2,"title":"保留标题","content":"保留正文。","sentences":[],"tokens":[{"text":"保","pinyin":"bao3","sentenceIndex":1}]}', "{"):
        page.evaluate("([key,raw])=>{localStorage.clear();localStorage[key]=raw}", [draft_key,broken])
        page.reload()
        button("文章训练").click()
        expect(page.get_by_role("alert").filter(has_text="草稿读取异常")).to_be_visible()
        assert page.evaluate("k=>localStorage.getItem(k)",draft_key)==broken
        if len(broken)>1:
            expect(body).to_have_value("保留正文。")
            expect(page.locator(".title-input")).to_have_value("保留标题")
            button("生成拼音预览").click()
            expect(button("保存文章与拼音")).to_be_visible()
            assert "".join(page.locator(".preview-row strong").all_text_contents())=="保留正文"
        else:
            body.fill("重新开始。")
        page.wait_for_function("raw=>Object.keys(localStorage).some(k=>k.startsWith('pintype.article.damaged.') && localStorage[k]===raw)",arg=broken)
        page.reload()
        button("文章训练").click()
        expect(body).to_have_value("保留正文。" if len(broken)>1 else "重新开始。")
    print("Damaged draft recovery, original preservation and reload OK")

    # The text can be complete while a valid-looking offset highlights the wrong word.
    page.evaluate("""key=>{
      localStorage.clear();
      localStorage[key]=JSON.stringify({version:2,title:"定位复核",content:"银行行长。",
        sentences:["银行行长。"],tokens:[
          {text:"银行",pinyin:"yin2 hang2",sentenceIndex:0,start:0,end:2},
          {text:"行长",pinyin:"hang2 zhang3",sentenceIndex:0,start:0,end:2}]});
    }""",draft_key)
    page.reload()
    button("文章训练").click()
    expect(page.get_by_role("alert").filter(has_text="草稿读取异常")).to_be_visible()
    expect(body).to_have_value("银行行长。")
    expect(button("保存文章与拼音")).to_have_count(0)
    button("生成拼音预览").click()
    button("保存文章与拼音").click()
    page.locator(".article-card").filter(has_text="定位复核").get_by_role("button",name="开始练习").click()
    expect(page.locator(".sentence-context mark")).to_have_text("银行")
    page.locator("#pinyin-answer").fill("yin2 hang2")
    button("确认答案").click()
    button("下一题").click()
    expect(page.locator(".question-word")).to_have_text("行长")
    expect(page.locator(".sentence-context mark")).to_have_text("行长")
    button("← 返回").click()
    body.fill("他得了奖。这位老师性格很温和。屋里很温和。同学得了奖。水温和天气有关。有只想飞的小鸟。我只看到一只鸟。")
    button("生成拼音预览").click()
    readings=page.locator(".preview-row").evaluate_all("""rows=>rows.map(r=>[
      r.querySelector("strong").textContent,r.querySelector("input").value])""")
    assert [py for word,py in readings if word in ('得','温和','水温','和','只')]==[
        'de2','wen1 he2','wen1 huo5','de2','shui3 wen1','he2','zhi1','zhi3','zhi1']
    body.fill('我只喝水。有只想飞的鸽子。他想长高。一点儿时间。水温和空气温度。周一只开半天门。这只是我的看法。这只需要一分钟。水温和 pH 值有关。这水温和极了。这只有一个正确的答案。这只会增加你的负担。这只会带来新的问题。上周一只猫跑了。')
    button('更新拼音（保留校对）').click()
    button('保存文章与拼音').click()
    page.locator('.article-card').filter(has_text='我只喝水').get_by_role('button',name='开始练习').click()
    answers={'只':['zhi3','zhi1','zhi3','zhi3','zhi3','zhi3','zhi1'],'只是':['zhi3 shi4'],'只有':['zhi3 you3'],'长':['zhang3'],'点儿':['dianr3'],
             '水温':['shui3 wen1','shui3 wen1'],'和':['he2','he2'],'温和':['wen1 huo5']}
    article=page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).articles[0]')
    for i,token in enumerate(article['tokens']):
        word=token['text']
        expect(page.locator('.question-word')).to_have_text(word)
        py=answers[word].pop(0) if word in answers else token['pinyin']
        page.locator('#pinyin-answer').fill(py)
        button('确认答案').click()
        expect(page.locator('.feedback-box')).to_contain_text('回答正确')
        button('下一题' if i+1<len(article['tokens']) else '查看结果').click()
    assert not any(answers.values())
    expect(page.locator('.practice-end')).to_contain_text('本轮全部答对')
    print("Draft offset repair, practice highlight and contextual readings OK")

    # Simulate a device where the test fails to play, after completing the written part.
    page.evaluate("""() => {
      const items=Array.from({length:50},(_,i)=>({id:String(i),kind:i<40?"words":"listening",
        text:"深圳",pinyin:"shen1 zhen4",skill:i<40?"声调":"听音"}));
      localStorage["pintype.snapshot.v1"]=JSON.stringify({papers:[{id:"test",day:"2026-01-01",
        items,results:Array(40).fill(true)}]});
    }""")
    page.reload()
    page.evaluate('() => { window.speechSynthesis.speak = speech => window.failAudio = () => speech.onerror({error:"audio-busy"}); }')
    button("能力测评").click()
    button("继续测评").click()
    page.wait_for_function('!!window.failAudio')
    expect(button('不会，跳过本题')).to_be_disabled()
    page.evaluate('failAudio()')
    expect(button('不会，跳过本题')).to_have_count(0)
    button("保留进度，稍后继续").click()
    expect(page.locator(".resume-box")).to_contain_text("40 / 50")
    assert page.evaluate('JSON.parse(localStorage["pintype.snapshot.v1"]).papers[0].results.length') == 40
    for raw in ('{','{"flights":[null]}','{"papers":[{}]}','{"flows":[null]}'):
        page.evaluate('raw=>localStorage["pintype.snapshot.v1"]=raw',raw)
        page.reload()
        button("从备份恢复").click()
        expect(button("导入备份文件")).to_be_visible()
        assert page.evaluate('localStorage["pintype.snapshot.v1"]') == raw
    # Test the independent React recovery boundary with a broken display value.
    page.evaluate("""localStorage["pintype.snapshot.v1"]=JSON.stringify({
      words:[{id:1,word:"深圳",pinyin:null}]
    })""")
    page.reload()
    expect(page.get_by_text("暂时无法显示学习页面")).to_be_visible()
    button("从备份恢复").click()
    expect(button("导入备份文件")).to_be_visible()
    print("Failed assessment audio, damaged snapshots and render fallback OK")
    assert not errors, errors
    print('Simulated listening gate, numeric selection, Enter and next question OK')
    browser.close()
