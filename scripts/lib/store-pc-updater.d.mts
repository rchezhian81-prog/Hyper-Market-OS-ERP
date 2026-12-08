// Types for scripts/lib/store-pc-updater.mjs (the store PC's updater — CR-01 step 3d).
import type { Deps } from './store-computer.mjs';

export declare const UPDATER_TASK: string;
export declare const INSTALL_TASK: string;
export declare const UPDATER_EVERY_MINUTES: number;
export declare const REQUEST_MAX_AGE_MS: number;
export declare const REQUEST_FILE: 'update-request.json';
export declare const REQUEST_KIND: 'sre-store-pc-update-request-v1';
export declare const UPDATES_DIR: 'updates';
export declare const OUTCOME_LOG: 'update-outcomes.log';
export declare const PROGRESS_FILE: 'update-progress.json';
export declare const PROGRESS_KIND: 'sre-store-pc-update-progress-v1';
export declare const UPDATER_MARK: 'updater.json';
export declare const KEPT_FOLDER: string;
export declare const SYSTEM_SID: 'S-1-5-18';
export declare const SPARE_BYTES: number;
export declare const SETUP_WAIT_MS: number;
export declare const TILL_ANSWER_WAIT_MS: number;
export declare const OPEN_SHIFTS_PATH: '/update/open-shifts';

type Layout = { dataRoot: string; statusDir: string; runDir: string };
export declare function updaterPaths(deps: Deps, L: Layout): {
  app: string; keptRoot: string; keptOf(version: string): string; updatesDir: string; outcomeLog: string;
  progressFile: string; markFile: string; lock: string; nodeOf(root: string): string; toolOf(root: string): string;
};
export declare function systemTaskXml(t: { description: string; everyMinutes?: number; start?: string; command: string; args: string; workingDir: string; timeLimit: string }): string;
export declare function registerUpdater(deps: Deps, L: Layout & Record<string, unknown>): boolean;
export declare function checkRequest(r: unknown, runningVersion: string | null | undefined, now: Date): { request: Record<string, string> } | { refuse: string };
export declare function updateApiBase(deps: Pick<Deps, 'env'>): string;
export declare function applyUpdate(deps: Deps, opts?: { install?: string }): Promise<number>;

// D-172 · OB-948: going back to the previous version, the same safe way as the automatic undo.
export declare const GO_BACK_REQUEST_KIND: 'sre-store-pc-go-back-request-v1';
export declare const GO_BACK_FILE: 'go-back.json';
export declare const GO_BACK_KIND: 'sre-store-pc-go-back-v1';
/** OB-959: whether the earlier version keeps the licence as the running one does (absent when nothing earlier is kept). */
export type LicenceKept = 'kept' | 'not-kept' | 'not-in-force';
export interface GoBackState { state: 'available' | 'not-safe' | 'none'; running: string | null; previous: string | null; said: string; problems: string[]; licence?: LicenceKept }
export declare const LICENCE_CHECK_FILE: readonly string[];
export declare function licenceKeptBy(deps: Deps, target: string, app: string): { licence: LicenceKept; said: string };
export declare function licenceReducedNow(deps: Deps, L: Layout, app: string): boolean;
export declare function keptRootOf(deps: Deps, app: string): string;
export declare function installedVersion(deps: Deps, folder: string): string | undefined;
export declare function newestKeptBefore(deps: Deps, current: string, app?: string): string | undefined;
export declare function goBackState(deps: Deps, app: string): GoBackState;
export declare function writeGoBackState(deps: Deps, L: Layout, app?: string): GoBackState | undefined;
export declare function checkGoBackRequest(r: unknown, runningVersion: string | null | undefined, now: Date): { request: Record<string, string> } | { refuse: string };
