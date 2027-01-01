"""Sample Chrome process-tree private commit during a real cube solve, replay and STL save.

Windows, Python 3.10+. Run from the repo root with tests/browser-memory.py --size 80.
Each peak is the maximum sum at a sample, not the sum of individual process peaks.
"""
import argparse
from contextlib import contextmanager
import ctypes as ct
from ctypes.wintypes import DWORD, HANDLE, BOOL
import hashlib
import json
import os
from pathlib import Path
import tempfile
import threading
import time

from browser import ROOT, main

kernel = ct.WinDLL('kernel32', use_last_error=True)


class ProcessEntry(ct.Structure):
    _fields_ = [('size', DWORD), ('usage', DWORD), ('pid', DWORD), ('heap', ct.c_size_t),
                ('module', DWORD), ('threads', DWORD), ('parent', DWORD), ('priority', ct.c_long),
                ('flags', DWORD), ('exe', ct.c_wchar * 260)]


class MemoryCountersEx(ct.Structure):
    _fields_ = [('size', DWORD), ('faults', DWORD), ('workingSet', ct.c_size_t * 2),
                ('poolQuota', ct.c_size_t * 4), ('pagefile', ct.c_size_t * 2),
                ('privateUsage', ct.c_size_t)]


kernel.CreateToolhelp32Snapshot.argtypes = [DWORD, DWORD]
kernel.CreateToolhelp32Snapshot.restype = HANDLE
kernel.Process32FirstW.argtypes = kernel.Process32NextW.argtypes = [HANDLE, ct.POINTER(ProcessEntry)]
kernel.OpenProcess.argtypes = [DWORD, BOOL, DWORD]
kernel.OpenProcess.restype = HANDLE
kernel.K32GetProcessMemoryInfo.argtypes = [HANDLE, ct.POINTER(MemoryCountersEx), DWORD]
kernel.CloseHandle.argtypes = [HANDLE]


def tree_private_bytes(root):
    snapshot = kernel.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if snapshot == HANDLE(-1).value:
        raise ct.WinError(ct.get_last_error())
    children = {}
    try:
        entry = ProcessEntry(ct.sizeof(ProcessEntry))
        more = kernel.Process32FirstW(snapshot, ct.byref(entry))
        while more:
            children.setdefault(entry.parent, []).append(entry.pid)
            more = kernel.Process32NextW(snapshot, ct.byref(entry))
        if ct.get_last_error() != 18:  # ERROR_NO_MORE_FILES
            raise ct.WinError(ct.get_last_error())
    finally:
        kernel.CloseHandle(snapshot)

    counters = MemoryCountersEx(ct.sizeof(MemoryCountersEx))
    total = 0
    pending = [root]
    while pending:
        pid = pending.pop()
        pending.extend(children.get(pid, ()))
        handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            if pid != root and ct.get_last_error() == 87:  # exited since snapshot
                continue
            raise ct.WinError(ct.get_last_error())
        try:
            if not kernel.K32GetProcessMemoryInfo(handle, ct.byref(counters), ct.sizeof(counters)):
                raise ct.WinError(ct.get_last_error())
            total += counters.privateUsage
        finally:
            kernel.CloseHandle(handle)
    return total


