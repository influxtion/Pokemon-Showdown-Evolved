'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerLinuxDesktop, desktopEntry, DESKTOP_ID, ICON_DIR } = require('../app/linux-desktop');
const pkg = require('../package.json');

function tempHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linux-desktop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const packaged = { isPackaged: true, getAppPath: () => '/unused' };

test('desktop ID matches package.json desktopName, which Electron uses as the app_id', () => {
  assert.equal(pkg.desktopName, `${DESKTOP_ID}.desktop`);
});

test('every registered icon size ships as a square PNG', () => {
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    const png = fs.readFileSync(path.join(ICON_DIR, `${size}x${size}.png`));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('registers a hidden entry and hicolor icons for an AppImage, then leaves them unchanged', (t) => {
  const home = tempHome(t);
  const env = { APPIMAGE: '/home/player/Apps/Pokemon Showdown Evolved.AppImage' };
  const first = registerLinuxDesktop({ app: packaged, env, platform: 'linux', home });
  assert.equal(first.changed, true);
  const entry = fs.readFileSync(path.join(home, '.local/share/applications', `${DESKTOP_ID}.desktop`), 'utf8');
  assert.match(entry, /^Exec="\/home\/player\/Apps\/Pokemon Showdown Evolved\.AppImage" --no-sandbox$/m);
  assert.match(entry, new RegExp(`^StartupWMClass=${DESKTOP_ID}$`, 'm'));
  assert.match(entry, new RegExp(`^Icon=${DESKTOP_ID}$`, 'm'));
  assert.match(entry, /^NoDisplay=true$/m);
  assert.ok(fs.existsSync(path.join(home, '.local/share/icons/hicolor/512x512/apps', `${DESKTOP_ID}.png`)));
  assert.equal(registerLinuxDesktop({ app: packaged, env, platform: 'linux', home }).changed, false);
});

test('honours XDG_DATA_HOME and quotes Exec special characters', (t) => {
  const home = tempHome(t);
  const dataHome = path.join(home, 'data');
  registerLinuxDesktop({ app: packaged, env: { XDG_DATA_HOME: dataHome, APPIMAGE: '/opt/a"b$c.AppImage' }, platform: 'linux', home });
  const entry = fs.readFileSync(path.join(dataHome, 'applications', `${DESKTOP_ID}.desktop`), 'utf8');
  assert.match(entry, /^Exec="\/opt\/a\\"b\\\$c\.AppImage" --no-sandbox$/m);
});

test('leaves an entry it did not write alone', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.local/share/applications', `${DESKTOP_ID}.desktop`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '[Desktop Entry]\nName=Mine\n');
  assert.equal(registerLinuxDesktop({ app: packaged, env: {}, platform: 'linux', home }).skipped, true);
  assert.equal(fs.readFileSync(file, 'utf8'), '[Desktop Entry]\nName=Mine\n');
});

test('skips other platforms and isolated test profiles', (t) => {
  const home = tempHome(t);
  assert.equal(registerLinuxDesktop({ app: packaged, env: {}, platform: 'darwin', home }).skipped, true);
  assert.equal(registerLinuxDesktop({ app: packaged, env: { SHOWDOWN_DESKTOP_USER_DATA: '/tmp/p' }, platform: 'linux', home }).skipped, true);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('development runs point Exec at Electron and the app directory', () => {
  assert.match(desktopEntry(['/repo/node_modules/electron/dist/electron', '/repo']), /^Exec=\/repo\/node_modules\/electron\/dist\/electron \/repo$/m);
});
