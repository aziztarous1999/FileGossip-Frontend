import { Component, OnInit } from '@angular/core';
import { ActiveToast, ToastrService } from 'ngx-toastr';
import { RagService } from '../../services/rag.service';
import { UploadsStoreService } from '../../services/uploads-store.service';

declare interface RouteInfo {
    path: string;
    title: string;
    icon: string;
    class: string;
}

const UPLOADS_KEY = 'rag_uploaded_files';

interface UploadedFile {
  name: string;
  size: number;
  type: string;
  lastModified: number;
  uploadedAtISO: string;
}

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.css']
})
export class SidebarComponent implements OnInit {
  uploadedFiles: UploadedFile[] = [];
  uploading = false;
  selectedFiles: FileList | null = null;


  constructor(private toastr: ToastrService, private ragService: RagService,
    private uploads: UploadsStoreService) { }

    // ---- LocalStorage (uploads) ----
    private loadUploadsFromStorage(): UploadedFile[] {
      try {
        const raw = localStorage.getItem(UPLOADS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as UploadedFile[];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }

  ngOnInit() {
    this.uploads.uploads$.subscribe(list => {
      this.uploadedFiles = list;
    });
  }
  isMobileMenu() {
      if ( window.innerWidth > 991) {
          return false;
      }
      return true;
  };

  private saveUploadsToStorage(files: UploadedFile[]): void {
    try {
      localStorage.setItem(UPLOADS_KEY, JSON.stringify(files));
    } catch {
      // ignore for now
    }
  }

  confirmAndDelete(file: UploadedFile): void {
      // local remove
      this.uploadedFiles = this.uploadedFiles.filter(
        f => !(f.name === file.name && f.size === file.size)
      );
      this.saveUploadsToStorage(this.uploadedFiles);
  
      // backend purge
      this.ragService.deleteSource(file.name).subscribe({
        next: (res) => {
          this.uploads.removeByNameSize(file.name, file.size);
          this.toastr.info(
            `<span class="now-ui-icons ui-1_bell-53"></span>Removed <b>${res.source}</b> — ${res.removed} chunks deleted.`,
            '',
            {
              timeOut: 8000,
              closeButton: true,
              enableHtml: true,
              toastClass: 'alert alert-dark alert-with-icon',
              positionClass: 'toast-top-center'
            }
          );
        },
        error: () => {
          this.toastr.error(
            `Backend delete failed for <b>${file.name}</b>.`,
            '',
            {
              timeOut: 8000,
              closeButton: true,
              enableHtml: true,
              toastClass: 'alert alert-danger alert-with-icon',
              positionClass: 'toast-top-center'
            }
          );
        }
    });
}

  // --- File upload ---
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
}