# stream-inflight-command

Bot Twitch custom : commandes de vol (`!vol`, `!appareil`,
`!plandevol`, `!meteo`, `!eta`) alimentées automatiquement par le plan de vol SimBrief
du jour. 

Commandes son par rôle (viewer/sub/modo), le tout dans un seul bot
connecté au chat Twitch, plus un dashboard pour vérifier les données avant le live.

## <img src="docs/banners/structure.png" alt="Structure" height="28" />

```
stream-command/
├── package.json                            Dépendances (wrangler, vite, sass)
├── .nvmrc                                  Impose Node 22+ (requis par wrangler)
├── scripts/
│   ├── run-with-node22.mjs                 Bascule sur Node 22 (nvm) avant chaque commande
│   ├── bot-watchdog.mjs                    Relance le bot automatiquement s'il plante
│   ├── streamdeck-start.command            Bouton Stream Deck (macOS) : lance `bun run dev`
│   ├── streamdeck-start.bat                Bouton Stream Deck (Windows) : lance `bun run dev`
│   └── announce-action.mjs                 Annonces Twitch envoyées par GitHub Actions (sans bot)
├── worker/
│   ├── wrangler.toml                       Config Cloudflare Worker
│   ├── .dev.vars.example                   Gabarit de variables locales
│   ├── index.js                            Router : une route par commande
│   ├── simbrief.js                         Appel + parsing de l'API SimBrief
│   ├── metar.js                            Appel + parsing de l'API METAR (aviationweather.gov)
│   ├── vatsim.js                           Recherche un pilote sur le flux public VATSIM
│   ├── ivao.js                             Recherche un pilote sur le flux public IVAO (Whazzup)
│   ├── eta.js                              Calcule et formate l'ETA (!eta)
│   ├── announcements.js                    Annonces modifiées depuis le dashboard en ligne (sans bot)
│   ├── github-app.js                       Accès à l'API GitHub via une GitHub App (jetons renouvelés seuls)
│   └── commands.js                         Formatage du texte renvoyé par chaque commande
├── ui/
│   ├── vite.config.js                      Config Vite (root fixé sur ce dossier, port 5183)
│   ├── .env.example                        Gabarit de variables locales
│   ├── index.html
│   └── src/                                Dashboard (Vue + SCSS), même design que l'admin du site
│       ├── App.vue                         Barre latérale + pages (Vol / Sons / Annonces), page dans l'ancre de l'URL
│       ├── components/
│       │   ├── AdminIcon.vue               Icônes SVG au trait (même jeu que l'admin du site)
│       │   ├── VolPanel.vue                Page Vol : preview des commandes SimBrief
│       │   ├── SoundsPanel.vue             Page Sons : liste + ajout de sons
│       │   └── AnnouncementsPanel.vue      Page Annonces : liste + ajout de messages
│       ├── fonts/Inter-Variable.woff2      Police Inter
│       ├── img/
│       │   ├── logo.webp                   Logo Skyflyer Aviation (barre latérale)
│       │   └── admin-bg.webp               Capture de vol en fond
│       ├── js/
│       │   ├── api.js                      Appels au Worker et au bot
│       │   ├── github-announcements.js     Annonces modifiées via le Worker (sans bot)
│       │   └── use-admin-nav.js            Page affichée, synchronisée avec l'ancre de l'URL
│       ├── overlay/                        Overlay sons (Browser Source OBS)
│       └── scss/
│           ├── style.scss                  Point d'entrée : @use des partiels ci-dessous
│           ├── _base.scss                  Variables CSS (thème sombre), police, reset, fond
│           ├── _layout.scss                Barre latérale, barre du haut, page, bandeaux
│           ├── _components.scss            Cartes, badges, boutons
│           ├── _forms.scss                 Champs, colonnes, sélecteur, étapes
│           ├── _chips.scss                 Pastilles (commandes son)
│           ├── _dropzone.scss              Zone de dépôt de fichier
│           ├── _vol.scss                   Cartes de commandes, données brutes
│           ├── _sounds.scss                Page Sons
│           └── _announcements.scss         Liste des messages d'annonce
└── bot/
    ├── .env.example                        Gabarit de variables locales
    ├── announcements.example.json          Gabarit (la vraie liste : announcements.json, commitée)
    ├── src/
    │   ├── get-token.js                    Génère le token OAuth (Device Code Flow Twitch)
    │   ├── index.js                        Connexion Twitch + boucle de commandes
    │   ├── worker-commands.js              Relaie !vol/!appareil/!plandevol/!meteo/!eta vers le Worker
    │   ├── load-commands.js                Scanne bot/sounds/ pour construire les commandes son
    │   ├── commands-store.js               État partagé, rechargeable sans redémarrer le bot
    │   ├── announcements-store.js          Lecture/écriture de bot/announcements.json
    │   ├── announce-schedule.js            Échéance + statut live, partagés avec server.js
    │   ├── permissions.js                  Viewer / subscriber / moderator
    │   ├── server.js                       WebSocket + fichiers statiques + API sons/annonces (Bun natif)
    │   ├── sound-player.js                 Joue les sons nativement sur la machine du bot (afplay/Windows)
    │   ├── twitch-auth.js                  Rafraîchit l'access token Twitch (expire au bout de 4h)
    │   └── live-status.js                  Sonde l'API Helix pour savoir si le stream est en direct
    ├── overlay/                            Browser Source OBS optionnelle (overlay visuel futur, pas requise pour l'audio)
    └── sounds/                             Fichiers audio, un dossier par rôle (commités, publiés sur GitHub Pages)
        ├── all/                            Accessible à tous
        ├── sub/                            Subs + modos + streamer
        └── modo/                           Modos + streamer
```

