import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environments/environment';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Content } from '../core/models';
import { Icon } from './icon';
import { Empty, PageHeader } from './ui';

const CACHE_KEY = 'nunya.contents.cache';

const CATS = [
  { v: '', l: 'Tout' }, { v: 'NUTRITION', l: 'Nutrition' }, { v: 'EVEIL', l: 'Éveil' },
  { v: 'HYGIENE', l: 'Hygiène' }, { v: 'PROTECTION', l: 'Protection' }, { v: 'SERVICES', l: 'Services' },
];

/**
 * Bibliothèque de conseils (contenus de démonstration, à valider par des professionnels dans le pilote). Les contenus chargés sont gardés en cache
 * pour rester consultables hors connexion ; la lecture audio utilise la synthèse
 * vocale du téléphone (en attendant des enregistrements validés).
 */
@Component({
  selector: 'nk-library',
  imports: [FormsModule, Icon, Empty, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="title()" [subtitle]="subtitle()" />
  @if (offline()) {
    <div class="alert alert-warn"><nk-icon name="offline" [size]="18" /><span>Hors connexion : affichage des contenus déjà téléchargés.</span></div>
  }
  @if (auth.user()?.preferred_language === 'EWE') {
    <div class="alert alert-info"><nk-icon name="globe" [size]="18" />
      <span>Vous avez choisi l'Éwé. Les traductions sont en cours de validation : la version française est affichée en attendant.</span></div>
  }
  <div class="filters">
    @for (c of cats; track c.v) { <button class="chip" [class.sel]="cat() === c.v" (click)="cat.set(c.v)">{{ c.l }}</button> }
    <span class="spacer"></span>
    <input class="search" type="search" placeholder="Rechercher un conseil…" [ngModel]="q()" (ngModelChange)="q.set($event)" aria-label="Rechercher">
  </div>
  <div class="content-grid">
    @for (t of visible(); track t.id) {
      <div class="card tip-card">
        <div class="row"><div class="tile" style="width:40px;height:40px;margin:0"><nk-icon [name]="icon(t.category)" [size]="20" /></div>
          <span class="spacer"></span><span class="badge badge-neutral">{{ t.category_label }}</span></div>
        <h4>{{ t.title }}</h4><p>{{ t.summary }}</p>
        @if (open() === t.id) { <div class="tip-body">{{ t.body }}</div> }
        <div class="tip-meta">
          <button class="btn btn-secondary btn-sm" (click)="open.set(open() === t.id ? null : t.id)">{{ open() === t.id ? 'Réduire' : 'Lire' }}</button>
          @if (canSpeak) {
            <button class="btn btn-secondary btn-sm audio-btn" (click)="speak(t)">
              <nk-icon [name]="speaking() === t.id ? 'stop' : 'audio'" [size]="13" />{{ speaking() === t.id ? 'Arrêter' : 'Écouter' }}</button>
          }
          <span class="spacer"></span>
          @if (t.is_demo) { <span class="badge badge-info" title="Contenu fictif clairement signalé">Démonstration</span> }
          <span class="badge badge-success" title="Gardé sur le téléphone">Hors connexion</span>
        </div>
      </div>
    } @empty { <div class="card" style="grid-column:1/-1"><nk-empty text="Aucun contenu ne correspond à votre recherche." icon="book" /></div> }
  </div>
  <div class="alert alert-info"><nk-icon name="info" [size]="18" />
    <span>@if (demo) { Contenus de démonstration. Dans le pilote, chaque contenu sera validé et daté par un professionnel de santé désigné avant d'être visible. } Ces conseils ne remplacent pas un avis médical : en cas de doute,
      adressez-vous à votre centre de santé.</span></div>`,
})
export class Library implements OnDestroy {
  protected readonly demo = environment.demo;
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  readonly title = input('Conseils et éveil');
  readonly subtitle = input(environment.demo ? 'Bibliothèque de contenus de démonstration · consultables hors connexion' : 'Consultables hors connexion');
  readonly audioOnly = input(false);
  protected readonly cats = CATS;
  protected readonly items = signal<Content[]>([]);
  protected readonly offline = signal(false);
  protected readonly cat = signal('');
  protected readonly q = signal('');
  protected readonly open = signal<number | null>(null);
  protected readonly speaking = signal<number | null>(null);
  protected readonly canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  protected readonly visible = computed(() => {
    const term = this.q().trim().toLowerCase();
    return this.items().filter((c) =>
      c.language === 'FR' && (!this.cat() || c.category === this.cat()) && (!this.audioOnly() || c.has_audio) &&
      (!term || (c.title + ' ' + c.summary + ' ' + c.body).toLowerCase().includes(term)));
  });

  constructor() {
    this.api.contents().subscribe({
      next: (list) => {
        this.items.set(list);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch { /* ignore */ }
      },
      error: () => {
        this.offline.set(true);
        try { this.items.set(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]')); } catch { /* ignore */ }
      },
    });
  }

  protected icon(c: string) {
    return ({ NUTRITION: 'leaf', EVEIL: 'sun', HYGIENE: 'drop', PROTECTION: 'shield', SERVICES: 'pin' } as Record<string, string>)[c] ?? 'book';
  }

  protected speak(t: Content) {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (this.speaking() === t.id) { this.speaking.set(null); return; }
    const u = new SpeechSynthesisUtterance(`${t.title}. ${t.body}`);
    u.lang = 'fr-FR';
    u.rate = 0.95;
    u.onend = () => this.speaking.set(null);
    this.speaking.set(t.id);
    synth.speak(u);
  }

  ngOnDestroy() {
    if (this.canSpeak) window.speechSynthesis.cancel();
  }
}
