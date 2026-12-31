import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive, MoveRight } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { getStorageSettings, saveStorageSettings, resetStorageSettings, getStorageMove, startStorageMove, errorMessage, type StorageSettings } from "@/lib";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, Input, Label, PageHeader, PasswordInput } from "@/components/shared";

const SELECT_CLASS = "w-full px-4 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:ring-primary/20 focus:outline-none focus:ring-4 transition-all duration-200 text-foreground";

function plural(n: number) {
  return n === 1 ? "1 file stays" : `${n} files stay`;
}

/**
 * Reads the region (or account) and bucket out of an address pasted from the
 * provider's console, e.g. https://my-bucket.nyc3.digitaloceanspaces.com.
 * Returns null when it isn't one of that provider's addresses. The server
 * still builds the address from the region, so this can't redirect the keys.
 */
function readStorageUrl(template: string, raw: string): { location: string; bucket: string } | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  // Spaces' CDN address points at the same bucket.
  const host = url.hostname.toLowerCase().replace(/\.cdn\.digitaloceanspaces\.com$/, ".digitaloceanspaces.com").split(".");
  const want = new URL(template.replace("{location}", "location-here")).hostname.split(".");
  const at = want.indexOf("location-here");
  if (at < 0) return null;
  const before = want.slice(0, at);
  const after = want.slice(at + 1);
  const end = host.length - after.length;
  const start = end - 1 - before.length;
  if (start < 0 || host.slice(end).join(".") !== after.join(".") || host.slice(start, end - 1).join(".") !== before.join(".")) return null;
  const location = host[end - 1];
  if (!/^[a-z0-9-]{2,40}$/.test(location)) return null;
  const bucket = host.slice(0, start).join(".") || decodeURIComponent(url.pathname.split("/")[1] ?? "");
  return { location, bucket };
}

