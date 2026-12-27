/**
 * The live stream of a call, read by YOUR server (not by the hosted bot): the sound of the caller and, in a video
 * call, the images of the camera, while the call is on. A bot asks for it with `bot.callStream(...)`; its
 * `bot.onCallStart` receives `call.stream` (`url`, `secret`) and gives them to your server.
 *
 *   for await (const frame of connect(url, secret)) {
 *     if (frame.type === "audio") feed(frame.pcm);
 *   }
 */
export declare const VERSION: string;
/** The type of a frame: its first byte. */
export declare const FrameType: { readonly END: 0; readonly AUDIO: 1; readonly VIDEO: 2; readonly CAMERA: 3 };
/** Bytes before the payload of a frame: the type, then the milliseconds since the call started on four bytes, big-endian. */
export declare const HEADER_BYTES: 5;
export declare const AUDIO_FORMAT: "s16le";
export declare const AUDIO_RATE: 16000;
export declare const AUDIO_CHANNELS: 1;
export declare const AUDIO_FRAME_MS: 20;
export declare const AUDIO_FRAME_BYTES: 640;
export declare const MIN_FPS: 1;
export declare const MAX_FPS: 15;
export declare const DEFAULT_FPS: 5;
/** Where Technas serves a stream: `wss://bot.technas.fr/fonctions/flux/<id>`. */
export declare const STREAM_PATH: "/fonctions/flux/";
/** The close code a reader receives when another connection to the same stream takes its place. */
export declare const REPLACED_CLOSE: 4000;
/** How long `replay` plays when nothing says it, in seconds. */
export declare const REPLAY_SECONDS: 10;
/** A small grey JPEG (64 × 48): what `replay({ video: true })` sends. */
export declare const TEST_JPEG: Buffer;

export type StreamErrorCode = "invalid_request" | "refused" | "unavailable" | "closed" | "invalid_frame";

/** What went wrong with a stream. The message never holds the secret. */
export declare class StreamError extends Error {
  constructor(code: StreamErrorCode, message: string, closeCode?: number | null);
  readonly code: StreamErrorCode;
  /** The close code of the WebSocket, when the connection was closed: 1006 when it broke without one. */
  readonly closeCode: number | null;
}
/** Technas refused the stream: it is unknown or already over, or the secret is wrong. Trying again changes nothing. */
export declare class StreamRefused extends StreamError {
  constructor(closeCode?: number | null);
}

/** 20 ms of what the caller says: signed 16-bit samples, little-endian, mono, 16,000 Hz. */
export declare class Audio {
  constructor(pcm: Uint8Array, atMs: number);
  readonly type: "audio";
  readonly pcm: Buffer;
  /** Milliseconds since the call started. */
  readonly atMs: number;
}
/** One image of the camera of the caller: a whole JPEG. */
export declare class Video {
  constructor(jpeg: Uint8Array, atMs: number);
  readonly type: "video";
  readonly jpeg: Buffer;
  readonly atMs: number;
}
/** The caller turned the camera off (`on` false) or back on (true). */
export declare class Camera {
  constructor(on: boolean, atMs: number);
  readonly type: "camera";
  readonly on: boolean;
  readonly atMs: number;
}
/** The call is over: the last frame. A reader never receives it: its loop ends. */
export declare class End {
  constructor(atMs: number);
  readonly type: "end";
  readonly atMs: number;
}
/** A frame of a type this version does not know: a newer Technas. A reader skips it. */
export declare class Unknown {
  constructor(code: number, data: Uint8Array, atMs: number);
  readonly type: "unknown";
  readonly code: number;
  readonly data: Buffer;
  readonly atMs: number;
}
export type Frame = Audio | Video | Camera | End | Unknown;

/** One binary message of the stream, as an object. No network. Throws `StreamError` (`invalid_frame`). */
export declare function decode(frame: Uint8Array | ArrayBuffer): Frame;
/** A frame as the bytes Technas sends: what `decode` reads. */
export declare function encode(frame: Frame): Buffer;

/** What the first message of a stream says. */
export interface StreamFormat {
  readonly version: number;
  readonly audio: { readonly format: string; readonly rate: number; readonly channels: number; readonly frameMs: number } | null;
  readonly video: { readonly format: string; readonly fps: number } | null;
}
export declare function parseFormat(text: string | Uint8Array): StreamFormat;
export declare function formatToWire(format: StreamFormat): { v: number; audio: { format: string; rate: number; channels: number; frame_ms: number } | null; video: { format: string; fps: number } | null };

/** A stream being read: what `connect(url, secret)` gives. */
export declare class Stream implements AsyncIterable<Audio | Video | Camera> {
  constructor(url: string, secret: string, options?: { openTimeout?: number });
  readonly url: string;
  /** What the frames carry. Known once the stream is open. */
  readonly format: StreamFormat;
  /** True once the end frame came: the call is over. */
  readonly ended: boolean;
  /** The close code of the WebSocket once it is over, else null. */
  readonly closeCode: number | null;
  /** Opens the connection and reads the format. The loop does it for you. */
  open(): Promise<this>;
  /** Leaves the stream. The call goes on. */
  close(): Promise<void>;
  [Symbol.asyncIterator](): AsyncIterableIterator<Audio | Video | Camera>;
}

/**
 * Reads the stream of a call: `url` and `secret` are those of `call.stream` (`bot.onCallStart`). The secret goes in
 * the header `Authorization: Bearer`, never in the address. `openTimeout`: milliseconds, 10000 when you set nothing.
 */
export declare function connect(url: string, secret: string, options?: { openTimeout?: number }): Stream;

/** A stream served on this machine by `replay(...)`. */
export declare class Replay {
  readonly url: string;
  readonly secret: string;
  readonly id: string;
  readonly audio: boolean;
  readonly video: boolean;
  readonly fps: number;
  readonly format: StreamFormat;
  readonly seconds: number;
  readonly connections: number;
  readonly refused: number;
  readonly reading: number;
  readonly audioFrames: number;
  readonly images: number;
  /** Resolves once a reader received the whole stream, to its end. */
  readonly finished: Promise<void>;
  /** The `stream` of a `call.start` event that offers this replay. It holds the secret. */
  toEvent(): { id: string; url: string; secret: string; audio: boolean; video: boolean; images_par_s: number };
  close(): Promise<void>;
}

/** Serves a stream on this machine, in the very format of Technas: write and test a reader without a real call. */
export declare function replay(options?: {
  /** true: silence (default). A path or the bytes of a WAV file (16-bit PCM, mono, 16,000 Hz). false: no sound. */
  audio?: boolean | string | Uint8Array | null;
  /** true: a small grey image. A path or the bytes of a JPEG. false (default): no image. */
  video?: boolean | string | Uint8Array | null;
  fps?: number;
  seconds?: number;
  /** [2, 3]: the caller turns the camera off at 2 s and back on at 3 s. */
  cameraOff?: [number, number] | null;
  host?: string;
  port?: number;
  /** 1: the pace of a call. 0: everything at once. */
  speed?: number;
}): Promise<Replay>;
