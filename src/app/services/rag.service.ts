import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { BehaviorSubject, Observable } from 'rxjs';

type Role = 'user' | 'assistant';

interface StoredChunk { id: string; text: string; source: string; score: number; }
interface Message {
  id: string; role: Role; content: string; timestampISO: string; chunks?: StoredChunk[];
}

const CHAT_HISTORY_KEY = 'rag_chat_history';

@Injectable({ providedIn: 'root' })
export class RagService {
  private readonly _uploadsChat$ = new BehaviorSubject<Message[]>(this.loadChat());
  readonly uploads$ = this._uploadsChat$.asObservable();

  snapshot(): Message[] {
    return this._uploadsChat$.value;
  }

  private apiBaseUrl = environment.apiBaseUrl;

  constructor(private http: HttpClient) {}

  indexText(text: string, source?: string) {
    return this.http.post<{ inserted: number }>(`${this.apiBaseUrl}/api/docs`, { text, source });
  }

  private loadChat(): Message[] {
    try {
      const raw = localStorage.getItem(CHAT_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  removeChat(): void {
    const next = [];
    this._uploadsChat$.next(next);
    this.save(next);
  }

  chat(question: string) {
    return this.http.post<{
      answer: string;
      chunks: { id: string; text: string; score: number; source: string }[];
    }>(`${this.apiBaseUrl}/api/chat`, { question, topK: 5 });
  }

  deleteSource(source: string): Observable<{ removed: number; remaining: number; source: string }> {
    const encoded = encodeURIComponent(source);
    return this.http.delete<{ removed: number; remaining: number; source: string }>(`${this.apiBaseUrl}/api/docs/${encoded}`);
  }

  private save(list: Message[]): void {
    try {
      localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(list));
    } catch {
      // Why: quota/private mode; keep in-memory state
    }
  }
}
