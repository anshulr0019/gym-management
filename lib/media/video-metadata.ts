const privateBoxes = new Set(["udta", "meta", "uuid", "loci", "©xyz", "xyz ", "XMP_", "xml "]);
const branches = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "moof", "traf"]);

export function scrubIsoMedia(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  function visit(start: number, end: number, depth: number) {
    if (depth > 10) throw new Error("That video has an unsupported container.");
    let offset = start;
    while (offset + 8 <= end) {
      const shortSize = view.getUint32(offset);
      const headerSize = shortSize === 1 ? 16 : 8;
      const size = shortSize === 1 && offset + 16 <= end ? Number(view.getBigUint64(offset + 8)) : shortSize === 0 ? end - offset : shortSize;
      if (size < headerSize || offset + size > end) throw new Error("That video has an invalid container.");
      const type = String.fromCharCode(...data.subarray(offset + 4, offset + 8));
      if (privateBoxes.has(type)) {
        data.set([102, 114, 101, 101], offset + 4);
        data.fill(0, offset + headerSize, offset + size);
      } else if (branches.has(type)) {
        visit(offset + headerSize, offset + size, depth + 1);
      }
      offset += size;
    }
  }
  visit(0, data.length, 0);
}

export function scrubWebm(data: Uint8Array) {
  function vint(offset: number, end: number, preserveMarker: boolean) {
    let width = 1;
    let marker = 128;
    while (width <= 8 && !(data[offset] & marker)) { width++; marker >>= 1; }
    if (width > 8 || offset + width > end) throw new Error("That WebM container is invalid.");
    let value = BigInt(preserveMarker ? data[offset] : data[offset] & (marker - 1));
    for (let index = 1; index < width; index++) value = value * 256n + BigInt(data[offset + index]);
    return { width, value, unknown: !preserveMarker && value === (1n << BigInt(7 * width)) - 1n };
  }

  function visit(start: number, end: number, segment: boolean) {
    let offset = start;
    while (offset < end) {
      const id = vint(offset, end, true);
      const size = vint(offset + id.width, end, false);
      const content = offset + id.width + size.width;
      const next = size.unknown ? end : content + Number(size.value);
      if (next > end) throw new Error("That WebM container is invalid.");
      if (!segment && id.value === 0x18538067n) visit(content, next, true);
      if (segment && [0x1254c367n, 0x1941a469n, 0x1043a770n].includes(id.value)) {
        const length = next - offset - 2;
        let width = 1;
        while (BigInt(length - width + 1) >= (1n << BigInt(7 * width)) - 1n) width++;
        let encoded = BigInt(length - width + 1) | (1n << BigInt(7 * width));
        data[offset] = 0xec;
        for (let index = offset + width; index > offset; index--) { data[index] = Number(encoded & 255n); encoded >>= 8n; }
        data.fill(0, offset + 1 + width, next);
      }
      offset = next;
    }
  }
  visit(0, data.length, false);
}
