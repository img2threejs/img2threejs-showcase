// `data/head.bin` holds the model's arrays filtered so that gzip stores them in less than half the space:
// each component as its difference from the vertex before, the sign folded into the low bit, then all the
// first bytes, all the second bytes and so on. `restoreBytes` puts back exactly the bytes the model reads.

// For the seven arrays of each piece, in file order: bytes per number and numbers per vertex or instance.
export const WIDTHS = [2, 2, 1, 1, 4, 4, 4];
export const STRIDES = [3, 3, 4, 4, 1, 16, 4];
const VIEWS = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };

/** `sizes` is the length of every array; each array starts on a 4-byte boundary. */
export function restoreBytes(filtered, sizes) {
  const source = new Uint8Array(filtered);
  const restored = new ArrayBuffer(filtered.byteLength);
  let offset = 0;
  sizes.forEach((length, i) => {
    const width = WIDTHS[i % 7];
    const stride = STRIDES[i % 7];
    const count = length / stride;
    offset = Math.ceil(offset / 4) * 4;
    const into = new VIEWS[width](restored, offset, length);
    for (let part = 0; part < stride; part++) {
      let value = 0;
      for (let j = 0; j < count; j++) {
        const at = offset + part * count + j;
        let folded = 0;
        for (let byte = 0; byte < width; byte++) folded |= source[at + byte * length] << (8 * byte);
        // The typed array keeps the low bytes, so the running sum wraps as the differences did.
        value = (value + ((folded >>> 1) ^ -(folded & 1))) | 0;
        into[j * stride + part] = value;
      }
    }
    offset += length * width;
  });
  return restored;
}
