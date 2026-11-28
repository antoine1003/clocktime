# Estimation des tickets — plan d'implémentation

**Objectif :** estimation en heures par ticket (titre + projet), comparée au temps passé, par ticket et en cumul sur la période.
**Spec :** `docs/superpowers/specs/2026-11-28-estimation-tickets-design.md`
**Exécution :** native, dans la session. Pas de suite de tests dans le projet → vérification via `docker compose -f docker-compose.local.yml up --build` et l'écran Tâches.

## Tâche 1 — Base + API (`server/src/db.js`, `server/src/entries.js`)
- `db.js` : `CREATE TABLE IF NOT EXISTS task_estimates (title VARCHAR(255) NOT NULL, project_id INT UNSIGNED NOT NULL DEFAULT 0, hours DECIMAL(6,2) NOT NULL, updated_at DATETIME …, PRIMARY KEY (title, project_id))`.
- `PUT /tasks/estimate` `{ title, projectId, hours }` : `hours` null/'' → DELETE ; sinon 0 < h ≤ 9999 (arrondi 0,01), `INSERT … ON DUPLICATE KEY UPDATE`. Titre vide refusé.
- `GET /tasks` : `LEFT JOIN task_estimates te ON te.title = e.title AND te.project_id = COALESCE(e.project_id, 0)`, `MAX(te.hours) AS estimate_hours` ; filtre période déplacé en `HAVING MAX(e.start_time) >= ? [AND < ?]` (ajout de `to`) ; tris `estimate` et `variance` (`total_seconds / (estimate_hours*3600)`, NULL en dernier) ; item `estimateHours: number|null` ; totaux `estimatedSeconds`, `estimatedSpentSeconds`.

## Tâche 2 — Écran Tâches (`client/src/components/Tasks.jsx`)
- Périodes : ajout `month` « Ce mois-ci » (1er du mois → ∅) et `prev` « Mois dernier » (1er du mois précédent → 1er du mois) ; PERIODS renvoie `[from, to]`.
- Colonne « Estimation » : cellule cliquable (stopPropagation) → `Popover` + `NumberInput` (décimales, pas 0,25, min 0) ; Entrée = PUT puis rechargement ; vide = suppression.
- Colonne « Écart » : `+x %` rouge si > 0, vert sinon ; vide sans estimation.
- Bandeau : `Estimé X · Passé Y (sur tickets estimés) · ±z %` si `estimatedSeconds > 0`.
- `colSpan` des lignes dépliées ajusté.

## Points de vigilance (à vérifier à la main)
1. Ticket sans projet : l'estimation se retrouve bien (project_id 0 ↔ NULL).
2. Casse/espaces du titre : « Fix bug » et « fix bug » regroupés comme aujourd'hui → même estimation (collation ci).
3. Ticket en cours : l'écart évolue avec le chrono.
4. Effacer une estimation la retire du bandeau.
5. Saisie « 1,5 » (virgule) acceptée par le champ.
