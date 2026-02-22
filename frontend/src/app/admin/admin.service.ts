import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { timeout } from 'rxjs/operators';
import { API_ENDPOINTS } from '../core/api-endpoints';

export interface DocumentInfo {
    sourceFile: string;
    recordsInScan: number;
}

export interface DocumentsResponse {
    documents: DocumentInfo[];
    scannedRecords: number;
    pagesScanned: number;
    nextPaginationToken?: string;
    namespace: string;
    note?: string;
}

export interface UploadResponse {
    success?: boolean;
    files?: Array<{ sourceFile: string; path: string; chunks?: number; records?: number }>;
    status?: string;
    mode?: string;
    message?: string;
    jobId?: string;
    file?: string;
    path?: string;
    chunks?: number;
    records?: number;
}

export interface IngestionJob {
    id: string;
    status: 'queued' | 'processing' | 'done' | 'failed';
    file: string;
    path: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    stats: { chunks: number; records: number } | null;
    error: string | null;
}

export interface DeleteResponse {
    success: boolean;
    deleted: string;
    sourceFile: string;
    namespace: string | null;
}

@Injectable({
    providedIn: 'root'
})
export class AdminService {
    private readonly apiUrl = API_ENDPOINTS.adminBaseUrl;

    constructor(private http: HttpClient) { }

    /** Upload a PDF file (async mode — returns jobId for polling) */
    uploadPdf(file: File): Observable<UploadResponse> {
        const formData = new FormData();
        formData.append('file', file, file.name);
        formData.append('uploadPDF', file, file.name);

        return this.http.post<UploadResponse>(`${this.apiUrl}/save-pdf`, formData).pipe(
            catchError(() => this.http.post<UploadResponse>(`${this.apiUrl}/upload`, formData))
        );
    }

    /** Get status of an ingestion job */
    getJobStatus(jobId: string): Observable<IngestionJob> {
        return this.http.get<IngestionJob>(`${this.apiUrl}/jobs/${jobId}`);
    }

    /** List documents using /api/admin/documents?scanAll=...&scanPages=... */
    listDocuments(scanAll = false, scanPages = 5): Observable<DocumentsResponse> {
        const safeScanPages = Number.isFinite(scanPages)
            ? Math.max(1, Math.min(500, Math.trunc(scanPages)))
            : 5;
        return this.http.get<DocumentsResponse>(
            `${this.apiUrl}/documents?scanAll=${scanAll}&scanPages=${safeScanPages}`
        ).pipe(timeout(60000));
    }

    /** Delete a document by sourceFile name */
    deleteDocument(sourceFile: string): Observable<DeleteResponse> {
        return this.http.delete<DeleteResponse>(
            `${this.apiUrl}/documents?sourceFile=${encodeURIComponent(sourceFile)}&confirm=true`
        );
    }
}
