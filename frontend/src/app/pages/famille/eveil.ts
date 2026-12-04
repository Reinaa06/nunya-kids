import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { environment } from '../../../environments/environment';
import { SpeechService } from '../../core/assistant/speech.service';
import { Icon } from '../../shared/icon';
import { Empty, PageHeader } from '../../shared/ui';
import { Videos } from '../../shared/videos';

type Scene = 'baobab' | 'rain' | 'big-tree' | 'market' | 'fruits' | 'fabric' | 'chicks' | 'hen' | 'night';
interface Story {
  id: string; title: string; summary: string; category: 'Histoire' | 'Couleurs' | 'Compter';
  minAge: number; maxAge: number; pages: { text: string; scene: Scene }[]; activity: string;
}

/** Trois histoires originales, écrites pour le prototype (contenus de démonstration à faire valider). */
const STORIES: Story[] = [
  {
    id: 'baobab', title: 'Le petit baobab qui voulait grandir', category: 'Histoire', minAge: 24, maxAge: 72,
    summary: 'Un tout petit arbre apprend la patience avec le soleil et la pluie.',
    activity: 'Mettez-vous accroupis comme une graine, puis grandissez doucement jusqu’au ciel en levant les bras.',
    pages: [
      { scene: 'baobab', text: 'Au bord du village vivait un tout petit baobab. Il regardait les grands arbres et soupirait : « Quand serai-je grand, moi aussi ? »' },
      { scene: 'rain', text: 'Le soleil lui dit : « Je te donne ma chaleur. » La pluie ajouta : « Et moi, je te donne à boire. » Chaque jour, le petit baobab buvait et se chauffait.' },
      { scene: 'big-tree', text: 'Les saisons passèrent. Un matin, des enfants vinrent jouer à son ombre. Le baobab sourit : il avait grandi, un peu chaque jour, sans s’en rendre compte.' },
    ],
  },
  {
    id: 'marche', title: 'Kofi et les couleurs du marché', category: 'Couleurs', minAge: 12, maxAge: 48,
    summary: 'Au marché avec maman, Kofi découvre toutes les couleurs.',
    activity: 'À la maison, cherchez ensemble un objet rouge, puis un jaune, puis un vert.',
    pages: [
      { scene: 'market', text: 'Ce matin, Kofi va au marché avec maman. « Regarde, Kofi ! Les tomates sont rouges. Rouge comme ton tee-shirt ! »' },
      { scene: 'fruits', text: 'Les mangues sont jaunes et orange. Les feuilles de gboma sont vertes. Kofi montre du doigt : « Vert ! »' },
      { scene: 'fabric', text: 'Chez la vendeuse de pagnes, il y a du bleu, du violet et plein de dessins. Kofi rit : « Toutes les couleurs sont au marché ! »' },
    ],
  },
  {
    id: 'poussins', title: 'Afi compte les poussins', category: 'Compter', minAge: 24, maxAge: 72,
    summary: 'Une petite histoire pour compter jusqu’à cinq.',
    activity: 'Comptez sur vos doigts avec l’enfant : un, deux, trois, quatre, cinq.',
    pages: [
      { scene: 'chicks', text: 'Dans la cour, Afi voit des poussins. Elle compte : un, deux, trois… Où sont les autres ?' },
      { scene: 'hen', text: 'Derrière la poule, encore un poussin : quatre ! Et sous la bassine, le plus petit : cinq !' },
      { scene: 'night', text: 'Le soir, les cinq poussins dorment sous les ailes de leur maman. Afi chuchote : « Bonne nuit, un, deux, trois, quatre, cinq. »' },
    ],
  },
];

