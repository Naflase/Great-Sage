// Builds "Grand Sage.app" for this Mac and installs it in /Applications (npm run package).
//   --no-install      build only (the menu "Mettre à jour" builds while the Sage keeps running)
//   --install-only    install the last build, after --wait-pid <pid> has exited; --open reopens it
//   --public          the app for other people (npm run package:public): no sage-root.json (the user picks the cloned
//                     folder at first launch), no Claude Code binary (the user's own CLI is used), ad hoc signature,
//                     then release/Great-Sage-<version>-<arch>.dmg; never installed
// The app carries the interface and the brain; the voice runtime, settings.json and data/ stay in this project folder.
import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sageIconPng } from "../electron/trayIcon.js";

const APP_DIR = resolve(import.meta.dirname, "..");
const ROOT = resolve(APP_DIR, "..");
const OUT = join(APP_DIR, "release");
const NAME = "Grand Sage";
const BUNDLE_ID = "local.grand-sage.app";
const INSTALLED = `/Applications/${NAME}.app`;
/** Local signing identity (scripts/make-cert.sh): macOS then keeps the mic / Desktop permissions across updates. */
const IDENTITY = "Grand Sage (local)";

function signingIdentity(): string {
  const list = execFileSync("security", ["find-identity", "-p", "codesigning"], { encoding: "utf8" });
  if (list.includes(`"${IDENTITY}"`)) return IDENTITY;
  process.stdout.write(`Certificat « ${IDENTITY} » absent (scripts/make-cert.sh) : signature ad hoc, macOS redemandera les autorisations.\n`);
  return "-";
}

