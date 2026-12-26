'use strict';

// Système de licence hors ligne de KINE-CLINIC.
//
//  - La licence est un fichier .kclic signé (Ed25519) par l'éditeur. L'application ne contient que la clé
//    PUBLIQUE (license-public-key.js) : elle peut vérifier une licence mais pas en fabriquer.
//  - Sans licence valide, l'application fonctionne en mode DÉMO (durée et nombre de patients limités).
//  - Quand la démo ou la licence expire, l'application passe en LECTURE SEULE : le cabinet garde toujours
//    l'accès à ses données, à l'impression et aux sauvegardes. Rien n'est jamais verrouillé en lecture.
//
// Tous les réglages de la démo sont regroupés ici.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DEMO_DAYS = 30;
const DEMO_MAX_PATIENTS = 20;
const CLOCK_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const LICENSE_FILE = 'licence.kclic';
const STATE_FILE = 'licence-state.json';
const DAY_MS = 24 * 60 * 60 * 1000;

const b64u = {
  encode: buffer => Buffer.from(buffer).toString('base64url'),
  decode: text => Buffer.from(String(text), 'base64url')
};

function readMachineSeed() {
  if (process.platform === 'win32') {
    const output = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const match = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,})/.exec(output);
    if (match) return match[1];
  } else {
    for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      try { const value = fs.readFileSync(file, 'utf8').trim(); if (value) return value; } catch { /* essai suivant */ }
    }
  }
  throw new Error('Identifiant de la machine introuvable.');
}
function formatMachineCode(seed) {
  const hex = crypto.createHash('sha256').update(`kine-clinic|${String(seed).toLowerCase()}`).digest('hex').slice(0, 20).toUpperCase();
  return hex.match(/.{4}/g).join('-');
}
const normalizeCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
let cachedMachineCode;
function machineCode() {
  if (cachedMachineCode === undefined) {
    try { cachedMachineCode = formatMachineCode(readMachineSeed()); } catch { cachedMachineCode = ''; }
  }
  return cachedMachineCode;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function endOfDay(dateText) {
  const date = new Date(`${dateText}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Vérifie un fichier de licence. Retourne { payload } ou { error } (message français destiné à l'utilisateur).
function verifyLicense(text, publicKeyPem) {
  if (!publicKeyPem) return { error: 'La clé de licence de cette version n’est pas configurée.' };
  let envelope;
  try { envelope = JSON.parse(String(text)); } catch { return { error: 'Fichier de licence illisible.' }; }
  if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string') return { error: 'Fichier de licence illisible.' };
  let valid = false;
  try { valid = crypto.verify(null, Buffer.from(envelope.payload), crypto.createPublicKey(publicKeyPem), b64u.decode(envelope.signature)); } catch { valid = false; }
  if (!valid) return { error: 'Signature de licence invalide.' };
  let payload;
  try { payload = JSON.parse(b64u.decode(envelope.payload).toString('utf8')); } catch { return { error: 'Fichier de licence illisible.' }; }
  const wellFormed = payload && payload.v === 1 && typeof payload.id === 'string' && payload.id && typeof payload.customer === 'string' && payload.customer
    && DATE_ONLY.test(String(payload.issuedAt)) && (payload.expiresAt === null || DATE_ONLY.test(String(payload.expiresAt)) && endOfDay(payload.expiresAt))
    && (payload.machineId === null || payload.machineId === undefined || typeof payload.machineId === 'string');
  if (!wellFormed) return { error: 'Fichier de licence illisible.' };
  return { payload };
}

// Fabrique une licence signée (outil éditeur et tests).
function signLicense(payload, privateKeyPem) {
  const body = b64u.encode(JSON.stringify({ v: 1, edition: 'standard', machineId: null, expiresAt: null, ...payload }));
  const signature = crypto.sign(null, Buffer.from(body), crypto.createPrivateKey(privateKeyPem));
  return JSON.stringify({ payload: body, signature: b64u.encode(signature) }, null, 2) + '\n';
}

function createLicenseManager({ dataDir, publicKeyPem, getMachineCode = machineCode, clock = () => new Date(), readSetting = () => null, writeSetting = () => {} }) {
  const licensePath = path.join(dataDir, LICENSE_FILE);
  const statePath = path.join(dataDir, STATE_FILE);
  let lastStateWrite = 0;

  function readState() {
    let file = {};
    try { file = JSON.parse(fs.readFileSync(statePath, 'utf8')) || {}; } catch { file = {}; }
    const valid = value => { const t = Date.parse(value); return Number.isNaN(t) ? null : t; };
    const starts = [valid(file.demoStartedAt), valid(readSetting('demo_started_at'))].filter(v => v !== null);
    const runs = [valid(file.lastRunAt), valid(readSetting('last_run_at'))].filter(v => v !== null);
    return { demoStartedAt: starts.length ? Math.min(...starts) : null, lastRunAt: runs.length ? Math.max(...runs) : null };
  }
  function installedLicenseId() {
    try { return verifyLicense(fs.readFileSync(licensePath, 'utf8'), publicKeyPem).payload?.id ?? null; } catch { return null; }
  }
  function writeState(state) {
    const content = JSON.stringify({ demoStartedAt: new Date(state.demoStartedAt).toISOString(), lastRunAt: new Date(state.lastRunAt).toISOString() });
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(statePath, content, { mode: 0o600 }); } catch { /* le miroir en base suffit */ }
    try {
      writeSetting('demo_started_at', new Date(state.demoStartedAt).toISOString());
      writeSetting('last_run_at', new Date(state.lastRunAt).toISOString());
    } catch { /* base indisponible */ }
  }

  function status() {
    const nowMs = clock().getTime();
    const state = readState();
    const firstRun = state.demoStartedAt === null;
    const demoStartedAt = firstRun ? nowMs : state.demoStartedAt;
    const clockBack = state.lastRunAt !== null && nowMs < state.lastRunAt - CLOCK_TOLERANCE_MS;
    if (firstRun || (!clockBack && nowMs - lastStateWrite > 60_000)) {
      writeState({ demoStartedAt, lastRunAt: Math.max(nowMs, state.lastRunAt ?? 0) });
      lastStateWrite = nowMs;
    }

    const code = getMachineCode();
    const result = { mode: 'demo', canWrite: true, maxPatients: DEMO_MAX_PATIENTS, machineCode: code, customer: '', licenseId: '', edition: '', expiresAt: null, daysLeft: null, demoEndsAt: null, error: '' };

    let license = null;
    if (fs.existsSync(licensePath)) {
      let text = null;
      try { text = fs.readFileSync(licensePath, 'utf8'); } catch { result.error = 'Fichier de licence illisible.'; }
      const checked = text === null ? { error: result.error } : verifyLicense(text, publicKeyPem);
      if (checked.error) result.error = checked.error;
      else if (checked.payload.machineId && normalizeCode(checked.payload.machineId) !== normalizeCode(code)) result.error = 'Cette licence est liée à un autre ordinateur.';
      else license = checked.payload;
    }

    if (license) {
      Object.assign(result, { mode: 'licensed', maxPatients: null, customer: license.customer, licenseId: license.id, edition: license.edition || 'standard', expiresAt: license.expiresAt ?? null });
      if (license.expiresAt) {
        const end = endOfDay(license.expiresAt).getTime();
        result.daysLeft = Math.max(0, Math.ceil((end - nowMs) / DAY_MS));
        if (nowMs > end) Object.assign(result, { mode: 'expired', canWrite: false });
      }
    } else {
      const demoEnd = demoStartedAt + DEMO_DAYS * DAY_MS;
      result.demoEndsAt = new Date(demoEnd).toISOString();
      result.daysLeft = Math.max(0, Math.ceil((demoEnd - nowMs) / DAY_MS));
      if (nowMs >= demoEnd) Object.assign(result, { mode: 'demo_expired', canWrite: false });
    }

    if (clockBack) {
      result.canWrite = false;
      result.clockError = true;
      result.error = result.error || 'L’horloge de l’ordinateur semble avoir été reculée. Corrigez la date pour reprendre la saisie.';
    }
    return result;
  }

  function importLicense(text) {
    const checked = verifyLicense(text, publicKeyPem);
    if (checked.error) throw new Error(checked.error);
    const code = getMachineCode();
    if (checked.payload.machineId && normalizeCode(checked.payload.machineId) !== normalizeCode(code)) throw new Error('Cette licence est liée à un autre ordinateur.');
    if (checked.payload.expiresAt && clock().getTime() > endOfDay(checked.payload.expiresAt).getTime()) throw new Error('Cette licence est expirée.');
    const previous = installedLicenseId();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(licensePath, String(text), { mode: 0o600 });
    // Une NOUVELLE licence de l'éditeur (identifiant différent) sert aussi de déblocage si l'horloge a été
    // faussée une fois (pile de l'ordinateur, date erronée) : la référence d'horloge repart de maintenant.
    if (previous !== checked.payload.id) {
      const state = readState();
      const nowMs = clock().getTime();
      writeState({ demoStartedAt: state.demoStartedAt ?? nowMs, lastRunAt: nowMs }, true);
      lastStateWrite = nowMs;
    }
    return status();
  }

  // Lève une erreur française si l'écriture est interdite (utilisée par main.js avant toute modification).
  function assertCanWrite() {
    const current = status();
    if (!current.canWrite) {
      if (current.clockError) throw new Error(current.error);
      throw new Error(current.mode === 'expired'
        ? 'Licence expirée : consultation, impression et sauvegarde uniquement. Importez une nouvelle licence.'
        : 'Période de démonstration terminée : consultation, impression et sauvegarde uniquement. Importez une licence.');
    }
    return current;
  }
  function assertCanAddPatient(currentCount) {
    const current = assertCanWrite();
    if (current.maxPatients !== null && currentCount >= current.maxPatients) throw new Error(`Version de démonstration limitée à ${current.maxPatients} patients. Importez une licence pour en ajouter.`);
  }

  return { status, importLicense, assertCanWrite, assertCanAddPatient, licensePath };
}

module.exports = { DEMO_DAYS, DEMO_MAX_PATIENTS, CLOCK_TOLERANCE_MS, LICENSE_FILE, machineCode, formatMachineCode, verifyLicense, signLicense, createLicenseManager };
