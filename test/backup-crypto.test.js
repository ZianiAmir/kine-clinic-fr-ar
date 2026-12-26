'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { encryptFile, decryptFile, isEncryptedBackup, MIN_PASSWORD_LENGTH } = require('../backup-crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kc-crypto-'));
const plain = path.join(dir, 'base.db');
const content = Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(200000, 7)]);
fs.writeFileSync(plain, content);
const PASSWORD = 'mot-de-passe-solide-2026';

test('chiffrement puis déchiffrement : le contenu est identique et le clair absent du fichier', async () => {
  const encrypted = path.join(dir, 'a.kcbak');
  await encryptFile(plain, encrypted, PASSWORD);
  assert.equal(isEncryptedBackup(encrypted), true);
  assert.equal(isEncryptedBackup(plain), false);
  assert.equal(fs.readFileSync(encrypted).includes(Buffer.from('SQLite format 3')), false);
  const restored = path.join(dir, 'a.db');
  await decryptFile(encrypted, restored, PASSWORD);
  assert.ok(fs.readFileSync(restored).equals(content));
});

test('deux chiffrements du même fichier donnent des sorties différentes (sel et IV aléatoires)', async () => {
  await encryptFile(plain, path.join(dir, 'b1.kcbak'), PASSWORD);
  await encryptFile(plain, path.join(dir, 'b2.kcbak'), PASSWORD);
  assert.notDeepEqual(fs.readFileSync(path.join(dir, 'b1.kcbak')), fs.readFileSync(path.join(dir, 'b2.kcbak')));
});

test('mauvais mot de passe : refus et aucun fichier déchiffré laissé', async () => {
  const encrypted = path.join(dir, 'c.kcbak');
  await encryptFile(plain, encrypted, PASSWORD);
  const out = path.join(dir, 'c.db');
  await assert.rejects(decryptFile(encrypted, out, 'un-autre-mot-de-passe'), /incorrect ou fichier altéré/);
  assert.equal(fs.existsSync(out), false);
  await assert.rejects(decryptFile(encrypted, out, ''), /requis/);
});

test('fichier altéré (un octet modifié) ou tronqué : refus', async () => {
  const encrypted = path.join(dir, 'd.kcbak');
  await encryptFile(plain, encrypted, PASSWORD);
  const bytes = fs.readFileSync(encrypted);
  const tampered = Buffer.from(bytes);
  tampered[Math.floor(bytes.length / 2)] ^= 0xff;
  fs.writeFileSync(path.join(dir, 'd1.kcbak'), tampered);
  await assert.rejects(decryptFile(path.join(dir, 'd1.kcbak'), path.join(dir, 'd1.db'), PASSWORD), /incorrect ou fichier altéré/);
  fs.writeFileSync(path.join(dir, 'd2.kcbak'), bytes.subarray(0, bytes.length - 40));
  await assert.rejects(decryptFile(path.join(dir, 'd2.kcbak'), path.join(dir, 'd2.db'), PASSWORD), /incorrect ou fichier altéré/);
  fs.writeFileSync(path.join(dir, 'd3.kcbak'), bytes.subarray(0, 20));
  await assert.rejects(decryptFile(path.join(dir, 'd3.kcbak'), path.join(dir, 'd3.db'), PASSWORD), /endommagée/);
});

test('mot de passe trop court refusé à l’export, sans fichier créé', async () => {
  const out = path.join(dir, 'e.kcbak');
  await assert.rejects(encryptFile(plain, out, 'x'.repeat(MIN_PASSWORD_LENGTH - 1)), /au moins 12 caractères/);
  assert.equal(fs.existsSync(out), false);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
