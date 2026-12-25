/**
 * Build identity, injected by `vite.config.ts` through an explicit `define`: the literal the image
 * build greps the bundle for to prove the version was injected at all, and what `<html data-somnio-build>`
 * says.
 *
 * It interpolates the injected constant **directly**. An exported binding in between is one other
 * modules could read, so the minifier would keep it as a variable and the template literal would come
 * out as `somnio-web ${Xh}` instead of a folded string. The marker prefix is load-bearing too: a bare
 * version number would also match version strings inside dependencies, and string literals are the one
 * thing minification never renames.
 */
export const SOMNIO_BUILD_STAMP = `somnio-web ${__SOMNIO_WEB_VERSION__}`;
