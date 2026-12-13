import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { TableSkeleton } from '../../components/Skeleton';
import { Bell, CheckCheck, Check, Inbox } from 'lucide-react';

export const CustomerNotifications: React.FC = () => {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications-page', unreadOnly],
    queryFn: () => api.get(`/api/events/notifications?limit=50&unreadOnly=${unreadOnly}`),
    refetchInterval: 8000,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => api.patch(`/api/events/notifications/${id}/read`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () => api.patch('/api/events/notifications/read-all'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
      addToast('success', 'All notifications marked as read');
    },
  });

  const notifications: any[] = data?.data?.notifications || [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Bell className="w-6 h-6 text-indigo-600" />
            Outbox-Delivered Notifications
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Every state change writes atomically to <code className="text-indigo-600">outbox_events</code> and relays here
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={unreadOnly ? 'primary' : 'outline'}
            onClick={() => setUnreadOnly(!unreadOnly)}
          >
            {unreadOnly ? 'Showing Unread' : 'Unread Only'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => markAllRead.mutate()}
            loading={markAllRead.isPending}
            icon={<CheckCheck className="w-4 h-4" />}
          >
            Mark All Read
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Inbox ({notifications.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={5} cols={3} />
          ) : notifications.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-400">No notifications to display.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n: any) => (
                <div
                  key={n.id}
                  className={`p-4 flex items-start justify-between gap-4 ${
                    !n.read ? 'bg-indigo-50/30 dark:bg-indigo-950/20' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {n.subject}
                      </span>
                      <Badge variant={n.read ? 'neutral' : 'primary'}>{n.channel}</Badge>
                      {!n.read && <span className="w-2 h-2 rounded-full bg-indigo-600" />}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{n.body}</p>
                    <span className="text-[11px] font-mono text-slate-400 block">
                      {new Date(n.created_at).toLocaleString()}
                    </span>
                  </div>

                  {!n.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => markRead.mutate(n.id)}
                      icon={<Check className="w-3.5 h-3.5" />}
                    >
                      Read
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
