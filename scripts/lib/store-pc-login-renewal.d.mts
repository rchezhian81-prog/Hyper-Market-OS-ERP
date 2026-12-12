// Types for scripts/lib/store-pc-login-renewal.mjs (D-206 option A · OB-989: the store computer renews its own login).
import type { Deps } from './store-computer.mjs';

export declare const RENEW_BEFORE_DAYS: number;
export declare const LOGIN_RENEW_REQUEST_FILE: 'login-renew-request.json';
export declare const LOGIN_RENEW_REQUEST_KIND: 'sre-store-pc-login-renew-request-v1';
export declare const LOGIN_REQUEST_MAX_AGE_MS: number;
export declare const LOGIN_STATUS_FILE: 'store-login.json';
export declare const LOGIN_STATUS_KIND: 'sre-store-pc-login-v1';
export declare const LOGIN_LOG: 'login-renewals.log';
export declare const LOGIN_REQUESTS_DIR: 'login-renewals';
export interface LoginClaims { readonly exp: number; readonly [claim: string]: unknown }
export declare function loginClaims(token: string | undefined): LoginClaims | undefined;
export declare function checkLoginRequest(r: unknown, now: Date): { request: Record<string, unknown>; refuse?: undefined } | { refuse: string; request?: undefined };
export declare function renewStoreLogin(deps: Deps, L: unknown): Promise<'not-connected' | 'valid' | 'waiting' | 'renewed' | 'refused' | 'problem'>;
