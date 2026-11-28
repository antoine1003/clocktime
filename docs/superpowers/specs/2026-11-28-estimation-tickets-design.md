# Estimation des tickets — design

## Intention
Savoir si je tiens mes estimations : par ticket (« estimé 2 h, fait en 1 h ») et en cumul sur une période (« 50 h estimées, 60 h passées ce mois-ci → souci »).
Un ticket = toutes les sessions de même titre + même projet (c'est déjà ainsi que l'écran Tâches regroupe). L'estimation vaut pour le ticket entier, quel que soit le nombre de sessions/jours.

## Approches envisagées
1. **Table à part `task_estimates` (titre, projet) → heures** — retenue. Une seule valeur par ticket, partagée par toutes les sessions passées et futures.
2. Colonne recopiée sur chaque session — écartée : copies à synchroniser, risque d'incohérence.
3. Vraie table `tasks` liée aux sessions — écartée : refonte de toute l'appli, disproportionnée.

## Décisions validées
- Stockage : approche 1.
- Rattachement à une période : un ticket compte dans la période de **sa dernière session**, avec **tout son temps** (toutes sessions confondues). Un ticket en cours peut glisser au mois suivant si on y retravaille.

## Design
**Base** — table `task_estimates` : `title VARCHAR(255)`, `project_id INT UNSIGNED NOT NULL DEFAULT 0` (0 = sans projet, pas de clé étrangère pour que la clé unique fonctionne), `hours DECIMAL(6,2)`, clé unique `(title, project_id)`. Même collation que `entries.title` → titres comparés sans casse, comme le regroupement actuel.

**API**
- `PUT /tasks/estimate` `{ title, projectId, hours }` ; `hours` vide/null = supprime l'estimation. Entre 0 et 9999.
- `GET /tasks` renvoie `estimateHours` par ticket ; tri possible par estimation et par écart ; les totaux renvoient aussi `estimatedSeconds` et `estimatedSpentSeconds` (temps passé sur les seuls tickets estimés).
- Filtre de période : `from` / `to` portent désormais sur la **dernière session** du ticket (`HAVING MAX(start_time)`), et le temps affiché est le temps total du ticket.

**Écran Tâches**
- Colonne « Estimation » : clic → petit champ en heures (pas de 0,25), Entrée pour valider, vide pour effacer. Ticket sans estimation : « — » cliquable.
- Colonne « Écart » : `+20 %` rouge si dépassement, vert si en dessous ou égal ; rien sans estimation.
- Bandeau du haut : `Estimé 50 h · Passé 60 h · +20 %` (sur les tickets estimés du filtre).
- Filtre période : ajout de « Ce mois-ci » et « Mois dernier ».

## Non-objectifs
- Renommer un ticket (ou changer son projet) ne transporte pas l'estimation : elle reste sur l'ancien nom.
- Facturation et Rapports inchangés (ils restent basés sur les sessions de la période).

## Mes choix (à vérifier)
- Le changement de règle de période s'applique à tout l'écran Tâches (pas seulement au bilan d'estimation), pour que les chiffres d'une ligne et du bandeau restent cohérents.
- Saisie en heures décimales (1,5 = 1 h 30).
