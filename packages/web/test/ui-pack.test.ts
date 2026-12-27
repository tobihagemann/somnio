import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { committedSectors } from '@/splash/sectors';
import { REPO_ROOT, WEB_ROOT } from './helpers/paths';
import { sourceFiles } from './helpers/sourceFiles';

/**
 * The files the client loads from the asset pack's `UI/`. Neither the frames nor the HUD's icons
 * has a fallback: a missing frame draws a panel as a bare box, and a missing icon draws its control
 * blank, since the icon is a mask with nothing to show. `Scripts/bundle-web-assets.sh` names each file
 * in `UI_FILES` and fails on a missing one, and CI's pack check names them again. This holds both lists
 * to what the client references, so a new icon cannot ship without them.
 */

/** Every `UI/` file named by an `/assets/UI/...` URL in the client's sources and its page. */
function referencedFiles(): string[] {
  const texts = [...sourceFiles(/\.(ts|css|html)$/), resolve(WEB_ROOT, 'index.html')].map((path) => readFileSync(path, 'utf8'));
  return [...new Set(texts.flatMap((text) => [...text.matchAll(/\/assets\/UI\/([\w./-]+)/g)].map((match) => match[1]!)))].sort();
}

function bundleScript(): string {
  return readFileSync(resolve(REPO_ROOT, 'Scripts/bundle-web-assets.sh'), 'utf8');
}

/** The scripts the web image's `COPY Scripts/` line carries into its build. */
function copiedIntoWebImage(): string[] {
  const dockerfile = readFileSync(resolve(WEB_ROOT, 'Dockerfile'), 'utf8');
  const copied = /\nCOPY ((?:Scripts\/\S+ )+)Scripts\/\n/.exec(dockerfile)?.[1];
  expect(copied).toBeDefined();
  return copied!.trim().split(' ');
}

function bundledFiles(): string[] {
  const list = /\nUI_FILES=\(\n([^)]*)\)/.exec(bundleScript())?.[1];
  expect(list).toBeDefined();
  return [...list!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!).sort();
}

