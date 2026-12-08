import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { SyncResult } from '../models';

/**
 * Fonctionnement sans internet : file d'attente des actions faites hors connexion.
 *
 * - Chaque action modifiante reçoit un identifiant unique (client_id), envoyé dans l'en-tête X-Client-Id.
 * - Hors connexion, l'action est gardée sur le téléphone (localStorage) avec un libellé lisible,
 *   puis renvoyée au retour du réseau via POST /api/sync/batch/ : le serveur ne l'applique qu'une fois.
 * - En démonstration, l'action est aussi appliquée tout de suite dans la base locale du navigateur :
 *   la file montre au jury ce qui partirait vers le serveur.
 * La file ne contient aucune donnée médicale (les formulaires n'en acceptent pas). Elle est vidée à la déconnexion ;
 * si la connexion expire d'elle-même, elle attend que la même personne revienne et disparaît si une autre se connecte.
 */
export interface PendingAction {
  client_id: string;
  created_at: string;
  method: string;
  path: string;
  body: unknown;
  label: string;
  user_id: number | null;
  status: 'pending' | 'rejected';
  message?: string;
}

const QUEUE_KEY = 'nunya.outbox';
const SIM_KEY = 'nunya.offline.simulated';
const LAST_SYNC_KEY = 'nunya.lastSync';

/** Actions qu'on peut faire hors connexion (les autres demandent le réseau : connexion, compte, administration). */
const QUEUEABLE: [string, RegExp, string][] = [
  ['POST', /^\/api\/steps\/\d+\/confirm_presence\/$/, 'Confirmer ma présence à un rendez-vous'],
  ['POST', /^\/api\/steps\/\d+\/regularize\/$/, 'Répondre pour un rendez-vous passé ou demander un report'],
  ['POST', /^\/api\/steps\/$/, 'Ajouter une étape au parcours'],
  ['PATCH', /^\/api\/steps\/\d+\/$/, 'Modifier une étape du parcours'],
  ['DELETE', /^\/api\/steps\/\d+\/$/, 'Supprimer une étape personnelle'],
  ['PATCH', /^\/api\/reminders\/\d+\/$/, 'Marquer un rappel comme lu'],
  ['POST', /^\/api\/reminders\/read_all\/$/, 'Marquer les rappels comme lus'],
  ['POST', /^\/api\/conversations\/$/, 'Écrire un nouveau message'],
  ['POST', /^\/api\/conversations\/\d+\/send\/$/, 'Envoyer un message'],
  ['POST', /^\/api\/conversations\/\d+\/propose\/$/, 'Proposer un rendez-vous dans la messagerie'],
  ['POST', /^\/api\/requests\/$/, 'Envoyer une demande à un service'],
  ['POST', /^\/api\/children\/\d+\/move\/$/, 'Signaler un déménagement'],
  ['POST', /^\/api\/patients\/\d+\/end\/$/, 'Mettre fin à un suivi'],
  ['POST', /^\/api\/requests\/\d+\/advance\/[a-z_]+\/$/, 'Faire avancer une demande'],
  ['POST', /^\/api\/referrals\/\d+\/(receive|confirm|close)\/$/, 'Mettre à jour une orientation'],
  ['POST', /^\/api\/pro\/appointments\/$/, 'Fixer un rendez-vous'],
  ['PATCH', /^\/api\/pro\/appointments\/\d+\/$/, 'Mettre à jour un rendez-vous'],
  ['PATCH', /^\/api\/tasks\/\d+\/$/, "Mettre à jour une tâche d'agent"],
  ['POST', /^\/api\/births\/\d+\/advance\/[a-z_]+\/$/, 'Faire avancer un dossier de naissance'],
  ['POST', /^\/api\/births\/\d+\/provided\/$/, 'Indiquer que les informations ont été fournies'],
  ['POST', /^\/api\/structures\/\d+\/reviews\/$/, 'Donner un avis sur un établissement de santé'],
  ['DELETE', /^\/api\/structures\/\d+\/reviews\/$/, 'Retirer mon avis sur un établissement'],
];

export function queueLabel(method: string, path: string): string | null {
  const clean = path.split('?')[0];
  const hit = QUEUEABLE.find(([m, re]) => m === method && re.test(clean));
  return hit ? hit[2] : null;
}

