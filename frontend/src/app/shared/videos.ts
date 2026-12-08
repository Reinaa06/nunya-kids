import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ApiService, errorMessage } from '../core/api.service';
import { Video } from '../core/models';
import { OfflineService } from '../core/offline/offline.service';
import { Icon } from './icon';
import { Empty, ToastService } from './ui';
import { VideoCache } from './video-cache';

export const VIDEO_CATEGORIES = [
  { v: 'CHANSON', l: 'Chansons' }, { v: 'CHIFFRES', l: 'Chiffres' }, { v: 'LETTRES', l: 'Lettres' },
  { v: 'COULEURS', l: 'Couleurs' }, { v: 'CORPS', l: 'Corps et hygiène' }, { v: 'ANIMAUX', l: 'Animaux' },
] as const;
export const VIDEO_LANGUAGES = [{ v: 'FR', l: 'Français' }, { v: 'EWE', l: 'Éwé' }, { v: 'KBP', l: 'Kabyè' }, { v: 'GEJ', l: 'Mina' }] as const;

const PLAYER = 'https://www.youtube-nocookie.com';

/**
 * Vidéos éducatives : le lecteur YouTube ne se charge que lorsqu'on choisit une vidéo, et se ferme à la fin.
 * Les fichiers vidéo (.mp4, .webm) peuvent être gardés sur le téléphone pour être regardés sans internet.
 * `audience` : vidéos pour les enfants, ou conseils pour les femmes enceintes (intervenant, source et thème affichés).
 */
