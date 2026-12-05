import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { ApiService, COLLECT_KEY, errorMessage } from '../core/api.service';
import { PHRASES } from '../core/assistant/local-voice';
import { CollectLanguage, CollectProfile, CollectReviewItem, CollectSentence, CollectStats } from '../core/models';
import { OfflineService } from '../core/offline/offline.service';
import { Icon, Logo } from '../shared/icon';
import { LANGS, SoundRecorder, insertLetter } from '../shared/recorder';
import { Stat } from '../shared/ui';

type Tab = 'lire' | 'ecrire' | 'verifier';

/**
 * « Prêter ma voix » : page publique, sans compte (backend/core/collect.py).
 * Chacun écrit des phrases dans sa langue, lit celles des autres à voix haute et vérifie leurs envois.
 */
@Component({
  selector: 'nk-contribute',
  imports: [FormsModule, Icon, Logo, RouterLink, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'leaving($event)' },
  styles: `.page{max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
    .body{padding:20px;display:flex;flex-direction:column;gap:14px}
    h1{font-size:var(--t-2xl);line-height:1.25;margin:0}
    .big{font-size:var(--t-xl);font-weight:700;line-height:1.45;color:var(--ink);margin:0;overflow-wrap:anywhere}
    .fr{padding:12px 14px;border-radius:var(--radius);background:var(--muted-bg)}
    textarea{font-size:var(--t-lg);min-height:84px}
    .letters{display:flex;flex-wrap:wrap;gap:6px}.letters button{min-width:44px;min-height:44px;font-size:var(--t-lg)}
    .rec{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
    .mic{width:92px;height:92px;border-radius:50%;border:0;background:var(--accent);color:#fff;display:grid;place-items:center;cursor:pointer}
    .mic.on{background:var(--danger)} .mic:disabled{opacity:.5}
    audio{width:100%} .file{position:relative;overflow:hidden} .file input{position:absolute;inset:0;opacity:0;cursor:pointer}
    .file:focus-within{outline:3px solid var(--accent-text);outline-offset:2px}
    .answer{display:grid;grid-template-columns:1fr 1fr;gap:10px}.answer .btn{justify-content:center;min-height:52px}
    .langs{display:grid;grid-template-columns:1fr 1fr;gap:4px} .tasks button{flex:1 1 0;min-width:0;padding-inline:4px}
    `,
  template: `
  <div class="top-bar"><a class="logo" routerLink="/"><nk-logo [size]="40" /><div><b>NUNYA KIDS</b><small>Retour à l'accueil</small></div></a></div>
  <main class="main page" id="contenu">
    @if (demo) { <div class="alert alert-info"><nk-icon name="info" [size]="16" />
      <span>Démonstration : vos phrases et votre voix restent dans ce navigateur et ne sont envoyées à personne.</span></div> }
    @if (off.offline()) { <div class="alert alert-warn" role="alert"><nk-icon name="offline" [size]="16" /><span>Internet est nécessaire pour participer. Revenez quand le réseau est rétabli.</span></div> }
    @if (fatal()) { <div class="alert alert-warn" role="alert"><nk-icon name="info" [size]="16" /><span>{{ fatal() }}</span>
      <button class="btn btn-secondary btn-sm" (click)="loadMe()">Réessayer</button></div> }

    <div aria-live="polite">@if (thanks()) { <div class="alert alert-success"><nk-icon name="check" [size]="16" /><span>{{ thanks() }}</span></div> }</div>
    @if (state() === 'intro') {
      <div class="card"><div class="body">
        <h1>Prêtez votre voix en éwé ou en kabyè</h1>
        <p class="mt-2">Beaucoup de parents ne lisent pas le français. Pour que l'assistant de NUNYA KIDS leur parle dans leur langue,
          il faut des phrases écrites et lues par des personnes qui la parlent. Jamais de traduction par une machine.</p>
        <ul class="bullets tight">
          <li><b>Écrire</b> des phrases courtes de la vie de tous les jours.</li>
          <li><b>Lire</b> à voix haute les phrases écrites par d'autres.</li>
          <li><b>Vérifier</b> les phrases et les voix des autres participants.</li>
        </ul>
        @if (stats(); as s) {
          <div class="stats-grid">
            <nk-stat label="Phrases en éwé" [value]="s.EWE.sentences" [sub]="s.EWE.contributors + ' participants'" />
            <nk-stat label="Voix en éwé" [value]="s.EWE.recordings" [sub]="s.EWE.validated + ' validées'" />
            <nk-stat label="Phrases en kabyè" [value]="s.KBP.sentences" [sub]="s.KBP.contributors + ' participants'" />
            <nk-stat label="Voix en kabyè" [value]="s.KBP.recordings" [sub]="s.KBP.validated + ' validées'" />
          </div>
        }
      </div></div>

      <div class="card"><div class="body">
        <h2 class="card-title">Participer</h2>
        <div class="seg langs" role="radiogroup" aria-label="Votre langue">
          @for (l of languages; track l) {
            <button role="radio" [attr.aria-checked]="language() === l" [class.sel]="language() === l" (click)="language.set(l)">{{ label(l) }}</button>
          }
        </div>
        <div class="form-group"><label for="pseudo">Prénom ou surnom (facultatif)</label>
          <input id="pseudo" [ngModel]="name()" (ngModelChange)="name.set($event)" maxlength="40" autocomplete="nickname">
          <small class="muted">Il n'est montré qu'à l'équipe NUNYA KIDS, jamais aux familles ni dans les fichiers partagés.</small></div>
        <label class="row check-line"><input type="checkbox" [ngModel]="adult()" (ngModelChange)="adult.set($event)">
          <span>J'ai 18 ans ou plus et je parle {{ language() ? lower(language()!) : 'cette langue' }}.</span></label>
        <label class="row check-line"><input type="checkbox" [ngModel]="consent()" (ngModelChange)="consent.set($event)">
          <span>J'accepte que mes phrases et ma voix soient écoutées par d'autres participants et par l'équipe NUNYA KIDS,
            et que celles qui sont validées servent à l'assistant des familles. <b>Obligatoire.</b></span></label>
        <label class="row check-line"><input type="checkbox" [ngModel]="training()" (ngModelChange)="training.set($event)">
          <span>J'accepte aussi qu'elles servent plus tard à entraîner une intelligence artificielle qui comprend et parle cette langue.
            <b>Facultatif</b> : je peux retirer cet accord à tout moment.</span></label>
        <div class="alert alert-info"><nk-icon name="lock" [size]="16" />
          <span>N'écrivez et ne dites jamais d'information personnelle : ni nom complet, ni adresse, ni numéro, ni maladie.
            Vous pouvez tout effacer quand vous voulez. <a routerLink="/donnees-personnelles">Vos données personnelles</a></span></div>
        @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
        <button class="btn btn-primary btn-lg" [disabled]="!language() || !adult() || !consent() || busy() || off.offline()" (click)="join()">
          {{ busy() ? 'Un instant…' : 'Commencer' }}</button>
      </div></div>
    } @else if (me(); as p) {
      <div class="card"><div class="body">
        <h1>{{ p.name ? 'Merci ' + p.name : 'Merci de participer' }}</h1>
        <p class="muted">Langue : {{ label(p.language) }}. Chaque envoi est relu par deux autres participants.</p>
        <div class="stats-grid">
          <nk-stat label="Phrases écrites" [value]="p.sentences" />
          <nk-stat label="Voix envoyées" [value]="p.recordings" />
          <nk-stat label="Voix validées" [value]="p.validated" />
          <nk-stat label="Vérifications" [value]="p.reviews" />
        </div>
      </div></div>

      <div class="seg tasks" role="tablist" aria-label="Que voulez-vous faire ?">
        <button role="tab" [attr.aria-selected]="tab() === 'lire'" [class.sel]="tab() === 'lire'" [disabled]="busy()" (click)="open('lire')"><nk-icon name="mic" [size]="16" /> Lire</button>
        <button role="tab" [attr.aria-selected]="tab() === 'ecrire'" [class.sel]="tab() === 'ecrire'" [disabled]="busy()" (click)="open('ecrire')"><nk-icon name="book" [size]="16" /> Écrire</button>
        <button role="tab" [attr.aria-selected]="tab() === 'verifier'" [class.sel]="tab() === 'verifier'" [disabled]="busy()" (click)="open('verifier')"><nk-icon name="check" [size]="16" /> Vérifier</button>
      </div>

      <div class="card"><div class="body">
        @if (loading()) { <p class="muted">Chargement…</p> }
        @else if (tab() === 'lire') {
          @if (toRead(); as s) {
            <div><div class="small muted">Lisez cette phrase à voix haute, calmement, comme vous la diriez à un parent</div>
              <p class="big mt-2" [attr.lang]="code(p.language)">{{ s.text }}</p>
              @if (s.french) { <p class="small muted mt-2">Sens : {{ s.french }}</p> }</div>
            <div class="rec">
              @if (canRecord) {
                <button type="button" class="mic" [class.on]="recording()" [disabled]="busy() && !recording()" (click)="toggle()" [attr.aria-label]="recording() ? 'Arrêter' : 'Parler'">
                  <nk-icon [name]="recording() ? 'stop' : 'mic'" [size]="38" /></button>
                <span aria-live="polite">{{ recording() ? 'Parlez, puis appuyez pour arrêter' : sound() ? 'Écoutez-vous, puis envoyez' : 'Appuyez pour parler' }}</span>
              }
              @if (!recording()) {
                @if (sound(); as a) { <audio controls [src]="a" aria-label="Écouter votre voix"></audio> }
                <span class="btn btn-secondary btn-sm file">Choisir un audio du téléphone
                  <input type="file" accept="audio/*,.opus,.m4a" aria-label="Choisir un audio du téléphone" [disabled]="busy()" (change)="recorder.pick($event)"></span>
              }
            </div>
            @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
            <div class="row between">
              <button class="btn btn-secondary" [disabled]="busy()" (click)="nextRead()">Autre phrase</button>
              <button class="btn btn-primary" [disabled]="!sound() || busy()" (click)="sendVoice(s)">{{ saving() ? 'Envoi…' : 'Envoyer ma voix' }}</button>
            </div>
          } @else {
            <p>Il n'y a plus de phrase à lire pour le moment. Écrivez-en dans l'onglet « Écrire », ou revenez plus tard.</p>
          }
        } @else if (tab() === 'ecrire') {
          @if (key(); as k) {
            <div><div class="small muted">Phrase de l'assistant à dire en {{ lower(p.language) }}</div>
              <p class="big fr mt-2" lang="fr">{{ phrases[k] }}</p>
              <p class="small muted mt-2">Gardez le sens, avec des mots simples. Une traduction exacte n'est pas nécessaire.</p></div>
          } @else {
            <p>Écrivez une phrase courte (moins de 15 mots) de la vie de tous les jours : la maison, les enfants, le marché, la santé…
              Sans nom de personne ni numéro.</p>
          }
          <div class="form-group"><label for="t">Votre phrase en {{ lower(p.language) }}</label>
            <textarea id="t" #box [ngModel]="text()" (ngModelChange)="text.set($event)" maxlength="200" [attr.lang]="code(p.language)"></textarea>
            <div class="letters" role="group" aria-label="Lettres spéciales">
              @for (c of letters(p.language); track c) { <button type="button" class="btn btn-secondary btn-sm" (click)="text.set(insert(box, c))">{{ c }}</button> }</div></div>
          @if (!key()) {
            <div class="form-group"><label for="f">Sens en français (facultatif)</label>
              <input id="f" [ngModel]="french()" (ngModelChange)="french.set($event)" maxlength="200" lang="fr"></div>
          }
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <div class="row between">
            @if (keys().length) {
              <button class="btn btn-secondary" [disabled]="busy()" (click)="nextKey()">{{ key() ? 'Autre phrase' : 'Traduire une phrase de l’assistant' }}</button>
            }
            @if (key()) { <button class="btn btn-ghost" [disabled]="busy()" (click)="key.set(null)">Phrase libre</button> }
            <span class="spacer"></span>
            <button class="btn btn-primary" [disabled]="text().trim().length < 2 || busy()" (click)="sendSentence()">{{ saving() ? 'Envoi…' : 'Envoyer' }}</button>
          </div>
        } @else {
          @if (review(); as r) {
            @if (r.type === 'recording') {
              <div><div class="small muted">Écoutez. La voix dit-elle exactement cette phrase, clairement ?</div>
                <p class="big mt-2" [attr.lang]="code(p.language)">{{ r.sentence?.text }}</p></div>
              <audio controls [src]="api.voiceUrl(r.audio!)" aria-label="Écouter la voix"></audio>
            } @else if (r.type === 'sentence') {
              <div><div class="small muted">Cette phrase est-elle correcte en {{ lower(p.language) }}, sans faute ni information personnelle ?</div>
                <p class="big mt-2" [attr.lang]="code(p.language)">{{ r.sentence?.text }}</p>
                @if (r.sentence?.key) { <p class="small muted mt-2">Doit vouloir dire : {{ phrases[r.sentence!.key] }}</p> }
                @else if (r.sentence?.french) { <p class="small muted mt-2">Sens indiqué : {{ r.sentence?.french }}</p> }</div>
            }
            @if (r.type) {
              @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
              <div class="answer">
                <button class="btn btn-primary" [disabled]="busy()" (click)="judge(r, true)"><nk-icon name="check" [size]="18" /> Oui</button>
                <button class="btn btn-secondary" [disabled]="busy()" (click)="judge(r, false)"><nk-icon name="x" [size]="18" /> Non</button>
              </div>
              <button class="btn btn-ghost" [disabled]="busy()" (click)="nextReview()">Je ne sais pas, passer</button>
            } @else {
              <p>Rien à vérifier pour le moment. Merci ! Revenez plus tard.</p>
            }
          }
        }
      </div></div>

      <div class="card"><div class="card-header"><h2 class="card-title">Vos choix</h2></div><div class="body">
        <div class="seg langs" role="radiogroup" aria-label="Langue de vos envois">
          @for (l of languages; track l) {
            <button role="radio" [attr.aria-checked]="p.language === l" [class.sel]="p.language === l" [disabled]="busy()" (click)="setLanguage(l)">{{ label(l) }}</button>
          }
        </div>
        <label class="row check-line"><input type="checkbox" [checked]="p.training" [disabled]="busy()" (change)="setTraining($event)">
          <span>Mes envois peuvent servir à entraîner une intelligence artificielle. Retirer cet accord les sort de tout prochain export ;
            une intelligence artificielle déjà entraînée ne peut pas oublier ce qu'elle a appris.</span></label>
        <div class="row between flush">
          <button class="btn btn-secondary btn-sm" (click)="handOver()">Passer la main à une autre personne</button>
          @if (!confirmErase()) { <button class="btn btn-ghost btn-sm" (click)="confirmErase.set(true)"><nk-icon name="trash" [size]="16" /> Effacer tous mes envois</button> }
          @else { <button class="btn btn-danger btn-sm" [disabled]="busy()" (click)="erase()">Confirmer : tout effacer</button> }
        </div>
        <p class="small muted">« Passer la main » garde vos envois, mais ce téléphone ne pourra plus les effacer. Pour les effacer plus tard,
          faites-le avant, ou écrivez au contact indiqué dans <a class="link" routerLink="/donnees-personnelles">Vos données personnelles</a>.</p>
      </div></div>
    } @else if (!fatal()) { <p class="muted">Chargement…</p> }
  </main>`,
})
export class ContributePage implements OnDestroy {
  protected readonly api = inject(ApiService);
  protected readonly off = inject(OfflineService);
  protected readonly demo = environment.demo;
  protected readonly phrases = PHRASES;
  protected readonly languages: CollectLanguage[] = ['EWE', 'KBP'];
  protected readonly canRecord = SoundRecorder.supported;
  /** Langue proposée par le lien (?langue=ewe ou kabye). */
  readonly langue = input<string>();

