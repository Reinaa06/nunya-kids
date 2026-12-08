import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { errorMessage } from '../../core/api.service';
import { ASK_CARDS, LOCAL_LANGS, LocalLang, PHRASES } from '../../core/assistant/local-voice';
import { LocalVoiceService } from '../../core/assistant/local-voice.service';
import { GiftInfo, GiftLanguage, VoiceGiftService } from '../../core/assistant/voice-gift.service';
import { OfflineService } from '../../core/offline/offline.service';
import { Icon } from '../../shared/icon';
import { LANGS, MAX_SECONDS, SoundRecorder, insertLetter } from '../../shared/recorder';

const CODE: Record<LocalLang, GiftLanguage> = { ee: 'EWE', kbp: 'KBP' };
/** Phrases des cartes d'abord : ce sont celles que les parents touchent le plus. */
const ORDER = [...ASK_CARDS.map((c) => c.key), ...Object.keys(PHRASES).filter((k) => !ASK_CARDS.some((c) => c.key === k))];
const STATE: Record<GiftInfo['state'], string> = { pending: 'En attente du réseau', sent: 'Envoyée', refused: 'Refusée' };

/**
 * Don de voix, proposé quand la famille choisit l'éwé ou le kabyè dans l'assistant.
 * 1. Proposition : ce que cela implique, et un choix clair (accepter ou non). Rien n'est enregistré avant l'accord.
 * 2. Après l'accord seulement, le micro s'affiche : prêt, enregistrement (durée), réécoute, recommencer ou annuler.
 * 3. Le don est gardé sur le téléphone puis envoyé (VoiceGiftService), même après une coupure de réseau.
 */
