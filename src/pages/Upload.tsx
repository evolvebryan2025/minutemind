import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Upload as UploadIcon, Link as LinkIcon, Loader2, FileVideo } from "lucide-react";

const UploadPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [driveLink, setDriveLink] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleFileSelect = (selectedFile: File) => {
    const validTypes = ["video/mp4", "video/quicktime", "video/x-msvideo", "video/webm"];
    if (!validTypes.includes(selectedFile.type)) {
      toast.error("Please upload a valid video file (MP4, MOV, AVI, WebM)");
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
    setUploading(true);

    try {
      const filePath = `${user.id}/${Date.now()}_${file.name}`;
      const { error: storageError } = await supabase.storage
        .from("meeting-videos")
        .upload(filePath, file);

      if (storageError) throw storageError;

      const { data, error: dbError } = await supabase
        .from("meetings")
        .insert({
          user_id: user.id,
          title: title.trim(),
          video_storage_path: filePath,
          status: "uploading" as const,
        })
        .select()
        .single();

      if (dbError) throw dbError;

      toast.success("Meeting uploaded! Processing will begin shortly.");

      // Trigger background processing
      supabase.functions.invoke("process-meeting", {
        body: { meeting_id: data.id },
      }).catch((err) => console.error("Processing trigger failed:", err));

      navigate(`/meeting/${data.id}`);
    } catch (error: any) {
      toast.error(error.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDriveLink = async () => {
    if (!driveLink || !user || !title.trim()) return;
    setUploading(true);

    try {
      const { data, error } = await supabase
        .from("meetings")
        .insert({
          user_id: user.id,
          title: title.trim(),
          drive_link: driveLink,
          status: "uploading" as const,
        })
        .select()
        .single();

      if (error) throw error;

      toast.success("Meeting link saved! Processing will begin shortly.");

      supabase.functions.invoke("process-meeting", {
        body: { meeting_id: data.id },
      }).catch((err) => console.error("Processing trigger failed:", err));

      navigate(`/meeting/${data.id}`);
    } catch (error: any) {
      toast.error(error.message || "Failed to save");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Upload Meeting</h1>
        <p className="text-muted-foreground mt-1">
          Upload a video file or paste a Google Drive link to get started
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

        <Tabs defaultValue="file">
          <TabsList className="w-full">
            <TabsTrigger value="file" className="flex-1 gap-2">
              <UploadIcon className="h-4 w-4" /> File Upload
            </TabsTrigger>
            <TabsTrigger value="link" className="flex-1 gap-2">
              <LinkIcon className="h-4 w-4" /> Google Drive
            </TabsTrigger>
          </TabsList>

          <TabsContent value="file" className="mt-4">
            <Card>
              <CardContent className="p-0">
                <div
                  className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${
                    dragActive
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/40"
                  }`}
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/x-msvideo,video/webm"
                    onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                    className="hidden"
                  />
                  {file ? (
                    <div className="space-y-2">
                      <FileVideo className="h-10 w-10 mx-auto text-primary" />
                      <p className="font-medium text-card-foreground">{file.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {(file.size / 1024 / 1024).toFixed(1)} MB
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <UploadIcon className="h-10 w-10 mx-auto text-muted-foreground" />
                      <p className="font-medium text-card-foreground">
                        Drop your video here or click to browse
                      </p>
                      <p className="text-sm text-muted-foreground">
                        MP4, MOV, AVI, WebM supported
                      </p>
                    </div>
                  )}
                </div>
                <div className="p-4 pt-0">
                  <Button
                    onClick={handleUploadFile}
                    disabled={!file || !title.trim() || uploading}
                    className="w-full mt-4"
                  >
                    {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Upload & Process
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
                <Button
                  onClick={handleDriveLink}
                  disabled={!driveLink || !title.trim() || uploading}
                  className="w-full"
                >
                  {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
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
