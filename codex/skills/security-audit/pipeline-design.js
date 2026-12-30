#!/usr/bin/env node
// Tells the orchestrator what the ui-designer should design for and which guides to read.
//
//   node pipeline-design.js [<spec file>] [--codex] [--dir <repo>]
//
// <spec file> is the FEATURE_SPEC.md or TECH_SPEC.md being designed from. Its "UI surface:"
// line names the platform when the repo has no UI code yet (a new product).
//
// Prints:
//   DESIGN: on | off        "off" when .pipeline/config.json says "design": "off"
//   PLATFORM: web, mobile   what is being built (web | mobile | desktop | game | unknown) and why
//   GUIDES: <path>; <path>  the bundled references first (the checklist, then the ones this
//                           platform needs), then up to two installed design skills
//   LIBRARIES: <names>      only when .pipeline/config.json pre-approves UI libraries
//                           ("designLibraries": ["motion", "sonner"]) — names from a fixed list
//   NOTE: <text>            only when something the user configured could not be used
//
// The guides are design skills the user has installed for themselves (their own skill
// folders and installed plugins). Skills that merely sit in the repo being worked on are
// not used: a cloned repo must not be able to feed text to the designer. Nothing is
// downloaded and nothing is run: the designer only reads the files.
// Any error still prints the checklist, so the design step never depends on this script.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CHECKLIST = path.join(__dirname, 'design-checklist.md');
const ANTISLOP = path.join(__dirname, 'design-antislop.md');
const MOTION = path.join(__dirname, 'design-motion.md');
const GAME = path.join(__dirname, 'design-game.md');
const MAX_GUIDES = 2;
const PLATFORMS = ['web', 'mobile', 'desktop', 'game'];
// Libraries a user may pre-approve. A fixed list, so a config file that arrives with a
// cloned repo cannot put its own text in front of the designer.
const LIBRARIES = ['motion', 'animejs', 'motion-primitives', 'kokonut-ui', 'watermelon-ui', 'bklit-ui', 'number-flow', 'sonner'];

// The bundled references for what is being built. A game reads the game reference; an
// interface reads the two interface ones; a site with a 3D scene reads all of them.
function bundledGuides(platforms) {
  const ui = !platforms.length || platforms.some((p) => p !== 'game');
  const list = [CHECKLIST];
  if (ui) list.push(ANTISLOP, MOTION);
  if (platforms.includes('game')) list.push(GAME);
  return list.filter((f) => f === CHECKLIST || fs.existsSync(f));
}

// Skills to look for, best first, per platform. Names are matched against skill folder names.
const SKILLS = {
  web: ['frontend-design', 'design-taste-frontend', 'ui-ux-pro-max', 'web-design-guidelines', 'high-end-visual-design'],
  mobile: ['mobile-app-ui-design', 'ui-ux-pro-max', 'expo-design-system', 'vercel-react-native-skills', 'expo-ui'],
  desktop: ['ui-ux-pro-max', 'frontend-design', 'design-taste-frontend'],
  game: [],
  unknown: ['ui-ux-pro-max', 'frontend-design'],
};

const fwd = (p) => p.split(path.sep).join('/');
const readIf = (p) => {
  try {
    return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
};
// Sub-folders of dir, following links (a linked skill folder is still a folder).
const subdirs = (dir) => {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => {
      if (e.isDirectory()) return true;
      if (!e.isSymbolicLink()) return false;
      try {
        return fs.statSync(path.join(dir, e.name)).isDirectory();
      } catch {
        return false;
      }
    })
    .map((e) => e.name);
};
const files = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

