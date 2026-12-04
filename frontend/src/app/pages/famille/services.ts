import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { SpeechService } from '../../core/assistant/speech.service';
import { BirthRecord, Content, RequestKind, ServiceRequest, Step, Structure } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, StatusBadge, ToastService, todayIso } from '../../shared/ui';
import { EventRow } from './events';
import { FamilyStore } from './family.store';

// =========================================================================== petits composants partagés
/** Choix du profil suivi (enfant ou grossesse) quand la famille en a plusieurs. */
@Component({
  selector: 'nk-child-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
  @if (store.children().length > 1) {
    <div class="child-switch" role="group" aria-label="Choisir le profil suivi">
      @for (c of store.children(); track c.id) {
        <button [class.sel]="c.id === store.selected()?.id" [attr.aria-pressed]="c.id === store.selected()?.id" (click)="store.select(c.id)">{{ c.display_name }} · {{ c.age_label }}</button>
      }
    </div>
  }`,
})
export class ChildSwitch {
  protected readonly store = inject(FamilyStore);
}

/** Cartes de conseils validés, avec lecture à voix haute. */
@Component({
  selector: 'nk-content-cards',
  imports: [Icon, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
  <div class="content-grid">
    @for (t of items(); track t.id) {
      <div class="card tip-card">
        <h4>{{ t.title }}</h4><p>{{ t.summary }}</p>
        @if (open() === t.id) { <div class="tip-body">{{ t.body }}</div> }
        <div class="tip-meta row" style="gap:6px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" [attr.aria-expanded]="open() === t.id" (click)="open.set(open() === t.id ? null : t.id)">{{ open() === t.id ? 'Réduire' : 'Lire' }}</button>
          @if (speech.canSpeak) {
            <button class="btn btn-secondary btn-sm audio-btn" (click)="read(t)">
              <nk-icon [name]="reading() === t.id ? 'stop' : 'audio'" [size]="13" />{{ reading() === t.id ? 'Arrêter' : 'Écouter' }}</button>
          }
          @if (t.is_demo) { <span class="badge badge-info">Contenu de démonstration</span> }
        </div>
      </div>
    } @empty { <div class="card" style="grid-column:1/-1"><nk-empty [text]="emptyText()" icon="book" /></div> }
  </div>`,
})
export class ContentCards implements OnDestroy {
  protected readonly speech = inject(SpeechService);
  readonly items = input<Content[]>([]);
  readonly emptyText = input('Aucun conseil pour le moment.');
  protected readonly open = signal<number | null>(null);
  protected readonly reading = signal<number | null>(null);
  constructor() {
    effect(() => { if (!this.speech.speaking()) this.reading.set(null); });
  }
  protected read(t: Content) {
    if (this.reading() === t.id) { this.speech.stopSpeaking(); this.reading.set(null); return; }
    this.speech.speak(`${t.title}. ${t.body.replace(/\n/g, '. ')}`);
    this.reading.set(t.id);
  }
  ngOnDestroy() { this.speech.stopSpeaking(); }
}

const today = () => todayIso();
const upcomingOf = (steps: Step[], cats: string[]) => steps
  .filter((s) => cats.includes(s.category) && ((s.date && s.date >= today() && ['UPCOMING', 'CONFIRMED', 'POSTPONED'].includes(s.status)) || s.needs_regularization));
const historyOf = (steps: Step[], cats: string[]) => steps
  .filter((s) => cats.includes(s.category) && !s.needs_regularization && ['DONE', 'NOT_DONE', 'CANCELLED'].includes(s.status)).reverse();

/** Base commune : profil sélectionné + étapes du parcours. */
abstract class FamilyServiceBase {
  protected readonly store = inject(FamilyStore);
  protected readonly api = inject(ApiService);
  protected readonly toast = inject(ToastService);
  protected readonly child = this.store.selected;
  protected readonly steps = signal<Step[]>([]);
  constructor() {
    this.store.load();
    effect(() => { const c = this.child(); if (c) this.loadSteps(c.id); });
  }
  protected loadSteps(id = this.child()?.id) { if (id) this.api.steps(id).subscribe((s) => this.steps.set(s)); }
}

