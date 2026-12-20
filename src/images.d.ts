import { LimitReached, TechnasError } from "./whatsapp.js";
import { ImageProvider } from "./names.js";

export { LimitReached, TechnasError, ImageProvider };
export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

export type ImageProviderName = (typeof ImageProvider)[keyof typeof ImageProvider];

export interface ImageRequest {
  /** Describe what you want to SEE: a negative instruction ("no bicycle") makes the thing appear. */
  prompt: string;
  /** 256 to 1536; width × height at most 1024 × 1024. Default 1024. */
  width?: number;
  height?: number;
  /** 1 to 8, default 4: more steps, more detail, slower. */
  steps?: number;
  /** The same seed and prompt give the same image. */
  seed?: number;
  /** Default `ImageProvider.FLUX`, today the only one. */
  provider?: ImageProviderName | string;
}

export interface Image {
  /** Expires within minutes: `save` or `download` right away. Not enumerable (kept out of logs). */
  readonly url: string;
  readonly id: string;
  readonly provider: string;
  readonly model: string;
  readonly width: number;
  readonly height: number;
  readonly steps: number;
  readonly seed: number | null;
  /** AI credits charged. Credits are not money. */
  readonly creditsCharged: number;
  download(): Promise<Uint8Array>;
  save(path: string): Promise<string>;
}

export interface ImageProviderInfo {
  readonly provider: string;
  readonly model: string;
  /** True when your environment may use it (the Technas Console sets the list). */
  readonly enabled: boolean;
  readonly creditsPerImage1024: number;
}

export interface ImageProviders {
  readonly providers: readonly ImageProviderInfo[];
  readonly default: string | null;
  readonly imagesPerDay: number;
  readonly enabled: readonly string[];
}

export interface TechnasImages {
  generate(request: ImageRequest): Promise<Image>;
  providers(): Promise<ImageProviders>;
}

export declare function createTechnasImages(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): TechnasImages;
