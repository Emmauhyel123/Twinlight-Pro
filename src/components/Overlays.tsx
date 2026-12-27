import React, { useEffect, useRef, useState } from 'react';
import { Heart, Mic, MicOff, PhoneCall, PhoneOff, Volume2, X } from 'lucide-react';
import { calculateAnniversaryStats } from '../shared/rules';
import type { UserProfile, VoiceCallRoomState } from '../shared/types';
import { apiFetch, formatRelativeTime } from '../utils/api';
import { Avatar } from './Avatar';

interface ProfileModalProps {
  userId: string | null;
  onClose: () => void;
}

export const ProfileViewerModal: React.FC<ProfileModalProps> = ({ userId, onClose }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [startDate, setStartDate] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    setProfile(null);
    apiFetch<{ profile: UserProfile; relationshipStartDate: string | null }>(
      `/api/users/${encodeURIComponent(userId)}`
    )
      .then((d) => {
        setProfile(d.profile);
        setStartDate(d.relationshipStartDate);
      })
      .catch(() => onClose());
  }, [userId, onClose]);

  if (!userId) return null;
  const anniv = calculateAnniversaryStats(startDate);

  return (
    <div
      role="dialog"
      aria-label="User profile"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tl-glass-strong w-full max-w-md overflow-hidden rounded-3xl shadow-2xl"
      >
        {!profile ? (
          <div className="p-8 text-center text-xs text-[var(--tl-ink-muted)]">Loading profile…</div>
        ) : (
          <>
            <div className="relative h-32">
              <img
                src={profile.bannerUrl || '/src/assets/images/couple_banner_twilight_1797596326834.jpg'}
                alt={`${profile.displayName} banner`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#140a24]/90 to-transparent" />
              <button
                type="button"
                aria-label="Close profile"
                onClick={onClose}
                className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/75"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-6 pb-6 -mt-9 relative z-10 space-y-3">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" online={profile.online} />
              <div>
                <h2 className="font-display text-2xl font-semibold">{profile.displayName}</h2>
                <p className="text-xs text-[var(--tl-ink-muted)]">
                  @{profile.username} · Pet name “{profile.petName}” · {profile.profession}
                </p>
              </div>
              {profile.mood && (
                <p className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-3.5 text-sm italic text-[var(--tl-ink-soft)]">
                  “{profile.mood}”
                </p>
              )}
              <div className="flex items-center justify-between text-xs text-[var(--tl-ink-muted)]">
                <span>
                  {profile.online ? 'Online now' : `Last seen ${formatRelativeTime(profile.lastSeenAt)}`}
                </span>
                {anniv && <span>{anniv.daysTogether} days together</span>}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

type SoundscapeMode = 'off' | 'rain' | 'ocean' | 'crackle';

interface ActiveCallBarProps {
  call: VoiceCallRoomState;
  muted: boolean;
  reconnecting: boolean;
  onToggleMute: () => void;
  onLeave: () => void;
  onSendLove?: () => void;
}

export const ActiveCallBar: React.FC<ActiveCallBarProps> = ({
  call,
  muted,
  reconnecting,
  onToggleMute,
  onLeave,
  onSendLove,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [soundscape, setSoundscape] = useState<SoundscapeMode>('off');
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    const update = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - Date.parse(call.startedAt)) / 1000)));
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [call.startedAt]);

  // Local synthesized ambient soundscapes (gentle filtered noise, cleaned up cleanly)
  useEffect(() => {
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (soundscape === 'off') return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const sampleRate = ctx.sampleRate;
      const bufferLen = sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferLen, sampleRate);
      const data = buffer.getChannelData(0);

      let lastOut = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        if (soundscape === 'rain') {
          data[i] = white * 0.28;
        } else if (soundscape === 'ocean') {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.2;
        } else {
          // Soft fireplace crackle + warm hiss
          const pop = Math.random() > 0.9992 ? (Math.random() * 2 - 1) * 0.85 : 0;
          lastOut = (lastOut + 0.05 * white) / 1.05;
          data[i] = lastOut * 0.9 + pop;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = soundscape === 'rain' ? 'bandpass' : 'lowpass';
      filter.frequency.value = soundscape === 'rain' ? 1100 : soundscape === 'ocean' ? 420 : 900;

      const gain = ctx.createGain();
      gain.gain.value = soundscape === 'rain' ? 0.09 : 0.14;

      if (soundscape === 'ocean') {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 0.14;
        lfoGain.gain.value = 0.06;
        lfo.connect(lfoGain).connect(gain.gain);
        lfo.start();
      }

      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
    } catch {
      // Ignore if audio context is blocked
    }

    return () => {
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, [soundscape]);

  const cycleSoundscape = () => {
    const order: SoundscapeMode[] = ['off', 'rain', 'ocean', 'crackle'];
    setSoundscape((cur) => order[(order.indexOf(cur) + 1) % order.length]);
  };

  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  return (
    <div
      role="region"
      aria-label="Active voice call"
      className="tl-glass-strong fixed left-1/2 top-3 z-40 flex w-[calc(100%-24px)] max-w-2xl -translate-x-1/2 flex-wrap items-center justify-between gap-2.5 rounded-2xl border-[var(--tl-mint)]/50 px-3.5 py-2.5 shadow-2xl md:left-[calc(50%+120px)] md:w-[calc(100%-288px)]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex -space-x-2">
          {call.participants.map((p) => (
            <Avatar
              key={p.userId}
              src={p.avatarUrl}
              name={p.displayName}
              size="xs"
              speaking={p.speaking && !p.muted}
            />
          ))}
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold">{call.roomName}</p>
          <p className="font-mono text-[11px] text-[var(--tl-mint)]">
            {reconnecting ? 'Reconnecting audio…' : `${mins}:${secs} · ${call.participants.length} in call`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={cycleSoundscape}
          aria-label={`Ambient soundscape: ${soundscape}`}
          title="Cycle cozy call ambience"
          className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold capitalize ${
            soundscape !== 'off'
              ? 'border-[#8cf5d2]/60 bg-[#8cf5d2]/15 text-[#8cf5d2]'
              : 'border-[var(--tl-border)] bg-white/10 text-[var(--tl-ink-soft)]'
          }`}
        >
          <Volume2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{soundscape === 'off' ? 'Ambience' : soundscape}</span>
        </button>
        {onSendLove && (
          <button
            type="button"
            onClick={onSendLove}
            aria-label="Send floating hearts"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tl-rose)]/50 bg-[#ff7aa8]/15 text-[var(--tl-rose)] hover:bg-[#ff7aa8]/25"
          >
            <Heart className="h-4 w-4 fill-current" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-10 w-10 items-center justify-center rounded-xl border text-xs ${
            muted
              ? 'border-[#ffd37a]/60 bg-[#ffd37a]/20 text-[#ffd37a]'
              : 'border-[var(--tl-border)] bg-white/10'
          }`}
        >
          {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave voice call"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff4d84] px-3 text-xs font-bold text-white hover:brightness-110"
        >
          <PhoneOff className="h-4 w-4" />
          Leave
        </button>
      </div>
    </div>
  );
};

interface IncomingCallBannerProps {
  call: VoiceCallRoomState;
  onJoin: () => void;
  onDismiss: () => void;
}

export const IncomingCallBanner: React.FC<IncomingCallBannerProps> = ({
  call,
  onJoin,
  onDismiss,
}) => {
  return (
    <div
      role="alertdialog"
      aria-label="Incoming voice call"
      className="tl-glass-strong fixed left-1/2 top-4 z-50 flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border-[#ff7aa8]/60 p-4 shadow-2xl"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ff7aa8]/20 text-[#ff7aa8]">
          <PhoneCall className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{call.startedByName} is calling</p>
          <p className="truncate text-xs text-[var(--tl-ink-muted)]">{call.roomName}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[38px] rounded-xl border border-[var(--tl-border)] px-3 text-xs font-semibold hover:bg-white/10"
        >
          Dismiss
        </button>
        <button
          type="button"
          onClick={onJoin}
          className="tl-btn-primary min-h-[38px] rounded-xl px-4 text-xs"
        >
          Join
        </button>
      </div>
    </div>
  );
};