// =========================================================================== santé
@Component({
  selector: 'nk-family-sante',
  imports: [DatePipe, FormsModule, RouterLink, Icon, PageHeader, StatusBadge, Empty, EventRow, ChildSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Santé" [subtitle]="child()?.stage === 'GROSSESSE' ? 'Suivi de grossesse avec la sage-femme et le centre de santé' : 'Consultations, naissance et état civil'">
    <a class="btn btn-primary btn-sm" [routerLink]="'/famille/messages'" [queryParams]="{ ecrire: child()?.stage === 'GROSSESSE' ? 'MATERNITE' : 'SANTE' }">
      <nk-icon name="chat" [size]="14" /> {{ child()?.stage === 'GROSSESSE' ? 'Écrire à la sage-femme' : 'Écrire au centre de santé' }}</a>
  </nk-page-header>
  <nk-child-switch />
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">{{ child()?.stage === 'GROSSESSE' ? 'Consultations prénatales' : 'Consultations' }}</span></div>
      @for (s of upcoming(); track s.id) { <nk-event-row [step]="s" (changed)="loadSteps()" /> }
      @empty {
        <nk-empty [text]="child()?.stage === 'GROSSESSE' ? 'Aucune consultation datée. La sage-femme fixe la prochaine date : elle apparaîtra ici avec un rappel.' : 'Aucune consultation datée. Le centre de santé fixe la prochaine date.'" icon="calendar" />
      }
      @if (toPlan().length) {
        <div class="card-header" style="border-top:1px solid var(--border)"><span class="card-title">À planifier</span></div>
        @for (s of toPlan(); track s.id) {
          <div class="list-row"><span class="date-pill">À fixer</span>
            <div class="grow"><div class="list-title">{{ s.title }}</div><div class="list-sub">{{ s.note }}</div></div></div>
        }
      }
      @if (past().length) {
        <div class="card-header" style="border-top:1px solid var(--border)"><span class="card-title">Historique</span></div>
        @for (s of past(); track s.id) {
          <div class="list-row"><span class="date-pill">{{ s.date | date: 'd MMM y' }}</span>
            <div class="grow"><div class="list-title">{{ s.title }}</div><div class="list-sub">{{ s.place || s.note }}</div></div>
            <nk-status [status]="s.status" [label]="s.status_label" /></div>
        }
      }
    </div>

    <div class="stack">
      <div class="card" id="naissance">
        <div class="card-header"><span class="card-title">Enregistrement de la naissance</span>
          @if (record()) { <nk-status [status]="record()!.status" [label]="record()!.status_label" /> }</div>
        @if (record(); as r) {
          <div class="card-pad stack" style="gap:10px">
            <div class="small muted">Dossier {{ r.reference }} · préparé par {{ r.health_structure.name }}{{ r.mairie ? ' · ' + r.mairie.name : '' }}</div>
            @if (r.status === 'INCOMPLETE') {
              <div class="alert alert-warn"><nk-icon name="clipboard" [size]="16" />
                <span><b>La mairie demande :</b> {{ r.missing_info }}</span></div>
              <button class="btn btn-primary btn-sm" (click)="provided(r)">J'ai fourni ces informations</button>
            }
            <ol class="birth-steps">
              @for (st of birthSteps; track st.code) {
                <li [class.done]="reached(r, st.code)" [class.now]="r.status === st.code"><span class="dot"></span>
                  <span><b>{{ st.label }}</b>@if (when(r, st.code); as w) { <small>{{ w | date: 'd MMM y' }}</small> }</span></li>
              }
            </ol>
          </div>
        } @else if (child()?.stage === 'GROSSESSE') {
          <nk-empty text="Après la naissance, le centre de santé prépare la fiche pour la mairie. Vous suivrez ici chaque étape." icon="clipboard" />
        } @else {
          <nk-empty text="Aucun dossier d'enregistrement dans NUNYA KIDS pour ce profil. Rapprochez-vous du centre de santé ou de la mairie." icon="clipboard" />
        }
        <div class="card-pad small muted" style="padding-top:0">Ce suivi n'est pas un acte officiel d'état civil.
          L'acte de naissance est délivré par la mairie selon la procédure en vigueur.</div>
      </div>
      <div class="alert alert-info"><nk-icon name="info" [size]="18" />
        @if (child()?.stage === 'GROSSESSE') {
          <span>NUNYA KIDS ne donne aucun avis médical. En cas de saignement, fièvre, maux de tête intenses ou si le bébé bouge moins :
            rendez-vous sans attendre au centre de santé.</span>
        } @else {
          <span>NUNYA KIDS ne donne aucun avis médical. En cas d'inquiétude pour la santé de votre enfant,
            rendez-vous sans attendre au centre de santé.</span>
        }</div>
    </div>
  </div>`,
})
export class FamilySantePage extends FamilyServiceBase {
  protected readonly births = signal<BirthRecord[]>([]);
  private readonly cats = ['CONSULTATION', 'PRENATAL'];
  protected readonly upcoming = computed(() => upcomingOf(this.steps(), this.cats));
  protected readonly toPlan = computed(() => this.steps().filter((s) => this.cats.includes(s.category) && s.status === 'TO_PLAN'));
  protected readonly past = computed(() => historyOf(this.steps(), this.cats));
  protected readonly record = computed(() => this.births().find((b) => b.child.code === this.child()?.code) ?? null);
  protected readonly birthSteps = [
    { code: 'REGISTERED', label: 'Naissance enregistrée dans NUNYA KIDS' },
    { code: 'SENT', label: 'Demande transmise à la mairie' },
    { code: 'RECEIVED', label: 'Dossier reçu par la mairie' },
    { code: 'PROCESSING', label: 'En cours de traitement' },
    { code: 'CONFIRMED', label: 'Enregistrement confirmé par la mairie' },
    { code: 'CLOSED', label: 'Demande clôturée' },
  ];
  private readonly order = ['REGISTERED', 'SENT', 'RECEIVED', 'INCOMPLETE', 'PROCESSING', 'CONFIRMED', 'CLOSED'];

  constructor() {
    super();
    this.loadBirths();
  }
  private loadBirths() { this.api.births().subscribe((b) => this.births.set(b)); }
  protected reached(r: BirthRecord, code: string) {
    return r.history.some((h) => h.status === code) || this.order.indexOf(r.status) > this.order.indexOf(code);
  }
  protected when(r: BirthRecord, code: string) {
    return [...r.history].reverse().find((h) => h.status === code)?.at ?? null;
  }
  protected provided(r: BirthRecord) {
    this.api.birthInfoProvided(r.id).subscribe({
      next: () => { this.toast.ok('La mairie est informée que les informations ont été fournies.'); this.loadBirths(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}

// =========================================================================== vaccination
@Component({
  selector: 'nk-family-vaccination',
  imports: [DatePipe, Icon, PageHeader, StatusBadge, Empty, EventRow, ChildSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Vaccination" subtitle="Les dates sont fixées par le centre de santé, selon le calendrier officiel" />
  <nk-child-switch />
  <div class="alert alert-warn"><nk-icon name="shield" [size]="18" />
    <span><b>Calendrier officiel à intégrer après validation.</b> NUNYA KIDS n'invente aucune date ni aucun vaccin :
      seules les dates fixées par le centre de santé apparaissent ici, avec un rappel la veille.</span></div>
  @if (child()?.stage === 'GROSSESSE') {
    <div class="card"><nk-empty text="Les vaccinations de bébé commenceront après la naissance, aux dates fixées par le centre de santé. Les questions concernant la grossesse sont à poser à la sage-femme." icon="shield" /></div>
  } @else {
    <div class="card">
      <div class="card-header"><span class="card-title">Prochaines vaccinations</span></div>
      @for (s of upcoming(); track s.id) { <nk-event-row [step]="s" (changed)="loadSteps()" /> }
      @empty { <nk-empty text="Aucune date de vaccination enregistrée. Demandez la prochaine date au centre de santé : elle apparaîtra ici." icon="calendar" /> }
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Vaccinations réalisées (déclarées dans l'application)</span></div>
      @for (s of past(); track s.id) {
        <div class="list-row"><span class="date-pill">{{ s.date | date: 'd MMM y' }}</span>
          <div class="grow"><div class="list-title">{{ s.title }}</div><div class="list-sub">{{ s.place }}</div></div>
          <nk-status [status]="s.status" [label]="s.status_label" /></div>
      } @empty { <nk-empty text="Aucune vaccination enregistrée pour le moment." icon="check" /> }
    </div>
    <p class="small muted">Le carnet de santé reste le document de référence. NUNYA KIDS sert d'aide-mémoire et de rappel.</p>
  }`,
})
export class FamilyVaccinationPage extends FamilyServiceBase {
  protected readonly upcoming = computed(() => upcomingOf(this.steps(), ['VACCINATION']));
  protected readonly past = computed(() => historyOf(this.steps(), ['VACCINATION']));
}

// =========================================================================== nutrition
@Component({
  selector: 'nk-family-nutrition',
  imports: [Icon, PageHeader, Empty, EventRow, ChildSwitch, ContentCards],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Nutrition" subtitle="Repères simples avec des aliments locaux · à confirmer avec les professionnels" />
  <nk-child-switch />
  <div class="seg" role="tablist" aria-label="Public">
    <button role="tab" [attr.aria-selected]="tab() === 'GROSSESSE'" [class.sel]="tab() === 'GROSSESSE'" (click)="tab.set('GROSSESSE')">
      <nk-icon name="heart" [size]="16" /> Bien manger pendant ma grossesse</button>
    <button role="tab" [attr.aria-selected]="tab() === 'ENFANT'" [class.sel]="tab() === 'ENFANT'" (click)="tab.set('ENFANT')">
      <nk-icon name="baby" [size]="16" /> L'alimentation de mon enfant</button>
  </div>
  <nk-content-cards [items]="visible()" emptyText="Aucun conseil dans cette rubrique pour le moment." />
  <div class="alert alert-info"><nk-icon name="leaf" [size]="18" />
    <span>Les exemples d'aliments locaux (mil, maïs, niébé, gboma, gombo, poisson fumé…) sont donnés à titre d'exemple,
      à valider par des nutritionnistes. Quantités, compléments et aliments à éviter : demandez à la sage-femme ou au centre de santé.</span></div>
  @if (tab() === 'ENFANT') {
    <div class="card">
      <div class="card-header"><span class="card-title">Séances de conseil nutrition</span></div>
      @for (s of sessions(); track s.id) { <nk-event-row [step]="s" (changed)="loadSteps()" /> }
      @empty { <nk-empty text="Aucune séance prévue. Le service de nutrition peut vous en proposer une." icon="leaf" /> }
    </div>
  }`,
})
export class FamilyNutritionPage extends FamilyServiceBase {
  protected readonly contents = signal<Content[]>([]);
  protected readonly tab = signal<'GROSSESSE' | 'ENFANT'>('ENFANT');
  protected readonly visible = computed(() => this.contents().filter((c) =>
    this.tab() === 'GROSSESSE' ? c.audience === 'GROSSESSE' : c.audience !== 'GROSSESSE' && c.category === 'NUTRITION' && c.language === 'FR'));
  protected readonly sessions = computed(() => upcomingOf(this.steps(), ['NUTRITION']));
  constructor() {
    super();
    this.api.contents({ language: 'FR' }).subscribe((c) => this.contents.set(c));
    effect(() => { const c = this.child(); if (c) this.tab.set(c.stage === 'GROSSESSE' ? 'GROSSESSE' : 'ENFANT'); });
  }
}

// =========================================================================== demandes (social, protection)
/** Formulaire d'envoi d'une demande + liste des demandes de la famille. */
@Component({
  selector: 'nk-request-box',
  imports: [DatePipe, FormsModule, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">{{ formTitle() }}</span></div>
      <form class="card-form" (ngSubmit)="send()">
        <div class="form-group"><label [for]="id + 'a'">Service</label>
          <select [id]="id + 'a'" name="to" [(ngModel)]="f.to_structure_id">
            @for (s of structures(); track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }</select></div>
        <div class="form-group"><label [for]="id + 'b'">Type de besoin</label>
          <select [id]="id + 'b'" name="cat" [(ngModel)]="f.category">
            @for (c of categories(); track c) { <option [value]="c">{{ c }}</option> }</select></div>
        <div class="form-group"><label [for]="id + 'c'">Message (facultatif, sans détail médical)</label>
          <textarea [id]="id + 'c'" name="msg" rows="3" [(ngModel)]="f.message"></textarea></div>
        <div class="form-group"><label [for]="id + 'd'">Comment vous joindre (facultatif)</label>
          <input [id]="id + 'd'" name="contact" [(ngModel)]="f.contact" placeholder="Ex. : rappeler le matin"></div>
        @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
        <div class="form-actions"><button class="btn btn-primary" type="submit" [disabled]="busy() || !f.to_structure_id">Envoyer la demande</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Mes demandes</span></div>
      @for (r of mine(); track r.id) {
        <div class="list-row"><span class="date-pill">{{ r.created_at | date: 'd MMM' }}</span>
          <div class="grow"><div class="list-title">{{ r.category }}</div>
            <div class="list-sub">{{ r.to_structure.name }} · {{ r.reference }}</div>
            @if (r.reply) { <div class="list-sub"><b>Réponse :</b> {{ r.reply }}</div> }</div>
          <nk-status [status]="r.status" [label]="r.status_label" /></div>
      } @empty { <nk-empty text="Aucune demande envoyée." icon="send" /> }
    </div>
  </div>`,
})
export class RequestBox {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly store = inject(FamilyStore);
  readonly kind = input.required<RequestKind>();
  readonly formTitle = input('Nouvelle demande');
  readonly categories = input<string[]>([]);
  protected readonly id = 'rq' + Math.random().toString(36).slice(2, 7);
  protected readonly structures = signal<Structure[]>([]);
  protected readonly mine = signal<ServiceRequest[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected f = { to_structure_id: 0, category: '', message: '', contact: '' };

  constructor() {
    this.store.load();
    effect(() => {
      const kind = this.kind();
      this.f.category = this.categories()[0] ?? '';
      this.api.structures({ kind: 'SOCIAL' }).subscribe((s) => { this.structures.set(s); this.f.to_structure_id = s[0]?.id ?? 0; });
      this.api.requests({ kind }).subscribe((r) => this.mine.set(r));
    });
  }
  protected send() {
    this.error.set('');
    this.busy.set(true);
    this.api.createRequest({ kind: this.kind(), ...this.f, child: this.store.selected()?.id ?? null }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.toast.ok(`Demande ${r.reference} envoyée à ${r.to_structure.name}.`);
        this.f = { ...this.f, message: '', contact: '' };
        this.api.requests({ kind: this.kind() }).subscribe((x) => this.mine.set(x));
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}

@Component({
  selector: 'nk-family-social',
  imports: [Icon, PageHeader, RequestBox],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Services sociaux" subtitle="Demander un accompagnement pour vos démarches ou votre famille" />
  <div class="alert alert-info"><nk-icon name="family" [size]="18" />
    <span>Le service social reçoit votre demande et vous recontacte. Seuls le type de besoin et votre message sont transmis.</span></div>
  <nk-request-box kind="SOCIAL" formTitle="Demander un accompagnement" [categories]="cats" />`,
})
export class FamilySocialPage {
  protected readonly cats = ['Difficultés administratives', 'Aide aux démarches de naissance', 'Accompagnement familial', 'Accès aux services de santé', 'Autre besoin'];
}

@Component({
  selector: 'nk-family-protection',
  imports: [Icon, PageHeader, RequestBox, ContentCards],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Protection de l'enfant" subtitle="S'informer et demander à être orienté vers le service social" />
  <div class="alert alert-warn"><nk-icon name="alert" [size]="18" />
    <span><b>En cas de danger immédiat pour un enfant, contactez sans attendre les services d'urgence ou la police.</b>
      Les numéros officiels d'aide à l'enfance seront intégrés après validation avec les autorités.</span></div>
  <h2 class="section-h">S'informer</h2>
  <nk-content-cards [items]="info()" emptyText="Contenus en cours de validation." />
  <h2 class="section-h">Être orienté vers le service social</h2>
  <p class="small muted" style="margin-top:-6px">Cette demande d'orientation n'est pas un signalement officiel : un professionnel du service social
    vous recontacte pour vous écouter et vous orienter.</p>
  <nk-request-box kind="PROTECTION" formTitle="Demander une orientation" [categories]="cats" />`,
})
export class FamilyProtectionPage {
  private readonly api = inject(ApiService);
  protected readonly info = signal<Content[]>([]);
  protected readonly cats = ['Besoin de conseils', 'Inquiétude pour un enfant', 'Situation familiale difficile', 'Autre'];
  constructor() { this.api.contents({ language: 'FR', category: 'PROTECTION' }).subscribe((c) => this.info.set(c)); }
}

// =========================================================================== préscolaire
@Component({
  selector: 'nk-family-prescolaire',
  imports: [DatePipe, FormsModule, Icon, Modal, PageHeader, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Préscolaire et crèches" subtitle="Trouver une structure d'accueil et demander une inscription" />
  @if (demo) { <div class="alert alert-info"><nk-icon name="info" [size]="18" />
    <span>Répertoire de démonstration : structures fictives. La liste réelle sera établie avec les autorités et les structures partenaires.</span></div> }
  <div class="filters">
    @for (k of kinds; track k.v) { <button class="chip" [class.sel]="kind() === k.v" (click)="kind.set(k.v)">{{ k.l }}</button> }
  </div>
  <div class="content-grid">
    @for (s of visible(); track s.id) {
      <div class="card tip-card">
        <div class="row"><span class="tile" style="width:40px;height:40px;margin:0"><nk-icon [name]="s.kind === 'CRECHE' ? 'baby' : 'school'" [size]="20" /></span>
          <span class="spacer"></span><span class="badge badge-neutral">{{ s.kind_label }}</span></div>
        <h4>{{ s.name }}</h4>
        <p>{{ s.area }} · {{ s.address_hint }}</p>
        <ul class="dir-list">
          <li><b>Âges :</b> {{ s.age_range }}</li><li><b>Services :</b> {{ s.services }}</li>
          <li><b>Horaires :</b> {{ s.hours }}</li><li><b>Conditions :</b> {{ s.conditions }}</li>
        </ul>
        <div class="tip-meta"><button class="btn btn-primary btn-sm" [disabled]="!born().length" (click)="ask(s)">Demander une inscription</button></div>
      </div>
    } @empty { <div class="card" style="grid-column:1/-1"><nk-empty text="Aucune structure dans le répertoire." icon="school" /></div> }
  </div>
  @if (!born().length) { <p class="small muted">Les demandes d'inscription concernent un enfant déjà né.</p> }

  <div class="card">
    <div class="card-header"><span class="card-title">Mes demandes d'inscription</span></div>
    @for (r of mine(); track r.id) {
      <div class="list-row"><span class="date-pill">{{ r.created_at | date: 'd MMM' }}</span>
        <div class="grow"><div class="list-title">{{ r.to_structure.name }}</div>
          <div class="list-sub">{{ r.category }}{{ r.child_first_name ? ' · ' + r.child_first_name : '' }}</div>
          @if (r.reply) { <div class="list-sub"><b>Réponse :</b> {{ r.reply }}</div> }</div>
        <nk-status [status]="r.status" [label]="r.status_label" /></div>
    } @empty { <nk-empty text="Aucune demande d'inscription." icon="send" /> }
  </div>

  @if (target(); as s) {
    <nk-modal [title]="'Inscription · ' + s.name" (closed)="target.set(null)">
      <div class="form-group"><label for="ps1">Enfant</label>
        <select id="ps1" [(ngModel)]="f.child">@for (c of born(); track c.id) { <option [ngValue]="c.id">{{ c.display_name }} · {{ c.age_label }}</option> }</select></div>
      <div class="form-group"><label for="ps2">Demande</label>
        <select id="ps2" [(ngModel)]="f.category">
          <option>Demande d'inscription</option><option>Demande de visite</option><option>Demande d'informations</option></select></div>
      <div class="form-group"><label for="ps3">Message (facultatif)</label><textarea id="ps3" rows="3" [(ngModel)]="f.message"></textarea></div>
      <div class="form-group"><label for="ps4">Comment vous joindre (facultatif)</label><input id="ps4" [(ngModel)]="f.contact"></div>
      <p class="small muted">La structure reçoit le prénom et l'âge de l'enfant, votre nom et votre message, rien d'autre.</p>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="target.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="send(s)">Envoyer</button></div>
    </nk-modal>
  }`,
})
export class FamilyPrescolairePage {
  protected readonly demo = environment.demo;
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly store = inject(FamilyStore);
  protected readonly kinds = [{ v: '', l: 'Toutes' }, { v: 'CRECHE', l: 'Crèches' }, { v: 'PRESCOLAIRE', l: 'Jardins d’enfants' }];
  protected readonly kind = signal('');
  protected readonly dir = signal<Structure[]>([]);
  protected readonly mine = signal<ServiceRequest[]>([]);
  protected readonly visible = computed(() => this.dir().filter((s) => !this.kind() || s.kind === this.kind()));
  protected readonly born = computed(() => this.store.children().filter((c) => c.stage === 'NE'));
  protected readonly target = signal<Structure | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected f = { child: 0, category: "Demande d'inscription", message: '', contact: '' };

  constructor() {
    this.store.load();
    this.api.structures({ directory: 1 }).subscribe((s) => this.dir.set(s));
    this.reload();
  }
  private reload() { this.api.requests({ kind: 'INSCRIPTION' }).subscribe((r) => this.mine.set(r)); }
  protected ask(s: Structure) {
    const sel = this.store.selected();
    this.f = { child: sel?.stage === 'NE' ? sel.id : this.born()[0]?.id ?? 0, category: "Demande d'inscription", message: '', contact: '' };
    this.error.set('');
    this.target.set(s);
  }
  protected send(s: Structure) {
    this.busy.set(true);
    this.error.set('');
    this.api.createRequest({ kind: 'INSCRIPTION', to_structure_id: s.id, ...this.f }).subscribe({
      next: (r) => { this.busy.set(false); this.target.set(null); this.toast.ok(`Demande ${r.reference} envoyée à ${s.name}.`); this.reload(); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
