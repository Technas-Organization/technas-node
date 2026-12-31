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
export declare const FrameType: { readonly END: 0; readonly AUDIO: 1; readonly VIDEO: 2; readonly CAMERA: 3; readonly FLUSH: 4; readonly MICROPHONE: 5; readonly INTERRUPTED: 6 };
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
/** The close code of an old connection when the same reader came back on a new one. */
export declare const REPLACED_CLOSE: 4000;
/** The close code of a stream a person of the call stopped. */
export declare const STOPPED_CLOSE: 4003;
/** The close code of a stream the bot ended (`call.stream.close()`). */
export declare const CLOSED_BY_BOT_CLOSE: 4004;
/** How long `replay` plays when nothing says it, in seconds. */
export declare const REPLAY_SECONDS: 10;
/** A small grey JPEG (64 × 48): what `replay({ video: true })` sends. */
export declare const TEST_JPEG: Buffer;
/** One frame of sound your server sends: 20 ms at least (640 bytes). `stream.sendAudio` cuts a longer buffer for you. */
export declare const SEND_AUDIO_MIN_BYTES: 640;
/** One frame of sound your server sends: 100 ms at most (3,200 bytes). */
export declare const SEND_AUDIO_MAX_BYTES: 3200;
/** One image your server sends: a JPEG of 300,000 bytes at most. */
export declare const SEND_IMAGE_MAX_BYTES: 300000;
/** Images a second Technas takes from your server, at most. */
export declare const SEND_MAX_FPS: 15;
/** Seconds of sound `stream.sendAudio` lets you be ahead of the clock: past it, it waits. */
export declare const SEND_AUDIO_AHEAD: 1;

/**
 * `not_granted`: `sendAudio`, `sendVideo` or `flush` on a stream that does not take it for this call. `invalid_frame`:
 * bytes that are not a frame, or a sound or an image Technas would not take. `taken`: see `StreamTaken`. `stopped`: see `StreamStopped`.
 */
export type StreamErrorCode = "invalid_request" | "refused" | "taken" | "stopped" | "unavailable" | "closed" | "invalid_frame" | "not_granted";

/** What went wrong with a stream. The message never holds the secret. */
export declare class StreamError extends Error {
  constructor(code: StreamErrorCode, message: string, closeCode?: number | null);
  readonly code: StreamErrorCode;
  /** The close code of the WebSocket, when the connection was closed: 1006 when it broke without one. */
  readonly closeCode: number | null;
}
/** Technas refused the stream: it is unknown or already over, or the secret is wrong. Trying again changes nothing. */
export declare class StreamRefused extends StreamError {
  constructor(closeCode?: number | null, code?: StreamErrorCode, message?: string);
}
/**
 * Another client reads this stream, or already read it: the secret of `call.stream` opens it once. `code` is `"taken"`.
 * The same reader comes back with `connect(url, secret)` from the process that was reading, or with
 * `connect(url, secret, { resume: token })` from another one (`stream.resumeToken`).
 */
