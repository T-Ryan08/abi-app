import * as store from './store.js';
import * as sync from './sync.js';
import {
  SUBJECTS, EXAM_SUBJECTS, forecast, average, needed, minTotal,
  pointsToGrade, formatGrade, formatTenths,
} from './rules.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pts = (x) => x.toFixed(1).replace('.', ',');
const subject = (id) => SUBJECTS.find((s) => s.id === id);
const sheet = $('#sheet');
const MALUS = 2; // Abschlag je offener Prüfung in der vorsichtigen Prognose
const TYPES = { klausur: 'Klausur', vorabi: 'Vorabi', abi: 'Abiprüfung', termin: 'Termin' };

// --- Daten ---------------------------------------------------------------
const readGrades = () => {
  const g = {};
  for (const s of SUBJECTS) for (const h of s.halves) {
    const v = store.get(`grade:${s.id}:${h}`);
    if (v) (g[s.id] ??= {})[h] = v;
  }
  return g;
};
const readExams = () => Object.fromEntries(
  EXAM_SUBJECTS.map((s) => [s.id, store.get(`exam:${s.id}`)]).filter(([, v]) => v));

// --- Datum (lokal gerechnet, sonst verschiebt UTC den Tag) -----------------
const parse = (d) => { const [y, m, t] = d.split('-').map(Number); return new Date(y, m - 1, t); };
const isoToday = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const daysUntil = (d) => Math.round((parse(d) - parse(isoToday())) / 864e5);
const fmtDate = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => parse(d).toLocaleDateString('de-DE', o);

// --- Bausteine -------------------------------------------------------------
const ICONS = {
  start: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  noten: '<path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"/>',
  abitur: '<path d="M12 4L2 9l10 5 10-5zM6 11.5v5c3 3 9 3 12 0v-5"/>',
  kalender: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  mehr: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
};
const TABS = { start: 'Übersicht', noten: 'Noten', abitur: 'Abitur', kalender: 'Kalender', mehr: 'Mehr' };
const row = (a, b) => `<tr><th>${a}</th><td>${b}</td></tr>`;

function eventRow(e) {
  const s = subject(e.subject);
  const last = e.dateEnd || e.date;
  const n = daysUntil(e.date);
  const count = n > 1 ? `<b>${n}</b>Tage` : n === 1 ? '<b>1</b>Tag' : daysUntil(last) >= 0 ? '<b>Heute</b>' : 'vorbei';
  const when = fmtDate(e.date) + (e.dateEnd ? ` bis ${fmtDate(e.dateEnd)}` : '');
  const info = [when, e.slots && `${e.slots} Std.`, e.minutes && `${e.minutes} min`].filter(Boolean).join(' · ');
  const label = s ? `${s.name}: ${e.title}` : e.title;
  return `<div class="event ${esc(e.type)} ${e.done ? 'done' : ''}">
    <button class="check" data-act="toggle" data-id="${esc(e.id)}" aria-pressed="${!!e.done}" aria-label="${esc(label)} abhaken">${e.done ? '✓' : ''}</button>
    <button class="open" data-act="event" data-id="${esc(e.id)}"><b>${esc(label)}</b><span>${esc(info)}</span>${e.topics ? `<span>${esc(e.topics)}</span>` : ''}</button>
    <div class="in">${e.done ? '' : count}</div></div>`;
}
const isOpen = (e) => !e.done && daysUntil(e.dateEnd || e.date) >= 0;
const events = () => store.list('event:').sort((a, b) => a.date.localeCompare(b.date));

const empty = `<div class="note stack"><p>Noch keine Noten eingetragen. Importiere deine Startdaten oder trag die erste Note selbst ein.</p>
  <button class="primary" data-act="import">Startdaten importieren</button><a href="#noten">Noten von Hand eintragen</a></div>`;

/** Notenskala rund um die Prognose: jede Note ein gleich breites Feld, Marker anteilig darin. */
function scale(careful, likely) {
  const hi = Math.min(40, (careful.tenths ?? 40) + 1);
  const lo = Math.max(10, (likely.tenths ?? 40) - 1);
  const grades = Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
  const pos = (fc) => {
    const t = fc.tenths ?? 40;
    const width = t === 10 ? 78 : 18;
    return ((hi - t + Math.min(0.96, Math.max(0.04, (fc.total - minTotal(t)) / width))) / grades.length) * 100;
  };
  const mark = (fc, text, end, low = '') => `<i class="${end ? 'end' : ''} ${low}" style="left:${pos(fc)}%">${text} ${fc.total}</i>`;
  const same = careful.total === likely.total;
  return `<div class="scale">${grades.map((t) => `<div class="${t === likely.tenths ? 'now' : ''}">${formatTenths(t)}</div>`).join('')}
    ${same ? '' : mark(careful, 'vorsichtig', pos(careful) > 50, 'low')}${mark(likely, 'Prognose', pos(likely) > 50)}</div>`;
}

