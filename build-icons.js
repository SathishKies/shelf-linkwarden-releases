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
