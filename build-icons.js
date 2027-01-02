import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
// Optional regeneration with @phosphor-icons/core 2.1.1 installed.
const root=process.argv[2] || 'node_modules/@phosphor-icons/core'
const {icons}=await import(pathToFileURL(root+'/dist/index.mjs'))
fs.writeFileSync('src/icons/names.js','// Phosphor Icons MIT. See PHOSPHOR-LICENSE.txt\nexport default '+JSON.stringify(icons.map(i=>i.pascal_name))+'\n')
fs.copyFileSync(root+'/LICENSE','src/icons/PHOSPHOR-LICENSE.txt')
for(const weight of ['regular','bold','light','thin','fill','duotone']){
  const map={}
  for(const {name,pascal_name} of icons){
    const filename=name+(weight==='regular'?'':'-'+weight)+'.svg'
    const svg=fs.readFileSync(root+'/assets/'+weight+'/'+filename,'utf8')
    if(/<script|href=|\bon\w+=/i.test(svg))throw Error(filename)
    map[pascal_name.toLowerCase()]=svg.replace(/^.*?<svg[^>]*>/s,'').replace(/<\/svg>\s*$/,'')
  }
  fs.writeFileSync('src/icons/'+weight+'.js','// Phosphor Icons MIT. See PHOSPHOR-LICENSE.txt\nexport default '+JSON.stringify(map)+'\n')
  console.log(weight,Object.keys(map).length)
}

const {default:regular}=await import('./src/icons/regular.js')
// Keep the most common collection symbols available without loading the picker.
const common='folder folderopen foldernotch foldernotchopen folders bookmark bookmarks bookmarksimple star heart house houseSimple globe globesimple globehemispherewest link linksimple browser browsers book books bookopen bookopentext newspaper newspaperclipping graduationcap student article files file filetext pencil pencilsimple notepencil note notebook pen paintbrush palette image images camera musicnotes headphones video filmstrip gamecontroller monitor desktop laptop terminal terminalwindow code codeblock codesimple gitbranch githublogo database harddrives cpu robot gear gearsix wrench toolbox package archive shoppingcart shoppingbag storeFront briefcase briefcasemetal chartbar chartlineup chartpie bank money calendar clock airplane airplanetilt car map mappin compass lightbulb lightning rocket fire coffee forkknife barbell tree plant cloud cloudarrowup lock lockkey shieldcheck users user usercircle envelope chatcircle checkcircle list checks tag pushpin flag trash download upload magnifyingglass squaresfour stack'.toLowerCase().split(' ')
fs.writeFileSync('src/icons/common.js','// Phosphor Icons MIT. See PHOSPHOR-LICENSE.txt\nexport default '+JSON.stringify(Object.fromEntries(common.filter(k=>regular[k]).map(k=>[k,regular[k]])))+'\n')
