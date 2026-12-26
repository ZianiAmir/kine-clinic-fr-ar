'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');

const project = path.resolve(__dirname, '..');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function until(fn, timeout = 30000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) { last = error; }
    await delay(200);
  }
  throw last || new Error('Délai dépassé pendant le démarrage d’Electron.');
}

function connectCDP(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let nextId = 0;
    const pending = new Map();
    ws.addEventListener('open', () => resolve({
      evaluate(expression) {
        const id = ++nextId;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
        });
      },
      close() { ws.close(); }
    }));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      if (!message.id || !pending.has(message.id)) return;
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item.rej(new Error(message.error.message));
      else if (message.result?.exceptionDetails) item.rej(new Error(message.result.exceptionDetails.exception?.description || message.result.exceptionDetails.text));
      else item.res(message.result?.result?.value);
    });
  });
}

const date = offset => {
  const value = new Date();
  value.setDate(value.getDate() + offset);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
};

test('intégration Electron : dossiers, agenda, séances, paiements et sauvegarde', { timeout: 90000 }, async t => {
  if (process.platform !== 'linux' || !fs.existsSync('/usr/bin/xvfb-run')) {
    t.skip('Test interactif réservé à Linux avec Xvfb.');
    return;
  }

  const electron = require('electron');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kine-clinic-test-'));
  const { DatabaseSync } = require('node:sqlite');
  const legacy = new DatabaseSync(path.join(profile, 'clinique.db'));
  legacy.exec('CREATE TABLE patients(id INTEGER PRIMARY KEY,nom TEXT,naissance TEXT,telephone TEXT,notes TEXT); CREATE TABLE rdv(id INTEGER PRIMARY KEY,patient_id INTEGER,date TEXT,heure TEXT,statut TEXT,observation TEXT);');
  legacy.prepare('INSERT INTO patients(id,nom,naissance,telephone,notes) VALUES(?,?,?,?,?)').run(42, 'Patient Fictif', '1988-04-15', '0000000001', 'Dossier de test fictif');
  legacy.prepare('INSERT INTO rdv(id,patient_id,date,heure,statut,observation) VALUES(?,?,?,?,?,?)').run(7, 42, date(1), '09:00', 'Prévu', 'Rendez-vous antérieur');
  legacy.close();
  const port = await freePort();
  const logPath = path.join(profile, 'electron.log');
  const log = fs.openSync(logPath, 'w');
  const child = spawn('/usr/bin/xvfb-run', ['-a', electron, '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '.'], {
    cwd: project,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
    stdio: ['ignore', log, log]
  });
  let client;
  t.after(async () => {
    client?.close();
    child.kill('SIGTERM');
    await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(5000)]);
    if (child.exitCode === null) child.kill('SIGKILL');
    fs.closeSync(log);
    fs.rmSync(profile, { recursive: true, force: true });
  });

  const page = await until(async () => {
    if (child.exitCode !== null) throw new Error(`Electron s’est fermé. Consultez ${logPath}`);
    const response = await fetch(`http://127.0.0.1:${port}/json`);
    if (!response.ok) return null;
    const pages = await response.json();
    return pages.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
  });
  client = await connectCDP(page.webSocketDebuggerUrl);
  await until(() => client.evaluate(`Boolean(document.querySelector('#loginForm'))`));

  const state = await client.evaluate(`window.kineClinic.invoke('auth.state')`);
  assert.equal(state.ok, true);
  assert.equal(state.data.first, true);
  await client.evaluate(`(() => { const f=document.querySelector('#loginForm'); f.elements.username.value='admin-test'; f.elements.password.value='Test-Clinic-2026!'; f.requestSubmit(); return true })()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('[data-action="new-patient"]'))`));
  const authDb = new DatabaseSync(path.join(profile, 'clinique.db'));
  authDb.prepare('INSERT INTO users(username,password_salt,password_hash,role,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('hash-vide', 'sel-test', '', 'reception', 1, new Date().toISOString(), new Date().toISOString());
  authDb.close();
  const emptyHashLogin = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username: 'hash-vide', password: 'Mot-de-passe-test!' })})`);
  assert.equal(emptyHashLogin.ok, false);
  assert.equal(emptyHashLogin.message, 'Identifiants incorrects.', 'un hash vide doit produire un refus normal, pas une erreur technique');
  const permissionState = await client.evaluate(`navigator.permissions.query({name:'geolocation'}).then(result=>result.state)`);
  assert.equal(permissionState, 'denied', 'les permissions Chromium sont refusées par défaut');
  assert.equal(await client.evaluate(`Boolean(document.querySelector('#dashboardDate') && document.querySelector('#dashboardTime') && document.querySelector('#dashboardSearch'))`), true, 'date, heure et recherche doivent apparaître sur le tableau de bord');
  assert.equal(await client.evaluate(`Boolean(document.querySelector('#modal'))`), true, 'la fenêtre modale doit rester présente après connexion');

  await client.evaluate(`document.querySelector('[data-action="new-patient"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#modal[open] #modalForm'))`));
  await client.evaluate(`(() => { const f=document.querySelector('#modalForm'); f.elements.first_name.value='TestPatient'; f.elements.last_name.value='Fictif'; f.elements.phone.value='0000000002'; f.requestSubmit(); return true })()`);
  await until(() => client.evaluate(`!document.querySelector('#modal').open`));
  const patients = await until(async () => {
    const response = await client.evaluate(`window.kineClinic.invoke('patients.list')`);
    return response.ok && response.data.length ? response.data : null;
  });
  const migrated = patients.find(patient => patient.id === 42);
  assert.ok(migrated, 'le dossier historique doit être conservé');
  assert.equal(migrated.first_name, 'Patient');
  assert.equal(migrated.last_name, 'Fictif');
  assert.equal(migrated.phone, '0000000001');
  const searchResult = await client.evaluate(`window.kineClinic.invoke('patients.search', 'Patient')`);
  assert.equal(searchResult.ok, true, searchResult.message);
  assert.ok(searchResult.data.some(patient => patient.id === 42), 'la recherche doit retrouver un dossier migré');
  const inserted = patients.find(patient => patient.first_name === 'TestPatient');
  assert.ok(inserted, 'le nouveau patient doit être enregistré');
  const patientId = inserted.id;
  const legacyAppointments = await client.evaluate(`window.kineClinic.invoke('appointments.list', ${JSON.stringify({ date: date(1), mode: 'day' })})`);
  assert.equal(legacyAppointments.ok, true, legacyAppointments.message);
  assert.ok(legacyAppointments.data.some(item => item.id === 7 && item.patient_id === 42), 'le rendez-vous historique reste lié au dossier');

  const record = await client.evaluate(`window.kineClinic.invoke('records.save', ${JSON.stringify({ patient_id: patientId, reason: 'Lombalgie', allergies: 'Aucune connue', treatment_plan: 'Mobilité douce' })})`);
  assert.equal(record.ok, true);
  const course = await client.evaluate(`window.kineClinic.invoke('courses.save', ${JSON.stringify({ patient_id: patientId, title: 'Rééducation fonctionnelle', started_at: date(0), planned_sessions: '8' })})`);
  assert.equal(course.ok, true, course.message);

  const practitioners = await client.evaluate(`window.kineClinic.invoke('practitioners.list')`);
  assert.equal(practitioners.ok, true);
  const startAt = `${date(0)}T10:00`;
  const endAt = `${date(0)}T10:30`;
  const appointmentPayload = { patient_id: patientId, practitioner_id: practitioners.data[0].id, course_id: course.data, start_at: startAt, end_at: endAt, type: 'Séance', status: 'planned' };
  const appointment = await client.evaluate(`window.kineClinic.invoke('appointments.save', ${JSON.stringify(appointmentPayload)})`);
  assert.equal(appointment.ok, true, appointment.message);
  const conflict = await client.evaluate(`window.kineClinic.invoke('appointments.save', ${JSON.stringify({ ...appointmentPayload, start_at: `${date(0)}T10:15`, end_at: `${date(0)}T10:45` })})`);
  assert.equal(conflict.ok, false, 'un chevauchement du praticien doit être bloqué');

  const sessionPayload = { patient_id: patientId, appointment_id: appointment.data, course_id: course.data, session_date: date(0), session_number: 1, pain_before: '5', pain_after: '3', treatment: 'Mobilisations douces' };
  const session = await client.evaluate(`window.kineClinic.invoke('sessions.save', ${JSON.stringify(sessionPayload)})`);
  assert.equal(session.ok, true, session.message);
  const duplicate = await client.evaluate(`window.kineClinic.invoke('sessions.save', ${JSON.stringify(sessionPayload)})`);
  assert.equal(duplicate.ok, false, 'un rendez-vous ne doit pas être lié à deux séances');
  const detail = await client.evaluate(`window.kineClinic.invoke('patients.get', ${patientId})`);
  assert.equal(detail.data.record.reason, 'Lombalgie');
  assert.equal(detail.data.courses[0].completed_sessions, 1);
  assert.equal(detail.data.appointments[0].status, 'completed');

  const invoice = await client.evaluate(`window.kineClinic.invoke('invoices.save', ${JSON.stringify({ patient_id: patientId, issued_at: date(1), description: 'Bilan', amount: '6000', discount: '0' })})`);
  assert.equal(invoice.ok, true, invoice.message);
  const payment = await client.evaluate(`window.kineClinic.invoke('payments.add', ${JSON.stringify({ invoice_id: invoice.data, amount: '2500', payment_date: date(1), method: 'Espèces' })})`);
  assert.equal(payment.ok, true, payment.message);
  const overpayment = await client.evaluate(`window.kineClinic.invoke('payments.add', ${JSON.stringify({ invoice_id: invoice.data, amount: '4000', payment_date: date(1), method: 'Espèces' })})`);
  assert.equal(overpayment.ok, false, 'un encaissement supérieur au solde doit être bloqué');
  const invoices = await client.evaluate(`window.kineClinic.invoke('invoices.list')`);
  assert.equal(invoices.data[0].paid, 2500);
  assert.equal(invoices.data[0].balance, 3500);
  const dashboard = await client.evaluate(`window.kineClinic.invoke('dashboard')`);
  assert.equal(dashboard.ok, true, dashboard.message);
  assert.equal(dashboard.data.balanceDue, 3500, 'le solde global doit additionner les montants encore dus');
  assert.ok(dashboard.data.appointments.some(item => item.id === appointment.data && item.patient_id === patientId), 'le planning du jour doit inclure le rendez-vous créé');
  await client.evaluate(`(() => { S.view='dashboard'; return render() })()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('[data-action="edit-appointment"][data-id="${appointment.data}"]'))`));
  assert.equal(await client.evaluate(`document.querySelector('.dashboard-appointment [data-action="patient-file"]').dataset.id`), String(patientId));
  await client.evaluate(`document.querySelector('.dashboard-appointment [data-action="patient-file"]').click()`);
  await until(() => client.evaluate(`document.querySelector('#content h1')?.textContent.includes('TestPatient')`));
  await client.evaluate(`document.querySelector('[data-nav="dashboard"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#dashboardSearch'))`));
  await client.evaluate(`(() => { const input=document.querySelector('#dashboardSearch'); input.value='Patient'; input.dispatchEvent(new Event('input', {bubbles:true})); return true })()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#dashboardSearchResults [data-action="patient-file"][data-id="42"]'))`));
  await client.evaluate(`document.querySelector('[data-language="ar"]').click()`);
  await until(() => client.evaluate(`document.documentElement.lang === 'ar' && document.documentElement.dir === 'rtl' && document.querySelector('[data-nav="patients"]')?.textContent.includes('المرضى')`));
  assert.equal(await client.evaluate(`localStorage.getItem('kine-clinic-language')`), 'ar', 'le choix arabe doit être mémorisé');
  await client.evaluate(`document.querySelector('[data-nav="patients"]').click()`);
  await until(() => client.evaluate(`document.querySelector('#content h1')?.textContent === 'المرضى' && document.querySelector('#patientSearch')?.placeholder === 'الاسم أو الهاتف أو رقم الملف'`));
  await client.evaluate(`document.querySelector('[data-language="fr"]').click()`);
  await until(() => client.evaluate(`document.documentElement.lang === 'fr' && document.documentElement.dir === 'ltr' && document.querySelector('[data-nav="patients"]')?.textContent.includes('Patients')`));
  await client.evaluate(`document.querySelector('[data-language="en"]').click()`);
  await until(() => client.evaluate(`document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr' && document.querySelector('[data-nav="agenda"]')?.textContent.includes('Schedule')`));
  assert.equal(await client.evaluate(`localStorage.getItem('kine-clinic-language')`), 'en', 'le choix anglais doit être mémorisé');
  await client.evaluate(`document.querySelector('[data-nav="patients"]').click()`);
  await until(() => client.evaluate(`document.querySelector('#content h1')?.textContent === 'Patients' && document.querySelector('#patientSearch')?.placeholder === 'Name, phone number, or record number'`));
  assert.equal(await client.evaluate(`localizeMessage('Identifiants incorrects.')`), 'Incorrect credentials.', 'les messages d’erreur doivent être traduits en anglais');
  assert.equal(await client.evaluate(`localizeMessage('Montant invalide.')`), 'Invalid amount.', 'les erreurs de validation paramétrées doivent être traduites');
  assert.equal(await client.evaluate(`localizeMessage('Le paiement dépasse le solde dû de 1000 DA.')`), 'The payment exceeds the outstanding balance of 1000 DZD.', 'les montants dynamiques doivent garder leur valeur et leur devise');
  assert.equal(await client.evaluate(`localizeMessage('Version de démonstration limitée à 20 patients. Importez une licence pour en ajouter.')`), 'The demo version is limited to 20 patients. Import a license to add more.');
  await client.evaluate(`document.querySelector('[data-language="fr"]').click()`);
  await until(() => client.evaluate(`document.documentElement.lang === 'fr' && document.querySelector('[data-nav="patients"]')?.textContent.includes('Patients')`));
  await client.evaluate(`(() => { S.view='agenda'; return render() })()`);
  await until(() => client.evaluate(`document.querySelector('#content h1')?.textContent === 'Agenda'`));
  assert.equal(await client.evaluate(`Boolean(document.querySelector('[data-action="reminder"]'))`), false, 'aucune action de rappel externe ne doit figurer dans l’agenda');
  const removedReminder = await client.evaluate(`window.kineClinic.invoke('appointments.reminder', { appointment_id: 7 })`);
  assert.equal(removedReminder.ok, false, 'l’ancien canal IPC de rappel doit être retiré');

  const practitionerAccount = await client.evaluate(`window.kineClinic.invoke('accounts.save', ${JSON.stringify({ username:'praticien-test', practitioner_name:'Dr Test', role:'practitioner', password:'Praticien-Test-2026!', active:true })})`);
  assert.equal(practitionerAccount.ok, true, practitionerAccount.message);
  const receptionAccount = await client.evaluate(`window.kineClinic.invoke('accounts.save', ${JSON.stringify({ username:'accueil-test', practitioner_name:'Agent accueil', role:'reception', password:'Accueil-Test-2026!', active:true })})`);
  assert.equal(receptionAccount.ok, true, receptionAccount.message);
  const accounts = await client.evaluate(`window.kineClinic.invoke('accounts.list')`);
  assert.equal(accounts.ok, true);
  assert.equal(accounts.data.length, 4, 'le compte admin, le compte de hash malformé et les deux comptes créés doivent être listés');
  const protectedAdmin = await client.evaluate(`window.kineClinic.invoke('accounts.save', ${JSON.stringify({ id: accounts.data.find(item=>item.role==='admin').id, username:'admin-test', practitioner_name:'Admin', role:'reception', active:false })})`);
  assert.equal(protectedAdmin.ok, false, 'le compte administrateur ne doit pas pouvoir être rétrogradé');
  const updatedAccount = await client.evaluate(`window.kineClinic.invoke('accounts.save', ${JSON.stringify({ id: practitionerAccount.data, username:'praticien-modifie', practitioner_name:'Dr Test Modifié', role:'practitioner', active:true })})`);
  assert.equal(updatedAccount.ok, true, updatedAccount.message);

  await client.evaluate(`window.kineClinic.invoke('auth.logout')`);
  const practitionerLogin = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'praticien-modifie', password:'Praticien-Test-2026!' })})`);
  assert.equal(practitionerLogin.ok, true, practitionerLogin.message);
  assert.equal(practitionerLogin.data.role, 'practitioner');
  assert.equal((await client.evaluate(`window.kineClinic.invoke('reports')`)).ok, false, 'un praticien ne peut pas consulter les rapports financiers');
  assert.equal((await client.evaluate(`window.kineClinic.invoke('invoices.list')`)).ok, false, 'un praticien ne peut pas lire les factures');
  const practitionerDetails = await client.evaluate(`window.kineClinic.invoke('patients.get', ${patientId})`);
  assert.equal(practitionerDetails.ok, true);
  assert.equal(practitionerDetails.data.record.reason, 'Lombalgie');
  assert.deepEqual(practitionerDetails.data.invoices, [], 'les données financières ne sont pas renvoyées au praticien');
  await client.evaluate(`window.kineClinic.invoke('auth.state').then(r=>{S.session=r.data.session;return render()})`);
  assert.equal(await client.evaluate(`Boolean(document.querySelector('[data-nav="invoices"]') || document.querySelector('[data-nav="settings"]'))`), false, 'la navigation du praticien masque facturation et paramètres');

  await client.evaluate(`window.kineClinic.invoke('auth.logout')`);
  const receptionLogin = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'accueil-test', password:'Accueil-Test-2026!' })})`);
  assert.equal(receptionLogin.ok, true, receptionLogin.message);
  assert.equal(receptionLogin.data.role, 'reception');
  assert.equal((await client.evaluate(`window.kineClinic.invoke('sessions.list')`)).ok, false, 'l’accueil ne peut pas consulter les séances cliniques');
  assert.equal((await client.evaluate(`window.kineClinic.invoke('accounts.list')`)).ok, false, 'l’accueil ne peut pas administrer les comptes');
  const receptionDetails = await client.evaluate(`window.kineClinic.invoke('patients.get', ${patientId})`);
  assert.equal(receptionDetails.ok, true);
  assert.equal(receptionDetails.data.patient.first_name, 'TestPatient');
  assert.deepEqual(receptionDetails.data.record, {}, 'l’accueil ne reçoit pas le dossier clinique');
  assert.deepEqual(receptionDetails.data.sessions, [], 'l’accueil ne reçoit pas l’historique clinique');
  assert.deepEqual(receptionDetails.data.invoices, [], 'l’accueil ne reçoit pas les factures');
  const receptionDashboard = await client.evaluate(`window.kineClinic.invoke('dashboard')`);
  assert.equal(receptionDashboard.ok, true);
  assert.equal('balanceDue' in receptionDashboard.data, false, 'les agrégats financiers sont retirés du tableau de bord accueil');
  await client.evaluate(`(()=>{S.session=${JSON.stringify(receptionLogin.data)};S.patientId=${patientId};S.view='patient';return render()})()`);
  await until(() => client.evaluate(`document.querySelector('#content h1')?.textContent.includes('TestPatient')`));
  assert.equal(await client.evaluate(`Boolean(document.querySelector('#recordForm') || document.querySelector('[data-action="new-course"]') || document.querySelector('[data-action="new-session-for-patient"]'))`), false, 'le formulaire clinique et les actions de soin sont masqués à l’accueil');
  assert.equal(await client.evaluate(`document.querySelector('#content').textContent.includes('Factures')`), false, 'la fiche UI accueil ne montre pas la facturation');
  await client.evaluate(`(()=>{S.view='patients';return render()})()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#patientTable'))`));
  assert.equal(await client.evaluate(`document.querySelector('#patientTable thead').textContent.includes('Séances')`), false, 'la liste accueil ne présente pas un compteur clinique absent');
  assert.equal(await client.evaluate(`document.querySelectorAll('#patientTable tbody tr:first-child td').length`), 4, 'la ligne accueil ne contient que les coordonnées, le statut et les actions');
  await client.evaluate(`window.kineClinic.invoke('auth.logout')`);
  const wrongOnce = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'praticien-modifie', password:'mauvais-mot-de-passe' })})`);
  assert.equal(wrongOnce.ok, false, 'un mot de passe erroné ne doit pas ouvrir de session');
  const validAfterWrong = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'praticien-modifie', password:'Praticien-Test-2026!' })})`);
  assert.equal(validAfterWrong.ok, true, 'une connexion réussie reste possible après une tentative erronée et réinitialise le compteur');
  await client.evaluate(`window.kineClinic.invoke('auth.logout')`);
  for (let i = 1; i <= 4; i++) {
    const invalid = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'limite-test-inconnu', password:'mauvais-mot-de-passe' })})`);
    assert.equal(invalid.message, 'Identifiants incorrects.', `le refus reste générique à la tentative ${i}`);
  }
  const fifthInvalid = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'limite-test-inconnu', password:'mauvais-mot-de-passe' })})`);
  assert.equal(fifthInvalid.message, 'Trop de tentatives de connexion. Réessayez dans quelques minutes.');
  const sixthInvalid = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'limite-test-inconnu', password:'mauvais-mot-de-passe' })})`);
  assert.equal(sixthInvalid.message, fifthInvalid.message, 'les essais suivants sont refusés pendant le délai de blocage');
  const adminLogin = await client.evaluate(`window.kineClinic.invoke('auth.login', ${JSON.stringify({ username:'admin-test', password:'Test-Clinic-2026!' })})`);
  assert.equal(adminLogin.ok, true, adminLogin.message);
  await client.evaluate(`(()=>{S.session=${JSON.stringify(adminLogin.data)};S.view='dashboard';return render()})()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('[data-nav="settings"]'))`));
  await client.evaluate(`document.querySelector('[data-nav="settings"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#accountList') && document.querySelector('[data-action="new-account"]'))`));
  await client.evaluate(`document.querySelector('[data-action="new-account"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#modal[open] #modalForm [name="username"]'))`));
  await client.evaluate(`(() => { const f=document.querySelector('#modalForm'); f.elements.username.value='compte-ui'; f.elements.practitioner_name.value='Compte UI'; f.elements.role.value='reception'; f.elements.password.value='Compte-UI-2026!'; f.requestSubmit(); return true })()`);
  await until(() => client.evaluate(`document.querySelector('#accountList')?.textContent.includes('compte-ui')`));
  assert.equal(await client.evaluate(`document.querySelector('#accountList').textContent.includes('Accueil')`), true, 'la création depuis Paramètres affiche le rôle accueil');
  await client.evaluate(`document.querySelector('[data-action="new-account"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#modal[open] #modalForm [name="username"]'))`));
  await client.evaluate(`(() => { const f=document.querySelector('#modalForm'); f.elements.username.value='compte-ui'; f.elements.practitioner_name.value='Autre compte'; f.elements.role.value='reception'; f.elements.password.value='Autre-Compte-2026!'; f.requestSubmit(); return true })()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#modal[open] .modal-error:not([hidden])')?.textContent)`));
  assert.equal(await client.evaluate(`document.querySelector('#modal').open`), true, 'une erreur de sauvegarde reste visible sans fermer le formulaire');
  await client.evaluate(`document.querySelector('#modal [data-action="close"]').click()`);

  const report = await client.evaluate(`window.kineClinic.invoke('reports')`);
  assert.equal(report.ok, true, report.message);
  const backupDir = path.join(profile, 'backups');
  await until(() => fs.existsSync(backupDir) && fs.readdirSync(backupDir).some(name => /^kine-clinic-auto-\d{4}-\d{2}-\d{2}\.db$/.test(name)));
  const backup = fs.readdirSync(backupDir).find(name => name.endsWith('.db'));
  const backupDb = new DatabaseSync(path.join(backupDir, backup));
  assert.equal(backupDb.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  backupDb.close();

  // Facturation : impression (détails), annulation et exclusion des soldes
  const cancellable = await client.evaluate(`window.kineClinic.invoke('invoices.save', ${JSON.stringify({ patient_id: patientId, issued_at: date(0), description: 'Séance à annuler', amount: '3000', discount: '0' })})`);
  assert.equal(cancellable.ok, true, cancellable.message);
  const printable = await client.evaluate(`window.kineClinic.invoke('invoices.get', ${cancellable.data})`);
  assert.equal(printable.ok, true, printable.message);
  assert.equal(printable.data.lines.length, 1);
  assert.equal(printable.data.patient.first_name, 'TestPatient');
  const noReason = await client.evaluate(`window.kineClinic.invoke('invoices.cancel', ${JSON.stringify({ id: cancellable.data, reason: '' })})`);
  assert.equal(noReason.ok, false, 'le motif d’annulation est obligatoire');
  const withPayments = await client.evaluate(`window.kineClinic.invoke('invoices.cancel', ${JSON.stringify({ id: invoice.data, reason: 'Erreur de saisie' })})`);
  assert.equal(withPayments.ok, false, 'une facture déjà réglée en partie ne peut pas être annulée');
  const cancelled = await client.evaluate(`window.kineClinic.invoke('invoices.cancel', ${JSON.stringify({ id: cancellable.data, reason: 'Erreur de saisie' })})`);
  assert.equal(cancelled.ok, true, cancelled.message);
  const payCancelled = await client.evaluate(`window.kineClinic.invoke('payments.add', ${JSON.stringify({ invoice_id: cancellable.data, amount: '1000', payment_date: date(0), method: 'Espèces' })})`);
  assert.equal(payCancelled.ok, false, 'une facture annulée n’accepte plus de paiement');
  const afterCancel = await client.evaluate(`window.kineClinic.invoke('dashboard')`);
  assert.equal(afterCancel.data.balanceDue, 3500, 'une facture annulée n’entre pas dans le solde dû');
  const listAfter = await client.evaluate(`window.kineClinic.invoke('invoices.list')`);
  assert.equal(listAfter.data.find(item => item.id === cancellable.data).balance, 0);

  // Journal : connexions, consultations et annulations sont tracées, et le journal est en lecture seule
  const journal = await client.evaluate(`window.kineClinic.invoke('reports')`);
  const actions = new Set(journal.data.log.map(row => `${row.entity_type}:${row.action}`));
  for (const expected of ['auth:login', 'auth:logout', 'auth:login_failed', 'patient:view', 'invoice:cancel', 'user:create_admin']) assert.ok(actions.has(expected), `le journal doit contenir ${expected}`);
  const logDb = new DatabaseSync(path.join(profile, 'clinique.db'));
  assert.throws(() => logDb.prepare("UPDATE activity_log SET action='x'").run(), /lecture seule/);
  assert.throws(() => logDb.prepare('DELETE FROM activity_log').run(), /lecture seule/);
  logDb.close();

  // Licence : démonstration, limite de patients puis lecture seule
  const demo = await client.evaluate(`window.kineClinic.invoke('license.status')`);
  assert.equal(demo.data.mode, 'demo');
  assert.equal(demo.data.maxPatients, 20);
  assert.ok(demo.data.machineCode, 'le code machine est affiché');
  let created = (await client.evaluate(`window.kineClinic.invoke('patients.list')`)).data.length;
  while (created < 20) {
    const added = await client.evaluate(`window.kineClinic.invoke('patients.save', ${JSON.stringify({ first_name: `Demo${created}`, last_name: 'Limite' })})`);
    assert.equal(added.ok, true, added.message);
    created++;
  }
  const overLimit = await client.evaluate(`window.kineClinic.invoke('patients.save', ${JSON.stringify({ first_name: 'Vingt-et-un', last_name: 'Limite' })})`);
  assert.equal(overLimit.ok, false);
  assert.match(overLimit.message, /limitée à 20 patients/);
  const editExisting = await client.evaluate(`window.kineClinic.invoke('patients.save', ${JSON.stringify({ id: patientId, first_name: 'TestPatient', last_name: 'Fictif', phone: '0000000009' })})`);
  assert.equal(editExisting.ok, true, 'la modification d’un dossier existant reste possible à la limite de la démonstration');

  const expiredStart = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  fs.writeFileSync(path.join(profile, 'licence-state.json'), JSON.stringify({ demoStartedAt: expiredStart, lastRunAt: new Date().toISOString() }));
  const stateDb = new DatabaseSync(path.join(profile, 'clinique.db'));
  stateDb.prepare("INSERT INTO settings(key,value) VALUES('demo_started_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(expiredStart);
  stateDb.close();
  const readOnly = await client.evaluate(`window.kineClinic.invoke('license.status')`);
  assert.equal(readOnly.data.mode, 'demo_expired');
  assert.equal(readOnly.data.canWrite, false);
  for (const [command, payload] of [['patients.save', { id: patientId, first_name: 'TestPatient', last_name: 'Fictif' }], ['invoices.save', { patient_id: patientId, amount: '1000' }], ['payments.add', { invoice_id: invoice.data, amount: '100' }], ['appointments.save', appointmentPayload], ['records.save', { patient_id: patientId }], ['clinic.save', { name: 'X' }]]) {
    const blocked = await client.evaluate(`window.kineClinic.invoke(${JSON.stringify(command)}, ${JSON.stringify(payload)})`);
    assert.equal(blocked.ok, false, `${command} doit être bloqué en lecture seule`);
    assert.match(blocked.message, /démonstration terminée/);
  }
  for (const command of ['patients.list', 'patients.get', 'invoices.list', 'invoices.get', 'dashboard', 'reports', 'sessions.list']) {
    const allowed = await client.evaluate(`window.kineClinic.invoke(${JSON.stringify(command)}, ${command.endsWith('.get') ? (command === 'patients.get' ? patientId : invoice.data) : 'undefined'})`);
    assert.equal(allowed.ok, true, `${command} doit rester disponible en lecture seule : ${allowed.message}`);
  }
  await client.evaluate(`(()=>{S.session=${JSON.stringify(adminLogin.data)};S.view='dashboard';return render()})()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('.license-banner.danger'))`));
  assert.match(await client.evaluate(`document.querySelector('.license-banner').textContent`), /Démonstration terminée/);
  await client.evaluate(`document.querySelector('[data-nav="settings"]').click()`);
  await until(() => client.evaluate(`Boolean(document.querySelector('#licenseCard #machineCode'))`));
  assert.equal(await client.evaluate(`document.querySelector('[data-action="import-license"]') !== null`), true);
  await client.evaluate(`window.print = () => { window.__printed = document.querySelector('#printArea').textContent; }; printInvoice(${invoice.data})`);
  const printed = await until(() => client.evaluate(`window.__printed`));
  assert.match(printed, /FACTURE/);
  assert.match(printed, /VERSION DE DÉMONSTRATION/, 'la facture imprimée en démonstration porte le filigrane');
  assert.match(printed, /Solde dû/);
  await client.evaluate(`document.querySelector('[data-language="ar"]').click()`);
  await until(() => client.evaluate(`document.querySelector('.license-banner')?.textContent.includes('انتهت النسخة التجريبية')`));
  assert.equal(await client.evaluate(`window.kineClinic.invoke('backup.export', { password: 'trop-court' }).then(r => r.message)`), 'Choisissez un mot de passe de sauvegarde d’au moins 12 caractères.', 'l’export reste accessible en lecture seule et exige un mot de passe robuste');
});
