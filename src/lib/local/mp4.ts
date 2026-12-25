/**
 * Minimal MP4 (ISO BMFF) support for the phone build:
 *  - `readMp4Info`: which tracks a .mp4/.mov has (sound or not) and its frame rate.
 *  - `Mp4Writer`: packs H.264 video and AAC/Opus audio from WebCodecs encoders into a
 *    "fast start" MP4 (index first), written straight to a file stream.
 */

/* ------------------------------------------------------------------ */
/* Reading                                                              */
/* ------------------------------------------------------------------ */

const fourcc = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

async function bytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

/** Child boxes of a box payload: [type, payloadStart, payloadEnd]. */
function children(b: Uint8Array, start: number, end: number): [string, number, number][] {
  const out: [string, number, number][] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = start;
  while (o + 8 <= end) {
    let size = dv.getUint32(o);
    const type = fourcc(b, o + 4);
    let head = 8;
    if (size === 1) {
      size = Number(dv.getBigUint64(o + 8));
      head = 16;
    } else if (size === 0) size = end - o;
    if (size < head || o + size > end) break;
    out.push([type, o + head, o + size]);
    o += size;
  }
  return out;
}

export interface Mp4Info {
  hasVideo: boolean;
  hasAudio: boolean;
  fps?: number;
}

/** Reads only the index ("moov") of an MP4/MOV. Returns null when the file isn't MP4-like. */
export async function readMp4Info(file: Blob): Promise<Mp4Info | null> {
  let o = 0;
  let moov: Uint8Array | null = null;
  for (let guard = 0; o + 8 <= file.size && guard < 64; guard++) {
    const h = await bytes(file, o, Math.min(file.size, o + 16));
    const dv = new DataView(h.buffer);
    let size = dv.getUint32(0);
    const type = fourcc(h, 4);
    if (!/^[a-zA-Z0-9 ]{4}$/.test(type)) return null;
    if (size === 1) size = Number(dv.getBigUint64(8));
    else if (size === 0) size = file.size - o;
    if (size < 8) return null;
    if (type === "moov") {
      if (size > 64 * 1024 * 1024) return null;
      moov = await bytes(file, o, o + size);
      break;
    }
    o += size;
  }
  if (!moov) return null;
  const info: Mp4Info = { hasVideo: false, hasAudio: false };
  const top = children(moov, 0, moov.length)[0];
  if (!top) return null;
  for (const [t, s, e] of children(moov, top[1], top[2])) {
    if (t !== "trak") continue;
    const mdia = children(moov, s, e).find((c) => c[0] === "mdia");
    if (!mdia) continue;
    const parts = children(moov, mdia[1], mdia[2]);
    const hdlr = parts.find((c) => c[0] === "hdlr");
    const handler = hdlr ? fourcc(moov, hdlr[1] + 8) : "";
    if (handler === "soun") info.hasAudio = true;
    if (handler !== "vide") continue;
    info.hasVideo = true;
    const mdhd = parts.find((c) => c[0] === "mdhd");
    const minf = parts.find((c) => c[0] === "minf");
    const stbl = minf && children(moov, minf[1], minf[2]).find((c) => c[0] === "stbl");
    const stts = stbl && children(moov, stbl[1], stbl[2]).find((c) => c[0] === "stts");
    if (!mdhd || !stts) continue;
    const dv = new DataView(moov.buffer);
    const v1 = moov[mdhd[1]] === 1;
    const timescale = dv.getUint32(mdhd[1] + (v1 ? 20 : 12));
    const n = dv.getUint32(stts[1] + 4);
    let samples = 0;
    let ticks = 0;
    for (let i = 0; i < n; i++) {
      const count = dv.getUint32(stts[1] + 8 + i * 8);
      samples += count;
      ticks += count * dv.getUint32(stts[1] + 12 + i * 8);
    }
    if (ticks > 0 && timescale > 0) info.fps = Math.round(((samples * timescale) / ticks) * 1000) / 1000;
  }
  return info;
}

/* ------------------------------------------------------------------ */
/* Writing                                                              */
/* ------------------------------------------------------------------ */

class Buf {
  private parts: Uint8Array[] = [];
  length = 0;
  u8(v: number) {
    return this.raw(Uint8Array.of(v & 255));
  }
  u16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v);
    return this.raw(b);
  }
  i16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v);
    return this.raw(b);
  }
  u24(v: number) {
    return this.raw(Uint8Array.of((v >> 16) & 255, (v >> 8) & 255, v & 255));
  }
  u32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0);
    return this.raw(b);
  }
  i32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v);
    return this.raw(b);
  }
  u64(v: number) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(v));
    return this.raw(b);
  }
  str(s: string) {
    return this.raw(new TextEncoder().encode(s));
  }
  zeros(n: number) {
    return this.raw(new Uint8Array(n));
  }
  raw(b: Uint8Array) {
    this.parts.push(b);
    this.length += b.length;
    return this;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const b = new Buf();
  b.u32(8 + payload.reduce((n, p) => n + p.length, 0)).str(type);
  for (const p of payload) b.raw(p);
  return b.bytes();
}

