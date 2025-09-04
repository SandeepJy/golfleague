"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuthContext } from '../components/AuthProvider';
import { auth, db } from '../utils/firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { League } from '../types/firestore';

export default function Home() {
  const { user, loading } = useAuthContext();
  const [leagues, setLeagues] = useState<League[]>([]);
  const [leaguesLoading, setLeaguesLoading] = useState(true);
  const [leaguesError, setLeaguesError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setLeaguesLoading(false);
      return;
    }

    const fetchLeagues = async () => {
      try {
        setLeaguesLoading(true);
        setLeaguesError(null);
        const leaguesRef = collection(db, 'leagues');
        const q = query(leaguesRef, where('members', 'array-contains', user.uid));
        const querySnapshot = await getDocs(q);
        const fetchedLeagues = querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as League[];
        setLeagues(fetchedLeagues);
      } catch (err) {
        console.error('Error fetching leagues:', err);
        setLeaguesError('Failed to load leagues.');
      } finally {
        setLeaguesLoading(false);
      }
    };

    fetchLeagues();
  }, [user]);

  const handleSignOut = async () => {
    try {
      await auth.signOut();
    } catch (error) {
      console.error('Error signing out:', error);
    }
  };

  if (loading || leaguesLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-100">Loading...</div>;
  }

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <header className="flex justify-between items-center mb-8">
        <h1 className="text-4xl font-bold text-gray-900">Golf League</h1>
        <nav>
          {!user ? (
            <Link href="/login" className="text-blue-600 hover:underline mr-4">
              Login
            </Link>
          ) : (
            <div className="flex items-center">
              <span className="mr-4 text-gray-800">Welcome, {user.displayName || user.email}</span>
              <button onClick={handleSignOut} className="text-red-600 hover:underline">
                Sign Out
              </button>
            </div>
          )}
          {user && (
            <Link href="/create-league" className="ml-4 px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700">
              Create New League
            </Link>
          )}
        </nav>
      </header>

      <main>
        {leaguesError && <p className="text-red-500 text-center mb-4">Error: {leaguesError}</p>}

        {user && leagues.length === 0 && !leaguesLoading && !leaguesError && (
          <p className="text-center text-gray-800">You are not a member of any leagues yet. Create one above!</p>
        )}

        {user && leagues.length > 0 && (
          <section className="mb-8">
            <h2 className="text-2xl font-semibold mb-4 text-gray-900">Your Leagues</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {leagues.map((league) => (
                <Link key={league.id} href={`/leagues/${league.id}`}>
                  <div className="bg-white p-6 rounded-lg shadow hover:shadow-lg transition-shadow duration-300 cursor-pointer">
                    <h3 className="text-xl font-bold text-gray-900 mb-2">{league.name}</h3>
                    <p className="text-gray-800 mb-1">Admin: {league.adminId}</p>
                    <p className="text-gray-800 mb-1">Max Rounds: {league.maxRounds}</p>
                    <p className="text-gray-800">Status: {league.status}</p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {!user && (
          <section className="text-center py-12">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Welcome to Golf League!</h2>
            <p className="text-lg text-gray-800 mb-6">Sign in to create or join a golf league and track your rounds.</p>
            <Link href="/login" className="px-6 py-3 bg-blue-600 text-white text-lg rounded-md hover:bg-blue-700 transition-colors duration-300">
              Get Started
            </Link>
          </section>
        )}
      </main>
    </div>
  );
}
