// Minimal JPG and PNG files with a real header, for avatars.py tests: the helper reads headers (size, EXIF
// orientation, chunks, markers) and never decodes the picture. No imports of Herdr or of the mod.

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const chunk = (tag, body) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length, 0);
  const t = Buffer.from(tag, "latin1"), c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([t, body])), 0);
  return Buffer.concat([len, t, body, c]);
};
export const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A PNG `w` by `h` (square by default) with extra chunks (e.g. tEXt, eXIf, acTL) before its IDAT. */
export const png = ({ w = 256, h = w, extra = [] } = {}) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), ...extra.map(([tag, body]) => chunk(tag, body)), chunk("IDAT", Buffer.from([0, 1, 2, 3])), chunk("IEND", Buffer.alloc(0))]);
};
/** A tiny TIFF block with only the EXIF orientation tag (0x0112). */
export const tiff = (orientation) => {
  const t = Buffer.alloc(26); t.write("II", 0, "latin1"); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8); t.writeUInt16LE(0x0112, 10); t.writeUInt16LE(3, 12); t.writeUInt32LE(1, 14);
  t.writeUInt16LE(orientation, 18); t.writeUInt32LE(0, 22);
  return t;
};
export const jpegSegment = (m, body) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = m; b.writeUInt16BE(body.length + 2, 2); return Buffer.concat([b, body]); };
export const SCAN = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]);
/** A JPEG `w` by `h` with `comps` components (4 = CMYK) and optional EXIF orientation and extra APP segments. */
export const jpeg = ({ w = 256, h = w, comps = 3, orientation = null, app = [] } = {}) => {
  const sof = Buffer.alloc(6 + comps * 3); sof[0] = 8; sof.writeUInt16BE(h, 1); sof.writeUInt16BE(w, 3); sof[5] = comps;
  const parts = [Buffer.from([0xff, 0xd8]), jpegSegment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"))];
  if (orientation != null) parts.push(jpegSegment(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff(orientation)])));
  for (const [m, body] of app) parts.push(jpegSegment(m, body));
  parts.push(jpegSegment(0xc0, sof), jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), SCAN, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
};
/** The marker list of a JPEG (hex names, then "SOS" at the start of scan). */
export const segments = (b) => { const out = []; let i = 2; while (i + 4 <= b.length && b[i] === 0xff) { const m = b[i + 1]; if (m === 0xda) { out.push("SOS"); break; } const ln = b.readUInt16BE(i + 2); out.push(m.toString(16).padStart(2, "0")); i += 2 + ln; } return out; };
/** The chunk names of a PNG. */
export const pngChunks = (b) => { const out = []; let i = 8; while (i + 12 <= b.length) { const ln = b.readUInt32BE(i); const tag = b.toString("latin1", i + 4, i + 8); out.push(tag); i += 12 + ln; if (tag === "IEND") break; } return out; };