Le Worker interroge SimBrief + aviationweather.gov et expose un texte
par commande (ex: `/plandevol`). C'est une brique indépendante, testable
seule via curl/navigateur.

Le bot (`bot/`) est un bot Twitch 100% custom (`tmi.js`) qui gère tout côté
chat : il relaie `!vol`/`!appareil`/`!plandevol`/`!meteo`/`!eta` vers le Worker et poste la
réponse dans le chat, et quand quelqu'un tape une commande son autorisée pour
son rôle, il joue le fichier directement sur la machine qui fait tourner le
bot (celle du live, sous Windows), sans passer par un navigateur : OBS le
capte comme n'importe quel autre son via sa source "Audio de bureau", déjà
présente sur la plupart des setups. Aucune Browser Source à ajouter dans OBS
pour que le son sorte. Pas besoin de StreamElements ou d'un autre bot tiers :
tout passe par `bun run dev` / `bun run bot`.

## <img src="docs/banners/prerequis.png" alt="Prérequis : Node 22+" height="28" />

Wrangler exige Node 22+, et [Bun](https://bun.sh) pour tout le reste.

**macOS/Linux** : si tu as [nvm](https://github.com/nvm-sh/nvm), `nvm install 22`
suffit (le `.nvmrc` du projet indique 22). Tous les scripts (`bun run
dev:worker`, `bun run build:ui`, etc.) passent par `scripts/run-with-node22.mjs`,
qui bascule automatiquement sur Node 22 via nvm avant de lancer la vraie
commande, pas besoin de faire `nvm use` toi-même.

**Windows** : installe directement une version récente de Node
([nodejs.org](https://nodejs.org)) — sur une machine sans autre Node installé,
pas besoin de nvm/gestionnaire de version, ça marche directement. Le même
`scripts/run-with-node22.mjs` détecte que le Node du PATH est déjà en 22+ et
lance la commande sans rien basculer.

⚠️ Ne pas contourner ça en forçant `wrangler` à tourner sous le runtime de Bun
(ex: un `bunfig.toml` avec `[run] bun = true`) : testé, ça fait planter le
serveur local en silence : il accepte la connexion mais ne répond jamais à
aucune requête, même une route qui ne fait aucun appel externe. Un vrai
Node 22+ est la seule solution fiable trouvée.

## <img src="docs/banners/installation.png" alt="Installation" height="28" />

```bash
bun install
```

## <img src="docs/banners/simbrief.png" alt="Configurer SimBrief" height="28" />

```bash
cp worker/.dev.vars.example worker/.dev.vars
# éditer worker/.dev.vars et renseigner SIMBRIEF_USERNAME (ton userid SimBrief, ex: 57166)
```

`.dev.vars` n'est jamais commité (voir `.gitignore`). Le Worker détecte
automatiquement si c'est un `userid` numérique ou un `username` texte.

Tant qu'aucun plan de vol n'a été généré sur simbrief.com (bouton "Generate
Flight Plan"), les commandes renverront `Erreur : No flight plan on file for
the specified user`, c'est normal, pas un bug.

Pour `!eta` (facultatif) : renseigne aussi `VATSIM_CID` et/ou `IVAO_VID` dans
`worker/.dev.vars` (ton identifiant numérique de compte, pas ton callsign,
visible sur my.vatsim.net / ton profil ivao.aero). Laisse le champ vide si tu
ne voles pas sur ce réseau, `!eta` ignorera simplement celui qui manque.

## <img src="docs/banners/dev.png" alt="Développement local" height="28" />

```bash
bun run dev
```

Lance le Worker (`http://localhost:8787`), le dashboard (`http://localhost:5183`,
s'ouvre automatiquement) et le bot en parallèle dans un seul terminal, logs
préfixés `[worker]`/`[ui]`/`[bot]`. Ctrl+C arrête les trois.

Besoin de les lancer séparément (ex: pour ne voir que les logs de l'un) :

```bash
bun run dev:worker   # http://localhost:8787
bun run dev:ui        # http://localhost:5183
```

**Bouton Stream Deck** : dans l'appli Stream Deck, ajoute une action
**Système → Ouvrir**, choisis le fichier correspondant à ton OS comme cible.

- **Windows** : `scripts/streamdeck-start.bat`
- **macOS** : `scripts/streamdeck-start.command` (le premier lancement,
  Gatekeeper affiche une fois une confirmation de sécurité avant d'exécuter le
  script ; les suivants se font directement au clic sur le bouton)

Les deux ouvrent une fenêtre et lancent `bun run dev` dedans, à laisser
ouverte pour voir les logs / faire Ctrl+C.

Le dashboard a trois onglets :

- **Vol** : appelle `http://localhost:8787/api/preview` (Worker) et affiche
  pour chaque commande le texte tel qu'il apparaîtrait dans le chat, un badge
  OK/Erreur, et le JSON brut SimBrief. Le point de contrôle avant chaque live.
- **Sons** : appelle `http://localhost:4242/api/sounds` (bot, voir plus bas),
  liste les sons par rôle et permet d'en ajouter un (glisser-déposer ou
  parcourir, nom de commande, rôle ALL/SUB/MODO) sans toucher au système de
  fichiers à la main. Nécessite `bun run bot` lancé en parallèle.
- **Annonces** : appelle `http://localhost:4242/api/announcements`, liste les
  messages qui tournent en boucle dans le chat (voir plus bas) et permet d'en
  ajouter/supprimer directement, sans toucher au code. Nécessite aussi
  `bun run bot`.

URLs configurables via `ui/.env.local` (voir `ui/.env.example`).

On peut aussi vérifier une route directement, sans le dashboard :
`http://localhost:8787/plandevol`.

## <img src="docs/banners/bot-twitch.png" alt="Bot Twitch custom" height="28" />

### 1. Créer une appli Twitch (une fois)

Le générateur historique twitchapps.com/tmi est mort. On utilise le flow
officiel de Twitch (Device Code Flow), zéro service tiers :

1. [dev.twitch.tv/console/apps/create](https://dev.twitch.tv/console/apps/create)
2. Name : ce que tu veux (ex: `stream-inflight-command-bot`)
3. OAuth Redirect URLs : `http://localhost` (placeholder, pas utilisé par ce flow)
4. Category : `Chat Bot`
5. Client Type : `Public`
6. Create → copie le **Client ID** généré

### 2. Configurer

```bash
cp bot/.env.example bot/.env
# éditer bot/.env : renseigner TWITCH_CLIENT_ID, TWITCH_BOT_USERNAME, TWITCH_CHANNEL
```

### 3. Générer le token OAuth

```bash
bun run bot:token
```

Ouvre la page affichée, connecte-toi avec le compte qui doit parler dans le
chat (ton propre compte marche très bien pour commencer), autorise
l'application. Le script enregistre directement `TWITCH_OAUTH_TOKEN` et
`TWITCH_REFRESH_TOKEN` dans `bot/.env`, rien à copier-coller. Le bot se
rafraîchit ensuite tout seul (`bot/src/twitch-auth.js`, l'access token
n'est valable que 4h côté Twitch) : cette commande ne devrait plus être
nécessaire ensuite, sauf si le bot reste éteint plus de 30 jours d'affilée.
Révocable à tout moment depuis
[twitch.tv/settings/connections](https://www.twitch.tv/settings/connections).

`bot/.env` n'est jamais commité (ni `TWITCH_CLIENT_ID`, ni les tokens).

### 4. Ajouter des sons et des commandes

**Depuis le dashboard** (le plus simple) : `bun run bot` + `bun run dev:ui`,
onglet **Sons** → glisse un fichier audio, donne un nom de commande, choisit
ALL/SUB/MODO, "Ajouter". Le fichier est déposé au bon endroit et le bot
recharge ses commandes immédiatement, sans redémarrage.

**À la main** : dépose un `.mp3`/`.wav`/`.ogg` directement dans un des trois
dossiers (commités et publiés avec le site, attention aux droits d'auteur), le nom du
fichier devient la commande :

```
bot/sounds/all/!boom.mp3         → !boom, utilisable par tous
bot/sounds/sub/!airhorn.mp3      → !airhorn, subs + modos + streamer
bot/sounds/modo/!alert.mp3       → !alert, modos + streamer
```

Dans les deux cas : pas besoin de toucher au code pour ajouter, retirer, ou
changer le rôle d'un son (déplace juste le fichier dans un autre dossier : le
bot les redétecte au prochain démarrage, ou immédiatement si ajouté via le
dashboard). Un viewer qui tape une commande au-dessus de son rôle reçoit un
message du bot lui expliquant qu'il n'a pas la permission ; rien ne se joue.

**Cooldown** : un seul son peut jouer toutes les 10 secondes, tous viewers et
toutes commandes confondus (évite le chaos audio en cas de spam). Les
commandes bloquées par le cooldown sont ignorées silencieusement, pas de
message dans le chat. Modérateurs et streamer y échappent toujours. Réglable
dans `bot/src/index.js` (`SOUND_COOLDOWN_MS`).

### 5. Lancer le bot

```bash
bun run bot
```

Affiche `Overlay sons dispo sur http://localhost:4242` une fois connecté au
chat.

`bun run bot` passe par `scripts/bot-watchdog.mjs` : si le bot plante (token
Twitch expiré, coupure réseau...), il redémarre automatiquement avec un délai
croissant (5s, 10s, 20s... jusqu'à 60s max) plutôt que de rester éteint en
silence jusqu'à ce qu'on s'en rende compte en plein live. Un token expiré fera
quand même planter chaque tentative jusqu'à en régénérer un nouveau
(`bun run bot:token`), mais le bot repart tout seul dès que c'est fait, sans
redémarrage manuel. Pour lancer le bot une seule fois sans surveillance (utile
en debug) : `bun run bot:once`.

### 6. Lecture du son dans OBS

Rien à ajouter dans OBS : le bot joue chaque son directement sur la machine
du live (`afplay` sous macOS en dev, lecteur natif Windows Media Foundation
sous Windows en live, voir `bot/src/sound-player.js`), donc ça ressort par
défaut sur la source "Audio de bureau" d'OBS comme n'importe quel autre son
de l'OS. Vérifie juste que cette source n'est pas mute/exclue dans le mixeur
audio d'OBS.

`bot/overlay/` (Browser Source `http://localhost:4242`, fond transparent)
reste disponible si tu veux un jour un overlay visuel synchronisé sur les
sons (il reçoit toujours l'événement en WebSocket), mais n'est plus requis
pour l'audio.

### 7. Commandes de vol (!vol, !appareil, !plandevol, !meteo, !eta)

Le bot relaie automatiquement ces commandes vers le Worker et poste sa
réponse dans le chat, aucune config supplémentaire si le Worker tourne en
local (`bun run dev:worker`, ou `bun run dev` qui lance tout ensemble) :
`bot/.env` pointe par défaut sur `WORKER_URL=http://localhost:8787`. Une fois
le Worker déployé sur Cloudflare, change cette valeur pour l'URL publique du
Worker afin que le bot fonctionne même quand ta machine ne tourne que le bot.

`!eta` cherche ta session en direct, d'abord sur IVAO (distance restante
fournie par leur API, pas de calcul à faire), puis sur VATSIM (distance
calculée nous-mêmes entre ta position live et les coordonnées de destination
du plan SimBrief) si IVAO ne te trouve pas. Si tu n'es connecté sur aucun des
deux, le bot répond simplement que tu n'es pas en vol.

Teste en tapant une des commandes dans ton propre chat (sur ta chaîne, en tant
que streamer tu passes toujours en `moderator`).

### 8. Messages d'annonce automatiques

Le bot envoie un message dans le chat toutes les `ANNOUNCE_INTERVAL_MINUTES`
(30 par défaut, réglable dans `bot/.env`), en tournant dans la liste des
messages configurés (pas deux fois le même de suite tant qu'il y en a
plusieurs). Rien n'est envoyé si la liste est vide.

Le compte à rebours ne démarre que quand le stream est détecté en direct
(`bot/src/live-status.js` sonde l'API Helix `/streams` toutes les 60s) : pas
d'annonces qui partent tout seules dans le chat pendant que tu prépares le
live avant d'être visible sur Twitch. Dès que le live est détecté, le
minutage repart de zéro ; s'il s'arrête, le compte à rebours se met en pause
et reprend à zéro à la prochaine détection.

**Depuis le dashboard** : onglet **Annonces** → tape un message, "Ajouter".
Suppression en un clic sur le ✕. Pas de redémarrage du bot nécessaire, la
liste est relue à chaque envoi programmé.

Un compte à rebours affiche le temps avant le prochain envoi programmé (visible
uniquement en live) et un statut 🔴/⚫ indique si tu es détecté en direct. Le
bouton **"Tester maintenant"** envoie tout de suite le prochain message de la
rotation dans le vrai chat, à tout moment (live ou pas), sans décaler le
minutage des envois automatiques.
Pratique pour vérifier le rendu sans attendre 30 minutes.

Les messages sont stockés dans `bot/announcements.json`, commité : c'est la
même liste qu'utilise l'envoi par GitHub Actions (section 10). Pense à
commiter après une modification depuis le dashboard local. Si `TOKEN_STORE_PATH` est défini, ils vont à côté (ex :
`/data/announcements.json`) ; `ANNOUNCEMENTS_STORE_PATH` permet de choisir un
autre emplacement.

### 9. Sons sans bot : overlay GitHub Pages

Sans bot hébergé, les commandes son marchent
quand même grâce à `ui/overlay.html`, publié sur GitHub Pages avec le
dashboard. Cette page lit le chat Twitch en anonyme (connexion IRC
`justinfan`, sans token ni secret) et joue elle-même les sons, publiés avec
le site.

**Mise en place (une fois)** : dans OBS, ajoute une Browser Source avec
l'URL `https://upfrontend.github.io/stream-inflight-command/overlay.html?channel=skyflyeraviation`
(aussi copiable depuis l'onglet **Sons** du dashboard en ligne). Coche
"Contrôler l'audio via OBS" si tu veux un fader dédié dans le mixeur.

Réglages facultatifs dans l'URL : `&volume=80` (0-100), `&cooldown=10`
(secondes, modos exemptés).

**Activer / couper les sons pendant le live** : un modo ou le streamer tape
`!sons off` ou `!sons on` dans le chat. L'état est mémorisé par la source OBS,
même après un redémarrage.

**Ajouter un son** : dépose le fichier sur GitHub dans `bot/sounds/all/`,
`sub/` ou `modo/`, nommé comme la commande (`!boom.mp3`). Les liens
ALL/SUB/MODO de l'onglet **Sons** ouvrent directement la page d'upload du bon
dossier. Le commit déclenche le déploiement GitHub Pages (~1 min), et
l'overlay recharge la liste toutes les 5 min, sans toucher à OBS.

Mêmes règles que le bot : rôles par dossier, cooldown global de 10 s.
Différences : pas de message "tu n'as pas la permission" dans le chat
(l'overlay ne peut que lire), et pas de `!vol`/`!meteo`/... Les annonces
automatiques passent par GitHub Actions (section 10). Ne lance pas
l'overlay et le bot local en même temps, sinon chaque son joue deux fois.

En local, `bun run dev:ui` sert aussi l'overlay sur
`http://localhost:5183/overlay.html?channel=...`. Dans un onglet de
navigateur classique, il faut cliquer une fois pour débloquer l'audio (pas
dans OBS) ; un encart affiche alors la connexion et l'état on/off.

### 10. Annonces sans bot : GitHub Actions

`.github/workflows/announce.yml` tourne toutes les 5 min et lance
`scripts/announce-action.mjs`. Le comportement est le même que le bot : rien
hors live, un message toutes les 30 min après le début du live, en rotation
dans `bot/announcements.json`. L'envoi passe par l'API Twitch avec un token
d'application, qui est régénéré à chaque exécution à partir du Client ID et
du secret. Il n'y a donc aucun token qui expire à gérer.

**Mise en place (une fois)** :

1. Il faut une appli Twitch de type **Confidential** pour avoir un secret. Si
   la tienne est "Public", crée-en une nouvelle sur
   [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps)
   (OAuth Redirect URL : `http://localhost`), puis "Nouveau secret".
2. Sur GitHub, dans Settings → Secrets and variables → Actions, ajoute les
   secrets `TWITCH_CLIENT_ID` et `TWITCH_CLIENT_SECRET`. Facultatif : ajoute
   aussi les variables `TWITCH_CHANNEL` (par défaut `skyflyeraviation`) et
   `ANNOUNCE_INTERVAL_MINUTES` (par défaut `30`).
3. Autorise l'appli à écrire dans ton chat. Connecté avec le compte de la
   chaîne, ouvre ce lien en remplaçant `TON_CLIENT_ID` :
   `https://id.twitch.tv/oauth2/authorize?client_id=TON_CLIENT_ID&redirect_uri=http://localhost&response_type=token&scope=user:write:chat+user:bot+channel:bot`.
   Après avoir accepté, la redirection vers localhost échoue : c'est normal,
   l'autorisation est enregistrée. Si elle manque, les logs de l'Action
   affichent ce lien.
4. Onglet Actions → "Annonces Twitch" → **Run workflow** : le prochain
   message part tout de suite, live ou pas. C'est l'équivalent de "Tester
   maintenant".

**Modifier les messages** : depuis l'onglet **Annonces** du dashboard en
ligne, comme avec le bot (ajouter, modifier, supprimer, "Tester maintenant").
Le dashboard passe par le Worker, qui écrit dans le repo au nom d'une
**GitHub App** : à chaque besoin, il fabrique lui-même un jeton GitHub d'une
heure à partir de la clé privée de l'App. Aucun jeton à recoller, rien
n'expire. Chaque modification est un commit sur `bot/announcements.json`,
prise en compte dès l'envoi suivant. Dans le dashboard, la carte "Se
connecter" demande seulement le mot de passe admin, une fois par navigateur.

**Mise en place de l'App (une fois)** :

1. Sur GitHub, Settings → Developer settings → GitHub Apps → **New GitHub
   App**. Nom libre (ex : `stream-inflight-command-annonces`), Homepage URL :
   l'URL du repo. Décoche **Webhook → Active**. Dans "Repository
   permissions" : **Contents** et **Actions** en "Read and write". "Where can
   this GitHub App be installed?" : **Only on this account**. Crée l'App.
2. Sur la page de l'App, note l'**App ID**, puis "Private keys" → **Generate
   a private key** (un fichier `.pem` est téléchargé).
3. "Install App" (menu de gauche) → Install → **Only select repositories** →
   ce repo.
4. Enregistre les secrets du Worker, puis redéploie-le :

   ```powershell
   bun scripts/run-with-node22.mjs bunx wrangler secret put GITHUB_APP_ID --config worker/wrangler.toml
   Get-Content -Raw chemin\vers\cle.pem | bun scripts/run-with-node22.mjs bunx wrangler secret put GITHUB_APP_PRIVATE_KEY --config worker/wrangler.toml
   bun scripts/run-with-node22.mjs bunx wrangler secret put ADMIN_PASSWORD --config worker/wrangler.toml
   bun run deploy:worker
   ```

   Choisis un mot de passe admin long, car c'est lui qui protège l'écriture
   dans le repo. Une fois le secret enregistré, supprime le `.pem` (tu
   pourras en générer un autre au besoin). Si le repo change de nom,
   modifie `GITHUB_REPO` dans `worker/wrangler.toml`.

L'ancien jeton GitHub "fine-grained" créé pour le dashboard ne sert plus :
tu peux le supprimer dans Settings → Developer settings → Personal access
tokens.

Limites : GitHub ne garantit pas l'heure exacte des tâches planifiées, un
message peut partir avec quelques minutes de retard. Sur un repo public,
GitHub désactive la tâche planifiée après 60 jours sans aucun commit ; il
suffit alors de la réactiver dans l'onglet Actions. Ne fais pas tourner le
bot local en même temps, sinon les annonces partent en double.

## <img src="docs/banners/deploiement.png" alt="Déploiement" height="28" />

```bash
bun scripts/run-with-node22.mjs bunx wrangler login
bun scripts/run-with-node22.mjs bunx wrangler secret put SIMBRIEF_USERNAME --config worker/wrangler.toml
bun run deploy:worker
```

## <img src="docs/banners/routes-worker.png" alt="Routes exposées par le Worker" height="28" />

| Route           | Description                                  |
| ---------------- | --------------------------------------------- |
| `/vol`           | Résumé : FL, durée, carburant                 |
| `/appareil`      | Type d'appareil, immatriculation              |
| `/plandevol`     | Route détaillée : départ/arrivée, route, distance |
| `/meteo`         | METAR brut départ/arrivée (aviationweather.gov) |
| `/eta`           | ETA en direct via IVAO ou VATSIM (whazzup/data feed) |
| `/api/preview`   | JSON structuré : les 5 commandes + données brutes |
| `/api/announcements` | Annonces sans bot (GET, POST, PUT/DELETE `/<id>`, POST `/test`), mot de passe admin requis |

## <img src="docs/banners/routes-bot.png" alt="Routes exposées par le bot" height="28" /> (`http://localhost:4242`)

| Route                | Méthode | Description                                    |
| --------------------- | ------- | ----------------------------------------------- |
| `/`                    | GET     | Overlay visuel optionnel (Browser Source OBS, pas requis pour l'audio) |
| `/ws`                  | N/A     | WebSocket, diffuse les événements "play"        |
| `/sounds/<catégorie>/<fichier>` | GET | Sert un fichier audio                    |
| `/api/sounds`          | GET     | Liste les sons par catégorie (all/sub/modo)     |
| `/api/sounds`          | POST    | Ajoute un son (`category`, `command`, `file` en `multipart/form-data`) |
| `/api/announcements`   | GET     | Liste les messages d'annonce                    |
| `/api/announcements`   | POST    | Ajoute un message (`{ "text": "..." }` en JSON) |
| `/api/announcements/<id>` | DELETE | Supprime un message                          |
| `/api/announcements/schedule` | GET | `{ nextAt, nextId, live }` : timestamp du prochain envoi (`null` hors live), message concerné, statut live |
| `/api/announcements/test` | POST | Envoie tout de suite le prochain message, sans décaler le minutage |

## <img src="docs/banners/limites.png" alt="À vérifier / limites connues" height="28" />

- Lecture audio native (`bot/src/sound-player.js`) : la branche macOS
  (`afplay`) a été testée en conditions réelles. La branche Windows (WPF
  MediaPlayer via PowerShell) s'appuie sur une technique connue mais n'a pas
  pu être testée faute de machine Windows disponible ici, à vérifier sur la
  machine du live avant de compter dessus en direct.
- Détection du live (`bot/src/live-status.js`) : la détection "hors live" a
  été vérifiée en conditions réelles (Helix `/streams` répond correctement
  avec le token du bot). Le passage "hors live → en live" (démarrage effectif
  des annonces automatiques) n'a pas pu être testé faute de stream en cours
  au moment du développement, à confirmer au prochain live.
- Les champs SimBrief (`worker/simbrief.js`) ont été vérifiés contre un appel
  réel (`userid=57166`, sept. 2026) : `origin.icao_code`, `aircraft.icaocode`,
  `fuel.plan_ramp`, etc. sont corrects pour un plan de vol renseigné. Les
  champs qui n'apparaissent que dans certains types de plans (ex: `fuel.units`)
  restent à confirmer via le panneau "données brutes" du dashboard une fois
  un vrai plan généré.
- Le plan planifié (SimBrief) peut différer de l'appareil réellement chargé
  dans le sim à l'instant T ; lire l'état réel de MSFS nécessiterait SimConnect
  en local, hors scope ici.
- Pas de cache pour l'instant : chaque appel de commande refait un fetch vers
  SimBrief/METAR. Si besoin plus tard, Cache API ou Workers KV (gratuits dans
  des limites larges) permettront de limiter les appels.
- Plan gratuit Cloudflare Workers : 100 000 requêtes/jour, largement suffisant
  pour ce volume d'usage.
- Le token OAuth Twitch (`bot/.env`) n'est pas rafraîchi automatiquement et
  finit par expirer (aucune logique de `refresh_token` implémentée). Le bot
  plante alors avec `Login authentication failed` ; `scripts/bot-watchdog.mjs`
  continue de retenter en arrière-plan, mais il faut régénérer un nouveau
  token (`bun run bot:token`) pour que ça reparte.
