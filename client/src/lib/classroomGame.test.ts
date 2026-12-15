import { describe, expect, it } from 'vitest';
import { awardClassroomPoint, classroomResult, teamForTurn } from './classroomGame';

describe('teacher-led classroom scoring', () => {
  it('alternates turns one question at a time', () => {
    expect([0, 1, 2, 3, 4].map(teamForTurn)).toEqual([0, 1, 0, 1, 0]);
  });

  it('awards one point only to the active team for a correct answer', () => {
    expect(awardClassroomPoint([0, 0], 0, true)).toEqual([1, 0]);
    expect(awardClassroomPoint([1, 0], 1, false)).toEqual([1, 0]);
    expect(awardClassroomPoint([1, 0], 1, true)).toEqual([1, 1]);
  });

  it('announces the higher-scoring team or a tie', () => {
    expect(classroomResult([3, 2])).toBe(0);
    expect(classroomResult([1, 4])).toBe(1);
    expect(classroomResult([2, 2])).toBe('tie');
  });
});
