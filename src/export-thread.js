import {initialize} from './runtime.js'
import {openFile, inspect} from './engine.js'

let classes
self.onmessage = async ({data}) => {
  try {
    if (data.file) {
      classes = await openFile(data.file)
      await initialize(data.base)
      postMessage({ready:true})
      return
    }
    const result = await inspect(classes, data.name)
    postMessage({source:data.smart ? result.smart : result.raw})
  } catch (error) {
    postMessage({error:error.message || String(error)})
  }
}