@Component({
  selector: 'nk-voice-gift',
  imports: [FormsModule, RouterLink, Icon, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host{display:block}
    .gift{display:flex;flex-direction:column;gap:12px;padding:18px 20px;border-top:1px solid var(--border);background:var(--surface-2)}
    h2{font-size:var(--t-lg);margin:0} h2:focus{outline:none}
    .gift p{margin:0}
    .phrase{padding:12px 14px;border-radius:var(--radius);background:var(--surface);border:1px solid var(--border)}
    .phrase b{display:block;font-size:var(--t-lg);line-height:1.4;color:var(--ink)}
    .rec{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center}
    .mic{width:88px;height:88px;border-radius:50%;border:0;background:var(--accent);color:#fff;display:grid;place-items:center;cursor:pointer;position:relative}
    .mic.on{background:var(--danger)}
    .mic.on::after{content:'';position:absolute;inset:-8px;border-radius:50%;border:3px solid var(--danger);animation:pulse 1.2s ease-out infinite}
    @keyframes pulse{from{transform:scale(.92);opacity:1}to{transform:scale(1.25);opacity:0}}
    @media (prefers-reduced-motion: reduce){.mic.on::after{animation:none}}
    .timer{font:700 var(--t-xl)/1 var(--font-title);font-variant-numeric:tabular-nums}
    audio{width:100%}
    .file{position:relative;overflow:hidden} .file input{position:absolute;inset:0;opacity:0;cursor:pointer}
    .file:focus-within{outline:3px solid var(--accent-text);outline-offset:2px}
    .letters{display:flex;flex-wrap:wrap;gap:6px}.letters button{min-width:44px;min-height:44px;font-size:var(--t-lg)}
    .mine{display:flex;flex-direction:column;gap:6px}
    .mine li{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:var(--t-sm)}
    .mine li span:first-child{flex:1;min-width:12ch}
  `,
  template: `
  <section class="gift" [attr.aria-labelledby]="'gift-title-' + lang()">
    @if (step() === 'offer') {
      <h2 #title tabindex="-1" [id]="'gift-title-' + lang()">Vous parlez {{ label() }} ? Donnez votre voix</h2>
      <p>Aidez NUNYA KIDS à parler {{ label() }} aux parents qui ne lisent pas le français.
        Vous lisez une phrase de l'assistant en français et vous la dites à voix haute en {{ label() }}.</p>
      <ul class="bullets tight small">
        <li>Rien n'est enregistré tant que vous n'avez pas accepté et appuyé sur le micro.</li>
        <li>Votre voix est gardée sur ce téléphone, puis envoyée à l'équipe NUNYA KIDS dès qu'il y a du réseau.</li>
        <li>Une personne qui parle {{ label() }} l'écoute avant tout usage. Si elle est retenue, d'autres familles l'entendront dans l'assistant. Jamais de traduction par une machine.</li>
        <li>Ne dites aucune information personnelle : ni nom, ni adresse, ni numéro, ni maladie.</li>
        <li>Vous pouvez retirer chaque don à tout moment, ici ou dans « Vos données personnelles ».</li>
      </ul>
      @if (demo) { <p class="small muted">Démonstration : votre voix reste dans ce navigateur et n'est envoyée à personne.</p> }
      <label class="row check-line"><input type="checkbox" [ngModel]="adult()" (ngModelChange)="adult.set($event)">
        <span>J'ai 18 ans ou plus et je parle {{ label() }}.</span></label>
      <label class="row check-line"><input type="checkbox" [ngModel]="consent()" (ngModelChange)="consent.set($event)">
        <span>J'accepte que ma voix soit écoutée par l'équipe NUNYA KIDS et, si elle est retenue, utilisée dans l'assistant des familles. <b>Obligatoire.</b></span></label>
      <label class="row check-line"><input type="checkbox" [ngModel]="training()" (ngModelChange)="training.set($event)">
        <span>J'accepte aussi qu'elle serve plus tard à entraîner une intelligence artificielle qui parle {{ label() }}. <b>Facultatif.</b></span></label>
      <div class="row">
        <button class="btn btn-primary" [disabled]="!adult() || !consent()" (click)="accept()"><nk-icon name="mic" [size]="16" /> Oui, je donne ma voix</button>
        <button class="btn btn-secondary" (click)="decline()">Non merci</button>
      </div>
      @if (!adult() || !consent()) { <p class="small muted">Cochez les deux premières cases pour accepter.</p> }
    } @else {
      <div class="row"><h2 #title tabindex="-1" class="grow" [id]="'gift-title-' + lang()">Donner ma voix en {{ label() }}</h2>
        <button class="btn btn-ghost btn-sm" [disabled]="recording() || saving()" (click)="finish()">Terminer</button></div>
      @if (off.offline()) { <div class="alert alert-warn" role="status"><nk-icon name="offline" [size]="16" />
        <span>Hors connexion : votre voix sera gardée sur ce téléphone et partira au retour du réseau.</span></div> }
      @if (!gifts.persistent()) { <div class="alert alert-warn" role="status"><nk-icon name="info" [size]="16" />
        <span>Ce navigateur ne peut pas garder votre voix si vous fermez l'application : restez sur cette page jusqu'à l'envoi.</span></div> }
      <div aria-live="polite">@if (thanks()) { <div class="alert alert-success"><nk-icon name="check" [size]="16" /><span>{{ thanks() }}</span></div> }</div>

      @if (key(); as k) {
        <div class="phrase"><span class="small muted">Dites cette phrase en {{ label() }}, avec vos mots, calmement :</span>
          <b lang="fr">{{ phrases[k] }}</b></div>
        <div class="rec">
          @if (canRecord) {
            <button type="button" class="mic" [class.on]="recording()" [disabled]="saving()" (click)="toggle()"
              [attr.aria-pressed]="recording()" [attr.aria-label]="recording() ? 'Arrêter l’enregistrement' : 'Commencer l’enregistrement'">
              <nk-icon [name]="recording() ? 'stop' : 'mic'" [size]="36" /></button>
            <span aria-live="polite">
              @if (recording()) { <span class="timer">{{ clock(recorder.seconds()) }}</span> / {{ clock(max) }} · Parlez, puis appuyez pour arrêter }
              @else if (sound()) { Écoutez-vous, puis envoyez ou recommencez }
              @else { Prêt : appuyez sur le micro pour parler. La première fois, le navigateur demande d'autoriser le micro. }
            </span>
          } @else {
            <p class="small">Ce navigateur ne permet pas d'enregistrer au micro. Vous pouvez choisir un enregistrement fait avec le téléphone
              (dictaphone, note vocale), ou ouvrir <a routerLink="/preter-ma-voix" [queryParams]="{ langue: lang() === 'ee' ? 'ewe' : 'kabye' }">« Prêter ma voix »</a> dans un autre navigateur.</p>
          }
          @if (!recording()) {
            @if (sound(); as a) { <audio controls [src]="a" aria-label="Réécouter votre voix"></audio> }
            <span class="btn btn-secondary btn-sm file">Choisir un audio du téléphone
              <input type="file" accept="audio/*,.opus,.m4a" aria-label="Choisir un audio du téléphone" [disabled]="saving()" (change)="recorder.pick($event)"></span>
          }
        </div>
        <details>
          <summary class="small">Écrire aussi la phrase en {{ label() }} (facultatif)</summary>
          <div class="form-group mt-2"><label [for]="'gift-text-' + lang()">Votre phrase écrite en {{ label() }}</label>
            <textarea #box [id]="'gift-text-' + lang()" [ngModel]="text()" (ngModelChange)="text.set($event)" maxlength="400" [attr.lang]="lang()" rows="2"></textarea>
            <div class="letters" role="group" aria-label="Lettres spéciales">
              @for (c of letters(); track c) { <button type="button" class="btn btn-secondary btn-sm" (click)="text.set(insert(box, c))">{{ c }}</button> }</div></div>
        </details>
        @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
        <div class="row between">
          <button class="btn btn-secondary" [disabled]="recording() || saving()" (click)="next()">Autre phrase</button>
          @if (sound()) { <button class="btn btn-ghost" [disabled]="saving()" (click)="discard()">Recommencer</button> }
          <span class="spacer"></span>
          <button class="btn btn-primary" [disabled]="!sound() || recording() || saving()" (click)="send()">{{ saving() ? 'Enregistrement…' : 'Envoyer ma voix' }}</button>
        </div>
      } @else {
        <p>Merci ! Toutes les phrases de l'assistant ont déjà une voix en {{ label() }}, ou vous les avez déjà données.</p>
      }

      @if (mine().length) {
        <div class="mine">
          <b class="small">Vos dons en {{ label() }}{{ gifts.waiting() ? ' · ' + gifts.waiting() + ' en attente du réseau' : '' }}</b>
          <ul class="mine">
            @for (g of mine().slice(0, 5); track g.client_id) {
              <li><span>« {{ phrases[g.key] }} » · {{ g.recorded_at | date: 'd MMM, HH:mm' }}</span>
                <span class="badge" [class.badge-success]="g.state === 'sent'" [class.badge-warn]="g.state === 'pending'" [class.badge-neutral]="g.state === 'refused'">{{ stateLabel(g) }}</span>
                <button class="btn btn-ghost btn-sm" [disabled]="saving()" (click)="remove(g)"><nk-icon name="trash" [size]="14" /> Retirer</button>
                @if (g.error) { <span class="small muted">{{ g.error }}</span> }</li>
            }
          </ul>
        </div>
      }
    }
  </section>`,
})
export class VoiceGiftPanel implements OnDestroy {
  /** Langue choisie dans l'assistant. */
  readonly lang = input.required<LocalLang>();
  /** L'utilisateur a refusé ou a terminé. */
  readonly closed = output<'declined' | 'done'>();

  protected readonly gifts = inject(VoiceGiftService);
  protected readonly off = inject(OfflineService);
  private readonly voice = inject(LocalVoiceService);
  protected readonly demo = environment.demo;
  protected readonly phrases = PHRASES;
  protected readonly canRecord = SoundRecorder.supported;
  protected readonly max = MAX_SECONDS;
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  protected readonly step = signal<'offer' | 'record'>('offer');
  protected readonly adult = signal(false);
  protected readonly consent = signal(false);
  protected readonly training = signal(false);
  private consentedAt = '';

  protected readonly label = computed(() => LOCAL_LANGS[this.lang()].label.toLowerCase());
  protected readonly letters = computed(() => LANGS[CODE[this.lang()]].letters);
  protected readonly mine = computed(() => this.gifts.items().filter((g) => g.language === CODE[this.lang()]));
  /** Phrases qui n'ont ni voix publiée ni don de cette personne. */
  private readonly todo = computed(() => {
    const given = new Set(this.mine().filter((g) => g.state !== 'refused').map((g) => g.key));
    return ORDER.filter((k) => !given.has(k) && !this.voice.text(this.lang(), k));
  });
  private readonly skipped = signal<string[]>([]);
  protected readonly key = computed(() => {
    const list = this.todo();
    return list.find((k) => !this.skipped().includes(k)) ?? list[0] ?? null;
  });

  protected readonly sound = signal<string | null>(null);
  private blob: Blob | null = null;
  private duration = 0;
  protected readonly recorder = new SoundRecorder((url, blob, ms) => { this.sound.set(url); this.blob = blob; this.duration = ms; });
  protected readonly recording = this.recorder.recording;
  protected readonly text = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly thanks = signal('');

  constructor() {
    afterNextRender(() => this.title()?.nativeElement.focus());
  }

  protected accept() {
    if (!this.adult() || !this.consent()) return;
    this.consentedAt = new Date().toISOString();
    this.step.set('record');
    setTimeout(() => this.title()?.nativeElement.focus());
  }

  protected decline() { this.closed.emit('declined'); }
  protected finish() { this.recorder.close(); this.closed.emit('done'); }

  protected async toggle() {
    this.error.set('');
    this.thanks.set('');
    if (!this.recording()) this.discard();
    this.error.set(await this.recorder.toggle());
  }

  protected discard() { this.sound.set(null); this.blob = null; this.duration = 0; }

  protected next() {
    const k = this.key();
    this.discard();
    this.text.set('');
    this.error.set('');
    if (k) this.skipped.update((s) => (s.length + 1 >= this.todo().length ? [] : [...s, k]));
  }

  protected async send() {
    const k = this.key();
    if (!k || !this.blob) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const sent = await this.gifts.save({ language: CODE[this.lang()], key: k, text: this.text(), blob: this.blob,
        duration_ms: this.duration, training: this.training(), consented_at: this.consentedAt });
      this.thanks.set(sent ? 'Merci ! Votre voix est envoyée. Elle sera écoutée avant tout usage.'
        : 'Merci ! Votre voix est gardée sur ce téléphone. Elle partira au retour du réseau.');
      this.discard();
      this.text.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(g: GiftInfo) {
    this.error.set('');
    try { await this.gifts.remove(g.client_id); this.thanks.set('Don retiré.'); }
    catch (e) { this.error.set(errorMessage(e)); }
  }

  protected stateLabel(g: GiftInfo) { return STATE[g.state]; }
  protected clock(s: number) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  protected insert(box: HTMLTextAreaElement, c: string) { return insertLetter(box, c); }

  ngOnDestroy() { this.recorder.close(); }
}
