import type { Permission, User } from "./api";

export const ADMIN_ROLES = ["admin", "super_admin"];

export const PERMISSION_LABELS: Record<Permission, { name: string; description: string }> = {
  station: { name: "Station", description: "Music playlists, going live and the station source, plus the media library" },
  listeners: { name: "Listeners", description: "Approve or decline sign-ups, deactivate accounts, reset 2FA" },
  integrations: { name: "Integrations", description: "Connect and manage AzuraCast" },
  signage: { name: "Screens", description: "Ad playlists, schedules and screens, plus the media library" },
};

export function isAdmin(user: User | null | undefined): boolean {
  return !!user && ADMIN_ROLES.includes(user.role);
}

export function isSuperAdmin(user: User | null | undefined): boolean {
  return user?.role === "super_admin";
}

/** Whether the user can manage an admin area. The server enforces the same rule. */
export function can(user: User | null | undefined, permission: Permission): boolean {
  return !!user && user.permissions.includes(permission);
}

/** Who can open a page: everyone, any admin, the super admin, the media library, or admins with a permission. */
export type Access = "everyone" | "admin" | "super_admin" | "media" | Permission;

export function canAccess(user: User, access: Access): boolean {
  if (access === "everyone") return true;
  if (access === "admin") return isAdmin(user);
  if (access === "super_admin") return isSuperAdmin(user);
  // The media library serves both the music station and the screens.
  if (access === "media") return can(user, "station") || can(user, "signage");
  return can(user, access);
}

export function roleLabel(user: User): string {
  if (user.role === "super_admin") return "Super admin";
  if (user.role === "admin") return "Admin";
  return "Listener";
}

/** Admins land on the dashboard; listeners go straight to the player. */
export function landingPath(user: User): string {
  return isAdmin(user) ? "/dashboard" : "/listen";
}

/** What a sub-admin's account is for: the music station, the TV screens, both, or neither. */
export type AccountType = "music-and-screens" | "music" | "screens" | "none";

export const ACCOUNT_TYPES: { id: AccountType; name: string; description: string; grants: Permission[] }[] = [
  { id: "music-and-screens", name: "Music and screens", description: "The music station and the TV screens, with all media", grants: ["station", "signage"] },
  { id: "music", name: "Music only", description: "Music playlists and the station; audio and video in the media library", grants: ["station"] },
  { id: "screens", name: "Screens (TV displays) only", description: "Ad playlists, schedules and screens; images, videos, PDFs and web pages", grants: ["signage"] },
  { id: "none", name: "Neither", description: "No music or screens, e.g. only approving listeners", grants: [] },
];

export function accountType(permissions: Permission[]): AccountType {
  const music = permissions.includes("station"), screens = permissions.includes("signage");
  return music && screens ? "music-and-screens" : music ? "music" : screens ? "screens" : "none";
}

/** Permissions that sit beside the account type. */
export const EXTRA_PERMISSIONS: Permission[] = ["listeners", "integrations"];
