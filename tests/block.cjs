'use strict'

const assert=require('node:assert/strict'),fs=require('node:fs')
const load=new Function('blockWasm','WebAssembly',fs.readFileSync('src/solid.js','utf8')+'\nreturn Elasticity')
const binary=fs.readFileSync('src/block.wasm').toString('base64')
const Plain=load(null,WebAssembly)
let products=0,compiles=0
const memories=[]
const Fast=load(binary,{
  Module:class extends WebAssembly.Module {
    constructor(bytes) { super(bytes); compiles++ }
  },
  Instance:function(module) {
    const {exports}=new WebAssembly.Instance(module)
    memories.push(exports.memory)
    this.exports={...exports,multiply(...args){ products++; exports.multiply(...args) }}
  }
})

const nx=10,ny=4,nz=3,active=new Uint8Array(nx*ny*nz).fill(1)
const grid={nx,ny,nz,active,E:1250,nu:.32,pitch:2}
const force=new Float64Array(3*(nx+1)*(ny+1)*(nz+1)),fixed=[],normal=[]
force[force.length-1]=-75
for(let n=0;n<force.length/3;n++) {
  if(n%(nx+1)===0) fixed.push(n)
  if(Math.floor(n/(nx+1))%(ny+1)===0) normal.push(3*n+1)
}
function solve(fe,u) {
  const progress=[]
  const result=fe.solve(force,u,1e-9,1400,step=>progress.push(step))
  return {...result,progress,bytes:Buffer.from(u.buffer)}
}

const js=new Plain(grid,fixed,normal),fast=new Fast(grid,fixed,normal)
const other=new Fast(grid,fixed)
const u=new Float64Array(force.length),v=u.slice()
const full=Float64Array.from(active)
other.assemble(full)
let expectedProducts=0
for(const hole of [-1,47,36,-1,-1]) {
  const stiffness=full.slice()
  if(hole>=0) stiffness[hole]=0
  js.assemble(stiffness)
  fast.assemble(stiffness)
  const expected=solve(js,u)
  if(!expectedProducts) assert.ok(expected.progress.length)
  assert.deepEqual(solve(fast,v),expected)
  expectedProducts+=expected.steps
  assert.equal(products,expectedProducts)
}
assert.equal(compiles,1)
assert.equal(memories.length,2)
assert.equal(fast.values.buffer,memories[0].buffer)
assert.equal(other.values.buffer,memories[1].buffer)
assert.notEqual(fast.values.buffer,other.values.buffer)

const plain=new Plain(grid,fixed)
plain.assemble(full)
const expected=solve(plain,new Float64Array(force.length))
assert.deepEqual(solve(other,new Float64Array(force.length)),expected)
assert.equal(products,expectedProducts+expected.steps)
for(const Fallback of [load(binary,undefined),load('AAAA',WebAssembly)]) {
  const fe=new Fallback(grid,fixed)
  fe.assemble(full)
  assert.deepEqual(solve(fe,new Float64Array(force.length)),expected)
}
console.log('Wasm and JavaScript matched for constrained, full, packed, warm and fallback solves')
