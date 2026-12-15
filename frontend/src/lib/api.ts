// Typed API client. Add one function per backend endpoint, mirroring the
// routes in backend/src/routes/.
import { customFetch, ApiError } from "./custom-fetch";
import { resolveApiUrl } from "./utils";

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  totpEnabled: boolean;
  approvalStatus: ApprovalStatus;
  /** Admin areas this account can manage; the super admin has all of them. */
  permissions: Permission[];
  createdAt: string;
  /** Listeners list only: matched by a blocked domain or email. */
  blocked?: boolean;
}

export type ApprovalStatus = "pending" | "approved" | "declined";
export type Permission = "station" | "listeners" | "integrations";

export interface Session {
  token: string;
  user: User;
}

/** Returned by login/register: the password step passed, a second factor is needed. */
export interface PendingSignIn {
  requires2FA: boolean;
  requires2FASetup: boolean;
  pendingToken: string;
}

export interface DashboardSummary {
  listeners: number;
  activeListeners: number;
  pending2FA: number;
  newListenersThisWeek: number;
  mediaCount: number;
  pendingApproval: number;
  /** Password reset requests this admin can approve. */
  passwordResets: number;
  /** Listeners tuned in right now. */
  listeningNow: number;
  station: StationStatus;
}

export type StationSource = "playlist" | "azuracast";

export interface StationStatus {
  live: boolean;
  startedAt: string | null;
  source: StationSource;
  /** Station short name when AzuraCast is connected. */
  azuracastStation: string | null;
  /** Items and length of today's programme. */
  itemCount: number;
  totalDurationSeconds: number;
  /** Today in the station's time zone, and its queue of playlists. */
  today: { date: string; weekday: number; playlists: { id: number; name: string }[] };
  timezone: string;
  playback: PlaybackSettings;
}

/** How the playlist plays, for every listener. */
export interface PlaybackSettings {
  /** Seconds each item overlaps the next, 0–12. */
  crossfadeSeconds: number;
  /** Players load the next item early so it starts without a gap. */
  gapless: boolean;
}

export type MediaKind = "audio" | "video";

export interface MediaFile {
  id: number;
  title: string;
  kind: MediaKind;
  provider: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  originalName: string | null;
  createdAt: string;
  inPlaylist: boolean;
  streamUrl: string;
}

export interface PlaylistItem {
  id: number;
  position: number;
  media: { id: number; title: string; kind: MediaKind; durationSeconds: number };
}

export interface NowPlaying {
  live: boolean;
  source: StationSource;
  serverTime: string;
  /** Set when the station is live on AzuraCast; `current` is then null. */
  stream: {
    stationName: string;
    title: string;
    artist: string;
    liveDj: string | null;
    elapsedSeconds: number;
    durationSeconds: number;
    streamUrl: string;
    artUrl: string | null;
  } | null;
  /** True when AzuraCast couldn't be reached; the player retries on the next poll. */
  unavailable?: boolean;
  current: {
    itemId: number;
    mediaId: number;
    title: string;
    kind: MediaKind;
    mimeType: string;
    durationSeconds: number;
    offsetSeconds: number;
    streamUrl: string;
    /** Seconds this item fades in over the previous one. */
    fadeInSeconds: number;
    /** Seconds it fades out under the next one. */
    fadeOutSeconds: number;
    /** When the next item starts, from `offsetSeconds`. */
    nextStartsInSeconds: number;
    playlistName: string;
  } | null;
  /** The item after `current`, so players can load it early. */
  next: {
    itemId: number;
    mediaId: number;
    title: string;
    kind: MediaKind;
    mimeType: string;
    durationSeconds: number;
    streamUrl: string;
  } | null;
  gapless: boolean;
  upNext: { title: string; kind: MediaKind; durationSeconds: number }[];
}

/** The server's `{ error }` message for a failed request, or a generic fallback. */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (err instanceof ApiError) {
    const data = err.data as { error?: unknown } | null;
    if (typeof data?.error === "string") return data.error;
  }
  return fallback;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