export declare class StreamTaken extends StreamRefused {
  constructor();
}
/** A person of the call, or your bot, stopped this stream: it stays so until the call ends. `code` is `"stopped"`. Do not try again. */
export declare class StreamStopped extends StreamRefused {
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
/**
 * The caller muted the microphone (`on` false) or opened it again (true). The current state is said to each reader
 * that connects, then one frame comes for each change. While it is muted, no `Audio` frame comes at all.
 */
export declare class Microphone {
  constructor(on: boolean, atMs: number);
  readonly type: "microphone";
  readonly on: boolean;
  readonly atMs: number;
}
/**
 * The caller cut the assistant off, by speaking over it or with a key. A moment, not a state: one frame each time,
 * never said again to a new reader, none during the announcement. The sound your server sent that was not played yet
 * is already dropped (unless the bot declared `interruptible: false`): stop sending the rest of that sentence.
 */
export declare class Interrupted {
  constructor(atMs: number);
  readonly type: "interrupted";
  /** Milliseconds since the call started. */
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
/** What `stream.flush()` sends: drop the sound sent and not played yet. Your server sends it, Technas never does. */
export declare class Flush {
  constructor(atMs: number);
  readonly type: "flush";
  /** Milliseconds since the stream opened, for information. */
  readonly atMs: number;
}
export type Frame = Audio | Video | Camera | Microphone | Interrupted | End | Flush | Unknown;

/** One binary message of the stream, as an object. No network. Throws `StreamError` (`invalid_frame`). */
export declare function decode(frame: Uint8Array | ArrayBuffer): Frame;
/** A frame as the bytes Technas sends: what `decode` reads. */
export declare function encode(frame: Frame): Buffer;

/** What the first message of a stream says. */
export interface StreamFormat {
  readonly version: number;
  readonly audio: { readonly format: string; readonly rate: number; readonly channels: number; readonly frameMs: number } | null;
  readonly video: { readonly format: string; readonly fps: number } | null;
  /**
   * What your server may send on this stream: null for what it may not. Both null when the first message says
   * nothing of it (a bot that did not declare `sendAudio` nor `sendVideo`).
   */
  readonly send: {
    readonly audio: { readonly format: string; readonly rate: number; readonly channels: number; readonly frameMs: number } | null;
    readonly video: { readonly format: string; readonly maxFps: number } | null;
  };
  /** What lets the same reader come back after a cut (`stream.resumeToken`), else null. A secret, never listed nor printed: never log it. */
  readonly resume?: string | null;
}
export declare function parseFormat(text: string | Uint8Array): StreamFormat;
export declare function formatToWire(format: StreamFormat): { v: number; audio: { format: string; rate: number; channels: number; frame_ms: number } | null; video: { format: string; fps: number } | null;
  send?: { audio: { format: string; rate: number; channels: number; frame_ms: number } | null; video: { format: string; max_fps: number } | null } };

/** A stream being read: what `connect(url, secret)` gives. */
export declare class Stream implements AsyncIterable<Audio | Video | Camera | Microphone | Interrupted> {
  constructor(url: string, secret: string, options?: { openTimeout?: number; resume?: string | null });
  readonly url: string;
  /** What the frames carry. Known once the stream is open. */
  readonly format: StreamFormat;
  /** True once the end frame came: the call is over. */
  readonly ended: boolean;
  /** True once a person of the call, or your bot, stopped the stream: the loop ends, connecting again throws `StreamStopped`. */
  readonly stopped: boolean;
  /** Who stopped it, or null. */
  readonly stoppedBy: "person" | "bot" | null;
  /**
   * What opens this stream again after a cut, from ANOTHER process: `connect(url, secret, { resume: token })`. In the
   * same process there is nothing to do. A secret, for the time of the call: never log it. Null before the stream is open.
   */
  readonly resumeToken: string | null;
  /** The close code of the WebSocket once it is over, else null. */
  readonly closeCode: number | null;
  /** Opens the connection and reads the format. The loop does it for you. */
  open(): Promise<this>;
  /** Leaves the stream. The call goes on. */
  close(): Promise<void>;
  /**
   * Sends sound into the call, played as the voice of the assistant: 16-bit signed PCM, little-endian, mono,
   * 16,000 Hz, 640 bytes (20 ms) at least, an even number of bytes, as long as you like. A longer buffer is cut in
   * frames of 20 ms and sent at the pace of a call, one second ahead at most. One `sendAudio` at a time. The very
   * first frames can be lost, and the sound stops when the caller cuts in. Throws `StreamError`: `not_granted`,
   * `invalid_frame` (nothing was sent), `closed`.
   */
  sendAudio(pcm: Uint8Array | ArrayBuffer): Promise<void>;
  /**
   * Sends one image into the call, shown as the video of the assistant: one whole JPEG (it starts with FF D8),
   * 300,000 bytes at most, 15 a second at most. Throws `StreamError`: `not_granted`, `invalid_frame` (nothing was
   * sent), `closed`.
   */
  sendVideo(jpeg: Uint8Array | ArrayBuffer): Promise<void>;
  /**
   * Drops the sound sent and not played yet, when the caller cuts in. It stops a `sendAudio` in progress; sound sent
   * right before a flush may never be played. Throws `StreamError` (`not_granted`) on a stream that takes no sound.
   */
  flush(): Promise<void>;
  [Symbol.asyncIterator](): AsyncIterableIterator<Audio | Video | Camera | Microphone | Interrupted>;
}

/**
 * Reads the stream of a call: `url` and `secret` are those of `call.stream` (`bot.onCallStart`). The secret goes in
 * the header `Authorization: Bearer`, never in the address. `openTimeout`: milliseconds, 10000 when you set nothing.
 *
 * One client per call: the first keeps the place, another one that shows the secret is refused (`StreamTaken`), even after
 * the first left. After a cut, connect again from the same process: the resume token is kept for you. From another
 * process, give `resume` (`stream.resumeToken`). A stream that was stopped throws `StreamStopped`.
 */
export declare function connect(url: string, secret: string, options?: { openTimeout?: number; resume?: string | null }): Stream;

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
  /** True when this replay takes the sound, the images, a reader sends. */
  readonly sendAudio: boolean;
  readonly sendVideo: boolean;
  /** What readers SENT and Technas would take: frames of sound, their length in seconds, images, flushes. */
  readonly receivedAudioFrames: number;
  readonly receivedAudioSeconds: number;
  readonly receivedImages: number;
  readonly receivedFlushes: number;
  /** Messages Technas would ignore: what this stream does not take, a sound or an image out of bounds, a text, an unknown type. */
  readonly receivedIgnored: number;
  /** Sound and images sent too fast, that Technas would drop. */
  readonly receivedDropped: number;
  /** Resolves once a reader received the whole stream, to its end. */
  readonly finished: Promise<void>;
  /** The `stream` of a `call.start` event that offers this replay. It holds the secret. */
  toEvent(): { id: string; url: string; secret: string; audio: boolean; video: boolean; images_par_s: number; send?: { audio: boolean; video: boolean } };
  /** True once `stop()` was called. */
  readonly stopped: boolean;
  /** A person of the call stops the stream (`{ byBot: true }`: your bot does): the reader leaves, nobody returns. */
  stop(options?: { byBot?: boolean }): Promise<void>;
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
  /** [2, 3]: the caller mutes the microphone at 2 s and opens it again at 3 s; no sound is sent in between. Goes with `audio`. */
  microphoneOff?: [number, number] | null;
  /** 2: the caller cuts the assistant off at 2 s (an `Interrupted` frame); [1, 2.5]: at 1 s and at 2.5 s. With or without sound. */
  interruptedAt?: number | readonly number[] | null;
  host?: string;
  port?: number;
  /** 1: the pace of a call. 0: everything at once. */
  speed?: number;
  /** true: the replay takes and counts the sound a reader sends (`played.receivedAudioFrames`, `played.receivedFlushes`). */
  sendAudio?: boolean;
  /** true: the replay takes and counts the images a reader sends (`played.receivedImages`). */
  sendVideo?: boolean;
}): Promise<Replay>;
