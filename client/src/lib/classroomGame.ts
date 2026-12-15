export type ClassroomTeamIndex = 0 | 1;
export type ClassroomScores = [number, number];
export type ClassroomResult = ClassroomTeamIndex | 'tie';

export function teamForTurn(questionIndex: number): ClassroomTeamIndex {
  return questionIndex % 2 === 0 ? 0 : 1;
}

export function awardClassroomPoint(
  scores: readonly [number, number],
  team: ClassroomTeamIndex,
  correct: boolean
): ClassroomScores {
  if (!correct) return [scores[0], scores[1]];
  const updated: ClassroomScores = [scores[0], scores[1]];
  updated[team] += 1;
  return updated;
}

export function classroomResult(scores: readonly [number, number]): ClassroomResult {
  if (scores[0] === scores[1]) return 'tie';
  return scores[0] > scores[1] ? 0 : 1;
}
