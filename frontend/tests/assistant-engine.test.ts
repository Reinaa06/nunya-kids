/**
 * Tests du moteur de l'assistant (exécutables sans dépendance) :
 *   node --test tests/
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { answer, normalize, safetyAnswer, searchContents, type AssistantContext } from '../src/app/core/assistant/assistant-engine.ts';

const TODAY = '2026-11-16';
const content = (id: number, title: string, category: string, body: string, extra: Record<string, unknown> = {}) => ({
  id, title, summary: title, body, category, category_label: category, language: 'FR', min_age_months: 0, max_age_months: 72,
  status: 'VALIDATED', status_label: 'Validé', validated_by_name: 'Admin', validated_at: null, has_audio: true, is_demo: true,
  updated_at: '', ...extra,
});
const step = (id: number, title: string, category: string, status: string, date: string | null, extra: Record<string, unknown> = {}) => ({
  id, child: 1, title, category, category_label: category, status, status_label: status, date, place: 'Centre de santé du quartier',
  note: '', confirmed_by_professional: true, referral: null, has_reminder: true, created_at: '', ...extra,
});

function ctx(over: Partial<AssistantContext> = {}): AssistantContext {
  return {
    today: TODAY,
    child: { id: 1, code: '014', first_name: 'Ama', birth_date: '2025-09-16', age_label: '14 mois', age_months: 14,
      consent_sharing: true, consent_date: null, created_at: '' },
    steps: [
      step(1, 'Profil créé', 'PROFIL', 'DONE', '2026-09-16'),
      step(2, 'Vaccination selon le calendrier officiel', 'VACCINATION', 'UPCOMING', '2026-11-22'),
      step(3, "Activité d'éveil à la maison", 'EVEIL', 'TO_PLAN', null),
    ],
    reminders: [{ id: 1, child: 1, step: 2, step_title: 'Vaccination selon le calendrier officiel', remind_on: '2026-11-21',
      channel: 'SMS', channel_label: 'SMS discret', message: '', is_read: false, created_at: '' }],
    referrals: [{ id: 1, reference: 'ORI-014', child: { code: '014', label: 'Enfant n° 014', age_label: '14 mois' },
      from_structure: { id: 1, name: 'Centre de santé', kind: 'SANTE', kind_label: '', area: '', address_hint: '' },
      to_structure: { id: 2, name: "Centre d'éveil de Tokoin", kind: 'PRESCOLAIRE', kind_label: '', area: '', address_hint: "Rue de l'école" },
      reason: "Activité d'éveil recommandée.", status: 'RECEIVED', status_label: 'Reçue', consent_recorded: true,
      created_by_name: '', created_at: '', received_at: '', confirmed_at: null, closed_at: null }],
    contents: [
      content(1, 'Bien nourrir son enfant', 'NUTRITION', 'Proposer des repas réguliers et variés.', { min_age_months: 6, max_age_months: 60 }),
      content(2, "Jeux d'éveil à la maison", 'EVEIL', 'Chanter des comptines et parler à l’enfant.'),
      content(3, 'Se laver les mains, un geste simple', 'HYGIENE', 'Savonner paumes et dos des mains.'),
      content(4, 'Brouillon non validé', 'EVEIL', 'Ne doit jamais être lu.', { status: 'DRAFT' }),
    ],
    ...over,
  } as AssistantContext;
}

test('normalisation : accents et apostrophes', () => {
  assert.equal(normalize("Où est l'Éveil ?"), 'ou est l eveil');
});

test('signe d’alerte : renvoi immédiat vers un service de santé, sans autre conseil', () => {
  for (const q of ['Mon bébé a de la fièvre depuis hier', 'il fait des convulsions', 'elle respire mal', 'il a la diarrhée', 'Il ne boit plus',
    'le bébé ne veut plus prendre le sein', 'il ne veut plus manger', 'mon bébé refuse le biberon', 'je ne sens plus le bébé bouger']) {
    const a = answer(q, ctx());
    assert.equal(a.kind, 'alert', q);
    assert.equal(a.urgent, true);
    assert.match(a.text, /centre de santé/);
    assert.doesNotMatch(a.text, /paracétamol|médicament|dose/i);
  }
});

test('questions de parents : tout danger est reconnu sans IA, aucune question ordinaire ne déclenche d’alerte', () => {
  const file = new URL('../../backend/core/assistant_questions.csv', import.meta.url);
  const rows = readFileSync(file, 'utf8').replace('\uFEFF', '').trim().split(/\r?\n/).slice(1).map((l) => l.split(';'));
  assert.ok(rows.length > 80);
  for (const [expected, , question] of rows) {
    if (/\||^ia-/.test(expected)) continue; // plusieurs réponses acceptées, ou danger que seule l'IA reconnaît
    const want = expected === 'alerte' ? 'alert' : expected === 'protection' ? 'protection' : undefined;
    assert.equal(safetyAnswer(question)?.kind, want, question);
  }
});

test('médicament ou remède : aucun conseil, renvoi vers le centre de santé', () => {
  const a = answer('quelle dose de paracétamol pour mon enfant', ctx());
  assert.equal(a.kind, 'alert');
  assert.match(a.text, /aucun médicament/);
  assert.match(a.text, /centre de santé/);
});

test('protection de l’enfant : renvoi vers les services compétents', () => {
  const a = answer('un enfant est battu par un voisin', ctx());
  assert.equal(a.kind, 'protection');
  assert.match(a.text, /protection de l'enfance/);
});

test('« en danger » : protection de l’enfance, sauf signe médical (centre de santé d’abord)', () => {
  for (const q of ['Un enfant est en danger', 'ma voisine : sa fille est battue', 'un enfant a été violé']) {
    const a = answer(q, ctx());
    assert.equal(a.kind, 'protection', q);
    assert.equal(a.urgent, true);
  }
  assert.equal(answer('Mon bébé est en danger, il respire mal', ctx()).kind, 'alert');
  assert.notEqual(answer('un objet violet', ctx()).kind, 'protection');
});

test('trait d’union : « rendez-vous » et « rendez vous » donnent la même réponse', () => {
  for (const [a, b] of [['rendez-vous manqué', 'rendez vous manqué'], ['mon prochain rendez-vous', 'mon prochain rendez vous']]) {
    assert.equal(answer(a, ctx()).kind, answer(b, ctx()).kind);
    assert.notEqual(answer(a, ctx()).kind, 'unknown');
  }
});

test('prochaine étape : date et lieu issus du parcours', () => {
  const a = answer('Quelle est la prochaine étape ?', ctx());
  assert.equal(a.kind, 'next-step');
  assert.match(a.text, /Vaccination selon le calendrier officiel, dans 6 jours, le 22 novembre 2026/);
  assert.match(a.text, /À planifier/);
});

test('vaccination : utilise la date fixée par le centre de santé', () => {
  const a = answer('Quand est le prochain vaccin ?', ctx());
  assert.equal(a.kind, 'vaccination');
  assert.match(a.text, /22 novembre 2026/);
});

test('vaccination : n’invente aucune date si aucune n’est enregistrée', () => {
  const steps = ctx().steps.filter((s) => s.category !== 'VACCINATION');
  const a = answer('Quand faire le vaccin ?', ctx({ steps }));
  assert.equal(a.kind, 'vaccination');
  assert.match(a.text, /Aucune date de vaccination/);
  assert.doesNotMatch(a.text, /\d{1,2} (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/);
});

test('orientation : indique où se rendre', () => {
  const a = answer('Où dois-je aller pour l’orientation ?', ctx());
  assert.equal(a.kind, 'referral');
  assert.match(a.text, /Centre d'éveil de Tokoin/);
  assert.match(a.text, /Rue de l'école/);
});

test('rappels : liste les rappels en attente', () => {
  const a = answer('mes rappels', ctx());
  assert.equal(a.kind, 'reminders');
  assert.match(a.text, /1 rappel en attente/);
});

test('recherche : renvoie le contenu validé le plus pertinent', () => {
  assert.equal(answer('Quelles activités d’éveil pour mon enfant ?', ctx()).source, "Jeux d'éveil à la maison");
  assert.equal(answer('comment bien nourrir mon enfant', ctx()).source, 'Bien nourrir son enfant');
  assert.equal(answer('se laver les mains', ctx()).source, 'Se laver les mains, un geste simple');
});

test('recherche : ignore les contenus non validés', () => {
  const c = searchContents('brouillon jamais lu', ctx().contents, 14);
  assert.equal(c, null);
});

test('question générale « que dois-je faire » : vue d’ensemble sans conseil inventé', () => {
  const a = answer('Bonjour, je voudrais savoir ce que je dois faire pour bien accompagner mon bébé de trois mois', ctx());
  assert.equal(a.kind, 'overview');
  assert.match(a.text, /Prochaine étape/);
});

test('question inconnue : aucune improvisation', () => {
  const a = answer('Quel est le meilleur opérateur téléphonique ?', ctx());
  assert.equal(a.kind, 'unknown');
  assert.match(a.text, /pas d'information sur ce sujet/);
});

test('sans enfant enregistré : invite à créer le profil', () => {
  const a = answer('prochaine étape', ctx({ child: null }));
  assert.equal(a.kind, 'no-child');
});

// ------------------------------------------------------------------ v2 : grossesse, naissance, messages, régularisation
const pregnant = {
  id: 2, code: '025', stage: 'GROSSESSE', first_name: '', display_name: 'Bébé à naître', birth_date: null, expected_date: '2027-01-30',
  pregnancy_month: 7, public_label: 'Grossesse n° 025', birth_status: null, age_label: '7e mois de grossesse', age_months: 0,
  consent_sharing: true, consent_date: null, created_at: '',
};

test('rendez-vous de demain : proposé à la confirmation, jamais confirmé sans « oui »', () => {
  const c = ctx({ steps: [step(9, 'Consultation de suivi', 'CONSULTATION', 'UPCOMING', '2026-11-17', { time: '08:30:00' })] });
  const a = answer('Quel est mon rendez-vous de demain ?', c);
  assert.equal(a.kind, 'tomorrow');
  assert.match(a.text, /Demain à 08 h 30 : Consultation de suivi/);
  assert.deepEqual(a.offer, { type: 'confirm-presence', stepId: 9, label: 'Consultation de suivi' });
  assert.equal(a.execute, undefined);
  const yes = answer('Oui', { ...c, pending: a.offer });
  assert.equal(yes.kind, 'confirm');
  assert.deepEqual(yes.execute, a.offer);
  const no = answer('non merci', { ...c, pending: a.offer });
  assert.equal(no.kind, 'cancel');
  assert.equal(no.execute, undefined);
  assert.notEqual(answer('oui', c).kind, 'confirm', 'sans proposition en attente, « oui » ne confirme rien');
});

test('acte de naissance : statut du dossier et mention « pas un acte officiel »', () => {
  const rec = { id: 1, reference: 'NAI-002', child: { code: '014', label: 'Enfant n° 014', age_label: '14 mois' }, child_first_name: 'Ama',
    status: 'INCOMPLETE', status_label: 'Informations à compléter', missing_info: "pièce d'identité d'un parent", history: [] };
  const a = answer("Où en est l'acte de naissance ?", ctx({ births: [rec] as never }));
  assert.equal(a.kind, 'birth');
  assert.match(a.text, /NAI-002/);
  assert.match(a.text, /pièce d'identité/);
  assert.match(a.text, /pas un acte officiel/);
});

test('messages : nombre de messages non lus, sans répondre à la place des professionnels', () => {
  const conv = { id: 1, subject: 'RDV', structure: { name: 'Maternité du centre de santé' }, unread: 2 };
  const a = answer("J'ai des nouveaux messages ?", ctx({ conversations: [conv] as never }));
  assert.equal(a.kind, 'messages');
  assert.match(a.text, /2 nouveaux messages : Maternité du centre de santé/);
  assert.match(a.text, /jamais à leur place/);
});

test('événements à régulariser : ton bienveillant, jamais « manqué »', () => {
  const a = answer('Qu’est-ce que je dois régulariser ?', ctx({ steps: [step(5, 'Séance conseil nutrition', 'NUTRITION', 'UPCOMING', '2026-11-13', { needs_regularization: true })] }));
  assert.equal(a.kind, 'regularize');
  assert.match(a.text, /Séance conseil nutrition du 13 novembre 2026/);
  assert.match(a.text, /pas encore confirmé/);
  assert.doesNotMatch(a.text, /manqué|absence/i);
});

test('grossesse : conseils « grossesse » uniquement, mois estimé, signe d’alerte', () => {
  const contents = [
    content(10, 'Bien manger pendant ma grossesse', 'NUTRITION', 'Associer céréales, légumineuses et légumes.', { audience: 'GROSSESSE' }),
    content(11, 'Bien nourrir son enfant', 'NUTRITION', 'Repas variés pour l’enfant.', { audience: 'ENFANT' }),
  ];
  const c = ctx({ child: pregnant as never, steps: [], contents: contents as never });
  const a = answer('Que dois-je manger ?', c);
  assert.equal(a.kind, 'content');
  assert.equal(a.source, 'Bien manger pendant ma grossesse');
  assert.match(answer('Je suis à quel mois de grossesse ?', c).text, /7e mois de grossesse/);
  assert.equal(answer('Le bébé bouge moins depuis ce matin', c).kind, 'alert');
  assert.match(answer('Quand est le prochain vaccin ?', c).text, /après la naissance/);
});
