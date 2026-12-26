'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { DatabaseSync } = require('node:sqlite');
const { restoreDatabaseFile } = require('./database-restore');
const { encryptFile, decryptFile, isEncryptedBackup, MIN_PASSWORD_LENGTH } = require('./backup-crypto');
const { createLicenseManager } = require('./license');
const { PUBLIC_KEY_PEM } = require('./license-public-key');

let db;
let win;
let session = null;
let pendingRestoreFile = null;
let licensing;
const SESSION_IDLE_MS = 15 * 60 * 1000;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_LOCK_MS = 5 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 5;
const MAX_LOGIN_TRACKED = 1000;
const loginAttempts = new Map();
const PATIENT_SEX = new Set(['', 'M', 'F']);
const PATIENT_STATUS = new Set(['active', 'archived']);
const APPOINTMENT_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const ALLOWED_APPOINTMENT_STATUS = new Set(['planned', 'confirmed', 'completed', 'cancelled', 'absent']);
// Commandes qui modifient les données : bloquées en lecture seule (démo terminée, licence expirée).
// La consultation, l'impression, la restauration et la sauvegarde ne sont JAMAIS bloquées.
const WRITE_COMMANDS = new Set(['accounts.save', 'clinic.save', 'practitioners.add', 'patients.save', 'records.save', 'courses.save', 'appointments.save', 'sessions.save', 'invoices.save', 'invoices.cancel', 'payments.add']);
const PAYMENT_METHODS = new Set(['Espèces', 'Carte', 'Virement', 'Chèque', 'Autre']);
const now = () => new Date().toISOString();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const hash = (value, salt) => crypto.scryptSync(String(value), salt, 64).toString('hex');
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);

