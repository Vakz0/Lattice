# Assistant IA (MCP)

[English](../en/ai-mcp.md) · [Français](ai-mcp.md)

Lattice embarque un petit serveur [MCP](https://modelcontextprotocol.io) local. Branché sur Claude Desktop, Claude Code ou tout client MCP, il permet à l’IA de lire ton emploi du temps et tes tâches Notion, de **planifier des séances** (ex. révisions avant une interro) et de **suivre** ce qui a été fait ou manqué.

Les séances créées sont des créneaux perso du calendrier : tu les modifies, déplaces, supprimes ou coches « Séance faite » dans l’app comme les autres, et l’IA voit tes changements au prochain appel. L’app se met à jour toute seule quand l’IA écrit.

## Installer

1. Construire le serveur : `npm run build:mcp` (inclus dans `npm run build`) → `dist-mcp/lattice-mcp.cjs`. Version installée : `resources\mcp\lattice-mcp.cjs` dans le dossier de Lattice.
2. Claude Desktop → **Paramètres → Développeur → Modifier la config** (`%APPDATA%\Claude\claude_desktop_config.json`) :

```json
{
  "mcpServers": {
    "lattice": {
      "command": "node",
      "args": ["C:\chemin\vers\windows-widgets\dist-mcp\lattice-mcp.cjs"]
    }
  }
}
```

Sans Node installé, utiliser l’exe de Lattice comme runtime : `"command": "C:\…\Lattice\Lattice.exe"`, mêmes `args` (chemin `resources\mcp\…`), et `"env": { "ELECTRON_RUN_AS_NODE": "1" }`.

3. Claude Code : `claude mcp add lattice -s user -- node C:\chemin\vers\dist-mcp\lattice-mcp.cjs`

Le serveur lit `%APPDATA%\lattice-desk` (config Notion, cache ADE, créneaux). Autre dossier : variable `LATTICE_DATA_DIR`. Le cours ADE vient du cache de l’app : la lancer de temps en temps pour qu’il reste frais.

## Outils

| Outil | Rôle |
| --- | --- |
| `agenda` | Cours + créneaux sur une période ; `free: true` ajoute les plages libres (bornes `dayStart` / `dayEnd`, durée mini `minFree`) |
| `tasks` | Tâches Notion (filtre texte, dates, `all` pour les terminées) |
| `save_slots` | Créer / modifier / supprimer plusieurs créneaux en un appel (`kind: "REV"`, `note`, `task`, `done`) |
| `save_tasks` | Créer / modifier des tâches Notion (titre, date, fait, tag, importance, urgence, description, heures) |
| `progress` | Suivi des séances REV par tâche : faites, manquées, à venir, heures Notion |

Sorties volontairement compactes (une ligne par élément, ids courts `[abc123]` pour les créneaux et `t:1a2b3c4d` pour les tâches) pour consommer peu de tokens.

## Exemple

> Prévois mes révisions pour l’éval de maths : 1 h 30 par jour max, pas après 21 h, pas le mercredi soir.

L’IA appelle `tasks` (trouve « Eval Math »), `agenda` avec `free: true`, puis un seul `save_slots` avec toutes les séances liées à la tâche. Plus tard : « Qu’est-ce que j’ai raté cette semaine ? Replanifie. » → `progress` puis `save_slots`.

Un cours ADE supprimé par l’IA est seulement masqué (bouton **Rétablir ADE** dans l’éditeur).
