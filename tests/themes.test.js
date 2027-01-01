import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const css=readFileSync('src/style.css','utf8')
function luminance(hex){
  const full=hex.length===3 ? [...hex].map(c=>c+c).join('') : hex
  const channels=full.match(/../g).map(pair=>parseInt(pair,16)/255)
  return channels.reduce((sum,x,i)=>sum+[.2126,.7152,.0722][i]*
    (x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4),0)
}
for (const [i,mode] of ['light','dark'].entries()) test(mode+' theme text and focus contrast',()=>{
  const block=css.split(':root{')[i+1].split('}')[0]
  const colors=Object.fromEntries([...block.matchAll(/--([a-z-]+):#([a-f0-9]+)/g)].map(m=>[m[1],luminance(m[2])]))
  function check(a,b,min=4.5){
    const ratio=(Math.max(colors[a],colors[b])+.05)/(Math.min(colors[a],colors[b])+.05)
    assert.ok(ratio>=min,a+' on '+b+' contrast '+ratio)
  }
  for(const bg of ['bg','surface','hover','tint']){
    check('fg',bg);check('muted',bg);check('ring',bg,3)
  }
  check('on','accent');check('selected','tint');check('danger','error-bg');check('line','surface',3)
})

test('dark board text and controls on actual surfaces',()=>{
  const styles=css.split(':root{')[2].split('}')[0]
  const colors=Object.fromEntries([...styles.matchAll(/--([a-z-]+):#([a-f0-9]+)/g)].map(m=>[m[1],luminance(m[2])]))
  for(const bg of ['bg','tile','surface','hover','tint']){
    for(const fg of ['fg','muted','accent']){
      assert.ok((colors[fg]+.05)/(colors[bg]+.05)>=4.5,fg+' on '+bg)
    }
  }
})