// --- auth
export const login = (body: { email: string; password: string }) =>
  customFetch<PendingSignIn>("/api/auth/login", json("POST", body));
/** Always succeeds the same way, whether or not the email exists. */
export const requestPasswordReset = (body: { email: string; newPassword: string; code: string }) =>
  customFetch<{ message: string }>("/api/auth/forgot-password", json("POST", body));
export const register = (body: { name: string; email: string; password: string }) =>
  customFetch<PendingSignIn>("/api/auth/register", json("POST", body));
export const setup2FA = (pendingToken: string) =>
  customFetch<{ qrDataUrl: string; secret: string }>("/api/auth/2fa/setup", json("POST", { pendingToken }));
export const enable2FA = (pendingToken: string, code: string) =>
  customFetch<Session>("/api/auth/2fa/enable", json("POST", { pendingToken, code }));
export const verify2FA = (pendingToken: string, code: string) =>
  customFetch<Session>("/api/auth/2fa/verify", json("POST", { pendingToken, code }));
export const getMe = (options?: RequestInit) =>
  customFetch<User>("/api/auth/me", { ...options, method: "GET" });
export const logoutSession = () => customFetch<{ success: boolean }>("/api/auth/logout", json("POST"));

// --- dashboard
export const getDashboardSummary = () => customFetch<DashboardSummary>("/api/dashboard/summary");


// --- listeners
export const listListeners = () => customFetch<User[]>("/api/admin/listeners");
export const setListenerActive = (id: number, isActive: boolean) =>
  customFetch<User>(`/api/admin/listeners/${id}`, json("PATCH", { isActive }));
export const resetListener2FA = (id: number) => customFetch<User>(`/api/admin/listeners/${id}/reset-2fa`, json("POST"));
export const approveListener = (id: number) => customFetch<User>(`/api/admin/listeners/${id}/approve`, json("POST"));
export const declineListener = (id: number) => customFetch<User>(`/api/admin/listeners/${id}/decline`, json("POST"));
export interface PasswordResetRequest {
  id: number;
  createdAt: string;
  expiresAt: string;
  /** The requester gave a correct authenticator code. False only for accounts that never set up 2FA. */
  verifiedWith2fa: boolean;
  user: { id: number; name: string; email: string; role: string };
}
export interface DecidedPasswordReset extends PasswordResetRequest {
  status: "approved" | "declined";
  decidedAt: string;
  decidedBy: { id: number; name: string } | null;
}
/** Approved and declined requests from the last 30 days. */
export const listRecentPasswordResets = () => customFetch<DecidedPasswordReset[]>("/api/admin/password-resets/recent");
export const listPasswordResets = () => customFetch<PasswordResetRequest[]>("/api/admin/password-resets");
export const approvePasswordReset = (id: number) => customFetch<{ id: number; status: string }>(`/api/admin/password-resets/${id}/approve`, json("POST"));
export const declinePasswordReset = (id: number) => customFetch<{ id: number; status: string }>(`/api/admin/password-resets/${id}/decline`, json("POST"));
export interface ConnectedListener {
  id: number;
  name: string;
  email: string;
  /** True when tuned in; false when the Listen page is open but not playing. */
  listening: boolean;
  connectedSince: string;
  listeningSince: string | null;
  lastSeenAt: string;
}
export const listConnectedListeners = () => customFetch<ConnectedListener[]>("/api/admin/listeners/connected");
export const signOutListener = (id: number) => customFetch<User>(`/api/admin/listeners/${id}/sign-out`, json("POST"));

// --- blocklist (listener domains and emails)
export type BlockKind = "domain" | "email";
export interface BlocklistEntry {
  id: number;
  kind: BlockKind;
  value: string;
  reason: string | null;
  createdAt: string;
  createdBy: { id: number; name: string } | null;
  /** Listener accounts this entry matches. */
  listeners: number;
}
export const listBlocklist = () => customFetch<BlocklistEntry[]>("/api/admin/blocklist");
export const addBlocklistEntry = (body: { kind: BlockKind; value: string; reason?: string }) =>
  customFetch<BlocklistEntry & { signedOut: number }>("/api/admin/blocklist", json("POST", body));
