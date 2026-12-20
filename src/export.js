import {BlobReader, BlobWriter, TextReader, ZipWriter} from '@zip.js/zip.js'
import {initialize} from './runtime.js'
import {inspect, openFile} from './engine.js'

function validPath(path) {
  return path.split('/').every(part =>
    part && part !== '.' && part !== '..' && !/[\\:\x00-\x1f]/.test(part))
}

async function exportSources({file, base, names, smart, includeResources}) {
  const assets = []
  const classes = await openFile(file, includeResources ? assets : null)
  await initialize(base)
  const zip = new ZipWriter(new BlobWriter('application/zip'), {useWebWorkers:false, level:1})
  const errors = []
  const used = new Set()
  const total = names.length + assets.length
  let done = 0, lastUpdate = 0, resources = 0, sources = 0
  function progress() {
    done++
    if (performance.now() - lastUpdate > 150 || done === total) {
      postMessage({done,total})
      lastUpdate = performance.now()
    }
  }
  function reserve(stem, extension) {
    let path = stem + extension
    for (let i = 2; used.has(path); i++) path = stem + '-' + i + extension
    used.add(path)
    return path
  }

  for (const entry of assets) {
    const path = entry.filename
    let compressed
    try {
      if (!validPath(path) || entry.symlink) throw Error('Unsafe path or link')
      if (used.has(path)) throw Error('Duplicate path')
      // Carry the original compressed bytes and CRC together, including for stored entries.
      compressed = await entry.getData(new BlobWriter(), {passThrough:true, useWebWorkers:false})
    } catch (error) {
      errors.push(path + ' - ' + (error.message || String(error)))
      progress()
      continue
    }
    await zip.add(path, new BlobReader(compressed), {entry, passThrough:true})
    used.add(path)
    resources++
    progress()
  }
  for (const name of names) {
    let source
    try {
      if (!validPath(name)) throw Error('Invalid class path')
      const result = await inspect(classes, name)
      source = smart ? result.smart : result.raw
    } catch (error) {
      errors.push(name + ' - ' + (error.message || String(error)))
    }
    if (source) {
      await zip.add(reserve(name, '.java'), new TextReader(source))
      sources++
    }
    progress()
  }
  if (!sources && !resources) throw Error('No files exported. ' + errors[0])
  const report = errors.length ? reserve('export-errors', '.txt') : null
  if (report) await zip.add(report, new TextReader(errors.join('\n')))
  postMessage({blob:await zip.close(), skipped:errors.length, resources, sources, report})
}

self.onmessage = ({data}) => {
  exportSources(data).catch(error => postMessage({error:error.message || String(error)}))
}

