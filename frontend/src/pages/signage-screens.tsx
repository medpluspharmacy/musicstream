import { FormEvent, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Monitor, Pencil, Trash2 } from "lucide-react";
import { listScreens, claimScreen, updateScreen, removeScreen, listAdPlaylists, errorMessage, type AdPlaylist, type Screen } from "@/lib";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, EmptyState, Input, Label, LoadError, PageHeader, StatusBadge } from "@/components/shared";

const SELECT = "w-full px-4 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";
const STATUS_COLORS = {
  online: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  offline: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-500/15 dark:text-slate-300 dark:border-slate-500/30",
};

function ago(iso: string | null) {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function PlaylistSelect({ id, value, playlists, onChange, disabled }: {
  id: string; value: number | null; playlists: AdPlaylist[]; onChange: (v: number | null) => void; disabled?: boolean;
}) {
  return (
    <select id={id} className={SELECT} value={value ?? ""} disabled={disabled} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Nothing (blank screen)</option>
      {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

function SetupCard({ playlists }: { playlists: AdPlaylist[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const playerUrl = `${window.location.origin}/screen`;
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [playlistId, setPlaylistId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const claim = useMutation({
    mutationFn: () => claimScreen({ code, name: name.trim(), defaultPlaylistId: playlistId }),
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ["screens"] });
      setCode(""); setName(""); setPlaylistId(null);
      toast({ title: `${s.name} added`, description: s.playing ? `Playing ${s.playing.name}.` : "Choose what it plays below." });
    },
    onError: (err) => setError(errorMessage(err, "Couldn't add the screen.")),
  });

  return (
    <Card className="p-5 mb-6">
      <p className="font-semibold text-lg">Add a screen</p>
      <ol className="mt-3 space-y-2 text-sm text-muted-foreground list-decimal pl-5">
        <li>
          On the TV or display, open the web browser and go to{" "}
          <span className="font-mono text-foreground break-all">{playerUrl}</span>
          <Button type="button" variant="ghost" size="sm" className="ml-1 align-middle" aria-label="Copy the screen address"
            onClick={() => navigator.clipboard?.writeText(playerUrl).then(() => toast({ title: "Address copied" }))}>
            <Copy className="w-3.5 h-3.5" />
          </Button>
        </li>
        <li>The screen shows a 6-character code. Type it below and give the screen a name.</li>
        <li>Tap the screen once to go full screen. It keeps playing after restarts and checks for changes every minute.</li>
      </ol>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); setError(null); claim.mutate(); }} className="mt-4 grid gap-4 md:grid-cols-3">
        <div>
          <Label htmlFor="screen-code">Code on the screen</Label>
          <Input id="screen-code" placeholder="K7M2QX" autoComplete="off" autoCapitalize="characters" maxLength={9}
            className="font-mono uppercase tracking-widest" value={code} onChange={e => setCode(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="screen-name">Screen name</Label>
          <Input id="screen-name" placeholder="e.g. Reception TV" maxLength={80} value={name} onChange={e => setName(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="screen-playlist">Plays by default</Label>
          <PlaylistSelect id="screen-playlist" value={playlistId} playlists={playlists} onChange={setPlaylistId} />
        </div>
        <div className="md:col-span-3 flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={claim.isPending}>Add screen</Button>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </form>
    </Card>
  );
}

function ScreenRow({ s, playlists }: { s: Screen; playlists: AdPlaylist[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const refresh = () => qc.invalidateQueries({ queryKey: ["screens"] });
  const onError = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const update = useMutation({ mutationFn: (b: { name?: string; defaultPlaylistId?: number | null }) => updateScreen(s.id, b), onSuccess: refresh, onError: onError("Couldn't update the screen") });
  const remove = useMutation({
    mutationFn: () => removeScreen(s.id),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ["schedule-rules"] }); toast({ title: `${s.name} removed`, description: "It shows a new pairing code." }); },
    onError: onError("Couldn't remove the screen"),
  });

  return (
    <li className="p-5 grid gap-4 md:grid-cols-[1fr_16rem_auto] md:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-semibold truncate">{s.name}</p>
          <StatusBadge status={s.online ? "online" : "offline"} colors={STATUS_COLORS} />
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          {s.playing
            ? <>Playing <span className="text-foreground font-medium">{s.playing.name}</span> {s.playing.source === "schedule" ? "from the schedule" : "(default)"}</>
            : "Nothing to play right now"}
          {!s.online && <> · last seen {ago(s.lastSeenAt)}</>}
        </p>
      </div>
      <div>
        <Label htmlFor={`default-${s.id}`} className="text-xs">Plays by default</Label>
        <PlaylistSelect id={`default-${s.id}`} value={s.defaultPlaylistId} playlists={playlists} disabled={update.isPending}
          onChange={v => update.mutate({ defaultPlaylistId: v })} />
      </div>
      <div className="flex gap-1 md:justify-end">
        <Button variant="ghost" size="sm" aria-label={`Rename ${s.name}`} onClick={() => {
          const n = prompt("Screen name", s.name);
          if (n?.trim() && n.trim() !== s.name) update.mutate({ name: n.trim() });
        }}><Pencil className="w-4 h-4" /></Button>
        <Button variant="ghost" size="sm" aria-label={`Remove ${s.name}`} isLoading={remove.isPending} onClick={() => {
          if (confirm(`Remove ${s.name}? It stops playing and shows a new pairing code. Schedule rules only for this screen are removed.`)) remove.mutate();
        }}><Trash2 className="w-4 h-4 text-destructive" /></Button>
      </div>
    </li>
  );
}

export default function SignageScreens() {
  const { data: screens = [], isLoading, isError, error, refetch } = useQuery({ queryKey: ["screens"], queryFn: listScreens, refetchInterval: 15_000 });
  const { data: playlists = [] } = useQuery({ queryKey: ["ad-playlists"], queryFn: listAdPlaylists });
  const online = screens.filter(s => s.online).length;

  return (
    <div>
      <PageHeader title="Screens" description="TVs and displays that play your ad playlists." />
      <SetupCard playlists={playlists} />
      {playlists.length === 0 && (
        <p className="-mt-3 mb-6 text-sm text-muted-foreground">
          You don't have an ad playlist yet. <Link href="/signage/playlists" className="text-primary font-medium hover:underline">Create one</Link> to give screens something to play.
        </p>
      )}
      {isError ? (
        <LoadError what="the screens" error={error} onRetry={() => refetch()} />
      ) : !isLoading && screens.length === 0 ? (
        <EmptyState icon={Monitor} title="No screens yet" description="Follow the steps above to add your first screen." />
      ) : (
        <Card>
          <div className="px-5 py-3 border-b border-border text-sm text-muted-foreground">{online} of {screens.length} online</div>
          <ul className="divide-y divide-border">
            {screens.map(s => <ScreenRow key={s.id} s={s} playlists={playlists} />)}
          </ul>
        </Card>
      )}
    </div>
  );
}