function fullBox(type: string, version: number, flags: number, ...payload: Uint8Array[]): Uint8Array {
  return box(type, new Buf().u8(version).u24(flags).bytes(), ...payload);
}

const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
const matrix = () => {
  const b = new Buf();
  for (const v of MATRIX) b.u32(v);
  return b.bytes();
};

interface Sample {
  size: number;
  /** In the track's timescale. */
  duration: number;
  /** Presentation minus decode time, track timescale. */
  offset: number;
  key: boolean;
  data: Uint8Array;
  /** Decode time in seconds (for interleaving). */
  dts: number;
}

interface Track {
  id: number;
  kind: "video" | "audio";
  timescale: number;
  samples: Sample[];
  /** Codec-specific sample entry box (avc1 / mp4a / Opus). */
  entry: () => Uint8Array;
  width?: number;
  height?: number;
  nextDts: number;
}

/** Where a streamed MP4 goes: written at the end, or (once, for the size) at a position. OPFS writable streams can do both. */
export interface Mp4Sink {
  write(data: Uint8Array | { type: "write"; position: number; data: Uint8Array }): Promise<void>;
}

const ftypBox = () => box("ftyp", new Buf().str("isom").u32(512).str("isom").str("iso2").str("avc1").str("mp41").bytes());
const NO_DATA = new Uint8Array(0);

export class Mp4Writer {
  private tracks: Track[] = [];
  private video?: Track;
  private audio?: Track;
  /** Streaming (video only): samples go straight to the file and only their sizes stay in memory. */
  private stream: { out: Mp4Sink; pos: number; mdatAt: number; offsets: number[] } | null = null;

  /** H.264 video. `avcC` is the encoder's decoderConfig.description. */
  addVideo(width: number, height: number, fps: number, avcC: Uint8Array) {
    const t: Track = {
      id: this.tracks.length + 1,
      kind: "video",
      timescale: 90000,
      samples: [],
      width,
      height,
      nextDts: 0,
      entry: () =>
        box(
          "avc1",
          new Buf().zeros(6).u16(1).zeros(16).u16(width).u16(height).u32(0x00480000).u32(0x00480000).u32(0).u16(1).zeros(32).u16(0x18).i16(-1).bytes(),
          box("avcC", avcC),
        ),
    };
    void fps;
    this.video = t;
    this.tracks.push(t);
  }

  /** AAC ("mp4a", AudioSpecificConfig) or Opus (OpusHead from the encoder, or null). */
  addAudio(codec: "aac" | "opus", sampleRate: number, channels: number, config: Uint8Array | null) {
    const head = new Buf().zeros(6).u16(1).zeros(8).u16(channels).u16(16).u16(0).u16(0).u32(sampleRate * 65536).bytes();
    let entry: () => Uint8Array;
    if (codec === "aac") {
      const asc = config && config.length ? config : defaultAsc(sampleRate, channels);
      const dsi = descr(0x05, asc);
      const dcd = descr(0x04, new Buf().u8(0x40).u8(0x15).u24(0).u32(192000).u32(192000).raw(dsi).bytes());
      const sl = descr(0x06, Uint8Array.of(0x02));
      const es = descr(0x03, new Buf().u16(1).u8(0).raw(dcd).raw(sl).bytes());
      entry = () => box("mp4a", head, fullBox("esds", 0, 0, es));
    } else {
      let preSkip = 312;
      if (config && config.length >= 19 && fourcc(config, 0) === "Opus") preSkip = config[10] | (config[11] << 8);
      const dops = new Buf().u8(0).u8(channels).u16(preSkip).u32(sampleRate).i16(0).u8(0).bytes();
      entry = () => box("Opus", head, box("dOps", dops));
    }
    this.audio = { id: this.tracks.length + 1, kind: "audio", timescale: sampleRate, samples: [], nextDts: 0, entry };
    this.tracks.push(this.audio);
  }

  /** Video chunks must arrive in decode order. `pts`/`duration` in microseconds. */
  addVideoChunk(data: Uint8Array, ptsUs: number, durationUs: number, key: boolean) {
    const t = this.video!;
    const dur = Math.max(1, Math.round((durationUs * t.timescale) / 1e6));
    const dts = t.nextDts;
    t.nextDts += dur;
    t.samples.push({ size: data.length, duration: dur, offset: Math.round((ptsUs * t.timescale) / 1e6) - dts, key, data, dts: dts / t.timescale });
  }

