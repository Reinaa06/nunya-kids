import { signal } from '@angular/core';

/** Lettres propres à chaque langue, proposées en boutons au-dessus du clavier. */
export const LANGS: Record<string, { label: string; code: string; letters: string[] }> = {
  EWE: { label: 'éwé', code: 'ee', letters: ['ɖ', 'ɛ', 'ƒ', 'ɣ', 'ŋ', 'ɔ', 'ʋ'] },
  KBP: { label: 'kabyè', code: 'kbp', letters: ['ɖ', 'ɛ', 'ɣ', 'ɩ', 'ñ', 'ŋ', 'ɔ', 'ʊ'] },
};
export const MAX_SECONDS = 30;
/** Formats lus par le plus de téléphones d'abord. */
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'];
/** Certains téléphones n'indiquent pas le type d'un fichier audio (notes vocales WhatsApp). */
const TYPES: Record<string, string> = { opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav', webm: 'audio/webm' };
export const MIC_BLOCKED = "Le micro est bloqué. Autorisez-le dans votre navigateur (icône à gauche de l'adresse), ou choisissez un audio du téléphone.";

/** Insère une lettre spéciale à la place du curseur. */
export function insertLetter(box: HTMLTextAreaElement | HTMLInputElement, letter: string): string {
  box.setRangeText(letter, box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length, 'end');
  box.focus();
  return box.value;
}

/** Enregistre la voix au micro (30 secondes au plus) ou lit un audio choisi sur le téléphone ; rend une « data URL ». */
export class SoundRecorder {
  static readonly supported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  readonly recording = signal(false);
  private recorder: MediaRecorder | null = null;
  private timer = 0;
  private closed = false;

  constructor(private readonly done: (sound: string) => void) {}

  /** Démarre ou arrête. Rend un message d'erreur, ou une chaîne vide. */
  async toggle(): Promise<string> {
    if (this.recorder) { this.recorder.stop(); return ''; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return MIC_BLOCKED; }
    const stopMic = () => stream.getTracks().forEach((t) => t.stop());
    if (this.closed || this.recorder) { stopMic(); return ''; }
    const recorder = new MediaRecorder(stream, { mimeType: FORMATS.find((f) => MediaRecorder.isTypeSupported(f)), audioBitsPerSecond: 32000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => {
      clearTimeout(this.timer);
      stopMic();
      this.recorder = null;
      this.recording.set(false);
      if (!this.closed) this.read(new Blob(parts, { type: recorder.mimeType }));
    };
    this.recorder = recorder;
    recorder.start();
    this.recording.set(true);
    this.timer = window.setTimeout(() => recorder.stop(), MAX_SECONDS * 1000);
    return '';
  }

  /** Fichier choisi par le champ « Choisir un audio du téléphone ». */
  pick(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const type = TYPES[file.name.split('.').pop()!.toLowerCase()] ?? file.type;
    this.read(new Blob([file], { type }));
  }

  private read(sound: Blob) {
    const reader = new FileReader();
    reader.onload = () => { if (!this.closed) this.done(reader.result as string); };
    reader.readAsDataURL(sound);
  }

  close() { this.closed = true; this.recorder?.stop(); }
}
