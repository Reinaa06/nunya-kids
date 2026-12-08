import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { PHRASES } from '../../core/assistant/local-voice';
import { VoiceGift, VoicePhrase } from '../../core/models';
import { VoiceGiftService } from '../../core/assistant/voice-gift.service';
import { environment } from '../../../environments/environment';
import { Icon } from '../../shared/icon';
import { ConfirmService, PageHeader, ToastService } from '../../shared/ui';

const LANGS = [{ v: 'EWE', l: 'Éwé' }, { v: 'KBP', l: 'Kabyè' }] as const;

/** Voix en éwé et en kabyè : envoyer le lien d'enregistrement, écouter, puis publier. */
@Component({
  selector: 'nk-admin-voices',
  imports: [Icon, PageHeader, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.v{display:flex;flex-direction:column;gap:8px;padding:14px 20px;border-top:1px solid var(--border)} .v p{margin:0} .v audio{width:100%;max-width:420px;height:40px}
    .link-box{display:flex;flex-direction:column;gap:10px;padding:18px 20px} .link-box p{margin:0} .link-box input{width:100%}
    .card-intro{margin:0;padding:12px 20px 0}`,
  template: `
  <nk-page-header title="Voix éwé et kabyè" subtitle="Les phrases de l'assistant, traduites et dites par des personnes qui parlent la langue" />
  <div class="filters" role="group" aria-label="Langue">
    @for (l of langs; track l.v) { <button class="chip" [class.sel]="lang() === l.v" [attr.aria-pressed]="lang() === l.v" (click)="open(l.v)">{{ l.l }}</button> }
  </div>
  @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
  <div class="card">
    <div class="card-header"><span class="card-title grow">Dons des familles en {{ label().toLowerCase() }} · {{ giftsNew() }} à écouter</span>
      <button class="btn btn-secondary btn-sm" (click)="loadGifts(lang())"><nk-icon name="sync" [size]="14" /> Actualiser</button></div>
    <p class="small muted card-intro">Voix données depuis l'assistant, après l'accord de la famille. Aucun nom n'est montré.
      Écoutez avec une personne qui parle {{ label().toLowerCase() }} ; « Préparer pour publication » en fait l'essai de la phrase, à publier plus bas.</p>
    @for (g of gifts(); track g.id) {
      <div class="v">
        <div class="row"><b class="grow">{{ french[g.key] }}</b>
          <span class="badge" [class.badge-warn]="g.status === 'NEW'" [class.badge-success]="g.status === 'KEPT'" [class.badge-neutral]="g.status === 'REJECTED'">{{ g.status_label }}</span></div>
        @if (g.text) { <p>{{ g.text }}</p> }
        @if (sounds()[g.id]; as src) { <audio controls preload="none" [src]="src" [attr.aria-label]="'Écouter le don : ' + french[g.key]"></audio> }
        @else { <p class="small muted">Le son n'est pas disponible sur cet appareil.</p> }
        <div class="row"><span class="small muted grow">{{ g.duration_ms ? (g.duration_ms / 1000 | number: '1.0-0') + ' s · ' : '' }}{{ g.training ? 'accord pour l’entraînement d’une IA' : 'sans accord pour l’entraînement d’une IA' }}</span>
          <button class="btn btn-ghost btn-sm" (click)="giftAction(g, 'delete')"><nk-icon name="trash" [size]="14" /> Supprimer</button>
          @if (g.status !== 'REJECTED') { <button class="btn btn-secondary btn-sm" (click)="giftAction(g, 'reject')">Écarter</button> }
          @if (g.status !== 'REJECTED') { <button class="btn btn-primary btn-sm" (click)="giftAction(g, 'use')">Préparer pour publication</button> }</div>
      </div>
    } @empty { <p class="card-pad muted">Aucun don pour le moment.</p> }
  </div>
  @if (link()) {
    <div class="card"><div class="link-box">
      <b>Lien d'enregistrement en {{ label().toLowerCase() }}</b>
      <p class="small muted">Envoyez-le à une personne qui parle {{ label().toLowerCase() }}. Elle n'a pas besoin de compte. Il marche 30 jours.</p>
      @if (local) { <div class="alert alert-warn"><nk-icon name="info" [size]="16" /><span>{{ demo ? 'Démonstration : les enregistrements restent dans ce navigateur.' : "Le site n'est pas encore en ligne : ce lien marche seulement sur cet ordinateur." }}</span></div> }
      <input readonly [value]="link()" aria-label="Lien d'enregistrement" (focus)="$any($event.target).select()">
      <div class="row">
        <a class="btn btn-primary btn-sm" [href]="link()" target="_blank" rel="noopener"><nk-icon name="mic" [size]="14" /> Ouvrir</a>
        <button class="btn btn-secondary btn-sm" (click)="copy()">Copier</button>
        @if (!local) { <a class="btn btn-secondary btn-sm" [href]="whatsapp()" target="_blank" rel="noopener">Envoyer par WhatsApp</a> }
      </div></div></div>
    <div class="card">
      <div class="card-header"><span class="card-title grow">{{ online() }} en ligne · {{ drafts().length }} à vérifier · {{ keys.length - phrases().length }} à faire</span>
        <button class="btn btn-secondary btn-sm" (click)="open(lang())"><nk-icon name="sync" [size]="14" /> Actualiser</button>
        @if (drafts().length > 1) { <button class="btn btn-primary btn-sm" (click)="publish(drafts())">Tout publier</button> }</div>
      @for (k of keys; track k) {
        <div class="v">
          <div class="row"><b class="grow">{{ french[k] }}</b>
            @if (!byKey()[k]) { <span class="badge badge-neutral">À faire</span> }
            @else if (byKey()[k].published) { <span class="badge badge-success">En ligne</span> }
            @else { <span class="badge badge-warn">À vérifier</span> }</div>
          @if (byKey()[k]; as p) {
            @if (p.text) { <p>{{ p.text }}</p> }
            @if (p.audio) { <audio controls preload="none" [src]="api.voiceUrl(p.audio)" [attr.aria-label]="'Écouter : ' + french[k]"></audio> }
            <div class="row"><span class="small muted grow">{{ p.speaker }}{{ p.audio ? '' : ' · texte seulement' }}</span>
              <button class="btn btn-ghost btn-sm" (click)="remove(p)"><nk-icon name="trash" [size]="14" /> Retirer</button>
              @if (!p.published) { <button class="btn btn-primary btn-sm" (click)="publish([p])">Publier</button> }</div>
          }
        </div>
      }
    </div>
  }`,
})
export class AdminVoicesPage {
  protected readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  protected readonly demo = environment.demo;
  protected readonly local = environment.demo || ['localhost', '127.0.0.1'].includes(location.hostname);
  protected readonly langs = LANGS;
  protected readonly french = PHRASES;
  protected readonly keys = Object.keys(PHRASES);
  protected readonly lang = signal<string>('EWE');
  protected readonly label = computed(() => LANGS.find((l) => l.v === this.lang())!.l);
  protected readonly link = signal('');
  protected readonly whatsapp = computed(() => 'https://wa.me/?text=' + encodeURIComponent(`Bonjour, prêtez votre voix en ${this.label().toLowerCase()} à NUNYA KIDS : ${this.link()}`));
  protected readonly error = signal('');
  protected readonly phrases = signal<VoicePhrase[]>([]);
  protected readonly byKey = computed<Record<string, VoicePhrase>>(() => Object.fromEntries(this.phrases().map((p) => [p.key, p])));
  protected readonly drafts = computed(() => this.phrases().filter((p) => !p.published));
  protected readonly online = computed(() => this.phrases().length - this.drafts().length);

  private readonly local$ = inject(VoiceGiftService);
  protected readonly gifts = signal<VoiceGift[]>([]);
  protected readonly sounds = signal<Record<number, string>>({});
  protected readonly giftsNew = computed(() => this.gifts().filter((g) => g.status === 'NEW').length);

  constructor() { this.open('EWE'); }

  /** Dons des familles. En démonstration, le son est dans ce navigateur (« local:… »). */
  protected loadGifts(lang: string) {
    this.api.adminVoiceGifts(lang).subscribe({
      next: async (list) => {
        if (lang !== this.lang()) return;
        this.gifts.set(list);
        const urls: Record<number, string> = {};
        for (const g of list) {
          const a = g.audio ?? '';
          const url = a.startsWith('local:') ? await this.local$.soundUrl(a.slice(6)) : a ? this.api.voiceUrl(a) : null;
          if (url) urls[g.id] = url;
        }
        Object.values(this.sounds()).filter((u) => u.startsWith('blob:')).forEach((u) => URL.revokeObjectURL(u));
        this.sounds.set(urls);
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  protected async giftAction(g: VoiceGift, action: 'keep' | 'reject' | 'use' | 'delete') {
    const lang = this.lang();
    if (action === 'delete' && !await this.confirm.ask('Supprimer ce don de voix ? Il sera effacé pour de bon.', 'Supprimer')) return;
    if (action === 'use' && !await this.confirm.ask(`Une personne qui parle ${this.label().toLowerCase()} a-t-elle écouté ce don ? Il deviendra l'essai de cette phrase ; il n'arrivera chez les familles qu'après « Publier ».`, 'Oui, préparer', false)) return;
    const audio = action === 'use' && g.audio?.startsWith('local:') ? await this.local$.soundDataUrl(g.audio.slice(6)) ?? undefined : undefined;
    this.api.adminVoiceGift(g.id, action, audio).subscribe({
      next: () => {
        this.toast.ok({ keep: 'Don retenu.', reject: 'Don écarté.', use: 'Essai prêt : écoutez-le puis publiez-le plus bas.', delete: 'Don supprimé.' }[action]);
        this.loadGifts(lang);
        if (action === 'use') this.open(lang);
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected open(lang: string) {
    if (lang !== this.lang()) { this.link.set(''); this.phrases.set([]); this.gifts.set([]); this.sounds.set({}); }
    this.lang.set(lang);
    this.loadGifts(lang);
    this.error.set('');
    const fail = (e: unknown) => { if (lang === this.lang()) this.error.set(errorMessage(e)); };
    this.api.voiceLink(lang).subscribe({
      next: ({ token }) => this.api.voiceStudio(token).subscribe({
        next: (r) => {
          if (lang !== this.lang()) return;
          this.phrases.set(r.phrases);
          this.link.set(`${location.origin}${location.pathname}#/voix/${token}`);
        },
        error: fail,
      }),
      error: fail,
    });
  }

  protected copy() {
    navigator.clipboard?.writeText(this.link()).then(() => this.toast.ok('Lien copié.'), () => this.toast.error('Copiez le lien à la main.'));
  }

  protected async publish(list: VoicePhrase[]) {
    const lang = this.lang();
    const what = list.length > 1 ? `ces ${list.length} phrases` : 'cette phrase';
    if (!await this.confirm.ask(`Une deuxième personne qui parle ${this.label().toLowerCase()} a-t-elle écouté ${what} ? Les familles les entendront tout de suite.`, 'Oui, publier', false)) return;
    this.api.publishVoices(lang, Object.fromEntries(list.map((p) => [p.key, p.version]))).subscribe({
      next: ({ published }) => {
        if (published < list.length) this.toast.error('Une phrase a changé depuis votre écoute : vérifiez-la de nouveau.');
        else this.toast.ok('Publié.');
        this.open(lang);
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected async remove(p: VoicePhrase) {
    const lang = this.lang();
    if (!await this.confirm.ask('Retirer la traduction et la voix de cette phrase ?', 'Retirer')) return;
    this.api.deleteVoice(lang, p.key).subscribe({ next: () => this.open(lang), error: (e) => this.toast.error(errorMessage(e)) });
  }
}
