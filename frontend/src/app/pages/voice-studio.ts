import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApiService, errorMessage } from '../core/api.service';
import { PHRASES } from '../core/assistant/local-voice';
import { VoicePhrase } from '../core/models';
import { Icon, Logo } from '../shared/icon';

const KEYS = Object.keys(PHRASES);
const LANGS: Record<string, { label: string; letters: string[] }> = {
  EWE: { label: 'éwé', letters: ['ɖ', 'ɛ', 'ƒ', 'ɣ', 'ŋ', 'ɔ', 'ʋ'] },
  KBP: { label: 'kabyè', letters: ['ɖ', 'ɛ', 'ɣ', 'ɩ', 'ñ', 'ŋ', 'ɔ', 'ʊ'] },
};
const MAX_SECONDS = 30;
/** Formats lus par le plus de téléphones d'abord. */
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'];
/** Certains téléphones n'indiquent pas le type d'un fichier audio (notes vocales WhatsApp). */
const TYPES: Record<string, string> = { opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav', webm: 'audio/webm' };

/** Traduction et enregistrement des phrases, une par une, par une personne qui parle la langue (lien sans compte). */
@Component({
  selector: 'nk-voice-studio',
  imports: [FormsModule, Icon, Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'leaving($event)' },
  styles: `.page{max-width:560px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
    .body{padding:20px;display:flex;flex-direction:column;gap:16px}
    .fr{font-size:20px;font-weight:700;line-height:1.4;color:var(--ink);margin:0}
    textarea{font-size:17px;min-height:88px}
    .letters{display:flex;flex-wrap:wrap;gap:6px}.letters button{min-width:44px;min-height:44px;font-size:18px}
    .rec{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
    .mic{width:92px;height:92px;border-radius:50%;border:0;background:var(--accent);color:#fff;display:grid;place-items:center;cursor:pointer}
    .mic.on{background:var(--danger)} .mic:disabled{opacity:.5}
    .btn{justify-content:center} audio{width:100%} .file{position:relative;overflow:hidden} .file input{position:absolute;inset:0;opacity:0;cursor:pointer}
    .file:focus-within{outline:3px solid var(--accent-text);outline-offset:2px}
    .todo{text-align:left;width:100%;justify-content:flex-start;white-space:normal}`,
  template: `
  <div class="top-bar"><span class="logo"><nk-logo [size]="34" /><div><span>NUNYA KIDS</span><small>Voix en {{ lang()?.label ?? 'langue locale' }}</small></div></span></div>
  <main class="main page" id="contenu">
    @if (fatal()) { <div class="alert alert-warn" role="alert"><nk-icon name="info" [size]="16" /><span>{{ fatal() }}</span></div> }
    @else if (lang(); as l) {
      @if (!started()) {
        <div class="card"><div class="body">
          <h1 class="fr">Prêtez votre voix en {{ l.label }}</h1>
          <p style="margin:0">Vous allez traduire et lire {{ keys.length }} petites phrases. Elles aideront des parents qui ne lisent pas le français. Vous pouvez vous arrêter et revenir plus tard.</p>
          <div class="form-group"><label for="n">Votre nom</label><input id="n" [ngModel]="speaker()" (ngModelChange)="speaker.set($event)" maxlength="80" autocomplete="name"></div>
          <label class="row" style="align-items:flex-start;flex-wrap:nowrap"><input type="checkbox" [ngModel]="consent()" (ngModelChange)="consent.set($event)" style="width:22px;height:22px;flex:none">
            <span>J'ai 18 ans ou plus. J'accepte que mon nom soit gardé par NUNYA KIDS et que ma voix soit écoutée par les familles. Je peux demander à tout moment de retirer mes enregistrements.</span></label>
          <button class="btn btn-primary" [disabled]="speaker().trim().length < 2 || !consent()" (click)="start()">Commencer</button>
        </div></div>
      } @else {
        <div><div class="small muted">Phrases enregistrées : {{ done() }} sur {{ keys.length }}</div>
          <div class="progress" style="margin-top:6px"><div class="progress-bar green" [style.width.%]="done() / keys.length * 100"></div></div></div>
        @if (key(); as k) {
          <div class="card"><div class="body">
            <div><div class="small muted">Phrase {{ index() + 1 }}{{ k.startsWith('carte_') ? ' · nom d’un bouton' : '' }}</div>
              <p class="fr">{{ phrases[k] }}</p></div>
            <div class="form-group"><label for="t">1. Écrivez en {{ l.label }} (si vous savez l'écrire)</label>
              <textarea id="t" #box [ngModel]="text()" (ngModelChange)="text.set($event)" maxlength="400" [attr.lang]="language() === 'EWE' ? 'ee' : 'kbp'"></textarea>
              <div class="letters" role="group" aria-label="Lettres spéciales">
                @for (c of l.letters; track c) { <button type="button" class="btn btn-secondary btn-sm" (click)="insert(box, c)">{{ c }}</button> }</div></div>
            <div class="rec">
              <b>2. Dites la phrase en {{ l.label }}</b>
              @if (canRecord) {
                <button type="button" class="mic" [class.on]="recording()" [disabled]="saving()" (click)="toggle()" [attr.aria-label]="recording() ? 'Arrêter' : 'Parler'">
                  <nk-icon [name]="recording() ? 'stop' : 'mic'" [size]="38" /></button>
                <span aria-live="polite">{{ recording() ? 'Parlez, puis appuyez pour arrêter' : current()?.audio ? 'Appuyez pour recommencer' : 'Appuyez pour parler' }}</span>
              }
              @if (!recording()) {
                @if (current()?.audio; as a) { <audio controls [src]="api.voiceUrl(a)" aria-label="Écouter votre enregistrement"></audio> }
                <span class="btn btn-secondary btn-sm file">Choisir un audio du téléphone
                  <input type="file" accept="audio/*,.opus,.m4a" aria-label="Choisir un audio du téléphone" [disabled]="saving()" (change)="pick($event)"></span>
              }
            </div>
            @if (error()) { <div class="form-error" role="alert">{{ error() }}
              @if (pending()) { <button class="btn btn-secondary btn-sm" (click)="sendSound()">Réessayer</button> }</div> }
            <div class="row" style="justify-content:space-between">
              <button class="btn btn-secondary" [disabled]="busy() || index() === 0" (click)="go(index() - 1)">Précédent</button>
              <button class="btn btn-primary" [disabled]="busy()" (click)="go(index() + 1)">{{ saving() ? 'Envoi…' : 'Suivant' }}</button></div>
          </div></div>
        } @else {
          <div class="card"><div class="body">
            @if (missing().length) {
              <h1 class="fr">Il reste {{ missing().length }} phrase{{ missing().length > 1 ? 's' : '' }} sans voix</h1>
              @for (k of missing(); track k) { <button class="btn btn-secondary todo" (click)="open(keys.indexOf(k))">{{ phrases[k] }}</button> }
            } @else {
              <h1 class="fr">Merci {{ speaker() }} !</h1>
              <p style="margin:0">Toutes les phrases sont enregistrées. Elles seront écoutées par une autre personne avant d'arriver chez les familles.</p>
            }
            <button class="btn btn-secondary" (click)="open(0)">Revoir les phrases</button>
          </div></div>
        }
      }
    } @else { <p class="muted">Chargement…</p> }
  </main>`,
})
export class VoiceStudioPage implements OnDestroy {
  protected readonly api = inject(ApiService);
  private readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token')!;
  protected readonly phrases = PHRASES;
  protected readonly keys = KEYS;
  protected readonly canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  protected readonly language = signal('');
  protected readonly lang = computed(() => LANGS[this.language()]);
  protected readonly fatal = signal('');
  protected readonly error = signal('');
  protected readonly speaker = signal(localStorage.getItem('nk-voice-name') ?? '');
  protected readonly consent = signal(false);
  protected readonly started = signal(false);
  private readonly saved = signal<Record<string, VoicePhrase>>({});
  protected readonly index = signal(0);
  protected readonly key = computed<string | undefined>(() => KEYS[this.index()]);
  protected readonly current = computed<VoicePhrase | undefined>(() => this.saved()[this.key() ?? '']);
  protected readonly text = signal('');
  protected readonly recording = signal(false);
  protected readonly saving = signal(false);
  /** Son pas encore reçu par le serveur : gardé à l'écran pour pouvoir le renvoyer. */
  protected readonly pending = signal<string | null>(null);
  protected readonly busy = computed(() => this.recording() || this.saving());
  protected readonly missing = computed(() => KEYS.filter((k) => !this.saved()[k]?.audio));
  protected readonly done = computed(() => KEYS.length - this.missing().length);
  private recorder: MediaRecorder | null = null;
  private timer = 0;
  private closed = false;

  constructor() {
    this.api.voiceStudio(this.token).subscribe({
      next: (r) => { this.saved.set(Object.fromEntries(r.phrases.map((p) => [p.key, p]))); this.language.set(r.language); },
      error: (e) => this.fatal.set(errorMessage(e)),
    });
  }

  protected start() {
    localStorage.setItem('nk-voice-name', this.speaker().trim());
    this.started.set(true);
    this.open(this.missing().length ? KEYS.indexOf(this.missing()[0]) : KEYS.length);
  }

  protected open(i: number) {
    this.index.set(i);
    this.text.set(this.current()?.text ?? '');
    this.error.set('');
    this.pending.set(null);
    scrollTo({ top: 0 });
  }

  /** Le texte est envoyé en changeant de phrase ; en cas d'échec, on reste sur la phrase. */
  protected go(i: number) {
    if (this.pending()) { this.error.set("Votre voix n'est pas encore envoyée."); return; }
    if (this.text().trim() === (this.current()?.text ?? '')) this.open(i);
    else this.send({ text: this.text() }, () => this.open(i));
  }

  protected insert(box: HTMLTextAreaElement, letter: string) {
    box.setRangeText(letter, box.selectionStart, box.selectionEnd, 'end');
    this.text.set(box.value);
    box.focus();
  }

  protected async toggle() {
    if (this.recorder) { this.recorder.stop(); return; }
    this.error.set('');
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
      this.error.set("Le micro est bloqué. Autorisez-le dans votre navigateur, ou choisissez un audio du téléphone.");
      return;
    }
    const stopMic = () => stream.getTracks().forEach((t) => t.stop());
    if (this.closed || this.recorder) { stopMic(); return; }
    const recorder = new MediaRecorder(stream, { mimeType: FORMATS.find((f) => MediaRecorder.isTypeSupported(f)), audioBitsPerSecond: 32000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => {
      clearTimeout(this.timer);
      stopMic();
      this.recorder = null;
      this.recording.set(false);
      if (!this.closed) this.read(new Blob(parts, { type: recorder.mimeType }));
    };
    this.recorder = recorder;
    recorder.start();
    this.recording.set(true);
    this.timer = window.setTimeout(() => recorder.stop(), MAX_SECONDS * 1000);
  }

  protected pick(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const type = TYPES[file.name.split('.').pop()!.toLowerCase()] ?? file.type;
    this.read(new Blob([file], { type }));
  }

  private read(sound: Blob) {
    const reader = new FileReader();
    reader.onload = () => { this.pending.set(reader.result as string); this.sendSound(); };
    reader.readAsDataURL(sound);
  }

  protected sendSound() {
    this.send({ audio: this.pending()!, text: this.text() }, () => this.pending.set(null));
  }

  private send(change: { text?: string; audio?: string }, then: () => void) {
    this.saving.set(true);
    this.error.set('');
    this.api.saveVoice(this.token, { key: this.key()!, speaker: this.speaker().trim(), consent: true, ...change }).subscribe({
      next: (p) => { this.saved.update((all) => ({ ...all, [p.key]: p })); this.saving.set(false); then(); },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
        if (e.status === 400) this.pending.set(null); // son refusé : le renvoyer ne servirait à rien
      },
    });
  }

  protected leaving(e: Event) { if (this.pending() || this.busy()) e.preventDefault(); }

  ngOnDestroy() { this.closed = true; this.recorder?.stop(); }
}
