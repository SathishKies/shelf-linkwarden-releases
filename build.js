import {cpSync, writeFileSync, rmSync, readFileSync, existsSync} from 'node:fs'
const config=existsSync('firefox-release.json') ? JSON.parse(readFileSync('firefox-release.json','utf8')) : {}
for (const target of ['chrome','firefox']) {
  const chrome = target === 'chrome'
  const icons=Object.fromEntries([16,32,48,128].map(n=>[n,'icons/'+n+'.png']))
  const manifest = {
    icons,
    manifest_version:3, name:'Shelf for Linkwarden', version:config.version ?? '1.11.0',
    description:'Save tabs into Linkwarden collections and reopen them from a new tab.',
    permissions:['storage','tabs','alarms',...(chrome ? ['favicon','sidePanel'] : [])],
    optional_host_permissions:['https://*/*','http://localhost/*','http://127.0.0.1/*'],
     ...(chrome ? {side_panel:{default_path:'board.html'}} : {sidebar_action:{default_title:'Shelf',default_panel:'board.html',open_at_install:false}}),
    action:{default_icon:icons,default_title:'Save to Shelf',default_popup:'popup.html'},
    chrome_url_overrides:{newtab:'board.html'},
    options_ui:{page:'options.html',open_in_tab:true},
    incognito:'not_allowed',
    background:chrome ? {service_worker:'background.js',type:'module'} :
      {scripts:['background.js'],type:'module'},
    ...(chrome ? {minimum_chrome_version:'120',...(config.chromium_update_url ? {update_url:config.chromium_update_url} : {})} : {
      browser_specific_settings:{gecko_android:{strict_min_version:"142.0"},gecko:{...(config.update_url ? {update_url:config.update_url} : {}),id:'shelf-linkwarden@local.invalid',strict_min_version:'140.0',
        data_collection_permissions:{required:['browsingActivity','authenticationInfo','bookmarksInfo','searchTerms']}}}
    })
  }
  const dir = 'dist/' + target
  rmSync(dir,{recursive:true,force:true})
  cpSync('src',dir,{recursive:true})
  writeFileSync(dir+'/manifest.json',JSON.stringify(manifest,null,2)+'\n')
}

