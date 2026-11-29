# AI assistant (MCP)

[English](ai-mcp.md) · [Français](../fr/ai-mcp.md)

Lattice ships a small local [MCP](https://modelcontextprotocol.io) server. Plugged into Claude Desktop, Claude Code or any MCP client, it lets the AI read your timetable and Notion tasks, **plan sessions** (e.g. revision before an exam) and **track** what was done or missed.

Planned sessions are custom calendar slots: edit, move, delete or tick “Séance faite” in the app like any other slot; the AI sees your changes on its next call. The app refreshes by itself when the AI writes.

## Install

1. Build the server: `npm run build:mcp` (part of `npm run build`) → `dist-mcp/lattice-mcp.cjs`. Installed app: `resources\mcp\lattice-mcp.cjs` in the Lattice folder.
2. Claude Desktop → **Settings → Developer → Edit config** (`%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "lattice": {
      "command": "node",
      "args": ["C:\path\to\windows-widgets\dist-mcp\lattice-mcp.cjs"]
    }
  }
}
```

Without Node, use the Lattice exe as the runtime: `"command": "C:\…\Lattice\Lattice.exe"`, same `args` (`resources\mcp\…` path), plus `"env": { "ELECTRON_RUN_AS_NODE": "1" }`.

3. Claude Code: `claude mcp add lattice -s user -- node C:\path\to\dist-mcp\lattice-mcp.cjs`

The server reads `%APPDATA%\lattice-desk` (Notion config, ADE cache, slots); override with `LATTICE_DATA_DIR`. ADE courses come from the app’s cache, so run the app now and then to keep it fresh.

## Tools

| Tool | Purpose |
| --- | --- |
| `agenda` | Courses + slots over a range; `free: true` adds free time (`dayStart` / `dayEnd`, `minFree`) |
| `tasks` | Notion tasks (text, date filters, `all` includes done) |
| `save_slots` | Create / edit / delete many slots in one call (`kind: "REV"`, `note`, `task`, `done`) |
| `save_tasks` | Create / edit Notion tasks (title, date, done, tag, importance, urgency, description, hours) |
| `progress` | REV session tracking per task: done, missed, upcoming, Notion hours |

Outputs are deliberately terse (one line per item, short ids `[abc123]` for slots and `t:1a2b3c4d` for tasks) to keep token use low.

An ADE course deleted by the AI is only hidden (**Rétablir ADE** in the editor restores it).
