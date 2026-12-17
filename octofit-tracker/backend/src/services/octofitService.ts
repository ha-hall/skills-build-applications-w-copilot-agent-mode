import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(_input: unknown) {
  const input = _input as { userId?: unknown; teamId?: unknown; type?: unknown; minutes?: unknown };
  if (!isObjectId(input?.userId) || !isObjectId(input?.teamId)) {
    throw httpError(400, 'A valid userId and teamId are required');
  }
  if (typeof input.type !== 'string' || !input.type.trim()) {
    throw httpError(400, 'Activity type is required');
  }
  if (typeof input.minutes !== 'number' || !Number.isFinite(input.minutes) || input.minutes <= 0) {
    throw httpError(400, 'Minutes must be a positive number');
  }

  const [user, team] = await Promise.all([
    User.findById(input.userId).lean(),
    Team.findById(input.teamId).lean(),
  ]);
  if (!user || !team) {
    throw httpError(404, 'User or team does not exist');
  }

  return Activity.create({
    user: user._id,
    team: team._id,
    type: input.type.trim(),
    minutes: input.minutes,
    points: input.minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(_input: unknown) {
  const input = _input as { name?: unknown; mascot?: unknown; members?: unknown };
  if (typeof input?.name !== 'string' || !input.name.trim()) {
    throw httpError(400, 'Team name is required');
  }
  if (typeof input.mascot !== 'string' || !input.mascot.trim()) {
    throw httpError(400, 'Team mascot is required');
  }

  const members = input.members === undefined ? [] : input.members;
  if (!Array.isArray(members) || members.some((member) => !isObjectId(member))) {
    throw httpError(400, 'Team members must be valid user IDs');
  }
  if (members.length > 0) {
    const existingCount = await User.countDocuments({ _id: { $in: members } });
    if (existingCount !== members.length) {
      throw httpError(404, 'One or more team members do not exist');
    }
  }

  return Team.create({
    name: input.name.trim(),
    mascot: input.mascot.trim(),
    members,
  });
}

export async function getLeaderboard() {
  const [teams, activities] = await Promise.all([
    Team.find().lean(),
    Activity.find().lean(),
  ]);
  const totals = new Map<string, number>();
  for (const activity of activities) {
    const teamId = activity.team.toString();
    totals.set(teamId, (totals.get(teamId) ?? 0) + activity.points);
  }

  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: totals.get(team._id.toString()) ?? 0,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(_userEmail: string) {
  const escapedEmail = _userEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const user = await User.findOne({ email: { $regex: `^${escapedEmail}$`, $options: 'i' } }).lean();
  if (!user) {
    throw httpError(404, 'User not found');
  }

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const targetFocus = user.fitnessGoal || recentActivity?.type;
  const workouts = await Workout.find().lean();
  const matching = workouts.find((workout) => workout.focus === targetFocus);
  const fallback = matching ?? workouts.find((workout) => workout.focus === recentActivity?.type) ?? workouts[0];
  if (!fallback) return [];

  const reason = matching
    ? `Recommended for ${targetFocus} based on ${recentActivity?.type ? `recent ${recentActivity.type} activity` : 'the seeded fitness goal'}`
    : `Suggested for ${targetFocus || 'overall fitness'} activity`;
  return [{ ...fallback, reason }];
}

export { User };
