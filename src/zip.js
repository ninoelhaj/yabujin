import { crc32, deflateRawSync } from "node:zlib";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_RECORD = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const STORED = 0;
const DEFLATED = 8;
const MAX_ENTRIES = 0xffff;
export const ZIP_MAX_BYTES = 0xffff_fff0;

export class ZipTooLarge extends Error {}

function dosStamp(time) {
  const date = new Date(time);
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

export function entryCost(name, bytes) {
  const length = Buffer.byteLength(name, "utf8");
  return 30 + length + bytes + 46 + length;
}

export const END_COST = 22;

export class ZipWriter {
  #write;
  #offset = 0;
  #entries = [];

  constructor(write) {
    this.#write = write;
  }

  get size() {
    return this.#offset;
  }

  get count() {
    return this.#entries.length;
  }

  async add(name, data, { compress = false, time = Date.now() } = {}) {
    const nameBytes = Buffer.from(name, "utf8");
    const body = compress ? deflateRawSync(data) : data;
    const method = compress ? DEFLATED : STORED;
    if (this.#entries.length >= MAX_ENTRIES || this.#offset + entryCost(name, body.length) + END_COST > ZIP_MAX_BYTES) {
      throw new ZipTooLarge("archive trop grande");
    }
    const stamp = dosStamp(time);
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOCAL_HEADER, 0);
    header.writeUInt16LE(VERSION, 4);
    header.writeUInt16LE(UTF8_NAMES, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(stamp.time, 10);
    header.writeUInt16LE(stamp.date, 12);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    this.#entries.push({ nameBytes, method, stamp, checksum, compressed: body.length, size: data.length, offset: this.#offset });
    await this.#write(Buffer.concat([header, nameBytes]));
    await this.#write(body);
    this.#offset += header.length + nameBytes.length + body.length;
  }

  async finish() {
    const start = this.#offset;
    const parts = [];
    for (const entry of this.#entries) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(CENTRAL_HEADER, 0);
      header.writeUInt16LE(VERSION, 4);
      header.writeUInt16LE(VERSION, 6);
      header.writeUInt16LE(UTF8_NAMES, 8);
      header.writeUInt16LE(entry.method, 10);
      header.writeUInt16LE(entry.stamp.time, 12);
      header.writeUInt16LE(entry.stamp.date, 14);
      header.writeUInt32LE(entry.checksum, 16);
      header.writeUInt32LE(entry.compressed, 20);
      header.writeUInt32LE(entry.size, 24);
      header.writeUInt16LE(entry.nameBytes.length, 28);
      header.writeUInt32LE(entry.offset, 42);
      parts.push(header, entry.nameBytes);
    }
    const directory = Buffer.concat(parts);
    const end = Buffer.alloc(END_COST);
    end.writeUInt32LE(END_RECORD, 0);
    end.writeUInt16LE(this.#entries.length, 8);
    end.writeUInt16LE(this.#entries.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(start, 16);
    await this.#write(directory);
    await this.#write(end);
    this.#offset += directory.length + end.length;
    return this.#offset;
  }
}

export function memoryZip() {
  const chunks = [];
  const writer = new ZipWriter(async (chunk) => {
    chunks.push(chunk);
  });
  return { writer, buffer: () => Buffer.concat(chunks) };
}