  protected readonly state = signal<'loading' | 'intro' | 'in'>(localStorage.getItem(COLLECT_KEY) ? 'loading' : 'intro');
  protected readonly me = signal<CollectProfile | null>(null);
  protected readonly stats = signal<CollectStats | null>(null);
  protected readonly fatal = signal('');
  protected readonly error = signal('');
  protected readonly thanks = signal('');
  protected readonly saving = signal(false);
  protected readonly loading = signal(false);

  protected readonly language = signal<CollectLanguage | null>(null);
  protected readonly name = signal('');
  protected readonly adult = signal(false);
  protected readonly consent = signal(false);
  protected readonly training = signal(false);

  protected readonly tab = signal<Tab>('lire');
  protected readonly toRead = signal<CollectSentence | null>(null);
  protected readonly review = signal<CollectReviewItem | null>(null);
  protected readonly keys = signal<string[]>([]);
  protected readonly key = signal<string | null>(null);
  protected readonly text = signal('');
  protected readonly french = signal('');
  protected readonly confirmErase = signal(false);

  protected readonly sound = signal<string | null>(null);
  protected readonly recorder = new SoundRecorder((s) => this.sound.set(s));
  protected readonly recording = this.recorder.recording;
  protected readonly busy = computed(() => this.saving() || this.recording());

