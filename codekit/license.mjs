import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const pkgs=JSON.parse(fs.readFileSync('package-lock.json','utf8')).packages
const text=[]
for(const dir of Object.keys(pkgs)){
 if(!dir||dir.includes('esbuild'))continue
 const id=dir.split('node_modules/').pop()
 const license=fs.readdirSync(dir).find(x=>/^LICENSE(\..*)?$/i.test(x))
 if(!license)throw Error(id)
 text.push(id+' '+pkgs[dir].version+'\n'+fs.readFileSync(dir+'/'+license,'utf8').trim())
}
fs.writeFileSync('../licenses/CodeMirror-LICENSES.txt',text.join('\n\n'+('-'.repeat(65))+'\n\n')+'\n')
console.log('licenses',text.length)
