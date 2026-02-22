import { Card, CardContent } from "@/components/ui/card";
import StatusBadge from "@/components/StatusBadge";
import { Calendar, Clock } from "lucide-react";
import { Link } from "react-router-dom";
import { format } from "date-fns";

interface MeetingCardProps {
  id: string;
  title: string;
  status: "uploading" | "transcribing" | "analyzing" | "completed" | "failed";
  created_at: string;
  duration_seconds?: number | null;
}

const MeetingCard = ({ id, title, status, created_at, duration_seconds }: MeetingCardProps) => {
  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}m ${s}s`;
  };

  return (
    <Link to={`/meeting/${id}`}>
      <Card className="glass-card hover:border-primary/30 hover:shadow-md transition-all duration-200 cursor-pointer group">
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-card-foreground group-hover:text-primary transition-colors truncate">
                {title}
              </h3>
              <div className="flex items-center gap-4 mt-2 text-sm text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  {format(new Date(created_at), "MMM d, yyyy")}
                </span>
                {duration_seconds && (
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDuration(duration_seconds)}
                  </span>
                )}
              </div>
            </div>
            <StatusBadge status={status} />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
};

export default MeetingCard;
