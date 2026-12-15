/**
 * "Try what's new" projects. Every version (beta or full release) has one project on the start screen where each new thing sits
 * in its own frame on the node graph, ready to try, with short steps beside it. For a beta it is "Test this beta" (try each one,
 * mark it Works / Broken, send the results); for a full release it is "What's new in <version>" (the same tries, every beta of
 * that release together).
 *
 * The tries are written by hand for each version (src/io/whats-new/tries/), next to the CHANGELOG section. A CI check fails when
 * package.json carries a version with no tries, so no beta ships without its test project.
 *
 * OPENING THE PROJECT RUNS NOTHING. The graph holds one try at a time (plus one Output), so a big project never freezes the app.
 * Only the try being looked at (the Output the viewer shows) may run. So in a try: a live source (Microphone, Camera In, Screen Capture,
 * Phone Camera, Stream In, Browser Source, ...) gets `off: true` and its steps start with switching it on (the bypass button on the
 * node's header, or select it and press B); an Image Out starts with the "enabled" setting off; nothing may be pulled by an
 * output-like node that is on. whats-new.test.ts enforces it.
 */
import type { ProjectSettings } from '../../engine/types';

/** One node in a try's graph. Ids are local to the try (the project builder prefixes them). Same shape as the templates' Spec. */
export interface TrySpec {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  label?: string;
  /** Fixed spot [x, y] inside the frame instead of the automatic left-to-right layout. */
  at?: [number, number];
  /** Start switched off (the node's bypass switch, shown on its header). Required for live sources (microphone, camera, screen ...): see Try. */
  off?: boolean;
}

/** Where a try can be done. Absent = everywhere (browser, phone, desktop app). */
export type TryWhere = 'desktop-app' | 'computer' | 'phone' | 'chrome-or-desktop-app';

export interface Try {
  /** Stable id, never reused: '<short version>-<slug>', for example 'b9-feedback-live-trail'. Results are remembered by it. */
  id: string;
  /** The version the change arrived in, exactly as in package.json / CHANGELOG ('0.80.0-beta.9'). */
  version: string;
  /** Short plain title, no jargon, at most ~40 characters ("Live trail on Feedback"). */
  title: string;
  /** What to do, one action per step, plain words. 1 to 5 steps. Name buttons and settings exactly as the app shows them. */
  steps: string[];
  /** "You should see": what a working result looks like, one or two sentences. */
  expect: string;
  where?: TryWhere;
  /** Nodes of this try (inside its frame). May be empty for app-wide changes (then the steps say where to look). */
  nodes: TrySpec[];
  /** Wires between this try's nodes: "from>to" (image sockets) or "from.port>to.port", local ids. Same syntax as templates. */
  wires: string[];
  /** Local id of the node to view and select when the try is opened (usually the last node). */
  focus?: string;
  /** Project settings this try needs (for example `{ workMode: 'live' }`), laid over the test project's defaults when the try is built. */
  project?: Partial<ProjectSettings>;
}

/** What the "Try what's new" project carries (GraphDoc.whatsNew). The engine never reads it; the Tries panel does. */
export interface WhatsNewInfo {
  /** The app version the project was made for. */
  version: string;
  /** 'beta' = Test this beta (Works / Broken + send results); 'release' = What's new (the same tries, feedback optional). */
  mode: 'beta' | 'release';
  /** Id of the try the graph holds right now (only its nodes are on the graph). Absent in older saved projects, which hold every try. */
  single?: string;
  tries: {
    id: string;
    version: string;
    title: string;
    steps: string[];
    expect: string;
    where?: TryWhere;
    /** Id of the frame on the graph that holds this try's nodes. */
    frame: string;
    /** Full node id to view when the try is opened (its Output). */
    focus?: string;
  }[];
}
