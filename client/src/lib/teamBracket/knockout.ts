import type { TeamParticipant, GeneratedTie } from './types';

/**
 * Generate Direct Knockout Bracket for Teams
 */
export function generateDirectKnockoutBracket(
  teams: TeamParticipant[],
  includeThirdPlace: boolean
): GeneratedTie[] {
  const ties: GeneratedTie[] = [];
  const n = teams.length;
  if (n < 2) return ties;

  // Next power of 2
  let drawSize = 1;
  while (drawSize < n) drawSize <<= 1;
  const totalRounds = Math.log2(drawSize);

  // Standard seeding position lookup for power of 2
  const seedSlots = buildSeedSlots(drawSize);

  // Seed-sorted teams
  const sorted = [...teams].sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));
  const seededTeams: (TeamParticipant | null)[] = Array(drawSize).fill(null);
  sorted.forEach((team, i) => {
    if (i < seedSlots.length) {
      seededTeams[seedSlots[i] - 1] = team;
    }
  });

  // Round 1 ties
  let currentRoundMatches: GeneratedTie[] = [];
  const r1MatchesCount = drawSize / 2;
  const r1Name = getRoundName(totalRounds, 1);

  for (let i = 0; i < r1MatchesCount; i++) {
    const tA = seededTeams[i * 2];
    const tB = seededTeams[i * 2 + 1];
    const code = getKnockoutTieCode(1, totalRounds, i + 1);

    const tie: GeneratedTie = {
      tie_code: code,
      stage: 'KNOCKOUT',
      round_name: r1Name,
      round_number: 1,
      team_a_id: tA?.id ?? null,
      team_b_id: tB?.id ?? null,
      team_a_label: tA ? (tA.short_name || tA.name) : 'TBD',
      team_b_label: tB ? (tB.short_name || tB.name) : 'TBD',
      state: 'SCHEDULED'
    };
    ties.push(tie);
    currentRoundMatches.push(tie);
  }

  // Subsequent knockout rounds (QF -> SF -> Finals)
  for (let r = 2; r <= totalRounds; r++) {
    const nextRoundCount = currentRoundMatches.length / 2;
    const nextRoundMatches: GeneratedTie[] = [];
    const rName = getRoundName(totalRounds, r);

    for (let i = 0; i < nextRoundCount; i++) {
      const code = getKnockoutTieCode(r, totalRounds, i + 1);
      const parentA = currentRoundMatches[i * 2];
      const parentB = currentRoundMatches[i * 2 + 1];

      const tie: GeneratedTie = {
        tie_code: code,
        stage: 'KNOCKOUT',
        round_name: rName,
        round_number: r,
        team_a_id: null,
        team_b_id: null,
        team_a_label: `Winner of ${parentA.tie_code}`,
        team_b_label: `Winner of ${parentB.tie_code}`,
        state: 'SCHEDULED'
      };

      // Link parents forward
      parentA.advances_to_tie_code = code;
      parentA.advances_to_slot = 'A';
      parentB.advances_to_tie_code = code;
      parentB.advances_to_slot = 'B';

      ties.push(tie);
      nextRoundMatches.push(tie);
    }

    // 3rd Place Match (If Semifinal round and includeThirdPlace is true)
    if (includeThirdPlace && r === totalRounds && currentRoundMatches.length === 2) {
      const sf1 = currentRoundMatches[0];
      const sf2 = currentRoundMatches[1];
      const thirdPlaceCode = '3RD_PLACE';

      const thirdPlaceTie: GeneratedTie = {
        tie_code: thirdPlaceCode,
        stage: 'KNOCKOUT',
        round_name: '3rd Place Playoff',
        round_number: r,
        team_a_id: null,
        team_b_id: null,
        team_a_label: `Loser of ${sf1.tie_code}`,
        team_b_label: `Loser of ${sf2.tie_code}`,
        state: 'SCHEDULED'
      };

      sf1.loser_advances_to_tie_code = thirdPlaceCode;
      sf1.loser_advances_to_slot = 'A';
      sf2.loser_advances_to_tie_code = thirdPlaceCode;
      sf2.loser_advances_to_slot = 'B';

      ties.push(thirdPlaceTie);
    }

    currentRoundMatches = nextRoundMatches;
  }

  return ties;
}

// Helpers
function getRoundName(totalRounds: number, roundNum: number): string {
  if (roundNum === totalRounds) return 'Championship Final';
  if (roundNum === totalRounds - 1) return 'Semifinal';
  if (roundNum === totalRounds - 2) return 'Quarterfinal';
  if (roundNum === totalRounds - 3) return 'Round of 16';
  return `Round ${roundNum}`;
}

function getKnockoutTieCode(roundNum: number, totalRounds: number, matchNum: number): string {
  const prefix =
    roundNum === totalRounds ? 'FINAL' :
    roundNum === totalRounds - 1 ? 'SF' :
    roundNum === totalRounds - 2 ? 'QF' :
    `R${roundNum}`;
  return `${prefix}_${String(matchNum).padStart(2, '0')}`;
}

function buildSeedSlots(size: number): number[] {
  let slots = [1, 2];
  while (slots.length < size) {
    const nextSlots: number[] = [];
    const targetSum = slots.length * 2 + 1;
    for (const s of slots) {
      nextSlots.push(s, targetSum - s);
    }
    slots = nextSlots;
  }
  return slots;
}
