// Reads a PNG's pixel size and colour type from its IHDR chunk, so we can catch
// a file in the wrong folder before uploading it.

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** @param {Buffer} bytes */
export function pngSize(bytes) {
  if (bytes.length < 26 || !bytes.subarray(0, 8).equals(SIGNATURE) || bytes.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("not a PNG file");
  }
  const colorType = bytes[25];
  // 4 = greyscale + alpha, 6 = RGBA. (A palette image can also carry tRNS; not checked.)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), hasAlpha: colorType === 4 || colorType === 6 };
}
