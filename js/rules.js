// Abitur-Berechnung nach § 15 und Anlagen 2/3 AVO-GOBAK (Niedersachsen, Fassung März 2025).
// Reine Funktionen ohne DOM und Speicher, damit sie sich einzeln testen lassen.

// halves: belegte Halbjahre · min: Pflichteinbringung laut Anlage 3 · max: Obergrenze
export const SUBJECTS = [
  { id: 'physik', name: 'Physik', p: 1, halves: [1, 2, 3, 4], min: 4 },
  { id: 'mathe', name: 'Mathematik', p: 2, halves: [1, 2, 3, 4], min: 4 },
  { id: 'deutsch', name: 'Deutsch', p: 3, halves: [1, 2, 3, 4], min: 4 },
  { id: 'chemie', name: 'Chemie', p: 4, halves: [1, 2, 3, 4], min: 4 },
  { id: 'religion', name: 'Ev. Religion', p: 5, halves: [1, 2, 3, 4], min: 4 },
  { id: 'englisch', name: 'Englisch', halves: [1, 2, 3, 4], min: 4 },
  { id: 'ds', name: 'Darst. Spiel', halves: [3, 4], min: 2 },
  { id: 'geschichte', name: 'Geschichte', halves: [3, 4], min: 2 },
  { id: 'powi', name: 'Politik-Wirtschaft', halves: [1, 2], min: 2 },
  // must: Halbjahr der Facharbeit, muss immer eingebracht werden (Anlage 3, Fußnote 7)
  { id: 'seminar', name: 'Seminarfach', halves: [1, 2, 3], min: 2, must: 2 },
  { id: 'sport', name: 'Sport', halves: [1, 2, 3, 4], min: 0, max: 3 },
];
export const EXAM_SUBJECTS = SUBJECTS.filter((s) => s.p);
export const MAX_COURSES = 36;

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const clamp = (x) => Math.min(15, Math.max(0, x));
const weight = (s) => (s.p === 1 || s.p === 2 ? 2 : 1);

/** Punkteschnitt (0–15) → Note als Dezimalzahl; dieselbe Gerade, auf der auch die Abi-Tabelle liegt. */
export const pointsToGrade = (p) => Math.max(1, (17 - p) / 3);

/** Note auf eine Nachkommastelle abgeschnitten, wie in der Abi-Tabelle. */
export const formatGrade = (g) =>
  (Math.floor(g * 10 + 1e-9) / 10).toFixed(1).replace('.', ',');

/** Gesamtpunktzahl → Abischnitt in Zehnteln (10 = 1,0). null = nicht bestanden. */
export function abiTenths(total) {
  if (total < 300) return null;
  if (total >= 823) return 10;
  return 40 - Math.ceil((total - 300) / 18);
}
/** Mindestpunktzahl für einen Abischnitt in Zehnteln. */
export const minTotal = (tenths) => (tenths === 40 ? 300 : 301 + (39 - tenths) * 18);
export const formatTenths = (t) => (t == null ? '–' : (t / 10).toFixed(1).replace('.', ','));

/**
 * Baut aus den Eingaben eine lückenlose Liste aller Kurse.
 * Offene Kurse bekommen den gerundeten Schnitt der echten Noten im selben Fach.
 * grades: { fachId: { halbjahr: {v, est} } }
 */
export function fillCourses(grades) {
  const real = (s) => s.halves.map((h) => grades[s.id]?.[h]).filter((g) => g && !g.est).map((g) => g.v);
  const all = SUBJECTS.flatMap(real);
  if (!all.length) return null;
  return SUBJECTS.flatMap((s) => {
    const own = real(s);
    const guess = Math.round(mean(own.length ? own : all));
    return s.halves.map((h) => {
      const g = grades[s.id]?.[h];
      return {
        s, h, w: weight(s),
        v: g ? g.v : guess,
        kind: g ? (g.est ? 'manual' : 'real') : 'auto',
      };
    });
  });
}

