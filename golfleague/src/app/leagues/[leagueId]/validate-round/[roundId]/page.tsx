"use client";

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { doc, getDoc, updateDoc, arrayUnion, collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../../../utils/firebase';
import { useAuthContext } from '../../../../components/AuthProvider';
import { Round, League, LeagueMember } from '../../../../types/firestore';
import { calculatePoints } from '../../../../utils/pointsCalculator';

export default function ValidateRoundPage() {
  const { user } = useAuthContext();
  const router = useRouter();
  const params = useParams();
  const { leagueId, roundId } = params as { leagueId: string; roundId: string };

  const [round, setRound] = useState<Round | null>(null);
  const [league, setLeague] = useState<League | null>(null);
  const [member, setMember] = useState<LeagueMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !leagueId || !roundId) return;

    const fetchRoundAndLeagueData = async () => {
      try {
        setLoading(true);
        // Fetch League Data
        const leagueDocRef = doc(db, 'leagues', leagueId);
        const leagueDocSnap = await getDoc(leagueDocRef);
        if (!leagueDocSnap.exists()) {
          setError('League not found.');
          setLoading(false);
          return;
        }
        const fetchedLeague = { id: leagueDocSnap.id, ...leagueDocSnap.data() } as League;
        setLeague(fetchedLeague);

        // Determine the userId from the roundId - rounds are nested under member's rounds subcollection
        // This requires searching through all members' rounds to find the correct round
        const membersRef = collection(db, 'leagues', leagueId, 'members');
        const membersSnapshot = await getDocs(membersRef);
        let foundRound: Round | null = null;
        let roundOwnerId: string | null = null;

        for (const memberDoc of membersSnapshot.docs) {
          const roundsRef = collection(db, 'leagues', leagueId, 'members', memberDoc.id, 'rounds');
          const roundDocRef = doc(roundsRef, roundId);
          const roundDocSnap = await getDoc(roundDocRef);
          if (roundDocSnap.exists()) {
            foundRound = { id: roundDocSnap.id, ...roundDocSnap.data() } as Round;
            roundOwnerId = memberDoc.id;
            break;
          }
        }

        if (!foundRound || !roundOwnerId) {
          setError('Round not found.');
          setLoading(false);
          return;
        }
        setRound(foundRound);

        // Fetch the LeagueMember data for the round owner
        const memberDocRef = doc(db, 'leagues', leagueId, 'members', roundOwnerId);
        const memberDocSnap = await getDoc(memberDocRef);
        if (!memberDocSnap.exists()) {
          setError('Round owner member data not found.');
          setLoading(false);
          return;
        }
        setMember(memberDocSnap.data() as LeagueMember);

      } catch (err) {
        console.error('Error fetching round or league data:', err);
        setError('Failed to load round data.');
      } finally {
        setLoading(false);
      }
    };
    fetchRoundAndLeagueData();
  }, [user, leagueId, roundId]);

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

  const handleValidateRound = async () => {
    if (!user || !leagueId || !roundId || !round || !member || round.userId === user.uid) {
      setError('Cannot validate this round.');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const roundRef = doc(db, 'leagues', leagueId, 'members', round.userId, 'rounds', roundId);
      await updateDoc(roundRef, {
        validators: arrayUnion(user.uid),
      });

      if (league) {
        await recalculateAndSavePoints(league, round.userId);
      }

      setSuccess('Round validated successfully and points recalculated!');
      router.push(`/leagues/${leagueId}`);
    } catch (err) {
      console.error('Error validating round:', err);
      setError('Failed to validate round. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Loading validation page...</div>;
  }

  if (error) {
    return <div className="min-h-screen flex items-center justify-center text-red-500">Error: {error}</div>;
  }

  if (!round || !league || !member) {
    return <div className="min-h-screen flex items-center justify-center">Round data not available.</div>;
  }

  const isAlreadyValidated = round.validators.includes(user?.uid || '');
  const canValidate = user && user.uid !== round.userId && !isAlreadyValidated && league.status === 'active';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <div className="bg-white p-8 rounded shadow-md w-full max-w-lg">
        <h1 className="text-2xl font-bold mb-6 text-center">Validate Golf Round</h1>
        {error && <p className="text-red-500 text-center mb-4">{error}</p>}
        {success && <p className="text-green-500 text-center mb-4">{success}</p>}

        <div className="space-y-4 text-gray-800">
          <p><strong>League:</strong> {league.name}</p>
          <p><strong>Player:</strong> {member.userId}</p> {/* TODO: Fetch user display name */}
          <p><strong>Course:</strong> {round.course}</p>
          <p><strong>Score:</strong> {round.score}</p>
          <p><strong>Eagles:</strong> {round.eagles}</p>
          <p><strong>Birdies:</strong> {round.birdies}</p>
          <p><strong>Pars:</strong> {round.pars}</p>
          <p><strong>Date Played:</strong> {round.datePlayed.toDate().toLocaleDateString()}</p>
          <p><strong>Validators:</strong> {round.validators.length > 0 ? round.validators.join(', ') : 'None'}</p>
        </div>

        {canValidate ? (
          <button
            onClick={handleValidateRound}
            disabled={loading}
            className="mt-6 w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
          >
            {loading ? 'Validating...' : 'Validate Round'}
          </button>
        ) : (
          <p className="mt-6 text-center text-gray-600">
            {isAlreadyValidated
              ? 'You have already validated this round.'
              : user?.uid === round.userId
              ? 'You cannot validate your own round.'
              : league.status !== 'active'
              ? 'League is not active, cannot validate rounds.'
              : 'You cannot validate this round.'
            }
          </p>
        )}
      </div>
    </div>
  );
}
