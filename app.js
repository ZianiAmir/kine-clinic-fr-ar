'use strict';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const translations = window.KINE_TRANSLATIONS || {};
const englishTranslations = window.KINE_TRANSLATIONS_EN || {};
const locale = () => S.language === 'ar' ? 'ar-DZ' : S.language === 'en' ? 'en-GB' : 'fr-DZ';
function applyLanguageToUI(root = document) {
  const arabic = S.language === 'ar';
  const dictionary = arabic ? translations : S.language === 'en' ? englishTranslations : null;
  document.documentElement.lang = arabic ? 'ar' : S.language === 'en' ? 'en' : 'fr';
  document.documentElement.dir = arabic ? 'rtl' : 'ltr';
  document.title = arabic ? 'KINE-CLINIC — إدارة العيادة' : S.language === 'en' ? 'KINE-CLINIC — Practice management' : 'KINE-CLINIC — Gestion du cabinet';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue;
    const trimmed = text.trim();
    if (!trimmed) continue;
    const translated = dictionary?.[trimmed];
    if (translated) { node.nodeValue = text.replace(trimmed, translated); continue; }
    if (dictionary) {
      let localized = text;
      for (const [source, target] of Object.entries(dictionary)) {
        if (source.endsWith(' ') || source.startsWith(' ')) localized = localized.replaceAll(source, target);
      }
      if (arabic) localized = localized.replace(/(\d+\s+)dossier\(s\)/g, '$1ملف').replace(/(\d+\s+)rendez-vous/g, '$1موعد');
      else localized = localized.replace(/(\d+\s+)dossier\(s\)/g, '$1record(s)').replace(/(\d+\s+)rendez-vous/g, '$1appointment(s)');
      if (localized !== text) node.nodeValue = localized;
    }
  }
  if (root.querySelectorAll) {
    for (const element of root.querySelectorAll('[placeholder], [aria-label], [title]')) {
      for (const attr of ['placeholder', 'aria-label', 'title']) {
        const value = element.getAttribute(attr);
        if (!value) continue;
        const translated = dictionary?.[value];
        if (translated) element.setAttribute(attr, translated);
      }
    }
  }
}
function setLanguage(language) {
  S.language = ['fr', 'en', 'ar'].includes(language) ? language : 'fr';
  try { localStorage.setItem('kine-clinic-language', S.language); } catch { /* preference storage is optional */ }
  render();
}
const AR_LABELS = { 'Patient': 'المريض', 'Cure': 'دورة العلاج', 'Rendez-vous': 'الموعد', 'Séance': 'الجلسة', 'Facture': 'الفاتورة', 'Praticien': 'الممارس', 'Compte': 'الحساب', 'Identifiant': 'المعرّف', 'Date': 'التاريخ', 'Date de naissance': 'تاريخ الميلاد', 'Date de début': 'تاريخ البداية', 'Date de séance': 'تاريخ الجلسة', 'Date de facture': 'تاريخ الفاتورة', 'Date du paiement': 'تاريخ الدفع', 'Montant': 'المبلغ', 'Montant de la facture': 'مبلغ الفاتورة', 'Remise': 'الخصم', 'Montant du paiement': 'مبلغ الدفع' };
const DYNAMIC_MESSAGES = [
  [/^(.+) invalide\.$/, (label) => AR_LABELS[label] ? `${AR_LABELS[label]} غير صالح.` : null],
  [/^Ce créneau chevauche le rendez-vous de (.+) pour ce praticien\.$/, name => `يتداخل هذا الموعد مع موعد ${name} لدى هذا الممارس.`],
  [/^Le paiement dépasse le solde dû de (\d+) DA\.$/, amount => `يتجاوز الدفع الرصيد المستحق وقدره ${amount} دج.`],
  [/^Choisissez un mot de passe de sauvegarde d’au moins (\d+) caractères\.$/, count => `اختر كلمة مرور للنسخة الاحتياطية من ${count} حرفًا على الأقل.`],
  [/^Version de démonstration limitée à (\d+) patients\. Importez une licence pour en ajouter\.$/, count => `النسخة التجريبية محدودة بـ ${count} مريضًا. استورد ترخيصًا لإضافة المزيد.`]
];
const EN_LABELS = { 'Patient': 'Patient', 'Cure': 'Treatment course', 'Rendez-vous': 'Appointment', 'Séance': 'Session', 'Facture': 'Invoice', 'Praticien': 'Practitioner', 'Compte': 'Account', 'Identifiant': 'Identifier', 'Date': 'Date', 'Date de naissance': 'Date of birth', 'Date de début': 'Start date', 'Date de séance': 'Session date', 'Date de facture': 'Invoice date', 'Date du paiement': 'Payment date', 'Montant': 'Amount', 'Montant de la facture': 'Invoice amount', 'Remise': 'Discount', 'Montant du paiement': 'Payment amount' };
const DYNAMIC_MESSAGES_EN = [
  [/^(.+) invalide\.$/, label => EN_LABELS[label] ? `Invalid ${EN_LABELS[label].toLocaleLowerCase('en-GB')}.` : null],
  [/^Ce créneau chevauche le rendez-vous de (.+) pour ce praticien\.$/, name => `This time slot overlaps with ${name}'s appointment with this practitioner.`],
  [/^Le paiement dépasse le solde dû de (\d+) DA\.$/, amount => `The payment exceeds the outstanding balance of ${amount} DZD.`],
  [/^Choisissez un mot de passe de sauvegarde d’au moins (\d+) caractères\.$/, count => `Choose a backup password that is at least ${count} characters long.`],
  [/^Version de démonstration limitée à (\d+) patients\. Importez une licence pour en ajouter\.$/, count => `The demo version is limited to ${count} patients. Import a license to add more.`]
];
function localizeMessage(message) {
  const text = String(message || '');
  const dictionary = S.language === 'ar' ? translations : S.language === 'en' ? englishTranslations : null;
  if (!dictionary) return text;
  if (dictionary[text]) return dictionary[text];
  for (const [pattern, build] of S.language === 'ar' ? DYNAMIC_MESSAGES : DYNAMIC_MESSAGES_EN) {
    const match = pattern.exec(text);
    const result = match && build(...match.slice(1));
    if (result) return result;
  }
  return text;
}
const call = async (command, payload) => {
  const result = await window.kineClinic.invoke(command, payload);
  if (!result.ok) throw new Error(result.message);
  return result.data;
};
const money = value => `${Number(value || 0).toLocaleString(locale())} ${S.language === 'ar' ? 'دج' : S.language === 'en' ? 'DZD' : 'DA'}`;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dateLabel = value => value ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString(locale()) : '—';
const statusLabel = value => ({ planned: 'Prévu', confirmed: 'Confirmé', completed: 'Réalisé', cancelled: 'Annulé', absent: 'Absent', active: 'En cours', closed: 'Terminée', issued: 'À payer', partial: 'Partielle', paid: 'Payée' }[value] || value || '—');
let S = { view: 'dashboard', session: null, first: false, patients: [], items: [], date: today(), mode: 'day', patientId: null, language: (() => { try { const saved = localStorage.getItem('kine-clinic-language'); return ['fr', 'en', 'ar'].includes(saved) ? saved : 'fr'; } catch { return 'fr'; } })() };
let dashboardTimer = null;
let dashboardSearchTimer = null;
const NAV = [['dashboard', 'Tableau de bord'], ['patients', 'Patients'], ['agenda', 'Agenda'], ['sessions', 'Séances'], ['invoices', 'Facturation'], ['reports', 'Rapports'], ['settings', 'Paramètres']];
function navigationForRole() {
  const role = S.session?.role;
  return NAV.filter(([key]) => role === 'admin' || (role === 'practitioner' && ['dashboard', 'patients', 'agenda', 'sessions'].includes(key)) || (role === 'reception' && ['dashboard', 'patients', 'agenda'].includes(key)));
}

