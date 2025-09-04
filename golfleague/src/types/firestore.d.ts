import { Timestamp } from "firebase/firestore";

export interface UserData {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  handicap?: number; // Optional, can be set later
}

export interface LeagueMember {
  userId: string;
  handicapVotes: { [userId: string]: number }; // userId: proposedHandicap
  approvedHandicap?: number;
  isAdmin: boolean;
  totalPoints?: number;
}

export interface League {
  id?: string;
  name: string;
  adminId: string;
  members: string[]; // Array of user UIDs
  pendingInvitations?: string[]; // Array of emails for users not yet registered
  maxRounds: number;
  endDate: Timestamp;
  status: 'pending' | 'active' | 'completed';
}

export interface Round {
  id?: string;
  leagueId: string;
  userId: string;
  course: string;
  score: number;
  eagles: number;
  birdies: number;
  pars: number;
  validators: string[]; // Array of user UIDs who validated the round
  datePlayed: Timestamp;
  points: number;
}

export interface CalculatedRound extends Round {
  points: number;
}
