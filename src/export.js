import {BlobReader, BlobWriter, Uint8ArrayReader, Uint8ArrayWriter, TextReader, ZipWriter} from '@zip.js/zip.js'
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
  function progress(threads = 0) {
    done++
    if (performance.now() - lastUpdate > 150 || done === total) {
      postMessage({done,total,threads})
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
    const slow = setTimeout(() => postMessage({done,total,path}), 750)
    try {
      if (!validPath(path) || entry.symlink || used.has(path)) {
        errors.push(path + ' - Unsafe or duplicate path')
        continue
      }
      // Avoid a Blob stream round trip per asset. Bound temporary buffers for large media.
      const buffered = entry.compressedSize <= 32 * 1024 * 1024
      const output = buffered ? new Uint8ArrayWriter() : new BlobWriter()
      const compressed = await entry.getData(output, {passThrough:true, useWebWorkers:false})
      const input = buffered ? new Uint8ArrayReader(compressed) : new BlobReader(compressed)
      await zip.add(path, input, {entry, passThrough:true})
      used.add(path)
      resources++
    } catch (error) {
      throw Error(path + ' - ' + (error.message || String(error)))
    } finally {
      clearTimeout(slow)
      progress()
    }
  }
  const jobs = names.map(name => ({name, path:reserve(name, '.java')}))
  let cursor = 0
  let writes = Promise.resolve()
  let active = 1
  async function consume(decompile, available = () => true) {
    while (available() && cursor < jobs.length) {
      const {name, path} = jobs[cursor++]
      let source
      try {
        if (!validPath(name)) throw Error('Invalid class path')
        source = await decompile(name)
      } catch (error) {
        errors.push(name + ' - ' + (error.message || String(error)))
      }
      if (source) {
        // Each thread waits for its write, bounding queued output to one class per thread.
        writes = writes.then(() => zip.add(path, new TextReader(source)))
        await writes
        sources++
      }
      progress(active)
    }
  }

  let localQueue = Promise.resolve()
  function retryLocal(name) {
    const task = localQueue.then(() => local(name))
    localQueue = task.catch(() => {})
    return task
  }

  async function local(name) {
    const result = await inspect(classes, name)
    return smart ? result.smart : result.raw
  }

  const helpers = []
  async function assist() {
    let worker
    function ask(message) {
      return new Promise((resolve, reject) => {
        worker.onmessage = event => resolve(event.data)
        worker.onerror = event => {
          event.preventDefault()
          reject(Error('Export thread stopped'))
        }
        worker.onmessageerror = () => reject(Error('Export thread response failed'))
        worker.postMessage(message)
      })
    }
    try {
      worker = new Worker(new URL('./export-thread.js', import.meta.url), {type:'module'})
      helpers.push(worker)
      const response = await ask({file, base})
      if (!response.ready) throw Error(response.error)
    } catch {
      worker?.terminate()
      return
    }
    let alive = true
    active++
    await consume(async name => {
      let response
      try {
        response = await ask({name, smart})
      } catch {
        worker.terminate()
        active--
        alive = false
        return retryLocal(name)
      }
      if (response.error) throw Error(response.error)
      return response.source
    }, () => alive)
  }

  const cores = navigator.hardwareConcurrency || 2
  const memory = navigator.deviceMemory || 4
  const count = Math.min(Math.max(1, Math.floor(cores / 2)), memory <= 2 ? 1 : memory <= 4 ? 2 : 4,
    Math.max(1, Math.floor(names.length / 16)))
  try {
    await Promise.all([consume(retryLocal), ...Array.from({length:count - 1}, assist)])
  } finally {
    for (const helper of helpers) helper.terminate()
  }
  if (!sources && !resources) throw Error('No files exported. ' + errors[0])
  const report = errors.length ? reserve('export-errors', '.txt') : null
  if (report) await zip.add(report, new TextReader(errors.join('\n')))
  postMessage({blob:await zip.close(), skipped:errors.length, resources, sources, report})
}

self.onmessage = ({data}) => {
  exportSources(data).catch(error => postMessage({error:error.message || String(error)}))
}

