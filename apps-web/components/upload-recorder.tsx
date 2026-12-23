import { useUpdateBlocker } from "@/lib/update-admission";
"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

interface Props {
  onFileReady: (file: File, source: "upload" | "web_record") => void;
}

export function UploadRecorder({ onFileReady }: Props) {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  useUpdateBlocker(recording || starting, "녹음을 중지하고 업로드를 마친 뒤 업데이트해 주세요.");
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startRecording() {
    try {
      setStarting(true);
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMimeTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
      ];
      const supportedMime = preferredMimeTypes.find(
        (mime) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime),
      );
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 128000,
      };
      if (supportedMime) {
        recorderOptions.mimeType = supportedMime;
      }
      const recorder = new MediaRecorder(stream, recorderOptions);
      chunksRef.current = [];

      recorder.onstart = () => {
        setRecording(true);
        setPaused(false);
      };

      recorder.onpause = () => {
        setPaused(true);
      };

      recorder.onresume = () => {
        setPaused(false);
      };

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        setRecording(false);
        setPaused(false);
        const mimeType = recorder.mimeType || supportedMime || "audio/webm";
        const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const file = new File([blob], `web-record-${Date.now()}.${extension}`, {
          type: mimeType,
        });
        onFileReady(file, "web_record");
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
    } catch (err) {
      setError(err instanceof Error ? err.message : "녹음을 시작할 수 없습니다.");
    } finally { setStarting(false); }
  }

  function pauseRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    try {
      recorder.pause();
    } catch (err) {
      setError(err instanceof Error ? err.message : "녹음을 일시정지할 수 없습니다.");
    }
  }

  function resumeRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    try {
      recorder.resume();
    } catch (err) {
      setError(err instanceof Error ? err.message : "녹음을 이어서 시작할 수 없습니다.");
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {!recording ? (
          <Button type="button" variant="secondary" onClick={startRecording}>
            웹 녹음 시작
          </Button>
        ) : (
          <>
            <Button type="button" onClick={stopRecording}>
              녹음 중지
            </Button>
            {!paused ? (
              <Button type="button" variant="outline" onClick={pauseRecording}>
                녹음 일시정지
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={resumeRecording}>
                이어서 녹음
              </Button>
            )}
          </>
        )}
      </div>
      {recording ? (
        <p className="text-sm text-slate-600">{paused ? "녹음이 일시정지되었습니다." : "녹음 중입니다."}</p>
      ) : null}
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      <input
        className="block w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
        type="file"
        accept="audio/*"
        onChange={(event) => {
          const next = event.target.files?.[0];
          if (next) {
            onFileReady(next, "upload");
          }
        }}
      />
    </div>
  );
}
