import { FormEvent, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CalendarClock, Pencil, Plus, Trash2 } from "lucide-react";
import {
  listScheduleRules, createScheduleRule, updateScheduleRule, deleteScheduleRule, reorderScheduleRules, listAdPlaylists, listScreens,
  errorMessage, type AdPlaylist, type Screen, type ScheduleRule, type ScheduleRuleInput,
} from "@/lib";
import { DAY_NAMES } from "@/lib/days";
import { daysSummary, formatMinute, parseTime, timeRange } from "@/lib/signage";
import { useToast } from "@/hooks/use-toast";
import { Button, Card, EmptyState, Label, LoadError, PageHeader } from "@/components/shared";

const SELECT = "w-full px-4 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20";
const TIME = "w-full px-4 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20 tabular-nums";
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const PRESETS: [string, number[]][] = [["Every day", [0, 1, 2, 3, 4, 5, 6]], ["Weekdays", [1, 2, 3, 4, 5]], ["Weekends", [0, 6]]];

function RuleForm({ initial, playlists, screens, submitLabel, busy, onSubmit, onCancel }: {
  initial?: ScheduleRule; playlists: AdPlaylist[]; screens: Screen[]; submitLabel: string; busy: boolean;
  onSubmit: (r: ScheduleRuleInput) => void; onCancel?: () => void;
}) {
  const [playlistId, setPlaylistId] = useState(initial?.playlistId ?? playlists[0]?.id ?? 0);
  const [start, setStart] = useState(formatMinute(initial?.startMinute ?? 540));
  const [end, setEnd] = useState(initial ? (initial.endMinute === 1440 ? "00:00" : formatMinute(initial.endMinute)) : "17:00");
  const [days, setDays] = useState<number[]>(initial?.days ?? [1, 2, 3, 4, 5]);
  const [allScreens, setAllScreens] = useState(initial ? initial.screenIds === null : true);
  const [chosen, setChosen] = useState<number[]>(initial?.screenIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const idp = initial ? `rule-${initial.id}` : "rule-new";

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  const startMin = parseTime(start), endMin = parseTime(end, true);
  const overnight = Number.isFinite(startMin) && Number.isFinite(endMin) && endMin < startMin;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!playlistId) return setError("Choose an ad playlist");
    if (!days.length) return setError("Choose at least one day");
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return setError("Enter a start and end time");
    if (startMin === endMin) return setError("The start and end times must be different");
    if (!allScreens && !chosen.length) return setError("Choose at least one screen, or all screens");
    setError(null);
    onSubmit({ playlistId, days, startMinute: startMin, endMinute: endMin, screenIds: allScreens ? null : chosen });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <Label htmlFor={`${idp}-playlist`}>Ad playlist</Label>
          <select id={`${idp}-playlist`} className={SELECT} value={playlistId} onChange={e => setPlaylistId(Number(e.target.value))}>
            {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`${idp}-start`}>From</Label>
          <input id={`${idp}-start`} type="time" className={TIME} value={start} onChange={e => setStart(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor={`${idp}-end`}>Until</Label>
          <input id={`${idp}-end`} type="time" className={TIME} value={end} onChange={e => setEnd(e.target.value)} required />
          {overnight && <p className="text-xs text-muted-foreground mt-1">Runs past midnight into the next day.</p>}
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold mb-1.5">Days</legend>
        <div className="flex flex-wrap gap-2">
          {WEEK.map(d => (
            <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => setDays(list => toggle(list, d))}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${days.includes(d) ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
              {DAY_NAMES[d].slice(0, 3)}
            </button>
          ))}
          <span className="w-px bg-border mx-1" aria-hidden />
          {PRESETS.map(([label, set]) => (
            <button key={label} type="button" onClick={() => setDays(set)} className="px-3 py-1.5 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted">
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold mb-1.5">Screens</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name={`${idp}-screens`} checked={allScreens} onChange={() => setAllScreens(true)} /> All screens</label>
          <label className="flex items-center gap-2"><input type="radio" name={`${idp}-screens`} checked={!allScreens} onChange={() => setAllScreens(false)} disabled={!screens.length} /> Only these:</label>
        </div>
        {!allScreens && (
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {screens.map(s => (
              <label key={s.id} className="flex items-center gap-2">
                <input type="checkbox" checked={chosen.includes(s.id)} onChange={() => setChosen(list => toggle(list, s.id))} /> {s.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" isLoading={busy}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

export default function SignageSchedules() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["schedule-rules"], queryFn: listScheduleRules });
  const { data: playlists = [], isLoading: loadingPlaylists } = useQuery({ queryKey: ["ad-playlists"], queryFn: listAdPlaylists });
  const { data: screens = [] } = useQuery({ queryKey: ["screens"], queryFn: listScreens });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const rules = data?.rules ?? [];
  const screenName = new Map(screens.map(s => [s.id, s.name]));

  const refresh = () => ["schedule-rules", "screens"].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  const onError = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const create = useMutation({ mutationFn: createScheduleRule, onSuccess: () => { setAdding(false); refresh(); toast({ title: "Rule added" }); }, onError: onError("Couldn't add the rule") });
  const update = useMutation({ mutationFn: ({ id, r }: { id: number; r: ScheduleRuleInput }) => updateScheduleRule(id, r), onSuccess: () => { setEditing(null); refresh(); }, onError: onError("Couldn't save the rule") });
  const remove = useMutation({ mutationFn: deleteScheduleRule, onSuccess: refresh, onError: onError("Couldn't delete the rule") });
  const reorder = useMutation({ mutationFn: reorderScheduleRules, onSettled: refresh, onError: onError("Couldn't reorder") });
  function move(index: number, delta: number) {
    const ids = rules.map(r => r.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder.mutate(ids);
  }

  return (
    <div>
      <PageHeader
        title="Schedules"
        description="Choose which ad playlist plays when. When rules overlap, the one higher in the list wins. Outside every rule, each screen plays its default playlist."
        action={playlists.length > 0 && !adding ? <Button onClick={() => { setAdding(true); setEditing(null); }}><Plus className="w-4 h-4 mr-2" />Add rule</Button> : undefined}
      />
      {data && <p className="-mt-2 mb-4 text-sm text-muted-foreground">Times are in the station's time zone, {data.timezone}. Change it on the <Link href="/playlist" className="text-primary font-medium hover:underline">Playlists</Link> page.</p>}

      {!loadingPlaylists && playlists.length === 0 && (
        <EmptyState icon={CalendarClock} title="Create an ad playlist first"
          description="Schedules choose when each ad playlist plays."
          action={<Link href="/signage/playlists" className="text-primary font-medium hover:underline">Go to Ad playlists</Link>} />
      )}

      {adding && (
        <Card className="p-5 mb-4">
          <p className="font-semibold mb-4">New rule</p>
          <RuleForm playlists={playlists} screens={screens} submitLabel="Add rule" busy={create.isPending} onSubmit={r => create.mutate(r)} onCancel={() => setAdding(false)} />
        </Card>
      )}

      {isError ? (
        <LoadError what="the schedule" error={error} onRetry={() => refetch()} />
      ) : !isLoading && rules.length === 0 && playlists.length > 0 && !adding ? (
        <EmptyState icon={CalendarClock} title="No rules yet" description="Without rules, each screen plays its default playlist all the time. Add a rule to play something else at certain times." />
      ) : rules.length > 0 && (
        <Card>
          <ol className="divide-y divide-border">
            {rules.map((r, index) => (
              <li key={r.id} className="p-5">
                {editing === r.id ? (
                  <RuleForm initial={r} playlists={playlists} screens={screens} submitLabel="Save" busy={update.isPending}
                    onSubmit={x => update.mutate({ id: r.id, r: x })} onCancel={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <span className="w-7 h-7 rounded-full bg-muted text-sm font-semibold tabular-nums flex items-center justify-center shrink-0" aria-label={`Priority ${index + 1}`}>{index + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{r.playlistName}</p>
                      <p className="text-sm text-muted-foreground">
                        {daysSummary(r.days)} · {timeRange(r.startMinute, r.endMinute)} ·{" "}
                        {r.screenIds === null ? "All screens" : r.screenIds.map(id => screenName.get(id) ?? "Removed screen").join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center shrink-0">
                      <Button variant="ghost" size="sm" aria-label="Move up" disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)}><ArrowUp className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="sm" aria-label="Move down" disabled={index === rules.length - 1 || reorder.isPending} onClick={() => move(index, 1)}><ArrowDown className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="sm" aria-label={`Edit rule for ${r.playlistName}`} onClick={() => { setEditing(r.id); setAdding(false); }}><Pencil className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="sm" aria-label={`Delete rule for ${r.playlistName}`} onClick={() => { if (confirm(`Delete this rule for ${r.playlistName}?`)) remove.mutate(r.id); }}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