  addAudioChunk(data: Uint8Array, durationUs: number) {
    const t = this.audio!;
    const dur = Math.max(1, Math.round((durationUs * t.timescale) / 1e6));
    const dts = t.nextDts;
    t.nextDts += dur;
    t.samples.push({ size: data.length, duration: dur, offset: 0, key: true, data, dts: dts / t.timescale });
  }

  /**
   * Streams a video-only file: the pictures are written as they come and the index goes last, so a
   * long video never has to fit in memory (used for the ready copies). Call before adding samples.
   */
  async startStream(out: Mp4Sink) {
    const ftyp = ftypBox();
    await out.write(ftyp);
    // A 64-bit "mdat" header whose size is filled in by finishStream.
    await out.write(new Buf().u32(1).str("mdat").u64(0).bytes());
    this.stream = { out, pos: ftyp.length + 16, mdatAt: ftyp.length, offsets: [] };
  }

  /** Like addVideoChunk, but written to the stream straight away. */
  async addVideoChunkStreamed(data: Uint8Array, ptsUs: number, durationUs: number, key: boolean) {
    const st = this.stream;
    if (!st) throw new Error("startStream first");
    this.addVideoChunk(data, ptsUs, durationUs, key);
    this.video!.samples[this.video!.samples.length - 1].data = NO_DATA;
    st.offsets.push(st.pos);
    await st.out.write(data);
    st.pos += data.length;
  }

  /** Writes the index after the pictures and fills in their size. Returns the file size in bytes. */
  async finishStream(): Promise<number> {
    const st = this.stream;
    const t = this.video;
    if (!st || !t) throw new Error("Nothing was streamed");
    const chunks = t.samples.map((s) => ({ track: t, samples: [s], start: s.dts }));
    const offsets = new Map<unknown, number>(chunks.map((c, i) => [c, st.offsets[i]]));
    const moov = this.moov(chunks, offsets);
    await st.out.write(moov);
    await st.out.write({ type: "write", position: st.mdatAt + 8, data: new Buf().u64(st.pos - st.mdatAt).bytes() });
    return st.pos + moov.length;
  }

