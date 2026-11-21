import DecodeStream from "pdf-lib/cjs/core/streams/DecodeStream.js";
import type LZWStream from "pdf-lib/cjs/core/streams/LZWStream.js";
import { LZW_DICTIONARY_BYTES, MAX_STREAM_BYTES, reserveDecodeBytes } from "./decode-budget";

type DecodeBuffer = {
  buffer: Uint8Array;
  minBufferLength: number;
  ensureBuffer(requested: number): Uint8Array;
};

// The pinned CommonJS decoder is shared by font streams, filter chains,
// object streams and cross-reference streams. Guard each backing allocation.
const decoder = DecodeStream.prototype as unknown as DecodeBuffer;
const ensureBuffer = decoder.ensureBuffer;
decoder.ensureBuffer = function (requested) {
  if (requested > this.buffer.byteLength) {
    let capacity = this.minBufferLength;
    while (capacity < requested && capacity <= MAX_STREAM_BYTES) capacity *= 2;
    reserveDecodeBytes(capacity);
  }
  return ensureBuffer.call(this, requested);
};

// pdf-lib's CommonJS filter factory reads this export before constructing
// each LZW decoder. Its tables are allocated before the first buffer growth.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lzw = require("pdf-lib/cjs/core/streams/LZWStream.js") as { default: typeof LZWStream };
lzw.default = class extends lzw.default {
  constructor(...args: ConstructorParameters<typeof LZWStream>) {
    reserveDecodeBytes(LZW_DICTIONARY_BYTES);
    super(...args);
  }
};
