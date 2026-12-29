(() => {
  // Each layer runs along X then Y. # is material, . is open and o is enclosed.
  function check(name,...layers) {
    const nx=layers[0][0].length,ny=layers[0].length,nz=layers.length
    const cells=layers.flat().join('')
    const active=Uint8Array.from(cells,c=>c==='#')
    const mask=enclosedVoids({nx,ny,nz,active})
    if(!(mask instanceof Uint8Array) || mask.length!==active.length) throw Error(name+' mask size or type')
    for(let i=0;i<cells.length;i++) {
      if(active[i]!==Number(cells[i]==='#')) throw Error(name+' changed the input')
      if(mask[i]!==Number(cells[i]==='o')) throw Error(name+' incorrect mask at cell '+i)
    }
  }
  const solid=['#####','#####','#####','#####']
  const ring=['#####','#oo##','#oo##','#####']
  check('Z bore',ring,ring,ring)
  check('X bore',solid,['#####','ooooo','#####','#####'],solid)
  check('Y bore',solid,['##o##','##o##','##o##','##o##'],solid)
  check('L bracket gap',['#....','#....','#....','#####'])
  check('Open slot',['#####','#...#','###.#','###..','#####'])
  check('Partially open pocket',['#####','#....','#..##','#####'],ring,solid)
  check('Diagonal opening',['.#.','#o#','.#.'])
  return 'Bores on all axes, bracket gap, slot, pocket and diagonal passed'
})()
