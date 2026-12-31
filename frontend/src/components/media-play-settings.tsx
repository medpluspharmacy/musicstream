import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Play, Square } from "lucide-react";
import { setMediaPlaySettings, errorMessage, type AfterPlay, type MediaFile } from "@/lib";
import { formatDuration } from "@/lib/format";
import { resolveApiUrl } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Button, Input, Label } from "@/components/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const MAX_REPEAT = 20;

/** "1:30", "1:30.5", "90" or "0:01:30" → seconds; NaN if it isn't a time. Empty → null. */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return NaN;
  return t.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}

/** Seconds → "1:30" or "1:30.5". */
export function showTime(seconds: number) {
  const tenth = Math.round(seconds * 10) / 10;
  const whole = formatDuration(Math.floor(tenth));
  const frac = Math.round((tenth % 1) * 10);
  return frac ? `${whole}.${frac}` : whole;
}

/** One line for the media list: how the item plays, if not just "the whole file, then the next". */
export function playSummary(m: MediaFile) {
  const parts: string[] = [];
  if (m.trimStartSeconds > 0 || m.trimEndSeconds !== null) parts.push(`plays ${formatDuration(m.playSeconds)} (${showTime(m.trimStartSeconds)}–${showTime(m.trimEndSeconds ?? m.durationSeconds)})`);
  if (m.afterPlay === "repeat") parts.push(`repeats ×${m.repeatCount}`);
  if (m.afterPlay === "stop") parts.push("stops the station");
  return parts.join(" · ");
}

