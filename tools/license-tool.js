#!/usr/bin/env node
'use strict';

// Outil ÉDITEUR (jamais livré dans l'installateur) : génère la paire de clés et émet les licences.
//
//   node tools/license-tool.js keygen  <dossier-hors-depot>
//   node tools/license-tool.js issue   --key <private.pem> --customer "Cabinet X" [--machine XXXXX-XXXXX-XXXXX-XXXXX] [--expires AAAA-MM-JJ] --out licence.kclic
//   node tools/license-tool.js verify  <licence.kclic>

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { signLicense, verifyLicense } = require('../license');

const repoRoot = path.resolve(__dirname, '..');
const fail = message => { console.error(`Erreur : ${message}`); process.exit(1); };

function args(list) {
  const result = {};
  for (let i = 0; i < list.length; i += 2) {
    if (!list[i].startsWith('--') || list[i + 1] === undefined) fail(`argument invalide : ${list[i]}`);
    result[list[i].slice(2)] = list[i + 1];
  }
  return result;
}

function keygen(folder) {
  if (!folder) fail('indiquez un dossier hors du dépôt pour la clé privée.');
  const target = path.resolve(folder);
  if (target === repoRoot || target.startsWith(repoRoot + path.sep)) fail('la clé privée ne doit pas être dans le dépôt.');
  fs.mkdirSync(target, { recursive: true });
  const privatePath = path.join(target, 'kine-clinic-licence-PRIVEE.pem');
  if (fs.existsSync(privatePath)) fail(`${privatePath} existe déjà : refus d'écraser une clé existante.`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  const keyFile = path.join(repoRoot, 'license-public-key.js');
  fs.writeFileSync(keyFile, `'use strict';\n\n// Clé PUBLIQUE de licence (Ed25519). Générée par tools/license-tool.js. La clé privée n'est JAMAIS dans le dépôt.\nmodule.exports = { PUBLIC_KEY_PEM: ${JSON.stringify(publicPem)} };\n`);
  console.log(`Clé privée : ${privatePath}  (SAUVEGARDEZ-LA ; sans elle, plus aucune licence ne peut être émise)`);
  console.log(`Clé publique écrite dans ${keyFile}. Reconstruisez l'installateur pour l'embarquer.`);
}

function issue(options) {
  if (!options.key || !options.customer || !options.out) fail('--key, --customer et --out sont obligatoires.');
  if (options.expires && !/^\d{4}-\d{2}-\d{2}$/.test(options.expires)) fail('--expires doit être au format AAAA-MM-JJ.');
  if (options.machine && !/^[A-Za-z0-9-]{8,40}$/.test(options.machine)) fail('--machine invalide (code affiché dans l’application, page Licence).');
  const today = new Date();
  const issuedAt = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const text = signLicense({
    id: crypto.randomUUID(), customer: options.customer, issuedAt,
    expiresAt: options.expires || null, machineId: options.machine || null
  }, fs.readFileSync(options.key, 'utf8'));
  fs.writeFileSync(options.out, text);
  console.log(`Licence écrite : ${options.out}`);
  console.log(`Client : ${options.customer} | Expiration : ${options.expires || 'illimitée'} | Machine : ${options.machine || 'non liée'}`);
}

function verify(file) {
  if (!file) fail('indiquez le fichier de licence.');
  const { PUBLIC_KEY_PEM } = require('../license-public-key');
  const checked = verifyLicense(fs.readFileSync(file, 'utf8'), PUBLIC_KEY_PEM);
  if (checked.error) fail(checked.error);
  console.log(JSON.stringify(checked.payload, null, 2));
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'keygen') keygen(rest[0]);
else if (command === 'issue') issue(args(rest));
else if (command === 'verify') verify(rest[0]);
else fail('commande attendue : keygen | issue | verify');