function StorageForm({ settings }: { settings: StorageSettings }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const saved = settings.source === "saved";
  const [providerId, setProviderId] = useState(settings.provider);
  const [location, setLocation] = useState(settings.location);
  const [endpoint, setEndpoint] = useState(settings.endpoint);
  const [bucket, setBucket] = useState(settings.bucket);
  const [prefix, setPrefix] = useState(settings.prefix);
  const [accessKeyId, setAccessKeyId] = useState(settings.accessKeyId ?? "");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [forcePathStyle, setForcePathStyle] = useState(saved ? settings.forcePathStyle : true);
  const [error, setError] = useState<string | null>(null);
  // What's being typed or pasted into the storage URL; null shows the address built from the region.
  const [urlText, setUrlText] = useState<string | null>(null);

  const provider = settings.providers.find(p => p.id === providerId) ?? settings.providers[0];
  const isCustom = provider.id === "custom";
  const isBucket = provider.driver === "s3";
  const address = provider.endpointTemplate?.replace("{location}", location.trim() || `{${provider.locationLabel?.toLowerCase()}}`);
  const urlFromRegion = !!provider.endpointTemplate && !!provider.locationLabel;
  const urlUnreadable = urlText !== null && urlText.trim() !== "" && !readStorageUrl(provider.endpointTemplate ?? "", urlText);

  function onProviderChange(id: string) {
    setProviderId(id);
    setLocation("");
    setUrlText(null);
    setError(null);
  }

  function onUrlChange(value: string) {
    setUrlText(value);
    const read = provider.endpointTemplate ? readStorageUrl(provider.endpointTemplate, value) : null;
    if (!read) return;
    setLocation(read.location);
    if (read.bucket) setBucket(read.bucket);
  }

  function done(res: StorageSettings, title: string) {
    qc.setQueryData(["storage-settings"], res);
    ["storage-move", "media-health"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
    toast({ title });
  }

  const save = useMutation({
    mutationFn: () => saveStorageSettings({
      provider: provider.id, location, endpoint, bucket, prefix, accessKeyId,
      // A blank field keeps the saved key.
      secretAccessKey: secretAccessKey || undefined,
      forcePathStyle,
    }),
    onSuccess: (res) => {
      setSecretAccessKey("");
      done(res, `New uploads now go to ${provider.name}`);
    },
    onError: (err) => setError(errorMessage(err, "Couldn't save the storage settings.")),
  });

  const reset = useMutation({
    mutationFn: resetStorageSettings,
    onSuccess: (res) => done(res, "New uploads use the server's settings"),
    onError: (err) => setError(errorMessage(err, "Couldn't change the storage settings.")),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    save.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-4">
      <div>
        <Label>Provider</Label>
        <select className={SELECT_CLASS} value={providerId} onChange={e => onProviderChange(e.target.value)}>
          {settings.providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {provider.driver === "local" && (
        <p className="text-sm rounded-xl border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 px-4 py-3">
          Don't use this on DigitalOcean App Platform: its disk is wiped on every deploy, and the files go with it.
        </p>
      )}

      {isBucket && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {provider.locationLabel && (
              <div>
                <Label>{provider.locationLabel}</Label>
                <Input
                  list="storage-locations"
                  value={location}
                  onChange={e => { setLocation(e.target.value); setUrlText(null); }}
                  required={!isCustom}
                  autoComplete="off"
                />
                <datalist id="storage-locations">
                  {provider.locations.map(l => <option key={l} value={l} />)}
                </datalist>
              </div>
            )}
            <div>
              <Label>Bucket</Label>
              <Input value={bucket} onChange={e => setBucket(e.target.value)} required autoComplete="off" />
            </div>
          </div>

          <div>
            <Label htmlFor="storage-url">Storage URL</Label>
            {isCustom ? (
              <Input id="storage-url" type="url" placeholder="https://storage.example.com" value={endpoint} onChange={e => setEndpoint(e.target.value)} required />
            ) : urlFromRegion ? (
              <>
                <Input
                  id="storage-url"
                  value={urlText ?? (location.trim() ? address ?? "" : "")}
                  placeholder={address}
                  onChange={e => onUrlChange(e.target.value)}
                  // Once read, show the address the server will use.
                  onBlur={() => { if (!urlUnreadable) setUrlText(null); }}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={urlUnreadable}
                  aria-describedby="storage-url-help"
                />
                <p id="storage-url-help" className={`mt-1.5 text-xs ${urlUnreadable ? "text-destructive" : "text-muted-foreground"}`}>
                  {urlUnreadable
                    ? `That isn't a ${provider.name} address. It should look like ${provider.endpointTemplate?.replace("{location}", provider.locations[0] ?? provider.locationLabel!.toLowerCase().replace(/ /g, "-"))}.`
                    : `Paste the URL from ${provider.name} (with or without the bucket), or choose the ${provider.locationLabel!.toLowerCase()}. The ${provider.locationLabel!.toLowerCase()}${provider.id === "cloudflare-r2" ? "" : " and bucket"} are filled in for you.`}
                </p>
              </>
            ) : (
              <Input id="storage-url" value={address ?? ""} readOnly className="text-muted-foreground" />
            )}
          </div>

          <div>
            <Label>Folder <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input placeholder="e.g. production" value={prefix} onChange={e => setPrefix(e.target.value)} autoComplete="off" />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Access key</Label>
              <Input value={accessKeyId} onChange={e => setAccessKeyId(e.target.value)} required autoComplete="off" />
            </div>
            <div>
              <Label>Secret key</Label>
              <PasswordInput
                autoComplete="new-password"
                placeholder={settings.hasSecret ? "Leave blank to keep the saved key" : ""}
                value={secretAccessKey}
                onChange={e => setSecretAccessKey(e.target.value)}
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{provider.keyHelp} Keep the bucket private: listeners get files through this server.</p>

          {isCustom && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={forcePathStyle} onChange={e => setForcePathStyle(e.target.checked)} />
              Put the bucket in the path (needed for MinIO)
            </label>
          )}
        </>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" isLoading={save.isPending}>Test and save</Button>
        {saved && (
          <Button
            type="button"
            variant="ghost"
            isLoading={reset.isPending}
            onClick={() => { if (confirm("Send new uploads to the location in the server's settings? Files already uploaded stay where they are.")) reset.mutate(); }}
          >
            Use server settings
          </Button>
        )}
      </div>
    </form>
  );
}

function currentLocation(s: StorageSettings) {
  const name = s.providers.find(p => p.id === s.provider)?.name ?? s.provider;
  if (s.source === "environment" && s.provider === "custom") return `${s.bucket} (from the server's settings)`;
  if (s.provider === "local") return `this server's disk${s.source === "environment" ? " (from the server's settings)" : ""}`;
  if (s.source === "environment") return `${name} (from the server's settings)`;
  return s.bucket ? `${name}: ${s.bucket}` : name;
}

/** Brings files from earlier locations (e.g. the server's disk) into where new uploads go. */
function MoveFilesCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({
    queryKey: ["storage-move"],
    queryFn: getStorageMove,
    refetchInterval: q => (q.state.data?.running ? 1500 : false),
  });
  const start = useMutation({
    mutationFn: startStorageMove,
    onSuccess: (s) => { qc.setQueryData(["storage-move"], s); },
    onError: (err) => toast({ title: "Couldn't start moving files", description: errorMessage(err), variant: "destructive" }),
  });
  const [announced, setAnnounced] = useState<string | null>(null);
  if (data && !data.running && data.finishedAt && announced !== data.finishedAt) {
    setAnnounced(data.finishedAt);
    ["storage-settings", "media", "media-health"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  }
  if (!data || (data.remaining === 0 && !data.running && !data.finishedAt)) return null;

  return (
    <Card className="p-5 max-w-3xl mt-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center"><MoveRight className="w-5 h-5" /></div>
        <div>
          <p className="font-semibold">Move files here</p>
          <p className="text-sm text-muted-foreground">
            {data.remaining > 0
              ? `${data.remaining === 1 ? "1 file is" : `${data.remaining} files are`} still in an earlier location. Move them so an update can't lose them.`
              : "Every file is in the current location."}
          </p>
        </div>
      </div>
      {data.running ? (
        <div className="mt-4 space-y-2">
          <Progress value={data.total ? (data.done / data.total) * 100 : 0} />
          <p className="text-sm text-muted-foreground tabular-nums">Moving {data.done} of {data.total}…</p>
        </div>
      ) : (
        <>
          {data.finishedAt && (
            <p className="mt-3 text-sm" role="status">
              Last move: {data.moved} moved
              {data.missing > 0 && <>, <span className="text-destructive font-medium">{data.missing} already missing</span> (use Replace file in the Media Library)</>}
              {data.failed > 0 && <>, <span className="text-destructive font-medium">{data.failed} couldn't be moved</span> (try again)</>}.
            </p>
          )}
          {data.remaining > 0 && (
            <Button className="mt-4" isLoading={start.isPending} onClick={() => start.mutate()}>
              Move {data.remaining === 1 ? "1 file" : `${data.remaining} files`} here
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

export default function Settings() {
  const { data } = useQuery({ queryKey: ["storage-settings"], queryFn: getStorageSettings });

  return (
    <div>
      <PageHeader title="Storage" description="Where uploaded audio and video are kept." />
      <Card className="p-5 max-w-3xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <HardDrive className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold">Media storage</p>
            {data && <p className="text-sm text-muted-foreground truncate">New uploads go to {currentLocation(data)}</p>}
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-3">
          Saving tests the location with a small file, then sends new uploads there. Files already uploaded keep playing from where
          they are; use Move files here to bring them across. On DigitalOcean App Platform, use Spaces: the server's own disk is
          cleared on every update.
          {data && data.filesElsewhere > 0 && <> {plural(data.filesElsewhere)} in an earlier location.</>}
        </p>
        {data && <StorageForm key={`${data.source}:${data.provider}:${data.bucket}:${data.prefix}`} settings={data} />}
      </Card>
      <MoveFilesCard />
    </div>
  );
}
