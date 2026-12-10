import type { CrsOptions } from './crs'
import { processCityGmlFiles, resultTransferables } from './processCityGml'
import type { CityGmlWorkerResponse } from './workerProtocol'

interface WorkerScope {
  onmessage: ((event: MessageEvent<CityGmlWorkerRequest>) => void) | null
  postMessage(message: CityGmlWorkerResponse, transfer?: Transferable[]): void
}

interface CityGmlWorkerRequest {
  readonly files: readonly File[]
  readonly options: CrsOptions
}

const scope = self as unknown as WorkerScope

scope.onmessage = (event) => {
  const { files, options } = event.data
  processCityGmlFiles(files, options, (progress) =>
    scope.postMessage({ type: 'progress', ...progress }),
  )
    .then((result) =>
      scope.postMessage(
        { type: 'result', result },
        resultTransferables(result),
      ),
    )
    .catch((error: unknown) =>
      scope.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      }),
    )
}