  constructor() {
    if (this.state() === 'loading') this.loadMe();
    else this.loadStats();
    queueMicrotask(() => {
      const wanted = this.langue()?.toLowerCase();
      if (wanted?.startsWith('ew')) this.language.set('EWE');
      if (wanted?.startsWith('kab') || wanted === 'kbp') this.language.set('KBP');
    });
  }

  protected label(l: CollectLanguage) { return l === 'EWE' ? 'Éwé' : 'Kabyè'; }
  protected lower(l: CollectLanguage) { return LANGS[l].label; }
  protected code(l: CollectLanguage) { return LANGS[l].code; }
  protected letters(l: CollectLanguage) { return LANGS[l].letters; }
  protected insert(box: HTMLTextAreaElement, c: string) { return insertLetter(box, c); }

  private loadStats() { this.api.collectStats().subscribe({ next: (s) => this.stats.set(s), error: () => {} }); }

  protected loadMe() {
    this.fatal.set('');
    this.api.collectMe().subscribe({
      next: (p) => this.enter(p),
      error: (e) => {
        if (e.status === 401 || e.status === 403) { localStorage.removeItem(COLLECT_KEY); this.state.set('intro'); this.loadStats(); }
        else this.fatal.set(errorMessage(e));
      },
    });
  }

  private enter(p: CollectProfile) {
    this.me.set(p);
    this.state.set('in');
    this.open(this.tab());
  }

