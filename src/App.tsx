import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookHeart, Compass, Heart, MessageCircleHeart, Sparkles, Trophy, User } from 'lucide-react';
import { TRANSLATIONS } from './shared/i18n';
import type {
  AppLanguage,
  ArenaMatchClientView,
  CanvasStroke,
  ChatMessage,
  ChatRoomSummary,
  CoupleInfo,
  HeartSyncClientView,
  LighthouseClientView,
  LoveNotesClientView,
  MemoryItem,
  NavTab,
  QuickChoiceClientView,
  SweetSanctuaryOverview,
  ThemeMode,
  TruthOrDareClientView,
  UserProfile,
  VoiceCallRoomState,
} from './shared/types';
import { apiFetch, playSoftTone, resolveWsUrl, setAuthToken } from './utils/api';
import { AmbientBackdrop, FloatingHeartsLayer, TwinlightLogo, type FloatingHeartItem } from './components/AmbientBackdrop';
import { ArenaView } from './components/ArenaView';
import { AuthView, PairingView } from './components/AuthView';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { MemoriesView } from './components/MemoriesView';
import { MeView } from './components/MeView';
import { ActiveCallBar, IncomingCallBanner, ProfileViewerModal } from './components/Overlays';
import { PlayView } from './components/PlayView';
import { UsView } from './components/UsView';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [couple, setCouple] = useState<CoupleInfo | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [rooms, setRooms] = useState<ChatRoomSummary[]>([]);
  const [activeTab, setActiveTab] = useState<NavTab>('play');
  const [pendingChatRoomId, setPendingChatRoomId] = useState<string | null>(null);
  const [pendingChatDraft, setPendingChatDraft] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [language, setLanguage] = useState<AppLanguage>('en');
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(null);
  const [hearts, setHearts] = useState<FloatingHeartItem[]>([]);
  const [toast, setToast] = useState<{ title: string; body: string; tab?: NavTab; roomId?: string } | null>(null);

  // Real-time WebSocket synced slices
  const [wsTick, setWsTick] = useState(0);
  const [wsLighthouse, setWsLighthouse] = useState<LighthouseClientView | null>(null);
  const [wsDuo, setWsDuo] = useState<{
    truthOrDare: TruthOrDareClientView | null;
    heartSync: HeartSyncClientView | null;
    loveNotes: LoveNotesClientView | null;
  } | null>(null);
  const [wsSweet, setWsSweet] = useState<SweetSanctuaryOverview | null>(null);
  const [wsQuickGames, setWsQuickGames] = useState<{
    thisOrThat: QuickChoiceClientView | null;
    wouldYouRather: QuickChoiceClientView | null;
  } | null>(null);
  const [canvasStrokes, setCanvasStrokes] = useState<CanvasStroke[]>([]);
  const [wsArena, setWsArena] = useState<ArenaMatchClientView | null>(null);
  const [wsIncomingMsg, setWsIncomingMsg] = useState<ChatMessage | null>(null);
  const [wsUpdatedMsg, setWsUpdatedMsg] = useState<ChatMessage | null>(null);
  const [wsMemory, setWsMemory] = useState<MemoryItem | null>(null);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, string[]>>({});

  // Voice Call state (WebRTC + Heartbeat)
  const [activeCall, setActiveCall] = useState<VoiceCallRoomState | null>(null);
  const [incomingCall, setIncomingCall] = useState<VoiceCallRoomState | null>(null);
  const [callMuted, setCallMuted] = useState(false);
  const [callReconnecting, setCallReconnecting] = useState(false);

  // PWA install prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeTabRef = useRef<NavTab>(activeTab);
  activeTabRef.current = activeTab;

  const t = TRANSLATIONS[language];

  // Apply light/dark class cleanly to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Register Service Worker & PWA install prompt
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data?.type === 'twinlight:navigate') {
          if (ev.data.tab) setActiveTab(ev.data.tab);
          if (ev.data.roomId) setPendingChatRoomId(ev.data.roomId);
        }
      });
    }
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, []);

  const spawnHearts = useCallback(() => {
    const palette = ['#ff7aa8', '#ffd37a', '#ff9ec1', '#8cf5d2'];
    const batch: FloatingHeartItem[] = Array.from({ length: 12 }).map((_, i) => ({
      id: `h-${Date.now()}-${i}-${Math.random()}`,
      leftPct: 12 + Math.random() * 76,
      size: 16 + Math.round(Math.random() * 14),
      color: palette[i % palette.length],
      driftX: Math.round((Math.random() - 0.5) * 70),
    }));
    setHearts((prev) => [...prev.slice(-24), ...batch]);
    window.setTimeout(() => {
      const ids = new Set(batch.map((b) => b.id));
      setHearts((prev) => prev.filter((x) => !ids.has(x.id)));
    }, 3600);
  }, []);

  const showHeadsUp = useCallback(
    (title: string, body: string, tab?: NavTab, roomId?: string) => {
      setToast({ title, body, tab, roomId });
      window.setTimeout(() => {
        setToast((curr) => (curr?.title === title && curr?.body === body ? null : curr));
      }, 4600);
    },
    []
  );

  const refreshBootstrap = useCallback(async () => {
    const data = await apiFetch<{
      authenticated: boolean;
      user?: UserProfile;
      couple?: CoupleInfo | null;
      rooms?: ChatRoomSummary[];
      activeCalls?: VoiceCallRoomState[];
    }>('/api/auth/me');
    if (data.authenticated && data.user) {
      setUser(data.user);
      setCouple(data.couple ?? null);
      setRooms(data.rooms ?? []);
      const ringing = (data.activeCalls ?? []).find(
        (c) => c.ringingTargetUserId === data.user!.id
      );
      if (ringing) setIncomingCall(ringing);
    } else {
      setUser(null);
      setCouple(null);
      setRooms([]);
    }
  }, []);

  const refreshRooms = useCallback(async () => {
    try {
      const res = await apiFetch<{ rooms: ChatRoomSummary[] }>('/api/chat/rooms');
      setRooms(res.rooms);
    } catch {
      // Ignore transient errors
    }
  }, []);

  // Boot session check (+ ?autostart=1 support for immediate paired preview)
  useEffect(() => {
    const init = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab') as NavTab | null;
        if (tabParam && ['play', 'arena', 'chat', 'us', 'memories', 'me'].includes(tabParam)) {
          setActiveTab(tabParam);
        }
        const roomParam = params.get('room');
        if (roomParam) setPendingChatRoomId(roomParam);

        const me = await apiFetch<{
          authenticated: boolean;
          user?: UserProfile;
          couple?: CoupleInfo | null;
          rooms?: ChatRoomSummary[];
        }>('/api/auth/me');

        if (me.authenticated && me.user) {
          setUser(me.user);
          setCouple(me.couple ?? null);
          setRooms(me.rooms ?? []);
        } else if (params.get('autostart') === '1') {
          const demo = await apiFetch<{
            token?: string;
            user: UserProfile;
            couple: CoupleInfo | null;
            rooms?: ChatRoomSummary[];
          }>('/api/auth/demo', {
            method: 'POST',
            body: JSON.stringify({ username: 'maya_lin' }),
          });
          if (demo.token) setAuthToken(demo.token);
          setUser(demo.user);
          setCouple(demo.couple ?? null);
          setRooms(demo.rooms ?? []);
        }
      } catch {
        // Stay on auth view
      } finally {
        setBooting(false);
      }
    };
    init();
  }, []);

  // Update browser tab title with total unread message count (B7 + B11)
  const totalUnread = rooms.reduce((acc, r) => acc + (r.muted ? 0 : r.unreadCount), 0);
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) Twinlight` : 'Twinlight — Together Across Any Distance';
  }, [totalUnread]);

  // Real-time WebSocket connection with automatic reconnect (C2)
  useEffect(() => {
    if (!user) return;
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = async () => {
      let ticket = '';
      try {
        const res = await apiFetch<{ ticket: string }>('/api/auth/ws-ticket', { method: 'POST' });
        ticket = res.ticket;
      } catch {
        if (!closed) {
          reconnectTimer = window.setTimeout(() => {
            void connect();
          }, 2500);
        }
        return;
      }
      if (closed) return;
      const ws = new WebSocket(resolveWsUrl(ticket));
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const { event, payload } = JSON.parse(ev.data);
          switch (event) {
            case 'couple:paired':
              setCouple(payload.couple ?? null);
              setRooms(payload.rooms ?? []);
              spawnHearts();
              break;
            case 'couple:updated':
              setCouple(payload);
              break;
            case 'profile:partnerUpdated':
              setCouple((c) => (c ? { ...c, partner: payload } : c));
              break;
            case 'presence:update':
              setCouple((c) =>
                c && c.partner && c.partner.id === payload.userId
                  ? { ...c, partner: { ...c.partner, online: payload.online, lastSeenAt: payload.lastSeenAt } }
                  : c
              );
              break;
            case 'lighthouse:update':
              setWsLighthouse(payload);
              break;
            case 'duo:update':
              setWsDuo(payload);
              break;
            case 'sweet:update':
              setWsSweet(payload);
              break;
            case 'sweet:games':
              setWsQuickGames(payload);
              break;
            case 'canvas:stroke': {
              const incoming = payload as CanvasStroke;
              setCanvasStrokes((prev) =>
                prev.some((s) => s.id === incoming.id) ? prev : [...prev, incoming]
              );
              break;
            }
            case 'canvas:replace':
              if (Array.isArray(payload)) {
                setCanvasStrokes(payload as CanvasStroke[]);
              }
              break;
            case 'arena:update':
              setWsArena(payload);
              break;
            case 'memory:created':
              setWsMemory(payload);
              break;
            case 'love:pulse':
              spawnHearts();
              playSoftTone('chime');
              if (payload.fromName && payload.fromName !== user.displayName) {
                showHeadsUp('Love sent', `${payload.fromName} sent floating hearts your way.`);
              }
              break;
            case 'nudge':
              showHeadsUp(payload.title, payload.body, payload.tab);
              break;
            case 'chat:message': {
              const msg = payload as ChatMessage;
              setWsIncomingMsg(msg);
              refreshRooms();
              if (msg.senderId !== user.id && msg.senderId !== 'system' && activeTabRef.current !== 'chat') {
                showHeadsUp(msg.senderName, msg.text || 'Sent media', 'chat', msg.roomId);
              }
              break;
            }
            case 'chat:update':
              setWsUpdatedMsg(payload as ChatMessage);
              break;
            case 'chat:typing': {
              const { roomId, displayName, isTyping } = payload as {
                roomId: string;
                displayName: string;
                isTyping: boolean;
              };
              setTypingByRoom((prev) => {
                const curr = prev[roomId] ?? [];
                const next = isTyping
                  ? curr.includes(displayName)
                    ? curr
                    : [...curr, displayName]
                  : curr.filter((n) => n !== displayName);
                return { ...prev, [roomId]: next };
              });
              break;
            }
            case 'call:state': {
              const call = payload as VoiceCallRoomState;
              const amIn = call.participants.some((p) => p.userId === user.id);
              if (amIn) {
                setActiveCall(call);
                setIncomingCall(null);
              } else if (call.ringingTargetUserId === user.id) {
                setIncomingCall(call);
                playSoftTone('ring');
              }
              refreshRooms();
              break;
            }
            case 'call:ended':
              setActiveCall((curr) => (curr?.roomId === payload.roomId ? null : curr));
              setIncomingCall((curr) => (curr?.roomId === payload.roomId ? null : curr));
              refreshRooms();
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!closed) {
          setCallReconnecting(Boolean(activeCall));
          reconnectTimer = window.setTimeout(() => {
            setWsTick((n) => n + 1);
            setCallReconnecting(false);
            connect();
          }, 2500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user?.id]);

  // Call heartbeat + microphone speaking indicator (C1 + B10)
  useEffect(() => {
    if (!activeCall) return;
    let speaking = false;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    if (localStreamRef.current) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(localStreamRef.current);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const sample = () => {
            analyser.getByteFrequencyData(bins);
            const avg = bins.reduce((a, b) => a + b, 0) / bins.length;
            speaking = avg > 16;
            rafId = requestAnimationFrame(sample);
          };
          rafId = requestAnimationFrame(sample);
        }
      } catch {
        // Fallback when mic analyser is unavailable
      }
    }

    const hb = window.setInterval(() => {
      apiFetch<{ call: VoiceCallRoomState | null }>(
        `/api/calls/${encodeURIComponent(activeCall.roomId)}/heartbeat`,
        {
          method: 'POST',
          body: JSON.stringify({ muted: callMuted, speaking: !callMuted && speaking }),
        }
      )
        .then((res) => {
          if (res.call) setActiveCall(res.call);
        })
        .catch(() => {});
    }, 3500);

    return () => {
      window.clearInterval(hb);
      if (rafId) cancelAnimationFrame(rafId);
      audioCtx?.close().catch(() => {});
    };
  }, [activeCall?.callId, callMuted]);

  const handleStartOrJoinCall = async (roomId: string) => {
    try {
      // Request mic gracefully; still join call room cleanly if browser lacks a mic device
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        localStreamRef.current = stream;
      } catch {
        localStreamRef.current = null;
      }
      const res = await apiFetch<{ call: VoiceCallRoomState }>(
        `/api/calls/${encodeURIComponent(roomId)}/join`,
        { method: 'POST' }
      );
      setActiveCall(res.call);
      setIncomingCall(null);
      setCallMuted(false);
      await refreshRooms();
    } catch (err) {
      showHeadsUp('Call notice', (err as Error).message);
    }
  };

  const handleLeaveCall = async () => {
    if (!activeCall) return;
    const rid = activeCall.roomId;
    localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    localStreamRef.current = null;
    setActiveCall(null);
    await apiFetch(`/api/calls/${encodeURIComponent(rid)}/leave`, { method: 'POST' }).catch(() => {});
    await refreshRooms();
  };

  const handleToggleCallMute = () => {
    setCallMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks().forEach((tr) => {
        tr.enabled = !next;
      });
      return next;
    });
  };

  const handleSendLove = async () => {
    spawnHearts();
    playSoftTone('chime');
    await apiFetch('/api/play/send-love', { method: 'POST' }).catch(() => {});
  };

  const handleSignOut = async () => {
    if (activeCall) await handleLeaveCall();
    await apiFetch('/api/auth/signout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setCouple(null);
    setRooms([]);
    setRecoveryCode(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/login');
    }
  };

  const handleSendTyping = (roomId: string, isTyping: boolean) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', roomId, isTyping }));
    }
  };

  const handleSendDraftToChat = useCallback((draft: string) => {
    const coupleRoom = rooms.find((r) => r.type === 'couple');
    if (coupleRoom) setPendingChatRoomId(coupleRoom.id);
    setPendingChatDraft(draft);
    setActiveTab('chat');
  }, [rooms]);

  const handleConsumeDraft = useCallback(() => {
    setPendingChatDraft(null);
  }, []);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'play', label: t.nav.play, icon: Compass },
    { id: 'arena', label: t.nav.arena, icon: Trophy },
    { id: 'chat', label: t.nav.chat, icon: MessageCircleHeart, badge: totalUnread },
    { id: 'us', label: t.nav.us, icon: Sparkles },
    { id: 'memories', label: t.nav.memories, icon: BookHeart },
    { id: 'me', label: t.nav.me, icon: User },
  ];

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <AmbientBackdrop />
        <div className="flex flex-col items-center gap-3">
          <TwinlightLogo size={56} />
          <p className="font-display text-lg">Twinlight</p>
        </div>
      </div>
    );
  }

  // Screen 1: Sign-in / Sign-up
  if (!user) {
    return (
      <>
        <AmbientBackdrop />
        <AuthView
          onAuthenticated={(payload) => {
            setUser(payload.user);
            setCouple(payload.couple);
            if (payload.recoveryCode) setRecoveryCode(payload.recoveryCode);
            refreshBootstrap();
          }}
        />
      </>
    );
  }

  // Screen 2: Pairing (unless already an active couple)
  if (!couple || couple.status !== 'active') {
    return (
      <>
        <AmbientBackdrop />
        <PairingView
          user={user}
          couple={couple}
          recoveryCode={recoveryCode}
          onDismissRecoveryCode={() => setRecoveryCode(null)}
          onPaired={({ couple: c }) => setCouple(c)}
          onRefreshBootstrap={refreshBootstrap}
          onSignOut={handleSignOut}
        />
      </>
    );
  }

  // Screen 3: Paired Sanctuary Workspace
  return (
    <div className="min-h-screen">
      <AmbientBackdrop />
      <FloatingHeartsLayer hearts={hearts} />

      {activeCall && (
        <ActiveCallBar
          call={activeCall}
          muted={callMuted}
          reconnecting={callReconnecting}
          onToggleMute={handleToggleCallMute}
          onLeave={handleLeaveCall}
          onSendLove={handleSendLove}
        />
      )}

      {incomingCall && !activeCall && (
        <IncomingCallBanner
          call={incomingCall}
          onJoin={() => handleStartOrJoinCall(incomingCall.roomId)}
          onDismiss={async () => {
            const rid = incomingCall.roomId;
            setIncomingCall(null);
            await apiFetch(`/api/calls/${encodeURIComponent(rid)}/dismiss`, { method: 'POST' }).catch(() => {});
          }}
        />
      )}

      {toast && (
        <button
          type="button"
          onClick={() => {
            if (toast.tab) setActiveTab(toast.tab);
            if (toast.roomId) setPendingChatRoomId(toast.roomId);
            setToast(null);
          }}
          className="tl-glass-strong fixed right-4 top-4 z-50 max-w-xs rounded-2xl border-[var(--tl-rose)]/50 px-4 py-3 text-left shadow-xl"
        >
          <p className="text-xs font-bold text-[var(--tl-gold)]">{toast.title}</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-[var(--tl-ink-soft)]">{toast.body}</p>
        </button>
      )}

      {/* Desktop Left Rail */}
      <aside className="tl-glass fixed inset-y-0 left-0 z-30 hidden w-60 flex-col justify-between border-r border-[var(--tl-border)] p-5 md:flex">
        <div>
          <div className="mb-8 flex items-center gap-3 px-1">
            <TwinlightLogo size={40} />
            <span className="font-display text-xl font-semibold tracking-tight whitespace-nowrap">
              Twinlight
            </span>
          </div>

          <nav aria-label="Primary navigation" className="space-y-1.5">
            {navItems.map(({ id, label, icon: Icon, badge }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[46px] w-full items-center justify-between rounded-2xl px-4 py-2.5 text-sm font-bold transition-colors ${
                    active
                      ? 'bg-gradient-to-r from-[#ff7aa8]/25 via-[#8b6cff]/20 to-transparent text-[var(--tl-ink)] ring-1 ring-[var(--tl-rose)]/35'
                      : 'text-[var(--tl-ink-muted)] hover:bg-white/5 hover:text-[var(--tl-ink)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </span>
                  {badge && badge > 0 ? (
                    <span className="font-mono rounded-full bg-[#ff7aa8] px-2 py-0.5 text-[10px] font-bold text-[#1a0a2c]">
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Partner Quick Card */}
        <div className="space-y-3 border-t border-[var(--tl-border)] pt-4">
          {couple.partner && (
            <button
              type="button"
              onClick={() => setProfileModalUserId(couple.partner!.id)}
              className="flex w-full items-center gap-3 rounded-2xl bg-white/5 p-2.5 text-left transition-colors hover:bg-white/10"
            >
              <Avatar
                src={couple.partner.avatarUrl}
                name={couple.partner.displayName}
                size="sm"
                online={couple.partner.online}
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold">{couple.partner.displayName}</p>
                <p className="truncate text-[11px] text-[var(--tl-ink-muted)]">
                  “{couple.partner.petName}”
                </p>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={handleSendLove}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--tl-rose)]/40 bg-[#ff7aa8]/12 text-xs font-bold text-[var(--tl-rose)] transition-colors hover:bg-[#ff7aa8]/20"
          >
            <Heart className="h-3.5 w-3.5 fill-current" />
            {t.sendLove}
          </button>
        </div>
      </aside>

      {/* Main Content Container */}
      <div className="md:pl-60">
        <main
          className={`mx-auto max-w-6xl px-4 pb-24 sm:px-6 md:px-8 md:pb-10 ${
            activeCall || incomingCall ? 'pt-22 md:pt-22' : 'pt-5 md:pt-8'
          }`}
        >
        {/* Compact Mobile Top Brand Strip */}
        <div className="mb-4 flex items-center justify-between md:hidden">
          <div className="flex items-center gap-2.5">
            <TwinlightLogo size={32} />
            <span className="font-display text-lg font-semibold">Twinlight</span>
          </div>
          {couple.partner && (
            <Avatar
              src={couple.partner.avatarUrl}
              name={couple.partner.displayName}
              size="xs"
              online={couple.partner.online}
              onClick={() => setProfileModalUserId(couple.partner!.id)}
            />
          )}
        </div>

        {/* One-time Recovery Code Banner if user paired before dismissing */}
        {recoveryCode && (
          <div className="tl-glass-strong mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[#ffd37a]/45 px-5 py-3 text-xs">
            <span>
              Save your recovery code: <strong className="font-mono text-[var(--tl-gold)]">{recoveryCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => setRecoveryCode(null)}
              className="rounded-lg bg-white/10 px-3 py-1 font-semibold hover:bg-white/15"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'play' && (
          <PlayView
            user={user}
            partner={couple.partner ?? null}
            wsTick={wsTick}
            lighthouseOverride={wsLighthouse}
            duoOverride={wsDuo}
            quickGamesOverride={wsQuickGames}
            canvasStrokes={canvasStrokes}
            onCanvasStrokesChange={setCanvasStrokes}
            onSendLove={handleSendLove}
            onHeartsBurst={spawnHearts}
          />
        )}

        {activeTab === 'arena' && (
          <ArenaView
            wsTick={wsTick}
            arenaOverride={wsArena}
            onOpenProfile={(id) => setProfileModalUserId(id)}
            onSendLove={handleSendLove}
            onHeartsBurst={spawnHearts}
          />
        )}

        {activeTab === 'chat' && (
          <ChatView
            user={user}
            rooms={rooms}
            initialRoomId={pendingChatRoomId}
            initialDraftText={pendingChatDraft}
            onConsumeDraft={handleConsumeDraft}
            wsIncomingMessage={wsIncomingMsg}
            wsUpdatedMessage={wsUpdatedMsg}
            typingByRoom={typingByRoom}
            onSendTyping={handleSendTyping}
            onRefreshRooms={refreshRooms}
            onStartOrJoinCall={handleStartOrJoinCall}
            onOpenProfile={(id) => setProfileModalUserId(id)}
            onHeartsBurst={spawnHearts}
          />
        )}

        {activeTab === 'us' && (
          <UsView
            user={user}
            partner={couple.partner ?? null}
            wsTick={wsTick}
            sweetOverride={wsSweet}
            onHeartsBurst={spawnHearts}
            onSendDraftToChat={handleSendDraftToChat}
          />
        )}

        {activeTab === 'memories' && (
          <MemoriesView
            wsTick={wsTick}
            incomingMemory={wsMemory}
            onOpenProfile={(id) => setProfileModalUserId(id)}
          />
        )}

        {activeTab === 'me' && (
          <MeView
            user={user}
            couple={couple}
            theme={theme}
            language={language}
            canInstallPwa={Boolean(installPrompt)}
            onTriggerInstallPwa={async () => {
              if (!installPrompt) return;
              await installPrompt.prompt();
              setInstallPrompt(null);
            }}
            onChangeTheme={setTheme}
            onChangeLanguage={setLanguage}
            onProfileUpdated={(u) => setUser(u)}
            onCoupleUpdated={(c) => setCouple(c)}
            onSignOut={handleSignOut}
          />
        )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (6 Tabs: Play, Arena, Chat, Us, Memories, Me) */}
      <nav
        aria-label="Mobile navigation"
        className="tl-glass-strong fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-6 items-center border-t border-[var(--tl-border)] md:hidden"
      >
        {navItems.map(({ id, label, icon: Icon, badge }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                active ? 'text-[var(--tl-rose)]' : 'text-[var(--tl-ink-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
              {badge && badge > 0 ? (
                <span className="font-mono absolute right-3 top-1.5 rounded-full bg-[#ff7aa8] px-1.5 text-[9px] font-bold text-[#1a0a2c]">
                  {badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <ProfileViewerModal
        userId={profileModalUserId}
        onClose={() => setProfileModalUserId(null)}
      />
    </div>
  );
}

export default App;