function makeIcon(): string {
  const set = join(OUT, "icon.iconset");
  rmSync(set, { recursive: true, force: true });
  mkdirSync(set, { recursive: true });
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${size}x${size}.png`), sageIconPng(size));
    writeFileSync(join(set, `icon_${size}x${size}@2x.png`), sageIconPng(size * 2));
  }
  const icns = join(OUT, "icon.icns");
  execFileSync("iconutil", ["-c", "icns", set, "-o", icns]);
  return icns;
}

/** Only files the running app needs: compiled code, production node_modules and package.json. */
const KEEP = /^\/(package\.json$|dist(\/|$)|node_modules(\/|$))/;

/**
 * Public build, after the prune (the packager's prune keeps every production module whatever `ignore` says): removes the
 * Agent SDK's platform packages (the Claude Code binary itself, Anthropic, all rights reserved), the development leftovers
 * a custom `ignore` lets through (node_modules/.bin with esbuild, .package-lock.json, the vite caches) and the empty scope
 * folders the prune leaves behind.
 */
function cleanPublicModules(buildPath: string): void {
  const modules = join(buildPath, "node_modules");
  const scope = join(modules, "@anthropic-ai");
  if (existsSync(scope)) {
    for (const name of readdirSync(scope)) if (name.startsWith("claude-agent-sdk-")) rmSync(join(scope, name), { recursive: true, force: true });
  }
  if (!existsSync(modules)) return;
  for (const name of readdirSync(modules)) {
    const dir = join(modules, name);
    if (name.startsWith(".")) rmSync(dir, { recursive: true, force: true });
    else if (name.startsWith("@") && statSync(dir).isDirectory() && readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
  }
}

/** The macOS permission prompts, per system language (native InfoPlist.strings, picked by macOS itself). */
const PERMISSION_TEXTS: Record<"en" | "fr", { NSMicrophoneUsageDescription: string; NSAppleEventsUsageDescription: string }> = {
  en: {
    NSMicrophoneUsageDescription: "The Great Sage listens to your voice to understand your requests (wake word \u201cGreat Sage\u201d).",
    NSAppleEventsUsageDescription: "The Great Sage only reads the title of the active tab to stay quiet during a video. Nothing is recorded or sent.",
  },
  fr: {
    NSMicrophoneUsageDescription: "Le Grand Sage écoute ta voix pour comprendre tes demandes (mot d'éveil « Grand Sage »).",
    NSAppleEventsUsageDescription: "Le Grand Sage lit seulement le titre de l'onglet actif pour se taire pendant une vidéo. Rien n'est enregistré ni envoyé.",
  },
};

function writePermissionTexts(bundle: string): void {
  for (const [lang, texts] of Object.entries(PERMISSION_TEXTS)) {
    const dir = join(bundle, "Contents", "Resources", `${lang}.lproj`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "InfoPlist.strings"), Object.entries(texts).map(([k, v]) => `${k} = ${JSON.stringify(v)};\n`).join(""));
  }
}

const flag = (name: string) => process.argv.includes(name);
const ARCH = process.arch === "arm64" ? "arm64" : "x64";
const BUILT = join(OUT, `${NAME}-darwin-${ARCH}`, `${NAME}.app`);
/** The public build has its own folder: it never replaces the personal build that --install-only installs. */
const OUT_PUBLIC = join(OUT, "public");
const VERSION = (JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8")) as { version: string }).version;

async function waitForExit(pid: number, timeoutMs = 60_000): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`--wait-pid invalide : ${pid}`); // 0 would mean "my own group"
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      process.kill(pid, 0);
    } catch {
      return; // gone
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`le Grand Sage (pid ${pid}) ne s'est pas fermé : rien n'est remplacé.`);
}

function install(bundle: string): void {
  if (existsSync(INSTALLED)) {
    const id = execFileSync("defaults", ["read", `${INSTALLED}/Contents/Info`, "CFBundleIdentifier"], { encoding: "utf8" }).trim();
    if (id !== BUNDLE_ID) throw new Error(`${INSTALLED} existe déjà et n'est pas le Grand Sage (${id}) : rien n'est remplacé.`);
    rmSync(INSTALLED, { recursive: true, force: true });
  }
  execFileSync("ditto", [bundle, INSTALLED]);
  process.stdout.write(`Installé : ${INSTALLED}\n`);
}

/** release/Great-Sage-<version>-<arch>.dmg: the app and an /Applications link, compressed (hdiutil, built into macOS). */
function makeDmg(bundle: string): string {
  const dmg = join(OUT, `Great-Sage-${VERSION}-${ARCH}.dmg`);
  const stage = join(OUT_PUBLIC, "dmg");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  execFileSync("ditto", [bundle, join(stage, `${NAME}.app`)]);
  symlinkSync("/Applications", join(stage, "Applications"));
  rmSync(dmg, { force: true });
  execFileSync("hdiutil", ["create", "-volname", `Great Sage ${VERSION}`, "-srcfolder", stage, "-fs", "HFS+",
    "-format", "UDZO", "-imagekey", "zlib-level=9", "-ov", dmg], { stdio: "inherit" });
  rmSync(stage, { recursive: true, force: true });
  return dmg;
}

/** The public app: no machine path, no Claude Code binary; unsigned for Apple (no Developer ID), ad hoc signed to launch on Apple Silicon. */
async function buildPublic(): Promise<void> {
  mkdirSync(OUT_PUBLIC, { recursive: true });
  const [appPath] = await packager({
    dir: APP_DIR,
    out: OUT_PUBLIC,
    name: NAME,
    appBundleId: BUNDLE_ID,
    appVersion: VERSION,
    platform: "darwin",
    arch: ARCH,
    icon: makeIcon(),
    overwrite: true,
    asar: false, // same layout as the personal build
    prune: true,
    ignore: (p: string) => p !== "" && !KEEP.test(p),
    afterPrune: [({ buildPath }) => cleanPublicModules(buildPath)],
    extendInfo: {
      LSUIElement: true,
      CFBundleDevelopmentRegion: "en",
      CFBundleLocalizations: Object.keys(PERMISSION_TEXTS),
      ...PERMISSION_TEXTS.en,
    },
  });
  const bundle = join(appPath, `${NAME}.app`);
  const app = join(bundle, "Contents", "Resources", "app");
  if (existsSync(join(app, "sage-root.json"))) throw new Error("sage-root.json dans l'app publique : construction arrêtée.");
  if (existsSync(join(app, "node_modules", "@anthropic-ai", `claude-agent-sdk-darwin-${ARCH}`))) {
    throw new Error("binaire Claude Code dans l'app publique : construction arrêtée.");
  }
  writePermissionTexts(bundle);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
  process.stdout.write(`Construit : ${bundle}\n`);
  const dmg = makeDmg(bundle);
  process.stdout.write(`Image disque : ${dmg} (${(statSync(dmg).size / 1_048_576).toFixed(1)} Mo)\n`);
}

/** A portable Windows build; installation and macOS signing tools are not used. */
async function buildWindows(publicBuild: boolean): Promise<void> {
  const out = publicBuild ? OUT_PUBLIC : OUT;
  mkdirSync(out, { recursive: true });
  const [appPath] = await packager({
    dir: APP_DIR,
    out,
    name: NAME,
    appBundleId: BUNDLE_ID,
    appVersion: VERSION,
    platform: "win32",
    arch: "x64",
    overwrite: true,
    asar: false,
    prune: true,
    ignore: (p: string) => p !== "" && !KEEP.test(p),
    ...(publicBuild ? {
      afterPrune: [({ buildPath }) => cleanPublicModules(buildPath)],
    } : {
      afterCopy: [({ buildPath }) => writeFileSync(join(buildPath, "sage-root.json"), JSON.stringify({ root: ROOT }))],
    }),
  });
  process.stdout.write(`Portable Windows build: ${join(appPath, `${NAME}.exe`)}\n`);
}

async function main(): Promise<void> {
  if (flag("--windows") || process.platform === "win32") {
    if (flag("--install-only")) throw new Error("Windows builds are portable folders; --install-only is macOS-only.");
    return buildWindows(flag("--public"));
  }
  if (flag("--public")) return buildPublic();
  if (flag("--install-only")) {
    const i = process.argv.indexOf("--wait-pid");
    if (i >= 0) await waitForExit(Number(process.argv[i + 1]));
    if (!existsSync(BUILT)) throw new Error(`aucune version construite dans ${BUILT}`);
    install(BUILT);
    if (flag("--open")) execFileSync("open", [INSTALLED]);
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const [appPath] = await packager({
    dir: APP_DIR,
    out: OUT,
    name: NAME,
    appBundleId: BUNDLE_ID,
    appVersion: "1.0.0",
    platform: "darwin",
    arch: process.arch === "arm64" ? "arm64" : "x64",
    icon: makeIcon(),
    overwrite: true,
    asar: false, // the Agent SDK starts its bundled Claude Code binary from node_modules
    prune: true,
    ignore: (p: string) => p !== "" && !KEEP.test(p),
    extendInfo: {
      LSUIElement: true, // menu-bar app: no Dock icon
      // English is the default text; macOS shows the lproj text below that matches the system language.
      CFBundleDevelopmentRegion: "en",
      CFBundleLocalizations: Object.keys(PERMISSION_TEXTS),
      ...PERMISSION_TEXTS.en,
    },
    afterCopy: [({ buildPath }) => writeFileSync(join(buildPath, "sage-root.json"), JSON.stringify({ root: ROOT }))],
  });
  const bundle = join(appPath, `${NAME}.app`);
  writePermissionTexts(bundle); // before the signature, which seals the bundle's resources
  // Required on Apple Silicon once the bundle has been modified; the local identity keeps permissions stable.
  execFileSync("codesign", ["--force", "--deep", "--sign", signingIdentity(), bundle]);
  process.stdout.write(`Construit : ${bundle}\n`);

  if (flag("--no-install")) return;
  install(bundle);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