// --- Ansichten ---------------------------------------------------------------
const views = {
  start() {
    const g = readGrades(), ex = readExams();
    const fc = forecast(g, ex);
    const next = events().filter(isOpen).slice(0, 4);
    const list = `<section><h2>Als Nächstes</h2>${next.map(eventRow).join('') || '<p class="soft">Keine offenen Termine.</p>'}</section>`;
    if (!fc) return `<h1>Übersicht</h1>${empty}${list}`;
    const careful = forecast(g, ex, MALUS);
    const now = average(g);
    const spare = fc.tenths ? fc.total - minTotal(fc.tenths) : 0;
    const allDone = fc.exams.every((e) => e.kind === 'real') && fc.courses.every((c) => c.kind === 'real');
    const halves = [1, 2, 3, 4].map((h) => {
      const real = average(g, { half: h });
      const v = real ?? average(g, { half: h, withEstimates: true });
      return `<div class="${real == null ? 'est' : ''}"><small>Q${h}${real == null ? ' geschätzt' : ''}</small><b>${formatGrade(pointsToGrade(v))}</b>${pts(v)} Punkte</div>`;
    }).join('');
    return `<div class="hero"><small>${allDone ? 'Dein Abischnitt' : 'Prognose für dein Abi'}</small>
      <div class="big"><b>${formatTenths(fc.tenths)}</b><span>${fc.total} von 900 Punkten<br><small>${spare} Punkte über der Grenze${careful.total === fc.total ? '' : ` · vorsichtig ${formatTenths(careful.tenths)}`}</small></span></div>
      ${scale(careful, fc)}</div>
      ${now == null ? '' : `<div class="note"><b>Bisher: ${formatGrade(pointsToGrade(now))}</b> mit ${pts(now)} Punkten im Schnitt. Nur echte Noten, P1 und P2 doppelt.</div>`}
      <div class="facts">${halves}</div>
      <div class="cols">${list}
      <section><h2>Was du in den Prüfungen brauchst</h2>${needTable(fc)}</section></div>`;
  },

  noten() {
    const g = readGrades();
    const fc = forecast(g, readExams());
    const cell = (s, h) => {
      if (!s.halves.includes(h)) return '<td></td>';
      const c = fc?.courses.find((x) => x.s === s && x.h === h);
      const kind = c?.kind ?? 'auto';
      const word = { real: 'Note', manual: 'eigene Schätzung', auto: 'geschätzt' }[kind];
      return `<td><button class="cell ${kind}" data-act="grade" data-s="${s.id}" data-h="${h}" aria-label="${s.name} Q${h}: ${c ? `${c.v} Punkte, ${word}` : 'offen'}">${c ? c.v : '–'}</button></td>`;
    };
    const foot = (label, double) => `<tr><th>${label}</th>${[1, 2, 3, 4].map((h) => {
      const real = average(g, { half: h, double });
      const v = real ?? average(g, { half: h, double, withEstimates: true });
      return `<td class="${real == null ? 'est' : ''}">${v == null ? '–' : `${formatGrade(pointsToGrade(v))}<small>${pts(v)}</small>`}</td>`;
    }).join('')}</tr>`;
    const a = average(g);
    return `<h1>Noten</h1><p class="soft" style="margin:6px 0 14px">${a == null ? 'Tippe auf ein Feld, um eine Note einzutragen.' : `Gesamt bisher ${formatGrade(pointsToGrade(a))} (${pts(a)} Punkte). Gestrichelte Felder sind Schätzungen aus deinem Fachschnitt.`}</p>
      <table class="grades"><thead><tr><th>Fach</th>${[1, 2, 3, 4].map((h) => `<th>Q${h}</th>`).join('')}</tr></thead>
      <tbody>${SUBJECTS.map((s) => `<tr><th>${s.name}${s.p ? `<small>P${s.p}${s.p < 3 ? ', zählt doppelt' : ''}</small>` : ''}</th>${[1, 2, 3, 4].map((h) => cell(s, h)).join('')}</tr>`).join('')}</tbody>
      <tfoot>${foot('Abi-Gewichtung', true)}${foot('Alle Fächer einfach', false)}</tfoot></table>`;
  },

  abitur() {
    const fc = forecast(readGrades(), readExams());
    if (!fc) return `<h1>Abitur</h1>${empty}`;
    const optional = SUBJECTS.filter((s) => s.min < s.halves.length);
    const sportIn = [...fc.picked].filter((c) => c.s.id === 'sport').length;
    const bad = fc.hurdles.filter((h) => !h.ok).length;
    return `<div class="head"><h1>Abitur</h1><b style="font-size:26px">${formatTenths(fc.tenths)}</b></div>
      <div class="cols"><section>
      <h2 style="margin-top:0">Block I: ${fc.blockI} von 600</h2>
      <p class="soft">${fc.picked.size} Kurse eingebracht, erlaubt sind 32 bis 36. Rechnung: 40 × ${fc.P} ÷ ${fc.S}.</p>
      ${optional.map((s) => `<table class="rows"><tbody><tr><th>${s.name}</th>${fc.courses.filter((c) => c.s === s).map((c) => `<td><span class="${c.kind === 'real' ? '' : 'est'}" ${fc.picked.has(c) ? '' : 'style="text-decoration:line-through;opacity:.6"'}>Q${c.h}: <b>${c.v}</b></span></td>`).join('')}</tr></tbody></table>`).join('')}
      <p class="soft" style="margin-top:8px">Alle anderen Kurse sind Pflicht. Hier wählt die App nur, was deinen Schnitt hebt; Durchgestrichenes zählt nicht.</p>
      ${sportIn > 1 ? '<p class="note">Bei mehr als einem Sportkurs brauchst du zwei verschiedene Sportarten, davon eine Individualsportart (§ 15 Abs. 8). Bitte selbst prüfen.</p>' : ''}
      </section><section>
      <h2 class="b2">Block II: ${fc.blockII} von 300</h2>
      <p class="soft">Jede Prüfung zählt vierfach. Tippe auf einen Wert, um ihn zu ändern.</p>
      <table class="grades"><tbody>${fc.exams.map((e) => `<tr><th>${e.s.name}<small>P${e.s.p}</small></th><td style="width:auto;text-align:right"><small>${{ real: 'Ergebnis', manual: 'eigene Schätzung', auto: 'Fachschnitt' }[e.kind]}</small></td><td style="width:72px"><button class="cell ${e.kind}" data-act="exam" data-s="${e.s.id}" aria-label="${e.s.name} Prüfung: ${e.v} Punkte">${e.v}</button></td></tr>`).join('')}</tbody></table>
      </section><section><h2>Was du in den Prüfungen brauchst</h2>${needTable(fc)}</section>
      <section><h2>Zulassung und Bestehen</h2><p class="soft">${bad ? `<span class="bad">${bad} Bedingung${bad > 1 ? 'en' : ''} nicht erfüllt.</span>` : 'Nach aktueller Prognose alles erfüllt.'}</p>
      <table class="rows"><tbody>${fc.hurdles.map((h) => row(h.text, h.ok ? `${h.value} ✓` : `<span class="bad">${h.value} ✗</span>`)).join('')}</tbody></table></section></div>
      <p class="soft" style="margin-top:20px">Berechnet nach § 15 und Anlagen 2 und 3 AVO-GOBAK, Fassung März 2025. Verbindlich ist die Auskunft deiner Schule.</p>`;
  },

  kalender() {
    const all = events();
    const open = all.filter(isOpen);
    const past = all.filter((e) => !isOpen(e)).reverse();
    const months = Map.groupBy ? Map.groupBy(open, (e) => e.date.slice(0, 7)) : open.reduce((m, e) => {
      const k = e.date.slice(0, 7);
      return m.set(k, [...(m.get(k) ?? []), e]);
    }, new Map());
    return `<div class="head"><h1>Kalender</h1><button class="primary" data-act="event">Neu</button></div>
      ${[...months].map(([m, es]) => `<h2>${fmtDate(`${m}-01`, { month: 'long', year: 'numeric' })}</h2>${es.map(eventRow).join('')}`).join('') || '<p class="soft">Keine offenen Termine.</p>'}
      ${past.length ? `<h2>Erledigt und vorbei</h2>${past.map(eventRow).join('')}` : ''}`;
  },

  mehr() {
    const s = sync.status;
    const text = { local: 'Nur auf diesem Gerät gespeichert. Trag deine Supabase-Daten in config.js ein, damit iPhone und Mac denselben Stand haben.', out: 'Melde dich an, damit iPhone und Mac denselben Stand haben.', busy: 'Synchronisiere …', ok: 'Alles synchronisiert.', offline: 'Offline. Änderungen werden später übertragen.', error: `Synchronisierung fehlgeschlagen: ${esc(s.error)}` }[s.state];
    return `<h1>Mehr</h1><h2>Synchronisierung</h2><p>${text}</p>
      ${s.configured && !s.user ? `<form data-form="login" style="max-width:380px"><label>E-Mail<input id="email" name="email" type="email" autocomplete="username" required></label>
        <label>Passwort<input id="password" name="password" type="password" autocomplete="current-password" required></label><p class="bad" id="login-error"></p><button class="primary">Anmelden</button></form>` : ''}
      ${s.user ? `<p class="soft">${esc(s.user)}</p><div class="actions" style="justify-content:start;margin-top:12px"><button class="quiet" data-act="sync">Jetzt synchronisieren</button><button class="quiet" data-act="logout">Abmelden</button></div>` : ''}
      <h2>Daten</h2><div class="stack"><button class="quiet" data-act="import">Datei importieren</button><button class="quiet" data-act="export">Sicherung exportieren</button><p id="data-msg" class="soft" role="status"></p></div>`;
  },
};

