import { useEffect, useRef, useState } from "react";
import { Speaker, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/shared";

type Ctor = typeof AudioContext;
const AudioCtx: Ctor | undefined = typeof window !== "undefined" ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext) : undefined;
// Chrome and Edge can listen to a player without changing how it plays. Firefox's
// version mutes the player, and Safari has none; there the indicator follows the player's state.
const CAN_MEASURE = typeof HTMLMediaElement !== "undefined" && "captureStream" in HTMLMediaElement.prototype && !!AudioCtx;
const SAMPLE_MS = 120;
// Below this the audio counts as silent.
const QUIET = 0.008;
const SILENT_AFTER_MS = 3_000;

/**
 * How loud the player's sound is right now, 0–1, measured from the audio it
 * produces. null when the browser can't measure it.
 */
function useOutputLevel(getEl: () => HTMLMediaElement | null, enabled: boolean) {
  const [level, setLevel] = useState<number | null>(CAN_MEASURE ? 0 : null);
  useEffect(() => {
    if (!enabled || !CAN_MEASURE) { setLevel(CAN_MEASURE ? 0 : null); return; }
    let ctx: AudioContext;
    try { ctx = new AudioCtx!(); } catch { setLevel(null); return; }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    // Keeps the graph running in every browser; it adds no sound.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    analyser.connect(mute).connect(ctx.destination);
    const buf = new Float32Array(analyser.fftSize);
    const streams = new Map<HTMLMediaElement, MediaStream>();
    let source: MediaStreamAudioSourceNode | null = null;
    let trackId = "";
    const timer = window.setInterval(() => {
      const el = getEl();
      if (!el || el.paused) { setLevel(0); return; }
      let stream = streams.get(el);
      if (!stream) {
        try { stream = (el as HTMLMediaElement & { captureStream(): MediaStream }).captureStream(); } catch { setLevel(null); return; }
        streams.set(el, stream);
      }
      const track = stream.getAudioTracks()[0];
      if (!track) { setLevel(0); return; }
      if (track.id !== trackId) {
        source?.disconnect();
        source = ctx.createMediaStreamSource(new MediaStream([track]));
        source.connect(analyser);
        trackId = track.id;
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    }, SAMPLE_MS);
    return () => {
      clearInterval(timer);
      source?.disconnect();
      ctx.close().catch(() => {});
    };
  }, [enabled]);
  return level;
}

/** Plays a short two-note chime through the speakers, at the listener's volume. */
export function playChime(volume: number) {
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = hz;
      const t = now + i * 0.22;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.3 * Math.max(0.15, volume), t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
    window.setTimeout(() => ctx.close().catch(() => {}), 1_000);
    return true;
  } catch {
    return false;
  }
}

export type SoundState = "playing" | "silent" | "muted" | "paused" | "blocked";

/**
 * Shows whether music is coming out of the player: moving bars while there's
 * sound, and a plain-words label for muted, paused or silent.
 */
export function SoundIndicator({ getEl, active, muted, blocked }: {
  getEl: () => HTMLMediaElement | null;
  /** Tuned in and something should be playing. */
  active: boolean;
  /** Muted or at volume 0. */
  muted: boolean;
  blocked: boolean;
}) {
  const level = useOutputLevel(getEl, active);
  const lastSound = useRef(Date.now());
  const [, tick] = useState(0);
  // Re-check the player's state twice a second, so a steady silence or pause shows too.
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => tick(n => n + 1), 500);
    return () => clearInterval(t);
  }, [active]);

  if (level !== null && level > QUIET) lastSound.current = Date.now();
  const el = getEl();
  const running = !!el && !el.paused && el.readyState >= 2;
  let state: SoundState;
  if (blocked) state = "blocked";
  else if (!active || !running) state = "paused";
  else if (muted) state = "muted";
  else if (level !== null && Date.now() - lastSound.current > SILENT_AFTER_MS) state = "silent";
  else state = "playing";

  const label = {
    playing: level === null ? "Playing" : "Sound is playing",
    silent: "No sound in this part of the song",
    muted: "Muted: turn the volume up to hear it",
    paused: "Loading…",
    blocked: "Paused by the browser: tap Tap to resume audio",
  }[state];
  const moving = state === "playing";
  // Five bars: measured level where possible, otherwise a gentle animation.
  const heights = [0.55, 0.85, 1, 0.75, 0.5].map(f => (level === null ? f : Math.max(0.12, Math.min(1, (level ?? 0) * f * 1.6))));

  return (
    <div className="flex items-center gap-2 text-sm" role="status" aria-live="polite" data-sound-state={state}>
      <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full ${moving ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : state === "muted" || state === "silent" ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "bg-muted text-muted-foreground"}`}>
        {state === "muted" ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </span>
      <span className="flex items-end gap-[3px] h-5" aria-hidden>
        {heights.map((h, i) => (
          <span
            key={i}
            className={`w-[3px] rounded-full transition-[height] duration-100 ${moving ? "bg-emerald-500" : "bg-muted-foreground/30"} ${moving && level === null ? "animate-pulse" : ""}`}
            style={{ height: `${Math.round((moving ? h : 0.15) * 20)}px`, animationDelay: `${i * 120}ms` }}
          />
        ))}
      </span>
      <span className={moving ? "text-foreground" : "text-muted-foreground"}>{label}</span>
    </div>
  );
}

/** A button that plays a chime, so a listener can check their speakers or headphones. */
export function TestSoundButton({ volume }: { volume: number }) {
  const [played, setPlayed] = useState<null | boolean>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => setPlayed(playChime(volume))}>
        <Speaker className="w-4 h-4 mr-1.5" /> Test sound
      </Button>
      {played === true && <span className="text-xs text-muted-foreground" data-test-sound-result>Did you hear a chime? If not, check your device's volume, mute switch or headphones.</span>}
      {played === false && <span className="text-xs text-destructive">This browser can't play a test sound.</span>}
    </div>
  );
}
