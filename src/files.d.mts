// `technas/files`: the files a hosted bot makes, kept by Technas for a few days. See files.mjs.
//
//   import { FileType } from "technas/files";
//   const link = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 });
//   return Reply.audio(link);
//
// In your tests: bot.testFiles (a MemoryFiles, the same refusals).

/** 5 MB. */
export declare const MAX_FILE_BYTES: number;
/** 7 days. */
export declare const MAX_TTL_DAYS: number;
/** 3 days. */
export declare const DEFAULT_TTL_DAYS: number;

/** What a bot may keep. */
export declare const FileType: {
  readonly MP3: "audio/mpeg";
  readonly OGG: "audio/ogg";
  readonly PNG: "image/png";
  readonly JPEG: "image/jpeg";
};
export type FileType = (typeof FileType)[keyof typeof FileType];

export type FileErrorCode = "file_error" | "invalid_request" | "file_too_large" | "unsupported_type" | "quota_exceeded" | "no_credits"
  | "unavailable" | "timeout" | "not_available" | "unauthorized" | "not_found" | (string & {});

/** Something Technas refused or could not do with a file. `code` is stable, the message says why. */
export declare class FileError extends Error {
  static readonly code: FileErrorCode;
  readonly code: FileErrorCode;
  constructor(message: string, code?: FileErrorCode | null);
}
/** The file is heavier than 5 MB. */
export declare class FileTooLarge extends FileError {}
/** The type is not a `FileType`, or the content is not a file of that type. */
export declare class UnsupportedFileType extends FileError {}
/** The bot kept all the files of its day. Tomorrow it can again. */
export declare class FileQuotaExceeded extends FileError {}
/** The account has not enough AI credits to keep this file. Nothing was kept. */
export declare class NoCreditsForFile extends FileError {}
/** Technas could not keep the file for now: try again. */
export declare class FilesUnavailable extends FileError {}
/** `ctx.media` is not offered here: outside a turn of a hosted bot, or where Technas has not opened it. */
export declare class FilesNotAvailable extends FileError {}

/**
 * The https link of a kept file. It IS the address: give it to `Reply.audio(link)`. `link.url` is the plain string.
 * The link opens the file without a key: never write it in a log.
 */
export declare class StoredFile extends String {
  constructor(url: string, more?: { expiresAt?: Date | null; size?: number; contentType?: string; creditsCharged?: number });
  /** The address, a plain string. */
  get url(): string;
  /** When the file and its link are gone, or null when Technas did not say. */
  readonly expiresAt: Date | null;
  /** Bytes. */
  readonly size: number;
  readonly contentType: string;
  /** The AI credits this file cost. */
  readonly creditsCharged: number;
}

export interface PutOptions {
  /** A `FileType`: what the bytes really are (checked). */
  contentType: FileType | (string & {});
  /** 1 to 7 days, 3 when left out. */
  ttlDays?: number;
}

/** `ctx.media`: keeps the files the bot makes. */
export declare class Files {
  /** @internal */
  constructor(send: (bytes: Uint8Array, contentType: string, ttlDays: number) => Promise<object>);
  /** Keep a file the bot made (5 MB at most) and get its https link. Charged in AI credits (`link.creditsCharged`). */
  put(data: Uint8Array | ArrayBuffer | ArrayBufferView, options: PutOptions): Promise<StoredFile>;
}

/** The same `ctx.media`, in memory, for your tests: same refusals, no network, no credits. */
export declare class MemoryFiles extends Files {
  constructor(options?: { creditsPerMb?: number; now?: number | null });
  /** What the turns kept, in order. */
  readonly stored: StoredFile[];
  /** What a file costs here, per started MB: 2. */
  creditsPerMb: number;
  /** The clock, in seconds since 1970; null follows the real time. */
  now: number | null;
  /** The bytes kept under this link. */
  dataOf(link: StoredFile | string): Uint8Array;
  /** Forget every file. */
  clear(): void;
}

/** @internal */
export declare function filesFromContext(access: unknown): Files;
