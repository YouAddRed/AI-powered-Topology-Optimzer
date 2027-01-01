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
        self.count = 0
        self.error = None
        self.phase = 'baseline'

    def sample(self, next_phase=None):
        with self.lock:
            if self.error:
                raise self.error
            size = tree_private_bytes(self.pid)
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


def benchmark(cdp, js):
    def wait(expression, seconds=30):
        end = time.monotonic() + seconds
        while not js(expression):
            if time.monotonic() > end:
                raise TimeoutError(expression + ' ' + js('document.body.innerText.slice(-400)'))
            time.sleep(.1)

    stats = dict(browser=cdp('Browser.getVersion')['product'], size=args.size, html=str(args.html))
    cdp('Page.navigate', url=args.html.resolve(strict=True).as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js(f"""
       function setGrid(id,v) {{$(id).value=v; $(id).dispatchEvent(new Event('input',{{bubbles:true}}))}}
       loadPreset('beam')
       setGrid('y',144); setGrid('z',144); setGrid('resolution',{args.size})
       setGrid('largeGrid','workstation'); setGrid('multigrid','on')
       setGrid('iterations',10); setGrid('goal','volume')
       setGrid('fraction',40); setGrid('curve','Cubic B-spline')
    """)
    wait(f"model?.total==={args.size**3} && model.multigrid && !$('run').disabled")
    assert js("config.dimensions.every(v=>v===144) && config.largeGrid==='workstation'")
    stats['preSolveMiB'] = mib(memory.sample('solve'))
    start = time.monotonic()
    js("$('run').click()")
    wait("!worker", 600)
    stats['solveSeconds'] = round(time.monotonic() - start, 2)
    memory.sample('replay')
    assert js("""result?.multigrid?.solves && result.originalFields && result.history.length===10 &&
                 result.residual<=1.05e-6 && result.movement>0 && fitsVolume(result.volumeFraction,.4) &&
                 result.triangles>0 && result.mesh.indices.length===result.triangles*3"""), js("$('notice').textContent")
    stats.update(js("""(({triangles,volumeFraction,movement,residual,curve})=>
                        ({triangles,volumeFraction,movement,residual,curve}))(result)"""))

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
    print(json.dumps(stats), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--size', type=int, choices=(32, 64, 80, 84), default=64)
    parser.add_argument('--html', type=Path, default=ROOT / 'Forma3D.html')
    args = parser.parse_args()
    os.environ.setdefault('TEST_TIMEOUT', '960')
    memory = Monitor()
    with tempfile.TemporaryDirectory() as folder:
        main(benchmark, monitor=memory.track)
