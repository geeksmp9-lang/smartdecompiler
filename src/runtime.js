let engine
export let runtime = 'Loading'
export async function initialize(base) {
  const loadScript = name => import(/* @vite-ignore */ new URL(name, base).href)
  if (typeof WebAssembly !== 'undefined' && WebAssembly.Suspending && WebAssembly.promising) {
    try {
      const {load} = await loadScript('vf.wasm-runtime.js')
      const module = await load(new URL('vf.wasm', base).href)
      engine = module.exports.decompile
      if (typeof engine !== 'function') throw Error('Missing WASM entry point')
      runtime = 'WASM'
      return
    } catch (error) {
      console.warn('WASM initialization failed', error)
    }
  }
  engine = (await loadScript('vf.runtime.js')).decompile
  runtime = 'JavaScript'
}
export const decompile = (...args) => engine(...args)