export function newClientId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function read<T>(key: string, fallback: T, store: 'local' | 'session' = 'local'): T {
  try {
    const raw = (store === 'local' ? localStorage : sessionStorage).getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown, store: 'local' | 'session' = 'local') {
  try {
    const s = store === 'local' ? localStorage : sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage indisponible : la file reste en mémoire */
  }
}

@Injectable({ providedIn: 'root' })
export class OfflineService {
  private readonly http = inject(HttpClient);
  readonly demo = environment.demo;

  readonly networkOnline = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  /** Bouton « Simuler hors connexion » (démo du jury) : force la mise en file d'attente. */
  readonly simulated = signal<boolean>(read<boolean>(SIM_KEY, false, 'session'));
  readonly offline = computed(() => !this.networkOnline() || this.simulated());
  /** Moment de la coupure : les informations affichées datent d'avant. */
  readonly offlineSince = signal<string | null>(null);
  readonly queue = signal<PendingAction[]>(read<PendingAction[]>(QUEUE_KEY, []));
  readonly pending = computed(() => this.queue().filter((a) => a.status === 'pending'));
  readonly rejected = computed(() => this.queue().filter((a) => a.status === 'rejected'));
  readonly syncing = signal(false);
  /** Personne connectée : seules ses actions sont envoyées. */
  readonly owner = signal<number | null>(null);
  readonly lastSync = signal<string | null>(read<string | null>(LAST_SYNC_KEY, null));
  /** Dernier résultat lisible d'une synchronisation (affiché dans un message). */
  readonly lastReport = signal<string | null>(null);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { this.networkOnline.set(true); this.flush(); });
      window.addEventListener('offline', () => { this.offlineSince.set(new Date().toISOString()); this.networkOnline.set(false); });
      setInterval(() => this.flush(), 60_000);
      setTimeout(() => this.flush(), 3_000);
    }
  }

  /** Incrémenté à chaque action mise en file d'attente (message affiché par le shell). */
  readonly queuedTick = signal(0);

  enqueue(a: Omit<PendingAction, 'status'>) {
    this.save([...this.queue(), { ...a, status: 'pending' }]);
    this.queuedTick.update((n) => n + 1);
  }

  setOwner(userId: number) {
    this.owner.set(userId);
    const mine = this.queue().filter((a) => a.user_id === userId);
    if (mine.length !== this.queue().length) this.save(mine);
    void this.flush();
  }

  remove(clientId: string) {
    this.save(this.queue().filter((a) => a.client_id !== clientId));
  }

  /** À la déconnexion : rien ne reste sur le téléphone. */
  clear() {
    this.save([]);
    this.setSimulated(false, false);
  }

  setSimulated(on: boolean, flush = true) {
    if (on) this.offlineSince.set(new Date().toISOString());
    this.simulated.set(on);
    write(SIM_KEY, on ? true : null, 'session');
    if (!on && flush) this.flush();
  }

  /** Envoie les actions en attente, dans l'ordre où elles ont été faites. */
  flush(): Promise<void> {
    const todo = this.pending();
    if (this.owner() === null || this.offline() || this.syncing() || !todo.length) return Promise.resolve();
    this.syncing.set(true);
    const actions = todo.map(({ client_id, created_at, method, path, body }) => ({ client_id, created_at, method, path, body }));
    return new Promise((resolve) => {
      this.http.post<{ results: SyncResult[]; server_time: string }>(`${environment.apiUrl}/sync/batch/`, { actions },
        { headers: new HttpHeaders({ 'X-Client-Id': 'sync-batch' }) }).subscribe({
        next: (res) => {
          const byId = new Map(res.results.map((r) => [r.client_id, r]));
          let sent = 0, refused = 0;
          const next: PendingAction[] = [];
          for (const a of this.queue()) {
            const r = byId.get(a.client_id);
            if (!r || a.status !== 'pending') { next.push(a); continue; }
            if (r.status === 'applied' || r.status === 'duplicate') { sent++; continue; }
            if (r.status === 'rejected') { refused++; next.push({ ...a, status: 'rejected', message: r.message || 'Action refusée.' }); continue; }
            next.push(a); // erreur serveur : on réessaiera
          }
          this.save(next);
          this.lastSync.set(res.server_time);
          write(LAST_SYNC_KEY, res.server_time);
          const parts = [];
          if (sent) parts.push(`${sent} action${sent > 1 ? 's' : ''} envoyée${sent > 1 ? 's' : ''}`);
          if (refused) parts.push(`${refused} refusée${refused > 1 ? 's' : ''} (voir « À synchroniser »)`);
          this.lastReport.set(parts.length ? parts.join(' · ') : null);
          this.syncing.set(false);
          resolve();
        },
        error: () => { this.syncing.set(false); resolve(); },
      });
    });
  }

  private save(list: PendingAction[]) {
    this.queue.set(list);
    write(QUEUE_KEY, list.length ? list : null);
  }
}
