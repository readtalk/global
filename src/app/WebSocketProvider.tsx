//
"use client";

import { useEffect, useRef, createContext, useContext, useState, useCallback } from "react";

type Message = { id: string; chat_id: string; user_id: string; content: string; assets: string; created_at: number; };
type IncomingCallData = { callId: string; callerId: string; chatId: string; callType: "audio" | "video" };
type CallSignal = { callId: string; type: "CALL_ACCEPTED" | "CALL_ENDED" | "CALL_DECLINED" | "CALL_CANCELLED" | "CALL_MISSED"; at: number } | null;
type CallSdpSignal = { callId: string; fromId: string; type: "CALL_OFFER" | "CALL_ANSWER" | "CALL_ICE"; sdp?: any; candidate?: any; at: number } | null;

type WebSocketContextType = {
  onlineUsers: string[];
  isWsReady: boolean;
  lastMessage: { chatId: string; message: Message } | null;
  incomingCall: IncomingCallData | null;
  clearIncomingCall: () => void;
  callSignal: CallSignal;
  clearCallSignal: () => void;
  callSdpSignal: CallSdpSignal;
  clearCallSdpSignal: () => void;
  sendCallSignal: (data: any) => void;
};

const WebSocketContext = createContext<WebSocketContextType>({
  onlineUsers: [],
  isWsReady: false,
  lastMessage: null,
  incomingCall: null,
  clearIncomingCall: () => {},
  callSignal: null,
  clearCallSignal: () => {},
  callSdpSignal: null,
  clearCallSdpSignal: () => {},
  sendCallSignal: () => {},
});

export const useWebSocket = () => useContext(WebSocketContext);

export default function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [isWsReady, setIsWsReady] = useState(false);
  const [lastMessage, setLastMessage] = useState<{ chatId: string; message: Message } | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallData | null>(null);
  const [callSignal, setCallSignal] = useState<CallSignal>(null);
  const [callSdpSignal, setCallSdpSignal] = useState<CallSdpSignal>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const endedAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastEndedRef = useRef<string>("");

  const playEndedSound = useCallback((callId: string) => {
    if (lastEndedRef.current === callId) return;
    lastEndedRef.current = callId;
    setTimeout(() => {
      if (lastEndedRef.current === callId) lastEndedRef.current = "";
    }, 2000);
    if (!endedAudioRef.current) {
      endedAudioRef.current = new Audio('/sound/incoming-missed-call-ended.mp3');
      endedAudioRef.current.preload = 'auto';
    }
    endedAudioRef.current.currentTime = 0;
    endedAudioRef.current.play().catch(() => {});
    if (navigator.vibrate) navigator.vibrate(200);
  }, []);

  const clearIncomingCall = useCallback(() => setIncomingCall(null), []);
  const clearCallSignal = useCallback(() => setCallSignal(null), []);
  const clearCallSdpSignal = useCallback(() => setCallSdpSignal(null), []);

  const sendCallSignal = useCallback((data: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "SIGNAL",
        signalType: data.type,
        callId: data.callId,
        chatId: data.chatId,
        fromId: data.fromId,
        sdp: data.sdp,
        candidate: data.candidate
      }));
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const connect = () => {
      const session = localStorage.getItem("session");
      if (!session) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

      let currentUserId = "";
      try {
        const payload = JSON.parse(atob(session.split(".")[1]));
        currentUserId = payload.properties?.id || payload.sub;
      } catch {}

      setIsWsReady(false);

      const fetchOnlineUsers = async () => {
        try {
          const res = await fetch("https://auth.readtalk.workers.dev/users/online");
          const data = (await res.json()) as { success: boolean; onlineUsers: string[] };
          if (data.success && isMounted) {
            setOnlineUsers(prev => {
              const merged = new Set([...prev, ...data.onlineUsers, currentUserId]);
              return Array.from(merged).filter(Boolean);
            });
          }
        } catch {}
      };

      const wsUrl = `wss://auth.readtalk.workers.dev/ws?token=${session}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (!isMounted) return;
        setOnlineUsers((prev) => prev.includes(currentUserId) ? prev : [...prev, currentUserId]);
        await fetchOnlineUsers();
        if (isMounted) setIsWsReady(true);
      };

      ws.onmessage = (event) => {
        if (!isMounted) return;
        try {
          const data = JSON.parse(event.data);

          if (data.type === "USER_CONNECTED") {
            setOnlineUsers((prev) => prev.includes(data.userId) ? prev : [...prev, data.userId]);
          } else if (data.type === "USER_DISCONNECTED") {
            setOnlineUsers((prev) => prev.filter(id => id !== data.userId));
          } else if (data.type === "NEW_MESSAGE") {
            setLastMessage({ chatId: data.chatId, message: data.message });
            if (data.message.user_id !== currentUserId) {
              const audio = new Audio('/sound/incoming-chat-effect.mp3');
              audio.play().catch(() => {});
              if (navigator.vibrate) navigator.vibrate(200);
            }
          } else if (data.type === "CALL_INCOMING") {
            if (data.callerId !== currentUserId) {
              setIncomingCall({ callId: data.callId, callerId: data.callerId, chatId: data.chatId, callType: data.callType || "audio" });
            }
          } else if (data.type === "SIGNAL" && data.signalType) {
            const t = data.signalType;
            if (t === "CALL_OFFER" || t === "CALL_ANSWER" || t === "CALL_ICE") {
              setCallSdpSignal({ callId: data.callId, fromId: data.fromId, type: t, sdp: data.sdp, candidate: data.candidate, at: Date.now() });
            } else if (t === "CALL_ACCEPTED" || t === "CALL_ENDED" || t === "CALL_DECLINED" || t === "CALL_CANCELLED" || t === "CALL_MISSED") {
              if (data.callId) playEndedSound(data.callId);
              setCallSignal({ callId: data.callId, type: t, at: Date.now() });
              if (t !== "CALL_ACCEPTED") setIncomingCall(null);
            }
          } else if (data.type === "CALL_OFFER" || data.type === "CALL_ANSWER" || data.type === "CALL_ICE") {
            setCallSdpSignal({ callId: data.callId, fromId: data.fromId, type: data.type, sdp: data.sdp, candidate: data.candidate, at: Date.now() });
          } else if (data.type === "CALL_ACCEPTED" || data.type === "CALL_ENDED" || data.type === "CALL_DECLINED" || data.type === "CALL_CANCELLED" || data.type === "CALL_MISSED") {
            if (data.callId) playEndedSound(data.callId);
            setCallSignal({ callId: data.callId, type: data.type, at: Date.now() });
            setIncomingCall(null);
          }
        } catch (err) {
          console.error("WS Error:", err);
        }
      };
    };

    connect();

    const handleSessionChanged = () => connect();
    window.addEventListener("session-changed", handleSessionChanged);

    return () => {
      isMounted = false;
      window.removeEventListener("session-changed", handleSessionChanged);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [playEndedSound]);

  return (
    <WebSocketContext.Provider value={{ onlineUsers, isWsReady, lastMessage, incomingCall, clearIncomingCall, callSignal, clearCallSignal, callSdpSignal, clearCallSdpSignal, sendCallSignal }}>
      {children}
    </WebSocketContext.Provider>
  );
}
