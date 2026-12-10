import { describe, expect, it } from 'vitest'

import {
  decodeXmlEntities,
  localName,
  scanXml,
  XmlSyntaxError,
} from './xmlScanner'

const collect = (source: string) => {
  const events: string[] = []
  scanXml(source, {
    open: (name, attributes, selfClosing) =>
      events.push(
        `open ${name} ${JSON.stringify(attributes)}${selfClosing ? ' /' : ''}`,
      ),
    close: (name) => events.push(`close ${name}`),
    text: (text, start, end) => {
      const value = text.slice(start, end).trim()
      if (value) events.push(`text ${value}`)
    },
  })
  return events
}

describe('scanXml', () => {
  it('emits open, text and close events with attributes', () => {
    expect(
      collect(
        `<?xml version="1.0"?><!-- c --><a:root x="1" y='two &amp; three'><b>hi</b><c z="a>b"/></a:root>`,
      ),
    ).toEqual([
      'open a:root {"x":"1","y":"two & three"}',
      'open b {}',
      'text hi',
      'close b',
      'open c {"z":"a>b"} /',
      'close c',
      'close a:root',
    ])
  })

  it('passes CDATA through as text and skips DOCTYPE', () => {
    expect(collect('<!DOCTYPE x><v><![CDATA[1 < 2]]></v>')).toEqual([
      'open v {}',
      'text 1 < 2',
      'close v',
    ])
  })

  it('reports unterminated constructs', () => {
    expect(() => collect('<a><!-- never closed')).toThrow(XmlSyntaxError)
    expect(() => collect('<a b="1"')).toThrow(XmlSyntaxError)
  })
})

describe('helpers', () => {
  it('decodes entities and strips prefixes', () => {
    expect(decodeXmlEntities('&lt;&#65;&#x42;&quot;&apos;&gt;')).toBe('<AB"\'>')
    expect(localName('bldg:Building')).toBe('Building')
    expect(localName('Building')).toBe('Building')
  })
})
