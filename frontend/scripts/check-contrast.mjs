/**
 * Vérifie les contrastes WCAG 2.2 AA des couleurs de NUNYA KIDS dans chaque thème.
 * Lit les variables CSS de src/styles.css (:root puis html[data-theme="…"]).
 *   node scripts/check-contrast.mjs        → code de sortie 1 si une paire échoue
 */
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

function vars(block) {
  const out = {};
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const root = vars(css.match(/:root\{([\s\S]*?)\n\}/)[1]);
const theme = (name) => {
  const m = css.match(new RegExp(`html\\[data-theme="${name}"\\]\\{([\\s\\S]*?)\\n\\}`));
  return { ...root, ...(m ? vars(m[1]) : {}) };
};
const THEMES = { clair: root, sombre: theme('sombre'), contraste: theme('contraste'), confort: theme('confort') };

function resolve(v, t, depth = 0) {
  if (v.startsWith('#')) return v;
  const m = v.match(/^var\(--([\w-]+)\)$/);
  if (m && depth < 5) return resolve(t[m[1]], t, depth + 1);
  throw new Error('Couleur non résolue : ' + v);
}
function lum(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [premier plan, arrière-plan, seuil, description] — "--x" = variable, "#…" = couleur fixe
const PAIRS = [
  ['--ink', '--surface', 4.5, 'Texte principal sur carte'],
  ['--ink', '--bg', 4.5, 'Texte principal sur fond'],
  ['--ink2', '--surface', 4.5, 'Texte secondaire sur carte'],
  ['--ink3', '--surface', 4.5, 'Texte discret sur carte'],
  ['--ink3', '--bg', 4.5, 'Texte discret sur fond'],
  ['--ink3', '--surface-2', 4.5, 'En-têtes de tableau'],
  ['--ink2', '--muted-bg', 4.5, 'Pastilles de date'],
  ['--ink2', '--track', 4.5, 'Numéro d’étape à venir'],
  ['--accent-text', '--surface', 4.5, 'Titres et liens sur carte'],
  ['--accent-text', '--bg', 4.5, 'Titres de page'],
  ['--link', '--surface', 4.5, 'Liens'],
  ['#ffffff', '--accent', 4.5, 'Bouton principal'],
  ['#ffffff', '--teal', 4.5, 'Bouton secondaire turquoise'],
  ['--teal-dk', '--teal-lt', 3, 'Pictogrammes des tuiles'],
  ['--success', '--success-lt', 4.5, 'Badge « Fait / Confirmée »'],
  ['--warn', '--warn-lt', 4.5, 'Badge « À planifier »'],
  ['--pending', '--pending-lt', 4.5, 'Badge « Reçue »'],
  ['--info-fg', '--info-bg', 4.5, 'Badge « À venir »'],
  ['--neutral-fg', '--neutral-bg', 4.5, 'Badge neutre'],
  ['--alert-info-fg', '--alert-info-bg', 4.5, 'Alerte d’information'],
  ['--alert-success-fg', '--success-lt', 4.5, 'Alerte de succès'],
  ['--alert-warn-fg', '--warn-lt', 4.5, 'Alerte d’attention'],
  ['--danger-fg', '--danger-bg', 4.5, 'Message d’erreur'],
  ['--danger', '--surface', 4.5, 'Bouton « Supprimer »'],
  ['--demo-fg', '--demo-bg', 4.5, 'Bandeau « données fictives »'],
  ['--input-border', '--surface', 3, 'Bordure des champs'],
  ['--focus', '--surface', 3, 'Contour de focus sur carte'],
  ['--focus', '--bg', 3, 'Contour de focus sur fond'],
  ['--wait-dot', '--surface', 3, 'Point d’étape à venir'],
  ['--accent-text', '--surface', 3, 'Bordure de l’option choisie'],
  ['--success', '--surface', 3, 'Point d’étape faite'],
  ['--on-now', '--now', 4.5, 'Date ou tâche « maintenant »'],
  ['--on-navy', '--navy', 4.5, 'Texte sur fond marine'],
  ['--on-navy-2', '--navy', 4.5, 'Texte secondaire sur fond marine'],
  ['--teal-hi', '--navy', 4.5, 'Repères turquoise sur fond marine'],
  ['--ink', '--teal-lt', 4.5, 'Texte sur fond turquoise clair'],
  ['--teal-dk', '--teal-lt', 4.5, 'Menu actif'],
];
// Couleurs de texte posées sur certains fonds selon le thème (voir styles.css)
const FIXED = {
  sombre: [['#0F1B23', '--success', 4.5, 'Coche d’étape faite (sombre)'], ['#2A0C10', '--danger', 4.5, 'Notification d’erreur (sombre)']],
  clair: [['#ffffff', '--success', 4.5, 'Coche d’étape faite'], ['#ffffff', '--danger', 4.5, 'Notification d’erreur']],
  contraste: [['#ffffff', '--success', 4.5, 'Coche d’étape faite'], ['#ffffff', '--danger', 4.5, 'Notification d’erreur']],
  confort: [['#ffffff', '--success', 4.5, 'Coche d’étape faite'], ['#ffffff', '--danger', 4.5, 'Notification d’erreur']],
};

let failures = 0;
for (const [name, t] of Object.entries(THEMES)) {
  console.log(`\n=== Thème ${name}`);
  for (const [fg, bg, min, label] of [...PAIRS, ...FIXED[name]]) {
    const c1 = fg.startsWith('#') ? fg : resolve(`var(${fg})`, t);
    const c2 = bg.startsWith('#') ? bg : resolve(`var(${bg})`, t);
    const r = ratio(c1, c2);
    const ok = r >= min;
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'ÉCHEC'} ${r.toFixed(2).padStart(5)}:1 (min ${min}) ${label}  ${c1} / ${c2}`);
  }
}
console.log(`\n${failures === 0 ? 'Tous les contrastes respectent WCAG 2.2 AA.' : failures + ' contraste(s) insuffisant(s).'}`);
process.exit(failures ? 1 : 0);
