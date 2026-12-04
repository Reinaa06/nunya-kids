import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { OfflineService } from '../core/offline/offline.service';
import { Icon } from './icon';
import { PageHeader } from './ui';

/** « À synchroniser » : actions faites hors connexion, en attente d'envoi ou refusées par le serveur. */
@Component({
  selector: 'nk-sync-page',
  imports: [PageHeader, Icon, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="À synchroniser" subtitle="Actions faites sans internet, envoyées automatiquement au retour du réseau" />

  <div class="alert" [class.alert-warn]="off.offline()" [class.alert-info]="!off.offline()" role="status">
    <nk-icon [name]="off.offline() ? 'offline' : 'sync'" [size]="18" />
    <span>
      @if (off.offline()) {
        Vous êtes hors connexion{{ off.simulated() ? ' (simulation pour la démonstration)' : '' }}.
        Vos actions sont gardées sur ce téléphone et partiront d'elles-mêmes au retour du réseau.
      } @else if (off.syncing()) {
        Envoi en cours…
      } @else {
        Connexion disponible.
        @if (off.lastSync(); as t) { Dernière synchronisation : {{ t | date: 'd MMM à HH:mm' }}. }
      }
    </span>
  </div>
  @if (off.lastReport(); as r) { <p class="small muted" aria-live="polite">{{ r }}</p> }

  <div class="card">
    <div class="card-header"><span class="card-title">En attente d'envoi ({{ off.pending().length }})</span>
      @if (!off.offline() && off.pending().length) {
        <button class="btn btn-primary btn-sm" [disabled]="off.syncing()" (click)="off.flush()"><nk-icon name="sync" [size]="13" /> Envoyer maintenant</button>
      }
    </div>
    @if (off.pending().length) {
      <ul class="sync-list">
        @for (a of off.pending(); track a.client_id) {
          <li><span class="badge badge-warn">En attente d'envoi</span>
            <div><strong>{{ a.label }}</strong><div class="small muted">Faite le {{ a.created_at | date: 'd MMM à HH:mm' }}</div></div></li>
        }
      </ul>
    } @else {
      <div class="card-pad muted">Aucune action en attente : tout est à jour.</div>
    }
  </div>

  @if (off.rejected().length) {
    <div class="card">
      <div class="card-header"><span class="card-title">Refusées par le serveur ({{ off.rejected().length }})</span></div>
      <p class="card-pad small muted" style="padding-bottom:0">La situation a changé pendant que vous étiez hors connexion (par exemple, un rendez-vous déplacé par le professionnel). Sa décision l'emporte : vérifiez les informations à jour.</p>
      <ul class="sync-list">
        @for (a of off.rejected(); track a.client_id) {
          <li><span class="badge badge-danger">Refusée</span>
            <div><strong>{{ a.label }}</strong><div class="small">{{ a.message }}</div></div>
            <button class="btn btn-ghost btn-sm" (click)="off.remove(a.client_id)" [attr.aria-label]="'Retirer : ' + a.label"><nk-icon name="x" [size]="13" /> Retirer</button></li>
        }
      </ul>
    </div>
  }

  @if (off.demo) {
    <div class="card card-pad">
      <div class="card-title" style="margin-bottom:6px">Pour la démonstration</div>
      <p class="small muted" style="margin:0 0 10px">Simulez une coupure de réseau sans passer en mode avion : les actions sont alors mises en file d'attente, puis envoyées quand vous rétablissez la connexion.</p>
      <button class="btn btn-sm" [class.btn-primary]="!off.simulated()" (click)="off.setSimulated(!off.simulated())">
        <nk-icon [name]="off.simulated() ? 'sync' : 'offline'" [size]="13" /> {{ off.simulated() ? 'Rétablir la connexion' : 'Simuler hors connexion' }}</button>
    </div>
  }

  <p class="small muted">@if (off.demo) { Données fictives. } La file d'attente ne contient aucune donnée médicale et elle est effacée à la déconnexion. Une action renvoyée deux fois n'est appliquée qu'une seule fois par le serveur.</p>
  `,
})
export class SyncPage {
  protected readonly off = inject(OfflineService);
}