function needTable(fc) {
  const best = Math.max(10, (fc.tenths ?? 40) - 1);
  const rows = [0, 1, 2, 3].map((i) => best + i).filter((t) => t <= 40).map((t) => needed(fc, t));
  if (!rows[0].open) return '<p class="soft">Alle Prüfungen sind eingetragen.</p>';
  return `<table class="rows"><thead><tr><th>Ziel</th><th>Summe aus ${rows[0].open}</th><th style="text-align:right">je Prüfung</th></tr></thead><tbody>
    ${rows.map((n) => `<tr><th>${n.tenths === fc.tenths ? `<b>${formatTenths(n.tenths)}</b>` : formatTenths(n.tenths)}</th>${n.possible ? `<td>${n.sum} Punkte</td><td>Ø ${pts(n.avg)}</td>` : '<td colspan="2">nicht mehr erreichbar</td>'}</tr>`).join('')}</tbody></table>`;
}

// --- Dialoge -----------------------------------------------------------------
function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}

function pointsSheet(key, title, current) {
  let est = !!current?.est;
  const draw = () => openSheet(`<div class="head" style="margin:0 0 14px"><h2>${title}</h2><button class="quiet" data-act="close">Fertig</button></div>
    <div class="seg"><button data-est="0" aria-pressed="${!est}">Echte Note</button><button data-est="1" aria-pressed="${est}">Schätzung</button></div>
    <div class="pad">${Array.from({ length: 16 }, (_, i) => 15 - i).map((v) => `<button data-v="${v}" aria-pressed="${current?.v === v}">${v}</button>`).join('')}</div>
    ${current ? '<button class="danger" data-v="">Eintrag löschen</button>' : '<small>Ohne Eintrag schätzt die App mit deinem Fachschnitt.</small>'}`);
  draw();
  sheet.onclick = (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.est) { est = b.dataset.est === '1'; draw(); }
    if (b?.dataset.v == null) return;
    if (b.dataset.v === '') store.remove(key);
    else store.set(key, est ? { v: +b.dataset.v, est } : { v: +b.dataset.v });
    sheet.close();
  };
}

