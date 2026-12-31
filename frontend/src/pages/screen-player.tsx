import { useCallback, useEffect, useRef, useState } from "react";
import { getBranding, type Branding, type MediaKind } from "@/lib";
import { resolveApiUrl } from "@/lib/utils";

/**
 * The full-screen player a TV or display opens at /screen. It has no user
 * account: it asks for a pairing code, an admin enters the code under Screens,
 * and from then on it proves who it is with the random key it was given.
 */

const KEY_STORAGE = "musicstream-screen-key";
const STATUS_POLL_MS = 4000;
const RETRY_MS = 30_000;
/** Reload now and then (between items) to pick up app updates and free memory. */
const RELOAD_AFTER_MS = 12 * 60 * 60 * 1000;

interface Item { id: number; mediaId: number; title: string; kind: MediaKind; mimeType: string; seconds: number | null; src: string }
interface Content { screen: { id: number; name: string }; playlist: { id: number; name: string } | null; items: Item[]; refreshSeconds: number }

const store = {
  get: () => { try { return localStorage.getItem(KEY_STORAGE); } catch { return null; } },
  set: (k: string) => { try { localStorage.setItem(KEY_STORAGE, k); } catch { /* private mode: pair again next time */ } },
  clear: () => { try { localStorage.removeItem(KEY_STORAGE); } catch { /* ignore */ } },
};

async function screenFetch(path: string, key: string | null, init: RequestInit = {}) {
  const headers: Record<string, string> = {};
  if (key) headers["X-Screen-Key"] = key;
  return fetch(resolveApiUrl(path), { ...init, headers, cache: "no-store" });
}

/** Items are "the same" if the same things play in the same order for the same time; links refresh separately. */
const signature = (c: Content) => JSON.stringify([c.playlist?.id ?? null, c.items.map(i => [i.id, i.mediaId, i.kind, i.seconds])]);

function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    const take = () => (navigator as any).wakeLock.request("screen").then((l: any) => { lock = l; }).catch(() => {});
    const onVisible = () => { if (document.visibilityState === "visible") take(); };
    take();
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); lock?.release().catch(() => {}); };
  }, [active]);
}

function ImageSlide({ src, seconds, onDone }: { src: string; seconds: number; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, seconds * 1000); return () => clearTimeout(t); }, [seconds, onDone]);
  return <img src={src} alt="" className="w-full h-full object-contain" onError={() => setTimeout(onDone, 1000)} />;
}

function VideoSlide({ src, seconds, onDone }: { src: string; seconds: number | null; onDone: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    // Try with sound; browsers block that until someone has tapped the screen, so fall back to muted.
    v.muted = false;
    v.play().catch(() => { v.muted = true; v.play().catch(() => setTimeout(onDone, 1000)); });
    if (!seconds) return undefined;
    const t = setTimeout(onDone, seconds * 1000);
    return () => clearTimeout(t);
  }, [seconds, onDone]);
  return <video ref={ref} src={src} playsInline className="w-full h-full object-contain bg-black" onEnded={onDone} onError={() => setTimeout(onDone, 1000)} />;
}

function WebSlide({ src, seconds, onDone }: { src: string; seconds: number; onDone: () => void }) {
  // Never frame this app itself: a page from here could read the screen's key.
  const sameOrigin = (() => { try { return new URL(src).origin === window.location.origin; } catch { return true; } })();
  useEffect(() => { const t = setTimeout(onDone, (sameOrigin ? 1 : seconds) * 1000); return () => clearTimeout(t); }, [seconds, onDone, sameOrigin]);
  if (sameOrigin) return null;
  return (
    <iframe
      src={src}
      title="Web page"
      className="w-full h-full border-0 bg-white"
      sandbox="allow-scripts allow-same-origin allow-forms"
      referrerPolicy="no-referrer"
      allow="autoplay"
    />
  );
}

