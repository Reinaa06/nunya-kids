import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { Child, Localities, ServiceRequest, Structure } from '../../core/models';
import { OfflineService } from '../../core/offline/offline.service';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, ToastService, todayIso } from '../../shared/ui';
import { FamilyStore } from './family.store';
import { ChildSwitch } from './services';

type Place = { country: string; commune: string; quartier: string };
const FACILITIES = [
  { v: '', l: 'Tous' }, { v: 'CMS', l: 'CMS' }, { v: 'HOPITAL', l: 'Hôpitaux' }, { v: 'CLINIQUE', l: 'Cliniques privées' },
] as const;
const OPEN = ['NEW', 'RECEIVED', 'IN_PROGRESS'];

/**
 * « Mon quartier et mon suivi » : où vit l'enfant (et où il est né), la structure qui le suit, et le signalement
 * d'un déménagement aux services qui le suivent. Le quartier permet de proposer les CMS, hôpitaux et cliniques
 * où exercent des sages-femmes : la famille demande un suivi, ou indique où elle est déjà suivie.
 */
@Component({
  selector: 'nk-family-suivi',
  imports: [DatePipe, FormsModule, RouterLink, Icon, Empty, Modal, PageHeader, ChildSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.body{padding:16px 20px;display:flex;flex-direction:column;gap:12px} .body p{margin:0}
    .place{font-size:var(--t-lg);font-weight:700;color:var(--ink)}
    .grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    @media (max-width:700px){.grid3{grid-template-columns:1fr}}
    .st{display:flex;flex-direction:column;gap:6px;padding:14px 20px;border-top:1px solid var(--border)} .st p{margin:0}
    .group{padding:10px 20px 0;font-size:var(--t-sm);font-weight:700;color:var(--ink2)}`,
  template: `
  <nk-page-header title="Mon quartier et mon suivi" subtitle="Où vous habitez, où l'enfant est né et qui vous suit : le suivi ne reste jamais vague" />
  <nk-child-switch />
  @if (demo) { <div class="alert alert-info"><nk-icon name="info" [size]="16" /><span>Communes, quartiers et structures de démonstration : ils sont fictifs.</span></div> }

  @if (child(); as c) {
    <!-- Où vit l'enfant -->
    <div class="card">
      <div class="card-header"><h2 class="card-title grow">{{ c.stage === 'GROSSESSE' ? 'Où vivez-vous ?' : 'Où vit ' + c.display_name + ' ?' }}</h2></div>
      <div class="body">
        @if (c.quartier && !editing()) {
          <p class="place">{{ c.quartier }}, {{ c.commune || 'commune à préciser' }}, {{ c.country || 'Togo' }}</p>
          <div class="row">
            <button class="btn btn-secondary btn-sm" (click)="startEdit(c)">Corriger une erreur</button>
            <button class="btn btn-primary btn-sm" (click)="startMove(c)"><nk-icon name="home" [size]="14" /> Signaler un déménagement</button>
          </div>
          <p class="small muted">Un déménagement prévient les services qui vous suivent, pour décider de la suite du suivi.</p>
        } @else {
          @if (!c.quartier) { <p>Indiquez votre quartier : nous vous proposerons les structures de santé proches.</p> }
          <div class="grid3">
            <div class="form-group"><label for="q">Quartier</label>
              <input id="q" list="nk-quartiers" [ngModel]="form().quartier" (ngModelChange)="setQuartier(form, $event)" maxlength="80" autocomplete="off"></div>
            <div class="form-group"><label for="cm">Commune</label>
              <input id="cm" list="nk-communes" [ngModel]="form().commune" (ngModelChange)="patch(form, { commune: $event })" maxlength="80" autocomplete="off"></div>
            <div class="form-group"><label for="pa">Pays</label>
              <input id="pa" list="nk-pays" [ngModel]="form().country" (ngModelChange)="patch(form, { country: $event })" maxlength="60" autocomplete="off"></div>
          </div>
          @if (recognized()) { <p class="small" role="status"><nk-icon name="check" [size]="14" /> Commune reconnue : {{ recognized() }}</p> }
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <div class="row">
            <button class="btn btn-primary" [disabled]="busy() || form().quartier.trim().length < 2 || form().commune.trim().length < 2" (click)="saveLocation(c)">Enregistrer</button>
            @if (c.quartier) { <button class="btn btn-secondary" (click)="editing.set(false)">Annuler</button> }
          </div>
        }
      </div>
    </div>

    @if (c.stage !== 'GROSSESSE') {
      <div class="card">
        <div class="card-header"><h2 class="card-title">Lieu de naissance</h2></div>
        <div class="body">
          @if (c.birth_commune && !editBirth()) {
            <p class="place">{{ c.birth_quartier ? c.birth_quartier + ', ' : '' }}{{ c.birth_commune }}, {{ c.birth_country || 'Togo' }}</p>
            <p class="small muted">Reconnu à partir de la structure qui a déclaré la naissance, ou indiqué par vous.
              <button class="btn btn-ghost btn-sm" (click)="startBirth(c)">Corriger</button></p>
          } @else {
            <p>Dans quelle commune est né·e {{ c.display_name }} ? La mairie compétente en dépend.</p>
            <div class="grid3">
              <div class="form-group"><label for="bq">Quartier</label>
                <input id="bq" list="nk-quartiers" [ngModel]="birth().quartier" (ngModelChange)="setQuartier(birth, $event)" maxlength="80"></div>
              <div class="form-group"><label for="bc">Commune</label>
                <input id="bc" list="nk-communes" [ngModel]="birth().commune" (ngModelChange)="patch(birth, { commune: $event })" maxlength="80"></div>
              <div class="form-group"><label for="bp">Pays</label>
                <input id="bp" list="nk-pays" [ngModel]="birth().country" (ngModelChange)="patch(birth, { country: $event })" maxlength="60"></div>
            </div>
            <div class="row"><button class="btn btn-secondary" [disabled]="busy() || birth().commune.trim().length < 2" (click)="saveBirth(c)">Enregistrer le lieu de naissance</button>
              @if (c.birth_commune) { <button class="btn btn-ghost" (click)="editBirth.set(false)">Annuler</button> }</div>
          }
        </div>
      </div>
    }

    <!-- Structure de suivi -->
    <div class="card">
      <div class="card-header"><h2 class="card-title">Ma structure de suivi</h2></div>
      <div class="body">
        @if (c.midwife_name) {
          <div class="alert alert-success"><nk-icon name="check" [size]="16" />
            <span>Suivi pris en charge par <b>{{ c.midwife_name }}</b>{{ c.followed_structure ? ', ' + c.followed_structure.name : '' }}
              {{ c.midwife_since ? 'depuis le ' + (c.midwife_since | date: 'd MMMM y') : '' }}.
              <a class="link" routerLink="/famille/messages">Écrire</a></span></div>
        } @else if (c.followed_structure) {
          <p>Structure indiquée : <b>{{ c.followed_structure.name }}</b>{{ c.followed_structure.facility_label ? ' · ' + c.followed_structure.facility_label : '' }}</p>
        } @else if (c.followed_elsewhere) {
          <p>Structure indiquée : <b>{{ c.followed_elsewhere }}</b> (hors de la liste)</p>
        } @else {
          <p>Choisissez où vous êtes suivi·e : demandez un suivi par une sage-femme, ou indiquez la structure qui vous suit déjà.</p>
        }
        @if (pending(); as r) {
          <div class="alert alert-info"><nk-icon name="clock" [size]="16" />
            <span>Demande de suivi {{ r.reference }} envoyée à <b>{{ r.to_structure.name }}</b> le {{ r.created_at | date: 'd MMMM' }} : {{ r.status_label.toLowerCase() }}.
              Vous recevrez un message avec le nom de la sage-femme qui vous suivra.</span></div>
        }
        <div class="filters" role="group" aria-label="Type d'établissement">
          @for (f of facilities; track f.v) { <button class="chip" [class.sel]="facility() === f.v" [attr.aria-pressed]="facility() === f.v" (click)="facility.set(f.v)">{{ f.l }}</button> }
        </div>
      </div>
      @for (g of groups(); track g.title) {
        <div class="group">{{ g.title }}</div>
        @for (s of g.items; track s.id) {
          <div class="st">
            <div class="row"><b class="grow">{{ s.name }}</b>
              @if (s.facility_label) { <span class="badge badge-neutral">{{ s.facility_label }}</span> }
              @if (c.followed_structure?.id === s.id) { <span class="badge badge-success">Ma structure</span> }</div>
            <p class="small muted">{{ s.area }}{{ s.commune ? ' · ' + s.commune : '' }}{{ s.hours ? ' · ' + s.hours : '' }}</p>
            @if (s.address_hint) { <p class="small">{{ s.address_hint }}</p> }
            @if (c.followed_structure?.id !== s.id && !c.closed) {
              <div class="row">
                @if (s.kind === 'MATERNITE' && !pending() && !c.midwife_name && (c.stage === 'GROSSESSE' || c.age_months < 3)) {
                  <button class="btn btn-primary btn-sm" [disabled]="busy()" (click)="asking.set(s)">Demander un suivi</button>
                }
                <button class="btn btn-secondary btn-sm" [disabled]="busy()" (click)="declare(c, s)">{{ c.stage === 'GROSSESSE' ? "J'y suis déjà suivie" : 'Mon enfant y est déjà suivi' }}</button>
              </div>
            }
          </div>
        }
      } @empty { <nk-empty text="Aucune structure de ce type dans le répertoire." icon="heart" /> }
      <div class="body line-top">
        @if (!elsewhereOpen()) {
          <button class="btn btn-ghost btn-sm" (click)="elsewhereOpen.set(true)">Ma structure n'est pas dans la liste</button>
        } @else {
          <div class="grid3">
            <div class="form-group"><label for="et">Type</label>
              <select id="et" [ngModel]="other().type" (ngModelChange)="other.set({ ...other(), type: $event })">
                <option value="Autre">Je ne sais pas</option><option>CMS</option><option>Hôpital</option><option>Clinique privée</option></select></div>
            <div class="form-group"><label for="en">Nom</label><input id="en" [ngModel]="other().name" (ngModelChange)="other.set({ ...other(), name: $event })" maxlength="100"></div>
            <div class="form-group"><label for="eq">Quartier</label><input id="eq" list="nk-quartiers" [ngModel]="other().quartier" (ngModelChange)="other.set({ ...other(), quartier: $event })" maxlength="50"></div>
          </div>
          <div class="row"><button class="btn btn-primary btn-sm" [disabled]="busy() || other().name.trim().length < 2" (click)="saveElsewhere(c)">Enregistrer</button>
            <button class="btn btn-secondary btn-sm" (click)="elsewhereOpen.set(false)">Annuler</button></div>
        }
      </div>
    </div>

    <!-- Déménagements déjà signalés -->
    @if (c.moves?.length) {
      <div class="card">
        <div class="card-header"><h2 class="card-title">Déménagements signalés</h2></div>
        @for (m of c.moves!.slice().reverse(); track m.at) {
          <div class="st">
            <b>{{ m.at | date: 'd MMMM y' }} : {{ m.to.quartier }}, {{ m.to.commune }}</b>
            <p class="small muted">Avant : {{ m.from.quartier || 'non indiqué' }}{{ m.from.commune ? ', ' + m.from.commune : '' }}
              · {{ m.informed.length ? 'Prévenus : ' + m.informed.join(', ') : 'Aucun service à prévenir' }}</p>
          </div>
        }
      </div>
    }
  } @else { <nk-empty text="Chargement…" icon="home" /> }

  <datalist id="nk-communes">@for (x of loc()?.communes ?? []; track x.name) { <option [value]="x.name"></option> }</datalist>
  <datalist id="nk-quartiers">@for (q of quartiers(); track q) { <option [value]="q"></option> }</datalist>
  <datalist id="nk-pays">@for (p of loc()?.countries ?? ['Togo']; track p) { <option [value]="p"></option> }</datalist>

  @if (asking(); as s) {
    <nk-modal title="Demander un suivi" (closed)="asking.set(null)">
      <p>Votre demande part à <b>{{ s.name }}</b>. Une sage-femme l'accepte, puis vous propose vos rendez-vous dans la messagerie.</p>
      <div class="form-group mt-3"><label for="am">Message (facultatif)</label>
        <textarea id="am" [ngModel]="note()" (ngModelChange)="note.set($event)" maxlength="400" placeholder="Par exemple : disponible le matin"></textarea>
        <small class="muted">N'écrivez pas d'information médicale : la sage-femme en parlera avec vous.</small></div>
      <div foot class="row"><button class="btn btn-secondary" (click)="asking.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="ask(child()!, s)">Envoyer la demande</button></div>
    </nk-modal>
  }

  @if (moving()) {
    <nk-modal title="Signaler un déménagement" (closed)="moving.set(false)">
      <p>Les services qui vous suivent recevront un message pour organiser la suite : poursuite du suivi, ou relais vers une structure proche de votre nouveau domicile.</p>
      <div class="form-group mt-3"><label for="mq">Nouveau quartier</label>
        <input id="mq" list="nk-quartiers" [ngModel]="move().quartier" (ngModelChange)="setQuartier(move, $event)" maxlength="80"></div>
      <div class="form-group"><label for="mc">Nouvelle commune</label>
        <input id="mc" list="nk-communes" [ngModel]="move().commune" (ngModelChange)="patch(move, { commune: $event })" maxlength="80"></div>
      <div class="form-group"><label for="mp">Pays</label>
        <input id="mp" list="nk-pays" [ngModel]="move().country" (ngModelChange)="patch(move, { country: $event })" maxlength="60"></div>
      <div class="form-group"><label for="md">Date du déménagement (facultatif)</label>
        <input id="md" type="date" [ngModel]="movedOn()" (ngModelChange)="movedOn.set($event)"></div>
      <div class="form-group"><label for="mn">Précision (facultatif)</label>
        <input id="mn" [ngModel]="note()" (ngModelChange)="note.set($event)" maxlength="200" placeholder="Par exemple : chez un membre de la famille"></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="moving.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy() || move().quartier.trim().length < 2 || move().commune.trim().length < 2" (click)="sendMove(child()!)">Prévenir les services</button></div>
    </nk-modal>
  }`,
})
export class FamilySuiviPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly store = inject(FamilyStore);
  protected readonly demo = environment.demo;
  protected readonly facilities = FACILITIES;
  protected readonly child = this.store.selected;
  protected readonly loc = signal<Localities | null>(null);
  protected readonly structures = signal<Structure[]>([]);
  protected readonly requests = signal<ServiceRequest[]>([]);
  protected readonly facility = signal<string>('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly editing = signal(false);
  protected readonly editBirth = signal(false);
  protected readonly moving = signal(false);
  protected readonly elsewhereOpen = signal(false);
  protected readonly asking = signal<Structure | null>(null);
  protected readonly note = signal('');
  protected readonly movedOn = signal('');
  protected readonly recognized = signal('');
  protected readonly form = signal<Place>({ country: 'Togo', commune: '', quartier: '' });
  protected readonly birth = signal<Place>({ country: 'Togo', commune: '', quartier: '' });
  protected readonly move = signal<Place>({ country: 'Togo', commune: '', quartier: '' });
  protected readonly other = signal({ type: 'Autre', name: '', quartier: '' });

  /** Tous les quartiers connus, pour la saisie guidée. */
  protected readonly quartiers = computed(() => [...new Set((this.loc()?.communes ?? []).flatMap((c) => c.quartiers))].sort());
  protected readonly pending = computed(() => this.requests().find((r) => r.kind === 'SUIVI' && r.child?.code === this.child()?.code && OPEN.includes(r.status)) ?? null);
  /** Structures proches d'abord : même quartier, même commune, puis ailleurs. */
  protected readonly groups = computed(() => {
    const c = this.child();
    const f = this.facility();
    const list = this.structures().filter((s) => !f || s.facility === f);
    const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
    const q = list.filter((s) => same(s.area, c?.quartier) && same(s.commune, c?.commune));
    const cm = list.filter((s) => !q.includes(s) && same(s.commune, c?.commune));
    const rest = list.filter((s) => !q.includes(s) && !cm.includes(s));
    return [
      { title: 'Dans votre quartier', items: q }, { title: 'Dans votre commune', items: cm },
      { title: c?.commune ? 'Ailleurs' : 'Toutes les structures', items: rest },
    ].filter((g) => g.items.length);
  });

  constructor() {
    this.store.load();
    this.api.localities().subscribe({ next: (l) => this.loc.set(l), error: () => {} });
    this.api.structures({ kind: 'MATERNITE,SANTE' }).subscribe({ next: (s) => this.structures.set(s.filter((x) => x.facility)), error: () => {} });
    this.loadRequests();
    effect(() => {
      const c = this.child();
      this.editing.set(false);
      this.editBirth.set(false);
      if (c) this.form.set({ country: c.country || 'Togo', commune: c.commune ?? '', quartier: c.quartier ?? '' });
    });
    // Une action gardée hors connexion vient de partir (déménagement, demande) : on affiche l'état à jour.
    const off = inject(OfflineService);
    let first = true;
    effect(() => {
      off.lastSync();
      if (first) { first = false; return; }
      untracked(() => { this.store.load(); this.loadRequests(); });
    });
  }

  private loadRequests() { this.api.requests({ kind: 'SUIVI' }).subscribe({ next: (r) => this.requests.set(r), error: () => {} }); }

  protected patch(target: WritableSignal<Place>, change: Partial<Place>) { target.set({ ...target(), ...change }); }

  /** Reconnaissance de la commune : un quartier connu dans une seule commune la remplit tout seul. */
  protected setQuartier(target: WritableSignal<Place>, quartier: string) {
    const found = (this.loc()?.communes ?? []).filter((c) => c.quartiers.some((q) => q.toLowerCase() === quartier.trim().toLowerCase()));
    if (found.length === 1) {
      target.set({ ...target(), quartier, commune: found[0].name, country: found[0].country });
      this.recognized.set(found[0].name);
    } else {
      target.set({ ...target(), quartier });
      this.recognized.set('');
    }
  }

  protected startEdit(c: Child) { this.form.set({ country: c.country || 'Togo', commune: c.commune ?? '', quartier: c.quartier ?? '' }); this.editing.set(true); }
  protected startBirth(c: Child) { this.birth.set({ country: c.birth_country || 'Togo', commune: c.birth_commune ?? '', quartier: c.birth_quartier ?? '' }); this.editBirth.set(true); }
  protected startMove(c: Child) {
    this.move.set({ country: c.country || 'Togo', commune: '', quartier: '' });
    this.note.set('');
    this.movedOn.set(todayIso());
    this.error.set('');
    this.moving.set(true);
  }

  private save(c: Child, body: Partial<Child>, ok: string, then?: () => void) {
    this.busy.set(true);
    this.error.set('');
    this.api.updateChild(c.id, body).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.store.children.update((all) => all.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
        this.toast.ok(ok);
        then?.();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); this.toast.error(errorMessage(e)); },
    });
  }

  protected saveLocation(c: Child) {
    const f = this.form();
    this.save(c, { country: f.country.trim() || 'Togo', commune: f.commune.trim(), quartier: f.quartier.trim() }, 'Quartier enregistré.', () => this.editing.set(false));
  }

  protected saveBirth(c: Child) {
    const b = this.birth();
    this.save(c, { birth_country: b.country.trim() || 'Togo', birth_commune: b.commune.trim(), birth_quartier: b.quartier.trim() }, 'Lieu de naissance enregistré.', () => this.editBirth.set(false));
  }

  protected declare(c: Child, s: Structure) {
    this.save(c, { followed_structure_id: s.id }, 'Structure de suivi enregistrée.');
  }

  protected saveElsewhere(c: Child) {
    const o = this.other();
    const text = `${o.type === 'Autre' ? '' : o.type + ' '}${o.name.trim()}${o.quartier.trim() ? ', ' + o.quartier.trim() : ''}`;
    this.save(c, { followed_structure_id: null, followed_elsewhere: text }, 'Structure de suivi enregistrée.', () => this.elsewhereOpen.set(false));
  }

  protected ask(c: Child, s: Structure) {
    this.busy.set(true);
    this.api.createRequest({ kind: 'SUIVI', to_structure_id: s.id, category: 'Suivi', child: c.id, message: this.note().trim() }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.asking.set(null);
        this.note.set('');
        if ((r as { pending?: boolean }).pending) this.toast.queued('Demande gardée sur le téléphone : elle partira au retour du réseau.');
        else this.toast.ok('Demande envoyée. Vous recevrez un message dès qu’une sage-femme l’accepte.');
        this.loadRequests();
      },
      error: (e) => { this.busy.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  protected sendMove(c: Child) {
    const m = this.move();
    this.busy.set(true);
    this.error.set('');
    this.api.moveChild(c.id, { country: m.country.trim() || 'Togo', commune: m.commune.trim(), quartier: m.quartier.trim(),
      moved_on: this.movedOn() || null, note: this.note().trim() }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.moving.set(false);
        if ((r as { pending?: boolean }).pending) {
          this.toast.queued('Déménagement gardé sur le téléphone : les services seront prévenus au retour du réseau.');
          return;
        }
        this.store.children.update((all) => all.map((x) => (x.id === r.id ? { ...x, ...r } : x)));
        this.toast.ok(r.informed.length ? `Déménagement signalé. Services prévenus : ${r.informed.join(', ')}.` : 'Déménagement enregistré. Aucun service ne vous suivait encore.');
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
