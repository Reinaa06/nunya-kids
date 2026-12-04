import { Pipe, PipeTransform } from '@angular/core';

/** « de » + prénom avec élision : d’Ama, d’Edem, de Kossi, du bébé à naître, de mon enfant. */
export function de(nom: string | null | undefined): string {
  const n = (nom ?? '').trim();
  if (!n) return 'de votre enfant';
  if (/^bébé à naître$/i.test(n)) return 'du bébé à naître';
  if (/^mon enfant$/i.test(n)) return 'de mon enfant';
  if (/^votre enfant$/i.test(n)) return 'de votre enfant';
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(n) ? `d’${n}` : `de ${n}`;
}

/** Accord simple : pluriel(2, 'étape réalisée', 'étapes réalisées') → « 2 étapes réalisées ». */
export function pluriel(n: number | null | undefined, singulier: string, plurielForme?: string): string {
  const v = n ?? 0;
  return `${v} ${v > 1 ? (plurielForme ?? singulier + 's') : singulier}`;
}

@Pipe({ name: 'de' })
export class DePipe implements PipeTransform {
  transform(nom: string | null | undefined): string { return de(nom); }
}

@Pipe({ name: 'pluriel' })
export class PlurielPipe implements PipeTransform {
  transform(n: number | null | undefined, singulier: string, plurielForme?: string): string { return pluriel(n, singulier, plurielForme); }
}

/** Enregistre des données dans un fichier sur l'appareil. */
export function downloadJson(name: string, data: unknown) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
