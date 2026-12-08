import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { OfflineService } from '../../core/offline/offline.service';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/ui';
import { Videos } from '../../shared/videos';

/**
 * Conseils en vidéo pour les femmes enceintes, donnés par des sages-femmes ou des médecins : titre, intervenant,
 * source et thème toujours affichés. Information générale : jamais un diagnostic, jamais à la place d'une consultation.
 * Les vidéos YouTube demandent internet ; hors connexion, un message clair renvoie vers la sage-femme.
 */
@Component({
  selector: 'nk-pregnancy-videos',
  imports: [RouterLink, Icon, PageHeader, Videos],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Vidéos grossesse" subtitle="Conseils de sages-femmes et de médecins, choisis et vérifiés par l'équipe" />
  <div class="alert alert-warn"><nk-icon name="shield" [size]="18" />
    <span><b>Information générale : ces vidéos ne remplacent pas une consultation.</b> Pour toute question sur votre grossesse,
      parlez-en à votre sage-femme ou au centre de santé. En cas de saignement, de fièvre, de fortes douleurs ou si le bébé
      bouge moins, allez tout de suite au centre de santé.</span></div>
  @if (off.offline()) {
    <div class="alert alert-info"><nk-icon name="offline" [size]="16" />
      <span>Sans internet, les vidéos YouTube ne se lisent pas. Elles seront disponibles au retour du réseau.
        Vous pouvez écrire à votre sage-femme dans les <a class="link" routerLink="/famille/messages">messages</a> : le message partira dès que possible.</span></div>
  }
  <nk-videos audience="GROSSESSE" />
  <p class="small muted">Vidéos publiques lues par YouTube (internet nécessaire, publicité possible), tournées en France :
    certaines démarches (remboursements, organismes) diffèrent au Togo. L'intervenant est indiqué lorsqu'il est connu.</p>`,
})
export class PregnancyVideosPage {
  protected readonly off = inject(OfflineService);
}
