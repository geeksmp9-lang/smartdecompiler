import {inferRole} from './roles.js'
import {decompile} from './runtime.js'
import {BlobReader, ZipReader} from '@zip.js/zip.js'

function header(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let offset=0
  function short(){offset+=2;return view.getUint16(offset-2)}
  if(view.getUint32(0)!==0xcafebabe)throw Error('Invalid class file')
  offset=8
  const count=short(), pool=[],decoder=new TextDecoder()
  for(let i=1;i<count;i++){
    const tag=bytes[offset++]
    if(tag===1){
      const size=short()
      pool[i]=decoder.decode(bytes.subarray(offset,offset+size))
      offset+=size
    }else if(tag===7)pool[i]=short()
    else if(tag===5||tag===6){offset+=8;i++}
    else if([3,4,9,10,11,12,17,18].includes(tag))offset+=4
    else if([8,16,19,20].includes(tag))offset+=2
    else if(tag===15)offset+=3
    else throw Error('Unrecognized class format')
  }
  short()
  return {name:pool[pool[short()]],protectedNames:new Set(pool)}
}

function suggest(text,at,length){
  const after=text.slice(at+length,at+length+220)
  const method=after.match(/^\s*=\s*(?:[\w$]+\.)*(?:get|read|create|find|fetch|load|resolve)([A-Z]\w*)\s*\(/)
  if(method)return [method[1],'Getter or factory call']
  const simple=after.match(/^\s*=\s*(?:[\w$]+\.)+(length|size|count|isEmpty)\(\)/)
  if(simple)return [simple[1],'From '+simple[1]+'()']
  const type=text.slice(Math.max(0,at-180),at).match(/\b([A-Z]\w+)(?:<[^;{}]*>)?(\[\])?\s+$/)
  if(type&&!/^(Object|Integer|String|Double|Boolean|Float|Long)$/.test(type[1]))
    return [type[1]+(type[2]?'Array':''),'Declared type '+type[1]]
}

export async function inspect(classes,name){
  const group=classes.names.filter(n=>n===name||n.startsWith(name+'$'))
  const loaded = new Map()
  let remaining = 128 * 1024 * 1024
  async function read(key) {
    const entry = classes.entries.get(key)
    if (!entry) return null
    if (!loaded.has(key)) {
      if (entry.size > remaining) throw Error('This class and its dependencies exceed 128 MiB. Choose another class.')
      remaining -= entry.size
      loaded.set(key, entry.read())
    }
    return loaded.get(key)
  }
  const protectedNames=new Set()
  for(const key of group)for(const word of header(await read(key)).protectedNames)
    if(typeof word==='string'&&/^(var|arg|param|x)\d/.test(word))protectedNames.add(word)
  const units=[]
  let unit
  function visit(start,len,decl,owner,method,desc,index,word){
    if(!/^(var|arg|param|x)\d+(_\d+)*$/.test(word)||protectedNames.has(word))return
    const key=JSON.stringify([owner,method,desc,index,word])
    if(!unit.groups.has(key))unit.groups.set(key,[])
    unit.groups.get(key).push({start,len,decl,word})
  }
  const result=await decompile(group,{
    source:read,
    logger:{writeMessage(){}},
    tokenCollector:{
      start(text){unit={text,groups:new Map()};units.push(unit)},
      visitClass(){},visitMethod(){},visitField(){},visitParameter:visit,visitLocal:visit,end(){}
    }
  })
  const raw=result[name]??Object.values(result)[0]
  if(!raw)throw Error('No Java source produced for this class')
  const edits=[],hints=[]
  const occupied=new Set(raw.match(/[\w$]+/g))
  for(const refs of units.find(u=>u.text===raw)?.groups.values()??[]){
    const declarations=refs.filter(r=>r.decl)
    if(declarations.length!==1||refs.some(r=>raw.slice(r.start,r.start+r.len)!==r.word))continue
    const {start,len,word}=declarations[0]
    const guess=inferRole(raw,refs) ?? suggest(raw,start,len)
    if(!guess)continue
    const base=guess[0].replace(/^([A-Z]+)(?=[A-Z][a-z]|$)|^[A-Z]/,s=>s.toLowerCase())
    if(/^(class|default|public|void|return|enum|static|new|int|long|float|double|boolean|short|char|byte|this|super|null|true|false|switch|case|throw|throws|try|catch|final|for|while|do|if|else|break|continue|import|package|private|protected|interface|extends|implements|abstract|assert|instanceof|synchronized|native|strictfp|volatile|transient|finally|const|goto)$/.test(base))continue
    let fresh=base
    for(let i=2;occupied.has(fresh);i++)fresh=base+i
    occupied.add(fresh)
    hints.push({word,fresh,reason:guess[1]})
    for(const ref of refs)edits.push({...ref,fresh})
  }
  let smart=raw
  for(const e of edits.sort((a,b)=>b.start-a.start))
    smart=smart.slice(0,e.start)+e.fresh+smart.slice(e.start+e.len)
  return {raw,smart,hints}
}

const classLimit = 16 * 1024 * 1024

async function extract(entry) {
  if (entry.uncompressedSize > classLimit) throw Error('Selected class exceeds 16 MiB')
  const bytes = new Uint8Array(entry.uncompressedSize)
  let offset = 0
  const output = new WritableStream({
    write(chunk) {
      if (offset + chunk.length > bytes.length) throw Error('Invalid class size')
      bytes.set(chunk, offset)
      offset += chunk.length
    }
  })
  await entry.getData(output, {checkSignature:true, useWebWorkers:false})
  if (offset !== bytes.length) throw Error('Incomplete class file')
  return bytes
}

export async function openFile(file, resources = null) {
  const entries = new Map()
  const prefix = new Uint8Array(await file.slice(0,4).arrayBuffer())
  if (prefix[0] === 0xca) {
    if (file.size > classLimit) throw Error('Selected class exceeds 16 MiB')
    const bytes = new Uint8Array(await file.arrayBuffer())
    entries.set(header(bytes).name, {size:file.size, read:async () => bytes})
  } else {
    const reader = new ZipReader(new BlobReader(file), {useWebWorkers:false})
    for await (const entry of reader.getEntriesGenerator()) {
      const path = entry.filename
      if (entry.directory) continue
      if (!path.endsWith('.class')) {
        resources?.push(entry)
        continue
      }
      if (path.startsWith('META-INF/versions/')) continue
      entries.set(path.slice(0,-6), {
        size:entry.uncompressedSize,
        read:() => extract(entry)
      })
    }
  }
  return {entries, names:Array.from(entries.keys())}
}
