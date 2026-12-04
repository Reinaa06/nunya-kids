import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AccessLog, Content, LANG_LABEL, Lang, ProDashboard, Structure, User } from '../../core/models';
import { Icon } from '../../shared/icon';
import { ConfirmService, Empty, Modal, PageHeader, Stat, StatusBadge, ToastService } from '../../shared/ui';

@Component({
  selector: 'nk-admin-stats',
  imports: [Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="stats-grid">
    <nk-stat label="Utilisateurs" color="blue" [value]="s()['users']" [sub]="demo ? 'comptes de démonstration' : 'comptes'" />
    <nk-stat label="Rôles" color="teal" [value]="s()['roles']" sub="avec droits distincts" />
    <nk-stat label="Contenus à valider" color="ind" [value]="s()['contents_to_validate']" sub="par des professionnels" />
    <nk-stat label="Accès journalisés" color="green" [value]="s()['access_logs_week']" sub="cette semaine" />
  </div>`,
})
export class AdminStats {
  protected readonly demo = environment.demo;
  private readonly api = inject(ApiService);
  private readonly dash = signal<ProDashboard | null>(null);
  protected readonly s = computed(() => this.dash()?.stats ?? {});
  constructor() { this.api.proDashboard().subscribe((d) => this.dash.set(d)); }
}

// =========================================================================== utilisateurs
const ROLE_CHOICES = [
  { v: 'SANTE', l: 'Centre de santé', kinds: ['SANTE', 'NUTRITION'] },
  { v: 'AGENT', l: 'Agent de santé communautaire', kinds: ['COMMUNAUTAIRE'] },
  { v: 'PRESCOLAIRE', l: 'Structure préscolaire ou crèche', kinds: ['PRESCOLAIRE', 'EVEIL', 'CRECHE'] },
  { v: 'SOCIAL', l: 'Service social ou de protection', kinds: ['SOCIAL'] },
  { v: 'SAGE_FEMME', l: 'Sage-femme', kinds: ['MATERNITE', 'SANTE'] },
  { v: 'MAIRIE', l: 'Mairie / état civil', kinds: ['MAIRIE'] },
  { v: 'ADMIN', l: 'Administration', kinds: [] as string[] },
];
const KIND_CHOICES = [
  { v: 'SANTE', l: 'Centre de santé' }, { v: 'NUTRITION', l: 'Nutrition' }, { v: 'COMMUNAUTAIRE', l: 'Relais communautaire' },
  { v: 'PRESCOLAIRE', l: 'Préscolaire' }, { v: 'EVEIL', l: "Service d'éveil" }, { v: 'SOCIAL', l: 'Service social' },
  { v: 'MATERNITE', l: 'Maternité / sages-femmes' }, { v: 'MAIRIE', l: 'Mairie / état civil' }, { v: 'CRECHE', l: 'Crèche' },
];

@Component({
  selector: 'nk-admin-users',
  imports: [DatePipe, FormsModule, Icon, Modal, PageHeader, StatusBadge, AdminStats],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Administration" subtitle="Utilisateurs, rôles et contenus validés">
    <button class="btn btn-secondary btn-sm" (click)="openStructure()"><nk-icon name="school" [size]="14" /> Nouvelle structure</button>
    <button class="btn btn-primary btn-sm" (click)="openAccount()"><nk-icon name="plus" [size]="14" /> Nouveau compte professionnel</button>
  </nk-page-header>
  <div class="alert alert-info"><nk-icon name="lock" [size]="18" />
    <span>Les professionnels ne peuvent pas s'inscrire eux-mêmes : leur compte est créé ici et rattaché à leur structure.
      Les parents créent leur propre compte depuis l'écran de connexion.</span></div>
  <nk-admin-stats />
  <div class="card">
    <div class="card-header"><span class="card-title">Utilisateurs</span>
      <div class="filters">@for (r of roles; track r.v) { <button class="chip" [class.sel]="role() === r.v" (click)="role.set(r.v)">{{ r.l }}</button> }</div></div>
    <div class="card-body"><table>
      <thead><tr><th>Nom</th><th>Identifiant</th><th>Rôle</th><th class="hide-sm">Structure</th><th>Dernier accès</th><th>Statut</th><th></th></tr></thead>
      <tbody>@for (u of visible(); track u.id) {
        <tr><td>{{ u.display_name }}</td><td class="mono">{{ u.username }}</td><td>{{ u.role_label }}</td>
          <td class="hide-sm">{{ u.structure?.name ?? '—' }}</td>
          <td>{{ u.last_login ? (u.last_login | date: 'd MMM, HH:mm') : 'Jamais' }}</td>
          <td><nk-status [status]="u.is_active ? 'ACTIVE' : 'INACTIVE'" /></td>
          <td>@if (u.role !== 'ADMIN' && !demo) { <button class="btn btn-ghost btn-sm" (click)="resetPassword(u)">Nouveau mot de passe</button> }
            @if (u.role !== 'ADMIN') { <button class="btn btn-ghost btn-sm" (click)="toggle(u)">{{ u.is_active ? 'Désactiver' : 'Réactiver' }}</button> }</td></tr>
      }</tbody></table></div>
  </div>

  @if (accountOpen()) {
    <nk-modal [title]="created() ? (renewed() ? 'Nouveau mot de passe' : 'Compte créé') : 'Nouveau compte professionnel'" (closed)="closeAccount()">
      @if (created(); as c) {
        <div class="alert alert-success"><nk-icon name="check" [size]="16" />
          <span>Le compte <b>{{ c.username }}</b> ({{ c.role_label }}{{ c.structure ? ' · ' + c.structure.name : '' }}) est actif.</span></div>
        <div class="form-group"><label for="pw">Mot de passe provisoire</label>
          <div class="row"><input id="pw" class="mono" readonly [value]="c.temporary_password" style="flex:1">
            <button class="btn btn-secondary btn-sm" (click)="copy(c.temporary_password)">{{ copied() ? 'Copié' : 'Copier' }}</button></div></div>
        <div class="alert alert-warn"><nk-icon name="alert" [size]="16" />
          <span>Ce mot de passe ne sera plus affiché. Transmettez-le à la personne par un moyen sûr.{{ demo ? '' : ' Elle devra le changer à sa première connexion.' }}</span></div>
      } @else {
        <div class="form-group"><label for="u1">Nom affiché</label>
          <input id="u1" [(ngModel)]="acc.display_name" placeholder="Ex. : Centre de santé de Bè"></div>
        <div class="form-group"><label for="u2">Identifiant de connexion</label>
          <input id="u2" [(ngModel)]="acc.username" autocomplete="off" placeholder="Ex. : sante.be"></div>
        <div class="form-grid">
          <div class="form-group"><label for="u3">Rôle</label>
            <select id="u3" [ngModel]="acc.role" (ngModelChange)="setRole($event)">
              @for (r of roleChoices; track r.v) { <option [value]="r.v">{{ r.l }}</option> }</select></div>
          @if (acc.role !== 'ADMIN') {
            <div class="form-group"><label for="u4">Structure</label>
              <select id="u4" [ngModel]="structureId()" (ngModelChange)="structureId.set($event)">
                @if (structureId() === null) { <option [ngValue]="null" disabled>{{ structuresForRole().length ? 'Choisissez une structure' : 'Aucune structure de ce type : créez-la d’abord' }}</option> }
                @for (st of structuresForRole(); track st.id) { <option [ngValue]="st.id">{{ st.name }}</option> }
              </select></div>
          }
        </div>
        @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      }
      <div foot class="row">
        @if (created()) { <button class="btn btn-primary" (click)="closeAccount()">Terminé</button> }
        @else {
          <button class="btn btn-secondary" (click)="closeAccount()">Annuler</button>
          <button class="btn btn-primary" [disabled]="busy()" (click)="createAccount()">Créer le compte</button>
        }
      </div>
    </nk-modal>
  }

  @if (structureOpen()) {
    <nk-modal title="Nouvelle structure" (closed)="structureOpen.set(false)">
      <div class="form-group"><label for="s1">Nom</label><input id="s1" [(ngModel)]="st.name" placeholder="Ex. : Centre de santé de Bè"></div>
      <div class="form-grid">
        <div class="form-group"><label for="s2">Type</label><select id="s2" [(ngModel)]="st.kind">
          @for (k of kindChoices; track k.v) { <option [value]="k.v">{{ k.l }}</option> }</select></div>
        <div class="form-group"><label for="s3">Quartier ou localité</label><input id="s3" [(ngModel)]="st.area"></div>
      </div>
      <div class="form-group"><label for="s4">Indication pour s'y rendre (affichée aux familles orientées)</label>
        <input id="s4" [(ngModel)]="st.address_hint"></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="structureOpen.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="createStructure()">Créer la structure</button></div>
    </nk-modal>
  }`,
})
export class AdminUsersPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly users = signal<User[]>([]);
  protected readonly role = signal('');
  protected readonly roles = [{ v: '', l: 'Tous' }, { v: 'PARENT', l: 'Parents' }, { v: 'SANTE', l: 'Santé' }, { v: 'AGENT', l: 'Agents' },
    { v: 'PRESCOLAIRE', l: 'Préscolaire' }, { v: 'SOCIAL', l: 'Social' }, { v: 'SAGE_FEMME', l: 'Sages-femmes' }, { v: 'MAIRIE', l: 'Mairies' }, { v: 'ADMIN', l: 'Admin' }];
  protected readonly visible = computed(() => this.users().filter((u) => !this.role() || u.role === this.role()));
  protected readonly roleChoices = ROLE_CHOICES;
  protected readonly kindChoices = KIND_CHOICES;
  protected readonly structures = signal<Structure[]>([]);
  protected readonly accountOpen = signal(false);
  protected readonly structureOpen = signal(false);
  protected readonly created = signal<(User & { temporary_password: string }) | null>(null);
  protected readonly renewed = signal(false);
  protected readonly copied = signal(false);
  protected readonly demo = environment.demo;
  private readonly confirm = inject(ConfirmService);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly roleSig = signal('SANTE');
  protected readonly structuresForRole = computed(() => {
    const kinds = ROLE_CHOICES.find((r) => r.v === this.roleSig())?.kinds ?? [];
    return this.structures().filter((s) => kinds.includes(s.kind));
  });
  protected acc: { display_name: string; username: string; role: string } = { display_name: '', username: '', role: 'SANTE' };
  protected readonly structureId = signal<number | null>(null);
  protected st = { name: '', kind: 'SANTE', area: '', address_hint: '' };

  constructor() {
    this.reload();
    this.api.structures().subscribe((s) => this.structures.set(s));
    // Sélectionne automatiquement la première structure compatible (y compris si la liste arrive après l'ouverture).
    effect(() => {
      const list = this.structuresForRole();
      const cur = this.structureId();
      if (!list.some((s) => s.id === cur)) this.structureId.set(list[0]?.id ?? null);
    });
  }
  private reload() { this.api.users().subscribe((u) => this.users.set(u)); }

  protected openAccount() {
    this.error.set('');
    this.created.set(null);
    this.renewed.set(false);
    this.copied.set(false);
    this.acc = { display_name: '', username: '', role: 'SANTE' };
    this.setRole('SANTE');
    this.accountOpen.set(true);
  }
  protected closeAccount() { this.accountOpen.set(false); this.created.set(null); }
  protected setRole(role: string) {
    this.acc.role = role;
    this.roleSig.set(role);
    this.structureId.set(this.structuresForRole()[0]?.id ?? null);
  }
  protected createAccount() {
    this.error.set('');
    this.busy.set(true);
    const body = { ...this.acc, display_name: this.acc.display_name.trim(), username: this.acc.username.trim(),
      structure_id: this.acc.role === 'ADMIN' ? null : this.structureId() };
    this.api.createProAccount(body).subscribe({
      next: (u) => { this.busy.set(false); this.created.set(u); this.toast.ok(`Compte ${u.username} créé.`); this.reload(); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
  protected async resetPassword(u: User) {
    if (!(await this.confirm.ask(`${u.display_name} : tous les appareils de ce compte seront déconnectés et un mot de passe provisoire remplacera l'actuel.`, 'Continuer'))) return;
    this.api.resetUserPassword(u.id).subscribe({
      next: (x) => { this.renewed.set(true); this.copied.set(false); this.created.set(x); this.accountOpen.set(true); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected async copy(text: string) {
    try { await navigator.clipboard.writeText(text); this.copied.set(true); }
    catch { this.toast.error('Copie impossible : sélectionnez le mot de passe et copiez-le manuellement.'); }
  }
  protected openStructure() {
    this.error.set('');
    this.st = { name: '', kind: 'SANTE', area: '', address_hint: '' };
    this.structureOpen.set(true);
  }
  protected createStructure() {
    this.error.set('');
    this.busy.set(true);
    this.api.createStructure(this.st).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.structureOpen.set(false);
        this.structures.update((l) => [...l, s]);
        this.toast.ok(`Structure « ${s.name} » créée.`);
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }

  protected toggle(u: User) {
    this.api.toggleUser(u.id).subscribe({
      next: (x) => { this.toast.ok(`${x.display_name} : compte ${x.is_active ? 'réactivé' : 'désactivé'}.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}

// =========================================================================== rôles
@Component({
  selector: 'nk-admin-roles',
  imports: [Icon, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Rôles et permissions" subtitle="Accès appliqués par l'API : chaque rôle ne voit que ce dont il a besoin" />
  <div class="card"><div class="card-body"><table class="matrix">
    <thead><tr><th>Rôle</th><th>Profil enfant</th><th>Parcours</th><th>Orientations</th><th>Naissances</th><th>Demandes · messages</th><th>Contenus</th><th>Journal</th></tr></thead>
    <tbody>
      @for (r of matrix; track r.role) {
        <tr><td><b>{{ r.role }}</b></td>
          @for (c of r.cells; track $index) {
            <td>@if (c === true) { <span class="chk ok" style="margin:auto"><nk-icon name="check" [size]="13" /></span> } @else if (c === false) { – } @else { <span class="small">{{ c }}</span> }</td>
          }</tr>
      }
    </tbody></table></div></div>
  <div class="alert alert-info"><nk-icon name="shield" [size]="18" />
    <span>Ces règles sont vérifiées côté serveur (Django REST Framework) et couvertes par des tests automatisés.</span></div>`,
})
export class AdminRolesPage {
  protected readonly matrix: { role: string; cells: (boolean | string)[] }[] = [
    { role: 'Parent', cells: ['Ses profils (grossesse, enfants)', true, 'Les siennes', 'Suivre', 'Envoyer · écrire', 'Validés', false] },
    { role: 'Sage-femme', cells: ['N° + mois de grossesse', 'RDV prénatals qu’elle fixe', false, false, 'Sa structure', 'Validés', false] },
    { role: 'Centre de santé', cells: ['N° + âge', 'RDV qu’il fixe', 'Créer · suivre', 'Déclarer · transmettre', 'Sa structure', 'Validés', false] },
    { role: 'Mairie', cells: ['N° + fiche de naissance', false, false, 'Traiter les dossiers reçus', 'Sa structure', false, false] },
    { role: 'Agent communautaire', cells: [false, false, false, false, false, 'Validés + audio', false] },
    { role: 'Préscolaire / crèche', cells: ['N° + âge (prénom si inscription)', false, 'Reçues', false, 'Sa structure', 'Validés', false] },
    { role: 'Service social', cells: ['N° + âge', false, 'Créer · reçues', false, 'Sa structure', 'Validés', false] },
    { role: 'Administration', cells: [false, false, 'Métadonnées', 'Métadonnées', 'Métadonnées', 'Créer · valider', true] },
  ];
}

// =========================================================================== journal
@Component({
  selector: 'nk-admin-logs',
  imports: [DatePipe, PageHeader, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Journal d'accès" subtitle="Toute consultation ou action d'un professionnel est tracée" />
  <div class="card"><div class="card-body"><table>
    <thead><tr><th>Date</th><th>Utilisateur</th><th class="hide-sm">Rôle</th><th>Action</th><th>Objet</th></tr></thead>
    <tbody>@for (l of logs(); track l.id) {
      <tr><td class="mono">{{ l.created_at | date: 'd MMM HH:mm:ss' }}</td><td>{{ l.user_name }}</td><td class="hide-sm">{{ l.user_role }}</td>
        <td>{{ l.action_label ?? label(l.action) }}</td><td>{{ l.resource_label ?? l.resource }} {{ l.object_ref }}</td></tr>
    } @empty { <tr><td colspan="5"><nk-empty text="Aucun accès enregistré." /></td></tr> }</tbody></table></div></div>`,
})
export class AdminLogsPage {
  private readonly api = inject(ApiService);
  protected readonly logs = signal<AccessLog[]>([]);
  constructor() { this.api.accessLogs().subscribe((l) => this.logs.set(l)); }
  protected label(a: string) {
    return ({ list: 'Consultation de liste', view: 'Consultation', create: 'Création', receive: 'Accusé de réception', confirm: 'Confirmation',
      close: 'Clôture', login: 'Connexion', register: 'Inscription', delete: 'Suppression', validate: 'Validation', update: 'Mise à jour',
      toggle_active: 'Activation / désactivation',
      ai_on: 'Accord pour l’assistant intelligent', ai_off: 'Retrait de l’accord pour l’assistant intelligent' } as Record<string, string>)[a] ?? a;
  }
}

// =========================================================================== contenus
@Component({
  selector: 'nk-admin-contents',
  imports: [DatePipe, FormsModule, Icon, PageHeader, StatusBadge, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Contenus" subtitle="Seuls les contenus validés par un professionnel sont visibles des familles">
    <button class="btn btn-primary btn-sm" (click)="creating.set(true)"><nk-icon name="plus" [size]="14" /> Nouveau contenu</button>
  </nk-page-header>
  <div class="filters">@for (f of filters; track f.v) { <button class="chip" [class.sel]="filter() === f.v" (click)="filter.set(f.v)">{{ f.l }}</button> }</div>
  <div class="card"><div class="card-body"><table>
    <thead><tr><th>Contenu</th><th>Catégorie</th><th>Langue</th><th class="hide-sm">Validé par</th><th>Statut</th><th></th></tr></thead>
    <tbody>@for (c of visible(); track c.id) {
      <tr><td><b>{{ c.title }}</b><div class="small muted">{{ c.summary }}</div></td><td>{{ c.category_label }}</td>
        <td>{{ langLabel[c.language] }}</td>
        <td class="hide-sm">{{ c.validated_by_name ? c.validated_by_name + ' · ' + (c.validated_at | date: 'd MMM') : '—' }}</td>
        <td><nk-status [status]="c.status" /></td>
        <td>@if (c.status === 'DRAFT') { <button class="btn btn-primary btn-sm" (click)="validate(c)"><nk-icon name="check" [size]="13" /> Valider</button> }</td></tr>
    }</tbody></table></div></div>
  <div class="alert alert-warn"><nk-icon name="info" [size]="18" />
    <span>La validation doit être faite par des professionnels de santé désignés, avec date de validation et
      révision périodique. Les traductions en éwé et en kabyè sont relues par des locuteurs natifs.</span></div>
  @if (creating()) {
    <nk-modal title="Nouveau contenu" (closed)="creating.set(false)">
      <div class="form-group"><label for="n1">Titre</label><input id="n1" [(ngModel)]="form.title"></div>
      <div class="form-group"><label for="n2">Résumé</label><input id="n2" [(ngModel)]="form.summary" maxlength="200"></div>
      <div class="form-group"><label for="n3">Texte</label><textarea id="n3" rows="5" [(ngModel)]="form.body"></textarea></div>
      <div class="form-grid">
        <div class="form-group"><label for="n4">Catégorie</label><select id="n4" [(ngModel)]="form.category">
          <option value="NUTRITION">Nutrition</option><option value="EVEIL">Éveil</option><option value="HYGIENE">Hygiène</option>
          <option value="PROTECTION">Protection</option><option value="SERVICES">Services</option></select></div>
        <div class="form-group"><label for="n5">Langue</label><select id="n5" [(ngModel)]="form.language">
          <option value="FR">Français</option><option value="EWE">Éwé</option><option value="KBP">Kabyè</option></select></div>
      </div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="creating.set(false)">Annuler</button>
        <button class="btn btn-primary" (click)="create()">Enregistrer (à valider)</button></div>
    </nk-modal>
  }`,
})
export class AdminContentsPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly items = signal<Content[]>([]);
  protected readonly filter = signal('DRAFT');
  protected readonly filters = [{ v: 'DRAFT', l: 'À valider' }, { v: 'VALIDATED', l: 'Validés' }, { v: '', l: 'Tous' }];
  protected readonly visible = computed(() => this.items().filter((c) => !this.filter() || c.status === this.filter()));
  protected readonly creating = signal(false);
  protected readonly error = signal('');
  protected readonly langLabel = LANG_LABEL;
  protected form = { title: '', summary: '', body: '', category: 'EVEIL', language: 'FR' as Lang };
  constructor() { this.reload(); }
  private reload() { this.api.contents().subscribe((c) => this.items.set(c)); }
  protected validate(c: Content) {
    this.api.validateContent(c.id).subscribe({
      next: () => { this.toast.ok(`« ${c.title} » validé : visible par les familles.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected create() {
    this.error.set('');
    this.api.createContent(this.form).subscribe({
      next: () => {
        this.creating.set(false);
        this.form = { title: '', summary: '', body: '', category: 'EVEIL', language: 'FR' };
        this.filter.set('DRAFT');
        this.toast.ok('Contenu enregistré, en attente de validation.');
        this.reload();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
