# Dashboard des appels API du front (Sentry)

Statistiques des appels HTTP faits par le front KS2, mesurés par Sentry dans le navigateur : volumes, temps de réponse, pics de lenteur, appels les plus lents. Choix de l'environnement client et de la période dans la page.

Page statique (`docs/`), sans serveur : elle appelle directement l'API Sentry avec le token de la personne qui l'ouvre.

## Utiliser le dashboard

1. Ouvrir l'URL GitHub Pages du dépôt.
2. Créer un token personnel Sentry : [User Settings → Personal Tokens](https://ks2-vn.sentry.io/settings/account/api/auth-tokens/), scope `org:read` uniquement.
3. Le coller dans la page. Il est gardé dans le navigateur (localStorage) et n'est envoyé qu'à Sentry. « Changer de token » pour le remplacer.

Il faut un compte dans l'organisation Sentry `ks2-vn`.

## Publier (une fois)

Dans le dépôt GitHub : Settings → Pages → Source « Deploy from a branch », branche `main`, dossier `/docs`.

## Modifier

- Regrouper un nouveau chemin à identifiant : ajouter une ligne à `GROUPS` en haut de `docs/app.js`, `{x}` pour la partie variable (ex. `"GET /proxy/r/s/ks2/api/v2/truc/{id}"`).
- Tester en local : servir `docs/` avec n'importe quel serveur statique, par exemple `npx serve docs`.
