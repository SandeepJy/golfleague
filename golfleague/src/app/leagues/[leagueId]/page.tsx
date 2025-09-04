"use client";

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { doc, getDoc, collection, query, where, getDocs, updateDoc, setDoc, arrayUnion, arrayRemove } from 'firebase/firestore';
import { db } from '../../../../utils/firebase';
import { useAuthContext } from '../../../../components/AuthProvider';
import { League, LeagueMember, Round, UserData } from '../../../../types/firestore';
import Link from 'next/link';

interface MemberWithUserData extends LeagueMember {
  userData?: UserData;
}

interface MemberWithCalculatedHandicap extends MemberWithUserData {
  approvedHandicap: number; // This will always be present after calculation
  totalPoints: number; // This will always be present after calculation
}

export default function LeagueDetailPage() {
  const { user, loading: authLoading } = useAuthContext();
  const router = useRouter();
  const params = useParams();
  const { leagueId } = params as { leagueId: string };

  const [league, setLeague] = useState<League | null>(null);
  const [rawMembers, setRawMembers] = useState<LeagueMember[]>([]); // Members as stored in Firestore
  const [members, setMembers] = useState<MemberWithCalculatedHandicap[]>([]); // Members with approved handicaps and user data
  const [memberLoading, setMemberLoading] = useState(true);
  const [leagueLoading, setLeagueLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [handicapInput, setHandicapInput] = useState<{ [key: string]: string }>({});
  const [inviteEmail, setInviteEmail] = useState('');

  const fetchLeagueData = useCallback(async () => {
    if (!leagueId) return;

    try {
      setLeagueLoading(true);
      const leagueDocRef = doc(db, 'leagues', leagueId);
      const leagueDocSnap = await getDoc(leagueDocRef);

      if (!leagueDocSnap.exists()) {
        setError('League not found.');
        setLeagueLoading(false);
        return;
      }
      setLeague({ id: leagueDocSnap.id, ...leagueDocSnap.data() } as League);

      // Fetch all members for this league
      const membersCollectionRef = collection(db, 'leagues', leagueId, 'members');
      const membersQuerySnapshot = await getDocs(membersCollectionRef);
      const fetchedRawMembers = membersQuerySnapshot.docs.map(d => ({
        userId: d.id,
        ...d.data(),
      })) as LeagueMember[];
      setRawMembers(fetchedRawMembers);

      // Fetch UserData for all members
      const userUids = fetchedRawMembers.map(m => m.userId);
      const usersQuery = query(collection(db, 'users'), where('uid', 'in', userUids));
      const usersSnapshot = await getDocs(usersQuery);
      const userDataMap = new Map<string, UserData>();
      usersSnapshot.forEach(doc => userDataMap.set(doc.id, doc.data() as UserData));

      const membersWithUserData: MemberWithUserData[] = fetchedRawMembers.map(member => ({
        ...member,
        userData: userDataMap.get(member.userId),
      }));

      // Set initial handicap inputs
      const initialHandicapInputs: { [key: string]: string } = {};
      membersWithUserData.forEach(member => {
        if (member.approvedHandicap !== undefined) {
          initialHandicapInputs[member.userId] = member.approvedHandicap.toString();
        } else if (member.handicapVotes && member.handicapVotes[user?.uid || ''] !== undefined) {
          initialHandicapInputs[member.userId] = member.handicapVotes[user?.uid || ''].toString();
        } else {
          initialHandicapInputs[member.userId] = '';
        }
      });
      setHandicapInput(initialHandicapInputs);

    } catch (err) {
      console.error('Error fetching league data:', err);
      setError('Failed to load league details.');
    } finally {
      setLeagueLoading(false);
    }
  }, [leagueId, user?.uid]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    fetchLeagueData();
  }, [fetchLeagueData]);

  const calculateApprovedHandicaps = useCallback((currentLeague: League | null, allRawMembers: LeagueMember[]): MemberWithCalculatedHandicap[] => {
    if (!currentLeague || !allRawMembers.length) return [];

    const calculated: MemberWithCalculatedHandicap[] = [];

    // Fetch UserData for all members (again, to ensure we have it if needed)
    const userUids = allRawMembers.map(m => m.userId);
    const usersQuery = query(collection(db, 'users'), where('uid', 'in', userUids));
    getDocs(usersQuery).then(usersSnapshot => {
      const userDataMap = new Map<string, UserData>();
      usersSnapshot.forEach(doc => userDataMap.set(doc.id, doc.data() as UserData));

      allRawMembers.forEach(member => {
        let approvedHandicap = member.approvedHandicap; // Use existing if available
        if (currentLeague.status === 'pending') {
          const votes = Object.values(member.handicapVotes || {});
          if (votes.length > 0) {
            const sum = votes.reduce((a, b) => a + b, 0);
            approvedHandicap = Math.round(sum / votes.length);
          } else {
            approvedHandicap = undefined; // No votes yet
          }
        }

        calculated.push({
          ...member,
          userData: userDataMap.get(member.userId),
          approvedHandicap: approvedHandicap !== undefined ? approvedHandicap : 0, // Default to 0 if no approved handicap
          totalPoints: member.totalPoints || 0,
        });
      });
      setMembers(calculated);
      setMemberLoading(false);
    }).catch(err => {
      console.error('Error fetching user data for handicap calculation:', err);
      setError('Failed to calculate handicaps.');
      setMemberLoading(false);
    });

    return calculated;
  }, []);

  useEffect(() => {
    if (!leagueLoading && league && rawMembers.length > 0) {
      calculateApprovedHandicaps(league, rawMembers);
    } else if (!leagueLoading && league && rawMembers.length === 0) {
      setMemberLoading(false);
      setMembers([]);
    }
  }, [leagueLoading, league, rawMembers, calculateApprovedHandicaps]);

  const handleSaveHandicap = async (memberId: string) => {
    if (!user || !leagueId || !handicapInput[memberId]) return;
    const proposedHandicap = parseInt(handicapInput[memberId]);
    if (isNaN(proposedHandicap) || proposedHandicap < 0) {
      setError('Invalid handicap value.');
      return;
    }

    try {
      const memberDocRef = doc(db, 'leagues', leagueId, 'members', memberId);
      await updateDoc(memberDocRef, {
        handicapVotes: { [user.uid]: proposedHandicap },
      });
      await fetchLeagueData(); // Re-fetch to update state
    } catch (err) {
      console.error('Error saving handicap:', err);
      setError('Failed to save handicap.');
    }
  };

  const handleVoteHandicap = async (memberId: string) => {
    if (!user || !leagueId || !handicapInput[memberId]) return;
    const vote = parseInt(handicapInput[memberId]);
    if (isNaN(vote) || vote < 0) {
      setError('Invalid vote value.');
      return;
    }

    try {
      const memberDocRef = doc(db, 'leagues', leagueId, 'members', memberId);
      await updateDoc(memberDocRef, {
        [`handicapVotes.${user.uid}`]: vote,
      });
      await fetchLeagueData(); // Re-fetch to update state
    } catch (err) {
      console.error('Error voting on handicap:', err);
      setError('Failed to cast vote.');
    }
  };

  const handleStartLeague = async () => {
    if (!user || !league || user.uid !== league.adminId) return;

    setLeagueLoading(true);
    try {
      const updatedMembers: { [key: string]: number } = {};
      let allHandicapsApproved = true;

      for (const member of members) {
        if (member.approvedHandicap === undefined) {
          allHandicapsApproved = false;
          break;
        }
        updatedMembers[member.userId] = member.approvedHandicap;
      }

      if (!allHandicapsApproved) {
        setError('All members must have an approved handicap before starting the league.');
        setLeagueLoading(false);
        return;
      }

      // Update each member's approved handicap in Firestore
      for (const member of members) {
        const memberDocRef = doc(db, 'leagues', leagueId, 'members', member.userId);
        await updateDoc(memberDocRef, { approvedHandicap: member.approvedHandicap });
      }

      // Update league status to active
      const leagueDocRef = doc(db, 'leagues', leagueId);
      await updateDoc(leagueDocRef, { status: 'active' });

      await fetchLeagueData(); // Re-fetch to update state
    } catch (err) {
      console.error('Error starting league:', err);
      setError('Failed to start league.');
    } finally {
      setLeagueLoading(false);
    }
  };

  const handleInviteMember = async () => {
    if (!user || !leagueId || !league || user.uid !== league.adminId || !inviteEmail) return;

    setError(null);
    setLeagueLoading(true);
    try {
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('email', '==', inviteEmail));
      const querySnapshot = await getDocs(q);

      if (!querySnapshot.empty) {
        // User exists, add to members subcollection if not already there
        const invitedUser = querySnapshot.docs[0].data() as UserData;
        const memberDocRef = doc(db, 'leagues', leagueId, 'members', invitedUser.uid);
        const memberDocSnap = await getDoc(memberDocRef);

        if (!memberDocSnap.exists()) {
          const newMember: LeagueMember = {
            userId: invitedUser.uid,
            handicapVotes: {},
            isAdmin: false,
            totalPoints: 0,
          };
          await setDoc(memberDocRef, newMember);
          await updateDoc(doc(db, 'leagues', leagueId), { members: arrayUnion(invitedUser.uid) });
        } else {
          setError('User is already a member of this league.');
        }
      } else {
        // User does not exist, add to pending invitations
        await updateDoc(doc(db, 'leagues', leagueId), { pendingInvitations: arrayUnion(inviteEmail) });
        setError('User not found, invitation sent.'); // This is a success message in this context
      }
      setInviteEmail('');
      await fetchLeagueData(); // Re-fetch to update state
    } catch (err) {
      console.error('Error inviting member:', err);
      setError('Failed to send invitation.');
    } finally {
      setLeagueLoading(false);
    }
  };

  const isLeagueAdmin = user?.uid === league?.adminId;

  if (authLoading || leagueLoading || memberLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-100">Loading league details...</div>;
  }

  if (error) {
    return <div className="min-h-screen flex items-center justify-center text-red-500">Error: {error}</div>;
  }

  if (!league) {
    return <div className="min-h-screen flex items-center justify-center">League data not available.</div>;
  }

  const sortedMembers = [...members].sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0));

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <div className="max-w-4xl mx-auto bg-white p-8 rounded-lg shadow-md">
        <h1 className="text-3xl font-bold mb-4 text-gray-900">{league.name}</h1>
        <p className="text-gray-800 mb-2">Admin: {members.find(m => m.userId === league.adminId)?.userData?.displayName || 'Unknown User'}</p>
        <p className="text-gray-800 mb-2">Max Rounds for Points: {league.maxRounds}</p>
        <p className="text-gray-800 mb-2">End Date: {league.endDate.toDate().toLocaleDateString()}</p>
        <p className="text-gray-800 mb-4">Status: <span className="font-semibold">{league.status.toUpperCase()}</span></p>

        {error && <p className="text-red-500 mb-4">{error}</p>}

        {isLeagueAdmin && league.status === 'pending' && (
          <div className="mb-6 p-4 border border-blue-200 rounded-md bg-blue-50">
            <h2 className="text-xl font-semibold mb-2 text-blue-800">Admin Actions</h2>
            <button
              onClick={handleStartLeague}
              disabled={members.some(m => m.approvedHandicap === undefined)}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
            >
              Start League
            </button>
            {members.some(m => m.approvedHandicap === undefined) && (
              <p className="text-sm text-blue-700 mt-2">All members must have an approved handicap to start the league.</p>
            )}
          </div>
        )}

        {isLeagueAdmin && league.status !== 'active' && (
          <div className="mb-6 mt-4 p-4 border border-gray-200 rounded-md bg-gray-50">
            <h2 className="text-xl font-semibold mb-2 text-gray-800">Invite New Member</h2>
            <div className="flex space-x-2">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Enter member's email"
                className="flex-grow px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm text-black"
              />
              <button
                onClick={handleInviteMember}
                className="px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50"
                disabled={!inviteEmail}
              >
                Invite
              </button>
            </div>
          </div>
        )}

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4 text-gray-900">League Members</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full bg-white border border-gray-200 rounded-md">
              <thead>
                <tr className="bg-gray-100">
                  <th className="py-2 px-4 border-b text-left text-gray-800">Member</th>
                  <th className="py-2 px-4 border-b text-left text-gray-800">Admin</th>
                  <th className="py-2 px-4 border-b text-left text-gray-800">Proposed Handicap</th>
                  <th className="py-2 px-4 border-b text-left text-gray-800">Your Vote</th>
                  <th className="py-2 px-4 border-b text-left text-gray-800">Approved Handicap</th>
                  <th className="py-2 px-4 border-b text-left text-gray-800">Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.userId} className="hover:bg-gray-50">
                    <td className="py-2 px-4 border-b text-gray-800">{member.userData?.displayName || 'Unknown User'}</td>
                    <td className="py-2 px-4 border-b text-gray-800">{member.isAdmin ? 'Yes' : 'No'}</td>
                    <td className="py-2 px-4 border-b text-gray-800">
                      {
                        Object.values(member.handicapVotes || {}).length > 0
                          ? Math.round(Object.values(member.handicapVotes || {}).reduce((sum, vote) => sum + vote, 0) / Object.values(member.handicapVotes || {}).length)
                          : 'N/A'
                      }
                    </td>
                    <td className="py-2 px-4 border-b text-gray-800">
                      <input
                        type="number"
                        value={handicapInput[member.userId] || ''}
                        onChange={(e) => setHandicapInput({ ...handicapInput, [member.userId]: e.target.value })}
                        min="0"
                        className="w-20 px-2 py-1 border border-gray-300 rounded-md text-black"
                        disabled={isLeagueAdmin && league.status === 'active'}
                      />
                    </td>
                    <td className="py-2 px-4 border-b text-gray-800">{member.approvedHandicap !== undefined ? member.approvedHandicap : 'Pending'}</td>
                    <td className="py-2 px-4 border-b">
                      {user?.uid === member.userId && league.status === 'pending' && (
                        <button
                          onClick={() => handleSaveHandicap(member.userId)}
                          className="px-3 py-1 bg-green-500 text-white rounded text-sm hover:bg-green-600 mr-2 disabled:opacity-50"
                          disabled={!handicapInput[member.userId] || isNaN(parseInt(handicapInput[member.userId]))}
                        >
                          Save Handicap
                        </button>
                      )}
                      {user?.uid !== member.userId && league.status === 'pending' && (
                        <button
                          onClick={() => handleVoteHandicap(member.userId)}
                          className="px-3 py-1 bg-blue-500 text-white rounded text-sm hover:bg-blue-600 disabled:opacity-50"
                          disabled={!handicapInput[member.userId] || isNaN(parseInt(handicapInput[member.userId]))}
                        >
                          Vote Handicap
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {league.status === 'active' && (
          <section className="mb-8">
            <h2 className="text-2xl font-semibold mb-4 text-gray-900">Rounds Played</h2>
            <Link href={`/leagues/${leagueId}/record-round`}>
              <button className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 mb-4">
                Record a New Round
              </button>
            </Link>
            {/* Leaderboard will go here */}
            <h3 className="text-xl font-semibold mb-4 text-gray-900">Leaderboard</h3>
            <div className="overflow-x-auto">
              <table className="min-w-full bg-white border border-gray-200 rounded-md">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="py-2 px-4 border-b text-left text-gray-800">Rank</th>
                    <th className="py-2 px-4 border-b text-left text-gray-800">Member</th>
                    <th className="py-2 px-4 border-b text-left text-gray-800">Handicap</th>
                    <th className="py-2 px-4 border-b text-left text-gray-800">Total Points</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedMembers.map((member, index) => (
                    <tr key={member.userId} className="hover:bg-gray-50">
                      <td className="py-2 px-4 border-b text-gray-800">{index + 1}</td>
                      <td className="py-2 px-4 border-b text-gray-800">{member.userData?.displayName || 'Unknown User'}</td>
                      <td className="py-2 px-4 border-b text-gray-800">{member.approvedHandicap}</td>
                      <td className="py-2 px-4 border-b text-gray-800">{member.totalPoints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
