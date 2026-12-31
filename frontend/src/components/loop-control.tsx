import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Info, ListEnd, Repeat, Repeat1 } from "lucide-react";
import { setLoopMode, errorMessage, type LoopMode, type StationStatus } from "@/lib";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/shared";

const MODES: { value: LoopMode; label: string; icon: typeof Repeat }[] = [
  { value: "all", label: "Repeat all", icon: Repeat },
  { value: "one", label: "Repeat one", icon: Repeat1 },
  { value: "off", label: "Play once", icon: ListEnd },
];

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** One line saying what the loop mode is doing right now. */
export function loopSummary(s: StationStatus) {
  const { loop } = s;
  if (s.source === "azuracast") return "AzuraCast decides what plays next.";
  if (loop.mode === "one") return loop.repeating ? `Repeating “${loop.repeating.title}” until you change this.` : "Repeats one song.";
  if (loop.mode === "all" && loop.stopsAfter) {
    return `Plays today's queue up to “${loop.stopsAfter.title}”, then goes off air${loop.playOnceEndsAt ? ` at ${time(loop.playOnceEndsAt)}` : ""} (that song is set to stop the station).`;
  }
  if (loop.mode === "off") {
    return loop.playOnceEndsAt
      ? `Plays to the end of today's queue, then goes off air at ${time(loop.playOnceEndsAt)}.`
      : "Plays today's queue once, then goes off air.";
  }
  return "Today's queue plays to the end, then starts again from the top.";
}

/** Plain-words explanation of the loop and the continuous play that's active. */
function explain(s: StationStatus): string[] {
  const queue = s.today.playlists.map(p => p.name).join(" → ") || "nothing yet";
  const { crossfadeSeconds, gapless } = s.playback;
  const join = crossfadeSeconds > 0
    ? `the next one fades in over the last ${crossfadeSeconds} seconds (crossfade)`
    : gapless
      ? "the next one starts with no gap (gapless)"
      : "the next one starts after a short pause while it loads";
  const lines = [
    s.live
      ? "The station is live."
      : "The station is off air. These settings apply when you press Go live.",
    `Today's queue: ${queue}.`,
  ];
  if (s.loop.mode === "one") {
    lines.push(
      `Repeat one: ${s.loop.repeating ? `“${s.loop.repeating.title}”` : "the first song of today's queue"} plays again and again. The rest of the queue waits.`,
      "Continuous play: the song restarts as soon as it ends, with no button to press.",
      "It keeps repeating past midnight. Choose Repeat all to go back to the queue; it carries on from the same point in the song.",
    );
  } else if (s.loop.mode === "off") {
    lines.push(
      `Play once: the queue plays from where it is to the last song${s.loop.playOnceEndsAt ? `, finishing at ${time(s.loop.playOnceEndsAt)}` : ""}. Then the station goes off air by itself.`,
      `Continuous play: songs play one after another without stopping; when one ends, ${join}.`,
      "If it runs past midnight it still finishes today's queue. Press Go live to play it again.",
    );
  } else if (s.loop.stopsAfter) {
    lines.push(
      `Repeat all, but “${s.loop.stopsAfter.title}” is set to stop the station: the queue plays up to it${s.loop.playOnceEndsAt ? ` (around ${time(s.loop.playOnceEndsAt)})` : ""}, then the station goes off air. Change that in Media → Play settings.`,
      `Continuous play: songs play one after another without stopping; when one ends, ${join}.`,
    );
  } else {
    lines.push(
      "Repeat all: the queue plays from top to bottom, then starts again. It never stops by itself.",
      `Continuous play: songs play one after another without stopping; when one ends, ${join}.`,
      "At midnight the song playing finishes, then that day's queue starts from the top.",
    );
  }
  lines.push(
    "Songs set to repeat in Media → Play settings play that many times in a row; trimmed songs play only their chosen part.",
    "Everyone hears the same song at the same moment, like a radio. Someone who tunes in late joins mid-song.",
    "Editing playlists or changing these settings doesn't interrupt the song that's playing.",
  );
  return lines;
}

/** The loop mode picker and its "How it plays" explanation. For admins with the station permission. */
export function LoopControl({ status }: { status: StationStatus }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const azuracast = status.source === "azuracast";
  const save = useMutation({
    mutationFn: setLoopMode,
    onSuccess: (res) => {
      qc.setQueryData(["station"], res);
      ["now-playing", "dashboard-summary"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast({ title: MODES.find(m => m.value === res.loop.mode)!.label, description: loopSummary(res) });
    },
    onError: (err) => toast({ title: "Couldn't change the loop", description: errorMessage(err), variant: "destructive" }),
  });

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <p className="text-sm font-medium text-muted-foreground shrink-0 sm:w-24">Loop</p>
        <div className="inline-flex flex-wrap rounded-xl border border-border p-1 bg-muted/40" role="group" aria-label="Loop">
          {MODES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              disabled={save.isPending || azuracast}
              onClick={() => { if (value !== status.loop.mode) save.mutate(value); }}
              aria-pressed={status.loop.mode === value}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                status.loop.mode === value ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} aria-controls="how-it-plays" onClick={() => setOpen(o => !o)} className="self-start sm:self-auto">
          <Info className="w-4 h-4 mr-1.5" /> How it plays
        </Button>
      </div>
      <p className="text-xs text-muted-foreground mt-2 sm:pl-[6.75rem]" data-loop-summary>{loopSummary(status)}</p>
      {open && (
        <div id="how-it-plays" role="region" aria-label="How the station plays" className="mt-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
          {azuracast ? (
            <p className="text-sm">The station is playing your AzuraCast stream, so AzuraCast decides what plays and when. Loop applies when the station plays the Schedule.</p>
          ) : (
            <ul className="text-sm space-y-1.5 list-disc pl-4">
              {explain(status).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
