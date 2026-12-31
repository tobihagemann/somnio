#!/usr/bin/env bash
set -euo pipefail

# Web asset bundling step. Composes the browser client's served asset root from the
# operator-supplied pack. The asset pack itself is never committed (it lives on the
# build machine or is checked out by CI from the private somnio-assets repo).
#
# Env-var contract:
#   SOMNIO_ASSET_SOURCE   — required. Absolute path to the asset root. Geometry comes from
#                           Web/Models/ (glTF), the favicons, home-screen and
#                           installed-app icons, and wordmark from Web/Branding/, the
#                           sounds and their audio.json from Web/Audio/, and the maps'
#                           pictures from Web/Maps/. The panel
#                           textures come from the *root* UI/, which are already web-native
#                           PNGs and are therefore not duplicated under Web/. Floors are
#                           drawn by procedural recipes, so the pack carries no floor texture.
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
# the SoundRegistry binds and the pack lacks is a moment that plays in silence. Maps/ has to be
# there, but a sector without its picture passes: taking one needs a bundled pack first, and the map
# draws that sector plain. CI's pack check asks for them all.
SUBTREES=(
  "Web/Models:Models:optional"
  "Web/Branding:Branding:required"
  "UI:UI:required"
  "Web/Audio:Audio:required"
  "Web/Maps:Maps:required"
)

# Checked file by file after the copy: a directory check alone passes a partial export.
BRANDING_FILES=(
  "somnio-icon-64.png"
  "somnio-icon-dark-64.png"
  "somnio-icon-180.png"
  "somnio-icon-192.png"
  "somnio-icon-512.png"
  "somnio-wordmark.png"
)