  protected join() {
    const language = this.language();
    if (!language) return;
    this.saving.set(true);
    this.error.set('');
    this.api.collectJoin({ language, name: this.name().trim(), adult: this.adult(), consent: this.consent(), training: this.training() }).subscribe({
      next: ({ secret, ...p }) => { localStorage.setItem(COLLECT_KEY, secret); this.saving.set(false); this.enter(p); },
      error: (e) => { this.saving.set(false); this.error.set(errorMessage(e)); },
    });
  }

  protected open(tab: Tab) {
    this.tab.set(tab);
    this.error.set('');
    this.confirmErase.set(false);
    if (tab === 'lire') this.nextRead();
    if (tab === 'verifier') this.nextReview();
    if (tab === 'ecrire') {
      this.loading.set(true);
      this.api.collectToWrite().subscribe({
        next: (r) => { this.keys.set(r.keys); this.key.set(r.keys[0] ?? null); this.loading.set(false); },
        error: (e) => this.failed(e),
      });
    }
  }

  private failed(e: unknown) {
    this.thanks.set('');
    this.loading.set(false);
    this.saving.set(false);
    this.error.set(errorMessage(e));
  }

  protected nextRead() {
    this.sound.set(null);
    this.error.set('');
    this.loading.set(true);
    this.api.collectRead().subscribe({ next: (r) => { this.toRead.set(r.sentence); this.loading.set(false); }, error: (e) => this.failed(e) });
  }

