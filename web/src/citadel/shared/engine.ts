// Contract between a world renderer (3D or Pixel) and the React HUD. A world owns its canvas, scene,
// heroes, camera, audio and the replay of a debate; everything the owner reads or clicks in the panels
// is React. Worlds push view-models out through these callbacks and never render panels themselves.
import type { TeamBarVM, VerdictVM } from './director.ts';
import type { CitadelData, CClarification, CWorkflow } from './types.ts';

/** Something the owner can click in the world. */
export type PickTarget =
  | { kind: 'building'; id: string } // one of BUILDINGS (b01…b20)
  | { kind: 'guild'; templateId: string } // a guild hall (B5) of a specific panel
  | { kind: 'trophy'; workflowId: string } // a trophy chest (B4)
  | { kind: 'machine'; providerId: string } // a smithy (B17) of a specific machine
  | { kind: 'hero'; agentId: string };

export interface RosterRow {
  agentId: string;
  name: string;
  color: string;
  className: string; // e.g. "KNIGHT", "☠ BONE KNIGHT"
  role: string;
  /** The agent's real sign-off score this replay (0–100), or null = no vote yet (bar hidden/empty). */
  score: number | null;
}

export interface QuestVM extends TeamBarVM {
  workflowId: string;
  kicker: string; // e.g. "REPLAY · FINISHED"
  title: string;
  roundLine: string;
  /** Who measured the numbers shown, e.g. "Measured by: Laya referee". */
  src: string;
  chip: 'pending' | 'ok' | 'warn' | 'fail';
  live: boolean;
  paused: boolean;
  speed: number;
}

export interface DialogueVM {
  /** speakerLine(): "Laguna · Knight · ran on poolside/laguna-s-2.1" */
  speaker: string;
  color: string;
  /** Text typed out so far (the world types it at 46 chars/s). */
  text: string;
}

export interface HoverVM {
  title: string; // "Harbour · Published APIs"
  sub: string; // one live status line
  was: string; // old-UI features
  x: number; // viewport px (the HUD offsets and clamps the card)
  y: number;
}

export interface EngineCallbacks {
  onProgress(pct: number, text: string): void;
  onReady(): void;
  onError(message: string): void;
  onRoster(rows: RosterRow[]): void;
  onQuest(vm: QuestVM | null): void;
  onDialogue(vm: DialogueVM | null): void;
  onNarrate(text: string, color?: string): void;
  onVerdict(vm: VerdictVM | null): void;
  /** Agents asked the owner something after a round; the replay waits until `resume()`. */
  onNeeds(n: { workflowId: string; clarification: CClarification; who: string } | null): void;
  onHover(h: HoverVM | null): void;
  onPick(t: PickTarget): void;
  /** Graphics tier / internal resolution label for the top bar, e.g. "AUTO · HIGH" or "701×437". */
  onTier(label: string): void;
}

export interface EngineOptions {
  /** 3D only: camera composition. */
  view?: 'tower' | 'realm';
  sound: boolean;
  legend: boolean;
  /** Base URL of vendored 3D models (scripts/fetch-citadel-assets.sh). */
  modelBase: string;
}

export interface CitadelEngine {
  /** Feed (or refresh) live data. Safe to call repeatedly; the world updates in place. */
  setData(D: CitadelData): void;
  setView(v: 'tower' | 'realm'): void;
  setSound(on: boolean): void;
  setLegend(on: boolean): void;
  /** Replay a finished (or partial) debate in the arena, under the director's honesty rules. */
  replay(d: CWorkflow, note?: string): void;
  pause(on: boolean): void;
  setSpeed(x: 1 | 2): void;
  /** Skip the current speech. */
  next(): void;
  /** End the replay; heroes walk home. */
  end(): void;
  /** Continue after the owner answered or skipped a clarification. */
  resume(): void;
  /** Fly the camera to something (from the roster, list view or a command). */
  focus(t: PickTarget): void;
  /** First user gesture: browsers only allow audio after one. */
  unlockAudio(): void;
  dispose(): void;
}

export type CreateEngine = (
  stage: HTMLElement,
  labels: HTMLElement,
  cb: EngineCallbacks,
  opts: EngineOptions,
) => Promise<CitadelEngine>;