export const removeBlocklistEntry = (id: number) => customFetch<{ success: boolean }>(`/api/admin/blocklist/${id}`, json("DELETE"));

// --- admin team (super admin only)
export const listAdmins = () => customFetch<User[]>("/api/admin/team");
export const promoteAdmin = (userId: number, permissions: Permission[]) =>
  customFetch<User>("/api/admin/team", json("POST", { userId, permissions }));
export const updateAdminPermissions = (id: number, permissions: Permission[]) =>
  customFetch<User>(`/api/admin/team/${id}`, json("PATCH", { permissions }));
export const removeAdmin = (id: number) => customFetch<User>(`/api/admin/team/${id}`, json("DELETE"));

// --- media library
export const listMedia = () => customFetch<MediaFile[]>("/api/admin/media");
export const renameMedia = (id: number, title: string) => customFetch<MediaFile>(`/api/admin/media/${id}`, json("PATCH", { title }));
export const deleteMedia = (id: number) => customFetch<{ success: boolean }>(`/api/admin/media/${id}`, json("DELETE"));

/** Uploads with XHR (not fetch) so large videos can report progress. */
export function uploadMedia(
  input: { file: File; title: string; durationSeconds: number },
  onProgress: (fraction: number) => void,
): Promise<MediaFile> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("title", input.title);
    form.append("durationSeconds", String(input.durationSeconds));
    form.append("file", input.file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", resolveApiUrl("/api/admin/media"));
    const token = localStorage.getItem("token");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let body: any = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(body?.error ?? "Upload failed"));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(form);
  });
}

// --- playlist + station
export const listPlaylist = () => customFetch<PlaylistItem[]>("/api/admin/playlist");
export const addToPlaylist = (mediaId: number) => customFetch<PlaylistItem>("/api/admin/playlist", json("POST", { mediaId }));
export const removeFromPlaylist = (id: number) => customFetch<{ success: boolean }>(`/api/admin/playlist/${id}`, json("DELETE"));
// --- playlists + weekly schedule
export interface PlaylistSummary {
  id: number;
  name: string;
  itemCount: number;
  totalDurationSeconds: number;
  /** 0 = Sunday ... 6 = Saturday, 7 = the default queue. */
  scheduledDays: number[];
}
export interface Schedule {
  timezone: string;
  today: StationStatus["today"];
  /** Day ("0"-"6", "7" = default) to playlist ids in play order. */
  days: Record<string, number[]>;
}
export const listPlaylists = () => customFetch<PlaylistSummary[]>("/api/admin/playlists");
export const createPlaylist = (name: string) => customFetch<PlaylistSummary>("/api/admin/playlists", json("POST", { name }));
export const renamePlaylist = (id: number, name: string) => customFetch<{ id: number; name: string }>(`/api/admin/playlists/${id}`, json("PATCH", { name }));
export const deletePlaylist = (id: number) => customFetch<{ success: boolean }>(`/api/admin/playlists/${id}`, json("DELETE"));
export const listPlaylistItems = (id: number) => customFetch<PlaylistItem[]>(`/api/admin/playlists/${id}/items`);
export const addToPlaylistById = (id: number, mediaId: number) => customFetch<PlaylistItem>(`/api/admin/playlists/${id}/items`, json("POST", { mediaId }));
export const reorderPlaylistItems = (id: number, itemIds: number[]) => customFetch<PlaylistItem[]>(`/api/admin/playlists/${id}/items/order`, json("PUT", { itemIds }));
export const removePlaylistItem = (id: number, itemId: number) => customFetch<{ success: boolean }>(`/api/admin/playlists/${id}/items/${itemId}`, json("DELETE"));
export const getSchedule = () => customFetch<Schedule>("/api/admin/schedule");
export const saveSchedule = (body: { timezone?: string; days: Record<string, number[]> }) => customFetch<Schedule>("/api/admin/schedule", json("PUT", body));
export const reorderPlaylist = (itemIds: number[]) =>
  customFetch<PlaylistItem[]>("/api/admin/playlist/order", json("PUT", { itemIds }));
