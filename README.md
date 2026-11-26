# ⏱ Clocktime

Time tracker personnel (alternative à Toggl) : un clic sur ▶ démarre le chrono, puis tu peux renseigner à tout moment
**titre, description, URL, tags et projet**. Vue calendrier, onglet Tâches (temps cumulé par tâche sur toutes les sessions, avec recherche), rapports, export CSV, import de l'historique Toggl (CSV).

Stack : Node.js (Fastify) · React (Vite, Mantine, FullCalendar) · MySQL 8 · Docker Compose · Caddy (HTTPS).

## Tester en local (Docker)

```bash
docker compose -f docker-compose.local.yml up --build
```
Puis ouvre http://localhost:3000 — identifiants : `admin@clocktime.local` / `admin1234`.

## Déployer sur le VPS (Ubuntu)

1. Pointe un sous-domaine (ex. `clocktime.mondomaine.fr`) vers l'IP du VPS (enregistrement DNS A).
2. Installe Docker si besoin : `curl -fsSL https://get.docker.com | sh`
3. Copie le projet sur le VPS (`git clone` ou `scp`), puis :
   ```bash
   cp .env.example .env && nano .env     # domaine, mots de passe, JWT_SECRET (openssl rand -hex 32)
   docker compose up -d --build
   ```
4. Ouvre `https://ton-domaine` : Caddy obtient le certificat HTTPS automatiquement (ports 80/443 ouverts).

Le compte est créé au premier démarrage à partir de `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
Pour changer le mot de passe : modifie `.env` puis `docker compose up -d`.

**Mise à jour** : `git pull && docker compose up -d --build`

**Sauvegarde de la base** :
```bash
docker compose exec db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" clocktime' > backup-$(date +%F).sql
```

## Rappel Telegram (chrono oublié)

Si un chrono tourne depuis trop longtemps, Clocktime envoie un message sur Telegram.
1. Crée un bot avec [@BotFather](https://t.me/BotFather) et récupère son token.
2. Ajoute le bot à ton canal ou groupe (comme administrateur pour un canal).
3. Récupère l'identifiant du chat (pour un canal : `@nom_du_canal` ou un nombre du type `-100…`).
4. Dans `.env` : `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, et au besoin `REMINDER_AFTER_HOURS` (défaut 3) / `REMINDER_REPEAT_HOURS` (défaut 2, `0` = un seul rappel).
5. Relance (`docker compose up -d`), puis Réglages → « Envoyer un message de test ».

Sans token, la fonctionnalité est simplement désactivée. Ne commite jamais ton `.env`.

## Facturation (facultative)

- Un **taux horaire** peut être défini sur un projet (Réglages) et surchargé sur chaque tâche (champ « Taux horaire »).
- Sans taux (ex. projets facturés à la journée), le temps n'est pas facturé.
- L'onglet **Facturation** calcule le montant par client / projet / tâche entre deux dates, avec export CSV.
- Si tu as oublié de lancer un chrono : bouton ▾ à côté de ▶ (« il y a 15 min… ») ou, chrono en cours, champ « Début du chrono ».
- Les colonnes sont ajoutées automatiquement au démarrage sur une base existante.

## Sauvegardes (cron)

`scripts/backup.sh` fait un `mysqldump` compressé de la base dans `~/backups/clocktime/` (hors du dépôt, droits 600) et supprime les sauvegardes de plus de 14 jours. Les identifiants restent dans le conteneur MySQL : rien de sensible dans le script. En cas d'échec, un message Telegram est envoyé si le rappel Telegram est configuré.

```bash
chmod +x scripts/*.sh
./scripts/backup.sh                       # test manuel
crontab -e                                # puis ajouter, par exemple tous les jours à 3h30 :
30 3 * * * /var/www/clocktime/scripts/backup.sh >> /var/log/clocktime-backup.log 2>&1
```

Variables facultatives : `COMPOSE_FILE` (défaut `docker-compose.apache.yml`), `BACKUP_DIR`, `KEEP_DAYS`.
Une sauvegarde qui reste sur le même serveur ne protège pas d'une perte du VPS : copie-la de temps en temps ailleurs (`scp`, `rsync` ou un stockage objet).

Restaurer (remplace la base actuelle) :

```bash
./scripts/restore.sh ~/backups/clocktime/clocktime_AAAA-MM-JJ_HHMMSS.sql.gz
```

## Importer Toggl

Toggl Track → Reports → **Detailed** → période « All time » → Export → **CSV**.
Dans Clocktime : Réglages → Importer depuis Toggl. Choisis le fuseau horaire de ton compte Toggl (par défaut celui du navigateur).
Les projets, clients, tags et la description (→ titre) sont repris. Réimporter le même fichier ne crée pas de doublons.
(Toggl limite parfois l'export à un an à la fois : importe plusieurs fichiers si besoin.)

## Développement

```bash
# base MySQL de dev
docker run -d --name clocktime-db -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=clocktime \
  -e MYSQL_USER=clocktime -e MYSQL_PASSWORD=clocktime mysql:8.4
cp .env.example .env   # DB_HOST=127.0.0.1, DB_PASSWORD=clocktime, ADMIN_*, COOKIE_SECURE=false
cd server && npm install && npm run dev      # API sur :3000
cd client && npm install && npm run dev      # front sur :5173 (proxy /api)
```
