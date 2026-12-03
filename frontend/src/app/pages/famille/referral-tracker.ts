import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Referral } from '../../core/models';
import { Icon } from '../../shared/icon';

/** Suivi d'une orientation côté famille : où en est la fiche, où se rendre. */
@Component({
  selector: 'nk-referral-tracker',
  imports: [DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="list-row" style="border-bottom:none;padding-bottom:4px">
      <div class="grow"><div class="list-title">Vers {{ referral().to_structure.name }}</div>
        <div class="list-sub">{{ referral().reason }} · réf. {{ referral().reference }}</div>
        <div class="list-sub">Fiche minimale · partagée avec votre accord</div></div>
    </div>
    <div class="ref-steps">
      @for (s of stages(); track s.label) {
        <div class="check-item" [class.off]="!s.done">
          <span class="chk" [class]="'chk ' + (s.done ? 'ok' : 'wait')"><nk-icon [name]="s.done ? 'check' : 'clock'" [size]="13" /></span>
          {{ s.label }} @if (s.at) { <span class="muted small mono">· {{ s.at | date: 'd MMM' }}</span> }
        </div>
      }
    </div>
    <div class="where"><nk-icon name="pin" [size]="18" />
      <div><b>Où se rendre : {{ referral().to_structure.name }}</b>
        @if (referral().to_structure.address_hint) { <div class="small">{{ referral().to_structure.address_hint }}</div> }</div></div>
  `,
})
export class ReferralTracker {
  readonly referral = input.required<Referral>();
  protected readonly stages = computed(() => {
    const r = this.referral();
    return [
      { label: 'Fiche créée par le professionnel', done: true, at: r.created_at },
      { label: 'Reçue par le service destinataire', done: !!r.received_at, at: r.received_at },
      { label: r.confirmed_at ? 'Prise en charge confirmée' : 'Prise en charge à confirmer', done: !!r.confirmed_at, at: r.confirmed_at },
    ];
  });
}
