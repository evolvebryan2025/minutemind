import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { meeting_id } = await req.json();
    if (!meeting_id) {
      return new Response(JSON.stringify({ error: "meeting_id required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const openaiKey = Deno.env.get("OPENAI_API_KEY")!;
    const lovableKey = Deno.env.get("LOVABLE_API_KEY")!;

    const supabase = createClient(supabaseUrl, serviceKey);

    // Fetch meeting
    const { data: meeting, error: meetingErr } = await supabase
      .from("meetings")
      .select("*")
      .eq("id", meeting_id)
      .single();

    if (meetingErr || !meeting) {
      return new Response(JSON.stringify({ error: "Meeting not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- STEP 1: Transcription ---
    await supabase
      .from("meetings")
      .update({ status: "transcribing" })
      .eq("id", meeting_id);

    let transcriptText = "";

    if (meeting.video_storage_path) {
      // Download video from storage
      const { data: fileData, error: dlErr } = await supabase.storage
        .from("meeting-videos")
        .download(meeting.video_storage_path);

      if (dlErr || !fileData) {
        await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
        return new Response(JSON.stringify({ error: "Failed to download video" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Send to Whisper API
      const formData = new FormData();
      formData.append("file", fileData, "audio.mp4");
      formData.append("model", "whisper-1");
      formData.append("response_format", "verbose_json");

      const whisperRes = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: formData,
      });

      if (!whisperRes.ok) {
        const errText = await whisperRes.text();
        console.error("Whisper error:", errText);
        await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
        return new Response(JSON.stringify({ error: "Transcription failed", details: errText }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const whisperData = await whisperRes.json();
      transcriptText = whisperData.text;

      // Save transcript with segments
      const speakerSegments = whisperData.segments?.map((s: any) => ({
        start: s.start,
        end: s.end,
        text: s.text,
      })) || null;

      await supabase.from("transcripts").insert({
        meeting_id,
        content: transcriptText,
        speaker_segments: speakerSegments,
      });

      // Update duration if available
      if (whisperData.duration) {
        await supabase
          .from("meetings")
          .update({ duration_seconds: Math.round(whisperData.duration) })
          .eq("id", meeting_id);
      }
    } else if (meeting.drive_link) {
      // For Drive links we can't download directly - mark as failed for now
      await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
      return new Response(
        JSON.stringify({ error: "Google Drive processing not yet supported. Please upload a video file directly." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!transcriptText) {
      await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
      return new Response(JSON.stringify({ error: "No transcript generated" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- STEP 2: AI Analysis ---
    await supabase
      .from("meetings")
      .update({ status: "analyzing" })
      .eq("id", meeting_id);

    const analysisPrompt = `You are a meeting intelligence assistant. Analyze the following meeting transcript and return a JSON object with the following structure. Do NOT include any markdown formatting or code blocks, return ONLY valid JSON.

{
  "executive_summary": "A concise 2-4 sentence summary of the meeting",
  "key_topics": ["topic1", "topic2", ...],
  "decisions": ["decision1", "decision2", ...],
  "risks": ["risk1", "risk2", ...],
  "outcome": "Brief overall outcome of the meeting",
  "action_items": [
    {
      "description": "Clear task description",
      "owner": "Person name mentioned in transcript OR 'Unassigned'",
      "deadline": "Deadline if mentioned OR 'No deadline specified'",
      "priority": "low|medium|high",
      "confidence_score": 85
    }
  ]
}

IMPORTANT RULES:
- Only assign owners to people EXPLICITLY mentioned in the transcript. Never fabricate names.
- If no clear owner, use "Unassigned".
- If no deadline mentioned, use "No deadline specified".
- confidence_score is your confidence (0-100) that the action item is correctly extracted.
- key_topics, decisions, and risks should be concise bullet points.
- Return valid JSON only, no markdown.

TRANSCRIPT:
${transcriptText}`;

    const aiRes = await fetch("https://api.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [{ role: "user", content: analysisPrompt }],
        temperature: 0.3,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      console.error("AI analysis error:", errText);
      await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
      return new Response(JSON.stringify({ error: "AI analysis failed", details: errText }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiData = await aiRes.json();
    const rawContent = aiData.choices?.[0]?.message?.content || "";

    // Parse JSON from response (strip markdown code blocks if present)
    let analysis: any;
    try {
      const cleaned = rawContent.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      analysis = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error("Failed to parse AI response:", rawContent);
      await supabase.from("meetings").update({ status: "failed" }).eq("id", meeting_id);
      return new Response(JSON.stringify({ error: "Failed to parse AI analysis" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Save summary
    await supabase.from("summaries").insert({
      meeting_id,
      executive_summary: analysis.executive_summary || "No summary available",
      key_topics: analysis.key_topics || [],
      decisions: analysis.decisions || [],
      risks: analysis.risks || [],
      outcome: analysis.outcome || null,
    });

    // Save action items
    if (analysis.action_items?.length > 0) {
      const items = analysis.action_items.map((item: any) => ({
        meeting_id,
        description: item.description,
        owner: item.owner || "Unassigned",
        deadline: item.deadline || "No deadline specified",
        priority: ["low", "medium", "high"].includes(item.priority) ? item.priority : "medium",
        confidence_score: typeof item.confidence_score === "number" ? item.confidence_score : null,
      }));

      await supabase.from("action_items").insert(items);
    }

    // --- STEP 3: Mark completed ---
    await supabase
      .from("meetings")
      .update({ status: "completed" })
      .eq("id", meeting_id);

    return new Response(
      JSON.stringify({ success: true, meeting_id }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("process-meeting error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
