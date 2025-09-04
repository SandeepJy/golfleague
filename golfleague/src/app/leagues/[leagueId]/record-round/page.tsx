"use client";

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { collection, addDoc, Timestamp, doc, getDoc, getDocs, query, where, updateDoc } from 'firebase/firestore';
import { db } from '../../../../utils/firebase';
import { useAuthContext } from '../../../../components/AuthProvider';
import { Round, League, LeagueMember } from '../../../../types/firestore';
import { calculatePoints } from '../../../../utils/pointsCalculator';

export default function RecordRoundPage() {
  const { user } = useAuthContext();
  const router = useRouter();
  const params = useParams();
  const { leagueId } = params as { leagueId: string };

  const [course, setCourse] = useState('');
  const [score, setScore] = useState(0);
  const [eagles, setEagles] = useState(0);
  const [birdies, setBirdies] = useState(0);
  const [pars, setPars] = useState(0);
  const [loading, setLoading] = useState(true); // Set to true initially for data fetching
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [league, setLeague] = useState<League | null>(null);
  const [currentMember, setCurrentMember] = useState<LeagueMember | null>(null);

  useEffect(() => {
    if (!user || !leagueId) return;

    const fetchLeagueAndMemberData = async () => {
      try {
        setLoading(true);
        const leagueDocRef = doc(db, 'leagues', leagueId);
        const leagueDocSnap = await getDoc(leagueDocRef);
        if (!leagueDocSnap.exists()) {
          setError('League not found.');
          return;
        }
        const fetchedLeague = { id: leagueDocSnap.id, ...leagueDocSnap.data() } as League;
        setLeague(fetchedLeague);

        const memberDocRef = doc(db, 'leagues', leagueId, 'members', user.uid);
        const memberDocSnap = await getDoc(memberDocRef);
        if (!memberDocSnap.exists()) {
          setError('You are not a member of this league.');
          return;
        }
        setCurrentMember(memberDocSnap.data() as LeagueMember);

      } catch (err) {
        console.error('Error fetching league or member data:', err);
        setError('Failed to load league data.');
      } finally {
        setLoading(false);
      }
    };
    fetchLeagueAndMemberData();
  }, [user, leagueId]);

  const recalculateAndSavePoints = async (currentLeague: League, memberUid: string) => {
    const memberRoundsRef = collection(db, 'leagues', currentLeague.id!, 'members', memberUid, 'rounds');
    const roundsQuerySnapshot = await getDocs(memberRoundsRef);
    const allUserRounds: Round[] = roundsQuerySnapshot.docs.map(d => ({ id: d.id, ...d.data() } as Round));

    const membersCollectionRef = collection(db, 'leagues', currentLeague.id!, 'members');
    const membersQuerySnapshot = await getDocs(membersCollectionRef);
    const allLeagueMembers: LeagueMember[] = membersQuerySnapshot.docs.map(d => d.data() as LeagueMember);

    const currentMemberData = allLeagueMembers.find(m => m.userId === memberUid);
    if (!currentMemberData || !currentMemberData.approvedHandicap) {
      console.warn('Member handicap not approved, cannot calculate points.');
      return; // Cannot calculate points without an approved handicap
    }

    const calculatedRounds = calculatePoints(
      allUserRounds,
      currentLeague.maxRounds,
      currentMemberData.approvedHandicap,
      allLeagueMembers
    );

    let totalPointsForMember = 0;
    for (const calculatedRound of calculatedRounds) {
      const roundRef = doc(db, 'leagues', currentLeague.id!, 'members', memberUid, 'rounds', calculatedRound.id!);
      await updateDoc(roundRef, { points: calculatedRound.points });
      totalPointsForMember += calculatedRound.points;
    }

    // Update total points for the league member
    const memberDocRef = doc(db, 'leagues', currentLeague.id!, 'members', memberUid);
    await updateDoc(memberDocRef, { totalPoints: totalPointsForMember });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !leagueId || !league || !currentMember || !currentMember.approvedHandicap) {
      setError('Missing user, league, or approved handicap information.');
      return;
    }
    if (league.status !== 'active') {
      setError('League is not active. Rounds cannot be recorded.');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const newRound: Round = {
        leagueId: leagueId,
        userId: user.uid,
        course: course,
        score: score,
        eagles: eagles,
        birdies: birdies,
        pars: pars,
        validators: [],
        datePlayed: Timestamp.fromDate(new Date()),
        points: 0, // Initial points, will be calculated
      };

      const leagueMemberRef = doc(db, 'leagues', leagueId, 'members', user.uid);
      await addDoc(collection(leagueMemberRef, 'rounds'), newRound);

      await recalculateAndSavePoints(league, user.uid);

      setSuccess('Round recorded successfully and points recalculated!');
      setCourse('');
      setScore(0);
      setEagles(0);
      setBirdies(0);
      setPars(0);
      router.push(`/leagues/${leagueId}`);

    } catch (err) {
      console.error('Error recording round:', err);
      setError('Failed to record round. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Loading form...</div>;
  }

  if (error) {
    return <div className="min-h-screen flex items-center justify-center text-red-500">Error: {error}</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <div className="bg-white p-8 rounded shadow-md w-full max-w-lg">
        <h1 className="text-2xl font-bold mb-6 text-center">Record a New Round</h1>
        {error && <p className="text-red-500 text-center mb-4">{error}</p>}
        {success && <p className="text-green-500 text-center mb-4">{success}</p>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="course" className="block text-sm font-medium text-gray-700">Course Name</label>
            <input
              type="text"
              id="course"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              required
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="score" className="block text-sm font-medium text-gray-700">Score</label>
            <input
              type="number"
              id="score"
              value={score}
              onChange={(e) => setScore(parseInt(e.target.value))}
              required
              min="0"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="eagles" className="block text-sm font-medium text-gray-700">Eagles</label>
            <input
              type="number"
              id="eagles"
              value={eagles}
              onChange={(e) => setEagles(parseInt(e.target.value))}
              required
              min="0"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="birdies" className="block text-sm font-medium text-gray-700">Birdies</label>
            <input
              type="number"
              id="birdies"
              value={birdies}
              onChange={(e) => setBirdies(parseInt(e.target.value))}
              required
              min="0"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <div>
            <label htmlFor="pars" className="block text-sm font-medium text-gray-700">Pars</label>
            <input
              type="number"
              id="pars"
              value={pars}
              onChange={(e) => setPars(parseInt(e.target.value))}
              required
              min="0"
              className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
          >
            {loading ? 'Recording...' : 'Record Round'}
          </button>
        </form>
      </div>
    </div>
  );
}
