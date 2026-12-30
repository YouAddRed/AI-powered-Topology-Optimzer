"""Test independent pressure and torque, directional elasticity and orientation checks."""
import time
from browser import ROOT, main

def run(cdp,js):
    def wait(expr):
        end=time.monotonic()+60
        while not js(expr):
            if time.monotonic()>end:
                raise AssertionError(expr+str(js("[$('notice').textContent,$('state').textContent,$('axisResults')?.textContent]")))
            time.sleep(.08)
    cdp('Page.navigate',url=(ROOT/'Forma3D.html').as_uri())
    wait("document.getElementById('state')?.textContent==='Solved example'")
    js("""function editOption(id,v){$(id).value=v;$(id).dispatchEvent(new Event('input',{bubbles:true}))}
      function reloadStudy(){return studyFile().then(s=>restoreStudy(loadStudyData(JSON.parse(s))))}
      editOption('resolution',16);editOption('iterations',8);editOption('goal','volume');editOption('fraction',50)
      editOption('material','Polymer');editOption('E',3000);editOption('nu',.28)
      editOption('element','incompatible');editOption('elasticModel','layers')
      editOption('materialDirection','+X');editOption('pressureMPa',.3);editOption('torqueNmm',-500)
      editOption('E3',1100);editOption('G13',540);editOption('nu13',.23);editOption('layerTensionMPa',6)
      editOption('gravity','-Z')""")
    wait("$('filamentDensity').required && $('run').disabled")
    js("editOption('filamentDensity',1.2)")
    wait("model?.transverse?.axis===0 && model.forces.length===4 && !$('run').disabled")
    assert js("$('buildAxis').value==='+X' && $('yieldStrength').disabled")
    js("editOption('buildAxis','-Z');editOption('wallMode','lines')")
    wait("model?.transverse?.axis===2 && $('materialDirection').value==='-Z'")
    js("$('saveSetup').click();editOption('elasticModel','solid');$('loadSetup').click()")
    wait("model?.transverse?.axis===2 && $('elasticModel').value==='layers'")
    js("reloadStudy()")
    assert js("model.transverse.E3===1100 && config.pressureMPa===.3 && config.torqueNmm===-500")
    js("$('run').click()")
    wait("!worker")
    assert js("!!result && result.cases.length===4 && result.cases[2].rotationRad<0 && result.cases[3].weightN>0"), js("$('notice').textContent")
    js("$('report').click()")
    assert js("['Pressure 0.3 MPa','Torque 500','rad','peak patch movement'].every(v=>$('contents').textContent.includes(v))")
    js("$('compareAxes').click();$('compareAxes').click()")
    assert js("!result.axisChecks && !$('compareAxes').hidden")
    js("$('compareAxes').click()")
    wait("result.axisChecks?.length===3")
    assert js("""result.axisChecks.every(x=>x.residual<1.05e-6 && x.tensionMPa>0 && x.shearMPa>0) &&
        Math.abs(result.axisChecks[2].movement/result.movement-1)<1e-5 &&
        Math.abs(result.axisChecks[0].movement/result.movement-1)>.01 &&
        studyMeasures().layerChecks.length===1""")
    print(js("result.axisChecks.map(x=>[x.axis,x.movement,x.tensionMPa])"))
    js("$('close').click();editOption('nu13',3)")
    wait("$('run').disabled")
    js("editOption('nu13',.23)")
    wait("!$('run').disabled")
    js("editOption('elasticModel','solid')")
    wait("!model?.transverse && !$('yieldStrength').disabled")
    js("editOption('symmetry','Y')")
    wait("model?.mirror?.axis===1")
    js("reloadStudy()")
    wait("model?.mirror?.axis===1 && $('symmetry').value==='Y'")
    print('Pressure, torque, layer axes, symmetry, study, profile, stop, validation and isotropic reset passed')

if __name__=='__main__':main(run)
