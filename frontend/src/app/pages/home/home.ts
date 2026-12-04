import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';

/** Page d'accueil publique (reprise fidèle de la maquette). */
@Component({
  selector: 'nk-home',
  imports: [RouterLink, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
})
export class HomePage {
  protected readonly demo = environment.demo;
  // Maquette : dates relatives au jour de la visite (jamais une date déjà passée affichée « à venir »)
  private readonly day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); if (d.getDay() === 0) d.setDate(d.getDate() + (n < 0 ? -1 : 1)); return d; };
  protected readonly consult = this.day(-31);
  protected readonly vaccin = this.day(6);
}