  protected nextReview() {
    this.error.set('');
    this.loading.set(true);
    this.api.collectToReview().subscribe({ next: (r) => { this.review.set(r); this.loading.set(false); }, error: (e) => this.failed(e) });
  }

  protected nextKey() {
    const all = this.keys();
    this.key.set(all[(all.indexOf(this.key() ?? '') + 1) % all.length] ?? null);
  }

  protected async toggle() {
    this.error.set('');
    this.error.set(await this.recorder.toggle());
  }

  /** Après chaque envoi : le compteur à jour et un mot de remerciement. */
  private sent(message: string, then: () => void) {
    this.saving.set(false);
    this.thanks.set(message);
    this.api.collectMe().subscribe({ next: (p) => this.me.set(p), error: () => {} });
    then();
  }

  protected sendVoice(s: CollectSentence) {
    const sound = this.sound();
    if (!sound) return;
    this.saving.set(true);
    this.error.set('');
    this.api.collectRecording(s.id, sound).subscribe({
      next: () => this.sent('Merci ! Votre voix est envoyée. Deux autres participants vont l’écouter.', () => this.nextRead()),
      error: (e) => this.failed(e),
    });
  }

  protected sendSentence() {
    const key = this.key() ?? '';
    this.saving.set(true);
    this.error.set('');
    this.api.collectSentence({ text: this.text(), french: key ? PHRASES[key] : this.french(), key }).subscribe({
      next: () => this.sent('Merci ! Votre phrase est envoyée. D’autres participants vont la relire puis la lire à voix haute.', () => {
        this.text.set('');
        this.french.set('');
        if (key) { this.keys.update((k) => k.filter((x) => x !== key)); this.key.set(this.keys()[0] ?? null); }
      }),
      error: (e) => this.failed(e),
    });
  }

