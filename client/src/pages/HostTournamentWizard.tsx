import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLocation } from 'wouter';
import { UploadCloud, CheckCircle2, ChevronRight, ChevronLeft, Download, Eye, ArrowLeft, Loader2, Star, Circle, AlertTriangle, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { tournamentService, playerService } from '@/services';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useHistoryStep } from '@/hooks/useHistoryStep';
import { BackButton } from '@/components/ui/BackButton';
import { tournamentManagePath } from '@/lib/tournamentRoutes';
import { toast } from 'sonner';
import { TeamFormatConfigPanel, RubberConfig } from '@/components/admin/TeamFormatConfigPanel';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { currentYearIST, todayIST } from "@/lib/dates";
import {
  ROSTER_TEMPLATE_COLUMNS,
  parseTeamRosterCsv,
  rosterGenderCounts,
  rosterSizeWarnings,
  type RosterCsvParse,
} from "@/lib/teamRosterCsv";
import { importTeamRosters, rosterImportSummary } from "@/services/team/rosterImport";

const PageTransition = ({ children }: { children: React.ReactNode }) => (
  <motion.div
    initial={{ opacity: 0, y: 15 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -15 }}
    transition={{ duration: 0.25, ease: 'easeOut' }}
  >
    {children}
  </motion.div>
);

/**
 * Ranked / casual selector. Ranked (ELO-affecting) events are admin-only; a
 * non-admin host sees a locked "casual" explainer. Mirrors the DB ranked-gate.
 */
function RankedToggle({
  isAdmin,
  countsForElo,
  setCountsForElo,
  team,
}: {
  isAdmin: boolean;
  countsForElo: boolean;
  setCountsForElo: (v: boolean) => void;
  team?: boolean;
}) {
  if (!isAdmin) {
    return (
      <div className="flex items-start gap-3 p-4 border border-border rounded-xl bg-muted/40">
        <Circle className="w-5 h-5 mt-0.5 text-muted-foreground shrink-0" />
        <div>
          <div className="font-bold text-soft">Casual event — won't affect ELO</div>
          <div className="text-xs text-muted-foreground">
            Only club admins can create ranked tournaments. Your event runs as a casual tournament and
            won't change any player's ELO, win/loss record or stats.
          </div>
        </div>
      </div>
    );
  }
  return (
    <label
      className={`flex items-center gap-3 p-4 border rounded-xl cursor-pointer transition-colors ${
        countsForElo
          ? 'border-warning/40 bg-warning/10'
          : 'border-border hover:bg-muted/50'
      }`}
    >
      <input
        type="checkbox"
        checked={countsForElo}
        onChange={(e) => setCountsForElo(e.target.checked)}
        className="w-5 h-5 accent-warning"
      />
      <Star className={`w-5 h-5 shrink-0 ${countsForElo ? 'text-gold fill-gold' : 'text-muted-foreground'}`} />
      <div>
        <div className="font-bold text-soft">Ranked — count for ELO</div>
        <div className="text-xs text-muted-foreground">
          {team ? 'Team rubbers' : 'Matches'} update players' personal and category ELO. Uncheck for a casual event.
        </div>
      </div>
    </label>
  );
}

/**
 * Imports the roster CSV into a TEAM tournament that was just created, with the
 * Teams tab's import. Never throws: the tournament stays created and a toast
 * says what went in and what is left for the Teams tab.
 */
async function importWizardRoster(tournamentId: string, roster: RosterCsvParse) {
  const toastId = toast.loading(`Importing ${roster.teams.length} team(s)…`);
  try {
    const result = await importTeamRosters({
      tournamentId,
      teams: roster.teams,
      mode: 'merge',
      matchByName: true,
      onProgress: (done, total) => toast.loading(`Importing teams… ${done} of ${total} players`, { id: toastId }),
    });
    const summary = rosterImportSummary(result, roster.teams.length);
    if (summary.ok) toast.success(summary.title, { id: toastId, description: summary.description, duration: 8000 });
    else toast.warning(summary.title, { id: toastId, description: summary.description, duration: 15000 });
  } catch (err) {
    console.error('Roster import error:', err);
    toast.warning('Tournament created, but the teams could not be imported', {
      id: toastId,
      description: 'Import the roster CSV again from the Teams tab.',
      duration: 15000,
    });
  }
}

