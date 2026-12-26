'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
global.window = {};
require('../translations.js');
const translations = window.KINE_TRANSLATIONS;
require('../translations-en.js');
const translationsEn = window.KINE_TRANSLATIONS_EN;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function staticMessages(source) {
  const found = new Set();
  for (const match of source.matchAll(/new Error\((['`])((?:\\.|(?!\1).)*)\1\)/g)) {
    const message = match[2].replace(/\\'/g, "'");
    if (!message.includes('${')) found.add(message);
  }
  return found;
}

test('chaque message d’erreur statique affiché à l’utilisateur a une traduction arabe', () => {
  const messages = new Set();
  for (const file of ['main.js', 'license.js', 'backup-crypto.js']) for (const m of staticMessages(read(file))) messages.add(m);
  const internal = new Set(['Identifiant de la machine introuvable.']);
  const missing = [...messages].filter(m => !internal.has(m) && !translations[m]);
  assert.deepEqual(missing, [], `messages sans traduction : ${missing.join(' | ')}`);
});

test('les traductions sont non vides, en arabe et sans doublon de clé', () => {
  for (const [key, value] of Object.entries(translations)) {
    assert.ok(value && /[\u0600-\u06FF]/.test(value.replace(/KINE-CLINIC/g, '')) || /^[\d\s·.\-+/()%:]+$/.test(value), `traduction suspecte pour « ${key} »`);
  }
  const keys = [...read('translations.js').matchAll(/^  ("(?:[^"\\]|\\.)*"): /gm)].map(m => m[1]);
  assert.equal(new Set(keys).size, keys.length, 'clé dupliquée dans translations.js');
});

test('le dictionnaire anglais couvre toutes les chaînes UI françaises sans entrée vide ni texte arabe', () => {
  assert.deepEqual(Object.keys(translationsEn), Object.keys(translations), 'anglais et arabe doivent couvrir le même jeu de chaînes');
  for (const [key, value] of Object.entries(translationsEn)) {
    assert.ok(typeof value === 'string' && value.trim(), `traduction anglaise vide pour « ${key} »`);
    assert.ok(!/[\u0600-\u06FF]/.test(value), `texte arabe dans la traduction anglaise de « ${key} »`);
  }
});

test('les libellés du journal et des messages dynamiques sont traduits', () => {
  const app = read('app.js');
  const labels = [...app.matchAll(/(?:ACTION_LABELS|ENTITY_LABELS) = \{([^}]*)\}/g)].flatMap(m => [...m[1].matchAll(/: '([^']*)'/g)].map(x => x[1]));
  assert.ok(labels.length > 15);
  const missing = labels.filter(label => !translations[label]);
  assert.deepEqual(missing, []);
});