@Component({
  selector: 'nk-videos',
  imports: [Icon, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block', '(window:message)': 'onMessage($event)' },
  template: `
  @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
  @if (playing(); as v) {
    <div class="card">
      <div class="card-header">
        <button class="btn btn-secondary btn-sm" (click)="close()">← Vidéos</button>
        <span class="card-title grow">{{ v.title }}</span>
      </div>
      @if (v.speaker || v.source) {
        <p class="small muted" style="padding:0 20px">{{ v.speaker }}{{ v.speaker && v.source ? ' · ' : '' }}{{ v.source }}{{ v.theme ? ' · ' + v.theme : '' }}</p>
      }
      @if (v.file_url) {
        @if (local()) {
          <video class="video-frame" [src]="local()" controls autoplay playsinline (ended)="close()"></video>
        } @else if (off.offline()) {
          <nk-empty text="Cette vidéo n'est pas encore téléchargée sur le téléphone. Au retour d'internet, touchez « Garder sans internet » pour la regarder plus tard hors connexion." icon="offline" />
        } @else {
          <video class="video-frame" [src]="v.file_url" controls autoplay playsinline preload="metadata" (ended)="close()" (error)="error.set('La vidéo ne se lit pas : vérifiez la connexion.')"></video>
        }
      } @else if (off.offline()) { <nk-empty [text]="audience() === 'GROSSESSE' ? 'Cette vidéo YouTube a besoin d’internet : elle se lira au retour du réseau. En attendant, posez vos questions à votre sage-femme ou au centre de santé.' : 'Les vidéos YouTube ont besoin d’internet. Les vidéos marquées « Sans internet » se regardent hors connexion.'" icon="offline" /> }
      @else {
        <iframe #player class="video-frame" [title]="v.title" [src]="src()" (load)="listen()"
          allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      }
    </div>
  } @else {
    <div class="filters" role="group" [attr.aria-label]="audience() === 'GROSSESSE' ? 'Thème' : 'Type de vidéo'">
      @for (c of categories(); track c.v) { <button class="chip" [class.sel]="cat() === c.v" [attr.aria-pressed]="cat() === c.v" (click)="cat.set(c.v)">{{ c.l }}</button> }
    </div>
    <div class="filters mt-3" role="group" aria-label="Langue">
      @for (l of languages(); track l.v) { <button class="chip" [class.sel]="lang() === l.v" [attr.aria-pressed]="lang() === l.v" (click)="lang.set(l.v)">{{ l.l }}</button> }
    </div>
    @if (cache.saved().size) {
      <p class="small muted mt-3"><nk-icon name="download" [size]="13" /> {{ cache.saved().size }} vidéo{{ cache.saved().size > 1 ? 's gardées' : ' gardée' }} sur ce téléphone{{ cache.free() !== null ? ' · environ ' + mb(cache.free()!) + ' encore libres pour l’application' : '' }}.</p>
    }
    <div class="content-grid mt-4">
      @for (v of visible(); track v.id) {
        <div class="card video-card">
          <button class="video-open" (click)="play(v)">
            <span class="video-thumb" aria-hidden="true"><nk-icon name="play" [size]="34" />
              @if (v.youtube_id) {
                <img [src]="'https://i.ytimg.com/vi/' + v.youtube_id + '/mqdefault.jpg'" alt="" loading="lazy" referrerpolicy="no-referrer"
                  (error)="$any($event.target).hidden = true">
              }</span>
            <b>{{ v.title }}</b>
          </button>
          @if (v.speaker || v.source) { <span class="small muted">{{ v.speaker }}{{ v.speaker && v.source ? ' · ' : '' }}{{ v.source }}</span> }
          <div class="row"><span class="badge badge-neutral">{{ label(v) }}</span>
            @if (v.file_url && cache.has(v.file_url)) { <span class="badge badge-success"><nk-icon name="check" [size]="12" /> Sans internet</span> }
          </div>
          @if (v.file_url && cache.supported) {
            <div class="row">
              @if (cache.has(v.file_url)) {
                <button class="btn btn-ghost btn-sm" [attr.aria-label]="'Retirer du téléphone : ' + v.title" (click)="forget(v)"><nk-icon name="trash" [size]="14" /> Retirer du téléphone</button>
              } @else {
                <button class="btn btn-secondary btn-sm" [disabled]="off.offline() || !!cache.saving()" (click)="keep(v)">
                  <nk-icon name="download" [size]="14" /> {{ cache.saving() === v.file_url ? 'Téléchargement…' : 'Garder sans internet' }}</button>
              }
            </div>
          } @else if (!v.file_url && off.offline()) { <span class="small muted">Demande internet</span> }
          @if (v.file_url && off.offline() && !cache.has(v.file_url)) { <span class="small muted">Pas encore téléchargée : internet nécessaire</span> }
          <div class="row">
            @if (editable()) { <span class="spacer"></span>
              <button class="btn btn-ghost btn-sm" [attr.aria-label]="'Retirer ' + v.title" (click)="removed.emit(v)"><nk-icon name="trash" [size]="14" /> Retirer</button> }
          </div>
        </div>
      } @empty { @if (loaded()) { <div class="card span-all"><nk-empty text="Aucune vidéo pour ce choix." icon="play" /></div> } }
    </div>
  }`,
})
export class Videos implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly off = inject(OfflineService);
  protected readonly cache = inject(VideoCache);
  private readonly toast = inject(ToastService);
  /** Adresse locale de la vidéo gardée en cours de lecture. */
  protected readonly local = signal<string | null>(null);
  readonly editable = input(false);
  /** '' : toutes les vidéos (administration) ; ENFANT ; GROSSESSE (conseils de médecins et sages-femmes). */
  readonly audience = input<'' | 'ENFANT' | 'GROSSESSE'>('');
  readonly removed = output<Video>();
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('player');
  private readonly items = signal<Video[]>([]);
  protected readonly loaded = signal(false);
  protected readonly error = signal('');
  protected readonly playing = signal<Video | null>(null);
  protected readonly cat = signal('');
  protected readonly lang = signal('');
  // Un filtre n'apparaît que s'il contient au moins une vidéo.
  protected readonly categories = computed((): { v: string; l: string }[] => this.audience() === 'GROSSESSE'
    ? [{ v: '', l: 'Tous les thèmes' }, ...[...new Set(this.items().map((x) => x.theme ?? '').filter(Boolean))].sort().map((t) => ({ v: 'T:' + t, l: t }))]
    : [{ v: '', l: 'Toutes' }, ...VIDEO_CATEGORIES.filter((c) => this.items().some((x) => x.category === c.v))]);
  protected readonly languages = computed(() => [{ v: '', l: 'Toutes langues' }, ...VIDEO_LANGUAGES.filter((l) => this.items().some((x) => x.language === l.v))]);
  protected readonly visible = computed(() => {
    const c = this.cat();
    const list = this.items().filter((v) => (!c || (c.startsWith('T:') ? v.theme === c.slice(2) : v.category === c)) && (!this.lang() || v.language === this.lang()));
    // Hors connexion, les vidéos gardées sur le téléphone passent en premier.
    return this.off.offline() ? [...list].sort((a, b) => Number(this.cache.has(b.file_url)) - Number(this.cache.has(a.file_url))) : list;
  });
  protected readonly src = computed(() => this.sanitizer.bypassSecurityTrustResourceUrl(
    `${PLAYER}/embed/${encodeURIComponent(this.playing()?.youtube_id ?? '')}?autoplay=1&rel=0&playsinline=1&hl=fr&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.release());
  }

  ngOnInit() { this.reload(); }

  reload() {
    this.api.videos(this.audience() || undefined).subscribe({
      next: (v) => { this.items.set(v); this.loaded.set(true); this.error.set(''); },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  protected async play(v: Video) {
    this.release();
    this.error.set('');
    this.playing.set(v);
    scrollTo({ top: 0 });
    if (v.file_url && this.cache.has(v.file_url)) this.local.set(await this.cache.localUrl(v.file_url));
  }

  protected close() { this.release(); this.playing.set(null); }

  protected mb(bytes: number) { return bytes > 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} Go` : `${Math.round(bytes / 1024 ** 2)} Mo`; }

  private release() {
    const url = this.local();
    if (url) URL.revokeObjectURL(url);
    this.local.set(null);
  }

  protected async keep(v: Video) {
    const err = await this.cache.save(v.file_url!);
    if (err) this.toast.error(err);
    else this.toast.ok(`« ${v.title} » est gardée sur le téléphone : elle se regarde sans internet.`);
  }

  protected async forget(v: Video) {
    await this.cache.remove(v.file_url!);
    this.toast.ok('Vidéo retirée du téléphone : elle reste disponible avec internet.');
  }

  protected label(v: Video) {
    const kind = v.audience === 'GROSSESSE' ? (v.theme || 'Grossesse') : VIDEO_CATEGORIES.find((c) => c.v === v.category)?.l;
    return `${kind} · ${VIDEO_LANGUAGES.find((l) => l.v === v.language)?.l}`;
  }

  /** Demande au lecteur de signaler la fin : on revient alors à la liste, sans enchaîner sur d'autres vidéos. */
  protected listen() { this.frame()?.nativeElement.contentWindow?.postMessage('{"event":"listening"}', PLAYER); }

  protected onMessage(e: MessageEvent) {
    if (e.origin !== PLAYER || typeof e.data !== 'string') return;
    const d = JSON.parse(e.data);
    if ((d.event === 'onStateChange' ? d.info : d.info?.playerState) === 0) this.close();
  }
}
