import { unzipSync } from 'fflate'

/**
 * Extracts a ZIP archive off the main thread with a single worker (fflate's
 * async `unzip` may start one worker per entry, which does not scale to
 * tilesets with thousands of tiles).
 */
interface WorkerScope {
  onmessage: ((event: MessageEvent<{ readonly file: Blob }>) => void) | null
  postMessage(message: ZipWorkerResponse, transfer?: Transferable[]): void
}

export type ZipWorkerResponse =
  | { readonly type: 'result'; readonly entries: [string, Uint8Array][] }
  | { readonly type: 'error'; readonly message: string }

const scope = self as unknown as WorkerScope

scope.onmessage = (event) => {
  event.data.file
    .arrayBuffer()
    .then((buffer) => {
      const entries = Object.entries(
        unzipSync(new Uint8Array(buffer), {
          filter: (entry) => !entry.name.endsWith('/'),
        }),
      )
      scope.postMessage(
        { type: 'result', entries },
        entries.map(([, bytes]) => bytes.buffer),
      )
    })
    .catch((error: unknown) =>
      scope.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      }),
    )
}
