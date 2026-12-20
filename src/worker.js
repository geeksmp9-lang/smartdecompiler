import {initialize, runtime} from './runtime.js'
import {openBytes, inspect} from './engine.js'

let classes, ready
const cache = new Map()
let queue = Promise.resolve()
let latest = 0

self.onmessage = ({data}) => {
  latest = data.id
  queue = queue.then(async () => {
    if (data.file) {
      classes = openBytes(new Uint8Array(await data.file.arrayBuffer()))
      const list = Object.keys(classes).filter(name =>
        !name.includes('$') || !classes[name.split('$')[0]]).sort()
      if (!list.length) throw Error('No Java classes found')
      postMessage({list})
      return
    }
    const {id, name, base} = data
    if (id !== latest) return
    ready ??= initialize(base)
    await ready
    const result = cache.get(name) ?? await inspect(classes, name)
    cache.delete(name)
    if (result.raw.length < 500000) cache.set(name, result)
    if (cache.size > 12) cache.delete(cache.keys().next().value)
    postMessage({id, result, runtime})
  }).catch(error => postMessage({id:data.id,error:error.message || String(error)}))
}
