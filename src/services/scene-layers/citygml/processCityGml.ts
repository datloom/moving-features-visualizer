import { unzipSync } from 'fflate'

import { readBytes } from '../fileSet'
import type { CrsOptions } from './crs'
import { CityGmlBuilder, type CityGmlParseResult } from './parseCityGml'

export interface CityGmlProgress {
  readonly message: string
  readonly fraction: number
}

const GML_FILE = /\.(gml|xml|citygml)$/i
/** Uncompressed text above this size is refused (browser memory). */
export const MAX_CITYGML_BYTES = 1024 * 1024 * 1024

interface Document {
  readonly name: string
  readonly bytes: Uint8Array
}

const expand = async (files: readonly File[]): Promise<Document[]> => {
  const documents: Document[] = []
  for (const file of files) {
    const bytes = await readBytes(file)
    if (/\.zip$/i.test(file.name)) {
      const entries = unzipSync(bytes, {
        filter: (entry) =>
          GML_FILE.test(entry.name) && !entry.name.includes('__MACOSX/'),
      })
      for (const [name, data] of Object.entries(entries)) {
        documents.push({ name, bytes: data })
      }
    } else {
      documents.push({ name: file.name, bytes })
    }
  }
  return documents
}

export const processCityGmlFiles = async (
  files: readonly File[],
  options: CrsOptions,
  onProgress: (progress: CityGmlProgress) => void,
): Promise<CityGmlParseResult> => {
  onProgress({ message: 'Reading files…', fraction: 0 })
  const documents = await expand(files)
  if (documents.length === 0) {
    throw new Error('No CityGML (.gml/.xml) documents were found.')
  }
  const totalBytes = documents.reduce((sum, doc) => sum + doc.bytes.length, 0)
  if (totalBytes > MAX_CITYGML_BYTES) {
    throw new Error(
      'The CityGML data is too large to convert in the browser. Convert it to 3D Tiles and add it as a 3D Tiles layer.',
    )
  }

  const builder = new CityGmlBuilder(options)
  const decoder = new TextDecoder('utf-8')
  let doneBytes = 0
  for (const [index, document] of documents.entries()) {
    const label =
      documents.length > 1
        ? `Parsing ${document.name} (${index + 1}/${documents.length})…`
        : `Parsing ${document.name}…`
    const text = decoder.decode(document.bytes)
    builder.addDocument(text, (fraction) =>
      onProgress({
        message: label,
        fraction: (doneBytes + fraction * document.bytes.length) / totalBytes,
      }),
    )
    doneBytes += document.bytes.length
  }
  const result = builder.result()
  if (result.objects.length === 0) {
    throw new Error(
      'No renderable surfaces were found. Only inline gml:Polygon/Triangle geometry is supported.',
    )
  }
  return result
}

/** Typed-array buffers of a result, for zero-copy transfer from a worker. */
export const resultTransferables = (
  result: CityGmlParseResult,
): ArrayBuffer[] =>
  result.objects.flatMap((object) => [
    object.coords.buffer,
    object.ringStarts.buffer,
    object.polygonStarts.buffer,
  ])
