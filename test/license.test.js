'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLicenseManager, signLicense, verifyLicense, DEMO_DAYS, DEMO_MAX_PATIENTS } = require('../license');

const keys = crypto.generateKeyPairSync('ed25519');
const publicPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
const privatePem = keys.privateKey.export({ type: 'pkcs8', format: 'pem' });
const other = crypto.generateKeyPairSync('ed25519');
const DAY = 24 * 60 * 60 * 1000;

function setup(startMs = Date.parse('2026-01-10T10:00:00')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kc-lic-'));
  const time = { ms: startMs };
  const settings = new Map();
  const manager = createLicenseManager({
    dataDir: dir, publicKeyPem: publicPem, getMachineCode: () => 'AAAAA-BBBBB-CCCCC-DDDDD',
    clock: () => new Date(time.ms), readSetting: key => settings.get(key) ?? null, writeSetting: (key, value) => settings.set(key, value)
  });
  return { dir, time, settings, manager };
}
const issue = (extra = {}) => signLicense({ id: 'L-1', customer: 'Cabinet Test', issuedAt: '2026-01-01', ...extra }, privatePem);

test('démo : actif à l’installation, patients limités, puis lecture seule après la durée', () => {
  const { time, manager } = setup();
  let status = manager.status();
  assert.equal(status.mode, 'demo');
  assert.equal(status.canWrite, true);
  assert.equal(status.maxPatients, DEMO_MAX_PATIENTS);
  assert.equal(status.daysLeft, DEMO_DAYS);
  assert.doesNotThrow(() => manager.assertCanAddPatient(DEMO_MAX_PATIENTS - 1));
  assert.throws(() => manager.assertCanAddPatient(DEMO_MAX_PATIENTS), /limitée à 20 patients/);
  time.ms += (DEMO_DAYS - 1) * DAY;
  assert.equal(manager.status().canWrite, true);
  time.ms += 2 * DAY;
  status = manager.status();
  assert.equal(status.mode, 'demo_expired');
  assert.equal(status.canWrite, false);
  assert.throws(() => manager.assertCanWrite(), /démonstration terminée/);
});

test('démo : supprimer le fichier d’état ne relance pas la période (miroir en base)', () => {
  const { dir, time, manager } = setup();
  manager.status();
  time.ms += (DEMO_DAYS + 1) * DAY;
  fs.rmSync(path.join(dir, 'licence-state.json'));
  assert.equal(manager.status().mode, 'demo_expired');
});

test('licence valide : illimitée, écriture autorisée, import persistant', () => {
  const { dir, manager } = setup();
  const status = manager.importLicense(issue());
  assert.equal(status.mode, 'licensed');
  assert.equal(status.maxPatients, null);
  assert.equal(status.customer, 'Cabinet Test');
  assert.doesNotThrow(() => manager.assertCanAddPatient(100000));
  assert.ok(fs.existsSync(path.join(dir, 'licence.kclic')));
});

test('licence : signature falsifiée, mauvaise clé, JSON invalide refusés', () => {
  const { manager } = setup();
  const genuine = JSON.parse(issue());
  const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(genuine.payload, 'base64url')), expiresAt: null, customer: 'Pirate' })).toString('base64url');
  assert.throws(() => manager.importLicense(JSON.stringify({ ...genuine, payload: forgedPayload })), /Signature de licence invalide/);
  assert.throws(() => manager.importLicense(signLicense({ id: 'X', customer: 'Y', issuedAt: '2026-01-01' }, other.privateKey.export({ type: 'pkcs8', format: 'pem' }))), /Signature de licence invalide/);
  assert.throws(() => manager.importLicense('pas du json'), /illisible/);
  assert.throws(() => manager.importLicense('{"payload":1}'), /illisible/);
  assert.equal(manager.status().mode, 'demo');
});

test('licence : liée à une machine, refus ailleurs', () => {
  const { manager } = setup();
  assert.throws(() => manager.importLicense(issue({ machineId: 'ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ' })), /autre ordinateur/);
  assert.equal(manager.importLicense(issue({ machineId: 'aaaaa bbbbb-ccccc-ddddd' })).mode, 'licensed');
});

test('licence : expirée à l’import refusée ; expirée après coup = lecture seule', () => {
  const { time, manager } = setup(Date.parse('2026-06-01T10:00:00'));
  assert.throws(() => manager.importLicense(issue({ expiresAt: '2026-05-31' })), /expirée/);
  manager.importLicense(issue({ expiresAt: '2026-06-10' }));
  assert.equal(manager.status().canWrite, true);
  time.ms = Date.parse('2026-06-10T23:00:00');
  assert.equal(manager.status().canWrite, true);
  time.ms = Date.parse('2026-06-11T00:30:00');
  const status = manager.status();
  assert.equal(status.mode, 'expired');
  assert.equal(status.canWrite, false);
  assert.throws(() => manager.assertCanWrite(), /Licence expirée/);
});

test('licence altérée sur disque : retour en démo avec message', () => {
  const { dir, manager } = setup();
  manager.importLicense(issue());
  const file = JSON.parse(issue());
  file.payload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(file.payload, 'base64url')), customer: 'Pirate' })).toString('base64url');
  fs.writeFileSync(path.join(dir, 'licence.kclic'), JSON.stringify(file));
  const status = manager.status();
  assert.equal(status.mode, 'demo');
  assert.match(status.error, /invalide|illisible/);
});

test('horloge reculée de plus d’un jour : écriture bloquée, lecture conservée', () => {
  const { time, manager } = setup();
  manager.importLicense(issue({ expiresAt: '2026-12-31' }));
  time.ms += 5 * DAY;
  assert.equal(manager.status().canWrite, true);
  time.ms -= 3 * DAY;
  const status = manager.status();
  assert.equal(status.clockError, true);
  assert.equal(status.canWrite, false);
  assert.throws(() => manager.assertCanWrite(), /horloge/);
  time.ms += 3 * DAY;
  assert.equal(manager.status().canWrite, true);
});

test('verifyLicense sans clé publique configurée refuse tout', () => {
  assert.match(verifyLicense(issue(), '').error, /n’est pas configurée/);
});

test('date erronée dans le futur : une NOUVELLE licence débloque, la même licence non', () => {
  const { time, manager } = setup();
  manager.importLicense(issue({ id: 'L-A' }));
  time.ms = Date.parse('2035-01-01T10:00:00');
  assert.equal(manager.status().canWrite, true);
  time.ms = Date.parse('2026-01-12T10:00:00');
  assert.equal(manager.status().clockError, true);
  manager.importLicense(issue({ id: 'L-A' }));
  assert.equal(manager.status().clockError, true, 'la même licence ne réinitialise pas l’horloge');
  const unblocked = manager.importLicense(issue({ id: 'L-B' }));
  assert.equal(unblocked.canWrite, true);
  assert.equal(unblocked.clockError, undefined);
});

test('fichier de licence illisible (dossier) : pas d’exception, retour en démo', () => {
  const { dir, manager } = setup();
  fs.mkdirSync(path.join(dir, 'licence.kclic'));
  const status = manager.status();
  assert.equal(status.mode, 'demo');
  assert.match(status.error, /illisible/);
});