/** PDFs render with PDF.js (TV browsers often can't show them), one page at a time. */
function DocumentSlide({ src, seconds, onDone }: { src: string; seconds: number; onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let doc: { numPages: number; getPage: (n: number) => Promise<any>; destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        doc = await pdfjs.getDocument({ url: src, isEvalSupported: false }).promise;
        for (let n = 1; n <= doc.numPages && !cancelled; n++) {
          const page = await doc.getPage(n);
          const c = canvas.current;
          if (!c || cancelled) return;
          const base = page.getViewport({ scale: 1 });
          const ratio = window.devicePixelRatio || 1;
          const scale = Math.min(window.innerWidth / base.width, window.innerHeight / base.height) * ratio;
          const viewport = page.getViewport({ scale });
          c.width = Math.floor(viewport.width);
          c.height = Math.floor(viewport.height);
          c.style.width = `${Math.floor(viewport.width / ratio)}px`;
          c.style.height = `${Math.floor(viewport.height / ratio)}px`;
          await page.render({ canvasContext: c.getContext("2d")!, viewport }).promise;
          await new Promise<void>(r => { timer = setTimeout(r, seconds * 1000); });
        }
        if (!cancelled) onDone();
      } catch {
        if (!cancelled) timer = setTimeout(onDone, 1000);
      }
    })();
    return () => { cancelled = true; clearTimeout(timer); doc?.destroy().catch(() => {}); };
  }, [src, seconds, onDone]);
  return <div className="w-full h-full flex items-center justify-center bg-white"><canvas ref={canvas} /></div>;
}

function Slide({ item, src, onDone }: { item: Item; src: string; onDone: () => void }) {
  const seconds = item.seconds ?? 10;
  switch (item.kind) {
    case "image": return <ImageSlide src={src} seconds={seconds} onDone={onDone} />;
    case "video": return <VideoSlide src={src} seconds={item.seconds} onDone={onDone} />;
    case "webpage": return <WebSlide src={src} seconds={seconds} onDone={onDone} />;
    case "document": return <DocumentSlide src={src} seconds={seconds} onDone={onDone} />;
    default: return <ImageSlide src="" seconds={1} onDone={onDone} />;
  }
}

function Brand({ branding, children }: { branding: Branding | null; children: React.ReactNode }) {
  return (
    <div className="h-full w-full flex flex-col items-center justify-center gap-8 bg-[#0b1020] text-white text-center px-8">
      {branding?.logoUrl && <img src={resolveApiUrl(branding.logoUrl)} alt={branding.companyName} className="max-h-24 max-w-[60vw] rounded-2xl bg-white p-4" />}
      {children}
    </div>
  );
}

