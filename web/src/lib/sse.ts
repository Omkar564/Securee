import { useEffect, useState, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export interface SSEEvent {
  type?: string;
  topic?: string;
  subject?: string;
  body?: string;
  transferId?: string;
  status?: string;
  payload?: any;
  timestamp?: string;
}

export function useSSE() {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [lastEvent, setLastEvent] = useState<SSEEvent | null>(null);
  const queryClient = useQueryClient();
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    if (!token) {
      setIsConnected(false);
      return;
    }

    const url = `/api/events?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    eventSourceRef.current = es;

    es.onopen = () => {
      setIsConnected(true);
    };

    es.onerror = () => {
      setIsConnected(false);
    };

    es.onmessage = (e) => {
      try {
        const data: SSEEvent = JSON.parse(e.data);
        setLastEvent(data);

        const topic = data.topic || data.type || '';
        if (topic.startsWith('transfer.') || topic.startsWith('reversal.') || topic === 'OUTBOX_EVENT') {
          queryClient.invalidateQueries({ queryKey: ['accounts'] });
          queryClient.invalidateQueries({ queryKey: ['transfers'] });
          queryClient.invalidateQueries({ queryKey: ['notifications'] });
          queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
          queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
          queryClient.invalidateQueries({ queryKey: ['spending-7d'] });
          queryClient.invalidateQueries({ queryKey: ['kpis'] });
        } else if (topic.startsWith('kyc.') || topic.startsWith('account.')) {
          queryClient.invalidateQueries({ queryKey: ['accounts'] });
          queryClient.invalidateQueries({ queryKey: ['me'] });
        } else if (topic.startsWith('reconciliation.')) {
          queryClient.invalidateQueries({ queryKey: ['reconciliation-runs'] });
          queryClient.invalidateQueries({ queryKey: ['reconciliation-exceptions'] });
        }
      } catch {
        // Ignore heartbeat
      }
    };

    return () => {
      es.close();
      setIsConnected(false);
    };
  }, [queryClient]);

  return { isConnected, lastEvent };
}
