import React, { useState, useRef, useEffect, useCallback } from "react";
import { cssVar } from "@/lib/themeColors";
import {
  COL_W,
  LABEL_H,
  MATCH_H,
  MATCH_W,
  PADDING,
  PLAYER_ROW_H_DESKTOP,
  PLAYER_ROW_H_MOBILE,
  bracketConnectors,
  bracketPathIds,
  computeBracketLayout,
  findInBracket,
  fitScale,
  initialHiddenRounds,
  isPlaceholderLabel,
} from "./bracketLayout";
import { RepechageStages } from "./RepechageStages";
import { isRepechageEarlyStage } from "@/lib/repechageBracket";
import type { BracketMatch, BracketVisualProps, BracketVisualInnerProps } from "./bracket-visual/types";
import { useIsMobile } from "./bracket-visual/bracketVisualHelpers";
import { RoadmapPanel } from "./bracket-visual/RoadmapPanel";
import { BracketVisualErrorBoundary } from "./bracket-visual/BracketVisualErrorBoundary";
import { MatchCard } from "./bracket-visual/MatchCard";
import { BracketToolbar } from "./bracket-visual/BracketToolbar";
import { BracketListView } from "./bracket-visual/BracketListView";
import { BracketTreeMatch } from "./bracket-visual/BracketTreeMatch";
export type { BracketMatch } from "./bracket-visual/types";

// ── Main BracketVisual ────────────────────────────────────────────────────────

export function BracketVisual(props: BracketVisualProps) {
  // A name tapped in the early-stage lists opens that player's roadmap in the tree.
  const [focusRequest, setFocusRequest] = useState<{ name: string; n: number } | null>(null);
  // A seeded-with-repechage draw: Round 1, Repechage and Play-in don't halve
  // like a tree, so they show as lists and the picture holds the knockout only.
  const early = props.matches.filter(isRepechageEarlyStage);
  if (early.length === 0) {
    return (
      <BracketVisualErrorBoundary>
        <BracketVisualInner key={props.category} {...props} />
      </BracketVisualErrorBoundary>
    );
  }
  const knockout = props.matches.filter((m) => !isRepechageEarlyStage(m));
  const knockoutRounds = props.rounds.filter((r) => knockout.some((m) => m.round === r));
  return (
    <BracketVisualErrorBoundary>
      <div className="space-y-4">
        <RepechageStages
          key={props.category}
          matches={early}
          seeds={props.seeds}
          onPlayerClick={props.enablePathHighlight && knockout.length > 0
            ? (name) => setFocusRequest((prev) => ({ name, n: (prev?.n ?? 0) + 1 }))
            : undefined}
        />
        {knockout.length > 0 && (
          <div>
            <h3 className="text-sm font-black text-foreground mb-2 px-1">Knockout</h3>
            <BracketVisualInner
              key={props.category}
              {...props}
              matches={knockout}
              rounds={knockoutRounds}
              journeyMatches={props.matches}
              focusRequest={focusRequest}
            />
          </div>
        )}
      </div>
    </BracketVisualErrorBoundary>
  );
}