/** Play settings for one audio or video item: which part plays, and what happens after it. */
export function MediaPlaySettings({ m, open, onOpenChange }: { m: MediaFile; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const player = useRef<HTMLVideoElement>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [afterPlay, setAfterPlay] = useState<AfterPlay>("next");
  const [repeat, setRepeat] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  // Start from what's saved each time it opens.
  useEffect(() => {
    if (!open) return;
    setStart(m.trimStartSeconds > 0 ? showTime(m.trimStartSeconds) : "");
    setEnd(m.trimEndSeconds !== null ? showTime(m.trimEndSeconds) : "");
    setAfterPlay(m.afterPlay);
    setRepeat(m.afterPlay === "repeat" ? m.repeatCount : 2);
    setError(null);
    setPreviewing(false);
  }, [open]);

  const startS = parseTime(start) ?? 0;
  const endS = parseTime(end);
  const valid = Number.isFinite(startS) && (endS === null || Number.isFinite(endS));
  const length = valid ? (endS ?? m.durationSeconds) - startS : NaN;

  // Plays the trimmed part once, stopping at the end point.
  function onTimeUpdate() {
    const e = player.current;
    if (!e || !previewing) return;
    const stopAt = endS ?? m.durationSeconds;
    if (e.currentTime >= stopAt) { e.pause(); setPreviewing(false); }
  }
  function preview() {
    const e = player.current;
    if (!e) return;
    if (previewing) { e.pause(); setPreviewing(false); return; }
    e.currentTime = Number.isFinite(startS) ? startS : 0;
    setPreviewing(true);
    e.play().catch(() => setPreviewing(false));
  }
  const here = () => showTime(player.current?.currentTime ?? 0);

  const save = useMutation({
    mutationFn: () => setMediaPlaySettings(m.id, {
      trimStartSeconds: startS,
      trimEndSeconds: endS,
      afterPlay,
      ...(afterPlay === "repeat" ? { repeatCount: repeat } : {}),
    }),
    onSuccess: () => {
      ["media", "playlists", "playlist-items", "now-playing", "station", "dashboard-summary"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast({ title: "Play settings saved", description: `${m.title}. What's playing now carries on.` });
      onOpenChange(false);
    },
    onError: (err) => setError(errorMessage(err, "Couldn't save the play settings.")),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!valid) { setError("Write times like 1:30 or 90 (seconds)."); return; }
    save.mutate();
  }

  const radio = "mt-0.5 accent-[hsl(var(--primary))]";
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) player.current?.pause(); onOpenChange(o); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Play settings</DialogTitle>
          <DialogDescription className="truncate">{m.title} · {formatDuration(m.durationSeconds)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-5">
          {m.streamUrl && (
            <video
              ref={player}
              src={resolveApiUrl(m.streamUrl)}
              controls
              preload="metadata"
              onTimeUpdate={onTimeUpdate}
              onPause={() => setPreviewing(false)}
              className={`w-full rounded-xl bg-black ${m.kind === "audio" ? "h-12" : "max-h-56"}`}
            />
          )}

          <fieldset>
            <legend className="font-medium">Play time</legend>
            <p className="text-xs text-muted-foreground mb-3">The part of the file the station plays. Play it above and use "Set to here", or type a time like 1:30.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="trim-start">Start at</Label>
                <div className="flex gap-2">
                  <Input id="trim-start" inputMode="decimal" placeholder="0:00" value={start} onChange={e => setStart(e.target.value)} autoComplete="off" />
                  <Button type="button" variant="outline" size="sm" onClick={() => setStart(here())}>Set to here</Button>
                </div>
              </div>
              <div>
                <Label htmlFor="trim-end">Stop at</Label>
                <div className="flex gap-2">
                  <Input id="trim-end" inputMode="decimal" placeholder={`End (${showTime(m.durationSeconds)})`} value={end} onChange={e => setEnd(e.target.value)} autoComplete="off" />
                  <Button type="button" variant="outline" size="sm" onClick={() => setEnd(here())}>Set to here</Button>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <Button type="button" variant="ghost" size="sm" onClick={preview} disabled={!valid || !m.streamUrl}>
                {previewing ? <><Square className="w-4 h-4 mr-1.5" /> Stop preview</> : <><Play className="w-4 h-4 mr-1.5" /> Preview play time</>}
              </Button>
              <span className={`tabular-nums ${valid && length >= 1 ? "text-muted-foreground" : "text-destructive"}`} data-play-length>
                {valid && length >= 1 ? `Plays ${showTime(length)} of ${showTime(m.durationSeconds)}` : "Stop must be at least 1 second after start"}
              </span>
              {(start || end) && (
                <button type="button" className="text-primary hover:underline" onClick={() => { setStart(""); setEnd(""); }}>Play the whole file</button>
              )}
            </div>
          </fieldset>

          <fieldset>
            <legend className="font-medium">After it plays</legend>
            <div className="mt-2 space-y-2.5 text-sm">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="radio" name="after-play" className={radio} checked={afterPlay === "next"} onChange={() => setAfterPlay("next")} />
                <span><span className="font-medium">Continue to the next song</span><span className="block text-muted-foreground">The playlist carries on as usual.</span></span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="radio" name="after-play" className={radio} checked={afterPlay === "repeat"} onChange={() => setAfterPlay("repeat")} />
                <span className="flex-1">
                  <span className="font-medium inline-flex items-center gap-2 flex-wrap">
                    Repeat it
                    <input type="number" min={2} max={MAX_REPEAT} value={repeat} aria-label="Times to play it"
                      onChange={e => { setRepeat(Math.max(2, Math.min(MAX_REPEAT, Math.round(Number(e.target.value) || 2)))); setAfterPlay("repeat"); }}
                      className="w-16 px-2 py-1 rounded-lg bg-background border border-border focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 tabular-nums" />
                    times in a row, then continue
                  </span>
                  <span className="block text-muted-foreground">Plays it {repeat} times back to back, then the playlist carries on.</span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="radio" name="after-play" className={radio} checked={afterPlay === "stop"} onChange={() => setAfterPlay("stop")} />
                <span><span className="font-medium">Stop the station</span><span className="block text-muted-foreground">Once it has played, the station goes off air. Press Go live to start again.</span></span>
              </label>
            </div>
          </fieldset>

          <p className="text-xs text-muted-foreground">
            Applies on the music station, in every playlist this {m.kind === "video" ? "video" : "song"} is in. The song playing now carries on without a jump.
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" isLoading={save.isPending}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
