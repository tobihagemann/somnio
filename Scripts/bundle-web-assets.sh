#!/usr/bin/env bash
set -euo pipefail

# Web asset bundling step. Composes the browser client's served asset root from the
# operator-supplied pack. The asset pack itself is never committed (it lives on the
# build machine or is checked out by CI from the private somnio-assets repo).
#
# Env-var contract:
#   SOMNIO_ASSET_SOURCE   — required. Absolute path to the asset root. Geometry comes from
#                           Web/Models/ (glTF), the favicons, home-screen icon, and
#                           wordmark from Web/Branding/, and the sounds and their audio.json
#                           from Web/Audio/. The panel textures come from the *root* UI/,
#                           which are already web-native PNGs and are therefore not
#                           duplicated under Web/. Floors are drawn by procedural recipes,
#                           so the pack carries no floor texture.
#   SOMNIO_WEB_ASSET_DEST — required. Directory that becomes `/assets` on the served
#                           site. Normally `packages/web/dist/assets`.
#
# Why the destination is `assets/` and the Vite bundle lives in `bundle/`: the client
# references models and textures by absolute `/assets/...` URLs (the model loader's
# baseURL and the CSS `border-image-source`), so this subtree has to sit at a stable
# path that hashed build output never shares. `packages/web/vite.config.ts` sets
# `build.assetsDir: 'bundle'` for exactly this reason — keep the two in step.

if [[ -z "${SOMNIO_WEB_ASSET_DEST:-}" ]]; then
  echo "ERROR: SOMNIO_WEB_ASSET_DEST is not set." >&2
  echo "       Set it to the directory that should be served as /assets (e.g. packages/web/dist/assets)." >&2
  exit 1
fi

if [[ -z "${SOMNIO_ASSET_SOURCE:-}" ]]; then
  echo "ERROR: Web asset bundling: SOMNIO_ASSET_SOURCE is not set." >&2
  echo "       The browser client cannot render without the asset pack." >&2
  echo "       Point it at the somnio-assets checkout, e.g.:" >&2
  echo "         SOMNIO_ASSET_SOURCE=/path/to/somnio-assets SOMNIO_WEB_ASSET_DEST=packages/web/dist/assets \\" >&2
  echo "           Scripts/bundle-web-assets.sh" >&2
  exit 1
fi

SRC="${SOMNIO_ASSET_SOURCE%/}"
DEST="${SOMNIO_WEB_ASSET_DEST%/}"

# `source-subdir:dest-subdir:required` triples. Models/ warns rather than fails so an
# in-progress pack still yields a loadable page — the model loader renders placeholders.
# UI/ and Branding/ are hard failures: neither the panel chrome nor the favicon and
# wordmark have a designed fallback, so every panel would render as an unstyled box and
# the page would ship without its wordmark and icons. Audio/ is a hard failure too: a clip
# the SoundRegistry binds and the pack lacks is a moment that plays in silence.
SUBTREES=(
  "Web/Models:Models:optional"
  "Web/Branding:Branding:required"
  "UI:UI:required"
  "Web/Audio:Audio:required"
)

# Checked file by file after the copy: a directory check alone passes a partial export.
BRANDING_FILES=(
  "somnio-icon-64.png"
  "somnio-icon-dark-64.png"
  "somnio-icon-180.png"
  "somnio-wordmark.png"
)

