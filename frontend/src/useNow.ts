import { useEffect, useState } from 'react';

/**
 * The time, updated once a second while `running`: for countdowns that must move between engine
 * messages, such as "next try in 20 s" on a transfer waiting for its network.
 */
export function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}
