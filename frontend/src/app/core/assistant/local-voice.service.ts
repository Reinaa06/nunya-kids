import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { ApiService } from '../api.service';
import { LOCAL_LANGS, LocalLang, PHRASES, audioUrl } from './local-voice';

/**
 * Lecture des phrases enregistrées en éwé et en kabyè : celles publiées par l'administration, sinon les fichiers de public/audio.
 * Les sons sont téléchargés dès le choix de la langue, puis gardés hors connexion par le service worker.
 * Un audio absent n'est jamais remplacé par une voix de synthèse : le texte reste affiché.
 */
@Injectable({ providedIn: 'root' })
export class LocalVoiceService implements OnDestroy {
  private readonly api = inject(ApiService);
  /** Sons publiés par l'administration : clé « langue/phrase » → adresse. */
  private readonly sounds = new Map<string, string>();
  /** Traductions écrites par langue. */
  readonly texts = signal<Partial<Record<LocalLang, Record<string, string>>>>({});
  /** Nombre de phrases enregistrées publiées, par langue. */
  private readonly recorded = signal<Partial<Record<LocalLang, number>>>({});
  readonly playing = signal(false);
  /** Dernière phrase sans enregistrement disponible (pour l'indiquer à l'écran). */
  readonly missing = signal<string | null>(null);
  private audio: HTMLAudioElement | null = null;
  private queue: { key: string; url: string }[] = [];

  load(lang: LocalLang) {
    if (this.texts()[lang]) return;
    fetch(`audio/${LOCAL_LANGS[lang].dir}/textes.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((t: Record<string, string>) => {
        this.texts.update((all) => ({ ...all, [lang]: t ?? {} }));
        this.api.voices(LOCAL_LANGS[lang].userLang).subscribe({
          next: (list) => {
            this.texts.update((all) => ({ ...all, [lang]: { ...all[lang], ...Object.fromEntries(list.filter((p) => p.text).map((p) => [p.key, p.text])) } }));
            const withAudio = list.filter((p) => p.audio);
            this.recorded.update((all) => ({ ...all, [lang]: withAudio.length }));
            this.download(lang, withAudio);
          },
          error: () => {},
        });
      });
  }

  private async download(lang: LocalLang, list: { key: string; audio: string }[]) {
    for (const p of list) this.sounds.set(`${lang}/${p.key}`, this.api.voiceUrl(p.audio));
    for (const p of list) {
      try {
        const r = await fetch(this.api.voiceUrl(p.audio));
        if (r.ok) this.sounds.set(`${lang}/${p.key}`, URL.createObjectURL(await r.blob()));
      } catch { /* hors connexion : le son sera demandé au moment de l'écoute */ }
    }
  }

  /** Liste lue : null tant qu'on ne sait pas encore. */
  ready(lang: LocalLang): boolean | null {
    const t = this.texts()[lang];
    if (!t) return null;
    return Object.values(t).some((x) => x?.trim()) || (this.recorded()[lang] ?? 0) > 0;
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
    this.queue = keys.filter((k): k is string => !!k).map((key) => ({ key, url: this.sounds.get(`${lang}/${key}`) ?? audioUrl(lang, key) }));
    this.next();
  }

  private next() {
    const item = this.queue.shift();
    if (!item || typeof Audio === 'undefined') { this.playing.set(false); return; }
    const a = new Audio(item.url);
    this.audio = a;
    let settled = false;
    const go = (failed: boolean) => {
      if (settled || this.audio !== a) return;
      settled = true;
      if (failed) this.missing.set(item.key);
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
