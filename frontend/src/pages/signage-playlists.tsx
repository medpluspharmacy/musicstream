import { FormEvent, useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, FileText, Globe, Image as ImageIcon, Megaphone, Pencil, Plus, Trash2, Video } from "lucide-react";
import {
  listAdPlaylists, createAdPlaylist, renameAdPlaylist, deleteAdPlaylist, listAdPlaylistItems, addAdPlaylistItem,
  setAdItemDuration, removeAdPlaylistItem, reorderAdPlaylist, listMedia, errorMessage,
  type AdPlaylist, type AdPlaylistItem, type MediaKind,
} from "@/lib";
import { formatSeconds } from "@/lib/signage";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, EmptyState, Input, LoadError, PageHeader } from "@/components/shared";

const SELECT = "flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";
const ICONS: Partial<Record<MediaKind, typeof Video>> = { image: ImageIcon, video: Video, document: FileText, webpage: Globe };
const KIND_NAME: Partial<Record<MediaKind, string>> = { image: "Image", video: "Video", document: "PDF", webpage: "Web page" };
const countItems = (n: number) => (n === 1 ? "1 item" : `${n} items`);

/** Seconds on screen, editable. Blank uses the default (a video then plays to its end). */
function DurationField({ item, onSave, busy }: { item: AdPlaylistItem; onSave: (v: number | null) => void; busy: boolean }) {
  const [value, setValue] = useState(item.durationSeconds?.toString() ?? "");
  useEffect(() => setValue(item.durationSeconds?.toString() ?? ""), [item.durationSeconds]);
  const placeholder = item.media.kind === "video" ? "Full" : String(item.media.durationSeconds);
  function commit() {
    const v = value.trim();
    const next = v === "" ? null : Number(v);
    if (next === item.durationSeconds) return;
    if (next !== null && (!Number.isInteger(next) || next < 1 || next > 3600)) { setValue(item.durationSeconds?.toString() ?? ""); return; }
    onSave(next);
  }
  return (
    <label className="flex items-center gap-1.5 text-sm text-muted-foreground shrink-0">
      <input
        type="number" min={1} max={3600} inputMode="numeric"
        value={value} placeholder={placeholder} disabled={busy}
        onChange={e => setValue(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        aria-label={`Seconds on screen for ${item.media.title}${item.media.kind === "document" ? ", per page" : ""}`}
        className="w-16 px-2 py-1.5 rounded-lg bg-background border border-border text-right tabular-nums text-foreground focus:border-primary focus:outline-none"
      />
      s{item.media.kind === "document" && <span className="hidden sm:inline">/page</span>}
    </label>
  );
}

function Items({ playlist, onChanged, onRename, onDelete }: {
  playlist: AdPlaylist; onChanged: () => void; onRename: (name: string) => void; onDelete: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [selected, setSelected] = useState("");
  const key = ["ad-playlist-items", playlist.id];
  const { data: items = [], isLoading, isError, error, refetch } = useQuery({ queryKey: key, queryFn: () => listAdPlaylistItems(playlist.id) });
  const { data: library = [] } = useQuery({ queryKey: ["media"], queryFn: listMedia });
  const media = library.filter(m => m.kind !== "audio");
  const changed = () => { qc.invalidateQueries({ queryKey: key }); onChanged(); };
  const onError = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const add = useMutation({ mutationFn: (mediaId: number) => addAdPlaylistItem(playlist.id, mediaId), onSuccess: () => { setSelected(""); changed(); }, onError: onError("Couldn't add") });
  const remove = useMutation({ mutationFn: (itemId: number) => removeAdPlaylistItem(playlist.id, itemId), onSuccess: changed, onError: onError("Couldn't remove") });
  const duration = useMutation({
    mutationFn: ({ id, v }: { id: number; v: number | null }) => setAdItemDuration(playlist.id, id, v),
    onSuccess: changed,
    onError: onError("Couldn't change the time"),
  });
  const reorder = useMutation({
    mutationFn: (ids: number[]) => reorderAdPlaylist(playlist.id, ids),
    onMutate: (ids) => qc.setQueryData<AdPlaylistItem[]>(key, old => old && ids.map(id => old.find(i => i.id === id)!)),
    onSettled: changed,
    onError: onError("Couldn't reorder"),
  });
  function move(index: number, delta: number) {
    const ids = items.map(i => i.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder.mutate(ids);
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-lg font-semibold truncate">{playlist.name}</h2>
        <div className="flex gap-1 shrink-0">
          <Button variant="ghost" size="sm" aria-label="Rename playlist" onClick={() => {
            const n = prompt("Playlist name", playlist.name);
            if (n?.trim() && n.trim() !== playlist.name) onRename(n.trim());
          }}><Pencil className="w-4 h-4" /></Button>
          <Button variant="ghost" size="sm" aria-label="Delete playlist" onClick={onDelete}><Trash2 className="w-4 h-4 text-destructive" /></Button>
        </div>
      </div>

      {media.length === 0 ? (
        <p className="text-sm text-muted-foreground mb-4">
          Nothing to show yet. <Link href="/media/images" className="text-primary font-medium hover:underline">Upload images</Link>,
          videos or PDFs, or <Link href="/media/web-pages" className="text-primary font-medium hover:underline">add a web page</Link>.
        </p>
      ) : (
        <form className="flex flex-col sm:flex-row gap-3 mb-4" onSubmit={e => { e.preventDefault(); if (selected) add.mutate(Number(selected)); }}>
          <select value={selected} onChange={e => setSelected(e.target.value)} className={SELECT} aria-label={`Media to add to ${playlist.name}`} required>
            <option value="">Choose from the media library…</option>
            {(["image", "video", "document", "webpage"] as MediaKind[]).map(k => {
              const of = media.filter(m => m.kind === k);
              return of.length ? (
                <optgroup key={k} label={`${KIND_NAME[k]}s`}>
                  {of.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                </optgroup>
              ) : null;
            })}
          </select>
          <Button type="submit" isLoading={add.isPending} className="shrink-0">Add to playlist</Button>
        </form>
      )}

      {isError ? (
        <LoadError what="this playlist" error={error} onRetry={() => refetch()} />
      ) : !isLoading && items.length === 0 ? (
        <EmptyState icon={Megaphone} title="This playlist is empty" description="Add images, videos, PDFs or web pages above. They play in order, then start again." />
      ) : (
        <div className="rounded-xl border border-border">
          <div className="px-4 py-2.5 border-b border-border text-sm text-muted-foreground flex flex-wrap justify-between gap-2">
            <span>{countItems(items.length)} · about {formatSeconds(playlist.totalSeconds)} per loop</span>
            <span>Seconds on screen: leave blank for the default</span>
          </div>
          <ol className="divide-y divide-border">
            {items.map((item, index) => {
              const Icon = ICONS[item.media.kind] ?? ImageIcon;
              return (
                <li key={item.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                  <span className="w-6 text-sm tabular-nums text-muted-foreground text-right">{index + 1}</span>
                  <Icon className="w-4 h-4 text-muted-foreground shrink-0" aria-label={KIND_NAME[item.media.kind]} />
                  <div className="flex-1 min-w-0">
                    <p className="truncate font-medium">{item.media.title}</p>
                    {item.media.kind === "webpage" && <p className="truncate text-xs text-muted-foreground">{item.media.url}</p>}
                  </div>
                  <DurationField item={item} busy={duration.isPending} onSave={v => duration.mutate({ id: item.id, v })} />
                  <div className="flex items-center shrink-0">
                    <Button variant="ghost" size="sm" aria-label="Move up" disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)}><ArrowUp className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="sm" aria-label="Move down" disabled={index === items.length - 1 || reorder.isPending} onClick={() => move(index, 1)}><ArrowDown className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="sm" aria-label={`Remove ${item.media.title}`} onClick={() => remove.mutate(item.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

export default function SignagePlaylists() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: playlists = [], isLoading, isError, error, refetch } = useQuery({ queryKey: ["ad-playlists"], queryFn: listAdPlaylists });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newName, setNewName] = useState("");
  useEffect(() => {
    if (playlists.length && !playlists.some(p => p.id === selectedId)) setSelectedId(playlists[0].id);
  }, [playlists, selectedId]);

  const refresh = () => ["ad-playlists", "media", "screens", "schedule-rules"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  const onError = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const create = useMutation({
    mutationFn: createAdPlaylist,
    onSuccess: (p) => {
      qc.setQueryData<AdPlaylist[]>(["ad-playlists"], old => (old ? [...old, p] : [p]));
      setNewName(""); setSelectedId(p.id); refresh();
      toast({ title: "Ad playlist created", description: "Add items, then choose where it plays under Screens or Schedules." });
    },
    onError: onError("Couldn't create the playlist"),
  });
  const rename = useMutation({ mutationFn: ({ id, name }: { id: number; name: string }) => renameAdPlaylist(id, name), onSuccess: refresh, onError: onError("Couldn't rename") });
  const remove = useMutation({ mutationFn: deleteAdPlaylist, onSuccess: () => { setSelectedId(null); refresh(); }, onError: onError("Couldn't delete") });
  const selected = playlists.find(p => p.id === selectedId);

  function onCreate(e: FormEvent) {
    e.preventDefault();
    if (newName.trim()) create.mutate(newName.trim());
  }

  return (
    <div>
      <PageHeader title="Ad playlists" description="Images, videos, PDFs and web pages that play in a loop on screens." />
      {isError ? (
        <LoadError what="the ad playlists" error={error} onRetry={() => refetch()} />
      ) : (
        <Card className="overflow-hidden">
          <div className="grid md:grid-cols-[16rem_1fr]">
            <div className="border-b md:border-b-0 md:border-r border-border p-3 space-y-1">
              {playlists.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  aria-current={p.id === selectedId}
                  className={`w-full text-left rounded-xl px-3 py-2 transition-colors ${p.id === selectedId ? "bg-primary/10 text-foreground" : "hover:bg-muted"}`}
                >
                  <p className="font-medium truncate">{p.name}</p>
                  <p className="text-xs text-muted-foreground">{countItems(p.itemCount)} · {formatSeconds(p.totalSeconds)}</p>
                </button>
              ))}
              <form onSubmit={onCreate} className="pt-2 flex gap-2">
                <Input placeholder="New ad playlist" aria-label="New ad playlist name" value={newName} maxLength={80} onChange={e => setNewName(e.target.value)} />
                <Button type="submit" size="sm" aria-label="Create ad playlist" isLoading={create.isPending} disabled={!newName.trim()}><Plus className="w-4 h-4" /></Button>
              </form>
            </div>
            <div className="p-5 min-w-0">
              {selected ? (
                <Items
                  key={selected.id}
                  playlist={selected}
                  onChanged={refresh}
                  onRename={name => rename.mutate({ id: selected.id, name })}
                  onDelete={() => {
                    if (confirm(`Delete "${selected.name}"? Schedule rules that play it are removed, and screens using it as their default show nothing until you pick another.`)) remove.mutate(selected.id);
                  }}
                />
              ) : !isLoading && (
                <EmptyState icon={Megaphone} title="No ad playlists yet" description="Name your first one on the left, e.g. Morning offers." />
              )}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
