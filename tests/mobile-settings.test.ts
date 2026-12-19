import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { RideScreen } from '../src/mobile/screen'
import { changeTouch, touchKey, touchOptions } from '../src/mobile/preferences'
import { firstRide, lessonLink } from '../src/school/first'
import { tricks } from '../src/catalog'

function stub(context: TestContext, name: string, value: unknown) {
  const old = Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{configurable:true,value})
  context.after(()=>{
    if (old) Object.defineProperty(globalThis,name,old)
    else Reflect.deleteProperty(globalThis,name)
  })
}

test('only the intended preferences persist, with restricted storage supported', t => {
  let value = JSON.stringify({size:'extra', left:1, battery:true, awake:'false', other:23})
  stub(t,'localStorage',{
    getItem(key:string) { assert.equal(key,touchKey); return value },
    setItem(key:string, data:string) { assert.equal(key,touchKey); value = data },
  })
  const options = touchOptions()
  assert.deepEqual(options,{size:'Regular', left:false, battery:true, slides:true, vibration:true, awake:true})
  changeTouch(options,'left','left')
  changeTouch(options,'size','Large')
  changeTouch(options,'size','1px')
  changeTouch(options,'vibration')
  changeTouch(options,'awake')
  changeTouch(options,'bogus')
  assert.deepEqual(touchOptions(),{size:'Large', left:true, battery:true, slides:true, vibration:false, awake:false})
  value = '{'
  assert.equal(touchOptions().size,'Regular')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('denied')}})
  changeTouch(options,'battery')
  assert.equal(options.battery,false)
  assert.equal(touchOptions().slides,true)
})

class Sentinel extends EventTarget {
  count = 0
  async release() { this.count++; this.dispatchEvent(new Event('release')) }
}

test('a late screen lock is released if the user paused while the OS was responding',async t=>{
  let respond!: (lock: Sentinel) => void
  let asks = 0
  const lock = new Sentinel()
  stub(t,'document',{hidden:false})
  stub(t,'navigator',{wakeLock:{request: (type: string) => {
    assert.equal(type,'screen')
    asks++
    return new Promise<Sentinel>(resolve=>{respond=resolve})
  }}})
  const screen = new RideScreen()
  const waiting = screen.keep(true)
  await screen.keep(true)
  await screen.keep(false)
  respond(lock)
  await waiting
  assert.equal(asks,1)
  assert.equal(lock.count,1)
})

test('hidden pages, power saving and a rejected wake request do not start retry loops',async t=>{
  const locks: Sentinel[] = []
  let asks = 0
  const doc = {hidden:true}
  stub(t,'document',doc)
  stub(t,'navigator',{wakeLock:{async request(){
    if (++asks === 1) throw new Error('denied')
    const lock = new Sentinel()
    locks.push(lock)
    return lock
  }}})
  const screen = new RideScreen()
  await screen.keep(true)
  assert.equal(asks,0)
  doc.hidden = false
  await screen.keep(true)
  assert.equal(asks,1)
  await screen.keep(true)
  await screen.keep(true)
  assert.equal(asks,2)
  await locks[0].release()
  assert.equal(asks,2)
  await screen.keep(true)
  doc.hidden = true
  await screen.keep(true)
  assert.equal(asks,3)
  assert.deepEqual(locks.map(l=>l.count),[1,1])
})

test('shared lessons resolve from the catalog and never override a room or multiplayer route',()=>{
  assert.deepEqual(firstRide.map(t=>t.lesson.name),['Boost','Megaloop','Loop + roll','KGB'])
  for (const trick of tricks) assert.equal(lessonLink('?trick='+encodeURIComponent(trick.id)),trick)
  for (const url of ['?room=ABCDEF&trick=mega','?trick=kgb&play=ranks','?trick=unknown','?trick=__proto__'])
    assert.equal(lessonLink(url),undefined)
})
