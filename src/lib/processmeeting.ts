import { supabase } from "@/integrations/supabase/client";
import { extractAudioFromVideo, needsAudioExtraction } from "@/lib/audioExtractor";

interface ProcessMeetingOptions {
    meetingId: string;
    file: File;
    userId: string;
    openaiKey: string;
    onStatusChange?: (status: string) => void;
}

interface ProcessTranscriptOptions {
    meetingId: string;
    transcriptText: string;
    userId: string;
    openaiKey: string;
    onStatusChange?: (status: string) => void;
}

export async function processTranscriptOnly({
    meetingId,
    transcriptText,
    userId,
    openaiKey,
    onStatusChange,
}: ProcessTranscriptOptions): Promise<{ success: boolean; error?: string }> {
    try {
        // --- STEP 1: Save the pasted transcript ---
        onStatusChange?.("saving transcript");
        await supabase
            .from("meetings")
            .update({ status: "transcribing" })
            .eq("id", meetingId);

        await supabase.from("transcripts").insert({
            meeting_id: meetingId,
            content: transcriptText,
            speaker_segments: null,
        });

        // --- STEP 2: AI Analysis via GPT (Bryan-focused) ---
        onStatusChange?.("analyzing");
        await supabase
            .from("meetings")
            .update({ status: "analyzing" })
            .eq("id", meetingId);

        const analysisPrompt = `You are an advanced meeting intelligence assistant performing a DEEP extraction of tasks for BRYAN, who is the AI Automation Specialist on the team. Analyze the following meeting transcript and return a JSON object with the structure below. Do NOT include any markdown formatting or code blocks, return ONLY valid JSON.

{
  "executive_summary": "A concise 2-4 sentence summary of what was discussed in this meeting",
  "key_topics": ["topic1", "topic2", ...],
  "decisions": ["decision1", "decision2", ...],
  "risks": ["risk1", "risk2", ...],
  "outcome": "Brief overall outcome of the meeting",
  "action_items": [
    {
      "description": "Clear, actionable task description",
      "client_exact_words": "The EXACT word-for-word quote from the transcript",
      "timestamp": "Timestamp from the transcript if available, otherwise 'N/A'",
      "owner": "Bryan",
      "deadline": "Deadline if mentioned OR 'No deadline specified'",
      "priority": "low|medium|high",
      "confidence_score": 85,
      "category": "direct|implied|role-based"
    }
  ]
}

DEEP EXTRACTION RULES FOR BRYAN'S TASKS:
You must extract EVERY possible task Bryan needs to act on. Cast a wide net. Extract tasks from ALL of these categories:

1. DIRECT ASSIGNMENTS (category: "direct")
   - Tasks explicitly assigned to Bryan by name (e.g., "Bryan, can you handle...", "Bryan will take care of...")
   - Tasks Bryan volunteers for (e.g., "I'll check that out", "I can do that", "Let me look into...")
   - Any action Bryan agrees to do or is told to do

2. IMPLIED TASKS (category: "implied")
   - Things Bryan says he'll "check out", "look into", "follow up on", "get back to them on"
   - Casual commitments like "yeah I'll do that", "I got it", "I'll handle it"
   - Tasks where Bryan is mentioned in passing as the person who should do something
   - Anything someone says Bryan should, could, or needs to do
   - Follow-ups from discussions Bryan was part of where the next step clearly falls on him

3. ROLE-BASED TASKS (category: "role-based")
   - Bryan is the AI AUTOMATION SPECIALIST. Any time the meeting discusses needing help with: AI, automation, workflows, bots, integrations, APIs, technical systems, scripts, tools, or anything tech/automation-related — create a task for Bryan even if he's not mentioned by name.
   - If the client or team expresses a pain point that could be solved with automation or AI, create a task for Bryan to investigate/propose a solution.
   - If someone says "we need to automate this", "can we build a tool for...", "is there a way to..." for anything tech-related — that's Bryan's task.

CRITICAL RULES:
- "client_exact_words" MUST be the EXACT word-for-word quote copied directly from the transcript — the exact sentence(s) that triggered this task. Do NOT paraphrase. Copy the exact words as they appear.
- If multiple sentences are relevant, include them all in the quote.
- If a timestamp is present in the transcript, include it in the "timestamp" field.
- "description" should be a clear, actionable task summary that Bryan can immediately understand and act on.
- Be EXHAUSTIVE. It is better to extract too many tasks than to miss one. When in doubt, include it.
- key_topics, decisions, and risks should cover the ENTIRE meeting, not just Bryan's parts.
- Return valid JSON only, no markdown.

TRANSCRIPT:
${transcriptText}`;

        const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${openaiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                messages: [{ role: "user", content: analysisPrompt }],
                temperature: 0.3,
            }),
        });

        if (!aiRes.ok) {
            const errText = await aiRes.text();
            console.error("AI analysis error:", errText);
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return {
                success: false,
                error: `AI analysis failed: ${errText}`,
            };
        }

        const aiData = await aiRes.json();
        const rawContent = aiData.choices?.[0]?.message?.content || "";

        let analysis: any;
        try {
            const cleaned = rawContent
                .replace(/```json\n?/g, "")
                .replace(/```\n?/g, "")
                .trim();
            analysis = JSON.parse(cleaned);
        } catch (parseErr) {
            console.error("Failed to parse AI response:", rawContent);
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return { success: false, error: "Failed to parse AI analysis response" };
        }

        // Save summary
        await supabase.from("summaries").insert({
            meeting_id: meetingId,
            executive_summary: analysis.executive_summary || "No summary available",
            key_topics: analysis.key_topics || [],
            decisions: analysis.decisions || [],
            risks: analysis.risks || [],
            outcome: analysis.outcome || null,
        });

        // Save action items (Bryan's workload, with exact client quotes and categories)
        if (analysis.action_items?.length > 0) {
            const items = analysis.action_items.map((item: any) => {
                let fullDescription = item.description;
                const category = item.category || "direct";
                fullDescription += `\n---CATEGORY---\n${category}`;
                if (item.client_exact_words) {
                    fullDescription += `\n---CLIENT_QUOTE---\n${item.client_exact_words}`;
                }
                if (item.timestamp && item.timestamp !== "N/A") {
                    fullDescription += `\n---TIMESTAMP---\n${item.timestamp}`;
                }

                return {
                    meeting_id: meetingId,
                    description: fullDescription,
                    owner: item.owner || "Bryan",
                    deadline: item.deadline || "No deadline specified",
                    priority: ["low", "medium", "high"].includes(item.priority)
                        ? item.priority
                        : "medium",
                    confidence_score:
                        typeof item.confidence_score === "number"
                            ? item.confidence_score
                            : null,
                };
            });

            await supabase.from("action_items").insert(items);
        }

        // --- STEP 3: Mark completed ---
        await supabase
            .from("meetings")
            .update({ status: "completed" })
            .eq("id", meetingId);

        onStatusChange?.("completed");
        return { success: true };
    } catch (err: any) {
        console.error("process-transcript error:", err);
        await supabase
            .from("meetings")
            .update({ status: "failed" })
            .eq("id", meetingId);
        return { success: false, error: err.message || "Internal error" };
    }
}

