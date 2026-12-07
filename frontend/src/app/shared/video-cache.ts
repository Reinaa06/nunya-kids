import { Injectable, signal } from '@angular/core';

/** Cache à part du service worker : ses fichiers ne sont jamais supprimés par une mise à jour de l'application. */
const CACHE = 'nunya-videos-v1';
/** Marge laissée libre sur le téléphone, pour l'application et ses données hors connexion. */
const MARGIN = 50 * 1024 * 1024;
/** Une vidéo d'éveil courte ne dépasse pas cette taille : au-delà, on ne la garde pas. */
const MAX_VIDEO = 150 * 1024 * 1024;

/**
 * Vidéos gardées sur le téléphone, à la demande de la famille (une vidéo pèse plusieurs mégaoctets : rien n'est
 * téléchargé sans qu'on le demande). Seuls les fichiers vidéo (.mp4, .webm) peuvent être gardés : YouTube ne le permet pas.
 */
@Injectable({ providedIn: 'root' })
export class VideoCache {
  readonly supported = typeof caches !== 'undefined' && typeof fetch !== 'undefined';
  /** Adresses des vidéos gardées. */
  readonly saved = signal<ReadonlySet<string>>(new Set());
  /** Adresse en cours de téléchargement. */
  readonly saving = signal<string | null>(null);
  /** Place libre estimée pour l'application (octets), si le navigateur la donne. */
  readonly free = signal<number | null>(null);

  constructor() { void this.refresh(); }

  private key(url: string) { return new URL(url, location.href).href; }

  async refresh() {
    if (!this.supported) return;
    try {
      const keys = await (await caches.open(CACHE)).keys();
      this.saved.set(new Set(keys.map((r) => r.url)));
    } catch { /* stockage refusé (navigation privée) : rien de gardé */ }
    try {
      const e = await navigator.storage?.estimate?.();
      if (e?.quota) this.free.set(Math.max(0, e.quota - (e.usage ?? 0)));
    } catch { /* estimation indisponible */ }
  }

  has(url: string | undefined) { return !!url && this.saved().has(this.key(url)); }

  /** Télécharge la vidéo entière et la garde. Renvoie un message d'erreur, ou null si tout va bien. */
  async save(url: string): Promise<string | null> {
    if (!this.supported) return "Ce navigateur ne permet pas de garder des vidéos.";
    this.saving.set(url);
    try {
      const res = await fetch(this.key(url), { mode: 'cors', credentials: 'omit' });
      if (!res.ok) return "La vidéo n'a pas pu être téléchargée. Réessayez avec une meilleure connexion.";
      // Taille annoncée par le serveur : on vérifie la place avant de télécharger toute la vidéo.
      const size = Number(res.headers.get('Content-Length') || 0);
      if (size > MAX_VIDEO) { void res.body?.cancel(); return 'Cette vidéo est trop lourde pour être gardée sur le téléphone.'; }
      const e = await navigator.storage?.estimate?.().catch(() => null);
      if (e?.quota && size && e.quota - (e.usage ?? 0) < size + MARGIN) {
        void res.body?.cancel();
        return 'Plus assez de place sur le téléphone : retirez une autre vidéo, puis réessayez.';
      }
      // Demande au navigateur de ne pas effacer ces fichiers quand l'espace manque (sans garantie).
      await navigator.storage?.persist?.().catch(() => false);
      await (await caches.open(CACHE)).put(this.key(url), res);
      await this.refresh();
      return null;
    } catch (e) {
      if ((e as DOMException)?.name === 'QuotaExceededError') return "Plus assez de place sur le téléphone pour garder cette vidéo.";
      return "La vidéo n'a pas pu être gardée (connexion interrompue, ou le site de la vidéo ne le permet pas).";
    } finally {
      this.saving.set(null);
    }
  }

  async remove(url: string) {
    if (!this.supported) return;
    await (await caches.open(CACHE)).delete(this.key(url)).catch(() => false);
    await this.refresh();
  }

  /** Adresse locale (blob:) d'une vidéo gardée, à libérer avec URL.revokeObjectURL ; null si elle n'est pas gardée. */
  async localUrl(url: string): Promise<string | null> {
    if (!this.supported) return null;
    try {
      const res = await (await caches.open(CACHE)).match(this.key(url));
      return res ? URL.createObjectURL(await res.blob()) : null;
    } catch { return null; }
  }
}