/** Wählt Pflichtkurse plus genau die freiwilligen Kurse, die Block I verbessern. */
export function selectCourses(courses) {
  const picked = new Set();
  const optional = [];
  for (const s of SUBJECTS) {
    const own = courses.filter((c) => c.s === s)
      .sort((a, b) => (b.h === s.must) - (a.h === s.must) || b.v - a.v);
    own.forEach((c, i) => {
      if (i < s.min) picked.add(c);
      else if (i < (s.max ?? 4) && c.v > 0) optional.push(c);
    });
  }
  const sums = () => [...picked].reduce((a, c) => [a[0] + c.v * c.w, a[1] + c.w], [0, 0]);
  // Ein Kurs hebt den Quotienten P/S genau dann, wenn er über dem aktuellen Schnitt liegt.
  // Absteigend sortiert ist die gierige Auswahl deshalb optimal.
  for (const c of optional.sort((a, b) => b.v - a.v)) {
    const [P, S] = sums();
    if (picked.size < MAX_COURSES && S && c.v > P / S) picked.add(c);
  }
  const [P, S] = sums();
  return { picked, P, S, blockI: S ? Math.round((40 * P) / S) : 0 };
}

/** Offene Prüfungen: Fachschnitt inkl. geschätzter Halbjahre, optional mit Abschlag. */
export function fillExams(exams, courses, malus = 0) {
  return EXAM_SUBJECTS.map((s) => {
    const e = exams[s.id];
    const guess = clamp(Math.round(mean(courses.filter((c) => c.s === s).map((c) => c.v))) - malus);
    return { s, v: e ? e.v : guess, kind: e ? (e.est ? 'manual' : 'real') : 'auto' };
  });
}

function hurdles(sel, exams, total, blockII) {
  const picked = [...sel.picked];
  const n = picked.length;
  const need = n >= 36 ? 29 : n >= 34 ? 28 : n === 33 ? 27 : 26;
  const ok = picked.filter((c) => c.v >= 5).length;
  const okLk = picked.filter((c) => c.s.p <= 3 && c.v >= 5).length;
  const zero = picked.filter((c) => c.v === 0).length;
  const exOk = exams.filter((e) => e.v >= 5).length;
  return [
    { ok: n >= 32 && n <= 36, text: '32 bis 36 Kurse eingebracht', value: `${n}` },
    { ok: zero === 0, text: 'Kein eingebrachter Kurs mit 0 Punkten', value: `${zero}` },
    { ok: ok >= need, text: `Mindestens ${need} Kurse mit 5 oder mehr Punkten`, value: `${ok}` },
    { ok: okLk >= 9, text: 'Davon mindestens 9 in P1 bis P3', value: `${okLk}` },
    { ok: sel.blockI >= 200, text: 'Block I: mindestens 200 Punkte', value: `${sel.blockI}` },
    { ok: exOk >= 3, text: 'Mindestens 3 Prüfungen mit 5 oder mehr Punkten', value: `${exOk}` },
    { ok: blockII >= 100, text: 'Block II: mindestens 100 Punkte', value: `${blockII}` },
  ];
}

/** Komplette Prognose; malus senkt nur automatisch geschätzte Prüfungen. */
export function forecast(grades, exams, malus = 0) {
  const courses = fillCourses(grades);
  if (!courses) return null;
  const sel = selectCourses(courses);
  const ex = fillExams(exams, courses, malus);
  const blockII = 4 * ex.reduce((a, e) => a + e.v, 0);
  const total = sel.blockI + blockII;
  return {
    courses, ...sel, exams: ex, blockII, total,
    tenths: abiTenths(total),
    hurdles: hurdles(sel, ex, total, blockII),
  };
}

/** Schnitt nur aus echten Noten. double: P1/P2 zählen zweifach. half: ein Halbjahr oder alle. */
export function average(grades, { half = null, double = true, withEstimates = false } = {}) {
  const courses = fillCourses(grades)?.filter(
    (c) => (half == null || c.h === half) && (withEstimates || c.kind === 'real'));
  if (!courses?.length) return null;
  const w = (c) => (double ? c.w : 1);
  return courses.reduce((a, c) => a + c.v * w(c), 0) / courses.reduce((a, c) => a + w(c), 0);
}

/** Wie viele Punkte müssen die noch offenen Prüfungen zusammen bringen? */
export function needed(fc, tenths) {
  const done = fc.exams.filter((e) => e.kind === 'real');
  const open = fc.exams.length - done.length;
  const sum = Math.max(0, Math.ceil((minTotal(tenths) - fc.blockI) / 4) - done.reduce((a, e) => a + e.v, 0));
  return { tenths, sum, open, avg: open ? sum / open : 0, possible: sum <= open * 15 };
}
