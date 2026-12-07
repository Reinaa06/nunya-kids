import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Child, Content, Localities, ParentDashboard, Referral, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { JourneyPath } from '../../shared/path';
import { DateBlock, Empty, Modal, PageHeader, ToastService, todayIso } from '../../shared/ui';
import { EventRow } from './events';
import { FamilyStore } from './family.store';
import { de, pluriel } from '../../shared/text';

interface Alert { level: 'high' | 'normal'; icon: string; text: string; link: string; label: string; }

/** Étape du parcours type correspondant à l'âge (ou à la grossesse). */
export function phaseOf(c: Child | null): string {
  if (!c) return '';
  if (c.stage === 'GROSSESSE') return 'Grossesse · suivi et préparation de la naissance';
  const m = c.age_months;
  if (m < 1) return 'Naissance et premiers jours';
  if (m < 24) return 'Première et deuxième années';
  if (m < 36) return 'Éveil et stimulation';
  return 'Préparation au préscolaire';
}

export const SERVICES = [
  { key: 'sante', label: 'Santé', icon: 'heart', link: '/famille/sante', desc: 'Consultations, suivi de grossesse, naissance' },
  { key: 'nutrition', label: 'Nutrition', icon: 'leaf', link: '/famille/nutrition', desc: 'Bien manger, aliments locaux' },
  { key: 'social', label: 'Services sociaux', icon: 'family', link: '/famille/social', desc: 'Demander un accompagnement' },
  { key: 'vaccination', label: 'Vaccination', icon: 'shield', link: '/famille/vaccination', desc: 'Dates fixées par le centre de santé' },
  { key: 'protection', label: 'Protection', icon: 'lock', link: '/famille/protection', desc: 'Informations et orientation' },
  { key: 'prescolaire', label: 'Préscolaire', icon: 'school', link: '/famille/prescolaire', desc: 'Crèches et jardins d’enfants' },
] as const;

