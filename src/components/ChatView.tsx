import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CornerUpLeft,
  Edit3,
  ExternalLink,
  Flag,
  Forward,
  Heart,
  Image as ImageIcon,
  Mic,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  SmilePlus,
  Sparkles,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { canEditMessage } from '../shared/rules';
import { CHAT_ICEBREAKERS } from '../shared/sweetContent';
import type { ChatMessage, ChatRoomSummary, UserProfile } from '../shared/types';
import { apiFetch, formatClockTime, formatRelativeTime, resizeImageFileToJpeg } from '../utils/api';
import { Avatar } from './Avatar';
import { CupidPanel } from './CupidPanel';

interface ChatViewProps {
  user: UserProfile;
  rooms: ChatRoomSummary[];
  initialRoomId?: string | null;
  initialDraftText?: string | null;
  onConsumeDraft?: () => void;
  wsIncomingMessage: ChatMessage | null;
  wsUpdatedMessage: ChatMessage | null;
  typingByRoom: Record<string, string[]>;
  onSendTyping: (roomId: string, isTyping: boolean) => void;
  onRefreshRooms: () => Promise<void>;
  onStartOrJoinCall: (roomId: string) => void;
  onOpenProfile: (userId: string) => void;
  onHeartsBurst?: () => void;
}

const REACTIONS = ['❤️', '🥰', '😂', '✨', '🔥', '🥺'];

