// `ctx.db` on the machine of the developer. Not part of the public API, never in the archive of a deployed bot.
import fs from "node:fs";
import path from "node:path";

import { MemoryDatabase } from "./db.mjs";

/**
 * `ctx.db` of a run on THIS machine (`technas run`, `technas chat`): the database of the tests, kept between
 * two runs in `.technas/db.json` (documents, cache, graph) and `.technas/db.sqlite` (`ctx.db.sql`). technas-python
 * reads and writes the same files. `view` is `ctx.db`; `keep()` writes what the run changed.
 */
export function localDatabase(file, person) {
  const folder = path.dirname(file);
  const ready = () => {
    fs.mkdirSync(folder, { recursive: true });
    if (!fs.existsSync(path.join(folder, ".gitignore"))) fs.writeFileSync(path.join(folder, ".gitignore"), "*\n");
  };
  const id = ([label, key]) => `${label}\u0000${key}`;
  const store = { rows: new Map(), keys: new Map(), turns: new Map(), nodes: new Map(), edges: new Map(), sqlite: null, ids: 0, now: null,
    file: () => { ready(); return path.join(folder, "db.sqlite"); } };
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    const rows = Object.entries(kept.documents);
    const ids = Math.max(0, ...rows.flatMap(([, found]) => found.map((row) => parseInt(row.id.slice(8), 16))));
    const nodes = kept.nodes.map(([label, key, props]) => [id([label, key]), { label, key, props }]);
    const edges = kept.edges.map(([s, t, d, props]) => [`${id(s)}\u0001${t}\u0001${id(d)}`, { s: id(s), t, d: id(d), props }]);
    Object.assign(store, { rows: new Map(rows), keys: new Map(Object.entries(kept.cache)), turns: new Map(Object.entries(kept.history ?? {})), nodes: new Map(nodes), edges: new Map(edges), ids });
  } catch { /* nothing kept yet, or a file nobody can read: start empty */ }
  const written = () => JSON.stringify({
    documents: Object.fromEntries([...store.rows].filter(([, rows]) => rows.length)),
    cache: Object.fromEntries(store.keys),
    history: Object.fromEntries(store.turns),
    nodes: [...store.nodes.values()].map(({ label, key, props }) => [label, key, props]),
    edges: [...store.edges.values()].map(({ s, t, d, props }) => [s.split("\u0000"), t, d.split("\u0000"), props]),
  }, null, 2);
  const before = written();
  return {
    view: MemoryDatabase._over(store, person),
    keep() {
      store.sqlite?.close();
      store.sqlite = null;
      const after = written();
      if (after === before) return;
      ready();
      const draft = `${file}.${process.pid}`;
      fs.writeFileSync(draft, `${after}\n`);
      fs.renameSync(draft, file);
    },
  };
}
