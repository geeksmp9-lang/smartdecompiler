import React, {useRef, useState, useMemo} from 'react'
import {createRoot} from 'react-dom/client'
import {samples} from './samples'
import './style.css'

const base = new URL('./runtime/', document.baseURI).href
const keyword = /^(public|private|protected|static|void|final|class|return|import|new|int|long|byte|double|float|boolean|if|else|for|while|this|package|extends|implements|interface|try|catch|throw|null|true|false|switch|case|enum|record)$/
function highlight(source, hints) {
  if (source.length > 220000) return source
  const reasons = new Map(hints.map(h => [h.fresh,h.word+' → '+h.fresh+' · '+h.reason]))
  return source.split(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[\w$]+)/g).map((part,i) => {
    if (reasons.has(part)) return <u key={i} title={reasons.get(part)}>{part}</u>
    if (keyword.test(part)) return <b key={i}>{part}</b>
    if (/^["']/.test(part)) return <i key={i}>{part}</i>
    if (part.startsWith('/'+'/') || part.startsWith('/*')) return <em key={i}>{part}</em>
    return part
  })
}

function App(){
  const fileInput=useRef(), worker=useRef(), request=useRef(0)
  const [archive,setArchive]=useState('')
  const [names,setNames]=useState([])
  const [current,setCurrent]=useState('')
  const [query,setQuery]=useState('')
  const [result,setResult]=useState(null)
  const [smart,setSmart]=useState(true)
  const [message,setMessage]=useState('')
  const [runtime,setRuntime]=useState('')
  const [limit,setLimit]=useState(150)
  const [drag,setDrag]=useState(false)
  const [copy,setCopy]=useState('Copy')
  const archiveFile=useRef(), exporter=useRef()
  const [includeResources,setIncludeResources]=useState(true)
  const [progress,setProgress]=useState(null)
  const [notice,setNotice]=useState('')
  function cancelExport(){
    exporter.current?.terminate()
    exporter.current=null
    setProgress(null)
  }
  function exportZip(){
    if(exporter.current || !names.length)return
    const task=new Worker(new URL('./export.js',import.meta.url),{type:'module'})
    exporter.current=task
    setNotice('')
    setProgress({label:'Indexing...'})
    task.onerror=()=>{
      if(exporter.current!==task)return
      cancelExport()
      setNotice('ZIP worker stopped. Try exporting again.')
    }
    task.onmessage=({data})=>{
      if(exporter.current!==task)return
      if(data.done!==undefined){
        const threads=data.threads>1?' - '+data.threads+' threads':''
        setProgress({label:data.done+'/'+data.total+threads, path:data.path})
        return
      }
      cancelExport()
      if(data.error)return setNotice('Export failed - '+data.error)
      download(data.blob,archive.replace(/\.[^.]+$/,'')+(includeResources?'-decompiled.zip':'-sources.zip'))
      const summary=data.sources+' Java files, '+data.resources+' resources'
      setNotice(data.skipped ? summary+' - '+data.skipped+' skipped, see '+data.report : summary)
    }
    task.postMessage({file:archiveFile.current,base,names,smart,includeResources})
  }
  const source=result ? smart ? result.smart : result.raw : ''
  const code=useMemo(()=>highlight(source,smart && result ? result.hints : []),[result,smart])
  const matches=useMemo(()=>{
    const term=query.toLowerCase().replaceAll('.','/')
    return names.filter(n=>n.toLowerCase().includes(term))
  },[names,query])
  const filename=current.split('/').pop()+'.java'
  function select(name){
    setCurrent(name)
    setResult(null)
    setCopy('Copy')
    setMessage('Decompiling '+name+'…')
    worker.current.postMessage({name,base,id:++request.current})
  }
  function open(file){
    if (!file) return
    cancelExport()
    setNotice('')
    archiveFile.current=file
    worker.current?.terminate()
    worker.current=null
    request.current++
    setArchive(file.name)
    setResult(null)
    setQuery('')
    setLimit(150)
    setCurrent('')
    setNames([])
    setRuntime('')
    setCopy('Copy')
    if (file.name==='Tidebreaker.java' && file.original) {
      const raw=file.original
      setCurrent('Tidebreaker')
      setResult({raw,smart:raw,hints:[]})
      setRuntime('Original source')
      return
    }
    setMessage('Indexing classes…')
    const task=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
    worker.current=task
    task.onerror=()=>{if(worker.current===task)setMessage('Worker stopped. Reopen the file to retry.')}
    task.onmessage=({data})=>{
      if(worker.current!==task || (data.id && data.id!==request.current))return
      if(data.error)return setMessage(data.error)
      if(data.list){setNames(data.list);select(data.list[0]);return}
      setRuntime('Vineflower · '+data.runtime)
      setResult(data.result)
    }
    task.postMessage({file})
  }
  function example(name){
    if(!name)return
    const bytes=Uint8Array.from(atob(samples[name]),c=>c.charCodeAt(0))
    open(name.endsWith('.java') ? {name,original:new TextDecoder().decode(bytes)} : new File([bytes],name))
  }
  function save(){
    download(new Blob([source],{type:'text/plain'}),filename)
  }
  function download(blob,name){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download=name
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }
  return <main className={drag?'drag':''} onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDrag(false)}} onDrop={e=>{e.preventDefault();setDrag(false);open(e.dataTransfer.files[0])}}>
    <header><strong><span>{'{ }'}</span> Smart Decompiler</strong>
      {names.length>0 && !archive.toLowerCase().endsWith('.class') &&
        <label><input type="checkbox" checked={includeResources} disabled={progress!==null}
          onChange={e=>setIncludeResources(e.target.checked)}/> Include resources</label>}
      {names.length>0 && (progress===null ?
        <button onClick={exportZip} title="Export the entire archive with the selected settings">Export ZIP</button> :
        <button onClick={cancelExport}>Cancel - {progress.label}</button>)}
      <select aria-label="Tidebreaker samples" value="" onChange={e=>example(e.target.value)}>
        <option value="">Examples</option>
        <option value="Tidebreaker-Original.jar">Easy · Original</option>
        <option value="Tidebreaker-Stripped.jar">Medium · Stripped</option>
        <option value="Tidebreaker-Obfuscated.jar">Hard · Obfuscated</option>
        <option value="Tidebreaker.java">Reveal source</option>
      </select>
      <input hidden type="file" ref={fileInput} accept=".class,.jar,.zip" onChange={e=>{open(e.target.files[0]);e.target.value=''}}/>
      <button className="primary" onClick={()=>fileInput.current.click()}>Open file</button>
    </header>
    {archive ? <section>
      <aside><h3 title={archive}>{archive}</h3>
        <input placeholder="Search classes" aria-label="Search classes" value={query} onChange={e=>{setQuery(e.target.value);setLimit(150)}}/>
        <small>{matches.length} classes</small>
        <nav key={query+archive}>{matches.slice(0,limit).map(name=>
          <button key={name} title={name} className={current===name?'active':''} onClick={()=>select(name)}>
            {name.split('/').pop()}<small>{name.split('/').slice(0,-1).join('.')||'Default package'}</small>
          </button>)}
          {limit<matches.length && <button onClick={()=>setLimit(limit+150)}>Show more</button>}
        </nav>
      </aside>
      <article><div className="bar"><strong>{current?filename:'Source'}</strong>
        <button aria-pressed={smart} onClick={()=>{setSmart(!smart);setCopy('Copy')}}>Smart Names</button>
        <button disabled={!result} onClick={async()=>{try{await navigator.clipboard.writeText(source);setCopy('Copied')}catch{setCopy('Copy failed')}}}>{copy}</button>
        <button disabled={!result} onClick={save}>Save .java</button></div>
        {result && smart && result.hints.length>0 && <details key={current}><summary>{result.hints.length} inferred names</summary>
          {result.hints.map(h=><div key={h.fresh}>{h.word} → <u>{h.fresh}</u> · {h.reason}</div>)}</details>}
        <pre key={current+archive}>{result?code:message}</pre>
      </article>
    </section> : <div className="home">
      <button className="drop" onClick={()=>fileInput.current.click()}>
        <svg width="86" height="76" viewBox="0 0 86 76" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M9 58V14h24l7 8h33v36Z" fill="#183e38"/><path d="M25 50V6h28l11 11v33Z" fill="#10191d"/><path d="M53 6v11h11M34 22h12M34 28h21"/><path d="M9 64l7-28h64l-8 28Z" fill="#214b43"/><path d="m35 49-5 4 5 4m17-8 5 4-5 4m-6-11-5 14"/></svg>
        <h1>Drop a JAR or class file</h1><span>Browse files on this device</span>
      </button>
      <button onClick={()=>example('Tidebreaker-Obfuscated.jar')}>Try an obfuscated sample</button>
    </div>}
    <footer><span role="status">{progress!==null ? 'Exporting '+progress.label+(progress.path?' - Copying '+progress.path:'') : notice || runtime||'Local processing'}</span><a href="./licenses.txt" target="_blank">Licenses</a></footer>
  </main>
}
createRoot(document.getElementById('root')).render(<App/>)

