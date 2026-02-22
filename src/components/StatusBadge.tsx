import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Status = "uploading" | "transcribing" | "analyzing" | "completed" | "failed";

const statusConfig: Record<Status, { label: string; className: string }> = {
  uploading: { label: "Uploading", className: "bg-info/15 text-info border-info/20" },
  transcribing: { label: "Transcribing", className: "bg-warning/15 text-warning border-warning/20" },
  analyzing: { label: "Analyzing", className: "bg-primary/15 text-primary border-primary/20" },
  completed: { label: "Completed", className: "bg-success/15 text-success border-success/20" },
  failed: { label: "Failed", className: "bg-destructive/15 text-destructive border-destructive/20" },
};

const StatusBadge = ({ status }: { status: Status }) => {
  const config = statusConfig[status];
  return (
    <Badge variant="outline" className={cn("font-medium text-xs", config.className)}>
      {status !== "completed" && status !== "failed" && (
        <span className="h-1.5 w-1.5 rounded-full bg-current mr-1.5 status-pulse" />
      )}
      {config.label}
    </Badge>
  );
};

export default StatusBadge;
