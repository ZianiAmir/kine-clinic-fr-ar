'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const outDir = path.join(root, 'dist');
const setupName = `KINE-CLINIC-${pkg.version}-Windows-x64-Setup.exe`;
const setupPath = path.join(outDir, setupName);
const electronBuilder = require.resolve('electron-builder/cli.js');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} a échoué avec le code ${result.status}.`);
}

function assertLicenseKeyConfigured() {
  const { PUBLIC_KEY_PEM } = require(path.join(root, 'license-public-key.js'));
  if (!PUBLIC_KEY_PEM || !PUBLIC_KEY_PEM.includes('BEGIN PUBLIC KEY')) {
    throw new Error('Clé publique de licence absente. Exécutez « npm run license:keygen -- <dossier hors dépôt> » avant de construire l’installateur.');
  }
  if (!fs.existsSync(path.join(root, 'LICENSE.txt'))) throw new Error('LICENSE.txt est introuvable.');
}

function main() {
  assertLicenseKeyConfigured();
  if (process.platform === 'win32') {
    run(process.execPath, [electronBuilder, '--win', 'nsis', '--x64']);
    console.log(`Installateur créé : ${setupPath}`);
    return;
  }

  const makensis = spawnSync('makensis', ['-VERSION'], { encoding: 'utf8' });
  if (makensis.error || makensis.status !== 0) {
    throw new Error('Sur Linux, installez NSIS (commande makensis) avant de construire le setup Windows.');
  }

  run(process.execPath, [electronBuilder, '--dir', '--win', '--x64']);
  const appSource = path.join(outDir, 'win-unpacked');
  if (!fs.existsSync(path.join(appSource, 'KINE-CLINIC.exe')) || !fs.existsSync(path.join(appSource, 'resources', 'app.asar'))) {
    throw new Error('Le dossier Windows unpacked est incomplet; création du setup annulée.');
  }

  fs.rmSync(setupPath, { force: true });
  run('makensis', [
    `-DAPP_VERSION=${pkg.version}`,
    `-DAPP_SOURCE=${appSource}`,
    `-DAPP_ICON=${path.join(root, 'assets', 'kine-clinic.ico')}`,
    `-DLICENSE_FILE=${path.join(root, 'LICENSE.txt')}`,
    `-DOUT_FILE=${setupPath}`,
    path.join(root, 'build', 'installer.nsi')
  ]);
  console.log(`Installateur créé : ${setupPath}`);
}

try {
  main();
} catch (error) {
  console.error(`Échec de la création de l’installateur : ${error.message}`);
  process.exitCode = 1;
}
