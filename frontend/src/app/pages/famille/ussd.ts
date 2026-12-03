import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/ui';

/** Simulation du service USSD *123# : l'accès aux informations essentielles sans smartphone ni internet mobile. */
@Component({
  selector: 'nk-ussd',
  imports: [PageHeader, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Téléphone simple" subtitle="Les familles sans smartphone composent *123# : prochain rendez-vous, acte de naissance, rappel par un agent" />
  <div class="alert alert-warn" role="note"><nk-icon name="info" [size]="18" />
    <span><strong>Simulation, aucun opérateur téléphonique connecté.</strong> Le service USSD et les SMS sont des objectifs du pilote,
      à mettre en place avec un opérateur selon un accord à conclure. Les réponses viennent de vos données fictives.</span></div>

  <div class="grid-2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;align-items:start">
    <div>
      <div class="feature-phone" aria-label="Téléphone simple simulé">
        <div class="screen" aria-live="polite">{{ screen() }}</div>
        <div class="typed" aria-label="Numéro composé">{{ typed() || ' ' }}</div>
        <div class="keys">
          @for (k of keys; track k) { <button type="button" (click)="press(k)" [attr.aria-label]="'Touche ' + k">{{ k }}</button> }
          <button type="button" class="call" (click)="send()" aria-label="Appeler / envoyer"><nk-icon name="phone" [size]="16" /></button>
          <button type="button" (click)="erase()" aria-label="Effacer">⌫</button>
          <button type="button" class="end" (click)="hangUp()" aria-label="Raccrocher"><nk-icon name="x" [size]="16" /></button>
        </div>
      </div>
      <p class="small muted" style="text-align:center;margin-top:10px">Composez <strong>*123#</strong> puis la touche verte, ou essayez :</p>
      <div class="row" style="justify-content:center;flex-wrap:wrap;gap:6px">
        <button class="chip" (click)="quick('*123#')">*123#</button>
        <button class="chip" (click)="quick('*123*1#')">*123*1# rendez-vous</button>
        <button class="chip" (click)="quick('*123*2#')">*123*2# naissance</button>
        <button class="chip" (click)="quick('*123*3#')">*123*3# être rappelé</button>
      </div>
    </div>
    <div class="card card-pad">
      <div class="card-title" style="margin-bottom:8px">SMS de rappel la veille</div>
      @if (sms(); as s) { <div class="sms-bubble">{{ s }}</div> }
      @else { <p class="small muted">Aucun rappel en attente pour le moment.</p> }
      <p class="small muted" style="margin-top:12px">Le SMS reste discret : il ne cite ni l'enfant ni le motif du rendez-vous.
        Pour une famille sans téléphone, l'agent communautaire relaie le rappel (tâche visible dans son espace).</p>
    </div>
  </div>
  `,
})
export class UssdPage {
  private readonly api = inject(ApiService);
  protected readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  protected readonly typed = signal('');
  protected readonly screen = signal('NUNYA KIDS\nComposez *123#');
  protected readonly sms = signal<string | null>(null);
  private inMenu = false;

  constructor() {
    this.api.ussd('*123#').subscribe({ next: (r) => this.sms.set(r.sms_preview ?? null), error: () => undefined });
  }

  protected press(k: string) { this.typed.update((t) => (t + k).slice(0, 12)); }
  protected erase() { this.typed.update((t) => t.slice(0, -1)); }
  protected hangUp() { this.typed.set(''); this.inMenu = false; this.screen.set('NUNYA KIDS\nComposez *123#'); }
  protected quick(code: string) { this.typed.set(code); this.send(); }

  protected send() {
    const input = this.typed().trim();
    if (!input) return;
    if (!this.inMenu && !input.startsWith('*')) { this.screen.set('Composez d\'abord *123#'); return; }
    this.screen.set('Connexion au service…');
    this.api.ussd(input).subscribe({
      next: (r) => { this.screen.set(r.text); this.inMenu = !r.end; this.typed.set(''); if (r.sms_preview !== undefined) this.sms.set(r.sms_preview ?? null); },
      error: (e) => { this.screen.set(errorMessage(e)); this.typed.set(''); this.inMenu = false; },
    });
  }
}
