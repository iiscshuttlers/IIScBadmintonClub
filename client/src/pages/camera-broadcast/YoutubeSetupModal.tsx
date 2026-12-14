import { StopCircle, Radio, X, RotateCcw, ShieldCheck, Palette } from "lucide-react";
import { Youtube } from "@/components/ui/brandIcons";
import { type ThemeColorToken } from "@/lib/themeColors";
import { SCORE_COLOR_PRESETS, SERVER_DOT_PRESETS, CARD_BG_PRESETS } from "./overlayPresets";

interface YoutubeSetupModalProps {
  userOverrideKey: string | null;
  effectiveStreamKey: string;
  handleKeyInput: (val: string) => void;
  resetToDefaultKey: () => void;
  scoreTextColor: ThemeColorToken;
  updateScoreTextColor: (color: ThemeColorToken) => void;
  serverDotColor: ThemeColorToken;
  updateServerDotColor: (color: ThemeColorToken) => void;
  cardBgColor: string;
  updateCardBgColor: (color: string) => void;
  isLiveOnYoutube: boolean;
  startYoutubeBroadcast: () => void;
  stopYoutubeBroadcast: () => void;
  setShowYoutubeModal: (open: boolean) => void;
}

/** YouTube Live setup drawer: stream key override and scoreboard overlay appearance. */
export function YoutubeSetupModal({
  userOverrideKey,
  effectiveStreamKey,
  handleKeyInput,
  resetToDefaultKey,
  scoreTextColor,
  updateScoreTextColor,
  serverDotColor,
  updateServerDotColor,
  cardBgColor,
  updateCardBgColor,
  isLiveOnYoutube,
  startYoutubeBroadcast,
  stopYoutubeBroadcast,
  setShowYoutubeModal,
}: YoutubeSetupModalProps) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-media/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-card border border-border-strong rounded-3xl p-6 max-w-md w-full text-foreground space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <Youtube className="w-6 h-6 text-danger" />
            <h3 className="text-lg font-black">YouTube Live Setup</h3>
          </div>
          <button
            onClick={() => setShowYoutubeModal(false)}
            className="p-1 text-muted-foreground hover:text-foreground rounded-full transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
              YouTube RTMP Ingest Server
            </label>
            <input
              type="text"
              disabled
              value="rtmps://a.rtmp.youtube.com/live2"
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-muted-foreground font-mono outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-soft uppercase tracking-wider">
                YouTube Stream Key
              </label>
              {userOverrideKey ? (
                <span className="text-[10px] bg-warning/20 text-warning border border-warning/40 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                  Manual Override
                </span>
              ) : (
                <span className="text-[10px] bg-success/20 text-success border border-success/40 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> Inbuilt Default Key Active
                </span>
              )}
            </div>

            <div className="relative">
              <input
                type="password"
                value={effectiveStreamKey}
                onChange={(e) => handleKeyInput(e.target.value)}
                placeholder="Enter custom key or leave empty for default"
                className="w-full bg-background border border-border-strong focus:border-danger rounded-xl px-3.5 py-2.5 text-sm text-foreground font-mono outline-none transition pr-10"
              />
              {userOverrideKey && (
                <button
                  onClick={resetToDefaultKey}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded transition"
                  title="Reset to Inbuilt Key"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground mt-1.5 flex items-center justify-between">
              <span>Leave blank to use default inbuilt key.</span>
              {userOverrideKey && (
                <button
                  onClick={resetToDefaultKey}
                  className="text-warning underline font-bold"
                >
                  Reset to Inbuilt
                </button>
              )}
            </p>
          </div>

          <div className="bg-background/60 rounded-2xl p-4 border border-border/80 space-y-2 text-xs text-soft">
            <div className="font-bold text-foreground flex items-center gap-1.5">
              <Radio className="w-4 h-4 text-live" /> Mobile Streaming Tip:
            </div>
            <p className="text-muted-foreground">
              You can also paste your app's web overlay URL into PRISM Live Studio app to stream directly to YouTube with 60fps performance:
            </p>
            <code className="block bg-card p-2 rounded-lg text-[10px] text-soft select-all overflow-x-auto">
              https://iiscshuttlers.github.io/IIScBadmintonClub/tv/overlay
            </code>
          </div>

          {/* 🎨 Scoreboard Overlay Customization Section */}
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-soft uppercase tracking-wider">
              <Palette className="w-4 h-4 text-warning" /> Score Overlay Appearance
            </div>

            {/* Score Number Color */}
            <div>
              <span className="text-[11px] font-bold text-muted-foreground block mb-1.5">Score Number Color</span>
              <div className="flex items-center gap-2">
                {SCORE_COLOR_PRESETS.map((c) => (
                  <button
                    key={c.value}
                    onClick={() => updateScoreTextColor(c.value)}
                    className={`w-7 h-7 rounded-lg ${c.bg} transition border-2 ${
                      scoreTextColor === c.value ? "border-foreground scale-110 shadow-md" : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                    title={c.label}
                  />
                ))}
              </div>
            </div>

            {/* Server Dot Color */}
            <div>
              <span className="text-[11px] font-bold text-muted-foreground block mb-1.5">Server Dot Color</span>
              <div className="flex items-center gap-2">
                {SERVER_DOT_PRESETS.map((c) => (
                  <button
                    key={c.value}
                    onClick={() => updateServerDotColor(c.value)}
                    className={`w-7 h-7 rounded-full ${c.bg} transition border-2 ${
                      serverDotColor === c.value ? "border-foreground scale-110 shadow-md" : "border-transparent opacity-70 hover:opacity-100"
                    }`}
                    title={c.label}
                  />
                ))}
              </div>
            </div>

            {/* Card Background Glass */}
            <div>
              <span className="text-[11px] font-bold text-muted-foreground block mb-1.5">Card Background Glass</span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {CARD_BG_PRESETS.map((bg) => (
                  <button
                    key={bg.value}
                    onClick={() => updateCardBgColor(bg.value)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition text-left ${
                      cardBgColor === bg.value
                        ? "bg-info/30 border-info text-info shadow-[0_0_10px_color-mix(in_srgb,var(--info)_50%,transparent)]"
                        : "bg-background border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          {!isLiveOnYoutube ? (
            <button
              onClick={() => {
                startYoutubeBroadcast();
                setShowYoutubeModal(false);
              }}
              className="flex-1 bg-danger hover:bg-danger/90 text-danger-foreground font-black py-3 rounded-2xl shadow-lg transition text-sm flex items-center justify-center gap-2"
            >
              <Youtube className="w-5 h-5 fill-foreground" /> Start YouTube Stream
            </button>
          ) : (
            <button
              onClick={() => {
                stopYoutubeBroadcast();
                setShowYoutubeModal(false);
              }}
              className="flex-1 bg-muted hover:bg-muted-strong text-danger border border-danger/40 font-black py-3 rounded-2xl shadow-lg transition text-sm flex items-center justify-center gap-2"
            >
              <StopCircle className="w-5 h-5" /> Stop YouTube Stream
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
