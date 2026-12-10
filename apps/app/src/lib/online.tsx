import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

/**
 * Dev-only QA aid: the Simulator has no network switch. Set EXPO_PUBLIC_NETINFO_REACHABILITY_URL to a tiny
 * local server (e.g. `python3 -m http.server 3006`) and start Metro with
 * `EXPO_PUBLIC_NETINFO_REACHABILITY_URL=http://localhost:3006/ bun start`. Stop the server and the
 * "You're offline" banner shows within a few seconds; start it again and the banner hides. Ignored in release builds.
 */
export function configureDevReachability() {
  const reachabilityUrl = process.env.EXPO_PUBLIC_NETINFO_REACHABILITY_URL;
  if (!__DEV__ || !reachabilityUrl) return;
  NetInfo.configure({
    reachabilityUrl,
    reachabilityTest: async (response) => response.status === 204 || response.status === 200,
    reachabilityShortTimeout: 2000,
    reachabilityLongTimeout: 5000,
    reachabilityRequestTimeout: 2000,
  });
}

const OnlineContext = createContext(true);

/** Offline only when NetInfo says so; an unknown (null) state counts as online. */
function isOnline(state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>) {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

export function OnlineProvider({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(true);
  useEffect(() => NetInfo.addEventListener((state) => setOnline(isOnline(state))), []);
  return <OnlineContext.Provider value={online}>{children}</OnlineContext.Provider>;
}

/** True while the device has a network. Screens use it to disable writes (see SaveButton). */
export function useOnline() {
  return useContext(OnlineContext);
}

/** Runs `refetch` each time the network comes back (offline to online), not on the first load. */
export function useRefetchOnReconnect(refetch: () => void) {
  const online = useOnline();
  const wasOnline = useRef(online);
  const latest = useRef(refetch);
  useEffect(() => {
    latest.current = refetch;
  });
  useEffect(() => {
    if (online && !wasOnline.current) latest.current();
    wasOnline.current = online;
  }, [online]);
}
