import { inflateSync } from 'node:zlib';

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export function decodeHtml(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, code) => {
    if (code[0] !== '#') return entities[code] ?? raw;
    const number = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : raw;
  });
}

// Tokenize strictly between tags; quoted > characters never end a tag. Raw text elements are
// consumed whole, so their payload cannot masquerade as head metadata.
function* tokens(html, cursor = 0) {
  const tag = /<!--[^]*?-->|<!doctype\s+html\s*>|<(\/?)([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/iy;
  const attr = /\s+([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s<>"'`=]+)))?/y;
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor);
    if (start === -1) return;
    tag.lastIndex = start;
    const matched = tag.exec(html);
    if (!matched) throw new Error(`malformed tag at offset ${start}`);
    cursor = tag.lastIndex;
    if (!matched[2]) continue;
    const name = matched[2].toLowerCase();
    const closing = Boolean(matched[1]);
    const attrs = Object.create(null);
    const rawAttrs = matched[3];
    for (let index = 0; index < rawAttrs.length;) {
      if (/^\s*\/?\s*$/.test(rawAttrs.slice(index))) break;
      attr.lastIndex = index;
      const item = attr.exec(rawAttrs);
      if (!item) throw new Error(`malformed attribute on <${name}>`);
      const key = item[1].toLowerCase();
      if (Object.hasOwn(attrs, key)) throw new Error(`duplicate attribute ${key} on <${name}>`);
      attrs[key] = decodeHtml(item[2] ?? item[3] ?? item[4] ?? '');
      index = attr.lastIndex;
    }
    let text;
    if (!closing && ['title', 'script', 'style', 'textarea'].includes(name)) {
      const end = new RegExp(`</${name}\\s*>`, 'ig');
      end.lastIndex = cursor;
      const match = end.exec(html);
      if (!match) throw new Error(`unclosed <${name}>`);
      text = html.slice(cursor, match.index);
      cursor = end.lastIndex;
    }
    yield { name, attrs, closing, text, start, end: cursor };
  }
}

export function parseHead(html) {
  const entries = new Map();
  const jsonLd = [];
  let inside = false;
  for (const token of tokens(html)) {
    const { name, attrs, text, end, closing } = token;
    if (name === 'head') {
      if (closing && inside) return { entries, jsonLd };
      inside = !closing;
      continue;
    }
    if (!inside || closing) continue;
    let key, value;
    if (name === 'title') [key, value] = ['<title>', decodeHtml(text)];
    if (name === 'meta') {
      const nameKey = attrs.name?.toLowerCase();
      const property = attrs.property?.toLowerCase();
      for (const candidate of [nameKey, property]) {
        if (candidate === 'description' || /^(og|twitter):/.test(candidate ?? '')) {
          if (key) throw new Error('multiple metadata keys on one element');
          [key, value] = [candidate, attrs.content];
        }
      }
    }
    if (name === 'link') {
      const relation = attrs.rel?.toLowerCase().split(/\s+/);
      if (relation?.includes('canonical')) [key, value] = ['canonical', attrs.href];
      if (relation?.includes('alternate') && attrs.hreflang) [key, value] = [`hreflang ${attrs.hreflang}`, attrs.href];
    }
    if (name === 'script' && attrs.type?.toLowerCase() === 'application/ld+json') jsonLd.push(text);
    if (key) {
      if (!entries.has(key)) entries.set(key, []);
      entries.get(key).push({ value, end });
    }
  }
  throw new Error('missing complete <head>');
}

export function parseFallback(html) {
  const start = html.indexOf('<!-- share:fallback:start -->');
  const end = html.indexOf('<!-- share:fallback:end -->');
  if (start < 0 || end < start) throw new Error('missing fallback markers');
  const body = html.slice(start, end);
  const heading = [], paragraphs = [], links = [];
  let pending;
  for (const token of tokens(body)) {
    if (token.name === 'a' && !token.closing) links.push(token.attrs.href);
    const list = token.name === 'h1' ? heading : token.name === 'p' ? paragraphs : null;
    if (!list) continue;
    if (!token.closing) pending = token;
    else if (pending?.name === token.name) {
      list.push(decodeHtml(body.slice(pending.end, token.start)));
      pending = undefined;
    }
  }
  return { heading, paragraphs, links };
}

export function inspectJpeg(bytes) {
  if (bytes.readUInt16BE(0) !== 0xffd8) throw new Error('not a JPEG (SOI)');
  let cursor = 2, width, height, scans = 0, metadata = false;
  while (cursor < bytes.length) {
    if (bytes[cursor++] !== 0xff) throw new Error('invalid JPEG marker');
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    if (marker === 0xd9) {
      if (!width || !height || !scans || cursor !== bytes.length) throw new Error('incomplete JPEG');
      return { width, height, metadata, type: 'image/jpeg' };
    }
    if (marker === undefined || marker === 0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) throw new Error('invalid JPEG segment');
    const length = bytes.readUInt16BE(cursor);
    if (length < 2 || cursor + length > bytes.length) throw new Error('truncated JPEG segment');
    if (marker === 0xe1 || marker === 0xed) metadata = true;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 8 || length !== 8 + 3 * bytes[cursor + 7]) throw new Error('invalid JPEG frame');
      height = bytes.readUInt16BE(cursor + 3);
      width = bytes.readUInt16BE(cursor + 5);
    }
    if (marker === 0xda && (!width || !height || length < 6 || length !== 6 + 2 * bytes[cursor + 2])) throw new Error('invalid JPEG scan');
    cursor += length;
    if (marker !== 0xda) continue;
    let entropy = 0;
    while (cursor < bytes.length) {
      if (bytes[cursor] !== 0xff) { entropy++; cursor++; continue; }
      const next = bytes[cursor + 1];
      if (next === 0 || (next >= 0xd0 && next <= 0xd7)) { if (next === 0) entropy++; cursor += 2; continue; }
      break;
    }
    if (!entropy) throw new Error('JPEG scan has no entropy bytes');
    scans++;
  }
  throw new Error('missing JPEG EOI');
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

export function inspectPng(bytes) {
  if (!bytes.subarray(0, 8).equals(pngSignature)) throw new Error('not a PNG');
  let width, height, stride;
  const idat = [];
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    const data = offset + 8;
    const end = data + size;
    if (end + 4 > bytes.length) throw new Error('truncated PNG chunk');
    const type = bytes.toString('ascii', offset + 4, data);
    let crc = 0xffffffff;
    for (let i = offset + 4; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32BE(end)) throw new Error(`bad PNG CRC (${type})`);
    if (offset === 8 && type !== 'IHDR') throw new Error('missing PNG IHDR');
    if (type === 'IHDR') {
      if (offset !== 8 || size !== 13 || bytes[data + 10] || bytes[data + 11] || bytes[data + 12]) throw new Error('invalid or interlaced PNG header');
      width = bytes.readUInt32BE(data);
      height = bytes.readUInt32BE(data + 4);
      const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[bytes[data + 9]];
      if (!width || !height || !channels || ![1, 2, 4, 8, 16].includes(bytes[data + 8])) throw new Error('invalid PNG dimensions or format');
      stride = 1 + Math.ceil(width * channels * bytes[data + 8] / 8);
    }
    if (type === 'IDAT') idat.push(bytes.subarray(data, end));
    if (type === 'IEND') {
      if (size || end + 4 !== bytes.length || !idat.length) throw new Error('incomplete PNG');
      const expected = stride * height;
      if (!Number.isSafeInteger(expected) || expected > 32 * 1024 * 1024) throw new Error('PNG exceeds supported scanline size');
      const rows = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
      if (rows.length !== expected) throw new Error('incorrect PNG scanline size');
      for (let row = 0; row < rows.length; row += stride) if (rows[row] > 4) throw new Error('invalid PNG filter');
      return { width, height, type: 'image/png' };
    }
    offset = end + 4;
  }
  throw new Error('missing PNG IEND');
}
