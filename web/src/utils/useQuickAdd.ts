import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// The "+" button in the mobile navigation sends { quickAdd: true } as route state;
// the page that receives it opens its own "add" form.
export function useQuickAdd(openForm: () => void): void {
  const location = useLocation();
  const navigate = useNavigate();
  const openRef = useRef(openForm);
  openRef.current = openForm;

  useEffect(() => {
    const state = location.state as { quickAdd?: boolean } | null;
    if (!state?.quickAdd) return;
    // Clear the flag so a page reload does not reopen the form
    navigate(location.pathname, { replace: true, state: null });
    openRef.current();
  }, [location.state, location.pathname, navigate]);
}
