"""Private collection and player boundaries. Only synthetic sessions and loopback HTTP."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def check(engine):
    opts = {}
    if engine.name == 'chromium' and os.getenv('RC_CHROMIUM_BINARY'):
        opts['executable_path'] = os.environ['RC_CHROMIUM_BINARY']
    with subprocess.Popen(['node', 'qa/vk-loopback.mjs'], cwd=root, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, text=True) as server:
        browser = engine.launch(**opts)
        try:
            data = json.loads(server.stdout.readline())
            origin = data['origin']
            assert origin.startswith('https://127.0.0.1:')
            ctx = browser.new_context(ignore_https_errors=True, service_workers='block', reduced_motion='reduce')
            name, value = data['owner']['cookie'].split('=', 1)
            ctx.add_cookies([dict(name=name, value=value, url=origin+'/', httpOnly=True, secure=True)])
            attempted = []

            def restrict(route):
                url = route.request.url
                if url.startswith(origin+'/'):
                    return route.continue_()
                if url.startswith('https://vkvideo.ru/'):
                    attempted.append(route.request.resource_type)
                return route.abort()

            ctx.route('**/*', restrict)
            p = ctx.new_page()
            p.set_default_timeout(15000)
            p.goto(origin+'/', wait_until='domcontentloaded')
            p.wait_for_function('inRoom && socket.connected')
            p.evaluate("""() => {
              watchPanel.showModal();watchOpenEditor();
              window.beforeCards=localStorage.getItem(WATCH_KEY);
              window.saveCard=async source=>{
                $('watchSource').value=source;
                $('watchName').value='Local';
                await $('watchForm').onsubmit({preventDefault(){}});
                return $('watchFormStatus').textContent;
              };
            }""")
            for url, error in [('https://other.invalid/file.mp4', 'не поддерживается'),
                               ('https://vk.com/video-10_22.mp4', 'не поддерживается'),
                               ('https://m.vkvideo.ru/video-10_21', 'недоступно')]:
                assert error in p.evaluate('url=>saveCard(url)', url)
                assert p.evaluate('localStorage.getItem(WATCH_KEY)===beforeCards && !$("watchCommit").disabled')
            print(engine.name, 'rejected links preserve cards OK')
            assert p.evaluate("""async()=>{
              const source='https://m.vk.com/video-10_20?from=search';
              const save=saveCard(source);
              const busy=$('watchCommit').disabled;
              watchCloseEditor(false);watchOpenEditor();
              $('watchSource').value=source;$('watchName').value='Local';
              await save;
              if(!busy||watchEditor.hidden||beforeCards!==localStorage.getItem(WATCH_KEY))return false;
              await Promise.all([saveCard(source),saveCard(source)]);
              const old=JSON.parse(beforeCards),items=JSON.parse(localStorage.getItem(WATCH_KEY));
              if(!watchEditor.hidden||items.length!==old.length+1||items.at(-1).source!=='https://vkvideo.ru/video-10_20')return false;
              if(JSON.stringify(items.slice(0,-1))!==beforeCards)return false;
              watchOpenEditor();await saveCard('');
              return watchEditor.hidden && watchItems.length===old.length+2 && watchItems.at(-1).source==='';
            }""")
            print(engine.name, 'stale response, double submit, canonical link and no-source card OK')
            assert p.evaluate("""()=>{
              watchPanel.close();
              const base='https://vkvideo.ru/video_ext.php?oid=-10&id=20';
              for(const embed of [undefined,'bad',base+'&id=99',base+'&redirect=x',base+'#x',
                 base.replace('20','21'),base.replace('vkvideo.ru','other.invalid')]){
                showMedia({type:'vk',url:'https://vkvideo.ru/video-10_20',embed});
                if($('vk').childElementCount||$('playerStatus').textContent!==CinemaVK.unavailable)return false;
              }
              return true;
            }""")
            assert not attempted
            print(engine.name, 'invalid embeds rejected before SDK or iframe OK')
        finally:
            browser.close()
            server.stdin.close()
            code = server.wait(timeout=20)
        assert code == 0


with sync_playwright() as pw:
    for engine in (pw.chromium, pw.webkit):
        check(engine)