export default function ScreenPlayer() {
  const [phase, setPhase] = useState<"starting" | "pairing" | "playing">("starting");
  const [pairing, setPairing] = useState<{ code: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [branding, setBranding] = useState<Branding | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [playing, setPlaying] = useState<{ items: Item[]; index: number; cycle: number }>({ items: [], index: 0, cycle: 0 });
  const keyRef = useRef<string | null>(store.get());
  const pendingRef = useRef<Content | null>(null);
  const latestSrc = useRef(new Map<number, string>());
  const sigRef = useRef<string>("");
  const startedAt = useRef(Date.now());

  useWakeLock(phase === "playing");
  useEffect(() => { getBranding().then(setBranding).catch(() => {}); }, []);
  useEffect(() => { document.title = "Screen"; }, []);

  const requestCode = useCallback(async () => {
    keyRef.current = null;
    store.clear();
    try {
      const r = await screenFetch("/api/screen/pair", null, { method: "POST" });
      const body = await r.json().catch(() => null);
      if (!r.ok) { setNotice(body?.error ?? "Couldn't get a pairing code. Retrying…"); setTimeout(requestCode, RETRY_MS); return; }
      keyRef.current = body.deviceKey;
      store.set(body.deviceKey);
      setPairing({ code: body.code });
      setNotice(null);
      setPhase("pairing");
    } catch {
      setNotice("No connection. Retrying…");
      setTimeout(requestCode, RETRY_MS / 3);
    }
  }, []);

  // Start: carry on as the saved screen, or ask for a code.
  useEffect(() => {
    (async () => {
      if (!keyRef.current) return requestCode();
      try {
        const r = await screenFetch("/api/screen/status", keyRef.current);
        if (r.status === 401) return requestCode();
        const s = await r.json();
        if (s.status === "paired") setPhase("playing");
        else if (s.status === "pending") { setPairing({ code: s.code }); setPhase("pairing"); }
        else requestCode();
      } catch {
        // Offline at start-up: assume still paired and keep trying.
        setPhase("playing");
      }
    })();
  }, [requestCode]);

  // While showing a code, wait for an admin to enter it.
  useEffect(() => {
    if (phase !== "pairing") return;
    const t = setInterval(async () => {
      try {
        const r = await screenFetch("/api/screen/status", keyRef.current);
        if (r.status === 401) return requestCode();
        const s = await r.json();
        if (s.status === "paired") setPhase("playing");
        else if (s.status === "expired") requestCode();
      } catch { /* try again next tick */ }
    }, STATUS_POLL_MS);
    return () => clearInterval(t);
  }, [phase, requestCode]);

  // While playing, check in regularly for what to play. A change waits for the current item to finish.
  useEffect(() => {
    if (phase !== "playing") return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const load = async () => {
      let next = 60;
      try {
        const r = await screenFetch("/api/screen/content", keyRef.current);
        if (r.status === 401) { setPhase("starting"); requestCode(); return; }
        if (r.ok) {
          const c: Content = await r.json();
          next = c.refreshSeconds || 60;
          c.items.forEach(i => latestSrc.current.set(i.id, i.src));
          setContent(c);
          const sig = signature(c);
          if (sig !== sigRef.current) {
            sigRef.current = sig;
            pendingRef.current = c;
            setPlaying(p => (p.items.length === 0 ? { items: c.items, index: 0, cycle: p.cycle + 1 } : p));
          }
          setNotice(null);
        }
      } catch {
        setNotice("offline");
      }
      if (!stopped) timer = setTimeout(load, next * 1000);
    };
    load();
    return () => { stopped = true; clearTimeout(timer); };
  }, [phase, requestCode]);

  const advance = useCallback(() => {
    if (Date.now() - startedAt.current > RELOAD_AFTER_MS && navigator.onLine) { window.location.reload(); return; }
    setPlaying(p => {
      const pending = pendingRef.current;
      if (pending && pending.items !== p.items) {
        pendingRef.current = null;
        return { items: pending.items, index: 0, cycle: p.cycle + 1 };
      }
      pendingRef.current = null;
      if (!p.items.length) return p;
      return { items: p.items, index: (p.index + 1) % p.items.length, cycle: p.cycle + 1 };
    });
  }, []);

  const goFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const item = playing.items[playing.index];
  const src = item ? resolveApiUrl(latestSrc.current.get(item.id) ?? item.src) : "";
  const webSrc = item?.kind === "webpage" ? (latestSrc.current.get(item.id) ?? item.src) : src;

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none" onClick={goFullscreen} style={{ cursor: phase === "playing" ? "none" : "default" }}>
      <style>{"@keyframes screen-fade{from{opacity:0}to{opacity:1}}.screen-fade{animation:screen-fade .6s ease-out}"}</style>
      {phase === "starting" && <Brand branding={branding}><p className="text-2xl opacity-70">Starting…</p></Brand>}

      {phase === "pairing" && (
        <Brand branding={branding}>
          <div>
            <p className="text-2xl md:text-3xl font-medium opacity-80">Add this screen in the dashboard under Screens, with this code:</p>
            <p className="mt-6 font-mono font-bold tracking-[0.3em] text-7xl md:text-9xl" aria-label={`Pairing code ${pairing?.code.split("").join(" ")}`}>{pairing?.code}</p>
            <p className="mt-6 text-lg opacity-60">The code changes every 15 minutes. Tap the screen to go full screen.</p>
          </div>
          {notice && <p className="text-lg text-amber-300">{notice}</p>}
        </Brand>
      )}

      {phase === "playing" && (item ? (
        <div key={playing.cycle} className="screen-fade w-full h-full">
          <Slide item={item} src={item.kind === "webpage" ? webSrc : src} onDone={advance} />
        </div>
      ) : (
        <Brand branding={branding}>
          <div>
            <p className="text-3xl font-semibold">{content?.screen.name ?? branding?.companyName ?? ""}</p>
            <p className="mt-3 text-xl opacity-60">{content ? "Nothing is scheduled to play right now." : "Connecting…"}</p>
          </div>
        </Brand>
      ))}

      {phase === "playing" && notice === "offline" && (
        <span className="absolute bottom-2 right-3 text-xs text-white/40" aria-live="polite">offline</span>
      )}
    </div>
  );
}
