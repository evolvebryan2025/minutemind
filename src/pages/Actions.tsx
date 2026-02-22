import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ListChecks, User, CalendarDays } from "lucide-react";
import { Link } from "react-router-dom";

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

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold">Action Items</h1>
        <p className="text-muted-foreground mt-1">All action items across your meetings</p>
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ListChecks className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground">No action items yet. Upload a meeting to get started.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {items.map((item) => (
                <div key={item.id} className={`p-4 flex items-start gap-3 ${item.is_completed ? "opacity-50" : ""}`}>
                  <Checkbox
                    checked={item.is_completed}
                    onCheckedChange={() => toggleComplete(item.id, item.is_completed)}
                    className="mt-0.5"
                  />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <p className={`text-sm font-medium ${item.is_completed ? "line-through text-muted-foreground" : "text-card-foreground"}`}>
                      {item.description}
                    </p>
                    <div className="flex flex-wrap gap-2 items-center">
                      <Badge variant="outline" className={priorityColors[item.priority]}>{item.priority}</Badge>
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <User className="h-3 w-3" /> {item.owner}
                      </span>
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
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default ActionsPage;
