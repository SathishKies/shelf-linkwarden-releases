import {errorMessage} from './core.js'
import {ask,ext,$,status,call} from './shared.js'
import {baseURL,originPattern,check} from './core.js'

let account:import("./messaging.js").Status, passwordMode=true, busy=false
function mask(){
  for(const [id,button] of [['password','reveal'],['token','show']] as const){
    $(id).type='password'
    $(button).textContent='Show'
  }
}
function resetCode(){
  $('verification').hidden=true
  $('code').disabled=true
  $('code').required=false
  $('code').value=''
  $('submit').textContent=passwordMode?'Sign in':'Connect'
}
function erase(){
  mask()
  $('password').value=$('token').value=''
  resetCode()
}
function retention(){
  $('retention').textContent=$('remember').checked ?
    'Shelf encrypts your '+(passwordMode?'session token. Your password is never saved.':'access token in this browser profile.') :
    'Local data expires when the browser closes.'+(passwordMode?' Sign out first to revoke the server session.':'')
}
function choose(password:boolean){
  passwordMode=password
  erase()
  $('credentials').setAttribute('aria-pressed',String(password))
  $('access').setAttribute('aria-pressed',String(!password))
  $('username').disabled=$('password').disabled=$('passwordFields').hidden=!password
  $('token').disabled=$('tokenFields').hidden=password
  retention()
  status('')
}
if(window.frameElement?.id==='accountFrame')document.body.classList.add('embedded')
function render(edit=false){
  const {base,key,remember,device}=account
  const connected=!!key && !edit
  $('base').value=base||''
  $('username').value=''
  $('remember').checked=key?remember:true
  $('connected').hidden=!connected
  $('form').hidden=connected
  $('cancel').hidden=!key
  $('clear').textContent=device?'Sign out':'Disconnect'
  $('headline').textContent=connected?'Your library':edit?'Change connection':'Connect to Linkwarden'
  $('state').textContent=connected?base+' · '+(device?'Device session':'Access token')+
    (remember?' · Automatic sign-in':' · This session only'):edit?
    'Changing the connection replaces this browser’s offline library. Sync any pending edits first.':
    'Sign in to bring your bookmarks into Shelf.'
  choose(!key||device)
}
for(const [id,button] of [['password','reveal'],['token','show']] as const){
  $(button).onclick=()=>{
    const hidden=$(id).type==='password'
    $(id).type=hidden?'text':'password'
    $(button).textContent=hidden?'Hide':'Show'
  }
}
$('credentials').onclick=()=>{if(!passwordMode)choose(true)}
$('access').onclick=()=>{if(passwordMode)choose(false)}
$('base').oninput=()=>{erase();status('')}
$('username').oninput=resetCode
$('remember').onchange=retention
$('change').onclick=()=>{render(true);$('base').focus()}
$('cancel').onclick=()=>{render();$('change').focus()}
window.addEventListener('pagehide',erase)

async function update(clear:boolean){
  if(busy)return
  busy=true
  mask()
  let focus
  try{
    if(clear && !await ask(account.device?'Sign out of Shelf?':'Disconnect Shelf?',
      'This removes cached bookmarks and unsynced changes from this browser.'+
      (account.device?' Shelf will also request session revocation in Linkwarden.':''),account.device?'Sign out':'Disconnect'))return
    const previous=account.key??null
    $('form').inert=$('connected').inert=true
    let result
    if(clear){
      status('Disconnecting…')
      result=await call('clear',{previous})
    }else{
      const base=baseURL($('base').value)
      check(await ext.permissions.request({origins:[originPattern(base)]}),'Site access declined.')
      status('Checking your library…')
      const auth=passwordMode?{method:'password' as const,username:$('username').value.trim(),
        password:$('password').value,code:$('code').value.trim()}:{token:$('token').value.trim()}
      result=await call('connect',{base,remember:$('remember').checked,previous,...auth})
    }
    erase()
    const device=account.device
    account=await call('status')
    render()
    if(result!==true && result.revocationFailed){
      status((clear?'Signed out locally.':'Connected.')+' Shelf could not confirm that the previous session was revoked. Remove it in Linkwarden settings.',true)
    }else if(clear)status(device?'Signed out. Linkwarden revoked this session.':'Disconnected. Your access token remains valid in Linkwarden.')
    else status('Connected. Open a new tab to see your bookmarks.')
    focus=$('status')
  }catch(error){
    if(error instanceof Error && 'verification' in error && error.verification && passwordMode){
      $('verification').hidden=false
      $('code').disabled=false
      $('code').required=true
      $('code').value=''
      $('submit').textContent='Verify and sign in'
      focus=$('code')
    }else{
      erase()
      focus=$('status')
    }
    status(errorMessage(error),true)
  }finally{
    busy=false
    $('form').inert=$('connected').inert=false
    focus?.focus()
  }
}
$('form').onsubmit=e=>{e.preventDefault();void update(false)}
$('clear').onclick=()=>update(true)
call('status').then(value=>{account=value;render()}).catch(e=>status(errorMessage(e),true))
