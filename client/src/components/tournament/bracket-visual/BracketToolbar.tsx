import type React from "react";
import type { BracketMatch } from "./types";
import { ZoomIn, ZoomOut, X, Download, Maximize2, Printer } from "lucide-react";
import { themeColor, themeColorFor } from "@/lib/themeColors";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  isPlayoffMatch,
  shortRoundName,
} from "../bracketLayout";

interface BracketToolbarProps {
  searchTerm: string;
  handleSearch: (e: React.ChangeEvent<HTMLInputElement>) => void;
  viewMode: "tree" | "list";
  setViewMode: React.Dispatch<React.SetStateAction<"tree" | "list">>;
  currentBaseSlots: number;
  bracketSegment: string;
  setBracketSegment: React.Dispatch<React.SetStateAction<string>>;
  getExportFilename: () => string;
  onExportExcel?: () => void;
  isFullscreen: boolean;
  setIsFullscreen: React.Dispatch<React.SetStateAction<boolean>>;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  computeScale: () => void;
  rounds: number[];
  visibleRounds: number[];
  setHiddenRounds: React.Dispatch<React.SetStateAction<number[]>>;
  matches: BracketMatch[];
}

/** Search, view, export, zoom and round controls above the draw (normal and fullscreen). */
export function BracketToolbar({
  searchTerm,
  handleSearch,
  viewMode,
  setViewMode,
  currentBaseSlots,
  bracketSegment,
  setBracketSegment,
  getExportFilename,
  onExportExcel,
  isFullscreen,
  setIsFullscreen,
  scale,
  setScale,
  computeScale,
  rounds,
  visibleRounds,
  setHiddenRounds,
  matches,
}: BracketToolbarProps) {
  return (
    <div className="flex flex-col md:flex-row gap-2 px-3 py-2 border-b border-border bg-background shadow-sm relative z-10">
      
      {/* --- ROW 1 --- */}
      <div className="flex items-center gap-2 w-full md:w-auto md:flex-1">
        {/* 1. Search & View */}
        <div className="flex items-center gap-1 bg-card/80 p-1 rounded-md border border-border-strong/60 shadow-sm flex-1 min-w-0 overflow-x-auto">
          <input
            type="text"
            placeholder="Find player..."
            value={searchTerm}
            onChange={handleSearch}
            className="bg-transparent text-foreground text-[10px] px-2 py-1 outline-none focus:text-primary w-24 shrink-0 placeholder:text-muted-foreground"
          />
          <div className="w-px h-3 bg-muted-strong mx-1 shrink-0" />
          <select
            value={viewMode}
            onChange={(e) => setViewMode(e.target.value as "tree" | "list")}
            className="bg-transparent text-soft text-[10px] outline-none cursor-pointer shrink-0"
          >
            <option value="tree" className="bg-card">Tree</option>
            <option value="list" className="bg-card">List</option>
          </select>
          {currentBaseSlots >= 16 && (
            <>
              <div className="w-px h-3 bg-muted-strong mx-1 shrink-0" />
              <select
                value={bracketSegment}
                onChange={(e) => setBracketSegment(e.target.value)}
                className="bg-transparent text-soft text-[10px] outline-none cursor-pointer shrink-0"
              >
                <option value="full" className="bg-card">Full</option>
                <option value="top-half" className="bg-card">Top ½</option>
                <option value="bottom-half" className="bg-card">Bot ½</option>
                {currentBaseSlots >= 32 && (
                  <>
                    <option value="q1" className="bg-card">Q1</option>
                    <option value="q2" className="bg-card">Q2</option>
                    <option value="q3" className="bg-card">Q3</option>
                    <option value="q4" className="bg-card">Q4</option>
                  </>
                )}
              </select>
            </>
          )}
        </div>

        {/* 2. Export Controls (Print & Download) */}
        <div className="flex items-center gap-1 bg-card/80 p-1 rounded-md border border-border-strong/60 shadow-sm shrink-0">
          {/* Print Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
                title="Print..."
              >
                <Printer size={12} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-44">
              {[1, 2, 4].map(pages => (
                <DropdownMenuItem
                  key={pages}
                  onClick={async () => {
                    const el = document.getElementById("bracket-visual-export-container");
                    if (el) {
                      el.classList.add("print-light-theme");
                      await new Promise(r => setTimeout(r, 50));
                      const paperCard = themeColorFor("paper", "card");
                      import("@/utils/exportUtils").then(({ exportElementToPDF }) => {
                        exportElementToPDF(el, `${getExportFilename()}_Print_${pages}Pg`, paperCard, { transform: 'scale(1)', backgroundColor: paperCard }, pages).finally(() => {
                          el.classList.remove("print-light-theme");
                        });
                      });
                    }
                  }}
                  className="text-xs cursor-pointer"
                >
                  {pages === 1 ? "Single Page (Full)" : pages === 2 ? "2 Pages (Halves)" : "4 Pages (Quarters)"}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="w-px h-3 bg-muted-strong mx-0.5 shrink-0" />

          {/* Download Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
                title="Download..."
              >
                <Download size={12} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-32">
              <DropdownMenuItem
                onClick={() => {
                  const el = document.getElementById("bracket-visual-export-container");
                  if (el) import("@/utils/exportUtils").then(({ exportElementToPDF }) => exportElementToPDF(el, getExportFilename(), themeColor("background"), { transform: 'scale(1)' }));
                }}
                className="text-xs cursor-pointer"
              >
                As PDF
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const el = document.getElementById("bracket-visual-export-container");
                  if (el) import("@/utils/exportUtils").then(({ exportElementToImage }) => exportElementToImage(el, getExportFilename(), themeColor("background"), { transform: 'scale(1)' }));
                }}
                className="text-xs cursor-pointer"
              >
                As PNG
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const el = document.getElementById("bracket-visual-export-container");
                  if (el) import("@/utils/exportUtils").then(({ exportElementToJpeg }) => exportElementToJpeg(el, getExportFilename(), themeColor("background"), { transform: 'scale(1)' }));
                }}
                className="text-xs cursor-pointer"
              >
                As JPG
              </DropdownMenuItem>
              {onExportExcel && (
                <DropdownMenuItem
                  onClick={onExportExcel}
                  className="text-xs cursor-pointer text-success focus:text-success/80"
                >
                  As Excel
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Fullscreen Close Button (inline with toolbar) */}
        {isFullscreen && (
          <button
            onClick={() => setIsFullscreen(false)}
            className="ml-auto w-8 h-8 flex items-center justify-center rounded-full bg-card/90 text-soft border border-border-strong shadow-sm hover:bg-danger/20 hover:text-danger active:scale-95 transition-all shrink-0"
            title="Exit Fullscreen"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* --- ROW 2 --- */}
      <div className="flex items-center justify-between gap-2 w-full md:w-auto shrink-0">
        {/* 3. Zoom & Fullscreen Controls */}
        <div className="flex items-center gap-1 bg-card/80 p-1 rounded-md border border-border-strong/60 shadow-sm shrink-0 overflow-x-auto">
          <button
            onClick={() => setScale((s) => Math.max(0.3, +(s - 0.1).toFixed(1)))}
            className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
            aria-label="Zoom out"
          >
            <ZoomOut size={12} />
          </button>
          <span className="text-[10px] font-mono font-medium text-muted-foreground w-7 text-center tabular-nums shrink-0">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={() => setScale((s) => Math.min(2.5, +(s + 0.1).toFixed(1)))}
            className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
            aria-label="Zoom in"
          >
            <ZoomIn size={12} />
          </button>
          <button
            onClick={computeScale}
            className="text-[10px] font-bold uppercase text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
          >
            Fit
          </button>
          
          {/* Fullscreen toggle */}
          {!isFullscreen && (
            <>
              <div className="w-px h-3 bg-muted-strong mx-0.5 shrink-0" />
              <button
                onClick={() => setIsFullscreen(true)}
                className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors shrink-0"
                title="Fullscreen"
              >
                <Maximize2 size={12} />
              </button>
            </>
          )}
        </div>

        {/* 4. Start the draw at a round (early, finished rounds start hidden) */}
        {rounds.length > 2 && (
          <label className="flex items-center gap-1.5 bg-card/80 px-2 py-1 rounded-md border border-border-strong/60 shadow-sm shrink-0 text-[10px] font-bold uppercase text-muted-foreground">
            From
            <select
              value={visibleRounds[0] ?? rounds[0]}
              onChange={(e) => {
                const from = Number(e.target.value);
                setHiddenRounds(rounds.filter((r) => r < from));
              }}
              className="bg-transparent text-foreground text-[11px] font-black normal-case outline-none cursor-pointer"
              aria-label="Show the draw from round"
            >
              {rounds.map((r) => {
                const name = matches.find((m) => m.round === r && !isPlayoffMatch(m))?.round_name;
                return (
                  <option key={r} value={r} className="bg-card">
                    {shortRoundName(name, r)}
                  </option>
                );
              })}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
