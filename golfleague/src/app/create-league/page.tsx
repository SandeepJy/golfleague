"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { collection, addDoc, doc, setDoc, Timestamp, query, where, getDocs } from 'firebase/firestore';
import { db } from '../../utils/firebase';
import { useAuthContext } from '../../components/AuthProvider';
import { League, LeagueMember, UserData } from '../../types/firestore';

export default function CreateLeaguePage() {
  const { user, loading } = useAuthContext();
  const router = useRouter();

  const [leagueName, setLeagueName] = useState('');
  const [maxRounds, setMaxRounds] = useState(5);
  const [endDate, setEndDate] = useState('');
  const [memberEmails, setMemberEmails] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('You must be logged in to create a league.');
      return;
    }

    setFormLoading(true);
    setError(null);

    try {
      const memberEmailsArray = memberEmails.split(',').map(email => email.trim()).filter(email => email !== '');

      const existingMembers: string[] = [user.uid]; // Admin is always a member
      const pendingInvitations: string[] = [];

      // Find UIDs for existing users by email
      if (memberEmailsArray.length > 0) {
        const usersRef = collection(db, 'users');
        const q = query(usersRef, where('email', 'in', memberEmailsArray));
        const querySnapshot = await getDocs(q);

        const foundEmails: string[] = [];
        querySnapshot.forEach(doc => {
          const userData = doc.data() as UserData;
          existingMembers.push(userData.uid);
          if (userData.email) {
            foundEmails.push(userData.email);
          }
        });

        // Add emails of non-existing users to pending invitations
        memberEmailsArray.forEach(email => {
          if (!foundEmails.includes(email)) {
            pendingInvitations.push(email);
          }
        });
      }

      const newLeague: League = {
        name: leagueName,
        adminId: user.uid,
        members: existingMembers,
        pendingInvitations: pendingInvitations,
        maxRounds: maxRounds,
        endDate: Timestamp.fromDate(new Date(endDate)),
        status: 'pending',
      };

      const docRef = await addDoc(collection(db, 'leagues'), newLeague);

      // Create LeagueMember documents for each member
      for (const memberId of existingMembers) {
        const memberData: LeagueMember = {
          userId: memberId,
          handicapVotes: {},
          isAdmin: memberId === user.uid,
          totalPoints: 0, // Initialize total points
        };
        await setDoc(doc(db, 'leagues', docRef.id, 'members', memberId), memberData);
      }

      router.push('/'); // Redirect to homepage after creating league
    } catch (err) {
      console.error('Error creating league:', err);
      setError('Failed to create league. Please try again.');
    } finally {
      setFormLoading(false);
    }
  };

  if (loading || !user) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-100">Loading...</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <div className="bg-white p-8 rounded shadow-md w-full max-w-lg">
        <h1 className="text-2xl font-bold mb-6 text-center text-gray-900">Create New Golf League</h1>
        {error && <p className="text-red-500 text-center mb-4">{error}</p>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="leagueName" className="block text-sm font-medium text-gray-700">League Name</label>
            <input
              type="text"
              id="leagueName"
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
              required
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="maxRounds" className="block text-sm font-medium text-gray-700">Max Rounds for Points</label>
            <input
              type="number"
              id="maxRounds"
              value={maxRounds}
              onChange={(e) => setMaxRounds(parseInt(e.target.value))}
              required
              min="1"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="endDate" className="block text-sm font-medium text-gray-700">End Date</label>
            <input
              type="date"
              id="endDate"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="memberEmails" className="block text-sm font-medium text-gray-700">Member Emails (comma-separated)</label>
            <input
              type="text"
              id="memberEmails"
              value={memberEmails}
              onChange={(e) => setMemberEmails(e.target.value)}
              placeholder="member1@example.com, member2@example.com"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <button
            type="submit"
            disabled={formLoading}
            className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
          >
            {formLoading ? 'Creating...' : 'Create League'}
          </button>
        </form>
      </div>
    </div>
  );
}
