import { Component, OnInit } from '@angular/core';
import { RagService } from '../services/rag.service';
import { ToastrService } from 'ngx-toastr';
import { UploadsStoreService, UploadedFile } from '../services/uploads-store.service';

type Role = 'user' | 'assistant';

interface StoredChunk { id: string; text: string; source: string; score: number; }
interface Message {
  id: string; role: Role; content: string; timestampISO: string; chunks?: StoredChunk[];
}

const CHAT_HISTORY_KEY = 'rag_chat_history';

@Component({
  selector: 'app-rag-chat',
  templateUrl: './rag-chat.component.html',
  styleUrls: ['./rag-chat.component.css']
})
export class RagChatComponent implements OnInit {
  question = '';
  loading = false;

  selectedFiles: FileList | null = null;
  uploading = false;

  history: Message[] = [];
  uploadedFiles: UploadedFile[] = []; // optional display

  constructor(
    private ragService: RagService,
    private toastr: ToastrService,
    private uploads: UploadsStoreService
  ) {}

  ngOnInit(): void {
    this.ragService.uploads$.subscribe(history => this.history = history);
    this.uploads.uploads$.subscribe(list => this.uploadedFiles = list);
  }

  // ---- Chat history persistence ----
  private loadHistoryFromStorage(): Message[] {
    try {
      const raw = localStorage.getItem(CHAT_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Message[];
      if (!Array.isArray(parsed)) return [];
      return parsed.map(m => ({
        id: typeof m.id === 'string' ? m.id : this.makeId(),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: typeof m.content === 'string' ? m.content : '',
        timestampISO: typeof m.timestampISO === 'string' ? m.timestampISO : new Date().toISOString(),
        chunks: Array.isArray(m.chunks) ? m.chunks : undefined
      }));
    } catch { return []; }
  }

  private saveHistoryToStorage(history: Message[]): void {
    try { localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(history)); } catch {}
  }

  private appendMessage(msg: Message): void {
    this.history = [...this.history, msg];
    this.saveHistoryToStorage(this.history);
  }

  private makeId(): string { return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
  trackByMsg = (_: number, m: Message) => m.id;

  // ---- File upload (PDF/TXT only; PDFs are converted to .txt) ----
  onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    this.selectedFiles = input.files;
  }

  private isAllowedFile(file: File): boolean {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    return ext === 'pdf' || ext === 'txt' || type === 'application/pdf' || type === 'text/plain';
  }

  private async extractTextFromTxt(file: File): Promise<string> {
    return await file.text();
  }

  private async extractTextFromPdf(file: File): Promise<string> {
    const arrayBuffer = await file.arrayBuffer();
  
    // 👇 Legacy build avoids Promise.withResolvers usage
    const pdfjs = await import('pdfjs-dist/build/pdf');
    const pdfjsWorker = await import('pdfjs-dist/build/pdf.worker.entry');
    
    pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorker;
  
    // Don't touch GlobalWorkerOptions; just disable worker.
    const loadingTask = pdfjs.getDocument({
      data: arrayBuffer,
      disableWorker: true,
      useWorkerFetch: false,
      isEvalSupported: true
    });
  
    const pdf = await loadingTask.promise;
  
    let text = '';
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      text += content.items.map((it: any) => it?.str ?? '').join(' ').replace('.','.\n') + '\n';
      console.log("text:",text);
      console.log("text.trim():",text.trim());
    }
    return text.trim();
  }

  upload() {
    if (!this.selectedFiles?.length) return;
    const file = this.selectedFiles[0];

    // enforce file type
    if (!this.isAllowedFile(file)) {
      this.toastr.error(
        '<b>Unsupported file</b> — only .pdf or .txt are allowed.',
        '',
        { timeOut: 5000, closeButton: true, enableHtml: true, toastClass: 'alert alert-danger alert-with-icon', positionClass: 'toast-top-center' }
      );
      this.selectedFiles = null;
      return;
    }

    this.uploading = true;

    const readAndIndex = async () => {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isPdf = ext === 'pdf' || (file.type || '').toLowerCase() === 'application/pdf';

      const text = isPdf ? await this.extractTextFromPdf(file) : await this.extractTextFromTxt(file);
      if (!text || !text.trim()) {
        throw new Error('No extractable text found.');
      }

      const sourceName = isPdf ? file.name.replace(/\.pdf$/i, '.txt') : file.name;

      return new Promise<void>((resolve, reject) => {
        this.ragService.indexText(text, sourceName).subscribe({
          next: () => resolve(),
          error: reject
        });
      }).then(() => {
        // persist uploaded file as .txt when pdf
        const stored = isPdf
          ? new File([text], sourceName, { type: 'text/plain' })
          : file;
        this.uploads.addFromFile(stored);
      });
    };

    readAndIndex()
      .then(() => {
        this.toastr.info(
          `<span class="now-ui-icons ui-1_bell-53"></span><b>${file.name}</b> uploaded & indexed${/\.pdf$/i.test(file.name) ? ' (converted to .txt)' : ''}.`,
          '',
          { timeOut: 8000, closeButton: true, enableHtml: true, toastClass: 'alert alert-dark alert-with-icon', positionClass: 'toast-top-center' }
        );
        this.uploading = false;
        this.selectedFiles = null;
      })
      .catch((err) => {
        this.toastr.error(
          `<b>Upload/index failed</b>: ${err?.message || 'unknown error'}`,
          '',
          { timeOut: 8000, closeButton: true, enableHtml: true, toastClass: 'alert alert-danger alert-with-icon', positionClass: 'toast-top-center' }
        );
        this.uploading = false;
        this.selectedFiles = null;
      });
  }

  // ---- Chat ----
  ask() {
    const q = this.question.trim();
    if (!q) return;

    this.loading = true;
    const userMsg: Message = { id: this.makeId(), role: 'user', content: q, timestampISO: new Date().toISOString() };
    this.appendMessage(userMsg);

    this.ragService.chat(q).subscribe({
      next: (res) => {
        const assistantMsg: Message = {
          id: this.makeId(),
          role: 'assistant',
          content: res.answer || '',
          timestampISO: new Date().toISOString(),
          chunks: Array.isArray(res.chunks) ? res.chunks : undefined
        };
        this.appendMessage(assistantMsg);
        this.loading = false;
        this.question = '';
      },
      error: () => {
        const assistantMsg: Message = {
          id: this.makeId(),
          role: 'assistant',
          content: 'No answer available due to lack of related reference or an error.',
          timestampISO: new Date().toISOString()
        };
        this.appendMessage(assistantMsg);
        this.loading = false;
      }
    });
  }
}