  /** Write the finished file. Returns its size in bytes. */
  async finish(out: { write(data: Uint8Array): Promise<void> }): Promise<number> {
    // Interleave in ~0.5 s chunks so players never have to jump far between tracks.
    type Chunk = { track: Track; samples: Sample[]; start: number };
    const chunks: Chunk[] = [];
    for (const t of this.tracks) {
      let cur: Chunk | null = null;
      for (const s of t.samples) {
        if (!cur || s.dts - cur.start >= 0.5) {
          cur = { track: t, samples: [], start: s.dts };
          chunks.push(cur);
        }
        cur.samples.push(s);
      }
    }
    chunks.sort((a, b) => a.start - b.start || a.track.id - b.track.id);

    const ftyp = ftypBox();
    // The index size doesn't depend on the offsets (co64 is fixed width), so build it twice.
    const draft = this.moov(chunks, new Map());
    const mdatStart = ftyp.length + draft.length;
    const offsets = new Map<Chunk, number>();
    let pos = mdatStart + 16;
    for (const c of chunks) {
      offsets.set(c, pos);
      for (const s of c.samples) pos += s.size;
    }
    const moov = this.moov(chunks, offsets);
    if (moov.length !== draft.length) throw new Error("MP4 index size changed");
    await out.write(ftyp);
    await out.write(moov);
    await out.write(new Buf().u32(1).str("mdat").u64(pos - mdatStart).bytes());
    // Write in ~2 MB batches.
    let batch: Uint8Array[] = [];
    let batchBytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const b = new Uint8Array(batchBytes);
      let o = 0;
      for (const p of batch) {
        b.set(p, o);
        o += p.length;
      }
      await out.write(b);
      batch = [];
      batchBytes = 0;
    };
    for (const c of chunks)
      for (const s of c.samples) {
        batch.push(s.data);
        batchBytes += s.size;
        if (batchBytes > 2 * 1024 * 1024) await flush();
      }
    await flush();
    return pos;
  }

  private moov(chunks: { track: Track; samples: Sample[] }[], offsets: Map<unknown, number>): Uint8Array {
    const MOVIE_SCALE = 1000;
    const durOf = (t: Track) => t.samples.reduce((n, s) => n + s.duration, 0);
    const movieDur = Math.max(0, ...this.tracks.map((t) => Math.round((durOf(t) / t.timescale) * MOVIE_SCALE)));
    const mvhd = fullBox(
      "mvhd",
      0,
      0,
      new Buf().u32(0).u32(0).u32(MOVIE_SCALE).u32(movieDur).u32(0x00010000).u16(0x0100).zeros(10).raw(matrix()).zeros(24).u32(this.tracks.length + 1).bytes(),
    );
    const traks = this.tracks.map((t) => {
      const tchunks = chunks.filter((c) => c.track === t);
      const dur = durOf(t);
      const tkhd = fullBox(
        "tkhd",
        0,
        3,
        new Buf()
          .u32(0)
          .u32(0)
          .u32(t.id)
          .u32(0)
          .u32(Math.round((dur / t.timescale) * MOVIE_SCALE))
          .zeros(8)
          .u16(0)
          .u16(t.kind === "audio" ? 1 : 0)
          .u16(t.kind === "audio" ? 0x0100 : 0)
          .u16(0)
          .raw(matrix())
          .u32((t.width ?? 0) * 65536)
          .u32((t.height ?? 0) * 65536)
          .bytes(),
      );
      const mdhd = fullBox("mdhd", 0, 0, new Buf().u32(0).u32(0).u32(t.timescale).u32(dur).u16(0x55c4).u16(0).bytes());
      const hdlr = fullBox("hdlr", 0, 0, new Buf().u32(0).str(t.kind === "video" ? "vide" : "soun").zeros(12).str(t.kind === "video" ? "VideoHandler" : "SoundHandler").u8(0).bytes());
      const xmhd = t.kind === "video" ? fullBox("vmhd", 0, 1, new Buf().zeros(8).bytes()) : fullBox("smhd", 0, 0, new Buf().zeros(4).bytes());
      const dinf = box("dinf", fullBox("dref", 0, 0, new Buf().u32(1).bytes(), fullBox("url ", 0, 1)));

      const stsd = fullBox("stsd", 0, 0, new Buf().u32(1).bytes(), t.entry());
      // stts: run-length of sample durations
      const stts = new Buf();
      const runs: [number, number][] = [];
      for (const s of t.samples) {
        const last = runs[runs.length - 1];
        if (last && last[1] === s.duration) last[0]++;
        else runs.push([1, s.duration]);
      }
      stts.u32(runs.length);
      for (const [n, d] of runs) stts.u32(n).u32(d);
      const boxes: Uint8Array[] = [stsd, fullBox("stts", 0, 0, stts.bytes())];
      if (t.kind === "video" && t.samples.some((s) => !s.key)) {
        const keys = t.samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
        const b = new Buf().u32(keys.length);
        for (const k of keys) b.u32(k);
        boxes.push(fullBox("stss", 0, 0, b.bytes()));
      }
      if (t.samples.some((s) => s.offset !== 0)) {
        const b = new Buf();
        const cr: [number, number][] = [];
        for (const s of t.samples) {
          const last = cr[cr.length - 1];
          if (last && last[1] === s.offset) last[0]++;
          else cr.push([1, s.offset]);
        }
        b.u32(cr.length);
        for (const [n, off] of cr) b.u32(n).i32(off);
        boxes.push(fullBox("ctts", 1, 0, b.bytes()));
      }
      // stsc: samples per chunk, run-length
      const stsc = new Buf();
      const sr: [number, number][] = [];
      tchunks.forEach((c, i) => {
        const last = sr[sr.length - 1];
        if (!last || last[1] !== c.samples.length) sr.push([i + 1, c.samples.length]);
      });
      stsc.u32(sr.length);
      for (const [first, n] of sr) stsc.u32(first).u32(n).u32(1);
      boxes.push(fullBox("stsc", 0, 0, stsc.bytes()));
      const stsz = new Buf().u32(0).u32(t.samples.length);
      for (const s of t.samples) stsz.u32(s.size);
      boxes.push(fullBox("stsz", 0, 0, stsz.bytes()));
      const co64 = new Buf().u32(tchunks.length);
      for (const c of tchunks) co64.u64(offsets.get(c) ?? 0);
      boxes.push(fullBox("co64", 0, 0, co64.bytes()));

      const stbl = box("stbl", ...boxes);
      return box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", xmhd, dinf, stbl)));
    });
    return box("moov", mvhd, ...traks);
  }
}

/** MPEG-4 descriptor with a one-byte length. */
function descr(tag: number, payload: Uint8Array): Uint8Array {
  if (payload.length > 127) throw new Error("descriptor too long");
  return new Buf().u8(tag).u8(payload.length).raw(payload).bytes();
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function defaultAsc(sampleRate: number, channels: number): Uint8Array {
  const idx = Math.max(0, AAC_RATES.indexOf(sampleRate));
  // AAC-LC (2), 4-bit rate index, 4-bit channel config, 3 zero bits.
  return Uint8Array.of((2 << 3) | (idx >> 1), ((idx & 1) << 7) | (channels << 3));
}
