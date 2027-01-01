"""The original budget and wall rule survive both material trials and undo."""
import time
from browser import ROOT, main


def run(cdp,js):
    def wait(expr):
        end=time.monotonic()+35
        while not js(expr):
            if time.monotonic()>end:
                raise AssertionError((expr,js("[$('state').textContent,$('notice').textContent]")))
            time.sleep(.08)

    cdp('Emulation.setEmulatedMedia',features=[dict(name='prefers-reduced-motion',value='reduce')])
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function edit(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
        edit('resolution',24);edit('iterations',10);edit('goal','volume');edit('fraction',40)
        edit('curve','Cubic B-spline');edit('wall',6);edit('wallRule','require')""")
    wait("model?.nx===24 && config.build.requireWalls && !$('run').disabled")
    js("""const setup=()=>JSON.stringify([config.build,config.loads,model.fixed,config.curve])
        const original=setup(), historyLength=recentRuns.length
        $('run').click()""")
    wait("!worker")
    assert js("!result && !$('testMaterial').hidden && fixState?.trials?.join()==='60,70'"),js("$('fixReason').textContent")
    js("$('testMaterial').click()")
    wait("!worker")
    assert js("fixState?.solved?.build.walls.tested && !fixState.solved.build.walls.thin && fixState.values.fraction===70"),js("$('notice').textContent")
    assert js("config.fraction===.4 && !result && $('export').disabled && recentRuns.length===historyLength && setup()===original")
    js("$('autoFix').click()")
    assert js("config.fraction===.7 && !!result && setup()===original && result.build.walls.wall===6 && !result.build.walls.thin")
    js("$('undoFix').click()")
    assert js("!result && config.fraction===.4 && setup()===original && $('export').disabled")
    print('6 mm still required after 40%, 60%, 70% and undo')


if __name__=='__main__': main(run)
