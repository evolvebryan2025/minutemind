import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useOpenAIKey } from "@/hooks/useOpenAIKey";
import { supabase } from "@/integrations/supabase/client";
import { processMeetingClientSide, processTranscriptOnly } from "@/lib/processmeeting";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Upload as UploadIcon,
  Link as LinkIcon,
  Loader2,
  FileVideo,
  ClipboardPaste,
} from "lucide-react";

const UploadPage = () => {
  const { user } = useAuth();
  const { apiKey, hasKey } = useOpenAIKey();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [driveLink, setDriveLink] = useState("");
  const [transcriptText, setTranscriptText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [processingStatus, setProcessingStatus] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const handleFileSelect = (selectedFile: File) => {
    const validTypes = [
      "video/mp4",
      "video/quicktime",
      "video/x-msvideo",
      "video/webm",
      "audio/mpeg",
      "audio/mp4",
      "audio/wav",
      "audio/webm",
      "audio/x-m4a",
    ];
    if (!validTypes.includes(selectedFile.type)) {
      toast.error(
        "Please upload a valid video or audio file (MP4, MOV, AVI, WebM, MP3, WAV, M4A)"
      );
      return;
    }
    setFile(selectedFile);
    if (!title) setTitle(selectedFile.name.replace(/\.[^/.]+$/, ""));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
  };

  const handleUploadFile = async () => {
    if (!file || !user || !title.trim()) return;

    if (!hasKey) {
      toast.error("OpenAI API key is not configured. Please add VITE_OPENAI_API_KEY to your .env file.");
      return;
    }

    setUploading(true);
    setProcessingStatus("uploading");

    try {
      // Create meeting record first
      const { data, error: dbError } = await supabase
        .from("meetings")
        .insert({
          user_id: user.id,
          title: title.trim(),
          status: "uploading" as const,
        })
        .select()
        .single();

      if (dbError) throw dbError;

      toast.success("Meeting created! Processing started — this may take a few minutes for large files.");

      // Fire-and-forget: processing continues even after navigating away
      processMeetingClientSide({
        meetingId: data.id,
        file,
        userId: user.id,
        openaiKey: apiKey,
        onStatusChange: (status) => {
          console.log(`[Processing] ${status}`);
        },
      }).then((result) => {
        if (result.success) {
          toast.success("Meeting processed successfully! Refresh to see results.");
        } else {
          toast.error(`Processing failed: ${result.error}`);
          console.error("Processing failed:", result.error);
        }
      });

      navigate(`/meeting/${data.id}`);
    } catch (error: any) {
      toast.error(error.message || "Upload failed");
      setUploading(false);
      setProcessingStatus("");
    }
  };

  const handleDriveLink = async () => {
    if (!driveLink || !user || !title.trim()) return;
    toast.error(
      "Google Drive processing is not supported yet. Please upload a video file directly."
    );
  };

  const handlePasteTranscript = async () => {
    if (!transcriptText.trim() || !user || !title.trim()) return;

    if (!hasKey) {
      toast.error("OpenAI API key is not configured. Please add VITE_OPENAI_API_KEY to your .env file.");
      return;
    }

    setUploading(true);
    setProcessingStatus("creating meeting");

    try {
      const { data, error: dbError } = await supabase
        .from("meetings")
        .insert({
          user_id: user.id,
          title: title.trim(),
          status: "uploading" as const,
        })
        .select()
        .single();

      if (dbError) throw dbError;

      toast.success("Transcript received! Analyzing and extracting Bryan's workload...");

      processTranscriptOnly({
        meetingId: data.id,
        transcriptText: transcriptText.trim(),
        userId: user.id,
        openaiKey: apiKey,
        onStatusChange: (status) => {
          console.log(`[Processing] ${status}`);
        },
      }).then((result) => {
        if (result.success) {
          toast.success("Transcript analyzed! Bryan's action items are ready.");
        } else {
          toast.error(`Processing failed: ${result.error}`);
          console.error("Processing failed:", result.error);
        }
      });

      navigate(`/meeting/${data.id}`);
    } catch (error: any) {
      toast.error(error.message || "Processing failed");
      setUploading(false);
      setProcessingStatus("");
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">New Meeting</h1>
        <p className="text-muted-foreground mt-1">
          Paste a transcript or upload a file to extract Bryan's workload
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="title">Meeting Title</Label>
          <Input
            id="title"
            placeholder="Q4 Strategy Review"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <Tabs defaultValue="transcript">
          <TabsList className="w-full">
            <TabsTrigger value="transcript" className="flex-1 gap-2">
              <ClipboardPaste className="h-4 w-4" /> Paste Transcript
            </TabsTrigger>
            <TabsTrigger value="file" className="flex-1 gap-2">
              <UploadIcon className="h-4 w-4" /> File Upload
            </TabsTrigger>
            <TabsTrigger value="link" className="flex-1 gap-2">
              <LinkIcon className="h-4 w-4" /> Google Drive
            </TabsTrigger>
          </TabsList>

          <TabsContent value="transcript" className="mt-4">
            <Card>
              <CardContent className="p-5 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="transcriptText">Paste Meeting Transcript</Label>
                  <Textarea
                    id="transcriptText"
                    placeholder="Paste your full meeting transcript here... It will be automatically summarized and Bryan's action items will be extracted with exact client instructions."
                    value={transcriptText}
                    onChange={(e) => setTranscriptText(e.target.value)}
                    className="min-h-[250px] font-mono text-sm"
                  />
                </div>
                {transcriptText.trim() && (
                  <p className="text-xs text-muted-foreground">
                    {transcriptText.trim().split(/\s+/).length} words pasted
                  </p>
                )}
                <Button
                  onClick={handlePasteTranscript}
                  disabled={!transcriptText.trim() || !title.trim() || uploading || !hasKey}
                  className="w-full"
                >
                  {uploading && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {uploading
                    ? `Analyzing transcript...`
                    : "Analyze & Extract Bryan's Workload"}
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="file" className="mt-4">
            <Card>
              <CardContent className="p-0">
                <div
                  className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${dragActive
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/40"
                    }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/x-msvideo,video/webm,audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/x-m4a"
                    onChange={(e) =>
                      e.target.files?.[0] &&
                      handleFileSelect(e.target.files[0])
                    }
                    className="hidden"
                  />
                  {file ? (
                    <div className="space-y-2">
                      <FileVideo className="h-10 w-10 mx-auto text-primary" />
                      <p className="font-medium text-card-foreground">
                        {file.name}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {(file.size / 1024 / 1024).toFixed(1)} MB
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <UploadIcon className="h-10 w-10 mx-auto text-muted-foreground" />
                      <p className="font-medium text-card-foreground">
                        Drop your video/audio here or click to browse
                      </p>
                      <p className="text-sm text-muted-foreground">
                        MP4, MOV, AVI, WebM, MP3, WAV, M4A supported
                      </p>
                    </div>
                  )}
                </div>
                <div className="p-4 pt-0">
                  <Button
                    onClick={handleUploadFile}
                    disabled={!file || !title.trim() || uploading || !hasKey}
                    className="w-full mt-4"
                  >
                    {uploading && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    {uploading
                      ? `Processing (${processingStatus})...`
                      : "Upload & Process"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="link" className="mt-4">
            <Card>
              <CardContent className="p-5 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="driveLink">Google Drive Link</Label>
                  <Input
                    id="driveLink"
                    placeholder="https://drive.google.com/file/d/..."
                    value={driveLink}
                    onChange={(e) => setDriveLink(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  ⚠ Google Drive links are not supported yet. Please upload a
                  file directly.
                </p>
                <Button
                  onClick={handleDriveLink}
                  disabled={!driveLink || !title.trim() || uploading}
                  className="w-full"
                >
                  {uploading && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Save & Process
                </Button>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

export default UploadPage;
