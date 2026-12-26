# Signature de l’installateur et publication (C8)

L’installateur Windows produit par `npm run dist` n’est **pas signé** : Windows SmartScreen affichera « éditeur inconnu ». Ce n’est pas un défaut de fonctionnement, mais cela nuit à la confiance d’un client.

## Options

1. **Certificat de signature de code** (OV ou EV) auprès d’une autorité de certification, puis signature avec `signtool` ou via electron-builder (`win.certificateFile` / `win.signtoolOptions`). Coût annuel ; l’EV supprime l’avertissement SmartScreen plus vite. **Non réalisé ici : nécessite un certificat que je n’ai pas.**
2. Sans certificat : publier l’empreinte SHA-256 de l’installateur et la faire vérifier (déjà fait dans les Releases).

## Avant chaque publication

1. `npm run check && npm test`
2. Clé publique de licence en place (`license-public-key.js`).
3. `npm run dist` (sous Linux : NSIS `makensis` requis).
4. Tester l’installateur sur un Windows propre : installation, première démonstration, import d’une licence de test, impression d’une facture, export/restauration chiffrés, désinstallation (les données sont conservées).
5. Calculer le SHA-256, publier la Release avec le guide.
