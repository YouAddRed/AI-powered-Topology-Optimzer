"""Run checks in a separate headless Chrome profile. Uses only Python 3.10+ on Windows."""
import json, os, subprocess, tempfile, sys, msvcrt, threading
from pathlib import Path
from contextlib import nullcontext

ROOT = Path(__file__).resolve().parents[1]
CHROME = os.getenv("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
def main(work, *, monitor=None):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        rd, write = os.pipe()
        read, wr = os.pipe()
        handles = [msvcrt.get_osfhandle(fd) for fd in (rd,wr)]
        for h in handles: os.set_handle_inheritable(h,True)
        startup = subprocess.STARTUPINFO()
        startup.lpAttributeList = {"handle_list": handles}
        cmd = [CHROME, "--headless=new", "--no-first-run", "--disable-background-networking",
               "--no-default-browser-check", "--remote-debugging-pipe",
               "--remote-debugging-io-pipes="+','.join(map(str,handles)), "--user-data-dir="+profile,
               "--disable-gpu", "--in-process-gpu", "--disable-extensions",
               "--window-size=1440,960", "about:blank"]
        proc = subprocess.Popen(cmd, startupinfo=startup, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(rd)
        os.close(wr)
        deadline=threading.Timer(float(os.getenv("TEST_TIMEOUT","45")),proc.terminate)
        deadline.start()
        try:
            buf = bytearray()
            session = {}
            with os.fdopen(write,'wb',0) as out, os.fdopen(read,'rb',0) as inp:
                def cdp(method, **kwargs):
                    out.write(json.dumps(dict(id=1, method=method, params=kwargs, **session)).encode()+b'\0')
                    while True:
                        while 0 not in buf:
                            data = inp.read(65536)
                            if not data: raise RuntimeError('Chrome pipe closed')
                            buf.extend(data)
                        end = buf.index(0)
                        msg = json.loads(buf[:end])
                        del buf[:end+1]
                        if 'id' in msg: break
                        if msg['method']=='Runtime.exceptionThrown':
                            print(msg['params']['exceptionDetails'], flush=True)
                    if 'error' in msg: raise RuntimeError(msg['error'])
                    return msg['result']
                def js(expression):
                    reply = cdp('Runtime.evaluate', expression=expression, returnByValue=True, awaitPromise=True)
                    if 'exceptionDetails' in reply: raise RuntimeError(reply['result']['description'])
                    return reply['result'].get('value')
                tab = next(t for t in cdp('Target.getTargets')['targetInfos'] if t['type']=='page')
                session.update(cdp('Target.attachToTarget',targetId=tab['targetId'],flatten=True))
                cdp('Runtime.enable')
                with monitor(proc.pid) if monitor else nullcontext():
                    work(cdp, js)
                session.clear()
                try: cdp('Browser.close')
                except Exception: pass
        finally:
            deadline.cancel()
            try: proc.wait(2)
            except subprocess.TimeoutExpired: proc.terminate(); proc.wait()

def numerical(cdp,js):
    for name in ['solid','geometry','build','reactions','ribs','optimize']:
        p = ROOT/'src'/(name+'.js')
        if p.exists(): js(p.read_text(encoding='utf8'))
    for name in sys.argv[1:] or ['solid']:
        test = (ROOT/'tests'/(name+'.js')).read_text(encoding='utf8')
        print(name,js(test),flush=True)
if __name__ == '__main__': main(numerical)