  protected judge(r: CollectReviewItem, agree: boolean) {
    this.saving.set(true);
    this.error.set('');
    this.api.collectReview(r.type === 'recording' ? { recording: r.id, agree } : { sentence: r.id, agree }).subscribe({
      next: () => this.sent('Merci pour votre avis.', () => this.nextReview()),
      error: (e) => { this.failed(e); if (e.status === 400) this.nextReview(); }, // déjà vérifié ou retiré : élément suivant
    });
  }

  protected setTraining(e: Event) {
    const box = e.target as HTMLInputElement;
    this.saving.set(true);
    this.api.collectUpdate({ training: box.checked }).subscribe({
      next: (p) => { this.saving.set(false); this.me.set(p); this.thanks.set(p.training ? 'Accord pour l’entraînement enregistré.' : 'Accord pour l’entraînement retiré.'); },
      error: (err) => { box.checked = !box.checked; this.failed(err); },
    });
  }

  protected setLanguage(l: CollectLanguage) {
    if (this.me()?.language === l) return;
    this.saving.set(true);
    this.api.collectUpdate({ language: l }).subscribe({
      next: (p) => { this.saving.set(false); this.thanks.set(''); this.enter(p); },
      error: (e) => this.failed(e),
    });
  }

  private reset() {
    localStorage.removeItem(COLLECT_KEY);
    this.me.set(null);
    this.thanks.set('');
    this.sound.set(null);
    this.adult.set(false);
    this.consent.set(false);
    this.training.set(false);
    this.name.set('');
    this.state.set('intro');
    this.loadStats();
    scrollTo({ top: 0 });
  }

  protected handOver() { this.reset(); }

  protected erase() {
    this.saving.set(true);
    this.api.collectForget().subscribe({
      next: () => { this.saving.set(false); this.reset(); this.thanks.set('Tous vos envois ont été effacés.'); },
      error: (e) => this.failed(e),
    });
  }

  protected leaving(e: Event) { if (this.sound() || this.text().trim() || this.busy()) e.preventDefault(); }

  ngOnDestroy() { this.recorder.close(); }
}
