// Lokaler Speicher: eine flache Map id → { data, ms, deleted, dirty }.
// Jeder Eintrag wird einzeln synchronisiert. So überschreiben sich iPhone und Mac nicht
// gegenseitig, wenn auf beiden Geräten etwas anderes geändert wurde.
const KEY = 'abi-app-v1';
let items = {};
try { items = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* leer starten */ }

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);

function commit(local) {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((fn) => fn(local));
}

export const get = (id) => (items[id] && !items[id].deleted ? items[id].data : null);
export const list = (prefix) => Object.keys(items)
  .filter((id) => id.startsWith(prefix) && !items[id].deleted)
  .map((id) => ({ id, ...items[id].data }));

// Immer größer als der alte Stempel, auch wenn die Uhr eines Geräts nachgeht.
const stamp = (id) => Math.max(Date.now(), (items[id]?.ms ?? 0) + 1);

export function set(id, data) {
  items[id] = { data, ms: stamp(id), dirty: true };
  commit(true);
}
export function remove(id) {
  if (!items[id]) return;
  items[id] = { data: null, ms: stamp(id), deleted: true, dirty: true };
  commit(true);
}

export const exportData = () =>
  Object.fromEntries(Object.entries(items).filter(([, i]) => !i.deleted).map(([id, i]) => [id, i.data]));

const points = (d) => Number.isInteger(d?.v) && d.v >= 0 && d.v <= 15;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
function valid(id, d) {
  if (/^grade:\w+:[1-4]$/.test(id) || /^exam:\w+$/.test(id)) return points(d);
  return /^event:[\w-]+$/.test(id) && isDate(d?.date) && typeof d.title === 'string';
}
export function importData(obj) {
  const entries = Object.entries(obj ?? {});
  if (!entries.length || !entries.every(([id, d]) => valid(id, d))) throw new Error('Unbekanntes Dateiformat');
  for (const [id, data] of entries) items[id] = { data, ms: stamp(id), dirty: true };
  commit(true);
  return entries.length;
}

// --- Schnittstelle für sync.js ---
export const dirtyRows = () => Object.entries(items).filter(([, i]) => i.dirty)
  .map(([id, i]) => ({ id, data: i.data, updated_ms: i.ms, deleted: !!i.deleted }));

export function mergeRemote(rows) {
  let changed = false;
  for (const r of rows) {
    if (items[r.id] && items[r.id].ms >= r.updated_ms) continue;
    items[r.id] = { data: r.data, ms: r.updated_ms, deleted: r.deleted };
    changed = true;
  }
  if (changed) commit(false);
}
export function markClean(rows) {
  // Nur abhaken, wenn der Eintrag während des Hochladens nicht erneut geändert wurde.
  for (const r of rows) if (items[r.id]?.ms === r.updated_ms) delete items[r.id].dirty;
  commit(false);
}
