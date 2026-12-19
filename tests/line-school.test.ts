import assert from 'node:assert/strict'
import test from 'node:test'
import { spots, spotKeys, tricks, type Spot } from '../src/catalog'
import { demonstrate, fps, frameOf, isLanding, step, type Clip, type Frame } from '../src/film'
import { Simulation, type RideInput } from '../src/sim'
import { BarSchool } from '../src/school/bar'
import { diagnosis, passTip } from '../src/school/analysis'
import { blindLanding, edgeLabel, flightLabel, hookName, releaseReady } from '../src/school/lines'
import { lineSpans } from '../src/school/review'
import { Rival } from '../src/tour/opponents'

const skill = (id: string) => tricks.find(t=>t.id === id)!
const demo = (id: string, spot: Spot = 'lagoon') => demonstrate(skill(id), spot)
const marks = (clip: Clip) => lineSpans(clip.frames)[0].marks.map(m=>m.name)
const earned = (clip: Clip, id: string) => skill(id).match(clip.landing)

function attempt(move: (t:number) => RideInput, spot: Spot = 'lagoon', arms = true, assist = true): Clip {
  const { wind, gust, size:kiteSize } = spots[spot]
  const sim = new Simulation({spot,wind,gust,kiteSize,assist})
  const frames: Frame[] = []
  for (let i=-96; i<15*fps; i++) {
    const input = {unhook:arms && i === -90,edge:i >= (arms ? -34 : -50) && i < 0,...move(i*step)}
    sim.step(step,input)
    frames.push(frameOf(sim,input))
    const landing = sim.events.find(isLanding)
    if (landing) return {frames,contact:frames.length-1,landing}
  }
  throw Error('Missing touchdown')
}

test('the clinic requires a sent boost, a sustained extension, deliberate hip pull and a settled rehook',()=>{
  for (const spot of spotKeys) {
    const school = new BarSchool()
    const boost = attempt(t=>({sheet:t > -.18 && t < 0 ? 1 : 0}),spot,false)
    const raley = demo('raley',spot)
    const pass = attempt(t=>({sheet:t >= .26 && t < .52 ? 1 : 0,pass:t >= .43 && t < .5}),spot)
    assert.equal(school.evaluate(demo('boost',spot),'touch').done,false)
    assert.equal(school.evaluate(boost,'touch').done,true)
    assert.equal(school.evaluate(demo('kgb',spot),'keys').done,false)
    assert.equal(school.evaluate(raley,'keys').done,true)
    assert.equal(school.evaluate(demo('blind',spot),'pad').done,false)
    assert.equal(school.evaluate(pass,'pad').done,true)
    assert.equal(school.complete,false)
    const state=pass.frames.at(-1)!.state
    assert.equal(school.finish(state),false)
    assert.equal(school.finish({...state,unhooked:false,hookBlend:.2}),false)
    assert.equal(school.finish({...state,unhooked:false,hookBlend:0}),true)
    assert.equal(school.complete,true)
    assert.deepEqual(school.jumps,[boost,raley,pass])
    const stills = school.jumps.map((_,i)=>{
      const {clip,pop,index} = school.highlight(i)
      assert.equal(pop,clip.frames.findIndex(f=>f.events.some(e=>e.type==='jump')))
      return clip.frames[index].state
    })
    assert.ok(Math.abs(stills[0].y-boost.landing.peak) < .01)
    assert.ok(stills[1].raley > .65)
    assert.ok(stills[2].passProgress >= .45 && stills[2].passProgress < .5)
  }
})

test('the boost lesson never prompts an early release with a neutral bar or a parked kite',()=>{
  const school = new BarSchool()
  const boost = attempt(t=>({sheet:t>=-.15 && t<0?1:0}), 'lagoon', false)
  const early = boost.frames[96-9].state
  assert.ok(releaseReady(early) && !releaseReady(early,true))
  assert.equal(edgeLabel(early,false,true),'Pull in')
  assert.match(school.guide(early,'touch',true).text,/Slide Edge down/)
  const ready = boost.frames[95].state
  assert.ok(releaseReady(ready,true))
  assert.match(edgeLabel(ready,false,true),/Release/)
  const parked=attempt(t=>({kite:t < -.85 ? 1 : 0,sheet:t >= -.18 && t<0 ? 1 : 0}), 'lagoon',false,false)
  assert.ok(parked.frames[95].state.kiteAngle>85 && !releaseReady(parked.frames[95].state,true))
  assert.match(school.evaluate(parked,'keys').note,/lower/)
  assert.match(school.guide(parked.frames[95].state,'keys',false).text,/lower/)
  const sent=attempt(t=>({kite:t > -.5 && t < 0 ? 1 : Number(t < -.8 && t > -1.1)*-.45,
    sheet:t >= -.18 && t<0 ? 1 : 0}), 'lagoon',false,false)
  assert.ok(releaseReady(sent.frames[95].state,true))
  assert.equal(school.evaluate(sent,'keys').done,true)
})

