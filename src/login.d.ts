/** Connect this machine with the code of the Console: `technas login <code>`. Node only. */
export declare const DEFAULT_BASE_URL: string;
export declare const SECRET_ENVS: readonly ["TECHNAS_SECRET", "TECHNAS_PAY_SECRET"];
export declare const CONFIG_DIR_ENV: "TECHNAS_CONFIG_DIR";
export declare const CODE_DIGITS: 12;
export declare const SecretSource: { readonly ENVIRONMENT: "environment"; readonly LOGIN: "login"; readonly NONE: "none" };
export type SecretSource = (typeof SecretSource)[keyof typeof SecretSource];
export type Env = Record<string, string | undefined>;

export type LoginErrorCode = "invalid_code" | "rate_limited" | "too_many_codes" | "key_unrestricted" | "unreachable" | "unavailable"
  | "key_not_found" | "last_live_key" | "not_a_login_key" | "invalid_secret" | (string & {});

export declare class LoginError extends Error {
  readonly code: LoginErrorCode;
  readonly status: number;
  constructor(code: LoginErrorCode, message: string, status?: number);
}

export interface OpenOptions {
  /** The name of this machine in the Console (default: its host name). */
  device?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  env?: Env;
  /** false: return the session without writing the file. */
  keep?: boolean;
}

export declare class Session {
  readonly app: string;
  readonly account: string;
  readonly device: string;
  readonly keyId: string;
  readonly openedAt: number;
  readonly testMode: boolean;
  readonly mode: "test" | "live";
  /** The key of this machine. Never print it. */
  readonly secret: string;
  /** The session kept by `technas login`, or null. */
  static current(env?: Env): Session | null;
  /** Exchange the code of the Console for a key of this machine. The code works once. */
  static open(code: string, options?: OpenOptions): Promise<Session>;
  /** Revoke the key of this machine at Technas, then forget it here. */
  static close(options?: Pick<OpenOptions, "baseUrl" | "fetch" | "env">): Promise<Session | null>;
  static forget(env?: Env): boolean;
  save(env?: Env): string;
}

export declare function credentialsPath(env?: Env): string;
export declare function cleanCode(typed: string): string;
export declare function deviceName(): string;
export declare function secretSource(env?: Env): SecretSource;
export declare function resolveSecret(env?: Env): string | undefined;