export const getStationStatus = () => customFetch<StationStatus>("/api/admin/station");
export const startStation = () => customFetch<StationStatus>("/api/admin/station/start", json("POST"));
export const stopStation = () => customFetch<StationStatus>("/api/admin/station/stop", json("POST"));
export const setPlayback = (settings: PlaybackSettings) =>
  customFetch<StationStatus>("/api/admin/station/playback", json("PUT", settings));
export const setStationSource = (source: StationSource) =>
  customFetch<StationStatus>("/api/admin/station/source", json("PUT", { source }));
/** `listening` tells the server the player is tuned in, for the admins' Connected list. */
export const getNowPlaying = (listening = false) =>
  customFetch<NowPlaying>(`/api/station/now-playing${listening ? "?listening=1" : ""}`);

// --- integrations
export interface AzuraCastConnection {
  connected: boolean;
  baseUrl: string | null;
  station: string | null;
  hasApiKey: boolean;
  preview?: { stationName: string; title: string; artist: string };
}
export const getAzuraCast = () => customFetch<AzuraCastConnection>("/api/admin/integrations/azuracast");
/** Leave `apiKey` undefined to keep the stored key; pass "" to remove it. */
export const saveAzuraCast = (body: { baseUrl: string; station: string; apiKey?: string }) =>
  customFetch<AzuraCastConnection>("/api/admin/integrations/azuracast", json("PUT", body));
export const disconnectAzuraCast = () => customFetch<AzuraCastConnection>("/api/admin/integrations/azuracast", json("DELETE"));

// --- settings
export interface StorageProvider {
  id: string;
  name: string;
  driver: "local" | "s3";
  endpointTemplate: string | null;
  locationLabel: string | null;
  locations: string[];
  keyHelp: string;
}
export interface StorageSettings {
  /** "saved" on the Settings page, or "environment" from the server's settings. */
  source: "saved" | "environment";
  provider: string;
  location: string;
  endpoint: string;
  bucket: string;
  prefix: string;
  accessKeyId: string | null;
  hasSecret: boolean;
  forcePathStyle: boolean;
  /** Uploaded files that stay in an earlier location. */
  filesElsewhere: number;
  providers: StorageProvider[];
}
export const getStorageSettings = () => customFetch<StorageSettings>("/api/admin/settings/storage");
/** Leave `secretAccessKey` undefined to keep the saved key. */
export const saveStorageSettings = (body: {
  provider: string; location: string; endpoint: string; bucket: string; prefix: string;
  accessKeyId: string; secretAccessKey?: string; forcePathStyle: boolean;
}) => customFetch<StorageSettings>("/api/admin/settings/storage", json("PUT", body));
export const resetStorageSettings = () => customFetch<StorageSettings>("/api/admin/settings/storage", json("DELETE"));

// --- branding
/** What every page shows: public, so the sign-in page can use it. */
export interface Branding {
  companyName: string;
  logoUrl: string | null;
  signInImages: string[];
  sidebarImage: string | null;
  bannerImage: string | null;
}
/** An image is referenced as "builtin:<file>" (shipped MedPlus images) or an uploaded image's id. */
export interface BrandingImage {
  ref: string;
  url: string;
  label: string;
  builtin: boolean;
}
export interface BrandingChoices {
  companyName: string;
  logo: string | null;
  signInImages: string[];
  sidebarImage: string | null;
  bannerImage: string | null;
}
export interface BrandingSettings extends BrandingChoices {
  maxSignInImages: number;
  library: BrandingImage[];
  defaults: BrandingChoices;
}
export const getBranding = () => customFetch<Branding>("/api/branding");
export const getBrandingSettings = () => customFetch<BrandingSettings>("/api/admin/branding");
export const saveBranding = (body: BrandingChoices) => customFetch<BrandingSettings>("/api/admin/branding", json("PUT", body));
export function uploadBrandingImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  return customFetch<{ ref: string; url: string }>("/api/admin/branding/images", { method: "POST", body: form });
}
