'use strict'

function pack3MF(parts) {
  const encoder = new TextEncoder()
  const chunks = [], directory = []
  const table = Uint32Array.from({length:256},(_,v) => {
    for(let k=0;k<8;k++) v = (v>>>1) ^ ((v&1) ? 0xedb88320 : 0)
    return v
  })
  let offset=0, size=0
  for(const [path,xml] of Object.entries(parts)) {
    const name=encoder.encode(path), data=encoder.encode(xml)
    let crc=-1
    for(const byte of data) crc=(crc>>>8) ^ table[(crc^byte)&255]
    const local=new DataView(new ArrayBuffer(30))
    local.setUint32(0,0x04034b50,true)
    local.setUint16(4,20,true)
    local.setUint16(12,33,true)
    local.setUint32(14,~crc,true)
    local.setUint32(18,data.length,true)
    local.setUint32(22,data.length,true)
    local.setUint16(26,name.length,true)
    const central=new DataView(new ArrayBuffer(46))
    central.setUint32(0,0x02014b50,true)
    central.setUint16(4,20,true)
    new Uint8Array(central.buffer,6,26).set(new Uint8Array(local.buffer,4))
    central.setUint32(42,offset,true)
    chunks.push(local,name,data)
    directory.push(central,name)
    offset+=30+name.length+data.length
    size+=46+name.length
  }
  const end=new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true)
  end.setUint16(8,directory.length/2,true)
  end.setUint16(10,directory.length/2,true)
  end.setUint32(12,size,true)
  end.setUint32(16,offset,true)
  return new Blob([...chunks,...directory,end],{type:'model/3mf'})
}

function write3MF({positions:p,indices:f}) {
  const type='application/vnd.ms-package.3dmanufacturing-3dmodel+xml'
  const rel='http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
  const head='<?xml version="1.0" encoding="UTF-8"?>'
  const xml=[head,'<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    '<resources><object id="1" type="model" name="Forma 3D"><mesh><vertices>']
  for(let i=0;i<p.length;i+=3)
    xml.push('<vertex x="'+p[i]+'" y="'+p[i+1]+'" z="'+p[i+2]+'"/>')
  xml.push('</vertices><triangles>')
  for(let i=0;i<f.length;i+=3)
    xml.push('<triangle v1="'+f[i]+'" v2="'+f[i+1]+'" v3="'+f[i+2]+'"/>')
  xml.push('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>')
  return pack3MF({
    '[Content_Types].xml':head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="model" ContentType="'+type+'"/></Types>',
    '_rels/.rels':head+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
      '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="'+rel+'"/></Relationships>',
    '3D/3dmodel.model':xml.join('')
  })
}
