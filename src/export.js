import {BlobWriter, TextReader, ZipWriter} from '@zip.js/zip.js'
import {initialize} from './runtime.js'
import {inspect, openFile} from './engine.js'

async function exportSources({file, base, names, smart}) {
  const classes = await openFile(file)
  await initialize(base)
  const zip = new ZipWriter(new BlobWriter('application/zip'), {useWebWorkers:false, level:1})
  const errors = []
  let lastUpdate = 0
  for (const [index, name] of names.entries()) {
    let source
    try {
      if (name.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\x00-\x1f]/.test(part))) {
        throw Error('Invalid path in archive')
      }
      const result = await inspect(classes, name)
      source = smart ? result.smart : result.raw
    } catch (error) {
      errors.push(name + ' - ' + (error.message || String(error)))
    }
    if (source) await zip.add(name + '.java', new TextReader(source))
    if (performance.now() - lastUpdate > 150 || index === names.length - 1) {
      postMessage({done:index + 1})
      lastUpdate = performance.now()
    }
  }
  if (errors.length === names.length) throw Error('No classes exported. ' + errors[0])
  if (errors.length) await zip.add('export-errors.txt', new TextReader(errors.join('\n')))
  postMessage({blob:await zip.close(), skipped:errors.length})
}

self.onmessage = ({data}) => {
  exportSources(data).catch(error => postMessage({error:error.message || String(error)}))
}
