import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../api.service';
import { AuthService } from '../auth.service';
import { newClientId } from '../offline/offline.service';
import { OfflineService } from '../offline/offline.service';

export type GiftLanguage = 'EWE' | 'KBP';

/** Don de voix gardé sur le téléphone (IndexedDB : le son n'est jamais mis dans localStorage). */
export interface StoredGift {
  client_id: string;
  user_id: number;
  language: GiftLanguage;
  key: string;
  text: string;
  /** Le son ; retiré du téléphone une fois reçu par le serveur (gardé en démonstration : le « serveur » est ce navigateur). */
  blob: Blob | null;
  mime: string;
  duration_ms: number;
  /** Accord explicite donné avant l'enregistrement. */
  adult: true;
  consent: true;
  training: boolean;
  consented_at: string;
  recorded_at: string;
  state: 'pending' | 'sent' | 'refused';
  error?: string;
  server_id?: number;
}
export type GiftInfo = Omit<StoredGift, 'blob'> & { hasSound: boolean };

const DB = 'nunya-voice-gifts';
const STORE = 'gifts';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'client_id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Dons de voix en éwé et en kabyè, depuis l'assistant (backend/core/voices.py, VoiceGift).
 * 1. Le don est d'abord écrit sur le téléphone, avec l'accord donné et l'heure.
 * 2. Il part au serveur dès qu'il y a du réseau ; au retour du réseau, ceux qui attendent partent.
 * 3. Le serveur reconnaît un envoi rejoué (client_id) : jamais de doublon.
 * Sans IndexedDB (navigation privée de certains navigateurs), le don reste en mémoire jusqu'à son envoi.
 */
@Injectable({ providedIn: 'root' })
export class VoiceGiftService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly off = inject(OfflineService);
  /** false : le téléphone ne peut pas garder le don après fermeture de l'application. */
  readonly persistent = signal(typeof indexedDB !== 'undefined');
  private readonly memory = new Map<string, StoredGift>();
  private readonly all = signal<GiftInfo[]>([]);
  /** Dons de la personne connectée. */
  readonly items = computed(() => this.all().filter((g) => g.user_id === this.auth.user()?.id));
  readonly waiting = computed(() => this.items().filter((g) => g.state === 'pending').length);
  readonly sending = signal(false);
  private db: Promise<IDBDatabase> | null = null;

  constructor() {
    this.refresh();
    // Au retour du réseau (ou à la connexion), les dons en attente partent.
    effect(() => {
      const online = !this.off.offline();
      const user = this.auth.user();
      if (online && user?.role === 'PARENT') untracked(() => this.flush());
    });
  }

  private async store(): Promise<IDBObjectStore | null> {
    if (!this.persistent()) return null;
    try {
      this.db ??= open();
      return (await this.db).transaction(STORE, 'readwrite').objectStore(STORE);
    } catch {
      this.persistent.set(false);
      return null;
    }
  }

  private async readAll(): Promise<StoredGift[]> {
    const s = await this.store();
    if (!s) return [...this.memory.values()];
    return new Promise((resolve) => {
      const req = s.getAll();
      req.onsuccess = () => resolve(req.result as StoredGift[]);
      req.onerror = () => resolve([]);
    });
  }

  private async put(g: StoredGift) {
    const s = await this.store();
    if (!s) { this.memory.set(g.client_id, g); return; }
    await new Promise<void>((resolve, reject) => {
      const req = s.put(g);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  private async get(clientId: string): Promise<StoredGift | undefined> {
    const s = await this.store();
    if (!s) return this.memory.get(clientId);
    return new Promise((resolve) => {
      const req = s.get(clientId);
      req.onsuccess = () => resolve(req.result as StoredGift | undefined);
      req.onerror = () => resolve(undefined);
    });
  }

  private async drop(clientId: string) {
    const s = await this.store();
    if (!s) { this.memory.delete(clientId); return; }
    await new Promise<void>((resolve) => { const req = s.delete(clientId); req.onsuccess = req.onerror = () => resolve(); });
  }

  async refresh() {
    const list = await this.readAll();
    this.all.set(list.map(({ blob, ...g }) => ({ ...g, hasSound: !!blob }))
      .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at)));
  }

  /** Garde le don sur le téléphone, puis l'envoie si le réseau est là. Rend vrai s'il est parti tout de suite. */
  async save(d: { language: GiftLanguage; key: string; text: string; blob: Blob; duration_ms: number; training: boolean; consented_at: string }): Promise<boolean> {
    const user = this.auth.user();
    if (!user) throw new Error('Connectez-vous pour donner votre voix.');
    const gift: StoredGift = {
      client_id: newClientId(), user_id: user.id, language: d.language, key: d.key, text: d.text.trim(), blob: d.blob,
      mime: d.blob.type, duration_ms: Math.round(d.duration_ms), adult: true, consent: true, training: d.training,
      consented_at: d.consented_at, recorded_at: new Date().toISOString(), state: 'pending',
    };
    await this.put(gift);
    await this.refresh();
    await this.flush();
    return (await this.get(gift.client_id))?.state === 'sent';
  }

  /** Envoie les dons en attente, un par un. Une coupure arrête l'envoi : on réessaiera au retour du réseau. */
  async flush() {
    const user = this.auth.user();
    if (this.sending() || this.off.offline() || !user || user.role !== 'PARENT') return;
    this.sending.set(true);
    try {
      for (const g of await this.readAll()) {
        if (g.state !== 'pending' || g.user_id !== user.id || !g.blob || this.off.offline()) continue;
        try {
          const r = await firstValueFrom(this.api.giveVoice({
            client_id: g.client_id, language: g.language, key: g.key, text: g.text, audio: await blobToDataUrl(g.blob),
            duration_ms: g.duration_ms, adult: g.adult, consent: g.consent, training: g.training, recorded_at: g.recorded_at,
          }));
          await this.put({ ...g, state: 'sent', server_id: r.id, error: undefined, blob: environment.demo ? g.blob : null });
        } catch (e) {
          const status = (e as HttpErrorResponse).status;
          if (status === 400 || status === 403 || status === 409) await this.put({ ...g, state: 'refused', error: errorMessage(e) });
          else break; // réseau ou serveur indisponible : le don reste en attente
        }
      }
    } finally {
      this.sending.set(false);
      await this.refresh();
    }
  }

  /** Adresse locale du son, pour se réécouter ou (démonstration) pour l'écoute par l'administration. */
  async soundUrl(clientId: string): Promise<string | null> {
    const g = await this.get(clientId);
    return g?.blob ? URL.createObjectURL(g.blob) : null;
  }

  async soundDataUrl(clientId: string): Promise<string | null> {
    const g = await this.get(clientId);
    return g?.blob ? blobToDataUrl(g.blob) : null;
  }

  /** Retire un don : du téléphone, et du serveur s'il y est déjà. */
  async remove(clientId: string) {
    const g = await this.get(clientId);
    if (g?.server_id) await firstValueFrom(this.api.deleteVoiceGift(g.server_id));
    await this.drop(clientId);
    await this.refresh();
  }
}
