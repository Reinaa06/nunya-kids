import { Injectable, OnDestroy, signal } from '@angular/core';
import { LOCAL_LANGS, LocalLang, PHRASES, audioUrl } from './local-voice';

/**
 * Lecture des phrases enregistrées en éwé et en kabyè (fichiers MP3 gardés hors connexion par le service worker).
 * Un audio absent n'est jamais remplacé par une voix de synthèse : le texte reste affiché.
 */
@Injectable({ providedIn: 'root' })
export class LocalVoiceService implements OnDestroy {
  /** Traductions écrites (textes.json) par langue. */
  readonly texts = signal<Partial<Record<LocalLang, Record<string, string>>>>({});
  readonly playing = signal(false);
  /** Dernière phrase sans enregistrement disponible (pour l'indiquer à l'écran). */
  readonly missing = signal<string | null>(null);
  private audio: HTMLAudioElement | null = null;
  private queue: string[] = [];

  load(lang: LocalLang) {
    if (this.texts()[lang]) return;
    fetch(`audio/${LOCAL_LANGS[lang].dir}/textes.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((t: Record<string, string>) => this.texts.update((all) => ({ ...all, [lang]: t ?? {} })));
  }

  /** Traduction écrite si elle existe, sinon null (l'écran affiche alors le texte français). */
  text(lang: LocalLang, key: string | null): string | null {
    if (!key) return null;
    const t = this.texts()[lang]?.[key];
    return t && t.trim() ? t : null;
  }

  french(key: string | null): string { return key ? PHRASES[key] ?? '' : ''; }

  /** Joue une suite de phrases (nom de la carte, puis réponse). */
  play(lang: LocalLang, keys: (string | null)[]) {
    this.stop();
    this.missing.set(null);
    this.queue = keys.filter((k): k is string => !!k).map((k) => audioUrl(lang, k));
    this.next();
  }

  private next() {
    const url = this.queue.shift();
    if (!url || typeof Audio === 'undefined') { this.playing.set(false); return; }
    const a = new Audio(url);
    this.audio = a;
    let settled = false;
    const go = (failed: boolean) => {
      if (settled || this.audio !== a) return;
      settled = true;
      if (failed) this.missing.set(url.split('/').pop()!.replace('.mp3', ''));
      this.next();
    };
    a.onended = () => go(false);
    a.onerror = () => go(true);
    this.playing.set(true);
    a.play().catch(() => go(true));
  }

  stop() {
    this.queue = [];
    if (this.audio) { this.audio.onended = null; this.audio.onerror = null; this.audio.pause(); this.audio = null; }
    this.playing.set(false);
  }

  ngOnDestroy() { this.stop(); }
}
