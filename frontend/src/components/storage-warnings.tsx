import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileWarning } from "lucide-react";
import { getMediaHealth } from "@/lib";
import { useAuth } from "@/hooks/use-auth";
import { isSuperAdmin } from "@/lib/roles";

/**
 * Warns when uploads are going to a server disk that a deploy wipes, and when
 * files are already missing. Checking also tells the station to skip missing
 * files, so it keeps playing.
 */
export function StorageWarnings({ onMissingClick }: { onMissingClick?: () => void }) {
  const { user } = useAuth();
  const { data } = useQuery({ queryKey: ["media-health"], queryFn: getMediaHealth, staleTime: 60_000 });
  if (!data) return null;
  const superAdmin = isSuperAdmin(user);
  const missing = data.missing.length;
  return (
    <div className="space-y-3 mb-6">
      {data.storage.atRisk && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Uploads are being saved on the server's own disk</p>
            <p className="mt-0.5">
              DigitalOcean App Platform clears that disk on every update, so uploaded files disappear.{" "}
              {superAdmin
                ? <>Set up Spaces under <Link href="/settings/storage" className="font-semibold underline">Settings → Storage</Link>, then use <span className="font-semibold">Move files here</span>.</>
                : "Ask the super admin to set up Spaces under Settings → Storage."}
            </p>
          </div>
        </div>
      )}
      {missing > 0 && (
        <div role="alert" className="flex gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
          <FileWarning className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">{missing === 1 ? "1 file is" : `${missing} files are`} missing from storage</p>
            <p className="mt-0.5">
              The station and screens skip {missing === 1 ? "it" : "them"} and keep playing the rest. Use{" "}
              <span className="font-semibold">Replace file</span> on each one: it keeps its title and its place in every playlist, so there's no need to delete anything.{" "}
              {onMissingClick
                ? <button type="button" onClick={onMissingClick} className="font-semibold underline">Show only missing files</button>
                : <Link href="/media" className="font-semibold underline">Go to the Media Library</Link>}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