# Every file the client loads from UI/: the chrome's 9-slice borders and divider (`chrome.css`), the
# HUD's icons (`hudIcons.ts`), and the items' pictures in UI/Items/ (`itemIcons.ts`). None has a
# fallback: a missing icon is a CSS mask with nothing to show, and a missing picture an empty image,
# so the control draws blank. `packages/web/test/ui-pack.test.ts` holds this list to
# what the client references and to CI's pack check.
UI_FILES=(
  "panel-primary.png"
  "panel-button.png"
  "panel-button-hover.png"
  "divider.png"
  "icon-sword.png"
  "icon-raise.png"
  "icon-run.png"
  "icon-players.png"
  "icon-character.png"
  "icon-quests.png"
  "icon-settings.png"
  "icon-close.png"
  "icon-menu.png"
  "icon-challenge.png"
  "icon-brace.png"
  "icon-lunge.png"
  "icon-rally.png"
  "icon-deep-mend.png"
  "icon-renewal.png"
  "icon-calm.png"
  "icon-ward.png"
  "icon-weaken.png"
  "icon-bind.png"
  "icon-veil.png"
  "Items/dagger.png"
  "Items/cudgel.png"
  "Items/sword.png"
  "Items/mace.png"
  "Items/buckler.png"
  "Items/shield.png"
  "Items/moonstone.png"
  "Items/wand.png"
  "Items/bone-dagger.png"
  "Items/sabre.png"
  "Items/war-axe.png"
  "Items/iron-buckler.png"
  "Items/skull-shield.png"
  "Items/skull-staff.png"
  "Items/cap.png"
  "Items/cap-t2.png"
  "Items/cap-t3.png"
  "Items/cap-t4.png"
  "Items/cap-t5.png"
  "Items/cap-fighter-t1.png"
  "Items/cap-healer-t1.png"
  "Items/cap-mystic-t1.png"
  "Items/cap-fighter-t3.png"
  "Items/cap-healer-t3.png"
  "Items/cap-mystic-t3.png"
  "Items/shoulders.png"
  "Items/shoulders-t2.png"
  "Items/shoulders-t3.png"
  "Items/shoulders-t4.png"
  "Items/shoulders-t5.png"
  "Items/shoulders-fighter-t1.png"
  "Items/shoulders-healer-t1.png"
  "Items/shoulders-mystic-t1.png"
  "Items/shoulders-fighter-t3.png"
  "Items/shoulders-healer-t3.png"
  "Items/shoulders-mystic-t3.png"
  "Items/tunic.png"
  "Items/tunic-t2.png"
  "Items/tunic-t3.png"
  "Items/tunic-t4.png"
  "Items/tunic-t5.png"
  "Items/tunic-fighter-t1.png"
  "Items/tunic-healer-t1.png"
  "Items/tunic-mystic-t1.png"
  "Items/tunic-fighter-t3.png"
  "Items/tunic-healer-t3.png"
  "Items/tunic-mystic-t3.png"
  "Items/gloves.png"
  "Items/gloves-t2.png"
  "Items/gloves-t3.png"
  "Items/gloves-t4.png"
  "Items/gloves-t5.png"
  "Items/gloves-fighter-t1.png"
  "Items/gloves-healer-t1.png"
  "Items/gloves-mystic-t1.png"
  "Items/gloves-fighter-t3.png"
  "Items/gloves-healer-t3.png"
  "Items/gloves-mystic-t3.png"
  "Items/trousers.png"
  "Items/trousers-t2.png"
  "Items/trousers-t3.png"
  "Items/trousers-t4.png"
  "Items/trousers-t5.png"
  "Items/trousers-fighter-t1.png"
  "Items/trousers-healer-t1.png"
  "Items/trousers-mystic-t1.png"
  "Items/trousers-fighter-t3.png"
  "Items/trousers-healer-t3.png"
  "Items/trousers-mystic-t3.png"
  "Items/boots.png"
  "Items/boots-t2.png"
  "Items/boots-t3.png"
  "Items/boots-t4.png"
  "Items/boots-t5.png"
  "Items/boots-fighter-t1.png"
  "Items/boots-healer-t1.png"
  "Items/boots-mystic-t1.png"
  "Items/boots-fighter-t3.png"
  "Items/boots-healer-t3.png"
  "Items/boots-mystic-t3.png"
  "Items/amulet.png"
  "Items/amulet-t2.png"
  "Items/amulet-t3.png"
  "Items/amulet-t4.png"
  "Items/amulet-t5.png"
  "Items/amulet-fighter-t1.png"
  "Items/amulet-healer-t1.png"
  "Items/amulet-mystic-t1.png"
  "Items/amulet-fighter-t3.png"
  "Items/amulet-healer-t3.png"
  "Items/amulet-mystic-t3.png"
  "Items/bracelet.png"
  "Items/bracelet-t2.png"
  "Items/bracelet-t3.png"
  "Items/bracelet-t4.png"
  "Items/bracelet-t5.png"
  "Items/bracelet-fighter-t1.png"
  "Items/bracelet-healer-t1.png"
  "Items/bracelet-mystic-t1.png"
  "Items/bracelet-fighter-t3.png"
  "Items/bracelet-healer-t3.png"
  "Items/bracelet-mystic-t3.png"
)

for entry in "${SUBTREES[@]}"; do
  IFS=: read -r from to requirement <<< "$entry"
  src="${SRC}/${from}"
  dest="${DEST}/${to}"
  if [[ ! -d "$src" ]]; then
    if [[ "$requirement" == "required" ]]; then
      echo "ERROR: Web asset bundling: required subtree '${from}' missing at ${src}." >&2
      echo "       The browser client has no fallback for it; restore somnio-assets ${from}/." >&2
      exit 1
    fi
    echo "WARN: Web asset bundling: subtree '${from}' missing at ${src}; skipping."
    continue
  fi
  # Replace rather than merge. `cp -a` only ever adds, so an asset dropped from the pack would
  # keep being served out of a previous bundle — and inside the image build, out of a cached
  # layer — which reads as the pack still carrying a model the source no longer has.
  rm -rf "$dest"
  mkdir -p "$dest"
  # `cp -a`, not rsync: this script also runs inside the web image's slim build stage, which
  # carries neither rsync nor python3, and with the destination cleared above rsync's --delete
  # would add nothing.
  cp -a "${src}/." "${dest}/"