function checkedInCI(): string[] {
  const workflow = readFileSync(resolve(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
  const loop = /for file in ([^;]+); do\n\s*if \[\[ ! -f "assets\/UI\/\$\{file\}" \]\]/.exec(workflow)?.[1];
  expect(loop).toBeDefined();
  return loop!.trim().split(/\s+/).sort();
}

describe('the UI files the client loads', () => {
  it('are each named once in the bundle script, and nothing else is', () => {
    const bundled = bundledFiles();
    expect(new Set(bundled).size).toBe(bundled.length);
    expect(bundled).toEqual(referencedFiles());
  });

  it("are each named in CI's pack check", () => {
    expect(checkedInCI()).toEqual(bundledFiles());
  });

  it('are the frames, the fonts, and the HUD icons', () => {
    // Pinned so the scan above cannot pass by finding nothing at all.
    expect(referencedFiles()).toEqual(
      expect.arrayContaining([
        'Kit/panel.png',
        'Kit/button.png',
        'Fonts/grenze-600.woff2',
        'icon-sword.png',
        'icon-close.png',
        'Items/cap-t3.png',
        'Items/cap-healer-t3.png',
      ]),
    );
  });
});

/** Every brand file named by an `/assets/Branding/...` URL in the client's sources, its page, and the installed app's manifest. */
function referencedBrandFiles(): string[] {
  const paths = [...sourceFiles(/\.ts$/), resolve(WEB_ROOT, 'index.html'), resolve(WEB_ROOT, 'public/manifest.json')];
  const texts = paths.map((path) => readFileSync(path, 'utf8'));
  return [...new Set(texts.flatMap((text) => [...text.matchAll(/\/assets\/Branding\/([\w.-]+)/g)].map((match) => match[1]!)))].sort();
}

/** The body of CI's "Verify the asset pack has what the client needs" step. */
function packCheckStep(): string {
  const workflow = readFileSync(resolve(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
  const step = /- name: Verify the asset pack has what the client needs\n([\s\S]*?)\n\s*- name:/.exec(workflow)?.[1];
  expect(step).toBeDefined();
  return step!;
}

function bundledSubtrees(): string[] {
  const subtrees = /\nSUBTREES=\(\n([^)]*)\)/.exec(bundleScript())?.[1];
  expect(subtrees).toBeDefined();
  return [...subtrees!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
}

function subtreesCheckedInCI(): string[] {
  const loop = /for subtree in ([^;]+); do/.exec(packCheckStep())?.[1];
  expect(loop).toBeDefined();
  return loop!.trim().split(/\s+/);
}

describe('the brand files the client loads', () => {
  it("are each named in the bundle script and in CI's pack check, and nothing else is", () => {
    const referenced = referencedBrandFiles();
    expect(referenced).toEqual(expect.arrayContaining(['somnio-icon-64.png', 'somnio-icon-512.png', 'somnio-wordmark.png']));
    const bundled = /\nBRANDING_FILES=\(\n([^)]*)\)/.exec(bundleScript())?.[1];
    expect([...bundled!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!).sort()).toEqual(referenced);
    const checked = /for file in ([^;]+); do\n\s*if \[\[ ! -f "assets\/Web\/Branding\/\$\{file\}" \]\]/.exec(packCheckStep())?.[1];
    expect(checked!.trim().split(/\s+/).sort()).toEqual(referenced);
  });
});

// The pack's `Web/Audio/` is held to the SoundRegistry by `Scripts/check-audio-pack.mjs`, which needs
// the private pack and so runs only where the pack is: in the bundle script, in dev and inside the web
// image build, and in CI's pack check. This holds each of those to running it.
describe('the audio pack', () => {
  it('is a required subtree of the bundle script', () => {
    expect(bundledSubtrees()).toContain('Web/Audio:Audio:required');
  });

  it("is a subtree CI's pack check requires", () => {
    expect(subtreesCheckedInCI()).toContain('Web/Audio');
  });

  it("is checked by the bundle script and CI's pack check", () => {
    expect(bundleScript()).toMatch(/\bnode "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/check-audio-pack\.mjs"/);
    expect(packCheckStep()).toMatch(/\bnode Scripts\/check-audio-pack\.mjs packages\/core\/data\/SoundRegistry\.json assets\/Web\/Audio$/m);
  });

  it('is checked inside the web image build, whose `COPY Scripts/` line carries the checker', () => {
    expect(copiedIntoWebImage()).toContain('Scripts/check-audio-pack.mjs');
  });
});

// The maps' pictures are taken from a bundled pack (`takeMapPictures` in the editor), so the bundle script
// takes a pack without them. CI's pack check is what asks for the clouds and for every committed sector's.
describe("the maps' pictures", () => {
  it("are a subtree the bundle script and CI's pack check require", () => {
    expect(bundledSubtrees()).toContain('Web/Maps:Maps:required');
    expect(subtreesCheckedInCI()).toContain('Web/Maps');
  });

  it("are asked for by CI's pack check, which names each sector without one and each cloud", () => {
    const pack = mkdtempSync(join(tmpdir(), 'somnio-map-pack-'));
    onTestFinished(() => rmSync(pack, { recursive: true }));
    symlinkSync(resolve(REPO_ROOT, 'packages'), join(pack, 'packages'));
    mkdirSync(join(pack, 'assets/Web/Maps'), { recursive: true });
    const maps = /\n( *for file in cloud\.webp [\s\S]*?\n *if \[\[ "\$unpictured" == 1 [^\n]*)/.exec(packCheckStep())?.[1];
    expect(maps).toBeDefined();
    const check = (): { status: number | null; missing: string[] } => {
      const { status, stderr } = spawnSync('bash', ['-euo', 'pipefail', '-c', maps!], { cwd: pack, encoding: 'utf8' });
      return { status, missing: [...stderr.matchAll(/missing Web\/Maps\/(\S+)\.webp/g)].map((match) => match[1]!) };
    };
    const picture = (name: string): string => join(pack, 'assets/Web/Maps', `${name}.webp`);

    expect(check()).toEqual({ status: 1, missing: ['cloud'] });
    writeFileSync(picture('cloud'), '');
    expect(check()).toEqual({ status: 1, missing: ['cloud-night'] });
    writeFileSync(picture('cloud-night'), '');
    const sectors = committedSectors().map(({ name }) => name);
    for (const name of sectors) writeFileSync(picture(name), '');
    expect(check()).toEqual({ status: 0, missing: [] });
    for (const name of ['EdariaInn', 'Hive']) rmSync(picture(name));
    expect(check()).toEqual({ status: 1, missing: ['EdariaInn', 'Hive'] });
  });
});

// The models' `manifest.json`, which the client asks for each model under its hash by, is written by
// `Scripts/model-manifest.mjs` from the bundle script, in dev and inside the web image build.
describe('the model manifest', () => {
  it('is written by the bundle script over the models it copied', () => {
    expect(bundleScript()).toMatch(/\bnode "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/model-manifest\.mjs" "\$\{DEST\}\/Models"/);
  });

  it('is written inside the web image build, whose `COPY Scripts/` line carries the writer', () => {
    expect(copiedIntoWebImage()).toContain('Scripts/model-manifest.mjs');
  });
});
