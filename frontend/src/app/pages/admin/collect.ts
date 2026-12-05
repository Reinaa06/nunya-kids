import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { CollectAdmin, CollectLanguage, CollectStatus } from '../../core/models';
import { Icon } from '../../shared/icon';
import { ConfirmService, PageHeader, Stat, ToastService } from '../../shared/ui';

const LANGS = [{ v: 'EWE', l: 'Éwé' }, { v: 'KBP', l: 'Kabyè' }] as const;
const STATUS: Record<CollectStatus, { l: string; c: string }> = {
  valide: { l: 'Validé', c: 'badge-success' }, attente: { l: 'À vérifier', c: 'badge-warn' }, ecarte: { l: 'Écarté', c: 'badge-danger' },
};

/** Collecte publique « Prêter ma voix » : suivre, retirer un envoi, reprendre une voix dans l'assistant, exporter. */
@Component({
  selector: 'nk-admin-collect',
  imports: [DatePipe, Icon, PageHeader, RouterLink, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.v{display:flex;flex-direction:column;gap:8px;padding:14px 20px;border-top:1px solid var(--border)} .v p{margin:0;overflow-wrap:anywhere}
    .v audio{width:100%;max-width:420px;height:40px} .intro{padding:16px 20px;display:flex;flex-direction:column;gap:10px} .intro p{margin:0}`,
  template: `
  <nk-page-header title="Collecte des voix" subtitle="Phrases et voix envoyées sur la page publique « Prêter ma voix »" />
  <div class="card"><div class="intro">
    <p>Tout le monde peut participer, sans compte : écrire des phrases, les lire à voix haute, vérifier les envois des autres.
      Un envoi est validé par deux avis favorables d'autres participants.</p>
    <div class="row">
      <a class="btn btn-primary btn-sm" routerLink="/preter-ma-voix" target="_blank"><nk-icon name="mic" [size]="14" /> Ouvrir la page publique</a>
      <button class="btn btn-secondary btn-sm" (click)="copy()">Copier le lien</button>
      <button class="btn btn-secondary btn-sm" [disabled]="demo" (click)="exportZip()"><nk-icon name="download" [size]="14" /> Exporter pour l'entraînement</button>
    </div>
    <p class="small muted">L'export ne contient que les envois validés des participants qui ont accepté l'usage pour l'entraînement d'une IA,
      sans leur nom. Un participant peut retirer cet accord : refaites l'export avant chaque usage.{{ demo ? ' Export indisponible dans la démonstration.' : '' }}</p>
  </div></div>

  <div class="filters" role="group" aria-label="Langue">
    @for (l of langs; track l.v) { <button class="chip" [class.sel]="lang() === l.v" [attr.aria-pressed]="lang() === l.v" (click)="open(l.v)">{{ l.l }}</button> }
  </div>
  @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
  @if (data(); as d) {
    <div class="stats-grid">
      <nk-stat label="Participants" [value]="d.stats[lang()].contributors" />
      <nk-stat label="Phrases" [value]="d.stats[lang()].sentences" />
      <nk-stat label="Voix" [value]="d.stats[lang()].recordings" />
      <nk-stat label="Voix validées" [value]="d.stats[lang()].validated" />
    </div>

    <div class="card">
      <div class="card-header"><h2 class="card-title grow">Dernières voix</h2>
        <button class="btn btn-secondary btn-sm" (click)="open(lang())"><nk-icon name="sync" [size]="14" /> Actualiser</button></div>
      @for (r of d.recordings; track r.id) {
        <div class="v">
          <div class="row"><b class="grow">{{ r.sentence.text }}</b><span class="badge" [class]="status[r.status].c">{{ status[r.status].l }}</span></div>
          <audio controls preload="none" [src]="api.voiceUrl(r.audio)" [attr.aria-label]="'Écouter : ' + r.sentence.text"></audio>
          <span class="small muted">{{ r.speaker || 'Sans pseudonyme' }} · {{ r.created_at | date: 'd MMM, HH:mm' }} · {{ r.ok }} oui, {{ r.ko }} non{{ r.training ? ' · accord IA' : '' }}</span>
          <div class="row">
            <button class="btn btn-ghost btn-sm" (click)="remove('recording', r.id)"><nk-icon name="trash" [size]="14" /> Retirer</button>
            @if (r.sentence.key && r.status === 'valide') { <button class="btn btn-primary btn-sm" (click)="use(r.id)">Proposer à l'assistant</button> }</div>
        </div>
      } @empty { <p class="v muted">Aucune voix pour le moment.</p> }
    </div>

    <div class="card">
      <div class="card-header"><h2 class="card-title">Dernières phrases</h2></div>
      @for (s of d.sentences; track s.id) {
        <div class="v">
          <div class="row"><b class="grow">{{ s.text }}</b><span class="badge" [class]="status[s.status].c">{{ status[s.status].l }}</span></div>
          @if (s.french) { <p class="small">{{ s.key ? 'Phrase de l’assistant : ' : 'Sens : ' }}{{ s.french }}</p> }
          <span class="small muted">{{ s.author || 'Sans pseudonyme' }} · {{ s.created_at | date: 'd MMM, HH:mm' }} · {{ s.ok }} oui, {{ s.ko }} non</span>
          <div class="row">
            <button class="btn btn-ghost btn-sm" (click)="remove('sentence', s.id)"><nk-icon name="trash" [size]="14" /> Retirer</button></div>
        </div>
      } @empty { <p class="v muted">Aucune phrase pour le moment.</p> }
    </div>
  } @else if (!error()) { <p class="muted">Chargement…</p> }`,
})
export class AdminCollectPage {
  protected readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  protected readonly demo = environment.demo;
  protected readonly langs = LANGS;
  protected readonly status = STATUS;
  protected readonly lang = signal<CollectLanguage>('EWE');
  protected readonly data = signal<CollectAdmin | null>(null);
  protected readonly error = signal('');
  protected readonly link = computed(() => `${location.origin}${location.pathname}#/preter-ma-voix`);

  constructor() { this.open('EWE'); }

  protected open(lang: CollectLanguage) {
    if (lang !== this.lang()) this.data.set(null);
    this.lang.set(lang);
    this.error.set('');
    this.api.adminCollect(lang).subscribe({
      next: (d) => { if (lang === this.lang()) this.data.set(d); },
      error: (e) => { if (lang === this.lang()) this.error.set(errorMessage(e)); },
    });
  }

  protected copy() {
    navigator.clipboard?.writeText(this.link()).then(() => this.toast.ok('Lien copié.'), () => this.toast.error('Copiez le lien à la main : ' + this.link()));
  }

  protected async remove(type: 'recording' | 'sentence', id: number) {
    const what = type === 'recording' ? 'cette voix' : 'cette phrase et les voix qui la lisent';
    if (!await this.confirm.ask(`Retirer ${what} ?`, 'Retirer')) return;
    this.api.adminCollectDelete(type, id).subscribe({ next: () => this.open(this.lang()), error: (e) => this.toast.error(errorMessage(e)) });
  }

  protected use(id: number) {
    this.api.adminCollectUse(id).subscribe({
      next: () => this.toast.ok('Ajoutée aux voix à vérifier : écoutez-la puis publiez-la dans « Voix éwé et kabyè ».'),
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected exportZip() {
    const lang = this.lang();
    this.api.adminCollectExport(lang).subscribe({
      next: (blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `collecte-${lang.toLowerCase()}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