export default function HostTournamentWizard() {
  usePageMeta({
    title: "Host a tournament",
    description: "Create and run your own badminton tournament, powered by UmpireApp.",
  });

  const { session, isAdmin } = useAuth();
  const [, navigate] = useLocation();

  // Persist state in localStorage
  const loadState = (key: string, defaultValue: any) => {
    const saved = localStorage.getItem(`wizard_${key}`);
    return saved ? JSON.parse(saved) : defaultValue;
  };

  // Each step is a history entry, so the phone's Back key, the browser's Back
  // and both on-screen Back controls all return to the previous step.
  const { value: step, go: goToStep, back: stepBack } = useHistoryStep<number>(
    'hostWizardStep',
    () => loadState('step', 1),
    (s) => (s > 1 ? s - 1 : undefined),
  );
  const [name, setName] = useState(() => loadState('name', ''));
  const [location, setLocation] = useState(() => loadState('location', ''));
  const [startDate, setStartDate] = useState(() => loadState('startDate', ''));
  const [endDate, setEndDate] = useState(() => loadState('endDate', ''));
  const [formatFamily, setFormatFamily] = useState<'TEAM' | 'OPEN_EVENT'>(() => loadState('formatFamily', 'TEAM'));
  const [format, setFormat] = useState(() => loadState('format', 'standard'));
  const [lineupEntry, setLineupEntry] = useState<'CAPTAINS' | 'HOST'>(() => loadState('lineupEntry', 'CAPTAINS'));
  const [countsForElo, setCountsForElo] = useState<boolean>(() => loadState('countsForElo', true));
  const [ignoreGenderRules, setIgnoreGenderRules] = useState<boolean>(() => loadState('ignoreGenderRules', false));
  const [playDeadRubbers, setPlayDeadRubbers] = useState<boolean>(() => loadState('playDeadRubbers', true));
  
  const [customRubbers, setCustomRubbers] = useState<RubberConfig[]>(() => loadState('customRubbers', []));
  const [teamRosterMin, setTeamRosterMin] = useState<number>(() => loadState('teamRosterMin', 4));
  const [teamRosterMax, setTeamRosterMax] = useState<number>(() => loadState('teamRosterMax', 10));
  const [tiePointsWin, setTiePointsWin] = useState<number>(() => loadState('tiePointsWin', 2));
  const [tiePointsDraw, setTiePointsDraw] = useState<number>(() => loadState('tiePointsDraw', 1));
  const [maxRubbersPerMale, setMaxRubbersPerMale] = useState<number>(() => loadState('maxRubbersPerMale', 2));
  const [maxRubbersPerFemale, setMaxRubbersPerFemale] = useState<number>(() => loadState('maxRubbersPerFemale', 2));
  const [allowSameDisciplineRepeat, setAllowSameDisciplineRepeat] = useState<boolean>(() => loadState('allowSameDisciplineRepeat', false));
  const [allowSameEventRepeatInDecider, setAllowSameEventRepeatInDecider] = useState<boolean>(() => loadState('allowSameEventRepeatInDecider', false));

  const [file, setFile] = useState<File | null>(null);
  const [parsedTeams, setParsedTeams] = useState<number>(0);
  const [previewData, setPreviewData] = useState<string[][]>([]);
  const [csvText, setCsvText] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // TEAM: the roster CSV grouped into teams, the same way the Teams tab's import reads it.
  const rosterParse = useMemo(
    () => (formatFamily === 'TEAM' && csvText ? parseTeamRosterCsv(csvText, { columns: ROSTER_TEMPLATE_COLUMNS }) : null),
    [csvText, formatFamily],
  );
  const rosterMin = format === 'standard' ? 4 : teamRosterMin;
  const rosterMax = format === 'standard' ? 10 : teamRosterMax;
  const rosterNotes = useMemo(
    () => (rosterParse ? [...rosterParse.warnings, ...rosterSizeWarnings(rosterParse.teams, rosterMin, rosterMax)] : []),
    [rosterParse, rosterMin, rosterMax],
  );

  useEffect(() => {
    localStorage.setItem('wizard_step', JSON.stringify(step));
    localStorage.setItem('wizard_name', JSON.stringify(name));
    localStorage.setItem('wizard_location', JSON.stringify(location));
    localStorage.setItem('wizard_startDate', JSON.stringify(startDate));
    localStorage.setItem('wizard_endDate', JSON.stringify(endDate));
    localStorage.setItem('wizard_formatFamily', JSON.stringify(formatFamily));
    localStorage.setItem('wizard_format', JSON.stringify(format));
    localStorage.setItem('wizard_lineupEntry', JSON.stringify(lineupEntry));
    localStorage.setItem('wizard_countsForElo', JSON.stringify(countsForElo));
    localStorage.setItem('wizard_ignoreGenderRules', JSON.stringify(ignoreGenderRules));
    localStorage.setItem('wizard_playDeadRubbers', JSON.stringify(playDeadRubbers));
    
    localStorage.setItem('wizard_customRubbers', JSON.stringify(customRubbers));
    localStorage.setItem('wizard_teamRosterMin', JSON.stringify(teamRosterMin));
    localStorage.setItem('wizard_teamRosterMax', JSON.stringify(teamRosterMax));
    localStorage.setItem('wizard_tiePointsWin', JSON.stringify(tiePointsWin));
    localStorage.setItem('wizard_tiePointsDraw', JSON.stringify(tiePointsDraw));
    localStorage.setItem('wizard_maxRubbersPerMale', JSON.stringify(maxRubbersPerMale));
    localStorage.setItem('wizard_maxRubbersPerFemale', JSON.stringify(maxRubbersPerFemale));
    localStorage.setItem('wizard_allowSameDisciplineRepeat', JSON.stringify(allowSameDisciplineRepeat));
    localStorage.setItem('wizard_allowSameEventRepeatInDecider', JSON.stringify(allowSameEventRepeatInDecider));
  }, [step, name, location, startDate, endDate, formatFamily, format, lineupEntry, countsForElo, ignoreGenderRules, playDeadRubbers, customRubbers, teamRosterMin, teamRosterMax, tiePointsWin, tiePointsDraw, maxRubbersPerMale, maxRubbersPerFemale, allowSameDisciplineRepeat, allowSameEventRepeatInDecider]);


  const parseCsvText = (text: string, filename: string) => {
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    const parsed = lines.map(l => l.split(','));
    const dataRows = parsed.slice(1);
    if (formatFamily === 'OPEN_EVENT') {
      setParsedTeams(dataRows.length);
    } else {
      setParsedTeams(parseTeamRosterCsv(text, { columns: ROSTER_TEMPLATE_COLUMNS }).teams.length);
    }
    setPreviewData(parsed);
    setCsvText(text);
    setFile(new File([text], filename, { type: 'text/csv' }));
    toast.success("CSV loaded successfully");
  };

  const clearCsv = () => {
    setFile(null);
    setParsedTeams(0);
    setPreviewData([]);
    setCsvText('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // The two templates differ, so a file loaded for one tournament type is dropped when the type changes.
  const chooseFormatFamily = (family: 'TEAM' | 'OPEN_EVENT') => {
    if (family !== formatFamily) clearCsv();
    setFormatFamily(family);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = e.target.files?.[0];
    if (uploaded) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        parseCsvText(text, uploaded.name);
      };
      reader.readAsText(uploaded);
    }
    e.target.value = ''; // so choosing the same file again reloads it
  };

  const handleDownloadTemplate = () => {
    const csvContent = formatFamily === 'OPEN_EVENT'
      ? "data:text/csv;charset=utf-8,category,player1_name,player1_email,player2_name,player2_email,seed\nMS,John Doe,john@gmail.com,,,1\nWS,Jane Smith,jane@iisc.ac.in,,,\nMD,John Doe,john@gmail.com,Sam Lee,sam@gmail.com,\nXD,John Doe,john@gmail.com,Jane Smith,jane@iisc.ac.in,2"
      : "data:text/csv;charset=utf-8,team_name,player_name,email,gender\nTeam Alpha,John Doe,john@gmail.com,M\nTeam Alpha,Jane Smith,jane@iisc.ac.in,F";
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", formatFamily === 'OPEN_EVENT' ? "entrants_template.csv" : "roster_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isStep1Valid = name.trim().length > 0 && location.trim().length > 0;

  const tbd = /^(na|n\/a|tbd|ytd|tba|-|none|)$/i;
  const csvWarnings = useMemo(() => {
    if (previewData.length < 2 || formatFamily !== 'OPEN_EVENT') return new Map<number, string>();
    const warnings = new Map<number, string>();
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const dataRows = previewData.slice(1);

    // Track names and pairs for dedup
    const seenNames = new Map<string, number>(); // norm(name) -> first row index
    const seenPairs = new Map<string, number>(); // sorted pair key -> first row index

    dataRows.forEach((row, i) => {
      const cat = (row[0] ?? '').trim().toUpperCase();
      const rawP1 = (row[1] ?? '').trim();
      const p1 = tbd.test(rawP1) ? '' : norm(rawP1);
      const p2Raw = (row[3] ?? '').trim();
      const p2 = tbd.test(p2Raw) ? '' : norm(p2Raw);
      const doubles = ['MD', 'WD', 'XD'].includes(cat);

      if (!p1) {
        warnings.set(i, 'Placeholder row — will be skipped');
        return;
      }

      if (doubles && p1 && p2) {
        const pairKey = `${cat}:${[p1, p2].sort().join('+')}`;
        if (seenPairs.has(pairKey)) {
          const prevRow = seenPairs.get(pairKey)!;
          warnings.set(i, `Duplicate pair — same as row ${prevRow + 1}`);
          if (!warnings.has(prevRow)) warnings.set(prevRow, `Duplicate pair — same as row ${i + 1}`);
        } else {
          seenPairs.set(pairKey, i);
        }
      }

      // Check if same player appears in multiple entries within same category
      const checkName = (n: string, role: string) => {
        if (!n) return;
        const key = `${cat}:${n}`;
        if (seenNames.has(key)) {
          const prevRow = seenNames.get(key)!;
          warnings.set(i, `${role} "${row[1]?.trim() || row[3]?.trim()}" also in row ${prevRow + 1}`);
          if (!warnings.has(prevRow)) warnings.set(prevRow, `Player also appears in row ${i + 1}`);
        } else {
          seenNames.set(key, i);
        }
      };
      checkName(p1, 'Player');
      if (p2) checkName(p2, 'Partner');
    });
    return warnings;
  }, [previewData, formatFamily]);

  const removePreviewRow = (rowIndex: number) => {
    const updated = previewData.filter((_, i) => i !== rowIndex + 1); // +1 for header
    setPreviewData(updated);
    setParsedTeams(updated.length - 1);
    if (updated.length <= 1) {
      setFile(null);
      setParsedTeams(0);
    }
  };

  const handleNext = () => {
    if (step === 1 && !isStep1Valid) return;
    if (step === 4) {
      handlePublish();
    } else {
      goToStep(Math.min(4, step + 1));
    }
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    try {
      if (!session?.user?.id) {
        toast.error("You must be logged in to create a tournament");
        setIsPublishing(false);
        return;
      }
      
      const payload: any = {
        name,
        venue: location,
        start_date: startDate || todayIST(),
        end_date: endDate || null,
        tournament_type: formatFamily === 'TEAM' ? 'team' : 'open',
        bracket_format: 'single_elimination',
        status: 'draft',
        created_by: session.user.id,
        year: currentYearIST(),
        categories: ['MS', 'WS', 'MD', 'WD', 'XD'],
        description: `Format: ${formatFamily === 'TEAM' ? (format === 'standard' ? 'BWF Standard' : 'Custom Format') : 'Open Event'}`,
        format_family: formatFamily,
        // Ranked events are admin-only; self-hosted tournaments are always
        // casual. The DB ranked-gate trigger enforces this server-side too.
        counts_for_elo: isAdmin ? countsForElo : false,
      };

      if (formatFamily === 'TEAM') {
        payload.ignore_gender_rules = ignoreGenderRules;
        payload.play_dead_rubbers = playDeadRubbers;
        payload.max_rubbers_per_player = Math.max(maxRubbersPerMale, maxRubbersPerFemale);
        
        if (format === 'standard') {
          payload.team_roster_min = 4;
          payload.team_roster_max = 10;
          payload.tie_points_win = 2;
          payload.tie_points_draw = 1;
          payload.tie_format_config = {
            rubbers: [
              { order: 1, label: 'MS1', category: 'MS', points: 1, best_of_sets: 3, points_to_win: 21 },
              { order: 2, label: 'WS1', category: 'WS', points: 1, best_of_sets: 3, points_to_win: 21 },
              { order: 3, label: 'MD1', category: 'MD', points: 1, best_of_sets: 3, points_to_win: 21 },
              { order: 4, label: 'WD1', category: 'WD', points: 1, best_of_sets: 3, points_to_win: 21 },
              { order: 5, label: 'XD1', category: 'XD', points: 1, best_of_sets: 3, points_to_win: 21 }
            ],
            max_rubbers_per_male: maxRubbersPerMale,
            max_rubbers_per_female: maxRubbersPerFemale,
            allow_same_discipline_repeat: allowSameDisciplineRepeat,
            allow_same_event_repeat_in_decider: allowSameEventRepeatInDecider,
            play_dead_rubbers: playDeadRubbers,
            draw_allowed: false
          };
        } else {
          payload.team_roster_min = teamRosterMin;
          payload.team_roster_max = teamRosterMax;
          payload.tie_points_win = tiePointsWin;
          payload.tie_points_draw = tiePointsDraw;
          payload.tie_format_config = {
            rubbers: customRubbers,
            max_rubbers_per_male: maxRubbersPerMale,
            max_rubbers_per_female: maxRubbersPerFemale,
            allow_same_discipline_repeat: allowSameDisciplineRepeat,
            allow_same_event_repeat_in_decider: allowSameEventRepeatInDecider,
            play_dead_rubbers: playDeadRubbers,
            draw_allowed: true // Or calculate based on points
          };
        }
      }

      const data = await tournamentService.createTournament(payload as any);

      // TEAM: create the uploaded teams and rosters. Failures are reported, never fatal.
      if (data?.id && formatFamily === 'TEAM' && file && rosterParse && rosterParse.teams.length > 0) {
        await importWizardRoster(data.id, rosterParse);
      }

      // Import CSV entrants if provided
      if (data?.id && file && previewData.length > 1 && formatFamily === 'OPEN_EVENT') {
        try {
          const players = await playerService.getActivePlayersForMatching();
          const matchPlayer = (name: string, email: string) => {
            if (!name && !email) return null;
            return (players ?? []).find(p => {
              if (email && p.email && p.email.toLowerCase() === email.toLowerCase()) return true;
              if (email && p.iisc_email && p.iisc_email.toLowerCase() === email.toLowerCase()) return true;
              if (name && p.full_name && p.full_name.toLowerCase() === name.toLowerCase()) return true;
              return false;
            }) ?? null;
          };
          const dataRows = previewData.slice(1);
          const byCat: Record<string, { player_id: string | null, partner_id: string | null, display_name: string, seed: number | null }[]> = {};
          for (const row of dataRows) {
            const cat = (row[0] ?? '').trim().toUpperCase();
            if (!cat) continue;
            const placeholder = /^(na|n\/a|tbd|ytd|tba|-|none|)$/i;
            const rawP1Name = (row[1] ?? '').trim();
            const p1Name = placeholder.test(rawP1Name) ? '' : rawP1Name;
            const p1Email = placeholder.test((row[2] ?? '').trim()) ? '' : (row[2] ?? '').trim();
            const rawP2Name = (row[3] ?? '').trim();
            const p2Name = placeholder.test(rawP2Name) ? '' : rawP2Name;
            const p2Email = placeholder.test((row[4] ?? '').trim()) ? '' : (row[4] ?? '').trim();
            if (!p1Name && !p1Email) continue;
            const seedVal = row[5] ? parseInt(row[5]) : null;
            const m1 = matchPlayer(p1Name, p1Email);
            const m2 = matchPlayer(p2Name, p2Email);
            const doubles = ['MD', 'WD', 'XD'].includes(cat);
            const displayName = doubles && p2Name ? `${p1Name} & ${p2Name}` : p1Name;
            if (!byCat[cat]) byCat[cat] = [];
            // Skip duplicates: reverse-pair by name, or same player_id already in category
            const isDupe = (() => {
              if (doubles && p1Name && p2Name) {
                const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ');
                if (byCat[cat].some(e => {
                  const dn = e.display_name ?? '';
                  const [ea, eb] = dn.split(' & ').map(norm);
                  return (ea === norm(p2Name) && eb === norm(p1Name));
                })) return true;
              }
              // Same player_id already registered in this category
              if (m1?.id && byCat[cat].some(e => e.player_id === m1!.id || e.partner_id === m1!.id)) return true;
              if (m2?.id && byCat[cat].some(e => e.player_id === m2!.id || e.partner_id === m2!.id)) return true;
              return false;
            })();
            if (isDupe) continue;
            byCat[cat].push({
              player_id: m1?.id ?? null,
              partner_id: m2?.id ?? null,
              display_name: displayName || null!,
              seed: seedVal,
            });
          }
          let imported = 0, failed = 0;
          for (const [cat, entries] of Object.entries(byCat)) {
            let nextSeed = 1;
            for (const entry of entries) {
              try {
                await tournamentService.addTournamentParticipant({
                  tournament_id: data.id,
                  category: cat,
                  player_id: entry.player_id,
                  partner_id: entry.partner_id,
                  display_name: entry.display_name,
                  seed: entry.seed ?? nextSeed,
                });
                imported++;
              } catch (insertErr: any) {
                console.error(`Failed to import ${entry.display_name} in ${cat}:`, insertErr?.message || insertErr);
                failed++;
              }
              nextSeed++;
            }
          }
          if (imported > 0) toast.success(`${imported} entrant(s) imported from CSV`);
          if (failed > 0) toast.error(`${failed} entrant(s) failed to import — add them from the dashboard`);
        } catch (csvErr) {
          console.error("CSV import error:", csvErr);
          toast.error("Tournament created but CSV import failed — import from the dashboard.");
        }
      }

      // Cleanup
      ['wizard_step', 'wizard_name', 'wizard_location', 'wizard_startDate', 'wizard_endDate', 'wizard_formatFamily', 'wizard_format', 'wizard_lineupEntry', 'wizard_countsForElo', 'wizard_ignoreGenderRules', 'wizard_playDeadRubbers', 'wizard_customRubbers', 'wizard_teamRosterMin', 'wizard_teamRosterMax', 'wizard_tiePointsWin', 'wizard_tiePointsDraw', 'wizard_maxRubbersPerMale', 'wizard_maxRubbersPerFemale', 'wizard_allowSameDisciplineRepeat', 'wizard_allowSameEventRepeatInDecider']
        .forEach(k => localStorage.removeItem(k));

        
      // Auto-assign creator as organizer
      if (data?.id && session.user.id) {
        await tournamentService.assignTournamentOfficial({
          tournament_id: data.id,
          user_id: session.user.id,
          role: "ORGANIZER",
          assigned_by: session.user.id,
        });
      }

      toast.success("Tournament created as a draft");
      navigate(data?.id ? tournamentManagePath(data.id) : (isAdmin ? '/tournament-admin' : '/host-tournament'));
      
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || 'Failed to create tournament.');
      setIsPublishing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card shrink-0 sticky top-0 z-10 shadow-sm">
        <BackButton
          parent="/host-tournament"
          onBeforeLeave={stepBack}
          aria-label="Back"
          className="p-2 -ml-2 rounded-lg text-muted-foreground hover:bg-muted transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </BackButton>
        <div className="min-w-0">
          <h1 className="text-sm font-black text-foreground truncate">Host a tournament</h1>
          <p className="text-xs text-muted-foreground truncate">Native Wizard</p>
        </div>
      </div>
      
      <div className="max-w-3xl mx-auto px-4 py-8 pb-24">
        <h1 className="text-2xl sm:text-3xl font-black text-foreground mb-6">Create Tournament</h1>
        
        {/* Stepper */}
        <div className="space-y-2 mb-8">
          <div className="flex gap-2">
            {[1, 2, 3, 4].map(s => (
              <div key={s} className={`flex-1 h-2 rounded-full transition-all duration-300 ${s <= step ? 'bg-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_50%,transparent)]' : 'bg-muted'}`} />
            ))}
          </div>
          <div className="grid grid-cols-4 text-[10px] sm:text-xs font-bold text-muted-foreground">
            <span className={step >= 1 ? "text-primary font-black" : ""}>1. Details</span>
            <span className={step >= 2 ? "text-primary font-black text-center" : "text-center"}>2. Rules</span>
            <span className={step >= 3 ? "text-primary font-black text-center" : "text-center"}>3. Roster</span>
            <span className={step >= 4 ? "text-primary font-black text-right" : "text-right"}>4. Review</span>
          </div>
        </div>

        <div className="bg-card rounded-3xl border border-border p-6 sm:p-8 shadow-xl relative min-h-[400px] flex flex-col">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <PageTransition key="step1">
                <h2 className="text-xl font-black mb-6">1. Basic Info</h2>
                <div className="space-y-5">
                  <div>
                    <label className="block text-sm font-bold text-muted-foreground mb-2">Tournament Name *</label>
                    <input 
                      type="text"
                      className="w-full px-4 py-3 rounded-xl border border-border-strong bg-muted focus:ring-2 focus:ring-primary outline-none transition"
                      placeholder="e.g. All England Open 2026"
                      value={name}
                      onChange={e => setName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-muted-foreground mb-2">Location / Venue *</label>
                    <input 
                      type="text"
                      className="w-full px-4 py-3 rounded-xl border border-border-strong bg-muted focus:ring-2 focus:ring-primary outline-none transition"
                      placeholder="e.g. Gymkhana Badminton Hall"
                      value={location}
                      onChange={e => setLocation(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-muted-foreground mb-2">Start Date</label>
                      <input 
                        type="date"
                        className="w-full px-4 py-3 rounded-xl border border-border-strong bg-muted focus:ring-2 focus:ring-primary outline-none transition text-sm"
                        value={startDate}
                        onChange={e => setStartDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-muted-foreground mb-2">End Date (optional)</label>
                      <input 
                        type="date"
                        className="w-full px-4 py-3 rounded-xl border border-border-strong bg-muted focus:ring-2 focus:ring-primary outline-none transition text-sm"
                        value={endDate}
                        onChange={e => setEndDate(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="pt-2">
                    <label className="block text-sm font-bold text-muted-foreground mb-3">Tournament Type *</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div
                          onClick={() => chooseFormatFamily('TEAM')}
                          className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${formatFamily === 'TEAM' ? 'border-primary bg-primary/5' : 'border-border hover:border-border-strong'}`}
                        >
                          <h3 className={`font-black text-lg mb-1 flex items-center justify-between ${formatFamily === 'TEAM' ? 'text-primary' : 'text-soft'}`}>
                            Team Tie
                            <span className="text-[10px] bg-primary/20 text-primary px-2 py-0.5 rounded-full uppercase tracking-wider">New</span>
                          </h3>
                          <p className="text-sm text-muted-foreground">Teams face off in ties (MS/WS/MD/WD/XD rubbers).</p>
                        </div>
                      <div 
                        onClick={() => chooseFormatFamily('OPEN_EVENT')}
                        className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${formatFamily === 'OPEN_EVENT' ? 'border-primary bg-primary/5' : 'border-border hover:border-border-strong'}`}
                      >
                        <h3 className={`font-black text-lg mb-1 ${formatFamily === 'OPEN_EVENT' ? 'text-primary' : 'text-soft'}`}>Open Event</h3>
                        <p className="text-sm text-muted-foreground">Individual knockout draw per category.</p>
                      </div>
                    </div>
                  </div>
                </div>
              </PageTransition>
            )}

            {step === 2 && formatFamily === 'OPEN_EVENT' && (
              <PageTransition key="step2-open">
                <h2 className="text-xl font-black mb-6">2. Open Event Format</h2>
                <p className="text-muted-foreground leading-relaxed bg-muted/50 p-6 rounded-2xl border border-border">
                  Open events don't use rubber/tie configuration — each category (MS, WS, MD, WD, XD) runs its own
                  independent single-elimination bracket. Which categories run is determined by the entrants you
                  import in the next step; you can generate a seeded bracket per category from the dashboard once
                  the tournament is live.
                </p>

                <div className="mt-8 space-y-4">
                  <h3 className="font-bold text-soft">Event Rules</h3>
                  <RankedToggle isAdmin={isAdmin} countsForElo={countsForElo} setCountsForElo={setCountsForElo} />
                </div>
              </PageTransition>
            )}

            {step === 2 && formatFamily === 'TEAM' && (
              <PageTransition key="step2-team">
                <h2 className="text-xl font-black mb-6">2. Select Format</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div 
                    onClick={() => setFormat('standard')}
                    className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${format === 'standard' ? 'border-primary bg-primary/5' : 'border-border hover:border-border-strong'}`}
                  >
                    <h3 className={`font-black text-lg mb-1 ${format === 'standard' ? 'text-primary' : 'text-soft'}`}>BWF Standard</h3>
                    <p className="text-sm text-muted-foreground">5 Matches (MS, WS, MD, WD, XD)</p>
                  </div>
                  <div 
                    onClick={() => setFormat('custom')}
                    className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${format === 'custom' ? 'border-primary bg-primary/5' : 'border-border hover:border-border-strong'}`}
                  >
                    <h3 className={`font-black text-lg mb-1 ${format === 'custom' ? 'text-primary' : 'text-soft'}`}>Custom Format</h3>
                    <p className="text-sm text-muted-foreground">Configure custom match rules</p>
                  </div>
                </div>

                {format === 'custom' && (
                  <TeamFormatConfigPanel 
                    rubbers={customRubbers}
                    setRubbers={setCustomRubbers}
                    teamRosterMin={teamRosterMin}
                    setTeamRosterMin={setTeamRosterMin}
                    teamRosterMax={teamRosterMax}
                    setTeamRosterMax={setTeamRosterMax}
                    tiePointsWin={tiePointsWin}
                    setTiePointsWin={setTiePointsWin}
                    tiePointsDraw={tiePointsDraw}
                    setTiePointsDraw={setTiePointsDraw}
                    maxRubbersPerMale={maxRubbersPerMale}
                    setMaxRubbersPerMale={setMaxRubbersPerMale}
                    maxRubbersPerFemale={maxRubbersPerFemale}
                    setMaxRubbersPerFemale={setMaxRubbersPerFemale}
                    allowSameDisciplineRepeat={allowSameDisciplineRepeat}
                    setAllowSameDisciplineRepeat={setAllowSameDisciplineRepeat}
                    allowSameEventRepeatInDecider={allowSameEventRepeatInDecider}
                    setAllowSameEventRepeatInDecider={setAllowSameEventRepeatInDecider}
                    ignoreGenderRules={ignoreGenderRules}
                  />
                )}
                
                <div className="mt-8 space-y-4">
                  <h3 className="font-bold text-soft">Event Rules</h3>
                  <RankedToggle isAdmin={isAdmin} countsForElo={countsForElo} setCountsForElo={setCountsForElo} team />
                  <label className="flex items-center gap-3 p-4 border border-border rounded-xl cursor-pointer hover:bg-muted/50 transition-colors">
                    <input type="checkbox" checked={ignoreGenderRules} onChange={e => setIgnoreGenderRules(e.target.checked)} className="w-5 h-5 accent-primary" />
                    <div>
                      <div className="font-bold text-soft">Ignore Gender Rules</div>
                      <div className="text-xs text-muted-foreground">Allow any player to play any rubber (e.g. women in MS).</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-3 p-4 border border-border rounded-xl cursor-pointer hover:bg-muted/50 transition-colors">
                    <input type="checkbox" checked={playDeadRubbers} onChange={e => setPlayDeadRubbers(e.target.checked)} className="w-5 h-5 accent-primary" />
                    <div>
                      <div className="font-bold text-soft">Play Dead Rubbers</div>
                      <div className="text-xs text-muted-foreground">Play all remaining rubbers even if the tie is already won.</div>
                    </div>
                  </label>
                </div>
              </PageTransition>
            )}

            {step === 3 && (
              <PageTransition key="step3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <h2 className="text-xl font-black">3. {formatFamily === 'OPEN_EVENT' ? 'Import Entrants' : 'Import Teams'}</h2>
                  <button onClick={handleDownloadTemplate} className="inline-flex items-center gap-2 text-sm font-bold text-primary hover:bg-primary/10 px-3 py-2 rounded-lg transition-colors">
                    <Download className="w-4 h-4" /> Download Template
                  </button>
                </div>
                
                <div className="border-2 border-dashed border-border-strong rounded-3xl p-10 text-center hover:bg-muted/50 transition-colors">
                  <UploadCloud className="w-16 h-16 text-primary mx-auto mb-4" />
                  <h3 className="text-lg font-bold mb-2">Upload CSV</h3>
                  
                  {file ? (
                    <div className="mb-6">
                      <div className="text-success font-black mb-1">{file.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {formatFamily === 'TEAM' && rosterParse
                          ? `${rosterParse.teams.length} team${rosterParse.teams.length === 1 ? '' : 's'} · ${rosterParse.playerCount} player${rosterParse.playerCount === 1 ? '' : 's'}`
                          : `${parsedTeams} records parsed`}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground mb-6">Drag and drop your file here</p>
                  )}
                  
                  <input type="file" accept=".csv" ref={fileInputRef} className="hidden" onChange={handleFileUpload} />
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-black shadow-md hover:scale-105 transition-transform"
                    >
                      {file ? 'Change File' : 'Browse Files'}
                    </button>
                    <button
                      onClick={() => {
                        clearCsv();
                        goToStep(4);
                      }}
                      className="px-5 py-3 rounded-xl font-bold text-muted-foreground hover:text-soft transition-colors text-sm"
                    >
                      Skip CSV &amp; add manually in dashboard →
                    </button>
                  </div>
                </div>

                {/* Roster preview (TEAM): what will be created, and anything to fix first */}
                {file && formatFamily === 'TEAM' && rosterParse && (
                  <div className="mt-6 space-y-3">
                    {rosterNotes.length > 0 && (
                      <div className="px-3 py-2 rounded-xl bg-warning/10 border border-warning/40 text-warning text-sm">
                        <div className="flex items-center gap-2 font-bold">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          {rosterNotes.length} thing{rosterNotes.length === 1 ? '' : 's'} to check — fix the file and upload it again, or carry on
                        </div>
                        <ul className="mt-1 ml-6 list-disc space-y-0.5 text-xs">
                          {rosterNotes.slice(0, 8).map((note, i) => <li key={i}>{note}</li>)}
                        </ul>
                        {rosterNotes.length > 8 && <div className="ml-6 text-xs">…and {rosterNotes.length - 8} more</div>}
                      </div>
                    )}
                    {rosterParse.teams.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No teams found. Use the template's columns: team_name, player_name, email, gender.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-border">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-muted/50 text-left">
                              <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground">Team</th>
                              <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground">Short</th>
                              <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground text-right">Players</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rosterParse.teams.map((team) => {
                              const g = rosterGenderCounts(team.players);
                              const size = team.players.length;
                              const outside = size > rosterMax || size < rosterMin;
                              return (
                                <tr key={team.name} className="border-t border-border align-top">
                                  <td className="px-3 py-2">
                                    <div className="font-bold text-soft">{team.name}</div>
                                    <div className="text-[11px] text-muted-foreground">{team.players.map((p) => p.name).join(', ')}</div>
                                  </td>
                                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{team.shortName}</td>
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    <div className={`font-bold ${outside ? 'text-warning' : 'text-soft'}`}>{size}</div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {g.male} M · {g.female} F{g.unknown > 0 ? ` · ${g.unknown} not set` : ''}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Players are matched to existing profiles by email, then by exact name. Anyone unmatched gets a guest
                      profile you can link later with Resolve Guests in the Teams tab. The first player listed for each
                      team becomes its captain (or add a role column and mark one player CAPTAIN).
                    </p>
                  </div>
                )}

                {/* CSV Preview Table */}
                {file && previewData.length > 1 && formatFamily === 'OPEN_EVENT' && (
                  <div className="mt-6">
                    {csvWarnings.size > 0 && (
                      <div className="flex items-center gap-2 mb-3 px-3 py-2 rounded-xl bg-warning/10 border border-warning/40 text-warning text-sm font-bold">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {csvWarnings.size} potential duplicate(s) found — review and remove before continuing
                      </div>
                    )}
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-muted/50 text-left">
                            <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground w-8">#</th>
                            <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground">Cat</th>
                            <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground">Player 1</th>
                            <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground">Player 2</th>
                            <th className="px-3 py-2 font-black text-[10px] uppercase tracking-widest text-muted-foreground w-8"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewData.slice(1).map((row, i) => {
                            const warning = csvWarnings.get(i);
                            return (
                              <tr
                                key={i}
                                className={`border-t border-border ${warning ? 'bg-warning/5' : ''}`}
                              >
                                <td className="px-3 py-2 text-muted-foreground text-xs">{i + 1}</td>
                                <td className="px-3 py-2 font-bold text-soft">{row[0]}</td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  {row[1]}{row[2] && <span className="text-[10px] text-muted-foreground ml-1">({row[2]})</span>}
                                </td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  {tbd.test((row[3] ?? '').trim()) ? <span className="text-muted-foreground italic">TBD</span> : (
                                    <>{row[3]}{row[4] && <span className="text-[10px] text-muted-foreground ml-1">({row[4]})</span>}</>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  {warning ? (
                                    <button
                                      onClick={() => removePreviewRow(i)}
                                      title={warning}
                                      className="p-1 rounded-md text-danger hover:bg-danger/10 transition"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </PageTransition>
            )}

            {step === 4 && (
              <PageTransition key="step4">
                <div className="text-center mb-8">
                  <CheckCircle2 className="w-16 h-16 text-success mx-auto mb-4" />
                  <h2 className="text-2xl font-black mb-2">Looks good?</h2>
                  <p className="text-muted-foreground">It starts as a draft that only admins can see. You'll go live from the Tournament Manager when you're ready.</p>
                </div>

                <div className="bg-muted/50 rounded-2xl p-6 border border-border space-y-4">
                  <div className="flex justify-between items-center pb-4 border-b border-border-strong">
                    <span className="text-sm text-muted-foreground font-bold">Name</span>
                    <span className="font-black text-soft">{name}</span>
                  </div>
                  <div className="flex justify-between items-center pb-4 border-b border-border-strong">
                    <span className="text-sm text-muted-foreground font-bold">Location</span>
                    <span className="font-black text-soft">{location}</span>
                  </div>
                  <div className="flex justify-between items-center pb-4 border-b border-border-strong">
                    <span className="text-sm text-muted-foreground font-bold">Type</span>
                    <span className="font-black text-primary">{formatFamily === 'OPEN_EVENT' ? 'Open Event' : 'Team Tie'}</span>
                  </div>
                  {formatFamily === 'TEAM' && (
                    <>
                      <div className="flex justify-between items-center pb-4 border-b border-border-strong">
                        <span className="text-sm text-muted-foreground font-bold">Format</span>
                        <span className="font-black text-soft">{format === 'standard' ? 'BWF Standard' : 'Custom Format'}</span>
                      </div>
                      <div className="flex justify-between items-center gap-4">
                        <span className="text-sm text-muted-foreground font-bold">Teams</span>
                        <span className="font-black text-soft text-right">
                          {file && rosterParse && rosterParse.teams.length > 0
                            ? `${rosterParse.teams.length} from ${file.name} (${rosterParse.playerCount} players)`
                            : 'None yet — add them in the Teams tab'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </PageTransition>
            )}
          </AnimatePresence>

          <div className="mt-auto pt-8 flex items-center justify-between border-t border-border/50">
            {step > 1 ? (
              <Button 
                type="button"
                variant="ghost"
                onClick={() => stepBack()}
                className="gap-2 px-5 py-2.5 font-bold"
              >
                <ChevronLeft className="w-5 h-5" /> Back
              </Button>
            ) : <div />}
            
            <Button 
              type="button"
              onClick={handleNext}
              disabled={isPublishing || (step === 1 && !isStep1Valid)}
              className="gap-2 px-8 py-3 font-black shadow-lg shadow-primary/30"
            >
              {isPublishing ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
              {step === 4 ? 'Create tournament' : 'Continue'} 
              {step !== 4 && <ChevronRight className="w-5 h-5" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
