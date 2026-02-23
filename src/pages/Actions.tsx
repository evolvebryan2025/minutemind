import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ListChecks, User, CalendarDays, Quote, Clock, Copy } from "lucide-react";
import { Link } from "react-router-dom";

function parseActionDescription(description: string) {
  let remaining = description;
  let category = "direct";
  let clientQuote = "";
  let timestamp = "";

  const catSplit = remaining.split("\n---CATEGORY---\n");
  const task = catSplit[0];
  if (catSplit[1]) {
    remaining = catSplit[1];
    const nextSplit = remaining.split("\n---CLIENT_QUOTE---\n");
    category = nextSplit[0];
    if (nextSplit[1]) {
      const tsSplit = nextSplit[1].split("\n---TIMESTAMP---\n");
      clientQuote = tsSplit[0] || "";
      timestamp = tsSplit[1] || "";
    }
  } else {
    const quoteSplit = remaining.split("\n---CLIENT_QUOTE---\n");
    if (quoteSplit[1]) {
      const tsSplit = quoteSplit[1].split("\n---TIMESTAMP---\n");
      clientQuote = tsSplit[0] || "";
      timestamp = tsSplit[1] || "";
    }
  }

  return { task, category, clientQuote, timestamp };
}

const categoryLabels: Record<string, { label: string; color: string }> = {
  direct: { label: "Direct Assignment", color: "bg-primary/15 text-primary border-primary/20" },
  implied: { label: "Implied Task", color: "bg-info/15 text-info border-info/20" },
  "role-based": { label: "Role-Based", color: "bg-warning/15 text-warning border-warning/20" },
};

interface ActionItemWithMeeting {
  id: string;
  description: string;
  owner: string;
  deadline: string | null;
  priority: "low" | "medium" | "high";
  confidence_score: number | null;
  is_completed: boolean;
  meeting_id: string;
  meetings: { title: string } | null;
}

const priorityColors: Record<string, string> = {
  low: "bg-success/15 text-success border-success/20",
  medium: "bg-warning/15 text-warning border-warning/20",
  high: "bg-destructive/15 text-destructive border-destructive/20",
};

const ActionsPage = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<ActionItemWithMeeting[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    const fetchActions = async () => {
      const { data } = await supabase
        .from("action_items")
        .select("*, meetings(title)")
        .order("is_completed", { ascending: true })
        .order("priority", { ascending: false });

      if (data) setItems(data as ActionItemWithMeeting[]);
      setLoading(false);
    };
    fetchActions();
  }, [user]);

  const toggleComplete = async (id: string, current: boolean) => {
    const { error } = await supabase
      .from("action_items")
      .update({ is_completed: !current })
      .eq("id", id);
    if (error) { toast.error("Failed to update"); return; }
    setItems((prev) => prev.map((a) => (a.id === id ? { ...a, is_completed: !current } : a)));
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-fade-in">
        <Skeleton className="h-8 w-48" />
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}
      </div>
    );
  }

  const bryansItems = items.filter((a) => a.owner.toLowerCase().includes("bryan"));

  const exportAll = () => {
    if (bryansItems.length === 0) {
      toast.error("No action items to export");
      return;
    }
    const lines: string[] = [];
    lines.push("BRYAN'S ACTION ITEMS — All Meetings");
    lines.push(`Total Tasks: ${bryansItems.length}`);
    lines.push("=".repeat(50));
    lines.push("");

    bryansItems.forEach((item, idx) => {
      const { task, category, clientQuote, timestamp } = parseActionDescription(item.description);
      const catInfo = categoryLabels[category] || categoryLabels["direct"];
      const status = item.is_completed ? "[DONE]" : "[TODO]";
      lines.push(`${status} ${idx + 1}. ${task}`);
      lines.push(`   Priority: ${item.priority.toUpperCase()} | Category: ${catInfo.label} | Deadline: ${item.deadline || "No deadline"}`);
      if (item.meetings) {
        lines.push(`   Meeting: ${item.meetings.title}`);
      }
      if (clientQuote) {
        lines.push(`   Client said: "${clientQuote}"`);
      }
      if (timestamp) {
        lines.push(`   Timestamp: ${timestamp}`);
      }
      lines.push("");
    });

    lines.push("—");
    lines.push("Exported from MinuteMind");

    navigator.clipboard.writeText(lines.join("\n")).then(() => {
      toast.success("All action items copied to clipboard!");
    }).catch(() => {
      toast.error("Failed to copy to clipboard");
    });
  };

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Bryan's Workload</h1>
          <p className="text-muted-foreground mt-1">Action items assigned to Bryan across all meetings</p>
        </div>
        {bryansItems.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={exportAll}
            className="gap-1.5 border-primary/20 hover:bg-primary/10 hover:border-primary/40"
          >
            <Copy className="h-3.5 w-3.5" /> Copy All
          </Button>
        )}
      </div>

      {bryansItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ListChecks className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground">No action items for Bryan yet. Paste a transcript to get started.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {bryansItems.map((item) => {
                const { task, category, clientQuote, timestamp } = parseActionDescription(item.description);
                const catInfo = categoryLabels[category] || categoryLabels["direct"];
                return (
                  <div key={item.id} className={`p-4 flex items-start gap-3 ${item.is_completed ? "opacity-50" : ""}`}>
                    <Checkbox
                      checked={item.is_completed}
                      onCheckedChange={() => toggleComplete(item.id, item.is_completed)}
                      className="mt-0.5"
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <p className={`text-sm font-medium ${item.is_completed ? "line-through text-muted-foreground" : "text-card-foreground"}`}>
                        {task}
                      </p>

                      {clientQuote && (
                        <div className="bg-muted/50 border border-border/50 rounded-md p-3 space-y-1">
                          <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                            <Quote className="h-3 w-3" /> Client's exact words:
                          </p>
                          <p className="text-sm italic text-card-foreground">
                            "{clientQuote}"
                          </p>
                          {timestamp && (
                            <p className="text-xs text-muted-foreground flex items-center gap-1 pt-1">
                              <Clock className="h-3 w-3" /> {timestamp}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 items-center">
                        <Badge variant="outline" className={catInfo.color}>{catInfo.label}</Badge>
                        <Badge variant="outline" className={priorityColors[item.priority]}>{item.priority}</Badge>
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" /> {item.deadline || "No deadline"}
                        </span>
                        {item.meetings && (
                          <Link to={`/meeting/${item.meeting_id}`} className="text-xs text-primary hover:underline">
                            {item.meetings.title}
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default ActionsPage;
