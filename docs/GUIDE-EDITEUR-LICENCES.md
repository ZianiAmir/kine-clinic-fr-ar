# Guide éditeur — licences KINE-CLINIC

Ce guide est pour **vous, l’éditeur**. Il ne doit pas être remis aux cabinets avec la clé privée.

## Principe

- L’application contient uniquement la **clé publique** (`license-public-key.js`). Elle vérifie une licence, elle ne peut pas en fabriquer.
- Vous gardez la **clé privée** hors du dépôt Git et hors de l’installateur. Les fichiers `*.pem` et `*.kclic` sont dans `.gitignore`.
- Sans licence : démonstration (30 jours, 20 patients), puis lecture seule. Réglages : constantes en tête de `license.js` (`DEMO_DAYS`, `DEMO_MAX_PATIENTS`).

## 1. Générer la paire de clés (une seule fois)

```sh
npm run license:keygen -- D:\Secrets\kine-clinic
```

Crée `kine-clinic-licence-PRIVEE.pem` dans ce dossier (refus d’écraser une clé existante) et écrit la clé publique dans `license-public-key.js`.
**Sauvegardez la clé privée à deux endroits** (support chiffré + coffre). Si elle est perdue, aucune nouvelle licence ne peut être émise pour les versions déjà installées ; si elle fuit, n’importe qui peut fabriquer des licences.

Commitez `license-public-key.js` (public), jamais le `.pem`. Reconstruisez ensuite l’installateur : `npm run dist` refuse de construire tant que la clé publique est vide.

## 2. Émettre une licence

1. Le cabinet ouvre Paramètres > Licence et vous envoie son **code machine** (format `XXXX-XXXX-XXXX-XXXX-XXXX`).
2. Vous émettez :

```sh
npm run license:issue -- --key D:\Secrets\kine-clinic\kine-clinic-licence-PRIVEE.pem --customer "Cabinet Dr Exemple" --machine XXXX-XXXX-XXXX-XXXX-XXXX --expires 2027-12-31 --out licences-emises\dr-exemple.kclic
```

- `--machine` : lie la licence à un ordinateur (recommandé). Sans lui, la licence fonctionne sur n’importe quel poste.
- `--expires` : date de fin (AAAA-MM-JJ, valable jusqu’à la fin de ce jour). Sans lui : illimitée.

3. Envoyez le fichier `.kclic` au cabinet : Paramètres > Importer une licence.
4. Vérification : `node tools/license-tool.js verify dr-exemple.kclic`.

Tenez un registre de vos licences (client, date, machine, expiration). Le champ `id` de chaque licence est un UUID unique.

## Changement d’ordinateur / renouvellement

Le cabinet vous envoie le nouveau code machine ; vous émettez un nouveau fichier. Renouvellement : nouveau fichier avec une nouvelle date, à importer par-dessus.

## Limites à connaître (honnêtement)

- Hors ligne, **une licence ne peut pas être révoquée** : elle vaut jusqu’à son expiration. Préférez des licences annuelles.
- L’application est du JavaScript empaqueté : un utilisateur déterminé et compétent peut la modifier pour contourner la licence. Le système décourage l’usage non autorisé et protège contre le simple partage de fichier ; il ne remplace pas le contrat (`LICENSE.txt`).
- La date de début de démonstration est stockée à deux endroits (fichier + base) pour résister à une suppression simple ; la réinstallation complète sur un profil Windows neuf relance une démonstration.
- Un retour en arrière de plus d’un jour de l’horloge suspend la saisie (lecture, impression et sauvegardes restent possibles).
- Le code machine repose sur le `MachineGuid` Windows ; une réinstallation de Windows le change.

## Ce que fait la lecture seule

Bloqué : toute création/modification (patients, dossiers, cures, rendez-vous, séances, factures, paiements, comptes, informations du cabinet).
Toujours disponible : consultation, recherche, impression des factures, export et restauration de sauvegardes, connexion, import de licence.
