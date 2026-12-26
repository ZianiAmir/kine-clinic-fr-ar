# Obligations du cabinet — protection des données (loi algérienne 18-07)

> Document d’information, **pas un avis juridique**. Faites-le valider par un juriste ou auprès de l’ANPDP (Autorité nationale de protection des données à caractère personnel). La loi 18-07 a été modifiée en 2025 ; vérifiez la version en vigueur.

KINE-CLINIC est un outil. Le **cabinet est le responsable du traitement** des données de ses patients. Le logiciel ne l’en décharge pas.

## À faire par le cabinet (hors logiciel)

| # | Action | Statut |
|---|--------|--------|
| 1 | Déclarer le traitement auprès de l’ANPDP, ou obtenir l’autorisation. **À confirmer auprès de l’ANPDP / d’un juriste : le traitement de données de santé relève en principe du régime renforcé (données sensibles).** | À faire |
| 2 | Tenir un registre des traitements (finalités, catégories de données, durées, destinataires, mesures de sécurité). | À faire |
| 3 | Informer chaque patient (note jointe : `NOTE-INFORMATION-PATIENT.md`) et recueillir son consentement quand il est requis (`MODELE-CONSENTEMENT.md`). | À faire |
| 4 | Désigner un référent / DPO si la réglementation en vigueur l’exige pour votre structure. | À confirmer |
| 5 | Définir une durée de conservation des dossiers et la respecter. | À faire |
| 6 | Répondre aux demandes d’accès, de rectification et d’opposition des patients. | Procédure à écrire |
| 7 | Mettre en place les mesures de sécurité ci-dessous. | À faire |

## Mesures de sécurité recommandées (côté poste)

- Un compte Windows personnel avec mot de passe ; verrouillage automatique de l’écran.
- **BitLocker** activé sur le disque (la base `clinique.db` et les sauvegardes automatiques ne sont pas chiffrées par l’application : elles sont protégées par Windows).
- Un compte KINE-CLINIC par personne, rôles minimaux (accueil sans accès clinique ni financier).
- Copies externes **chiffrées** chaque semaine au minimum, mot de passe conservé séparément, test de restauration régulier.
- Antivirus et mises à jour Windows. Pas de partage du dossier de données sur le réseau.
- Examiner le journal (Rapports) en cas de doute : connexions, échecs, consultations, exports.

## Ce que le logiciel apporte

Fonctionnement hors ligne (aucune transmission), mots de passe hachés, blocage après 5 échecs de connexion, session expirant après 15 minutes d’inactivité, droits par rôle contrôlés côté processus principal, journal non modifiable, sauvegardes externes chiffrées AES-256.

## Ce que le logiciel ne fait pas

Il ne génère pas la déclaration ANPDP, ne chiffre pas la base active, ne gère pas l’effacement automatique à l’échéance de conservation, et ne fournit pas de signature électronique du consentement.
