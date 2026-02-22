import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import StatusBadge from "@/components/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  FileText,
  Brain,
  ListChecks,
  AlertTriangle,
  Target,
  TrendingUp,
  User,
  CalendarDays,
} from "lucide-react";

interface Meeting {
  id: string;
  title: string;
  status: "uploading" | "transcribing" | "analyzing" | "completed" | "failed";
  created_at: string;
  duration_seconds: number | null;
}

interface Transcript {
  id: string;
  content: string;
  speaker_segments: any;
}

interface Summary {
  id: string;
  executive_summary: string;
  key_topics: string[] | null;
  decisions: string[] | null;
  risks: string[] | null;
  outcome: string | null;
}

interface ActionItem {
  id: string;
  description: string;
  owner: string;
  deadline: string | null;
  priority: "low" | "medium" | "high";
  confidence_score: number | null;
  is_completed: boolean;
}

const priorityColors: Record<string, string> = {
  low: "bg-success/15 text-success border-success/20",
  medium: "bg-warning/15 text-warning border-warning/20",
  high: "bg-destructive/15 text-destructive border-destructive/20",
};

const MeetingDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    const fetchAll = async () => {
      setLoading(true);
      const [meetingRes, transcriptRes, summaryRes, actionsRes] = await Promise.all([
        supabase.from("meetings").select("*").eq("id", id).single(),
        supabase.from("transcripts").select("*").eq("meeting_id", id).maybeSingle(),
        supabase.from("summaries").select("*").eq("meeting_id", id).maybeSingle(),
        supabase.from("action_items").select("*").eq("meeting_id", id).order("priority", { ascending: false }),
      ]);

      if (meetingRes.data) setMeeting(meetingRes.data as Meeting);
      if (transcriptRes.data) setTranscript(transcriptRes.data as Transcript);
      if (summaryRes.data) setSummary(summaryRes.data as Summary);
      if (actionsRes.data) setActionItems(actionsRes.data as ActionItem[]);
      setLoading(false);
    };
    fetchAll();

    // Poll for status updates while processing
    const interval = setInterval(async () => {
      const { data } = await supabase.from("meetings").select("status").eq("id", id).single();
      if (data) {
        setMeeting((prev) => prev ? { ...prev, status: data.status as Meeting["status"] } : prev);
        if (data.status === "completed" || data.status === "failed") {
          clearInterval(interval);
          // Re-fetch all data when completed
          if (data.status === "completed") fetchAll();
        }
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [id]);

  const toggleComplete = async (actionId: string, currentValue: boolean) => {
    const { error } = await supabase
      .from("action_items")
      .update({ is_completed: !currentValue })
      .eq("id", actionId);

    if (error) {
      toast.error("Failed to update");
      return;
    }
    setActionItems((prev) =>
      prev.map((a) => (a.id === actionId ? { ...a, is_completed: !currentValue } : a))
    );
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-fade-in">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-40" />
        <div className="grid gap-4">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  }

  if (!meeting) {
    return <div className="text-center text-muted-foreground py-12">Meeting not found.</div>;
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-4xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{meeting.title}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {new Date(meeting.created_at).toLocaleDateString("en-US", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
          </p>
        </div>
        <StatusBadge status={meeting.status} />
      </div>

      {meeting.status !== "completed" && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-5 flex items-center gap-3 text-sm">
            <div className="h-2 w-2 rounded-full bg-primary status-pulse" />
            <span className="text-card-foreground">
              {meeting.status === "uploading" && "Video is being uploaded and prepared..."}
              {meeting.status === "transcribing" && "AI is transcribing your meeting..."}
              {meeting.status === "analyzing" && "Extracting insights and action items..."}
              {meeting.status === "failed" && "Processing failed. Please try again."}
            </span>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={transcript ? "transcript" : "summary"}>
        <TabsList>
          <TabsTrigger value="transcript" className="gap-2">
            <FileText className="h-4 w-4" /> Transcript
          </TabsTrigger>
          <TabsTrigger value="summary" className="gap-2">
            <Brain className="h-4 w-4" /> Summary
          </TabsTrigger>
          <TabsTrigger value="actions" className="gap-2">
            <ListChecks className="h-4 w-4" /> Actions
            {actionItems.length > 0 && (
              <Badge variant="secondary" className="ml-1 text-xs">
                {actionItems.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="transcript" className="mt-4">
          <Card>
            <CardContent className="p-5">
              {transcript ? (
                <div className="prose prose-sm max-w-none">
                  <pre className="whitespace-pre-wrap font-sans text-sm text-card-foreground leading-relaxed">
                    {transcript.content}
                  </pre>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm text-center py-8">
                  Transcript will appear here once processing is complete.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="summary" className="mt-4 space-y-4">
          {summary ? (
            <>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Brain className="h-4 w-4 text-primary" /> Executive Summary
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-sm text-card-foreground leading-relaxed">
                    {summary.executive_summary}
                  </p>
                </CardContent>
              </Card>

              <div className="grid gap-4 sm:grid-cols-2">
                {summary.key_topics && (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Target className="h-4 w-4 text-info" /> Key Topics
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <ul className="space-y-1.5">
                        {(summary.key_topics as string[]).map((t, i) => (
                          <li key={i} className="text-sm text-card-foreground flex items-start gap-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-info mt-1.5 shrink-0" />
                            {t}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
                {summary.decisions && (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-success" /> Decisions
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <ul className="space-y-1.5">
                        {(summary.decisions as string[]).map((d, i) => (
                          <li key={i} className="text-sm text-card-foreground flex items-start gap-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-success mt-1.5 shrink-0" />
                            {d}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
                {summary.risks && (
                  <Card className="sm:col-span-2">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-warning" /> Risks
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <ul className="space-y-1.5">
                        {(summary.risks as string[]).map((r, i) => (
                          <li key={i} className="text-sm text-card-foreground flex items-start gap-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-warning mt-1.5 shrink-0" />
                            {r}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </div>
            </>
          ) : (
            <Card>
              <CardContent className="p-5">
                <p className="text-muted-foreground text-sm text-center py-8">
                  Summary will appear here once processing is complete.
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="actions" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {actionItems.length > 0 ? (
                <div className="divide-y divide-border">
                  {actionItems.map((item) => (
                    <div
                      key={item.id}
                      className={`p-4 flex items-start gap-3 transition-opacity ${
                        item.is_completed ? "opacity-50" : ""
                      }`}
                    >
                      <Checkbox
                        checked={item.is_completed}
                        onCheckedChange={() => toggleComplete(item.id, item.is_completed)}
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <p
                          className={`text-sm font-medium ${
                            item.is_completed ? "line-through text-muted-foreground" : "text-card-foreground"
                          }`}
                        >
                          {item.description}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="outline" className={priorityColors[item.priority]}>
                            {item.priority}
                          </Badge>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <User className="h-3 w-3" /> {item.owner}
                          </span>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <CalendarDays className="h-3 w-3" /> {item.deadline || "No deadline"}
                          </span>
                          {item.confidence_score !== null && (
                            <span className="text-xs text-muted-foreground">
                              {item.confidence_score}% confidence
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-5 text-center">
                  <p className="text-muted-foreground text-sm py-8">
                    Action items will appear here once processing is complete.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default MeetingDetail;
