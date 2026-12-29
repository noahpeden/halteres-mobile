import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { ensureAIConsent } from '@/lib/ai/aiConsent';
import { API_BASE } from '@/lib/api/getApiUrl';

type FeedbackRating = 'thumbs_up' | 'thumbs_down';

type TemplateFeedback = {
  id: string;
  workout_id: string;
  user_id: string;
  rating: FeedbackRating;
  notes: string | null;
  created_at: string;
};

type TemplateStats = {
  thumbs_up: number;
  thumbs_down: number;
  total: number;
};

type ResultFeedback = {
  id: string;
  workout_result_id: string;
  from_user_id: string;
  to_user_id: string;
  feedback_type: 'self_assessment' | 'coach_to_athlete';
  rating: FeedbackRating;
  notes: string | null;
  created_at: string;
  from_user?: {
    id: string;
    display_name: string | null;
    profile_photo_url: string | null;
  };
};

/**
 * Hook for managing template (workout design) feedback
 */
export function useTemplateFeedback(workoutId: string, gymId?: string) {
  const [userFeedback, setUserFeedback] = useState<TemplateFeedback | null>(null);
  const [stats, setStats] = useState<TemplateStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const request = useRef(0);

  const fetchFeedback = useCallback(async () => {
    const current = ++request.current;
    setLoadedId(null);
    setError(null);
    setUserFeedback(null);
    setStats(null);
    if (!workoutId) return;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error();
      const response = await fetch(
        `${API_BASE}/api/workout-feedback/template?workoutId=${encodeURIComponent(workoutId)}`,
        { headers: { Authorization: `Bearer ${session.access_token}` } }
      );
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (current !== request.current) return;
      setUserFeedback(data.userFeedback ?? null);
      setStats(data.stats);
      setLoadedId(workoutId);
    } catch {
      if (current === request.current) setError('Could not load feedback.');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [workoutId]);

  useEffect(() => {
    void fetchFeedback();
    return () => { request.current++; };
  }, [fetchFeedback]);

  const submitFeedback = async (rating: FeedbackRating, notes?: string) => {
    const current = ++request.current;
    setLoading(true);
    setError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        if (current === request.current) setError('Not authenticated');
        return { success: false, error: 'Not authenticated' };
      }

      // Apple 5.1.2(i): feedback notes go to an AI provider for matching.
      await ensureAIConsent(session.user.id);

      const response = await fetch(`${API_BASE}/api/workout-feedback/template`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          workoutId,
          rating,
          notes: notes || null,
          gymId,
        }),
      });

      const data = await response.json();

      if (current !== request.current) return { success: false };
      if (response.ok && data.success) {
        setUserFeedback(data.feedback);
        setStats(data.stats.total === null ? null : data.stats);
        if (data.stats.total === null) setError('Feedback saved. Counts unavailable.');
        return { success: true };
      } else {
        setError(data.error || 'Failed to submit feedback');
        return { success: false, error: data.error };
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to submit feedback';
      if (current === request.current) setError(errorMessage);
      return { success: false, error: errorMessage };
    } finally {
      if (current === request.current) setLoading(false);
    }
  };

  const deleteFeedback = async () => {
    const current = ++request.current;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { success: false };

      const response = await fetch(
        `${API_BASE}/api/workout-feedback/template?workoutId=${workoutId}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );

      if (response.ok && current === request.current) {
        setUserFeedback(null);
        await fetchFeedback(); // Refresh stats
        return { success: true };
      }
      return { success: false };
    } catch (err) {
      return { success: false };
    } finally {
      if (current === request.current) setLoading(false);
    }
  };

  return {
    ready: loadedId === workoutId,
    userFeedback: loadedId === workoutId ? userFeedback : null,
    stats: loadedId === workoutId ? stats : null,
    loading,
    error,
    submitFeedback,
    deleteFeedback,
    refetch: fetchFeedback,
  };
}

/**
 * Hook for managing result (performance) feedback
 */
export function useResultFeedback(workoutResultId: string, gymId?: string) {
  const [selfAssessment, setSelfAssessment] = useState<ResultFeedback | null>(null);
  const [coachFeedback, setCoachFeedback] = useState<ResultFeedback[]>([]);
  const [userFeedback, setUserFeedback] = useState<ResultFeedback | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchFeedback = useCallback(async () => {
    if (!workoutResultId) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;

      const response = await fetch(
        `${API_BASE}/api/workout-feedback/result?workoutResultId=${workoutResultId}`,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );

      const data = await response.json();

      if (data.selfAssessment) {
        setSelfAssessment(data.selfAssessment);
      }
      if (data.coachFeedback) {
        setCoachFeedback(data.coachFeedback);
      }
      if (data.userFeedback) {
        setUserFeedback(data.userFeedback);
      }
    } catch (err) {
      console.error('Error fetching result feedback:', err);
    }
  }, [workoutResultId]);

  useEffect(() => {
    fetchFeedback();
  }, [fetchFeedback]);

  const submitFeedback = async (
    rating: FeedbackRating,
    notes?: string,
    feedbackType?: 'self_assessment' | 'coach_to_athlete'
  ) => {
    setLoading(true);
    setError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setError('Not authenticated');
        return { success: false, error: 'Not authenticated' };
      }

      // Apple 5.1.2(i): feedback notes go to an AI provider for matching.
      await ensureAIConsent(session.user.id);

      const response = await fetch(`${API_BASE}/api/workout-feedback/result`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          workoutResultId,
          rating,
          notes: notes || null,
          gymId,
          feedbackType,
        }),
      });

      const data = await response.json();

      if (data.success) {
        setUserFeedback(data.feedback);
        if (data.feedback.feedback_type === 'self_assessment') {
          setSelfAssessment(data.feedback);
        }
        return { success: true };
      } else {
        setError(data.error || 'Failed to submit feedback');
        return { success: false, error: data.error };
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to submit feedback';
      setError(errorMessage);
      return { success: false, error: errorMessage };
    } finally {
      setLoading(false);
    }
  };

  return {
    selfAssessment,
    coachFeedback,
    userFeedback,
    loading,
    error,
    submitFeedback,
    refetch: fetchFeedback,
  };
}
