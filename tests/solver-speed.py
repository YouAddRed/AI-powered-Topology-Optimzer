"""Compare complete worker solves from two offline Forma builds, alternating versions."""
import argparse, json, os, statistics, time
from pathlib import Path
from browser import main, ROOT

parser = argparse.ArgumentParser()
parser.add_argument('baseline', type=Path)
parser.add_argument('--candidate', type=Path, default=ROOT / 'Forma3D.html')
parser.add_argument('--grid', type=int, default=64)
parser.add_argument('--iterations', type=int, default=10)
parser.add_argument('--runs', type=int, default=5)
parser.add_argument('--auto', action='store_true')
parser.add_argument('--coarse-start', action='store_true', help='Compare full search with a coarse start on the candidate')
parser.add_argument('--large-grid', action='store_true')
parser.add_argument('--part', choices=['beam','bridge','bore','cube'], default='beam')
args = parser.parse_args()
os.environ.setdefault('TEST_TIMEOUT', str(600 * args.runs))

solve = """async ({part,resolution,iterations,curve,stl,coarseStart,largeGrid}) => {
  const c={...(presets[part] || presets.beam), resolution, iterations, curve, coarseStart, largeGrid,
    goal:'volume',fraction:.4,build:buildDefaults}
  if(part==='cube') c.dimensions=[100,100,100]
  const input=stl ? readSTL(Uint8Array.from(atob(stl),s=>s.charCodeAt(0)).buffer) : null
  const m=problem(c,input)
  c.radius=smoothingRadius(m)
  const start=performance.now()
  const result=await new Promise((resolve,reject)=>{
    const job=new Worker(workerURL)
    job.onerror=e=>{job.terminate();reject(Error(e.message))}
    job.onmessage=({data})=>{
      if(data.stage==='done' || data.stage==='error'){
        job.terminate()
        if(data.stage==='error') reject(Error(data.message))
        else resolve(data.solved)
      }
    }
    job.postMessage({model:m,config:c})
  })
  const ms=performance.now()-start
  if(!result.originalFields || result.history.length!==iterations || !(result.residual<=1.05e-6)
    || !(result.movement>0) || !result.mesh.indices.length) throw Error('Incomplete solve')
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    b=>b.toString(16).padStart(2,'0')).join('')
  const arrays=[]
  const metadata=JSON.stringify(result,(_,v)=>{
    if(!ArrayBuffer.isView(v)) return v
    arrays.push(hash(v))
    return [v.constructor.name,v.length,arrays.length]
  })
  const output=await hash(new TextEncoder().encode(metadata+(await Promise.all(arrays)).join('')))
  return {ms,output,stl:await hash(writeSTL(result.mesh)),cells:m.total,
    triangles:result.mesh.indices.length/3,curve:result.curve,attempts:result.results.length,
    movement:result.movement,residual:result.residual,volumeFraction:result.volumeFraction,coarse:result.coarse?.steps}
}"""

def compare(cdp, js):
    request = dict(part=args.part, resolution=args.grid, iterations=args.iterations,
                   curve='Auto' if args.auto else 'Cubic B-spline')
    print(cdp('Browser.getVersion')['product'], request, flush=True)
    if args.part == 'bore':
        import base64
        request['stl'] = base64.b64encode((ROOT / 'examples/Bore.stl').read_bytes()).decode()
    times = [[], []]
    reference = {}
    for _ in range(args.runs):
        for i, path in enumerate([args.baseline, args.candidate]):
            url = path.resolve(strict=True).as_uri()
            cdp('Page.navigate', url=url)
            deadline = time.monotonic()+20
            while not js("location.href==="+json.dumps(url)+" && document.getElementById('state')?.textContent==='Solved example'"):
                if time.monotonic()>deadline:
                    raise RuntimeError(f'Failed to open {path}')
                time.sleep(.05)
            request.update(coarseStart=bool(i and args.coarse_start), largeGrid=args.large_grid)
            result = js(f'({solve})({json.dumps(request)})')
            elapsed = result.pop('ms')
            key = request['coarseStart']
            if key and result.get('coarse') != args.iterations//2:
                raise AssertionError('Expected a coarse start')
            if key not in reference:
                reference[key] = result
                print(json.dumps(reference), flush=True)
            if result != reference[key]:
                raise AssertionError(f'Changed result for {path}: {result}')
            times[i].append(elapsed)
            print('candidate' if i else 'baseline', round(elapsed), 'ms', flush=True)
    for samples in times:
        print('median, min, max (ms)', [round(f(samples)) for f in (statistics.median,min,max)])
    print('Elapsed time reduction %.1f%%' % (100*(1-statistics.median(times[1])/statistics.median(times[0]))))

if __name__ == '__main__':
    main(compare)
