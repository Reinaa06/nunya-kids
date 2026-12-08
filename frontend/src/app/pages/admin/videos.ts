import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/api.service';
import { Video } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Modal, PageHeader, ToastService } from '../../shared/ui';
import { VIDEO_CATEGORIES, VIDEO_LANGUAGES, Videos } from '../../shared/videos';

const EMPTY = { title: '', youtube_id: '', category: 'CHANSON', language: 'FR', audience: 'ENFANT' as 'ENFANT' | 'GROSSESSE', speaker: '', source: '', theme: '' };

/** Vidéos pour les enfants et conseils pour les femmes enceintes : l'administration ajoute ou retire. */
@Component({
  selector: 'nk-admin-videos',
  imports: [FormsModule, Icon, Modal, PageHeader, Videos],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Vidéos" subtitle="Pour les enfants, et conseils de sages-femmes ou médecins pour les femmes enceintes : regardez chaque vidéo en entier avant de l'ajouter">
    <button class="btn btn-primary btn-sm" (click)="open()"><nk-icon name="plus" [size]="14" /> Ajouter une vidéo</button>
  </nk-page-header>
  <nk-videos [editable]="true" (removed)="removing.set($event)" />
  @if (creating()) {
    <nk-modal title="Ajouter une vidéo" (closed)="creating.set(false)">
      <div class="form-group"><label for="v1">Lien YouTube ou fichier vidéo</label><input id="v1" type="url" [(ngModel)]="form.youtube_id" placeholder="https://www.youtube.com/watch?v=… ou https://…/video.mp4">
        <small class="muted">Un fichier .mp4 ou .webm (adresse en https) peut être gardé par les familles pour être regardé sans internet ; une vidéo YouTube, non.</small></div>
      <div class="form-group"><label for="v2">Titre</label><input id="v2" [(ngModel)]="form.title" maxlength="80"></div>
      <div class="form-group"><label for="v0">Pour qui ?</label><select id="v0" [(ngModel)]="form.audience">
        <option value="ENFANT">Enfants</option><option value="GROSSESSE">Femmes enceintes (conseils d'une sage-femme ou d'un médecin)</option></select></div>
      @if (form.audience === 'GROSSESSE') {
        <div class="form-grid">
          <div class="form-group"><label for="v5">Intervenant (nom, sage-femme ou médecin)</label><input id="v5" [(ngModel)]="form.speaker" maxlength="120"></div>
          <div class="form-group"><label for="v6">Source (chaîne, hôpital, institution)</label><input id="v6" [(ngModel)]="form.source" maxlength="120"></div>
          <div class="form-group"><label for="v7">Thème</label><input id="v7" [(ngModel)]="form.theme" maxlength="80" placeholder="Ex. : alimentation pendant la grossesse"></div>
        </div>
        <small class="muted">Vérifiez qui parle : seule une sage-femme ou un médecin. Information générale, jamais un avis personnalisé.</small>
      }
      <div class="form-grid">
        @if (form.audience === 'ENFANT') {
          <div class="form-group"><label for="v3">Catégorie</label><select id="v3" [(ngModel)]="form.category">
            @for (c of categories; track c.v) { <option [value]="c.v">{{ c.l }}</option> }</select></div>
        }
        <div class="form-group"><label for="v4">Langue</label><select id="v4" [(ngModel)]="form.language">
          @for (l of languages; track l.v) { <option [value]="l.v">{{ l.l }}</option> }</select></div>
      </div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="creating.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="!form.title.trim() || !form.youtube_id.trim()" (click)="create()">Ajouter</button></div>
    </nk-modal>
  }
  @if (removing(); as v) {
    <nk-modal title="Retirer cette vidéo ?" (closed)="removing.set(null)">
      <p>« {{ v.title }} » ne sera plus visible par les familles.</p>
      <div foot class="row"><button class="btn btn-secondary" (click)="removing.set(null)">Annuler</button>
        <button class="btn btn-danger" (click)="remove(v)">Retirer</button></div>
    </nk-modal>
  }`,
})
export class AdminVideosPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly list = viewChild.required(Videos);
  protected readonly categories = VIDEO_CATEGORIES;
  protected readonly languages = VIDEO_LANGUAGES;
  protected readonly creating = signal(false);
  protected readonly removing = signal<Video | null>(null);
  protected readonly error = signal('');
  protected form = { ...EMPTY };

  protected open() { this.form = { ...EMPTY }; this.error.set(''); this.creating.set(true); }
  protected create() {
    this.api.addVideo(this.form).subscribe({
      next: () => { this.creating.set(false); this.toast.ok('Vidéo ajoutée.'); this.list().reload(); },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
  protected remove(v: Video) {
    this.removing.set(null);
    this.api.deleteVideo(v.id).subscribe({
      next: () => { this.toast.ok('Vidéo retirée.'); this.list().reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
