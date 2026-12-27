// Abgleich mit Supabase. Ohne Eintrag in config.js bleibt die App rein lokal.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import * as store from './store.js';

const TABLE = 'abi_items';
const configured = Boolean(SUPABASE_URL && SUPABASE_KEY && window.supabase);
const client = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

export const status = { configured, user: null, state: configured ? 'out' : 'local', error: '' };
let notify = () => {};
let running = null;
let again = false;
let timer;

function update(state, error = '') {
  Object.assign(status, { state, error });
  notify();
}

async function run() {
  update('busy');
  try {
    // Erst holen, dann senden: ein neuerer Stand vom anderen Gerät gewinnt.
    const pulled = await client.from(TABLE).select('id,data,updated_ms,deleted');
    if (pulled.error) throw pulled.error;
    store.mergeRemote(pulled.data);
    const rows = store.dirtyRows();
    if (rows.length) {
      const pushed = await client.from(TABLE).upsert(rows, { onConflict: 'user_id,id' });
      if (pushed.error) throw pushed.error;
      store.markClean(rows);
    }
    update('ok');
  } catch (e) {
    update(navigator.onLine ? 'error' : 'offline', e.message);
  }
}

export async function sync() {
  if (!status.user) return;
  if (running) { again = true; return running; }
  running = run();
  await running;
  running = null;
  if (again) { again = false; await sync(); }
}

export function init(onStatus) {
  notify = onStatus;
  if (!client) return;
  client.auth.onAuthStateChange((_event, session) => {
    const before = status.user;
    status.user = session?.user?.email ?? null;
    if (!status.user) update('out');
    // setTimeout, weil supabase-js in diesem Callback keine eigenen Aufrufe verträgt.
    else if (!before) setTimeout(sync);
  });
  store.onChange((local) => {
    if (!local) return;
    clearTimeout(timer);
    timer = setTimeout(sync, 800);
  });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => document.hidden || sync());
}

export async function login(email, password) {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
export const logout = () => client.auth.signOut({ scope: 'local' });
