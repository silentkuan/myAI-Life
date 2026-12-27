import { useCallback, useEffect, useState } from 'react';
import { useAppContext } from '../../AppContext';
import { healthService } from '../../services/healthService';
import type { HealthData } from '../../healthTypes';

export const useHealthData = () => {
  const { user, isPrivacyKeySet } = useAppContext();
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      setData(await healthService.getHealthData(force));
    } catch (e: any) {
      setError(e?.message || 'Failed to load health data');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { load(); }, [load, isPrivacyKeySet]);

  return { data, loading, error, reload: () => load(true) };
};
