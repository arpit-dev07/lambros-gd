import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_ENDPOINTS } from '../core/api-endpoints';

export interface ChatResponse {
    answer: string;
    sources?: string[] | string;
}

@Injectable({
    providedIn: 'root'
})
export class ChatService {
  private readonly sessionId = 'default-session';
  private readonly webhookUrl = API_ENDPOINTS.chatWebhookUrl;

    constructor(private http: HttpClient) { }

  askQuestion(question: string): Observable<ChatResponse> {
    const payload = {
      question,
      sessionId: this.sessionId
    };
    return this.http.post<ChatResponse>(this.webhookUrl, payload);
  }
}
