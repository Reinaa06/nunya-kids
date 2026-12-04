/**
 * Assistant en éwé et kabyè : chaque réponse correspond à une phrase enregistrée connue,
 * la carte d'alerte renvoie toujours vers le centre de santé, et aucune date n'est inventée.
 *   node --test tests/
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { answer, type AssistantContext } from '../src/app/core/assistant/assistant-engine.ts';
import { ASK_CARDS, PHRASES, localReply } from '../src/app/core/assistant/local-voice.ts';

const TODAY = '2026-11-16';
const step = (id: number, title: string, category: string, status: string, date: string | null, extra: Record<string, unknown> = {}) => ({
  id, child: 1, title, category, category_label: category, status, status_label: status, date, time: null, place: 'Centre de santé du quartier',
  note: '', confirmed_by_professional: true, referral: null, has_reminder: true, needs_regularization: false, created_at: '', ...extra,
});
function ctx(over: Partial<AssistantContext> = {}): AssistantContext {
  return {
    today: TODAY,
    child: { id: 1, code: '014', stage: 'NE', first_name: 'Ama', display_name: 'Ama', birth_date: '2025-09-16', age_label: '14 mois', age_months: 14,
      consent_sharing: true, consent_date: null, created_at: '' } as never,
    steps: [step(1, 'Vaccination selon le calendrier officiel', 'VACCINATION', 'UPCOMING', '2026-11-17', { time: '08:30:00' })] as never,
    reminders: [], referrals: [], contents: [], births: [], conversations: [],
    ...over,
  };
}

test('toutes les cartes ont un nom enregistrable et une phrase française', () => {
  assert.equal(ASK_CARDS.length, 10);
  for (const c of ASK_CARDS) assert.ok(PHRASES[c.key], c.key);
  assert.equal(Object.keys(PHRASES).length, 33);
});

test('le serveur accepte exactement les mêmes phrases', () => {
  const source = readFileSync(new URL('../../backend/core/voices.py', import.meta.url), 'utf8');
  const keys = /KEYS = """([^"]+)"""/.exec(source)![1].trim().split(/\s+/);
  assert.deepEqual(keys, Object.keys(PHRASES));
});

test('chaque carte produit une réponse associée à une phrase connue (ou au texte seul)', () => {
  for (const c of ASK_CARDS) {
    const a = answer(c.question, ctx());
    const r = localReply(a, ctx());
    assert.ok(r.key === null || PHRASES[r.key], `${c.key} → ${r.key}`);
  }
});

test("la carte « Mon enfant est malade » renvoie toujours vers le centre de santé", () => {
  const card = ASK_CARDS.find((c) => c.key === 'carte_malade')!;
  for (const q of [card.question, card.questionGrossesse!]) {
    const a = answer(q, ctx());
    assert.equal(a.urgent, true, q);
    assert.equal(localReply(a, ctx()).key, 'alerte_malade');
  }
  assert.match(PHRASES.alerte_malade, /centre de santé/);
});

test("la carte « Un enfant en danger » renvoie toujours vers les services de protection", () => {
  const a = answer(ASK_CARDS.find((c) => c.key === 'carte_danger')!.question, ctx());
  assert.equal(a.urgent, true);
  assert.equal(localReply(a, ctx()).key, 'protection');
});

test('rendez-vous de demain : phrase datée, la date vient du parcours (jamais inventée)', () => {
  const r = localReply(answer('Quel est mon rendez-vous de demain ?', ctx()), ctx());
  assert.deepEqual(r, { key: 'rdv_demain', date: '2026-11-17', time: '08:30:00' });
  const none = ctx({ steps: [] });
  assert.equal(localReply(answer('Quel est mon rendez-vous de demain ?', none), none).key, 'rdv_demain_aucun');
});

test('vaccination sans date fixée par le centre de santé : aucune date affichée', () => {
  const c = ctx({ steps: [step(2, 'Vaccination selon le calendrier officiel', 'VACCINATION', 'TO_PLAN', null)] as never });
  const r = localReply(answer('Quand est le prochain vaccin ?', c), c);
  assert.equal(r.key, 'vaccin_aucune');
  assert.equal(r.date, undefined);
});

test('acte de naissance : document demandé par la mairie', () => {
  const c = ctx({ births: [{ reference: 'NAI-001', child: { code: '014' }, status: 'INCOMPLETE', status_label: 'Informations à compléter', missing_info: 'pièce' }] as never });
  const a = answer("Où en est l'acte de naissance ?", c);
  assert.equal(localReply(a, c).key, 'naissance_document');
  assert.match(a.text, /naissance d’Ama/);
});

test('les dossiers de voix existent et textes.json est valide', () => {
  for (const d of ['ee', 'kbp']) {
    const t = JSON.parse(readFileSync(new URL(`../public/audio/${d}/textes.json`, import.meta.url), 'utf8'));
    for (const k of Object.keys(t)) assert.ok(PHRASES[k], `${d}/textes.json : clé inconnue ${k}`);
  }
});
