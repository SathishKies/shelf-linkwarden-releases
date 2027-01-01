import {ask, ext, $, status, call} from './shared.js'
import {baseURL, originPattern, check} from './core.js'

async function render() {
  const {base,key,remember} = await call('status')
  $('base').value = base || ''
  $('remember').checked = key ? remember : true
  $('clear').hidden = !base
  $('submit').textContent = key ? 'Update connection' : 'Connect'
  $('headline').textContent = key ? 'Your library' : 'Connect your library'
  $('state').textContent = key ? base + (remember ? ' · Automatic sign-in' : ' · This session only') :
    'Connect to your self-hosted Linkwarden instance.'
  $('help').textContent = key ? 'Enter a token to change the server or sign-in preference. Updating or disconnecting deletes offline data, including unsynced changes.' :
    'Create one in Linkwarden → Settings → Access Tokens.'
}

function mask() {
  $('token').type = 'password'
  $('show').textContent = 'Show'
}
$('show').onclick = () => {
  if ($('token').type === 'text') mask()
  else { $('token').type = 'text'; $('show').textContent = 'Hide' }
}
async function update(clear) {
  $('form').inert = true
  mask()
  try {
    if(clear && !await ask('Disconnect Shelf?','This removes the local library, including any unsynced changes. Your Linkwarden library stays intact.','Disconnect'))return
    if (clear) {
      $('token').value = ''
      await call('clear')
      await render()
      status('Disconnected. Revoke the token in Linkwarden if needed.')
      return
    }
    const base = baseURL($('base').value)
    const token = $('token').value.trim()
    $('token').value = ''
    const remember = $('remember').checked
    check(await ext.permissions.request({origins:[originPattern(base)]}), 'Site access declined.')
    status('Checking your library…')
    await call('connect',{base,token,remember})
    await render()
    status(remember ? 'Connected. Shelf will reconnect automatically.' : 'Connected until you close the browser.')
  } catch(e) { status(e.message,true); $('status').focus() }
  finally { $('form').inert = false }
}
$('form').onsubmit = e => { e.preventDefault(); update(false) }
$('clear').onclick = () => update(true)
render().catch(e=>status(e.message,true)).finally(()=>{ $('form').inert=false })
