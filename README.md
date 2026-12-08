# Dashboard des appels API du front (Sentry)

Statistiques des appels HTTP faits par le front KS2, mesurés par Sentry dans le navigateur : volumes, temps de réponse, pics de lenteur, appels les plus lents. Choix de l'environnement client et de la période dans la page.

Page statique (`docs/`), sans serveur, publiée sur https://ks2-fr.github.io/KS2.ENVS.DASHBOARD/ : elle appelle directement l'API Sentry avec le token collé dans la page.

## Utiliser le dashboard

1. Ouvrir https://ks2-fr.github.io/KS2.ENVS.DASHBOARD/
2. Coller le token Sentry du dashboard (demandé en privé). Il est gardé dans le navigateur (localStorage) et n'est envoyé qu'à Sentry. « Changer de token » pour le remplacer.

Ne jamais mettre le token dans ce dépôt : il est public.

## Créer le token (une fois, admin ou manager Sentry)

Un token personnel ne marche pas : Sentry le refuse quand l'appel vient d'une page web (`Invalid origin`). Il faut un token d'intégration interne qui autorise le site :

1. Sentry → Settings (organisation `ks2-vn`) → Custom Integrations → Create New Integration → Internal Integration.
2. Nom : `Dashboard appels API`. Permissions : Organization → Read, le reste à « No Access ».
3. Authorized JavaScript Origins : `ks2-fr.github.io` (sans https).
4. Enregistrer, puis copier le token dans la section Tokens.

Le token appartient à l'organisation, pas à une personne. Le révoquer dans cette même page coupe l'accès au dashboard.

## Publier

Settings → Pages du dépôt : branche `main`, dossier `/docs`. Chaque push sur `main` met la page à jour.

## Modifier

- Regrouper un nouveau chemin à identifiant : ajouter une ligne à `GROUPS` en haut de `docs/app.js`, `{x}` pour la partie variable (ex. `"GET /proxy/r/s/ks2/api/v2/truc/{id}"`).
- Tester en local : servir `docs/` avec un serveur statique (`npx serve docs`) et ajouter `localhost:3000` aux Authorized JavaScript Origins de l'intégration.