function eventSheet(id) {
  const e = (id && store.get(id)) || { type: 'klausur', date: isoToday() };
  const opt = (v, t, cur) => `<option value="${v}" ${v === (cur ?? '') ? 'selected' : ''}>${t}</option>`;
  sheet.onclick = null;
  openSheet(`<div class="head" style="margin:0"><h2>${id ? 'Termin bearbeiten' : 'Neuer Termin'}</h2><button class="quiet" data-act="close">Abbrechen</button></div>
    <form data-form="event" data-id="${esc(id)}">
    <div class="two"><label>Art<select name="type">${Object.entries(TYPES).map(([v, t]) => opt(v, t, e.type)).join('')}</select></label>
    <label>Fach<select name="subject">${opt('', 'Kein Fach', e.subject)}${SUBJECTS.map((s) => opt(s.id, s.name, e.subject)).join('')}</select></label></div>
    <label>Titel<input name="title" value="${esc(e.title)}" placeholder="wie die Art, wenn leer"></label>
    <div class="two"><label>Datum<input name="date" type="date" required value="${esc(e.date)}"></label><label>Bis (optional)<input name="dateEnd" type="date" value="${esc(e.dateEnd)}"></label></div>
    <div class="two"><label>Stunden<input name="slots" value="${esc(e.slots)}" placeholder="1.–2."></label><label>Dauer in Minuten<input name="minutes" type="number" inputmode="numeric" min="1" max="600" value="${esc(e.minutes)}"></label></div>
    <label>Themen<textarea name="topics" rows="2">${esc(e.topics)}</textarea></label>
    <label>Notizen (Raum, Hilfsmittel …)<textarea name="notes" rows="2">${esc(e.notes)}</textarea></label>
    <div class="actions"><button class="primary">Speichern</button>${id ? `<button type="button" class="danger" data-act="delete" data-id="${esc(id)}">Termin löschen</button>` : ''}</div></form>`);
}

