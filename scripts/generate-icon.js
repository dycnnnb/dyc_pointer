/**
 * Generate multi-size ICO file from logo.jpg using Electron's nativeImage.
 * Run: npx electron scripts/generate-icon.js
 */
const { nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../resources/logo.jpg');
const OUT = path.join(__dirname, '../build/icon.ico');
const SIZES = [16, 32, 48, 64, 128, 256];

function buildIco(pngBuffers) {
  const count = pngBuffers.length;
  // ICO header: 6 bytes
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);     // reserved
  header.writeUInt16LE(1, 2);     // type = icon
  header.writeUInt16LE(count, 4); // image count

  // Directory entries: 16 bytes each
  const dirSize = count * 16;
  const dir = Buffer.alloc(dirSize);
  let dataOffset = 6 + dirSize;

  for (let i = 0; i < count; i++) {
    const { size, buffer } = pngBuffers[i];
    const entry = dir.subarray(i * 16, (i + 1) * 16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);  // width (0 = 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1);  // height (0 = 256)
    entry.writeUInt8(0, 2);    // color palette
    entry.writeUInt8(0, 3);    // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(buffer.length, 8);  // data size
    entry.writeUInt32LE(dataOffset, 12);    // data offset
    dataOffset += buffer.length;
  }

  return Buffer.concat([header, dir, ...pngBuffers.map(p => p.buffer)]);
}

const img = nativeImage.createFromPath(SRC);
if (img.isEmpty()) {
  console.error('Failed to load image:', SRC);
  process.exit(1);
}

const pngBuffers = SIZES.map(size => {
  const resized = img.resize({ width: size, height: size, quality: 'best' });
  return { size, buffer: resized.toPNG() };
});

const ico = buildIco(pngBuffers);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ico);
console.log(`Generated ${OUT} (${ico.length} bytes, ${SIZES.length} sizes: ${SIZES.join(', ')})`);
