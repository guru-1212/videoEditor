/**
 * A small MP4 / MOV reader for the export: where each video frame (sample) of the video track is
 * in the file, its times, which frames are keyframes, and what the hardware decoder needs to know
 * (codec string and its configuration box). Only the index (the "moov" box) is read here; the
 * frames themselves are read later, as they are decoded.
 *
 * Times follow the file's edit list, like a <video> element does, so a frame's time here is the
 * time the rest of the app uses for it. Anything this doesn't handle returns null, and the
 * export reads that video the old way.
 */

export interface Sample {
  /** Byte offset and size in the file. */
  offset: number;
  size: number;
  /** Seconds: when it is shown (after the edit list), and how long. */
  pts: number;
  dur: number;
  /** A keyframe: decoding can start here. */
  sync: boolean;
}

export interface VideoTrack {
  /** WebCodecs codec string, e.g. "avc1.640028" or "hvc1.1.6.L120.90". */
  codec: string;
  /** The avcC / hvcC box contents (the decoder's configuration). */
  description: Uint8Array;
  codedWidth: number;
  codedHeight: number;
  /** Clockwise degrees to turn the decoded picture upright (phones film sideways and say so here). */
  rotation: 0 | 90 | 180 | 270;
  /** In decode order. */
  samples: Sample[];
}

/** Reads `length` bytes at `offset` (fewer at the end of the file). */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

interface Box {
  type: string;
  /** Where its contents start and end (after the header). */
  start: number;
  end: number;
}

const str4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The boxes inside [from, to) of `b`. */
function children(b: Uint8Array, from: number, to: number): Box[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = v.getUint32(at);
    const type = str4(b, at + 4);
    let head = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = Number(v.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break;
    out.push({ type, start: at + head, end: at + size });
    at += size;
  }
  return out;
}

const child = (b: Uint8Array, box: Box | undefined, type: string, skip = 0) => (box ? children(b, box.start + skip, box.end).find((c) => c.type === type) : undefined);

/** Find the top-level "moov" box by reading box headers only, and read it whole. */
async function readMoov(read: ReadRange, fileSize: number): Promise<Uint8Array | null> {
  let at = 0;
  for (let guard = 0; at + 8 <= fileSize && guard < 10_000; guard++) {
    const h = await read(at, 16);
    if (h.length < 8) return null;
    const v = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let size = v.getUint32(0);
    const type = str4(h, 4);
    let head = 8;
    if (size === 1) {
      if (h.length < 16) return null;
      size = Number(v.getBigUint64(8));
      head = 16;
    } else if (size === 0) size = fileSize - at;
    if (size < head) return null;
    if (type === "moov") {
      if (size > 256 * 1024 * 1024) return null; // not a real index
      const body = await read(at + head, size - head);
      return body.length === size - head ? body : null;
    }
    at += size;
  }
  return null;
}

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

/** "avc1.PPCCLL" from the avcC box. */
function avcCodec(prefix: string, c: Uint8Array): string | null {
  if (c.length < 4 || c[0] !== 1) return null;
  return `${prefix}.${hex2(c[1])}${hex2(c[2])}${hex2(c[3])}`;
}

/** "hvc1.<space><profile>.<compat>.<tier><level>.<constraints>" from the hvcC box (ISO 14496-15 annex E). */
function hevcCodec(prefix: string, c: Uint8Array): string | null {
  if (c.length < 13) return null;
  const space = ["", "A", "B", "C"][c[1] >> 6];
  const tier = (c[1] >> 5) & 1 ? "H" : "L";
  const profile = c[1] & 0x1f;
  let compat = ((c[2] << 24) | (c[3] << 16) | (c[4] << 8) | c[5]) >>> 0;
  let reversed = 0;
  for (let i = 0; i < 32; i++) {
    reversed = ((reversed << 1) | (compat & 1)) >>> 0;
    compat >>>= 1;
  }
  const constraints = Array.from(c.subarray(6, 12));
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop();
  const tail = constraints.map((x) => `.${x.toString(16).toUpperCase()}`).join("");
  return `${prefix}.${space}${profile}.${reversed.toString(16).toUpperCase()}.${tier}${c[12]}${tail}`;
}

