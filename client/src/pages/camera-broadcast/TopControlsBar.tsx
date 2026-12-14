import { BackButton } from "@/components/ui/BackButton";
import { SwitchCamera, Zap, ArrowLeft } from "lucide-react";
import { Youtube } from "@/components/ui/brandIcons";
import { type MatchData } from "./types";

interface TopControlsBarProps {
  controlsVisible: boolean;
  selectedMatchId: string | null;
  setSelectedMatchId: (id: string) => void;
  matches: MatchData[];
  isLiveOnYoutube: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  formatTime: (totalSec: number) => string;
  setShowYoutubeModal: (open: boolean) => void;
  hasTorch: boolean;
  torchOn: boolean;
  toggleTorch: () => void;
  switchCamera: () => void;
}

/** Top controls bar: back, match picker, recording / live badges and camera buttons. */
export function TopControlsBar({
  controlsVisible,
  selectedMatchId,
  setSelectedMatchId,
  matches,
  isLiveOnYoutube,
  isRecording,
  recordingSeconds,
  formatTime,
  setShowYoutubeModal,
  hasTorch,
  torchOn,
  toggleTorch,
  switchCamera,
}: TopControlsBarProps) {
  return (
    <div
      className={`absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-media/80 via-media/40 to-transparent z-30 transition-opacity duration-300 ${
        controlsVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      }`}
    >
      <div className="flex items-center justify-between gap-3 max-w-4xl mx-auto">
        {/* Back button */}
        <BackButton
          parent="/hub"
          aria-label="Back"
          className="p-2.5 rounded-full bg-card/80 border border-border-strong/80 text-foreground hover:bg-muted transition shadow"
        >
          <ArrowLeft className="w-5 h-5" />
        </BackButton>

        {/* Match selector dropdown */}
        <div className="flex-1 max-w-xs">
          <select
            value={selectedMatchId || ""}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="w-full bg-card/90 border border-border-strong text-foreground font-bold text-xs rounded-xl px-3 py-2 outline-none cursor-pointer"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.category} • {m.team1_label} vs {m.team2_label}
              </option>
            ))}
          </select>
        </div>

        {/* Status Badges: Recording & YouTube */}
        <div className="flex items-center gap-2">
          {isLiveOnYoutube && (
            <div className="bg-live text-live-foreground font-black text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-lg animate-pulse">
              <Youtube className="w-4 h-4 fill-foreground" /> LIVE YOUTUBE
            </div>
          )}

          {isRecording && (
            <div className="bg-live/90 text-live-foreground font-mono font-black text-xs px-3 py-1.5 rounded-full flex items-center gap-2 shadow-lg">
              <span className="w-2.5 h-2.5 rounded-full bg-live-foreground animate-ping" />
              {formatTime(recordingSeconds)}
            </div>
          )}
        </div>

        {/* Camera & YouTube Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowYoutubeModal(true)}
            className={`p-2.5 rounded-full border transition ${
              isLiveOnYoutube
                ? "bg-live border-live text-live-foreground shadow-lg"
                : "bg-card/80 border-border-strong text-live hover:bg-muted"
            }`}
            title="YouTube Live Stream Key Setup"
          >
            <Youtube className="w-5 h-5" />
          </button>

          {hasTorch && (
            <button aria-label="Toggle flashlight"
              onClick={toggleTorch}
              className={`p-2.5 rounded-full border transition ${
                torchOn
                  ? "bg-warning border-warning text-warning-foreground"
                  : "bg-card/80 border-border-strong text-foreground"
              }`}
            >
              <Zap className="w-5 h-5" />
            </button>
          )}

          <button
            onClick={switchCamera}
            className="p-2.5 rounded-full bg-card/80 border border-border-strong text-foreground hover:bg-muted transition"
            title="Flip Rear/Front Camera"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
