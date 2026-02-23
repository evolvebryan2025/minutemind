import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL, fetchFile } from "@ffmpeg/util";

const WHISPER_MAX_SIZE = 24 * 1024 * 1024; // 24MB (leaving 1MB buffer from the 25MB limit)

let ffmpegInstance: FFmpeg | null = null;

async function getFFmpeg(onLog?: (msg: string) => void): Promise<FFmpeg> {
    if (ffmpegInstance && ffmpegInstance.loaded) return ffmpegInstance;

    const ffmpeg = new FFmpeg();

    ffmpeg.on("log", ({ message }) => {
        onLog?.(message);
        console.log("[FFmpeg]", message);
    });

    // Load single-threaded core (no SharedArrayBuffer required)
    const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
    await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
    });

    ffmpegInstance = ffmpeg;
    return ffmpeg;
}

/**
 * Extracts audio from a video file and returns an MP3 blob under 25MB.
 * Uses FFmpeg.wasm to run entirely in the browser.
 * 
 * Process:
 * 1. Load the video into FFmpeg's virtual filesystem
 * 2. Extract audio as mono MP3 at low bitrate (64kbps)
 * 3. If still over 25MB, re-encode at an even lower bitrate
 * 4. Return the resulting audio blob
 */
export async function extractAudioFromVideo(
    file: File,
    onProgress?: (stage: string) => void
): Promise<File> {
    // If it's already a small audio file, just return it
    if (
        file.size <= WHISPER_MAX_SIZE &&
        (file.type.startsWith("audio/") || file.name.endsWith(".mp3") || file.name.endsWith(".m4a") || file.name.endsWith(".wav"))
    ) {
        return file;
    }

    onProgress?.("Loading audio processor...");
    const ffmpeg = await getFFmpeg();

    const inputFileName = "input" + getExtension(file.name);
    const outputFileName = "output.mp3";

    onProgress?.("Reading file...");
    const fileData = await fetchFile(file);
    await ffmpeg.writeFile(inputFileName, fileData);

    // First pass: extract audio at 64kbps mono
    onProgress?.("Extracting audio...");
    await ffmpeg.exec([
        "-i", inputFileName,
        "-vn",              // No video
        "-ac", "1",         // Mono
        "-ar", "16000",     // 16kHz sample rate (Whisper's native rate)
        "-b:a", "64k",      // 64kbps bitrate
        "-f", "mp3",
        outputFileName,
    ]);

    let outputData = await ffmpeg.readFile(outputFileName) as Uint8Array;
    let outputBlob = new Blob([outputData.buffer as ArrayBuffer], { type: "audio/mpeg" });

    // If still over limit, re-encode at even lower bitrate
    if (outputBlob.size > WHISPER_MAX_SIZE) {
        onProgress?.("Audio too large, compressing further...");

        // Calculate target bitrate based on estimated duration
        // duration (seconds) ≈ current_size / (64000/8)  
        const estimatedDurationSec = outputBlob.size / (64000 / 8);
        const targetBitrate = Math.floor((WHISPER_MAX_SIZE * 8) / estimatedDurationSec / 1000);
        const safeBitrate = Math.max(16, Math.min(targetBitrate - 2, 48)); // Between 16-48kbps

        await ffmpeg.exec([
            "-i", outputFileName,
            "-ac", "1",
            "-ar", "16000",
            "-b:a", `${safeBitrate}k`,
            "-f", "mp3",
            "output_small.mp3",
        ]);

        outputData = await ffmpeg.readFile("output_small.mp3") as Uint8Array;
        outputBlob = new Blob([outputData.buffer as ArrayBuffer], { type: "audio/mpeg" });

        // Cleanup temp file  
        try { await ffmpeg.deleteFile("output_small.mp3"); } catch { }
    }

    // Cleanup
    try {
        await ffmpeg.deleteFile(inputFileName);
        await ffmpeg.deleteFile(outputFileName);
    } catch { }

    onProgress?.("Audio extraction complete!");

    const outputFile = new File([outputBlob], "meeting_audio.mp3", {
        type: "audio/mpeg",
    });

    console.log(
        `[AudioExtractor] Original: ${(file.size / 1024 / 1024).toFixed(1)}MB → Audio: ${(outputFile.size / 1024 / 1024).toFixed(1)}MB`
    );

    return outputFile;
}

function getExtension(filename: string): string {
    const ext = filename.split(".").pop()?.toLowerCase();
    if (!ext) return ".mp4";
    return "." + ext;
}

/**
 * Checks if a file needs audio extraction (i.e., it's a video or too large for Whisper)
 */
export function needsAudioExtraction(file: File): boolean {
    // Video files always need extraction
    if (file.type.startsWith("video/")) return true;

    // Large audio files need compression
    if (file.size > WHISPER_MAX_SIZE) return true;

    return false;
}