test('a high kite or immediate pull cannot earn a raley or a stretched S-bend',()=>{
  const high = attempt(t=>({kite:t > -.65 ? 1 : 0}))
  const low = demo('raley')
  assert.equal(high.landing.name,'Unhooked Pop')
  assert.equal(earned(high,'raley'),false)
  assert.ok(low.landing.points > high.landing.points)
  assert.equal(releaseReady(high.frames[95].state),false)
  assert.equal(edgeLabel(high.frames[95].state,false),'Lower kite')
  assert.match(diagnosis(skill('raley'),high,'keys'),/Lower/)
  const tight = attempt(t=>({sheet:t >= 0 ? 1 : 0}))
  assert.equal(earned(tight,'raley'),false)
  assert.match(diagnosis(skill('raley'),tight,'touch'),/extend/)
  const rolled = attempt(t=>({sheet:t>.31?1:0,roll:t>.46 && t<.58 ? 1 : 0}))
  assert.equal(rolled.landing.name,'Unhooked Front Roll')
  assert.equal(earned(rolled,'sbend'),false)
  const after = attempt(t=>({pass:t>=.27 && t<.36, roll:t>=.94 && t<1.06?1:0}),'cape')
  assert.equal(after.landing.name,'Blind Judge 3 + Front Roll')
  assert.equal(earned(after,'sbend'),false)
})

test('only the grab and the direction held during a powered manoeuvre satisfy the link',()=>{
  const grabs = attempt(t=>({
    grab:t>=0 && t<.44 || t>=.70 && t<1.18,
    steer:t<0?0:t<.44?1:t>=.70 && t<1.18?-1:0, kite:t>=.70 && t<1.18?1:0, sheet:t>.5?1:0,
  }))
  assert.ok(earned(grabs,'indy-raley'))
  assert.equal(earned(grabs,'hoochie'),false)
  assert.match(grabs.landing.name,/Indy Grab.*Method Grab/)
  const mixed = attempt(t=>({loop:t===0,roll:t===0?1:t>=.78 && t<.9?-1:0}))
  assert.equal(mixed.landing.backRolls,1)
  assert.equal(mixed.landing.frontRolls,1)
  assert.equal(earned(mixed,'f16'),false)
  assert.doesNotMatch(mixed.landing.name,/F-16/)
  const second = attempt(t=>({roll:t===0 || (t>.71 && t<.8)?1:0,sheet:t>.64?1:0}),'cape')
  assert.ok(earned(second,'sbend'))
  assert.equal(earned(second,'double-sbend'),false)
  assert.equal(second.landing.name,'S-Bend + Unhooked Front Roll')
})

test('replay markers follow completed handoffs, blind regrips and misses across neighbouring jumps',()=>{
  const boost = demo('mega'), blind = demo('raley-blind'), two = demo('double-pass')
  const missed = attempt(t=>({pass:t===0,kite:t>=.16?1:0}))
  assert.deepEqual(marks(two),['Pop','Slack','Pass 1','Pass 2','Land'])
  assert.deepEqual(marks(blind),['Pop','Slack','Land','Regrip'])
  assert.ok(marks(boost).includes('Catch'))
  assert.ok(marks(missed).includes('Miss') && !marks(missed).includes('Pass'))
  assert.equal(marks(missed).at(-1),'Crash')
  const frames = [boost,blind,two,missed].flatMap(c=>c.frames)
  assert.deepEqual(lineSpans(frames.slice(0,20)),[])
  const quick = lineSpans([...blind.frames.slice(0,blind.contact+5), ...two.frames.slice(75)])
  assert.ok(quick[0].end < quick[1].begin && quick[1].begin <= quick[1].pop)
  assert.match(quick[1].caption,/Double Pass/)
  const spans = lineSpans(frames)
  assert.equal(spans.length,4)
  spans.forEach(({pop,begin,end,arms,marks},i)=>{
    assert.equal(arms,i>0)
    assert.ok(begin<pop && pop<end && (!i || begin>spans[i-1].end))
    for(const mark of marks) {
      const {state:s} = frames[mark.index]
      assert.ok(mark.index>=pop && mark.index<=end)
      if (mark.name==='Regrip') assert.ok(blindLanding(s) && s.phase==='ride')
      if (mark.name.startsWith('Pass')) assert.ok(s.passProgress>=.45 && s.passProgress<.5)
    }
  })
  assert.equal(flightLabel(blind.frames[blind.contact-1].state),'Land blind')
  assert.equal(hookName({...blind.frames[0].state,hookBlocked:true}),'Under load')
  assert.equal(hookName({...blind.frames[0].state,unhooked:true,hookBlend:.4}),'Unhooking')
  assert.equal(hookName({...blind.frames[0].state,unhooked:false,hookBlend:.4}),'Hooking in')
})

