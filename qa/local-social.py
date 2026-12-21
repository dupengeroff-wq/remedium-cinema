"""Run the two legacy browser suites with independent disposable databases."""
import json,os,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
failed=[]
for script in ('browser','social'):
    for engine in os.getenv('RC_ENGINES','chromium webkit').split():
        child=subprocess.Popen(['node','qa/notifications-fixture.mjs'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,
            env=dict(os.environ,RC_FRESH_BROWSER='1',REMEDIUM_TEST_NATIVE_PG='0',REMEDIUM_TEST_NEON_QA='0'))
        try:
            data=json.loads(child.stdout.readline())
            env=dict(os.environ,APP_ORIGIN=data['origin'],REMEDIUM_QA_ENGINE=engine,SOCIAL_BROWSERS=engine)
            for actor in ('alice','bob','eve'):
                env['RC_BROWSER_'+actor.upper()]=data[actor]['cookie']
            code=subprocess.call([sys.executable,'qa/'+script+'.py'],cwd=root,env=env)
            if code:failed.append((script,engine))
        finally:
            child.stdin.close()
            child.wait(timeout=30)
if failed:raise RuntimeError(failed)