// --- Aktionen ------------------------------------------------------------------
const actions = {
  grade: ({ s, h }) => pointsSheet(`grade:${s}:${h}`, `${subject(s).name}, Q${h}`, store.get(`grade:${s}:${h}`)),
  exam: ({ s }) => pointsSheet(`exam:${s}`, `${subject(s).name}, Abiprüfung`, store.get(`exam:${s}`)),
  event: ({ id }) => eventSheet(id),
  toggle: ({ id }) => { const e = store.get(id); store.set(id, { ...e, done: !e.done }); },
  // Zwei Schritte, damit ein Fehltipp nichts löscht.
  delete: ({ id }, b) => {
    if (b.dataset.sure) { store.remove(id); sheet.close(); } else { b.dataset.sure = 1; b.textContent = 'Wirklich löschen?'; }
  },
  close: () => sheet.close(),
  sync: () => sync.sync(),
  logout: () => sync.logout(),
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(store.exportData(), null, 1)], { type: 'application/json' }));
    a.download = `abi-sicherung-${isoToday()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  import: () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      let msg;
      try { msg = `${store.importData(JSON.parse(await input.files[0].text()))} Einträge importiert.`; location.hash = 'start'; }
      catch { msg = 'Import fehlgeschlagen: Das ist keine gültige Sicherung.'; location.hash = 'mehr'; render(); }
      const out = $('#data-msg');
      if (out) out.textContent = msg;
    };
    input.click();
  },
};

document.addEventListener('click', (e) => {
  if (e.target === sheet) return sheet.close();
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b.dataset, b);
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  if (e.target.dataset.form === 'login') {
    try { await sync.login(data.email, data.password); }
    catch (err) { const p = $('#login-error'); if (p) p.textContent = err.message === 'Invalid login credentials' ? 'E-Mail oder Passwort stimmt nicht.' : err.message; }
    return;
  }
  const id = e.target.dataset.id || `event:${crypto.randomUUID()}`;
  const old = store.get(id) ?? {};
  data.title = data.title.trim() || TYPES[data.type];
  if (data.dateEnd <= data.date) data.dateEnd = '';
  if (data.minutes) data.minutes = Number(data.minutes);
  const next = { ...old, ...data };
  for (const k of Object.keys(next)) if (next[k] === '') delete next[k];
  store.set(id, next);
  sheet.close();
});
sheet.addEventListener('close', () => { sheet.onclick = null; });

// --- Rendern ---------------------------------------------------------------------
let shown;
function render() {
  const tab = views[location.hash.slice(1)] ? location.hash.slice(1) : 'start';
  // Ein laufender Login darf durch ein Hintergrund-Update nicht geleert werden.
  if (tab === shown && $('[data-form=login]') && !sync.status.user && sync.status.state === 'out') return;
  $('#nav').innerHTML = Object.entries(TABS).map(([id, t]) => `<a href="#${id}" ${id === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>${t}</a>`).join('');
  $('#main').innerHTML = views[tab]();
  if (tab !== shown) scrollTo(0, 0);
  shown = tab;
}
addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => document.hidden || render());
store.onChange(render);
sync.init(render);
render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.();
