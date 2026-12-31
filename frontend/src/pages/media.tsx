import { ChangeEvent, FormEvent, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Library, Music, Video, Trash2, Pencil, ListPlus, Play, X, Image as ImageIcon, FileText, Globe, ExternalLink, Upload, FileWarning, SlidersHorizontal } from "lucide-react";
import {
  listMedia, uploadMedia, renameMedia, updateWebPage, addWebPage, deleteMedia, addToPlaylistById, listPlaylists,
  listAdPlaylists, addAdPlaylistItem, replaceMediaFile, getMediaHealth, errorMessage, type MediaFile, type MediaKind, type User,
} from "@/lib";
import { StorageWarnings } from "@/components/storage-warnings";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { can } from "@/lib/roles";
import { formatBytes, formatDuration } from "@/lib/format";
import { resolveApiUrl } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, EmptyState, Input, Label, LoadError, PageHeader } from "@/components/shared";
import { Progress } from "@/components/ui/progress";
import { MediaPlaySettings, playSummary } from "@/components/media-play-settings";

/** Reads duration in the browser; also proves the file is playable before it's uploaded. */
function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(file.type.startsWith("video/") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    el.preload = "metadata";
    const done = () => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(el.duration) && el.duration > 0) resolve(el.duration);
      else reject(new Error("Couldn't read this file's length. Try exporting it as MP3 or MP4."));
    };
    el.onloadedmetadata = () => {
      // Some files (e.g. WebM from screen or phone recorders) don't state their length:
      // seeking far past the end makes the browser work it out.
      if (el.duration !== Infinity) return done();
      el.ondurationchange = () => { if (Number.isFinite(el.duration)) { el.ondurationchange = null; done(); } };
      el.currentTime = Number.MAX_SAFE_INTEGER;
      setTimeout(() => { if (el.ondurationchange) { el.ondurationchange = null; done(); } }, 10_000);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This file can't be played in a browser, so listeners couldn't hear it. Try MP3, AAC or MP4."));
    };
    el.src = url;
  });
}

const MAX_FILES = 5;

const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif";

/** One library, shown whole or by type. */
export const MEDIA_VIEWS: Record<"all" | MediaKind, { title: string; description: string; accept?: string; pick: string; empty: string }> = {
  all: {
    title: "All Media",
    description: "Music and jingles for the station, and images, videos, documents and web pages for screens.",
    accept: `audio/*,video/*,${IMAGE_TYPES},application/pdf`,
    pick: "Audio, video, images (JPEG, PNG, WebP, GIF) or PDF documents",
    empty: "Upload your first file above.",
  },
  image: { title: "Images", description: "Pictures for screens: posters, offers and menus.", accept: IMAGE_TYPES, pick: "JPEG, PNG, WebP or GIF images", empty: "Upload your first image above." },
  video: { title: "Videos", description: "Video adverts and clips, for screens or the station.", accept: "video/*", pick: "Video files (MP4 plays on the most screens)", empty: "Upload your first video above." },
  audio: { title: "Audio", description: "Music, jingles and audio adverts for the station.", accept: "audio/*", pick: "Audio files (MP3 or AAC)", empty: "Upload your first audio file above." },
  document: { title: "Documents", description: "PDFs for screens. Each page shows in turn.", accept: "application/pdf", pick: "PDF documents", empty: "Upload your first PDF above." },
  webpage: { title: "Web Pages", description: "Web pages shown full-screen on screens, such as a live menu or dashboard.", pick: "", empty: "Add your first web page above." },
};

/** What this account may upload: music admins audio and video, screen admins images, video and PDFs. */
function acceptFor(user: User | null) {
  const types: string[] = [];
  if (can(user, "station")) types.push("audio/*");
  types.push("video/*");
  if (can(user, "signage")) types.push(IMAGE_TYPES, "application/pdf");
  return types.join(",");
}
function pickFor(user: User | null) {
  if (can(user, "station") && can(user, "signage")) return MEDIA_VIEWS.all.pick;
  return can(user, "station") ? "Audio or video files" : "Images (JPEG, PNG, WebP, GIF), videos or PDF documents";
}