@Component({
  selector: 'nk-family-dashboard',
  imports: [DateBlock, DatePipe, FormsModule, RouterLink, Icon, JourneyPath, Modal, PageHeader, Empty, EventRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="'Bonjour ' + firstName()" [subtitle]="(today | date: 'EEEE d MMMM') ?? ''">
    <div class="child-switch" role="group" aria-label="Profils suivis">
      @if (store.children().length > 1) {
        @for (c of store.children(); track c.id) {
          <button [class.sel]="c.id === child()?.id" [attr.aria-pressed]="c.id === child()?.id" (click)="store.select(c.id)">{{ c.display_name }} · {{ c.age_label }}</button>
        }
      }
      <button class="add" (click)="openAdd()"><nk-icon name="plus" [size]="15" /> Ajouter un profil</button>
    </div>
  </nk-page-header>

  @if (child(); as c) {
    <section class="journey-card" aria-label="Mon parcours">
      <div class="jc-top">
        <div class="grow"><h2>{{ c.stage === 'GROSSESSE' ? 'Mon suivi de grossesse' : c.display_name }}</h2>
          <p><b class="nowrap">{{ c.age_label }}</b>@if (c.stage !== 'GROSSESSE') { · {{ phase() }} }</p></div>
        <a class="btn btn-outline btn-sm" routerLink="/famille/parcours">Voir le parcours</a>
      </div>
      <nk-path [months]="c.stage === 'GROSSESSE' ? null : c.age_months" [pregnancyMonth]="c.pregnancy_month" />
      <div class="jc-next">
        @if (stats()?.next_step; as n) {
          <nk-date [date]="n.date" [time]="n.time" />
          <div class="grow"><small>Prochaine étape, {{ daysText(stats()!.days_to_next) }}</small>
            <b>{{ n.title }}</b><span>{{ n.place || n.structure_name || 'Lieu à préciser' }}</span></div>
        } @else {
          <div class="grow"><small>Prochaine étape</small>
            @if (c.stage === 'GROSSESSE') { <b>La sage-femme fixe votre consultation prénatale</b><span>Écrivez-lui depuis « Messages ».</span> }
            @else { <b>Prendre rendez-vous au centre de santé</b><span>Les dates apparaîtront ici avec un rappel.</span> }</div>
        }
        @if (c.stage === 'GROSSESSE' && c.is_owner !== false) {
          <button class="btn btn-accent" (click)="openBirth()"><nk-icon name="baby" [size]="18" /> Mon bébé est né</button>
        }
      </div>
      <p class="jc-note">{{ stepsText() }}.
        @if (c.stage === 'GROSSESSE') {
          @if (c.expected_date) { Naissance prévue vers le {{ c.expected_date | date: 'd MMMM y' }} (date déclarée, indicative). }
          @if (c.is_owner !== false) { <a routerLink="/famille/confidentialite">Arrêter ce suivi</a> }
        }</p>
    </section>

    <div class="dash">
      <div class="stack">
        @if (alerts().length || phoneToCheck()) {
          <section class="card" aria-label="À faire">
            <div class="card-header"><h2 class="card-title">À faire maintenant</h2></div>
            @for (a of alerts(); track a.text) {
              <a class="list-row todo-row" [class.high]="a.level === 'high'" [routerLink]="a.link">
                <span class="tile tile-sm"><nk-icon [name]="a.icon" [size]="19" /></span>
                <span class="grow">{{ a.text }}</span><span class="link nowrap">{{ a.label }}</span></a>
            }
            @if (phoneToCheck()) {
              <a class="list-row todo-row" [routerLink]="auth.accountLink()">
                <span class="tile tile-sm"><nk-icon name="phone" [size]="19" /></span>
                <span class="grow">Vérifiez votre numéro de téléphone pour retrouver votre compte si vous oubliez votre mot de passe.</span><span class="link nowrap">Vérifier</span></a>
            }
          </section>
        }
        <section class="card">
          <div class="card-header"><h2 class="card-title">Prochains événements</h2>
            <a class="link small" routerLink="/famille/rendez-vous">Tout l'agenda</a></div>
          @for (s of upcoming(); track s.id) {
            <nk-event-row [step]="s" (changed)="refresh()" />
          } @empty { <nk-empty text="Aucun événement daté à venir." icon="calendar" /> }
        </section>
      </div>

      <div class="quick">
        <a class="card assistant-cta main-cta" routerLink="/famille/assistant">
          <span class="tile"><nk-icon name="mic" [size]="22" /></span>
          <span class="grow"><b>Demander à NUNYA</b>
            <span class="list-sub">À voix haute, en images ou par écrit</span></span></a>
        <a class="card assistant-cta" routerLink="/famille/messages">
          <span class="tile"><nk-icon name="chat" [size]="22" /></span>
          <span class="grow"><b>Écrire à un professionnel</b>
            <span class="list-sub">Sage-femme, centre de santé, mairie, service social</span></span>
          @if (dash()?.unread_messages) { <span class="badge badge-warn">{{ unreadText() }}</span> }</a>
        <a class="card assistant-cta" routerLink="/famille/eveil">
          <span class="tile"><nk-icon name="sun" [size]="22" /></span>
          <span class="grow"><b>Chansons et histoires</b>
            <span class="list-sub">À partager avec l'enfant</span></span></a>
      </div>
    </div>

    <section aria-label="Services">
      <h2 class="section-h">Mes services</h2>
      <div class="service-grid">
        @for (s of services; track s.key) {
          <a class="service-tile card" [routerLink]="s.link">
            <span class="tile"><nk-icon [name]="s.icon" [size]="22" /></span>
            <b>{{ s.label }}</b><small>{{ serviceBadge(s.key) || s.desc }}</small></a>
        }
      </div>
    </section>

    <section>
      <div class="row section-row"><h2 class="section-h">{{ c.stage === 'GROSSESSE' ? 'Conseils pour la grossesse' : 'Conseils pour ' + c.display_name }}</h2><span class="spacer"></span>
        <a class="link small" [routerLink]="c.stage === 'GROSSESSE' ? '/famille/nutrition' : '/famille/conseils'">Tous les conseils</a></div>
      <div class="three-col">
        @for (t of tips(); track t.id) {
          <article class="tip-card card">
            <h4>{{ t.title }}</h4><p>{{ t.summary }}</p>
            @if (t.is_demo) { <span class="demo-note">Contenu de démonstration</span> }
          </article>
        } @empty { <div class="card span-all"><nk-empty text="Les conseils apparaîtront ici." icon="book" /></div> }
      </div>
    </section>

    <div class="alert alert-info"><nk-icon name="info" [size]="18" />
      <span>Les dates de vaccination et de consultation sont fixées uniquement par le centre de santé.
        L’application ne formule aucun diagnostic et ne recommande aucun traitement.
        @if (demo) { Contenus de démonstration : dans le pilote, chaque contenu sera validé et daté par un professionnel de santé désigné avant d'être visible. }</span></div>
  } @else if (store.loaded()) {
    <nk-empty text="Aucun profil enregistré. Ajoutez un enfant ou un suivi de grossesse pour voir les premières étapes." icon="baby" />
  }

  @if (adding()) {
    <nk-modal title="Ajouter un profil" (closed)="adding.set(false)">
      <div class="seg" role="radiogroup" aria-label="Type de profil">
        <button type="button" role="radio" [attr.aria-checked]="form.stage === 'NE'" [class.sel]="form.stage === 'NE'" (click)="form.stage = 'NE'">
          <nk-icon name="baby" [size]="18" /> Un enfant</button>
        <button type="button" role="radio" [attr.aria-checked]="form.stage === 'GROSSESSE'" [class.sel]="form.stage === 'GROSSESSE'" (click)="form.stage = 'GROSSESSE'">
          <nk-icon name="heart" [size]="18" /> Une grossesse</button>
      </div>
      @if (form.stage === 'NE') {
        <div class="alert alert-info"><nk-icon name="shield" [size]="16" /><span>Seuls le prénom et la date de naissance sont demandés.</span></div>
        <div class="form-group"><label for="c1">Prénom</label><input id="c1" [(ngModel)]="form.first_name"></div>
        <div class="form-group"><label for="c2">Date de naissance</label><input id="c2" type="date" [max]="today" [(ngModel)]="form.birth_date"></div>
      } @else {
        <div class="form-grid">
          <div class="form-group"><label for="c3">Mois de grossesse</label>
            <select id="c3" [(ngModel)]="form.pregnancy_month_input">
              <option [ngValue]="null">J'indique la date prévue</option>
              @for (m of months; track m) { <option [ngValue]="m">{{ m }}{{ m === 1 ? 'er' : 'e' }} mois</option> }</select></div>
          <div class="form-group"><label for="c4">Date prévue (si connue)</label>
            <input id="c4" type="date" [min]="today" [(ngModel)]="form.expected_date"></div>
        </div>
        <div class="form-group"><label for="c5">Prénom choisi (facultatif)</label><input id="c5" [(ngModel)]="form.first_name"></div>
      }
      <div class="form-grid">
        <div class="form-group"><label for="c6">Quartier (facultatif)</label>
          <input id="c6" list="nk-new-quartiers" [ngModel]="form.quartier" (ngModelChange)="setQuartier($event)" maxlength="80" autocomplete="off"></div>
        <div class="form-group"><label for="c7">Commune</label>
          <input id="c7" list="nk-new-communes" [(ngModel)]="form.commune" maxlength="80" autocomplete="off"></div>
      </div>
      <small class="muted">Le quartier permet de vous proposer les centres de santé, hôpitaux et cliniques proches.</small>
      <datalist id="nk-new-quartiers">@for (q of quartiers(); track q) { <option [value]="q"></option> }</datalist>
      <datalist id="nk-new-communes">@for (x of loc()?.communes ?? []; track x.name) { <option [value]="x.name"></option> }</datalist>
      <label class="check-line"><input type="checkbox" [(ngModel)]="form.consent_sharing">
        J'accepte le partage d'une fiche minimale avec les services autorisés (orientation, naissance, rendez-vous).</label>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row">
        <button class="btn btn-secondary" (click)="adding.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="addChild()">Enregistrer</button>
      </div>
    </nk-modal>
  }

  @if (birthOpen() && child(); as c) {
    <nk-modal title="Mon bébé est né" (closed)="birthOpen.set(false)">
      <p>Félicitations ! Le suivi de grossesse devient le profil de votre enfant :
        le parcours continue, avec les premières étapes après la naissance.</p>
      <div class="form-group"><label for="b1">Date de naissance</label><input id="b1" type="date" [max]="today" [(ngModel)]="birth.birth_date"></div>
      <div class="form-group"><label for="b2">Prénom (facultatif)</label><input id="b2" [(ngModel)]="birth.first_name"></div>
      <div class="form-group"><label for="b3">Nombre de bébés</label>
        <select id="b3" name="babies" [ngModel]="birth.other_babies.length + 1" (ngModelChange)="setBabies(+$event)">
          <option [ngValue]="1">Un bébé</option><option [ngValue]="2">Des jumeaux</option><option [ngValue]="3">Des triplés</option><option [ngValue]="4">Quatre bébés</option></select></div>
      @for (b of birth.other_babies; track $index) {
        <div class="form-group"><label [for]="'b3n' + $index">Prénom du bébé n° {{ $index + 2 }} (facultatif)</label>
          <input [id]="'b3n' + $index" [name]="'baby' + $index" [(ngModel)]="birth.other_babies[$index]"></div>
      }
      <div class="alert alert-info"><nk-icon name="clipboard" [size]="16" />
        <span>L'enregistrement de la naissance à la mairie est préparé par le centre de santé : vous suivrez son avancement dans « Santé ».</span></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row">
        <button class="btn btn-secondary" (click)="birthOpen.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="declareBirth(c)">Confirmer la naissance</button>
      </div>
    </nk-modal>
  }`,
})
export class FamilyDashboard {
  protected readonly demo = environment.demo;
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(FamilyStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  protected readonly services = SERVICES;
  protected readonly months = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  protected readonly today = todayIso();
  protected readonly dash = signal<ParentDashboard | null>(null);
  protected readonly steps = signal<Step[]>([]);
  protected readonly referrals = signal<Referral[]>([]);
  protected readonly contents = signal<Content[]>([]);
  protected readonly adding = signal(false);
  protected readonly birthOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected form = this.emptyForm();
  protected readonly loc = signal<Localities | null>(null);
  protected readonly quartiers = computed(() => [...new Set((this.loc()?.communes ?? []).flatMap((c) => c.quartiers))].sort());
  protected birth = { birth_date: '', first_name: '', other_babies: [] as string[] };

  protected readonly child = this.store.selected;
  protected readonly stats = computed(() => this.dash()?.children.find((c) => c.id === this.child()?.id) ?? null);
  protected readonly phase = computed(() => phaseOf(this.child()));
  protected readonly stepsText = computed(() => {
    const done = this.stats()?.steps_done ?? 0, total = this.stats()?.steps_total ?? 0;
    return `${done} étape${done > 1 ? 's' : ''} réalisée${done > 1 ? 's' : ''} sur ${total}`;
  });
  protected readonly unreadText = computed(() => { const n = this.dash()?.unread_messages ?? 0; return n > 1 ? `${n} non lus` : `${n} non lu`; });
  protected readonly firstName = computed(() => (this.auth.user()?.display_name ?? '').replace(/\s*\(.*\)/, ''));
  protected readonly phoneToCheck = computed(() => { const u = this.auth.user(); return !!u?.sms_available && u.phone_verified === false; });
  protected readonly upcoming = computed(() => this.steps()
    .filter((s) => (s.date && s.date >= this.today && ['UPCOMING', 'CONFIRMED', 'POSTPONED'].includes(s.status)) || s.needs_regularization)
    .sort((a, b) => Number(b.needs_regularization) - Number(a.needs_regularization) || (a.date ?? '').localeCompare(b.date ?? '') || (a.time ?? '').localeCompare(b.time ?? ''))
    .slice(0, 5));

  /** Alertes classées par importance : régularisation et état civil d'abord. */
  protected readonly alerts = computed<Alert[]>(() => {
    const s = this.stats();
    const d = this.dash();
    const out: Alert[] = [];
    if (!s) return out;
    if (s.to_regularize) out.push({ level: 'high', icon: 'clock', text: `${s.to_regularize > 1 ? s.to_regularize + ' rendez-vous passés non confirmés' : 'Un rendez-vous passé non confirmé'} : dites-nous ce qui s'est passé.`, link: '/famille/regulariser', label: 'Régulariser' });
    if (s.birth_status?.status === 'INCOMPLETE') out.push({ level: 'high', icon: 'clipboard', text: `Enregistrement de la naissance : la mairie demande un complément. ${s.birth_status.missing_info ?? ''}`, link: '/famille/sante', label: 'Voir le dossier' });
    const n = s.next_step;
    if (n && s.days_to_next !== null && s.days_to_next <= 1) out.push({ level: n.priority === 'HAUTE' ? 'high' : 'normal', icon: 'calendar', text: `${n.title} ${s.days_to_next === 0 ? "aujourd'hui" : 'demain'}${n.time ? ' à ' + n.time.slice(0, 5) : ''}.`, link: '/famille/rendez-vous', label: 'Agenda' });
    if (d?.unread_messages) out.push({ level: 'normal', icon: 'chat', text: `${d.unread_messages > 1 ? d.unread_messages + ' nouveaux messages' : 'Un nouveau message'} dans votre espace d'accompagnement.`, link: '/famille/messages', label: 'Lire' });
    if (s.birth_status && ['SENT', 'RECEIVED', 'PROCESSING'].includes(s.birth_status.status)) out.push({ level: 'normal', icon: 'clipboard', text: `Enregistrement de la naissance : ${s.birth_status.status_label.toLowerCase()}.`, link: '/famille/sante', label: 'Suivre' });
    // Parcours de configuration : le quartier, puis la structure qui suit la grossesse ou l'enfant.
    const c = this.child();
    if (c && !c.closed && c.is_owner !== false) {
      if (!c.quartier) out.push({ level: 'normal', icon: 'pin', text: 'Indiquez votre quartier : nous vous proposerons les CMS, hôpitaux et cliniques proches.', link: '/famille/suivi', label: 'Indiquer' });
      else if (!c.followed_structure && !c.followed_elsewhere && !c.midwife_name) out.push({ level: 'normal', icon: 'heart', text: c.stage === 'GROSSESSE' ? 'Choisissez la structure qui suit votre grossesse, ou demandez un suivi par une sage-femme.' : 'Indiquez la structure de santé qui suit votre enfant.', link: '/famille/suivi', label: 'Choisir' });
    }
    if (s.open_referrals) out.push({ level: 'normal', icon: 'send', text: `${s.open_referrals > 1 ? s.open_referrals + ' orientations en cours' : 'Une orientation en cours'} vers un service.`, link: '/famille/orientations', label: 'Voir' });
    return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
  });

  protected readonly tips = computed(() => {
    const c = this.child();
    if (!c) return [];
    if (c.stage === 'GROSSESSE') return this.contents().filter((t) => t.audience === 'GROSSESSE').slice(0, 3);
    const m = c.age_months;
    return this.contents().filter((t) => t.audience !== 'GROSSESSE' && t.language === 'FR' && t.min_age_months <= m && m <= t.max_age_months).slice(0, 3);
  });

  constructor() {
    this.store.load();
    this.refreshDash();
    this.api.referrals().subscribe((r) => this.referrals.set(r));
    this.api.contents({ language: 'FR' }).subscribe((c) => this.contents.set(c));
    effect(() => {
      const c = this.child();
      if (c) this.api.steps(c.id).subscribe((s) => this.steps.set(s));
    });
  }

  private emptyForm() {
    // Le quartier d'un autre profil de la famille est repris : on le corrige s'il le faut.
    const near = this.store.children().find((c) => c.quartier);
    return { stage: 'NE' as 'NE' | 'GROSSESSE', first_name: '', birth_date: '', expected_date: '', pregnancy_month_input: null as number | null, consent_sharing: false,
      quartier: near?.quartier ?? '', commune: near?.commune ?? '', country: near?.country || 'Togo' };
  }
  private refreshDash() { this.api.parentDashboard().subscribe((d) => this.dash.set(d)); }

  protected refresh() {
    this.refreshDash();
    const c = this.child();
    if (c) this.api.steps(c.id).subscribe((s) => this.steps.set(s));
  }

  protected serviceBadge(key: string): string {
    const steps = this.steps();
    const open = (cats: string[]) => steps.filter((s) => cats.includes(s.category) && s.date && s.date >= this.today && ['UPCOMING', 'CONFIRMED'].includes(s.status));
    if (key === 'sante') { const n = open(['CONSULTATION', 'PRENATAL']).length; return n ? `${n} rendez-vous` : ''; }
    if (key === 'vaccination') { const v = open(['VACCINATION'])[0]; return v ? 'Prochaine : ' + v.date!.slice(8, 10) + '/' + v.date!.slice(5, 7) : ''; }
    if (key === 'social') { const n = this.dash()?.open_requests ?? 0; return n ? pluriel(n, 'demande') : ''; }
    return '';
  }

  protected daysText(d: number | null | undefined) {
    if (d === null || d === undefined) return '';
    if (d === 0) return "aujourd'hui";
    if (d === 1) return 'demain';
    return `dans ${d} jours`;
  }

  protected catIcon(c: string) {
    return ({ NUTRITION: 'leaf', EVEIL: 'sun', HYGIENE: 'drop', PROTECTION: 'shield', SERVICES: 'pin' } as Record<string, string>)[c] ?? 'book';
  }

  protected openAdd() {
    this.form = this.emptyForm();
    this.error.set('');
    this.adding.set(true);
    if (!this.loc()) this.api.localities().subscribe({ next: (l) => this.loc.set(l), error: () => {} });
  }

  /** Un quartier connu dans une seule commune remplit la commune. */
  protected setQuartier(q: string) {
    this.form.quartier = q;
    const found = (this.loc()?.communes ?? []).filter((c) => c.quartiers.some((x) => x.toLowerCase() === q.trim().toLowerCase()));
    if (found.length === 1) { this.form.commune = found[0].name; this.form.country = found[0].country; }
  }
  protected openBirth() { this.birth = { birth_date: this.today, first_name: this.child()?.first_name ?? '', other_babies: [] }; this.error.set(''); this.birthOpen.set(true); }

  protected addChild() {
    this.error.set('');
    const f = this.form;
    const place = { quartier: f.quartier.trim(), commune: f.commune.trim(), country: f.country.trim() || 'Togo' };
    const body: Partial<Child> & Record<string, unknown> = f.stage === 'NE'
      ? { stage: 'NE', first_name: f.first_name, birth_date: f.birth_date, consent_sharing: f.consent_sharing, ...place }
      : { stage: 'GROSSESSE', first_name: f.first_name, expected_date: f.expected_date || null, pregnancy_month_input: f.expected_date ? null : f.pregnancy_month_input, consent_sharing: f.consent_sharing, ...place };
    this.busy.set(true);
    this.api.addChild(body).subscribe({
      next: (c) => {
        this.busy.set(false);
        this.adding.set(false);
        this.toast.ok(c.stage === 'GROSSESSE' ? `Suivi de grossesse créé (n° ${c.code}).` : `Profil ${de(c.display_name)} créé (n° ${c.code}).`);
        this.store.load();
        this.store.select(c.id);
        this.refreshDash();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }

  protected setBabies(n: number) {
    const names = this.birth.other_babies;
    this.birth.other_babies = Array.from({ length: n - 1 }, (_, i) => names[i] ?? '');
  }

  protected declareBirth(c: Child) {
    this.error.set('');
    this.busy.set(true);
    this.api.declareBirth(c.id, { birth_date: this.birth.birth_date, first_name: this.birth.first_name.trim(),
      other_babies: this.birth.other_babies.map((b) => b.trim()) }).subscribe({
      next: (n) => {
        this.busy.set(false);
        this.birthOpen.set(false);
        this.toast.ok(`Bienvenue ${[n, ...(n.twins ?? [])].map((b) => b.display_name).join(' et ')} ! Le parcours continue avec les premières étapes.`);
        this.store.load();
        this.refresh();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