# Every file the client loads from UI/: the frames, buttons, and small parts in UI/Kit/ (the
# stylesheets, and the scripts that place one), the two fonts in UI/Fonts/ (`fonts.ts`), the HUD's
# icons (`hudIcons.ts`), the abilities' pictures in UI/Abilities/ (`abilityPictures.ts`), the items' in
# UI/Items/ (`itemIcons.ts`), the quests' in UI/Trophies/, UI/Nightmares/, UI/Things/, UI/Persons/, and
# UI/Places/ (`questPictures.ts`), and the cursors in UI/Cursors/ (`cursors.ts` and `hud.css`). None but the
# fonts and the cursors has a fallback: a missing icon is a CSS mask with nothing to show, and a missing
# picture an empty image, so the control draws blank. Without one font file the client leaves both fonts
# out.
# `packages/web/test/ui-pack.test.ts` holds this list to what the client references and to CI's pack check.
UI_FILES=(
  "Kit/banner.png"
  "Kit/bar.png"
  "Kit/belt.png"
  "Kit/button-blue-down.png"
  "Kit/button-blue.png"
  "Kit/button-down.png"
  "Kit/button-red-down.png"
  "Kit/button-red.png"
  "Kit/button.png"
  "Kit/chip.png"
  "Kit/close.png"
  "Kit/coin.png"
  "Kit/coins.png"
  "Kit/divider.png"
  "Kit/globe-back.png"
  "Kit/globe-front.png"
  "Kit/lock.png"
  "Kit/map-ring.png"
  "Kit/moon.png"
  "Kit/panel-thin-raised.png"
  "Kit/panel-thin.png"
  "Kit/panel.png"
  "Kit/quest-offer.png"
  "Kit/quest-ready.png"
  "Kit/ring-gold.png"
  "Kit/ring-raised.png"
  "Kit/ring.png"
  "Kit/slot-lit.png"
  "Kit/slot-rim.png"
  "Kit/slot.png"
  "Kit/sun.png"
  "Kit/walk.png"
  "Cursors/attack-2x.png"
  "Cursors/attack.png"
  "Cursors/chest-2x.png"
  "Cursors/chest.png"
  "Cursors/door-2x.png"
  "Cursors/door.png"
  "Cursors/fist-2x.png"
  "Cursors/fist.png"
  "Cursors/notice-2x.png"
  "Cursors/notice.png"
  "Cursors/open-2x.png"
  "Cursors/open.png"
  "Cursors/point-2x.png"
  "Cursors/point.png"
  "Cursors/stool-2x.png"
  "Cursors/stool.png"
  "Cursors/talk-2x.png"
  "Cursors/talk.png"
  "Abilities/attack.png"
  "Abilities/bind.png"
  "Abilities/brace.png"
  "Abilities/call-shade.png"
  "Abilities/calm.png"
  "Abilities/challenge.png"
  "Abilities/cleave.png"
  "Abilities/creeping-dark.png"
  "Abilities/deep-mend.png"
  "Abilities/dream-bolt.png"
  "Abilities/flurry.png"
  "Abilities/lunge.png"
  "Abilities/mend.png"
  "Abilities/moonstrike.png"
  "Abilities/radiance.png"
  "Abilities/raise.png"
  "Abilities/rally.png"
  "Abilities/recall-shade.png"
  "Abilities/renewal.png"
  "Abilities/shared-light.png"
  "Abilities/shield-wall.png"
  "Abilities/veil.png"
  "Abilities/ward.png"
  "Abilities/weaken.png"
  "Trophies/aestas.png"
  "Trophies/bloom-mantis.png"
  "Trophies/bloom-thrall.png"
  "Trophies/blossom-stag.png"
  "Trophies/boar.png"
  "Trophies/bogey.png"
  "Trophies/briar-fox.png"
  "Trophies/bronze-sentinel.png"
  "Trophies/bud-shaman.png"
  "Trophies/chaff-rat.png"
  "Trophies/comb-drone.png"
  "Trophies/den-lioness.png"
  "Trophies/drowned-cantor.png"
  "Trophies/drowned-deckhand.png"
  "Trophies/dusk-chafer.png"
  "Trophies/dust-devil.png"
  "Trophies/dust-rhino.png"
  "Trophies/field-bee.png"
  "Trophies/ghost.png"
  "Trophies/grass-hyena.png"
  "Trophies/hive-guard.png"
  "Trophies/hive-queen.png"
  "Trophies/horned-viper.png"
  "Trophies/lantern-moth.png"
  "Trophies/meadow-hare.png"
  "Trophies/melt-newt.png"
  "Trophies/mirage.png"
  "Trophies/moon-scorpion.png"
  "Trophies/moss-troll.png"
  "Trophies/mud-toad.png"
  "Trophies/necromancer.png"
  "Trophies/nettle-sprite.png"
  "Trophies/noon-witch.png"
  "Trophies/orchard-crow.png"
  "Trophies/petal-wisp.png"
  "Trophies/plume-warden.png"
  "Trophies/poppy-sleeper.png"
  "Trophies/pride-guard.png"
  "Trophies/reed-crocodile.png"
  "Trophies/reef-crab.png"
  "Trophies/salt-husk.png"
  "Trophies/scythe-cricket.png"
  "Trophies/skeleton-minion.png"
  "Trophies/skeleton-warrior.png"
  "Trophies/strangler-vine.png"
  "Trophies/sun-scarab.png"
  "Trophies/sunmane.png"
  "Trophies/surf-stallion.png"
  "Trophies/swarm-scout.png"
  "Trophies/thorn-warden.png"
  "Trophies/troll-raider.png"
  "Trophies/ver.png"
  "Trophies/waste-vulture.png"
  "Trophies/wax-golem.png"
  "Trophies/werewolf.png"
  "Trophies/wolf.png"
  "Trophies/wrecker.png"
  "Nightmares/aestas.png"
  "Nightmares/bloom-mantis.png"
  "Nightmares/bloom-thrall.png"
  "Nightmares/blossom-stag.png"
  "Nightmares/boar.png"
  "Nightmares/bogey.png"
  "Nightmares/briar-fox.png"
  "Nightmares/bronze-sentinel.png"
  "Nightmares/brood-egg.png"
  "Nightmares/bud-shaman.png"
  "Nightmares/chaff-rat.png"
  "Nightmares/comb-drone.png"
  "Nightmares/den-lioness.png"
  "Nightmares/drowned-cantor.png"
  "Nightmares/drowned-deckhand.png"
  "Nightmares/dusk-chafer.png"
  "Nightmares/dust-devil.png"
  "Nightmares/dust-rhino.png"
  "Nightmares/field-bee.png"
  "Nightmares/ghost.png"
  "Nightmares/grass-hyena.png"
  "Nightmares/hive-guard.png"
  "Nightmares/hive-queen.png"
  "Nightmares/horned-viper.png"
  "Nightmares/lantern-moth.png"
  "Nightmares/meadow-hare.png"
  "Nightmares/melt-newt.png"
  "Nightmares/mirage.png"
  "Nightmares/moon-scorpion.png"
  "Nightmares/moss-troll.png"
  "Nightmares/mud-toad.png"
  "Nightmares/necromancer.png"
  "Nightmares/nettle-sprite.png"
  "Nightmares/newt-egg.png"
  "Nightmares/noon-witch.png"
  "Nightmares/orchard-crow.png"
  "Nightmares/petal-wisp.png"
  "Nightmares/plume-warden.png"
  "Nightmares/poppy-sleeper.png"
  "Nightmares/pride-guard.png"
  "Nightmares/reed-crocodile.png"
  "Nightmares/reef-crab.png"
  "Nightmares/salt-husk.png"
  "Nightmares/scythe-cricket.png"
  "Nightmares/skeleton-minion.png"
  "Nightmares/skeleton-warrior.png"
  "Nightmares/strangler-vine.png"
  "Nightmares/sun-scarab.png"
  "Nightmares/sunmane.png"
  "Nightmares/surf-stallion.png"
  "Nightmares/swarm-scout.png"
  "Nightmares/thorn-warden.png"
  "Nightmares/troll-raider.png"
  "Nightmares/ver.png"
  "Nightmares/waste-vulture.png"
  "Nightmares/wax-golem.png"
  "Nightmares/werewolf.png"
  "Nightmares/wolf.png"
  "Nightmares/wrecker.png"
  "Persons/custos.png"
  "Persons/flammea.png"
  "Persons/fontana.png"
  "Persons/lentus.png"
  "Persons/litora.png"
  "Persons/mellita.png"
  "Persons/mercus.png"
  "Persons/nauta.png"
  "Persons/nuntius.png"
  "Persons/pomaria.png"
  "Persons/pugnax.png"
  "Persons/quieta.png"
  "Persons/salinus.png"
  "Persons/sana.png"
  "Persons/unda.png"
  "Persons/venator.png"
  "Persons/verna.png"
  "Persons/vetus.png"
  "Places/barefoot-past-the-pride.png"
  "Places/do-not-lie-down.png"
  "Places/follow-no-water.png"
  "Places/from-well-to-well.png"
  "Places/half-remembered.png"
  "Places/healer-trial.png"
  "Places/let-them-land.png"
  "Places/mystic-trial.png"
  "Places/rest-at-noon.png"
  "Places/shade-by-shade.png"
  "Places/somebody-to-keep-watch.png"
  "Places/still-as-the-tree.png"
  "Places/supper-for-four.png"
  "Places/tell-the-bees.png"
  "Places/the-empty-chair.png"
  "Places/the-hay-that-hums.png"
  "Places/the-one-who-sleeps.png"
  "Places/the-watch-goes-round.png"
  "Places/three-cold-hearths.png"
  "Places/until-it-fades.png"
  "Places/what-the-well-breathes.png"
  "Places/what-winter-forgot.png"
  "Places/where-the-boots-stop.png"
  "Places/where-the-petals-go.png"
  "Places/where-the-water-was.png"
  "Places/yesterdays-path.png"
  "Things/bee-baths.png"
  "Things/blooming-shoots.png"
  "Things/blown-ribbons.png"
  "Things/blown-saplings.png"
  "Things/bone-heaps.png"
  "Things/buried-wells.png"
  "Things/date-palms.png"
  "Things/fallen-sheaves.png"
  "Things/false-lanterns.png"
  "Things/ferry-bell.png"
  "Things/ferry-ice.png"
  "Things/first-things.png"
  "Things/frozen-shirts.png"
  "Things/full-cups.png"
  "Things/great-bud.png"
  "Things/house-signs.png"
  "Things/lost-bales.png"
  "Things/nave-lamps.png"
  "Things/old-hives.png"
  "Things/old-lamps.png"
  "Things/petal-heaps.png"
  "Things/ribbon-pole.png"
  "Things/rush-mats.png"
  "Things/salt-graves.png"
  "Things/sand-glass.png"
  "Things/sea-chests.png"
  "Things/sluices.png"
  "Things/smudge-pots.png"
  "Things/spare-pillow.png"
  "Things/stolen-spoons.png"
  "Things/street-lamps.png"
  "Things/sun-mirrors.png"
  "Things/tall-poppies.png"
  "Things/thorn-branches.png"
  "Things/tide-stakes.png"
  "Things/town-pages.png"
  "Things/troll-kettles.png"
  "Things/wake-bells.png"
  "Things/warm-wax.png"
  "Things/wax-pipes.png"
  "Things/waymarks.png"
  "Things/wolf-traps.png"
  "Things/wooden-bear.png"
  "Fonts/alegreya-sans-400.woff2"
  "Fonts/alegreya-sans-500.woff2"
  "Fonts/alegreya-sans-700.woff2"
  "Fonts/grenze-500.woff2"
  "Fonts/grenze-600.woff2"
  "Fonts/grenze-700.woff2"
  "icon-sword.png"
  "icon-raise.png"
  "icon-close.png"
  "icon-menu.png"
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
  "Items/fireworks.png"
  "Items/cap.png"
  "Items/cap-t2.png"
  "Items/cap-t3.png"
  "Items/cap-t4.png"
  "Items/cap-t5.png"
  "Items/cap-fighter-t1.png"
  "Items/cap-healer-t1.png"
  "Items/cap-mystic-t1.png"
  "Items/cap-fighter-t5.png"
  "Items/cap-healer-t5.png"
  "Items/cap-mystic-t5.png"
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
  "Items/shoulders-fighter-t5.png"
  "Items/shoulders-healer-t5.png"
  "Items/shoulders-mystic-t5.png"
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
  "Items/tunic-fighter-t5.png"
  "Items/tunic-healer-t5.png"
  "Items/tunic-mystic-t5.png"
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
  "Items/gloves-fighter-t5.png"
  "Items/gloves-healer-t5.png"
  "Items/gloves-mystic-t5.png"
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
  "Items/trousers-fighter-t5.png"
  "Items/trousers-healer-t5.png"
  "Items/trousers-mystic-t5.png"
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
  "Items/boots-fighter-t5.png"
  "Items/boots-healer-t5.png"
  "Items/boots-mystic-t5.png"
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
  "Items/amulet-fighter-t5.png"
  "Items/amulet-healer-t5.png"
  "Items/amulet-mystic-t5.png"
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
  "Items/bracelet-fighter-t5.png"
  "Items/bracelet-healer-t5.png"
  "Items/bracelet-mystic-t5.png"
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

# The checks, the model manifest, and the audio hashes below run on Node, verified up front rather
# than discovered mid-check: without it the failure is a run of `node: command not found` lines
# against a gate that reported nothing wrong.
if ! command -v node > /dev/null 2>&1; then
  echo "ERROR: Web asset bundling: 'node' is not on PATH." >&2
  echo "       Scripts/check-audio-pack.mjs and Scripts/glb-buffer-uris.mjs verify the pack, and" >&2
  echo "       without them it would ship unverified, and Scripts/model-manifest.mjs and" >&2
  echo "       Scripts/audio-hashes.mjs write the content hashes the client asks for models and" >&2
  echo "       sounds under. Install the Node version in .nvmrc." >&2
  exit 1
fi

if ! node "$(dirname "${BASH_SOURCE[0]}")/check-audio-pack.mjs" \
  "$(dirname "${BASH_SOURCE[0]}")/../packages/core/data/SoundRegistry.json" "${DEST}/Audio"; then
  echo "ERROR: Web asset bundling: Web/Audio lacks what the SoundRegistry binds." >&2
  echo "       Publish the clips named above in somnio-assets Web/Audio/ and its audio.json." >&2
  exit 1
fi

# Writes each rendition's hash into the copied audio.json. The client asks for each sound under its
# hash.
node "$(dirname "${BASH_SOURCE[0]}")/audio-hashes.mjs" "${DEST}/Audio"

# Self-containment check. Today's pack is entirely single-file binary GLBs, so this finds
# nothing — it guards the conversion pipeline rather than the current output. A JSON glTF can
# point at an external buffer or image, and three.js resolves either URI relative to the model URL
# at load time, so a pipeline change that started emitting one would serve a 404 for the geometry
# or the texture — visible only as a missing or untextured character at runtime, which is why it is
# caught here instead.
if [[ -d "${DEST}/Models" ]] && ! node "$(dirname "${BASH_SOURCE[0]}")/glb-buffer-uris.mjs" "${DEST}/Models"; then
  echo "ERROR: Web asset bundling: a model references a file the pack does not carry." >&2
  exit 1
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
