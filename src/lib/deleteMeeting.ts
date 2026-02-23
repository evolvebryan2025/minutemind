import { supabase } from "@/integrations/supabase/client";

export async function deleteMeeting(meetingId: string): Promise<{ success: boolean; error?: string }> {
  try {
    // Get the meeting to check for stored video file
    const { data: meeting } = await supabase
      .from("meetings")
      .select("video_storage_path")
      .eq("id", meetingId)
      .single();

    // Delete related records (action_items, summaries, transcripts)
    const [actionsRes, summariesRes, transcriptsRes] = await Promise.all([
      supabase.from("action_items").delete().eq("meeting_id", meetingId),
      supabase.from("summaries").delete().eq("meeting_id", meetingId),
      supabase.from("transcripts").delete().eq("meeting_id", meetingId),
    ]);

    for (const res of [actionsRes, summariesRes, transcriptsRes]) {
      if (res.error) {
        return { success: false, error: res.error.message };
      }
    }

    // Delete video file from storage if it exists
    if (meeting?.video_storage_path) {
      await supabase.storage
        .from("meeting-videos")
        .remove([meeting.video_storage_path]);
    }

    // Delete the meeting record itself
    const { error } = await supabase
      .from("meetings")
      .delete()
      .eq("id", meetingId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to delete meeting" };
  }
}