function logged() {
  if (!session || Date.now() - session.lastActivity > SESSION_IDLE_MS) {
    session = null;
    throw new Error('Session expirée. Reconnectez-vous.');
  }
  const account = one('SELECT username,role,active FROM users WHERE id=?', session.id);
  if (!account || !account.active || !['admin', 'practitioner', 'reception'].includes(account.role)) {
    session = null;
    throw new Error('Compte désactivé ou rôle invalide. Reconnectez-vous.');
  }
  session.username = account.username;
  session.role = account.role;
  session.lastActivity = Date.now();
}
function admin() {
  logged();
  if (session.role !== 'admin') throw new Error('Autorisation administrateur requise.');
}
function audit(type, id, action, userId = session?.id || null) {
  db.prepare('INSERT INTO activity_log(user_id,entity_type,entity_id,action,created_at) VALUES(?,?,?,?,?)')
    .run(userId, type, String(id ?? '').slice(0, 120), action, now());
}
// Prochain numéro d'une séquence annuelle (P-2026-0001, F-2026-0001) : le plus grand suffixe + 1,
// pour qu'un trou dans la séquence ne provoque jamais de doublon.
function nextNumber(table, prefix) {
  const row = one(`SELECT COALESCE(MAX(CAST(substr(number, ?) AS INTEGER)), 0) AS n FROM ${table} WHERE number LIKE ?`, prefix.length + 1, `${prefix}%`);
  return row.n + 1;
}
function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* preserve the original error */ }
    throw error;
  }
}
function id(value, label = 'Identifiant') {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${label} invalide.`);
  return n;
}
function amount(value, label = 'Montant') {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) throw new Error(`${label} invalide.`);
  return Math.round(n);
}
function dateOnly(value, label = 'Date') {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`${label} invalide.`);
  const d = new Date(`${s}T12:00:00`);
  if (Number.isNaN(d.getTime()) || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` !== s) throw new Error(`${label} invalide.`);
  return s;
}
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
function openDatabase() {
  const dataDir = app.getPath('userData');
  fs.mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(path.join(dataDir, 'clinique.db'));
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT UNIQUE,password_salt TEXT,password_hash TEXT,role TEXT DEFAULT 'utilisateur',active INTEGER DEFAULT 1,created_at TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS clinic(id INTEGER PRIMARY KEY CHECK(id=1),name TEXT,practitioner TEXT,address TEXT,phone TEXT,email TEXT,nif TEXT,nis TEXT,rc TEXT,footer TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS patients(id INTEGER PRIMARY KEY,number TEXT UNIQUE,first_name TEXT,last_name TEXT,arabic_name TEXT,birth_date TEXT,sex TEXT,phone TEXT,address TEXT,emergency_name TEXT,emergency_phone TEXT,prescriber TEXT,profession TEXT,payer TEXT,status TEXT DEFAULT 'active',notes TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY,patient_id INTEGER UNIQUE REFERENCES patients(id) ON DELETE CASCADE,reason TEXT,diagnosis TEXT,history TEXT,allergies TEXT,contraindications TEXT,initial_assessment TEXT,objectives TEXT,treatment_plan TEXT,exercises TEXT,final_assessment TEXT,private_notes TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS practitioners(id INTEGER PRIMARY KEY,name TEXT UNIQUE,active INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS treatment_courses(id INTEGER PRIMARY KEY,patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,title TEXT NOT NULL,started_at TEXT NOT NULL,planned_sessions INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL DEFAULT 'active',notes TEXT DEFAULT '',created_at TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY,patient_id INTEGER REFERENCES patients(id),practitioner_id INTEGER REFERENCES practitioners(id),course_id INTEGER REFERENCES treatment_courses(id),start_at TEXT,end_at TEXT,type TEXT,status TEXT DEFAULT 'planned',notes TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY,patient_id INTEGER REFERENCES patients(id),appointment_id INTEGER REFERENCES appointments(id),course_id INTEGER REFERENCES treatment_courses(id),session_date TEXT,session_number INTEGER,session_type TEXT,assessment TEXT,treatment TEXT,exercises TEXT,evolution TEXT,pain_before INTEGER,pain_after INTEGER,recommendations TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS invoices(id INTEGER PRIMARY KEY,patient_id INTEGER REFERENCES patients(id),number TEXT UNIQUE,issued_at TEXT,status TEXT DEFAULT 'draft',discount INTEGER DEFAULT 0,subtotal INTEGER DEFAULT 0,total INTEGER DEFAULT 0,paid INTEGER DEFAULT 0,note TEXT,updated_at TEXT);
    CREATE TABLE IF NOT EXISTS invoice_lines(id INTEGER PRIMARY KEY,invoice_id INTEGER REFERENCES invoices(id) ON DELETE CASCADE,description TEXT,quantity REAL,unit_price INTEGER,total INTEGER);
    CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,invoice_id INTEGER REFERENCES invoices(id) ON DELETE CASCADE,amount INTEGER,payment_date TEXT,method TEXT,reference TEXT);
    CREATE TABLE IF NOT EXISTS activity_log(id INTEGER PRIMARY KEY,user_id INTEGER,entity_type TEXT,entity_id TEXT,action TEXT,created_at TEXT);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
  `);
  ensureColumn('users', 'practitioner_id', 'INTEGER');
  ensureColumn('users', 'display_name', 'TEXT');
  ensureColumn('invoices', 'cancelled_at', 'TEXT');
  ensureColumn('invoices', 'cancel_reason', 'TEXT');
  ensureColumn('appointments', 'practitioner_id', 'INTEGER REFERENCES practitioners(id)');
  ensureColumn('appointments', 'course_id', 'INTEGER REFERENCES treatment_courses(id)');
  ensureColumn('sessions', 'appointment_id', 'INTEGER REFERENCES appointments(id)');
  ensureColumn('sessions', 'course_id', 'INTEGER REFERENCES treatment_courses(id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_appointments_start ON appointments(start_at,status); CREATE INDEX IF NOT EXISTS idx_sessions_patient_date ON sessions(patient_id,session_date); CREATE INDEX IF NOT EXISTS idx_courses_patient_status ON treatment_courses(patient_id,status); CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);');
  migrateLegacy();
  // Journal en lecture seule : aucune ligne ne peut être modifiée ni supprimée depuis l'application.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS activity_log_no_update BEFORE UPDATE ON activity_log BEGIN SELECT RAISE(ABORT, 'Journal en lecture seule'); END;
    CREATE TRIGGER IF NOT EXISTS activity_log_no_delete BEFORE DELETE ON activity_log BEGIN SELECT RAISE(ABORT, 'Journal en lecture seule'); END;
  `);
  db.exec("UPDATE users SET role=CASE WHEN role='admin' THEN 'admin' WHEN role IN ('practitioner','praticien') THEN 'practitioner' ELSE 'reception' END WHERE role NOT IN ('admin','practitioner','reception');");
  if (!one('SELECT 1 FROM clinic WHERE id=1')) db.prepare('INSERT INTO clinic(id,name,updated_at) VALUES(1,?,?)').run('KINE-CLINIC', now());
  if (!one('SELECT 1 FROM practitioners WHERE active=1')) db.prepare('INSERT INTO practitioners(name) VALUES(?)').run('Praticien principal');
  db.exec('PRAGMA user_version=2;');
}
function migrateLegacy() {
  const cols = table => db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
  const userCols = cols('users');
  if (userCols.length && !userCols.includes('username')) {
    transaction(() => {
      db.exec('ALTER TABLE users RENAME TO users_legacy; CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT UNIQUE,password_salt TEXT,password_hash TEXT,role TEXT DEFAULT \'utilisateur\',active INTEGER DEFAULT 1,created_at TEXT,updated_at TEXT);');
      for (const user of all('SELECT * FROM users_legacy')) {
        const username = String(user.nom || `utilisateur-${user.id}`).trim().slice(0, 80);
        db.prepare('INSERT INTO users(username,password_salt,password_hash,role,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(username, user.sel || '', user.hash || '', user.role === 'admin' ? 'admin' : 'utilisateur', now(), now());
      }
    });
  }
  const patientCols = cols('patients');
  if (patientCols.length && patientCols.includes('nom') && !patientCols.includes('first_name')) {
    transaction(() => {
      const additions = {
        number: 'TEXT', first_name: 'TEXT', last_name: 'TEXT', arabic_name: 'TEXT', birth_date: 'TEXT',
        sex: 'TEXT', phone: 'TEXT', address: 'TEXT', emergency_name: 'TEXT', emergency_phone: 'TEXT',
        prescriber: 'TEXT', profession: 'TEXT', payer: 'TEXT', status: "TEXT DEFAULT 'active'",
        notes: 'TEXT', created_at: 'TEXT', updated_at: 'TEXT'
      };
      for (const [column, definition] of Object.entries(additions)) ensureColumn('patients', column, definition);
      for (const patient of all('SELECT * FROM patients')) {
        const parts = String(patient.nom || '').trim().split(/\s+/);
        const lastName = parts.pop() || 'Patient';
        const firstName = parts.join(' ') || lastName;
        db.prepare("UPDATE patients SET number=?,first_name=?,last_name=?,birth_date=?,phone=?,status='active',notes=?,created_at=?,updated_at=? WHERE id=?")
          .run(`P-LEGACY-${patient.id}`, firstName, lastName, patient.naissance || '', patient.telephone || '', patient.notes || '', now(), now(), patient.id);
      }
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_number ON patients(number)');
    });
  }
  if (cols('rdv').length) {
    transaction(() => {
      for (const appointment of all('SELECT * FROM rdv')) {
        if (!one('SELECT id FROM patients WHERE id=?', appointment.patient_id)) continue;
        const date = String(appointment.date || today()).slice(0, 10);
        const time = String(appointment.heure || '09:00').slice(0, 5);
        db.prepare('INSERT OR IGNORE INTO appointments(id,patient_id,start_at,end_at,type,status,notes,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(appointment.id, appointment.patient_id, `${date}T${time}`, `${date}T${time}`, 'Rendez-vous', appointment.statut === 'Annulé' ? 'cancelled' : 'planned', appointment.observation || '', now());
      }
    });
  }
}

function savePatient(input) {
  logged();
  const text = (value, max) => String(value ?? '').trim().slice(0, max);
  const firstName = text(input.first_name, 100);
  const lastName = text(input.last_name, 100);
  if (!firstName || !lastName) throw new Error('Le prénom et le nom sont obligatoires.');
  const patientId = input.id ? id(input.id, 'Patient') : null;
  const existing = patientId ? one('SELECT * FROM patients WHERE id=?', patientId) : null;
  if (patientId && !existing) throw new Error('Patient introuvable.');
  // Un champ absent de la requête (le formulaire n'affiche ni sexe, ni statut, ni payeur) conserve sa valeur actuelle.
  const keep = (key, fallback = '') => (input[key] === undefined ? (existing?.[key] ?? fallback) : input[key]);
  let birthDate = String(keep('birth_date')).trim();
  if (input.birth_date !== undefined && birthDate) {
    birthDate = dateOnly(birthDate, 'Date de naissance');
    if (birthDate > today()) throw new Error('La date de naissance ne peut pas être dans le futur.');
  }
  const sex = String(keep('sex'));
  if (input.sex !== undefined && !PATIENT_SEX.has(sex)) throw new Error('Sexe invalide.');
  const status = String(keep('status', 'active'));
  if (input.status !== undefined && !PATIENT_STATUS.has(status)) throw new Error('Statut du dossier invalide.');
  const values = [firstName, lastName, text(keep('arabic_name'), 100), birthDate, sex, text(keep('phone'), 40), text(keep('address'), 500), text(keep('emergency_name'), 100), text(keep('emergency_phone'), 40), text(keep('prescriber'), 120), text(keep('profession'), 100), text(keep('payer'), 120), status, String(keep('notes')).slice(0, 4000), now()];
  if (patientId) {
    db.prepare('UPDATE patients SET first_name=?,last_name=?,arabic_name=?,birth_date=?,sex=?,phone=?,address=?,emergency_name=?,emergency_phone=?,prescriber=?,profession=?,payer=?,status=?,notes=?,updated_at=? WHERE id=?').run(...values, patientId);
    audit('patient', patientId, 'update');
    return patientId;
  }
  return transaction(() => {
    licensing.assertCanAddPatient(one('SELECT COUNT(*) AS n FROM patients').n);
    const year = new Date().getFullYear();
    const next = nextNumber('patients', `P-${year}-`);
    const result = db.prepare('INSERT INTO patients(number,first_name,last_name,arabic_name,birth_date,sex,phone,address,emergency_name,emergency_phone,prescriber,profession,payer,status,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(`P-${year}-${String(next).padStart(4, '0')}`, ...values.slice(0, 14), values[14], values[14]);
    audit('patient', result.lastInsertRowid, 'create');
    return result.lastInsertRowid;
  });
}
function saveRecord(input) {
  logged();
  const patientId = id(input.patient_id, 'Patient');
  if (!one('SELECT id FROM patients WHERE id=?', patientId)) throw new Error('Patient introuvable.');
  const columns = ['reason', 'diagnosis', 'history', 'allergies', 'contraindications', 'initial_assessment', 'objectives', 'treatment_plan', 'exercises', 'final_assessment', 'private_notes'];
  const values = columns.map(key => String(input[key] || '').slice(0, 12000));
  transaction(() => {
    if (one('SELECT id FROM records WHERE patient_id=?', patientId)) db.prepare(`UPDATE records SET ${columns.map(c => `${c}=?`).join(',')},updated_at=? WHERE patient_id=?`).run(...values, now(), patientId);
    else db.prepare(`INSERT INTO records(patient_id,${columns.join(',')},updated_at) VALUES(?,${columns.map(() => '?').join(',')},?)`).run(patientId, ...values, now());
    audit('record', patientId, 'save');
  });
  return true;
}
function saveCourse(input) {
  logged();
  const patientId = id(input.patient_id, 'Patient');
  const title = String(input.title || '').trim().slice(0, 120);
  const plannedSessions = Number(input.planned_sessions);
  if (!one('SELECT id FROM patients WHERE id=?', patientId)) throw new Error('Patient introuvable.');
  if (!title) throw new Error('Donnez un nom à la cure.');
  if (!Number.isInteger(plannedSessions) || plannedSessions < 1 || plannedSessions > 200) throw new Error('Le nombre de séances doit être compris entre 1 et 200.');
  const startedAt = dateOnly(input.started_at || today(), 'Date de début');
  const status = input.status === 'closed' ? 'closed' : 'active';
  if (input.id) {
    const courseId = id(input.id, 'Cure');
    const updated = db.prepare('UPDATE treatment_courses SET title=?,started_at=?,planned_sessions=?,status=?,notes=?,updated_at=? WHERE id=? AND patient_id=?').run(title, startedAt, plannedSessions, status, String(input.notes || '').slice(0, 2000), now(), courseId, patientId);
    if (!updated.changes) throw new Error('Cure introuvable.');
    audit('course', courseId, 'update');
    return courseId;
  }
  const result = db.prepare('INSERT INTO treatment_courses(patient_id,title,started_at,planned_sessions,status,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(patientId, title, startedAt, plannedSessions, status, String(input.notes || '').slice(0, 2000), now(), now());
  audit('course', result.lastInsertRowid, 'create');
  return result.lastInsertRowid;
}
function saveAppointment(input) {
  logged();
  const patientId = id(input.patient_id, 'Patient');
  if (!one('SELECT id FROM patients WHERE id=?', patientId)) throw new Error('Patient introuvable.');
  const start = String(input.start_at || '');
  const end = String(input.end_at || '');
  if (!APPOINTMENT_TIME.test(start) || !APPOINTMENT_TIME.test(end) || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end)) || end <= start) throw new Error('Vérifiez l’heure de début et l’heure de fin.');
  if (input.id && !one('SELECT id FROM appointments WHERE id=?', id(input.id, 'Rendez-vous'))) throw new Error('Rendez-vous introuvable.');
  const practitionerId = input.practitioner_id ? id(input.practitioner_id, 'Praticien') : null;
  if (practitionerId && !one('SELECT id FROM practitioners WHERE id=? AND active=1', practitionerId)) throw new Error('Praticien indisponible.');
  const courseId = input.course_id ? id(input.course_id, 'Cure') : null;
  if (courseId && !one('SELECT id FROM treatment_courses WHERE id=? AND patient_id=? AND status=\'active\'', courseId, patientId)) throw new Error('La cure sélectionnée n’est pas active pour ce patient.');
  const status = ALLOWED_APPOINTMENT_STATUS.has(input.status) ? input.status : 'planned';
  const conflict = one(`SELECT p.first_name||' '||p.last_name AS patient FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE a.id<>? AND a.status NOT IN ('cancelled','absent') AND a.start_at<? AND a.end_at>? AND (? IS NULL OR a.practitioner_id IS NULL OR a.practitioner_id=?) LIMIT 1`, input.id || 0, end, start, practitionerId, practitionerId);
  if (conflict) throw new Error(`Ce créneau chevauche le rendez-vous de ${conflict.patient} pour ce praticien.`);
  return transaction(() => {
    const values = [patientId, practitionerId, courseId, start, end, String(input.type || 'Séance').trim().slice(0, 100), status, String(input.notes || '').slice(0, 2000), now()];
    let appointmentId;
    if (input.id) {
      appointmentId = id(input.id, 'Rendez-vous');
      db.prepare('UPDATE appointments SET patient_id=?,practitioner_id=?,course_id=?,start_at=?,end_at=?,type=?,status=?,notes=?,updated_at=? WHERE id=?').run(...values, appointmentId);
    } else {
      appointmentId = db.prepare('INSERT INTO appointments(patient_id,practitioner_id,course_id,start_at,end_at,type,status,notes,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(...values).lastInsertRowid;
    }
    audit('appointment', appointmentId, 'save');
    return appointmentId;
  });
}
function saveSession(input) {
  logged();
  const patientId = id(input.patient_id, 'Patient');
  const sessionDate = dateOnly(input.session_date || today(), 'Date de séance');
  if (!one('SELECT id FROM patients WHERE id=?', patientId)) throw new Error('Patient introuvable.');
  const courseId = input.course_id ? id(input.course_id, 'Cure') : null;
  if (courseId && !one('SELECT id FROM treatment_courses WHERE id=? AND patient_id=?', courseId, patientId)) throw new Error('La cure sélectionnée n’appartient pas à ce patient.');
  const appointmentId = input.appointment_id ? id(input.appointment_id, 'Rendez-vous') : null;
  if (appointmentId && !one('SELECT id FROM appointments WHERE id=? AND patient_id=?', appointmentId, patientId)) throw new Error('Le rendez-vous sélectionné n’appartient pas à ce patient.');
  if (input.id && !one('SELECT id FROM sessions WHERE id=? AND patient_id=?', id(input.id, 'Séance'), patientId)) throw new Error('Séance introuvable pour ce patient.');
  const number = Number(input.session_number || 1);
  if (!Number.isInteger(number) || number < 1 || number > 10000) throw new Error('Numéro de séance invalide.');
  const columns = ['patient_id', 'appointment_id', 'course_id', 'session_date', 'session_number', 'session_type', 'assessment', 'treatment', 'exercises', 'evolution', 'pain_before', 'pain_after', 'recommendations'];
  const values = [patientId, appointmentId, courseId, sessionDate, number, String(input.session_type || 'Séance').slice(0, 120), String(input.assessment || '').slice(0, 6000), String(input.treatment || '').slice(0, 6000), String(input.exercises || '').slice(0, 6000), String(input.evolution || '').slice(0, 6000), input.pain_before === '' ? null : input.pain_before, input.pain_after === '' ? null : input.pain_after, String(input.recommendations || '').slice(0, 6000)];
  for (const key of ['pain_before', 'pain_after']) if (input[key] !== '' && input[key] !== undefined && (!Number.isInteger(Number(input[key])) || Number(input[key]) < 0 || Number(input[key]) > 10)) throw new Error('La douleur doit être comprise entre 0 et 10.');
  return transaction(() => {
    if (appointmentId && one('SELECT id FROM sessions WHERE appointment_id=? AND id<>?', appointmentId, input.id || 0)) throw new Error('Ce rendez-vous est déjà associé à une séance.');
    let sessionId;
    if (input.id) {
      sessionId = id(input.id, 'Séance');
      db.prepare(`UPDATE sessions SET ${columns.map(c => `${c}=?`).join(',')},updated_at=? WHERE id=?`).run(...values, now(), sessionId);
    } else {
      sessionId = db.prepare(`INSERT INTO sessions(${columns.join(',')},updated_at) VALUES(${columns.map(() => '?').join(',')},?)`).run(...values, now()).lastInsertRowid;
    }
    if (appointmentId) db.prepare('UPDATE appointments SET status=\'completed\',updated_at=? WHERE id=?').run(now(), appointmentId);
    audit('session', sessionId, 'save');
    return sessionId;
  });
}
function saveInvoice(input) {
  logged();
  const patientId = id(input.patient_id, 'Patient');
  if (!one('SELECT id FROM patients WHERE id=?', patientId)) throw new Error('Patient introuvable.');
  const issuedAt = dateOnly(input.issued_at || today(), 'Date de facture');
  const totalAmount = amount(input.amount, 'Montant de la facture');
  const discount = amount(input.discount || 0, 'Remise');
  if (totalAmount < 1) throw new Error('Le montant de la facture doit être supérieur à zéro.');
  if (discount > totalAmount) throw new Error('La remise ne peut pas dépasser le montant de la facture.');
  return transaction(() => {
    const year = issuedAt.slice(0, 4);
    const seq = nextNumber('invoices', `F-${year}-`);
    const number = `F-${year}-${String(seq).padStart(4, '0')}`;
    const subtotal = totalAmount;
    const total = subtotal - discount;
    const invoiceId = db.prepare('INSERT INTO invoices(patient_id,number,issued_at,status,discount,subtotal,total,paid,note,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(patientId, number, issuedAt, 'issued', discount, subtotal, total, 0, String(input.note || '').slice(0, 2000), now()).lastInsertRowid;
    db.prepare('INSERT INTO invoice_lines(invoice_id,description,quantity,unit_price,total) VALUES(?,?,?,?,?)').run(invoiceId, String(input.description || 'Séance de kinésithérapie').slice(0, 250), 1, subtotal, subtotal);
    audit('invoice', invoiceId, 'create');
    return invoiceId;
  });
}
function addPayment(input) {
  logged();
  const invoiceId = id(input.invoice_id, 'Facture');
  const paymentAmount = amount(input.amount, 'Montant du paiement');
  const paymentDate = dateOnly(input.payment_date || today(), 'Date du paiement');
  const method = PAYMENT_METHODS.has(input.method) ? input.method : 'Autre';
  if (paymentAmount < 1) throw new Error('Le paiement doit être supérieur à zéro.');
  return transaction(() => {
    const invoice = one('SELECT * FROM invoices WHERE id=?', invoiceId);
    if (!invoice) throw new Error('Facture introuvable.');
    if (invoice.status === 'cancelled') throw new Error('Facture annulée : paiement impossible.');
    const outstanding = Math.max(0, invoice.total - invoice.paid);
    if (paymentAmount > outstanding) throw new Error(`Le paiement dépasse le solde dû de ${outstanding} DA.`);
    const paymentId = db.prepare('INSERT INTO payments(invoice_id,amount,payment_date,method,reference) VALUES(?,?,?,?,?)').run(invoiceId, paymentAmount, paymentDate, method, String(input.reference || '').slice(0, 100)).lastInsertRowid;
    const paid = invoice.paid + paymentAmount;
    db.prepare('UPDATE invoices SET paid=?,status=?,updated_at=? WHERE id=?').run(paid, paid >= invoice.total ? 'paid' : 'partial', now(), invoiceId);
    audit('payment', paymentId, 'create');
    return paymentId;
  });
}

function cancelInvoice(input) {
  admin();
  const invoiceId = id(input.id, 'Facture');
  const reason = String(input.reason || '').trim().slice(0, 300);
  if (reason.length < 3) throw new Error('Indiquez le motif de l’annulation.');
  return transaction(() => {
    const invoice = one('SELECT * FROM invoices WHERE id=?', invoiceId);
    if (!invoice) throw new Error('Facture introuvable.');
    if (invoice.status === 'cancelled') throw new Error('Cette facture est déjà annulée.');
    if (invoice.paid > 0) throw new Error('Une facture avec des paiements ne peut pas être annulée.');
    db.prepare("UPDATE invoices SET status='cancelled',cancelled_at=?,cancel_reason=?,updated_at=? WHERE id=?").run(now(), reason, now(), invoiceId);
    audit('invoice', invoiceId, 'cancel');
    return true;
  });
}
function invoiceDetails(value) {
  admin();
  const invoiceId = id(value, 'Facture');
  const invoice = one('SELECT * FROM invoices WHERE id=?', invoiceId);
  if (!invoice) throw new Error('Facture introuvable.');
  return {
    invoice,
    lines: all('SELECT description,quantity,unit_price,total FROM invoice_lines WHERE invoice_id=? ORDER BY id', invoiceId),
    payments: all('SELECT amount,payment_date,method,reference FROM payments WHERE invoice_id=? ORDER BY payment_date,id', invoiceId),
    patient: one('SELECT number,first_name,last_name,phone,address FROM patients WHERE id=?', invoice.patient_id) || {},
    clinic: one('SELECT name,practitioner,address,phone,email,nif,nis,rc,footer FROM clinic WHERE id=1') || {}
  };
}
function listPractitioners() { logged(); return all('SELECT id,name FROM practitioners WHERE active=1 ORDER BY name'); }
function listAccounts() { admin(); return all('SELECT u.id,u.username,u.role,u.active,u.practitioner_id,COALESCE(u.display_name,p.name) AS practitioner,u.created_at,u.updated_at FROM users u LEFT JOIN practitioners p ON p.id=u.practitioner_id ORDER BY u.role,u.username'); }
function saveAccount(input) {
  admin();
  const username=String(input.username||'').trim();
  const role=String(input.role||'');
  const active=input.active === false || input.active === '0' || input.active === 'false' ? 0 : 1;
  const password=String(input.password||'');
  const practitionerName=String(input.practitioner_name||'').trim().slice(0,100);
  if (!/^[\p{L}\p{N}_.-]{3,80}$/u.test(username)) throw new Error('Utilisez au moins 3 caractères pour le nom d’utilisateur.');
  if (!['practitioner','reception'].includes(role)) throw new Error('Le rôle sélectionné est invalide.');
  if (!practitionerName || practitionerName.length < 2) throw new Error('Le nom du praticien ou du membre d’accueil est obligatoire.');
  if (input.id) {
    const accountId=id(input.id,'Compte'); const current=one('SELECT * FROM users WHERE id=?',accountId);
    if (!current) throw new Error('Compte introuvable.');
    if (current.role==='admin' || accountId===session.id) throw new Error('Le compte administrateur connecté ne peut pas être modifié ici.');
    if (!active && current.active && one("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1").n<1) throw new Error('Au moins un administrateur actif doit être conservé.');
    if (password && password.length < 10) throw new Error('Le nouveau mot de passe doit contenir au moins 10 caractères.');
    const duplicate=one('SELECT id FROM users WHERE username=? AND id<>?',username,accountId); if (duplicate) throw new Error('Ce nom d’utilisateur est déjà utilisé.');
    return transaction(()=>{
      let practitionerId=current.practitioner_id;
      if (role==='practitioner') { if (practitionerId) db.prepare('UPDATE practitioners SET name=?,active=1 WHERE id=?').run(practitionerName,practitionerId); else practitionerId=db.prepare('INSERT INTO practitioners(name) VALUES(?)').run(practitionerName).lastInsertRowid; }
      else { if (practitionerId) db.prepare('UPDATE practitioners SET active=0 WHERE id=?').run(practitionerId); practitionerId=null; }
      if (password) { const salt=crypto.randomBytes(16).toString('hex'); db.prepare('UPDATE users SET username=?,role=?,active=?,practitioner_id=?,display_name=?,password_salt=?,password_hash=?,updated_at=? WHERE id=?').run(username,role,active,practitionerId,practitionerName,salt,hash(password,salt),now(),accountId); }
      else db.prepare('UPDATE users SET username=?,role=?,active=?,practitioner_id=?,display_name=?,updated_at=? WHERE id=?').run(username,role,active,practitionerId,practitionerName,now(),accountId);
      audit('user',accountId,'update'); return accountId;
    });
  }
  if (password.length < 10) throw new Error('Le mot de passe doit contenir au moins 10 caractères.');
  if (one('SELECT id FROM users WHERE username=?',username)) throw new Error('Ce nom d’utilisateur est déjà utilisé.');
  return transaction(()=>{
    let practitionerId=null; if (role==='practitioner') practitionerId=db.prepare('INSERT INTO practitioners(name) VALUES(?)').run(practitionerName).lastInsertRowid;
    const salt=crypto.randomBytes(16).toString('hex'); const result=db.prepare('INSERT INTO users(username,password_salt,password_hash,role,active,practitioner_id,display_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(username,salt,hash(password,salt),role,active,practitionerId,practitionerName,now(),now());
    audit('user',result.lastInsertRowid,'create'); return result.lastInsertRowid;
  });
}
function listPatients() { logged(); return all(`SELECT p.*,COUNT(s.id) AS sessions_count FROM patients p LEFT JOIN sessions s ON s.patient_id=p.id GROUP BY p.id ORDER BY p.last_name,p.first_name`); }
function patientDetails(value) {
  logged();
  const patientId = id(value, 'Patient');
  const patient = one('SELECT * FROM patients WHERE id=?', patientId);
  if (!patient) throw new Error('Patient introuvable.');
  try { audit('patient', patientId, 'view'); } catch { /* la consultation ne doit jamais échouer à cause du journal */ }
  return {
    patient,
    record: one('SELECT * FROM records WHERE patient_id=?', patientId) || {},
    courses: all(`SELECT c.*,COUNT(s.id) AS completed_sessions FROM treatment_courses c LEFT JOIN sessions s ON s.course_id=c.id WHERE c.patient_id=? GROUP BY c.id ORDER BY c.started_at DESC`, patientId),
    sessions: all(`SELECT s.*,a.start_at AS appointment_start FROM sessions s LEFT JOIN appointments a ON a.id=s.appointment_id WHERE s.patient_id=? ORDER BY s.session_date DESC,s.id DESC LIMIT 50`, patientId),
    appointments: all('SELECT a.*,pr.name AS practitioner FROM appointments a LEFT JOIN practitioners pr ON pr.id=a.practitioner_id WHERE a.patient_id=? ORDER BY a.start_at DESC LIMIT 30', patientId),
    invoices: all('SELECT * FROM invoices WHERE patient_id=? ORDER BY issued_at DESC LIMIT 30', patientId)
  };
}
function listAppointments(input = {}) {
  logged();
  const startDay = dateOnly(input.date || today(), 'Date');
  const start = `${startDay}T00:00`;
  let endDay = startDay;
  if (input.mode === 'week') {
    const d = new Date(`${startDay}T12:00:00`);
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    const monday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const end = new Date(`${monday}T12:00:00`); end.setDate(end.getDate() + 7);
    const nextMonday = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    return all(`SELECT a.*,p.first_name||' '||p.last_name AS patient,pr.name AS practitioner FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN practitioners pr ON pr.id=a.practitioner_id WHERE a.start_at>=? AND a.start_at<? ORDER BY a.start_at`, `${monday}T00:00`, `${nextMonday}T00:00`);
  }
  endDay = `${startDay}T23:59`;
  return all(`SELECT a.*,p.first_name||' '||p.last_name AS patient,pr.name AS practitioner FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN practitioners pr ON pr.id=a.practitioner_id WHERE a.start_at>=? AND a.start_at<=? ORDER BY a.start_at`, start, endDay);
}
function listSessions() {
  logged();
  return all(`SELECT s.*,p.first_name||' '||p.last_name AS patient,c.title AS course FROM sessions s JOIN patients p ON p.id=s.patient_id LEFT JOIN treatment_courses c ON c.id=s.course_id ORDER BY s.session_date DESC,s.id DESC LIMIT 500`);
}
function listInvoices() {
  logged();
  return all(`SELECT i.*,p.first_name||' '||p.last_name AS patient,CASE WHEN i.status='cancelled' THEN 0 ELSE MAX(i.total-i.paid,0) END AS balance FROM invoices i JOIN patients p ON p.id=i.patient_id ORDER BY i.issued_at DESC,i.id DESC LIMIT 500`);
}
function dashboard() {
  logged();
  return {
    patients: one("SELECT COUNT(*) AS n FROM patients WHERE status='active'").n,
    today: one("SELECT COUNT(*) AS n FROM appointments WHERE date(start_at)=date('now','localtime') AND status NOT IN ('cancelled','absent')").n,
    invoices: one("SELECT COUNT(*) AS n FROM invoices WHERE status IN ('issued','partial')").n,
    paid: one("SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE substr(payment_date,1,7)=strftime('%Y-%m','now','localtime')").n,
    balanceDue: one("SELECT COALESCE(SUM(MAX(total-paid,0)),0) AS n FROM invoices WHERE status IN ('issued','partial')").n,
    appointments: all(`SELECT a.id,a.patient_id,a.start_at,a.end_at,a.type,a.status,a.notes,p.first_name||' '||p.last_name AS patient,p.phone,pr.name AS practitioner FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN practitioners pr ON pr.id=a.practitioner_id WHERE date(a.start_at)=date('now','localtime') ORDER BY a.start_at,a.id`),
    backup: one("SELECT value FROM settings WHERE key='last_auto_backup_at'")?.value || ''
  };
}
function searchPatients(value) {
  logged();
  const query = String(value || '').trim().slice(0, 80);
  if (query.length < 2) return [];
  const pattern = `%${query.replace(/[\\%_]/g, char => `\\${char}`)}%`;
  return all(`SELECT id,number,first_name,last_name,phone FROM patients WHERE first_name LIKE ? ESCAPE '\\' OR last_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR number LIKE ? ESCAPE '\\' ORDER BY last_name,first_name LIMIT 10`, pattern, pattern, pattern, pattern);
}

async function makeBackup(targetPath) {
  const destination = path.resolve(targetPath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (fs.existsSync(destination)) fs.rmSync(destination);
  const escaped = destination.replaceAll("'", "''");
  db.exec(`VACUUM main INTO '${escaped}'`);
  const check = new DatabaseSync(destination);
  try {
    const result = check.prepare('PRAGMA integrity_check').get();
    if (result.integrity_check !== 'ok') throw new Error('La vérification de la sauvegarde a échoué.');
  } finally { check.close(); }
  return destination;
}
async function automaticBackup() {
  try {
    const last = one("SELECT value FROM settings WHERE key='last_auto_backup_date'")?.value;
    if (last === today()) return;
    const folder = path.join(app.getPath('userData'), 'backups');
    const target = path.join(folder, `kine-clinic-auto-${today()}.db`);
    await makeBackup(target);
    db.prepare("INSERT INTO settings(key,value) VALUES('last_auto_backup_date',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(today());
    db.prepare("INSERT INTO settings(key,value) VALUES('last_auto_backup_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(now());
    const backups = fs.readdirSync(folder).filter(name => /^kine-clinic-auto-\d{4}-\d{2}-\d{2}\.db$/.test(name)).sort().reverse();
    for (const old of backups.slice(14)) fs.rmSync(path.join(folder, old), { force: true });
  } catch (error) {
    console.error('Sauvegarde automatique non terminée:', error.message);
  }
}
async function exportBackup(input = {}) {
  admin();
  const password = String(input.password || '');
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Choisissez un mot de passe de sauvegarde d’au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  const choice = await dialog.showSaveDialog(win, { defaultPath: `kine-clinic-${today()}.kcbak`, filters: [{ name: 'Sauvegarde chiffrée KINE-CLINIC', extensions: ['kcbak'] }] });
  if (choice.canceled || !choice.filePath) return false;
  const temp = path.join(app.getPath('userData'), `export-${crypto.randomUUID()}.tmp`);
  try {
    await makeBackup(temp);
    await encryptFile(temp, choice.filePath, password);
  } finally { fs.rmSync(temp, { force: true }); }
  audit('backup', path.basename(choice.filePath), 'export');
  return true;
}
function validateBackup(filePath) {
  const invalid = () => new Error('Cette sauvegarde est endommagée ou ne correspond pas à KINE-CLINIC.');
  let check;
  try { check = new DatabaseSync(filePath, { readOnly: true }); } catch { throw invalid(); }
  try {
    const integrity = check.prepare('PRAGMA integrity_check').get();
    const required = ['users', 'patients', 'appointments', 'invoices', 'payments'];
    const tables = new Set(check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    if (integrity?.integrity_check !== 'ok' || required.some(name => !tables.has(name))) throw invalid();
    return true;
  } catch { throw invalid(); }
  finally { check.close(); }
}
async function chooseRestoreFile() {
  admin();
  pendingRestoreFile = null;
  const choice = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Sauvegarde KINE-CLINIC', extensions: ['kcbak', 'db'] }] });
  if (choice.canceled || !choice.filePaths?.[0]) return null;
  pendingRestoreFile = path.resolve(choice.filePaths[0]);
  return { name: path.basename(pendingRestoreFile), encrypted: isEncryptedBackup(pendingRestoreFile) };
}
async function restoreBackup(input = {}) {
  admin();
  if (!pendingRestoreFile) throw new Error('Choisissez d’abord un fichier de sauvegarde.');
  const picked = pendingRestoreFile;
  const adminName = session.username;
  const dataDir = app.getPath('userData');
  const live = path.join(dataDir, 'clinique.db');
  let temp = null;
  try {
    let source = picked;
    if (isEncryptedBackup(picked)) {
      temp = path.join(dataDir, `restore-source-${crypto.randomUUID()}.tmp`);
      await decryptFile(picked, temp, String(input.password || ''));
      source = temp;
    }
    validateBackup(source);
    await restoreDatabaseFile({
      source,
      live,
      dataDir,
      makeBackup,
      validateBackup,
      closeDatabase: () => db.close(),
      openDatabase,
      onCleanupError: error => console.warn('Ancienne base conservée après restauration:', error.message)
    });
  } finally { if (temp) fs.rmSync(temp, { force: true }); }
  pendingRestoreFile = null;
  session = null;
  audit('backup', `${path.basename(picked)} (par ${adminName})`, 'restore', null);
  return true;
}
async function importLicense() {
  admin();
  const choice = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Licence KINE-CLINIC', extensions: ['kclic'] }] });
  if (choice.canceled || !choice.filePaths?.[0]) return null;
  const file = path.resolve(choice.filePaths[0]);
  if (fs.statSync(file).size > 20 * 1024) throw new Error('Fichier de licence illisible.');
  const status = licensing.importLicense(fs.readFileSync(file, 'utf8'));
  audit('license', status.licenseId, 'import');
  return status;
}
const api = {
  'auth.state': () => { if (session) logged(); return { first: !one('SELECT 1 FROM users'), session: session ? { id: session.id, username: session.username, role: session.role } : null }; },
  'auth.create': input => {
    if (one('SELECT 1 FROM users')) throw new Error('Le compte administrateur existe déjà.');
    const username = String(input.username || '').trim().slice(0, 80);
    const password = String(input.password || '');
    if (!/^[\p{L}\p{N}_.-]{3,80}$/u.test(username)) throw new Error('Utilisez au moins 3 caractères pour le nom d’utilisateur.');
    if (password.length < 10) throw new Error('Choisissez un mot de passe d’au moins 10 caractères.');
    const salt = crypto.randomBytes(16).toString('hex');
    const result = db.prepare('INSERT INTO users(username,password_salt,password_hash,role,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(username, salt, hash(password, salt), 'admin', now(), now());
    session = { id: result.lastInsertRowid, username, role: 'admin', lastActivity: Date.now() };
    audit('user', session.id, 'create_admin');
    return { id: session.id, username, role: 'admin' };
  },
  'auth.login': input => {
    const username = String(input.username || '').trim();
    const attemptKey = username.toLowerCase();
    const attemptNow = Date.now();
    for (const [key, state] of loginAttempts) {
      if (attemptNow - state.windowStartedAt >= LOGIN_WINDOW_MS && (!state.lockUntil || state.lockUntil <= attemptNow)) loginAttempts.delete(key);
    }
    let attemptState = loginAttempts.get(attemptKey);
    if (attemptState?.lockUntil > attemptNow) throw new Error('Trop de tentatives de connexion. Réessayez dans quelques minutes.');
    if (attemptState && attemptNow - attemptState.windowStartedAt >= LOGIN_WINDOW_MS) {
      loginAttempts.delete(attemptKey);
      attemptState = null;
    }
    const user = one('SELECT * FROM users WHERE username=? AND active=1', username);
    const salt = user?.password_salt || 'kine-clinic-invalid-user-salt';
    const candidate = hash(String(input.password || ''), salt);
    const candidateBytes = Buffer.from(candidate);
    const storedBytes = Buffer.from(String(user?.password_hash || ''));
    const matches = candidateBytes.length === storedBytes.length && crypto.timingSafeEqual(candidateBytes, storedBytes);
    if (!user || !matches) {
      const state = attemptState || { count: 0, windowStartedAt: attemptNow, lockUntil: 0 };
      state.count += 1;
      if (state.count >= LOGIN_ATTEMPT_LIMIT) state.lockUntil = attemptNow + LOGIN_LOCK_MS;
      loginAttempts.set(attemptKey, state);
      if (loginAttempts.size > MAX_LOGIN_TRACKED) {
        const oldestKey = [...loginAttempts.keys()].find(key => key !== attemptKey);
        if (oldestKey !== undefined) loginAttempts.delete(oldestKey);
      }
      audit('auth', username, 'login_failed', user?.id ?? null);
      if (state.lockUntil > attemptNow) throw new Error('Trop de tentatives de connexion. Réessayez dans quelques minutes.');
      throw new Error('Identifiants incorrects.');
    }
    loginAttempts.delete(attemptKey);
    const role=['admin','practitioner','reception'].includes(user.role) ? user.role : 'reception';
    session = { id: user.id, username: user.username, role, lastActivity: Date.now() };
    pendingRestoreFile = null;
    audit('auth', user.id, 'login');
    return { id: session.id, username: session.username, role: session.role };
  },
  'auth.logout': () => { logged(); audit('auth', session.id, 'logout'); session = null; pendingRestoreFile = null; return true; },
  'dashboard': () => { const data=dashboard(); if (session.role!=='admin') { delete data.invoices; delete data.paid; delete data.balanceDue; delete data.backup; } return data; },
  'accounts.list': listAccounts,
  'accounts.save': saveAccount,
  'clinic.get': () => { logged(); return one('SELECT * FROM clinic WHERE id=1'); },
  'clinic.save': input => {
    admin();
    db.prepare('UPDATE clinic SET name=?,practitioner=?,address=?,phone=?,email=?,nif=?,nis=?,rc=?,footer=?,updated_at=? WHERE id=1').run(String(input.name || 'KINE-CLINIC').slice(0, 120), String(input.practitioner || '').slice(0, 120), String(input.address || '').slice(0, 500), String(input.phone || '').slice(0, 40), String(input.email || '').slice(0, 160), String(input.nif || '').slice(0, 80), String(input.nis || '').slice(0, 80), String(input.rc || '').slice(0, 80), String(input.footer || '').slice(0, 500), now());
    audit('clinic', 1, 'update');
    return true;
  },
  'practitioners.list': listPractitioners,
  'practitioners.add': input => {
    admin();
    const name = String(input.name || '').trim().slice(0, 100);
    if (name.length < 2) throw new Error('Le nom du praticien doit comporter au moins 2 caractères.');
    const result = db.prepare('INSERT INTO practitioners(name) VALUES(?)').run(name);
    audit('practitioner', result.lastInsertRowid, 'create');
    return result.lastInsertRowid;
  },
  'patients.list': listPatients,
  'patients.search': searchPatients,
  'patients.get': patientDetails,
  'patients.save': savePatient,
  'records.save': saveRecord,
  'courses.save': saveCourse,
  'appointments.list': listAppointments,
  'appointments.save': saveAppointment,
  'sessions.list': listSessions,
  'sessions.save': saveSession,
  'invoices.list': listInvoices,
  'invoices.save': saveInvoice,
  'invoices.cancel': cancelInvoice,
  'invoices.get': invoiceDetails,
  'payments.add': addPayment,
  'reports': () => {
    admin();
    return {
      months: all("SELECT substr(payment_date,1,7) AS month,SUM(amount) AS amount FROM payments GROUP BY substr(payment_date,1,7) ORDER BY month DESC LIMIT 12"),
      log: all('SELECT l.*,u.username FROM activity_log l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 500')
    };
  },
  'backup.export': exportBackup,
  'backup.choose': chooseRestoreFile,
  'backup.restore': restoreBackup,
  'license.status': () => { logged(); return licensing.status(); },
  'license.import': importLicense
};

function trustedMainFrame(event) {
  if (!win || event.sender.id !== win.webContents.id || event.senderFrame !== event.sender.mainFrame) return false;
  try { return path.resolve(fileURLToPath(event.senderFrame.url)) === path.resolve(__dirname, 'index.html'); }
  catch { return false; }
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });
if (singleInstance) app.whenReady().then(async () => {
  openDatabase();
  const setting = key => { try { return one('SELECT value FROM settings WHERE key=?', key)?.value ?? null; } catch { return null; } };
  const saveSetting = (key, value) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
  for (const name of fs.readdirSync(app.getPath('userData'))) if (/^(export|restore-source)-.*\.tmp$/.test(name)) fs.rmSync(path.join(app.getPath('userData'), name), { force: true });
  licensing = createLicenseManager({ dataDir: app.getPath('userData'), publicKeyPem: PUBLIC_KEY_PEM, readSetting: setting, writeSetting: saveSetting });
  licensing.status();
  await automaticBackup();
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 850, minHeight: 620, show: false,
    backgroundColor: '#f3f7f7',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: !app.isPackaged }
  });
  win.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, target) => {
    try { if (path.resolve(fileURLToPath(target)) !== path.resolve(__dirname, 'index.html')) event.preventDefault(); }
    catch { event.preventDefault(); }
  });
  ipcMain.handle('api', async (event, command, payload) => {
    if (!trustedMainFrame(event)) return { ok: false, message: 'Appel non autorisé.' };
    try {
      if (!Object.hasOwn(api, command)) throw new Error('Commande inconnue.');
      const role=session?.role;
      const common=new Set(['auth.state','auth.create','auth.login','auth.logout']);
      const adminOnly=new Set(['clinic.get','clinic.save','practitioners.add','accounts.list','accounts.save','reports','backup.export','backup.choose','backup.restore','license.import','invoices.cancel','invoices.get']);
      const practitioner=new Set(['license.status','dashboard','practitioners.list','patients.list','patients.search','patients.get','patients.save','records.save','courses.save','appointments.list','appointments.save','sessions.list','sessions.save']);
      const reception=new Set(['license.status','dashboard','practitioners.list','patients.list','patients.search','patients.get','patients.save','appointments.list','appointments.save']);
      if (!common.has(command)) { logged(); if (role==='admin') {} else if (adminOnly.has(command)) throw new Error('Autorisation administrateur requise.'); else if (role==='practitioner' && !practitioner.has(command)) throw new Error('Cette action n’est pas autorisée pour le rôle praticien.'); else if (role==='reception' && !reception.has(command)) throw new Error('Cette action n’est pas autorisée pour le rôle accueil.'); else if (!['admin','practitioner','reception'].includes(role)) throw new Error('Rôle de compte invalide.'); }
      if (WRITE_COMMANDS.has(command)) licensing.assertCanWrite();
      const result=await api[command](payload || {});
      if (command==='patients.get' && role==='reception' && result) { const patient={...result.patient}; delete patient.notes; delete patient.payer; return { ok:true, data:{ patient, record:{}, courses:[], sessions:[], appointments:result.appointments.map(({notes,...a})=>a), invoices:[] } }; }
      if (command==='patients.get' && role==='practitioner' && result) result.invoices=[];
      if (command==='patients.list' && role==='reception') return { ok:true, data:result.map(({notes,payer,sessions_count,...patient})=>patient) };
      if ((command==='appointments.list' || command==='dashboard') && role!=='admin' && Array.isArray(result)) return { ok:true, data:result.map(({notes,phone,...appointment})=>appointment) };
      if (command==='dashboard' && role!=='admin') result.appointments=result.appointments.map(({notes,phone,...appointment})=>appointment);
      return { ok: true, data: result };
    } catch (error) {
      return { ok: false, message: error.message || 'Une erreur est survenue.' };
    }
  });
  win.on('ready-to-show', () => win.show());
  await win.loadFile('index.html');
  setInterval(() => {
    if (session && Date.now() - session.lastActivity > SESSION_IDLE_MS) {
      session = null;
      if (win && !win.isDestroyed()) win.webContents.send('session-expired');
    }
  }, 30_000).unref();
  setInterval(() => { automaticBackup(); }, 60 * 60 * 1000).unref();
});
app.on('before-quit', () => { try { db?.close(); } catch { /* database may already be closed for restore */ } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
