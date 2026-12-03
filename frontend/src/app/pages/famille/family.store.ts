import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { Child } from '../../core/models';

const SEL_KEY = 'nunya.selectedChild';

/** État partagé de l'espace famille : enfants et enfant sélectionné. */
@Injectable({ providedIn: 'root' })
export class FamilyStore {
  private readonly api = inject(ApiService);
  readonly children = signal<Child[]>([]);
  readonly loaded = signal(false);
  private readonly selectedId = signal<number | null>(null);
  readonly selected = computed(() => {
    const list = this.children();
    return list.find((c) => c.id === this.selectedId()) ?? list[0] ?? null;
  });

  load() {
    this.api.children().subscribe((list) => {
      this.children.set(list);
      this.loaded.set(true);
      if (this.selectedId() === null) {
        let saved: string | null = null;
        try { saved = sessionStorage.getItem(SEL_KEY); } catch { /* ignore */ }
        const id = saved ? Number(saved) : null;
        this.selectedId.set(list.some((c) => c.id === id) ? id : list[0]?.id ?? null);
      }
    });
  }

  select(id: number) {
    this.selectedId.set(id);
    try { sessionStorage.setItem(SEL_KEY, String(id)); } catch { /* ignore */ }
  }

  reset() {
    this.children.set([]);
    this.selectedId.set(null);
    this.loaded.set(false);
  }
}
