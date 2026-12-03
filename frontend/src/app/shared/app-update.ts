import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

/** « Nouvelle version disponible » : la version gardée hors connexion est remplacée quand l'utilisateur le décide. */
@Component({
  selector: 'nk-app-update',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (ready()) {
    <div class="update-bar" role="status">Nouvelle version disponible
      <button (click)="reload()">Mettre à jour</button></div>
  }`,
})
export class AppUpdate {
  private readonly sw = inject(SwUpdate);
  protected readonly ready = signal(false);

  constructor() {
    if (!this.sw.isEnabled) return;
    this.sw.versionUpdates.pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY')).subscribe(() => this.ready.set(true));
    // Version abîmée dans le cache : on recharge pour repartir d'une version saine.
    this.sw.unrecoverable.subscribe(() => document.location.reload());
    setInterval(() => this.sw.checkForUpdate().catch(() => undefined), 6 * 3600_000);
  }

  protected reload() {
    this.sw.activateUpdate().finally(() => document.location.reload());
  }
}