done

for file in "${BRANDING_FILES[@]}"; do
  if [[ ! -f "${DEST}/Branding/${file}" ]]; then
    echo "ERROR: Web asset bundling: brand file 'Web/Branding/${file}' missing from the pack." >&2
    echo "       Regenerate it with somnio-assets Branding/scripts/export_web.py." >&2
    exit 1
  fi
done

for file in "${UI_FILES[@]}"; do
  if [[ ! -f "${DEST}/UI/${file}" ]]; then
    echo "ERROR: Web asset bundling: UI file 'UI/${file}' missing from the pack." >&2
    echo "       The client loads it by name; restore it in somnio-assets UI/." >&2
    exit 1
  fi
done

# The checks and the model manifest below run on Node, verified up front rather than discovered
# mid-check: without it the failure is a run of `node: command not found` lines against a gate that
# reported nothing wrong.
if ! command -v node > /dev/null 2>&1; then
  echo "ERROR: Web asset bundling: 'node' is not on PATH." >&2
  echo "       Scripts/check-audio-pack.mjs and Scripts/glb-buffer-uris.mjs verify the pack, and" >&2
  echo "       without them it would ship unverified, and Scripts/model-manifest.mjs writes its" >&2
  echo "       model manifest. Install the Node version in .nvmrc." >&2
  exit 1
fi

if ! node "$(dirname "${BASH_SOURCE[0]}")/check-audio-pack.mjs" \
  "$(dirname "${BASH_SOURCE[0]}")/../packages/core/data/SoundRegistry.json" "${DEST}/Audio"; then
  echo "ERROR: Web asset bundling: Web/Audio lacks what the SoundRegistry binds." >&2
  echo "       Publish the clips named above in somnio-assets Web/Audio/ and its audio.json." >&2
  exit 1
fi

# Self-containment check. Today's pack is entirely single-file binary GLBs, so this finds
# nothing — it guards the conversion pipeline rather than the current output. A JSON glTF can
# point at an external buffer or image, and three.js resolves either URI relative to the model URL
# at load time, so a pipeline change that started emitting one would serve a 404 for the geometry
# or the texture — visible only as a missing or untextured character at runtime, which is why it is
# caught here instead.
if [[ -d "${DEST}/Models" ]]; then
  missing=0
  while IFS= read -r -d '' model; do
    # Captured into a variable rather than read through `< <(...)`. A process substitution
    # discards its child's exit status and `set -euo pipefail` does not reach inside one, so an
    # enumerator that dies — a syntax error, a missing Node, an unparseable glTF — would produce
    # an empty read, leave `missing` at 0, and let the script print its success summary with the
    # gate silently dead. A command substitution in a plain assignment *does* propagate under `set -e`,
    # which is what makes "this model declares no external URIs" distinguishable from "the
    # enumerator never ran".
    uris="$(node "$(dirname "${BASH_SOURCE[0]}")/glb-buffer-uris.mjs" "$model")"
    while IFS= read -r uri; do
      [[ -z "$uri" ]] && continue
      if [[ ! -f "$(dirname "$model")/${uri}" ]]; then
        echo "ERROR: $(basename "$model") references '${uri}', which is not in the pack." >&2
        missing=$((missing + 1))
      fi
    done <<< "$uris"
  done < <(find "${DEST}/Models" -type f -name '*.glb' -print0)
  if [[ $missing -gt 0 ]]; then
    echo "ERROR: Web asset bundling: ${missing} model(s) reference a file the pack does not carry." >&2
    exit 1
  fi
fi

# The model manifest: each model's stem to a short hash of its bytes, which the client asks for each
# model under.
if [[ -d "${DEST}/Models" ]]; then
  node "$(dirname "${BASH_SOURCE[0]}")/model-manifest.mjs" "${DEST}/Models"
fi

summary=()
for entry in "${SUBTREES[@]}"; do
  IFS=: read -r _from to _requirement <<< "$entry"
  dest="${DEST}/${to}"
  if [[ -d "$dest" ]]; then
    count=$(find "$dest" -type f | wc -l | tr -d ' ')
  else
    count=0
  fi
  lower=$(printf '%s' "$to" | tr '[:upper:]' '[:lower:]')
  summary+=("${count} ${lower}")
done
echo "Web asset bundling: copied ${summary[*]} into ${DEST}."
