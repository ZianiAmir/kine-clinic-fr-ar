'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

async function restoreDatabaseFile({ source, live, dataDir, makeBackup, validateBackup, closeDatabase, openDatabase, onCleanupError = () => {} }) {
  const staged = path.join(dataDir, `restore-${crypto.randomUUID()}.db`);
  const previous = `${live}.previous`;
  const before = path.join(dataDir, `avant-restauration-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await makeBackup(before);
  let oldMoved = false;
  let replacementMoved = false;
  try {
    fs.copyFileSync(source, staged);
    validateBackup(staged);
    closeDatabase();
    fs.renameSync(live, previous);
    oldMoved = true;
    fs.renameSync(staged, live);
    replacementMoved = true;
    openDatabase();
    try { fs.rmSync(previous, { force: true }); } catch (error) { onCleanupError(error); }
    return true;
  } catch (error) {
    try { closeDatabase(); } catch { /* the failed database may not have opened */ }
    try {
      if (replacementMoved) fs.rmSync(live, { force: true });
      if (oldMoved && fs.existsSync(previous)) fs.renameSync(previous, live);
      openDatabase();
    } catch { /* retain the previous database file for manual recovery */ }
    throw error;
  } finally {
    try { fs.rmSync(staged, { force: true }); } catch { /* remove staging file when possible */ }
  }
}

module.exports = { restoreDatabaseFile };
