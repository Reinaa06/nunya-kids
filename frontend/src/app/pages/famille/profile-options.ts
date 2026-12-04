import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { Child } from '../../core/models';
import { Icon } from '../../shared/icon';
import { ConfirmService, Modal, ToastService } from '../../shared/ui';

/** Réglages d'un profil : deuxième parent et arrêt du suivi. */
@Component({
  selector: 'nk-profile-options',
  imports: [DatePipe, FormsModule, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
  @if (child().deletion_on; as day) {
    <div class="setting"><div class="alert alert-warn">Le parcours est terminé : ce profil sera effacé le {{ day | date: 'd MMMM y' }}. Téléchargez vos données si vous souhaitez les garder.</div></div>
  }
  @if (child().is_owner !== false) {
    <div class="setting"><div class="grow"><div class="list-title">Corriger les informations</div>
      <div class="list-sub">Prénom et {{ child().stage === 'GROSSESSE' ? 'date prévue' : 'date de naissance' }}.</div></div>
      <button class="btn btn-secondary btn-sm" (click)="edit()">Corriger</button></div>
  }
  @if (!demo) {
    <div class="setting"><div class="grow"><div class="list-title">Deuxième parent</div>
      @if (child().is_owner === false) {
        <div class="list-sub">Ce profil est géré par {{ child().owner_name }}. Vous suivez le parcours et les rendez-vous.</div>
      } @else if (child().second_parent_name; as name) {
        <div class="list-sub">{{ name }} suit aussi ce profil : parcours, rendez-vous et dossier de naissance.</div>
      } @else {
        <div class="list-sub">Cette personne verra le parcours, les rendez-vous et le dossier de naissance. Vos messages, vos demandes
          et tout ce qui concerne les services sociaux ou la protection restent visibles de vous seule ou seul.</div>
      }
      @if (invite(); as i) {
        <div class="alert alert-info" style="margin-top:10px"><nk-icon name="key" [size]="16" />
          <span>Code à donner à l'autre parent : <b class="mono">{{ i.code }}</b><br>Valable jusqu'au {{ i.expires_at | date: 'd MMMM' }}, une seule fois.
            Il se saisit dans « Confidentialité et langue », « Rejoindre un profil ».</span></div>
      }</div>
      @if (child().is_owner === false) { <button class="btn btn-secondary btn-sm" (click)="unshare('Vous ne verrez plus ce profil.', 'Quitter')">Quitter ce suivi</button> }
      @else if (child().second_parent_name) { <button class="btn btn-secondary btn-sm" (click)="unshare(child().second_parent_name + ' ne verra plus ce profil.', 'Retirer')">Retirer</button> }
      @else { <button class="btn btn-secondary btn-sm" (click)="createInvite()">Inviter</button> }</div>
  }
  @if (child().is_owner !== false) {
    <div class="setting"><div class="grow"><div class="list-title">Arrêter ce suivi</div>
      <div class="list-sub">Plus aucun rappel ni rendez-vous pour ce profil. Vous n'avez pas à donner de raison.</div></div>
      <button class="btn btn-secondary btn-sm" (click)="stopping.set(true)">Arrêter</button></div>
  }
  @if (editing(); as f) {
    <nk-modal title="Corriger les informations" (closed)="editing.set(null)">
      <div class="form-group"><label for="ed1">Prénom</label><input id="ed1" maxlength="40" [(ngModel)]="f.first_name"></div>
      <div class="form-group"><label for="ed2">{{ child().stage === 'GROSSESSE' ? "Date prévue d'accouchement" : 'Date de naissance' }}</label>
        <input id="ed2" type="date" [(ngModel)]="f.day"></div>
      <div foot class="row"><button class="btn btn-secondary" (click)="editing.set(null)">Annuler</button>
        <button class="btn btn-primary" (click)="saveEdit(f)">Enregistrer</button></div>
    </nk-modal>
  }
  @if (stopping()) {
    <nk-modal title="Arrêter ce suivi" (closed)="stopping.set(false)">
      <p style="font-size:13.5px;line-height:1.6">Les rappels et les rendez-vous de ce profil s'arrêtent tout de suite.
        Vous pourrez reprendre ce suivi pendant un an. Il sera ensuite effacé, sans message. Vous pouvez aussi le supprimer avant.</p>
      <p style="font-size:13.5px;line-height:1.6">Si vous avez besoin de parler à quelqu'un, la sage-femme et le centre de santé
        restent joignables dans « Messages ».</p>
      <div foot class="row"><button class="btn btn-secondary" (click)="stopping.set(false)">Annuler</button>
        <button class="btn btn-primary" (click)="stop()">Arrêter le suivi</button></div>
    </nk-modal>
  }`,
})
export class ProfileOptions {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  readonly child = input.required<Child>();
  readonly changed = output<void>();
  protected readonly demo = environment.demo;
  protected readonly stopping = signal(false);
  protected readonly editing = signal<{ first_name: string; day: string } | null>(null);
  protected readonly invite = signal<{ code: string; expires_at: string } | null>(null);

  private done(text: string) { this.invite.set(null); this.toast.show(text, 'info'); this.changed.emit(); }

  protected createInvite() {
    this.api.inviteParent(this.child().id).subscribe({ next: (i) => this.invite.set(i), error: (e) => this.toast.error(errorMessage(e)) });
  }
  protected async unshare(text: string, label: string) {
    if (!(await this.confirm.ask(text, label))) return;
    this.api.unshareChild(this.child().id).subscribe({ next: () => this.done('Partage terminé.'), error: (e) => this.toast.error(errorMessage(e)) });
  }
  protected edit() {
    const c = this.child();
    this.editing.set({ first_name: c.first_name, day: (c.stage === 'GROSSESSE' ? c.expected_date : c.birth_date) ?? '' });
  }
  protected saveEdit(f: { first_name: string; day: string }) {
    const c = this.child();
    const day = !f.day ? {} : c.stage === 'GROSSESSE' ? { expected_date: f.day } : { birth_date: f.day };
    this.api.updateChild(c.id, { first_name: f.first_name.trim(), ...day }).subscribe({
      next: () => { this.editing.set(null); this.done('Informations corrigées.'); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected stop() {
    this.api.stopChild(this.child().id).subscribe({
      next: () => { this.stopping.set(false); this.done('Le suivi est arrêté.'); },
      error: (e) => { this.stopping.set(false); this.toast.error(errorMessage(e)); },
    });
  }
}

/** Rejoindre le profil créé par l'autre parent, et retrouver les suivis arrêtés. */
@Component({
  selector: 'nk-other-profiles',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:contents' },
  template: `
  @if (!demo) {
    <div class="card"><div class="card-header"><span class="card-title">Rejoindre un profil</span></div>
      <form class="card-pad stack" (ngSubmit)="join()">
        <div class="form-group"><label for="join">Code donné par l'autre parent</label>
          <input id="join" name="join" class="mono" autocomplete="off" maxlength="12" placeholder="ABCD-2345" [(ngModel)]="code"></div>
        <div><button class="btn btn-secondary btn-sm" type="submit" [disabled]="!code.trim()">Rejoindre</button></div>
      </form></div>
  }
  @if (closed().length) {
    <div class="card"><div class="card-header"><span class="card-title">Suivis arrêtés</span></div>
      @for (c of closed(); track c.id) {
        <div class="setting"><div class="grow"><div class="list-title">Profil n° {{ c.code }}</div></div>
          @if (c.is_owner !== false) {
            <button class="btn btn-secondary btn-sm" (click)="resume(c)">Reprendre</button>
            <button class="btn btn-ghost btn-sm" (click)="remove(c)">Supprimer</button>
          }</div>
      }</div>
  }`,
})
export class OtherProfiles {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  readonly changed = output<void>();
  protected readonly demo = environment.demo;
  protected readonly closed = signal<Child[]>([]);
  protected code = '';

  constructor() { this.reload(); }
  reload() { this.api.closedChildren().subscribe({ next: (l) => this.closed.set(l), error: () => {} }); }
  private done(text: string) { this.toast.show(text, 'info'); this.reload(); this.changed.emit(); }

  protected join() {
    this.api.joinChild(this.code).subscribe({
      next: () => { this.code = ''; this.done('Vous suivez maintenant ce profil.'); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected resume(c: Child) {
    this.api.resumeChild(c.id).subscribe({ next: () => this.done('Le suivi a repris.'), error: (e) => this.toast.error(errorMessage(e)) });
  }
  protected async remove(c: Child) {
    if (!(await this.confirm.ask('Toutes les informations de ce profil seront définitivement supprimées.', 'Supprimer'))) return;
    this.api.deleteChild(c.id).subscribe({ next: () => this.done('Profil supprimé.'), error: (e) => this.toast.error(errorMessage(e)) });
  }
}
