# KINE-CLINIC

**Version 2.2.1 — français / English / العربية**

Application de gestion de cabinet de kinésithérapie pour Windows, construite avec Electron et SQLite. L’interface permet de choisir le français, l’anglais ou l’arabe ; l’arabe active une disposition de droite à gauche (RTL). Le choix est conservé sur l’ordinateur.

## Téléchargement

Les fichiers prêts à l’emploi — installateur Windows x64, archive source, guide et empreintes SHA-256 — sont publiés dans les [Releases](https://github.com/ZianiAmir/kine-clinic-fr-ar/releases/latest).

L’installateur Windows fait environ 100 Mo. Il n’est pas signé numériquement. Consultez le guide de la version correspondante et vérifiez l’empreinte SHA-256 avant installation.

## Licence et version de démonstration

Sans licence, l’application fonctionne en **démonstration** : 30 jours à partir du premier lancement et 20 patients au maximum. Ensuite, elle passe en **lecture seule** : consultation, impression et sauvegardes restent toujours possibles. Une licence est un fichier `.kclic` signé (Ed25519) importé dans Paramètres > Licence, éventuellement lié à un ordinateur et limité dans le temps. Les réglages de la démonstration sont regroupés en tête de `license.js`. Guide éditeur : `docs/GUIDE-EDITEUR-LICENCES.md`.

## Données et confidentialité

L’application fonctionne localement et hors ligne : aucun service en ligne, aucune messagerie externe ni synchronisation de dossiers patients n’est utilisée. Les dossiers et sauvegardes restent sur l’ordinateur. Ne publiez et ne partagez jamais une base réelle de cabinet.

## Développement

Prérequis : Node.js 22.12 ou ultérieur, npm ; sous Linux, NSIS (`makensis`) est nécessaire pour créer l’installateur Windows.

```sh
npm ci
npm start
npm run check
npm test
npm run dist
```

Avant le premier `npm run dist`, générez votre paire de clés de licence (une seule fois) : `npm run license:keygen -- <dossier-hors-dépôt>`. Voir `docs/GUIDE-EDITEUR-LICENCES.md`.

`npm run dist` produit `dist/KINE-CLINIC-2.2.1-Windows-x64-Setup.exe`. Les tests de restauration et d’intégration utilisent des profils SQLite temporaires et des données fictives.

## Contenu de la livraison

- Code Electron et interface hors ligne
- Tests d’intégration et de restauration SQLite
- Traductions intégrées français-anglais-arabe, utilisables hors ligne
- Scripts et configuration de création du setup Windows
- Guide d’installation dans les éléments de la Release
- Système de licence et outil éditeur (`tools/license-tool.js`)
- Documents du cabinet : obligations loi 18-07, note d’information patient, modèle de consentement, guide de signature (`docs/`)

Cette livraison ne contient aucune base clinique réelle. Le code source est visible dans ce dépôt public ; il reste protégé par le contrat `LICENSE.txt` (tous droits réservés, modèle à faire valider par un juriste). La clé privée de licence et les licences clients ne sont jamais dans le dépôt.