/** Turn the track matrix (tkhd) into 0/90/180/270 degrees clockwise. */
function rotationOf(b: Uint8Array, tkhd: Box): 0 | 90 | 180 | 270 {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = b[tkhd.start];
  // version, flags, times, track id, reserved, duration, reserved(8), layer, alt group, volume, reserved
  const m = tkhd.start + (version === 1 ? 4 + 8 + 8 + 4 + 4 + 8 : 4 + 4 + 4 + 4 + 4 + 4) + 8 + 2 + 2 + 2 + 2;
  if (m + 16 > tkhd.end) return 0;
  const a = v.getInt32(m) / 65536;
  const bb = v.getInt32(m + 4) / 65536;
  const deg = Math.round((Math.atan2(bb, a) * 180) / Math.PI);
  const r = ((deg % 360) + 360) % 360;
  return r === 90 || r === 180 || r === 270 ? r : 0;
}

/** The video track of an MP4 / MOV file, or null when it can't be read this way (the export then uses the old way). */
export async function readVideoTrack(read: ReadRange, fileSize: number): Promise<VideoTrack | null> {
  const moov = await readMoov(read, fileSize);
  if (!moov) return null;
  const b = moov;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const top = children(b, 0, b.length);
  const mvhd = top.find((x) => x.type === "mvhd");
  const movieScale = mvhd ? v.getUint32(mvhd.start + (b[mvhd.start] === 1 ? 20 : 12)) : 1000;

  for (const trak of top.filter((x) => x.type === "trak")) {
    const mdia = child(b, trak, "mdia");
    const hdlr = child(b, mdia, "hdlr");
    if (!hdlr || str4(b, hdlr.start + 8) !== "vide") continue;
    const tkhd = child(b, trak, "tkhd");
    const mdhd = child(b, mdia, "mdhd");
    const stbl = child(b, child(b, mdia, "minf"), "stbl");
    if (!mdhd || !stbl) return null;
    const scale = v.getUint32(mdhd.start + (b[mdhd.start] === 1 ? 20 : 12));
    if (!scale) return null;

    // What the decoder needs.
    const stsd = child(b, stbl, "stsd");
    if (!stsd) return null;
    const entry = children(b, stsd.start + 8, stsd.end)[0];
    if (!entry) return null;
    const kind = entry.type;
    const codedWidth = v.getUint16(entry.start + 24);
    const codedHeight = v.getUint16(entry.start + 26);
    const boxes = children(b, entry.start + 78, entry.end);
    let codec: string | null = null;
    let description: Uint8Array | null = null;
    if (kind === "avc1" || kind === "avc3") {
      const c = boxes.find((x) => x.type === "avcC");
      if (c) {
        description = b.slice(c.start, c.end);
        codec = avcCodec(kind, description);
      }
    } else if (kind === "hvc1" || kind === "hev1") {
      const c = boxes.find((x) => x.type === "hvcC");
      if (c) {
        description = b.slice(c.start, c.end);
        codec = hevcCodec(kind, description);
      }
    }
    if (!codec || !description) return null; // Dolby Vision, ProRes, MPEG-4…: the old way

    // Sample sizes.
    const stsz = child(b, stbl, "stsz");
    if (!stsz) return null;
    const fixed = v.getUint32(stsz.start + 4);
    const count = v.getUint32(stsz.start + 8);
    if (!count) return null;
    const sizes = new Array<number>(count);
    for (let i = 0; i < count; i++) sizes[i] = fixed || v.getUint32(stsz.start + 12 + i * 4);

    // Chunk offsets, and which samples are in which chunk.
    const stco = child(b, stbl, "stco");
    const co64 = child(b, stbl, "co64");
    const chunkBox = stco ?? co64;
    if (!chunkBox) return null;
    const nChunks = v.getUint32(chunkBox.start + 4);
    const chunk = (i: number) => (stco ? v.getUint32(stco.start + 8 + i * 4) : Number(v.getBigUint64(co64!.start + 8 + i * 8)));
    const stsc = child(b, stbl, "stsc");
    if (!stsc) return null;
    const runs = Array.from({ length: v.getUint32(stsc.start + 4) }, (_, i) => ({ first: v.getUint32(stsc.start + 8 + i * 12) - 1, per: v.getUint32(stsc.start + 12 + i * 12) }));
    const offsets = new Array<number>(count);
    let s = 0;
    for (let r = 0; r < runs.length && s < count; r++) {
      const last = r + 1 < runs.length ? runs[r + 1].first : nChunks;
      for (let c = runs[r].first; c < last && s < count; c++) {
        let at = chunk(c);
        for (let k = 0; k < runs[r].per && s < count; k++) {
          offsets[s] = at;
          at += sizes[s];
          s++;
        }
      }
    }
    if (s < count) return null;

    // Decode times, display offsets, keyframes.
    const stts = child(b, stbl, "stts");
    if (!stts) return null;
    const dts = new Array<number>(count);
    const durs = new Array<number>(count);
    let t = 0;
    s = 0;
    for (let i = 0, n = v.getUint32(stts.start + 4); i < n && s < count; i++) {
      const k = v.getUint32(stts.start + 8 + i * 8);
      const d = v.getUint32(stts.start + 12 + i * 8);
      for (let j = 0; j < k && s < count; j++, s++) {
        dts[s] = t;
        durs[s] = d;
        t += d;
      }
    }
    for (; s < count; s++) {
      dts[s] = t;
      durs[s] = 0;
    }
    const cts = new Array<number>(count).fill(0);
    const ctts = child(b, stbl, "ctts");
    if (ctts) {
      s = 0;
      for (let i = 0, n = v.getUint32(ctts.start + 4); i < n && s < count; i++) {
        const k = v.getUint32(ctts.start + 8 + i * 8);
        const off = v.getInt32(ctts.start + 12 + i * 8);
        for (let j = 0; j < k && s < count; j++) cts[s++] = off;
      }
    }
    const stss = child(b, stbl, "stss");
    const sync = new Array<boolean>(count).fill(!stss);
    if (stss) for (let i = 0, n = v.getUint32(stss.start + 4); i < n; i++) sync[v.getUint32(stss.start + 8 + i * 4) - 1] = true;

    // Edit list: where the shown part starts (and an empty edit delays it), as a <video> does.
    let shift = 0;
    const elst = child(b, child(b, trak, "edts"), "elst");
    if (elst) {
      const ver = b[elst.start];
      const n = v.getUint32(elst.start + 4);
      let delay = 0;
      for (let i = 0; i < n; i++) {
        const at = elst.start + 8 + i * (ver === 1 ? 20 : 12);
        const segDur = ver === 1 ? Number(v.getBigUint64(at)) : v.getUint32(at);
        const mediaTime = ver === 1 ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4);
        if (mediaTime === -1) {
          delay += segDur / movieScale;
          continue;
        }
        shift = delay - mediaTime / scale;
        break;
      }
    }

    const samples: Sample[] = new Array(count);
    for (let i = 0; i < count; i++) samples[i] = { offset: offsets[i], size: sizes[i], pts: (dts[i] + cts[i]) / scale + shift, dur: durs[i] / scale, sync: sync[i] };
    if (!samples[0].sync) return null; // can't start decoding at the start
    return { codec, description, codedWidth, codedHeight, rotation: tkhd ? rotationOf(b, tkhd) : 0, samples };
  }
  return null;
}

/** Read ranges of a Blob/File through a read-ahead window (frames are read in file order). */
export function blobReader(file: Blob, window = 8 * 1024 * 1024): ReadRange {
  let start = 0;
  let buf = new Uint8Array(0);
  return async (offset, length) => {
    if (offset >= start && offset + length <= start + buf.length) return buf.subarray(offset - start, offset - start + length);
    const len = Math.min(file.size - offset, Math.max(length, length > window ? length : window));
    const bytes = new Uint8Array(await file.slice(offset, offset + Math.max(0, len)).arrayBuffer());
    if (length <= window) {
      start = offset;
      buf = bytes;
    }
    return bytes.subarray(0, Math.min(length, bytes.length));
  };
}