@Component({
  selector: 'nk-eveil',
  imports: [Icon, Empty, PageHeader, Videos],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Mon univers d'éveil" subtitle="Des chansons à regarder et des histoires à écouter ensemble" />
  <div class="alert alert-info"><nk-icon name="sun" [size]="18" />
    <span>L'écran ne remplace pas les échanges : lisez avec l'enfant, montrez les images, posez des questions. Quelques minutes
      suffisent, puis on éteint et on joue ensemble. Avant 2 ans, l'Organisation mondiale de la santé déconseille les écrans : chantez sans la vidéo.</span></div>
  <div class="seg" role="tablist" aria-label="Type d'activité">
    <button role="tab" [attr.aria-selected]="tab() === 'videos'" [class.sel]="tab() === 'videos'" (click)="close(); tab.set('videos')"><nk-icon name="play" [size]="16" /> Chansons et vidéos</button>
    <button role="tab" [attr.aria-selected]="tab() === 'stories'" [class.sel]="tab() === 'stories'" (click)="tab.set('stories')"><nk-icon name="book" [size]="16" /> Histoires</button>
  </div>
  @if (tab() === 'videos') {
    <nk-videos />
    <p class="small muted">Vidéos lues par YouTube : elles utilisent internet et peuvent contenir de la publicité. Restez près de l'enfant.</p>
  } @else {
  <div class="filters" role="group" aria-label="Filtrer les histoires">
    @for (a of ages; track a.v) { <button class="chip" [class.sel]="age() === a.v" [attr.aria-pressed]="age() === a.v" (click)="age.set(a.v)">{{ a.l }}</button> }
    <span class="spacer"></span>
    @for (c of cats; track c) { <button class="chip" [class.sel]="cat() === c" [attr.aria-pressed]="cat() === c" (click)="cat.set(c)">{{ c || 'Toutes' }}</button> }
  </div>

  @if (story(); as s) {
    <div class="card story-reader">
      <div class="card-header">
        <button class="btn btn-ghost btn-sm" (click)="close()">← Histoires</button>
        <span class="card-title grow">{{ s.title }}</span>
        <span class="small muted">Page {{ page() + 1 }} / {{ s.pages.length }}</span>
      </div>
      <div class="story-page">
        <div class="story-art" role="img" [attr.aria-label]="'Illustration : ' + s.pages[page()].text.slice(0, 60)" [innerHTML]="art(s.pages[page()].scene)"></div>
        <p class="story-text">{{ s.pages[page()].text }}</p>
      </div>
      <div class="row story-nav">
        <button class="btn btn-secondary" [disabled]="page() === 0" (click)="go(-1)">Précédente</button>
        @if (speech.canSpeak) {
          <button class="btn btn-primary audio-btn" (click)="readPage(s)"><nk-icon [name]="speech.speaking() ? 'stop' : 'audio'" [size]="15" />
            {{ speech.speaking() ? 'Arrêter' : 'Lire à voix haute' }}</button>
        }
        <button class="btn btn-secondary" [disabled]="page() === s.pages.length - 1" (click)="go(1)">Suivante</button>
      </div>
      @if (page() === s.pages.length - 1) {
        <div class="alert alert-success" style="margin:0 16px 16px"><nk-icon name="smile" [size]="18" /><span><b>À faire ensemble :</b> {{ s.activity }}</span></div>
      }
    </div>
  } @else {
    <div class="content-grid">
      @for (s of visible(); track s.id) {
        <button class="card tip-card story-card" (click)="open(s)">
          <div class="story-thumb" aria-hidden="true" [innerHTML]="art(s.pages[0].scene)"></div>
          <h4>{{ s.title }}</h4><p>{{ s.summary }}</p>
          <div class="tip-meta row" style="gap:6px"><span class="badge badge-neutral">{{ s.category }}</span>
            <span class="badge badge-info">{{ ageText(s) }}</span><span class="badge badge-success">Lu à voix haute</span></div>
        </button>
      } @empty { <div class="card" style="grid-column:1/-1"><nk-empty text="Aucune histoire pour ce filtre." icon="sun" /></div> }
    </div>
    @if (demo) { <p class="small muted">Histoires originales écrites pour le prototype · contenus de démonstration à faire valider. D'autres histoires,
      en français et en langues nationales, pourront être ajoutées avec des partenaires.</p> }
  }
  }`,
})
export class EveilPage implements OnDestroy {
  protected readonly demo = environment.demo;
  protected readonly speech = inject(SpeechService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly artCache = new Map<Scene, SafeHtml>();
  protected readonly ages = [{ v: 0, l: 'Tous les âges' }, { v: 18, l: '1 – 2 ans' }, { v: 30, l: '2 – 3 ans' }, { v: 48, l: '3 – 6 ans' }];
  protected readonly cats = ['', 'Histoire', 'Couleurs', 'Compter'];
  protected readonly tab = signal<'videos' | 'stories'>('videos');
  protected readonly age = signal(0);
  protected readonly cat = signal('');
  protected readonly story = signal<Story | null>(null);
  protected readonly page = signal(0);
  protected readonly visible = computed(() => STORIES.filter((s) =>
    (!this.age() || (s.minAge <= this.age() && this.age() <= s.maxAge)) && (!this.cat() || s.category === this.cat())));

  constructor() {
    // changer de page arrête la lecture en cours
    effect(() => { this.page(); this.speech.stopSpeaking(); });
  }

  protected ageText(s: Story) { return `${Math.floor(s.minAge / 12)} – ${Math.floor(s.maxAge / 12)} ans`; }
  protected open(s: Story) { this.page.set(0); this.story.set(s); }
  protected close() { this.speech.stopSpeaking(); this.story.set(null); }
  protected go(d: number) { this.page.update((p) => p + d); }
  protected readPage(s: Story) {
    if (this.speech.speaking()) { this.speech.stopSpeaking(); return; }
    const p = this.page();
    this.speech.speak((p === 0 ? s.title + '. ' : '') + s.pages[p].text);
  }
  ngOnDestroy() { this.speech.stopSpeaking(); }

  /** SVG statiques écrits dans ce fichier (aucune donnée externe) : on peut les marquer comme sûrs. */
  protected art(scene: Scene): SafeHtml {
    let v = this.artCache.get(scene);
    if (!v) { v = this.sanitizer.bypassSecurityTrustHtml(this.svg(scene)); this.artCache.set(scene, v); }
    return v;
  }

  /** Illustrations vectorielles simples, dessinées pour le prototype. */
  private svg(scene: Scene): string {
    const sky = '<rect width="320" height="180" fill="#CFEAF2"/>';
    const ground = '<rect y="140" width="320" height="40" fill="#E9C98B"/>';
    const sun = '<circle cx="270" cy="38" r="20" fill="#F6C14B"/>';
    const chick = (x: number, y: number) => `<g transform="translate(${x} ${y})"><ellipse rx="11" ry="9" fill="#F7D55B"/><circle cx="8" cy="-7" r="6" fill="#F7D55B"/><circle cx="10" cy="-8" r="1.3" fill="#333"/><path d="M14 -7 l5 1.5 -5 1.5z" fill="#E8833A"/></g>`;
    const scenes: Record<Scene, string> = {
      'baobab': `${sky}${sun}${ground}<rect x="150" y="112" width="14" height="30" rx="4" fill="#8A5A3B"/><circle cx="157" cy="104" r="16" fill="#5BA35B"/><rect x="40" y="60" width="26" height="82" rx="8" fill="#8A5A3B"/><circle cx="53" cy="52" r="34" fill="#4E8F4E"/>`,
      'rain': `<rect width="320" height="180" fill="#B9D3DD"/><ellipse cx="110" cy="40" rx="46" ry="18" fill="#fff"/><ellipse cx="190" cy="34" rx="40" ry="16" fill="#fff"/>${[90, 120, 150, 180, 210].map((x) => `<path d="M${x} 66 l-4 12" stroke="#3E7CB1" stroke-width="3" stroke-linecap="round"/>`).join('')}${ground}<rect x="150" y="108" width="16" height="34" rx="4" fill="#8A5A3B"/><circle cx="158" cy="98" r="20" fill="#5BA35B"/>`,
      'big-tree': `${sky}${sun}${ground}<rect x="132" y="70" width="50" height="74" rx="14" fill="#8A5A3B"/><ellipse cx="157" cy="58" rx="80" ry="38" fill="#4E8F4E"/><circle cx="96" cy="150" r="8" fill="#6B3E26"/><rect x="90" y="156" width="12" height="16" rx="4" fill="#E8833A"/><circle cx="222" cy="150" r="8" fill="#6B3E26"/><rect x="216" y="156" width="12" height="16" rx="4" fill="#3E7CB1"/>`,
      'market': `${sky}${ground}<rect x="30" y="70" width="120" height="70" fill="#F2E3C6"/><path d="M24 70 h132 l-12 -24 h-108z" fill="#D9534F"/><rect x="170" y="70" width="120" height="70" fill="#F2E3C6"/><path d="M164 70 h132 l-12 -24 h-108z" fill="#3E7CB1"/>${[50, 70, 90, 110, 130].map((x) => `<circle cx="${x}" cy="118" r="8" fill="#D9534F"/>`).join('')}`,
      'fruits': `${sky}${ground}<rect x="40" y="96" width="240" height="46" rx="6" fill="#C8A26A"/>${[70, 100, 130].map((x) => `<ellipse cx="${x}" cy="94" rx="14" ry="10" fill="#F6C14B"/>`).join('')}${[180, 205, 230, 255].map((x) => `<ellipse cx="${x}" cy="92" rx="10" ry="16" fill="#4E8F4E" transform="rotate(-20 ${x} 92)"/>`).join('')}`,
      'fabric': `${sky}${ground}${['#3E7CB1', '#7B4FA0', '#E8833A', '#4E8F4E'].map((c, i) => `<rect x="${40 + i * 62}" y="40" width="50" height="100" fill="${c}"/><circle cx="${65 + i * 62}" cy="70" r="10" fill="#fff" opacity=".5"/><circle cx="${65 + i * 62}" cy="110" r="10" fill="#fff" opacity=".5"/>`).join('')}`,
      'chicks': `${sky}${sun}${ground}${chick(90, 140)}${chick(140, 146)}${chick(190, 140)}`,
      'hen': `${sky}${ground}<ellipse cx="130" cy="118" rx="40" ry="28" fill="#C7683C"/><circle cx="166" cy="92" r="14" fill="#C7683C"/><path d="M162 78 q4 -10 8 0 q4 -10 8 0z" fill="#D9534F"/><path d="M178 92 l9 3 -9 3z" fill="#E8833A"/>${chick(215, 146)}<path d="M240 150 a26 18 0 0 1 52 0z" fill="#9AA5AE"/>${chick(266, 150)}`,
      'night': `<rect width="320" height="180" fill="#1F3550"/><circle cx="262" cy="36" r="16" fill="#F4E6B0"/>${[40, 80, 140, 200, 300].map((x, i) => `<circle cx="${x}" cy="${20 + (i % 3) * 14}" r="2" fill="#fff"/>`).join('')}<rect y="140" width="320" height="40" fill="#6B5A3E"/><ellipse cx="160" cy="128" rx="58" ry="30" fill="#A75A35"/><circle cx="208" cy="102" r="14" fill="#A75A35"/>${[118, 140, 162, 184, 206].map((x) => `<circle cx="${x}" cy="152" r="7" fill="#F7D55B"/>`).join('')}`,
    };
    return `<svg viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${scenes[scene]}</svg>`;
  }
}
