import { Injectable, OnDestroy, signal } from '@angular/core';

/** Langues proposées par l'assistant : français (voix du téléphone), éwé et kabyè (voix enregistrées, cartes questions). */
export interface AssistantLanguage {
  code: string;
  label: string;
  available: boolean;
  note?: string;
}

export const ASSISTANT_LANGUAGES: AssistantLanguage[] = [
  { code: 'fr-FR', label: 'Français', available: true },
  { code: 'ee', label: 'Éwé', available: true, note: 'Voix enregistrées · traduction de démonstration, à valider' },
  { code: 'kbp', label: 'Kabyè', available: true, note: 'Voix enregistrées · traduction de démonstration, à valider' },
  { code: 'gej', label: 'Mina', available: false, note: 'En préparation' },
  { code: 'kdh', label: 'Tem', available: false, note: 'En préparation' },
];

type RecognitionCtor = new () => SpeechRecognitionLike;
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

export type ListenError = 'not-allowed' | 'no-speech' | 'network' | 'audio-capture' | 'unsupported' | 'other';

export const LISTEN_ERROR_TEXT: Record<ListenError, string> = {
  'not-allowed': "Le micro n'est pas autorisé. Autorisez-le dans votre navigateur, ou écrivez votre question.",
  'no-speech': "Je n'ai rien entendu. Appuyez de nouveau sur le micro et parlez près du téléphone.",
  network: "Le service de reconnaissance vocale de ce navigateur ne répond pas. Utilisez Google Chrome (Brave, Opera ou Firefox ne le proposent pas), vérifiez qu'aucun VPN ou pare-feu ne le bloque, ou écrivez votre question : la réponse sera lue à voix haute.",
  'audio-capture': 'Aucun micro détecté sur cet appareil. Écrivez votre question.',
  unsupported: 'Ce navigateur ne propose pas la reconnaissance vocale. Écrivez votre question : la réponse sera lue à voix haute.',
  other: 'La reconnaissance vocale a échoué. Réessayez, ou écrivez votre question.',
};

/**
 * Reconnaissance vocale (API Web Speech du navigateur) et synthèse vocale.
 * Aucune clé ni service payant. La reconnaissance dépend du navigateur :
 * Chrome et Edge envoient l'audio au service de leur fournisseur pour le transcrire.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService implements OnDestroy {
  private readonly ctor: RecognitionCtor | null =
    typeof window === 'undefined' ? null
      : ((window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }).SpeechRecognition
        ?? (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition ?? null);
  private rec: SpeechRecognitionLike | null = null;

  readonly canListen = !!this.ctor;
  readonly canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  readonly listening = signal(false);
  readonly interim = signal('');
  readonly speaking = signal(false);
  readonly frenchVoice = signal<boolean>(true);

  constructor() {
    if (this.canSpeak) {
      const check = () => {
        const voices = window.speechSynthesis.getVoices();
        // Tant que la liste est vide, on ne peut pas conclure : on suppose qu'une voix existe.
        if (voices.length) this.frenchVoice.set(voices.some((v) => v.lang?.toLowerCase().startsWith('fr')));
      };
      check();
      window.speechSynthesis.addEventListener?.('voiceschanged', check);
    }
  }

  /** Écoute une phrase. Résout avec le texte final, ou rejette avec un code d'erreur. */
  listen(lang = 'fr-FR'): Promise<string> {
    if (!this.ctor) return Promise.reject<string>('unsupported' as ListenError);
    this.stopSpeaking();
    this.abort();
    return new Promise<string>((resolve, reject) => {
      const rec = new this.ctor!();
      this.rec = rec;
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let final = '';
      let failed: ListenError | null = null;
      rec.onstart = () => this.listening.set(true);
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) final += r[0].transcript;
          else interim += r[0].transcript;
        }
        this.interim.set((final + ' ' + interim).trim());
      };
      rec.onerror = (e) => {
        const map: Record<string, ListenError> = {
          'not-allowed': 'not-allowed', 'service-not-allowed': 'not-allowed', 'no-speech': 'no-speech',
          network: 'network', 'audio-capture': 'audio-capture', 'language-not-supported': 'unsupported',
        };
        failed = e.error === 'aborted' ? null : (map[e.error] ?? 'other');
      };
      rec.onend = () => {
        this.listening.set(false);
        this.rec = null;
        const text = final.trim() || this.interim().trim();
        this.interim.set('');
        if (text) resolve(text);
        else reject(failed ?? 'no-speech');
      };
      try {
        rec.start();
      } catch {
        this.listening.set(false);
        reject('other' as ListenError);
      }
    });
  }

  stopListening() { this.rec?.stop(); }

  private abort() {
    try { this.rec?.abort(); } catch { /* ignore */ }
    this.rec = null;
    this.listening.set(false);
  }

  speak(text: string, lang = 'fr-FR') {
    if (!this.canSpeak) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.95;
    const fr = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('fr'));
    if (fr) u.voice = fr;
    u.onstart = () => this.speaking.set(true);
    u.onend = () => this.speaking.set(false);
    u.onerror = () => this.speaking.set(false);
    this.speaking.set(true);
    synth.speak(u);
  }

  stopSpeaking() {
    if (this.canSpeak) window.speechSynthesis.cancel();
    this.speaking.set(false);
  }

  ngOnDestroy() {
    this.abort();
    this.stopSpeaking();
  }
}
