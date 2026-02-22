import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ChatService, ChatResponse } from './chat.service';

export interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
  isStreaming?: boolean;
}

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.scss']
})
export class ChatComponent implements OnInit, OnDestroy {
  @ViewChild('chatContainer') chatContainerRef?: ElementRef<HTMLDivElement>;
  messages: ChatMessage[] = [];
  userInput = '';
  isLoading = false;
  private streamTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private chatService: ChatService) { }

  ngOnInit(): void {
    this.scrollToBottom();
  }

  ngOnDestroy(): void {
    this.stopStreaming();
  }

  sendMessage(): void {
    const text = this.userInput.trim();
    if (!text || this.isLoading) return;

    this.messages.push({ role: 'user', text });
    this.userInput = '';
    this.isLoading = true;
    this.scrollToBottom();

    const aiMessage: ChatMessage = { role: 'ai', text: '', isStreaming: true };
    this.messages.push(aiMessage);
    this.scrollToBottom();

    this.chatService.askQuestion(text).subscribe({
      next: (response: ChatResponse) => {
        this.streamAIMessage(response.answer, aiMessage);
      },
      error: (err: HttpErrorResponse) => {
        aiMessage.isStreaming = false;
        aiMessage.text = this.getErrorMessage(err);
        this.isLoading = false;
        this.scrollToBottom();
      }
    });
  }

  private scrollToBottom(): void {
    requestAnimationFrame(() => {
      const container = this.chatContainerRef?.nativeElement;
      if (!container) return;
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    });
  }

  private streamAIMessage(fullText: string, targetMessage: ChatMessage): void {
    this.stopStreaming();

    const text = (fullText || '').trim();
    if (!text) {
      targetMessage.isStreaming = false;
      targetMessage.text = 'No response from backend.';
      this.isLoading = false;
      return;
    }

    const chunkSize = text.length > 1200 ? 24 : text.length > 700 ? 14 : 8;
    let index = 0;
    let tick = 0;

    this.streamTimer = setInterval(() => {
      index = Math.min(index + chunkSize, text.length);
      targetMessage.text = this.normalizeAIText(text.slice(0, index));
      tick += 1;

      if (tick % 2 === 0) {
        this.scrollToBottom();
      }

      if (index >= text.length) {
        targetMessage.isStreaming = false;
        this.stopStreaming();
        this.isLoading = false;
        this.scrollToBottom();
      }
    }, 24);
  }

  private stopStreaming(): void {
    if (this.streamTimer) {
      clearInterval(this.streamTimer);
      this.streamTimer = null;
    }
  }

  private normalizeAIText(text: string): string {
    return (text || '')
      .replace(/\r/g, '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/`{1,3}/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private getErrorMessage(err: HttpErrorResponse): string {
    if (err.status === 0) {
      return 'Could not reach n8n webhooks. Restart ng serve and ensure either workflow is Active (/webhook/chat) or Test mode is listening (/webhook-test/chat).';
    }

    if (err.status === 404) {
      return 'Webhook-test route not found. Open the n8n workflow and click "Listen for Test Event", then retry.';
    }

    const backendError = typeof err.error?.error === 'string'
      ? err.error.error
      : typeof err.error?.message === 'string'
        ? err.error.message
        : '';

    if (backendError) {
      return `Request failed (${err.status}): ${backendError}`;
    }

    return `Request failed (${err.status}${err.statusText ? ` ${err.statusText}` : ''}).`;
  }
}
