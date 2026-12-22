/** Calls back each time the canvas a scene draws to has its lost context back, which has lost all that was drawn once. */
export class RestoredContext {
  private readonly onRestored: () => void;
  private canvas: HTMLCanvasElement | undefined;

  constructor(onRestored: () => void) {
    this.onRestored = onRestored;
  }

  /** Listens on the canvas from its first call on, so every frame may call it. */
  watch(canvas: HTMLCanvasElement): void {
    if (canvas === this.canvas) return;
    this.canvas = canvas;
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }
}
