/**
 * Minimal streaming (SAX-style) XML scanner. DOMParser is unavailable in Web
 * Workers and too memory-hungry for city-scale GML, so CityGML is scanned
 * once, emitting open/close/text events. Namespaces are not resolved: element
 * names are reported as written ("bldg:Building").
 */

export interface XmlHandler {
  open(
    name: string,
    attributes: Readonly<Record<string, string>>,
    selfClosing: boolean,
  ): void
  close(name: string): void
  /** Raw (undecoded) character data between `start` and `end`. */
  text(source: string, start: number, end: number): void
}

const ENTITY = /&(?:#(\d+)|#x([\da-fA-F]+)|(amp|lt|gt|quot|apos));/g
const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

export const decodeXmlEntities = (value: string): string =>
  value.indexOf('&') === -1
    ? value
    : value.replace(ENTITY, (_, dec?: string, hex?: string, named?: string) =>
        dec
          ? String.fromCodePoint(Number(dec))
          : hex
            ? String.fromCodePoint(parseInt(hex, 16))
            : (NAMED[named ?? ''] ?? ''),
      )

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

const parseAttributes = (body: string): Record<string, string> => {
  const attributes: Record<string, string> = {}
  ATTRIBUTE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ATTRIBUTE.exec(body))) {
    attributes[match[1]!] = decodeXmlEntities(match[2] ?? match[3] ?? '')
  }
  return attributes
}

/** Finds the `>` that ends a start tag, skipping quoted attribute values. */
const findTagEnd = (source: string, from: number): number => {
  let quote = ''
  for (let i = from; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return -1
}

export class XmlSyntaxError extends Error {}

export const scanXml = (source: string, handler: XmlHandler): void => {
  const length = source.length
  let index = 0
  while (index < length) {
    const lt = source.indexOf('<', index)
    if (lt === -1) {
      handler.text(source, index, length)
      return
    }
    if (lt > index) handler.text(source, index, lt)

    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      if (end === -1) throw new XmlSyntaxError('Unterminated XML comment.')
      index = end + 3
      continue
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      if (end === -1) throw new XmlSyntaxError('Unterminated CDATA section.')
      handler.text(source, lt + 9, end)
      index = end + 3
      continue
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2)
      if (end === -1)
        throw new XmlSyntaxError('Unterminated processing instruction.')
      index = end + 2
      continue
    }
    if (source.startsWith('<!', lt)) {
      // DOCTYPE (internal subsets are not supported)
      const end = source.indexOf('>', lt + 2)
      if (end === -1) throw new XmlSyntaxError('Unterminated declaration.')
      index = end + 1
      continue
    }
    if (source[lt + 1] === '/') {
      const end = source.indexOf('>', lt + 2)
      if (end === -1) throw new XmlSyntaxError('Unterminated end tag.')
      handler.close(source.slice(lt + 2, end).trim())
      index = end + 1
      continue
    }

    const end = findTagEnd(source, lt + 1)
    if (end === -1) throw new XmlSyntaxError('Unterminated start tag.')
    const selfClosing = source[end - 1] === '/'
    const body = source.slice(lt + 1, selfClosing ? end - 1 : end)
    const nameEnd = body.search(/[\s/]/)
    const name = nameEnd === -1 ? body : body.slice(0, nameEnd)
    const attributes =
      nameEnd === -1 ? {} : parseAttributes(body.slice(nameEnd))
    handler.open(name, attributes, selfClosing)
    if (selfClosing) handler.close(name)
    index = end + 1
  }
}

export const localName = (name: string): string => {
  const colon = name.indexOf(':')
  return colon === -1 ? name : name.slice(colon + 1)
}
