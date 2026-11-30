'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Must match package.json desktopName: Electron uses it as the Wayland app_id and X11 WM_CLASS.
const DESKTOP_ID = 'pokemon-showdown-evolved';
const MARKER = 'X-Showdown-Desktop-Managed=true';
const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const ICON_DIR = path.join(__dirname, '..', 'renderer', 'assets', 'icons');

// https://specifications.freedesktop.org/desktop-entry-spec/latest/exec-variables.html
function quoteExec(arg) {
  return /^[A-Za-z0-9/._+-]+$/.test(arg) ? arg : `"${arg.replace(/["`$\\]/g, '\\$&')}"`;
}

function desktopEntry(exec) {
  // Hidden from menus: the entry only lets the desktop match windows to this icon.
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Pokemon Showdown Evolved',
    `Exec=${exec.map(quoteExec).join(' ')}`,
    `Icon=${DESKTOP_ID}`,
    `StartupWMClass=${DESKTOP_ID}`,
    'Terminal=false',
    'NoDisplay=true',
    MARKER,
    '',
  ].join('\n');
}

function writeIfChanged(file, data) {
  try {
    if (fs.readFileSync(file).equals(Buffer.from(data))) return false;
  } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return true;
}

// Wayland desktops (GNOME in particular) ignore BrowserWindow's icon and take it from the
// .desktop file named after the app_id. AppImage and tar.gz builds install no such file,
// so register a hidden one with the icons in the user's data directory.
function registerLinuxDesktop({ app, env = process.env, platform = process.platform, home = os.homedir(), argv = process.argv }) {
  if (platform !== 'linux' || env.SHOWDOWN_DESKTOP_USER_DATA !== undefined) return { skipped: true };
  const dataHome = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME)
    ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  const entryFile = path.join(dataHome, 'applications', `${DESKTOP_ID}.desktop`);
  try {
    if (!fs.readFileSync(entryFile, 'utf8').includes(MARKER)) return { skipped: true };
  } catch {}

  const exec = app.isPackaged ? [env.APPIMAGE || process.execPath] : [process.execPath, app.getAppPath()];
  // electron-builder's AppImage entry passes --no-sandbox; otherwise keep the flag this run used.
  if (env.APPIMAGE || argv.includes('--no-sandbox')) exec.push('--no-sandbox');
  let changed = false;
  for (const size of ICON_SIZES) {
    const name = `${size}x${size}`;
    const icon = fs.readFileSync(path.join(ICON_DIR, `${name}.png`));
    changed = writeIfChanged(path.join(dataHome, 'icons', 'hicolor', name, 'apps', `${DESKTOP_ID}.png`), icon) || changed;
  }
  changed = writeIfChanged(entryFile, desktopEntry(exec)) || changed;
  return { skipped: false, changed, entryFile };
}

module.exports = { registerLinuxDesktop, desktopEntry, DESKTOP_ID, ICON_DIR };