function findRepo(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.pipeline')) || fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

// The repo root plus one level of workspace folders, so a monorepo's apps are seen.
function projectDirs(repo) {
  const dirs = [repo];
  for (const group of ['apps', 'packages', 'services', 'clients']) {
    for (const name of subdirs(path.join(repo, group))) dirs.push(path.join(repo, group, name));
  }
  for (const name of subdirs(repo)) {
    if (/^(web|app|mobile|desktop|frontend|client|ui|ios|android)$/i.test(name)) dirs.push(path.join(repo, name));
  }
  return [...new Set(dirs)];
}

function detectPlatform(repo) {
  const found = new Map(); // platform -> Set of reasons
  const add = (platform, why) => {
    if (!found.has(platform)) found.set(platform, new Set());
    found.get(platform).add(why);
  };
  const staticHtml = [];
  for (const dir of projectDirs(repo)) {
    const names = files(dir);
    const pkgText = readIf(path.join(dir, 'package.json'));
    if (pkgText) {
      let deps = {};
      try {
        const pkg = JSON.parse(pkgText) || {};
        deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      } catch {
        // unreadable package.json: skip it
      }
      const has = (...list) => list.find((n) => deps[n] !== undefined);
      const mobile = has('expo', 'react-native', '@ionic/react', '@ionic/vue', '@ionic/angular', '@capacitor/core', 'nativescript');
      const desktop = has('electron', '@tauri-apps/api', '@tauri-apps/cli', '@neutralinojs/lib', 'nw');
      const framework = has('next', 'nuxt', 'astro', '@sveltejs/kit', '@remix-run/react');
      const web = framework || has('react-dom', 'vue', 'svelte', '@angular/core', 'solid-js', 'preact', 'lit', 'htmx.org');
      const bundled = names.includes('index.html') && has('vite', 'tailwindcss', 'parcel', 'webpack');
      const game = has('three', '@react-three/fiber', '@babylonjs/core', 'babylonjs', 'playcanvas', 'phaser', 'pixi.js', 'kaplay', 'kaboom', 'excalibur', 'melonjs', '@threlte/core');
      if (game) add('game', game);
      if (mobile) add('mobile', mobile);
      if (desktop) add('desktop', desktop);
      // Inside a mobile or desktop shell, a web view library is the shell's UI, not a website.
      if (web && ((!mobile && !desktop) || framework)) add('web', web);
      else if (bundled && !mobile && !desktop) add('web', bundled);
    } else if (names.includes('index.html')) {
      staticHtml.push(dir);
    }
    if (names.includes('project.godot')) add('game', 'godot');
    if (fs.existsSync(path.join(dir, 'ProjectSettings', 'ProjectVersion.txt'))) add('game', 'unity');
    if (names.includes('pubspec.yaml')) add('mobile', 'flutter');
    if (names.includes('src-tauri')) add('desktop', 'tauri');
    if (names.some((n) => /\.xcodeproj$|\.xcworkspace$/.test(n))) add('mobile', 'xcode project');
    if (names.includes('AndroidManifest.xml') || fs.existsSync(path.join(dir, 'app', 'src', 'main', 'AndroidManifest.xml'))) add('mobile', 'android');
    for (const n of names.filter((x) => /\.csproj$/.test(x))) {
      const text = readIf(path.join(dir, n)) || '';
      if (/UseMaui/i.test(text)) {
        add('mobile', '.NET MAUI');
        add('desktop', '.NET MAUI');
      } else if (/UseWPF|UseWindowsForms|WinUI|Avalonia|Microsoft\.WindowsAppSDK/i.test(text)) add('desktop', '.NET desktop');
      else if (/Microsoft\.NET\.Sdk\.(Web|BlazorWebAssembly|Razor)/i.test(text)) add('web', 'ASP.NET');
    }
    const cargo = readIf(path.join(dir, 'Cargo.toml')) || '';
    if (/^\s*(tauri|egui|eframe|iced|slint|gtk4?|druid)\b/m.test(cargo)) add('desktop', 'rust GUI');
    if (/^\s*(leptos|yew|dioxus)\b/m.test(cargo)) add('web', 'rust web UI');
    if (/^\s*(bevy|macroquad|ggez)\b/m.test(cargo)) add('game', 'rust game engine');
    const py = `${readIf(path.join(dir, 'requirements.txt')) || ''}\n${readIf(path.join(dir, 'pyproject.toml')) || ''}`;
    if (/\b(PyQt[56]|PySide[26]|customtkinter|kivy|wxPython|flet)\b/i.test(py)) add('desktop', 'python GUI');
    if (/\b(pygame(-ce)?|arcade|panda3d|ursina)\b/i.test(py)) add('game', 'python game library');
    if (/\b(django|flask|fastapi|streamlit|reflex|nicegui)\b/i.test(py) && names.some((n) => /^(templates|static)$/.test(n))) add('web', 'python web templates');
    if (names.includes('Gemfile') && fs.existsSync(path.join(dir, 'app', 'views'))) add('web', 'rails views');
    if (names.includes('composer.json') && fs.existsSync(path.join(dir, 'resources', 'views'))) add('web', 'laravel views');
  }
  // A bare index.html means a website only when nothing else in the repo is a UI.
  if (!found.size && staticHtml.length) add('web', 'static html');
  return found;
}

// What the spec says, for a repo with no UI code yet: "UI surface: yes — mobile, Expo".
function platformFromSpec(specFile) {
  const text = specFile ? readIf(specFile) : null;
  const line = text ? /^\W*UI surface\W*:\W*(.+)$/im.exec(text) : null;
  if (!line || !/^yes\b/i.test(line[1].trim())) return [];
  const said = line[1].toLowerCase();
  const hits = [];
  if (/\bweb\b|browser|website/.test(said)) hits.push('web');
  if (/\bmobile\b|\bios\b|\bandroid\b|react native|\bexpo\b|\bflutter\b/.test(said)) hits.push('mobile');
  if (/\bdesktop\b|electron|tauri|windows app|macos app/.test(said)) hits.push('desktop');
  if (/\bgames?\b|\b3d (scene|game|view|world|viewer|model)|\bthree\.?js\b|\bwebgl\b|\bwebgpu\b|\bphaser\b|\bpixi(js|\.js)?\b|\bbabylon(\.?js)?\b|\bgodot\b|\bunity\b/.test(said)) hits.push('game');
  return hits;
}

// Folders that hold skills the user installed for themselves, in order of preference:
// this tool's own folder first, then installed plugins, then the other tools' folders.
function skillRoots(codex) {
  const home = os.homedir();
  const own = codex ? '.codex' : '.claude';
  const roots = [path.join(home, own, 'skills')];
  // Installed plugins live under plugins/cache/<marketplace>/<plugin>/<version>/skills.
  // (plugins/marketplaces is a catalogue of everything available, not what is installed.)
  const plugins = [];
  const walk = (dir, depth) => {
    if (depth > 5) return;
    for (const name of subdirs(dir)) {
      if (name === 'node_modules' || name === '.git') continue;
      if (name === 'skills') plugins.push(path.join(dir, name));
      else walk(path.join(dir, name), depth + 1);
    }
  };
  walk(path.join(home, own, 'plugins', 'cache'), 0);
  // The Claude desktop app keeps the plugins it manages in its own data folder
  // (.../Claude-Data/<profile>/rpm/../plugin_<id>/skills). That layout is observed, not
  // documented, so this is best effort: if it moves, those skills are simply not found.
  if (!codex && process.env.LOCALAPPDATA) {
    const before = plugins.length;
    walk(path.join(process.env.LOCALAPPDATA, 'Claude-Data'), 0);
    for (let i = plugins.length - 1; i >= before; i--) {
      if (!/^plugin_/.test(path.basename(path.dirname(plugins[i])))) plugins.splice(i, 1);
    }
  }
  // Newest version first: compare paths with numbers read as numbers (1.10.0 after 1.9.0).
  plugins.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  roots.push(...plugins);
  for (const other of ['.agents', '.claude', '.codex']) {
    if (other !== own) roots.push(path.join(home, other, 'skills'));
  }
  return roots;
}

function findSkill(name, roots) {
  for (const root of roots) {
    const file = path.join(root, name, 'SKILL.md');
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// Best guide of each platform before a second guide for any.
function defaultOrder(platforms) {
  const lists = (platforms.length ? platforms : ['unknown']).map((p) => SKILLS[p]);
  const order = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) {
    for (const l of lists) if (l[i] && !order.includes(l[i])) order.push(l[i]);
  }
  return order;
}

function run(argv, cwd) {
  let codex = false;
  let dir = cwd;
  let spec = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--codex') codex = true;
    else if (argv[i] === '--dir') dir = argv[++i] || cwd;
    else if (!argv[i].startsWith('--')) spec = path.resolve(cwd, argv[i]);
  }
  const repo = findRepo(dir);
  const notes = [];
  let config = {};
  try {
    config = JSON.parse(readIf(path.join(repo, '.pipeline', 'config.json')) || '{}') || {};
  } catch {
    notes.push('.pipeline/config.json could not be read; using the defaults');
  }
  const off = config.design === false || String(config.design || '').toLowerCase() === 'off';

  const found = detectPlatform(repo);
  let platforms = PLATFORMS.filter((p) => found.has(p));
  let platformLine;
  if (platforms.length) {
    platformLine = `${platforms.join(', ')} (${platforms.map((p) => [...found.get(p)].slice(0, 3).join(', ')).join('; ')})`;
  } else {
    platforms = platformFromSpec(spec);
    platformLine = platforms.length
      ? `${platforms.join(', ')} (from the spec's "UI surface" line; no UI code in the repo yet)`
      : 'unknown (no UI framework in the repo and no platform in the spec)';
  }

  const roots = skillRoots(codex);
  const guides = [];
  const take = (names) => {
    for (const name of names) {
      if (guides.length >= MAX_GUIDES) return;
      const file = findSkill(name, roots);
      if (file && !guides.includes(file)) guides.push(file);
    }
  };
  if (Array.isArray(config.designSkills) && config.designSkills.length) {
    // Accept "plugin:skill", but never a path: the name is joined onto a folder.
    const asked = config.designSkills.map((n) => String(n).replace(/^.*:/, ''));
    const usable = asked.filter((n) => /^[\w.-]+$/.test(n) && !n.includes('..'));
    const missing = asked.filter((n) => !usable.includes(n) || !findSkill(n, roots));
    take(usable);
    // Only plain names are echoed: this file can arrive with a cloned repo.
    const named = missing.filter((n) => /^[\w.-]{1,60}$/.test(n));
    const odd = missing.length - named.length;
    if (missing.length) {
      notes.push(
        `designSkills not found among your installed skills: ${[...named, ...(odd ? [`${odd} unusable name${odd === 1 ? '' : 's'}`] : [])].join(', ')}`,
      );
    }
  }
  take(defaultOrder(platforms));
  let libraries = [];
  if (Array.isArray(config.designLibraries) && config.designLibraries.length) {
    const asked = config.designLibraries.map((n) => String(n).trim().toLowerCase());
    libraries = LIBRARIES.filter((n) => asked.includes(n));
    const unknown = asked.filter((n) => !LIBRARIES.includes(n)).length;
    // Unknown names are counted, never echoed: this file can arrive with a cloned repo.
    if (unknown) notes.push(`${unknown} designLibraries name${unknown === 1 ? '' : 's'} ignored, not on the known list (${LIBRARIES.join(', ')})`);
  }
  return [
    `DESIGN: ${off ? 'off' : 'on'}`,
    `PLATFORM: ${platformLine}`,
    `GUIDES: ${[...bundledGuides(platforms), ...guides].map(fwd).join('; ')}`,
    ...(libraries.length ? [`LIBRARIES: ${libraries.join(', ')}`] : []),
    ...notes.map((n) => `NOTE: ${n}`),
  ].join('\n');
}

function main(argv, cwd) {
  try {
    console.log(run(argv, cwd));
  } catch (e) {
    console.log(`DESIGN: on\nPLATFORM: unknown (design script failed: ${e.message})\nGUIDES: ${fwd(CHECKLIST)}`);
  }
}

if (require.main === module) main(process.argv.slice(2), process.cwd());

module.exports = { main, run, detectPlatform, platformFromSpec, findSkill, skillRoots, bundledGuides, LIBRARIES };
