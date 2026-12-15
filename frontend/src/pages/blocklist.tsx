import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import {
  listBlocklist, addBlocklistEntry, removeBlocklistEntry, errorMessage, type BlockKind, type BlocklistEntry,
} from "@/lib";
import { formatDate } from "@/lib/format";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, EmptyState, Input, Label, LoadError, PageHeader, StatusBadge } from "@/components/shared";

const KIND_COLORS = {
  domain: "bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
  user: "bg-red-100 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30",
};

const KINDS: [BlockKind, string][] = [["domain", "Domain"], ["email", "User (email)"]];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function BlockForm() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [kind, setKind] = useState<BlockKind>("domain");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () => addBlocklistEntry({ kind, value, reason: reason || undefined }),
    onSuccess: (e) => {
      ["blocklist", "listeners", "listeners-connected"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      setValue("");
      setReason("");
      toast({
        title: `Blocked ${e.value}`,
        description: e.signedOut ? `${plural(e.signedOut, "listener")} signed out.` : "No current listeners match.",
      });
    },
    onError: (err) => setError(errorMessage(err, "Couldn't block that.")),
  });

  function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    add.mutate();
  }

  return (
    <Card className="p-5 mb-4">
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="inline-flex rounded-xl border border-border p-1 bg-muted/40" role="group" aria-label="What to block">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => { setKind(k); setError(null); }}
              aria-pressed={kind === k}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                kind === k ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="block-value">{kind === "domain" ? "Domain" : "Email address"}</Label>
            <Input
              id="block-value"
              placeholder={kind === "domain" ? "example.com" : "name@example.com"}
              value={value}
              onChange={e => setValue(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <div>
            <Label htmlFor="block-reason">Reason <span className="font-normal text-muted-foreground">(optional, only admins see it)</span></Label>
            <Input id="block-reason" maxLength={200} value={reason} onChange={e => setReason(e.target.value)} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {kind === "domain"
            ? "Everyone with an email at this domain or its subdomains (e.g. mail.example.com) can't sign up, sign in or reset their password. Matching listeners are signed out now."
            : "This person can't sign up, sign in or reset their password, and is signed out now."}{" "}
          Admin accounts aren't affected.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" variant="destructive" isLoading={add.isPending}>
          <Ban className="w-4 h-4 mr-2" /> Block {kind === "domain" ? "domain" : "user"}
        </Button>
      </form>
    </Card>
  );
}

export default function Blocklist() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const { data: entries = [], isLoading, error, refetch } = useQuery({ queryKey: ["blocklist"], queryFn: listBlocklist });

  const remove = useMutation({
    mutationFn: (e: BlocklistEntry) => removeBlocklistEntry(e.id),
    onSuccess: (_r, e) => {
      ["blocklist", "listeners"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      toast({ title: `Unblocked ${e.value}`, description: "They can sign in again." });
    },
    onError: (err) => toast({ title: "Couldn't unblock", description: errorMessage(err), variant: "destructive" }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? entries.filter(e => `${e.value} ${e.reason ?? ""}`.toLowerCase().includes(q)) : entries;
  }, [entries, search]);

  return (
    <div>
      <PageHeader title="Blocklist" description="Keep listeners from whole email domains, or individual people, out of the station." />
      <BlockForm />

      {error ? (
        <LoadError what="the blocklist" error={error} onRetry={() => refetch()} />
      ) : !isLoading && entries.length === 0 ? (
        <EmptyState icon={Ban} title="Nothing blocked" description="Domains and users you block appear here." />
      ) : (
        <Card>
          <div className="p-4 border-b border-border">
            <Input placeholder="Search blocked domains and emails" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search the blocklist" />
          </div>
          {filtered.length === 0 && !isLoading && <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing matches.</p>}
          {filtered.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-5 py-3 font-medium">Blocked</th>
                    <th className="px-5 py-3 font-medium">Type</th>
                    <th className="px-5 py-3 font-medium hidden md:table-cell">Listeners</th>
                    <th className="px-5 py-3 font-medium hidden md:table-cell">Added</th>
                    <th className="px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map(e => (
                    <tr key={e.id}>
                      <td className="px-5 py-3">
                        <p className="font-medium break-all">{e.kind === "domain" ? `@${e.value}` : e.value}</p>
                        {e.reason && <p className="text-xs text-muted-foreground">{e.reason}</p>}
                      </td>
                      <td className="px-5 py-3"><StatusBadge status={e.kind === "domain" ? "domain" : "user"} colors={KIND_COLORS} /></td>
                      <td className="px-5 py-3 hidden md:table-cell text-muted-foreground">{e.listeners}</td>
                      <td className="px-5 py-3 hidden md:table-cell text-muted-foreground">
                        {formatDate(e.createdAt)}{e.createdBy && <span> · {e.createdBy.name}</span>}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end">
                          <Button variant="outline" size="sm" disabled={remove.isPending}
                            onClick={() => { if (confirm(`Unblock ${e.value}? Matching listeners can sign in again.`)) remove.mutate(e); }}>
                            Unblock
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
