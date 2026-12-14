import type { TeamParticipant, GeneratedTie, PoolAssignmentMethod } from './types';

/**
 * Distribute teams into pools based on chosen method
 */
export function assignTeamsToPools(
  teams: TeamParticipant[],
  numPools: number,
  method: PoolAssignmentMethod,
  manualAssignments?: Record<string, string>
): Record<string, TeamParticipant[]> {
  const poolLetters = Array.from({ length: numPools }, (_, i) => String.fromCharCode(65 + i)); // ['A', 'B', 'C', ...]
  const pools: Record<string, TeamParticipant[]> = {};
  poolLetters.forEach(p => { pools[p] = []; });

  if (method === 'MANUAL' && manualAssignments) {
    teams.forEach(team => {
      const assignedPool = manualAssignments[team.id] || poolLetters[0];
      if (!pools[assignedPool]) pools[assignedPool] = [];
      pools[assignedPool].push({ ...team, pool: assignedPool });
    });
    return pools;
  }

  const sortedTeams = [...teams].sort((a, b) => {
    const sA = a.seed != null ? a.seed : 999;
    const sB = b.seed != null ? b.seed : 999;
    return sA - sB;
  });

  if (method === 'RANDOM') {
    const shuffled = [...sortedTeams].sort(() => Math.random() - 0.5);
    shuffled.forEach((team, index) => {
      const p = poolLetters[index % numPools];
      pools[p].push({ ...team, pool: p });
    });
    return pools;
  }

  // Default: SEEDED_SNAKE
  // Pool A gets 1, Pool B gets 2, Pool B gets 3, Pool A gets 4, etc.
  sortedTeams.forEach((team, index) => {
    const round = Math.floor(index / numPools);
    const posInRound = index % numPools;
    const poolIndex = round % 2 === 0 ? posInRound : numPools - 1 - posInRound;
    const p = poolLetters[poolIndex];
    pools[p].push({ ...team, pool: p });
  });

  return pools;
}

/**
 * Berger Round-Robin Pairing Algorithm (Circle Method)
 * Generates balanced fixtures for a pool of teams.
 */
export function generateRoundRobinFixtures(
  poolTeams: TeamParticipant[],
  poolLetter: string,
  startRoundNumber: number = 1
): GeneratedTie[] {
  const ties: GeneratedTie[] = [];
  const n = poolTeams.length;
  if (n < 2) return ties;

  // If odd number of teams, add a dummy bye team (null)
  const isOdd = n % 2 !== 0;
  const list: (TeamParticipant | null)[] = [...poolTeams];
  if (isOdd) list.push(null);

  const totalTeams = list.length;
  const rounds = totalTeams - 1;
  const matchesPerRound = totalTeams / 2;

  let matchCounter = 1;

  for (let r = 0; r < rounds; r++) {
    const roundNumber = startRoundNumber + r;
    const roundName = `Pool ${poolLetter} - Round ${r + 1}`;

    for (let m = 0; m < matchesPerRound; m++) {
      let t1 = list[m];
      let t2 = list[totalTeams - 1 - m];

      // If either is null, it's a bye - skip match
      if (!t1 || !t2) continue;

      // Alternate home/away for fair serving/roster advantage
      if (r % 2 === 1 && m === 0) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }

      const tieCode = `POOL_${poolLetter}_R${r + 1}_${String(matchCounter).padStart(2, '0')}`;
      ties.push({
        tie_code: tieCode,
        stage: 'POOL',
        round_name: roundName,
        round_number: roundNumber,
        pool: poolLetter,
        team_a_id: t1.id,
        team_b_id: t2.id,
        team_a_label: t1.short_name || t1.name,
        team_b_label: t2.short_name || t2.name,
        state: 'SCHEDULED'
      });
      matchCounter++;
    }

    // Rotate elements for next round: keep index 0 fixed, rotate others
    const fixed = list[0];
    const rest = list.slice(1);
    const last = rest.pop()!;
    rest.unshift(last);
    list.length = 0;
    list.push(fixed, ...rest);
  }

  return ties;
}
