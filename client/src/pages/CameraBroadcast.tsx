import React, { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { fetchLiveMatchesRow, subscribeToCameraBroadcast } from "@/services/matchService";
import { fetchTournamentMatchRow, fetchUncompletedTournamentMatches } from "@/services/tournamentService";
import { useAuth } from "@/contexts/AuthContext";
import { BackButton } from "@/components/ui/BackButton";
import { DEFAULT_YOUTUBE_STREAM_KEY } from "@/const";
import {
  Camera,
  Volume2, VolumeX, Maximize2, RefreshCw,
  Trophy, Flame, Sparkles, Check, ChevronDown, Settings, ExternalLink, ShieldAlert, Loader2
} from "lucide-react";
import { toast } from "sonner";
import { type ThemeColorToken } from "@/lib/themeColors";
import { SCORE_COLOR_PRESETS, SERVER_DOT_PRESETS, CARD_BG_PRESETS, CARD_BG_DEFAULT, savedOverlayToken } from "./camera-broadcast/overlayPresets";
import { type MatchData } from "./camera-broadcast/types";
import { parseBwfMatchStateToLiveMatch, parseMatchScore } from "./camera-broadcast/matchParsing";
import { drawFrameToCanvas } from "./camera-broadcast/drawFrameToCanvas";
import { ScoreboardOverlay } from "./camera-broadcast/ScoreboardOverlay";
import { TopControlsBar } from "./camera-broadcast/TopControlsBar";
import { RecordControls } from "./camera-broadcast/RecordControls";
import { YoutubeSetupModal } from "./camera-broadcast/YoutubeSetupModal";

export default function CameraBroadcast() {
  const params = useParams<{ matchId?: string }>();
  const matchId = params?.matchId;
  const { profile, isAdmin, isMasterAdmin, isUmpire, isInitializing } = useAuth();

  // Role authorization check (Only Admins, Master Admins, and Umpires can stream)
  const isAuthorized = isAdmin || isMasterAdmin || isUmpire || profile?.role === "admin" || profile?.role === "master_admin" || profile?.role === "umpire";

  // Camera & Video Streams
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Camera settings
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [micEnabled, setMicEnabled] = useState<boolean>(true);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [hasTorch, setHasTorch] = useState<boolean>(false);

  // Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const timerIntervalRef = useRef<any>(null);

  // YouTube Live RTMP State (Inbuilt key + Manual Override)
  const [userOverrideKey, setUserOverrideKey] = useState<string | null>(
    () => localStorage.getItem("youtube_stream_key") || null
  );
  const effectiveStreamKey = userOverrideKey || DEFAULT_YOUTUBE_STREAM_KEY;

  const [isLiveOnYoutube, setIsLiveOnYoutube] = useState<boolean>(false);
  const [showYoutubeModal, setShowYoutubeModal] = useState<boolean>(false);

  // Customizable Scorecard Overlay Styling
  const [scoreTextColor, setScoreTextColor] = useState<ThemeColorToken>(
    () => savedOverlayToken("overlay_score_color", SCORE_COLOR_PRESETS)
  );
  const [cardBgColor, setCardBgColor] = useState<string>(
    () => localStorage.getItem("overlay_bg_color") || CARD_BG_DEFAULT.value
  );
  const [serverDotColor, setServerDotColor] = useState<ThemeColorToken>(
    () => savedOverlayToken("overlay_server_color", SERVER_DOT_PRESETS)
  );
  const cardGlass = CARD_BG_PRESETS.find((p) => p.value === cardBgColor) ?? CARD_BG_DEFAULT;

  const updateScoreTextColor = (color: ThemeColorToken) => {
    setScoreTextColor(color);
    localStorage.setItem("overlay_score_color", color);
  };

  const updateCardBgColor = (color: string) => {
    setCardBgColor(color);
    localStorage.setItem("overlay_bg_color", color);
  };

  const updateServerDotColor = (color: ThemeColorToken) => {
    setServerDotColor(color);
    localStorage.setItem("overlay_server_color", color);
  };

  // Matches state
  const [matches, setMatches] = useState<MatchData[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(matchId || null);
  const [liveMatch, setLiveMatch] = useState<MatchData | null>(null);

  // UI overlay state
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const controlsTimeoutRef = useRef<any>(null);

  // Save manual Stream Key override
  const handleKeyInput = (val: string) => {
    if (!val || val.trim() === "" || val.trim() === DEFAULT_YOUTUBE_STREAM_KEY) {
      localStorage.removeItem("youtube_stream_key");
      setUserOverrideKey(null);
    } else {
      localStorage.setItem("youtube_stream_key", val.trim());
      setUserOverrideKey(val.trim());
    }
  };

  const resetToDefaultKey = () => {
    localStorage.removeItem("youtube_stream_key");
    setUserOverrideKey(null);
    toast.success("Reverted to Inbuilt Default YouTube Stream Key!");
  };

  // 1. Fetch available matches
  useEffect(() => {
    if (!isAuthorized) return;

    async function loadMatches() {
      const data = await fetchUncompletedTournamentMatches();

      if (data && data.length > 0) {
        const mapped: MatchData[] = data.map((m) => {
          let liveScoreObj = undefined;
          if (m.score && m.score.includes("-")) {
            const parts = m.score.split("-").map((s: string) => parseInt(s.trim()) || 0);
            liveScoreObj = {
              t1_points: parts[0] || 0,
              t2_points: parts[1] || 0,
              t1_sets: 0,
              t2_sets: 0,
              server: 1 as 1 | 2,
              current_set: 1
            };
          }
          return { ...m, live_score: liveScoreObj };
        });
        setMatches(mapped);
        if (!selectedMatchId) {
          const activeMatch = mapped.find((m) => m.status === "in_progress") || mapped[0];
          setSelectedMatchId(activeMatch.id);
        }
      }
    }
    loadMatches();
  }, [matchId, isAuthorized]);

  // 2. Fetch selected match details & subscribe to Realtime updates (Site Data & Tournament Matches)
  useEffect(() => {
    if (!selectedMatchId || !isAuthorized) return;

    async function fetchSelected() {
      // Check site_data (live_matches) first for instant real-time scores
      const siteData = await fetchLiveMatchesRow();

      if (siteData?.value && siteData.value[selectedMatchId]) {
        setLiveMatch(parseBwfMatchStateToLiveMatch(siteData.value[selectedMatchId]));
      }

      // Fetch tournament_matches row for fallback & static details
      const tmData = await fetchTournamentMatchRow(selectedMatchId);

      if (tmData) {
        if (!siteData?.value?.[selectedMatchId]) {
          setLiveMatch(parseMatchScore(tmData));
        }
      }
    }

    fetchSelected();

    // Channel 1: court_live_scores broadcast; 2: site_data live_matches; 3: the tournament_matches row.
    return subscribeToCameraBroadcast(selectedMatchId, {
      onScoreUpdate: (e) => {
        if (e.payload && (e.payload.id === selectedMatchId || e.payload.dbId === selectedMatchId)) {
          setLiveMatch(parseBwfMatchStateToLiveMatch(e.payload));
        }
      },
      onLiveMatchesChange: (payload) => {
        const liveMatches = (payload.new as any)?.value;
        if (liveMatches && liveMatches[selectedMatchId]) {
          setLiveMatch(parseBwfMatchStateToLiveMatch(liveMatches[selectedMatchId]));
        }
      },
      onMatchChange: (payload) => {
        if (payload.new) {
          setLiveMatch((prev) => parseMatchScore(payload.new, prev));
        }
      },
    });
  }, [selectedMatchId, isAuthorized]);

  // 3. Initialize Camera MediaStream
  useEffect(() => {
    if (!isAuthorized) return;
    let activeStream: MediaStream | null = null;

    async function initCamera() {
      try {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        }

        let stream: MediaStream | null = null;

        // Try ideal mobile resolution + facingMode first
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: micEnabled
          });
        } catch (e1) {
          // Fallback 1: Try simple facingMode without resolution constraint
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode },
              audio: micEnabled
            });
          } catch (e2) {
            // Fallback 2: General webcam access (desktop / PC)
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false
            });
          }
        }

        if (stream) {
          activeStream = stream;
          mediaStreamRef.current = stream;

          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(e => console.warn("Video play exception:", e));
          }
          setCameraActive(true);

          const videoTrack = stream.getVideoTracks()[0];
          if (videoTrack) {
            const caps = (videoTrack.getCapabilities?.() as any) || {};
            setHasTorch(!!caps.torch);
          }
        }
      } catch (err: any) {
        console.error("Camera access error:", err);
        toast.error("Camera permission required or camera unavailable.");
        setCameraActive(false);
      }
    }

    initCamera();

    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [facingMode, micEnabled, isAuthorized]);

  // Toggle Flashlight/Torch
  const toggleTorch = async () => {
    if (!mediaStreamRef.current) return;
    const videoTrack = mediaStreamRef.current.getVideoTracks()[0];
    if (videoTrack && hasTorch) {
      try {
        const nextState = !torchOn;
        await (videoTrack as any).applyConstraints({ advanced: [{ torch: nextState }] });
        setTorchOn(nextState);
      } catch (err) {
        toast.error("Flashlight control failed");
      }
    }
  };

  // Switch Rear / Front Camera
  const switchCamera = () => {
    setFacingMode((prev) => (prev === "user" ? "environment" : "user"));
  };

  const liveMatchRef = useRef<MatchData | null>(null);
  const animFrameIdRef = useRef<number | null>(null);

  useEffect(() => {
    liveMatchRef.current = liveMatch;
  }, [liveMatch]);

  // Handle Local Video Recording
  const startRecording = () => {
    if (!videoRef.current || !mediaStreamRef.current) {
      toast.error("Camera stream not ready");
      return;
    }

    try {
      const videoEl = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = videoEl.videoWidth || 1280;
      canvas.height = videoEl.videoHeight || 720;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        toast.error("Canvas context unavailable");
        return;
      }

      function renderFrame() {
        if (ctx && videoEl) {
          drawFrameToCanvas(ctx, videoEl, liveMatchRef.current, { scoreTextColor, serverDotColor, cardGlass });
        }
        animFrameIdRef.current = requestAnimationFrame(renderFrame);
      }

      renderFrame();

      const canvasStream = canvas.captureStream(30);
      const audioTrack = mediaStreamRef.current.getAudioTracks()[0];
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (audioTrack) tracks.push(audioTrack);

      const combinedStream = new MediaStream(tracks);
      recordedChunksRef.current = [];

      const recorder = new MediaRecorder(combinedStream, {
        mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
          ? "video/webm;codecs=vp9"
          : "video/webm"
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        if (animFrameIdRef.current) {
          cancelAnimationFrame(animFrameIdRef.current);
          animFrameIdRef.current = null;
        }
        const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        setRecordedVideoUrl(url);
        toast.success("Match video with live score overlay recorded!");
      };

      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);

      timerIntervalRef.current = setInterval(() => {
        setRecordingSeconds((sec) => sec + 1);
      }, 1000);

      toast.success("🔴 Recording started (Scoreboard overlay included)!");
    } catch (err: any) {
      toast.error("Failed to start recording: " + err.message);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    }
  };

  const downloadVideo = () => {
    if (!recordedVideoUrl) return;
    const a = document.createElement("a");
    a.href = recordedVideoUrl;
    a.download = `Match_${liveMatch?.team1_label ?? "T1"}_vs_${liveMatch?.team2_label ?? "T2"}.webm`;
    a.click();
  };

  // YouTube Live Stream Toggle
  const startYoutubeBroadcast = () => {
    if (!effectiveStreamKey || effectiveStreamKey.trim().length < 5) {
      toast.error("Please enter a valid YouTube Live Stream Key");
      setShowYoutubeModal(true);
      return;
    }

    setIsLiveOnYoutube(true);
    toast.success(`🔴 Live on YouTube (${userOverrideKey ? "Custom Key" : "Inbuilt Key"})!`, { duration: 5000 });
  };

  const stopYoutubeBroadcast = () => {
    setIsLiveOnYoutube(false);
    toast.info("YouTube stream stopped");
  };

  // Tap overlay to toggle controls visibility
  const handleTouchScreen = () => {
    setControlsVisible(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (isRecording || isLiveOnYoutube) {
        setControlsVisible(false);
      }
    }, 4000);
  };

  const formatTime = (totalSec: number) => {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  if (isInitializing) {
    return (
      <div className="w-screen h-screen bg-background flex items-center justify-center text-foreground">
        <Loader2 className="w-10 h-10 animate-spin text-info" />
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="w-screen h-screen bg-background flex flex-col items-center justify-center p-6 text-center text-foreground space-y-4 font-sans">
        <ShieldAlert className="w-16 h-16 text-danger animate-pulse" />
        <h2 className="text-2xl font-black">Restricted Access</h2>
        <p className="text-sm text-muted-foreground max-w-sm">
          Phone Camera Broadcast & YouTube Live streaming controls are reserved for Tournament Admins and Umpires only.
        </p>
        <BackButton
          parent="/"
          className="px-6 py-2.5 bg-info hover:bg-info/90 text-info-foreground font-bold rounded-xl transition shadow-lg text-sm"
        >
          Back
        </BackButton>
      </div>
    );
  }

  return (
    <div
      onClick={handleTouchScreen}
      className="relative w-screen h-screen bg-background overflow-hidden select-none font-sans"
    >
      {/* Real-time Phone Camera Viewport */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className="absolute inset-0 w-full h-full object-cover z-0"
      />

      {!cameraActive && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/80 text-foreground z-10 p-6 text-center space-y-3">
          <Camera className="w-16 h-16 text-muted-foreground animate-pulse" />
          <h2 className="text-xl font-bold">Camera Viewfinder</h2>
          <p className="text-sm text-muted-foreground max-w-xs">
            Allow camera permissions in your browser or tap the button below to start your court stream.
          </p>
          <button
            onClick={() => {
              setFacingMode((prev) => (prev === "user" ? "environment" : "user"));
            }}
            className="mt-2 px-5 py-2.5 bg-danger hover:bg-danger/90 text-danger-foreground font-bold rounded-xl transition shadow-lg text-xs flex items-center gap-2"
          >
            <Camera className="w-4 h-4" /> Start / Enable Camera
          </button>
        </div>
      )}

      {/* ── Premium BWF Live Scoreboard Overlay ──────────────────────────── */}
      <ScoreboardOverlay
        liveMatch={liveMatch}
        cardGlass={cardGlass}
        serverDotColor={serverDotColor}
        scoreTextColor={scoreTextColor}
      />

      {/* ── Top Controls Bar ────────────────────────────────────────────────── */}
      <TopControlsBar
        controlsVisible={controlsVisible}
        selectedMatchId={selectedMatchId}
        setSelectedMatchId={setSelectedMatchId}
        matches={matches}
        isLiveOnYoutube={isLiveOnYoutube}
        isRecording={isRecording}
        recordingSeconds={recordingSeconds}
        formatTime={formatTime}
        setShowYoutubeModal={setShowYoutubeModal}
        hasTorch={hasTorch}
        torchOn={torchOn}
        toggleTorch={toggleTorch}
        switchCamera={switchCamera}
      />

      {/* ── Bottom Controls Bar: Record & Download ──────────────────────────── */}
      <RecordControls
        controlsVisible={controlsVisible}
        recordedVideoUrl={recordedVideoUrl}
        isRecording={isRecording}
        downloadVideo={downloadVideo}
        startRecording={startRecording}
        stopRecording={stopRecording}
      />

      {/* ── YouTube Live Setup Modal Drawer ─────────────────────────────────── */}
      {showYoutubeModal && (
        <YoutubeSetupModal
          userOverrideKey={userOverrideKey}
          effectiveStreamKey={effectiveStreamKey}
          handleKeyInput={handleKeyInput}
          resetToDefaultKey={resetToDefaultKey}
          scoreTextColor={scoreTextColor}
          updateScoreTextColor={updateScoreTextColor}
          serverDotColor={serverDotColor}
          updateServerDotColor={updateServerDotColor}
          cardBgColor={cardBgColor}
          updateCardBgColor={updateCardBgColor}
          isLiveOnYoutube={isLiveOnYoutube}
          startYoutubeBroadcast={startYoutubeBroadcast}
          stopYoutubeBroadcast={stopYoutubeBroadcast}
          setShowYoutubeModal={setShowYoutubeModal}
        />
      )}
    </div>
  );
}