export const ChatView: React.FC<ChatViewProps> = ({
  user,
  rooms,
  initialRoomId,
  initialDraftText,
  onConsumeDraft,
  wsIncomingMessage,
  wsUpdatedMessage,
  typingByRoom,
  onSendTyping,
  onRefreshRooms,
  onStartOrJoinCall,
  onOpenProfile,
  onHeartsBurst,
}) => {
  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    initialRoomId || rooms[0]?.id || 'room-general'
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [reactPickerMsgId, setReactPickerMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showCupid, setShowCupid] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; previewUrl: string; caption: string } | null>(null);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [joinGroupCode, setJoinGroupCode] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNote, setInfoNote] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const activeRoom = rooms.find((r) => r.id === selectedRoomId) ?? rooms[0] ?? null;

  useEffect(() => {
    if (initialRoomId && rooms.some((r) => r.id === initialRoomId)) {
      setSelectedRoomId(initialRoomId);
    } else if (rooms.length > 0 && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [initialRoomId, rooms, selectedRoomId]);

  useEffect(() => {
    if (initialDraftText) {
      setText(initialDraftText);
      onConsumeDraft?.();
    }
  }, [initialDraftText, onConsumeDraft]);

  const loadMessages = useCallback(async (roomId: string, q = '') => {
    if (!roomId) return;
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const data = await apiFetch<{ messages: ChatMessage[] }>(
        `/api/chat/rooms/${encodeURIComponent(roomId)}/messages${qs}`
      );
      setMessages(data.messages);
      await onRefreshRooms();
    } catch (err) {
      setError((err as Error).message);
    }
  }, [onRefreshRooms]);

  useEffect(() => {
    if (activeRoom) {
      loadMessages(activeRoom.id, searchQuery);
    }
  }, [activeRoom?.id, searchQuery]);

  // Idempotent incoming WS message handling
  useEffect(() => {
    if (!wsIncomingMessage || !activeRoom) return;
    if (wsIncomingMessage.roomId !== activeRoom.id) return;
    setMessages((prev) =>
      prev.some((m) => m.id === wsIncomingMessage.id) ? prev : [...prev, wsIncomingMessage]
    );
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  }, [wsIncomingMessage, activeRoom?.id]);

  useEffect(() => {
    if (!wsUpdatedMessage || !activeRoom) return;
    if (wsUpdatedMessage.roomId !== activeRoom.id) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === wsUpdatedMessage.id ? wsUpdatedMessage : m))
    );
  }, [wsUpdatedMessage, activeRoom?.id]);

  const handleTypingChange = (val: string) => {
    setText(val);
    if (!activeRoom) return;
    onSendTyping(activeRoom.id, val.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      onSendTyping(activeRoom.id, false);
    }, 2400);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    const trimmed = text.trim();
    if (!trimmed) return;

    setBusy(true);
    setError(null);
    try {
      if (editingMsg) {
        const res = await apiFetch<{ message: ChatMessage }>(
          `/api/chat/messages/${encodeURIComponent(editingMsg.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ roomId: activeRoom.id, text: trimmed }),
          }
        );
        setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
        setEditingMsg(null);
        setText('');
      } else {
        const res = await apiFetch<{ message: ChatMessage }>(
          `/api/chat/rooms/${encodeURIComponent(activeRoom.id)}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              text: trimmed,
              replyToId: replyTo?.id ?? null,
            }),
          }
        );
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
        setText('');
        setReplyTo(null);
        onSendTyping(activeRoom.id, false);
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      }
      await onRefreshRooms();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const uploadAndSendMedia = async (
    kind: 'photo' | 'video' | 'voice',
    blob: Blob,
    mimeType: string,
    caption = '',
    durationSec?: number
  ) => {
    if (!activeRoom) return;
    setBusy(true);
    setError(null);
    try {
      const ticket = await apiFetch<{ ticketId: string; uploadUrl: string }>('/api/media/ticket', {
        method: 'POST',
        body: JSON.stringify({
          roomId: activeRoom.id,
          kind,
          mimeType,
          sizeBytes: blob.size,
        }),
      });
      const uploaded = await apiFetch<{ mediaId: string }>(ticket.uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': mimeType },
        body: blob,
      });
      const res = await apiFetch<{ message: ChatMessage }>(
        `/api/chat/rooms/${encodeURIComponent(activeRoom.id)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            mediaId: uploaded.mediaId,
            caption,
            durationSec,
            replyToId: replyTo?.id ?? null,
          }),
        }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setReplyTo(null);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoChosen = async (file: File | undefined) => {
    if (!file) return;
    setShowAttachMenu(false);
    const previewUrl = URL.createObjectURL(file);
    setPendingPhoto({ file, previewUrl, caption: '' });
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto) return;
    try {
      const { blob } = await resizeImageFileToJpeg(pendingPhoto.file, 1280, 1280, 0.84);
      await uploadAndSendMedia('photo', blob, 'image/jpeg', pendingPhoto.caption);
      URL.revokeObjectURL(pendingPhoto.previewUrl);
      setPendingPhoto(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleVideoChosen = async (file: File | undefined) => {
    if (!file) return;
    setShowAttachMenu(false);
    if (file.size > 25 * 1024 * 1024) {
      setError('Videos can be up to 25 MB.');
      return;
    }
    await uploadAndSendMedia('video', file, file.type || 'video/mp4');
  };

  const toggleVoiceRecording = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recordChunksRef.current = [];
      const startedAt = Date.now();
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const blob = new Blob(recordChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          await uploadAndSendMedia('voice', blob, blob.type || 'audio/webm', '', Math.min(120, elapsed));
        }
        setRecordSeconds(0);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          if (s + 1 >= 120) {
            mr.stop();
            setRecording(false);
            if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError('Microphone permission is needed to record voice messages.');
    }
  };

  const handleReact = async (msgId: string, emoji: string) => {
    if (!activeRoom) return;
    setReactPickerMsgId(null);
    if (emoji === '❤️' || emoji === '🥰' || emoji === '✨') {
      onHeartsBurst?.();
    }
    const res = await apiFetch<{ message: ChatMessage }>(
      `/api/chat/messages/${encodeURIComponent(msgId)}/react`,
      { method: 'POST', body: JSON.stringify({ roomId: activeRoom.id, emoji }) }
    );
    setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
  };

  const handleSendVirtualKiss = async () => {
    if (!activeRoom || busy) return;
    setShowAttachMenu(false);
    setBusy(true);
    try {
      const res = await apiFetch<{ message: ChatMessage }>(
        `/api/chat/rooms/${encodeURIComponent(activeRoom.id)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: 'Sending you the warmest virtual kiss across the miles.',
          }),
        }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      onHeartsBurst?.();
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      await onRefreshRooms();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (msgId: string, scope: 'me' | 'everyone') => {
    if (!activeRoom) return;
    await apiFetch(`/api/chat/messages/${encodeURIComponent(msgId)}/delete`, {
      method: 'POST',
      body: JSON.stringify({ roomId: activeRoom.id, scope }),
    });
    if (scope === 'me') {
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, deletedForEveryone: true, text: '', attachment: null } : m))
      );
    }
  };

  const handleForward = async (toRoomId: string) => {
    if (!activeRoom || !forwardingMsg) return;
    await apiFetch(`/api/chat/messages/${encodeURIComponent(forwardingMsg.id)}/forward`, {
      method: 'POST',
      body: JSON.stringify({ fromRoomId: activeRoom.id, toRoomId }),
    });
    setForwardingMsg(null);
    setInfoNote('Message forwarded!');
    setTimeout(() => setInfoNote(null), 2400);
  };

  const handleReport = async (msg: ChatMessage) => {
    if (!activeRoom) return;
    await apiFetch(`/api/chat/messages/${encodeURIComponent(msg.id)}/report`, {
      method: 'POST',
      body: JSON.stringify({ roomId: activeRoom.id, reason: 'Reported from chat' }),
    });
    setInfoNote('Message reported for moderation review.');
    setTimeout(() => setInfoNote(null), 3000);
  };

  const handleBlockSender = async (senderId: string, senderName: string) => {
    await apiFetch(`/api/users/${encodeURIComponent(senderId)}/block`, { method: 'POST' });
    setMessages((prev) => prev.filter((m) => m.senderId !== senderId));
    setInfoNote(`Blocked ${senderName}. Their messages are hidden.`);
    setTimeout(() => setInfoNote(null), 3000);
  };

  const handleToggleMute = async () => {
    if (!activeRoom) return;
    await apiFetch(`/api/chat/rooms/${encodeURIComponent(activeRoom.id)}/mute`, {
      method: 'POST',
      body: JSON.stringify({ muted: !activeRoom.muted }),
    });
    await onRefreshRooms();
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    const res = await apiFetch<{ roomId: string; inviteCode: string }>('/api/chat/groups', {
      method: 'POST',
      body: JSON.stringify({ name: newGroupName }),
    });
    await onRefreshRooms();
    setSelectedRoomId(res.roomId);
    setNewGroupName('');
    setShowGroupModal(false);
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinGroupCode.trim()) return;
    try {
      const res = await apiFetch<{ roomId: string }>('/api/chat/groups/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: joinGroupCode }),
      });
      await onRefreshRooms();
      setSelectedRoomId(res.roomId);
      setJoinGroupCode('');
      setShowGroupModal(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const scrollToOriginal = (originalId: string) => {
    const el = document.getElementById(`msg-el-${originalId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(originalId);
      setTimeout(() => setHighlightedMsgId(null), 1900);
    }
  };

  const typingNames = activeRoom ? typingByRoom[activeRoom.id] ?? [] : [];

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Rooms List */}
      <aside className="tl-glass flex flex-col rounded-3xl p-4 lg:col-span-4 lg:h-[calc(100vh-140px)]">
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <h1 className="font-display text-xl font-semibold">Chats</h1>
          <button
            type="button"
            onClick={() => setShowGroupModal(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-1.5 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5" />
            Groups
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
          {rooms.map((room) => {
            const selected = room.id === activeRoom?.id;
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => {
                  setSelectedRoomId(room.id);
                  setSearchQuery('');
                  setReplyTo(null);
                  setEditingMsg(null);
                }}
                className={`flex min-w-[200px] shrink-0 items-center justify-between gap-3 rounded-2xl border p-3 text-left transition-colors lg:min-w-0 lg:w-full ${
                  selected
                    ? 'border-[var(--tl-rose)]/60 bg-[#ff7aa8]/15'
                    : 'border-transparent bg-white/5 hover:bg-white/10'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {room.partnerProfile ? (
                    <Avatar
                      src={room.partnerProfile.avatarUrl}
                      name={room.partnerProfile.displayName}
                      size="sm"
                      online={room.partnerProfile.online}
                    />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#8b6cff]/40 to-[#ff7aa8]/40 text-xs font-bold">
                      {room.type === 'general' ? 'GL' : 'CG'}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold">{room.name}</span>
                      {room.muted && <BellOff className="h-3 w-3 shrink-0 text-[var(--tl-ink-muted)]" />}
                    </div>
                    <p className="truncate text-xs text-[var(--tl-ink-muted)]">
                      {room.lastMessagePreview}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {room.unreadCount > 0 && (
                    <span className="font-mono rounded-full bg-[#ff7aa8] px-2 py-0.5 text-[10px] font-bold text-[#1a0a2c]">
                      {room.unreadCount}
                    </span>
                  )}
                  {room.activeCallCount > 0 && (
                    <span className="text-[10px] font-bold text-[#8cf5d2]">
                      Call ({room.activeCallCount})
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Conversation Panel */}
      <section className="tl-glass flex min-h-[600px] flex-col rounded-3xl lg:col-span-8 lg:h-[calc(100vh-140px)]">
        {activeRoom && (
          <>
            {/* Chat Header */}
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--tl-border)] px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                {activeRoom.partnerProfile && (
                  <Avatar
                    src={activeRoom.partnerProfile.avatarUrl}
                    name={activeRoom.partnerProfile.displayName}
                    size="sm"
                    online={activeRoom.partnerProfile.online}
                    onClick={() => onOpenProfile(activeRoom.partnerProfile!.id)}
                  />
                )}
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      activeRoom.partnerProfile && onOpenProfile(activeRoom.partnerProfile.id)
                    }
                    className="truncate text-left font-display text-lg font-semibold hover:underline"
                  >
                    {activeRoom.name}
                  </button>
                  <p className="text-xs text-[var(--tl-ink-muted)]">
                    {activeRoom.type === 'couple' && activeRoom.partnerProfile
                      ? activeRoom.partnerProfile.online
                        ? 'Online now'
                        : `Last seen ${formatRelativeTime(activeRoom.partnerProfile.lastSeenAt)}`
                      : activeRoom.type === 'group'
                        ? `${activeRoom.coupleCount ?? 1}/${activeRoom.maxCouples ?? 10} couples · Code ${activeRoom.inviteCode ?? ''}`
                        : 'Community lounge · Be kind & respectful'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCupid(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-rose)]/45 bg-[#ff7aa8]/12 px-3 py-2 text-xs font-bold text-[var(--tl-ink)] hover:bg-[#ff7aa8]/22 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--tl-gold)]" />
                  Ask Cupid
                </button>
                <button
                  type="button"
                  aria-label="Search messages in chat"
                  onClick={() => setSearchOpen((s) => !s)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tl-border)] bg-white/5 hover:bg-white/10"
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={activeRoom.muted ? 'Unmute chat notifications' : 'Mute chat notifications'}
                  onClick={handleToggleMute}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tl-border)] bg-white/5 hover:bg-white/10"
                >
                  {activeRoom.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onStartOrJoinCall(activeRoom.id)}
                  className="tl-btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs whitespace-nowrap"
                >
                  <Phone className="h-3.5 w-3.5" />
                  {activeRoom.activeCallCount > 0 ? `Join call (${activeRoom.activeCallCount})` : 'Voice call'}
                </button>
              </div>
            </header>

            {/* Search bar */}
            {searchOpen && (
              <div className="border-b border-[var(--tl-border)] px-5 py-2.5">
                <div className="relative">
                  <label htmlFor="chat-search-input" className="sr-only">
                    Search this chat
                  </label>
                  <input
                    id="chat-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter messages in this room…"
                    className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-3.5 py-2 text-xs focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                </div>
              </div>
            )}

            {/* General chat community rules note (C5) */}
            {activeRoom.type === 'general' && (
              <div className="flex items-center gap-2 border-b border-[var(--tl-border)] bg-[#8b6cff]/10 px-5 py-2 text-[11px] text-[var(--tl-ink-soft)]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--tl-gold)]" />
                <span>
                  Community rules: keep it warm and respectful. Profanity is filtered automatically;
                  use Report or Block on any message if needed.
                </span>
              </div>
            )}

            {infoNote && (
              <div className="bg-[#8cf5d2]/15 px-5 py-2 text-xs font-semibold text-[#8cf5d2]">
                {infoNote}
              </div>
            )}
            {error && (
              <div role="alert" className="bg-[#ff7aa8]/15 px-5 py-2 text-xs font-semibold text-[#ff9ec1]">
                {error}
              </div>
            )}

            {/* Messages Scroll Area */}
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
              {messages.map((msg) => {
                const mine = msg.senderId === user.id;
                const isSystem = msg.kind === 'system' || msg.kind === 'call_log';
                const editable = mine && !msg.deletedForEveryone && msg.kind === 'text' && canEditMessage(msg.createdAt, Date.now());
                const isReadByOther = msg.readByUserIds.some((id) => id !== msg.senderId);

                if (isSystem) {
                  return (
                    <div key={msg.id} className="flex justify-center py-1">
                      <span className="rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 py-1.5 text-xs text-[var(--tl-ink-muted)]">
                        {msg.kind === 'call_log' && <Phone className="mr-1.5 inline h-3 w-3 text-[#8cf5d2]" />}
                        {msg.text} · {formatClockTime(msg.createdAt)}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    id={`msg-el-${msg.id}`}
                    key={msg.id}
                    onTouchStart={(e) => {
                      touchStartXRef.current = e.touches[0].clientX;
                    }}
                    onTouchEnd={(e) => {
                      if (touchStartXRef.current !== null) {
                        const dx = e.changedTouches[0].clientX - touchStartXRef.current;
                        if (dx > 55) setReplyTo(msg);
                        touchStartXRef.current = null;
                      }
                    }}
                    className={`group flex gap-2.5 ${mine ? 'justify-end' : 'justify-start'} ${
                      highlightedMsgId === msg.id ? 'tl-highlight-flash rounded-2xl' : ''
                    }`}
                  >
                    {!mine && activeRoom.type !== 'couple' && (
                      <Avatar
                        src={msg.senderAvatar}
                        name={msg.senderName}
                        size="xs"
                        onClick={() => onOpenProfile(msg.senderId)}
                      />
                    )}

                    <div className={`max-w-[82%] sm:max-w-[72%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                      {!mine && activeRoom.type !== 'couple' && (
                        <button
                          type="button"
                          onClick={() => onOpenProfile(msg.senderId)}
                          className="mb-0.5 text-[11px] font-bold text-[var(--tl-gold)] hover:underline"
                        >
                          {msg.senderName}
                        </button>
                      )}

                      <div
                        className={`relative rounded-2xl border px-4 py-2.5 text-sm ${
                          mine
                            ? 'border-[var(--tl-rose)]/35 bg-gradient-to-br from-[#ff7aa8]/22 via-[#8b6cff]/20 to-[#8b6cff]/15'
                            : 'border-[var(--tl-border)] bg-white/8'
                        }`}
                      >
                        {msg.forwarded && (
                          <p className="mb-1 text-[10px] italic text-[var(--tl-ink-muted)]">
                            Forwarded
                          </p>
                        )}

                        {/* WhatsApp-style clickable Reply Quote Block */}
                        {msg.replyTo && !msg.deletedForEveryone && (
                          <button
                            type="button"
                            onClick={() => scrollToOriginal(msg.replyTo!.messageId)}
                            className="mb-2 block w-full rounded-xl border border-[var(--tl-border)] bg-black/20 px-3 py-1.5 text-left text-xs hover:bg-black/30"
                          >
                            <span className="block font-bold text-[var(--tl-gold)]">
                              {msg.replyTo.senderName}
                            </span>
                            <span className="line-clamp-1 text-[var(--tl-ink-muted)]">
                              {msg.replyTo.snippet}
                            </span>
                          </button>
                        )}

                        {msg.deletedForEveryone ? (
                          <p className="italic text-xs text-[var(--tl-ink-muted)]">
                            This message was deleted
                          </p>
                        ) : (
                          <>
                            {msg.attachment?.kind === 'photo' && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(msg.attachment!.signedUrl)}
                                className="mb-2 block overflow-hidden rounded-xl"
                              >
                                <img
                                  src={msg.attachment.signedUrl}
                                  alt={msg.attachment.caption || 'Shared photo'}
                                  className="max-h-64 w-auto rounded-xl object-cover"
                                />
                              </button>
                            )}
                            {msg.attachment?.kind === 'video' && (
                              <video
                                controls
                                src={msg.attachment.signedUrl}
                                className="mb-2 max-h-64 rounded-xl"
                              />
                            )}
                            {msg.attachment?.kind === 'voice' && (
                              <div className="mb-1.5 flex items-center gap-2">
                                <audio controls src={msg.attachment.signedUrl} className="h-9 max-w-[230px]" />
                                {msg.attachment.durationSec && (
                                  <span className="font-mono text-[10px] text-[var(--tl-ink-muted)]">
                                    {msg.attachment.durationSec}s
                                  </span>
                                )}
                              </div>
                            )}
                            {msg.text && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {msg.text}
                              </p>
                            )}
                            {msg.linkPreview && (
                              <a
                                href={msg.linkPreview.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--tl-border)] bg-black/20 px-3 py-2 text-xs hover:bg-black/30"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-[var(--tl-gold)]">
                                    {msg.linkPreview.title}
                                  </p>
                                  <p className="truncate text-[10px] text-[var(--tl-ink-muted)]">
                                    {msg.linkPreview.host}
                                  </p>
                                </div>
                                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--tl-ink-muted)]" />
                              </a>
                            )}
                          </>
                        )}

                        <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] text-[var(--tl-ink-muted)]">
                          {msg.editedAt && <span>(edited)</span>}
                          <span>{formatClockTime(msg.createdAt)}</span>
                          {mine && (
                            <span title={isReadByOther ? 'Read' : 'Sent'}>
                              {isReadByOther ? (
                                <CheckCheck className="h-3.5 w-3.5 text-[#8cf5d2]" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Reactions row */}
                      {Object.keys(msg.reactions).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {Object.entries(msg.reactions).map(([emoji, uids]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleReact(msg.id, emoji)}
                              className={`rounded-lg border px-2 py-0.5 text-xs ${
                                uids.includes(user.id)
                                  ? 'border-[var(--tl-rose)]/60 bg-[#ff7aa8]/20'
                                  : 'border-[var(--tl-border)] bg-white/5'
                              }`}
                            >
                              {emoji} {uids.length}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Compact message action bar */}
                      {!msg.deletedForEveryone && (
                        <div className="mt-1 flex flex-wrap items-center gap-1 opacity-80 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            aria-label={`Reply to ${msg.senderName}`}
                            onClick={() => setReplyTo(msg)}
                            className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-ink)]"
                          >
                            <CornerUpLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Add emoji reaction"
                            onClick={() =>
                              setReactPickerMsgId((id) => (id === msg.id ? null : msg.id))
                            }
                            className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-ink)]"
                          >
                            <SmilePlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Forward message"
                            onClick={() => setForwardingMsg(msg)}
                            className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-ink)]"
                          >
                            <Forward className="h-3.5 w-3.5" />
                          </button>
                          {editable && (
                            <button
                              type="button"
                              aria-label="Edit message"
                              onClick={() => {
                                setEditingMsg(msg);
                                setText(msg.text);
                                setReplyTo(null);
                              }}
                              className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-ink)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Delete message for me"
                            onClick={() => handleDelete(msg.id, 'me')}
                            className="rounded-lg px-1.5 py-0.5 text-[10px] text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-ink)]"
                          >
                            Hide
                          </button>
                          {(mine || user.isAdmin) && (
                            <button
                              type="button"
                              aria-label="Delete message for everyone"
                              onClick={() => handleDelete(msg.id, 'everyone')}
                              className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[#ff7aa8]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {!mine && activeRoom.type !== 'couple' && (
                            <>
                              <button
                                type="button"
                                aria-label="Report message"
                                onClick={() => handleReport(msg)}
                                className="rounded-lg p-1 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[#ffd37a]"
                              >
                                <Flag className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleBlockSender(msg.senderId, msg.senderName)}
                                className="rounded-lg px-1.5 py-0.5 text-[10px] text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[#ff7aa8]"
                              >
                                Block
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {reactPickerMsgId === msg.id && (
                        <div className="tl-glass-strong mt-1 flex items-center gap-1 rounded-xl p-1">
                          {REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => handleReact(msg.id, em)}
                              className="h-8 w-8 rounded-lg text-base hover:bg-white/15"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>

            {/* Typing Indicator */}
            {typingNames.length > 0 && (
              <div className="px-5 pb-1 text-xs italic text-[var(--tl-gold)]">
                {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…
              </div>
            )}

            {/* Reply / Edit Banner */}
            {(replyTo || editingMsg) && (
              <div className="mx-4 mb-2 flex items-center justify-between gap-3 rounded-2xl border border-[var(--tl-rose)]/40 bg-[#ff7aa8]/10 px-4 py-2 text-xs">
                <div className="min-w-0">
                  <span className="font-bold text-[var(--tl-gold)]">
                    {editingMsg ? 'Editing message (15m window)' : `Replying to ${replyTo?.senderName}`}
                  </span>
                  <p className="truncate text-[var(--tl-ink-muted)]">
                    {editingMsg ? editingMsg.text : replyTo?.text || 'Media attachment'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cancel reply or edit"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    setText('');
                  }}
                  className="rounded-lg p-1.5 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Sweet Conversation Icebreaker Strip */}
            {(activeRoom.type === 'couple' || activeRoom.type === 'group') && !editingMsg && (
              <div className="flex items-center gap-2 overflow-x-auto border-t border-[var(--tl-border)] px-4 py-2">
                <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-[var(--tl-gold)]">
                  Sparks
                </span>
                {CHAT_ICEBREAKERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => handleTypingChange(starter)}
                    className="shrink-0 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-[var(--tl-ink-soft)] transition-colors hover:border-[var(--tl-rose)]/55 hover:bg-[#ff7aa8]/12 hover:text-[var(--tl-ink)]"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="relative flex items-center gap-2 border-t border-[var(--tl-border)] p-3 sm:p-4"
            >
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handlePhotoChosen(e.target.files?.[0])}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={(e) => handleVideoChosen(e.target.files?.[0])}
              />

              <div className="relative">
                <button
                  type="button"
                  aria-label="Attach photo or video"
                  onClick={() => setShowAttachMenu((s) => !s)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--tl-border)] bg-white/5 hover:bg-white/10"
                >
                  <Plus className="h-4 w-4" />
                </button>
                {showAttachMenu && (
                  <div className="tl-glass-strong absolute bottom-14 left-0 z-20 w-48 rounded-2xl p-1.5 shadow-xl">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold hover:bg-white/10"
                    >
                      <ImageIcon className="h-4 w-4 text-[var(--tl-rose)]" />
                      Photo (1280px)
                    </button>
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold hover:bg-white/10"
                    >
                      <Video className="h-4 w-4 text-[var(--tl-gold)]" />
                      Video (up to 25 MB)
                    </button>
                    <button
                      type="button"
                      onClick={handleSendVirtualKiss}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[var(--tl-rose)] hover:bg-[#ff7aa8]/15"
                    >
                      <Heart className="h-4 w-4 fill-current" />
                      Send virtual kiss
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={recording ? 'Stop voice recording' : 'Record voice message'}
                onClick={toggleVoiceRecording}
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  recording
                    ? 'border-[#ff7aa8] bg-[#ff7aa8]/25 text-[#ffd5e5]'
                    : 'border-[var(--tl-border)] bg-white/5 hover:bg-white/10'
                }`}
              >
                {recording ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span className="font-mono">{recordSeconds}s</span>
                  </>
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              <label htmlFor="chat-composer" className="sr-only">
                Type a message
              </label>
              <input
                id="chat-composer"
                type="text"
                value={text}
                onChange={(e) => handleTypingChange(e.target.value)}
                placeholder={`Write to ${activeRoom.name}…`}
                className="min-h-[44px] flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 py-2.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />

              <button
                type="submit"
                disabled={busy || !text.trim()}
                aria-label="Send message"
                className="tl-btn-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* Photo Caption Preview Modal (C4) */}
      {pendingPhoto && (
        <div role="dialog" aria-label="Send photo with caption" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="tl-glass-strong w-full max-w-md rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Send Photo</h2>
              <button
                type="button"
                aria-label="Close photo preview"
                onClick={() => {
                  URL.revokeObjectURL(pendingPhoto.previewUrl);
                  setPendingPhoto(null);
                }}
                className="rounded-lg p-1.5 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={pendingPhoto.previewUrl}
              alt="Photo upload preview"
              className="max-h-72 w-full rounded-2xl object-contain bg-black/30"
            />
            <input
              type="text"
              value={pendingPhoto.caption}
              onChange={(e) => setPendingPhoto({ ...pendingPhoto, caption: e.target.value })}
              placeholder="Add an optional caption…"
              className="w-full rounded-xl border border-[var(--tl-border)] bg-black/20 px-4 py-2.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleSendPendingPhoto}
              className="tl-btn-primary min-h-[44px] w-full rounded-xl py-2.5 text-sm"
            >
              {busy ? 'Uploading…' : 'Send photo'}
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-label="Full screen photo"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
        >
          <img src={lightboxUrl} alt="Full size shared photo" className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain" />
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && (
        <div role="dialog" aria-label="Forward message" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="tl-glass-strong w-full max-w-sm rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Forward to chat</h2>
              <button type="button" onClick={() => setForwardingMsg(null)} aria-label="Close forward dialog">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleForward(r.id)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2.5 text-left text-sm font-semibold hover:bg-white/10"
                >
                  <span>{r.name}</span>
                  <Forward className="h-4 w-4 text-[var(--tl-rose)]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Couples Group Create / Join Modal */}
      {showGroupModal && (
        <div role="dialog" aria-label="Couples groups" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="tl-glass-strong w-full max-w-md rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">Couples Groups</h2>
              <button type="button" onClick={() => setShowGroupModal(false)} aria-label="Close groups dialog">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="space-y-3">
              <label htmlFor="grp-name" className="block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Create a new group (up to 10 couples)
              </label>
              <div className="flex gap-2">
                <input
                  id="grp-name"
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="e.g. Weekend Travelers"
                  className="flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
                />
                <button type="submit" className="tl-btn-primary rounded-xl px-4 text-xs">
                  Create
                </button>
              </div>
            </form>
            <form onSubmit={handleJoinGroup} className="space-y-3 border-t border-[var(--tl-border)] pt-4">
              <label htmlFor="grp-code" className="block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Or join with a group invite code
              </label>
              <div className="flex gap-2">
                <input
                  id="grp-code"
                  type="text"
                  value={joinGroupCode}
                  onChange={(e) => setJoinGroupCode(e.target.value.toUpperCase())}
                  placeholder="e.g. MOON88"
                  className="font-mono flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm uppercase dark:bg-white/5"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-[var(--tl-rose)]/50 bg-[#ff7aa8]/15 px-4 text-xs font-bold hover:bg-[#ff7aa8]/25"
                >
                  Join
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ask Cupid Modal */}
      {showCupid && (
        <div
          role="dialog"
          aria-label="Ask Cupid assistant"
          onClick={() => setShowCupid(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-3xl">
            <CupidPanel
              compact
              partnerName={activeRoom?.partnerProfile?.displayName}
              onInsertToChat={(draft) => {
                setText(draft);
                setShowCupid(false);
              }}
              onClose={() => setShowCupid(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
