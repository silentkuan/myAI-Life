import { useEffect, useState } from 'react';
import { useAppContext } from '../../AppContext';
import { investPlanService, InvestPlanData } from '../../services/investPlanService';

export function useInvestmentPlan(): { data: InvestPlanData | null; error: boolean } {
  const { user, isPrivacyKeySet } = useAppContext();
  const [data, setData] = useState<InvestPlanData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!user) return;
    setData(null);
    setError(false);
    return investPlanService.subscribe(user.uid, setData, e => {
      console.error('Investment plan listener failed', e);
      setError(true);
    });
    // Re-subscribe after unlocking so documents decrypt with the new key
  }, [user, isPrivacyKeySet]);

  return { data, error };
}
