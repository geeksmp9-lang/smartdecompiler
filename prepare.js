import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

mkdirSync('public/runtime', {recursive:true})
for (const file of ['vf.runtime.js','vf.wasm-runtime.js','vf.wasm']) {
  copyFileSync('node_modules/@run-slicer/vf/'+file, 'public/runtime/'+file)
}
const licenses = ['@run-slicer/vf/LICENSE','@run-slicer/vf/LICENSE-VF','@zip.js/zip.js/LICENSE','react/LICENSE','react-dom/LICENSE','scheduler/LICENSE']
writeFileSync('public/licenses.txt', licenses.map(path =>
  path+'\n'+readFileSync('node_modules/'+path,'utf8')).join('\n\n'))
