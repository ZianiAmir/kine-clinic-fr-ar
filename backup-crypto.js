'use strict';

// Chiffrement des copies externes : AES-256-GCM, clé dérivée du mot de passe par scrypt.
// Format du fichier : "KCBAK1\n" (7 octets) | sel (16) | IV (12) | données chiffrées | tag GCM (16).

const fs = require('node:fs');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const MAGIC = Buffer.from('KCBAK1\n', 'utf8');
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + SALT_LENGTH + IV_LENGTH;
const MIN_PASSWORD_LENGTH = 12;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

function deriveKey(password, salt) {
  return crypto.scryptSync(String(password), salt, 32, SCRYPT);
}

function readBytes(filePath, length, position = 0) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const read = fs.readSync(fd, buffer, 0, length, position);
    return buffer.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

function isEncryptedBackup(filePath) {
  try {
    return readBytes(filePath, MAGIC.length).equals(MAGIC);
  } catch {
    return false;
  }
}

async function encryptFile(source, destination, password) {
  if (String(password || '').length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Choisissez un mot de passe de sauvegarde d’au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  }
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  const output = fs.createWriteStream(destination, { flags: 'w', mode: 0o600 });
  try {
    output.write(Buffer.concat([MAGIC, salt, iv]));
    await pipeline(fs.createReadStream(source), cipher, output, { end: false });
    await new Promise((resolve, reject) => {
      output.once('error', reject);
      output.end(cipher.getAuthTag(), resolve);
    });
  } catch (error) {
    output.destroy();
    fs.rmSync(destination, { force: true });
    throw error;
  }
  return destination;
}

async function decryptFile(source, destination, password) {
  const size = fs.statSync(source).size;
  if (size <= HEADER_LENGTH + TAG_LENGTH || !isEncryptedBackup(source)) {
    throw new Error('Cette sauvegarde est endommagée ou ne correspond pas à KINE-CLINIC.');
  }
  if (!String(password || '')) throw new Error('Mot de passe de sauvegarde requis.');
  const header = readBytes(source, HEADER_LENGTH);
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_LENGTH);
  const iv = header.subarray(MAGIC.length + SALT_LENGTH);
  const tag = readBytes(source, TAG_LENGTH, size - TAG_LENGTH);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  decipher.setAuthTag(tag);
  try {
    await pipeline(
      fs.createReadStream(source, { start: HEADER_LENGTH, end: size - TAG_LENGTH - 1 }),
      decipher,
      fs.createWriteStream(destination, { flags: 'w', mode: 0o600 })
    );
  } catch (error) {
    fs.rmSync(destination, { force: true });
    if (error?.code && /^(ENOSPC|EACCES|EPERM|EIO|EMFILE|EROFS)$/.test(error.code)) throw new Error('Écriture impossible : vérifiez l’espace disque et les droits du dossier.');
    throw new Error('Mot de passe de sauvegarde incorrect ou fichier altéré.');
  }
  return destination;
}

module.exports = { MIN_PASSWORD_LENGTH, isEncryptedBackup, encryptFile, decryptFile };