test('advanced freestyle rivals coast on the harness, unhook, load and pull in ahead of a pass',()=>{
  const rival = new Rival({mode:'style',spot:'progreso'},4,1,358)
  let hooks=0, palms=0, early=0, caught=0
  while (!rival.run.done) {
    rival.step()
    const {state:s,events}=rival.run.sim
    if (events.some(e=>e.type==='unhook')) {
      if(s.unhooked) palms++
      else hooks++
    }
    if (s.phase==='air' && s.barPull>.28 && !s.passQueued && !s.passProgress && !s.passes) early++
    if (events.some(e=>e.type==='pass')) caught++
  }
  assert.ok(hooks>=3 && palms>=3 && early>0 && caught>0,[hooks,palms,early,caught].join(' / '))
})

test('trim shifts the loaded canopy while unhooked reach stays independent of the depower strap',()=>{
  function sample(spot: Spot, trim: -1|0|1) {
    const {wind,gust,size:kiteSize} = spots[spot]
    const sim=new Simulation({spot,wind,gust,kiteSize,trim,assist:true})
    for (let i=0;i<720;i++) sim.step(step,{unhook:i===0})
    const {tension,armLoad,sheet}=sim.state
    assert.ok(Math.abs(sheet-1)<1e-6)
    for (let i=0;i<34;i++) sim.step(step,{edge:true})
    const {load} = sim.state
    sim.options.trim = 0
    for(let i=0;i<185;i++) {
      sim.step(step,{pass:i===26})
      assert.equal(sim.state.trim,trim)
    }
    sim.step(step,{unhook:true})
    for(let i=0;i<60;i++) sim.step(step,{})
    assert.equal(sim.state.trim,0)
    return {tension,armLoad,load}
  }
  const low=sample('cape',-1), mid=sample('cape',0), high=sample('cape',1)
  assert.ok(low.tension < mid.tension && mid.tension < high.tension)
  assert.ok(low.armLoad < mid.armLoad && mid.armLoad < high.armLoad)
  assert.ok(low.load > high.load)
  const boosts = ([-1,0,1] as const).map(trim=>{
    const sim=new Simulation({...spots.progreso,spot:'progreso',trim,kiteSize:10,assist:true})
    for(let i=-84;i<750;i++){
      sim.step(step,{edge:i>=-50 && i<0,sheet:i>=-9 && i<0 ? 1 : 0})
      const landing=sim.events.find(isLanding)
      if(landing) return landing.peak
    }
    throw Error('No boost')
  })
  assert.ok(boosts[0]<boosts[1] && boosts[1]<boosts[2])
})

test('an interrupted exchange pays out the leash, disables steering and reels back in after impact',()=>{
  for(const spot of spotKeys){
    const sim=new Simulation({...spots[spot],spot,kiteSize:spots[spot].size,assist:true})
    const frames: Frame[]=[]
    let contact=-1, released=0, returning=false
    for(let i=-82;i<4*fps;i++){
      const input = i<0 ? {unhook:i===-82,edge:i>=-34}
        : i>=10 ? {kite:1,loop:!!released,pass:!!released} : {pass:i===0}
      sim.step(step,input)
      const s=sim.state
      frames.push(frameOf(sim,input))
      if(s.barLost){
        released++
        if (s.phase==='air') {
          assert.equal(s.passWindow,0)
          assert.equal(s.loopProgress,0)
          assert.equal(flightLabel(s),'Bar lost')
        }
        if(s.phase==='crash' && s.barLost<1) returning=true
      }
      const landed=sim.events.find(isLanding)
      if(landed) {
        contact = frames.length-1
        assert.equal(landed.reason,'Missed the handle pass')
        assert.equal(landed.passes,0)
        assert.ok(passTip({landing:landed,frames,contact},'keys'))
      }
    }
    assert.ok(contact>0 && released>fps && returning)
    assert.equal(sim.state.phase,'ride')
    assert.equal(sim.state.barLost,0)
    assert.ok(sim.state.barReach<.9 && sim.state.sheet>.99)
  }
})
