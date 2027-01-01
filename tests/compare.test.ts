import assert from 'node:assert/strict'
import {test} from 'node:test'
import {compare,examplePair} from '../src/compare'
import {pack,setup} from '../src/pack'
import {Match} from '../src/replay'

test('D4 comparison shows immediate survival and five later points from the relay',()=>{
  const [a,b]=examplePair()
  const snapshots=[a.exportPrivate(),b.exportPrivate()]
  const {common,before,original,branch}=compare(a,b)
  assert.equal(common,15)
  assert.equal(before.round,3)
  assert.equal(original.after.revision,16)
  assert.equal(branch.after.revision,16)
  assert.match(original.action!,/Cover Protocol/)
  assert.match(branch.action!,/declines/)
  assert.deepEqual(before.seats.A,{cp:8,vp:1,hp:3})
  assert.deepEqual(original.after.seats.A,{cp:7,vp:1,hp:2})
  assert.deepEqual(branch.after.seats.A,{cp:8,vp:1,hp:0})
  assert.deepEqual([before.control.D4,original.after.control.D4,branch.after.control.D4],['A','A',null])
  assert.deepEqual(original.relayScores,{A:5,B:0})
  assert.deepEqual(branch.relayScores,{A:0,B:0})
  const {latest:x}=original,{latest:y}=branch
  assert.deepEqual([x.round,x.seats.A.vp,x.seats.B.vp,x.outcome?.winner],[7,8,3,'A'])
  assert.deepEqual([y.round,y.seats.A.vp,y.seats.B.vp,y.outcome?.winner],[8,4,4,null])
  assert.deepEqual(x.control,{A4:'A',D4:'A',G4:'B'})
  assert.deepEqual(y.control,{A4:'A',D4:null,G4:'B'})
  assert.deepEqual([a.exportPrivate(),b.exportPrivate()],snapshots)
  const retry=a.fork(common)
  retry.play(b.exportPrivate().steps[common].command)
  assert.equal(retry.snapshot().hash,b.snapshot(common+1).hash)
  assert.deepEqual([a.exportPrivate(),b.exportPrivate()],snapshots)
})

test('prefix reflects actual play, even if the branch began several orders earlier',()=>{
  const [a,b]=examplePair()
  const early=a.fork(8)
  for(const step of b.exportPrivate().steps.slice(8,16))early.play(step.command)
  const result=compare(a,early)
  assert.equal(early.branch?.revision,8)
  assert.equal(result.common,15)
  assert.equal(result.branch.latest.outcome,undefined)
  assert.equal(result.branch.latest.revision,16)
  assert.deepEqual(result.branch.after,result.branch.latest)
  assert.deepEqual(compare(early,a).original,result.branch)
  assert.doesNotMatch(JSON.stringify(result),/"(?:hand|pile|discard|setup|steps|command|legal)"/)
})

test('identical lines, shorter recordings and first-choice divergence have valid boundaries',()=>{
  const [a]=examplePair()
  const equal=compare(a,a)
  assert.equal(equal.common,a.length)
  assert.equal(equal.original.action,undefined)
  assert.deepEqual(equal.original.after,equal.original.latest)
  const shorter=compare(a,a.fork(15))
  assert.equal(shorter.common,15)
  assert.equal(shorter.branch.action,undefined)
  assert.deepEqual(shorter.branch.latest,shorter.before)
  const child=a.fork(0)
  child.play({seat:'A',revision:0,action:child.view().legal[0].id})
  const initial=compare(a,child)
  assert.equal(initial.common,0)
  assert.equal(initial.last,undefined)
  assert.deepEqual(initial.before.pieces,[])
  assert.equal(initial.original.after.seats.A.hp,3)
  assert.equal(initial.branch.after.seats.A.hp,4)
})

test('different starts or divergent steps cannot claim a shared replay',()=>{
  const [a,b]=examplePair()
  assert.throws(()=>compare(a,new Match(pack,setup(276))),/same opening/)
  assert.throws(()=>compare(a,new Match(pack,setup(275,undefined,'B'))),/same opening/)
  const invalid=b.exportPrivate()
  invalid.steps[14].events[0].text='Other event'
  b.exportPrivate=()=>invalid
  assert.throws(()=>compare(a,b),/diverged/)
})
