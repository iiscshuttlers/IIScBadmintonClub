import { Video, StopCircle, Download } from "lucide-react";

interface RecordControlsProps {
  controlsVisible: boolean;
  recordedVideoUrl: string | null;
  isRecording: boolean;
  downloadVideo: () => void;
  startRecording: () => void;
  stopRecording: () => void;
}

/** Bottom controls bar: record / stop and download the recorded clip. */
export function RecordControls({
  controlsVisible,
  recordedVideoUrl,
  isRecording,
  downloadVideo,
  startRecording,
  stopRecording,
}: RecordControlsProps) {
  return (
    <div
      className={`absolute bottom-6 right-4 sm:right-8 z-30 flex items-center gap-3 transition-opacity duration-300 ${
        controlsVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      }`}
    >
      {recordedVideoUrl && !isRecording && (
        <button
          onClick={downloadVideo}
          className="flex items-center gap-2 bg-info hover:bg-info/90 text-info-foreground font-black px-4 py-3 rounded-2xl shadow-xl transition active:scale-95 text-xs sm:text-sm"
        >
          <Download className="w-5 h-5" /> Download Video
        </button>
      )}

      {!isRecording ? (
        <button
          onClick={startRecording}
          className="flex items-center gap-2 bg-danger hover:bg-danger/90 text-danger-foreground font-black px-5 py-3 rounded-2xl shadow-xl transition active:scale-95 text-xs sm:text-sm"
        >
          <Video className="w-5 h-5" /> Record Match
        </button>
      ) : (
        <button
          onClick={stopRecording}
          className="flex items-center gap-2 bg-card hover:bg-muted text-danger border border-danger/50 font-black px-5 py-3 rounded-2xl shadow-xl transition active:scale-95 text-xs sm:text-sm"
        >
          <StopCircle className="w-5 h-5 animate-pulse" /> Stop Recording
        </button>
      )}
    </div>
  );
}
