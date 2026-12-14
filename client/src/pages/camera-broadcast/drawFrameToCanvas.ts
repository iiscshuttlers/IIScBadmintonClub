import { themeColor, themeColorAlpha, themeFont, withAlpha, type ThemeColorToken } from "@/lib/themeColors";
import { type OverlayGlass } from "./overlayPresets";
import { type MatchData } from "./types";

/** The overlay colours chosen in the YouTube setup drawer, burned into each frame. */
export interface OverlayStyle {
  scoreTextColor: ThemeColorToken;
  serverDotColor: ThemeColorToken;
  cardGlass: OverlayGlass;
}

// Canvas Compositing: Burn live scoreboard overlay directly into recorded video frames
export function drawFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  videoEl: HTMLVideoElement,
  match: MatchData | null,
  { scoreTextColor, serverDotColor, cardGlass }: OverlayStyle
) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;

  // 1. Draw raw camera video
  ctx.drawImage(videoEl, 0, 0, width, height);

  // Theme colours and fonts for the burned-in overlay
  const scoreColor = themeColor(scoreTextColor);
  const dotColor = themeColor(serverDotColor);
  const fg = themeColor("foreground");
  const metaColor = themeColor("muted-foreground");
  const idleDot = themeColor("faint");
  const rowBg = themeColorAlpha("muted", 0.75);
  const pointsBg = themeColorAlpha("background", 0.95);
  const bodyFont = themeFont("body");
  const statFont = themeFont("stat");

  // 2. Draw lower-third scoreboard overlay bug at bottom left
  const bugWidth = Math.min(440, width * 0.85);
  const bugHeight = 135;
  const bugX = 30;
  const bugY = height - bugHeight - 30;

  // Background card with dark translucent glassmorphism
  ctx.save();
  ctx.fillStyle = themeColorAlpha(cardGlass.token, cardGlass.alpha);
  ctx.shadowColor = themeColor("scrim");
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.roundRect(bugX, bugY, bugWidth, bugHeight, 16);
  ctx.fill();
  ctx.restore();

  // Header bar (Category + Round)
  ctx.save();
  ctx.fillStyle = themeColorAlpha("background", 0.88);
  ctx.beginPath();
  ctx.roundRect(bugX, bugY, bugWidth, 28, [16, 16, 0, 0]);
  ctx.fill();

  // Category Badge
  ctx.fillStyle = themeColor("info");
  ctx.beginPath();
  ctx.roundRect(bugX + 10, bugY + 5, 48, 18, 4);
  ctx.fill();

  ctx.fillStyle = themeColor("info-foreground");
  ctx.font = `bold 11px ${bodyFont}`;
  ctx.textAlign = "center";
  ctx.fillText(match?.category || "LIVE", bugX + 34, bugY + 18);

  // Round Name
  ctx.fillStyle = themeColor("soft");
  ctx.font = `bold 11px ${bodyFont}`;
  ctx.textAlign = "left";
  ctx.fillText(match?.round_name || "Court Match", bugX + 66, bugY + 18);

  // DEUCE / MATCH POINT alert badge
  if (match?.live_score?.is_deuce) {
    ctx.fillStyle = themeColor("warning");
    ctx.font = `bold 10px ${bodyFont}`;
    ctx.textAlign = "right";
    ctx.fillText("⚡ DEUCE", bugX + bugWidth - 10, bugY + 18);
  } else if (match?.live_score?.is_match_point) {
    ctx.fillStyle = themeColor("danger");
    ctx.font = `bold 10px ${bodyFont}`;
    ctx.textAlign = "right";
    ctx.fillText("🔥 MATCH POINT", bugX + bugWidth - 10, bugY + 18);
  }
  ctx.restore();

  // Team 1 Row
  const row1Y = bugY + 34;
  ctx.save();
  ctx.fillStyle = rowBg;
  ctx.beginPath();
  ctx.roundRect(bugX + 8, row1Y, bugWidth - 16, 42, 10);
  ctx.fill();

  // Server Dot Team 1
  if (match?.live_score?.server === 1) {
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 8;
  } else {
    ctx.fillStyle = idleDot;
    ctx.shadowBlur = 0;
  }
  ctx.beginPath();
  ctx.arc(bugX + 22, row1Y + 21, 5, 0, Math.PI * 2);
  ctx.fill();


  // Team 1 Label
  ctx.fillStyle = fg;
  ctx.font = `bold 14px ${bodyFont}`;
  ctx.textAlign = "left";
  ctx.fillText(match?.team1_label || "Team 1", bugX + 35, row1Y + 26);

  // Team 1 Sets
  ctx.fillStyle = metaColor;
  ctx.font = `bold 11px ${bodyFont}`;
  ctx.textAlign = "right";
  ctx.fillText(`${match?.live_score?.t1_sets || 0} set`, bugX + bugWidth - 65, row1Y + 26);

  // Team 1 Points Box (Glowing Neon)
  ctx.save();
  ctx.fillStyle = pointsBg;
  ctx.strokeStyle = withAlpha(scoreColor, 0.4);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bugX + bugWidth - 55, row1Y + 6, 44, 30, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = scoreColor;
  ctx.shadowColor = scoreColor;
  ctx.shadowBlur = 12;
  ctx.font = `bold 18px ${statFont}`;
  ctx.textAlign = "center";
  ctx.fillText(String(match?.live_score?.t1_points ?? 0), bugX + bugWidth - 33, row1Y + 27);
  ctx.restore();

  // Team 2 Row
  const row2Y = bugY + 82;
  ctx.save();
  ctx.fillStyle = rowBg;
  ctx.beginPath();
  ctx.roundRect(bugX + 8, row2Y, bugWidth - 16, 42, 10);
  ctx.fill();

  // Server Dot Team 2
  if (match?.live_score?.server === 2) {
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 8;
  } else {
    ctx.fillStyle = idleDot;
    ctx.shadowBlur = 0;
  }
  ctx.beginPath();
  ctx.arc(bugX + 22, row2Y + 21, 5, 0, Math.PI * 2);
  ctx.fill();

  // Team 2 Label
  ctx.fillStyle = fg;
  ctx.font = `bold 14px ${bodyFont}`;
  ctx.textAlign = "left";
  ctx.fillText(match?.team2_label || "Team 2", bugX + 35, row2Y + 26);

  // Team 2 Sets
  ctx.fillStyle = metaColor;
  ctx.font = `bold 11px ${bodyFont}`;
  ctx.textAlign = "right";
  ctx.fillText(`${match?.live_score?.t2_sets || 0} set`, bugX + bugWidth - 65, row2Y + 26);

  // Team 2 Points Box (Glowing Neon)
  ctx.save();
  ctx.fillStyle = pointsBg;
  ctx.strokeStyle = withAlpha(scoreColor, 0.4);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bugX + bugWidth - 55, row2Y + 6, 44, 30, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = scoreColor;
  ctx.shadowColor = scoreColor;
  ctx.shadowBlur = 12;
  ctx.font = `bold 18px ${statFont}`;
  ctx.textAlign = "center";
  ctx.fillText(String(match?.live_score?.t2_points ?? 0), bugX + bugWidth - 33, row2Y + 27);
  ctx.restore();
}