export async function processMeetingClientSide({
    meetingId,
    file,
    userId,
    openaiKey,
    onStatusChange,
}: ProcessMeetingOptions): Promise<{ success: boolean; error?: string }> {
    try {
        // --- STEP 1: Upload original file to Supabase Storage ---
        onStatusChange?.("uploading");
        const filePath = `${userId}/${Date.now()}_${file.name}`;
        const { error: storageError } = await supabase.storage
            .from("meeting-videos")
            .upload(filePath, file);

        if (storageError) {
            console.warn("Storage upload failed (continuing anyway):", storageError.message);
        } else {
            await supabase
                .from("meetings")
                .update({ video_storage_path: filePath })
                .eq("id", meetingId);
        }

        // --- STEP 2: Extract audio if needed ---
        let audioFile: File = file;

        if (needsAudioExtraction(file)) {
            onStatusChange?.("extracting audio");
            await supabase
                .from("meetings")
                .update({ status: "transcribing" })
                .eq("id", meetingId);

            audioFile = await extractAudioFromVideo(file, (stage) => {
                onStatusChange?.(`extracting: ${stage}`);
            });
        }

        // --- STEP 3: Transcription via Whisper ---
        onStatusChange?.("transcribing");
        await supabase
            .from("meetings")
            .update({ status: "transcribing" })
            .eq("id", meetingId);

        const formData = new FormData();
        formData.append("file", audioFile, audioFile.name);
        formData.append("model", "whisper-1");
        formData.append("response_format", "verbose_json");

        const whisperRes = await fetch(
            "https://api.openai.com/v1/audio/transcriptions",
            {
                method: "POST",
                headers: { Authorization: `Bearer ${openaiKey}` },
                body: formData,
            }
        );

        if (!whisperRes.ok) {
            const errText = await whisperRes.text();
            console.error("Whisper error:", errText);
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return {
                success: false,
                error: `Transcription failed: ${errText}`,
            };
        }

        const whisperData = await whisperRes.json();
        const transcriptText = whisperData.text;

        if (!transcriptText) {
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return { success: false, error: "No transcript generated" };
        }

        // Save transcript with segments
        const speakerSegments =
            whisperData.segments?.map((s: any) => ({
                start: s.start,
                end: s.end,
                text: s.text,
            })) || null;

        await supabase.from("transcripts").insert({
            meeting_id: meetingId,
            content: transcriptText,
            speaker_segments: speakerSegments,
        });

        // Update duration if available
        if (whisperData.duration) {
            await supabase
                .from("meetings")
                .update({ duration_seconds: Math.round(whisperData.duration) })
                .eq("id", meetingId);
        }

        // --- STEP 4: AI Analysis via GPT ---
        onStatusChange?.("analyzing");
        await supabase
            .from("meetings")
            .update({ status: "analyzing" })
            .eq("id", meetingId);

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

        const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${openaiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                messages: [{ role: "user", content: analysisPrompt }],
                temperature: 0.3,
            }),
        });

        if (!aiRes.ok) {
            const errText = await aiRes.text();
            console.error("AI analysis error:", errText);
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return {
                success: false,
                error: `AI analysis failed: ${errText}`,
            };
        }

        const aiData = await aiRes.json();
        const rawContent = aiData.choices?.[0]?.message?.content || "";

        // Parse JSON from response (strip markdown code blocks if present)
        let analysis: any;
        try {
            const cleaned = rawContent
                .replace(/```json\n?/g, "")
                .replace(/```\n?/g, "")
                .trim();
            analysis = JSON.parse(cleaned);
        } catch (parseErr) {
            console.error("Failed to parse AI response:", rawContent);
            await supabase
                .from("meetings")
                .update({ status: "failed" })
                .eq("id", meetingId);
            return { success: false, error: "Failed to parse AI analysis response" };
        }

        // Save summary
        await supabase.from("summaries").insert({
            meeting_id: meetingId,
            executive_summary: analysis.executive_summary || "No summary available",
            key_topics: analysis.key_topics || [],
            decisions: analysis.decisions || [],
            risks: analysis.risks || [],
            outcome: analysis.outcome || null,
        });

        // Save action items
        if (analysis.action_items?.length > 0) {
            const items = analysis.action_items.map((item: any) => ({
                meeting_id: meetingId,
                description: item.description,
                owner: item.owner || "Unassigned",
                deadline: item.deadline || "No deadline specified",
                priority: ["low", "medium", "high"].includes(item.priority)
                    ? item.priority
                    : "medium",
                confidence_score:
                    typeof item.confidence_score === "number"
                        ? item.confidence_score
                        : null,
            }));

            await supabase.from("action_items").insert(items);
        }

        // --- STEP 5: Mark completed ---
        await supabase
            .from("meetings")
            .update({ status: "completed" })
            .eq("id", meetingId);

        onStatusChange?.("completed");
        return { success: true };
    } catch (err: any) {
        console.error("process-meeting error:", err);
        await supabase
            .from("meetings")
            .update({ status: "failed" })
            .eq("id", meetingId);
        return { success: false, error: err.message || "Internal error" };
    }
}
