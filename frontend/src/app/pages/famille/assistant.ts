import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AI_KINDS, AssistantAction, AssistantAnswer, AssistantContext, DISCLAIMER, aiAnswer, answer } from '../../core/assistant/assistant-engine';
import { ASSISTANT_LANGUAGES, LISTEN_ERROR_TEXT, ListenError, SpeechService } from '../../core/assistant/speech.service';
import { ASK_CARDS, AskCard, LOCAL_LANGS, LocalLang, LocalReply, localReply } from '../../core/assistant/local-voice';
import { LocalVoiceService } from '../../core/assistant/local-voice.service';
import { DatePipe } from '@angular/common';
import { OfflineService } from '../../core/offline/offline.service';
import { BirthRecord, Content, Conversation, Referral, Reminder, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { PageHeader, ToastService, todayIso } from '../../shared/ui';
import { FamilyStore } from './family.store';
import { de } from '../../shared/text';
import { VoiceGiftPanel } from './voice-gift';

/** Langues pour lesquelles la famille a répondu « Non merci » au don de voix, pendant cette visite. */
const DECLINED_KEY = 'nunya.voicegift.declined';

interface Turn { id: number; question: string; answer: AssistantAnswer; viaVoice: boolean; thinking?: boolean; local?: LocalReply & { lang: LocalLang; card: string | null }; }

const CACHE_KEY = 'nunya.contents.cache';
const SUGGESTIONS = [
  'Quelle est la prochaine étape ?',
  'Quel est mon rendez-vous de demain ?',
  "Quelles activités d'éveil pour mon enfant ?",
  'Comment bien nourrir mon enfant ?',
  "Où en est l'acte de naissance ?",
  "J'ai des nouveaux messages ?",
  'Qu’est-ce que je dois régulariser ?',
  'Quand est le prochain vaccin ?',
  'Où dois-je aller pour l’orientation ?',
];
const SUGGESTIONS_GROSSESSE = [
  'Quel est mon prochain rendez-vous ?',
  'Quel est mon rendez-vous de demain ?',
  'Que manger pendant ma grossesse ?',
  'Je suis à quel mois de grossesse ?',
  "J'ai des nouveaux messages ?",
  "Comment se passe l'enregistrement de la naissance ?",
  'Qu’est-ce que je dois régulariser ?',
];

/**
 * Assistant vocal des familles. Il répond uniquement à partir des informations de
 * l'application (parcours, rappels, orientations, contenus validés). Si la famille l'accepte, un modèle de langage
 * complète les réponses qui ne concernent pas son dossier.
 */
@Component({
  selector: 'nk-assistant',
  imports: [FormsModule, RouterLink, Icon, PageHeader, DatePipe, VoiceGiftPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .asst{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}
    .mic-zone{display:flex;flex-direction:column;align-items:center;gap:12px;padding:26px 20px;text-align:center}
    .mic{width:96px;height:96px;border-radius:50%;border:none;background:var(--accent);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;position:relative}
    .mic:disabled{background:var(--track);color:var(--ink2);cursor:not-allowed;box-shadow:none}
    .mic.on{background:var(--danger)}
    .mic.on::after{content:'';position:absolute;inset:-8px;border-radius:50%;border:3px solid var(--danger);animation:pulse 1.2s ease-out infinite}
    @keyframes pulse{from{transform:scale(.92);opacity:1}to{transform:scale(1.25);opacity:0}}
    .mic-label{font-weight:700;font-size:var(--t-md);color:var(--ink)}
    .heard{font-size:var(--t-md);color:var(--ink2);min-height:20px;font-style:italic}
    .ask{display:flex;gap:8px;width:100%}
    .ask input{flex:1;min-width:0;font-size:var(--t-md);padding:12px 14px}
    .turns{display:flex;flex-direction:column;gap:14px;padding:18px 20px}
    .q{align-self:flex-end;max-width:85%;background:var(--accent);color:#fff;border-radius:14px 14px 4px 14px;padding:10px 14px;font-size:var(--t-md)}
    .a{align-self:flex-start;max-width:92%;background:var(--surface-2);color:var(--ink);border:1px solid var(--border);border-radius:14px 14px 14px 4px;padding:12px 14px;font-size:var(--t-md);line-height:1.6;white-space:pre-line}
    .a.urgent{background:var(--danger-bg);border:2px solid var(--danger);color:var(--danger-fg)}
    .a .tools{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;white-space:normal}
    .a .disc{display:block;margin-top:8px;font-size:var(--t-xs);color:var(--ink3);white-space:normal}
    .urgent-title{display:flex;gap:8px;align-items:center;font-weight:600;margin-bottom:6px}
    .langs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
    .lang{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:1px solid var(--input-border);border-radius:10px;padding:8px 6px;background:var(--surface);color:var(--ink);font-size:var(--t-md);font-weight:600;text-align:center;min-height:56px;cursor:pointer}
    .lang[aria-checked="true"]{border-color:var(--accent-text);box-shadow:inset 0 0 0 2px var(--accent-text);background:var(--teal-lt)}
    .lang small{font-weight:400;font-size:var(--t-xs);color:var(--ink3)}
    .mic-zone .alert{text-align:left}
    .soon{margin-top:8px;font-size:var(--t-xs);color:var(--ink3)}
    .sugg{display:flex;flex-wrap:wrap;gap:8px} .sugg .chip{white-space:normal}
    @media(max-width:1000px){.asst{grid-template-columns:minmax(0,1fr)}.mic{width:84px;height:84px}}
  `],
  template: `
  <nk-page-header title="Assistant" [subtitle]="subtitle()" />

  <div class="asst">
    <div class="stack">
      <div class="card">
        <div class="card-pad">
          <div class="langs" role="radiogroup" aria-label="Langue de l'assistant">
            @for (l of languages; track l.code) {
              <button type="button" class="lang" role="radio" [attr.aria-checked]="lang() === l.code" (click)="pick(l.code)">
                <span>{{ l.label }}</span><small>{{ langState(l.code) }}</small></button>
            }
          </div>
          <p class="soon">{{ later }} : en préparation.</p>
        </div>
        @if (local(); as l) {
          @if (gift() === l) {
            <!-- Un panneau neuf par langue : l'accord donné pour l'éwé ne vaut pas pour le kabyè. -->
            @for (x of [l]; track x) { <nk-voice-gift [lang]="x" (closed)="closeGift(x, $event)" /> }
          } @else {
            @if (voice.ready(l) === false) {
              <div class="alert alert-warn inset" role="status"><nk-icon name="audio" [size]="16" />
                <span>Les phrases en {{ localLabel() }} ne sont pas encore enregistrées. Elles le seront par des locuteurs natifs, sans traduction automatique.
                  En attendant, NUNYA répond en français, à l'écrit.</span></div>
            }
            <div class="card-pad line-top row">
              <span class="grow small">Vous parlez {{ localLabel().toLowerCase() }} ? Aidez l'assistant à parler votre langue.</span>
              <button type="button" class="btn btn-secondary btn-sm" (click)="gift.set(l)"><nk-icon name="mic" [size]="14" /> Donner ma voix</button>
            </div>
          }
        }
        @if (!local()) {
          <div class="mic-zone line-top">
            @if (speech.canListen) {
              <button type="button" class="mic" [class.on]="speech.listening()"
                (click)="toggleListen()" [attr.aria-pressed]="speech.listening()"
                [attr.aria-label]="speech.listening() ? 'Arrêter l’écoute' : 'Parler à l’assistant'">
                <nk-icon [name]="speech.listening() ? 'stop' : 'mic'" [size]="38" />
              </button>
              <div class="mic-label" aria-live="polite">
                @if (speech.listening()) { J'écoute… parlez maintenant } @else { Appuyez sur le micro et posez votre question }
              </div>
              <span class="small muted">La première fois, le navigateur vous demande d'autoriser le micro.</span>
            } @else {
              <p class="small muted">Ce navigateur ne propose pas la dictée vocale :
                touchez une question ci-dessous ou écrivez-la. La réponse est lue à voix haute.</p>
            }
            @if (speech.interim()) { <div class="heard">« {{ speech.interim() }} »</div> }
            @if (listenError()) { <div class="alert alert-warn span-all" role="alert"><nk-icon name="info" [size]="16" /><span>{{ listenError() }}</span></div> }

            <form class="ask" (ngSubmit)="send()">
              <label class="sr-only" for="ask">Votre question</label>
              <input #askInput id="ask" name="ask" [ngModel]="draft()" (ngModelChange)="draft.set($event)" autocomplete="off" placeholder="Écrire une question…">
              <button class="btn btn-primary" type="submit" [disabled]="!draft().trim()">Envoyer</button>
            </form>
          </div>
        }
        <div class="card-pad line-top">
          <div class="mic-label mb-3">{{ local() ? 'Touchez une image : NUNYA vous répond en ' + localLabel() : 'Ou touchez une question' }}</div>
          <div class="ask-cards" role="group" aria-label="Questions">
            @for (c of cards; track c.key) {
              <button type="button" class="ask-card" [class.urgent]="c.urgent" (click)="askCard(c)">
                <span class="tile"><nk-icon [name]="c.icon" [size]="18" /></span>
                <span>{{ cardLabel(c) }}</span>
                @if (local() && voice.text(local()!, c.key)) { <small>{{ phrase(c.key) }}</small> }
              </button>
            }
          </div>
        </div>
        @if (!local()) {
          <div class="card-pad sugg line-top" aria-label="Autres questions">
            @for (s of suggestions(); track s) { <button type="button" class="chip" (click)="ask(s, false)">{{ s }}</button> }
          </div>
        } @else if (voice.ready(local()!)) {
          <p class="card-pad small muted line-top">
            En {{ localLabel() }}, NUNYA répond avec des phrases enregistrées par des locuteurs natifs (traduction à valider).
            Les dates et les lieux restent écrits en grand. Pour écrire ou parler au micro, choisissez le français.</p>
        }
      </div>

      <div class="card">
        @if (local() && voice.missing() && voice.ready(local()!)) {
          <div class="alert alert-warn inset" role="status"><nk-icon name="audio" [size]="16" />
            <span>Enregistrement en {{ localLabel() }} pas encore disponible pour cette phrase : le texte reste affiché. Aucune voix de synthèse n'est utilisée.</span></div>
        }
        <div class="card-header"><span class="card-title">Conversation</span>
          @if (turns().length) { <button class="btn btn-ghost btn-sm" (click)="clear()">Effacer</button> }</div>
        <div class="turns" aria-live="polite">
          @for (t of turns(); track t.id) {
            <div class="q">{{ t.question }}</div>
            @if (t.thinking) { <div class="a muted">NUNYA réfléchit…</div> } @else {
            <div class="a" [class.urgent]="t.answer.urgent">
              @if (t.answer.urgent) { <div class="urgent-title"><nk-icon name="alert" [size]="18" /> Attention</div> }
              @if (t.local; as l) {
                <div class="local-answer">
                  @if (voice.text(l.lang, l.key); as tr) { <div class="tr" [attr.lang]="l.lang">{{ tr }}</div> }
                  @else if (l.key) { <div class="tr">{{ phrase(l.key) }}</div><div class="small muted">Traduction écrite en {{ langName(l.lang) }} à venir · voix enregistrée si disponible</div> }
                  @if (l.date) { <div class="big-date">{{ l.date | date: 'EEEE d MMMM' }}{{ l.time ? ' · ' + l.time.slice(0, 5) : '' }}</div> }
                </div>
                <details class="pre mt-2"><summary class="small">Détails en français</summary>{{ t.answer.text }}</details>
              } @else {
                {{ t.answer.text }}
              }
              @if (t.answer.kind === 'ai') { <span class="disc">@if (t.answer.source) { D'après la fiche « {{ t.answer.source }} ». } Réponse écrite par une intelligence artificielle : elle peut se tromper. Pour la santé, demandez au centre de santé.</span> }
              @if (showDisclaimer(t.answer)) { <span class="disc">{{ disclaimer }}</span> }
              <div class="tools">
                @if (t.local) {
                  @if (voice.playing() && speakingId() === t.id) {
                    <button class="btn btn-secondary btn-sm" (click)="stop()"><nk-icon name="stop" [size]="13" /> Arrêter</button>
                  } @else {
                    <button class="btn btn-secondary btn-sm" (click)="play(t)"><nk-icon name="replay" [size]="13" /> Réécouter</button>
                  }
                } @else if (speech.canSpeak) {
                  @if (speech.speaking() && speakingId() === t.id) {
                    <button class="btn btn-secondary btn-sm" (click)="stop()"><nk-icon name="stop" [size]="13" /> Arrêter</button>
                  } @else {
                    <button class="btn btn-secondary btn-sm" (click)="play(t)"><nk-icon name="replay" [size]="13" /> Réécouter</button>
                  }
                }
                @if (!t.local) { <button class="btn btn-ghost btn-sm" (click)="rephrase(t)">Reformuler</button> }
                @if (t.answer.link) { <a class="btn btn-ghost btn-sm" [routerLink]="t.answer.link.route">{{ t.answer.link.label }}</a> }
              </div>
              @if (t.answer.offer && pending()?.stepId === t.answer.offer.stepId) {
                <div class="tools">
                  <button class="btn btn-primary btn-sm" (click)="ask('oui', false)"><nk-icon name="check" [size]="13" /> Oui, je confirme</button>
                  <button class="btn btn-secondary btn-sm" (click)="ask('non', false)">Non</button>
                </div>
              }
            </div>
            }
          } @empty {
            <p class="muted">Posez une question sur le parcours {{ de(child()?.display_name) }},
              ses rendez-vous, ses rappels, une orientation, ou demandez un conseil de la bibliothèque (éveil, nutrition, hygiène, sécurité).</p>
          }
        </div>
      </div>
    </div>

    <div class="stack">
      @if (auth.user()?.ai_available && !local()) {
        <div class="card">
          <div class="setting"><div class="grow"><div class="list-title">Réponses par intelligence artificielle</div>
            <div class="list-sub">Vos questions écrites ou dictées et l'âge de l'enfant sont envoyés à Groq, aux États-Unis. Les prénoms connus et les numéros de téléphone sont retirés.
              N'écrivez pas d'information que vous voulez garder secrète.</div></div>
            <label class="switch"><input type="checkbox" [checked]="!!auth.user()?.ai_answers" (change)="setAi($event)" aria-label="Réponses par intelligence artificielle"><span></span></label></div>
        </div>
      }

      <div class="card">
        <div class="card-header"><span class="card-title">Comment ça marche ?</span></div>
        <div class="checklist">
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Réponses tirées du parcours de l'enfant et de la bibliothèque de conseils{{ auth.user()?.ai_answers ? ', complétées par une intelligence artificielle' : '' }}</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Aucun diagnostic, aucun médicament</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Signe d'alerte : renvoi immédiat vers le centre de santé</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Fonctionne hors connexion et dans tous les navigateurs (cartes questions) ; la dictée vocale dépend du navigateur</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Éwé et kabyè : voix humaines enregistrées, jamais de traduction automatique</div>
        </div>
      </div>

      <div class="alert alert-info"><nk-icon name="lock" [size]="18" />
        <span><b>Votre voix :</b> pour transformer la parole en texte, votre navigateur peut envoyer l'enregistrement
          au service de son fournisseur (par exemple Google pour Chrome). {{ auth.user()?.ai_answers ? '' : 'Les réponses sont calculées sur votre téléphone : aucune autre information n’est envoyée.' }} Vous pouvez toujours écrire votre question.</span></div>
      @if (speech.canSpeak && !speech.frenchVoice()) {
        <div class="alert alert-warn"><nk-icon name="info" [size]="18" /><span>Aucune voix française n'est installée sur cet appareil : les réponses restent affichées à l'écran.</span></div>
      }
    </div>
  </div>`,
})
export class AssistantPage implements OnDestroy {
  protected readonly de = de;
  protected readonly speech = inject(SpeechService);
  private readonly api = inject(ApiService);
  private readonly store = inject(FamilyStore);
  protected readonly auth = inject(AuthService);
  private readonly off = inject(OfflineService);
  protected readonly languages = ASSISTANT_LANGUAGES.filter((l) => l.available);
  protected readonly later = ASSISTANT_LANGUAGES.filter((l) => !l.available).map((l) => l.label).join(' et ');
  protected readonly voice = inject(LocalVoiceService);
  protected readonly cards = ASK_CARDS;

  protected readonly disclaimer = DISCLAIMER;
  protected readonly child = this.store.selected;
  /** Questions complémentaires (celles des cartes ne sont pas répétées). */
  protected readonly suggestions = computed(() => {
    const onCards = new Set(ASK_CARDS.flatMap((c) => [c.question, c.questionGrossesse]));
    return (this.child()?.stage === 'GROSSESSE' ? SUGGESTIONS_GROSSESSE : SUGGESTIONS).filter((q) => !onCards.has(q));
  });
  protected readonly lang = signal('fr-FR');
  /** Langue pour laquelle la proposition de don de voix est ouverte. */
  protected readonly gift = signal<LocalLang | null>(null);
  /** Langue locale choisie (éwé, kabyè), sinon null pour le français. */
  protected readonly local = computed<LocalLang | null>(() => (this.lang() === 'ee' || this.lang() === 'kbp' ? this.lang() as LocalLang : null));
  protected readonly localLabel = computed(() => (this.local() ? LOCAL_LANGS[this.local()!].label.toLowerCase() : ''));
  protected readonly turns = signal<Turn[]>([]);
  protected readonly listenError = signal('');
  protected readonly speakingId = signal<number | null>(null);
  private readonly steps = signal<Step[]>([]);
  private readonly reminders = signal<Reminder[]>([]);
  private readonly referrals = signal<Referral[]>([]);
  private readonly contents = signal<Content[]>([]);
  private readonly births = signal<BirthRecord[]>([]);
  private readonly conversations = signal<Conversation[]>([]);
  /** Action proposée par la dernière réponse, en attente d'un « oui ». */
  protected readonly pending = signal<AssistantAction | null>(null);
  private readonly toast = inject(ToastService);
  private readonly askInput = viewChild<ElementRef<HTMLInputElement>>('askInput');
  private n = 0;
  protected readonly draft = signal('');
  protected readonly subtitle = computed(() =>
    `Posez vos questions à voix haute ou par écrit${this.child() ? ' · profil ' + de(this.child()!.display_name) + ', ' + this.child()!.age_label : ''}`);

  constructor() {
    this.store.load();
    this.api.referrals().subscribe({ next: (r) => this.referrals.set(r), error: () => {} });
    this.api.births().subscribe({ next: (b) => this.births.set(b), error: () => {} });
    this.api.conversations().subscribe({ next: (c) => this.conversations.set(c), error: () => {} });
    this.api.contents().subscribe({
      next: (c) => this.contents.set(c),
      error: () => { try { this.contents.set(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]')); } catch { /* ignore */ } },
    });
    // Les deux langues sont regardées tout de suite : le bouton dit si les voix sont enregistrées.
    this.voice.load('ee');
    this.voice.load('kbp');
    effect(() => {
      const c = this.child();
      if (!c) return;
      forkJoin({ steps: this.api.steps(c.id), reminders: this.api.reminders(c.id) }).subscribe({
        next: ({ steps, reminders }) => { this.steps.set(steps); this.reminders.set(reminders); },
        error: () => {},
      });
    });
  }

  /** Choix de la langue : en éwé ou en kabyè, l'assistant propose de donner sa voix (sauf « Non merci » pendant cette visite). */
  protected pick(code: string) {
    this.lang.set(code);
    const l = code === 'ee' || code === 'kbp' ? (code as LocalLang) : null;
    this.gift.set(l && !this.declined().includes(l) ? l : null);
  }

  private declined(): string[] {
    try { return JSON.parse(sessionStorage.getItem(DECLINED_KEY) ?? '[]'); } catch { return []; }
  }

  protected closeGift(l: LocalLang, why: 'declined' | 'done') {
    if (why === 'declined') {
      try { sessionStorage.setItem(DECLINED_KEY, JSON.stringify([...new Set([...this.declined(), l])])); } catch { /* ignore */ }
    }
    this.gift.set(null);
  }

  protected async toggleListen() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    this.listenError.set('');
    try {
      const text = await this.speech.listen(this.lang());
      this.ask(text, true);
    } catch (e) {
      this.listenError.set(LISTEN_ERROR_TEXT[(e as ListenError)] ?? LISTEN_ERROR_TEXT.other);
      if (e === 'not-allowed' || e === 'unsupported' || e === 'audio-capture') this.askInput()?.nativeElement.focus();
    }
  }

  protected send() {
    const q = this.draft().trim();
    if (!q) return;
    this.draft.set('');
    this.ask(q, false);
  }

  protected ask(question: string, viaVoice: boolean, card?: AskCard) {
    this.listenError.set('');
    const ctx: AssistantContext = {
      child: this.child(), steps: this.steps(), reminders: this.reminders(), referrals: this.referrals(),
      contents: this.contents(), today: todayIso(), births: this.births(), conversations: this.conversations(),
      pending: this.pending(),
    };
    const a = answer(question, ctx);
    this.pending.set(a.offer ?? null);
    if (a.execute?.type === 'confirm-presence') {
      const id = a.execute.stepId;
      this.api.confirmPresence(id, this.steps().find((x) => x.id === id)?.date).subscribe({
        next: (st) => { this.steps.update((l) => l.map((x) => (x.id === id ? st : x))); this.toast.ok('Présence confirmée.'); },
        error: () => this.toast.error('La confirmation n’a pas pu être enregistrée. Réessayez depuis l’agenda.'),
      });
    }
    const l = this.local();
    const turn: Turn = { id: ++this.n, question, answer: a, viaVoice };
    if (l) {
      turn.local = { ...localReply(a, ctx), lang: l, card: card?.key ?? null };
    }
    if (!l && !card && AI_KINDS.includes(a.kind) && this.auth.user()?.ai_available && this.auth.user()?.ai_answers && !this.off.offline()) {
      const history = this.turns().filter((t) => t.answer.kind === 'ai').slice(-3).map((t) => ({ question: t.question, answer: t.answer.text }));
      this.turns.update((list) => [...list, { ...turn, thinking: true }]);
      const show = (better: AssistantAnswer) => {
        const done = { ...turn, answer: better };
        this.turns.update((list) => list.map((t) => (t.id === done.id ? done : t)));
        this.pending.set(better.offer ?? null);
        if (this.speech.canSpeak && (viaVoice || better.urgent)) this.play(done);
      };
      // En cas de panne ou de limite atteinte, la réponse habituelle s'affiche.
      this.api.askAi(question, this.child()?.id, history).subscribe({ next: (r) => show(aiAnswer(r, a, ctx)), error: () => show(a) });
      return;
    }
    this.turns.update((list) => [...list, turn]);
    // Lecture automatique : question à voix haute, carte touchée, ou alerte.
    if (turn.local || (this.speech.canSpeak && (viaVoice || a.urgent || !!card))) this.play(turn, !!card);
  }

  protected setAi(ev: Event) {
    const box = ev.target as HTMLInputElement;
    const on = box.checked;
    this.auth.updateMe({ ai_answers: on }).subscribe({
      next: () => this.toast.ok(on ? 'Réponses par intelligence artificielle activées.' : 'Réponses par intelligence artificielle désactivées.'),
      error: () => { box.checked = !on; this.toast.error("Le choix n'a pas pu être enregistré."); },
    });
  }

  protected askCard(c: AskCard) {
    const q = this.child()?.stage === 'GROSSESSE' && c.questionGrossesse ? c.questionGrossesse : c.question;
    this.ask(q, false, c);
  }
  protected cardLabel(c: AskCard) {
    const l = this.local();
    return (l && this.voice.text(l, c.key)) || this.phrase(c.key);
  }
  protected phrase(key: string | null) { return this.voice.french(key); }
  protected langState(code: string) {
    if (code !== 'ee' && code !== 'kbp') return 'Voix du téléphone';
    const r = this.voice.ready(code);
    return r === null ? '' : r ? 'Voix enregistrées' : 'Voix à enregistrer';
  }
  protected langName(l: LocalLang) { return LOCAL_LANGS[l].label.toLowerCase(); }

  protected play(t: Turn, withCardName = false) {
    this.speakingId.set(t.id);
    if (t.local) {
      // Voix enregistrée : d'abord le nom de la carte (si on vient de la toucher), puis la réponse ; avertissement pour les conseils.
      this.voice.play(t.local.lang, [withCardName ? t.local.card : null, t.local.key, t.local.key === 'conseils' ? 'avertissement' : null]);
      return;
    }
    this.speech.speak(t.answer.speech, 'fr-FR');
  }

  protected stop() { this.speech.stopSpeaking(); this.voice.stop(); }

  protected rephrase(t: Turn) {
    this.draft.set(t.question);
    this.askInput()?.nativeElement.focus();
  }

  protected clear() {
    this.stop();
    this.turns.set([]);
  }

  protected showDisclaimer(a: AssistantAnswer) {
    return ['content', 'vaccination', 'overview', 'next-step'].includes(a.kind);
  }

  ngOnDestroy() {
    this.voice.stop();
    this.speech.stopSpeaking();
    this.speech.stopListening();
  }
}
