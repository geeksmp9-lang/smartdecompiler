import {inferRole} from './roles.js'
import {decompile} from './runtime.js'
import {unzipSync} from 'fflate'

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
  const group=Object.keys(classes).filter(n=>n===name||n.startsWith(name+'$'))
  const protectedNames=new Set()
  for(const key of group)for(const word of header(classes[key]).protectedNames)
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
    source:async key=>classes[key]??null,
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

export function openBytes(bytes){
  const classes=Object.create(null)
  if(bytes[0]===0xca){ if(bytes.length>16*1024*1024)throw Error('Class exceeds 16 MiB'); classes[header(bytes).name]=bytes }
  else{
    let total=0
    const entries=unzipSync(bytes,{filter:e=>{
      if(!e.name.endsWith('.class')||e.name.startsWith('META-INF/versions/'))return false
      total+=e.originalSize
      if(total>128*1024*1024||e.originalSize>16*1024*1024)throw Error('Archive exceeds the 128 MB class limit')
      return true
    }})
    for(const [path,data] of Object.entries(entries))classes[path.slice(0,-6)]=data
  }
  return classes
}

