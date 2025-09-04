import { Round, LeagueMember, CalculatedRound } from '../types/firestore';

export const calculatePoints = (
  userRounds: Round[],
  maxRounds: number,
  userHandicap: number,
  allLeagueMembers: LeagueMember[]
): CalculatedRound[] => {
  const courseScores: { [course: string]: number[] } = {};
  const validatedRounds = userRounds.filter(round => round.validators && round.validators.length > 0);

  // Sort rounds by score (lower is better) to pick best rounds
  const sortedRounds = [...validatedRounds].sort((a, b) => a.score - b.score);

  const bestRounds = sortedRounds.slice(0, maxRounds);

  const calculatedRounds: CalculatedRound[] = userRounds.map(round => {
    let points = 0;
    let repetitionPenalty = 0;

    // Handicap adjustment: Lower handicaps get fewer points for the same score delta
    // This is a simplified example; a more complex formula might involve a curve
    const handicapFactor = 1 - (userHandicap / 36); // Assuming handicaps up to 36
    points += (100 - round.score) * handicapFactor; // Base points on score, adjusted by handicap

    // Bonus points for eagles, birdies, pars
    points += round.eagles * 10;
    points += round.birdies * 5;
    points += round.pars * 2;

    // Points weighted by the number of validators
    // Only count if playing with another league member who validates
    const memberValidators = round.validators.filter(validatorId =>
      allLeagueMembers.some(member => member.userId === validatorId && member.userId !== round.userId)
    );
    if (memberValidators.length > 0) {
      points *= (1 + (memberValidators.length * 0.1)); // 10% bonus per validator
    }

    // Diminish points for playing the same course multiple times
    // Track scores for each course
    if (courseScores[round.course]) {
      courseScores[round.course].push(round.score);
      courseScores[round.course].sort((a, b) => a - b);
      const timesPlayed = courseScores[round.course].length;
      if (timesPlayed > 1) {
        // Apply penalty for subsequent rounds on the same course
        // Example: 10% penalty for 2nd time, 20% for 3rd, etc.
        repetitionPenalty = points * (0.1 * (timesPlayed - 1));
        points -= repetitionPenalty;
      }
    } else {
      courseScores[round.course] = [round.score];
    }

    // Ensure points don't go below zero after penalties
    points = Math.max(0, points);

    return { ...round, points: parseFloat(points.toFixed(2)) };
  });

  // Filter to include only best rounds up to maxRounds, then re-calculate points for those rounds only
  const finalCalculatedRounds: CalculatedRound[] = [];
  const bestRoundIds = new Set(bestRounds.map(r => r.id));

  calculatedRounds.forEach(cr => {
    if (cr.id && bestRoundIds.has(cr.id)) {
      finalCalculatedRounds.push(cr);
    }
  });

  return finalCalculatedRounds;
};