const KIND_ICONS: Record<MediaKind, typeof Music> = { audio: Music, video: Video, image: ImageIcon, document: FileText, webpage: Globe };
const KIND_LABELS: Record<MediaKind, string> = { audio: "Audio", video: "Video", image: "Image", document: "PDF", webpage: "Web page" };
const isAudioVideo = (f: File) => f.type.startsWith("audio/") || f.type.startsWith("video/");
const iconForFile = (f: File) => (f.type.startsWith("video/") ? Video : f.type.startsWith("audio/") ? Music : f.type === "application/pdf" ? FileText : ImageIcon);

interface PickedFile {
  id: number;
  file: File;
  title: string;
  /** 0–1 while uploading; null before or after. */
  progress: number | null;
  error: string | null;
}

let nextPickId = 1;
const titleFor = (f: File) => f.name.replace(/\.[^.]+$/, "");

function UploadCard({ accept, pick }: { accept: string; pick: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const update = (id: number, change: Partial<PickedFile>) =>
    setPicked(list => list.map(p => (p.id === id ? { ...p, ...change } : p)));

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? []);
    e.target.value = "";
    const room = MAX_FILES - picked.length;
    setNotice(chosen.length > room ? `You can upload ${MAX_FILES} files at a time, so only the first ${Math.max(room, 0)} were added.` : null);
    const added = chosen.slice(0, Math.max(room, 0)).map(file => ({ id: nextPickId++, file, title: titleFor(file), progress: null, error: null }));
    setPicked(list => [...list, ...added]);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (picked.length === 0) return;
    if (picked.some(p => !p.title.trim())) { setNotice("Give every file a title."); return; }
    setNotice(null);
    setUploading(true);
    let done = 0;
    // One at a time keeps each upload fast and the server's temp space small.
    for (const p of picked) {
      update(p.id, { error: null, progress: 0 });
      try {
        // Images and PDFs get a default time on screen; audio and video are checked they play.
        const durationSeconds = isAudioVideo(p.file) ? await readDuration(p.file) : undefined;
        await uploadMedia({ file: p.file, title: p.title.trim(), durationSeconds }, progress => update(p.id, { progress }));
        done++;
        setPicked(list => list.filter(x => x.id !== p.id));
        qc.invalidateQueries({ queryKey: ["media"] });
      } catch (err) {
        update(p.id, { progress: null, error: err instanceof Error ? err.message : "Upload failed" });
      }
    }
    setUploading(false);
    const failed = picked.length - done;
    if (done > 0) {
      toast({
        title: done === 1 ? "1 file uploaded" : `${done} files uploaded`,
        description: failed ? `${failed} didn't upload. See the reasons below.` : "They're in the library.",
        variant: failed ? "destructive" : undefined,
      });
    }
  }

  const full = picked.length >= MAX_FILES;

  return (
    <Card className="p-5 mb-6">
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <Label htmlFor="media-files">{pick} <span className="font-normal text-muted-foreground">(up to {MAX_FILES} at a time)</span></Label>
          <input
            id="media-files"
            ref={inputRef}
            type="file"
            accept={accept}
            multiple
            onChange={onPick}
            disabled={uploading || full}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-muted/70 disabled:opacity-50"
          />
        </div>

        {picked.length > 0 && (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {picked.map(p => (
              <li key={p.id} className="p-3 space-y-2">
                <div className="flex items-center gap-2">
                  {(() => { const I = iconForFile(p.file); return <I className="w-4 h-4 text-muted-foreground shrink-0" />; })()}
                  <Input
                    aria-label={`Title for ${p.file.name}`}
                    value={p.title}
                    onChange={e => update(p.id, { title: e.target.value })}
                    disabled={uploading}
                    required
                  />
                  <span className="text-xs text-muted-foreground tabular-nums shrink-0 w-16 text-right">{formatBytes(p.file.size)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${p.file.name}`}
                    disabled={uploading}
                    onClick={() => setPicked(list => list.filter(x => x.id !== p.id))}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground truncate pl-6">{p.file.name}</p>
                {p.progress !== null && (
                  <div className="flex items-center gap-3 pl-6">
                    <Progress value={p.progress * 100} className="flex-1" />
                    <span className="text-xs tabular-nums text-muted-foreground w-10 text-right">{Math.round(p.progress * 100)}%</span>
                  </div>
                )}
                {p.error && <p className="text-sm text-destructive pl-6">{p.error}</p>}
              </li>
            ))}
          </ul>
        )}

        {notice && <p className="text-sm text-amber-700 dark:text-amber-400">{notice}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={picked.length === 0} isLoading={uploading}>
            {picked.length > 1 ? `Upload ${picked.length} files` : "Upload"}
          </Button>
          {picked.length > 0 && !uploading && (
            <Button type="button" variant="ghost" onClick={() => { setPicked([]); setNotice(null); }}>Clear</Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function WebPageCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => addWebPage({ title: title.trim(), url: url.trim() }),
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: ["media"] });
      setTitle(""); setUrl("");
      toast({ title: "Web page added", description: m.title });
    },
    onError: (err) => setError(errorMessage(err, "Couldn't add the web page.")),
  });
  return (
    <Card className="p-5 mb-6">
      <form onSubmit={e => { e.preventDefault(); setError(null); add.mutate(); }} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="webpage-url">Address</Label>
            <Input id="webpage-url" type="url" placeholder="https://example.com/menu" value={url} onChange={e => setUrl(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="webpage-title">Name <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="webpage-title" placeholder="e.g. Lunch menu" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Some sites don't allow being shown inside another page, and then the screen skips them. Check it on a screen after adding it.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" isLoading={add.isPending}>Add web page</Button>
      </form>
    </Card>
  );
}

function MediaRow({ m }: { m: MediaFile }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [previewing, setPreviewing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["media"] });
    qc.invalidateQueries({ queryKey: ["playlist"] });
  };
  const onError = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });

  const { user } = useAuth();
  const music = can(user, "station") && (m.kind === "audio" || m.kind === "video");
  const screens = can(user, "signage") && m.kind !== "audio";
  const rename = useMutation({ mutationFn: (t: string) => renameMedia(m.id, t), onSuccess: refresh, onError: onError("Couldn't rename") });
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<number | null>(null);
  async function onReplace(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setReplacing(0);
      const durationSeconds = isAudioVideo(file) ? await readDuration(file) : undefined;
      await replaceMediaFile(m.id, { file, durationSeconds }, setReplacing);
      ["media", "media-health", "playlist-items", "ad-playlist-items", "now-playing", "station"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast({ title: "File replaced", description: `${m.title} keeps its place in every playlist.` });
    } catch (err) {
      toast({ title: "Couldn't replace the file", description: errorMessage(err), variant: "destructive" });
    } finally {
      setReplacing(null);
    }
  }
  const replaceAccept = m.kind === "audio" || m.kind === "video" ? "audio/*,video/*" : m.kind === "image" ? IMAGE_TYPES : "application/pdf";
  const editPage = useMutation({ mutationFn: (b: { title: string; url: string }) => updateWebPage(m.id, b), onSuccess: refresh, onError: onError("Couldn't update the web page") });
  const remove = useMutation({ mutationFn: () => deleteMedia(m.id), onSuccess: refresh, onError: onError("Couldn't delete") });
  const { data: playlists = [] } = useQuery({ queryKey: ["playlists"], queryFn: listPlaylists, enabled: music });
  const { data: adPlaylists = [] } = useQuery({ queryKey: ["ad-playlists"], queryFn: listAdPlaylists, enabled: screens });
  const addAd = useMutation({
    mutationFn: (p: { id: number; name: string }) => addAdPlaylistItem(p.id, m.id),
    onSuccess: (_r, p) => {
      qc.invalidateQueries({ queryKey: ["media"] });
      ["ad-playlists", "ad-playlist-items"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast({ title: `Added to ${p.name}`, description: m.title });
    },
    onError: onError("Couldn't add to the ad playlist"),
  });
  const add = useMutation({
    mutationFn: (p: { id: number; name: string }) => addToPlaylistById(p.id, m.id),
    onSuccess: (_r, p) => { refresh(); qc.invalidateQueries({ queryKey: ["playlists"] }); qc.invalidateQueries({ queryKey: ["playlist-items"] }); toast({ title: `Added to ${p.name}`, description: m.title }); },
    onError: onError("Couldn't add to playlist"),
  });
  const Icon = KIND_ICONS[m.kind] ?? Music;
  const canPreview = m.kind === "audio" || m.kind === "video" || m.kind === "image";
  const openHref = m.kind === "webpage" ? m.url : m.kind === "document" && m.streamUrl ? resolveApiUrl(m.streamUrl) : null;

  return (
    <li className="px-5 py-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{m.title}</p>
          <p className="text-xs text-muted-foreground truncate">
            {m.kind === "webpage"
              ? m.url
              : m.kind === "audio" || m.kind === "video"
                ? `${formatDuration(m.durationSeconds)} · ${formatBytes(m.sizeBytes)}`
                : `${KIND_LABELS[m.kind]} · ${formatBytes(m.sizeBytes)}`}
            {m.inPlaylist && <span className="ml-2 text-primary font-medium">In playlist</span>}
            {m.inAdPlaylist && <span className="ml-2 text-primary font-medium">On screens</span>}
            {m.missing && <span className="ml-2 text-destructive font-semibold inline-flex items-center gap-1"><FileWarning className="w-3.5 h-3.5" />Missing file</span>}
          </p>
          {music && playSummary(m) && <p className="text-xs text-primary truncate" data-play-summary>{playSummary(m)}</p>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canPreview && (
            <Button variant="ghost" size="sm" aria-label={previewing ? "Close preview" : "Preview"} onClick={() => setPreviewing(p => !p)}>
              {previewing ? <X className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </Button>
          )}
          {music && (
            <Button variant="ghost" size="sm" aria-label={`Play settings for ${m.title}`} title="Play settings" onClick={() => setSettingsOpen(true)}>
              <SlidersHorizontal className="w-4 h-4" />
            </Button>
          )}
          {openHref && (
            <a href={openHref} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab"
              className="inline-flex items-center justify-center rounded-xl px-3 py-1.5 hover:bg-muted">
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          {m.kind !== "webpage" && (
            <>
              <input ref={replaceInput} type="file" accept={replaceAccept} className="hidden" onChange={onReplace} aria-label={`New file for ${m.title}`} />
              <Button variant={m.missing ? "outline" : "ghost"} size="sm" aria-label={`Replace file for ${m.title}`} title="Replace file"
                isLoading={replacing !== null} onClick={() => replaceInput.current?.click()}>
                <Upload className="w-4 h-4" />{m.missing && <span className="ml-1.5">Replace file</span>}
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" aria-label={m.kind === "webpage" ? "Edit" : "Rename"} onClick={() => {
            const t = prompt("Name", m.title);
            if (t === null) return;
            if (m.kind === "webpage") {
              const u = prompt("Web page address", m.url ?? "");
              if (u === null) return;
              if ((t.trim() && t.trim() !== m.title) || (u.trim() && u.trim() !== m.url)) editPage.mutate({ title: t.trim() || m.title, url: u.trim() || m.url! });
            } else if (t.trim() && t.trim() !== m.title) rename.mutate(t.trim());
          }}>
            <Pencil className="w-4 h-4" />
          </Button>
          {(music || screens) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="Add to playlist" isLoading={add.isPending || addAd.isPending}>
                  <ListPlus className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {music && (
                  <>
                    <DropdownMenuLabel>Music playlists</DropdownMenuLabel>
                    {playlists.map(p => (
                      <DropdownMenuItem key={p.id} onSelect={() => add.mutate(p)}>{p.name}</DropdownMenuItem>
                    ))}
                  </>
                )}
                {music && screens && <DropdownMenuSeparator />}
                {screens && (
                  <>
                    <DropdownMenuLabel>Ad playlists (screens)</DropdownMenuLabel>
                    {adPlaylists.length === 0 && (
                      <DropdownMenuItem asChild><Link href="/signage/playlists">Create an ad playlist…</Link></DropdownMenuItem>
                    )}
                    {adPlaylists.map(p => (
                      <DropdownMenuItem key={`ad-${p.id}`} onSelect={() => addAd.mutate(p)}>{p.name}</DropdownMenuItem>
                    ))}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button variant="ghost" size="sm" aria-label="Delete" onClick={() => {
            const where = [m.inPlaylist && "music playlists", m.inAdPlaylist && "ad playlists"].filter(Boolean).join(" and ");
            const warn = where ? ` It will also be removed from ${where}.` : "";
            if (confirm(`Delete "${m.title}"?${warn}`)) remove.mutate();
          }}>
            <Trash2 className="w-4 h-4 text-destructive" />
          </Button>
        </div>
      </div>
      {music && <MediaPlaySettings m={m} open={settingsOpen} onOpenChange={setSettingsOpen} />}
      {replacing !== null && (
        <div className="mt-3 flex items-center gap-3">
          <Progress value={replacing * 100} className="flex-1" />
          <span className="text-xs tabular-nums text-muted-foreground w-10 text-right">{Math.round(replacing * 100)}%</span>
        </div>
      )}
      {previewing && m.kind === "image" && m.streamUrl && (
        <img src={resolveApiUrl(m.streamUrl)} alt={m.title} className="mt-3 max-h-80 rounded-xl bg-muted object-contain" />
      )}
      {previewing && m.streamUrl && (m.kind === "audio" || m.kind === "video") && (
        <video
          src={resolveApiUrl(m.streamUrl)}
          controls
          autoPlay
          className={`mt-3 w-full rounded-xl bg-black ${m.kind === "audio" ? "h-12" : "max-h-80"}`}
        />
      )}
    </li>
  );
}

export default function Media({ kind = "all" }: { kind?: "all" | MediaKind }) {
  const { user } = useAuth();
  const { data: listed = [], isLoading, isError, error, refetch } = useQuery({ queryKey: ["media"], queryFn: listMedia });
  // The storage check may finish after the list loads; mark what it found straight away.
  const { data: health } = useQuery({ queryKey: ["media-health"], queryFn: getMediaHealth, staleTime: 60_000 });
  const all = useMemo(() => {
    if (!health) return listed;
    const gone = new Set(health.missing);
    return listed.map(m => (m.streamUrl && gone.has(m.id) !== m.missing ? { ...m, missing: gone.has(m.id) } : m));
  }, [listed, health]);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const view = MEDIA_VIEWS[kind];
  const ofKind = kind === "all" ? all : all.filter(m => m.kind === kind);
  const media = onlyMissing ? ofKind.filter(m => m.missing) : ofKind;

  return (
    <div>
      <PageHeader title={view.title} description={view.description} />
      <StorageWarnings onMissingClick={() => setOnlyMissing(true)} />
      {kind === "webpage" ? <WebPageCard /> : (
        <UploadCard key={kind} accept={kind === "all" ? acceptFor(user) : view.accept!} pick={kind === "all" ? pickFor(user) : view.pick} />
      )}
      {onlyMissing && (
        <p className="-mt-3 mb-4 text-sm">
          Showing only missing files. <button type="button" className="text-primary font-medium hover:underline" onClick={() => setOnlyMissing(false)}>Show everything</button>
        </p>
      )}
      {kind === "all" && can(user, "signage") && (
        <p className="-mt-3 mb-6 text-sm text-muted-foreground">
          To show a web page on screens, use <Link href="/media/web-pages" className="text-primary font-medium hover:underline">Web Pages</Link>.
        </p>
      )}
      {isError ? (
        <LoadError what="the media library" error={error} onRetry={() => refetch()} />
      ) : !isLoading && media.length === 0 ? (
        <EmptyState icon={kind === "all" ? Library : KIND_ICONS[kind]} title={`No ${kind === "all" ? "media" : view.title.toLowerCase()} yet`} description={view.empty} />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {media.map(m => <MediaRow key={m.id} m={m} />)}
          </ul>
        </Card>
      )}
    </div>
  );
}
