import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ApiService, errorMessage } from '../core/api.service';
import { Video } from '../core/models';
import { OfflineService } from '../core/offline/offline.service';
import { Icon } from './icon';
import { Empty } from './ui';

export const VIDEO_CATEGORIES = [
  { v: 'CHANSON', l: 'Chansons' }, { v: 'CHIFFRES', l: 'Chiffres' }, { v: 'LETTRES', l: 'Lettres' },
  { v: 'COULEURS', l: 'Couleurs' }, { v: 'CORPS', l: 'Corps et hygiène' },
] as const;
export const VIDEO_LANGUAGES = [{ v: 'FR', l: 'Français' }, { v: 'EWE', l: 'Éwé' }, { v: 'KBP', l: 'Kabyè' }, { v: 'GEJ', l: 'Mina' }] as const;

const PLAYER = 'https://www.youtube-nocookie.com';

/** Vidéos éducatives : le lecteur YouTube ne se charge que lorsqu'on choisit une vidéo, et se ferme à la fin. */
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
        <button class="btn btn-secondary btn-sm" (click)="playing.set(null)">← Vidéos</button>
        <span class="card-title grow">{{ v.title }}</span>
      </div>
      @if (off.offline()) { <nk-empty text="Les vidéos ont besoin d'internet." icon="offline" /> }
      @else {
        <iframe #player class="video-frame" [title]="v.title" [src]="src()" (load)="listen()"
          allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      }
    </div>
  } @else {
    <div class="filters" role="group" aria-label="Type de vidéo">
      @for (c of categories(); track c.v) { <button class="chip" [class.sel]="cat() === c.v" [attr.aria-pressed]="cat() === c.v" (click)="cat.set(c.v)">{{ c.l }}</button> }
    </div>
    <div class="filters" role="group" aria-label="Langue" style="margin-top:10px">
      @for (l of languages(); track l.v) { <button class="chip" [class.sel]="lang() === l.v" [attr.aria-pressed]="lang() === l.v" (click)="lang.set(l.v)">{{ l.l }}</button> }
    </div>
    <div class="content-grid" style="margin-top:16px">
      @for (v of visible(); track v.id) {
        <div class="card video-card">
          <button class="video-open" (click)="play(v)">
            <span class="video-thumb" aria-hidden="true"><nk-icon name="play" [size]="34" />
              <img [src]="'https://i.ytimg.com/vi/' + v.youtube_id + '/mqdefault.jpg'" alt="" loading="lazy" referrerpolicy="no-referrer"
                (error)="$any($event.target).hidden = true"></span>
            <b>{{ v.title }}</b>
          </button>
          <div class="row"><span class="badge badge-neutral">{{ label(v) }}</span>
            @if (editable()) { <span class="spacer"></span>
              <button class="btn btn-ghost btn-sm" [attr.aria-label]="'Retirer ' + v.title" (click)="removed.emit(v)"><nk-icon name="trash" [size]="14" /> Retirer</button> }
          </div>
        </div>
      } @empty { @if (loaded()) { <div class="card" style="grid-column:1/-1"><nk-empty text="Aucune vidéo pour ce choix." icon="play" /></div> } }
    </div>
  }`,
})
export class Videos {
  private readonly api = inject(ApiService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly off = inject(OfflineService);
  readonly editable = input(false);
  readonly removed = output<Video>();
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('player');
  private readonly items = signal<Video[]>([]);
  protected readonly loaded = signal(false);
  protected readonly error = signal('');
  protected readonly playing = signal<Video | null>(null);
  protected readonly cat = signal('');
  protected readonly lang = signal('');
  // Un filtre n'apparaît que s'il contient au moins une vidéo.
  protected readonly categories = computed(() => [{ v: '', l: 'Toutes' }, ...VIDEO_CATEGORIES.filter((c) => this.items().some((x) => x.category === c.v))]);
  protected readonly languages = computed(() => [{ v: '', l: 'Toutes langues' }, ...VIDEO_LANGUAGES.filter((l) => this.items().some((x) => x.language === l.v))]);
  protected readonly visible = computed(() => this.items().filter((v) => (!this.cat() || v.category === this.cat()) && (!this.lang() || v.language === this.lang())));
  protected readonly src = computed(() => this.sanitizer.bypassSecurityTrustResourceUrl(
    `${PLAYER}/embed/${encodeURIComponent(this.playing()?.youtube_id ?? '')}?autoplay=1&rel=0&playsinline=1&hl=fr&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`));

  constructor() {
    this.reload();
  }

  reload() {
    this.api.videos().subscribe({
      next: (v) => { this.items.set(v); this.loaded.set(true); this.error.set(''); },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  protected play(v: Video) { this.playing.set(v); scrollTo({ top: 0 }); }

  protected label(v: Video) {
    return `${VIDEO_CATEGORIES.find((c) => c.v === v.category)?.l} · ${VIDEO_LANGUAGES.find((l) => l.v === v.language)?.l}`;
  }

  /** Demande au lecteur de signaler la fin : on revient alors à la liste, sans enchaîner sur d'autres vidéos. */
  protected listen() { this.frame()?.nativeElement.contentWindow?.postMessage('{"event":"listening"}', PLAYER); }

  protected onMessage(e: MessageEvent) {
    if (e.origin !== PLAYER || typeof e.data !== 'string') return;
    const d = JSON.parse(e.data);
    if ((d.event === 'onStateChange' ? d.info : d.info?.playerState) === 0) this.playing.set(null);
  }
}
