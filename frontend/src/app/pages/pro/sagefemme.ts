import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Conversation, ProDashboard, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, PageHeader, Stat, StatusBadge, todayIso } from '../../shared/ui';

/** Accueil de la sage-femme : messages des mamans, consultations prénatales, demandes. */
@Component({
  selector: 'nk-sagefemme-home',
  imports: [DatePipe, RouterLink, Icon, PageHeader, Stat, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Suivi des grossesses" [subtitle]="(auth.user()?.structure?.name ?? '') + ' · vous voyez un numéro de suivi, jamais de dossier médical'" />
  <div class="stats-grid">
    <nk-stat label="Messages non lus" color="blue" [value]="s()['unread_messages']" [sub]="(s()['conversations'] ?? 0) + ((s()['conversations'] ?? 0) > 1 ? ' conversations' : ' conversation')" />
    <nk-stat label="Consultations à venir" color="teal" [value]="s()['prenatal_upcoming']" sub="fixées par la maternité" />
    <nk-stat label="À régulariser" color="ind" [value]="s()['prenatal_to_regularize']" sub="date passée, non confirmée" />
    <nk-stat label="Demandes ouvertes" color="green" [value]="s()['open_requests']" sub="nouveaux rendez-vous demandés" />
  </div>
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">Messages récents</span><a class="link small" routerLink="/sagefemme/messages">Messagerie →</a></div>
      @for (c of convs(); track c.id) {
        <a class="list-row" routerLink="/sagefemme/messages" style="text-decoration:none;color:inherit">
          <span class="tile" style="width:36px;height:36px;margin:0;border-radius:10px"><nk-icon name="chat" [size]="17" /></span>
          <div class="grow"><div class="list-title">{{ c.family_name }} · {{ c.subject }}</div>
            <div class="list-sub">{{ c.child?.label }} · {{ c.child?.age_label }}</div>
            <div class="list-sub ellipsis">{{ c.last_message?.body }}</div></div>
          @if (c.unread) { <span class="badge badge-warn">{{ c.unread }} non lu{{ c.unread > 1 ? 's' : '' }}</span> }
        </a>
      } @empty { <nk-empty text="Aucun message." icon="chat" /> }
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Consultations prénatales</span><a class="link small" routerLink="/sagefemme/rendez-vous">Fixer un rendez-vous →</a></div>
      @for (a of appts(); track a.id) {
        <div class="list-row"><span class="date-pill">{{ a.date | date: 'd MMM' }}@if (a.time) {<br>{{ a.time.slice(0, 5) }}}</span>
          <div class="grow"><div class="list-title">{{ a.child_info?.label }} · {{ a.child_info?.age_label }}</div><div class="list-sub">{{ a.title }}</div></div>
          @if (a.needs_regularization) { <nk-status status="TO_CONFIRM" /> } @else { <nk-status [status]="a.status" [label]="a.status_label" /> }</div>
      } @empty { <nk-empty text="Aucune consultation enregistrée." icon="calendar" /> }
    </div>
  </div>
  <div class="alert alert-info"><nk-icon name="shield" [size]="18" />
    <span>Les échanges restent généraux et organisationnels : pas de diagnostic ni de prescription dans l'application.
      L'assistant NUNYA ne répond jamais à votre place.</span></div>`,
})
export class SageFemmeHome {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly s = computed(() => this.dash()?.stats ?? {});
  protected readonly convs = signal<Conversation[]>([]);
  private readonly all = signal<Step[]>([]);
  private readonly today = todayIso();
  protected readonly appts = computed(() => this.all()
    .filter((a) => a.category === 'PRENATAL' && ((a.date && a.date >= this.today) || a.needs_regularization)).slice(0, 6));

  constructor() {
    this.api.proDashboard().subscribe((d) => this.dash.set(d));
    this.api.conversations().subscribe((c) => this.convs.set(c.slice(0, 5)));
    this.api.appointments().subscribe((a) => this.all.set(a));
  }
}
