'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { restoreDatabaseFile } = require('../database-restore');

function createDatabase(file, label) {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY); CREATE TABLE patients(id INTEGER PRIMARY KEY); CREATE TABLE appointments(id INTEGER PRIMARY KEY); CREATE TABLE invoices(id INTEGER PRIMARY KEY); CREATE TABLE payments(id INTEGER PRIMARY KEY); CREATE TABLE marker(value TEXT);');
  db.prepare('INSERT INTO marker(value) VALUES(?)').run(label);
  db.close();
}
function validate(file) {
  const db = new DatabaseSync(file);
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    for (const table of ['users', 'patients', 'appointments', 'invoices', 'payments']) {
      assert.ok(db.prepare('SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=?').get(table), `table ${table} absente`);
    }
  } finally { db.close(); }
}
function tempFiles() { return fs.mkdtempSync(path.join(os.tmpdir(), 'kine-restore-test-')); }

test('restauration remplace la base et garde une copie avant opération', async t => {
  const dataDir = tempFiles();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const live = path.join(dataDir, 'clinique.db');
  const source = path.join(dataDir, 'source.db');
  createDatabase(live, 'avant');
  createDatabase(source, 'restauree');
  let db = new DatabaseSync(live);
  await restoreDatabaseFile({
    source, live, dataDir,
    makeBackup: async destination => fs.copyFileSync(live, destination),
    validateBackup: validate,
    closeDatabase: () => { db.close(); db = null; },
    openDatabase: () => { db = new DatabaseSync(live); }
  });
  assert.equal(db.prepare('SELECT value FROM marker').get().value, 'restauree');
  db.close();
  assert.ok(fs.readdirSync(dataDir).some(name => name.startsWith('avant-restauration-') && name.endsWith('.db')));
  assert.equal(fs.existsSync(`${live}.previous`), false);
});

test('restauration restaure l’ancienne base si la nouvelle ne peut pas être ouverte', async t => {
  const dataDir = tempFiles();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const live = path.join(dataDir, 'clinique.db');
  const source = path.join(dataDir, 'source.db');
  createDatabase(live, 'ancienne intacte');
  createDatabase(source, 'fichier défectueux à l’ouverture');
  let db = new DatabaseSync(live);
  let openAttempts = 0;
  await assert.rejects(() => restoreDatabaseFile({
    source, live, dataDir,
    makeBackup: async destination => fs.copyFileSync(live, destination),
    validateBackup: validate,
    closeDatabase: () => { if (db) { db.close(); db = null; } },
    openDatabase: () => {
      openAttempts++;
      if (openAttempts === 1) throw new Error('échec simulé après remplacement');
      db = new DatabaseSync(live);
    }
  }), /échec simulé après remplacement/);
  assert.equal(openAttempts, 2);
  assert.equal(db.prepare('SELECT value FROM marker').get().value, 'ancienne intacte');
  db.close();
  assert.equal(fs.existsSync(`${live}.previous`), false);
});