class Monitor:
    def __init__(self):
        self.lock = threading.Lock()
        self.peaks = {}
        self.samples = []
        self.count = 0
        self.error = None
        self.phase = 'baseline'

    def sample(self, next_phase=None):
        with self.lock:
            if self.error:
                raise self.error
            size = tree_private_bytes(self.pid)
            self.samples.append((time.time_ns()//1_000_000, self.phase, mib(size)))
            self.count += 1
            self.peaks[self.phase] = max(self.peaks.get(self.phase, 0), size)
            if next_phase:
                self.phase = next_phase
                self.peaks[next_phase] = size
            return size

    @contextmanager
    def track(self, pid):
        self.pid = pid
        stop = threading.Event()

        def poll():
            try:
                while not stop.wait(.2):
                    self.sample()
            except Exception as error:
                self.error = error

        self.sample()
        thread = threading.Thread(target=poll)
        thread.start()
        try:
            yield
        finally:
            stop.set()
            thread.join()


def mib(n):
    return round(n / 2**20, 1)


def trace_worker(js):
    probes = """
    ;(()=>{
      const marks=[]
      let part='search', step='setup'
      function mark(name) {
        step=name
        marks.push([Date.now(),part+' '+name])
      }
      const send=self.postMessage.bind(self)
      self.postMessage=(event,...rest)=>{
        if(event.stage==='curve' || event.stage==='refine') part='design'
        if(event.stage==='original') part='original'
        if(event.stage==='done' || event.stage==='error') {
          mark('transfer')
          event.timeline=marks
        }
        send(event,...rest)
      }
      function trace(name,fn) {
        return function(...args) {
          const prior=step
          mark(name)
          try { return fn.apply(this,args) } finally { mark(prior) }
        }
      }
      mark('setup')
      surface=trace('surface',surface)
      validateMesh=trace('validation',validateMesh)
      buildCheck=trace('build',buildCheck)
      wallCheck=trace('walls',wallCheck)
      for(const name of ['assemble','solve','fields']) {
        const solver=Elasticity.prototype
        solver[name]=trace(name,solver[name])
      }
    })()
    """
    js("""
      const profiled=URL.createObjectURL(new Blob([source,'\\n',%s],{type:'text/javascript'}))
      window.Worker=class extends Worker {
        constructor(url,options) {
          super(url===workerURL ? profiled : url,options)
          this.addEventListener('message',e=>{
            if(e.data.timeline) window.solveTimeline=e.data.timeline
          })
        }
      }
    """ % json.dumps(probes))


def save_trace(js, stats):
    events = js("window.solveTimeline")
    assert events and any(name == 'original assemble' for _,name in events)
    i = 0
    peaks = {}
    for stamp, phase, size in memory.samples:
        if phase != 'solve':
            continue
        while i<len(events) and events[i][0]<=stamp:
            i += 1
        step = events[i-1][1] if i else 'worker start'
        peaks[step] = max(peaks.get(step,0), size)
    stats['stepMiB'] = peaks
    args.trace.write_text(json.dumps(dict(stats=stats,events=events,samples=memory.samples)), encoding='utf8')


def benchmark(cdp, js):
    def wait(expression, seconds=30):
        end = time.monotonic() + seconds
        while not js(expression):
            if time.monotonic() > end:
                raise TimeoutError(expression + ' ' + js('document.body.innerText.slice(-400)'))
            time.sleep(.1)

    stats = dict(browser=cdp('Browser.getVersion')['product'], size=args.size, part=args.part,
                 side=args.side, auto=args.auto, html=str(args.html))
    html = args.html.resolve(strict=True)
    if args.size in (88, 96):
        page = html.read_text(encoding='utf8')
        assert page.count('return 84**3') == 1
        if args.size == 88:
            option = '<option value="84">84 cells</option>'
            assert page.count(option) == 1
            page = page.replace(option, '<option value="88">88 cells</option>')
        html = Path(folder, 'offline.html')
        html.write_text(page.replace('return 84**3', f'return {args.size}**3'), encoding='utf8')
    cdp('Page.navigate', url=html.as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    if args.part=='bracket':
        doc = cdp('DOM.getDocument')['root']['nodeId']
        node = cdp('DOM.querySelector', nodeId=doc, selector='#file')['nodeId']
        cdp('DOM.setFileInputFiles',nodeId=node,files=[str(ROOT/'examples'/'Bracket.stl')])
        wait("$('preset').value==='custom' && !!model")
    js(f"""
       function setGrid(id,v) {{$(id).value=v; $(id).dispatchEvent(new Event('input',{{bubbles:true}}))}}
       if ($('preset').value!=='custom') {{
         loadPreset('beam')
         setGrid('y',144); setGrid('z',144)
       }}
       setGrid('resolution',{args.size})
       setGrid('largeGrid','workstation'); setGrid('multigrid','on')
       setGrid('iterations',10); setGrid('goal','volume')
       setGrid('fraction',40); setGrid('curve','{'Auto' if args.auto else 'Cubic B-spline'}')
       setGrid('secondary',{.25 if args.side else 0})
    """)
    wait(f"model?.nx==={args.size} && model.multigrid && !$('run').disabled")
    if args.reopen:
        js("(async()=>{restoreStudy(loadStudyData(JSON.parse(await studyFile())))})()")
        assert js("config.resolution") == args.size
    assert js("config.dimensions") == ([144]*3 if args.part=='cube' else [160,60,120])
    assert js("config.largeGrid==='workstation' && (config.curve==='Auto')") == args.auto
    stats['cells'] = js('model.total')
    assert stats['cells']==args.size**3 if args.part=='cube' else 0<stats['cells']<args.size**3
    stats['reopened'] = args.reopen
    if args.trace:
        trace_worker(js)
    stats['preSolveMiB'] = mib(memory.sample('solve'))
    start = time.monotonic()
    js("$('run').click()")
    wait("!worker", 1800)
    stats['solveSeconds'] = round(time.monotonic() - start, 2)
    memory.sample('replay')
    assert js("""result?.multigrid?.solves && result.originalFields && result.history.length===10 &&
                 result.residual<=1.05e-6 && result.movement>0 && fitsVolume(result.volumeFraction,.4) &&
                 result.triangles>0 && result.mesh.indices.length===result.triangles*3"""), js("$('notice').textContent")
    stats.update(js("""(({triangles,volumeFraction,movement,residual,curve})=>
                        ({triangles,volumeFraction,movement,residual,curve}))(result)"""))
    stats['cases'] = js("result.cases.length")
    stats['curves'] = js("[...new Set(result.results.map(row=>row.curve))]")
    assert stats['cases']==(2 if args.side else 1)
    if args.auto:
        assert len(stats['curves'])>=5

    js("if(!player) $('replay').click()")
    for pos in (160, 460, 650, 920):
        js(f"setGrid('scrub',{pos})")
        assert js(f"player && !player.request && +$('scrub').value==={pos} && view.mesh.positions.length>0")
        js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
        memory.sample()
    js("$('skip').click()")
    assert js("view.mesh===result.mesh && !$('export').disabled")

    cdp('Browser.setDownloadBehavior', behavior='allow', downloadPath=folder)
    memory.sample('export')
    js("$('export').click()")
    wait("!$('saveDesign').disabled || /stopped|Could not/.test($('exportStatus').textContent)", 240)
    assert js("!$('saveDesign').disabled"), js("$('exportStatus').textContent")
    js("$('saveDesign').click()")
    end = time.monotonic() + 45
    while not (files := list(Path(folder).glob('*.stl'))):
        if time.monotonic() > end:
            raise TimeoutError('STL download')
        time.sleep(.1)
    path, = files
    stats['stlBytes'] = path.stat().st_size
    assert stats['stlBytes'] == 84 + 50 * stats['triangles']
    digest = hashlib.sha256()
    with path.open('rb') as stl:
        header = stl.read(84)
        assert int.from_bytes(header[80:], 'little') == stats['triangles']
        digest.update(header)
        while chunk := stl.read(1024 * 1024):
            digest.update(chunk)
    stats['stlSHA256'] = digest.hexdigest()
    memory.sample()
    stats['samples'] = memory.count
    stats['peakPrivateMiB'] = {k: mib(v) for k,v in memory.peaks.items()}
    stats['peakPrivateMiB']['overall'] = mib(max(memory.peaks.values()))
    if args.trace:
        save_trace(js, stats)
    print(json.dumps(stats), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--size', type=int, choices=(32, 64, 80, 84, 88, 96), default=64,
                        help='88 and 96 change the design budget in a disposable offline copy only')
    parser.add_argument('--part', choices=('cube','bracket'), default='cube')
    parser.add_argument('--side', action='store_true', help='Also solve a 25 percent lateral load')
    parser.add_argument('--auto', action='store_true', help='Compare all five surface curves')
    parser.add_argument('--reopen', action='store_true', help='Round trip the setup before solving')
    parser.add_argument('--html', type=Path, default=ROOT / 'Forma3D.html')
    parser.add_argument('--trace', type=Path, help='Record worker stages and private memory samples as JSON')
    args = parser.parse_args()
    os.environ.setdefault('TEST_TIMEOUT', '2160')
    memory = Monitor()
    with tempfile.TemporaryDirectory() as folder:
        main(benchmark, monitor=memory.track)
