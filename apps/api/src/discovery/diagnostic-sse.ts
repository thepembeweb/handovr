export const streamingLimits = {
  streamBytes: 4 * 1024 * 1024,
  eventBytes: 256 * 1024,
  pendingBytes: 512 * 1024,
  events: 4096,
  finalResponseBytes: 128 * 1024,
  observations: 15,
} as const;

type FramingFailure = "stream_framing" | "stream_limit";
export class StreamFramingError extends Error {
  constructor(readonly category: FramingFailure) {
    super(category);
  }
}

type Frame = { name: string; data: string };

// Split on ASCII line endings before decoding. CR and LF cannot occur inside
// a UTF-8 code point. Only one bounded SSE block is retained between chunks.
export class DiagnosticSse {
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  private skipLf = false;
  private line = "";
  private pending = 0;
  private name = "";
  private dataLines: string[] = [];
  private dataBytes = 0;
  private totalBytes = 0;
  private eventCount = 0;

  private decode(bytes?: Uint8Array) {
    try {
      return this.decoder.decode(bytes, { stream: bytes !== undefined });
    } catch {
      throw new StreamFramingError("stream_framing");
    }
  }

  private append(bytes: Uint8Array) {
    this.pending += bytes.byteLength;
    if (this.pending > streamingLimits.pendingBytes)
      throw new StreamFramingError("stream_limit");
    this.line += this.decode(bytes);
  }

  private endLine(): Frame | undefined {
    if (!this.line) {
      const frame = this.dataLines.length
        ? { name: this.name, data: this.dataLines.join("\n") }
        : undefined;
      this.pending = 0;
      this.name = "";
      this.dataLines = [];
      this.dataBytes = 0;
      if (frame && ++this.eventCount > streamingLimits.events)
        throw new StreamFramingError("stream_limit");
      return frame;
    }

    const colon = this.line.indexOf(":");
    const field = colon < 0 ? this.line : this.line.slice(0, colon);
    let value = colon < 0 ? "" : this.line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    this.line = "";

    if (field === "event") this.name = value;
    if (field === "data") {
      this.dataBytes +=
        Buffer.byteLength(value) + Number(this.dataLines.length > 0);
      if (this.dataBytes > streamingLimits.eventBytes)
        throw new StreamFramingError("stream_limit");
      this.dataLines.push(value);
    }
    // Comments, id, retry and unknown fields have no application effect.
    return undefined;
  }

  *push(chunk: Uint8Array) {
    const length = Math.min(
      chunk.byteLength,
      streamingLimits.streamBytes - this.totalBytes,
    );
    this.totalBytes += length;
    let start = 0;
    for (let index = 0; index < length; index++) {
      const byte = chunk[index];
      if (this.skipLf) {
        this.skipLf = false;
        if (byte === 10) {
          start = index + 1;
          continue;
        }
      }
      if (byte !== 10 && byte !== 13) continue;
      this.append(chunk.subarray(start, index + 1));
      // Decoding through the line ending detects truncated code points.
      this.line = this.line.slice(0, -1);
      const frame = this.endLine();
      this.skipLf = byte === 13;
      start = index + 1;
      if (frame) yield frame;
    }
    if (start < length) this.append(chunk.subarray(start, length));
    if (length < chunk.byteLength) throw new StreamFramingError("stream_limit");
  }

  finish() {
    this.decode();
    // An unterminated data field or block never dispatches an SSE event.
    // Treat trailing partial framing as a failed diagnostic.
    if (this.line || this.dataLines.length || this.name)
      throw new StreamFramingError("stream_framing");
  }
}