function input(name, label, value = '', type = 'text', attrs = '') {
  return `<div class="field"><label for="${esc(name)}">${label}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${attrs}></div>`;
}
function area(name, label, value = '', hint = '') {
  return `<div class="field full"><label for="${esc(name)}">${label}</label><textarea id="${esc(name)}" name="${esc(name)}" rows="3" placeholder="${esc(hint)}">${esc(value)}</textarea></div>`;
}
function select(name, label, options, selected = '', required = false) {
  return `<div class="field"><label for="${esc(name)}">${label}</label><select id="${esc(name)}" name="${esc(name)}" ${required ? 'required' : ''}>${options.map(option => `<option value="${esc(option.value)}" ${String(option.value) === String(selected ?? '') ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select></div>`;
}
function page(title, subtitle, body, actions = '') {
  return `<header class="top"><div><div class="eyebrow">KINE-CLINIC · CABINET</div><h1>${title}</h1><div class="muted">${subtitle}</div></div>${actions}</header>${body}`;
}
function table(headers, rows, emptyMessage) {
  if (!rows.length) return `<div class="card empty">${emptyMessage}</div>`;
  return `<div class="card table-card"><div class="table-scroll"><table><thead><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
}
function shell() {
  return `<div class="shell"><aside class="side"><div class="brand"><div class="mark">K</div><div><b>KINE-CLINIC</b><small>Gestion de cabinet</small></div></div><div class="language-picker" role="group" aria-label="Langue"><button type="button" class="${S.language === 'fr' ? 'selected' : ''}" data-language="fr" aria-pressed="${S.language === 'fr'}">Français</button><button type="button" class="${S.language === 'en' ? 'selected' : ''}" data-language="en" aria-pressed="${S.language === 'en'}">English</button><button type="button" class="${S.language === 'ar' ? 'selected' : ''}" data-language="ar" aria-pressed="${S.language === 'ar'}">العربية</button></div><nav class="nav">${navigationForRole().map(([key, label]) => `<button class="${S.view === key || (S.view === 'patient' && key === 'patients') ? 'active' : ''}" data-nav="${key}"><span>${label}</span></button>`).join('')}</nav><div class="foot"><small>${esc(S.session.username)} · ${esc(({admin:'Administrateur',practitioner:'Praticien',reception:'Accueil'})[S.session.role] || S.session.role)}</small><br><button class="secondary" data-action="logout">Déconnexion</button></div></aside><main class="content" id="content"></main></div>`;
}
function modal(title, body, save, saveLabel = 'Enregistrer') {
  const dialog = $('#modal');
  const form = $('#modalForm');
  form.innerHTML = `<div class="modalhead"><div><div class="eyebrow">KINE-CLINIC</div><h2>${title}</h2></div><button type="button" class="icon-button" aria-label="Fermer" data-action="close">×</button></div><div class="modalbody">${body}</div><div class="modal-error error" role="alert" hidden></div><div class="modalactions"><button type="button" class="secondary" data-action="close">Annuler</button><button type="submit">${saveLabel}</button></div>`;
  applyLanguageToUI(form);
  dialog.showModal();
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const errorBox = form.querySelector('.modal-error');
    errorBox.hidden = true;
    errorBox.textContent = '';
    submit.disabled = true;
    try { await save(Object.fromEntries(new FormData(form))); dialog.close(); await render(); }
    catch (error) { const message = error.message || 'Une erreur est survenue.'; errorBox.textContent = localizeMessage(message); errorBox.hidden = false; errorBox.focus?.(); submit.disabled = false; }
  };
  return form;
}
function notify(message) {
  const box = $('#notice');
  if (!box) { window.alert(localizeMessage(message)); return; }
  box.textContent = localizeMessage(message);
  box.hidden = false;
  window.setTimeout(() => { box.hidden = true; }, 5000);
}
async function loadLicense() { try { S.license = await call('license.status'); } catch { S.license = null; } }
function licenseBanner() {
  const l = S.license;
  if (!l) return '';
  if (l.clockError) return `<div class="license-banner danger" role="alert"><b>Saisie suspendue</b> <span>${esc(l.error)}</span></div>`;
  if (l.mode === 'demo_expired') return '<div class="license-banner danger" role="alert"><b>Démonstration terminée</b> <span>Lecture seule : consultation, impression et sauvegardes restent disponibles. Importez une licence dans Paramètres.</span></div>';
  if (l.mode === 'expired') return '<div class="license-banner danger" role="alert"><b>Licence expirée</b> <span>Lecture seule : consultation, impression et sauvegardes restent disponibles. Importez une nouvelle licence dans Paramètres.</span></div>';
  if (l.mode === 'demo') return `<div class="license-banner" role="status"><b>Version de démonstration</b> <span>${esc(l.daysLeft)}</span> <span>jour(s) restant(s)</span> · <span>${esc(l.maxPatients)}</span> <span>patients maximum</span></div>`;
  if (l.mode === 'licensed' && l.daysLeft !== null && l.daysLeft <= 30) return `<div class="license-banner" role="status"><b>Licence bientôt expirée</b> <span>${esc(l.daysLeft)}</span> <span>jour(s) restant(s)</span></div>`;
  return '';
}
function licenseCard() {
  const l = S.license || {};
  const state = { licensed: 'Licence active', demo: 'Version de démonstration', demo_expired: 'Démonstration terminée', expired: 'Licence expirée' }[l.mode] || '—';
  const rows = [];
  if (l.customer) rows.push(`<p><span class="muted">Titulaire</span> <b>${esc(l.customer)}</b></p>`);
  if (l.mode === 'licensed') rows.push(l.expiresAt ? `<p><span class="muted">Expire le</span> <b>${dateLabel(l.expiresAt)}</b></p>` : '<p><span class="muted">Validité</span> <b>Illimitée</b></p>');
  if (l.mode === 'demo') rows.push(`<p><span class="muted">Fin de la démonstration</span> <b>${dateLabel(l.demoEndsAt)}</b></p>`);
  if (l.error) rows.push(`<p class="error">${esc(l.error)}</p>`);
  return `<section class="card" id="licenseCard"><h2>Licence</h2><p><span class="pill ${l.mode === 'licensed' ? 'good' : ''}">${state}</span></p>${rows.join('')}<p><span class="muted">Code machine</span><br><code class="machine-code" id="machineCode">${esc(l.machineCode || '—')}</code></p><p class="small-note">Communiquez ce code à l’éditeur pour recevoir une licence liée à cet ordinateur.</p><div class="actions"><button class="secondary" data-action="import-license">Importer une licence</button></div></section>`;
}
const ACTION_LABELS = { create: 'Création', update: 'Modification', save: 'Enregistrement', view: 'Consultation', login: 'Connexion', login_failed: 'Échec de connexion', logout: 'Déconnexion', export: 'Export', restore: 'Restauration', cancel: 'Annulation', import: 'Import', create_admin: 'Création du compte administrateur' };
const ENTITY_LABELS = { patient: 'Patient', record: 'Dossier clinique', course: 'Cure', appointment: 'Rendez-vous', session: 'Séance', invoice: 'Facture', payment: 'Paiement', user: 'Compte', auth: 'Connexion', backup: 'Sauvegarde', clinic: 'Cabinet', practitioner: 'Praticien', license: 'Licence' };
async function render() {
  if (dashboardTimer) { clearInterval(dashboardTimer); dashboardTimer = null; }
  if (dashboardSearchTimer) { clearTimeout(dashboardSearchTimer); dashboardSearchTimer = null; }
  if (!S.session) { const flash = S.flash; S.flash = null; login(); if (flash) notify(flash); return; }
  await loadLicense();
  const allowedViews = navigationForRole().map(item => item[0]).concat(['patient']);
  if (!allowedViews.includes(S.view)) S.view = 'dashboard';
  $('#app').innerHTML = shell();
  try {
    if (S.view === 'dashboard') await dashboardView();
    else if (S.view === 'patients') await patientsView();
    else if (S.view === 'patient') await patientView();
    else if (S.view === 'agenda') await agendaView();
    else if (S.view === 'sessions') await sessionsView();
    else if (S.view === 'invoices') await invoicesView();
    else if (S.view === 'reports') await reportsView();
    else if (S.view === 'settings') await settingsView();
  } catch (error) { $('#content').innerHTML = `<div class="card error">${esc(error.message)}</div>`; }
  $('#content')?.insertAdjacentHTML('afterbegin', licenseBanner());
  applyLanguageToUI();
  if (S.flash) { const message = S.flash; S.flash = null; notify(message); }
}
function login() {
  $('#app').innerHTML = `<main class="login"><section class="login-card"><div class="brand"><div class="mark">K</div><div><b>KINE-CLINIC</b><small>Gestion locale du cabinet</small></div></div><div class="language-picker login-language" role="group" aria-label="Langue"><button type="button" class="${S.language === 'fr' ? 'selected' : ''}" data-language="fr" aria-pressed="${S.language === 'fr'}">Français</button><button type="button" class="${S.language === 'en' ? 'selected' : ''}" data-language="en" aria-pressed="${S.language === 'en'}">English</button><button type="button" class="${S.language === 'ar' ? 'selected' : ''}" data-language="ar" aria-pressed="${S.language === 'ar'}">العربية</button></div><div class="eyebrow login-eyebrow">ACCÈS SÉCURISÉ</div><h1>${S.first ? 'Créer le compte administrateur' : 'Bienvenue'}</h1><p class="muted">Vos données de cabinet sont conservées sur cet ordinateur.</p><form id="loginForm"><div class="field"><label>Nom d’utilisateur</label><input name="username" autocomplete="username" required autofocus></div><div class="field"><label>Mot de passe</label><input name="password" type="password" autocomplete="current-password" minlength="${S.first ? 10 : 1}" required></div><div class="error" id="loginError"></div><button class="wide">${S.first ? 'Créer le compte et commencer' : 'Ouvrir la session'}</button></form><p class="security-note">Ne partagez pas votre mot de passe. Verrouillez votre session lorsque vous quittez le poste.</p></section></main>`;
  applyLanguageToUI();
  $('#loginForm').onsubmit = async event => {
    event.preventDefault();
    try {
      S.session = await call(S.first ? 'auth.create' : 'auth.login', Object.fromEntries(new FormData(event.target)));
      await render();
    } catch (error) { $('#loginError').textContent = localizeMessage(error.message); }
  };
}
async function dashboardView() {
  const data = await call('dashboard');
  S.items = data.appointments || [];
  const backupText = data.backup ? `Dernière sauvegarde automatique : ${new Date(data.backup).toLocaleString(locale())}` : 'La première sauvegarde automatique sera créée aujourd’hui.';
  const appointments = S.items.length ? S.items.map(item => `<article class="dashboard-appointment ${['cancelled','absent'].includes(item.status) ? 'appointment-muted' : ''}"><div class="appointment-time">${esc(item.start_at.slice(11, 16))}<span>${esc(item.end_at.slice(11, 16))}</span></div><div class="appointment-info"><button class="text-button patient-link" data-action="patient-file" data-id="${item.patient_id}">${esc(item.patient)}</button><span>${esc(item.type || 'Séance')} · ${esc(item.practitioner || 'Praticien à attribuer')}</span></div><span class="pill ${item.status === 'confirmed' ? 'good' : ''}">${esc(statusLabel(item.status))}</span><button class="secondary small-button appointment-edit" data-action="edit-appointment" data-id="${item.id}" aria-label="Modifier le rendez-vous de ${esc(item.patient)}">Modifier</button></article>`).join('') : '<div class="empty schedule-empty">Aucun rendez-vous prévu aujourd’hui.</div>';
  $('#content').innerHTML = page('Tableau de bord', 'Les informations importantes du cabinet, en un coup d’œil.', `<section class="clock-panel card"><div><span class="eyebrow">AUJOURD’HUI</span><div class="clock-date" id="dashboardDate"></div></div><div class="clock-time" id="dashboardTime" aria-live="off"></div></section><div class="grid stats"><article class="card stat-card"><span class="stat-label">Patients actifs</span><strong class="stat-value">${data.patients}</strong><span class="stat-caption">Dossiers enregistrés</span></article><article class="card stat-card"><span class="stat-label">Rendez-vous aujourd’hui</span><strong class="stat-value">${data.today}</strong><span class="stat-caption">${S.items.length} au planning · hors annulations et absences</span></article>${S.session.role === 'admin' ? `<article class="card stat-card due-card"><span class="stat-label">Total restant à percevoir</span><strong class="stat-value compact">${money(data.balanceDue)}</strong><span class="stat-caption">${data.invoices} facture(s) en attente</span></article><article class="card stat-card"><span class="stat-label">Encaissé ce mois</span><strong class="stat-value compact">${money(data.paid)}</strong><span class="stat-caption">Paiements enregistrés</span></article>` : ''}</div><div class="grid dashboard-main"><section class="card schedule-card"><div class="section-heading"><div><h2>Planning du jour</h2><p class="muted">Ouvrez un dossier patient ou modifiez un rendez-vous.</p></div><button class="secondary small-button" data-nav="agenda">Voir l’agenda</button></div><div class="dashboard-schedule">${appointments}</div></section><div class="dashboard-side"><section class="card"><div class="section-heading"><div><h2>Actions rapides</h2><p class="muted">Les opérations les plus courantes.</p></div></div><div class="quick-actions"><button data-action="new-patient">＋ Nouveau patient</button><button class="secondary" data-action="new-appointment">＋ Rendez-vous</button>${S.session.role !== 'reception' ? '<button class="secondary" data-action="new-session">＋ Séance</button>' : ''}${S.session.role === 'admin' ? '<button class="secondary" data-action="new-invoice">＋ Facture</button>' : ''}</div></section>${S.session.role === 'admin' ? `<section class="card backup-card"><div class="section-heading"><div><h2>Protection des données</h2><span class="status-dot" aria-hidden="true"></span></div></div><p class="backup-status">${esc(backupText)}</p><p class="small-note">Une copie externe sécurisée protège aussi contre la panne ou la perte de cet ordinateur.</p><button class="secondary" data-action="backup">Exporter une sauvegarde</button></section>` : ''}</div></div><div id="notice" class="notice" hidden></div>`, `<div class="dashboard-search"><label class="visually-hidden" for="dashboardSearch">Rechercher un patient</label><input id="dashboardSearch" type="search" placeholder="Rechercher un patient…" autocomplete="off" aria-controls="dashboardSearchResults"><div id="dashboardSearchResults" class="search-results" role="listbox" hidden></div></div>`);
  const updateClock = () => {
    const now = new Date();
    const dateNode = $('#dashboardDate');
    const timeNode = $('#dashboardTime');
    if (dateNode) dateNode.textContent = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (timeNode) timeNode.textContent = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  };
  updateClock();
  dashboardTimer = window.setInterval(updateClock, 1000);
  const search = $('#dashboardSearch');
  const results = $('#dashboardSearchResults');
  search.oninput = () => {
    if (dashboardSearchTimer) clearTimeout(dashboardSearchTimer);
    const query = search.value.trim();
    if (query.length < 2) { results.hidden = true; results.innerHTML = ''; return; }
    dashboardSearchTimer = window.setTimeout(async () => {
      try {
        const matches = await call('patients.search', query);
        results.innerHTML = matches.length ? matches.map(patient => `<button type="button" role="option" class="search-result" data-action="patient-file" data-id="${patient.id}"><span><b>${esc(patient.first_name)} ${esc(patient.last_name)}</b><small>${esc(patient.number)}${patient.phone ? ` · ${esc(patient.phone)}` : ''}</small></span><span aria-hidden="true">›</span></button>`).join('') : '<div class="search-no-result">Aucun patient trouvé.</div>';
        results.hidden = false;
        applyLanguageToUI(results);
      } catch (error) { notify(error.message); }
    }, 180);
  };
  search.onkeydown = event => {
    if (event.key === 'Escape') { results.hidden = true; search.blur(); }
    if (event.key === 'Enter') { const first = results.querySelector('[data-action="patient-file"]'); if (first) { event.preventDefault(); first.click(); } }
  };
}
async function loadPatients() { S.patients = await call('patients.list'); }
async function patientsView() {
  await loadPatients();
  const showSessions = S.session.role !== 'reception';
  const rows = S.patients.map(patient => `<tr><td><div class="patient-name">${esc(patient.first_name)} ${esc(patient.last_name)}</div><span class="subline">${esc(patient.number)}</span></td><td>${esc(patient.phone || '—')}</td><td><span class="pill ${patient.status === 'active' ? 'good' : ''}">${patient.status === 'active' ? 'Actif' : 'Archivé'}</span></td>${showSessions ? `<td>${patient.sessions_count || 0}</td>` : ''}<td class="row-actions"><button class="secondary small-button" data-action="patient-file" data-id="${patient.id}">Ouvrir le dossier</button><button class="text-button" data-action="edit-patient" data-id="${patient.id}">Modifier</button></td></tr>`);
  const headers = ['Patient', 'Téléphone', 'Statut', ...(showSessions ? ['Séances'] : []), ''];
  $('#content').innerHTML = page('Patients', 'Rechercher un dossier ou enregistrer une nouvelle personne.', `<div class="toolbar"><input class="search" id="patientSearch" placeholder="Nom, téléphone ou numéro de dossier" aria-label="Rechercher un patient"><span id="patientCount" class="muted">${S.patients.length} dossier(s)</span></div><div id="patientTable">${table(headers, rows, 'Aucun patient enregistré.')}</div><div id="notice" class="notice" hidden></div>`, '<button data-action="new-patient">＋ Nouveau patient</button>');
  $('#patientSearch').oninput = event => {
    const query = event.target.value.trim().toLocaleLowerCase();
    const filtered = S.patients.filter(patient => `${patient.first_name} ${patient.last_name} ${patient.phone} ${patient.number}`.toLocaleLowerCase().includes(query));
    $('#patientCount').textContent = `${filtered.length} dossier(s)`;
    $('#patientTable').innerHTML = table(headers, filtered.map(patient => `<tr><td><div class="patient-name">${esc(patient.first_name)} ${esc(patient.last_name)}</div><span class="subline">${esc(patient.number)}</span></td><td>${esc(patient.phone || '—')}</td><td><span class="pill ${patient.status === 'active' ? 'good' : ''}">${patient.status === 'active' ? 'Actif' : 'Archivé'}</span></td>${showSessions ? `<td>${patient.sessions_count || 0}</td>` : ''}<td class="row-actions"><button class="secondary small-button" data-action="patient-file" data-id="${patient.id}">Ouvrir le dossier</button><button class="text-button" data-action="edit-patient" data-id="${patient.id}">Modifier</button></td></tr>`), 'Aucun résultat.');
  };
}
async function patientView() {
  const data = await call('patients.get', S.patientId);
  const p = data.patient;
  if (!p) throw new Error('Patient introuvable.');
  const isReception = S.session.role === 'reception';
  const isAdmin = S.session.role === 'admin';
  const courseRows = data.courses.map(course => {
    const remaining = Math.max(0, course.planned_sessions - course.completed_sessions);
    return `<tr><td><b>${esc(course.title)}</b><br><span class="subline">Début : ${dateLabel(course.started_at)}</span></td><td>${course.completed_sessions} / ${course.planned_sessions}</td><td>${remaining} restante(s)</td><td><span class="pill ${course.status === 'active' ? 'good' : ''}">${statusLabel(course.status)}</span></td></tr>`;
  });
  const historyRows = data.sessions.map(item => `<tr><td>${dateLabel(item.session_date)}</td><td>${esc(item.course || item.session_type || 'Séance')}</td><td>${esc(item.treatment || item.evolution || '—').slice(0, 120)}</td></tr>`);
  const invoiceRows = data.invoices.map(invoice => `<tr><td>${esc(invoice.number)}</td><td>${dateLabel(invoice.issued_at)}</td><td>${money(invoice.total)}</td><td>${money(invoice.paid)}</td><td>${invoice.status === 'cancelled' ? `<span class="pill">Annulée</span>` : money(Math.max(0, invoice.total - invoice.paid))}</td></tr>`);
  const clinicalSection = !isReception ? `<section class="card"><h2>Repères cliniques</h2><form id="recordForm" class="formgrid">${area('reason', 'Motif', data.record.reason)}${area('history', 'Antécédents pertinents', data.record.history)}${area('allergies', 'Allergies', data.record.allergies)}${area('contraindications', 'Contre-indications', data.record.contraindications)}${area('initial_assessment', 'Bilan initial', data.record.initial_assessment)}${area('objectives', 'Objectifs convenus', data.record.objectives)}${area('treatment_plan', 'Plan de prise en charge', data.record.treatment_plan)}${area('exercises', 'Exercices / conseils', data.record.exercises)}${area('private_notes', 'Notes cliniques', data.record.private_notes)}<div class="full form-footer"><span class="small-note">Modifications réservées aux personnes autorisées au cabinet.</span><button>Enregistrer le dossier</button></div></form></section>` : '';
  const careSections = !isReception ? `<section class="card section-card"><div class="section-heading"><div><h2>Cures et programmes</h2><p class="muted">Suivez le nombre de séances réalisées et restantes.</p></div><button data-action="new-course" data-id="${p.id}">＋ Nouvelle cure</button></div>${table(['Programme', 'Progression', 'À planifier', 'État'], courseRows, 'Aucune cure enregistrée.')}</section><section class="card section-card"><div class="section-heading"><div><h2>Historique des séances</h2><p class="muted">Les dernières séances liées au dossier.</p></div><button class="secondary" data-action="new-session-for-patient" data-id="${p.id}">＋ Ajouter une séance</button></div>${table(['Date', 'Cure / type', 'Suivi'], historyRows, 'Aucune séance enregistrée.')}</section>` : '';
  const billingSection = isAdmin ? `<section class="card section-card"><div class="section-heading"><div><h2>Factures</h2><p class="muted">Montants dus et règlements enregistrés.</p></div></div>${table(['N° facture', 'Date', 'Total', 'Payé', 'Solde'], invoiceRows, 'Aucune facture enregistrée.')}</section>` : '';
  $('#content').innerHTML = page(`${esc(p.first_name)} ${esc(p.last_name)}`, `Dossier ${esc(p.number)} · Créé le ${dateLabel(p.created_at)}`, `<div class="toolbar"><button class="secondary" data-action="back-patients">← Liste des patients</button><button class="secondary" data-action="edit-patient" data-id="${p.id}">Modifier les coordonnées</button></div><div class="grid two dossier-top"><section class="card"><h2>Coordonnées</h2><dl class="details"><dt>Téléphone</dt><dd>${esc(p.phone || '—')}</dd><dt>Date de naissance</dt><dd>${dateLabel(p.birth_date)}</dd><dt>Adresse</dt><dd>${esc(p.address || '—')}</dd><dt>Prescripteur</dt><dd>${esc(p.prescriber || '—')}</dd><dt>Contact d’urgence</dt><dd>${esc(p.emergency_name || '—')} ${esc(p.emergency_phone || '')}</dd></dl><button class="text-button" data-action="edit-patient" data-id="${p.id}">Modifier</button></section>${clinicalSection}</div>${careSections}${billingSection}<div id="notice" class="notice" hidden></div>`);
  const recordForm = $('#recordForm');
  if (recordForm) recordForm.onsubmit = async event => {
    event.preventDefault();
    try { await call('records.save', { patient_id: p.id, ...Object.fromEntries(new FormData(event.target)) }); notify('Dossier clinique enregistré.'); }
    catch (error) { notify(error.message); }
  };
}
async function appointmentViewDate() { return S.mode === 'week' ? S.date : S.date; }
async function agendaView() {
  S.items = await call('appointments.list', { date: await appointmentViewDate(), mode: S.mode });
  const rows = S.items.map(item => `<tr><td><b>${esc(item.start_at.slice(0, 10) === S.date && S.mode === 'day' ? '' : dateLabel(item.start_at))}</b> ${esc(item.start_at.slice(11, 16))}–${esc(item.end_at.slice(11, 16))}</td><td><button class="text-button patient-link" data-action="patient-file" data-id="${item.patient_id}">${esc(item.patient)}</button></td><td>${esc(item.practitioner || 'À attribuer')}</td><td>${esc(item.type || 'Séance')}</td><td><span class="pill ${item.status === 'confirmed' ? 'good' : ''}">${statusLabel(item.status)}</span></td><td class="row-actions"><button class="secondary small-button" data-action="edit-appointment" data-id="${item.id}">Modifier</button></td></tr>`);
  $('#content').innerHTML = page('Agenda', 'Planifier et suivre les rendez-vous du cabinet.', `<div class="toolbar agenda-toolbar"><div class="toolbar-group"><label class="inline-label" for="agendaDate">Afficher</label><select id="agendaMode"><option value="day" ${S.mode === 'day' ? 'selected' : ''}>Une journée</option><option value="week" ${S.mode === 'week' ? 'selected' : ''}>La semaine</option></select><input type="date" id="agendaDate" value="${esc(S.date)}"></div><span class="muted">${S.items.length} rendez-vous</span></div>${table(['Horaire', 'Patient', 'Praticien', 'Prestation', 'Statut', ''], rows, 'Aucun rendez-vous sur cette période.') }<div id="notice" class="notice" hidden></div>`, '<button data-action="new-appointment">＋ Nouveau rendez-vous</button>');
  $('#agendaDate').onchange = event => { S.date = event.target.value || today(); render(); };
  $('#agendaMode').onchange = event => { S.mode = event.target.value; render(); };
}
async function sessionsView() {
  S.items = await call('sessions.list');
  const rows = S.items.map(item => `<tr><td>${dateLabel(item.session_date)}</td><td><button class="text-button" data-action="patient-file" data-id="${item.patient_id}">${esc(item.patient)}</button></td><td>${esc(item.course || item.session_type || 'Séance')}</td><td>${esc((item.assessment || item.evolution || '—').slice(0, 100))}</td></tr>`);
  $('#content').innerHTML = page('Séances', 'Historique des prises en charge réalisées.', `<div class="toolbar"><span class="muted">${S.items.length} séance(s) affichée(s)</span></div>${table(['Date', 'Patient', 'Cure / type', 'Suivi'], rows, 'Aucune séance enregistrée.') }<div id="notice" class="notice" hidden></div>`, '<button data-action="new-session">＋ Nouvelle séance</button>');
}
async function invoicesView() {
  S.items = await call('invoices.list');
  const rows = S.items.map(invoice => `<tr><td><b>${esc(invoice.number)}</b></td><td><button class="text-button" data-action="patient-file" data-id="${invoice.patient_id}">${esc(invoice.patient)}</button></td><td>${dateLabel(invoice.issued_at)}</td><td>${money(invoice.total)}</td><td>${money(invoice.paid)}</td><td><b>${money(invoice.balance)}</b></td><td><span class="pill ${invoice.status === 'paid' ? 'good' : ''}">${invoice.status === 'cancelled' ? 'Annulée' : statusLabel(invoice.status)}</span></td><td class="row-actions"><button class="secondary small-button" data-action="print-invoice" data-id="${invoice.id}">Imprimer</button>${invoice.status !== 'cancelled' && invoice.total > invoice.paid ? `<button class="secondary small-button" data-action="payment" data-id="${invoice.id}">Enregistrer un paiement</button>` : ''}${invoice.status !== 'cancelled' && invoice.paid === 0 ? `<button class="text-button" data-action="cancel-invoice" data-id="${invoice.id}">Annuler la facture</button>` : ''}</td></tr>`);
  $('#content').innerHTML = page('Facturation', 'Factures, règlements et soldes à percevoir.', `<div class="toolbar"><span class="muted">Un paiement partiel met à jour le solde automatiquement.</span></div>${table(['N° facture', 'Patient', 'Date', 'Total', 'Payé', 'Solde', 'Statut', ''], rows, 'Aucune facture enregistrée.') }<div id="notice" class="notice" hidden></div>`, '<button data-action="new-invoice">＋ Nouvelle facture</button>');
}
async function reportsView() {
  const report = await call('reports');
  $('#content').innerHTML = page('Rapports', 'Indicateurs calculés à partir des opérations enregistrées.', `<div class="grid two"><section class="card"><h2>Encaissements mensuels</h2>${table(['Mois', 'Montant encaissé'], report.months.map(row => `<tr><td>${esc(row.month)}</td><td><b>${money(row.amount)}</b></td></tr>`), 'Aucun paiement saisi.')}</section><section class="card"><h2>Journal des opérations</h2><p class="muted">Les modifications récentes de l’application.</p>${table(['Date', 'Utilisateur', 'Action', 'Domaine', 'Référence'], report.log.map(row => `<tr><td>${esc(String(row.created_at).replace('T', ' ').slice(0, 16))}</td><td>${esc(row.username || '—')}</td><td>${esc(ACTION_LABELS[row.action] || row.action)}</td><td>${esc(ENTITY_LABELS[row.entity_type] || row.entity_type)}</td><td>${esc(row.entity_id)}</td></tr>`), 'Journal vide.')}</section></div><div id="notice" class="notice" hidden></div>`);
}
async function refreshAccounts() {
  const accounts = await call('accounts.list');
  const labels = {admin:'Administrateur', practitioner:'Praticien', reception:'Accueil'};
  $('#accountList').innerHTML = accounts.map(account => `<div class="practitioner-row"><span class="avatar">${esc(account.username.slice(0,1).toUpperCase())}</span><span style="flex:1"><b>${esc(account.username)}</b><br><small class="muted">${labels[account.role] || account.role}${account.practitioner ? ` · ${esc(account.practitioner)}` : ''} · ${account.active ? 'Actif' : 'Désactivé'}</small></span>${account.role !== 'admin' ? `<button class="secondary small-button" data-action="edit-account" data-id="${account.id}">Modifier</button>` : '<span class="pill good">Compte protégé</span>'}</div>`).join('') || '<p class="muted">Aucun compte.</p>';
}
async function accountForm(account = null) {
  const editing=Boolean(account);
  const body=`<div class="formgrid">${input('username','Nom d’utilisateur',account?.username || '', 'text','required minlength="3" maxlength="80" autocomplete="off"')}${input('practitioner_name','Nom complet',account?.practitioner || '', 'text','required minlength="2" maxlength="100"')}${select('role','Rôle',[{value:'practitioner',label:'Praticien'},{value:'reception',label:'Accueil'}],account?.role || 'practitioner',true)}${input('password',editing?'Nouveau mot de passe (laisser vide pour conserver)':'Mot de passe', '', 'password',`${editing?'':'required'} minlength="10" autocomplete="new-password"`)}<label class="field"><span>Accès au logiciel</span><span><input type="checkbox" name="active" value="1" ${!account || account.active ? 'checked' : ''}> Compte actif</span></label></div><p class="small-note">Le mot de passe doit contenir au moins 10 caractères. Seul l’administrateur peut créer et modifier ces comptes.</p>`;
  const form=modal(editing?'Modifier un compte':'Créer un compte praticien ou accueil',body,async values=>{ values.id=account?.id; values.active=Boolean(form.elements.active.checked); await call('accounts.save',values); });
}
async function settingsView() {
  const [clinic, practitioners, dashboard] = await Promise.all([call('clinic.get'), call('practitioners.list'), call('dashboard')]);
  $('#content').innerHTML = page('Paramètres', 'Configuration de base et protection des données.', `<div class="grid two"><section class="card full"><div class="section-heading"><div><h2>Comptes et accès</h2><p class="muted">Admin : accès complet. Praticien : dossiers cliniques, cures et séances. Accueil : coordonnées patients et agenda, sans données cliniques ni financières.</p></div><button data-action="new-account">＋ Créer un compte</button></div><div id="accountList" class="practitioner-list"></div></section><section class="card"><h2>Informations du cabinet</h2><form id="clinicForm" class="formgrid">${input('name', 'Nom du cabinet', clinic.name)}${input('phone', 'Téléphone', clinic.phone)}${input('email', 'E-mail', clinic.email, 'email')}${input('nif', 'NIF', clinic.nif)}${input('nis', 'NIS', clinic.nis)}${input('rc', 'N° RC', clinic.rc)}${area('address', 'Adresse', clinic.address)}${area('footer', 'Pied de facture', clinic.footer)}<div class="full form-footer"><span></span><button>Enregistrer les informations</button></div></form></section><section class="card"><h2>Praticiens</h2><p class="muted">Le praticien sélectionné est associé au rendez-vous et utilisé pour éviter les chevauchements.</p><div class="practitioner-list">${practitioners.map(person => `<div class="practitioner-row"><span class="avatar">${esc(person.name.slice(0, 1).toUpperCase())}</span><b>${esc(person.name)}</b></div>`).join('') || '<span class="muted">Aucun praticien</span>'}</div><form id="practitionerForm" class="inline-form"><input name="name" placeholder="Nom du praticien" aria-label="Nom du praticien" minlength="2" required><button>Ajouter</button></form></section><section class="card"><h2>Sauvegarde et restauration</h2><p class="muted">Une copie de la base est créée automatiquement chaque jour et les 14 dernières sont conservées sur cet ordinateur.</p><p class="backup-status">${dashboard.backup ? `Dernière copie automatique : ${new Date(dashboard.backup).toLocaleString(locale())}` : 'La première copie automatique sera créée aujourd’hui.'}</p><div class="actions"><button class="secondary" data-action="backup">Exporter une copie externe</button><button class="text-button" data-action="restore">Restaurer une sauvegarde</button></div><p class="small-note">La sauvegarde automatique sur le même ordinateur ne remplace pas une copie externe sécurisée.</p><p class="small-note">Les copies externes sont chiffrées : un mot de passe de 12 caractères minimum est demandé et ne peut pas être récupéré en cas d’oubli.</p></section><section class="card"><h2>Protection des dossiers</h2><ul class="plain-list"><li>Fermez votre session lorsque vous quittez le poste.</li><li>Réservez l’accès à l’ordinateur aux personnes autorisées.</li><li>Conservez les copies externes dans un endroit protégé.</li></ul></section></div><div id="notice" class="notice" hidden></div>`);
  await refreshAccounts();
  $('#content .grid.two')?.insertAdjacentHTML('beforeend', licenseCard());
  $('#clinicForm').onsubmit = async event => { event.preventDefault(); try { await call('clinic.save', Object.fromEntries(new FormData(event.target))); notify('Informations du cabinet enregistrées.'); } catch (error) { notify(error.message); } };
  $('#practitionerForm').onsubmit = async event => { event.preventDefault(); try { await call('practitioners.add', Object.fromEntries(new FormData(event.target))); await render(); notify('Praticien ajouté.'); } catch (error) { notify(error.message); } };
}
async function patientForm(patient = {}) {
  const form = modal(patient.id ? 'Modifier les coordonnées' : 'Nouveau patient', `<div class="formgrid">${input('first_name', 'Prénom', patient.first_name, 'text', 'required')}${input('last_name', 'Nom', patient.last_name, 'text', 'required')}${input('arabic_name', 'Nom en arabe', patient.arabic_name)}${input('birth_date', 'Date de naissance', patient.birth_date, 'date')}${input('phone', 'Téléphone', patient.phone, 'tel')}${input('profession', 'Profession', patient.profession)}${input('prescriber', 'Médecin prescripteur', patient.prescriber)}${input('emergency_name', 'Contact d’urgence', patient.emergency_name)}${input('emergency_phone', 'Téléphone du contact', patient.emergency_phone, 'tel')}${area('address', 'Adresse', patient.address)}${area('notes', 'Note administrative', patient.notes)}</div>`, async values => {
    values.id = patient.id;
    const patientId = await call('patients.save', values);
    if (!patient.id) S.patientId = patientId;
    return patientId;
  });
  form.querySelector('[name="first_name"]').focus();
}
async function courseForm(patientId) {
  modal('Nouvelle cure', `<p class="muted">Créez un suivi simple pour connaître les séances prévues et restantes.</p><div class="formgrid">${input('title', 'Nom du programme', 'Prise en charge', 'text', 'required maxlength="120"')}${input('planned_sessions', 'Nombre de séances prévues', '10', 'number', 'min="1" max="200" required')}${input('started_at', 'Date de début', today(), 'date', 'required')}${area('notes', 'Note de suivi', '')}</div>`, values => call('courses.save', { ...values, patient_id: patientId }));
}
async function appointmentForm(appointment = {}) {
  await loadPatients();
  const defaultPatient = appointment.patient_id || S.patientId || S.patients[0]?.id || '';
  const [practitioners, patientInfo] = await Promise.all([call('practitioners.list'), defaultPatient ? call('patients.get', defaultPatient) : Promise.resolve({ courses: [] })]);
  const current = appointment.start_at || `${S.date || today()}T09:00`;
  const endDate = new Date(`${current.slice(0, 10)}T${current.slice(11, 16)}:00`);
  endDate.setMinutes(endDate.getMinutes() + 30);
  const defaultEnd = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}T${String(endDate.getHours()).padStart(2, '0')}:${String(endDate.getMinutes()).padStart(2, '0')}`;
  const courses = patientInfo.courses || [];
  const form = modal(appointment.id ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous', `<div class="formgrid"><div class="field"><label for="appointmentPatient">Patient</label><select id="appointmentPatient" name="patient_id" required>${S.patients.map(patient => `<option value="${patient.id}" ${String(patient.id) === String(defaultPatient) ? 'selected' : ''}>${esc(patient.first_name)} ${esc(patient.last_name)}</option>`).join('')}</select></div>${select('practitioner_id', 'Praticien', [{ value: '', label: 'À attribuer' }, ...practitioners.map(person => ({ value: person.id, label: person.name }))], appointment.practitioner_id || practitioners[0]?.id || '')}${select('course_id', 'Cure associée', [{ value: '', label: 'Aucune cure' }, ...courses.filter(course => course.status === 'active').map(course => ({ value: course.id, label: course.title }))], appointment.course_id || '')}${input('start_at', 'Début', current, 'datetime-local', 'required')}${input('end_at', 'Fin', appointment.end_at || defaultEnd, 'datetime-local', 'required')}${input('type', 'Prestation', appointment.type || 'Séance')}${select('status', 'Statut', [['planned', 'Prévu'], ['confirmed', 'Confirmé'], ['completed', 'Réalisé'], ['cancelled', 'Annulé'], ['absent', 'Absent']].map(([value, label]) => ({ value, label })), appointment.status || 'planned')}${area('notes', 'Note', appointment.notes)}</div>`, values => { values.id = appointment.id; return call('appointments.save', values); });
  form.querySelector('#appointmentPatient').onchange = async event => {
    try {
      const detail = await call('patients.get', event.target.value);
      const courseSelect = form.querySelector('[name="course_id"]');
      courseSelect.innerHTML = `<option value="">Aucune cure</option>${(detail.courses || []).filter(course => course.status === 'active').map(course => `<option value="${course.id}">${esc(course.title)}</option>`).join('')}`;
    } catch (error) { notify(error.message); }
  };
}
async function sessionForm(existing = {}, patientId = null) {
  await loadPatients();
  const fixedPatient = patientId || existing.patient_id || null;
  const selectedPatient = fixedPatient || S.patients[0]?.id || '';
  const [detail] = await Promise.all([selectedPatient ? call('patients.get', selectedPatient) : Promise.resolve({ courses: [], appointments: [] })]);
  const options = (detail.appointments || []).filter(item => !['cancelled', 'absent', 'completed'].includes(item.status)).map(item => ({ value: item.id, label: `${dateLabel(item.start_at)} ${item.start_at.slice(11, 16)} · ${statusLabel(item.status)}` }));
  const courseOptions = (detail.courses || []).filter(course => course.status === 'active').map(course => ({ value: course.id, label: `${course.title} · ${course.completed_sessions}/${course.planned_sessions}` }));
  const form = modal(existing.id ? 'Modifier la séance' : 'Nouvelle séance', `<div class="formgrid">${fixedPatient ? `<input type="hidden" name="patient_id" value="${fixedPatient}"><div class="field"><label>Patient</label><div class="read-only">${esc(detail.patient?.first_name || '')} ${esc(detail.patient?.last_name || '')}</div></div>` : `<div class="field"><label for="sessionPatient">Patient</label><select id="sessionPatient" name="patient_id" required>${S.patients.map(patient => `<option value="${patient.id}" ${String(patient.id) === String(selectedPatient) ? 'selected' : ''}>${esc(patient.first_name)} ${esc(patient.last_name)}</option>`).join('')}</select></div>`}${select('course_id', 'Cure associée', [{ value: '', label: 'Aucune cure' }, ...courseOptions], existing.course_id || '')}${select('appointment_id', 'Rendez-vous réalisé', [{ value: '', label: 'Aucun rendez-vous associé' }, ...options], existing.appointment_id || '')}${input('session_date', 'Date de séance', existing.session_date || today(), 'date', 'required')}${input('session_number', 'N° de séance', existing.session_number || ((courseOptions[0] && detail.courses.find(course => String(course.id) === String(courseOptions[0].value))?.completed_sessions || 0) + 1), 'number', 'min="1" required')}${input('session_type', 'Type de séance', existing.session_type || 'Séance de kinésithérapie')}${area('assessment', 'Évaluation / ressenti', existing.assessment)}${area('treatment', 'Traitement réalisé', existing.treatment)}${area('exercises', 'Exercices', existing.exercises)}${area('evolution', 'Évolution', existing.evolution)}${input('pain_before', 'Douleur avant (0–10)', existing.pain_before ?? '', 'number', 'min="0" max="10"')}${input('pain_after', 'Douleur après (0–10)', existing.pain_after ?? '', 'number', 'min="0" max="10"')}${area('recommendations', 'Recommandations', existing.recommendations)}</div>`, values => { values.id = existing.id; return call('sessions.save', values); });
  if (!fixedPatient) form.querySelector('#sessionPatient').onchange = async event => {
    try {
      const detail = await call('patients.get', event.target.value);
      const activeCourses = (detail.courses || []).filter(course => course.status === 'active');
      form.querySelector('[name="course_id"]').innerHTML = `<option value="">Aucune cure</option>${activeCourses.map(course => `<option value="${course.id}">${esc(course.title)} · ${course.completed_sessions}/${course.planned_sessions}</option>`).join('')}`;
      form.querySelector('[name="appointment_id"]').innerHTML = `<option value="">Aucun rendez-vous associé</option>${(detail.appointments || []).filter(item => !['cancelled', 'absent', 'completed'].includes(item.status)).map(item => `<option value="${item.id}">${dateLabel(item.start_at)} ${item.start_at.slice(11, 16)} · ${statusLabel(item.status)}</option>`).join('')}`;
    } catch (error) { notify(error.message); }
  };
}
async function invoiceForm() {
  await loadPatients();
  modal('Nouvelle facture', `<div class="formgrid"><div class="field"><label for="invoicePatient">Patient</label><select id="invoicePatient" name="patient_id" required>${S.patients.map(patient => `<option value="${patient.id}">${esc(patient.first_name)} ${esc(patient.last_name)}</option>`).join('')}</select></div>${input('issued_at', 'Date', today(), 'date', 'required')}${input('description', 'Prestation', 'Séance de kinésithérapie', 'text', 'required')}${input('amount', 'Montant (DA)', '0', 'number', 'min="1" required')}${input('discount', 'Remise (DA)', '0', 'number', 'min="0"')}${area('note', 'Note', '')}</div>`, values => call('invoices.save', values));
}
async function paymentForm(invoiceId) {
  const invoice = S.items.find(item => String(item.id) === String(invoiceId));
  if (!invoice) { S.items = await call('invoices.list'); return paymentForm(invoiceId); }
  const balance = Math.max(0, invoice.total - invoice.paid);
  modal(`Règlement · ${esc(invoice.number)}`, `<p class="muted">Solde restant : <strong>${money(balance)}</strong></p><div class="formgrid">${input('amount', 'Montant reçu (DA)', balance, 'number', `min="1" max="${balance}" required`)}${input('payment_date', 'Date du paiement', today(), 'date', 'required')}${select('method', 'Mode de paiement', ['Espèces', 'Carte', 'Virement', 'Chèque', 'Autre'].map(method => ({ value: method, label: method })), 'Espèces')}${input('reference', 'Référence (facultatif)', '')}</div>`, values => call('payments.add', { ...values, invoice_id: invoiceId }), 'Enregistrer le paiement');
}
function backupExportForm() {
  modal('Exporter une sauvegarde chiffrée', `<p class="muted">Le fichier est chiffré. Sans ce mot de passe, il est impossible de le relire : conservez-le séparément de la sauvegarde.</p><div class="formgrid">${input('password', 'Mot de passe de la sauvegarde', '', 'password', 'required minlength="12" autocomplete="new-password"')}${input('confirm', 'Confirmer le mot de passe', '', 'password', 'required minlength="12" autocomplete="new-password"')}</div>`, async values => {
    if (values.password !== values.confirm) throw new Error('Les deux mots de passe ne correspondent pas.');
    if (await call('backup.export', { password: values.password })) S.flash = 'Sauvegarde chiffrée exportée et vérifiée.';
  }, 'Choisir l’emplacement');
}
function backupRestoreForm(picked) {
  modal('Restaurer une sauvegarde chiffrée', `<p class="muted">${esc(picked.name)}</p><div class="formgrid">${input('password', 'Mot de passe de la sauvegarde', '', 'password', 'required autocomplete="off"')}</div>`, async values => {
    await call('backup.restore', { password: values.password });
    S.session = null; S.patientId = null; S.first = (await call('auth.state')).first; S.flash = 'Sauvegarde restaurée. Reconnectez-vous.';
  }, 'Restaurer');
}
function cancelInvoiceForm(invoiceId) {
  const invoice = S.items.find(item => String(item.id) === String(invoiceId));
  modal('Annuler la facture', `<p><b>${esc(invoice?.number || '')}</b></p><p class="muted">L’annulation est définitive et conservée dans le journal. Une facture annulée n’entre plus dans les soldes.</p><div class="formgrid">${area('reason', 'Motif de l’annulation', '', 'Obligatoire')}</div>`, values => call('invoices.cancel', { id: invoiceId, reason: values.reason }), 'Annuler la facture');
}
async function printInvoice(invoiceId) {
  const data = await call('invoices.get', invoiceId);
  const { invoice, lines, payments, patient, clinic } = data;
  const demo = ['demo', 'demo_expired'].includes(S.license?.mode);
  const legal = [['NIF', clinic.nif], ['NIS', clinic.nis], ['RC', clinic.rc]].filter(([, value]) => value).map(([label, value]) => `<span>${label}</span> <b>${esc(value)}</b>`).join(' · ');
  const balance = invoice.status === 'cancelled' ? 0 : Math.max(0, invoice.total - invoice.paid);
  let area = $('#printArea');
  if (!area) { area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
  area.innerHTML = `<article class="print-doc">${demo ? '<div class="print-watermark">VERSION DE DÉMONSTRATION</div>' : ''}${invoice.status === 'cancelled' ? '<div class="print-stamp">ANNULÉE</div>' : ''}<header class="print-head"><div><h1>${esc(clinic.name || 'KINE-CLINIC')}</h1>${clinic.practitioner ? `<p>${esc(clinic.practitioner)}</p>` : ''}${clinic.address ? `<p>${esc(clinic.address)}</p>` : ''}<p>${[clinic.phone, clinic.email].filter(Boolean).map(esc).join(' · ')}</p>${legal ? `<p>${legal}</p>` : ''}</div><div class="print-title"><h2>FACTURE</h2><p><span>N°</span> <b>${esc(invoice.number)}</b></p><p><span>Date</span> <b>${dateLabel(invoice.issued_at)}</b></p></div></header><section class="print-patient"><span>Patient</span> <b>${esc(patient.first_name)} ${esc(patient.last_name)}</b>${patient.number ? ` · <span>Dossier</span> ${esc(patient.number)}` : ''}${patient.phone ? `<br>${esc(patient.phone)}` : ''}${patient.address ? `<br>${esc(patient.address)}` : ''}</section><table class="print-lines"><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Total</th></tr></thead><tbody>${lines.map(line => `<tr><td>${esc(line.description)}</td><td>${esc(line.quantity)}</td><td>${money(line.unit_price)}</td><td>${money(line.total)}</td></tr>`).join('')}</tbody></table><table class="print-totals"><tbody><tr><th>Sous-total</th><td>${money(invoice.subtotal)}</td></tr>${invoice.discount ? `<tr><th>Remise</th><td>${money(invoice.discount)}</td></tr>` : ''}<tr class="grand"><th>Total</th><td>${money(invoice.total)}</td></tr><tr><th>Déjà réglé</th><td>${money(invoice.paid)}</td></tr><tr><th>Solde dû</th><td>${money(balance)}</td></tr></tbody></table>${payments.length ? `<section class="print-payments"><h3>Règlements</h3><ul>${payments.map(payment => `<li>${dateLabel(payment.payment_date)} · ${esc(payment.method)} · ${money(payment.amount)}${payment.reference ? ` · ${esc(payment.reference)}` : ''}</li>`).join('')}</ul></section>` : ''}${invoice.status === 'cancelled' ? `<p class="print-cancel"><span>Motif d’annulation</span> : ${esc(invoice.cancel_reason || '')}</p>` : ''}${clinic.footer ? `<footer class="print-footer">${esc(clinic.footer)}</footer>` : ''}</article>`;
  applyLanguageToUI(area);
  window.addEventListener('afterprint', () => { area.innerHTML = ''; }, { once: true });
  window.print();
}
document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action], [data-nav], [data-language]');
  if (!target) return;
  if (target.dataset.language) { setLanguage(target.dataset.language); return; }
  const nav = target.dataset.nav;
  const action = target.dataset.action;
  const targetId = target.dataset.id;
  try {
    if (nav) { S.view = nav; S.patientId = null; await render(); }
    else if (action === 'logout') { await call('auth.logout'); S.session = null; S.patientId = null; await render(); }
    else if (action === 'new-account') await accountForm();
    else if (action === 'edit-account') { const accounts=await call('accounts.list'); const account=accounts.find(item=>String(item.id)===String(targetId)); if(account) await accountForm(account); }
    else if (action === 'new-patient') await patientForm();
    else if (action === 'edit-patient') { const patient = S.patients.find(item => String(item.id) === String(targetId)) || (S.view === 'patient' ? (await call('patients.get', targetId)).patient : null); if (patient) await patientForm(patient); }
    else if (action === 'patient-file') { S.patientId = Number(targetId); S.view = 'patient'; await render(); }
    else if (action === 'back-patients') { S.view = 'patients'; S.patientId = null; await render(); }
    else if (action === 'new-course') await courseForm(Number(targetId));
    else if (action === 'new-appointment') await appointmentForm();
    else if (action === 'edit-appointment') { const appointment = S.items.find(item => String(item.id) === String(targetId)); if (appointment) await appointmentForm(appointment); }
    else if (action === 'new-session') await sessionForm();
    else if (action === 'new-session-for-patient') await sessionForm({}, Number(targetId));
    else if (action === 'new-invoice') await invoiceForm();
    else if (action === 'payment') await paymentForm(targetId);
    else if (action === 'backup') backupExportForm();
    else if (action === 'restore') {
      const picked = await call('backup.choose');
      if (picked && window.confirm(localizeMessage('Restaurer cette sauvegarde remplacera les données actuelles. Une copie de sécurité sera créée avant le remplacement. Continuer ?'))) {
        if (picked.encrypted) backupRestoreForm(picked);
        else if (await call('backup.restore', {})) { S.session = null; S.patientId = null; await render(); notify('Sauvegarde restaurée. Reconnectez-vous.'); }
      }
    }
    else if (action === 'print-invoice') await printInvoice(targetId);
    else if (action === 'cancel-invoice') cancelInvoiceForm(targetId);
    else if (action === 'import-license') { const status = await call('license.import'); if (status) { S.license = status; await render(); notify('Licence importée et vérifiée.'); } }
    else if (action === 'close') $('#modal').close();
  } catch (error) { notify(error.message); }
});
window.kineClinic.onSessionExpired(() => { S.session = null; S.patientId = null; render(); });
(async () => {
  try { const state = await call('auth.state'); S.first = state.first; S.session = state.session; await render(); }
  catch { S.session = null; S.first = false; login(); }
})();