function BracketVisualInner({ matches, rounds, enablePathHighlight = false, onExportExcel, tournamentName = "Tournament", category = "All", seeds, journeyMatches, focusRequest }: BracketVisualInnerProps) {
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [bracketSegment, setBracketSegment] = useState<string>("full");
  const [hiddenRounds, setHiddenRounds] = useState<number[]>(() => initialHiddenRounds(matches, rounds));
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");
  const [scale, setScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showRoadmap, setShowRoadmap] = useState(false);
  const roadMatches = journeyMatches ?? matches;
  useEffect(() => {
    if (!focusRequest || !enablePathHighlight) return;
    setSelectedPlayer(focusRequest.name);
    setShowRoadmap(true);
  }, [focusRequest, enablePathHighlight]);
  const normalContainerRef = useRef<HTMLDivElement>(null);
  const fsContainerRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  // Pinch-to-zoom state
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { startDist: Math.hypot(dx, dy), startScale: scale };
    }
  }, [scale]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / pinchRef.current.startDist;
      const newScale = Math.min(2.5, Math.max(0.3, +(pinchRef.current.startScale * ratio).toFixed(2)));
      setScale(newScale);
    }
  }, []);

  const handleTouchEnd = useCallback(() => { pinchRef.current = null; }, []);

  // Android hardware back button closes fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    let cleanup: (() => void) | undefined;
    import("@capacitor/app").then(({ App }) => {
      App.addListener("backButton", () => setIsFullscreen(false)).then((handle) => {
        cleanup = () => handle.remove();
      });
    }).catch(() => {/* web — no-op */});
    // Web keyboard Escape
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setIsFullscreen(false); };
    window.addEventListener("keydown", onKey);
    return () => {
      cleanup?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [isFullscreen]);

  // Fit the VISIBLE rounds to the width (hidden early rounds used to count,
  // which shrank a 4-round view to ~40%). Never below a readable 70% — past
  // that the draw scrolls sideways — and up to 125% when there is room.
  const visibleCount = Math.max(1, rounds.length - hiddenRounds.length);
  const computeScale = useCallback(() => {
    const el = isFullscreen ? fsContainerRef.current : normalContainerRef.current;
    if (!el) return;
    setScale(fitScale(el.clientWidth, visibleCount));
  }, [visibleCount, isFullscreen]);

  useEffect(() => {
    computeScale();
    window.addEventListener("resize", computeScale);
    return () => window.removeEventListener("resize", computeScale);
  }, [computeScale, viewMode]);


  const getExportFilename = () => {
    const safeName = tournamentName.replace(/[^a-zA-Z0-9]/g, '_');
    return `${safeName}_Bracket_${category}_Visual`;
  };
  const visibleRounds = rounds.filter((r) => !hiddenRounds.includes(r));
  // Slot layout, segment window and playoff rows: see bracketLayout.ts.
  const { roundData, baseSlots: currentBaseSlots, totalW, totalH } = computeBracketLayout(matches, rounds, visibleRounds, bracketSegment);

  // SVG connector lines — driven by the next round's slots, so a missing feeder
  // simply draws no stub instead of pulling the whole column out of alignment.
  const lines: React.ReactNode[] = bracketConnectors(roundData).map((l) => (
    <line key={l.key} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={cssVar("border-strong")} strokeWidth={1.5} />
  ));

  // Player path highlight
  const pathSet = !enablePathHighlight || !selectedPlayer ? new Set<string>() : bracketPathIds(matches, selectedPlayer);

  const scaledH = (totalH + PADDING * 2 + LABEL_H) * scale;
  const scaledW = (totalW + PADDING * 2) * scale;

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchTerm(val);
    
    if (val.length < 2) {
      if (val.length === 0 && enablePathHighlight) setSelectedPlayer(null);
      return;
    }

    const lower = val.toLowerCase();
    // A player still in Round 1 or the repechage isn't in the tree; an exact
    // name there beats a loose (fuzzy) hit in the tree.
    const earlyName = journeyMatches
      ? roadMatches
          .flatMap((m) => [m.team1_label, m.team2_label])
          .find((l): l is string => !!l && !isPlaceholderLabel(l) && l.toLowerCase().includes(lower))
      : undefined;
    const treeHit = findInBracket(roundData, val);
    const treeIsExact = !!treeHit?.playerName?.toLowerCase().includes(lower);
    const hit = treeHit && (treeIsExact || !earlyName) ? treeHit : null;

    if (hit) {
      const { pos: foundPos, ri: foundRi, playerName: exactPlayerName } = hit;
      if (exactPlayerName && !isPlaceholderLabel(exactPlayerName)) {
        setSelectedPlayer(exactPlayerName);
        if (enablePathHighlight) setShowRoadmap(true);
      }
      const x = foundRi * COL_W + PADDING;
      const y = foundPos.y + PADDING + LABEL_H;
      
      const scaledX = x * scale;
      const scaledY = y * scale;
      
      const scrollOpts = (el: HTMLDivElement) => ({
        left: Math.max(0, scaledX - el.clientWidth / 2 + (MATCH_W * scale) / 2),
        top: Math.max(0, scaledY - el.clientHeight / 2 + (MATCH_H * scale) / 2),
        behavior: "smooth" as ScrollBehavior,
      });

      normalContainerRef.current?.scrollTo(scrollOpts(normalContainerRef.current));
      fsContainerRef.current?.scrollTo(scrollOpts(fsContainerRef.current));
    } else {
      if (earlyName && enablePathHighlight) {
        setSelectedPlayer(earlyName);
        setShowRoadmap(true);
      } else if (val.length >= 2) {
        setSelectedPlayer(null);
        setShowRoadmap(false);
      }
    }
  };

  // Touch target height for player rows (min 44px for mobile)
  const playerRowH = isMobile ? PLAYER_ROW_H_MOBILE : PLAYER_ROW_H_DESKTOP;

  // ── Shared toolbar renderer (used in both normal and fullscreen mode) ──────
  const toolbar = (
    <BracketToolbar
      searchTerm={searchTerm}
      handleSearch={handleSearch}
      viewMode={viewMode}
      setViewMode={setViewMode}
      currentBaseSlots={currentBaseSlots}
      bracketSegment={bracketSegment}
      setBracketSegment={setBracketSegment}
      getExportFilename={getExportFilename}
      onExportExcel={onExportExcel}
      isFullscreen={isFullscreen}
      setIsFullscreen={setIsFullscreen}
      scale={scale}
      setScale={setScale}
      computeScale={computeScale}
      rounds={rounds}
      visibleRounds={visibleRounds}
      setHiddenRounds={setHiddenRounds}
      matches={matches}
    />
  );

  return (
    <>
    {/* ── Fullscreen overlay ────────────────────────────────────────────── */}
    {isFullscreen && (
      <div
        className="fixed inset-0 z-[9999] flex flex-col"
        style={{ background: cssVar("background") }}
      >
        {/* Fullscreen toolbar (reused) */}
        <div className="shrink-0">{toolbar}</div>
        {/* Bracket canvas — fills remaining space */}
        {viewMode === "list" ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-8">
            {/* list content rendered below */}
          </div>
        ) : (
          <div
            ref={fsContainerRef}
            className="flex-1"
            style={{
              overflowX: "auto",
              overflowY: "auto",
              WebkitOverflowScrolling: "touch" as React.CSSProperties["WebkitOverflowScrolling"],
              touchAction: pinchRef.current ? "none" : "pan-x pan-y",
            }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            <div
              id="bracket-visual-export-container"
              className="bracket-export-bg"
              style={{
                transformOrigin: "top left",
                transform: `scale(${scale})`,
                width: totalW + PADDING * 2,
                height: totalH + PADDING * 2 + LABEL_H,
                minWidth: (totalW + PADDING * 2) * scale,
                minHeight: (totalH + PADDING * 2 + LABEL_H) * scale,
                position: "relative",
              }}
            >
              {/* Round labels */}
              <div className="flex absolute top-0 left-0" style={{ paddingLeft: PADDING, paddingTop: PADDING / 2 }}>
                {roundData.map(({ ri, label, round }) => (
                  <div key={ri} style={{ width: COL_W, flexShrink: 0 }}
                    className="text-[10px] font-black uppercase tracking-widest text-info flex items-center gap-1"
                  >
                    {label}
                  </div>
                ))}
              </div>
              {/* SVG connector lines */}
              <svg
                style={{ position: "absolute", top: PADDING + LABEL_H, left: PADDING, overflow: "visible", pointerEvents: "none" }}
                width={totalW}
                height={totalH}
              >
                {lines}
              </svg>
              {/* Match cards */}
              {roundData.map(({ ri, positions }) =>
                positions.map(({ match: m, y }) => (
                  <MatchCard
                    key={m.id}
                    match={m}
                    x={ri * COL_W + PADDING}
                    y={y + PADDING + LABEL_H}
                    isHighlighted={pathSet.has(m.id)}
                    enablePathHighlight={enablePathHighlight}
                    selectedPlayer={selectedPlayer}
                    onHide={() => setHiddenRounds((h) => [...h, m.round])}
                    onPlayerClick={enablePathHighlight ? (name) => {
                      if (selectedPlayer === name) {
                        if (!showRoadmap) setShowRoadmap(true);
                        else {
                          setSelectedPlayer(null);
                          setShowRoadmap(false);
                        }
                      } else {
                        setSelectedPlayer(name);
                        setShowRoadmap(true);
                      }
                    } : undefined}
                    playerRowH={playerRowH}
                    category={category}
                    seeds={seeds}
                  />
                ))
              )}
            </div>
          </div>
        )}
      </div>
    )}

    {/* ── Normal (in-page) view ──────────────────────────────────────────── */}
    <div className="rounded-2xl border border-border-strong overflow-hidden" style={{ background: cssVar("background") }}>
      {/* Toolbar */}
      {toolbar}

      {/* View Content */}
      {viewMode === "list" ? (
        <BracketListView roundData={roundData} seeds={seeds} category={category} isMobile={isMobile} />
      ) : (
        /* Scrollable bracket */
        <div
          ref={normalContainerRef}
          style={{
            overflowX: "auto",
            overflowY: "auto",
            WebkitOverflowScrolling: "touch" as React.CSSProperties["WebkitOverflowScrolling"],
            touchAction: "pan-x pan-y",
            maxHeight: isMobile ? "60vh" : "75vh",
          }}
        >
          <div
            id="bracket-visual-export-container"
            className="bracket-export-bg"
            style={{
              transformOrigin: "top left",
              transform: `scale(${scale})`,
              width: totalW + PADDING * 2,
              height: totalH + PADDING * 2 + LABEL_H,
              minWidth: scaledW,
              minHeight: scaledH,
              position: "relative"
            }}
          >
            {/* Round labels */}
            <div className="flex absolute top-0 left-0" style={{ paddingLeft: PADDING, paddingTop: PADDING / 2 }}>
              {roundData.map(({ ri, label, round }) => (
                <div key={ri} style={{ width: COL_W, flexShrink: 0 }}
                  className="text-[10px] font-black uppercase tracking-widest text-center text-info flex items-center justify-center gap-1 group">
                  {label}
                </div>
              ))}
            </div>

            {/* SVG connectors */}
            <svg style={{ position: "absolute", left: PADDING, top: PADDING + LABEL_H, pointerEvents: "none" }}
              width={totalW} height={totalH} overflow="visible">
              {lines}
            </svg>

            {/* Match cards */}
            {roundData.map(({ ri, positions }) =>
              positions.map(({ match: m, y }) => {
                return (
                  <BracketTreeMatch
                    key={m.id}
                    match={m}
                    ri={ri}
                    y={y}
                    seeds={seeds}
                    pathSet={pathSet}
                    enablePathHighlight={enablePathHighlight}
                    selectedPlayer={selectedPlayer}
                    setSelectedPlayer={setSelectedPlayer}
                    category={category}
                    playerRowH={playerRowH}
                  />
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Roadmap modal */}
      {enablePathHighlight && selectedPlayer && showRoadmap && (
        <RoadmapPanel
          player={selectedPlayer}
          matches={roadMatches}
          isMobile={isMobile}
          onClose={() => setShowRoadmap(false)}
        />
      )}
    </div>
    </>
  );
}
