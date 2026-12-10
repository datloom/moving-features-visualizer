import type { CrsOptions } from './crs'
import type { CityGmlParseResult } from './parseCityGml'
import type { CityGmlProgress } from './processCityGml'
import type { CityGmlWorkerResponse } from './workerProtocol'

/**
 * Converts CityGML files off the main thread. Falls back to in-thread
 * processing where Web Workers are unavailable (tests, very old browsers).
 */
export const loadCityGml = async (
  files: readonly File[],
  options: CrsOptions,
  onProgress: (progress: CityGmlProgress) => void,
): Promise<CityGmlParseResult> => {
  if (typeof Worker === 'undefined') {
    const { processCityGmlFiles } = await import('./processCityGml')
    return processCityGmlFiles(files, options, onProgress)
  }

  const worker = new Worker(new URL('./cityGml.worker.ts', import.meta.url), {
    type: 'module',
  })
  try {
    return await new Promise<CityGmlParseResult>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<CityGmlWorkerResponse>) => {
        const message = event.data
        if (message.type === 'progress') onProgress(message)
        else if (message.type === 'result') resolve(message.result)
        else reject(new Error(message.message))
      }
      worker.onerror = (event) => {
        event.preventDefault()
        reject(new Error(event.message || 'The CityGML converter crashed.'))
      }
      worker.postMessage({ files, options })
    })
  } finally {
    worker.terminate()
  }
}
