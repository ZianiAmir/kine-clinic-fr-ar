# KINE-CLINIC

**Version 2.1.3 — français / العربية**

Application de gestion de cabinet de kinésithérapie pour Windows, construite avec Electron et SQLite. L’interface permet de choisir le français ou l’arabe ; l’arabe active une disposition de droite à gauche (RTL). Le choix est conservé sur l’ordinateur.

## Téléchargement

Les fichiers prêts à l’emploi — installateur Windows x64, archive source, guide et empreintes SHA-256 — sont publiés dans les [Releases](https://github.com/ZianiAmir/kine-clinic-fr-ar/releases/latest).

L’installateur Windows fait environ 100 Mo. Il n’est pas signé numériquement. Consultez le guide de la version correspondante et vérifiez l’empreinte SHA-256 avant installation.

## Données et confidentialité

Le fonctionnement principal est local et hors ligne. Les dossiers et les sauvegardes restent sur l’ordinateur ; aucune synchronisation de dossiers patients n’est configurée. L’ouverture facultative d’un rappel WhatsApp demande Internet. Ne publiez et ne partagez jamais une base réelle de cabinet.

## Développement

Prérequis : Node.js 22.12 ou ultérieur, npm ; sous Linux, NSIS (`makensis`) est nécessaire pour créer l’installateur Windows.

```sh
npm ci
npm start
npm run check
npm test
npm run dist
```

`npm run dist` produit `dist/KINE-CLINIC-2.1.3-Windows-x64-Setup.exe`. Les tests de restauration et d’intégration utilisent des profils SQLite temporaires et des données fictives.

## Contenu de la livraison

- Code Electron et interface hors ligne
- Tests d’intégration et de restauration SQLite
- Traductions intégrées français-arabe
- Scripts et configuration de création du setup Windows
- Guide d’installation dans les éléments de la Release

Cette livraison ne contient aucune base clinique réelle. Le code source est rendu visible dans ce dépôt public ; aucun fichier `LICENSE` n’est inclus dans la livraison.
