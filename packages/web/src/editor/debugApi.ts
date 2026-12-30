import type { EditorShell } from './editorShell';
import { findFlicker, type Flicker } from './flicker';
import { takeMapPictures } from './mapPictures';
import type { EditorSelection } from './selection';
import { issueMessages } from './surroundings';

/**
 * Introspection surface for automated verification, following `src/debugApi.ts`'s shape:
 * everything here but `takeMapPictures` and `findFlicker` is a getter over state the editor already holds,
 * because the WebGL canvas is opaque to a DOM-driving agent. Installed
 * unconditionally — the editor page exists only under `vite dev`, so there is no
 * production build to gate.
 */

interface SomnioEditorDebugAPI {
  sectorName(): string;
  /** Record counts per array — enough to assert a placement landed without dumping bodies. */
  body(): Record<string, number>;
  selection(): EditorSelection[];
  /** What the world would report about the document at server boot, as the overlay marks it. */
  issues(): string[];
  tool(): string;
  overlay(): string | undefined;
  isDirty(): boolean;
  undoDepth(): number;
  placeholderObjectCount(): number;
  cameraScale(): number;
  /** Takes the maps' pictures of the committed sectors named, or of all, one after another. */
  takeMapPictures(names?: readonly string[]): Promise<void>;
  /** Looks for what flickers in the committed sectors named, or in all, one after another, and tells each find. */
  findFlicker(tell: (found: Flicker) => void, names?: readonly string[]): Promise<void>;
}

function makeEditorDebugAPI(shell: EditorShell): SomnioEditorDebugAPI {
  return {
    sectorName: () => shell.document.sector.name,
    body: () => shell.recordCounts(),
    selection: () => shell.selection.map((entry) => ({ kind: entry.kind, id: entry.id })),
    issues: () => issueMessages(shell.issues),
    tool: () => shell.tool,
    overlay: () => shell.presentedOverlay,
    isDirty: () => shell.document.isDirty,
    undoDepth: () => shell.document.undoDepth,
    placeholderObjectCount: () => shell.scene._placeholderObjectCount(),
    cameraScale: () => shell.camera.framing.scale,
    takeMapPictures,
    findFlicker,
  };
}

export function installEditorDebugAPI(shell: EditorShell): void {
  (window as unknown as { somnioEditor: SomnioEditorDebugAPI }).somnioEditor = makeEditorDebugAPI(shell);
}
