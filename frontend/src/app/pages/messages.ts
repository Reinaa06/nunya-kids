import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Conversation, Message, Structure } from '../core/models';
import { Icon } from '../shared/icon';
import { Empty, Modal, PageHeader, ToastService, todayIso } from '../shared/ui';
import { FamilyStore } from './famille/family.store';

/**
 * « Mon espace d'accompagnement » : échanges privés entre une famille et une structure
 * (sage-femme, centre de santé, mairie, service social, préscolaire…).
 * Les professionnels répondent eux-mêmes : l'assistant NUNYA ne répond jamais à leur place.
 */
@Component({
  selector: 'nk-messages',
  imports: [DatePipe, FormsModule, RouterLink, Icon, Modal, PageHeader, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="family ? 'Mon espace d’accompagnement' : 'Messages des familles'"
    [subtitle]="family ? 'Échangez avec les structures qui vous accompagnent' : 'Échanges privés avec les familles · journalisés'">
    @if (family) { <button class="btn btn-primary btn-sm" (click)="openNew()"><nk-icon name="plus" [size]="14" /> Nouveau message</button> }
  </nk-page-header>

  <div class="msg-layout" [class.has-sel]="!!current()">
    <div class="card msg-list">
      @for (c of convs(); track c.id) {
        <button class="msg-item" [class.sel]="c.id === current()?.id" (click)="select(c)">
          <span class="tile tile-sm"><nk-icon [name]="family ? kindIcon(c.structure.kind) : 'family'" [size]="18" /></span>
          <span class="grow">
            <span class="list-title">{{ family ? c.structure.name : c.family_name }}</span>
            <span class="list-sub">{{ c.subject }}{{ !family && c.child ? ' · ' + c.child.label + ' · ' + c.child.age_label : '' }}</span>
            <span class="list-sub ellipsis">{{ c.last_message?.body }}</span>
          </span>
          <span class="msg-meta"><small>{{ c.updated_at | date: 'd MMM' }}</small>
            @if (c.unread) { <span class="badge badge-warn">{{ c.unread }}</span> }</span>
        </button>
      } @empty { <nk-empty [text]="family ? 'Aucune conversation. Écrivez à une structure avec « Nouveau message ».' : 'Aucun message de famille.'" icon="chat" /> }
    </div>

    <div class="card msg-thread">
      @if (current(); as c) {
        <div class="card-header">
          <button class="btn btn-ghost btn-sm msg-back" (click)="current.set(null)" aria-label="Retour à la liste">←</button>
          <span class="grow"><span class="card-title">{{ c.subject }}</span>
            <span class="list-sub">{{ family ? c.structure.name : c.family_name + (c.child ? ' · ' + c.child.label : '') }}</span></span>
          @if (canPropose()) {
            <button class="btn btn-secondary btn-sm" (click)="openPropose()"><nk-icon name="calendar" [size]="13" /> Fixer un rendez-vous</button>
          }
        </div>
        <div class="msg-body" #body aria-live="polite">
          @for (m of messages(); track m.id) {
            <div class="bubble" [class.mine]="m.from_family === family" [class.appt]="m.kind === 'APPOINTMENT'">
              @if (m.kind === 'APPOINTMENT') { <b><nk-icon name="calendar" [size]="13" /> Rendez-vous ajouté à l'agenda</b> }
              <span>{{ m.body }}</span>
              @if (m.kind === 'APPOINTMENT' && family) { <a class="link small" routerLink="/famille/rendez-vous">Voir mon agenda</a> }
              <small>{{ m.sender_name }} · {{ m.created_at | date: 'd MMM, HH:mm' }}</small>
            </div>
          }
        </div>
        <form class="msg-input" (ngSubmit)="send(c)">
          <label class="sr-only" for="msgtxt">Votre message</label>
          <textarea id="msgtxt" name="txt" rows="2" [(ngModel)]="draft" placeholder="Écrire un message…" (keydown.enter)="enter($event, c)"></textarea>
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !draft.trim()">Envoyer</button>
        </form>
        <p class="small muted msg-note">{{ family
          ? 'Ce sont les professionnels qui vous répondent. Pas d’informations médicales détaillées ici : en cas d’urgence, rendez-vous au centre de santé.'
          : 'Répondez sans donnée médicale détaillée. Chaque ouverture de conversation est journalisée.' }}</p>
      } @else {
        <nk-empty text="Choisissez une conversation." icon="chat" />
      }
    </div>
  </div>

  @if (creating()) {
    <nk-modal title="Nouveau message" (closed)="creating.set(false)">
      <div class="form-group"><label for="nm1">À qui écrivez-vous ?</label>
        <select id="nm1" [(ngModel)]="n.structure_id">
          @for (s of structures(); track s.id) { <option [ngValue]="s.id">{{ s.name }} · {{ s.kind_label }}</option> }</select></div>
      @if (store.children().length) {
        <div class="form-group"><label for="nm2">Profil concerné</label>
          <select id="nm2" [(ngModel)]="n.child">
            <option [ngValue]="null">Aucun en particulier</option>
            @for (c of store.children(); track c.id) { <option [ngValue]="c.id">{{ c.display_name }} · {{ c.age_label }}</option> }</select></div>
      }
      <div class="form-group"><label for="nm3">Sujet</label><input id="nm3" [(ngModel)]="n.subject" placeholder="Ex. : prochaine consultation"></div>
      <div class="form-group"><label for="nm4">Message</label><textarea id="nm4" rows="4" [(ngModel)]="n.body"></textarea></div>
      <p class="small muted">Seule la structure choisie voit cette conversation. Elle peut vous proposer un rendez-vous qui s'ajoute à votre agenda.</p>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="creating.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="create()">Envoyer</button></div>
    </nk-modal>
  }

  @if (proposing() && current(); as c) {
    <nk-modal title="Fixer un rendez-vous" (closed)="proposing.set(false)">
      <p class="small muted">Le rendez-vous est ajouté à l'agenda de la famille ({{ c.child?.label ?? 'profil' }}) avec un rappel la veille.</p>
      <div class="form-grid">
        <div class="form-group"><label for="pp1">Type</label>
          <select id="pp1" [(ngModel)]="p.category" (ngModelChange)="p.title = titleFor($event)">
            @for (o of propCats(); track o.v) { <option [value]="o.v">{{ o.l }}</option> }</select></div>
        <div class="form-group"><label for="pp2">Intitulé</label><input id="pp2" [(ngModel)]="p.title"></div>
        <div class="form-group"><label for="pp3">Date</label><input id="pp3" type="date" [min]="today" [(ngModel)]="p.date"></div>
        <div class="form-group"><label for="pp4">Heure</label><input id="pp4" type="time" [(ngModel)]="p.time"></div>
        <div class="form-group full"><label for="pp5">Lieu</label><input id="pp5" [(ngModel)]="p.place" [placeholder]="auth.user()?.structure?.name ?? ''"></div>
      </div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="proposing.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="propose(c)">Ajouter à l'agenda de la famille</button></div>
    </nk-modal>
  }`,
})
export class MessagesPage {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(FamilyStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  protected readonly family = this.auth.user()?.role === 'PARENT';
  protected readonly today = todayIso();
  protected readonly convs = signal<Conversation[]>([]);
  protected readonly current = signal<Conversation | null>(null);
  protected readonly messages = signal<Message[]>([]);
  protected readonly structures = signal<Structure[]>([]);
  protected readonly creating = signal(false);
  protected readonly proposing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected draft = '';
  protected n = { structure_id: 0, child: null as number | null, subject: '', body: '' };
  protected p = { category: 'PRENATAL', title: 'Consultation prénatale', date: '', time: '09:00', place: '' };
  private wanted: string | null = null;

  protected readonly canPropose = computed(() => !this.family && ['SANTE', 'SAGE_FEMME'].includes(this.auth.user()?.role ?? '') && !!this.current()?.child);
  protected readonly propCats = computed(() => this.current()?.child?.stage === 'GROSSESSE'
    ? [{ v: 'PRENATAL', l: 'Suivi de grossesse' }]
    : [{ v: 'CONSULTATION', l: 'Consultation' }, { v: 'VACCINATION', l: 'Vaccination' }, { v: 'NUTRITION', l: 'Nutrition' }]);

  constructor() {
    // Lien « Messages » depuis « Mes patientes » : ouvre directement la conversation.
    if (!this.family) inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => { const id = Number(q.get('conversation')); if (id) this.reload(id); });
    if (this.family) {
      this.store.load();
      this.api.structures({ messaging: 1 }).subscribe((s) => { this.structures.set(s); this.maybeOpenWanted(); });
      inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => { this.wanted = q.get('ecrire'); this.maybeOpenWanted(); });
    }
    this.reload();
  }

  /** Lien « Écrire à la sage-femme » : ouvre la conversation existante ou un nouveau message pré-rempli. */
  private maybeOpenWanted() {
    if (!this.wanted || !this.structures().length) return;
    const kind = this.wanted;
    this.wanted = null;
    const existing = this.convs().find((c) => c.structure.kind === kind);
    if (existing) { this.select(existing); return; }
    this.openNew(this.structures().find((s) => s.kind === kind)?.id);
  }

  private reload(selectId?: number) {
    this.api.conversations().subscribe((c) => {
      this.convs.set(c);
      if (selectId) { const x = c.find((y) => y.id === selectId); if (x) this.select(x); }
      this.maybeOpenWanted();
    });
  }

  protected select(c: Conversation) {
    this.current.set(c);
    this.api.messages(c.id).subscribe((m) => {
      this.messages.set(m);
      this.convs.update((list) => list.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)));
      setTimeout(() => { const el = this.body()?.nativeElement; if (el) el.scrollTop = el.scrollHeight; });
    });
  }

  protected kindIcon(k: string) {
    return ({ MATERNITE: 'heart', SANTE: 'heart', MAIRIE: 'clipboard', SOCIAL: 'family', PRESCOLAIRE: 'school', CRECHE: 'baby', NUTRITION: 'leaf', EVEIL: 'sun' } as Record<string, string>)[k] ?? 'chat';
  }

  protected enter(ev: Event, c: Conversation) {
    const k = ev as KeyboardEvent;
    if (!k.shiftKey) { k.preventDefault(); this.send(c); }
  }

  protected send(c: Conversation) {
    const txt = this.draft.trim();
    if (!txt) return;
    this.busy.set(true);
    this.api.sendMessage(c.id, txt).subscribe({
      next: () => { this.busy.set(false); this.draft = ''; this.reload(c.id); },
      error: (e) => { this.busy.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  protected openNew(structureId?: number) {
    const sel = this.store.selected();
    this.n = { structure_id: structureId ?? this.structures()[0]?.id ?? 0, child: sel?.id ?? null, subject: '', body: '' };
    this.error.set('');
    this.creating.set(true);
  }

  protected create() {
    this.error.set('');
    this.busy.set(true);
    this.api.openConversation(this.n).subscribe({
      next: (c) => { this.busy.set(false); this.creating.set(false); this.toast.ok(`Message envoyé à ${c.structure.name}.`); this.reload(c.id); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }

  protected titleFor(c: string) {
    return ({ PRENATAL: 'Consultation prénatale', CONSULTATION: 'Consultation de suivi', VACCINATION: 'Vaccination selon le calendrier officiel', NUTRITION: 'Séance conseil nutrition' } as Record<string, string>)[c] ?? '';
  }

  protected openPropose() {
    const cat = this.propCats()[0].v;
    this.p = { category: cat, title: this.titleFor(cat), date: '', time: '09:00', place: '' };
    this.error.set('');
    this.proposing.set(true);
  }

  protected propose(c: Conversation) {
    this.error.set('');
    this.busy.set(true);
    this.api.proposeAppointment(c.id, { ...this.p, time: this.p.time || null }).subscribe({
      next: () => { this.busy.set(false); this.proposing.set(false); this.toast.ok('Rendez-vous ajouté à l’agenda de la famille. Rappel programmé la veille.'); this.reload(c.id); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
