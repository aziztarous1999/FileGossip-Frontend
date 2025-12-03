// src/app/services/uploads-store.service.ts
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface UploadedFile {
  name: string;
  size: number;
  type: string;
  lastModified: number;
  uploadedAtISO: string;
}

const UPLOADS_KEY = 'rag_uploaded_files';

@Injectable({ providedIn: 'root' })
export class UploadsStoreService {
  private readonly _uploads$ = new BehaviorSubject<UploadedFile[]>(this.load());
  readonly uploads$ = this._uploads$.asObservable();

  snapshot(): UploadedFile[] {
    return this._uploads$.value;
  }

  addFromFile(file: File): void {
    const list = this._uploads$.value.slice();
    const key = `${file.name}::${file.size}`;
    const exists = list.some(f => `${f.name}::${f.size}` === key);
    if (exists) return; // avoid duplicates

    const entry: UploadedFile = {
      name: file.name,
      size: file.size,
      type: file.type || 'text/plain',
      lastModified: file.lastModified || Date.now(),
      uploadedAtISO: new Date().toISOString()
    };

    const next = [...list, entry];
    this._uploads$.next(next);
    this.save(next);
  }

  removeByNameSize(name: string, size: number): void {
    const next = this._uploads$.value.filter(f => !(f.name === name && f.size === size));
    this._uploads$.next(next);
    this.save(next);
  }

  private load(): UploadedFile[] {
    try {
      const raw = localStorage.getItem(UPLOADS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private save(list: UploadedFile[]): void {
    try {
      localStorage.setItem(UPLOADS_KEY, JSON.stringify(list));
    } catch {
      // Why: quota/private mode; keep in-memory state
    }
  }
}
