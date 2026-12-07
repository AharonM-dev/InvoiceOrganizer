import { Injectable, inject } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';

/** Payload of the server's `OcrFinished` hub message (see server OcrWorker). */
export interface OcrNotification {
  documentId: number;
  status: string;
  processingError?: string;
}

@Injectable({
  providedIn: 'root',
})
export class OcrNotificationService {
  private authService = inject(AuthService);

  private hubConnection: signalR.HubConnection | null = null;
  // Resolves once the current connection is started and joined to the user's group.
  private startPromise: Promise<void> | null = null;
  // Pending stop of the previous connection; a new one waits for it.
  private stopPromise: Promise<void> = Promise.resolve();

  private ocrResultSubject = new Subject<OcrNotification>();
  public ocrResult$ = this.ocrResultSubject.asObservable();

  /**
   * Opens the hub connection if none is open. Calling it again while a
   * connection exists returns the same promise, so at most one connection
   * is ever open.
   */
  public startConnection(): Promise<void> {
    if (this.hubConnection && this.startPromise) {
      return this.startPromise;
    }

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(`/hubs/ocr`, {
        accessTokenFactory: () => this.authService.getToken() ?? '',
      })
      .withAutomaticReconnect()
      .build();

    connection.on('OcrFinished', (data: OcrNotification) => {
      this.ocrResultSubject.next(data);
    });

    // Group membership is per connection id, and a reconnect gets a new id.
    connection.onreconnected(() => {
      connection.invoke('JoinUserGroup').catch((err) => {
        console.error('Failed to rejoin OCR notifications group:', err);
      });
    });

    // Fires when automatic reconnect gives up. Forget this connection so the
    // next startConnection() opens a fresh one instead of returning a stale promise.
    // An intentional stopConnection() has already cleared hubConnection.
    connection.onclose(() => {
      if (this.hubConnection === connection) {
        this.hubConnection = null;
        this.startPromise = null;
      }
    });

    this.hubConnection = connection;
    this.startPromise = this.stopPromise
      .then(() => connection.start())
      .then(() => connection.invoke('JoinUserGroup'))
      .catch((err) => {
        console.error('Error connecting to SignalR:', err);
        // Allow a later startConnection() to retry with a fresh connection.
        if (this.hubConnection === connection) {
          this.hubConnection = null;
          this.startPromise = null;
        }
        throw err;
      });

    return this.startPromise;
  }

  public stopConnection(): Promise<void> {
    const connection = this.hubConnection;
    if (!connection) {
      return this.stopPromise;
    }

    this.hubConnection = null;
    const started = this.startPromise ?? Promise.resolve();
    this.startPromise = null;

    // Wait for a start in flight to settle first: stopping mid-start rejects it.
    this.stopPromise = started
      .catch(() => undefined)
      .then(() => connection.stop())
      .catch(() => undefined);

    return this.stopPromise;
  }
}
